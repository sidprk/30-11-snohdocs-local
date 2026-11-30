const nodemailer = require("nodemailer");
const crypto = require("crypto");
const db = require("../db");
const { decrypt } = require("../utils/mailCrypto");

let cachedTransporter = null;
let cachedAuthUser = null;

const createTransporterFromConfig = ({ host, port, user, pass, isGmail }) => {
  const cleanPass = String(pass || "").replace(/\s+/g, "");
  if (isGmail || host?.includes("gmail") || user?.toLowerCase().endsWith("@gmail.com")) {
    return nodemailer.createTransport({
      service: "gmail",
      auth: {
        user,
        pass: cleanPass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }

  const numPort = parseInt(port, 10) || 587;
  return nodemailer.createTransport({
    host: host || "smtp.office365.com",
    port: numPort,
    secure: numPort === 465,
    requireTLS: numPort !== 465,
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: {
      user,
      pass: cleanPass,
    },
    tls: {
      minVersion: "TLSv1.2",
      rejectUnauthorized: false,
    },
  });
};

const getWorkingTransporter = async () => {
  if (cachedTransporter && cachedAuthUser) {
    return { transporter: cachedTransporter, authUser: cachedAuthUser };
  }

  // 1. Try env configuration
  const envHost = process.env.EMAIL_HOST;
  const envUser = process.env.EMAIL_USER;
  const envPass = process.env.EMAIL_PASS;
  const envPort = process.env.EMAIL_PORT;

  if (envUser && envPass) {
    try {
      const t = createTransporterFromConfig({
        host: envHost,
        port: envPort,
        user: envUser,
        pass: envPass,
        isGmail: envHost?.includes("gmail") || envUser?.endsWith("@gmail.com"),
      });
      await t.verify();
      console.log(`✅ [emailService] Primary SMTP transporter verified for: ${envUser}`);
      cachedTransporter = t;
      cachedAuthUser = envUser;
      return { transporter: t, authUser: envUser };
    } catch (envErr) {
      console.warn(`⚠️ [emailService] Primary SMTP (${envUser}) verification failed:`, envErr.message);
    }
  }

  // 2. Fallback to mail_configs in DB
  try {
    const [configs] = await db.query(
      `SELECT * FROM mail_configs WHERE encrypted_password IS NOT NULL ORDER BY (status = 'active') DESC, id DESC`
    );

    for (const cfg of configs) {
      try {
        const decryptedPass = decrypt(cfg.encrypted_password).replace(/\s+/g, "");
        const cfgUser = cfg.username || cfg.email;
        const isGmail = cfg.provider === "gmail" || cfg.email?.endsWith("@gmail.com");
        const host = cfg.imap_host ? cfg.imap_host.replace(/^imap\./i, "smtp.") : (isGmail ? "smtp.gmail.com" : "smtp.office365.com");
        const port = isGmail ? 587 : (cfg.imap_port === 993 ? 587 : 587);

        const t = createTransporterFromConfig({
          host,
          port,
          user: cfgUser,
          pass: decryptedPass,
          isGmail,
        });

        await t.verify();
        console.log(`✅ [emailService] Fallback DB mail_config verified for: ${cfg.email}`);
        cachedTransporter = t;
        cachedAuthUser = cfg.email;
        return { transporter: t, authUser: cfg.email };
      } catch (dbCfgErr) {
        console.warn(`⚠️ [emailService] Fallback mail_config failed for ${cfg.email}:`, dbCfgErr.message);
      }
    }
  } catch (dbErr) {
    console.error("❌ [emailService] Failed querying mail_configs fallback:", dbErr.message);
  }

  // If both failed, return basic env transporter so sendMail will throw a clean descriptive error
  const fallbackTransporter = createTransporterFromConfig({
    host: envHost || "smtp.gmail.com",
    port: envPort || 587,
    user: envUser || "noreply@snohbricks.com",
    pass: envPass || "",
    isGmail: true,
  });
  return { transporter: fallbackTransporter, authUser: envUser || "noreply@snohbricks.com" };
};

const getTransporter = () => {
  if (cachedTransporter) return cachedTransporter;
  return createTransporterFromConfig({
    host: process.env.EMAIL_HOST || "smtp.gmail.com",
    port: process.env.EMAIL_PORT || 587,
    user: process.env.EMAIL_USER || "noreply@snohbricks.com",
    pass: process.env.EMAIL_PASS || "",
    isGmail: (process.env.EMAIL_HOST || "").includes("gmail") || (process.env.EMAIL_USER || "").endsWith("@gmail.com"),
  });
};

const verifyTransporter = () => {
  getWorkingTransporter()
    .then(({ authUser }) => {
      console.log(`✅ [emailService] Mail server ready to take messages (sender: ${authUser})`);
    })
    .catch((error) => {
      console.error("❌ [emailService] Mail transporter configuration error:", error.message);
    });
};

const sendEmail = async ({ to, subject, text, html }) => {
  const { transporter: activeTransporter, authUser } = await getWorkingTransporter();

  const fromName = process.env.EMAIL_FROM_NAME || "SnohDocs";
  const fromUser = authUser || process.env.EMAIL_USER || "noreply@snohbricks.com";
  const fromHeader = `"${fromName}" <${fromUser}>`;
  const fromDomain = fromUser.includes("@") ? fromUser.split("@")[1] : "snohbricks.com";
  const customMessageId = `<${Date.now()}.${crypto.randomBytes(8).toString("hex")}@${fromDomain}>`;

  // Format recipient list properly
  const recipients = Array.isArray(to) ? to : [to];

  const mailOptions = {
    from: fromHeader,
    to: recipients.join(", "),
    replyTo: fromUser,
    envelope: {
      from: fromUser,
      to: recipients,
    },
    subject,
    text,
    html,
    headers: {
      "X-Mailer": "SnohDocs Notification Service",
      "X-Priority": "3",
      "Importance": "Normal",
      "Auto-Submitted": "auto-generated",
      "X-Auto-Response-Suppress": "OOF, AutoReply",
      "Message-ID": customMessageId,
      "Date": new Date().toUTCString(),
    },
  };

  try {
    const info = await activeTransporter.sendMail(mailOptions);
    console.log(`✅ [emailService] Email successfully sent to ${to}. MessageId: ${info.messageId}`);
    return info;
  } catch (err) {
    // If sending failed with active transporter, reset cache and try fallback once
    console.warn(`⚠️ [emailService] sendMail failed with ${authUser}: ${err.message}. Retrying with fresh transporter...`);
    cachedTransporter = null;
    cachedAuthUser = null;
    const { transporter: retryTransporter, authUser: retryUser } = await getWorkingTransporter();
    mailOptions.from = `"${fromName}" <${retryUser}>`;
    mailOptions.replyTo = retryUser;
    mailOptions.envelope = { from: retryUser, to: recipients };
    const retryInfo = await retryTransporter.sendMail(mailOptions);
    console.log(`✅ [emailService] Email successfully sent via retry to ${to}. MessageId: ${retryInfo.messageId}`);
    return retryInfo;
  }
};

module.exports = {
  getTransporter,
  getWorkingTransporter,
  verifyTransporter,
  sendEmail,
};

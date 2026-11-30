const Imap = require("imap-simple");
const { simpleParser } = require("mailparser");
const fs = require("fs");
const path = require("path");
const db = require("../db");
const { decrypt } = require("../utils/mailCrypto");
const PROVIDER_IMAP_MAP = require("../utils/providerMap");
const { handleMailDocument } = require("./mailUploadAdapterService");
const { handleZipMailUpload } = require("./mailZipUploadService");

// 🔥 REAL-TIME SSE EMITTER
const { emitToUser } = require("./realtime/sseManager");
const { logMailEvent } = require("../utils/mailLogger");

const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-rar-compressed",
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/bmp",
  "image/tiff",
  "text/csv",
  "text/plain",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/rtf"
];

const ALLOWED_EXTENSIONS = [
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".zip", ".rar",
  ".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp",
  ".tiff", ".csv", ".txt", ".odt", ".ods", ".rtf"
];

const MAX_MAILS_PER_RUN = 5;

// 🔥 PREVENT CONCURRENT PROCESSING FOR SAME CONFIG WITH QUEUED RETRIES
const processingLocks = new Set();
const queuedTriggers = new Set();

async function processActiveMailbox({ userId, mailConfigId }) {
  // 🔥 Normalize IDs
  mailConfigId = Number(mailConfigId);
  if (processingLocks.has(mailConfigId)) {
    console.log("🔒 [IMAP] Already processing config:", mailConfigId, "— queuing next run.");
    queuedTriggers.add(mailConfigId);
    return;
  }

  processingLocks.add(mailConfigId);
  let connection;

  try {
    logMailEvent(userId, mailConfigId, "🔄 Starting email sync check...", "info");

    /* ===============================
       1️⃣ FETCH ACTIVE MAIL CONFIG
    =============================== */
    const [[config]] = await db.query(
      `SELECT * FROM mail_configs
       WHERE id = ? AND user_id = ? AND status = 'active'`,
      [mailConfigId, userId]
    );
    if (!config) {
      logMailEvent(userId, mailConfigId, "⚠️ Active email configuration not found.", "warning");
      return;
    }

    // 🔥 SET STATUS = PROCESSING
    await db.query(
      `UPDATE mail_configs SET sync_status = 'processing' WHERE id = ?`,
      [mailConfigId]
    );

    logMailEvent(userId, mailConfigId, `🔌 Connecting to IMAP server to scan for new emails...`, "info");

    emitToUser(config.user_id, "mail_status", {
      mailConfigId,
      status: "processing"
    });

    const password = decrypt(config.encrypted_password);

    let host = config.imap_host;
    let port = config.imap_port;

    if (config.provider !== "custom") {
      host = PROVIDER_IMAP_MAP[config.provider].host;
      port = PROVIDER_IMAP_MAP[config.provider].port;
    }

    /* ===============================
       2️⃣ IMAP CONNECT
    =============================== */
    connection = await Imap.connect({
      imap: {
        user: config.username,
        password,
        host,
        port,
        tls: true,
        authTimeout: 10000,
        tlsOptions: { rejectUnauthorized: false }
      }
    });

    logMailEvent(userId, mailConfigId, `🔌 Connected to IMAP server successfully. Opening INBOX...`, "info");
    await connection.openBox("INBOX");

    /* ===============================
       3️⃣ UID-BASED SEARCH
    =============================== */
    const lastUID = config.last_uid || 0;
    logMailEvent(userId, mailConfigId, `🔍 Scanning for new emails with UID greater than ${lastUID}...`, "info");

    const uids = await new Promise((resolve, reject) => {
      connection.imap.search([["UID", `${lastUID + 1}:*`]], (err, results) => {
        if (err) reject(err);
        else resolve(results || []);
      });
    });

    const filteredUids = uids.filter(uid => uid > lastUID).sort((a, b) => a - b);

    if (!filteredUids.length) {
      logMailEvent(userId, mailConfigId, `📭 No new emails found. Inbox is fully synchronized.`, "info");

      await db.query(
        `UPDATE mail_configs
         SET sync_status = 'completed', last_sync = NOW()
         WHERE id = ?`,
        [mailConfigId]
      );

      emitToUser(config.user_id, "mail_status", {
        mailConfigId,
        status: "completed",
        lastSync: new Date()
      });

      return;
    }

    logMailEvent(userId, mailConfigId, `📩 Found ${filteredUids.length} new email(s). Downloading in batches...`, "info");

    const tempDir = path.join("temp", "mail");
    fs.mkdirSync(tempDir, { recursive: true });

    let maxProcessedUID = lastUID;

    /* ===============================
       4️⃣ PROCESS EACH MAIL BATCH
    =============================== */
    for (let i = 0; i < filteredUids.length; i += MAX_MAILS_PER_RUN) {
      const uidsBatch = filteredUids.slice(i, i + MAX_MAILS_PER_RUN);
      logMailEvent(userId, mailConfigId, `⏳ Fetching batch of emails (UIDs: ${uidsBatch.join(", ")})...`, "info");

      const messages = await connection.search(
        [["UID", uidsBatch.join(",")]],
        { bodies: [""], markSeen: false }
      );

      for (const item of messages) {
        const uid = item.attributes?.uid;
        let mailProcessedSuccessfully = false;

        try {
          const part = item.parts.find(p => p.which === "");
          if (!part) {
            logMailEvent(userId, mailConfigId, `⚠️ No body parts found for email UID ${uid}. Skipping.`, "warning");
            continue;
          }

          const parsed = await simpleParser(part.body);
          logMailEvent(userId, mailConfigId, `📨 Processing email: "${parsed.subject || '(No Subject)'}" (From: ${parsed.from?.text || 'Unknown'})`, "info");

          /* 🔒 MESSAGE-ID DEDUPE */
          if (parsed.messageId) {
            const [[exists]] = await db.query(
              `SELECT id FROM mail_attachments
               WHERE message_id = ?
               LIMIT 1`,
              [parsed.messageId]
            );

            if (exists) {
              logMailEvent(userId, mailConfigId, `⏩ Email "${parsed.subject}" already processed in a prior sync. Skipping duplicate.`, "info");
              mailProcessedSuccessfully = true;
              maxProcessedUID = Math.max(maxProcessedUID, uid);
              continue;
            }
          }

          if (!parsed.attachments?.length) {
            logMailEvent(userId, mailConfigId, `ℹ️ Email "${parsed.subject}" contains no attachments. Skipping.`, "info");
            mailProcessedSuccessfully = true;
            maxProcessedUID = Math.max(maxProcessedUID, uid);
            continue;
          }

          logMailEvent(userId, mailConfigId, `📎 Found ${parsed.attachments.length} attachment(s) in email "${parsed.subject}".`, "info");

          for (const att of parsed.attachments) {
            const ext = att.filename ? path.extname(att.filename).toLowerCase() : "";
            const isAllowedMime = ALLOWED_MIME_TYPES.includes(att.contentType);
            const isAllowedExt = ALLOWED_EXTENSIONS.includes(ext);

            if (!isAllowedMime && !isAllowedExt) {
              logMailEvent(userId, mailConfigId, `⏩ Skipping unsupported attachment "${att.filename}" (MIME Type: ${att.contentType})`, "warning");
              continue;
            }

            const tempPath = path.join(
              tempDir,
              `${Date.now()}_${att.filename}`
            );

            logMailEvent(userId, mailConfigId, `💾 Saving attachment "${att.filename}" to temporary store...`, "info");
            fs.writeFileSync(tempPath, att.content);

            const mailMeta = {
              sender: parsed.from?.text || "",
              receiver: config.email,
              subject: parsed.subject || "",
              date: parsed.date,
              messageId: parsed.messageId || "",
              mailConfigId: mailConfigId // pass mailConfigId
            };

            /* ===============================
               🔥 ZIP ATTACHMENT CASE
            =============================== */
            try {
              if (
                att.contentType === "application/zip" ||
                att.contentType === "application/x-zip-compressed"
              ) {
                logMailEvent(userId, mailConfigId, `📦 Extracting and parsing ZIP archive "${att.filename}"...`, "info");
                await handleZipMailUpload({
                  userId,
                  zipPath: tempPath,
                  mailMeta: {
                    ...mailMeta,
                    zipFilename: att.filename
                  }
                });
              } else {
                /* ===============================
                   📄 NORMAL FILE CASE
                =============================== */
                logMailEvent(userId, mailConfigId, `📄 Indexing document "${att.filename}" into library...`, "info");
                await handleMailDocument({
                  user: { userId },
                  file: {
                    path: tempPath,
                    originalname: att.filename,
                    mimetype: att.contentType,
                    size: att.size
                  },
                  mailMeta
                });
              }
            } finally {
              // Ensure we clean up the temporary file in case of any failures
              try {
                if (fs.existsSync(tempPath)) {
                  fs.unlinkSync(tempPath);
                }
              } catch (cleanupErr) {
                console.error("❌ Temp cleanup error:", cleanupErr);
              }
            }
          }

          mailProcessedSuccessfully = true;

        } catch (mailErr) {
          logMailEvent(userId, mailConfigId, `❌ Failed to process email (UID: ${uid}): ${mailErr.message}`, "error");
        }

        if (mailProcessedSuccessfully && uid) {
          maxProcessedUID = Math.max(maxProcessedUID, uid);
        }
      }

      // Update maxProcessedUID in DB mid-way
      if (maxProcessedUID > lastUID) {
        await db.query(
          `UPDATE mail_configs SET last_uid = ? WHERE id = ?`,
          [maxProcessedUID, mailConfigId]
        );
      }
    }

    /* ===============================
       5️⃣ FINAL SUCCESS
    =============================== */
    if (maxProcessedUID > lastUID) {
      await db.query(
        `UPDATE mail_configs
         SET last_uid = ?, sync_status = 'completed', last_sync = NOW()
         WHERE id = ?`,
        [maxProcessedUID, mailConfigId]
      );

      logMailEvent(userId, mailConfigId, `✅ Email sync check completed successfully. UID synchronized up to ${maxProcessedUID}.`, "success");

      emitToUser(config.user_id, "mail_status", {
        mailConfigId,
        status: "completed",
        lastSync: new Date()
      });
    }

  } catch (err) {
    logMailEvent(userId, mailConfigId, `❌ Email sync check encountered an error: ${err.message}`, "error");

    await db.query(
      `UPDATE mail_configs SET sync_status = 'failed' WHERE id = ?`,
      [mailConfigId]
    );

    emitToUser(userId, "mail_status", {
      mailConfigId,
      status: "failed",
      lastSync: new Date()
    });

  } finally {
    if (connection) {
      try {
        await connection.end();
      } catch (connEndErr) {
        console.error("❌ IMAP connection end error:", connEndErr);
      }
    }
    processingLocks.delete(mailConfigId);

    // 🔥 DYNAMICALLY TRIGGER QUEUED RUN IF A NEW EMAIL CAME DURING SYNC
    if (queuedTriggers.has(mailConfigId)) {
      queuedTriggers.delete(mailConfigId);
      setTimeout(() => {
        processActiveMailbox({ userId, mailConfigId }).catch(err => {
          console.error("❌ Error running queued mailbox process:", err);
        });
      }, 1000);
    }
  }
}

module.exports = { processActiveMailbox };

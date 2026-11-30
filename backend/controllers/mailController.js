const { encrypt, decrypt } = require("../utils/mailCrypto");
const mailConfigService = require("../services/mailConfigService");
const PROVIDER_IMAP_MAP = require("../utils/providerMap");
const { processActiveMailbox } = require("../services/processActiveMailbox");
const { logActivity } = require("../utils/activityLogger");
const {
  startImapListenerForConfig,
  stopImapListenerForConfig,
  seedLastUid
} = require("../services/imapBackgroundService");

// 🔥 SSE EMITTER
const { emitToUser } = require("../services/realtime/sseManager");

const db = require("../db");

/* SAVE FORM */
async function saveMailConfig(req, res) {
  try {
    let {
      provider,
      email,
      imap_host,
      imap_port,
      username,
      password
    } = req.body;

    // 🔐 BACKEND SOURCE OF TRUTH (HOST / PORT)
    if (provider !== "custom") {
      const providerCfg = PROVIDER_IMAP_MAP[provider];
      if (!providerCfg) {
        return res.status(400).json({
          success: false,
          message: "Invalid provider"
        });
      }
      imap_host = providerCfg.host;
      imap_port = providerCfg.port;
    }

    // 🚫 DUPLICATE CHECK (IMPORTANT)
    const [existing] = await db.query(
      `SELECT id FROM mail_configs
       WHERE user_id = ?
         AND provider = ?
         AND email = ?
       LIMIT 1`,
      [req.user.userId, provider, email]
    );

    if (existing.length) {
      return res.status(409).json({
        success: false,
        message: "This email is already configured."
      });
    }

    // 🔌 TEST IMAP CONNECTION BEFORE SAVING (NON-BLOCKING WARNING)
    let connectionWarning = null;
    try {
      const conn = await require("imap-simple").connect({
        imap: {
          user: username,
          password: password,
          host: imap_host,
          port: Number(imap_port) || 993,
          tls: true,
          authTimeout: 10000,
          tlsOptions: { rejectUnauthorized: false }
        }
      });
      await conn.end();
    } catch (connErr) {
      console.error("IMAP validation connection failed:", connErr);
      const msg = (connErr.message || "").toLowerCase();
      if (msg.includes("auth") || msg.includes("login") || msg.includes("credential") || msg.includes("password") || msg.includes("unauthorized") || msg.includes("failed")) {
        connectionWarning = "Authentication failed. Please verify your username and app password.";
      } else if (msg.includes("timeout") || msg.includes("etimedout")) {
        connectionWarning = "Connection timeout. Please check your IMAP Host and Port.";
      } else if (msg.includes("enotfound") || msg.includes("econnrefused")) {
        connectionWarning = "IMAP server not found or connection refused. Verify IMAP Host/Port.";
      } else {
        connectionWarning = `Connection check error: ${connErr.message}`;
      }
    }

    if (connectionWarning) {
      return res.status(400).json({
        success: false,
        message: connectionWarning
      });
    }

    const encryptedPassword = encrypt(password);

    // 🔥 Save config (status = 'inactive', sync_status = 'pending')
    const insertedId = await mailConfigService.createMailConfig(req.user.userId, {
      provider,
      email,
      imap_host,
      imap_port,
      username,
      encryptedPassword
    });

    logActivity({
      userId: req.user.userId,
      module: "mail",
      action: "configure",
      entityType: "mail_config",
      entityId: insertedId,
      description: `Configured email settings for ${email}`,
      newValue: { provider, email },
      req
    });

    res.json({
      success: true,
      message: connectionWarning
        ? `Configuration saved, but connection validation failed: ${connectionWarning}`
        : "Mail configuration saved successfully.",
      warning: !!connectionWarning,
      configId: insertedId
    });

  } catch (e) {
    console.error("Save mail config error:", e);
    res.status(500).json({
      success: false,
      message: "Failed to save mail configuration"
    });
  }
}

// Get Configs Mail
async function getMailConfigs(req, res) {
  try {
    const [rows] = await db.query(
      `SELECT id, provider, email, status, sync_status, last_sync, created_at
       FROM mail_configs
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [req.user.userId]
    );

    console.log("rows from mail config", rows);

    // ✅ YAHI MISSING THA
    return res.json({
      success: true,
      data: rows
    });

  } catch (err) {
    console.error("Get mail configs error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch mail configs"
    });
  }
}

async function toggleMailStatus(req, res) {
  const userId = req.user.userId;
  const mailId = Number(req.params.id); // 🔥 ALWAYS NUMBER
  const { status } = req.body;

  if (!mailId || !status) {
    return res.status(400).json({
      success: false,
      message: "Mail id and status are required"
    });
  }

  try {
    /* ===============================
       🔵 ACTIVATE MAIL
       → IMAP TURANT START
       → status = active
       → sync_status = processing
    =============================== */
    if (status === "active") {
      // 0️⃣ Find and stop any currently active IMAP listeners in memory for this user
      const [activeConfigs] = await db.query(
        `SELECT id FROM mail_configs WHERE user_id = ? AND status = 'active'`,
        [userId]
      );
      for (const cfg of activeConfigs) {
        try {
          stopImapListenerForConfig(cfg.id);
        } catch (stopErr) {
          console.error(`❌ Failed to stop IMAP listener for config ${cfg.id}:`, stopErr.message);
        }
      }

      // 1️⃣ sab mail inactive + pending
      await db.query(
        `UPDATE mail_configs
         SET status = 'inactive', sync_status = 'pending'
         WHERE user_id = ?`,
        [userId]
      );

      // 2️⃣ selected mail active + processing
      await db.query(
        `UPDATE mail_configs
         SET status = 'active', sync_status = 'processing'
         WHERE id = ? AND user_id = ?`,
        [mailId, userId]
      );

      // 🔥 EMIT SSE IMMEDIATELY so frontend sees "processing" status
      emitToUser(userId, "mail_status", {
        mailConfigId: mailId,
        status: "processing"
      });

      // 3️⃣ config fetch
      const [[config]] = await db.query(
        `SELECT * FROM mail_configs WHERE id = ? AND user_id = ?`,
        [mailId, userId]
      );

      if (!config) {
        return res.status(404).json({
          success: false,
          message: "Mail configuration not found"
        });
      }

      // 🔥 SEED LAST UID IF FIRST-TIME ACTIVATION (prevents reading entire inbox)
      if (!config.last_uid || config.last_uid === 0) {
        try {
          await seedLastUid(config);
        } catch (seedErr) {
          console.error(`❌ UID seeding failed for config ${config.id}:`, seedErr.message);
          // Don't block activation, just log the error
        }
      }

      // 🔥 START IMAP BACKGROUND LISTENER (turant)
      startImapListenerForConfig(config);

      return res.json({
        success: true,
        message: "Mail activated & IMAP processing started"
      });
    }

    /* ===============================
       ⚫ DEACTIVATE MAIL
       → IMAP STOP
       → status = inactive
       → sync_status = pending
    =============================== */
    if (status === "inactive") {
      await db.query(
        `UPDATE mail_configs
         SET status = 'inactive', sync_status = 'pending'
         WHERE id = ? AND user_id = ?`,
        [mailId, userId]
      );

      // 🛑 STOP IMAP LISTENER
      stopImapListenerForConfig(mailId);

      // 🔥 EMIT SSE for instant UI update
      emitToUser(userId, "mail_status", {
        mailConfigId: mailId,
        status: "pending"
      });

      return res.json({
        success: true,
        message: "Mail deactivated"
      });
    }

    // fallback (invalid status)
    return res.status(400).json({
      success: false,
      message: "Invalid status value"
    });

  } catch (err) {
    console.error("Toggle mail error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to update mail status"
    });
  }
}


/* CONNECT BUTTON */
async function connectMail(req, res) {
  const { mail_config_id } = req.body;

  try {
    await db.query(
      `UPDATE mail_configs SET sync_status='processing'
       WHERE id=? AND user_id=?`,
      [mail_config_id, req.user.userId]
    );

    const [[config]] = await db.query(
      `SELECT * FROM mail_configs WHERE id=? AND user_id=?`,
      [mail_config_id, req.user.userId]
    );

    const password = decrypt(config.encrypted_password);

    // Note: testImapConnection may not exist on the current service
    // This is a legacy endpoint
    await require("../services/processActiveMailbox").testImapConnection?.(config, password);

    await db.query(
      `UPDATE mail_configs
       SET sync_status='completed', last_sync=NOW()
       WHERE id=?`,
      [mail_config_id]
    );

    res.json({ success: true });
  } catch (err) {
    await db.query(
      `UPDATE mail_configs SET sync_status='failed' WHERE id=?`,
      [mail_config_id]
    );

    res.status(400).json({ success: false });
  }
}
async function deleteMailConfig(req, res) {
  const userId = req.user.userId;
  const mailId = Number(req.params.id); // 🔥 ALWAYS NUMBER

  if (!mailId) {
    return res.status(400).json({
      success: false,
      message: "Mail id is required"
    });
  }

  try {
    // 🔍 check config exist karta hai ya nahi
    const [[config]] = await db.query(
      `SELECT * FROM mail_configs WHERE id = ? AND user_id = ?`,
      [mailId, userId]
    );

    if (!config) {
      return res.status(404).json({
        success: false,
        message: "Mail configuration not found"
      });
    }

    // 🛑 agar active hai to IMAP stop kar
    if (config.status === "active") {
      stopImapListenerForConfig(mailId);
    }

    // ❌ delete from DB
    await db.query(
      `DELETE FROM mail_configs WHERE id = ? AND user_id = ?`,
      [mailId, userId]
    );

    logActivity({
      userId: userId,
      module: "mail",
      action: "delete",
      entityType: "mail_config",
      entityId: mailId,
      description: `Deleted email settings for ${config.email}`,
      oldValue: { provider: config.provider, email: config.email },
      req
    });

    return res.json({
      success: true,
      message: "Mail configuration deleted successfully"
    });

  } catch (err) {
    console.error("Delete mail config error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to delete mail configuration"
    });
  }
}

/* FETCH HISTORICAL SYNC LOGS */
async function getMailLogs(req, res) {
  const userId = req.user.userId;
  const mailConfigId = req.params.id;

  if (!mailConfigId) {
    return res.status(400).json({
      success: false,
      message: "Mail configuration ID is required"
    });
  }

  try {
    const [logs] = await db.query(
      `SELECT id, mail_config_id, message, type, created_at FROM mail_sync_logs
       WHERE mail_config_id = ? AND user_id = ?
       ORDER BY created_at DESC
       LIMIT 100`,
      [mailConfigId, userId]
    );

    return res.json({
      success: true,
      logs: logs.reverse() // Reverse to return chronologically to the UI
    });
  } catch (err) {
    console.error("❌ Failed to fetch mail logs:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch mail sync logs"
    });
  }
}

module.exports = {
  saveMailConfig,
  connectMail,
  getMailConfigs,
  toggleMailStatus,
  deleteMailConfig,
  getMailLogs
};

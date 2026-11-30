const db = require("../db");
const { emitToUser } = require("../services/realtime/sseManager");

/**
 * Logs an event related to a specific mail configuration, persisting it in the database,
 * logging it to the server console, and broadcasting it in real-time to the user via SSE.
 * 
 * @param {number|null} userId - The user ID. If null, will be fetched from the database using mailConfigId.
 * @param {number} mailConfigId - The ID of the mail configuration.
 * @param {string} message - The log message.
 * @param {string} type - Severity type ('info', 'success', 'warning', 'error').
 */
async function logMailEvent(userId, mailConfigId, message, type = "info") {
  try {
    let resolvedUserId = userId;

    // Auto-resolve userId if missing but mailConfigId is present
    if (!resolvedUserId && mailConfigId) {
      const [[cfg]] = await db.query(
        "SELECT user_id FROM mail_configs WHERE id = ?",
        [mailConfigId]
      );
      if (cfg) {
        resolvedUserId = cfg.user_id;
      }
    }

    if (!resolvedUserId || !mailConfigId) {
      console.warn("⚠️ [mailLogger] Cannot persist log (missing userId or mailConfigId):", {
        userId,
        mailConfigId,
        message,
        type
      });
      return;
    }

    // 1. Console logging
    const prefix = `[IMAP LOG] [Config ID: ${mailConfigId}] [Type: ${type.toUpperCase()}]`;
    if (type === "error") {
      console.error(`${prefix} ❌ ${message}`);
    } else if (type === "warning") {
      console.warn(`${prefix} ⚠️ ${message}`);
    } else {
      console.log(`${prefix} ${message}`);
    }

    // 2. Database persistence
    await db.query(
      `INSERT INTO mail_sync_logs (mail_config_id, user_id, message, type)
       VALUES (?, ?, ?, ?)`,
      [mailConfigId, resolvedUserId, message, type]
    );

    // 3. SSE real-time broadcast
    emitToUser(resolvedUserId, "mail_log", {
      mailConfigId,
      message,
      type,
      timestamp: new Date()
    });

  } catch (err) {
    console.error("❌ [mailLogger] Error saving/emitting mail log:", err.message);
  }
}

module.exports = { logMailEvent };

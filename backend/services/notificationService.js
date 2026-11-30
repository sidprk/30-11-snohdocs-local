const db = require("../db");

/* ✅ IMPORT SAFE SOCKET ACCSSOR */
const { getIO } = require("../socket");

exports.createNotification = async ({
  user_id,
  event_type,
  reference_id = 0,
  reference_table = "general",
  title,
  message
}) => {
  console.log("🔥 CREATING NOTIFICATION FOR USER:", user_id);
  const safeRefId = reference_id !== null && reference_id !== undefined ? Number(reference_id) || 0 : 0;
  const safeRefTable = (reference_table && String(reference_table).trim()) || "general";

  try {
    const [result] = await db.query(
      `INSERT INTO notifications
       (user_id, event_type, reference_id, reference_table, title, message)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [user_id, event_type, safeRefId, safeRefTable, title, message]
    );

    const payload = {
      id: result.insertId,
      user_id,
      event_type,
      reference_id: safeRefId,
      reference_table: safeRefTable,
      title,
      message,
      is_read: 0,
      created_at: new Date(),
    };

    /* ✅ ALWAYS VALID SOCKET INSTANCE */
    try {
      const io = getIO();
      if (io) {
        io.to(`user_${user_id}`).emit("new_notification", payload);
        console.log("🔥 Notification emitted →", `user_${user_id}`);
      }
    } catch (sockErr) {
      console.warn("⚠️ Socket not available for real-time push:", sockErr.message);
    }

    return payload;

  } catch (err) {
    console.error("❌ Notification creation failed:", err);
    throw err;
  }
};

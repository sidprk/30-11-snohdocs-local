const db = require("../db");

const logActivity = async ({
  userId,
  module: activityModule,
  action,
  entityType = null,
  entityId = null,
  targetUserId = null,
  description = null,
  oldValue = null,
  newValue = null,
  req = null
}) => {
  try {
    const [result] = await db.query(
      `INSERT INTO activity_logs 
      (user_id, module, action, entity_type, entity_id, target_user_id, description, old_value, new_value, ip_address, user_agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        activityModule,
        action,
        entityType,
        entityId,
        targetUserId,
        description,
        oldValue ? JSON.stringify(oldValue) : null,
        newValue ? JSON.stringify(newValue) : null,
        req?.ip || null,
        req?.headers ? req.headers["user-agent"] || null : null
      ]
    );

    // 🔥 Real-time emit to connected clients
    try {
      const { getIO } = require("../socket");
      const io = getIO();
      if (io) {
        const payload = {
          id: result?.insertId,
          userId,
          module: activityModule,
          action,
          entityType,
          entityId,
          targetUserId,
          description,
          created_at: new Date()
        };

        // Notify user-specific rooms if available
        if (userId) {
          io.to(`user_${userId}`).emit("activityLogged", payload);
          io.to(`user_${userId}`).emit("activityUpdated", payload);
          io.to(`user_${userId}`).emit("documentsUpdated", payload);
        }
        if (targetUserId && targetUserId !== userId) {
          io.to(`user_${targetUserId}`).emit("activityLogged", payload);
          io.to(`user_${targetUserId}`).emit("activityUpdated", payload);
          io.to(`user_${targetUserId}`).emit("documentsUpdated", payload);
        }

        // Broadcast to all clients so active dashboards/Home update immediately
        io.emit("activityLogged", payload);
        io.emit("activityUpdated", payload);
        io.emit("documentsUpdated", payload);
      }
    } catch (sockErr) {
      console.warn("⚠️ Activity socket emission warning:", sockErr?.message || sockErr);
    }
  } catch (err) {
    console.error("❌ Activity log failed:", err.message);
  }
};

module.exports = { logActivity };
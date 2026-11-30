// controllers/notification.controller.js
const db = require("../db");
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");

/**
 * GET all notifications
 */
async function getNotifications(req, res) {
  console.log('Notification API called');

  try {
    const userId = req.user.userId;
    console.log("user id", userId);

    const [rows] = await db.query(
      `SELECT n.*, 
              ar.status AS request_status,
              ar.action_type,
              ar.resource_type,
              ar.resource_id,
              ar.metadata_snapshot,
              ar.requested_by,
              CONCAT(u.firstname, ' ', u.lastname) AS requester_name,
              u.email AS requester_email
       FROM notifications n
       LEFT JOIN approval_requests ar ON n.reference_table = 'approval_requests' AND n.reference_id = ar.id
       LEFT JOIN userstable u ON ar.requested_by = u.id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC`,
      [userId]
    );

    // console.log("notifications", rows);

    res.json(rows);

  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch notifications" });
  }
}


/**
 * GET unread count
 */
async function getUnreadCount(req, res) {
  try {
    const userId = req.user.userId;

    const [[result]] = await db.query(
      `SELECT COUNT(*) AS count
       FROM notifications
       WHERE user_id = ? AND is_read = 0`,
      [userId]
    );

    res.json({ count: result.count });
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch count" });
  }
};

/**
 * Mark single notification as read
 */
async function markAsRead(req, res) {
  try {
    const userId = req.user.userId;
    const { id } = req.params;

    const [rows] = await db.query(
      `SELECT reference_id, reference_table, event_type
       FROM notifications
       WHERE id = ? AND user_id = ?`,
      [id, userId]
    );

    await db.query(
      `UPDATE notifications
       SET is_read = 1
       WHERE id = ? AND user_id = ?`,
      [id, userId]
    );

    if (rows.length > 0 && (rows[0].event_type === 'ANNOUNCEMENT' || rows[0].reference_table === 'announcements')) {
      const refId = rows[0].reference_id;
      if (refId) {
        await db.query(
          `UPDATE announcements_recipients
           SET is_read = 1
           WHERE user_id = ? AND announcement_id = ?`,
          [userId, refId]
        );
      }
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ message: "Failed to update" });
  }
};

/**
 * Mark all as read
 */
async function markAllAsRead(req, res) {
  try {
    const userId = req.user.userId;

    await db.query(
      `UPDATE notifications
       SET is_read = 1
       WHERE user_id = ?`,
      [userId]
    );

    await db.query(
      `UPDATE announcements_recipients
       SET is_read = 1
       WHERE user_id = ?`,
      [userId]
    );

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ message: "Failed to update" });
  }
};
async function deleteNotification(req, res) {
  const { id } = req.params;
  const userId = req.user.userId;
  console.log("user id for delete notification",userId);

  try {
    const [result] = await db.query(
      "DELETE FROM notifications WHERE id = ? AND user_id = ?",
      [id, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Notification not found" });
    }

    res.json({ message: "Notification deleted successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Delete failed" });
  }
};

module.exports = {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification
};
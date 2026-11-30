const db = require('../db');
const { createNotification } = require("../services/notificationService");
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");


// ============================
// CREATE ANNOUNCEMENT
// ============================


exports.createAnnouncement = async (req, res) => {
  const senderId = Number(req.user.userId);
  const { message, sendToAll, groupIds = [] } = req.body;

  try {
    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Announcement message cannot be empty." });
    }

    if (!sendToAll && (!Array.isArray(groupIds) || groupIds.length === 0)) {
      return res.status(400).json({ message: "Please select at least one group." });
    }

    // 1️⃣ Resolve recipients
    let recipients = [];
    if (sendToAll) {
      const query = "SELECT id FROM userstable WHERE id <> ?";
      const params = [senderId];
      const [rows] = await db.query(query, params);
      recipients = rows.map(r => r.id);
    } else {
      const placeholders = groupIds.map(() => "?").join(",");
      const [rows] = await db.query(
        `SELECT DISTINCT user_id
         FROM group_members
         WHERE group_id IN (${placeholders})`,
        [...groupIds]
      );
      recipients = rows.map(r => r.user_id);
    }

    recipients = [...new Set(recipients)].filter(Boolean);

    // 2️⃣ Perform database inserts
    const [insert] = await db.query(
      `INSERT INTO announcements (message, created_by, type)
       VALUES (?, ?, ?)`,
      [message.trim(), senderId, sendToAll ? "all_users" : "group"]
    );

    const announcementId = insert.insertId;

    if (!sendToAll && groupIds.length > 0) {
      const values = groupIds.map(gid => [announcementId, gid]);
      await db.query(
        `INSERT INTO announcement_groups (announcement_id, group_id)
         VALUES ?`,
        [values]
      );
    }

    if (recipients.length > 0) {
      const values = recipients.map(uid => [announcementId, uid]);
      await db.query(
        `INSERT IGNORE INTO announcements_recipients (announcement_id, user_id)
         VALUES ?`,
        [values]
      );

      /* ✅ FAST NOTIFICATIONS */
      await Promise.all(
        recipients.map(uid =>
          createNotification({
            user_id: uid,
            event_type: "ANNOUNCEMENT",
            reference_id: announcementId,
            reference_table: "announcements",
            title: "New Announcement",
            message: message.trim()
          })
        )
      );
    }

    // 🔥 ACTIVITY LOG (CREATE ANNOUNCEMENT)
    logActivity({
      userId: senderId,
      module: MODULES.SYSTEM || "SYSTEM",
      action: ACTIONS.CREATE,
      entityType: "announcement",
      entityId: announcementId,
      description: `Sent announcement to ${sendToAll ? "all users" : (recipients.length ? recipients.length + " user(s)" : "selected group(s)")}`,
      newValue: {
        message: message.trim(),
        type: sendToAll ? "all_users" : "group",
        group_ids: sendToAll ? [] : groupIds,
        total_recipients: recipients.length
      },
      req
    });

    res.json({ success: true, message: "Announcement sent successfully" });

  } catch (err) {
    console.error("createAnnouncement error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


// ============================
// GET ANNOUNCEMENTS FOR ME
// ============================
exports.getMyAnnouncements = async (req, res) => {
  const userId = Number(req.user.userId);

  try {
    const [rows] = await db.query(
      `
      SELECT 
        a.id,
        a.message,
        a.created_at,
        a.type,
        CONCAT(u.firstname,' ',u.lastname) AS creator,

        MAX(ar.is_read) AS is_read,

        JSON_ARRAYAGG(
          JSON_OBJECT(
            'id', g.id,
            'name', g.name
          )
        ) AS groups_json

      FROM announcements a

      JOIN announcements_recipients ar 
        ON ar.announcement_id = a.id

      JOIN userstable u
        ON u.id = a.created_by

      LEFT JOIN announcement_groups ag
        ON ag.announcement_id = a.id

      LEFT JOIN user_groups g
        ON g.id = ag.group_id

      WHERE 
        ar.user_id = ?

      GROUP BY a.id
      ORDER BY a.id DESC
      `,
      [userId]
    );

    res.json(rows);
  } catch (err) {
    console.error("getMyAnnouncements error:", err);
    res.status(500).json({ message: "Server error" });
  }
};




// ============================
// CREATED BY ME
// ============================
exports.getCreatedByMe = async (req, res) => {
  const userId = Number(req.user.userId);

  const [rows] = await db.query(
    `
    SELECT 
      a.id,
      a.message,
      a.created_at,
      a.type,

      JSON_ARRAYAGG(
        JSON_OBJECT(
          'id', g.id,
          'name', g.name
        )
      ) AS groups_json

    FROM announcements a
    LEFT JOIN announcement_groups ag 
      ON ag.announcement_id = a.id

    LEFT JOIN user_groups g
      ON g.id = ag.group_id

    WHERE a.created_by = ?

    GROUP BY a.id
    ORDER BY a.id DESC
    `,
    [userId]
  );

  res.json(rows);
};




// ============================
// UNREAD COUNT
// ============================
exports.getUnreadCount = async (req, res) => {
  const userId = req.user.userId;

  try {
    const [recRows] = await db.query(
      `SELECT COUNT(*) AS unread
       FROM announcements_recipients
       WHERE user_id = ? AND is_read = 0`,
      [userId]
    );

    const [notifRows] = await db.query(
      `SELECT COUNT(*) AS unread
       FROM notifications
       WHERE user_id = ? AND (UPPER(event_type) = 'ANNOUNCEMENT' OR reference_table = 'announcements' OR LOWER(title) LIKE '%announcement%') AND is_read = 0`,
      [userId]
    );

    const unreadCount = Math.max(recRows[0]?.unread || 0, notifRows[0]?.unread || 0);

    res.json({ unread: unreadCount, count: unreadCount });
  } catch (err) {
    console.error("getUnreadCount error:", err);
    res.status(500).json({ unread: 0, count: 0 });
  }
};

// ============================
// MARK ALL AS READ
// ============================
exports.markRead = async (req, res) => {
  const userId = req.user.userId;
  const { announcementId } = req.body;

  try {
    if (announcementId) {
      await db.query(
        `UPDATE announcements_recipients 
         SET is_read = 1 
         WHERE user_id = ? AND announcement_id = ?`,
        [userId, announcementId]
      );
      await db.query(
        `UPDATE notifications
         SET is_read = 1
         WHERE user_id = ? AND event_type = 'ANNOUNCEMENT' AND reference_id = ?`,
        [userId, announcementId]
      );
    } else {
      await db.query(
        `UPDATE announcements_recipients 
         SET is_read = 1 
         WHERE user_id = ?`,
        [userId]
      );
      await db.query(
        `UPDATE notifications
         SET is_read = 1
         WHERE user_id = ? AND event_type = 'ANNOUNCEMENT'`,
        [userId]
      );
    }

    res.json({ message: "Marked as read" });
  } catch (err) {
    console.error("markRead error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

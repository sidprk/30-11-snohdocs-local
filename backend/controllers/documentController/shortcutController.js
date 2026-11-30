const db = require("../../db");
const { logActivity } = require("../../utils/activityLogger");
const { MODULES, ACTIONS } = require("../../helpers/activity");

// Get all shortcuts for the logged-in user
exports.getShortcuts = async (req, res) => {
  const userId = req.user.userId;

  try {
    const query = `
      SELECT 
        s.id,
        s.folder_id,
        s.created_at,
        f.name,
        f.color,
        f.path,
        f.parent_id
      FROM user_folder_shortcuts s
      JOIN folders f ON f.id = s.folder_id
      WHERE s.user_id = ? AND f.is_deleted = 0
      ORDER BY s.created_at DESC
    `;

    const [shortcuts] = await db.query(query, [userId]);
    res.json(shortcuts);
  } catch (error) {
    console.error("Error fetching folder shortcuts:", error);
    res.status(500).json({ message: "Failed to fetch shortcuts" });
  }
};

// Add folder to user's shortcuts
exports.addShortcut = async (req, res) => {
  const userId = req.user.userId;
  const { folderId } = req.body;

  if (!folderId) {
    return res.status(400).json({ message: "Folder ID is required" });
  }

  try {
    // 1. Verify that folder exists
    const [folders] = await db.query(
      "SELECT id, name, color, path FROM folders WHERE id = ? AND is_deleted = 0",
      [folderId]
    );

    if (folders.length === 0) {
      return res.status(404).json({ message: "Folder not found" });
    }

    const folder = folders[0];

    // 2. Insert into user_folder_shortcuts
    await db.query(
      `INSERT INTO user_folder_shortcuts (user_id, folder_id) 
       VALUES (?, ?) 
       ON DUPLICATE KEY UPDATE created_at = CURRENT_TIMESTAMP`,
      [userId, folderId]
    );

    // 3. Log activity
    logActivity({
      userId: userId,
      module: MODULES.FOLDER,
      action: ACTIONS.CREATE,
      entityType: "folder_shortcut",
      entityId: folderId,
      description: `Added shortcut for folder "${folder.name}"`,
      newValue: { folder_id: folderId, name: folder.name },
      req
    });

    res.status(201).json({
      message: "Shortcut added successfully",
      shortcut: {
        folder_id: folder.id,
        name: folder.name,
        color: folder.color,
        path: folder.path
      }
    });
  } catch (error) {
    console.error("Error adding folder shortcut:", error);
    res.status(500).json({ message: "Failed to add shortcut" });
  }
};

// Remove folder from user's shortcuts
exports.removeShortcut = async (req, res) => {
  const userId = req.user.userId;
  const folderId = req.params.folderId;

  if (!folderId) {
    return res.status(400).json({ message: "Folder ID is required" });
  }

  try {
    const [result] = await db.query(
      "DELETE FROM user_folder_shortcuts WHERE user_id = ? AND folder_id = ?",
      [userId, folderId]
    );

    // Log activity
    logActivity({
      userId: userId,
      module: MODULES.FOLDER,
      action: ACTIONS.DELETE,
      entityType: "folder_shortcut",
      entityId: folderId,
      description: `Removed shortcut for folder ID ${folderId}`,
      oldValue: { folder_id: folderId },
      req
    });

    res.json({ message: "Shortcut removed successfully" });
  } catch (error) {
    console.error("Error removing folder shortcut:", error);
    res.status(500).json({ message: "Failed to remove shortcut" });
  }
};

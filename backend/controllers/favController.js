const db = require("../db");
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");

exports.AddToFav = async (req, res) => {
  const { id } = req.params;
  const { is_favourite } = req.body; // 0 or 1

  try {
    // 1) check versions first
    const [vRows] = await db.query("SELECT * FROM versions WHERE id = ?", [id]);
    if (vRows && vRows.length > 0) {
      const versionItem = vRows[0];
      // it's a version id
      await db.query("UPDATE versions SET is_favourite = ? WHERE id = ?", [
        is_favourite ? 1 : 0,
        id,
      ]);
      const [row] = await db.query("SELECT * FROM versions WHERE id = ?", [id]);

      logActivity({
        userId: req.user.userId,
        module: MODULES.DOCUMENT,
        action: ACTIONS.UPDATE,
        entityType: "version",
        entityId: id,
        description: `${is_favourite ? "Added" : "Removed"} version "${versionItem.filename || id}" ${is_favourite ? "to" : "from"} favourites`,
        oldValue: { is_favourite: versionItem.is_favourite },
        newValue: { is_favourite: is_favourite ? 1 : 0 },
        req
      });

      return res.json({ success: true, version: row[0], isVersion: true });
    }

    // 2) otherwise update documents table (original)
    const [dRows] = await db.query("SELECT * FROM documents WHERE id = ?", [id]);
    if (dRows && dRows.length > 0) {
      const docItem = dRows[0];
      await db.query("UPDATE documents SET is_favourite = ? WHERE id = ? ", [
        is_favourite ? 1 : 0,
        id,
      ]);
      const [row] = await db.query("SELECT * FROM documents WHERE id = ?", [id]);

      logActivity({
        userId: req.user.userId,
        module: MODULES.DOCUMENT,
        action: ACTIONS.UPDATE,
        entityType: "document",
        entityId: id,
        description: `${is_favourite ? "Added" : "Removed"} document "${docItem.filename || id}" ${is_favourite ? "to" : "from"} favourites`,
        oldValue: { is_favourite: docItem.is_favourite },
        newValue: { is_favourite: is_favourite ? 1 : 0 },
        req
      });

      return res.json({ success: true, document: row[0], isVersion: false });
    }

    return res.status(404).json({ success: false, message: "Not found" });
  } catch (err) {
    console.error("AddToFav error:", err);
    res.status(500).json({ message: "Failed to update favourite", error: err });
  }
};

exports.getFavDocuments = async (req, res) => {
  const userId = req.user.userId;

  try {
    // Single optimized query to get favourite documents with latest versions
    const [files] = await db.query(
      `SELECT 
                COALESCE(v.id, d.id) as id,
                COALESCE(v.filename, d.filename) as filename,
                COALESCE(v.filepath, d.filepath) as filepath,
                COALESCE(v.size, d.size) as size,
                d.id as document_id, 
                COALESCE(v.upload_date, d.upload_date) as upload_date,
                d.user_id,
                d.folder_id,
                d.is_pinned,
                d.is_deleted,
                d.summary,
                d.mimetype,
                d.file_type,
                d.metadata,
                d.size,
                d.updated_at,
                d.is_favourite,
                f.path AS folder_path,
                CASE 
                    WHEN v.id IS NOT NULL THEN true 
                    ELSE false 
                END as is_latest_version,
                COALESCE(v.version_number, 0) as version_number
             FROM documents d 
             LEFT JOIN folders f ON d.folder_id = f.id 
             LEFT JOIN (
                  SELECT 
                      v1.document_id,
                      v1.filename,
                      v1.filepath, 
                      v1.upload_date,
                      v1.version_number,
                      v1.id,
                      v1.size
                  FROM versions v1
                  INNER JOIN (
                      SELECT 
                          document_id, 
                          MAX(version_number) as max_version
                      FROM versions 
                      GROUP BY document_id
                  ) v2 ON v1.document_id = v2.document_id AND v1.version_number = v2.max_version
              ) v ON d.id = v.document_id
             WHERE d.user_id = ? 
               AND d.is_favourite = 1  
               AND d.is_deleted = 0`,
      [userId]
    );

    // Normalize slashes for frontend
    const normalizedFiles = files.map((f) => ({
      ...f,
      filepath: f.filepath ? f.filepath.replace(/\\/g, "/") : null,
    }));

    res.json({ files: normalizedFiles });
  } catch (err) {
    console.error("Get favourite documents error:", err);
    res.status(500).json({ message: "Failed to fetch favourites" });
  }
};
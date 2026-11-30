const fs = require("fs");
const db = require("../db"); // apna db path adjust kar lena

const autoDeleteOldTrash = async () => {
  try {
    console.log("🧹 Auto delete started...");

    // ================= DOCUMENTS =================
    const [docs] = await db.query(`
      SELECT id, filepath 
      FROM documents 
      WHERE is_deleted = 1 
      AND deleted_at < NOW() - INTERVAL 15 DAY
    `);

    const docIds = docs.map(d => d.id);
    
    let versionIdsToDelete = [];
    let uniqueFilesToCheck = [];
    
    if (docIds.length > 0) {
      const [versionsToDelete] = await db.query("SELECT id, filepath FROM versions WHERE document_id IN (?)", [docIds]);
      versionIdsToDelete = versionsToDelete.map(v => v.id);
      
      const allFilesToCheck = [
        ...docs.filter((d) => d.filepath).map((d) => d.filepath),
        ...versionsToDelete.filter((v) => v.filepath).map((v) => v.filepath)
      ];
      
      uniqueFilesToCheck = [...new Set(allFilesToCheck)];
    }

    // 🗑️ Physical files delete (SAFE DELETE)
    for (const filepath of uniqueFilesToCheck) {
      if (fs.existsSync(filepath)) {
        const queryDocIds = docIds.length > 0 ? docIds : [-1];
        const queryVerIds = versionIdsToDelete.length > 0 ? versionIdsToDelete : [-1];
        
        const [sharedDocs] = await db.query(
          "SELECT id FROM documents WHERE filepath = ? AND id NOT IN (?)",
          [filepath, queryDocIds]
        );
        
        const [sharedVers] = await db.query(
          "SELECT id FROM versions WHERE filepath = ? AND id NOT IN (?)",
          [filepath, queryVerIds]
        );

        if (sharedDocs.length === 0 && sharedVers.length === 0) {
          try {
            fs.unlinkSync(filepath);
          } catch (err) {
            console.error("❌ File delete error:", err);
          }
        }
      }
    }

    // 🗑️ Delete versions first (IMPORTANT)
    if (docIds.length > 0) {
      await db.query(
        "DELETE FROM versions WHERE document_id IN (?)",
        [docIds]
      );

      // 🗑️ Delete documents
      await db.query(
        "DELETE FROM documents WHERE id IN (?)",
        [docIds]
      );
    }

    // ================= FOLDERS =================
    const [folders] = await db.query(`
      SELECT id 
      FROM folders 
      WHERE is_deleted = 1 
      AND deleted_at < NOW() - INTERVAL 15 DAY
    `);

    const folderIds = folders.map(f => f.id);

    if (folderIds.length > 0) {
      await db.query(
        "DELETE FROM folders WHERE id IN (?)",
        [folderIds]
      );
    }

    console.log("✅ Auto delete completed");
  } catch (err) {
    console.error("❌ Auto delete error:", err);
  }
};

module.exports = {
  autoDeleteOldTrash,
};
const fs = require("fs");
const path = require("path");
const db = require("../db");
const { generateFolderId } = require("../helpers/generateFolderId");
const { getRelativeFilePath } = require("../helpers/fileHelper");

/**
 * Recursively scans `uploads/templates/` on disk and seeds missing default
 * folders & templates into `template_folders` and `templates` DB tables.
 */
async function seedSystemTemplates() {
  let systemTemplatesDir = path.join(process.cwd(), "uploads", "templates");

  // Prefer backend/uploads/templates if running from workspace root
  const backendSubDir = path.join(process.cwd(), "backend", "uploads", "templates");
  if (fs.existsSync(backendSubDir)) {
    systemTemplatesDir = backendSubDir;
  }

  if (!fs.existsSync(systemTemplatesDir)) {
    try {
      fs.mkdirSync(systemTemplatesDir, { recursive: true });
      console.log("📁 Created default system templates folder:", systemTemplatesDir);
    } catch (e) {
      console.error("❌ Failed to create system templates folder:", e.message);
      return;
    }
  }

  console.log("🔍 Scanning system templates directory:", systemTemplatesDir);

  try {
    await scanAndSeedDir(systemTemplatesDir, null);
    console.log("✅ System default templates auto-seeding completed.");
  } catch (err) {
    console.error("❌ Error auto-seeding system templates:", err);
  }
}

async function scanAndSeedDir(dirPath, parentFolderId) {
  const items = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const item of items) {
    const fullPath = path.join(dirPath, item.name);

    if (item.isDirectory()) {
      const folderName = item.name;

      // Skip storage timestamp folders (e.g., "20260825120451")
      if (/^\d{10,}$/.test(folderName)) {
        continue;
      }

      // Check if folder exists in DB
      const [existing] = await db.query(
        "SELECT id FROM template_folders WHERE name = ? AND parent_id <=> ? AND is_deleted = 0",
        [folderName, parentFolderId]
      );

      let folderDbId;
      if (existing.length > 0) {
        folderDbId = existing[0].id;
      } else {
        const storageFolderId = generateFolderId();
        const [res] = await db.query(
          `INSERT INTO template_folders (name, parent_id, user_id, storage_folder_id, is_system)
           VALUES (?, ?, NULL, ?, 1)`,
          [folderName, parentFolderId, storageFolderId]
        );
        folderDbId = res.insertId;
        console.log(`🌱 Auto-seeded default template folder: "${folderName}" (ID: ${folderDbId})`);
      }

      // Recurse into subdirectories
      await scanAndSeedDir(fullPath, folderDbId);

    } else if (item.isFile()) {
      const fileName = item.name;
      const ext = path.extname(fileName).toLowerCase();

      // Ignore hidden or temporary files
      if (fileName.startsWith(".") || fileName.startsWith("~$")) continue;

      const [existing] = await db.query(
        "SELECT id FROM templates WHERE filename = ? AND folder_id <=> ? AND is_deleted = 0",
        [fileName, parentFolderId]
      );

      if (existing.length === 0) {
        const relativePath = getRelativeFilePath(fullPath);
        const stats = fs.statSync(fullPath);

        let fileType = "other";
        if (ext.match(/^(docx|doc)$/)) fileType = "docx";
        else if (ext.match(/^(xlsx|xls)$/)) fileType = "xlsx";
        else if (ext.match(/^(pptx|ppt)$/)) fileType = "pptx";
        else if (ext.match(/^(txt)$/)) fileType = "txt";

        const [res] = await db.query(
          `INSERT INTO templates (name, filename, filepath, mimetype, size, user_id, storage_folder_id, file_type, folder_id, is_system)
           VALUES (?, ?, ?, ?, ?, 1, 'system_templates', ?, ?, 1)`,
          [
            path.basename(fileName, ext),
            fileName,
            relativePath,
            "application/octet-stream",
            stats.size || 0,
            fileType,
            parentFolderId
          ]
        );
        console.log(`🌱 Auto-seeded default template: "${fileName}" (ID: ${res.insertId})`);
      }
    }
  }
}

module.exports = { seedSystemTemplates };

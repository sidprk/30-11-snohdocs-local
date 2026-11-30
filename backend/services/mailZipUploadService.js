const fs = require("fs");
const path = require("path");
const unzipper = require("unzipper");
const mime = require("mime-types");
const db = require("../db");
const { findOrCreateFolder } = require("./folderMappingService");
const { createNotification } = require("./notificationService");

const { handleMailDocument } = require("./mailUploadAdapterService");
const { logMailEvent } = require("../utils/mailLogger");

/* ===============================
   HELPERS
Prefix functions remain unchanged
=============================== */

// Recursively scan directory
function scanDirectory(baseDir, currentDir = "", result = { folders: [], files: [] }) {
  const fullPath = path.join(baseDir, currentDir);
  const items = fs.readdirSync(fullPath);

  for (const item of items) {
    const itemFullPath = path.join(fullPath, item);
    const stat = fs.statSync(itemFullPath);
    const relativePath = currentDir ? `${currentDir}/${item}` : item;

    if (stat.isDirectory()) {
      result.folders.push(relativePath);
      scanDirectory(baseDir, relativePath, result);
    } else {
      result.files.push({
        fullPath: itemFullPath,
        relativePath,
        filename: item,
        size: stat.size,
        mimetype: mime.lookup(item) || "application/octet-stream"
      });
    }
  }

  return result;
}

/* ===============================
   MAIN ZIP HANDLER
=============================== */
async function handleZipMailUpload({ userId, zipPath, mailMeta }) {
  const mailConfigId = mailMeta.mailConfigId;
  logMailEvent(userId, mailConfigId, "📦 ZIP archive attachment detected. Commencing unzipping...", "info");

  const extractBaseDir = path.join(
    "temp",
    "unzip",
    `${userId}_${Date.now()}`
  );

  fs.mkdirSync(extractBaseDir, { recursive: true });

  try {
    /* ===============================
       1️⃣ UNZIP FILE
    =============================== */
    await fs
      .createReadStream(zipPath)
      .pipe(unzipper.Extract({ path: extractBaseDir }))
      .promise();

    /* ===============================
       2️⃣ SCAN FOLDERS & FILES
    =============================== */
    const { folders, files } = scanDirectory(extractBaseDir);
    logMailEvent(userId, mailConfigId, `🗂️ Extracted archive contents: ${folders.length} folder(s), ${files.length} file(s).`, "info");

    /* ===============================
       3️⃣ CREATE CONTAINER FOLDER
    =============================== */
    const baseName = path.basename(mailMeta.zipFilename || zipPath, path.extname(mailMeta.zipFilename || zipPath))
      .replace(/^\d+_/g, ""); // Remove Date.now() prefix if present

    const cleanBaseName = baseName
      .toString()
      .trim()
      .replace(/[<>:"/\\|?*]/g, "")
      .replace(/\s+/g, " ")
      .substring(0, 60);

    let zipBaseName = cleanBaseName;
    let counter = 1;
    while (true) {
      const [existing] = await db.query(
        `SELECT id FROM folders WHERE path = ? AND user_id = ?`,
        [zipBaseName, userId]
      );
      if (existing.length === 0) {
        break;
      }
      zipBaseName = `${cleanBaseName} (${counter})`;
      counter++;
    }

    logMailEvent(userId, mailConfigId, `📁 Creating ZIP container folder: "${zipBaseName}" at root...`, "info");
    const zipContainer = await findOrCreateFolder({
      name: zipBaseName,
      parentId: null,
      userId
    });

    /* ===============================
       4️⃣ CREATE NESTED SUBFOLDERS
    =============================== */
    const createdFolders = new Map(); // full path inside DB → folderId

    const sortedFolders = folders.sort((a, b) => {
      return a.split("/").length - b.split("/").length;
    });

    for (const folderPath of sortedFolders) {
      const parts = folderPath.split("/");
      let currentPath = zipContainer.path;
      let parentId = zipContainer.id;

      for (const part of parts) {
        currentPath = `${currentPath}/${part}`;

        if (createdFolders.has(currentPath)) {
          parentId = createdFolders.get(currentPath);
          continue;
        }

        const [existing] = await db.query(
          `SELECT id FROM folders WHERE path = ? AND user_id = ?`,
          [currentPath, userId]
        );

        let folderId;

        if (existing.length) {
          folderId = existing[0].id;
        } else {
          logMailEvent(userId, mailConfigId, `📁 Creating directory in system: "${currentPath}"`, "info");
          const [inserted] = await db.query(
            `INSERT INTO folders (name, path, user_id, parent_id)
             VALUES (?, ?, ?, ?)`,
            [part, currentPath, userId, parentId]
          );
          folderId = inserted.insertId;
        }

        createdFolders.set(currentPath, folderId);
        parentId = folderId;
      }
    }

    /* ===============================
       5️⃣ PROCESS FILES ONE BY ONE
    =============================== */
    for (const file of files) {
      const folderPath = file.relativePath.includes("/")
        ? file.relativePath.substring(0, file.relativePath.lastIndexOf("/"))
        : null;

      let folderId;
      if (folderPath) {
        const fullFolderPath = `${zipContainer.path}/${folderPath}`;
        folderId = createdFolders.get(fullFolderPath) || zipContainer.id;
      } else {
        folderId = zipContainer.id;
      }

      logMailEvent(userId, mailConfigId, `📄 Importing ZIP file component: "${file.filename}" into folder ID: ${folderId}`, "info");

      await handleMailDocument({
        user: { userId },
        file: {
          path: file.fullPath,
          originalname: file.filename,
          mimetype: file.mimetype,
          size: file.size
        },
        mailMeta: {
          ...mailMeta,
          folderId, // 👈 Nest inside the correct container/subfolder
          isFromZip: true // 👈 Flag to skip versioning/folder routing in adapter
        }
      });
    }

    logMailEvent(userId, mailConfigId, "✅ Successfully processed and indexed all zip archive contents.", "success");

    // Send final notification for the ZIP container folder import
    try {
      await createNotification({
        user_id: userId,
        event_type: "EMAIL_DOCUMENT_IMPORTED",
        reference_id: zipContainer.id,
        reference_table: "folders",
        title: "ZIP Folder Imported from Email",
        message: `ZIP archive "${zipBaseName}" imported successfully. Created folder "${zipBaseName}" at root containing ${files.length} files.`
      });
    } catch (notifErr) {
      console.error("❌ Notification error (zip):", notifErr.message);
    }

  } catch (err) {
    logMailEvent(userId, mailConfigId, `❌ Failed to process zip archive: ${err.message}`, "error");
    throw err;
  } finally {
    // 🔥 PREVENT DISK SPACE & STORAGE BLOAT - Safe Recursive Temp Cleanups
    try {
      if (fs.existsSync(extractBaseDir)) {
        fs.rmSync(extractBaseDir, { recursive: true, force: true });
        console.log(`🧹 [ZIP Service] Cleaned up temporary directory: ${extractBaseDir}`);
      }
    } catch (e) {
      console.error("❌ ZIP Service folder cleanup error:", e.message);
    }

    try {
      if (fs.existsSync(zipPath)) {
        fs.unlinkSync(zipPath);
        console.log(`🧹 [ZIP Service] Cleaned up zip file: ${zipPath}`);
      }
    } catch (e) {
      console.error("❌ ZIP Service zip file cleanup error:", e.message);
    }
  }
}

module.exports = { handleZipMailUpload };
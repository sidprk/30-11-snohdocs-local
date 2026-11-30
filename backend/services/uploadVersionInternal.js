const fs = require("fs");
const path = require("path");
const db = require("../db");
const { normalizeFilePath, getAbsoluteFilePath, ensureFolders, safeMoveFile } = require("../helpers/fileHelper");
const { processDocument } = require("./processDocument");


async function getNextVersionNumber(documentId) {
  const [rows] = await db.query(
    "SELECT MAX(version_number) as maxVersion FROM versions WHERE document_id = ?",
    [documentId]
  );
  const max = rows[0]?.maxVersion || 0;
  return max + 1;
}

/**
 * Internal service to handle uploading a new version of an existing document.
 * @param {Object} params
 * @param {Object} params.user - User object containing userId
 * @param {Object} params.file - File object (from multer or similar)
 * @param {number} params.documentId - ID of the document to version
 * @returns {Promise<Object>} - Contains versionId
 */
async function uploadVersionInternal({ user, file, documentId, skipProcessing = false }) {
  const userId = user.userId;

  // 1️⃣ Fetch original document
  const [docs] = await db.query(
    "SELECT * FROM documents WHERE id = ? AND user_id = ?",
    [documentId, userId]
  );

  if (!docs.length) {
    throw new Error("Document not found or access denied");
  }

  const document = docs[0];
  const storageFolderId = document.storage_folder_id;

  // 2️⃣ Ensure version folders exist
  await ensureFolders(storageFolderId);

  // 3️⃣ Get next version number
  const versionNumber = await getNextVersionNumber(documentId);
  const versionPhysicalName = `v${versionNumber}_${file.originalname}`;
  
  // Define where the new version will live (root of storage folder)
  const finalPath = path.join("uploads", storageFolderId, versionPhysicalName);
  const absoluteFinalPath = path.join(process.cwd(), finalPath);

  // 4️⃣ Move new file to final destination
  await safeMoveFile(file.path, absoluteFinalPath);

  /* ================================================== 
     5️⃣ FIRST VERSION -> MOVE ORIGINAL (ONCE)
  ================================================== */
  if (versionNumber === 1) {
    // Current document filepath in DB is usually the original file
    const originalPath = getAbsoluteFilePath(document.filepath);
    const versionsDir = path.join(process.cwd(), "uploads", storageFolderId, "versions");
    
    if (!fs.existsSync(versionsDir)) {
        fs.mkdirSync(versionsDir, { recursive: true });
    }

    const movedOriginalPath = path.join(versionsDir, document.filename);

    if (fs.existsSync(originalPath) && originalPath !== movedOriginalPath) {
      await safeMoveFile(originalPath, movedOriginalPath);

      // Update documents table to point to the moved original (now a version conceptually)
      // and mark it as a versioned document
      const relativeMovedPath = path.relative(process.cwd(), movedOriginalPath);
      await db.query(
        `UPDATE documents SET filepath = ?, isVersion = 1, updated_at = NOW() WHERE id = ?`,
        [normalizeFilePath(relativeMovedPath), documentId]
      );
    }
  }

  /* ==================================================
     6️⃣ VERSION > 1 -> MOVE PREVIOUS VERSION TO /versions
  ================================================== */
  if (versionNumber > 1) {
    const prevVersionNumber = versionNumber - 1;
    const [prevVersions] = await db.query(
        "SELECT * FROM versions WHERE document_id = ? AND version_number = ?",
        [documentId, prevVersionNumber]
    );

    if (prevVersions.length) {
        const prevV = prevVersions[0];
        const prevAbsPath = getAbsoluteFilePath(prevV.filepath);
        const versionsDir = path.join(process.cwd(), "uploads", storageFolderId, "versions");
        
        const prevMovedPath = path.join(versionsDir, path.basename(prevAbsPath));

        if (fs.existsSync(prevAbsPath) && prevAbsPath !== prevMovedPath) {
            await safeMoveFile(prevAbsPath, prevMovedPath);

            const relativePrevMovedPath = path.relative(process.cwd(), prevMovedPath);
            await db.query(
                `UPDATE versions SET filepath = ? WHERE id = ?`,
                [normalizeFilePath(relativePrevMovedPath), prevV.id]
            );
        }
    }
  }

  // 7️⃣ Insert NEW VERSION into DB
  let versionSize = fs.statSync(absoluteFinalPath).size;
  try {
    const { compressDocumentFile } = require("./document/compressionService");
    const compRes = await compressDocumentFile(absoluteFinalPath);
    if (compRes.compressed) versionSize = compRes.compressedSize;
  } catch (compErr) {
    console.error("Pre-insert version compression failed in uploadVersionInternal:", compErr);
  }

  const [result] = await db.query(
    `INSERT INTO versions 
    (document_id, version_number, filepath, filename, size, uploaded_by, upload_date, storage_folder_id)
    VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)`,
    [
      documentId,
      versionNumber,
      normalizeFilePath(finalPath),
      file.originalname,
      versionSize,
      userId,
      storageFolderId
    ]
  );

  // 8️⃣ Trigger AI Processing (Summary, RAG)
  if (!skipProcessing) {
    console.log(`🧠 [Internal] Triggering processDocument for version: ${result.insertId}`);
    processDocument(
      absoluteFinalPath,
      result.insertId,    // versionId as the main ID
      file.originalname,
      true                // isVersion = true
    ).catch(err => console.error("❌ AI Processing failed for version:", err));
  }

  return { 
    versionId: result.insertId,
    versionNumber: versionNumber,
    filepath: finalPath
  };
}

module.exports = { uploadVersionInternal };
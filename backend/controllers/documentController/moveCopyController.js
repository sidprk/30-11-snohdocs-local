// documentController.js
// add comment
const db = require("../../db");
const path = require("path");
const fs = require("fs");
const axios = require("axios");
const FormData = require("form-data");
const mime = require("mime-types");
// import XLSX from "xlsx";
const normalizeFilePath = (filePath) => filePath.replace(/\\/g, "/");
const jwt = require("jsonwebtoken");
const JSZip = require("jszip");
const { Readable } = require("stream");
const crypto = require("crypto");
// const { runPythonConversion } = require("../../utils/runPython");
const { createNotification } = require("../../services/notificationService");
const { processDocument } = require("../../services/processDocument");
const { logActivity } = require("../../utils/activityLogger");
const { MODULES, ACTIONS } = require("../../helpers/activity");
const {
  //  normalizeFilePath,
  getRelativeFilePath,
  getAbsoluteFilePath,
  resolveFileFromDBPath,
  ensureFolders,
} = require("../../helpers/fileHelper");
const { generateFolderId } = require("../../helpers/generateFolderId");
const {
  getActiveCopyrightText,
  getWatermarkedBuffer,
} = require("../../services/document/watermarkService");
const {
  resolveFilePath,
  getActualFilePath,
  getFileAbsolutePath,
} = require("../../services/document/filePathService");
const { getNextVersionNumber } = require("../../services/document/versionService");
const { buildBulkInsertSQL } = require("../../services/document/excelPatchService");
const {
  performRealConversion,
  runLibreOfficeConvert,
  runPythonConversion,
} = require("../../services/document/conversionService");


exports.moveDocument = async (req, res) => {
  const {
    documentIds,
    documentId,
    folderIds,
    folderId,
    fileIds,
    target_folder_id,
    targetFolderId
  } = req.body;

  const userId = req.user.userId;

  const finalTargetFolderId = targetFolderId || target_folder_id || null;

  const docIds = Array.isArray(documentIds)
    ? documentIds.map(Number)
    : Array.isArray(fileIds)
      ? fileIds.map(Number)
      : documentId
        ? [Number(documentId)]
        : [];

  const fldIds = Array.isArray(folderIds)
    ? folderIds.map(Number)
    : folderId
      ? [Number(folderId)]
      : [];

  if (!docIds.length && !fldIds.length) {
    return res.status(400).json({ message: "Nothing to move." });
  }

  if (finalTargetFolderId && fldIds.includes(Number(finalTargetFolderId))) {
    return res.status(400).json({ message: "Cannot move a folder into itself." });
  }

  try {
    const userRole = req.user.role;
    const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;

    let targetFolderPath = "";
    if (finalTargetFolderId) {
      let targetQuery = "SELECT id, path FROM folders WHERE id = ?";
      let targetParams = [finalTargetFolderId];
      if (userRole !== "Super Admin" && !hasGeneralAccess) {
        targetQuery += " AND user_id = ?";
        targetParams.push(userId);
      }

      const [folder] = await db.query(targetQuery, targetParams);

      if (!folder.length) {
        return res.status(404).json({
          message: "Target folder not found or access denied."
        });
      }
      targetFolderPath = folder[0].path;
    }

    /* ============================================================
       ✅ CONSOLIDATE DOCUMENT IDS (WITHOUT VERSION ID CLASHES)
       ============================================================ */
    const finalDocIds = [...new Set(docIds)];

    /* ============================================================
       ✅ MOVE DOCUMENTS
       ============================================================ */
    if (finalDocIds.length) {
      const placeholders = finalDocIds.map(() => "?").join(",");
      let moveQuery = `SELECT id FROM documents WHERE id IN (${placeholders}) AND is_deleted = 0`;
      let moveParams = [...finalDocIds];

      if (userRole !== "Super Admin" && !hasGeneralAccess) {
        moveQuery += " AND user_id = ?";
        moveParams.push(userId);
      }

      const [docs] = await db.query(moveQuery, moveParams);

      if (docs.length !== finalDocIds.length) {
        const validDocIds = docs.map(d => d.id);

        if (validDocIds.length === 0 && !fldIds.length) {
          return res.status(404).json({
            message: "Documents not found or access denied."
          });
        }

        if (validDocIds.length > 0) {
          const validPlaceholders = validDocIds.map(() => "?").join(",");
          let updateQuery = `UPDATE documents SET folder_id = ? WHERE id IN (${validPlaceholders})`;
          let updateParams = [finalTargetFolderId, ...validDocIds];
          if (userRole !== "Super Admin" && !hasGeneralAccess) {
            updateQuery += " AND user_id = ?";
            updateParams.push(userId);
          }
          await db.query(updateQuery, updateParams);
          console.log("📂 MOVED DOCUMENTS (subset):", validDocIds);

          if (finalTargetFolderId) {
            const { propagateSharingToChild } = require("../../services/shareService");
            for (const docId of validDocIds) {
              await propagateSharingToChild(docId, "document", finalTargetFolderId);
            }
          }
        }
      } else {
        let updateQuery = `UPDATE documents SET folder_id = ? WHERE id IN (${placeholders})`;
        let updateParams = [finalTargetFolderId, ...finalDocIds];
        if (userRole !== "Super Admin" && !hasGeneralAccess) {
          updateQuery += " AND user_id = ?";
          updateParams.push(userId);
        }
        await db.query(updateQuery, updateParams);
        console.log("📂 MOVED DOCUMENTS:", finalDocIds);

        if (finalTargetFolderId) {
          const { propagateSharingToChild } = require("../../services/shareService");
          for (const docId of finalDocIds) {
            await propagateSharingToChild(docId, "document", finalTargetFolderId);
          }
        }
      }
    }

    /* ============================================================
       ✅ MOVE FOLDERS
       ============================================================ */
    if (fldIds.length) {
      const folderPlaceholders = fldIds.map(() => "?").join(",");

      let folderQuery = `SELECT id, name, path FROM folders WHERE id IN (${folderPlaceholders}) AND is_deleted = 0`;
      let folderParams = [...fldIds];
      if (userRole !== "Super Admin" && !hasGeneralAccess) {
        folderQuery += " AND user_id = ?";
        folderParams.push(userId);
      }

      const [folders] = await db.query(folderQuery, folderParams);

      if (folders.length > 0) {
        for (const folder of folders) {
          const oldPath = folder.path;
          const newPath = targetFolderPath ? `${targetFolderPath}/${folder.name}` : folder.name;

          // 1️⃣ Update the folder itself (parent_id and path)
          let updateFolderQuery = `UPDATE folders SET parent_id = ?, path = ? WHERE id = ?`;
          let updateFolderParams = [finalTargetFolderId, newPath, folder.id];
          if (userRole !== "Super Admin" && !hasGeneralAccess) {
            updateFolderQuery += " AND user_id = ?";
            updateFolderParams.push(userId);
          }
          await db.query(updateFolderQuery, updateFolderParams);

          // 2️⃣ Update all subfolders recursively
          let updateSubfoldersQuery = `UPDATE folders SET path = CONCAT(?, SUBSTRING(path, CHAR_LENGTH(?) + 1)) WHERE path LIKE ?`;
          let updateSubfoldersParams = [newPath, oldPath, `${oldPath}/%`];
          if (userRole !== "Super Admin" && !hasGeneralAccess) {
            updateSubfoldersQuery += " AND user_id = ?";
            updateSubfoldersParams.push(userId);
          }
          await db.query(updateSubfoldersQuery, updateSubfoldersParams);

          if (finalTargetFolderId) {
            const { propagateSharingToChild } = require("../../services/shareService");
            await propagateSharingToChild(folder.id, "folder", finalTargetFolderId);
          }
        }
        console.log("📁 MOVED FOLDERS AND UPDATED PATHS:", folders.map(f => f.id));
      }
    }

    // 🔥 ACTIVITY LOG
    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.UPDATE,
      entityType: "document",
      description: `Moved ${finalDocIds.length} file(s) and ${fldIds.length} folder(s) to ${finalTargetFolderId || "root"}`,
      req
    });

    return res.json({
      message: "Move successful",
      movedDocuments: finalDocIds.length,
      movedFolders: fldIds.length
    });

  } catch (err) {
    console.error("Move error:", err);
    res.status(500).json({ message: "Server error" });
  }
};




// Helper to strictly sanitize folder ID to positive integer or null
const sanitizeFolderId = (val) => {
  if (val === null || val === undefined || val === "" || val === "null" || val === "undefined") return null;
  const num = Number(val);
  return !isNaN(num) && num > 0 ? num : null;
};

// Unique name generator for files (e.g. Report (1).docx)
const generateUniqueFilename = async (baseFilename, targetFolderId) => {
  const normTargetId = sanitizeFolderId(targetFolderId);
  const ext = path.extname(baseFilename);
  let baseName = path.basename(baseFilename, ext);
  const match = baseName.match(/^(.*?)(?: \((\d+)\))?$/);
  if (match && match[1]) {
    baseName = match[1];
  }

  let query = "SELECT filename FROM documents WHERE is_deleted = 0 AND ";
  let params = [];
  if (normTargetId) {
    query += "folder_id = ?";
    params.push(normTargetId);
  } else {
    query += "folder_id IS NULL";
  }

  const [rows] = await db.query(query, params);
  const existingNames = new Set(rows.map(r => (r.filename || "").toLowerCase()));

  if (!existingNames.has(baseFilename.toLowerCase())) {
    return baseFilename;
  }

  let counter = 1;
  let candidate = `${baseName} (${counter})${ext}`;
  while (existingNames.has(candidate.toLowerCase())) {
    counter++;
    candidate = `${baseName} (${counter})${ext}`;
  }
  return candidate;
};

// Unique name generator for folders (e.g. Projects (1))
const generateUniqueFolderName = async (baseFolderName, targetParentId) => {
  const normParentId = sanitizeFolderId(targetParentId);
  let baseName = baseFolderName;
  const match = baseName.match(/^(.*?)(?: \((\d+)\))?$/);
  if (match && match[1]) {
    baseName = match[1];
  }

  let query = "SELECT name FROM folders WHERE is_deleted = 0 AND ";
  let params = [];
  if (normParentId) {
    query += "parent_id = ?";
    params.push(normParentId);
  } else {
    query += "parent_id IS NULL";
  }

  const [rows] = await db.query(query, params);
  const existingNames = new Set(rows.map(r => (r.name || "").toLowerCase()));

  if (!existingNames.has(baseFolderName.toLowerCase())) {
    return baseFolderName;
  }

  let counter = 1;
  let candidate = `${baseName} (${counter})`;
  while (existingNames.has(candidate.toLowerCase())) {
    counter++;
    candidate = `${baseName} (${counter})`;
  }
  return candidate;
};

// Check conflicts before copy/paste
exports.checkCopyConflicts = async (req, res) => {
  try {
    const {
      fileIds,
      folderIds,
      documentIds,
      documentId,
      folderId,
      target_folder_id,
      targetFolderId
    } = req.body;

    const finalTargetFolderId = sanitizeFolderId(targetFolderId !== undefined ? targetFolderId : target_folder_id);

    const docIds = Array.isArray(fileIds)
      ? fileIds.map(Number)
      : Array.isArray(documentIds)
        ? documentIds.map(Number)
        : documentId
          ? [Number(documentId)]
          : [];

    const fldIds = Array.isArray(folderIds)
      ? folderIds.map(Number)
      : folderId
        ? [Number(folderId)]
        : [];

    if (!docIds.length && !fldIds.length) {
      return res.json({ hasConflicts: false, fileConflicts: [], folderConflicts: [], totalConflicts: 0 });
    }

    // 1. Fetch existing documents in target folder
    let targetDocQuery = "SELECT id, filename, size, updated_at, upload_date FROM documents WHERE is_deleted = 0 AND ";
    let targetDocParams = [];
    if (finalTargetFolderId) {
      targetDocQuery += "folder_id = ?";
      targetDocParams.push(finalTargetFolderId);
    } else {
      targetDocQuery += "folder_id IS NULL";
    }
    const [targetDocs] = await db.query(targetDocQuery, targetDocParams);
    const targetDocMap = new Map();
    targetDocs.forEach(d => {
      if (d.filename) targetDocMap.set(d.filename.toLowerCase(), d);
    });

    // 2. Fetch existing folders in target folder
    let targetFolderQuery = "SELECT id, name, updated_at, created_at FROM folders WHERE is_deleted = 0 AND ";
    let targetFolderParams = [];
    if (finalTargetFolderId) {
      targetFolderQuery += "parent_id = ?";
      targetFolderParams.push(finalTargetFolderId);
    } else {
      targetFolderQuery += "parent_id IS NULL";
    }
    const [targetFolders] = await db.query(targetFolderQuery, targetFolderParams);
    const targetFolderMap = new Map();
    targetFolders.forEach(f => {
      if (f.name) targetFolderMap.set(f.name.toLowerCase(), f);
    });

    // 3. Check file conflicts
    const fileConflicts = [];
    if (docIds.length > 0) {
      const placeholders = docIds.map(() => "?").join(",");
      const [sourceDocs] = await db.query(
        `SELECT id, filename, size, updated_at, upload_date FROM documents WHERE id IN (${placeholders}) AND is_deleted = 0`,
        docIds
      );

      for (const srcDoc of sourceDocs) {
        if (!srcDoc.filename) continue;
        const existing = targetDocMap.get(srcDoc.filename.toLowerCase());
        if (existing) {
          const suggestedName = await generateUniqueFilename(srcDoc.filename, finalTargetFolderId);
          fileConflicts.push({
            id: srcDoc.id,
            type: "file",
            name: srcDoc.filename,
            suggestedName,
            sourceSize: srcDoc.size,
            sourceUpdatedAt: srcDoc.updated_at || srcDoc.upload_date,
            existingId: existing.id,
            existingName: existing.filename,
            existingSize: existing.size,
            existingUpdatedAt: existing.updated_at || existing.upload_date
          });
        }
      }
    }

    // 4. Check folder conflicts
    const folderConflicts = [];
    if (fldIds.length > 0) {
      const placeholders = fldIds.map(() => "?").join(",");
      const [sourceFolders] = await db.query(
        `SELECT id, name, updated_at, created_at FROM folders WHERE id IN (${placeholders}) AND is_deleted = 0`,
        fldIds
      );

      for (const srcFolder of sourceFolders) {
        if (!srcFolder.name) continue;
        const existing = targetFolderMap.get(srcFolder.name.toLowerCase());
        if (existing) {
          const suggestedName = await generateUniqueFolderName(srcFolder.name, finalTargetFolderId);

          // Check duplicate files count inside if merged
          const [srcFolderFiles] = await db.query(
            "SELECT filename FROM documents WHERE folder_id = ? AND is_deleted = 0",
            [srcFolder.id]
          );
          const [destFolderFiles] = await db.query(
            "SELECT filename FROM documents WHERE folder_id = ? AND is_deleted = 0",
            [existing.id]
          );
          const destFileSet = new Set(destFolderFiles.map(f => (f.filename || "").toLowerCase()));
          const duplicateFileNames = srcFolderFiles
            .filter(f => f.filename && destFileSet.has(f.filename.toLowerCase()))
            .map(f => f.filename);

          folderConflicts.push({
            id: srcFolder.id,
            type: "folder",
            name: srcFolder.name,
            suggestedName,
            existingId: existing.id,
            existingName: existing.name,
            duplicateFilesCount: duplicateFileNames.length,
            duplicateFileNames
          });
        }
      }
    }

    return res.json({
      hasConflicts: fileConflicts.length > 0 || folderConflicts.length > 0,
      fileConflicts,
      folderConflicts,
      totalConflicts: fileConflicts.length + folderConflicts.length
    });
  } catch (err) {
    console.error("checkCopyConflicts error:", err);
    return res.status(500).json({ error: "Failed to check copy conflicts" });
  }
};

const copyFolderRecursive = async ({
  sourceFolderId,
  targetFolderId,
  userId,
  targetParentPath,
  folderNameOverride = null,
  folderResolution = "rename", // "rename" | "merge" | "skip"
  folderFilesResolution = "rename", // "rename" | "replace" | "skip"
  isRootOfCopy = false
}) => {
  const normTargetFolderId = sanitizeFolderId(targetFolderId);

  /* 1️⃣ Get source folder */
  const [folderRows] = await db.query(
    "SELECT id, name, path, color FROM folders WHERE id = ? AND is_deleted = 0",
    [sourceFolderId]
  );

  if (!folderRows.length) return null;
  const sourceFolder = folderRows[0];

  let newFolderId = null;
  let newPath = null;
  let newName = sourceFolder.name;

  if (isRootOfCopy) {
    if (folderResolution === "skip") {
      return { skipped: true };
    }

    // Check if folder with same name exists in normTargetFolderId
    let existQuery = "SELECT id, name, path FROM folders WHERE is_deleted = 0 AND name = ? AND ";
    let existParams = [sourceFolder.name];
    if (normTargetFolderId) {
      existQuery += "parent_id = ?";
      existParams.push(normTargetFolderId);
    } else {
      existQuery += "parent_id IS NULL";
    }
    const [existingFolders] = await db.query(existQuery, existParams);

    if (existingFolders.length > 0) {
      if (folderResolution === "merge") {
        // Merge into existing folder
        newFolderId = existingFolders[0].id;
        newPath = existingFolders[0].path;
        newName = existingFolders[0].name;
      } else {
        // "rename" (Keep Both) or override
        newName = folderNameOverride || (await generateUniqueFolderName(sourceFolder.name, normTargetFolderId));
      }
    } else if (folderNameOverride) {
      newName = folderNameOverride;
    }
  }

  // If not merging into existing folder, create new folder row
  if (!newFolderId) {
    newPath = targetParentPath ? `${targetParentPath}/${newName}` : newName;
    const [insertResult] = await db.query(
      "INSERT INTO folders (name, path, user_id, parent_id, color) VALUES (?, ?, ?, ?, ?)",
      [newName, newPath, userId, normTargetFolderId, sourceFolder.color || "#FFD700"]
    );
    newFolderId = insertResult.insertId;

    if (normTargetFolderId) {
      try {
        const { propagateSharingToChild } = require("../../services/shareService");
        await propagateSharingToChild(newFolderId, "folder", normTargetFolderId);
      } catch (err) {
        console.warn("Share propagation warning:", err.message);
      }
    }
  }

  /* 3️⃣ Copy documents (including metadata and versions) - DO NOT FILTER BY user_id */
  const [docs] = await db.query(
    "SELECT * FROM documents WHERE folder_id = ? AND is_deleted = 0",
    [sourceFolderId]
  );

  for (const doc of docs) {
    let finalDocFilename = doc.filename;

    // Check if duplicate document already exists in newFolderId
    const [existingDocs] = await db.query(
      "SELECT id, filename FROM documents WHERE folder_id = ? AND filename = ? AND is_deleted = 0",
      [newFolderId, doc.filename]
    );

    if (existingDocs.length > 0) {
      if (folderFilesResolution === "skip") {
        // Skip duplicate files inside folder
        continue;
      } else if (folderFilesResolution === "replace") {
        // Soft delete existing file in target folder
        await db.query(
          "UPDATE documents SET is_deleted = 1, deleted_at = NOW() WHERE id = ?",
          [existingDocs[0].id]
        );
        finalDocFilename = doc.filename;
      } else {
        // "rename" (Keep Both)
        finalDocFilename = await generateUniqueFilename(doc.filename, newFolderId);
      }
    }

    // A. Copy document row
    const [insertDoc] = await db.query(
      `INSERT INTO documents
       (filename, filepath, mimetype, size, user_id, folder_id, summary, isVersion, storage_folder_id, is_favourite, file_type, version, metadata, mail_attachment_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        finalDocFilename,
        doc.filepath,
        doc.mimetype,
        doc.size,
        userId,
        newFolderId,
        doc.summary || null,
        doc.isVersion || 0,
        doc.storage_folder_id || null,
        doc.is_favourite || 0,
        doc.file_type || null,
        doc.version || 1,
        doc.metadata ? (typeof doc.metadata === "object" ? JSON.stringify(doc.metadata) : doc.metadata) : null,
        doc.mail_attachment_id || null
      ]
    );

    const newDocumentId = insertDoc.insertId;

    if (newFolderId) {
      try {
        const { propagateSharingToChild } = require("../../services/shareService");
        await propagateSharingToChild(newDocumentId, "document", newFolderId);
      } catch (err) {}
    }

    // Trigger RAG indexing for copied document safely in background without blocking
    const absolutePath = resolveFileFromDBPath(doc.filepath);
    if (absolutePath && fs.existsSync(absolutePath) && process.env.RAG_URL) {
      setImmediate(() => {
        processDocument(absolutePath, newDocumentId, finalDocFilename, false, true, userId).catch(err => {
          console.error(`❌ RAG Copy indexing failed for document ${newDocumentId}:`, err.message);
        });
      });
    }

    // B. Copy document's versions
    const [versions] = await db.query(
      "SELECT * FROM versions WHERE document_id = ? AND is_deleted = 0",
      [doc.id]
    );

    for (const v of versions) {
      const [insertVersion] = await db.query(
        `INSERT INTO versions
         (document_id, version_number, filepath, comment, uploaded_by, filename, size, summary, file_type, metadata, storage_folder_id, is_favourite)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newDocumentId,
          v.version_number,
          v.filepath,
          v.comment || null,
          v.uploaded_by || userId,
          v.filename,
          v.size,
          v.summary || null,
          v.file_type || null,
          v.metadata ? (typeof v.metadata === "object" ? JSON.stringify(v.metadata) : v.metadata) : null,
          v.storage_folder_id || null,
          v.is_favourite || 0
        ]
      );

      const newVersionId = insertVersion.insertId;
      const vAbsolutePath = resolveFileFromDBPath(v.filepath);
      if (vAbsolutePath && fs.existsSync(vAbsolutePath) && process.env.RAG_URL) {
        setImmediate(() => {
          processDocument(vAbsolutePath, newVersionId, v.filename, true, true, userId).catch(err => {
            console.error(`❌ RAG Copy indexing failed for version ${newVersionId}:`, err.message);
          });
        });
      }
    }
  }

  /* 4️⃣ Find child folders - DO NOT FILTER BY user_id */
  const [childFolders] = await db.query(
    "SELECT id FROM folders WHERE parent_id = ? AND is_deleted = 0",
    [sourceFolderId]
  );

  /* 5️⃣ Recursive copy of subfolders */
  for (const child of childFolders) {
    await copyFolderRecursive({
      sourceFolderId: child.id,
      targetFolderId: newFolderId,
      userId,
      targetParentPath: newPath,
      folderFilesResolution,
      isRootOfCopy: false
    });
  }

  return { success: true, folderId: newFolderId };
};

exports.copyFile = async (req, res) => {
  const userId = req.user.userId;
  const userRole = req.user.role;
  const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;

  const {
    documentIds,
    folderIds,
    documentId,
    folderId,
    fileIds,
    target_folder_id,
    targetFolderId,
    resolutions,
    resolutionMode
  } = req.body;

  /* ✅ Normalize target folder */
  const finalTargetFolderId = sanitizeFolderId(targetFolderId !== undefined ? targetFolderId : target_folder_id);

  /* ✅ Normalize documents */
  const docIds = Array.isArray(documentIds)
    ? documentIds.map(Number)
    : Array.isArray(fileIds)
      ? fileIds.map(Number)
      : documentId
        ? [Number(documentId)]
        : [];

  /* ✅ Normalize folders */
  const fldIds = Array.isArray(folderIds)
    ? folderIds.map(Number)
    : folderId
      ? [Number(folderId)]
      : [];

  if (!docIds.length && !fldIds.length) {
    return res.status(400).json({ error: "Nothing to copy." });
  }

  if (finalTargetFolderId && fldIds.includes(Number(finalTargetFolderId))) {
    return res.status(400).json({ error: "Cannot copy a folder into itself." });
  }

  let targetFolderPath = "";

  try {
    /* ✅ Validate target folder + get path */
    if (finalTargetFolderId) {
      let targetQuery = "SELECT id, path FROM folders WHERE id = ?";
      let targetParams = [finalTargetFolderId];
      if (userRole !== "Super Admin" && !hasGeneralAccess) {
        targetQuery += " AND user_id = ?";
        targetParams.push(userId);
      }

      const [targetRows] = await db.query(targetQuery, targetParams);
      if (!targetRows.length) {
        return res.status(404).json({ error: "Target folder not found." });
      }

      targetFolderPath = targetRows[0].path;
    }

    let copiedDocsCount = 0;
    let skippedDocsCount = 0;
    let replacedDocsCount = 0;
    let copiedFoldersCount = 0;
    let skippedFoldersCount = 0;

    /* ============================================================
       ✅ COPY DOCUMENTS (FILES)
       ============================================================ */
    const uniqueDocIds = [...new Set(docIds)];

    for (const docId of uniqueDocIds) {
      const [docs] = await db.query(
        "SELECT * FROM documents WHERE id = ? AND is_deleted = 0",
        [docId]
      );

      if (!docs.length) continue;
      const doc = docs[0];

      // Check if duplicate document already exists in target folder
      let existQuery = "SELECT id, filename FROM documents WHERE filename = ? AND is_deleted = 0 AND ";
      let existParams = [doc.filename];
      if (finalTargetFolderId) {
        existQuery += "folder_id = ?";
        existParams.push(finalTargetFolderId);
      } else {
        existQuery += "folder_id IS NULL";
      }
      const [existingDocs] = await db.query(existQuery, existParams);

      let filenameToUse = doc.filename;

      if (existingDocs.length > 0) {
        const action = (resolutions?.files && resolutions.files[doc.id]) ||
          resolutions?.defaultAction ||
          (resolutions && resolutions[doc.id]) ||
          resolutionMode ||
          "rename";

        if (action === "skip") {
          skippedDocsCount++;
          continue;
        } else if (action === "replace") {
          // Soft delete existing document with same filename
          await db.query(
            "UPDATE documents SET is_deleted = 1, deleted_at = NOW() WHERE id = ?",
            [existingDocs[0].id]
          );
          filenameToUse = doc.filename;
          replacedDocsCount++;
        } else {
          // "rename" (Keep Both)
          filenameToUse = await generateUniqueFilename(doc.filename, finalTargetFolderId);
        }
      }

      /* ==============================
         INSERT COPIED DOCUMENT ROW
      ============================== */
      const [insertDoc] = await db.query(
        `INSERT INTO documents
         (filename, filepath, mimetype, size, user_id, folder_id, summary, isVersion, storage_folder_id, is_favourite, file_type, version, metadata, mail_attachment_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          filenameToUse,
          doc.filepath,
          doc.mimetype,
          doc.size,
          userId,
          finalTargetFolderId,
          doc.summary || null,
          doc.isVersion || 0,
          doc.storage_folder_id || null,
          doc.is_favourite || 0,
          doc.file_type || null,
          doc.version || 1,
          doc.metadata ? (typeof doc.metadata === "object" ? JSON.stringify(doc.metadata) : doc.metadata) : null,
          doc.mail_attachment_id || null,
        ]
      );
      const newDocumentId = insertDoc.insertId;

      if (finalTargetFolderId) {
        try {
          const { propagateSharingToChild } = require("../../services/shareService");
          await propagateSharingToChild(newDocumentId, "document", finalTargetFolderId);
        } catch (err) {}
      }

      // Trigger RAG indexing safely in background without blocking
      const absolutePath = resolveFileFromDBPath(doc.filepath);
      if (absolutePath && fs.existsSync(absolutePath) && process.env.RAG_URL) {
        setImmediate(() => {
          processDocument(absolutePath, newDocumentId, filenameToUse, false, true, userId).catch(err => {
            console.error(`❌ RAG Copy indexing failed for document ${newDocumentId}:`, err.message);
          });
        });
      }

      /* ==============================
         COPY ALL VERSIONS
      ============================== */
      const [versions] = await db.query(
        "SELECT * FROM versions WHERE document_id = ? AND is_deleted = 0",
        [docId]
      );

      for (const v of versions) {
        const [insertVersion] = await db.query(
          `INSERT INTO versions
           (document_id, version_number, filepath, comment, uploaded_by, filename, size, summary, file_type, metadata, storage_folder_id, is_favourite)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newDocumentId,
            v.version_number,
            v.filepath,
            v.comment || null,
            v.uploaded_by || userId,
            v.filename,
            v.size,
            v.summary || null,
            v.file_type || null,
            v.metadata ? (typeof v.metadata === "object" ? JSON.stringify(v.metadata) : v.metadata) : null,
            v.storage_folder_id || null,
            v.is_favourite || 0
          ]
        );

        const newVersionId = insertVersion.insertId;
        const vAbsolutePath = resolveFileFromDBPath(v.filepath);
        if (vAbsolutePath && fs.existsSync(vAbsolutePath) && process.env.RAG_URL) {
          setImmediate(() => {
            processDocument(vAbsolutePath, newVersionId, v.filename, true, true, userId).catch(err => {
              console.error(`❌ RAG Copy indexing failed for version ${newVersionId}:`, err.message);
            });
          });
        }
      }

      copiedDocsCount++;
    }

    /* ============================================================
       ✅ COPY FOLDERS
       ============================================================ */
    if (fldIds.length) {
      for (const fId of fldIds) {
        const fldAction = (resolutions?.folders && resolutions.folders[fId]) ||
          resolutions?.defaultAction ||
          (resolutions && resolutions[fId]) ||
          resolutionMode ||
          "rename";

        if (fldAction === "skip") {
          skippedFoldersCount++;
          continue;
        }

        const folderFilesRes = resolutions?.folderFilesResolution ||
          resolutions?.folderItemConflictAction ||
          resolutions?.defaultAction ||
          "rename";

        const result = await copyFolderRecursive({
          sourceFolderId: fId,
          targetFolderId: finalTargetFolderId,
          userId,
          targetParentPath: targetFolderPath,
          folderResolution: fldAction,
          folderFilesResolution: folderFilesRes,
          isRootOfCopy: true
        });

        if (result && !result.skipped) {
          copiedFoldersCount++;
        }
      }
    }

    // 🔥 ACTIVITY LOG
    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.CREATE,
      entityType: "copy",
      description: `Copied ${copiedDocsCount} file(s) and ${copiedFoldersCount} folder(s) to ${finalTargetFolderId || "root"}`,
      oldValue: { source_document_ids: docIds, source_folder_ids: fldIds },
      newValue: {
        target_folder_id: finalTargetFolderId,
        copied_documents: copiedDocsCount,
        copied_folders: copiedFoldersCount,
        skipped_documents: skippedDocsCount,
        replaced_documents: replacedDocsCount,
        skipped_folders: skippedFoldersCount
      },
      req
    });

    return res.json({
      message: "Copy successful",
      copiedDocuments: copiedDocsCount,
      copiedFolders: copiedFoldersCount,
      skippedDocuments: skippedDocsCount,
      replacedDocuments: replacedDocsCount,
      skippedFolders: skippedFoldersCount
    });

  } catch (err) {
    console.error("Copy error:", err);
    return res.status(500).json({ error: err.message || "Server error" });
  }
};





// add comment  in code....

// ✅ Recursive helper to build folder hierarchy
async function getFolderTree(folderId, userId) {
  const [folderRows] = await db.query(
    "SELECT * FROM folders WHERE id = ? AND user_id = ?",
    [folderId, userId]
  );
  if (!folderRows.length) return null;

  const folder = folderRows[0];

  // Fetch all direct child folders
  const [childFolders] = await db.query(
    "SELECT * FROM folders WHERE parent_id = ? AND user_id = ?",
    [folderId, userId]
  );

  // Fetch all files inside this folder
  const [files] = await db.query(
    "SELECT * FROM documents WHERE folder_id = ? AND user_id = ? AND is_deleted = 0",
    [folderId, userId]
  );

  // Build tree recursively for subfolders
  const children = [];
  for (const child of childFolders) {
    const childTree = await getFolderTree(child.id, userId);
    if (childTree) children.push(childTree);
  }

  return {
    ...folder,
    files,
    children,
  };
}


// exports.downloadFolder = async (req, res) => {
//   const folderId = req.params.id;
//   const userId = req.user.userId;

//   try {
//     const folderTree = await getFolderTree(folderId, userId);
//     if (!folderTree)
//       return res
//         .status(404)
//         .json({ message: "Folder not found or access denied." });

//     const zip = new JSZip();

//     // 🧠 Recursive function to add both files and folders correctly
//     const addToZip = async (zipInstance, folderNode) => {
//       // 1️⃣ Add all files inside current folder
//       for (const file of folderNode.files) {
//         try {
//           const absolutePath = path.join(__dirname, "..", file.filepath);
//           if (fs.existsSync(absolutePath)) {
//             const fileBuffer = fs.readFileSync(absolutePath);
//             zipInstance.file(file.filename, fileBuffer);
//           }
//         } catch (err) {
//           console.warn(`⚠️ Skipping file ${file.filename}:`, err.message);
//         }
//       }

//       // 2️⃣ Add all child folders
//       for (const child of folderNode.children) {
//         const childZip = zipInstance.folder(child.name);
//         await addToZip(childZip, child);
//       }
//     };

//     // Create root folder inside ZIP
//     // const rootZip = zip.folder(folderTree.name);
//     // await addToZip(rootZip, folderTree);
//     await addToZip(zip, folderTree);

//     // Generate and stream ZIP
//     const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
//     const zipName = `${folderTree.name}.zip`;

//     res.set({
//       "Content-Type": "application/zip",
//       "Content-Disposition": `attachment; filename="${zipName}"`,
//     });

//     const stream = Readable.from(zipBuffer);
//     stream.pipe(res);
//   } catch (err) {
//     console.error("❌ Error generating ZIP:", err);
//     res.status(500).json({ message: "Server error while creating ZIP" });
//   }
// };

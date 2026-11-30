// documentController.js
// add comment
const db = require("../../db");
const path = require("path");
const fs = require("fs");
const axios = require("axios");
const FormData = require("form-data");
const mime = require("mime-types");
const UPLOAD_DIR = path.join(process.cwd(), "uploads");
const normalizeFilePath = (filePath) => filePath.replace(/\\/g, "/");
const jwt = require("jsonwebtoken");
const JSZip = require("jszip");
const { Readable } = require("stream");
const crypto = require("crypto");
// const { runPythonConversion } = require("../../utils/runPython");
const { createNotification } = require("../../services/notificationService");
const { getIO } = require("../../socket");
const { getFolderUploadAccess, propagateSharingToChild } = require("../../services/shareService");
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
const { compressDocumentFile } = require("../../services/document/compressionService");
const { calculateFileHash } = require("../../utils/hashHelper");


exports.uploadChunk = async (req, res) => {
  try {
    const { fileName, chunkIndex } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: "No chunk uploaded" });
    }

    const safeFileName = path.basename(fileName || "");
    if (!safeFileName) {
      return res.status(400).json({ message: "Invalid fileName provided" });
    }

    const chunkDir = path.join(process.cwd(), "temp_chunks", safeFileName);

    await fs.promises.mkdir(chunkDir, { recursive: true });

    const chunkPath = path.join(chunkDir, `chunk_${chunkIndex}`);

    try {
      await fs.promises.rename(req.file.path, chunkPath);
    } catch (renameErr) {
      // Windows safe fallback: copyFile + unlink if rename fails due to lock/cross-device
      await fs.promises.copyFile(req.file.path, chunkPath);
      await fs.promises.unlink(req.file.path).catch(() => {});
    }

    res.json({ message: "Chunk uploaded" });
  } catch (err) {
    console.error("Chunk upload error:", err);
    res.status(500).json({ message: `Chunk upload failed: ${err.message}` });
  }
};


exports.mergeChunks = async (req, res) => {
  // Disable socket timeout for large file disk merges
  if (req.setTimeout) req.setTimeout(0);
  if (res.setTimeout) res.setTimeout(0);

  try {
    const { fileName, totalChunks, folder_id } = req.body;
    const userId = req.user.userId;

    const safeFileName = path.basename(fileName || "");
    const chunkDir = path.join(process.cwd(), "temp_chunks", safeFileName);

    let effectiveUserId = userId;
    let targetFolderOwnerId = userId;

    if (folder_id) {
      const access = await getFolderUploadAccess(folder_id, userId);
      if (!access.hasAccess) {
        if (fs.existsSync(chunkDir)) {
          fs.rmSync(chunkDir, { recursive: true, force: true });
        }
        return res.status(403).json({
          message: access.error || "You do not have permission to upload files to this folder.",
        });
      }
      effectiveUserId = access.folderOwnerId;
      targetFolderOwnerId = access.folderOwnerId;
    }

    const ALLOWED_EXTENSIONS = [
      "docx", "doc", "pdf",
      "xls", "xlsx", "csv",
      "ppt", "pptx",
      "jpg", "jpeg", "png",
      "json", "txt"
    ];
    const extName = path.extname(safeFileName || "").toLowerCase().replace(".", "");
    if (!ALLOWED_EXTENSIONS.includes(extName)) {
      if (fs.existsSync(chunkDir)) {
        fs.rmSync(chunkDir, { recursive: true, force: true });
      }
      return res.status(400).json({
        message: `File type .${extName} is not allowed.`
      });
    }

    // ===============================
    // ✅ DUPLICATE NAME LOGIC (same tera)
    // ===============================
    const dot = fileName.lastIndexOf(".");
    const base = dot === -1 ? fileName : fileName.substring(0, dot);
    const ext = dot === -1 ? "" : fileName.substring(dot);

    let safeName = fileName;

    const [existingRows] = await db.query(
      `SELECT filename FROM documents 
       WHERE folder_id ${folder_id ? "= ?" : "IS NULL"}
       AND filename = ?
       AND is_deleted = 0`,
      folder_id ? [folder_id, fileName] : [fileName]
    );

    if (existingRows.length > 0) {
      let counter = 1;

      while (true) {
        const candidateName = `${base}(${counter})${ext}`;

        const [duplicateCheck] = await db.query(
          `SELECT id FROM documents 
           WHERE folder_id ${folder_id ? "= ?" : "IS NULL"}
           AND filename = ?
           AND is_deleted = 0`,
          folder_id
            ? [folder_id, candidateName]
            : [candidateName]
        );

        if (duplicateCheck.length === 0) {
          safeName = candidateName;
          break;
        }

        counter++;
      }
    }

    // ===============================
    // 📁 CREATE STORAGE
    // ===============================
    const storageFolderId = generateFolderId();

    const mainDir = path.join("uploads", storageFolderId);
    const versionsDir = path.join(mainDir, "versions");

    await fs.promises.mkdir(mainDir, { recursive: true });
    await fs.promises.mkdir(versionsDir, { recursive: true });

    const finalFilePath = path.join(mainDir, safeName);

    // ===============================
    // 🔗 MERGE CHUNKS
    // ===============================
    const writeStream = fs.createWriteStream(finalFilePath);

    for (let i = 0; i < totalChunks; i++) {
      const chunkPath = path.join(chunkDir, `chunk_${i}`);

      if (!fs.existsSync(chunkPath)) {
        throw new Error(`Missing chunk ${i}`);
      }

      await new Promise((resolve, reject) => {
        const readStream = fs.createReadStream(chunkPath);
        const timer = setTimeout(() => reject(new Error(`Timeout reading chunk ${i}`)), 30000);
        readStream.pipe(writeStream, { end: false });

        readStream.on("end", () => { clearTimeout(timer); resolve(); });
        readStream.on("error", (err) => { clearTimeout(timer); reject(err); });
        writeStream.on("error", (err) => { clearTimeout(timer); reject(err); });
      });
    }
    writeStream.end();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timeout finalizing writeStream")), 30000);
      writeStream.on("finish", () => { clearTimeout(timer); resolve(); });
      writeStream.on("error", (err) => { clearTimeout(timer); reject(err); });
    });

    // ===============================
    // 🧹 CLEANUP
    // ===============================
    await fs.promises.rm(chunkDir, { recursive: true, force: true });

    const normalizedPath = normalizeFilePath(finalFilePath);

    let fileSize = (await fs.promises.stat(finalFilePath)).size;
    try {
      const compRes = await compressDocumentFile(finalFilePath);
      if (compRes.compressed) fileSize = compRes.compressedSize;
    } catch (compErr) {
      console.error("Pre-insert compression failed in mergeChunks:", compErr);
    }

    // ===============================
    // 💾 SAVE DB (same tera)
    // ===============================
    // 🔒 COMPLIANCE: Calculate SHA-256 Digital Fingerprint (BSA 2023 s.63 / SOC 2 PI1 / ISO 27001 A.8.28)
    let fileHash = null;
    try {
      fileHash = await calculateFileHash(finalFilePath);
    } catch (hashErr) {
      console.error("SHA-256 calculation failed in mergeChunks:", hashErr.message);
    }

    // 🔍 DUPLICATE DETECTION: Check if identical content hash already exists for this user
    let isDuplicateContent = false;
    let duplicateDocInfo = null;
    if (fileHash) {
      const [dupRows] = await db.query(
        `SELECT id, filename, folder_id, upload_date FROM documents 
         WHERE file_hash = ? AND user_id = ? AND is_deleted = 0 LIMIT 1`,
        [fileHash, userId]
      );
      if (dupRows.length > 0) {
        isDuplicateContent = true;
        duplicateDocInfo = dupRows[0];
        console.log(`⚠️ Duplicate content detected for ${safeName}: Matches document ID ${dupRows[0].id} (${dupRows[0].filename})`);
      }
    }

    const alertDateVal = req.body.alert_date || null;
    const alertLeadDaysVal = req.body.alert_lead_days !== undefined ? Number(req.body.alert_lead_days) : 0;
    const alertIntervalDaysVal = req.body.alert_interval_days !== undefined ? Number(req.body.alert_interval_days) : 1;
    const alertNotifyInAppVal = req.body.alert_notify_in_app === "false" || req.body.alert_notify_in_app === false ? 0 : 1;
    const alertNotifyEmailVal = req.body.alert_notify_email === "false" || req.body.alert_notify_email === false ? 0 : 1;

    const [result] = await db.query(
      `INSERT INTO documents 
      (filename, filepath, mimetype, size, user_id, folder_id, storage_folder_id, status, file_hash,
       alert_date, alert_lead_days, alert_interval_days, alert_notify_in_app, alert_notify_email)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`,
      [
        safeName,
        normalizedPath,
        "application/octet-stream",
        fileSize,
        userId,
        folder_id || null,
        storageFolderId,
        fileHash,
        alertDateVal,
        alertLeadDaysVal,
        alertIntervalDaysVal,
        alertNotifyInAppVal,
        alertNotifyEmailVal
      ]
    );
    const docId = result.insertId;
    let finalFolderId = folder_id || null;

    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.UPLOAD,
      entityType: "document",
      entityId: docId,
      description: isDuplicateContent
        ? `Uploaded document ${safeName} (SHA-256: ${fileHash}) - Duplicate content of doc #${duplicateDocInfo.id}`
        : `Uploaded document ${safeName} with SHA-256 digital fingerprint: ${fileHash}`,
      newValue: {
        filename: safeName,
        folder_id: folder_id || null,
        size: fileSize,
        file_hash: fileHash,
      },
      req,
    });

    if (req.body.organizeByMetadata === "true") {
      const aiResponse = await processDocument(finalFilePath, docId, safeName, false, false, effectiveUserId);
      if (aiResponse) {
        const aiData = aiResponse.metadata || {};
        const fileType = aiResponse.file_type || "other";
        const innerMeta = aiData.metadata || aiResponse.metadata || {};

        try {
          const { resolveFolderForManualUpload } = require("../../services/folderMappingService");
          const resolvedId = await resolveFolderForManualUpload({
            userId: effectiveUserId,
            fileType,
            metadata: innerMeta
          });

          if (resolvedId) {
            await db.query(
              "UPDATE documents SET folder_id = ? WHERE id = ?",
              [resolvedId, docId]
            );
            finalFolderId = resolvedId;
          }
        } catch (folderErr) {
          console.error("Failed to resolve manual upload folder:", folderErr);
        }
      }
    } else {
      processDocument(finalFilePath, docId, safeName, false, false, userId);
    }

    if (finalFolderId) {
      await propagateSharingToChild(docId, "document", finalFolderId);
    }

    if (targetFolderOwnerId !== userId) {
      try {
        const uploaderName = req.user.firstname || req.user.email || "A team member";
        await createNotification({
          user_id: targetFolderOwnerId,
          event_type: "DOCUMENT_UPLOADED",
          reference_id: docId,
          reference_table: "documents",
          title: "New File in Shared Folder",
          message: `${uploaderName} uploaded "${safeName}" to your shared folder`
        });
      } catch (e) {
        console.warn("Notification error:", e.message);
      }
    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
        io.emit("new_notification");
      }
    } catch (e) {}

    res.json({
      id: docId,
      filename: safeName,
      filepath: normalizedPath,
      folder_id: finalFolderId,
      fileHash: fileHash,
      isDuplicate: isDuplicateContent,
      duplicateOf: duplicateDocInfo ? { id: duplicateDocInfo.id, filename: duplicateDocInfo.filename } : null,
    });

  } catch (err) {
    console.error("Merge error:", err);
    res.status(500).json({ message: "Merge failed" });
  }
};



exports.uploadDocument = async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ message: "No files uploaded" });
    }

    const { folder_id } = req.body;
    const userId = req.user.userId;

    let effectiveUserId = userId;
    let targetFolderOwnerId = userId;

    if (folder_id) {
      const access = await getFolderUploadAccess(folder_id, userId);
      if (!access.hasAccess) {
        for (const f of req.files) {
          if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
        }
        return res.status(403).json({
          message: access.error || "You do not have permission to upload files to this folder.",
        });
      }
      effectiveUserId = access.folderOwnerId;
      targetFolderOwnerId = access.folderOwnerId;
    }
    const uploadsRoot = path.join(process.cwd(), "uploads");
    if (!fs.existsSync(uploadsRoot)) {
      fs.mkdirSync(uploadsRoot, { recursive: true });
    }


    const uploadedFiles = [];

    for (const file of req.files) {
      const originalName = file.originalname;

      const dot = originalName.lastIndexOf(".");
      const base = dot === -1 ? originalName : originalName.substring(0, dot);
      const ext = dot === -1 ? "" : originalName.substring(dot);

      let safeName = originalName;

      // ===============================
      // 🔁 DUPLICATE CHECK (same)
      // ===============================
      const [existingRows] = await db.query(
        `SELECT filename FROM documents 
         WHERE folder_id ${folder_id ? "= ?" : "IS NULL"}
         AND filename = ?
         AND is_deleted = 0`,
        folder_id ? [folder_id, originalName] : [originalName]
      );

      if (existingRows.length > 0) {
        let counter = 1;

        while (true) {
          const candidateName = `${base}(${counter})${ext}`;

          const [duplicateCheck] = await db.query(
            `SELECT id FROM documents 
             WHERE folder_id ${folder_id ? "= ?" : "IS NULL"}
             AND filename = ?
             AND is_deleted = 0`,
            folder_id
              ? [folder_id, candidateName]
              : [candidateName]
          );

          if (duplicateCheck.length === 0) {
            safeName = candidateName;
            break;
          }

          counter++;
        }
      }

      // ===============================
      // 📁 STORAGE (same)
      // ===============================
      const storageFolderId = generateFolderId();
      const mainDir = path.join(uploadsRoot, storageFolderId);
      const versionsDir = path.join(mainDir, "versions");

      await fs.promises.mkdir(mainDir, { recursive: true });
      await fs.promises.mkdir(versionsDir, { recursive: true });

      const finalFilePath = path.join(mainDir, safeName);

      await fs.promises.rename(file.path, finalFilePath);

      const relativePath = path.relative(process.cwd(), finalFilePath);
      const normalizedPath = normalizeFilePath(relativePath);

      let fileSize = file.size;
      try {
        const compRes = await compressDocumentFile(finalFilePath);
        if (compRes.compressed) fileSize = compRes.compressedSize;
      } catch (compErr) {
        console.error("Pre-insert compression failed in uploadDocument:", compErr);
      }

      const alertDateVal = req.body.alert_date || null;
      const alertLeadDaysVal = req.body.alert_lead_days !== undefined ? Number(req.body.alert_lead_days) : 0;
      const alertIntervalDaysVal = req.body.alert_interval_days !== undefined ? Number(req.body.alert_interval_days) : 1;
      const alertNotifyInAppVal = req.body.alert_notify_in_app === "false" || req.body.alert_notify_in_app === false ? 0 : 1;
      const alertNotifyEmailVal = req.body.alert_notify_email === "false" || req.body.alert_notify_email === false ? 0 : 1;

      // 🔒 COMPLIANCE: Calculate SHA-256 Digital Fingerprint (BSA 2023 s.63 / SOC 2 PI1 / ISO 27001 A.8.28)
      let fileHash = null;
      try {
        fileHash = await calculateFileHash(finalFilePath);
      } catch (hashErr) {
        console.error("SHA-256 calculation failed in uploadDocument:", hashErr.message);
      }

      // 🔍 DUPLICATE DETECTION: Check if identical content hash already exists for this user
      let isDuplicateContent = false;
      let duplicateDocInfo = null;
      if (fileHash) {
        const [dupRows] = await db.query(
          `SELECT id, filename, folder_id, upload_date FROM documents 
           WHERE file_hash = ? AND user_id = ? AND is_deleted = 0 LIMIT 1`,
          [fileHash, effectiveUserId]
        );
        if (dupRows.length > 0) {
          isDuplicateContent = true;
          duplicateDocInfo = dupRows[0];
          console.log(`⚠️ Duplicate content detected for ${safeName}: Matches document ID ${dupRows[0].id} (${dupRows[0].filename})`);
        }
      }

      const [result] = await db.query(
        `INSERT INTO documents 
        (filename, filepath, mimetype, size, user_id, folder_id, storage_folder_id, status, file_hash,
         alert_date, alert_lead_days, alert_interval_days, alert_notify_in_app, alert_notify_email)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`,
        [
          safeName,
          normalizedPath,
          file.mimetype,
          fileSize,
          userId,
          folder_id || null,
          storageFolderId,
          fileHash,
          alertDateVal,
          alertLeadDaysVal,
          alertIntervalDaysVal,
          alertNotifyInAppVal,
          alertNotifyEmailVal
        ]
      );
      // 🔥 ACTIVITY LOG (DOCUMENT UPLOAD)
      logActivity({
        userId: userId,
        module: MODULES.DOCUMENT,
        action: ACTIONS.UPLOAD,
        entityType: "document",
        entityId: result.insertId,
        description: isDuplicateContent
          ? `Uploaded document ${safeName} (SHA-256: ${fileHash}) - Duplicate content of doc #${duplicateDocInfo.id}`
          : `Uploaded document ${safeName} with SHA-256 digital fingerprint: ${fileHash}`,
        newValue: {
          filename: safeName,
          folder_id: folder_id || null,
          size: fileSize,
          file_hash: fileHash,
        },
        req,
      });

      const docId = result.insertId;
      let finalFolderId = folder_id || null;

      if (req.body.organizeByMetadata === "true") {
        const aiResponse = await processDocument(finalFilePath, docId, safeName, false, false, effectiveUserId);
        if (aiResponse) {
          const aiData = aiResponse.metadata || {};
          const fileType = aiResponse.file_type || "other";
          const innerMeta = aiData.metadata || aiResponse.metadata || {};

          try {
            const { resolveFolderForManualUpload } = require("../../services/folderMappingService");
            const resolvedId = await resolveFolderForManualUpload({
              userId: effectiveUserId,
              fileType,
              metadata: innerMeta
            });

            if (resolvedId) {
              await db.query(
                "UPDATE documents SET folder_id = ? WHERE id = ?",
                [resolvedId, docId]
              );
              finalFolderId = resolvedId;
            }
          } catch (folderErr) {
            console.error("Failed to resolve manual upload folder:", folderErr);
          }
        }
      } else {
        processDocument(finalFilePath, docId, safeName, false, false, userId);
      }

      if (finalFolderId) {
        await propagateSharingToChild(docId, "document", finalFolderId);
      }

      if (targetFolderOwnerId !== userId) {
        try {
          const uploaderName = req.user.firstname || req.user.email || "A team member";
          await createNotification({
            user_id: targetFolderOwnerId,
            event_type: "DOCUMENT_UPLOADED",
            reference_id: docId,
            reference_table: "documents",
            title: "New File in Shared Folder",
            message: `${uploaderName} uploaded "${safeName}" to your shared folder`
          });
        } catch (e) {
          console.warn("Notification error:", e.message);
        }
      }

      uploadedFiles.push({
        id: docId,
        filename: safeName,
        filepath: normalizedPath,
        folder_id: finalFolderId,
        fileHash: fileHash,
        isDuplicate: isDuplicateContent,
        duplicateOf: duplicateDocInfo ? { id: duplicateDocInfo.id, filename: duplicateDocInfo.filename } : null,
      });

    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
        io.emit("new_notification");
      }
    } catch (e) {}

    res.status(201).json({
      message: "Files uploaded successfully.",
      files: uploadedFiles,
    });
  } catch (err) {
    console.error("Upload error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.uploadFolder = async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ message: "No files uploaded." });
  }

  const ALLOWED_EXTENSIONS = [
    "docx", "doc", "pdf",
    "xls", "xlsx", "csv",
    "ppt", "pptx",
    "jpg", "jpeg", "png",
    "json", "txt"
  ];
  for (const file of req.files) {
    const extName = path.extname(file.originalname || "").toLowerCase().replace(".", "");
    if (!ALLOWED_EXTENSIONS.includes(extName)) {
      for (const f of req.files) {
        if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
      }
      return res.status(400).json({
        message: `File type .${extName} is not allowed.`
      });
    }
  }

  const parentFolderId = req.body.parentFolderId
    ? Number(req.body.parentFolderId)
    : null;

  const userId = req.user.userId;
  let effectiveUserId = userId;
  let targetFolderOwnerId = userId;

  if (parentFolderId) {
    const access = await getFolderUploadAccess(parentFolderId, userId);
    if (!access.hasAccess) {
      for (const f of req.files) {
        if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
      }
      return res.status(403).json({
        message: access.error || "You do not have permission to upload a folder here.",
      });
    }
    effectiveUserId = access.folderOwnerId;
    targetFolderOwnerId = access.folderOwnerId;
  }

  let relativePaths;

  try {
    relativePaths = JSON.parse(req.body.relativePaths);
  } catch (e) {
    return res.status(400).json({ message: "Invalid relativePaths." });
  }

  try {
    // ✅ Determine ROOT FOLDER ONCE
    const firstPathParts = relativePaths[0].split("/");
    const rootFolderName = firstPathParts[0];

    let finalRootName = rootFolderName;

    const [existingRoot] = await db.query(
      `SELECT id FROM folders 
       WHERE name = ?
       AND parent_id ${parentFolderId ? "= ?" : "IS NULL"}
       AND user_id = ?
       AND is_deleted = 0`,
      parentFolderId
        ? [rootFolderName, parentFolderId, effectiveUserId]
        : [rootFolderName, effectiveUserId]
    );

    if (existingRoot.length > 0) {
      let counter = 1;

      while (true) {
        const candidate = `${rootFolderName}(${counter})`;

        const [dupCheck] = await db.query(
          `SELECT id FROM folders 
           WHERE name = ?
           AND parent_id ${parentFolderId ? "= ?" : "IS NULL"}
           AND user_id = ?
           AND is_deleted = 0`,
          parentFolderId
            ? [candidate, parentFolderId, effectiveUserId]
            : [candidate, effectiveUserId]
        );

        if (dupCheck.length === 0) {
          finalRootName = candidate;
          break;
        }

        counter++;
      }
    }

    // ✅ CREATE ROOT ONLY ONCE
    let targetParentPath = "";
    if (parentFolderId) {
      const [parentFolder] = await db.query(
        "SELECT path FROM folders WHERE id = ?",
        [parentFolderId]
      );
      if (parentFolder.length > 0) {
        targetParentPath = parentFolder[0].path;
      }
    }
    const finalRootPath = targetParentPath ? `${targetParentPath}/${finalRootName}` : finalRootName;

    const [rootInsert] = await db.query(
      `INSERT INTO folders (name, path, user_id, parent_id)
       VALUES (?, ?, ?, ?)`,
      [
        finalRootName,
        finalRootPath,
        userId,
        parentFolderId,
      ]
    );

    const rootFolderId = rootInsert.insertId;
    
    if (parentFolderId) {
      const { propagateSharingToChild } = require("../../services/shareService");
      await propagateSharingToChild(rootFolderId, "folder", parentFolderId);
    }

    const uploadedFiles = [];
    // 🔥 ACTIVITY LOG (ROOT FOLDER CREATE)
    logActivity({
      userId: userId,
      module: MODULES.FOLDER,
      action: ACTIONS.CREATE,
      entityType: "folder",
      entityId: rootFolderId,
      description: `Created folder ${finalRootName}`,
      newValue: {
        folder_name: finalRootName,
        parent_id: parentFolderId || null
      },
      req
    });
    // ✅ PROCESS ALL FILES USING SAME ROOT
    for (let i = 0; i < req.files.length; i++) {
      const file = req.files[i];
      const relativePath = relativePaths[i];

      const parts = relativePath.split("/");

      let currentParentId = rootFolderId;
      let currentPath = finalRootPath;
      let deepestFolderId = rootFolderId;

      // ✅ Handle child folders only
      for (let j = 1; j < parts.length - 1; j++) {
        const folderName = parts[j];
        const nextPath = `${currentPath}/${folderName}`;

        const [existingFolder] = await db.query(
          `SELECT id FROM folders 
           WHERE name = ?
           AND parent_id = ?
           AND user_id = ?
           AND is_deleted = 0`,
          [folderName, currentParentId, effectiveUserId]
        );

        let folderId;

        if (existingFolder.length > 0) {
          folderId = existingFolder[0].id;
        } else {
          const [inserted] = await db.query(
            `INSERT INTO folders (name, path, user_id, parent_id)
             VALUES (?, ?, ?, ?)`,
            [folderName, nextPath, userId, currentParentId]
          );

          folderId = inserted.insertId;

          const { propagateSharingToChild } = require("../../services/shareService");
          await propagateSharingToChild(folderId, "folder", currentParentId);
        }

        currentParentId = folderId;
        currentPath = nextPath;
        deepestFolderId = folderId;
      }

      // ===============================
      // 📁 SAME STORAGE LOGIC (AS uploadDocument)
      // ===============================
      const uploadsRoot = path.join(process.cwd(), "uploads");

      if (!fs.existsSync(uploadsRoot)) {
        fs.mkdirSync(uploadsRoot, { recursive: true });
      }

      const storageFolderId = generateFolderId();

      const mainDir = path.join(uploadsRoot, storageFolderId);
      const versionsDir = path.join(mainDir, "versions");

      await fs.promises.mkdir(mainDir, { recursive: true });
      await fs.promises.mkdir(versionsDir, { recursive: true });

      const finalFilePath = path.join(mainDir, file.originalname);

      // move file from temp → final
      await fs.promises.rename(file.path, finalFilePath);

      const normalizedPath = normalizeFilePath(finalFilePath);

      let fileSize = file.size;
      try {
        const compRes = await compressDocumentFile(finalFilePath);
        if (compRes.compressed) fileSize = compRes.compressedSize;
      } catch (compErr) {
        console.error("Pre-insert compression failed in uploadFolder:", compErr);
      }

      // ===============================
      // 💾 DB INSERT
      // ===============================
      // 🔒 COMPLIANCE: Calculate SHA-256 Digital Fingerprint (BSA 2023 s.63 / SOC 2 PI1 / ISO 27001 A.8.28)
      let fileHash = null;
      try {
        fileHash = await calculateFileHash(finalFilePath);
      } catch (hashErr) {
        console.error("SHA-256 calculation failed in uploadFolder:", hashErr.message);
      }

      const [docResult] = await db.query(
        `INSERT INTO documents 
        (filename, filepath, mimetype, size, user_id, folder_id, storage_folder_id, status, file_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        [
          file.originalname,
          normalizedPath,
          file.mimetype,
          fileSize,
          userId,
          deepestFolderId,
          storageFolderId,
          fileHash,
        ]
      );

      if (deepestFolderId) {
        await propagateSharingToChild(docResult.insertId, "document", deepestFolderId);
      }

      // ✅ VERY IMPORTANT (frontend ko dena hai)
      uploadedFiles.push({
        id: docResult.insertId,
        filename: file.originalname,
        relativePath: relativePath,
        fileHash: fileHash,
      });

      processDocument(finalFilePath, docResult.insertId, file.originalname, false, false, userId);
    }

    if (targetFolderOwnerId !== userId) {
      try {
        const uploaderName = req.user.firstname || req.user.email || "A team member";
        await createNotification({
          user_id: targetFolderOwnerId,
          event_type: "FOLDER_UPLOADED",
          reference_id: rootFolderId,
          reference_table: "folders",
          title: "New Folder in Shared Folder",
          message: `${uploaderName} uploaded folder "${finalRootName}" to your shared folder`
        });
      } catch (e) {
        console.warn("Notification error:", e.message);
      }
    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
        io.emit("new_notification");
      }
    } catch (e) {}

    res.status(201).json({
      message: "Folder uploaded successfully",
      uploadedFiles, // ✅ ye hi missing tha
    });
  } catch (err) {
    console.error("Upload folder error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.docUpload = async (req, res) => {
  const { documentId } = req.body; // optional
  const file = req.file;
  if (!file) return res.status(400).json({ error: "No file uploaded" });

  const ALLOWED_EXTENSIONS = [
    "docx", "doc", "pdf",
    "xls", "xlsx", "csv",
    "ppt", "pptx",
    "jpg", "jpeg", "png",
    "json", "txt"
  ];
  const extName = path.extname(file.originalname || "").toLowerCase().replace(".", "");
  if (!ALLOWED_EXTENSIONS.includes(extName)) {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    return res.status(400).json({
      error: `File type .${extName} is not allowed.`
    });
  }

  const relPath = `/uploads/${file.filename}`;

  try {
      let fileSize = file.size;
      try {
        const compRes = await compressDocumentFile(file.path);
        if (compRes.compressed) fileSize = compRes.compressedSize;
      } catch (compErr) {}

      if (documentId) {
        // fetch old record to delete old file (cleanup)
        const [oldRows] = await db.query(
          "SELECT storage_name FROM documents WHERE id = ?",
          [documentId]
        );
        if (oldRows.length) {
          const oldName = oldRows[0].storage_name;
          if (oldName && oldName !== file.filename) {
            const oldPath = path.join(UPLOAD_DIR, oldName);
            fs.unlink(oldPath, (err) => {
              /* optional */
            });
          }
        }
        await db.query(
          `UPDATE documents SET storage_name=?, original_name=?, mime_type=?, size=?, relative_path=?, uploaded_by=?, updated_at=NOW() WHERE id=?`,
          [
            file.filename,
            file.originalname,
            file.mimetype,
            fileSize,
            relPath,
            req.user?.id || null,
            documentId,
          ]
        );
        processDocument(file.path, documentId, file.originalname);
        return res.json({ ok: true, id: documentId, url: relPath });
      } else {
        const [result] = await db.query(
          `INSERT INTO documents (storage_name, original_name, mime_type, size, relative_path, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)`,
          [
            file.filename,
            file.originalname,
            file.mimetype,
            fileSize,
            relPath,
            req.user?.id || null,
          ]
        );
        const newId = result.insertId;
        processDocument(file.path, newId, file.originalname);
        return res.json({ ok: true, id: newId, url: relPath });
      }
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Upload failed" });
  }
};

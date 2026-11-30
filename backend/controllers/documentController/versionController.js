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
const { calculateFileHash } = require("../../utils/hashHelper");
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
  resolveUserEmail,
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


exports.uploadNewVersion = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: "No file uploaded." });
  }

  let documentId = req.params.id;
  const { comment } = req.body;
  const userId = req.user.userId;

  try {
    let document;

    // Get document details
    // Check if user is the owner, or if document is shared with them with a role that is NOT 'Viewer'
    const [documentRows] = await db.query(
      `SELECT d.* 
       FROM documents d
       LEFT JOIN shared_documents sd ON d.id = sd.document_id 
         AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
       WHERE d.id = ? 
         AND d.is_deleted = 0
         AND (d.user_id = ? OR (sd.id IS NOT NULL AND sd.role != 'Viewer'))`,
      [userId, userId, documentId, userId]
    );

    if (documentRows.length === 0) {
      return res
        .status(404)
        .json({ message: "Document not found or access denied." });
    }

    document = documentRows[0];

    // 🔥 Extension mismatch check
    const currentExt = path.extname(document.filename || "").toLowerCase();
    const newExt = path.extname(req.file.originalname || "").toLowerCase();

    const ALLOWED_EXTENSIONS = [
      "docx", "doc", "pdf",
      "xls", "xlsx", "csv",
      "ppt", "pptx",
      "jpg", "jpeg", "png",
      "json", "txt"
    ];
    const newExtClean = newExt.replace(".", "");
    if (!ALLOWED_EXTENSIONS.includes(newExtClean)) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(400).json({
        message: `File type .${newExtClean} is not allowed.`
      });
    }

    if (currentExt !== newExt) {
      return res.status(400).json({
        message: `File type mismatch. Original file extension is ${currentExt}, but you uploaded a ${newExt} file.`,
      });
    }

    const folderId = document.storage_folder_id;

    if (!folderId) {
      return res
        .status(400)
        .json({ message: "No storage folder found for this document." });
    }

    // Folder structure
    const uploadsRoot = path.join(process.cwd(), "uploads");
    const mainDir = path.join(uploadsRoot, folderId);
    const versionsDir = path.join(mainDir, "versions");

    // Ensure folders exist
    fs.mkdirSync(mainDir, { recursive: true });
    fs.mkdirSync(versionsDir, { recursive: true });

    // STEP 1: Get all previous versions and move lower version files to versions folder
    const [previousVersions] = await db.query(
      "SELECT * FROM versions WHERE document_id = ? AND version_number < ?",
      [documentId, await getNextVersionNumber(documentId)]
    );

    for (const version of previousVersions) {
      const mainDirPath = path.join(mainDir, path.basename(version.filepath));

      // Check if file exists in main directory and move to versions folder
      if (fs.existsSync(mainDirPath)) {
        const newVersionPath = path.join(
          versionsDir,
          path.basename(version.filepath)
        );
        await fs.promises.rename(mainDirPath, newVersionPath);

        // Update version filepath in database
        await db.query("UPDATE versions SET filepath = ? WHERE id = ?", [
          getRelativeFilePath(newVersionPath),
          version.id,
        ]);

        console.log(
          `📁 Moved version ${version.version_number} to versions folder:`,
          newVersionPath
        );
      }
    }

    // STEP 2: Move current document file to versions folder if it exists in main directory
    const currentFileInMainDir = path.join(mainDir, document.filename);

    if (fs.existsSync(currentFileInMainDir)) {
      const versionFilePath = path.join(versionsDir, document.filename);
      await fs.promises.rename(currentFileInMainDir, versionFilePath);

      console.log("📁 Moved current file to versions:", versionFilePath);

      // Update documents table with versions folder path
      await db.query(
        `UPDATE documents 
         SET filepath = ?, updated_at = NOW() ,isVersion = 1
         WHERE id = ?`,
        [getRelativeFilePath(versionFilePath), document.id]
      );
      console.log("✅ Documents table updated with versions folder path");
    }

    // STEP 3: Save new file to main directory
    const newFilePath = path.join(mainDir, req.file.originalname);

    // Remove any existing file in main directory with the same name
    if (fs.existsSync(newFilePath)) {
      await fs.promises.unlink(newFilePath);
      console.log("🗑️ Removed existing file from main directory:", newFilePath);
    }

    // Move new uploaded file to main directory
    await fs.promises.rename(req.file.path, newFilePath);
    console.log("✅ New file saved to main directory:", newFilePath);

    // 🔒 COMPLIANCE: Calculate SHA-256 Digital Fingerprint (BSA 2023 s.63 / SOC 2 PI1 / ISO 27001 A.8.28)
    let fileHash = null;
    try {
      fileHash = await calculateFileHash(newFilePath);
    } catch (hErr) {
      console.error("SHA-256 calculation failed for version:", hErr.message);
    }

    // Compress version file before DB insertion
    let versionSize = req.file.size;
    try {
      const { compressDocumentFile } = require("../../services/document/compressionService");
      const compRes = await compressDocumentFile(newFilePath);
      if (compRes.compressed) versionSize = compRes.compressedSize;
    } catch (cErr) {
      console.error("Compression before version DB insert failed:", cErr);
    }

    // STEP 4: Get next version number and INSERT INTO VERSIONS TABLE
    const versionNumber = await getNextVersionNumber(documentId);

    // Insert new version into versions table with main directory path & file_hash
    const [insertResult] = await db.query(
      `INSERT INTO versions (document_id, version_number, filepath, filename, size, comment, uploaded_by, upload_date, storage_folder_id, file_hash) 
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?)`,
      [
        document.id,
        versionNumber,
        getRelativeFilePath(newFilePath), // Path to main folder (new version)
        req.file.originalname,
        versionSize,
        comment || `Version ${versionNumber}`,
        userId,
        folderId,
        fileHash,
      ]
    );
    const versionId = insertResult.insertId;

    // Update parent document's active file_hash to match latest version
    if (fileHash) {
      await db.query("UPDATE documents SET file_hash = ? WHERE id = ?", [fileHash, document.id]);
    }

    console.log('yeh rhi versionid', versionId)
    console.log("✅ New version saved to versions table with SHA-256:", newFilePath, fileHash);
    // 🔥 ACTIVITY LOG (NEW VERSION UPLOAD)
    logActivity({
      userId: userId,
      module: MODULES.VERSION,
      action: ACTIONS.CREATE,
      entityType: "version",
      entityId: versionId,
      description: `Uploaded new version (v${versionNumber}) for document  ${document.filename}`,
      oldValue: {
        previous_version: versionNumber - 1
      },
      newValue: {
        version: versionNumber,
        filename: req.file.originalname,
        document_id: document.id
      },
      req
    });
    processDocument(newFilePath, versionId, req.file.originalname, true);
    res.status(201).json({
      message: "New version uploaded successfully.",
      version: versionNumber,
      documentId: document.id,
      folderId: folderId,
      versionId: versionId,
      fileHash: fileHash,
    });
    console.log("✅ New version uploaded successfully.", versionNumber, document.id, folderId, versionId);
  } catch (err) {
    console.error("Version upload error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.getVersions = async (req, res) => {
  const documentId = req.params.id;
  const userId = req.user.userId;
  const userRole = req.user.role;
  const document_id = req.query.document_id;

  console.log("🔄 Versions Request - Admin Access Check:");
  console.log("Document ID from params:", documentId);
  console.log("Document ID from query:", document_id);
  console.log("User ID:", userId);
  console.log("User Role:", userRole);

  try {
    let document;
    const targetDocumentId = document_id || documentId;

    // 1. Check if user is the owner
    const [ownerRows] = await db.query(
      "SELECT * FROM documents WHERE id = ? AND user_id = ?",
      [targetDocumentId, userId]
    );

    if (ownerRows.length > 0) {
      document = ownerRows[0];
      console.log("✅ User is owner of document");
    } else {
      // 2. Check if file is shared with the user
      const [sharedRows] = await db.query(
        `SELECT d.* 
         FROM shared_documents sd
         JOIN documents d ON d.id = sd.document_id
         WHERE sd.document_id = ? 
           AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))`,
        [targetDocumentId, userId, userId]
      );

      if (sharedRows.length > 0) {
        document = sharedRows[0];
        console.log("✅ Document is shared with user");
      }
    }

    // 3. ✅ ENHANCED: Admin can access versions of ANY document
    const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;
    if (!document && (userRole === "Super Admin" || hasGeneralAccess)) {
      console.log("👨‍💼 Admin accessing versions...");
      const [adminRows] = await db.query(
        "SELECT * FROM documents WHERE id = ?",
        [targetDocumentId]
      );

      if (adminRows.length > 0) {
        document = adminRows[0];
        console.log("✅ Admin access granted to document versions");
      }
    }

    // 3b. Fallback: Check if targetDocumentId is actually a version ID
    if (!document) {
      const [vRows] = await db.query(
        "SELECT document_id FROM versions WHERE id = ?",
        [targetDocumentId]
      );
      if (vRows.length > 0) {
        const parentId = vRows[0].document_id;
        const [parentDoc] = await db.query(
          "SELECT * FROM documents WHERE id = ?",
          [parentId]
        );
        if (parentDoc.length > 0) {
          document = parentDoc[0];
          console.log(`✅ Resolved parent document ${parentId} from version ID ${targetDocumentId}`);
        }
      }
    }

    // 4. Handle case where still not found
    if (!document) {
      console.log("❌ Document access denied for versions");
      return res
        .status(404)
        .json({ message: "Document not found or access denied." });
    }

    const actualDocId = document.id;

    // 5. Fetch versions (safe even if 0 versions exist)
    const [versions] = await db.query(
      "SELECT * FROM versions WHERE document_id = ? ORDER BY version_number DESC",
      [actualDocId]
    );

    console.log(`📚 Found ${versions.length} versions for document ${actualDocId}`);

    // Resolve original file existence safely
    let origFilePath = resolveFilePath(document.storage_folder_id, document.filename);
    if (!origFilePath && document.filepath) {
      origFilePath = resolveFileFromDBPath(document.filepath);
    }
    const origExists = Boolean(origFilePath && fs.existsSync(origFilePath));

    // ✅ Build original file with new path structure info
    const originalFile = {
      id: document.id,
      document_id: document.id,
      version_number: 0, // 0 for original
      filename: document.filename,
      filepath: document.filepath,
      size: document.size,
      mimetype: document.mimetype,
      comment: "Original File",
      uploaded_by: document.user_id,
      upload_date: document.upload_date || document.created_at,
      tag: "original",
      storage_folder_id: document.storage_folder_id,
      // ✅ Add URL-friendly path for frontend
      file_url: `/api/documents/file/${document.id}?versionNum=0`,
      // ✅ Add safe file existence check
      file_exists: origExists,
    };

    // ✅ Add "version" tag and new path info to all versions safely
    const versionsWithTags = await Promise.all(
      (versions || []).map(async (version) => {
        let versionFilePath = null;
        if (version.filepath) {
          const abs = getAbsoluteFilePath(version.filepath);
          if (abs && fs.existsSync(abs)) {
            versionFilePath = abs;
          }
        }

        if (!versionFilePath && (version.storage_folder_id || document.storage_folder_id)) {
          const byFolder = resolveFilePath(version.storage_folder_id || document.storage_folder_id, version.filename);
          if (byFolder && fs.existsSync(byFolder)) {
            versionFilePath = byFolder;
          }
        }

        const fileExists = Boolean(versionFilePath && fs.existsSync(versionFilePath));

        return {
          ...version,
          tag: "version",
          storage_folder_id: version.storage_folder_id,
          file_url: `/api/documents/file/${version.id}?versionNum=${version.version_number}`,
          file_exists: fileExists,
        };
      })
    );

    const allVersions = [originalFile, ...versionsWithTags];
    console.log(`✅ Total ${allVersions.length} items in version history for document ${actualDocId}`);
    return res.json(allVersions);
  } catch (err) {
    console.error("Get versions error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.downloadVersion = async (req, res) => {
  const versionId = req.params.id;
  const versionNum = req.query.versionNum;
  const userId = req.user.userId;
  const userRole = req.user.role;
  const userEmail = await resolveUserEmail(req);

  try {
    // 1. Get version + document - first try by version id, then fallback by document_id + version_number
    let [versionRows] = await db.query(
      `SELECT v.id, v.filepath, v.version_number, v.filename as version_filename, v.storage_folder_id as version_storage_folder_id,
              d.id as document_id, d.user_id, d.filename, d.storage_folder_id
       FROM versions v
       JOIN documents d ON v.document_id = d.id
       WHERE v.id = ? AND d.is_deleted = 0`,
      [versionId]
    );

    if (versionRows.length === 0 && versionNum) {
      [versionRows] = await db.query(
        `SELECT v.id, v.filepath, v.version_number, v.filename as version_filename, v.storage_folder_id as version_storage_folder_id,
                d.id as document_id, d.user_id, d.filename, d.storage_folder_id
         FROM versions v
         JOIN documents d ON v.document_id = d.id
         WHERE v.document_id = ? AND v.version_number = ? AND d.is_deleted = 0`,
        [versionId, versionNum]
      );
    }

    if (versionRows.length === 0) {
      // Fallback: Check if versionId is actually a document id (e.g. original document or doc has 0 versions)
      const [fallbackDocRows] = await db.query(
        "SELECT * FROM documents WHERE id = ? AND is_deleted = 0",
        [versionId]
      );
      if (fallbackDocRows.length > 0) {
        const fallbackDoc = fallbackDocRows[0];
        let hasDocAccess = false;
        if (userRole === "Super Admin" || fallbackDoc.user_id === userId) {
          hasDocAccess = true;
        } else {
          const [sharedRows] = await db.query(
            `SELECT 1 FROM shared_documents sd
             WHERE sd.document_id = ? 
               AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))`,
            [fallbackDoc.id, userId, userId]
          );
          hasDocAccess = sharedRows.length > 0;
        }
        if (!hasDocAccess) {
          return res.status(403).json({ message: "Access denied." });
        }
        let docFilePath = resolveFilePath(fallbackDoc.storage_folder_id, fallbackDoc.filename);
        if (!docFilePath && fallbackDoc.filepath) {
          docFilePath = resolveFileFromDBPath(fallbackDoc.filepath);
        }
        if (docFilePath && fs.existsSync(docFilePath)) {
          return res.download(docFilePath, fallbackDoc.filename);
        }
      }
      return res.status(404).json({ message: "Version not found." });
    }

    const version = versionRows[0];
    let hasAccess = false;

    // 2. Super Admin or Owner check
    if (userRole === "Super Admin" || version.user_id === userId) {
      hasAccess = true;
    } else {
      // 3. Shared access check
      const [sharedRows] = await db.query(
        `SELECT 1 
         FROM shared_documents sd
         WHERE sd.document_id = ? 
           AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))`,
        [version.document_id, userId, userId]
      );

      if (sharedRows.length > 0) {
        hasAccess = true;
      } else {
        const [grantedRows] = await db.query(
          `SELECT 1 FROM document_granted_access 
           WHERE document_id = ? AND (user_id = ? OR group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))`,
          [version.document_id, userId, userId]
        );
        hasAccess = grantedRows.length > 0;
      }
    }

    if (!hasAccess) {
      return res.status(403).json({ message: "Access denied." });
    }

    // 4. Resolve file path robustly across storage structures
    const resolvedStorageFolderId = version.version_storage_folder_id || version.storage_folder_id;
    const resolvedFilename = version.version_filename || path.basename(version.filepath || "") || version.filename;

    let filePath = null;

    if (version.filepath) {
      const abs = getAbsoluteFilePath(version.filepath);
      if (abs && fs.existsSync(abs)) {
        filePath = abs;
      }
    }

    if (!filePath && resolvedStorageFolderId && resolvedFilename) {
      const byResolved = resolveFilePath(resolvedStorageFolderId, resolvedFilename);
      if (byResolved && fs.existsSync(byResolved)) {
        filePath = byResolved;
      }
    }

    if (!filePath && version.filepath) {
      const directPath = path.join(process.cwd(), version.filepath);
      if (fs.existsSync(directPath)) {
        filePath = directPath;
      }
    }

    if (!filePath && resolvedStorageFolderId && resolvedFilename) {
      const fallbackVersionPath = path.join(
        process.cwd(),
        "uploads",
        resolvedStorageFolderId,
        "versions",
        resolvedFilename
      );
      if (fs.existsSync(fallbackVersionPath)) {
        filePath = fallbackVersionPath;
      }
    }

    if (!filePath && version.filepath) {
      const legacyPath = path.join(__dirname, "../..", version.filepath);
      if (fs.existsSync(legacyPath)) {
        filePath = legacyPath;
      }
    }

    if (!filePath || !fs.existsSync(filePath)) {
      console.error("❌ Version file not found on disk:", {
        versionId,
        storedFilepath: version.filepath,
        storageFolder: resolvedStorageFolderId,
        filename: resolvedFilename
      });
      return res.status(404).json({ message: "File not found on server." });
    }

    // Build clear download filename reflecting version
    const baseName = path.parse(version.filename || version.version_filename || "document").name;
    const ext = path.extname(filePath) || path.extname(version.version_filename || version.filename || "");
    const downloadName = version.version_filename
      ? (version.version_filename.includes(`-v${version.version_number}`) ? version.version_filename : `${path.parse(version.version_filename).name}-v${version.version_number}${ext}`)
      : `${baseName}-v${version.version_number}${ext}`;

    logActivity({
      userId,
      module: MODULES.DOCUMENT,
      action: "DOWNLOAD",
      entityType: "version",
      entityId: version.id || versionId,
      description: `Downloaded version v${version.version_number} of "${version.filename || downloadName}"`,
      req
    });

    const queryWatermark = req?.query?.watermark;
    const shouldWatermark =
      queryWatermark === undefined ||
      queryWatermark === "1" ||
      queryWatermark === "true" ||
      queryWatermark === 1 ||
      queryWatermark === true;

    if (!shouldWatermark) {
      return res.download(filePath, downloadName);
    }

    try {
      const watermarkText = await getActiveCopyrightText(userEmail);
      const {
        buffer,
        mime: outMime,
        filename: outFilename,
      } = await getWatermarkedBuffer(
        filePath,
        downloadName,
        watermarkText,
        { userEmail, action: "DOWNLOAD", showBottomEmail: true, showCenterWatermark: true }
      );

      res.setHeader("Content-Type", outMime);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${outFilename}"`
      );
      return res.send(buffer);
    } catch (err) {
      console.error("Watermarking failed for version download, falling back to res.download:", err);
      return res.download(filePath, downloadName);
    }
  } catch (err) {
    console.error("Download version error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.softDeleteVersion = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId;

  try {
    // Version + document owner verify
    const [versionInfo] = await db.query(
      `SELECT v.*, d.user_id, d.id AS documentId
       FROM versions v 
       JOIN documents d ON v.document_id = d.id 
       WHERE v.id = ?`,
      [id]
    );

    if (versionInfo.length === 0) {
      return res.status(404).json({ message: "Version not found." });
    }

    if (versionInfo[0].user_id !== userId) {
      return res.status(403).json({ message: "Access denied." });
    }

    // 1️⃣ Soft delete ALL versions of this document (not just the clicked one)
    const [result] = await db.query(
      "UPDATE versions SET is_deleted = 1, deleted_at = NOW() WHERE document_id = ?",
      [versionInfo[0].documentId]
    );

    // 2️⃣ Soft delete the parent document too
    await db.query(
      "UPDATE documents SET is_deleted = 1, deleted_at = NOW() WHERE id = ? AND user_id = ?",
      [versionInfo[0].documentId, userId]
    );
    // 🔥 ACTIVITY LOG (SOFT DELETE ALL VERSIONS + DOCUMENT)
    logActivity({
      userId: userId,
      module: MODULES.VERSION,
      action: ACTIONS.DELETE,
      entityType: "version",
      entityId: id,
      description: `Deleted all versions (${result.affectedRows}) and parent document ${versionInfo[0].documentId}`,
      oldValue: {
        version_id: id,
        document_id: versionInfo[0].documentId,
        is_deleted: 0
      },
      newValue: {
        is_deleted: 1,
        all_versions_deleted: result.affectedRows
      },
      req
    });

    res.json({
      message: "All versions and document moved to recycle bin.",
      versionsDeleted: result.affectedRows
    });

  } catch (err) {
    console.error("Soft delete version error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

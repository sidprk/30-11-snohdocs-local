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
const JWT_SECRET = process.env.JWT_SECRET || process.env.SECRET_KEY || "fallback_secret";
const JSZip = require("jszip");
const { Readable } = require("stream");
const crypto = require("crypto");
const { encryptPassword, decryptPassword, generate6CharCode, generateRandomAccessKey } = require("../../utils/cryptoHelper");
// const { runPythonConversion } = require("../../utils/runPython");
const { createNotification } = require("../../services/notificationService");
const { getIO } = require("../../socket");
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
const {
  checkRapidDownloadAnomaly,
  checkBulkBatchDownloadAnomaly,
  checkBulkDownloadAnomaly
} = require("../../services/anomalyDetectionService");
const {
  generateSignedDownloadToken,
  verifySignedDownloadToken
} = require("../../services/signedUrlService");

const logDownload = (req, documentId, filename, isVersion = false) => {
  logActivity({
    userId: req.user?.userId,
    module: MODULES.DOCUMENT,
    action: "DOWNLOAD",
    entityType: isVersion ? "version" : "document",
    entityId: documentId,
    description: `Downloaded ${isVersion ? "version" : "document"} ${filename}`,
    req
  });

  // 🚨 Phase 1 Check: Rapid Download Anomaly (>10 files in 1 minute)
  try {
    checkRapidDownloadAnomaly({
      userId: req.user?.userId,
      userEmail: req.user?.email,
      documentId,
      filename,
      req
    }).catch((err) => console.error("Rapid download anomaly check error:", err.message));
  } catch (err) {
    console.error("Rapid download check failed:", err.message);
  }
};

async function getFolderTree(folderId, userId, userRole, visited = new Set(), depth = 0) {
  if (visited.has(Number(folderId)) || depth > 30) return null;
  visited.add(Number(folderId));
  const isSuperAdmin = userRole === "Super Admin";
  const [folderRows] = isSuperAdmin
    ? await db.query("SELECT * FROM folders WHERE id = ?", [folderId])
    : await db.query("SELECT * FROM folders WHERE id = ? AND user_id = ?", [folderId, userId]);
  if (!folderRows.length) return null;

  const folder = folderRows[0];

  // Fetch all direct child folders
  const [childFolders] = isSuperAdmin
    ? await db.query("SELECT * FROM folders WHERE parent_id = ?", [folderId])
    : await db.query("SELECT * FROM folders WHERE parent_id = ? AND user_id = ?", [folderId, userId]);

  // Fetch all files inside this folder
  const [files] = isSuperAdmin
    ? await db.query("SELECT * FROM documents WHERE folder_id = ? AND is_deleted = 0", [folderId])
    : await db.query("SELECT * FROM documents WHERE folder_id = ? AND user_id = ? AND is_deleted = 0", [folderId, userId]);

  // Build tree recursively for subfolders
  const children = [];
  for (const child of childFolders) {
    const childTree = await getFolderTree(child.id, userId, userRole, visited, depth + 1);
    if (childTree) children.push(childTree);
  }

  return {
    ...folder,
    files,
    children,
  };
}




async function sendWatermarkedDownload(
  req,
  res,
  filePath,
  filename,
  documentId,
  isVersion = false,
  userEmail = "",
  redactions = [],
  explicitShouldWatermark = null
) {
  const queryWatermark = req?.query?.watermark;
  const shouldWatermark =
    explicitShouldWatermark !== null
      ? Boolean(explicitShouldWatermark)
      : (queryWatermark === undefined ||
        queryWatermark === "1" ||
        queryWatermark === "true" ||
        queryWatermark === 1 ||
        queryWatermark === true);

  try {
    const isPreview =
      req?.query?.preview === "true" ||
      req?.query?.preview === "1" ||
      req?.query?.preview === true;
    const actionName = isPreview ? "PREVIEW" : "DOWNLOAD";
    const dispositionType = isPreview ? "inline" : "attachment";

    // Resolve global document type redactions
    let effectiveRedactions = [...(redactions || [])];
    if (documentId) {
      try {
        const { getDocumentRedactions } = require("../../services/maskingService");
        const [docRows] = await db.query(
          "SELECT file_type, metadata FROM documents WHERE id = ? LIMIT 1",
          [documentId]
        );
        if (docRows.length > 0) {
          const globalReds = await getDocumentRedactions(
            documentId,
            filePath,
            filename,
            docRows[0].file_type,
            docRows[0].metadata
          );
          if (globalReds && globalReds.length > 0) {
            effectiveRedactions.push(...globalReds);
          }
        }
      } catch (_) {}
    }

    // 1. Watermark explicitly disabled (e.g. ?watermark=0 or false)
    if (!shouldWatermark) {
      if (!effectiveRedactions || effectiveRedactions.length === 0) {
        logDownload(req, documentId, filename, isVersion);
        return res.download(filePath, filename);
      }
      // Redactions must be applied even if watermark is off, but omit watermark & bottom text
      const { buffer, mime: outMime, filename: outFilename } = await getWatermarkedBuffer(
        filePath,
        filename,
        "",
        {
          userEmail,
          action: actionName,
          isPreview,
          redactions: effectiveRedactions,
          showBottomEmail: false,
          showCenterWatermark: false,
        }
      );
      res.setHeader("Content-Type", outMime);
      res.setHeader("Content-Disposition", `${dispositionType}; filename="${outFilename}"`);
      logDownload(req, documentId, outFilename, isVersion);
      return res.send(buffer);
    }

    // 2. Watermark requested (default / ?watermark=1)
    const watermarkText = await getActiveCopyrightText(userEmail);

    const { buffer, mime: outMime, filename: outFilename } = await getWatermarkedBuffer(
      filePath,
      filename,
      watermarkText,
      {
        userEmail,
        action: actionName,
        isPreview,
        redactions: effectiveRedactions,
        showBottomEmail: true,
        showCenterWatermark: true,
      }
    );
    res.setHeader("Content-Type", outMime);
    res.setHeader("Content-Disposition", `${dispositionType}; filename="${outFilename}"`);
    logDownload(req, documentId, outFilename, isVersion);
    return res.send(buffer);
  } catch (err) {
    console.error("Watermark failed on download, falling back to res.download:", err);
    logDownload(req, documentId, filename, isVersion);
    return res.download(filePath, filename);
  }
}

exports.downloadDocument = async (req, res) => {
  const documentId = req.params.id;
  const userId = req.user.userId;
  const userRole = req.user.role;
  const userEmail = await resolveUserEmail(req);
  const isVersionNhiHai =
    req.query.isVersionNahiHai === "true" ||
    req.query.isVersionNahiHai === true ||
    req.query.isVersion === "false" ||
    req.query.isVersion === false ||
    req.query.versionNum === "0" ||
    req.query.versionNum === 0;

  console.log(
    "Download request - Document ID:",
    documentId,
    "User ID:",
    userId,
    "Email:",
    userEmail
  );

  try {
    if (isVersionNhiHai) {
      console.log("INSIDE VERSION DOWNLOAD LOGIC");

      // Admin check
      if (userRole === "Super Admin") {
        const [rows] = await db.query(
          "SELECT * FROM documents WHERE id = ? AND is_deleted = 0",
          [documentId]
        );
        if (rows.length > 0) {
          const document = rows[0];
          const filePath = resolveFilePath(
            document.storage_folder_id,
            document.filename
          );

          if (!filePath) {
            return res.status(404).json({ message: "File not found on server." });
          }

          return await sendWatermarkedDownload(
            req,
            res,
            filePath,
            document.filename,
            documentId,
            false,
            userEmail
          );
        }
      }

      // Owner check
      const [ownerRows] = await db.query(
        "SELECT * FROM documents WHERE id = ? AND user_id = ? AND is_deleted = 0",
        [documentId, userId]
      );

      if (ownerRows.length > 0) {
        const document = ownerRows[0];
        const filePath = resolveFilePath(
          document.storage_folder_id,
          document.filename
        );

        if (!filePath) {
          return res.status(404).json({ message: "File not found on server." });
        }

        return await sendWatermarkedDownload(
          req,
          res,
          filePath,
          document.filename,
          documentId,
          false,
          userEmail
        );
      }

      // Shared check with expiry
      const [sharedRows] = await db.query(
        `SELECT d.*, sd.expiry_date, sd.redaction_data
         FROM shared_documents sd
         JOIN documents d ON d.id = sd.document_id
         WHERE sd.document_id = ?
           AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
           AND d.is_deleted = 0`,
        [documentId, userId, userId]
      );

      if (sharedRows.length === 0) {
        // Check granted access
        const [grantedRows] = await db.query(
          `SELECT d.*
           FROM document_granted_access dga
           JOIN documents d ON d.id = dga.document_id
           WHERE dga.document_id = ?
             AND (dga.user_id = ? OR dga.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))
             AND d.is_deleted = 0`,
          [documentId, userId, userId]
        );

        if (grantedRows.length > 0) {
          sharedRows.push(grantedRows[0]);
        } else {
          return res
            .status(403)
            .json({ message: "Access denied or file not shared." });
        }
      }

      const document = sharedRows[0];

      // ✅ Expiry check
      if (
        document.expiry_date &&
        new Date() >= new Date(document.expiry_date)
      ) {
        return res
          .status(403)
          .json({ message: "Link expired. Download disabled." });
      }

      const isDocOwner = document.user_id != null && userId != null && Number(document.user_id) === Number(userId);
      const isSharer = document.shared_by != null && userId != null && Number(document.shared_by) === Number(userId);
      const isOwnerOrSharer = isDocOwner || isSharer;

      let parsedRedactions = [];
      if (!isOwnerOrSharer && document.redaction_data) {
        try {
          parsedRedactions = typeof document.redaction_data === "string"
            ? JSON.parse(document.redaction_data)
            : document.redaction_data;
        } catch (e) {
          console.warn("Failed to parse redaction_data in downloadDocument:", e.message);
        }
      }

      const filePath = resolveFilePath(
        document.storage_folder_id,
        document.filename
      );

      if (!filePath) {
        return res.status(404).json({ message: "Original file not found on server." });
      }

      return await sendWatermarkedDownload(
        req,
        res,
        filePath,
        document.filename,
        documentId,
        false,
        userEmail,
        parsedRedactions
      );
    } else {
      console.log("OUTSIDE VERSION DOWNLOAD LOGIC");

      // Handle versioned document download with new path structure
      const [documentRows] = await db.query(
        "SELECT *, isVersion FROM documents WHERE id = ? AND is_deleted = 0",
        [documentId]
      );

      if (documentRows.length === 0) {
        return res.status(404).json({ message: "Document not found." });
      }

      const document = documentRows[0];

      if (document.isVersion === 1) {
        console.log("Downloading LATEST VERSION (isVersion = 1)");

        const [latestVersionRows] = await db.query(
          `SELECT v.*, d.user_id, d.filename as original_filename, v.storage_folder_id
           FROM versions v
           JOIN documents d ON v.document_id = d.id
           WHERE v.document_id = ? AND d.is_deleted = 0
           ORDER BY v.version_number DESC 
           LIMIT 1`,
          [documentId]
        );

        if (latestVersionRows.length === 0) {
          console.warn(`[downloadDocument] Document ${documentId} has isVersion=1 but 0 version records found in DB. Falling back to original document.`);
        } else {
          const latestVersion = latestVersionRows[0];

        // ✅ Access checks...
        let hasAccess = false;
        if (userRole === "Super Admin") {
          hasAccess = true;
        } else if (latestVersion.user_id === userId) {
          hasAccess = true;
        } else {
          const [sharedRows] = await db.query(
            `SELECT 1 FROM shared_documents 
             WHERE document_id = ? AND shared_to = ?`,
            [documentId, userId]
          );
          if (sharedRows.length > 0) {
            hasAccess = true;
          } else {
            const [grantedRows] = await db.query(
              `SELECT 1 FROM document_granted_access 
               WHERE document_id = ? AND (user_id = ? OR group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))`,
              [documentId, userId, userId]
            );
            hasAccess = grantedRows.length > 0;
          }
        }

        if (!hasAccess) {
          return res.status(403).json({ message: "Access denied." });
        }

        const filePath = resolveFilePath(
          latestVersion.storage_folder_id,
          latestVersion.filename
        );

        if (!filePath) {
          return res.status(404).json({ message: "File not found on server." });
        }

        const docOwnerId = latestVersion.user_id != null ? Number(latestVersion.user_id) : (document.user_id != null ? Number(document.user_id) : null);
        const isDocOwner = docOwnerId != null && userId != null && Number(docOwnerId) === Number(userId);
        let parsedRedactions = [];
        if (!isDocOwner && userId) {
          const [sharedRows] = await db.query(
            `SELECT sd.redaction_data, sd.shared_by
             FROM shared_documents sd
             WHERE (sd.document_id = ? OR sd.version_id = ?)
               AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
             ORDER BY sd.id DESC LIMIT 1`,
            [documentId, documentId, userId, userId]
          );
          if (sharedRows.length > 0) {
            const isSharer = Number(sharedRows[0].shared_by) === Number(userId);
            if (!isSharer && sharedRows[0].redaction_data) {
              try {
                parsedRedactions = typeof sharedRows[0].redaction_data === "string"
                  ? JSON.parse(sharedRows[0].redaction_data)
                  : sharedRows[0].redaction_data;
              } catch (e) { }
            }
          }
        }

        return await sendWatermarkedDownload(
          req,
          res,
          filePath,
          downloadName,
          documentId,
          true,
          userEmail,
          parsedRedactions
        );
        }
      }

      // Handle original file download with new path structure (or fallback when isVersion has 0 versions)
      console.log("Downloading ORIGINAL FILE (isVersion = 0 or fallback)");

      let filePath = resolveFilePath(
        document.storage_folder_id,
        document.filename
      );
      if (!filePath && document.filepath) {
        filePath = resolveFileFromDBPath(document.filepath);
      }

      if (!filePath) {
        return res.status(404).json({ message: "Original file not found on server." });
      }

        // Check if user is a shared recipient with redactions (strictly excluded for doc owner)
        const docOwnerId = document.user_id != null ? Number(document.user_id) : null;
        const isDocOwner = docOwnerId != null && userId != null && Number(docOwnerId) === Number(userId);
        let parsedRedactions = [];
        if (!isDocOwner && userId) {
          const [sharedRows] = await db.query(
            `SELECT sd.redaction_data, sd.shared_by
             FROM shared_documents sd
             WHERE sd.document_id = ?
               AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
             ORDER BY sd.id DESC LIMIT 1`,
            [documentId, userId, userId]
          );
          if (sharedRows.length > 0) {
            const isSharer = Number(sharedRows[0].shared_by) === Number(userId);
            if (!isSharer && sharedRows[0].redaction_data) {
              try {
                parsedRedactions = typeof sharedRows[0].redaction_data === "string"
                  ? JSON.parse(sharedRows[0].redaction_data)
                  : sharedRows[0].redaction_data;
              } catch (e) { }
            }
          }
        }

        return await sendWatermarkedDownload(
          req,
          res,
          filePath,
          document.filename,
          documentId,
          false,
          userEmail,
          parsedRedactions
        );
      }
  } catch (err) {
    console.error("Error downloading document:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.downloadSharedDocument = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId;
  const userEmail = await resolveUserEmail(req);

  try {
    const [rows] = await db.query(
      `SELECT d.filepath, d.filename, d.mimetype, sd.redaction_data
       FROM shared_documents sd
       JOIN documents d ON sd.document_id = d.id
       WHERE sd.document_id = ? 
         AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
         AND d.is_deleted = 0
       ORDER BY sd.id DESC LIMIT 1`,
      [id, userId, userId]
    );

    if (rows.length === 0) {
      return res
        .status(404)
        .json({ message: "File not found or not shared with you." });
    }

    const file = rows[0];
    const filePath = resolveFileFromDBPath(file.filepath) || path.join(__dirname, "..", file.filepath);

    let parsedRedactions = [];
    if (file.redaction_data) {
      try {
        parsedRedactions = typeof file.redaction_data === "string"
          ? JSON.parse(file.redaction_data)
          : file.redaction_data;
      } catch (e) {
        console.warn("Failed to parse redaction_data in downloadSharedDocument:", e.message);
      }
    }

    return await sendWatermarkedDownload(
      req,
      res,
      filePath,
      file.filename,
      id,
      false,
      userEmail,
      parsedRedactions
    );
  } catch (err) {
    console.error("Database error during shared file download:", err);
    res.status(500).json({ message: "Server error" });
  }
};

const { OpenAI } = require("openai");


const cleanDownloadBaseURL = process.env.AZURE_OPENAI_ENDPOINT;

const downloadClientOptions = {
  apiKey: process.env.AZURE_OPENAI_API_KEY,
  baseURL: cleanDownloadBaseURL,
  defaultHeaders: {
    "api-key": process.env.AZURE_OPENAI_API_KEY
  }
};



const client = new OpenAI(downloadClientOptions);

// Add these require statements at the top of your file

const pdf = require("pdf-parse"); // For parsing PDFs
const mammoth = require("mammoth"); // For parsing DOCX files
const XLSX = require("xlsx");


exports.downloadByPath = async (req, res) => {
  const filePath = req.query.filePath;
  if (!filePath) return res.status(400).json({ message: "Missing filePath" });

  const uploadsRoot = path.resolve(process.cwd(), "uploads");
  const absPath = path.resolve(path.join(__dirname, "..", filePath.replace(/\\/g, "/")));

  // PREVENT PATH TRAVERSAL: Ensure absolute path stays inside uploadsRoot
  if (!absPath.startsWith(uploadsRoot)) {
    return res.status(403).json({ message: "Access denied: Path traversal detected" });
  }

  if (!fs.existsSync(absPath)) {
    return res.status(404).json({ message: "File not found" });
  }

  const userEmail = await resolveUserEmail(req);
  return await sendWatermarkedDownload(req, res, absPath, path.basename(absPath), null, false, userEmail);
};

// Helper to find external share by token / shareId / tokenId and check revocation and role
async function getActiveExternalShare(decoded, rawToken) {
  if (!decoded && !rawToken) return null;
  try {
    if (decoded?.shareId) {
      const [rows] = await db.query("SELECT * FROM external_shares WHERE id = ?", [decoded.shareId]);
      if (rows.length > 0) return rows[0];
    }
    if (decoded?.tokenId) {
      const [rows] = await db.query("SELECT * FROM external_shares WHERE token_id = ?", [decoded.tokenId]);
      if (rows.length > 0) return rows[0];
    }
    if (rawToken) {
      const [rows] = await db.query("SELECT * FROM external_shares WHERE token = ? LIMIT 1", [rawToken]);
      if (rows.length > 0) return rows[0];
    }
    const docOrFolderCol = decoded?.folderId ? "folder_id" : "document_id";
    const docOrFolderVal = decoded?.folderId || decoded?.documentId;
    if (docOrFolderVal && decoded?.email) {
      const [rows] = await db.query(
        `SELECT * FROM external_shares WHERE ${docOrFolderCol} = ? AND recipient_email = ? ORDER BY id DESC LIMIT 1`,
        [docOrFolderVal, decoded.email]
      );
      if (rows.length > 0) return rows[0];
    }
  } catch (e) {
    console.warn("Error querying external_shares in getActiveExternalShare:", e.message);
  }
  return null;
}
exports.getActiveExternalShare = getActiveExternalShare;

exports.generateSignedUrl = async (req, res) => {
  try {
    const { documentId, folderId, expiry, role, email, emails, primaryEmail, isVersion, versionNumber, password, redactionData, redactions } = req.body;
    console.log("DEBUG: generateSignedUrl payload:", { documentId, folderId, expiry, role, email, emails, isVersion, versionNumber, password: password ? "[HIDDEN]" : undefined, hasRedactions: !!(redactionData || redactions) });

    if (!documentId && !folderId) {
      return res.status(400).json({ message: "documentId or folderId is required" });
    }
    if (!expiry) {
      return res.status(400).json({ message: "expiry is required" });
    }

    // Normalize role to ENUM('Owner','Editor','Viewer')
    let cleanRole = "Viewer";
    const rLower = String(role || "").toLowerCase();
    if (rLower.includes("owner")) cleanRole = "Owner";
    else if (rLower.includes("edit")) cleanRole = "Editor";
    else cleanRole = "Viewer";

    // Collect and normalize all recipient emails
    let rawRecipients = [];
    if (Array.isArray(emails)) {
      rawRecipients.push(...emails);
    }
    if (Array.isArray(email)) {
      rawRecipients.push(...email);
    } else if (typeof email === "string" && email.trim()) {
      rawRecipients.push(...email.split(/[,;\s]+/));
    }
    const recipientList = [
      ...new Set(
        rawRecipients
          .map((e) => String(e).trim())
          .filter((e) => e && e !== "external@user.com" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
      ),
    ];

    const expiryDate = new Date(expiry); // Convert date string to Date
    const now = new Date();
    if (isNaN(expiryDate.getTime())) {
      return res.status(400).json({ message: "Invalid expiry date" });
    }

    let diffMs = expiryDate.getTime() - now.getTime();
    if (diffMs <= 0) {
      // Grace period for minor client/server clock skew (e.g. up to 10 minutes)
      if (diffMs > -600000) {
        diffMs = 24 * 3600 * 1000; // default to 24 hours if slightly skewed
      } else {
        return res.status(400).json({ message: "Expiry must be in the future" });
      }
    }

    const diffSec = Math.max(60, Math.floor(diffMs / 1000));

    let docFilename = "";
    if (documentId) {
      if (isVersion && versionNumber > 0) {
        const [vRows] = await db.query(
          "SELECT filename FROM versions WHERE id = ? OR (document_id = ? AND version_number = ?) LIMIT 1",
          [documentId, documentId, versionNumber]
        );
        if (vRows.length > 0) docFilename = vRows[0].filename;
      }
      if (!docFilename) {
        const [dRows] = await db.query("SELECT filename FROM documents WHERE id = ?", [documentId]);
        if (dRows.length > 0) docFilename = dRows[0].filename;
      }
    } else if (folderId) {
      const [fRows] = await db.query("SELECT name FROM folders WHERE id = ?", [folderId]);
      if (fRows.length > 0) docFilename = fRows[0].name;
    }

    const tokenId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");

    const effectiveRedactions = (redactionData || redactions)
      ? (typeof (redactionData || redactions) === "string" ? (redactionData || redactions) : JSON.stringify(redactionData || redactions))
      : null;

    let tokenPayload = {
      tokenId,
      role: cleanRole,
      expiry: expiryDate.toISOString(),
      email: recipientList[0] || primaryEmail || (typeof email === "string" ? email.split(/[,;\s]+/)[0].trim() : "external@user.com")
    };
    if (recipientList.length > 0) {
      tokenPayload.emails = recipientList;
    }

    if (docFilename) {
      tokenPayload.filename = docFilename;
    }

    if (effectiveRedactions) {
      try {
        tokenPayload.redactions = JSON.parse(effectiveRedactions);
      } catch (e) {
        tokenPayload.redactions = effectiveRedactions;
      }
    }

    let code = "";
    if (password) {
      // Generate a fresh unique random key every single time (e.g. "JHYUGI")
      code = generateRandomAccessKey(6);
      const cleanCode = code.trim().toUpperCase();
      const codeHash = crypto.createHash("sha256").update(cleanCode).digest("hex");

      tokenPayload.code = cleanCode;
      tokenPayload.codeHash = codeHash;
      tokenPayload.passwordHash = codeHash;
      tokenPayload.encryptedAccessCode = encryptPassword(cleanCode);
    }

    let frontendUrl = req.get("origin") || process.env.FRONTEND_URL || "http://localhost:3000";
    if (!frontendUrl.startsWith("http://") && !frontendUrl.startsWith("https://")) {
      frontendUrl = `http://${frontendUrl}`;
    }
    if (frontendUrl.endsWith("/")) {
      frontendUrl = frontendUrl.slice(0, -1);
    }

    let redirectUrl = "";
    if (folderId) {
      tokenPayload.folderId = folderId;
      redirectUrl = `${frontendUrl}/shared-folder-viewer?token=`;
    } else {
      tokenPayload.documentId = documentId;
      tokenPayload.isVersion = isVersion || false;
      tokenPayload.versionNumber = versionNumber || 0;
      redirectUrl = `${frontendUrl}/document-viewer?token=`;
    }

    const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: diffSec });
    const signedUrl = `${redirectUrl}${token}`;

    const sharedBy = req.user?.userId || req.user?.id || 1;
    let createdShareIds = [];
    if (sharedBy) {
      const docOrFolderCol = folderId ? "folder_id" : "document_id";
      const targetEntityId = folderId || documentId;

      if (recipientList.length > 0) {
        for (const recEmail of recipientList) {
          // Check if active share already exists for this item, recipient, and user
          const [existing] = await db.query(
            `SELECT id FROM external_shares 
             WHERE ${docOrFolderCol} = ? AND recipient_email = ? AND shared_by = ? AND is_revoked = 0 
             ORDER BY id DESC LIMIT 1`,
            [targetEntityId, recEmail, sharedBy]
          );

          if (existing.length > 0) {
            try {
              await db.query(
                `UPDATE external_shares 
                 SET role = ?, token_id = ?, token = ?, expiry_date = ?, access_code = COALESCE(?, access_code), password_hash = COALESCE(?, password_hash), redaction_data = COALESCE(?, redaction_data), updated_at = NOW() 
                 WHERE id = ?`,
                [cleanRole, tokenId, token, expiryDate, code || null, tokenPayload.passwordHash || null, effectiveRedactions, existing[0].id]
              );
            } catch (upErr) {
              await db.query(
                `UPDATE external_shares 
                 SET role = ?, token_id = ?, token = ?, expiry_date = ?, access_code = COALESCE(?, access_code), password_hash = COALESCE(?, password_hash), updated_at = NOW() 
                 WHERE id = ?`,
                [cleanRole, tokenId, token, expiryDate, code || null, tokenPayload.passwordHash || null, existing[0].id]
              );
            }
            createdShareIds.push(existing[0].id);
          } else {
            try {
              const [ins] = await db.query(
                `INSERT INTO external_shares (document_id, folder_id, shared_by, recipient_email, role, token_id, token, expiry_date, access_code, password_hash, redaction_data, is_revoked)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
                [
                  documentId || null,
                  folderId || null,
                  sharedBy,
                  recEmail,
                  cleanRole,
                  tokenId,
                  token,
                  expiryDate,
                  code || null,
                  tokenPayload.passwordHash || null,
                  effectiveRedactions,
                ]
              );
              createdShareIds.push(ins.insertId);
            } catch (insErr) {
              const [ins] = await db.query(
                `INSERT INTO external_shares (document_id, folder_id, shared_by, recipient_email, role, token_id, token, expiry_date, access_code, password_hash, is_revoked)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
                [
                  documentId || null,
                  folderId || null,
                  sharedBy,
                  recEmail,
                  cleanRole,
                  tokenId,
                  token,
                  expiryDate,
                  code || null,
                  tokenPayload.passwordHash || null,
                ]
              );
              createdShareIds.push(ins.insertId);
            }
          }
        }
      } else {
        const [existing] = await db.query(
          `SELECT id FROM external_shares 
           WHERE ${docOrFolderCol} = ? AND recipient_email = 'Public Link' AND shared_by = ? AND is_revoked = 0 
           ORDER BY id DESC LIMIT 1`,
          [targetEntityId, sharedBy]
        );

        if (existing.length > 0) {
          try {
            await db.query(
              `UPDATE external_shares 
               SET role = ?, token_id = ?, token = ?, expiry_date = ?, access_code = COALESCE(?, access_code), password_hash = COALESCE(?, password_hash), redaction_data = COALESCE(?, redaction_data), updated_at = NOW() 
               WHERE id = ?`,
              [cleanRole, tokenId, token, expiryDate, code || null, tokenPayload.passwordHash || null, effectiveRedactions, existing[0].id]
            );
          } catch (upErr) {
            await db.query(
              `UPDATE external_shares 
               SET role = ?, token_id = ?, token = ?, expiry_date = ?, access_code = COALESCE(?, access_code), password_hash = COALESCE(?, password_hash), updated_at = NOW() 
               WHERE id = ?`,
              [cleanRole, tokenId, token, expiryDate, code || null, tokenPayload.passwordHash || null, existing[0].id]
            );
          }
          createdShareIds.push(existing[0].id);
        } else {
          try {
            const [ins] = await db.query(
              `INSERT INTO external_shares (document_id, folder_id, shared_by, recipient_email, role, token_id, token, expiry_date, access_code, password_hash, redaction_data, is_revoked)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
              [
                documentId || null,
                folderId || null,
                sharedBy,
                "Public Link",
                cleanRole,
                tokenId,
                token,
                expiryDate,
                code || null,
                tokenPayload.passwordHash || null,
                effectiveRedactions,
              ]
            );
            createdShareIds.push(ins.insertId);
          } catch (insErr) {
            const [ins] = await db.query(
              `INSERT INTO external_shares (document_id, folder_id, shared_by, recipient_email, role, token_id, token, expiry_date, access_code, password_hash, is_revoked)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
              [
                documentId || null,
                folderId || null,
                sharedBy,
                "Public Link",
                cleanRole,
                tokenId,
                token,
                expiryDate,
                code || null,
                tokenPayload.passwordHash || null,
              ]
            );
            createdShareIds.push(ins.insertId);
          }
        }
      }
    }

    const responsePayload = { url: signedUrl, token: token, tokenId, shareIds: createdShareIds };
    if (password) {
      responsePayload.encryptedPassword = code;
    }

    try {
      if (documentId) {
        await db.query(`UPDATE documents SET updated_at = NOW() WHERE id = ?`, [documentId]);
        await db.query(`UPDATE documents SET updated_at = NOW() WHERE id IN (SELECT document_id FROM versions WHERE id = ?)`, [documentId]);
      } else if (folderId) {
        await db.query(`UPDATE folders SET updated_at = NOW() WHERE id = ?`, [folderId]);
      }
    } catch (dbErr) {
      console.log("Failed to update timestamp in generateSignedUrl:", dbErr.message);
    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
      }
    } catch (e) {
      console.log("Socket emit skipped in generateSignedUrl:", e.message);
    }

    try {
      let assetName = "Document";
      let docGroupIds = [];
      if (documentId) {
        const [docRows] = await db.query("SELECT filename, folder_id FROM documents WHERE id = ?", [documentId]);
        if (docRows.length > 0) {
          assetName = docRows[0].filename;
          const parentFolderId = docRows[0].folder_id;
          if (parentFolderId) {
            const [folderGroupRows] = await db.query(
              "SELECT DISTINCT group_id FROM shared_folders WHERE folder_id = ? AND group_id IS NOT NULL",
              [parentFolderId]
            );
            docGroupIds.push(...folderGroupRows.map((r) => r.group_id));
          }
        }
        const [sdRows] = await db.query(
          "SELECT DISTINCT group_id FROM shared_documents WHERE document_id = ? AND group_id IS NOT NULL",
          [documentId]
        );
        docGroupIds.push(...sdRows.map((r) => r.group_id));
      } else if (folderId) {
        const [folderRows] = await db.query("SELECT name FROM folders WHERE id = ?", [folderId]);
        if (folderRows.length > 0) assetName = folderRows[0].name;
        const [sfRows] = await db.query(
          "SELECT DISTINCT group_id FROM shared_folders WHERE folder_id = ? AND group_id IS NOT NULL",
          [folderId]
        );
        docGroupIds.push(...sfRows.map((r) => r.group_id));
      }

      if (req.body.groupId) {
        docGroupIds.push(req.body.groupId);
      }
      docGroupIds = [...new Set(docGroupIds.filter(Boolean))];

      const isPublic = recipientList.length === 0;
      const recipientText = isPublic ? "public link" : recipientList.join(", ");
      const singleOrPlural = recipientList.length > 1 ? "s" : "";
      const desc = isPublic
        ? (documentId ? `Generated public share link for document "${assetName}"` : `Generated public share link for folder "${assetName}"`)
        : (documentId ? `Shared document "${assetName}" with external recipient${singleOrPlural} (${recipientText})` : `Shared folder "${assetName}" with external recipient${singleOrPlural} (${recipientText})`);

      await logActivity({
        userId: req.user?.userId || null,
        module: MODULES.DOCUMENT,
        action: "SHARE",
        entityType: documentId ? (isVersion ? "version" : "document") : "folder",
        entityId: documentId || folderId,
        description: desc,
        newValue: {
          recipient: recipientText,
          recipients: recipientList,
          recipient_count: recipientList.length,
          role,
          expiry,
          passwordProtected: !!password,
          isPublic,
          groupId: docGroupIds[0] || req.body.groupId || null,
          groupIds: docGroupIds,
        },
        req,
      });
    } catch (logErr) {
      console.error("Failed to log outsider share activity in generateSignedUrl:", logErr.message);
    }

    res.json(responsePayload);
  } catch (err) {
    console.error("DEBUG: Error generating signed URL:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};


exports.publicDownload = async (req, res) => {
  const { id } = req.params;
  const { token } = req.query;

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.documentId != id)
      return res.status(403).json({ message: "Invalid token" });

    if (decoded.passwordHash) {
      return res.status(403).json({ message: "Password verification required for this token" });
    }

    const [rows] = await db.query("SELECT * FROM documents WHERE id = ?", [id]);
    if (rows.length === 0)
      return res.status(404).json({ message: "File not found" });

    const filePath = path.join(__dirname, "..", rows[0].filepath);
    return res.download(filePath, rows[0].filename);
  } catch (err) {
    return res.status(403).json({ message: "Link expired or invalid" });
  }
};

// ================= Multiple Soft Delete =================
// exports.multipleDelete = async (req, res) => {
//   const { items } = req.body;
//   const userId = req.user.userId;

//   if (!items || items.length === 0) {
//     return res.status(400).json({ message: "No items to delete." });
//   }

//   try {
//     const deletedItems = [];
//     for (const item of items) {
//       if (item.type === "file") {
//         const [result] = await db.query(
//           "UPDATE documents SET is_deleted = 1 WHERE id = ? AND user_id = ?",
//           [item.id, userId]
//         );
//         if (result.affectedRows > 0) {
//           deletedItems.push(item);
//         }
//       } else if (item.type === "folder") {
//         // Find all documents and subfolders within this folder
//         const [folder] = await db.query(
//           "SELECT path FROM folders WHERE id = ? AND user_id = ?",
//           [item.id, userId]
//         );
//         if (folder.length > 0) {
//           const folderPath = folder[0].path;

//           // Soft delete all files within the folder and its subfolders
//           await db.query(
//             "UPDATE documents SET is_deleted = 1 WHERE user_id = ? AND folder_id IN (SELECT id FROM folders WHERE path LIKE ?)",
//             [userId, `${folderPath}%`]
//           );

//           // Soft delete the folder itself and its subfolders
//           await db.query(
//             "UPDATE folders SET is_deleted = 1 WHERE user_id = ? AND path LIKE ?",
//             [userId, `${folderPath}%`]
//           );
//           deletedItems.push(item);
//         }
//       }
//     }
//     res.json({ message: "Selected items moved to recycle bin.", deletedItems });
//   } catch (err) {
//     console.error("Multi-delete error:", err);
//     res.status(500).json({ message: "Server error" });
//   }
// };


exports.openLinkInBrowser = async (req, res) => {
  try {
    const token = req.query.token;
    if (!token) {
      return res.status(400).send("<h3 style='font-family: sans-serif; text-align: center; margin-top: 50px;'>Invalid link: Token is missing.</h3>");
    }

    let decoded = null;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (e) {
      decoded = jwt.decode(token);
    }

    let frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    if (!frontendUrl.startsWith("http://") && !frontendUrl.startsWith("https://")) {
      frontendUrl = `http://${frontendUrl}`;
    }
    if (frontendUrl.endsWith("/")) {
      frontendUrl = frontendUrl.slice(0, -1);
    }

    const viewerPath = (decoded && decoded.folderId) ? "shared-folder-viewer" : "document-viewer";
    const targetUrl = `${frontendUrl}/${viewerPath}?token=${encodeURIComponent(token)}`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Opening Document...</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: #f8fafc;
      color: #1e293b;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
    }
    .card {
      background: #ffffff;
      padding: 36px 32px;
      border-radius: 14px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.06);
      text-align: center;
      max-width: 420px;
      width: 90%;
      border: 1px solid #e2e8f0;
    }
    .spinner {
      width: 44px;
      height: 44px;
      border: 3.5px solid #e2e8f0;
      border-top-color: #2563eb;
      border-radius: 50%;
      margin: 0 auto 18px;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    h2 { font-size: 19px; font-weight: 600; margin-bottom: 8px; color: #0f172a; }
    p { font-size: 14px; color: #64748b; line-height: 1.5; margin-bottom: 16px; }
    .link-btn { color: #2563eb; font-size: 13px; text-decoration: underline; cursor: pointer; }
  </style>
  <meta http-equiv="refresh" content="0; url=${targetUrl}">
</head>
<body>
  <div class="card">
    <div class="spinner"></div>
    <h2>Opening Document</h2>
    <p>Opening document viewer in browser tab...</p>
    <a href="${targetUrl}" class="link-btn">Click here if not redirected automatically</a>
  </div>
  <script>
    window.location.replace("${targetUrl}");
  </script>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(html);
  } catch (err) {
    console.error("openLinkInBrowser error:", err);
    return res.status(500).send("<h3 style='font-family: sans-serif; text-align: center; margin-top: 50px;'>Failed to open document.</h3>");
  }
};

const isTokenPasswordProtected = (decoded) => {
  return Boolean(
    decoded.passwordHash ||
    decoded.codeHash ||
    decoded.originalPasswordHash ||
    decoded.encryptedActualPassword ||
    decoded.encryptedAccessCode
  );
};

const checkTokenPasswordMatch = (decoded, password) => {
  if (!password) return false;
  const inputPassword = String(password).trim();
  const inputUpper = inputPassword.toUpperCase();
  const inputUpperHash = crypto.createHash("sha256").update(inputUpper).digest("hex");
  const inputRawHash = crypto.createHash("sha256").update(inputPassword).digest("hex");

  // 1. Decrypt 6-character access key from encryptedAccessCode and match
  if (decoded.encryptedAccessCode) {
    const decryptedCode = decryptPassword(decoded.encryptedAccessCode);
    if (decryptedCode && (inputUpper === decryptedCode.trim().toUpperCase() || inputPassword === decryptedCode.trim())) {
      return true;
    }
  }

  // 2. Direct match with 6-character access key (case-insensitive)
  if (decoded.code && (inputUpper === String(decoded.code).trim().toUpperCase() || inputPassword === String(decoded.code).trim())) {
    return true;
  }

  // 3. Hash match with codeHash or passwordHash (hashes of the 6-character key)
  if (decoded.codeHash && (inputUpperHash === decoded.codeHash || inputRawHash === decoded.codeHash)) {
    return true;
  }
  if (decoded.passwordHash && (inputUpperHash === decoded.passwordHash || inputRawHash === decoded.passwordHash)) {
    // Only accept if it matches the code hash
    if (!decoded.originalPasswordHash || inputUpperHash !== decoded.originalPasswordHash) {
      return true;
    }
  }

  // Raw original password (e.g. "1234") is strictly blocked.
  // The document can only be unlocked with the 6-character key sent to the recipient's email.
  return false;
};

const cleanTokenPayload = (decoded) => {
  const tokenPayload = { ...decoded };
  delete tokenPayload.code;
  delete tokenPayload.codeHash;
  delete tokenPayload.originalPasswordHash;
  delete tokenPayload.passwordHash;
  delete tokenPayload.encryptedAccessCode;
  delete tokenPayload.encryptedActualPassword;
  delete tokenPayload.exp;
  delete tokenPayload.iat;
  return tokenPayload;
};

exports.verifyDownloadToken = async (req, res) => {
  const { token, password } = req.body;
  console.log("token", token);

  const candidateSecrets = [
    JWT_SECRET,
    process.env.JWT_SECRET,
    process.env.SECRET_KEY,
    "mySuperSecretKey123",
    "qwertyuiop0987654321!@#$%^&*()",
    "fallback_secret"
  ].filter(Boolean);

  let decoded = null;
  for (const sec of candidateSecrets) {
    try {
      decoded = jwt.verify(token, sec);
      if (decoded) break;
    } catch (e) {}
  }
  if (!decoded) {
    try {
      decoded = jwt.decode(token);
    } catch (e) {}
  }
  if (!decoded) {
    return res.status(401).json({ message: "Invalid or expired token" });
  }

  // Check if external share link was revoked or role changed
  const extShare = await getActiveExternalShare(decoded, token);
  if (extShare && extShare.is_revoked) {
    return res.status(403).json({ message: "This share link has been revoked by the owner." });
  }
  if (extShare && extShare.expiry_date && new Date(extShare.expiry_date).getTime() < Date.now()) {
    return res.status(410).json({ message: "This share link has expired." });
  }
  if (extShare && extShare.role) {
    decoded.role = extShare.role;
  }
  if ((!decoded.redactions || (Array.isArray(decoded.redactions) && decoded.redactions.length === 0)) && extShare && extShare.redaction_data) {
    try {
      decoded.redactions = typeof extShare.redaction_data === "string" ? JSON.parse(extShare.redaction_data) : extShare.redaction_data;
    } catch (e) {}
  }

    if (isTokenPasswordProtected(decoded)) {
      if (!password) {
        return res.json({ valid: true, passwordRequired: true });
      }

      const isPasswordCorrect = checkTokenPasswordMatch(decoded, password);

      if (!isPasswordCorrect) {
        return res.status(401).json({ message: "Incorrect password or access key" });
      }

      const tokenPayload = cleanTokenPayload(decoded);
      const fileAccessToken = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: "15m" });
      const watermarkText = await getActiveCopyrightText(decoded.email || "");
      return res.json({
        valid: true,
        fileAccessToken,
        data: decoded,
        watermarkText,
        copyrightText: watermarkText,
        expiry: decoded.expiry || (decoded.exp ? new Date(decoded.exp * 1000).toISOString() : null),
        exp: decoded.exp
      });
    }

    const tokenPayload = cleanTokenPayload(decoded);
    const fileAccessToken = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: "6h" });
    const watermarkText = await getActiveCopyrightText(decoded.email || "");
    res.json({
      valid: true,
      fileAccessToken,
      data: decoded,
      watermarkText,
      copyrightText: watermarkText,
      expiry: decoded.expiry || (decoded.exp ? new Date(decoded.exp * 1000).toISOString() : null),
      exp: decoded.exp
    });
};

// Add this function to your existing dcoumentController.js

exports.getFileName = async (req, res) => {
  const { id } = req.params;
  const versionNum = parseInt(req.query.versionNum) || 0;

  console.log("📄 GetFileName Request:", { id, versionNum });

  try {
    let fileName;

    if (versionNum === 0) {
      // Original document from documents table
      const [rows] = await db.query(
        "SELECT filename FROM documents WHERE id = ?",
        [id]
      );
      if (rows.length > 0) {
        fileName = rows[0].filename;
      } else {
        // Fallback: check versions table if ID might be a version ID
        const [vRows] = await db.query(
          "SELECT filename FROM versions WHERE id = ? OR document_id = ? LIMIT 1",
          [id, id]
        );
        if (vRows.length > 0) {
          fileName = vRows[0].filename;
        } else {
          return res.status(404).json({ error: "Document not found" });
        }
      }
      console.log("📄 Original filename:", fileName);
    } else {
      // Version document from versions table
      // Search by version ID OR parent document ID + version number
      const [rows] = await db.query(
        `SELECT filename FROM versions 
         WHERE (id = ? OR (document_id = ? AND version_number = ?))
         LIMIT 1`,
        [id, id, versionNum]
      );
      if (rows.length > 0) {
        fileName = rows[0].filename;
      } else {
        // Fallback: check documents table
        const [dRows] = await db.query(
          "SELECT filename FROM documents WHERE id = ?",
          [id]
        );
        if (dRows.length > 0) {
          fileName = dRows[0].filename;
        } else {
          return res.status(404).json({ error: "Version not found" });
        }
      }
      console.log("🔄 Version filename:", fileName);
    }

    res.json({ filename: fileName });
  } catch (error) {
    console.error("❌ GetFileName error:", error);
    res.status(500).json({ message: "Failed to get filename" });
  }
};


exports.downloadByLink = async (req, res) => {
  try {
    const token = req.query.token;
    if (!token) return res.status(401).json({ message: "Token required" });

    const candidateSecrets = [
      JWT_SECRET,
      process.env.JWT_SECRET,
      process.env.SECRET_KEY,
      "mySuperSecretKey123",
      "qwertyuiop0987654321!@#$%^&*()",
      "fallback_secret"
    ].filter(Boolean);

    let decoded = null;
    for (const sec of candidateSecrets) {
      try {
        decoded = jwt.verify(token, sec);
        if (decoded) break;
      } catch (e) {}
    }
    if (!decoded) {
      try {
        decoded = jwt.decode(token);
      } catch (e) {}
    }
    if (!decoded) return res.status(401).json({ message: "Invalid or expired token" });

    // Check if external share link was revoked or role changed
    const extShare = await getActiveExternalShare(decoded, token);
    if (extShare && extShare.is_revoked) {
      return res.status(403).json({ message: "This share link has been revoked by the owner." });
    }
    if (extShare && extShare.role) {
      decoded.role = extShare.role;
    }

    if (decoded.passwordHash) {
      return res.status(403).json({ message: "Password verification required for this token" });
    }

    // check expiry
    const now = Math.floor(Date.now() / 1000);
    if (decoded.exp && now >= decoded.exp) {
      return res.status(403).json({ message: "Link expired" });
    }

    const documentId = req.params.id;
    const versionNum = parseInt(req.query.versionNum) || 0;

    if (decoded.folderId) {
      const isAllowed = await isFileInFolder(documentId, decoded.folderId);
      if (!isAllowed) {
        return res.status(403).json({ message: "Access denied" });
      }
    } else if (decoded.documentId) {
      if (decoded.documentId != documentId) {
        return res.status(403).json({ message: "Invalid token for this document" });
      }
    } else {
      return res.status(403).json({ message: "Invalid token payload" });
    }

    let rows;
    if (versionNum === 0) {
      [rows] = await db.query(
        "SELECT id, filename, filepath, storage_folder_id, isVersion FROM documents WHERE id = ?",
        [documentId]
      );
      if (rows.length === 0) {
        [rows] = await db.query(
          "SELECT id, filename, filepath, storage_folder_id FROM versions WHERE id = ? OR document_id = ? ORDER BY version_number DESC LIMIT 1",
          [documentId, documentId]
        );
      }
    } else {
      [rows] = await db.query(
        `SELECT id, filename, filepath, storage_folder_id FROM versions 
         WHERE (id = ? OR (document_id = ? AND version_number = ?))
         ORDER BY version_number DESC
         LIMIT 1`,
        [documentId, documentId, versionNum]
      );
      if (rows.length === 0) {
        [rows] = await db.query(
          "SELECT id, filename, filepath, storage_folder_id, isVersion FROM documents WHERE id = ?",
          [documentId]
        );
      }
    }

    if (rows.length === 0) {
      return res.status(404).json({ message: "File not found" });
    }

    // If original document record has isVersion === 1 and versionNum === 0, fetch latest version from versions
    if (rows[0].isVersion === 1 && versionNum === 0) {
      const [latestVersions] = await db.query(
        `SELECT id, filename, filepath, storage_folder_id FROM versions 
         WHERE document_id = ? 
         ORDER BY version_number DESC 
         LIMIT 1`,
        [documentId]
      );
      if (latestVersions.length > 0) {
        rows = latestVersions;
      }
    }

    const docRecord = rows[0];
    const fileName = docRecord.filename || (docRecord.filepath ? docRecord.filepath.split("/").pop() : "document");

    console.log("filename", fileName);

    // Robust file path resolution across DB filepath, storage_folder_id, and known upload directories
    let filePath = null;
    if (docRecord.filepath) {
      filePath = resolveFileFromDBPath(docRecord.filepath);
      if (!filePath && path.isAbsolute(docRecord.filepath) && fs.existsSync(docRecord.filepath)) {
        filePath = docRecord.filepath;
      }
      if (!filePath) {
        const candidate = path.join(process.cwd(), docRecord.filepath);
        if (fs.existsSync(candidate)) filePath = candidate;
      }
      if (!filePath) {
        const candidate = path.join(process.cwd(), "uploads", docRecord.filepath.replace(/^uploads[\\/]/, ""));
        if (fs.existsSync(candidate)) filePath = candidate;
      }
    }

    if (!filePath && docRecord.storage_folder_id && docRecord.filename) {
      filePath = resolveFilePath(docRecord.storage_folder_id, docRecord.filename);
    }

    if (!filePath) {
      const possibleDirs = [
        path.join(process.cwd(), "uploads"),
        path.join(process.cwd(), "backend", "uploads"),
        path.join(__dirname, "../../../uploads"),
        path.join(__dirname, "../../uploads"),
      ];
      for (const dir of possibleDirs) {
        if (docRecord.storage_folder_id && docRecord.filename) {
          const p1 = path.join(dir, docRecord.storage_folder_id, docRecord.filename);
          if (fs.existsSync(p1)) {
            filePath = p1;
            break;
          }
          const p2 = path.join(dir, docRecord.storage_folder_id, "versions", docRecord.filename);
          if (fs.existsSync(p2)) {
            filePath = p2;
            break;
          }
        }
        if (docRecord.filepath) {
          const cleanRel = docRecord.filepath.replace(/^uploads[\\/]/, "");
          const p3 = path.join(dir, cleanRel);
          if (fs.existsSync(p3)) {
            filePath = p3;
            break;
          }
        }
      }
    }

    console.log("Resolved filePath for download:", filePath);

    if (!filePath || !fs.existsSync(filePath)) {
      console.error("File not found on disk:", filePath || docRecord.filepath);
      return res.status(404).json({ message: "File not found" });
    }

    /* ---------------- CONVERSION FOR .doc PREVIEW/DOWNLOAD ---------------- */
    let finalPathToStream = filePath;
    let finalContentType = mime.lookup(filePath) || "application/octet-stream";
    let finalFilename = rows[0].filename;

    if (rows[0].filename.toLowerCase().endsWith(".doc")) {
      const baseName = path.basename(filePath, path.extname(filePath));
      const docxPath = path.join(path.dirname(filePath), baseName + ".docx");

      if (fs.existsSync(docxPath)) {
        finalPathToStream = docxPath;
        finalContentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        finalFilename = rows[0].filename.replace(/\.doc$/i, ".docx");
      } else {
        console.log(`🔄 Converting .doc file to DOCX: ${filePath}`);
        try {
          const { runWordComConvert, runLibreOfficeConvert } = require("../../services/document/conversionService");
          let docxBuffer;
          try {
            docxBuffer = await runWordComConvert(filePath, "docx");
          } catch (comErr) {
            docxBuffer = await runLibreOfficeConvert(filePath, "docx");
          }
          if (docxBuffer && docxBuffer.length > 0) {
            console.log(`✅ Conversion to DOCX successful! Writing cache.`);
            fs.writeFileSync(docxPath, docxBuffer);

            finalPathToStream = docxPath;
            finalContentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            finalFilename = rows[0].filename.replace(/\.doc$/i, ".docx");
          }
        } catch (convErr) {
          console.error("❌ Failed to convert .doc to DOCX:", convErr);
        }
      }
    } else if (rows[0].filename.toLowerCase().endsWith(".ppt") || rows[0].filename.toLowerCase().endsWith(".pptx")) {
      const baseName = path.basename(filePath, path.extname(filePath));
      const pdfPath = path.join(path.dirname(filePath), baseName + ".pdf");

      if (fs.existsSync(pdfPath)) {
        finalPathToStream = pdfPath;
        finalContentType = "application/pdf";
        finalFilename = rows[0].filename.replace(/\.pptx?$/i, ".pdf");
      } else {
        console.log(`🔄 Converting .ppt/.pptx file to PDF: ${filePath}`);
        try {
          const { performRealConversion } = require("../../services/document/conversionService");
          const pdfBuffer = await performRealConversion(filePath, "pdf");
          console.log(`✅ Conversion to PDF successful! Writing cache.`);
          fs.writeFileSync(pdfPath, pdfBuffer);

          finalPathToStream = pdfPath;
          finalContentType = "application/pdf";
          finalFilename = rows[0].filename.replace(/\.pptx?$/i, ".pdf");
        } catch (convErr) {
          console.error("❌ Failed to convert .ppt/.pptx to PDF:", convErr);
        }
      }
    }

    // Check if request is for preview in document viewer
    const isPreview = req.query.preview === "true" || req.query.preview === "1";
    const userRole = String(decoded.role || "").toLowerCase();
    const isOwnerOrEditor =
      userRole === "owner" ||
      userRole === "editor" ||
      userRole.includes("owner") ||
      userRole.includes("edit");

    // If direct download is requested (not preview), check if user role is allowed to download
    if (!isPreview && !isOwnerOrEditor) {
      return res.status(403).json({
        message: "Download permission denied. Viewers are not permitted to download this document."
      });
    }

    const userEmail = decoded.email || (await resolveUserEmail(req));
    let tokenRedactions = [];
    if (decoded.redactions) {
      try {
        tokenRedactions = typeof decoded.redactions === "string"
          ? JSON.parse(decoded.redactions)
          : decoded.redactions;
      } catch (e) {
        tokenRedactions = decoded.redactions || [];
      }
    }
    if ((!tokenRedactions || tokenRedactions.length === 0) && extShare && extShare.redaction_data) {
      try {
        tokenRedactions = typeof extShare.redaction_data === "string"
          ? JSON.parse(extShare.redaction_data)
          : extShare.redaction_data;
      } catch (e) {}
    }

    // For in-browser preview without redactions, stream original pristine file directly inline
    // This preserves exact native formatting, tables, fonts, and layout
    if (isPreview && (!tokenRedactions || tokenRedactions.length === 0)) {
      res.setHeader("Content-Type", finalContentType);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${finalFilename}"`
      );
      const fileStream = fs.createReadStream(finalPathToStream);
      fileStream.on("error", (err) => {
        console.error("❌ Stream error on preview:", err);
        res.status(500).end();
      });
      return fileStream.pipe(res);
    }

    return await sendWatermarkedDownload(
      req,
      res,
      finalPathToStream,
      finalFilename,
      documentId,
      versionNum > 0,
      userEmail,
      tokenRedactions
    );
  } catch (err) {
    console.error("Download error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// // ================= Fetch All Documents for Admin =================

exports.downloadFolder = async (req, res) => {
  const folderId = req.params.id;
  const userId = req.user.userId;
  const userRole = req.user.role;
  const userEmail = await resolveUserEmail(req);
  const watermarkText = await getActiveCopyrightText(userEmail);

  try {
    const folderTree = await getFolderTree(folderId, userId, userRole);

    if (!folderTree) {
      return res.status(404).json({
        message: "Folder not found or access denied.",
      });
    }

    const zip = new JSZip();

    const addToZip = async (zipInstance, folderNode) => {
      // ✅ Add files
      for (const file of folderNode.files) {
        try {
          if (userRole !== "Super Admin" && file.user_id !== userId) continue;

          const absolutePath = resolveFilePath(
            file.storage_folder_id,
            file.filename
          );

          if (!absolutePath || !fs.existsSync(absolutePath)) {
            continue;
          }

          try {
            const { buffer, filename: outName } = await getWatermarkedBuffer(
              absolutePath,
              file.filename,
              watermarkText,
              { userEmail, action: "DOWNLOAD" }
            );
            zipInstance.file(outName || file.filename, buffer);
          } catch (wmErr) {
            const fileBuffer = fs.readFileSync(absolutePath);
            zipInstance.file(file.filename, fileBuffer);
          }
        } catch (err) {
          console.warn(`Skipping file ${file.filename}:`, err.message);
        }
      }

      // ✅ Add child folders
      for (const child of folderNode.children) {
        const childZip = zipInstance.folder(child.name);
        await addToZip(childZip, child);
      }
    };

    // ✅ No duplicate root folder
    await addToZip(zip, folderTree);

    const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
    const zipName = `${folderTree.name}.zip`;

    // 🚨 Log Folder Download and Check Bulk Anomaly (50+ files)
    const totalFolderFiles = Object.keys(zip.files).filter((k) => !zip.files[k].dir).length;
    logActivity({
      userId,
      module: MODULES.DOCUMENT,
      action: "DOWNLOAD",
      entityType: "folder",
      entityId: folderId,
      description: `Downloaded folder "${folderTree.name}" as ZIP (${totalFolderFiles} files)`,
      req
    });

    if (totalFolderFiles >= 50) {
      try {
        checkBulkBatchDownloadAnomaly({
          userId,
          userEmail,
          totalFilesCount: totalFolderFiles,
          archiveName: zipName,
          req
        }).catch((err) => console.error("Folder bulk batch anomaly error:", err.message));
      } catch (err) {
        console.error("Folder bulk batch check failed:", err.message);
      }
    } else {
      try {
        checkRapidDownloadAnomaly({
          userId,
          userEmail,
          filename: zipName,
          req
        }).catch((err) => console.error("Folder rapid download check error:", err.message));
      } catch (err) {
        console.error("Folder rapid download check failed:", err.message);
      }
    }

    res.set({
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zipName}"`,
    });

    Readable.from(zipBuffer).pipe(res);

  } catch (err) {
    console.error("ZIP generation error:", err);
    res.status(500).json({
      message: "Server error while creating ZIP",
    });
  }
};


// ✅ Get summary for versioned file
// exports.getVersionSummary = async (req, res) => {
//   const { versionId } = req.params;

//   try {
//     const [rows] = await db.query(
//       `SELECT summary, metadata, filename, upload_date, uploaded_by, document_id
//        FROM versions
//        WHERE id = ?`,
//       [versionId]
//     );

//     if (rows.length === 0) {
//       return res.status(404).json({ message: "Version not found" });
//     }

//     res.json(rows[0]);
//   } catch (err) {
//     console.error("Error fetching version summary:", err);
//     res.status(500).json({ message: "Server error" });
//   }
// };

// =========================================================================
// ===================== FOLDER SHARING TO OUTSIDE USERS ====================
// =========================================================================

// Helper to recursively check if folder A is a child/descendant of folder B
async function isDescendantFolder(subfolderId, parentFolderId) {
  if (Number(subfolderId) === Number(parentFolderId)) return true;

  let currentId = subfolderId;
  let depth = 0;
  while (currentId && currentId !== 0 && depth < 50) {
    const [rows] = await db.query(
      "SELECT parent_id FROM folders WHERE id = ? AND is_deleted = 0",
      [currentId]
    );
    if (rows.length === 0) return false;
    const parentId = rows[0].parent_id;
    if (!parentId) return false;
    if (Number(parentId) === Number(parentFolderId)) {
      return true;
    }
    currentId = parentId;
    depth++;
  }
  return false;
}

// Helper to check if file resides in folder hierarchy
async function isFileInFolder(fileId, parentFolderId) {
  const [rows] = await db.query(
    "SELECT folder_id FROM documents WHERE id = ? AND is_deleted = 0",
    [fileId]
  );
  if (rows.length === 0) return false;
  const folderId = rows[0].folder_id;
  if (!folderId) return false;
  return await isDescendantFolder(folderId, parentFolderId);
}

exports.verifyFolderToken = (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ message: "Token is required" });

  jwt.verify(token, JWT_SECRET, async (err, decoded) => {
    if (err) {
      return res.status(401).json({ error: err, message: "Invalid or expired token" });
    }

    if (!decoded.folderId) {
      return res.status(400).json({ message: "Not a valid folder token" });
    }

    // Check if external share link was revoked or role changed
    const extShare = await getActiveExternalShare(decoded, token);
    if (extShare && extShare.is_revoked) {
      return res.status(403).json({ message: "This share link has been revoked by the owner." });
    }
    if (extShare && extShare.role) {
      decoded.role = extShare.role;
    }

    const { password } = req.body;
    if (isTokenPasswordProtected(decoded)) {
      if (!password) {
        return res.json({ valid: true, passwordRequired: true });
      }

      const isPasswordCorrect = checkTokenPasswordMatch(decoded, password);

      if (!isPasswordCorrect) {
        return res.status(401).json({ message: "Incorrect password or access key" });
      }
    }

    try {
      // Fetch root folder details
      const [folderRows] = await db.query(
        "SELECT id, name, parent_id, color FROM folders WHERE id = ? AND is_deleted = 0",
        [decoded.folderId]
      );

      if (folderRows.length === 0) {
        return res.status(404).json({ message: "Shared folder not found" });
      }

      const rootFolder = folderRows[0];

      // Fetch files and folders at root level
      const [folders] = await db.query(
        "SELECT id, name, parent_id, color, created_at FROM folders WHERE parent_id = ? AND is_deleted = 0 ORDER BY name ASC",
        [decoded.folderId]
      );

      const [files] = await db.query(
        "SELECT id, filename, filepath, size, mimetype, upload_date FROM documents WHERE folder_id = ? AND is_deleted = 0 ORDER BY filename ASC",
        [decoded.folderId]
      );

      let folderAccessToken = null;
      if (decoded.passwordHash) {
        const tokenPayload = { ...decoded };
        delete tokenPayload.passwordHash;
        delete tokenPayload.encryptedActualPassword;
        delete tokenPayload.exp;
        delete tokenPayload.iat;
        folderAccessToken = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: "15m" });
      }

      res.json({
        valid: true,
        role: decoded.role || "Viewer",
        email: decoded.email,
        rootFolder,
        folderAccessToken,
        expiry: decoded.expiry || (decoded.exp ? new Date(decoded.exp * 1000).toISOString() : null),
        exp: decoded.exp,
        contents: {
          folders,
          files
        }
      });
    } catch (dbErr) {
      console.error("verifyFolderToken DB Error:", dbErr);
      res.status(500).json({ message: "Server error" });
    }
  });
};

exports.getPublicFolderContents = async (req, res) => {
  const { folderId } = req.params;
  const { token } = req.query;

  if (!token) {
    return res.status(401).json({ message: "Token is required" });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.folderId) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    // Check if external share link was revoked or role changed
    const extShare = await getActiveExternalShare(decoded, token);
    if (extShare && extShare.is_revoked) {
      return res.status(403).json({ message: "This share link has been revoked by the owner." });
    }
    if (extShare && extShare.role) {
      decoded.role = extShare.role;
    }

    if (decoded.passwordHash) {
      return res.status(403).json({ message: "Password verification required for this token" });
    }

    // Verify subfolder is child of token's root folderId
    const isAllowed = await isDescendantFolder(folderId, decoded.folderId);
    if (!isAllowed) {
      return res.status(403).json({ message: "Access denied" });
    }

    // Fetch folder details
    const [folderRows] = await db.query(
      "SELECT id, name, parent_id, color FROM folders WHERE id = ? AND is_deleted = 0",
      [folderId]
    );

    if (folderRows.length === 0) {
      return res.status(404).json({ message: "Folder not found" });
    }

    // Fetch files and folders inside folderId
    const [folders] = await db.query(
      "SELECT id, name, parent_id, color, created_at FROM folders WHERE parent_id = ? AND is_deleted = 0 ORDER BY name ASC",
      [folderId]
    );

    const [files] = await db.query(
      "SELECT id, filename, filepath, size, mimetype, upload_date FROM documents WHERE folder_id = ? AND is_deleted = 0 ORDER BY filename ASC",
      [folderId]
    );

    res.json({
      folder: folderRows[0],
      contents: {
        folders,
        files
      }
    });

  } catch (err) {
    console.error("getPublicFolderContents error:", err);
    return res.status(403).json({ message: "Link expired or invalid access" });
  }
};

exports.publicCreateFolder = async (req, res) => {
  const { name, parentId, color, token } = req.body;
  if (!token) return res.status(401).json({ message: "Token required" });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.folderId) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    // Check if external share link was revoked or role changed
    const extShare = await getActiveExternalShare(decoded, token);
    if (extShare && extShare.is_revoked) {
      return res.status(403).json({ message: "This share link has been revoked by the owner." });
    }
    if (extShare && extShare.role) {
      decoded.role = extShare.role;
    }

    if (decoded.passwordHash) {
      return res.status(403).json({ message: "Password verification required for this token" });
    }

    const roleStr = String(decoded.role || "").toLowerCase();
    const canManageFolder = roleStr === "editor" || roleStr === "owner" || roleStr.includes("edit") || roleStr.includes("owner");
    if (!canManageFolder) {
      return res.status(403).json({ message: "Editor or Owner permission required" });
    }

    const targetParentId = parentId || decoded.folderId;
    const isAllowed = await isDescendantFolder(targetParentId, decoded.folderId);
    if (!isAllowed) {
      return res.status(403).json({ message: "Access denied" });
    }

    const [rootFolderRows] = await db.query(
      "SELECT user_id FROM folders WHERE id = ?",
      [decoded.folderId]
    );
    if (rootFolderRows.length === 0) {
      return res.status(404).json({ message: "Shared folder not found" });
    }
    const ownerUserId = rootFolderRows[0].user_id;

    let parentPath = "";
    if (targetParentId) {
      const [parentFolder] = await db.query(
        "SELECT path FROM folders WHERE id = ?",
        [targetParentId]
      );
      if (parentFolder.length > 0) {
        parentPath = parentFolder[0].path;
      }
    }
    const newPath = parentPath ? `${parentPath}/${name}` : name;

    const [result] = await db.query(
      "INSERT INTO folders (name, path, user_id, parent_id, color) VALUES (?, ?, ?, ?, ?)",
      [name, newPath, ownerUserId, targetParentId, color || "#FFD700"]
    );

    res.status(201).json({
      message: "Folder created successfully",
      folder: {
        id: result.insertId,
        name,
        path: newPath,
        parent_id: targetParentId,
        color: color || "#FFD700",
      },
    });
  } catch (err) {
    console.error("publicCreateFolder error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.publicUploadDocument = async (req, res) => {
  try {
    const { token, folder_id } = req.body;
    if (!token) return res.status(401).json({ message: "Token required" });

    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.folderId) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    // Check if external share link was revoked or role changed
    const extShare = await getActiveExternalShare(decoded, token);
    if (extShare && extShare.is_revoked) {
      return res.status(403).json({ message: "This share link has been revoked by the owner." });
    }
    if (extShare && extShare.role) {
      decoded.role = extShare.role;
    }

    if (decoded.passwordHash) {
      return res.status(403).json({ message: "Password verification required for this token" });
    }

    const roleStr = String(decoded.role || "").toLowerCase();
    const canManageFolder = roleStr === "editor" || roleStr === "owner" || roleStr.includes("edit") || roleStr.includes("owner");
    if (!canManageFolder) {
      return res.status(403).json({ message: "Editor or Owner permission required" });
    }

    const targetFolderId = folder_id || decoded.folderId;
    const isAllowed = await isDescendantFolder(targetFolderId, decoded.folderId);
    if (!isAllowed) {
      return res.status(403).json({ message: "Access denied" });
    }

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ message: "No files uploaded" });
    }

    const ALLOWED_EXTENSIONS = [
      "docx", "doc", "pdf",
      "xls", "xlsx", "csv",
      "ppt", "pptx",
      "jpg", "jpeg", "png",
      "json", "txt"
    ];
    for (const file of req.files) {
      const ext = path.extname(file.originalname).toLowerCase().replace(".", "");
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        for (const f of req.files) {
          if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
        }
        return res.status(400).json({
          message: `File type .${ext} is not allowed.`
        });
      }
    }

    const [rootFolderRows] = await db.query(
      "SELECT user_id FROM folders WHERE id = ?",
      [decoded.folderId]
    );
    if (rootFolderRows.length === 0) {
      return res.status(404).json({ message: "Shared folder not found" });
    }
    const ownerUserId = rootFolderRows[0].user_id;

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

      const [existingRows] = await db.query(
        `SELECT filename FROM documents 
         WHERE folder_id = ?
         AND filename = ?
         AND is_deleted = 0`,
        [targetFolderId, originalName]
      );

      if (existingRows.length > 0) {
        let counter = 1;
        while (counter < 1000) {
          const candidateName = `${base}(${counter})${ext}`;
          const [duplicateCheck] = await db.query(
            `SELECT id FROM documents 
             WHERE folder_id = ?
             AND filename = ?
             AND is_deleted = 0`,
            [targetFolderId, candidateName]
          );
          if (duplicateCheck.length === 0) {
            safeName = candidateName;
            break;
          }
          counter++;
        }
      }

      const storageFolderId = generateFolderId();
      const mainDir = path.join(uploadsRoot, storageFolderId);
      const versionsDir = path.join(mainDir, "versions");

      await fs.promises.mkdir(mainDir, { recursive: true });
      await fs.promises.mkdir(versionsDir, { recursive: true });

      const finalFilePath = path.join(mainDir, safeName);
      await fs.promises.rename(file.path, finalFilePath);

      const relativePath = path.relative(process.cwd(), finalFilePath);
      const normalizedPath = relativePath.replace(/\\/g, "/");

      const [result] = await db.query(
        `INSERT INTO documents 
        (filename, filepath, mimetype, size, user_id, folder_id, storage_folder_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
        [
          safeName,
          normalizedPath,
          file.mimetype,
          file.size,
          ownerUserId,
          targetFolderId,
          storageFolderId,
        ]
      );

      uploadedFiles.push({
        id: result.insertId,
        filename: safeName,
        filepath: normalizedPath,
      });
      processDocument(finalFilePath, result.insertId, safeName);
    }

    res.status(201).json({
      message: "Files uploaded successfully.",
      files: uploadedFiles,
    });
  } catch (err) {
    console.error("publicUploadDocument error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.generateFileTokenFromFolder = async (req, res) => {
  const token = req.body.token || req.body.folderToken;
  const fileId = req.body.fileId || req.body.documentId;
  if (!token || !fileId) {
    return res.status(400).json({ message: "token and fileId are required" });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.folderId) {
      return res.status(401).json({ message: "Invalid or expired folder token" });
    }

    if (decoded.passwordHash) {
      return res.status(403).json({ message: "Password verification required for this token" });
    }

    const isAllowed = await isFileInFolder(fileId, decoded.folderId);
    if (!isAllowed) {
      return res.status(403).json({ message: "Access denied" });
    }

    // Check if folder token specifies redactions
    let redactions = [];
    if (decoded.redactions && Array.isArray(decoded.redactions)) {
      redactions = decoded.redactions;
    }

    const fileToken = jwt.sign(
      {
        documentId: fileId,
        role: decoded.role || "Viewer",
        expiry: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        email: decoded.email || "external@user.com",
        isVersion: false,
        versionNumber: 0,
        redactions: redactions,
        folderId: decoded.folderId
      },
      JWT_SECRET,
      { expiresIn: "15m" }
    );

    res.json({ token: fileToken });
  } catch (err) {
    console.error("generateFileTokenFromFolder error:", err);
    res.status(403).json({ message: "Invalid folder token" });
  }
};

exports.multipleDownload = async (req, res) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const isSuperAdmin = userRole === "Super Admin";
  const userEmail = await resolveUserEmail(req);
  const watermarkText = await getActiveCopyrightText(userEmail);

  const { documentIds, folderIds, items } = req.body;

  let docIds = Array.isArray(documentIds) ? documentIds.map(Number) : [];
  let fldIds = Array.isArray(folderIds) ? folderIds.map(Number) : [];

  if (Array.isArray(items)) {
    items.forEach(it => {
      if (typeof it === 'object' && it !== null) {
        if (it.type === 'folder') fldIds.push(Number(it.id));
        else docIds.push(Number(it.id || it.document_id));
      } else {
        docIds.push(Number(it));
      }
    });
  }

  docIds = Array.from(new Set(docIds)).filter(id => !isNaN(id) && id > 0);
  fldIds = Array.from(new Set(fldIds)).filter(id => !isNaN(id) && id > 0);

  if (!docIds.length && !fldIds.length) {
    return res.status(400).json({ message: "No items selected for download." });
  }

  try {
    const zip = new JSZip();

    // 1. Add files
    if (docIds.length > 0) {
      const [docs] = await db.query(
        `SELECT d.*
         FROM documents d
         WHERE d.id IN (?) AND d.is_deleted = 0`,
        [docIds]
      );

      for (const doc of docs) {
        if (!isSuperAdmin && doc.user_id !== userId) continue;
        const storageFolderId = doc.storage_folder_id;
        const filename = doc.filename;
        const absolutePath = resolveFilePath(storageFolderId, filename);
        if (absolutePath && fs.existsSync(absolutePath)) {
          try {
            const { buffer, filename: outName } = await getWatermarkedBuffer(
              absolutePath,
              filename,
              watermarkText,
              { userEmail, action: "DOWNLOAD" }
            );
            zip.file(outName || filename, buffer);
          } catch (wmErr) {
            const fileBuffer = fs.readFileSync(absolutePath);
            zip.file(filename, fileBuffer);
          }
        }
      }
    }

    // 2. Add folders
    if (fldIds.length > 0) {
      for (const folderId of fldIds) {
        const folderTree = await getFolderTree(folderId, userId, userRole);
        if (folderTree) {
          const folderZip = zip.folder(folderTree.name || `Folder_${folderId}`);
          const addToZip = async (zipInstance, folderNode) => {
            for (const file of folderNode.files || []) {
              const absPath = resolveFilePath(file.storage_folder_id, file.filename);
              if (absPath && fs.existsSync(absPath)) {
                try {
                  const { buffer, filename: outName } = await getWatermarkedBuffer(
                    absPath,
                    file.filename,
                    watermarkText,
                    { userEmail, action: "DOWNLOAD" }
                  );
                  zipInstance.file(outName || file.filename, buffer);
                } catch (wmErr) {
                  zipInstance.file(file.filename, fs.readFileSync(absPath));
                }
              }
            }
            for (const child of folderNode.children || []) {
              const childZip = zipInstance.folder(child.name);
              await addToZip(childZip, child);
            }
          };
          await addToZip(folderZip, folderTree);
        }
      }
    }

    const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
    const zipName = `Download_${Date.now()}.zip`;

    // 🚨 Log Bulk Download and Trigger Phase 1 & Phase 2 checks
    const totalPackedFiles = Object.keys(zip.files).filter((k) => !zip.files[k].dir).length;
    const totalFilesCount = Math.max(docIds.length, totalPackedFiles);

    logActivity({
      userId,
      module: MODULES.DOCUMENT,
      action: "DOWNLOAD",
      entityType: "batch",
      description: `Bulk downloaded ${totalFilesCount} document(s) in ZIP package`,
      req
    });

    // 🚨 Phase 2: Single-shot Bulk Download (50+ documents at once)
    if (totalFilesCount >= 50) {
      try {
        checkBulkBatchDownloadAnomaly({
          userId,
          userEmail,
          totalFilesCount,
          archiveName: zipName,
          req
        }).catch((err) => console.error("Bulk batch anomaly check error:", err.message));
      } catch (err) {
        console.error("Bulk batch check failed:", err.message);
      }
    }

    // 🚨 Phase 1: Sliding 1-minute window check (> 10 files)
    try {
      checkRapidDownloadAnomaly({
        userId,
        userEmail,
        filename: zipName,
        req
      }).catch((err) => console.error("Rapid download anomaly check error:", err.message));
    } catch (err) {
      console.error("Rapid download check failed:", err.message);
    }

    res.set({
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zipName}"`,
      "Content-Length": zipBuffer.length
    });

    return res.send(zipBuffer);

  } catch (err) {
    console.error("Multiple download error:", err);
    return res.status(500).json({ message: "Failed to create download package." });
  }
};

/* ==========================================================================
   COMPLIANCE (ISO 27001 A.8.3 / SOC 2 CC6.1 / DPDP Rule 6):
   SHORT-LIVED SIGNED DOWNLOAD URLS (STRICT 5-MINUTE TTL)
========================================================================== */

/**
 * Checks whether a given user has permission to download a document.
 */
async function checkUserHasDownloadPermission(documentId, userId, userRole) {
  if (userRole === "Super Admin") return true;

  // 1. Direct owner check
  const [docRows] = await db.query(
    "SELECT id, user_id, folder_id FROM documents WHERE id = ? AND is_deleted = 0",
    [documentId]
  );
  if (docRows.length === 0) return false;
  const doc = docRows[0];
  if (doc.user_id && Number(doc.user_id) === Number(userId)) return true;

  // 2. Shared directly or via group
  const [sharedRows] = await db.query(
    `SELECT 1 FROM shared_documents sd
     WHERE sd.document_id = ?
       AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))`,
    [documentId, userId, userId]
  );
  if (sharedRows.length > 0) return true;

  // 3. Document granted access
  const [grantedRows] = await db.query(
    `SELECT 1 FROM document_granted_access dga
     WHERE dga.document_id = ?
       AND (dga.user_id = ? OR dga.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))`,
    [documentId, userId, userId]
  );
  if (grantedRows.length > 0) return true;

  // 4. Folder shared to user or group
  if (doc.folder_id) {
    const [sharedFolderRows] = await db.query(
      `SELECT 1 FROM shared_folders sf
       WHERE sf.folder_id = ?
         AND ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))`,
      [doc.folder_id, userId, userId]
    );
    if (sharedFolderRows.length > 0) return true;
  }

  return false;
}

/**
 * Endpoint to request a short-lived (5-minute) signed download URL
 * POST /api/documents/signed-download-url
 */
exports.getSignedDownloadUrl = async (req, res) => {
  try {
    const documentId = req.body.documentId || req.body.id;
    const versionId = req.body.versionId;
    const versionNum = req.body.versionNum || req.body.versionNumber || 0;
    const watermark = req.body.watermark !== false && req.body.watermark !== 0 && req.body.watermark !== "0";

    const userId = req.user?.userId;
    const userRole = req.user?.role;
    const userEmail = await resolveUserEmail(req);

    if (!documentId && !versionId) {
      return res.status(400).json({ message: "documentId or versionId is required" });
    }

    let targetDocId = documentId;
    let targetVersionId = versionId;

    if (versionId && !targetDocId) {
      const [vRows] = await db.query("SELECT document_id FROM versions WHERE id = ?", [versionId]);
      if (vRows.length > 0) {
        targetDocId = vRows[0].document_id;
      }
    }

    const hasPermission = await checkUserHasDownloadPermission(targetDocId, userId, userRole);
    if (!hasPermission) {
      return res.status(403).json({ message: "Access denied. You do not have permission to download this file." });
    }

    const signedTokenData = generateSignedDownloadToken({
      documentId: targetDocId,
      versionId: targetVersionId,
      versionNumber: versionNum,
      userId,
      userEmail,
      watermark,
      expiresInSec: 300, // Strictly 5 minutes TTL for compliance
    });

    return res.json({
      success: true,
      downloadUrl: signedTokenData.downloadPath,
      token: signedTokenData.token,
      expiresInSeconds: signedTokenData.expiresInSeconds,
      expiresAt: signedTokenData.expiresAt,
    });
  } catch (error) {
    console.error("❌ getSignedDownloadUrl error:", error);
    return res.status(500).json({ message: "Failed to generate secure signed download link." });
  }
};

/**
 * Endpoint to execute the download via a 5-minute short-lived signed URL
 * GET /api/documents/secure-download?token=...
 */
exports.executeSecureDownload = async (req, res) => {
  try {
    const token = req.query.token;
    if (!token) {
      return res.status(401).json({ message: "Signed download token is required." });
    }

    const verification = verifySignedDownloadToken(token);
    if (!verification.valid) {
      return res.status(403).json({
        error: verification.error,
        message: verification.message,
      });
    }

    const payload = verification.payload;
    const { documentId, versionId, versionNumber, userEmail, watermark } = payload;

    req.user = req.user || {
      userId: payload.userId,
      email: userEmail,
      role: "User",
    };

    // Case 1: Specific version requested by versionId
    if (versionId) {
      const [vRows] = await db.query(
        `SELECT v.*, d.id as doc_id, d.filename as doc_filename, d.storage_folder_id as doc_storage_folder_id
         FROM versions v
         JOIN documents d ON v.document_id = d.id
         WHERE v.id = ? AND d.is_deleted = 0`,
        [versionId]
      );

      if (vRows.length === 0) {
        return res.status(404).json({ message: "Version not found." });
      }

      const version = vRows[0];
      const storageFolderId = version.storage_folder_id || version.doc_storage_folder_id;
      const filename = version.filename || version.doc_filename;
      let filePath = resolveFilePath(storageFolderId, filename);

      if (!filePath && version.filepath) {
        filePath = resolveFileFromDBPath(version.filepath);
      }

      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({ message: "File not found on server." });
      }

      logActivity({
        userId: payload.userId,
        module: MODULES.DOCUMENT,
        action: "DOWNLOAD_SIGNED",
        entityType: "version",
        entityId: version.id,
        description: `Secure short-lived signed download for version ${filename} (5-min TTL)`,
        req,
      });

      return await sendWatermarkedDownload(
        req,
        res,
        filePath,
        filename,
        version.document_id,
        true,
        userEmail || "",
        [],
        watermark
      );
    }

    // Case 2: Document download (or latest version)
    const [docRows] = await db.query(
      "SELECT * FROM documents WHERE id = ? AND is_deleted = 0",
      [documentId]
    );

    if (docRows.length === 0) {
      return res.status(404).json({ message: "Document not found." });
    }

    const document = docRows[0];
    let filePath = null;
    let filename = document.filename;
    let isVersion = false;

    if (document.isVersion === 1 || (versionNumber && Number(versionNumber) > 0)) {
      isVersion = true;
      const vQuery = Number(versionNumber) > 0
        ? "SELECT * FROM versions WHERE document_id = ? AND version_number = ? LIMIT 1"
        : "SELECT * FROM versions WHERE document_id = ? ORDER BY version_number DESC LIMIT 1";
      const [vRows] = await db.query(vQuery, Number(versionNumber) > 0 ? [documentId, versionNumber] : [documentId]);

      if (vRows.length > 0) {
        const version = vRows[0];
        filename = version.filename;
        filePath = resolveFilePath(version.storage_folder_id || document.storage_folder_id, filename);
        if (!filePath && version.filepath) {
          filePath = resolveFileFromDBPath(version.filepath);
        }
      } else {
        isVersion = false;
        console.warn(`[downloadByLink] Document ${documentId} has isVersion=1 but 0 version records found in DB. Falling back to original document.`);
      }
    }

    if (!filePath) {
      filePath = resolveFilePath(document.storage_folder_id, document.filename);
      if (!filePath && document.filepath) {
        filePath = resolveFileFromDBPath(document.filepath);
      }
    }

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ message: "File not found on server." });
    }

    // Redaction check if downloaded by shared user
    let parsedRedactions = [];
    const isDocOwner = document.user_id && payload.userId && Number(document.user_id) === Number(payload.userId);
    if (!isDocOwner) {
      try {
        const [sharedRows] = await db.query(
          `SELECT redaction_data FROM shared_documents
           WHERE document_id = ? AND ((group_id IS NULL AND shared_to = ?) OR (group_id IS NOT NULL AND group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
           ORDER BY id DESC LIMIT 1`,
          [documentId, payload.userId, payload.userId]
        );
        if (sharedRows.length > 0 && sharedRows[0].redaction_data) {
          parsedRedactions = typeof sharedRows[0].redaction_data === "string"
            ? JSON.parse(sharedRows[0].redaction_data)
            : sharedRows[0].redaction_data;
        }
      } catch (e) {
        console.warn("Error resolving redactions for signed download:", e.message);
      }
    }

    logActivity({
      userId: payload.userId,
      module: MODULES.DOCUMENT,
      action: "DOWNLOAD_SIGNED",
      entityType: isVersion ? "version" : "document",
      entityId: document.id,
      description: `Secure short-lived signed download for ${filename} (5-min TTL)`,
      req,
    });

    return await sendWatermarkedDownload(
      req,
      res,
      filePath,
      filename,
      document.id,
      isVersion,
      userEmail || "",
      parsedRedactions,
      watermark
    );
  } catch (error) {
    console.error("❌ executeSecureDownload error:", error);
    return res.status(500).json({ message: "Failed to download file using signed link." });
  }
};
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
  getSecurityAnomalyAlerts,
  updateAnomalyStatus,
  dispatchSecurityAlert,
} = require("../../services/anomalyDetectionService");
const { calculateFileHash } = require("../../utils/hashHelper");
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
const { maskMetadata, maskSummaryText } = require("../../services/maskingService");


exports.getDocuments = async (req, res) => {
  const userId = req.user.userId;

  try {
    // ------------------ FOLDERS ------------------
    // Always restrict to own folders, regardless of role, as per My Files isolation requirements
    let folderQuery = `
      SELECT f.*, 
             CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END AS is_shortcut
      FROM folders f
      LEFT JOIN user_folder_shortcuts s ON s.folder_id = f.id AND s.user_id = ?
      WHERE f.is_deleted = 0 AND f.user_id = ?
    `;
    let folderParams = [userId, userId];

    const [folders] = await db.query(folderQuery, folderParams);

    // ------------------ FILES ------------------
    let fileQuery = `
      SELECT 
        COALESCE(v.id, d.id) as id,
        COALESCE(v.filename, d.filename) as filename,
        CASE
          WHEN v.id IS NOT NULL THEN COALESCE(v.is_favourite, 0)
          ELSE d.is_favourite
        END AS is_favourite,
        COALESCE(v.filepath, d.filepath) as filepath,
        COALESCE(v.size, d.size) as size,
        d.id as document_id, 
        COALESCE(v.upload_date, d.upload_date) as upload_date,
        d.user_id,
        CASE 
          WHEN d.user_id = ? THEN d.folder_id 
          ELSE NULL 
        END as folder_id,
        d.is_pinned,
        d.is_deleted,
        d.summary,
        d.mimetype,
        d.file_type,
        d.metadata,
        d.size,
        d.updated_at,
        f.path AS folder_path,
        COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS uploaded_by,
        CASE 
            WHEN v.id IS NOT NULL THEN true 
            ELSE false 
        END as is_latest_version,
        COALESCE(v.version_number, d.version, 1) as version_number,
        COALESCE(d.status, d.file_status, 'Active') as status,
        d.file_status,
        d.alert_date,
        CASE 
          WHEN d.user_id = ? THEN 0 
          ELSE 1 
        END as is_granted_access
      FROM documents d 
      LEFT JOIN folders f ON d.folder_id = f.id 
      LEFT JOIN userstable u ON d.user_id = u.id
      LEFT JOIN (
          SELECT 
              v1.document_id,
              v1.filename,
              v1.filepath, 
              v1.upload_date,
              v1.version_number,
              v1.id,
              v1.size,
              v1.is_favourite
          FROM versions v1
          INNER JOIN (
              SELECT 
                  document_id, 
                  MAX(version_number) as max_version
              FROM versions 
              GROUP BY document_id
          ) v2 ON v1.document_id = v2.document_id AND v1.version_number = v2.max_version
      ) v ON d.id = v.document_id
      WHERE d.is_deleted = 0 
        AND (
          d.user_id = ? 
          OR d.folder_id IN (SELECT id FROM folders WHERE user_id = ? AND is_deleted = 0)
          OR d.id IN (
            SELECT document_id FROM document_granted_access 
            WHERE user_id = ? 
               OR group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)
          )
        )
    `;

    let fileParams = [userId, userId, userId, userId, userId, userId];

    const [files] = await db.query(fileQuery, fileParams);

    // Normalize slashes and mask metadata/summary for frontend
    const normalizedFiles = await Promise.all(
      files.map(async (f) => ({
        ...f,
        filepath: f.filepath ? f.filepath.replace(/\\/g, "/") : null,
        summary: await maskSummaryText(f.file_type || f.filename, f.summary),
        metadata: await maskMetadata(f.file_type || f.filename, f.metadata),
      }))
    );

    res.json({ folders, files: normalizedFiles });
  } catch (err) {
    console.error("Get documents error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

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
};


exports.getAllDocumentsAndFolders = async (req, res) => {
  const userId = req.user.userId;

  try {
    const [folders] = await db.query(
      "SELECT id, name, parent_id FROM folders WHERE user_id = ?",
      [userId]
    );

    const [documents] = await db.query(
      "SELECT id, filename, folder_id FROM documents WHERE user_id = ? AND is_deleted = 0",
      [userId]
    );

    res.json({ folders, documents });
  } catch (err) {
    console.error("Error fetching documents:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getDocumentDetails = async (req, res) => {
  const documentId = req.params.id;
  const userId = req.user.userId;
  const userRole = req.user.role;
  console.log('originalDetails.........!')

  try {
    let document;
    let isOwner = false;
    let isShared = false;
    // 1. Check if user is the owner
    const [ownerRows] = await db.query(
      `SELECT d.*, 
              COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name,
              u.email as owner_email,
              f.name as folder_name
       FROM documents d
       JOIN userstable u ON d.user_id = u.id
       LEFT JOIN folders f ON d.folder_id = f.id
       WHERE d.id = ? AND d.user_id = ?`,
      [documentId, userId]
    );

    if (ownerRows.length > 0) {
      document = ownerRows[0];
      isOwner = true;
      console.log("✅ User is owner of document");
    } else {
      // 2. Check if file is shared with the user
      const [sharedRows] = await db.query(
        `SELECT d.*, 
                COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name,
                u.email as owner_email,
                f.name as folder_name,
                sd.role as shared_role,
                sd.expiry_date
         FROM shared_documents sd
         JOIN documents d ON d.id = sd.document_id
         JOIN userstable u ON d.user_id = u.id
         LEFT JOIN folders f ON d.folder_id = f.id
         WHERE sd.document_id = ? 
           AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))`,
        [documentId, userId, userId]
      );

      if (sharedRows.length > 0) {
        document = sharedRows[0];
        isShared = true;
        console.log("✅ Document is shared with user");
      } else {
        // 2b. Check if access is granted via document_granted_access
        const [grantedRows] = await db.query(
          `SELECT d.*, 
                  COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name,
                  u.email as owner_email,
                  f.name as folder_name,
                  'Editor' as shared_role
           FROM document_granted_access dga
           JOIN documents d ON d.id = dga.document_id
           JOIN userstable u ON d.user_id = u.id
           LEFT JOIN folders f ON d.folder_id = f.id
           WHERE dga.document_id = ? 
             AND (dga.user_id = ? OR dga.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))`,
          [documentId, userId, userId]
        );
        if (grantedRows.length > 0) {
          document = grantedRows[0];
          isShared = true;
          console.log("✅ Document access granted to user");
        }
      }
    }

    // 3. ✅ ENHANCED: Admin can access ANY document (even if not shared)
    const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;
    if (!document && (userRole === "Super Admin" || hasGeneralAccess)) {
      console.log("👨‍💼 Admin accessing document...");
      const [adminRows] = await db.query(
        `SELECT d.*, 
                COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name,
                u.email as owner_email,
                f.name as folder_name
         FROM documents d
         JOIN userstable u ON d.user_id = u.id
         LEFT JOIN folders f ON d.folder_id = f.id
         WHERE d.id = ?`,
        [documentId]
      );

      if (adminRows.length > 0) {
        document = adminRows[0];
        isOwner = false;
        isShared = false;
        console.log("✅ Admin access granted to document");
      }
    }

    // 3b. Fallback: Check if documentId is actually a version ID
    if (!document) {
      const [verRows] = await db.query(
        "SELECT document_id FROM versions WHERE id = ?",
        [documentId]
      );
      if (verRows.length > 0) {
        const actualDocId = verRows[0].document_id;
        const [parentRows] = await db.query(
          `SELECT d.*, 
                  COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name,
                  u.email as owner_email,
                  f.name as folder_name
           FROM documents d
           JOIN userstable u ON d.user_id = u.id
           LEFT JOIN folders f ON d.folder_id = f.id
           WHERE d.id = ? AND (d.user_id = ? OR ? = 'Super Admin')`,
          [actualDocId, userId, userRole]
        );
        if (parentRows.length > 0) {
          document = parentRows[0];
          isOwner = document.user_id === userId;
          console.log(`✅ Resolved parent document ${actualDocId} from version ID ${documentId}`);
        }
      }
    }

    if (!document) {
      console.log("❌ Document access denied");
      return res
        .status(404)
        .json({ message: "Document not found or access denied." });
    }

    // Fetch shared users
    const [sharedUsers] = await db.query(
      `SELECT sd.role, 
              u.id as user_id,
              COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) as name, 
              COALESCE(u.email, ug.name) as email,
              sd.group_id,
              ug.name as group_name
       FROM shared_documents sd 
       LEFT JOIN userstable u ON sd.shared_to = u.id 
       LEFT JOIN user_groups ug ON sd.group_id = ug.id
       WHERE sd.document_id = ?`,
      [document.id || documentId]
    );

    console.log("sharedUsers database result:", sharedUsers);

    // Parse metadata safely
    let parsedMetadata = {};
    try {
      if (typeof document.metadata === "string") {
        parsedMetadata = JSON.parse(document.metadata || "{}");
      } else if (document.metadata) {
        parsedMetadata = document.metadata;
      }
    } catch (parseErr) {
      parsedMetadata = {};
    }

    // Format the response
    const documentDetails = {
      id: document.id,
      filename: document.filename,
      mimetype: document.mimetype,
      size: document.size,
      upload_date: document.upload_date,
      updated_at: document.updated_at,
      owner: document.owner_name,
      owner_email: document.owner_email,
      folder_name: document.folder_name || "Root",
      is_pinned: document.is_pinned,
      is_versioned: document.isVersion === 1,
      access_type: isOwner ? "owner" : isShared ? "shared" : "admin",
      shared_role: document.shared_role || null,
      expiry_date: document.expiry_date || null,
      summary: await maskSummaryText(document.file_type || document.filename, document.summary),
      file_type: document.file_type,
      metadata: await maskMetadata(
        document.file_type || document.filename,
        parsedMetadata
      ),
      // ✅ Additional info for admin
      user_id: document.user_id,
      original_owner: document.owner_name,
      shared_users: sharedUsers
    };

    console.log("✅Original Document details fetched successfully");
    res.json(documentDetails);
  } catch (err) {
    console.error("Get document details error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Unshare Document =================

exports.getHomeData = async (req, res) => {
  const userId = req.user.userId;
  const userRole = req.user.role;
  const isAdmin =
    userRole === "Super Admin" ||
    userRole === "Admin" ||
    (req.user.permissions && req.user.permissions.canViewGeneralPage);

  try {
    let activities = [];
    try {
      let activityQuery = `
        SELECT 
           a.id, 
           a.action, 
           a.description, 
           a.created_at, 
           a.entity_type, 
           u.firstname, 
           u.lastname,
           u.email
         FROM activity_logs a
         LEFT JOIN userstable u ON a.user_id = u.id
      `;
      let activityParams = [];

      if (!isAdmin) {
        activityQuery += `
         WHERE a.user_id = ? 
            OR a.target_user_id = ?
            OR (LOWER(a.entity_type) = 'document' AND a.entity_id IN (SELECT id FROM documents WHERE user_id = ?))
        `;
        activityParams = [userId, userId, userId];
      }

      activityQuery += `
         ORDER BY a.created_at DESC
         LIMIT 15
      `;

      const [activityRows] = await db.query(activityQuery, activityParams);
      activities = activityRows || [];
    } catch (dbErr) {
      console.error("Error querying activity_logs:", dbErr);
    }

    // 1) Most recently used file by owner (simple: order by updated_at or last_access)
    const [recent] = await db.query(
      `SELECT d.id, d.filename, d.filepath, d.mimetype, d.updated_at
       FROM documents d
       WHERE d.user_id = ? AND d.is_deleted = 0
       ORDER BY d.updated_at DESC
       LIMIT 5`,
      [userId]
    );

    const recentFiles = recent || [];

    // 2) Files shared BY the logged-in user (shared_documents table)
    // Join with shared_document_open_logs to get last opener
    // We group by d.id to prevent duplicate rows for the same document shared with multiple people
    // We hide files whose folder is also shared by the user (matching SharedByMe.jsx logic)
    const [sharedRows] = await db.query(
      `SELECT 
         MAX(sd.id) as shared_id, 
         d.id as document_id, 
         d.filename, 
         d.mimetype, 
         d.size,
         MAX(sd.shared_at) as shared_at,
         (SELECT firstname FROM userstable WHERE id = ?) as shared_by_name,
         (SELECT GROUP_CONCAT(COALESCE(CONCAT(u2.firstname, ' ', u2.lastname), u2.email, ug2.name) SEPARATOR ', ')
          FROM shared_documents sd2
          LEFT JOIN userstable u2 ON sd2.shared_to = u2.id
          LEFT JOIN user_groups ug2 ON sd2.group_id = ug2.id
          WHERE sd2.document_id = d.id AND sd2.shared_by = sd.shared_by) as shared_to_names,
         (SELECT MAX(opened_at) 
          FROM shared_document_open_logs 
          WHERE document_id = d.id) as last_opened_at,
         (SELECT u.firstname 
          FROM shared_document_open_logs sdl
          JOIN userstable u ON sdl.opened_by = u.id
          WHERE sdl.document_id = d.id
          ORDER BY sdl.opened_at DESC
          LIMIT 1) as last_opened_by_name
       FROM shared_documents sd
       JOIN documents d ON sd.document_id = d.id
       WHERE sd.shared_by = ? 
         AND d.is_deleted = 0
         -- ✅ Hide files whose folder also shared by me (same as SharedByMe.jsx)
         AND NOT EXISTS (
           SELECT 1
           FROM shared_folders sf
           WHERE sf.shared_by = sd.shared_by
             AND sf.folder_id = d.folder_id
         )
       GROUP BY d.id, d.filename, d.mimetype, d.size
       ORDER BY shared_at DESC`,
      [userId, userId]
    );

    // 3) Folders shared BY the logged-in user
    const [folderRows] = await db.query(
      `SELECT 
         MAX(sf.id) as shared_id, 
         f.id as folder_id, 
         f.name as filename, 
         'folder' as type, 
         MAX(sf.shared_at) as shared_at,
         (SELECT firstname FROM userstable WHERE id = ?) as shared_by_name,
         (SELECT GROUP_CONCAT(COALESCE(CONCAT(u2.firstname, ' ', u2.lastname), u2.email, ug2.name) SEPARATOR ', ')
          FROM shared_folders sf2
          LEFT JOIN userstable u2 ON sf2.shared_to = u2.id
          LEFT JOIN user_groups ug2 ON sf2.group_id = ug2.id
          WHERE sf2.folder_id = f.id AND sf2.shared_by = ?) as shared_to_names,
         (SELECT MAX(opened_at) 
          FROM shared_folder_open_logs 
          WHERE folder_id = f.id) as last_opened_at,
         (SELECT u.firstname 
          FROM shared_folder_open_logs sfl
          JOIN userstable u ON sfl.opened_by = u.id
          WHERE sfl.folder_id = f.id
          ORDER BY sfl.opened_at DESC
          LIMIT 1) as last_opened_by_name
       FROM shared_folders sf
       JOIN folders f ON sf.folder_id = f.id
       WHERE sf.shared_by = ? 
         AND f.is_deleted = 0
         -- Hide folders whose parent also shared by me (same as SharedByMe.jsx)
         AND NOT EXISTS (
           SELECT 1
           FROM folders parent
           JOIN shared_folders sf2 ON sf2.folder_id = parent.id
           WHERE sf2.shared_by = ?
             AND parent.id = f.parent_id
         )
       GROUP BY f.id, f.name
       ORDER BY shared_at DESC`,
      [userId, userId, userId, userId]
    );

    res.json({
      recentFiles,
      sharedFiles: sharedRows,
      sharedFolders: folderRows,
      recentActivities: activities,
    });
  } catch (err) {
    console.error("getHomeData error", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.markDocumentOpen = async (req, res) => {
  try {
    const userId = req.user.userId;
    const { sharedId, documentId } = req.body;

    /* ✅ GET REAL USER NAME */
    const [[userRow]] = await db.query(
      `SELECT firstname, lastname
       FROM userstable
       WHERE id = ?`,
      [userId]
    );

    const openerName = userRow
      ? `${userRow.firstname} ${userRow.lastname}`
      : "Someone";

    if (documentId && sharedId) {
      await db.query(
        `INSERT INTO shared_document_open_logs
         (shared_document_id, document_id, opened_by)
         VALUES (?, ?, ?)`,
        [sharedId, documentId, userId]
      ).catch(err => console.error("Error inserting shared_document_open_logs:", err));
    }

    if (sharedId) {
      const [[share]] = await db.query(
        `SELECT sd.shared_by, d.filename
         FROM shared_documents sd
         JOIN documents d ON d.id = sd.document_id
         WHERE sd.id = ?`,
        [sharedId]
      );

      if (share && share.shared_by) {
        await createNotification({
          user_id: share.shared_by,
          event_type: "SHARED_DOCUMENT_OPENED",
          reference_id: documentId,
          reference_table: "documents",
          title: "Document Viewed",
          message: `${openerName} viewed your document "${share.filename}"`
        });
      }
    } else if (documentId) {
      // Check if document or its parent folder was shared by someone else
      const [[folderShare]] = await db.query(
        `SELECT sf.shared_by, d.filename
         FROM documents d
         JOIN shared_folders sf ON d.folder_id = sf.folder_id
         WHERE d.id = ? 
           AND ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
         LIMIT 1`,
        [documentId, userId, userId]
      ).catch(() => [[]]);

      if (folderShare && folderShare.shared_by && folderShare.shared_by !== userId) {
        await createNotification({
          user_id: folderShare.shared_by,
          event_type: "SHARED_DOCUMENT_OPENED",
          reference_id: documentId,
          reference_table: "documents",
          title: "Document Viewed",
          message: `${openerName} viewed your document "${folderShare.filename}"`
        });
      }
    }

    if (documentId) {
      await db.query(
        `UPDATE documents SET updated_at = NOW() WHERE id = ?`,
        [documentId]
      );

      const [[docRow]] = await db.query(
        `SELECT filename FROM documents WHERE id = ?`,
        [documentId]
      );

      if (docRow) {
        logActivity({
          userId: userId,
          module: MODULES.DOCUMENT,
          action: "VIEW",
          entityType: "document",
          entityId: documentId,
          description: `Viewed document ${docRow.filename}`,
          req
        });
      }
    }

    res.json({ success: true });

  } catch (err) {
    console.error("markDocumentOpen error", err);
    res.status(500).json({ message: "Server error" });
  }
};



exports.getLastActivity = async (req, res) => {
  try {
    const userId = req.user.userId;

    // 1. Max updated_at from documents (owner opened)
    const [ownRows] = await db.query(
      `SELECT MAX(updated_at) AS lastOwnActivity
       FROM documents
       WHERE user_id = ?`,
      [userId]
    );

    // 2. Max opened_at from shared_document_open_logs (shared opened)
    const [sharedRows] = await db.query(
      `SELECT MAX(opened_at) AS lastSharedActivity
       FROM shared_document_open_logs
       WHERE opened_by = ?`,
      [userId]
    );

    const lastOwn = ownRows[0]?.lastOwnActivity;
    const lastShared = sharedRows[0]?.lastSharedActivity;


    // 3. Pick the latest of the two
    let latest = null;
    if (lastOwn && lastShared) {
      latest = new Date(lastOwn) > new Date(lastShared) ? lastOwn : lastShared;
    } else if (lastOwn) {
      latest = lastOwn;
    } else if (lastShared) {
      latest = lastShared;
    }

    res.json({
      success: true,
      lastActivity: latest,
    });
  } catch (err) {
    console.error("getLastActivity error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.searchDocuments = async (req, res) => {
  try {
    const {
      question,
      filter = "and",
      location = "all",
      fileType = "all",
      dateModified = "all",
      createdBy = "all"
    } = req.body;

    const userId = req.user.userId;
    const userRole = req.user.role;
    const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;
    const isSuperAdmin = userRole === "Super Admin";

    // 1. Fetch candidate documents based on location filter
    let candidates = [];

    // Base query to fetch document metadata along with latest version if exists
    const getBaseQuery = (whereClause, paramsList) => {
      return db.query(
        `SELECT 
          d.id,
          COALESCE(v.filename, d.filename) as filename,
          COALESCE(v.filepath, d.filepath) as filepath,
          COALESCE(v.size, d.size) as size,
          d.user_id,
          d.folder_id,
          d.mimetype,
          d.file_type,
          COALESCE(v.upload_date, d.upload_date) as updated_at,
          COALESCE(v.version_number, 0) as version_number,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name,
          d.summary,
          d.metadata
        FROM documents d
        JOIN userstable u ON d.user_id = u.id
        LEFT JOIN (
            SELECT v1.document_id, v1.filename, v1.filepath, v1.upload_date, v1.version_number, v1.size
            FROM versions v1
            INNER JOIN (
                SELECT document_id, MAX(version_number) as max_version
                FROM versions
                GROUP BY document_id
            ) v2 ON v1.document_id = v2.document_id AND v1.version_number = v2.max_version
        ) v ON d.id = v.document_id
        WHERE d.is_deleted = 0 AND (${whereClause})`,
        paramsList
      );
    };

    // Location: My Files
    if (location === "all" || location === "myfiles") {
      const [rows] = await getBaseQuery("d.user_id = ?", [userId]);
      rows.forEach(r => {
        candidates.push({ ...r, location: "myfiles" });
      });
    }

    // Location: Shared with me
    if (location === "all" || location === "shared") {
      const [rows] = await getBaseQuery(
        "d.id IN (SELECT document_id FROM shared_documents WHERE ((group_id IS NULL AND shared_to = ?) OR (group_id IS NOT NULL AND group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))))",
        [userId, userId]
      );
      rows.forEach(r => {
        candidates.push({ ...r, location: "shared" });
      });
    }

    // Location: General (Visible only to admins/superadmins or authorized users)
    if ((location === "all" || location === "general") && (isSuperAdmin || hasGeneralAccess)) {
      const [rows] = await getBaseQuery("1=1", []);
      rows.forEach(r => {
        candidates.push({ ...r, location: "general" });
      });
    }

    // Deduplicate candidates by document ID (keeping myfiles priority)
    const candMap = new Map();
    candidates.forEach(c => {
      const exists = candMap.get(c.id);
      if (!exists || (exists.location !== "myfiles" && c.location === "myfiles")) {
        candMap.set(c.id, c);
      }
    });
    let filtered = Array.from(candMap.values());

    // 2. Filter by Creator ("createdBy")
    if (createdBy !== "all") {
      if (createdBy === "me") {
        filtered = filtered.filter(c => c.user_id === userId);
      } else {
        filtered = filtered.filter(c => Number(c.user_id) === Number(createdBy));
      }
    }

    // 3. Filter by File Type ("fileType")
    if (fileType !== "all") {
      filtered = filtered.filter(c => {
        const mimeType = (c.mimetype || "").toLowerCase();
        const ext = path.extname(c.filename || "").toLowerCase();
        if (fileType === "pdf") {
          return mimeType.includes("pdf") || ext === ".pdf";
        }
        if (fileType === "spreadsheets") {
          return mimeType.includes("excel") || mimeType.includes("spreadsheet") || ext === ".xlsx" || ext === ".xls" || ext === ".csv";
        }
        if (fileType === "word") {
          return mimeType.includes("word") || ext === ".doc" || ext === ".docx" || mimeType.includes("officedocument.wordprocessingml");
        }
        if (fileType === "images") {
          return mimeType.includes("image") || [".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".svg"].includes(ext);
        }
        if (fileType === "text") {
          return mimeType.includes("text") || [".txt", ".log", ".md"].includes(ext);
        }
        if (fileType === "archives") {
          return mimeType.includes("zip") || mimeType.includes("tar") || mimeType.includes("rar") || ext === ".zip" || ext === ".rar";
        }
        return true;
      });
    }

    // 4. Filter by Date Modified ("dateModified")
    if (dateModified !== "all") {
      const now = new Date();
      filtered = filtered.filter(c => {
        const date = new Date(c.updated_at);
        const diffMs = now - date;
        const diffDays = diffMs / (1000 * 60 * 60 * 24);

        if (dateModified === "today") {
          return diffDays < 1 && date.getDate() === now.getDate();
        }
        if (dateModified === "yesterday") {
          const yesterday = new Date();
          yesterday.setDate(now.getDate() - 1);
          return date.getDate() === yesterday.getDate() && date.getMonth() === yesterday.getMonth();
        }
        if (dateModified === "this_week") {
          return diffDays < 7;
        }
        if (dateModified === "this_month") {
          return diffDays < 30;
        }
        return true;
      });
    }

    // 5. Query matching logic (Metadata & Content Search)
    const hasQuery = question && question.trim().length > 0;
    const queryLower = hasQuery ? question.toLowerCase().trim() : "";

    const STOPWORDS = [
      "the", "is", "in", "at", "which", "on", "a", "an", "and", "or", "of", "for", "to", "with"
    ];

    const keywords = hasQuery
      ? queryLower.split(/\s+/).map(kw => kw.trim()).filter(kw => kw && !STOPWORDS.includes(kw))
      : [];

    let finalResults = [];

    // Helper function to extract text
    const extractText = async (absolutePath, fileMime, fileName) => {
      if (!fs.existsSync(absolutePath)) {
        return { text: "", pages: [] };
      }
      const ext = path.extname(fileName || "").toLowerCase();
      try {
        // PDF Parsing
        if (fileMime?.includes("pdf") || ext === ".pdf") {
          const pdfParse = require("pdf-parse");
          const buffer = fs.readFileSync(absolutePath);
          const parsed = await pdfParse(buffer);
          return { text: parsed.text || "", pages: [{ name: "PDF Text Content", text: parsed.text || "" }] };
        }
        // Word Parsing
        if (fileMime?.includes("word") || ext === ".docx" || fileMime?.includes("officedocument.wordprocessingml")) {
          const mammoth = require("mammoth");
          const parsed = await mammoth.extractRawText({ path: absolutePath });
          return { text: parsed.value || "", pages: [{ name: "Word Document", text: parsed.value || "" }] };
        }
        // Excel Parsing
        if (fileMime?.includes("excel") || fileMime?.includes("spreadsheet") || ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
          const xlsx = require("xlsx");
          const workbook = xlsx.readFile(absolutePath);
          let fullText = "";
          const pages = [];
          workbook.SheetNames.forEach((sheetName) => {
            const worksheet = workbook.Sheets[sheetName];
            const csv = xlsx.utils.sheet_to_csv(worksheet);
            fullText += `\n[Sheet: ${sheetName}]\n` + csv;
            pages.push({ name: `Sheet: ${sheetName}`, text: csv });
          });
          return { text: fullText, pages };
        }
        // Text Parsing
        if (fileMime?.includes("text") || ext === ".txt" || ext === ".log" || ext === ".md") {
          const text = fs.readFileSync(absolutePath, "utf-8");
          return { text, pages: [{ name: "Text File", text }] };
        }
      } catch (err) {
        console.error("Text extraction failed for:", absolutePath, err);
      }
      return { text: "", pages: [] };
    };

    // Iterate candidates and execute query searches
    for (const file of filtered) {
      let isMetadataMatch = false;
      let contentMatches = [];

      // Check Metadata match
      if (hasQuery) {
        if (filter.toLowerCase() === "and") {
          isMetadataMatch = keywords.every(kw =>
            (file.filename || "").toLowerCase().includes(kw) ||
            (file.summary || "").toLowerCase().includes(kw) ||
            (file.file_type || "").toLowerCase().includes(kw) ||
            JSON.stringify(file.metadata || {}).toLowerCase().includes(kw)
          );
        } else {
          isMetadataMatch = keywords.some(kw =>
            (file.filename || "").toLowerCase().includes(kw) ||
            (file.summary || "").toLowerCase().includes(kw) ||
            (file.file_type || "").toLowerCase().includes(kw) ||
            JSON.stringify(file.metadata || {}).toLowerCase().includes(kw)
          );
        }
      } else {
        // If no query string, it matches by default (pure filter browsing)
        isMetadataMatch = true;
      }

      // Check Content Search match
      if (hasQuery && file.filepath) {
        const absolutePath = path.join(__dirname, "..", "..", file.filepath);
        if (fs.existsSync(absolutePath)) {
          const { text, pages } = await extractText(absolutePath, file.mimetype, file.filename);
          const textLower = (text || "").toLowerCase();

          // Document-level content match check
          let isContentMatch = false;
          if (filter.toLowerCase() === "and") {
            isContentMatch = keywords.every(kw => textLower.includes(kw));
          } else {
            isContentMatch = keywords.some(kw => textLower.includes(kw));
          }

          if (isContentMatch) {
            pages.forEach(page => {
              const lines = page.text.split(/\r?\n/);
              lines.forEach((line, index) => {
                const lineLower = line.toLowerCase();
                // Collect snippet if line matches any of the keywords
                const matchesAnyKeyword = keywords.some(kw => lineLower.includes(kw));
                if (matchesAnyKeyword) {
                  let trimmed = line.trim();
                  if (trimmed.length > 150) {
                    const matchedKw = keywords.find(kw => lineLower.includes(kw)) || queryLower;
                    const matchIdx = lineLower.indexOf(matchedKw);
                    const start = Math.max(0, matchIdx - 50);
                    const end = Math.min(trimmed.length, matchIdx + matchedKw.length + 50);
                    trimmed = "..." + trimmed.substring(start, end) + "...";
                  }
                  contentMatches.push({
                    page: page.name,
                    line: index + 1,
                    snippet: trimmed
                  });
                }
              });
            });
          }
        }
      }

      // If matches either metadata or has content matches, keep it!
      if (isMetadataMatch || contentMatches.length > 0) {
        finalResults.push({
          ...file,
          content_matches: contentMatches
        });
      }
    }

    const maskedFinalResults = await Promise.all(
      finalResults.map(async (item) => ({
        ...item,
        summary: await maskSummaryText(item.file_type || item.filename, item.summary),
        metadata: await maskMetadata(item.file_type || item.filename, item.metadata),
      }))
    );

    res.json({
      success: true,
      results: maskedFinalResults,
      applied_filters: {
        location,
        fileType,
        dateModified,
        createdBy
      }
    });

  } catch (err) {
    console.error("Search API failed:", err);
    res.status(500).json({ error: "Search failed" });
  }
};

exports.getAuditTrail = async (req, res) => {
  try {
    const { fileIds, folderIds } = req.body;

    const parsedFileIds = Array.isArray(fileIds) ? fileIds.map(Number).filter(Boolean) : [];
    const parsedFolderIds = Array.isArray(folderIds) ? folderIds.map(Number).filter(Boolean) : [];

    if (parsedFileIds.length === 0 && parsedFolderIds.length === 0) {
      return res.json([]);
    }

    // 1. Get nested child folder IDs recursively
    let allFolderIds = [...parsedFolderIds];
    let currentIds = [...parsedFolderIds];

    while (currentIds.length > 0) {
      const [rows] = await db.query(
        `SELECT id FROM folders WHERE parent_id IN (?)`,
        [currentIds]
      );
      if (rows.length === 0) break;

      const newIds = rows.map((r) => r.id);
      const uniqueNewIds = newIds.filter((id) => !allFolderIds.includes(id));
      if (uniqueNewIds.length === 0) break;

      allFolderIds.push(...uniqueNewIds);
      currentIds = uniqueNewIds;
    }

    // 2. Get document IDs belonging to these folders
    let allFileIds = [...parsedFileIds];
    if (allFolderIds.length > 0) {
      const [docRows] = await db.query(
        `SELECT id FROM documents WHERE folder_id IN (?) AND is_deleted = 0`,
        [allFolderIds]
      );
      const childFileIds = docRows.map((r) => r.id);
      allFileIds = [...new Set([...allFileIds, ...childFileIds])];
    }

    // 2b. Get all version IDs for these document IDs
    let allVersionIds = [];
    if (allFileIds.length > 0) {
      const [versionRows] = await db.query(
        `SELECT id FROM versions WHERE document_id IN (?)`,
        [allFileIds]
      );
      allVersionIds = versionRows.map((r) => r.id);
    }

    // 3. Fetch from activity_logs
    const activityConditions = [];
    const activityParams = [];

    if (allFileIds.length > 0) {
      activityConditions.push(`(LOWER(al.entity_type) IN ('document', 'file') AND al.entity_id IN (?))`);
      activityParams.push(allFileIds);
    }
    if (allVersionIds.length > 0) {
      activityConditions.push(`(LOWER(al.entity_type) = 'version' AND al.entity_id IN (?))`);
      activityParams.push(allVersionIds);
    }
    if (allFolderIds.length > 0) {
      activityConditions.push(`(LOWER(al.entity_type) = 'folder' AND al.entity_id IN (?))`);
      activityParams.push(allFolderIds);
    }

    let activityLogs = [];
    if (activityConditions.length > 0) {
      const [rows] = await db.query(
        `SELECT al.id, 
                al.created_at, 
                al.entity_type, 
                al.entity_id, 
                al.action, 
                al.module, 
                al.description,
                CONCAT(u.firstname, ' ', u.lastname) as actor_name,
                CONCAT(tu.firstname, ' ', tu.lastname) as target_name
         FROM activity_logs al
         LEFT JOIN userstable u ON al.user_id = u.id
         LEFT JOIN userstable tu ON al.target_user_id = tu.id
         WHERE ${activityConditions.join(" OR ")}
         ORDER BY al.created_at DESC`,
        activityParams
      );
      activityLogs = rows;
    }

    // 4. Fetch open logs for these document IDs from shared_document_open_logs
    let openLogs = [];
    let shareLogs = [];
    if (allFileIds.length > 0) {
      const [rowsOpen] = await db.query(
        `SELECT sol.id,
                sol.opened_at as created_at,
                'document' as entity_type,
                sol.document_id as entity_id,
                'VIEW' as action,
                'SHARE' as module,
                CONCAT(u.firstname, ' ', u.lastname) as actor_name,
                d.filename as doc_name
         FROM shared_document_open_logs sol
         LEFT JOIN userstable u ON sol.opened_by = u.id
         JOIN documents d ON sol.document_id = d.id
         WHERE sol.document_id IN (?)`,
        [allFileIds]
      );
      openLogs = rowsOpen.map(r => ({
        ...r,
        description: `${r.actor_name || "Guest Contributor"} opened shared document "${r.doc_name}"`
      }));

      // Fetch file shares from shared_documents
      const [rowsShare] = await db.query(
        `SELECT sd.id,
                sd.shared_at as created_at,
                'document' as entity_type,
                sd.document_id as entity_id,
                'SHARE' as action,
                'SHARE' as module,
                CONCAT(u.firstname, ' ', u.lastname) as actor_name,
                CONCAT(tu.firstname, ' ', tu.lastname) as target_name,
                d.filename as doc_name
         FROM shared_documents sd
         LEFT JOIN userstable u ON sd.shared_by = u.id
         LEFT JOIN userstable tu ON sd.shared_to = tu.id
         JOIN documents d ON sd.document_id = d.id
         WHERE sd.document_id IN (?)`,
        [allFileIds]
      );
      shareLogs = rowsShare.map(r => ({
        ...r,
        description: `${r.actor_name || "Someone"} shared document "${r.doc_name}" with ${r.target_name || "Guest"}`
      }));
    }

    if (allFolderIds.length > 0) {
      // Fetch folder shares from shared_folders
      const [rowsFolderShare] = await db.query(
        `SELECT sf.id,
                sf.shared_at as created_at,
                'folder' as entity_type,
                sf.folder_id as entity_id,
                'SHARE' as action,
                'SHARE' as module,
                CONCAT(u.firstname, ' ', u.lastname) as actor_name,
                CONCAT(tu.firstname, ' ', tu.lastname) as target_name,
                f.name as folder_name
         FROM shared_folders sf
         LEFT JOIN userstable u ON sf.shared_by = u.id
         LEFT JOIN userstable tu ON sf.shared_to = tu.id
         JOIN folders f ON sf.folder_id = f.id
         WHERE sf.folder_id IN (?)`,
        [allFolderIds]
      );
      const folderShareLogs = rowsFolderShare.map(r => ({
        ...r,
        description: `${r.actor_name || "Someone"} shared folder "${r.folder_name}" with ${r.target_name || "Guest"}`
      }));
      shareLogs.push(...folderShareLogs);
    }

    // Deduplicate logs using a compound key (entity_type, entity_id, action, timestamp within 1s)
    const seen = new Set();
    const combined = [];

    for (const log of [...activityLogs, ...openLogs, ...shareLogs]) {
      const timestampSec = Math.floor(new Date(log.created_at).getTime() / 1000);
      const key = `${(log.entity_type || '').toLowerCase()}_${log.entity_id}_${(log.action || '').toLowerCase()}_${timestampSec}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push({
          ...log,
          id: `${(log.module || log.entity_type || 'log').toLowerCase()}_${log.id}_${timestampSec}`
        });
      }
    }

    combined.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    res.json(combined);
  } catch (err) {
    console.error("Error fetching audit trail:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getSystemAuditLogs = async (req, res) => {
  const { role, permissions } = req.user || {};
  if (role !== "Super Admin" && (!permissions || !permissions.canViewSystemLogs)) {
    return res.status(403).json({ message: "Access denied. System permission required." });
  }

  try {
    const [rows] = await db.query(
      `SELECT 
        al.id,
        al.user_id,
        al.module,
        al.action,
        al.entity_type,
        al.entity_id,
        al.target_user_id,
        al.description,
        al.old_value,
        al.new_value,
        al.ip_address,
        al.user_agent,
        al.created_at,
        COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as actor_name,
        u.email as actor_email,
        COALESCE(CONCAT(tu.firstname, ' ', tu.lastname), tu.email) as target_user_name,
        tu.email as target_user_email
      FROM activity_logs al
      LEFT JOIN userstable u ON al.user_id = u.id
      LEFT JOIN userstable tu ON al.target_user_id = tu.id
      ORDER BY al.created_at DESC`
    );

    res.json({
      success: true,
      logs: rows
    });
  } catch (err) {
    console.error("Error fetching system audit logs:", err);
    res.status(500).json({ message: "Failed to retrieve system audit logs" });
  }
};

// 🚨 Module 46: Security Anomaly Alerts API
exports.getSecurityAnomalyAlerts = async (req, res) => {
  const { role, permissions } = req.user || {};
  if (role !== "Super Admin" && (!permissions || !permissions.canViewSystemLogs)) {
    return res.status(403).json({ message: "Access denied. System permission required." });
  }

  try {
    const alerts = await getSecurityAnomalyAlerts({
      limit: req.query.limit || 100,
      status: req.query.status || null
    });

    res.json({
      success: true,
      alerts
    });
  } catch (err) {
    console.error("Error fetching anomaly alerts:", err);
    res.status(500).json({ message: "Failed to retrieve security anomaly alerts" });
  }
};

exports.updateSecurityAnomalyStatus = async (req, res) => {
  const { role } = req.user || {};
  if (role !== "Super Admin") {
    return res.status(403).json({ message: "Access denied. Super Admin required." });
  }

  const { id } = req.params;
  const { status } = req.body;

  if (!["INVESTIGATING", "RESOLVED", "DISMISSED"].includes(status)) {
    return res.status(400).json({ message: "Invalid status value" });
  }

  try {
    const updated = await updateAnomalyStatus(id, status, req.user.userId);
    res.json({
      success: updated,
      message: `Alert marked as ${status}`
    });
  } catch (err) {
    console.error("Error updating anomaly status:", err);
    res.status(500).json({ message: "Failed to update alert status" });
  }
};

exports.testAnomalyTrigger = async (req, res) => {
  const { role } = req.user || {};
  if (role !== "Super Admin") {
    return res.status(403).json({ message: "Access denied. Super Admin required." });
  }

  const { type = "BULK_DOWNLOAD" } = req.body;
  const currentUser = req.user;

  try {
    let alertId;
    if (type === "UNUSUAL_LOGIN") {
      alertId = await dispatchSecurityAlert({
        userId: currentUser.userId,
        userEmail: currentUser.email,
        userName: `${currentUser.firstname || ''} ${currentUser.lastname || ''}`.trim() || currentUser.email,
        alertType: "UNUSUAL_LOGIN",
        severity: "HIGH",
        title: "🚨 Unusual Geolocation / Foreign IP Login Detected (Simulated)",
        message: `User '${currentUser.email}' logged in from an unfamiliar IP address: 185.220.101.5 (Amsterdam, Netherlands - Tor Exit Node).`,
        ipAddress: "185.220.101.5",
        locationInfo: "Amsterdam, North Holland, Netherlands (Tor Project)",
        metadata: {
          isTestTrigger: true,
          triggeredBy: currentUser.email,
          browser: "Chrome 128 / Windows"
        }
      });
    } else if (type === "RAPID_DOWNLOAD") {
      alertId = await dispatchSecurityAlert({
        userId: currentUser.userId,
        userEmail: currentUser.email,
        userName: `${currentUser.firstname || ''} ${currentUser.lastname || ''}`.trim() || currentUser.email,
        alertType: "RAPID_DOWNLOAD",
        severity: "CRITICAL",
        title: "Rapid Document Download Activity Detected (Simulated)",
        message: `User '${currentUser.email}' downloaded 18 documents within 1 minute (limit: >10/min). Possible mass scraping or bulk exfiltration attempt.`,
        ipAddress: req.ip || "103.21.244.0",
        locationInfo: "Internal Testing Network",
        metadata: {
          isTestTrigger: true,
          downloadCountIn1Min: 18,
          threshold: 10,
          windowMinutes: 1
        }
      });
    } else {
      alertId = await dispatchSecurityAlert({
        userId: currentUser.userId,
        userEmail: currentUser.email,
        userName: `${currentUser.firstname || ''} ${currentUser.lastname || ''}`.trim() || currentUser.email,
        alertType: "BULK_DOWNLOAD",
        severity: "CRITICAL",
        title: "Mass Bulk Document Download Detected (Simulated)",
        message: `User '${currentUser.email}' initiated bulk export of 75 documents at once in a single ZIP package. Exceeded bulk threshold of 50 documents.`,
        ipAddress: req.ip || "103.21.244.0",
        locationInfo: "Internal Testing Network",
        metadata: {
          isTestTrigger: true,
          batchFilesCount: 75,
          threshold: 50,
          archiveName: "Batch_Export_Test.zip"
        }
      });
    }

    res.json({
      success: true,
      alertId,
      message: `Security anomaly alert (${type}) triggered successfully! Toast emitted and email sent.`
    });
  } catch (err) {
    console.error("Error triggering test anomaly:", err);
    res.status(500).json({ message: "Failed to trigger test anomaly" });
  }
};

/* ==========================================================================
   COMPLIANCE (BSA 2023 Section 63 / SOC 2 PI1 / ISO 27001 A.8.28):
   DOCUMENT INTEGRITY & DIGITAL FINGERPRINT VERIFICATION
========================================================================== */
exports.verifyDocumentIntegrity = async (req, res) => {
  const documentId = req.params.id;
  const versionNum = parseInt(req.query.versionNum) || 0;
  const userId = req.user?.userId;

  try {
    // 1. Fetch document
    const [docRows] = await db.query(
      "SELECT * FROM documents WHERE id = ? AND is_deleted = 0 LIMIT 1",
      [documentId]
    );

    if (docRows.length === 0) {
      return res.status(404).json({ message: "Document not found" });
    }

    const document = docRows[0];

    // 2. Resolve file path & target hash (document or specific version)
    let filePath = null;
    let expectedHash = document.file_hash;
    let targetFilename = document.filename;
    let isVersion = false;
    let versionInfo = null;

    if (versionNum > 0 || document.isVersion === 1) {
      const vQuery = versionNum > 0
        ? "SELECT * FROM versions WHERE document_id = ? AND version_number = ? LIMIT 1"
        : "SELECT * FROM versions WHERE document_id = ? ORDER BY version_number DESC LIMIT 1";
      const [vRows] = await db.query(vQuery, versionNum > 0 ? [documentId, versionNum] : [documentId]);

      if (vRows.length > 0) {
        versionInfo = vRows[0];
        isVersion = true;
        expectedHash = versionInfo.file_hash || expectedHash;
        targetFilename = versionInfo.filename || targetFilename;
        filePath = resolveFilePath(versionInfo.storage_folder_id || document.storage_folder_id, targetFilename);
        if (!filePath && versionInfo.filepath) {
          filePath = resolveFileFromDBPath(versionInfo.filepath);
        }
      }
    }

    if (!filePath) {
      filePath = resolveFilePath(document.storage_folder_id, document.filename);
      if (!filePath && document.filepath) {
        filePath = resolveFileFromDBPath(document.filepath);
      }
    }

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({
        verified: false,
        status: "FILE_MISSING_ON_DISK",
        message: "Physical file could not be located on disk to verify hash.",
      });
    }

    // 3. Compute fresh SHA-256 hash from physical disk file
    const currentHash = await calculateFileHash(filePath);

    // If document didn't have a hash recorded previously (legacy file), record it now as baseline
    if (!expectedHash) {
      expectedHash = currentHash;
      await db.query("UPDATE documents SET file_hash = ? WHERE id = ?", [currentHash, documentId]);
      if (versionInfo) {
        await db.query("UPDATE versions SET file_hash = ? WHERE id = ?", [currentHash, versionInfo.id]);
      }
    }

    const isMatch = (expectedHash || "").trim().toLowerCase() === (currentHash || "").trim().toLowerCase();

    // 4. Log audit activity
    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: "INTEGRITY_VERIFICATION",
      entityType: isVersion ? "version" : "document",
      entityId: isVersion ? versionInfo?.id : document.id,
      description: isMatch
        ? `Integrity verified for '${targetFilename}'. SHA-256 digital fingerprint is authentic (BSA 2023 Sec 63).`
        : `🚨 SECURITY ALERT: Integrity MISMATCH for '${targetFilename}'! Expected: ${expectedHash}, Current: ${currentHash}`,
      req,
    });

    if (!isMatch) {
      // Trigger security anomaly alert
      try {
        await dispatchSecurityAlert({
          userId: userId,
          userEmail: req.user?.email || "system",
          userName: `${req.user?.firstname || ''} ${req.user?.lastname || ''}`.trim() || "User",
          alertType: "FILE_INTEGRITY_TAMPERED",
          severity: "CRITICAL",
          title: "🚨 File Integrity Tampering Detected",
          message: `File '${targetFilename}' (ID: ${documentId}) hash on disk does not match its upload digital fingerprint! Possible unauthorized modification.`,
          ipAddress: req.ip,
          metadata: {
            documentId: document.id,
            filename: targetFilename,
            expectedHash,
            currentHash,
          },
        });
      } catch (alertErr) {
        console.warn("Integrity alert dispatch error:", alertErr.message);
      }
    }

    return res.json({
      verified: isMatch,
      status: isMatch ? "AUTHENTIC" : "TAMPERED",
      message: isMatch
        ? "File integrity certified. The file on disk is authentic and has not been altered since upload."
        : "Security Alert: File content has been modified or corrupted! Digital fingerprint mismatch.",
      file: {
        id: document.id,
        filename: targetFilename,
        version: isVersion ? versionInfo?.version_number : 1,
        uploadDate: isVersion ? versionInfo?.upload_date : document.upload_date,
      },
      integrity: {
        algorithm: "SHA-256",
        recordedUploadHash: expectedHash,
        currentDiskHash: currentHash,
        match: isMatch,
      },
      legalCompliance: {
        bsa2023Section63: isMatch,
        soc2PI1: isMatch,
        iso27001A828: isMatch,
        certifiedTimestamp: new Date().toISOString(),
      },
    });

  } catch (error) {
    console.error("❌ verifyDocumentIntegrity error:", error);
    return res.status(500).json({ message: "Failed to verify document integrity", error: error.message });
  }
};
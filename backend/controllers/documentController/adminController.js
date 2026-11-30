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


exports.getAllDocumentsForAdmin = async (req, res) => {
  const userRole = req.user?.role;
  const hasGeneralAccess = req.user?.permissions && req.user?.permissions.canViewGeneralPage;
  if (!req.user || (userRole !== "Super Admin" && !hasGeneralAccess)) {
    return res
      .status(403)
      .json({ message: "Access denied. Admin role required." });
  }
  try {
    const query = `
      SELECT 
        d.*,
        COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS uploader_username,
        u.email AS uploader_email
      FROM documents d
      JOIN userstable u ON d.user_id = u.id
      WHERE d.is_deleted = 0
      ORDER BY d.upload_date DESC
    `;
    const [rows] = await db.query(query);
    res.status(200).json(rows);
  } catch (error) {
    console.error("Error fetching all documents for admin:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

// // ================= Fetch All Folders for Admin =================
// exports.getAllFoldersForAdmin = async (req, res) => {
//     if (!req.user || req.user.role !== 'Admin') {
//         return res.status(403).json({ message: 'Access denied. Admin role required.' });
//     }
//     try {
//         const query = `
//             SELECT
//                 f.id,
//                 f.name,
//                 f.parent_folder_id,
//                 f.user_id,
//                 u.username AS uploader_username,
//                 u.email AS uploader_email
//             FROM
//                 folders f
//             JOIN
//                 userstable u ON f.user_id = u.id
//             WHERE
//                 f.is_deleted = 0 AND (f.parent_folder_id IS NULL OR f.parent_folder_id = 0)
//             ORDER BY
//                 f.name ASC
//         `;
//         const [rows] = await db.query(query);
//         res.status(200).json({ folders: rows });
//     } catch (err) {
//         console.error("Fetch All Folders for Admin error:", err);
//         res.status(500).json({ message: "Server error" });
//     }
// };

// Backend route for admin folders
// exports.getAdminFolders = async (req, res) => {
//     try {
//         const query = `
//             SELECT f.*, u.username as owner_name,  u.id as owner_id
//             FROM folders f
//             JOIN userstable u ON f.user_id = u.id
//             WHERE f.parent_id IS NULL
//             ORDER BY f.name
//         `;
//         const [rows] = await db.query(query);
//         res.json(rows);
//     } catch (err) {
//         console.error("Admin folders error:", err);
//         res.status(500).json({ message: "Server error" });
//     }
// };

// exports.getAdminFolders = async (req, res) => {
//     const { userId } = req.params; // Add userId parameter

//     try {
//         let query, params;

//         if (userId) {
//             // Get specific user's root folders
//             query = `
//                 SELECT f.*, u.username as owner_name, u.id as owner_id
//                 FROM folders f
//                 JOIN userstable u ON f.user_id = u.id
//                 WHERE f.parent_id IS NULL AND f.user_id = ?
//                 ORDER BY f.name
//             `;
//             params = [userId];
//         } else {
//             // Get all root folders (original behavior)
//             query = `
//                 SELECT f.*, u.username as owner_name, u.id as owner_id
//                 FROM folders f
//                 JOIN userstable u ON f.user_id = u.id
//                 WHERE f.parent_id IS NULL
//                 ORDER BY f.name
//             `;
//             params = [];
//         }

//         const [rows] = await db.query(query, params);
//         res.json(rows);
//     } catch (err) {
//         console.error("Admin folders error:", err);
//         res.status(500).json({ message: "Server error" });
//     }
// };


exports.getAdminFolders = async (req, res) => {
  const userRole = req.user?.role;
  const hasGeneralAccess = req.user?.permissions && req.user?.permissions.canViewGeneralPage;
  if (!req.user || (userRole !== "Super Admin" && !hasGeneralAccess)) {
    return res.status(403).json({ message: "Access denied." });
  }
  const { userId } = req.params;

  try {
    let folderQuery, fileQuery, params;

    if (userId) {
      // ✅ Specific user's root folders
      folderQuery = `
        SELECT f.*,
               COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS owner_name,
               u.id as owner_id
        FROM folders f
        LEFT JOIN userstable u ON f.user_id = u.id
        WHERE f.parent_id IS NULL
          AND f.user_id = ?
          AND f.is_deleted = 0
        ORDER BY f.name
      `;

      fileQuery = `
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
          d.folder_id,
          d.is_pinned,
          d.is_deleted,
          d.summary,
          d.mimetype,
          d.file_type,
          d.metadata,
          d.updated_at,
          f.path AS folder_path,
          CASE 
              WHEN v.id IS NOT NULL THEN true 
              ELSE false 
          END as is_latest_version,
          COALESCE(v.version_number, 0) as version_number,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS owner_name,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS uploader_name,
          u.id as owner_id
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
        WHERE d.folder_id IS NULL
          AND d.user_id = ?
          AND d.is_deleted = 0
        ORDER BY d.filename
      `;

      params = [userId];
    } else {
      // ✅ All users' root folders
      folderQuery = `
        SELECT f.*,
               COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS owner_name,
               u.id as owner_id
        FROM folders f
        LEFT JOIN userstable u ON f.user_id = u.id
        WHERE f.parent_id IS NULL
          AND f.is_deleted = 0
        ORDER BY f.name
      `;

      fileQuery = `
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
          d.folder_id,
          d.is_pinned,
          d.is_deleted,
          d.summary,
          d.mimetype,
          d.file_type,
          d.metadata,
          d.updated_at,
          f.path AS folder_path,
          CASE 
              WHEN v.id IS NOT NULL THEN true 
              ELSE false 
          END as is_latest_version,
          COALESCE(v.version_number, 0) as version_number,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS owner_name,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS uploader_name,
          u.id as owner_id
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
        WHERE d.folder_id IS NULL
          AND d.is_deleted = 0
        ORDER BY d.filename
      `;

      params = [];
    }

    const [folders] = await db.query(folderQuery, params);
    const [files] = await db.query(fileQuery, params);

    const normalizedFiles = files.map((f) => ({
      ...f,
      filepath: f.filepath ? f.filepath.replace(/\\/g, "/") : null,
    }));

    res.json({ folders, files: normalizedFiles });
  } catch (err) {
    console.error("Admin folders error:", err);
    res.status(500).json({ message: "Server error" });
  }
};



exports.getAdminSubfolders = async (req, res) => {
  const userRole = req.user?.role;
  const hasGeneralAccess = req.user?.permissions && req.user?.permissions.canViewGeneralPage;
  if (!req.user || (userRole !== "Super Admin" && !hasGeneralAccess)) {
    return res.status(403).json({ message: "Access denied." });
  }
  const { folderId } = req.params;
  try {
    const query = `
      SELECT f.*,
             COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS owner_name
      FROM folders f
      LEFT JOIN userstable u ON f.user_id = u.id
      WHERE f.parent_id = ? AND f.is_deleted = 0
      ORDER BY f.name
    `;
    const [rows] = await db.query(query, [folderId]);
    res.json(rows);
  } catch (err) {
    console.error("Admin subfolders error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.getAdminFolderFiles = async (req, res) => {
  const userRole = req.user?.role;
  const hasGeneralAccess = req.user?.permissions && req.user?.permissions.canViewGeneralPage;
  if (!req.user || (userRole !== "Super Admin" && !hasGeneralAccess)) {
    return res.status(403).json({ message: "Access denied." });
  }
  const { folderId } = req.params;
  try {
    const query = `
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
        d.folder_id,
        d.is_pinned,
        d.is_deleted,
        d.summary,
        d.mimetype,
        d.file_type,
        d.metadata,
        d.updated_at,
        f.path AS folder_path,
        CASE 
            WHEN v.id IS NOT NULL THEN true 
            ELSE false 
        END as is_latest_version,
        COALESCE(v.version_number, 0) as version_number,
        COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS uploader_name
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
      WHERE d.folder_id = ? AND d.is_deleted = 0
      ORDER BY d.filename
    `;
    const [rows] = await db.query(query, [folderId]);
    const normalizedFiles = rows.map((f) => ({
      ...f,
      filepath: f.filepath ? f.filepath.replace(/\\/g, "/") : null,
    }));
    res.json(normalizedFiles);
  } catch (err) {
    console.error("Admin folder files error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// Add this in your backend controller

exports.getAdminUsersWithFolders = async (req, res) => {
  const userRole = req.user?.role;
  const hasGeneralAccess = req.user?.permissions && req.user?.permissions.canViewGeneralPage;
  if (!req.user || (userRole !== "Super Admin" && !hasGeneralAccess)) {
    return res.status(403).json({ message: "Access denied." });
  }
  try {

    /* ✅ FOLDERS COUNT (only active folders) with role_name */
    const folderQuery = `
      SELECT 
        u.id, 
        u.firstname,
        u.lastname,
        u.email,
        r.name AS role_name,
        COUNT(f.id) AS folder_count
      FROM userstable u
      LEFT JOIN user_roles ur ON u.id = ur.user_id
      LEFT JOIN roles r ON ur.role_id = r.id
      LEFT JOIN folders f 
             ON u.id = f.user_id
            AND f.parent_id IS NULL
            AND f.is_deleted = 0   -- ✅ FIX
      WHERE EXISTS (
        SELECT 1 
        FROM folders fx 
        WHERE fx.user_id = u.id
          AND fx.is_deleted = 0    -- ✅ FIX
      )
      GROUP BY u.id, u.firstname, u.lastname, u.email, r.name
      ORDER BY u.firstname, u.lastname
    `;

    /* ✅ DOCUMENTS COUNT (only active documents) with role_name */
    const filesQuery = `
      SELECT 
        u.id, 
        u.firstname,
        u.lastname,
        u.email,
        r.name AS role_name,
        COUNT(d.id) AS document_count
      FROM userstable u
      LEFT JOIN user_roles ur ON u.id = ur.user_id
      LEFT JOIN roles r ON ur.role_id = r.id
      LEFT JOIN documents d 
             ON u.id = d.user_id
            AND d.folder_id IS NULL
            AND d.is_deleted = 0   -- ✅ FIX
      WHERE EXISTS (
        SELECT 1 
        FROM documents dx 
        WHERE dx.user_id = u.id
          AND dx.is_deleted = 0    -- ✅ FIX
      )
      GROUP BY u.id, u.firstname, u.lastname, u.email, r.name
      ORDER BY u.firstname, u.lastname
    `;

    const [folders] = await db.query(folderQuery);
    const [files] = await db.query(filesQuery);

    res.json({ folders, files });

  } catch (err) {
    console.error("Admin users with folders error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


// ================= Move File to Another Folder =================
// exports.moveDocument = async (req, res) => {

//   const {
//     documentIds,
//     documentId,

//     folderIds,
//     folderId,

//     fileIds,             // 🔥 future safe (same as copy)
//     target_folder_id,    // 🔥 future safe

//     targetFolderId
//   } = req.body;

//   const userId = req.user.userId;

//   /* ✅ Normalize target folder */
//   const finalTargetFolderId =
//     targetFolderId ||
//     target_folder_id ||
//     null;

//   /* ✅ Normalize documents */
//   const docIds = Array.isArray(documentIds)
//     ? documentIds.map(Number)
//     : Array.isArray(fileIds)            // 🔥 important
//       ? fileIds.map(Number)
//       : documentId
//         ? [Number(documentId)]
//         : [];

//   /* ✅ Normalize folders */
//   const fldIds = Array.isArray(folderIds)
//     ? folderIds.map(Number)
//     : folderId
//       ? [Number(folderId)]
//       : [];

//   if (!docIds.length && !fldIds.length) {
//     return res.status(400).json({ message: "Nothing to move." });
//   }

//   try {

//     /* ✅ Validate target folder */
//     if (finalTargetFolderId) {
//       const [folder] = await db.query(
//         "SELECT id FROM folders WHERE id = ? AND user_id = ?",
//         [finalTargetFolderId, userId]
//       );

//       if (!folder.length) {
//         return res.status(404).json({
//           message: "Target folder not found or access denied."
//         });
//       }
//     }

//     /* ============================================================
//        ✅ MOVE DOCUMENTS
//        ============================================================ */
//     if (docIds.length) {

//       const placeholders = docIds.map(() => "?").join(",");

//       const [docs] = await db.query(
//         `SELECT id FROM documents
//          WHERE id IN (${placeholders})
//          AND user_id = ?
//          AND is_deleted = 0`,
//         [...docIds, userId]
//       );

//       if (docs.length !== docIds.length) {
//         return res.status(404).json({
//           message: "Some documents not found or access denied."
//         });
//       }

//       await db.query(
//         `UPDATE documents
//          SET folder_id = ?
//          WHERE id IN (${placeholders})
//          AND user_id = ?`,
//         [finalTargetFolderId, ...docIds, userId]
//       );
//     }

//     /* ============================================================
//        ✅ MOVE FOLDERS
//        ============================================================ */
//     if (fldIds.length) {

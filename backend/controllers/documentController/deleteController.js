// documentController.js
// add comment
const db = require("../../db");
const bcrypt = require("bcrypt");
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


exports.softDeleteDocument = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId;

  try {
    // Start transaction to ensure data consistency
    await db.query("START TRANSACTION");

    const userRole = req.user.role;
    const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;

    let deleteQuery = "UPDATE documents SET is_deleted = 1, deleted_at = NOW() WHERE id = ?";
    let deleteParams = [id];

    if (userRole !== "Super Admin" && !hasGeneralAccess) {
      deleteQuery += " AND user_id = ?";
      deleteParams.push(userId);
    }

    const [docResult] = await db.query(deleteQuery, deleteParams);

    if (docResult.affectedRows === 0) {
      await db.query("ROLLBACK");
      return res
        .status(404)
        .json({ message: "Document not found or access denied." });
    }

    // 2. Soft delete all versions of this document
    const [versionResult] = await db.query(
      "UPDATE versions SET is_deleted = 1, deleted_at = NOW() WHERE document_id = ?",
      [id]
    );

    await db.query("COMMIT");
    // 🔥 ACTIVITY LOG (SOFT DELETE DOCUMENT)
    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.DELETE,
      entityType: "document",
      entityId: id,
      description: `Deleted document ${id} (soft delete) with ${versionResult.affectedRows} versions`,
      oldValue: {
        is_deleted: 0
      },
      newValue: {
        is_deleted: 1,
        deleted_at: new Date()
      },
      req
    });

    res.json({
      message: "Document and all versions moved to recycle bin.",
      versionsDeleted: versionResult.affectedRows,
    });
  } catch (err) {
    await db.query("ROLLBACK");
    console.error("Soft delete error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Auto-Purge Routine =================

const purgeExpiredItems = async () => {
  try {
    // 1. Ensure recycle_bin_settings table exists & get retention days
    let retentionDays = 15;
    try {
      const [settingsRows] = await db.query(
        "SELECT retention_days FROM recycle_bin_settings WHERE id = 1"
      );
      if (settingsRows && settingsRows.length > 0 && settingsRows[0].retention_days) {
        retentionDays = Number(settingsRows[0].retention_days);
      }
    } catch (e) {
      // If table doesn't exist yet, create it and seed
      try {
        await db.query(`
          CREATE TABLE IF NOT EXISTS recycle_bin_settings (
            id INT PRIMARY KEY DEFAULT 1,
            retention_days INT NOT NULL DEFAULT 15,
            updated_by INT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `);
        await db.query(`
          INSERT IGNORE INTO recycle_bin_settings (id, retention_days) VALUES (1, 15)
        `);
      } catch (tblErr) {
        // Table might already be being created
      }
      retentionDays = 15;
    }

    if (!retentionDays || retentionDays < 1) retentionDays = 15;

    // 2. Expired documents: is_deleted = 1 AND deleted_at <= DATE_SUB(NOW(), INTERVAL ? DAY)
    const [expiredDocs] = await db.query(
      "SELECT id, filepath FROM documents WHERE is_deleted = 1 AND deleted_at IS NOT NULL AND deleted_at <= DATE_SUB(NOW(), INTERVAL ? DAY)",
      [retentionDays]
    );

    // 3. Expired standalone versions: is_deleted = 1 AND deleted_at <= DATE_SUB(NOW(), INTERVAL ? DAY)
    const [expiredVersions] = await db.query(
      "SELECT id, filepath, document_id FROM versions WHERE is_deleted = 1 AND deleted_at IS NOT NULL AND deleted_at <= DATE_SUB(NOW(), INTERVAL ? DAY)",
      [retentionDays]
    );

    // 4. Expired folders: is_deleted = 1 AND deleted_at <= DATE_SUB(NOW(), INTERVAL ? DAY)
    const [expiredFolders] = await db.query(
      "SELECT id FROM folders WHERE is_deleted = 1 AND deleted_at IS NOT NULL AND deleted_at <= DATE_SUB(NOW(), INTERVAL ? DAY)",
      [retentionDays]
    );

    if (expiredDocs.length === 0 && expiredVersions.length === 0 && expiredFolders.length === 0) {
      return { purgedDocs: 0, purgedVersions: 0, purgedFolders: 0 };
    }

    const expiredDocIds = expiredDocs.map((d) => d.id);
    const expiredVerIds = expiredVersions.map((v) => v.id);
    const expiredFolderIds = expiredFolders.map((f) => f.id);

    // Fetch all versions of expired documents to delete them together
    let allRelatedVerIds = [...expiredVerIds];
    let allDocVersionFiles = [];
    if (expiredDocIds.length > 0) {
      const [docVersions] = await db.query(
        "SELECT id, filepath FROM versions WHERE document_id IN (?)",
        [expiredDocIds]
      );
      allRelatedVerIds = [...new Set([...allRelatedVerIds, ...docVersions.map((v) => v.id)])];
      allDocVersionFiles = docVersions.filter((v) => v.filepath).map((v) => v.filepath);
    }

    // Physical files to safely delete (safe delete pattern used across Snohdocs)
    const filesToCheck = [
      ...expiredDocs.filter((d) => d.filepath).map((d) => d.filepath),
      ...expiredVersions.filter((v) => v.filepath).map((v) => v.filepath),
      ...allDocVersionFiles,
    ];
    const uniqueFiles = [...new Set(filesToCheck)];
    const safeDocIds = expiredDocIds.length > 0 ? expiredDocIds : [-1];
    const safeVerIds = allRelatedVerIds.length > 0 ? allRelatedVerIds : [-1];

    for (const filepath of uniqueFiles) {
      if (filepath && fs.existsSync(filepath)) {
        const [sharedDocs] = await db.query(
          "SELECT id FROM documents WHERE filepath = ? AND id NOT IN (?)",
          [filepath, safeDocIds]
        );
        const [sharedVers] = await db.query(
          "SELECT id FROM versions WHERE filepath = ? AND id NOT IN (?)",
          [filepath, safeVerIds]
        );

        if (sharedDocs.length === 0 && sharedVers.length === 0) {
          try {
            fs.unlinkSync(filepath);
          } catch (fileErr) {
            console.error("Auto-purge file unlink error:", fileErr);
          }
        }
      }
    }

    // Delete database rows
    if (allRelatedVerIds.length > 0) {
      await db.query("DELETE FROM versions WHERE id IN (?)", [allRelatedVerIds]);
    }
    if (expiredDocIds.length > 0) {
      await db.query("DELETE FROM documents WHERE id IN (?)", [expiredDocIds]);
    }
    if (expiredFolderIds.length > 0) {
      // Also clean up any child items in expired folders
      await db.query("DELETE FROM documents WHERE folder_id IN (?)", [expiredFolderIds]);
      await db.query("DELETE FROM folders WHERE id IN (?)", [expiredFolderIds]);
    }

    console.log(
      `🧹 Auto-purge completed: ${expiredDocIds.length} doc(s), ${allRelatedVerIds.length} version(s), ${expiredFolderIds.length} folder(s) purged (Retention: ${retentionDays} days).`
    );
    return {
      purgedDocs: expiredDocIds.length,
      purgedVersions: allRelatedVerIds.length,
      purgedFolders: expiredFolderIds.length,
    };
  } catch (err) {
    console.error("Auto-purge routine error:", err);
    return null;
  }
};

// ================= Recycle Bin =================

exports.getRecycleBinDocuments = async (req, res) => {
  const userId = req.user.userId;
  try {
    // 🧹 Auto-purge expired items before fetching active recycle bin items
    await purgeExpiredItems();

    // ✅ Get deleted original documents
    const [deletedDocuments] = await db.query(
      `SELECT 
        d.id, 
        d.filename, 
        d.mimetype, 
        d.size, 
        d.upload_date,
        'file' as type,
        d.folder_id,
        d.isVersion,
        d.deleted_at,
        NULL as document_id,
        NULL as version_number
      FROM documents d
      LEFT JOIN folders f ON d.folder_id = f.id
      WHERE d.user_id = ? AND d.is_deleted = 1
      AND (
        d.folder_id IS NULL
        OR (
          d.folder_id IS NOT NULL 
          AND (f.is_deleted = 0 OR f.is_deleted IS NULL)
        )
      )`,
      [userId]
    );

    // ✅ Get deleted versions
    const [deletedVersions] = await db.query(
      `SELECT 
        v.id,
        v.filename,
        v.file_type as mimetype,
        v.size,
        v.upload_date,
        'version' as type,
        NULL as folder_id,
        1 as isVersion,
        v.document_id,
        v.version_number,
        v.deleted_at,
        d.filename as original_filename
      FROM versions v
      JOIN documents d ON v.document_id = d.id
      LEFT JOIN folders f ON d.folder_id = f.id
      WHERE v.is_deleted = 1 
      AND d.user_id = ?
      AND (
        d.folder_id IS NULL
        OR (
          d.folder_id IS NOT NULL 
          AND (f.is_deleted = 0 OR f.is_deleted IS NULL)
        )
      )`,
      [userId]
    );

    // ✅ Get deleted folders
    const [deletedFolders] = await db.query(
      `SELECT 
        f.id, 
        f.name as filename, 
        f.created_at as upload_date,
        'folder' as type,
        f.parent_id,
        f.path,
        f.deleted_at,
        COUNT(d.id) as item_count
      FROM folders f
      LEFT JOIN folders p ON f.parent_id = p.id
      LEFT JOIN documents d ON f.id = d.folder_id AND d.is_deleted = 1
      WHERE f.user_id = ? AND f.is_deleted = 1
      AND (
        f.parent_id IS NULL
        OR (
          f.parent_id IS NOT NULL 
          AND (p.is_deleted = 0 OR p.is_deleted IS NULL)
        )
      )
      GROUP BY f.id`,
      [userId]
    );

    // ✅ Group versions under their parent document
    // Build a map of document_id -> versions[]
    const versionsByDocId = {};
    for (const ver of deletedVersions) {
      if (!versionsByDocId[ver.document_id]) {
        versionsByDocId[ver.document_id] = [];
      }
      versionsByDocId[ver.document_id].push(ver);
    }
    // Sort versions descending (v3, v2, v1)
    for (const docId of Object.keys(versionsByDocId)) {
      versionsByDocId[docId].sort((a, b) => b.version_number - a.version_number);
    }

    // Attach versions to their parent documents
    const groupedDocuments = deletedDocuments.map((doc) => ({
      ...doc,
      versions: versionsByDocId[doc.id] || [],
    }));

    // Orphan versions: versions whose parent doc is NOT deleted (edge case)
    const deletedDocIds = new Set(deletedDocuments.map((d) => d.id));
    const orphanVersions = deletedVersions.filter(
      (v) => !deletedDocIds.has(v.document_id)
    );

    const allDeletedItems = [
      ...groupedDocuments,
      ...orphanVersions,
      ...deletedFolders.map((folder) => ({
        ...folder,
        mimetype: null,
        size: null,
        isVersion: 0,
        document_id: null,
        version_number: null,
        versions: [],
      })),
    ];

    res.json(allDeletedItems);
  } catch (err) {
    console.error("Recycle bin error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.getRecycleBinFolderContents = async (req, res) => {
  const folderId = req.params.id;
  const userId = req.user.userId;

  try {
    // ✅ Check if folder exists and is deleted
    const [folderCheck] = await db.query(
      "SELECT id, name, path FROM folders WHERE id = ? AND user_id = ? AND is_deleted = 1",
      [folderId, userId]
    );

    if (folderCheck.length === 0) {
      return res
        .status(404)
        .json({ message: "Folder not found in recycle bin." });
    }

    const folderPath = folderCheck[0].path;

    // ✅ Get subfolders - SPECIFY TABLE NAME FOR ID
    const [subFolders] = await db.query(
      `SELECT 
                f.id,  
                f.name as filename, 
                f.created_at as upload_date,
                'folder' as type,
                f.parent_id,
                f.path,
                f.deleted_at,
                COUNT(d.id) as item_count
             FROM folders f
             LEFT JOIN documents d ON f.id = d.folder_id AND d.is_deleted = 1
             WHERE f.user_id = ? AND f.is_deleted = 1 AND f.parent_id = ?
             GROUP BY f.id`,
      [userId, folderId]
    );

    // ✅ Get files in this folder
    const [files] = await db.query(
      `SELECT 
                id, 
                filename, 
                mimetype, 
                size, 
                upload_date,
                deleted_at,
                'file' as type,
                folder_id
             FROM documents 
             WHERE user_id = ? AND is_deleted = 1 AND folder_id = ?`,
      [userId, folderId]
    );

    const contents = [
      ...subFolders.map((folder) => ({
        ...folder,
        mimetype: null,
        size: null,
      })),
      ...files.map((file) => ({
        ...file,
        item_count: null,
      })),
    ];

    res.json({
      folder: {
        id: folderCheck[0].id,
        name: folderCheck[0].name, // ✅ Change from filename to name
        path: folderCheck[0].path,
      },
      contents,
    });
  } catch (err) {
    console.error("Recycle bin folder contents error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.restoreFromRecycleBin = async (req, res) => {
  const ids = req.body.ids || req.body.items;
  const userId = req.user.userId;

  if (!ids || ids.length === 0) {
    return res.status(400).json({ message: "No items to restore." });
  }

  try {
    // Pre-check all items to ensure none of them are inside a deleted folder
    for (const item of ids) {
      let itemId;
      let itemType = null;

      if (typeof item === "object" && item !== null) {
        itemId = item.id;
        itemType = item.type;
      } else {
        itemId = item;
      }

      // Check Folder
      if (itemType === "folder") {
        const [folder] = await db.query(
          "SELECT path, name FROM folders WHERE id = ? AND user_id = ?",
          [itemId, userId]
        );
        if (folder.length > 0) {
          const [deletedAncestor] = await db.query(
            `SELECT id, name FROM folders 
             WHERE user_id = ? 
               AND is_deleted = 1 
               AND id != ? 
               AND ? LIKE CONCAT(path, '/%')
             LIMIT 1`,
            [userId, itemId, folder[0].path]
          );

          if (deletedAncestor.length > 0) {
            return res.status(400).json({
              message: "Please restore parent folder first."
            });
          }
        }
      }

      // Check File / Document
      if (itemType === "file" || itemType === "document") {
        const [docRecord] = await db.query(
          "SELECT folder_id, filename FROM documents WHERE id = ? AND user_id = ?",
          [itemId, userId]
        );
        if (docRecord.length > 0 && docRecord[0].folder_id) {
          const [deletedAncestor] = await db.query(
            `SELECT P.id, P.name FROM folders P
             JOIN folders F ON F.id = ?
             WHERE P.user_id = ?
               AND P.is_deleted = 1
               AND (P.id = F.id OR F.path LIKE CONCAT(P.path, '/%'))
             LIMIT 1`,
            [docRecord[0].folder_id, userId]
          );

          if (deletedAncestor.length > 0) {
            return res.status(400).json({
              message: "Please restore parent folder first."
            });
          }
        }
      }

      // Check Version
      if (itemType === "version") {
        const [versionCheck] = await db.query(
          `SELECT id, document_id FROM versions WHERE id = ?`,
          [itemId]
        );
        if (versionCheck.length > 0) {
          const parentDocId = versionCheck[0].document_id;
          const [docRecord] = await db.query(
            "SELECT folder_id, filename FROM documents WHERE id = ? AND user_id = ?",
            [parentDocId, userId]
          );
          if (docRecord.length > 0 && docRecord[0].folder_id) {
            const [deletedAncestor] = await db.query(
              `SELECT P.id, P.name FROM folders P
               JOIN folders F ON F.id = ?
               WHERE P.user_id = ?
                 AND P.is_deleted = 1
                 AND (P.id = F.id OR F.path LIKE CONCAT(P.path, '/%'))
               LIMIT 1`,
              [docRecord[0].folder_id, userId]
            );

            if (deletedAncestor.length > 0) {
              return res.status(400).json({
                message: "Please restore parent folder first."
              });
            }
          }
        }
      }
    }

    const restoredItems = [];

    for (const item of ids) {
      let itemId;
      let itemType = null;

      if (typeof item === "object" && item !== null) {
        itemId = item.id;
        itemType = item.type; // can be "file", "folder", "version"
      } else {
        itemId = item;
      }

      /* =====================================================
         🔹 CASE 0: VERSION RESTORE
      ===================================================== */
      let versionCheck = [];
      if (!itemType || itemType === "version") {
        [versionCheck] = await db.query(
          `SELECT id, document_id, is_deleted 
           FROM versions 
           WHERE id = ?`,
          [itemId]
        );
      }

      if (versionCheck.length > 0 && versionCheck[0].is_deleted === 1) {
        const parentDocId = versionCheck[0].document_id;

        // restore ALL versions of this document (not just one)
        const [restoreResult] = await db.query(
          `UPDATE versions SET is_deleted = 0 WHERE document_id = ?`,
          [parentDocId]
        );

        // restore parent document also
        await db.query(
          `UPDATE documents 
           SET is_deleted = 0 
           WHERE id = ? AND user_id = ?`,
          [parentDocId, userId]
        );

        logActivity({
          userId: userId,
          module: MODULES.VERSION,
          action: ACTIONS.UPDATE,
          entityType: "version",
          entityId: itemId,
          description: `Restored all versions (${restoreResult.affectedRows}) for document ${parentDocId}`,
          newValue: {
            is_deleted: 0,
            document_id: parentDocId
          },
          req
        });

        restoredItems.push({
          id: itemId,
          type: "version",
          document_id: parentDocId,
        });

        continue; // 🔥 IMPORTANT
      }

      /* =====================================================
         🔹 FILE CHECK
      ===================================================== */
      let fileCheck = [];
      if (!itemType || itemType === "file" || itemType === "document") {
        [fileCheck] = await db.query(
          `SELECT id, is_deleted FROM documents WHERE id = ? AND user_id = ?`,
          [itemId, userId]
        );
      }

      /* =====================================================
         🔹 FOLDER CHECK
      ===================================================== */
      let folderCheck = [];
      if (!itemType || itemType === "folder") {
        [folderCheck] = await db.query(
          `SELECT id, is_deleted FROM folders WHERE id = ? AND user_id = ?`,
          [itemId, userId]
        );
      }

      /* =====================================================
         🔹 CASE 1: FILE RESTORE
      ===================================================== */
      if (fileCheck.length > 0 && fileCheck[0].is_deleted === 1) {
        let targetFolderId = null;
        const [docRecord] = await db.query(
          "SELECT folder_id, filename FROM documents WHERE id = ?",
          [itemId]
        );

        if (docRecord.length > 0) {
          targetFolderId = docRecord[0].folder_id;
          const originalFilename = docRecord[0].filename;

          if (targetFolderId) {
            const [parentFolder] = await db.query(
              "SELECT is_deleted FROM folders WHERE id = ?",
              [targetFolderId]
            );
            if (parentFolder.length > 0 && parentFolder[0].is_deleted === 1) {
              // Parent is deleted! Move file to root
              targetFolderId = null;
              await db.query(
                "UPDATE documents SET folder_id = NULL WHERE id = ?",
                [itemId]
              );
            }
          }

          // Handle duplicate filename conflicts on restoration
          let finalFilename = originalFilename;
          let fileExt = path.extname(originalFilename);
          let fileBase = path.basename(originalFilename, fileExt);

          let nameConflictQuery = targetFolderId
            ? "SELECT id FROM documents WHERE filename = ? AND folder_id = ? AND user_id = ? AND (is_deleted = 0 OR is_deleted IS NULL)"
            : "SELECT id FROM documents WHERE filename = ? AND folder_id IS NULL AND user_id = ? AND (is_deleted = 0 OR is_deleted IS NULL)";
          let nameConflictParams = targetFolderId
            ? [finalFilename, targetFolderId, userId]
            : [finalFilename, userId];

          let [nameConflict] = await db.query(nameConflictQuery, nameConflictParams);
          let fileCounter = 1;
          while (nameConflict.length > 0) {
            finalFilename = `${fileBase} (Restored ${fileCounter})${fileExt}`;
            nameConflictParams = targetFolderId
              ? [finalFilename, targetFolderId, userId]
              : [finalFilename, userId];
            [nameConflict] = await db.query(nameConflictQuery, nameConflictParams);
            fileCounter++;
          }

          if (finalFilename !== originalFilename) {
            await db.query(
              "UPDATE documents SET filename = ? WHERE id = ?",
              [finalFilename, itemId]
            );
          }
        }

        await db.query(
          `UPDATE documents SET is_deleted = 0 WHERE id = ? AND user_id = ?`,
          [itemId, userId]
        );

        // restore all versions of file
        await db.query(
          `UPDATE versions SET is_deleted = 0 WHERE document_id = ?`,
          [itemId]
        );

        restoredItems.push({ id: itemId, type: "file" });
        logActivity({
          userId: userId,
          module: MODULES.DOCUMENT,
          action: ACTIONS.UPDATE,
          entityType: "document",
          entityId: itemId,
          description: `Restored document ${itemId} from recycle bin`,
          newValue: {
            is_deleted: 0
          },
          req
        });
      }

      /* =====================================================
         🔹 CASE 2: FOLDER RESTORE
      ===================================================== */
      else if (folderCheck.length > 0 && folderCheck[0].is_deleted === 1) {
        const [folder] = await db.query(
          "SELECT path, name, parent_id FROM folders WHERE id = ? AND user_id = ?",
          [itemId, userId]
        );

        if (folder.length > 0) {
          const oldPath = folder[0].path;
          const folderName = folder[0].name;
          let parentId = folder[0].parent_id;

          // Check if parent folder is deleted
          if (parentId) {
            const [parentFolder] = await db.query(
              "SELECT is_deleted FROM folders WHERE id = ?",
              [parentId]
            );
            if (parentFolder.length > 0 && parentFolder[0].is_deleted === 1) {
              // Parent is deleted! Move this folder to Root
              parentId = null;
              await db.query(
                "UPDATE folders SET parent_id = NULL WHERE id = ?",
                [itemId]
              );
            }
          }

          let parentPath = "";
          if (parentId) {
            const [parentFolder] = await db.query(
              "SELECT path FROM folders WHERE id = ?",
              [parentId]
            );
            if (parentFolder.length > 0) {
              parentPath = parentFolder[0].path;
            }
          }

          let finalFolderName = folderName;
          let newPath = parentPath ? `${parentPath}/${finalFolderName}` : finalFolderName;

          // Check if folder path already exists and is active!
          let [pathConflict] = await db.query(
            "SELECT id FROM folders WHERE path = ? AND user_id = ? AND (is_deleted = 0 OR is_deleted IS NULL)",
            [newPath, userId]
          );

          let counter = 1;
          while (pathConflict.length > 0) {
            finalFolderName = `${folderName} (Restored ${counter})`;
            newPath = parentPath ? `${parentPath}/${finalFolderName}` : finalFolderName;
            [pathConflict] = await db.query(
              "SELECT id FROM folders WHERE path = ? AND user_id = ? AND (is_deleted = 0 OR is_deleted IS NULL)",
              [newPath, userId]
            );
            counter++;
          }

          // If path changed due to rename, parent change, or conflict:
          if (finalFolderName !== folderName || parentId !== folder[0].parent_id || oldPath !== newPath) {
            await db.query(
              "UPDATE folders SET name = ?, path = ?, parent_id = ? WHERE id = ?",
              [finalFolderName, newPath, parentId, itemId]
            );
            // Update child paths recursive prefix
            await db.query(
              "UPDATE folders SET path = REPLACE(path, ?, ?) WHERE path LIKE ? AND user_id = ?",
              [oldPath + "/", newPath + "/", `${oldPath}/%`, userId]
            );
          }

          // restore documents
          await db.query(
            `UPDATE documents 
             SET is_deleted = 0 
             WHERE user_id = ? 
             AND folder_id IN (
               SELECT id FROM folders 
               WHERE (path = ? OR path LIKE ?) AND user_id = ?
             )`,
            [userId, newPath, `${newPath}/%`, userId]
          );

          // restore versions
          await db.query(
            `UPDATE versions 
             SET is_deleted = 0 
             WHERE document_id IN (
               SELECT id FROM documents 
               WHERE user_id = ? 
               AND folder_id IN (
                 SELECT id FROM folders 
                 WHERE (path = ? OR path LIKE ?) AND user_id = ?
               )
             )`,
            [userId, newPath, `${newPath}/%`, userId]
          );

          // restore folders
          await db.query(
            `UPDATE folders 
             SET is_deleted = 0 
             WHERE user_id = ? AND (path = ? OR path LIKE ?)`,
            [userId, newPath, `${newPath}/%`]
          );

          logActivity({
            userId: userId,
            module: MODULES.FOLDER,
            action: ACTIONS.UPDATE,
            entityType: "folder",
            entityId: itemId,
            description: `Restored folder ${itemId} and its contents`,
            newValue: {
              is_deleted: 0
            },
            req
          });
          restoredItems.push({ id: itemId, type: "folder" });
        }
      }
    }

    res.json({
      message: `${restoredItems.length} item(s) restored successfully.`,
      restoredItems,
    });

  } catch (err) {
    console.error("Restore from recycle bin error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Permanent Delete =================

exports.permanentDeleteDocuments = async (req, res) => {
  const { ids, type = "documents", password } = req.body;
  const userId = req.user.userId;

  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ message: "No items specified for deletion." });
  }

  // 🔐 Security Verification: Mandatory password check
  if (!password || typeof password !== "string" || !password.trim()) {
    return res.status(400).json({ message: "Account password is required to authorize permanent deletion." });
  }

  try {
    const [userRows] = await db.query(
      "SELECT password FROM userstable WHERE id = ?",
      [userId]
    );

    if (!userRows || userRows.length === 0) {
      return res.status(404).json({ message: "User account not found." });
    }

    const isMatch = await bcrypt.compare(password, userRows[0].password);
    if (!isMatch) {
      return res.status(401).json({ message: "Incorrect password. Permanent deletion cancelled for security." });
    }

    // ✅ Recursive function banayein yahi pe
    const getFolderContents = async (folderIds) => {
      const [childFolders] = await db.query(
        "SELECT id FROM folders WHERE parent_id IN (?) AND user_id = ? AND is_deleted = 1",
        [folderIds, userId]
      );

      const [childDocuments] = await db.query(
        "SELECT id, filepath FROM documents WHERE folder_id IN (?) AND user_id = ? AND is_deleted = 1",
        [folderIds, userId]
      );

      let allDocuments = [...childDocuments];
      let allFolderIds = [...folderIds];

      if (childFolders.length > 0) {
        const childFolderIds = childFolders.map((f) => f.id);
        const nestedResults = await getFolderContents(childFolderIds);
        allDocuments = [...allDocuments, ...nestedResults.documents];
        allFolderIds = [...allFolderIds, ...nestedResults.folderIds];
      }

      return { documents: allDocuments, folderIds: allFolderIds };
    };

    let documentsToDelete = [];
    let foldersToDelete = [];

    if (type === "documents") {
      // Only documents delete karna hai
      const [rows] = await db.query(
        "SELECT id, filepath FROM documents WHERE id IN (?) AND user_id = ? AND is_deleted = 1",
        [ids, userId]
      );
      documentsToDelete = rows;
    } else if (type === "folders") {
      // Folders aur unke saare contents delete karna hai
      const folderContents = await getFolderContents(ids);
      documentsToDelete = folderContents.documents;
      foldersToDelete = folderContents.folderIds;
    }

    // Fetch all versions for these documents to properly clean up their physical files
    let versionIdsToDelete = [];
    let uniqueFilesToCheck = [];

    if (documentsToDelete.length > 0) {
      const docIds = documentsToDelete.map((doc) => doc.id);
      const [versionsToDelete] = await db.query("SELECT id, filepath FROM versions WHERE document_id IN (?)", [docIds]);

      versionIdsToDelete = versionsToDelete.map((v) => v.id);

      const allFilesToCheck = [
        ...documentsToDelete.filter((d) => d.filepath).map((d) => d.filepath),
        ...versionsToDelete.filter((v) => v.filepath).map((v) => v.filepath)
      ];

      uniqueFilesToCheck = [...new Set(allFilesToCheck)];
    }

    // Files physically delete karo (SAFE DELETE - checks for shared filepaths due to copies)
    for (const filepath of uniqueFilesToCheck) {
      if (fs.existsSync(filepath)) {
        const docIds = documentsToDelete.length > 0 ? documentsToDelete.map((d) => d.id) : [-1];
        const verIds = versionIdsToDelete.length > 0 ? versionIdsToDelete : [-1];

        const [sharedDocs] = await db.query(
          "SELECT id FROM documents WHERE filepath = ? AND id NOT IN (?)",
          [filepath, docIds]
        );

        const [sharedVers] = await db.query(
          "SELECT id FROM versions WHERE filepath = ? AND id NOT IN (?)",
          [filepath, verIds]
        );

        // Sirf tabhi physically delete karo jab koi aur document/version is filepath ko point na kar raha ho
        if (sharedDocs.length === 0 && sharedVers.length === 0) {
          try {
            fs.unlinkSync(filepath);
          } catch (err) {
            console.error("Failed to safely delete physical file:", err);
          }
        }
      }
    }

    // Database se delete karo
    if (documentsToDelete.length > 0) {
      const docIds = documentsToDelete.map((doc) => doc.id);
      await db.query("DELETE FROM documents WHERE id IN (?) AND user_id = ?", [
        docIds,
        userId,
      ]);
    }

    if (foldersToDelete.length > 0) {
      await db.query("DELETE FROM folders WHERE id IN (?) AND user_id = ?", [
        foldersToDelete,
        userId,
      ]);
    }
    // 🔥 ACTIVITY LOG (PERMANENT DELETE)
    logActivity({
      userId: userId,
      module: type === "documents" ? MODULES.DOCUMENT : MODULES.FOLDER,
      action: ACTIONS.DELETE,
      entityType: type === "documents" ? "document" : "folder",
      description: `Permanently deleted ${documentsToDelete.length} documents and ${foldersToDelete.length} folders`,
      oldValue: {
        deleted_documents: documentsToDelete.length,
        deleted_folders: foldersToDelete.length
      },
      req
    });
    res.json({
      message: `${type === "documents" ? "Documents" : "Folders"
        } permanently deleted.`,
      deleted: {
        documents: documentsToDelete.length,
        folders: foldersToDelete.length,
      },
    });
  } catch (err) {
    console.error("Permanent delete error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.multipleDelete = async (req, res) => {
  const { items } = req.body;
  const userId = req.user.userId;

  if (!items || items.length === 0) {
    return res.status(400).json({ message: "No items to delete." });
  }

  try {
    const deletedItems = [];

    const userRole = req.user.role;

    for (const item of items) {

      if (item.type === "file") {

        let documentId = null;

        // 1️⃣ check documents table
        let docQuery = "SELECT id, isVersion FROM documents WHERE id = ?";
        let docParams = [item.id];
        if (userRole !== "Super Admin") {
          docQuery += " AND user_id = ?";
          docParams.push(userId);
        }
        const [doc] = await db.query(docQuery, docParams);

        if (doc.length > 0) {

          // document table me mila
          if (doc[0].isVersion === 1) {

            // 🔹 this is version entry
            const [ver] = await db.query(
              "SELECT document_id FROM versions WHERE id = ?",
              [item.id]
            );

            if (ver.length > 0) {
              documentId = ver[0].document_id;
            }

          } else {

            // 🔹 original document without versions
            await db.query(
              "UPDATE documents SET is_deleted = 1, deleted_at = NOW() WHERE id = ?",
              [item.id]
            );

            deletedItems.push(item);
            continue;
          }

        } else {

          // document table me nahi mili → version table check
          const [ver] = await db.query(
            "SELECT document_id FROM versions WHERE id = ?",
            [item.id]
          );

          if (ver.length > 0) {
            documentId = ver[0].document_id;
          }
        }

        // 🔥 delete whole document family
        if (documentId) {

          // delete all versions
          await db.query(
            "UPDATE versions SET is_deleted = 1, deleted_at = NOW() WHERE document_id = ?",
            [documentId]
          );

          // delete real document
          await db.query(
            "UPDATE documents SET is_deleted = 1, deleted_at = NOW() WHERE id = ?",
            [documentId]
          );

          deletedItems.push(item);
        }

      }

      else if (item.type === "folder") {

        const [folder] = await db.query(
          "SELECT path FROM folders WHERE id = ? AND user_id = ?",
          [item.id, userId]
        );

        if (folder.length > 0) {

          const folderPath = folder[0].path;

          // 🔹 delete documents
          const [docs] = await db.query(
            `SELECT id FROM documents 
             WHERE user_id = ? 
             AND folder_id IN (
               SELECT id FROM folders WHERE path = ? OR path LIKE ?
             )`,
            [userId, folderPath, `${folderPath}/%`]
          );

          const docIds = docs.map(d => d.id);

          await db.query(
            `UPDATE documents SET is_deleted = 1, deleted_at = NOW() 
             WHERE user_id = ? 
             AND folder_id IN (
               SELECT id FROM folders WHERE path = ? OR path LIKE ?
             )`,
            [userId, folderPath, `${folderPath}/%`]
          );

          // 🔹 delete versions
          if (docIds.length > 0) {
            await db.query(
              `UPDATE versions 
               SET is_deleted = 1, deleted_at = NOW() 
               WHERE document_id IN (?)`,
              [docIds]
            );
          }

          // 🔹 delete folders
          await db.query(
            "UPDATE folders SET is_deleted = 1, deleted_at = NOW() WHERE user_id = ? AND (path = ? OR path LIKE ?)",
            [userId, folderPath, `${folderPath}/%`]
          );

          deletedItems.push(item);
        }
      }
    }
    // 🔥 ACTIVITY LOG (MULTIPLE SOFT DELETE)
    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.DELETE,
      entityType: "mixed",
      description: `Deleted ${deletedItems.length} item(s) (files/folders) to recycle bin`,
      oldValue: {
        total_items: deletedItems.length
      },
      newValue: {
        item_ids: deletedItems.map(i => i.id),
        item_types: deletedItems.map(i => i.type)
      },
      req
    });

    res.json({
      message: "Selected items moved to recycle bin.",
      deletedItems
    });

  } catch (err) {
    console.error("Multi-delete error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Recycle Bin Retention Settings (Super Admin Only) =================

exports.getRecycleBinSettings = async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT retention_days, updated_by, updated_at FROM recycle_bin_settings WHERE id = 1"
    );

    if (rows.length === 0) {
      await db.query(
        "INSERT INTO recycle_bin_settings (id, retention_days) VALUES (1, 15) ON DUPLICATE KEY UPDATE retention_days = 15"
      );
      return res.json({ retention_days: 15 });
    }

    res.json({
      retention_days: Number(rows[0].retention_days) || 15,
      updated_by: rows[0].updated_by,
      updated_at: rows[0].updated_at,
    });
  } catch (err) {
    console.error("Get recycle bin settings error:", err);
    // Return safe default of 15 days on error
    res.json({ retention_days: 15 });
  }
};

exports.updateRecycleBinSettings = async (req, res) => {
  const { retention_days } = req.body;
  const userId = req.user.userId;
  const userRole = req.user.role;

  // 🔒 Strict Super Admin role enforcement
  if (userRole !== "Super Admin") {
    return res.status(403).json({
      message: "Access denied. Only Super Admin can configure recycle bin retention policy.",
    });
  }

  const days = parseInt(retention_days, 10);
  if (isNaN(days) || days < 1 || days > 365) {
    return res.status(400).json({
      message: "Invalid retention days. Value must be between 1 and 365 days.",
    });
  }

  try {
    const [oldRows] = await db.query(
      "SELECT retention_days FROM recycle_bin_settings WHERE id = 1"
    );
    const oldDays = oldRows.length > 0 ? oldRows[0].retention_days : 15;

    await db.query(
      `INSERT INTO recycle_bin_settings (id, retention_days, updated_by, updated_at)
       VALUES (1, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
       retention_days = VALUES(retention_days),
       updated_by = VALUES(updated_by),
       updated_at = NOW()`,
      [days, userId]
    );

    // Activity log
    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.UPDATE,
      entityType: "recycle_bin_settings",
      description: `Updated Recycle Bin auto-purge retention policy from ${oldDays} to ${days} days`,
      oldValue: { retention_days: oldDays },
      newValue: { retention_days: days },
      req,
    });

    // Run purge immediately with new retention limit in background
    purgeExpiredItems().catch((e) => console.error("Post-update auto-purge error:", e));

    res.json({
      success: true,
      message: `Recycle bin auto-purge retention updated to ${days} days.`,
      retention_days: days,
    });
  } catch (err) {
    console.error("Update recycle bin settings error:", err);
    res.status(500).json({ message: "Failed to update recycle bin retention settings." });
  }
};

exports.purgeExpiredItems = purgeExpiredItems;

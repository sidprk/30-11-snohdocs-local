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


exports.createFolder = async (req, res) => {
  const { name, parentId, color } = req.body; // ✅ added color
  const userId = req.user.userId;
  let effectiveUserId = userId;
  let targetFolderOwnerId = userId;

  try {
    let parentPath = "";
    if (parentId && parentId !== 0) {
      const access = await getFolderUploadAccess(parentId, userId);
      if (!access.hasAccess) {
        return res.status(403).json({
          message: access.error || "You do not have permission to create a folder here.",
        });
      }
      effectiveUserId = access.folderOwnerId;
      targetFolderOwnerId = access.folderOwnerId;

      const [parentFolder] = await db.query(
        "SELECT path FROM folders WHERE id = ?",
        [parentId]
      );
      if (parentFolder.length === 0) {
        return res.status(400).json({ message: "Parent folder not found" });
      }
      parentPath = parentFolder[0].path;
    }

    const newPath = parentPath ? `${parentPath}/${name}` : name;

    // ✅ check if folder already exists
    const [existing] = await db.query(
      "SELECT id FROM folders WHERE path = ? AND user_id = ? AND is_deleted = 0",
      [newPath, effectiveUserId]
    );
    if (existing.length > 0) {
      return res.status(400).json({ message: "Folder already exists" });
    }

    // ✅ insert new folder with color (default = golden yellow)
    const [result] = await db.query(
      "INSERT INTO folders (name, path, user_id, parent_id, color) VALUES (?, ?, ?, ?, ?)",
      [name, newPath, effectiveUserId, parentId || null, color || "#FFD700"]
    );

    if (parentId && parentId !== 0) {
      await propagateSharingToChild(result.insertId, "folder", parentId);
    }

    // 🔥 ACTIVITY LOG (CREATE FOLDER)
    logActivity({
      userId: userId,
      module: MODULES.FOLDER,
      action: ACTIONS.CREATE,
      entityType: "folder",
      entityId: result.insertId,
      description: `Created folder ${name} in ${parentPath || "root"}`,
      newValue: {
        folder_name: name,
        path: newPath,
        parent_id: parentId || null,
        color: color || "#FFD700"
      },
      req
    });

    if (targetFolderOwnerId !== userId) {
      try {
        const uploaderName = req.user.firstname || req.user.email || "A team member";
        await createNotification({
          user_id: targetFolderOwnerId,
          event_type: "FOLDER_CREATED",
          reference_id: result.insertId,
          reference_table: "folders",
          title: "New Folder in Shared Folder",
          message: `${uploaderName} created folder "${name}" in your shared folder`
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
      message: "Folder created successfully",
      folder: {
        id: result.insertId,
        name,
        path: newPath,
        parent_id: parentId || 0,
        color: color || "#FFD700",
      },
    });
  } catch (err) {
    console.error("Error creating folder:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.renameFolder = async (req, res) => {
  const { folderId, newName } = req.body;
  const userId = req.user.userId;

  try {
    const userRole = req.user.role;
    const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;

    // Get current folder details
    let folderQuery = "SELECT * FROM folders WHERE id = ?";
    let folderParams = [folderId];

    if (userRole !== "Super Admin" && !hasGeneralAccess) {
      folderQuery += " AND user_id = ?";
      folderParams.push(userId);
    }

    const [folder] = await db.query(folderQuery, folderParams);

    if (folder.length === 0)
      return res.status(404).json({ message: "Folder not found" });

    const oldPath = folder[0].path;
    const parentId = folder[0].parent_id;

    // Get parent path
    let parentPath = "";
    if (parentId && parentId !== 0) {
      const [parent] = await db.query(
        "SELECT path FROM folders WHERE id = ? AND user_id = ?",
        [parentId, userId]
      );
      if (parent.length > 0) parentPath = parent[0].path;
    }

    // Build new path
    const newPath = parentPath ? `${parentPath}/${newName}` : newName;

    // Update folder name + path
    await db.query(
      "UPDATE folders SET name = ?, path = ? WHERE id = ? AND user_id = ?",
      [newName, newPath, folderId, userId]
    );

    // Update paths of child folders (if any)
    await db.query(
      "UPDATE folders SET path = REPLACE(path, ?, ?) WHERE path LIKE ? AND user_id = ?",
      [oldPath + "/", newPath + "/", `${oldPath}/%`, userId]
    );

    // 🔥 ACTIVITY LOG (RENAME FOLDER)
    logActivity({
      userId: userId,
      module: MODULES.FOLDER,
      action: ACTIONS.UPDATE,
      entityType: "folder",
      entityId: folderId,
      description: `Renamed folder from ${folder[0].name} to ${newName}`,
      oldValue: {
        name: folder[0].name,
        path: oldPath
      },
      newValue: {
        name: newName,
        path: newPath
      },
      req
    });

    res.status(200).json({
      message: "Folder renamed successfully",
      folder: { id: folderId, name: newName, path: newPath },
    });
  } catch (err) {
    console.error("Error renaming folder:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.getFolders = async (req, res) => {
  const userId = req.user.userId;
  const parentFolderId = req.query.parentFolderId; // This will be 'null' or a string ID

  try {
    let query;
    let params;

    // Construct query to handle both root folders (parent_id IS NULL)
    // and subfolders (parent_id = ?)
    if (parentFolderId === "null" || !parentFolderId) {
      // Check for explicit 'null' string or undefined/null
      query = `SELECT id, name, parent_id FROM folders WHERE user_id = ? AND parent_id IS NULL AND is_deleted = 0 ORDER BY name ASC`;
      params = [userId];
    } else {
      query = `SELECT id, name, parent_id FROM folders WHERE user_id = ? AND parent_id = ? AND is_deleted = 0 ORDER BY name ASC`;
      params = [userId, parentFolderId];
    }

    const [folders] = await db.query(query, params);
    res.status(200).json(folders);
  } catch (err) {
    console.error("Error fetching folders:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Delete Folder with Cascade =================

exports.deleteFolderCascade = async (req, res) => {
  const folderId = req.params.id;
  const userId = req.user.userId;

  try {
    const userRole = req.user.role;

    // Recursive helper to delete folder + children
    const deleteFolderRecursive = async (id) => {
      // 1️⃣ Get all document IDs in this folder to soft-delete documents and versions
      let docSelectQuery = "SELECT id FROM documents WHERE folder_id = ?";
      let docSelectParams = [id];
      if (userRole !== "Super Admin") {
        docSelectQuery += " AND user_id = ?";
        docSelectParams.push(userId);
      }
      const [docs] = await db.query(docSelectQuery, docSelectParams);

      if (docs.length > 0) {
        const docIds = docs.map((d) => d.id);

        // Soft-delete documents
        await db.query(
          "UPDATE documents SET is_deleted = 1, deleted_at = NOW() WHERE id IN (?)",
          [docIds]
        );

        // Soft-delete versions of these documents
        await db.query(
          "UPDATE versions SET is_deleted = 1, deleted_at = NOW() WHERE document_id IN (?)",
          [docIds]
        );
      }

      // 2️⃣ Get all child folders
      let childQuery = "SELECT id FROM folders WHERE parent_id = ?";
      let childParams = [id];
      if (userRole !== "Super Admin") {
        childQuery += " AND user_id = ?";
        childParams.push(userId);
      }
      const [childFolders] = await db.query(childQuery, childParams);

      // 3️⃣ Recurse for each child folder
      for (const child of childFolders) {
        await deleteFolderRecursive(child.id);
      }

      // 4️⃣ Delete the folder itself (soft delete)
      let folderDelQuery = "UPDATE folders SET is_deleted = 1, deleted_at = NOW() WHERE id = ?";
      let folderDelParams = [id];
      if (userRole !== "Super Admin") {
        folderDelQuery += " AND user_id = ?";
        folderDelParams.push(userId);
      }
      await db.query(folderDelQuery, folderDelParams);
    };

    // Check folder exists
    let checkQuery = "SELECT id FROM folders WHERE id = ?";
    let checkParams = [folderId];
    if (userRole !== "Super Admin") {
      checkQuery += " AND user_id = ?";
      checkParams.push(userId);
    }
    const [rows] = await db.query(checkQuery, checkParams);

    if (rows.length === 0) {
      return res
        .status(404)
        .json({ message: "Folder not found or access denied" });
    }

    // Perform recursive deletion
    await deleteFolderRecursive(folderId);

    res.json({
      message: "Folder and all its child folders/files deleted successfully.",
    });
  } catch (err) {
    console.error("Cascade delete error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Soft Delete Folder with Cascade =================

exports.softDeleteFolderCascade = async (req, res) => {
  const folderId = req.params.id;
  const userId = req.user.userId;
  const userRole = req.user.role;
  const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;

  try {
    // Recursive helper to soft delete folder + children
    const softDeleteRecursive = async (id) => {
      // 1️⃣ Get all document IDs in this folder to soft-delete documents and versions
      let docSelectQuery = "SELECT id FROM documents WHERE folder_id = ?";
      let docSelectParams = [id];
      if (userRole !== "Super Admin" && !hasGeneralAccess) {
        docSelectQuery += " AND user_id = ?";
        docSelectParams.push(userId);
      }
      const [docs] = await db.query(docSelectQuery, docSelectParams);

      if (docs.length > 0) {
        const docIds = docs.map((d) => d.id);

        // Soft-delete documents
        await db.query(
          "UPDATE documents SET is_deleted = 1, deleted_at = NOW() WHERE id IN (?)",
          [docIds]
        );

        // Soft-delete versions of these documents
        await db.query(
          "UPDATE versions SET is_deleted = 1, deleted_at = NOW() WHERE document_id IN (?)",
          [docIds]
        );
      }

      // 2️⃣ Get all child folders
      let childQuery = "SELECT id FROM folders WHERE parent_id = ? AND is_deleted = 0";
      let childParams = [id];
      if (userRole !== "Super Admin" && !hasGeneralAccess) {
        childQuery += " AND user_id = ?";
        childParams.push(userId);
      }
      const [childFolders] = await db.query(childQuery, childParams);

      // 3️⃣ Recurse for each child folder
      for (const child of childFolders) {
        await softDeleteRecursive(child.id);
      }

      // 4️⃣ Soft delete this folder itself
      let fldDelQuery = "UPDATE folders SET is_deleted = 1, deleted_at = NOW() WHERE id = ?";
      let fldDelParams = [id];
      if (userRole !== "Super Admin" && !hasGeneralAccess) {
        fldDelQuery += " AND user_id = ?";
        fldDelParams.push(userId);
      }
      await db.query(fldDelQuery, fldDelParams);
    };

    // Check folder exists and not already deleted
    const [rows] = await db.query(
      "SELECT id FROM folders WHERE id = ? AND user_id = ? AND is_deleted = 0",
      [folderId, userId]
    );

    if (rows.length === 0) {
      return res
        .status(404)
        .json({ message: "Folder not found or already deleted" });
    }

    // Start recursive soft delete
    await softDeleteRecursive(folderId);

    res.json({
      message: "Folder and all its child folders/files moved to recycle bin.",
    });
  } catch (err) {
    console.error("Soft delete cascade error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

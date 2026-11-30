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


exports.fetchSharedDocument = async (req, res) => {
  const documentId = req.params.id;
  const userId = req.user.userId;

  try {
    const [sharedRows] = await db.query(
      `SELECT d.*, sd.expiry_date, sd.shared_by, sd.redaction_data, u.email as shared_by_email 
       FROM shared_documents sd
       JOIN documents d ON d.id = sd.document_id
       LEFT JOIN userstable u ON sd.shared_by = u.id
       WHERE (sd.document_id = ? OR sd.version_id = ?) 
         AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
         AND d.is_deleted = 0
       ORDER BY sd.id DESC LIMIT 1`,
      [documentId, documentId, userId, userId]
    );

    if (sharedRows.length === 0) {
      return res
        .status(403)
        .json({ message: "Access denied or file not shared." });
    }

    const document = sharedRows[0];

    // ✅ Expiry check (disable after 10 AM)
    if (document.expiry_date && new Date() >= new Date(document.expiry_date)) {
      return res
        .status(403)
        .json({ message: "Link expired. Preview disabled." });
    }

    const filePath = path.join(__dirname, "..", document.filepath);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: "File not found" });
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
        console.warn("Failed to parse redaction_data in fetchSharedDocument:", e.message);
      }
    }

    const sharerEmail = document.shared_by_email || (await resolveUserEmail(req));
    try {
      const { buffer, mime: outMime, filename: outFilename } = await getWatermarkedBuffer(
        filePath,
        document.filename,
        "", // Only confidential bottom text, no center watermark override
        { userEmail: sharerEmail, action: "SHARE", redactions: parsedRedactions }
      );
      res.setHeader("Content-Type", outMime);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${outFilename || document.filename}"`
      );
      return res.send(buffer);
    } catch (err) {
      console.error("Watermark error in fetchSharedDocument:", err);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${document.filename}"`
      );
      return res.sendFile(filePath);
    }
  } catch (err) {
    console.error("Error fetching shared document:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Soft Delete =================
// exports.softDeleteDocument = async (req, res) => {
//   const { id } = req.params;
//   const userId = req.user.userId;

//   try {
//     const [result] = await db.query(
//       "UPDATE documents SET is_deleted = 1 WHERE id = ? AND user_id = ?",
//       [id, userId]
//     );

//     if (result.affectedRows === 0) {
//       return res
//         .status(404)
//         .json({ message: "Document not found or access denied." });
//     }

//     res.json({ message: "Document moved to recycle bin." });
//   } catch (err) {
//     console.error("Soft delete error:", err);
//     res.status(500).json({ message: "Server error" });
//   }
// };

exports.shareDocument = async (req, res) => {
  console.log("📥 Incoming shareDocument request body:", req.body);

  let {
    documentId,
    documentIds,
    sharedTo,
    roles,
    expiryDate,
    isVersion,
    versionNumber,
    forceReshare,
    redactionData,
    redactions
  } = req.body;

  const sharedBy = req.user.userId;
  const userRole = req.user.role;
  const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;
  const sharedByName = req.user.firstname || "Someone";

  if (!Array.isArray(sharedTo) || sharedTo.length === 0) {
    return res.status(400).json({ message: "sharedTo is required" });
  }

  const isMultiple = Array.isArray(documentIds) && documentIds.length > 0;
  const isSingle = documentId && !isMultiple;

  let finalDocumentIds = [];

  if (isMultiple) finalDocumentIds = documentIds;
  else if (isSingle) finalDocumentIds = [documentId];
  else return res.status(400).json({ message: "Please provide document ID(s)." });

  try {
    let directUsers = [];
    let groupTargets = [];

    /* ✅ SEPARATE DIRECT USERS + GROUPS */
    for (let i = 0; i < sharedTo.length; i++) {
      const recipient = sharedTo[i];
      const role = roles?.[i] || "Viewer";

      if (!recipient.type || recipient.type === "user") {
        if (recipient.id !== sharedBy && !directUsers.some(u => u.id === recipient.id)) {
          directUsers.push({ id: recipient.id, role });
        }
      } else if (recipient.type === "group") {
        if (!groupTargets.some(g => g.id === recipient.id)) {
          groupTargets.push({ id: recipient.id, role });
        }
      }
    }

    if (!directUsers.length && !groupTargets.length) {
      return res.status(400).json({ message: "No valid recipients found." });
    }

    /* ✅ RESOLVE ALL IDS (VERSIONS -> PARENT DOCUMENTS) */
    const resolvedDocIdMap = {};
    let lookupIds = [];
    for (const id of finalDocumentIds) {
      const [vRows] = await db.query(
        "SELECT document_id FROM versions WHERE id = ?",
        [id]
      );
      if (vRows.length > 0) {
        resolvedDocIdMap[id] = vRows[0].document_id;
        lookupIds.push(vRows[0].document_id);
      } else {
        resolvedDocIdMap[id] = id;
        lookupIds.push(id);
      }
    }
    lookupIds = [...new Set(lookupIds)];

    /* ✅ EXCLUDE DOCUMENT OWNERS - CANNOT SHARE TO OWNER */
    const [docOwners] = await db.query(
      "SELECT DISTINCT user_id FROM documents WHERE id IN (?)",
      [lookupIds]
    );
    const docOwnerIds = new Set(docOwners.map(d => Number(d.user_id)).filter(Boolean));
    directUsers = directUsers.filter(u => !docOwnerIds.has(Number(u.id)));

    if (!directUsers.length && !groupTargets.length) {
      return res.status(400).json({ message: "Cannot share document with its owner." });
    }

    /* ✅ BATCH DUPLICATE CHECK */
    if (!forceReshare) {
      const dupConditions = [];
      const dupParams = [lookupIds];

      if (directUsers.length > 0) {
        dupConditions.push("(s.shared_to IN (?) AND s.group_id IS NULL)");
        dupParams.push(directUsers.map(u => u.id));
      }
      if (groupTargets.length > 0) {
        dupConditions.push("s.group_id IN (?)");
        dupParams.push(groupTargets.map(g => g.id));
      }

      if (dupConditions.length > 0) {
        const [existingShares] = await db.query(
          `SELECT s.document_id, s.shared_to, s.group_id, u.firstname, ug.name as group_name, d.filename 
           FROM shared_documents s
           LEFT JOIN userstable u ON s.shared_to = u.id
           LEFT JOIN user_groups ug ON s.group_id = ug.id
           JOIN documents d ON s.document_id = d.id
           WHERE s.document_id IN (?) AND (${dupConditions.join(" OR ")})`,
          dupParams
        );

        if (existingShares.length) {
          return res.status(409).json({
            message: "Duplicate share detected",
            duplicates: existingShares.map(s => ({
              id: s.shared_to || s.group_id,
              firstname: s.group_id ? `Team: ${s.group_name}` : s.firstname
            })),
            fileName: existingShares[0].filename
          });
        }
      }
    }

    const formattedExpiry = expiryDate ? new Date(expiryDate) : null;

    /* ✅ RESOLVE DOCUMENT NAMES ONCE */
    const [documents] = await db.query(
      `SELECT id, filename FROM documents WHERE id IN (?)`,
      [lookupIds]
    );

    const filenameMap = {};
    documents.forEach(d => filenameMap[d.id] = d.filename);
    finalDocumentIds.forEach(id => {
      const realId = resolvedDocIdMap[id];
      if (realId && filenameMap[realId]) {
        filenameMap[id] = filenameMap[realId];
      }
    });

    /* ✅ INSERT SHARES */
    for (const docId of finalDocumentIds) {

      let documentId = resolvedDocIdMap[docId] || docId;
      let versionId = null;

      // Always share the parent document itself (version_id = null)
      // This grants access to the document and its full version history without creating duplicate version rows
      let versionIds = [null];

      let realDocumentId = documentId;

      const [doc] = await db.query(
        "SELECT id, isVersion FROM documents WHERE id = ?",
        [documentId]
      );

      if (doc.length) {
        if (doc[0].isVersion === 1) {
          const [ver] = await db.query(
            "SELECT document_id FROM versions WHERE id = ?",
            [documentId]
          );

          if (ver.length) {
            realDocumentId = ver[0].document_id;
          }
        }
      } else {
        const [ver] = await db.query(
          "SELECT document_id FROM versions WHERE id = ?",
          [documentId]
        );

        if (ver.length) {
          realDocumentId = ver[0].document_id;
        }
      }

      const values = [];
      const effectiveRedactions = (redactionData || redactions)
        ? (typeof (redactionData || redactions) === "string" ? (redactionData || redactions) : JSON.stringify(redactionData || redactions))
        : null;

      for (const vId of versionIds) {
        for (const u of directUsers) {
          values.push([
            realDocumentId,
            vId,
            sharedBy,
            u.id,
            u.role,
            formattedExpiry,
            effectiveRedactions,
            null
          ]);
        }
        for (const g of groupTargets) {
          values.push([
            realDocumentId,
            vId,
            sharedBy,
            null,
            g.role,
            formattedExpiry,
            effectiveRedactions,
            g.id
          ]);
        }
      }

      // Clean up previous active shares for these targets and document to prevent stale duplicates
      const targetUserIds = directUsers.map((u) => u.id).filter(Boolean);
      if (targetUserIds.length > 0) {
        await db.query(
          `DELETE FROM shared_documents 
           WHERE document_id = ? AND shared_to IN (?)`,
          [realDocumentId, targetUserIds]
        );
      }
      const targetGroupIds = groupTargets.map((g) => g.id).filter(Boolean);
      if (targetGroupIds.length > 0) {
        await db.query(
          `DELETE FROM shared_documents 
           WHERE document_id = ? AND group_id IN (?)`,
          [realDocumentId, targetGroupIds]
        );
      }

      if (values.length > 0) {
        await db.query(
          `INSERT INTO shared_documents
          (document_id, version_id, shared_by, shared_to, role, expiry_date, redaction_data, group_id)
          VALUES ?`,
          [values]
        );
      }
    }


    /* ✅ NOTIFICATIONS */
    const label =
      finalDocumentIds.length === 1
        ? `document "${filenameMap[finalDocumentIds[0]]}"`
        : `${finalDocumentIds.length} documents`;

    for (const u of directUsers) {
      await createNotification({
        user_id: u.id,
        event_type: isVersion ? "VERSION_SHARED" : "DOCUMENT_SHARED",
        reference_id: finalDocumentIds[0],
        reference_table: "documents",
        title: "New Share",
        message: `${sharedByName} shared ${label} with you`
      });
    }

    let groupMembersList = [];
    if (groupTargets.length > 0) {
      const [gMembers] = await db.query(
        `SELECT gm.user_id, ug.name as group_name 
         FROM group_members gm 
         JOIN user_groups ug ON gm.group_id = ug.id 
         WHERE gm.group_id IN (?)`,
        [groupTargets.map(g => g.id)]
      );
      groupMembersList = gMembers;
      for (const gm of gMembers) {
        if (gm.user_id !== sharedBy) {
          await createNotification({
            user_id: gm.user_id,
            event_type: isVersion ? "VERSION_SHARED" : "DOCUMENT_SHARED",
            reference_id: finalDocumentIds[0],
            reference_table: "documents",
            title: "New Team Share",
            message: `${sharedByName} shared ${label} with your team "${gm.group_name}"`
          });
        }
      }
    }

    // 🔥 ACTIVITY LOG (SHARE DOCUMENT)
    const allTargetNames = [];
    if (directUsers.length > 0) {
      const [uRows] = await db.query(
        "SELECT COALESCE(CONCAT(firstname, ' ', lastname), email) as name FROM userstable WHERE id IN (?)",
        [directUsers.map(u => u.id)]
      );
      allTargetNames.push(...uRows.map(r => r.name));
    }
    if (groupTargets.length > 0) {
      const [gRows] = await db.query(
        "SELECT name FROM user_groups WHERE id IN (?)",
        [groupTargets.map(g => g.id)]
      );
      allTargetNames.push(...gRows.map(r => `Team: ${r.name}`));
    }
    const namesStr = allTargetNames.join(", ");

    for (const docId of finalDocumentIds) {
      logActivity({
        userId: sharedBy,
        module: MODULES.SHARE,
        action: ACTIONS.SHARE,
        entityType: isVersion ? "version" : "document",
        entityId: docId,
        description: `Shared document ${filenameMap[docId]} with ${namesStr}`,
        newValue: {
          recipient_names: namesStr,
          roles: [...directUsers.map(u => u.role), ...groupTargets.map(g => g.role)],
          expiry: formattedExpiry
        },
        req
      });
    }

    if (finalDocumentIds.length > 0) {
      await db.query(`UPDATE documents SET updated_at = NOW() WHERE id IN (?)`, [finalDocumentIds]);
      try {
        await db.query(`UPDATE documents SET updated_at = NOW() WHERE id IN (SELECT document_id FROM document_versions WHERE id IN (?))`, [finalDocumentIds]);
        await db.query(`UPDATE document_versions SET updated_at = NOW() WHERE id IN (?) OR document_id IN (?)`, [finalDocumentIds, finalDocumentIds]);
      } catch (verErr) {
        // Ignore if document_versions table doesn't exist
      }
    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
      }
    } catch (e) {
      console.log("Socket emit skipped in shareDocument:", e.message);
    }

    return res.json({
      message: "Document shared successfully",
      count: finalDocumentIds.length
    });

  } catch (err) {
    console.error("🔥 Unexpected error in shareDocument:", err);
    return res.status(500).json({ message: "Server error" });
  }
};


// ================= Get Documents Shared To Me =================

exports.getSharedToMe = async (req, res) => {
  const userId = req.user.userId;

  try {
    const [rows] = await db.query(
      `SELECT d.id,
              d.filename,
              d.mimetype,
              d.size,
              d.upload_date,
              COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS shared_by,
              u.email AS shared_by_email,
              s.role
       FROM shared_documents s
       JOIN documents d ON s.document_id = d.id
       JOIN userstable u ON s.shared_by = u.id
       WHERE ((s.group_id IS NULL AND s.shared_to = ?) OR (s.group_id IS NOT NULL AND s.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
         AND s.shared_by != ?
         AND d.user_id != ?
       ORDER BY d.upload_date DESC`,
      [userId, userId, userId, userId]
    );

    res.json(rows);
  } catch (err) {
    console.error("Get shared docs error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Share Folder ========================


exports.shareFolder = async (req, res) => {
  let { folderId, folderIds, sharedTo, roles } = req.body;
  const sharedBy = req.user.userId;
  const userRole = req.user.role;
  const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;

  console.log("\n================ SHARE FOLDER START ================");

  const isMultiple = Array.isArray(folderIds) && folderIds.length > 0;
  const isSingle = folderId && !isMultiple;

  let finalFolderIds = [];

  if (isMultiple) finalFolderIds = folderIds;
  else if (isSingle) finalFolderIds = [folderId];
  else return res.status(400).json({ message: "Please provide folder ID(s)." });

  if (!Array.isArray(sharedTo) || !sharedTo.length)
    return res.status(400).json({ message: "sharedTo required." });

  try {
    /* ✅ SEPARATE DIRECT USERS + GROUPS */
    let directUsers = [];
    let groupTargets = [];

    for (let i = 0; i < sharedTo.length; i++) {
      const recipient = sharedTo[i];
      const role = roles?.[i] || "Viewer";

      if (!recipient.type || recipient.type === "user") {
        if (recipient.id !== sharedBy && !directUsers.some(u => u.id === recipient.id)) {
          directUsers.push({ id: recipient.id, role });
        }
      } else if (recipient.type === "group") {
        if (!groupTargets.some(g => g.id === recipient.id)) {
          groupTargets.push({ id: recipient.id, role });
        }
      }
    }

    if (!directUsers.length && !groupTargets.length)
      return res.status(400).json({ message: "No valid recipients found." });

    /* ✅ RESOLVE FULL TREE */
    const getAllSubfolders = async (parentId) => {
      const [children] = await db.query(
        "SELECT id FROM folders WHERE parent_id=? AND is_deleted=0",
        [parentId]
      );

      let ids = [parentId];

      for (const child of children) {
        const nested = await getAllSubfolders(child.id);
        ids.push(...nested);
      }

      return ids;
    };

    let allFolderIds = [];

    for (const fId of finalFolderIds) {
      const sub = await getAllSubfolders(fId);
      allFolderIds.push(...sub);
    }

    allFolderIds = [...new Set(allFolderIds)];

    /* ✅ EXCLUDE FOLDER OWNERS - CANNOT SHARE TO OWNER */
    const [folderOwners] = await db.query(
      "SELECT DISTINCT user_id FROM folders WHERE id IN (?)",
      [allFolderIds]
    );
    const folderOwnerIds = new Set(folderOwners.map(f => Number(f.user_id)).filter(Boolean));
    directUsers = directUsers.filter(u => !folderOwnerIds.has(Number(u.id)));

    if (!directUsers.length && !groupTargets.length) {
      return res.status(400).json({ message: "Cannot share folder with its owner." });
    }

    console.log("📦 Total folders:", allFolderIds.length);

    /* ✅ INSERT shared_folders (clean previous matching entries first) */
    const folderValues = [];

    for (const fid of allFolderIds) {
      for (const u of directUsers) {
        folderValues.push([fid, sharedBy, u.id, u.role, null]);
      }
      for (const g of groupTargets) {
        folderValues.push([fid, sharedBy, null, g.role, g.id]);
      }
    }

    if (folderValues.length) {
      if (directUsers.length > 0) {
        await db.query(
          `DELETE FROM shared_folders WHERE folder_id IN (?) AND shared_by = ? AND shared_to IN (?)`,
          [allFolderIds, sharedBy, directUsers.map(u => u.id)]
        );
      }
      if (groupTargets.length > 0) {
        await db.query(
          `DELETE FROM shared_folders WHERE folder_id IN (?) AND shared_by = ? AND group_id IN (?)`,
          [allFolderIds, sharedBy, groupTargets.map(g => g.id)]
        );
      }
      await db.query(
        `INSERT INTO shared_folders (folder_id, shared_by, shared_to, role, group_id)
         VALUES ?`,
        [folderValues]
      );
    }

    /* ✅ RESOLVE DOCUMENTS */
    const [docs] = await db.query(
      `SELECT id FROM documents
       WHERE folder_id IN (?) AND is_deleted=0`,
      [allFolderIds]
    );

    const allDocumentIds = docs.map(d => d.id);

    console.log("📄 Documents:", allDocumentIds.length);

    if (allDocumentIds.length) {
      const documentValues = [];

      for (const docId of allDocumentIds) {
        for (const u of directUsers) {
          documentValues.push([
            docId,
            null,
            sharedBy,
            u.id,
            u.role,
            null,
            null
          ]);
        }
        for (const g of groupTargets) {
          documentValues.push([
            docId,
            null,
            sharedBy,
            null,
            g.role,
            null,
            g.id
          ]);
        }
      }

      if (directUsers.length > 0) {
        await db.query(
          `DELETE FROM shared_documents WHERE document_id IN (?) AND shared_by = ? AND shared_to IN (?)`,
          [allDocumentIds, sharedBy, directUsers.map(u => u.id)]
        );
      }
      if (groupTargets.length > 0) {
        await db.query(
          `DELETE FROM shared_documents WHERE document_id IN (?) AND shared_by = ? AND group_id IN (?)`,
          [allDocumentIds, sharedBy, groupTargets.map(g => g.id)]
        );
      }

      await db.query(
        `INSERT INTO shared_documents
         (document_id, version_id, shared_by, shared_to, role, expiry_date, group_id)
         VALUES ?`,
        [documentValues]
      );
    }

    /* ✅ NOTIFICATIONS */
    const sharedByName = req.user.firstname || "Someone";

    const [folderRows] = await db.query(
      "SELECT name FROM folders WHERE id IN (?)",
      [finalFolderIds]
    );

    const label =
      finalFolderIds.length === 1
        ? `folder "${folderRows[0]?.name}"`
        : `${finalFolderIds.length} folders`;

    for (const u of directUsers) {
      await createNotification({
        user_id: u.id,
        event_type: "FOLDER_SHARED",
        reference_id: finalFolderIds[0],
        reference_table: "folders",
        title: "New Share",
        message: `${sharedByName} shared ${label} with you`
      });
    }

    let groupMembersList = [];
    if (groupTargets.length > 0) {
      const [gMembers] = await db.query(
        `SELECT gm.user_id, ug.name as group_name 
         FROM group_members gm 
         JOIN user_groups ug ON gm.group_id = ug.id 
         WHERE gm.group_id IN (?)`,
        [groupTargets.map(g => g.id)]
      );
      groupMembersList = gMembers;
      for (const gm of gMembers) {
        if (gm.user_id !== sharedBy) {
          await createNotification({
            user_id: gm.user_id,
            event_type: "FOLDER_SHARED",
            reference_id: finalFolderIds[0],
            reference_table: "folders",
            title: "New Team Share",
            message: `${sharedByName} shared ${label} with your team "${gm.group_name}"`
          });
        }
      }
    }

    console.log("================ SHARE FOLDER END ================\n");
    // 🔥 ACTIVITY LOG (SHARE FOLDER)
    const allTargetNames = [];
    if (directUsers.length > 0) {
      const [uRows] = await db.query(
        "SELECT COALESCE(CONCAT(firstname, ' ', lastname), email) as name FROM userstable WHERE id IN (?)",
        [directUsers.map(u => u.id)]
      );
      allTargetNames.push(...uRows.map(r => r.name));
    }
    if (groupTargets.length > 0) {
      const [gRows] = await db.query(
        "SELECT name FROM user_groups WHERE id IN (?)",
        [groupTargets.map(g => g.id)]
      );
      allTargetNames.push(...gRows.map(r => `Team: ${r.name}`));
    }
    const namesStr = allTargetNames.join(", ");

    const [foldersData] = await db.query(
      "SELECT id, name FROM folders WHERE id IN (?)",
      [finalFolderIds]
    );
    const folderNamesMap = {};
    foldersData.forEach(f => folderNamesMap[f.id] = f.name);

    for (const fId of finalFolderIds) {
      logActivity({
        userId: sharedBy,
        module: MODULES.SHARE,
        action: ACTIONS.SHARE,
        entityType: "folder",
        entityId: fId,
        description: `Shared folder ${folderNamesMap[fId]} with ${namesStr}`,
        newValue: {
          recipient_names: namesStr,
          roles: [...directUsers.map(u => u.role), ...groupTargets.map(g => g.role)]
        },
        req
      });
    }

    if (allFolderIds.length > 0) {
      await db.query(`UPDATE folders SET updated_at = NOW() WHERE id IN (?)`, [allFolderIds]);
    }
    if (allDocumentIds.length > 0) {
      await db.query(`UPDATE documents SET updated_at = NOW() WHERE id IN (?)`, [allDocumentIds]);
    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
      }
    } catch (e) {
      console.log("Socket emit skipped in shareFolder:", e.message);
    }

    res.json({
      message: "Folder shared successfully",
      foldersShared: allFolderIds.length,
      documentsShared: allDocumentIds.length
    });

  } catch (err) {
    console.error("❌ SHARE ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.getSharedToMeFolders = async (req, res) => {
  const userId = req.user.userId;
  const { folderId } = req.params;

  try {
    let query;
    let params;
    let parentRole = 'Viewer';

    if (folderId) {
      // Find parent folder shared role
      const [parentSf] = await db.query(
        `SELECT sf.role, sf.shared_at, sf.group_id, ug.name AS group_name,
                COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_by
         FROM shared_folders sf
         JOIN folders f ON sf.folder_id = f.id
         LEFT JOIN userstable u ON sf.shared_by = u.id
         LEFT JOIN user_groups ug ON sf.group_id = ug.id
         WHERE ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
           AND (f.id = ? OR EXISTS (
             SELECT 1 FROM folders cur WHERE cur.id = ? AND (cur.path LIKE CONCAT(f.path, '/%') OR cur.path = f.path)
           ))
         ORDER BY 
           CASE sf.role
             WHEN 'Owner' THEN 3
             WHEN 'Editor' THEN 2
             WHEN 'Viewer' THEN 1
             ELSE 1
           END DESC
         LIMIT 1`,
        [userId, userId, folderId, folderId]
      );

      parentRole = parentSf.length > 0 ? (parentSf[0].role || 'Viewer') : 'Viewer';
      const parentGroupId = parentSf.length > 0 ? parentSf[0].group_id : null;
      const parentGroupName = parentSf.length > 0 ? parentSf[0].group_name : null;

      // Specific folder ke andar ke children (owned ya shared)
      query = `
        SELECT 
          f.*,
          COALESCE(
            (
              SELECT sf2.role
              FROM shared_folders sf2
              WHERE sf2.folder_id = f.id
                AND ((sf2.group_id IS NULL AND sf2.shared_to = ?) OR (sf2.group_id IS NOT NULL AND sf2.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
              ORDER BY 
                CASE sf2.role
                  WHEN 'Owner' THEN 3
                  WHEN 'Editor' THEN 2
                  WHEN 'Viewer' THEN 1
                END DESC
              LIMIT 1
            ),
            ?
          ) AS role,
          (
            SELECT sf2.shared_at
            FROM shared_folders sf2
            WHERE sf2.folder_id = f.id
              AND ((sf2.group_id IS NULL AND sf2.shared_to = ?) OR (sf2.group_id IS NOT NULL AND sf2.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
            ORDER BY sf2.shared_at DESC
            LIMIT 1
          ) AS shared_date,
          COALESCE(
            (
              SELECT sf2.group_id
              FROM shared_folders sf2
              WHERE sf2.folder_id = f.id
                AND ((sf2.group_id IS NULL AND sf2.shared_to = ?) OR (sf2.group_id IS NOT NULL AND sf2.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
              ORDER BY sf2.shared_at DESC
              LIMIT 1
            ),
            ?
          ) AS group_id,
          COALESCE(
            (
              SELECT ug2.name
              FROM shared_folders sf2
              LEFT JOIN user_groups ug2 ON sf2.group_id = ug2.id
              WHERE sf2.folder_id = f.id
                AND ((sf2.group_id IS NULL AND sf2.shared_to = ?) OR (sf2.group_id IS NOT NULL AND sf2.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
              ORDER BY sf2.shared_at DESC
              LIMIT 1
            ),
            ?
          ) AS group_name,
          (
            SELECT COUNT(*) FROM folders c
            WHERE c.parent_id = f.id AND c.is_deleted = 0
          ) +
          (
            SELECT COUNT(*) FROM documents d
            WHERE d.folder_id = f.id AND d.is_deleted = 0
          ) AS item_count,
          (
            SELECT IFNULL(SUM(d.size), 0)
            FROM documents d
            JOIN folders sub ON d.folder_id = sub.id
            WHERE sub.path LIKE CONCAT(f.path, '%')
              AND d.is_deleted = 0
          ) AS folder_size,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS shared_by
        FROM folders f
        LEFT JOIN userstable u ON f.user_id = u.id
        WHERE f.parent_id = ?
          AND f.is_deleted = 0
        ORDER BY f.name
      `;
      params = [userId, userId, parentRole, userId, userId, userId, userId, parentGroupId, userId, userId, parentGroupName, folderId];
    } else {
      // Root level – saare folders jo user ke saath share kiye gaye hain (directly ya via group)
      query = `
        SELECT 
          sf.id AS shared_id,
          f.*,
          sf.role AS role,
          sf.shared_at AS shared_date,
          sf.group_id,
          ug.name AS group_name,
          (
            SELECT IFNULL(SUM(d.size), 0)
            FROM documents d
            JOIN folders sub ON d.folder_id = sub.id
            WHERE sub.path LIKE CONCAT(f.path, '%')
              AND d.is_deleted = 0
          ) AS folder_size,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS shared_by

        FROM shared_folders sf
        JOIN folders f ON sf.folder_id = f.id
        LEFT JOIN userstable u ON sf.shared_by = u.id
        LEFT JOIN user_groups ug ON sf.group_id = ug.id

        WHERE f.is_deleted = 0
          AND ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
          AND sf.shared_by != ?
          AND f.user_id != ?

        /* ✅ REMOVE children of shared folders */
          AND NOT EXISTS (
            SELECT 1
            FROM folders parent
            JOIN shared_folders sfp 
              ON sfp.folder_id = parent.id
            WHERE ((sfp.group_id IS NULL AND sfp.shared_to = ?) OR (sfp.group_id IS NOT NULL AND sfp.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
              AND f.path LIKE CONCAT(parent.path, '/%')
          )

        ORDER BY f.name
      `;

      params = [userId, userId, userId, userId, userId, userId];
    }

    const [rows] = await db.query(query, params);
    if (folderId) {
      return res.json({
        folders: rows,
        currentFolderRole: parentRole,
        canUpload: String(parentRole).trim().toLowerCase() === "owner"
      });
    }
    res.json(rows);
  } catch (err) {
    console.error("❌ getSharedToMeFolders error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.getSharedToMeFiles = async (req, res) => {
  const userId = req.user.userId;
  const { folderId } = req.params;

  console.log("🔹 [START] getSharedToMeFiles");
  console.log("👤 userId:", userId);
  console.log("📁 folderId:", folderId);

  try {
    let query, params;
    let parentRole = 'Viewer';

    if (folderId) {
      console.log("📂 Folder mode");

      // Find parent folder shared role
      const [parentSf] = await db.query(
        `SELECT sf.id AS shared_id, sf.role, sf.shared_at, sf.group_id, ug.name AS group_name,
                COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_by
         FROM shared_folders sf
         JOIN folders f ON sf.folder_id = f.id
         LEFT JOIN userstable u ON sf.shared_by = u.id
         LEFT JOIN user_groups ug ON sf.group_id = ug.id
         WHERE ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
           AND (f.id = ? OR EXISTS (
             SELECT 1 FROM folders cur WHERE cur.id = ? AND (cur.path LIKE CONCAT(f.path, '/%') OR cur.path = f.path)
           ))
         ORDER BY 
           CASE sf.role
             WHEN 'Owner' THEN 3
             WHEN 'Editor' THEN 2
             WHEN 'Viewer' THEN 1
             ELSE 1
           END DESC
         LIMIT 1`,
        [userId, userId, folderId, folderId]
      );

      parentRole = parentSf.length > 0 ? (parentSf[0].role || 'Viewer') : 'Viewer';
      const parentSharedBy = parentSf.length > 0 ? parentSf[0].shared_by : null;
      const parentGroupId = parentSf.length > 0 ? parentSf[0].group_id : null;
      const parentGroupName = parentSf.length > 0 ? parentSf[0].group_name : null;
      const parentSharedId = parentSf.length > 0 ? parentSf[0].shared_id : null;

      /* ✅ LOG FOLDER OPEN FOR VIEW STATUS */
      await db.query(
        `INSERT INTO shared_folder_open_logs (folder_id, opened_by) VALUES (?, ?)`,
        [folderId, userId]
      ).catch(err => console.error("Error logging folder open:", err));

      query = `
        -- ORIGINAL FILES (IN FOLDER)
        SELECT DISTINCT 
          COALESCE(sd.id, ?) AS shared_id,
          d.id,
          d.filename,
          d.filepath,
          d.size,
          d.mimetype,
          COALESCE(sd.shared_at, d.upload_date) AS shared_date,
          COALESCE(CONCAT(u_sd.firstname, ' ', u_sd.lastname), u_sd.email, CONCAT(u_doc.firstname, ' ', u_doc.lastname), u_doc.email, ?) AS shared_by,
          COALESCE(sd.role, ?) AS role,
          COALESCE(sd.group_id, ?) AS group_id,
          COALESCE(ug.name, ?) AS group_name,
          'original' AS file_type,
          NULL AS version_number,
          d.id AS document_id
        FROM documents d
        LEFT JOIN shared_documents sd ON sd.document_id = d.id AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
        LEFT JOIN userstable u_sd ON sd.shared_by = u_sd.id
        LEFT JOIN userstable u_doc ON d.user_id = u_doc.id
        LEFT JOIN user_groups ug ON sd.group_id = ug.id
        WHERE d.folder_id = ?
        AND d.is_deleted = 0

        ORDER BY d.filename
      `;

      params = [parentSharedId, parentSharedBy, parentRole, parentGroupId, parentGroupName, userId, userId, folderId];

    } else {
      console.log("🌍 Root mode");

      query = `
        -- DIRECTLY SHARED ORIGINAL FILES ONLY
        SELECT DISTINCT 
          sd.id AS shared_id,
          d.id,
          d.filename,
          d.filepath,
          d.size,
          d.mimetype,
          COALESCE(sd.shared_at, d.upload_date) AS shared_date,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS shared_by,
          sd.role,
          sd.group_id,
          ug.name AS group_name,
          'original' AS file_type,
          NULL AS version_number,
          d.id AS document_id
        FROM shared_documents sd
        JOIN documents d ON sd.document_id = d.id
        JOIN userstable u ON sd.shared_by = u.id
        LEFT JOIN user_groups ug ON sd.group_id = ug.id
        WHERE ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
        AND sd.shared_by != ?
        AND d.user_id != ?
        AND sd.version_id IS NULL
        AND d.is_deleted = 0
        AND NOT EXISTS (
          SELECT 1
          FROM folders f
          JOIN shared_folders sf ON sf.folder_id = f.id
          WHERE f.id = d.folder_id
          AND ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
          AND sf.shared_by != ?
        )

        UNION ALL

        -- DIRECTLY SHARED VERSION FILES ONLY (ONLY IF PARENT DOCUMENT IS NOT ALREADY SHARED DIRECTLY)
        SELECT DISTINCT 
          sd.id AS shared_id,
          v.id,
          v.filename,
          v.filepath,
          v.size,
          v.file_type AS mimetype,
          COALESCE(sd.shared_at, v.upload_date) AS shared_date,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS shared_by,
          sd.role,
          sd.group_id,
          ug.name AS group_name,
          'version' AS file_type,
          v.version_number,
          v.document_id
        FROM shared_documents sd
        JOIN versions v ON sd.version_id = v.id
        JOIN userstable u ON sd.shared_by = u.id
        LEFT JOIN user_groups ug ON sd.group_id = ug.id
        WHERE ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
        AND sd.shared_by != ?
        AND v.uploaded_by != ?
        AND v.is_deleted = 0
        AND NOT EXISTS (
          SELECT 1
          FROM documents d
          JOIN folders f ON d.folder_id = f.id
          JOIN shared_folders sf ON sf.folder_id = f.id
          WHERE d.id = v.document_id
          AND ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
          AND sf.shared_by != ?
        )
        AND NOT EXISTS (
          SELECT 1
          FROM shared_documents sd2
          WHERE sd2.document_id = v.document_id
          AND sd2.version_id IS NULL
          AND ((sd2.group_id IS NULL AND sd2.shared_to = ?) OR (sd2.group_id IS NOT NULL AND sd2.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
          AND sd2.shared_by != ?
        )

        ORDER BY filename
      `;

      params = [
        userId, userId, userId, userId, userId, userId, userId,
        userId, userId, userId, userId, userId, userId, userId, userId, userId, userId
      ];
    }

    const [rows] = await db.query(query, params);

    // Deduplicate files by document ID keeping the latest shared entry (highest shared_id)
    const fileMap = new Map();
    for (const file of rows) {
      const key = `${file.file_type || 'original'}_${file.id}`;
      if (!fileMap.has(key) || Number(file.shared_id) > Number(fileMap.get(key).shared_id)) {
        fileMap.set(key, file);
      }
    }
    const deduplicatedRows = Array.from(fileMap.values());

    console.log("✅ Files returned:", deduplicatedRows.length);
    if (folderId) {
      return res.json({
        files: deduplicatedRows,
        currentFolderRole: parentRole,
        canUpload: String(parentRole).trim().toLowerCase() === "owner"
      });
    }
    res.json(deduplicatedRows);

  } catch (err) {
    console.error("❌ getSharedToMeFiles ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

const handleSharing = async (req, res, table, foreignKey) => {
  const { sharedTo, roles } = req.body;
  const itemId = req.body.documentId || req.body.folderId; // Use a generic name
  const sharedBy = req.user.userId;

  if (!sharedTo || sharedTo.length === 0 || !roles || roles.length === 0) {
    return res.status(400).json({ message: "Invalid sharing parameters." });
  }

  // Determine the highest role to be assigned
  const roleHierarchy = { Owner: 3, Editor: 2, Viewer: 1 };
  let highestRole = "Viewer";
  for (const role of roles) {
    if (roleHierarchy[role] > roleHierarchy[highestRole]) {
      highestRole = role;
    }
  }

  try {
    let finalUsers = [];
    for (const target of sharedTo) {
      if (target.type === "user") {
        finalUsers.push(target.id);
      } else if (target.type === "group") {
        const [members] = await db.query(
          "SELECT user_id FROM group_members WHERE group_id=?",
          [target.id]
        );
        finalUsers.push(...members.map((m) => m.user_id));
      }
    }

    // Remove duplicates and the user sharing the item
    finalUsers = [...new Set(finalUsers.filter((id) => id !== sharedBy))];

    const values = finalUsers.map((userId) => [
      itemId,
      sharedBy,
      userId,
      highestRole,
    ]);

    if (values.length > 0) {
      await db.query(
        `INSERT INTO ${table} (${foreignKey}, shared_by, shared_to, role) VALUES ?
                 ON DUPLICATE KEY UPDATE role = VALUES(role)`,
        [values]
      );
    }

    res.json({ message: `${table.replace("_", " ")} shared successfully.` });
  } catch (err) {
    console.error(`Error sharing ${table}:`, err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Download Shared Document =================

exports.fetchSharedDocumentByUrl = async (req, res) => {
  const filename = req.params.filename;
  const userId = req.user.userId;

  try {
    const [sharedRows] = await db.query(
      `SELECT d.*, sd.expiry_date, sd.redaction_data 
       FROM shared_documents sd
       JOIN documents d ON d.id = sd.document_id
       WHERE d.filename = ? 
       AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
       AND d.is_deleted = 0`,
      [filename, userId, userId]
    );

    if (sharedRows.length === 0) {
      return res
        .status(403)
        .json({ message: "Access denied or file not shared." });
    }

    const document = sharedRows[0];

    // expiry check
    if (document.expiry_date && new Date() >= new Date(document.expiry_date)) {
      return res
        .status(403)
        .json({ message: "Link expired. Preview disabled." });
    }

    const filePath = path.join(__dirname, "..", document.filepath);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: "File not found" });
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
        console.warn("Failed to parse redaction_data in fetchSharedDocumentByUrl:", e.message);
      }
    }

    const userEmail = await resolveUserEmail(req);
    try {
      const { buffer, mime: outMime, filename: outFilename } = await getWatermarkedBuffer(
        filePath,
        document.filename,
        "", // Only confidential bottom text, no center watermark override
        { userEmail, action: "SHARE", redactions: parsedRedactions }
      );
      res.setHeader("Content-Type", outMime);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${outFilename || document.filename}"`
      );
      return res.send(buffer);
    } catch (err) {
      console.error("Watermark error in fetchSharedDocumentByUrl:", err);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${document.filename}"`
      );
      return res.sendFile(filePath);
    }
  } catch (err) {
    console.error("Error fetching shared doc by url:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.unshareDocument = async (req, res) => {
  const { documentId } = req.params;
  const userId = req.user.userId;
  const sharedByName = req.user.firstname || "Someone";

  try {

    /* ✅ GET RECIPIENTS BEFORE DELETE */
    const [recipients] = await db.query(
      `SELECT shared_to, group_id 
       FROM shared_documents 
       WHERE document_id = ? AND shared_by = ?`,
      [documentId, userId]
    );

    if (!recipients.length) {
      return res
        .status(404)
        .json({ message: "Shared document not found or access denied." });
    }

    /* ✅ GET DOCUMENT NAME */
    const [docs] = await db.query(
      "SELECT filename FROM documents WHERE id = ?",
      [documentId]
    );

    const filename = docs[0]?.filename || "document";

    /* ✅ DELETE SHARE */
    await db.query(
      "DELETE FROM shared_documents WHERE document_id = ? AND shared_by = ?",
      [documentId, userId]
    );

    /* ✅ SEND NOTIFICATIONS */
    const directUserIds = recipients.filter(r => r.shared_to).map(r => r.shared_to);
    const groupIds = recipients.filter(r => r.group_id).map(r => r.group_id);

    let allNotifyUsers = [...directUserIds];
    if (groupIds.length > 0) {
      const [gMembers] = await db.query(
        "SELECT user_id FROM group_members WHERE group_id IN (?)",
        [groupIds]
      );
      allNotifyUsers.push(...gMembers.map(m => m.user_id));
    }
    allNotifyUsers = [...new Set(allNotifyUsers.filter(id => id !== userId))];

    for (const uid of allNotifyUsers) {
      await createNotification({
        user_id: uid,
        event_type: "DOCUMENT_UNSHARED",
        reference_id: documentId,
        reference_table: "documents",
        title: "Share Removed",
        message: `${sharedByName} removed your access to document "${filename}"`
      });
    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
      }
    } catch (e) {
      console.log("Socket emit skipped in unshareDocument:", e.message);
    }

    // 🔥 ACTIVITY LOG (UNSHARE DOCUMENT)
    logActivity({
      userId: userId,
      module: MODULES.SHARE,
      action: ACTIONS.DELETE,
      entityType: "document",
      entityId: documentId,
      description: `Unshared document "${filename}" from ${recipients.length} target(s)`,
      oldValue: {
        document_id: documentId,
        recipients: recipients
      },
      newValue: {
        access_removed: true
      },
      req
    });

    res.json({ message: "Document unshared successfully." });

  } catch (err) {
    console.error("Unshare document error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Unshare Folder =================

exports.unshareFolder = async (req, res) => {
  const { folderId } = req.params;
  const userId = req.user.userId;
  const sharedByName = req.user.firstname || "Someone";

  try {

    /* ✅ GET ALL SUBFOLDERS (same as share logic) */
    const getAllSubfolders = async (parentId) => {
      const [children] = await db.query(
        "SELECT id FROM folders WHERE parent_id=? AND is_deleted=0",
        [parentId]
      );

      let ids = [parentId];

      for (const child of children) {
        const nested = await getAllSubfolders(child.id);
        ids.push(...nested);
      }

      return ids;
    };

    const allFolderIds = await getAllSubfolders(folderId);

    /* ✅ GET ALL DOCUMENTS */
    const [docs] = await db.query(
      `SELECT id FROM documents WHERE folder_id IN (?) AND is_deleted=0`,
      [allFolderIds]
    );

    const documentIds = docs.map(d => d.id);

    /* ✅ GET RECIPIENTS BEFORE DELETE */
    const [recipients] = await db.query(
      `SELECT shared_to, group_id 
       FROM shared_folders 
       WHERE folder_id IN (?) AND shared_by=?`,
      [allFolderIds, userId]
    );

    /* ✅ DELETE FOLDER SHARES */
    await db.query(
      `DELETE FROM shared_folders 
       WHERE folder_id IN (?) AND shared_by=?`,
      [allFolderIds, userId]
    );

    /* ✅ DELETE DOCUMENT SHARES */
    if (documentIds.length) {
      await db.query(
        `DELETE FROM shared_documents 
         WHERE document_id IN (?) AND shared_by=?`,
        [documentIds, userId]
      );
    }

    /* ✅ GET FOLDER NAME */
    const [folders] = await db.query(
      "SELECT name FROM folders WHERE id=?",
      [folderId]
    );

    const folderName = folders[0]?.name || "folder";

    /* ✅ SEND NOTIFICATIONS */
    const directUserIds = recipients.filter(r => r.shared_to).map(r => r.shared_to);
    const groupIds = recipients.filter(r => r.group_id).map(r => r.group_id);

    let allNotifyUsers = [...directUserIds];
    if (groupIds.length > 0) {
      const [gMembers] = await db.query(
        "SELECT user_id FROM group_members WHERE group_id IN (?)",
        [groupIds]
      );
      allNotifyUsers.push(...gMembers.map(m => m.user_id));
    }
    allNotifyUsers = [...new Set(allNotifyUsers.filter(id => id !== userId))];

    for (const uid of allNotifyUsers) {
      await createNotification({
        user_id: uid,
        event_type: "FOLDER_UNSHARED",
        reference_id: folderId,
        reference_table: "folders",
        title: "Share Removed",
        message: `${sharedByName} removed your access to folder "${folderName}"`
      });
    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
      }
    } catch (e) {
      console.log("Socket emit skipped in unshareFolder:", e.message);
    }

    // 🔥 ACTIVITY LOG (UNSHARE FOLDER)
    logActivity({
      userId: userId,
      module: MODULES.SHARE,
      action: ACTIONS.DELETE,
      entityType: "folder",
      entityId: folderId,
      description: `Unshared folder "${folderName}" from ${recipients.length} target(s)`,
      oldValue: {
        folder_id: folderId,
        total_folders: allFolderIds.length,
        total_documents: documentIds.length,
        recipients: recipients
      },
      newValue: {
        access_removed: true
      },
      req
    });

    res.json({
      message: "Folder and all contents unshared successfully"
    });

  } catch (err) {
    console.error("Unshare folder error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Get Shared Folder Contents By Me =================

exports.getSharedFolderContentsByMe = async (req, res) => {
  const { folderId } = req.params;
  const userId = req.user.userId;

  try {
    console.log(
      "🔹 [START] getSharedFolderContentsByMe - Folder ID:",
      folderId,
      "User ID:",
      userId
    );

    // Verify folder exists and user is owner or authorized
    const [folderCheck] = await db.query(
      `SELECT f.* 
       FROM folders f
       WHERE f.id = ? AND f.user_id = ?`,
      [folderId, userId]
    );

    if (folderCheck.length === 0) {
      return res
        .status(404)
        .json({ message: "Folder not found or access denied." });
    }

    const folder = folderCheck[0];

    // Get this folder's sharing info from shared_folders
    let [folderSharing] = await db.query(
      `SELECT 
        sf.role,
        sf.shared_at,
        sf.group_id,
        sf.shared_to,
        ug.name AS group_name,
        COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_to_name,
        COALESCE(u.email, ug.name) AS shared_to_email
       FROM shared_folders sf
       LEFT JOIN userstable u ON sf.shared_to = u.id
       LEFT JOIN user_groups ug ON sf.group_id = ug.id
       WHERE sf.folder_id = ? AND sf.shared_by = ?`,
      [folderId, userId]
    );

    // If this folder has no direct shared_folders entries, check if an ancestor folder was shared
    if (folderSharing.length === 0 && folder.path) {
      const [ancestorSharing] = await db.query(
        `SELECT 
          sf.role,
          sf.shared_at,
          sf.group_id,
          sf.shared_to,
          ug.name AS group_name,
          COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_to_name,
          COALESCE(u.email, ug.name) AS shared_to_email,
          sf.shared_to
         FROM shared_folders sf
         JOIN folders p ON sf.folder_id = p.id
         LEFT JOIN userstable u ON sf.shared_to = u.id
         LEFT JOIN user_groups ug ON sf.group_id = ug.id
         WHERE sf.shared_by = ? AND (? LIKE CONCAT(p.path, '/%') OR ? = p.path)`,
        [userId, folder.path, folder.path]
      );
      if (ancestorSharing.length > 0) {
        folderSharing = ancestorSharing;
      }
    }

    // Helper to format sharing list
    const formatSharingList = (sharingList = []) => {
      const shared_to_names = [];
      const shared_to_emails = [];
      const roles = [];
      const shared_to_groups = [];
      let is_team_share = false;
      let is_direct_share = false;

      sharingList.forEach((si) => {
        if (si.group_id || si.group_name) {
          is_team_share = true;
          if (si.group_name && !shared_to_groups.some((g) => g.name === si.group_name || (si.group_id && g.id === si.group_id))) {
            shared_to_groups.push({ id: si.group_id, name: si.group_name });
          }
        }
        if (si.shared_to_name && !shared_to_names.includes(si.shared_to_name)) {
          if (!si.group_id) is_direct_share = true;
          shared_to_names.push(si.shared_to_name);
        }
        if (si.shared_to_email && !shared_to_emails.includes(si.shared_to_email)) {
          shared_to_emails.push(si.shared_to_email);
        }
        if (si.role && !roles.includes(si.role)) {
          roles.push(si.role);
        }
      });

      return {
        shared_to_names,
        shared_to_emails,
        roles,
        shared_to_groups,
        is_team_share,
        is_direct_share,
        shared_to_count: shared_to_names.length + shared_to_groups.length,
        role: roles[0] || "Viewer",
        shared_at: sharingList[0]?.shared_at || null,
        group_id: shared_to_groups[0]?.id || null,
        group_name: shared_to_groups[0]?.name || null,
      };
    };

    // Get ALL subfolders (not deleted)
    const [subFolders] = await db.query(
      `SELECT f.*
       FROM folders f
       WHERE f.parent_id = ? AND f.user_id = ? AND f.is_deleted = 0
       ORDER BY f.name`,
      [folderId, userId]
    );

    // Get ALL files in this folder (not deleted)
    const [files] = await db.query(
      `SELECT d.*
       FROM documents d
       WHERE d.folder_id = ? AND d.user_id = ? AND d.is_deleted = 0
       ORDER BY d.filename`,
      [folderId, userId]
    );

    // Map subfolders with sharing details
    const foldersWithSharing = await Promise.all(
      subFolders.map(async (f) => {
        const [subSharing] = await db.query(
          `SELECT 
            sf.role,
            sf.shared_at,
            sf.group_id,
            sf.shared_to,
            ug.name AS group_name,
            COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_to_name,
            COALESCE(u.email, ug.name) AS shared_to_email
           FROM shared_folders sf
           LEFT JOIN userstable u ON sf.shared_to = u.id
           LEFT JOIN user_groups ug ON sf.group_id = ug.id
           WHERE sf.folder_id = ? AND sf.shared_by = ?`,
          [f.id, userId]
        );

        const effective = subSharing.length > 0 ? subSharing : folderSharing;
        const details = formatSharingList(effective);

        const [openLogs] = await db.query(
          `SELECT 
            (SELECT COUNT(*) FROM shared_folder_open_logs fol WHERE fol.folder_id = ?) AS total_open_count,
            (SELECT MAX(opened_at) FROM shared_folder_open_logs WHERE folder_id = ?) AS last_opened_at,
            (SELECT COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) 
             FROM shared_folder_open_logs fol 
             JOIN userstable u ON fol.opened_by = u.id 
             WHERE fol.folder_id = ? 
             ORDER BY fol.opened_at DESC LIMIT 1) AS last_opened_by_name`,
          [f.id, f.id, f.id]
        ).catch(() => [[{ total_open_count: 0 }]]);

        return {
          ...f,
          type: "folder",
          ...details,
          open_count: openLogs[0]?.total_open_count || 0,
          last_opened_at: openLogs[0]?.last_opened_at || null,
          last_opened_by_name: openLogs[0]?.last_opened_by_name || null,
        };
      })
    );

    // Map files with sharing details
    const filesWithSharing = await Promise.all(
      files.map(async (file) => {
        const [docSharing] = await db.query(
          `SELECT DISTINCT
            sd.role,
            sd.shared_at,
            sd.group_id,
            sd.shared_to,
            ug.name AS group_name,
            COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_to_name,
            COALESCE(u.email, ug.name) AS shared_to_email
           FROM shared_documents sd
           LEFT JOIN userstable u ON sd.shared_to = u.id
           LEFT JOIN user_groups ug ON sd.group_id = ug.id
           WHERE sd.document_id = ? AND sd.shared_by = ?`,
          [file.id, userId]
        );

        const effective = docSharing.length > 0 ? docSharing : folderSharing;
        const details = formatSharingList(effective);

        const [openLogs] = await db.query(
          `SELECT COUNT(*) AS total_open_count,
            MAX(opened_at) AS last_opened_at,
            (SELECT COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) 
             FROM shared_document_open_logs sol2 
             JOIN userstable u ON sol2.opened_by = u.id 
             WHERE sol2.document_id = ? 
             ORDER BY sol2.opened_at DESC LIMIT 1) AS last_opened_by_name
           FROM shared_document_open_logs
           WHERE document_id = ?`,
          [file.id, file.id]
        ).catch(() => [[{ total_open_count: 0 }]]);

        const totalOpen = openLogs[0]?.total_open_count || 0;

        return {
          ...file,
          type: "file",
          ...details,
          open_count: totalOpen,
          last_opened_at: openLogs[0]?.last_opened_at || null,
          last_opened_by_name: openLogs[0]?.last_opened_by_name || null,
        };
      })
    );

    const folderDetails = formatSharingList(folderSharing);

    console.log(
      "✅ Found - Folders:",
      foldersWithSharing.length,
      "Files:",
      filesWithSharing.length
    );

    res.json({
      folder: {
        id: folder.id,
        name: folder.name,
        path: folder.path,
        ...folderDetails,
      },
      folders: foldersWithSharing,
      files: filesWithSharing,
    });
  } catch (err) {
    console.error("❌ Get shared folder contents error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Get Shared Subfolders By Me =================

exports.getSharedSubfoldersByMe = async (req, res) => {
  const { folderId } = req.params;
  const userId = req.user.userId;

  try {
    const [rows] = await db.query(
      `SELECT f.*, 
              sf.role,
              sf.group_id,
              ug.name AS group_name,
              COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_to_name,
              COALESCE(u.email, ug.name) AS shared_to_email
       FROM folders f
       JOIN shared_folders sf ON f.id = sf.folder_id
       LEFT JOIN userstable u ON sf.shared_to = u.id
       LEFT JOIN user_groups ug ON sf.group_id = ug.id
       WHERE f.parent_id = ? AND sf.shared_by = ?
       ORDER BY f.name, COALESCE(u.firstname, ug.name)`,
      [folderId, userId]
    );

    res.json(rows);
  } catch (err) {
    console.error("Get shared subfolders error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Get Documents Shared By Me =================

exports.getSharedByMe = async (req, res) => {
  const userId = req.user.userId;

  try {
    const [rows] = await db.query(
      `
      SELECT 
        sd.id as share_id,
        sd.shared_to as shared_to_user_id,
        sd.document_id as id,
        d.filename,
        d.mimetype,
        d.size,
        d.upload_date,
        d.updated_at,
        d.is_pinned,
        d.summary,
        d.file_type,
        d.metadata,
        sd.role,
        COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_to_name,
        COALESCE(u.email, ug.name) AS shared_to_email,
        sd.group_id,
        ug.name AS group_name,
        'file' as type,
        d.folder_id,
        (
          SELECT COUNT(*) 
          FROM shared_document_open_logs sol 
          WHERE sol.shared_document_id = sd.id 
             OR (sol.document_id = sd.document_id AND sol.opened_by = sd.shared_to)
        ) AS open_count
      FROM shared_documents sd
      JOIN documents d ON sd.document_id = d.id
      LEFT JOIN userstable u ON sd.shared_to = u.id
      LEFT JOIN user_groups ug ON sd.group_id = ug.id
      WHERE sd.shared_by = ?
      AND d.is_deleted = 0

      -- ✅ Hide files whose folder also shared by me
      AND NOT EXISTS (
        SELECT 1
        FROM shared_folders sf
        WHERE sf.shared_by = sd.shared_by
        AND sf.folder_id = d.folder_id
      )

      ORDER BY d.upload_date DESC, COALESCE(u.firstname, ug.name)
      `,
      [userId]
    );

    res.json(rows);
  } catch (err) {
    console.error("Get shared by me error:", err);
    res.status(500).json({ message: "Server error" });
  }
};



exports.getSharedFoldersByMe = async (req, res) => {
  const userId = req.user.userId;

  try {
    const [rows] = await db.query(
      `
      SELECT 
        sf.id as share_id,
        sf.shared_to as shared_to_user_id,
        sf.folder_id as id,
        f.name,
        f.path,
        f.parent_id,
        f.user_id,
        f.is_deleted,
        f.color,
        f.created_at,
        sf.role,
        COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) AS shared_to_name,
        COALESCE(u.email, ug.name) AS shared_to_email,
        sf.group_id,
        ug.name AS group_name,
        'folder' as type,
        (
          (SELECT COUNT(*) FROM shared_folder_open_logs fol WHERE fol.folder_id = sf.folder_id OR fol.shared_folder_id = sf.id) +
          (SELECT COUNT(*) FROM shared_document_open_logs sol 
           JOIN documents d ON sol.document_id = d.id 
           JOIN folders sub ON d.folder_id = sub.id 
           WHERE sub.path LIKE CONCAT(f.path, '%')
          )
        ) AS open_count
      FROM shared_folders sf
      JOIN folders f ON sf.folder_id = f.id
      LEFT JOIN userstable u ON sf.shared_to = u.id
      LEFT JOIN user_groups ug ON sf.group_id = ug.id
      WHERE sf.shared_by = ?
      AND f.is_deleted = 0

      -- ✅ Hide folders whose parent also shared by me
      AND NOT EXISTS (
        SELECT 1
        FROM folders parent
        JOIN shared_folders sf2 ON sf2.folder_id = parent.id
        WHERE sf2.shared_by = sf.shared_by
        AND parent.id = f.parent_id
      )

      ORDER BY f.name, COALESCE(u.firstname, ug.name)
      `,
      [userId]
    );

    res.json(rows);
  } catch (err) {
    console.error("Get shared folders by me error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


// ================= Get Shared Folder Path By Me =================

exports.getSharedFolderPathByMe = async (req, res) => {
  const { folderId } = req.params;
  const userId = req.user.userId;

  try {
    console.log("🔹 Getting folder path for:", folderId);

    // Get the folder path
    const [folderRows] = await db.query(
      `SELECT path FROM folders WHERE id = ? AND user_id = ?`,
      [folderId, userId]
    );

    if (folderRows.length === 0) {
      return res.status(404).json({ message: "Folder not found" });
    }

    const folderPath = folderRows[0].path;
    const pathIds = folderPath.split("/").filter((id) => id !== "");

    if (pathIds.length === 0) {
      return res.json([]);
    }

    // Get folder names for each ID in the path
    const [pathFolders] = await db.query(
      `SELECT id, name FROM folders WHERE id IN (?) ORDER BY FIELD(id, ?)`,
      [pathIds, pathIds]
    );

    // Create breadcrumb items
    const breadcrumbs = pathFolders.map((folder) => ({
      id: folder.id,
      name: folder.name,
    }));

    res.json(breadcrumbs);
  } catch (err) {
    console.error("❌ Get folder path error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= File Grant Access Management =================

exports.getDocumentAccess = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId || req.user.id;
  const userRole = req.user.role;

  try {
    const [docRows] = await db.query(
      "SELECT id, filename, user_id FROM documents WHERE id = ? AND is_deleted = 0",
      [id]
    );

    if (docRows.length === 0) {
      return res.status(404).json({ message: "Document not found." });
    }

    const document = docRows[0];
    const isOwner = Number(document.user_id) === Number(userId);
    const normRole = (userRole || "").toLowerCase().replace(/[\s_-]+/g, "");
    const isAdmin = normRole === "superadmin" || normRole === "admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: "Only the file owner or admin can manage access." });
    }

    // 1. Currently granted user IDs
    const [grantedUserRows] = await db.query(
      "SELECT user_id FROM document_granted_access WHERE document_id = ? AND user_id IS NOT NULL",
      [id]
    );
    const grantedUserIds = grantedUserRows.map((r) => r.user_id);

    // 2. Currently granted team / group IDs
    const [grantedGroupRows] = await db.query(
      "SELECT group_id FROM document_granted_access WHERE document_id = ? AND group_id IS NOT NULL",
      [id]
    );
    const grantedGroupIds = grantedGroupRows.map((r) => r.group_id);

    // 3. All active users (excluding current user)
    const [users] = await db.query(
      `SELECT 
        u.id, 
        u.firstname, 
        u.lastname, 
        u.email, 
        COALESCE(r.name, 'User') as role
      FROM userstable u
      LEFT JOIN user_roles ur ON u.id = ur.user_id
      LEFT JOIN roles r ON ur.role_id = r.id
      WHERE u.id != ?
      ORDER BY u.firstname ASC, u.lastname ASC`,
      [userId]
    );

    // 4. All teams (user_groups) with member counts and member IDs
    const [teams] = await db.query(`
      SELECT 
        g.id, 
        g.name, 
        COUNT(DISTINCT gm.user_id) as member_count,
        GROUP_CONCAT(DISTINCT gm.user_id) as member_ids
      FROM user_groups g
      LEFT JOIN group_members gm ON g.id = gm.group_id
      GROUP BY g.id, g.name
      ORDER BY g.name ASC
    `);

    const formattedTeams = teams.map((t) => ({
      ...t,
      member_ids: t.member_ids ? t.member_ids.split(",").map(Number) : [],
    }));

    res.json({
      document: {
        id: document.id,
        filename: document.filename,
      },
      grantedUserIds,
      grantedGroupIds,
      users,
      teams: formattedTeams,
    });
  } catch (err) {
    console.error("Error getting document access:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.updateDocumentAccess = async (req, res) => {
  const { id } = req.params;
  const { user_ids = [], group_ids = [] } = req.body;
  const userId = req.user.userId || req.user.id;
  const userRole = req.user.role;

  try {
    const [docRows] = await db.query(
      "SELECT id, filename, user_id FROM documents WHERE id = ? AND is_deleted = 0",
      [id]
    );

    if (docRows.length === 0) {
      return res.status(404).json({ message: "Document not found." });
    }

    const document = docRows[0];
    const isOwner = Number(document.user_id) === Number(userId);
    const normRole = (userRole || "").toLowerCase().replace(/[\s_-]+/g, "");
    const isAdmin = normRole === "superadmin" || normRole === "admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: "Only the file owner or admin can manage access." });
    }

    await db.query("START TRANSACTION");

    // Clear existing grants for this document
    await db.query("DELETE FROM document_granted_access WHERE document_id = ?", [id]);

    // Insert direct user grants
    if (Array.isArray(user_ids) && user_ids.length > 0) {
      const cleanUserIds = [...new Set(user_ids.map(Number))].filter(
        (uid) => uid && uid !== document.user_id
      );
      if (cleanUserIds.length > 0) {
        const userValues = cleanUserIds.map((uid) => [id, userId, uid, null]);
        await db.query(
          "INSERT INTO document_granted_access (document_id, granted_by, user_id, group_id) VALUES ?",
          [userValues]
        );
      }
    }

    // Insert group / team grants
    if (Array.isArray(group_ids) && group_ids.length > 0) {
      const cleanGroupIds = [...new Set(group_ids.map(Number))].filter(Boolean);
      if (cleanGroupIds.length > 0) {
        const groupValues = cleanGroupIds.map((gid) => [id, userId, null, gid]);
        await db.query(
          "INSERT INTO document_granted_access (document_id, granted_by, user_id, group_id) VALUES ?",
          [groupValues]
        );
      }
    }

    await db.query("COMMIT");

    logActivity({
      userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.SHARE,
      entityType: "document",
      entityId: id,
      description: `Updated granted access for document "${document.filename}": ${user_ids.length} users, ${group_ids.length} teams.`,
      newValue: {
        document_id: id,
        user_ids,
        group_ids,
      },
      req,
    });

    res.json({
      success: true,
      message: "File access permissions updated successfully.",
      grantedUserIds: user_ids,
      grantedGroupIds: group_ids,
    });
  } catch (err) {
    await db.query("ROLLBACK");
    console.error("Error updating document access:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= Item Shares (Internal & External) =================

exports.getItemShares = async (req, res) => {
  const { itemType, itemId } = req.params;
  const userId = req.user.userId || req.user.id;

  try {
    const isFile = itemType === "file" || itemType === "document";
    let ownerInfo = null;

    let resolvedItemId = itemId;
    if (isFile) {
      let [docRows] = await db.query(
        `SELECT d.id, d.filename, d.user_id, COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name, u.email as owner_email
         FROM documents d
         LEFT JOIN userstable u ON d.user_id = u.id
         WHERE d.id = ? AND d.is_deleted = 0`,
        [itemId]
      );
      if (docRows.length === 0) {
        const [vRows] = await db.query("SELECT document_id FROM versions WHERE id = ?", [itemId]);
        if (vRows.length > 0) {
          resolvedItemId = vRows[0].document_id;
          const [parentRows] = await db.query(
            `SELECT d.id, d.filename, d.user_id, COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name, u.email as owner_email
             FROM documents d
             LEFT JOIN userstable u ON d.user_id = u.id
             WHERE d.id = ? AND d.is_deleted = 0`,
            [resolvedItemId]
          );
          if (parentRows.length > 0) {
            docRows = parentRows;
          }
        }
      }
      if (docRows.length > 0) {
        ownerInfo = {
          id: docRows[0].user_id,
          name: docRows[0].owner_name || "Owner",
          email: docRows[0].owner_email || ""
        };
      }
    } else {
      const [folderRows] = await db.query(
        `SELECT f.id, f.name, f.user_id, COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as owner_name, u.email as owner_email
         FROM folders f
         LEFT JOIN userstable u ON f.user_id = u.id
         WHERE f.id = ? AND f.is_deleted = 0`,
        [itemId]
      );
      if (folderRows.length > 0) {
        ownerInfo = {
          id: folderRows[0].user_id,
          name: folderRows[0].owner_name || "Owner",
          email: folderRows[0].owner_email || ""
        };
      }
    }

    // 1. Internal direct user & group shares
    let internalShares = [];
    if (isFile) {
      const [sdRows] = await db.query(
        `SELECT 
           sd.id as share_id,
           sd.shared_to as user_id,
           sd.group_id,
           sd.role,
           sd.shared_at,
           sd.expiry_date,
           CASE WHEN sd.group_id IS NOT NULL THEN 'group' ELSE 'user' END as target_type,
           COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) as name,
           COALESCE(u.email, ug.name) as email,
           ug.name as group_name
         FROM shared_documents sd
         LEFT JOIN userstable u ON sd.shared_to = u.id
         LEFT JOIN user_groups ug ON sd.group_id = ug.id
         WHERE sd.document_id = ? OR sd.document_id = ?
         ORDER BY sd.shared_at DESC`,
        [itemId, resolvedItemId]
      );
      internalShares = sdRows;
    } else {
      const [sfRows] = await db.query(
        `SELECT 
           sf.id as share_id,
           sf.shared_to as user_id,
           sf.group_id,
           sf.role,
           sf.shared_at,
           CASE WHEN sf.group_id IS NOT NULL THEN 'group' ELSE 'user' END as target_type,
           COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, ug.name) as name,
           COALESCE(u.email, ug.name) as email,
           ug.name as group_name
         FROM shared_folders sf
         LEFT JOIN userstable u ON sf.shared_to = u.id
         LEFT JOIN user_groups ug ON sf.group_id = ug.id
         WHERE sf.folder_id = ?
         ORDER BY sf.shared_at DESC`,
        [itemId]
      );
      internalShares = sfRows;
    }

    // 2. External shares
    const docOrFolderCol = isFile ? "document_id" : "folder_id";
    const [extRows] = await db.query(
      `SELECT 
         id,
         recipient_email,
         role,
         expiry_date,
         access_code,
         is_revoked,
         revoked_at,
         created_at
       FROM external_shares
       WHERE (${docOrFolderCol} = ? OR ${docOrFolderCol} = ?)
       ORDER BY created_at DESC`,
      [itemId, resolvedItemId]
    );

    res.json({
      owner: ownerInfo,
      internal: internalShares.map((s) => ({
        ...s,
        recipient_id: s.target_type === "group" ? s.group_id : s.user_id,
        recipient_type: s.target_type,
        recipient_name: s.name,
        recipient_email: s.email,
        share_id: s.share_id,
        role: s.role,
      })),
      external: extRows.map((e) => ({
        ...e,
        email: e.recipient_email,
        expires_at: e.expiry_date,
      }))
    });
  } catch (err) {
    console.error("Error in getItemShares:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// ================= Update Internal Share Permission =================

exports.updateSharePermission = async (req, res) => {
  const { itemType, itemId, targetType, targetId, shareId, role } = req.body;
  const userId = req.user.userId || req.user.id;
  const sharedByName = req.user.firstname || req.user.username || "Owner";

  if (!role || !["Viewer", "Editor", "Owner"].includes(role)) {
    return res.status(400).json({ message: "Invalid role. Must be Viewer, Editor, or Owner." });
  }

  const effectiveTargetId = targetId || req.body.recipientId || req.body.userId || req.body.groupId;
  const effectiveTargetType = targetType || req.body.recipientType || (req.body.groupId ? "group" : "user");
  const effectiveItemId = itemId || req.body.documentId || req.body.folderId || req.params.id;
  const isFile = itemType ? (itemType === "file" || itemType === "document") : (!req.body.folderId);

  try {
    let affectedAsset = "";

    if (isFile) {
      const [docRows] = await db.query("SELECT filename, user_id FROM documents WHERE id = ?", [effectiveItemId]);
      if (docRows.length === 0) return res.status(404).json({ message: "Document not found" });
      affectedAsset = docRows[0].filename;

      if (shareId) {
        await db.query("UPDATE shared_documents SET role = ? WHERE id = ?", [role, shareId]);
      } else if (effectiveTargetType === "group") {
        await db.query(
          "UPDATE shared_documents SET role = ? WHERE document_id = ? AND group_id = ?",
          [role, effectiveItemId, effectiveTargetId]
        );
      } else {
        await db.query(
          "UPDATE shared_documents SET role = ? WHERE document_id = ? AND shared_to = ?",
          [role, effectiveItemId, effectiveTargetId]
        );
      }

      await db.query("UPDATE documents SET updated_at = NOW() WHERE id = ?", [effectiveItemId]);
    } else {
      const [folderRows] = await db.query("SELECT name, user_id FROM folders WHERE id = ?", [effectiveItemId]);
      if (folderRows.length === 0) return res.status(404).json({ message: "Folder not found" });
      affectedAsset = folderRows[0].name;

      const getAllSubfolders = async (parentId) => {
        const [children] = await db.query(
          "SELECT id FROM folders WHERE parent_id = ? AND is_deleted = 0",
          [parentId]
        );
        let ids = [parentId];
        for (const child of children) {
          const nested = await getAllSubfolders(child.id);
          ids.push(...nested);
        }
        return ids;
      };

      const allFolderIds = await getAllSubfolders(effectiveItemId);

      if (shareId) {
        await db.query("UPDATE shared_folders SET role = ? WHERE id = ?", [role, shareId]);
      } else if (effectiveTargetType === "group") {
        await db.query(
          "UPDATE shared_folders SET role = ? WHERE folder_id IN (?) AND group_id = ?",
          [role, allFolderIds, effectiveTargetId]
        );
        await db.query(
          "UPDATE shared_documents SET role = ? WHERE folder_id IN (?) AND group_id = ?",
          [role, allFolderIds, effectiveTargetId]
        );
      } else {
        await db.query(
          "UPDATE shared_folders SET role = ? WHERE folder_id IN (?) AND shared_to = ?",
          [role, allFolderIds, effectiveTargetId]
        );
        await db.query(
          "UPDATE shared_documents SET role = ? WHERE folder_id IN (?) AND shared_to = ?",
          [role, allFolderIds, effectiveTargetId]
        );
      }

      await db.query("UPDATE folders SET updated_at = NOW() WHERE id IN (?)", [allFolderIds]);
    }

    // Send notifications
    try {
      if (targetType === "group") {
        const [gMembers] = await db.query("SELECT user_id FROM group_members WHERE group_id = ?", [targetId]);
        for (const gm of gMembers) {
          if (gm.user_id !== userId) {
            await createNotification({
              user_id: gm.user_id,
              event_type: "PERMISSION_UPDATED",
              reference_id: itemId,
              reference_table: isFile ? "documents" : "folders",
              title: "Permission Updated",
              message: `${sharedByName} updated your team's access to "${affectedAsset}" to ${role}`
            });
          }
        }
      } else if (targetId) {
        await createNotification({
          user_id: targetId,
          event_type: "PERMISSION_UPDATED",
          reference_id: itemId,
          reference_table: isFile ? "documents" : "folders",
          title: "Permission Updated",
          message: `${sharedByName} updated your access to "${affectedAsset}" to ${role}`
        });
      }
    } catch (notifErr) {
      console.warn("Notification error in updateSharePermission:", notifErr.message);
    }

    try {
      const io = getIO();
      if (io) io.emit("documentsUpdated");
    } catch (e) { }

    logActivity({
      userId,
      module: MODULES.SHARE,
      action: ACTIONS.UPDATE,
      entityType: isFile ? "document" : "folder",
      entityId: itemId,
      description: `Updated share permission for "${affectedAsset}" to ${role}`,
      newValue: { role, targetType, targetId },
      req
    });

    res.json({
      success: true,
      message: `Permission updated to ${role} successfully.`,
      role
    });
  } catch (err) {
    console.error("Error in updateSharePermission:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// ================= Unshare Specific Recipient =================

exports.unshareRecipient = async (req, res) => {
  const { itemType, itemId, targetType, targetId, shareId } = req.body;
  const userId = req.user.userId || req.user.id;
  const effectiveTargetId = targetId || req.body.recipientId || req.body.userId || req.body.groupId;
  const effectiveTargetType = targetType || req.body.recipientType || (req.body.groupId ? "group" : "user");
  const effectiveItemId = itemId || req.body.documentId || req.body.folderId || req.params.id;
  const isFile = itemType ? (itemType === "file" || itemType === "document") : (!req.body.folderId);

  try {
    if (isFile) {
      if (shareId) {
        await db.query("DELETE FROM shared_documents WHERE id = ?", [shareId]);
      } else if (effectiveTargetType === "group") {
        await db.query("DELETE FROM shared_documents WHERE document_id = ? AND group_id = ?", [effectiveItemId, effectiveTargetId]);
      } else {
        await db.query("DELETE FROM shared_documents WHERE document_id = ? AND shared_to = ?", [effectiveItemId, effectiveTargetId]);
      }
    } else {
      const getAllSubfolders = async (parentId) => {
        const [children] = await db.query(
          "SELECT id FROM folders WHERE parent_id = ? AND is_deleted = 0",
          [parentId]
        );
        let ids = [parentId];
        for (const child of children) {
          const nested = await getAllSubfolders(child.id);
          ids.push(...nested);
        }
        return ids;
      };

      const allFolderIds = await getAllSubfolders(effectiveItemId);

      if (shareId) {
        await db.query("DELETE FROM shared_folders WHERE id = ?", [shareId]);
      } else if (effectiveTargetType === "group") {
        await db.query("DELETE FROM shared_folders WHERE folder_id IN (?) AND group_id = ?", [allFolderIds, effectiveTargetId]);
        await db.query("DELETE FROM shared_documents WHERE folder_id IN (?) AND group_id = ?", [allFolderIds, effectiveTargetId]);
      } else {
        await db.query("DELETE FROM shared_folders WHERE folder_id IN (?) AND shared_to = ?", [allFolderIds, effectiveTargetId]);
        await db.query("DELETE FROM shared_documents WHERE folder_id IN (?) AND shared_to = ?", [allFolderIds, effectiveTargetId]);
      }
    }

    try {
      const io = getIO();
      if (io) io.emit("documentsUpdated");
    } catch (e) { }

    res.json({
      success: true,
      message: `Access removed successfully.`
    });
  } catch (err) {
    console.error("Error in unshareRecipient:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// ================= Update External Share Permission =================

exports.updateExternalSharePermission = async (req, res) => {
  const { id } = req.params;
  const { role } = req.body;
  const userId = req.user.userId || req.user.id;

  if (!role || !["Viewer", "Editor", "Owner"].includes(role)) {
    return res.status(400).json({ message: "Invalid role. Must be Viewer, Editor, or Owner." });
  }

  try {
    const [rows] = await db.query(
      "SELECT * FROM external_shares WHERE id = ?",
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "External share not found." });
    }

    await db.query(
      "UPDATE external_shares SET role = ?, updated_at = NOW() WHERE id = ?",
      [role, id]
    );

    try {
      const io = getIO();
      if (io) io.emit("documentsUpdated");
    } catch (e) { }

    logActivity({
      userId,
      module: MODULES.SHARE,
      action: ACTIONS.UPDATE,
      entityType: rows[0].document_id ? "document" : "folder",
      entityId: rows[0].document_id || rows[0].folder_id,
      description: `Updated external share permission for "${rows[0].recipient_email}" to ${role}`,
      newValue: { role },
      req
    });

    res.json({
      success: true,
      message: `External permission updated to ${role} successfully.`,
      role
    });
  } catch (err) {
    console.error("Error in updateExternalSharePermission:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// ================= Revoke External Share =================

exports.revokeExternalShare = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId || req.user.id;

  try {
    const [rows] = await db.query(
      "SELECT * FROM external_shares WHERE id = ?",
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "External share not found." });
    }

    const share = rows[0];

    await db.query(
      "UPDATE external_shares SET is_revoked = 1, revoked_at = NOW() WHERE id = ?",
      [id]
    );

    if (share.token) {
      await db.query(
        "INSERT INTO blacklisted_tokens (token) VALUES (?)",
        [share.token]
      ).catch(() => {});
    }

    try {
      const io = getIO();
      if (io) io.emit("documentsUpdated");
    } catch (e) { }

    logActivity({
      userId,
      module: MODULES.SHARE,
      action: ACTIONS.DELETE,
      entityType: share.document_id ? "document" : "folder",
      entityId: share.document_id || share.folder_id,
      description: `Revoked external share link for "${share.recipient_email}"`,
      newValue: { is_revoked: 1 },
      req
    });

    res.json({
      success: true,
      message: `External share link for ${share.recipient_email} has been revoked successfully.`
    });
  } catch (err) {
    console.error("Error in revokeExternalShare:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// ================= Restore External Share =================

exports.restoreExternalShare = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId || req.user.id;

  try {
    const [rows] = await db.query(
      "SELECT * FROM external_shares WHERE id = ?",
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "External share not found." });
    }

    await db.query(
      "UPDATE external_shares SET is_revoked = 0, revoked_at = NULL WHERE id = ?",
      [id]
    );

    try {
      const io = getIO();
      if (io) io.emit("documentsUpdated");
    } catch (e) { }

    res.json({
      success: true,
      message: `External share link for ${rows[0].recipient_email} has been restored.`
    });
  } catch (err) {
    console.error("Error in restoreExternalShare:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// ================= Delete External Share =================

exports.deleteExternalShare = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId || req.user.id;

  try {
    const [rows] = await db.query(
      "SELECT * FROM external_shares WHERE id = ?",
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "External share not found." });
    }

    await db.query("DELETE FROM external_shares WHERE id = ?", [id]);

    try {
      const io = getIO();
      if (io) io.emit("documentsUpdated");
    } catch (e) { }

    res.json({
      success: true,
      message: "External share record deleted successfully."
    });
  } catch (err) {
    console.error("Error in deleteExternalShare:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// ================= Get All External Shares By Me =================

exports.getExternalSharesByMe = async (req, res) => {
  const userId = req.user.userId || req.user.id;

  try {
    const [rows] = await db.query(
      `SELECT 
         es.id,
         es.document_id,
         es.folder_id,
         es.recipient_email,
         es.recipient_email as email,
         es.role,
         es.expiry_date,
         es.access_code,
         es.is_revoked,
         es.revoked_at,
         es.created_at,
         CASE WHEN es.folder_id IS NOT NULL THEN 'folder' ELSE 'file' END as type,
         COALESCE(d.filename, f.name) as name,
         d.filename,
         f.name as folder_name,
         d.size,
         d.mimetype,
         (
           SELECT COUNT(*) 
           FROM shared_document_open_logs sol 
           WHERE sol.document_id = es.document_id
         ) as open_count
       FROM external_shares es
       LEFT JOIN documents d ON es.document_id = d.id AND d.is_deleted = 0
       LEFT JOIN folders f ON es.folder_id = f.id AND f.is_deleted = 0
       WHERE es.shared_by = ?
       ORDER BY es.created_at DESC`,
      [userId]
    );

    res.json(rows);
  } catch (err) {
    console.error("Error in getExternalSharesByMe:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};


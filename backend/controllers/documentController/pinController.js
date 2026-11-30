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


exports.pinDocument = async (req, res) => {
  const id = req.params.id;
  const userId = req.user.userId;

  try {
    // 🔍 STEP 1: Check in documents table
    const [docRows] = await db.query(
      "SELECT id, is_pinned FROM documents WHERE id = ? AND user_id = ?",
      [id, userId]
    );

    // ✅ CASE 1: FOUND IN DOCUMENTS
    if (docRows.length > 0) {
      const doc = docRows[0];
      const newPinnedStatus = doc.is_pinned ? 0 : 1;

      await db.query(
        "UPDATE documents SET is_pinned = ? WHERE id = ? AND user_id = ?",
        [newPinnedStatus, id, userId]
      );
      logActivity({
        userId: userId,
        module: MODULES.DOCUMENT,
        action: ACTIONS.UPDATE,
        entityType: "document",
        entityId: id,
        description: `${newPinnedStatus ? "Pinned" : "Unpinned"} document ${id}`,
        oldValue: { is_pinned: doc.is_pinned },
        newValue: { is_pinned: newPinnedStatus },
        req
      });

      return res.json({
        message: "Document pin status updated successfully.",
        isPinned: newPinnedStatus,
        is_pinned: newPinnedStatus,
        type: "document",
      });
    }

    // ❗ CASE 2: NOT FOUND IN DOCUMENTS → TRY DIRECTLY IN VERSIONS (e.g. if a version ID was passed)
    const [versionRows] = await db.query(
      "SELECT id, document_id FROM versions WHERE id = ? AND uploaded_by = ?",
      [id, userId]
    );

    if (versionRows.length > 0) {
      const version = versionRows[0];

      // Get the parent document
      const [parentDocRows] = await db.query(
        "SELECT id, is_pinned FROM documents WHERE id = ? AND user_id = ?",
        [version.document_id, userId]
      );

      if (parentDocRows.length > 0) {
        const doc = parentDocRows[0];
        const newPinnedStatus = doc.is_pinned ? 0 : 1;

        await db.query(
          "UPDATE documents SET is_pinned = ? WHERE id = ? AND user_id = ?",
          [newPinnedStatus, doc.id, userId]
        );
        logActivity({
          userId: userId,
          module: MODULES.DOCUMENT,
          action: ACTIONS.UPDATE,
          entityType: "document",
          entityId: doc.id,
          description: `${newPinnedStatus ? "Pinned" : "Unpinned"} document ${doc.id} (via version ${id})`,
          oldValue: { is_pinned: doc.is_pinned },
          newValue: { is_pinned: newPinnedStatus },
          req
        });

        return res.json({
          message: "Document pin status updated successfully.",
          isPinned: newPinnedStatus,
          is_pinned: newPinnedStatus,
          type: "document",
        });
      }
    }

    // ❌ NOTHING FOUND
    return res
      .status(404)
      .json({ message: "Document/Version not found or access denied." });

  } catch (err) {
    console.error("Pin/Unpin error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

const UPLOAD_DIR = path.join(process.cwd(), "uploads");

// ensure upload dir exists
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// exports.serverFile = async (req, res) => {
//   // this is  the new file
//   const { id } = req.params;
//   const versionNum = parseInt(req.query.versionNum) || 0;

//   console.log("📥 Fetch Single Doc Request:", { id, versionNum });

//   try {
//     let fileData;

//     /* -------------------------------------------------
//        1️⃣ FETCH FILE METADATA FROM DB
//     -------------------------------------------------- */
//     if (versionNum === 0) {
//       // ORIGINAL DOCUMENT
//       const [rows] = await db.query(
//         `SELECT filename, storage_folder_id 
//          FROM documents 
//          WHERE id = ?`,
//         [id]
//       );

//       if (!rows.length) {
//         return res.status(404).json({ message: "Document not found" });
//       }

//       fileData = rows[0];
//       console.log("📄 ORIGINAL:", fileData);
//     } else {
//       // VERSION DOCUMENT
//       const [rows] = await db.query(
//         `SELECT filename, storage_folder_id 
//          FROM versions 
//          WHERE id = ? AND version_number = ?`,
//         [id, versionNum]
//       );

//       if (!rows.length) {
//         return res.status(404).json({ message: "Version not found" });
//       }



//       fileData = rows[0];
//       console.log("🔄 VERSION:", fileData);
//     }

//     /* -------------------------------------------------
//        2️⃣ VALIDATE DATA (IMPORTANT)
//     -------------------------------------------------- */
//     if (!fileData.filename || !fileData.storage_folder_id) {
//       console.error("❌ Invalid DB data:", fileData);
//       return res.status(500).json({ message: "Invalid file metadata" });
//     }

//     /* -------------------------------------------------
//        3️⃣ BUILD FILE PATH (🔥 MAIN LOGIC)
//     -------------------------------------------------- */
//     const backendRoot = process.cwd();
//     const baseUploads = path.join(backendRoot, "uploads");

//     let filePath;

//     if (versionNum === 0) {
//       // ORIGINAL FILE
//       filePath = path.join(
//         baseUploads,
//         fileData.storage_folder_id,
//         fileData.filename
//       );
//     } else {
//       // VERSION FILE
//       filePath = path.join(
//         baseUploads,
//         fileData.storage_folder_id,
//         "versions",
//         fileData.filename
//       );
//     }

//     console.log("📁 FINAL PATH:", filePath);

//     /* -------------------------------------------------
//        4️⃣ CHECK FILE EXISTS
//     -------------------------------------------------- */
//     if (!fs.existsSync(filePath)) {
//       console.error("❌ File not found on disk:", filePath);
//       return res.status(404).json({ message: "File not found on disk" });
//     }

//     /* -------------------------------------------------
//        5️⃣ SET HEADERS
//     -------------------------------------------------- */
//     const contentType =
//       mime.lookup(filePath) || "application/octet-stream";

//     res.setHeader("Content-Type", contentType);
//     res.setHeader(
//       "Content-Disposition",
//       `inline; filename="${fileData.filename}"`
//     );

//     /* -------------------------------------------------
//        6️⃣ STREAM FILE
//     -------------------------------------------------- */
//     const fileStream = fs.createReadStream(filePath);

//     fileStream.on("error", (err) => {
//       console.error("❌ File stream error:", err);
//       res.status(500).end();
//     });

//     fileStream.pipe(res);

//   } catch (error) {
//     console.error("❌ Fetch single doc error:", error);
//     res.status(500).json({ message: "Failed to serve file" });
//   }
// };

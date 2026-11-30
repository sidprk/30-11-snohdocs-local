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
  addPdfWatermark,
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
  convertTextToPdfNode,
} = require("../../services/document/conversionService");


exports.convertFile = async (req, res) => {
  const { documentId, conversionType, targetFolderId, saveInSameLocation } = req.body;
  const userId = req.user.userId;

  try {
    let originalDocument = null;

    // ✅ STEP 1: CHECK IN DOCUMENTS TABLE
    const [docRows] = await db.query(
      `SELECT d.*, ds.summary, ds.metadata 
       FROM documents d 
       LEFT JOIN document_summary ds ON d.id = ds.document_id
       WHERE d.id = ? AND d.user_id = ? AND d.is_deleted = 0`,
      [documentId, userId]
    );

    if (docRows.length > 0) {
      const doc = docRows[0];

      // 🔥 CASE: document is actually a version reference
      if (doc.isVersion === 1) {
        const [versionRows] = await db.query(
          `SELECT * FROM versions WHERE document_id = ? AND is_deleted = 0 ORDER BY version_number DESC LIMIT 1`,
          [documentId]
        );

        if (versionRows.length === 0) {
          // If no versions exist, fall back to the original document record
          originalDocument = doc;
        } else {
          const v = versionRows[0];

          originalDocument = {
            id: v.id,
            filename: v.filename,
            storage_folder_id: v.storage_folder_id,
            summary: v.summary,
            metadata: v.metadata,
            folder_id: doc.folder_id // 👈 folder documents wala use karenge
          };
        }

      } else {
        // ✅ normal document
        originalDocument = doc;
      }

    } else {
      // ❗ NOT FOUND IN DOCUMENTS → CHECK VERSIONS
      const [versionRows] = await db.query(
        `SELECT * FROM versions WHERE id = ? AND is_deleted = 0`,
        [documentId]
      );

      if (versionRows.length === 0) {
        return res.status(404).json({ message: "Document not found" });
      }

      const v = versionRows[0];

      // Look up parent document to get its folder_id
      const [parentDocRows] = await db.query(
        `SELECT folder_id FROM documents WHERE id = ?`,
        [v.document_id]
      );
      const parentFolderId = parentDocRows.length > 0 ? parentDocRows[0].folder_id : null;

      originalDocument = {
        id: v.id,
        filename: v.filename,
        storage_folder_id: v.storage_folder_id,
        summary: v.summary,
        metadata: v.metadata,
        folder_id: parentFolderId
      };
    }

    // ✅ STEP 2: GET FILE PATH
    const filePath = getActualFilePath(
      originalDocument.storage_folder_id,
      originalDocument.filename
    );

    if (!filePath) {
      return res.status(404).json({ message: "File not found on disk" });
    }

    // ✅ STEP 3: TARGET FOLDER
    let targetFolder = null;

    if (saveInSameLocation) {
      targetFolder = originalDocument.folder_id;
    } else if (targetFolderId) {
      const [folderRows] = await db.query(
        "SELECT id FROM folders WHERE id = ? AND user_id = ?",
        [targetFolderId, userId]
      );

      if (folderRows.length === 0) {
        return res.status(404).json({ message: "Target folder not found" });
      }

      targetFolder = targetFolderId;
    }

    // ✅ STEP 4: FILE NAMING
    const originalName = path.basename(originalDocument.filename);
    console.log("📄 [DEBUG] originalName:", originalName);

    const baseName = originalName.replace(/\.[^/.]+$/, "");
    console.log("📄 [DEBUG] baseName:", baseName);

    let newFilename, newMimetype, newFileType;
    console.log("🔄 [DEBUG] conversionType:", conversionType);

    switch (conversionType) {
      case "pdf":
        newFilename = `${baseName}.pdf`;
        newMimetype = "application/pdf";
        newFileType = "pdf";
        console.log("📑 [DEBUG] New filename for PDF:", newFilename);
        break;

      case "word":
        newFilename = `${baseName}.docx`;
        newMimetype =
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        newFileType = "word";
        console.log("📑 [DEBUG] New filename for Word:", newFilename);
        break;

      case "excel":
        newFilename = `${baseName}.xlsx`;
        newMimetype =
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        newFileType = "excel";
        break;

      default:
        return res.status(400).json({ message: "Unsupported conversion type" });
    }

    // ✅ DUPLICATE FILE NAME VALIDATION/RESOLUTION
    const dot = newFilename.lastIndexOf(".");
    const base = dot === -1 ? newFilename : newFilename.substring(0, dot);
    const ext = dot === -1 ? "" : newFilename.substring(dot);

    let safeName = newFilename;

    const [existingRows] = await db.query(
      `SELECT filename FROM documents 
       WHERE folder_id ${targetFolder ? "= ?" : "IS NULL"}
       AND filename = ?
       AND is_deleted = 0`,
      targetFolder ? [targetFolder, newFilename] : [newFilename]
    );

    if (existingRows.length > 0) {
      let counter = 1;
      while (true) {
        const candidateName = `${base}(${counter})${ext}`;
        const [duplicateCheck] = await db.query(
          `SELECT id FROM documents 
           WHERE folder_id ${targetFolder ? "= ?" : "IS NULL"}
           AND filename = ?
           AND is_deleted = 0`,
          targetFolder ? [targetFolder, candidateName] : [candidateName]
        );

        if (duplicateCheck.length === 0) {
          safeName = candidateName;
          break;
        }
        counter++;
      }
    }

    newFilename = safeName;

    // ✅ STEP 5: CONVERT FILE
    console.log("📂 FILE PATH:", filePath);
    console.log("📄 FILE NAME:", originalDocument.filename);
    console.log("🔄 CONVERSION TYPE:", conversionType);

    if (!fs.existsSync(filePath)) {
      console.error("❌ FILE NOT FOUND:", filePath);
      return res.status(404).json({ message: "File missing on disk" });
    }

    let convertedBuffer;

    try {
      convertedBuffer = await performRealConversion(filePath, conversionType);
      console.log("✅ Conversion buffer size:", convertedBuffer?.length);
    } catch (err) {
      console.error("❌ CONVERSION ERROR:", err);
      return res.status(500).json({
        message: "Conversion failed internally",
        error: err.message
      });
    }

    if (!convertedBuffer) {
      console.error("❌ EMPTY BUFFER RETURNED");
      return res.status(500).json({ message: "Conversion failed - empty output" });
    }

    // ✅ STEP 6: SAVE FILE
    const folderId = generateFolderId();
    const uploadsRoot = path.join(process.cwd(), "uploads");
    const mainDir = path.join(uploadsRoot, folderId);

    fs.mkdirSync(mainDir, { recursive: true });

    const finalFilePath = path.join(mainDir, newFilename);
    fs.writeFileSync(finalFilePath, convertedBuffer);

    const normalizedPath = normalizeFilePath(finalFilePath);
    const fileStats = fs.statSync(finalFilePath);
    let summary = null;
    const initialMetadata = {
      isConverted: true,
      originalDocumentId: documentId,
      conversionType: conversionType,
      conversionDate: new Date().toISOString()
    };

    console.log("💾 [DEBUG] Inserting into DB:", {
      newFilename,
      normalizedPath,
      newMimetype,
      newFileType,
      storage_folder_id: folderId
    });

    // ✅ STEP 8: INSERT INTO DOCUMENTS
    const [result] = await db.query(
      `INSERT INTO documents 
       (filename, filepath, mimetype, size, user_id, folder_id, storage_folder_id, file_type, summary, metadata, isVersion) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newFilename,
        normalizedPath,
        newMimetype,
        fileStats.size,
        userId,
        targetFolder,
        folderId,
        newFileType,
        summary,   // 👈 null
        JSON.stringify(initialMetadata),  // 👈 initial metadata
        0
      ]
    );
    // 🔥 RUN AI PROCESSING (SUMMARY + METADATA + RAG)
    processDocument(
      finalFilePath,
      result.insertId,
      newFilename,
      false // converted file is NOT version
    );
    // 🔥 ACTIVITY LOG (CONVERT DOCUMENT)
    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.CREATE,
      entityType: "conversion",
      entityId: result.insertId,
      description: `Converted document ${originalDocument.filename} to ${conversionType}`,
      oldValue: {
        source_document_id: documentId,
        source_filename: originalDocument.filename,
        conversion_type: conversionType
      },
      newValue: {
        new_document_id: result.insertId,
        new_filename: newFilename,
        target_folder_id: targetFolder
      },
      req
    });

    return res.status(201).json({
      message: "File converted successfully",
      documentId: result.insertId
    });

  } catch (err) {
    console.error("Conversion error:", err);
    res.status(500).json({
      message: "Server error during conversion",
      error: err.message
    });
  }
};


exports.getConvertedDocument = async (req, res) => {
  const { documentId } = req.params;
  const userId = req.user.userId;

  try {
    // Get the converted document along with original document details
    const [docRows] = await db.query(
      `SELECT 
        d.*,
        od.filename as original_filename,
        od.file_type as original_file_type,
        od.filepath as original_filepath,
        od.user_id as original_uploader_id,
        u.email as original_uploader_email
       FROM documents d
       LEFT JOIN documents od ON JSON_UNQUOTE(JSON_EXTRACT(d.metadata, '$.originalDocumentId')) = od.id
       LEFT JOIN userstable u ON od.user_id = u.id
       WHERE d.id = ? AND d.user_id = ? AND d.is_deleted = 0`,
      [documentId, userId]
    );

    if (docRows.length === 0) {
      return res.status(404).json({ message: "Document not found" });
    }

    const document = docRows[0];

    // Parse metadata
    if (document.metadata) {
      try {
        document.metadata = JSON.parse(document.metadata);
      } catch (e) {
        document.metadata = {};
      }
    }

    res.status(200).json({
      success: true,
      document: document,
      conversionDetails: document.metadata?.isConverted ? {
        originalFilename: document.original_filename,
        originalFileType: document.original_file_type,
        conversionType: document.metadata.conversionType,
        conversionDate: document.metadata.conversionDate
      } : null
    });

  } catch (err) {
    console.error("Error fetching converted document:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

exports.printDocument = async (req, res) => {
  const documentId = req.params.id;
  const versionNum = parseInt(req.query.versionNum) || 0;
  const isVersionParam = req.query.isVersion === "true" || req.query.isVersion === true;
  const userId = req.user.userId;

  try {
    let fileData = null;

    // 1. If explicit version requested or versionNum > 0, check versions table first (using valid columns)
    if (isVersionParam || versionNum > 0) {
      const [vRows] = await db.query(
        `SELECT id, document_id, version_number, filename, filepath, file_type, file_type AS mimetype, storage_folder_id 
         FROM versions 
         WHERE (id = ? OR (document_id = ? AND version_number = ?)) AND is_deleted = 0 
         ORDER BY version_number DESC LIMIT 1`,
        [documentId, documentId, versionNum]
      );
      if (vRows.length > 0) {
        fileData = vRows[0];
      }
    }

    // 2. If not found in versions, check documents table
    if (!fileData) {
      const [docRows] = await db.query(
        `SELECT id, filename, filepath, mimetype, file_type, storage_folder_id 
         FROM documents 
         WHERE id = ? AND is_deleted = 0 
         LIMIT 1`,
        [documentId]
      );
      if (docRows.length > 0) {
        fileData = docRows[0];
      }
    }

    // 3. Fallback: check versions table by id without version_number condition
    if (!fileData) {
      const [vRowsFallback] = await db.query(
        `SELECT id, document_id, version_number, filename, filepath, file_type, file_type AS mimetype, storage_folder_id 
         FROM versions 
         WHERE id = ? AND is_deleted = 0 
         LIMIT 1`,
        [documentId]
      );
      if (vRowsFallback.length > 0) {
        fileData = vRowsFallback[0];
      }
    }

    if (!fileData) {
      return res.status(404).json({ message: "Document or version not found" });
    }

    // Resolve file path on disk
    let filePath = getFileAbsolutePath(fileData.filepath);
    if (!filePath || !fs.existsSync(filePath)) {
      filePath = resolveFileFromDBPath(fileData.filepath);
    }
    if (!filePath || !fs.existsSync(filePath)) {
      filePath = getActualFilePath(fileData.filepath, fileData.storage_folder_id, fileData.filename);
    }
    if (!filePath || !fs.existsSync(filePath)) {
      console.error("Print: file not found on disk:", filePath || fileData.filepath);
      return res.status(404).json({ message: "File not found on disk" });
    }

    const filenameLower = (fileData.filename || "").toLowerCase();
    const effectiveMime = (fileData.mimetype || fileData.file_type || mime.lookup(fileData.filename) || "").toLowerCase();
    const isPdf = filenameLower.endsWith(".pdf") || effectiveMime.includes("pdf");

    let userEmail = "";
    try {
      userEmail = await resolveUserEmail(req);
    } catch (e) {
      userEmail = req.user?.email || "";
    }

    let watermarkText = "";
    try {
      watermarkText = await getActiveCopyrightText(userEmail);
    } catch (e) {
      watermarkText = "";
    }

    if (isPdf) {
      const fileBuffer = fs.readFileSync(filePath);
      let stampedBuffer = fileBuffer;
      try {
        stampedBuffer = await addPdfWatermark(fileBuffer, watermarkText, {
          userEmail,
          action: "PRINT",
        });
      } catch (wmErr) {
        console.warn("[Print] Could not apply watermark to PDF, returning original:", wmErr.message);
        stampedBuffer = fileBuffer;
      }

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${fileData.filename}"`);
      return res.send(stampedBuffer);
    }

    // If it's not a PDF, convert it to PDF (supports Images, Word, Excel, PPT, Text, etc.)
    console.log(`[Print Conversion] Converting ${fileData.filename} to PDF for printing`);
    let pdfBuffer = null;
    try {
      pdfBuffer = await performRealConversion(filePath, "pdf");
    } catch (convErr) {
      console.warn(`[Print Conversion] performRealConversion error on ${fileData.filename}:`, convErr.message);
      // Fallback: try convertTextToPdfNode if not already tried
      try {
        pdfBuffer = await convertTextToPdfNode(filePath);
      } catch (fallbackErr) {
        console.error(`[Print Conversion] Text fallback also failed:`, fallbackErr.message);
      }
    }

    if (!pdfBuffer) {
      return res.status(500).json({ message: "Failed to convert document to PDF for printing" });
    }

    let stampedBuffer = pdfBuffer;
    try {
      stampedBuffer = await addPdfWatermark(pdfBuffer, watermarkText, {
        userEmail,
        action: "PRINT",
      });
    } catch (wmErr) {
      console.warn("[Print] Could not apply watermark to converted PDF, returning raw converted:", wmErr.message);
      stampedBuffer = pdfBuffer;
    }

    const baseName = fileData.filename.replace(/\.[^/.]+$/, "");
    const pdfFilename = `${baseName}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${pdfFilename}"`);
    return res.send(stampedBuffer);

  } catch (error) {
    console.error("Print document endpoint error:", error);
    let msg = "Internal server error preparing document for print";
    if (error.message && (error.message.includes("ENOENT") || error.message.includes("LibreOffice"))) {
      msg = "LibreOffice is not installed or configured on the server. Please install LibreOffice to print Word/Excel documents.";
    }
    return res.status(500).json({ message: msg, error: error.message });
  }
};

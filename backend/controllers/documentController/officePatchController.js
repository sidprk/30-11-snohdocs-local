// documentController.js
// add comment
const db = require("../../db");
const path = require("path");
const fs = require("fs");
const axios = require("axios");
const FormData = require("form-data");
const mime = require("mime-types");
const XLSX = require("xlsx");
const UPLOAD_DIR = path.join(process.cwd(), "uploads");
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


exports.serverFile = async (req, res) => {
  const { id } = req.params;
  const versionNum = parseInt(req.query.versionNum) || 0;
  const userId = req.user ? (req.user.userId || req.user.id) : null;
  const userRole = (req.user?.role || "").toLowerCase();
  const isAdmin = userRole === "admin" || userRole === "super admin";

  try {
    let fileData;

    /* ---------------- FETCH ---------------- */
    let docOwnerId = null;
    if (versionNum === 0) {
      const [rows] = await db.query(
        `SELECT filename, filepath, user_id, file_type, metadata FROM documents WHERE id = ?`,
        [id]
      );

      if (!rows.length) {
        // Fallback: Check if id is a version id
        const [vRows] = await db.query(
          `SELECT v.filename, v.filepath, d.user_id, COALESCE(v.file_type, d.file_type) as file_type, v.metadata 
           FROM versions v 
           JOIN documents d ON v.document_id = d.id 
           WHERE v.id = ? LIMIT 1`,
          [id]
        );
        if (vRows.length > 0) {
          fileData = vRows[0];
          docOwnerId = fileData.user_id;
        } else {
          return res.status(404).json({ message: "Document not found" });
        }
      } else {
        fileData = rows[0];
        docOwnerId = fileData.user_id;
      }
    } else {
      let [rows] = await db.query(
        `SELECT v.filename, v.filepath, d.user_id, COALESCE(v.file_type, d.file_type) as file_type, v.metadata 
         FROM versions v 
         LEFT JOIN documents d ON v.document_id = d.id 
         WHERE (v.id = ? OR v.document_id = ?) AND v.version_number = ?`,
        [id, id, versionNum]
      );

      // Fallback: Check documents table directly if version not in versions table
      if (!rows.length) {
        const [docRows] = await db.query(
          `SELECT filename, filepath, user_id, file_type, metadata FROM documents WHERE id = ?`,
          [id]
        );
        if (docRows.length) {
          rows = docRows;
        }
      }

      if (!rows.length) {
        return res.status(404).json({ message: "Version or document not found" });
      }

      fileData = rows[0];
      docOwnerId = fileData.user_id;
    }

    /* ---------------- PATH ---------------- */
    const filePath = getFileAbsolutePath(fileData.filepath);

    if (!filePath || !fs.existsSync(filePath)) {
      console.error("❌ File not found:", filePath);
      return res.status(404).json({ message: "File not found on disk" });
    }

    /* ---------------- CONVERSION FOR .doc PREVIEW ---------------- */
    let finalPathToStream = filePath;
    let finalFilename = fileData.filename;
    let finalContentType = mime.lookup(finalFilename) || mime.lookup(filePath) || fileData.mimetype || "application/octet-stream";

    const asPdf = req.query.asPdf === "true";
    const fileExt = path.extname(fileData.filename).toLowerCase();
    const isOfficeDoc = [".docx", ".doc", ".xlsx", ".xls", ".pptx", ".ppt", ".odt", ".ods", ".odp", ".rtf", ".csv", ".txt"].includes(fileExt);

    if (asPdf && isOfficeDoc) {
      const baseName = path.basename(filePath, fileExt);
      const pdfPath = path.join(path.dirname(filePath), baseName + "_preview.pdf");

      if (fs.existsSync(pdfPath)) {
        finalPathToStream = pdfPath;
        finalContentType = "application/pdf";
        finalFilename = fileData.filename.replace(new RegExp(`\\${fileExt}$`, "i"), ".pdf");
      } else {
        console.log(`🔄 Converting ${fileExt} to PDF preview for redaction: ${filePath}`);
        try {
          const { performRealConversion } = require("../../services/document/conversionService");
          const pdfBuffer = await performRealConversion(filePath, "pdf");
          fs.writeFileSync(pdfPath, pdfBuffer);
          finalPathToStream = pdfPath;
          finalContentType = "application/pdf";
          finalFilename = fileData.filename.replace(new RegExp(`\\${fileExt}$`, "i"), ".pdf");
        } catch (convErr) {
          console.error("❌ Failed converting office doc to PDF preview:", convErr.message);
          return res.status(500).json({
            message: `Failed to convert document for masking preview: ${convErr.message}`,
          });
        }
      }
    } else if (fileData.filename.toLowerCase().endsWith(".doc")) {
      const baseName = path.basename(filePath, path.extname(filePath));
      const docxPath = path.join(path.dirname(filePath), baseName + ".docx");

      if (fs.existsSync(docxPath)) {
        finalPathToStream = docxPath;
        finalContentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        finalFilename = fileData.filename.replace(/\.doc$/i, ".docx");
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
            finalFilename = fileData.filename.replace(/\.doc$/i, ".docx");
          }
        } catch (convErr) {
          console.error("❌ Failed to convert .doc to DOCX:", convErr);
        }
      }
    } else if (fileData.filename.toLowerCase().endsWith(".ppt")) {
      const baseName = path.basename(filePath, path.extname(filePath));
      const pptxPath = path.join(path.dirname(filePath), baseName + ".pptx");

      if (fs.existsSync(pptxPath)) {
        finalPathToStream = pptxPath;
        finalContentType = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        finalFilename = fileData.filename.replace(/\.ppt$/i, ".pptx");
      } else {
        console.log(`🔄 Converting .ppt file to PPTX: ${filePath}`);
        try {
          const { runPowerPointComConvert, runLibreOfficeConvert } = require("../../services/document/conversionService");
          let pptxBuffer;
          try {
            pptxBuffer = await runPowerPointComConvert(filePath, "pptx");
          } catch (comErr) {
            pptxBuffer = await runLibreOfficeConvert(filePath, "pptx");
          }
          if (pptxBuffer && pptxBuffer.length > 0) {
            console.log(`✅ Conversion to PPTX successful! Writing cache.`);
            fs.writeFileSync(pptxPath, pptxBuffer);

            finalPathToStream = pptxPath;
            finalContentType = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
            finalFilename = fileData.filename.replace(/\.ppt$/i, ".pptx");
          }
        } catch (convErr) {
          console.error("❌ Failed to convert .ppt to PPTX:", convErr);
        }
      }
    }

    // 🔥 DEDUPLICATED ACTIVITY LOG (DOCUMENT VIEW)
    const [recentLogs] = await db.query(
      `SELECT id FROM activity_logs 
       WHERE user_id = ? AND action = 'VIEW' AND entity_id = ? AND entity_type = ? 
         AND created_at >= NOW() - INTERVAL 2 SECOND`,
      [userId || null, id, versionNum === 0 ? "document" : "version"]
    );

    if (!recentLogs || recentLogs.length === 0) {
      logActivity({
        userId: userId || null,
        module: MODULES.DOCUMENT,
        action: "VIEW",
        entityType: versionNum === 0 ? "document" : "version",
        entityId: id,
        description:
          versionNum === 0
            ? `Viewed document ${fileData.filename}`
            : `Viewed version v${versionNum} of document ${fileData.filename}`,
        req,
      });
    }

    /* ---------------- GLOBAL DOCUMENT TYPE REDACTION CHECK ---------------- */
    const { getDocumentRedactions } = require("../../services/maskingService");
    let globalRedactions = [];
    try {
      globalRedactions = await getDocumentRedactions(
        versionNum === 0 ? id : null,
        finalPathToStream,
        finalFilename,
        fileData.file_type,
        fileData.metadata
      );
    } catch (gErr) {
      console.warn("⚠️ Global document redaction check failed:", gErr.message);
    }

    /* ---------------- REDACTION CHECK FOR SHARED RECIPIENTS ---------------- */
    let parsedRedactions = [...globalRedactions];
    let sharerEmail = "";

    const sharedIdParam = req.query.sharedId ? parseInt(req.query.sharedId) : null;
    const isDocOwner = docOwnerId != null && userId != null && Number(docOwnerId) === Number(userId);

    // Check shared-recipient specific redactions
    if (!isDocOwner && userId) {
      let sharedRows = [];

      if (sharedIdParam) {
        const [rowsById] = await db.query(
          `SELECT sd.redaction_data, sd.shared_by, u.email as shared_by_email 
           FROM shared_documents sd
           LEFT JOIN userstable u ON sd.shared_by = u.id
           WHERE sd.id = ? LIMIT 1`,
          [sharedIdParam]
        );
        sharedRows = rowsById;
      }

      if (sharedRows.length === 0) {
        const [rowsByDoc] = await db.query(
          `SELECT sd.redaction_data, sd.shared_by, u.email as shared_by_email 
           FROM shared_documents sd
           LEFT JOIN userstable u ON sd.shared_by = u.id
           WHERE (sd.document_id = ? OR sd.version_id = ?) 
             AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
           ORDER BY sd.id DESC LIMIT 1`,
          [id, id, userId, userId]
        );
        sharedRows = rowsByDoc;
      }

      if (sharedRows.length > 0) {
        const isSharer = Number(sharedRows[0].shared_by) === Number(userId);
        if (!isSharer) {
          sharerEmail = sharedRows[0].shared_by_email || "";
          if (sharedRows[0].redaction_data) {
            try {
              const sharedReds = typeof sharedRows[0].redaction_data === "string"
                ? JSON.parse(sharedRows[0].redaction_data)
                : sharedRows[0].redaction_data;
              if (Array.isArray(sharedReds)) {
                parsedRedactions.push(...sharedReds);
              }
            } catch (e) {
              console.warn("Failed to parse shared redaction_data in serverFile:", e.message);
            }
          }
        }
      }
    }

    if (parsedRedactions && parsedRedactions.length > 0) {
      try {
        const {
          getWatermarkedBuffer,
          getActiveCopyrightText,
          resolveUserEmail,
        } = require("../../services/document/watermarkService");
        const viewerEmail = await resolveUserEmail(req);
        const { buffer: redactedBuffer, mime: outMime, filename: outFilename } = await getWatermarkedBuffer(
          finalPathToStream,
          finalFilename,
          "", // Only confidential bottom text
          {
            userEmail: sharerEmail || viewerEmail,
            action: "SHARE",
            redactions: parsedRedactions,
          }
        );

        const servedFilename = outFilename || (outMime === "application/pdf"
          ? `${path.basename(finalFilename, path.extname(finalFilename))}_masked.pdf`
          : finalFilename);

        res.setHeader("Content-Type", outMime || finalContentType);
        res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, X-New-Token, Content-Type, Content-Length");
        res.setHeader(
          "Content-Disposition",
          `inline; filename="${servedFilename}"`
        );
        return res.send(redactedBuffer);
      } catch (wmErr) {
        console.error("❌ Redaction application error in serverFile:", wmErr);
      }
    }

    /* ---------------- HEADERS ---------------- */
    res.setHeader("Content-Type", finalContentType);
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${finalFilename}"`
    );

    /* ---------------- STREAM ---------------- */
    const fileStream = fs.createReadStream(finalPathToStream);

    fileStream.on("error", (err) => {
      console.error("❌ Stream error:", err);
      res.status(500).end();
    });

    fileStream.pipe(res);
  } catch (error) {
    console.error("❌ API ERROR:", error);
    res.status(500).json({ message: "Failed to serve file" });
  }
};


exports.getPatches = async (req, res) => {
  const { documentId } = req.params;
  try {
    const [rows] = await db.query(
      `SELECT sheet_index AS sheetIndex, row_index AS rowIndex, col_index AS colIndex, value 
       FROM excel_cell_edits
       WHERE document_id = ?`,
      [documentId]
    );
    res.json({ patches: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to fetch patches" });
  }
};

// putPatches — only saves patches to DB (bulk). Does NOT create merged file.
// If you want Save to also create merged file, call saveDocumentAndPatches below instead.

exports.putPatches = async (req, res) => {
  const { documentId, patches } = req.body;
  if (!documentId || !Array.isArray(patches))
    return res.status(400).send({ error: "Invalid payload" });

  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();

    const { sql, values } = buildBulkInsertSQL(
      documentId,
      patches,
      req.user?.id || null
    );
    await conn.query(sql, values);

    await conn.commit();
    res.json({ ok: true });
  } catch (error) {
    if (conn) await conn.rollback();
    console.error(error);
    res.status(500).json({ message: "Save failed" });
  } finally {
    if (conn) conn.release();
  }
};

// MAIN: save patches AND produce merged xlsx file and update documents table
// Endpoint: POST /api/documents/:documentId/save
// Body: { patches: [...] }
// Behavior: save patches, read original file, apply patches, write new file, update documents row

exports.saveDocumentAndPatches = async (req, res) => {
  const documentId = parseInt(req.params.documentId, 10);
  const { patches } = req.body;

  console.log("patches", patches);

  if (!documentId || !Array.isArray(patches))
    return res.status(400).json({ error: "Invalid request" });

  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();

    // 1) save patches (bulk)
    if (patches.length) {
      const { sql, values } = buildBulkInsertSQL(
        documentId,
        patches,
        req.user?.id || null
      );
      await conn.query(sql, values);
    }

    // 2) fetch current document metadata
    const [docRows] = await conn.query(
      "SELECT id, filename FROM documents WHERE id = ?",
      [documentId]
    );
    if (!docRows.length) {
      await conn.rollback();
      return res.status(404).json({ error: "Document not found" });
    }
    const doc = docRows[0];
    const originalStorageName = doc.filename;
    const originalPath = path.join(UPLOAD_DIR, originalStorageName);

    if (!fs.existsSync(originalPath)) {
      // No physical file — commit patches but inform caller
      await conn.commit();
      return res.status(200).json({
        ok: true,
        warning: "Patches saved but original file not found to merge.",
      });
    }

    // 3) read workbook
    const workbook = XLSX.readFile(originalPath, {
      cellDates: true,
      dateNF: "yyyy-mm-dd",
    });
    const sheetNames = workbook.SheetNames;

    // 4) apply patches
    // ASSUMPTION: rowIndex and colIndex are 1-based (Excel style).
    // If your stored values are 0-based, change to { r: p.rowIndex, c: p.colIndex }
    for (const p of patches) {
      const sheetIdx = parseInt(p.sheetIndex, 10) || 0;
      if (sheetIdx < 0 || sheetIdx >= sheetNames.length) continue; // skip invalid
      const sheetName = sheetNames[sheetIdx];
      const ws = workbook.Sheets[sheetName] || {};
      // Use sheet_add_aoa to write into cell at origin (r,c) zero-based:
      const origin = {
        r: parseInt(p.rowIndex, 10) - 1,
        c: parseInt(p.colIndex, 10) - 1,
      };
      XLSX.utils.sheet_add_aoa(ws, [[p.value]], { origin });
      workbook.Sheets[sheetName] = ws;
    }

    // 5) write merged workbook to a new file
    const ext = path.extname(doc.filename) || ".xlsx";
    const newName = doc.filename;
    const newPath = path.join(UPLOAD_DIR, newName);
    XLSX.writeFile(workbook, newPath);

    // 6) update documents table to point to new file
    const relPath = `/uploads/${doc.filename}`;
    await conn.query(
      `UPDATE documents SET filename = ?, filepath = ?, updated_at = NOW() WHERE id = ?`,
      [doc.filename, relPath, documentId]
    );

    // optional: delete old physical file (safe guard: don't delete if name equals newName)
    try {
      if (originalStorageName && originalStorageName !== newName) {
        const oldPath = path.join(UPLOAD_DIR, originalStorageName);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }
    } catch (e) {
      // log but do not abort
      console.warn("Failed to delete old file", e);
    }

    await conn.commit();
    res.json({ ok: true, id: documentId, url: relPath });
  } catch (error) {
    if (conn) await conn.rollback();
    console.error(error);
    res.status(500).json({ message: "Save and merge failed" });
  } finally {
    if (conn) conn.release();
  }
};

// upload document (fixed UPLOAD_DIR usage)
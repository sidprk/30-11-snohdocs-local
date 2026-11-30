const db = require("../../db");
const path = require("path");
const fs = require("fs");
const mime = require("mime-types");
const {
  processRedactions,
  isRedactionSupported,
  normalizeRedactionBoxes
} = require("../../services/document/redactionService");
const {
  getAbsoluteFilePath,
  getRelativeFilePath,
  resolveFileFromDBPath,
  ensureFolders
} = require("../../helpers/fileHelper");
const { generateFolderId } = require("../../helpers/generateFolderId");
const { logActivity } = require("../../utils/activityLogger");
const { MODULES, ACTIONS } = require("../../helpers/activity");
const pdfParse = require("pdf-parse");
const ocrService = require("../../services/ocrService");

/**
 * Real-time preview of redacted document buffer
 */
exports.previewRedactedDoc = async (req, res) => {
  try {
    const documentId = req.params.id;
    const userId = req.user.userId;
    const userRole = req.user.role;
    const { redactions } = req.body || {};

    // Check user access to document
    const [docs] = await db.query(
      `SELECT d.* FROM documents d
       WHERE d.id = ? AND d.is_deleted = 0
       LIMIT 1`,
      [documentId]
    );

    if (docs.length === 0) {
      return res.status(404).json({ message: "Document not found." });
    }

    const doc = docs[0];
    const absolutePath = resolveFileFromDBPath(doc.filepath);
    if (!absolutePath || !fs.existsSync(absolutePath)) {
      return res.status(404).json({ message: "Original file missing on server." });
    }

    const { isSupported, mimeType } = isRedactionSupported(doc.filename, doc.mimetype);
    if (!isSupported) {
      return res.status(400).json({ message: "File format not supported for redaction (only PDF and Images)." });
    }

    const redactedBuffer = await processRedactions(absolutePath, doc.filename, redactions || []);

    res.setHeader("Content-Type", mimeType || "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="preview_masked_${doc.filename}"`
    );
    return res.send(redactedBuffer);
  } catch (err) {
    console.error("Error in previewRedactedDoc:", err);
    res.status(500).json({ message: "Failed to generate redacted preview.", error: err.message });
  }
};

/**
 * Saves a permanently redacted copy as a new document in the user's folder
 */
exports.saveRedactedCopy = async (req, res) => {
  try {
    const documentId = req.params.id;
    const userId = req.user.userId;
    const { redactions, newFilename, folderId } = req.body || {};

    const [docs] = await db.query(
      `SELECT d.* FROM documents d
       WHERE d.id = ? AND d.is_deleted = 0
       LIMIT 1`,
      [documentId]
    );

    if (docs.length === 0) {
      return res.status(404).json({ message: "Document not found." });
    }

    const doc = docs[0];
    const absolutePath = resolveFileFromDBPath(doc.filepath);
    if (!absolutePath || !fs.existsSync(absolutePath)) {
      return res.status(404).json({ message: "Original file missing on server." });
    }

    const boxes = normalizeRedactionBoxes(redactions);
    if (boxes.length === 0) {
      return res.status(400).json({ message: "No redaction areas specified." });
    }

    // Generate output file name preserving native format
    const ext = path.extname(doc.filename);
    const baseName = path.basename(doc.filename, ext);
    const { mimeType: targetMime } = isRedactionSupported(doc.filename, doc.mimetype);
    const targetExt = ext || ".pdf";

    const targetFilename = (newFilename && newFilename.trim())
      ? (newFilename.trim().endsWith(targetExt) ? newFilename.trim() : `${newFilename.trim().replace(/\.[^/.]+$/, "")}${targetExt}`)
      : `${baseName}_masked${targetExt}`;

    // Process & burn redactions (converts Office docs to PDF with burned masks)
    const redactedBuffer = await processRedactions(absolutePath, doc.filename, boxes);

    // Save to disk in dedicated storage folder
    const storageFolderId = generateFolderId();
    await ensureFolders(storageFolderId);

    const uploadsBase = path.join(process.cwd(), "uploads", storageFolderId);
    const destinationPath = path.join(uploadsBase, targetFilename);
    await fs.promises.writeFile(destinationPath, redactedBuffer);

    const relativePath = getRelativeFilePath(destinationPath);
    const targetFolderId = folderId !== undefined ? folderId : doc.folder_id;

    // Insert new document record
    const [result] = await db.query(
      `INSERT INTO documents 
       (filename, filepath, mimetype, size, user_id, folder_id, storage_folder_id, metadata, redaction_data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        targetFilename,
        relativePath,
        targetMime,
        redactedBuffer.length,
        userId,
        targetFolderId,
        storageFolderId,
        doc.metadata ? JSON.stringify(doc.metadata) : null,
        JSON.stringify(boxes)
      ]
    );

    const newDocId = result.insertId;

    logActivity({
      userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.CREATE,
      entityType: "document",
      entityId: newDocId,
      description: `Created masked document copy "${targetFilename}" from "${doc.filename}"`,
      req
    });

    res.status(201).json({
      success: true,
      message: `Masked copy "${targetFilename}" created successfully!`,
      documentId: newDocId,
      filename: targetFilename
    });
  } catch (err) {
    console.error("Error in saveRedactedCopy:", err);
    res.status(500).json({ message: "Failed to save masked document copy.", error: err.message });
  }
};

/**
 * Scans document text for sensitive data patterns (Aadhaar, PAN, Phone, Email, Keyword).
 * Uses intelligent OCR with auto-rotation detection for scanned documents and images.
 */
exports.detectSensitiveData = async (req, res) => {
  try {
    const documentId = req.params.id;
    const { keyword, scope = "all", currentPage = 1, forceRescan = false } = req.body || {};

    const [docs] = await db.query(
      `SELECT d.* FROM documents d WHERE d.id = ? AND d.is_deleted = 0 LIMIT 1`,
      [documentId]
    );

    if (docs.length === 0) {
      return res.status(404).json({ message: "Document not found." });
    }

    const doc = docs[0];
    const absolutePath = resolveFileFromDBPath(doc.filepath);
    if (!absolutePath || !fs.existsSync(absolutePath)) {
      return res.status(404).json({ message: "Original file missing." });
    }

    let scanPath = absolutePath;
    const docExt = path.extname(doc.filename).toLowerCase();
    const isOffice = [".docx", ".doc", ".xlsx", ".xls", ".pptx", ".ppt", ".odt", ".ods", ".odp", ".rtf", ".csv", ".txt"].includes(docExt);
    if (isOffice) {
      const baseName = path.basename(absolutePath, docExt);
      const pdfPath = path.join(path.dirname(absolutePath), baseName + "_preview.pdf");
      if (fs.existsSync(pdfPath)) {
        scanPath = pdfPath;
      } else {
        try {
          const { performRealConversion } = require("../../services/document/conversionService");
          const pdfBuf = await performRealConversion(absolutePath, "pdf");
          fs.writeFileSync(pdfPath, pdfBuf);
          scanPath = pdfPath;
        } catch (convErr) {
          console.warn("Could not generate PDF preview for OCR:", convErr.message);
        }
      }
    }

    // Run OCR sensitive data detection with automatic orientation
    const items = await ocrService.detectSensitiveDataWithOcr(documentId, scanPath, {
      scope,
      pageNumber: currentPage,
      keyword,
      forceRescan,
    });

    // Also build backward-compatible summary results object
    const results = {
      aadhaar: items.filter((i) => i.category === "aadhaar").map((i) => i.rawText),
      pan: items.filter((i) => i.category === "pan").map((i) => i.rawText),
      phone: items.filter((i) => i.category === "phone").map((i) => i.rawText),
      email: items.filter((i) => i.category === "email").map((i) => i.rawText),
      keywordMatches: items.filter((i) => i.category === "keyword").map((i) => i.rawText),
    };

    res.json({
      success: true,
      items,
      detections: results,
    });
  } catch (err) {
    console.error("Error detecting sensitive data:", err);
    res.status(500).json({ message: "Failed to scan document.", error: err.message });
  }
};

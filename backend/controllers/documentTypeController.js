const db = require("../db");
const fs = require("fs");
const path = require("path");
const { OpenAI } = require("openai");
const pdfParse = require("pdf-parse");
const mammoth = require("mammoth");
const XLSX = require("xlsx");
const {
  maskValue,
  maskMetadata,
  invalidateMaskingCache,
  normalizeKey,
} = require("../services/maskingService");

// Temporary sample storage directory (strictly temporary, never permanent DMS storage)
const SAMPLE_UPLOAD_DIR = path.join(process.cwd(), "temp", "sample_uploads");
if (!fs.existsSync(SAMPLE_UPLOAD_DIR)) {
  fs.mkdirSync(SAMPLE_UPLOAD_DIR, { recursive: true });
}

// Azure OpenAI client setup
let openaiClient = null;
function getOpenAIClient() {
  if (!openaiClient && process.env.AZURE_OPENAI_ENDPOINT && process.env.AZURE_OPENAI_API_KEY) {
    openaiClient = new OpenAI({
      apiKey: process.env.AZURE_OPENAI_API_KEY,
      baseURL: process.env.AZURE_OPENAI_ENDPOINT,
      defaultHeaders: {
        "api-key": process.env.AZURE_OPENAI_API_KEY,
      },
    });
  }
  return openaiClient;
}

/**
 * Helper to slugify names into standard database keys (e.g. "Aadhaar Card" -> "aadhaar_card")
 */
function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Validates actual file type by checking magic bytes buffer
 */
function validateMagicBytes(buffer, originalname) {
  const ext = path.extname(originalname).toLowerCase();
  if (!buffer || buffer.length < 4) return { valid: false, message: "File is empty or corrupted" };

  // PDF: %PDF (25 50 44 46)
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return { valid: true, detectedExt: ".pdf" };
  }

  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { valid: true, detectedExt: ".png" };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, detectedExt: ".jpg" };
  }

  // ZIP-based (DOCX, XLSX): PK.. (50 4B 03 04)
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    if ([".docx", ".xlsx"].includes(ext)) {
      return { valid: true, detectedExt: ext };
    }
    return { valid: true, detectedExt: ".docx" };
  }

  // Legacy MS-CFB (DOC, XLS): D0 CF 11 E0
  if (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) {
    if ([".doc", ".xls"].includes(ext)) {
      return { valid: true, detectedExt: ext };
    }
    return { valid: true, detectedExt: ".doc" };
  }

  // Allow supported text or extension match if header check is inconclusive
  const allowedExts = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".png", ".jpg", ".jpeg"];
  if (allowedExts.includes(ext)) {
    return { valid: true, detectedExt: ext };
  }

  return { valid: false, message: `Unsupported file type: ${ext}` };
}

/**
 * Extracts plain text from sample file for AI schema analysis
 */
async function extractTextFromSample(filePath, originalname) {
  const ext = path.extname(originalname).toLowerCase();
  let text = "";

  try {
    if (ext === ".pdf") {
      const buffer = fs.readFileSync(filePath);
      const parsed = await pdfParse(buffer);
      text = parsed.text || "";
    } else if (ext === ".docx") {
      const buffer = fs.readFileSync(filePath);
      const res = await mammoth.extractRawText({ buffer });
      text = res.value || "";
    } else if (ext === ".xlsx" || ext === ".xls") {
      const workbook = XLSX.readFile(filePath);
      const sheetTexts = [];
      for (const sheetName of workbook.SheetNames.slice(0, 3)) {
        const sheet = workbook.Sheets[sheetName];
        sheetTexts.push(XLSX.utils.sheet_to_txt(sheet));
      }
      text = sheetTexts.join("\n");
    } else if ([".png", ".jpg", ".jpeg"].includes(ext)) {
      // Use Tesseract OCR
      try {
        const Tesseract = require("tesseract.js");
        const backendRoot = path.join(__dirname, "..");
        const worker = await Tesseract.createWorker("eng", 1, {
          langPath: backendRoot,
          cachePath: backendRoot,
        });
        const ret = await worker.recognize(filePath);
        text = ret.data.text || "";
        await worker.terminate();
      } catch (ocrErr) {
        console.warn("Sample image OCR warning:", ocrErr.message);
      }
    } else if (ext === ".doc") {
      // Try LibreOffice or fallback
      try {
        const { runLibreOfficeConvert } = require("../services/document/conversionService");
        const pdfBuf = await runLibreOfficeConvert(filePath, "pdf");
        const parsed = await pdfParse(pdfBuf);
        text = parsed.text || "";
      } catch (docErr) {
        console.warn("Sample .doc conversion warning:", docErr.message);
      }
    }
  } catch (err) {
    console.error("Text extraction failed on sample:", err.message);
  }

  return text.trim();
}

/**
 * Intelligent field matching helper
 * Returns matched existing field or null
 */
function findMatchingField(extractedField, existingFields) {
  const normExtLabel = normalizeKey(extractedField.field_label);
  const normExtKey = normalizeKey(extractedField.field_key);
  const extAliases = (extractedField.aliases || []).map((a) => normalizeKey(a));

  for (const ex of existingFields) {
    const normExLabel = normalizeKey(ex.field_label);
    const normExKey = normalizeKey(ex.field_key);
    let exAliases = [];
    try {
      exAliases = (typeof ex.aliases === "string" ? JSON.parse(ex.aliases) : (ex.aliases || [])).map((a) => normalizeKey(a));
    } catch (_) {}

    // 1. Exact key match
    if (normExtKey && normExtKey === normExKey) {
      return ex;
    }

    // 2. Exact label match
    if (normExtLabel && normExtLabel === normExLabel) {
      return ex;
    }

    // 3. Alias match
    if (exAliases.includes(normExtLabel) || exAliases.includes(normExtKey)) {
      return ex;
    }

    if (extAliases.includes(normExLabel) || extAliases.includes(normExKey)) {
      return ex;
    }
  }

  return null;
}

// =========================================================================
// API CONTROLLER METHODS
// =========================================================================

/**
 * GET /api/document-types
 * List all document types with field counts and masked field counts
 */
exports.getAllDocumentTypes = async (req, res) => {
  try {
    const { category, search, status = "active" } = req.query;

    let query = `
      SELECT 
        dt.id,
        dt.type_key,
        dt.name,
        dt.category,
        dt.description,
        dt.source,
        dt.status,
        dt.created_at,
        dt.updated_at,
        COUNT(f.id) AS total_fields,
        SUM(CASE WHEN f.is_masked = 1 THEN 1 ELSE 0 END) AS masked_fields_count
      FROM document_types dt
      LEFT JOIN document_type_fields f ON f.document_type_id = dt.id AND f.status = 'active'
      WHERE 1=1
    `;
    const params = [];

    if (status && status !== "all") {
      query += " AND dt.status = ?";
      params.push(status);
    }

    if (category && category !== "all") {
      query += " AND LOWER(dt.category) = ?";
      params.push(category.toLowerCase().trim());
    }

    if (search && search.trim()) {
      query += " AND (LOWER(dt.name) LIKE ? OR LOWER(dt.type_key) LIKE ? OR LOWER(dt.description) LIKE ?)";
      const term = `%${search.trim().toLowerCase()}%`;
      params.push(term, term, term);
    }

    query += ` GROUP BY dt.id ORDER BY dt.category ASC, dt.name ASC`;

    const [types] = await db.query(query, params);

    // Fetch distinct categories for filter dropdowns
    const [categories] = await db.query(
      `SELECT DISTINCT category FROM document_types WHERE status = 'active' ORDER BY category ASC`
    );

    res.json({
      success: true,
      documentTypes: types.map((t) => ({
        ...t,
        total_fields: Number(t.total_fields || 0),
        masked_fields_count: Number(t.masked_fields_count || 0),
      })),
      categories: categories.map((c) => c.category),
    });
  } catch (err) {
    console.error("Error in getAllDocumentTypes:", err);
    res.status(500).json({ success: false, message: "Failed to fetch document types", error: err.message });
  }
};

/**
 * GET /api/document-types/:id
 * Get single document type with all fields
 */
exports.getDocumentTypeById = async (req, res) => {
  try {
    const { id } = req.params;

    const [types] = await db.query(
      `SELECT id, type_key, name, category, description, source, status, created_at, updated_at
       FROM document_types WHERE id = ? LIMIT 1`,
      [id]
    );

    if (types.length === 0) {
      return res.status(404).json({ success: false, message: "Document type not found" });
    }

    const docType = types[0];

    const [fields] = await db.query(
      `SELECT id, document_type_id, field_key, field_label, field_type, 
              is_required, is_sensitive, is_masked, aliases, source, status, created_at, updated_at
       FROM document_type_fields
       WHERE document_type_id = ? AND status = 'active'
       ORDER BY is_required DESC, field_label ASC`,
      [id]
    );

    const formattedFields = fields.map((f) => ({
      ...f,
      is_required: Boolean(f.is_required),
      is_sensitive: Boolean(f.is_sensitive),
      is_masked: Boolean(f.is_masked),
      aliases: typeof f.aliases === "string" ? JSON.parse(f.aliases || "[]") : (f.aliases || []),
    }));

    res.json({
      success: true,
      documentType: {
        ...docType,
        fields: formattedFields,
      },
    });
  } catch (err) {
    console.error("Error in getDocumentTypeById:", err);
    res.status(500).json({ success: false, message: "Failed to fetch document type", error: err.message });
  }
};

/**
 * POST /api/document-types
 * Manual document type creation with dynamic fields (Tab 2)
 */
exports.createDocumentType = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { name, category, description, fields = [] } = req.body;
    const userId = req.user?.userId || null;

    if (!name || !name.trim()) {
      connection.release();
      return res.status(400).json({ success: false, message: "Document Type Name is required" });
    }

    const typeKey = slugify(name);
    if (!typeKey) {
      connection.release();
      return res.status(400).json({ success: false, message: "Invalid Document Type Name" });
    }

    // Check for duplicate type key
    const [existing] = await connection.query(
      "SELECT id FROM document_types WHERE type_key = ? LIMIT 1",
      [typeKey]
    );

    if (existing.length > 0) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: `A document type with key "${typeKey}" already exists. Please choose a different name.`,
      });
    }

    await connection.beginTransaction();

    const cleanCategory = (category || "general").trim().toLowerCase();
    const [insertResult] = await connection.query(
      `INSERT INTO document_types (type_key, name, category, description, source, status, created_by)
       VALUES (?, ?, ?, ?, 'manual', 'active', ?)`,
      [typeKey, name.trim(), cleanCategory, description ? description.trim() : null, userId]
    );

    const docTypeId = insertResult.insertId;

    // Check field keys for duplicates within this document type
    const seenFieldKeys = new Set();
    const createdFields = [];

    for (const field of fields) {
      const rawKey = field.field_key || slugify(field.field_label);
      const cleanKey = slugify(rawKey);

      if (!cleanKey) continue;

      if (seenFieldKeys.has(cleanKey)) {
        await connection.rollback();
        connection.release();
        return res.status(400).json({
          success: false,
          message: `Duplicate field key "${cleanKey}" detected in request. Every field within a document type must have a unique key.`,
        });
      }
      seenFieldKeys.add(cleanKey);

      const fieldLabel = (field.field_label || cleanKey).trim();
      const fieldType = (field.field_type || "text").trim().toLowerCase();
      const isRequired = Boolean(field.is_required) ? 1 : 0;
      const isSensitive = Boolean(field.is_sensitive) ? 1 : 0;
      // Default to false unless explicitly set by user in the manual form
      const isMasked = Boolean(field.is_masked) ? 1 : 0;
      const aliases = JSON.stringify(Array.isArray(field.aliases) ? field.aliases : []);

      const [fResult] = await connection.query(
        `INSERT INTO document_type_fields
         (document_type_id, field_key, field_label, field_type, is_required, is_sensitive, is_masked, aliases, source, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'active')`,
        [docTypeId, cleanKey, fieldLabel, fieldType, isRequired, isSensitive, isMasked, aliases]
      );

      createdFields.push({
        id: fResult.insertId,
        field_key: cleanKey,
        field_label: fieldLabel,
        field_type: fieldType,
        is_required: Boolean(isRequired),
        is_sensitive: Boolean(isSensitive),
        is_masked: Boolean(isMasked),
      });
    }

    await connection.commit();
    connection.release();

    invalidateMaskingCache(docTypeId);

    res.status(201).json({
      success: true,
      message: `Document type "${name}" created successfully with ${createdFields.length} fields!`,
      documentType: {
        id: docTypeId,
        type_key: typeKey,
        name: name.trim(),
        category: cleanCategory,
        description,
        fields: createdFields,
      },
    });
  } catch (err) {
    await connection.rollback();
    connection.release();
    console.error("Error creating document type:", err);
    res.status(500).json({ success: false, message: "Failed to create document type", error: err.message });
  }
};

/**
 * PUT /api/document-types/:id
 * Update document type details
 */
exports.updateDocumentType = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, category, description, status } = req.body;

    const [types] = await db.query("SELECT * FROM document_types WHERE id = ? LIMIT 1", [id]);
    if (types.length === 0) {
      return res.status(404).json({ success: false, message: "Document type not found" });
    }

    const updates = [];
    const params = [];

    if (name && name.trim()) {
      updates.push("name = ?");
      params.push(name.trim());
    }
    if (category && category.trim()) {
      updates.push("category = ?");
      params.push(category.trim().toLowerCase());
    }
    if (description !== undefined) {
      updates.push("description = ?");
      params.push(description ? description.trim() : null);
    }
    if (status && ["active", "inactive"].includes(status)) {
      updates.push("status = ?");
      params.push(status);
    }

    if (updates.length > 0) {
      params.push(id);
      await db.query(`UPDATE document_types SET ${updates.join(", ")} WHERE id = ?`, params);
    }

    await invalidateMaskingCache(id);

    try {
      const { getIO } = require("../socket");
      const io = getIO();
      if (io) {
        io.emit("maskingConfigUpdated", { docTypeId: Number(id) });
      }
    } catch (_) {}

    res.json({ success: true, message: "Document type updated successfully" });
  } catch (err) {
    console.error("Error in updateDocumentType:", err);
    res.status(500).json({ success: false, message: "Failed to update document type", error: err.message });
  }
};

/**
 * DELETE /api/document-types/:id
 * Soft deactivates document type
 */
exports.deleteDocumentType = async (req, res) => {
  try {
    const { id } = req.params;
    const [types] = await db.query("SELECT * FROM document_types WHERE id = ? LIMIT 1", [id]);

    if (types.length === 0) {
      return res.status(404).json({ success: false, message: "Document type not found" });
    }

    await db.query("UPDATE document_types SET status = 'inactive' WHERE id = ?", [id]);
    await invalidateMaskingCache(id);

    try {
      const { getIO } = require("../socket");
      const io = getIO();
      if (io) {
        io.emit("maskingConfigUpdated", { docTypeId: Number(id) });
      }
    } catch (_) {}

    res.json({ success: true, message: "Document type deactivated successfully" });
  } catch (err) {
    console.error("Error in deleteDocumentType:", err);
    res.status(500).json({ success: false, message: "Failed to deactivate document type", error: err.message });
  }
};

/**
 * GET /api/document-types/:id/fields
 * Get fields of a document type
 */
exports.getFieldsByDocumentTypeId = async (req, res) => {
  try {
    const { id } = req.params;
    const [fields] = await db.query(
      `SELECT id, document_type_id, field_key, field_label, field_type, 
              is_required, is_sensitive, is_masked, aliases, source, status, created_at, updated_at
       FROM document_type_fields
       WHERE document_type_id = ? AND status = 'active'
       ORDER BY is_required DESC, field_label ASC`,
      [id]
    );

    res.json({
      success: true,
      fields: fields.map((f) => ({
        ...f,
        is_required: Boolean(f.is_required),
        is_sensitive: Boolean(f.is_sensitive),
        is_masked: Boolean(f.is_masked),
        aliases: typeof f.aliases === "string" ? JSON.parse(f.aliases || "[]") : (f.aliases || []),
      })),
    });
  } catch (err) {
    console.error("Error in getFieldsByDocumentTypeId:", err);
    res.status(500).json({ success: false, message: "Failed to fetch fields", error: err.message });
  }
};

/**
 * POST /api/document-types/:id/fields
 * Add single or multiple dynamic fields to existing document type
 */
exports.addFieldsToDocumentType = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { id } = req.params;
    const fields = Array.isArray(req.body.fields) ? req.body.fields : [req.body];

    const [types] = await connection.query("SELECT id FROM document_types WHERE id = ? LIMIT 1", [id]);
    if (types.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: "Document type not found" });
    }

    await connection.beginTransaction();

    const added = [];
    const skipped = [];

    for (const f of fields) {
      const fieldKey = slugify(f.field_key || f.field_label);
      if (!fieldKey) continue;

      const [existing] = await connection.query(
        "SELECT id FROM document_type_fields WHERE document_type_id = ? AND field_key = ? LIMIT 1",
        [id, fieldKey]
      );

      if (existing.length > 0) {
        skipped.push(fieldKey);
        continue;
      }

      const fieldLabel = (f.field_label || fieldKey).trim();
      const fieldType = (f.field_type || "text").trim().toLowerCase();
      const isRequired = Boolean(f.is_required) ? 1 : 0;
      const isSensitive = Boolean(f.is_sensitive) ? 1 : 0;
      // Default to false strictly
      const isMasked = Boolean(f.is_masked) ? 1 : 0;
      const aliases = JSON.stringify(Array.isArray(f.aliases) ? f.aliases : []);

      const [ins] = await connection.query(
        `INSERT INTO document_type_fields 
         (document_type_id, field_key, field_label, field_type, is_required, is_sensitive, is_masked, aliases, source, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'active')`,
        [id, fieldKey, fieldLabel, fieldType, isRequired, isSensitive, isMasked, aliases]
      );

      added.push({
        id: ins.insertId,
        field_key: fieldKey,
        field_label: fieldLabel,
        is_masked: Boolean(isMasked),
      });
    }

    await connection.commit();
    connection.release();

    await invalidateMaskingCache(id);

    try {
      const { getIO } = require("../socket");
      const io = getIO();
      if (io) {
        io.emit("maskingConfigUpdated", { docTypeId: Number(id) });
      }
    } catch (_) {}

    res.json({
      success: true,
      message: `Added ${added.length} new field(s). ${skipped.length > 0 ? `Skipped ${skipped.length} existing duplicate(s).` : ""}`,
      addedFields: added,
      skippedFields: skipped,
    });
  } catch (err) {
    await connection.rollback();
    connection.release();
    console.error("Error adding fields to document type:", err);
    res.status(500).json({ success: false, message: "Failed to add fields", error: err.message });
  }
};

/**
 * PUT /api/document-type-fields/:id
 * Update individual field definition
 */
exports.updateField = async (req, res) => {
  try {
    const { id } = req.params;
    const { field_label, field_type, is_required, is_sensitive, aliases, status } = req.body;

    const [existing] = await db.query(
      "SELECT id, document_type_id FROM document_type_fields WHERE id = ? LIMIT 1",
      [id]
    );

    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: "Field not found" });
    }

    const updates = [];
    const params = [];

    if (field_label && field_label.trim()) {
      updates.push("field_label = ?");
      params.push(field_label.trim());
    }
    if (field_type && field_type.trim()) {
      updates.push("field_type = ?");
      params.push(field_type.trim().toLowerCase());
    }
    if (is_required !== undefined) {
      updates.push("is_required = ?");
      params.push(Boolean(is_required) ? 1 : 0);
    }
    if (is_sensitive !== undefined) {
      updates.push("is_sensitive = ?");
      params.push(Boolean(is_sensitive) ? 1 : 0);
    }
    if (aliases !== undefined) {
      updates.push("aliases = ?");
      params.push(JSON.stringify(Array.isArray(aliases) ? aliases : []));
    }
    if (status && ["active", "inactive"].includes(status)) {
      updates.push("status = ?");
      params.push(status);
    }

    if (updates.length > 0) {
      params.push(id);
      await db.query(`UPDATE document_type_fields SET ${updates.join(", ")} WHERE id = ?`, params);
    }

    invalidateMaskingCache(existing[0].document_type_id);

    res.json({ success: true, message: "Field updated successfully" });
  } catch (err) {
    console.error("Error in updateField:", err);
    res.status(500).json({ success: false, message: "Failed to update field", error: err.message });
  }
};

/**
 * DELETE /api/document-type-fields/:id
 * Soft delete or remove field
 */
exports.deleteField = async (req, res) => {
  try {
    const { id } = req.params;
    const [existing] = await db.query(
      "SELECT id, document_type_id FROM document_type_fields WHERE id = ? LIMIT 1",
      [id]
    );

    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: "Field not found" });
    }

    await db.query("UPDATE document_type_fields SET status = 'inactive' WHERE id = ?", [id]);
    invalidateMaskingCache(existing[0].document_type_id);

    res.json({ success: true, message: "Field removed successfully" });
  } catch (err) {
    console.error("Error in deleteField:", err);
    res.status(500).json({ success: false, message: "Failed to remove field", error: err.message });
  }
};

/**
 * PUT /api/document-types/:id/masking
 * Centralized API to save field masking configuration for a document type.
 * STRICT: Masks apply globally to all users.
 */
exports.updateMaskingConfiguration = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { id } = req.params;
    const { fieldMasks, maskedFieldIds, fields } = req.body;

    const [types] = await connection.query("SELECT id, name FROM document_types WHERE id = ? LIMIT 1", [id]);
    if (types.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: "Document type not found" });
    }

    await connection.beginTransaction();

    if (Array.isArray(maskedFieldIds)) {
      // 1. Reset all fields of this doc type to 0
      await connection.query(
        "UPDATE document_type_fields SET is_masked = 0 WHERE document_type_id = ?",
        [id]
      );

      // 2. Set is_masked = 1 for selected IDs
      if (maskedFieldIds.length > 0) {
        await connection.query(
          "UPDATE document_type_fields SET is_masked = 1 WHERE document_type_id = ? AND id IN (?)",
          [id, maskedFieldIds]
        );
      }
    } else if (fieldMasks && typeof fieldMasks === "object") {
      // Object format: { [fieldId]: true/false }
      for (const [fieldId, isMasked] of Object.entries(fieldMasks)) {
        await connection.query(
          "UPDATE document_type_fields SET is_masked = ? WHERE document_type_id = ? AND id = ?",
          [Boolean(isMasked) ? 1 : 0, id, fieldId]
        );
      }
    } else if (Array.isArray(fields)) {
      // Array format: [{ id, is_masked }]
      for (const f of fields) {
        if (f.id) {
          await connection.query(
            "UPDATE document_type_fields SET is_masked = ? WHERE document_type_id = ? AND id = ?",
            [Boolean(f.is_masked) ? 1 : 0, id, f.id]
          );
        }
      }
    } else {
      await connection.rollback();
      connection.release();
      return res.status(400).json({ success: false, message: "No valid masking payload provided" });
    }

    await connection.commit();
    connection.release();

    await invalidateMaskingCache(id);

    try {
      const { getIO } = require("../socket");
      const io = getIO();
      if (io) {
        io.emit("maskingConfigUpdated", { docTypeId: Number(id) });
      }
    } catch (_) {}

    // Fetch updated fields to return fresh state
    const [updatedFields] = await db.query(
      `SELECT id, field_key, field_label, field_type, is_required, is_sensitive, is_masked 
       FROM document_type_fields 
       WHERE document_type_id = ? AND status = 'active'
       ORDER BY is_required DESC, field_label ASC`,
      [id]
    );

    res.json({
      success: true,
      message: `Masking configuration for "${types[0].name}" saved successfully!`,
      fields: updatedFields.map((f) => ({
        ...f,
        is_required: Boolean(f.is_required),
        is_sensitive: Boolean(f.is_sensitive),
        is_masked: Boolean(f.is_masked),
      })),
    });
  } catch (err) {
    await connection.rollback();
    connection.release();
    console.error("Error in updateMaskingConfiguration:", err);
    res.status(500).json({ success: false, message: "Failed to save masking configuration", error: err.message });
  }
};

// =========================================================================
// AI EXTRACTION & INTELLIGENT MATCHING (TAB 3)
// =========================================================================

/**
 * POST /api/document-types/ai/analyze
 * Upload a sample document to analyze its schema using OCR & Azure OpenAI GPT.
 * IMPORTANT: Strictly temporary storage. Does NOT create a permanent DMS document.
 */
exports.analyzeSampleDocument = async (req, res) => {
  let tempFilePath = null;
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "No sample file uploaded" });
    }

    tempFilePath = req.file.path;
    const originalname = req.file.originalname;
    const userId = req.user?.userId || null;

    // 1. Validate file using magic bytes
    const fileBuffer = fs.readFileSync(tempFilePath);
    const validation = validateMagicBytes(fileBuffer, originalname);
    if (!validation.valid) {
      try { fs.unlinkSync(tempFilePath); } catch (_) {}
      return res.status(400).json({ success: false, message: validation.message });
    }

    // 2. Extract text from sample document
    const extractedText = await extractTextFromSample(tempFilePath, originalname);
    console.log(`🔍 [AI Analyze] Sample file: "${originalname}", Extracted text length: ${extractedText.length}`);

    // 3. Query existing document types to provide context to GPT and prevent duplicate naming
    const [existingTypes] = await db.query(
      "SELECT id, type_key, name, category FROM document_types WHERE status = 'active' ORDER BY name ASC"
    );

    const existingNamesList = existingTypes.map((t) => `"${t.name}" (key: ${t.type_key})`).join(", ");

    // 4. Call Azure OpenAI GPT for structured schema extraction
    const client = getOpenAIClient();
    if (!client) {
      try { fs.unlinkSync(tempFilePath); } catch (_) {}
      return res.status(500).json({ success: false, message: "AI extraction service is not configured (OpenAI API key missing)" });
    }

    const systemPrompt = `You are an expert Document Classification and Schema Extraction system for an enterprise Document Management System.
Your task is to analyze document text or content and identify:
1. The exact Document Type name (e.g. "Invoice", "Aadhaar Card", "Salary Slip", "Employment Contract", "Purchase Order", "Utility Bill", etc.).
2. The standard type_key in lowercase_snake_case (e.g. "invoice", "aadhaar_card", "salary_slip").
3. The category: choose one of [government, financial, business, hr, legal, infrastructure_construction, insurance, education, personal, general].
4. An array of meaningful fields found in this document.

CRITICAL INSTRUCTIONS:
- You must return ONLY a structured JSON object matching the requested schema.
- For each field, extract:
  - "field_key": concise snake_case identifier (e.g. "invoice_number", "bank_account_number", "vendor_gstin").
  - "field_label": human-readable title (e.g. "Invoice Number", "Bank Account Number").
  - "field_type": exactly one of ["text", "number", "id_number", "phone", "email", "date", "currency", "address", "boolean", "url"].
  - "is_required": true/false (true if essential identifier for this document type).
  - "is_sensitive": true if it contains personal PII, financial details, or confidential account numbers.
  - "aliases": list of 1-3 common synonyms or OCR variations (e.g. ["Invoice No", "Bill Number"]).
- DO NOT decide or include "is_masked" in your response. Masking will be configured separately by the user.

EXISTING SYSTEM DOCUMENT TYPES:
[${existingNamesList}]

If the sample matches or is a variation of one of the EXISTING SYSTEM DOCUMENT TYPES above, reuse its exact type name and type_key!

Expected JSON format:
{
  "document_type": "Invoice",
  "type_key": "invoice",
  "category": "financial",
  "fields": [
    {
      "field_key": "invoice_number",
      "field_label": "Invoice Number",
      "field_type": "text",
      "is_required": true,
      "is_sensitive": false,
      "aliases": ["Invoice No", "Bill Number"]
    }
  ]
}`;

    const userPrompt = `Sample Filename: ${originalname}

Extracted Document Content:
"""
${extractedText.slice(0, 15000) || "No text could be extracted from sample file"}
"""`;

    const completion = await client.chat.completions.create({
      model: process.env.AZURE_DEPLOYMENT_NAME,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0,
      max_completion_tokens: 2000,
      response_format: { type: "json_object" },
    });

    const rawResponse = completion.choices?.[0]?.message?.content;
    let parsedSchema = null;
    try {
      parsedSchema = JSON.parse(rawResponse);
    } catch (parseErr) {
      console.error("AI returned invalid JSON:", rawResponse);
      try { fs.unlinkSync(tempFilePath); } catch (_) {}
      return res.status(500).json({ success: false, message: "AI returned invalid schema format", raw: rawResponse });
    }

    // 5. Intelligent Document Type Matching
    const detectedTypeName = (parsedSchema.document_type || "Custom Document").trim();
    const detectedTypeKey = slugify(parsedSchema.type_key || detectedTypeName);
    const detectedCategory = (parsedSchema.category || "general").trim().toLowerCase();
    const rawExtractedFields = Array.isArray(parsedSchema.fields) ? parsedSchema.fields : [];

    // STRICT: Every newly extracted field must have is_masked = false
    const extractedFields = rawExtractedFields.map((f) => ({
      field_key: slugify(f.field_key || f.field_label),
      field_label: (f.field_label || f.field_key || "Field").trim(),
      field_type: (f.field_type || "text").trim().toLowerCase(),
      is_required: Boolean(f.is_required),
      is_sensitive: Boolean(f.is_sensitive),
      is_masked: false, // MANDATORY DEFAULT: false
      aliases: Array.isArray(f.aliases) ? f.aliases : [],
    }));

    // Find if this document type already exists
    let matchedDocType = null;
    for (const ext of existingTypes) {
      if (
        ext.type_key === detectedTypeKey ||
        normalizeKey(ext.name) === normalizeKey(detectedTypeName)
      ) {
        matchedDocType = ext;
        break;
      }
    }

    let existingFields = [];
    let genuinelyNewFields = [];
    let isExistingType = Boolean(matchedDocType);

    if (matchedDocType) {
      // Fetch existing fields for this document type
      const [exRows] = await db.query(
        `SELECT id, field_key, field_label, field_type, is_required, is_sensitive, is_masked, aliases 
         FROM document_type_fields 
         WHERE document_type_id = ? AND status = 'active'
         ORDER BY id ASC`,
        [matchedDocType.id]
      );

      existingFields = exRows.map((f) => ({
        ...f,
        is_required: Boolean(f.is_required),
        is_sensitive: Boolean(f.is_sensitive),
        is_masked: Boolean(f.is_masked), // Existing is_masked setting is strictly preserved!
        aliases: typeof f.aliases === "string" ? JSON.parse(f.aliases || "[]") : (f.aliases || []),
      }));

      // Compare extracted fields against existing fields
      for (const ef of extractedFields) {
        const match = findMatchingField(ef, existingFields);
        if (!match) {
          genuinelyNewFields.push(ef);
        }
      }
    } else {
      genuinelyNewFields = extractedFields;
    }

    // 6. Record extraction job in document_type_extraction_jobs
    const fullSchemaPayload = {
      detected_type: detectedTypeName,
      type_key: detectedTypeKey,
      category: detectedCategory,
      is_existing_type: isExistingType,
      matched_type_id: matchedDocType ? matchedDocType.id : null,
      existing_fields: existingFields,
      new_fields: genuinelyNewFields,
      extracted_fields: extractedFields,
    };

    const [jobResult] = await db.query(
      `INSERT INTO document_type_extraction_jobs
       (uploaded_by, detected_type, matched_document_type_id, extracted_schema, sample_filename, sample_filepath, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending_review')`,
      [
        userId,
        detectedTypeName,
        matchedDocType ? matchedDocType.id : null,
        JSON.stringify(fullSchemaPayload),
        originalname,
        tempFilePath,
      ]
    );

    const jobId = jobResult.insertId;

    res.json({
      success: true,
      jobId,
      detectedDocumentType: detectedTypeName,
      typeKey: detectedTypeKey,
      category: detectedCategory,
      isExistingType,
      matchedDocumentType: matchedDocType,
      existingFields,
      newFields: genuinelyNewFields,
      sampleFilename: originalname,
    });
  } catch (err) {
    if (tempFilePath) {
      try { fs.unlinkSync(tempFilePath); } catch (_) {}
    }
    console.error("Error analyzing sample document:", err);
    res.status(500).json({ success: false, message: "AI schema extraction failed", error: err.message });
  }
};

/**
 * GET /api/document-types/ai/jobs/:id
 * Retrieve AI extraction job status and schema
 */
exports.getExtractionJob = async (req, res) => {
  try {
    const { id } = req.params;
    const [jobs] = await db.query(
      `SELECT id, uploaded_by, detected_type, matched_document_type_id, extracted_schema, 
              sample_filename, status, error_message, created_at, updated_at
       FROM document_type_extraction_jobs WHERE id = ? LIMIT 1`,
      [id]
    );

    if (jobs.length === 0) {
      return res.status(404).json({ success: false, message: "Job not found" });
    }

    const job = jobs[0];
    const schema = typeof job.extracted_schema === "string" ? JSON.parse(job.extracted_schema || "{}") : (job.extracted_schema || {});

    res.json({
      success: true,
      job: {
        ...job,
        extracted_schema: schema,
      },
    });
  } catch (err) {
    console.error("Error in getExtractionJob:", err);
    res.status(500).json({ success: false, message: "Failed to fetch job", error: err.message });
  }
};

/**
 * POST /api/document-types/ai/approve
 * Approves extracted schema: creates new document type or adds new fields to existing document type.
 * Cleans up temporary sample document.
 */
exports.approveExtractionJob = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { jobId, approvedType, approvedFields = [] } = req.body;
    const userId = req.user?.userId || null;

    const [jobs] = await connection.query(
      "SELECT * FROM document_type_extraction_jobs WHERE id = ? LIMIT 1",
      [jobId]
    );

    if (jobs.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: "Extraction job not found" });
    }

    const job = jobs[0];
    if (job.status === "approved") {
      connection.release();
      return res.status(400).json({ success: false, message: "This schema extraction has already been approved." });
    }

    const schemaData = typeof job.extracted_schema === "string" ? JSON.parse(job.extracted_schema || "{}") : (job.extracted_schema || {});

    await connection.beginTransaction();

    let targetDocTypeId = approvedType?.id || job.matched_document_type_id || null;
    let targetTypeName = approvedType?.name || schemaData.detected_type || job.detected_type;
    let targetTypeKey = slugify(approvedType?.type_key || targetTypeName);
    let targetCategory = (approvedType?.category || schemaData.category || "general").toLowerCase().trim();

    if (!targetDocTypeId) {
      // 1. Check if type key already exists in document_types table
      const [existingTypes] = await connection.query(
        "SELECT id FROM document_types WHERE type_key = ? LIMIT 1",
        [targetTypeKey]
      );

      if (existingTypes.length > 0) {
        targetDocTypeId = existingTypes[0].id;
      } else {
        // Create new document type
        const [newTypeRes] = await connection.query(
          `INSERT INTO document_types (type_key, name, category, description, source, status, created_by)
           VALUES (?, ?, ?, ?, 'ai', 'active', ?)`,
          [
            targetTypeKey,
            targetTypeName,
            targetCategory,
            `Auto-generated via AI schema extraction from "${job.sample_filename}"`,
            userId,
          ]
        );
        targetDocTypeId = newTypeRes.insertId;
      }
    }

    // 2. Insert approved fields
    let fieldsAddedCount = 0;
    for (const f of approvedFields) {
      const fieldKey = slugify(f.field_key || f.field_label);
      if (!fieldKey) continue;

      // Check if field already exists for this document type
      const [existingField] = await connection.query(
        "SELECT id FROM document_type_fields WHERE document_type_id = ? AND field_key = ? LIMIT 1",
        [targetDocTypeId, fieldKey]
      );

      if (existingField.length === 0) {
        const fieldLabel = (f.field_label || fieldKey).trim();
        const fieldType = (f.field_type || "text").trim().toLowerCase();
        const isRequired = Boolean(f.is_required) ? 1 : 0;
        const isSensitive = Boolean(f.is_sensitive) ? 1 : 0;
        // User could have selected masking in the review screen; defaults to 0
        const isMasked = Boolean(f.is_masked) ? 1 : 0;
        const aliases = JSON.stringify(Array.isArray(f.aliases) ? f.aliases : []);

        await connection.query(
          `INSERT INTO document_type_fields 
           (document_type_id, field_key, field_label, field_type, is_required, is_sensitive, is_masked, aliases, source, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ai', 'active')`,
          [targetDocTypeId, fieldKey, fieldLabel, fieldType, isRequired, isSensitive, isMasked, aliases]
        );
        fieldsAddedCount++;
      }
    }

    // 3. Mark job as approved
    await connection.query(
      "UPDATE document_type_extraction_jobs SET status = 'approved', matched_document_type_id = ? WHERE id = ?",
      [targetDocTypeId, jobId]
    );

    await connection.commit();
    connection.release();

    invalidateMaskingCache(targetDocTypeId);

    // 4. Clean up temporary sample file from disk
    if (job.sample_filepath && fs.existsSync(job.sample_filepath)) {
      try {
        fs.unlinkSync(job.sample_filepath);
      } catch (delErr) {
        console.warn("Could not remove temp sample file:", delErr.message);
      }
    }

    res.json({
      success: true,
      message: `Schema approved successfully! Added ${fieldsAddedCount} new field(s) to "${targetTypeName}".`,
      documentTypeId: targetDocTypeId,
    });
  } catch (err) {
    await connection.rollback();
    connection.release();
    console.error("Error approving extraction job:", err);
    res.status(500).json({ success: false, message: "Failed to approve schema", error: err.message });
  }
};

/**
 * POST /api/document-types/ai/reject
 * Rejects AI extraction job and cleans up temporary sample file.
 */
exports.rejectExtractionJob = async (req, res) => {
  try {
    const { jobId } = req.body;

    const [jobs] = await db.query(
      "SELECT * FROM document_type_extraction_jobs WHERE id = ? LIMIT 1",
      [jobId]
    );

    if (jobs.length === 0) {
      return res.status(404).json({ success: false, message: "Extraction job not found" });
    }

    const job = jobs[0];

    await db.query(
      "UPDATE document_type_extraction_jobs SET status = 'rejected' WHERE id = ?",
      [jobId]
    );

    // Clean up temporary sample file from disk
    if (job.sample_filepath && fs.existsSync(job.sample_filepath)) {
      try {
        fs.unlinkSync(job.sample_filepath);
      } catch (delErr) {
        console.warn("Could not remove temp sample file:", delErr.message);
      }
    }

    res.json({ success: true, message: "Schema extraction rejected and temporary sample cleaned up." });
  } catch (err) {
    console.error("Error rejecting extraction job:", err);
    res.status(500).json({ success: false, message: "Failed to reject job", error: err.message });
  }
};

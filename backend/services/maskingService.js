const path = require("path");
const fs = require("fs");
const db = require("../db");

// In-memory cache for masking rules per document type to ensure ultra-fast API responses
const maskingConfigCache = new Map(); // key -> { timestamp, fieldsMap, maskedKeysSet }
const CACHE_TTL_MS = 60 * 1000; // 60 seconds

/**
 * Normalizes a string for lenient matching (removes spaces, underscores, dashes, lowercase)
 */
function normalizeKey(str) {
  if (!str) return "";
  return String(str).toLowerCase().replace(/[\s\-_]/g, "");
}

/**
 * Invalidates the in-memory masking cache and resets document redaction_data
 * so all existing documents reflect the new masking rules in real-time.
 */
async function invalidateMaskingCache(docTypeId = null) {
  maskingConfigCache.clear();
  if (docTypeId) {
    try {
      const [types] = await db.query(
        "SELECT id, name, type_key FROM document_types WHERE id = ? LIMIT 1",
        [docTypeId]
      );
      if (types.length > 0) {
        const dt = types[0];
        await db.query(
          `UPDATE documents 
           SET redaction_data = NULL 
           WHERE file_type = ? 
              OR file_type = ? 
              OR LOWER(file_type) LIKE CONCAT('%', LOWER(?), '%')
              OR LOWER(file_type) LIKE CONCAT('%', LOWER(?), '%')
              OR LOWER(?) LIKE CONCAT('%', LOWER(file_type), '%')`,
          [dt.name, dt.type_key, dt.type_key, dt.name, dt.name]
        );
      }
    } catch (e) {
      console.warn("⚠️ Error resetting redaction_data for docType in invalidateMaskingCache:", e.message);
    }
  } else {
    try {
      await db.query("UPDATE documents SET redaction_data = NULL");
    } catch (_) {}
  }
}

/**
 * Formats a sensitive value using standard masking patterns.
 * Aadhaar: XXXX-XXXX-1234
 * Phone: XXXXXX3210
 * PAN: XXXXX1234X
 * Email: j*****@domain.com
 * Account Number: ••••••••1234 (last 4 digits visible)
 * Default/Text: ••••••••
 */
function maskValue(val, fieldType = "text", fieldKey = "") {
  if (val === null || val === undefined || val === "") {
    return val;
  }

  const str = String(val).trim();
  const lowerKey = (fieldKey || "").toLowerCase();
  const lowerType = (fieldType || "").toLowerCase();

  // 1. Email pattern
  if (lowerType === "email" || lowerKey.includes("email") || str.includes("@")) {
    const atIdx = str.indexOf("@");
    if (atIdx > 1) {
      const user = str.slice(0, atIdx);
      const domain = str.slice(atIdx);
      const visiblePart = user.slice(0, 1);
      return `${visiblePart}*****${domain}`;
    }
    return "•••••@••••.com";
  }

  // 2. Aadhaar pattern (12 digits)
  if (lowerKey.includes("aadhaar") || lowerKey.includes("uid")) {
    const digits = str.replace(/\D/g, "");
    if (digits.length >= 4) {
      const last4 = digits.slice(-4);
      return `XXXX-XXXX-${last4}`;
    }
    return "XXXX-XXXX-••••";
  }

  // 3. PAN pattern (10 chars: 5 letters + 4 digits + 1 letter)
  if (lowerKey.includes("pan") || /^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(str)) {
    const clean = str.replace(/[^a-zA-Z0-9]/g, "");
    if (clean.length === 10) {
      return `XXXXX${clean.slice(5, 9)}${clean.slice(9)}`;
    }
    return "XXXXX••••X";
  }

  // 4. Phone pattern (10 digits)
  if (lowerType === "phone" || lowerKey.includes("phone") || lowerKey.includes("mobile")) {
    const digits = str.replace(/\D/g, "");
    if (digits.length >= 4) {
      const last4 = digits.slice(-4);
      return `XXXXXX${last4}`;
    }
    return "XXXXXX••••";
  }

  // 5. Bank Account number / Credit Card (last 4 digits visible)
  if (
    lowerKey.includes("account") ||
    lowerKey.includes("bank") ||
    lowerKey.includes("card") ||
    lowerKey.includes("credit")
  ) {
    const digits = str.replace(/\D/g, "");
    if (digits.length >= 4) {
      const last4 = digits.slice(-4);
      return `••••••••${last4}`;
    }
    return "••••••••••••";
  }

  // 6. Currency / Amount
  if (lowerType === "currency" || lowerKey.includes("amount") || lowerKey.includes("salary") || lowerKey.includes("balance")) {
    return "••••••";
  }

  // 7. Date
  if (lowerType === "date" || lowerKey.includes("dob") || lowerKey.includes("date")) {
    return "••••-••-••";
  }

  // 8. General fallback
  if (str.length <= 4) {
    return "••••";
  }
  return "••••••••";
}

/**
 * Fetches configured fields and their is_masked state for a document type.
 */
async function getMaskingRulesForDocType(docTypeIdentifier) {
  if (!docTypeIdentifier) return null;

  const cacheKey = String(docTypeIdentifier).trim().toLowerCase();
  const cached = maskingConfigCache.get(cacheKey);
  const now = Date.now();
  if (cached && (now - cached.timestamp < CACHE_TTL_MS)) {
    return cached;
  }

  try {
    // Try matching by id, type_key, or name
    let docType = null;
    const isNumeric = !isNaN(Number(docTypeIdentifier)) && Number(docTypeIdentifier) > 0;

    if (isNumeric) {
      const [rows] = await db.query(
        "SELECT id, type_key, name FROM document_types WHERE id = ? AND status = 'active' LIMIT 1",
        [Number(docTypeIdentifier)]
      );
      if (rows.length > 0) docType = rows[0];
    }

    if (!docType) {
      const cleanIdent = String(docTypeIdentifier).trim().toLowerCase();
      const normIdent = normalizeKey(cleanIdent);

      const [rows] = await db.query(
        `SELECT id, type_key, name FROM document_types 
         WHERE status = 'active' 
           AND (LOWER(type_key) = ? OR LOWER(name) = ? OR LOWER(REPLACE(type_key, '_', '')) = ?) 
         LIMIT 1`,
        [cleanIdent, cleanIdent, normIdent]
      );
      if (rows.length > 0) docType = rows[0];
    }

    if (!docType) {
      // Also try LIKE match for user-friendly names (e.g. "Invoice (Financial)" or "Aadhaar Card Copy")
      const [likeRows] = await db.query(
        `SELECT id, type_key, name FROM document_types 
         WHERE status = 'active' AND ? LIKE CONCAT('%', type_key, '%')
         LIMIT 1`,
        [String(docTypeIdentifier).toLowerCase()]
      );
      if (likeRows.length > 0) docType = likeRows[0];
    }

    if (!docType) {
      const emptyConfig = { timestamp: now, docType: null, maskedKeys: new Map() };
      maskingConfigCache.set(cacheKey, emptyConfig);
      return emptyConfig;
    }

    // Fetch fields
    const [fields] = await db.query(
      `SELECT id, field_key, field_label, field_type, is_masked, aliases 
       FROM document_type_fields 
       WHERE document_type_id = ? AND status = 'active'`,
      [docType.id]
    );

    // Build lookup maps for fast matching against extracted metadata keys
    // normalizedKey -> { fieldKey, fieldLabel, fieldType, isMasked }
    const maskedKeys = new Map();

    for (const f of fields) {
      const isMasked = Boolean(f.is_masked);
      const fieldInfo = {
        id: f.id,
        fieldKey: f.field_key,
        fieldLabel: f.field_label,
        fieldType: f.field_type,
        isMasked,
      };

      if (isMasked) {
        // Map primary field_key
        maskedKeys.set(normalizeKey(f.field_key), fieldInfo);
        // Map primary field_label
        maskedKeys.set(normalizeKey(f.field_label), fieldInfo);

        // Map aliases
        let aliases = [];
        try {
          aliases = typeof f.aliases === "string" ? JSON.parse(f.aliases) : (f.aliases || []);
        } catch (_) {}

        if (Array.isArray(aliases)) {
          for (const alias of aliases) {
            maskedKeys.set(normalizeKey(alias), fieldInfo);
          }
        }
      }
    }

    const config = {
      timestamp: now,
      docType,
      maskedKeys,
    };

    maskingConfigCache.set(cacheKey, config);
    // Also store by docType id & type_key
    maskingConfigCache.set(String(docType.id), config);
    maskingConfigCache.set(docType.type_key.toLowerCase(), config);

    return config;
  } catch (err) {
    console.error("❌ Error fetching masking rules for doc type:", err.message);
    return null;
  }
}

/**
 * Centralized metadata masking function.
 * GLOBAL: Applies identically for ALL users (including Super Admin, Admin, and regular users).
 * 
 * If a field has is_masked = true in database, its value is masked.
 * If is_masked = false, it remains intact.
 */
async function maskMetadata(docTypeIdentifier, metadata) {
  if (!metadata) return metadata;

  let metaObj;
  let isJsonString = false;

  if (typeof metadata === "string") {
    try {
      metaObj = JSON.parse(metadata);
      isJsonString = true;
    } catch (e) {
      return metadata;
    }
  } else if (typeof metadata === "object") {
    // Deep clone to avoid mutating original objects in memory
    metaObj = JSON.parse(JSON.stringify(metadata));
  } else {
    return metadata;
  }

  // If no document type specified, try to inspect file_type inside metadata itself
  const effectiveDocType = docTypeIdentifier || metaObj.file_type || metaObj.document_type || metaObj.type || null;
  if (!effectiveDocType) {
    return isJsonString ? JSON.stringify(metaObj) : metaObj;
  }

  const rules = await getMaskingRulesForDocType(effectiveDocType);
  if (!rules || !rules.maskedKeys || rules.maskedKeys.size === 0) {
    return isJsonString ? JSON.stringify(metaObj) : metaObj;
  }

  const { maskedKeys } = rules;

  // Mask a single key-value object recursively
  function maskObjectKeys(obj) {
    if (!obj || typeof obj !== "object") return;

    for (const key of Object.keys(obj)) {
      const val = obj[key];
      const normK = normalizeKey(key);

      if (maskedKeys.has(normK)) {
        const fieldInfo = maskedKeys.get(normK);
        obj[key] = maskValue(val, fieldInfo.fieldType, fieldInfo.fieldKey);
      } else if (val && typeof val === "object" && !Array.isArray(val)) {
        maskObjectKeys(val);
      } else if (Array.isArray(val)) {
        val.forEach((item) => {
          if (item && typeof item === "object") {
            maskObjectKeys(item);
          }
        });
      }
    }
  }

  maskObjectKeys(metaObj);

  return isJsonString ? JSON.stringify(metaObj) : metaObj;
}

/**
 * Applies masking to a document record object before sending to frontend.
 */
async function applyMaskingToDocument(doc) {
  if (!doc) return doc;

  const clone = { ...doc };
  if (clone.metadata) {
    clone.metadata = await maskMetadata(clone.file_type || clone.filename, clone.metadata);
  }
  return clone;
}

/**
 * Applies masking to an array of document record objects.
 */
async function applyMaskingToDocuments(docArray) {
  if (!Array.isArray(docArray)) return docArray;
  return Promise.all(docArray.map((d) => applyMaskingToDocument(d)));
}

function generateDateVariants(dateStr) {
  const variants = new Set();
  if (!dateStr || typeof dateStr !== "string") return [];
  const clean = dateStr.trim();
  variants.add(clean);

  const ymdMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);

  let year, month, day;
  if (ymdMatch) {
    year = parseInt(ymdMatch[1], 10);
    month = parseInt(ymdMatch[2], 10);
    day = parseInt(ymdMatch[3], 10);
  } else if (dmyMatch) {
    day = parseInt(dmyMatch[1], 10);
    month = parseInt(dmyMatch[2], 10);
    year = parseInt(dmyMatch[3], 10);
  } else {
    const d = new Date(clean);
    if (!isNaN(d.getTime())) {
      year = d.getFullYear();
      month = d.getMonth() + 1;
      day = d.getDate();
    }
  }

  if (year && month && day && month >= 1 && month <= 12) {
    const monthsShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const monthsFull = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const monShort = monthsShort[month - 1];
    const monFull = monthsFull[month - 1];
    const dayPad = String(day).padStart(2, "0");
    const mPad = String(month).padStart(2, "0");

    variants.add(`${dayPad}-${monShort}-${year}`);
    variants.add(`${day}-${monShort}-${year}`);
    variants.add(`${dayPad}/${mPad}/${year}`);
    variants.add(`${dayPad}-${mPad}-${year}`);
    variants.add(`${year}-${mPad}-${dayPad}`);
    variants.add(`${monShort} ${dayPad}, ${year}`);
    variants.add(`${monShort} ${day}, ${year}`);
    variants.add(`${monFull} ${day}, ${year}`);
  }
  return Array.from(variants);
}

/**
 * Resolves physical redaction bounding boxes for a document if its document type has any is_masked = true fields.
 * Supports PDF, Images, Word, PowerPoint, Excel, and Text.
 * Caches results in documents.redaction_data for ultra-fast serving.
 */
async function getDocumentRedactions(documentId, filePath, filename, fileType, metadata = null) {
  // If fileType not passed, try to fetch from documents table
  let effectiveFileType = fileType;
  let metaObj = metadata;

  if (documentId && (!effectiveFileType || !metaObj)) {
    try {
      const [dRows] = await db.query(
        "SELECT file_type, metadata FROM documents WHERE id = ? LIMIT 1",
        [documentId]
      );
      if (dRows.length > 0) {
        if (!effectiveFileType) effectiveFileType = dRows[0].file_type;
        if (!metaObj) metaObj = dRows[0].metadata;
      }
    } catch (_) {}
  }

  if (!effectiveFileType && !filename) return [];

  // 1. Get masking rules for this document type
  const rules = await getMaskingRulesForDocType(effectiveFileType || filename);
  if (!rules || !rules.maskedKeys || rules.maskedKeys.size === 0) {
    // If no fields are masked, ensure any stale cached redactions in documents table are cleared
    if (documentId) {
      db.query("UPDATE documents SET redaction_data = NULL WHERE id = ?", [documentId]).catch(() => {});
    }
    return [];
  }

  // 2. Check if redactions are already cached in documents table
  if (documentId) {
    try {
      const [rows] = await db.query(
        "SELECT redaction_data FROM documents WHERE id = ? LIMIT 1",
        [documentId]
      );
      if (rows.length > 0 && rows[0].redaction_data) {
        let cached = typeof rows[0].redaction_data === "string" 
          ? JSON.parse(rows[0].redaction_data) 
          : rows[0].redaction_data;
        if (Array.isArray(cached) && cached.length > 0) {
          return cached;
        }
      }
    } catch (_) {}
  }

  // If no physical filePath provided, we cannot run OCR/redaction
  if (!filePath) return [];

  // 3. Determine which sensitive categories and keywords need to be redacted
  const maskedCategories = new Set();
  const maskedKeywordsSet = new Set();

  for (const [key, field] of rules.maskedKeys.entries()) {
    const k = key.toLowerCase();
    const ft = (field.fieldType || "").toLowerCase();

    if (k.includes("aadhaar") || k.includes("uid")) {
      maskedCategories.add("aadhaar");
    } else if (k.includes("pan")) {
      maskedCategories.add("pan");
    } else if (ft === "phone" || k.includes("phone") || k.includes("mobile")) {
      maskedCategories.add("phone");
    } else if (ft === "email" || k.includes("email")) {
      maskedCategories.add("email");
    } else if (k.includes("card") || k.includes("credit")) {
      maskedCategories.add("creditCard");
    }
  }

  // Extract specific values from metadata to redact
  if (typeof metaObj === "string") {
    try { metaObj = JSON.parse(metaObj); } catch (_) {}
  }
  if (metaObj && typeof metaObj === "object") {
    const flat = {};
    const extractStrings = (obj) => {
      for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === "object" && !Array.isArray(v)) {
          extractStrings(v);
        } else if (typeof v === "string" || typeof v === "number") {
          flat[k.toLowerCase().replace(/[\s\-_]/g, "")] = String(v).trim();
        }
      }
    };
    extractStrings(metaObj);

    for (const [key, field] of rules.maskedKeys.entries()) {
      const normK = key.toLowerCase().replace(/[\s\-_]/g, "");
      const val = flat[normK];
      if (val && val.length >= 2) {
        maskedKeywordsSet.add(val);

        const ft = (field.fieldType || "").toLowerCase();
        // Date variants
        if (ft === "date" || normK.includes("date") || normK.includes("dob")) {
          generateDateVariants(val).forEach((v) => maskedKeywordsSet.add(v));
        }

        // Phone variants
        if (ft === "phone" || normK.includes("phone") || normK.includes("mobile")) {
          const digits = val.replace(/\D/g, "");
          if (digits.length >= 10) {
            maskedKeywordsSet.add(digits);
            maskedKeywordsSet.add(digits.slice(-10));
          }
        }

        // Currency / Amount variants
        if (ft === "currency" || normK.includes("amount") || normK.includes("total")) {
          const num = parseFloat(val.replace(/[^\d.]/g, ""));
          if (!isNaN(num)) {
            maskedKeywordsSet.add(num.toLocaleString("en-IN"));
            maskedKeywordsSet.add(`₹${num.toLocaleString("en-IN")}`);
            maskedKeywordsSet.add(num.toFixed(2));
            maskedKeywordsSet.add(num.toString());
          }
        }
      }
    }
  }

  const maskedKeywords = Array.from(maskedKeywordsSet);
  const ext = path.extname(filename || filePath).toLowerCase();
  const isOfficeOrText = [".docx", ".doc", ".xlsx", ".xls", ".pptx", ".ppt", ".txt", ".csv"].includes(ext);

  // For Office & Text files (DOCX, XLSX, PPTX, TXT, CSV), we redact by term/XML without needing pixel OCR
  if (isOfficeOrText) {
    const officeBoxes = [];
    for (const kw of maskedKeywords) {
      officeBoxes.push({
        pageNumber: 1,
        rawText: kw,
        matchedText: kw,
        label: "MASKED",
        color: "black",
        type: "keyword",
      });
    }

    if (documentId && officeBoxes.length > 0) {
      try {
        await db.query(
          "UPDATE documents SET redaction_data = ? WHERE id = ?",
          [JSON.stringify(officeBoxes), documentId]
        );
      } catch (_) {}
    }

    return officeBoxes;
  }

  // 4. For PDF and Image files, use OCR sensitive data detection to locate bounding boxes
  let detectedItems = [];
  try {
    const ocrService = require("./ocrService");
    detectedItems = await ocrService.detectSensitiveDataWithOcr(documentId, filePath, {
      scope: "all"
    });
  } catch (ocrErr) {
    console.warn("⚠️ OCR detection error for document masking:", ocrErr.message);
  }

  const resultBoxes = [];

  // Match items from OCR by category or keyword
  for (const item of detectedItems) {
    const itemCat = (item.category || "").toLowerCase();
    const raw = (item.rawText || "").trim();

    const categoryMatch = maskedCategories.has(itemCat);
    const keywordMatch = maskedKeywords.some((kw) => {
      const cleanKw = kw.replace(/\D/g, "");
      const cleanRaw = raw.replace(/\D/g, "");
      return (
        raw.includes(kw) ||
        kw.includes(raw) ||
        (cleanKw.length >= 4 && cleanKw === cleanRaw)
      );
    });

    if (categoryMatch || keywordMatch) {
      resultBoxes.push({
        pageNumber: item.pageNumber || 1,
        x: item.normX !== undefined ? item.normX : item.x,
        y: item.normY !== undefined ? item.normY : item.y,
        width: item.normW !== undefined ? item.normW : item.width,
        height: item.normH !== undefined ? item.normH : item.height,
        label: `${(item.category || "MASKED").toUpperCase()}`,
        color: "black",
        type: item.category || "manual",
        rawText: item.rawText
      });
    }
  }

  // 5. If keywords remain undetected by standard categories, do keyword scan via OCR
  for (const kw of maskedKeywords) {
    const alreadyFound = resultBoxes.some((b) => (b.rawText || "").includes(kw));
    if (!alreadyFound && kw.length >= 3) {
      try {
        const ocrService = require("./ocrService");
        const kwItems = await ocrService.detectSensitiveDataWithOcr(documentId, filePath, {
          scope: "all",
          keyword: kw
        });
        for (const item of kwItems) {
          resultBoxes.push({
            pageNumber: item.pageNumber || 1,
            x: item.normX !== undefined ? item.normX : item.x,
            y: item.normY !== undefined ? item.normY : item.y,
            width: item.normW !== undefined ? item.normW : item.width,
            height: item.normH !== undefined ? item.normH : item.height,
            label: "MASKED",
            color: "black",
            type: "keyword",
            rawText: item.rawText || kw
          });
        }
      } catch (_) {}
    }
  }

  // Cache in documents table if found
  if (documentId && resultBoxes.length > 0) {
    try {
      await db.query(
        "UPDATE documents SET redaction_data = ? WHERE id = ?",
        [JSON.stringify(resultBoxes), documentId]
      );
    } catch (_) {}
  }

  return resultBoxes;
}

/**
 * Masks sensitive patterns inside free-form summary text if corresponding fields are masked.
 */
async function maskSummaryText(docTypeIdentifier, summaryText) {
  if (!summaryText || typeof summaryText !== "string") return summaryText;

  const rules = await getMaskingRulesForDocType(docTypeIdentifier);
  if (!rules || !rules.maskedKeys || rules.maskedKeys.size === 0) {
    return summaryText;
  }

  let text = summaryText;

  for (const [key, field] of rules.maskedKeys.entries()) {
    const k = key.toLowerCase();
    const ft = (field.fieldType || "").toLowerCase();

    // Aadhaar masking in text (12 digits with or without spaces/dashes)
    if (k.includes("aadhaar") || k.includes("uid")) {
      text = text.replace(/\b(\d{4})[\s-](\d{4})[\s-](\d{4})\b/g, "XXXX-XXXX-$3");
      text = text.replace(/\b(\d{8})(\d{4})\b/g, "XXXX-XXXX-$2");
    }

    // Phone masking in text
    if (ft === "phone" || k.includes("phone") || k.includes("mobile")) {
      text = text.replace(/\b([6-9]\d{5})(\d{4})\b/g, "XXXXXX$2");
      text = text.replace(/\b([6-9]\d{2})[\s-](\d{3})[\s-](\d{4})\b/g, "XXXXXX$3");
    }

    // PAN masking in text
    if (k.includes("pan")) {
      text = text.replace(/\b([A-Z]{5})(\d{4})([A-Z])\b/gi, "XXXXX$2$3");
    }

    // Email masking in text
    if (ft === "email" || k.includes("email")) {
      text = text.replace(/\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, "$1*****@$2");
    }
  }

  return text;
}

module.exports = {
  maskValue,
  maskMetadata,
  maskSummaryText,
  applyMaskingToDocument,
  applyMaskingToDocuments,
  getDocumentRedactions,
  getMaskingRulesForDocType,
  invalidateMaskingCache,
  normalizeKey,
};

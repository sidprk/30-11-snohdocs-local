const fs = require("fs");
const path = require("path");
const db = require("../db");

/**
 * Safely seeds predefined document types and fields from JSON master data into MySQL.
 * Strictly guarantees:
 * 1. Idempotent: Can be run repeatedly without duplicate entries.
 * 2. Every predefined field defaults to is_masked = 0 (false).
 * 3. Never overwrites existing administrator masking configurations during subsequent runs.
 */
async function seedDocumentTypes(options = {}) {
  const { force = false } = options;
  const seedFilePath = path.join(__dirname, "..", "data", "documentTypes.seed.json");

  if (!fs.existsSync(seedFilePath)) {
    console.warn("⚠️ documentTypes.seed.json not found at:", seedFilePath);
    return { success: false, message: "Seed file not found" };
  }

  let seedData;
  try {
    const rawContent = fs.readFileSync(seedFilePath, "utf8");
    seedData = JSON.parse(rawContent);
  } catch (parseErr) {
    console.error("❌ Failed to parse documentTypes.seed.json:", parseErr.message);
    return { success: false, error: parseErr.message };
  }

  const documentTypesList = seedData.document_types || [];
  if (!Array.isArray(documentTypesList) || documentTypesList.length === 0) {
    console.warn("⚠️ No document types found in seed data.");
    return { success: true, count: 0 };
  }

  console.log(`🌱 [DocumentTypeSeeder] Checking and seeding ${documentTypesList.length} master document types...`);

  let typesCreated = 0;
  let fieldsCreated = 0;
  let fieldsSkipped = 0;

  for (const docType of documentTypesList) {
    const typeKey = (docType.type_key || "").trim().toLowerCase();
    const typeName = (docType.document_type || docType.name || "").trim();
    const category = (docType.category || "general").trim().toLowerCase();
    const description = docType.description || null;

    if (!typeKey || !typeName) continue;

    try {
      // 1. Check or insert document type
      const [existingTypeRows] = await db.query(
        "SELECT id, type_key, name FROM document_types WHERE type_key = ? LIMIT 1",
        [typeKey]
      );

      let docTypeId;
      if (existingTypeRows.length > 0) {
        docTypeId = existingTypeRows[0].id;
      } else {
        const [insertTypeResult] = await db.query(
          `INSERT INTO document_types (type_key, name, category, description, source, status)
           VALUES (?, ?, ?, ?, 'system', 'active')`,
          [typeKey, typeName, category, description]
        );
        docTypeId = insertTypeResult.insertId;
        typesCreated++;
      }

      // 2. Process fields for this document type
      const fields = Array.isArray(docType.fields) ? docType.fields : [];
      for (const field of fields) {
        const fieldKey = (field.field_key || "").trim().toLowerCase();
        const fieldLabel = (field.field_label || field.label || fieldKey).trim();
        const fieldType = (field.field_type || "text").trim().toLowerCase();
        const isRequired = Boolean(field.is_required) ? 1 : 0;
        const isSensitive = Boolean(field.is_sensitive) ? 1 : 0;
        // STRICT REQUIREMENT: Initial seed must ALWAYS be is_masked = 0 (false)
        const isMasked = 0;
        const aliases = Array.isArray(field.aliases) ? JSON.stringify(field.aliases) : JSON.stringify([]);

        if (!fieldKey) continue;

        // Check if field already exists for this document type
        const [existingFieldRows] = await db.query(
          "SELECT id, is_masked FROM document_type_fields WHERE document_type_id = ? AND field_key = ? LIMIT 1",
          [docTypeId, fieldKey]
        );

        if (existingFieldRows.length === 0) {
          await db.query(
            `INSERT INTO document_type_fields 
             (document_type_id, field_key, field_label, field_type, is_required, is_sensitive, is_masked, aliases, source, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'system', 'active')`,
            [docTypeId, fieldKey, fieldLabel, fieldType, isRequired, isSensitive, isMasked, aliases]
          );
          fieldsCreated++;
        } else {
          // Field exists: strictly preserve administrator's saved is_masked setting!
          fieldsSkipped++;
        }
      }
    } catch (docErr) {
      console.error(`❌ Error seeding document type "${typeName}":`, docErr.message);
    }
  }

  console.log(
    `✅ [DocumentTypeSeeder] Seeding finished: ${typesCreated} new types created, ${fieldsCreated} new fields created, ${fieldsSkipped} existing fields preserved.`
  );

  return {
    success: true,
    typesCreated,
    fieldsCreated,
    fieldsSkipped,
  };
}

module.exports = {
  seedDocumentTypes,
};

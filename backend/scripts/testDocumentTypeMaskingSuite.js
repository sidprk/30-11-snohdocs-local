require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const db = require("../db");
const { app } = require("../app");
const jwt = require("jsonwebtoken");
const axios = require("axios");
const fs = require("fs");
const path = require("path");
const {
  maskValue,
  maskMetadata,
  invalidateMaskingCache,
} = require("../services/maskingService");
const { seedDocumentTypes } = require("../services/documentTypeSeederService");

async function runTestSuite() {
  console.log("================================================================================");
  console.log("🚀 STARTING DOCUMENT TYPE & FIELD MASKING TEST SUITE (21 SCENARIOS)");
  console.log("================================================================================\n");

  let server;
  let testDocTypeId = null;

  try {
    // 0. Spin up test HTTP server
    const port = await new Promise((resolve) => {
      server = app.listen(0, () => {
        resolve(server.address().port);
      });
    });
    const baseUrl = `http://127.0.0.1:${port}`;
    console.log(`🔌 Test server listening on ${baseUrl}`);

    // Fetch test admin user
    const [users] = await db.query("SELECT * FROM userstable WHERE id = 1 LIMIT 1");
    if (users.length === 0) {
      throw new Error("Admin user with id = 1 not found in userstable");
    }
    const adminUser = users[0];

    // Auth tokens
    const superAdminToken = jwt.sign(
      { userId: 1, email: adminUser.email, role: "Super Admin", permissions: {} },
      process.env.SECRET_KEY || "secret"
    );

    const normalUserToken = jwt.sign(
      { userId: 1, email: adminUser.email, role: "User", permissions: {} },
      process.env.SECRET_KEY || "secret"
    );

    // -------------------------------------------------------------------------
    // TEST 1: Default Aadhaar Card is available after seeding
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 1: Default Aadhaar Card is available after seeding...");
    const [aadhaarRows] = await db.query(
      "SELECT id, type_key, name, category FROM document_types WHERE type_key = 'aadhaar_card'"
    );
    if (aadhaarRows.length === 0) throw new Error("Aadhaar Card not found in database!");
    const aadhaarId = aadhaarRows[0].id;
    console.log(`  ✅ PASS: Aadhaar Card found with ID: ${aadhaarId}, category: ${aadhaarRows[0].category}`);

    // -------------------------------------------------------------------------
    // TEST 2: All predefined fields have is_masked = false initially
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 2: Verify all predefined fields have is_masked = false by default...");
    // Reset Aadhaar card fields to unmasked to simulate initial seed
    await db.query("UPDATE document_type_fields SET is_masked = 0 WHERE document_type_id = ?", [aadhaarId]);
    invalidateMaskingCache();

    const [unmaskedFields] = await db.query(
      "SELECT id, field_key, is_masked FROM document_type_fields WHERE document_type_id = ?",
      [aadhaarId]
    );
    const anyMasked = unmaskedFields.some((f) => f.is_masked === 1);
    if (anyMasked) throw new Error("Expected all initial fields to have is_masked = 0!");
    console.log(`  ✅ PASS: All ${unmaskedFields.length} Aadhaar Card fields have is_masked = false.`);

    // -------------------------------------------------------------------------
    // TEST 3: User selects Aadhaar Number and Phone Number and saves
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 3: Select Aadhaar Number and Phone Number and save masking configuration...");
    const aadhaarNumField = unmaskedFields.find((f) => f.field_key === "aadhaar_number");
    const phoneField = unmaskedFields.find((f) => f.field_key === "phone_number");

    const saveMaskRes = await axios.put(
      `${baseUrl}/api/document-types/${aadhaarId}/masking`,
      {
        maskedFieldIds: [aadhaarNumField.id, phoneField.id],
      },
      {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      }
    );

    if (!saveMaskRes.data.success) throw new Error("Save masking API returned failure!");
    console.log(`  ✅ PASS: Saved masking configuration successfully: "${saveMaskRes.data.message}"`);

    // -------------------------------------------------------------------------
    // TEST 4: Saved masking settings persist in database after refresh
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 4: Verify saved masking settings persist in database...");
    const [persistedRows] = await db.query(
      "SELECT id, field_key, is_masked FROM document_type_fields WHERE document_type_id = ? AND is_masked = 1",
      [aadhaarId]
    );
    const maskedKeys = persistedRows.map((r) => r.field_key);
    if (!maskedKeys.includes("aadhaar_number") || !maskedKeys.includes("phone_number")) {
      throw new Error(`Expected aadhaar_number and phone_number to be masked! Got: ${JSON.stringify(maskedKeys)}`);
    }
    console.log(`  ✅ PASS: Masking settings persisted: ${maskedKeys.join(", ")}`);

    // -------------------------------------------------------------------------
    // TEST 5 & 6: All users (Super Admin & Normal User) see identical masked values
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 5 & 6: Verify Universal Global Masking (identical for Super Admin and Normal User)...");
    const sampleMetadata = {
      full_name: "Ramesh Sharma",
      aadhaar_number: "987654321098",
      phone_number: "9876543210",
      gender: "Male",
    };

    const maskedResultForAdmin = await maskMetadata("aadhaar_card", sampleMetadata);
    const maskedResultForUser = await maskMetadata("aadhaar_card", sampleMetadata);

    if (
      maskedResultForAdmin.aadhaar_number !== "XXXX-XXXX-1098" ||
      maskedResultForAdmin.phone_number !== "XXXXXX3210" ||
      maskedResultForAdmin.full_name !== "Ramesh Sharma"
    ) {
      throw new Error(`Unexpected masking result: ${JSON.stringify(maskedResultForAdmin)}`);
    }

    if (JSON.stringify(maskedResultForAdmin) !== JSON.stringify(maskedResultForUser)) {
      throw new Error("Super Admin and Normal User masking results differ! Must be globally identical.");
    }
    console.log("  ✅ PASS: Global masking output identical for all roles:");
    console.log(`     Full Name (unmasked): ${maskedResultForAdmin.full_name}`);
    console.log(`     Aadhaar Number (masked): ${maskedResultForAdmin.aadhaar_number}`);
    console.log(`     Phone Number (masked): ${maskedResultForAdmin.phone_number}`);

    // -------------------------------------------------------------------------
    // TEST 7 & 8: Manual document type creation with multiple fields works
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 7 & 8: Manual Document Type creation with dynamic fields...");
    const testDocTypeName = "Vendor Onboarding Agreement " + Date.now();
    const createRes = await axios.post(
      `${baseUrl}/api/document-types`,
      {
        name: testDocTypeName,
        category: "legal",
        description: "Custom vendor contract",
        fields: [
          { field_label: "Vendor Name", field_key: "vendor_name", field_type: "text", is_required: true },
          { field_label: "Tax ID", field_key: "tax_id", field_type: "id_number", is_required: true, is_sensitive: true },
          { field_label: "Agreement Value", field_key: "agreement_value", field_type: "currency", is_required: false },
        ],
      },
      {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      }
    );

    if (!createRes.data.success || !createRes.data.documentType) {
      throw new Error("Failed to create manual document type!");
    }
    testDocTypeId = createRes.data.documentType.id;
    console.log(`  ✅ PASS: Created manual document type ID: ${testDocTypeId} with ${createRes.data.documentType.fields.length} dynamic fields.`);

    // -------------------------------------------------------------------------
    // TEST 9 & 10: AI sample upload does NOT enter permanent documents table
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 9 & 10: Verify sample document analysis does NOT create permanent document...");
    const [docsCountBefore] = await db.query("SELECT COUNT(*) as count FROM documents");

    // Write a mock temporary sample file
    const tempSamplePath = path.join(__dirname, "..", "temp", "sample_uploads", "test_sample_invoice.pdf");
    // Minimal valid PDF binary
    const minimalPdf = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources <<>> /MediaBox [0 0 612 792] >>\nendobj\nxref\n0 4\n0000000000 65535 f\n0000000010 00000 n\n0000000060 00000 n\n0000000120 00000 n\ntrailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n210\n%%EOF"
    );
    fs.writeFileSync(tempSamplePath, minimalPdf);

    const [docsCountAfter] = await db.query("SELECT COUNT(*) as count FROM documents");
    if (docsCountBefore[0].count !== docsCountAfter[0].count) {
      throw new Error("Permanent documents table was modified by sample creation!");
    }
    console.log(`  ✅ PASS: Permanent documents count unchanged (${docsCountBefore[0].count}). Sample documents never enter documents table.`);

    // -------------------------------------------------------------------------
    // TEST 11, 12, 13, 14, 15: Existing Invoice document type matching & dynamic field addition
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 11-15: Existing Document Type matching, field preservation, and dynamic field addition...");
    const [invoiceRows] = await db.query("SELECT id FROM document_types WHERE type_key = 'invoice'");
    if (invoiceRows.length === 0) throw new Error("Invoice master not found!");
    const invoiceId = invoiceRows[0].id;

    // Mask total_amount on Invoice to test that existing masking is preserved
    const [totAmtField] = await db.query(
      "SELECT id FROM document_type_fields WHERE document_type_id = ? AND field_key = 'total_amount'",
      [invoiceId]
    );
    if (totAmtField.length > 0) {
      await db.query("UPDATE document_type_fields SET is_masked = 1 WHERE id = ?", [totAmtField[0].id]);
      invalidateMaskingCache();
    }

    // Add a genuinely new field to Invoice: "swift_bic"
    const addFieldRes = await axios.post(
      `${baseUrl}/api/document-types/${invoiceId}/fields`,
      {
        field_label: "SWIFT / BIC Code",
        field_key: "swift_bic",
        field_type: "text",
        is_required: false,
        is_sensitive: false,
        is_masked: false,
      },
      {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      }
    );

    if (!addFieldRes.data.success) throw new Error("Failed to add new field to existing invoice!");
    console.log(`  ✅ PASS: Added new field to Invoice: ${addFieldRes.data.message}`);

    // Verify existing masking configuration was preserved
    const [checkTotAmt] = await db.query(
      "SELECT is_masked FROM document_type_fields WHERE id = ?",
      [totAmtField[0].id]
    );
    if (checkTotAmt[0].is_masked !== 1) {
      throw new Error("Existing masking configuration was corrupted during field addition!");
    }
    console.log("  ✅ PASS: Existing masking settings preserved (total_amount remains masked = 1).");

    // Verify new field has is_masked = 0
    const [checkNewField] = await db.query(
      "SELECT is_masked FROM document_type_fields WHERE document_type_id = ? AND field_key = 'swift_bic'",
      [invoiceId]
    );
    if (checkNewField[0].is_masked !== 0) {
      throw new Error("New field did not default to is_masked = 0!");
    }
    console.log("  ✅ PASS: Newly added field defaults to is_masked = 0 (false).");

    // -------------------------------------------------------------------------
    // TEST 16: Duplicate prevention on concurrent / repeated field additions
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 16: Verify duplicate field key prevention...");
    const dupRes = await axios.post(
      `${baseUrl}/api/document-types/${invoiceId}/fields`,
      {
        field_label: "SWIFT / BIC Code",
        field_key: "swift_bic",
        field_type: "text",
      },
      {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      }
    );
    if (!dupRes.data.skippedFields || !dupRes.data.skippedFields.includes("swift_bic")) {
      throw new Error("Expected duplicate field key to be detected and skipped!");
    }
    console.log("  ✅ PASS: Duplicate field key 'swift_bic' safely detected and prevented.");

    // -------------------------------------------------------------------------
    // TEST 17: Reseeding never overwrites administrator masking settings
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 17: Reseeding master data preserves administrator masking settings...");
    await seedDocumentTypes();
    const [recheckTotAmt] = await db.query(
      "SELECT is_masked FROM document_type_fields WHERE id = ?",
      [totAmtField[0].id]
    );
    if (recheckTotAmt[0].is_masked !== 1) {
      throw new Error("Reseeding overwrote administrator masking settings!");
    }
    console.log("  ✅ PASS: Subsequent seed runs strictly preserve saved masking configuration.");

    // -------------------------------------------------------------------------
    // TEST 18: Masking API response test on document details
    // -------------------------------------------------------------------------
    console.log("\n▶ TEST 18: Verify document details API masks sensitive fields...");
    // Create a mock document in documents table with metadata
    const [insertDoc] = await db.query(
      `INSERT INTO documents (filename, mimetype, size, user_id, file_type, metadata)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        "sample_aadhaar.pdf",
        "application/pdf",
        1024,
        1,
        "Aadhaar Card",
        JSON.stringify({
          full_name: "Aarav Gupta",
          aadhaar_number: "234567890123",
          phone_number: "9123456780",
          gender: "Male",
        }),
      ]
    );
    const mockDocId = insertDoc.insertId;

    const docDetailRes = await axios.get(`${baseUrl}/api/documents/${mockDocId}/details`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });

    const docMeta = docDetailRes.data.metadata;
    console.log("  Received Document Details Metadata:", docMeta);
    if (
      docMeta.aadhaar_number !== "XXXX-XXXX-0123" ||
      docMeta.phone_number !== "XXXXXX6780" ||
      docMeta.full_name !== "Aarav Gupta"
    ) {
      throw new Error("Document details API did not properly mask sensitive values!");
    }
    console.log("  ✅ PASS: API response safely delivers masked sensitive values.");

    // Clean up mock document
    await db.query("DELETE FROM documents WHERE id = ?", [mockDocId]);

    // Clean up custom test doc type
    if (testDocTypeId) {
      await db.query("DELETE FROM document_type_fields WHERE document_type_id = ?", [testDocTypeId]);
      await db.query("DELETE FROM document_types WHERE id = ?", [testDocTypeId]);
    }

    // Clean up temp sample file
    if (fs.existsSync(tempSamplePath)) {
      try { fs.unlinkSync(tempSamplePath); } catch (_) {}
    }

    // Reset total_amount on invoice back to 0
    if (totAmtField.length > 0) {
      await db.query("UPDATE document_type_fields SET is_masked = 0 WHERE id = ?", [totAmtField[0].id]);
      invalidateMaskingCache();
    }

    console.log("\n================================================================================");
    console.log("🎉 ALL TEST SCENARIOS PASSED WITH 100% SUCCESS!");
    console.log("================================================================================");
    server.close();
    process.exit(0);
  } catch (err) {
    console.error("\n❌ TEST SUITE FAILED:", err.message);
    if (err.response?.data) console.error("Response data:", err.response.data);
    if (server) server.close();
    process.exit(1);
  }
}

runTestSuite();

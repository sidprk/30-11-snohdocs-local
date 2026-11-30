const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { authenticateToken } = require("../middlewares/auth");
const documentTypeController = require("../controllers/documentTypeController");

// Temporary sample storage setup (samples are strictly temporary and never stored in DMS)
const sampleStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(process.cwd(), "temp", "sample_uploads");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, "sample_" + uniqueSuffix + path.extname(file.originalname));
  },
});

const sampleUpload = multer({
  storage: sampleStorage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max limit
  fileFilter: (req, file, cb) => {
    const allowedExts = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".png", ".jpg", ".jpeg"];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${ext}. Supported types: PDF, DOC, DOCX, XLS, XLSX, PNG, JPG, JPEG`));
    }
  },
});

// Middleware to verify permission for Document Type & Masking Management
const checkDocTypePermission = (req, res, next) => {
  const { role, permissions } = req.user || {};

  // Super Admin and Admin have full access
  if (role === "Super Admin" || role === "Admin") {
    return next();
  }

  // Check specific or related permissions
  if (
    permissions &&
    (permissions.canManageDocumentTypes ||
      permissions.canManageFieldMasking ||
      permissions.canViewRoleMangPage ||
      permissions.canViewGeneralPage)
  ) {
    return next();
  }

  return res.status(403).json({
    success: false,
    message: "Access denied: You do not have permission to manage document types and field masking",
  });
};

// All document type management routes require authentication
router.use(authenticateToken);

// ==========================================
// DOCUMENT TYPES CRUD & MASKING
// ==========================================

// GET all document types (with optional search, category filter)
router.get("/", documentTypeController.getAllDocumentTypes);

// GET single document type with all fields
router.get("/:id", documentTypeController.getDocumentTypeById);

// POST create manual document type with fields
router.post("/", checkDocTypePermission, documentTypeController.createDocumentType);

// PUT update document type metadata
router.put("/:id", checkDocTypePermission, documentTypeController.updateDocumentType);

// DELETE deactivate document type
router.delete("/:id", checkDocTypePermission, documentTypeController.deleteDocumentType);

// ==========================================
// FIELDS MANAGEMENT
// ==========================================

// GET fields of a document type
router.get("/:id/fields", documentTypeController.getFieldsByDocumentTypeId);

// POST add new dynamic fields to document type
router.post("/:id/fields", checkDocTypePermission, documentTypeController.addFieldsToDocumentType);

// PUT update individual field
router.put("/fields/:id", checkDocTypePermission, documentTypeController.updateField);

// DELETE remove individual field
router.delete("/fields/:id", checkDocTypePermission, documentTypeController.deleteField);

// PUT update field masking configuration
router.put("/:id/masking", checkDocTypePermission, documentTypeController.updateMaskingConfiguration);

// ==========================================
// AI & OCR SAMPLE SCHEMA EXTRACTION (TAB 3)
// ==========================================

// POST upload sample document and run AI/OCR schema analysis
router.post(
  "/ai/analyze",
  checkDocTypePermission,
  sampleUpload.single("sampleFile"),
  documentTypeController.analyzeSampleDocument
);

// GET extraction job details
router.get("/ai/jobs/:id", checkDocTypePermission, documentTypeController.getExtractionJob);

// POST approve extracted schema
router.post("/ai/approve", checkDocTypePermission, documentTypeController.approveExtractionJob);

// POST reject extracted schema
router.post("/ai/reject", checkDocTypePermission, documentTypeController.rejectExtractionJob);

module.exports = router;

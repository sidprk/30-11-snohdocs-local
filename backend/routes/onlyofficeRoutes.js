const express = require("express");
const router = express.Router();
const onlyofficeController = require("../controllers/onlyofficeController");
const { authenticateToken } = require("../middlewares/auth");
const { applyIdParamValidation } = require("../middlewares/applyIdParamValidation");

applyIdParamValidation(router);

/* ===========================
   ONLYOFFICE CONFIG
=========================== */
router.get("/config/:id", authenticateToken, onlyofficeController.getDocumentConfig);

/* ===========================
   ONLYOFFICE CALLBACK
=========================== */
router.post("/callback/:id", onlyofficeController.callback);


router.get(
  "/download/:type/:id",
  authenticateToken,
  onlyofficeController.secureDownload
);


router.get(
  "/versions/:id",
  authenticateToken,
  onlyofficeController.getDocumentVersionsForEditor
);


/* ===========================
   ONLYOFFICE CONFIG
=========================== */
router.get("/config/:id", authenticateToken, onlyofficeController.getDocumentConfig);

/* ===========================
   ONLYOFFICE CALLBACK
=========================== */
router.post("/callback/:id", onlyofficeController.callback);

/* ===========================
   ONLYOFFICE SECURE FILE SERVE (FOR REDACTED / CLEAN FILES)
=========================== */
router.get("/file/:id", onlyofficeController.serveEditorFile);

router.get(
  "/download/:type/:id",
  authenticateToken,
  onlyofficeController.secureDownload
);


router.get(
  "/versions/:id",
  authenticateToken,
  onlyofficeController.getDocumentVersionsForEditor
);

router.post(
  "/create",
  authenticateToken,
  onlyofficeController.createDocument
);

router.delete(
  "/delete-draft/:id",
  authenticateToken,
  onlyofficeController.deleteDraft
);

/* ===========================
   DOCUMENT COMMENTS & MENTIONS
=========================== */
router.get(
  "/document-users/:id",
  authenticateToken,
  onlyofficeController.getDocumentUsers
);

router.post(
  "/notify-mention/:id",
  authenticateToken,
  onlyofficeController.notifyMention
);

router.get(
  "/comments/:id",
  authenticateToken,
  onlyofficeController.getDocumentComments
);

router.post(
  "/comments/:id",
  authenticateToken,
  onlyofficeController.addDocumentComment
);

/* ===========================
   ONLYOFFICE MANUAL FORCE SAVE
=========================== */
router.post(
  "/forcesave/:id",
  authenticateToken,
  onlyofficeController.forceSave
);

module.exports = router;


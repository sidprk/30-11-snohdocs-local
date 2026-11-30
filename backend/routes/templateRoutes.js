const express = require("express");
const router = express.Router();
const multer = require("multer");
const templateController = require("../controllers/templateController");
const { authenticateToken } = require("../middlewares/auth");
const { applyIdParamValidation } = require("../middlewares/applyIdParamValidation");
const approvalGuard = require("../middlewares/approvalGuard");

const approvalController = require("../controllers/approvalController");

applyIdParamValidation(router);

const upload = multer({
  dest: "temp/",
  limits: { fileSize: 100 * 1024 * 1024 }
});

router.get("/template-tree", authenticateToken, approvalController.getTemplateTree);
router.get("/", authenticateToken, templateController.getTemplates);
router.get("/getFileName/:id", authenticateToken, templateController.getTemplateFileName);
router.get("/fetchSingleDoc/:id", authenticateToken, templateController.fetchTemplateFile);
router.post("/create-folder", authenticateToken, templateController.createTemplateFolder);
router.delete("/folder/:id", authenticateToken, approvalGuard('TEMPLATE_FOLDER', 'DELETE'), templateController.deleteTemplateFolder);
router.post("/upload", authenticateToken, upload.single("file"), templateController.uploadTemplate);
router.post("/upload-folder", authenticateToken, upload.array("files"), templateController.uploadTemplateFolder);
router.post("/create", authenticateToken, templateController.createTemplate);
router.post("/use/:id", authenticateToken, approvalGuard('TEMPLATE', 'USE'), templateController.useTemplate);
router.post("/bulk-delete", authenticateToken, approvalGuard('AUTO', 'DELETE'), templateController.bulkDeleteTemplates);
router.delete("/bulk-delete", authenticateToken, approvalGuard('AUTO', 'DELETE'), templateController.bulkDeleteTemplates);
router.delete("/:id", authenticateToken, approvalGuard('TEMPLATE', 'DELETE'), templateController.deleteTemplate);

module.exports = router;

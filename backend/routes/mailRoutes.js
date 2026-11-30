const express = require("express");
const router = express.Router();
const mailController = require("../controllers/mailController");
const { authenticateToken } = require("../middlewares/auth");

router.post("/save-config", authenticateToken, mailController.saveMailConfig);
router.post("/connect", authenticateToken, mailController.connectMail);
// router.post("/fetch-inbox", authenticateToken, mailController.fetchInbox);
// router.post("/save-document", authenticateToken, mailController.saveDocumentFromMail);
router.get("/list", authenticateToken, mailController.getMailConfigs);
router.post(
  "/activate/:id",
  authenticateToken,
  mailController.toggleMailStatus
);
router.delete(
  "/delete/:id",
  authenticateToken,
  mailController.deleteMailConfig
);

router.get(
  "/logs/:id",
  authenticateToken,
  mailController.getMailLogs
);

module.exports = router;

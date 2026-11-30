const express = require('express');
const router = express.Router();
const multer = require('multer');
const fs = require('fs');
const documentController = require('../controllers/documentController');
const { authenticateToken } = require('../middlewares/auth');
const { applyIdParamValidation } = require('../middlewares/applyIdParamValidation');
const approvalGuard = require('../middlewares/approvalGuard');

applyIdParamValidation(router);

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = 'uploads/';
    fs.mkdirSync(uploadPath, { recursive: true });
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  },
});

const chunkUpload = multer({
  dest: "temp/",
  limits: { fileSize: 65 * 1024 * 1024 }, // 65 MB limit (safely accepts 50MB chunk + multipart overhead)
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max per file for direct upload
});

router.post(
  '/upload',
  authenticateToken,
  upload.array('documents', 200),
  documentController.uploadDocument
);
router.post('/uploadFolder', authenticateToken, upload.array('documents'), documentController.uploadFolder);
router.get('/', authenticateToken, documentController.getDocuments);
// 🔒 Short-Lived Signed Download URLs (ISO 27001 A.8.3 / SOC 2 CC6.1 / DPDP Rule 6 - 5 Min TTL)
router.post('/signed-download-url', authenticateToken, approvalGuard('FILE', 'DOWNLOAD'), documentController.getSignedDownloadUrl);
router.get('/secure-download', documentController.executeSecureDownload);

router.get('/download/:id', authenticateToken, approvalGuard('FILE', 'DOWNLOAD'), documentController.downloadDocument);
router.get("/documents/download-path", authenticateToken, documentController.downloadByPath);
router.delete('/:id', authenticateToken, approvalGuard('FILE', 'DELETE'), documentController.softDeleteDocument);
router.get('/recyclebin', authenticateToken, documentController.getRecycleBinDocuments);
router.get('/recyclebin/settings', authenticateToken, documentController.getRecycleBinSettings);
router.put('/recyclebin/settings', authenticateToken, documentController.updateRecycleBinSettings);
router.post('/recyclebin/delete', authenticateToken, documentController.permanentDeleteDocuments);
router.post('/recyclebin/restore', authenticateToken, documentController.restoreFromRecycleBin);
router.get('/recyclebin/folder/:id', authenticateToken, documentController.getRecycleBinFolderContents);
router.post('/folders/create', authenticateToken, documentController.createFolder);
router.post('/folders/rename', authenticateToken, documentController.renameFolder);
router.get('/folders', authenticateToken, documentController.getFolders);

// Folder Shortcuts Routes
router.get('/shortcuts', authenticateToken, documentController.getShortcuts);
router.post('/shortcuts', authenticateToken, documentController.addShortcut);
router.delete('/shortcuts/:folderId', authenticateToken, documentController.removeShortcut);

router.post('/share', authenticateToken, approvalGuard('AUTO', 'SHARE'), documentController.shareDocument);
router.post('/shareFolder', authenticateToken, approvalGuard('FOLDER', 'SHARE'), documentController.shareFolder);
router.post('/move', authenticateToken, approvalGuard('AUTO', 'MOVE'), documentController.moveDocument);
router.post('/copy/check-conflicts', authenticateToken, documentController.checkCopyConflicts);
router.post('/copy', authenticateToken, approvalGuard('AUTO', 'COPY'), documentController.copyFile);
router.post('/multiple-download', authenticateToken, approvalGuard('AUTO', 'DOWNLOAD'), documentController.multipleDownload);
router.get("/download-folder/:id", authenticateToken, approvalGuard('FOLDER', 'DOWNLOAD'), documentController.downloadFolder);
router.get('/download-shared-file/:id', authenticateToken, approvalGuard('FILE', 'DOWNLOAD'), documentController.downloadSharedDocument);
router.get('/shared-folders-to-me', authenticateToken, documentController.getSharedToMeFolders);
router.get('/shared-folders-to-me/:folderId', authenticateToken, documentController.getSharedToMeFolders);
router.get('/shared-to-me', authenticateToken, documentController.getSharedToMeFiles);
router.get('/shared-to-me/:folderId', authenticateToken, documentController.getSharedToMeFiles);
router.get('/summary/:id', authenticateToken, documentController.getSummary);
router.post("/summary", authenticateToken, documentController.postSummary);
router.get('/ocr-search/:id', authenticateToken, documentController.ocrSearchDocument);
router.get('/sections/:id', authenticateToken, documentController.getDocumentSections);
router.put('/upload-version/:id', authenticateToken, upload.single('file'), documentController.uploadNewVersion);
router.get('/versions/:id', authenticateToken, documentController.getVersions);
router.get('/download-version/:id', authenticateToken, approvalGuard('FILE', 'DOWNLOAD'), documentController.downloadVersion);
router.delete('/folders/:id', authenticateToken, approvalGuard('FOLDER', 'DELETE'), documentController.deleteFolderCascade);
router.post("/generate-signed-url", authenticateToken, documentController.generateSignedUrl);
router.get("/public-download/:id", documentController.publicDownload);
router.get("/open-link", documentController.openLinkInBrowser);
router.post('/multiple-delete', authenticateToken, approvalGuard('AUTO', 'DELETE'), documentController.multipleDelete);
router.post('/pin/:id', authenticateToken, documentController.pinDocument);
router.put('/pin/:id', authenticateToken, documentController.pinDocument);
router.get('/fetch-shared-doc/:id', authenticateToken, documentController.fetchSharedDocument);
router.get('/fetchSingleDoc/:id', authenticateToken, documentController.serverFile)
router.get('/patches/:documentId', documentController.getPatches)
router.post('/patches', documentController.putPatches)
router.post('/doc/upload', upload.single('file'), documentController.docUpload)
router.post('/:documentId/save', documentController.saveDocumentAndPatches)
router.get(
  "/fetch-shared-doc-by-url/:filename",
  authenticateToken,
  documentController.fetchSharedDocumentByUrl
);
router.get('/getFileName/:id', documentController.getFileName);
router.post('/verify-download-token', documentController.verifyDownloadToken)
router.get('/downloadByLink/:id', documentController.downloadByLink)
router.post('/verify-folder-token', documentController.verifyFolderToken);
router.get('/public-folder-contents/:folderId', documentController.getPublicFolderContents);
router.post('/public-folders/create', documentController.publicCreateFolder);
router.post('/public-upload', upload.array('documents', 200), documentController.publicUploadDocument);
router.post('/public-file-token', documentController.generateFileTokenFromFolder);
router.get(
  '/admin/all',
  authenticateToken,
  documentController.getAllDocumentsForAdmin
);
router.get('/admin/root-folders/:userId', authenticateToken, documentController.getAdminFolders)
router.get('/admin/subfolders/:folderId', authenticateToken, documentController.getAdminSubfolders)
router.get('/admin/folder-files/:folderId', authenticateToken, documentController.getAdminFolderFiles)
router.get('/admin/users-with-folders', authenticateToken, documentController.getAdminUsersWithFolders);
router.get("/version-summary/:versionId", authenticateToken, documentController.getVersionSummary);
router.get("/version-details/:versionId", authenticateToken, documentController.getVersionDetails);
router.delete('/versions/:id', authenticateToken, documentController.softDeleteVersion);
router.get('/:id/details', authenticateToken, documentController.getDocumentDetails);
// 🔒 File Integrity Verification (BSA 2023 s.63 / SOC 2 PI1 / ISO 27001 A.8.28)
router.get('/:id/verify-integrity', authenticateToken, documentController.verifyDocumentIntegrity);
// Shared By Me routes
router.get('/shared-by-me', authenticateToken, documentController.getSharedByMe);
router.get('/shared-folders-by-me', authenticateToken, documentController.getSharedFoldersByMe);
router.delete('/unshare-document/:documentId', authenticateToken, documentController.unshareDocument);
router.delete('/unshare-folder/:folderId', authenticateToken, documentController.unshareFolder);
router.get('/shared-folder-contents/:folderId', authenticateToken, documentController.getSharedFolderContentsByMe);
router.get('/shared-subfolders-by-me/:folderId', authenticateToken, documentController.getSharedSubfoldersByMe);
// Collaborator & Share Permissions Management routes
router.get('/item-shares/:itemType/:itemId', authenticateToken, documentController.getItemShares);
router.put('/share-permission', authenticateToken, documentController.updateSharePermission);
router.post('/unshare-recipient', authenticateToken, documentController.unshareRecipient);
router.get('/external-shares-by-me', authenticateToken, documentController.getExternalSharesByMe);
router.put('/external-share-permission/:id', authenticateToken, documentController.updateExternalSharePermission);
router.post('/revoke-external-share/:id', authenticateToken, documentController.revokeExternalShare);
router.post('/restore-external-share/:id', authenticateToken, documentController.restoreExternalShare);
router.delete('/external-share/:id', authenticateToken, documentController.deleteExternalShare);
// Copyright routes
router.get('/copyright', documentController.getCopyright);
router.put('/copyright', authenticateToken, documentController.updateCopyright);
router.put('/deleteCopyright', authenticateToken, documentController.deleteCopyright);
//home routes
router.get('/home', authenticateToken, documentController.getHomeData);

router.post('/mark-open', authenticateToken, documentController.markDocumentOpen)

router.get("/last-activity", authenticateToken, documentController.getLastActivity);
router.post('/convert', authenticateToken, documentController.convertFile);
router.get('/print/:id', authenticateToken, approvalGuard('FILE', 'PRINT'), documentController.printDocument);
router.post('/search', authenticateToken, documentController.searchDocuments);
router.post('/audit-trail', authenticateToken, documentController.getAuditTrail);
router.get('/system-audit-logs', authenticateToken, documentController.getSystemAuditLogs);
router.get('/security-anomalies', authenticateToken, documentController.getSecurityAnomalyAlerts);
router.patch('/security-anomalies/:id/status', authenticateToken, documentController.updateSecurityAnomalyStatus);
router.post('/security-anomalies/test-trigger', authenticateToken, documentController.testAnomalyTrigger);

router.post(
  "/upload-chunk",
  authenticateToken,
  (req, res, next) => {
    chunkUpload.single("chunk")(req, res, (err) => {
      if (err) {
        console.error("❌ Multer chunk upload error:", err.message);
        return res.status(400).json({ message: `Chunk upload rejected by server: ${err.message}` });
      }
      next();
    });
  },
  documentController.uploadChunk
);

router.post(
  "/merge-chunks",
  authenticateToken,
  documentController.mergeChunks
);

router.get('/:id/alert', authenticateToken, documentController.getAlertSettings);
router.post('/:id/alert', authenticateToken, documentController.updateAlertSettings);
router.post('/alerts/run-check', authenticateToken, documentController.triggerAlertCheck);

// File Grant Access routes
router.get('/:id/access', authenticateToken, documentController.getDocumentAccess);
router.post('/:id/access', authenticateToken, documentController.updateDocumentAccess);

// Redaction / Masking routes
router.post('/:id/redact/preview', authenticateToken, documentController.previewRedactedDoc);
router.post('/:id/redact/save-copy', authenticateToken, documentController.saveRedactedCopy);
router.post('/:id/redact/detect', authenticateToken, documentController.detectSensitiveData);

module.exports = router;

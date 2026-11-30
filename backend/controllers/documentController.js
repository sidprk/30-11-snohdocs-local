// documentController.js
// Facade/Aggregator Controller that re-exports all sub-controllers

const uploadController = require("./documentController/uploadController");
const getController = require("./documentController/getController");
const shareController = require("./documentController/shareController");
const deleteController = require("./documentController/deleteController");
const folderController = require("./documentController/folderController");
const downloadController = require("./documentController/downloadController");
const summaryController = require("./documentController/summaryController");
const versionController = require("./documentController/versionController");
const pinController = require("./documentController/pinController");
const officePatchController = require("./documentController/officePatchController");
const adminController = require("./documentController/adminController");
const moveCopyController = require("./documentController/moveCopyController");
const copyrightController = require("./documentController/copyrightController");
const conversionController = require("./documentController/conversionController");
const alertController = require("./documentController/alertController");
const shortcutController = require("./documentController/shortcutController");
const redactionController = require("./documentController/redactionController");
const ocrController = require("./documentController/ocrController");
const sectionsController = require("./documentController/sectionsController");

module.exports = {
  // From sectionsController
  getDocumentSections: sectionsController.getDocumentSections,
  // From ocrController
  ocrSearchDocument: ocrController.ocrSearchDocument,
  // From redactionController
  previewRedactedDoc: redactionController.previewRedactedDoc,
  saveRedactedCopy: redactionController.saveRedactedCopy,
  detectSensitiveData: redactionController.detectSensitiveData,
  // From shortcutController
  getShortcuts: shortcutController.getShortcuts,
  addShortcut: shortcutController.addShortcut,
  removeShortcut: shortcutController.removeShortcut,
  // From uploadController
  uploadChunk: uploadController.uploadChunk,
  mergeChunks: uploadController.mergeChunks,
  uploadDocument: uploadController.uploadDocument,
  uploadFolder: uploadController.uploadFolder,
  docUpload: uploadController.docUpload,
  // From getController
  getDocuments: getController.getDocuments,
  getAllDocumentsAndFolders: getController.getAllDocumentsAndFolders,
  getDocumentDetails: getController.getDocumentDetails,
  getHomeData: getController.getHomeData,
  markDocumentOpen: getController.markDocumentOpen,
  getLastActivity: getController.getLastActivity,
  searchDocuments: getController.searchDocuments,
  getAuditTrail: getController.getAuditTrail,
  getSystemAuditLogs: getController.getSystemAuditLogs,
  getSecurityAnomalyAlerts: getController.getSecurityAnomalyAlerts,
  updateSecurityAnomalyStatus: getController.updateSecurityAnomalyStatus,
  testAnomalyTrigger: getController.testAnomalyTrigger,
  verifyDocumentIntegrity: getController.verifyDocumentIntegrity,
  // From shareController
  shareDocument: shareController.shareDocument,
  getSharedToMe: shareController.getSharedToMe,
  shareFolder: shareController.shareFolder,
  getSharedToMeFolders: shareController.getSharedToMeFolders,
  getSharedToMeFiles: shareController.getSharedToMeFiles,
  unshareDocument: shareController.unshareDocument,
  unshareFolder: shareController.unshareFolder,
  getSharedFolderContentsByMe: shareController.getSharedFolderContentsByMe,
  getSharedSubfoldersByMe: shareController.getSharedSubfoldersByMe,
  getSharedByMe: shareController.getSharedByMe,
  getSharedFoldersByMe: shareController.getSharedFoldersByMe,
  getSharedFolderPathByMe: shareController.getSharedFolderPathByMe,
  fetchSharedDocument: shareController.fetchSharedDocument,
  fetchSharedDocumentByUrl: shareController.fetchSharedDocumentByUrl,
  getDocumentAccess: shareController.getDocumentAccess,
  updateDocumentAccess: shareController.updateDocumentAccess,
  getItemShares: shareController.getItemShares,
  updateSharePermission: shareController.updateSharePermission,
  unshareRecipient: shareController.unshareRecipient,
  updateExternalSharePermission: shareController.updateExternalSharePermission,
  revokeExternalShare: shareController.revokeExternalShare,
  restoreExternalShare: shareController.restoreExternalShare,
  deleteExternalShare: shareController.deleteExternalShare,
  getExternalSharesByMe: shareController.getExternalSharesByMe,
  // From deleteController
  softDeleteDocument: deleteController.softDeleteDocument,
  getRecycleBinDocuments: deleteController.getRecycleBinDocuments,
  getRecycleBinFolderContents: deleteController.getRecycleBinFolderContents,
  restoreFromRecycleBin: deleteController.restoreFromRecycleBin,
  permanentDeleteDocuments: deleteController.permanentDeleteDocuments,
  multipleDelete: deleteController.multipleDelete,
  getRecycleBinSettings: deleteController.getRecycleBinSettings,
  updateRecycleBinSettings: deleteController.updateRecycleBinSettings,
  // From folderController
  createFolder: folderController.createFolder,
  renameFolder: folderController.renameFolder,
  getFolders: folderController.getFolders,
  deleteFolderCascade: folderController.deleteFolderCascade,
  softDeleteFolderCascade: folderController.softDeleteFolderCascade,
  // From downloadController
  downloadDocument: downloadController.downloadDocument,
  getSignedDownloadUrl: downloadController.getSignedDownloadUrl,
  executeSecureDownload: downloadController.executeSecureDownload,
  downloadSharedDocument: downloadController.downloadSharedDocument,
  downloadByPath: downloadController.downloadByPath,
  generateSignedUrl: downloadController.generateSignedUrl,
  openLinkInBrowser: downloadController.openLinkInBrowser,
  publicDownload: downloadController.publicDownload,
  verifyDownloadToken: downloadController.verifyDownloadToken,
  getFileName: downloadController.getFileName,
  downloadByLink: downloadController.downloadByLink,
  downloadFolder: downloadController.downloadFolder,
  multipleDownload: downloadController.multipleDownload,
  verifyFolderToken: downloadController.verifyFolderToken,
  getPublicFolderContents: downloadController.getPublicFolderContents,
  publicCreateFolder: downloadController.publicCreateFolder,
  publicUploadDocument: downloadController.publicUploadDocument,
  generateFileTokenFromFolder: downloadController.generateFileTokenFromFolder,
  // From summaryController
  getSummary: summaryController.getSummary,
  postSummary: summaryController.postSummary,
  getVersionSummary: summaryController.getVersionSummary,
  getVersionDetails: summaryController.getVersionDetails,
  // From versionController
  uploadNewVersion: versionController.uploadNewVersion,
  getVersions: versionController.getVersions,
  downloadVersion: versionController.downloadVersion,
  softDeleteVersion: versionController.softDeleteVersion,
  // From pinController
  pinDocument: pinController.pinDocument,
  // From officePatchController
  serverFile: officePatchController.serverFile,
  getPatches: officePatchController.getPatches,
  putPatches: officePatchController.putPatches,
  saveDocumentAndPatches: officePatchController.saveDocumentAndPatches,
  // From adminController
  getAllDocumentsForAdmin: adminController.getAllDocumentsForAdmin,
  getAdminFolders: adminController.getAdminFolders,
  getAdminSubfolders: adminController.getAdminSubfolders,
  getAdminFolderFiles: adminController.getAdminFolderFiles,
  getAdminUsersWithFolders: adminController.getAdminUsersWithFolders,
  // From moveCopyController
  moveDocument: moveCopyController.moveDocument,
  copyFile: moveCopyController.copyFile,
  checkCopyConflicts: moveCopyController.checkCopyConflicts,
  // From copyrightController
  getCopyright: copyrightController.getCopyright,
  updateCopyright: copyrightController.updateCopyright,
  deleteCopyright: copyrightController.deleteCopyright,
  // From conversionController
  convertFile: conversionController.convertFile,
  getConvertedDocument: conversionController.getConvertedDocument,
  printDocument: conversionController.printDocument,
  // From alertController
  getAlertSettings: alertController.getAlertSettings,
  updateAlertSettings: alertController.updateAlertSettings,
  triggerAlertCheck: alertController.triggerAlertCheck,
};

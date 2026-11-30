const fs = require("fs");
const path = require("path");
const { getAbsoluteFilePath } = require("../../helpers/fileHelper");

const resolveFilePath = (storageFolderId, filename) => {
  const dirs = [
    path.join(process.cwd(), "uploads"),
    path.join(__dirname, "../../uploads"),
    path.join(process.cwd(), "backend", "uploads"),
  ];

  for (const uploadsDir of dirs) {
    const primaryPath = path.join(uploadsDir, storageFolderId, filename);
    if (fs.existsSync(primaryPath)) return primaryPath;

    const versionPath = path.join(uploadsDir, storageFolderId, "versions", filename);
    if (fs.existsSync(versionPath)) return versionPath;
  }

  return null;
};

const getActualFilePath = (storageFolderId, filename) => {
  return resolveFilePath(storageFolderId, filename);
};

const getFileAbsolutePath = (filepath) => {
  return getAbsoluteFilePath(filepath);
};

module.exports = {
  getActualFilePath,
  getFileAbsolutePath,
  resolveFilePath,
};

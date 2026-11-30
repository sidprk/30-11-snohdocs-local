const path = require("path");
const fs = require("fs");

/* =========================
   NORMALIZE PATH
========================= */
const normalizeFilePath = (p) => {
  return p.replace(/\\/g, "/");
  
};

/* =========================
   SAVE PATH (UPLOAD)
========================= */
const getRelativeFilePath = (absolutePath) => {
  const relativePath = path.relative(process.cwd(), absolutePath);
  return normalizeFilePath(relativePath);
};

/* =========================
   RESOLVE FILE PATH (FETCH)
========================= */
const getAbsoluteFilePath = (filepath) => {
  if (!filepath) return null;

  if (path.isAbsolute(filepath)) {
    return filepath;
  }

  let cleanPath = filepath;

  if (!cleanPath.startsWith("uploads/")) {
    cleanPath = `uploads/${cleanPath}`;
  }

  const candidate1 = path.join(process.cwd(), cleanPath);
  if (fs.existsSync(candidate1)) return candidate1;

  const backendDir = path.join(__dirname, "..");
  const candidate2 = path.join(backendDir, cleanPath);
  if (fs.existsSync(candidate2)) return candidate2;

  const candidate3 = path.join(backendDir, "..", cleanPath);
  if (fs.existsSync(candidate3)) return candidate3;

  return candidate1;
};

/* =========================
   SAFE RESOLVE (WITH CHECK)
========================= */
const resolveFileFromDBPath = (filepath) => {
  const absolutePath = getAbsoluteFilePath(filepath);

  if (!fs.existsSync(absolutePath)) {
    return null;
  }

  return absolutePath;
};

/* =========================
   ENSURE FOLDERS
========================= */
const ensureFolders = async (storageFolderId) => {
  const base = path.join(process.cwd(), "uploads");

  const mainDir = path.join(base, storageFolderId);
  const versionDir = path.join(mainDir, "versions");

  await fs.promises.mkdir(mainDir, { recursive: true });
  await fs.promises.mkdir(versionDir, { recursive: true });

  return { mainDir, versionDir };
};

/* =========================
   SAFE MOVE (CROSS-DEVICE FALLBACK)
========================= */
const safeMoveFile = async (oldPath, newPath) => {
  try {
    await fs.promises.rename(oldPath, newPath);
  } catch (err) {
    if (err.code === "EXDEV" || err.message?.includes("EXDEV")) {
      // Fallback for cross-device links (copy & delete)
      await fs.promises.copyFile(oldPath, newPath);
      await fs.promises.unlink(oldPath);
    } else {
      throw err;
    }
  }
};

module.exports = {
  normalizeFilePath,
  getRelativeFilePath,
  getAbsoluteFilePath,
  resolveFileFromDBPath,
  ensureFolders,
  safeMoveFile,
};
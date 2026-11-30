/**
 * Computes the total recursive size of every folder from a list of folders and files.
 * Handles nested subfolders: folder size = direct files size + all descendant folders' files size.
 *
 * @param {Array} folders - Array of folder objects ({ id, parent_id, ... })
 * @param {Array} files - Array of file objects ({ id, folder_id, size, ... })
 * @returns {Map<number, number>} Map of folderId -> totalSizeBytes
 */
export const computeFolderSizes = (folders = [], files = []) => {
  const directSizeMap = new Map();
  const childrenMap = new Map();

  // Initialize maps for all folders
  (folders || []).forEach((f) => {
    if (!f || f.id === undefined || f.id === null) return;
    const fId = Number(f.id);
    if (!directSizeMap.has(fId)) {
      directSizeMap.set(fId, 0);
    }
    if (!childrenMap.has(fId)) {
      childrenMap.set(fId, new Set());
    }
    if (f.parent_id !== null && f.parent_id !== undefined && f.parent_id !== "") {
      const pId = Number(f.parent_id);
      if (!childrenMap.has(pId)) {
        childrenMap.set(pId, new Set());
      }
      childrenMap.get(pId).add(fId);
    }
  });

  // Sum direct file sizes for each folder
  (files || []).forEach((file) => {
    if (!file) return;
    const fId =
      file.folder_id !== null && file.folder_id !== undefined && file.folder_id !== ""
        ? Number(file.folder_id)
        : null;
    if (fId !== null && directSizeMap.has(fId)) {
      const size = Number(file.size || 0);
      directSizeMap.set(fId, directSizeMap.get(fId) + size);
    }
  });

  // Memoized recursive calculation
  const totalSizeMap = new Map();
  const visited = new Set();

  const getRecursiveSize = (fId) => {
    if (totalSizeMap.has(fId)) return totalSizeMap.get(fId);
    if (visited.has(fId)) return 0; // prevent circular cycles
    visited.add(fId);

    let total = directSizeMap.get(fId) || 0;
    const children = childrenMap.get(fId);
    if (children) {
      for (const childId of children) {
        total += getRecursiveSize(childId);
      }
    }
    visited.delete(fId);
    totalSizeMap.set(fId, total);
    return total;
  };

  (folders || []).forEach((f) => {
    if (f && f.id !== undefined && f.id !== null) {
      getRecursiveSize(Number(f.id));
    }
  });

  return totalSizeMap;
};

/**
 * Format byte count into human readable string (Bytes, KB, MB, GB, etc.)
 */
export const formatFileSize = (bytes) => {
  if (bytes === undefined || bytes === null || isNaN(Number(bytes))) return "0 Bytes";
  const numBytes = Number(bytes);
  if (numBytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(numBytes) / Math.log(k));
  const idx = Math.min(i, sizes.length - 1);
  return parseFloat((numBytes / Math.pow(k, idx)).toFixed(1)) + " " + sizes[idx];
};

const db = require("../db");

/**
 * Checks whether a user has permission to upload/create items in a folder.
 * Permitted if:
 * 1. User is the creator/owner of the folder (folders.user_id = userId)
 * 2. OR the folder (or any ancestor folder) is shared with the user with 'Owner' (or 'Editor') role
 *    either directly (shared_to = userId) or via user's teams/groups (group_id IN user's groups).
 * 
 * @param {number|string} folderId
 * @param {number|string} userId
 * @returns {Promise<{ hasAccess: boolean, isOwner: boolean, folderOwnerId: number, role: string, folderPath: string }>}
 */
async function getFolderUploadAccess(folderId, userId) {
  if (!folderId) {
    return { hasAccess: false, error: "Folder ID required" };
  }

  const [folderRows] = await db.query(
    "SELECT id, user_id, path FROM folders WHERE id = ? AND is_deleted = 0",
    [folderId]
  );

  if (folderRows.length === 0) {
    return { hasAccess: false, error: "Folder not found" };
  }

  const folder = folderRows[0];

  // 1. Direct owner
  if (Number(folder.user_id) === Number(userId)) {
    return {
      hasAccess: true,
      isOwner: true,
      folderOwnerId: folder.user_id,
      role: "Owner",
      folderPath: folder.path,
    };
  }

  // 2. Check shared permission on this folder or any ancestor folder
  const [sfRows] = await db.query(
    `SELECT sf.role, sf.shared_by
     FROM shared_folders sf
     JOIN folders f ON sf.folder_id = f.id
     WHERE f.is_deleted = 0
       AND ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
       AND (f.id = ? OR (? LIKE CONCAT(f.path, '/%') OR ? = f.path))
     ORDER BY 
       CASE sf.role
         WHEN 'Owner' THEN 3
         WHEN 'Editor' THEN 2
         WHEN 'Viewer' THEN 1
         ELSE 0
       END DESC
     LIMIT 1`,
    [userId, userId, folderId, folder.path || "", folder.path || ""]
  );

  if (sfRows.length > 0) {
    const role = sfRows[0].role;
    const canUpload = String(role).trim().toLowerCase() === "owner";
    return {
      hasAccess: canUpload,
      isOwner: false,
      folderOwnerId: folder.user_id,
      role: role,
      folderPath: folder.path,
    };
  }

  return { hasAccess: false, error: "Access denied" };
}

/**
 * Propagates the sharing permissions of a parent folder to a child item (file or subfolder).
 * If direct shares are empty, checks ancestor folders along the path.
 * 
 * @param {number} childId - The ID of the document or folder.
 * @param {string} childType - The type of the child item ('document' or 'folder').
 * @param {number} parentFolderId - The ID of the parent folder.
 */
async function propagateSharingToChild(childId, childType, parentFolderId) {
  if (!parentFolderId) return;

  try {
    // 1. Get all sharing permissions of the parent folder
    let [parentShares] = await db.query(
      "SELECT shared_by, shared_to, role, group_id FROM shared_folders WHERE folder_id = ?",
      [parentFolderId]
    );

    // If direct shares on parentFolderId are not found, check ancestor folders along the path
    if (parentShares.length === 0) {
      const [parentFolder] = await db.query(
        "SELECT path FROM folders WHERE id = ?",
        [parentFolderId]
      );
      if (parentFolder.length > 0 && parentFolder[0].path) {
        const [ancestorShares] = await db.query(
          `SELECT sf.shared_by, sf.shared_to, sf.role, sf.group_id 
           FROM shared_folders sf
           JOIN folders f ON sf.folder_id = f.id
           WHERE (? LIKE CONCAT(f.path, '/%') OR ? = f.path)`,
          [parentFolder[0].path, parentFolder[0].path]
        );
        parentShares = ancestorShares;
      }
    }

    if (parentShares.length === 0) return;

    // Deduplicate shares by recipient
    const seen = new Set();
    const uniqueShares = parentShares.filter((s) => {
      const key = `${s.shared_to || "null"}-${s.group_id || "null"}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (childType === "document") {
      // Clean existing shares for this document to avoid duplicates
      await db.query("DELETE FROM shared_documents WHERE document_id = ?", [childId]);

      // 2. Build the values array to insert into shared_documents
      const values = uniqueShares.map((share) => [
        childId,
        null, // version_id is null for original document share
        share.shared_by,
        share.shared_to || null,
        share.role || "Viewer",
        null, // expiry_date is null for inherited parent folder share
        share.group_id || null,
      ]);

      if (values.length > 0) {
        await db.query(
          `INSERT INTO shared_documents 
           (document_id, version_id, shared_by, shared_to, role, expiry_date, group_id)
           VALUES ?`,
          [values]
        );
      }
    } else if (childType === "folder") {
      // Clean existing shares for this folder to avoid duplicates
      await db.query("DELETE FROM shared_folders WHERE folder_id = ?", [childId]);

      // 2. Build the values array to insert into shared_folders
      const values = uniqueShares.map((share) => [
        childId,
        share.shared_by,
        share.shared_to || null,
        share.role || "Viewer",
        share.group_id || null,
      ]);

      if (values.length > 0) {
        await db.query(
          `INSERT INTO shared_folders 
           (folder_id, shared_by, shared_to, role, group_id)
           VALUES ?`,
          [values]
        );
      }

      // 3. Propagate to child documents
      const [childDocs] = await db.query(
        "SELECT id FROM documents WHERE folder_id = ? AND is_deleted = 0",
        [childId]
      );
      for (const doc of childDocs) {
        await propagateSharingToChild(doc.id, "document", childId);
      }

      // 4. Propagate to child subfolders
      const [childFolders] = await db.query(
        "SELECT id FROM folders WHERE parent_id = ? AND is_deleted = 0",
        [childId]
      );
      for (const sub of childFolders) {
        await propagateSharingToChild(sub.id, "folder", childId);
      }
    }
  } catch (err) {
    console.error("Error in propagateSharingToChild:", err);
  }
}

module.exports = {
  propagateSharingToChild,
  getFolderUploadAccess,
};

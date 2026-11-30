const db = require("../db");
const { createNotification } = require("./notificationService");
function normalizeFolderName(name = "Unknown") {
  return name
    .toString()
    .trim()
    .replace(/[<>:"/\\|?*]/g, "")
    .replace(/\s+/g, " ")
    .substring(0, 60);
}

async function findOrCreateFolder({
  name,
  parentId = null,
  userId,
  color = "#FFD700"
}) {
  const folderName = normalizeFolderName(name);

  let path = folderName;

  if (parentId) {
    const [[parent]] = await db.query(
      `SELECT path FROM folders WHERE id = ? AND user_id = ?`,
      [parentId, userId]
    );
    if (!parent) throw new Error("Parent folder not found");
    path = `${parent.path}/${folderName}`;
  }

  const [existing] = await db.query(
    `SELECT * FROM folders WHERE path = ? AND user_id = ?`,
    [path, userId]
  );

  if (existing.length) return existing[0];

  const [res] = await db.query(
    `INSERT INTO folders (name, path, user_id, parent_id, color)
     VALUES (?, ?, ?, ?, ?)`,
    [folderName, path, userId, parentId, color]
  );
  let message;

  if (!parentId) {
    message = `New folder "${folderName}" created from email`;
  } else {
    const [[parent]] = await db.query(
      `SELECT name FROM folders WHERE id = ?`,
      [parentId]
    );

    message = parent
      ? `New folder "${folderName}" created inside "${parent.name}"`
      : `New folder "${folderName}" created`;
  }

  await createNotification({
    user_id: userId,
    event_type: "EMAIL_FOLDER_CREATED",
    reference_id: res.insertId,
    reference_table: "folders",
    title: "Folder Created",
    message
  });

  return {
    id: res.insertId,
    name: folderName,
    path,
    parent_id: parentId
  };
}

async function resolveFolderForIMAP({
  userId,
  fileType,
  metadata = {},
  mailMeta = {},
  senderMail = null
}) {
  console.log(`📂 [FolderMapping] Starting resolution for userId=${userId}, fileType="${fileType}"`);
  console.log(`📂 [FolderMapping] Metadata:`, JSON.stringify(metadata));

  /* 1️⃣ Document type folder (e.g. Invoice, Salary, HR, or Other) */
  let rawType = metadata.document_type || metadata.file_type || metadata.type || fileType || "Other";

  // Normalize type name to Title Case (e.g., invoice -> Invoice, salary_slip -> Salary Slip)
  let typeName = rawType
    .toString()
    .split(/[_-]/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");

  const docTypeFolder = await findOrCreateFolder({
    name: typeName,
    parentId: null,
    userId
  });

  /* 2️⃣ Sender's Email Folder inside Document Type Folder */
  let emailFolder = senderMail || mailMeta.sender || "unknown_sender";

  // Clean display names if any (e.g. Yogesh <yogeshaswani1711@gmail.com> -> yogeshaswani1711@gmail.com)
  const match = emailFolder.match(/<([^>]+)>/);
  emailFolder = (match ? match[1] : emailFolder).trim().toLowerCase();

  console.log(`📂 [FolderMapping] Resolved Sender Email Folder: "${emailFolder}" (inside type folder "${typeName}")`);

  const entityFolder = await findOrCreateFolder({
    name: emailFolder,
    parentId: docTypeFolder.id,
    userId
  });

  return entityFolder.id;
}

async function resolveFolderForManualUpload({
  userId,
  fileType,
  metadata = {}
}) {
  console.log(`📂 [FolderMapping] Starting resolveFolderForManualUpload for userId=${userId}, fileType="${fileType}"`);
  console.log(`📂 [FolderMapping] Metadata:`, JSON.stringify(metadata));

  /* 1️⃣ Document type folder (e.g. Invoice, Salary, HR, or Other) */
  let rawType = metadata.document_type || metadata.file_type || metadata.type || fileType || "Other";

  // Normalize type name to Title Case
  let typeName = rawType
    .toString()
    .split(/[_-]/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");

  const docTypeFolder = await findOrCreateFolder({
    name: typeName,
    parentId: null,
    userId
  });

  return docTypeFolder.id;
}

module.exports = { resolveFolderForIMAP, resolveFolderForManualUpload, findOrCreateFolder };

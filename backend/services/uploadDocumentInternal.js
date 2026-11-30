const fs = require("fs");
const path = require("path");
const db = require("../db");
const { createNotification } = require("./notificationService");
const { safeMoveFile } = require("../helpers/fileHelper");
const { generateFolderId } = require("../helpers/generateFolderId");

const normalize = p => p.replace(/\\/g, "/");

async function uploadDocumentInternal({
  userId,
  file,
  folderId = null,
  mailAttachmentId = null,
  skipProcessing = false
}) {
  const storageFolderId = generateFolderId();
  const mainDir = path.join("uploads", storageFolderId);

  fs.mkdirSync(mainDir, { recursive: true });

  const finalPath = path.join(mainDir, file.originalname);
  await safeMoveFile(file.path, finalPath);

  let fileSize = file.size;
  try {
    const { compressDocumentFile } = require("./document/compressionService");
    const compRes = await compressDocumentFile(finalPath);
    if (compRes.compressed) fileSize = compRes.compressedSize;
  } catch (compErr) {
    console.error("Pre-insert compression failed in uploadDocumentInternal:", compErr);
  }

  const [result] = await db.query(
    `INSERT INTO documents
     (filename, filepath, mimetype, size, user_id, folder_id, storage_folder_id, mail_attachment_id, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    [
      file.originalname,
      normalize(finalPath),
      file.mimetype,
      fileSize,
      userId,
      folderId,
      storageFolderId,
      mailAttachmentId
    ]
  );
  // 🔥 Only send generic notification for non-mail uploads
  // Mail uploads get a richer notification from mailUploadAdapterService with sender + folder info
  if (!mailAttachmentId) {
    await createNotification({                      
      user_id: userId,
      event_type: "EMAIL_DOCUMENT_IMPORTED",
      reference_id: result.insertId,
      reference_table: "documents",
      title: "New Document from Email",
      message: `New document "${file.originalname}" received via email`
    });
  }
  

  // 🔥 Trigger AI Processing (Summary, RAG)
  if (!skipProcessing) {
    const { processDocument } = require("./processDocument");
    processDocument(
      path.join(process.cwd(), finalPath),
      result.insertId,
      file.originalname,
      false // isVersion = false
    ).catch(err => console.error("❌ AI Processing failed for document:", err));
  }

  return { id: result.insertId };
}

module.exports = { uploadDocumentInternal };

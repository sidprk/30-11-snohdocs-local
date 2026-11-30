// const { extractText } = require("./documentTextService");
// const { generateSummaryAndMetadata } = require("./gptSummaryService");
// const { uploadDocumentInternal } = require("./uploadDocumentInternal");
// const { uploadVersionInternal } = require("./uploadVersionInternal");
// const { findOrCreateMailAttachment } = require("./mailAttachmentService");
// const { isSimilarMetadata } = require("./metadataSimilarity");
// const { resolveFolderForIMAP } = require("./folderMappingService");
// const db = require("../db");

// /* ===============================
//    NORMALIZERS
// =============================== */
// function normalizeEmail(email = "") {
//   const match = email.match(/<([^>]+)>/);
//   return (match ? match[1] : email).trim().toLowerCase();
// }

// function normalizeSubject(subject = "") {
//   return subject.replace(/^(re|fw|fwd):\s*/gi, "").trim().toLowerCase();
// }

// /* ===============================
//    MAIN HANDLER
// =============================== */
// async function handleMailDocument({ user, file, mailMeta }) {
//   const userId = user.userId;

//   const cleanSubject = normalizeSubject(mailMeta.subject || "");
//   const sender = normalizeEmail(mailMeta.sender || "");

//   /* ===============================
//      1️⃣ EXTRACT TEXT
//   =============================== */
//   let text = "";
//   try {
//     text = await extractText(file.path, file.mimetype);
//   } catch (err) {
//     console.error("❌ Text extraction failed:", err.message);
//   }

//   /* ===============================
//      2️⃣ GPT → METADATA
//   =============================== */
//   let ai = { summary: "", file_type: "other", metadata: {} };
//   try {
//     ai = await generateSummaryAndMetadata({
//       text,
//       subject: mailMeta.subject,
//       from: mailMeta.sender,
//       filename: file.originalname
//     });
//   } catch (err) {
//     console.error("❌ GPT failed:", err.message);
//   }

//   const newMeta = ai.metadata || {};

//   /* ===============================
//      3️⃣ RESOLVE FOLDER
//   =============================== */
//   let folderId = null;
//   try {
//     folderId = await resolveFolderForIMAP({
//       userId,
//       fileType: ai.file_type,
//       metadata: newMeta,
//       mailMeta
//     });
//   } catch (err) {
//     console.error("❌ Folder resolve failed:", err.message);
//   }

//   /* =====================================================
//      4️⃣ REPLY / CONTINUATION CHECK (MAIL ATTACHMENT FIRST)
//   ====================================================== */
//   const [existingAttachments] = await db.query(
//     `SELECT *
//      FROM mail_attachments
//      WHERE user_id = ?
//        AND sender_mail = ?
//        AND subject = ?
//      ORDER BY id DESC
//      LIMIT 1`,
//     [userId, sender, cleanSubject]
//   );

//   if (existingAttachments.length) {
//     const attachment = existingAttachments[0];

//     const [[doc]] = await db.query(
//       `SELECT *
//        FROM documents
//        WHERE mail_attachment_id = ?
//          AND user_id = ?
//          AND is_deleted = 0
//        LIMIT 1`,
//       [attachment.id, userId]
//     );

//     if (doc) {
//       let oldMeta = {};
//       try {
//         oldMeta =
//           typeof doc.metadata === "string"
//             ? JSON.parse(doc.metadata || "{}")
//             : doc.metadata || {};
//       } catch {}

//       // 🔥 VERSION DECISION
//       if (isSimilarMetadata(newMeta, oldMeta)) {
//         console.log("♻️ VERSION DETECTED (REPLY / CONTINUATION)");

//         await uploadVersionInternal({
//           user,
//           file,
//           documentId: doc.id,
//           metadata: newMeta
//         });

//         return { type: "version", documentId: doc.id };
//       }
//     }
//   }

//   /* ===============================
//      5️⃣ NEW DOCUMENT FLOW
//   =============================== */

//   // 🔥 MAIL ATTACHMENT FIRST
//   const mailAttachment = await findOrCreateMailAttachment({
//     userId,
//     senderMail: sender,
//     receiverMail: mailMeta.receiver,
//     subject: cleanSubject,
//     mailDate: mailMeta.date || new Date(),
//     messageId: mailMeta.messageId
//   });

//   console.log("🆕 NEW DOCUMENT CREATED");

//   const doc = await uploadDocumentInternal({
//     userId,
//     file,
//     mailAttachmentId: mailAttachment.id
//   });

//   await db.query(
//     `UPDATE documents
//      SET summary = ?, file_type = ?, metadata = ?, folder_id = ?
//      WHERE id = ?`,
//     [
//       ai.summary || "",
//       ai.file_type || "other",
//       JSON.stringify(newMeta),
//       folderId,
//       doc.id
//     ]
//   );

//   return {
//     type: "new",
//     documentId: doc.id
//   };
// }

// module.exports = { handleMailDocument };

const { uploadDocumentInternal } = require("./uploadDocumentInternal");
const { uploadVersionInternal } = require("./uploadVersionInternal");
const { findOrCreateMailAttachment } = require("./mailAttachmentService");
const { isSimilarMetadata } = require("./metadataSimilarity");
const { resolveFolderForIMAP } = require("./folderMappingService");
const { processDocument } = require("./processDocument");
const { createNotification } = require("./notificationService");
const db = require("../db");
const path = require("path");
const fs = require("fs");

/* ===============================
   NORMALIZERS
=============================== */
function normalizeEmail(email = "") {
  const match = email.match(/<([^>]+)>/);
  return (match ? match[1] : email).trim().toLowerCase();
}

function normalizeSubject(subject = "") {
  return subject.replace(/^(re|fw|fwd):\s*/gi, "").trim().toLowerCase();
}

/**
 * Helper to get absolute path from DB filepath
 */
function getAbsolutePath(dbPath) {
  if (path.isAbsolute(dbPath)) return dbPath;
  return path.join(process.cwd(), dbPath);
}

/* ===============================
   MAIN HANDLER
=============================== */
async function handleMailDocument({ user, file, mailMeta }) {
  const userId = user.userId;
  const mailConfigId = mailMeta.mailConfigId;
  const cleanSubject = normalizeSubject(mailMeta.subject || "");
  const sender = normalizeEmail(mailMeta.sender || "");

  const { logMailEvent } = require("../utils/mailLogger");

  // Helper to safely extract nested metadata
  const getMetadataObject = (doc) => {
    if (!doc || !doc.metadata) return {};
    try {
      const parsed = typeof doc.metadata === "string" ? JSON.parse(doc.metadata) : doc.metadata;
      return parsed.metadata || parsed || {};
    } catch (e) {
      return {};
    }
  };

  /* =====================================================
     📂 CASE A: ZIP FLOW (isFromZip = true)
     Directly upload, process, and skip version check / routing.
  ====================================================== */
  if (mailMeta.isFromZip) {
    logMailEvent(userId, mailConfigId, `🆕 Processing ZIP file component "${file.originalname}"...`, "info");

    // A. Create Mail Attachment record if one doesn't exist
    const mailAttachment = await findOrCreateMailAttachment({
      userId,
      senderMail: sender,
      receiverMail: mailMeta.receiver,
      subject: cleanSubject,
      mailDate: mailMeta.date || new Date(),
      messageId: mailMeta.messageId
    });

    // B. Direct upload into the correct folderId
    const uploadResult = await uploadDocumentInternal({
      userId,
      file,
      folderId: mailMeta.folderId, // nested folder id from ZIP
      mailAttachmentId: mailAttachment.id,
      skipProcessing: true
    });

    const docId = uploadResult.id;

    // C. Fetch doc
    const [[docRecord]] = await db.query(
      `SELECT * FROM documents WHERE id = ?`,
      [docId]
    );

    // D. Trigger AI Processing
    logMailEvent(userId, mailConfigId, `🧠 [Adapter] ZIP file component uploaded. Dispatching to AI cognitive engine...`, "info");
    await processDocument(
      getAbsolutePath(docRecord.filepath),
      docId,
      file.originalname,
      false, // isVersion
      false, // skipSummary
      userId,
      mailConfigId
    );

    logMailEvent(userId, mailConfigId, `✅ Successfully imported ZIP file component "${file.originalname}".`, "success");
    return {
      type: "new",
      documentId: docId
    };
  }

  /* =====================================================
     📄 CASE B: NORMAL EMAIL DOCUMENT FLOW
     First, upload as a new temporary document and process AI metadata.
  ====================================================== */
  logMailEvent(userId, mailConfigId, `🆕 Analyzing "${file.originalname}"...`, "info");

  // A. Create Mail Attachment record
  const mailAttachment = await findOrCreateMailAttachment({
    userId,
    senderMail: sender,
    receiverMail: mailMeta.receiver,
    subject: cleanSubject,
    mailDate: mailMeta.date || new Date(),
    messageId: mailMeta.messageId
  });

  // B. Initial Upload (into its own storage folder, no parent folder yet)
  const uploadResult = await uploadDocumentInternal({
    userId,
    file,
    mailAttachmentId: mailAttachment.id,
    skipProcessing: true
  });

  const docId = uploadResult.id;

  // C. Fetch doc to get filepath
  const [[docRecord]] = await db.query(
    `SELECT * FROM documents WHERE id = ?`,
    [docId]
  );

  // D. Trigger AI Processing
  logMailEvent(userId, mailConfigId, `🧠 [Adapter] Document uploaded. Dispatching to AI cognitive engine...`, "info");
  const aiResponse = await processDocument(
    getAbsolutePath(docRecord.filepath),
    docId,
    file.originalname,
    false, // isVersion
    false, // skipSummary
    userId,
    mailConfigId
  );

  // Re-fetch the processed document record to get newly generated metadata
  const [[processedDocRecord]] = await db.query(
    `SELECT * FROM documents WHERE id = ?`,
    [docId]
  );

  // E. Versioning Check (Subject + Sender + Metadata check)
  // Find potential matching documents
  const [potentialMatches] = await db.query(
    `SELECT d.*, ma.sender_mail, ma.subject AS mail_subject
     FROM documents d
     JOIN mail_attachments ma ON d.mail_attachment_id = ma.id
     WHERE d.user_id = ? AND d.is_deleted = 0 AND ma.sender_mail = ? AND ma.subject = ? AND d.id != ?`,
    [userId, sender, cleanSubject, docId]
  );

  let isVersion = false;
  let targetDoc = null;

  const newDocMeta = getMetadataObject(processedDocRecord);

  for (const match of potentialMatches) {
    const matchMeta = getMetadataObject(match);
    if (isSimilarMetadata(newDocMeta, matchMeta)) {
      isVersion = true;
      targetDoc = match;
      break;
    }
  }

  /* =====================================================
     ♻️ VERSION MATCH FOUND
     Convert the newly uploaded document into a version of targetDoc.
  ====================================================== */
  if (isVersion && targetDoc) {
    logMailEvent(userId, mailConfigId, `♻️ Existing document matching Subject "${cleanSubject}" and metadata found (ID: ${targetDoc.id}). Converting to a new version...`, "info");

    // 1. Delete the new temporary document record from DB
    await db.query(`DELETE FROM documents WHERE id = ?`, [docId]);

    // 2. Call uploadVersionInternal to store the file as a version of the matching document
    // We pass the file at its current absolute path as the file parameter
    const versionResult = await uploadVersionInternal({
      user: { userId },
      file: {
        path: getAbsolutePath(processedDocRecord.filepath),
        originalname: processedDocRecord.filename,
        mimetype: processedDocRecord.mimetype,
        size: processedDocRecord.size
      },
      documentId: targetDoc.id,
      skipProcessing: true
    });

    // 3. Clean up the temporary document storage folder (the upload folder created for docId)
    const tempStorageFolderDir = path.dirname(getAbsolutePath(processedDocRecord.filepath));
    try {
      if (fs.existsSync(tempStorageFolderDir)) {
        fs.rmSync(tempStorageFolderDir, { recursive: true, force: true });
      }
    } catch (cleanupErr) {
      console.error("❌ Temporary storage folder cleanup failed:", cleanupErr.message);
    }

    // 4. Trigger AI Processing for the newly created version
    logMailEvent(userId, mailConfigId, `🧠 [Adapter] Document version registered. Dispatching to AI cognitive engine...`, "info");
    await processDocument(
      getAbsolutePath(versionResult.filepath),
      versionResult.versionId,
      processedDocRecord.filename,
      true, // isVersion
      false, // skipSummary
      userId,
      mailConfigId
    );

    logMailEvent(userId, mailConfigId, `✅ Successfully imported new version for "${targetDoc.filename}".`, "success");

    // 5. Send notification
    try {
      await createNotification({
        user_id: userId,
        event_type: "EMAIL_VERSION_IMPORTED",
        reference_id: targetDoc.id,
        reference_table: "documents",
        title: "New Version from Email",
        message: `New version of "${targetDoc.filename}" received from ${sender} via email`
      });
    } catch (notifErr) {
      console.error("❌ Notification error (version):", notifErr.message);
    }

    return { type: "version", documentId: targetDoc.id };
  }

  /* =====================================================
     📁 NO VERSION MATCH: ROUTE TO FOLDERS OR ROOT
     Evaluate folder routing: resolve and create category & sender folders.
  ====================================================== */
  const aiData = aiResponse?.metadata || {};
  const fileType = aiData.file_type || processedDocRecord.file_type || "other";
  const innerMeta = aiData.metadata || getMetadataObject(processedDocRecord);

  logMailEvent(userId, mailConfigId, `📁 Resolving target folder and organizing document (Category: "${fileType}")...`, "info");

  let resolvedFolderId = null;
  let resolvedFolderName = "Root";

  try {
    resolvedFolderId = await resolveFolderForIMAP({
      userId,
      fileType: fileType,
      metadata: innerMeta,
      mailMeta,
      senderMail: sender
    });

    // Fetch folder name/path for notification
    try {
      const [[folderRow]] = await db.query(
        `SELECT name, path FROM folders WHERE id = ?`,
        [resolvedFolderId]
      );
      if (folderRow) resolvedFolderName = folderRow.path || folderRow.name;
    } catch (e) { }

    logMailEvent(userId, mailConfigId, `📁 Document organized successfully under Category Folder "${resolvedFolderName}".`, "success");

    // Update document with the correct folder
    await db.query(
      `UPDATE documents SET folder_id = ? WHERE id = ?`,
      [resolvedFolderId, docId]
    );
  } catch (err) {
    logMailEvent(userId, mailConfigId, `⚠️ Folder organization failed: ${err.message}. Saving to root.`, "warning");
  }

  // Send notification for new document
  try {
    await createNotification({
      user_id: userId,
      event_type: "EMAIL_DOCUMENT_IMPORTED",
      reference_id: docId,
      reference_table: "documents",
      title: "New Document from Email",
      message: `"${file.originalname}" received from ${sender} → saved to "${resolvedFolderName}"`
    });
  } catch (notifErr) {
    console.error("❌ Notification error (new doc):", notifErr.message);
  }

  logMailEvent(userId, mailConfigId, `✅ Successfully imported new document "${file.originalname}".`, "success");
  return {
    type: "new",
    documentId: docId
  };
}

module.exports = { handleMailDocument };

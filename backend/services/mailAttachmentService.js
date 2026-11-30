// const db = require("../db");

// async function findOrCreateMailAttachment({
//   userId,
//   senderMail,
//   receiverMail,
//   subject,
//   mailDate
// }) {
//   const [rows] = await db.query(
//     `SELECT id FROM mail_attachments
//      WHERE user_id = ?
//        AND sender_mail = ?
//        AND receiver_mail = ?
//        AND subject = ?
//      LIMIT 1`,
//     [userId, senderMail, receiverMail, subject]
//   );

//   if (rows.length) {
//     return { mailAttachmentId: rows[0].id, isNew: false };
//   }

//   const [result] = await db.query(
//     `INSERT INTO mail_attachments
//      (user_id, sender_mail, receiver_mail, subject, mail_date)
//      VALUES (?, ?, ?, ?, ?)`,
//     [userId, senderMail, receiverMail, subject, mailDate]
//   );

//   return { mailAttachmentId: result.insertId, isNew: true };
// }

// module.exports = { findOrCreateMailAttachment };

// const db = require("../db");

// async function findOrCreateMailAttachment({
//   userId,
//   senderMail,
//   receiverMail,
//   subject,
//   mailDate
// }) {
//   const [rows] = await db.query(
//     `SELECT * FROM mail_attachments
//      WHERE user_id = ?
//        AND sender_mail = ?
//        AND receiver_mail = ?
//        AND subject = ?
//      LIMIT 1`,
//     [userId, senderMail, receiverMail, subject]
//   );

//   if (rows.length) return rows[0];

//   const [result] = await db.query(
//     `INSERT INTO mail_attachments
//      (user_id, sender_mail, receiver_mail, subject, mail_date)
//      VALUES (?, ?, ?, ?, ?)`,
//     [userId, senderMail, receiverMail, subject, mailDate]
//   );

//   return {
//     id: result.insertId,
//     document_id: null
//   };
// }

// module.exports = { findOrCreateMailAttachment };

const db = require("../db");

async function findOrCreateMailAttachment({
  userId,
  senderMail,
  receiverMail,
  subject,
  mailDate,
  messageId
}) {
  // 🔥 SAME EMAIL GUARD
  const [rows] = await db.query(
    `SELECT * FROM mail_attachments
     WHERE user_id = ?
       AND message_id = ?
     LIMIT 1`,
    [userId, messageId]
  );

  if (rows.length) return rows[0];

  const [result] = await db.query(
    `INSERT INTO mail_attachments
     (user_id, sender_mail, receiver_mail, subject, mail_date, message_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, senderMail, receiverMail, subject, mailDate, messageId]
  );

  return {
    id: result.insertId,
    document_id: null
  };
}

module.exports = { findOrCreateMailAttachment };


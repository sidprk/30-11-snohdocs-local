const db = require("../db");

async function createMailConfig(userId, data) {
  const {
    provider,
    email,
    imap_host,
    imap_port,
    username,
    encryptedPassword
  } = data;

  const [result] = await db.query(
    `INSERT INTO mail_configs
     (user_id, provider, email, imap_host, imap_port,
      username, encrypted_password, status, sync_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'inactive', 'pending')`,
    [
      userId,
      provider,
      email,
      imap_host,
      imap_port,
      username,
      encryptedPassword
    ]
  );

  return result.insertId; // 🔥 Return the new config ID
}

module.exports = { createMailConfig };

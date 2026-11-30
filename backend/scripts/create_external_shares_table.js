const db = require('../db');

async function createTable() {
  const sql = `
    CREATE TABLE IF NOT EXISTS external_shares (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_id INT NULL,
      folder_id INT NULL,
      shared_by INT NOT NULL,
      recipient_email VARCHAR(255) NOT NULL,
      role ENUM('Owner', 'Editor', 'Viewer') NOT NULL DEFAULT 'Viewer',
      token_id VARCHAR(64) NOT NULL,
      token TEXT NULL,
      expiry_date DATETIME NULL,
      access_code VARCHAR(50) NULL,
      password_hash VARCHAR(255) NULL,
      is_revoked TINYINT(1) NOT NULL DEFAULT 0,
      revoked_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_ext_doc (document_id),
      INDEX idx_ext_folder (folder_id),
      INDEX idx_ext_shared_by (shared_by),
      INDEX idx_ext_email (recipient_email),
      INDEX idx_ext_token_id (token_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(sql);
    console.log("SUCCESS: external_shares table created or exists.");
    const [desc] = await db.query("DESCRIBE external_shares");
    console.log(desc);
  } catch (err) {
    console.error("ERROR creating table:", err);
  } finally {
    process.exit(0);
  }
}

createTable();

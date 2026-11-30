// backend/models/User.js
const db = require("../db");
const bcrypt = require("bcrypt");
const { ensureColumn } = require("../utils/schemaHelper");
require("dotenv").config();

// ==================== TABLE CREATION FUNCTIONS ====================

// 1. ROLES TABLE
const createRolesTable = async () => {
  const query = `
  CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ Roles table created successfully.");

    await ensureColumn("roles", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("roles", "name", "VARCHAR(100) NOT NULL UNIQUE");
    await ensureColumn("roles", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("roles", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");

    await seedDefaultRoles();
  } catch (error) {
    console.error("❌ Error creating roles table:", error);
    throw error;
  }
};

const seedDefaultRoles = async () => {
  try {
    await db.query(`
      INSERT IGNORE INTO roles (name) VALUES
      ('Super Admin'),
      ('Admin'),
      ('User')
    `);
    console.log("✅ Default roles checked and seeded.");
  } catch (error) {
    console.error("❌ Error seeding default roles:", error);
  }
};

// 2. PERMISSIONS TABLE
const createPermissionsTable = async () => {
  const query = `
  CREATE TABLE IF NOT EXISTS permissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(100) NOT NULL UNIQUE,
  description VARCHAR(255)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ Permissions table created successfully.");

    await ensureColumn("permissions", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("permissions", "code", "VARCHAR(100) NOT NULL UNIQUE");
    await ensureColumn("permissions", "description", "VARCHAR(255)");

    await seedDefaultPermissions();
  } catch (error) {
    console.error("❌ Error creating permissions table:", error);
    throw error;
  }
};

// 3. USERSTABLE (CORE USERS TABLE)
// const createUsersTable = async () => {
//   const query = `
//     CREATE TABLE IF NOT EXISTS userstable (
//       id INT AUTO_INCREMENT PRIMARY KEY,
//       firstname VARCHAR(255) NOT NULL,
//       lastname VARCHAR(255) NOT NULL,
//       email VARCHAR(255) NOT NULL UNIQUE,
//       password VARCHAR(255) NOT NULL
//     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
//   `;
//   try {
//     await db.query(query);
//     console.log("✅ Users table created successfully.");

//     await ensureColumn("userstable", "id", "INT AUTO_INCREMENT PRIMARY KEY");
//     await ensureColumn("userstable", "firstname", "VARCHAR(255) NOT NULL");
//     await ensureColumn("userstable", "lastname", "VARCHAR(255) NOT NULL");
//     await ensureColumn("userstable", "email", "VARCHAR(255) NOT NULL UNIQUE");
//     await ensureColumn("userstable", "password", "VARCHAR(255) NOT NULL");

//     // Create default Super Admin user
//     const [rows] = await db.query(
//       "SELECT id FROM userstable WHERE email = ?",
//       [process.env.DEFAULT_ADMIN_EMAIL || "admin@example.com"]
//     );

//     let defaultUserId;
//     if (rows.length === 0) {
//       const hashedPassword = await bcrypt.hash(
//         process.env.DEFAULT_ADMIN_PASSWORD || "admin123",
//         10
//       );

//       const [insertResult] = await db.query(
//         "INSERT INTO userstable (firstname, lastname, email, password) VALUES (?, ?, ?, ?)",
//         [
//           process.env.DEFAULT_ADMIN_FIRSTNAME || "Super",
//           process.env.DEFAULT_ADMIN_LASTNAME || "Admin",
//           process.env.DEFAULT_ADMIN_EMAIL || "admin@example.com",
//           hashedPassword,
//         ]
//       );

//       defaultUserId = insertResult.insertId;
//       console.log("✅ Default Super Admin user created. ID =", defaultUserId);
//     } else {
//       defaultUserId = rows[0].id;
//       console.log("ℹ️ Default Super Admin user already exists. ID =", defaultUserId);
//     }

//     return defaultUserId;
//   } catch (err) {
//     console.error("❌ Error creating users table:", err);
//     throw err;
//   }
// };

const createUsersTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS userstable (
      id INT NOT NULL AUTO_INCREMENT,
      firstname VARCHAR(255) NOT NULL,
      lastname VARCHAR(255) NOT NULL,
      email VARCHAR(255) NOT NULL,
      password VARCHAR(255) NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY unique_email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ Users table ready.");

    // ❌ REMOVE ensureColumn for id/email (IMPORTANT)
    await ensureColumn("userstable", "firstname", "VARCHAR(255) NOT NULL");
    await ensureColumn("userstable", "lastname", "VARCHAR(255) NOT NULL");
    await ensureColumn("userstable", "password", "VARCHAR(255) NOT NULL");
    await ensureColumn("userstable", "created_by", "INT NULL");
    await ensureColumn("userstable", "manager_id", "INT NULL");
    await ensureColumn("userstable", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("userstable", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    await ensureColumn("userstable", "twofa_enabled", "TINYINT(1) DEFAULT 0");
    await ensureColumn("userstable", "twofa_secret", "TEXT NULL");
    await ensureColumn("userstable", "twofa_confirmed_at", "DATETIME NULL");
    await ensureColumn("userstable", "email_otp", "VARCHAR(10) NULL");
    await ensureColumn("userstable", "email_otp_expires_at", "DATETIME NULL");
    await ensureColumn("userstable", "failed_login_attempts", "INT DEFAULT 0");
    await ensureColumn("userstable", "lockout_until", "DATETIME NULL");

    // ✅ SAFE default admin (race-proof)
    const email = (
      process.env.DEFAULT_ADMIN_EMAIL || "admin@example.com"
    ).toLowerCase();

    const hashedPassword = await bcrypt.hash(
      process.env.DEFAULT_ADMIN_PASSWORD || "admin123",
      10
    );

    await db.query(
      `
      INSERT INTO userstable (firstname, lastname, email, password)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE id=id
      `,
      [
        process.env.DEFAULT_ADMIN_FIRSTNAME || "Super",
        process.env.DEFAULT_ADMIN_LASTNAME || "Admin",
        email,
        hashedPassword,
      ]
    );

    const [rows] = await db.query(
      "SELECT id FROM userstable WHERE email = ?",
      [email]
    );

    console.log("✅ Default admin ID =", rows[0].id);

    return rows[0].id;
  } catch (err) {
    console.error("❌ Error creating users table:", err);
    throw err;
  }
};

// 4. MAIL_ATTACHMENTS TABLE
const createMailAttachmentsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS mail_attachments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT,
      sender_mail VARCHAR(255) NOT NULL,
      receiver_mail VARCHAR(255) NOT NULL,
      subject VARCHAR(255),
      mail_date TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      message_id VARCHAR(255) NOT NULL,
      UNIQUE KEY uniq_message_id (message_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ mail_attachments table created successfully.");

    await ensureColumn("mail_attachments", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("mail_attachments", "user_id", "INT");
    await ensureColumn("mail_attachments", "sender_mail", "VARCHAR(255) NOT NULL");
    await ensureColumn("mail_attachments", "receiver_mail", "VARCHAR(255) NOT NULL");
    await ensureColumn("mail_attachments", "subject", "VARCHAR(255)");
    await ensureColumn("mail_attachments", "mail_date", "TIMESTAMP NULL");
    await ensureColumn("mail_attachments", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("mail_attachments", "message_id", "VARCHAR(255) NOT NULL");
  } catch (error) {
    console.error("❌ Error creating mail_attachments table:", error);
    throw error;
  }
};

// 5. MAIL_CONFIGS TABLE
const createMailConfigsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS mail_configs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT,
      provider VARCHAR(50) NOT NULL,
      email VARCHAR(255) NOT NULL,
      imap_host VARCHAR(255),
      imap_port INT DEFAULT 993,
      username VARCHAR(255),
      encrypted_password TEXT,
      status ENUM('active','inactive') DEFAULT 'inactive',
      sync_status ENUM('pending','processing','completed','failed') DEFAULT 'pending',
      last_sync DATETIME DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      last_uid BIGINT DEFAULT 0  
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ mail_configs table created successfully.");

    await ensureColumn("mail_configs", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("mail_configs", "user_id", "INT");
    await ensureColumn("mail_configs", "provider", "VARCHAR(50) NOT NULL");
    await ensureColumn("mail_configs", "email", "VARCHAR(255) NOT NULL");
    await ensureColumn("mail_configs", "imap_host", "VARCHAR(255)");
    await ensureColumn("mail_configs", "imap_port", "INT DEFAULT 993");
    await ensureColumn("mail_configs", "username", "VARCHAR(255)");
    await ensureColumn("mail_configs", "encrypted_password", "TEXT");
    await ensureColumn("mail_configs", "status", "ENUM('active','inactive') DEFAULT 'inactive'");
    await ensureColumn("mail_configs", "sync_status", "ENUM('pending','processing','completed','failed') DEFAULT 'pending'");
    await ensureColumn("mail_configs", "last_sync", "DATETIME DEFAULT NULL");
    await ensureColumn("mail_configs", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("mail_configs", "last_uid", "BIGINT DEFAULT 0");
  } catch (err) {
    console.error("❌ Error creating mail_configs table:", err);
    throw err;
  }
};

// 5.1. MAIL_SYNC_LOGS TABLE
const createMailSyncLogsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS mail_sync_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      mail_config_id INT NOT NULL,
      user_id INT NOT NULL,
      message VARCHAR(500) NOT NULL,
      type VARCHAR(50) NOT NULL DEFAULT 'info',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (mail_config_id) REFERENCES mail_configs(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ mail_sync_logs table created successfully.");

    await ensureColumn("mail_sync_logs", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("mail_sync_logs", "mail_config_id", "INT NOT NULL");
    await ensureColumn("mail_sync_logs", "user_id", "INT NOT NULL");
    await ensureColumn("mail_sync_logs", "message", "VARCHAR(500) NOT NULL");
    await ensureColumn("mail_sync_logs", "type", "VARCHAR(50) NOT NULL DEFAULT 'info'");
    await ensureColumn("mail_sync_logs", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating mail_sync_logs table:", err);
    throw err;
  }
};

// 6. FOLDERS TABLE
const createFoldersTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS folders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      path VARCHAR(500) NOT NULL,
      user_id INT,
      parent_id INT NULL DEFAULT NULL,
      is_deleted TINYINT(1) DEFAULT 0,
      deleted_at DATETIME NULL,
      color VARCHAR(20) DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Folders table created successfully.");

    await ensureColumn("folders", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("folders", "name", "VARCHAR(255) NOT NULL");
    await ensureColumn("folders", "path", "VARCHAR(500) NOT NULL");
    await ensureColumn("folders", "user_id", "INT");
    await ensureColumn("folders", "parent_id", "INT NULL DEFAULT NULL");
    await ensureColumn("folders", "is_deleted", "TINYINT(1) DEFAULT 0");
    await ensureColumn("folders", "deleted_at", "DATETIME NULL");
    await ensureColumn("folders", "color", "VARCHAR(20) DEFAULT NULL");
    await ensureColumn("folders", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("folders", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating folders table:", err);
    throw err;
  }
};

// 7. DOCUMENTS TABLE
const createDocumentsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS documents (
      id INT AUTO_INCREMENT PRIMARY KEY,
      filename VARCHAR(255) NOT NULL,
      filepath VARCHAR(500)  NULL,
      mimetype VARCHAR(255) NOT NULL,
      size BIGINT NOT NULL,
      user_id INT,
      folder_id INT NULL,
      upload_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      is_deleted TINYINT(1) DEFAULT 0,
      deleted_at DATETIME NULL,
      is_pinned TINYINT(1) DEFAULT 0,
      summary TEXT DEFAULT NULL,
      isVersion TINYINT(1) NOT NULL DEFAULT 0,
      storage_folder_id VARCHAR(255) DEFAULT NULL,
      is_favourite TINYINT(1) DEFAULT 0,
      file_type VARCHAR(3000) DEFAULT NULL,
      version INT DEFAULT 1,
      metadata JSON DEFAULT NULL,
      mail_attachment_id INT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      file_status VARCHAR(20) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Documents table created successfully.");

    await ensureColumn("documents", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("documents", "filename", "VARCHAR(255) NOT NULL");
    await ensureColumn("documents", "filepath", "VARCHAR(500)  NULL");
    await ensureColumn("documents", "mimetype", "VARCHAR(255) NOT NULL");
    await ensureColumn("documents", "size", "BIGINT NOT NULL");
    await ensureColumn("documents", "user_id", "INT");
    await ensureColumn("documents", "folder_id", "INT NULL");
    await ensureColumn("documents", "upload_date", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("documents", "is_deleted", "TINYINT(1) DEFAULT 0");
    await ensureColumn("documents", "deleted_at", "DATETIME NULL");
    await ensureColumn("documents", "is_pinned", "TINYINT(1) DEFAULT 0");
    await ensureColumn("documents", "summary", "TEXT DEFAULT NULL");
    await ensureColumn("documents", "isVersion", "TINYINT(1) NOT NULL DEFAULT 0");
    await ensureColumn("documents", "storage_folder_id", "VARCHAR(255) DEFAULT NULL");
    await ensureColumn("documents", "is_favourite", "TINYINT(1) DEFAULT 0");
    await ensureColumn("documents", "file_type", "VARCHAR(3000) DEFAULT NULL");
    await ensureColumn("documents", "version", "INT DEFAULT 1");
    await ensureColumn("documents", "metadata", "JSON DEFAULT NULL");
    await ensureColumn("documents", "mail_attachment_id", "INT NULL");
    await ensureColumn("documents", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    await ensureColumn("documents", "status", "VARCHAR(20) DEFAULT NULL");
    await ensureColumn("documents", "alert_date", "DATETIME NULL");
    await ensureColumn("documents", "alert_lead_days", "INT DEFAULT 0");
    await ensureColumn("documents", "alert_interval_days", "INT DEFAULT 1");
    await ensureColumn("documents", "alert_notify_in_app", "TINYINT(1) DEFAULT 1");
    await ensureColumn("documents", "alert_notify_email", "TINYINT(1) DEFAULT 1");
    await ensureColumn("documents", "last_alert_sent_at", "DATETIME NULL");
    await ensureColumn("documents", "redaction_data", "LONGTEXT NULL");
    await ensureColumn("documents", "editing_key", "VARCHAR(128) NULL");
    // 🔒 Compliance: SHA-256 Digital Fingerprint (BSA 2023 s.63 / SOC 2 PI1 / ISO 27001 A.8.28)
    await ensureColumn("documents", "file_hash", "VARCHAR(64) NULL");
  } catch (err) {
    console.error("❌ Error creating documents table:", err);
    throw err;
  }
};

// 8. VERSIONS TABLE
const createVersionsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS versions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_id INT,
      version_number INT NOT NULL,
      filepath VARCHAR(500) NOT NULL,
      comment TEXT,
      uploaded_by INT,
      upload_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      filename VARCHAR(255) NOT NULL,
      size BIGINT NOT NULL DEFAULT 0,
      summary TEXT DEFAULT NULL,
      file_type VARCHAR(100) DEFAULT NULL,
      metadata JSON DEFAULT NULL,
      is_deleted TINYINT(1) DEFAULT 0,
      deleted_at TIMESTAMP NULL,
      storage_folder_id VARCHAR(255) DEFAULT NULL,
      is_favourite TINYINT(1) DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Versions table created successfully.");

    await ensureColumn("versions", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("versions", "document_id", "INT");
    await ensureColumn("versions", "version_number", "INT NOT NULL");
    await ensureColumn("versions", "filepath", "VARCHAR(500) NOT NULL");
    await ensureColumn("versions", "comment", "TEXT");
    await ensureColumn("versions", "uploaded_by", "INT");
    await ensureColumn("versions", "upload_date", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("versions", "filename", "VARCHAR(255) NOT NULL");
    await ensureColumn("versions", "size", "BIGINT NOT NULL DEFAULT 0");
    await ensureColumn("versions", "summary", "TEXT DEFAULT NULL");
    await ensureColumn("versions", "file_type", "VARCHAR(100) DEFAULT NULL");
    await ensureColumn("versions", "metadata", "JSON DEFAULT NULL");
    await ensureColumn("versions", "is_deleted", "TINYINT(1) DEFAULT 0");
    await ensureColumn("versions", "deleted_at", "TIMESTAMP NULL");
    await ensureColumn("versions", "storage_folder_id", "VARCHAR(255) DEFAULT NULL");
    await ensureColumn("versions", "is_favourite", "TINYINT(1) DEFAULT 0");
    // 🔒 Compliance: SHA-256 Digital Fingerprint (BSA 2023 s.63 / SOC 2 PI1 / ISO 27001 A.8.28)
    await ensureColumn("versions", "file_hash", "VARCHAR(64) NULL");
  } catch (err) {
    console.error("❌ Error creating versions table:", err);
    throw err;
  }
};

// 9. USER_ROLES TABLE

const createUserRolesTable = async () => {
  const query = `
  CREATE TABLE IF NOT EXISTS user_roles (
    id INT NOT NULL AUTO_INCREMENT,
    user_id INT NOT NULL,
    role_id INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY unique_user_role (user_id, role_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ User roles table ready.");

    // Check and only alter if column is nullable
    try {
      const [colCheck] = await db.query(`
        SELECT IS_NULLABLE FROM information_schema.COLUMNS 
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_roles' AND COLUMN_NAME = 'user_id'
      `);
      if (colCheck.length > 0 && colCheck[0].IS_NULLABLE === 'YES') {
        await db.query(`
          ALTER TABLE user_roles 
          MODIFY user_id INT NOT NULL,
          MODIFY role_id INT NOT NULL
        `);
        console.log("✅ user_roles columns enforced NOT NULL");
      }
    } catch (e) { }

    // ❌ ensureColumn optional (keep only if column missing)
    await ensureColumn("user_roles", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");

  } catch (error) {
    console.error("❌ Error creating user_roles table:", error);
    throw error;
  }
};

// 10. PERMISSION_ROLES TABLE

const createPermissionRolesTable = async () => {
  const query = `
  CREATE TABLE IF NOT EXISTS permission_roles (
    id INT NOT NULL AUTO_INCREMENT,
    role_id INT,
    permission_id INT,
    allow TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY unique_role_permission (role_id, permission_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ Permission roles table ready.");

    // ❌ REMOVE id ensureColumn
    await ensureColumn("permission_roles", "role_id", "INT");
    await ensureColumn("permission_roles", "permission_id", "INT");
    await ensureColumn(
      "permission_roles",
      "allow",
      "TINYINT(1) NOT NULL DEFAULT 0"
    );
  } catch (error) {
    console.error("❌ Error creating permission_roles table:", error);
    throw error;
  }
};

// 11. SHARED_DOCUMENTS TABLE
const createSharedDocumentsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS shared_documents (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_id INT,
      version_id INT,
      shared_by INT,
      shared_to INT,
      role ENUM('Owner','Editor','Viewer') NOT NULL DEFAULT 'Viewer',
      expiry_date DATETIME NULL,
      shared_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Shared Documents table created successfully.");

    await ensureColumn("shared_documents", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("shared_documents", "document_id", "INT");
    await ensureColumn("shared_documents", "version_id", "INT");
    await ensureColumn("shared_documents", "shared_by", "INT");
    await ensureColumn("shared_documents", "shared_to", "INT");
    await ensureColumn("shared_documents", "role", "ENUM('Owner','Editor','Viewer') NOT NULL DEFAULT 'Viewer'");
    await ensureColumn("shared_documents", "expiry_date", "DATETIME NULL");
    await ensureColumn("shared_documents", "shared_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("shared_documents", "redaction_data", "LONGTEXT NULL");
    await ensureColumn("shared_documents", "group_id", "INT NULL DEFAULT NULL");
  } catch (err) {
    console.error("❌ Error creating shared_documents table:", err);
    throw err;
  }
};

// 12. SHARED_FOLDERS TABLE
const createSharedFoldersTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS shared_folders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      folder_id INT,
      shared_by INT,
      shared_to INT,
      role ENUM('Owner','Viewer','Editor') NOT NULL DEFAULT 'Viewer',
      shared_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Shared Folders table created successfully.");

    await ensureColumn("shared_folders", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("shared_folders", "folder_id", "INT");
    await ensureColumn("shared_folders", "shared_by", "INT");
    await ensureColumn("shared_folders", "shared_to", "INT");
    await ensureColumn("shared_folders", "role", "ENUM('Owner','Viewer','Editor') NOT NULL DEFAULT 'Viewer'");
    await ensureColumn("shared_folders", "shared_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("shared_folders", "group_id", "INT NULL DEFAULT NULL");
  } catch (err) {
    console.error("❌ Error creating shared_folders table:", err);
    throw err;
  }
};

// 12a. EXTERNAL_SHARES TABLE
const createExternalSharesTable = async () => {
  const query = `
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
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ External Shares table created successfully.");

    await ensureColumn("external_shares", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("external_shares", "document_id", "INT NULL");
    await ensureColumn("external_shares", "folder_id", "INT NULL");
    await ensureColumn("external_shares", "shared_by", "INT NOT NULL");
    await ensureColumn("external_shares", "recipient_email", "VARCHAR(255) NOT NULL");
    await ensureColumn("external_shares", "role", "ENUM('Owner','Editor','Viewer') NOT NULL DEFAULT 'Viewer'");
    await ensureColumn("external_shares", "token_id", "VARCHAR(64) NOT NULL");
    await ensureColumn("external_shares", "token", "TEXT NULL");
    try {
      await ensureColumn("external_shares", "redaction_data", "LONGTEXT NULL");
    } catch (e) {
      console.warn("⚠️ Could not ensureColumn redaction_data in external_shares (non-fatal):", e.message);
    }
    await ensureColumn("external_shares", "expiry_date", "DATETIME NULL");
    await ensureColumn("external_shares", "access_code", "VARCHAR(50) NULL");
    await ensureColumn("external_shares", "password_hash", "VARCHAR(255) NULL");
    await ensureColumn("external_shares", "is_revoked", "TINYINT(1) NOT NULL DEFAULT 0");
    await ensureColumn("external_shares", "revoked_at", "DATETIME NULL");
    await ensureColumn("external_shares", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("external_shares", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating external_shares table:", err);
    throw err;
  }
};

// 12b. DOCUMENT GRANTED ACCESS TABLE
const createDocumentGrantedAccessTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS document_granted_access (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_id INT NOT NULL,
      granted_by INT NOT NULL,
      user_id INT NULL,
      group_id INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_doc (document_id),
      INDEX idx_user (user_id),
      INDEX idx_group (group_id),
      UNIQUE KEY unique_doc_user (document_id, user_id),
      UNIQUE KEY unique_doc_group (document_id, group_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ document_granted_access table created successfully.");

    await ensureColumn("document_granted_access", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("document_granted_access", "document_id", "INT NOT NULL");
    await ensureColumn("document_granted_access", "granted_by", "INT NOT NULL");
    await ensureColumn("document_granted_access", "user_id", "INT NULL");
    await ensureColumn("document_granted_access", "group_id", "INT NULL");
    await ensureColumn("document_granted_access", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating document_granted_access table:", err);
    throw err;
  }
};

// 13. GROUPS TABLES
const createGroupsTables = async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS user_groups (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        created_by INT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS group_members (
        id INT AUTO_INCREMENT PRIMARY KEY,
        group_id INT,
        user_id INT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    console.log("✅ Groups tables created successfully.");

    await ensureColumn("user_groups", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("user_groups", "name", "VARCHAR(255) NOT NULL");
    await ensureColumn("user_groups", "created_by", "INT");
    await ensureColumn("user_groups", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");

    await ensureColumn("group_members", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("group_members", "group_id", "INT");
    await ensureColumn("group_members", "user_id", "INT");
  } catch (err) {
    console.error("❌ Error creating groups tables:", err);
    throw err;
  }
};

// 14. WORKFLOWS TABLE
const createWorkflowsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS workflows (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      trigger_event VARCHAR(50) NOT NULL,
      trigger_condition TEXT,
      created_by INT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      is_active BOOLEAN DEFAULT TRUE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Workflows table created successfully.");

    await ensureColumn("workflows", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("workflows", "name", "VARCHAR(255) NOT NULL");
    await ensureColumn("workflows", "trigger_event", "VARCHAR(50) NOT NULL");
    await ensureColumn("workflows", "trigger_condition", "TEXT");
    await ensureColumn("workflows", "created_by", "INT");
    await ensureColumn("workflows", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("workflows", "is_active", "BOOLEAN DEFAULT TRUE");
  } catch (err) {
    console.error("❌ Error creating workflows table:", err);
    throw err;
  }
};

// 15. WORKFLOWS_ACTIONS TABLE
const createWorkflowsActionsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS workflows_actions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      workflow_id INT,
      action_type VARCHAR(50) NOT NULL,
      action_config TEXT,
      action_order INT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Workflows Actions table created successfully.");

    await ensureColumn("workflows_actions", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("workflows_actions", "workflow_id", "INT");
    await ensureColumn("workflows_actions", "action_type", "VARCHAR(50) NOT NULL");
    await ensureColumn("workflows_actions", "action_config", "TEXT");
    await ensureColumn("workflows_actions", "action_order", "INT");
  } catch (err) {
    console.error("❌ Error creating workflows_actions table:", err);
    throw err;
  }
};

// 16. EXCEL_CELL_EDITS TABLE
const createExcelCellEditsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS excel_cell_edits (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_id INT,
      sheet_index INT NOT NULL,
      row_index INT NOT NULL,
      col_index INT NOT NULL,
      value TEXT NULL,
      user_id INT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Excel Cell Edits table created successfully.");

    await ensureColumn("excel_cell_edits", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("excel_cell_edits", "document_id", "INT");
    await ensureColumn("excel_cell_edits", "sheet_index", "INT NOT NULL");
    await ensureColumn("excel_cell_edits", "row_index", "INT NOT NULL");
    await ensureColumn("excel_cell_edits", "col_index", "INT NOT NULL");
    await ensureColumn("excel_cell_edits", "value", "TEXT NULL");
    await ensureColumn("excel_cell_edits", "user_id", "INT");
    await ensureColumn("excel_cell_edits", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating excel_cell_edits table:", err);
    throw err;
  }
};

// 17. COPYRIGHT TABLE
const createCopyrightTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS copyright_text (
      id INT PRIMARY KEY DEFAULT 1,
      text TEXT NOT NULL,
      is_active TINYINT(1) DEFAULT 1,
      updated_by INT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ Copyright table created successfully.");

    await ensureColumn("copyright_text", "id", "INT PRIMARY KEY DEFAULT 1");
    await ensureColumn("copyright_text", "text", "TEXT NOT NULL");
    await ensureColumn("copyright_text", "is_active", "TINYINT(1) DEFAULT 1");
    await ensureColumn("copyright_text", "updated_by", "INT");
    await ensureColumn("copyright_text", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");

    // Seed default copyright text if empty
    const [rows] = await db.query("SELECT COUNT(*) as count FROM copyright_text");
    if (rows[0].count === 0) {
      await db.query(
        "INSERT INTO copyright_text (id, text, is_active) VALUES (1, ?, 1)",
        ["© 2026 SnohBricks Technologies Pvt. Ltd. All rights reserved."]
      );
      console.log("✅ Default copyright text seeded.");
    }
  } catch (err) {
    console.error("❌ Error creating copyright_text table:", err);
    throw err;
  }
};

// 17b. RECYCLE BIN SETTINGS TABLE
const createRecycleBinSettingsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS recycle_bin_settings (
      id INT PRIMARY KEY DEFAULT 1,
      retention_days INT NOT NULL DEFAULT 15,
      updated_by INT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ recycle_bin_settings table created successfully.");

    await ensureColumn("recycle_bin_settings", "id", "INT PRIMARY KEY DEFAULT 1");
    await ensureColumn("recycle_bin_settings", "retention_days", "INT NOT NULL DEFAULT 15");
    await ensureColumn("recycle_bin_settings", "updated_by", "INT");
    await ensureColumn("recycle_bin_settings", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");

    // Seed default recycle bin settings if empty
    const [rows] = await db.query("SELECT COUNT(*) as count FROM recycle_bin_settings");
    if (rows[0].count === 0) {
      await db.query(
        "INSERT INTO recycle_bin_settings (id, retention_days) VALUES (1, 15)"
      );
      console.log("✅ Default recycle bin settings seeded (15 days).");
    }
  } catch (err) {
    console.error("❌ Error creating recycle_bin_settings table:", err);
    throw err;
  }
};

// 18. ANNOUNCEMENTS TABLE
const createAnnouncementsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS announcements (
      id INT AUTO_INCREMENT PRIMARY KEY,
      message TEXT NOT NULL,
      created_by INT,
      type VARCHAR(50) NULL,
      group_id INT NULL,
      group_name VARCHAR(100) NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ announcements table created successfully.");

    await ensureColumn("announcements", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("announcements", "message", "TEXT NOT NULL");
    await ensureColumn("announcements", "created_by", "INT");
    await ensureColumn("announcements", "created_at", "DATETIME DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("announcements", "type", "VARCHAR(50) NULL");
    await ensureColumn("announcements", "group_id", "INT NULL");
    await ensureColumn("announcements", "group_name", "VARCHAR(100) NULL");
  } catch (error) {
    console.error("❌ Error creating announcements table:", error);
    throw error;
  }
};

// 19. ANNOUNCEMENTS_GROUPS TABLE
const createAnnouncementsGroups = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS announcement_groups (
      id INT AUTO_INCREMENT PRIMARY KEY,
      announcement_id INT,
      group_id INT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ announcement_groups table created successfully.");

    await ensureColumn("announcement_groups", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("announcement_groups", "announcement_id", "INT");
    await ensureColumn("announcement_groups", "group_id", "INT NULL");
    await ensureColumn("announcement_groups", "created_at", "DATETIME DEFAULT CURRENT_TIMESTAMP");
  } catch (error) {
    console.error("❌ Error creating announcements_groups table:", error);
    throw error;
  }
};

// 20. ANNOUNCEMENTS_RECIPIENTS TABLE
const createAnnouncementsRecipientsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS announcements_recipients (
      id INT AUTO_INCREMENT PRIMARY KEY,
      announcement_id INT,
      user_id INT,
      is_read TINYINT DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ announcements_recipients table created successfully.");

    await ensureColumn("announcements_recipients", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("announcements_recipients", "announcement_id", "INT");
    await ensureColumn("announcements_recipients", "user_id", "INT");
    await ensureColumn("announcements_recipients", "is_read", "TINYINT DEFAULT 0");
  } catch (error) {
    console.error("❌ Error creating announcements_recipients table:", error);
    throw error;
  }
};

// 21. SHARED_DOCUMENT_OPEN_LOGS TABLE
const createSharedDocumentOpenLogsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS shared_document_open_logs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      shared_document_id BIGINT,
      document_id BIGINT,
      opened_by INT,
      opened_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ shared_document_open_logs table created successfully.");

    await ensureColumn("shared_document_open_logs", "id", "BIGINT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("shared_document_open_logs", "shared_document_id", "BIGINT");
    await ensureColumn("shared_document_open_logs", "document_id", "BIGINT");
    await ensureColumn("shared_document_open_logs", "opened_by", "INT");
    await ensureColumn("shared_document_open_logs", "opened_at", "DATETIME DEFAULT CURRENT_TIMESTAMP");
  } catch (error) {
    console.error("❌ Error creating shared_document_open_logs table:", error);
    throw error;
  }
};

// 21b. SHARED_FOLDER_OPEN_LOGS TABLE
const createSharedFolderOpenLogsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS shared_folder_open_logs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      shared_folder_id INT,
      folder_id INT,
      opened_by INT,
      opened_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ shared_folder_open_logs table created successfully.");

    await ensureColumn("shared_folder_open_logs", "id", "BIGINT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("shared_folder_open_logs", "shared_folder_id", "INT");
    await ensureColumn("shared_folder_open_logs", "folder_id", "INT");
    await ensureColumn("shared_folder_open_logs", "opened_by", "INT");
    await ensureColumn("shared_folder_open_logs", "opened_at", "DATETIME DEFAULT CURRENT_TIMESTAMP");
  } catch (error) {
    console.error("❌ Error creating shared_folder_open_logs table:", error);
    throw error;
  }
};

// 22. DOCUMENT_SUMMARY TABLE
const createDocumentSummary = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS document_summary (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_id INT,
      summary TEXT,
      metadata JSON,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ document_summary table created successfully.");

    await ensureColumn("document_summary", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("document_summary", "document_id", "INT");
    await ensureColumn("document_summary", "summary", "TEXT");
    await ensureColumn("document_summary", "metadata", "JSON");
    await ensureColumn("document_summary", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("document_summary", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
  } catch (error) {
    console.error("❌ Error creating document_summary table:", error);
    throw error;
  }
};

// 23. NOTIFICATIONS TABLE
const createNotificationsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS notifications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT,
      event_type VARCHAR(50) NOT NULL,
      reference_id INT NOT NULL,
      reference_table VARCHAR(50) NOT NULL,
      title VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      is_read TINYINT(1) DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ Notifications table created successfully.");

    await ensureColumn("notifications", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("notifications", "user_id", "INT");
    await ensureColumn("notifications", "event_type", "VARCHAR(50) NOT NULL");
    await ensureColumn("notifications", "reference_id", "INT NOT NULL");
    await ensureColumn("notifications", "reference_table", "VARCHAR(50) NOT NULL");
    await ensureColumn("notifications", "title", "VARCHAR(255) NOT NULL");
    await ensureColumn("notifications", "message", "TEXT NOT NULL");
    await ensureColumn("notifications", "is_read", "TINYINT(1) DEFAULT 0");
    await ensureColumn("notifications", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating notifications table:", err);
    throw err;
  }
};

// 24. USER AGREEMENTS TABLE
const createUserAgreementsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS user_agreements (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,

      is_submitted TINYINT(1) DEFAULT 0,
      submitted_at DATETIME NULL,

      ip_address VARCHAR(255) NULL,
      user_agent VARCHAR(255) NULL,

      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
 
  try {
    await db.query(query);
    console.log("✅ user_agreements table created successfully.");

    await ensureColumn("user_agreements", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("user_agreements", "user_id", "INT NOT NULL");
    await ensureColumn("user_agreements", "is_submitted", "TINYINT(1) DEFAULT 0");
    await ensureColumn("user_agreements", "submitted_at", "DATETIME NULL");
    await ensureColumn("user_agreements", "ip_address", "VARCHAR(255) NULL");
    await ensureColumn("user_agreements", "user_agent", "VARCHAR(255) NULL");
    await ensureColumn("user_agreements", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("user_agreements", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating user_agreements table:", err);
    throw err;
  }
};

// 25. BLACKLIST TOKEN.

const createBlacklistedTokensTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS blacklisted_tokens (
      id INT AUTO_INCREMENT PRIMARY KEY,
      token TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ blacklisted_tokens table created successfully.");

    await ensureColumn("blacklisted_tokens", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("blacklisted_tokens", "token", "TEXT NOT NULL");
    await ensureColumn("blacklisted_tokens", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");

  } catch (err) {
    console.error("❌ Error creating blacklisted_tokens table:", err);
    throw err;
  }
};

// 26. TEMPLATES TABLE
const createTemplatesTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS templates (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      filename VARCHAR(255) NOT NULL,
      filepath VARCHAR(500) NOT NULL,
      mimetype VARCHAR(100) DEFAULT 'application/octet-stream',
      size BIGINT DEFAULT 0,
      user_id INT NOT NULL,
      storage_folder_id VARCHAR(100) NOT NULL,
      file_type VARCHAR(50) DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      is_deleted TINYINT(1) DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ Templates table created successfully.");

    await ensureColumn("templates", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("templates", "name", "VARCHAR(255) NOT NULL");
    await ensureColumn("templates", "filename", "VARCHAR(255) NOT NULL");
    await ensureColumn("templates", "filepath", "VARCHAR(500) NOT NULL");
    await ensureColumn("templates", "mimetype", "VARCHAR(100) DEFAULT 'application/octet-stream'");
    await ensureColumn("templates", "size", "BIGINT DEFAULT 0");
    await ensureColumn("templates", "user_id", "INT NOT NULL");
    await ensureColumn("templates", "storage_folder_id", "VARCHAR(100) NOT NULL");
    await ensureColumn("templates", "file_type", "VARCHAR(50) DEFAULT NULL");
    await ensureColumn("templates", "folder_id", "INT NULL");
    await ensureColumn("templates", "is_system", "TINYINT(1) DEFAULT 0");
    await ensureColumn("templates", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("templates", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    await ensureColumn("templates", "is_deleted", "TINYINT(1) DEFAULT 0");
  } catch (err) {
    console.error("❌ Error creating templates table:", err);
    throw err;
  }
};

// 27. TEMPLATE FOLDERS TABLE
const createTemplateFoldersTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS template_folders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      parent_id INT NULL,
      user_id INT NULL,
      storage_folder_id VARCHAR(100) NOT NULL,
      is_system TINYINT(1) DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      is_deleted TINYINT(1) DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  try {
    await db.query(query);
    console.log("✅ template_folders table created successfully.");

    await ensureColumn("template_folders", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("template_folders", "name", "VARCHAR(255) NOT NULL");
    await ensureColumn("template_folders", "parent_id", "INT NULL");
    await ensureColumn("template_folders", "user_id", "INT NULL");
    await ensureColumn("template_folders", "storage_folder_id", "VARCHAR(100) NOT NULL");
    await ensureColumn("template_folders", "is_system", "TINYINT(1) DEFAULT 0");
    await ensureColumn("template_folders", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("template_folders", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    await ensureColumn("template_folders", "is_deleted", "TINYINT(1) DEFAULT 0");
  } catch (err) {
    console.error("❌ Error creating template_folders table:", err);
    throw err;
  }
};


// ==================== HELPER FUNCTIONS ====================

// SEED DEFAULT PERMISSIONS
const seedDefaultPermissions = async () => {
  try {
    const insertQuery = `
      INSERT IGNORE INTO permissions (code, description) VALUES
      ('canViewGeneralPage', 'Can view general page'),
      ('canViewUserMangPage', 'Can view User Management page'),
      ('canEditUser', 'Can edit users'),
      ('canDeleteUser', 'Can delete users'),
      ('canManageRole', 'Can manage roles'),
      ('canAddRole', 'Can add roles'),
      ('canAddUser', 'Can add users'),
      ('canViewRoleMangPage', 'Can view Role Management page'),
      ('canEditRole', 'Can Edit Role '),
      ('canDeleteRole', 'Can Delete Role '),
      ('canViewCopyrightPage', 'Can view Copyright settings page'),
      ('canViewSystemLogs', 'Can view System Audit logs'),
      ('canManageApprovalPolicies', 'Can manage approval workflows and policies'),
      ('canManageTemplates', 'Can create, upload, and delete templates and template folders'),
      ('canManageDocumentTypes', 'Can configure document types and field masking');
    `;
    await db.query(insertQuery);
    console.log("✅ Default permissions checked and seeded.");
  } catch (error) {
    console.error("❌ Error seeding default permissions:", error);
  }
};

// ENSURE SUPER ADMIN ROLE AND MAPPING
const ensureSuperAdminRoleAndMapping = async (userId) => {
  try {
    const [roleRows] = await db.query(
      "SELECT id FROM roles WHERE name = ?",
      ["Super Admin"]
    );

    let superAdminRoleId;

    if (roleRows.length > 0) {
      superAdminRoleId = roleRows[0].id;
    } else {
      const [insRole] = await db.query(
        "INSERT INTO roles (name) VALUES (?)",
        ["Super Admin"]
      );
      superAdminRoleId = insRole.insertId;
      console.log("✅ Super Admin role created.");
    }

    // ✅ SAFE INSERT (no delete, no duplicate error)
    await db.query(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE user_id = user_id`,
      [userId, superAdminRoleId]
    );

    // Grant all system permissions to Super Admin role in permission_roles
    try {
      const [allPerms] = await db.query("SELECT id FROM permissions");
      for (const p of allPerms) {
        await db.query(
          `INSERT INTO permission_roles (role_id, permission_id, allow)
           VALUES (?, ?, 1)
           ON DUPLICATE KEY UPDATE allow = 1`,
          [superAdminRoleId, p.id]
        );
      }
    } catch (permErr) {
      console.warn("⚠️ Warning granting permissions to Super Admin:", permErr.message);
    }

    console.log("✅ Super Admin mapping ensured for user id:", userId);
  } catch (error) {
    console.error("❌ Error in ensureSuperAdminRoleAndMapping:", error);
    throw error;
  }
};

// ADD FOREIGN KEYS AFTER ALL TABLES ARE CREATED
const addForeignKeys = async () => {
  try {
    console.log("🔗 Checking and adding foreign keys...");

    // Fetch existing foreign keys to avoid redundant ALTER TABLE metadata locks on every boot
    let existingFKSet = new Set();
    try {
      const [existingFKRows] = await db.query(`
        SELECT CONSTRAINT_NAME, TABLE_NAME 
        FROM information_schema.TABLE_CONSTRAINTS 
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_TYPE = 'FOREIGN KEY'
      `);
      existingFKSet = new Set(
        existingFKRows.map((r) => `${r.TABLE_NAME.toLowerCase()}.${r.CONSTRAINT_NAME.toLowerCase()}`)
      );
    } catch (fkErr) {
      console.warn("⚠️ Could not query existing foreign keys:", fkErr.message);
    }

    const checkAndAddFK = async (table, constraintName, alterSql) => {
      const key = `${table.toLowerCase()}.${constraintName.toLowerCase()}`;
      if (!existingFKSet.has(key)) {
        try {
          await db.query(alterSql);
          existingFKSet.add(key);
        } catch (e) {
          // Ignore if already exists or cannot be added
        }
      }
    };

    // Disable foreign key checks temporarily
    await db.query("SET FOREIGN_KEY_CHECKS = 0");

    // 1. Add foreign keys for userstable references
    const tablesWithUserFK = [
      { table: 'mail_attachments', column: 'user_id', refTable: 'userstable' },
      { table: 'mail_configs', column: 'user_id', refTable: 'userstable' },
      { table: 'folders', column: 'user_id', refTable: 'userstable' },
      { table: 'documents', column: 'user_id', refTable: 'userstable' },
      { table: 'user_agreements', column: 'user_id', refTable: 'userstable' },
      { table: 'versions', column: 'uploaded_by', refTable: 'userstable' },
      { table: 'user_roles', column: 'user_id', refTable: 'userstable' },
      { table: 'shared_documents', column: 'shared_by', refTable: 'userstable' },
      { table: 'shared_documents', column: 'shared_to', refTable: 'userstable' },
      { table: 'shared_folders', column: 'shared_by', refTable: 'userstable' },
      { table: 'shared_folders', column: 'shared_to', refTable: 'userstable' },
      { table: 'user_groups', column: 'created_by', refTable: 'userstable' },
      { table: 'group_members', column: 'user_id', refTable: 'userstable' },
      { table: 'workflows', column: 'created_by', refTable: 'userstable' },
      { table: 'excel_cell_edits', column: 'user_id', refTable: 'userstable' },
      { table: 'copyright_text', column: 'updated_by', refTable: 'userstable' },
      { table: 'announcements', column: 'created_by', refTable: 'userstable' },
      { table: 'announcements_recipients', column: 'user_id', refTable: 'userstable' },
      { table: 'shared_document_open_logs', column: 'opened_by', refTable: 'userstable' },
      { table: 'notifications', column: 'user_id', refTable: 'userstable' },
      { table: 'activity_logs', column: 'user_id', refTable: 'userstable' },
      { table: 'userstable', column: 'manager_id', refTable: 'userstable' },
      { table: 'approval_policies', column: 'created_by', refTable: 'userstable' },
      { table: 'approval_requests', column: 'requested_by', refTable: 'userstable' },
      { table: 'approval_requests', column: 'approver_id', refTable: 'userstable' },
      { table: 'approval_request_actions', column: 'approver_id', refTable: 'userstable' },
      { table: 'document_comments', column: 'user_id', refTable: 'userstable' }
    ];

    for (const { table, column, refTable } of tablesWithUserFK) {
      const constraintName = `fk_${table}_${column}`;
      await checkAndAddFK(
        table,
        constraintName,
        `ALTER TABLE ${table} ADD CONSTRAINT ${constraintName} FOREIGN KEY (${column}) REFERENCES ${refTable}(id) ON DELETE CASCADE`
      );
    }

    // 2. Add foreign keys for role/permission references
    await checkAndAddFK(
      'user_roles',
      'fk_user_roles_role',
      `ALTER TABLE user_roles ADD CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE`
    );

    await checkAndAddFK(
      'permission_roles',
      'fk_permission_roles_role',
      `ALTER TABLE permission_roles ADD CONSTRAINT fk_permission_roles_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE`
    );
    await checkAndAddFK(
      'permission_roles',
      'fk_permission_roles_permission',
      `ALTER TABLE permission_roles ADD CONSTRAINT fk_permission_roles_permission FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE`
    );

    // 3. Add foreign keys for document references
    await checkAndAddFK(
      'documents',
      'fk_documents_folder',
      `ALTER TABLE documents ADD CONSTRAINT fk_documents_folder FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE SET NULL`
    );
    await checkAndAddFK(
      'documents',
      'fk_documents_mail_attachment',
      `ALTER TABLE documents ADD CONSTRAINT fk_documents_mail_attachment FOREIGN KEY (mail_attachment_id) REFERENCES mail_attachments(id) ON DELETE SET NULL`
    );
    await checkAndAddFK(
      'versions',
      'fk_versions_document',
      `ALTER TABLE versions ADD CONSTRAINT fk_versions_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE`
    );

    // 4. Add self-referencing foreign key for folders
    await checkAndAddFK(
      'folders',
      'fk_folders_parent',
      `ALTER TABLE folders ADD CONSTRAINT fk_folders_parent FOREIGN KEY (parent_id) REFERENCES folders(id) ON DELETE CASCADE`
    );

    // 5. Add foreign keys for shared documents
    await checkAndAddFK(
      'shared_documents',
      'fk_shared_documents_document',
      `ALTER TABLE shared_documents ADD CONSTRAINT fk_shared_documents_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE`
    );
    await checkAndAddFK(
      'shared_documents',
      'fk_shared_documents_version',
      `ALTER TABLE shared_documents ADD CONSTRAINT fk_shared_documents_version FOREIGN KEY (version_id) REFERENCES versions(id) ON DELETE CASCADE`
    );

    // 6. Add foreign keys for shared folders
    await checkAndAddFK(
      'shared_folders',
      'fk_shared_folders_folder',
      `ALTER TABLE shared_folders ADD CONSTRAINT fk_shared_folders_folder FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE`
    );

    // 7. Add foreign keys for groups
    await checkAndAddFK(
      'group_members',
      'fk_group_members_group',
      `ALTER TABLE group_members ADD CONSTRAINT fk_group_members_group FOREIGN KEY (group_id) REFERENCES user_groups(id) ON DELETE CASCADE`
    );

    // 8. Add foreign keys for workflows
    await checkAndAddFK(
      'workflows_actions',
      'fk_workflows_actions_workflow',
      `ALTER TABLE workflows_actions ADD CONSTRAINT fk_workflows_actions_workflow FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE`
    );

    // 9. Add foreign keys for excel edits
    await checkAndAddFK(
      'excel_cell_edits',
      'fk_excel_cell_edits_document',
      `ALTER TABLE excel_cell_edits ADD CONSTRAINT fk_excel_cell_edits_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE`
    );

    // 10. Add foreign keys for announcements
    await checkAndAddFK(
      'announcement_groups',
      'fk_announcement_groups_announcement',
      `ALTER TABLE announcement_groups ADD CONSTRAINT fk_announcement_groups_announcement FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE`
    );
    await checkAndAddFK(
      'announcements_recipients',
      'fk_announcements_recipients_announcement',
      `ALTER TABLE announcements_recipients ADD CONSTRAINT fk_announcements_recipients_announcement FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE`
    );

    // 11. Add foreign keys for document_summary
    await checkAndAddFK(
      'document_summary',
      'fk_document_summary_document',
      `ALTER TABLE document_summary ADD CONSTRAINT fk_document_summary_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE`
    );

    // 12. Add foreign keys for shared_document_open_logs
    await checkAndAddFK(
      'shared_document_open_logs',
      'fk_shared_doc_logs_shared_doc',
      `ALTER TABLE shared_document_open_logs ADD CONSTRAINT fk_shared_doc_logs_shared_doc FOREIGN KEY (shared_document_id) REFERENCES shared_documents(id) ON DELETE CASCADE`
    );
    await checkAndAddFK(
      'shared_document_open_logs',
      'fk_shared_doc_logs_document',
      `ALTER TABLE shared_document_open_logs ADD CONSTRAINT fk_shared_doc_logs_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE`
    );

    // 13. Add foreign keys for user_active_sessions & user_session_logs
    await checkAndAddFK(
      'user_active_sessions',
      'fk_user_sessions_user',
      `ALTER TABLE user_active_sessions ADD CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES userstable(id) ON DELETE CASCADE`
    );
    await checkAndAddFK(
      'user_session_logs',
      'fk_session_logs_user',
      `ALTER TABLE user_session_logs ADD CONSTRAINT fk_session_logs_user FOREIGN KEY (user_id) REFERENCES userstable(id) ON DELETE CASCADE`
    );

    // 14. Add foreign keys for document_type_fields
    await checkAndAddFK(
      'document_type_fields',
      'fk_doctype_fields_doctype',
      `ALTER TABLE document_type_fields ADD CONSTRAINT fk_doctype_fields_doctype FOREIGN KEY (document_type_id) REFERENCES document_types(id) ON DELETE CASCADE`
    );

    // Re-enable foreign key checks
    await db.query("SET FOREIGN_KEY_CHECKS = 1");
    console.log("✅ All foreign keys checked/added successfully!");
  } catch (error) {
    console.error("❌ Error adding foreign keys:", error);
    await db.query("SET FOREIGN_KEY_CHECKS = 1").catch(() => { });
  }
};

// 28. APPROVAL SCOPE TYPES
const createApprovalScopeTypesTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS approval_scope_types (
      id INT AUTO_INCREMENT PRIMARY KEY,
      code VARCHAR(50) NOT NULL UNIQUE,
      priority INT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ approval_scope_types table created successfully.");

    await ensureColumn("approval_scope_types", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("approval_scope_types", "code", "VARCHAR(50) NOT NULL UNIQUE");
    await ensureColumn("approval_scope_types", "priority", "INT NOT NULL");

    // Seed default scope types
    await db.query(`
      INSERT IGNORE INTO approval_scope_types (code, priority) VALUES
      ('RESOURCE', 50),
      ('TEAM', 40),
      ('ROLE', 30),
      ('USER', 20),
      ('GLOBAL', 10)
    `);
    console.log("✅ Default approval scope types checked and seeded.");
  } catch (err) {
    console.error("❌ Error creating approval_scope_types table:", err);
    throw err;
  }
};

// 29. APPROVAL POLICIES
const createApprovalPoliciesTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS approval_policies (
      id INT AUTO_INCREMENT PRIMARY KEY,
      policy_name VARCHAR(255) NOT NULL,
      scope_type_id INT NOT NULL,
      scope_ref_id INT DEFAULT NULL,
      resource_type ENUM('FILE', 'FOLDER', 'BOTH') NOT NULL DEFAULT 'BOTH',
      file_type_filter JSON DEFAULT NULL,
      tag_filter JSON DEFAULT NULL,
      action_type VARCHAR(100) NOT NULL,
      condition_json JSON DEFAULT NULL,
      inheritance_mode ENUM('INHERIT_TO_CHILDREN', 'THIS_LEVEL_ONLY') DEFAULT 'INHERIT_TO_CHILDREN',
      is_active TINYINT(1) DEFAULT 1,
      approver_type ENUM('SPECIFIC_USER', 'ROLE', 'TEAM_LEAD', 'MANAGER_OF_REQUESTER') NOT NULL,
      approver_ref VARCHAR(255) DEFAULT NULL,
      escalation_after_hours INT DEFAULT NULL,
      escalate_to_user_id INT DEFAULT NULL,
      created_by INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ approval_policies table created successfully.");

    await ensureColumn("approval_policies", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("approval_policies", "policy_name", "VARCHAR(255) NOT NULL");
    await ensureColumn("approval_policies", "scope_type_id", "INT NOT NULL");
    await ensureColumn("approval_policies", "scope_ref_id", "INT DEFAULT NULL");
    await ensureColumn("approval_policies", "resource_type", "ENUM('FILE', 'FOLDER', 'BOTH') NOT NULL DEFAULT 'BOTH'");
    await ensureColumn("approval_policies", "file_type_filter", "JSON DEFAULT NULL");
    await ensureColumn("approval_policies", "tag_filter", "JSON DEFAULT NULL");
    await ensureColumn("approval_policies", "action_type", "VARCHAR(100) NOT NULL");
    await ensureColumn("approval_policies", "condition_json", "JSON DEFAULT NULL");
    await ensureColumn("approval_policies", "inheritance_mode", "ENUM('INHERIT_TO_CHILDREN', 'THIS_LEVEL_ONLY') DEFAULT 'INHERIT_TO_CHILDREN'");
    await ensureColumn("approval_policies", "is_active", "TINYINT(1) DEFAULT 1");
    await ensureColumn("approval_policies", "approver_type", "ENUM('SPECIFIC_USER', 'ROLE', 'TEAM_LEAD', 'MANAGER_OF_REQUESTER') NOT NULL");
    await ensureColumn("approval_policies", "approver_ref", "VARCHAR(255) DEFAULT NULL");
    await ensureColumn("approval_policies", "approval_levels", "JSON DEFAULT NULL");
    await ensureColumn("approval_policies", "escalation_after_hours", "INT DEFAULT NULL");
    await ensureColumn("approval_policies", "escalate_to_user_id", "INT DEFAULT NULL");
    await ensureColumn("approval_policies", "created_by", "INT NOT NULL");
    await ensureColumn("approval_policies", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating approval_policies table:", err);
    throw err;
  }
};

// 30. APPROVAL REQUESTS
const createApprovalRequestsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS approval_requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      policy_id INT NOT NULL,
      resource_id INT NOT NULL,
      resource_type ENUM('FILE', 'FOLDER') NOT NULL,
      requested_by INT NOT NULL,
      action_type VARCHAR(100) NOT NULL,
      status ENUM('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'AUTO_ESCALATED') DEFAULT 'PENDING',
      approver_id INT NOT NULL,
      metadata_snapshot JSON DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      resolved_at TIMESTAMP NULL DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ approval_requests table created successfully.");

    await ensureColumn("approval_requests", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("approval_requests", "policy_id", "INT NOT NULL");
    await ensureColumn("approval_requests", "resource_id", "INT NOT NULL");
    await ensureColumn("approval_requests", "resource_type", "ENUM('FILE', 'FOLDER') NOT NULL");
    await ensureColumn("approval_requests", "requested_by", "INT NOT NULL");
    await ensureColumn("approval_requests", "action_type", "VARCHAR(100) NOT NULL");
    await ensureColumn("approval_requests", "current_level", "INT DEFAULT 1");
    await ensureColumn("approval_requests", "total_levels", "INT DEFAULT 1");
    await ensureColumn("approval_requests", "status", "ENUM('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'AUTO_ESCALATED') DEFAULT 'PENDING'");
    await ensureColumn("approval_requests", "approver_id", "INT NOT NULL");
    await ensureColumn("approval_requests", "levels_snapshot", "JSON DEFAULT NULL");
    await ensureColumn("approval_requests", "metadata_snapshot", "JSON DEFAULT NULL");
    await ensureColumn("approval_requests", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("approval_requests", "resolved_at", "TIMESTAMP NULL DEFAULT NULL");
    await ensureColumn("approval_requests", "is_escalated", "TINYINT(1) DEFAULT 0");
    await ensureColumn("approval_requests", "escalated_at", "TIMESTAMP NULL DEFAULT NULL");
    await ensureColumn("approval_requests", "original_approver_id", "INT DEFAULT NULL");
  } catch (err) {
    console.error("❌ Error creating approval_requests table:", err);
    throw err;
  }
};

// 31. APPROVAL REQUEST ACTIONS
const createApprovalRequestActionsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS approval_request_actions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      request_id INT NOT NULL,
      approver_id INT NOT NULL,
      decision ENUM('APPROVED', 'REJECTED') NOT NULL,
      comment TEXT DEFAULT NULL,
      decided_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ approval_request_actions table created successfully.");

    await ensureColumn("approval_request_actions", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("approval_request_actions", "request_id", "INT NOT NULL");
    await ensureColumn("approval_request_actions", "approver_id", "INT NOT NULL");
    await ensureColumn("approval_request_actions", "level", "INT DEFAULT 1");
    await ensureColumn("approval_request_actions", "decision", "ENUM('APPROVED', 'REJECTED') NOT NULL");
    await ensureColumn("approval_request_actions", "comment", "TEXT DEFAULT NULL");
    await ensureColumn("approval_request_actions", "decided_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating approval_request_actions table:", err);
    throw err;
  }
};

// 27. ACTIVITY_LOGS TABLE
const createActivityLogsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS activity_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NULL,
      module VARCHAR(100) NULL,
      action VARCHAR(100) NULL,
      entity_type VARCHAR(100) NULL,
      entity_id INT NULL,
      target_user_id INT NULL,
      description TEXT NULL,
      old_value TEXT NULL,
      new_value TEXT NULL,
      ip_address VARCHAR(45) NULL,
      user_agent TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ activity_logs table created successfully.");

    await ensureColumn("activity_logs", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("activity_logs", "user_id", "INT NULL");
    await ensureColumn("activity_logs", "module", "VARCHAR(100) NULL");
    await ensureColumn("activity_logs", "action", "VARCHAR(100) NULL");
    await ensureColumn("activity_logs", "entity_type", "VARCHAR(100) NULL");
    await ensureColumn("activity_logs", "entity_id", "INT NULL");
    await ensureColumn("activity_logs", "target_user_id", "INT NULL");
    await ensureColumn("activity_logs", "description", "TEXT NULL");
    await ensureColumn("activity_logs", "old_value", "TEXT NULL");
    await ensureColumn("activity_logs", "new_value", "TEXT NULL");
    await ensureColumn("activity_logs", "ip_address", "VARCHAR(45) NULL");
    await ensureColumn("activity_logs", "user_agent", "TEXT NULL");
    await ensureColumn("activity_logs", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating activity_logs table:", err);
    throw err;
  }
};

const createTwoFaBackupCodesTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS twofa_backup_codes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      code_hash VARCHAR(255) NOT NULL,
      used_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user_unused (user_id, used_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ twofa_backup_codes table ready.");
  } catch (err) {
    console.error("❌ Error creating twofa_backup_codes table:", err);
  }
};

// 32. DOCUMENT COMMENTS TABLE
const createDocumentCommentsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS document_comments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_id INT NOT NULL,
      version_id INT DEFAULT NULL,
      user_id INT NOT NULL,
      comment TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ document_comments table created successfully.");

    await ensureColumn("document_comments", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("document_comments", "document_id", "INT NOT NULL");
    await ensureColumn("document_comments", "version_id", "INT DEFAULT NULL");
    await ensureColumn("document_comments", "user_id", "INT NOT NULL");
    await ensureColumn("document_comments", "comment", "TEXT NOT NULL");
    await ensureColumn("document_comments", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating document_comments table:", err);
    throw err;
  }
};

// 33. USER ACTIVE SESSIONS TABLE
const createUserActiveSessionsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS user_active_sessions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      session_id VARCHAR(64) NOT NULL UNIQUE,
      user_id INT NOT NULL,
      device_type ENUM('desktop', 'tablet', 'mobile') NOT NULL,
      device_name VARCHAR(100) DEFAULT NULL,
      os_name VARCHAR(50) DEFAULT NULL,
      browser_name VARCHAR(50) DEFAULT NULL,
      ip_address VARCHAR(45) DEFAULT NULL,
      jwt_token_hash VARCHAR(64) DEFAULT NULL,
      socket_id VARCHAR(100) DEFAULT NULL,
      logged_in_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_active_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      is_active TINYINT(1) DEFAULT 1,
      INDEX idx_user_device_active (user_id, device_type, is_active)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ user_active_sessions table created successfully.");

    await ensureColumn("user_active_sessions", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("user_active_sessions", "session_id", "VARCHAR(64) NOT NULL UNIQUE");
    await ensureColumn("user_active_sessions", "user_id", "INT NOT NULL");
    await ensureColumn("user_active_sessions", "device_type", "ENUM('desktop', 'tablet', 'mobile') NOT NULL");
    await ensureColumn("user_active_sessions", "device_name", "VARCHAR(100) DEFAULT NULL");
    await ensureColumn("user_active_sessions", "os_name", "VARCHAR(50) DEFAULT NULL");
    await ensureColumn("user_active_sessions", "browser_name", "VARCHAR(50) DEFAULT NULL");
    await ensureColumn("user_active_sessions", "ip_address", "VARCHAR(45) DEFAULT NULL");
    await ensureColumn("user_active_sessions", "jwt_token_hash", "VARCHAR(64) DEFAULT NULL");
    await ensureColumn("user_active_sessions", "socket_id", "VARCHAR(100) DEFAULT NULL");
    await ensureColumn("user_active_sessions", "logged_in_at", "DATETIME DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("user_active_sessions", "last_active_at", "DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    await ensureColumn("user_active_sessions", "is_active", "TINYINT(1) DEFAULT 1");
  } catch (err) {
    console.error("❌ Error creating user_active_sessions table:", err);
    throw err;
  }
};

// 34. USER SESSION LOGS TABLE
const createUserSessionLogsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS user_session_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      session_id VARCHAR(64) NOT NULL,
      user_id INT NOT NULL,
      device_type ENUM('desktop', 'tablet', 'mobile') NOT NULL,
      device_name VARCHAR(100) DEFAULT NULL,
      os_name VARCHAR(50) DEFAULT NULL,
      browser_name VARCHAR(50) DEFAULT NULL,
      ip_address VARCHAR(45) DEFAULT NULL,
      logged_in_at DATETIME NOT NULL,
      logged_out_at DATETIME DEFAULT NULL,
      logout_reason ENUM('user_logout', 'remote_revoked', 'device_limit_replaced', 'session_expired', 'admin_revoked') DEFAULT 'user_logout',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user_session_logs (user_id, logged_in_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ user_session_logs table created successfully.");

    await ensureColumn("user_session_logs", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("user_session_logs", "session_id", "VARCHAR(64) NOT NULL");
    await ensureColumn("user_session_logs", "user_id", "INT NOT NULL");
    await ensureColumn("user_session_logs", "device_type", "ENUM('desktop', 'tablet', 'mobile') NOT NULL");
    await ensureColumn("user_session_logs", "device_name", "VARCHAR(100) DEFAULT NULL");
    await ensureColumn("user_session_logs", "os_name", "VARCHAR(50) DEFAULT NULL");
    await ensureColumn("user_session_logs", "browser_name", "VARCHAR(50) DEFAULT NULL");
    await ensureColumn("user_session_logs", "ip_address", "VARCHAR(45) DEFAULT NULL");
    await ensureColumn("user_session_logs", "logged_in_at", "DATETIME NOT NULL");
    await ensureColumn("user_session_logs", "logged_out_at", "DATETIME DEFAULT NULL");
    await ensureColumn("user_session_logs", "logout_reason", "ENUM('user_logout', 'remote_revoked', 'device_limit_replaced', 'session_expired', 'admin_revoked') DEFAULT 'user_logout'");
    await ensureColumn("user_session_logs", "created_at", "DATETIME DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating user_session_logs table:", err);
    throw err;
  }
};

// 34. USER_FOLDER_SHORTCUTS TABLE
const createUserFolderShortcutsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS user_folder_shortcuts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      folder_id INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unique_user_folder_shortcut (user_id, folder_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ user_folder_shortcuts table created successfully.");

    await ensureColumn("user_folder_shortcuts", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("user_folder_shortcuts", "user_id", "INT NOT NULL");
    await ensureColumn("user_folder_shortcuts", "folder_id", "INT NOT NULL");
    await ensureColumn("user_folder_shortcuts", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  } catch (err) {
    console.error("❌ Error creating user_folder_shortcuts table:", err);
    throw err;
  }
};

const createSecurityAnomalyAlertsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS security_anomaly_alerts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NULL,
      alert_type VARCHAR(50) NOT NULL,
      severity VARCHAR(20) DEFAULT 'HIGH',
      title VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      ip_address VARCHAR(100) NULL,
      location_info VARCHAR(255) NULL,
      metadata JSON NULL,
      status VARCHAR(20) DEFAULT 'PENDING',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      resolved_at TIMESTAMP NULL,
      resolved_by INT NULL,
      INDEX idx_anomaly_user (user_id),
      INDEX idx_anomaly_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ security_anomaly_alerts table created successfully.");
    await ensureColumn("security_anomaly_alerts", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("security_anomaly_alerts", "user_id", "INT NULL");
    await ensureColumn("security_anomaly_alerts", "alert_type", "VARCHAR(50) NOT NULL");
    await ensureColumn("security_anomaly_alerts", "severity", "VARCHAR(20) DEFAULT 'HIGH'");
    await ensureColumn("security_anomaly_alerts", "title", "VARCHAR(255) NOT NULL");
    await ensureColumn("security_anomaly_alerts", "message", "TEXT NOT NULL");
    await ensureColumn("security_anomaly_alerts", "ip_address", "VARCHAR(100) NULL");
    await ensureColumn("security_anomaly_alerts", "location_info", "VARCHAR(255) NULL");
    await ensureColumn("security_anomaly_alerts", "metadata", "JSON NULL");
    await ensureColumn("security_anomaly_alerts", "status", "VARCHAR(20) DEFAULT 'PENDING'");
    await ensureColumn("security_anomaly_alerts", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    await ensureColumn("security_anomaly_alerts", "resolved_at", "TIMESTAMP NULL");
    await ensureColumn("security_anomaly_alerts", "resolved_by", "INT NULL");
  } catch (err) {
    console.error("❌ Error creating security_anomaly_alerts table:", err);
  }
};

// ==================== DOCUMENT TYPES & FIELD MASKING TABLES ====================

// 42. DOCUMENT_TYPES TABLE
const createDocumentTypesTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS document_types (
      id INT AUTO_INCREMENT PRIMARY KEY,
      type_key VARCHAR(100) NOT NULL UNIQUE,
      name VARCHAR(255) NOT NULL,
      category VARCHAR(100) NOT NULL,
      description TEXT NULL,
      source ENUM('system', 'manual', 'ai') DEFAULT 'system',
      status ENUM('active', 'inactive') DEFAULT 'active',
      created_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_doctype_category (category),
      INDEX idx_doctype_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ document_types table created successfully.");
    await ensureColumn("document_types", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("document_types", "type_key", "VARCHAR(100) NOT NULL");
    await ensureColumn("document_types", "name", "VARCHAR(255) NOT NULL");
    await ensureColumn("document_types", "category", "VARCHAR(100) NOT NULL");
    await ensureColumn("document_types", "description", "TEXT NULL");
    await ensureColumn("document_types", "source", "VARCHAR(20) DEFAULT 'system'");
    await ensureColumn("document_types", "status", "VARCHAR(20) DEFAULT 'active'");
    await ensureColumn("document_types", "created_by", "INT NULL");
  } catch (err) {
    console.error("❌ Error creating document_types table:", err);
    throw err;
  }
};

// 43. DOCUMENT_TYPE_FIELDS TABLE
const createDocumentTypeFieldsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS document_type_fields (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_type_id INT NOT NULL,
      field_key VARCHAR(100) NOT NULL,
      field_label VARCHAR(255) NOT NULL,
      field_type VARCHAR(50) NOT NULL DEFAULT 'text',
      is_required TINYINT(1) DEFAULT 0,
      is_sensitive TINYINT(1) DEFAULT 0,
      is_masked TINYINT(1) DEFAULT 0,
      aliases JSON NULL,
      source ENUM('system', 'manual', 'ai') DEFAULT 'system',
      status ENUM('active', 'inactive') DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY unique_type_field (document_type_id, field_key),
      INDEX idx_doc_type_id (document_type_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ document_type_fields table created successfully.");
    await ensureColumn("document_type_fields", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("document_type_fields", "document_type_id", "INT NOT NULL");
    await ensureColumn("document_type_fields", "field_key", "VARCHAR(100) NOT NULL");
    await ensureColumn("document_type_fields", "field_label", "VARCHAR(255) NOT NULL");
    await ensureColumn("document_type_fields", "field_type", "VARCHAR(50) NOT NULL DEFAULT 'text'");
    await ensureColumn("document_type_fields", "is_required", "TINYINT(1) DEFAULT 0");
    await ensureColumn("document_type_fields", "is_sensitive", "TINYINT(1) DEFAULT 0");
    await ensureColumn("document_type_fields", "is_masked", "TINYINT(1) DEFAULT 0");
    await ensureColumn("document_type_fields", "aliases", "JSON NULL");
    await ensureColumn("document_type_fields", "source", "VARCHAR(20) DEFAULT 'system'");
    await ensureColumn("document_type_fields", "status", "VARCHAR(20) DEFAULT 'active'");
  } catch (err) {
    console.error("❌ Error creating document_type_fields table:", err);
    throw err;
  }
};

// 44. DOCUMENT_TYPE_EXTRACTION_JOBS TABLE (Temporary schema extraction reviews)
const createDocumentTypeExtractionJobsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS document_type_extraction_jobs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      uploaded_by INT NULL,
      detected_type VARCHAR(255) NULL,
      matched_document_type_id INT NULL,
      extracted_schema JSON NULL,
      sample_filename VARCHAR(255) NULL,
      sample_filepath VARCHAR(500) NULL,
      status ENUM('processing', 'pending_review', 'approved', 'rejected', 'failed') DEFAULT 'processing',
      error_message TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_extraction_job_status (status),
      INDEX idx_extraction_job_user (uploaded_by)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await db.query(query);
    console.log("✅ document_type_extraction_jobs table created successfully.");
    await ensureColumn("document_type_extraction_jobs", "id", "INT AUTO_INCREMENT PRIMARY KEY");
    await ensureColumn("document_type_extraction_jobs", "uploaded_by", "INT NULL");
    await ensureColumn("document_type_extraction_jobs", "detected_type", "VARCHAR(255) NULL");
    await ensureColumn("document_type_extraction_jobs", "matched_document_type_id", "INT NULL");
    await ensureColumn("document_type_extraction_jobs", "extracted_schema", "JSON NULL");
    await ensureColumn("document_type_extraction_jobs", "sample_filename", "VARCHAR(255) NULL");
    await ensureColumn("document_type_extraction_jobs", "sample_filepath", "VARCHAR(500) NULL");
    await ensureColumn("document_type_extraction_jobs", "status", "VARCHAR(30) DEFAULT 'processing'");
    await ensureColumn("document_type_extraction_jobs", "error_message", "TEXT NULL");
  } catch (err) {
    console.error("❌ Error creating document_type_extraction_jobs table:", err);
  }
};

// ==================== MAIN INITIALIZATION FUNCTION ====================
const initializeAllTables = async () => {
  try {
    console.log("🚀 Starting database initialization...");

    // Disable foreign key checks during table creation
    await db.query("SET FOREIGN_KEY_CHECKS = 0");

    // Create tables in correct order
    await createRolesTable();
    await createPermissionsTable();
    const defaultUserId = await createUsersTable();
    await createTwoFaBackupCodesTable();
    await createUserAgreementsTable();
    await createBlacklistedTokensTable();
    await createMailAttachmentsTable();
    await createMailConfigsTable();
    await createMailSyncLogsTable();
    await createFoldersTable();
    await createDocumentsTable();
    await createVersionsTable();
    await createUserRolesTable();
    await createPermissionRolesTable();
    await createSharedDocumentsTable();
    await createSharedFoldersTable();
    await createExternalSharesTable();
    await createDocumentGrantedAccessTable();
    await createGroupsTables();
    await createWorkflowsTable();
    await createWorkflowsActionsTable();
    await createExcelCellEditsTable();
    await createCopyrightTable();
    await createRecycleBinSettingsTable();
    await createAnnouncementsTable();
    await createAnnouncementsGroups();
    await createAnnouncementsRecipientsTable();
    await createSharedDocumentOpenLogsTable();
    await createSharedFolderOpenLogsTable();
    await createDocumentSummary();
    await createNotificationsTable();
    await createActivityLogsTable();
    await createApprovalScopeTypesTable();
    await createApprovalPoliciesTable();
    await createApprovalRequestsTable();
    await createApprovalRequestActionsTable();
    await createTemplatesTable();
    await createTemplateFoldersTable();
    await createDocumentCommentsTable();
    await createUserActiveSessionsTable();
    await createUserSessionLogsTable();
    await createUserFolderShortcutsTable();
    await createSecurityAnomalyAlertsTable();
    await createDocumentTypesTable();
    await createDocumentTypeFieldsTable();
    await createDocumentTypeExtractionJobsTable();

    // Add all foreign keys
    await addForeignKeys();

    // Ensure Super Admin role and mapping
    await ensureSuperAdminRoleAndMapping(defaultUserId);

    // Auto-seed default system templates & folders from disk
    try {
      const { seedSystemTemplates } = require("../services/templateSeederService");
      await seedSystemTemplates();
    } catch (e) {
      console.warn("⚠️ System templates auto-seeding warning:", e.message);
    }

    // Auto-seed default document types & field masking configurations
    try {
      const { seedDocumentTypes } = require("../services/documentTypeSeederService");
      await seedDocumentTypes();
    } catch (dtErr) {
      console.warn("⚠️ Document types auto-seeding warning:", dtErr.message);
    }

    console.log("✅ Database initialization COMPLETED successfully!");
    return true;
  } catch (error) {
    console.error("❌ Database initialization FAILED:", error);
    // Ensure foreign key checks are re-enabled even on error
    await db.query("SET FOREIGN_KEY_CHECKS = 1").catch(() => { });
    throw error;
  }
};

// ==================== EXPORTS ====================
module.exports = {
  // Main initialization function
  initializeAllTables,

  // Individual table functions
  createUsersTable,
  createDocumentsTable,
  createFoldersTable,
  createSharedDocumentsTable,
  createSharedFoldersTable,
  createExternalSharesTable,
  createDocumentGrantedAccessTable,
  createGroupsTables,
  createVersionsTable,
  createWorkflowsTable,
  createWorkflowsActionsTable,
  createExcelCellEditsTable,
  createCopyrightTable,
  createRecycleBinSettingsTable,
  createRolesTable,
  createUserRolesTable,
  createPermissionRolesTable,
  createPermissionsTable,
  createSharedDocumentOpenLogsTable,
  createAnnouncementsRecipientsTable,
  createAnnouncementsTable,
  createAnnouncementsGroups,
  createDocumentSummary,
  createNotificationsTable,
  createMailConfigsTable,
  createMailSyncLogsTable,
  createMailAttachmentsTable,
  createBlacklistedTokensTable,
  createActivityLogsTable,
  createTwoFaBackupCodesTable,
  createTemplatesTable,
  createTemplateFoldersTable,
  createDocumentCommentsTable,
  createUserActiveSessionsTable,
  createUserSessionLogsTable,
  createUserFolderShortcutsTable,
  createSecurityAnomalyAlertsTable,
  createDocumentTypesTable,
  createDocumentTypeFieldsTable,
  createDocumentTypeExtractionJobsTable,

  // Helper functions
  ensureSuperAdminRoleAndMapping,
  addForeignKeys,
  seedDefaultPermissions
};
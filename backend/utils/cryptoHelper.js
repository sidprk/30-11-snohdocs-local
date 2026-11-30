const crypto = require("crypto");

// Key derivation from JWT_SECRET or default
const getEncryptionKey = () => {
  const secret = process.env.JWT_SECRET || process.env.SECRET_KEY || "default_secret_key_for_dms_encryption";
  return crypto.createHash("sha256").update(secret).digest();
};

/**
 * Encrypts a plain text password using AES-256-CBC.
 * Returns the IV and ciphertext separated by a colon.
 */
const encryptPassword = (text) => {
  if (!text) return "";
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-cbc", getEncryptionKey(), iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  return iv.toString("hex") + ":" + encrypted;
};

/**
 * Decrypts an AES-256-CBC encrypted password.
 * Returns the plain text string or null on failure.
 */
const decryptPassword = (encryptedText) => {
  try {
    if (!encryptedText) return null;
    const parts = encryptedText.split(":");
    if (parts.length !== 2) return null;
    const iv = Buffer.from(parts[0], "hex");
    const encrypted = parts[1];
    const decipher = crypto.createDecipheriv("aes-256-cbc", getEncryptionKey(), iv);
    let decrypted = decipher.update(encrypted, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch (err) {
    console.error("Decryption failed:", err.message);
    return null;
  }
};

/**
 * Generates an exactly 6-character alphanumeric code from any password.
 * Maintained for backward compatibility.
 */
const generate6CharCode = (password) => {
  if (!password) return "";
  return crypto
    .createHash("sha256")
    .update(password)
    .digest("base64")
    .replace(/[^a-zA-Z0-9]/g, "")
    .substring(0, 6);
};

/**
 * Generates a truly unique, cryptographically random alphanumeric access key (e.g. "7K9P2X").
 * Avoids visually ambiguous characters (0, O, 1, I, L) so recipients can easily read and type it.
 */
const generateRandomAccessKey = (length = 6) => {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = crypto.randomBytes(length);
  let result = "";
  for (let i = 0; i < length; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
};

module.exports = {
  encryptPassword,
  decryptPassword,
  generate6CharCode,
  generateRandomAccessKey,
};

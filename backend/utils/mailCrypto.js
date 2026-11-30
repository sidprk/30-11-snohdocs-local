const crypto = require("crypto");

const ALGORITHM = "aes-256-ctr";

// 🔑 MUST be 32 bytes key
const SECRET_KEY = crypto
  .createHash("sha256")
  .update(String(process.env.MY_ENCRYPT_KEY))
  .digest();

const IV_LENGTH = 16; // AES block size

// ===============================
// ENCRYPT
// ===============================
const encrypt = (text) => {
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(
    ALGORITHM,
    SECRET_KEY,
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(text, "utf8"),
    cipher.final()
  ]);

  // iv + encrypted data together
  return iv.toString("hex") + ":" + encrypted.toString("hex");
};

// ===============================
// DECRYPT
// ===============================
const decrypt = (hash) => {
  const [ivHex, encryptedHex] = hash.split(":");

  const iv = Buffer.from(ivHex, "hex");
  const encryptedText = Buffer.from(encryptedHex, "hex");

  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    SECRET_KEY,
    iv
  );

  const decrypted = Buffer.concat([
    decipher.update(encryptedText),
    decipher.final()
  ]);

  return decrypted.toString("utf8");
};

module.exports = {
  encrypt,
  decrypt
};

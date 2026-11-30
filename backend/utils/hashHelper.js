const crypto = require("crypto");
const fs = require("fs");

/**
 * 🔒 COMPLIANCE SERVICE: SHA-256 Hash at Upload & Duplicate Detection
 * Standards:
 *  - Bharatiya Sakshya Adhiniyam (BSA) 2023 Section 63 (Electronic record authenticity)
 *  - SOC 2 (TSC) PI1 (Processing Integrity: Accurate & complete data)
 *  - ISO/IEC 27001:2022 A.8.28 (Data integrity protection)
 *
 * Rules:
 *  - Calculate cryptographic SHA-256 digital fingerprint on every upload.
 *  - Detect content duplicates (same hash = identical content).
 *  - Verify file integrity against stored upload hash to detect tampering.
 */

/**
 * Calculate SHA-256 hash from a file stream on disk.
 * Memory-efficient: handles large files up to several gigabytes without buffering entire file in RAM.
 * @param {string} filePath - Absolute path to file on disk
 * @returns {Promise<string>} 64-character lowercase hex SHA-256 hash
 */
function calculateFileHash(filePath) {
  return new Promise((resolve, reject) => {
    if (!filePath || !fs.existsSync(filePath)) {
      return reject(new Error(`File not found for hashing: ${filePath}`));
    }

    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);

    stream.on("data", (chunk) => {
      hash.update(chunk);
    });

    stream.on("end", () => {
      const digest = hash.digest("hex");
      resolve(digest);
    });

    stream.on("error", (err) => {
      reject(err);
    });
  });
}

/**
 * Calculate SHA-256 hash from an in-memory Buffer.
 * @param {Buffer} buffer
 * @returns {string} 64-character lowercase hex SHA-256 hash
 */
function calculateBufferHash(buffer) {
  if (!buffer) return "";
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Verifies if file on disk still matches its expected upload hash.
 * @param {string} filePath - Absolute path to file on disk
 * @param {string} expectedHash - 64-character hex hash recorded at upload
 * @returns {Promise<{ verified: boolean, currentHash: string, expectedHash: string }>}
 */
async function verifyFileIntegrity(filePath, expectedHash) {
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      verified: false,
      error: "FILE_NOT_FOUND",
      currentHash: null,
      expectedHash,
    };
  }

  const currentHash = await calculateFileHash(filePath);
  const normalizedExpected = (expectedHash || "").trim().toLowerCase();
  const normalizedCurrent = (currentHash || "").trim().toLowerCase();

  const verified = normalizedExpected === normalizedCurrent;

  return {
    verified,
    currentHash: normalizedCurrent,
    expectedHash: normalizedExpected,
    status: verified ? "AUTHENTIC" : "TAMPERED",
  };
}

module.exports = {
  calculateFileHash,
  calculateBufferHash,
  verifyFileIntegrity,
};

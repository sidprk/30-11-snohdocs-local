const jwt = require("jsonwebtoken");
const crypto = require("crypto");

/**
 * 🔒 COMPLIANCE SERVICE: Private Storage with Short-Lived Signed URLs
 * Standards:
 *  - ISO/IEC 27001:2022 A.8.3 (Access control & information restriction)
 *  - SOC 2 (TSC) CC6.1 (Logical access controls)
 *  - DPDP Act 2023 + DPDP Rules 2025 Rule 6 (Security safeguards)
 *
 * Rules:
 *  - Storage bucket / directory is NEVER publicly accessible.
 *  - All file download links must expire strictly after 5 minutes (300 seconds).
 *  - Links forward karne par bhi 5 minute baad kaam nahi karte.
 */

const DEFAULT_TTL_SECONDS = 300; // 5 minutes strictly

const getSecret = () => {
  return (
    process.env.SIGNED_URL_SECRET ||
    process.env.JWT_SECRET ||
    process.env.SECRET_KEY ||
    "snohdocs_secure_signed_url_hmac_secret_key"
  );
};

/**
 * Generate a short-lived signed download token for a document or version
 * @param {Object} params
 * @param {string|number} params.documentId
 * @param {string|number} [params.versionId]
 * @param {number} [params.versionNumber]
 * @param {string|number} [params.userId]
 * @param {string} [params.userEmail]
 * @param {boolean} [params.watermark=true]
 * @param {number} [params.expiresInSec=300] - Defaults to 300s (5 minutes)
 */
function generateSignedDownloadToken({
  documentId,
  versionId = null,
  versionNumber = 0,
  userId = null,
  userEmail = null,
  watermark = true,
  expiresInSec = DEFAULT_TTL_SECONDS,
}) {
  const secret = getSecret();
  // Enforce max 5 minutes TTL for compliance
  const effectiveTTL = Math.min(Number(expiresInSec) || DEFAULT_TTL_SECONDS, DEFAULT_TTL_SECONDS);

  const payload = {
    purpose: "SECURE_DOWNLOAD_5MIN",
    documentId: documentId != null ? String(documentId) : null,
    versionId: versionId != null ? String(versionId) : null,
    versionNumber: Number(versionNumber) || 0,
    userId: userId != null ? String(userId) : null,
    userEmail: userEmail || null,
    watermark: watermark !== false && watermark !== 0 && watermark !== "0",
    nonce: crypto.randomBytes(16).toString("hex"),
  };

  const token = jwt.sign(payload, secret, {
    expiresIn: effectiveTTL,
  });

  const expiresAt = new Date(Date.now() + effectiveTTL * 1000).toISOString();

  return {
    token,
    downloadPath: `/api/documents/secure-download?token=${encodeURIComponent(token)}`,
    expiresInSeconds: effectiveTTL,
    expiresAt,
  };
}

/**
 * Verifies a 5-minute short-lived download token
 * @param {string} token
 * @returns {{ valid: boolean, payload?: Object, error?: string, message?: string }}
 */
function verifySignedDownloadToken(token) {
  if (!token) {
    return {
      valid: false,
      error: "MISSING_TOKEN",
      message: "Download token is missing.",
    };
  }

  const secret = getSecret();

  try {
    const payload = jwt.verify(token, secret);

    if (payload.purpose !== "SECURE_DOWNLOAD_5MIN") {
      return {
        valid: false,
        error: "INVALID_PURPOSE",
        message: "Invalid token purpose for secure download.",
      };
    }

    return {
      valid: true,
      payload,
    };
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return {
        valid: false,
        error: "LINK_EXPIRED",
        message: "Download link has expired. Secure download links are only valid for 5 minutes.",
      };
    }
    return {
      valid: false,
      error: "INVALID_SIGNATURE",
      message: "Invalid or tampered download token.",
    };
  }
}

module.exports = {
  DEFAULT_TTL_SECONDS,
  generateSignedDownloadToken,
  verifySignedDownloadToken,
};


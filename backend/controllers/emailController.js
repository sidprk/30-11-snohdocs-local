const { sendEmail } = require("../services/emailService");
const jwt = require("jsonwebtoken");
const db = require("../db");
const crypto = require("crypto");
const JWT_SECRET = process.env.JWT_SECRET || process.env.SECRET_KEY || "fallback_secret";

function buildEmailHtml({ finalSubject, itemLabel, fullShareLink, accessPassword, isPermanent }) {
  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${finalSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; line-height: 1.6; color: #334155;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 580px; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header -->
          <tr>
            <td style="padding: 24px 32px 20px 32px; text-align: center; border-bottom: 1px solid #f1f5f9; background: #ffffff;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #2563eb; letter-spacing: -0.5px;">SnohDocs</h1>
              <p style="margin: 4px 0 0 0; font-size: 13px; color: #64748b; font-weight: 500;">Secure Document Management System</p>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding: 28px 32px 24px 32px;">
              <p style="margin: 0 0 14px 0; font-size: 15px; color: #1e293b; font-weight: 600;">Hello,</p>
              <p style="margin: 0 0 20px 0; font-size: 14px; line-height: 1.6; color: #334155;">
                A ${itemLabel} has been shared with you ${isPermanent ? "with permanent access" : ""}. Click the button below to view it:
              </p>

              <!-- Action Button -->
              <table border="0" cellspacing="0" cellpadding="0" style="margin: 24px auto;">
                <tr>
                  <td align="center" style="border-radius: 8px; background-color: #2563eb;">
                    <a href="${fullShareLink}" target="_blank" style="display: inline-block; padding: 12px 32px; font-size: 14px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 8px; letter-spacing: 0.2px;">
                      Open Document
                    </a>
                  </td>
                </tr>
              </table>

              ${accessPassword
      ? `<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 20px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px;">
                    <tr>
                      <td style="padding: 14px 18px;">
                        <div style="font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Access Passcode</div>
                        <div style="font-size: 20px; font-weight: 700; color: #0f172a; letter-spacing: 3px; font-family: monospace; margin: 4px 0;">${accessPassword}</div>
                        <div style="font-size: 12px; color: #64748b;">Please enter this passcode if prompted on the verification screen.</div>
                      </td>
                    </tr>
                  </table>`
      : ""
    }

              <div style="margin-top: 24px; padding-top: 16px; border-top: 1px dashed #e2e8f0;">
                <p style="margin: 0 0 4px 0; font-size: 12px; color: #64748b;">Direct link:</p>
                <p style="margin: 0; font-size: 12px; line-height: 1.5; word-break: break-all;">
                  <a href="${fullShareLink}" target="_blank" style="color: #2563eb; text-decoration: underline;">${fullShareLink}</a>
                </p>
              </div>
            </td>
          </tr>

          <!-- Footer with anti-spam / CAN-SPAM compliance -->
          <tr>
            <td style="padding: 20px 32px; background-color: #f8fafc; border-top: 1px solid #f1f5f9; text-align: center;">
              <p style="margin: 0 0 6px 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                You received this notification because a document was shared with your email address via <strong>SnohDocs</strong>.
              </p>
              <p style="margin: 0; font-size: 11px; color: #94a3b8; line-height: 1.5;">
                SnohBricks Technologies Pvt. Ltd. • All rights reserved.<br />
                If you were not expecting this document, you can safely ignore this email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildEmailText({ itemLabel, fullShareLink, accessPassword, isPermanent }) {
  return `Hello,

A ${itemLabel} has been securely shared with you via SnohDocs Document Management.

You can view it using the link below:
${fullShareLink}

${accessPassword ? `Access Passcode: ${accessPassword}\n(Please enter this passcode if prompted on the verification screen)\n\n` : ""}${isPermanent ? "This link does not expire.\n\n" : ""}Best regards,
SnohDocs Document Management
SnohBricks Technologies Pvt. Ltd.

---
You received this notification because a file was shared with your email address via SnohDocs. If you were not expecting this email, you can safely disregard it.`;
}

async function sendEmailAlert(req, res) {
  const {
    recipient,
    subject,
    body,
    token,
    shareToken,
    shareType,
    sharingDuration,
    accessPassword,
    itemName,
  } = req.body;

  try {
    if (!recipient) {
      return res.status(400).json({ error: "Recipient email is required" });
    }

    const recipientList = Array.isArray(recipient)
      ? recipient.filter(Boolean)
      : String(recipient).split(/[,;\s]+/).map((r) => r.trim()).filter(Boolean);

    if (recipientList.length === 0) {
      return res.status(400).json({ error: "At least one valid recipient email is required" });
    }

    let finalSubject = subject;
    const actualToken = token || shareToken;

    // Enforce that share emails require a generated share token
    if ((shareType || itemName) && !actualToken) {
      return res.status(400).json({ error: "Share token is required. Please generate a public link first before sending email." });
    }

    const isPermanent = sharingDuration === "permanent";
    const isFolder = shareType === "folder";
    const itemLabel = itemName ? `"${itemName}"` : isFolder ? "folder" : "document";

    if (!finalSubject && actualToken) {
      const cleanName = itemName ? String(itemName).replace(/["']/g, "").trim() : "";
      finalSubject = cleanName
        ? `[SnohDocs] "${cleanName}" shared with you`
        : `[SnohDocs] A document was shared with you`;
    }

    // Determine the frontend URL based on payload, request origin, referer, or FRONTEND_URL
    let frontendUrl = req.body.frontendUrl || req.get("origin");
    if (!frontendUrl && req.get("referer")) {
      try {
        const parsed = new URL(req.get("referer"));
        frontendUrl = `${parsed.protocol}//${parsed.host}`;
      } catch (e) { }
    }
    if (!frontendUrl) {
      frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    }
    if (!frontendUrl.startsWith("http://") && !frontendUrl.startsWith("https://")) {
      frontendUrl = `http://${frontendUrl}`;
    }
    if (frontendUrl.endsWith("/")) {
      frontendUrl = frontendUrl.slice(0, -1);
    }

    // Determine backend gateway URL for smooth in-browser tab opening
    let backendUrl = process.env.BACKEND_URL;
    if (!backendUrl) {
      const host = req.get("host") || "localhost:3007";
      backendUrl = `${req.protocol}://${host}`;
    }
    if (!backendUrl.startsWith("http://") && !backendUrl.startsWith("https://")) {
      backendUrl = `http://${backendUrl}`;
    }
    if (backendUrl.endsWith("/")) {
      backendUrl = backendUrl.slice(0, -1);
    }

    const viewerPath = isFolder ? "shared-folder-viewer" : "document-viewer";

    // Attempt to decode actualToken once to enable re-signing with individual recipient emails
    let decodedTokenPayload = null;
    if (actualToken) {
      try {
        decodedTokenPayload = jwt.verify(actualToken, JWT_SECRET);
      } catch (vErr) {
        try {
          decodedTokenPayload = jwt.decode(actualToken);
        } catch (dErr) { }
      }
    }

    const sentMessageIds = [];
    let lastSendError = null;
    for (const recipientEmail of recipientList) {
      // Re-sign token per recipient email so that the recipient email is embedded as confidential identity
      let recipientSpecificToken = actualToken;
      if (actualToken && decodedTokenPayload && typeof decodedTokenPayload === "object") {
        try {
          const freshPayload = { ...decodedTokenPayload, email: recipientEmail };
          const now = Math.floor(Date.now() / 1000);
          const remainingSec = freshPayload.exp && freshPayload.exp > now
            ? (freshPayload.exp - now)
            : 7 * 24 * 3600;
          delete freshPayload.exp;
          delete freshPayload.iat;
          recipientSpecificToken = jwt.sign(freshPayload, JWT_SECRET, { expiresIn: remainingSec });
        } catch (reSignErr) {
          console.warn("Could not re-sign token with recipient email:", reSignErr.message);
          recipientSpecificToken = actualToken;
        }
      }

      // Using /api/documents/open-link ensures that clicking the link from Gmail, Outlook or any external app
      // opens directly in a regular browser tab with URL bar, preventing standalone app / apk interception
      const fullShareLink = actualToken
        ? `${backendUrl}/api/documents/open-link?token=${recipientSpecificToken}`
        : "";

      // Ensure external_shares record is saved / updated for this recipient
      try {
        let senderUserId = null;
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith("Bearer ")) {
          try {
            const decodedAuth = jwt.decode(authHeader.split(" ")[1]);
            senderUserId = decodedAuth?.userId || decodedAuth?.id || null;
          } catch (e) { }
        }
        if (!senderUserId) {
          senderUserId = decodedTokenPayload?.userId || req.user?.userId || req.user?.id || 1;
        }

        const entityId = req.body.documentId || req.body.folderId || decodedTokenPayload?.documentId || decodedTokenPayload?.folderId || null;
        if (entityId) {
          const docOrFolderCol = isFolder ? "folder_id" : "document_id";
          const [existing] = await db.query(
            `SELECT id FROM external_shares 
             WHERE ${docOrFolderCol} = ? AND recipient_email = ? AND is_revoked = 0 
             ORDER BY id DESC LIMIT 1`,
            [entityId, recipientEmail]
          );
          if (existing.length > 0) {
            await db.query(
              `UPDATE external_shares SET token = ?, access_code = COALESCE(?, access_code), updated_at = NOW() WHERE id = ?`,
              [recipientSpecificToken, accessPassword || null, existing[0].id]
            );
          } else {
            const recTokenId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
            await db.query(
              `INSERT INTO external_shares (document_id, folder_id, shared_by, recipient_email, role, token_id, token, expiry_date, access_code, is_revoked)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
              [
                isFolder ? null : entityId,
                isFolder ? entityId : null,
                senderUserId,
                recipientEmail,
                decodedTokenPayload?.role || req.body.role || "Viewer",
                recTokenId,
                recipientSpecificToken,
                req.body.expiryDate ? new Date(req.body.expiryDate) : (decodedTokenPayload?.expiry ? new Date(decodedTokenPayload.expiry) : null),
                accessPassword || null,
              ]
            );
          }
        }
      } catch (dbErr) {
        console.warn("Could not save/update external_shares in sendEmailAlert:", dbErr.message);
      }

      const currentBody = actualToken
        ? buildEmailText({ itemLabel, fullShareLink, accessPassword, isPermanent })
        : body;

      const currentHtml = actualToken
        ? buildEmailHtml({ finalSubject, itemLabel, fullShareLink, accessPassword, isPermanent })
        : undefined;

      if (!currentBody) {
        continue;
      }

      console.log(`📨 [sendEmailAlert] Dispatching email to: ${recipientEmail}, Subject: "${finalSubject}"`);
      try {
        const sendResult = await sendEmail({
          to: recipientEmail,
          subject: finalSubject || "Shared Document Notification",
          text: currentBody,
          html: currentHtml,
        });
        if (sendResult?.messageId) {
          sentMessageIds.push(sendResult.messageId);
        }
      } catch (sendErr) {
        lastSendError = sendErr;
        console.error(`⚠️ [sendEmailAlert] Failed sending email to ${recipientEmail}:`, sendErr.message);
      }
    }

    if (sentMessageIds.length === 0 && recipientList.length > 0) {
      const errMsg = lastSendError ? lastSendError.message : "Mail server was unable to deliver message to recipients.";
      return res.status(502).json({
        error: "Failed to send email",
        message: `Failed to deliver email: ${errMsg}`,
        details: errMsg,
      });
    }

    try {
      const { logActivity } = require("../utils/activityLogger");
      const { MODULES } = require("../helpers/activity");

      let senderUserId = null;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Bearer ")) {
        try {
          const decoded = jwt.decode(authHeader.split(" ")[1]);
          senderUserId = decoded?.userId || decoded?.id || null;
        } catch (e) { }
      }

      const entityType = isFolder ? "folder" : "document";
      const entityId = decodedTokenPayload?.documentId || decodedTokenPayload?.folderId || null;
      const singleOrPlural = recipientList.length > 1 ? "s" : "";
      const recipientsStr = recipientList.join(", ");
      const desc = `Sent document share email for ${itemLabel} to recipient${singleOrPlural} (${recipientsStr})`;

      await logActivity({
        userId: senderUserId,
        module: MODULES.DOCUMENT || "DOCUMENT",
        action: "SHARE",
        entityType,
        entityId,
        description: desc,
        newValue: {
          recipient: recipientsStr,
          recipients: recipientList,
          recipient_count: recipientList.length,
          shareType: isFolder ? "folder" : "document",
          duration: sharingDuration,
          expiry: req.body.expiryDate || null,
          sentCount: sentMessageIds.length,
        },
        req,
      });
    } catch (logErr) {
      console.error("Failed to log email share activity in sendEmailAlert:", logErr.message);
    }

    return res.status(200).json({
      message: "Email sent successfully",
      recipients: recipientList,
      messageIds: sentMessageIds,
    });
  } catch (error) {
    console.error("Email send error:", error.message);
    return res
      .status(500)
      .json({ error: "Failed to send email", details: error.message });
  }
}

module.exports = {
  sendEmailAlert,
};

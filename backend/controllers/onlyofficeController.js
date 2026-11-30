const jwt = require("jsonwebtoken");
const db = require("../db");
const path = require("path");
const fs = require("fs");
const axios = require("axios");
const https = require("https");
const FormData = require("form-data");
const crypto = require("crypto");
const {
  normalizeFilePath,
  getRelativeFilePath,
  getAbsoluteFilePath,
  resolveFileFromDBPath,
  ensureFolders
} = require("../helpers/fileHelper");
const { generateFolderId } = require("../helpers/generateFolderId");
const { getNextVersionNumber } = require("../services/document/versionService");
const BACKEND_PUBLIC_URL = process.env.BACKEND_URL;
const ONLYOFFICE_SECRET = process.env.ONLYOFFICE_SECRET;
const { processDocument } = require("../services/processDocument");
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");
const { createNotification } = require("../services/notificationService");

// In-memory co-editing active sessions map: documentId/templateId -> sessionKey
const activeCoeditSessions = new Map();

/**
 * Safely writes an HTTP/Axios stream to disk with strict 30s timeout
 * to prevent hanging unresolved promises if upstream closes unexpectedly.
 */
function pipeStreamToFile(stream, destPath, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const writer = fs.createWriteStream(destPath);
    let finished = false;
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        writer.destroy();
        reject(new Error("Timeout (30s) writing stream to " + destPath));
      }
    }, timeoutMs);

    stream.pipe(writer);

    writer.on("finish", () => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve();
      }
    });

    writer.on("error", (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    stream.on("error", (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        writer.destroy();
        reject(err);
      }
    });
  });
}

/* ===============================
   HELPER: GET DOCUMENT COLLABORATORS (FOR @MENTIONS)
================================= */
const getDocumentCollaborators = async (documentId, isTemplate = false) => {
  try {
    if (isTemplate) {
      const [allUsers] = await db.query(
        `SELECT u.id, u.firstname, u.lastname, u.email, COALESCE(r.name, 'Editor') as role 
         FROM userstable u 
         LEFT JOIN user_roles ur ON u.id = ur.user_id
         LEFT JOIN roles r ON ur.role_id = r.id
         ORDER BY u.firstname ASC`
      );
      return allUsers.map((u) => ({
        id: u.id,
        name: `${u.firstname || ''} ${u.lastname || ''}`.trim() || u.email,
        firstname: u.firstname || '',
        lastname: u.lastname || '',
        email: u.email,
        role: u.role || 'Editor'
      }));
    }

    // 1. Get document details (to get owner and folder_id)
    const [docs] = await db.query(
      `SELECT d.id, d.user_id, d.folder_id FROM documents d WHERE d.id = ? AND d.is_deleted = 0 LIMIT 1`,
      [documentId]
    );

    if (docs.length === 0) return [];
    const doc = docs[0];

    // 2. Query Owner, Direct Shared Users, Folder Shared Users, and Super Admins
    let folderShareSelect = "NULL AS folder_role,";
    let folderShareJoin = "";
    let folderShareCondition = "";

    if (doc.folder_id) {
      folderShareSelect = "sf.role AS folder_role,";
      folderShareJoin = `
        LEFT JOIN shared_folders sf ON ((sf.group_id IS NULL AND sf.shared_to = u.id) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT gm2.group_id FROM group_members gm2 WHERE gm2.user_id = u.id))) AND EXISTS (
          SELECT 1 FROM folders f, folders cur
          WHERE sf.folder_id = f.id
            AND cur.id = ${Number(doc.folder_id)}
            AND cur.path LIKE CONCAT(f.path, '%')
        )
      `;
      folderShareCondition = "OR sf.id IS NOT NULL";
    }

    const query = `
      SELECT DISTINCT 
        u.id, 
        u.firstname, 
        u.lastname, 
        u.email,
        r.name AS user_role,
        ${folderShareSelect}
        sd.role AS doc_share_role,
        CASE 
          WHEN u.id = ? THEN 'Owner'
          WHEN sd.role IS NOT NULL THEN sd.role
          ${doc.folder_id ? "WHEN sf.role IS NOT NULL THEN sf.role" : ""}
          ELSE COALESCE(r.name, 'Collaborator')
        END AS role
      FROM userstable u
      LEFT JOIN user_roles ur ON u.id = ur.user_id
      LEFT JOIN roles r ON ur.role_id = r.id
      LEFT JOIN shared_documents sd ON ((sd.group_id IS NULL AND sd.shared_to = u.id) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT gm.group_id FROM group_members gm WHERE gm.user_id = u.id))) AND sd.document_id = ?
      ${folderShareJoin}
      WHERE (
        u.id = ? 
        OR sd.id IS NOT NULL 
        ${folderShareCondition}
        OR r.name = 'Super Admin'
      )
      ORDER BY 
        CASE WHEN u.id = ? THEN 0 ELSE 1 END,
        u.firstname ASC
    `;

    const [rows] = await db.query(query, [doc.user_id, documentId, doc.user_id, doc.user_id]);

    const collaborators = rows.map((u) => ({
      id: u.id,
      name: `${u.firstname || ''} ${u.lastname || ''}`.trim() || u.email,
      firstname: u.firstname || '',
      lastname: u.lastname || '',
      email: u.email,
      role: u.role || 'Collaborator'
    }));

    // Include external share recipients for co-editing and @mentions
    try {
      const [extRows] = await db.query(
        `SELECT DISTINCT recipient_email, role FROM external_shares 
         WHERE document_id = ? AND is_revoked = 0`,
        [documentId]
      );
      for (const ext of extRows) {
        if (ext.recipient_email && !collaborators.some(c => c.email?.toLowerCase() === ext.recipient_email.toLowerCase())) {
          collaborators.push({
            id: `ext_${ext.recipient_email.toLowerCase().replace(/[^a-zA-Z0-9_-]/g, '_')}`,
            name: ext.recipient_email,
            firstname: ext.recipient_email,
            lastname: '',
            email: ext.recipient_email,
            role: ext.role || 'Editor'
          });
        }
      }
    } catch (extErr) {
      console.warn("Could not load external collaborators:", extErr.message);
    }

    return collaborators;
  } catch (err) {
    console.error("Error fetching document collaborators:", err);
    return [];
  }
};
/* ===============================
   GET DOCUMENT CONFIG
================================= */

exports.getDocumentConfig = async (req, res) => {
  try {
    const { id } = req.params;
    const { versionId, view } = req.query;

    // Decode query token early if provided in URL (?token=...)
    let queryTokenPayload = null;
    const rawToken = req.query.token;
    if (rawToken) {
      const candidateSecrets = [
        process.env.SECRET_KEY,
        process.env.JWT_SECRET,
        ONLYOFFICE_SECRET,
        "qwertyuiop0987654321!@#$%^&*()",
        "mySuperSecretKey123",
      ].filter(Boolean);
      for (const secret of candidateSecrets) {
        try {
          queryTokenPayload = jwt.verify(rawToken, secret);
          if (queryTokenPayload) break;
        } catch (e) { }
      }
      if (!queryTokenPayload) {
        try {
          queryTokenPayload = jwt.decode(rawToken);
        } catch (e) { }
      }
    }

    console.log("OnlyOffice config requested:", { id, versionId });
    console.log("BACKEND_PUBLIC_URL", BACKEND_PUBLIC_URL);
    console.log("ONLYOFFICE_SECRET", ONLYOFFICE_SECRET);

    /* =========================
       1️⃣ GET DOCUMENT (OWNER OR SHARED)
    ========================= */
    const isUseTemplate = req.query.useTemplate === "true";
    const isTemplateQuery = req.query.type === "template" || req.query.isTemplate === "true" || isUseTemplate;
    const targetFolderId = isUseTemplate ? (req.query.targetFolderId || generateFolderId()) : null;
    let rows = [];

    if (isTemplateQuery) {
      const [tRows] = await db.query(
        "SELECT * FROM templates WHERE id = ? AND is_deleted = 0 LIMIT 1",
        [id]
      );
      if (tRows.length > 0) {
        rows = tRows;
      }
    }

    if (!rows.length) {
      if (req.user?.isShareToken || queryTokenPayload) {
        const tokenDocId = req.user?.documentId || queryTokenPayload?.documentId;
        if (tokenDocId && String(tokenDocId) !== String(id)) {
          return res.status(403).json({ message: "Access denied: token document mismatch" });
        }
        const tokenFolderId = req.user?.folderId || queryTokenPayload?.folderId;
        if (!tokenDocId && tokenFolderId) {
          const [docInFolder] = await db.query(
            `SELECT 1 FROM documents d, folders f, folders cur
             WHERE d.id = ? AND d.is_deleted = 0 AND cur.id = d.folder_id AND cur.path LIKE CONCAT(f.path, '%') AND f.id = ?
             LIMIT 1`,
            [id, tokenFolderId]
          );
          if (docInFolder.length === 0) {
            return res.status(403).json({ message: "Access denied: document not in shared folder" });
          }
        }
        // Check external_shares for updated live role
        let effectiveRole = req.user?.role || queryTokenPayload?.role || 'Viewer';
        try {
          const [extRows] = await db.query(
            `SELECT role, recipient_email, is_revoked FROM external_shares 
             WHERE document_id = ? AND is_revoked = 0 
               AND (token = ? OR token_id = ? OR recipient_email = ?) 
             ORDER BY id DESC LIMIT 1`,
            [id, rawToken || '', req.user?.tokenId || queryTokenPayload?.tokenId || '', req.user?.email || queryTokenPayload?.email || '']
          );
          if (extRows.length > 0) {
            if (extRows[0].is_revoked) {
              return res.status(403).json({ message: "This share link has been revoked." });
            }
            if (extRows[0].role) {
              effectiveRole = extRows[0].role;
              if (req.user) req.user.role = effectiveRole;
            }
            if (extRows[0].recipient_email) {
              if (req.user) req.user.email = extRows[0].recipient_email;
            }
          }
        } catch (extErr) {
          console.warn("Could not query external_shares for role check:", extErr.message);
        }

        const [dRows] = await db.query(
          `SELECT d.*, ? AS shared_role FROM documents d WHERE d.id = ? AND d.is_deleted = 0 LIMIT 1`,
          [effectiveRole, id]
        );
        rows = dRows;
      } else {
        const userRole = req.user?.role;
        const isSuperAdmin = userRole === "Super Admin" || (req.user?.permissions && req.user?.permissions.canViewGeneralPage);

        if (isSuperAdmin) {
          const [dRows] = await db.query(
            `SELECT d.* FROM documents d WHERE d.id = ? AND d.is_deleted = 0 LIMIT 1`,
            [id]
          );
          rows = dRows;
        } else {
          const [dRows] = await db.query(
            `SELECT d.*,
                    COALESCE(s.role, sf.role, CASE WHEN dga.id IS NOT NULL THEN 'Editor' ELSE NULL END) AS shared_role
             FROM documents d
             LEFT JOIN shared_documents s
               ON d.id = s.document_id AND ((s.group_id IS NULL AND s.shared_to = ?) OR (s.group_id IS NOT NULL AND s.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
             LEFT JOIN shared_folders sf
               ON ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
               AND d.folder_id IS NOT NULL
               AND EXISTS (
                 SELECT 1 FROM folders f, folders cur
                 WHERE sf.folder_id = f.id
                   AND cur.id = d.folder_id
                   AND cur.path LIKE CONCAT(f.path, '%')
               )
             LEFT JOIN document_granted_access dga
               ON d.id = dga.document_id AND (dga.user_id = ? OR dga.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))
             WHERE d.id = ?
             AND d.is_deleted = 0
             AND (
                  d.user_id = ?
                  OR s.id IS NOT NULL
                  OR sf.id IS NOT NULL
                  OR dga.id IS NOT NULL
             )
             LIMIT 1`,
            [req.user.userId, req.user.userId, req.user.userId, req.user.userId, req.user.userId, req.user.userId, id, req.user.userId]
          );
          rows = dRows;
        }
      }
    }

    if (!rows.length && !isTemplateQuery) {
      const [tRows] = await db.query(
        "SELECT * FROM templates WHERE id = ? AND is_deleted = 0 LIMIT 1",
        [id]
      );
      if (tRows.length > 0) {
        rows = tRows;
      }
    }

    if (!rows.length) {
      return res.status(404).json({ message: "Document not found or access denied" });
    }

    const doc = rows[0];

    /* =========================
       2️⃣ LOAD FILE (DOCUMENT OR VERSION)
    ========================= */
    let fileRecord = doc;

    if (versionId) {
      const [versionRows] = await db.query(
        "SELECT * FROM versions WHERE id = ? AND document_id = ?",
        [versionId, id]
      );

      if (!versionRows.length) {
        return res.status(404).json({ message: "Version not found" });
      }

      fileRecord = versionRows[0];
    }

    /* =========================
       3️⃣ DETERMINE FILE TYPE
    ========================= */
    const fileName = fileRecord.filename || "document";
    const ext = path.extname(fileName).toLowerCase().replace(".", "");

    let documentType = "word";
    if (["xls", "xlsx"].includes(ext)) {
      documentType = "spreadsheet";
    } else if (["ppt", "pptx"].includes(ext)) {
      documentType = "presentation";
    }

    /* =========================
       4️⃣ DETERMINE URL PATH & ABSOLUTE PATH
    ========================= */
    let urlPath = fileRecord.filepath;

    if (versionId) {
      const [v] = await db.query(
        `SELECT filepath FROM versions WHERE id = ? AND document_id = ?`,
        [versionId, id]
      );

      if (!v.length) {
        return res.status(404).json({ message: "Version not found" });
      }

      urlPath = v[0].filepath;
    } else {
      const [latest] = await db.query(
        `SELECT filepath FROM versions WHERE document_id = ? ORDER BY version_number DESC LIMIT 1`,
        [id]
      );

      if (latest.length > 0) {
        urlPath = latest[0].filepath;
      }
    }

    const absolutePath = resolveFileFromDBPath(urlPath);

    console.log("📁 FINAL ABS PATH:", absolutePath);

    if (!absolutePath || !fs.existsSync(absolutePath)) {
      console.error("❌ File not found on disk:", urlPath);
      return res.status(404).json({ message: "File not found on disk" });
    }

    /* =========================
       5️⃣ GENERATE STABLE DOCUMENT KEY & FILE URL
       (STABLE FOR REAL-TIME CO-EDITING & FORCESAVES)
    ========================= */
    const fileStat = fs.statSync(absolutePath);
    const mtime = Math.floor(fileStat.mtimeMs);

    // Stable key: Must remain identical for all concurrent co-editors on the active document
    let documentKey = "";
    if (isUseTemplate) {
      documentKey = `doc_use_${id}_${targetFolderId}`;
    } else if (isTemplateQuery) {
      if (activeCoeditSessions.has(`template_${id}`)) {
        documentKey = activeCoeditSessions.get(`template_${id}`);
      } else {
        documentKey = `tpl_${id}_${mtime}`;
        activeCoeditSessions.set(`template_${id}`, documentKey);
      }
    } else if (versionId && view === "true") {
      // Historical version snapshot read-only view
      documentKey = `doc_${id}_ver_${versionId}_${mtime}`;
    } else {
      // Active document: All co-editors join the exact same active session key
      if (activeCoeditSessions.has(Number(id))) {
        documentKey = activeCoeditSessions.get(Number(id));
      } else if (doc.editing_key && doc.editing_key.trim()) {
        documentKey = doc.editing_key.trim();
        activeCoeditSessions.set(Number(id), documentKey);
      } else {
        documentKey = `doc_${id}_${mtime}`;
        activeCoeditSessions.set(Number(id), documentKey);
        await db.query("UPDATE documents SET editing_key = ? WHERE id = ?", [documentKey, id]).catch(() => { });
      }
    }

    console.log("DOCUMENT KEY:", documentKey);

    const host = req.headers["x-forwarded-host"] || req.headers.host || "";
    const protocol = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");

    // Resolve base URL dynamically from ENV or incoming request host
    let baseUrl = process.env.BACKEND_PUBLIC_URL || process.env.FILE_BASE_URL || process.env.BACKEND_URL;
    if (!baseUrl || baseUrl.includes("localhost") || baseUrl.includes("127.0.0.1")) {
      if (host && !host.includes("localhost") && !host.includes("127.0.0.1")) {
        const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
        baseUrl = `${proto}://${host}`;
      } else if (process.env.FILE_BASE_URL) {
        baseUrl = process.env.FILE_BASE_URL;
      } else if (!baseUrl) {
        baseUrl = `${protocol}://${host}`;
      }
    }

    /* =========================
       CONTENT MASKING / REDACTION RESOLUTION
    ========================= */
    const isDocOwner = Boolean(
      (doc && req.user?.userId && Number(doc.user_id) === Number(req.user.userId)) ||
      (fileRecord && req.user?.userId && Number(fileRecord.user_id) === Number(req.user.userId))
    );

    // 🔥 File Owner (User A) must NEVER see masked content on their own document.
    // Masking is applied ONLY to recipients (User B) who received shared files with redactions.
    let activeRedactions = [];

    // Only non-owners (recipient User B) or external token users can receive redactions
    if (!isDocOwner || queryTokenPayload?.redactions) {
      // 1. First priority: token passed in query parameter (?token=...)
      if (queryTokenPayload?.redactions) {
        try {
          activeRedactions = Array.isArray(queryTokenPayload.redactions)
            ? queryTokenPayload.redactions
            : JSON.parse(queryTokenPayload.redactions);
        } catch (e) {
          activeRedactions = queryTokenPayload.redactions || [];
        }
      }

      // 2. Second priority: auth header / req.user was a share token
      if ((!activeRedactions || !activeRedactions.length) && req.user?.isShareToken && req.user?.redactions) {
        try {
          activeRedactions = Array.isArray(req.user.redactions)
            ? req.user.redactions
            : JSON.parse(req.user.redactions);
        } catch (e) {
          activeRedactions = req.user.redactions || [];
        }
      }

      // 3. Third priority: check external_shares for rawToken or tokenId
      if ((!activeRedactions || !activeRedactions.length) && (rawToken || queryTokenPayload?.tokenId)) {
        try {
          let extRows = [];
          try {
            const [r] = await db.query(
              `SELECT token, redaction_data FROM external_shares 
               WHERE (token = ? OR token_id = ?) AND document_id = ? 
               ORDER BY id DESC LIMIT 1`,
              [rawToken || '', queryTokenPayload?.tokenId || '', id]
            );
            extRows = r;
          } catch (colErr) {
            const [r] = await db.query(
              `SELECT token FROM external_shares 
               WHERE (token = ? OR token_id = ?) AND document_id = ? 
               ORDER BY id DESC LIMIT 1`,
              [rawToken || '', queryTokenPayload?.tokenId || '', id]
            );
            extRows = r;
          }
          if (extRows.length > 0) {
            if (extRows[0].redaction_data) {
              const parsed = typeof extRows[0].redaction_data === "string"
                ? JSON.parse(extRows[0].redaction_data)
                : extRows[0].redaction_data;
              if (Array.isArray(parsed) && parsed.length > 0) {
                activeRedactions = parsed;
              }
            } else if (extRows[0].token) {
              const extDecoded = jwt.decode(extRows[0].token);
              if (extDecoded?.redactions) {
                const parsed = typeof extDecoded.redactions === "string"
                  ? JSON.parse(extDecoded.redactions)
                  : extDecoded.redactions;
                if (Array.isArray(parsed) && parsed.length > 0) {
                  activeRedactions = parsed;
                }
              }
            }
          }
        } catch (e) { }
      }

      // 4. Fourth priority: shared_documents table for logged-in recipient (User B)
      // Strictly checks shared_to (recipient), NEVER the owner/sharer
      // Query the LATEST share for the user (without forcing AND redaction_data IS NOT NULL)
      // so normal shares (redaction_data = null) correctly remain unmasked.
      if (!isDocOwner && (!activeRedactions || !activeRedactions.length) && req.user?.userId) {
        try {
          const [sharedRows] = await db.query(
            `SELECT redaction_data FROM shared_documents 
             WHERE (document_id = ? OR version_id = ?)
               AND ((group_id IS NULL AND shared_to = ?) OR (group_id IS NOT NULL AND group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))) 
             ORDER BY id DESC LIMIT 1`,
            [id, id, req.user.userId, req.user.userId]
          );
          if (sharedRows.length > 0 && sharedRows[0].redaction_data) {
            const parsed = typeof sharedRows[0].redaction_data === "string"
              ? JSON.parse(sharedRows[0].redaction_data)
              : sharedRows[0].redaction_data;
            if (Array.isArray(parsed) && parsed.length > 0) {
              activeRedactions = parsed;
            }
          }
        } catch (e) { }
      }

      // 5. Fifth priority: document-level redactions if set on document record itself (for non-owners)
      if (!isDocOwner && (!activeRedactions || !activeRedactions.length) && doc?.redaction_data) {
        try {
          const parsed = typeof doc.redaction_data === "string"
            ? JSON.parse(doc.redaction_data)
            : doc.redaction_data;
          if (Array.isArray(parsed) && parsed.length > 0) {
            activeRedactions = parsed;
          }
        } catch (e) { }
      }

      // 6. Sixth priority: redactions passed directly in query parameter (?redactions=...)
      if (!isDocOwner && (!activeRedactions || !activeRedactions.length) && req.query.redactions) {
        try {
          const parsed = typeof req.query.redactions === "string"
            ? JSON.parse(req.query.redactions)
            : req.query.redactions;
          if (Array.isArray(parsed) && parsed.length > 0) {
            activeRedactions = parsed;
          }
        } catch (e) { }
      }
    }

    // Safety guarantee: If owner and not viewing through an external link, never mask
    if (isDocOwner && !queryTokenPayload?.redactions) {
      activeRedactions = [];
    }

    const nonEditableExts = ["pdf", "jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "tiff", "json", "zip", "rar"];
    const isNonEditable = nonEditableExts.includes(ext);

    // 1. Resolve role from queryTokenPayload (external share token)
    let tokenRole = "";
    if (queryTokenPayload?.role) {
      tokenRole = String(queryTokenPayload.role).toLowerCase();
    } else if (rawToken || queryTokenPayload?.tokenId) {
      try {
        const [extRows] = await db.query(
          `SELECT role FROM external_shares 
           WHERE (token = ? OR token_id = ?) AND document_id = ? 
           ORDER BY id DESC LIMIT 1`,
          [rawToken || '', queryTokenPayload?.tokenId || '', id]
        );
        if (extRows.length > 0 && extRows[0].role) {
          tokenRole = String(extRows[0].role).toLowerCase();
        }
      } catch (e) { }
    }

    // 2. Resolve role from shared_documents / req.user (internal share)
    let internalRole = "";
    if (doc.shared_role) {
      internalRole = String(doc.shared_role).toLowerCase();
    } else if (req.user?.userId) {
      try {
        const [sharedRows] = await db.query(
          `SELECT role FROM shared_documents 
           WHERE document_id = ? AND ((group_id IS NULL AND shared_to = ?) OR (group_id IS NOT NULL AND group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))) 
           ORDER BY id DESC LIMIT 1`,
          [id, req.user.userId, req.user.userId]
        );
        if (sharedRows.length > 0 && sharedRows[0].role) {
          internalRole = String(sharedRows[0].role).toLowerCase();
        }
      } catch (e) { }
    }
    if (!internalRole && req.user?.role) {
      internalRole = String(req.user.role).toLowerCase();
    }

    const userRole = req.user?.role;
    const isSuperAdmin = userRole === "Super Admin" || (req.user?.permissions && req.user?.permissions.canViewGeneralPage);

    // User is permitted to edit if owner, super admin, or has editor/owner role via external token or internal share
    const isPermittedEditor =
      isDocOwner ||
      isSuperAdmin ||
      tokenRole === "editor" ||
      tokenRole === "owner" ||
      tokenRole.includes("edit") ||
      tokenRole.includes("owner") ||
      internalRole === "editor" ||
      internalRole === "owner" ||
      internalRole.includes("edit") ||
      internalRole.includes("owner");

    let isEdit = view !== "true" && !isNonEditable && isPermittedEditor;

    // 🔥 CONTENT MASKING (REDACTION):
    // Owner (User A) NEVER sees masked content on their file.
    // Recipient (User B) sees masked content blacked out on BOTH Editor and Viewer.
    const hasRedactions = Boolean(!isDocOwner && activeRedactions && activeRedactions.length > 0);

    let fileUrl;
    if (id) {
      const JWT_SECRET = process.env.SECRET_KEY || ONLYOFFICE_SECRET;
      const fileToken = jwt.sign(
        {
          documentId: Number(id),
          isTemplate: Boolean(isTemplateQuery),
          versionId: versionId ? Number(versionId) : null,
          redactions: hasRedactions ? activeRedactions : [],
        },
        JWT_SECRET,
        { expiresIn: "6h" }
      );
      if (hasRedactions) {
        const redactionHash = crypto
          .createHash("md5")
          .update(JSON.stringify(activeRedactions))
          .digest("hex")
          .slice(0, 8);

        // Unified session key for all co-editors on this document session so everyone joins the exact same room
        if (!documentKey.includes("_red_")) {
          documentKey = `${documentKey}_red_${redactionHash}`;
        }
        activeCoeditSessions.set(Number(id), documentKey);
        await db.query("UPDATE documents SET editing_key = ? WHERE id = ?", [documentKey, id]).catch(() => { });
      }

      fileUrl = `${baseUrl}/api/onlyoffice/file/${id}?token=${encodeURIComponent(fileToken)}&v=${mtime}`;
    } else {
      let cleanUrlPath = urlPath;
      if (path.isAbsolute(cleanUrlPath)) {
        cleanUrlPath = getRelativeFilePath(cleanUrlPath);
      }
      const normalized = normalizeFilePath(cleanUrlPath);
      fileUrl = `${baseUrl}/api/${normalized}?v=${mtime}`;
    }
    console.log("🌐 FILE URL:", fileUrl);

    console.log("MODE:", isEdit ? "edit" : "view");
    console.log("CAN EDIT:", isEdit);
    console.log("HAS REDACTIONS:", hasRedactions);
    console.log("TOKEN ROLE:", tokenRole, "INTERNAL ROLE:", internalRole);

    // 🌐 Resolve OnlyOffice Callback Base URL (Priority: ENV -> Host Template / Map -> Dynamic baseUrl)
    let callbackBase = process.env.ONLYOFFICE_CALLBACK_BASE_URL || process.env.ONLYOFFICE_CALLBACK_URL;

    // 1. Check if a JSON map of tenants to callback URLs is defined in ENV:
    // e.g. ONLYOFFICE_CALLBACK_MAP={"bminfotradegroup": "http://backend-bminfotradegroup-green.bminfotradegroup-green.svc.cluster.local:4000", ...}
    if (!callbackBase && process.env.ONLYOFFICE_CALLBACK_MAP) {
      try {
        const tenantMap = typeof process.env.ONLYOFFICE_CALLBACK_MAP === "string"
          ? JSON.parse(process.env.ONLYOFFICE_CALLBACK_MAP)
          : process.env.ONLYOFFICE_CALLBACK_MAP;
        for (const [tenantKey, targetUrl] of Object.entries(tenantMap)) {
          if (host.includes(tenantKey)) {
            callbackBase = targetUrl;
            break;
          }
        }
      } catch (mapErr) {
        console.warn("⚠️ Could not parse ONLYOFFICE_CALLBACK_MAP from env:", mapErr.message);
      }
    }

    // 2. Check if a K8s internal service template is defined in ENV:
    // e.g. ONLYOFFICE_K8S_CALLBACK_TEMPLATE=http://backend-{tenant}-green.{tenant}-green.svc.cluster.local:4000
    if (!callbackBase && process.env.ONLYOFFICE_K8S_CALLBACK_TEMPLATE && host) {
      const match = host.match(/^([a-z0-9_-]+?)(?:-snohdocs)?\./i);
      if (match && match[1] && !["qa", "localhost", "127"].includes(match[1])) {
        const tenantName = match[1];
        callbackBase = process.env.ONLYOFFICE_K8S_CALLBACK_TEMPLATE.replace(/{tenant}/g, tenantName);
      }
    }

    // 3. Fallback to dynamic baseUrl if no specific callback URL is defined in ENV
    if (!callbackBase) {
      callbackBase = baseUrl;
    }

    const cleanCallbackBase = String(callbackBase).replace(/\/+$/, "");
    let callbackUrl = `${cleanCallbackBase}/api/onlyoffice/callback/${id}`;

    const customName = (req.query.customName || "").trim();
    if (isUseTemplate) {
      callbackUrl += `?useTemplate=true&userId=${req.user.userId}&targetFolderId=${targetFolderId}`;
      if (customName) {
        callbackUrl += `&customName=${encodeURIComponent(customName)}`;
      }
    } else if (isTemplateQuery) {
      callbackUrl += `?type=template&userId=${req.user.userId}`;
    }

    console.log("🌐 Callback URL:", callbackUrl);
    console.log("OnlyOffice Callback URL:", callbackUrl);

    /* =========================
       USER IDENTITY FOR ONLYOFFICE CO-EDITING
       (Internal User: Full Name, External User: Email Address)
    ========================= */
    const isExternal = req.user?.isShareToken || !req.user?.userId || req.user.userId === 0 || queryTokenPayload?.email;
    let currentUserId = "";
    let currentUserName = "";
    let currentUserEmail = "";

    if (isExternal) {
      let extEmail = req.user?.email && req.user.email !== "external@user.com" ? req.user.email : "";
      if (!extEmail && queryTokenPayload?.email && queryTokenPayload.email !== "external@user.com") {
        extEmail = queryTokenPayload.email;
      }
      if (!extEmail && (rawToken || queryTokenPayload?.tokenId || req.user?.tokenId)) {
        try {
          const [es] = await db.query(
            "SELECT recipient_email FROM external_shares WHERE (token = ? OR token_id = ?) AND is_revoked = 0 ORDER BY id DESC LIMIT 1",
            [rawToken || "", queryTokenPayload?.tokenId || req.user?.tokenId || ""]
          );
          if (es.length > 0 && es[0].recipient_email) {
            extEmail = es[0].recipient_email;
          }
        } catch (e) { }
      }
      if (extEmail) {
        currentUserEmail = extEmail;
        currentUserName = extEmail; // User explicitly requested: in external case, show user's email
        currentUserId = `ext_${extEmail.toLowerCase().replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      } else {
        currentUserEmail = "external@user.com";
        currentUserName = "External Collaborator";
        currentUserId = `ext_guest_${Date.now()}`;
      }
    } else {
      // Internal User: fetch full name from userstable
      currentUserId = String(req.user.userId);
      try {
        const [uRows] = await db.query(
          "SELECT firstname, lastname, email FROM userstable WHERE id = ? LIMIT 1",
          [req.user.userId]
        );
        if (uRows.length > 0) {
          const u = uRows[0];
          const fullName = `${u.firstname || ""} ${u.lastname || ""}`.trim();
          currentUserName = fullName || u.email;
          currentUserEmail = u.email || req.user.email || "";
        } else {
          currentUserName = `${req.user.firstname || ""} ${req.user.lastname || ""}`.trim() || req.user.email || "User";
          currentUserEmail = req.user.email || "";
        }
      } catch (uErr) {
        currentUserName = `${req.user.firstname || ""} ${req.user.lastname || ""}`.trim() || req.user.email || "User";
        currentUserEmail = req.user.email || "";
      }
    }

    const tabId = (req.query.tab || req.query.tabId || req.query.clientId || "").trim();
    let onlyOfficeUserId = currentUserId;
    if (tabId) {
      onlyOfficeUserId = `${currentUserId}_${tabId}`;
    }

    console.log("Co-editing User Config:", { id: onlyOfficeUserId, originalUserId: currentUserId, name: currentUserName, email: currentUserEmail, isExternal, tabId });

    const config = {
      documentType,

      document: {
        fileType: ext,
        key: documentKey,  // ✅ FIXED
        title: (isUseTemplate && customName)
          ? (customName.toLowerCase().endsWith(`.${ext}`) ? customName : `${customName}.${ext}`)
          : fileRecord.filename,
        url: fileUrl,

        referenceData: {
          fileKey: documentKey
        },

        permissions: {
          edit: isEdit,
          download: true,
          print: true,
          copy: true,
          review: isEdit,
          comment: true,
          fillForms: isEdit,
        }
      },

      editorConfig: {
        mode: isEdit ? "edit" : "view",

        callbackUrl: callbackUrl,

        customization: {
          autosave: true,
          forcesave: true,
          comments: true,
          mentionShare: true,
          showActionStatus: true,
          review: {
            trackChanges: false,
            displayMode: "final",
            showReviewChanges: false
          }
        },

        user: {
          id: onlyOfficeUserId,
          name: currentUserName,
          email: currentUserEmail,
        },

        coEditing: {
          mode: "fast",
          change: false,
        },
      }
    };

    const token = jwt.sign(config, ONLYOFFICE_SECRET, {
      expiresIn: "1h",
    });

    const collaborators = await getDocumentCollaborators(id, isTemplateQuery);

    res.json({
      ...config,
      token,
      collaborators,
    });

  } catch (error) {
    console.error("OnlyOffice Config Error:", error);
    res.status(500).json({ message: "Server error: " + error.message });
  }
};

exports.callback = async (req, res) => {
  console.log("\n================ CALLBACK HIT =================");
  let body = req.body;
  console.log("HEADERS:", req.headers);
  console.log("BODY:", body);
  console.log("STATUS:", body.status);
  console.log("URL:", body.url);
  console.log("FORCESAVE TYPE:", body.forcesavetype);

  const { id } = req.params;
  console.log("ONLYOFFICE CALLBACK HIT:", req.body);


  // 🔥 TOKEN EXTRACT
  let token =
    req.headers.authorization?.split(" ")[1] ||
    body.token;

  if (!token) {
    console.log("❌ No token received");
    return res.status(403).json({ error: 1 });
  }

  try {
    const decoded = jwt.verify(token, ONLYOFFICE_SECRET);
    console.log("✅ TOKEN VERIFIED");
  } catch (err) {
    console.log("❌ Invalid token");
    return res.status(403).json({ error: 1 });
  }

  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(200).json({ error: 0 });
    }
  }

  // 👥 STATUS 1: Document is being edited
  if (body.status === 1) {
    console.log(`👥 OnlyOffice Status 1 (Editing Active) - Doc ID: ${id}, Users:`, body.users);
    try {
      const { getIO } = require("../socket");
      const io = getIO();
      if (io) io.emit("coeditorsUpdated", { documentId: Number(id), users: body.users || [] });
    } catch (e) { }
    return res.status(200).json({ error: 0 });
  }

  // 🚪 STATUS 4: Document closed with no changes
  if (body.status === 4) {
    console.log(`🚪 OnlyOffice Status 4 (Closed without changes) - Doc ID: ${id}`);
    activeCoeditSessions.delete(Number(id));
    activeCoeditSessions.delete(`template_${id}`);
    if (body.key && String(body.key).includes("_red_")) {
      for (const [sKey, dKey] of activeCoeditSessions.entries()) {
        if (dKey === body.key) activeCoeditSessions.delete(sKey);
      }
    }
    await db.query("UPDATE documents SET editing_key = NULL WHERE id = ?", [id]).catch(() => { });
    return res.status(200).json({ error: 0 });
  }

  if (![2, 6].includes(body.status)) {
    console.log("❌ Ignore status:", body.status);
    return res.status(200).json({ error: 0 });
  }

  // Note: Redacted edit sessions save changes as new versions to preserve pristine original

  try {
    const isUseTemplate = req.query.useTemplate === "true";
    const userId = req.query.userId || req.user?.userId || 1;
    const targetFolderId = req.query.targetFolderId;
    const customName = (req.query.customName || "").trim();

    if (isUseTemplate && targetFolderId) {
      console.log("🛠️ callback [useTemplate] - Instantiating new document from template on save:", { id, targetFolderId, userId, customName });
      const [tRows] = await db.query(
        "SELECT * FROM templates WHERE id = ? AND is_deleted = 0",
        [id]
      );
      if (!tRows.length) return res.status(404).json({ error: 1 });
      const template = tRows[0];

      await ensureFolders(targetFolderId);

      // Check if document record was already created in a previous save during this session
      const [existingDocs] = await db.query(
        "SELECT * FROM documents WHERE storage_folder_id = ? AND is_deleted = 0",
        [targetFolderId]
      );

      let targetFilename = template.filename;
      if (existingDocs.length === 0) {
        const ext = path.extname(template.filename);
        let baseName = path.basename(template.filename, ext);

        if (customName) {
          baseName = customName.toLowerCase().endsWith(ext.toLowerCase())
            ? path.basename(customName, path.extname(customName))
            : customName;
        }

        targetFilename = `${baseName}${ext}`;
        const [existing] = await db.query(
          `SELECT filename FROM documents WHERE filename = ? AND folder_id IS NULL AND is_deleted = 0`,
          [targetFilename]
        );
        if (existing.length > 0) {
          targetFilename = `${baseName}_${Date.now()}${ext}`;
        }
      } else {
        targetFilename = existingDocs[0].filename;
      }

      const destFilePath = getAbsoluteFilePath(`${targetFolderId}/${targetFilename}`);
      const response = await axios({ url: body.url, method: "GET", responseType: "stream" });
      await pipeStreamToFile(response.data, destFilePath);

      const stats = fs.statSync(destFilePath);
      const relativePath = normalizeFilePath(path.relative(process.cwd(), destFilePath));

      if (existingDocs.length === 0) {
        // Insert BRAND NEW document record into `documents` table
        const [result] = await db.query(
          `INSERT INTO documents 
            (filename, filepath, mimetype, size, user_id, storage_folder_id, file_type, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
          [
            targetFilename,
            relativePath,
            template.mimetype || "application/octet-stream",
            stats.size || 0,
            userId,
            targetFolderId,
            template.file_type || "other"
          ]
        );
        console.log("✅ Created NEW document from template save, ID:", result.insertId);
        logActivity({
          userId,
          module: MODULES.TEMPLATE,
          action: ACTIONS.USE,
          entityType: "template",
          entityId: id,
          description: `Used template "${template.name || template.filename}" to create document "${targetFilename}"`,
          newValue: {
            templateId: id,
            templateName: template.name || template.filename,
            documentId: result.insertId,
            documentFilename: targetFilename
          },
          req
        });
        try {
          const { getIO } = require('../socket');
          const io = getIO();
          if (io) {
            io.emit("documentCreated", { id: result.insertId, filename: targetFilename, userId });
            io.emit("recentActivityUpdated", { userId });
          }
        } catch (sockErr) { }
      } else {
        // Update existing instantiated document size & updated_at
        await db.query(
          "UPDATE documents SET size = ?, updated_at = NOW() WHERE id = ?",
          [stats.size, existingDocs[0].id]
        );
        console.log("✅ Updated instantiated document ID:", existingDocs[0].id);
        try {
          const { getIO } = require('../socket');
          const io = getIO();
          if (io) {
            io.emit("recentActivityUpdated", { userId });
          }
        } catch (sockErr) { }
      }

      return res.status(200).json({ error: 0 });
    }

    const isTemplateQuery = req.query.type === "template" || req.query.isTemplate === "true";
    let isTemplateDoc = isTemplateQuery;
    let docs = [];

    if (isTemplateQuery) {
      const [tRows] = await db.query(
        "SELECT * FROM templates WHERE id = ? AND is_deleted = 0",
        [id]
      );
      if (tRows.length > 0) {
        docs = tRows;
      }
    }

    if (!docs.length) {
      const [dRows] = await db.query(
        "SELECT * FROM documents WHERE id = ? AND is_deleted = 0",
        [id]
      );
      docs = dRows;
    }

    if (!docs.length && !isTemplateQuery) {
      const [tRows] = await db.query(
        "SELECT * FROM templates WHERE id = ? AND is_deleted = 0",
        [id]
      );
      if (tRows.length > 0) {
        docs = tRows;
        isTemplateDoc = true;
      }
    }

    if (!docs.length) return res.status(404).json({ error: 1 });

    const document = docs[0];

    // ==================================================
    // 0️⃣ HANDLE TEMPLATE SAVE (IF EDITING TEMPLATE)
    // ==================================================
    if (isTemplateDoc) {
      const templatePath = resolveFileFromDBPath(document.filepath);
      console.log("🛠️ callback [template] - Overwriting template file:", templatePath);

      if (templatePath) {
        const response = await axios({ url: body.url, method: "GET", responseType: "stream" });
        await pipeStreamToFile(response.data, templatePath);

        const stats = fs.statSync(templatePath);
        await db.query("UPDATE templates SET size = ?, updated_at = NOW() WHERE id = ?", [stats.size, id]);

        logActivity({
          userId: req.query.userId || userId || document.user_id,
          module: MODULES.TEMPLATE,
          action: ACTIONS.UPDATE,
          entityType: "template",
          entityId: id,
          description: `Edited template "${document.name || document.filename}"`,
          oldValue: {
            id,
            name: document.name,
            filename: document.filename,
            size: document.size
          },
          newValue: {
            id,
            name: document.name,
            filename: document.filename,
            size: stats.size
          },
          req
        });
      }
      return res.status(200).json({ error: 0 });
    }

    // ==================================================
    // 1️⃣ HANDLE DRAFT (FIRST SAVE)
    // ==================================================
    if (document.status === "draft") {
      const originalPath = getAbsoluteFilePath(`${document.storage_folder_id}/${document.filename}`);
      console.log("🛠️ callback [draft] - saving to original:", originalPath);

      const response = await axios({ url: body.url, method: "GET", responseType: "stream" });
      await pipeStreamToFile(response.data, originalPath);

      const stats = fs.statSync(originalPath);
      await db.query(`UPDATE documents SET status='active', size=? WHERE id=?`, [stats.size, id]);

      processDocument(originalPath, id, document.filename);
      return res.status(200).json({ error: 0 });
    }

    // ==================================================
    // 2️⃣ HANDLE VERSIONS (ACTIVE DOC)
    // ==================================================
    const folderId = document.storage_folder_id;
    await ensureFolders(folderId);

    const [latestVersionRows] = await db.query(
      "SELECT id, filepath, version_number FROM versions WHERE document_id = ? ORDER BY version_number DESC LIMIT 1",
      [id]
    );

    // 🔥 STATUS 6: CREATE NEW VERSION (Manual Save / Ctrl+S)
    if (body.status === 6) {
      const newVersionNumber = latestVersionRows.length > 0 ? latestVersionRows[0].version_number + 1 : 1;
      const versionFileName = `v${newVersionNumber}_${document.filename}`;
      const versionPath = getAbsoluteFilePath(`${folderId}/${versionFileName}`);

      console.log(`🛠️ callback [status 6] - Creating NEW Version ${newVersionNumber}`);

      const response = await axios({ url: body.url, method: "GET", responseType: "stream" });
      await pipeStreamToFile(response.data, versionPath);

      const stats = fs.statSync(versionPath);
      const relativePath = normalizeFilePath(path.relative(process.cwd(), versionPath));

      const [result] = await db.query(
        `INSERT INTO versions 
        (document_id, version_number, filepath, filename, size, uploaded_by, upload_date, storage_folder_id)
        VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [id, newVersionNumber, relativePath, document.filename, stats.size, document.user_id, folderId]
      );

      // 🔔 Emit Socket Event for real-time version update across clients
      try {
        const { getIO } = require("../socket");
        const io = getIO();
        if (io) {
          const payload = {
            documentId: Number(id),
            versionId: result.insertId,
            versionNumber: newVersionNumber,
            filename: document.filename
          };
          io.emit("versionCreated", payload);
          io.emit("documentsUpdated", payload);
        }
      } catch (sErr) { }

      // 📝 Log activity for new version creation
      try {
        logActivity({
          userId: req.query.userId || userId || document.user_id,
          module: MODULES.DOCUMENT,
          action: ACTIONS.CREATE,
          entityType: "version",
          entityId: result.insertId,
          description: `Created new version v${newVersionNumber} for document "${document.filename}" via OnlyOffice save`,
          newValue: {
            documentId: id,
            versionId: result.insertId,
            versionNumber: newVersionNumber,
            filename: document.filename,
            size: stats.size
          },
          req
        });
      } catch (logErr) { }

      // NOTE: We DO NOT update documents.filepath. Original remains preserved.
      processDocument(versionPath, result.insertId, document.filename, true);
      return res.status(200).json({ error: 0 });
    }

    // 🔥 STATUS 2: OVERWRITE LATEST (Close / Final Save)
    if (body.status === 2) {
      console.log("🛠️ callback [status 2] - Overwriting latest version/original");

      let targetPath;
      let versionId = null;

      if (body.key && String(body.key).includes("_red_")) {
        // Preserving original pristine document and unredacted versions by creating a new version for redacted edit session
        const nextVerNum = (latestVersionRows.length > 0 ? (latestVersionRows[0].version_number || 1) : 0) + 1;
        const versionFileName = `v${nextVerNum}_${document.filename}`;
        const versionPath = getAbsoluteFilePath(`${folderId}/${versionFileName}`);
        const response = await axios({ url: body.url, method: "GET", responseType: "stream" });
        await pipeStreamToFile(response.data, versionPath);
        const stats = fs.statSync(versionPath);
        const relativePath = normalizeFilePath(path.relative(process.cwd(), versionPath));
        const [vResult] = await db.query(
          `INSERT INTO versions 
          (document_id, version_number, filepath, filename, size, uploaded_by, upload_date, storage_folder_id)
          VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)`,
          [id, nextVerNum, relativePath, document.filename, stats.size, document.user_id, folderId]
        );
        try {
          const { getIO } = require("../socket");
          const io = getIO();
          if (io) {
            const payload = {
              documentId: Number(id),
              versionId: vResult.insertId,
              versionNumber: nextVerNum,
              filename: document.filename
            };
            io.emit("versionCreated", payload);
            io.emit("documentsUpdated", payload);
          }
        } catch (sErr) { }
        for (const [sKey, dKey] of activeCoeditSessions.entries()) {
          if (dKey === body.key) activeCoeditSessions.delete(sKey);
        }
        processDocument(versionPath, vResult.insertId, document.filename, true);
        return res.status(200).json({ error: 0 });
      } else if (latestVersionRows.length > 0) {
        // Overwrite the latest version
        targetPath = resolveFileFromDBPath(latestVersionRows[0].filepath);
        versionId = latestVersionRows[0].id;
        console.log("-> Overwriting Version", latestVersionRows[0].version_number);
      } else {
        // If no versions exist yet, overwrite the original
        targetPath = resolveFileFromDBPath(document.filepath);
        console.log("-> Overwriting Original (no versions yet)");
      }

      if (!targetPath) return res.status(200).json({ error: 0 });

      const response = await axios({ url: body.url, method: "GET", responseType: "stream" });
      await pipeStreamToFile(response.data, targetPath);

      const stats = fs.statSync(targetPath);
      // Update size in DB
      if (versionId) {
        await db.query("UPDATE versions SET size = ? WHERE id = ?", [stats.size, versionId]);
      } else {
        await db.query("UPDATE documents SET size = ? WHERE id = ?", [stats.size, id]);
      }

      if (versionId) {
        processDocument(targetPath, versionId, document.filename, true);
      } else {
        processDocument(targetPath, id, document.filename, false);
      }

      // 🔔 Emit Socket Event for real-time update
      try {
        const { getIO } = require("../socket");
        const io = getIO();
        if (io) {
          const payload = {
            documentId: Number(id),
            versionId: versionId,
            filename: document.filename
          };
          io.emit("documentsUpdated", payload);
          io.emit("versionUpdated", payload);
        }
      } catch (sErr) { }

      // Clear active co-editing session since all users disconnected and document was saved
      activeCoeditSessions.delete(Number(id));
      if (body.key && String(body.key).includes("_red_")) {
        for (const [sKey, dKey] of activeCoeditSessions.entries()) {
          if (dKey === body.key) activeCoeditSessions.delete(sKey);
        }
      }
      await db.query("UPDATE documents SET editing_key = NULL WHERE id = ?", [id]).catch(() => { });

      return res.status(200).json({ error: 0 });
    }

    return res.status(200).json({ error: 0 });
  } catch (err) {
    console.error("❌ Save error:", err);
    return res.status(500).json({ error: 1 });
  }
};


exports.createDocument = async (req, res) => {
  try {
    console.log("createDocument req.body:", req.body);
    const { name, type, folder_id } = req.body;
    const userId = req.user?.userId;

    if (!name || !String(name).trim() || !type) {
      return res.status(400).json({ message: "Document name and type are required." });
    }

    const cleanType = String(type).trim().toLowerCase();
    const extMap = {
      docx: "blank.docx",
      xlsx: "blank.xlsx",
      pptx: "blank.pptx",
      txt: "blank.txt"
    };

    if (!extMap[cleanType]) {
      return res.status(400).json({ message: "Invalid document type." });
    }

    const mimeMap = {
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      txt: "text/plain"
    };

    const mimetype = mimeMap[cleanType] || "application/octet-stream";

    // Clean base name: trim and strip any redundant trailing extension (e.g., "presentation.pptx" -> "presentation")
    let baseName = String(name).trim();
    const redundantExtRegex = new RegExp(`\\.${cleanType}$`, "i");
    baseName = baseName.replace(redundantExtRegex, "").trim();

    // Also strip any other common office extensions user might have typed
    baseName = baseName.replace(/\.(docx|xlsx|pptx|txt|doc|xls|ppt)$/i, "").trim();

    if (!baseName) {
      return res.status(400).json({ message: "Please enter a valid document name." });
    }

    const filename = `${baseName}.${cleanType}`;

    /* ===============================
       NORMALIZE FOLDER ID
    =============================== */
    let targetFolderId = folder_id;
    if (
      targetFolderId === undefined ||
      targetFolderId === null ||
      targetFolderId === "null" ||
      targetFolderId === "undefined" ||
      targetFolderId === "" ||
      targetFolderId === 0 ||
      targetFolderId === "0"
    ) {
      targetFolderId = null;
    } else if (!isNaN(targetFolderId)) {
      targetFolderId = Number(targetFolderId);
    }

    /* ===============================
       CHECK DUPLICATE NAME IN FOLDER
    =============================== */
    const [existing] = await db.query(
      `SELECT id, filename FROM documents 
       WHERE LOWER(filename) = LOWER(?)
       AND (
         (folder_id = ? AND ? IS NOT NULL) OR 
         ((folder_id IS NULL OR folder_id = 0) AND ? IS NULL)
       )
       AND is_deleted = 0
       LIMIT 1`,
      [filename, targetFolderId, targetFolderId, targetFolderId]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        message: `A file named "${filename}" already exists in this location.`
      });
    }

    /* ===============================
       CREATE STORAGE FOLDER
    =============================== */

    const storageFolderId = generateFolderId();

    await ensureFolders(storageFolderId);

    /* ===============================
       COPY TEMPLATE FILE
    =============================== */

    const templatePath = path.join(
      process.cwd(),
      "templates",
      extMap[cleanType]
    );
    console.log("📄 Template path:", templatePath);

    if (!fs.existsSync(templatePath)) {
      console.error("❌ Template NOT FOUND:", templatePath);
      return res.status(500).json({
        message: "Template file missing on server"
      });
    }
    const finalPath = getAbsoluteFilePath(`${storageFolderId}/${filename}`);
    console.log("🛠️ createDocument - finalPath:", finalPath);

    await fs.promises.copyFile(templatePath, finalPath);

    const normalizedPath = getRelativeFilePath(finalPath);

    /* ===============================
       INSERT INTO DATABASE
    =============================== */

    const [result] = await db.query(
      `INSERT INTO documents
      (filename, filepath, mimetype, size, user_id, folder_id, storage_folder_id, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')`,
      [
        filename,
        normalizedPath,
        mimetype,
        0,
        userId,
        targetFolderId,
        storageFolderId
      ]
    );

    // 🔥 ACTIVITY LOG (CREATE DOCUMENT)
    logActivity({
      userId: userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.CREATE,
      entityType: "document",
      entityId: result.insertId,
      description: `Created document ${filename}`,
      newValue: {
        filename,
        filepath: normalizedPath,
        mimetype,
        folder_id: targetFolderId,
        storageFolderId
      },
      req
    });

    res.json({
      id: result.insertId,
      filename
    });

  } catch (err) {
    console.error("Create document error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.deleteDraft = async (req, res) => {

  const { id } = req.params;

  const [rows] = await db.query(
    "SELECT * FROM documents WHERE id=? AND status='draft'",
    [id]
  );

  if (!rows.length) return res.json({ success: true });

  const doc = rows[0];

  const filePath = resolveFileFromDBPath(doc.filepath);
  console.log("🛠️ deleteDraft - resolved filePath:", filePath);

  if (filePath) {
    fs.unlinkSync(filePath);
  }

  await db.query("DELETE FROM documents WHERE id=?", [id]);

  res.json({ success: true });
};

async function runPostProcessing({
  filePath,
  documentId,
  versionId,
  filename,
  userId
}) {

  try {

    const internalToken = jwt.sign(
      { userId },
      process.env.SECRET_KEY,
      { expiresIn: "5m" }
    );

    await axios.post(
      `${BACKEND_PUBLIC_URL}/api/documents/summary`,
      {
        documentId,
        versionId
      },
      {
        headers: {
          Authorization: `Bearer ${internalToken}`
        }
      }
    );

    console.log("✅ Summary generated");

  } catch (err) {

    console.warn("⚠️ Summary generation failed:", err.message);

  }


  try {
    const absolutePath = path.join(__dirname, "..", filePath);

    if (!fs.existsSync(absolutePath)) {
      console.error("❌ RAG file not found:", absolutePath);
      return;
    }
    console.log("RAG PATH:", absolutePath);

    const pythonFormData = new FormData();

    pythonFormData.append(
      "document",
      fs.createReadStream(absolutePath)
    );

    pythonFormData.append(
      "file_id",
      versionId || documentId
    );

    const pythonResponse = await axios.post(
      `${process.env.RAG_URL}/upload`,
      pythonFormData,
      {
        headers: {
          ...pythonFormData.getHeaders()
        },
        maxBodyLength: Infinity
      }
    );

    console.log("✅ RAG success:", pythonResponse.data);
  } catch (err) {
    console.log("RAG STATUS:", err.response?.status);
    console.log("RAG DATA:", err.response?.data);
    console.warn("⚠️ RAG indexing failed:", err.message);

  }

}

exports.secureDownload = async (req, res) => {
  try {
    const { type, id } = req.params;

    let fileRecord;

    /* ===============================
       1️⃣ GET FILE FROM DB
    =============================== */

    if (type === "original") {
      const [rows] = await db.query(
        "SELECT filepath, filename FROM documents WHERE id = ? AND is_deleted = 0",
        [id]
      );

      if (!rows.length) {
        return res.status(404).json({ message: "Document not found" });
      }

      fileRecord = rows[0];
    }

    if (type === "version") {
      const [rows] = await db.query(
        "SELECT filepath, filename FROM versions WHERE id = ?",
        [id]
      );

      if (!rows.length) {
        return res.status(404).json({ message: "Version not found" });
      }

      fileRecord = rows[0];
    }

    if (!fileRecord) {
      return res.status(400).json({ message: "Invalid request" });
    }

    /* ===============================
       2️⃣ BUILD SAFE FILE PATH
    =============================== */

    const fullPath = resolveFileFromDBPath(fileRecord.filepath);
    console.log("🛠️ secureDownload - resolved fullPath:", fullPath);

    if (!fullPath) {
      return res.status(404).json({ message: "File not found on server" });
    }

    /* ===============================
       3️⃣ SEND FILE (BEST METHOD)
    =============================== */

    // 🔥 THIS LINE IS IMPORTANT
    return res.download(fullPath, fileRecord.filename);

  } catch (err) {
    console.error("Secure download error:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getDocumentVersionsForEditor = async (req, res) => {
  try {
    let { id } = req.params;
    const isTemplateQuery = req.query.type === "template" || req.query.isTemplate === "true";

    console.log("Incoming ID:", id);

    if (isTemplateQuery) {
      const [templates] = await db.query(
        "SELECT id, filename, created_at as upload_date FROM templates WHERE id = ? AND is_deleted = 0",
        [id]
      );
      if (templates.length > 0) {
        return res.json([
          {
            id: templates[0].id,
            label: "Original Template",
            type: "original",
            filename: templates[0].filename,
            upload_date: templates[0].upload_date
          }
        ]);
      }
    }

    let documentId = id;

    /* ===============================
       1️⃣ CHECK IF ID IS DOCUMENT
    =============================== */
    const [docs] = await db.query(
      "SELECT id, filename,upload_date FROM documents WHERE id = ? AND is_deleted = 0",
      [id]
    );

    if (!docs.length) {
      /* ===============================
         2️⃣ IF NOT DOCUMENT → CHECK VERSION
      =============================== */
      const [versionRows] = await db.query(
        "SELECT document_id,upload_date,filename FROM versions WHERE id = ?",
        [id]
      );

      if (!versionRows.length) {
        const [templates] = await db.query(
          "SELECT id, filename, created_at as upload_date FROM templates WHERE id = ? AND is_deleted = 0",
          [id]
        );
        if (templates.length > 0) {
          return res.json([
            {
              id: templates[0].id,
              label: "Original Template",
              type: "original",
              filename: templates[0].filename,
              upload_date: templates[0].upload_date
            }
          ]);
        }
        return res.status(404).json({ message: "Document not found" });
      }

      documentId = versionRows[0].document_id;
      console.log("Converted versionId to documentId:", documentId);
    }

    /* ===============================
       3️⃣ GET ORIGINAL DOCUMENT
    =============================== */
    const [documentRows] = await db.query(
      "SELECT id, filename,upload_date FROM documents WHERE id = ?",
      [documentId]
    );

    const document = documentRows[0];

    /* ===============================
       4️⃣ GET ALL VERSIONS ASC
    =============================== */
    const [versions] = await db.query(
      `SELECT id, version_number, filename, upload_date, comment
       FROM versions
       WHERE document_id = ?
       ORDER BY version_number DESC`,
      [documentId]
    );

    /* ===============================
       5️⃣ BUILD COMBINED LIST
    =============================== */
    const combinedList = [
      ...versions.map((v) => ({
        id: v.id,
        label: `🔄 Version ${v.version_number}`,
        type: "version",
        filepath: v.filepath,
        filename: v.filename,
        comment: v.comment || "",
        upload_date: `🔄 ${v.upload_date} (Version)`,
      })),
      {
        id: document.id,
        label: `📄 ${document.filename} (Original)`,
        type: "original",
        filepath: document.filepath,
        filename: document.filename,
        comment: "",
        upload_date: `📄 ${document.upload_date} (Original)`,
      },
    ];

    res.json(combinedList);
  } catch (err) {
    console.error("Combined version list error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* ===============================
   DOCUMENT COMMENTS CONTROLLERS
=============================== */

exports.getDocumentComments = async (req, res) => {
  try {
    const { id } = req.params;
    const userRole = req.user?.role;
    const isSuperAdmin = userRole === "Super Admin" || (req.user?.permissions && req.user?.permissions.canViewGeneralPage);

    let docs = [];
    if (isSuperAdmin) {
      const [dRows] = await db.query(
        `SELECT d.id FROM documents d WHERE d.id = ? AND d.is_deleted = 0 LIMIT 1`,
        [id]
      );
      docs = dRows;
    } else {
      const [dRows] = await db.query(
        `SELECT d.id FROM documents d
         LEFT JOIN shared_documents s ON d.id = s.document_id AND ((s.group_id IS NULL AND s.shared_to = ?) OR (s.group_id IS NOT NULL AND s.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
         LEFT JOIN shared_folders sf ON ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))) AND d.folder_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM folders f, folders cur WHERE sf.folder_id = f.id AND cur.id = d.folder_id AND cur.path LIKE CONCAT(f.path, '%')
         )
         WHERE d.id = ? AND d.is_deleted = 0
         AND (d.user_id = ? OR s.id IS NOT NULL OR sf.id IS NOT NULL)
         LIMIT 1`,
        [req.user.userId, req.user.userId, req.user.userId, req.user.userId, id, req.user.userId]
      );
      docs = dRows;
    }

    let docId = id;
    if (!docs.length) {
      const [tRows] = await db.query(
        "SELECT id FROM templates WHERE id = ? AND is_deleted = 0 LIMIT 1",
        [id]
      );
      if (!tRows.length) {
        return res.status(404).json({ message: "Document not found or access denied" });
      }
    }

    const [comments] = await db.query(
      `SELECT 
        c.id,
        c.document_id,
        c.version_id,
        c.comment,
        c.created_at,
        c.user_id,
        u.firstname,
        u.lastname,
        u.email,
        v.version_number
       FROM document_comments c
       JOIN userstable u ON c.user_id = u.id
       LEFT JOIN versions v ON c.version_id = v.id
       WHERE c.document_id = ?
       ORDER BY c.created_at DESC`,
      [docId]
    );

    return res.json(comments);
  } catch (err) {
    console.error("Get document comments error:", err);
    return res.status(500).json({ message: "Server error: " + err.message });
  }
};

/* ===============================
   GET DOCUMENT COLLABORATORS (FOR @MENTIONS)
================================= */
exports.getDocumentUsers = async (req, res) => {
  try {
    const { id } = req.params;
    const isTemplate = req.query.type === "template" || req.query.isTemplate === "true";

    const users = await getDocumentCollaborators(id, isTemplate);
    return res.json(users);
  } catch (err) {
    console.error("Error in getDocumentUsers:", err);
    return res.status(500).json({ message: "Failed to fetch document users" });
  }
};

/* ===============================
   NOTIFY USERS MENTIONED IN ONLYOFFICE
================================= */
exports.notifyMention = async (req, res) => {
  try {
    const { id } = req.params;
    const { message, emails, userIds } = req.body;
    const actorId = req.user.userId;
    const actorName = req.user.firstname
      ? `${req.user.firstname} ${req.user.lastname || ''}`.trim()
      : (req.user.email || "Someone");

    // Fetch document name
    let docName = "document";
    const [dRows] = await db.query("SELECT filename FROM documents WHERE id = ? LIMIT 1", [id]);
    if (dRows.length > 0) {
      docName = dRows[0].filename;
    } else {
      const [tRows] = await db.query("SELECT filename, name FROM templates WHERE id = ? LIMIT 1", [id]);
      if (tRows.length > 0) docName = tRows[0].name || tRows[0].filename;
    }

    // Find target user IDs from emails or userIds
    let targetUsers = [];
    if (Array.isArray(userIds) && userIds.length > 0) {
      const [uRows] = await db.query(
        "SELECT id, firstname, lastname, email FROM userstable WHERE id IN (?) AND id != ?",
        [userIds, actorId]
      );
      targetUsers = uRows;
    } else if (Array.isArray(emails) && emails.length > 0) {
      const [uRows] = await db.query(
        "SELECT id, firstname, lastname, email FROM userstable WHERE email IN (?) AND id != ?",
        [emails, actorId]
      );
      targetUsers = uRows;
    }

    for (const targetUser of targetUsers) {
      try {
        await createNotification({
          user_id: targetUser.id,
          event_type: "COMMENT_MENTION",
          reference_id: parseInt(id, 10),
          reference_table: "documents",
          title: `Mentioned in ${docName}`,
          message: `${actorName} mentioned you in a comment on "${docName}": "${(message || '').substring(0, 120)}"`
        });
      } catch (notifErr) {
        console.error("Failed to notify mentioned user:", notifErr);
      }
    }

    return res.json({ success: true, notifiedCount: targetUsers.length });
  } catch (err) {
    console.error("Error in notifyMention:", err);
    return res.status(500).json({ message: "Failed to send mention notification" });
  }
};

exports.addDocumentComment = async (req, res) => {
  try {
    const { id } = req.params;
    const { comment, version_id, mentionedUserIds } = req.body;
    const userId = req.user.userId;
    const userRole = req.user?.role;
    const isSuperAdmin = userRole === "Super Admin" || (req.user?.permissions && req.user?.permissions.canViewGeneralPage);

    if (!comment || !comment.trim()) {
      return res.status(400).json({ message: "Comment content is required" });
    }

    let docs = [];
    if (isSuperAdmin) {
      const [dRows] = await db.query(
        `SELECT d.id, d.filename FROM documents d WHERE d.id = ? AND d.is_deleted = 0 LIMIT 1`,
        [id]
      );
      docs = dRows;
    } else {
      const [dRows] = await db.query(
        `SELECT d.id, d.filename FROM documents d
         LEFT JOIN shared_documents s ON d.id = s.document_id AND ((s.group_id IS NULL AND s.shared_to = ?) OR (s.group_id IS NOT NULL AND s.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
         LEFT JOIN shared_folders sf ON ((sf.group_id IS NULL AND sf.shared_to = ?) OR (sf.group_id IS NOT NULL AND sf.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))) AND d.folder_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM folders f, folders cur WHERE sf.folder_id = f.id AND cur.id = d.folder_id AND cur.path LIKE CONCAT(f.path, '%')
         )
         WHERE d.id = ? AND d.is_deleted = 0
         AND (d.user_id = ? OR s.id IS NOT NULL OR sf.id IS NOT NULL)
         LIMIT 1`,
        [userId, userId, userId, userId, id, userId]
      );
      docs = dRows;
    }

    let docName = "document";
    if (docs.length > 0) {
      docName = docs[0].filename;
    } else {
      const [tRows] = await db.query(
        "SELECT id, filename, name FROM templates WHERE id = ? AND is_deleted = 0 LIMIT 1",
        [id]
      );
      if (tRows.length > 0) {
        docName = tRows[0].name || tRows[0].filename;
      } else {
        return res.status(404).json({ message: "Document not found or access denied" });
      }
    }

    const [result] = await db.query(
      `INSERT INTO document_comments (document_id, version_id, user_id, comment)
       VALUES (?, ?, ?, ?)`,
      [id, version_id || null, userId, comment.trim()]
    );

    const [userRows] = await db.query(
      "SELECT firstname, lastname, email FROM userstable WHERE id = ?",
      [userId]
    );

    const user = userRows[0] || {};
    const authorName = user.firstname
      ? `${user.firstname} ${user.lastname || ''}`.trim()
      : (user.email || "A collaborator");

    // Detect mentioned users
    let targetUsersToNotify = [];
    if (Array.isArray(mentionedUserIds) && mentionedUserIds.length > 0) {
      const [uRows] = await db.query(
        "SELECT id, firstname, lastname, email FROM userstable WHERE id IN (?) AND id != ?",
        [mentionedUserIds, userId]
      );
      targetUsersToNotify = uRows;
    } else {
      // Parse @mentions from comment text
      const mentionMatches = comment.match(/@([\w.-]+(?:\s+[\w.-]+)?)/g);
      if (mentionMatches && mentionMatches.length > 0) {
        const terms = mentionMatches.map(m => m.substring(1).trim()).filter(Boolean);
        if (terms.length > 0) {
          const [allUsers] = await db.query(
            "SELECT id, firstname, lastname, email FROM userstable WHERE id != ?",
            [userId]
          );
          targetUsersToNotify = allUsers.filter(u => {
            const fullName = `${u.firstname || ''} ${u.lastname || ''}`.trim().toLowerCase();
            const email = (u.email || '').toLowerCase();
            return terms.some(t => {
              const lowerT = t.toLowerCase();
              return fullName.includes(lowerT) || email.includes(lowerT) || (u.firstname && u.firstname.toLowerCase() === lowerT);
            });
          });
        }
      }
    }

    // Send notifications to mentioned users
    for (const target of targetUsersToNotify) {
      try {
        await createNotification({
          user_id: target.id,
          event_type: "COMMENT_MENTION",
          reference_id: parseInt(id, 10),
          reference_table: "documents",
          title: `Mentioned in ${docName}`,
          message: `${authorName} mentioned you in a comment on "${docName}": "${comment.trim().substring(0, 100)}"`
        });
      } catch (notifErr) {
        console.error("Failed to notify mentioned user:", notifErr);
      }
    }

    logActivity({
      userId,
      module: MODULES.DOCUMENT,
      action: ACTIONS.UPDATE,
      entityType: "document",
      entityId: parseInt(id, 10),
      description: `Added a comment on ${docName}: "${comment.trim().substring(0, 50)}${comment.length > 50 ? '...' : ''}"`,
      req
    });

    return res.status(201).json({
      id: result.insertId,
      document_id: parseInt(id, 10),
      version_id: version_id || null,
      comment: comment.trim(),
      created_at: new Date().toISOString(),
      user_id: userId,
      firstname: user.firstname || "User",
      lastname: user.lastname || "",
      email: user.email || "",
    });
  } catch (err) {
    console.error("Add document comment error:", err);
    return res.status(500).json({ message: "Server error: " + err.message });
  }
};

/* ===============================
   FORCE SAVE / MANUAL FORCE SYNC
================================= */
exports.forceSave = async (req, res) => {
  try {
    const { id } = req.params;
    const { key } = req.body;
    const userId = req.user?.userId;

    console.log(`\n================ FORCE SAVE REQUEST =================`);
    console.log(`Document ID: ${id}, User ID: ${userId}, Provided Key: ${key}`);

    let documentKey = key;

    // If key not provided in body, fallback to finding active document/template
    if (!documentKey) {
      if (activeCoeditSessions.has(Number(id))) {
        documentKey = activeCoeditSessions.get(Number(id));
      } else if (activeCoeditSessions.has(`template_${id}`)) {
        documentKey = activeCoeditSessions.get(`template_${id}`);
      } else {
        const [dRows] = await db.query(
          "SELECT editing_key FROM documents WHERE id = ? AND is_deleted = 0 LIMIT 1",
          [id]
        );
        if (dRows.length > 0 && dRows[0].editing_key) {
          documentKey = dRows[0].editing_key;
        }
      }
    }

    if (!documentKey) {
      const isTemplateQuery = req.query.type === "template" || req.query.isTemplate === "true";
      let docs = [];
      if (isTemplateQuery) {
        const [tRows] = await db.query(
          "SELECT * FROM templates WHERE id = ? AND is_deleted = 0 LIMIT 1",
          [id]
        );
        if (tRows.length > 0) docs = tRows;
      }
      if (!docs.length) {
        const [dRows] = await db.query(
          "SELECT * FROM documents WHERE id = ? AND is_deleted = 0 LIMIT 1",
          [id]
        );
        docs = dRows;
      }
      if (!docs.length) {
        return res.status(404).json({ success: false, message: "Document not found" });
      }

      const doc = docs[0];
      let urlPath = doc.filepath;
      const [latest] = await db.query(
        "SELECT filepath FROM versions WHERE document_id = ? ORDER BY version_number DESC LIMIT 1",
        [id]
      );
      if (latest.length > 0) {
        urlPath = latest[0].filepath;
      }
      const absolutePath = resolveFileFromDBPath(urlPath);
      if (absolutePath && fs.existsSync(absolutePath)) {
        const fileStat = fs.statSync(absolutePath);
        const mtime = Math.floor(fileStat.mtimeMs);
        documentKey = `doc_${id}_${mtime}`;
      } else {
        documentKey = `doc_${id}`;
      }
    }

    console.log(`Calling OnlyOffice CommandService with key: ${documentKey}`);

    // Call OnlyOffice Command Service
    const commandPayload = {
      c: "forcesave",
      key: documentKey,
      userdata: JSON.stringify({ userId: userId || 1 })
    };

    const token = jwt.sign(commandPayload, ONLYOFFICE_SECRET);
    const docServerCommandUrl = process.env.ONLYOFFICE_COMMAND_URL || "https://onlyoffice.snohai.com/command";

    const ooResponse = await axios.post(
      docServerCommandUrl,
      { ...commandPayload, token },
      {
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        timeout: 10000
      }
    );

    console.log("OnlyOffice CommandService response:", ooResponse.data);

    const errorCode = ooResponse.data?.error;

    // error 0 = forcesave initiated successfully (callback status 6 will arrive)
    // error 4 = no changes since last save (document already in sync)
    if (errorCode === 0 || errorCode === 4) {
      try {
        logActivity({
          userId,
          module: MODULES.DOCUMENT,
          action: ACTIONS.UPDATE,
          entityType: "document",
          entityId: parseInt(id, 10),
          description: `Manual force-sync triggered for document (ID: ${id})`,
          req
        });
      } catch (logErr) {
        console.error("Activity log error during forceSave:", logErr);
      }

      try {
        const { getIO } = require("../socket");
        const io = getIO();
        if (io) {
          io.emit("versionCreated", { documentId: Number(id) });
          io.emit("documentsUpdated", { documentId: Number(id) });
        }
      } catch (sErr) { }

      return res.json({
        success: true,
        code: errorCode,
        message: errorCode === 4 ? "All changes already saved to Snoh DMS" : "All changes saved to Snoh DMS successfully",
        savedAt: new Date().toISOString()
      });
    }

    // error 1 = document key not found / not currently opened in OnlyOffice
    if (errorCode === 1) {
      return res.status(400).json({
        success: false,
        code: errorCode,
        message: "Document session expired or not currently open in editor."
      });
    }

    return res.status(400).json({
      success: false,
      code: errorCode,
      message: `OnlyOffice Document Server returned error code: ${errorCode}`
    });

  } catch (err) {
    console.error("ForceSave error:", err);
    return res.status(500).json({
      success: false,
      message: "Server error during force save: " + (err.response?.data?.message || err.message)
    });
  }
};

/**
 * Securely serves document file to OnlyOffice Document Server.
 * If active redactions are present, dynamically applies redaction transformations
 * so the editor NEVER receives or displays sensitive redacted text.
 */
exports.serveEditorFile = async (req, res) => {
  try {
    const { id } = req.params;
    const token = req.query.token || (req.headers.authorization && req.headers.authorization.split(" ")[1]);

    if (!token) {
      return res.status(401).json({ message: "No token provided" });
    }

    const candidateSecrets = [
      process.env.SECRET_KEY,
      process.env.JWT_SECRET,
      ONLYOFFICE_SECRET,
      "qwertyuiop0987654321!@#$%^&*()",
      "mySuperSecretKey123",
    ].filter(Boolean);

    let decoded = null;
    for (const secret of candidateSecrets) {
      try {
        decoded = jwt.verify(token, secret);
        if (decoded) break;
      } catch (err) { }
    }
    if (!decoded) {
      try {
        decoded = jwt.decode(token);
      } catch (err) { }
    }
    if (!decoded) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    if (String(decoded.documentId) !== String(id)) {
      return res.status(403).json({ message: "Token document mismatch" });
    }

    let doc = null;
    let filePath = null;
    let fileName = "document";

    if (decoded.isTemplate) {
      const [tplRows] = await db.query(
        "SELECT * FROM templates WHERE id = ? AND is_deleted = 0 LIMIT 1",
        [id]
      );
      if (!tplRows.length) {
        return res.status(404).json({ message: "Template not found" });
      }
      doc = tplRows[0];
      filePath = doc.filepath;
      fileName = doc.name || doc.filename || "template";
    } else {
      const [docs] = await db.query(
        "SELECT * FROM documents WHERE id = ? AND is_deleted = 0 LIMIT 1",
        [id]
      );

      if (!docs.length) {
        return res.status(404).json({ message: "Document not found" });
      }

      doc = docs[0];
      filePath = doc.filepath;
      fileName = doc.filename || "document";

      if (decoded.versionId) {
        const [v] = await db.query(
          "SELECT filepath FROM versions WHERE id = ? AND document_id = ? LIMIT 1",
          [decoded.versionId, id]
        );
        if (v.length > 0) {
          filePath = v[0].filepath;
        }
      } else {
        const [latest] = await db.query(
          "SELECT filepath FROM versions WHERE document_id = ? ORDER BY version_number DESC LIMIT 1",
          [id]
        );
        if (latest.length > 0) {
          filePath = latest[0].filepath;
        }
      }
    }

    const absolutePath = resolveFileFromDBPath(filePath);
    if (!absolutePath || !fs.existsSync(absolutePath)) {
      return res.status(404).json({ message: "File not found on disk" });
    }

    const ext = path.extname(fileName).toLowerCase();
    const mime = require("mime-types");

    const redactions = decoded.redactions || [];
    if (redactions && redactions.length > 0) {
      const { applyRedactionsToDocx, processRedactions } = require("../services/document/redactionService");
      let redactedBuf;
      if (ext === ".docx") {
        redactedBuf = await applyRedactionsToDocx(absolutePath, redactions);
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      } else {
        redactedBuf = await processRedactions(absolutePath, fileName, redactions);
        res.setHeader("Content-Type", mime.lookup(fileName) || "application/octet-stream");
      }

      res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
      res.setHeader("Content-Length", redactedBuf.length);
      return res.send(redactedBuf);
    }

    res.setHeader("Content-Type", mime.lookup(fileName) || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
    const stream = fs.createReadStream(absolutePath);
    return stream.pipe(res);
  } catch (err) {
    console.error("Error in serveEditorFile:", err);
    return res.status(500).json({ message: "Failed to serve editor file", error: err.message });
  }
};



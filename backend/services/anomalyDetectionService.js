const db = require("../db");
const axios = require("axios");
const { getIO } = require("../socket");
const { sendEmail } = require("./emailService");
const { createNotification } = require("./notificationService");
const { logActivity } = require("../utils/activityLogger");

// In-memory cooldown cache to prevent email/log flooding:
// key: `${userId}_${alertType}`, value: timestamp
const alertCooldowns = new Map();
const COOLDOWN_DURATION_MS = 2 * 60 * 1000; // 2 minutes cooldown per user & trigger type

/**
 * Ensure security_anomaly_alerts table exists safely
 */
async function ensureSecurityAnomalyTable() {
  try {
    await db.query(`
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
    `);
  } catch (err) {
    console.warn("⚠️ [AnomalyService] ensureSecurityAnomalyTable warning:", err.message);
  }
}

// Auto-run ensure table once
ensureSecurityAnomalyTable();

/**
 * Helper to resolve IP address and approximate location
 */
async function resolveLocationFromIp(ip) {
  if (!ip) return "Unknown IP";

  const cleanIp = ip.replace("::ffff:", "").trim();

  if (
    cleanIp === "127.0.0.1" ||
    cleanIp === "::1" ||
    cleanIp.startsWith("192.168.") ||
    cleanIp.startsWith("10.") ||
    cleanIp.startsWith("172.16.") ||
    cleanIp.toLowerCase().includes("localhost")
  ) {
    return "Local / Internal Network";
  }

  try {
    const res = await axios.get(`http://ip-api.com/json/${cleanIp}?fields=status,country,regionName,city,isp`, {
      timeout: 2000
    });
    if (res.data && res.data.status === "success") {
      const parts = [res.data.city, res.data.regionName, res.data.country].filter(Boolean);
      return parts.join(", ") + (res.data.isp ? ` (${res.data.isp})` : "");
    }
  } catch (err) {
    // Graceful fallback
  }

  return `Public Network (${cleanIp})`;
}

/**
 * Fetch all Super Admin recipients for security notifications
 */
async function getSuperAdminRecipients() {
  try {
    const [admins] = await db.query(`
      SELECT DISTINCT u.id, u.email, u.firstname, u.lastname
      FROM userstable u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON r.id = ur.role_id
      WHERE LOWER(TRIM(r.name)) = 'super admin'
    `);

    // Fallback: check if role column exists directly on userstable
    let directAdmins = [];
    try {
      const [direct] = await db.query(`
        SELECT id, email, firstname, lastname 
        FROM userstable 
        WHERE LOWER(TRIM(role)) = 'super admin'
      `);
      directAdmins = direct || [];
    } catch (e) {
      // Column may not exist
    }

    const allAdminUsers = [...admins];
    const adminEmails = new Set(admins.map((a) => a.email).filter(Boolean));

    directAdmins.forEach((da) => {
      if (da.email && !adminEmails.has(da.email)) {
        adminEmails.add(da.email);
        allAdminUsers.push(da);
      }
    });

    if (process.env.ADMIN_EMAIL && process.env.ADMIN_EMAIL.includes("@")) {
      adminEmails.add(process.env.ADMIN_EMAIL.trim());
    }

    return {
      adminUsers: allAdminUsers,
      emails: Array.from(adminEmails)
    };
  } catch (err) {
    console.error("❌ [AnomalyService] getSuperAdminRecipients failed:", err.message);
    const fallbackEmails = process.env.ADMIN_EMAIL ? [process.env.ADMIN_EMAIL] : [];
    return { adminUsers: [], emails: fallbackEmails };
  }
}

/**
 * Helper to fetch user email and name if not already provided
 */
async function resolveUserDetails(userId, fallbackEmail = null, fallbackName = null) {
  let email = fallbackEmail;
  let name = fallbackName;

  if ((!email || !name) && userId) {
    try {
      const [rows] = await db.query(
        "SELECT email, firstname, lastname FROM userstable WHERE id = ?",
        [userId]
      );
      if (rows.length > 0) {
        if (!email) email = rows[0].email;
        if (!name) name = `${rows[0].firstname || ''} ${rows[0].lastname || ''}`.trim() || email;
      }
    } catch (e) {
      console.warn("Could not resolve user details for anomaly alert:", e.message);
    }
  }

  return {
    email: email || "Unknown User",
    name: name || email || "Unknown User"
  };
}

/**
 * Generate formatted HTML Security Email for Admins
 */
function buildSecurityAlertEmailHtml({
  title,
  message,
  userName,
  userEmail,
  alertType,
  severity,
  ipAddress,
  locationInfo,
  extraDetails = []
}) {
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
  const auditUrl = `${frontendUrl}/settings/system-audit`;

  const extraRowsHtml = extraDetails.map(([label, val]) => `
    <tr>
      <td style="padding: 7px 0; color: #64748b; font-weight: 600; width: 140px;">${label}:</td>
      <td style="padding: 7px 0; color: #0f172a; font-weight: 700;">${val}</td>
    </tr>
  `).join("");

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 1px solid #fee2e2; border-radius: 12px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #dc2626 0%, #991b1b 100%); padding: 24px 28px; color: #ffffff;">
        <div style="display: inline-block; padding: 4px 10px; background: rgba(255,255,255,0.2); border-radius: 20px; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; margin-bottom: 8px;">
          SECURITY INCIDENT DETECTED
        </div>
        <h1 style="margin: 0; font-size: 21px; font-weight: 800; line-height: 1.3;">${title}</h1>
        <p style="margin: 6px 0 0 0; font-size: 13.5px; opacity: 0.9;">High-Priority Alert triggered on SnohDocs DMS</p>
      </div>
      
      <div style="padding: 24px 28px; color: #1e293b;">
        <p style="font-size: 14.5px; line-height: 1.6; margin-top: 0; color: #334155;">
          ${message}
        </p>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 18px; margin: 20px 0;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 7px 0; color: #64748b; font-weight: 600; width: 140px;">Target User:</td>
              <td style="padding: 7px 0; color: #0f172a; font-weight: 700;">${userName} (${userEmail})</td>
            </tr>
            <tr>
              <td style="padding: 7px 0; color: #64748b; font-weight: 600;">Incident Type:</td>
              <td style="padding: 7px 0; color: #b91c1c; font-weight: 700;">${alertType}</td>
            </tr>
            <tr>
              <td style="padding: 7px 0; color: #64748b; font-weight: 600;">Severity:</td>
              <td style="padding: 7px 0; color: #dc2626; font-weight: 700;">${severity}</td>
            </tr>
            ${extraRowsHtml}
            <tr>
              <td style="padding: 7px 0; color: #64748b; font-weight: 600;">IP Address:</td>
              <td style="padding: 7px 0; color: #0f172a; font-family: monospace;">${ipAddress || 'Unknown'}</td>
            </tr>
            <tr>
              <td style="padding: 7px 0; color: #64748b; font-weight: 600;">Location / Network:</td>
              <td style="padding: 7px 0; color: #0f172a;">${locationInfo || 'Local / Internal Network'}</td>
            </tr>
            <tr>
              <td style="padding: 7px 0; color: #64748b; font-weight: 600;">Timestamp:</td>
              <td style="padding: 7px 0; color: #0f172a;">${new Date().toUTCString()}</td>
            </tr>
          </table>
        </div>

        <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #f1f5f9; text-align: center;">
          <p style="font-size: 12.5px; color: #64748b; margin-bottom: 12px;">
            Review user details and activity logs in System Audit Trail.
          </p>
          <a href="${auditUrl}" style="display: inline-block; background: #dc2626; color: #ffffff; text-decoration: none; padding: 10px 22px; border-radius: 6px; font-weight: 700; font-size: 13px;">
            Open System Audit Trail →
          </a>
        </div>
      </div>
      
      <div style="background: #f8fafc; padding: 14px 28px; border-top: 1px solid #e2e8f0; font-size: 11.5px; color: #94a3b8; text-align: center;">
        SnohDocs Automated Threat & Anomaly Monitoring System
      </div>
    </div>
  `;
}

/**
 * =======================================================================
 * PHASE 1: Check Rapid Downloads in 1 Minute Window (> 10 files)
 * =======================================================================
 * Jab koi user 1 minute me 10 se upar files download karta hai (e.g. 11, 23, 40 etc.)
 * -> Admin ke pass instant email jayegi
 * -> activity_logs me alag se SECURITY log generate hoga:
 *    "User <email> attempted rapid download: <count> files downloaded within 1 minute"
 */
async function checkRapidDownloadAnomaly({
  userId,
  userEmail = null,
  userName = null,
  documentId = null,
  filename = null,
  req = null
}) {
  if (!userId) return;

  try {
    // 1. Sliding 1-minute window check from activity_logs
    const [dlCountRows] = await db.query(
      `SELECT COUNT(*) as recent_downloads
       FROM activity_logs
       WHERE user_id = ?
         AND module = 'DOCUMENT'
         AND action = 'DOWNLOAD'
         AND created_at >= NOW() - INTERVAL 1 MINUTE`,
      [userId]
    );

    const downloadCountIn1Min = dlCountRows[0]?.recent_downloads || 0;
    const RAPID_THRESHOLD = 10; // > 10 files in 1 minute

    console.log(`⏱️ [AnomalyService] User ${userId} download rate: ${downloadCountIn1Min} files in the last 1 minute (Threshold: >${RAPID_THRESHOLD})`);

    if (downloadCountIn1Min > RAPID_THRESHOLD) {
      // Check cooldown to avoid flooding emails within the burst
      const cooldownKey = `${userId}_RAPID_DOWNLOAD`;
      const now = Date.now();
      const lastAlertTime = alertCooldowns.get(cooldownKey);

      if (lastAlertTime && now - lastAlertTime < COOLDOWN_DURATION_MS) {
        console.log(`⏳ [AnomalyService] Cooldown active for user ${userId} rapid download. Skipping duplicate broadcast.`);
        return;
      }
      alertCooldowns.set(cooldownKey, now);

      // Resolve user details
      const user = await resolveUserDetails(userId, userEmail, userName);
      const clientIp = req?.headers?.["x-forwarded-for"] || req?.ip || "Unknown IP";
      const cleanIp = clientIp.includes(",") ? clientIp.split(",")[0].trim() : clientIp;
      const location = await resolveLocationFromIp(cleanIp);

      const title = "Rapid Document Download Activity Detected";
      const logDescription = `⚠️ Security Alert: User '${user.email}' attempted rapid download: ${downloadCountIn1Min} documents downloaded within 1 minute (limit: >10/min). Possible mass scraping or bulk exfiltration attempt.`;

      // 1. Generate SEPARATE log entry in activity_logs
      await logActivity({
        userId,
        module: "SECURITY",
        action: "RAPID_DOWNLOAD_ALERT",
        entityType: "document",
        entityId: documentId || null,
        description: logDescription,
        newValue: {
          downloadCountIn1Min,
          threshold: RAPID_THRESHOLD,
          timeWindow: "1 minute",
          latestFile: filename,
          ip: cleanIp,
          triggeredAt: new Date().toISOString()
        },
        req
      });

      // 2. Also record in security_anomaly_alerts table
      const [alertInsert] = await db.query(
        `INSERT INTO security_anomaly_alerts 
         (user_id, alert_type, severity, title, message, ip_address, location_info, metadata, status)
         VALUES (?, 'RAPID_DOWNLOAD', 'CRITICAL', ?, ?, ?, ?, ?, 'PENDING')`,
        [
          userId,
          title,
          logDescription,
          cleanIp,
          location,
          JSON.stringify({
            downloadCountIn1Min,
            threshold: RAPID_THRESHOLD,
            timeWindow: "1 minute",
            latestDocumentId: documentId,
            latestFilename: filename
          })
        ]
      );
      const alertId = alertInsert?.insertId || 0;

      // 3. Fetch Super Admin recipients
      const { adminUsers, emails } = await getSuperAdminRecipients();

      // 4. Send Instant High-Priority Email to Super Admins
      if (emails.length > 0) {
        try {
          const emailHtml = buildSecurityAlertEmailHtml({
            title: `🚨 ${title} (>10 files in 1 min)`,
            message: `User <strong>${user.name}</strong> (${user.email}) downloaded <strong>${downloadCountIn1Min} documents</strong> within 1 minute. This exceeds the security limit of 10 documents per minute.`,
            userName: user.name,
            userEmail: user.email,
            alertType: "RAPID_DOWNLOAD_BURST",
            severity: "CRITICAL",
            ipAddress: cleanIp,
            locationInfo: location,
            extraDetails: [
              ["Files Downloaded", `${downloadCountIn1Min} documents`],
              ["Time Window", "1 minute (sliding)"],
              ["Configured Limit", "10 documents / minute"]
            ]
          });

          await sendEmail({
            to: emails,
            subject: `🚨 [SECURITY ALERT] Rapid Document Downloads (${downloadCountIn1Min} files in 1 min) - ${user.email}`,
            html: emailHtml
          });
          console.log(`✅ [AnomalyService] Rapid download email alert sent to: ${emails.join(", ")}`);
        } catch (mailErr) {
          console.error("❌ [AnomalyService] Failed to send rapid download email:", mailErr.message);
        }
      }

      // 5. Emit Real-time Socket Toast & create notification
      try {
        const io = getIO();
        if (io) {
          const socketPayload = {
            id: alertId,
            alertType: "RAPID_DOWNLOAD",
            severity: "CRITICAL",
            title: "Rapid Downloads Detected (>10 files/min)",
            message: `User '${user.email}' downloaded ${downloadCountIn1Min} files in the last 1 minute!`,
            userId,
            userEmail: user.email,
            userName: user.name,
            ipAddress: cleanIp,
            locationInfo: location,
            createdAt: new Date().toISOString()
          };
          io.emit("security_anomaly_alert", socketPayload);
        }
      } catch (sockErr) {
        console.warn("Socket broadcast error:", sockErr.message);
      }

      for (const admin of adminUsers) {
        try {
          await createNotification({
            user_id: admin.id,
            event_type: "SECURITY_ALERT",
            reference_id: alertId,
            reference_table: "security_anomaly_alerts",
            title: `🚨 Rapid Downloads Detected: ${user.email}`,
            message: `User downloaded ${downloadCountIn1Min} documents within 1 minute.`
          });
        } catch (e) {}
      }
    }
  } catch (err) {
    console.error("❌ [AnomalyService] checkRapidDownloadAnomaly error:", err.message);
  }
}

/**
 * =======================================================================
 * PHASE 2: Check Bulk Batch Download (50 to 100+ documents at once)
 * =======================================================================
 * Jab koi user ek sath 50 ya 100 documents bulk download karta hai (e.g. ZIP package)
 * -> Admin ke pass instant email jayegi
 * -> activity_logs me alag se SECURITY log generate hoga:
 *    "User <email> initiated bulk export of <count> documents at once in a single ZIP package"
 */
async function checkBulkBatchDownloadAnomaly({
  userId,
  userEmail = null,
  userName = null,
  totalFilesCount = 0,
  archiveName = null,
  req = null
}) {
  if (!userId || totalFilesCount < 50) return;

  try {
    const cooldownKey = `${userId}_BULK_BATCH`;
    const now = Date.now();
    const lastAlertTime = alertCooldowns.get(cooldownKey);

    if (lastAlertTime && now - lastAlertTime < COOLDOWN_DURATION_MS) {
      console.log(`⏳ [AnomalyService] Cooldown active for user ${userId} bulk batch. Skipping duplicate broadcast.`);
      return;
    }
    alertCooldowns.set(cooldownKey, now);

    const user = await resolveUserDetails(userId, userEmail, userName);
    const clientIp = req?.headers?.["x-forwarded-for"] || req?.ip || "Unknown IP";
    const cleanIp = clientIp.includes(",") ? clientIp.split(",")[0].trim() : clientIp;
    const location = await resolveLocationFromIp(cleanIp);

    const title = "Mass Bulk Document Download Detected (50+ Docs)";
    const logDescription = `🚨 Security Alert: User '${user.email}' initiated bulk export of ${totalFilesCount} documents at once in a single ZIP package. Exceeded single-batch bulk threshold of 50 documents.`;

    // 1. Generate SEPARATE log entry in activity_logs
    await logActivity({
      userId,
      module: "SECURITY",
      action: "BULK_DOWNLOAD_ALERT",
      entityType: "batch",
      entityId: null,
      description: logDescription,
      newValue: {
        batchFilesCount: totalFilesCount,
        threshold: 50,
        archiveName: archiveName || "Download.zip",
        ip: cleanIp,
        triggeredAt: new Date().toISOString()
      },
      req
    });

    // 2. Also record in security_anomaly_alerts table
    const [alertInsert] = await db.query(
      `INSERT INTO security_anomaly_alerts 
       (user_id, alert_type, severity, title, message, ip_address, location_info, metadata, status)
       VALUES (?, 'BULK_DOWNLOAD', 'CRITICAL', ?, ?, ?, ?, ?, 'PENDING')`,
      [
        userId,
        title,
        logDescription,
        cleanIp,
        location,
        JSON.stringify({
          batchFilesCount: totalFilesCount,
          threshold: 50,
          archiveName: archiveName || "Download.zip"
        })
      ]
    );
    const alertId = alertInsert?.insertId || 0;

    // 3. Fetch Super Admin recipients
    const { adminUsers, emails } = await getSuperAdminRecipients();

    // 4. Send Instant High-Priority Email to Super Admins
    if (emails.length > 0) {
      try {
        const emailHtml = buildSecurityAlertEmailHtml({
          title: `🚨 ${title}`,
          message: `User <strong>${user.name}</strong> (${user.email}) initiated a bulk export of <strong>${totalFilesCount} documents at once</strong> in a single ZIP package (${archiveName || 'Download.zip'}). This exceeds the bulk threshold of 50 documents.`,
          userName: user.name,
          userEmail: user.email,
          alertType: "MASS_BULK_DOWNLOAD",
          severity: "CRITICAL",
          ipAddress: cleanIp,
          locationInfo: location,
          extraDetails: [
            ["Batch Size", `${totalFilesCount} documents`],
            ["Batch Package", archiveName || "Download.zip"],
            ["Bulk Threshold", "50+ documents at once"]
          ]
        });

        await sendEmail({
          to: emails,
          subject: `🚨 [SECURITY ALERT] Mass Bulk Export (${totalFilesCount} Documents at once) - ${user.email}`,
          html: emailHtml
        });
        console.log(`✅ [AnomalyService] Bulk batch email alert sent to: ${emails.join(", ")}`);
      } catch (mailErr) {
        console.error("❌ [AnomalyService] Failed to send bulk batch email:", mailErr.message);
      }
    }

    // 5. Emit Real-time Socket Toast & create notification
    try {
      const io = getIO();
      if (io) {
        const socketPayload = {
          id: alertId,
          alertType: "BULK_DOWNLOAD",
          severity: "CRITICAL",
          title: "Mass Bulk Download Alert (50+ Docs)",
          message: `User '${user.email}' downloaded ${totalFilesCount} documents in a single ZIP package!`,
          userId,
          userEmail: user.email,
          userName: user.name,
          ipAddress: cleanIp,
          locationInfo: location,
          createdAt: new Date().toISOString()
        };
        io.emit("security_anomaly_alert", socketPayload);
      }
    } catch (sockErr) {
      console.warn("Socket broadcast error:", sockErr.message);
    }

    for (const admin of adminUsers) {
      try {
        await createNotification({
          user_id: admin.id,
          event_type: "SECURITY_ALERT",
          reference_id: alertId,
          reference_table: "security_anomaly_alerts",
          title: `🚨 Bulk Download Alert: ${user.email}`,
          message: `User initiated bulk export of ${totalFilesCount} documents at once.`
        });
      } catch (e) {}
    }
  } catch (err) {
    console.error("❌ [AnomalyService] checkBulkBatchDownloadAnomaly error:", err.message);
  }
}

/**
 * Universal Wrapper for download checking (Backward Compatibility)
 */
async function checkBulkDownloadAnomaly({
  userId,
  userEmail = null,
  userName = null,
  countAdded = 1,
  documentId = null,
  filename = null,
  req = null
}) {
  if (!userId) return;

  // If a batch download of 50+ files happened at once:
  if (countAdded >= 50) {
    await checkBulkBatchDownloadAnomaly({
      userId,
      userEmail,
      userName,
      totalFilesCount: countAdded,
      archiveName: filename,
      req
    });
  }

  // Always check rapid rate in 1-minute sliding window (> 10 files):
  await checkRapidDownloadAnomaly({
    userId,
    userEmail,
    userName,
    documentId,
    filename,
    req
  });
}

/**
 * Trigger 3: Check Unusual Geolocation / Foreign IP Login
 */
async function checkUnusualLoginAnomaly({
  user,
  req,
  devInfo,
  sessionId = null
}) {
  if (!user || !user.id) return;

  try {
    const userId = user.id;
    const userEmail = user.email;
    const userName = `${user.firstname || ''} ${user.lastname || ''}`.trim() || userEmail;
    const currentIp = devInfo?.ipAddress || req?.headers?.["x-forwarded-for"] || req?.ip || "";
    const cleanCurrentIp = currentIp.includes(",") ? currentIp.split(",")[0].trim() : currentIp;

    const simulatedIp = req?.headers?.["x-simulate-unusual-ip"];
    const effectiveIp = simulatedIp || cleanCurrentIp;

    const [previousSessions] = await db.query(
      `SELECT DISTINCT ip_address 
       FROM user_session_logs 
       WHERE user_id = ? 
         AND logged_in_at >= NOW() - INTERVAL 60 DAY
         AND (session_id != ? OR ? IS NULL)
         AND ip_address IS NOT NULL`,
      [userId, sessionId, sessionId]
    );

    if (previousSessions.length === 0 && !simulatedIp) {
      return;
    }

    const previousIps = previousSessions.map((s) => s.ip_address.trim().toLowerCase());
    const isIpRecognized = previousIps.includes(effectiveIp.toLowerCase());

    if (!isIpRecognized || simulatedIp) {
      const location = await resolveLocationFromIp(effectiveIp);

      console.warn(`🚨 [AnomalyService] Unusual IP login detected for user ${userEmail}: IP ${effectiveIp} (${location})`);

      await dispatchSecurityAlert({
        userId,
        userEmail,
        userName,
        alertType: "UNUSUAL_LOGIN",
        severity: "HIGH",
        title: "Unusual Geolocation / Foreign IP Login Detected",
        message: `User '${userName}' logged in from an unfamiliar IP address: ${effectiveIp} (${location}). This location has not been used in previous sessions.`,
        ipAddress: effectiveIp,
        locationInfo: location,
        metadata: {
          deviceType: devInfo?.deviceType || "Unknown",
          deviceName: devInfo?.deviceName || "Unknown",
          osName: devInfo?.osName || "Unknown",
          browserName: devInfo?.browserName || "Unknown",
          previousKnownIpsCount: previousIps.length
        }
      });
    }
  } catch (err) {
    console.error("❌ [AnomalyService] checkUnusualLoginAnomaly error:", err.message);
  }
}

/**
 * Dispatch Generic Security Alert (Database + Socket Toast + Email + In-App Notification)
 */
async function dispatchSecurityAlert({
  userId,
  userEmail,
  userName,
  alertType,
  severity = "CRITICAL",
  title,
  message,
  ipAddress,
  locationInfo,
  metadata = {}
}) {
  const cooldownKey = `${userId || 'anon'}_${alertType}`;
  const now = Date.now();
  const lastAlertTime = alertCooldowns.get(cooldownKey);

  if (lastAlertTime && now - lastAlertTime < COOLDOWN_DURATION_MS) {
    console.log(`⏳ [AnomalyService] Cooldown active for ${cooldownKey}. Skipping duplicate broadcast.`);
    return null;
  }
  alertCooldowns.set(cooldownKey, now);

  try {
    await ensureSecurityAnomalyTable();

    // 1. Record alert in security_anomaly_alerts table
    const [insertResult] = await db.query(
      `INSERT INTO security_anomaly_alerts 
       (user_id, alert_type, severity, title, message, ip_address, location_info, metadata, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
      [
        userId || null,
        alertType,
        severity,
        title,
        message,
        ipAddress || "Unknown",
        locationInfo || "Unknown",
        JSON.stringify(metadata)
      ]
    );

    const alertId = insertResult.insertId;

    // 2. Fetch Super Admins for notification
    const { adminUsers, emails } = await getSuperAdminRecipients();

    // 3. Emit real-time Socket.io Security Alert Toast
    try {
      const io = getIO();
      if (io) {
        const socketPayload = {
          id: alertId,
          alertType,
          severity,
          title,
          message,
          userId,
          userEmail: userEmail || "Unknown",
          userName: userName || userEmail || "Unknown User",
          ipAddress: ipAddress || "Unknown",
          locationInfo: locationInfo || "Unknown",
          metadata,
          createdAt: new Date().toISOString()
        };

        io.emit("security_anomaly_alert", socketPayload);
        adminUsers.forEach((admin) => {
          io.to(`user_${admin.id}`).emit("security_anomaly_alert", socketPayload);
        });
      }
    } catch (sockErr) {
      console.warn("Socket broadcast error:", sockErr.message);
    }

    // 4. In-App Notification
    for (const admin of adminUsers) {
      try {
        await createNotification({
          user_id: admin.id,
          event_type: "SECURITY_ALERT",
          reference_id: alertId,
          reference_table: "security_anomaly_alerts",
          title: `🚨 ${title}`,
          message: `${message} (User: ${userEmail || 'ID ' + userId})`
        });
      } catch (notifErr) {}
    }

    // 5. Send Email Alert
    if (emails.length > 0) {
      try {
        const emailHtml = buildSecurityAlertEmailHtml({
          title,
          message,
          userName: userName || userEmail,
          userEmail: userEmail || "Unknown",
          alertType,
          severity,
          ipAddress,
          locationInfo
        });

        await sendEmail({
          to: emails,
          subject: `🚨 [SECURITY ALERT] ${title} - SnohDocs`,
          html: emailHtml
        });
        console.log(`✅ [AnomalyService] Security email alert dispatched to ${emails.join(", ")}`);
      } catch (mailErr) {
        console.error("❌ [AnomalyService] Failed to send security email alert:", mailErr.message);
      }
    }

    return alertId;
  } catch (err) {
    console.error("❌ [AnomalyService] dispatchSecurityAlert failed:", err);
    return null;
  }
}

/**
 * Fetch all Security Anomaly Alerts (for API)
 */
async function getSecurityAnomalyAlerts({ limit = 50, status = null } = {}) {
  await ensureSecurityAnomalyTable();

  let query = `
    SELECT 
      sa.*,
      COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) as user_display_name,
      u.email as user_email_address,
      COALESCE(CONCAT(ru.firstname, ' ', ru.lastname), ru.email) as resolved_by_name
    FROM security_anomaly_alerts sa
    LEFT JOIN userstable u ON sa.user_id = u.id
    LEFT JOIN userstable ru ON sa.resolved_by = ru.id
  `;
  const params = [];

  if (status) {
    query += " WHERE sa.status = ?";
    params.push(status);
  }

  query += " ORDER BY sa.created_at DESC LIMIT ?";
  params.push(Number(limit) || 50);

  const [rows] = await db.query(query, params);
  return rows;
}

/**
 * Update Security Anomaly Alert Status
 */
async function updateAnomalyStatus(alertId, newStatus, adminUserId) {
  await ensureSecurityAnomalyTable();

  const [res] = await db.query(
    `UPDATE security_anomaly_alerts 
     SET status = ?, resolved_at = IF(? IN ('RESOLVED', 'DISMISSED'), NOW(), resolved_at), resolved_by = ?
     WHERE id = ?`,
    [newStatus, newStatus, adminUserId, alertId]
  );
  return res.affectedRows > 0;
}

module.exports = {
  checkRapidDownloadAnomaly,
  checkBulkBatchDownloadAnomaly,
  checkBulkDownloadAnomaly,
  checkUnusualLoginAnomaly,
  dispatchSecurityAlert,
  getSecurityAnomalyAlerts,
  updateAnomalyStatus,
  resolveLocationFromIp,
  ensureSecurityAnomalyTable
};

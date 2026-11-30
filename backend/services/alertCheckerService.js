const db = require("../db");
const { createNotification } = require("./notificationService");
const { sendEmail } = require("./emailService");

const formatLocalDate = (d) => {
  if (!d) return "";
  if (typeof d === "string") {
    const match = d.match(/^\d{4}-\d{2}-\d{2}/);
    if (match) return match[0];
  }
  const dateObj = new Date(d);
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const parseDateMidnight = (dateVal) => {
  if (!dateVal) return null;
  if (typeof dateVal === "string") {
    const parts = dateVal.split("T")[0].split("-");
    if (parts.length === 3) {
      return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 0, 0, 0, 0);
    }
  }
  const d = new Date(dateVal);
  d.setHours(0, 0, 0, 0);
  return d;
};

const checkDocumentAlerts = async () => {
  console.log("⏰ Starting Document Alert Timeline checks...");
  const results = { checked: 0, sent: 0, skipped: 0, errors: 0, details: [] };

  try {
    // Fetch all documents with active alert_dates and non-deleted documents
    // If the document has versions, resolve the latest version's filename if available
    const [docs] = await db.query(`
      SELECT d.*, u.email as user_email, u.firstname, u.lastname,
             COALESCE(
               (SELECT v.filename FROM versions v WHERE v.document_id = d.id AND v.is_deleted = 0 ORDER BY v.version_number DESC, v.id DESC LIMIT 1),
               d.filename
             ) AS effective_filename
      FROM documents d
      JOIN userstable u ON d.user_id = u.id
      WHERE d.alert_date IS NOT NULL 
        AND d.is_deleted = 0
    `);

    results.checked = docs.length;
    console.log(`⏰ Found ${docs.length} documents with configured alert dates.`);

    const now = new Date();
    now.setHours(0, 0, 0, 0);

    for (const doc of docs) {
      const alertDate = parseDateMidnight(doc.alert_date);
      if (!alertDate) continue;

      const leadDays = doc.alert_lead_days !== undefined && doc.alert_lead_days !== null ? Number(doc.alert_lead_days) : 0;
      const intervalDays = doc.alert_interval_days ? Number(doc.alert_interval_days) : 1;

      // Calculate the start date of the reminder window
      const reminderStart = new Date(alertDate);
      reminderStart.setDate(reminderStart.getDate() - leadDays);
      reminderStart.setHours(0, 0, 0, 0);

      // Check if current date is inside the reminder window [reminderStart, alertDate]
      if (now.getTime() >= reminderStart.getTime() && now.getTime() <= alertDate.getTime()) {
        let shouldSend = false;

        if (!doc.last_alert_sent_at) {
          shouldSend = true;
        } else {
          const lastSent = parseDateMidnight(doc.last_alert_sent_at);
          const diffTime = Math.abs(now.getTime() - lastSent.getTime());
          const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

          if (diffDays >= intervalDays) {
            shouldSend = true;
          }
        }

        if (shouldSend) {
          const daysLeft = Math.round((alertDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          const dateStr = formatLocalDate(doc.alert_date);
          const docName = doc.effective_filename || doc.filename;
          
          let alertMsg = `Reminder: The document "${docName}" is reaching its alert date (${dateStr}) in ${daysLeft} day${daysLeft === 1 ? "" : "s"}.`;
          if (daysLeft === 0) {
            alertMsg = `Reminder: The document "${docName}" has reached its alert date (${dateStr}) today!`;
          }

          console.log(`⏰ Sending alert for "${docName}" (ID: ${doc.id}) to user ${doc.user_id} (${doc.user_email}). Days left: ${daysLeft}`);

          let inAppSuccess = false;
          let emailSuccess = false;

          // 1. In-app notification
          if (doc.alert_notify_in_app) {
            try {
              await createNotification({
                user_id: doc.user_id,
                event_type: "DOCUMENT_ALERT",
                reference_id: doc.id,
                reference_table: "documents",
                title: "Document Alert",
                message: alertMsg
              });
              inAppSuccess = true;
            } catch (notifErr) {
              console.error(`Failed to send in-app alert for doc ${doc.id}:`, notifErr);
            }
          }

          // 2. Email notification
          if (doc.alert_notify_email && doc.user_email) {
            try {
              const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
              const docUrl = `${frontendUrl}/myfolders?docId=${doc.id}`;

              const htmlContent = `
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
                <div style="display: flex; align-items: center; margin-bottom: 20px;">
                  <div style="width: 40px; height: 40px; border-radius: 10px; background-color: #eff6ff; display: flex; align-items: center; justify-content: center; font-size: 20px; text-align: center; line-height: 40px;">
                    📅
                  </div>
                  <div style="margin-left: 12px;">
                    <h2 style="margin: 0; font-size: 17px; font-weight: 700; color: #1e293b;">Document Alert Notification</h2>
                    <p style="margin: 2px 0 0 0; font-size: 12px; color: #64748b;">SnohDocs Automated Timeline Reminder</p>
                  </div>
                </div>
                
                <div style="background-color: #f8fafc; border-left: 4px solid #3b82f6; padding: 16px; border-radius: 6px; margin-bottom: 20px;">
                  <p style="margin: 0; font-size: 14px; font-weight: 600; color: #1e293b; line-height: 1.5;">
                    ${alertMsg}
                  </p>
                </div>

                <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px;">
                  <tr>
                    <td style="padding: 8px 0; color: #64748b; width: 140px;">Document Name:</td>
                    <td style="padding: 8px 0; color: #0f172a; font-weight: 600;">${docName}</td>
                  </tr>
                  <tr>
                    <td style="padding: 8px 0; color: #64748b;">Configured Alert Date:</td>
                    <td style="padding: 8px 0; color: #0f172a; font-weight: 600;">${dateStr}</td>
                  </tr>
                  <tr>
                    <td style="padding: 8px 0; color: #64748b;">Days Remaining:</td>
                    <td style="padding: 8px 0; color: ${daysLeft <= 3 ? '#dc2626' : '#2563eb'}; font-weight: 700;">
                      ${daysLeft === 0 ? "Today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"}`}
                    </td>
                  </tr>
                </table>

                <div style="text-align: center; margin-bottom: 20px;">
                  <a href="${docUrl}" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-size: 13px; font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                    Open Document in SnohDocs
                  </a>
                </div>

                <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 20px 0;" />
                <p style="margin: 0; font-size: 11px; color: #94a3b8; text-align: center;">
                  This is an automated alert configured for your document in SnohDocs.
                </p>
              </div>
              `;

              await sendEmail({
                to: doc.user_email,
                subject: `[Alert] ${daysLeft === 0 ? "Due Today" : `Due in ${daysLeft}d`}: ${docName}`,
                text: alertMsg,
                html: htmlContent,
              });
              emailSuccess = true;
            } catch (emailErr) {
              console.error(`Failed to send email alert for doc ${doc.id}:`, emailErr);
            }
          }

          // Update last_alert_sent_at to current timestamp
          await db.query(
            "UPDATE documents SET last_alert_sent_at = NOW() WHERE id = ?",
            [doc.id]
          );

          results.sent++;
          results.details.push({
            docId: doc.id,
            filename: docName,
            userEmail: doc.user_email,
            daysLeft,
            inAppSuccess,
            emailSuccess,
          });
        } else {
          results.skipped++;
        }
      } else {
        results.skipped++;
      }
    }
    console.log(`✅ Document Alert Timeline checks completed. Sent: ${results.sent}, Skipped: ${results.skipped}`);
  } catch (err) {
    console.error("❌ Document Alert Timeline check failed:", err);
    results.errors++;
  }

  return results;
};

module.exports = { checkDocumentAlerts };

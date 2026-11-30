const db = require("../../db");

/**
 * Resolves the parent document from documents or versions table,
 * verifying ownership or shared access permissions.
 */
async function resolveDocument(idOrVersionId, fallbackDocId, userId, userRole) {
  const idsToCheck = [];
  if (fallbackDocId) idsToCheck.push(fallbackDocId);
  if (idOrVersionId && !idsToCheck.includes(idOrVersionId)) idsToCheck.push(idOrVersionId);

  // 1. Check direct match in documents table
  for (const candidateId of idsToCheck) {
    if (!candidateId) continue;
    const [rows] = await db.query(
      `SELECT d.* 
       FROM documents d
       WHERE d.id = ? AND d.is_deleted = 0`,
      [candidateId]
    );

    if (rows.length > 0) {
      const doc = rows[0];
      // Check permissions: owner, super admin, or shared
      if (doc.user_id === userId || userRole === "Super Admin") {
        return doc;
      }
      const [sharedRows] = await db.query(
        `SELECT sd.id FROM shared_documents sd
         WHERE sd.document_id = ? 
           AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))`,
        [doc.id, userId, userId]
      );
      if (sharedRows.length > 0) {
        return doc;
      }
    }
  }

  // 2. Check in versions table: idOrVersionId might be a version ID
  for (const candidateVerId of idsToCheck) {
    if (!candidateVerId) continue;
    const [verRows] = await db.query(
      `SELECT v.id AS version_id, v.document_id, v.filename AS version_filename, v.version_number, v.uploaded_by,
              d.*
       FROM versions v
       JOIN documents d ON v.document_id = d.id
       WHERE v.id = ? AND d.is_deleted = 0`,
      [candidateVerId]
    );

    if (verRows.length > 0) {
      const doc = verRows[0];
      // Check permissions: owner of doc, uploader of version, super admin, or shared
      if (doc.user_id === userId || doc.uploaded_by === userId || userRole === "Super Admin") {
        return doc;
      }
      const [sharedRows] = await db.query(
        `SELECT sd.id FROM shared_documents sd
         WHERE sd.document_id = ? 
           AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))`,
        [doc.id, userId, userId]
      );
      if (sharedRows.length > 0) {
        return doc;
      }
    }
  }

  return null;
}

exports.updateAlertSettings = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId;
  const userRole = req.user.role;
  const fallbackDocId = req.query.document_id || req.body?.document_id;
  const {
    alert_date,
    alert_lead_days,
    alert_interval_days,
    alert_notify_in_app,
    alert_notify_email
  } = req.body;

  try {
    const doc = await resolveDocument(id, fallbackDocId, userId, userRole);

    if (!doc) {
      return res.status(404).json({ message: "Document not found or access denied." });
    }

    const alertDateVal = alert_date || null;
    const alertLeadDaysVal = alert_lead_days !== undefined ? Number(alert_lead_days) : 0;
    const alertIntervalDaysVal = alert_interval_days !== undefined ? Number(alert_interval_days) : 1;
    const alertNotifyInAppVal = alert_notify_in_app === false ? 0 : 1;
    const alertNotifyEmailVal = alert_notify_email === false ? 0 : 1;

    await db.query(
      `UPDATE documents 
       SET alert_date = ?, 
           alert_lead_days = ?, 
           alert_interval_days = ?, 
           alert_notify_in_app = ?, 
           alert_notify_email = ?,
           last_alert_sent_at = NULL
       WHERE id = ?`,
      [
        alertDateVal,
        alertLeadDaysVal,
        alertIntervalDaysVal,
        alertNotifyInAppVal,
        alertNotifyEmailVal,
        doc.id
      ]
    );

    res.json({
      success: true,
      message: "Alert settings updated successfully.",
      document_id: doc.id
    });
  } catch (err) {
    console.error("updateAlertSettings error:", err);
    res.status(500).json({ message: "Failed to update alert settings." });
  }
};

exports.getAlertSettings = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.userId;
  const userRole = req.user.role;
  const fallbackDocId = req.query.document_id || req.body?.document_id;

  try {
    const doc = await resolveDocument(id, fallbackDocId, userId, userRole);

    if (!doc) {
      return res.status(404).json({ message: "Document not found or access denied." });
    }

    res.json({
      success: true,
      document_id: doc.id,
      filename: doc.filename,
      alert: {
        alert_date: doc.alert_date,
        alert_lead_days: doc.alert_lead_days,
        alert_interval_days: doc.alert_interval_days,
        alert_notify_in_app: !!doc.alert_notify_in_app,
        alert_notify_email: !!doc.alert_notify_email,
        last_alert_sent_at: doc.last_alert_sent_at
      }
    });
  } catch (err) {
    console.error("getAlertSettings error:", err);
    res.status(500).json({ message: "Failed to fetch alert settings." });
  }
};

exports.triggerAlertCheck = async (req, res) => {
  try {
    const { checkDocumentAlerts } = require("../../services/alertCheckerService");
    const summary = await checkDocumentAlerts();
    res.json({
      success: true,
      message: "Document alert check executed successfully.",
      summary,
    });
  } catch (err) {
    console.error("triggerAlertCheck error:", err);
    res.status(500).json({ message: "Failed to execute alert check." });
  }
};


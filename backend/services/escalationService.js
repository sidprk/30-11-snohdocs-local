const db = require('../db');
const { createNotification } = require('./notificationService');
const { getIO } = require('../socket');
const { sendApprovalEscalationNotification } = require('./approvalEmailService');

let isEscalationRunning = false;

/**
 * Service to check and auto-escalate pending approval requests 
 * that have passed their designated escalation_after_hours window.
 */
const processPendingEscalations = async () => {
  if (isEscalationRunning) {
    return;
  }
  isEscalationRunning = true;
  try {
    const query = `
      SELECT r.id as request_id, r.resource_id, r.resource_type, r.action_type, 
             r.requested_by, r.approver_id as current_approver_id, r.created_at,
             r.metadata_snapshot, r.original_approver_id,
             p.id as policy_id, p.policy_name, p.escalation_after_hours, p.escalate_to_user_id
      FROM approval_requests r
      JOIN approval_policies p ON r.policy_id = p.id
      WHERE r.status = 'PENDING'
        AND p.escalation_after_hours IS NOT NULL
        AND p.escalate_to_user_id IS NOT NULL
        AND p.escalation_after_hours > 0
        AND r.approver_id != p.escalate_to_user_id
        AND TIMESTAMPDIFF(MINUTE, r.created_at, NOW()) >= (p.escalation_after_hours * 60)
    `;

    const [overdueRequests] = await db.query(query);

    if (!overdueRequests || overdueRequests.length === 0) {
      return;
    }

    console.log(`[escalationService] Found ${overdueRequests.length} overdue approval request(s) to escalate.`);

    for (const req of overdueRequests) {
      const newApproverId = req.escalate_to_user_id;
      const prevApproverId = req.current_approver_id;

      try {
        await db.query(
          `UPDATE approval_requests 
           SET approver_id = ?, 
               is_escalated = 1, 
               escalated_at = CURRENT_TIMESTAMP, 
               original_approver_id = COALESCE(original_approver_id, ?) 
           WHERE id = ?`,
          [newApproverId, prevApproverId, req.request_id]
        );
      } catch (err) {
        // Fallback in case table columns are still synchronizing
        try {
          await db.query(
            "UPDATE approval_requests SET approver_id = ?, is_escalated = 1 WHERE id = ?",
            [newApproverId, req.request_id]
          );
        } catch (innerErr) {
          await db.query(
            "UPDATE approval_requests SET approver_id = ? WHERE id = ?",
            [newApproverId, req.request_id]
          );
        }
      }

      // Parse metadata & resolve resource name
      let resourceName = 'Resource';
      let meta = null;
      if (req.metadata_snapshot) {
        try {
          meta = typeof req.metadata_snapshot === 'string' ? JSON.parse(req.metadata_snapshot) : req.metadata_snapshot;
          if (meta.is_combo) {
            resourceName = meta.summary_name || `Batch (${meta.items?.length || meta.total_items || 0} items)`;
          } else {
            resourceName = meta.filename || meta.name || resourceName;
          }
        } catch (e) {}
      }

      if (resourceName === 'Resource') {
        if (req.resource_type === 'FILE') {
          const [doc] = await db.query("SELECT filename FROM documents WHERE id = ?", [req.resource_id]);
          if (doc.length > 0) resourceName = doc[0].filename;
        } else {
          const [fol] = await db.query("SELECT name FROM folders WHERE id = ?", [req.resource_id]);
          if (fol.length > 0) resourceName = fol[0].name;
        }
      }

      // 1. In-app notification for new backup approver
      await createNotification({
        user_id: newApproverId,
        event_type: 'APPROVAL_ESCALATED',
        reference_id: req.request_id,
        reference_table: 'approval_requests',
        title: 'Priority: Approval Request Escalated to You',
        message: `Approval request #${req.request_id} (${req.action_type} on ${resourceName}) was auto-escalated to you after ${req.escalation_after_hours} hour(s) SLA elapsed.`
      });

      // 2. In-app notification for requester
      await createNotification({
        user_id: req.requested_by,
        event_type: 'APPROVAL_ESCALATED_REQUESTER',
        reference_id: req.request_id,
        reference_table: 'approval_requests',
        title: 'Approval Request Auto-Escalated',
        message: `Your approval request #${req.request_id} (${req.action_type} on ${resourceName}) reached SLA limit and was auto-escalated to backup reviewer.`
      });

      // 3. In-app notification for original reviewer (who missed the SLA)
      if (prevApproverId && prevApproverId !== newApproverId) {
        await createNotification({
          user_id: prevApproverId,
          event_type: 'APPROVAL_SLA_BREACHED',
          reference_id: req.request_id,
          reference_table: 'approval_requests',
          title: 'SLA Overdue: Approval Escalated',
          message: `Approval request #${req.request_id} (${req.action_type} on ${resourceName}) was auto-escalated due to exceeding ${req.escalation_after_hours} hour(s) review deadline.`
        });
      }

      // 4. Dispatch Email Escalation Engine
      try {
        await sendApprovalEscalationNotification({
          requestId: req.request_id,
          newApproverId,
          originalApproverId: prevApproverId,
          requesterId: req.requested_by,
          actionType: req.action_type,
          resourceType: req.resource_type,
          resourceName,
          escalationAfterHours: req.escalation_after_hours,
          items: meta?.items,
          isCombo: meta?.is_combo
        });
      } catch (mailErr) {
        console.warn(`[escalationService] Failed sending escalation email for #${req.request_id}:`, mailErr.message);
      }

      console.log(`[escalationService] Request #${req.request_id} successfully escalated to User ID ${newApproverId}`);
    }

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
        io.emit("approvalUpdated");
      }
    } catch (e) {
      // Ignore socket errors
    }
  } catch (err) {
    console.error("[escalationService] Error processing escalations:", err.message);
  } finally {
    isEscalationRunning = false;
  }
};

module.exports = {
  processPendingEscalations
};

// backend/services/approvalEmailService.js
const db = require('../db');
const { sendEmail } = require('./emailService');

/**
 * Validate basic email format
 */
const isValidEmail = (email) => {
  if (!email || typeof email !== 'string') return false;
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(email.trim());
};

/**
 * Send an email to the assigned Approver when a new approval request is created.
 * Fail-safe: Errors or invalid emails will be logged without blocking system processing.
 */
const sendApprovalRequestNotification = async ({
  requestId,
  approverId,
  requesterUser,
  actionType,
  resourceType,
  resourceName,
  items,
  isCombo
}) => {
  try {
    if (!approverId) {
      console.warn(`⚠️ [approvalEmailService] No approverId provided for Request #${requestId}. Skipping email dispatch.`);
      return;
    }

    // Fetch approver details
    const [approverRows] = await db.query(
      "SELECT id, firstname, lastname, email FROM userstable WHERE id = ?",
      [approverId]
    );

    if (approverRows.length === 0) {
      console.warn(`⚠️ [approvalEmailService] Approver user (ID: ${approverId}) not found in database. Skipping email for Request #${requestId}.`);
      return;
    }

    const approver = approverRows[0];

    if (!isValidEmail(approver.email)) {
      console.warn(`⚠️ [approvalEmailService] Approver (ID: ${approverId}, Name: ${approver.firstname} ${approver.lastname}) has an invalid or missing email address ("${approver.email || ''}"). Request #${requestId} created successfully, skipping email dispatch.`);
      return;
    }

    const approverName = `${approver.firstname || ''} ${approver.lastname || ''}`.trim() || 'Approver';
    const requesterName = requesterUser ? `${requesterUser.firstname || ''} ${requesterUser.lastname || ''}`.trim() : 'A User';
    const requesterEmail = requesterUser ? requesterUser.email : 'Unknown Email';

    const clientUrl = process.env.APP_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || 'http://localhost:3000';
    const approvalsPageUrl = `${clientUrl.replace(/\/$/, '')}/approvals/pending`;

    const isMultiple = isCombo || (Array.isArray(items) && items.length > 1);
    const subject = isMultiple
      ? `[Approval Required] Request to ${actionType} ${items.length} items (${resourceName})`
      : `[Approval Required] Request to ${actionType} ${resourceType.toLowerCase()} "${resourceName}"`;

    let itemsTableHtml = '';
    if (isMultiple && Array.isArray(items) && items.length > 0) {
      itemsTableHtml = `
        <div style="margin-top: 15px;">
          <h4 style="margin: 0 0 8px 0; font-size: 13px; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">Selected Items in this Batch (${items.length}):</h4>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 4px; overflow: hidden;">
            <thead>
              <tr style="background-color: #f1f5f9; text-align: left; color: #475569;">
                <th style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; width: 30px;">#</th>
                <th style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; width: 70px;">Type</th>
                <th style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">Item Name</th>
              </tr>
            </thead>
            <tbody>
              ${items.map((it, idx) => `
                <tr style="border-bottom: 1px solid #f1f5f9;">
                  <td style="padding: 8px 10px; color: #64748b;">${idx + 1}</td>
                  <td style="padding: 8px 10px;"><span style="background: ${it.resource_type === 'FOLDER' ? '#fef3c7' : '#e0f2fe'}; color: ${it.resource_type === 'FOLDER' ? '#b45309' : '#0369a1'}; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: bold;">${it.resource_type || it.type || 'FILE'}</span></td>
                  <td style="padding: 8px 10px; color: #1e293b; font-weight: 500;">${it.name || it.filename || 'Resource'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    const html = `
      <div style="font-family: Arial, sans-serif; background-color: #f4f6f9; padding: 24px; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
          <div style="background-color: #1a73e8; padding: 20px 24px; color: #ffffff;">
            <h2 style="margin: 0; font-size: 20px; font-weight: 600;">Approval Request Notification</h2>
          </div>
          <div style="padding: 24px;">
            <p style="font-size: 15px; margin-top: 0;">Hello <strong>${approverName}</strong>,</p>
            <p style="font-size: 14px; color: #555; line-height: 1.5;">
              A new action requires your authorization. <strong>${requesterName}</strong> has submitted an approval request.
            </p>
            
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 16px; margin: 20px 0;">
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold; width: 140px;">Request ID:</td>
                  <td style="padding: 6px 0; color: #1e293b;">#${requestId}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Requested By:</td>
                  <td style="padding: 6px 0; color: #1e293b;">${requesterName} (${requesterEmail})</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Resource Type:</td>
                  <td style="padding: 6px 0; color: #1e293b;">${isMultiple ? 'BATCH / COMBO' : resourceType}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Resource Name:</td>
                  <td style="padding: 6px 0; color: #1e293b;"><strong>${resourceName}</strong></td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Requested Action:</td>
                  <td style="padding: 6px 0; color: #1e293b;"><span style="background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 4px; font-size: 12px; font-weight: bold;">${actionType}</span></td>
                </tr>
              </table>

              ${itemsTableHtml}
            </div>

            <p style="font-size: 14px; color: #555; line-height: 1.5; margin-bottom: 20px;">
              Please click the button below to review and approve or reject this request directly on the portal:
            </p>

            <div style="text-align: center; margin: 24px 0;">
              <a href="${approvalsPageUrl}" target="_blank" style="background-color: #1a73e8; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px; display: inline-block; box-shadow: 0 2px 4px rgba(26,115,232,0.3);">
                👉 Open My Approvals Dashboard
              </a>
            </div>

            <p style="font-size: 12px; color: #64748b; margin-top: 20px; line-height: 1.4;">
              Or copy and paste this link into your browser:<br/>
              <a href="${approvalsPageUrl}" target="_blank" style="color: #1a73e8; word-break: break-all;">${approvalsPageUrl}</a>
            </p>
          </div>
          <div style="background-color: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
            This is an automated notification from the Document Management System.
          </div>
        </div>
      </div>
    `;

    const text = `Hello ${approverName},\n\nA new approval request #${requestId} requires your attention.\nRequested By: ${requesterName} (${requesterEmail})\nResource: ${resourceName} (${isMultiple ? 'COMBO' : resourceType})\nAction: ${actionType}\n\nDirect Approvals Link: ${approvalsPageUrl}\n\nPlease review and decide this request under My Approvals.`;

    await sendEmail({
      to: approver.email,
      subject,
      text,
      html
    });

    console.log(`✅ [approvalEmailService] Approval request notification email sent to approver ${approver.email} for Request #${requestId}`);
  } catch (err) {
    console.error(`❌ [approvalEmailService] Mail delivery failed for Request #${requestId} (Approver ID: ${approverId}). Reason: ${err.message}`);
    if (err.stack) {
      console.error(`[approvalEmailService] Error details:`, err.stack);
    }
  }
};

/**
 * Send an email to the Requester when their approval request has been Approved or Rejected.
 * Fail-safe: Errors or invalid emails will be logged without blocking system processing.
 */
const sendApprovalDecisionNotification = async ({
  requestId,
  requesterId,
  approverUser,
  actionType,
  resourceType,
  resourceName,
  decision,
  comment
}) => {
  try {
    if (!requesterId) {
      console.warn(`⚠️ [approvalEmailService] No requesterId provided for Request #${requestId}. Skipping decision email.`);
      return;
    }

    // Fetch requester details
    const [requesterRows] = await db.query(
      "SELECT id, firstname, lastname, email FROM userstable WHERE id = ?",
      [requesterId]
    );

    if (requesterRows.length === 0) {
      console.warn(`⚠️ [approvalEmailService] Requester user (ID: ${requesterId}) not found in database. Skipping decision email for Request #${requestId}.`);
      return;
    }

    const requester = requesterRows[0];

    if (!isValidEmail(requester.email)) {
      console.warn(`⚠️ [approvalEmailService] Requester (ID: ${requesterId}, Name: ${requester.firstname} ${requester.lastname}) has an invalid or missing email address ("${requester.email || ''}"). Request #${requestId} resolved successfully, skipping email dispatch.`);
      return;
    }

    const requesterName = `${requester.firstname || ''} ${requester.lastname || ''}`.trim() || 'User';
    const approverName = approverUser ? `${approverUser.firstname || ''} ${approverUser.lastname || ''}`.trim() : 'Approver';

    const clientUrl = process.env.APP_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || 'http://localhost:3000';
    const requestsPageUrl = `${clientUrl.replace(/\/$/, '')}/approvals/pending`;

    const isApproved = decision === 'APPROVED';
    const statusColor = isApproved ? '#0f9d58' : '#d93025';
    const statusBg = isApproved ? '#e6f4ea' : '#fce8e6';
    const statusBorder = isApproved ? '#ceead6' : '#fad2cf';

    const subject = `[Approval Update] Your request to ${actionType} "${resourceName}" has been ${decision}`;

    const html = `
      <div style="font-family: Arial, sans-serif; background-color: #f4f6f9; padding: 24px; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
          <div style="background-color: ${statusColor}; padding: 20px 24px; color: #ffffff;">
            <h2 style="margin: 0; font-size: 20px; font-weight: 600;">Request Decision: ${decision}</h2>
          </div>
          <div style="padding: 24px;">
            <p style="font-size: 15px; margin-top: 0;">Hello <strong>${requesterName}</strong>,</p>
            <p style="font-size: 14px; color: #555; line-height: 1.5;">
              Your approval request <strong>#${requestId}</strong> has been reviewed and updated by <strong>${approverName}</strong>.
            </p>
            
            <div style="background-color: ${statusBg}; border: 1px solid ${statusBorder}; border-radius: 6px; padding: 16px; margin: 20px 0;">
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold; width: 140px;">Status:</td>
                  <td style="padding: 6px 0; color: ${statusColor}; font-weight: bold; font-size: 15px;">${decision}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Resource:</td>
                  <td style="padding: 6px 0; color: #1e293b;"><strong>${resourceName}</strong> (${resourceType})</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Action:</td>
                  <td style="padding: 6px 0; color: #1e293b;">${actionType}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold;">Reviewed By:</td>
                  <td style="padding: 6px 0; color: #1e293b;">${approverName}</td>
                </tr>
                ${comment ? `
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: bold; vertical-align: top;">Comment:</td>
                  <td style="padding: 6px 0; color: #334155; font-style: italic;">"${comment}"</td>
                </tr>
                ` : ''}
              </table>
            </div>

            <p style="font-size: 14px; color: #555; line-height: 1.5; margin-bottom: 20px;">
              ${isApproved 
                ? 'You may now proceed with your requested action.' 
                : 'If you have questions regarding this decision, please get in touch with your manager or designated approver.'}
            </p>

            <div style="text-align: center; margin: 24px 0;">
              <a href="${requestsPageUrl}" target="_blank" style="background-color: ${statusColor}; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px; display: inline-block; box-shadow: 0 2px 4px rgba(0,0,0,0.15);">
                View Approval Status & History
              </a>
            </div>

            <p style="font-size: 12px; color: #64748b; margin-top: 20px; line-height: 1.4;">
              Or copy and paste this link into your browser:<br/>
              <a href="${requestsPageUrl}" target="_blank" style="color: #1a73e8; word-break: break-all;">${requestsPageUrl}</a>
            </p>
          </div>
          <div style="background-color: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
            This is an automated notification from the Document Management System.
          </div>
        </div>
      </div>
    `;

    const text = `Hello ${requesterName},\n\nYour approval request #${requestId} to ${actionType} ${resourceName} (${resourceType}) has been ${decision} by ${approverName}.${comment ? `\nComment: "${comment}"` : ''}\n\nDirect Approvals Link: ${requestsPageUrl}\n\nThank you.`;

    await sendEmail({
      to: requester.email,
      subject,
      text,
      html
    });

    console.log(`✅ [approvalEmailService] Approval decision email sent to requester ${requester.email} for Request #${requestId}`);
  } catch (err) {
    console.error(`❌ [approvalEmailService] Mail delivery failed for Request #${requestId} (Requester ID: ${requesterId}). Reason: ${err.message}`);
    if (err.stack) {
      console.error(`[approvalEmailService] Error details:`, err.stack);
    }
  }
};

/**
 * Send SLA auto-escalation notification emails to the new approver (boss/backup)
 * and notice email to the original approver who breached the SLA.
 */
const sendApprovalEscalationNotification = async ({
  requestId,
  newApproverId,
  originalApproverId,
  requesterId,
  actionType,
  resourceType,
  resourceName,
  escalationAfterHours,
  items,
  isCombo
}) => {
  try {
    if (!newApproverId) {
      console.warn(`⚠️ [approvalEmailService] No newApproverId provided for escalated Request #${requestId}.`);
      return;
    }

    // 1. Fetch Users Info
    const userIds = [newApproverId, originalApproverId, requesterId].filter(Boolean);
    const [users] = await db.query(
      "SELECT id, firstname, lastname, email FROM userstable WHERE id IN (?)",
      [userIds]
    );

    const userMap = {};
    users.forEach(u => {
      userMap[u.id] = u;
    });

    const newApprover = userMap[newApproverId];
    const originalApprover = originalApproverId ? userMap[originalApproverId] : null;
    const requester = requesterId ? userMap[requesterId] : null;

    const newApproverName = newApprover ? `${newApprover.firstname || ''} ${newApprover.lastname || ''}`.trim() : 'Designated Approver';
    const originalApproverName = originalApprover ? `${originalApprover.firstname || ''} ${originalApprover.lastname || ''}`.trim() : 'Previous Approver';
    const requesterName = requester ? `${requester.firstname || ''} ${requester.lastname || ''}`.trim() : 'Requester';

    const clientUrl = process.env.APP_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || 'http://localhost:3000';
    const approvalsPageUrl = `${clientUrl.replace(/\/$/, '')}/approvals/pending`;

    const isMultiple = isCombo || (Array.isArray(items) && items.length > 1);

    // 2. Dispatch High-Priority Alert to New Escalated Approver
    if (newApprover && isValidEmail(newApprover.email)) {
      const subject = `[URGENT ESCALATION] Approval Request #${requestId} Escalated to You (${resourceName || 'Resource'})`;
      const html = `
        <div style="font-family: Arial, sans-serif; background-color: #f4f6f9; padding: 24px; color: #333;">
          <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 12px rgba(185,28,28,0.15); border-top: 4px solid #dc2626;">
            <div style="background-color: #fef2f2; padding: 20px 24px; border-bottom: 1px solid #fee2e2;">
              <span style="background-color: #dc2626; color: #ffffff; font-size: 11px; font-weight: bold; padding: 3px 8px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.5px;">SLA Breached & Escalated</span>
              <h2 style="margin: 10px 0 0 0; font-size: 20px; font-weight: 700; color: #991b1b;">Immediate Action Required</h2>
            </div>
            <div style="padding: 24px;">
              <p style="font-size: 15px; margin-top: 0;">Hello <strong>${newApproverName}</strong>,</p>
              <p style="font-size: 14px; color: #475569; line-height: 1.5;">
                An approval request has been <strong>automatically escalated to you</strong> because the assigned SLA review deadline of <strong>${escalationAfterHours || '24'} hours</strong> elapsed without action from the original reviewer (<strong>${originalApproverName}</strong>).
              </p>
              
              <div style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 6px; padding: 16px; margin: 20px 0;">
                <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                  <tr>
                    <td style="padding: 6px 0; color: #9f1239; font-weight: bold; width: 150px;">Request ID:</td>
                    <td style="padding: 6px 0; color: #1e293b; font-weight: 600;">#${requestId}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; color: #9f1239; font-weight: bold;">Requested By:</td>
                    <td style="padding: 6px 0; color: #1e293b;">${requesterName} ${requester ? `(${requester.email})` : ''}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; color: #9f1239; font-weight: bold;">Original Reviewer:</td>
                    <td style="padding: 6px 0; color: #64748b;">${originalApproverName} (SLA Overdue)</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; color: #9f1239; font-weight: bold;">Action Type:</td>
                    <td style="padding: 6px 0; color: #1e293b;"><strong>${actionType}</strong></td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; color: #9f1239; font-weight: bold;">Target Resource:</td>
                    <td style="padding: 6px 0; color: #1e293b;"><strong>${resourceName}</strong> (${isMultiple ? 'BATCH / COMBO' : resourceType})</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; color: #9f1239; font-weight: bold;">SLA Expiration:</td>
                    <td style="padding: 6px 0; color: #dc2626; font-weight: bold;">${escalationAfterHours} Hours Window Breached</td>
                  </tr>
                </table>
              </div>

              <p style="font-size: 14px; color: #475569; line-height: 1.5; margin-bottom: 22px;">
                Please review this pending request promptly to unblock the requester's workflow.
              </p>

              <div style="text-align: center; margin: 24px 0;">
                <a href="${approvalsPageUrl}" target="_blank" style="background-color: #dc2626; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px; display: inline-block; box-shadow: 0 2px 6px rgba(220,38,38,0.3);">
                  Review Escalated Request Now
                </a>
              </div>

              <p style="font-size: 12px; color: #64748b; margin-top: 20px; line-height: 1.4;">
                Direct Approvals Link: <a href="${approvalsPageUrl}" target="_blank" style="color: #dc2626; word-break: break-all;">${approvalsPageUrl}</a>
              </p>
            </div>
            <div style="background-color: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
              This is an automated priority escalation notice from SnohDocs Workflow Engine.
            </div>
          </div>
        </div>
      `;

      await sendEmail({
        to: newApprover.email,
        subject,
        text: `Approval Request #${requestId} for ${actionType} ${resourceName} has been escalated to you due to SLA breach (${escalationAfterHours} hours passed without response from ${originalApproverName}). Please visit: ${approvalsPageUrl}`,
        html
      });
      console.log(`✅ [approvalEmailService] Escalation email sent to new approver ${newApprover.email} for Request #${requestId}`);
    }

    // 3. Dispatch SLA Breach Notice to Original Approver (if exists)
    if (originalApprover && isValidEmail(originalApprover.email)) {
      const subject = `[SLA BREACH NOTICE] Approval Request #${requestId} Escalated (${resourceName || 'Resource'})`;
      const html = `
        <div style="font-family: Arial, sans-serif; background-color: #f4f6f9; padding: 24px; color: #333;">
          <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08); border-top: 4px solid #f59e0b;">
            <div style="background-color: #fffbeb; padding: 20px 24px; border-bottom: 1px solid #fef3c7;">
              <h2 style="margin: 0; font-size: 18px; font-weight: 700; color: #b45309;">SLA Deadline Elapsed</h2>
            </div>
            <div style="padding: 24px;">
              <p style="font-size: 15px; margin-top: 0;">Hello <strong>${originalApproverName}</strong>,</p>
              <p style="font-size: 14px; color: #475569; line-height: 1.5;">
                Approval request <strong>#${requestId}</strong> (${resourceName}) was not reviewed within the designated SLA window of <strong>${escalationAfterHours || '24'} hours</strong>.
              </p>
              <p style="font-size: 14px; color: #475569; line-height: 1.5;">
                In accordance with organizational workflow rules, this request has been <strong>automatically escalated to ${newApproverName}</strong> to keep processes moving.
              </p>
            </div>
            <div style="background-color: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
              This is an informational notice from SnohDocs Workflow Engine.
            </div>
          </div>
        </div>
      `;

      await sendEmail({
        to: originalApprover.email,
        subject,
        text: `Approval Request #${requestId} (${resourceName}) has been auto-escalated to ${newApproverName} because the SLA window of ${escalationAfterHours} hours elapsed.`,
        html
      });
      console.log(`✅ [approvalEmailService] SLA breach notice sent to original approver ${originalApprover.email} for Request #${requestId}`);
    }

  } catch (err) {
    console.error(`❌ [approvalEmailService] Escalation email delivery failed for Request #${requestId}:`, err.message);
  }
};

module.exports = {
  sendApprovalRequestNotification,
  sendApprovalDecisionNotification,
  sendApprovalEscalationNotification
};

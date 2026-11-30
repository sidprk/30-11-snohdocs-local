// backend/middlewares/approvalGuard.js
const { resolveApprovalPolicy } = require('../services/policyEngine');
const db = require('../db');
const { createNotification } = require('../services/notificationService');
const { sendApprovalRequestNotification } = require('../services/approvalEmailService');

/**
 * Middleware factory to guard routes requiring potential approvals.
 * @param {String} resourceTypeParam - 'FILE' | 'FOLDER' | 'AUTO'
 * @param {String} actionType - 'SHARE' | 'DELETE' | 'DOWNLOAD' | 'PRINT' | 'MOVE' | 'COPY' | 'RENAME'
 */
const approvalGuard = (resourceTypeParam, actionType) => {
  return async (req, res, next) => {
    try {
      const userId = req.user?.userId || req.user?.id;
      if (!userId) {
        return next();
      }

      // Collect target resources: array of { id: number, resourceType: 'FILE' | 'FOLDER' }
      let targetResources = [];

      const addResource = (id, type) => {
        const numId = parseInt(id, 10);
        if (!isNaN(numId) && numId > 0) {
          const resType = type ? type.toUpperCase() : 'FILE';
          targetResources.push({ id: numId, resourceType: resType });
        }
      };

      // 1. From req.params
      if (req.params.id) {
        let type = resourceTypeParam;
        if (type === 'AUTO') {
          if (req.originalUrl && req.originalUrl.includes('template')) {
            type = req.originalUrl.includes('folder') ? 'TEMPLATE_FOLDER' : 'TEMPLATE';
          } else {
            type = (req.originalUrl && req.originalUrl.includes('folder')) ? 'FOLDER' : 'FILE';
          }
        }
        addResource(req.params.id, type);
      }

      // 2. From req.body.id
      if (req.body.id) {
        let type = req.body.type ? (String(req.body.type).toLowerCase().includes('folder') ? (req.originalUrl?.includes('template') ? 'TEMPLATE_FOLDER' : 'FOLDER') : (req.originalUrl?.includes('template') ? 'TEMPLATE' : 'FILE')) : resourceTypeParam;
        if (type === 'AUTO') {
          if (req.originalUrl && req.originalUrl.includes('template')) {
            type = (req.body.type && String(req.body.type).toLowerCase() === 'folder') ? 'TEMPLATE_FOLDER' : 'TEMPLATE';
          } else {
            type = (req.body.type && String(req.body.type).toLowerCase() === 'folder') ? 'FOLDER' : 'FILE';
          }
        }
        addResource(req.body.id, type);
      }

      // 3. From req.body.documentId / req.body.folderId / req.body.templateId
      if (req.body.documentId) {
        addResource(req.body.documentId, 'FILE');
      }
      if (req.body.templateId) {
        addResource(req.body.templateId, 'TEMPLATE');
      }
      if (req.body.folderId) {
        const isTmpl = req.originalUrl && req.originalUrl.includes('template');
        addResource(req.body.folderId, isTmpl ? 'TEMPLATE_FOLDER' : 'FOLDER');
      }

      // 4. From arrays: req.body.documentIds, req.body.fileIds, req.body.folderIds, req.body.templateIds
      if (Array.isArray(req.body.documentIds)) {
        req.body.documentIds.forEach(id => addResource(id, 'FILE'));
      }
      if (Array.isArray(req.body.fileIds)) {
        req.body.fileIds.forEach(id => addResource(id, 'FILE'));
      }
      if (Array.isArray(req.body.templateIds)) {
        req.body.templateIds.forEach(id => addResource(id, 'TEMPLATE'));
      }
      if (Array.isArray(req.body.folderIds)) {
        const isTmpl = req.originalUrl && req.originalUrl.includes('template');
        req.body.folderIds.forEach(id => addResource(id, isTmpl ? 'TEMPLATE_FOLDER' : 'FOLDER'));
      }

      // 5. From req.body.items (used in multiple-delete, etc.)
      if (Array.isArray(req.body.items)) {
        req.body.items.forEach(item => {
          if (typeof item === 'object' && item !== null) {
            const itemType = (item.type && String(item.type).toLowerCase() === 'folder') ? 'FOLDER' : 'FILE';
            const itemId = item.id || item.document_id;
            addResource(itemId, itemType);
          } else {
            let type = resourceTypeParam === 'AUTO' ? 'FILE' : resourceTypeParam;
            addResource(item, type);
          }
        });
      }

      // Deduplicate resources by composite key `${resourceType}_${id}`
      const uniqueMap = new Map();
      for (const item of targetResources) {
        const key = `${item.resourceType}_${item.id}`;
        if (!uniqueMap.has(key)) {
          uniqueMap.set(key, item);
        }
      }
      targetResources = Array.from(uniqueMap.values());

      if (targetResources.length === 0) {
        // If no resource IDs found, bypass the guard and let request handle validation
        return next();
      }

      console.log(`[approvalGuard] Checking action: ${actionType} on ${targetResources.length} target(s) for user ID: ${userId}`, targetResources);

      // Pre-fetch all approved combo requests for this user + actionType
      const [approvedComboRows] = await db.query(
        `SELECT id, metadata_snapshot FROM approval_requests 
         WHERE requested_by = ? AND action_type = ? AND status IN ('APPROVED', 'EXPIRED') 
           AND metadata_snapshot LIKE '%"is_combo":true%'`,
        [userId, actionType]
      );

      let blockedResources = [];

      for (const item of targetResources) {
        const currentResourceType = item.resourceType;
        let targetId = item.id;

        // Resolve parent document ID if it's a version
        if (currentResourceType === 'FILE') {
          try {
            const [ver] = await db.query("SELECT document_id FROM versions WHERE id = ?", [item.id]);
            if (ver.length > 0 && ver[0].document_id) {
              targetId = ver[0].document_id;
            }
          } catch (verErr) {
            try {
              const [ver2] = await db.query("SELECT document_id FROM document_versions WHERE id = ?", [item.id]);
              if (ver2.length > 0 && ver2[0].document_id) {
                targetId = ver2[0].document_id;
              }
            } catch (err2) {
              // fallback
            }
          }
        }

        // A. Check if this specific resource-action is already APPROVED for this user (single request)
        let approved = [];
        try {
          const [appRows] = await db.query(
            `SELECT id FROM approval_requests 
             WHERE (resource_id = ? OR resource_id = ? 
                OR resource_id IN (SELECT id FROM versions WHERE document_id = ?) 
                OR resource_id IN (SELECT document_id FROM versions WHERE id = ?)) 
               AND resource_type = ? AND action_type = ? 
               AND requested_by = ? AND status IN ('APPROVED', 'EXPIRED') 
             LIMIT 1`,
            [item.id, targetId, targetId, item.id, currentResourceType, actionType, userId]
          );
          approved = appRows;
        } catch (appErr) {
          const [appRowsFallback] = await db.query(
            `SELECT id FROM approval_requests 
             WHERE (resource_id = ? OR resource_id = ?) 
               AND resource_type = ? AND action_type = ? 
               AND requested_by = ? AND status IN ('APPROVED', 'EXPIRED') 
             LIMIT 1`,
            [item.id, targetId, currentResourceType, actionType, userId]
          );
          approved = appRowsFallback;
        }

        if (approved.length > 0) {
          // Already approved for this user and resource/action!
          continue;
        }

        // A2. Check if approved via a combo batch request
        const isComboApproved = approvedComboRows.some(r => {
          try {
            const meta = typeof r.metadata_snapshot === 'string' ? JSON.parse(r.metadata_snapshot) : r.metadata_snapshot;
            if (meta && Array.isArray(meta.items)) {
              return meta.items.some(it => 
                (Number(it.id) === Number(targetId) || Number(it.id) === Number(item.id) || Number(it.originalId) === Number(item.id)) &&
                (!it.resource_type || it.resource_type === currentResourceType)
              );
            }
            if (meta && Array.isArray(meta.item_ids)) {
              return meta.item_ids.some(id => Number(id) === Number(targetId) || Number(id) === Number(item.id));
            }
          } catch (e) {}
          return false;
        });

        if (isComboApproved) {
          continue;
        }

        // Fetch resource metadata for display in approval request
        let itemName = 'Resource';
        let itemSize = 0;
        let itemMetadata = null;
        if (currentResourceType === 'TEMPLATE' || currentResourceType === 'TEMPLATE_FILE') {
          const [tmpl] = await db.query("SELECT size, name, filename FROM templates WHERE id = ?", [targetId]);
          if (tmpl.length > 0) {
            itemName = tmpl[0].name || tmpl[0].filename;
            itemSize = tmpl[0].size || 0;
          }
        } else if (currentResourceType === 'TEMPLATE_FOLDER') {
          const [tfol] = await db.query("SELECT name FROM template_folders WHERE id = ?", [item.id]);
          if (tfol.length > 0) {
            itemName = tfol[0].name;
          }
        } else if (currentResourceType === 'FILE') {
          const [doc] = await db.query("SELECT size, metadata, filename FROM documents WHERE id = ?", [targetId]);
          if (doc.length > 0) {
            itemName = doc[0].filename;
            itemSize = doc[0].size || 0;
            itemMetadata = doc[0].metadata;
          }
        } else {
          const [fol] = await db.query("SELECT name FROM folders WHERE id = ?", [item.id]);
          if (fol.length > 0) {
            itemName = fol[0].name;
          }
        }

        // B. Resolve policy
        const resolution = await resolveApprovalPolicy({
          resourceId: targetId,
          resourceType: currentResourceType,
          actionType,
          userId
        });

        if (resolution && resolution.approvalRequired) {
          blockedResources.push({
            id: targetId,
            originalId: item.id,
            resourceType: currentResourceType,
            name: itemName,
            filename: itemName,
            size: itemSize,
            metadata: itemMetadata,
            policy: resolution.policy,
            approverId: resolution.approverId,
            currentLevel: resolution.currentLevel || 1,
            totalLevels: resolution.totalLevels || 1,
            levels: resolution.levels || [],
            approvers: resolution.approvers && resolution.approvers.length > 0 
              ? resolution.approvers 
              : [{ policy: resolution.policy, approverId: resolution.approverId }]
          });
        }
      }

      if (blockedResources.length === 0) {
        // All resources cleared or already approved! Proceed to next handler.
        return next();
      }

      // C. Group blocked items by approver ID so that each approver gets EXACTLY 1 combo request & 1 email
      const approverGroups = new Map();

      for (const item of blockedResources) {
        const approverItems = item.approvers && item.approvers.length > 0 
          ? item.approvers 
          : [{ policy: item.policy, approverId: item.approverId }];

        for (const appItem of approverItems) {
          const targetApproverId = appItem.approverId;
          const targetPolicy = appItem.policy;
          if (!targetApproverId) continue;

          if (!approverGroups.has(targetApproverId)) {
            approverGroups.set(targetApproverId, {
              approverId: targetApproverId,
              policy: targetPolicy || item.policy,
              items: []
            });
          }

          // Avoid duplicate items inside the same approver group
          const existingInGroup = approverGroups.get(targetApproverId).items.find(
            it => it.id === item.id && it.resourceType === item.resourceType
          );
          if (!existingInGroup) {
            approverGroups.get(targetApproverId).items.push(item);
          }
        }
      }

      let lastRequestId = null;

      for (const [targetApproverId, groupData] of approverGroups.entries()) {
        const groupItems = groupData.items;

        if (groupItems.length === 1) {
          // SINGLE ITEM FLOW
          const singleItem = groupItems[0];
          const targetPolicy = groupData.policy || singleItem.policy;

          // Check if there is already a PENDING request for this specific approver & resource
          const [pending] = await db.query(
            `SELECT id FROM approval_requests 
             WHERE (resource_id = ? OR resource_id = ?) AND resource_type = ? AND action_type = ? 
               AND requested_by = ? AND approver_id = ? AND status = 'PENDING' 
             LIMIT 1`,
            [singleItem.id, singleItem.originalId, singleItem.resourceType, actionType, userId, targetApproverId]
          );

          if (pending.length > 0) {
            lastRequestId = pending[0].id;
          } else {
            const metadataSnapshot = {
              size: singleItem.size,
              filename: singleItem.name,
              name: singleItem.name,
              metadata: singleItem.metadata,
              originalPayload: req.body,
              requestUrl: req.originalUrl || req.path
            };

            const totalLevels = singleItem.totalLevels || 1;
            const levelPrefix = totalLevels > 1 ? `(Level 1 of ${totalLevels}) ` : '';

            const [insertResult] = await db.query(
              `INSERT INTO approval_requests (
                policy_id, resource_id, resource_type, requested_by, action_type, current_level, total_levels, status, approver_id, levels_snapshot, metadata_snapshot
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`,
              [
                targetPolicy ? targetPolicy.id : null,
                singleItem.id,
                singleItem.resourceType,
                userId,
                actionType,
                singleItem.currentLevel || 1,
                totalLevels,
                targetApproverId,
                singleItem.levels && singleItem.levels.length > 0 ? JSON.stringify(singleItem.levels) : null,
                JSON.stringify(metadataSnapshot)
              ]
            );

            lastRequestId = insertResult.insertId;

            // 1 in-app notification to Approver
            await createNotification({
              user_id: targetApproverId,
              event_type: 'PENDING_APPROVAL',
              reference_id: lastRequestId,
              reference_table: 'approval_requests',
              title: `Approval Required ${levelPrefix}`.trim(),
              message: `${req.user.firstname || 'A user'} ${req.user.lastname || ''} has requested approval ${levelPrefix}to ${actionType.toLowerCase()} the ${singleItem.resourceType.toLowerCase()} "${singleItem.name}"`
            });

            // In-app notification to Requester confirming submission
            if (userId !== targetApproverId) {
              await createNotification({
                user_id: userId,
                event_type: 'APPROVAL_SUBMITTED',
                reference_id: lastRequestId,
                reference_table: 'approval_requests',
                title: 'Approval Request Submitted',
                message: `Your request to ${actionType.toLowerCase()} the ${singleItem.resourceType.toLowerCase()} "${singleItem.name}" has been submitted for review.`
              });
            }

            // Real-time socket broadcast
            try {
              const { getIO } = require('../socket');
              const io = getIO();
              if (io) {
                io.emit("approvalUpdated", { requestId: lastRequestId, approverId: targetApproverId, requesterId: userId });
                io.emit("notificationUpdated", { userId: targetApproverId, requestId: lastRequestId });
                io.emit("notificationUpdated", { userId, requestId: lastRequestId });
              }
            } catch (sockErr) {}

            // 1 email
            sendApprovalRequestNotification({
              requestId: lastRequestId,
              approverId: targetApproverId,
              requesterUser: req.user,
              actionType,
              resourceType: singleItem.resourceType,
              resourceName: singleItem.name,
              items: [{ id: singleItem.id, resource_type: singleItem.resourceType, name: singleItem.name }],
              isCombo: false
            }).catch(emailErr => console.error("[approvalGuard] Async email send error:", emailErr));
          }

        } else {
          // COMBO / MULTIPLE ITEMS FLOW (1 COMBO REQUEST + 1 NOTIFICATION + 1 EMAIL)
          const targetPolicy = groupData.policy || groupItems[0].policy;
          const comboItems = groupItems.map(it => ({
            id: it.id,
            originalId: it.originalId,
            resource_type: it.resourceType,
            name: it.name,
            filename: it.name,
            size: it.size
          }));
          const itemIds = comboItems.map(it => it.id);
          const namesList = comboItems.map(it => it.name);
          const summaryName = namesList.length <= 2 
            ? namesList.join(', ') 
            : `${namesList.slice(0, 2).join(', ')} +${namesList.length - 2} more`;

          // Check if there is already a PENDING combo request for this approver containing these items
          const [pendingCombo] = await db.query(
            `SELECT id, metadata_snapshot FROM approval_requests 
             WHERE requested_by = ? AND approver_id = ? AND action_type = ? AND status = 'PENDING'
               AND metadata_snapshot LIKE '%"is_combo":true%'`,
            [userId, targetApproverId, actionType]
          );

          let foundPendingId = null;
          for (const pc of pendingCombo) {
            try {
              const meta = typeof pc.metadata_snapshot === 'string' ? JSON.parse(pc.metadata_snapshot) : pc.metadata_snapshot;
              if (meta && Array.isArray(meta.item_ids)) {
                // If all itemIds are included in the pending combo request
                const allCovered = itemIds.every(id => meta.item_ids.includes(id));
                if (allCovered) {
                  foundPendingId = pc.id;
                  break;
                }
              }
            } catch (e) {}
          }

          if (foundPendingId) {
            lastRequestId = foundPendingId;
          } else {
            const metadataSnapshot = {
              is_combo: true,
              total_items: comboItems.length,
              item_ids: itemIds,
              items: comboItems,
              filename: `Batch: ${comboItems.length} items (${summaryName})`,
              name: `Batch: ${comboItems.length} items (${summaryName})`,
              summary_name: summaryName,
              originalPayload: req.body,
              requestUrl: req.originalUrl || req.path
            };

            const totalLevels = groupItems[0].totalLevels || 1;
            const levelPrefix = totalLevels > 1 ? `(Level 1 of ${totalLevels}) ` : '';

            const [insertResult] = await db.query(
              `INSERT INTO approval_requests (
                policy_id, resource_id, resource_type, requested_by, action_type, current_level, total_levels, status, approver_id, levels_snapshot, metadata_snapshot
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`,
              [
                targetPolicy ? targetPolicy.id : null,
                groupItems[0].id,
                groupItems[0].resourceType,
                userId,
                actionType,
                groupItems[0].currentLevel || 1,
                totalLevels,
                targetApproverId,
                groupItems[0].levels && groupItems[0].levels.length > 0 ? JSON.stringify(groupItems[0].levels) : null,
                JSON.stringify(metadataSnapshot)
              ]
            );

            lastRequestId = insertResult.insertId;

            // Exactly 1 in-app notification to Approver
            await createNotification({
              user_id: targetApproverId,
              event_type: 'PENDING_APPROVAL',
              reference_id: lastRequestId,
              reference_table: 'approval_requests',
              title: `Approval Required ${levelPrefix}`.trim(),
              message: `${req.user.firstname || 'A user'} ${req.user.lastname || ''} has requested approval ${levelPrefix}to ${actionType.toLowerCase()} ${comboItems.length} items (${summaryName})`
            });

            // In-app notification to Requester confirming submission
            if (userId !== targetApproverId) {
              await createNotification({
                user_id: userId,
                event_type: 'APPROVAL_SUBMITTED',
                reference_id: lastRequestId,
                reference_table: 'approval_requests',
                title: 'Approval Request Submitted',
                message: `Your request to ${actionType.toLowerCase()} ${comboItems.length} items (${summaryName}) has been submitted for review.`
              });
            }

            // Real-time socket broadcast
            try {
              const { getIO } = require('../socket');
              const io = getIO();
              if (io) {
                io.emit("approvalUpdated", { requestId: lastRequestId, approverId: targetApproverId, requesterId: userId });
                io.emit("notificationUpdated", { userId: targetApproverId, requestId: lastRequestId });
                io.emit("notificationUpdated", { userId, requestId: lastRequestId });
              }
            } catch (sockErr) {}

            // Exactly 1 email
            sendApprovalRequestNotification({
              requestId: lastRequestId,
              approverId: targetApproverId,
              requesterUser: req.user,
              actionType,
              resourceType: 'COMBO',
              resourceName: `${comboItems.length} items (${summaryName})`,
              items: comboItems,
              isCombo: true
            }).catch(emailErr => console.error("[approvalGuard] Async email send error:", emailErr));
          }
        }
      }

      // Return Blocked Status (202 Accepted, indicating processing is pending review)
      return res.status(202).json({
        approval_required: true,
        requestId: lastRequestId,
        blockedCount: blockedResources.length,
        status: 'PENDING',
        message: `This action requires approval. Approval request has been created and sent to your designated approver.`
      });

    } catch (err) {
      console.error("Error in approvalGuard middleware:", err);
      return res.status(500).json({ message: 'Internal server error checking approvals' });
    }
  };
};

module.exports = approvalGuard;

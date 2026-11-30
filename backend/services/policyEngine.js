// backend/services/policyEngine.js
const db = require('../db');
const { evaluateRule } = require('../utils/ruleEvaluator');

/**
 * Resolves whether an action requires approval, and if so, returns the matched policy and resolved approver.
 * @param {Object} params - { resourceId, resourceType ('FILE' | 'FOLDER'), actionType, userId }
 * @returns {Object} - { approvalRequired: boolean, policy: Object | null, approverId: number | null }
 */
async function resolveApprovalPolicy({ resourceId, resourceType, actionType, userId }) {
  console.log(`[policyEngine] resolving policy for resourceId=${resourceId}, resourceType=${resourceType}, actionType=${actionType}, userId=${userId}`);
  try {
    // 1. Get Requester Info
    const [userRows] = await db.query(
      "SELECT u.*, ur.role_id, r.name as role_name FROM userstable u LEFT JOIN user_roles ur ON ur.user_id = u.id LEFT JOIN roles r ON r.id = ur.role_id WHERE u.id = ?",
      [userId]
    );
    if (userRows.length === 0) {
      throw new Error(`User with ID ${userId} not found`);
    }
    const user = userRows[0];

    // Get user groups/teams
    const [groupRows] = await db.query(
      "SELECT group_id FROM group_members WHERE user_id = ?",
      [userId]
    );
    const userGroupIds = groupRows.map(g => g.group_id);

    // 2. Get Resource Details & Check for Confidential/Legal Tags
    let resource = null;
    let fileExtension = null;
    let isConfidentialOrLegal = false;
    let matchedTag = null;
    const isTemplateResource = ['TEMPLATE', 'TEMPLATE_FILE', 'TEMPLATE_FOLDER'].includes(resourceType);

    let targetDocId = resourceId;

    if (isTemplateResource) {
      if (resourceType === 'TEMPLATE_FOLDER') {
        const [folderRows] = await db.query("SELECT * FROM template_folders WHERE id = ?", [resourceId]);
        if (folderRows.length > 0) {
          resource = folderRows[0];
        }
      } else {
        const [templateRows] = await db.query("SELECT * FROM templates WHERE id = ?", [resourceId]);
        if (templateRows.length > 0) {
          resource = templateRows[0];
          const filename = resource.filename || '';
          const dotIndex = filename.lastIndexOf('.');
          fileExtension = dotIndex !== -1 ? filename.slice(dotIndex + 1).toLowerCase() : '';
        }
      }
    } else if (resourceType === 'FILE') {
      try {
        const [verCheck] = await db.query("SELECT document_id FROM versions WHERE id = ?", [resourceId]);
        if (verCheck.length > 0 && verCheck[0].document_id) {
          targetDocId = verCheck[0].document_id;
        }
      } catch (verErr) {
        try {
          const [verCheck2] = await db.query("SELECT document_id FROM document_versions WHERE id = ?", [resourceId]);
          if (verCheck2.length > 0 && verCheck2[0].document_id) {
            targetDocId = verCheck2[0].document_id;
          }
        } catch (err2) {
          // fallback to resourceId
        }
      }
      const [docRows] = await db.query("SELECT * FROM documents WHERE id = ?", [targetDocId]);
      if (docRows.length > 0) {
        resource = docRows[0];
        // Extract extension from filename
        const filename = resource.filename || '';
        const dotIndex = filename.lastIndexOf('.');
        fileExtension = dotIndex !== -1 ? filename.slice(dotIndex + 1).toLowerCase() : '';

        // Check metadata & file_type column for "confidential" or "legal"
        let tags = [];
        if (resource.metadata) {
          try {
            const meta = typeof resource.metadata === 'string' ? JSON.parse(resource.metadata) : resource.metadata;
            if (meta.tags && Array.isArray(meta.tags)) {
              tags = meta.tags.map(t => String(t).toLowerCase());
            } else if (meta.sensitivity) {
              tags.push(String(meta.sensitivity).toLowerCase());
            }
          } catch (e) {
            console.error("Error parsing document metadata:", e);
          }
        }
        if (resource.file_type) {
          tags.push(resource.file_type.toLowerCase());
        }

        if (tags.includes('confidential') || tags.includes('legal')) {
          isConfidentialOrLegal = true;
          matchedTag = tags.includes('confidential') ? 'confidential' : 'legal';
        }
      }
    } else {
      // FOLDER
      const [folderRows] = await db.query("SELECT * FROM folders WHERE id = ?", [resourceId]);
      if (folderRows.length > 0) {
        resource = folderRows[0];
      }
    }

    let eligiblePolicies = [];

    if (isTemplateResource) {
      // 3. Fetch All Active Template Policies
      const [policies] = await db.query(
        `SELECT p.*, st.code as scope_code, st.priority as scope_priority 
         FROM approval_policies p
         JOIN approval_scope_types st ON p.scope_type_id = st.id
         WHERE p.is_active = 1 
           AND p.is_template_policy = 1
           AND (p.action_type = ? OR p.action_type = 'ALL')`,
        [actionType]
      );
      console.log(`[policyEngine] template policies fetched for resourceType=${resourceType}, actionType=${actionType}:`, policies.length);

      eligiblePolicies = policies.filter(p => {
        // Scope match check
        let matchesScope = false;
        switch (p.scope_code) {
          case 'ROLE':
            matchesScope = String(user.role_id) === String(p.scope_ref_id);
            break;
          case 'TEAM':
            matchesScope = userGroupIds.some(gId => String(gId) === String(p.scope_ref_id));
            break;
          case 'USER':
            matchesScope = String(userId) === String(p.scope_ref_id);
            break;
          case 'GLOBAL':
          default:
            matchesScope = true;
            break;
        }
        if (!matchesScope) return false;

        // Template Targets Match Check
        if (!p.template_targets) return false;
        let targets = null;
        try {
          targets = typeof p.template_targets === 'string' ? JSON.parse(p.template_targets) : p.template_targets;
        } catch (e) {
          return false;
        }
        if (!targets) return false;

        const targetFolderIds = (targets.folder_ids || []).map(Number);
        const targetTemplateIds = (targets.template_ids || []).map(Number);

        if (resourceType === 'TEMPLATE_FOLDER') {
          const matchesFolder = targetFolderIds.includes(Number(resourceId));
          const matchesParent = resource && resource.parent_id && targetFolderIds.includes(Number(resource.parent_id));
          return matchesFolder || matchesParent;
        } else {
          // TEMPLATE or TEMPLATE_FILE
          const matchesTemplate = targetTemplateIds.includes(Number(resourceId));
          const matchesFolder = resource && resource.folder_id && targetFolderIds.includes(Number(resource.folder_id));
          return matchesTemplate || matchesFolder;
        }
      });

    } else {
      // 3. Fetch All Active Document Policies
      const [policies] = await db.query(
        `SELECT p.*, st.code as scope_code, st.priority as scope_priority 
         FROM approval_policies p
         JOIN approval_scope_types st ON p.scope_type_id = st.id
         WHERE p.is_active = 1 
           AND (p.is_template_policy = 0 OR p.is_template_policy IS NULL)
           AND (p.resource_type = ? OR p.resource_type = 'BOTH')
           AND p.action_type = ?`,
        [resourceType, actionType]
      );
      console.log(`[policyEngine] policies fetched for resourceType=${resourceType}, actionType=${actionType}:`, policies);

      // 4. Tag Override Check
      if (isConfidentialOrLegal) {
        eligiblePolicies = policies.filter(p => {
          if (p.scope_code !== 'GLOBAL') return false;
          if (!p.tag_filter) return false;
          try {
            const tagsFilter = typeof p.tag_filter === 'string' ? JSON.parse(p.tag_filter) : p.tag_filter;
            return Array.isArray(tagsFilter) && tagsFilter.map(t => t.toLowerCase()).includes(matchedTag);
          } catch (e) {
            return false;
          }
        });
      }

      if (eligiblePolicies.length === 0) {
        eligiblePolicies = policies.filter(p => {
          switch (p.scope_code) {
            case 'RESOURCE':
              if (p.scope_ref_id == resourceId || (targetDocId && p.scope_ref_id == targetDocId)) {
                return true;
              }
              if (p.inheritance_mode === 'INHERIT_TO_CHILDREN' && resourceType === 'FILE' && resource && resource.folder_id) {
                return p.scope_ref_id == resource.folder_id;
              }
              return false;
            case 'TEAM':
              return userGroupIds.some(gId => String(gId) === String(p.scope_ref_id));
            case 'ROLE':
              return String(user.role_id) === String(p.scope_ref_id);
            case 'USER':
              if (String(userId) === String(p.scope_ref_id)) return true;
              try {
                const uIds = typeof p.scope_ref_id === 'string' && p.scope_ref_id.startsWith('[')
                  ? JSON.parse(p.scope_ref_id)
                  : String(p.scope_ref_id).split(',');
                return uIds.map(id => String(id).trim()).includes(String(userId));
              } catch (e) {
                return false;
              }
            case 'GLOBAL':
              return true;
            default:
              return false;
          }
        });
      }
    }

    // Sort by priority order (highest priority wins)
    eligiblePolicies.sort((a, b) => b.scope_priority - a.scope_priority);

    // 5. Build runtime condition snapshot for evaluator
    const file_size_mb = resourceType === 'FILE' && resource ? Number((resource.size || 0) / (1024 * 1024)).toFixed(2) : 0;
    const snapshot = {
      file_size_mb,
      mimetype: resource ? resource.mimetype : '',
      filename: resource ? resource.filename : '',
      file_type: resource && resource.file_type ? resource.file_type : '',
      // Add other attributes if needed
    };

    // 6. Find all matching policies that match filters and rule evaluator
    const matchedPolicies = [];
    for (const p of eligiblePolicies) {
      // A. File Type Filter check
      if (p.file_type_filter && resourceType === 'FILE' && resource) {
        try {
          const fileTypes = typeof p.file_type_filter === 'string' ? JSON.parse(p.file_type_filter) : p.file_type_filter;
          if (Array.isArray(fileTypes) && fileTypes.length > 0) {
            const normalizedFilter = fileTypes.map(f => String(f).toLowerCase().trim().replace('.', ''));
            const docType = (resource.file_type || '').toLowerCase().trim().replace('.', '');
            const docExt = (fileExtension || '').toLowerCase().trim().replace('.', '');
            const docMime = (resource.mimetype || '').toLowerCase();

            const isAll = normalizedFilter.includes('all') || normalizedFilter.includes('*');
            const matchesDocType = docType && normalizedFilter.includes(docType);
            const matchesExtension = docExt && normalizedFilter.includes(docExt);
            const matchesMime = normalizedFilter.some(filterItem => docMime.includes(filterItem));

            // Check format aliases:
            const isWordAlias = (normalizedFilter.includes('word') || normalizedFilter.includes('doc') || normalizedFilter.includes('docx')) && ['docx', 'doc', 'word'].includes(docExt || docType);
            const isExcelAlias = (normalizedFilter.includes('excel') || normalizedFilter.includes('xls') || normalizedFilter.includes('xlsx') || normalizedFilter.includes('csv')) && ['xlsx', 'xls', 'csv', 'excel'].includes(docExt || docType);
            const isPptAlias = (normalizedFilter.includes('ppt') || normalizedFilter.includes('pptx') || normalizedFilter.includes('presentation')) && ['ppt', 'pptx', 'presentation'].includes(docExt || docType);

            // Matches if ANY of the OR conditions are satisfied:
            if (!isAll && !matchesDocType && !matchesExtension && !matchesMime && !isWordAlias && !isExcelAlias && !isPptAlias) {
              console.log(`[policyEngine] Policy "${p.policy_name}" skipped. Filter:`, normalizedFilter, `Doc:`, { docType, docExt, docMime });
              continue;
            }
          }
        } catch (e) {
          console.error("Error parsing file_type_filter:", e);
        }
      }

      // B. Condition evaluator
      if (p.condition_json) {
        try {
          const condition = typeof p.condition_json === 'string' ? JSON.parse(p.condition_json) : p.condition_json;
          console.log(`[policyEngine] Evaluating condition:`, JSON.stringify(condition), `against snapshot:`, JSON.stringify(snapshot));
          const rulePassed = evaluateRule(condition, snapshot);
          console.log(`[policyEngine] Condition evaluation result:`, rulePassed);
          if (!rulePassed) {
            continue; // Rules did not pass
          }
        } catch (e) {
          console.error("Error evaluating condition_json:", e);
          continue;
        }
      }

      matchedPolicies.push(p);
    }

    if (matchedPolicies.length === 0) {
      console.log(`[policyEngine] No policy matched.`);
      return { approvalRequired: false, policy: null, approverId: null, policies: [], approvers: [] };
    }
    console.log(`[policyEngine] Matched ${matchedPolicies.length} policy/policies:`, matchedPolicies.map(p => p.policy_name).join(', '));

    // 7. Resolve multi-level approval chain for matched policies
    const firstMatch = matchedPolicies[0];
    const resolvedChain = await resolveApprovalChain(firstMatch, user, userGroupIds);
    const firstLevel = resolvedChain.length > 0 ? resolvedChain[0] : null;
    const firstApproverId = firstLevel?.approver_id || firstMatch.created_by || null;

    // Build allApprovers list for legacy/compatibility callers
    const allApprovers = [];
    if (firstApproverId) {
      allApprovers.push({
        policy: firstMatch,
        approverId: firstApproverId
      });
    }

    return {
      approvalRequired: true,
      policy: firstMatch,
      approverId: firstApproverId,
      currentLevel: 1,
      totalLevels: resolvedChain.length,
      levels: resolvedChain,
      policies: matchedPolicies,
      approvers: allApprovers
    };

  } catch (error) {
    console.error("Error in resolveApprovalPolicy:", error);
    throw error;
  }
}

/**
 * Resolves all levels of an approval chain for a policy.
 * Supports multi-level sequential hierarchy with user/role/manager lookups.
 */
async function resolveApprovalChain(policy, requesterUser, userGroupIds = []) {
  if (!policy) return [];

  let rawLevels = [];
  if (policy.approval_levels) {
    try {
      rawLevels = typeof policy.approval_levels === 'string'
        ? JSON.parse(policy.approval_levels)
        : policy.approval_levels;
    } catch (e) {
      console.error("[policyEngine] Error parsing policy approval_levels:", e);
    }
  }

  // Fallback to single level if no approval_levels defined (backwards-compatibility)
  if (!Array.isArray(rawLevels) || rawLevels.length === 0) {
    rawLevels = [
      {
        level: 1,
        level_name: "Level 1 Approval",
        approver_type: policy.approver_type,
        approver_ref: policy.approver_ref,
        escalation_after_hours: policy.escalation_after_hours,
        escalate_to_user_id: policy.escalate_to_user_id
      }
    ];
  }

  const resolvedLevels = [];
  for (let idx = 0; idx < rawLevels.length; idx++) {
    const lvl = rawLevels[idx];
    const levelNumber = idx + 1;
    const { approver_type, approver_ref, escalation_after_hours, escalate_to_user_id } = lvl;
    let approverId = null;
    let approverName = null;
    let approverRoleName = null;
    let approverEmail = null;

    if (approver_type === 'SPECIFIC_USER') {
      const uId = parseInt(approver_ref);
      if (uId) {
        approverId = uId;
        const [uRows] = await db.query("SELECT firstname, lastname, email FROM userstable WHERE id = ?", [uId]);
        if (uRows.length > 0) {
          approverName = `${uRows[0].firstname} ${uRows[0].lastname}`.trim();
          approverEmail = uRows[0].email;
        }
      }
    } else if (approver_type === 'ROLE') {
      const rId = parseInt(approver_ref);
      if (rId) {
        const [rRows] = await db.query("SELECT name FROM roles WHERE id = ?", [rId]);
        if (rRows.length > 0) approverRoleName = rRows[0].name;

        // Find users with this role
        const [roleUsers] = await db.query(
          `SELECT u.id, u.firstname, u.lastname, u.email 
           FROM user_roles ur 
           JOIN userstable u ON u.id = ur.user_id 
           WHERE ur.role_id = ? LIMIT 1`,
          [rId]
        );
        if (roleUsers.length > 0) {
          approverId = roleUsers[0].id;
          approverName = approverRoleName 
            ? `${approverRoleName} (${roleUsers[0].firstname} ${roleUsers[0].lastname})` 
            : `${roleUsers[0].firstname} ${roleUsers[0].lastname}`;
          approverEmail = roleUsers[0].email;
        } else {
          approverName = approverRoleName ? `Role: ${approverRoleName}` : `Role #${rId}`;
        }
      }
    } else if (approver_type === 'TEAM_LEAD') {
      let targetGroupId = null;
      if (policy.scope_code === 'TEAM') {
        targetGroupId = policy.scope_ref_id;
      } else if (userGroupIds && userGroupIds.length > 0) {
        targetGroupId = userGroupIds[0];
      }
      if (targetGroupId) {
        const [gRows] = await db.query(
          `SELECT ug.created_by, u.firstname, u.lastname, u.email, ug.name as group_name 
           FROM user_groups ug 
           LEFT JOIN userstable u ON u.id = ug.created_by 
           WHERE ug.id = ?`,
          [targetGroupId]
        );
        if (gRows.length > 0 && gRows[0].created_by) {
          approverId = gRows[0].created_by;
          approverName = gRows[0].firstname ? `Team Lead: ${gRows[0].firstname} ${gRows[0].lastname}` : 'Team Lead';
          approverEmail = gRows[0].email;
        }
      }
    } else if (approver_type === 'MANAGER_OF_REQUESTER') {
      if (requesterUser?.manager_id) {
        approverId = requesterUser.manager_id;
        const [mRows] = await db.query("SELECT firstname, lastname, email FROM userstable WHERE id = ?", [requesterUser.manager_id]);
        if (mRows.length > 0) {
          approverName = `Manager: ${mRows[0].firstname} ${mRows[0].lastname}`;
          approverEmail = mRows[0].email;
        }
      }
    } else if (approver_type === 'MANAGER_OF_MANAGER') {
      // Skip-level manager
      if (requesterUser?.manager_id) {
        const [mgrRows] = await db.query("SELECT manager_id FROM userstable WHERE id = ?", [requesterUser.manager_id]);
        if (mgrRows.length > 0 && mgrRows[0].manager_id) {
          approverId = mgrRows[0].manager_id;
          const [skipRows] = await db.query("SELECT firstname, lastname, email FROM userstable WHERE id = ?", [approverId]);
          if (skipRows.length > 0) {
            approverName = `Skip-Level Manager: ${skipRows[0].firstname} ${skipRows[0].lastname}`;
            approverEmail = skipRows[0].email;
          }
        }
      }
    }

    // Fallback if no specific approver found
    if (!approverId && policy.created_by) {
      approverId = policy.created_by;
      const [cRows] = await db.query("SELECT firstname, lastname, email FROM userstable WHERE id = ?", [policy.created_by]);
      if (cRows.length > 0) {
        approverName = approverName || `${cRows[0].firstname} ${cRows[0].lastname} (Policy Admin)`;
        approverEmail = cRows[0].email;
      }
    }

    // Resolve escalate user display name
    let escalateUserName = null;
    if (escalate_to_user_id) {
      const [eRows] = await db.query("SELECT firstname, lastname FROM userstable WHERE id = ?", [escalate_to_user_id]);
      if (eRows.length > 0) {
        escalateUserName = `${eRows[0].firstname} ${eRows[0].lastname}`.trim();
      }
    }

    resolvedLevels.push({
      level: levelNumber,
      level_name: lvl.level_name || `Level ${levelNumber} Review`,
      approver_type: approver_type || 'SPECIFIC_USER',
      approver_ref: approver_ref ? String(approver_ref) : null,
      approver_id: approverId,
      approver_name: approverName || 'Designated Approver',
      approver_email: approverEmail,
      approver_role_name: approverRoleName,
      status: levelNumber === 1 ? 'PENDING' : 'WAITING',
      escalation_after_hours: escalation_after_hours ? parseInt(escalation_after_hours) : null,
      escalate_to_user_id: escalate_to_user_id ? parseInt(escalate_to_user_id) : null,
      escalate_user_name: escalateUserName,
      decided_at: null,
      decision_comment: null
    });
  }

  return resolvedLevels;
}

module.exports = {
  resolveApprovalPolicy,
  resolveApprovalChain
};

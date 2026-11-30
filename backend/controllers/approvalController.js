// backend/controllers/approvalController.js
const db = require('../db');
const { createNotification } = require('../services/notificationService');
const { logActivity } = require('../utils/activityLogger');
const { sendApprovalDecisionNotification } = require('../services/approvalEmailService');

// Helper to check permissions
const checkManagePermission = (req) => {
  const { role, permissions } = req.user || {};
  if (role === 'Super Admin') return true;
  if (permissions && permissions.canManageApprovalPolicies === true) return true;
  return false;
};

// Helper to check for duplicate/conflicting active policies for the same scope + action_type
const checkDuplicatePolicy = async ({ scope_code, scope_ref_id, resource_type, action_type, is_template_policy = 0, excludePolicyId = null }) => {
  let query = `
    SELECT p.*, 
           CONCAT(u.firstname, ' ', u.lastname) as approver_user_name, 
           u.email as approver_user_email,
           r.name as approver_role_name,
           st.code as scope_code
    FROM approval_policies p
    JOIN approval_scope_types st ON p.scope_type_id = st.id
    LEFT JOIN userstable u ON p.approver_ref = u.id AND p.approver_type = 'SPECIFIC_USER'
    LEFT JOIN roles r ON p.approver_ref = r.id AND p.approver_type = 'ROLE'
    WHERE st.code = ?
      AND (p.resource_type = ? OR p.resource_type = 'BOTH' OR ? = 'BOTH')
      AND (p.action_type = ? OR p.action_type = 'ALL' OR ? = 'ALL')
      AND p.is_active = 1
      AND COALESCE(p.is_template_policy, 0) = ?
  `;
  const params = [scope_code, resource_type, resource_type, action_type, action_type, is_template_policy ? 1 : 0];

  const parsedRefId = scope_ref_id ? parseInt(scope_ref_id) : null;
  if (scope_code === 'GLOBAL' || !parsedRefId) {
    query += ` AND (p.scope_ref_id IS NULL OR p.scope_ref_id = 0)`;
  } else {
    query += ` AND p.scope_ref_id = ?`;
    params.push(parsedRefId);
  }

  if (excludePolicyId) {
    query += ` AND p.id != ?`;
    params.push(parseInt(excludePolicyId));
  }

  query += ` LIMIT 1`;

  const [rows] = await db.query(query, params);
  if (rows.length > 0) {
    const existing = rows[0];
    let approverLabel = 'Designated Approver';
    if (existing.approver_type === 'SPECIFIC_USER' && existing.approver_user_name) {
      approverLabel = existing.approver_user_email 
        ? `${existing.approver_user_name} (${existing.approver_user_email})`
        : existing.approver_user_name;
    } else if (existing.approver_type === 'ROLE' && existing.approver_role_name) {
      approverLabel = `Role: ${existing.approver_role_name}`;
    } else if (existing.approver_type === 'TEAM_LEAD') {
      approverLabel = 'Team Lead';
    } else if (existing.approver_type === 'MANAGER_OF_REQUESTER') {
      approverLabel = 'Requester Manager';
    }

    return {
      hasDuplicate: true,
      existingPolicy: existing,
      approverLabel
    };
  }

  return { hasDuplicate: false };
};

// Self-healing schema migration for multi-level approval hierarchy & template policies
let hierarchySchemaEnsured = false;
const ensureHierarchySchema = async () => {
  if (hierarchySchemaEnsured) return;
  try {
    const [pCols] = await db.query("SHOW COLUMNS FROM approval_policies LIKE 'approval_levels'");
    if (pCols.length === 0) {
      await db.query("ALTER TABLE approval_policies ADD COLUMN approval_levels JSON DEFAULT NULL");
      console.log("✅ [auto-migrate] Added approval_levels column to approval_policies");
    }
  } catch (e) {
    console.warn("[auto-migrate] approval_policies alter warning:", e.message);
  }

  try {
    const [rCols] = await db.query("SHOW COLUMNS FROM approval_requests LIKE 'levels_snapshot'");
    if (rCols.length === 0) {
      try { await db.query("ALTER TABLE approval_requests ADD COLUMN current_level INT DEFAULT 1"); } catch (e1) {}
      try { await db.query("ALTER TABLE approval_requests ADD COLUMN total_levels INT DEFAULT 1"); } catch (e2) {}
      try { await db.query("ALTER TABLE approval_requests ADD COLUMN levels_snapshot JSON DEFAULT NULL"); } catch (e3) {}
      console.log("✅ [auto-migrate] Added multi-level columns to approval_requests");
    }
  } catch (e) {
    console.warn("[auto-migrate] approval_requests alter warning:", e.message);
  }

  try {
    const [aCols] = await db.query("SHOW COLUMNS FROM approval_request_actions LIKE 'level'");
    if (aCols.length === 0) {
      await db.query("ALTER TABLE approval_request_actions ADD COLUMN level INT DEFAULT 1");
      console.log("✅ [auto-migrate] Added level column to approval_request_actions");
    }
  } catch (e) {
    console.warn("[auto-migrate] approval_request_actions alter warning:", e.message);
  }

  try {
    const [tpCols] = await db.query("SHOW COLUMNS FROM approval_policies LIKE 'is_template_policy'");
    if (tpCols.length === 0) {
      await db.query("ALTER TABLE approval_policies ADD COLUMN is_template_policy TINYINT(1) DEFAULT 0");
      console.log("✅ [auto-migrate] Added is_template_policy column to approval_policies");
    }
  } catch (e) {
    console.warn("[auto-migrate] is_template_policy alter warning:", e.message);
  }

  try {
    const [ttCols] = await db.query("SHOW COLUMNS FROM approval_policies LIKE 'template_targets'");
    if (ttCols.length === 0) {
      await db.query("ALTER TABLE approval_policies ADD COLUMN template_targets JSON DEFAULT NULL");
      console.log("✅ [auto-migrate] Added template_targets column to approval_policies");
    }
  } catch (e) {
    console.warn("[auto-migrate] template_targets alter warning:", e.message);
  }

  try {
    await db.query("ALTER TABLE approval_policies MODIFY COLUMN resource_type VARCHAR(50) DEFAULT 'BOTH'");
    await db.query("ALTER TABLE approval_requests MODIFY COLUMN resource_type VARCHAR(50) NOT NULL");
  } catch (e) {}

  hierarchySchemaEnsured = true;
};

// Create a new policy
exports.createPolicy = async (req, res) => {
  if (!checkManagePermission(req)) {
    return res.status(403).json({ message: 'Access denied: You do not have permission to manage approval policies.' });
  }

  await ensureHierarchySchema();

  const {
    policy_name,
    scope_code, // RESOURCE, TEAM, ROLE, USER, GLOBAL
    scope_ref_id,
    resource_type,
    file_type_filter,
    tag_filter,
    action_type,
    condition_json,
    inheritance_mode,
    approver_type,
    approver_ref,
    escalation_after_hours,
    escalate_to_user_id,
    approval_levels,
    is_template_policy,
    template_targets
  } = req.body;

  const created_by = req.user?.userId || req.user?.id;
  if (!created_by) {
    return res.status(401).json({ message: 'User ID missing from authentication token.' });
  }

  const isTemplatePol = Boolean(is_template_policy);
  let finalTemplateTargets = null;
  if (isTemplatePol) {
    if (!template_targets) {
      return res.status(400).json({ message: 'Template policy must specify folder or template targets.' });
    }
    finalTemplateTargets = typeof template_targets === 'string' ? JSON.parse(template_targets) : template_targets;
    const hasFolder = Array.isArray(finalTemplateTargets?.folder_ids) && finalTemplateTargets.folder_ids.length > 0;
    const hasTmpl = Array.isArray(finalTemplateTargets?.template_ids) && finalTemplateTargets.template_ids.length > 0;
    if (!hasFolder && !hasTmpl) {
      return res.status(400).json({ message: 'Please select at least one template folder or template document.' });
    }
  }

  let finalApproverType = approver_type;
  let finalApproverRef = approver_ref;
  let finalEscalationHours = escalation_after_hours;
  let finalEscalateUserId = escalate_to_user_id;

  if (Array.isArray(approval_levels) && approval_levels.length > 0) {
    finalApproverType = approval_levels[0].approver_type || finalApproverType;
    finalApproverRef = approval_levels[0].approver_ref || finalApproverRef;
    finalEscalationHours = approval_levels[0].escalation_after_hours !== undefined ? approval_levels[0].escalation_after_hours : finalEscalationHours;
    finalEscalateUserId = approval_levels[0].escalate_to_user_id !== undefined ? approval_levels[0].escalate_to_user_id : finalEscalateUserId;
  }

  if (!policy_name || !scope_code || !resource_type || !action_type || !finalApproverType) {
    return res.status(400).json({ message: 'Missing required policy fields.' });
  }

  if (finalEscalationHours && parseInt(finalEscalationHours) < 0) {
    return res.status(400).json({ message: 'Auto-escalate request timeline cannot be negative.' });
  }

  if (condition_json && condition_json.conditions) {
    const sizeCond = condition_json.conditions.find(c => c.field === 'file_size_mb');
    if (sizeCond && parseFloat(sizeCond.value) < 0) {
      return res.status(400).json({ message: 'File size limit cannot be negative.' });
    }
  }

  try {
    const [existingName] = await db.query(
      "SELECT id FROM approval_policies WHERE LOWER(TRIM(policy_name)) = LOWER(TRIM(?)) LIMIT 1",
      [policy_name]
    );
    if (existingName.length > 0) {
      return res.status(409).json({ message: "An approval policy with this name already exists." });
    }

    // Check duplicate active policy for the same scope + action_type
    const dupCheck = await checkDuplicatePolicy({
      scope_code,
      scope_ref_id,
      resource_type,
      action_type,
      is_template_policy: isTemplatePol ? 1 : 0
    });

    if (dupCheck.hasDuplicate) {
      return res.status(409).json({
        message: `An active approval policy already exists for target ${scope_code} and "${action_type}" action (Approver: ${dupCheck.approverLabel}, Policy: "${dupCheck.existingPolicy.policy_name}"). Duplicate policies for the same action are not allowed.`
      });
    }

    // Resolve scope_type_id from code
    const [scopes] = await db.query("SELECT id FROM approval_scope_types WHERE code = ?", [scope_code]);
    if (scopes.length === 0) {
      return res.status(400).json({ message: 'Invalid scope code.' });
    }
    const scope_type_id = scopes[0].id;

    const [result] = await db.query(
      `INSERT INTO approval_policies (
        policy_name, scope_type_id, scope_ref_id, resource_type, file_type_filter, 
        tag_filter, action_type, condition_json, inheritance_mode, is_active, 
        approver_type, approver_ref, approval_levels, escalation_after_hours, escalate_to_user_id, created_by,
        is_template_policy, template_targets
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        policy_name,
        scope_type_id,
        scope_ref_id ? parseInt(scope_ref_id) : null,
        resource_type,
        file_type_filter ? JSON.stringify(file_type_filter) : null,
        tag_filter ? JSON.stringify(tag_filter) : null,
        action_type,
        condition_json ? JSON.stringify(condition_json) : null,
        inheritance_mode || 'INHERIT_TO_CHILDREN',
        finalApproverType,
        finalApproverRef ? String(finalApproverRef) : null,
        approval_levels ? JSON.stringify(approval_levels) : null,
        finalEscalationHours ? parseInt(finalEscalationHours) : null,
        finalEscalateUserId ? parseInt(finalEscalateUserId) : null,
        created_by,
        isTemplatePol ? 1 : 0,
        finalTemplateTargets ? JSON.stringify(finalTemplateTargets) : null
      ]
    );

    logActivity({
      userId: created_by,
      module: isTemplatePol ? "TEMPLATE" : "APPROVAL",
      action: "CREATE",
      entityType: "policy",
      entityId: result.insertId,
      description: `Created approval policy "${policy_name}"${isTemplatePol ? " (Template Policy)" : ""}`,
      newValue: req.body,
      req
    });

    res.status(201).json({ message: 'Policy created successfully.', policyId: result.insertId });

  } catch (err) {
    console.error("Error creating approval policy:", err);
    res.status(500).json({ message: err.sqlMessage || err.message || 'Server error', error: err.message });
  }
};

// Get all active policies
exports.getPolicies = async (req, res) => {
  try {
    await ensureHierarchySchema();
    const [policies] = await db.query(
      `SELECT p.*, 
              st.code as scope_code, 
              st.priority as scope_priority,
              r.name as scope_role_name,
              g.name as scope_team_name,
              CONCAT(u.firstname, ' ', u.lastname) as scope_user_name,
              d.filename as scope_file_name,
              f.name as scope_folder_name,
              CONCAT(au.firstname, ' ', au.lastname) as approver_user_name,
              ar.name as approver_role_name,
              CONCAT(eu.firstname, ' ', eu.lastname) as escalate_user_name
       FROM approval_policies p
       JOIN approval_scope_types st ON p.scope_type_id = st.id
       LEFT JOIN roles r ON p.scope_ref_id = r.id AND st.code = 'ROLE'
       LEFT JOIN user_groups g ON p.scope_ref_id = g.id AND st.code = 'TEAM'
       LEFT JOIN userstable u ON p.scope_ref_id = u.id AND st.code = 'USER'
       LEFT JOIN documents d ON p.scope_ref_id = d.id AND st.code = 'RESOURCE' AND p.resource_type = 'FILE'
       LEFT JOIN folders f ON p.scope_ref_id = f.id AND st.code = 'RESOURCE' AND p.resource_type = 'FOLDER'
       LEFT JOIN userstable au ON p.approver_ref = au.id AND p.approver_type = 'SPECIFIC_USER'
       LEFT JOIN roles ar ON p.approver_ref = ar.id AND p.approver_type = 'ROLE'
       LEFT JOIN userstable eu ON p.escalate_to_user_id = eu.id
       ORDER BY st.priority DESC, p.id DESC`
    );

    // Enrich template policies with target names for quick display
    for (const p of policies) {
      if (p.is_template_policy && p.template_targets) {
        try {
          const targets = typeof p.template_targets === 'string' ? JSON.parse(p.template_targets) : p.template_targets;
          let targetFolderNames = [];
          let targetTemplateNames = [];
          if (Array.isArray(targets?.folder_ids) && targets.folder_ids.length > 0) {
            const [fRows] = await db.query("SELECT id, name FROM template_folders WHERE id IN (?)", [targets.folder_ids]);
            targetFolderNames = fRows.map(f => f.name);
          }
          if (Array.isArray(targets?.template_ids) && targets.template_ids.length > 0) {
            const [tRows] = await db.query("SELECT id, name, filename FROM templates WHERE id IN (?)", [targets.template_ids]);
            targetTemplateNames = tRows.map(t => t.name || t.filename);
          }
          p.target_folder_names = targetFolderNames;
          p.target_template_names = targetTemplateNames;
          p.target_summary = `${targetFolderNames.length} folder(s), ${targetTemplateNames.length} template(s)`;
        } catch (e) {}
      }
    }

    console.log("[getPolicies] Policies in DB:", policies.length);
    res.json(policies);
  } catch (err) {
    console.error("Error fetching approval policies:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Update an existing policy
exports.updatePolicy = async (req, res) => {
  if (!checkManagePermission(req)) {
    return res.status(403).json({ message: 'Access denied: You do not have permission to manage approval policies.' });
  }

  await ensureHierarchySchema();

  const { id } = req.params;
  const {
    policy_name,
    scope_code,
    scope_ref_id,
    resource_type,
    file_type_filter,
    tag_filter,
    action_type,
    condition_json,
    inheritance_mode,
    is_active,
    approver_type,
    approver_ref,
    escalation_after_hours,
    escalate_to_user_id,
    approval_levels,
    is_template_policy,
    template_targets
  } = req.body;

  let finalApproverType = approver_type;
  let finalApproverRef = approver_ref;
  let finalEscalationHours = escalation_after_hours;
  let finalEscalateUserId = escalate_to_user_id;

  if (Array.isArray(approval_levels) && approval_levels.length > 0) {
    finalApproverType = approval_levels[0].approver_type || finalApproverType;
    finalApproverRef = approval_levels[0].approver_ref || finalApproverRef;
    finalEscalationHours = approval_levels[0].escalation_after_hours !== undefined ? approval_levels[0].escalation_after_hours : finalEscalationHours;
    finalEscalateUserId = approval_levels[0].escalate_to_user_id !== undefined ? approval_levels[0].escalate_to_user_id : finalEscalateUserId;
  }

  if (finalEscalationHours && parseInt(finalEscalationHours) < 0) {
    return res.status(400).json({ message: 'Auto-escalate request timeline cannot be negative.' });
  }

  if (condition_json && condition_json.conditions) {
    const sizeCond = condition_json.conditions.find(c => c.field === 'file_size_mb');
    if (sizeCond && parseFloat(sizeCond.value) < 0) {
      return res.status(400).json({ message: 'File size limit cannot be negative.' });
    }
  }

  try {
    if (policy_name) {
      const [existingName] = await db.query(
        "SELECT id FROM approval_policies WHERE LOWER(TRIM(policy_name)) = LOWER(TRIM(?)) AND id != ? LIMIT 1",
        [policy_name, id]
      );
      if (existingName.length > 0) {
        return res.status(409).json({ message: "An approval policy with this name already exists." });
      }
    }

    const [existing] = await db.query(
      `SELECT p.*, st.code as scope_code FROM approval_policies p JOIN approval_scope_types st ON p.scope_type_id = st.id WHERE p.id = ?`,
      [id]
    );
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Policy not found.' });
    }

    const targetScopeCode = scope_code || existing[0].scope_code;
    const targetScopeRefId = scope_ref_id !== undefined ? scope_ref_id : existing[0].scope_ref_id;
    const targetResourceType = resource_type || existing[0].resource_type;
    const targetActionType = action_type || existing[0].action_type;
    const targetIsTemplate = is_template_policy !== undefined ? (is_template_policy ? 1 : 0) : existing[0].is_template_policy;

    // Check duplicate active policy for the same scope + action_type
    const dupCheck = await checkDuplicatePolicy({
      scope_code: targetScopeCode,
      scope_ref_id: targetScopeRefId,
      resource_type: targetResourceType,
      action_type: targetActionType,
      is_template_policy: targetIsTemplate,
      excludePolicyId: id
    });

    if (dupCheck.hasDuplicate) {
      return res.status(409).json({
        message: `An active approval policy already exists for target ${targetScopeCode} and "${targetActionType}" action (Approver: ${dupCheck.approverLabel}, Policy: "${dupCheck.existingPolicy.policy_name}"). Duplicate policies for the same action are not allowed.`
      });
    }

    // Resolve scope_type_id if scope_code is provided
    let scope_type_id = null;
    if (scope_code) {
      const [scopes] = await db.query("SELECT id FROM approval_scope_types WHERE code = ?", [scope_code]);
      if (scopes.length > 0) {
        scope_type_id = scopes[0].id;
      }
    }

    const finalTemplateTargets = template_targets !== undefined 
      ? (template_targets ? JSON.stringify(template_targets) : null) 
      : (existing[0].template_targets ? JSON.stringify(existing[0].template_targets) : null);

    await db.query(
      `UPDATE approval_policies SET
        policy_name = COALESCE(?, policy_name),
        scope_type_id = COALESCE(?, scope_type_id),
        scope_ref_id = ?,
        resource_type = COALESCE(?, resource_type),
        file_type_filter = ?,
        tag_filter = ?,
        action_type = COALESCE(?, action_type),
        condition_json = ?,
        inheritance_mode = COALESCE(?, inheritance_mode),
        is_active = COALESCE(?, is_active),
        approver_type = COALESCE(?, approver_type),
        approver_ref = ?,
        approval_levels = ?,
        escalation_after_hours = ?,
        escalate_to_user_id = ?,
        is_template_policy = COALESCE(?, is_template_policy),
        template_targets = ?
       WHERE id = ?`,
      [
        policy_name,
        scope_type_id,
        scope_ref_id ? parseInt(scope_ref_id) : null,
        resource_type,
        file_type_filter ? JSON.stringify(file_type_filter) : null,
        tag_filter ? JSON.stringify(tag_filter) : null,
        action_type,
        condition_json ? JSON.stringify(condition_json) : null,
        inheritance_mode,
        is_active,
        finalApproverType,
        finalApproverRef ? String(finalApproverRef) : null,
        approval_levels ? JSON.stringify(approval_levels) : null,
        finalEscalationHours ? parseInt(finalEscalationHours) : null,
        finalEscalateUserId ? parseInt(finalEscalateUserId) : null,
        is_template_policy !== undefined ? (is_template_policy ? 1 : 0) : null,
        finalTemplateTargets,
        id
      ]
    );

    logActivity({
      userId: req.user.userId,
      module: targetIsTemplate ? "TEMPLATE" : "APPROVAL",
      action: "UPDATE",
      entityType: "policy",
      entityId: id,
      description: `Updated approval policy "${policy_name || existing[0].policy_name}"`,
      newValue: req.body,
      req
    });

    res.json({ message: 'Policy updated successfully.' });

  } catch (err) {
    console.error("Error updating approval policy:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Toggle policy active status
exports.togglePolicyActive = async (req, res) => {
  if (!checkManagePermission(req)) {
    return res.status(403).json({ message: 'Access denied.' });
  }
  const { id } = req.params;
  const { is_active } = req.body;

  try {
    await db.query("UPDATE approval_policies SET is_active = ? WHERE id = ?", [is_active ? 1 : 0, id]);
    res.json({ message: `Policy ${is_active ? 'activated' : 'deactivated'} successfully.` });
  } catch (err) {
    console.error("Error toggling policy active state:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Delete a policy
exports.deletePolicy = async (req, res) => {
  if (!checkManagePermission(req)) {
    return res.status(403).json({ message: 'Access denied.' });
  }
  const { id } = req.params;
  try {
    await db.query("DELETE FROM approval_policies WHERE id = ?", [id]);
    res.json({ message: 'Policy deleted successfully.' });
  } catch (err) {
    console.error("Error deleting policy:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get file types dynamically + defaults
exports.getFileTypes = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT DISTINCT file_type 
       FROM documents 
       WHERE file_type IS NOT NULL AND file_type != '' AND is_deleted = 0`
    );
    const dbTypes = rows.map(r => r.file_type).filter(Boolean);
    const defaultTypes = ['SOP', 'Service Record', 'Confidential', 'Legal'];

    // Merge and remove duplicates
    const combined = Array.from(new Set([...dbTypes, ...defaultTypes])).sort();
    res.json(combined);
  } catch (err) {
    console.error("Error fetching file types:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get template tree (folders + templates) for template policy targeting
exports.getTemplateTree = async (req, res) => {
  try {
    const [folders] = await db.query(
      "SELECT id, name, parent_id, storage_folder_id FROM template_folders WHERE is_deleted = 0 ORDER BY name ASC"
    );
    const [templates] = await db.query(
      "SELECT id, name, filename, folder_id, file_type, size FROM templates WHERE is_deleted = 0 ORDER BY name ASC, filename ASC"
    );

    // Group templates by folder_id (null for root templates)
    const folderMap = new Map();
    folders.forEach(f => {
      folderMap.set(f.id, {
        ...f,
        type: 'folder',
        templates: [],
        children: []
      });
    });

    const rootTemplates = [];
    templates.forEach(t => {
      const templateItem = {
        ...t,
        type: 'template',
        displayName: t.name || t.filename
      };
      if (t.folder_id && folderMap.has(t.folder_id)) {
        folderMap.get(t.folder_id).templates.push(templateItem);
      } else {
        rootTemplates.push(templateItem);
      }
    });

    // Build hierarchy of folders (root folders and subfolders)
    const rootFolders = [];
    folders.forEach(f => {
      const node = folderMap.get(f.id);
      if (f.parent_id && folderMap.has(f.parent_id)) {
        folderMap.get(f.parent_id).children.push(node);
      } else {
        rootFolders.push(node);
      }
    });

    res.json({
      folders: rootFolders,
      allFolders: folders,
      rootTemplates,
      allTemplates: templates
    });
  } catch (err) {
    console.error("Error fetching template tree:", err);
    res.status(500).json({ message: "Server error fetching template tree" });
  }
};

// Get pending approval requests for current approver
exports.getPendingRequests = async (req, res) => {
  const userId = req.user?.userId || req.user?.id;
  const userRole = req.user?.role;
  const isSuperAdmin = userRole === 'Super Admin';

  try {
    try {
      const { processPendingEscalations } = require('../services/escalationService');
      await processPendingEscalations();
    } catch (escErr) {
      console.warn("Could not process escalations:", escErr.message);
    }

    const query = `
      SELECT r.*, 
             u.firstname as requester_firstname, u.lastname as requester_lastname, u.email as requester_email,
             COALESCE(d.filename, tmpl.name, tmpl.filename) as doc_name, 
             COALESCE(d.size, tmpl.size) as doc_size, 
             COALESCE(d.file_type, tmpl.file_type) as doc_file_type,
             COALESCE(f.name, tmpl_f.name) as folder_name,
             p.policy_name, p.escalation_after_hours, p.escalate_to_user_id,
             CONCAT(eu.firstname, ' ', eu.lastname) as escalate_user_name,
             CONCAT(orig_u.firstname, ' ', orig_u.lastname) as original_approver_name
      FROM approval_requests r
      LEFT JOIN userstable u ON r.requested_by = u.id
      LEFT JOIN approval_policies p ON r.policy_id = p.id
      LEFT JOIN userstable eu ON p.escalate_to_user_id = eu.id
      LEFT JOIN userstable orig_u ON r.original_approver_id = orig_u.id
      LEFT JOIN documents d ON r.resource_id = d.id AND r.resource_type = 'FILE'
      LEFT JOIN folders f ON r.resource_id = f.id AND r.resource_type = 'FOLDER'
      LEFT JOIN templates tmpl ON r.resource_id = tmpl.id AND r.resource_type IN ('TEMPLATE', 'TEMPLATE_FILE')
      LEFT JOIN template_folders tmpl_f ON r.resource_id = tmpl_f.id AND r.resource_type = 'TEMPLATE_FOLDER'
      WHERE (r.approver_id = ? OR ? = 1) AND r.status = 'PENDING'
      ORDER BY r.id DESC
    `;
    const [requests] = await db.query(query, [userId, isSuperAdmin ? 1 : 0]);
    res.json(requests || []);
  } catch (err) {
    console.error("Error fetching pending approval requests:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Approve or Reject request
exports.decideRequest = async (req, res) => {
  const { id } = req.params; // Request ID
  const { decision, comment } = req.body; // APPROVED or REJECTED
  const approverId = req.user?.userId || req.user?.id;

  if (!decision || !['APPROVED', 'REJECTED'].includes(decision)) {
    return res.status(400).json({ message: 'Invalid decision. Must be APPROVED or REJECTED.' });
  }

  try {
    // Verify that the request is pending and the user is the assigned approver (or Super Admin fallback)
    const [requests] = await db.query("SELECT * FROM approval_requests WHERE id = ?", [id]);
    if (requests.length === 0) {
      return res.status(404).json({ message: 'Approval request not found.' });
    }
    const request = requests[0];

    if (request.status !== 'PENDING') {
      return res.status(400).json({ message: `Request has already been resolved with status: ${request.status}` });
    }

    if (request.approver_id !== approverId && req.user.role !== 'Super Admin') {
      return res.status(403).json({ message: 'Access denied: You are not the designated approver for this request.' });
    }

    // Determine level and snapshot state
    let levelsChain = [];
    if (request.levels_snapshot) {
      try {
        levelsChain = typeof request.levels_snapshot === 'string'
          ? JSON.parse(request.levels_snapshot)
          : request.levels_snapshot;
      } catch (e) {}
    }

    const currentLevelNum = request.current_level || 1;
    const totalLevels = request.total_levels || (levelsChain.length > 0 ? levelsChain.length : 1);
    const approverDisplayName = `${req.user.firstname || ''} ${req.user.lastname || ''}`.trim() || req.user.email || 'Approver';

    // Insert action audit log with level number
    await db.query(
      "INSERT INTO approval_request_actions (request_id, approver_id, level, decision, comment) VALUES (?, ?, ?, ?, ?)",
      [id, approverId, currentLevelNum, decision, comment || null]
    );

    // Update current level in levels snapshot
    if (Array.isArray(levelsChain) && levelsChain.length >= currentLevelNum) {
      levelsChain[currentLevelNum - 1].status = decision;
      levelsChain[currentLevelNum - 1].decided_at = new Date().toISOString();
      levelsChain[currentLevelNum - 1].decision_comment = comment || null;
      levelsChain[currentLevelNum - 1].decided_by_user_id = approverId;
      levelsChain[currentLevelNum - 1].decided_by_name = approverDisplayName;
    }

    // Resolve resource name for email & notification
    let resourceName = 'Resource';
    if (request.metadata_snapshot) {
      try {
        const meta = typeof request.metadata_snapshot === 'string' ? JSON.parse(request.metadata_snapshot) : request.metadata_snapshot;
        if (meta.is_combo) {
          resourceName = meta.summary_name || `Batch (${meta.items?.length || meta.total_items} items)`;
        } else {
          resourceName = meta.filename || meta.name || resourceName;
        }
      } catch (e) {}
    }
    if (resourceName === 'Resource') {
      if (request.resource_type === 'FILE') {
        const [doc] = await db.query("SELECT filename FROM documents WHERE id = ?", [request.resource_id]);
        if (doc.length > 0) resourceName = doc[0].filename;
      } else if (request.resource_type === 'FOLDER') {
        const [fol] = await db.query("SELECT name FROM folders WHERE id = ?", [request.resource_id]);
        if (fol.length > 0) resourceName = fol[0].name;
      } else if (request.resource_type === 'TEMPLATE' || request.resource_type === 'TEMPLATE_FILE') {
        const [tmpl] = await db.query("SELECT name, filename FROM templates WHERE id = ?", [request.resource_id]);
        if (tmpl.length > 0) resourceName = tmpl[0].name || tmpl[0].filename;
      } else if (request.resource_type === 'TEMPLATE_FOLDER') {
        const [tfol] = await db.query("SELECT name FROM template_folders WHERE id = ?", [request.resource_id]);
        if (tfol.length > 0) resourceName = tfol[0].name;
      }
    }

    // Mark related notification as read for the approver
    try {
      await db.query(
        "UPDATE notifications SET is_read = 1 WHERE reference_table = 'approval_requests' AND reference_id = ? AND user_id = ?",
        [id, approverId]
      );
    } catch (notifErr) {
      console.warn("Could not mark approval notification read:", notifErr.message);
    }

    // -------------------------------------------------------------
    // CASE A: REJECTED AT ANY LEVEL -> WORKFLOW TERMINATES IMMEDIATELY
    // -------------------------------------------------------------
    if (decision === 'REJECTED') {
      await db.query(
        "UPDATE approval_requests SET status = 'REJECTED', resolved_at = CURRENT_TIMESTAMP, levels_snapshot = ? WHERE id = ?",
        [JSON.stringify(levelsChain), id]
      );

      // Notify requester of rejection
      const title = totalLevels > 1 ? `Request Rejected (Level ${currentLevelNum} of ${totalLevels})` : 'Request Rejected';
      const message = `Your request to ${request.action_type.toLowerCase()} the ${request.resource_type.toLowerCase()} "${resourceName}" was rejected at Level ${currentLevelNum} by ${approverDisplayName}. ${comment ? `Reason: "${comment}"` : ''}`;

      await createNotification({
        user_id: request.requested_by,
        event_type: 'APPROVAL_DECISION',
        reference_id: id,
        reference_table: 'approval_requests',
        title,
        message
      });

      sendApprovalDecisionNotification({
        requestId: id,
        requesterId: request.requested_by,
        approverUser: req.user,
        actionType: request.action_type,
        resourceType: request.resource_type,
        resourceName,
        decision: 'REJECTED',
        comment
      }).catch(emailErr => console.error("[decideRequest] Async rejection email send error:", emailErr));

      try {
        const { getIO } = require('../socket');
        const io = getIO();
        if (io) {
          io.emit("approvalUpdated", { requestId: id, decision: 'REJECTED', status: 'REJECTED' });
          io.emit("notificationUpdated", { userId: request.requested_by, requestId: id });
        }
      } catch (sockErr) {}

      logActivity({
        userId: approverId,
        module: "APPROVAL",
        action: "REJECT",
        entityType: "request",
        entityId: id,
        description: `Rejected approval request at Level ${currentLevelNum} for ${request.resource_type} (ID: ${request.resource_id})`,
        req
      });

      return res.json({ 
        message: `Request successfully rejected at Level ${currentLevelNum}.`, 
        decision: 'REJECTED', 
        status: 'REJECTED' 
      });
    }

    // -------------------------------------------------------------
    // CASE B: APPROVED AT INTERMEDIATE LEVEL -> ADVANCE TO NEXT LEVEL
    // -------------------------------------------------------------
    if (currentLevelNum < totalLevels) {
      const nextLevelNum = currentLevelNum + 1;
      const nextLevelDef = levelsChain[nextLevelNum - 1];

      if (nextLevelDef) {
        nextLevelDef.status = 'PENDING';
      }

      const nextApproverId = nextLevelDef?.approver_id || request.approver_id;

      await db.query(
        "UPDATE approval_requests SET current_level = ?, approver_id = ?, levels_snapshot = ? WHERE id = ?",
        [nextLevelNum, nextApproverId, JSON.stringify(levelsChain), id]
      );

      // 1. Notify Requester about Level progression
      await createNotification({
        user_id: request.requested_by,
        event_type: 'APPROVAL_PROGRESS',
        reference_id: id,
        reference_table: 'approval_requests',
        title: `Level ${currentLevelNum} Approved (Progressed to Level ${nextLevelNum})`,
        message: `Your request to ${request.action_type.toLowerCase()} "${resourceName}" was approved at Level ${currentLevelNum} by ${approverDisplayName} and advanced to Level ${nextLevelNum} (${nextLevelDef?.approver_name || 'Next Approver'}).`
      });

      // 2. In-App notification to Next Approver
      const nextLevelName = nextLevelDef?.level_name || `Level ${nextLevelNum}`;
      await createNotification({
        user_id: nextApproverId,
        event_type: 'PENDING_APPROVAL',
        reference_id: id,
        reference_table: 'approval_requests',
        title: `Approval Required (Level ${nextLevelNum} of ${totalLevels})`,
        message: `${approverDisplayName} has approved Level ${currentLevelNum}. Request to ${request.action_type.toLowerCase()} "${resourceName}" is now awaiting your sign-off for ${nextLevelName}.`
      });

      // 3. Email to Next Approver
      try {
        const { sendApprovalRequestNotification } = require('../services/approvalEmailService');
        sendApprovalRequestNotification({
          requestId: id,
          approverId: nextApproverId,
          requesterUser: { id: request.requested_by },
          actionType: request.action_type,
          resourceType: request.resource_type,
          resourceName,
          items: [{ id: request.resource_id, resource_type: request.resource_type, name: resourceName }],
          isCombo: false
        }).catch(e => console.warn("[decideRequest] Next level approver email notice error:", e.message));
      } catch (err) {}

      try {
        const { getIO } = require('../socket');
        const io = getIO();
        if (io) {
          io.emit("approvalUpdated", { requestId: id, decision: 'LEVEL_APPROVED', currentLevel: nextLevelNum });
          io.emit("notificationUpdated", { userId: nextApproverId, requestId: id });
        }
      } catch (sockErr) {}

      logActivity({
        userId: approverId,
        module: "APPROVAL",
        action: "STAGE_APPROVE",
        entityType: "request",
        entityId: id,
        description: `Approved Level ${currentLevelNum} of ${totalLevels} for ${request.resource_type} (ID: ${request.resource_id}). Advanced to Level ${nextLevelNum}.`,
        req
      });

      return res.json({ 
        message: `Level ${currentLevelNum} approved successfully. Request progressed to Level ${nextLevelNum}.`, 
        decision: 'LEVEL_APPROVED', 
        status: 'PENDING',
        current_level: nextLevelNum,
        total_levels: totalLevels
      });
    }

    // -------------------------------------------------------------
    // CASE C: FINAL LEVEL APPROVED -> CONCLUDE WORKFLOW & AUTO-EXECUTE
    // -------------------------------------------------------------
    await db.query(
      "UPDATE approval_requests SET status = 'APPROVED', resolved_at = CURRENT_TIMESTAMP, levels_snapshot = ? WHERE id = ?",
      [JSON.stringify(levelsChain), id]
    );

    // Notify requester of Final Approval
    const title = totalLevels > 1 ? `Request Fully Approved (${totalLevels} Levels Completed)` : 'Request Approved';
    const message = `Your request to ${request.action_type.toLowerCase()} the ${request.resource_type.toLowerCase()} "${resourceName}" has been fully approved across all ${totalLevels} level(s). ${comment ? `Final Review Comment: "${comment}"` : ''}`;

    await createNotification({
      user_id: request.requested_by,
      event_type: 'APPROVAL_DECISION',
      reference_id: id,
      reference_table: 'approval_requests',
      title,
      message
    });

    // Send email notification to requester
    sendApprovalDecisionNotification({
      requestId: id,
      requesterId: request.requested_by,
      approverUser: req.user,
      actionType: request.action_type,
      resourceType: request.resource_type,
      resourceName,
      decision: 'APPROVED',
      comment
    }).catch(emailErr => console.error("[decideRequest] Async final approval email send error:", emailErr));

    // AUTO-SHARE ENGINE: If approved and action was SHARE, auto-complete the share
    if (request.action_type === 'SHARE') {
      try {
        await executeAutoShare(request, req.user, req);
      } catch (shareErr) {
        console.error("Auto-share execution error:", shareErr);
      }
    }

    // Socket.io real-time broadcast to sync dashboards and notification drawers
    try {
      const { getIO } = require('../socket');
      const io = getIO();
      if (io) {
        io.emit("approvalUpdated", { requestId: id, decision: 'APPROVED', status: 'APPROVED' });
        io.emit("notificationUpdated", { userId: approverId, requestId: id });
        io.emit("notificationUpdated", { userId: request.requested_by, requestId: id });
      }
    } catch (sockErr) {}

    logActivity({
      userId: approverId,
      module: "APPROVAL",
      action: "APPROVED",
      entityType: "request",
      entityId: id,
      description: `Final approval granted for ${request.resource_type} (ID: ${request.resource_id}) across all ${totalLevels} level(s).`,
      req
    });

    res.json({ 
      message: `Request successfully approved across all levels.`, 
      decision: 'APPROVED', 
      status: 'APPROVED',
      current_level: currentLevelNum,
      total_levels: totalLevels
    });

  } catch (err) {
    console.error("Error resolving approval request:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get approval requests initiated by the current user (requester history)
exports.getMyRequests = async (req, res) => {
  const userId = req.user?.userId || req.user?.id;
  try {
    try {
      const { processPendingEscalations } = require('../services/escalationService');
      await processPendingEscalations();
    } catch (escErr) {
      console.warn("Could not process escalations:", escErr.message);
    }

    const query = `
      SELECT r.*, 
             COALESCE(d.filename, tmpl.name, tmpl.filename) as doc_name, 
             COALESCE(d.size, tmpl.size) as doc_size, 
             COALESCE(d.file_type, tmpl.file_type) as doc_file_type,
             COALESCE(f.name, tmpl_f.name) as folder_name,
             CONCAT(au.firstname, ' ', au.lastname) as approver_name,
             p.policy_name, p.escalation_after_hours, p.escalate_to_user_id, p.approval_levels,
             CONCAT(eu.firstname, ' ', eu.lastname) as escalate_user_name,
             CONCAT(orig_u.firstname, ' ', orig_u.lastname) as original_approver_name
      FROM approval_requests r
      LEFT JOIN approval_policies p ON r.policy_id = p.id
      LEFT JOIN userstable eu ON p.escalate_to_user_id = eu.id
      LEFT JOIN userstable orig_u ON r.original_approver_id = orig_u.id
      LEFT JOIN documents d ON r.resource_id = d.id AND r.resource_type = 'FILE'
      LEFT JOIN folders f ON r.resource_id = f.id AND r.resource_type = 'FOLDER'
      LEFT JOIN templates tmpl ON r.resource_id = tmpl.id AND r.resource_type IN ('TEMPLATE', 'TEMPLATE_FILE')
      LEFT JOIN template_folders tmpl_f ON r.resource_id = tmpl_f.id AND r.resource_type = 'TEMPLATE_FOLDER'
      LEFT JOIN userstable au ON r.approver_id = au.id
      WHERE r.requested_by = ?
      ORDER BY r.id DESC
    `;
    const [requests] = await db.query(query, [userId]);
    res.json(requests || []);
  } catch (err) {
    console.error("Error fetching user's own requests:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get approval requests resolved by the current user (approver history)
exports.getApproverHistory = async (req, res) => {
  const userId = req.user?.userId || req.user?.id;
  const userRole = req.user?.role;
  try {
    const isSuperAdmin = userRole === 'Super Admin';
    const query = isSuperAdmin
      ? `
        SELECT r.*, 
               u.firstname as requester_firstname, u.lastname as requester_lastname, u.email as requester_email,
               COALESCE(d.filename, tmpl.name, tmpl.filename) as doc_name, 
               COALESCE(d.size, tmpl.size) as doc_size, 
               COALESCE(d.file_type, tmpl.file_type) as doc_file_type,
               COALESCE(f.name, tmpl_f.name) as folder_name,
               act.comment as decision_comment, act.decided_at, act.level as action_level,
               p.policy_name, p.escalation_after_hours, p.approval_levels
        FROM approval_requests r
        LEFT JOIN userstable u ON r.requested_by = u.id
        LEFT JOIN approval_policies p ON r.policy_id = p.id
        LEFT JOIN documents d ON r.resource_id = d.id AND r.resource_type = 'FILE'
        LEFT JOIN folders f ON r.resource_id = f.id AND r.resource_type = 'FOLDER'
        LEFT JOIN templates tmpl ON r.resource_id = tmpl.id AND r.resource_type IN ('TEMPLATE', 'TEMPLATE_FILE')
        LEFT JOIN template_folders tmpl_f ON r.resource_id = tmpl_f.id AND r.resource_type = 'TEMPLATE_FOLDER'
        LEFT JOIN approval_request_actions act ON act.request_id = r.id
        WHERE r.status IN ('APPROVED', 'REJECTED')
        ORDER BY r.resolved_at DESC, r.id DESC
      `
      : `
        SELECT r.*, 
               u.firstname as requester_firstname, u.lastname as requester_lastname, u.email as requester_email,
               COALESCE(d.filename, tmpl.name, tmpl.filename) as doc_name, 
               COALESCE(d.size, tmpl.size) as doc_size, 
               COALESCE(d.file_type, tmpl.file_type) as doc_file_type,
               COALESCE(f.name, tmpl_f.name) as folder_name,
               act.comment as decision_comment, act.decided_at, act.level as action_level,
               p.policy_name, p.escalation_after_hours, p.approval_levels
        FROM approval_requests r
        LEFT JOIN userstable u ON r.requested_by = u.id
        LEFT JOIN approval_policies p ON r.policy_id = p.id
        LEFT JOIN documents d ON r.resource_id = d.id AND r.resource_type = 'FILE'
        LEFT JOIN folders f ON r.resource_id = f.id AND r.resource_type = 'FOLDER'
        LEFT JOIN templates tmpl ON r.resource_id = tmpl.id AND r.resource_type IN ('TEMPLATE', 'TEMPLATE_FILE')
        LEFT JOIN template_folders tmpl_f ON r.resource_id = tmpl_f.id AND r.resource_type = 'TEMPLATE_FOLDER'
        LEFT JOIN approval_request_actions act ON act.request_id = r.id AND act.approver_id = ?
        WHERE r.status IN ('APPROVED', 'REJECTED')
          AND (act.approver_id = ? OR r.approver_id = ?)
        ORDER BY r.resolved_at DESC, r.id DESC
      `;
    const params = isSuperAdmin ? [] : [userId, userId, userId];
    const [history] = await db.query(query, params);
    res.json(history || []);
  } catch (err) {
    console.error("Error fetching approver history:", err);
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * Automatically execute document/folder sharing upon approval
 * and record detailed activity logs in System Audit Trail
 */
async function executeAutoShare(request, approverUser, req = null) {
  try {
    if (!request.metadata_snapshot) return;
    const meta = typeof request.metadata_snapshot === 'string'
      ? JSON.parse(request.metadata_snapshot)
      : request.metadata_snapshot;

    const payload = meta.originalPayload;
    if (!payload) {
      console.log(`ℹ️ [autoShare] No originalPayload found in Request #${request.id}`);
      return;
    }

    console.log(`🚀 [autoShare] Executing auto-share for approved Request #${request.id}`);

    const isFolder = request.resource_type === 'FOLDER';
    const sharedBy = request.requested_by;
    const approverDisplayName = approverUser
      ? `${approverUser.firstname || ''} ${approverUser.lastname || ''}`.trim() || approverUser.email || 'Approver'
      : 'Approver';

    // 1. Resolve resource names
    let defaultItemName = meta.filename || meta.name || null;
    if (!defaultItemName) {
      if (isFolder) {
        const [fRows] = await db.query("SELECT name FROM folders WHERE id = ?", [request.resource_id]);
        if (fRows.length > 0) defaultItemName = fRows[0].name;
      } else {
        const [dRows] = await db.query("SELECT filename FROM documents WHERE id = ?", [request.resource_id]);
        if (dRows.length > 0) defaultItemName = dRows[0].filename;
      }
    }
    defaultItemName = defaultItemName || (isFolder ? "Folder" : "Document");

    // 2. Extract Document IDs and Folder IDs
    let docIds = [];
    if (!isFolder) {
      if (Array.isArray(payload.documentIds) && payload.documentIds.length > 0) {
        docIds = payload.documentIds.map(Number).filter(Boolean);
      } else if (payload.documentId) {
        docIds = [Number(payload.documentId)];
      } else if (request.resource_id) {
        docIds = [Number(request.resource_id)];
      }
    }

    let folderIds = [];
    if (isFolder) {
      if (Array.isArray(payload.folderIds) && payload.folderIds.length > 0) {
        folderIds = payload.folderIds.map(Number).filter(Boolean);
      } else if (payload.folderId) {
        folderIds = [Number(payload.folderId)];
      } else if (request.resource_id) {
        folderIds = [Number(request.resource_id)];
      }
    }

    // Support combo items if present in metadata_snapshot
    if (meta.items && Array.isArray(meta.items)) {
      meta.items.forEach((it) => {
        const itType = String(it.resource_type || it.resourceType || '').toUpperCase();
        const itId = Number(it.id || it.originalId);
        if (itId) {
          if (itType === 'FOLDER') {
            folderIds.push(itId);
          } else {
            docIds.push(itId);
          }
        }
      });
      docIds = [...new Set(docIds)];
      folderIds = [...new Set(folderIds)];
    }

    // Map document names
    const docNamesMap = {};
    if (docIds.length > 0) {
      const [docsData] = await db.query("SELECT id, filename FROM documents WHERE id IN (?)", [docIds]);
      docsData.forEach((d) => { docNamesMap[d.id] = d.filename; });
    }

    // Map folder names
    const folderNamesMap = {};
    if (folderIds.length > 0) {
      const [foldersData] = await db.query("SELECT id, name FROM folders WHERE id IN (?)", [folderIds]);
      foldersData.forEach((f) => { folderNamesMap[f.id] = f.name; });
    }

    // 3. Extract Recipients
    let rawRecipients = [];
    if (Array.isArray(payload.sharedTo) && payload.sharedTo.length > 0) {
      rawRecipients = payload.sharedTo;
    } else if (Array.isArray(payload.users) && payload.users.length > 0) {
      rawRecipients = payload.users;
    } else if (Array.isArray(payload.userIds) && payload.userIds.length > 0) {
      rawRecipients = payload.userIds.map((uid) => ({ id: uid, type: 'user' }));
    } else if (payload.userId) {
      rawRecipients = [{ id: payload.userId, type: 'user' }];
    } else if (payload.shared_to || payload.sharedToUser) {
      rawRecipients = [{ id: payload.shared_to || payload.sharedToUser, type: 'user' }];
    }

    if (Array.isArray(payload.groups) && payload.groups.length > 0) {
      payload.groups.forEach((g) => {
        const gid = typeof g === 'object' ? (g.id || g.groupId) : Number(g);
        if (gid) rawRecipients.push({ id: gid, type: 'group', role: g.role || payload.role });
      });
    } else if (payload.groupId) {
      rawRecipients.push({ id: Number(payload.groupId), type: 'group', role: payload.role });
    }

    const recipients = rawRecipients.map((r) => {
      if (typeof r === 'number' || typeof r === 'string') {
        return { id: Number(r), type: 'user' };
      }
      return r;
    });

    // Pre-fetch User Details
    const userIdsToFetch = recipients
      .filter((r) => r.type !== 'group' && (r.id || r.userId))
      .map((r) => Number(r.id || r.userId))
      .filter(Boolean);

    const userNamesMap = {};
    if (userIdsToFetch.length > 0) {
      const [uRows] = await db.query(
        "SELECT id, firstname, lastname, email FROM userstable WHERE id IN (?)",
        [userIdsToFetch]
      );
      uRows.forEach((u) => {
        const fullName = `${u.firstname || ''} ${u.lastname || ''}`.trim();
        userNamesMap[u.id] = fullName ? `${fullName} (${u.email})` : u.email;
      });
    }

    // Pre-fetch Group Details
    const groupIdsToFetch = recipients
      .filter((r) => r.type === 'group' && (r.id || r.groupId))
      .map((r) => Number(r.id || r.groupId))
      .filter(Boolean);

    const groupNamesMap = {};
    if (groupIdsToFetch.length > 0) {
      const [gRows] = await db.query("SELECT id, name FROM user_groups WHERE id IN (?)", [groupIdsToFetch]);
      gRows.forEach((g) => { groupNamesMap[g.id] = g.name; });
    }

    // 4. Process Each Recipient
    for (let i = 0; i < recipients.length; i++) {
      const rec = recipients[i];
      const targetId = Number(rec.id || rec.userId || rec.groupId);
      const isGroup = rec.type === 'group';
      const targetRole = (payload.roles && payload.roles[i]) || rec.role || payload.role || 'Viewer';
      if (!targetId) continue;

      if (isGroup) {
        const groupName = groupNamesMap[targetId] || `Team #${targetId}`;

        if (isFolder) {
          for (const fId of folderIds) {
            const folderName = folderNamesMap[fId] || defaultItemName;
            await db.query(
              `INSERT INTO shared_folders (folder_id, shared_by, role, group_id)
               VALUES (?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE role = VALUES(role)`,
              [fId, sharedBy, targetRole, targetId]
            );

            // Also propagate to documents inside folder
            const [docsInFolder] = await db.query(
              "SELECT id FROM documents WHERE folder_id = ? AND is_deleted = 0",
              [fId]
            );
            for (const doc of docsInFolder) {
              await db.query(
                `INSERT INTO shared_documents (document_id, shared_by, role, group_id)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE role = VALUES(role)`,
                [doc.id, sharedBy, targetRole, targetId]
              );
            }

            // 🔥 LOG ACTIVITY FOR AUTO-SHARE FOLDER
            await logActivity({
              userId: sharedBy,
              module: "FOLDER",
              action: "SHARE",
              entityType: "folder",
              entityId: fId,
              targetUserId: null,
              description: `Auto-shared folder "${folderName}" with team "${groupName}" (${targetRole}) following manager approval by ${approverDisplayName}`,
              newValue: {
                folder_name: folderName,
                group_id: targetId,
                group_name: groupName,
                role: targetRole,
                approved_by: approverDisplayName,
                approver_id: approverUser.userId || approverUser.id,
                approval_request_id: request.id,
                auto_shared: true
              },
              req
            });
          }
        } else {
          for (const dId of docIds) {
            const docName = docNamesMap[dId] || defaultItemName;
            await db.query(
              `INSERT INTO shared_documents (document_id, shared_by, role, expiry_date, redaction_data, group_id)
               VALUES (?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE role = VALUES(role), expiry_date = VALUES(expiry_date), redaction_data = VALUES(redaction_data)`,
              [
                dId,
                sharedBy,
                targetRole,
                payload.expiryDate || null,
                payload.redactions ? JSON.stringify(payload.redactions) : null,
                targetId
              ]
            );

            // 🔥 LOG ACTIVITY FOR AUTO-SHARE DOCUMENT
            await logActivity({
              userId: sharedBy,
              module: "DOCUMENT",
              action: "SHARE",
              entityType: "document",
              entityId: dId,
              targetUserId: null,
              description: `Auto-shared document "${docName}" with team "${groupName}" (${targetRole}) following manager approval by ${approverDisplayName}`,
              newValue: {
                document_name: docName,
                group_id: targetId,
                group_name: groupName,
                role: targetRole,
                expiry_date: payload.expiryDate || null,
                approved_by: approverDisplayName,
                approver_id: approverUser.userId || approverUser.id,
                approval_request_id: request.id,
                auto_shared: true
              },
              req
            });
          }
        }

        // Send notifications to group members
        try {
          const [members] = await db.query(
            "SELECT user_id FROM group_members WHERE group_id = ?",
            [targetId]
          );
          for (const m of members) {
            if (m.user_id !== sharedBy) {
              await createNotification({
                user_id: m.user_id,
                event_type: isFolder ? "FOLDER_SHARED" : "DOCUMENT_SHARED",
                reference_id: request.resource_id,
                reference_table: isFolder ? "folders" : "documents",
                title: "New Team Item Shared",
                message: `A ${isFolder ? "folder" : "document"} has been shared with team "${groupName}" following manager approval.`
              });
            }
          }
        } catch (gNotifErr) {}

      } else {
        // Direct User Recipient
        const targetUserDisplay = userNamesMap[targetId] || `User #${targetId}`;

        if (isFolder) {
          for (const fId of folderIds) {
            const folderName = folderNamesMap[fId] || defaultItemName;
            await db.query(
              `INSERT INTO shared_folders (folder_id, shared_by, shared_to, role)
               VALUES (?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE role = VALUES(role)`,
              [fId, sharedBy, targetId, targetRole]
            );

            // Also propagate to documents inside folder
            const [docsInFolder] = await db.query(
              "SELECT id FROM documents WHERE folder_id = ? AND is_deleted = 0",
              [fId]
            );
            for (const doc of docsInFolder) {
              await db.query(
                `INSERT INTO shared_documents (document_id, shared_by, shared_to, role)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE role = VALUES(role)`,
                [doc.id, sharedBy, targetId, targetRole]
              );
            }

            // 🔥 LOG ACTIVITY FOR AUTO-SHARE FOLDER
            await logActivity({
              userId: sharedBy,
              module: "FOLDER",
              action: "SHARE",
              entityType: "folder",
              entityId: fId,
              targetUserId: targetId,
              description: `Auto-shared folder "${folderName}" with ${targetUserDisplay} (${targetRole}) following manager approval by ${approverDisplayName}`,
              newValue: {
                folder_name: folderName,
                shared_to: targetUserDisplay,
                target_user_id: targetId,
                role: targetRole,
                approved_by: approverDisplayName,
                approver_id: approverUser.userId || approverUser.id,
                approval_request_id: request.id,
                auto_shared: true
              },
              req
            });
          }
        } else {
          for (const dId of docIds) {
            const docName = docNamesMap[dId] || defaultItemName;
            await db.query(
              `INSERT INTO shared_documents (document_id, shared_by, shared_to, role, expiry_date, redaction_data)
               VALUES (?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE role = VALUES(role), expiry_date = VALUES(expiry_date), redaction_data = VALUES(redaction_data)`,
              [
                dId,
                sharedBy,
                targetId,
                targetRole,
                payload.expiryDate || null,
                payload.redactions ? JSON.stringify(payload.redactions) : null
              ]
            );

            // 🔥 LOG ACTIVITY FOR AUTO-SHARE DOCUMENT
            await logActivity({
              userId: sharedBy,
              module: "DOCUMENT",
              action: "SHARE",
              entityType: "document",
              entityId: dId,
              targetUserId: targetId,
              description: `Auto-shared document "${docName}" with ${targetUserDisplay} (${targetRole}) following manager approval by ${approverDisplayName}`,
              newValue: {
                document_name: docName,
                shared_to: targetUserDisplay,
                target_user_id: targetId,
                role: targetRole,
                expiry_date: payload.expiryDate || null,
                approved_by: approverDisplayName,
                approver_id: approverUser.userId || approverUser.id,
                approval_request_id: request.id,
                auto_shared: true
              },
              req
            });
          }
        }

        // In-app notification to recipient
        await createNotification({
          user_id: targetId,
          event_type: isFolder ? "FOLDER_SHARED" : "DOCUMENT_SHARED",
          reference_id: request.resource_id,
          reference_table: isFolder ? "folders" : "documents",
          title: "New Item Shared With You",
          message: `A ${request.resource_type.toLowerCase()} "${defaultItemName}" has been shared with you following manager approval.`
        });
      }
    }

    // 5. External Share Notice (payload.recipient or payload.email)
    if (payload.recipient || payload.email) {
      const recipientEmail = payload.recipient || payload.email;
      const { sendEmail } = require('../services/approvalEmailService');
      const clientUrl = process.env.APP_URL || process.env.CLIENT_URL || process.env.FRONTEND_URL || 'http://localhost:3000';

      await sendEmail({
        to: recipientEmail,
        subject: `[Access Granted] Share Request Approved: ${defaultItemName}`,
        text: `Your share request for ${defaultItemName} has been approved by the manager. Access has been enabled.`,
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; background: #f8fafc;">
            <div style="max-width: 560px; margin: 0 auto; background: #fff; border-radius: 8px; padding: 24px; border: 1px solid #e2e8f0;">
              <h3 style="color: #0f9d58; margin-top: 0;">✅ Access Request Approved</h3>
              <p style="font-size: 14px; color: #334155;">
                The approval request for <strong>${defaultItemName}</strong> has been approved by <strong>${approverDisplayName}</strong>.
              </p>
              <p style="font-size: 14px; color: #334155;">
                Access has been granted (${payload.role || 'Viewer'}).
              </p>
              <div style="margin: 20px 0;">
                <a href="${clientUrl}" style="background: #1a73e8; color: #fff; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
                  Open In SnohDocs
                </a>
              </div>
            </div>
          </div>
        `
      }).catch((e) => console.warn("[autoShare] Recipient email notice error:", e.message));

      // 🔥 LOG ACTIVITY FOR EXTERNAL SHARE
      await logActivity({
        userId: sharedBy,
        module: isFolder ? "FOLDER" : "DOCUMENT",
        action: "SHARE",
        entityType: isFolder ? "folder" : "document",
        entityId: request.resource_id,
        targetUserId: null,
        description: `Auto-shared ${isFolder ? "folder" : "document"} "${defaultItemName}" with external recipient ${recipientEmail} (${payload.role || 'Viewer'}) following manager approval by ${approverDisplayName}`,
        newValue: {
          resource_name: defaultItemName,
          recipient_email: recipientEmail,
          role: payload.role || 'Viewer',
          approved_by: approverDisplayName,
          approver_id: approverUser.userId || approverUser.id,
          approval_request_id: request.id,
          auto_shared: true
        },
        req
      });
    }

    // 6. In-App Notification to Requester confirming auto-share concluded
    await createNotification({
      user_id: request.requested_by,
      event_type: 'AUTO_SHARE_COMPLETED',
      reference_id: request.id,
      reference_table: 'approval_requests',
      title: 'Auto-Share Completed',
      message: `Your share request for "${defaultItemName}" was approved and automatically shared with recipients.`
    });

    console.log(`✅ [autoShare] Auto-share successfully concluded and logged for Request #${request.id}`);
  } catch (err) {
    console.error(`❌ [autoShare] Auto-share failed for Request #${request.id}:`, err.message);
  }
}

/* =========================================================
   GET TEMPLATE TREE (FOR TEMPLATE POLICY TARGETING)
========================================================= */
exports.getTemplateTree = async (req, res) => {
  try {
    // 1. Fetch all active template folders
    const [folders] = await db.query(
      "SELECT id, name, parent_id, is_system FROM template_folders WHERE is_deleted = 0 ORDER BY name ASC"
    );

    // 2. Fetch all active templates
    const [templates] = await db.query(
      "SELECT id, name, filename, folder_id, is_system FROM templates WHERE is_deleted = 0 ORDER BY COALESCE(name, filename) ASC"
    );

    // Map templates by folder_id
    const templatesByFolder = {};
    const rootTemplates = [];

    templates.forEach((t) => {
      const fId = t.folder_id ? Number(t.folder_id) : null;
      if (fId) {
        if (!templatesByFolder[fId]) templatesByFolder[fId] = [];
        templatesByFolder[fId].push(t);
      } else {
        rootTemplates.push(t);
      }
    });

    // Build nested tree structure for folders
    const folderMap = {};
    folders.forEach((f) => {
      folderMap[f.id] = {
        ...f,
        children: [],
        templates: templatesByFolder[f.id] || []
      };
    });

    const tree = [];
    folders.forEach((f) => {
      if (f.parent_id && folderMap[f.parent_id]) {
        folderMap[f.parent_id].children.push(folderMap[f.id]);
      } else {
        tree.push(folderMap[f.id]);
      }
    });

    res.json({
      tree,
      rootTemplates,
      allFolders: folders,
      allTemplates: templates
    });
  } catch (err) {
    console.error("[GET_TEMPLATE_TREE] Error:", err);
    res.status(500).json({ message: "Failed to fetch template tree" });
  }
};
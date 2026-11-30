const db = require("../db");
const path = require("path");
const fs = require("fs");
const { generateFolderId } = require("../helpers/generateFolderId");
const {
  getRelativeFilePath,
  getAbsoluteFilePath,
  resolveFileFromDBPath,
  ensureFolders,
  normalizeFilePath
} = require("../helpers/fileHelper");
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");

/* =========================================================
   PERMISSION CHECK HELPER
========================================================= */
const checkCanManageTemplates = (user) => {
  if (!user) return false;
  if (user.role === "Super Admin") return true;
  if (user.permissions && user.permissions.canManageTemplates === true) return true;
  return false;
};

/* =========================================================
   HELPER: Get Human-Readable Disk Directory Path for a Template Folder
========================================================= */
const getTemplateFolderDiskPath = async (folderId) => {
  if (!folderId) {
    return path.join(process.cwd(), "uploads", "templates");
  }

  const folderNames = [];
  let currId = folderId;
  let safetyCounter = 0;

  while (currId && safetyCounter < 20) {
    safetyCounter++;
    const [rows] = await db.query(
      "SELECT id, name, parent_id FROM template_folders WHERE id = ? AND is_deleted = 0",
      [currId]
    );

    if (rows.length === 0) break;
    folderNames.unshift(rows[0].name.trim());
    currId = rows[0].parent_id;
  }

  return path.join(process.cwd(), "uploads", "templates", ...folderNames);
};

/* =========================================================
   GET ALL TEMPLATE FOLDERS AND TEMPLATES (Explorer API)
========================================================= */
exports.getTemplates = async (req, res) => {
  const userId = req.user.userId;
  const folderId = req.query.folderId && req.query.folderId !== "null" && req.query.folderId !== "undefined"
    ? Number(req.query.folderId)
    : null;

  console.log(`[GET_TEMPLATES] Fetching templates - userId: ${userId}, folderId: ${folderId}`);

  try {
    const canManage = checkCanManageTemplates(req.user);

    // 1. Fetch sub-folders in current folder (or root)
    let folderQuery = `
      SELECT tf.id, tf.name, tf.parent_id, tf.user_id, tf.storage_folder_id, tf.is_system, tf.created_at, tf.updated_at,
             CONCAT(u.firstname, ' ', u.lastname) as created_by_name, u.email as created_by_email
      FROM template_folders tf
      LEFT JOIN userstable u ON tf.user_id = u.id
      WHERE tf.is_deleted = 0
    `;
    let folderParams = [];

    if (folderId !== null) {
      folderQuery += " AND tf.parent_id = ?";
      folderParams.push(folderId);
    } else {
      folderQuery += " AND tf.parent_id IS NULL";
    }
    folderQuery += " ORDER BY tf.name ASC";

    const [folders] = await db.query(folderQuery, folderParams);

    // Calculate recursive sizes for returned folders
    if (folders.length > 0) {
      try {
        const [templateSizeRows] = await db.query(
          "SELECT folder_id, SUM(size) AS total_size FROM templates WHERE is_deleted = 0 AND folder_id IS NOT NULL GROUP BY folder_id"
        );
        const directSizeMap = new Map();
        templateSizeRows.forEach((row) => {
          if (row.folder_id !== null && row.folder_id !== undefined) {
            directSizeMap.set(Number(row.folder_id), Number(row.total_size || 0));
          }
        });

        const [allFolderHierarchy] = await db.query(
          "SELECT id, parent_id FROM template_folders WHERE is_deleted = 0"
        );
        const childrenMap = new Map();
        allFolderHierarchy.forEach((f) => {
          const fId = Number(f.id);
          if (f.parent_id !== null && f.parent_id !== undefined && f.parent_id !== "") {
            const pId = Number(f.parent_id);
            if (!childrenMap.has(pId)) {
              childrenMap.set(pId, []);
            }
            childrenMap.get(pId).push(fId);
          }
        });

        const recursiveSizeMap = new Map();
        const visited = new Set();
        const getRecursiveSize = (fId) => {
          if (recursiveSizeMap.has(fId)) return recursiveSizeMap.get(fId);
          if (visited.has(fId)) return 0;
          visited.add(fId);
          let total = directSizeMap.get(fId) || 0;
          const children = childrenMap.get(fId) || [];
          for (const childId of children) {
            total += getRecursiveSize(childId);
          }
          visited.delete(fId);
          recursiveSizeMap.set(fId, total);
          return total;
        };

        folders.forEach((folder) => {
          const folderSize = getRecursiveSize(Number(folder.id));
          folder.size = folderSize;
          folder.folder_size = folderSize;
        });
      } catch (sizeErr) {
        console.warn("[GET_TEMPLATES] Warning: could not calculate folder sizes:", sizeErr);
      }
    }

    // 2. Fetch templates in current folder (or root)
    let templateQuery = `
      SELECT t.id, t.name, t.filename, t.filepath, t.mimetype, t.size, t.user_id, t.storage_folder_id, t.file_type, t.folder_id, t.is_system, t.created_at, t.updated_at,
             CONCAT(u.firstname, ' ', u.lastname) as created_by_name, u.email as created_by_email
      FROM templates t
      LEFT JOIN userstable u ON t.user_id = u.id
      WHERE t.is_deleted = 0
    `;
    let templateParams = [];

    if (folderId !== null) {
      templateQuery += " AND t.folder_id = ?";
      templateParams.push(folderId);
    } else {
      templateQuery += " AND t.folder_id IS NULL";
    }
    templateQuery += " ORDER BY t.updated_at DESC";

    const [templates] = await db.query(templateQuery, templateParams);

    const normalizedTemplates = templates.map((t) => ({
      ...t,
      filepath: t.filepath ? t.filepath.replace(/\\/g, "/") : null,
    }));

    // 3. Breadcrumb resolution if inside a subfolder
    let currentFolder = null;
    let breadcrumbs = [];

    if (folderId !== null) {
      const [cur] = await db.query("SELECT id, name, parent_id FROM template_folders WHERE id = ? AND is_deleted = 0", [folderId]);
      if (cur.length > 0) {
        currentFolder = cur[0];

        // Traverse up to build breadcrumbs
        let curr = currentFolder;
        breadcrumbs.unshift({ id: curr.id, name: curr.name });

        let safetyCounter = 0;
        while (curr.parent_id && safetyCounter < 20) {
          safetyCounter++;
          const [parent] = await db.query("SELECT id, name, parent_id FROM template_folders WHERE id = ? AND is_deleted = 0", [curr.parent_id]);
          if (parent.length > 0) {
            curr = parent[0];
            breadcrumbs.unshift({ id: curr.id, name: curr.name });
          } else {
            break;
          }
        }
      }
    }

    // 4. Attach active template policies to folders and templates
    try {
      const [templatePolicies] = await db.query(
        `SELECT p.id, p.policy_name, st.code as scope_code, p.action_type, p.approval_levels, p.template_targets, p.is_active,
                p.approver_type, p.approver_ref, p.escalation_after_hours, p.escalate_to_user_id,
                p.created_by, p.created_at,
                CONCAT(u.firstname, ' ', u.lastname) as creator_name, u.email as creator_email
         FROM approval_policies p
         LEFT JOIN approval_scope_types st ON p.scope_type_id = st.id
         LEFT JOIN userstable u ON p.created_by = u.id
         WHERE p.is_template_policy = 1 AND p.is_active = 1`
      );

      if (templatePolicies && templatePolicies.length > 0) {
        // Collect user & role IDs to enrich approval stages
        const userIds = new Set();
        const roleIds = new Set();

        templatePolicies.forEach((p) => {
          let levels = [];
          try {
            levels = typeof p.approval_levels === "string" ? JSON.parse(p.approval_levels || "[]") : (p.approval_levels || []);
          } catch (e) {}
          if (!Array.isArray(levels) || levels.length === 0) {
            levels = [{
              level: 1,
              level_name: "Primary Review",
              approver_type: p.approver_type,
              approver_ref: p.approver_ref,
              escalate_to_user_id: p.escalate_to_user_id,
              escalation_after_hours: p.escalation_after_hours
            }];
          }
          levels.forEach((lvl) => {
            if (lvl.approver_type === "SPECIFIC_USER" && lvl.approver_ref) userIds.add(Number(lvl.approver_ref));
            if (lvl.approver_type === "ROLE" && lvl.approver_ref) roleIds.add(Number(lvl.approver_ref));
            if (lvl.escalate_to_user_id) userIds.add(Number(lvl.escalate_to_user_id));
          });
        });

        const usersMap = new Map();
        if (userIds.size > 0) {
          const [uRows] = await db.query(
            "SELECT id, CONCAT(firstname, ' ', lastname) as name, email FROM userstable WHERE id IN (?)",
            [Array.from(userIds)]
          );
          uRows.forEach((u) => usersMap.set(Number(u.id), u));
        }

        const rolesMap = new Map();
        if (roleIds.size > 0) {
          const [rRows] = await db.query(
            "SELECT id, name FROM roles WHERE id IN (?)",
            [Array.from(roleIds)]
          );
          rRows.forEach((r) => rolesMap.set(Number(r.id), r.name));
        }

        const parsedPolicies = templatePolicies.map((p) => {
          let targets = {};
          try {
            targets = typeof p.template_targets === "string" ? JSON.parse(p.template_targets || "{}") : (p.template_targets || {});
          } catch (e) {}
          let levels = [];
          try {
            levels = typeof p.approval_levels === "string" ? JSON.parse(p.approval_levels || "[]") : (p.approval_levels || []);
          } catch (e) {}
          if (!Array.isArray(levels) || levels.length === 0) {
            levels = [{
              level: 1,
              level_name: "Primary Review",
              approver_type: p.approver_type,
              approver_ref: p.approver_ref,
              escalate_to_user_id: p.escalate_to_user_id,
              escalation_after_hours: p.escalation_after_hours
            }];
          }

          const enrichedLevels = levels.map((lvl, idx) => {
            let approverName = null;
            let approverEmail = null;
            let approverRole = null;
            if (lvl.approver_type === "SPECIFIC_USER" && lvl.approver_ref) {
              const u = usersMap.get(Number(lvl.approver_ref));
              if (u) {
                approverName = u.name;
                approverEmail = u.email;
              }
            } else if (lvl.approver_type === "ROLE" && lvl.approver_ref) {
              approverRole = rolesMap.get(Number(lvl.approver_ref)) || `Role #${lvl.approver_ref}`;
            }

            let escalateName = null;
            let escalateEmail = null;
            if (lvl.escalate_to_user_id) {
              const eu = usersMap.get(Number(lvl.escalate_to_user_id));
              if (eu) {
                escalateName = eu.name;
                escalateEmail = eu.email;
              }
            }

            return {
              ...lvl,
              level: lvl.level || (idx + 1),
              approver_name: approverName,
              approver_email: approverEmail,
              approver_role_name: approverRole,
              escalate_user_name: escalateName,
              escalate_user_email: escalateEmail
            };
          });

          return {
            id: p.id,
            policy_name: p.policy_name,
            scope_code: p.scope_code,
            action_type: p.action_type,
            approval_levels: enrichedLevels,
            folder_ids: Array.isArray(targets.folder_ids) ? targets.folder_ids.map(Number) : [],
            template_ids: Array.isArray(targets.template_ids) ? targets.template_ids.map(Number) : [],
            created_by: p.created_by,
            creator_name: p.creator_name,
            creator_email: p.creator_email,
            created_at: p.created_at
          };
        });

        // Match policies to folders
        folders.forEach((f) => {
          const fId = Number(f.id);
          const matched = parsedPolicies.filter((p) => p.folder_ids.includes(fId));
          if (matched.length > 0) {
            f.policy = matched[0];
            f.policies = matched;
          }
        });

        // Ancestor folder IDs from breadcrumbs
        const ancestorFolderIds = breadcrumbs.map((b) => Number(b.id));

        // Match policies to templates
        normalizedTemplates.forEach((t) => {
          const tId = Number(t.id);
          const tFolderId = t.folder_id ? Number(t.folder_id) : null;

          // 1. Direct template policy
          const directPolicies = parsedPolicies.filter((p) => p.template_ids.includes(tId));
          if (directPolicies.length > 0) {
            t.policy = directPolicies[0];
            t.policies = directPolicies;
            t.has_direct_policy = true;
          } else if (tFolderId) {
            // 2. Inherited folder policy
            const inheritedPolicies = parsedPolicies.filter((p) =>
              p.folder_ids.includes(tFolderId) || (ancestorFolderIds.length > 0 && ancestorFolderIds.some((aId) => p.folder_ids.includes(aId)))
            );
            if (inheritedPolicies.length > 0) {
              t.policy = { ...inheritedPolicies[0], inherited: true };
              t.policies = inheritedPolicies.map((p) => ({ ...p, inherited: true }));
              t.has_inherited_policy = true;
            }
          }
        });
      }
    } catch (polErr) {
      console.warn("[GET_TEMPLATES] Warning: could not attach template policies:", polErr);
    }

    console.log(`[GET_TEMPLATES] Successfully fetched ${folders.length} folder(s) and ${normalizedTemplates.length} template(s) for userId: ${userId}, folderId: ${folderId}`);

    res.json({
      folders,
      templates: normalizedTemplates,
      currentFolder,
      breadcrumbs,
      canManage
    });
  } catch (err) {
    console.error("[GET_TEMPLATES] Get templates error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   CREATE TEMPLATE FOLDER
========================================================= */
exports.createTemplateFolder = async (req, res) => {
  const userId = req.user.userId;
  const { name, parentId } = req.body;

  if (!checkCanManageTemplates(req.user)) {
    return res.status(403).json({ message: "Permission denied to create template folders" });
  }

  if (!name || !name.trim()) {
    return res.status(400).json({ message: "Folder name is required" });
  }

  const folderName = name.trim();
  const targetParentId = parentId ? Number(parentId) : null;

  try {
    // Check duplicate folder in same directory
    const [existing] = await db.query(
      "SELECT id FROM template_folders WHERE name = ? AND parent_id <=> ? AND is_deleted = 0",
      [folderName, targetParentId]
    );

    if (existing.length > 0) {
      return res.status(400).json({ message: `Folder "${folderName}" already exists here.` });
    }

    const mainDir = await getTemplateFolderDiskPath(targetParentId);
    const folderDiskPath = path.join(mainDir, folderName);
    await fs.promises.mkdir(folderDiskPath, { recursive: true });

    const relativeFolderDiskPath = normalizeFilePath(path.relative(process.cwd(), folderDiskPath));

    const [result] = await db.query(
      `INSERT INTO template_folders (name, parent_id, user_id, storage_folder_id, is_system)
       VALUES (?, ?, ?, ?, 0)`,
      [folderName, targetParentId, userId, relativeFolderDiskPath]
    );

    logActivity({
      userId,
      module: MODULES.TEMPLATE,
      action: ACTIONS.CREATE,
      entityType: "template_folder",
      entityId: result.insertId,
      description: `Created template folder "${folderName}"`,
      newValue: {
        id: result.insertId,
        name: folderName,
        parent_id: targetParentId,
        storage_folder_id: relativeFolderDiskPath
      },
      req
    });

    res.status(201).json({
      message: "Template folder created successfully",
      folder: {
        id: result.insertId,
        name: folderName,
        parent_id: targetParentId,
        user_id: userId,
        storage_folder_id: relativeFolderDiskPath
      }
    });
  } catch (err) {
    console.error("Create template folder error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   UPLOAD TEMPLATE INTO `templates` TABLE
========================================================= */
exports.uploadTemplate = async (req, res) => {
  const userId = req.user.userId;
  const file = req.file;

  if (!checkCanManageTemplates(req.user)) {
    if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
    return res.status(403).json({ message: "Permission denied to upload templates" });
  }

  if (!file) {
    return res.status(400).json({ message: "No file uploaded" });
  }

  try {
    const customName = (req.body.name || "").trim();
    const folderId = req.body.folderId && req.body.folderId !== "null" && req.body.folderId !== "undefined"
      ? Number(req.body.folderId)
      : null;

    const originalExt = path.extname(file.originalname || "").toLowerCase();
    const allowedExtensions = [".docx", ".doc", ".xlsx", ".xls", ".csv", ".pptx", ".ppt", ".txt"];

    if (!allowedExtensions.includes(originalExt)) {
      if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
      return res.status(400).json({
        message: `File type ${originalExt} is not supported. Only Word (.doc, .docx), Excel (.xls, .xlsx, .csv), PowerPoint (.ppt, .pptx), and Text (.txt) files are allowed.`
      });
    }

    let templateDisplayName = customName;
    if (!templateDisplayName) {
      templateDisplayName = path.basename(file.originalname, originalExt);
    }

    let filename = templateDisplayName;
    if (!filename.toLowerCase().endsWith(originalExt)) {
      filename = `${filename}${originalExt}`;
    }

    const mainDir = await getTemplateFolderDiskPath(folderId);
    await fs.promises.mkdir(mainDir, { recursive: true });

    const finalFilePath = path.join(mainDir, filename);
    try {
      await fs.promises.rename(file.path, finalFilePath);
    } catch (renameErr) {
      if (renameErr.code === "EXDEV") {
        await fs.promises.copyFile(file.path, finalFilePath);
        await fs.promises.unlink(file.path);
      } else {
        throw renameErr;
      }
    }

    const relativePath = path.relative(process.cwd(), finalFilePath);
    const normalizedPath = normalizeFilePath(relativePath);

    const fileType = originalExt.replace(".", "").toLowerCase() || "other";

    const [result] = await db.query(
      `INSERT INTO templates 
        (name, filename, filepath, mimetype, size, user_id, storage_folder_id, file_type, folder_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        templateDisplayName,
        filename,
        normalizedPath,
        file.mimetype || "application/octet-stream",
        file.size || 0,
        userId,
        normalizedPath,
        fileType,
        folderId
      ]
    );

    logActivity({
      userId,
      module: MODULES.TEMPLATE,
      action: ACTIONS.UPLOAD,
      entityType: "template",
      entityId: result.insertId,
      description: `Uploaded template "${templateDisplayName}" (${filename})`,
      newValue: {
        id: result.insertId,
        name: templateDisplayName,
        filename,
        size: file.size || 0,
        file_type: fileType,
        folder_id: folderId
      },
      req
    });

    res.status(201).json({
      message: "Template uploaded successfully",
      id: result.insertId,
      template: {
        id: result.insertId,
        name: templateDisplayName,
        filename,
        filepath: normalizedPath,
        size: file.size,
        storage_folder_id: normalizedPath,
        folder_id: folderId
      }
    });
  } catch (err) {
    console.error("Upload template error:", err);
    if (file && fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   CREATE BLANK TEMPLATE INTO `templates` TABLE
========================================================= */
exports.createTemplate = async (req, res) => {
  const userId = req.user.userId;
  const { name, type, folderId } = req.body;

  if (!checkCanManageTemplates(req.user)) {
    return res.status(403).json({ message: "Permission denied to create templates" });
  }

  if (!name || !type) {
    return res.status(400).json({ message: "Name and type are required" });
  }

  const extMap = {
    docx: "blank.docx",
    xlsx: "blank.xlsx",
    pptx: "blank.pptx",
    txt: "blank.txt"
  };

  if (!extMap[type]) {
    return res.status(400).json({ message: "Invalid template type" });
  }

  const mimeMap = {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    txt: "text/plain"
  };

  const mimetype = mimeMap[type] || "application/octet-stream";
  const cleanName = name.trim();
  const filename = cleanName.toLowerCase().endsWith(`.${type}`)
    ? cleanName
    : `${cleanName}.${type}`;

  const targetFolderId = folderId && folderId !== "null" && folderId !== "undefined"
    ? Number(folderId)
    : null;

  try {
    const templatePath = path.join(process.cwd(), "templates", extMap[type]);
    if (!fs.existsSync(templatePath)) {
      return res.status(500).json({ message: "Template base file missing on server" });
    }

    const mainDir = await getTemplateFolderDiskPath(targetFolderId);
    await fs.promises.mkdir(mainDir, { recursive: true });

    const finalPath = path.join(mainDir, filename);
    await fs.promises.copyFile(templatePath, finalPath);

    const normalizedPath = normalizeFilePath(path.relative(process.cwd(), finalPath));
    const fileStats = fs.statSync(finalPath);

    const [result] = await db.query(
      `INSERT INTO templates
        (name, filename, filepath, mimetype, size, user_id, storage_folder_id, file_type, folder_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cleanName,
        filename,
        normalizedPath,
        mimetype,
        fileStats.size || 0,
        userId,
        normalizedPath,
        type,
        targetFolderId
      ]
    );

    logActivity({
      userId,
      module: MODULES.TEMPLATE,
      action: ACTIONS.CREATE,
      entityType: "template",
      entityId: result.insertId,
      description: `Created template "${cleanName}" (${filename})`,
      newValue: {
        id: result.insertId,
        name: cleanName,
        filename,
        file_type: type,
        folder_id: targetFolderId
      },
      req
    });

    res.status(201).json({
      message: "Template created successfully",
      id: result.insertId,
      template: {
        id: result.insertId,
        name: cleanName,
        filename,
        filepath: normalizedPath,
        size: fileStats.size,
        storage_folder_id: normalizedPath,
        folder_id: targetFolderId
      }
    });
  } catch (err) {
    console.error("Create template error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   INSTANTIATE REGULAR DOCUMENT FROM TEMPLATE (USE TEMPLATE)
========================================================= */
exports.useTemplate = async (req, res) => {
  const userId = req.user.userId;
  const { id } = req.params;

  try {
    const [templates] = await db.query(
      `SELECT * FROM templates WHERE id = ? AND is_deleted = 0`,
      [id]
    );

    if (templates.length === 0) {
      return res.status(404).json({ message: "Template not found" });
    }

    const template = templates[0];
    const srcFilePath = resolveFileFromDBPath(template.filepath);

    if (!srcFilePath || !fs.existsSync(srcFilePath)) {
      return res.status(404).json({ message: "Template file missing on disk" });
    }

    const ext = path.extname(template.filename);
    let baseName = path.basename(template.filename, ext);

    const { customName } = req.body || {};
    if (customName && customName.trim()) {
      const cleanCustom = customName.trim();
      baseName = cleanCustom.toLowerCase().endsWith(ext.toLowerCase())
        ? path.basename(cleanCustom, path.extname(cleanCustom))
        : cleanCustom;
    }

    let targetFilename = `${baseName}${ext}`;
    const [existing] = await db.query(
      `SELECT filename FROM documents WHERE filename = ? AND folder_id IS NULL AND is_deleted = 0`,
      [targetFilename]
    );

    if (existing.length > 0) {
      targetFilename = `${baseName}_${Date.now()}${ext}`;
    }

    // Note: Do NOT insert into documents table here.
    // The document is created in documents table ONLY when the user makes changes and saves in OnlyOffice editor!
    res.json({
      message: "Template validated and ready for editor",
      id: template.id,
      filename: targetFilename
    });
  } catch (err) {
    console.error("Use template error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   DELETE TEMPLATE FROM `templates` TABLE
========================================================= */
exports.deleteTemplate = async (req, res) => {
  const userId = req.user.userId;
  const { id } = req.params;

  if (!checkCanManageTemplates(req.user)) {
    return res.status(403).json({ message: "Permission denied to delete templates" });
  }

  try {
    const [templates] = await db.query(
      `SELECT id, name, filename, is_system FROM templates WHERE id = ? AND is_deleted = 0`,
      [id]
    );

    if (templates.length === 0) {
      return res.status(404).json({ message: "Template not found or already deleted" });
    }

    const template = templates[0];
    await db.query(`UPDATE templates SET is_deleted = 1 WHERE id = ?`, [id]);

    logActivity({
      userId,
      module: MODULES.TEMPLATE,
      action: ACTIONS.DELETE,
      entityType: "template",
      entityId: id,
      description: `Deleted template "${template.name || template.filename}"`,
      oldValue: {
        id: template.id,
        name: template.name,
        filename: template.filename
      },
      req
    });

    res.json({ message: "Template deleted successfully" });
  } catch (err) {
    console.error("Delete template error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   DELETE TEMPLATE FOLDER FROM `template_folders` TABLE
========================================================= */
exports.deleteTemplateFolder = async (req, res) => {
  const userId = req.user.userId;
  const { id } = req.params;

  if (!checkCanManageTemplates(req.user)) {
    return res.status(403).json({ message: "Permission denied to delete template folders" });
  }

  try {
    const [folders] = await db.query(
      `SELECT id, name, is_system FROM template_folders WHERE id = ? AND is_deleted = 0`,
      [id]
    );

    if (folders.length === 0) {
      return res.status(404).json({ message: "Template folder not found or already deleted" });
    }

    const folder = folders[0];
    await db.query(`UPDATE template_folders SET is_deleted = 1 WHERE id = ?`, [id]);

    // Soft delete child templates inside this folder
    await db.query(`UPDATE templates SET is_deleted = 1 WHERE folder_id = ?`, [id]);

    logActivity({
      userId,
      module: MODULES.TEMPLATE,
      action: ACTIONS.DELETE,
      entityType: "template_folder",
      entityId: id,
      description: `Deleted template folder "${folder.name}"`,
      oldValue: {
        id: folder.id,
        name: folder.name
      },
      req
    });

    res.json({ message: "Template folder deleted successfully" });
  } catch (err) {
    console.error("Delete template folder error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   BULK DELETE TEMPLATES AND/OR TEMPLATE FOLDERS
========================================================= */
exports.bulkDeleteTemplates = async (req, res) => {
  const userId = req.user.userId;
  const { folderIds = [], templateIds = [] } = req.body;

  if (!checkCanManageTemplates(req.user)) {
    return res.status(403).json({ message: "Permission denied to delete templates" });
  }

  if ((!folderIds || folderIds.length === 0) && (!templateIds || templateIds.length === 0)) {
    return res.status(400).json({ message: "No items selected for deletion" });
  }

  try {
    let deletedFoldersCount = 0;
    let deletedTemplatesCount = 0;

    // 1. Delete folders if any
    if (Array.isArray(folderIds) && folderIds.length > 0) {
      const allFolderIdsToDelete = new Set(folderIds.map(Number));
      let pendingIds = [...allFolderIdsToDelete];

      while (pendingIds.length > 0) {
        const [subRows] = await db.query(
          `SELECT id FROM template_folders WHERE parent_id IN (?) AND is_deleted = 0`,
          [pendingIds]
        );
        pendingIds = [];
        for (const row of subRows) {
          if (!allFolderIdsToDelete.has(row.id)) {
            allFolderIdsToDelete.add(row.id);
            pendingIds.push(row.id);
          }
        }
      }

      const folderList = Array.from(allFolderIdsToDelete);
      if (folderList.length > 0) {
        await db.query(
          `UPDATE template_folders SET is_deleted = 1 WHERE id IN (?)`,
          [folderList]
        );
        // Also soft delete all templates inside these folders
        await db.query(
          `UPDATE templates SET is_deleted = 1 WHERE folder_id IN (?)`,
          [folderList]
        );
        deletedFoldersCount = folderList.length;
      }
    }

    // 2. Delete templates if any
    if (Array.isArray(templateIds) && templateIds.length > 0) {
      const cleanTemplateIds = templateIds.map(Number);
      const [resTemplates] = await db.query(
        `UPDATE templates SET is_deleted = 1 WHERE id IN (?) AND is_deleted = 0`,
        [cleanTemplateIds]
      );
      deletedTemplatesCount = resTemplates.affectedRows || cleanTemplateIds.length;
    }

    logActivity({
      userId,
      module: MODULES.TEMPLATE,
      action: ACTIONS.DELETE,
      entityType: "template_bulk",
      entityId: null,
      description: `Bulk deleted ${deletedFoldersCount} folder(s) and ${deletedTemplatesCount} template(s)`,
      oldValue: {
        folderIds,
        templateIds
      },
      req
    });

    res.json({
      message: `Successfully deleted ${deletedFoldersCount > 0 ? `${deletedFoldersCount} folder(s)` : ""} ${deletedFoldersCount > 0 && deletedTemplatesCount > 0 ? "and " : ""}${deletedTemplatesCount > 0 ? `${deletedTemplatesCount} template(s)` : ""}`.trim(),
      deletedFoldersCount,
      deletedTemplatesCount
    });
  } catch (err) {
    console.error("Bulk delete templates error:", err);
    res.status(500).json({ message: "Server error during bulk delete" });
  }
};

/* =========================================================
   UPLOAD ENTIRE FOLDER INTO `templates` TABLE
========================================================= */
exports.uploadTemplateFolder = async (req, res) => {
  const userId = req.user.userId;
  const files = req.files;

  if (!checkCanManageTemplates(req.user)) {
    if (files && files.length > 0) {
      files.forEach(f => { if (fs.existsSync(f.path)) fs.unlinkSync(f.path); });
    }
    return res.status(403).json({ message: "Permission denied to upload template folders" });
  }

  if (!files || files.length === 0) {
    return res.status(400).json({ message: "No folder files uploaded" });
  }

  try {
    const parentFolderId = req.body.parentFolderId && req.body.parentFolderId !== "null" && req.body.parentFolderId !== "undefined"
      ? Number(req.body.parentFolderId)
      : null;

    let relativePaths = [];
    if (req.body.relativePaths) {
      try {
        relativePaths = typeof req.body.relativePaths === "string"
          ? JSON.parse(req.body.relativePaths)
          : req.body.relativePaths;
      } catch (e) {
        relativePaths = [];
      }
    }

    // Cache of path -> folder DB ID
    const folderCache = {};

    const resolveFolderPath = async (parts) => {
      let currentParentId = parentFolderId;
      let currentPathStr = "";

      for (let i = 0; i < parts.length; i++) {
        const folderName = parts[i].trim();
        if (!folderName) continue;

        currentPathStr = currentPathStr ? `${currentPathStr}/${folderName}` : folderName;

        if (folderCache[currentPathStr]) {
          currentParentId = folderCache[currentPathStr];
          continue;
        }

        let folderDbId = null;

        // For sub-directories (i > 0), search if a custom subfolder already exists in this folder tree
        if (i > 0) {
          const [existing] = await db.query(
            "SELECT id FROM template_folders WHERE name = ? AND parent_id <=> ? AND is_system = 0 AND is_deleted = 0",
            [folderName, currentParentId]
          );
          if (existing.length > 0) {
            folderDbId = existing[0].id;
          }
        }

        // Always create a new custom folder if top-level (i === 0) or if subfolder doesn't exist
        if (!folderDbId) {
          const mainDir = await getTemplateFolderDiskPath(currentParentId);
          const folderDiskPath = path.join(mainDir, folderName);
          await fs.promises.mkdir(folderDiskPath, { recursive: true });
          const relativeFolderDiskPath = normalizeFilePath(path.relative(process.cwd(), folderDiskPath));

          const [resInsert] = await db.query(
            `INSERT INTO template_folders (name, parent_id, user_id, storage_folder_id, is_system)
             VALUES (?, ?, ?, ?, 0)`,
            [folderName, currentParentId, userId, relativeFolderDiskPath]
          );
          folderDbId = resInsert.insertId;
        }

        currentParentId = folderDbId;
        folderCache[currentPathStr] = currentParentId;
      }

      return currentParentId;
    };

    let uploadedCount = 0;
    const allowedExtensions = [".docx", ".doc", ".xlsx", ".xls", ".csv", ".pptx", ".ppt", ".txt"];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const relPath = relativePaths[i] || file.originalname || file.name;
      const originalExt = path.extname(file.originalname || relPath || "").toLowerCase();

      // Skip non-supported file formats inside the folder and clean up temp file
      if (!allowedExtensions.includes(originalExt)) {
        if (file && fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
        continue;
      }

      const pathParts = relPath.split(/[/\\]/).map(p => p.trim()).filter(Boolean);

      let filename = file.originalname;
      let targetFolderId = parentFolderId;

      if (pathParts.length > 1) {
        filename = pathParts[pathParts.length - 1];
        const folderParts = pathParts.slice(0, pathParts.length - 1);
        targetFolderId = await resolveFolderPath(folderParts);
      }

      const targetDir = await getTemplateFolderDiskPath(targetFolderId);
      await fs.promises.mkdir(targetDir, { recursive: true });

      const finalFilePath = path.join(targetDir, filename);
      try {
        await fs.promises.rename(file.path, finalFilePath);
      } catch (renameErr) {
        if (renameErr.code === "EXDEV") {
          await fs.promises.copyFile(file.path, finalFilePath);
          await fs.promises.unlink(file.path);
        } else {
          throw renameErr;
        }
      }

      const relativeDiskPath = path.relative(process.cwd(), finalFilePath);
      const normalizedPath = normalizeFilePath(relativeDiskPath);
      const fileType = originalExt.replace(".", "").toLowerCase() || "other";
      const baseDisplayName = path.basename(filename, originalExt);

      await db.query(
        `INSERT INTO templates 
          (name, filename, filepath, mimetype, size, user_id, storage_folder_id, file_type, folder_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          baseDisplayName,
          filename,
          normalizedPath,
          file.mimetype || "application/octet-stream",
          file.size || 0,
          userId,
          normalizedPath,
          fileType,
          targetFolderId
        ]
      );

      uploadedCount++;
    }

    if (uploadedCount === 0) {
      return res.status(400).json({
        message: "No supported files found in this folder (Allowed: .doc, .docx, .xls, .xlsx, .csv, .ppt, .pptx, .txt)."
      });
    }

    logActivity({
      userId,
      module: MODULES.TEMPLATE,
      action: ACTIONS.UPLOAD,
      entityType: "template_folder",
      entityId: parentFolderId || null,
      description: `Uploaded template folder containing ${uploadedCount} file(s)`,
      newValue: {
        parentFolderId,
        uploadedCount
      },
      req
    });

    res.status(201).json({
      message: `Folder uploaded successfully with ${uploadedCount} file(s)`
    });
  } catch (err) {
    console.error("Upload template folder error:", err);
    if (files && files.length > 0) {
      files.forEach(f => { if (fs.existsSync(f.path)) fs.unlinkSync(f.path); });
    }
    res.status(500).json({ message: "Server error" });
  }
};


/* =========================================================
   GET TEMPLATE FILENAME
========================================================= */
exports.getTemplateFileName = async (req, res) => {
  const { id } = req.params;
  console.log(`[GET_TEMPLATE_FILENAME] Fetching filename for template ID: ${id}`);
  try {
    const [rows] = await db.query(
      `SELECT name, filename FROM templates WHERE id = ? AND is_deleted = 0`,
      [id]
    );
    console.log(`[GET_TEMPLATE_FILENAME] Template query result for ID ${id}:`, rows);
    if (rows.length === 0) {
      console.warn(`[GET_TEMPLATE_FILENAME] Template not found - ID: ${id}`);
      return res.status(404).json({ message: "Template not found" });
    }

    const templateFileName = rows[0].filename || rows[0].name;
    console.log(`[GET_TEMPLATE_FILENAME] Resolved template filename - ID: ${id}, filename: ${templateFileName}`);
    res.json({ filename: templateFileName });
  } catch (err) {
    console.error("[GET_TEMPLATE_FILENAME] Get template filename error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   FETCH TEMPLATE BINARY STREAM (Document Viewer / Preview)
========================================================= */
exports.fetchTemplateFile = async (req, res) => {
  const { id } = req.params;
  const userId = req.user ? req.user.userId : null;
  console.log(`[FETCH_TEMPLATE_FILE] Preview single template request - template ID: ${id}, userId: ${userId}`);

  try {
    const [rows] = await db.query(
      `SELECT id, name, filename, filepath, mimetype FROM templates WHERE id = ? AND is_deleted = 0`,
      [id]
    );

    if (rows.length === 0) {
      console.warn(`[FETCH_TEMPLATE_FILE] Template not found in DB - ID: ${id}`);
      return res.status(404).json({ message: "Template not found" });
    }

    const template = rows[0];
    const absolutePath = path.isAbsolute(template.filepath)
      ? template.filepath
      : path.join(process.cwd(), template.filepath);

    console.log(`[FETCH_TEMPLATE_FILE] Template metadata fetched - ID: ${id}, filename: ${template.filename}, DB filepath: ${template.filepath}, absolutePath: ${absolutePath}`);

    if (!fs.existsSync(absolutePath)) {
      console.error(`[FETCH_TEMPLATE_FILE] Template file missing on disk - ID: ${id}, path: ${absolutePath}`);
      return res.status(404).json({ message: "Template file missing on disk" });
    }

    const ext = path.extname(template.filename || "").toLowerCase();
    const mimeTypesMap = {
      ".pdf": "application/pdf",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ".doc": "application/msword",
      ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ".xls": "application/vnd.ms-excel",
      ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      ".ppt": "application/vnd.ms-powerpoint",
      ".txt": "text/plain; charset=utf-8",
      ".csv": "text/csv; charset=utf-8",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif",
      ".svg": "image/svg+xml",
      ".bmp": "image/bmp"
    };

    let contentType = template.mimetype;
    if (!contentType || contentType === "application/octet-stream" || contentType === "binary") {
      contentType = mimeTypesMap[ext] || "application/octet-stream";
    }

    // Log template view activity (Deduplicate rapid calls within 10s from React StrictMode / double fetches)
    if (userId) {
      const [recentLogs] = await db.query(
        `SELECT id FROM activity_logs 
         WHERE user_id = ? 
           AND module = ? 
           AND action = ? 
           AND entity_type = 'template' 
           AND entity_id = ? 
           AND created_at >= NOW() - INTERVAL 10 SECOND
         LIMIT 1`,
        [userId, MODULES.TEMPLATE, ACTIONS.VIEW || "VIEW", id]
      );

      if (recentLogs.length === 0) {
        logActivity({
          userId,
          module: MODULES.TEMPLATE,
          action: ACTIONS.VIEW || "VIEW",
          entityType: "template",
          entityId: id,
          description: `Viewed template "${template.name || template.filename}"`,
          req
        });
      }
    }

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `inline; filename="${template.filename}"`);

    console.log(`[FETCH_TEMPLATE_FILE] Serving template preview stream - ID: ${id}, filename: ${template.filename}, contentType: ${contentType}`);

    const readStream = fs.createReadStream(absolutePath);
    readStream.pipe(res);
  } catch (err) {
    console.error("[FETCH_TEMPLATE_FILE] Fetch template file error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

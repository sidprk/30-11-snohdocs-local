const db = require("../db");
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");

exports.assignRoleToUsers = async (req, res) => {
  const { roleName, userIds } = req.body;

  if (!roleName || !Array.isArray(userIds) || userIds.length === 0) {
    return res
      .status(400)
      .json({ message: "roleName aur userIds required hai" });
  }

  try {
    // 1. Check if role already exists
    const [existingRole] = await db.query(
      "SELECT id FROM roles WHERE name = ?",
      [roleName.trim()]
    );

    let roleId;
    if (existingRole.length > 0) {
      roleId = existingRole[0].id;
    } else {
      // 2. Insert new role
      const [insertResult] = await db.query(
        "INSERT INTO roles (name) VALUES (?)",
        [roleName.trim()]
      );
      roleId = insertResult.insertId;
    }

    // 3. Insert into user_roles (ignore duplicates)
    for (const userId of userIds) {
      await db.query(
        "INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)",
        [userId, roleId]
      );
    }
    // 🔥 ACTIVITY LOG (ASSIGN ROLE)
    logActivity({
      userId: req.user.userId,
      module: MODULES.ROLE,
      action: ACTIONS.ROLE_CHANGE,
      entityType: "role",
      entityId: roleId,
      description: `Assigned role "${roleName}" to ${userIds.length} user(s)`,
      oldValue: null,
      newValue: {
        role_name: roleName,
        role_id: roleId,
        assigned_users: userIds
      },
      req
    });

    res.json({ message: "Role assigned successfully", roleId });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Something went wrong", error });
  }
};

exports.getAllRoles = async (req, res) => {
  try {
    const [[legacyRoleColumn]] = await db.query(
      `
      SELECT COUNT(*) AS count
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'userstable'
        AND COLUMN_NAME = 'role'
      `
    );

    const hasLegacyRoleColumn = Number(legacyRoleColumn?.count || 0) > 0;

    const legacyUsersJoin = hasLegacyRoleColumn
      ? `
      LEFT JOIN (
        SELECT
          r2.id AS role_id,
          COUNT(DISTINCT u.id) AS total_users
        FROM roles r2
        JOIN userstable u
          ON u.role IS NOT NULL
         AND TRIM(u.role) <> ''
         AND (
           LOWER(TRIM(u.role)) = LOWER(TRIM(r2.name))
           OR FIND_IN_SET(LOWER(TRIM(r2.name)), REPLACE(LOWER(u.role), ' ', '')) > 0
         )
        GROUP BY r2.id
      ) luc ON luc.role_id = r.id
      `
      : `
      LEFT JOIN (
        SELECT NULL AS role_id, 0 AS total_users
      ) luc ON luc.role_id = r.id
      `;

    const [rows] = await db.query(
      `
      SELECT
        r.id,
        r.name,
        r.created_at,
        GREATEST(COALESCE(uc.total_users, 0), COALESCE(luc.total_users, 0)) AS total_users,
        CASE
          WHEN LOWER(TRIM(r.name)) = 'super admin' THEN (SELECT COUNT(*) FROM permissions)
          ELSE COALESCE(pc.total_permissions, 0)
        END AS total_permissions
      FROM roles r
      LEFT JOIN (
        SELECT
          role_id,
          COUNT(DISTINCT user_id) AS total_users
        FROM user_roles
        GROUP BY role_id
      ) uc ON uc.role_id = r.id
      ${legacyUsersJoin}
      LEFT JOIN (
        SELECT
          role_id,
          SUM(CASE WHEN allow = 1 THEN 1 ELSE 0 END) AS total_permissions
        FROM permission_roles
        GROUP BY role_id
      ) pc ON pc.role_id = r.id
      ORDER BY r.name ASC
      `
    );
    res.json(rows);
  } catch (error) {
    console.error("getAllRoles error:", error.message);
    res.status(500).json({ message: "Server error", error });
  }
};

exports.assignRoleWithPermissions = async (req, res) => {
  const { roleName, userIds, permissions } = req.body;

  if (!roleName || !roleName.trim()) {
    return res.status(400).json({ message: "Role name is required" });
  }

  const trimmedName = roleName.trim();
  const requestingUserRole = req.user?.role || null;

  if (trimmedName.toLowerCase() === "super admin" && requestingUserRole !== "Super Admin") {
    return res.status(403).json({ message: "You can't set Super Admin role" });
  }

  try {
    // 1. Check if role name already exists (case-insensitive)
    const [existingRole] = await db.query(
      "SELECT id FROM roles WHERE LOWER(TRIM(name)) = LOWER(?)",
      [trimmedName]
    );

    if (existingRole.length > 0) {
      return res
        .status(400)
        .json({ message: `Role "${trimmedName}" already exists. Please choose a different name.` });
    }

    // 2. Create new role
    const [ins] = await db.query("INSERT INTO roles (name) VALUES (?)", [
      trimmedName,
    ]);
    const roleId = ins.insertId;

    // 3. User mapping
    if (Array.isArray(userIds)) {
      for (const userId of userIds) {
        await db.query("DELETE FROM user_roles WHERE user_id = ?", [userId]);
        await db.query(
          "INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)",
          [userId, roleId]
        );
      }
    }

    // 4. Permissions mapping
    if (Array.isArray(permissions)) {
      await db.query("DELETE FROM permission_roles WHERE role_id = ?", [
        roleId,
      ]);

      for (const p of permissions) {
        const code = p.code;
        const allow = p.allow ? 1 : 0;

        const [permRows] = await db.query(
          "SELECT id FROM permissions WHERE code = ?",
          [code]
        );
        if (!permRows.length) continue;

        const permissionId = permRows[0].id;

        await db.query(
          "INSERT INTO permission_roles (role_id, permission_id, allow) VALUES (?, ?, ?)",
          [roleId, permissionId, allow]
        );
      }
    }

    // 🔥 ACTIVITY LOG (ROLE CREATION)
    logActivity({
      userId: req.user.userId,
      module: MODULES.ROLE,
      action: ACTIONS.ROLE_CHANGE,
      entityType: "role",
      entityId: roleId,
      description: `Created role "${trimmedName}" with ${userIds?.length || 0} user(s) and ${permissions?.length || 0} permission(s)`,
      newValue: {
        role_name: trimmedName,
        role_id: roleId,
        assigned_users: userIds || [],
        permissions: permissions?.map(p => ({
          code: p.code,
          allow: p.allow ? 1 : 0
        })) || []
      },
      req
    });

    res.json({ message: "Role created successfully", roleId });
  } catch (err) {
    console.error("assignRoleWithPermissions error:", err.message);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getRolePermissions = async (req, res) => {
  const { roleId } = req.params;

  try {
    const [rows] = await db.query(
      `
      SELECT 
        p.id,
        p.code,
        p.description,
        COALESCE(pr.allow, 0) AS allow
      FROM permissions p
      LEFT JOIN permission_roles pr
        ON pr.permission_id = p.id
       AND pr.role_id = ?
      ORDER BY p.code
      `,
      [roleId]
    );

    const permissions = rows.map((r) => ({
      id: r.id,
      code: r.code,
      description: r.description,
      allow: r.allow === 1 || r.allow === "1",
    }));

    res.json({ roleId, permissions });
  } catch (error) {
    console.error("Error fetching role permissions:", error);
    res
      .status(500)
      .json({ message: "Error fetching role permissions", error });
  }
};

exports.updateRolePermissions = async (req, res) => {
  const { roleId } = req.params;
  const { permissions } = req.body;

  if (!Array.isArray(permissions)) {
    return res.status(400).json({ message: "Invalid permissions payload" });
  }

  try {
    const [oldPerms] = await db.query(
      `SELECT p.code, pr.allow
      FROM permission_roles pr
      JOIN permissions p ON p.id = pr.permission_id
      WHERE pr.role_id = ?`,
      [roleId]
    );

    await db.query("DELETE FROM permission_roles WHERE role_id = ?", [roleId]);

    for (const perm of permissions) {
      const code = perm.code;
      const allowValue = perm.allow ? 1 : 0;

      const [permRow] = await db.query(
        "SELECT id FROM permissions WHERE code = ?",
        [code]
      );

      if (permRow.length === 0) continue;

      const permissionId = permRow[0].id;

      await db.query(
        `
        INSERT INTO permission_roles (role_id, permission_id, allow)
        VALUES (?, ?, ?)
        `,
        [roleId, permissionId, allowValue]
      );
    }

    logActivity({
      userId: req.user.userId,
      module: MODULES.ROLE,
      action: ACTIONS.ROLE_CHANGE,
      entityType: "role",
      entityId: roleId,
      description: `Updated permissions for role ${roleId}`,
      oldValue: {
        permissions: oldPerms.map(p => ({
          code: p.code,
          allow: p.allow
        }))
      },
      newValue: {
        permissions: permissions.map(p => ({
          code: p.code,
          allow: p.allow ? 1 : 0
        }))
      },
      req
    });

    res.json({ message: "Role permissions updated successfully" });
  } catch (error) {
    console.error("Error updating role permissions:", error);
    res.status(500).json({
      message: "Error updating role permissions",
      error,
    });
  }
};

exports.updateRoleName = async (req, res) => {
  const { roleId } = req.params;
  const { roleName } = req.body;

  if (!roleName || !roleName.trim()) {
    return res.status(400).json({ message: "Role name required" });
  }

  const trimmedName = roleName.trim();
  const requestingUserRole = req.user?.role;

  try {
    /* 🔒 Super Admin protection */
    const [roleRows] = await db.query(
      "SELECT name FROM roles WHERE id = ?",
      [roleId]
    );

    if (!roleRows.length) {
      return res.status(404).json({ message: "Role not found" });
    }

    const existingName = roleRows[0].name;

    if (
      existingName === "Super Admin" &&
      requestingUserRole !== "Super Admin"
    ) {
      return res.status(403).json({
        message: "You cannot modify Super Admin role",
      });
    }

    if (
      trimmedName.toLowerCase() === "super admin" &&
      requestingUserRole !== "Super Admin"
    ) {
      return res.status(403).json({
        message: "You cannot rename role to Super Admin",
      });
    }

    // Check if another role already uses this name (case-insensitive)
    const [duplicateRows] = await db.query(
      "SELECT id FROM roles WHERE LOWER(TRIM(name)) = LOWER(?) AND id != ?",
      [trimmedName, roleId]
    );

    if (duplicateRows.length > 0) {
      return res
        .status(400)
        .json({ message: `Role "${trimmedName}" already exists. Please choose a different name.` });
    }

    await db.query("UPDATE roles SET name = ? WHERE id = ?", [
      trimmedName,
      roleId,
    ]);

    logActivity({
      userId: req.user.userId,
      module: MODULES.ROLE,
      action: ACTIONS.UPDATE,
      entityType: "role",
      entityId: roleId,
      description: `Renamed role "${existingName}" to "${trimmedName}"`,
      oldValue: {
        role_name: existingName
      },
      newValue: {
        role_name: trimmedName
      },
      req
    });

    res.json({ message: "Role name updated successfully" });
  } catch (err) {
    console.error("updateRoleName error:", err.message);
    res.status(500).json({ message: "Server error" });
  }
};

exports.deleteRole = async (req, res) => {
  const { roleId } = req.params;
  const requestingUserRole = req.user?.role;

  try {
    const [roleRows] = await db.query(
      "SELECT name FROM roles WHERE id = ?",
      [roleId]
    );

    if (!roleRows.length) {
      return res.status(404).json({ message: "Role not found" });
    }

    const roleName = roleRows[0].name;

    if (roleName === "Super Admin" && requestingUserRole !== "Super Admin") {
      return res.status(403).json({
        message: "You cannot delete Super Admin role",
      });
    }

    await db.query("DELETE FROM user_roles WHERE role_id = ?", [roleId]);
    await db.query("DELETE FROM permission_roles WHERE role_id = ?", [roleId]);
    await db.query("DELETE FROM roles WHERE id = ?", [roleId]);

    logActivity({
      userId: req.user.userId,
      module: MODULES.ROLE,
      action: ACTIONS.DELETE,
      entityType: "role",
      entityId: roleId,
      description: `Deleted role "${roleName}"`,
      oldValue: {
        role_name: roleName
      },
      newValue: null,
      req
    });

    res.json({ message: "Role deleted successfully" });
  } catch (err) {
    console.error("deleteRole error:", err.message);
    res.status(500).json({ message: "Server error" });
  }
};

const bcrypt = require("bcrypt");
const db = require("../db");
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");
const { getIO } = require("../socket");



exports.getUsers = async (req, res) => {
  try {
    const userId = req.user.userId;
    const userRole = req.user.role;

    let query = `
      SELECT 
        u.id,
        u.firstname,
        u.lastname,
        u.email,
        GROUP_CONCAT(DISTINCT r.name) AS role,
        u.created_by,
        u.twofa_enabled,
        u.twofa_confirmed_at
      FROM userstable u
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
    `;

    let params = [];

    // 🔥 DATA ISOLATION: Super Admin and those with 'canViewUserMangPage' permission see all, others see only what they created
    const hasViewPermission = userRole === "Super Admin" || (req.user.permissions && req.user.permissions.canViewUserMangPage === true);
    if (!hasViewPermission) {
      query += " WHERE u.created_by = ? ";
      params.push(userId);
    }

    query += " GROUP BY u.id";

    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};




exports.addUser = async (req, res) => {
  const { firstname, lastname, email, password, role } = req.body;
  try {
    const allowedDomain = process.env.DOMAIN?.toLowerCase();
    const emailDomain = email.split("@")[1]?.toLowerCase();

    if (!emailDomain || emailDomain !== allowedDomain) {
      return res.status(400).json({ message: `Domain Must Be "${allowedDomain}"` });
    }

    const [existing] = await db.query(
      "SELECT id FROM userstable WHERE email = ?",
      [email]
    );
    if (existing.length > 0) {
      return res.status(400).json({ message: "Email already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const [userResult] = await db.query(
      "INSERT INTO userstable (firstname, lastname, email, password, created_by) VALUES (?, ?, ?, ?, ?)",
      [firstname, lastname, email, hashedPassword, req.user.userId]
    );
    const userId = userResult.insertId;

    // Agar role diya gaya hai to roles table + user_roles mapping
    if (role && role.trim()) {
      const rName = role.trim();

      let roleId;
      const [roleRows] = await db.query("SELECT id FROM roles WHERE name = ?", [
        rName,
      ]);
      if (roleRows.length > 0) {
        roleId = roleRows[0].id;
      } else {
        const [ins] = await db.query("INSERT INTO roles (name) VALUES (?)", [
          rName,
        ]);
        roleId = ins.insertId;
      }

      await db.query(
        "INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)",
        [userId, roleId]
      );
    }
    // 🔥 ACTIVITY LOG (CREATE USER)
    logActivity({
      userId: req.user.userId, // kisne create kiya
      module: MODULES.USER,
      action: ACTIONS.CREATE,
      entityType: "user",
      entityId: userId,
      description: `Created user ${email}${role ? ` with role "${role}"` : ""}`,
      newValue: {
        firstname,
        lastname,
        email,
        role: role || null
      },
      req
    });

    res.status(201).json({ message: "User added successfully" });
  } catch (err) {
    console.error("AddUser error:", err.message);
    res.status(500).json({ message: "Server error", err });
  }
};

// Update user with password
exports.updateUser = async (req, res) => {
  const { id } = req.params;
  const { firstname, lastname, email, role, password } = req.body;
  const userId = req.user.userId;
  const userRole = req.user.role;

  try {
    // 🔍 Ownership Check
    const [[existingUser]] = await db.query(
      "SELECT created_by FROM userstable WHERE id = ?",
      [id]
    );

    if (!existingUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const hasEditPermission =
      userRole === "Super Admin" ||
      (req.user.permissions && req.user.permissions.canEditUser === true) ||
      existingUser.created_by === userId;

    if (!hasEditPermission) {
      return res.status(403).json({ message: "Access denied: You do not have permission to update this user." });
    }

    const [[oldUser]] = await db.query(
      "SELECT firstname, lastname, email FROM userstable WHERE id = ?",
      [id]
    );

    const trimmedEmail = email ? email.trim().toLowerCase() : oldUser?.email;
    const trimmedFirstname = firstname ? firstname.trim() : oldUser?.firstname;
    const trimmedLastname = lastname ? lastname.trim() : oldUser?.lastname;

    // Duplicate email check
    if (trimmedEmail && oldUser && trimmedEmail !== oldUser.email.toLowerCase()) {
      const [existingUsers] = await db.query(
        "SELECT id FROM userstable WHERE LOWER(email) = ? AND id != ?",
        [trimmedEmail, id]
      );
      if (existingUsers.length > 0) {
        return res.status(409).json({ message: "This email address is already registered with another account." });
      }
    }

    if (password) {
      // If password is provided, hash it and update
      const hashedPassword = await bcrypt.hash(password, 10);
      await db.query(
        "UPDATE userstable SET firstname = ?, lastname = ?, email = ?, password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [trimmedFirstname, trimmedLastname, trimmedEmail, hashedPassword, id]
      );
    } else {
      // If no password provided, update without password
      await db.query(
        "UPDATE userstable SET firstname = ?, lastname = ?, email = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [trimmedFirstname, trimmedLastname, trimmedEmail, id]
      );
    }

    // 2) role mapping update (agar role diya hai)
    if (role && role.trim()) {
      const roleName = role.trim();

      // role ka id lo / create karo
      let roleId;
      const [rRows] = await db.query("SELECT id FROM roles WHERE name = ?", [
        roleName,
      ]);
      if (rRows.length > 0) {
        roleId = rRows[0].id;
      } else {
        const [ins] = await db.query(
          "INSERT INTO roles (name) VALUES (?)",
          [roleName]
        );
        roleId = ins.insertId;
      }

      // user_roles me is user ke liye mapping overwrite karo
      await db.query("DELETE FROM user_roles WHERE user_id = ?", [id]);
      await db.query(
        "INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)",
        [id, roleId]
      );
    }
    // 🔥 ACTIVITY LOG (UPDATE USER)
    logActivity({
      userId: req.user.userId,
      module: MODULES.USER,
      action: ACTIONS.UPDATE,
      entityType: "user",
      entityId: id,
      description: `Updated user ${trimmedEmail}${role ? ` with role "${role}"` : ""}${password ? " and changed password" : ""}`,
      oldValue: oldUser
        ? {
          firstname: oldUser.firstname,
          lastname: oldUser.lastname,
          email: oldUser.email
        }
        : null,
      newValue: {
        firstname: trimmedFirstname,
        lastname: trimmedLastname,
        email: trimmedEmail,
        role: role || null,
        password_changed: !!password
      },
      req
    });

    res.json({ message: "User updated successfully" });
  } catch (err) {
    console.error("Update user error:", err);
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "This email address is already in use by another account." });
    }
    res.status(500).json({ message: "Server error" });
  }
};

exports.deleteUser = async (req, res) => {
  console.log("✅ yes this is a delete api");

  const { id } = req.params;
  const userId = req.user.userId;
  const userRole = req.user.role;
  let connection;

  try {
    // 🔍 Ownership Check
    const [[existingUser]] = await db.query(
      "SELECT created_by FROM userstable WHERE id = ?",
      [id]
    );

    if (!existingUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const hasDeletePermission =
      userRole === "Super Admin" ||
      (req.user.permissions && req.user.permissions.canDeleteUser === true) ||
      existingUser.created_by === userId;

    if (!hasDeletePermission) {
      return res.status(403).json({ message: "Access denied: You do not have permission to delete this user." });
    }

    // 🔍 GET USER DATA (for logging before delete)
    const [[userData]] = await db.query(
      "SELECT firstname, lastname, email FROM userstable WHERE id = ?",
      [id]
    );
    // ✅ SAME connection for all queries
    connection = await db.getConnection();
    await connection.beginTransaction();

    // 1️⃣ announcements_recipients (FK dependency)
    await connection.query(
      "DELETE FROM announcements_recipients WHERE user_id = ?",
      [id]
    );

    // 2️⃣ announcements created by user
    await connection.query(
      "DELETE FROM announcements WHERE created_by = ?",
      [id]
    );

    // 3️⃣ shared_documents
    await connection.query(
      "DELETE FROM shared_documents WHERE shared_to = ?",
      [id]
    );

    // 4️⃣ shared_folders
    await connection.query(
      "DELETE FROM shared_folders WHERE shared_to = ?",
      [id]
    );

    // 5️⃣ folders owned by user
    await connection.query(
      "DELETE FROM folders WHERE user_id = ?",
      [id]
    );

    // 6️⃣ FINALLY delete user
    await connection.query(
      "DELETE FROM userstable WHERE id = ?",
      [id]
    );

    await connection.commit();
    // 🔥 ACTIVITY LOG (DELETE USER)
    logActivity({
      userId: req.user.userId,
      module: MODULES.USER,
      action: ACTIONS.DELETE,
      entityType: "user",
      entityId: id,
      description: `Deleted user ${userData?.email || id} and all related data`,
      oldValue: userData
        ? {
          firstname: userData.firstname,
          lastname: userData.lastname,
          email: userData.email
        }
        : null,
      newValue: null,
      req
    });

    res.json({
      message: "User and all related data deleted successfully",
    });

  } catch (err) {
    if (connection) await connection.rollback();

    console.error("❌ Delete user failed:", err);

    res.status(500).json({
      message: "Failed to delete user and related data",
    });
  } finally {
    if (connection) connection.release();
  }
};




// ================= Get All Users =================
exports.getAllUsers = async (req, res) => {
  try {
    const userId = req.user.userId;

    const query = "SELECT id, firstname, lastname, email FROM userstable WHERE id != ?";
    const params = [userId];

    const [users] = await db.query(query, params);
    res.json(users);
  } catch (err) {
    console.error("Error fetching users:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.updateUserDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    // Safety: only allow self update or super admin
    if (String(id) !== String(userId) && req.user.role !== "Super Admin") {
      return res.status(403).json({ message: "You are not authorized to update this profile." });
    }

    const [[oldUser]] = await db.query(
      "SELECT firstname, lastname, email FROM userstable WHERE id = ?",
      [id]
    );

    if (!oldUser) {
      return res.status(404).json({ message: "User not found." });
    }

    const { firstname, lastname, email } = req.body;
    const trimmedEmail = email ? email.trim().toLowerCase() : oldUser.email;
    const trimmedFirstname = firstname ? firstname.trim() : oldUser.firstname;
    const trimmedLastname = lastname ? lastname.trim() : oldUser.lastname;

    if (!trimmedEmail) {
      return res.status(400).json({ message: "Email is required." });
    }

    // Check if new email already belongs to another user
    if (trimmedEmail !== oldUser.email.toLowerCase()) {
      const [existingUsers] = await db.query(
        "SELECT id FROM userstable WHERE LOWER(email) = ? AND id != ?",
        [trimmedEmail, id]
      );
      if (existingUsers.length > 0) {
        return res.status(409).json({ message: "This email address is already registered with another account." });
      }
    }

    const [result] = await db.query(
      `UPDATE userstable
       SET firstname = ?, lastname = ?, email = ?, updated_at = CURRENT_TIMESTAMP 
       WHERE id = ?`,
      [trimmedFirstname, trimmedLastname, trimmedEmail, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "User not found." });
    }

    // 🔥 ACTIVITY LOG (UPDATE USER DETAILS)
    logActivity({
      userId: req.user.userId,
      module: MODULES.USER,
      action: ACTIONS.UPDATE,
      entityType: "user",
      entityId: id,
      description: `Updated profile details for ${trimmedEmail}`,
      oldValue: {
        firstname: oldUser.firstname,
        lastname: oldUser.lastname,
        email: oldUser.email
      },
      newValue: {
        firstname: trimmedFirstname,
        lastname: trimmedLastname,
        email: trimmedEmail
      },
      req
    });

    res.status(200).json({ message: "Profile updated successfully." });
  } catch (error) {
    console.error("Error updating user details:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "This email address is already registered with another account." });
    }
    res.status(500).json({ message: "Failed to update profile. Please try again." });
  }
};

exports.getUserDetails = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await db.query(
      `SELECT id, firstname, lastname, email, created_at, updated_at, twofa_enabled, twofa_confirmed_at FROM userstable WHERE id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "User not found." });
    }

    const user = rows[0];

    // Fetch user's role
    const [roleRows] = await db.query(
      `SELECT r.name FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = ?
       LIMIT 1`,
      [id]
    );
    user.role = roleRows.length > 0 ? roleRows[0].name : "User";

    // Fetch groups the user is in
    const [groups] = await db.query(
      `SELECT g.id, g.name
       FROM user_groups g
       JOIN group_members gm ON g.id = gm.group_id
       WHERE gm.user_id = ?`,
      [id]
    );

    // Fetch members for each group
    for (let group of groups) {
      const [members] = await db.query(
        `SELECT u.id, CONCAT(u.firstname, ' ', u.lastname) AS display_name
         FROM group_members gm
         JOIN userstable u ON gm.user_id = u.id
         WHERE gm.group_id = ?`,
        [group.id]
      );
      group.members = members;
    }

    user.groups = groups;

    res.json(user);
  } catch (error) {
    console.error("Error fetching user details:", error);
    res.status(500).json({ message: "Internal server error", error });
  }
};

exports.resetUser2FA = async (req, res) => {
  try {
    const { id } = req.params;

    const [[user]] = await db.query(
      "SELECT id, email FROM userstable WHERE id = ?",
      [id]
    );

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    // Reset 2FA fields for user
    await db.query(
      "UPDATE userstable SET twofa_enabled = 0, twofa_secret = NULL, twofa_confirmed_at = NULL WHERE id = ?",
      [id]
    );

    // Delete all backup codes for user
    await db.query("DELETE FROM twofa_backup_codes WHERE user_id = ?", [id]);

    logActivity({
      userId: req.user.userId,
      module: MODULES.USER,
      action: ACTIONS.UPDATE,
      entityType: "user",
      entityId: id,
      description: `Reset 2FA authentication for user ${user.email}`,
      req
    });

    res.json({ message: "Two-Factor Authentication reset successfully. User will see the 2FA QR code scanner on next login." });
  } catch (error) {
    console.error("Error resetting 2FA for user:", error);
    res.status(500).json({ message: "Failed to reset 2FA for user." });
  }
};

/* =========================================================
   DEVICE SESSIONS & AUDIT LOGS MANAGEMENT
   ========================================================= */

exports.getActiveSessions = async (req, res) => {
  try {
    const userId = req.user.userId;
    const currentSessionId = req.user.sessionId || null;

    const [sessions] = await db.query(
      `SELECT session_id, device_type, device_name, os_name, browser_name, ip_address, logged_in_at, last_active_at
       FROM user_active_sessions
       WHERE user_id = ? AND is_active = 1
       ORDER BY logged_in_at DESC`,
      [userId]
    );

    // Group into 3 standard slots (desktop, tablet, mobile)
    const slots = {
      desktop: null,
      tablet: null,
      mobile: null,
    };

    sessions.forEach((s) => {
      const isCurrent = currentSessionId && s.session_id === currentSessionId;
      const formatted = {
        ...s,
        is_current_device: Boolean(isCurrent),
      };

      if (s.device_type === "desktop" && !slots.desktop) {
        slots.desktop = formatted;
      } else if (s.device_type === "tablet" && !slots.tablet) {
        slots.tablet = formatted;
      } else if (s.device_type === "mobile" && !slots.mobile) {
        slots.mobile = formatted;
      }
    });

    res.json({
      activeCount: sessions.length,
      maxAllowed: 3,
      currentSessionId,
      slots,
      allSessions: sessions.map((s) => ({
        ...s,
        is_current_device: Boolean(currentSessionId && s.session_id === currentSessionId),
      })),
    });
  } catch (error) {
    console.error("Error fetching active sessions:", error);
    res.status(500).json({ message: "Failed to retrieve active device sessions" });
  }
};

exports.revokeSession = async (req, res) => {
  try {
    const userId = req.user.userId;
    const { sessionId } = req.params;

    if (!sessionId) {
      return res.status(400).json({ message: "Session ID is required" });
    }

    const [rows] = await db.query(
      "SELECT * FROM user_active_sessions WHERE session_id = ? AND user_id = ? AND is_active = 1",
      [sessionId, userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Active session not found or already terminated" });
    }

    const targetSession = rows[0];

    // 1. Invalidate session in active sessions table
    await db.query(
      "UPDATE user_active_sessions SET is_active = 0 WHERE session_id = ? AND user_id = ?",
      [sessionId, userId]
    );

    // 2. Update session log
    await db.query(
      "UPDATE user_session_logs SET logged_out_at = NOW(), logout_reason = 'remote_revoked' WHERE session_id = ? AND logged_out_at IS NULL",
      [sessionId]
    );

    // 3. Socket event to immediately terminate the target client session
    try {
      const io = getIO();
      io.to(`session_${sessionId}`).emit("session_revoked", {
        sessionId,
        reason: "REMOTE_REVOKED",
        message: `Your session on ${targetSession.device_name || "this device"} was remotely logged out from your account settings.`,
      });
      io.to(`user_${userId}`).emit("session_revoked", {
        sessionId,
        reason: "REMOTE_REVOKED",
        message: `Your session on ${targetSession.device_name || "this device"} was remotely logged out.`,
      });
    } catch (sockErr) {
      console.warn("Socket broadcast error on remote revocation:", sockErr.message);
    }

    // 4. Activity log
    logActivity({
      userId,
      module: MODULES.AUTH,
      action: ACTIONS.LOGOUT,
      entityType: "session",
      entityId: sessionId,
      description: `Remotely logged out device: ${targetSession.device_name || targetSession.device_type} (${targetSession.os_name}, ${targetSession.browser_name})`,
      req,
    });

    res.json({ message: `Successfully logged out ${targetSession.device_name || targetSession.device_type}` });
  } catch (error) {
    console.error("Error revoking session:", error);
    res.status(500).json({ message: "Failed to logout device session" });
  }
};

exports.getSessionLogs = async (req, res) => {
  try {
    const userId = req.user.userId;
    const limit = parseInt(req.query.limit, 10) || 50;

    const [logs] = await db.query(
      `SELECT session_id, device_type, device_name, os_name, browser_name, ip_address, logged_in_at, logged_out_at, logout_reason, created_at
       FROM user_session_logs
       WHERE user_id = ?
       ORDER BY logged_in_at DESC
       LIMIT ?`,
      [userId, limit]
    );

    res.json(logs);
  } catch (error) {
    console.error("Error fetching session logs:", error);
    res.status(500).json({ message: "Failed to retrieve session logs" });
  }
};

exports.revokeAllOtherSessions = async (req, res) => {
  try {
    const userId = req.user.userId;
    const currentSessionId = req.user.sessionId || null;

    let query = "SELECT * FROM user_active_sessions WHERE user_id = ? AND is_active = 1";
    const queryParams = [userId];

    if (currentSessionId) {
      query += " AND session_id != ?";
      queryParams.push(currentSessionId);
    }

    const [activeSessions] = await db.query(query, queryParams);

    if (!activeSessions || activeSessions.length === 0) {
      return res.json({ message: "No other active sessions found to log out", revokedCount: 0 });
    }

    const sessionIds = activeSessions.map((s) => s.session_id);

    // 1. Mark as inactive in user_active_sessions
    await db.query(
      "UPDATE user_active_sessions SET is_active = 0 WHERE user_id = ? AND session_id IN (?)",
      [userId, sessionIds]
    );

    // 2. Mark logout in user_session_logs
    await db.query(
      "UPDATE user_session_logs SET logged_out_at = NOW(), logout_reason = 'remote_revoked_all' WHERE user_id = ? AND session_id IN (?) AND logged_out_at IS NULL",
      [userId, sessionIds]
    );

    // 3. Emit real-time socket events to revoked sessions
    try {
      const io = getIO();
      sessionIds.forEach((sessionId) => {
        io.to(`session_${sessionId}`).emit("session_revoked", {
          sessionId,
          reason: "REMOTE_REVOKED_ALL",
          message: "Your session was remotely logged out because all other devices were signed out.",
        });
      });
      io.to(`user_${userId}`).emit("session_revoked", {
        reason: "REMOTE_REVOKED_ALL",
        message: `Signed out of ${sessionIds.length} other device(s).`,
      });
    } catch (sockErr) {
      console.warn("Socket broadcast error on remote revoke all:", sockErr.message);
    }

    // 4. Log activity
    logActivity({
      userId,
      module: MODULES.AUTH,
      action: ACTIONS.LOGOUT,
      entityType: "session",
      description: `Signed out of ${sessionIds.length} other active device session(s)`,
      req,
    });

    res.json({
      message: `Successfully logged out ${sessionIds.length} other active device(s)`,
      revokedCount: sessionIds.length,
    });
  } catch (error) {
    console.error("Error revoking all other sessions:", error);
    res.status(500).json({ message: "Failed to log out all other devices" });
  }
};


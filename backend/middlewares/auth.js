const jwt = require("jsonwebtoken");
require("dotenv").config();
const db = require("../db");

const JWT_SECRET = process.env.SECRET_KEY;

// In-memory cache for user permissions & roles to prevent pool exhaustion on concurrent requests
const userPermCache = new Map(); // userId -> { roleName, permissionsMap, timestamp }
const PERM_CACHE_TTL_MS = 30 * 1000; // 30 seconds TTL

async function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers["authorization"];
    let token = authHeader && authHeader.split(" ")[1];

    // SSE support
    if (!token && req.query.token) {
      token = req.query.token;
    }

    if (!token) {
      return res.status(401).json({ message: "No token provided" });
    }

    // 🔴 1. BLACKLIST CHECK
    const [rows] = await db.query(
      "SELECT id FROM blacklisted_tokens WHERE token = ?",
      [token]
    );

    if (rows.length > 0) {
      return res.status(401).json({
        message: "Token blacklisted! You have to login again"
      });
    }

    // 🟢 2. VERIFY TOKEN (SYNC)
    let user;
    try {
      user = jwt.verify(token, JWT_SECRET);
    } catch (err) {
      const ALT_SECRET = process.env.JWT_SECRET;
      if (ALT_SECRET && ALT_SECRET !== JWT_SECRET) {
        try {
          user = jwt.verify(token, ALT_SECRET);
        } catch (err2) {
          throw err;
        }
      } else {
        throw err;
      }
    }

    // 🟢 2.5 SUPPORT DOCUMENT / FOLDER SHARE TOKENS (e.g. for OnlyOffice editor or link viewers)
    if (!user.userId && (user.documentId || user.folderId)) {
      req.user = {
        userId: 0,
        email: user.email || user.recipient_email || user.recipientEmail || "external@user.com",
        role: user.role || "Viewer",
        tokenId: user.tokenId || user.token_id || user.shareId || null,
        isShareToken: true,
        redactions: user.redactions || [],
        documentId: user.documentId,
        folderId: user.folderId
      };
      return next();
    }

    // 🟢 3. VERIFY IF USER EXISTS IN DATABASE
    const [userRows] = await db.query(
      "SELECT id FROM userstable WHERE id = ?",
      [user.userId]
    );

    if (userRows.length === 0) {
      return res.status(401).json({
        message: "User no longer exists! You have to login again"
      });
    }

    // 🟢 3.5 VERIFY IF SESSION IS ACTIVE (IF SESSION ID IS PRESENT IN TOKEN)
    if (user.sessionId) {
      const [sessionRows] = await db.query(
        "SELECT id FROM user_active_sessions WHERE session_id = ? AND is_active = 1",
        [user.sessionId]
      );

      if (sessionRows.length === 0) {
        return res.status(401).json({
          session_terminated: true,
          message: "Session expired or logged out from another device"
        });
      }
    }

    // 🟢 4. FETCH LATEST ROLE AND PERMISSIONS (WITH 30s IN-MEMORY CACHE)
    let roleName = null;
    let permissionsMap = {};

    const cached = userPermCache.get(user.userId);
    const now = Date.now();

    if (cached && (now - cached.timestamp < PERM_CACHE_TTL_MS)) {
      roleName = cached.roleName;
      permissionsMap = cached.permissionsMap;
    } else {
      let roleId = null;
      const [roleRows] = await db.query(
        `SELECT r.id, r.name
         FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = ?
         LIMIT 1`,
        [user.userId]
      );

      if (roleRows.length > 0) {
        roleId = roleRows[0].id;
        roleName = roleRows[0].name;
      }

      if (roleId) {
        const [permRows] = await db.query(
          `SELECT p.code, pr.allow
           FROM permission_roles pr
           JOIN permissions p ON p.id = pr.permission_id
           WHERE pr.role_id = ?`,
          [roleId]
        );

        permRows.forEach((row) => {
          permissionsMap[row.code] = row.allow === 1;
        });
      }

      userPermCache.set(user.userId, {
        roleName,
        permissionsMap,
        timestamp: now,
      });
    }

    // Compare role and permissions with token payload (sort keys for stable comparison)
    const tokenPermissionsStr = JSON.stringify(Object.keys(user.permissions || {}).sort().reduce((acc, k) => { acc[k] = user.permissions[k]; return acc; }, {}));
    const dbPermissionsStr = JSON.stringify(Object.keys(permissionsMap || {}).sort().reduce((acc, k) => { acc[k] = permissionsMap[k]; return acc; }, {}));

    if (user.role !== roleName || tokenPermissionsStr !== dbPermissionsStr) {
      console.log(`[Auth Middleware] Mismatch detected for user ${user.userId}. Generating fresh token.`);

      const newToken = jwt.sign(
        {
          userId: user.userId,
          sessionId: user.sessionId || null,
          deviceType: user.deviceType || null,
          firstname: user.firstname,
          lastname: user.lastname,
          email: user.email,
          role: roleName,
          permissions: permissionsMap,
        },
        JWT_SECRET,
        { expiresIn: "15m" }
      );

      // Send the new token in response headers
      res.setHeader("X-New-Token", newToken);
      res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, X-New-Token, Content-Type, Content-Length");

      req.user = {
        ...user,
        role: roleName,
        permissions: permissionsMap,
      };
    } else {
      req.user = user;
    }

    next();

  } catch (err) {
    console.error("Auth error:", err.message);
    return res.status(401).json({
      message: "Invalid or expired token"
    });
  }
}

/* ===============================
   ADMIN CHECK (OPTIONAL)
   =============================== */
function isAdmin(req, res, next) {
  if (req.user?.role === "Admin") {
    return next();
  }
  return res.status(403).json({ message: "Access denied: Admins only" });
}

/* ===============================
   USER MANAGEMENT PERMISSIONS
   =============================== */
const userManagementPermissions = {
  getUsers: {
    type: "OR",
    perms: ["canViewUserMangPage", "canViewGeneralPage"],
  },
  addUser: {
    type: "AND",
    perms: ["canViewUserMangPage", "canAddUser"],
  },
  updateUser: {
    type: "AND",
    perms: ["canViewUserMangPage", "canEditUser"],
  },
  deleteUser: {
    type: "AND",
    perms: ["canViewUserMangPage", "canDeleteUser"],
  },
};

/* ===============================
   AUTHORIZATION MIDDLEWARE
   =============================== */
const authorizedUserManagement = (action) => {
  return (req, res, next) => {
    // console.log("🔥 authorizedUserManagement hit");
    // console.log("Action:", action);
    // console.log("User role:", req.user?.role);
    // console.log("User permissions:", req.user?.permissions);

    const { role, permissions } = req.user || {};

    // ✅ Super Admin shortcut
    if (role === "Super Admin") {
      return next();
    }

    // ❌ Permissions missing
    if (!permissions || typeof permissions !== "object") {
      return res.status(403).json({ message: "Permissions not found" });
    }

    const config = userManagementPermissions[action];

    if (!config) {
      return res
        .status(500)
        .json({ message: "Authorization config missing" });
    }

    const { type, perms } = config;
    let allowed = false;

    if (type === "OR") {
      allowed = perms.some((perm) => permissions[perm] === true);
    } else if (type === "AND") {
      allowed = perms.every((perm) => permissions[perm] === true);
    }

    if (!allowed) {
      return res.status(403).json({ message: "Access Denied" });
    }

    // ✅ Permission passed
    return next();
  };
};

module.exports = {
  authenticateToken,
  isAdmin,
  authorizedUserManagement,
};

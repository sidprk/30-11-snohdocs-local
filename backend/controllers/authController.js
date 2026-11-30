require("dotenv").config();
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { authenticator } = require("otplib");
const QRCode = require("qrcode");
const db = require("../db"); // Correct path to your database connection file
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");
const { sendEmail } = require("../services/emailService");
const { detectDeviceInfo } = require("../utils/deviceDetector");
const { getIO } = require("../socket");
const { checkUnusualLoginAnomaly } = require("../services/anomalyDetectionService");

authenticator.options = { step: 30, digits: 6, window: 2 };

// const JWT_SECRET = 'qwertyuiop0987654321!@#$%^&*()';
const JWT_SECRET = process.env.SECRET_KEY;

const getCookieOptions = (req) => {
  const isSecure = process.env.COOKIE_SECURE === "true" || 
                   (process.env.FRONTEND_URL && process.env.FRONTEND_URL.startsWith("https:")) || 
                   req.secure || 
                   req.headers["x-forwarded-proto"] === "https";

  const sameSiteSetting = process.env.COOKIE_SAMESITE || (isSecure ? "none" : "lax");

  return {
    httpOnly: true,
    secure: isSecure,
    sameSite: sameSiteSetting,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  };
};

const getUserRoleAndPermissions = async (userId) => {
  // 1) Role
  let roleName = null;
  let roleId = null;

  const [roleRows] = await db.query(
    `SELECT r.id, r.name
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ?
     LIMIT 1`,
    [userId]
  );

  if (roleRows.length > 0) {
    roleId = roleRows[0].id;
    roleName = roleRows[0].name;
  }

  // 2) Permissions
  let permissionsMap = {};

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

  return { roleName, permissionsMap };
};

// Function to handle user signup logic
exports.signup = async (req, res) => {
  const { firstname, lastname, email, password } = req.body;

  // Password validation (as per conditions)
  const passwordRegex =
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#$%^&*])(?=.{12,})/;
  if (!passwordRegex.test(password)) {
    return res
      .status(400)
      .json({
        message:
          "Password must be at least 12 characters, contain uppercase, lowercase, number, and special character.",
      });
  }
  // if (password.toLowerCase().includes(firstname.toLowerCase())) {
  //   return res
  //     .status(400)
  //     .json({ message: "Password cannot contain your username." });
  // }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    await db.query(
      "INSERT INTO userstable (firstname, lastname, email, password) VALUES (?, ?, ?,?)",
      [firstname, lastname, email, hashedPassword]
    ); 

    res.status(201).json({ message: "User created successfully" });
  } catch (error) {
    console.error(error);
    if (error.code === "ER_DUP_ENTRY") {
      return res
        .status(409)
        .json({ message: "Username or email already exists" });
    }
    res.status(500).json({ message: "Server error" });
  }
};



exports.login = async (req, res) => {
  const { email, password } = req.body;

  try {
    const [rows] = await db.query(
      "SELECT * FROM userstable WHERE email = ?",
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const user = rows[0];

    // 1. Check if user account is currently locked out
    if (user.lockout_until) {
      const lockoutTime = new Date(user.lockout_until);
      const now = new Date();
      if (lockoutTime > now) {
        const remainingSeconds = Math.ceil((lockoutTime.getTime() - now.getTime()) / 1000);
        return res.status(429).json({
          isLocked: true,
          lockoutSeconds: remainingSeconds,
          message: `Too many failed password attempts. Please wait ${remainingSeconds} second(s) or contact your admin.`,
        });
      }
    }

    // 2. Compare password
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      let currentAttempts = user.failed_login_attempts || 0;
      if (user.lockout_until && new Date(user.lockout_until) <= new Date()) {
        currentAttempts = 0;
      }
      const newAttempts = currentAttempts + 1;

      if (newAttempts >= 3) {
        // Lock for 1 minute (60 seconds)
        await db.query(
          "UPDATE userstable SET failed_login_attempts = 3, lockout_until = DATE_ADD(NOW(), INTERVAL 1 MINUTE) WHERE id = ?",
          [user.id]
        );

        // System Log: Record lockout in activity_logs
        logActivity({
          userId: user.id,
          module: MODULES.AUTH,
          action: ACTIONS.LOGIN,
          entityType: "user",
          entityId: user.id,
          description: `Account temporarily locked for 1 minute due to 3 failed password attempts.`,
          newValue: {
            failedAttempts: 3,
            lockoutSeconds: 60,
            ipAddress: req.ip,
          },
          req,
        });

        return res.status(429).json({
          isLocked: true,
          lockoutSeconds: 60,
          attemptsLeft: 0,
          message: "Too many failed password attempts. Account locked for 1 minute. Please contact your admin.",
        });
      } else {
        const attemptsLeft = 3 - newAttempts;
        await db.query(
          "UPDATE userstable SET failed_login_attempts = ?, lockout_until = NULL WHERE id = ?",
          [newAttempts, user.id]
        );

        // System Log: Record failed attempt
        logActivity({
          userId: user.id,
          module: MODULES.AUTH,
          action: ACTIONS.LOGIN,
          entityType: "user",
          entityId: user.id,
          description: `Failed password login attempt (${newAttempts}/3) for user: ${user.email}`,
          req,
        });

        return res.status(401).json({
          isLocked: false,
          attemptsLeft: attemptsLeft,
          message: `Incorrect password. ${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} remaining before 1-minute lockout.`,
        });
      }
    }

    // 3. Password is correct -> Reset failed attempts & lockout (only if previously set)
    if (user.failed_login_attempts > 0 || user.lockout_until) {
      await db.query(
        "UPDATE userstable SET failed_login_attempts = 0, lockout_until = NULL WHERE id = ?",
        [user.id]
      );
    }

    // 📱 Detect device information
    const devInfo = detectDeviceInfo(req);

    // 🔒 Enforce Single Account Device Limit (1 Desktop, 1 Tablet, 1 Mobile)
    const [activeSessions] = await db.query(
      "SELECT * FROM user_active_sessions WHERE user_id = ? AND device_type = ? AND is_active = 1",
      [user.id, devInfo.deviceType]
    );

    if (activeSessions.length > 0) {
      const activeSession = activeSessions[0];
      // Generate short-lived conflict resolution token
      const pendingConflictToken = jwt.sign(
        {
          userId: user.id,
          isConflictPending: true,
          deviceType: devInfo.deviceType,
          oldSessionId: activeSession.session_id,
        },
        JWT_SECRET,
        { expiresIn: "10m" }
      );

      return res.json({
        device_conflict: true,
        conflict_device: {
          device_type: activeSession.device_type,
          device_name: activeSession.device_name || "Device",
          os_name: activeSession.os_name || "Unknown OS",
          browser_name: activeSession.browser_name || "Unknown Browser",
          ip_address: activeSession.ip_address || "Unknown IP",
          logged_in_at: activeSession.logged_in_at,
        },
        current_device: {
          device_type: devInfo.deviceType,
          device_name: devInfo.deviceName,
          os_name: devInfo.osName,
          browser_name: devInfo.browserName,
          ip_address: devInfo.ipAddress,
        },
        pendingConflictToken,
      });
    }

    // Check 2FA status for user
    if (user.twofa_enabled && user.twofa_confirmed_at) {
      // 2FA is already enabled -> Prompt user for 2FA code directly
      const pendingToken = jwt.sign(
        { userId: user.id, is2faPending: true, isSetup: false, deviceType: devInfo.deviceType },
        JWT_SECRET,
        { expiresIn: "10m" }
      );

      return res.json({
        twofa_required: true,
        is_setup: false,
        pendingToken,
      });
    } else {
      // First-time 2FA setup needed -> Generate QR Code and Secret Key
      const ISSUER = process.env.APP_ISSUER || "SnohAI";
      let secret = user.twofa_secret;

      if (!secret) {
        secret = authenticator.generateSecret();
        await db.query(
          "UPDATE userstable SET twofa_secret = ? WHERE id = ?",
          [secret, user.id]
        );
      }

      const otpauth = authenticator.keyuri(user.email, ISSUER, secret);
      const qrCode = await QRCode.toDataURL(otpauth, { margin: 1, width: 240 });

      const pendingToken = jwt.sign(
        { userId: user.id, is2faPending: true, isSetup: true, deviceType: devInfo.deviceType },
        JWT_SECRET,
        { expiresIn: "10m" }
      );

      return res.json({
        twofa_required: true,
        is_setup: true,
        pendingToken,
        qrCode,
        secret,
      });
    }

  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.resolveDeviceConflict = async (req, res) => {
  const { pendingConflictToken } = req.body;

  if (!pendingConflictToken) {
    return res.status(400).json({ message: "Pending conflict token is required" });
  }

  try {
    let decoded;
    try {
      decoded = jwt.verify(pendingConflictToken, JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ message: "Session expired or invalid token. Please log in again." });
    }

    if (!decoded || !decoded.isConflictPending || !decoded.userId || !decoded.oldSessionId) {
      return res.status(401).json({ message: "Invalid conflict session token." });
    }

    const { userId, oldSessionId, deviceType } = decoded;

    // 1. Invalidate old active session
    await db.query(
      "UPDATE user_active_sessions SET is_active = 0 WHERE session_id = ?",
      [oldSessionId]
    );

    // 2. Update session log for old session
    await db.query(
      "UPDATE user_session_logs SET logged_out_at = NOW(), logout_reason = 'device_limit_replaced' WHERE session_id = ? AND logged_out_at IS NULL",
      [oldSessionId]
    );

    // 3. Socket event to disconnect old session
    try {
      const io = getIO();
      io.to(`session_${oldSessionId}`).emit("session_revoked", {
        sessionId: oldSessionId,
        reason: "DEVICE_LIMIT_REPLACED",
        message: "Your session was logged out because your account was logged in on another device of the same type."
      });
      io.to(`user_${userId}`).emit("session_revoked", {
        sessionId: oldSessionId,
        reason: "DEVICE_LIMIT_REPLACED",
        message: "Your session was logged out because your account was logged in on another device of the same type."
      });
    } catch (sockErr) {
      console.warn("Socket broadcast error on conflict resolve:", sockErr.message);
    }

    // 4. Activity Log
    logActivity({
      userId: userId,
      module: MODULES.AUTH,
      action: ACTIONS.LOGOUT,
      entityType: "user",
      entityId: userId,
      description: `Previous ${deviceType} session (${oldSessionId.substring(0, 8)}...) terminated to allow new login`,
      req
    });

    // 5. Fetch user to construct 2FA response
    const [rows] = await db.query(
      "SELECT * FROM userstable WHERE id = ?",
      [userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = rows[0];

    if (user.twofa_enabled && user.twofa_confirmed_at) {
      const pendingToken = jwt.sign(
        { userId: user.id, is2faPending: true, isSetup: false, deviceType },
        JWT_SECRET,
        { expiresIn: "10m" }
      );

      return res.json({
        twofa_required: true,
        is_setup: false,
        pendingToken,
        message: "Previous device logged out successfully. Please verify 2FA to complete login."
      });
    } else {
      const ISSUER = process.env.APP_ISSUER || "SnohAI";
      let secret = user.twofa_secret;

      if (!secret) {
        secret = authenticator.generateSecret();
        await db.query(
          "UPDATE userstable SET twofa_secret = ? WHERE id = ?",
          [secret, user.id]
        );
      }

      const otpauth = authenticator.keyuri(user.email, ISSUER, secret);
      const qrCode = await QRCode.toDataURL(otpauth, { margin: 1, width: 240 });

      const pendingToken = jwt.sign(
        { userId: user.id, is2faPending: true, isSetup: true, deviceType },
        JWT_SECRET,
        { expiresIn: "10m" }
      );

      return res.json({
        twofa_required: true,
        is_setup: true,
        pendingToken,
        qrCode,
        secret,
        message: "Previous device logged out successfully. Please set up 2FA to complete login."
      });
    }

  } catch (error) {
    console.error("Resolve Device Conflict Error:", error);
    res.status(500).json({ message: "Server error during conflict resolution" });
  }
};

exports.verify2FALogin = async (req, res) => {
  const { pendingToken, otp, backupCode, secretKey, emailOtp } = req.body;

  if (!pendingToken) {
    return res.status(400).json({ message: "Pending token is required" });
  }

  try {
    let decoded;
    try {
      decoded = jwt.verify(pendingToken, JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ message: "Session expired or invalid token. Please log in again." });
    }

    if (!decoded || !decoded.is2faPending || !decoded.userId) {
      return res.status(401).json({ message: "Invalid 2FA session token." });
    }

    const [rows] = await db.query(
      "SELECT * FROM userstable WHERE id = ?",
      [decoded.userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = rows[0];
    let isValid = false;
    let usedBackup = false;

    // Option 1: 6-Digit Authenticator OTP
    if (otp && user.twofa_secret) {
      isValid = authenticator.check(otp.trim(), user.twofa_secret);
    }
    // Option 2: Authenticator Secret Key match
    else if (secretKey && user.twofa_secret) {
      if (secretKey.trim() === user.twofa_secret) {
        isValid = true;
      }
    }
    // Option 3: Backup / Recovery Code
    else if (backupCode) {
      const cleanCode = backupCode.trim().replace(/\s|-/g, "").toUpperCase();
      const [backupRows] = await db.query(
        "SELECT id, code_hash FROM twofa_backup_codes WHERE user_id = ? AND used_at IS NULL",
        [user.id]
      );

      for (const row of backupRows) {
        const match = await bcrypt.compare(cleanCode, row.code_hash);
        if (match) {
          await db.query(
            "UPDATE twofa_backup_codes SET used_at = NOW() WHERE id = ?",
            [row.id]
          );
          isValid = true;
          usedBackup = true;
          break;
        }
      }
    }
    // Option 4: Gmail Email OTP
    else if (emailOtp) {
      const cleanEmailOtp = emailOtp.trim();
      const [otpRows] = await db.query(
        "SELECT email_otp FROM userstable WHERE id = ? AND email_otp = ? AND email_otp_expires_at > NOW()",
        [user.id, cleanEmailOtp]
      );

      if (otpRows.length > 0) {
        isValid = true;
        // Clear used Email OTP
        await db.query(
          "UPDATE userstable SET email_otp = NULL, email_otp_expires_at = NULL WHERE id = ?",
          [user.id]
        );
      }
    }

    if (!isValid) {
      return res.status(400).json({ message: "Invalid verification code or key." });
    }

    let generatedBackupCodes = null;

    // First-time setup confirmation
    if (!user.twofa_enabled || !user.twofa_confirmed_at) {
      await db.query(
        "UPDATE userstable SET twofa_enabled = 1, twofa_confirmed_at = NOW() WHERE id = ?",
        [user.id]
      );

      // Generate 10 single-use backup codes
      const codes = Array.from({ length: 10 }, () =>
        crypto.randomBytes(5).toString("hex").toUpperCase()
      );

      await db.query("DELETE FROM twofa_backup_codes WHERE user_id = ?", [user.id]);
      for (const c of codes) {
        const hash = await bcrypt.hash(c, 10);
        await db.query(
          "INSERT INTO twofa_backup_codes (user_id, code_hash) VALUES (?, ?)",
          [user.id, hash]
        );
      }
      generatedBackupCodes = codes;
    }

    /* AGREEMENT LOGIC */
    let agreementRequired = false;
    if (user.email === process.env.ADMIN_EMAIL) {
      const [agreementRows] = await db.query(
        "SELECT * FROM user_agreements WHERE user_id = ? AND is_submitted = 1 LIMIT 1",
        [user.id]
      );
      if (agreementRows.length === 0) {
        agreementRequired = true;
      }
    }

    /* ROLE LOGIC */
    const { roleName, permissionsMap } = await getUserRoleAndPermissions(user.id);

    // 📱 Detect device information
    const devInfo = detectDeviceInfo(req);

    // Invalidate any existing active sessions for this device category (to ensure single device rule)
    await db.query(
      "UPDATE user_active_sessions SET is_active = 0 WHERE user_id = ? AND device_type = ? AND is_active = 1",
      [user.id, devInfo.deviceType]
    );
    await db.query(
      "UPDATE user_session_logs SET logged_out_at = NOW(), logout_reason = 'device_limit_replaced' WHERE user_id = ? AND device_type = ? AND logged_out_at IS NULL",
      [user.id, devInfo.deviceType]
    );

    // Generate unique session identifier
    const sessionId = crypto.randomUUID();

    // 1. Store active session
    await db.query(
      `INSERT INTO user_active_sessions 
       (session_id, user_id, device_type, device_name, os_name, browser_name, ip_address, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [sessionId, user.id, devInfo.deviceType, devInfo.deviceName, devInfo.osName, devInfo.browserName, devInfo.ipAddress]
    );

    // 2. Store session history log
    await db.query(
      `INSERT INTO user_session_logs 
       (session_id, user_id, device_type, device_name, os_name, browser_name, ip_address, logged_in_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [sessionId, user.id, devInfo.deviceType, devInfo.deviceName, devInfo.osName, devInfo.browserName, devInfo.ipAddress]
    );

    const accessToken = jwt.sign(
      {
        userId: user.id,
        sessionId: sessionId,
        deviceType: devInfo.deviceType,
        firstname: user.firstname,
        lastname: user.lastname,
        email: user.email,
        role: roleName,
        permissions: permissionsMap,
      },
      JWT_SECRET,
      { expiresIn: "15m" }
    );

    const refreshToken = jwt.sign(
      { userId: user.id, sessionId: sessionId, email: user.email },
      process.env.REFRESH_SECRET,
      { expiresIn: "7d" }
    );

    logActivity({
      userId: user.id,
      module: MODULES.AUTH,
      action: ACTIONS.LOGIN,
      entityType: "user",
      entityId: user.id,
      description: `User ${user.email} logged in on ${devInfo.deviceName} (${devInfo.osName}, ${devInfo.browserName})`,
      newValue: {
        role: roleName,
        sessionId,
        deviceType: devInfo.deviceType,
        deviceName: devInfo.deviceName,
        agreementRequired,
        usedBackup
      },
      req
    });

    // 🚨 Module 46: Trigger Anomaly Check for Unusual IP / Geolocation Login
    try {
      checkUnusualLoginAnomaly({
        user,
        req,
        devInfo,
        sessionId
      }).catch((err) => console.error("Unusual login anomaly check error:", err.message));
    } catch (err) {
      console.error("Unusual login check failed:", err.message);
    }

    res.cookie("refreshToken", refreshToken, getCookieOptions(req));

    res.json({
      token: accessToken,
      sessionId: sessionId,
      deviceInfo: devInfo,
      message: "Login successful",
      agreementRequired,
      backupCodes: generatedBackupCodes,
      safeUser: {
        id: user.id,
        firstname: user.firstname,
        lastname: user.lastname,
        email: user.email,
        role: roleName,
      },
    });

  } catch (error) {
    console.error("2FA Verification Error:", error);
    res.status(500).json({ message: "Server error during 2FA verification" });
  }
};


// Update password
exports.updatePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const userId = req.user.userId;

  if (!newPassword || !currentPassword) {
    return res
      .status(400)
      .json({ message: "Current and new password required" });
  }

  try {
    const [rows] = await db.query(
      "SELECT password FROM userstable WHERE id = ?",
      [userId]
    );
    if (rows.length === 0)
      return res.status(404).json({ message: "User not found" });

    const valid = await bcrypt.compare(currentPassword, rows[0].password);
    if (!valid)
      return res.status(401).json({ message: "Current password is incorrect" });

    const hashed = await bcrypt.hash(newPassword, 10);
    await db.query("UPDATE userstable SET password = ? WHERE id = ?", [
      hashed,
      userId,
    ]);
    // 🔥 ACTIVITY LOG (UPDATE PASSWORD)
    logActivity({
      userId: userId,
      module: MODULES.AUTH,
      action: ACTIONS.UPDATE,
      entityType: "user",
      entityId: userId,
      description: `User updated password`,
      req
    });

    res.json({ message: "Password updated successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error updating password" });
  }
};


exports.refreshToken = async (req, res) => {
  // ⚠️ MUST BE ASYNC
  const token = req.cookies.refreshToken;
  if (!token)
    return res.status(401).json({ message: "No refresh token provided" });

  try {
    const payload = jwt.verify(token, process.env.REFRESH_SECRET);

    // If session ID was encoded, verify it is still active
    if (payload.sessionId) {
      const [sessionRows] = await db.query(
        "SELECT id, is_active FROM user_active_sessions WHERE session_id = ? AND is_active = 1",
        [payload.sessionId]
      );
      if (sessionRows.length === 0) {
        return res.status(401).json({ message: "Session expired or logged out from another device" });
      }
    }

    // 1. Fetch user details, including role, from the database
    const [rows] = await db.query(
      "SELECT id, firstname, lastname, email FROM userstable WHERE id = ?",
      [payload.userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }
    const user = rows[0];

    // 3) Role + permissions nikaalo (same as login)
    const { roleName, permissionsMap } = await getUserRoleAndPermissions(
      user.id
    );

    const newAccessToken = jwt.sign(
      {
        userId: user.id,
        sessionId: payload.sessionId || null,
        firstname: user.firstname,
        lastname: user.lastname,
        email: user.email,
        role: roleName,
        permissions: permissionsMap
      },
      JWT_SECRET,
      { expiresIn: "15m" }
    );

    res.json({ token: newAccessToken, sessionId: payload.sessionId || null });
  } catch (err) {
    console.error(err);
    return res
      .status(403)
      .json({ message: "Invalid or expired refresh token" });
  }
};



exports.logout = async (req, res) => {
  try {
    console.log("Logout API hit");
    const authHeader = req.headers.authorization;
    let userId = req.user?.userId || null;
    let sessionId = req.user?.sessionId || null;

    if (authHeader) {
      const token = authHeader.split(" ")[1];
      if (token) {
        // try to decode to get userId and sessionId for logging even if token is expired/invalid
        try {
          const decoded = jwt.decode(token);
          if (decoded && decoded.userId) {
            userId = decoded.userId;
          }
          if (decoded && decoded.sessionId) {
            sessionId = decoded.sessionId;
          }
        } catch (e) {
          console.error("Failed to decode token for logging:", e);
        }

        // save token in blacklist
        try {
          await db.query(
            "INSERT INTO blacklisted_tokens (token) VALUES (?)",
            [token]
          );
        } catch (dbErr) {
          console.error("Failed to blacklist token:", dbErr);
        }
      }
    }

    // Deactivate session in user_active_sessions & update user_session_logs
    if (sessionId) {
      try {
        await db.query(
          "UPDATE user_active_sessions SET is_active = 0 WHERE session_id = ?",
          [sessionId]
        );
        await db.query(
          "UPDATE user_session_logs SET logged_out_at = NOW(), logout_reason = 'user_logout' WHERE session_id = ? AND logged_out_at IS NULL",
          [sessionId]
        );
      } catch (sessErr) {
        console.error("Failed to update active sessions on logout:", sessErr);
      }
    }

    if (userId) {
      logActivity({
        userId: userId,
        module: MODULES.AUTH,
        action: ACTIONS.LOGOUT,
        entityType: "user",
        entityId: userId,
        description: `User logged out`,
        newValue: { sessionId },
        req
      });
    }

    const { maxAge, ...clearOptions } = getCookieOptions(req);
    res.clearCookie("refreshToken", { ...clearOptions, path: "/" });

    return res.json({ message: "Logged out successfully" });

  } catch (err) {
    console.error("Logout error:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.decodedToken = async (req, res) => {
  try {
    const { token } = req.query;

    if (!token) {
      return res.status(400).json({ error: "token is required" });
    }

    const decoded = jwt.verify(token, process.env.TOKEN_SECRET_KEY);

    if (!decoded.email) {
      return res.status(400).json({ error: "Email not found in token" });
    }

    // Check DB for lockout status
    let isLocked = false;
    let lockoutSeconds = 0;
    let attemptsLeft = 3;

    const [rows] = await db.query(
      "SELECT failed_login_attempts, lockout_until FROM userstable WHERE email = ?",
      [decoded.email]
    );

    if (rows.length > 0) {
      const user = rows[0];
      if (user.lockout_until) {
        const lockoutTime = new Date(user.lockout_until);
        const now = new Date();
        if (lockoutTime > now) {
          isLocked = true;
          lockoutSeconds = Math.ceil((lockoutTime.getTime() - now.getTime()) / 1000);
          attemptsLeft = 0;
        }
      } else if (user.failed_login_attempts) {
        attemptsLeft = Math.max(0, 3 - user.failed_login_attempts);
      }
    }

    return res.json({
      email: decoded.email,
      isLocked,
      lockoutSeconds,
      attemptsLeft,
    });
  } catch (error) {
    console.error("Decode error:", error.message);
    return res.status(401).json({ error: error.message });
  }
};

exports.checkLockout = async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) {
      return res.json({ isLocked: false, lockoutSeconds: 0, attemptsLeft: 3 });
    }

    const [rows] = await db.query(
      "SELECT failed_login_attempts, lockout_until FROM userstable WHERE email = ?",
      [email]
    );

    if (rows.length === 0) {
      return res.json({ isLocked: false, lockoutSeconds: 0, attemptsLeft: 3 });
    }

    const user = rows[0];
    if (user.lockout_until) {
      const lockoutTime = new Date(user.lockout_until);
      const now = new Date();
      if (lockoutTime > now) {
        const remainingSeconds = Math.ceil((lockoutTime.getTime() - now.getTime()) / 1000);
        return res.json({
          isLocked: true,
          lockoutSeconds: remainingSeconds,
          attemptsLeft: 0,
        });
      }
    }

    const attemptsLeft = user.failed_login_attempts ? Math.max(0, 3 - user.failed_login_attempts) : 3;
    return res.json({
      isLocked: false,
      lockoutSeconds: 0,
      attemptsLeft,
    });
  } catch (error) {
    console.error("Error checking lockout status:", error);
    res.status(500).json({ isLocked: false, lockoutSeconds: 0, attemptsLeft: 3 });
  }
};


exports.sendEmailOTP = async (req, res) => {
  const { pendingToken } = req.body;

  if (!pendingToken) {
    return res.status(400).json({ message: "Pending token is required" });
  }

  try {
    let decoded;
    try {
      decoded = jwt.verify(pendingToken, JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ message: "Session expired or invalid token. Please log in again." });
    }

    if (!decoded || !decoded.is2faPending || !decoded.userId) {
      return res.status(401).json({ message: "Invalid 2FA session token." });
    }

    const [rows] = await db.query(
      "SELECT id, firstname, lastname, email FROM userstable WHERE id = ?",
      [decoded.userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = rows[0];

    // Generate random 6-digit OTP
    const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();

    // Store in DB with 5-minute expiry
    await db.query(
      "UPDATE userstable SET email_otp = ?, email_otp_expires_at = DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE id = ?",
      [generatedOtp, user.id]
    );

    // Send email using emailService
    await sendEmail({
      to: user.email,
      subject: "Login Verification OTP Code - SnohAI",
      text: `Hello ${user.firstname || "User"},\n\nYour 6-digit login verification OTP code is: ${generatedOtp}\n\nThis code will expire in 5 minutes. If you did not request this verification, please secure your account immediately.\n\nBest regards,\nSnohAI Team`,
    });

    logActivity({
      userId: user.id,
      module: MODULES.AUTH,
      action: ACTIONS.UPDATE,
      entityType: "user",
      entityId: user.id,
      description: `Sent Email OTP for 2FA login to ${user.email}`,
      req
    });

    res.json({ message: `Verification OTP code has been sent to ${user.email}` });
  } catch (error) {
    console.error("Send Email OTP error:", error);
    res.status(500).json({ message: "Failed to send OTP to email. Please try again." });
  }
};

// 🔐 Verify 6-digit Authenticator Code for Password Reset
exports.verifyResetAuthenticator = async (req, res) => {
  const { email, code } = req.body;

  if (!email || !code) {
    return res.status(400).json({ message: "Email and 6-digit authenticator code are required." });
  }

  try {
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.toString().trim();

    const [rows] = await db.query(
      "SELECT id, firstname, lastname, email, twofa_secret FROM userstable WHERE LOWER(email) = ?",
      [cleanEmail]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "User not found with this email." });
    }

    const user = rows[0];

    if (!user.twofa_secret) {
      return res.status(400).json({
        message: "Authenticator 2FA is not enabled on this account. Please contact your administrator to reset your password.",
      });
    }

    const isValid = authenticator.check(cleanCode, user.twofa_secret);

    if (!isValid) {
      return res.status(400).json({
        message: "Invalid authenticator code. Please check your Authenticator app and try again.",
      });
    }

    // Generate short-lived reset token (10 minutes)
    const resetToken = jwt.sign(
      { userId: user.id, email: user.email, isResetPending: true },
      JWT_SECRET,
      { expiresIn: "10m" }
    );

    res.json({
      success: true,
      message: "Authenticator code verified successfully.",
      resetToken,
    });
  } catch (error) {
    console.error("Verify reset authenticator error:", error);
    res.status(500).json({ message: "Server error during authenticator code verification." });
  }
};

// 🔐 Complete Password Reset with Hashing & DB Update
exports.completePasswordReset = async (req, res) => {
  const { resetToken, newPassword, confirmPassword } = req.body;

  if (!resetToken || !newPassword || !confirmPassword) {
    return res.status(400).json({ message: "All fields are required." });
  }

  if (newPassword !== confirmPassword) {
    return res.status(400).json({ message: "New password and confirm password do not match." });
  }

  // Password strength validation
  const passwordRegex =
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~])[A-Za-z\d@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~]{12,}$/;
  if (!passwordRegex.test(newPassword)) {
    return res.status(400).json({
      message:
        "Password must be at least 12 characters and include uppercase, lowercase, number, and special character.",
    });
  }

  // Sequential characters check
  const sequences = ["abcdefghijklmnopqrstuvwxyz", "0123456789"];
  let hasSequence = false;
  sequences.forEach((seq) => {
    for (let i = 0; i < seq.length - 2; i++) {
      const part = seq.substring(i, i + 3);
      if (newPassword.toLowerCase().includes(part)) {
        hasSequence = true;
      }
    }
  });
  if (hasSequence) {
    return res.status(400).json({
      message: "Password cannot contain sequences like 'abc' or '123'.",
    });
  }

  // Repeated characters check
  if (/(.)\1{2,}/.test(newPassword)) {
    return res.status(400).json({
      message: "Password cannot contain repeated characters (e.g. 'aaa' or '111').",
    });
  }

  try {
    let decoded;
    try {
      decoded = jwt.verify(resetToken, JWT_SECRET);
    } catch (err) {
      return res.status(401).json({
        message: "Password reset session has expired or is invalid. Please verify your authenticator code again.",
      });
    }

    if (!decoded || !decoded.isResetPending || !decoded.userId) {
      return res.status(401).json({ message: "Invalid password reset session." });
    }

    const [userRows] = await db.query(
      "SELECT id, email FROM userstable WHERE id = ?",
      [decoded.userId]
    );

    if (userRows.length === 0) {
      return res.status(404).json({ message: "User not found." });
    }

    const user = userRows[0];
    const emailName = (user.email || "").split("@")[0].toLowerCase();
    const passLower = newPassword.toLowerCase();
    let hasEmailSequence = false;
    if (emailName.length < 3) {
      hasEmailSequence = passLower.includes(emailName);
    } else {
      for (let i = 0; i <= emailName.length - 3; i++) {
        const part = emailName.substring(i, i + 3);
        if (passLower.includes(part)) {
          hasEmailSequence = true;
          break;
        }
      }
    }

    if (hasEmailSequence) {
      return res.status(400).json({
        message: "Password cannot contain parts of your email name.",
      });
    }

    // Hash the new password with bcrypt
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update password in DB, reset failed attempts & lockout
    await db.query(
      "UPDATE userstable SET password = ?, failed_login_attempts = 0, lockout_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [hashedPassword, decoded.userId]
    );

    logActivity({
      userId: decoded.userId,
      module: MODULES.AUTH,
      action: ACTIONS.UPDATE,
      entityType: "user",
      entityId: decoded.userId,
      description: `Password reset successfully via Authenticator code for user: ${decoded.email}`,
      req,
    });

    res.json({
      success: true,
      message: "Password reset successfully! You can now log in with your new password.",
    });
  } catch (error) {
    console.error("Complete password reset error:", error);
    res.status(500).json({ message: "Server error during password reset. Please try again." });
  }
};



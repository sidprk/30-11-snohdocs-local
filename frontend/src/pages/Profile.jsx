import React, { useEffect, useState, useCallback } from "react";
import { jwtDecode } from "jwt-decode";
import {
  FiUser,
  FiLock,
  FiCalendar,
  FiLink,
  FiSave,
  FiEdit,
  FiX,
  FiChevronDown,
  FiChevronUp,
  FiCode,
  FiTerminal,
  FiMusic,
  FiUsers,
  FiCheckCircle,
  FiMinusCircle,
  FiEye,
  FiEyeOff,
  FiShield,
  FiSmartphone,
  FiTablet,
  FiMonitor,
  FiLogOut,
  FiActivity,
  FiRefreshCw,
  FiClock,
  FiGlobe,
} from "react-icons/fi";

const Profile = ({ axiosInstance, API_URL, toast }) => {
  const [user, setUser] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  const [loading, setLoading] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState({});
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [passwordChecks, setPasswordChecks] = useState({
    length: false,
    case: false,
    number: false,
    special: false,
    sequence: false,
    repeat: false,
    emailPart: false,
  });

  const resetPasswordChecks = () => {
    setPasswordChecks({
      length: false,
      case: false,
      number: false,
      special: false,
      sequence: false,
      repeat: false,
      emailPart: false,
    });
  };

  const containsEmailSequence = (password, email) => {
    if (!email || !password) return false;
    const emailName = email.split("@")[0].toLowerCase();
    const pass = password.toLowerCase();

    if (emailName.length < 3) {
      return pass.includes(emailName);
    }

    for (let i = 0; i <= emailName.length - 3; i++) {
      const part = emailName.substring(i, i + 3);
      if (pass.includes(part)) {
        return true;
      }
    }
    return false;
  };

  const checkPasswordStrength = (password) => {
    if (!password) {
      setPasswordChecks({
        length: false,
        case: false,
        number: false,
        special: false,
        sequence: false,
        repeat: false,
        emailPart: false,
      });
      return;
    }

    const hasLength = password.length >= 12;
    const hasLower = /[a-z]/.test(password);
    const hasUpper = /[A-Z]/.test(password);
    const hasCase = hasLower && hasUpper;
    const hasNumber = /\d/.test(password);
    const hasSpecial = /[@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~]/.test(password);

    const sequences = ["abcdefghijklmnopqrstuvwxyz", "0123456789"];
    let hasSequence = false;
    sequences.forEach((seq) => {
      for (let i = 0; i < seq.length - 2; i++) {
        const part = seq.substring(i, i + 3);
        if (password.toLowerCase().includes(part)) {
          hasSequence = true;
        }
      }
    });

    const repeated = /(.)\1{2,}/.test(password);
    const emailSequence = containsEmailSequence(password, formData.email);

    setPasswordChecks({
      length: hasLength,
      case: hasCase,
      number: hasNumber,
      special: hasSpecial,
      sequence: !hasSequence,
      repeat: !repeated,
      emailPart: !emailSequence,
    });
  };

  const allPasswordChecksPassed = Object.values(passwordChecks).every(Boolean);
  const passedChecks = Object.values(passwordChecks).filter(Boolean).length;
  const strengthWidthClass =
    passedChecks === 0
      ? "w-0"
      : passedChecks <= 2
        ? "w-1/4"
        : passedChecks <= 4
          ? "w-1/2"
          : passedChecks <= 6
            ? "w-3/4"
            : "w-full";

  const strengthColorClass =
    passedChecks <= 2
      ? "bg-[#ef4444]"
      : passedChecks <= 4
        ? "bg-[#f59e0b]"
        : passedChecks <= 6
          ? "bg-[#3b82f6]"
          : "bg-[#16a34a]";

  const strengthLabel =
    passedChecks <= 2
      ? "Weak"
      : passedChecks <= 4
        ? "Fair"
        : passedChecks <= 6
          ? "Good"
          : "Strong";

  const passwordRules = [
    { key: "length", label: "At least 12 chars", ok: passwordChecks.length },
    { key: "case", label: "One uppercase & lowercase", ok: passwordChecks.case },
    { key: "number", label: "At least one number", ok: passwordChecks.number },
    { key: "special", label: "At least one special char", ok: passwordChecks.special },
    { key: "sequence", label: "No sequences (abc/123)", ok: passwordChecks.sequence },
    { key: "repeat", label: "No repeated chars (aaa)", ok: passwordChecks.repeat },
    { key: "emailPart", label: "No email name sequence", ok: passwordChecks.emailPart },
  ];

  const [formData, setFormData] = useState({
    firstname: "",
    lastname: "",
    email: "",
    role: "",
    groups: [],
    created_at: "",
  });

  const [originalData, setOriginalData] = useState(null);

  const [passwordData, setPasswordData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  // 📱 Device Limit & Session Management States
  const [activeSessions, setActiveSessions] = useState({
    slots: { desktop: null, tablet: null, mobile: null },
    activeCount: 0,
    maxAllowed: 3,
    currentSessionId: null,
  });
  const [sessionLogs, setSessionLogs] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState(null);
  const [isRevokingAll, setIsRevokingAll] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      try {
        const decodedToken = jwtDecode(token);
        setUser(decodedToken);
        setFormData((prev) => ({
          ...prev,
          firstname: decodedToken.firstname || "",
          lastname: decodedToken.lastname || "",
          email: decodedToken.email || "",
          role: decodedToken.role || "",
        }));
      } catch (err) {
        console.error("Invalid token:", err);
      }
    }
  }, []);

  const fetchUserDetails = useCallback(async () => {
    if (!user || !user.userId) return;
    try {
      setLoading(true);
      const response = await axiosInstance.get(
        `/api/users/getUserDetails/${user.userId}`
      );
      setFormData(response.data);
      setOriginalData(response.data);
    } catch (error) {
      console.error("Error fetching user:", error);
      toast.error("Failed to load profile details");
    } finally {
      setLoading(false);
    }
  }, [user, axiosInstance, toast]);

  const fetchActiveSessions = useCallback(async () => {
    if (!user || !user.userId) return;
    try {
      setLoadingSessions(true);
      const response = await axiosInstance.get("/api/users/active-sessions");
      setActiveSessions(
        response.data || {
          slots: { desktop: null, tablet: null, mobile: null },
          activeCount: 0,
          maxAllowed: 3,
          currentSessionId: null,
        }
      );
    } catch (error) {
      console.error("Error fetching active sessions:", error);
    } finally {
      setLoadingSessions(false);
    }
  }, [user, axiosInstance]);

  const fetchSessionLogs = useCallback(async () => {
    if (!user || !user.userId) return;
    try {
      setLoadingLogs(true);
      const response = await axiosInstance.get("/api/users/session-logs?limit=50");
      setSessionLogs(response.data || []);
    } catch (error) {
      console.error("Error fetching session logs:", error);
    } finally {
      setLoadingLogs(false);
    }
  }, [user, axiosInstance]);

  // Direct logout of the current browser session
  const handleCurrentDeviceLogout = async () => {
    const confirmLogout = window.confirm("Are you sure you want to log out of your account?");
    if (!confirmLogout) return;

    try {
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        `/api/auth/logout`,
        {},
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
    } catch (error) {
      console.error("Logout API failed:", error);
    }

    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("hasShownGreeting");
    window.location.replace("/login");
  };

  // Remote revocation of another device session
  const handleRevokeSession = async (sessionId, deviceName, isCurrent) => {
    if (isCurrent) {
      return handleCurrentDeviceLogout();
    }

    if (!window.confirm(`Are you sure you want to remotely log out ${deviceName || "this device"}?`)) {
      return;
    }
    try {
      setRevokingSessionId(sessionId);
      const res = await axiosInstance.post(`/api/users/revoke-session/${sessionId}`);
      toast.success(res.data?.message || "Device logged out successfully");
      await Promise.all([fetchActiveSessions(), fetchSessionLogs()]);
    } catch (error) {
      console.error("Error revoking session:", error);
      toast.error(error.response?.data?.message || "Failed to logout device");
    } finally {
      setRevokingSessionId(null);
    }
  };

  // Sign out all other active devices
  const handleRevokeAllOtherSessions = async () => {
    if (
      !window.confirm(
        "Are you sure you want to sign out of all other devices? All other active sessions will be terminated immediately."
      )
    ) {
      return;
    }
    try {
      setIsRevokingAll(true);
      const res = await axiosInstance.post("/api/users/revoke-all-sessions");
      toast.success(res.data?.message || "Successfully signed out of all other devices");
      await Promise.all([fetchActiveSessions(), fetchSessionLogs()]);
    } catch (error) {
      console.error("Error revoking all other sessions:", error);
      toast.error(error.response?.data?.message || "Failed to sign out of other devices");
    } finally {
      setIsRevokingAll(false);
    }
  };

  useEffect(() => {
    if (user && user.userId) {
      fetchUserDetails();
      fetchActiveSessions();
      fetchSessionLogs();
    }
  }, [user, fetchUserDetails, fetchActiveSessions, fetchSessionLogs]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleCancelEdit = () => {
    if (originalData) {
      setFormData(originalData);
    }
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (!user || !user.userId) return;

    if (!formData.firstname || !formData.firstname.trim()) {
      toast.error("First name is required");
      return;
    }
    if (!formData.lastname || !formData.lastname.trim()) {
      toast.error("Last name is required");
      return;
    }
    if (!formData.email || !formData.email.trim()) {
      toast.error("Email is required");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(formData.email.trim())) {
      toast.error("Enter a valid email address");
      return;
    }

    try {
      setLoading(true);
      await axiosInstance.put(
        `/api/users/updateUser/${user.userId}`,
        formData
      );
      toast.success("Profile updated successfully.");
      setIsEditing(false);
      await fetchUserDetails();
    } catch (error) {
      console.error("Error saving data:", error);
      toast.error(error.response?.data?.message || "Failed to save data");
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordChange = (e) => {
    setPasswordData({ ...passwordData, [e.target.name]: e.target.value });
  };

  const handlePasswordUpdate = async (e) => {
    e.preventDefault();
    if (!passwordData.currentPassword.trim()) {
      toast.warn("Please enter your current password");
      return;
    }
    if (!passwordData.newPassword.trim()) {
      toast.warn("Please enter your new password");
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      toast.warn("New password and confirm password do not match");
      return;
    }

    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~])[A-Za-z\d@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~]{12,}$/;

    if (!passwordRegex.test(passwordData.newPassword)) {
      toast.error(
        "Password must be 12+ characters and include uppercase, lowercase, number, and special character"
      );
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/auth/update-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          currentPassword: passwordData.currentPassword,
          newPassword: passwordData.newPassword,
        }),
      });

      const data = await response.json();
      toast.info(data.message);

      if (response.ok) {
        setPasswordData({
          currentPassword: "",
          newPassword: "",
          confirmPassword: "",
        });
        resetPasswordChecks();
        setShowPasswordDialog(false);
      }
    } catch (err) {
      console.error(err);
      toast.error("Failed to update password");
    }
  };

  const toggleGroup = (groupId) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const getInitials = (firstName, lastName) => {
    const f = firstName ? firstName.trim().charAt(0) : "";
    const l = lastName ? lastName.trim().charAt(0) : "";
    return (f + l).toUpperCase() || "U";
  };

  const formatName = (first, last) => {
    const f = first ? first.trim().charAt(0).toUpperCase() + first.trim().slice(1).toLowerCase() : "";
    const l = last ? last.trim().charAt(0).toUpperCase() + last.trim().slice(1).toLowerCase() : "";
    return `${f} ${l}`.trim() || "User";
  };

  const formatJoinDate = (dateString) => {
    if (!dateString) return "March 2022";
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
    } catch (e) {
      return "March 2022";
    }
  };

  const formatLastUpdated = (dateString) => {
    if (!dateString) return "Just now";
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return "Just now";

      const now = new Date();
      const diffMs = now - date;
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      if (diffMins < 1) return "Just now";
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      if (diffDays < 30) return `${diffDays}d ago`;

      return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    } catch (e) {
      return "Just now";
    }
  };

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-[40vh] text-slate-500 text-xs font-medium">
        Loading profile...
      </div>
    );
  }

  const totalLinkedProfiles = formData.groups
    ? formData.groups.reduce((acc, g) => acc + (g.members ? g.members.length : 0), 0)
    : 0;

  return (
    <div className="flex-1 h-full w-full min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 md:p-5 pb-20 bg-[#f8fafc] flex flex-col items-center">
      {loading && !originalData ? (
        <div className="flex flex-col items-center justify-center h-[35vh] text-slate-500 gap-2">
          <div className="animate-spin rounded-full h-7 w-7 border-3 border-slate-200 border-t-blue-600"></div>
          <span className="font-semibold text-[11px]">Loading profile details...</span>
        </div>
      ) : (
        <div className="w-full max-w-6xl flex flex-col gap-3.5 sm:gap-4">
          {/* Top Header Card with User Overview & Actions */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-[0_1px_4px_rgba(15,23,42,0.04)] px-4 py-3 sm:px-5 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#0f172a] text-white flex items-center justify-center text-sm sm:text-base font-bold tracking-wider shadow-sm shrink-0 border border-slate-700">
                {getInitials(formData.firstname, formData.lastname)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center flex-wrap gap-2">
                  <h2 className="text-[15px] sm:text-[16px] font-bold text-gray-900 leading-tight truncate">
                    {formatName(formData.firstname, formData.lastname)}
                  </h2>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#eef4ff] text-[#1a73e8] border border-[#dbeafe]">
                    {formData.role || user.role || "User"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-gray-400 font-medium mt-0.5">
                  <span className="truncate">{formData.email}</span>
                  <span className="hidden sm:inline text-gray-300">•</span>
                  <span className="flex items-center gap-1">
                    <FiCalendar className="w-3 h-3 text-gray-400 shrink-0" />
                    Joined {formatJoinDate(formData.created_at)}
                  </span>
                </div>
              </div>
            </div>

            {/* Profile Actions: Change Password, Edit, and Direct Logout */}
            <div className="flex items-center gap-2 flex-wrap self-end sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPasswordData({
                    currentPassword: "",
                    newPassword: "",
                    confirmPassword: "",
                  });
                  resetPasswordChecks();
                  setShowPasswordDialog(true);
                }}
                className="inline-flex h-[34px] items-center justify-center gap-1.5 px-3 bg-[#1a73e8] hover:bg-[#1560c2] text-white rounded-lg text-[11px] font-bold transition shadow-sm cursor-pointer whitespace-nowrap"
              >
                <FiLock className="w-3.5 h-3.5 shrink-0" />
                Change Password
              </button>

              {isEditing ? (
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="inline-flex h-[34px] items-center justify-center gap-1.5 px-3 border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <FiX className="w-3.5 h-3.5 shrink-0" />
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="inline-flex h-[34px] items-center justify-center gap-1.5 px-3 border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <FiEdit className="w-3.5 h-3.5 shrink-0" />
                  Edit Profile
                </button>
              )}

              {/* Direct Account Logout Button */}
              <button
                type="button"
                onClick={handleCurrentDeviceLogout}
                title="Log out of this account"
                className="inline-flex h-[34px] items-center justify-center gap-1.5 px-3 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
              >
                <FiLogOut className="w-3.5 h-3.5 shrink-0" />
                Log Out
              </button>
            </div>
          </div>

          {/* 2-Column Equal-Height Top Section: Personal Info & Active Devices */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4 items-stretch">
            {/* LEFT CARD: Personal Info (2-Col 2x2 Grid for First Name, Last Name, Email, Role) */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-[0_1px_4px_rgba(15,23,42,0.04)] p-4 flex flex-col justify-between h-full">
              <div className="flex flex-col flex-1">
                <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-[#eef4ff] flex items-center justify-center text-[#1a73e8] shrink-0">
                      <FiUser className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h3 className="text-[12.5px] font-bold text-gray-900 leading-none">Personal Info</h3>
                      <span className="text-[9.5px] text-gray-400 font-medium">Account credentials & details</span>
                    </div>
                  </div>
                  <span className="text-[10px] text-gray-400 font-medium">
                    Updated {formatLastUpdated(formData.updated_at || formData.created_at)}
                  </span>
                </div>

                {/* 2-Column Grid for ALL 4 Fields (First Name, Last Name, Email, Role) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                  <div>
                    <label className="block text-[9.5px] font-bold text-gray-400 uppercase tracking-wider mb-1">First Name</label>
                    <input
                      type="text"
                      name="firstname"
                      value={formData.firstname}
                      onChange={handleChange}
                      disabled={!isEditing}
                      placeholder="First name"
                      className={`w-full h-[36px] px-3 rounded-lg border text-[12px] outline-none transition ${
                        isEditing
                          ? "border-gray-200 bg-white focus:border-[#1a73e8]"
                          : "border-gray-150 bg-[#f8fafc] text-gray-500 cursor-not-allowed"
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-[9.5px] font-bold text-gray-400 uppercase tracking-wider mb-1">Last Name</label>
                    <input
                      type="text"
                      name="lastname"
                      value={formData.lastname}
                      onChange={handleChange}
                      disabled={!isEditing}
                      placeholder="Last name"
                      className={`w-full h-[36px] px-3 rounded-lg border text-[12px] outline-none transition ${
                        isEditing
                          ? "border-gray-200 bg-white focus:border-[#1a73e8]"
                          : "border-gray-150 bg-[#f8fafc] text-gray-500 cursor-not-allowed"
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-[9.5px] font-bold text-gray-400 uppercase tracking-wider mb-1">Email Address</label>
                    <input
                      type="email"
                      name="email"
                      value={formData.email}
                      onChange={handleChange}
                      disabled={!isEditing}
                      placeholder="Email address"
                      className={`w-full h-[36px] px-3 rounded-lg border text-[12px] outline-none transition ${
                        isEditing
                          ? "border-gray-200 bg-white focus:border-[#1a73e8]"
                          : "border-gray-150 bg-[#f8fafc] text-gray-500 cursor-not-allowed"
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-[9.5px] font-bold text-gray-400 uppercase tracking-wider mb-1">Role & Permissions</label>
                    <input
                      type="text"
                      name="role"
                      value={formData.role || user.role || "User"}
                      disabled
                      className="w-full h-[36px] px-3 rounded-lg border border-gray-150 bg-[#f8fafc] text-gray-400 text-[12px] outline-none cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              {isEditing && (
                <div className="pt-3 mt-3 border-t border-gray-100 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    className="h-[34px] px-3 rounded-lg border border-gray-200 text-gray-600 text-[11px] font-bold hover:bg-gray-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={loading || !formData.firstname?.trim() || !formData.lastname?.trim() || !formData.email?.trim()}
                    className="h-[34px] px-4 rounded-lg bg-[#1a73e8] hover:bg-[#1560c2] text-white text-[11px] font-bold transition flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    <FiSave className="w-3.5 h-3.5" />
                    Save Changes
                  </button>
                </div>
              )}
            </div>

            {/* RIGHT CARD: Active Devices & Security (Equal Height, 3 Slots with Logout Option) */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-[0_1px_4px_rgba(15,23,42,0.04)] p-4 flex flex-col justify-between h-full">
              <div className="flex flex-col flex-1">
                {/* Header with All Devices Signout Option */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-[#eef4ff] flex items-center justify-center text-[#1a73e8] shrink-0">
                      <FiShield className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h3 className="text-[12.5px] font-bold text-gray-900 leading-none">Active Devices & Limit</h3>
                      <span className="text-[9.5px] text-gray-400 font-medium">
                        Allowed: 1 Laptop + 1 Tablet + 1 Phone
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
                    <span className="inline-flex items-center rounded-md border border-[#dbeafe] bg-[#eff6ff] px-2 py-0.5 text-[10.5px] font-bold text-[#1a73e8]">
                      {activeSessions.activeCount || 0} / 3 Active
                    </span>

                    {/* Sign Out All Other Devices Button */}
                    <button
                      type="button"
                      onClick={handleRevokeAllOtherSessions}
                      disabled={isRevokingAll || activeSessions.activeCount <= 1}
                      title="Sign out of all other active devices"
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg text-[10.5px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <FiLogOut className="w-3 h-3" />
                      <span>{isRevokingAll ? "Signing out..." : "Sign Out All Devices"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        fetchActiveSessions();
                        fetchSessionLogs();
                      }}
                      disabled={loadingSessions}
                      title="Refresh Device Status"
                      className="p-1 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition cursor-pointer"
                    >
                      <FiRefreshCw className={`w-3.5 h-3.5 ${loadingSessions ? 'animate-spin text-blue-600' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* 3 Compact Device Slots with Logout for Each Device */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 flex-1 items-stretch">
                  {/* SLOT 1: LAPTOP */}
                  {(() => {
                    const s = activeSessions.slots?.desktop;
                    return (
                      <div className={`rounded-xl border p-2.5 flex flex-col justify-between transition-all ${
                        s ? 'bg-blue-50/20 border-blue-200 shadow-xs' : 'bg-gray-50/50 border-dashed border-gray-200'
                      }`}>
                        <div>
                          <div className="flex items-center justify-between gap-1.5 mb-1.5">
                            <div className="flex items-center gap-1.5">
                              <div className={`p-1.5 rounded-md ${s ? 'bg-blue-100 text-blue-600' : 'bg-gray-200 text-gray-400'}`}>
                                <FiMonitor className="w-3.5 h-3.5" />
                              </div>
                              <span className="text-[11px] font-bold text-gray-800">Laptop</span>
                            </div>
                            {s ? (
                              <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
                                s.is_current_device ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                              }`}>
                                {s.is_current_device ? '🟢 Current' : '🟢 Active'}
                              </span>
                            ) : (
                              <span className="text-[8.5px] font-semibold text-gray-400">Available</span>
                            )}
                          </div>

                          {s ? (
                            <div className="text-[9.5px] text-gray-500 space-y-0.5">
                              <p className="font-bold text-gray-800 text-[10.5px] truncate">{s.device_name || 'Desktop'}</p>
                              <p className="truncate text-gray-600">{s.os_name} • {s.browser_name}</p>
                              <p className="flex items-center gap-1 text-gray-400 font-mono text-[9px] truncate">
                                <FiGlobe className="w-2.5 h-2.5 shrink-0" />
                                {s.ip_address}
                              </p>
                              <p className="text-gray-400 text-[8.5px]">
                                {new Date(s.logged_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </p>
                            </div>
                          ) : (
                            <p className="text-[9.5px] text-gray-400 py-3 text-center italic">
                              No laptop logged in
                            </p>
                          )}
                        </div>

                        {s && (
                          <div className="pt-2 mt-2 border-t border-blue-100/60 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRevokeSession(s.session_id, s.device_name || 'Laptop', s.is_current_device)}
                              disabled={revokingSessionId === s.session_id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded text-[9.5px] font-bold transition cursor-pointer disabled:opacity-50"
                            >
                              <FiLogOut className="w-2.5 h-2.5" />
                              <span>{revokingSessionId === s.session_id ? '...' : s.is_current_device ? 'Log Out' : 'Logout'}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* SLOT 2: TABLET */}
                  {(() => {
                    const s = activeSessions.slots?.tablet;
                    return (
                      <div className={`rounded-xl border p-2.5 flex flex-col justify-between transition-all ${
                        s ? 'bg-purple-50/20 border-purple-200 shadow-xs' : 'bg-gray-50/50 border-dashed border-gray-200'
                      }`}>
                        <div>
                          <div className="flex items-center justify-between gap-1.5 mb-1.5">
                            <div className="flex items-center gap-1.5">
                              <div className={`p-1.5 rounded-md ${s ? 'bg-purple-100 text-purple-600' : 'bg-gray-200 text-gray-400'}`}>
                                <FiTablet className="w-3.5 h-3.5" />
                              </div>
                              <span className="text-[11px] font-bold text-gray-800">Tablet</span>
                            </div>
                            {s ? (
                              <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
                                s.is_current_device ? 'bg-emerald-100 text-emerald-700' : 'bg-purple-100 text-purple-700'
                              }`}>
                                {s.is_current_device ? '🟢 Current' : '🟢 Active'}
                              </span>
                            ) : (
                              <span className="text-[8.5px] font-semibold text-gray-400">Available</span>
                            )}
                          </div>

                          {s ? (
                            <div className="text-[9.5px] text-gray-500 space-y-0.5">
                              <p className="font-bold text-gray-800 text-[10.5px] truncate">{s.device_name || 'Tablet'}</p>
                              <p className="truncate text-gray-600">{s.os_name} • {s.browser_name}</p>
                              <p className="flex items-center gap-1 text-gray-400 font-mono text-[9px] truncate">
                                <FiGlobe className="w-2.5 h-2.5 shrink-0" />
                                {s.ip_address}
                              </p>
                              <p className="text-gray-400 text-[8.5px]">
                                {new Date(s.logged_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </p>
                            </div>
                          ) : (
                            <p className="text-[9.5px] text-gray-400 py-3 text-center italic">
                              No tablet logged in
                            </p>
                          )}
                        </div>

                        {s && (
                          <div className="pt-2 mt-2 border-t border-purple-100/60 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRevokeSession(s.session_id, s.device_name || 'Tablet', s.is_current_device)}
                              disabled={revokingSessionId === s.session_id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded text-[9.5px] font-bold transition cursor-pointer disabled:opacity-50"
                            >
                              <FiLogOut className="w-2.5 h-2.5" />
                              <span>{revokingSessionId === s.session_id ? '...' : s.is_current_device ? 'Log Out' : 'Logout'}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* SLOT 3: PHONE */}
                  {(() => {
                    const s = activeSessions.slots?.mobile;
                    return (
                      <div className={`rounded-xl border p-2.5 flex flex-col justify-between transition-all ${
                        s ? 'bg-emerald-50/20 border-emerald-200 shadow-xs' : 'bg-gray-50/50 border-dashed border-gray-200'
                      }`}>
                        <div>
                          <div className="flex items-center justify-between gap-1.5 mb-1.5">
                            <div className="flex items-center gap-1.5">
                              <div className={`p-1.5 rounded-md ${s ? 'bg-emerald-100 text-emerald-600' : 'bg-gray-200 text-gray-400'}`}>
                                <FiSmartphone className="w-3.5 h-3.5" />
                              </div>
                              <span className="text-[11px] font-bold text-gray-800">Phone</span>
                            </div>
                            {s ? (
                              <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
                                s.is_current_device ? 'bg-emerald-100 text-emerald-700' : 'bg-emerald-100 text-emerald-700'
                              }`}>
                                {s.is_current_device ? '🟢 Current' : '🟢 Active'}
                              </span>
                            ) : (
                              <span className="text-[8.5px] font-semibold text-gray-400">Available</span>
                            )}
                          </div>

                          {s ? (
                            <div className="text-[9.5px] text-gray-500 space-y-0.5">
                              <p className="font-bold text-gray-800 text-[10.5px] truncate">{s.device_name || 'Smartphone'}</p>
                              <p className="truncate text-gray-600">{s.os_name} • {s.browser_name}</p>
                              <p className="flex items-center gap-1 text-gray-400 font-mono text-[9px] truncate">
                                <FiGlobe className="w-2.5 h-2.5 shrink-0" />
                                {s.ip_address}
                              </p>
                              <p className="text-gray-400 text-[8.5px]">
                                {new Date(s.logged_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </p>
                            </div>
                          ) : (
                            <p className="text-[9.5px] text-gray-400 py-3 text-center italic">
                              No phone logged in
                            </p>
                          )}
                        </div>

                        {s && (
                          <div className="pt-2 mt-2 border-t border-emerald-100/60 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRevokeSession(s.session_id, s.device_name || 'Phone', s.is_current_device)}
                              disabled={revokingSessionId === s.session_id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded text-[9.5px] font-bold transition cursor-pointer disabled:opacity-50"
                            >
                              <FiLogOut className="w-2.5 h-2.5" />
                              <span>{revokingSessionId === s.session_id ? '...' : s.is_current_device ? 'Log Out' : 'Logout'}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>

          {/* Associated Profiles Card */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-[0_1px_4px_rgba(15,23,42,0.04)] overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#eef4ff] flex items-center justify-center text-[#1a73e8] shrink-0">
                  <FiLink className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h3 className="text-[12.5px] font-bold text-gray-900 leading-none">Associated Profiles</h3>
                  <span className="text-[9.5px] text-gray-400 font-medium">Linked groups & team identities</span>
                </div>
              </div>
              {formData.groups && formData.groups.length > 0 && (
                <span className="inline-flex items-center rounded-md border border-[#dbeafe] bg-[#eff6ff] px-2 py-0.5 text-[10px] font-bold text-[#1a73e8]">
                  {totalLinkedProfiles} Profiles
                </span>
              )}
            </div>

            <div className="divide-y divide-gray-100 max-h-[200px] overflow-y-auto">
              {formData.groups && formData.groups.length > 0 ? (
                formData.groups.map((group) => {
                  const isExpanded = !!expandedGroups[group.id];
                  let IconComponent = FiUsers;
                  let iconBg = 'bg-slate-50 text-slate-650';

                  if (group.name.toLowerCase().includes('developer') || group.name.toLowerCase().includes('dev')) {
                    IconComponent = FiCode;
                    iconBg = 'bg-[#eef2ff] text-[#4f46e5] border border-[#c7d2fe]';
                  } else if (group.name.toLowerCase().includes('qa') || group.name.toLowerCase().includes('test')) {
                    IconComponent = FiTerminal;
                    iconBg = 'bg-[#ecfdf5] text-[#059669] border border-[#a7f3d0]';
                  } else if (group.name.toLowerCase().includes('mus') || group.name.toLowerCase().includes('music')) {
                    IconComponent = FiMusic;
                    iconBg = 'bg-[#f8f0ff] text-[#a855f7] border border-[#ebd5ff]';
                  }

                  return (
                    <div key={group.id} className="transition-all">
                      <div
                        onClick={() => toggleGroup(group.id)}
                        className="p-2 sm:px-3 flex items-center justify-between hover:bg-gray-50/70 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 pr-2">
                          <div className={`w-6 h-6 rounded-md ${iconBg} flex items-center justify-center shrink-0`}>
                            <IconComponent className="w-3 h-3" />
                          </div>
                          <span className="font-bold text-gray-800 text-[11.5px] truncate">{group.name}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-semibold text-gray-400">
                            {group.members?.length || 0} members
                          </span>
                          {isExpanded ? <FiChevronUp className="w-3 h-3 text-gray-400" /> : <FiChevronDown className="w-3 h-3 text-gray-400" />}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="bg-gray-50/50 px-3 py-2 border-t border-gray-100">
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                            {group.members && group.members.map((member) => (
                              <div key={member.id} className="flex items-center gap-2 p-1.5 bg-white rounded-lg border border-gray-150 shadow-xs">
                                <div className="w-5 h-5 rounded bg-slate-850 text-white flex items-center justify-center text-[8.5px] font-bold shrink-0">
                                  {getInitials(member.display_name, '')}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[10.5px] font-bold text-slate-700 truncate leading-tight">{member.display_name}</p>
                                  <p className="text-[8.5px] text-gray-400 leading-none">ID: {member.id}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="p-3 text-center text-gray-400 text-[11px] italic">
                  No associated groups linked.
                </div>
              )}
            </div>
          </div>

          {/* FULL WIDTH: Session Activity & System Logs Card with Direct Logout for Every Active System */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-[0_1px_4px_rgba(15,23,42,0.04)] overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#ecfdf5] flex items-center justify-center text-[#059669] shrink-0 border border-[#a7f3d0]">
                  <FiActivity className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h3 className="text-[12.5px] font-bold text-gray-900 leading-none">System Logs & Session Audit</h3>
                  <span className="text-[9.5px] text-gray-400 font-medium">History of device logins and active remote logout actions</span>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <span className="text-[10px] text-gray-400 font-medium">
                  {sessionLogs.length} Records
                </span>
                <button
                  type="button"
                  onClick={fetchSessionLogs}
                  disabled={loadingLogs}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 text-[10px] font-bold text-gray-600 hover:bg-gray-50 transition cursor-pointer"
                >
                  <FiRefreshCw className={`w-3 h-3 ${loadingLogs ? 'animate-spin text-emerald-600' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {/* Scrollable Log Table (fixed max-height container prevents page stretching) */}
            <div className="overflow-x-auto max-h-[280px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="sticky top-0 bg-slate-50/95 backdrop-blur-xs z-10 border-b border-gray-100 text-gray-400 uppercase text-[8.5px] font-bold tracking-wider">
                  <tr>
                    <th className="py-2 px-3">System / Device</th>
                    <th className="py-2 px-3">OS & Browser</th>
                    <th className="py-2 px-3">IP Address</th>
                    <th className="py-2 px-3">Login Time</th>
                    <th className="py-2 px-3 text-right">Status / Quick Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {sessionLogs && sessionLogs.length > 0 ? (
                    sessionLogs.map((log, index) => {
                      const isActive = !log.logged_out_at;
                      const isCurrentDevice =
                        activeSessions.currentSessionId && log.session_id === activeSessions.currentSessionId;

                      let DeviceIcon = FiMonitor;
                      if (log.device_type === 'tablet') DeviceIcon = FiTablet;
                      if (log.device_type === 'mobile') DeviceIcon = FiSmartphone;

                      return (
                        <tr key={log.session_id ? `${log.session_id}_${index}` : index} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-2">
                              <div className="p-1 rounded bg-slate-100 text-slate-600 shrink-0">
                                <DeviceIcon className="w-3 h-3" />
                              </div>
                              <span className="font-bold text-gray-800 truncate max-w-[130px] text-[11px]">
                                {log.device_name || log.device_type}
                              </span>
                            </div>
                          </td>
                          <td className="py-2 px-3 text-gray-600">
                            <span className="truncate max-w-[160px] block text-[10.5px]">
                              {log.os_name || 'OS'} • {log.browser_name || 'Browser'}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-[9.5px] text-gray-500 whitespace-nowrap">
                            {log.ip_address || 'Unknown'}
                          </td>
                          <td className="py-2 px-3 text-gray-600 whitespace-nowrap text-[10.5px]">
                            {new Date(log.logged_in_at).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            {isActive ? (
                              <div className="inline-flex items-center gap-1.5">
                                {isCurrentDevice ? (
                                  <>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                      🟢 This Device
                                    </span>
                                    <button
                                      type="button"
                                      onClick={handleCurrentDeviceLogout}
                                      title="Log out of this account"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-[9.5px] font-bold transition cursor-pointer"
                                    >
                                      <FiLogOut className="w-2.5 h-2.5" />
                                      <span>Log Out</span>
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                      🟢 Active
                                    </span>
                                    {/* Inline Logout Button directly in System Logs */}
                                    <button
                                      type="button"
                                      onClick={() => handleRevokeSession(log.session_id, log.device_name || log.device_type, false)}
                                      disabled={revokingSessionId === log.session_id}
                                      title="Log out this system"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-[9.5px] font-bold transition cursor-pointer disabled:opacity-50"
                                    >
                                      <FiLogOut className="w-2.5 h-2.5" />
                                      <span>{revokingSessionId === log.session_id ? "..." : "Logout"}</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            ) : log.logout_reason === 'device_limit_replaced' ? (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-medium bg-amber-50 text-amber-700 border border-amber-200"
                                title={`Replaced at: ${new Date(log.logged_out_at).toLocaleString()}`}
                              >
                                🔄 Replaced
                              </span>
                            ) : log.logout_reason === 'remote_revoked' || log.logout_reason === 'remote_revoked_all' ? (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-medium bg-red-50 text-red-700 border border-red-200"
                                title={`Revoked at: ${new Date(log.logged_out_at).toLocaleString()}`}
                              >
                                ⛔ Remotely Logged Out
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-medium bg-gray-100 text-gray-600"
                                title={`Logged out: ${new Date(log.logged_out_at).toLocaleString()}`}
                              >
                                🔴 Logged Out
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="5" className="py-6 text-center text-gray-400 text-xs italic">
                        {loadingLogs ? "Loading system session logs..." : "No session activity recorded yet."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Password Reset Modal Dialog */}
      {showPasswordDialog && (
        <>
          <div
            className="fixed inset-0 z-[999] bg-slate-900/35 backdrop-blur-[1px]"
            onClick={() => {
              setShowPasswordDialog(false);
              setPasswordData({
                currentPassword: "",
                newPassword: "",
                confirmPassword: "",
              });
              resetPasswordChecks();
            }}
          />

          <div className="fixed left-1/2 top-1/2 z-[1000] w-[400px] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-4 sm:p-5 shadow-[0_20px_50px_rgba(15,23,42,0.2)] max-h-[92vh] overflow-y-auto">
            <h3 className="text-[14px] font-bold text-gray-900 mb-3 flex items-center gap-2">
              <FiLock className="w-4 h-4 text-[#1a73e8]" />
              Update Password
            </h3>
            <form onSubmit={handlePasswordUpdate} className="space-y-3">
              <div>
                <label className="block text-[9.5px] font-bold text-gray-450 uppercase tracking-wider mb-1">Current Password</label>
                <div className="relative">
                  <input
                    type={showCurrentPassword ? "text" : "password"}
                    name="currentPassword"
                    placeholder="Current password"
                    value={passwordData.currentPassword}
                    onChange={handlePasswordChange}
                    required
                    className="w-full h-[36px] pl-3 pr-9 rounded-lg border border-gray-200 focus:border-[#1a73e8] text-[12px] outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition"
                  >
                    {showCurrentPassword ? <FiEyeOff size={14} /> : <FiEye size={14} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[9.5px] font-bold text-gray-450 uppercase tracking-wider mb-1">New Password</label>
                <div className="relative">
                  <input
                    type={showNewPassword ? "text" : "password"}
                    name="newPassword"
                    placeholder="New password"
                    value={passwordData.newPassword}
                    onChange={(e) => {
                      handlePasswordChange(e);
                      checkPasswordStrength(e.target.value);
                    }}
                    required
                    className="w-full h-[36px] pl-3 pr-9 rounded-lg border border-gray-200 focus:border-[#1a73e8] text-[12px] outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition"
                  >
                    {showNewPassword ? <FiEyeOff size={14} /> : <FiEye size={14} />}
                  </button>
                </div>
              </div>

              {/* Password strength details */}
              <div className="mt-1 flex items-center justify-between text-[10.5px]">
                <span className="text-gray-450 font-medium">Strength:</span>
                <span className={`font-bold ${passedChecks <= 2 ? "text-[#ef4444]" : passedChecks <= 4 ? "text-[#f59e0b]" : passedChecks <= 6 ? "text-[#3b82f6]" : "text-[#16a34a]"}`}>
                  {strengthLabel}
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                <div className={`h-full rounded-full transition-all duration-300 ${strengthWidthClass} ${strengthColorClass}`} />
              </div>

              <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1">
                {passwordRules.map((rule) => (
                  <div
                    key={rule.key}
                    className={`flex items-center gap-1 text-[9px] font-medium ${rule.ok ? "text-[#16a34a]" : "text-gray-400"}`}
                  >
                    {rule.ok ? <FiCheckCircle className="text-[10px] shrink-0" /> : <FiMinusCircle className="text-[10px] shrink-0 opacity-60" />}
                    <span className="truncate">{rule.label}</span>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-[9.5px] font-bold text-gray-450 uppercase tracking-wider mb-1">Confirm New Password</label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    name="confirmPassword"
                    placeholder="Confirm new password"
                    value={passwordData.confirmPassword}
                    onChange={handlePasswordChange}
                    required
                    className="w-full h-[36px] pl-3 pr-9 rounded-lg border border-gray-200 focus:border-[#1a73e8] text-[12px] outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition"
                  >
                    {showConfirmPassword ? <FiEyeOff size={14} /> : <FiEye size={14} />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100 mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowPasswordDialog(false);
                    setPasswordData({
                      currentPassword: "",
                      newPassword: "",
                      confirmPassword: "",
                    });
                    resetPasswordChecks();
                  }}
                  className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50 text-[11px] font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!allPasswordChecksPassed || !passwordData.currentPassword.trim() || passwordData.newPassword !== passwordData.confirmPassword}
                  className={`px-4 py-1.5 text-white rounded-lg text-[11px] font-bold transition flex items-center gap-1 ${
                    allPasswordChecksPassed && passwordData.currentPassword.trim() && passwordData.newPassword === passwordData.confirmPassword
                      ? "bg-[#1a73e8] hover:bg-[#1560c2] cursor-pointer"
                      : "bg-[#9fbde7] opacity-60 cursor-not-allowed"
                  }`}
                >
                  <FiSave className="w-3 h-3" />
                  Save
                </button>
              </div>
            </form>
          </div>
        </>
      )}
    </div>
  );
};

export default Profile;

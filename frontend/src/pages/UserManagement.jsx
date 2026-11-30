// src/components/UserManagement.jsx
import React, { useEffect, useState } from "react";
import {
  FiChevronDown,
  FiSearch,
  FiPlus,
  FiUser,
  FiMail,
  FiShield,
  FiLock,
  FiCheckCircle,
  FiMinusCircle,
  FiMoreVertical,
  FiEdit,
  FiTrash2,
  FiRefreshCw,
  FiX,
  FiEye,
  FiEyeOff,
  FiInfo,
  FiUserPlus,
} from "react-icons/fi";
import { ArrowUpDown } from "lucide-react";
import RoleModal from "../components/modals/RoleModal";
import { jwtDecode } from "jwt-decode";
import ManageRoleModal from "../components/modals/ManageRoleModal";
// const API_URL = process.env.REACT_APP_API_URL;

// axios.defaults.baseURL = `${API_URL}`;
// axios.defaults.headers.common["Authorization"] = `Bearer ${localStorage.getItem(
//   "token"
// )}`; f

export default function UserManagement({ axiosInstance, toast, DEFAULT_EMAIL, SUPER_ADMIN }) {
  const [users, setUsers] = useState([]);
  const [filteredUsers, setFilteredUsers] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const [form, setForm] = useState({
    firstname: "",
    lastname: "",
    email: "",
    password: "",
    role: "User",
  });

  const [showRoleModal, setShowRoleModal] = useState(false);
  const [roleName, setRoleName] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [roles, setRoles] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [permissionState, setPermissionState] = useState({});

  const [userRole, setUserRole] = useState("");
  const [userPermissions, setUserPermissions] = useState({});

  const [showManageRoleModal, setShowManageRoleModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteUserId, setDeleteUserId] = useState(null);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const [sortConfig, setSortConfig] = useState({ key: "id", direction: "asc" });

  // Redesign States
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);
  const [selectedProfileUser, setSelectedProfileUser] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [detailedUser, setDetailedUser] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [detailsModalUser, setDetailsModalUser] = useState(null);

  // 2FA Reset States
  const [showReset2faModal, setShowReset2faModal] = useState(false);
  const [target2faUser, setTarget2faUser] = useState(null);
  const [resetting2fa, setResetting2fa] = useState(false);

  useEffect(() => {
    const handleOutsideClick = () => {
      setOpenActionMenuId(null);
    };
    window.addEventListener("click", handleOutsideClick);
    return () => window.removeEventListener("click", handleOutsideClick);
  }, []);

  const handleReset2FA = (user) => {
    setTarget2faUser(user);
    setShowReset2faModal(true);
  };

  const confirmReset2FA = async () => {
    if (!target2faUser) return;
    setResetting2fa(true);
    try {
      const res = await axiosInstance.post(`/api/users/reset-2fa/${target2faUser.id}`);
      if (toast) {
        toast.success(res.data?.message || "2FA reset successfully!");
      }
      setShowReset2faModal(false);
      setTarget2faUser(null);
      if (showEditModal) setShowEditModal(false);
      fetchUsers();
    } catch (err) {
      console.error("Error resetting 2FA:", err);
      if (toast) {
        toast.error(err.response?.data?.message || "Failed to reset 2FA");
      }
    } finally {
      setResetting2fa(false);
    }
  };

  const getAvatarTheme = (user = {}) => {
    const name = `${user.firstname || ""} ${user.lastname || ""}`.trim() || "Unknown user";
    const char = name.charAt(0).toUpperCase();
    const themes = [
      { bg: "bg-[#f3e8ff]", text: "text-[#a855f7]" }, // purple
      { bg: "bg-[#dbeafe]", text: "text-[#3b82f6]" }, // blue
      { bg: "bg-[#dcfce7]", text: "text-[#22c55e]" }, // green
      { bg: "bg-[#fee2e2]", text: "text-[#ef4444]" }, // red
      { bg: "bg-[#e0e7ff]", text: "text-[#6366f1]" }, // indigo
      { bg: "bg-[#ccfbf1]", text: "text-[#14b8a6]" }, // teal
      { bg: "bg-[#fff7ed]", text: "text-[#ea580c]" }, // orange
      { bg: "bg-[#f1f5f9]", text: "text-[#475569]" }, // gray
    ];
    const index = (name.length + char.charCodeAt(0)) % themes.length;
    return themes[index];
  };

  const openProfileDrawer = async (user) => {
    setSelectedProfileUser(user);
    setShowProfileDrawer(true);
    setProfileLoading(true);
    try {
      const res = await axiosInstance.get(`/api/users/getUserDetails/${user.id}`);
      setDetailedUser(res.data);
    } catch (err) {
      console.error("Error fetching detailed user info:", err);
      setDetailedUser(user);
    } finally {
      setProfileLoading(false);
    }
  };


  const permissionChildrenMap = {
    canViewUserMangPage: [
      "canEditUser",
      "canDeleteUser",
      "canManageRole",
      "canAddRole",
      "canAddUser",
    ],
  };

  const handlePermissionToggle = (code, value) => {
    setPermissionState((prev) => {
      const updated = { ...prev, [code]: value };

      if (code === "canViewUserMangPage") {
        const children = permissionChildrenMap[code] || [];
        children.forEach((child) => {
          updated[child] = value; // parent ON -> sab ON, parent OFF -> sab OFF
        });
      }

      return updated;
    });
  };

  const fetchRoles = async () => {
    try {
      const res = await axiosInstance.get("/api/roles/getRoles");
      setRoles(res.data || []);
    } catch (err) {
      console.error("Error fetching roles:", err);
    }
  };

  const fetchPermissions = async () => {
    try {
      const res = await axiosInstance.get("/api/permissions/getAllPermission");
      const data = res.data || [];
      setPermissions(data);

      const initial = {};
      data.forEach((p) => {
        initial[p.code] = false; // default sab false
      });
      setPermissionState(initial);
    } catch (err) {
      console.error("Error fetching permissions:", err);
    }
  };

  // const [editForm, setEditForm] = useState({ id: "", firstname: "", lastname: "", email: "", role: "User" });
  const [editForm, setEditForm] = useState({
    id: "",
    firstname: "",
    lastname: "",
    email: "",
    role: "",
    password: "",
  });

  // Used by legacy Role/ManageRole modals.
  const modalStyles = {
    btnPrimary: {
      padding: "8px 14px",
      backgroundColor: "#1976d2",
      color: "#fff",
      border: "none",
      cursor: "pointer",
      borderRadius: "4px",
    },
    btnDanger: {
      padding: "8px 14px",
      backgroundColor: "#d32f2f",
      color: "#fff",
      border: "none",
      cursor: "pointer",
      borderRadius: "4px",
      marginLeft: "8px",
    },
    modal: {
      position: "fixed",
      top: "50%",
      left: "50%",
      transform: "translate(-50%, -50%)",
      backgroundColor: "#fff",
      padding: "20px",
      borderRadius: "14px",
      boxShadow: "0 10px 25px -5px rgba(0,0,0,0.2)",
      zIndex: 1000,
      width: "92vw",
      maxWidth: "440px",
      maxHeight: "88vh",
      overflowY: "auto",
      boxSizing: "border-box",
    },
    overlay: {
      position: "fixed",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: "rgba(15, 23, 42, 0.4)",
      backdropFilter: "blur(4px)",
      zIndex: 999,
    },
  };

  useEffect(() => {
    fetchUsers();

    fetchRoles();
    fetchPermissions();
  }, []);

  useEffect(() => {
    const decodeAndSet = () => {
      const token = localStorage.getItem("token");
      if (token) {
        try {
          const decoded = jwtDecode(token);

          setUserRole(decoded.role);
          setUserPermissions(decoded.permissions || {});
        } catch (err) {
          console.error("Token decode failed", err);
        }
      }
    };

    decodeAndSet();
    fetchRoles();
    fetchPermissions();

    window.addEventListener("tokenUpdated", decodeAndSet);
    return () => {
      window.removeEventListener("tokenUpdated", decodeAndSet);
    };
  }, []);

  const hasPermission = (perm) => {
    if (
      userRole?.toLowerCase() === "super admin"
    ) return true;

    return userPermissions[perm] === true;
  };

  const canViewUserMangPage = hasPermission("canViewUserMangPage");
  const canAddUser = hasPermission("canAddUser");
  const canEditUser = hasPermission("canEditUser");
  const canDeleteUser = hasPermission("canDeleteUser");

  useEffect(() => {
    // Filter users based on search term
    if (searchTerm.trim() === "") {
      setFilteredUsers(users);
    } else {
      const filtered = users.filter(
        (user) =>
          user.firstname?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          user.lastname?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          user.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          user.role?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          `${user.firstname || ""} ${user.lastname || ""}`
            .toLowerCase()
            .includes(searchTerm.toLowerCase())
      );
      setFilteredUsers(filtered);
    }
    setCurrentPage(1); // Reset to first page when search changes
  }, [searchTerm, users]);

  useEffect(() => {
    const closeMenu = (event) => {
      if (event.target.closest("[data-action-menu]")) return;
      setOpenActionMenuId(null);
    };
    document.addEventListener("mousedown", closeMenu);
    return () => document.removeEventListener("mousedown", closeMenu);
  }, []);

  const fetchUsers = async () => {
    try {
      const res = await axiosInstance.get("/api/users");
      setUsers(res.data);
      setFilteredUsers(res.data);
    } catch (err) {
      if (err.response?.status === 403) {
        toast.warn("Access denied: You are not an Admin.");
      } else {
        console.error("Error fetching users:", err);
      }
    }
  };

  const [passwordChecks, setPasswordChecks] = useState({
    length: false,
    case: false,
    number: false,
    special: false,
    sequence: false,
    repeat: false,
    emailPart: false
  });

  const resetPasswordChecks = () => {
    setPasswordChecks({
      length: false,
      case: false,
      number: false,
      special: false,
      sequence: false,
      repeat: false,
      emailPart: false
    });
  };

  const checkPasswordStrength = (password) => {

    // agar password blank hai → sab false
    if (!password) {
      setPasswordChecks({
        length: false,
        case: false,
        number: false,
        special: false,
        sequence: false,
        repeat: false,
        emailPart: false
      });
      return;
    }

    const hasLength = password.length >= 12;

    const hasLower = /[a-z]/.test(password);
    const hasUpper = /[A-Z]/.test(password);
    const hasCase = hasLower && hasUpper;

    const hasNumber = /\d/.test(password);

    const hasSpecial = /[@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~]/.test(password);

    // sequence detect
    const sequences = [
      "abcdefghijklmnopqrstuvwxyz",
      "0123456789"
    ];

    let hasSequence = false;

    sequences.forEach(seq => {
      for (let i = 0; i < seq.length - 2; i++) {
        const part = seq.substring(i, i + 3);
        if (password.toLowerCase().includes(part)) {
          hasSequence = true;
        }
      }
    });

    // repeated characters
    const repeated = /(.)\1{2,}/.test(password);

    const emailSequence = containsEmailSequence(password, form.email || editForm.email);

    setPasswordChecks({
      length: hasLength,
      case: hasCase,
      number: hasNumber,
      special: hasSpecial,
      sequence: !hasSequence,
      repeat: !repeated,
      emailPart: !emailSequence
    });
  };

  const containsEmailSequence = (password, email) => {
    if (!email || !password) return false;

    const emailName = email.split("@")[0].toLowerCase();
    const pass = password.toLowerCase();

    // agar email name 3 se chota hai to direct match check
    if (emailName.length < 3) {
      return pass.includes(emailName);
    }

    // email name ke 3 letter ke sequence check karenge
    for (let i = 0; i <= emailName.length - 3; i++) {
      const part = emailName.substring(i, i + 3);

      if (pass.includes(part)) {
        return true;
      }
    }

    return false;
  };

  const handleAddUser = async () => {

    if (!form.firstname.trim()) {
      toast.error("First name is required");
      return;
    }

    if (!form.lastname.trim()) {
      toast.error("Last name is required");
      return;
    }

    if (!form.email.trim()) {
      toast.error("Email is required");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(form.email)) {
      toast.error("Enter a valid email address");
      return;
    }

    if (!form.password.trim()) {
      toast.error("Password is required");
      return;
    }

    /* ðŸ”¥ PASSWORD POLICY */
    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~])[A-Za-z\d@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~]{12,}$/;

    if (!passwordRegex.test(form.password)) {
      toast.error(
        "Password must be 12+ characters and include uppercase, lowercase, number, and special character"
      );
      return;
    }

    if (containsEmailSequence(form.password, form.email)) {
      toast.error("Password cannot contain parts of your email name.");
      return;
    }

    if (!form.role.trim()) {
      toast.error("Role is required");
      return;
    }

    try {
      await axiosInstance.post("/api/users", form);

      toast.success("User added successfully!");

      fetchUsers();
      setShowAddModal(false);

      setForm({
        firstname: "",
        lastname: "",
        email: "",
        password: "",
        role: "",
      });

    } catch (err) {
      if (err.response?.data?.message) {
        toast.error(err.response.data.message);
      } else {
        toast.error("An unexpected error occurred.");
      }
    }
  };

  // const handleUpdateUser = async () => {
  //   try {
  //     // Create a copy of editForm and remove empty password
  //     const updateData = { ...editForm };
  //     if (!updateData.password) {
  //       delete updateData.password;
  //     }

  //     await axiosInstance.put(`/api/users/${editForm.id}`, updateData);
  //     fetchUsers();
  //     setShowEditModal(false);
  //     toast.success("User updated successfully");
  //   } catch (err) {
  //     toast.error(
  //       err.response?.data?.message || "An unexpected error occurred."
  //     );
  //   }
  // };

  // const handleDeleteUser = async (id) => {
  //   try {
  //     await axiosInstance.delete(`/api/users/${id}`);
  //     fetchUsers();
  //   } catch (err) {
  //     toast.error(
  //       err.response?.data?.message || "An unexpected error occurred."
  //     );
  //   }
  // };

  const handleUpdateUser = async () => {
    const targetUser = users.find((u) => u.id === editForm.id);
    if ((targetUser?.role || "").trim().toLowerCase() === "super admin") {
      toast.error("Super Admin user cannot be edited");
      return;
    }

    if (!editForm.firstname.trim()) {
      toast.error("First name is required");
      return;
    }

    if (!editForm.lastname.trim()) {
      toast.error("Last name is required");
      return;
    }

    if (!editForm.email.trim()) {
      toast.error("Email is required");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(editForm.email)) {
      toast.error("Enter a valid email address");
      return;
    }

    // password validation only if user entered new password
    if (editForm.password) {

      const passwordRegex =
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~])[A-Za-z\d@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~]{12,}$/;

      if (!passwordRegex.test(editForm.password)) {
        toast.error(
          "Password must be 12+ characters and include uppercase, lowercase, number, and special character"
        );
        return;
      }
      if (containsEmailSequence(editForm.password, editForm.email)) {
        toast.error("Password cannot contain parts of your email name.");
        return;
      }

    }

    try {

      const updateData = { ...editForm };

      if (!updateData.password) {
        delete updateData.password;
      }

      await axiosInstance.put(`/api/users/${editForm.id}`, updateData);

      fetchUsers();
      setShowEditModal(false);
      toast.success("User updated successfully");

    } catch (err) {
      toast.error(
        err.response?.data?.message || "An unexpected error occurred."
      );
    }
  };

  const handleDeleteUser = async (id) => {
    const targetUser = users.find((u) => u.id === id);
    if ((targetUser?.role || "").trim().toLowerCase() === "super admin") {
      toast.error("Super Admin user cannot be deleted");
      return;
    }

    try {
      await axiosInstance.delete(`/api/users/${id}`);
      toast.success("User deleted successfully");
      fetchUsers();
    } catch (err) {
      toast.error(
        err.response?.data?.message || "An unexpected error occurred."
      );
    }
  };



  //   const handleSaveRole = async () => {
  //     if (!roleName.trim()) {
  //       toast.warn("Please enter role name");
  //       return;
  //     }
  //     if (selectedUserIds.length === 0) {
  //       toast.warn("Please select at least one user");
  //       return;
  //     }

  //     try {
  //       await axiosInstance.post("/api/roles/role/assign", {
  //         roleName: roleName.trim(),
  //         userIds: selectedUserIds,
  //       });

  //       toast.success("Role saved successfully");
  //       setShowRoleModal(false);
  //       setRoleName("");
  //       setSelectedUserIds([]);
  //     } catch (err) {
  //       toast.error(err.response?.data?.message || "Error while saving role");
  //     }
  //   };

  const handleSaveRole = async () => {
    const trimmed = roleName.trim();
    if (!roleName.trim()) {
      toast.warn("Please enter role name");
      return;
    }

    // 🔒 Frontend restriction: Sirf Super Admin hi Super Admin role set kar sakta hai
    if (trimmed.toLowerCase() === "super admin" && userRole?.toLowerCase() !== "super admin") {
      toast.error("You can't set Super Admin role");
      return;
    }

    const isDuplicate = roles.some(
      (r) => (r.name || "").trim().toLowerCase() === trimmed.toLowerCase()
    );

    if (isDuplicate) {
      toast.error(`Role "${trimmed}" already exists. Please enter a different name.`);
      return;
    }

    if (selectedUserIds.length === 0) {
      toast.warn("Please select at least one user");
      return;
    }

    const permissionsPayload = Object.entries(permissionState).map(
      ([code, allow]) => ({ code, allow })
    );

    try {
      await axiosInstance.post("/api/roles/assignRoleWithPermission", {
        roleName: roleName.trim(),
        userIds: selectedUserIds,
        permissions: permissionsPayload,
      });

      fetchUsers();
      fetchRoles();
      fetchPermissions();

      toast.success("Role saved successfully");
      setShowRoleModal(false);
      setRoleName("");
      setSelectedUserIds([]);
    } catch (err) {
      toast.error(err.response?.data?.message || "Error while saving role");
    }
  };

  const toggleUserSelection = (userId) => {
    setSelectedUserIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  };

  const removeUserFromSelected = (userId) => {
    setSelectedUserIds((prev) => prev.filter((id) => id !== userId));
  };

  const handleSort = (key) => {
    setSortConfig((prev) => {
      if (prev.key === key) {
        return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
      }
      return { key, direction: "asc" };
    });
  };

  const getUserSortValue = (user, key) => {
    if (key === "id") return Number(user.id) || 0;
    if (key === "name") {
      return `${user.firstname || ""} ${user.lastname || ""}`.trim().toLowerCase();
    }
    if (key === "email") return (user.email || "").toLowerCase();
    if (key === "role") return (user.role || "").toLowerCase();
    return "";
  };

  const sortedUsers = [...filteredUsers].sort((a, b) => {
    const aValue = getUserSortValue(a, sortConfig.key);
    const bValue = getUserSortValue(b, sortConfig.key);

    if (aValue < bValue) return sortConfig.direction === "asc" ? -1 : 1;
    if (aValue > bValue) return sortConfig.direction === "asc" ? 1 : -1;
    return 0;
  });

  const totalPages = Math.max(1, Math.ceil(sortedUsers.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * rowsPerPage;
  const currentRows = sortedUsers.slice(startIndex, startIndex + rowsPerPage);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const getDisplayName = (user = {}) =>
    `${user.firstname || ""} ${user.lastname || ""}`.trim() || "Unknown user";

  const getUserInitial = (user = {}) => {
    const firstName = (user.firstname || "").trim();
    const lastName = (user.lastname || "").trim();
    const email = (user.email || "").trim();

    const first = firstName.charAt(0);
    const last = lastName.charAt(0);

    if (first && last) return `${first}${last}`.toUpperCase();
    if (first) return `${first}${(firstName.charAt(1) || "").toUpperCase()}`.trim().toUpperCase();
    if (last) return `${last}${(lastName.charAt(1) || "").toUpperCase()}`.trim().toUpperCase();
    return (email.slice(0, 2) || "U").toUpperCase();
  };

  const getRoleChipClass = (role = "") => {
    const normalized = role.toLowerCase();
    if (normalized === "super admin") return "bg-[#f8f0ff] text-[#a142f4]";
    if (normalized === "admin") return "bg-[#e8f0ff] text-[#1a73e8]";
    if (normalized === "qa") return "bg-[#edf7ff] text-[#0b6dcc]";
    if (normalized === "developer") return "bg-[#fff4e5] text-[#df6d00]";
    if (normalized === "viewer" || normalized === "view") return "bg-[#e9f9ef] text-[#179c3a]";
    return "bg-[#f1f5f9] text-[#64748b]";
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
    { key: "length", label: "At least 12 characters", ok: passwordChecks.length },
    { key: "case", label: "At least one uppercase letter", ok: passwordChecks.case },
    { key: "number", label: "At least one number", ok: passwordChecks.number },
    { key: "special", label: "At least one special character", ok: passwordChecks.special },
    { key: "emailPart", label: "No email text or word as-is", ok: passwordChecks.emailPart },
  ];

  const openAddModal = () => {
    if (!canAddUser) return;
    setForm({
      firstname: "",
      lastname: "",
      email: "",
      password: "",
      role: "",
    });
    resetPasswordChecks();
    setShowAddModal(true);
  };

  const renderHeaderCell = (label, key, align = "left") => {
    const isActive = sortConfig.key === key;
    return (
      <button
        type="button"
        onClick={() => handleSort(key)}
        className={`flex w-full items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.04em] ${align === "center" ? "justify-center" : "justify-start"
          } ${isActive ? "text-[#1a73e8]" : "text-[#9a9a9a]"}`}
      >
        <span>{label}</span>
        <ArrowUpDown size={11} className={isActive ? "text-[#1a73e8]" : "text-[#b8c2d3]"} />
      </button>
    );
  };

  if (!canViewUserMangPage && userRole?.trim()) {
    return (
      <div className="rounded-xl border border-[#e4e8f2] bg-white p-6 text-sm text-[#475569]">
        You do not have permission to view this page.
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-[#f8fafc] flex flex-col min-h-0 relative">
      {/* Header Area */}
      <div className="mb-3.5 sm:mb-6 flex items-center justify-between gap-2.5 shrink-0">
        <div>
          <h1 className="text-sm sm:text-base md:text-[18px] font-bold tracking-tight text-gray-900 leading-tight">
            User Management
          </h1>
          <p className="mt-0.5 text-[10.5px] sm:text-[12px] text-gray-400 font-medium">
            Manage and organize system users
          </p>
        </div>

        <button
          disabled={!canAddUser}
          onClick={openAddModal}
          className={`inline-flex h-[32px] sm:h-[38px] items-center gap-1 sm:gap-1.5 rounded-lg sm:rounded-xl px-2.5 sm:px-5 text-[11px] sm:text-[12px] font-bold text-white shadow-sm transition duration-200 shrink-0 ${canAddUser
              ? "bg-[#1a73e8] hover:bg-[#1560c2] cursor-pointer"
              : "cursor-not-allowed bg-[#9fbde7] opacity-60"
            }`}
        >
          <FiUserPlus className="text-[13px] sm:text-[14px]" />
          <span>Add User</span>
        </button>
      </div>

      {/* Filter and Search Card */}
      <div className="mb-3 sm:mb-4 rounded-xl sm:rounded-2xl border border-[#e2e8f0] bg-white p-2.5 sm:p-4 shadow-[0_2px_8px_rgba(15,23,42,0.02)] shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
          {/* Search bar */}
          <div className="relative flex-1 w-full max-w-full sm:max-w-[620px]">
            <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px] sm:text-[16px] text-slate-400" />
            <input
              type="search"
              name="user-search-query-field"
              id="user-search-query-field"
              autoComplete="off"
              placeholder="Search users by name, email or role..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-[36px] sm:h-[40px] w-full rounded-lg sm:rounded-xl border border-[#e2e8f0] bg-white pl-9 sm:pl-11 pr-4 text-[12px] sm:text-[13px] text-gray-900 placeholder-slate-400 outline-none transition focus:border-[#1a73e8]"
            />
          </div>

          {/* Right side: User Count Badge */}
          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <span className="inline-flex h-[30px] sm:h-[40px] items-center gap-1.5 sm:gap-2 rounded-full bg-[#eff4ff] px-3 sm:px-4 text-[11px] sm:text-[12px] font-semibold text-[#1a73e8] shrink-0">
              <span className="h-1.5 sm:h-2 w-1.5 sm:w-2 rounded-full bg-[#1a73e8]" />
              {filteredUsers.length} Users Found
            </span>
          </div>
        </div>
      </div>

      {/* Users Table Card */}
      <div className="flex flex-col overflow-hidden rounded-xl sm:rounded-2xl border border-gray-100 bg-white shadow-[0_4px_20px_rgba(15,23,42,0.03)] flex-1">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <table className="w-full border-separate border-spacing-0 table-fixed sm:table-auto">
            <thead>
              <tr>
                <th className="hidden md:table-cell sticky top-0 z-20 border-b border-gray-100 bg-white px-6 py-4 text-left w-[8%] min-w-[70px]">
                  {renderHeaderCell("ID", "id")}
                </th>
                <th className="sticky top-0 z-20 border-b border-gray-100 bg-white px-3 sm:px-6 py-3 sm:py-4 text-left min-w-0 md:w-[32%]">
                  <div className="hidden md:block">
                    {renderHeaderCell("Name", "name")}
                  </div>
                  <div className="block md:hidden">
                    {renderHeaderCell("USER / EMAIL", "name")}
                  </div>
                </th>
                <th className="hidden md:table-cell sticky top-0 z-20 border-b border-gray-100 bg-white px-6 py-4 text-left w-[30%] min-w-[180px]">
                  {renderHeaderCell("Email", "email")}
                </th>
                <th className="hidden md:table-cell sticky top-0 z-20 border-b border-gray-100 bg-white px-6 py-4 text-left w-[18%] min-w-[120px]">
                  {renderHeaderCell("Role", "role")}
                </th>
                <th className="hidden md:table-cell sticky top-0 z-20 border-b border-gray-100 bg-white px-6 py-4 text-left w-[15%] min-w-[110px]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a]">
                    2FA Status
                  </span>
                </th>
                <th className="sticky top-0 z-20 border-b border-gray-100 bg-white px-3 sm:px-6 py-3 sm:py-4 text-right w-[85px] sm:w-[12%] shrink-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a]">
                    Actions
                  </span>
                </th>
              </tr>
            </thead>

            <tbody>
              {currentRows.map((u, index) => {
                const isRowSuperAdmin = (u.role || "").trim().toLowerCase() === "super admin";
                const canEditThisUser = canEditUser && !isRowSuperAdmin;
                const canDeleteThisUser = canDeleteUser && !isRowSuperAdmin;
                const avatarTheme = getAvatarTheme(u);
                const isNearBottom = currentRows.length > 2 && index >= currentRows.length - 2;

                return (
                  <tr
                    key={u.id}
                    className={`align-middle hover:bg-gray-50/40 transition duration-150 ${openActionMenuId === u.id ? "relative z-30" : ""
                      }`}
                  >
                    <td className="hidden md:table-cell border-b border-gray-100 px-6 py-4 w-[8%] min-w-[70px]">
                      <span className="inline-flex min-w-[24px] items-center justify-center rounded-full bg-[#e8f0ff] px-2 py-0.5 text-[11px] font-bold text-[#1a73e8]">
                        {u.id || "-"}
                      </span>
                    </td>

                    <td className="border-b border-gray-100 px-3 sm:px-6 py-2.5 sm:py-4 min-w-0 max-w-0">
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                        <div
                          className={`flex h-[32px] w-[32px] sm:h-[36px] sm:w-[36px] shrink-0 items-center justify-center rounded-full text-[12px] sm:text-[13px] font-bold uppercase shadow-sm cursor-pointer ${avatarTheme.bg} ${avatarTheme.text}`}
                          onClick={() => setDetailsModalUser(u)}
                        >
                          {getUserInitial(u)}
                        </div>
                        <div className="min-w-0 flex-1 overflow-hidden">
                          <p
                            className="truncate text-[12.5px] sm:text-[13px] font-semibold text-gray-900 leading-snug cursor-pointer hover:text-[#1a73e8] transition block"
                            title={getDisplayName(u)}
                            onClick={() => setDetailsModalUser(u)}
                          >
                            {getDisplayName(u)}
                          </p>
                          {/* Mobile subline: Email and Role badge */}
                          <div className="flex md:hidden items-center gap-1.5 mt-0.5 min-w-0">
                            <span className="truncate text-[10.5px] text-gray-400 font-medium max-w-[140px]" title={u.email}>
                              {u.email || "-"}
                            </span>
                            <span className="text-gray-300">•</span>
                            <span className="truncate text-[9.5px] font-semibold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded shrink-0">
                              {u.role || "User"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="hidden md:table-cell border-b border-gray-100 px-6 py-4 w-[30%] min-w-[180px] text-[12px] text-gray-500 font-medium truncate leading-relaxed">
                      {u.email || "-"}
                    </td>

                    <td className="hidden md:table-cell border-b border-gray-100 px-6 py-4 w-[18%] min-w-[120px]">
                      {(() => {
                        const normalized = (u.role || "").toLowerCase();
                        let badgeStyle = "bg-[#f1f5f9] text-[#64748b]";
                        if (normalized === "super admin") {
                          badgeStyle = "bg-[#f3e8ff] text-[#a855f7]";
                        } else if (normalized === "qa") {
                          badgeStyle = "bg-[#eff6ff] text-[#3b82f6]";
                        } else if (normalized === "developer") {
                          badgeStyle = "bg-[#fff7ed] text-[#ea580c]";
                        } else if (normalized === "viewer" || normalized === "view") {
                          badgeStyle = "bg-[#f0fdf4] text-[#179c3a]";
                        }
                        return (
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badgeStyle}`}>
                            {u.role || "User"}
                          </span>
                        );
                      })()}
                    </td>

                    <td className="hidden md:table-cell border-b border-gray-100 px-6 py-4 w-[15%] min-w-[110px]">
                      {u.twofa_enabled && u.twofa_confirmed_at ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-600 border border-emerald-100/60 shadow-2xs">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Enabled
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500 border border-slate-200/60">
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                          Disabled
                        </span>
                      )}
                    </td>

                    <td className={`border-b border-gray-100 px-2 sm:px-6 py-2.5 sm:py-4 text-right w-[85px] sm:w-[15%] shrink-0 relative ${openActionMenuId === u.id ? "z-30" : ""
                      }`}>
                      <div className="inline-flex items-center justify-end gap-1">
                        {/* Mobile 2FA Status Icon Badge */}
                        <div className="flex md:hidden items-center" title={`2FA: ${u.twofa_enabled && u.twofa_confirmed_at ? "Enabled" : "Disabled"}`}>
                          {u.twofa_enabled && u.twofa_confirmed_at ? (
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200/60">
                              <FiShield className="text-[11px]" />
                            </span>
                          ) : (
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-100 text-gray-400 border border-gray-200/60">
                              <FiShield className="text-[11px]" />
                            </span>
                          )}
                        </div>

                        {/* 3-dots Action Menu Button */}
                        <button
                          type="button"
                          data-action-menu
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenActionMenuId((prev) => (prev === u.id ? null : u.id));
                          }}
                          className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition cursor-pointer border-none bg-transparent"
                          title="Actions"
                        >
                          <FiMoreVertical className="text-[14px]" />
                        </button>
                      </div>

                      {openActionMenuId === u.id && (
                        <div
                          data-action-menu
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute right-2 sm:right-6 ${isNearBottom ? "bottom-9 sm:bottom-10 origin-bottom-right" : "top-10 sm:top-11 origin-top-right"
                            } z-[60] w-36 rounded-xl border border-gray-100 bg-white py-1 text-left shadow-[0_10px_35px_rgba(15,23,42,0.18)]`}
                        >
                          <button
                            type="button"
                            disabled={!canEditThisUser}
                            title={!canEditThisUser ? "Super Admin user cannot be edited" : "Edit"}
                            className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-normal transition border-none bg-transparent ${canEditThisUser
                                ? "text-gray-700 hover:bg-gray-50 cursor-pointer"
                                : "cursor-not-allowed text-gray-300 opacity-50"
                              }`}
                            onClick={() => {
                              if (!canEditThisUser) return;
                              setEditForm({ ...u, password: "" });
                              resetPasswordChecks();
                              setOpenActionMenuId(null);
                              setShowEditModal(true);
                            }}
                          >
                            <FiEdit className="text-[13px] text-blue-500 animate-none shrink-0" />
                            Edit
                          </button>

                          <button
                            type="button"
                            className="flex md:hidden w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-normal transition border-none bg-transparent text-gray-700 hover:bg-gray-50 cursor-pointer"
                            onClick={() => {
                              setOpenActionMenuId(null);
                              setDetailsModalUser(u);
                            }}
                          >
                            <FiInfo className="text-[13px] text-indigo-500 animate-none shrink-0" />
                            Details
                          </button>

                          <button
                            type="button"
                            disabled={!canEditUser}
                            title="Reset 2FA"
                            className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-normal transition border-none bg-transparent ${canEditUser
                                ? "text-amber-700 hover:bg-amber-50/60 cursor-pointer"
                                : "cursor-not-allowed text-gray-300 opacity-50"
                              }`}
                            onClick={() => {
                              if (!canEditUser) return;
                              setOpenActionMenuId(null);
                              handleReset2FA(u);
                            }}
                          >
                            <FiRefreshCw className="text-[13px] text-amber-500 animate-none shrink-0" />
                            Reset 2FA
                          </button>

                          <button
                            type="button"
                            disabled={!canDeleteThisUser}
                            title={!canDeleteThisUser ? "Super Admin user cannot be deleted" : "Delete"}
                            className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-normal transition border-none bg-transparent ${canDeleteThisUser
                                ? "text-[#dc2626] hover:bg-red-50/50 cursor-pointer"
                                : "cursor-not-allowed text-gray-300 opacity-50"
                              }`}
                            onClick={() => {
                              if (!canDeleteThisUser) return;
                              setDeleteUserId(u.id);
                              setOpenActionMenuId(null);
                              setShowDeleteModal(true);
                            }}
                          >
                            <FiTrash2 className="text-[13px] animate-none shrink-0" />
                            Delete
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {currentRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-[13px] text-gray-400">
                    No users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-gray-100 bg-white px-6 py-3.5 text-[12px] text-gray-500">
          <div className="flex items-center gap-2">
            <span>Rows</span>
            <div className="relative">
              <select
                value={rowsPerPage}
                onChange={(e) => {
                  setRowsPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="h-7 appearance-none rounded-lg border border-gray-200 bg-white pl-2 pr-6 text-[11px] text-gray-700 outline-none focus:border-[#1a73e8] cursor-pointer"
              >
                {[5, 10, 15, 20].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
              <FiChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-400" />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className={`h-7 rounded-lg border px-3 text-[11px] font-semibold transition ${safePage === 1
                  ? "cursor-not-allowed border-gray-100 text-gray-300"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                }`}
              onClick={() => {
                if (safePage > 1) {
                  setCurrentPage((prev) => Math.max(prev - 1, 1));
                }
              }}
            >
              Prev
            </button>

            <span className="text-[11px] font-bold text-gray-700">
              Page {safePage} of {totalPages}
            </span>

            <button
              type="button"
              className={`h-7 rounded-lg border px-3 text-[11px] font-semibold transition ${safePage === totalPages
                  ? "cursor-not-allowed border-gray-100 text-gray-300"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                }`}
              onClick={() => {
                if (safePage < totalPages) {
                  setCurrentPage((prev) => Math.min(prev + 1, totalPages));
                }
              }}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Delete User Modal */}
      {showDeleteModal && (
        <>
          <div
            className="fixed inset-0 z-[999] bg-black/35 backdrop-blur-[1px]"
            onClick={() => {
              setShowDeleteModal(false);
              setDeleteUserId(null);
            }}
          />

          <div className="fixed left-1/2 top-1/2 z-[1000] w-[380px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-[0_24px_55px_rgba(15,23,42,0.2)]">
            <h3 className="text-center text-[16px] font-bold text-gray-900">Confirm Delete</h3>
            <p className="mt-2 text-center text-[12.5px] text-gray-500 leading-normal">
              Are you sure you want to delete this user? This action cannot be undone.
            </p>

            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-[12px] font-bold text-gray-600 hover:bg-gray-50 cursor-pointer"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteUserId(null);
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                className="rounded-xl bg-[#dc2626] px-4 py-2 text-[12px] font-bold text-white hover:bg-[#b91c1c] cursor-pointer"
                onClick={() => {
                  handleDeleteUser(deleteUserId);
                  setShowDeleteModal(false);
                  setDeleteUserId(null);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </>
      )}

      {/* Reset 2FA Modal */}
      {showReset2faModal && target2faUser && (
        <>
          <div
            className="fixed inset-0 z-[999] bg-black/35 backdrop-blur-[1px]"
            onClick={() => {
              setShowReset2faModal(false);
              setTarget2faUser(null);
            }}
          />

          <div className="fixed left-1/2 top-1/2 z-[1000] w-[400px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-[0_24px_55px_rgba(15,23,42,0.2)]">
            <div className="flex items-center gap-3 mb-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                <FiRefreshCw className="text-lg" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">Reset 2FA Authentication</h3>
                <p className="text-[11px] text-gray-400 font-medium">User: {getDisplayName(target2faUser)} ({target2faUser.email})</p>
              </div>
            </div>

            <div className="mb-4 rounded-xl border border-amber-100 bg-amber-50/50 p-3 text-[11.5px] text-amber-900 leading-relaxed">
              This will clear <strong>{getDisplayName(target2faUser)}</strong>'s 2FA secret key and single-use backup recovery codes. The user will be prompted to scan the Microsoft Authenticator QR code again on their next login.
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-[12px] font-bold text-gray-600 hover:bg-gray-50 cursor-pointer transition"
                onClick={() => {
                  setShowReset2faModal(false);
                  setTarget2faUser(null);
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={resetting2fa}
                onClick={confirmReset2FA}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-[12px] font-bold text-white shadow-sm hover:bg-amber-700 cursor-pointer transition disabled:opacity-50"
              >
                <FiRefreshCw className={`text-[13px] ${resetting2fa ? "animate-spin" : ""}`} />
                <span>{resetting2fa ? "Resetting..." : "Confirm Reset 2FA"}</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Add New User Modal */}
      {showAddModal && (
        <>
          <div className="fixed inset-0 z-[999] bg-slate-900/35 backdrop-blur-[1px]" onClick={() => setShowAddModal(false)} />
          <form
            className="fixed left-1/2 top-1/2 z-[1000] max-h-[92vh] w-full max-w-[92vw] sm:max-w-[440px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-white p-4 sm:p-6 shadow-[0_24px_55px_rgba(15,23,42,0.22)]"
            onSubmit={(e) => {
              e.preventDefault();
              handleAddUser();
            }}
          >
            <div className="mb-3.5 sm:mb-4 flex items-start justify-between border-b border-gray-100 pb-2.5 sm:pb-3">
              <div>
                <h3 className="text-sm sm:text-[16px] font-bold leading-none text-gray-900">Add New User</h3>
                <p className="mt-1 text-[11px] sm:text-[12px] text-gray-400 font-medium">Fill in the details to create a new account</p>
              </div>
              <button
                type="button"
                className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-gray-100 text-gray-400 hover:bg-gray-50 transition cursor-pointer"
                onClick={() => setShowAddModal(false)}
              >
                <FiX className="text-[14px] sm:text-[16px]" />
              </button>
            </div>

            <div className="space-y-3 sm:space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <div>
                  <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    First Name
                  </label>
                  <div className="relative">
                    <FiUser className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                    <input
                      className="h-9 sm:h-10 w-full rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-3 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)]"
                      placeholder="Enter first name"
                      value={form.firstname}
                      onChange={(e) => setForm({ ...form, firstname: e.target.value })}
                      autoComplete="off"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Last Name
                  </label>
                  <div className="relative">
                    <FiUser className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                    <input
                      className="h-9 sm:h-10 w-full rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-3 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)]"
                      placeholder="Enter last name"
                      value={form.lastname}
                      onChange={(e) => setForm({ ...form, lastname: e.target.value })}
                      autoComplete="off"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Email Address
                </label>
                <div className="relative">
                  <FiMail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                  <input
                    className="h-9 sm:h-10 w-full rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-3 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)]"
                    placeholder="name@company.com"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    autoComplete="off"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Role
                </label>
                <div className="relative">
                  <FiShield className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                  <select
                    className="h-9 sm:h-10 w-full appearance-none rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-10 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)] cursor-pointer"
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value })}
                  >
                    <option value="">Select user role</option>
                    {roles
                      .filter((r) => {
                        if (
                          userRole?.toLowerCase() !== "super admin" &&
                          r.name?.toLowerCase() === "super admin"
                        ) {
                          return false;
                        }
                        return true;
                      })
                      .map((r) => (
                        <option key={r.id} value={r.name}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                  <FiChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] text-gray-400" />
                </div>
              </div>

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Password
                </label>
                <div className="relative">
                  <FiLock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                  <input
                    className="h-9 sm:h-10 w-full rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-20 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)]"
                    placeholder="Enter password"
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => {
                      const value = e.target.value;
                      setForm({ ...form, password: value });
                      checkPasswordStrength(value);
                    }}
                    autoComplete="new-password"
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                    {form.password && (
                      <span className={`text-[9.5px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md ${passedChecks <= 2
                          ? "bg-red-50 text-red-500"
                          : passedChecks <= 4
                            ? "bg-amber-50 text-amber-600"
                            : passedChecks <= 6
                              ? "bg-blue-50 text-blue-600"
                              : "bg-emerald-50 text-emerald-600"
                        }`}>
                        {strengthLabel}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="text-gray-400 hover:text-gray-600 transition cursor-pointer border-none bg-transparent"
                    >
                      {showPassword ? <FiEyeOff className="text-[13px] sm:text-[14px]" /> : <FiEye className="text-[13px] sm:text-[14px]" />}
                    </button>
                  </div>
                </div>

                {/* Segmented Strength Bar */}
                <div className="mt-2 sm:mt-2.5 flex items-center gap-1">
                  {[1, 2, 3, 4].map((seg) => {
                    let barBg = "bg-gray-100";
                    if (form.password && passedChecks > 0) {
                      if (passedChecks <= 2 && seg === 1) {
                        barBg = "bg-red-500";
                      } else if (passedChecks > 2 && passedChecks <= 4) {
                        if (seg === 1 || seg === 2) barBg = "bg-orange-500";
                      } else if (passedChecks > 4 && passedChecks <= 6) {
                        if (seg === 1 || seg === 2 || seg === 3) barBg = "bg-blue-500";
                      } else if (passedChecks > 6) {
                        barBg = "bg-green-500";
                      }
                    }
                    return <div key={seg} className={`h-1 flex-1 rounded-full ${barBg} transition-colors duration-150`} />;
                  })}
                </div>

                {/* Strength Checklist grid */}
                <div className="mt-2.5 sm:mt-3 grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 gap-1.5 sm:gap-x-3 sm:gap-y-2 border-t border-gray-50 pt-2.5 sm:pt-3">
                  {passwordRules.map((rule) => (
                    <div
                      key={rule.key}
                      className={`flex items-center gap-1.5 text-[10.5px] sm:text-[11px] font-semibold ${rule.ok ? "text-emerald-600" : "text-gray-400"
                        }`}
                    >
                      {rule.ok ? (
                        <FiCheckCircle className="text-[12px] sm:text-[13px] text-emerald-500 shrink-0" />
                      ) : (
                        <FiMinusCircle className="text-[12px] sm:text-[13px] text-gray-300 shrink-0" />
                      )}
                      <span>{rule.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 sm:mt-6 flex items-center justify-between border-t border-gray-50 pt-3 sm:pt-4">
              <div className="hidden xs:flex items-center gap-1 text-[10.5px] sm:text-[11px] text-gray-400 font-medium">
                <FiInfo className="text-[12px]" />
                <span>Invite will be sent</span>
              </div>
              <div className="flex items-center justify-end gap-2 w-full xs:w-auto">
                <button
                  type="button"
                  className="rounded-xl border border-gray-200 bg-white px-3.5 sm:px-5 py-1.5 sm:py-2 text-[11.5px] sm:text-[12px] font-bold text-gray-600 hover:bg-gray-50 cursor-pointer transition"
                  onClick={() => setShowAddModal(false)}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={!allPasswordChecksPassed || !canAddUser}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 sm:px-5 py-1.5 sm:py-2 text-[11.5px] sm:text-[12px] font-bold text-white shadow-sm transition duration-150 ${allPasswordChecksPassed && canAddUser
                      ? "bg-[#1a73e8] hover:bg-[#1560c2] cursor-pointer"
                      : "cursor-not-allowed bg-[#9fbde7] opacity-60"
                    }`}
                >
                  <FiUserPlus className="text-[13px]" />
                  <span>Add User</span>
                </button>
              </div>
            </div>
          </form>
        </>
      )}

      {/* Edit User Modal */}
      {showEditModal && (
        <>
          <div className="fixed inset-0 z-[999] bg-slate-900/35 backdrop-blur-[1px]" onClick={() => setShowEditModal(false)} />
          <form
            className="fixed left-1/2 top-1/2 z-[1000] max-h-[92vh] w-full max-w-[92vw] sm:max-w-[440px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-white p-4 sm:p-6 shadow-[0_24px_55px_rgba(15,23,42,0.22)]"
            onSubmit={(e) => {
              e.preventDefault();
              handleUpdateUser();
            }}
          >
            <div className="mb-3.5 sm:mb-4 flex items-start justify-between border-b border-gray-100 pb-2.5 sm:pb-3">
              <div>
                <h3 className="text-sm sm:text-[16px] font-bold leading-none text-gray-900">Edit User</h3>
                <p className="mt-1 text-[11px] sm:text-[12px] text-gray-400 font-medium">Update user details and role</p>
              </div>
              <button
                type="button"
                className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-gray-100 text-gray-400 hover:bg-gray-50 transition cursor-pointer"
                onClick={() => setShowEditModal(false)}
              >
                <FiX className="text-[14px] sm:text-[16px]" />
              </button>
            </div>

            <div className="space-y-3 sm:space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <div>
                  <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    First Name
                  </label>
                  <div className="relative">
                    <FiUser className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                    <input
                      className="h-9 sm:h-10 w-full rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-3 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)]"
                      placeholder="Enter first name"
                      value={editForm.firstname}
                      onChange={(e) => setEditForm({ ...editForm, firstname: e.target.value })}
                      autoComplete="off"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Last Name
                  </label>
                  <div className="relative">
                    <FiUser className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                    <input
                      className="h-9 sm:h-10 w-full rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-3 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)]"
                      placeholder="Enter last name"
                      value={editForm.lastname}
                      onChange={(e) => setEditForm({ ...editForm, lastname: e.target.value })}
                      autoComplete="off"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Email Address
                </label>
                <div className="relative">
                  <FiMail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                  <input
                    className="h-9 sm:h-10 w-full rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-3 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)]"
                    placeholder="name@company.com"
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    autoComplete="off"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Role
                </label>
                <div className="relative">
                  <FiShield className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                  <select
                    className="h-9 sm:h-10 w-full appearance-none rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-10 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)] cursor-pointer"
                    value={editForm.role || ""}
                    onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                  >
                    <option value="">Select Role</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <FiChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] text-gray-400" />
                </div>
              </div>

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  New Password (optional)
                </label>
                <div className="relative">
                  <FiLock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-400" />
                  <input
                    className="h-9 sm:h-10 w-full rounded-xl border border-gray-100 bg-[#f8fafc] pl-9 sm:pl-10 pr-20 text-[11.5px] sm:text-[12px] text-gray-900 outline-none transition focus:border-[#1a73e8] focus:bg-white focus:shadow-[0_0_0_2px_rgba(26,115,232,0.08)]"
                    placeholder="Enter new password"
                    type={showEditPassword ? "text" : "password"}
                    value={editForm.password || ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      setEditForm({ ...editForm, password: value });
                      checkPasswordStrength(value);
                    }}
                    autoComplete="new-password"
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                    {editForm.password && (
                      <span className={`text-[9.5px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md ${passedChecks <= 2
                          ? "bg-red-50 text-red-500"
                          : passedChecks <= 4
                            ? "bg-amber-50 text-amber-600"
                            : passedChecks <= 6
                              ? "bg-blue-50 text-blue-600"
                              : "bg-emerald-50 text-emerald-600"
                        }`}>
                        {strengthLabel}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowEditPassword(!showEditPassword)}
                      className="text-gray-400 hover:text-gray-600 transition cursor-pointer border-none bg-transparent"
                    >
                      {showEditPassword ? <FiEyeOff className="text-[13px] sm:text-[14px]" /> : <FiEye className="text-[13px] sm:text-[14px]" />}
                    </button>
                  </div>
                </div>

                {/* Segmented Strength Bar */}
                {editForm.password && (
                  <>
                    <div className="mt-2 sm:mt-2.5 flex items-center gap-1">
                      {[1, 2, 3, 4].map((seg) => {
                        let barBg = "bg-gray-100";
                        if (passedChecks > 0) {
                          if (passedChecks <= 2 && seg === 1) {
                            barBg = "bg-red-500";
                          } else if (passedChecks > 2 && passedChecks <= 4) {
                            if (seg === 1 || seg === 2) barBg = "bg-orange-500";
                          } else if (passedChecks > 4 && passedChecks <= 6) {
                            if (seg === 1 || seg === 2 || seg === 3) barBg = "bg-blue-500";
                          } else if (passedChecks > 6) {
                            barBg = "bg-green-500";
                          }
                        }
                        return <div key={seg} className={`h-1 flex-1 rounded-full ${barBg} transition-colors duration-150`} />;
                      })}
                    </div>

                    {/* Strength Checklist grid */}
                    <div className="mt-2.5 sm:mt-3 grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 gap-1.5 sm:gap-x-3 sm:gap-y-2 border-t border-gray-50 pt-2.5 sm:pt-3">
                      {passwordRules.map((rule) => (
                        <div
                          key={`edit-${rule.key}`}
                          className={`flex items-center gap-1.5 text-[10.5px] sm:text-[11px] font-semibold ${rule.ok ? "text-emerald-600" : "text-gray-400"
                            }`}
                        >
                          {rule.ok ? (
                            <FiCheckCircle className="text-[12px] sm:text-[13px] text-emerald-500 shrink-0" />
                          ) : (
                            <FiMinusCircle className="text-[12px] sm:text-[13px] text-gray-300 shrink-0" />
                          )}
                          <span>{rule.label}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* 2FA Quick Reset Option in Edit Modal */}
              <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-2.5 sm:p-3 mt-2.5 sm:mt-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold text-gray-800">Two-Factor Authentication</div>
                    <div className="text-[10px] text-gray-400 font-medium mt-0.5">
                      {editForm.twofa_enabled && editForm.twofa_confirmed_at ? (
                        <span className="text-emerald-600 font-semibold">🟢 Active & Confirmed</span>
                      ) : (
                        <span>⚪ Not Configured</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-2.5 sm:px-3 py-1.5 text-[10.5px] sm:text-[11px] font-bold text-amber-700 hover:bg-amber-50 transition cursor-pointer shadow-xs"
                    onClick={() => handleReset2FA(editForm)}
                  >
                    <FiRefreshCw className="text-[11px]" />
                    <span>Reset 2FA</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-4 sm:mt-6 flex items-center justify-end gap-2 border-t border-gray-50 pt-3 sm:pt-4">
              <button
                type="button"
                className="rounded-xl border border-gray-200 bg-white px-3.5 sm:px-5 py-1.5 sm:py-2 text-[11.5px] sm:text-[12px] font-bold text-gray-600 hover:bg-gray-50 cursor-pointer transition"
                onClick={() => setShowEditModal(false)}
              >
                Cancel
              </button>

              <button
                type="submit"
                className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-[12px] font-bold text-white shadow-sm transition duration-150 ${editForm.password && !Object.values(passwordChecks).every(Boolean)
                    ? "cursor-not-allowed bg-[#9fbde7] opacity-60"
                    : "bg-[#1a73e8] hover:bg-[#1560c2] cursor-pointer"
                  }`}
                disabled={editForm.password && !Object.values(passwordChecks).every(Boolean)}
              >
                <FiUser className="text-[13px]" />
                <span>Update</span>
              </button>
            </div>
          </form>
        </>
      )}

      {/* User Profile Drawer */}
      {showProfileDrawer && selectedProfileUser && (
        <>
          <div
            className="fixed inset-0 z-[1050] bg-slate-900/30 backdrop-blur-[1px] transition-opacity duration-300 animate-[fadeIn_0.2s_ease-out]"
            onClick={() => {
              setShowProfileDrawer(false);
              setSelectedProfileUser(null);
              setDetailedUser(null);
            }}
          />
          <div className="fixed right-0 top-0 h-full w-[420px] max-w-[90vw] bg-white border-l border-gray-100 shadow-[-10px_0_30px_rgba(0,0,0,0.05)] z-[1060] flex flex-col transition-transform duration-300 translate-x-0 animate-[slideIn_0.25s_ease-out]">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 shrink-0">
              <h3 className="text-[15px] font-bold text-gray-900">User Profile</h3>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition cursor-pointer"
                onClick={() => {
                  setShowProfileDrawer(false);
                  setSelectedProfileUser(null);
                  setDetailedUser(null);
                }}
              >
                <FiX className="text-[16px]" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {profileLoading ? (
                <div className="flex h-64 flex-col items-center justify-center gap-2 text-slate-500">
                  <FiRefreshCw className="animate-spin text-[24px] text-blue-500" />
                  <span className="text-[12px]">Loading profile...</span>
                </div>
              ) : (
                <>
                  {/* Avatar card */}
                  <div className="flex flex-col items-center text-center">
                    <div className={`flex h-[76px] w-[76px] items-center justify-center rounded-full text-[24px] font-bold uppercase shadow-sm ${getAvatarTheme(selectedProfileUser).bg} ${getAvatarTheme(selectedProfileUser).text}`}>
                      {getUserInitial(selectedProfileUser)}
                    </div>
                    <h4 className="mt-2.5 text-[16px] font-bold text-gray-900 leading-tight">
                      {getDisplayName(selectedProfileUser)}
                    </h4>
                    <p className="mt-1 text-[11px] text-[#2563eb] bg-blue-50 px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider">
                      {selectedProfileUser?.role || "User"}
                    </p>
                    <p className="text-[11.5px] text-gray-500 mt-1.5 font-medium">
                      {selectedProfileUser?.email}
                    </p>
                  </div>

                  {/* Actions */}
                  {(() => {
                    const isProfileSuperAdmin = (selectedProfileUser?.role || "").trim().toLowerCase() === "super admin";
                    const canEditProfileUser = canEditUser && !isProfileSuperAdmin;
                    return (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          disabled={!canEditProfileUser}
                          title={!canEditProfileUser ? "Super Admin user cannot be edited" : "Edit User"}
                          className={`w-full h-9 inline-flex items-center justify-center gap-2 rounded-xl text-[12px] font-bold transition-colors duration-150 border-none shadow-sm ${canEditProfileUser
                              ? "bg-[#004ba0] hover:bg-[#003c80] text-white cursor-pointer"
                              : "bg-gray-200 text-gray-400 cursor-not-allowed opacity-60"
                            }`}
                          onClick={() => {
                            if (!canEditProfileUser) return;
                            setEditForm({ ...selectedProfileUser, password: "" });
                            resetPasswordChecks();
                            setShowEditModal(true);
                            setShowProfileDrawer(false);
                          }}
                        >
                          <FiEdit className="text-[12px]" />
                          Edit User
                        </button>
                        <button
                          type="button"
                          disabled={!canEditProfileUser}
                          title={!canEditProfileUser ? "Super Admin password cannot be reset" : "Reset Password"}
                          className={`w-full h-9 inline-flex items-center justify-center gap-2 rounded-xl border text-[12px] font-semibold transition-colors duration-150 ${canEditProfileUser
                              ? "border-gray-200 bg-white hover:bg-gray-50 text-gray-600 cursor-pointer"
                              : "border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed opacity-60"
                            }`}
                          onClick={() => {
                            if (!canEditProfileUser) return;
                            setEditForm({ ...selectedProfileUser, password: "" });
                            resetPasswordChecks();
                            setShowEditModal(true);
                            setShowProfileDrawer(false);
                          }}
                        >
                          <FiRefreshCw className="text-[12px]" />
                          Reset Password
                        </button>
                      </div>
                    );
                  })()}

                  {/* Stats */}
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: "FILES", value: selectedProfileUser?.id * 2 % 15 + 5 },
                      { label: "FOLDERS", value: selectedProfileUser?.id % 4 + 2 },
                      { label: "ANNOUNCEMENTS", value: selectedProfileUser?.id % 5 + 3 },
                    ].map((stat, i) => (
                      <div key={i} className="bg-[#f0f3ff] rounded-xl p-2.5 text-center">
                        <p className="text-[9px] font-bold text-indigo-500 tracking-wider uppercase leading-none">{stat.label}</p>
                        <p className="mt-2 text-[17px] font-extrabold text-[#004ba0] leading-none">{stat.value}</p>
                      </div>
                    ))}
                  </div>

                  {/* Account Details */}
                  <div>
                    <p className="text-[10px] font-bold text-gray-400 tracking-wider uppercase">Account Details</p>
                    <div className="mt-1.5 overflow-hidden rounded-xl border border-gray-100 bg-white">
                      {[
                        { label: "User ID", value: String(selectedProfileUser?.id || "").padStart(3, "0") },
                        {
                          label: "Joined On",
                          value: selectedProfileUser?.created_at
                            ? new Date(selectedProfileUser.created_at).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })
                            : "Oct 12, 2023",
                        },
                        { label: "Email", value: selectedProfileUser?.email, truncate: true },
                        { label: "Role", value: selectedProfileUser?.role || "User" },
                      ].map((row, i) => (
                        <div
                          key={i}
                          className={`flex items-center justify-between px-3.5 py-2.5 text-[11.5px] ${i > 0 ? "border-t border-gray-50" : ""
                            }`}
                        >
                          <span className="font-semibold text-gray-400">{row.label}</span>
                          <span className={`font-bold text-gray-900 ${row.truncate ? "truncate max-w-[190px]" : ""}`}>
                            {row.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {showRoleModal && (
        <RoleModal
          setShowRoleModal={setShowRoleModal}
          styles={modalStyles}
          setRoleName={setRoleName}
          roleName={roleName}
          selectedUserIds={selectedUserIds}
          users={users}
          removeUserFromSelected={removeUserFromSelected}
          setShowUserDropdown={setShowUserDropdown}
          showUserDropdown={showUserDropdown}
          toggleUserSelection={toggleUserSelection}
          handleSaveRole={handleSaveRole}
          permissions={permissions}
          permissionState={permissionState}
          handlePermissionToggle={handlePermissionToggle}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {showManageRoleModal && (
        <ManageRoleModal
          styles={modalStyles}
          roles={roles}
          onClose={() => setShowManageRoleModal(false)}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {/* 🔹 User Details Modal */}
      {detailsModalUser && (
        <div
          className="fixed inset-0 z-[100000] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailsModalUser(null)}
        >
          <div
            className="bg-white rounded-2xl p-5 shadow-2xl max-w-xs sm:max-w-sm w-full border border-gray-100 animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold uppercase shadow-sm ${getAvatarTheme(detailsModalUser).bg} ${getAvatarTheme(detailsModalUser).text}`}>
                  {getUserInitial(detailsModalUser)}
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-gray-900 truncate" title={getDisplayName(detailsModalUser)}>
                    {getDisplayName(detailsModalUser)}
                  </h3>
                  <p className="text-[10.5px] text-gray-400 truncate">{detailsModalUser.email}</p>
                </div>
              </div>
              <button
                onClick={() => setDetailsModalUser(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors border-none bg-transparent cursor-pointer shrink-0"
              >
                <FiX size={16} />
              </button>
            </div>

            <div className="py-3.5 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">User ID</span>
                <span className="text-gray-800 font-semibold">#{detailsModalUser.id}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Full Name</span>
                <span className="text-gray-800 font-semibold">{getDisplayName(detailsModalUser)}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Email</span>
                <span className="text-gray-800 font-semibold truncate max-w-[180px]" title={detailsModalUser.email}>{detailsModalUser.email}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Role</span>
                <span className="inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-[#eff6ff] text-[#3b82f6]">
                  {detailsModalUser.role || "User"}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">2FA Status</span>
                {detailsModalUser.twofa_enabled && detailsModalUser.twofa_confirmed_at ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Enabled
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                    Disabled
                  </span>
                )}
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Created On</span>
                <span className="text-gray-800 font-semibold text-right">
                  {detailsModalUser.created_at
                    ? new Date(detailsModalUser.created_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })
                    : "--"}
                </span>
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2">
              {(() => {
                const isDetailsSuperAdmin = (detailsModalUser?.role || "").trim().toLowerCase() === "super admin";
                const canEditDetailsUser = canEditUser && !isDetailsSuperAdmin;
                return (
                  <button
                    disabled={!canEditDetailsUser}
                    title={!canEditDetailsUser ? "Super Admin user cannot be edited" : "Edit"}
                    onClick={() => {
                      if (!canEditDetailsUser) return;
                      const u = detailsModalUser;
                      setDetailsModalUser(null);
                      setEditForm({ ...u, password: "" });
                      resetPasswordChecks();
                      setShowEditModal(true);
                    }}
                    className={`px-3 py-1.5 font-semibold text-xs rounded-xl transition border-none ${canEditDetailsUser
                        ? "bg-gray-100 hover:bg-gray-200 text-gray-700 cursor-pointer"
                        : "bg-gray-100 text-gray-400 cursor-not-allowed opacity-50"
                      }`}
                  >
                    Edit
                  </button>
                );
              })()}
              <button
                onClick={() => setDetailsModalUser(null)}
                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-sm transition cursor-pointer border-none"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

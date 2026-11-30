import React, { useEffect, useMemo, useState } from "react";
import RoleModal from "../components/modals/RoleModal";
import ManageRoleModal from "../components/modals/ManageRoleModal";
import { jwtDecode } from "jwt-decode";
import {
  FiSearch,
  FiPlus,
  FiChevronLeft,
  FiChevronRight,
  FiChevronDown,
  FiUsers,
  FiShield,
  FiLock,
  FiEdit,
  FiTrash2,
  FiMoreVertical,
  FiInfo,
  FiX,
} from "react-icons/fi";
import { ArrowUpDown } from "lucide-react";

export default function RoleManagement({ axiosInstance, toast }) {
  const [roles, setRoles] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [permissionState, setPermissionState] = useState({});
  const [userPermissions, setUserPermissions] = useState({});

  const [showRoleModal, setShowRoleModal] = useState(false);
  const [showManageRoleModal, setShowManageRoleModal] = useState(false);

  const [roleName, setRoleName] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [showUserDropdown, setShowUserDropdown] = useState(false);

  const [users, setUsers] = useState([]);
  const [userRole, setUserRole] = useState("");

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingRole, setDeletingRole] = useState(null);
  const [selectedRoleForEdit, setSelectedRoleForEdit] = useState(null);
  const [detailsModalRole, setDetailsModalRole] = useState(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [rowsPerPage, setRowsPerPage] = useState(30);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortConfig, setSortConfig] = useState({ key: "id", direction: "asc" });
  const [permissionCountByRoleId, setPermissionCountByRoleId] = useState({});
  const [activeDropdownRoleId, setActiveDropdownRoleId] = useState(null);

  useEffect(() => {
    const handleOutsideClick = () => {
      setActiveDropdownRoleId(null);
    };
    window.addEventListener("click", handleOutsideClick);
    return () => window.removeEventListener("click", handleOutsideClick);
  }, []);

  const decodeToken = () => {
    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      const decoded = jwtDecode(token);
      setUserRole(decoded.role);
      setUserPermissions(decoded.permissions || {});
    } catch (err) {
      console.error("Token decode failed", err);
    }
  };

  const fetchUsers = async () => {
    try {
      const res = await axiosInstance.get("/api/users");
      setUsers(res.data || []);
    } catch (err) {
      setUsers([]);
      console.error("Error fetching users:", err);
    }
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
        initial[p.code] = false;
      });

      setPermissionState(initial);
    } catch (err) {
      console.error("Error fetching permissions:", err);
    }
  };

  useEffect(() => {
    decodeToken();
    fetchRoles();
    fetchPermissions();
    fetchUsers();

    window.addEventListener("tokenUpdated", decodeToken);
    return () => {
      window.removeEventListener("tokenUpdated", decodeToken);
    };
  }, []);

  useEffect(() => {
    let active = true;

    const fetchPermissionCounts = async () => {
      if (!roles.length) {
        setPermissionCountByRoleId({});
        return;
      }

      try {
        const results = await Promise.all(
          roles.map(async (role) => {
            try {
              const res = await axiosInstance.get(`/api/roles/${role.id}/permissions`);
              const count = (res.data?.permissions || []).filter((p) => p.allow).length;
              return [role.id, count];
            } catch {
              return [role.id, Number(role.total_permissions) || 0];
            }
          })
        );

        if (!active) return;

        const map = {};
        results.forEach(([roleId, count]) => {
          map[roleId] = count;
        });

        setPermissionCountByRoleId(map);
      } catch {
        if (!active) return;

        const fallback = {};
        roles.forEach((role) => {
          fallback[role.id] = Number(role.total_permissions) || 0;
        });
        setPermissionCountByRoleId(fallback);
      }
    };

    fetchPermissionCounts();

    return () => {
      active = false;
    };
  }, [roles, axiosInstance]);

  const hasPermission = (perm) => {
    if (userRole === "Super Admin") return true;
    return userPermissions[perm] === true;
  };

  const canViewRolePage = hasPermission("canViewRoleMangPage");
  const canAddRole = hasPermission("canAddRole");
  const canEditRole = hasPermission("canEditRole");
  const canDeleteRole = hasPermission("canDeleteRole");

  const isLoggedInSuperAdmin = userRole === "Super Admin";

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

  const handlePermissionToggle = (code, value) => {
    setPermissionState((prev) => ({
      ...prev,
      [code]: value,
    }));
  };

  const handleSaveRole = async () => {
    const trimmed = roleName.trim();

    if (!trimmed) {
      toast.warn("Please enter role name");
      return;
    }

    if (trimmed.toLowerCase() === "super admin" && userRole !== "Super Admin") {
      toast.error("You can't create Super Admin role");
      return;
    }

    const isDuplicate = roles.some(
      (r) => (r.name || "").trim().toLowerCase() === trimmed.toLowerCase()
    );

    if (isDuplicate) {
      toast.error(`Role "${trimmed}" already exists. Please enter a different name.`);
      return;
    }

    const permissionsPayload = Object.entries(permissionState).map(([code, allow]) => ({
      code,
      allow,
    }));

    try {
      await axiosInstance.post("/api/roles/assignRoleWithPermission", {
        roleName: trimmed,
        userIds: selectedUserIds,
        permissions: permissionsPayload,
      });

      toast.success("Role saved successfully");

      await fetchRoles();
      await fetchPermissions();

      setShowRoleModal(false);
      setShowUserDropdown(false);
      setRoleName("");
      setSelectedUserIds([]);
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || "Error while saving role");
    }
  };

  const resetPermissions = () => {
    setPermissionState((prev) => {
      const reset = { ...prev };
      Object.keys(reset).forEach((k) => {
        reset[k] = false;
      });
      return reset;
    });
  };

  const handleDeleteRole = async () => {
    if (!deletingRole) return;

    if ((deletingRole.name || "").trim().toLowerCase() === "super admin") {
      toast.error("Super Admin role cannot be deleted");
      return;
    }

    try {
      await axiosInstance.delete(`/api/roles/${deletingRole.id}/deleteRole`);
      toast.success("Role deleted successfully");
      await fetchRoles();

      setShowDeleteModal(false);
      setDeletingRole(null);
    } catch (err) {
      toast.error(err.response?.data?.message || "Error deleting role");
    }
  };

  const handleSort = (key) => {
    setCurrentPage(1);
    setSortConfig((prev) => {
      if (prev.key === key) {
        return {
          key,
          direction: prev.direction === "asc" ? "desc" : "asc",
        };
      }
      return { key, direction: "asc" };
    });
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
        <ArrowUpDown
          size={11}
          className={isActive ? "text-[#1a73e8]" : "text-[#b8c2d3]"}
        />
      </button>
    );
  };

  const getRoleChipClass = (roleName = "") => {
    const role = roleName.toLowerCase();

    if (role === "super admin") return "bg-[#f8f0ff] text-[#a142f4] border border-[#ebd5ff]";
    if (role === "manager") return "bg-[#eff6ff] text-[#2563eb] border border-[#bfd2fb]";
    if (role === "admin") return "bg-[#f0fdf4] text-[#16a34a] border border-[#c6f6d5]";
    if (role === "qa") return "bg-[#fdf2f8] text-[#db2777] border border-[#fce7f3]";
    if (role === "developer") return "bg-[#f0fdf4] text-[#16a34a] border border-[#c6f6d5]";
    if (role === "devops") return "bg-[#f0f9ff] text-[#0369a1] border border-[#e0f2fe]";
    if (role === "tessster") return "bg-[#fff7ed] text-[#ea580c] border border-[#ffedd5]";
    if (role === "he") return "bg-[#fff1f2] text-[#e11d48] border border-[#ffe4e6]";

    return "bg-[#f8fafc] text-[#64748b] border border-gray-150";
  };

  const getRoleDescription = (roleName = "") => {
    const role = roleName.toLowerCase();
    if (role === "super admin") return "Full system access, manage all users and roles.";
    if (role === "manager") return "Manage team files, approve requests, and view reports.";
    if (role === "admin") return "Configure system settings and manage general content.";
    if (role === "qa") return "Access testing environments and report bugs.";
    if (role === "developer") return "Can manage files, share documents, view announcements.";
    if (role === "devops") return "Manage deployments and infrastructure settings.";
    return "Custom access level for specific tasks.";
  };

  const userCountByRoleName = useMemo(() => {
    const map = {};

    users.forEach((u) => {
      const rawRoles = String(u.role || "")
        .split(",")
        .map((r) => r.trim().toLowerCase())
        .filter(Boolean);

      rawRoles.forEach((roleName) => {
        map[roleName] = (map[roleName] || 0) + 1;
      });
    });

    return map;
  }, [users]);

  const enrichedRoles = useMemo(
    () =>
      roles.map((role) => {
        const normalizedRoleName = String(role.name || "").trim().toLowerCase();
        const isSuperAdminRole = normalizedRoleName === "super admin";

        const usersFromBackend = Number(role.total_users);
        const usersFromUsersApi = Number(userCountByRoleName[normalizedRoleName] || 0);

        const permissionsFromBackend = Number(role.total_permissions);
        const permissionsFromRoleApi = permissionCountByRoleId[role.id];

        let resolvedPermissionCount = Number.isFinite(permissionsFromRoleApi)
          ? permissionsFromRoleApi
          : Number.isFinite(permissionsFromBackend)
            ? permissionsFromBackend
            : 0;

        if (isSuperAdminRole) {
          resolvedPermissionCount = Math.max(
            resolvedPermissionCount,
            Number.isFinite(permissionsFromBackend) ? permissionsFromBackend : 0,
            Number(permissions.length) || 0
          );
        }

        return {
          ...role,
          total_users: Math.max(
            Number.isFinite(usersFromBackend) ? usersFromBackend : 0,
            usersFromUsersApi
          ),
          total_permissions: resolvedPermissionCount,
        };
      }),
    [roles, permissionCountByRoleId, userCountByRoleName, permissions.length]
  );

  const filteredRoles = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    if (!query) return enrichedRoles;

    return enrichedRoles.filter((role) => {
      const nameMatch = (role.name || "").toLowerCase().includes(query);
      const createdDateMatch = role.created_at
        ? new Date(role.created_at).toLocaleString().toLowerCase().includes(query)
        : false;
      const usersMatch = String(role.total_users).includes(query);
      const permsMatch = String(role.total_permissions).includes(query);

      return nameMatch || createdDateMatch || usersMatch || permsMatch;
    });
  }, [enrichedRoles, searchQuery]);

  const sortedRoles = useMemo(() => {
    const list = [...filteredRoles];

    const toTime = (value) => {
      const time = new Date(value).getTime();
      return Number.isNaN(time) ? 0 : time;
    };

    list.sort((a, b) => {
      let left;
      let right;

      if (sortConfig.key === "name") {
        left = (a.name || "").toLowerCase();
        right = (b.name || "").toLowerCase();
      } else if (sortConfig.key === "created_at") {
        left = toTime(a.created_at);
        right = toTime(b.created_at);
      } else {
        left = Number(a.id) || 0;
        right = Number(b.id) || 0;
      }

      if (left < right) return sortConfig.direction === "asc" ? -1 : 1;
      if (left > right) return sortConfig.direction === "asc" ? 1 : -1;
      return 0;
    });

    return list;
  }, [filteredRoles, sortConfig]);

  const totalPages = Math.max(1, Math.ceil(sortedRoles.length / rowsPerPage));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const startIndex = (currentPage - 1) * rowsPerPage;
  const paginatedRoles = sortedRoles.slice(startIndex, startIndex + rowsPerPage);

  if (!canViewRolePage && userRole?.trim()) {
    return (
      <p className="text-sm font-medium text-red-600">
        You do not have permission to view roles.
      </p>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-[#f8fafc] flex flex-col min-h-0 relative">
      {/* Header Area */}
      <div className="mb-3.5 sm:mb-6 flex items-center justify-between gap-2.5 shrink-0">
        <div>
          <h1 className="text-sm sm:text-base md:text-[18px] font-bold tracking-tight text-gray-900 leading-tight">
            Role Management
          </h1>
          <p className="mt-0.5 text-[10.5px] sm:text-[12px] text-gray-400 font-medium">
            Manage and configure system access roles
          </p>
        </div>

        <button
          disabled={!canAddRole}
          onClick={() => {
            if (!canAddRole) return;
            setRoleName("");
            setSelectedUserIds([]);
            resetPermissions();
            setShowRoleModal(true);
          }}
          className={`inline-flex h-[32px] sm:h-[38px] md:h-[44px] items-center gap-1.5 sm:gap-2.5 rounded-lg sm:rounded-[14px] px-2.5 sm:px-4 md:px-6 text-[11px] sm:text-[12px] md:text-[13px] font-bold text-white shadow-sm transition duration-200 shrink-0 ${canAddRole
              ? "bg-[#2563eb] hover:bg-[#1d4ed8] cursor-pointer"
              : "cursor-not-allowed bg-[#9fbde7] opacity-60"
            }`}
        >
          <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 md:w-[18px] md:h-[18px] text-white shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <circle cx="18" cy="18" r="4.5" fill="currentColor" stroke="none" />
            <path d="M18 16v4M16 18h4" stroke={canAddRole ? "#2563eb" : "#9fbde7"} strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <span>Add Role</span>
        </button>
      </div>

      {/* Search and Counts Row */}
      <div className="mb-3 sm:mb-4 rounded-xl sm:rounded-2xl border border-[#e2e8f0] bg-white p-2.5 sm:p-4 shadow-[0_2px_8px_rgba(15,23,42,0.02)] shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
          <div className="relative flex-1 w-full max-w-full sm:max-w-[620px]">
            <FiSearch className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px] sm:text-[16px] text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search roles by name or date..."
              className="h-[38px] sm:h-[42px] w-full rounded-lg sm:rounded-full border border-[#e2e8f0] bg-white pl-11 sm:pl-12 pr-4 text-[12px] sm:text-[13px] text-gray-900 placeholder-slate-400 outline-none transition focus:border-[#1a73e8]"
            />
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <span className="inline-flex h-[30px] sm:h-[40px] items-center rounded-full border border-[#dbeafe] bg-[#eff6ff] px-3 sm:px-5 text-[11px] sm:text-[12px] font-bold text-[#1a73e8] shrink-0">
              {sortedRoles.length} roles found
            </span>
          </div>
        </div>
      </div>

      {/* Roles List Table Card */}
      <div className="flex flex-col overflow-hidden rounded-xl sm:rounded-2xl border border-gray-100 bg-white shadow-[0_4px_20px_rgba(15,23,42,0.03)] flex-1">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <table className="w-full border-separate border-spacing-0 table-fixed sm:table-auto">
            <thead>
              <tr>
                <th className="hidden md:table-cell sticky top-0 z-20 border-b border-gray-100 bg-white px-6 py-4 text-left w-[10%] min-w-[70px]">
                  {renderHeaderCell("ID", "id")}
                </th>
                <th className="sticky top-0 z-20 border-b border-gray-100 bg-white px-3 sm:px-6 py-3 sm:py-4 text-left min-w-0 md:w-[35%]">
                  <div className="hidden md:block">
                    {renderHeaderCell("Role Name", "name")}
                  </div>
                  <div className="block md:hidden">
                    {renderHeaderCell("ROLE NAME", "name")}
                  </div>
                </th>
                <th className="hidden md:table-cell sticky top-0 z-20 border-b border-gray-100 bg-white px-6 py-4 text-left w-[20%] min-w-[130px]">
                  {renderHeaderCell("Created At", "created_at")}
                </th>
                <th className="hidden md:table-cell sticky top-0 z-20 border-b border-gray-100 bg-white px-6 py-4 text-left w-[25%] min-w-[200px]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a]">
                    Description
                  </span>
                </th>
                <th className="sticky top-0 z-20 border-b border-gray-100 bg-white px-3 sm:px-6 py-3 sm:py-4 text-right w-[80px] sm:w-[10%] shrink-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a]">
                    Actions
                  </span>
                </th>
              </tr>
            </thead>

            <tbody>
              {paginatedRoles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-[13px] text-gray-400">
                    No roles found
                  </td>
                </tr>
              ) : (
                paginatedRoles.map((role, index) => {
                  const isSuperAdminRole = (role.name || "").trim().toLowerCase() === "super admin";
                  const canEditThisRole = canEditRole && !isSuperAdminRole;
                  const canDeleteThisRole = canDeleteRole && !isSuperAdminRole;
                  const isNearBottom = paginatedRoles.length > 2 && index >= paginatedRoles.length - 2;

                  return (
                    <tr
                      key={role.id}
                      className={`align-middle hover:bg-gray-50/40 transition duration-150 ${activeDropdownRoleId === role.id ? "relative z-30" : ""
                        }`}
                    >
                      <td className="hidden md:table-cell border-b border-gray-100 px-6 py-4 w-[10%] min-w-[70px]">
                        <span className="text-[12px] font-bold text-[#1a73e8]">
                          {startIndex + index + 1}
                        </span>
                      </td>

                      <td className="border-b border-gray-100 px-3 sm:px-6 py-2.5 sm:py-4 min-w-0 max-w-0 md:w-[35%]">
                        <div className="min-w-0">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-[2px] text-[10px] font-bold uppercase leading-none tracking-[0.05em] cursor-pointer ${getRoleChipClass(role.name)}`}
                            onClick={() => setDetailsModalRole(role)}
                          >
                            {role.name}
                          </span>
                          <div className="mt-1.5 sm:mt-2 flex flex-wrap items-center gap-2 sm:gap-3 text-[10.5px] sm:text-[11px] text-gray-400 font-semibold">
                            <span className="inline-flex items-center gap-1">
                              <FiUsers className="text-[11px] sm:text-[12px]" />
                              {role.total_users} User{role.total_users === 1 ? "" : "s"}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <FiShield className="text-[11px] sm:text-[12px]" />
                              {role.total_permissions} Permission{role.total_permissions === 1 ? "" : "s"}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="hidden md:table-cell border-b border-gray-100 px-6 py-4 text-[12px] text-gray-500 font-medium w-[20%] min-w-[130px]">
                        {role.created_at ? new Date(role.created_at).toLocaleString() : "-"}
                      </td>

                      <td className="hidden md:table-cell border-b border-gray-100 px-6 py-4 text-[12px] text-gray-500 font-medium w-[25%] min-w-[200px] leading-relaxed">
                        {getRoleDescription(role.name)}
                      </td>

                      <td className={`border-b border-gray-100 px-2 sm:px-6 py-2.5 sm:py-4 text-right w-[80px] sm:w-[10%] relative ${activeDropdownRoleId === role.id ? "z-30" : ""
                        }`}>
                        <div className="flex items-center justify-end relative">
                          <button
                            type="button"
                            className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full hover:bg-slate-100 text-slate-500 transition duration-150 cursor-pointer border-none bg-transparent"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveDropdownRoleId(
                                activeDropdownRoleId === role.id ? null : role.id
                              );
                            }}
                          >
                            <FiMoreVertical className="text-[14px] sm:text-[16px]" />
                          </button>

                          {activeDropdownRoleId === role.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`absolute right-0 ${isNearBottom ? "bottom-full mb-1 origin-bottom-right" : "top-full mt-1 origin-top-right"
                                } z-[60] w-32 origin-top-right rounded-xl border border-gray-100 bg-white py-1 shadow-[0_10px_35px_rgba(15,23,42,0.18)]`}
                            >
                              <button
                                type="button"
                                disabled={!canEditThisRole}
                                title={!canEditThisRole ? "Super Admin role cannot be edited" : "Edit"}
                                className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-normal transition border-none bg-transparent ${canEditThisRole
                                    ? "text-gray-700 hover:bg-gray-50 cursor-pointer"
                                    : "cursor-not-allowed text-gray-300 opacity-50"
                                  }`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!canEditThisRole) return;
                                  setDeletingRole(null);
                                  setShowManageRoleModal(true);
                                  setSelectedRoleForEdit(role);
                                  setActiveDropdownRoleId(null);
                                }}
                              >
                                <FiEdit className="text-[13px] text-blue-500 animate-none shrink-0" />
                                Edit
                              </button>

                              <button
                                type="button"
                                className="flex md:hidden w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-normal transition border-none bg-transparent text-gray-700 hover:bg-gray-50 cursor-pointer"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailsModalRole(role);
                                  setActiveDropdownRoleId(null);
                                }}
                              >
                                <FiInfo className="text-[13px] text-indigo-500 animate-none shrink-0" />
                                Details
                              </button>

                              <button
                                type="button"
                                disabled={!canDeleteThisRole}
                                title={!canDeleteThisRole ? "Super Admin role cannot be deleted" : "Delete"}
                                className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-normal transition border-none bg-transparent ${canDeleteThisRole
                                    ? "text-[#dc2626] hover:bg-red-50/50 cursor-pointer"
                                    : "cursor-not-allowed text-gray-300 opacity-50"
                                  }`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!canDeleteThisRole) return;
                                  setDeletingRole(role);
                                  setShowDeleteModal(true);
                                  setActiveDropdownRoleId(null);
                                }}
                              >
                                <FiTrash2 className="text-[13px] animate-none shrink-0" />
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-gray-100 bg-white px-4 sm:px-6 py-3 sm:py-3.5 text-[12px] text-gray-500 shrink-0">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <div className="relative">
              <select
                value={rowsPerPage}
                onChange={(e) => {
                  setRowsPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="h-7 appearance-none rounded-lg border border-gray-200 bg-white pl-2 pr-6 text-[11px] text-gray-700 outline-none focus:border-[#1a73e8] cursor-pointer"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
              </select>
              <FiChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-400" />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[11px] font-medium text-gray-500">
              Page {currentPage} of {totalPages}
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                className={`h-7 rounded-lg border px-3 text-[11px] font-semibold transition ${currentPage === 1
                    ? "cursor-not-allowed border-gray-100 text-gray-300"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                  }`}
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
              >
                Prev
              </button>
              <button
                type="button"
                className={`h-7 rounded-lg border px-3 text-[11px] font-semibold transition ${currentPage === totalPages
                    ? "cursor-not-allowed border-gray-100 text-gray-300"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                  }`}
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modals and Drawers */}
      {showRoleModal && (
        <RoleModal
          setShowRoleModal={setShowRoleModal}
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
          roles={roles}
          role={selectedRoleForEdit}
          onClose={() => {
            setShowManageRoleModal(false);
            setSelectedRoleForEdit(null);
          }}
          fetchRoles={fetchRoles}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && deletingRole && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 mb-4 mx-auto">
              <FiTrash2 className="text-xl" />
            </div>
            <h3 className="text-center text-[16px] font-bold text-gray-900">Delete Role</h3>
            <p className="mt-2 text-center text-[12px] text-gray-500 leading-relaxed">
              Are you sure you want to delete the role <span className="font-bold text-gray-700">"{deletingRole.name}"</span>? This action cannot be undone.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeletingRole(null);
                }}
                className="flex-1 rounded-xl border border-gray-200 bg-white py-2.5 text-[12px] font-bold text-gray-700 hover:bg-gray-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteRole}
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-[12px] font-bold text-white hover:bg-red-700 transition cursor-pointer shadow-sm border-none"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🔹 Role Details Modal */}
      {detailsModalRole && (
        <div
          className="fixed inset-0 z-[100000] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailsModalRole(null)}
        >
          <div
            className="bg-white rounded-2xl p-5 shadow-2xl max-w-xs sm:max-w-sm w-full border border-gray-100 animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-sm shrink-0">
                  <FiShield className="text-[16px]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-gray-900 truncate" title={detailsModalRole.name}>
                    {detailsModalRole.name}
                  </h3>
                  <p className="text-[10.5px] text-gray-400 truncate">System Role</p>
                </div>
              </div>
              <button
                onClick={() => setDetailsModalRole(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors border-none bg-transparent cursor-pointer shrink-0"
              >
                <FiX size={16} />
              </button>
            </div>

            <div className="py-3.5 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Role ID</span>
                <span className="text-gray-800 font-semibold">#{detailsModalRole.id}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Role Name</span>
                <span className={`inline-flex rounded-full px-2.5 py-[2px] text-[10px] font-bold uppercase leading-none ${getRoleChipClass(detailsModalRole.name)}`}>
                  {detailsModalRole.name}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Assigned Users</span>
                <span className="text-gray-800 font-semibold">{detailsModalRole.total_users} Users</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Permissions</span>
                <span className="text-gray-800 font-semibold">{detailsModalRole.total_permissions} Allowed</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Created On</span>
                <span className="text-gray-800 font-semibold text-right">
                  {detailsModalRole.created_at
                    ? new Date(detailsModalRole.created_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })
                    : "--"}
                </span>
              </div>
              <div className="pt-1">
                <span className="text-gray-500 font-medium block mb-1">Description</span>
                <p className="text-gray-600 text-[11px] leading-relaxed bg-gray-50 p-2 rounded-lg m-0">
                  {getRoleDescription(detailsModalRole.name)}
                </p>
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2">
              {(() => {
                const isDetailsSuperAdmin = (detailsModalRole?.name || "").trim().toLowerCase() === "super admin";
                const canEditDetailsRole = canEditRole && !isDetailsSuperAdmin;
                return (
                  <button
                    disabled={!canEditDetailsRole}
                    onClick={() => {
                      if (!canEditDetailsRole) return;
                      const r = detailsModalRole;
                      setDetailsModalRole(null);
                      setDeletingRole(null);
                      setSelectedRoleForEdit(r);
                      setShowManageRoleModal(true);
                    }}
                    title={!canEditDetailsRole ? "Super Admin role cannot be edited" : "Edit Role"}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition border-none ${canEditDetailsRole
                        ? "bg-gray-100 hover:bg-gray-200 text-gray-700 cursor-pointer"
                        : "bg-gray-100 text-gray-400 cursor-not-allowed opacity-50"
                      }`}
                  >
                    Edit Role
                  </button>
                );
              })()}
              <button
                onClick={() => setDetailsModalRole(null)}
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

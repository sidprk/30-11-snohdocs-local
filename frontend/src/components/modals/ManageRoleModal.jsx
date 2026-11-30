import React, { useEffect, useMemo, useState } from "react";
import {
  FiX,
  FiRefreshCw,
  FiShield,
  FiSearch,
  FiCheckSquare,
  FiSquare,
  FiInfo,
} from "react-icons/fi";

const PERMISSION_META = {
  canViewGeneralPage: {
    title: "General Files & Documents",
    desc: "Access global company documents and general repository.",
    category: "General Access",
  },
  canViewUserMangPage: {
    title: "User Management Page",
    desc: "View and access the user management directory.",
    category: "User Management",
  },
  canAddUser: {
    title: "Add New Users",
    desc: "Create new user accounts in the organization.",
    category: "User Management",
  },
  canEditUser: {
    title: "Edit Users",
    desc: "Modify user profile info, assignments, and account status.",
    category: "User Management",
  },
  canDeleteUser: {
    title: "Delete Users",
    desc: "Delete or remove user accounts from the system.",
    category: "User Management",
  },
  canViewRoleMangPage: {
    title: "Role Management Page",
    desc: "View access control roles and permission configurations.",
    category: "Role Management",
  },
  canAddRole: {
    title: "Create Roles",
    desc: "Create and define new access roles.",
    category: "Role Management",
  },
  canEditRole: {
    title: "Edit Roles",
    desc: "Rename roles and modify allowed permissions.",
    category: "Role Management",
  },
  canDeleteRole: {
    title: "Delete Roles",
    desc: "Delete custom roles from the organization.",
    category: "Role Management",
  },
  canViewCopyrightPage: {
    title: "Copyright Settings",
    desc: "View and edit global copyright text across the app.",
    category: "System & Governance",
  },
  canViewSystemLogs: {
    title: "System Audit Logs",
    desc: "View security audit trails, user logins, and system events.",
    category: "System & Governance",
  },
  canManageApprovalPolicies: {
    title: "Approval Policies & Workflows",
    desc: "Create, edit and manage approval workflow rules.",
    category: "System & Governance",
  },
  canManageTemplates: {
    title: "Templates Management",
    desc: "Create, upload, organize and delete document templates.",
    category: "System & Governance",
  },
};

const ManageRoleModal = ({ onClose, role, fetchRoles, axiosInstance, toast, roles = [] }) => {
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [loadingPermissions, setLoadingPermissions] = useState(false);
  const [rolePermissions, setRolePermissions] = useState({});
  const [allPermissions, setAllPermissions] = useState([]);
  const [roleName, setRoleName] = useState("");
  const [permSearchQuery, setPermSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");

  const USER_PERMISSION_CODES = [
    "canAddUser",
    "canEditUser",
    "canDeleteUser",
  ];

  const ROLE_PERMISSION_CODES = [
    "canAddRole",
    "canEditRole",
    "canDeleteRole",
    "canAssignRolePermissions",
  ];

  useEffect(() => {
    if (!role) return;

    setSelectedRoleId(role.id);
    setRoleName(role.name || "");

    loadRolePermissions(role.id);
  }, [role]);

  useEffect(() => {
    const fetchAllPermissions = async () => {
      try {
        const res = await axiosInstance.get("/api/permissions/getAllPermission");
        setAllPermissions(res.data || []);
      } catch (err) {
        console.error("Error fetching all permissions:", err);
        toast.error("Error fetching permissions");
      }
    };

    fetchAllPermissions();
  }, [axiosInstance, toast]);

  const loadRolePermissions = async (roleId) => {
    setLoadingPermissions(true);

    try {
      const res = await axiosInstance.get(`/api/roles/${roleId}/permissions`);
      const perms = res.data?.permissions || [];

      const map = {};
      perms.forEach((p) => {
        map[p.code] = !!p.allow;
      });

      setRolePermissions(map);
    } catch (err) {
      toast.error("Error fetching role permissions");
    } finally {
      setLoadingPermissions(false);
    }
  };

  const handlePermissionToggle = (code) => {
    setRolePermissions((prev) => {
      const nextVal = !prev[code];
      const updated = {
        ...prev,
        [code]: nextVal,
      };

      if (code === "canViewUserMangPage" && !nextVal) {
        USER_PERMISSION_CODES.forEach((c) => {
          updated[c] = false;
        });
      }
      if (code === "canViewRoleMangPage" && !nextVal) {
        ROLE_PERMISSION_CODES.forEach((c) => {
          updated[c] = false;
        });
      }

      return updated;
    });
  };

  const activePermissionsCount = useMemo(() => {
    return Object.values(rolePermissions).filter(Boolean).length;
  }, [rolePermissions]);

  const categories = useMemo(() => {
    return ["All", "General Access", "User Management", "Role Management", "System & Governance"];
  }, []);

  const categoryCounts = useMemo(() => {
    const counts = { All: allPermissions.length };
    allPermissions.forEach((p) => {
      const meta = PERMISSION_META[p.code];
      const cat = meta?.category || "Other";
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return counts;
  }, [allPermissions]);

  const categorizedPermissions = useMemo(() => {
    const q = permSearchQuery.trim().toLowerCase();
    return allPermissions.filter((p) => {
      const meta = PERMISSION_META[p.code] || {
        title: p.code,
        desc: p.description || p.code,
        category: "Other Permissions",
      };

      if (activeCategory !== "All" && meta.category !== activeCategory) {
        return false;
      }

      if (!q) return true;
      return (
        meta.title.toLowerCase().includes(q) ||
        meta.desc.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q)
      );
    });
  }, [allPermissions, permSearchQuery, activeCategory]);

  const handleSelectAllFiltered = (selectAll) => {
    setRolePermissions((prev) => {
      const updated = { ...prev };
      categorizedPermissions.forEach((p) => {
        updated[p.code] = selectAll;
      });
      return updated;
    });
  };

  const handleSave = async () => {
    if (!role) return;

    if ((role.name || "").trim().toLowerCase() === "super admin") {
      toast.error("Super Admin role cannot be edited");
      return;
    }

    const trimmed = roleName.trim();
    if (!trimmed) {
      toast.warn("Please enter role name");
      return;
    }

    const isDuplicate = roles.some(
      (r) => String(r.id) !== String(role.id) && (r.name || "").trim().toLowerCase() === trimmed.toLowerCase()
    );

    if (isDuplicate) {
      toast.error(`Role "${trimmed}" already exists. Please enter a different name.`);
      return;
    }

    const permissionsPayload = Object.entries(rolePermissions).map(([code, allow]) => ({
      code,
      allow,
    }));

    try {
      await axiosInstance.put(`/api/roles/${role.id}/editRole`, {
        roleName: trimmed,
      });

      await axiosInstance.put(`/api/roles/${role.id}/permissions`, {
        permissions: permissionsPayload,
      });

      toast.success("Role updated successfully");
      await fetchRoles();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || "Error updating role");
    }
  };

  const onToggle = (e, code) => {
    e.stopPropagation();
    handlePermissionToggle(code);
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/60 backdrop-blur-[4px] p-2 sm:p-3 md:p-5 lg:p-8 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-full lg:max-w-[1240px] xl:max-w-[1280px] 2xl:max-w-[1340px] h-[98vh] sm:h-[96vh] md:h-[95vh] lg:h-[840px] max-h-[98vh] flex flex-col rounded-2xl sm:rounded-3xl bg-white shadow-[0_25px_70px_rgba(15,23,42,0.35)] relative overflow-hidden border border-slate-200/80 animate-in fade-in zoom-in-95 duration-200 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Block */}
        <div className="px-4 sm:px-6 lg:px-8 py-3 sm:py-4 md:py-4.5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 pr-2">
            <div className="w-9 h-9 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-xl sm:rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100 shadow-xs">
              <FiShield className="text-[19px] sm:text-[21px] md:text-[23px]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base md:text-lg font-bold text-slate-900 leading-tight truncate">
                Edit Role Configuration
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 font-medium mt-0.5 truncate">
                Update role identity and fine-tune feature privileges.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer border-none bg-transparent shrink-0"
            onClick={onClose}
          >
            <FiX className="text-[18px] sm:text-[20px]" />
          </button>
        </div>

        {/* Modal Main Body - Responsive 2 Columns */}
        <div className="flex-1 overflow-hidden flex flex-col lg:flex-row min-h-0 bg-slate-50/50">
          {/* Left Column on Desktop / Top Responsive Grid on Tablet */}
          <div className="w-full lg:w-[350px] xl:w-[380px] border-b lg:border-b-0 lg:border-r border-slate-200/80 p-3.5 sm:p-4 md:p-5 lg:p-6 overflow-y-auto bg-white shrink-0 max-h-[38vh] md:max-h-[220px] lg:max-h-none">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-3.5 sm:gap-4 lg:gap-5">
              <div>
                <label className="block text-[11px] sm:text-xs font-bold text-slate-800 mb-1 sm:mb-1.5 uppercase tracking-wider">
                  Role Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                  placeholder="e.g. Manager, Admin"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-xs text-slate-800 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 shadow-2xs"
                />
                <p className="text-[10px] sm:text-[10.5px] text-slate-400 mt-1 font-medium hidden sm:block">
                  Unique identifier for this access level across the app.
                </p>
              </div>

              {/* Quick Summary Card */}
              <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Configuration Summary
                </p>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span className="text-slate-500">Role ID:</span>
                  <span className="text-slate-900 font-bold">#{role?.id}</span>
                </div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span className="text-slate-500">Active Permissions:</span>
                  <span className="text-blue-600 font-bold">{activePermissionsCount} of {allPermissions.length}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Permissions Matrix */}
          <div className="flex-1 flex flex-col overflow-hidden p-3 sm:p-4 md:p-5 lg:p-6 bg-slate-50/30 min-h-0">
            {/* Top Control Section: Search Bar & Actions */}
            <div className="space-y-2.5 sm:space-y-3 shrink-0 mb-2.5 sm:mb-3 bg-white border border-slate-100 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 md:p-4 shadow-2xs">
              {/* Row 1: Search Bar & Quick Action Buttons */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="relative flex-1">
                  <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                  <input
                    type="text"
                    placeholder="Search permissions by name, code or description..."
                    value={permSearchQuery}
                    onChange={(e) => setPermSearchQuery(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-8 text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100 transition shadow-2xs"
                  />
                  {permSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setPermSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer bg-transparent border-none p-1"
                    >
                      <FiX size={13} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 justify-end">
                  <button
                    type="button"
                    onClick={() => handleSelectAllFiltered(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 bg-blue-50/70 border border-blue-200 px-3 py-2 rounded-xl hover:bg-blue-100/70 transition cursor-pointer shadow-2xs"
                  >
                    <FiCheckSquare size={13} /> Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectAllFiltered(false)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl hover:bg-slate-100 transition cursor-pointer shadow-2xs"
                  >
                    <FiSquare size={13} /> Clear All
                  </button>
                </div>
              </div>

              {/* Row 2: Category Filter Tabs - Smooth Horizontal Scroller */}
              <div className="flex items-center gap-2 overflow-x-auto flex-nowrap whitespace-nowrap scrollbar-thin scrollbar-thumb-slate-200 pb-1 pt-0.5 w-full min-w-0">
                {categories.map((cat) => {
                  const isActive = activeCategory === cat;
                  const count = categoryCounts[cat] || 0;

                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer border shrink-0 flex-shrink-0 ${
                        isActive
                          ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900"
                      }`}
                    >
                      <span>{cat}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                          isActive
                            ? "bg-slate-700 text-white"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Permissions List */}
            {loadingPermissions ? (
              <div className="py-16 sm:py-20 text-center text-xs text-slate-400">
                <FiRefreshCw className="mx-auto mb-3 h-6 w-6 animate-spin text-blue-500" />
                Loading permissions...
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto pr-0.5 sm:pr-1 min-h-0">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
                  {categorizedPermissions.map((p) => {
                    const isAllowed = !!rolePermissions[p.code];
                    const meta = PERMISSION_META[p.code] || {
                      title: p.code,
                      desc: p.description || p.code,
                      category: "General",
                    };

                    const isChild =
                      USER_PERMISSION_CODES.includes(p.code) ||
                      ROLE_PERMISSION_CODES.includes(p.code);

                    return (
                      <div
                        key={p.id || p.code}
                        onClick={(e) => onToggle(e, p.code)}
                        className={`group flex items-start justify-between p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border transition-all cursor-pointer ${
                          isAllowed
                            ? "bg-white border-blue-400 shadow-xs ring-1 ring-blue-100"
                            : "bg-white hover:bg-slate-50/80 border-slate-200/90 hover:border-slate-300"
                        } ${isChild ? "border-l-4 border-l-blue-500" : ""}`}
                      >
                        <div className="pr-2 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-xs sm:text-[13px] font-bold leading-tight ${
                                isAllowed ? "text-slate-900" : "text-slate-700"
                              }`}
                            >
                              {meta.title}
                            </span>
                            <span className="text-[9px] font-mono text-slate-400 bg-slate-100 px-1.5 py-0.2 rounded shrink-0">
                              {p.code}
                            </span>
                          </div>
                          <p className="text-[10.5px] sm:text-[11px] text-slate-500 font-normal mt-1 line-clamp-2 leading-relaxed">
                            {meta.desc}
                          </p>
                        </div>

                        {/* Toggle Switch */}
                        <div className="shrink-0 flex items-center ml-2 pt-0.5">
                          <div
                            className={`w-9 sm:w-10 h-5 sm:h-5.5 flex items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out ${
                              isAllowed ? "bg-blue-600" : "bg-slate-200"
                            }`}
                          >
                            <div
                              className={`bg-white w-4 sm:w-4.5 h-4 sm:h-4.5 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                                isAllowed ? "translate-x-4 sm:translate-x-4.5" : "translate-x-0"
                              }`}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {categorizedPermissions.length === 0 && (
                  <div className="py-10 sm:py-14 text-center rounded-xl sm:rounded-2xl border border-dashed border-slate-200 bg-white">
                    <FiInfo className="mx-auto text-slate-300 text-2xl mb-1.5" />
                    <p className="text-xs sm:text-sm font-semibold text-slate-700">
                      No permissions found matching your search
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Try clearing the search query or selecting a different category tab.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3.5 border-t border-slate-100 flex items-center justify-between gap-2.5 shrink-0 bg-white">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 min-w-0 truncate">
            <span className="hidden sm:inline">Configuring:</span>
            <span className="inline-flex items-center gap-1 font-bold text-slate-800 bg-slate-100 px-2 sm:px-2.5 py-0.5 rounded-md truncate max-w-[140px]">
              {roleName.trim() || "Untitled Role"}
            </span>
            <span>&bull;</span>
            <span className="text-blue-600 font-bold shrink-0">{activePermissionsCount} enabled</span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0 ml-auto">
            <button
              type="button"
              className="text-xs sm:text-[13px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer transition bg-transparent border-none px-3 py-1.5 sm:py-2"
              onClick={onClose}
            >
              Cancel
            </button>

            <button
              type="button"
              className="inline-flex h-9 sm:h-10 items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-700 px-5 sm:px-7 text-xs sm:text-[13px] font-bold text-white transition cursor-pointer shadow-sm border-none disabled:cursor-not-allowed disabled:bg-blue-300 active:scale-95"
              onClick={handleSave}
              disabled={!selectedRoleId || loadingPermissions}
            >
              Save Role
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ManageRoleModal;

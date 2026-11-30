import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  FiChevronDown,
  FiX,
  FiSearch,
  FiShield,
  FiUsers,
  FiCheck,
  FiCheckSquare,
  FiSquare,
  FiInfo,
  FiUserCheck,
  FiTrash2,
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

const RoleModal = ({
  setShowRoleModal,
  setRoleName,
  roleName,
  selectedUserIds,
  users,
  removeUserFromSelected,
  setShowUserDropdown,
  showUserDropdown,
  toggleUserSelection,
  handleSaveRole,
  permissions,
  permissionState,
  handlePermissionToggle,
}) => {
  const dropdownRef = useRef(null);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [userListTab, setUserListTab] = useState("all");
  const [permSearchQuery, setPermSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");
  const [showSelectedModalList, setShowSelectedModalList] = useState(false);

  const USER_PERMISSION_CODES = ["canAddUser", "canEditUser", "canDeleteUser"];
  const ROLE_PERMISSION_CODES = [
    "canAddRole",
    "canEditRole",
    "canDeleteRole",
    "canAssignRolePermissions",
  ];

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowUserDropdown(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [setShowUserDropdown]);

  useEffect(() => {
    if (!showUserDropdown) {
      setUserSearchQuery("");
      setUserListTab("all");
    }
  }, [showUserDropdown]);

  const selectedUsers = useMemo(
    () => users.filter((u) => selectedUserIds.includes(u.id)),
    [users, selectedUserIds]
  );

  const filteredUsers = useMemo(() => {
    const baseList = userListTab === "selected" ? selectedUsers : users;
    if (!userSearchQuery) return baseList;
    const query = userSearchQuery.toLowerCase();
    return baseList.filter((u) => {
      const fullName = `${u.firstname || ""} ${u.lastname || ""}`.trim().toLowerCase();
      const email = (u.email || "").toLowerCase();
      return fullName.includes(query) || email.includes(query);
    });
  }, [users, selectedUsers, userSearchQuery, userListTab]);

  const activePermissionsCount = useMemo(() => {
    return Object.values(permissionState).filter(Boolean).length;
  }, [permissionState]);

  const categories = useMemo(() => {
    return ["All", "General Access", "User Management", "Role Management", "System & Governance"];
  }, []);

  const categoryCounts = useMemo(() => {
    const counts = { All: permissions.length };
    permissions.forEach((p) => {
      const meta = PERMISSION_META[p.code];
      const cat = meta?.category || "Other";
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return counts;
  }, [permissions]);

  const categorizedPermissions = useMemo(() => {
    const q = permSearchQuery.trim().toLowerCase();
    return permissions.filter((p) => {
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
  }, [permissions, permSearchQuery, activeCategory]);

  const handleSelectAllFilteredPerms = (selectAll) => {
    categorizedPermissions.forEach((p) => {
      handlePermissionToggle(p.code, selectAll);
    });
  };

  const handleSelectAllFilteredUsers = (selectAll) => {
    if (selectAll) {
      filteredUsers.forEach((u) => {
        if (!selectedUserIds.includes(u.id)) {
          toggleUserSelection(u.id);
        }
      });
    } else {
      filteredUsers.forEach((u) => {
        if (selectedUserIds.includes(u.id)) {
          toggleUserSelection(u.id);
        }
      });
    }
  };

  const handleClearAllSelectedUsers = () => {
    selectedUsers.forEach((u) => {
      removeUserFromSelected(u.id);
    });
  };

  const onToggle = (e, code) => {
    e.stopPropagation();
    const current = !!permissionState[code];
    handlePermissionToggle(code, !current);
  };

  const getUserInitials = (u) => {
    const first = (u.firstname || "").trim();
    const last = (u.lastname || "").trim();
    if (first && last) return `${first[0]}${last[0]}`.toUpperCase();
    if (first) return first.slice(0, 2).toUpperCase();
    if (u.email) return u.email.slice(0, 2).toUpperCase();
    return "U";
  };

  const visibleSelectedChips = selectedUsers.slice(0, 2);
  const hiddenSelectedCount = selectedUsers.length - visibleSelectedChips.length;

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/60 backdrop-blur-[4px] p-2 sm:p-4 md:p-6 lg:p-8"
      onClick={() => {
        setShowRoleModal(false);
        setShowUserDropdown(false);
      }}
    >
      <div
        className="w-full max-w-[98vw] md:max-w-[96vw] lg:max-w-[1240px] xl:max-w-[1280px] 2xl:max-w-[1340px] h-[96vh] md:h-[92vh] lg:h-[820px] max-h-[96vh] flex flex-col rounded-2xl md:rounded-3xl bg-white shadow-[0_25px_70px_rgba(15,23,42,0.35)] relative overflow-hidden border border-slate-200/80 animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Block */}
        <div className="px-4 sm:px-6 md:px-7 lg:px-8 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 pr-2">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100 shadow-xs">
              <FiShield className="text-[20px] sm:text-[22px]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base md:text-lg lg:text-xl font-bold text-slate-900 leading-tight truncate">
                Create New Access Role
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 font-medium mt-0.5 truncate">
                Configure role identity, assign team members, and fine-tune feature permissions.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer border-none bg-transparent shrink-0"
            onClick={() => {
              setShowRoleModal(false);
              setShowUserDropdown(false);
            }}
          >
            <FiX className="text-[18px] sm:text-[20px]" />
          </button>
        </div>

        {/* Modal Main Body - Stacked on Mobile/Tablet (< lg), 2-Columns Side-by-Side on Desktop (lg:+) */}
        <div className="flex-1 overflow-hidden flex flex-col lg:flex-row min-h-0 bg-slate-50/50">
          {/* Top Section on Mobile/Tablet, Left Sidebar on Desktop */}
          <div className="w-full lg:w-[350px] xl:w-[380px] border-b lg:border-b-0 lg:border-r border-slate-200/80 p-3.5 sm:p-4 md:p-5 lg:p-6 overflow-y-auto bg-white shrink-0 max-h-[38vh] md:max-h-[220px] lg:max-h-none">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-3.5 sm:gap-4 lg:gap-5">
              {/* Left Grid Item on Tablet: Role Name & Summary */}
              <div className="space-y-3 sm:space-y-3.5">
                <div>
                  <label className="block text-[11px] sm:text-xs font-bold text-slate-800 mb-1.5 uppercase tracking-wider">
                    Role Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-xs text-slate-800 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 shadow-2xs"
                    placeholder="e.g. Finance Manager, QA Lead"
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    autoComplete="off"
                  />
                  <p className="text-[10px] sm:text-[10.5px] text-slate-400 mt-1 font-medium hidden sm:block">
                    Unique identifier for this access level.
                  </p>
                </div>

                {/* Quick Summary Card */}
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 sm:p-3 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Configuration Summary
                  </p>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span className="flex items-center gap-1.5 text-slate-500">
                      <FiUsers size={12} className="text-blue-500" /> Assigned Users:
                    </span>
                    <span className="text-slate-900 font-bold">{selectedUsers.length} Users</span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span className="flex items-center gap-1.5 text-slate-500">
                      <FiShield size={12} className="text-green-500" /> Active Permissions:
                    </span>
                    <span className="text-blue-600 font-bold">
                      {activePermissionsCount} of {permissions.length}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Grid Item on Tablet: Assign Users */}
              <div className="space-y-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] sm:text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Assign Users
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10.5px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                      {selectedUsers.length} Selected
                    </span>
                    {selectedUsers.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAllSelectedUsers}
                        className="text-[10px] font-bold text-red-500 hover:text-red-700 bg-red-50/80 hover:bg-red-100 px-2 py-0.5 rounded-full border border-red-100 transition cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div ref={dropdownRef} className="relative">
                {/* Trigger Box */}
                <div
                  className="flex min-h-[42px] cursor-pointer items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-800 transition hover:border-slate-300 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100 shadow-2xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowUserDropdown((prev) => !prev);
                  }}
                >
                  <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                    {visibleSelectedChips.length > 0 ? (
                      <>
                        {visibleSelectedChips.map((u) => (
                          <span
                            key={u.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/90 pl-1.5 pr-1.5 py-0.5 text-[11px] font-semibold text-blue-800 shadow-2xs shrink-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeUserFromSelected(u.id);
                            }}
                          >
                            <span className="w-3.5 h-3.5 rounded-full bg-blue-600 text-white text-[8.5px] font-bold flex items-center justify-center">
                              {getUserInitials(u)}
                            </span>
                            <span className="truncate max-w-[75px] md:max-w-[85px]">
                              {`${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email}
                            </span>
                            <span className="text-xs text-blue-400 hover:text-blue-900 font-bold leading-none cursor-pointer">
                              &times;
                            </span>
                          </span>
                        ))}

                        {hiddenSelectedCount > 0 && (
                          <span
                            className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-slate-700 hover:bg-slate-200 transition"
                            title="Click to view all selected users"
                          >
                            +{hiddenSelectedCount} more
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-[11px] text-slate-400 font-medium py-0.5 px-1 flex items-center gap-1.5 truncate">
                        <FiUsers className="text-slate-400 text-xs shrink-0" /> Search & select users ({users.length})...
                      </span>
                    )}
                  </div>

                  <FiChevronDown
                    className={`ml-1 text-slate-400 transition-transform duration-200 shrink-0 text-xs ${
                      showUserDropdown ? "rotate-180 text-blue-600" : "rotate-0"
                    }`}
                  />
                </div>

                {/* Dropdown Menu Popup */}
                {showUserDropdown && (
                  <div className="absolute left-0 right-0 top-full z-[1001] mt-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl animate-in fade-in slide-in-from-top-2 duration-150">
                    <div className="border-b border-slate-100 bg-slate-50/95 p-2.5 space-y-2">
                      <div className="relative">
                        <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
                        <input
                          type="text"
                          placeholder="Search users by name or email..."
                          value={userSearchQuery}
                          onChange={(e) => setUserSearchQuery(e.target.value)}
                          className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-200 shadow-2xs"
                          onClick={(e) => e.stopPropagation()}
                          autoFocus
                        />
                        {userSearchQuery && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setUserSearchQuery("");
                            }}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer bg-transparent border-none p-1"
                          >
                            <FiX size={13} />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1 pt-0.5">
                        <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setUserListTab("all");
                            }}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer border-none ${
                              userListTab === "all"
                                ? "bg-white text-slate-800 shadow-2xs"
                                : "bg-transparent text-slate-500 hover:text-slate-800"
                            }`}
                          >
                            All ({users.length})
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setUserListTab("selected");
                            }}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer border-none ${
                              userListTab === "selected"
                                ? "bg-white text-blue-700 shadow-2xs"
                                : "bg-transparent text-slate-500 hover:text-slate-800"
                            }`}
                          >
                            Selected ({selectedUsers.length})
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectAllFilteredUsers(true);
                            }}
                            className="text-[10px] font-bold text-blue-600 hover:underline bg-transparent border-none cursor-pointer"
                          >
                            Select All
                          </button>
                          <span className="text-slate-300">&bull;</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectAllFilteredUsers(false);
                            }}
                            className="text-[10px] font-bold text-slate-500 hover:text-slate-800 bg-transparent border-none cursor-pointer"
                          >
                            Deselect
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="max-h-52 overflow-y-auto py-1 divide-y divide-slate-50">
                      {filteredUsers.map((u) => {
                        const isSelected = selectedUserIds.includes(u.id);

                        return (
                          <div
                            key={u.id}
                            className={`flex cursor-pointer items-center justify-between px-3.5 py-2 text-xs transition ${
                              isSelected
                                ? "bg-blue-50/80 text-blue-900 font-medium"
                                : "bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                            onClick={() => toggleUserSelection(u.id)}
                          >
                            <div className="flex items-center gap-2 truncate mr-2">
                              <div
                                className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                                  isSelected
                                    ? "bg-blue-600 text-white shadow-xs"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {getUserInitials(u)}
                              </div>
                              <div className="truncate">
                                <p className="font-semibold text-xs leading-snug truncate text-slate-800">
                                  {`${u.firstname || ""} ${u.lastname || ""}`.trim() || "User"}
                                </p>
                                <p className="text-[10px] text-slate-400 truncate">{u.email}</p>
                              </div>
                            </div>
                            <span
                              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md border text-xs transition ${
                                isSelected
                                  ? "border-blue-600 bg-blue-600 text-white"
                                  : "border-slate-300 bg-white text-transparent"
                              }`}
                            >
                              <FiCheck size={11} />
                            </span>
                          </div>
                        );
                      })}

                      {filteredUsers.length === 0 && (
                        <div className="px-4 py-6 text-center text-xs text-slate-400">
                          {userListTab === "selected"
                            ? "No users currently selected."
                            : "No users found matching query."}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* View/Manage Selected Users Accordion */}
              {selectedUsers.length > 0 && (
                <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowSelectedModalList((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 bg-transparent border-none cursor-pointer p-0"
                  >
                    <FiUserCheck size={13} />
                    <span>
                      {showSelectedModalList ? "Hide List" : `View Selected (${selectedUsers.length})`}
                    </span>
                  </button>
                  <span className="text-[9.5px] text-slate-400">Click &times; to remove</span>
                </div>
              )}
            </div>

            {/* Selected Users Popup Drawer when toggled */}
            {selectedUsers.length > 0 && showSelectedModalList && (
              <div className="mt-2 max-h-36 overflow-y-auto space-y-1 p-2 bg-slate-50/90 rounded-xl border border-slate-200">
                {selectedUsers.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between px-2 py-1 bg-white rounded-lg border border-slate-100 shadow-2xs text-xs"
                  >
                    <div className="flex items-center gap-1.5 truncate mr-2">
                      <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[8px] font-bold flex items-center justify-center shrink-0">
                        {getUserInitials(u)}
                      </span>
                      <span className="font-semibold text-slate-800 truncate text-[11px]">
                        {`${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeUserFromSelected(u.id)}
                      className="text-slate-400 hover:text-red-600 p-0.5 cursor-pointer bg-transparent border-none"
                      title="Remove user"
                    >
                      <FiTrash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Bottom/Right Column: Permissions Matrix */}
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
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-8 text-xs sm:text-[13px] text-slate-800 placeholder-slate-400 outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100 transition shadow-2xs"
                  />
                  {permSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setPermSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer bg-transparent border-none p-1"
                    >
                      <FiX size={14} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 justify-end">
                  <button
                    type="button"
                    onClick={() => handleSelectAllFilteredPerms(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 bg-blue-50/70 border border-blue-200 px-3 py-2 rounded-xl hover:bg-blue-100/70 transition cursor-pointer shadow-2xs"
                  >
                    <FiCheckSquare size={14} /> Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectAllFilteredPerms(false)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl hover:bg-slate-100 transition cursor-pointer shadow-2xs"
                  >
                    <FiSquare size={14} /> Clear All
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
            <div className="flex-1 overflow-y-auto pr-0.5 sm:pr-1 min-h-0">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
                {categorizedPermissions.map((p) => {
                  const isAllowed = !!permissionState[p.code];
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
                      className={`group flex items-start justify-between p-3.5 sm:p-4 rounded-xl sm:rounded-2xl border transition-all cursor-pointer ${
                        isAllowed
                          ? "bg-white border-blue-400 shadow-xs ring-1 ring-blue-100"
                          : "bg-white hover:bg-slate-50/80 border-slate-200/90 hover:border-slate-300"
                      } ${isChild ? "border-l-4 border-l-blue-500" : ""}`}
                    >
                      <div className="pr-2.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-xs sm:text-[13px] md:text-[13.5px] font-bold leading-tight ${
                              isAllowed ? "text-slate-900" : "text-slate-700"
                            }`}
                          >
                            {meta.title}
                          </span>
                          <span className="text-[9.5px] sm:text-[10px] font-mono text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                            {p.code}
                          </span>
                        </div>
                        <p className="text-[11px] sm:text-[11.5px] text-slate-500 font-normal mt-1 line-clamp-2 leading-relaxed">
                          {meta.desc}
                        </p>
                      </div>

                      {/* Toggle Switch */}
                      <div className="shrink-0 flex items-center ml-2 pt-0.5">
                        <div
                          className={`w-10 sm:w-11 h-5.5 sm:h-6 flex items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out ${
                            isAllowed ? "bg-blue-600" : "bg-slate-200"
                          }`}
                        >
                          <div
                            className={`bg-white w-4.5 sm:w-5 h-4.5 sm:h-5 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                              isAllowed ? "translate-x-4.5 sm:translate-x-5" : "translate-x-0"
                            }`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {categorizedPermissions.length === 0 && (
                <div className="py-12 text-center rounded-xl sm:rounded-2xl border border-dashed border-slate-200 bg-white">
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
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-6 md:px-7 lg:px-8 py-3 sm:py-3.5 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 min-w-0 truncate">
            <span className="hidden sm:inline">Configuring:</span>
            <span className="inline-flex items-center gap-1 font-bold text-slate-800 bg-slate-100 px-2.5 py-0.5 rounded-md truncate max-w-[140px]">
              {roleName.trim() || "Untitled Role"}
            </span>
            <span>&bull;</span>
            <span className="text-blue-600 font-bold shrink-0">{activePermissionsCount} enabled</span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 ml-auto">
            <button
              type="button"
              className="text-xs sm:text-[13px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer transition bg-transparent border-none px-3.5 py-2"
              onClick={() => {
                setShowRoleModal(false);
                setShowUserDropdown(false);
              }}
            >
              Cancel
            </button>

            <button
              type="button"
              className="inline-flex h-9 sm:h-10 items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-700 px-5 sm:px-7 text-xs sm:text-[13px] font-bold text-white transition cursor-pointer shadow-sm border-none active:scale-95"
              onClick={handleSaveRole}
            >
              Save Role
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default RoleModal;

import React, { useEffect, useMemo, useState, useRef } from "react";
import { toast as toastifyToast } from "react-toastify";
import {
  Search,
  Plus,
  Users,
  Trash2,
  X,
  Check,
  ChevronDown,
  UserPlus,
  Sliders,
  ArrowUpDown,
  Activity,
  ArrowLeft,
  RefreshCw,
  Clock,
  Eye,
  Share2,
  FileText,
  Folder,
  Download,
  Upload,
  UserCheck,
  UserMinus,
  FileEdit,
  User,
  Filter,
  Layers,
  ChevronRight,
  MoreVertical,
} from "lucide-react";

// Helper for avatar colors
const getAvatarColor = (name = "") => {
  const colors = [
    "bg-emerald-600 text-white",
    "bg-blue-600 text-white",
    "bg-indigo-600 text-white",
    "bg-violet-600 text-white",
    "bg-amber-600 text-white",
    "bg-rose-600 text-white",
    "bg-teal-600 text-white",
    "bg-cyan-600 text-white",
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
};

// Helper for initials
const getInitial = (text = "") => text.trim().charAt(0).toUpperCase() || "U";

// Helper to format raw descriptions (e.g. (+0 / -1)) into clean human-readable text
const formatLogDescription = (desc = "") => {
  if (!desc) return "";
  const match = desc.match(/\(\s*\+(\d+)\s*\/\s*-(\d+)\s*\)/);
  if (match) {
    const added = parseInt(match[1], 10);
    const removed = parseInt(match[2], 10);
    const prefix = desc.replace(/\(\s*\+(\d+)\s*\/\s*-(\d+)\s*\)/, "").trim();
    if (added > 0 && removed === 0) {
      return `${prefix} (Added ${added} member${added > 1 ? "s" : ""})`;
    } else if (removed > 0 && added === 0) {
      return `${prefix} (Removed ${removed} member${removed > 1 ? "s" : ""})`;
    } else if (added > 0 && removed > 0) {
      return `${prefix} (${added} added, ${removed} removed)`;
    }
    return prefix;
  }
  return desc;
};

// Member Chips with Click Dropdown Popover
function MemberChips({ chipNames, groupId, isNearBottom = false }) {
  const [showAllPopover, setShowAllPopover] = useState(false);
  const popoverRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setShowAllPopover(false);
      }
    };
    if (showAllPopover) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("touchstart", handleOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [showAllPopover]);

  if (!chipNames || chipNames.length === 0) {
    return <span className="text-[10.5px] sm:text-[11px] text-gray-400 font-medium">No members assigned yet</span>;
  }

  const visibleChips = chipNames.slice(0, 2);
  const remainingChips = chipNames.slice(2);

  return (
    <div className="flex flex-wrap items-center gap-1.5 relative" onClick={(e) => e.stopPropagation()}>
      {visibleChips.map((name, idx) => (
        <span
          key={`${groupId}-${idx}`}
          className="inline-flex items-center gap-1.5 bg-[#eff6ff] rounded-full px-2.5 py-0.5 border border-blue-100/70 text-[10px] font-bold text-blue-700 max-w-[140px] shadow-2xs"
        >
          <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-white text-[8px] font-extrabold uppercase text-blue-600 border border-blue-200/50 shrink-0">
            {getInitial(name)}
          </span>
          <span className="truncate">{name}</span>
        </span>
      ))}

      {remainingChips.length > 0 && (
        <div className="relative inline-block" ref={popoverRef}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowAllPopover(!showAllPopover);
            }}
            className={`inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-[10px] font-bold transition-all cursor-pointer border active:scale-95 shadow-2xs ${
              showAllPopover
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-600 border-slate-200/70"
            }`}
            title="Click to view all members"
          >
            +{remainingChips.length} more
          </button>

          {showAllPopover && (
            <div
              onClick={(e) => e.stopPropagation()}
              className={`absolute ${
                isNearBottom ? "bottom-full mb-1.5" : "top-full mt-1.5"
              } left-0 z-50 bg-white border border-gray-200 rounded-2xl shadow-xl p-2 w-52 max-w-[85vw] max-h-48 overflow-y-auto animate-in fade-in zoom-in-95 duration-100`}
            >
              <div className="text-[9.5px] font-bold text-gray-400 uppercase tracking-wider mb-1 px-1.5 border-b border-gray-100 pb-1 flex items-center justify-between">
                <span>All Members ({chipNames.length})</span>
                <button
                  type="button"
                  onClick={() => setShowAllPopover(false)}
                  className="text-gray-400 hover:text-gray-600 p-0.5 border-none bg-transparent cursor-pointer"
                >
                  <X size={10} />
                </button>
              </div>
              <div className="space-y-0.5">
                {chipNames.map((name, idx) => (
                  <div key={idx} className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-50 text-[11px] font-semibold text-gray-700">
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-blue-50 text-[8px] font-extrabold uppercase text-blue-600 border border-blue-100 shrink-0">
                      {getInitial(name)}
                    </span>
                    <span className="truncate">{name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Scalable Sub-Header Member Selector for Groups with 100+ Members
function DetailMemberFilterBar({
  groupMembers,
  selectedUserFilter,
  setSelectedUserFilter,
}) {
  const [showMorePopover, setShowMorePopover] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const popoverRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setShowMorePopover(false);
      }
    };
    if (showMorePopover) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("touchstart", handleOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [showMorePopover]);

  const visibleLimit = 4;
  const visibleMembers = groupMembers.slice(0, visibleLimit);
  const remainingCount = groupMembers.length - visibleLimit;

  const filteredPopoverMembers = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase();
    if (!q) return groupMembers;
    return groupMembers.filter((m) => {
      const name = (m.display_name || `${m.firstname || ""} ${m.lastname || ""}`).toLowerCase();
      const email = (m.email || "").toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  }, [groupMembers, memberSearchQuery]);

  const selectedMemberObj = useMemo(() => {
    if (selectedUserFilter === "all") return null;
    return groupMembers.find(
      (m) =>
        (m.id && String(m.id) === String(selectedUserFilter)) ||
        (m.email && m.email.toLowerCase() === selectedUserFilter.toLowerCase()) ||
        (m.display_name && m.display_name.toLowerCase() === selectedUserFilter.toLowerCase())
    );
  }, [groupMembers, selectedUserFilter]);

  return (
    <div className="bg-white border-b border-gray-200 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 overflow-x-auto no-scrollbar shrink-0">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mr-1 flex items-center gap-1">
          <Users size={12} /> Filter by Member:
        </span>

        {/* "All" Member Filter Pill */}
        <button
          type="button"
          onClick={() => setSelectedUserFilter("all")}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer border ${
            selectedUserFilter === "all"
              ? "bg-blue-600 text-white border-blue-600 shadow-xs"
              : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/80"
          }`}
        >
          All Members ({groupMembers.length})
        </button>

        {/* Selected Member Highlight Chip (if selected user is outside visible 4) */}
        {selectedMemberObj && (
          <div className="inline-flex items-center gap-1.5 bg-blue-50 border border-blue-200 text-blue-700 rounded-full px-3 py-1 text-xs font-bold shadow-2xs">
            <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[8.5px] font-extrabold uppercase">
              {getInitial(selectedMemberObj.display_name || selectedMemberObj.email)}
            </span>
            <span className="truncate max-w-[140px]">
              {selectedMemberObj.display_name || selectedMemberObj.email}
            </span>
            <button
              type="button"
              onClick={() => setSelectedUserFilter("all")}
              className="text-blue-500 hover:text-blue-800 p-0.5 border-none bg-transparent cursor-pointer flex items-center"
              title="Clear user filter"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* First 4 Quick Member Chips */}
        {visibleMembers.map((m) => {
          const name = m.display_name || `${m.firstname || ""} ${m.lastname || ""}`.trim() || m.email || "Member";
          const isSelected =
            selectedUserFilter !== "all" &&
            ((m.id && String(m.id) === String(selectedUserFilter)) ||
              (m.email && m.email.toLowerCase() === selectedUserFilter.toLowerCase()) ||
              (name && name.toLowerCase() === selectedUserFilter.toLowerCase()));

          // If this member is already highlighted above, avoid repeating
          if (isSelected && selectedMemberObj) return null;

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedUserFilter(isSelected ? "all" : (m.email || name))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition cursor-pointer border ${
                isSelected
                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                  : "bg-white hover:bg-blue-50 text-gray-700 border-gray-200"
              }`}
              title={`Filter activities by ${name}`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[8.5px] font-extrabold uppercase ${
                  isSelected ? "bg-white text-blue-600" : "bg-blue-50 text-blue-600 border border-blue-100"
                }`}
              >
                {getInitial(name)}
              </span>
              <span className="truncate max-w-[120px]">{name}</span>
            </button>
          );
        })}

        {/* "+N more members" Searchable Popover Dropdown (Handles 100+ Members Seamlessly) */}
        {groupMembers.length > visibleLimit && (
          <div className="relative inline-block" ref={popoverRef}>
            <button
              type="button"
              onClick={() => setShowMorePopover(!showMorePopover)}
              className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white hover:bg-slate-50 px-3 py-1 text-xs font-bold text-gray-700 shadow-2xs transition cursor-pointer active:scale-95"
            >
              <span>+{remainingCount} more Members</span>
              <ChevronDown size={13} className="text-gray-400" />
            </button>

            {showMorePopover && (
              <div className="absolute left-0 top-full mt-1.5 z-50 bg-white border border-gray-200 rounded-2xl shadow-2xl p-2.5 w-72 max-w-[90vw] animate-in fade-in zoom-in-95 duration-150">
                {/* Search Input within Popover */}
                <div className="relative mb-2">
                  <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder={`Search in ${groupMembers.length} members...`}
                    value={memberSearchQuery}
                    onChange={(e) => setMemberSearchQuery(e.target.value)}
                    autoFocus
                    className="h-8 w-full rounded-xl border border-gray-200 bg-slate-50/70 pl-8 pr-7 text-xs text-gray-800 placeholder-gray-400 outline-none focus:border-blue-500 focus:bg-white transition"
                  />
                  {memberSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setMemberSearchQuery("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 border-none bg-transparent cursor-pointer"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>

                {/* Scrollable Member List */}
                <div className="max-h-60 overflow-y-auto space-y-0.5 divide-y divide-slate-100">
                  {filteredPopoverMembers.length === 0 ? (
                    <div className="py-4 text-center text-xs text-gray-400 font-medium">
                      No matching members found
                    </div>
                  ) : (
                    filteredPopoverMembers.map((m) => {
                      const name = m.display_name || `${m.firstname || ""} ${m.lastname || ""}`.trim() || m.email || "Member";
                      const isSelected =
                        selectedUserFilter !== "all" &&
                        ((m.id && String(m.id) === String(selectedUserFilter)) ||
                          (m.email && m.email.toLowerCase() === selectedUserFilter.toLowerCase()) ||
                          (name && name.toLowerCase() === selectedUserFilter.toLowerCase()));

                      return (
                        <div
                          key={m.id}
                          onClick={() => {
                            setSelectedUserFilter(m.email || name);
                            setShowMorePopover(false);
                            setMemberSearchQuery("");
                          }}
                          className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl cursor-pointer transition text-xs ${
                            isSelected ? "bg-blue-50 text-blue-700 font-bold" : "hover:bg-slate-50 text-gray-700"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 pr-2">
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-50 text-blue-600 font-bold text-[9px] uppercase shrink-0 border border-blue-100">
                              {getInitial(name)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate leading-tight font-semibold">{name}</p>
                              <p className="text-[10px] text-gray-400 truncate">{m.email || "-"}</p>
                            </div>
                          </div>
                          {isSelected && <Check size={13} className="text-blue-600 shrink-0" />}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const Groups = ({ axiosInstance, toast }) => {
  // Main Groups State
  const [groups, setGroups] = useState([]);
  const [newGroup, setNewGroup] = useState("");
  const [users, setUsers] = useState([]);
  const [sortDirection, setSortDirection] = useState("newest");
  const [groupSearchQuery, setGroupSearchQuery] = useState("");
  const [openMenuGroupId, setOpenMenuGroupId] = useState(null);
  const [createLoading, setCreateLoading] = useState(false);

  // Manage Modal State (Original Modal)
  const [showManageModal, setShowManageModal] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [memberSearch, setMemberSearch] = useState("");

  // Second Section State (Group Activities & Detail View)
  const [activeGroupSection, setActiveGroupSection] = useState(null);
  const [activityLogs, setActivityLogs] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [selectedUserFilter, setSelectedUserFilter] = useState("all");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("all");
  const [activitySearchQuery, setActivitySearchQuery] = useState("");

  // Close 3-dots action menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!e.target.closest(".action-menu-container")) {
        setOpenMenuGroupId(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  const token = localStorage.getItem("token");
  const notify = toast || toastifyToast;
  const loggedInUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
      return {};
    }
  }, []);

  const isSameId = (a, b) => String(a) === String(b);

  const getDisplayName = (u) =>
    `${u?.firstname || ""} ${u?.lastname || ""}`.trim() || u?.email || "User";

  useEffect(() => {
    fetchGroups();
    fetchUsers();
  }, []);

  const fetchGroups = async (targetActiveId = null) => {
    try {
      const res = await axiosInstance.get("/api/groups/my", {
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = (res.data || []).map((g) => ({
        ...g,
        members: g.members || [],
        memberNames: g.memberNames || [],
        memberDetails: g.memberDetails || [],
      }));
      setGroups(data);

      setActiveGroupSection((prev) => {
        const checkId = targetActiveId || prev?.id;
        if (!checkId) return null;
        const current = data.find((item) => isSameId(item.id, checkId));
        return current || prev;
      });
    } catch (err) {
      console.error("Error fetching teams:", err);
    }
  };

  const fetchUsers = async () => {
    try {
      const res = await axiosInstance.get("/api/users/all", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setUsers(res.data || []);
    } catch (err) {
      console.error("Error fetching users:", err);
    }
  };

  const createGroup = async () => {
    const trimmed = newGroup.trim();
    if (!trimmed) {
      if (notify) notify.warn("Please enter a team name");
      return;
    }

    setCreateLoading(true);
    try {
      await axiosInstance.post(
        "/api/groups/create",
        { name: trimmed },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setNewGroup("");
      if (notify) notify.success("Team created successfully");
      fetchGroups();
    } catch (error) {
      console.error("Error creating team:", error);
      if (notify) notify.error(error.response?.data?.message || "Error creating team");
    } finally {
      setCreateLoading(false);
    }
  };

  const deleteGroup = async (groupId) => {
    if (!window.confirm("Are you sure you want to delete this team?")) return;

    try {
      await axiosInstance.delete(`/api/groups/${groupId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (notify) notify.success("Team deleted successfully");
      if (activeGroupSection && isSameId(activeGroupSection.id, groupId)) {
        setActiveGroupSection(null);
      }
      fetchGroups();
    } catch (error) {
      console.error("Error deleting team:", error);
      if (notify) notify.error(error.response?.data?.message || "Error deleting team");
    }
  };

  // Manage Modal Handlers
  const openManageModal = (group, e) => {
    if (e) e.stopPropagation();
    setSelectedGroup(group);
    setSelectedUsers(group.members || []);
    setMemberSearch("");
    setShowManageModal(true);
  };

  const closeManageModal = () => {
    setShowManageModal(false);
    setSelectedGroup(null);
    setMemberSearch("");
  };

  const addMembers = async () => {
    if (!selectedGroup) return;
    const targetGroupId = selectedGroup.id;

    try {
      await axiosInstance.post(
        `/api/groups/${targetGroupId}/add-members`,
        { userIds: selectedUsers },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setShowManageModal(false);
      setSelectedGroup(null);
      setMemberSearch("");
      if (notify) notify.success("Team members updated successfully");
      await fetchGroups(targetGroupId);
      if (activeGroupSection && isSameId(activeGroupSection.id, targetGroupId)) {
        fetchActivityLogs(targetGroupId);
      }
    } catch (error) {
      console.error("Error updating members:", error);
      if (notify) notify.error(error.response?.data?.message || "Error updating members");
    }
  };

  const addUserToSelection = (userId) => {
    setSelectedUsers((prev) => (prev.some((id) => isSameId(id, userId)) ? prev : [...prev, userId]));
  };

  const removeUserFromSelection = (userId) => {
    setSelectedUsers((prev) => prev.filter((id) => !isSameId(id, userId)));
  };

  const selectedMemberDetails = useMemo(
    () =>
      selectedUsers
        .map((id) => users.find((u) => isSameId(u.id, id)))
        .filter(Boolean),
    [selectedUsers, users]
  );

  const suggestedMembers = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (selectedUsers.some((id) => isSameId(id, u.id))) return false;
      if (!query) return true;
      const name = getDisplayName(u).toLowerCase();
      const email = (u.email || "").toLowerCase();
      return name.includes(query) || email.includes(query);
    });
  }, [users, selectedUsers, memberSearch]);

  // Second Section: Open Activity View for a Specific Group
  const openGroupSection = (group) => {
    setActiveGroupSection(group);
    setSelectedUserFilter("all");
    setSelectedCategoryFilter("all");
    setActivitySearchQuery("");
    fetchActivityLogs(group.id);
  };

  const fetchActivityLogs = async (groupId) => {
    if (!groupId) return;
    setActivityLoading(true);
    try {
      const res = await axiosInstance.get(`/api/groups/${groupId}/activity-logs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setActivityLogs(res.data?.logs || []);
    } catch (error) {
      console.error("Error fetching team activity logs:", error);
      if (notify) notify.error(error.response?.data?.message || "Error fetching team activity logs");
      setActivityLogs([]);
    } finally {
      setActivityLoading(false);
    }
  };

  // Filtered Activity Logs for the Group Section
  const filteredActivityLogs = useMemo(() => {
    let list = activityLogs;
    if (selectedCategoryFilter !== "all") {
      if (selectedCategoryFilter === "shares") {
        list = list.filter((item) => {
          const act = (item.action || "").toUpperCase();
          const cat = (item.category || "").toLowerCase();
          const desc = (item.description || "").toLowerCase();
          return cat === "shares" || act.includes("SHARE") || desc.includes("shared");
        });
      } else if (selectedCategoryFilter === "views") {
        list = list.filter((item) => {
          const act = (item.action || "").toUpperCase();
          const cat = (item.category || "").toLowerCase();
          const desc = (item.description || "").toLowerCase();
          return cat === "views" || act === "VIEW" || desc.includes("viewed") || desc.includes("opened");
        });
      } else if (selectedCategoryFilter === "delete") {
        list = list.filter((item) => {
          const act = (item.action || "").toUpperCase();
          const cat = (item.category || "").toLowerCase();
          const desc = (item.description || "").toLowerCase();
          return cat === "delete" || act.includes("DELETE") || desc.includes("deleted") || desc.includes("delete") || desc.includes("recycle") || desc.includes("trash");
        });
      } else if (selectedCategoryFilter === "downloads") {
        list = list.filter((item) => {
          const act = (item.action || "").toUpperCase();
          const cat = (item.category || "").toLowerCase();
          const desc = (item.description || "").toLowerCase();
          return cat === "downloads" || act.includes("DOWNLOAD") || desc.includes("downloaded");
        });
      } else {
        list = list.filter((item) => item.category === selectedCategoryFilter);
      }
    }
    if (selectedUserFilter !== "all") {
      const filterLower = selectedUserFilter.toLowerCase();
      list = list.filter((item) => {
        const matchesId = item.actor_id && isSameId(item.actor_id, selectedUserFilter);
        const matchesEmail = item.actor_email && item.actor_email.toLowerCase() === filterLower;
        const matchesName = item.actor_name && item.actor_name.toLowerCase() === filterLower;
        return matchesId || matchesEmail || matchesName;
      });
    }
    if (activitySearchQuery.trim()) {
      const q = activitySearchQuery.trim().toLowerCase();
      list = list.filter(
        (item) =>
          (item.actor_name || "").toLowerCase().includes(q) ||
          (item.actor_email || "").toLowerCase().includes(q) ||
          (item.description || "").toLowerCase().includes(q) ||
          (item.entity_name || "").toLowerCase().includes(q) ||
          (item.action || "").toLowerCase().includes(q)
      );
    }
    return list;
  }, [activityLogs, selectedCategoryFilter, selectedUserFilter, activitySearchQuery]);

  // Format Timeline Date
  const formatTimelineDate = (dateString) => {
    if (!dateString) return { date: "Today", time: "" };
    const date = new Date(dateString);
    const dateStr = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const timeStr = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
    return { date: dateStr, time: timeStr };
  };

  // Activity Node Icon & Colors - Accurate Action Labels & Colors
  const getActivityMeta = (log) => {
    const act = (log.action || "").toUpperCase();
    const cat = (log.category || "").toLowerCase();
    const desc = (log.description || "").toLowerCase();

    // 1. Share
    if (cat === "shares" || act.includes("SHARE") || desc.includes("shared")) {
      const isOutsider = desc.includes("external") || desc.includes("public");
      return {
        icon: Share2,
        bgColor: "bg-amber-50 text-amber-600 border-amber-200",
        badgeBg: "bg-amber-100/80 text-amber-800",
        label: isOutsider ? "Shared with Outsider" : "Shared",
      };
    }

    // 2. View
    if (cat === "views" || act === "VIEW" || desc.includes("viewed") || desc.includes("opened")) {
      return {
        icon: Eye,
        bgColor: "bg-emerald-50 text-emerald-600 border-emerald-200",
        badgeBg: "bg-emerald-100/80 text-emerald-800",
        label: "Viewed",
      };
    }

    // 3. Delete
    if (cat === "delete" || act.includes("DELETE") || desc.includes("deleted") || desc.includes("delete") || desc.includes("recycle") || desc.includes("trash")) {
      return {
        icon: Trash2,
        bgColor: "bg-rose-50 text-rose-600 border-rose-200",
        badgeBg: "bg-rose-100/80 text-rose-800",
        label: "Deleted",
      };
    }

    // 4. Download
    if (cat === "downloads" || act.includes("DOWNLOAD") || desc.includes("downloaded")) {
      return {
        icon: Download,
        bgColor: "bg-teal-50 text-teal-600 border-teal-200",
        badgeBg: "bg-teal-100/80 text-teal-800",
        label: "Downloaded",
      };
    }

    // Member Removed
    if (act === "MEMBER_REMOVE" || (desc.includes("removed") && !desc.includes("added"))) {
      return {
        icon: UserMinus,
        bgColor: "bg-rose-50 text-rose-600 border-rose-200",
        badgeBg: "bg-rose-100/80 text-rose-800",
        label: "Member Removed",
      };
    }

    // Member Added
    if (act === "MEMBER_ADD" || (desc.includes("added") && !desc.includes("removed"))) {
      return {
        icon: UserCheck,
        bgColor: "bg-purple-50 text-purple-600 border-purple-200",
        badgeBg: "bg-purple-100/80 text-purple-800",
        label: "Member Added",
      };
    }

    // Team Updates
    if (act === "MEMBER_UPDATE" || (cat === "team" && act === "UPDATE") || desc.includes("updated members")) {
      return {
        icon: UserPlus,
        bgColor: "bg-indigo-50 text-indigo-600 border-indigo-200",
        badgeBg: "bg-indigo-100/80 text-indigo-800",
        label: "Team Updated",
      };
    }

    // Team Created
    if (act.includes("CREATE") && cat === "team") {
      return {
        icon: Plus,
        bgColor: "bg-indigo-50 text-indigo-600 border-indigo-200",
        badgeBg: "bg-indigo-100/80 text-indigo-800",
        label: "Team Created",
      };
    }

    // File Uploads
    if (act.includes("UPLOAD") || (act === "CREATE" && cat === "files") || desc.includes("uploaded")) {
      return {
        icon: Upload,
        bgColor: "bg-blue-50 text-blue-600 border-blue-200",
        badgeBg: "bg-blue-100/80 text-blue-800",
        label: "Uploaded",
      };
    }

    return {
      icon: FileEdit,
      bgColor: "bg-slate-50 text-slate-600 border-slate-200",
      badgeBg: "bg-slate-100 text-slate-800",
      label: "Updated",
    };
  };

  // Export CSV
  const exportActivityReport = () => {
    if (!filteredActivityLogs || filteredActivityLogs.length === 0) {
      if (notify) notify.info("No activity logs to export");
      return;
    }
    const headers = ["Timestamp", "User", "Email", "Category", "Action", "Entity", "Description"];
    const rows = filteredActivityLogs.map((l) => [
      new Date(l.created_at).toLocaleString(),
      `"${(l.actor_name || "").replace(/"/g, '""')}"`,
      `"${(l.actor_email || "").replace(/"/g, '""')}"`,
      l.category || "",
      l.action || "",
      `"${(l.entity_name || "").replace(/"/g, '""')}"`,
      `"${(formatLogDescription(l.description) || "").replace(/"/g, '""')}"`,
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${activeGroupSection?.name || "Team"}_Activity_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredSortedGroups = useMemo(() => {
    let list = groups;
    if (groupSearchQuery.trim()) {
      const q = groupSearchQuery.trim().toLowerCase();
      list = list.filter((g) => {
        const nameMatch = (g?.name || "").toLowerCase().includes(q);
        const creatorMatch = (g?.creator_name || "").toLowerCase().includes(q);
        const memberMatch = (g?.memberNames || []).some((m) =>
          (m || "").toLowerCase().includes(q)
        );
        return nameMatch || creatorMatch || memberMatch;
      });
    }
    if (sortDirection === "newest") {
      return list;
    }
    return [...list].sort((a, b) => {
      const nameA = (a?.name || "").toLowerCase();
      const nameB = (b?.name || "").toLowerCase();
      const compare = nameA.localeCompare(nameB);
      return sortDirection === "asc" ? compare : -compare;
    });
  }, [groups, groupSearchQuery, sortDirection]);

  // Active group members for detail view
  const activeMembers = useMemo(() => {
    if (!activeGroupSection) return [];
    return (activeGroupSection.memberDetails || []).length > 0
      ? activeGroupSection.memberDetails
      : (activeGroupSection.members || []).map((id) => users.find((u) => isSameId(u.id, id))).filter(Boolean);
  }, [activeGroupSection, users]);

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col bg-[#F8FAFC] overflow-hidden font-sans box-border relative">
      {/* ========================================================================= */}
      {/* VIEW A: SECOND SECTION - GROUP DETAIL & TEAM AUDIT ACTIVITIES VIEW       */}
      {/* ========================================================================= */}
      {activeGroupSection ? (
        <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">
          {/* Top Header / Nav Bar */}
          <div className="bg-white border-b border-gray-200 px-4 sm:px-6 pt-3 pb-3.5 flex flex-col gap-2 shrink-0 shadow-2xs">
            {/* Top Navigation Row: Back Arrow */}
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setActiveGroupSection(null)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-blue-600 transition cursor-pointer border-none bg-transparent p-0 group"
                title="Back to all teams"
              >
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-gray-200 bg-slate-50 text-gray-600 group-hover:bg-blue-50 group-hover:border-blue-200 group-hover:text-blue-600 transition shadow-2xs">
                  <ArrowLeft size={13} />
                </span>
                <span className="text-[11px] font-bold text-gray-500 group-hover:text-blue-600">Back to Teams</span>
              </button>
            </div>

            {/* Team Details & Actions Row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 border border-blue-100/80 shadow-2xs">
                  <Users size={18} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-base sm:text-lg font-bold text-gray-900 truncate leading-tight">
                      {activeGroupSection.name}
                    </h2>
                    <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[10.5px] font-bold text-blue-600 border border-blue-100">
                      {activeMembers.length} {activeMembers.length === 1 ? "Member" : "Members"}
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-gray-400 font-medium truncate mt-0.5">
                    Team activities, member actions & file audit logs
                  </p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                <button
                  type="button"
                  onClick={(e) => openManageModal(activeGroupSection, e)}
                  className="inline-flex h-[32px] sm:h-[34px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 sm:px-3.5 text-xs font-semibold text-gray-800 hover:bg-slate-50 transition cursor-pointer shadow-xs active:scale-95"
                >
                  <UserPlus size={13} className="text-gray-700" />
                  Manage Members
                </button>

                <button
                  type="button"
                  onClick={exportActivityReport}
                  className="inline-flex h-[32px] sm:h-[34px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 sm:px-3.5 text-xs font-semibold text-gray-800 hover:bg-slate-50 transition cursor-pointer shadow-xs active:scale-95"
                  title="Export filtered logs as CSV"
                >
                  <Download size={13} className="text-gray-600" />
                  Export
                </button>
              </div>
            </div>
          </div>

          {/* Sub-Header: Scalable Member Filter (Handles 100+ Members with Popover & Search) */}
          <DetailMemberFilterBar
            groupMembers={activeMembers}
            selectedUserFilter={selectedUserFilter}
            setSelectedUserFilter={setSelectedUserFilter}
          />

          {/* Main Content Area: Activity Filters & Timeline */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-4 max-w-5xl w-full mx-auto">
            {/* Controls Bar: Search & Category Dropdowns */}
            <div className="bg-white rounded-2xl border border-gray-200 p-3 sm:p-4 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              {/* Search Input */}
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 size-[14px]" />
                <input
                  type="text"
                  placeholder="Search actions, files, or user names in this team..."
                  value={activitySearchQuery}
                  onChange={(e) => setActivitySearchQuery(e.target.value)}
                  className="h-[36px] w-full rounded-xl border border-gray-200 bg-slate-50/60 pl-10 pr-8 text-xs sm:text-[12.5px] text-gray-800 placeholder-gray-400 outline-none focus:border-blue-500 focus:bg-white transition"
                />
                {activitySearchQuery && (
                  <button
                    type="button"
                    onClick={() => setActivitySearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 border-none bg-transparent cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Category Filter Dropdown */}
              <div className="flex items-center gap-2">
                <div className="relative">
                  <select
                    value={selectedCategoryFilter}
                    onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                    className="h-[36px] appearance-none rounded-xl border border-gray-200 bg-white pl-3.5 pr-8 text-xs font-semibold text-gray-700 outline-none cursor-pointer hover:border-gray-300 shadow-2xs"
                  >
                    <option value="all">All Activities</option>
                    <option value="shares">Share</option>
                    <option value="views">View</option>
                    <option value="delete">Delete</option>
                    <option value="downloads">Download</option>
                  </select>
                  <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                </div>

                {/* Refresh Button */}
                <button
                  type="button"
                  onClick={() => fetchActivityLogs(activeGroupSection.id)}
                  title="Refresh team activity logs"
                  className="h-[36px] w-[36px] rounded-xl border border-gray-200 bg-white flex items-center justify-center text-gray-500 hover:text-blue-600 hover:bg-slate-50 transition cursor-pointer shadow-2xs shrink-0"
                >
                  <RefreshCw size={14} className={activityLoading ? "animate-spin text-blue-600" : ""} />
                </button>
              </div>
            </div>

            {/* Activity Timeline List */}
            <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-6 shadow-xs min-h-[320px]">
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <Activity size={16} className="text-blue-600" />
                  <h3 className="text-xs sm:text-[13.5px] font-bold text-gray-900">
                    Activity Timeline ({filteredActivityLogs.length})
                  </h3>
                </div>
                {selectedUserFilter !== "all" && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-100 flex items-center gap-1.5">
                      User: {selectedUserFilter}
                      <button
                        type="button"
                        onClick={() => setSelectedUserFilter("all")}
                        className="text-blue-400 hover:text-blue-700 cursor-pointer border-none bg-transparent p-0"
                        title="Clear user filter"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  </div>
                )}
              </div>

              {activityLoading ? (
                <div className="py-20 flex flex-col items-center justify-center space-y-3 text-center">
                  <RefreshCw size={24} className="animate-spin text-blue-600" />
                  <p className="text-xs font-semibold text-gray-500">Loading team activities...</p>
                </div>
              ) : filteredActivityLogs.length === 0 ? (
                <div className="py-16 text-center rounded-xl border border-dashed border-gray-200 bg-slate-50/50 p-6">
                  <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400 mb-2">
                    <Activity size={18} />
                  </div>
                  <p className="text-xs sm:text-[13px] font-bold text-gray-700">No activities recorded</p>
                  <p className="text-[11px] text-gray-400 mt-0.5 max-w-sm mx-auto">
                    {selectedUserFilter !== "all"
                      ? `No activities found for member "${selectedUserFilter}".`
                      : "Actions performed by members on team-shared files & folders will appear here."}
                  </p>
                </div>
              ) : (
                <div className="relative pl-2 sm:pl-4">
                  {/* Vertical Timeline Tree */}
                  <div className="space-y-5 sm:space-y-6 relative">
                    {/* Vertical Connector Line */}
                    <div className="absolute left-[70px] sm:left-[85px] top-3 bottom-3 w-[2px] bg-slate-200 z-0" />

                    {filteredActivityLogs.map((log) => {
                      const { date, time } = formatTimelineDate(log.created_at);
                      const meta = getActivityMeta(log);
                      const NodeIcon = meta.icon;
                      const isYou =
                        (loggedInUser.id && log.actor_id && isSameId(log.actor_id, loggedInUser.id)) ||
                        (loggedInUser.email && log.actor_email && log.actor_email.toLowerCase() === loggedInUser.email.toLowerCase());

                      const cleanDesc = formatLogDescription(log.description);

                      return (
                        <div key={log.id} className="flex items-start gap-3 sm:gap-5 relative z-10 group">
                          {/* Timestamp Column */}
                          <div className="w-[60px] sm:w-[72px] text-right shrink-0 pt-0.5">
                            <div className="text-xs sm:text-[12.5px] font-bold text-gray-800 leading-tight">
                              {date}
                            </div>
                            <div className="text-[10px] sm:text-[10.5px] font-medium text-gray-400 mt-0.5">
                              {time}
                            </div>
                          </div>

                          {/* Node Icon on Connector */}
                          <div
                            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full border flex items-center justify-center shrink-0 bg-white shadow-xs transition group-hover:scale-105 ${meta.bgColor}`}
                          >
                            <NodeIcon size={14} />
                          </div>

                          {/* Content Card */}
                          <div className="flex items-start gap-2.5 sm:gap-3 flex-1 min-w-0 pt-0.5 bg-slate-50/50 hover:bg-slate-50 p-2.5 sm:p-3 rounded-xl border border-gray-200/70 transition">
                            <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center font-bold text-xs uppercase shrink-0 ${getAvatarColor(log.actor_name || "User")}`}>
                              {getInitial(log.actor_name || "U")}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs sm:text-[13px] font-bold text-blue-600">
                                  {isYou ? "You" : log.actor_name || "User"}
                                </span>
                                {log.actor_email && (
                                  <span className="text-[10px] text-gray-400 truncate max-w-[150px]">
                                    ({log.actor_email})
                                  </span>
                                )}
                                <span className={`px-2 py-[2px] rounded-full text-[9px] font-bold uppercase tracking-wider ${meta.badgeBg}`}>
                                  {meta.label}
                                </span>
                              </div>

                              <p className="mt-1 text-xs sm:text-[12.5px] text-gray-700 font-medium leading-relaxed break-words">
                                {cleanDesc}
                              </p>

                              {log.entity_name && log.entity_name !== "document" && log.entity_name !== "file" && (
                                <div className="mt-1 flex items-center gap-1 text-[10.5px] text-gray-500 font-semibold">
                                  {log.entity_type === "folder" ? (
                                    <Folder size={11} className="text-amber-500" />
                                  ) : (
                                    <FileText size={11} className="text-blue-500" />
                                  )}
                                  <span className="truncate max-w-[280px]">{log.entity_name}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ========================================================================= */
        /* VIEW B: MAIN VIEW - 2-COLUMN LAYOUT (TABLE 8-COL + CREATE CARD 4-COL)     */
        /* ========================================================================= */
        <div className="flex-1 min-h-0 w-full flex flex-col p-3 sm:p-5 md:p-6 lg:p-[24px] overflow-hidden">
          {/* Header Area */}
          <div className="mb-4 sm:mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">          
              <h1 className="text-base sm:text-lg md:text-[18px] font-bold tracking-tight text-gray-900 leading-tight truncate">Teams</h1>
              <p className="mt-1 text-xs sm:text-[12px] font-medium text-gray-500 truncate">
                Manage access levels, organize employees, and collaborate across files.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold text-gray-600 bg-white px-3 py-1.5 rounded-full border border-gray-200 shadow-2xs flex items-center gap-1.5">
                <Users size={13} className="text-blue-600" />
                <span className="font-bold text-gray-900">{groups.length}</span> Total {groups.length === 1 ? "Team" : "Teams"}
              </span>
            </div>
          </div>

          {/* Main 2-Column Content Area (Fixed layout, no full body scroll) */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 lg:items-stretch overflow-hidden">
            
            {/* ================================================================= */}
            {/* LEFT 8 COLUMNS: ALL TEAMS DATA TABLE (Scrollable inside table)    */}
            {/* ================================================================= */}
            <div className="col-span-12 lg:col-span-8 flex flex-col h-full max-h-full min-h-0 overflow-hidden">
              <div className="bg-white rounded-2xl border border-gray-200/90 shadow-xs flex flex-col h-full max-h-full min-h-0 overflow-hidden">
                {/* Table Toolbar */}
                <div className="p-3 sm:p-3.5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white shrink-0">
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 border border-blue-100/80 shadow-2xs shrink-0">
                      <Users size={15} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs sm:text-sm font-bold text-gray-900 leading-tight">Active Teams</h3>
                        <span className="inline-flex items-center justify-center rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-600 border border-blue-100/70">
                          {filteredSortedGroups.length}
                        </span>
                      </div>
                      <p className="text-[10.5px] sm:text-[11px] text-gray-400 font-medium">Click any row to view member activities & audit logs</p>
                    </div>
                  </div>

                  {/* Controls: Wider Search & Icon-Only Sort (Refresh removed) */}
                  <div className="flex items-center gap-2 flex-1 sm:max-w-lg md:max-w-xl justify-end">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 size-[14px]" />
                      <input
                        type="text"
                        placeholder="Search teams by name, creator, or member..."
                        value={groupSearchQuery}
                        onChange={(e) => setGroupSearchQuery(e.target.value)}
                        className="h-[38px] w-full rounded-xl border border-gray-200 bg-slate-50/70 pl-9 pr-8 text-xs sm:text-[13px] text-gray-800 placeholder-gray-400 outline-none focus:border-blue-500 focus:bg-white transition shadow-2xs"
                      />
                      {groupSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setGroupSearchQuery("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 border-none bg-transparent cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>

                    {/* Icon-Only Sort Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setSortDirection((prev) => {
                          if (prev === "newest") return "asc";
                          if (prev === "asc") return "desc";
                          return "newest";
                        });
                      }}
                      title={`Sort teams (${sortDirection === "newest" ? "Default: Newest" : sortDirection === "asc" ? "Name: A to Z" : "Name: Z to A"})`}
                      className={`h-[38px] w-[38px] rounded-xl border flex items-center justify-center transition cursor-pointer shadow-2xs shrink-0 active:scale-95 ${
                        sortDirection !== "newest"
                          ? "bg-blue-50 text-blue-600 border-blue-200"
                          : "bg-white hover:bg-slate-50 text-gray-600 hover:text-gray-900 border-gray-200"
                      }`}
                    >
                      <ArrowUpDown size={15} />
                    </button>
                  </div>
                </div>

                {/* Table Component with its own scroll container */}
                <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
                  <table className="w-full text-left border-collapse table-auto">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-gray-200/80 shadow-2xs">
                      <tr className="text-[10.5px] font-bold uppercase tracking-wider text-gray-400">
                        <th className="py-3 px-4 sm:px-6 w-full text-left bg-slate-50">Team & Members</th>
                        <th className="py-3 px-2 sm:px-3 w-36 whitespace-nowrap text-left bg-slate-50">Created At</th>
                        <th className="py-3 pr-4 sm:pr-6 pl-1 w-12 text-center whitespace-nowrap bg-slate-50"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100/90 text-xs text-gray-700">
                      {filteredSortedGroups.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-16 text-center text-gray-400">
                            <div className="flex flex-col items-center justify-center gap-2">
                              <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-1">
                                <Users size={18} />
                              </div>
                              <p className="font-semibold text-xs text-gray-600">
                                {groupSearchQuery ? "No teams match your search" : "No teams found"}
                              </p>
                              <p className="text-[11px] text-gray-400 max-w-xs mx-auto">
                                {groupSearchQuery
                                  ? "Try adjusting your search keywords"
                                  : "Create your first team using the form on the right"}
                              </p>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        filteredSortedGroups.map((g, idx) => {
                          const membersCount = Array.isArray(g.members) ? g.members.length : 0;
                          const chipNames =
                            g.memberNames?.length > 0
                              ? g.memberNames
                              : (g.memberDetails || [])
                                  .map((m) => m.display_name || `${m.firstname || ""} ${m.lastname || ""}`.trim())
                                  .filter(Boolean);

                          const isMenuOpen = openMenuGroupId === g.id;
                          const isLastRow = idx === filteredSortedGroups.length - 1;
                          const isNearBottom = isLastRow || (filteredSortedGroups.length >= 3 && idx >= filteredSortedGroups.length - 2);

                          return (
                            <tr
                              key={g.id}
                              onClick={() => openGroupSection(g)}
                              className="hover:bg-blue-50/25 transition-colors cursor-pointer group"
                            >
                              {/* Team Name, Created By, Total Count, and Members Underneath */}
                              <td className="py-4 sm:py-4.5 px-4 sm:px-6">
                                <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
                                  <div className="h-10 w-10 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0 group-hover:bg-blue-600 group-hover:text-white transition shadow-2xs font-bold text-sm uppercase mt-0.5">
                                    {getInitial(g.name)}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    {/* Line 1: Team Name + Total Count */}
                                    <div className="flex items-center gap-2.5 flex-wrap">
                                      <span className="font-bold text-gray-900 group-hover:text-blue-600 transition text-xs sm:text-[13.5px] truncate">
                                        {g.name}
                                      </span>
                                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#eff6ff] text-[10px] font-bold text-blue-600 border border-blue-100/70 shadow-2xs">
                                        <Users size={10} className="text-blue-500" />
                                        {membersCount} {membersCount === 1 ? "Member" : "Members"}
                                      </span>
                                    </div>

                                    {/* Line 2: Created by Yogesh */}
                                    <p className="text-[11.5px] text-gray-400 font-medium mt-1">
                                      Created by: <span className="font-semibold text-gray-700">{g.creator_name || "Admin"}</span>
                                    </p>

                                    {/* Line 3 (Underneath): Users (2 and +N more...) */}
                                    <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
                                      <MemberChips chipNames={chipNames} groupId={g.id} isNearBottom={isNearBottom} />
                                    </div>
                                  </div>
                                </div>
                              </td>

                              {/* Created At Column - Only date width */}
                              <td className="py-4 sm:py-4.5 px-2 sm:px-3 w-36 whitespace-nowrap text-gray-500 text-xs">
                                <div className="flex items-center gap-1.5 text-gray-500">
                                  <Clock size={12} className="text-gray-400 shrink-0" />
                                  <span className="font-medium">
                                    {g.created_at
                                      ? new Date(g.created_at).toLocaleDateString("en-US", {
                                          month: "short",
                                          day: "numeric",
                                          year: "numeric",
                                        })
                                      : "Recent"}
                                  </span>
                                </div>
                              </td>

                              {/* 3-Dots Action Dropdown Column - Close to Created At */}
                              <td className="py-4 sm:py-4.5 pr-4 sm:pr-6 pl-1 w-12 text-center whitespace-nowrap relative" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-block relative action-menu-container">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenMenuGroupId(isMenuOpen ? null : g.id);
                                    }}
                                    className={`h-8 w-8 rounded-xl flex items-center justify-center transition cursor-pointer border ${
                                      isMenuOpen
                                        ? "bg-blue-50 text-blue-600 border-blue-200 shadow-2xs"
                                        : "bg-white text-gray-400 hover:text-gray-700 hover:bg-slate-100 border-transparent hover:border-gray-200"
                                    }`}
                                    title="Team options"
                                  >
                                    <MoreVertical size={16} />
                                  </button>

                                  {/* Dropdown Popover */}
                                  {isMenuOpen && (
                                    <div
                                      className={`absolute right-0 ${
                                        isNearBottom ? "bottom-full mb-1.5" : "top-full mt-1.5"
                                      } z-40 w-44 rounded-2xl bg-white p-1.5 shadow-xl border border-gray-200 text-left animate-in fade-in zoom-in-95 duration-100`}
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-wider text-gray-400 border-b border-gray-100 mb-1">
                                        Actions
                                      </div>

                                      {/* Action 1: View Activity */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenuGroupId(null);
                                          openGroupSection(g);
                                        }}
                                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-blue-50 hover:text-blue-600 rounded-xl transition cursor-pointer border-none bg-transparent"
                                      >
                                        <Activity size={13} className="text-blue-600 shrink-0" />
                                        <span>Activity Logs</span>
                                      </button>

                                      {/* Action 2: Manage Members */}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          setOpenMenuGroupId(null);
                                          openManageModal(g, e);
                                        }}
                                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-slate-50 hover:text-gray-900 rounded-xl transition cursor-pointer border-none bg-transparent"
                                      >
                                        <UserPlus size={13} className="text-gray-600 shrink-0" />
                                        <span>Manage Members</span>
                                      </button>

                                      <div className="my-1 border-t border-gray-100" />

                                      {/* Action 3: Delete Team */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenuGroupId(null);
                                          deleteGroup(g.id);
                                        }}
                                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer border-none bg-transparent"
                                      >
                                        <Trash2 size={13} className="text-red-500 shrink-0" />
                                        <span>Delete Team</span>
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
              </div>
            </div>

              {/* ================================================================= */}
              {/* RIGHT 4 COLUMNS: CREATE NEW TEAM CARD FORM                        */}
              {/* ================================================================= */}
              <div className="col-span-12 lg:col-span-4 flex flex-col gap-4 min-w-0 lg:self-start lg:sticky lg:top-0">
                <div className="bg-white rounded-2xl border border-gray-200/90 shadow-xs p-4 sm:p-5 flex flex-col gap-4">
                  {/* Card Header */}
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-100/80 flex items-center justify-center text-blue-600 shrink-0 shadow-2xs">
                      <Plus size={18} strokeWidth={2.5} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-bold text-gray-900 leading-tight">Create New Team</h3>
                      <p className="text-[11px] text-gray-400 font-medium mt-0.5">
                        Create a team to organize users and collaborate
                      </p>
                    </div>
                  </div>

                  {/* Form Container */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      createGroup();
                    }}
                    className="flex flex-col gap-3.5"
                  >
                    {/* Team Name Input */}
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase tracking-wider text-gray-500 mb-1.5">
                        Team Name <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <Users className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 size-[14px]" />
                        <input
                          type="text"
                          placeholder="e.g. Operations, Legal, Finance..."
                          value={newGroup}
                          onChange={(e) => setNewGroup(e.target.value)}
                          className="h-[38px] w-full rounded-xl border border-gray-200 bg-slate-50/50 pl-9 pr-3.5 text-xs text-gray-800 placeholder-gray-400 outline-none focus:border-blue-500 focus:bg-white transition shadow-2xs"
                        />
                      </div>
                    </div>

                    {/* Submit Button */}
                    <button
                      type="submit"
                      disabled={createLoading || !newGroup.trim()}
                      className={`w-full inline-flex h-[38px] items-center justify-center gap-2 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer border-none ${
                        createLoading || !newGroup.trim()
                          ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                          : "bg-blue-600 hover:bg-blue-700 text-white active:scale-95"
                      }`}
                    >
                      {createLoading ? (
                        <>
                          <RefreshCw size={13} className="animate-spin" />
                          <span>Creating Team...</span>
                        </>
                      ) : (
                        <>
                          <Plus size={14} strokeWidth={2.5} />
                          <span>Create Team</span>
                        </>
                      )}
                    </button>
                  </form>

                  {/* Info Tip Callout */}
                  <div className="rounded-xl bg-blue-50/60 border border-blue-100/70 p-2.5 text-[11px] text-blue-900 leading-relaxed flex items-start gap-2">
                    <span className="text-blue-600 font-bold shrink-0">💡</span>
                    <p className="text-gray-600">
                      Once created, you can assign and manage members anytime via <strong>Manage Members</strong> in the 3-dots menu.
                    </p>
                  </div>
                </div>
              </div>

            </div>
          </div>
      )}

      {/* ========================================================================= */}
      {/* MANAGE MEMBERS MODAL (Globally rendered, opens from any view instantly!)   */}
      {/* ========================================================================= */}
      {showManageModal && selectedGroup && (
        <div 
          className="fixed inset-0 z-[999] bg-[#0f172a]/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150" 
          onClick={closeManageModal}
        >
          <div
            className="bg-white rounded-2xl sm:rounded-[24px] p-4 sm:p-6 shadow-2xl w-full max-w-[480px] max-h-[92vh] border border-gray-200 relative flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="mb-4 sm:mb-5 flex items-start justify-between shrink-0">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#eff6ff] text-[#2563eb] flex items-center justify-center shrink-0 border border-blue-100/50 shadow-xs">
                  <Users size={16} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[14px] sm:text-[16px] font-bold text-gray-900 leading-tight truncate">Manage Teams</h3>
                  <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-[12px] text-gray-400 font-medium truncate">
                    Assign permissions for{" "}
                    <span className="font-semibold text-gray-700">{selectedGroup.name}</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 flex items-center justify-center cursor-pointer transition border-none bg-transparent shrink-0"
                onClick={closeManageModal}
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Scrollable Content Area */}
            <div className="flex-1 overflow-y-auto pr-0.5 space-y-4">
              {/* Current Members Section */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <h4 className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Current Members
                  </h4>
                  <span className="inline-flex items-center rounded-full bg-[#eff6ff] px-2 py-[2px] text-[10px] font-bold text-[#2563eb]">
                    {selectedUsers.length} Selected
                  </span>
                </div>

                {/* Selected Members Container Box */}
                <div className="rounded-xl sm:rounded-[20px] border border-gray-200 bg-slate-50/50 p-3 sm:p-4 flex flex-col gap-2.5 sm:gap-3">
                  <div className="flex flex-wrap gap-1.5 sm:gap-2 max-h-[110px] sm:max-h-[120px] overflow-y-auto">
                    {selectedMemberDetails.map((u) => (
                      <span
                        key={u.id}
                        className="inline-flex items-center gap-1.5 bg-white border border-gray-200 rounded-xl px-2.5 sm:px-3 py-1 sm:py-1.5 shadow-xs text-[11px] sm:text-[12px] font-bold text-gray-800 max-w-[160px] sm:max-w-none"
                      >
                        <span className="w-4.5 h-4.5 sm:w-5 sm:h-5 rounded-full bg-slate-100 flex items-center justify-center text-[8.5px] sm:text-[9px] font-bold text-gray-600 uppercase shrink-0 border border-gray-200/50">
                          {getInitial(getDisplayName(u))}
                        </span>
                        <span className="truncate">{getDisplayName(u)}</span>
                        <button
                          type="button"
                          className="text-gray-400 hover:text-red-500 cursor-pointer border-none bg-transparent p-0 flex items-center justify-center shrink-0"
                          onClick={() => removeUserFromSelection(u.id)}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}

                    {selectedMemberDetails.length === 0 && (
                      <span className="text-[11px] sm:text-[11.5px] text-gray-400 font-medium py-1">No members selected</span>
                    )}
                  </div>

                  {/* Internal Search Box */}
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 size-[14px]" />
                    <input
                      type="text"
                      placeholder="Search by name or email..."
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      className="h-[36px] sm:h-[38px] w-full rounded-xl border border-gray-200/80 bg-white pl-10 pr-10 text-[11.5px] sm:text-[12px] text-gray-800 placeholder-gray-400 outline-none focus:border-blue-500 transition-all box-border shadow-2xs"
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 text-gray-300">
                      {memberSearch && (
                        <X size={13} className="cursor-pointer hover:text-gray-500 shrink-0" onClick={() => setMemberSearch("")} />
                      )}
                      <span className="text-gray-200 text-[10px]">|</span>
                      <ChevronDown size={13} className="shrink-0" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Suggested Members Section */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <h4 className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Suggested Members
                  </h4>
                  <p className="text-[10px] sm:text-[10.5px] text-gray-400 font-medium">Quick add from directory</p>
                </div>

                {/* Suggested List Container Card */}
                <div className="rounded-xl sm:rounded-[20px] border border-gray-200 bg-white overflow-hidden">
                  <div className="grid grid-cols-[1fr_auto] bg-slate-50/50 px-3.5 sm:px-4 py-2 text-[9px] font-bold uppercase tracking-wider text-gray-400 border-b border-gray-100">
                    <span>Member</span>
                    <span className="pr-2">Action</span>
                  </div>

                  <div className="max-h-[150px] sm:max-h-[160px] overflow-y-auto divide-y divide-slate-100">
                    {suggestedMembers.length === 0 ? (
                      <div className="px-4 py-6 sm:py-8 text-center text-xs text-gray-400 font-medium">
                        No matching users found
                      </div>
                    ) : (
                      suggestedMembers.map((u) => (
                        <div
                          key={u.id}
                          className="grid grid-cols-[1fr_auto] items-center px-3.5 sm:px-4 py-2.5 sm:py-3 hover:bg-slate-50/50 transition"
                        >
                          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 pr-2">
                            <span className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full bg-slate-100 text-[10px] sm:text-[11px] font-bold uppercase text-gray-600 border border-gray-200/50 shrink-0">
                              {getInitial(getDisplayName(u))}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs sm:text-[12.5px] font-bold text-gray-900 leading-tight">
                                {getDisplayName(u)}
                              </p>
                              <p className="truncate text-[10px] sm:text-[10.5px] text-gray-400 font-medium mt-0.5">{u.email || "-"}</p>
                            </div>
                          </div>

                          <button
                            type="button"
                            className="inline-flex h-[26px] items-center gap-1 rounded-full bg-[#eef4ff] px-3 sm:px-3.5 text-[10px] sm:text-[10.5px] font-bold text-[#2563eb] hover:bg-[#e2edff] transition cursor-pointer border-none active:scale-95 shrink-0"
                            onClick={() => addUserToSelection(u.id)}
                          >
                            <Plus size={11} className="font-bold text-[#2563eb]" />
                            Add
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 sm:gap-3 mt-4 pt-3.5 sm:pt-4 border-t border-slate-100 shrink-0">
              <button
                type="button"
                className="w-full sm:w-auto h-[36px] rounded-xl border border-gray-200 bg-white px-5 text-xs sm:text-[12px] font-bold text-gray-700 hover:bg-gray-50 cursor-pointer shadow-xs active:scale-95"
                onClick={closeManageModal}
              >
                Cancel
              </button>
              <button
                type="button"
                className="w-full sm:w-auto inline-flex h-[36px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-5 text-xs sm:text-[12px] font-bold text-white shadow-xs hover:bg-blue-700 cursor-pointer border-none active:scale-95"
                onClick={addMembers}
              >
                <Check size={13} strokeWidth={2.5} />
                Update Members
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Groups;

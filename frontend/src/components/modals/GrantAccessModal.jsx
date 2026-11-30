// GrantAccessModal.jsx
import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Users,
  User,
  Shield,
  Search,
  Check,
  RefreshCw,
  FileText,
  AlertCircle,
  UserCheck,
  CheckSquare,
  Square
} from "lucide-react";

const GrantAccessModal = ({
  isOpen,
  onClose,
  file,
  axiosInstance,
  toast,
  onSuccess
}) => {
  const [activeTab, setActiveTab] = useState("teams"); // "teams" | "users"
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [users, setUsers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [selectedUserIds, setSelectedUserIds] = useState(new Set());
  const [selectedGroupIds, setSelectedGroupIds] = useState(new Set());

  // Fetch access details when modal opens
  useEffect(() => {
    if (!isOpen || !file) return;

    const fetchAccessData = async () => {
      setLoading(true);
      try {
        const token = localStorage.getItem("token");
        const docId = file.document_id || file.id;

        const res = await axiosInstance.get(`/api/documents/${docId}/access`, {
          headers: { Authorization: `Bearer ${token}` }
        });

        const data = res.data || {};
        setUsers(data.users || []);
        setTeams(data.teams || []);

        setSelectedUserIds(new Set((data.grantedUserIds || []).map(Number)));
        setSelectedGroupIds(new Set((data.grantedGroupIds || []).map(Number)));
      } catch (err) {
        console.error("Failed to load document access:", err);
        toast.error(err.response?.data?.message || err.message || "Failed to load access list.");
      } finally {
        setLoading(false);
      }
    };

    fetchAccessData();
    setSearchQuery("");
  }, [isOpen, file]);

  // Set of user IDs that are included in selected teams
  const userIdsInSelectedTeams = useMemo(() => {
    const ids = new Set();
    teams.forEach((t) => {
      if (selectedGroupIds.has(Number(t.id)) && Array.isArray(t.member_ids)) {
        t.member_ids.forEach((uid) => ids.add(Number(uid)));
      }
    });
    return ids;
  }, [teams, selectedGroupIds]);

  // Filtered lists based on search
  const filteredTeams = useMemo(() => {
    const q = (searchQuery || "").toLowerCase().trim();
    if (!q) return teams;
    return teams.filter((t) => (t.name || "").toLowerCase().includes(q));
  }, [teams, searchQuery]);

  const filteredUsers = useMemo(() => {
    const q = (searchQuery || "").toLowerCase().trim();
    if (!q) return users;
    return users.filter((u) => {
      const name = `${u.firstname || ""} ${u.lastname || ""}`.toLowerCase();
      const email = (u.email || "").toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  }, [users, searchQuery]);

  // Toggle handlers
  const toggleTeam = (teamId) => {
    const id = Number(teamId);
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleUser = (userId) => {
    const id = Number(userId);
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllTeams = () => {
    const allIds = filteredTeams.map((t) => Number(t.id));
    const allSelected = allIds.every((id) => selectedGroupIds.has(id));
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        allIds.forEach((id) => next.delete(id));
      } else {
        allIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const selectAllUsers = () => {
    const allIds = filteredUsers.map((u) => Number(u.id));
    const allSelected = allIds.every((id) => selectedUserIds.has(id));
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        allIds.forEach((id) => next.delete(id));
      } else {
        allIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!file) return;
    setSaving(true);
    try {
      const token = localStorage.getItem("token");
      const docId = file.document_id || file.id;

      const payload = {
        user_ids: Array.from(selectedUserIds),
        group_ids: Array.from(selectedGroupIds)
      };

      const res = await axiosInstance.post(
        `/api/documents/${docId}/access`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      toast.success(res.data?.message || "Access permissions saved successfully.");
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      console.error("Error saving document access:", err);
      toast.error(err.response?.data?.message || "Failed to update access permissions.");
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || !file) return null;

  const fileName = file.filename || file.name || "Document";
  const totalSelectedCount = selectedGroupIds.size + selectedUserIds.size;

  return (
    <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-gray-100 flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-gradient-to-r from-indigo-50/40 via-white to-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-gray-900 leading-tight truncate">
                Grant Access
              </h3>
              <p className="text-[11px] text-gray-500 truncate mt-0.5">
                {fileName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 hover:bg-gray-100/80 p-1.5 rounded-lg transition border-none bg-transparent cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Informational banner */}
        <div className="px-5 py-2.5 bg-[#f8faff] border-b border-indigo-100/60 flex items-center gap-2">
          <Shield className="h-4 w-4 text-indigo-600 shrink-0" />
          <p className="text-[11px] text-indigo-950 font-medium leading-snug">
            Selected users and team members will see this file in their list with <span className="font-bold underline decoration-indigo-300">View & Edit</span> access (no move, share, or delete).
          </p>
        </div>

        {/* Tab & Search Bar */}
        <div className="p-4 pb-2 border-b border-gray-100 space-y-3">
          <div className="flex items-center justify-between gap-2">
            {/* Tabs */}
            <div className="flex items-center bg-gray-100/80 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveTab("teams")}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer border-none ${
                  activeTab === "teams"
                    ? "bg-white text-indigo-600 shadow-xs"
                    : "text-gray-600 hover:text-gray-900 bg-transparent"
                }`}
              >
                <Users size={14} />
                <span>Teams</span>
                {selectedGroupIds.size > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 text-[10px] bg-indigo-100 text-indigo-700 rounded-full font-extrabold">
                    {selectedGroupIds.size}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("users")}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer border-none ${
                  activeTab === "users"
                    ? "bg-white text-indigo-600 shadow-xs"
                    : "text-gray-600 hover:text-gray-900 bg-transparent"
                }`}
              >
                <User size={14} />
                <span>Individual Users</span>
                {selectedUserIds.size > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 text-[10px] bg-indigo-100 text-indigo-700 rounded-full font-extrabold">
                    {selectedUserIds.size}
                  </span>
                )}
              </button>
            </div>

            {/* Quick select all button */}
            <button
              type="button"
              onClick={activeTab === "teams" ? selectAllTeams : selectAllUsers}
              className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50/60 hover:bg-indigo-100/70 border border-indigo-200/60 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              {activeTab === "teams"
                ? filteredTeams.every((t) => selectedGroupIds.has(Number(t.id))) && filteredTeams.length > 0
                  ? "Deselect All Teams"
                  : "Select All Teams"
                : filteredUsers.every((u) => selectedUserIds.has(Number(u.id))) && filteredUsers.length > 0
                ? "Deselect All Users"
                : "Select All Users"}
            </button>
          </div>

          {/* Search input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeTab === "teams" ? "Search teams by name..." : "Search users by name or email..."}
              className="w-full pl-9 pr-3.5 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 border-none bg-transparent cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Modal List Body */}
        <div className="flex-1 overflow-y-auto p-4 min-h-[260px] max-h-[380px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center h-48 text-gray-400 gap-2">
              <RefreshCw className="h-5 w-5 animate-spin text-indigo-500" />
              <span className="text-xs font-semibold">Loading access permissions...</span>
            </div>
          ) : activeTab === "teams" ? (
            filteredTeams.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-44 text-gray-400 gap-1.5">
                <Users className="h-8 w-8 text-gray-300 stroke-[1.5]" />
                <p className="text-xs font-semibold text-gray-600">No teams found</p>
                <p className="text-[11px] text-gray-400">
                  {searchQuery ? "Try a different search query." : "No teams have been created yet."}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredTeams.map((team) => {
                  const isChecked = selectedGroupIds.has(Number(team.id));
                  return (
                    <div
                      key={team.id}
                      onClick={() => toggleTeam(team.id)}
                      className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer ${
                        isChecked
                          ? "bg-indigo-50/60 border-indigo-200 shadow-xs"
                          : "bg-white hover:bg-gray-50/70 border-gray-200/80"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}} // handled by parent onClick
                          className="h-4 w-4 cursor-pointer rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                        />
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100/70 text-indigo-600 shrink-0">
                          <Users size={16} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-gray-900 truncate leading-tight">
                            {team.name}
                          </p>
                          <p className="text-[10.5px] text-gray-500 mt-0.5 truncate">
                            Team Access • All team members receive view & edit access
                          </p>
                        </div>
                      </div>

                      <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 shrink-0">
                        {team.member_count || (team.member_ids?.length || 0)} Members
                      </span>
                    </div>
                  );
                })}
              </div>
            )
          ) : filteredUsers.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-44 text-gray-400 gap-1.5">
              <User className="h-8 w-8 text-gray-300 stroke-[1.5]" />
              <p className="text-xs font-semibold text-gray-600">No users found</p>
              <p className="text-[11px] text-gray-400">
                {searchQuery ? "Try a different search query." : "No other users available."}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredUsers.map((user) => {
                const isChecked = selectedUserIds.has(Number(user.id));
                const isCoveredByTeam = userIdsInSelectedTeams.has(Number(user.id));
                const fullName = `${user.firstname || ""} ${user.lastname || ""}`.trim() || user.email;

                return (
                  <div
                    key={user.id}
                    onClick={() => toggleUser(user.id)}
                    className={`flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-pointer ${
                      isChecked
                        ? "bg-indigo-50/60 border-indigo-200 shadow-xs"
                        : "bg-white hover:bg-gray-50/70 border-gray-200/80"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}} // handled by parent onClick
                        className="h-4 w-4 cursor-pointer rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                      />
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-white font-bold text-xs shrink-0">
                        {(user.firstname?.[0] || user.email?.[0] || "U").toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-gray-900 truncate leading-tight">
                          {fullName}
                        </p>
                        <p className="text-[10.5px] text-gray-500 truncate mt-0.5">
                          {user.email}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isCoveredByTeam && (
                        <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80" title="This user also has access via one of the selected teams">
                          Via Team
                        </span>
                      )}
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        {user.role || "User"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-gray-50/80 border-t border-gray-100">
          <div className="text-[11px] text-gray-500 font-medium">
            <span className="font-bold text-indigo-700">{selectedGroupIds.size}</span> team(s),{" "}
            <span className="font-bold text-indigo-700">{selectedUserIds.size}</span> individual user(s) granted.
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-3.5 py-2 bg-white hover:bg-gray-100 text-gray-700 font-semibold text-xs rounded-xl border border-gray-200 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-semibold text-xs rounded-xl shadow-sm transition cursor-pointer border-none disabled:opacity-50"
            >
              {saving ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check size={14} />
                  <span>Save Access</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GrantAccessModal;

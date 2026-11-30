import React, { useEffect, useMemo, useState } from "react";
import { jwtDecode } from "jwt-decode";
import {
  Bell,
  BellRing,
  CircleAlert,
  Flag,
  Megaphone,
  Plus,
  Shield,
  Sparkles,
  Star,
  Globe,
  Calendar as CalendarIcon,
  Info,
  ArrowLeft,
} from "lucide-react";
import CreateAnnouncementModal from "./CreateAnnouncement";

const getIconProps = (title = "", idx) => {
  const t = title.toLowerCase();
  if (t.includes("security") || t.includes("compliance")) {
    return { Icon: Shield, colorClass: "bg-[#eff6ff] text-[#2563eb] border border-[#dbeafe]" };
  }
  if (t.includes("policy") || t.includes("remote") || t.includes("operation")) {
    return { Icon: Info, colorClass: "bg-[#faf5ff] text-[#9333ea] border border-[#f3e8ff]" };
  }
  if (t.includes("health") || t.includes("benefit") || t.includes("medical")) {
    return { Icon: CircleAlert, colorClass: "bg-[#fef2f2] text-[#ef4444] border border-[#fee2e2]" };
  }
  if (t.includes("town") || t.includes("hall") || t.includes("vision") || t.includes("quarterly")) {
    return { Icon: Star, colorClass: "bg-[#fffbeb] text-[#d97706] border border-[#fef3c7]" };
  }
  const icons = [Megaphone, Bell, Flag, Sparkles];
  const colors = [
    "bg-[#ecfdf5] text-[#059669] border border-[#d1fae5]",
    "bg-[#eff6ff] text-[#2563eb] border border-[#dbeafe]",
    "bg-[#fff7ed] text-[#ea580c] border border-[#ffedd5]",
    "bg-[#faf5ff] text-[#9333ea] border border-[#f3e8ff]"
  ];
  return {
    Icon: icons[idx % icons.length],
    colorClass: colors[idx % colors.length]
  };
};

const getAvatarInitials = (name = "") => {
  const clean = (name || "System").trim();
  return clean.split(/\s+/).map(p => p.charAt(0).toUpperCase()).slice(0, 2).join("");
};

const getAvatarColor = (name = "") => {
  const clean = (name || "System").trim();
  const colors = [
    "bg-blue-50 text-blue-700 border bord6er-blue-100",
    "bg-indigo-50 text-indigo-700 border border-indigo-100",
    "bg-purple-50 text-purple-700 border border-purple-100",
    "bg-pink-50 text-pink-700 border border-pink-100",
    "bg-teal-50 text-teal-700 border border-teal-100"
  ];
  const index = (clean.charCodeAt(0) || 0) % colors.length;
  return colors[index];
};

const getCreatorRole = (creator = "") => {
  const c = (creator || "System").toLowerCase();
  if (c.includes("marcus") || c.includes("thompson")) return "Director of HR";
  if (c.includes("admin") || c.includes("super")) return "Super Administrator";
  if (c.includes("it") || c.includes("security")) return "IT Security Lead";
  if (c.includes("neha") || c.includes("di")) return "HR Manager";
  if (c.includes("gopal")) return "Operations Lead";
  return "Communications Team";
};

const extractAnnouncementGroups = (groupsJson) => {
  try {
    let list = [];
    if (typeof groupsJson === "string") {
      list = JSON.parse(groupsJson);
    } else if (Array.isArray(groupsJson)) {
      list = groupsJson;
    }
    if (Array.isArray(list)) {
      return list.filter((g) => g && (g.id !== null || (g.name && String(g.name).trim() !== "")));
    }
    return [];
  } catch {
    return [];
  }
};

const formatRelativeTime = (dateValue) => {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "-";

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / (1000 * 60));
  const diffHour = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDay = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMin < 60) return `${Math.max(diffMin, 1)}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;

  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

const formatFullDate = (dateValue) => {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
};

const getAnnouncementTitle = (item) => {
  if (item?.title && String(item.title).trim()) {
    return String(item.title).trim();
  }
  const source = String(item?.message || "Announcement").trim();
  return source.length > 42 ? `${source.slice(0, 42)}...` : source;
};

const getAudienceLabels = (item) => {
  if (item?.type === "all_users") return ["All Users"];
  const groups = extractAnnouncementGroups(item?.groups_json);
  const names = groups.map((g) => g?.name).filter(Boolean);
  if (!names.length) return ["Group Specific"];
  return names;
};

const Announcements = ({ axiosInstance, toast }) => {
  const [groups, setGroups] = useState([]);
  const [message, setMessage] = useState("");
  const [selectedGroups, setSelectedGroups] = useState([]);
  const [sendToAll, setSendToAll] = useState(false);
  const [hasPermission, setHasPermission] = useState(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createdAnnouncements, setCreatedAnnouncements] = useState([]);
  const [receivedAnnouncements, setReceivedAnnouncements] = useState([]);
  const [activeTab, setActiveTab] = useState("created");
  const [userCount, setUserCount] = useState(0);
  const [selectedAnnouncementId, setSelectedAnnouncementId] = useState(null);

  const token = localStorage.getItem("token");

  useEffect(() => {
    if (!token) return;
    const decoded = jwtDecode(token);
    setHasPermission(true);
    setIsSuperAdmin(decoded.role === "Super Admin");
  }, [token]);

  const loadReceivedAnnouncements = async () => {
    try {
      const res = await axiosInstance.get("/api/announcements/my-announcements", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setReceivedAnnouncements(res.data || []);
    } catch (error) {
      console.error("Error loading received announcements:", error);
    }
  };

  const loadCreatedAnnouncements = async () => {
    try {
      const res = await axiosInstance.get("/api/announcements/created-by-me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setCreatedAnnouncements(res.data || []);
    } catch (error) {
      console.error("Error loading created announcements:", error);
    }
  };

  const loadGroups = async () => {
    try {
      let endpoint = "/api/groups/my-group-annoucement";
      if (hasPermission) {
        endpoint = "/api/groups/all-groups";
      }
      const res = await axiosInstance.get(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setGroups(res.data || []);
    } catch (error) {
      console.error("Error loading groups:", error);
    }
  };

  const loadUserCount = async () => {
    try {
      const res = await axiosInstance.get("/api/users/all", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setUserCount((res.data || []).length);
    } catch (error) {
      console.error("Error loading user count:", error);
    }
  };

  useEffect(() => {
    if (hasPermission === null) return;
    loadReceivedAnnouncements();
    loadCreatedAnnouncements();
    loadGroups();
    loadUserCount();
  }, [hasPermission]);

  const currentAnnouncements = useMemo(
    () => (activeTab === "received" ? receivedAnnouncements : createdAnnouncements),
    [activeTab, receivedAnnouncements, createdAnnouncements]
  );

  const selectedAnnouncement = useMemo(
    () => currentAnnouncements.find((item) => item.id === selectedAnnouncementId) || null,
    [currentAnnouncements, selectedAnnouncementId]
  );

  useEffect(() => {
    setSelectedAnnouncementId(null);
  }, [activeTab]);

  const handleSelectAnnouncement = async (item) => {
    setSelectedAnnouncementId(item.id);
    if (activeTab === "received" && item.is_read === 0) {
      setReceivedAnnouncements((prev) =>
        prev.map((ann) => (ann.id === item.id ? { ...ann, is_read: 1 } : ann))
      );
      try {
        await axiosInstance.put(
          "/api/announcements/mark-read",
          { announcementId: item.id },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        window.dispatchEvent(new CustomEvent("refresh-announcement-count"));
      } catch (error) {
        console.error("Error marking announcement as read:", error);
      }
    }
  };

  const submitAnnouncement = async () => {
    if (!message.trim()) {
      if (toast?.error) toast.error("Message cannot be empty!");
      return false;
    }

    if (!sendToAll && (!selectedGroups || selectedGroups.length === 0)) {
      if (toast?.error) toast.error("Please select at least one group.");
      return false;
    }

    try {
      await axiosInstance.post(
        "/api/announcements/create-annoucement",
        {
          message: message.trim(),
          sendToAll,
          groupIds: selectedGroups,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (toast?.success) {
        toast.success("Announcement sent successfully!");
      }

      setMessage("");
      setSelectedGroups([]);
      setSendToAll(false);
      setShowCreateModal(false);
      setActiveTab("created");

      await Promise.all([
        loadReceivedAnnouncements(),
        loadCreatedAnnouncements()
      ]);

      window.dispatchEvent(new CustomEvent("refresh-announcement-count"));

      return true;
    } catch (error) {
      console.error("Announcement error:", error);
      const errMsg = error?.response?.data?.message || "Failed to send announcement";
      if (toast?.error) {
        toast.error(errMsg);
      } else {
        alert(errMsg);
      }
      return false;
    }
  };

  return (
    <>
      <div className="flex h-full min-h-0 w-full flex-col bg-[#F8FAFC] p-3 sm:p-[20px] md:p-[24px] pt-3.5 sm:pt-[24px] md:pt-[28px] overflow-hidden">
        {/* Header section */}
        <div className="mb-3 sm:mb-5 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h1 className="text-sm sm:text-base md:text-[18px] font-bold tracking-tight text-gray-900 leading-tight">
              Announcements
            </h1>
            <p className="mt-0.5 sm:mt-1.5 text-[10.5px] sm:text-[12px] font-medium text-gray-500">
              Organization Communication Center
            </p>
          </div>

          {activeTab === "created" && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="inline-flex h-[30px] sm:h-[36px] items-center justify-center rounded-full bg-[#2563eb] px-3 sm:px-5 text-[11px] sm:text-[12px] font-semibold text-white shadow-sm transition hover:bg-blue-600 border-none cursor-pointer shrink-0"
              type="button"
            >
              Create Announcement
            </button>
          )}
        </div>

        {/* Tab switcher */}
        <div className="mb-3 sm:mb-5 flex items-center shrink-0 w-full sm:w-auto">
          <div className="flex w-full sm:w-auto items-center bg-[#e2e8f0]/60 p-[3px] rounded-full border border-gray-200/20 shadow-[inset_0_1px_2px_rgba(0,0,0,0.02)]">
            <button
              onClick={() => setActiveTab("received")}
              className={`flex-1 sm:flex-initial h-[28px] sm:h-[30px] rounded-full px-2 sm:px-4 text-[10.5px] sm:text-[11.5px] font-bold transition-all duration-150 flex items-center justify-center gap-1.5 cursor-pointer border-none text-center ${
                activeTab === "received"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "bg-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              <Bell size={12} className={activeTab === "received" ? "text-blue-600 shrink-0" : "text-gray-400 shrink-0"} />
              <span className="truncate">
                <span className="inline sm:hidden">For Me</span>
                <span className="hidden sm:inline">Announcements For Me</span> ({receivedAnnouncements.length})
              </span>
            </button>
            <button
              onClick={() => setActiveTab("created")}
              className={`flex-1 sm:flex-initial h-[28px] sm:h-[30px] rounded-full px-2 sm:px-4 text-[10.5px] sm:text-[11.5px] font-bold transition-all duration-150 flex items-center justify-center gap-1.5 cursor-pointer border-none text-center ${
                activeTab === "created"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "bg-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              <Megaphone size={12} className={activeTab === "created" ? "text-blue-600 shrink-0" : "text-gray-400 shrink-0"} />
              <span className="truncate">
                <span className="inline sm:hidden">Created</span>
                <span className="hidden sm:inline">Announcements I Created</span> ({createdAnnouncements.length})
              </span>
            </button>
          </div>
        </div>

        {/* Columns Side-by-Side Area */}
        <div className="flex-1 flex gap-3 sm:gap-4 md:gap-[24px] min-h-0 w-full overflow-hidden">
          {/* Left Column: List of Announcements */}
          <div className={`w-full md:w-[340px] lg:w-[360px] md:shrink-0 rounded-[16px] sm:rounded-[24px] border border-[#e2e8f0] bg-white shadow-[0_4px_16px_rgba(0,0,0,0.02)] flex flex-col overflow-hidden ${selectedAnnouncementId ? 'hidden md:flex' : 'flex'}`}>
            <div className="h-full overflow-y-auto">
              {currentAnnouncements.length === 0 ? (
                <div className="flex h-full min-h-[220px] items-center justify-center px-4 text-center text-[12px] sm:text-[12.5px] font-semibold text-gray-400">
                  No announcements found.
                </div>
              ) : (
                currentAnnouncements.map((item, idx) => {
                  const { Icon, colorClass } = getIconProps(item.title || item.message, idx);
                  const audienceLabels = getAudienceLabels(item);
                  const isSelected = selectedAnnouncementId === item.id;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectAnnouncement(item)}
                      className={`relative overflow-hidden w-full text-left px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-gray-100 transition-all duration-150 cursor-pointer flex gap-2.5 sm:gap-3 ${
                        isSelected
                          ? "bg-[#eef4ff]"
                          : "bg-white hover:bg-gray-50/50"
                      }`}
                    >
                      {/* Selected vertical blue line indicator */}
                      {isSelected && activeTab === "received" && (
                        <div className="absolute left-0 top-0 bottom-0 w-[4px] bg-[#2563eb]" />
                      )}

                      {/* Icon Circle wrapper */}
                      <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 shadow-sm ${colorClass}`}>
                        <Icon size={14} className="sm:scale-110" />
                      </div>

                      {/* Content wrapper */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="line-clamp-1 text-[12.5px] sm:text-[13.5px] font-bold text-gray-900 leading-tight">
                            {activeTab === "received" 
                              ? (item.creator || "System")
                              : (item.type === "all_users" ? "All Users" : audienceLabels.join(", "))
                            }
                          </p>
                          <span className="shrink-0 text-[9.5px] sm:text-[10px] text-gray-400 font-medium">
                            {formatRelativeTime(item.created_at)}
                          </span>
                        </div>

                        <p className="mt-1 line-clamp-2 text-[11px] sm:text-[11.5px] leading-normal text-gray-500 font-normal">
                          {item.message}
                        </p>

                        <div className="mt-2 sm:mt-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0 truncate text-[9.5px] sm:text-[10px] font-semibold text-gray-400">
                            {activeTab === "received" 
                              ? (item.type === "all_users" ? "All Users" : audienceLabels.join(", "))
                              : "You"
                            }
                          </div>
                          {activeTab === "received" && item.is_read === 0 && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#2563eb] shrink-0 self-center" />
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Full Details */}
          <div className={`flex-1 rounded-[16px] sm:rounded-[24px] border border-[#e2e8f0] bg-white shadow-[0_4px_16px_rgba(0,0,0,0.02)] flex flex-col overflow-hidden ${selectedAnnouncementId ? 'flex' : 'hidden md:flex'}`}>
            {selectedAnnouncement ? (
              <div className="h-full overflow-y-auto p-4 sm:p-6 md:p-8 flex flex-col">
                {/* Mobile Back Button */}
                <button
                  onClick={() => setSelectedAnnouncementId(null)}
                  className="flex md:hidden items-center gap-1.5 text-blue-600 font-semibold text-[11.5px] mb-3 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-xl border-none cursor-pointer w-fit transition-colors"
                >
                  <ArrowLeft size={13} /> Back to Announcements
                </button>

                {/* Audience & Date Header Row */}
                <div className="flex flex-wrap items-center gap-2 text-[10px] sm:text-[11px] text-gray-400 font-bold uppercase tracking-wider mb-4 sm:mb-5">
                  <Globe size={13} className="text-gray-400 shrink-0" />
                  <span>{getAudienceLabels(selectedAnnouncement).join(", ")}</span>
                  <span className="mx-1.5 sm:mx-2 text-gray-200">|</span>
                  <CalendarIcon size={13} className="text-gray-400 shrink-0" />
                  <span>{new Date(selectedAnnouncement.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</span>
                </div>

                {/* Creator Profile Details */}
                <div className="flex items-center gap-2.5 sm:gap-3 mb-4 sm:mb-6">
                  <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-[12px] sm:text-[13px] font-bold shrink-0 ${getAvatarColor(selectedAnnouncement.creator)}`}>
                    {getAvatarInitials(selectedAnnouncement.creator)}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[12.5px] sm:text-[13px] font-bold text-gray-800 leading-none">
                      {selectedAnnouncement.creator || "System"}
                    </span>
                    <span className="text-[9px] sm:text-[9.5px] font-bold tracking-wider text-gray-400 uppercase mt-1">
                      {getCreatorRole(selectedAnnouncement.creator)}
                    </span>
                  </div>
                </div>

                {/* Horizontal Divider Line */}
                <div className="w-full h-px bg-gray-200/60 mb-4 sm:mb-6 shrink-0" />

                {/* Text Body paragraphs */}
                <p className="mb-4 sm:mb-6 whitespace-pre-wrap break-words text-[12.5px] sm:text-[13.5px] leading-relaxed text-gray-600 font-normal">
                  {selectedAnnouncement.message}
                </p>
              </div>
            ) : (
              <div className="flex h-full min-h-[320px] sm:min-h-[400px] flex-col items-center justify-center p-6 sm:px-8 text-center bg-white rounded-[16px] sm:rounded-[24px]">
                {/* Megaphone concentric rings illustration */}
                <div className="relative mb-5 sm:mb-6 flex items-center justify-center w-[110px] h-[110px] sm:w-[130px] sm:h-[130px]">
                  {/* Concentric rings */}
                  <div className="absolute w-[100px] h-[100px] sm:w-[120px] sm:h-[120px] rounded-full bg-[#eff6ff]/40 flex items-center justify-center animate-pulse" />
                  <div className="absolute w-[75px] h-[75px] sm:w-[90px] sm:h-[90px] rounded-full bg-[#eff6ff]/80 flex items-center justify-center" />
                  <div className="absolute w-[50px] h-[50px] sm:w-[60px] sm:h-[60px] rounded-full bg-[#2563eb] text-white flex items-center justify-center shadow-lg shadow-blue-500/20 z-[1]">
                    <Megaphone size={22} className="text-white transform -rotate-12 sm:scale-125" />
                  </div>
                  {/* Floating dots decoration */}
                  <div className="absolute w-2 h-2 rounded-full bg-blue-300 top-3 left-4 animate-bounce" style={{ animationDelay: "0.2s" }} />
                  <div className="absolute w-1.5 h-1.5 rounded-full bg-blue-200 bottom-6 right-2 animate-ping" />
                  <div className="absolute w-1 h-1 rounded-full bg-blue-400 top-[60px] right-3" />
                </div>

                {/* Heading & Subtext */}
                <h3 className="text-base sm:text-[18px] font-bold text-gray-900 leading-tight">No announcements yet!</h3>
                <p className="mt-1.5 sm:mt-2 text-[11.5px] sm:text-[12.5px] text-gray-400 font-medium max-w-xs leading-normal">
                  You don&apos;t have any announcements at the moment.
                </p>

                {/* Create button */}
                {activeTab === "created" && (
                  <button
                    onClick={() => setShowCreateModal(true)}
                    className="mt-4 sm:mt-6 inline-flex h-[34px] sm:h-[38px] items-center gap-1.5 rounded-[21px] bg-[#2563eb] px-4 sm:px-5 text-[11px] sm:text-[12px] font-semibold text-white shadow-sm transition hover:bg-blue-600 border-none cursor-pointer"
                    type="button"
                  >
                    <Plus size={13} />
                    Create Announcement
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {showCreateModal && (
        <CreateAnnouncementModal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          onSubmit={submitAnnouncement}
          hasPermission={hasPermission}
          groups={groups}
          message={message}
          setMessage={setMessage}
          selectedGroups={selectedGroups}
          setSelectedGroups={setSelectedGroups}
          sendToAll={sendToAll}
          setSendToAll={setSendToAll}
          userCount={userCount}
          isSuperAdmin={isSuperAdmin}
          toast={toast}
        />
      )}
    </>
  );
};

export default Announcements;

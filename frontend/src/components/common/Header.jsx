import React, { useEffect, useState, useRef } from "react";
import {
  FiSearch, FiBell, FiX, FiUser, FiFileText, FiClock, FiChevronDown,
  FiChevronRight, FiMapPin, FiCalendar, FiFilter, FiUserCheck, FiMaximize2, FiMenu,
  FiCheck, FiEye, FiAlertCircle, FiLayers
} from "react-icons/fi";
import { useNavigate } from "react-router-dom";
import socket from "../../socket";
import { jwtDecode } from "jwt-decode";

const Header = ({ onGlobalSearch, axiosInstance, toast, useUpload, isMobileSidebarOpen, setIsMobileSidebarOpen }) => {
  const navigate = useNavigate();

  // Notifications State
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [expandedNotifications, setExpandedNotifications] = useState({});
  const [activeFilter, setActiveFilter] = useState("all");
  const panelRef = useRef(null);

  // Quick Actions State for Approval Notifications
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [rejectNoteOpenId, setRejectNoteOpenId] = useState(null);
  const [rejectComment, setRejectComment] = useState("");

  // Search State & Modal
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMode, setSearchMode] = useState("AND"); // Precise (AND) vs Expanded (OR)
  const [showSearchDropdown, setShowSearchDropdown] = useState(false); // Mode dropdown

  // Filters State
  const [selectedLocation, setSelectedLocation] = useState("all");
  const [selectedType, setSelectedType] = useState("all");
  const [selectedDate, setSelectedDate] = useState("all");
  const [selectedCreator, setSelectedCreator] = useState("all");

  // Dropdown UI triggers
  const [showLocationDropdown, setShowLocationDropdown] = useState(false);
  const [showTypeDropdown, setShowTypeDropdown] = useState(false);
  const [showDateDropdown, setShowDateDropdown] = useState(false);
  const [showCreatorDropdown, setShowCreatorDropdown] = useState(false);

  // Search results & users
  const [usersList, setUsersList] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [expandedFiles, setExpandedFiles] = useState({}); // Track expanded result folders

  const searchModalRef = useRef(null);

  // Fetch notifications
  const mergeNotifications = (incoming) => {
    setNotifications((prev) => {
      const map = new Map();
      const validIncoming = Array.isArray(incoming) ? incoming.filter((n) => n && n.id) : [];
      const validPrev = Array.isArray(prev) ? prev.filter((n) => n && n.id) : [];
      [...validIncoming, ...validPrev].forEach((n) => {
        if (n && n.id) {
          map.set(n.id, n);
        }
      });
      return Array.from(map.values());
    });
  };

  const fetchNotifications = async () => {
    try {
      const res = await axiosInstance.get("/api/notifications");
      mergeNotifications(res.data || []);
    } catch (err) {
      console.error("Failed to fetch notifications", err);
    }
  };

  const fetchUnreadCount = async () => {
    try {
      const res = await axiosInstance.get("/api/notifications/unread-count");
      setUnreadCount(res.data.count || 0);
    } catch {
      setUnreadCount(0);
    }
  };

  useEffect(() => {
    fetchNotifications();
    fetchUnreadCount();
  }, []);

  useEffect(() => {
    if (isPanelOpen) fetchNotifications();
  }, [isPanelOpen]);

  // Sockets
  useEffect(() => {
    const handleNotification = (notif) => {
      console.log("🔥 Live notification:", notif);
      if (!notif || typeof notif !== "object" || !notif.id) {
        fetchNotifications();
        fetchUnreadCount();
        return;
      }
      mergeNotifications([notif]);
      setUnreadCount((prev) => prev + 1);
    };

    let debounceTimer = null;
    const handleApprovalUpdated = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchNotifications();
        fetchUnreadCount();
      }, 500);
    };

    const register = () => {
      console.log("✅ Socket listener active");
      socket.off("new_notification", handleNotification);
      socket.on("new_notification", handleNotification);
      socket.off("approvalUpdated", handleApprovalUpdated);
      socket.on("approvalUpdated", handleApprovalUpdated);
      socket.off("notificationUpdated", handleApprovalUpdated);
      socket.on("notificationUpdated", handleApprovalUpdated);
    };

    if (socket.connected) {
      register();
    } else {
      socket.on("connect", register);
    }

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      socket.off("new_notification", handleNotification);
      socket.off("approvalUpdated", handleApprovalUpdated);
      socket.off("notificationUpdated", handleApprovalUpdated);
      socket.off("connect", register);
    };
  }, []);

  // Fetch users on modal open
  useEffect(() => {
    if (isSearchModalOpen) {
      const fetchUsers = async () => {
        try {
          const res = await axiosInstance.get("/api/users/all");
          setUsersList(res.data || []);
        } catch (err) {
          console.error("Failed to fetch users", err);
        }
      };
      fetchUsers();
    } else {
      // Close all filter and search mode dropdowns when search modal is closed
      setShowLocationDropdown(false);
      setShowTypeDropdown(false);
      setShowDateDropdown(false);
      setShowCreatorDropdown(false);
      setShowSearchDropdown(false);
    }
  }, [isSearchModalOpen]);

  // Debounced search trigger
  useEffect(() => {
    if (!isSearchModalOpen) return;

    const delayDebounce = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const res = await axiosInstance.post("/api/documents/search", {
          question: searchQuery,
          filter: searchMode,
          location: selectedLocation,
          fileType: selectedType,
          dateModified: selectedDate,
          createdBy: selectedCreator
        });
        setSearchResults(res.data.results || []);
      } catch (err) {
        console.error("Search API error:", err);
      } finally {
        setSearchLoading(false);
      }
    }, 350);

    return () => clearTimeout(delayDebounce);
  }, [searchQuery, searchMode, selectedLocation, selectedType, selectedDate, selectedCreator, isSearchModalOpen]);

  // Close modals on click outside
  useEffect(() => {
    const handleDropdownOutsideClick = (e) => {
      if (!e.target.closest(".dropdown-pill") && !e.target.closest(".search-mode-dropdown")) {
        setShowLocationDropdown(false);
        setShowTypeDropdown(false);
        setShowDateDropdown(false);
        setShowCreatorDropdown(false);
        setShowSearchDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleDropdownOutsideClick);
    document.addEventListener("touchstart", handleDropdownOutsideClick);

    const handleClickOutside = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target) && !e.target.closest(".notification-bell-btn")) {
        setIsPanelOpen(false);
      }
      if (
        searchModalRef.current &&
        !searchModalRef.current.contains(e.target) &&
        !e.target.closest(".search-center-container") &&
        !e.target.closest(".dropdown-pill") &&
        !e.target.closest(".dropdown-portal")
      ) {
        setIsSearchModalOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleDropdownOutsideClick);
      document.removeEventListener("touchstart", handleDropdownOutsideClick);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [isPanelOpen, isSearchModalOpen]);

  // Helper notification markup
  const renderMessageWithFilenameHighlight = (msg) => {
    if (!msg) return "";
    const match = msg.match(/^(.*?)("[^"]*")(.*)$/);
    if (match) {
      const [_, textBefore, quotedText, textAfter] = match;
      return (
        <span className="text-slate-500 text-[11.5px] leading-relaxed">
          {textBefore ? `${textBefore.trim()} ` : ""}
          <span className="text-[#2563eb] text-[12px] font-bold leading-relaxed">{quotedText}</span>
          {textAfter && textAfter.trim() ? ` ${textAfter.trim()}` : ""}
        </span>
      );
    }
    return <span className="text-slate-500 text-[11.5px] leading-relaxed">{msg}</span>;
  };

  const markAllAsRead = async () => {
    try {
      await axiosInstance.post("/api/notifications/read-all");
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      setUnreadCount(0);
      window.dispatchEvent(new CustomEvent("refresh-announcement-count"));
    } catch (err) {
      console.error("Failed to mark all read", err);
    }
  };

  const deleteNotification = async (id) => {
    try {
      await axiosInstance.post(`/api/notifications/deleteNotification/${id}`);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      fetchUnreadCount();
      window.dispatchEvent(new CustomEvent("refresh-announcement-count"));
    } catch (err) {
      console.error("Delete failed", err);
    }
  };

  const markAsRead = async (notif) => {
    if (notif.is_read) return;
    try {
      await axiosInstance.post(`/api/notifications/${notif.id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: 1 } : n))
      );
      fetchUnreadCount();
      window.dispatchEvent(new CustomEvent("refresh-announcement-count"));
    } catch (err) {
      console.error("Mark read failed", err);
    }
  };

  const formatDate = (date) =>
    new Date(date).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });

  // Module 36: Quick View Handler (No page reload)
  const handleQuickView = (notif) => {
    if (notif.resource_type === 'FILE' && notif.resource_id) {
      const win = window.open(`/editor/${notif.resource_id}?view=true`, "_blank");
      if (win) win.opener = null;
    } else if (notif.resource_type === 'FOLDER' && notif.resource_id) {
      setIsPanelOpen(false);
      navigate(`/folders/${notif.resource_id}`);
    } else if (notif.metadata_snapshot) {
      try {
        const meta = typeof notif.metadata_snapshot === 'string' ? JSON.parse(notif.metadata_snapshot) : notif.metadata_snapshot;
        if (meta.items && meta.items.length > 0 && meta.items[0].id) {
          const win = window.open(`/editor/${meta.items[0].id}?view=true`, "_blank");
          if (win) win.opener = null;
          return;
        }
      } catch (e) { }
      if (toast) toast.info("Opening resource details...");
    } else {
      if (toast) toast.info("No document preview available.");
    }
  };

  // Module 36: Direct Inline Approve / Reject with Remarks from Notification Drawer
  const handleInlineDecision = async (notif, decision, commentText = "") => {
    if (!notif.reference_id) return;
    setActionLoadingId(notif.reference_id);
    try {
      await axiosInstance.post(`/api/approvals/requests/${notif.reference_id}/decide`, {
        decision,
        comment: commentText?.trim() || null
      });

      // Immediate Optimistic Update
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === notif.id || (n.reference_table === 'approval_requests' && n.reference_id === notif.reference_id)
            ? { ...n, request_status: decision, is_read: 1 }
            : n
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      setRejectNoteOpenId(null);
      setRejectComment("");

      if (toast) {
        toast.success(
          decision === 'APPROVED'
            ? "Request approved successfully! Auto-actions concluded."
            : "Request rejected successfully."
        );
      }
    } catch (err) {
      console.error("Direct decision error:", err);
      const msg = err.response?.data?.message || `Failed to ${decision.toLowerCase()} request.`;
      if (toast) toast.error(msg);
    } finally {
      setActionLoadingId(null);
    }
  };

  const [tokenVal, setTokenVal] = useState(localStorage.getItem("token"));

  useEffect(() => {
    const handleTokenUpdate = () => {
      setTokenVal(localStorage.getItem("token"));
    };
    window.addEventListener("tokenUpdated", handleTokenUpdate);
    return () => {
      window.removeEventListener("tokenUpdated", handleTokenUpdate);
    };
  }, []);

  let decoded = {};
  if (tokenVal) {
    try {
      decoded = jwtDecode(tokenVal);
    } catch (e) {
      console.error("Invalid token in Header:", e);
    }
  }

  const userInitial = decoded.firstname
    ? decoded.firstname.charAt(0).toUpperCase()
    : "";

  const togglePanel = () => {
    setIsPanelOpen((prev) => !prev);
  };

  // Content preview triggers
  const handleResultClick = (file) => {
    const isVersion = Boolean(
      file.isVersion === true ||
      file.isVersion === 1 ||
      file.file_type === "version" ||
      (file.document_id && String(file.document_id) !== String(file.id))
    );
    const previewPayload = {
      documentId: file.id,
      parentDocId: file.document_id || file.id,
      fileName: file.filename,
      isVersion: isVersion,
      versionNum: isVersion ? (file.version_number || 0) : 0,
      isShared: file.location === "shared",
      sharedId: file.location === "shared" ? file.id : null,
      source: file.location === "general" ? "general" : file.location === "shared" ? "shared" : "myfiles"
    };

    let path = "/myfolders";
    if (file.location === "shared") path = "/shared";
    else if (file.location === "general") path = "/general";

    setIsSearchModalOpen(false);
    setSearchQuery(""); // Clear query when clicked

    if (window.location.pathname === path) {
      window.dispatchEvent(new CustomEvent("trigger-file-preview", { detail: previewPayload }));
    } else {
      navigate(path);
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("trigger-file-preview", { detail: previewPayload }));
      }, 500);
    }
  };

  // Text highlighting
  const highlightText = (text, queryStr) => {
    if (!queryStr || !queryStr.trim()) return text;
    const escaped = queryStr.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
    const regex = new RegExp(`(${escaped})`, "gi");
    const parts = text.split(regex);
    return parts.map((part, index) =>
      regex.test(part) ? (
        <mark key={index} className="bg-yellow-250 text-yellow-955 font-bold px-0.5 rounded shadow-sm">
          {part}
        </mark>
      ) : (
        part
      )
    );
  };

  const getFileCategoryLabel = (filename) => {
    const ext = (filename || "").split(".").pop().toLowerCase();
    if (["xls", "xlsx", "csv"].includes(ext)) return "Spreadsheet";
    if (["doc", "docx"].includes(ext)) return "Word Document";
    if (ext === "pdf") return "PDF Document";
    if (["jpg", "jpeg", "png", "webp", "svg"].includes(ext)) return "Image";
    return "Document";
  };

  const getLocationLabel = (loc) => {
    if (loc === "myfiles") return "My Files";
    if (loc === "shared") return "Shared with me";
    if (loc === "general") return "General";
    return "Unknown";
  };

  const toggleFileExpand = (fileId, e) => {
    e.stopPropagation();
    setExpandedFiles(prev => ({
      ...prev,
      [fileId]: !prev[fileId]
    }));
  };

  // Check if general page access is allowed
  const hasGeneralPageAccess = decoded.role === "Super Admin" || (decoded.permissions && decoded.permissions.canViewGeneralPage);

  return (
    <header className="flex items-center justify-between h-14 min-h-[56px] px-3 sm:px-6 md:px-6 bg-white border-b border-slate-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.02)] z-[50] shrink-0 relative gap-2">
      {/* Mobile & Tablet Hamburger Drawer Toggle */}
      <button
        onClick={() => setIsMobileSidebarOpen && setIsMobileSidebarOpen(!isMobileSidebarOpen)}
        className="lg:hidden text-slate-600 hover:text-slate-900 p-1.5 rounded-lg hover:bg-slate-100 transition-colors border-none bg-transparent cursor-pointer flex items-center justify-center shrink-0"
        aria-label="Toggle Navigation Menu"
      >
        <FiMenu size={20} />
      </button>

      {/* ========================================================================= */}
      {/*   CENTERED SEARCH BAR: GROWING WIDTH & FLUSH INTEGRATION WITH MODAL       */}
      {/* ========================================================================= */}
      <div
        className="flex-1 flex justify-center px-0.5 sm:px-4 md:px-4 relative search-center-container z-[2001] transition-all duration-300 ease-out mx-auto max-w-[880px] md:max-w-[720px] w-full min-w-0"
      >
        <div
          className={`flex items-center w-full transition-all duration-200 ease-out gap-1 sm:gap-2 border relative z-[2205] ${isSearchModalOpen
              ? "bg-slate-100/95 backdrop-blur-[24px] rounded-full border-blue-500 h-[34px] sm:h-[36px] px-2.5 sm:px-4 shadow-md ring-2 ring-blue-500/10"
              : "bg-white border-slate-200 rounded-full h-[32px] sm:h-[34px] md:h-[32px] px-2.5 sm:px-3.5 focus-within:border-blue-500 focus-within:shadow-[0_0_0_3px_rgba(59,130,246,0.12)] hover:border-slate-300"
            }`}
        >

          {/* Precise vs Expanded Toggle Dropdown inside Input */}
          <div className="relative flex items-center pr-1 sm:pr-2 border-r border-slate-200/80 shrink-0 search-mode-dropdown">
            <button
              onClick={() => {
                setShowSearchDropdown(!showSearchDropdown);
                setShowLocationDropdown(false);
                setShowTypeDropdown(false);
                setShowDateDropdown(false);
                setShowCreatorDropdown(false);
              }}
              className="bg-slate-100/90 hover:bg-slate-200/90 text-slate-700 hover:text-slate-900 text-[9px] sm:text-[10.5px] font-semibold outline-none cursor-pointer transition-colors border border-slate-200/60 flex items-center gap-0.5 sm:gap-1 select-none px-1.5 sm:px-2 py-0.5 rounded-md shrink-0"
            >
              <span className="hidden sm:inline">{searchMode === "AND" ? "Precise" : "Expanded"}</span>
              <span className="inline sm:hidden font-bold">{searchMode === "AND" ? "AND" : "OR"}</span>
              <FiChevronDown className={`text-[9px] sm:text-[10px] text-slate-400 transition-transform duration-200 shrink-0 ${showSearchDropdown ? "rotate-180" : ""}`} />
            </button>
            {showSearchDropdown && (
              <div className="absolute top-[calc(100%+6px)] left-0 bg-white border border-slate-200 rounded-xl shadow-2xl py-1 w-[125px] z-[3000] flex flex-col gap-0.5 animate-in fade-in slide-in-from-top-2 duration-150">
                <button
                  onClick={() => {
                    setSearchMode("AND");
                    setShowSearchDropdown(false);
                  }}
                  className={`px-3 py-1.5 text-[11px] font-medium text-left transition-colors border-none bg-transparent cursor-pointer ${searchMode === "AND" ? "text-blue-600 font-semibold bg-blue-50/60" : "text-slate-700 hover:bg-slate-50"}`}
                >
                  Precise (AND)
                </button>
                <button
                  onClick={() => {
                    setSearchMode("OR");
                    setShowSearchDropdown(false);
                  }}
                  className={`px-3 py-1.5 text-[11px] font-medium text-left transition-colors border-none bg-transparent cursor-pointer ${searchMode === "OR" ? "text-blue-600 font-semibold bg-blue-50/60" : "text-slate-700 hover:bg-slate-50"}`}
                >
                  Expanded (OR)
                </button>
              </div>
            )}
          </div>

          <FiSearch className="text-slate-400 text-[13px] sm:text-[14px] flex items-center justify-center shrink-0 ml-0.5" />

          <input
            type="text"
            placeholder={window.innerWidth < 640 ? "Search..." : "Search files and contents..."}
            className="flex-1 bg-transparent border-none outline-none text-slate-900 text-xs sm:text-[13.5px] placeholder:text-slate-400 placeholder:font-normal h-full w-full py-0 px-1 font-normal tracking-wide truncate leading-normal"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => setIsSearchModalOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setIsSearchModalOpen(false);
                setSearchQuery("");
              }
            }}
          />

          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery("");
                setIsSearchModalOpen(false);
              }}
              className="p-1 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-700 border-none bg-transparent cursor-pointer flex items-center justify-center shrink-0 transition-colors"
            >
              <FiX size={13} />
            </button>
          )}
        </div>

        {/* ==================================================== */}
        {/*   ZOHO STYLE DROPDOWN ADVANCED SEARCH PANEL (BELOW)  */}
        {/* ==================================================== */}
        {isSearchModalOpen && (
          <div
            ref={searchModalRef}
            className="fixed inset-x-2 top-[58px] sm:absolute sm:top-[calc(100%+8px)] sm:left-0 sm:right-0 sm:inset-x-auto bg-white/98 backdrop-blur-[24px] rounded-2xl shadow-[0_24px_48px_-12px_rgba(15,23,42,0.22)] border border-slate-200/90 flex flex-col z-[2100] animate-in fade-in slide-in-from-top-2 duration-200 max-h-[78vh] sm:max-h-[520px] overflow-visible"
          >
            {/* Advanced Filters Row - overflow-visible so dropdowns pop over content */}
            <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2.5 bg-slate-50/95 border-b border-slate-200/80 select-none shrink-0 relative z-[2200] overflow-visible flex-wrap sm:flex-nowrap">

              {/* Filter 1: Location */}
              <div className="relative dropdown-pill shrink-0">
                <button
                  onClick={() => {
                    setShowLocationDropdown(!showLocationDropdown);
                    setShowTypeDropdown(false);
                    setShowDateDropdown(false);
                    setShowCreatorDropdown(false);
                    setShowSearchDropdown(false);
                  }}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-[10px] sm:text-[11px] font-bold transition-all border cursor-pointer whitespace-nowrap ${selectedLocation !== "all"
                      ? "bg-blue-600 border-blue-500 text-white shadow-xs"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                >
                  <FiMapPin size={11} />
                  <span>
                    {selectedLocation === "all" ? "All Location" : getLocationLabel(selectedLocation)}
                  </span>
                  <FiChevronDown size={10} className={showLocationDropdown ? "rotate-180" : ""} />
                </button>
                {showLocationDropdown && (
                  <div className="absolute top-[calc(100%+6px)] left-0 bg-white border border-slate-200 rounded-xl shadow-2xl py-1.5 w-[145px] sm:w-[155px] z-[2500] flex flex-col gap-0.5 animate-in fade-in slide-in-from-top-2 duration-150">
                    <button
                      onClick={() => { setSelectedLocation("all"); setShowLocationDropdown(false); }}
                      className="px-3 py-1.5 text-[10.5px] font-bold text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full"
                    >
                      All Location
                    </button>
                    <button
                      onClick={() => { setSelectedLocation("myfiles"); setShowLocationDropdown(false); }}
                      className="px-3 py-1.5 text-[10.5px] font-bold text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full"
                    >
                      My Files
                    </button>
                    <button
                      onClick={() => { setSelectedLocation("shared"); setShowLocationDropdown(false); }}
                      className="px-3 py-1.5 text-[10.5px] font-bold text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full"
                    >
                      Shared with me
                    </button>
                    {hasGeneralPageAccess && (
                      <button
                        onClick={() => { setSelectedLocation("general"); setShowLocationDropdown(false); }}
                        className="px-3 py-1.5 text-[10.5px] font-bold text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full"
                      >
                        General
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Filter 2: File Types */}
              <div className="relative dropdown-pill shrink-0">
                <button
                  onClick={() => {
                    setShowTypeDropdown(!showTypeDropdown);
                    setShowLocationDropdown(false);
                    setShowDateDropdown(false);
                    setShowCreatorDropdown(false);
                    setShowSearchDropdown(false);
                  }}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-[10px] sm:text-[11px] font-bold transition-all border cursor-pointer whitespace-nowrap ${selectedType !== "all"
                      ? "bg-blue-600 border-blue-500 text-white shadow-xs"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                >
                  <FiFileText size={11} />
                  <span>
                    {selectedType === "all" ? "All File Types" : selectedType.toUpperCase()}
                  </span>
                  <FiChevronDown size={10} className={showTypeDropdown ? "rotate-180" : ""} />
                </button>
                {showTypeDropdown && (
                  <div className="absolute top-[calc(100%+6px)] left-0 sm:left-0 bg-white border border-slate-200 rounded-xl shadow-2xl py-1.5 w-[155px] sm:w-[165px] z-[2500] flex flex-col gap-0.5 animate-in fade-in slide-in-from-top-2 duration-150">
                    {[
                      { id: "all", label: "All File Types" },
                      { id: "spreadsheets", label: "Spreadsheets" },
                      { id: "pdf", label: "PDF Documents" },
                      { id: "word", label: "Word Documents" },
                      { id: "images", label: "Images" },
                      { id: "text", label: "Text Files" },
                      { id: "archives", label: "Archives" }
                    ].map(t => (
                      <button
                        key={t.id}
                        onClick={() => { setSelectedType(t.id); setShowTypeDropdown(false); }}
                        className="px-3 py-1.5 text-[10.5px] font-bold text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full"
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Filter 3: Dates */}
              <div className="relative dropdown-pill shrink-0">
                <button
                  onClick={() => {
                    setShowDateDropdown(!showDateDropdown);
                    setShowLocationDropdown(false);
                    setShowTypeDropdown(false);
                    setShowCreatorDropdown(false);
                    setShowSearchDropdown(false);
                  }}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-[10px] sm:text-[11px] font-bold transition-all border cursor-pointer whitespace-nowrap ${selectedDate !== "all"
                      ? "bg-blue-600 border-blue-500 text-white shadow-xs"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                >
                  <FiCalendar size={11} />
                  <span>
                    {selectedDate === "all" ? "All Dates" : selectedDate.replace("_", " ")}
                  </span>
                  <FiChevronDown size={10} className={showDateDropdown ? "rotate-180" : ""} />
                </button>
                {showDateDropdown && (
                  <div className="absolute top-[calc(100%+6px)] left-0 sm:left-0 max-sm:right-0 max-sm:left-auto bg-white border border-slate-200 rounded-xl shadow-2xl py-1.5 w-[145px] sm:w-[155px] z-[2500] flex flex-col gap-0.5 animate-in fade-in slide-in-from-top-2 duration-150">
                    {[
                      { id: "all", label: "All Dates" },
                      { id: "today", label: "Today" },
                      { id: "yesterday", label: "Yesterday" },
                      { id: "this_week", label: "This Week" },
                      { id: "this_month", label: "This Month" }
                    ].map(d => (
                      <button
                        key={d.id}
                        onClick={() => { setSelectedDate(d.id); setShowDateDropdown(false); }}
                        className="px-3 py-1.5 text-[10.5px] font-bold text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full"
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Filter 4: Creator */}
              <div className="relative dropdown-pill shrink-0">
                <button
                  onClick={() => {
                    setShowCreatorDropdown(!showCreatorDropdown);
                    setShowLocationDropdown(false);
                    setShowTypeDropdown(false);
                    setShowDateDropdown(false);
                    setShowSearchDropdown(false);
                  }}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-[10px] sm:text-[11px] font-bold transition-all border cursor-pointer whitespace-nowrap ${selectedCreator !== "all"
                      ? "bg-blue-600 border-blue-500 text-white shadow-xs"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                >
                  <FiUser size={11} />
                  <span>
                    {selectedCreator === "all"
                      ? "Created by"
                      : selectedCreator === "me"
                        ? "Me"
                        : (usersList.find(u => Number(u.id) === Number(selectedCreator))?.email || "Creator")}
                  </span>
                  <FiChevronDown size={10} className={showCreatorDropdown ? "rotate-180" : ""} />
                </button>
                {showCreatorDropdown && (
                  <div className="absolute top-[calc(100%+6px)] right-0 sm:left-0 sm:right-auto bg-white border border-slate-200 rounded-xl shadow-2xl py-1.5 w-[190px] sm:w-[210px] max-h-[220px] overflow-y-auto z-[2500] flex flex-col gap-0.5 animate-in fade-in slide-in-from-top-2 duration-150">
                    <button
                      onClick={() => { setSelectedCreator("all"); setShowCreatorDropdown(false); }}
                      className="px-3 py-1.5 text-[10.5px] font-bold text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full shrink-0"
                    >
                      All Creators
                    </button>
                    <button
                      onClick={() => { setSelectedCreator("me"); setShowCreatorDropdown(false); }}
                      className="px-3 py-1.5 text-[10.5px] font-bold text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full shrink-0"
                    >
                      Me
                    </button>
                    {usersList.filter(u => u.id !== decoded.userId).map(u => (
                      <button
                        key={u.id}
                        onClick={() => { setSelectedCreator(u.id); setShowCreatorDropdown(false); }}
                        className="px-3 py-1.5 text-[10.5px] font-medium text-left hover:bg-blue-50/70 hover:text-blue-600 text-slate-800 cursor-pointer border-none bg-transparent w-full truncate animate-in fade-in duration-100"
                        title={u.email}
                      >
                        {`${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Reset Filters button */}
              {(selectedLocation !== "all" || selectedType !== "all" || selectedDate !== "all" || selectedCreator !== "all" || searchQuery) && (
                <button
                  onClick={() => {
                    setSelectedLocation("all");
                    setSelectedType("all");
                    setSelectedDate("all");
                    setSelectedCreator("all");
                    setSearchQuery("");
                  }}
                  className="px-2 py-1 text-[10px] font-bold text-red-500 hover:text-red-700 bg-transparent border-none cursor-pointer flex items-center gap-1 shrink-0 ml-auto whitespace-nowrap"
                >
                  <FiFilter size={10} /> Clear
                </button>
              )}
            </div>

            {/* Tree-like Drill Down Results Container - STRICT HEIGHT FOR SCROLLBAR */}
            <div className="bg-transparent p-2.5 sm:p-4 flex flex-col gap-2.5 sm:gap-3 rounded-b-2xl max-h-[45vh] sm:max-h-[380px] overflow-y-auto relative z-[1900]">
              {searchLoading ? (
                <div className="flex flex-col items-center justify-center py-20 gap-3">
                  <div className="w-8 h-8 rounded-full border-4 border-slate-200/40 border-t-blue-500 animate-spin" />
                  <span className="text-slate-500 text-xs font-semibold">Deep scanning documents...</span>
                </div>
              ) : searchQuery && searchResults.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center select-none">
                  <div className="w-12 h-12 rounded-full bg-white/40 flex items-center justify-center text-slate-400 mb-3">
                    <FiSearch size={22} />
                  </div>
                  <h6 className="text-[13px] font-bold text-slate-700 m-0">No documents matched</h6>
                  <p className="text-slate-500 text-[11px] max-w-[280px] mt-1 mb-0 leading-relaxed">
                    Try broad keyword terms or change the location and filter options above.
                  </p>
                </div>
              ) : !searchQuery ? (
                <div className="flex flex-col items-center justify-center py-20 text-center select-none text-slate-450 text-xs font-medium">
                  Type query to search filenames and deep contents
                </div>
              ) : (
                searchResults.map(file => {
                  const hasSnippets = file.content_matches && file.content_matches.length > 0;
                  const isExpanded = expandedFiles[file.id];

                  return (
                    <div
                      key={file.id}
                      className="bg-white/80 hover:bg-white/95 border border-white/60 rounded-xl overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.03)] flex flex-col transition-all duration-150 shrink-0"
                    >
                      {/* Document Details Row */}
                      <div
                        onClick={() => !hasSnippets && handleResultClick(file)}
                        className={`flex items-center gap-3.5 p-3 select-none ${!hasSnippets ? "cursor-pointer hover:bg-white/60" : ""}`}
                      >
                        {/* Toggle Expand Arrow */}
                        {hasSnippets ? (
                          <button
                            onClick={(e) => toggleFileExpand(file.id, e)}
                            className="p-1 rounded hover:bg-white/40 text-slate-455 hover:text-slate-700 flex items-center justify-center cursor-pointer border-none bg-transparent shrink-0"
                          >
                            <FiChevronRight
                              size={14}
                              className={`transition-transform duration-200 ${isExpanded ? "rotate-90" : ""}`}
                            />
                          </button>
                        ) : (
                          <div className="w-6 h-6 shrink-0" />
                        )}

                        {/* File icon */}
                        <div className="w-9 h-9 rounded-lg bg-white/50 border border-white/45 flex items-center justify-center text-blue-505 shrink-0">
                          <FiFileText size={18} />
                        </div>

                        {/* Metadata details */}
                        <div className="flex-1 min-w-0 text-left">
                          <div className="font-bold text-[12.5px] text-slate-800 truncate" title={file.filename}>
                            {file.filename}
                          </div>
                          <div className="flex items-center gap-3 text-[10px] text-slate-500 font-semibold mt-0.5">
                            <span className="flex items-center gap-1 text-slate-505">
                              <FiUser size={11} className="text-slate-400" />
                              {file.owner_name}
                            </span>
                            <span>•</span>
                            <span>{getFileCategoryLabel(file.filename)}</span>
                            {hasSnippets && (
                              <>
                                <span>•</span>
                                <span className="text-blue-600 font-bold bg-blue-500/10 px-1.5 py-0.5 rounded-md">
                                  {file.content_matches.length} content match{file.content_matches.length > 1 ? "es" : ""}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Location Badge */}
                        <div className="shrink-0 flex flex-col items-end gap-1">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold tracking-wide uppercase ${file.location === "myfiles"
                              ? "bg-emerald-50 text-emerald-600 border border-emerald-100"
                              : file.location === "shared"
                                ? "bg-amber-50 text-amber-600 border border-amber-100"
                                : "bg-purple-50 text-purple-600 border border-purple-100"
                            }`}>
                            {getLocationLabel(file.location)}
                          </span>
                        </div>
                      </div>

                      {/* Snippets Indented List (Tree Child Nodes) */}
                      {hasSnippets && isExpanded && (
                        <div className="border-t border-white/20 bg-white/10 p-2 pl-14 flex flex-col gap-2">
                          {file.content_matches.map((match, mIdx) => (
                            <div
                              key={mIdx}
                              onClick={() => handleResultClick(file)}
                              className="group/snippet flex items-start gap-2.5 p-2 rounded-lg hover:bg-white/70 border border-transparent hover:border-white/30"
                            >
                              <div className="text-[10px] font-bold text-slate-500 bg-white/40 px-1.5 py-0.5 rounded mt-0.5 shrink-0 select-none">
                                {match.page} : Line {match.line}
                              </div>
                              <div className="flex-1 text-slate-600 text-[11.5px] leading-relaxed break-all font-medium text-left">
                                {highlightText(match.snippet, searchQuery)}
                              </div>
                              <div className="shrink-0 flex items-center justify-center opacity-0 group-hover/snippet:opacity-100 text-blue-500 transition-opacity">
                                <FiMaximize2 size={11} title="Preview at location" />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Results Footer summary */}
            {!searchLoading && searchQuery && searchResults.length > 0 && (
              <div className="bg-white/25 backdrop-blur-[2px] px-4 py-2 border-t border-white/20 text-[10.5px] text-slate-455 font-bold select-none text-left shrink-0">
                Found {searchResults.length} file{searchResults.length > 1 ? "s" : ""} matching criteria
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right area actions */}
      <div className="flex items-center gap-2.5 sm:gap-4 shrink-0 select-none">

        {/* Notification Bell */}
        <div
          onClick={togglePanel}
          className="notification-bell-btn relative cursor-pointer group w-8 h-8 rounded-full border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center transition-all shadow-sm"
        >
          <FiBell className="text-[15px] text-slate-500 group-hover:text-blue-600 transition-colors" />

          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full text-[8px] font-bold flex items-center justify-center leading-none border border-white shadow-sm select-none">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </div>

        {/* PROFILE ICON / AVATAR */}
        <div
          className="profile-wrapper relative cursor-pointer w-8 h-8 rounded-full border border-slate-200 overflow-hidden bg-gradient-to-br from-blue-100 to-indigo-100 flex items-center justify-center text-blue-600 font-semibold text-[11px] hover:border-blue-500 hover:shadow-sm transition-all"
          onClick={() => {
            navigate("/profile");
          }}
        >
          {decoded.profileImage || decoded.avatar ? (
            <img src={decoded.profileImage || decoded.avatar} alt="Profile" className="w-full h-full object-cover" />
          ) : userInitial ? (
            <span>{userInitial}</span>
          ) : (
            <FiUser className="text-sm" />
          )}
        </div>
      </div>

      {/* Notifications Dropdown Panel */}
      {isPanelOpen && (
        <div
          ref={panelRef}
          className="fixed inset-x-2 top-[56px] sm:absolute sm:top-[52px] sm:right-4 sm:left-auto sm:inset-x-auto w-auto sm:w-[380px] max-w-[calc(100vw-16px)] sm:max-w-[400px] h-[calc(100vh-80px)] sm:h-[550px] max-h-[calc(100vh-80px)] bg-white/95 sm:bg-white/95 backdrop-blur-[30px] rounded-2xl sm:rounded-[24px] shadow-[0_30px_60px_-15px_rgba(15,23,42,0.25)] border border-slate-200/80 flex flex-col z-[2200] overflow-hidden p-3.5 animate-in fade-in slide-in-from-top-4 duration-200"
        >
          {/* Panel Header */}
          <div className="flex justify-between items-center pb-2 bg-transparent select-none shrink-0 px-1">
            <div className="flex items-center gap-2">
              <h5 className="m-0 font-extrabold text-[#0f172a] text-[16px]">
                Notifications
              </h5>
              {unreadCount > 0 && (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#2563eb] text-[10.5px] font-bold text-white leading-none">
                  {unreadCount}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                className="text-[#2563eb] hover:text-[#1d4ed8] text-[12.5px] font-bold transition-colors cursor-pointer border-none bg-transparent"
                onClick={markAllAsRead}
              >
                Mark all read
              </button>
              <button
                onClick={() => setIsPanelOpen(false)}
                className="w-7 h-7 rounded-full bg-white/40 border border-white/45 hover:bg-white/60 flex items-center justify-center text-slate-500 hover:text-slate-700 transition cursor-pointer"
              >
                <FiX className="text-[14px]" />
              </button>
            </div>
          </div>

          {/* Tabs Row */}
          <div className="flex items-center gap-5 mt-2.5 mb-3.5 px-1 select-none shrink-0">
            <button
              onClick={() => setActiveFilter("all")}
              className={`inline-flex items-center justify-center px-4 py-1.5 rounded-full text-[12.5px] font-bold transition border-none cursor-pointer ${activeFilter === "all"
                  ? "bg-[#2563eb] text-white shadow-sm shadow-blue-500/10"
                  : "bg-transparent text-slate-500 hover:text-slate-800"
                }`}
            >
              All
            </button>
            <button
              onClick={() => setActiveFilter("unread")}
              className={`inline-flex items-center justify-center px-4 py-1.5 rounded-full text-[12.5px] font-bold transition border-none cursor-pointer ${activeFilter === "unread"
                  ? "bg-[#2563eb] text-white shadow-sm shadow-blue-500/10"
                  : "bg-transparent text-slate-500 hover:text-slate-800"
                }`}
            >
              Unread
            </button>
            <button
              onClick={() => setActiveFilter("read")}
              className={`inline-flex items-center justify-center px-4 py-1.5 rounded-full text-[12.5px] font-bold transition border-none cursor-pointer ${activeFilter === "read"
                  ? "bg-[#2563eb] text-white shadow-sm shadow-blue-500/10"
                  : "bg-transparent text-slate-500 hover:text-slate-800"
                }`}
            >
              Read
            </button>
          </div>

          {/* Scrollable Container */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden pr-0.5 flex flex-col gap-2.5">
            {notifications.filter(n => {
              if (activeFilter === "unread") return !n.is_read;
              if (activeFilter === "read") return !!n.is_read;
              return true;
            }).length === 0 ? (
              <div className="px-5 py-12 text-center text-slate-500 text-[12px] font-semibold bg-white/40 rounded-2xl border border-white/30">
                No {activeFilter !== "all" ? activeFilter : ""} notifications yet
              </div>
            ) : (
              notifications.filter(n => {
                if (activeFilter === "unread") return !n.is_read;
                if (activeFilter === "read") return !!n.is_read;
                return true;
              }).map((notif) => {
                const isExpanded = expandedNotifications[notif.id];

                return (
                  <div
                    key={notif.id}
                    className={`relative rounded-2xl p-3 border cursor-pointer transition-all duration-200 flex flex-col justify-between ${notif.is_read
                        ? "bg-white/45 border-white/30 hover:bg-white/55"
                        : "bg-[#eff5ff]/50 border-[#dbeafe]/60 hover:bg-[#eff5ff]/70"
                      }`}
                    onClick={(e) => {
                      if (!e.target.closest(".action-btn")) {
                        markAsRead(notif);
                        setExpandedNotifications((prev) => ({
                          ...prev,
                          [notif.id]: !prev[notif.id],
                        }));
                      }
                    }}
                  >
                    {/* Delete button (X) */}
                    <button
                      className="action-btn absolute top-3.5 right-3.5 text-slate-400 hover:text-slate-600 w-4 h-4 flex items-center justify-center transition-colors border-none bg-transparent cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm("Delete this notification?")) {
                          deleteNotification(notif.id);
                        }
                      }}
                      title="Delete"
                    >
                      <FiX className="text-[12px]" />
                    </button>

                    <div className="flex gap-3 items-start pr-5">
                      {/* Left side category/approval icon container */}
                      <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${notif.event_type === 'PENDING_APPROVAL'
                          ? 'bg-amber-50 border-amber-200 text-amber-600'
                          : notif.is_read
                            ? 'bg-slate-100 border-slate-200/60 text-slate-400'
                            : 'bg-blue-50 border-blue-200 text-[#2563eb]'
                        }`}>
                        {notif.event_type === 'PENDING_APPROVAL' ? (
                          <FiLayers className="text-[17px]" />
                        ) : (
                          <FiFileText className="text-[16px]" />
                        )}
                      </div>

                      {/* Content Column */}
                      <div className="flex-1 text-left min-w-0 flex flex-col gap-1.5">
                        {/* Status Badge & Unread Row */}
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          {notif.event_type === 'PENDING_APPROVAL' ? (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {notif.request_status === 'APPROVED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  <FiCheck size={10} /> Approved
                                </span>
                              ) : notif.request_status === 'REJECTED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                  <FiX size={10} /> Rejected
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300 animate-pulse">
                                  ⚡ Needs Decision
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Notification
                            </span>
                          )}

                          {!notif.is_read && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#2563eb]">
                              <span className="w-2 h-2 bg-[#2563eb] rounded-full shrink-0 animate-pulse" />
                              Unread
                            </span>
                          )}
                        </div>

                        {/* Title - clearly displayed without aggressive truncation */}
                        <h6 className="font-bold text-[13px] text-slate-900 leading-snug m-0 break-words">
                          {notif.title}
                        </h6>

                        {/* Message body with highlighted filename */}
                        <div
                          className={`break-words text-slate-600 text-xs leading-relaxed transition-all duration-200 ${isExpanded ? "" : "line-clamp-2"
                            }`}
                        >
                          {renderMessageWithFilenameHighlight(notif.message)}
                        </div>

                        {/* Quick Actions Bar for Approval Notifications */}
                        {notif.event_type === 'PENDING_APPROVAL' && (!notif.request_status || notif.request_status === 'PENDING') && (
                          <div className="action-btn pt-2 mt-1 border-t border-slate-200/70 flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
                            {/* Grid with 2 primary decision buttons */}
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRejectNoteOpenId(prev => prev === notif.id ? null : notif.id);
                                }}
                                disabled={actionLoadingId === notif.reference_id}
                                className="action-btn w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-[11.5px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 rounded-lg transition-all cursor-pointer active:scale-95 shadow-2xs"
                              >
                                <FiX size={13} className="text-rose-600" />
                                <span>Reject</span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleInlineDecision(notif, 'APPROVED');
                                }}
                                disabled={actionLoadingId === notif.reference_id}
                                className="action-btn w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-[11.5px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-all cursor-pointer shadow-xs active:scale-95"
                              >
                                {actionLoadingId === notif.reference_id ? (
                                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                ) : (
                                  <FiCheck size={13} />
                                )}
                                <span>Approve</span>
                              </button>
                            </div>

                            {/* Secondary helper: Quick View Document */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleQuickView(notif);
                              }}
                              className="action-btn w-full inline-flex items-center justify-center gap-1.5 py-1 px-2.5 text-[11px] font-semibold text-slate-600 hover:text-[#2563eb] bg-slate-50 hover:bg-blue-50/60 border border-slate-200/60 rounded-md transition-colors cursor-pointer"
                              title="Quick View Document / Resource"
                            >
                              <FiEye size={12} className="text-slate-500" />
                              <span>Quick Preview Resource</span>
                            </button>

                            {/* Inline Rejection Remarks Input Box */}
                            {rejectNoteOpenId === notif.id && (
                              <div className="action-btn mt-1 p-2.5 bg-rose-50/80 border border-rose-200 rounded-lg flex flex-col gap-1.5 animate-in fade-in zoom-in-95 duration-150" onClick={(e) => e.stopPropagation()}>
                                <span className="text-[10px] font-bold text-rose-800 uppercase tracking-wider">
                                  Rejection Reason / Remarks:
                                </span>
                                <input
                                  type="text"
                                  value={rejectComment}
                                  onChange={(e) => setRejectComment(e.target.value)}
                                  placeholder="Enter reason for rejection..."
                                  className="action-btn w-full h-[30px] px-2.5 text-[11.5px] border border-rose-300 rounded bg-white text-slate-800 outline-none focus:ring-1 focus:ring-rose-500 box-border"
                                  autoFocus
                                />
                                <div className="flex items-center justify-end gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectNoteOpenId(null);
                                      setRejectComment("");
                                    }}
                                    className="action-btn px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/60 rounded border-none cursor-pointer bg-transparent"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === notif.reference_id}
                                    onClick={() => handleInlineDecision(notif, 'REJECTED', rejectComment)}
                                    className="action-btn px-3 py-1 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded border-none cursor-pointer flex items-center gap-1 shadow-2xs"
                                  >
                                    {actionLoadingId === notif.reference_id ? "Rejecting..." : "Confirm Reject"}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Bottom Row (Date/Time with Clock icon) */}
                        <div className="flex items-center gap-1.5 text-[10.5px] text-slate-400 font-semibold mt-1 select-none">
                          <FiClock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{formatDate(notif.created_at)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer View All Link */}
          <div className="pt-3.5 mt-2 border-t border-white/20 text-center shrink-0">
            <button
              type="button"
              className="text-[#2563eb] hover:text-[#1d4ed8] text-[12.5px] font-bold border-none bg-transparent cursor-pointer"
              onClick={() => {
                setIsPanelOpen(false);
                navigate("/notifications");
              }}
            >
              View all notifications →
            </button>
          </div>
        </div>
      )}
    </header>
  );
};

export default Header;

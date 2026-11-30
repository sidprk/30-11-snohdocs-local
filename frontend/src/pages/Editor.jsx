import React, { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import { CheckCircle2, Loader2, AlertCircle, ChevronDown, User } from "lucide-react";
import { toast } from "react-toastify";
import logo from "../logo/cropped logo.webp";
import socket from "../socket";
import { broadcastDocumentUpdate } from "../utils/documentSync";

const loadOnlyOfficeScript = () => {
  return new Promise((resolve, reject) => {
    if (window.DocsAPI) {
      resolve();
      return;
    }

    const existingScript = document.getElementById("onlyoffice-api");

    if (existingScript) {
      existingScript.onload = resolve;
      return;
    }

    const script = document.createElement("script");
    script.id = "onlyoffice-api";
    script.src = "https://onlyoffice.snohai.com/web-apps/apps/api/documents/api.js";

    script.onload = () => resolve();
    script.onerror = () => reject(new Error("OnlyOffice API load failed"));

    document.body.appendChild(script);
  });
};

function Editor({ axiosInstance, API_URL }) {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const versionId = searchParams.get("versionId");
  const isViewMode = searchParams.get("view") === "true";
  const isUseTemplate = searchParams.get("useTemplate") === "true";
  const isTemplate =
    searchParams.get("type") === "template" ||
    searchParams.get("isTemplate") === "true" ||
    isUseTemplate;

  const queryToken = searchParams.get("token");
  const activeToken = queryToken || localStorage.getItem("token");

  const wrapperRef = useRef(null);
  const editorInstanceRef = useRef(null);
  const textareaRef = useRef(null);
  const mentionDropdownRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState(null);
  const [error, setError] = useState(null);
  const [versions, setVersions] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [openVersionMenuId, setOpenVersionMenuId] = useState(null);
  const dropdownRef = useRef(null);

  // COLLABORATORS / SHARED USERS (FOR @MENTIONS)
  const [collaborators, setCollaborators] = useState([]);
  const collaboratorsRef = useRef([]);

  // COMMENTS STATE
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState("");
  const [loadingComments, setLoadingComments] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentsTab, setCommentsTab] = useState("all"); // "all" | "mentions"

  // @MENTION AUTOCOMPLETE STATE
  const [showMentionMenu, setShowMentionMenu] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionMatchIndex, setMentionMatchIndex] = useState(-1);
  const [selectedMentionIndex, setSelectedMentionIndex] = useState(0);
  const [taggedUsers, setTaggedUsers] = useState([]); // Array of mentioned user objects

  // LIVE AUTO-SAVE & FORCE-SYNC STATE
  const [syncStatus, setSyncStatus] = useState(null); // null | "unsaved" | "saving" | "saved" | "error"
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [lastSavedLabel, setLastSavedLabel] = useState("");
  const [isForceSaving, setIsForceSaving] = useState(false);

  // TAB ID FOR MULTI-TAB CO-EDITING SESSIONS
  const tabIdRef = useRef(null);
  if (!tabIdRef.current) {
    try {
      let tid = sessionStorage.getItem("snoh_editor_tab_id");
      if (!tid) {
        tid = Math.random().toString(36).substring(2, 8);
        sessionStorage.setItem("snoh_editor_tab_id", tid);
      }
      tabIdRef.current = tid;
    } catch (e) {
      tabIdRef.current = Math.random().toString(36).substring(2, 8);
    }
  }

  // ACTIVE CO-EDITORS PRESENCE
  const [activeCoeditors, setActiveCoeditors] = useState([]);
  const [showCoeditorsMenu, setShowCoeditorsMenu] = useState(false);
  const coeditorsMenuTimerRef = useRef(null);

  const handleCoeditorsMouseEnter = () => {
    if (coeditorsMenuTimerRef.current) {
      clearTimeout(coeditorsMenuTimerRef.current);
      coeditorsMenuTimerRef.current = null;
    }
    setShowCoeditorsMenu(true);
  };

  const handleCoeditorsMouseLeave = () => {
    coeditorsMenuTimerRef.current = setTimeout(() => {
      setShowCoeditorsMenu(false);
    }, 250);
  };

  // Logged in user info
  const [currentUserId, setCurrentUserId] = useState(null);
  const [currentUserEmail, setCurrentUserEmail] = useState("");
  const [currentUserName, setCurrentUserName] = useState("");

  useEffect(() => {
    try {
      const qToken = searchParams.get("token");
      const userStr = localStorage.getItem("user");
      if (qToken) {
        const parts = qToken.split(".");
        if (parts.length === 3) {
          const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
          const email = payload.email || "";
          setCurrentUserId(`ext_${email ? email.replace(/[^a-zA-Z0-9_-]/g, "_") : (payload.tokenId || "external")}`);
          setCurrentUserEmail(email);
          setCurrentUserName(email || "External Collaborator");
        }
      } else if (userStr) {
        const u = JSON.parse(userStr);
        setCurrentUserId(u.id || u.userId);
        setCurrentUserEmail(u.email || "");
        setCurrentUserName(`${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email || "");
      }
    } catch (e) { }
  }, [searchParams]);

  /* ===============================
     LIVE CO-EDITORS PRESENCE SOCKET LISTENER
  =============================== */
  useEffect(() => {
    if (!id) return;

    const handleActiveDocumentUsers = (data) => {
      if (data && Number(data.documentId) === Number(id)) {
        console.log("👥 Active co-editors updated from socket:", data.users);
        setActiveCoeditors(data.users || []);
      }
    };

    const handleCoeditorsUpdated = (data) => {
      if (data && Number(data.documentId) === Number(id)) {
        console.log("👥 OnlyOffice co-editors ping received:", data.users);
      }
    };

    socket.on("activeDocumentUsers", handleActiveDocumentUsers);
    socket.on("coeditorsUpdated", handleCoeditorsUpdated);

    return () => {
      socket.off("activeDocumentUsers", handleActiveDocumentUsers);
      socket.off("coeditorsUpdated", handleCoeditorsUpdated);
    };
  }, [id]);

  useEffect(() => {
    if (!id || !currentUserId) return;

    socket.emit("joinDocument", {
      documentId: Number(id),
      tabId: tabIdRef.current,
      user: {
        id: currentUserId,
        name: currentUserName || "User",
        email: currentUserEmail,
      },
    });

    return () => {
      socket.emit("leaveDocument", {
        documentId: Number(id),
      });
    };
  }, [id, currentUserId, currentUserName, currentUserEmail]);

  const closeDropdowns = () => {
    setShowDropdown(false);
    setOpenVersionMenuId(null);
  };

  /* ===============================
     LOAD COLLABORATORS FOR @MENTIONS
  =============================== */
  const fetchCollaborators = async () => {
    if (!id) return;
    try {
      const token = activeToken;
      if (!token) return;
      const url = `${API_URL}/api/onlyoffice/document-users/${id}${isTemplate ? "?type=template" : ""}`;
      const res = await axiosInstance.get(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = res.data || [];
      setCollaborators(data);
      collaboratorsRef.current = data;
    } catch (err) {
      console.warn("Failed to fetch document collaborators:", err);
    }
  };

  useEffect(() => {
    fetchCollaborators();
  }, [id]);

  /* ===============================
     LOAD COMMENTS 
  =============================== */
  const fetchComments = async () => {
    if (!id) return;
    try {
      setLoadingComments(true);
      const token = activeToken;
      if (!token) return;
      const res = await axiosInstance.get(
        `${API_URL}/api/onlyoffice/comments/${id}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      setComments(res.data || []);
    } catch (err) {
      console.warn("Failed to fetch comments:", err);
    } finally {
      setLoadingComments(false);
    }
  };

  useEffect(() => {
    fetchComments();
  }, [id]);

  useEffect(() => {
    if (showComments) {
      fetchComments();
      fetchCollaborators();
    }
  }, [showComments]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        mentionDropdownRef.current &&
        !mentionDropdownRef.current.contains(e.target) &&
        textareaRef.current &&
        !textareaRef.current.contains(e.target)
      ) {
        setShowMentionMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  /* ===============================
     @MENTION INPUT DETECTION & AUTOCOMPLETE
  =============================== */
  const handleCommentChange = (e) => {
    const val = e.target.value;
    setCommentText(val);

    const cursorPos = e.target.selectionStart;
    const textBeforeCursor = val.slice(0, cursorPos);
    const lastAtIndex = textBeforeCursor.lastIndexOf("@");

    if (lastAtIndex !== -1) {
      // Check if @ is at start or preceded by whitespace
      const charBeforeAt = lastAtIndex > 0 ? textBeforeCursor[lastAtIndex - 1] : " ";
      if (/\s/.test(charBeforeAt) || lastAtIndex === 0) {
        const query = textBeforeCursor.slice(lastAtIndex + 1);

        // Check if this @ is part of an already tagged user
        const isAlreadyTagged = taggedUsers.some((u) => {
          const uName = u.name || `${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email;
          return query.startsWith(`${uName} `) || query === uName;
        });

        // Only search if not newline, not an already tagged user followed by space, and query has no multiple consecutive spaces
        if (!query.includes("\n") && !isAlreadyTagged && !query.includes("  ")) {
          const q = query.toLowerCase().trim();
          const matching = collaborators.filter((u) => {
            if (!q) return true;
            const fullName = `${u.firstname || ""} ${u.lastname || ""}`.trim().toLowerCase();
            const name = (u.name || "").toLowerCase();
            const email = (u.email || "").toLowerCase();
            return fullName.includes(q) || name.includes(q) || email.includes(q);
          });

          if (matching.length > 0) {
            setMentionQuery(query);
            setMentionMatchIndex(lastAtIndex);
            setShowMentionMenu(true);
            setSelectedMentionIndex(0);
            return;
          }
        }
      }
    }

    setShowMentionMenu(false);
    setMentionQuery("");
    setMentionMatchIndex(-1);
  };

  const filteredCollaborators = collaborators.filter((u) => {
    if (!mentionQuery) return true;
    const q = mentionQuery.toLowerCase().trim();
    const fullName = `${u.firstname || ""} ${u.lastname || ""}`.trim().toLowerCase();
    const name = (u.name || "").toLowerCase();
    const email = (u.email || "").toLowerCase();
    return fullName.includes(q) || name.includes(q) || email.includes(q);
  });

  const selectMentionUser = (user) => {
    if (!user || mentionMatchIndex === -1) return;

    const mentionName = user.name || `${user.firstname || ""} ${user.lastname || ""}`.trim() || user.email;
    const beforeMention = commentText.slice(0, mentionMatchIndex);
    const cursorPos = textareaRef.current?.selectionStart || commentText.length;
    const afterMention = commentText.slice(cursorPos);

    const newText = `${beforeMention}@${mentionName} ${afterMention}`;
    setCommentText(newText);
    setTaggedUsers((prev) => {
      if (prev.some((u) => u.id === user.id)) return prev;
      return [...prev, user];
    });
    setShowMentionMenu(false);
    setMentionQuery("");
    setMentionMatchIndex(-1);

    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const nextPos = beforeMention.length + mentionName.length + 2;
        textareaRef.current.setSelectionRange(nextPos, nextPos);
      }
    }, 10);
  };

  const handleCommentKeyDown = (e) => {
    if (showMentionMenu && filteredCollaborators.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedMentionIndex((prev) => (prev + 1) % filteredCollaborators.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedMentionIndex((prev) =>
          prev === 0 ? filteredCollaborators.length - 1 : prev - 1
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        selectMentionUser(filteredCollaborators[selectedMentionIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setShowMentionMenu(false);
        return;
      }
    }

    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleAddComment();
    }
  };

  /* ===============================
     ADD COMMENT
  =============================== */
  const handleAddComment = async (e) => {
    e?.preventDefault();
    if (!commentText.trim()) return;

    try {
      setSubmittingComment(true);
      const token = activeToken;

      // Extract mentioned user IDs from tagged users or parsed text
      const mentionedIds = taggedUsers
        .filter((u) => commentText.includes(`@${u.name}`) || commentText.includes(`@${u.firstname}`) || commentText.includes(`@${u.email}`))
        .map((u) => u.id);

      const res = await axiosInstance.post(
        `${API_URL}/api/onlyoffice/comments/${id}`,
        {
          comment: commentText.trim(),
          version_id: versionId || null,
          mentionedUserIds: mentionedIds,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      setComments((prev) => [res.data, ...prev]);
      setCommentText("");
      setTaggedUsers([]);
      setShowMentionMenu(false);
    } catch (err) {
      console.error("Failed to add comment:", err);
      alert("Failed to post comment");
    } finally {
      setSubmittingComment(false);
    }
  };

  const getInitials = (name) => {
    if (!name) return "U";
    const parts = name.trim().split(" ");
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  };

  const getRoleBadgeStyle = (role) => {
    switch (String(role).toLowerCase()) {
      case "owner":
        return { background: "#fef3c7", color: "#92400e", border: "1px solid #fde68a" };
      case "editor":
        return { background: "#dbeafe", color: "#1e40af", border: "1px solid #bfdbfe" };
      case "viewer":
        return { background: "#f3f4f6", color: "#4b5563", border: "1px solid #e5e7eb" };
      case "super admin":
        return { background: "#fce7f3", color: "#9d174d", border: "1px solid #fbcfe8" };
      default:
        return { background: "#f3f4f6", color: "#4b5563", border: "1px solid #e5e7eb" };
    }
  };

  // Highlight @mentions in comment text
  const renderCommentContent = (text) => {
    if (!text) return "";
    const mentionRegex = /(@[a-zA-Z0-9._\s-]+(?:\s+[a-zA-Z0-9._-]+)?)/g;
    const parts = text.split(mentionRegex);

    return parts.map((part, i) => {
      if (part.startsWith("@")) {
        return (
          <span
            key={i}
            style={{
              color: "#1d4ed8",
              background: "#eff6ff",
              fontWeight: "600",
              padding: "1px 6px",
              borderRadius: "4px",
              border: "1px solid #dbeafe",
              display: "inline-block",
              margin: "0 2px",
            }}
          >
            {part}
          </span>
        );
      }
      return part;
    });
  };

  /* ===============================
     LOAD VERSION LIST
  =============================== */
  const fetchVersions = async () => {
    try {
      const token = activeToken;
      if (!token) return;

      let versionsUrl = `${API_URL}/api/onlyoffice/versions/${id || versionId}`;
      if (isTemplate) {
        versionsUrl += `${versionsUrl.includes("?") ? "&" : "?"}type=template`;
      }

      const res = await axiosInstance.get(versionsUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = res.data;
      setVersions(data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (!showDropdown) return;
    fetchVersions();
  }, [showDropdown]);

  /* ===============================
     RELATIVE TIME COUNTER FOR AUTO-SAVE
  =============================== */
  useEffect(() => {
    const updateLabel = () => {
      if (!lastSavedAt) return;
      const diffSec = Math.floor((Date.now() - new Date(lastSavedAt).getTime()) / 1000);
      if (diffSec < 45) {
        setLastSavedLabel("Just now");
      } else if (diffSec < 90) {
        setLastSavedLabel("1m ago");
      } else if (diffSec < 3600) {
        setLastSavedLabel(`${Math.floor(diffSec / 60)}m ago`);
      } else {
        setLastSavedLabel(`${Math.floor(diffSec / 3600)}h ago`);
      }
    };

    updateLabel();
    const interval = setInterval(updateLabel, 15000);
    return () => clearInterval(interval);
  }, [lastSavedAt]);

  /* ===============================
     OFFICIAL ONLYOFFICE SAVE HANDLER
     Triggered when user clicks OnlyOffice official Save icon or presses Ctrl+S.
     Executes force-save, waits 2.5s for version generation,
     refreshes version list, and displays "Your version is created" toast.
  =============================== */
  const handleOfficialSave = async () => {
    if (isForceSaving || !config) return;
    try {
      setIsForceSaving(true);
      setSyncStatus("saving");

      const token = activeToken;
      const activeKey = config?.document?.key;

      let url = `${API_URL}/api/onlyoffice/forcesave/${id}`;
      if (isTemplate) {
        url += "?type=template";
      }

      const res = await axiosInstance.post(
        url,
        { key: activeKey },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      console.log("Official save command response:", res.data);

      // ⏳ Process for 2.5 seconds (2-3 seconds as requested)
      await new Promise((resolve) => setTimeout(resolve, 2500));

      // Refresh versions drawer so the new version shows up immediately
      await fetchVersions();

      // 🚀 Real-time cross-tab & socket broadcast
      broadcastDocumentUpdate({
        type: "versionCreated",
        documentId: Number(id),
        isTemplate: !!isTemplate,
        timestamp: Date.now()
      });

      setSyncStatus("saved");
      setLastSavedAt(new Date());
      setLastSavedLabel("Just now");

      if (isUseTemplate) {
        toast.success("Document created and saved successfully!");
      } else if (isTemplate) {
        toast.success("Template changes saved successfully!");
      } else {
        toast.success("Your version is created successfully!");
      }
    } catch (err) {
      console.error("OnlyOffice official save error:", err);
      if (err.response?.data?.code === 4) {
        setSyncStatus("saved");
        setLastSavedAt(new Date());
        setLastSavedLabel("Just now");
        toast.info("Document is already up to date.");
      } else {
        setSyncStatus("error");
        toast.error(err.response?.data?.message || "Failed to save version to Snoh DMS");
      }
    } finally {
      setIsForceSaving(false);
    }
  };

  const handleOfficialSaveRef = useRef(handleOfficialSave);
  useEffect(() => {
    handleOfficialSaveRef.current = handleOfficialSave;
  });

  /* ===============================
     KEYBOARD SHORTCUT: CTRL+S / CMD+S
  =============================== */
  useEffect(() => {
    const handleSaveShortcut = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (handleOfficialSaveRef.current) {
          handleOfficialSaveRef.current();
        }
      }
    };
    window.addEventListener("keydown", handleSaveShortcut);
    return () => window.removeEventListener("keydown", handleSaveShortcut);
  }, []);

  /* ===============================
     REAL-TIME VERSION SOCKET LISTENER
  =============================== */
  useEffect(() => {
    const handleVersionCreated = (data) => {
      if (data && Number(data.documentId) === Number(id)) {
        fetchVersions();
      }
    };
    socket.on("versionCreated", handleVersionCreated);
    return () => socket.off("versionCreated", handleVersionCreated);
  }, [id]);

  /* ===============================
     LOAD CONFIG
  =============================== */
  useEffect(() => {
    if (!id) return;

    const loadConfig = async () => {
      try {
        setLoading(true);

        const token = searchParams.get("token") || localStorage.getItem("token");

        await loadOnlyOfficeScript();

        let url = versionId
          ? `${API_URL}/api/onlyoffice/config/${id}?versionId=${versionId}${isViewMode ? "&view=true" : ""}`
          : `${API_URL}/api/onlyoffice/config/${id}${isViewMode ? "?view=true" : ""}`;

        if (tabIdRef.current) {
          url += `${url.includes("?") ? "&" : "?"}tab=${encodeURIComponent(tabIdRef.current)}`;
        }

        const queryToken = searchParams.get("token");
        if (queryToken) {
          url += `${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(queryToken)}`;
        }

        if (isUseTemplate) {
          const customName = searchParams.get("customName");
          url += `${url.includes("?") ? "&" : "?"}useTemplate=true`;
          if (customName) {
            url += `&customName=${encodeURIComponent(customName)}`;
          }
        } else if (isTemplate) {
          url += `${url.includes("?") ? "&" : "?"}type=template`;
        }

        const res = await axiosInstance.get(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });

        const configData = res.data;
        if (configData.collaborators) {
          setCollaborators(configData.collaborators);
          collaboratorsRef.current = configData.collaborators;
        }

        if (configData.editorConfig?.user) {
          const u = configData.editorConfig.user;
          if (u.id) setCurrentUserId(u.id);
          if (u.name) setCurrentUserName(u.name);
          if (u.email) setCurrentUserEmail(u.email);
        }

        setConfig(configData);
        setLoading(false);
      } catch (err) {
        console.error(err);
        setError(err.message);
        setLoading(false);
      }
    };

    loadConfig();
  }, [id, versionId, isViewMode]);

  useEffect(() => {
    if (config?.document?.title) {
      document.title = `${config.document.title} - SnohDocs`;
    }
    return () => {
      document.title = "SnohDocs";
    };
  }, [config]);

  const formatDate = (dateString) => {
    if (!dateString) return "";

    const date = new Date(dateString);

    return date.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  /* ===============================
     INIT ONLYOFFICE EDITOR WITH EVENTS
  =============================== */
  useEffect(() => {
    if (!config || !window.DocsAPI || !wrapperRef.current) return;

    if (editorInstanceRef.current) {
      try {
        editorInstanceRef.current.destroyEditor();
      } catch (e) { }
      editorInstanceRef.current = null;
    }

    wrapperRef.current.innerHTML = "";

    const editorId = `onlyoffice-editor-${id}-${versionId || "original"}-${isViewMode ? "view" : "edit"}`;

    const editorDiv = document.createElement("div");
    editorDiv.id = editorId;
    editorDiv.style.width = "100%";
    editorDiv.style.height = "100%";

    wrapperRef.current.appendChild(editorDiv);

    // Merge ONLYOFFICE events for @mentions, sync state, and notify support
    const editorConfigWithEvents = {
      ...config,
      editorConfig: {
        ...(config.editorConfig || {}),
        coEditing: {
          mode: "fast",
          change: false,
        },
      },
      events: {
        ...(config.events || {}),
        onDocumentReady: () => {
          console.log("OnlyOffice onDocumentReady event triggered");
          const currentList = collaboratorsRef.current || [];
          if (editorInstanceRef.current && currentList.length > 0) {
            try {
              editorInstanceRef.current.setUsers({
                users: currentList.map((u) => ({
                  id: String(u.id),
                  name: u.name || `${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email,
                  email: u.email,
                })),
              });
            } catch (e) { }
          }
        },
        onCollaborativeChanges: () => {
          console.log("OnlyOffice onCollaborativeChanges event triggered");
        },
        onDocumentStateChange: (event) => {
          console.log("OnlyOffice onDocumentStateChange event triggered:", event);
          // Auto-save is handled live in background; do not show unsaved toast badge
        },
        onRequestSave: () => {
          console.log("OnlyOffice onRequestSave event triggered from official Save button");
          if (handleOfficialSaveRef.current) {
            handleOfficialSaveRef.current();
          }
        },
        onRequestUsers: (event) => {
          console.log("OnlyOffice onRequestUsers event triggered:", event);
          const currentList = collaboratorsRef.current || [];
          if (editorInstanceRef.current && currentList.length > 0) {
            try {
              editorInstanceRef.current.setUsers({
                users: currentList.map((u) => ({
                  id: String(u.id),
                  name: u.name || `${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email,
                  email: u.email,
                })),
              });
            } catch (e) { }
          }
        },
        onRequestSendNotify: (event) => {
          console.log("OnlyOffice onRequestSendNotify event triggered:", event);
          if (event && event.data) {
            const token = activeToken;
            axiosInstance
              .post(
                `${API_URL}/api/onlyoffice/notify-mention/${id}`,
                {
                  message: event.data.message || "Mentioned you in a document comment",
                  emails: event.data.emails || [],
                  action: event.data.action || "comment",
                },
                {
                  headers: { Authorization: `Bearer ${token}` },
                }
              )
              .catch((err) => console.error("Error sending mention notification:", err));
          }
        },
      },
    };

    editorInstanceRef.current = new window.DocsAPI.DocEditor(
      editorId,
      editorConfigWithEvents
    );

    return () => {
      if (editorInstanceRef.current) {
        try {
          editorInstanceRef.current.destroyEditor();
        } catch (e) { }
        editorInstanceRef.current = null;
      }
    };
  }, [config]);

  // Keep OnlyOffice collaborators updated whenever collaborators state changes
  useEffect(() => {
    if (editorInstanceRef.current && collaborators.length > 0) {
      try {
        editorInstanceRef.current.setUsers({
          users: collaborators.map((u) => ({
            id: String(u.id),
            name: u.name || `${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email,
            email: u.email,
          })),
        });
      } catch (e) { }
    }
  }, [collaborators]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (!dropdownRef.current?.contains(event.target)) {
        closeDropdowns();
      }
      if (mentionDropdownRef.current && !mentionDropdownRef.current.contains(event.target)) {
        setShowMentionMenu(false);
      }
    };

    const handleIframeClick = () => {
      const active = document.activeElement;
      if (active && active.tagName === "IFRAME") {
        closeDropdowns();
        setShowMentionMenu(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("blur", handleIframeClick);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("blur", handleIframeClick);
    };
  }, []);

  const handleVersionSelect = (item) => {
    setShowDropdown(false);

    if (item.type === "original") {
      if (!versionId) {
        if (editorInstanceRef.current) {
          try {
            editorInstanceRef.current.destroyEditor();
          } catch { }
          editorInstanceRef.current = null;
        }
        navigate(`/editor/${id}`, { replace: true });
      } else {
        navigate(`/editor/${id}`, { replace: true });
      }
    } else {
      navigate(`/editor/${id}?versionId=${item.id}`, { replace: true });
    }
  };

  const handleRestore = (v) => {
    setShowDropdown(false);

    if (v.type === "original") {
      if (!versionId) {
        if (editorInstanceRef.current) {
          try {
            editorInstanceRef.current.destroyEditor();
          } catch { }
          editorInstanceRef.current = null;
        }
        navigate(`/editor/${id}`, { replace: true });
      } else {
        navigate(`/editor/${id}`, { replace: true });
      }
    } else {
      navigate(`/editor/${id}?versionId=${v.id}`, { replace: true });
    }

    setOpenVersionMenuId(null);
  };

  const handleView = (v) => {
    if (v.type === "original") {
      navigate(`/editor/${id}?view=true`);
    } else {
      navigate(`/editor/${id}?versionId=${v.id}&view=true`);
    }

    setShowDropdown(false);
    setOpenVersionMenuId(null);
  };

  const handleDownload = async (v) => {
    try {
      const token = activeToken;
      const type = v.type === "original" ? "original" : "version";

      const response = await axiosInstance.get(
        `${API_URL}/api/onlyoffice/download/${type}/${v.id}`,
        {
          responseType: "blob",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const blob = response.data;
      const url = window.URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = v.filename;

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Download error:", err);
      alert("Download failed.");
    }

    setOpenVersionMenuId(null);
  };

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === "Escape") {
        setShowDropdown(false);
        setOpenVersionMenuId(null);
        setShowMentionMenu(false);
      }
    };

    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, []);

  useEffect(() => {
    return () => {
      if (editorInstanceRef.current) {
        try {
          editorInstanceRef.current.destroyEditor();
        } catch (e) { }
        editorInstanceRef.current = null;
      }
    };
  }, []);

  // Filter comments for current user mentions
  const myMentions = comments.filter((c) => {
    if (!c.comment) return false;
    const lower = c.comment.toLowerCase();
    const matchesName = currentUserName && lower.includes(`@${currentUserName.toLowerCase()}`);
    const matchesEmail = currentUserEmail && lower.includes(`@${currentUserEmail.toLowerCase()}`);
    return matchesName || matchesEmail;
  });

  const displayedComments = commentsTab === "mentions" ? myMentions : comments;

  if (loading) return <div>Loading editor...</div>;
  if (error) return <div style={{ color: "red" }}>{error}</div>;

  return (
    <div style={{ position: "fixed", inset: 0 }}>
      {/* ONLYOFFICE LOGO HIDER */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "110px",
          height: "22px",
          background: "#f5f5f5",
          zIndex: 9999,
          pointerEvents: "none",
        }}
      />

      {/* YOUR CUSTOM LOGO */}
      <div
        style={{
          position: "absolute",
          top: 2,
          left: 5,
          zIndex: 10000,
          display: "flex",
          alignItems: "center",
          pointerEvents: "none",
        }}
      >
        <img
          src={logo}
          alt="logo"
          style={{
            height: "18px",
            objectFit: "contain",
          }}
        />
      </div>

      {/* HEADER CONTROLS (SYNC BADGE, SAVE NOW, COMMENTS & VERSIONS) */}
      <div
        style={{
          position: "absolute",
          top: 30,
          right: 210,
          zIndex: 10000,
          height: "32px",
          display: "flex",
          alignItems: "center",
          gap: "8px",
        }}
      >
        {/* 👥 REAL-TIME ACTIVE CO-EDITORS PRESENCE PILL & HOVER DROPDOWN */}
        {activeCoeditors.length > 0 && (
          <div
            onMouseEnter={handleCoeditorsMouseEnter}
            onMouseLeave={handleCoeditorsMouseLeave}
            style={{ position: "relative" }}
          >
            {/* Presence Pill */}
            <div
              onClick={() => setShowCoeditorsMenu((prev) => !prev)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "4px 10px 4px 8px",
                borderRadius: "20px",
                background: showCoeditorsMenu ? "#f8fafc" : "#ffffff",
                border: "1px solid #e2e8f0",
                boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                fontSize: "12px",
                height: "28px",
                cursor: "pointer",
                userSelect: "none",
                transition: "all 0.2s ease",
              }}
              title="Click or hover to view active co-editors"
            >
              {/* Live green pulse dot */}
              <span style={{ position: "relative", display: "inline-flex", height: "8px", width: "8px" }}>
                <span
                  style={{
                    position: "absolute",
                    inset: 0,
                    borderRadius: "50%",
                    background: "#22c55e",
                    opacity: 0.75,
                    animation: "ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite",
                  }}
                />
                <span
                  style={{
                    position: "relative",
                    borderRadius: "50%",
                    height: "8px",
                    width: "8px",
                    background: "#16a34a",
                  }}
                />
              </span>

              <span style={{ color: "#334155", fontWeight: "600", fontSize: "11px", whiteSpace: "nowrap" }}>
                {activeCoeditors.length} {activeCoeditors.length === 1 ? "co-editor" : "co-editors"}
              </span>

              <ChevronDown
                size={12}
                style={{
                  color: "#64748b",
                  transform: showCoeditorsMenu ? "rotate(180deg)" : "rotate(0deg)",
                  transition: "transform 0.2s ease",
                  marginLeft: "-2px",
                }}
              />
            </div>

            {/* Hover Dropdown Menu */}
            {showCoeditorsMenu && (
              <div
                style={{
                  position: "absolute",
                  top: "calc(100% + 6px)",
                  left: "0",
                  minWidth: "260px",
                  maxWidth: "320px",
                  background: "#ffffff",
                  borderRadius: "10px",
                  boxShadow: "0 10px 25px -5px rgba(0,0,0,0.15), 0 8px 10px -6px rgba(0,0,0,0.1)",
                  border: "1px solid #e2e8f0",
                  padding: "8px 0",
                  zIndex: 10005,
                  animation: "fadeIn 0.15s ease",
                }}
              >
                {/* Dropdown Header */}
                <div
                  style={{
                    padding: "6px 14px 8px 14px",
                    borderBottom: "1px solid #f1f5f9",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#16a34a", display: "inline-block" }} />
                    <span style={{ fontSize: "11px", fontWeight: "700", color: "#475569", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                      Active Co-Editors ({activeCoeditors.length})
                    </span>
                  </div>
                  <span style={{ fontSize: "10px", color: "#16a34a", fontWeight: "600" }}>Live</span>
                </div>

                {/* User List */}
                <div style={{ maxHeight: "240px", overflowY: "auto", padding: "4px 0" }}>
                  {activeCoeditors.map((u, idx) => {
                    const colors = ["#2563eb", "#7c3aed", "#059669", "#d97706", "#db2777", "#0891b2"];
                    const colorIdx = Math.abs((u.name || u.email || "U").split("").reduce((acc, c) => acc + c.charCodeAt(0), 0)) % colors.length;
                    const isCurrent = u.tabId === tabIdRef.current || (u.userId && currentUserId && String(u.userId) === String(currentUserId) && activeCoeditors.filter(x => String(x.userId) === String(currentUserId)).length === 1);

                    return (
                      <div
                        key={u.socketId || u.tabId || idx}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          padding: "8px 14px",
                          transition: "background 0.15s ease",
                          cursor: "default",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "#f8fafc")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      >
                        <div
                          style={{
                            width: "30px",
                            height: "30px",
                            borderRadius: "50%",
                            background: isCurrent ? "#eff6ff" : "#f8fafc",
                            border: isCurrent ? "1px solid #bfdbfe" : "1px solid #e2e8f0",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            flexShrink: 0,
                          }}
                        >
                          <User size={15} style={{ color: isCurrent ? "#2563eb" : "#64748b" }} />
                        </div>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <span
                              style={{
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "#1e293b",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {u.name || u.email || "Collaborator"}
                            </span>
                            {isCurrent && (
                              <span
                                style={{
                                  fontSize: "10px",
                                  fontWeight: "600",
                                  color: "#2563eb",
                                  background: "#eff6ff",
                                  padding: "1px 5px",
                                  borderRadius: "4px",
                                }}
                              >
                                You
                              </span>
                            )}
                          </div>
                          {u.email && (
                            <div
                              style={{
                                fontSize: "11px",
                                color: "#64748b",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {u.email}
                            </div>
                          )}
                        </div>

                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: "600",
                            color: "#166534",
                            background: "#dcfce7",
                            padding: "2px 6px",
                            borderRadius: "10px",
                            flexShrink: 0,
                          }}
                        >
                          Editing
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Footer */}
                <div
                  style={{
                    padding: "6px 14px",
                    borderTop: "1px solid #f1f5f9",
                    background: "#f8fafc",
                    fontSize: "10px",
                    color: "#64748b",
                    display: "flex",
                    alignItems: "center",
                    gap: "5px",
                  }}
                >
                  <span>⚡ Real-time co-editing active</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* LIVE AUTO-SAVE / SYNC STATUS BADGE (Only for saving, saved, or error - 'unsaved' removed) */}
        {syncStatus && syncStatus !== "unsaved" && (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 11px",
              borderRadius: "20px",
              fontSize: "12px",
              fontWeight: "500",
              userSelect: "none",
              transition: "all 0.25s ease",
              border:
                syncStatus === "saved"
                  ? "1px solid #bbf7d0"
                  : syncStatus === "saving"
                    ? "1px solid #bfdbfe"
                    : "1px solid #fecaca",
              background:
                syncStatus === "saved"
                  ? "#f0fdf4"
                  : syncStatus === "saving"
                    ? "#eff6ff"
                    : "#fef2f2",
              color:
                syncStatus === "saved"
                  ? "#166534"
                  : syncStatus === "saving"
                    ? "#1e40af"
                    : "#991b1b",
              boxShadow: "0 1px 2px rgba(0,0,0,0.04)",
            }}
            title={
              syncStatus === "saved"
                ? `All changes saved to Snoh DMS (${lastSavedLabel || "Just now"})`
                : syncStatus === "saving"
                  ? "Syncing latest changes to Snoh DMS server..."
                  : "Sync failed. Click OnlyOffice Save icon to retry."
            }
          >
            {syncStatus === "saved" ? (
              <>
                <CheckCircle2 size={13} style={{ color: "#16a34a", flexShrink: 0 }} />
                <span>Saved ({lastSavedLabel || "Just now"})</span>
              </>
            ) : syncStatus === "saving" ? (
              <>
                <Loader2 size={13} className="animate-spin" style={{ color: "#2563eb", flexShrink: 0 }} />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <AlertCircle size={13} style={{ color: "#dc2626", flexShrink: 0 }} />
                <span>Sync failed</span>
              </>
            )}
          </div>
        )}

        {/* COMMENTS BUTTON */}
        <button
          onClick={() => setShowComments(!showComments)}
          style={{
            cursor: "pointer",
            padding: "5px 12px",
            fontSize: "13px",
            fontWeight: "500",
            color: showComments ? "#1967d2" : "#333",
            background: showComments ? "#e8f0fe" : "white",
            border: "1px solid #dadce0",
            borderRadius: "4px",
            display: "flex",
            alignItems: "center",
            gap: "6px",
            boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
            transition: "all 0.2s ease",
          }}
        >
          <span>💬 Comments</span>
          {comments.length > 0 && (
            <span
              style={{
                background: "#1967d2",
                color: "white",
                borderRadius: "10px",
                padding: "1px 6px",
                fontSize: "11px",
                fontWeight: "600",
              }}
            >
              {comments.length}
            </span>
          )}
        </button>

        {/* VERSION BUTTON */}
        <div ref={dropdownRef} style={{ position: "relative" }}>
          <div
            onClick={(e) => {
              e.stopPropagation();
              fetchVersions();
              setShowDropdown(!showDropdown);
            }}
            style={{
              cursor: "pointer",
              padding: "4px 10px",
              fontSize: "13px",
              color: "#333",
              borderRadius: "4px",
              display: "flex",
              alignItems: "center",
              gap: "4px",
              userSelect: "none",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "#f2f2f2")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            Versions ▾
          </div>

          {showDropdown && (
            <div
              style={{
                position: "absolute",
                top: "32px",
                right: 0,
                background: "white",
                borderRadius: "6px",
                boxShadow: "0 4px 10px rgba(0,0,0,0.15)",
                minWidth: "220px",
              }}
            >
              {versions.map((v) => (
                <div
                  key={v.id}
                  style={{
                    padding: "10px 12px",
                    borderBottom: "1px solid #eee",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    position: "relative",
                    transition: "background 0.2s ease",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "#f5f5f5")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "white")}
                >
                  {/* Version Label */}
                  <div
                    style={{ cursor: "pointer", flex: 1 }}
                    onClick={() => handleVersionSelect(v)}
                  >
                    <div>{formatDate(v.upload_date)}</div>
                    {v.comment && (
                      <div
                        style={{
                          fontSize: "11px",
                          color: "#666",
                          marginTop: "2px",
                          fontStyle: "italic",
                        }}
                      >
                        💬 {v.comment}
                      </div>
                    )}
                  </div>

                  {/* 3 DOTS */}
                  <div
                    style={{
                      cursor: "pointer",
                      padding: "4px 6px",
                      borderRadius: "4px",
                      fontWeight: "bold",
                      transition: "background 0.2s ease",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "#e0e0e0")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenVersionMenuId(
                        openVersionMenuId === v.id ? null : v.id
                      );
                    }}
                  >
                    ⋮
                  </div>

                  {/* INNER DROPDOWN */}
                  {openVersionMenuId === v.id && (
                    <div
                      style={{
                        position: "absolute",
                        right: 0,
                        top: "38px",
                        background: "white",
                        borderRadius: "6px",
                        boxShadow: "0 4px 10px rgba(0,0,0,0.2)",
                        minWidth: "130px",
                        zIndex: 11000,
                      }}
                    >
                      <div
                        style={{
                          padding: "8px 12px",
                          cursor: "pointer",
                          transition: "background 0.2s ease",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "#f5f5f5")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "white")}
                        onClick={() => handleView(v)}
                      >
                        View
                      </div>

                      <div
                        style={{
                          padding: "8px 12px",
                          cursor: "pointer",
                          transition: "background 0.2s ease",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "#f5f5f5")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "white")}
                        onClick={() => handleRestore(v)}
                      >
                        Restore
                      </div>

                      <div
                        style={{
                          padding: "8px 12px",
                          cursor: "pointer",
                          transition: "background 0.2s ease",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "#f5f5f5")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "white")}
                        onClick={() => handleDownload(v)}
                      >
                        Download
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* COMMENTS SIDE DRAWER */}
      {showComments && (
        <div
          style={{
            position: "fixed",
            top: 0,
            right: 0,
            bottom: 0,
            width: "380px",
            zIndex: 20000,
            background: "#ffffff",
            boxShadow: "-4px 0 24px rgba(0,0,0,0.18)",
            display: "flex",
            flexDirection: "column",
            fontFamily: "Inter, system-ui, -apple-system, sans-serif",
          }}
        >
          {/* DRAWER HEADER */}
          <div
            style={{
              padding: "16px 20px",
              borderBottom: "1px solid #e5e7eb",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              background: "#f9fafb",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <h3 style={{ margin: 0, fontSize: "16px", fontWeight: "700", color: "#111827" }}>
                Comments & Mentions
              </h3>
              <span
                style={{
                  background: "#e0e7ff",
                  color: "#4338ca",
                  fontSize: "12px",
                  fontWeight: "600",
                  padding: "2px 8px",
                  borderRadius: "12px",
                }}
              >
                {comments.length}
              </span>
            </div>
            <button
              onClick={() => setShowComments(false)}
              style={{
                border: "none",
                background: "transparent",
                fontSize: "18px",
                cursor: "pointer",
                color: "#6b7280",
                padding: "4px 8px",
                borderRadius: "4px",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#e5e7eb")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              ✕
            </button>
          </div>

          {/* FILTER TABS */}
          <div
            style={{
              display: "flex",
              borderBottom: "1px solid #e5e7eb",
              background: "#ffffff",
              padding: "4px 16px 0",
              gap: "12px",
            }}
          >
            <button
              onClick={() => setCommentsTab("all")}
              style={{
                padding: "8px 12px",
                fontSize: "13px",
                fontWeight: commentsTab === "all" ? "600" : "500",
                color: commentsTab === "all" ? "#2563eb" : "#6b7280",
                background: "transparent",
                border: "none",
                borderBottom: commentsTab === "all" ? "2px solid #2563eb" : "2px solid transparent",
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              All Comments ({comments.length})
            </button>
            <button
              onClick={() => setCommentsTab("mentions")}
              style={{
                padding: "8px 12px",
                fontSize: "13px",
                fontWeight: commentsTab === "mentions" ? "600" : "500",
                color: commentsTab === "mentions" ? "#2563eb" : "#6b7280",
                background: "transparent",
                border: "none",
                borderBottom: commentsTab === "mentions" ? "2px solid #2563eb" : "2px solid transparent",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "6px",
                transition: "all 0.15s ease",
              }}
            >
              <span>Mentions for Me</span>
              {myMentions.length > 0 && (
                <span
                  style={{
                    background: "#fee2e2",
                    color: "#dc2626",
                    fontSize: "10px",
                    fontWeight: "700",
                    padding: "1px 6px",
                    borderRadius: "10px",
                  }}
                >
                  {myMentions.length}
                </span>
              )}
            </button>
          </div>

          {/* ADD COMMENT FORM WITH @MENTION POPUP */}
          <div
            style={{
              padding: "16px 20px",
              borderBottom: "1px solid #e5e7eb",
              background: "#ffffff",
              position: "relative",
            }}
          >
            {/* FLOATING @MENTION POPUP */}
            {showMentionMenu && filteredCollaborators.length > 0 && (
              <div
                ref={mentionDropdownRef}
                style={{
                  position: "absolute",
                  bottom: "100%",
                  left: "20px",
                  right: "20px",
                  marginBottom: "6px",
                  maxHeight: "200px",
                  overflowY: "auto",
                  background: "#ffffff",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  boxShadow: "0 10px 25px -5px rgba(0,0,0,0.15), 0 8px 10px -6px rgba(0,0,0,0.1)",
                  zIndex: 30000,
                  padding: "4px 0",
                }}
              >
                <div
                  style={{
                    padding: "6px 12px",
                    fontSize: "11px",
                    fontWeight: "700",
                    color: "#64748b",
                    textTransform: "uppercase",
                    letterSpacing: "0.5px",
                    borderBottom: "1px solid #f1f5f9",
                  }}
                >
                  Mention a collaborator (@)
                </div>

                {filteredCollaborators.map((u, idx) => {
                  const isSelected = idx === selectedMentionIndex;
                  const roleStyle = getRoleBadgeStyle(u.role);
                  return (
                    <div
                      key={u.id}
                      onClick={() => selectMentionUser(u)}
                      onMouseEnter={() => setSelectedMentionIndex(idx)}
                      style={{
                        padding: "8px 12px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        cursor: "pointer",
                        background: isSelected ? "#eff6ff" : "transparent",
                        transition: "background 0.15s ease",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                        <div
                          style={{
                            width: "28px",
                            height: "28px",
                            borderRadius: "50%",
                            background: "#3b82f6",
                            color: "white",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "11px",
                            fontWeight: "700",
                            flexShrink: 0,
                          }}
                        >
                          {getInitials(u.name || `${u.firstname} ${u.lastname}`)}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "13px", fontWeight: "600", color: "#1e293b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {u.name || `${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email}
                          </div>
                          <div style={{ fontSize: "11px", color: "#64748b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {u.email}
                          </div>
                        </div>
                      </div>

                      {u.role && (
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: "600",
                            padding: "2px 6px",
                            borderRadius: "4px",
                            flexShrink: 0,
                            ...roleStyle,
                          }}
                        >
                          {u.role}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <form onSubmit={handleAddComment}>
              <div style={{ position: "relative" }}>
                <textarea
                  ref={textareaRef}
                  value={commentText}
                  onChange={handleCommentChange}
                  onKeyDown={handleCommentKeyDown}
                  placeholder="Type a comment or '@' to mention a user..."
                  rows={3}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "10px 12px",
                    fontSize: "13px",
                    borderRadius: "8px",
                    border: "1px solid #d1d5db",
                    outline: "none",
                    resize: "vertical",
                    fontFamily: "inherit",
                    transition: "border-color 0.2s, box-shadow 0.2s",
                  }}
                  onFocus={(e) => (e.currentTarget.style.borderColor = "#3b82f6")}
                  onBlur={(e) => (e.currentTarget.style.borderColor = "#d1d5db")}
                />
              </div>

              {/* Tagged users chips */}
              {taggedUsers.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "8px" }}>
                  <span style={{ fontSize: "11px", color: "#64748b", alignSelf: "center" }}>Mentioning:</span>
                  {taggedUsers.map((u) => (
                    <span
                      key={u.id}
                      style={{
                        fontSize: "11px",
                        fontWeight: "600",
                        background: "#eff6ff",
                        color: "#1d4ed8",
                        border: "1px solid #bfdbfe",
                        padding: "2px 8px",
                        borderRadius: "12px",
                        display: "flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      @{u.name || `${u.firstname || ""} ${u.lastname || ""}`.trim() || u.email}
                      <span
                        onClick={() => setTaggedUsers((prev) => prev.filter((tu) => tu.id !== u.id))}
                        style={{ cursor: "pointer", marginLeft: "2px", fontWeight: "bold" }}
                      >
                        ×
                      </span>
                    </span>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "10px" }}>
                <span style={{ fontSize: "11px", color: "#94a3b8" }}>
                  Type <strong style={{ color: "#3b82f6" }}>@</strong> to mention
                </span>
                <button
                  type="submit"
                  disabled={submittingComment || !commentText.trim()}
                  style={{
                    padding: "7px 16px",
                    fontSize: "13px",
                    fontWeight: "600",
                    color: "white",
                    background: commentText.trim() ? "#2563eb" : "#9ca3af",
                    border: "none",
                    borderRadius: "6px",
                    cursor: commentText.trim() ? "pointer" : "not-allowed",
                    transition: "background 0.2s ease",
                  }}
                >
                  {submittingComment ? "Posting..." : "Post Comment"}
                </button>
              </div>
            </form>
          </div>

          {/* COMMENTS LIST */}
          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "16px 20px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            {loadingComments ? (
              <div style={{ textAlign: "center", color: "#6b7280", padding: "20px 0", fontSize: "14px" }}>
                Loading comments...
              </div>
            ) : displayedComments.length === 0 ? (
              <div
                style={{
                  textAlign: "center",
                  color: "#9ca3af",
                  padding: "40px 10px",
                  fontSize: "13px",
                }}
              >
                <div style={{ fontSize: "32px", marginBottom: "8px" }}>💬</div>
                {commentsTab === "mentions" ? (
                  <>
                    No comments mentioning you yet.<br />
                    Collaborators can mention you using <strong>@{currentUserName || "your name"}</strong>!
                  </>
                ) : (
                  <>
                    No comments yet.<br />
                    Be the first to share notes or mention collaborators!
                  </>
                )}
              </div>
            ) : (
              displayedComments.map((c) => (
                <div
                  key={c.id}
                  style={{
                    background: "#f9fafb",
                    border: "1px solid #f3f4f6",
                    borderRadius: "8px",
                    padding: "12px 14px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
                    <div
                      style={{
                        width: "30px",
                        height: "30px",
                        borderRadius: "50%",
                        background: "#3b82f6",
                        color: "white",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "12px",
                        fontWeight: "600",
                        flexShrink: 0,
                      }}
                    >
                      {getInitials(`${c.firstname || ""} ${c.lastname || ""}`)}
                    </div>
                    <div style={{ flex: 1, overflow: "hidden" }}>
                      <div
                        style={{
                          fontSize: "13px",
                          fontWeight: "600",
                          color: "#1f2937",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {c.firstname ? `${c.firstname} ${c.lastname || ""}` : c.email || "User"}
                      </div>
                      <div style={{ fontSize: "11px", color: "#6b7280" }}>
                        {formatDate(c.created_at)}
                      </div>
                    </div>
                    {c.version_number && (
                      <span
                        style={{
                          fontSize: "10px",
                          fontWeight: "500",
                          background: "#eff6ff",
                          color: "#2563eb",
                          border: "1px solid #bfdbfe",
                          padding: "1px 6px",
                          borderRadius: "4px",
                        }}
                      >
                        v{c.version_number}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: "13px",
                      color: "#374151",
                      lineHeight: "1.5",
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                      paddingLeft: "40px",
                    }}
                  >
                    {renderCommentContent(c.comment)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div
        key={`${id}-${versionId}-${isViewMode}`}
        ref={wrapperRef}
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}

export default Editor;
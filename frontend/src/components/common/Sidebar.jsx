import React, { useRef, useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { FaFolder, FaCopyright, FaFilePdf, FaFileWord, FaFileExcel, FaFileImage, FaFilePowerpoint } from "react-icons/fa";
import {
  FiGrid,
  FiUsers,
  FiUser,
  FiStar,
  FiShare2,
  FiTrash2,
  FiSettings,
  FiBell,
  FiFolder,
  FiLogOut,
  FiUpload,
  FiPlus,
  FiChevronLeft,
  FiChevronRight,
  FiChevronDown,
  FiFolderPlus,
  FiArrowLeft,
  FiMail,
  FiShield,
  FiX,
  FiSearch,
  FiActivity,
  FiCheck,
  FiBookmark,
} from "react-icons/fi";
import { LuPanelLeftClose } from "react-icons/lu";
import { LuPanelLeftOpen } from "react-icons/lu";
import { FiFileText } from "react-icons/fi";
import {
  FolderIcon,
  StarIcon,
  GridIcon,
  ShareIcon,
  AnnouncementIcon,
  TrashIcon,
  UsersIcon,
  SettingsIcon,
  HomeIcon,
} from "../../assets/sidebarIcons/sidebarIcon";
import { FaCaretRight } from "react-icons/fa6";

import { IoMegaphoneOutline } from "react-icons/io5";
import { MdOutlineDashboard } from "react-icons/md";
import { jwtDecode } from "jwt-decode";
import logo from "../../logo/SnohAI logo withut bg.png";
import favicon from "../../logo/Snoh Favicon without bg.png";
import axios from "axios";
import socket from "../../socket";
import { useUpload } from "../../context/UploadContext";
import { toast } from "react-toastify";
import UploadConfirmModal from "../modals/UploadConfirmModal";

// const API_URL = process.env.REACT_APP_API_URL;

// const RAG_URL = process.env.REACT_APP_TRAIL_RAG;

const ALLOWED_EXTENSIONS = [
  "docx", "doc", "pdf",
  "xls", "xlsx", "csv",
  "ppt", "pptx",
  "jpg", "jpeg", "png",
  "json", "txt"
];

const isFileAllowed = (filename) => {
  if (!filename) return false;
  const ext = filename.split('.').pop().toLowerCase();
  return ALLOWED_EXTENSIONS.includes(ext);
};

// Add onUploadSuccess prop
const Sidebar = ({
  onUploadSuccess,
  currentFolderId,
  setShowCreateFolder,
  canUploadSharedFolder = false,
  sharedFolderRole = null,
  onToggleCollapse,
  previewMode,
  files,
  folders,
  sidebarCurrentFolderId,
  onSidebarFileClick,

  onSidebarFolderClick,
  onNavigateBack,
  onNavigateForward,
  onNavigateToParent,
  currentHistoryIndex,
  folderHistory,
  RAG_URL,
  API_URL,
  axiosInstance,
  previewFilesInfo,
  setCurrentFolderId,
  isMobileSidebarOpen,
  setIsMobileSidebarOpen,
  FolderUploadConfirmModal
}) => {

  const location = useLocation();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const [showUploadOptions, setShowUploadOptions] = useState(false);

  // Check if uploads/folder creation is permitted in current context
  const activeFolder = sidebarCurrentFolderId ?? currentFolderId;
  const isUploadAllowed =
    location.pathname === "/myfolders" ||
    (location.pathname === "/shared" && Boolean(activeFolder) && Boolean(canUploadSharedFolder));

  const uploadDisabledTooltip = !isUploadAllowed
    ? location.pathname === "/shared"
      ? !activeFolder
        ? "Open a shared folder with Owner access to upload"
        : "Upload disabled: Owner access required in this shared folder"
      : "Upload available only in 'My Files' or authorized Shared folders"
    : "Create or Upload";
  const [pendingFilesEvent, setPendingFilesEvent] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [pendingFolderData, setPendingFolderData] = useState(null);
  const [showFolderConfirmModal, setShowFolderConfirmModal] = useState(false);
  const uploadRef = useRef(null);
  const [isCollapsed, setIsCollapsed] = useState(false); // New state for collapse
  // State for hover effects (if using inline styles for these) - simplified for dark theme
  const [hoveredItem, setHoveredItem] = useState(null);
  const [decodedUser, setDecodedUser] = useState({});
  const [hoveredUploadOption, setHoveredUploadOption] = useState(null);
  const [expandedSettings, setExpandedSettings] = useState(false);
  const [expandedManagement, setExpandedManagement] = useState(false); // ✅ ADD THIS
  const [expandedShortcuts, setExpandedShortcuts] = useState(true); // 📌 Folder shortcuts dropdown state
  const [shortcutsList, setShortcutsList] = useState([]);
  const [showAllShortcuts, setShowAllShortcuts] = useState(false);

  const [previewSearchQuery, setPreviewSearchQuery] = useState("");
  const [expandedFolders, setExpandedFolders] = useState({});
  const [unreadAnnouncementsCount, setUnreadAnnouncementsCount] = useState(0);

  // Track if ShareModal is open to completely hide sidebar
  const [isShareModalOpen, setIsShareModalOpen] = useState(() => {
    return typeof document !== "undefined" && document.body.classList.contains("share-modal-open");
  });

  useEffect(() => {
    const handleShareModalToggle = (e) => {
      setIsShareModalOpen(Boolean(e.detail?.isOpen));
    };
    window.addEventListener("share-modal-toggle", handleShareModalToggle);
    return () => {
      window.removeEventListener("share-modal-toggle", handleShareModalToggle);
    };
  }, []);

  // Fetch unread announcements count
  const fetchUnreadAnnouncementsCount = async () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      const client = axiosInstance
      const headers = { Authorization: `Bearer ${token}` };
      const res = await (client
        ? client.get("/api/announcements/unread-count", { headers })
        : axios.get(`${API_URL || ""}/api/announcements/unread-count`, { headers }));
      const count = Number(res?.data?.unread !== undefined ? res.data.unread : (res?.data?.count || 0));
      setUnreadAnnouncementsCount(isNaN(count) ? 0 : count);
    } catch (err) {
      console.warn("fetchUnreadAnnouncementsCount error:", err?.message || err);
    }
  };

  useEffect(() => {
    fetchUnreadAnnouncementsCount();

    const handleRefresh = () => {
      fetchUnreadAnnouncementsCount();
    };

    window.addEventListener("refresh-announcement-count", handleRefresh);
    window.addEventListener("tokenUpdated", handleRefresh);

    const interval = setInterval(fetchUnreadAnnouncementsCount, 30000);

    let debounceTimer = null;
    const handleSocketNotification = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchUnreadAnnouncementsCount();
      }, 500);
    };

    const registerSocket = () => {
      if (socket && typeof socket.on === "function") {
        socket.off("new_notification", handleSocketNotification);
        socket.on("new_notification", handleSocketNotification);
        socket.off("notificationUpdated", handleSocketNotification);
        socket.on("notificationUpdated", handleSocketNotification);
      }
    };

    if (socket?.connected) {
      registerSocket();
    } else if (socket && typeof socket.on === "function") {
      socket.on("connect", registerSocket);
    }

    return () => {
      clearInterval(interval);
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener("refresh-announcement-count", handleRefresh);
      window.removeEventListener("tokenUpdated", handleRefresh);
      if (socket && typeof socket.off === "function") {
        socket.off("new_notification", handleSocketNotification);
        socket.off("notificationUpdated", handleSocketNotification);
        socket.off("connect", registerSocket);
      }
    };
  }, [axiosInstance]);

  useEffect(() => {
    if (location.pathname === "/announcements") {
      fetchUnreadAnnouncementsCount();
    }
  }, [location.pathname]);

  const activeFileId = previewFilesInfo?.activeFileId;
  const previewFiles = previewFilesInfo?.files || [];
  const previewFolders = previewFilesInfo?.folders || [];

  // Automatically expand folders that lead to the active file
  useEffect(() => {
    if (activeFileId && previewFiles.length > 0) {
      const activeFile = previewFiles.find(
        (f) => String(f.id) === String(activeFileId) || String(f.document_id) === String(activeFileId)
      );
      if (activeFile && activeFile.folder_id) {
        const newExpanded = { ...expandedFolders };
        let folderId = activeFile.folder_id;
        let depth = 0;
        while (folderId && depth < 20) {
          newExpanded[folderId] = true;
          const parentFolder = previewFolders.find((f) => String(f.id) === String(folderId));
          folderId = parentFolder ? parentFolder.parent_id : null;
          depth++;
        }
        setExpandedFolders(newExpanded);
      }
    }
  }, [activeFileId, previewFilesInfo]);

  // Automatically expand folders when searching
  useEffect(() => {
    if (previewSearchQuery.trim() && previewFiles.length > 0) {
      const q = previewSearchQuery.toLowerCase();
      const matchedFiles = previewFiles.filter((f) =>
        (f.filename || f.name || "").toLowerCase().includes(q)
      );
      const newExpanded = { ...expandedFolders };
      matchedFiles.forEach((file) => {
        let folderId = file.folder_id;
        let depth = 0;
        while (folderId && depth < 20) {
          newExpanded[folderId] = true;
          const parentFolder = previewFolders.find((f) => String(f.id) === String(folderId));
          folderId = parentFolder ? parentFolder.parent_id : null;
          depth++;
        }
      });
      setExpandedFolders(newExpanded);
    }
  }, [previewSearchQuery, previewFilesInfo]);

  const {
    uploadProgress,
    setUploadProgress,
    uploadStatus,
    setUploadStatus,
    setIsUploading,
    startUploadBatch,
    updateUploadItem,
    completeUploadItem,
    failUploadItem,
  } = useUpload();

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (uploadRef.current && !uploadRef.current.contains(event.target)) {
        setShowUploadOptions(false);
      }
    };

    if (showUploadOptions) {
      document.addEventListener("mousedown", handleClickOutside);
    } else {
      document.removeEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showUploadOptions]);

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

  let userRole = null;
  let permissions = {};

  const token = tokenVal;
  let decoded = {};
  if (token) {
    try {
      decoded = jwtDecode(token);
      userRole = decoded.role;
      permissions = decoded.permissions || {};
    } catch (e) {
      console.error("Invalid token in Sidebar:", e);
    }
  }

  // console.log("decoded", decoded);
  const isSuperAdmin = userRole === "Super Admin";

  const canViewGeneral = isSuperAdmin || !!permissions.canViewGeneralPage;
  const canViewUserManagement =
    isSuperAdmin || !!permissions.canViewUserMangPage;
  const canViewCopyright = isSuperAdmin || !!permissions.canViewCopyrightPage;
  const canViewSystemLogs = isSuperAdmin || !!permissions.canViewSystemLogs;

  const canViewRoleManagement =
    isSuperAdmin || !!permissions.canViewRoleMangPage;

  const canManageApprovalPolicies =
    isSuperAdmin || !!permissions.canManageApprovalPolicies;

  const canManageDocumentTypes =
    isSuperAdmin ||
    userRole === "Admin" ||
    !!permissions.canManageDocumentTypes ||
    !!permissions.canManageFieldMasking ||
    !!permissions.canViewRoleMangPage ||
    !!permissions.canViewGeneralPage;

  const canViewAnyManagement =
    canViewUserManagement || canViewRoleManagement || canManageApprovalPolicies || canManageDocumentTypes;

  // 📌 Fetch and sync user folder shortcuts
  const fetchShortcuts = async () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      const res = await axiosInstance.get("/api/documents/shortcuts", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (Array.isArray(res.data)) {
        setShortcutsList(res.data);
        const ids = res.data.map((s) => Number(s.folder_id));
        localStorage.setItem("userShortcutFolderIds", JSON.stringify(ids));
      }
    } catch (err) {
      console.error("Failed to fetch folder shortcuts:", err);
    }
  };

  useEffect(() => {
    fetchShortcuts();

    const handleShortcutsUpdate = () => {
      fetchShortcuts();
    };

    window.addEventListener("shortcutsUpdated", handleShortcutsUpdate);
    return () => {
      window.removeEventListener("shortcutsUpdated", handleShortcutsUpdate);
    };
  }, []);

  const handleRemoveShortcut = async (e, folderId) => {
    e.stopPropagation();
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.delete(`/api/documents/shortcuts/${folderId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success("Shortcut removed");
      setShortcutsList((prev) => prev.filter((s) => Number(s.folder_id) !== Number(folderId)));
      const curr = JSON.parse(localStorage.getItem("userShortcutFolderIds") || "[]");
      const next = curr.filter((id) => Number(id) !== Number(folderId));
      localStorage.setItem("userShortcutFolderIds", JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("shortcutsUpdated", { detail: { folderId, action: "remove" } }));
    } catch (err) {
      console.error("Failed to remove shortcut:", err);
      toast.error(err.response?.data?.message || "Failed to remove shortcut");
    }
  };

  const handleShortcutClick = (shortcut) => {
    const targetFolderId = Number(shortcut.folder_id);
    if (setCurrentFolderId) {
      setCurrentFolderId(targetFolderId);
    }
    if (location.pathname !== "/myfolders") {
      navigate("/myfolders");
    }
    if (setIsMobileSidebarOpen) {
      setIsMobileSidebarOpen(false);
    }
  };

  const handleNavigation = (path, hasSubItems = false) => {
    if (setIsMobileSidebarOpen && !hasSubItems) {
      setIsMobileSidebarOpen(false);
    }
    if (isCollapsed && (path === "/settings" || path === "/management" || path === "/shortcuts")) {
      setIsCollapsed(false);
      if (onToggleCollapse) onToggleCollapse(false);
      if (path === "/settings") {
        setExpandedSettings(true);
      } else if (path === "/management") {
        setExpandedManagement(true);
      } else if (path === "/shortcuts") {
        setExpandedShortcuts(true);
      }
      return;
    }

    if (hasSubItems && path === "/settings") {
      setExpandedSettings(!expandedSettings);
    }
    else if (hasSubItems && path === "/management") {
      setExpandedManagement(!expandedManagement);
    }
    else if (hasSubItems && path === "/shortcuts") {
      setExpandedShortcuts(!expandedShortcuts);
    }
    else {
      if (path === "/myfolders" && setCurrentFolderId) {
        setCurrentFolderId(null);
      }
      navigate(path);
    }
  };


  // ✅ Automatically expand settings & management sub-menus when on relevant pages
  useEffect(() => {
    if (location.pathname.startsWith("/settings")) {
      setExpandedSettings(true);
    }
    if (
      location.pathname.startsWith("/user-management") ||
      location.pathname.startsWith("/role-management") ||
      location.pathname.startsWith("/approvals/policies") ||
      location.pathname.startsWith("/document-types")
    ) {
      setExpandedManagement(true);
    }
  }, [location.pathname]);

  const MAX_DIRECT_UPLOAD = 25 * 1024 * 1024; // 25MB (direct upload for files <= 25MB)
  const CHUNK_SIZE = 10 * 1024 * 1024; // 10MB chunks (fast 1-3s transfer, immune to WAN timeouts & proxy resets)

  // ===============================
  // 🔥 CHUNK UPLOAD FUNCTION (WITH AUTO-RETRY)
  // ===============================
  const uploadFileInChunks = async (file, folderId, organizeByMetadata, alertSettings, onProgress) => {
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
    const uniqueName = Date.now() + "_" + file.name;

    for (let i = 0; i < totalChunks; i++) {
      const chunk = file.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);

      const formData = new FormData();
      formData.append("chunk", chunk);
      formData.append("fileName", uniqueName);
      formData.append("chunkIndex", i);

      // Auto-retry up to 3 times with exponential backoff on network/proxy drop
      const MAX_RETRIES = 3;
      let attempt = 0;
      let chunkSuccess = false;

      while (!chunkSuccess && attempt < MAX_RETRIES) {
        try {
          attempt++;
          await axiosInstance.post("/api/documents/upload-chunk", formData, {
            timeout: 120000, // 2 minutes per 10MB chunk
          });
          chunkSuccess = true;
        } catch (err) {
          console.warn(`[Chunk Upload] Chunk ${i + 1}/${totalChunks} failed on attempt ${attempt}:`, err?.message || err);
          if (attempt >= MAX_RETRIES) {
            throw err;
          }
          // Exponential backoff: wait 1.5s, 3s... before retrying
          await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
        }
      }

      // 🔥 chunk progress
      if (onProgress) {
        const percent = Math.round(((i + 1) / totalChunks) * 100);
        onProgress(percent);
      }
    }

    // 🔗 MERGE
    const mergePayload = {
      fileName: uniqueName,
      totalChunks,
      folder_id: folderId,
      organizeByMetadata: organizeByMetadata ? "true" : "false"
    };

    if (alertSettings) {
      mergePayload.alert_date = alertSettings.alert_date;
      mergePayload.alert_lead_days = alertSettings.alert_lead_days;
      mergePayload.alert_interval_days = alertSettings.alert_interval_days;
      mergePayload.alert_notify_in_app = alertSettings.alert_notify_in_app ? "true" : "false";
      mergePayload.alert_notify_email = alertSettings.alert_notify_email ? "true" : "false";
    }

    const res = await axiosInstance.post("/api/documents/merge-chunks", mergePayload, {
      timeout: 600000 // 10 minutes timeout for server disk merge of large files
    });

    return res.data;
  };


  const uploadFileIn50MBChunksViaSameAPI = async (file, fileId) => {
    const CHUNK_SIZE = 50 * 1024 * 1024; // 50MB
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

    console.log(`🚀 RAG (same API) → ${totalChunks} chunks`);

    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(file.size, start + CHUNK_SIZE);

      const chunk = file.slice(start, end);

      const formData = new FormData();
      formData.append("document", chunk); // 👈 same field
      formData.append("file_id", fileId);

      // 🔥 OPTIONAL (agar backend support kare to bhej)
      formData.append("chunkIndex", i);
      formData.append("totalChunks", totalChunks);
      formData.append("fileName", file.name);

      console.log(`📦 Sending chunk ${i + 1}/${totalChunks}`);

      const res = await axios.post(`${RAG_URL}/upload`, formData);

      if (res.data.status === "failed") {
        throw new Error(res.data.error || "RAG failed");
      }
    }

    console.log("✅ All chunks processed via same API");
  };

  // const totalFiles = files.length;
  // const totalSteps = totalFiles * 3;
  // let completedSteps = 0;

  // const incrementStep = () => {
  //   completedSteps++;
  //   const percent = Math.round((completedSteps / totalSteps) * 100);
  //   setUploadProgress(percent);
  // };

  // const updateProgress = (msg) => {
  //   const percent = Math.round((completedSteps / totalSteps) * 100);
  //   setUploadStatus(msg);
  //   setUploadProgress(percent);
  // };

  // ===============================
  // 🚀 FINAL HANDLE FILE CHANGE
  // ===============================
  const handleFileChange = async (event) => {
    const activeFolder = sidebarCurrentFolderId ?? currentFolderId;
    const isAllowed = location.pathname === "/myfolders" || (location.pathname === "/shared" && activeFolder);
    if (!isAllowed) {
      if (location.pathname === "/shared") {
        toast.error("Please open a shared folder with Owner access to upload files into it!");
      } else {
        toast.error("File upload is only allowed on the 'My Files' page or inside a shared folder!");
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = null;
      }
      return;
    }
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const allFiles = Array.from(files);
    const allowedFiles = allFiles.filter(file => isFileAllowed(file.name));
    const unallowedFiles = allFiles.filter(file => !isFileAllowed(file.name));

    if (allowedFiles.length === 0) {
      toast.error("None of the selected files are supported!");
      if (fileInputRef.current) {
        fileInputRef.current.value = null;
      }
      return;
    }

    if (unallowedFiles.length > 0) {
      const unallowedNames = unallowedFiles.map(f => f.name).join(", ");
      const msg = unallowedFiles.length <= 2
        ? `Skipped unsupported files: ${unallowedNames}. Proceeding with ${allowedFiles.length} supported file(s).`
        : `Skipped ${unallowedFiles.length} unsupported files. Proceeding with ${allowedFiles.length} supported file(s).`;
      toast.warn(msg);
    }

    setPendingFilesEvent({ target: { files: allowedFiles, unallowedFiles } });
    setShowConfirmModal(true);
  };

  const executeFileUpload = async (organizeByMetadata, alertSettings) => {
    if (!pendingFilesEvent) return;
    const files = pendingFilesEvent.target.files;
    const unallowedFiles = pendingFilesEvent.target.unallowedFiles || [];
    const activeFolderId = sidebarCurrentFolderId ?? currentFolderId;

    try {
      setShowConfirmModal(false);
      const totalFiles = files.length;

      // Start multi-file tracker batch
      if (startUploadBatch) {
        startUploadBatch(files, unallowedFiles);
      } else {
        setUploadStatus(`📤 Uploading ${files.length} files...`);
        setUploadProgress(0);
        setIsUploading(true);
      }

      for (let i = 0; i < files.length; i++) {
        const file = files[i];

        if (updateUploadItem) {
          updateUploadItem(file.name, {
            status: "uploading",
            progress: 0,
            stageMessage: "Uploading file...",
          });
        }
        setUploadStatus(`📤 Uploading: ${file.name}`);

        // =========================
        // ✅ SMALL FILE
        // =========================
        if (file.size <= MAX_DIRECT_UPLOAD) {
          const formData = new FormData();
          formData.append("documents", file);

          if (activeFolderId !== null && activeFolderId !== undefined) {
            formData.append("folder_id", activeFolderId);
          }
          if (organizeByMetadata) {
            formData.append("organizeByMetadata", "true");
          }
          if (alertSettings) {
            formData.append("alert_date", alertSettings.alert_date);
            formData.append("alert_lead_days", alertSettings.alert_lead_days);
            formData.append("alert_interval_days", alertSettings.alert_interval_days);
            formData.append("alert_notify_in_app", alertSettings.alert_notify_in_app ? "true" : "false");
            formData.append("alert_notify_email", alertSettings.alert_notify_email ? "true" : "false");
          }

          await axiosInstance.post(`/api/documents/upload`, formData, {
            onUploadProgress: (e) => {
              const percent = Math.round((e.loaded * 100) / e.total);

              if (updateUploadItem) {
                updateUploadItem(file.name, {
                  progress: percent,
                  status: percent < 100 ? "uploading" : "processing",
                  stageMessage: percent < 100 ? `Uploading (${percent}%)...` : "Processing AI summary & RAG...",
                });
              }

              const overall =
                ((i + percent / 100) / totalFiles) * 100;

              setUploadProgress(Math.round(overall));
            },
          });
        }

        // =========================
        // ✅ LARGE FILE (CHUNKS)
        // =========================
        else {
          await uploadFileInChunks(file, activeFolderId, organizeByMetadata, alertSettings, (chunkPercent) => {
            if (updateUploadItem) {
              updateUploadItem(file.name, {
                progress: chunkPercent,
                status: chunkPercent < 100 ? "uploading" : "processing",
                stageMessage: chunkPercent < 100 ? `Uploading chunks (${chunkPercent}%)...` : "Merging & indexing AI...",
              });
            }

            const overall =
              ((i + chunkPercent / 100) / totalFiles) * 100;

            setUploadProgress(Math.round(overall));
          });
        }

        // Transition file to background AI processing state (summary & RAG will complete via socket)
        if (updateUploadItem) {
          updateUploadItem(file.name, {
            status: "processing",
            progress: 45,
            stageMessage: "Generating AI Summary & Vector Indexing...",
          });
        }
      }

      // =========================
      // ✅ HTTP UPLOADS SENT
      // =========================
      setUploadStatus("📤 Files uploaded. Processing AI in background...");
      setUploadProgress(100);

      setTimeout(() => setUploadStatus(""), 2000);

      if (onUploadSuccess) onUploadSuccess();
      window.dispatchEvent(new Event("documentsUpdated"));

    } catch (error) {
      console.error("Upload error:", error);

      if (failUploadItem && pendingFilesEvent?.target?.files) {
        Array.from(pendingFilesEvent.target.files).forEach((f) => {
          failUploadItem(f.name, error.response?.data?.message || "Upload failed");
        });
      }

      setUploadStatus("❌ Upload failed");
      setUploadProgress(0);

      toast.error(
        error.response?.data?.message || "Upload failed"
      );
    } finally {
      setIsUploading(false);
      setPendingFilesEvent(null);
      setShowConfirmModal(false);
      setShowUploadOptions(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = null;
      }
    }
  };
  const getFilesFromDirectoryHandle = async (dirHandle, currentPath = "") => {
    const files = [];
    for await (const entry of dirHandle.values()) {
      const entryPath = currentPath ? `${currentPath}/${entry.name}` : entry.name;
      if (entry.kind === "file") {
        const file = await entry.getFile();
        Object.defineProperty(file, "webkitRelativePath", {
          value: `${dirHandle.name}/${entryPath}`,
          writable: true,
          configurable: true,
        });
        files.push(file);
      } else if (entry.kind === "directory") {
        const subFiles = await getFilesFromDirectoryHandle(entry, entryPath);
        files.push(...subFiles);
      }
    }
    return files;
  };

  const initiateFolderUpload = (allFolderFiles, rawFolderName) => {
    const allowedFiles = allFolderFiles.filter((file) => isFileAllowed(file.name));
    const unallowedFiles = allFolderFiles.filter((file) => !isFileAllowed(file.name));

    if (allowedFiles.length === 0) {
      toast.error("No supported files found in the folder!");
      return;
    }

    const oversizedFiles = allowedFiles.filter((file) => file.size > 40 * 1024 * 1024);
    if (oversizedFiles.length > 0) {
      const names = oversizedFiles.map((f) => f.name).slice(0, 3).join(", ");
      const extra = oversizedFiles.length > 3 ? ` and ${oversizedFiles.length - 3} more` : "";
      toast.error(
        `Folder contains file(s) larger than 40MB (${names}${extra}). Please upload files larger than 40MB individually so they can be processed in chunks.`
      );
      return;
    }

    const totalSize = allowedFiles.reduce((acc, f) => acc + (f.size || 0), 0);

    setPendingFolderData({
      folderName: rawFolderName,
      allowedFiles,
      unallowedFiles,
      totalSize,
    });
    setShowFolderConfirmModal(true);
  };

  const handleFolderUploadClick = async () => {
    if (!isUploadAllowed) {
      toast.error(uploadDisabledTooltip);
      setShowUploadOptions(false);
      return;
    }
    setShowUploadOptions(false);

    // Fallback for browsers without showDirectoryPicker
    if (folderInputRef.current) {
      folderInputRef.current.value = null;
      folderInputRef.current.click();
    }
  };

  const handleFolderChange = (event) => {
    const files = event.target.files;
    if (!files || !files.length) return;
    const allFolderFiles = Array.from(files);
    const firstRelPath = files[0]?.webkitRelativePath || "";
    const rawFolderName = firstRelPath.split("/")[0] || "Folder";
    initiateFolderUpload(allFolderFiles, rawFolderName);
  };

  const executeFolderUpload = async () => {
    if (!pendingFolderData) return;
    const { allowedFiles, unallowedFiles } = pendingFolderData;
    setShowFolderConfirmModal(false);

    const token = localStorage.getItem("token");
    const formData = new FormData();

    const folderStructure = new Set();
    const relativePathsArray = [];

    for (let i = 0; i < allowedFiles.length; i++) {
      const file = allowedFiles[i];
      formData.append("documents", file);

      const fullPath = file.webkitRelativePath;
      relativePathsArray.push(fullPath);

      const parts = fullPath.split("/");
      for (let j = 0; j < parts.length - 1; j++) {
        folderStructure.add(parts.slice(0, j + 1).join("/"));
      }
    }

    formData.append("relativePaths", JSON.stringify(relativePathsArray));
    formData.append(
      "folderStructure",
      JSON.stringify(Array.from(folderStructure))
    );
    const activeFolderId = sidebarCurrentFolderId ?? currentFolderId ?? "";
    formData.append("parentFolderId", activeFolderId);

    try {
      const totalFiles = allowedFiles.length;

      if (startUploadBatch) {
        startUploadBatch(allowedFiles, unallowedFiles);
      } else {
        setUploadStatus(`📤 Uploading folder (${totalFiles} files)...`);
        setUploadProgress(0);
        setIsUploading(true);
      }

      allowedFiles.forEach((f) => {
        if (updateUploadItem) {
          updateUploadItem(f.name, {
            status: "uploading",
            progress: 20,
            stageMessage: "Uploading folder files...",
          });
        }
      });

      await axiosInstance.post(
        "/api/documents/uploadFolder",
        formData,
        {
          headers: { Authorization: `Bearer ${token}` },
          onUploadProgress: (e) => {
            const percent = Math.round((e.loaded * 100) / e.total);
            setUploadProgress(percent);
            allowedFiles.forEach((f) => {
              if (updateUploadItem) {
                updateUploadItem(f.name, {
                  progress: percent,
                  status: percent < 100 ? "uploading" : "processing",
                  stageMessage: percent < 100 ? `Uploading (${percent}%)...` : "Indexing & processing metadata...",
                });
              }
            });
          },
        }
      );

      allowedFiles.forEach((f) => {
        if (updateUploadItem) {
          updateUploadItem(f.name, {
            status: "processing",
            progress: 45,
            stageMessage: "Generating AI Summary & Vector Indexing...",
          });
        }
      });

      setUploadStatus("📤 Upload complete. Processing in background...");
      setUploadProgress(100);

      setTimeout(() => setUploadStatus(""), 2500);

      if (onUploadSuccess) onUploadSuccess();
      window.dispatchEvent(new Event("documentsUpdated"));

    } catch (error) {
      console.error("Folder upload failed:", error);

      const msg =
        error.response?.data?.message ||
        error.message ||
        "Upload failed";

      allowedFiles.forEach((f) => {
        if (failUploadItem) {
          failUploadItem(f.name, msg);
        }
      });

      setUploadStatus(`❌ Folder upload failed: ${msg}`);
      setUploadProgress(0);
      toast.error(msg);
    } finally {
      setIsUploading(false);
      setShowUploadOptions(false);
      setPendingFolderData(null);
      if (folderInputRef.current) {
        folderInputRef.current.value = null;
      }
    }
  };

  const handleLogout = async () => {
    const confirmLogout = window.confirm(
      "Are you sure you want to logout?"
    );

    if (!confirmLogout) return;

    try {
      const token = localStorage.getItem("token");

      await axiosInstance.post(
        `/api/auth/logout`, // ⚠️ apna backend URL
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

    // 🧹 always clear frontend
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("hasShownGreeting");

    // Redirect with replace to prevent back-button navigation back into the session
    window.location.replace("/login");
  };


  const getIcon = (IconComponent, isActive, isHovered) => {
    const size = 20;
    if (isActive) {
      return <IconComponent color="#2563eb" size={size} filled={false} />;
    }
    else if (isHovered) {
      return <IconComponent color="#2563eb" size={size} filled={false} />;
    }
    else {
      return <IconComponent color="#64748b" size={size} filled={false} />;
    }
  };

  // const navItems = [
  //   { path: "/home", name: "Home", icon: HomeIcon },
  //   { path: "/myfolders", name: "My Files", icon: FolderIcon },
  //   { path: "/favourite", name: "Favourite", icon: StarIcon },
  //   // ...(userRole === "Admin"
  //   //   ? [{ path: "/general", name: "General", icon: GridIcon }]
  //   //   : []),
  //   ...(canViewGeneral
  //     ? [{ path: "/general", name: "General", icon: GridIcon }]
  //     : []),

  //   { path: "/shared", name: "Shared", icon: ShareIcon },
  //   { path: "/announcements", name: "Announcements", icon: AnnouncementIcon },
  //   { path: "/recycle-bin", name: "Recycle bin", icon: TrashIcon },
  //   // ...(userRole === "Admin"
  //   //   ? [{ path: "/user-management", name: "User Management", icon: UsersIcon }]
  //   //   : []),

  //   ...(canViewUserManagement
  //     ? [{ path: "/user-management", name: "User Management", icon: UsersIcon }]
  //     : []),

  //   {
  //     path: "/settings",
  //     name: "Settings",
  //     icon: SettingsIcon,
  //     hasSubItems: true,
  //   },
  // ];

  const navItems = [
    { path: "/home", name: "Home", icon: HomeIcon },
    { path: "/myfolders", name: "My Files", icon: FolderIcon },
    { path: "/favourite", name: "Favourite", icon: StarIcon },
    { path: "/templates", name: "Templates", icon: FiFileText },

    ...(canViewGeneral
      ? [{ path: "/general", name: "General", icon: GridIcon }]
      : []),

    { path: "/shared", name: "Shared", icon: ShareIcon },
    { path: "/announcements", name: "Announcements", icon: AnnouncementIcon },
    { path: "/recycle-bin", name: "Recycle bin", icon: TrashIcon },
    { path: "/approvals/pending", name: "My Reviews", icon: FiCheck },

    { path: "/shortcuts", name: "Shortcuts", icon: FiBookmark, hasSubItems: true },

    ...(canManageDocumentTypes
      ? [{ path: "/document-types", name: "Doc Types & Masking", icon: FiShield }]
      : []),

    ...(canViewAnyManagement
      ? [
        {
          path: "/management",
          name: "Management",
          icon: UsersIcon,
          hasSubItems: true,
        },
      ]
      : []),

    {
      path: "/settings",
      name: "Settings",
      icon: SettingsIcon,
      hasSubItems: true,
    },
  ];


  const isPathActive = (path) => location.pathname === path;

  const uploadNotificationStyle = {
    position: "fixed",
    bottom: "20px",
    left: "20px",
    backgroundColor: "#1E293B",
    color: "white",
    padding: "10px 16px",
    borderRadius: "8px",
    boxShadow: "0 4px 10px rgba(0,0,0,0.3)",
    fontSize: "13px",
    zIndex: 1000,
    minWidth: "220px",
    maxWidth: "260px",
  };

  const progressBarContainer = {
    height: "6px",
    backgroundColor: "#334155",
    borderRadius: "4px",
    overflow: "hidden",
    marginTop: "6px",
  };

  const progressBar = {
    height: "6px",
    width: `${uploadProgress}%`,
    backgroundColor: "#3B82F6",
    transition: "width 0.3s ease-in-out",
  };

  const settingsSubItems = [
    { path: "/settings/groups", name: "Teams", icon: FiUsers },

    ...(canViewCopyright
      ? [{ path: "/settings/copyright", name: "Copyright", icon: FaCopyright }]
      : []),

    ...(canViewSystemLogs
      ? [{ path: "/settings/system-audit", name: "System Audit", icon: FiActivity }]
      : []),

    {
      path: "/settings/mail-configure",
      name: "Mail Configure",
      icon: FiMail
    }
  ];

  const managementSubItems = [
    ...(canViewUserManagement
      ? [{ path: "/user-management", name: "User Management", icon: FiUser }]
      : []),

    ...(canViewRoleManagement
      ? [{ path: "/role-management", name: "Role Management", icon: FiShield }]
      : []),

    ...(canManageApprovalPolicies
      ? [{ path: "/approvals/policies", name: "Approval Policies", icon: FiShield }]
      : []),

    ...(canManageDocumentTypes
      ? [{ path: "/document-types", name: "Document Type & Field Masking", icon: FiShield }]
      : []),
  ];



  // Sidebar.jsx ke START mein, return statement se PEHLE:
  // Build nested folder and file tree
  const buildWorkspaceTree = () => {
    const q = previewSearchQuery.toLowerCase().trim();

    // Filter files based on search query
    const filteredPreviewFiles = q
      ? previewFiles.filter((f) => (f.filename || f.name || "").toLowerCase().includes(q))
      : previewFiles;

    const folderMap = {};
    previewFolders.forEach((f) => {
      folderMap[f.id] = {
        ...f,
        type: "folder",
        children: [],
        files: [],
        count: 0,
      };
    });

    const rootFolders = [];
    previewFolders.forEach((f) => {
      const node = folderMap[f.id];
      if (f.parent_id !== null && f.parent_id !== undefined && folderMap[f.parent_id]) {
        folderMap[f.parent_id].children.push(node);
      } else {
        rootFolders.push(node);
      }
    });

    const rootFiles = [];
    filteredPreviewFiles.forEach((file) => {
      const folderId = file.folder_id;
      if (folderId !== null && folderId !== undefined && folderMap[folderId]) {
        folderMap[folderId].files.push(file);
      } else {
        rootFiles.push(file);
      }
    });

    // Recursively calculate counts and prune empty folders
    const computeFolderCounts = (node) => {
      let filesCount = node.files.length;
      let subfoldersCount = 0;

      node.children.forEach((child) => {
        subfoldersCount += computeFolderCounts(child);
      });

      node.count = filesCount + subfoldersCount;
      return node.count;
    };

    rootFolders.forEach(computeFolderCounts);

    // Helper to filter out folders with 0 files in their sub-tree (if searching or filtering)
    const filterEmptyFolders = (nodes) => {
      return nodes
        .filter((node) => node.count > 0)
        .map((node) => ({
          ...node,
          children: filterEmptyFolders(node.children),
        }));
    };

    const finalFolders = filterEmptyFolders(rootFolders);
    return { folders: finalFolders, files: rootFiles };
  };

  const renderFileNode = (file) => {
    const isActive = String(file.id) === String(activeFileId) || String(file.document_id) === String(activeFileId);

    // Choose icon based on file type
    const getFileIcon = (filename = "") => {
      const ext = (filename || "").split(".").pop().toLowerCase();
      const mime = (file.mimetype || file.mime_type || file.type || "").toLowerCase();
      const iconClass = "text-[12.5px] shrink-0";

      // PowerPoint / Presentation (.pptx, .ppt)
      if (
        ext === "ppt" ||
        ext === "pptx" ||
        mime.includes("powerpoint") ||
        mime.includes("presentation") ||
        mime.includes("presentationml") ||
        file.file_type === "presentation" ||
        file.type === "pptx" ||
        file.type === "presentation"
      ) {
        return <FaFilePowerpoint className={`${iconClass} text-orange-500`} />;
      }

      // Word / Document (.docx, .doc)
      if (
        ext === "doc" ||
        ext === "docx" ||
        mime.includes("word") ||
        mime.includes("wordprocessingml") ||
        file.file_type === "document" ||
        file.type === "docx"
      ) {
        return <FaFileWord className={`${iconClass} text-blue-500`} />;
      }

      // Excel / Spreadsheet (.xlsx, .xls, .csv)
      if (
        ext === "xls" ||
        ext === "xlsx" ||
        ext === "csv" ||
        mime.includes("excel") ||
        mime.includes("spreadsheet") ||
        mime.includes("csv") ||
        file.file_type === "spreadsheet" ||
        file.type === "xlsx" ||
        file.type === "csv"
      ) {
        return <FaFileExcel className={`${iconClass} text-emerald-600`} />;
      }

      // PDF (.pdf)
      if (ext === "pdf" || mime.includes("pdf") || file.type === "pdf") {
        return <FaFilePdf className={`${iconClass} text-red-500`} />;
      }

      // Images (.png, .jpg, .jpeg, .webp, .gif, .svg)
      if (
        ["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp"].includes(ext) ||
        mime.startsWith("image/")
      ) {
        return <FaFileImage className={`${iconClass} text-purple-500`} />;
      }

      // Text File (.txt, .log, .md, .ini, .conf)
      if (
        ["txt", "text", "log", "md", "ini", "conf"].includes(ext) ||
        mime.includes("text/plain") ||
        file.type === "txt" ||
        file.type === "text"
      ) {
        return <FiFileText className={`${iconClass} text-slate-500`} />;
      }

      // Default
      return <FiFileText className={`${iconClass} text-slate-400`} />;
    };

    return (
      <div
        key={`file-${file.id}`}
        onClick={() => {
          previewFilesInfo.onFileClick(file);
          if (setIsMobileSidebarOpen) setIsMobileSidebarOpen(false);
        }}
        className={`group flex items-center gap-1.5 px-2 py-1.5 cursor-pointer rounded-lg select-none text-[10.5px] transition-all mb-[1px] relative ${isActive
          ? "bg-blue-50/70 text-blue-600 font-semibold border-l-2 border-blue-600 pl-[7px]"
          : "text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-800"
          }`}
      >
        {getFileIcon(file.filename || file.name)}
        <span className="truncate flex-1" title={file.filename || file.name}>
          {file.filename || file.name}
        </span>
      </div>
    );
  };

  const renderFolderNode = (folder, depth = 0) => {
    const isExpanded = !!expandedFolders[folder.id];
    const hasContent = folder.children.length > 0 || folder.files.length > 0;

    return (
      <div key={`folder-${folder.id}`} className="flex flex-col">
        {/* Folder Header */}
        <div
          onClick={() => {
            setExpandedFolders((prev) => ({
              ...prev,
              [folder.id]: !prev[folder.id],
            }));
          }}
          className="flex items-center gap-1 px-2 py-1.5 cursor-pointer rounded-lg hover:bg-slate-50 text-[#334155] select-none text-[11px] font-semibold transition-colors"
        >
          {/* Chevron */}
          <span className="text-slate-400 w-3.5 h-3.5 flex items-center justify-center shrink-0">
            {hasContent ? (
              isExpanded ? (
                <FiChevronDown size={11} />
              ) : (
                <FiChevronRight size={11} />
              )
            ) : null}
          </span>

          {/* Folder Icon */}
          <FiFolder className="text-amber-500 text-[13px] shrink-0" />

          {/* Folder Name */}
          <span className="truncate flex-1" title={folder.name}>
            {folder.name}
          </span>

          {/* Badge Count */}
          <span className="ml-auto bg-[#eff6ff] text-[#3b82f6] text-[8.5px] font-extrabold px-1.5 py-0.5 rounded-full leading-none">
            {folder.count}
          </span>
        </div>

        {/* Children (subfolders and files) */}
        {isExpanded && hasContent && (
          <div className="ml-3 pl-2.5 border-l border-slate-100 flex flex-col">
            {folder.children.map((child) => renderFolderNode(child, depth + 1))}
            {folder.files.map((file) => renderFileNode(file))}
          </div>
        )}
      </div>
    );
  };

  if (previewFilesInfo && previewFilesInfo.previewMode) {
    const { folders: treeFolders, files: treeFiles } = buildWorkspaceTree();

    return (
      <div
        id="main-app-sidebar"
        data-sidebar="main-sidebar"
        className={`bg-white border-r border-slate-200/80 flex flex-col transition-transform duration-300 ease-in-out h-screen z-[150] shrink-0 fixed inset-y-0 left-0 lg:static lg:translate-x-0 ${isMobileSidebarOpen ? "translate-x-0 shadow-2xl w-[240px]" : "-translate-x-full lg:translate-x-0"
          } overflow-hidden ${isCollapsed ? "lg:w-12" : "lg:w-[220px] w-[260px]"
          } ${isShareModalOpen ? "pointer-events-none opacity-50 select-none cursor-not-allowed" : ""}`}
      >
        {/* Sidebar Header with Logo and Collapse Toggle */}
        <div className={`h-14 min-h-[30px] flex items-center relative transition-all duration-300 ${isCollapsed ? "justify-center px-0 border-b border-transparent" : "justify-between px-3 border-b border-slate-200/80"}`}>
          {isCollapsed ? (
            /* Collapsed State: Single clean centered expand toggle button */
            <button
              onClick={() => {
                const newCollapsedState = !isCollapsed;
                setIsCollapsed(newCollapsedState);
                if (onToggleCollapse) {
                  onToggleCollapse(newCollapsedState);
                }
              }}
              className="hidden lg:flex w-9 h-9 items-center justify-center rounded-xl text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition-all duration-200 cursor-pointer border-none bg-transparent"
              title="Expand Sidebar"
            >
              <LuPanelLeftOpen className="text-lg" />
            </button>
          ) : (
            <>
              <div className="flex items-center select-none pointer-events-none mt-1 pl-[5px]">
                <img src={logo} alt="SNOHAI Logo" className="h-[80px] object-contain hover:scale-[1.02] transition-transform duration-300 ease-in-out cursor-pointer" />
              </div>

              {/* Desktop Collapse Toggle (>= 1024px) */}
              <button
                onClick={() => {
                  const newCollapsedState = !isCollapsed;
                  setIsCollapsed(newCollapsedState);
                  if (onToggleCollapse) {
                    onToggleCollapse(newCollapsedState);
                  }
                }}
                className="hidden lg:flex text-slate-400 hover:text-slate-600 p-1 hover:bg-slate-100 rounded-full transition-all duration-300 ease-in-out cursor-pointer border-none bg-transparent items-center justify-center shrink-0"
                title="Collapse Sidebar"
              >
                <LuPanelLeftClose className="text-base" />
              </button>
            </>
          )}

          {/* Mobile Close Button (< 1024px) */}
          <button
            onClick={() => {
              if (setIsMobileSidebarOpen) setIsMobileSidebarOpen(false);
            }}
            className="lg:hidden absolute right-3 flex items-center justify-center h-8 w-8 rounded-full text-slate-500 hover:bg-slate-100 cursor-pointer border-none bg-transparent"
            title="Close Sidebar"
          >
            <LuPanelLeftClose className="text-base" />
          </button>
        </div>

        {/* Content area: hidden when collapsed */}
        {!isCollapsed && (
          <>
            {/* Search files... */}
            <div className="p-3 pb-2 shrink-0">
              <div className="relative flex items-center bg-[#f1f5f9] rounded-full px-2.5 py-1 text-slate-500 border border-transparent focus-within:border-blue-500/20 focus-within:bg-white focus-within:shadow-sm transition-all">
                <FiSearch size={11} className="text-slate-400 mr-1.5 shrink-0" />
                <input
                  type="text"
                  placeholder="Search files..."
                  value={previewSearchQuery}
                  onChange={(e) => setPreviewSearchQuery(e.target.value)}
                  className="bg-transparent border-none outline-none text-[10px] w-full text-slate-800 placeholder-slate-400"
                />
                {previewSearchQuery && (
                  <button
                    onClick={() => setPreviewSearchQuery("")}
                    className="bg-transparent border-none text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer p-0 ml-1 flex items-center justify-center font-bold"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* WORKSPACE & REFRESH Header */}
            <div className="flex items-center justify-between px-3 py-1 shrink-0 select-none">
              <span className="text-[10px] font-bold text-[#64748b] uppercase tracking-wider">
                Workspace
              </span>
              {previewFilesInfo.onRefresh && (
                <button
                  onClick={() => {
                    previewFilesInfo.onRefresh();
                    toast.success("Workspace refreshed!");
                  }}
                  className="bg-transparent border-none text-[9.5px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer p-0 hover:underline"
                >
                  REFRESH
                </button>
              )}
            </div>

            {/* Scrollable Tree view */}
            <div className="flex-1 overflow-y-auto px-2 py-1.5 space-y-0.5 min-h-0">
              {treeFolders.map((folder) => renderFolderNode(folder))}
              {treeFiles.map((file) => renderFileNode(file))}

              {treeFolders.length === 0 && treeFiles.length === 0 && (
                <div className="text-center py-6 text-[10px] text-slate-400 font-medium">
                  {previewSearchQuery ? "No matching files" : "Empty workspace"}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  }
  // ... rest of normal sidebar code




  return (
    <div
      id="main-app-sidebar"
      data-sidebar="main-sidebar"
      className={`bg-white border-r border-slate-200/80 flex flex-col justify-between transition-transform duration-300 ease-in-out h-screen z-[150] shrink-0 fixed inset-y-0 left-0 lg:static lg:translate-x-0 ${isMobileSidebarOpen ? "translate-x-0 shadow-2xl w-[240px]" : "-translate-x-full lg:translate-x-0"
        } ${showUploadOptions ? "overflow-visible" : "overflow-hidden"} ${isCollapsed ? "lg:w-12" : "lg:w-[220px] w-[260px]"
        } ${isShareModalOpen ? "pointer-events-none opacity-50 select-none cursor-not-allowed" : ""}`}
    >
      {/* Sidebar Header with Logo and Collapse Toggle */}
      <div className={`h-14 min-h-[30px] flex items-center relative transition-all duration-300 ${isCollapsed ? "justify-center px-0 border-b border-transparent" : "justify-between px-3 border-b border-slate-200/80"}`}>
        {isCollapsed ? (
          /* Collapsed State: Single clean centered expand toggle button */
          <button
            onClick={() => {
              const newCollapsedState = !isCollapsed;
              setIsCollapsed(newCollapsedState);
              if (onToggleCollapse) {
                onToggleCollapse(newCollapsedState);
              }
            }}
            className="hidden lg:flex w-9 h-9 items-center justify-center rounded-xl text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition-all duration-200 cursor-pointer border-none bg-transparent"
            title="Expand Sidebar"
          >
            <LuPanelLeftOpen className="text-lg" />
          </button>
        ) : (
          <>
            <div className="flex items-center select-none pointer-events-none mt-1 pl-[5px]">
              <img src={logo} alt="SNOHAI Logo" className="h-[80px] object-contain hover:scale-[1.02] transition-transform duration-300 ease-in-out cursor-pointer" />
            </div>

            {/* Desktop Collapse Toggle */}
            <button
              onClick={() => {
                const newCollapsedState = !isCollapsed;
                setIsCollapsed(newCollapsedState);
                if (onToggleCollapse) {
                  onToggleCollapse(newCollapsedState);
                }
              }}
              className="hidden lg:flex text-slate-400 hover:text-slate-600 p-1 hover:bg-slate-100 rounded-full transition-all duration-300 ease-in-out cursor-pointer border-none bg-transparent items-center justify-center shrink-0"
              title="Collapse Sidebar"
            >
              <LuPanelLeftClose className="text-base" />
            </button>
          </>
        )}

        {/* Mobile & Tablet Close Button */}
        {isMobileSidebarOpen && (
          <button
            onClick={() => setIsMobileSidebarOpen && setIsMobileSidebarOpen(false)}
            className="lg:hidden absolute right-3 text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition-colors border-none bg-transparent cursor-pointer flex items-center justify-center"
          >
            <FiX size={18} />
          </button>
        )}
      </div>

      {/* Upload button + Modal */}
      <div className="relative mt-[14px] mb-1.5 flex justify-center w-full">
        <button
          onClick={() => {
            if (!isUploadAllowed) {
              toast.error(uploadDisabledTooltip);
              return;
            }
            setShowUploadOptions(!showUploadOptions);
          }}
          onMouseEnter={() => setHoveredItem("upload")}
          onMouseLeave={() => setHoveredItem(null)}
          title={uploadDisabledTooltip}
          className={`flex items-center justify-center font-semibold text-xs transition-all duration-300 border-none select-none shrink-0 mx-auto overflow-hidden ${!isUploadAllowed
            ? "bg-slate-200 text-slate-400 cursor-not-allowed hover:bg-slate-200 shadow-none"
            : "bg-blue-600 text-white cursor-pointer hover:brightness-105 shadow-sm"
            } ${isCollapsed
              ? "w-8 h-8 rounded-full gap-0"
              : "w-[calc(100%-24px)] h-8 rounded-lg text-[11px] gap-1.5"
            }`}
        >
          <FiPlus
            className={`transition-transform duration-300 shrink-0 ${isCollapsed ? "text-[12px] rotate-0" : "text-xs rotate-90"
              }`}
          />
          <span
            className={`whitespace-nowrap transition-all duration-300 overflow-hidden ${isCollapsed ? "opacity-0 w-0 pointer-events-none" : "opacity-100 w-auto"
              }`}
          >
            Create or Upload
          </span>
        </button>

        {showUploadOptions && (
          <div
            ref={uploadRef}
            className={`absolute z-[9999] bg-white border border-slate-200 rounded-xl shadow-xl flex flex-col animate-in fade-in zoom-in duration-200 overflow-hidden ${isCollapsed ? "left-12 top-0 w-48" : "left-2 top-10 w-[calc(100%-16px)]"
              }`}
          >
            {/* Dropdown Header */}
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100 bg-slate-50">
              <h3 className="font-semibold text-slate-700 text-[11px] m-0">Create/Upload</h3>
              <button
                onClick={() => setShowUploadOptions(false)}
                className="text-slate-400 hover:text-slate-600 transition-colors p-0.5 cursor-pointer bg-transparent border-none"
              >
                <FiX className="text-sm" />
              </button>
            </div>

            {/* Dropdown Body */}
            <div className="p-1.5 flex flex-col gap-1">
              {/* Create Folder Card */}
              <div
                onClick={() => {
                  if (!isUploadAllowed) {
                    toast.error(uploadDisabledTooltip);
                    setShowUploadOptions(false);
                    return;
                  }
                  setShowCreateFolder(true);
                  setShowUploadOptions(false);
                }}
                title={uploadDisabledTooltip}
                className={`flex items-start gap-2 p-2 border border-transparent rounded-lg transition-all group ${!isUploadAllowed
                  ? "opacity-40 cursor-not-allowed bg-slate-50 text-slate-400"
                  : "cursor-pointer hover:border-blue-100 hover:bg-blue-50/50"
                  }`}
              >
                <div
                  className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 border ${!isUploadAllowed
                    ? "bg-slate-100 text-slate-400 border-slate-200"
                    : "bg-blue-50 text-blue-600 group-hover:scale-105 transition-transform border-blue-100"
                    }`}
                >
                  <FiFolder className="text-[13px]" />
                </div>
                <div className="flex flex-col justify-center">
                  <span className="font-medium text-slate-700 text-[10px] leading-tight mb-0.5">Create Folder</span>
                  <span className="text-[8px] text-slate-500 leading-tight">Create a new folder</span>
                </div>
              </div>

              {/* Upload File Card */}
              <div
                onClick={() => {
                  if (!isUploadAllowed) {
                    toast.error(uploadDisabledTooltip);
                    setShowUploadOptions(false);
                    return;
                  }
                  if (fileInputRef.current) {
                    fileInputRef.current.value = null;
                    fileInputRef.current.click();
                  }
                  setShowUploadOptions(false);
                }}
                title={uploadDisabledTooltip}
                className={`flex items-start gap-2 p-2 border border-transparent rounded-lg transition-all group ${!isUploadAllowed
                  ? "opacity-40 cursor-not-allowed bg-slate-50 text-slate-400"
                  : "cursor-pointer hover:border-green-100 hover:bg-green-50/50"
                  }`}
              >
                <div
                  className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 border ${!isUploadAllowed
                    ? "bg-slate-100 text-slate-400 border-slate-200"
                    : "bg-green-50 text-emerald-600 group-hover:scale-105 transition-transform border-green-100"
                    }`}
                >
                  <FiUpload className="text-[13px]" />
                </div>
                <div className="flex flex-col justify-center">
                  <span className="font-medium text-slate-700 text-[10px] leading-tight mb-0.5">Upload File</span>
                  <span className="text-[8px] text-slate-500 leading-tight">PDF, DOCX, images</span>
                </div>
              </div>

              {/* Upload Folder Card */}
              <div
                onClick={handleFolderUploadClick}
                title={uploadDisabledTooltip}
                className={`flex items-start gap-2 p-2 border border-transparent rounded-lg transition-all group ${!isUploadAllowed
                  ? "opacity-40 cursor-not-allowed bg-slate-50 text-slate-400"
                  : "cursor-pointer hover:border-purple-100 hover:bg-purple-50/50"
                  }`}
              >
                <div
                  className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 border ${!isUploadAllowed
                    ? "bg-slate-100 text-slate-400 border-slate-200"
                    : "bg-purple-50 text-violet-600 group-hover:scale-105 transition-transform border-purple-100"
                    }`}
                >
                  <FiFolderPlus className="text-[13px]" />
                </div>
                <div className="flex flex-col justify-center">
                  <span className="font-medium text-slate-700 text-[10px] leading-tight mb-0.5">Upload Folder</span>
                  <span className="text-[8px] text-slate-500 leading-tight">Entire folder contents</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Hidden inputs */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        style={{ display: "none" }}
        multiple
      />
      <input
        type="file"
        ref={folderInputRef}
        onChange={handleFolderChange}
        style={{ display: "none" }}
        webkitdirectory=""
        directory=""
      />



      {/* Sidebar Nav List */}
      <nav className={`flex-1 overflow-y-auto overflow-x-hidden mt-1 ${isCollapsed ? "px-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden no-scrollbar" : "px-3"}`}>
        <ul className="space-y-2">
          {navItems.map((item, index) => {
            const isActive = location.pathname.startsWith(item.path);
            const isHovered = hoveredItem === index;

            return (
              <React.Fragment key={item.path}>
                <li
                  className={`relative flex items-center gap-2.5 px-3 rounded-xl cursor-pointer transition-all duration-150 ease-out select-none text-[11.5px] ${isActive
                    ? "bg-blue-50/80 text-blue-600 font-semibold"
                    : "text-slate-600 font-medium hover:bg-slate-100/70 hover:text-slate-900 hover:translate-x-0.5"
                    } ${isCollapsed ? "justify-center px-0 mx-auto w-10 h-10" : "h-9"}`}
                  onClick={() => handleNavigation(item.path, item.hasSubItems)}
                  onMouseEnter={() => setHoveredItem(index)}
                  onMouseLeave={() => setHoveredItem(null)}
                >
                  {getIcon(item.icon, isActive, isHovered)}
                  {isCollapsed && item.path === "/announcements" && unreadAnnouncementsCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[8.5px] font-bold text-white ring-2 ring-white shadow-xs select-none">
                      {unreadAnnouncementsCount > 99 ? "99+" : unreadAnnouncementsCount}
                    </span>
                  )}
                  {!isCollapsed && (
                    <>
                      <span className="flex-1 truncate tracking-wide">{item.name}</span>
                      {item.path === "/announcements" && unreadAnnouncementsCount > 0 && (
                        <span className="ml-auto mr-1 flex h-4 min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1.5 text-[9.5px] font-bold text-white shadow-xs select-none">
                          {unreadAnnouncementsCount > 99 ? "99+" : unreadAnnouncementsCount}
                        </span>
                      )}
                      {item.name === "Shortcuts" && shortcutsList.length > 0 && (
                        <span className="bg-slate-100 text-slate-500 text-[8.5px] font-bold px-1.5 py-0.2 rounded-full select-none ml-auto mr-1">
                          {shortcutsList.length}
                        </span>
                      )}
                      {item.hasSubItems && (
                        <FiChevronRight
                          className={`text-slate-400 text-[10px] transition-transform duration-200 ${item.path === "/settings" && expandedSettings
                            ? "rotate-90"
                            : item.path === "/management" && expandedManagement
                              ? "rotate-90"
                              : item.path === "/shortcuts" && expandedShortcuts
                                ? "rotate-90"
                                : ""
                            }`}
                        />
                      )}
                      {item.name === "User Management" && userRole === "Admin" && (
                        <span className="bg-amber-100 text-amber-800 text-[8px] font-bold px-1.5 py-0.5 rounded select-none">
                          Admin
                        </span>
                      )}
                    </>
                  )}
                </li>

                {/* Shortcuts Sub-items - Hidden when Collapsed */}
                {item.path === "/shortcuts" && expandedShortcuts && !isCollapsed && (
                  <div className="py-0.5 mt-0.5 mb-1 space-y-1 pl-[24px] pr-1">
                    {shortcutsList.length === 0 ? (
                      <div className="px-2 py-1.5 text-[10px] text-slate-400 italic select-none">
                        No shortcuts added yet
                      </div>
                    ) : (
                      <>
                        {(showAllShortcuts ? shortcutsList : shortcutsList.slice(0, 3)).map((sc) => {
                          const isCurrentFolder = Number(currentFolderId) === Number(sc.folder_id) && location.pathname === "/myfolders";
                          return (
                            <div
                              key={`sc-${sc.id || sc.folder_id}`}
                              className={`group flex items-center justify-between px-2 py-1.5 rounded-lg cursor-pointer transition-all duration-150 select-none text-[10.5px] ${isCurrentFolder
                                ? "bg-blue-50/90 text-blue-600 font-semibold"
                                : "text-slate-600 font-medium hover:bg-slate-100/70 hover:text-slate-900"
                                }`}
                              onClick={() => handleShortcutClick(sc)}
                              title={sc.name}
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1 mr-1">
                                <FiFolder
                                  className="shrink-0 text-[12.5px]"
                                  style={{ color: sc.color || "#FFD700" }}
                                />
                                <span className="truncate">{sc.name}</span>
                              </div>

                              {/* Remove shortcut button (shows on hover or active) */}
                              <button
                                type="button"
                                title="Remove from shortcuts"
                                onClick={(e) => handleRemoveShortcut(e, sc.folder_id)}
                                className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded transition-all cursor-pointer border-none bg-transparent shrink-0"
                              >
                                <FiX size={12} />
                              </button>
                            </div>
                          );
                        })}

                        {/* View More / View Less Toggle if > 3 */}
                        {shortcutsList.length > 3 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowAllShortcuts(!showAllShortcuts);
                            }}
                            className="w-full text-left px-2 py-1 text-[10px] text-blue-600 hover:text-blue-700 hover:underline font-semibold flex items-center gap-1 cursor-pointer border-none bg-transparent transition-colors mt-0.5"
                          >
                            <span>
                              {showAllShortcuts
                                ? "View less"
                                : `View more (+${shortcutsList.length - 3})`}
                            </span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Settings Sub-items - Hidden when Collapsed */}
                {item.path === "/settings" && expandedSettings && !isCollapsed && (
                  <div className="py-0.5 mt-0.5 mb-0.5 space-y-1 pl-[28px] pr-0">
                    {settingsSubItems.map((subItem) => {
                      const isSubActive = location.pathname === subItem.path;
                      return (
                        <div
                          key={subItem.path}
                          className={`flex items-center px-2 py-1.5 rounded-lg cursor-pointer transition-all duration-150 select-none text-[10.5px] ${isSubActive
                            ? "bg-blue-50/80 text-blue-600 font-semibold"
                            : "text-slate-500 font-medium hover:bg-slate-50 hover:text-slate-900 hover:translate-x-0.5"
                            }`}
                          onClick={() => handleNavigation(subItem.path)}
                        >
                          <span className="truncate">{subItem.name}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Management Sub-items - Hidden when Collapsed */}
                {item.path === "/management" && expandedManagement && !isCollapsed && (
                  <div className="py-0.5 mt-0.5 mb-0.5 space-y-1 pl-[28px] pr-0">
                    {managementSubItems.map((subItem) => {
                      const isSubActive = location.pathname === subItem.path;

                      return (
                        <div
                          key={subItem.path}
                          className={`flex items-center px-2 py-1.5 rounded-lg cursor-pointer transition-all duration-150 select-none text-[10.5px] ${isSubActive
                            ? "bg-blue-50/80 text-blue-600 font-semibold"
                            : "text-slate-500 font-medium hover:bg-slate-50 hover:text-slate-900 hover:translate-x-0.5"
                            }`}
                          onClick={() => handleNavigation(subItem.path)}
                        >
                          <span className="truncate">{subItem.name}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </ul>
      </nav>

      {/* Logout Section */}
      <div className={`border-t border-slate-100/80 h-10 min-h-[40px] flex items-center justify-center shrink-0 mt-2 mb-2 ${isCollapsed ? "px-0" : "px-3"}`}>
        <button
          onClick={handleLogout}
          onMouseEnter={() => setHoveredItem("logout")}
          onMouseLeave={() => setHoveredItem(null)}
          className={`flex items-center gap-1.5 w-full h-8 px-3 text-red-500 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer border-none font-normal text-[10.5px] rounded-xl ${isCollapsed ? "justify-center px-0 w-9 h-9 mx-auto" : ""
            }`}
        >
          <FiLogOut className={`${isCollapsed ? "text-[20px]" : "text-[16px]"} shrink-0`} />
          {!isCollapsed && <span>Log Out</span>}
        </button>
      </div>

      <UploadConfirmModal
        isOpen={showConfirmModal}
        filesCount={pendingFilesEvent?.target?.files?.length || 0}
        onClose={() => {
          setShowConfirmModal(false);
          setPendingFilesEvent(null);
          if (fileInputRef.current) {
            fileInputRef.current.value = null;
          }
        }}
        onConfirm={(organize, alertSettings) => {
          executeFileUpload(organize, alertSettings);
        }}
      />

      <FolderUploadConfirmModal
        isOpen={showFolderConfirmModal}
        folderData={pendingFolderData}
        currentFolderName={(() => {
          const activeId = sidebarCurrentFolderId ?? currentFolderId;
          const matched = (folders || []).find((f) => Number(f.id) === Number(activeId));
          return matched ? matched.name : "My Files (Root)";
        })()}
        onClose={() => {
          setShowFolderConfirmModal(false);
          setPendingFolderData(null);
          if (folderInputRef.current) {
            folderInputRef.current.value = null;
          }
        }}
        onConfirm={executeFolderUpload}
      />
    </div>
  );
};

export default Sidebar;
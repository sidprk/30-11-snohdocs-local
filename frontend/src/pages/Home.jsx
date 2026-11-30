import React, { useEffect, useState, useMemo, useRef } from "react";
import ReactDOM from "react-dom";
import { useNavigate, useLocation, useOutletContext } from "react-router-dom";
import {
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  FileText,
  FileSpreadsheet,
  Presentation,
  Image as ImageIcon,
  MoreHorizontal,
  Check,
  X,
} from "lucide-react";
import DocumentViewer from "../components/viewer/DocumentViewer";
import socket from "../socket";
import { subscribeDocumentUpdates } from "../utils/documentSync";
import { format, isToday } from "date-fns";
import {
  FiFile,
  FiFolder,
  FiUsers,
  FiClock,
  FiEye,
  FiCalendar,
  FiTrendingUp,
  FiUser,
  FiSearch,
  FiActivity,
  FiUpload,
  FiShare2,
  FiVideo,
  FiArrowLeft,
} from "react-icons/fi";
import {
  FaFilePdf,
  FaFileWord,
  FaFileExcel,
  FaFileImage,
  FaFileAlt,
  FaFilePowerpoint,
  FaFileCsv,
} from "react-icons/fa";
import WordIcon from "../assets/icons/word-icon.png";
import ExcelIcon from "../assets/icons/excel-icon.png";
import PdfIcon from "../assets/icons/pdf-icon.png";
import PptIcon from "../assets/icons/ppt-icon.png";
import TxtIcon from "../assets/icons/txt-icon.png";
import CsvIcon from "../assets/icons/csv-icon.png";
import ImgIcon from "../assets/icons/img-icon.png";
import { CsvSvgIcon, JsonSvgIcon } from "../components/file/fileIconHelper";

export default function Home({ axiosInstance, RAG_URL, API_URL, toast: propToast, useUpload }) {
  console.log("🏠 Home props toast:", propToast);
  const toast = propToast || {
    success: (msg) => console.log("Success Toast:", msg),
    error: (msg) => console.error("Error Toast:", msg),
    warn: (msg) => console.warn("Warning Toast:", msg),
    info: (msg) => console.log("Info Toast:", msg)
  };
  const navigate = useNavigate();
  const { setIsMobileSidebarOpen } = useOutletContext() || {};
  const [data, setData] = useState({
    recentFiles: [], // Changed from recentFile to recentFiles array
    sharedFiles: [],
    sharedFolders: [],
    recentActivities: [],
  });
  const [previewingFile, setPreviewingFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [tableLoading, setTableLoading] = useState(false);

  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [folderPath, setFolderPath] = useState([]);
  const [folderContents, setFolderContents] = useState({ folders: [], files: [] });

  const fetchFolderContents = async (folderId) => {
    setTableLoading(true);
    try {
      const response = await axiosInstance.get(`/api/documents/shared-folder-contents/${folderId}`);
      const resData = response.data;
      setFolderContents({
        folders: resData.folders || [],
        files: resData.files || []
      });
    } catch (err) {
      console.error(err);
      toast.error("Failed to load folder contents");
    } finally {
      setTableLoading(false);
    }
  };

  const handleFolderClick = (folder) => {
    const folderId = folder.folder_id || folder.id;
    const folderName = folder.filename || folder.name;
    if (folderId) {
      setFolderPath((prev) => [...prev, { id: folderId, name: folderName }]);
      setCurrentFolderId(folderId);
      fetchFolderContents(folderId);
    }
  };

  const handleGoBack = () => {
    const newPath = [...folderPath];
    newPath.pop();
    setFolderPath(newPath);
    const lastFolder = newPath[newPath.length - 1];
    if (lastFolder) {
      setCurrentFolderId(lastFolder.id);
      fetchFolderContents(lastFolder.id);
    } else {
      setCurrentFolderId(null);
      setFolderContents({ folders: [], files: [] });
    }
  };

  const handleBreadcrumbClick = (index) => {
    const newPath = folderPath.slice(0, index + 1);
    setFolderPath(newPath);
    const folder = newPath[newPath.length - 1];
    if (folder) {
      setCurrentFolderId(folder.id);
      fetchFolderContents(folder.id);
    } else {
      setCurrentFolderId(null);
      setFolderContents({ folders: [], files: [] });
    }
  };

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const [selectedDocType, setSelectedDocType] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [tempSelectedTypes, setTempSelectedTypes] = useState(["All"]);
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0 });
  const moreMenuRef = useRef(null);
  const moreButtonRef = useRef(null);
  const portalRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      const clickedInsideButton = moreButtonRef.current?.contains(e.target);
      const clickedInsidePortal = portalRef.current?.contains(e.target);
      if (!clickedInsideButton && !clickedInsidePortal) {
        setShowMoreMenu(false);
      }
    };
    const handleScrollOrResize = () => {
      setShowMoreMenu(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, []);

  const getNormalizedTypeForFile = (f) => {
    if (!f) return "other";
    const filename = (f.filename || f.name || "").toLowerCase();
    const mt = (f.mimetype || "").toLowerCase();
    const ext = filename.includes(".") ? filename.split(".").pop() : "";

    const isPdf = mt.includes("pdf") || ext === "pdf";
    const isWord = mt.includes("word") || mt.includes("msword") || ext.match(/^(doc|docx)$/);
    const isCsv = mt.includes("csv") || ext === "csv";
    const isExcel =
      (mt.includes("excel") ||
        mt.includes("spreadsheet") ||
        mt.includes("spreadsheetml") ||
        mt.includes("vnd.ms-excel") ||
        ext.match(/^(xls|xlsx|xlsm|xlsb)$/)) &&
      !isCsv;
    const isPpt = mt.includes("powerpoint") || mt.includes("presentation") || ext.match(/^(ppt|pptx)$/);
    const isImage = mt.includes("image") || ext.match(/^(jpg|jpeg|png|gif|webp|bmp|svg|tiff)$/);
    const isText = (mt.includes("text") && !mt.includes("csv")) || ext.match(/^(txt|log|md)$/);
    const isJson = mt.includes("json") || ext === "json";

    if (isPdf) return "pdf";
    if (isWord) return "word";
    if (isCsv) return "csv";
    if (isExcel) return "excel";
    if (isPpt) return "ppt";
    if (isImage) return "image";
    if (isText) return "text";
    if (isJson) return "json";

    const ft = (f.file_type || "").toLowerCase();
    if (["pdf", "word", "excel", "csv", "ppt", "image", "text", "json", "other"].includes(ft)) {
      return ft;
    }

    return "other";
  };

  const derivedFileTypes = useMemo(() => {
    const filesList = currentFolderId ? (folderContents.files || []) : (data.sharedFiles || []);
    return Array.from(
      new Set((filesList || []).map((f) => getNormalizedTypeForFile(f)))
    ).filter((t) => ["pdf", "word", "excel", "csv", "ppt", "image", "text", "json", "other"].includes(t));
  }, [currentFolderId, folderContents.files, data.sharedFiles]);

  const getVisibleTypes = () => {
    const activeTypes = (Array.isArray(selectedDocType) ? selectedDocType : [selectedDocType])
      .map((t) => t.toLowerCase())
      .filter((t) => t !== "all" && t !== "all types");

    const visible = [...activeTypes];

    for (const t of derivedFileTypes) {
      if (visible.length >= 2) break;
      const lowerT = t.toLowerCase();
      if (!visible.includes(lowerT)) {
        visible.push(lowerT);
      }
    }

    return visible.slice(0, 2);
  };

  const getHiddenTypes = () => {
    const visible = getVisibleTypes();
    return derivedFileTypes.filter((t) => !visible.includes(t.toLowerCase()));
  };
  const [sidebarExplorerMode, setSidebarExplorerMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState([]);
  const [sortField, setSortField] = useState("shared_at");
  const [sortOrder, setSortOrder] = useState("desc");

  const handleHeaderSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("asc");
    }
  };

  const handleSortToggle = () => {
    if (sortField === "shared_at") {
      setSortOrder(sortOrder === "desc" ? "asc" : "desc");
    } else {
      setSortField("shared_at");
      setSortOrder("desc");
    }
  };


  const [lastActivity, setLastActivity] = useState(null);

  const fetchLastActivity = async () => {
    try {
      const res = await axiosInstance.get("/api/documents/last-activity");
      setLastActivity(res.data.lastActivity || null);
    } catch (err) {
      console.error("Failed to fetch last activity", err);
    }
  };

  const formatLastActivity = (timestamp) => {
    if (!timestamp) return "—";

    const past = new Date(timestamp).getTime();
    const now = Date.now();
    const diff = Math.floor((now - past) / 1000); // in seconds

    if (diff < 60) return `${diff} sec ago`;
    if (diff < 3600) return `${Math.floor(diff / 60)} mins ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} hours ago`;
    if (diff < 2592000) return `${Math.floor(diff / 86400)} days ago`;

    return format(new Date(timestamp), "dd MMM yyyy");
  };

  const fetchHome = async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get("/api/documents/home");

      setData({
        recentFiles: res.data.recentFiles || [], // Use the array directly
        sharedFiles: res.data.sharedFiles || [],
        sharedFolders: res.data.sharedFolders || [],
        recentActivities: res.data.recentActivities || [],
      });
    } catch (err) {
      console.error(err);
      toast.error("Failed to load home data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHome();
    fetchLastActivity();
  }, []); // only once

  useEffect(() => {
    let debounceTimer = null;
    const handleUpdate = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchHome();
        fetchLastActivity();
      }, 300);
    };

    // Complete real-time subscription (Socket events, BroadcastChannel, localStorage cross-tab, focus, visibility)
    const unsubscribe = subscribeDocumentUpdates(handleUpdate, { throttleMs: 300 });

    const directEvents = [
      "documentsUpdated",
      "activityLogged",
      "activityUpdated",
      "versionCreated",
      "versionUpdated",
      "new_notification"
    ];
    const handleDirectSocket = () => handleUpdate();

    if (socket) {
      directEvents.forEach((ev) => socket.on(ev, handleDirectSocket));
    }

    window.addEventListener("documentsUpdated", handleUpdate);
    window.addEventListener("activityUpdated", handleUpdate);
    window.addEventListener("activityLogged", handleUpdate);

    // Heartbeat every 15 seconds to keep relative times ("5 sec ago" -> "1 min ago") fresh
    const timerInterval = setInterval(() => {
      fetchHome();
      fetchLastActivity();
    }, 15000);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubscribe();
      clearInterval(timerInterval);
      if (socket) {
        directEvents.forEach((ev) => socket.off(ev, handleDirectSocket));
      }
      window.removeEventListener("documentsUpdated", handleUpdate);
      window.removeEventListener("activityUpdated", handleUpdate);
      window.removeEventListener("activityLogged", handleUpdate);
    };
  }, []);


  const getIconForType = (type, selected) => {
    const iconClass = "w-[15px] h-[15px]";

    switch (type.toLowerCase()) {
      case "pdf":
        return <FaFilePdf className={`${iconClass} ${selected ? "text-white" : "text-[#ef4444]"}`} />;
      case "word":
        return <FaFileWord className={`${iconClass} ${selected ? "text-white" : "text-[#3b82f6]"}`} />;
      case "excel":
        return <FaFileExcel className={`${iconClass} ${selected ? "text-white" : "text-[#22c55e]"}`} />;
      case "ppt":
      case "powerpoint":
        return <FaFilePowerpoint className={`${iconClass} ${selected ? "text-white" : "text-[#f97316]"}`} />;
      case "image":
        return <FaFileImage className={`${iconClass} ${selected ? "text-white" : "text-[#a855f7]"}`} />;
      case "text":
        return <FaFileAlt className={`${iconClass} ${selected ? "text-white" : "text-[#64748b]"}`} />;
      case "csv":
        return <CsvSvgIcon size={15} opacity={selected ? 1 : 0.8} />;
      case "json":
        return <JsonSvgIcon size={15} opacity={selected ? 1 : 0.8} />;
      default:
        return <MoreHorizontal size={15} className={selected ? "text-white" : "text-gray-500"} />;
    }
  };

  // place this somewhere above the return or above table render
  const combinedSharedItems = currentFolderId ? [
    ...(folderContents.folders || []).map(f => ({ ...f, type: 'folder' })),
    ...(folderContents.files || []).map(f => ({ ...f, type: 'file' }))
  ] : [
    ...(data.sharedFiles || []),
    ...(data.sharedFolders || [])
  ];

  const filteredSharedFiles = combinedSharedItems.filter((row) => {
    const filename = (row.filename || row.name || "").toLowerCase();
    const q = (searchQuery || "").toLowerCase();

    // search match (filename)
    const matchesSearch = q ? filename.includes(q) : true;
    if (!matchesSearch) return false;

    const selectedArr = (Array.isArray(selectedDocType) ? selectedDocType : [selectedDocType])
      .map(t => (t || "").toLowerCase());

    const isAllSelected = selectedArr.includes("all") || selectedArr.length === 0;

    if (row.type === 'folder') {
      return isAllSelected;
    }

    if (isAllSelected) {
      return true;
    }

    const rowNormType = getNormalizedTypeForFile(row);
    return selectedArr.some(sel => sel === rowNormType || (sel === "powerpoint" && rowNormType === "ppt") || (sel === "ppt" && rowNormType === "ppt"));
  });

  const sortedSharedFiles = useMemo(() => {
    return [...filteredSharedFiles].sort((a, b) => {
      let valA, valB;
      if (sortField === "filename") {
        valA = (a.filename || "").toLowerCase();
        valB = (b.filename || "").toLowerCase();
      } else if (sortField === "size") {
        valA = Number(a.size || 0);
        valB = Number(b.size || 0);
      } else if (sortField === "shared_at") {
        valA = a.shared_at ? new Date(a.shared_at).getTime() : 0;
        valB = b.shared_at ? new Date(b.shared_at).getTime() : 0;
      }

      if (valA < valB) return sortOrder === "asc" ? -1 : 1;
      if (valA > valB) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });
  }, [filteredSharedFiles, sortField, sortOrder]);

  const openPreview = async (documentId, fileName, sharedId = null) => {
    try {
      await axiosInstance.post("/api/documents/mark-open", {
        documentId,
        sharedId,
      });
      fetchLastActivity(); // ✅ only here
      fetchHome(); // Also refresh home immediately
      window.dispatchEvent(new Event("documentsUpdated"));
      window.dispatchEvent(new Event("activityUpdated"));
    } catch (err) {
      console.error("mark-open failed", err);
    }
    setPreviewingFile({
      documentId,                 // active doc (initially original)
      parentDocId: documentId,    // 👈 VERY IMPORTANT
      fileName,
      sharedId,
      isShared: !!sharedId,        // 👈 explicit flag
    });
  };


  const getFileIcon = (filename, mimetype) => {
    if (!filename && !mimetype) return <img src={TxtIcon} alt="File" className="w-[20px] h-[20px] object-contain" />;

    const name = filename?.toLowerCase() || "";
    const type = mimetype?.toLowerCase() || "";

    if (type.includes("csv") || name.endsWith(".csv"))
      return <CsvSvgIcon size={20} />;
    if (type.includes("json") || name.endsWith(".json"))
      return <JsonSvgIcon size={20} />;
    if (type.includes("pdf") || name.endsWith(".pdf"))
      return <img src={PdfIcon} alt="PDF" className="w-[20px] h-[20px] object-contain" />;
    if (
      type.includes("word") ||
      name.endsWith(".doc") ||
      name.endsWith(".docx")
    )
      return <img src={WordIcon} alt="Word" className="w-[20px] h-[20px] object-contain" />;
    if (
      type.includes("excel") ||
      type.includes("spreadsheet") ||
      name.endsWith(".xls") ||
      name.endsWith(".xlsx")
    )
      return <img src={ExcelIcon} alt="Excel" className="w-[20px] h-[20px] object-contain" />;
    if (type.includes("image") || /\.(jpg|jpeg|png|gif|bmp|svg)$/i.test(name))
      return <img src={ImgIcon} alt="Image" className="w-[20px] h-[20px] object-contain" />;
    if (type.includes("powerpoint") || name.endsWith(".ppt") || name.endsWith(".pptx"))
      return <img src={PptIcon} alt="PPT" className="w-[20px] h-[20px] object-contain" />;

    return <img src={TxtIcon} alt="File" className="w-[20px] h-[20px] object-contain" />;
  };

  const formatFileSize = (size) => {
    if (!size) return "-";
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getFileTheme = (filename, mimetype) => {
    const name = (filename || "").toLowerCase();
    const type = (mimetype || "").toLowerCase();

    if (type.includes("csv") || name.endsWith(".csv")) {
      return {
        icon: <CsvSvgIcon size={18} />,
        bg: "bg-[#ecfdf5]",
        border: "border-[#d1fae5]",
      };
    }
    if (type.includes("json") || name.endsWith(".json")) {
      return {
        icon: <JsonSvgIcon size={18} />,
        bg: "bg-[#fefce8]",
        border: "border-[#fef08a]",
      };
    }
    if (type.includes("pdf") || name.endsWith(".pdf")) {
      return {
        icon: <img src={PdfIcon} alt="PDF" className="w-[18px] h-[18px] object-contain" />,
        bg: "bg-[#fef2f2]",
        border: "border-[#fee2e2]",
      };
    }
    if (
      type.includes("word") ||
      name.endsWith(".doc") ||
      name.endsWith(".docx")
    ) {
      return {
        icon: <img src={WordIcon} alt="Word" className="w-[18px] h-[18px] object-contain" />,
        bg: "bg-[#eff6ff]",
        border: "border-[#dbeafe]",
      };
    }
    if (
      type.includes("excel") ||
      type.includes("spreadsheet") ||
      name.endsWith(".xls") ||
      name.endsWith(".xlsx")
    ) {
      return {
        icon: <img src={ExcelIcon} alt="Excel" className="w-[18px] h-[18px] object-contain" />,
        bg: "bg-[#f0fdf4]",
        border: "border-[#dcfce7]",
      };
    }
    if (type.includes("image") || /\.(jpg|jpeg|png|gif|bmp|svg)$/i.test(name)) {
      return {
        icon: <img src={ImgIcon} alt="Image" className="w-[18px] h-[18px] object-contain" />,
        bg: "bg-[#faf5ff]",
        border: "border-[#f3e8ff]",
      };
    }
    if (type.includes("powerpoint") || name.endsWith(".ppt") || name.endsWith(".pptx")) {
      return {
        icon: <img src={PptIcon} alt="PPT" className="w-[18px] h-[18px] object-contain" />,
        bg: "bg-[#fffaf0]",
        border: "border-[#fef3c7]",
      };
    }
    if (type.includes("video") || name.endsWith(".mp4") || name.endsWith(".avi") || name.endsWith(".mov")) {
      return {
        icon: <FiVideo size={16} className="text-[#2563eb]" />,
        bg: "bg-[#eff6ff]",
        border: "border-[#dbeafe]",
      };
    }
    if (name.endsWith(".zip") || name.endsWith(".rar") || name.endsWith(".7z") || name.endsWith(".tar") || name.endsWith(".gz")) {
      return {
        icon: <FiFolder size={16} className="text-[#d97706]" />,
        bg: "bg-[#fff7ed]",
        border: "border-[#ffedd5]",
      };
    }

    // Fallback/hash-based for other types (like JMX)
    const colors = [
      {
        icon: <img src={TxtIcon} alt="File" className="w-[18px] h-[18px] object-contain" />, // fallback txt
        bg: "bg-[#faf5ff]",
        border: "border-[#f3e8ff]",
      },
      {
        icon: <img src={TxtIcon} alt="File" className="w-[18px] h-[18px] object-contain" />, // fallback txt
        bg: "bg-[#f0fdf4]",
        border: "border-[#dcfce7]",
      },
      {
        icon: <img src={TxtIcon} alt="File" className="w-[18px] h-[18px] object-contain" />, // fallback txt
        bg: "bg-[#eff6ff]",
        border: "border-[#dbeafe]",
      },
      {
        icon: <img src={TxtIcon} alt="File" className="w-[18px] h-[18px] object-contain" />, // fallback txt
        bg: "bg-[#fff7ed]",
        border: "border-[#ffedd5]",
      }
    ];

    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % colors.length;
    return colors[index];
  };

  const getAvatarInitial = (name = "") => {
    const clean = (name || "").trim();
    if (!clean) return "U";
    return clean.charAt(0).toUpperCase();
  };

  const getSharedToNames = (row = {}) => {
    if (row.shared_to_names) {
      const names = typeof row.shared_to_names === 'string'
        ? row.shared_to_names.split(",").map(n => n.trim()).filter(Boolean)
        : Array.isArray(row.shared_to_names) ? row.shared_to_names.filter(Boolean) : [];
      return Array.from(new Set(names));
    }
    return [];
  };

  const recentActivities = useMemo(() => {
    return (data.recentActivities || [])
      .slice(0, 7)
      .map((activity) => {
      const userFullName = activity.firstname
        ? `${activity.firstname} ${activity.lastname || ""}`.trim()
        : activity.email || "Someone";

      let desc = activity.description || "";
      if (desc && /^[A-Z]/.test(desc) && !desc.startsWith("IP") && !desc.startsWith("IMAP")) {
        desc = desc.charAt(0).toLowerCase() + desc.slice(1);
      }

      // If desc starts with "user someone@email.com logged in", format nicely
      if (/^user\s+\S+\s+logged\s+in/i.test(desc)) {
        desc = desc.replace(/^user\s+\S+\s+/i, "");
      }

      let type = "user";
      const action = (activity.action || "").toUpperCase();
      if (action === "UPLOAD" || action === "CONVERT") {
        type = "upload";
      } else if (action === "SHARE") {
        type = "share";
      } else if (action === "VIEW") {
        type = "view";
      } else if (action === "DOWNLOAD") {
        type = "download";
      }

      return {
        id: activity.id,
        text: `${userFullName} ${desc}`,
        time: activity.created_at ? formatLastActivity(activity.created_at) : "some time ago",
        type,
      };
    });
  }, [data.recentActivities]);

  return (
    <>
      <div className="flex flex-col gap-3.5 sm:gap-5 h-full overflow-y-auto p-3.5 sm:p-5 md:p-6 bg-[#F8FAFC]">

        {/* Header Section */}
        <div className="flex flex-col gap-0.5 sm:gap-1 shrink-0">
          <div className="flex items-center justify-between gap-2 w-full">
            <h1 className="text-[#1e293b] text-[14px] sm:text-[16px] md:text-[19px] font-bold m-0 flex items-center gap-1 min-w-0 truncate">
              <span>Hello, Admin !</span> <span role="img" aria-label="wave" className="shrink-0">👋</span>
            </h1>
            <div className="flex items-center gap-[4px] bg-white border border-[#bfdbfe] px-2 sm:px-[10px] py-[3.5px] sm:py-[4.5px] rounded-[8px] shadow-xs shrink-0">
              <FiClock size={10} className="text-[#2964c2] shrink-0" />
              <span className="text-[#2964c2] text-[10px] sm:text-[11px] leading-none whitespace-nowrap font-medium">
                Last updated: {lastActivity ? formatLastActivity(lastActivity) : "2 hours ago"}
              </span>
            </div>
          </div>
          <p className="text-[#64748b] text-[10.5px] sm:text-[11px] m-0">
            Here's what's happening in your workspace today.
          </p>
        </div>

        {/* Main Content Layout: Stacked on Mobile/Tablet (< 1024px), 2-Column on Desktop (>= 1024px) */}
        <div className="flex flex-col lg:flex-row gap-4 sm:gap-5 w-full flex-1 min-h-0 pb-2">
          
          {/* Left Column: Recent Uploaded Files & Shared Files */}
          <div className="flex-1 flex flex-col gap-4 sm:gap-5 min-w-0">
            
            {/* Recent Uploaded Files (Show 4 files for maximum spaciousness) */}
            {data.recentFiles.length > 0 && (
              <div className="shrink-0">
                <div className="flex justify-between items-center mb-[8px]">
                  <h2 className="text-[12px] sm:text-[13px] font-bold text-[#1e293b] m-0">Recent Uploaded Files</h2>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 w-full">
                  {[...data.recentFiles]
                    .sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0))
                    .slice(0, 4)
                    .map((file, index) => {
                      const ext = file.filename.includes('.') ? file.filename.split('.').pop().toUpperCase() : 'FILE';
                      const theme = getFileTheme(file.filename, file.mimetype);
                      return (
                        <div
                          key={index}
                          className="group/file bg-white rounded-[16px] p-2.5 sm:p-3 border border-[#f1f5f9] flex flex-col justify-between cursor-pointer transition-all duration-200 relative hover:shadow-[0_4px_12px_rgba(0,0,0,0.04)] hover:border-[#cbd5e1] w-full min-h-[88px]"
                          onClick={() => openPreview(file.id, file.filename, null)}
                        >
                          {/* Top Row: Icon + Badge */}
                          <div className="flex justify-between items-start mb-[6px]">
                            <div className={`w-[24px] h-[24px] ${theme.bg} shadow-xs border ${theme.border} rounded-lg flex items-center justify-center shrink-0`}>
                              {theme.icon}
                            </div>
                            <span className="text-[8.5px] sm:text-[9px] font-bold text-[#3b82f6] bg-[#eff6ff] px-[5px] py-[1.5px] rounded-full tracking-wide shrink-0">
                              {ext}
                            </span>
                          </div>
                          {/* File Name */}
                          <div className="text-[#1e293b] font-bold text-[11px] whitespace-nowrap overflow-hidden text-ellipsis mb-[2px] truncate" title={file.filename}>
                            {file.filename}
                          </div>
                          {/* Date */}
                          <div className="flex items-center gap-[3px] text-[#64748b] text-[10px] font-medium">
                            <FiCalendar size={10} />
                            <span>
                              {file.updated_at
                                ? format(new Date(file.updated_at), "dd MMM, HH:mm")
                                : "—"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Files Shared by You */}
            <div className="bg-white rounded-[20px] border border-[#e2e8f0] p-3.5 sm:p-4 md:p-5 flex flex-col flex-1 min-h-0 shadow-xs">
              {/* Table Header Row */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3.5 shrink-0">
                <div className="flex items-center gap-[6px]">
                  {currentFolderId ? (
                    <button
                      onClick={handleGoBack}
                      className="flex items-center justify-center rounded-md border-none bg-transparent p-1 text-[#3b82f6] transition-colors hover:bg-blue-50 cursor-pointer"
                      title="Go Back"
                    >
                      <FiArrowLeft size={14} />
                    </button>
                  ) : (
                    <div className="w-[24px] h-[24px] bg-[#eff6ff] text-[#3b82f6] rounded-md flex items-center justify-center shrink-0">
                      <FiUsers size={12} />
                    </div>
                  )}
                  <div className="flex flex-col">
                    <div className="flex items-center gap-[6px]">
                      <h2 className="m-0 text-[12.5px] sm:text-[13px] text-[#1e293b] font-bold leading-none self-center">
                        Items Shared by You
                      </h2>
                      <span className="bg-[#3b82f6] text-white text-[9.5px] font-bold w-[17px] h-[17px] flex items-center justify-center rounded-full shrink-0 self-center leading-none">
                        {combinedSharedItems.length}
                      </span>
                    </div>
                    {folderPath.length > 0 && (
                      <div className="flex items-center gap-1 mt-1 flex-wrap">
                        {folderPath.map((item, index) => (
                          <React.Fragment key={item.id || index}>
                            {index > 0 && <span className="select-none text-[10px] text-gray-400">{">"}</span>}
                            <button
                              className={`rounded px-1 leading-none transition-colors border-none bg-transparent cursor-pointer ${
                                index === folderPath.length - 1
                                  ? "border border-blue-100 bg-blue-50 py-0.5 text-[9.5px] font-semibold text-blue-700"
                                  : "text-[10px] text-gray-500 hover:text-blue-500"
                              }`}
                              onClick={() => handleBreadcrumbClick(index)}
                            >
                              {item.name}
                            </button>
                          </React.Fragment>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                  <div className="relative flex-1 sm:flex-initial">
                    <FiSearch className="absolute left-[10px] top-1/2 -translate-y-1/2 text-[#94a3b8]" size={12} />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search shared..."
                      className="pl-[28px] pr-[10px] py-[4.5px] bg-[#f8fafc] border border-[#e2e8f0] rounded-full text-[11px] w-full sm:w-[150px] md:w-[170px] font-normal text-[#1e293b] placeholder:text-[9.5px] placeholder:text-[#94a3b8] focus:outline-none focus:bg-white focus:border-[#cbd5e1] transition-colors"
                    />
                  </div>
                  <button
                    onClick={handleSortToggle}
                    className="flex items-center gap-[4px] px-[10px] py-[4.5px] bg-[#f8fafc] border border-[#e2e8f0] rounded-full text-[11px] font-semibold text-[#64748b] hover:bg-[#f1f5f9] hover:border-[#cbd5e1] transition-all cursor-pointer shrink-0"
                  >
                    <ArrowUpDown size={12} className="text-[#64748b]" /> Sort
                  </button>
                </div>
              </div>

              {/* Document Type Filter Chips */}
              <div className="flex items-center gap-[6px] mb-3 overflow-x-auto no-scrollbar pb-[2px] shrink-0">
                {["All", ...getVisibleTypes()].map((type, index) => {
                  const displayLabel = {
                    All: "All",
                    pdf: "Pdf",
                    excel: "Excel",
                    csv: "CSV",
                    word: "Word",
                    image: "Image",
                    text: "Text",
                    ppt: "Ppt",
                    json: "JSON",
                    other: "Others",
                  };

                  const isAllActive = Array.isArray(selectedDocType)
                    ? selectedDocType.map((t) => t.toLowerCase()).includes("all")
                    : (selectedDocType || "All").toLowerCase() === "all";

                  const isActive =
                    type === "All"
                      ? isAllActive
                      : Array.isArray(selectedDocType)
                      ? selectedDocType.map((t) => t.toLowerCase()).includes(type.toLowerCase())
                      : selectedDocType?.toLowerCase() === type.toLowerCase();

                  return (
                    <button
                      key={index}
                      onClick={() => {
                        if (type === "All") {
                          setSelectedDocType("All");
                        } else {
                          const currentSelection = Array.isArray(selectedDocType)
                            ? selectedDocType.filter((t) => t.toLowerCase() !== "all")
                            : selectedDocType && selectedDocType !== "All"
                            ? [selectedDocType]
                            : [];
                          const lowerType = type.toLowerCase();
                          const isCurrentlyActive = currentSelection.map((t) => t.toLowerCase()).includes(lowerType);

                          if (isCurrentlyActive) {
                            const filtered = currentSelection.filter((t) => t.toLowerCase() !== lowerType);
                            setSelectedDocType(filtered.length === 0 ? "All" : filtered);
                          } else {
                            setSelectedDocType([...currentSelection, type]);
                          }
                        }
                      }}
                      className={`flex items-center gap-[4px] border rounded-full px-[10px] py-[3.5px] text-[10.5px] sm:text-[11px] font-bold whitespace-nowrap transition-all shadow-xs cursor-pointer ${
                        isActive
                          ? "border-[#3b82f6] bg-[#3b82f6] text-white"
                          : "border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f1f5f9]"
                      }`}
                    >
                      {type !== "All" && getIconForType(type, isActive)}
                      <span>{displayLabel[type] || type.charAt(0).toUpperCase() + type.slice(1)}</span>
                    </button>
                  );
                })}

                {/* "... more" popover button */}
                {(getHiddenTypes().length > 0 || derivedFileTypes.length > 2) && (
                  <div ref={moreMenuRef} className="relative shrink-0">
                    <button
                      ref={moreButtonRef}
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = moreButtonRef.current?.getBoundingClientRect();
                        if (rect) {
                          const popoverWidth = 220;
                          const popoverHeight = 260;
                          const left = Math.max(10, Math.min(rect.left, window.innerWidth - popoverWidth - 10));
                          
                          // Determine if popover fits below or should flip above
                          let top = rect.bottom + 6;
                          if (top + popoverHeight > window.innerHeight - 10) {
                            if (rect.top - popoverHeight - 6 >= 10) {
                              top = rect.top - popoverHeight - 6;
                            } else {
                              top = Math.max(10, window.innerHeight - popoverHeight - 10);
                            }
                          }
                          setPopoverPos({ top, left });
                        }
                        const currentSelection = Array.isArray(selectedDocType)
                          ? selectedDocType
                          : [selectedDocType];
                        setTempSelectedTypes(currentSelection);
                        setShowMoreMenu((prev) => !prev);
                      }}
                      className={`flex items-center gap-[4px] border rounded-full px-[10px] py-[3.5px] text-[10.5px] sm:text-[11px] font-bold whitespace-nowrap transition-all shadow-xs cursor-pointer ${
                        showMoreMenu
                          ? "border-[#3b82f6] bg-blue-50 text-[#3b82f6]"
                          : "border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f1f5f9]"
                      }`}
                    >
                      <MoreHorizontal size={13} className={showMoreMenu ? "text-[#3b82f6]" : "text-gray-500"} />
                      <span>more</span>
                      {getHiddenTypes().length > 0 && (
                        <span className="bg-gray-100 text-gray-500 rounded-full text-[9px] px-1.5 py-0.5 ml-0.5 font-bold">
                          +{getHiddenTypes().length}
                        </span>
                      )}
                    </button>

                    {/* Portal: renders positioned right next to the button without breaking layout */}
                    {showMoreMenu && ReactDOM.createPortal(
                      <div
                        ref={portalRef}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          position: "fixed",
                          top: popoverPos.top,
                          left: popoverPos.left,
                          zIndex: 99999,
                        }}
                        className="bg-white border border-gray-100 rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.15)] w-[220px] max-w-[calc(100vw-20px)] p-3 text-left animate-in fade-in zoom-in-95 duration-100"
                      >
                        {/* Header */}
                        <div className="flex justify-between items-center mb-2">
                          <span className="text-xs font-bold text-gray-800">Filter by Type</span>
                          <button
                            onClick={() => setTempSelectedTypes(["All"])}
                            className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold bg-transparent border-none cursor-pointer"
                          >
                            Clear all
                          </button>
                        </div>

                        <div className="text-[9px] font-bold text-gray-400 uppercase tracking-wider mb-2">
                          File Type
                        </div>

                        {/* Options List */}
                        <div className="flex flex-col gap-1 mb-3 max-h-[160px] overflow-y-auto pr-1">
                          {[
                            { key: "All", label: "All Types" },
                            ...derivedFileTypes.map((t) => ({
                              key: t,
                              label:
                                {
                                  pdf: "PDF",
                                  word: "Word (DOCX)",
                                  excel: "Excel (XLSX)",
                                  csv: "CSV",
                                  ppt: "PowerPoint (PPTX)",
                                  image: "Image",
                                  text: "Text",
                                  json: "JSON",
                                  other: "Others",
                                }[t] || t.charAt(0).toUpperCase() + t.slice(1),
                            })),
                          ].map((opt) => {
                            const isChecked = tempSelectedTypes
                              .map((t) => t.toLowerCase())
                              .includes(opt.key.toLowerCase());
                            return (
                              <div
                                key={opt.key}
                                onClick={() => {
                                  if (opt.key === "All") {
                                    setTempSelectedTypes(["All"]);
                                  } else {
                                    let updated = [...tempSelectedTypes].filter(
                                      (t) => t.toLowerCase() !== "all"
                                    );
                                    if (isChecked) {
                                      updated = updated.filter(
                                        (t) => t.toLowerCase() !== opt.key.toLowerCase()
                                      );
                                      if (updated.length === 0) updated = ["All"];
                                    } else {
                                      updated.push(opt.key);
                                    }
                                    setTempSelectedTypes(updated);
                                  }
                                }}
                                className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-gray-600 hover:text-gray-900 font-medium py-1 px-2 rounded-lg hover:bg-gray-50 transition-colors"
                              >
                                <div
                                  className={`w-[15px] h-[15px] rounded-[4px] border flex items-center justify-center transition-all flex-shrink-0 ${
                                    isChecked
                                      ? "bg-blue-600 border-blue-600 text-white"
                                      : "bg-white border-gray-300"
                                  }`}
                                >
                                  {isChecked && (
                                    <svg className="w-2 h-2 fill-current" viewBox="0 0 20 20">
                                      <path d="M0 11l2-2 5 5L18 3l2 2L7 18z" />
                                    </svg>
                                  )}
                                </div>
                                <span>{opt.label}</span>
                              </div>
                            );
                          })}
                        </div>

                        {/* Apply Button */}
                        <button
                          onClick={() => {
                            setSelectedDocType(tempSelectedTypes);
                            setShowMoreMenu(false);
                          }}
                          className="w-full py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer border-none shadow-sm transition-colors text-center"
                        >
                          Apply Filters
                        </button>
                      </div>,
                      document.body
                    )}
                  </div>
                )}
              </div>

              {/* Table or Empty State */}
              <div className="w-full flex-1 min-h-0 overflow-x-auto">
                {loading || tableLoading ? (
                  <div className="flex justify-center items-center h-[120px] text-[#64748b] text-[11px] font-medium">
                    Loading shared files...
                  </div>
                ) : sortedSharedFiles.length > 0 ? (
                  <div className="w-full min-w-[320px]">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="text-[#94a3b8] text-[9.5px] sm:text-[10px] tracking-wider font-bold border-b border-[#f1f5f9] select-none">
                          <th
                            className="pb-[8px] uppercase cursor-pointer hover:text-slate-600 transition-colors"
                            onClick={() => handleHeaderSort("filename")}
                          >
                            <div className="flex items-center gap-1">
                              <span>FILE/FOLDER</span>
                              {sortField === "filename" ? (
                                sortOrder === "asc" ? <ArrowUp size={8} /> : <ArrowDown size={8} />
                              ) : <ArrowUpDown size={8} />}
                            </div>
                          </th>
                          <th className="hidden md:table-cell pb-[8px] uppercase">SHARED WITH</th>
                          <th
                            className="pb-[8px] uppercase cursor-pointer hover:text-slate-600 transition-colors whitespace-nowrap"
                            onClick={() => handleHeaderSort("shared_at")}
                          >
                            <div className="flex items-center gap-1">
                              <span>SHARED ON</span>
                              {sortField === "shared_at" ? (
                                sortOrder === "asc" ? <ArrowUp size={8} /> : <ArrowDown size={8} />
                              ) : <ArrowUpDown size={8} />}
                            </div>
                          </th>
                          <th className="hidden sm:table-cell pb-[8px] uppercase whitespace-nowrap">LAST OPENED</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedSharedFiles.map((row, index) => {
                          const isFolder = row.type === 'folder';
                          const theme = isFolder
                            ? { bg: 'bg-[#fffaf0]', border: 'border-[#fef3c7]', icon: <FiFolder size={14} className="text-[#fbbc04]" /> }
                            : getFileTheme(row.filename || row.name, row.mimetype);
                          
                          return (
                            <tr
                              key={`${row.shared_id}-${index}`}
                              className="border-b border-[#f1f5f9] hover:bg-slate-50 transition-colors cursor-pointer group"
                              onClick={() => {
                                if (isFolder) {
                                  handleFolderClick(row);
                                } else {
                                  openPreview(row.document_id || row.id, row.filename || row.name, null);
                                }
                              }}
                            >
                              <td className="py-[9px] pr-2">
                                <div className="flex items-center gap-[8px] min-w-0">
                                  <div className={`shrink-0 w-[26px] h-[26px] flex items-center justify-center ${theme.bg} rounded shadow-xs border ${theme.border}`}>
                                    {theme.icon}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-[6px]">
                                      <div className="text-[#1e293b] font-bold text-[11px] truncate max-w-[140px] xs:max-w-[180px] sm:max-w-[240px]" title={row.filename || row.name}>
                                        {row.filename || row.name}
                                      </div>
                                      {isFolder && (
                                        <span className="rounded bg-[#fff5e6] px-1 py-0.5 text-[8.5px] font-semibold uppercase text-[#e37400] shrink-0">
                                          Folder
                                        </span>
                                      )}
                                    </div>
                                    {!isFolder && row.size && (
                                      <div className="text-[9.5px] font-medium text-[#94a3b8] mt-[1px]">
                                        {formatFileSize(row.size)}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="hidden md:table-cell py-[9px] px-2" onClick={(e) => e.stopPropagation()}>
                                <div className="relative inline-flex group select-none hover:z-50">
                                  <div className="flex items-center">
                                    {(() => {
                                      const names = getSharedToNames(row);
                                      const visibleNames = names.slice(0, 3);
                                      const extraCount = Math.max(0, names.length - visibleNames.length);

                                      return (
                                        <>
                                          {visibleNames.length > 0 ? (
                                            visibleNames.map((name, index) => (
                                              <span
                                                key={`${name}-${index}`}
                                                className={`flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-[#202124] text-[10px] font-semibold text-white ${index > 0 ? "-ml-1.5" : ""
                                                  }`}
                                                title={name}
                                              >
                                                {getAvatarInitial(name)}
                                              </span>
                                            ))
                                          ) : (
                                            <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-[#202124] text-[10px] font-semibold text-white">
                                              U
                                            </span>
                                          )}

                                          {extraCount > 0 && (
                                            <span className="-ml-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-[#eef4ff] text-[9px] font-bold text-[#2f6df6]">
                                              +{extraCount}
                                            </span>
                                          )}
                                        </>
                                      );
                                    })()}
                                  </div>
                                  {/* Hover Tooltip showing all names */}
                                  {(() => {
                                    const names = getSharedToNames(row);
                                    if (names.length === 0) return null;
                                    return (
                                      <div className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1.5 w-[180px] rounded-lg border border-gray-200 bg-white p-1.5 opacity-0 shadow-lg transition-all duration-155 group-hover:visible group-hover:opacity-100">
                                        <div className="max-h-36 overflow-y-auto">
                                          {names.map((name, idx) => (
                                            <div key={`${name}-tooltip-${idx}`} className="flex items-center gap-2 rounded px-1.5 py-1 text-[10.5px] text-gray-700">
                                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#202124] text-[9px] font-semibold text-white shrink-0">
                                                {getAvatarInitial(name)}
                                              </span>
                                              <span className="truncate">{name}</span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </div>
                              </td>
                              <td className="py-[9px] px-2 text-[10.5px] sm:text-[11px] font-medium text-[#475569] whitespace-nowrap">
                                <span>{row.shared_at ? format(new Date(row.shared_at), "dd MMM yyyy") : "—"}</span>
                              </td>
                              <td className="hidden sm:table-cell py-[9px] pl-2">
                                {row.last_opened_at && row.last_opened_by_name ? (
                                  <div className="flex flex-col">
                                    <span className="text-[10.5px] sm:text-[11px] font-semibold text-[#475569]">
                                      {(() => {
                                        const openedAt = new Date(row.last_opened_at);
                                        return isToday(openedAt)
                                          ? format(openedAt, "'Today,' hh:mm a")
                                          : format(openedAt, "dd MMM, hh:mm a");
                                      })()}
                                    </span>
                                    <span className="text-[9px] text-[#94a3b8]">
                                      by {row.last_opened_by_name}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-[#94a3b8] text-[9.5px] sm:text-[10px] font-medium">Not Viewed</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-[40px] text-[#64748b] text-[11px] font-medium">
                    <FiUsers size={24} className="text-[#cbd5e1] mb-[8px]" />
                    <span>No shared files found</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Recent Activity (Stacked below on mobile/tablet, right sidebar on desktop) */}
          <div className="w-full lg:w-[280px] xl:w-[320px] shrink-0 flex flex-col">
            <div className="bg-white rounded-[20px] border border-[#e2e8f0] p-3.5 sm:p-4 flex flex-col shadow-xs">
              <div className="flex items-center justify-between gap-[6px] mb-3 shrink-0">
                <div className="flex items-center gap-[6px]">
                  <div className="w-[24px] h-[24px] bg-[#eff6ff] text-[#3b82f6] rounded-md flex items-center justify-center shrink-0">
                    <FiActivity size={12} />
                  </div>
                  <h2 className="m-0 text-[12.5px] sm:text-[13px] text-[#1e293b] font-bold">
                    Recent Activity
                  </h2>
                </div>
                {recentActivities.length > 0 && (
                  <span className="text-[9px] text-[#64748b] font-medium bg-[#f8fafc] px-2 py-0.5 rounded-full border border-[#e2e8f0]">
                    {recentActivities.length} recent
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {recentActivities.length > 0 ? (
                  recentActivities.map((activity) => (
                    <div
                      key={activity.id}
                      className="group flex items-start gap-2.5 p-2 rounded-xl hover:bg-[#f8fafc] transition-all border border-transparent hover:border-[#f1f5f9] cursor-default"
                      title={activity.text}
                    >
                      <div
                        className={`w-[24px] h-[24px] shrink-0 rounded-full flex items-center justify-center mt-0.5 shadow-xs ${
                          activity.type === 'upload'
                            ? 'bg-[#eff6ff] text-[#3b82f6]'
                            : activity.type === 'user'
                            ? 'bg-[#f0fdf4] text-[#22c55e]'
                            : activity.type === 'share'
                            ? 'bg-[#faf5ff] text-[#a855f7]'
                            : activity.type === 'view'
                            ? 'bg-[#f0f9ff] text-[#0284c7]'
                            : activity.type === 'download'
                            ? 'bg-[#ecfdf5] text-[#059669]'
                            : 'bg-[#f1f5f9] text-[#64748b]'
                        }`}
                      >
                        {activity.type === 'upload' && <FiUpload size={11} />}
                        {activity.type === 'user' && <FiUser size={11} />}
                        {activity.type === 'share' && <FiShare2 size={11} />}
                        {activity.type === 'view' && <FiEye size={11} />}
                        {activity.type === 'download' && <ArrowDown size={11} />}
                        {!['upload', 'user', 'share', 'view', 'download'].includes(activity.type) && <FiClock size={11} />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p
                          className="text-[11px] font-semibold text-[#334155] m-0 mb-[1px] leading-[1.3] truncate max-w-full group-hover:text-blue-600 transition-colors"
                          title={activity.text}
                        >
                          {activity.text}
                        </p>
                        <p className="text-[9.5px] font-normal text-[#94a3b8] m-0 flex items-center gap-1">
                          <FiClock size={9} className="shrink-0" />
                          <span className="truncate">{activity.time}</span>
                        </p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="flex flex-col items-center justify-center py-6 text-[#64748b] text-[11px] font-medium">
                    <FiClock size={20} className="text-[#cbd5e1] mb-[8px]" />
                    <span>No recent activity</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* DocumentViewer Modal */}
      {previewingFile && (
        <div className="fixed inset-0 lg:absolute lg:inset-0 bg-[#f5f6f7] z-[100] flex">
          <DocumentViewer
            documentId={previewingFile.documentId}
            parentDocId={previewingFile.parentDocId}
            isVersion={previewingFile.isVersion || false}
            versionNum={previewingFile.versionNum || 0}
            fileName={previewingFile.fileName}
            sharedId={previewingFile.sharedId}
            isShared={previewingFile.isShared}
            source={previewingFile.isShared ? "shared" : "myfiles"}
            onClose={() => {
              setPreviewingFile(null);
              setSidebarExplorerMode(false);
            }}
            setSidebarExplorerMode={setSidebarExplorerMode}
            setSelectedItems={setSelectedItems}
            axiosInstance={axiosInstance}
            API_URL={API_URL}
            RAG_URL={RAG_URL}
            toast={toast}
            useUpload={useUpload}
            setIsMobileSidebarOpen={setIsMobileSidebarOpen}
          />
        </div>
      )}
    </>
  );
}

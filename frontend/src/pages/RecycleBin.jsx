import React, { useEffect, useState, useMemo } from "react";
import { 
  ArrowUp, 
  ArrowDown, 
  ArrowUpDown,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FileText,
  RefreshCw,
  Trash2,
  X,
  Eye,
  EyeOff,
  Clock,
  Lock,
  AlertTriangle,
  ShieldAlert,
  Settings
} from "lucide-react";

import WordIcon from "../assets/icons/word-icon.png";
import ExcelIcon from "../assets/icons/excel-icon.png";
import PdfIcon from "../assets/icons/pdf-icon.png";
import PptIcon from "../assets/icons/ppt-icon.png";
import TxtIcon from "../assets/icons/txt-icon.png";
import CsvIcon from "../assets/icons/csv-icon.png";
import ImgIcon from "../assets/icons/img-icon.png";
import { computeFolderSizes, formatFileSize } from "../utils/folderSizeHelper";
import { CsvSvgIcon, JsonSvgIcon } from "../components/file/fileIconHelper";
import DocumentViewer from "../components/viewer/DocumentViewer";

const RecycleBin = ({ axiosInstance, toast, API_URL, RAG_URL, setAccessToken, useUpload }) => {
  const [docs, setDocs] = useState([]);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(false);
  const [currentFolder, setCurrentFolder] = useState(null);
  const [folderStack, setFolderStack] = useState([]);
  const [expandedGroups, setExpandedGroups] = useState({});
  const [sortField, setSortField] = useState("name");
  const [sortOrder, setSortOrder] = useState("ascending");
  const [detailsModalDoc, setDetailsModalDoc] = useState(null);
  const [previewingFile, setPreviewingFile] = useState(null);

  // 🔐 Two-Tier Permanent Delete Modal & Password Verification State
  const [showPermanentDeleteModal, setShowPermanentDeleteModal] = useState(false);
  const [permanentDeletePassword, setPermanentDeletePassword] = useState("");
  const [showDeletePassword, setShowDeletePassword] = useState(false);
  const [permanentDeleteError, setPermanentDeleteError] = useState("");
  const [isDeletingPermanent, setIsDeletingPermanent] = useState(false);

  // 🕒 Dynamic Auto-Purge Retention Policy State (Super Admin Configurable)
  const [retentionDays, setRetentionDays] = useState(15);
  const [userRole, setUserRole] = useState("User");
  const [showRetentionModal, setShowRetentionModal] = useState(false);
  const [retentionInput, setRetentionInput] = useState("15");
  const [savingRetention, setSavingRetention] = useState(false);

  const handlePreviewDoc = (doc, { isChild = false, parentDoc = null } = {}) => {
    if (doc.type === "folder" && !isChild) {
      handleFolderClick(doc);
      return;
    }
    const documentId = doc.id;
    const parentDocId = parentDoc ? parentDoc.id : (doc.document_id || doc.id);
    const isVersion = Boolean(
      isChild ||
      doc.isVersion === true ||
      doc.isVersion === 1 ||
      doc.file_type === "version" ||
      (doc.document_id && String(doc.document_id) !== String(doc.id))
    );
    const versionNum = isVersion ? (doc.version_number || 0) : 0;

    setPreviewingFile({
      documentId,
      parentDocId,
      fileName: doc.filename,
      versionNum,
      isVersion,
      source: "recyclebin",
    });
  };

  const folderSizesMap = useMemo(() => {
    const folders = (docs || []).filter((d) => d.type === "folder");
    const files = (docs || []).filter((d) => d.type !== "folder");
    return computeFolderSizes(folders, files);
  }, [docs]);

  const sortedDocs = useMemo(() => {
    const preparedDocs = (docs || []).map((d) => {
      if (d.type === "folder") {
        const computed = folderSizesMap.get(Number(d.id));
        return {
          ...d,
          size: computed !== undefined ? computed : (d.size || 0),
          folder_size: computed !== undefined ? computed : (d.folder_size || 0),
        };
      }
      return d;
    });

    return [...preparedDocs].sort((a, b) => {
      let valA, valB;
      if (sortField === "name") {
        valA = (a.filename || a.name || "").toLowerCase();
        valB = (b.filename || b.name || "").toLowerCase();
        return sortOrder === "ascending"
          ? valA.localeCompare(valB, undefined, { numeric: true, sensitivity: "base" })
          : valB.localeCompare(valA, undefined, { numeric: true, sensitivity: "base" });
      } else if (sortField === "size") {
        valA = Number(a.size !== undefined && a.size !== null ? a.size : (a.folder_size || 0));
        valB = Number(b.size !== undefined && b.size !== null ? b.size : (b.folder_size || 0));
        return sortOrder === "ascending" ? valA - valB : valB - valA;
      } else if (sortField === "date") {
        valA = a.deleted_at ? new Date(a.deleted_at).getTime() : 0;
        valB = b.deleted_at ? new Date(b.deleted_at).getTime() : 0;
        return sortOrder === "ascending" ? valA - valB : valB - valA;
      }
      return 0;
    });
  }, [docs, sortField, sortOrder, folderSizesMap]);

  const handleHeaderSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
    } else {
      setSortField(field);
      setSortOrder("ascending");
    }
  };

  const renderSortIcon = (field) => {
    if (sortField === field) {
      return sortOrder === "ascending" ? (
        <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500 shrink-0" />
      ) : (
        <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500 shrink-0" />
      );
    }
    return <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300 shrink-0" />;
  };

  const fetchRecycleBin = async (folderId = null) => {
    setLoading(true);
    try {
      const token = localStorage.getItem("token");
      let res;

      if (folderId) {
        res = await axiosInstance.get(
          `/api/documents/recyclebin/folder/${folderId}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        setDocs(res.data.contents);
        setCurrentFolder(res.data.folder);
      } else {
        res = await axiosInstance.get(`/api/documents/recyclebin`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        setDocs(res.data);
        setCurrentFolder(null);
      }
    } catch (error) {
      console.error("Error fetching recycle bin:", error);
      toast.error("Failed to load items");
    } finally {
      setLoading(false);
    }
  };

  const getRoleFromToken = () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return "User";
      const payload = token.split(".")[1];
      if (!payload) return "User";
      const decoded = JSON.parse(atob(payload));
      return decoded.role || decoded.Role || "User";
    } catch (e) {
      return "User";
    }
  };

  const fetchRetentionSettings = async () => {
    try {
      const token = localStorage.getItem("token");
      const res = await axiosInstance.get("/api/documents/recyclebin/settings", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.data && res.data.retention_days) {
        const days = Number(res.data.retention_days);
        setRetentionDays(days);
        setRetentionInput(String(days));
      }
    } catch (err) {
      console.error("Failed to fetch recycle bin retention settings:", err);
    }
  };

  const handleSaveRetention = async () => {
    const days = parseInt(retentionInput, 10);
    if (isNaN(days) || days < 1 || days > 365) {
      toast.error("Please enter a valid retention period between 1 and 365 days.");
      return;
    }

    setSavingRetention(true);
    try {
      const token = localStorage.getItem("token");
      const res = await axiosInstance.put(
        "/api/documents/recyclebin/settings",
        { retention_days: days },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setRetentionDays(days);
      setShowRetentionModal(false);
      toast.success(res.data.message || `Auto-purge retention set to ${days} days.`);
      // Refresh items so purge runs if any items expired under new policy
      fetchRecycleBin(currentFolder ? currentFolder.id : null);
    } catch (err) {
      console.error("Failed to update retention policy:", err);
      toast.error(err.response?.data?.message || "Failed to update retention policy.");
    } finally {
      setSavingRetention(false);
    }
  };

  const isSuperAdmin = userRole === "Super Admin";

  useEffect(() => {
    setUserRole(getRoleFromToken());
    fetchRetentionSettings();
    fetchRecycleBin();
  }, []);

  const toggleExpand = (docId) => {
    setExpandedGroups((prev) => ({ ...prev, [docId]: !prev[docId] }));
  };

  const toggleSelect = (doc) => {
    const key = `${doc.type}-${doc.id}`;
    const hasVersions = doc.versions && doc.versions.length > 0;

    setSelected((prev) => {
      if (prev.includes(key)) {
        let keysToRemove = [key];
        if (hasVersions) {
          keysToRemove = keysToRemove.concat(
            doc.versions.map((v) => `version-${v.id}`)
          );
        }
        return prev.filter((i) => !keysToRemove.includes(i));
      }

      let keysToAdd = [key];
      if (hasVersions) {
        keysToAdd = keysToAdd.concat(doc.versions.map((v) => `version-${v.id}`));
      }
      return [...new Set([...prev, ...keysToAdd])];
    });
  };

  const handleOpenPermanentDeleteModal = () => {
    if (selected.length === 0) return;
    setPermanentDeletePassword("");
    setPermanentDeleteError("");
    setShowDeletePassword(false);
    setShowPermanentDeleteModal(true);
  };

  const handleConfirmPermanentDelete = async (e) => {
    if (e) e.preventDefault();

    if (!permanentDeletePassword || !permanentDeletePassword.trim()) {
      setPermanentDeleteError("Please enter your account password to authorize permanent deletion.");
      return;
    }

    const token = localStorage.getItem("token");
    setIsDeletingPermanent(true);
    setPermanentDeleteError("");

    try {
      const documentIds = selected
        .filter((key) => key.startsWith("file-"))
        .map((key) => Number(key.split("-")[1]));
      const folderIds = selected
        .filter((key) => key.startsWith("folder-"))
        .map((key) => Number(key.split("-")[1]));

      const deletePromises = [];

      if (documentIds.length > 0) {
        deletePromises.push(
          axiosInstance.post(
            `/api/documents/recyclebin/delete`,
            { ids: documentIds, type: "documents", password: permanentDeletePassword },
            { headers: { Authorization: `Bearer ${token}` } }
          )
        );
      }

      if (folderIds.length > 0) {
        deletePromises.push(
          axiosInstance.post(
            `/api/documents/recyclebin/delete`,
            { ids: folderIds, type: "folders", password: permanentDeletePassword },
            { headers: { Authorization: `Bearer ${token}` } }
          )
        );
      }

      await Promise.all(deletePromises);
      toast.success(`${selectedCount} item(s) permanently deleted`);
      setShowPermanentDeleteModal(false);
      setPermanentDeletePassword("");
      setSelected([]);
      fetchRecycleBin(currentFolder?.id || null);
    } catch (error) {
      console.error("Error deleting permanently:", error);
      const errMsg =
        error.response?.data?.message ||
        "Failed to delete items. Please verify your password.";
      setPermanentDeleteError(errMsg);
    } finally {
      setIsDeletingPermanent(false);
    }
  };

  const handleRestore = async () => {
    const token = localStorage.getItem("token");
    try {
      const itemsToRestore = [];
      const processedParents = new Set();

      for (const key of selected) {
        const [type, id] = key.split("-");

        if (type === "file" || type === "folder") {
          itemsToRestore.push({ id: Number(id), type });
          if (type === "file") processedParents.add(Number(id));
        } else if (type === "version") {
          const versionId = Number(id);
          const parentDoc = docs.find(
            (d) => d.versions && d.versions.some((v) => v.id === versionId)
          );

          if (parentDoc && processedParents.has(parentDoc.id)) {
            continue;
          }
          itemsToRestore.push({ id: versionId, type: "version" });
        }
      }

      await axiosInstance.post(
        `/api/documents/recyclebin/restore`,
        { ids: itemsToRestore },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success("Item(s) restored successfully");
      setSelected([]);
      setExpandedGroups({});
      fetchRecycleBin(currentFolder?.id || null);
    } catch (error) {
      console.error("Error restoring items:", error);
      const msg = error.response?.data?.message || "Failed to restore items";
      toast.error(msg);
    }
  };

  const selectAll = () => {
    const allTopLevelKeys = docs.map((d) => `${d.type}-${d.id}`);
    const allSelected =
      allTopLevelKeys.length > 0 &&
      allTopLevelKeys.every((k) => selected.includes(k));

    if (allSelected) {
      setSelected([]);
      return;
    }

    const allKeys = [];
    docs.forEach((d) => {
      allKeys.push(`${d.type}-${d.id}`);
      if (d.versions && d.versions.length > 0) {
        d.versions.forEach((v) => allKeys.push(`version-${v.id}`));
      }
    });
    setSelected([...new Set(allKeys)]);
  };

  const handleFolderClick = (folder) => {
    if (folder.type === "folder") {
      setFolderStack((prev) => [...prev, currentFolder]);
      fetchRecycleBin(folder.id);
    }
  };

  const handleBackClick = () => {
    if (folderStack.length > 0) {
      const previousFolder = folderStack[folderStack.length - 1];
      setFolderStack((prev) => prev.slice(0, -1));
      fetchRecycleBin(previousFolder?.id || null);
      return;
    }

    setCurrentFolder(null);
    setFolderStack([]);
    fetchRecycleBin();
  };

  const handleClickSelected = () => {
    setSelected([]);
  };

  const getSelectableCount = () => {
    return selected.filter(
      (key) => key.startsWith("file-") || key.startsWith("folder-")
    ).length;
  };

  const formatDeletedDate = (dateStr) => {
    if (!dateStr) return "--";
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return "--";
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }) + ", " + date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  // 🕒 Two-Tier Soft Delete Retention Engine (Dynamic: Default 15 Days)
  const getRetentionInfo = (deletedAt) => {
    const effectiveDays = Number(retentionDays) || 15;
    if (!deletedAt) {
      return {
        label: `Auto-purges in ${effectiveDays} days`,
        daysLeft: effectiveDays,
        urgency: "normal",
        badgeClass: "bg-slate-50 text-slate-700 border border-slate-200",
        pillClass: "bg-slate-100 text-slate-700 border border-slate-200/90",
      };
    }

    const deletedTime = new Date(deletedAt).getTime();
    if (Number.isNaN(deletedTime)) {
      return {
        label: `Auto-purges in ${effectiveDays} days`,
        daysLeft: effectiveDays,
        urgency: "normal",
        badgeClass: "bg-slate-50 text-slate-700 border border-slate-200",
        pillClass: "bg-slate-100 text-slate-700 border border-slate-200/90",
      };
    }

    const purgeTime = deletedTime + effectiveDays * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const diffMs = purgeTime - now;

    if (diffMs <= 0) {
      return {
        label: "Purging soon",
        daysLeft: 0,
        urgency: "danger",
        badgeClass: "bg-rose-50 text-rose-700 border border-rose-200",
        pillClass: "bg-rose-50 text-rose-700 border border-rose-200 font-bold animate-pulse",
      };
    }

    const hoursLeft = Math.floor(diffMs / (1000 * 60 * 60));
    const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (daysLeft > 3) {
      return {
        label: `Auto-purges in ${daysLeft} days`,
        daysLeft,
        urgency: "normal",
        badgeClass: "bg-slate-50 text-slate-700 border border-slate-200",
        pillClass: "bg-blue-50/80 text-blue-700 border border-blue-200/70",
      };
    }

    if (daysLeft > 1) {
      return {
        label: `Auto-purges in ${daysLeft} days`,
        daysLeft,
        urgency: "warning",
        badgeClass: "bg-amber-50 text-amber-800 border border-amber-200",
        pillClass: "bg-amber-50 text-amber-800 border border-amber-200 font-semibold",
      };
    }

    if (hoursLeft >= 1) {
      return {
        label: `Auto-purges in ${hoursLeft}h`,
        daysLeft: 1,
        urgency: "danger",
        badgeClass: "bg-rose-50 text-rose-700 border border-rose-200",
        pillClass: "bg-rose-50 text-rose-700 border border-rose-200 font-bold animate-pulse",
      };
    }

    return {
      label: "Purging today",
      daysLeft: 0,
      urgency: "danger",
      badgeClass: "bg-rose-50 text-rose-700 border border-rose-200",
      pillClass: "bg-rose-50 text-rose-700 border border-rose-200 font-bold animate-pulse",
    };
  };

  const getFileExtension = (name = "") => {
    if (!name || !name.includes(".")) return "";
    return name.split(".").pop().toLowerCase();
  };

  const getFileIconProps = (doc) => {
    if (doc.type === "folder") {
      return {
        Icon: Folder,
        colorClass: "bg-[#fff7ed] text-[#ea580c] border border-[#ffedd5]",
      };
    }

    const mime = (doc.mimetype || "").toLowerCase();
    const ext = getFileExtension(doc.filename || "");

    if (mime.includes("csv") || ext === "csv") {
      return {
        Icon: (props) => <CsvSvgIcon size={18} {...props} />,
        colorClass: "bg-[#ecfdf5] border border-[#d1fae5]",
      };
    }
    if (mime.includes("json") || ext === "json") {
      return {
        Icon: (props) => <JsonSvgIcon size={18} {...props} />,
        colorClass: "bg-[#fefce8] border border-[#fef08a]",
      };
    }
    if (mime.includes("pdf") || ext === "pdf") {
      return {
        Icon: (props) => <img src={PdfIcon} alt="PDF" className="w-[18px] h-[18px] object-contain" {...props} />,
        colorClass: "bg-[#fef2f2] border border-[#fee2e2]",
      };
    }
    if (mime.includes("word") || ["doc", "docx"].includes(ext)) {
      return {
        Icon: (props) => <img src={WordIcon} alt="Word" className="w-[18px] h-[18px] object-contain" {...props} />,
        colorClass: "bg-[#eff6ff] border border-[#dbeafe]",
      };
    }
    if (mime.includes("image") || ["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) {
      return {
        Icon: (props) => <img src={ImgIcon} alt="Image" className="w-[18px] h-[18px] object-contain" {...props} />,
        colorClass: "bg-[#faf5ff] border border-[#f3e8ff]",
      };
    }
    if (
      mime.includes("excel") ||
      mime.includes("spreadsheet") ||
      ["xls", "xlsx"].includes(ext)
    ) {
      return {
        Icon: (props) => <img src={ExcelIcon} alt="Excel" className="w-[18px] h-[18px] object-contain" {...props} />,
        colorClass: "bg-[#f0fdf4] border border-[#dcfce7]",
      };
    }
    if (
      mime.includes("zip") ||
      mime.includes("compressed") ||
      ["zip", "rar", "7z"].includes(ext)
    ) {
      return {
        Icon: Folder,
        colorClass: "bg-[#fff7ed] text-[#ea580c] border border-[#ffedd5]",
      };
    }

    return {
      Icon: (props) => <img src={TxtIcon} alt="File" className="w-[18px] h-[18px] object-contain" {...props} />,
      colorClass: "bg-[#f8fafc] border border-[#f1f5f9]",
    };
  };

  const getRowMetaLabel = (doc, isChild, badgeLabel) => {
    if (doc.type === "folder") return "Workspace Directory";

    if (isChild && badgeLabel === "Original") return "Original Version";
    if (isChild) return "Document Version";

    const mime = (doc.mimetype || "").toLowerCase();
    const ext = getFileExtension(doc.filename || "");

    if (mime.includes("csv") || ext === "csv") return "CSV Document";
    if (mime.includes("json") || ext === "json") return "JSON Document";
    if (mime.includes("pdf") || ext === "pdf") return "PDF Document";
    if (mime.includes("word") || ["doc", "docx"].includes(ext)) return "Word Document";
    if (
      mime.includes("excel") ||
      mime.includes("spreadsheet") ||
      ["xls", "xlsx"].includes(ext)
    ) {
      return "Excel Sheet";
    }
    if (mime.includes("image") || ["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) {
      return "Image File";
    }
    if (
      mime.includes("zip") ||
      mime.includes("compressed") ||
      ["zip", "rar", "7z"].includes(ext)
    ) {
      return "Compressed Archive";
    }

    return "Document";
  };

  const getVersionBadgeLabel = (version) => {
    const rawLabel =
      version?.version_label ||
      version?.version_name ||
      version?.label ||
      version?.tag ||
      version?.status;

    if (rawLabel && String(rawLabel).trim()) {
      return String(rawLabel).trim();
    }

    if (version?.version_number !== undefined && version?.version_number !== null) {
      return `v${version.version_number}`;
    }

    return "Version";
  };

  const getBadgeTone = (badgeLabel) => {
    const label = (badgeLabel || "").toLowerCase();
    if (label.includes("original")) return "green";
    if (label.includes("edit")) return "orange";
    if (label.includes("share")) return "indigo";
    if (label.startsWith("v")) return "indigo";
    return "blue";
  };

  const getBadgeToneClass = (tone) => {
    if (tone === "green") return "bg-[#e9f7ef] text-[#23915d]";
    if (tone === "orange") return "bg-[#fff3e8] text-[#d97706]";
    if (tone === "indigo") return "bg-[#ede9fe] text-[#6d28d9]";
    return "bg-[#eaf1ff] text-[#2563eb]";
  };

  const isAllTopSelected =
    docs.length > 0 && docs.every((d) => selected.includes(`${d.type}-${d.id}`));

  const renderRow = (
    doc,
    { isChild = false, badgeLabel = null, parentDoc = null } = {}
  ) => {
    const rowKey = isChild
      ? badgeLabel === "Original"
        ? `original-${doc.id}`
        : `version-${doc.id}`
      : `${doc.type}-${doc.id}`;

    const selectedKey = `${parentDoc ? "file" : doc.type}-${
      parentDoc ? parentDoc.id : doc.id
    }`;
    const isSelected = selected.includes(selectedKey);
    const showExpandToggle = !isChild && doc._hasGroup;
    const isExpanded = expandedGroups[doc._groupId || doc.id];
    const { Icon, colorClass } = getFileIconProps(doc);
    const retention = getRetentionInfo(doc.deleted_at);

    return (
      <tr
        key={rowKey}
        className={`border-b border-gray-100/80 transition-colors ${
          isSelected
            ? "bg-[#eff6ff]/60"
            : isChild
            ? "bg-[#fbfcff] hover:bg-gray-50/30"
            : "bg-white hover:bg-gray-50/30"
        } cursor-pointer`}
        onClick={() => {
          if (doc.type === "folder" && !isChild) {
            handleFolderClick(doc);
          } else {
            handlePreviewDoc(doc, { isChild, parentDoc });
          }
        }}
      >
        <td className="w-[38px] sm:w-[56px] pl-3 sm:pl-6 pr-1 sm:pr-2 py-2.5 sm:py-3.5 shrink-0" onClick={(e) => e.stopPropagation()}>
          {!isChild ? (
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => toggleSelect(parentDoc || doc)}
              className="h-3.5 w-3.5 cursor-pointer rounded border-gray-300 text-blue-600 focus:ring-blue-500 shadow-sm"
            />
          ) : (
            <div className="h-3.5 w-3.5" />
          )}
        </td>

        <td className="pl-1 sm:pl-2 pr-2 sm:pr-4 py-2.5 sm:py-3.5 max-w-0 overflow-hidden">
          <div
            className={`flex min-w-0 items-center gap-2 sm:gap-3.5 ${
              isChild ? "pl-4 sm:pl-7" : "pl-0"
            }`}
          >
            {showExpandToggle && (
              <button
                type="button"
                className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-100 border-none bg-transparent cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(doc._groupId || doc.id);
                }}
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            {isChild && <div className="h-5 w-px flex-shrink-0 bg-gray-200" />}

            <div className={`flex h-7 w-7 sm:h-8 sm:w-8 flex-shrink-0 items-center justify-center rounded-[8px] sm:rounded-[10px] shadow-sm ${colorClass}`}>
              <Icon size={14} />
            </div>

            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="flex min-w-0 items-center gap-1.5 flex-wrap">
                <span
                  className="truncate text-[12px] sm:text-[13px] font-bold text-gray-900 leading-snug block"
                  title={doc.filename}
                >
                  {doc.filename}
                </span>
                {badgeLabel && (
                  <span
                    className={`flex-shrink-0 rounded px-1 sm:px-1.5 py-[0.5px] text-[8.5px] sm:text-[9px] font-semibold ${getBadgeToneClass(
                      getBadgeTone(badgeLabel)
                    )}`}
                  >
                    {badgeLabel}
                  </span>
                )}
              </div>

              <p className="mt-0.5 truncate text-[10px] sm:text-[11px] text-gray-400 font-medium leading-none block" title={getRowMetaLabel(doc, isChild, badgeLabel)}>
                {getRowMetaLabel(doc, isChild, badgeLabel)}
              </p>
            </div>
          </div>
        </td>

        <td className="hidden sm:table-cell w-[100px] sm:w-[120px] px-4 py-3.5 text-[12.5px] font-medium text-[#5f6368] shrink-0 truncate">
          {formatFileSize(doc.size)}
        </td>

        <td className="hidden sm:table-cell w-[170px] sm:w-[230px] pl-4 pr-6 py-3.5 text-[12px] font-medium text-[#5f6368] shrink-0 truncate">
          <div className="flex flex-col gap-0.5">
            <span className="truncate">{formatDeletedDate(doc.deleted_at)}</span>
            <span className={`inline-flex items-center gap-1 w-fit rounded px-1.5 py-[0.5px] text-[8.5px] sm:text-[9px] font-semibold ${retention.badgeClass}`}>
              <Clock className="h-2.5 w-2.5 shrink-0" />
              <span>{retention.label}</span>
            </span>
          </div>
        </td>

        {/* Actions column with Eye (Preview) icon */}
        <td className="w-[48px] sm:w-[80px] pr-3 sm:pr-6 py-2.5 sm:py-3.5 text-right shrink-0" onClick={(e) => e.stopPropagation()}>
          {doc.type !== "folder" && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                handlePreviewDoc(doc, { isChild, parentDoc });
              }}
              className="p-1 hover:bg-gray-100 active:bg-gray-200 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent inline-flex items-center justify-center"
              title="Preview Document"
            >
              <Eye size={15} />
            </button>
          )}
        </td>
      </tr>
    );
  };

  const selectedCount = getSelectableCount();

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-[#F8FAFC] p-3 sm:p-6 pt-3.5 sm:pt-6 overflow-hidden">
      {/* Header Area with overlay layout */}
      <div className="relative h-[56px] flex-shrink-0 mb-3 sm:mb-5">
        {/* Recycle Bin Title & Description (fade out when items are selected) */}
        <div
          className={`absolute inset-0 transition-all duration-200 flex flex-col justify-center ${
            selectedCount > 0 ? "opacity-0 pointer-events-none translate-y-[-10px]" : "opacity-100 pointer-events-auto translate-y-0"
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {(currentFolder || folderStack.length > 0) && (
                <button
                  onClick={handleBackClick}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-gray-200 text-[#4b5563] transition-colors hover:bg-gray-50 bg-white cursor-pointer mr-1"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}

              <h1 className="m-0 text-sm sm:text-lg font-bold tracking-tight text-gray-900 leading-tight">
                Recycle Bin
                {currentFolder && ` > ${currentFolder.name}`}
              </h1>
            </div>

            {/* Super Admin Auto-Purge Policy Control */}
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => {
                  setRetentionInput(String(retentionDays));
                  setShowRetentionModal(true);
                }}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border border-indigo-200 bg-white hover:bg-indigo-50/70 text-indigo-700 text-[11px] sm:text-xs font-semibold shadow-xs transition-all cursor-pointer hover:border-indigo-300"
                title="Configure Auto-Purge Retention Policy (Super Admin Only)"
              >
                <Settings className="w-3.5 h-3.5 text-indigo-600" />
                <span>Auto-Purge: <span className="font-bold underline decoration-indigo-300">{retentionDays} Days</span></span>
                <span className="text-[9.5px] bg-indigo-100 text-indigo-800 px-1.5 py-0.2 rounded font-bold uppercase tracking-wider">
                  Admin
                </span>
              </button>
            )}
          </div>

          <p className="mt-0.5 text-[10.5px] sm:text-[11.5px] font-medium text-gray-500">
            Two-Tier Soft Delete: Deleted items are held for {retentionDays} days before automated purge.
          </p>
        </div>

        {/* Selected Items Actions Bar (overlayed in the exact same spot) */}
        <div
          className={`absolute inset-0 flex items-center justify-between rounded-xl border border-[#d9e4ff] bg-[#f7f9ff] px-2.5 sm:px-4 py-2 transition-all duration-200 shadow-sm ${
            selectedCount > 0 ? "opacity-100 pointer-events-auto translate-y-0" : "opacity-0 pointer-events-none translate-y-[10px]"
          }`}
        >
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <span className="flex h-4 w-4 sm:h-4.5 sm:w-4.5 items-center justify-center rounded-full bg-[#2563eb] text-white">
                <Check className="h-2.5 w-2.5 sm:h-3 sm:w-3 text-white" />
              </span>
              <span className="text-[11px] sm:text-[12.5px] font-bold text-gray-900 truncate">
                {selectedCount} <span className="hidden xs:inline">selected</span>
              </span>
            </div>

            <button
              onClick={selectAll}
              className="text-[10.5px] sm:text-[11.5px] font-bold text-[#2563eb] hover:text-blue-700 bg-transparent border-none cursor-pointer truncate"
            >
              {isAllTopSelected ? "All" : `All (${docs.length})`}
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              onClick={handleRestore}
              className="flex items-center justify-center gap-1 sm:gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 sm:px-4 py-1.5 text-[11px] sm:text-[11.5px] font-semibold text-gray-700 hover:bg-gray-50 shadow-sm transition cursor-pointer"
            >
              <RefreshCw className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              <span>Restore</span>
            </button>

            <button
              onClick={handleOpenPermanentDeleteModal}
              className="flex items-center justify-center gap-1 sm:gap-1.5 rounded-lg border border-[#fecaca] bg-white px-2.5 sm:px-4 py-1.5 text-[11px] sm:text-[11.5px] font-semibold text-[#d93025] hover:bg-red-50 shadow-sm transition cursor-pointer"
            >
              <Trash2 className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              <span>Delete</span>
            </button>

            <button
              onClick={handleClickSelected}
              className="rounded-lg p-1 sm:p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 bg-transparent border-none cursor-pointer flex items-center justify-center"
            >
              <X className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-2xl sm:rounded-[24px] border border-gray-200 bg-white shadow-[0_4px_16px_rgba(0,0,0,0.02)]">
        <div className="h-full overflow-y-auto overflow-x-hidden">
          {loading ? (
            <div className="flex h-[220px] items-center justify-center text-sm text-gray-400 font-medium">
              Loading...
            </div>
          ) : (
            <table className="w-full border-collapse table-fixed">
              <thead className="sticky top-0 z-10 bg-white">
                <tr className="text-left border-b border-gray-100">
                  <th className="w-[38px] sm:w-[56px] pl-3 sm:pl-6 pr-1 sm:pr-2 py-3 sm:py-4 shrink-0">
                    <input
                      type="checkbox"
                      checked={isAllTopSelected}
                      onChange={selectAll}
                      className="h-3.5 w-3.5 cursor-pointer rounded border-gray-300 text-blue-600 focus:ring-blue-500 shadow-sm"
                    />
                  </th>
                  <th 
                    className="pl-1 sm:pl-2 pr-2 sm:pr-4 py-3 sm:py-4 text-[10px] font-bold uppercase tracking-wider text-gray-400 cursor-pointer hover:bg-slate-50/60 transition-colors select-none"
                    onClick={() => handleHeaderSort("name")}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Name</span>
                      {renderSortIcon("name")}
                    </div>
                  </th>
                  <th 
                    className="hidden sm:table-cell w-[100px] sm:w-[120px] px-4 py-4 text-[10px] font-bold uppercase tracking-wider text-gray-400 cursor-pointer hover:bg-slate-50/60 transition-colors select-none shrink-0"
                    onClick={() => handleHeaderSort("size")}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Size</span>
                      {renderSortIcon("size")}
                    </div>
                  </th>
                  <th 
                    className="hidden sm:table-cell w-[160px] sm:w-[220px] pl-4 pr-6 py-4 text-[10px] font-bold uppercase tracking-wider text-gray-400 cursor-pointer hover:bg-slate-50/60 transition-colors select-none shrink-0"
                    onClick={() => handleHeaderSort("date")}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Date Deleted</span>
                      {renderSortIcon("date")}
                    </div>
                  </th>
                  <th className="w-[48px] sm:w-[80px] pr-3 sm:pr-6 py-3 sm:py-4 text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wider text-gray-400 text-right shrink-0">
                    ACTIONS
                  </th>
                </tr>
              </thead>

              <tbody>
                {sortedDocs.map((doc) => {
                  const hasVersions = doc.versions && doc.versions.length > 0;
                  const rows = [];

                  if (hasVersions) {
                    const latestVersion = doc.versions[0];
                    const remainingVersions = doc.versions.slice(1);

                    const leadRow = {
                      ...latestVersion,
                      type: "file",
                      _hasGroup: true,
                      _groupId: doc.id,
                    };  

                    rows.push(renderRow(leadRow, { parentDoc: doc }));

                    if (expandedGroups[doc.id]) {
                      remainingVersions.forEach((ver) => {
                        rows.push(
                          renderRow(ver, {
                            isChild: true,
                            badgeLabel: getVersionBadgeLabel(ver),
                            parentDoc: doc,
                          })
                        );
                      });

                      rows.push(
                        renderRow(doc, {
                          isChild: true,
                          badgeLabel: "Original",
                          parentDoc: doc,
                        })
                      );
                    }
                  } else {
                    rows.push(renderRow(doc));
                  }

                  return rows;
                })}

                {docs.length === 0 && (
                  <tr>
                    <td colSpan="5" className="px-6 py-16 text-center">
                      <p className="text-[14px] font-bold text-gray-800">
                        {currentFolder ? "Folder is Empty" : "Recycle Bin is Empty"}
                      </p>
                      <p className="mt-1 text-[12px] text-gray-400 font-medium">
                        {currentFolder
                          ? "No items in this folder"
                          : "Deleted items will appear here"}
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* 🔹 Details Modal for Recycle Bin */}
      {detailsModalDoc && (
        <div
          className="fixed inset-0 z-[100000] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailsModalDoc(null)}
        >
          <div
            className="bg-white rounded-2xl p-5 shadow-2xl max-w-xs sm:max-w-sm w-full border border-gray-100 animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-sm shrink-0">
                  {detailsModalDoc.type === "folder" ? "📁" : "📄"}
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-gray-800 truncate" title={detailsModalDoc.filename || detailsModalDoc.name}>
                  {detailsModalDoc.filename || detailsModalDoc.name}
                </h3>
              </div>
              <button
                onClick={() => setDetailsModalDoc(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors border-none bg-transparent cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="py-3.5 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Type</span>
                <span className="text-gray-800 font-semibold uppercase">
                  {detailsModalDoc.type === "folder"
                    ? "Folder"
                    : getRowMetaLabel(detailsModalDoc, detailsModalDoc._isChild, detailsModalDoc._badgeLabel)}
                </span>
              </div>
              {detailsModalDoc._badgeLabel && (
                <div className="flex justify-between items-center py-1 border-b border-gray-50">
                  <span className="text-gray-500 font-medium">Version Tag</span>
                  <span className={`rounded px-1.5 py-[1px] text-[10px] font-semibold ${getBadgeToneClass(getBadgeTone(detailsModalDoc._badgeLabel))}`}>
                    {detailsModalDoc._badgeLabel}
                  </span>
                </div>
              )}
              {detailsModalDoc.type !== "folder" && (
                <div className="flex justify-between items-center py-1 border-b border-gray-50">
                  <span className="text-gray-500 font-medium">Size</span>
                  <span className="text-gray-800 font-semibold">
                    {formatFileSize(detailsModalDoc.size)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Date Deleted</span>
                <span className="text-gray-800 font-semibold text-right">
                  {formatDeletedDate(detailsModalDoc.deleted_at)}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Retention Status</span>
                <span className={`rounded px-1.5 py-[2px] text-[10px] font-semibold inline-flex items-center gap-1 ${getRetentionInfo(detailsModalDoc.deleted_at).pillClass}`}>
                  <Clock size={10} />
                  {getRetentionInfo(detailsModalDoc.deleted_at).label}
                </span>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setDetailsModalDoc(null)}
                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-sm transition cursor-pointer border-none"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🔐 Permanent Delete Confirmation & Mandatory Password Check Modal */}
      {showPermanentDeleteModal && (
        <div
          className="fixed inset-0 z-[100000] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => {
            if (!isDeletingPermanent) {
              setShowPermanentDeleteModal(false);
              setPermanentDeletePassword("");
              setPermanentDeleteError("");
            }
          }}
        >
          <div
            className="bg-white rounded-2xl p-5 sm:p-6 shadow-2xl max-w-sm sm:max-w-md w-full border border-gray-100 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5 pb-4 border-b border-gray-100">
              <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-xl bg-red-50 border border-red-100 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="h-5 w-5 sm:h-5.5 sm:w-5.5 text-red-600" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm sm:text-base font-bold text-gray-900 leading-snug">
                  Confirm Permanent Delete
                </h3>
                <p className="mt-1 text-[11.5px] sm:text-xs text-gray-500 leading-normal">
                  You are about to permanently delete <strong className="text-gray-800 font-bold">{selectedCount} item(s)</strong>. This action is irreversible and files will be erased forever.
                </p>
              </div>
              <button
                disabled={isDeletingPermanent}
                onClick={() => {
                  setShowPermanentDeleteModal(false);
                  setPermanentDeletePassword("");
                  setPermanentDeleteError("");
                }}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors border-none bg-transparent cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmPermanentDelete} className="pt-4 space-y-4">
              {permanentDeleteError && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-red-50/90 border border-red-200 text-red-700 text-xs">
                  <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <span className="leading-snug font-medium">{permanentDeleteError}</span>
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-gray-500" />
                  <span>Enter Account Password to Authorize</span>
                </label>
                <p className="text-[11px] text-gray-400 mb-2">
                  For your security, enter your account password to confirm permanent file destruction.
                </p>
                <div className="relative">
                  <input
                    type={showDeletePassword ? "text" : "password"}
                    autoFocus
                    disabled={isDeletingPermanent}
                    value={permanentDeletePassword}
                    onChange={(e) => {
                      setPermanentDeletePassword(e.target.value);
                      if (permanentDeleteError) setPermanentDeleteError("");
                    }}
                    placeholder="Your account password"
                    className="w-full pl-3.5 pr-10 py-2 sm:py-2.5 text-xs sm:text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowDeletePassword(!showDeletePassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 border-none bg-transparent cursor-pointer"
                  >
                    {showDeletePassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  disabled={isDeletingPermanent}
                  onClick={() => {
                    setShowPermanentDeleteModal(false);
                    setPermanentDeletePassword("");
                    setPermanentDeleteError("");
                  }}
                  className="px-3.5 sm:px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-xs rounded-xl transition cursor-pointer border-none disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDeletingPermanent || !permanentDeletePassword.trim()}
                  className="flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2 bg-red-600 hover:bg-red-700 active:bg-red-800 text-white font-semibold text-xs rounded-xl shadow-sm hover:shadow transition cursor-pointer border-none disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isDeletingPermanent ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Deleting...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Permanently Delete</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ⚙️ Super Admin Auto-Purge Retention Policy Modal */}
      {showRetentionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-gray-100 overflow-hidden transform transition-all">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-gradient-to-r from-indigo-50/50 via-white to-white">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100/70 text-indigo-600">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-gray-900 leading-tight">
                    Recycle Bin Auto-Purge Policy
                  </h3>
                  <p className="text-[11px] text-indigo-600 font-semibold tracking-wide">
                    Super Admin Configuration
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRetentionModal(false)}
                className="text-gray-400 hover:text-gray-600 hover:bg-gray-100/80 p-1.5 rounded-lg transition border-none bg-transparent cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4">
              <p className="text-xs text-gray-500 leading-relaxed">
                Choose how many days deleted items (files, versions, and folders) stay in the Recycle Bin before they are permanently purged from the server and storage.
              </p>

              {/* Preset buttons */}
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block mb-2">
                  Quick Presets
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[7, 15, 30, 60].map((days) => {
                    const isSelected = String(retentionInput) === String(days);
                    return (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setRetentionInput(String(days))}
                        className={`py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                          isSelected
                            ? "bg-indigo-600 text-white border-indigo-600 shadow-sm shadow-indigo-200"
                            : "bg-gray-50 hover:bg-gray-100 text-gray-700 border-gray-200"
                        }`}
                      >
                        {days} Days
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom input */}
              <div>
                <label className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block mb-1.5">
                  Custom Retention Period (Days)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={retentionInput}
                    onChange={(e) => setRetentionInput(e.target.value)}
                    placeholder="e.g. 15"
                    className="w-full px-3.5 py-2.5 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition font-semibold text-gray-900"
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">
                    Days
                  </span>
                </div>
                <p className="text-[10.5px] text-gray-400 mt-1">
                  Supported range: 1 to 365 days.
                </p>
              </div>

              {/* Informational Callout */}
              <div className="rounded-xl bg-indigo-50/70 border border-indigo-100 p-3 flex items-start gap-2.5">
                <ShieldAlert className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                <div className="text-[11px] text-indigo-900 leading-snug">
                  <span className="font-bold">Automated Lifecycle: </span>
                  Items older than <span className="font-extrabold underline">{retentionInput || 15} days</span> in the Recycle Bin will be automatically purged upon access. All countdown badges in the Recycle Bin will instantly recalculate.
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-gray-50/80 border-t border-gray-100">
              <button
                type="button"
                disabled={savingRetention}
                onClick={() => setShowRetentionModal(false)}
                className="px-4 py-2 bg-white hover:bg-gray-100 text-gray-700 font-semibold text-xs rounded-xl border border-gray-200 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingRetention || !retentionInput || parseInt(retentionInput, 10) < 1}
                onClick={handleSaveRetention}
                className="flex items-center justify-center gap-1.5 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-semibold text-xs rounded-xl shadow-sm transition cursor-pointer border-none disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {savingRetention ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Save Retention Policy</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {previewingFile && (
        <div className="fixed inset-0 lg:absolute lg:inset-0 z-[100] flex bg-[#f5f6f7]">
          <DocumentViewer
            documentId={previewingFile.documentId}
            parentDocId={previewingFile.parentDocId}
            fileName={previewingFile.fileName}
            versionNum={previewingFile.versionNum}
            isVersion={previewingFile.isVersion}
            source="recyclebin"
            onClose={() => setPreviewingFile(null)}
            axiosInstance={axiosInstance}
            setAccessToken={setAccessToken}
            API_URL={API_URL}
            RAG_URL={RAG_URL}
            useUpload={useUpload}
            toast={toast}
          />
        </div>
      )}
    </div>
  );
};

export default RecycleBin;

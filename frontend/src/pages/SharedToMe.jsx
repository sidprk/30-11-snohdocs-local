import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import ReactDOM from "react-dom";
import { useOutletContext } from "react-router-dom";
import File from "../components/file/File";
import Folder from "../components/folder/Folder";
import ShareModal from "../components/modals/ShareModal";
import UploadConfirmModal from "../components/modals/UploadConfirmModal";
import FolderUploadConfirmModal from "../components/modals/FolderUploadConfirmModal";
import uploadFiles from "../utils/uploadService";
import { useUpload } from "../context/UploadContext";
import {
  X,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileText,
  FileSpreadsheet,
  Presentation,
  Image as ImageIcon,
  MoreHorizontal,
  Users,
  User,
  Upload,
  FolderPlus,
  Plus,
  Check,
  Folder as LucideFolder,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";
import DocumentViewer from "../components/viewer/DocumentViewer";
import { FiArrowLeft, FiX, FiFolderPlus, FiUpload } from "react-icons/fi";
import { CsvSvgIcon, JsonSvgIcon } from "../components/file/fileIconHelper";
import { showApprovalToast } from "../utils/approvalToast";
import { computeFolderSizes } from "../utils/folderSizeHelper";
import { subscribeDocumentUpdates } from "../utils/documentSync";

const ALLOWED_EXTENSIONS = [
  "docx", "doc", "pdf",
  "xls", "xlsx", "csv",
  "ppt", "pptx",
  "jpg", "jpeg", "png",
  "json", "txt"
];

const isFileAllowed = (filename) => {
  if (!filename) return false;
  const ext = filename.split(".").pop().toLowerCase();
  return ALLOWED_EXTENSIONS.includes(ext);
};

const SharedToMe = ({ axiosInstance, RAG_URL, API_URL, useUpload: legacyUseUpload, toast, onPreviewChange }) => {
  const {
    setPreviewFilesInfo,
    setIsMobileSidebarOpen,
    setCurrentFolderId: setGlobalFolderId,
    showCreateFolder,
    setShowCreateFolder,
    setCanUploadSharedFolder,
    setSharedFolderRole,
  } = useOutletContext() || {};

  const [files, setFiles] = useState([]);
  const [folders, setFolders] = useState([]);
  const [previewingFile, setPreviewingFile] = useState(null);

  useEffect(() => {
    onPreviewChange?.(Boolean(previewingFile));
    return () => {
      onPreviewChange?.(false);
    };
  }, [previewingFile, onPreviewChange]);
  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [currentFolderRole, setCurrentFolderRole] = useState(null);
  const [canUpload, setCanUpload] = useState(false);
  const [folderPath, setFolderPath] = useState([]);
  const [selectedItems, setSelectedItems] = useState([]);

  const handleCheckboxChange = useCallback((id, type) => {
    setSelectedItems((prev) => {
      const exists = prev.some((item) => item.id === id && item.type === type);
      if (exists) {
        return prev.filter((item) => !(item.id === id && item.type === type));
      } else {
        return [...prev, { id, type }];
      }
    });
  }, []);
  const [shareItem, setShareItem] = useState({ id: null, type: null });
  const [selectedFileForVersion, setSelectedFileForVersion] = useState(null);
  const [showVersionsModal, setShowVersionsModal] = useState(false);
  const [versionsList, setVersionsList] = useState([]);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [, setSidebarExplorerMode] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 });
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState("ascending");
  const [sortField, setSortField] = useState("name");
  const [shareFilter, setShareFilter] = useState("all"); // 'all' | 'direct' | 'team'
  const [selectedDocType, setSelectedDocType] = useState("All");
  const [showMoreDocTypes, setShowMoreDocTypes] = useState(false);
  const [tempSelectedTypes, setTempSelectedTypes] = useState(["All"]);
  const [detailsModalItem, setDetailsModalItem] = useState(null);
  const moreTypesDropdownRef = useRef(null);
  const moreButtonRef = useRef(null);
  const portalRef = useRef(null);
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0, placeAbove: false });

  const updatePopoverPosition = useCallback(() => {
    const rect = moreButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const popoverWidth = 230;
    const estimatedHeight = 310;
    const viewportHeight = window.innerHeight;
    const spaceBelow = viewportHeight - rect.bottom;
    const spaceAbove = rect.top;

    let top;
    let placeAbove = false;
    if (spaceBelow < estimatedHeight && spaceAbove > spaceBelow) {
      top = Math.max(10, rect.top + window.scrollY - estimatedHeight - 6);
      placeAbove = true;
    } else {
      top = rect.bottom + window.scrollY + 6;
      if (top + estimatedHeight > window.scrollY + viewportHeight) {
        top = Math.max(10, window.scrollY + viewportHeight - estimatedHeight - 16);
      }
    }

    const left = Math.max(10, Math.min(rect.left + window.scrollX, window.innerWidth - popoverWidth - 16));
    setPopoverPos({ top, left, placeAbove });
  }, []);

  // File Upload State
  const fileInputRef = useRef(null);
  const [pendingFilesEvent, setPendingFilesEvent] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);

  // Folder Upload State
  const folderInputRef = useRef(null);
  const [pendingFolderData, setPendingFolderData] = useState(null);
  const [showFolderConfirmModal, setShowFolderConfirmModal] = useState(false);

  // Create Folder State
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderColor, setFolderColor] = useState("#FFD700");

  const uploadContext = useUpload() || {};
  const {
    setUploadProgress,
    setUploadStatus,
    startUploadBatch,
    updateUploadItem,
    completeUploadItem,
    failUploadItem,
  } = uploadContext;

  const currentFolderName = folderPath.length > 0 ? folderPath[folderPath.length - 1]?.name : "Shared Folder";

  // Sync currentFolderId and permissions with MainLayout context so Sidebar knows active folder & permission
  useEffect(() => {
    if (setGlobalFolderId) {
      setGlobalFolderId(currentFolderId);
    }
    if (setCanUploadSharedFolder) {
      setCanUploadSharedFolder(Boolean(currentFolderId && canUpload));
    }
    if (setSharedFolderRole) {
      setSharedFolderRole(currentFolderRole);
    }
    return () => {
      if (setGlobalFolderId) {
        setGlobalFolderId(null);
      }
      if (setCanUploadSharedFolder) {
        setCanUploadSharedFolder(false);
      }
      if (setSharedFolderRole) {
        setSharedFolderRole(null);
      }
    };
  }, [currentFolderId, canUpload, currentFolderRole, setGlobalFolderId, setCanUploadSharedFolder, setSharedFolderRole]);

  // Handle Create Folder modal triggered from Sidebar
  useEffect(() => {
    if (showCreateFolder) {
      if (canUpload) {
        setShowCreateFolderModal(true);
      } else {
        toast.error("You need Owner access on this shared folder to create a folder into it!");
      }
      if (setShowCreateFolder) {
        setShowCreateFolder(false);
      }
    }
  }, [showCreateFolder, canUpload, setShowCreateFolder, toast]);

  const formatFileSize = (bytes) => {
    if (!bytes || bytes === 0) return "--";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  };

  const fetchShared = useCallback(async () => {
    try {
      const token = localStorage.getItem("token");
      const folderId = currentFolderId || null;

      const urlFiles = folderId
        ? `/api/documents/shared-to-me/${folderId}`
        : `/api/documents/shared-to-me`;

      const urlFolders = folderId
        ? `/api/documents/shared-folders-to-me/${folderId}`
        : `/api/documents/shared-folders-to-me`;

      const [resFiles, resFolders] = await Promise.all([
        axiosInstance.get(urlFiles, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        axiosInstance.get(urlFolders, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const filesData =
        Array.isArray(resFiles.data)
          ? resFiles.data
          : resFiles.data?.files || resFiles.data?.items || [];

      const foldersData =
        Array.isArray(resFolders.data)
          ? resFolders.data
          : resFolders.data?.folders || resFolders.data?.items || [];

      setFiles(filesData || []);
      setFolders(foldersData || []);

      if (folderId) {
        const role = resFiles.data?.currentFolderRole || resFolders.data?.currentFolderRole || "Viewer";
        const isOwnerRole = String(role).trim().toLowerCase() === "owner";
        const uploadPermitted = Boolean(
          (resFiles.data?.canUpload !== undefined ? resFiles.data.canUpload : isOwnerRole) && isOwnerRole
        );
        setCurrentFolderRole(role);
        setCanUpload(uploadPermitted);
      } else {
        setCurrentFolderRole(null);
        setCanUpload(false);
      }
    } catch (err) {
      console.error("Error fetching shared items:", err);
    }
  }, [axiosInstance, currentFolderId]);

  useEffect(() => {
    fetchShared();
  }, [fetchShared]);

  useEffect(() => {
    const handleUpdate = () => {
      fetchShared();
    };

    const unsubscribe = subscribeDocumentUpdates(handleUpdate);
    return () => unsubscribe();
  }, [fetchShared]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      const clickedInsideButton = moreButtonRef.current?.contains(event.target);
      const clickedInsidePortal = portalRef.current?.contains(event.target);
      const clickedInsideDropdown = moreTypesDropdownRef.current?.contains(event.target);
      if (!clickedInsideButton && !clickedInsidePortal && !clickedInsideDropdown) {
        setShowMoreDocTypes(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (!showMoreDocTypes) return;
    const handleScrollOrResize = () => {
      updatePopoverPosition();
    };
    window.addEventListener("resize", handleScrollOrResize);
    window.addEventListener("scroll", handleScrollOrResize, true);
    return () => {
      window.removeEventListener("resize", handleScrollOrResize);
      window.removeEventListener("scroll", handleScrollOrResize, true);
    };
  }, [showMoreDocTypes, updatePopoverPosition]);

  useEffect(() => {
    const handleTriggerPreview = (e) => {
      console.log("🔥 Triggering preview from search (SharedToMe):", e.detail);
      setPreviewingFile(e.detail);
    };
    window.addEventListener("trigger-file-preview", handleTriggerPreview);
    return () => {
      window.removeEventListener("trigger-file-preview", handleTriggerPreview);
    };
  }, []);

  const getFileExtension = useCallback((filename = "") => {
    if (!filename || !filename.includes(".")) return "";
    return filename.split(".").pop().toLowerCase();
  }, []);

  const normalizeType = useCallback((ext = "", mt = "") => {
    const mime = (mt || "").toLowerCase();
    if (mime.includes("csv") || ["csv"].includes(ext)) return "csv";
    if (mime.includes("json") || ["json"].includes(ext)) return "json";
    if (mime.includes("pdf") || ["pdf"].includes(ext)) return "pdf";
    if (mime.includes("word") || ["doc", "docx"].includes(ext)) return "word";
    if (
      mime.includes("excel") ||
      mime.includes("spreadsheet") ||
      ["xls", "xlsx"].includes(ext)
    ) {
      return "excel";
    }
    if (mime.includes("powerpoint") || ["ppt", "pptx"].includes(ext)) return "ppt";
    if (
      mime.includes("image") ||
      ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "tiff"].includes(ext)
    ) {
      return "image";
    }
    if (mime.includes("text") || ["txt", "log", "md"].includes(ext)) return "text";
    return "other";
  }, []);

  const getTypeFromFile = useCallback(
    (file = {}) => {
      const fileName = file.filename || file.name || "";
      const ext = getFileExtension(fileName);
      return normalizeType(ext, file.mimetype || "");
    },
    [getFileExtension, normalizeType]
  );

  const derivedCurrentFileTypes = useMemo(() => {
    return Array.from(new Set(files.map((f) => getTypeFromFile(f)))).filter(
      (t) => t !== "other"
    );
  }, [files, getTypeFromFile]);

  const isAllTypeActive = useMemo(() => {
    return Array.isArray(selectedDocType)
      ? selectedDocType.map((t) => t.toLowerCase()).includes("all")
      : (selectedDocType || "All").toLowerCase() === "all";
  }, [selectedDocType]);

  useEffect(() => {
    setSelectedDocType((prev) => {
      const currentSelection = Array.isArray(prev) ? prev : [prev];
      const cleaned = currentSelection
        .map((t) => (t || "").toLowerCase())
        .filter(
          (t) =>
            t === "all" || t === "all types" || derivedCurrentFileTypes.includes(t)
        );

      if (
        cleaned.length === 0 ||
        cleaned.includes("all") ||
        cleaned.includes("all types")
      ) {
        return "All";
      }
      return Array.from(new Set(cleaned));
    });
  }, [derivedCurrentFileTypes]);

  const handleFolderClick = (folderOrId) => {
    let folderId = null;
    let folderName = "Folder";

    if (typeof folderOrId === "object" && folderOrId !== null) {
      folderId = folderOrId.id || folderOrId._id || folderOrId.folderId || null;
      folderName = folderOrId.name || folderOrId.folderName || "Folder";
    } else if (folderOrId) {
      folderId = folderOrId;
      const found = folders.find((f) => Number(f.id) === Number(folderId));
      folderName = found ? (found.name || "Folder") : "Folder";
    }

    if (folderId) {
      setFolderPath((prev) => {
        if (prev.length > 0 && String(prev[prev.length - 1].id) === String(folderId)) {
          return prev;
        }
        return [...prev, { id: folderId, name: folderName }];
      });
      setCurrentFolderId(folderId);
    }
  };

  const handleGoBack = () => {
    const newPath = [...folderPath];
    newPath.pop();
    setFolderPath(newPath);
    const last = newPath[newPath.length - 1];
    setCurrentFolderId(last ? last.id : null);
  };

  const handleBreadcrumbClick = (index) => {
    if (index === -1) {
      setFolderPath([]);
      setCurrentFolderId(null);
      return;
    }
    const newPath = folderPath.slice(0, index + 1);
    setFolderPath(newPath);
    const item = newPath[newPath.length - 1];
    setCurrentFolderId(item ? item.id : null);
  };

  const normalizeFile = (file) => {
    if (!file) return null;

    return {
      id: file.id ?? file.document_id ?? null,
      document_id: file.document_id ?? file.parent_id ?? null,
      version_number: file.version_number ?? file.versionNum ?? 0,
      file_type:
        file.file_type ??
        (file.version_number && file.version_number !== 0 ? "version" : "original"),
      filename: file.filename ?? file.name,
      raw: file,
    };
  };

  const resolveSharedBy = (item) => {
    return (
      item.shared_by ||
      item.sharedBy ||
      item.owner_name ||
      item.ownerName ||
      item.shared_by_name ||
      item.sharedByName ||
      item?.shared_by_user?.name ||
      item?.owner?.name ||
      "-"
    );
  };

  const formatSharedDate = useCallback((item = {}) => {
    const rawDate =
      item.shared_date ||
      item.shared_at ||
      item.sharedAt ||
      item.upload_date ||
      item.created_at ||
      item.updated_at;

    if (!rawDate) return "-";
    const d = new Date(rawDate);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric",
    });
  }, []);

  const resolvePermission = useCallback((item = {}) => {
    return item.role || item.permission || "Viewer";
  }, []);

  const handlePreview = async (file) => {
    const normalized = normalizeFile(file);

    if (!normalized?.id) {
      toast.error("Invalid file for preview");
      return;
    }

    const sharedId = file.shared_id || file.sharedId || null;
    const resolvedDocId = normalized.document_id || normalized.id;

    try {
      await axiosInstance.post("/api/documents/mark-open", {
        documentId: resolvedDocId,
        sharedId,
      });
    } catch (err) {
      console.warn("mark-open failed:", err.message);
    }

    setPreviewingFile({
      documentId: resolvedDocId,
      parentDocId: resolvedDocId,
      fileName: normalized.filename,
      versionNum: null,
      isVersion: false,
      isShared: true,
      sharedId,
      source: "shared",
      role: file.role || resolvePermission(file),
    });
  };

  useEffect(() => {
    if (previewingFile && setPreviewFilesInfo) {
      setPreviewFilesInfo({
        previewMode: true,
        files: files,
        folders: folders,
        activeFileId: previewingFile.documentId,
        onFileClick: handlePreview,
        onRefresh: fetchShared
      });
    } else if (setPreviewFilesInfo) {
      setPreviewFilesInfo(null);
    }
    return () => {
      if (setPreviewFilesInfo) {
        setPreviewFilesInfo(null);
      }
    };
  }, [previewingFile, files, folders, setPreviewFilesInfo]);

  const handleDownload = (fileId, filename, isVersion = false) => {
    const url = isVersion
      ? `/api/documents/download-version/${fileId}`
      : `/api/documents/download/${fileId}`;
    axiosInstance
      .get(url, { responseType: "blob" })
      .then(async (response) => {
        if (response.status === 202) {
          const text = await response.data.text();
          const obj = JSON.parse(text);
          showApprovalToast(obj.message || "This action requires approval.");
          return;
        }
        const fileUrl = window.URL.createObjectURL(new Blob([response.data]));
        const link = document.createElement("a");
        link.href = fileUrl;
        link.setAttribute("download", filename || "download");
        document.body.appendChild(link);
        link.click();
        link.parentNode.removeChild(link);
      })
      .catch((err) => {
        console.error("Download error:", err);
        toast.error("Failed to download file.");
      });
  };

  const handleFolderDownload = (folderId, folderName) => {
    const url = `/api/documents/download-folder/${folderId}`;
    axiosInstance
      .get(url, { responseType: "blob" })
      .then(async (response) => {
        if (response.status === 202) {
          const text = await response.data.text();
          const obj = JSON.parse(text);
          showApprovalToast(obj.message || "This action requires approval.");
          return;
        }
        const fileUrl = window.URL.createObjectURL(new Blob([response.data]));
        const link = document.createElement("a");
        link.href = fileUrl;
        link.setAttribute("download", `${folderName || "Folder"}.zip`);
        document.body.appendChild(link);
        link.click();
        link.parentNode.removeChild(link);
      })
      .catch((err) => {
        console.error("Folder download error:", err);
        toast.error("Failed to download folder.");
      });
  };

  const handleDelete = async (fileId) => {
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.delete(`/api/documents/${fileId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      setFiles((prevFiles) => prevFiles.filter((doc) => doc.id !== fileId));
    } catch (error) {
      console.error("Delete error:", error);
      toast.error("Failed to delete file.");
    }
  };

  // ===============================
  // 📂 CREATE SUBFOLDER IN SHARED FOLDER
  // ===============================
  const isCreateFolderOpen = Boolean(showCreateFolderModal || showCreateFolder);

  const handleCloseCreateFolder = () => {
    setShowCreateFolderModal(false);
    if (setShowCreateFolder) setShowCreateFolder(false);
    setNewFolderName("");
    setFolderColor("#FFD700");
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) {
      toast.error("Folder name cannot be empty");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        `/api/documents/folders/create`,
        {
          name: newFolderName.trim(),
          parentId: currentFolderId || null,
          color: folderColor,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      toast.success("Folder created successfully");
      handleCloseCreateFolder();
      fetchShared();
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Create folder error:", err);
      toast.error(err.response?.data?.message || "Failed to create folder");
    }
  };

  // ===============================
  // 📄 FILE UPLOAD IN SHARED FOLDER
  // ===============================
  const handleUploadFilesClick = () => {
    if (!canUpload) {
      toast.error("You do not have permission to upload files to this folder.");
      return;
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = null;
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e) => {
    const selected = e.target.files;
    if (!selected || selected.length === 0) return;

    const allSelected = Array.from(selected);
    const allowed = allSelected.filter((f) => isFileAllowed(f.name));
    const unallowed = allSelected.filter((f) => !isFileAllowed(f.name));

    if (allowed.length === 0) {
      toast.error("None of the selected files are supported!");
      if (fileInputRef.current) fileInputRef.current.value = null;
      return;
    }

    if (unallowed.length > 0) {
      const names = unallowed.map((f) => f.name).join(", ");
      const msg = unallowed.length <= 2
        ? `Skipped unsupported files: ${names}. Proceeding with ${allowed.length} supported file(s).`
        : `Skipped ${unallowed.length} unsupported files. Proceeding with ${allowed.length} supported file(s).`;
      toast.warn(msg);
    }

    setPendingFilesEvent({ target: { files: allowed, unallowedFiles: unallowed } });
    setShowConfirmModal(true);
  };

  const executeFileUpload = async (organizeByMetadata, alertSettings) => {
    if (!pendingFilesEvent) return;
    const allowedFiles = pendingFilesEvent.target?.files || [];
    const unallowedFiles = pendingFilesEvent.target?.unallowedFiles || [];

    try {
      setShowConfirmModal(false);
      setIsUploading(true);

      await uploadFiles(allowedFiles, currentFolderId, {
        setUploadProgress,
        setUploadStatus,
        startUploadBatch: (fls) => startUploadBatch && startUploadBatch(fls, unallowedFiles),
        updateUploadItem,
        completeUploadItem,
        failUploadItem,
        onUploadSuccess: fetchShared,
        axiosInstance,
        organizeByMetadata,
        alertSettings,
      });

      toast.success("Files uploaded successfully");
      fetchShared();
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Upload error in SharedToMe:", err);
      toast.error(err.response?.data?.message || "Upload failed");
    } finally {
      setIsUploading(false);
      setPendingFilesEvent(null);
      setShowConfirmModal(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = null;
      }
    }
  };

  // ===============================
  // 📁 FOLDER UPLOAD IN SHARED FOLDER
  // ===============================
  const handleFolderUploadClick = () => {
    if (!canUpload) {
      toast.error("You do not have permission to upload folders to this directory.");
      return;
    }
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

    const allowedFiles = allFolderFiles.filter((file) => isFileAllowed(file.name));
    const unallowedFiles = allFolderFiles.filter((file) => !isFileAllowed(file.name));

    if (allowedFiles.length === 0) {
      toast.error("No supported files found in the folder!");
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
    formData.append("parentFolderId", currentFolderId || "");

    try {
      const totalFiles = allowedFiles.length;

      if (startUploadBatch) {
        startUploadBatch(allowedFiles, unallowedFiles);
      } else {
        if (setUploadStatus) setUploadStatus(`📤 Uploading folder (${totalFiles} files)...`);
        if (setUploadProgress) setUploadProgress(0);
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
            if (setUploadProgress) setUploadProgress(percent);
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

      if (setUploadStatus) setUploadStatus("📤 Upload complete. Processing in background...");
      if (setUploadProgress) setUploadProgress(100);

      setTimeout(() => setUploadStatus && setUploadStatus(""), 2500);

      toast.success("Folder uploaded successfully");
      fetchShared();
      window.dispatchEvent(new Event("documentsUpdated"));

    } catch (error) {
      console.error("Folder upload failed:", error);
      const msg = error.response?.data?.message || error.message || "Upload failed";
      allowedFiles.forEach((f) => {
        if (failUploadItem) failUploadItem(f.name, msg);
      });
      if (setUploadStatus) setUploadStatus(`❌ Folder upload failed: ${msg}`);
      if (setUploadProgress) setUploadProgress(0);
      toast.error(msg);
    } finally {
      setIsUploading(false);
      setPendingFolderData(null);
      if (folderInputRef.current) {
        folderInputRef.current.value = null;
      }
    }
  };

  // ===============================
  // 🖱️ DRAG & DROP IN SHARED FOLDER
  // ===============================
  const handleDragEnter = (e) => {
    if (!canUpload) return;
    const isFileDrag = Array.from(e.dataTransfer?.types || []).includes("Files");
    if (!isFileDrag) return;

    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e) => {
    if (!canUpload) return;
    const isFileDrag = Array.from(e.dataTransfer?.types || []).includes("Files");
    if (!isFileDrag) return;

    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDragOver = (e) => {
    if (!canUpload) return;
    const isFileDrag = Array.from(e.dataTransfer?.types || []).includes("Files");
    if (!isFileDrag) return;

    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e) => {
    if (!canUpload) return;
    const isFileDrag = Array.from(e.dataTransfer?.types || []).includes("Files");
    if (!isFileDrag) return;

    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounterRef.current = 0;

    const dtFiles = e.dataTransfer?.files;
    if (!dtFiles || dtFiles.length === 0) return;

    const allFiles = Array.from(dtFiles);
    const allowed = allFiles.filter((f) => isFileAllowed(f.name));
    const unallowed = allFiles.filter((f) => !isFileAllowed(f.name));

    if (allowed.length === 0) {
      toast.error("None of the dropped files are supported!");
      return;
    }

    if (unallowed.length > 0) {
      const names = unallowed.map((f) => f.name).join(", ");
      toast.warn(`Skipped ${unallowed.length} unsupported files: ${names}`);
    }

    setPendingFilesEvent({ target: { files: allowed, unallowedFiles: unallowed } });
    setShowConfirmModal(true);
  };

  const handleShare = (target, type = "file") => {
    if (!target) return;
    if (typeof target === "object") {
      setShareItem({
        ...target,
        id: target.document_id || target.id,
        type: target.isFolder || target.type === "folder" ? "folder" : "file",
        filename: target.filename || target.name || "Document",
        name: target.name || target.filename || "Document",
        isVersion: false,
        versionNumber: 0,
      });
    } else {
      setShareItem({ id: target, type, isVersion: false });
    }
  };

  const handleCheckVersions = async (file) => {
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.get(`/api/documents/versions/${file.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setVersionsList(response.data);
      setSelectedFileForVersion(file);
      setShowVersionsModal(true);
    } catch (error) {
      console.error("Error fetching versions:", error);
      toast.error("Failed to fetch document versions.");
    }
  };

  const downloadVersion = async (versionId) => {
    try {
      const response = await axiosInstance.get(`/api/documents/download-version/${versionId}`, {
        responseType: "blob",
      });

      if (response.status === 202) {
        const text = await response.data.text();
        const obj = JSON.parse(text);
        showApprovalToast(obj.message || "This action requires approval.");
        return;
      }

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `version-${versionId}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error downloading version:", error);
      toast.error("Failed to download version.");
    }
  };

  const isTeamItem = useCallback((item) => {
    return Boolean(
      item.group_id ||
      item.group_name ||
      item.groupName ||
      item.is_team_share ||
      (item.shared_to_groups && item.shared_to_groups.length > 0)
    );
  }, []);

  const counts = useMemo(() => {
    const allItems = [...folders, ...files];
    const direct = allItems.filter((item) => !isTeamItem(item)).length;
    const team = allItems.filter((item) => isTeamItem(item)).length;
    return {
      all: allItems.length,
      direct,
      team,
    };
  }, [folders, files, isTeamItem]);

  const folderSizesMap = useMemo(() => {
    return computeFolderSizes(folders, files);
  }, [folders, files]);

  const sortedFolders = useMemo(() => {
    let arr = folders.map((f) => ({
      ...f,
      type: "folder",
      isFolder: true,
      size: folderSizesMap.get(Number(f.id)) || 0,
      folder_size: folderSizesMap.get(Number(f.id)) || 0,
    }));

    if (!currentFolderId) {
      if (shareFilter === "direct") {
        arr = arr.filter((item) => !isTeamItem(item));
      } else if (shareFilter === "team") {
        arr = arr.filter((item) => isTeamItem(item));
      }
    }

    return arr;
  }, [folders, files, shareFilter, isTeamItem, currentFolderId, folderSizesMap]);

  const filteredFiles = useMemo(() => {
    let list = [...files];

    if (!currentFolderId) {
      if (shareFilter === "direct") {
        list = list.filter((item) => !isTeamItem(item));
      } else if (shareFilter === "team") {
        list = list.filter((item) => isTeamItem(item));
      }
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter((f) => (f.filename || f.name || "").toLowerCase().includes(q));
    }

    if (!isAllTypeActive) {
      const activeTypes = Array.isArray(selectedDocType)
        ? selectedDocType.map((t) => t.toLowerCase())
        : [selectedDocType.toLowerCase()];
      list = list.filter((f) => activeTypes.includes(getTypeFromFile(f)));
    }

    list.sort((a, b) => {
      let valA, valB;
      const order = sortOrder === "ascending" ? 1 : -1;
      switch (sortField) {
        case "date":
          valA = new Date(a.shared_at || a.updated_at || a.created_at || 0).getTime();
          valB = new Date(b.shared_at || b.updated_at || b.created_at || 0).getTime();
          return (valA - valB) * order;
        case "size":
          valA = Number(a.size || 0);
          valB = Number(b.size || 0);
          return (valA - valB) * order;
        case "shared_by":
          valA = (a.shared_by || a.sharedBy || a.owner_name || a.ownerName || a.shared_by_name || a.sharedByName || a?.shared_by_user?.name || a?.owner?.name || "").toLowerCase();
          valB = (b.shared_by || b.sharedBy || b.owner_name || b.ownerName || b.shared_by_name || b.sharedByName || b?.shared_by_user?.name || b?.owner?.name || "").toLowerCase();
          return valA.localeCompare(valB) * order;
        case "permissions":
          valA = (a.role || a.permission || "").toLowerCase();
          valB = (b.role || b.permission || "").toLowerCase();
          return valA.localeCompare(valB) * order;
        default:
          valA = (a.filename || a.name || "").toLowerCase();
          valB = (b.filename || b.name || "").toLowerCase();
          return valA.localeCompare(valB) * order;
      }
    });
    return list;
  }, [files, shareFilter, searchQuery, isAllTypeActive, selectedDocType, getTypeFromFile, sortOrder, sortField, isTeamItem, currentFolderId]);

  const filteredFolders = useMemo(() => {
    if (!isAllTypeActive) return [];
    let list = [...sortedFolders];
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter((f) => (f.name || "").toLowerCase().includes(q));
    }
    return list;
  }, [sortedFolders, searchQuery, isAllTypeActive]);

  const combinedItems = useMemo(() => {
    const rawItems = [
      ...filteredFolders.map((folder) => ({
        ...folder,
        type: "folder",
        isFolder: true,
        size: folderSizesMap.get(Number(folder.id)) || 0,
        folder_size: folderSizesMap.get(Number(folder.id)) || 0,
      })),
      ...filteredFiles.map((file) => ({
        ...file,
        type: "file",
        isFolder: false,
      })),
    ];

    const order = sortOrder === "ascending" ? 1 : -1;
    return rawItems.sort((a, b) => {
      let valA, valB;
      switch (sortField) {
        case "date":
          valA = new Date(a.shared_at || a.updated_at || a.created_at || a.upload_date || 0).getTime();
          valB = new Date(b.shared_at || b.updated_at || b.created_at || b.upload_date || 0).getTime();
          return (valA - valB) * order;
        case "size":
          valA = Number(a.size !== undefined && a.size !== null ? a.size : (a.folder_size || 0));
          valB = Number(b.size !== undefined && b.size !== null ? b.size : (b.folder_size || 0));
          return (valA - valB) * order;
        case "shared_by":
          valA = (a.shared_by || a.sharedBy || a.owner_name || a.ownerName || a.shared_by_name || a.sharedByName || a?.shared_by_user?.name || a?.owner?.name || "").toLowerCase();
          valB = (b.shared_by || b.sharedBy || b.owner_name || b.ownerName || b.shared_by_name || b.sharedByName || b?.shared_by_user?.name || b?.owner?.name || "").toLowerCase();
          return valA.localeCompare(valB) * order;
        case "permissions":
          valA = (a.role || a.permission || "").toLowerCase();
          valB = (b.role || b.permission || "").toLowerCase();
          return valA.localeCompare(valB) * order;
        case "name":
        default:
          valA = (a.filename || a.name || "").toLowerCase();
          valB = (b.filename || b.name || "").toLowerCase();
          return valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' }) * order;
      }
    });
  }, [filteredFolders, filteredFiles, folderSizesMap, sortOrder, sortField]);

  const getVisibleTypes = useCallback(() => {
    const activeTypes = (Array.isArray(selectedDocType) ? selectedDocType : [selectedDocType || "All"])
      .map((t) => t.toLowerCase())
      .filter((t) => t !== "all" && t !== "all types" && derivedCurrentFileTypes.includes(t));

    const visible = [...activeTypes];
    for (const t of derivedCurrentFileTypes) {
      if (visible.length >= 2) break;
      if (!visible.includes(t.toLowerCase())) visible.push(t.toLowerCase());
    }
    return visible.slice(0, 2);
  }, [selectedDocType, derivedCurrentFileTypes]);

  const getHiddenTypes = useCallback(() => {
    const visible = getVisibleTypes();
    return derivedCurrentFileTypes.filter((t) => !visible.includes(t.toLowerCase()));
  }, [derivedCurrentFileTypes, getVisibleTypes]);

  const getIconForType = useCallback((type, isActive) => {
    if (type === "All") return null;
    switch (type.toLowerCase()) {
      case "pdf":
        return <FileText size={13} className={isActive ? "text-white" : "text-red-500"} />;
      case "word":
        return <FileText size={13} className={isActive ? "text-white" : "text-blue-500"} />;
      case "csv":
        return <CsvSvgIcon size={13} opacity={isActive ? 1 : 0.8} />;
      case "excel":
        return <FileSpreadsheet size={13} className={isActive ? "text-white" : "text-green-600"} />;
      case "ppt":
        return <Presentation size={13} className={isActive ? "text-white" : "text-orange-500"} />;
      case "image":
        return <ImageIcon size={13} className={isActive ? "text-white" : "text-purple-600"} />;
      case "text":
        return <FileText size={13} className={isActive ? "text-white" : "text-slate-500"} />;
      case "json":
        return <JsonSvgIcon size={13} opacity={isActive ? 1 : 0.8} />;
      default:
        return <MoreHorizontal size={13} className={isActive ? "text-white" : "text-gray-500"} />;
    }
  }, []);

  return (
    <main
      className={`flex h-full min-h-0 flex-1 flex-col overflow-hidden relative ${
        previewingFile ? "p-0" : "px-2 sm:px-[10px] py-1.5 sm:py-3"
      }`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* 🚀 Drag & Drop Overlay for Shared Folder */}
      {isDragging && canUpload && (
        <div className="absolute inset-0 z-50 bg-blue-500/10 backdrop-blur-xs border-2 border-dashed border-blue-500 rounded-xl flex flex-col items-center justify-center pointer-events-none animate-in fade-in duration-150 m-2">
          <div className="bg-white px-5 py-4 rounded-2xl shadow-xl flex flex-col items-center gap-2 border border-blue-100">
            <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
              <Upload size={24} className="animate-bounce" />
            </div>
            <h4 className="text-sm font-bold text-slate-800 m-0">Drop files to upload</h4>
            <p className="text-xs text-slate-500 m-0">
              Uploading into: <strong className="text-blue-600">{currentFolderName}</strong>
            </p>
          </div>
        </div>
      )}

      <div className="mb-3 sm:mb-4 shrink-0 relative z-30 overflow-visible">
        <div className="mb-2 sm:mb-4 flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {currentFolderId && (
                <button
                  onClick={handleGoBack}
                  className="flex items-center justify-center rounded-md border-none bg-transparent p-1 text-[#1a73e8] transition-colors hover:bg-blue-50 cursor-pointer"
                  title="Back to parent"
                >
                  <FiArrowLeft size={16} />
                </button>
              )}

              <h1
                onClick={() => {
                  if (currentFolderId) {
                    setFolderPath([]);
                    setCurrentFolderId(null);
                  }
                }}
                className={`m-0 text-sm sm:text-base md:text-[18px] font-bold tracking-tight leading-tight select-none ${
                  currentFolderId
                    ? "text-blue-600 hover:text-blue-800 cursor-pointer"
                    : "text-[#111827]"
                }`}
              >
                Shared to me
              </h1>

              {folderPath.length > 0 && (
                <div className="flex items-center gap-1">
                  {folderPath.map((item, index) => (
                    <React.Fragment key={item.id || index}>
                      <span className="text-gray-300 text-[11px] select-none">{">"}</span>
                      <button
                        className={`rounded px-1 leading-none transition-colors cursor-pointer border-none bg-transparent ${index === folderPath.length - 1
                            ? "bg-blue-50 border border-blue-100 text-blue-700 text-[10.5px] font-semibold py-0.5"
                            : "text-[11.5px] text-gray-400 hover:text-blue-500"
                          }`}
                        onClick={() => handleBreadcrumbClick(index)}
                      >
                        {item.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              )}

              {currentFolderId && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shadow-xs ml-1 ${
                    canUpload
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200/60"
                      : "bg-slate-100 text-slate-600 border border-slate-200/60"
                  }`}
                >
                  {canUpload && <Check size={11} strokeWidth={2.5} className="text-emerald-600" />}
                  <span>{currentFolderRole || "Viewer"} Access{canUpload ? " · Upload Allowed" : " · Read Only"}</span>
                </span>
              )}
            </div>
          </div>

          <p className="m-0 text-[10.5px] sm:text-[12px] text-gray-500 font-medium">
            Access files and folders shared with you directly or via your teams.
          </p>
        </div>

        {/* Share Category Sub-Tabs (Root Level Only) */}
        {!currentFolderId && (
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 p-0.5 bg-gray-100/90 rounded-xl w-fit border border-gray-200/60">
              <button
                type="button"
                onClick={() => setShareFilter("all")}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer border-none ${shareFilter === "all"
                    ? "bg-white text-gray-900 shadow-xs"
                    : "bg-transparent text-gray-500 hover:text-gray-800"
                  }`}
              >
                <span>All Shares</span>
                <span className={`px-1.5 py-0.2 text-[9.5px] rounded-full font-bold ${shareFilter === "all" ? "bg-blue-100 text-blue-700" : "bg-gray-200/80 text-gray-600"}`}>
                  {counts.all}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShareFilter("direct")}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer border-none ${shareFilter === "direct"
                    ? "bg-white text-gray-900 shadow-xs"
                    : "bg-transparent text-gray-500 hover:text-gray-800"
                  }`}
              >
                <User size={12} className={shareFilter === "direct" ? "text-blue-600" : "text-gray-400"} />
                <span>Users Shares</span>
                <span className={`px-1.5 py-0.2 text-[9.5px] rounded-full font-bold ${shareFilter === "direct" ? "bg-blue-100 text-blue-700" : "bg-gray-200/80 text-gray-600"}`}>
                  {counts.direct}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShareFilter("team")}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer border-none ${shareFilter === "team"
                    ? "bg-white text-purple-900 shadow-xs"
                    : "bg-transparent text-gray-500 hover:text-gray-800"
                  }`}
              >
                <Users size={12} className={shareFilter === "team" ? "text-purple-600" : "text-gray-400"} />
                <span>Teams Shares</span>
                <span className={`px-1.5 py-0.2 text-[9.5px] rounded-full font-bold ${shareFilter === "team" ? "bg-purple-100 text-purple-700" : "bg-gray-200/80 text-gray-600"}`}>
                  {counts.team}
                </span>
              </button>
            </div>
          </div>
        )}

        <div className="mb-2 sm:mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 relative z-30 overflow-visible">
          <div className="relative z-30 flex flex-wrap items-center gap-1.5 sm:gap-2 pr-0 sm:pr-2 overflow-visible">
            {["All", ...getVisibleTypes()].map((type, index) => {
              const isActive =
                type === "All"
                  ? isAllTypeActive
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
                      const isCurrentlyActive = Array.isArray(selectedDocType)
                        ? (selectedDocType.length === 1 && selectedDocType[0].toLowerCase() === type.toLowerCase())
                        : selectedDocType?.toLowerCase() === type.toLowerCase();

                      if (isCurrentlyActive) {
                        setSelectedDocType("All");
                      } else {
                        setSelectedDocType(type);
                      }
                    }
                  }}
                  className={`flex h-[26px] sm:h-[28px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3 sm:px-3.5 text-[11px] sm:text-[12px] transition-all cursor-pointer ${isActive
                      ? "border-blue-600 bg-blue-600 font-medium text-white shadow-sm"
                      : "border-gray-200 bg-white font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-800"
                    }`}
                >
                  {getIconForType(type, isActive)}
                  <span>{type === "All" ? "All" : type.charAt(0).toUpperCase() + type.slice(1)}</span>
                </button>
              );
            })}

            {derivedCurrentFileTypes.length > 2 && (
              <div ref={moreTypesDropdownRef} className="relative z-40">
                <button
                  ref={moreButtonRef}
                  onClick={(e) => {
                    e.stopPropagation();
                    const currentSelection = (Array.isArray(selectedDocType) ? selectedDocType : [selectedDocType || "All"])
                      .map((t) => (t || "").toLowerCase())
                      .filter((t) => t === "all" || derivedCurrentFileTypes.includes(t));
                    setTempSelectedTypes(currentSelection.length ? currentSelection : ["All"]);
                    updatePopoverPosition();
                    setShowMoreDocTypes((prev) => !prev);
                  }}
                  className={`flex h-[26px] sm:h-[28px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3 sm:px-3.5 text-[11px] sm:text-[12px] transition-all cursor-pointer ${showMoreDocTypes
                      ? "border-blue-600 bg-blue-50 font-medium text-blue-600"
                      : "border-gray-200 bg-white font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-700"
                    }`}
                >
                  <MoreHorizontal size={13} />
                  <span>more</span>
                  {getHiddenTypes().length > 0 && (
                    <span className="ml-0.5 rounded-full bg-gray-200 px-1.5 py-0.5 text-[10px] font-bold text-gray-600">
                      +{getHiddenTypes().length}
                    </span>
                  )}
                </button>

                {showMoreDocTypes && ReactDOM.createPortal(
                  <div
                    ref={portalRef}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: "absolute",
                      top: `${popoverPos.top}px`,
                      left: `${popoverPos.left}px`,
                      zIndex: 999999,
                    }}
                    className="bg-white border border-gray-100 rounded-2xl shadow-[0_12px_48px_rgba(0,0,0,0.18)] w-[230px] max-w-[calc(100vw-20px)] p-4 text-left max-h-[min(380px,calc(100vh-32px))] flex flex-col"
                  >
                    <div className="mb-3 flex items-center justify-between shrink-0">
                      <span className="text-xs font-bold text-gray-800">Filter by Type</span>
                      <button
                        type="button"
                        onClick={() => setTempSelectedTypes(["All"])}
                        className="border-none bg-transparent text-[10px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        Clear all
                      </button>
                    </div>

                    <div className="mb-2 text-[9px] font-bold uppercase tracking-wider text-gray-400 shrink-0">
                      File Type
                    </div>

                    <div className="mb-3.5 flex flex-col gap-1.5 overflow-y-auto max-h-[190px] pr-1 scrollbar-thin">
                      {[
                        { key: "All", label: "All Types" },
                        ...derivedCurrentFileTypes.map((t) => ({
                          key: t,
                          label:
                            {
                              pdf: "PDF",
                              word: "Word (DOCX)",
                              excel: "Excel (XLSX)",
                              ppt: "PowerPoint (PPTX)",
                              csv: "CSV",
                              image: "Image",
                              text: "Text",
                              json: "JSON",
                              other: "Others",
                            }[t] || `${t.charAt(0).toUpperCase()}${t.slice(1)}`,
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
                            className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2 py-1 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900"
                          >
                            <div
                              className={`flex h-[15px] w-[15px] flex-shrink-0 items-center justify-center rounded-[4px] border transition-all ${isChecked
                                  ? "border-blue-600 bg-blue-600 text-white"
                                  : "border-gray-300 bg-white"
                                }`}
                            >
                              {isChecked && (
                                <svg className="h-2 w-2 fill-current" viewBox="0 0 20 20">
                                  <path d="M0 11l2-2 5 5L18 3l2 2L7 18z" />
                                </svg>
                              )}
                            </div>
                            <span>{opt.label}</span>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const validTypes = tempSelectedTypes
                          .map((t) => (t || "").toLowerCase())
                          .filter((t) => derivedCurrentFileTypes.includes(t));
                        setSelectedDocType(
                          validTypes.length === 0 ? "All" : Array.from(new Set(validTypes))
                        );
                        setShowMoreDocTypes(false);
                      }}
                      className="w-full shrink-0 rounded-full border-none bg-blue-600 py-2 text-center text-[11px] font-semibold text-white transition-colors hover:bg-blue-700 cursor-pointer shadow-xs"
                    >
                      Apply Filters
                    </button>
                  </div>,
                  document.body
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <div className="relative w-full sm:w-auto">
              <Search
                size={13}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                placeholder="Search Files..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-[32px] sm:h-[28px] w-full sm:w-[210px] rounded-full border border-gray-200 bg-white pl-9 pr-3 text-[11.5px] font-medium text-gray-700 outline-none transition-all placeholder:text-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
        <div className="h-full overflow-auto">
          <table className="w-full border-collapse table-fixed">
            <thead className="sticky top-0 z-[2] border-b border-gray-100 bg-white">
              <tr>
                <th
                  className="bg-white pl-3 sm:pl-6 pr-2 sm:pr-4 py-2.5 sm:py-3 text-left cursor-pointer hover:bg-slate-50/60 transition-colors select-none min-w-[160px] sm:min-w-[220px] w-auto"
                  onClick={() => {
                    if (sortField === "name") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("name"); setSortOrder("ascending"); }
                  }}
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096]">
                    File Name
                    {sortField === "name"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </span>
                </th>
                <th
                  className="hidden sm:table-cell bg-white px-3 sm:px-4 py-3 text-left cursor-pointer hover:bg-slate-50/60 transition-colors select-none w-32 sm:w-44"
                  onClick={() => {
                    if (sortField === "shared_by") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("shared_by"); setSortOrder("ascending"); }
                  }}
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096]">
                    Shared By
                    {sortField === "shared_by"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </span>
                </th>
                <th
                  className="hidden lg:table-cell bg-white px-3 sm:px-4 py-3 text-left cursor-pointer hover:bg-slate-50/60 transition-colors select-none w-32"
                  onClick={() => {
                    if (sortField === "date") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("date"); setSortOrder("ascending"); }
                  }}
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096]">
                    Shared Date
                    {sortField === "date"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </span>
                </th>
                <th
                  className="hidden sm:table-cell bg-white px-3 sm:px-4 py-3 text-left cursor-pointer hover:bg-slate-50/60 transition-colors select-none w-24 sm:w-28"
                  onClick={() => {
                    if (sortField === "permissions") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("permissions"); setSortOrder("ascending"); }
                  }}
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096]">
                    Permissions
                    {sortField === "permissions"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </span>
                </th>
                <th
                  className="hidden lg:table-cell bg-white pl-2 pr-3 sm:pr-4 py-3 text-right cursor-pointer hover:bg-slate-50/60 transition-colors select-none w-20 lg:w-24"
                  onClick={() => {
                    if (sortField === "size") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("size"); setSortOrder("ascending"); }
                  }}
                >
                  <span className="inline-flex items-center justify-end gap-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096] w-full">
                    Size
                    {sortField === "size"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </span>
                </th>
                <th className="bg-white pl-2 pr-3 sm:pr-4 py-2.5 sm:py-3 text-right text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096] w-[76px] sm:w-[90px] lg:w-40 select-none">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {combinedItems.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center justify-center gap-2 text-gray-400">
                      <div className="w-12 h-12 rounded-2xl bg-gray-50 flex items-center justify-center text-gray-300 border border-gray-100">
                        {currentFolderId && canUpload ? (
                          <LucideFolder size={24} className="text-blue-500" />
                        ) : shareFilter === "team" ? (
                          <Users size={24} className="text-purple-400" />
                        ) : (
                          <User size={24} className="text-blue-400" />
                        )}
                      </div>
                      <p className="text-sm font-semibold text-gray-700 m-0">
                        {searchQuery
                          ? "No matching items found"
                          : currentFolderId && canUpload
                          ? "This shared folder is empty"
                          : shareFilter === "team"
                          ? "No items shared with your teams"
                          : shareFilter === "direct"
                          ? "No items shared directly with you"
                          : "No shared items yet"}
                      </p>
                      <p className="text-xs text-gray-400 m-0 max-w-sm">
                        {searchQuery
                          ? "Try searching with a different keyword or clear the search filter."
                          : currentFolderId && canUpload
                          ? "You have Owner access. Use the 'Create or Upload' option in the sidebar to add files or folders."
                          : "Documents and folders shared with you will appear here."}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                combinedItems.map((item, index) => {
                  if (item.type === "folder") {
                    return (
                      <Folder
                        key={`${item.id}-${item.shared_id || item.sharedId || index}`}
                        id={item.id}
                        name={item.name}
                        isList
                        source="shared"
                        sharedBy={resolveSharedBy(item)}
                        sharedDate={formatSharedDate(item)}
                        permissionLabel={resolvePermission(item)}
                        role={item.role || resolvePermission(item)}
                        groupName={item.group_name || item.groupName}
                        sharedTableMode
                        onFolderClick={(clickedId) => handleFolderClick(item || clickedId)}
                        onDoubleClick={() => handleFolderClick(item)}
                        onShare={(folderIdArg) => handleShare(folderIdArg ? { id: folderIdArg, type: "folder", name: item.name } : item, "folder")}
                        onDownload={(folderId, folderName) => handleFolderDownload(folderId, folderName || item.name)}
                        onDetailsClick={(folderItem) => setDetailsModalItem(folderItem || item)}
                        size={item.folder_size}
                        axiosInstance={axiosInstance}
                        sharedId={item.shared_id || item.sharedId}
                        openMenuId={openMenuId}
                        setOpenMenuId={setOpenMenuId}
                        onRightClick={(e) => {
                          e.preventDefault();
                          const sid = item.shared_id || item.sharedId || "";
                          const suffix = sid ? `-s${sid}` : "";
                          setOpenMenuId(`f-${item.id}${suffix}`);
                          setMenuPosition({ x: e.clientX, y: e.clientY });
                        }}
                        menuPosition={menuPosition}
                      />
                    );
                  }

                  return (
                    <File
                      key={`${item.id}-${item.shared_id || item.sharedId || index}`}
                      file={item}
                      view="list"
                      source="shared"
                      sharedBy={resolveSharedBy(item)}
                      sharedDate={formatSharedDate(item)}
                      permissionLabel={resolvePermission(item)}
                      groupName={item.group_name || item.groupName}
                      sharedTableMode
                      role={item.role || resolvePermission(item)}
                      isSelected={selectedItems.some((sel) => sel.id === item.id && sel.type === "file")}
                      onCheckboxChange={handleCheckboxChange}
                      onDownload={handleDownload}
                      onDelete={handleDelete}
                      onPreview={handlePreview}
                      onShare={(fileArg) => handleShare(fileArg || item, "file")}
                      onUploadVersion={fetchShared}
                      onCheckVersions={() => handleCheckVersions(item)}
                      onDetailsClick={(fileItem) => setDetailsModalItem(fileItem || item)}
                      openMenuId={openMenuId}
                      setOpenMenuId={setOpenMenuId}
                      axiosInstance={axiosInstance}
                      RAG_URL={RAG_URL}
                      API_URL={API_URL}
                      useUpload={useUpload}
                    />
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {previewingFile && (
        <div className="fixed inset-0 lg:absolute lg:inset-0 z-[100] flex bg-[#f5f6f7]">
          <DocumentViewer
            documentId={previewingFile.documentId}
            parentDocId={previewingFile.parentDocId}
            fileName={previewingFile.fileName}
            versionNum={previewingFile.versionNum}
            isVersion={previewingFile.isVersion}
            isShared={previewingFile.isShared}
            sharedId={previewingFile.sharedId}
            source="shared"
            shareRole={previewingFile.role}
            onClose={() => {
              setPreviewingFile(null);
              setSidebarExplorerMode(false);
              onPreviewChange?.(false);
            }}
            setSidebarExplorerMode={setSidebarExplorerMode}
            axiosInstance={axiosInstance}
            RAG_URL={RAG_URL}
            API_URL={API_URL}
            useUpload={useUpload}
            toast={toast}
            setIsMobileSidebarOpen={setIsMobileSidebarOpen}
          />
        </div>
      )}

      <ShareModal
        isOpen={shareItem.id !== null}
        onClose={() => setShareItem({ id: null, type: null })}
        fileId={shareItem.type === "file" ? shareItem.id : null}
        folderId={shareItem.type === "folder" ? shareItem.id : null}
        fileName={shareItem.filename || shareItem.name || "Document"}
        isVersion={shareItem?.isVersion || false}
        versionNumber={shareItem?.versionNumber || 0}
        multipleItems={shareItem.multiple || []}
        shareItem={shareItem}
        setShareItem={setShareItem}
        setSelectedItems={setSelectedItems}
        axiosInstance={axiosInstance}
        API_URL={API_URL}
        RAG_URL={RAG_URL}
        useUpload={useUpload}
        toast={toast}
      />

      {showVersionsModal && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50"
          onClick={() => setShowVersionsModal(false)}
        >
          <div
            className="relative w-[450px] rounded-lg bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.2)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowVersionsModal(false)}
              className="absolute right-2.5 top-2.5 rounded border-none bg-transparent p-1"
            >
              <X size={18} />
            </button>
            <h3 className="text-base font-semibold text-[#202124]">
              Versions of {selectedFileForVersion?.filename}
            </h3>
            <div className="mt-2.5 max-h-[300px] overflow-y-auto">
              {versionsList.length > 0 ? (
                versionsList.map((version, index) => (
                  <div
                    key={version.id}
                    className="flex items-center justify-between border-b border-[#eee] px-0 py-2"
                  >
                    <div>
                      <strong className="text-sm">Version {index + 1}</strong>
                      <div className="text-xs text-[#666]">
                        Uploaded: {new Date(version.created_at).toLocaleString()}
                      </div>
                      <div className="text-xs text-[#666]">Comment: {version.comment}</div>
                    </div>
                    <button
                      onClick={() => downloadVersion(version.id)}
                      className="rounded bg-[#4caf50] px-4 py-2 text-sm text-white"
                    >
                      Download
                    </button>
                  </div>
                ))
              ) : (
                <p className="text-sm text-gray-500">No versions available.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 🔹 Shared Item Details Modal */}
      {detailsModalItem && (
        <div
          className="fixed inset-0 z-[100000] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailsModalItem(null)}
        >
          <div
            className="bg-white rounded-2xl p-5 shadow-2xl max-w-xs sm:max-w-sm w-full border border-gray-100 animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 font-bold text-sm">
                  {detailsModalItem.isFolder || detailsModalItem.type === "folder" ? "📁" : "📄"}
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-gray-900 truncate" title={detailsModalItem.filename || detailsModalItem.name}>
                    {detailsModalItem.filename || detailsModalItem.name}
                  </h3>
                  <p className="text-[10.5px] text-gray-400 truncate">
                    {detailsModalItem.isFolder || detailsModalItem.type === "folder" ? "Folder" : (detailsModalItem.file_type || detailsModalItem.mimetype?.split("/")[1] || "File")}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDetailsModalItem(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors border-none bg-transparent cursor-pointer shrink-0"
              >
                <FiX size={16} />
              </button>
            </div>

            <div className="py-3.5 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Type</span>
                <span className="text-gray-800 font-semibold uppercase">
                  {detailsModalItem.isFolder || detailsModalItem.type === "folder" ? "Folder" : (detailsModalItem.file_type || detailsModalItem.mimetype?.split("/")[1] || "Document")}
                </span>
              </div>
              {(detailsModalItem.group_name || detailsModalItem.groupName) ? (
                <div className="flex justify-between items-center py-1 border-b border-gray-50">
                  <span className="text-gray-500 font-medium">Shared Via</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/60 font-bold text-[10.5px]">
                    <Users size={11} className="text-purple-600" />
                    {detailsModalItem.group_name || detailsModalItem.groupName} (Team)
                  </span>
                </div>
              ) : (
                <div className="flex justify-between items-center py-1 border-b border-gray-50">
                  <span className="text-gray-500 font-medium">Shared Via</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/60 font-medium text-[10.5px]">
                    <User size={11} className="text-blue-600" />
                    Direct Share
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Shared By</span>
                <span className="text-gray-800 font-semibold truncate max-w-[160px]">
                  {detailsModalItem.sharedBy || resolveSharedBy(detailsModalItem) || detailsModalItem.shared_by || "Team Member"}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Permissions</span>
                <span className="text-blue-600 font-semibold bg-blue-50 px-2 py-0.5 rounded text-[11px]">
                  {detailsModalItem.role || detailsModalItem.permissionLabel || resolvePermission(detailsModalItem) || "Viewer"}
                </span>
              </div>
              {(!detailsModalItem.isFolder && detailsModalItem.type !== "folder") && (
                <div className="flex justify-between items-center py-1 border-b border-gray-50">
                  <span className="text-gray-500 font-medium">File Size</span>
                  <span className="text-gray-800 font-semibold">
                    {formatFileSize(detailsModalItem.size || detailsModalItem.file_size)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Shared Date</span>
                <span className="text-gray-800 font-semibold text-right">
                  {formatSharedDate(detailsModalItem) || (detailsModalItem.created_at ? new Date(detailsModalItem.created_at).toLocaleDateString() : "--")}
                </span>
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2">
              {(!detailsModalItem.isFolder && detailsModalItem.type !== "folder") && (
                <button
                  onClick={() => {
                    const item = detailsModalItem;
                    setDetailsModalItem(null);
                    handlePreview(item);
                  }}
                  className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-xs rounded-xl transition cursor-pointer border-none"
                >
                  View File
                </button>
              )}
              <button
                onClick={() => setDetailsModalItem(null)}
                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-sm transition cursor-pointer border-none"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 📁 Create Folder Modal */}
      {isCreateFolderOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] flex justify-center items-center z-[2000]"
          onClick={handleCloseCreateFolder}
        >
          <div
            className="bg-white p-4 rounded-xl w-[260px] text-center shadow-xl border border-slate-100 flex flex-col items-center z-[2001]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-xs font-bold text-slate-800 mb-2">Create Folder</h3>

            <input
              className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 mb-3"
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Enter folder name"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreateFolder();
                if (e.key === "Escape") handleCloseCreateFolder();
              }}
            />

            <div className="w-full mb-3 text-left">
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-2">
                Choose Folder Color:
              </p>
              <div className="flex gap-2 justify-center flex-wrap">
                {[
                  "#FFD700",
                  "#2196F3",
                  "#4CAF50",
                  "#FF5722",
                  "#9C27B0",
                  "#607D8B",
                ].map((color) => {
                  const isSelected = folderColor.toLowerCase() === color.toLowerCase();
                  return (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setFolderColor(color)}
                      className={`w-5 h-5 rounded-full cursor-pointer transition-all border ${isSelected
                        ? "ring-2 ring-offset-1 ring-slate-900 scale-105 shadow-sm border-white"
                        : "border-slate-200 hover:scale-105"
                        }`}
                      style={{
                        backgroundColor: color,
                      }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="flex gap-2 w-full mt-2">
              <button
                type="button"
                className="flex-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-xs font-semibold cursor-pointer border-none transition-colors"
                onClick={handleCloseCreateFolder}
              >
                Cancel
              </button>
              <button
                type="button"
                className="flex-1 px-3 py-1.5 bg-[#1967d2] hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer border-none shadow-sm transition-colors"
                onClick={handleCreateFolder}
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 📄 Upload File Confirm Modal */}
      <UploadConfirmModal
        isOpen={showConfirmModal}
        filesCount={pendingFilesEvent?.target?.files?.length || 0}
        onClose={() => {
          setShowConfirmModal(false);
          setPendingFilesEvent(null);
        }}
        onConfirm={(organize, alertSettings) => {
          executeFileUpload(organize, alertSettings);
        }}
      />

      {/* 📁 Upload Folder Confirm Modal */}
      <FolderUploadConfirmModal
        isOpen={showFolderConfirmModal}
        folderData={pendingFolderData}
        currentFolderName={currentFolderName}
        onClose={() => {
          setShowFolderConfirmModal(false);
          setPendingFolderData(null);
        }}
        onConfirm={executeFolderUpload}
      />

      {/* ⚙️ Hidden File & Folder Inputs */}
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

    </main>
  );
};

export default SharedToMe;

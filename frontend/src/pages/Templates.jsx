import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import {
  FileText,
  Plus,
  Upload,
  Search,
  Eye,
  Edit3,
  Trash2,
  Play,
  X,
  Sparkles,
  AlertCircle,
  FolderPlus,
  Folder,
  FolderOpen,
  ChevronRight,
  Home,
  ChevronDown,
  MoreVertical,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Shield
} from "lucide-react";
import TemplateViewer from "../components/viewer/TemplateViewer";
import WordIcon from "../assets/icons/word-icon.png";
import ExcelIcon from "../assets/icons/excel-icon.png";
import PptIcon from "../assets/icons/ppt-icon.png";
import TxtIcon from "../assets/icons/txt-icon.png";
import { CsvSvgIcon } from "../components/file/fileIconHelper";
import { computeFolderSizes, formatFileSize } from "../utils/folderSizeHelper";

/* =========================================================
   HELPER UTILS
========================================================= */
const getExt = (filename) => {
  if (!filename) return "doc";
  return filename.split(".").pop().toLowerCase();
};

const getCategory = (filename) => {
  const ext = getExt(filename);
  if (["docx", "doc"].includes(ext)) return "word";
  if (["xlsx", "xls", "csv"].includes(ext)) return "excel";
  if (["pptx", "ppt"].includes(ext)) return "ppt";
  if (["txt"].includes(ext)) return "text";
  return "other";
};

const formatDate = (dateStr) => {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
};

export default function Templates({ axiosInstance, API_URL, toast }) {
  const { setIsMobileSidebarOpen } = useOutletContext?.() || {};
  const [folders, setFolders] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [breadcrumbs, setBreadcrumbs] = useState([]);
  const [canManage, setCanManage] = useState(true);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTypeFilter, setSelectedTypeFilter] = useState("All");
  const [previewTemplate, setPreviewTemplate] = useState(null);
  const [sortField, setSortField] = useState("name");
  const [sortOrder, setSortOrder] = useState("ascending");

  // Dropdown States
  const [showUploadDropdown, setShowUploadDropdown] = useState(false);
  const [showCreateDropdown, setShowCreateDropdown] = useState(false);
  const uploadDropdownRef = useRef(null);
  const createDropdownRef = useRef(null);

  // Mobile 3-Dots Menu & Details Modal States
  const [openMenuId, setOpenMenuId] = useState(null);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const [detailsModalItem, setDetailsModalItem] = useState(null);
  const mobileMenuRef = useRef(null);

  // Auto-clamp dropdown menu so it never overflows screen bottom/right
  useLayoutEffect(() => {
    if (!mobileMenuRef.current || !openMenuId) return;
    const rect = mobileMenuRef.current.getBoundingClientRect();
    let newTop = menuPos.top;
    let newLeft = menuPos.left;

    if (rect.bottom > window.innerHeight - 8) {
      newTop = Math.max(8, window.innerHeight - rect.height - 10);
    }
    if (rect.right > window.innerWidth - 8) {
      newLeft = Math.max(8, window.innerWidth - rect.width - 10);
    }
    if (rect.left < 8) {
      newLeft = 8;
    }
    if (rect.top < 8) {
      newTop = 8;
    }

    if (newTop !== menuPos.top || newLeft !== menuPos.left) {
      setMenuPos({ top: newTop, left: newLeft });
    }
  }, [openMenuId]);

  // Close 3-dots dropdown when clicking outside
  useEffect(() => {
    const handleCloseMenu = () => setOpenMenuId(null);
    if (openMenuId) {
      window.addEventListener("click", handleCloseMenu);
      return () => window.removeEventListener("click", handleCloseMenu);
    }
  }, [openMenuId]);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (uploadDropdownRef.current && !uploadDropdownRef.current.contains(e.target)) {
        setShowUploadDropdown(false);
      }
      if (createDropdownRef.current && !createDropdownRef.current.contains(e.target)) {
        setShowCreateDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Create Folder Modal State
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);

  // Upload Modal State
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTemplateName, setUploadTemplateName] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);

  // Create Template Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createType, setCreateType] = useState("docx");
  const [createTemplateName, setCreateTemplateName] = useState("");
  const [creating, setCreating] = useState(false);

  // Delete Modal State (for file or folder)
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [targetItem, setTargetItem] = useState(null); // { id, name, type: 'template' | 'folder' }
  const [deleting, setDeleting] = useState(false);

  // Multiple Selection & Bulk Delete States
  const [selectedFolderIds, setSelectedFolderIds] = useState([]);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Use Template (Custom Document Name) Modal States
  const [showUseModal, setShowUseModal] = useState(false);
  const [useTemplateTarget, setUseTemplateTarget] = useState(null);
  const [customDocName, setCustomDocName] = useState("");

  // Action Loading State
  const [actionLoadingId, setActionLoadingId] = useState(null);

  // Template Policy Details Modal State
  const [policyModalItem, setPolicyModalItem] = useState(null);

  const navigate = useNavigate();

  /* =========================================================
     FETCH TEMPLATES & FOLDERS FOR CURRENT DIRECTORY
  ========================================================= */
  const fetchTemplates = async (folderId = currentFolderId) => {
    try {
      setLoading(true);
      const token = localStorage.getItem("token");
      const url = `${API_URL}/api/templates${folderId ? `?folderId=${folderId}` : ""}`;
      const res = await axiosInstance.get(url, {
        headers: { Authorization: `Bearer ${token}` }
      });

      setFolders(res.data.folders || []);
      setTemplates(res.data.templates || []);
      setBreadcrumbs(res.data.breadcrumbs || []);
      setCanManage(res.data.canManage !== false);
    } catch (err) {
      console.error("Error fetching templates:", err);
      toast?.error("Failed to load templates");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTemplates(currentFolderId);
  }, [currentFolderId]);

  /* =========================================================
     FOLDER NAVIGATION HANDLER
  ========================================================= */
  const handleOpenFolder = (folder) => {
    setCurrentFolderId(folder.id);
  };

  const handleBreadcrumbClick = (folderId) => {
    setCurrentFolderId(folderId);
  };

  /* =========================================================
     CREATE FOLDER HANDLER
  ========================================================= */
  const handleCreateFolderSubmit = async () => {
    if (!newFolderName.trim()) {
      toast?.error("Please enter a folder name");
      return;
    }

    try {
      setCreatingFolder(true);
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        `${API_URL}/api/templates/create-folder`,
        {
          name: newFolderName.trim(),
          parentId: currentFolderId
        },
        {
          headers: { Authorization: `Bearer ${token}` }
        }
      );

      toast?.success(`Folder "${newFolderName.trim()}" created successfully!`);
      setShowCreateFolderModal(false);
      setNewFolderName("");
      fetchTemplates(currentFolderId);
    } catch (err) {
      console.error("Create folder error:", err);
      toast?.error(err.response?.data?.message || "Failed to create folder");
    } finally {
      setCreatingFolder(false);
    }
  };

  /* =========================================================
     UPLOAD TEMPLATE HANDLERS
  ========================================================= */
  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = ["docx", "doc", "xlsx", "xls", "csv", "pptx", "ppt", "txt"];
    const ext = file.name.split(".").pop().toLowerCase();
    if (!allowed.includes(ext)) {
      toast?.error(`File type .${ext} is not supported. Allowed formats: Word (.doc, .docx), Excel (.xls, .xlsx, .csv), PowerPoint (.ppt, .pptx), Text (.txt)`);
      if (fileInputRef.current) fileInputRef.current.value = null;
      return;
    }

    const baseName = file.name.substring(0, file.name.lastIndexOf(".")) || file.name;
    setUploadFile(file);
    setUploadTemplateName(baseName);
    setShowUploadModal(true);
  };

  const handleUploadSubmit = async () => {
    if (!uploadFile) return;
    if (!uploadTemplateName.trim()) {
      toast?.error("Please enter a template name");
      return;
    }

    try {
      setUploading(true);
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append("file", uploadFile);
      formData.append("name", uploadTemplateName.trim());
      if (currentFolderId) {
        formData.append("folderId", currentFolderId);
      }

      await axiosInstance.post(`${API_URL}/api/templates/upload`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "multipart/form-data"
        }
      });

      toast?.success("Template uploaded successfully!");
      setShowUploadModal(false);
      setUploadFile(null);
      setUploadTemplateName("");
      if (fileInputRef.current) fileInputRef.current.value = null;
      fetchTemplates(currentFolderId);
    } catch (err) {
      console.error("Upload error:", err);
      toast?.error(err.response?.data?.message || "Failed to upload template");
    } finally {
      setUploading(false);
    }
  };

  /* =========================================================
     UPLOAD ENTIRE FOLDER HANDLER
  ========================================================= */
  const handleFolderSelect = async (e) => {
    const allFiles = Array.from(e.target.files || []);
    if (allFiles.length === 0) return;

    const allowed = ["docx", "doc", "xlsx", "xls", "csv", "pptx", "ppt", "txt"];
    const validFiles = allFiles.filter((file) => {
      const ext = (file.name || "").split(".").pop().toLowerCase();
      return allowed.includes(ext);
    });

    if (validFiles.length === 0) {
      toast?.error("No supported files found in this folder. Allowed formats: Word (.doc, .docx), Excel (.xls, .xlsx, .csv), PowerPoint (.ppt, .pptx), Text (.txt)");
      if (folderInputRef.current) folderInputRef.current.value = null;
      return;
    }

    try {
      setLoading(true);
      const skippedCount = allFiles.length - validFiles.length;
      if (skippedCount > 0) {
        toast?.info(`Uploading ${validFiles.length} file(s) (Skipped ${skippedCount} unsupported format file(s))...`);
      } else {
        toast?.info(`Uploading folder containing ${validFiles.length} file(s)...`);
      }

      const token = localStorage.getItem("token");
      const formData = new FormData();

      const relativePaths = validFiles.map((file) => file.webkitRelativePath || file.name);
      formData.append("relativePaths", JSON.stringify(relativePaths));
      if (currentFolderId) {
        formData.append("parentFolderId", currentFolderId);
      }

      validFiles.forEach((file) => {
        formData.append("files", file);
      });

      await axiosInstance.post(`${API_URL}/api/templates/upload-folder`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "multipart/form-data"
        }
      });

      toast?.success(`Folder uploaded successfully (${validFiles.length} file${validFiles.length > 1 ? "s" : ""})!`);
      if (folderInputRef.current) folderInputRef.current.value = null;
      fetchTemplates(currentFolderId);
    } catch (err) {
      console.error("Upload folder error:", err);
      toast?.error(err.response?.data?.message || "Failed to upload folder");
    } finally {
      setLoading(false);
      if (folderInputRef.current) folderInputRef.current.value = null;
    }
  };

  /* =========================================================
     CREATE TEMPLATE HANDLER
  ========================================================= */
  const handleCreateSubmit = async () => {
    if (!createTemplateName.trim()) {
      toast?.error("Please enter a template name");
      return;
    }

    try {
      setCreating(true);
      const token = localStorage.getItem("token");
      const res = await axiosInstance.post(
        `${API_URL}/api/templates/create`,
        {
          name: createTemplateName.trim(),
          type: createType,
          folderId: currentFolderId
        },
        {
          headers: { Authorization: `Bearer ${token}` }
        }
      );

      toast?.success("Template created successfully! Opening editor...");
      setShowCreateModal(false);
      setCreateTemplateName("");

      const createdId = res.data?.id || res.data?.template?.id;
      if (createdId) {
        const win = window.open(`/editor/${createdId}?type=template`, "_blank");
        if (win) win.opener = null;
        fetchTemplates(currentFolderId);
      } else {
        fetchTemplates(currentFolderId);
      }
    } catch (err) {
      console.error("Create error:", err);
      toast?.error(err.response?.data?.message || "Failed to create template");
    } finally {
      setCreating(false);
    }
  };

  // Reset selections whenever folder changes
  useEffect(() => {
    setSelectedFolderIds([]);
    setSelectedTemplateIds([]);
  }, [currentFolderId]);

  // When any modal is opened, close mobile sidebar so it never conflicts
  const anyModalOpen = Boolean(
    showCreateFolderModal ||
    showUploadModal ||
    showCreateModal ||
    showDeleteModal ||
    showBulkDeleteModal ||
    showUseModal ||
    detailsModalItem ||
    previewTemplate
  );

  useEffect(() => {
    if (anyModalOpen && setIsMobileSidebarOpen) {
      setIsMobileSidebarOpen(false);
    }
  }, [anyModalOpen, setIsMobileSidebarOpen]);

  /* =========================================================
     FILTERING, SEARCH & SORTING
  ========================================================= */
  const filteredFolders = folders.filter((folder) =>
    folder.name.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );

  const filteredTemplates = templates.filter((template) => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;
    return (
      (template.name && template.name.toLowerCase().includes(query)) ||
      (template.filename && template.filename.toLowerCase().includes(query))
    );
  });

  const folderSizesMap = useMemo(() => {
    return computeFolderSizes(folders, templates);
  }, [folders, templates]);

  const combinedItems = useMemo(() => {
    const folderItems = filteredFolders.map((f) => ({
      ...f,
      isFolder: true,
      size: (f.size !== undefined && f.size !== null)
        ? Number(f.size)
        : (folderSizesMap.get(Number(f.id)) || 0),
    }));
    const templateItems = filteredTemplates.map((t) => ({
      ...t,
      isFolder: false,
      size: Number(t.size || 0),
    }));

    const combined = [...folderItems, ...templateItems];

    return combined.sort((a, b) => {
      let cmp = 0;
      if (sortField === "name") {
        const nameA = a.name || a.filename || "";
        const nameB = b.name || b.filename || "";
        cmp = nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: "base" });
      } else if (sortField === "type") {
        const typeA = a.isFolder ? (a.is_system ? "System Folder" : "Custom Folder") : (getExt(a.filename) || "");
        const typeB = b.isFolder ? (b.is_system ? "System Folder" : "Custom Folder") : (getExt(b.filename) || "");
        cmp = typeA.localeCompare(typeB);
      } else if (sortField === "size") {
        const sizeA = Number(a.size || 0);
        const sizeB = Number(b.size || 0);
        cmp = sizeA - sizeB;
      } else if (sortField === "date") {
        const dateA = new Date(a.updated_at || a.created_at || a.upload_date || 0).getTime();
        const dateB = new Date(b.updated_at || b.created_at || b.upload_date || 0).getTime();
        cmp = dateA - dateB;
      }
      return sortOrder === "ascending" ? cmp : -cmp;
    });
  }, [filteredFolders, filteredTemplates, folderSizesMap, sortField, sortOrder]);

  const sortedFolders = useMemo(() => combinedItems.filter((i) => i.isFolder), [combinedItems]);
  const sortedTemplates = useMemo(() => combinedItems.filter((i) => !i.isFolder), [combinedItems]);

  /* =========================================================
     MULTIPLE SELECTION HANDLERS
  ========================================================= */
  const toggleFolderSelect = (id) => {
    setSelectedFolderIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleTemplateSelect = (id) => {
    setSelectedTemplateIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const isAllSelected =
    (filteredFolders.length > 0 || filteredTemplates.length > 0) &&
    filteredFolders.every((f) => selectedFolderIds.includes(f.id)) &&
    filteredTemplates.every((t) => selectedTemplateIds.includes(t.id));

  const handleSelectAll = () => {
    if (isAllSelected) {
      setSelectedFolderIds([]);
      setSelectedTemplateIds([]);
    } else {
      setSelectedFolderIds(filteredFolders.map((f) => f.id));
      setSelectedTemplateIds(filteredTemplates.map((t) => t.id));
    }
  };

  const totalSelected = selectedFolderIds.length + selectedTemplateIds.length;

  /* =========================================================
     BULK DELETE HANDLER
  ========================================================= */
  const handleBulkDeleteConfirm = async () => {
    if (totalSelected === 0) return;
    try {
      setBulkDeleting(true);
      const token = localStorage.getItem("token");
      const res = await axiosInstance.post(
        `${API_URL}/api/templates/bulk-delete`,
        {
          folderIds: selectedFolderIds,
          templateIds: selectedTemplateIds,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (res?.status === 202 || res?.data?.approvalRequired) {
        toast?.info(res?.data?.message || "Approval request submitted for bulk delete.");
      } else {
        toast?.success(res.data?.message || "Selected items deleted successfully");
      }
      setShowBulkDeleteModal(false);
      setSelectedFolderIds([]);
      setSelectedTemplateIds([]);
      fetchTemplates(currentFolderId);
    } catch (err) {
      if (err.response?.status === 202) {
        toast?.info(err.response?.data?.message || "Approval request submitted for bulk delete.");
        setShowBulkDeleteModal(false);
        setSelectedFolderIds([]);
        setSelectedTemplateIds([]);
      } else {
        console.error("Bulk delete error:", err);
        toast?.error(err.response?.data?.message || "Failed to delete selected items");
      }
    } finally {
      setBulkDeleting(false);
    }
  };

  /* =========================================================
     USE TEMPLATE HANDLER (Instantiate regular document on save)
  ========================================================= */
  const handleUseTemplate = (template) => {
    const ext = getExt(template.filename);
    const baseName = template.name || template.filename.replace(new RegExp(`\\.${ext}$`, "i"), "");
    setUseTemplateTarget(template);
    setCustomDocName(baseName);
    setShowUseModal(true);
  };

  const handleConfirmUseTemplate = async (e) => {
    if (e) e.preventDefault();
    if (!useTemplateTarget) return;

    const trimmed = customDocName.trim();
    if (!trimmed) {
      toast?.error("Please enter a document name");
      return;
    }

    const ext = getExt(useTemplateTarget.filename);
    const finalName = trimmed.toLowerCase().endsWith(`.${ext}`) ? trimmed : `${trimmed}.${ext}`;

    const target = useTemplateTarget;
    setShowUseModal(false);
    setUseTemplateTarget(null);

    try {
      const token = localStorage.getItem("token");
      const res = await axiosInstance.post(
        `${API_URL}/api/templates/use/${target.id}`,
        { customName: finalName },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      // Check if policy requires approval
      if (res.status === 202 || res.data?.approvalRequired) {
        toast?.info(res.data?.message || "Approval request submitted for using template. Document will be created upon approval.");
        return;
      }

      // If allowed immediately, open editor in template instantiation mode (document created only on save)
      const editorUrl = `/editor/${target.id}?useTemplate=true&customName=${encodeURIComponent(finalName)}`;
      const win = window.open(editorUrl, "_blank");
      if (win) win.opener = null;
    } catch (err) {
      if (err.response?.status === 202) {
        toast?.info(err.response?.data?.message || "Approval request submitted for using template.");
      } else {
        console.error("Use template error:", err);
        toast?.error(err.response?.data?.message || "Failed to use template");
      }
    }
  };

  /* =========================================================
     DELETE ITEM HANDLER (Folder or Template)
  ========================================================= */
  const handleDeleteConfirm = async () => {
    if (!targetItem) return;
    try {
      setDeleting(true);
      const token = localStorage.getItem("token");

      let res;
      if (targetItem.type === "folder") {
        res = await axiosInstance.delete(`${API_URL}/api/templates/folder/${targetItem.id}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
      } else {
        res = await axiosInstance.delete(`${API_URL}/api/templates/${targetItem.id}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
      }

      if (res?.status === 202 || res?.data?.approvalRequired) {
        toast?.info(res?.data?.message || "Approval request submitted for deletion.");
      } else {
        toast?.success(`${targetItem.type === "folder" ? "Folder" : "Template"} "${targetItem.name}" deleted successfully`);
      }

      setShowDeleteModal(false);
      setTargetItem(null);
      fetchTemplates(currentFolderId);
    } catch (err) {
      if (err.response?.status === 202) {
        toast?.info(err.response?.data?.message || "Approval request submitted for deletion.");
        setShowDeleteModal(false);
        setTargetItem(null);
      } else {
        console.error("Delete error:", err);
        toast?.error(err.response?.data?.message || "Failed to delete item");
      }
    } finally {
      setDeleting(false);
    }
  };



  const renderCardIcon = (filename, iconSize = 20) => {
    const ext = getExt(filename);
    if (ext === "doc" || ext === "docx") {
      return (
        <img
          src={WordIcon}
          alt="Word Document"
          style={{ width: `${iconSize}px`, height: `${iconSize}px`, objectFit: "contain" }}
        />
      );
    }
    if (ext === "xls" || ext === "xlsx") {
      return (
        <img
          src={ExcelIcon}
          alt="Excel Spreadsheet"
          style={{ width: `${iconSize}px`, height: `${iconSize}px`, objectFit: "contain" }}
        />
      );
    }
    if (ext === "csv") {
      return <CsvSvgIcon size={iconSize} />;
    }
    if (ext === "ppt" || ext === "pptx") {
      return (
        <img
          src={PptIcon}
          alt="PowerPoint Presentation"
          style={{ width: `${iconSize}px`, height: `${iconSize}px`, objectFit: "contain" }}
        />
      );
    }
    if (ext === "txt") {
      return (
        <img
          src={TxtIcon}
          alt="Text File"
          style={{ width: `${iconSize}px`, height: `${iconSize}px`, objectFit: "contain" }}
        />
      );
    }
    return <FileText size={iconSize} className="text-gray-500" />;
  };

  const getIconWrapperClass = (filename) => {
    const ext = getExt(filename);
    if (["docx", "doc"].includes(ext)) return "bg-blue-50/60 border-blue-100/80";
    if (["xlsx", "xls", "csv"].includes(ext)) return "bg-emerald-50/60 border-emerald-100/80";
    if (["pptx", "ppt"].includes(ext)) return "bg-amber-50/60 border-amber-100/80";
    if (["txt"].includes(ext)) return "bg-slate-50/60 border-slate-200/80";
    return "bg-gray-50 border-gray-100 text-gray-500";
  };

  const getTypeBadgeClass = (filename) => {
    const cat = getCategory(filename);
    if (cat === "word") return "bg-blue-50 text-blue-700 border-blue-200";
    if (cat === "excel") return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (cat === "ppt") return "bg-amber-50 text-amber-700 border-amber-200";
    if (cat === "text") return "bg-slate-100 text-slate-700 border-slate-200";
    return "bg-gray-100 text-gray-600 border-gray-200";
  };

  const templateTypesList = [
    { id: "docx", label: "Word Document", ext: ".docx", iconImg: WordIcon },
    { id: "xlsx", label: "Excel Spreadsheet", ext: ".xlsx", iconImg: ExcelIcon },
    { id: "pptx", label: "PowerPoint Presentation", ext: ".pptx", iconImg: PptIcon },
    { id: "txt", label: "Text File", ext: ".txt", iconImg: TxtIcon }
  ];

  return (
    <div className="w-full p-6 flex-1 overflow-y-auto max-h-[calc(100vh-64px)]">
      {/* Hidden File Input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileSelect}
        className="hidden"
        accept=".docx,.doc,.xlsx,.xls,.csv,.pptx,.ppt,.txt"
      />

      {/* Hidden Folder Input */}
      <input
        type="file"
        ref={folderInputRef}
        onChange={handleFolderSelect}
        className="hidden"
        webkitdirectory=""
        directory=""
        multiple
      />

      {/* Header Section */}
      <div className="flex flex-col gap-2.5 mb-3 sm:mb-4">
        {/* Row 1: Title & Badge on Left, Upload & Create on Right (Same row on Mobile & Desktop) */}
        <div className="flex items-center justify-between gap-2 w-full">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <h2 className="text-[15px] sm:text-[17px] md:text-[19px] font-bold text-gray-800 leading-none">Templates</h2>
            <span className="bg-blue-50 text-blue-600 text-[9.5px] sm:text-[10.5px] font-bold px-2 py-0.5 rounded-full">
              {templates.length}
            </span>
          </div>

          {canManage && (
            <div className="flex items-center gap-2 shrink-0">
              {/* UPLOAD DROPDOWN BUTTON */}
              <div className="relative" ref={uploadDropdownRef}>
                <button
                  onClick={() => {
                    setShowUploadDropdown((prev) => !prev);
                    setShowCreateDropdown(false);
                  }}
                  className="flex items-center gap-1.5 sm:gap-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-medium text-[11px] sm:text-xs px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full shadow-xs cursor-pointer transition-all duration-150"
                >
                  <Upload size={13} className="text-gray-600 sm:w-[14px] sm:h-[14px]" />
                  <span>Upload</span>
                  <ChevronDown size={11} className={`text-gray-400 transition-transform duration-150 ${showUploadDropdown ? "rotate-180" : ""}`} />
                </button>

                {showUploadDropdown && (
                  <div className="absolute right-0 mt-2 w-48 bg-white rounded-2xl border border-gray-100 shadow-xl py-1.5 z-40 animate-in fade-in duration-100">
                    <button
                      onClick={() => {
                        setShowUploadDropdown(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <FileText size={14} className="text-blue-600" />
                      <span>Upload Template File</span>
                    </button>

                    <button
                      onClick={() => {
                        setShowUploadDropdown(false);
                        folderInputRef.current?.click();
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <FolderPlus size={14} className="text-amber-500" />
                      <span>Upload Folder</span>
                    </button>
                  </div>
                )}
              </div>

              {/* CREATE DROPDOWN BUTTON */}
              <div className="relative" ref={createDropdownRef}>
                <button
                  onClick={() => {
                    setShowCreateDropdown((prev) => !prev);
                    setShowUploadDropdown(false);
                  }}
                  className="flex items-center gap-1.5 sm:gap-2 bg-[#2962ff] hover:bg-[#1a56db] text-white font-medium text-[11px] sm:text-xs px-3 sm:px-4 py-1.5 sm:py-2 rounded-full shadow-xs cursor-pointer transition-all duration-150"
                >
                  <Plus size={13} strokeWidth={2.5} className="sm:w-[14px] sm:h-[14px]" />
                  <span>Create</span>
                  <ChevronDown size={11} className={`text-white/80 transition-transform duration-150 ${showCreateDropdown ? "rotate-180" : ""}`} />
                </button>

                {showCreateDropdown && (
                  <div className="absolute right-0 mt-2 w-48 bg-white rounded-2xl border border-gray-100 shadow-xl py-1.5 z-40 animate-in fade-in duration-100">
                    <button
                      onClick={() => {
                        setShowCreateDropdown(false);
                        setShowCreateFolderModal(true);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <FolderPlus size={14} className="text-amber-500" />
                      <span>New Folder</span>
                    </button>

                    <button
                      onClick={() => {
                        setShowCreateDropdown(false);
                        setShowCreateModal(true);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <FileText size={14} className="text-blue-600" />
                      <span>New Template</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Row 2: Subtitle Description Paragraph */}
        <p className="text-[11px] sm:text-[11.5px] text-[#8a9096] font-medium -mt-0.5 mb-0">
          Create, upload, manage, and use document templates for rapid creation.
        </p>

        {/* Row 3: Search Bar */}
        <div className="relative w-full">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search folders & templates..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3.5 py-1.5 bg-white border border-gray-200 rounded-full text-xs outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-all shadow-2xs"
          />
        </div>
      </div>

      {/* Breadcrumb Navigation Bar */}
      <div className="flex items-center gap-1.5 mb-6 text-xs text-gray-600 bg-gray-50/80 px-3.5 py-2 rounded-xl border border-gray-200/60 overflow-x-auto no-scrollbar">
        <button
          onClick={() => handleBreadcrumbClick(null)}
          className={`flex items-center gap-1 hover:text-blue-600 transition-colors font-medium cursor-pointer ${
            currentFolderId === null ? "text-blue-600 font-bold" : "text-gray-600"
          }`}
        >
          <Home size={13} />
          <span>Templates Root</span>
        </button>

        {breadcrumbs.map((b) => (
          <React.Fragment key={b.id}>
            <ChevronRight size={12} className="text-gray-400 shrink-0" />
            <button
              onClick={() => handleBreadcrumbClick(b.id)}
              className={`hover:text-blue-600 transition-colors font-medium whitespace-nowrap cursor-pointer ${
                currentFolderId === b.id ? "text-blue-600 font-bold" : "text-gray-600"
              }`}
            >
              {b.name}
            </button>
          </React.Fragment>
        ))}
      </div>

      {/* Main Content Grid (Folders & Templates) */}

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : filteredFolders.length === 0 && filteredTemplates.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center shadow-xs">
          <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <Sparkles size={28} />
          </div>
          <h3 className="text-base font-bold text-gray-800 mb-1">No Folders or Templates Found</h3>
          <p className="text-xs text-gray-500 max-w-sm mx-auto mb-6">
            {searchQuery
              ? "No items match your search query."
              : "Create or upload your first folder/template to get started."}
          </p>
          {canManage && (
            <div className="flex justify-center gap-3">
              <button
                onClick={() => setShowCreateFolderModal(true)}
                className="px-4 py-2 border border-gray-300 rounded-full text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                New Folder
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 bg-blue-600 text-white rounded-full text-xs font-medium hover:bg-blue-700 cursor-pointer shadow-xs"
              >
                Upload Template
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="w-full overflow-x-auto no-scrollbar rounded-[16px] border border-gray-200/80 bg-white shadow-xs mt-2 mb-20 sm:mb-6">
          <table className="w-full text-left border-collapse table-auto">
            <thead>
              <tr className="border-b border-gray-100 text-[10.5px] font-bold uppercase tracking-wider text-[#8a9096]">
                {canManage && (
                  <th className="py-3 pl-3.5 pr-2 w-9 sm:w-10 text-center">
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={isAllSelected}
                        onChange={handleSelectAll}
                        className="w-3.5 h-3.5 rounded-[4px] border border-gray-300 text-blue-600 accent-blue-600 focus:ring-0 focus:outline-none cursor-pointer transition-all duration-150 hover:border-blue-500"
                        title="Select all"
                      />
                    </div>
                  </th>
                )}
                <th
                  className="py-3 px-3 sm:px-4 text-left cursor-pointer hover:bg-slate-50/60 transition-colors select-none"
                  onClick={() => {
                    if (sortField === "name") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("name"); setSortOrder("ascending"); }
                  }}
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#8a9096] whitespace-nowrap">
                    Name
                    {sortField === "name"
                      ? (sortOrder === "ascending" ? <ArrowUp size={11} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={11} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={11} strokeWidth={2} className="text-gray-300" />}
                  </span>
                </th>
                <th
                  className="hidden sm:table-cell py-3 px-2.5 w-24 sm:w-28 text-left cursor-pointer hover:bg-slate-50/60 transition-colors select-none whitespace-nowrap"
                  onClick={() => {
                    if (sortField === "type") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("type"); setSortOrder("ascending"); }
                  }}
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#8a9096] whitespace-nowrap">
                    Type
                    {sortField === "type"
                      ? (sortOrder === "ascending" ? <ArrowUp size={11} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={11} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={11} strokeWidth={2} className="text-gray-300" />}
                  </span>
                </th>
                <th
                  className="hidden sm:table-cell py-3 px-2.5 w-28 sm:w-32 text-left cursor-pointer hover:bg-slate-50/60 transition-colors select-none whitespace-nowrap"
                  onClick={() => {
                    if (sortField === "date") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("date"); setSortOrder("ascending"); }
                  }}
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#8a9096] whitespace-nowrap">
                    Last Modified
                    {sortField === "date"
                      ? (sortOrder === "ascending" ? <ArrowUp size={11} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={11} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={11} strokeWidth={2} className="text-gray-300" />}
                  </span>
                </th>
                <th className="hidden sm:table-cell py-3 px-2.5 w-32 sm:w-36 text-left whitespace-nowrap">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#8a9096] whitespace-nowrap">
                    <Shield size={11} className="text-[#1a73e8]" />
                    Approval Policy
                  </span>
                </th>
                <th className="py-3 px-3 sm:px-4 w-24 sm:w-28 text-right whitespace-nowrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8a9096] whitespace-nowrap">
                    Actions
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {combinedItems.map((item) => {
                if (item.isFolder) {
                  const folder = item;
                  const isSelected = selectedFolderIds.includes(folder.id);
                  return (
                    <tr
                      key={`folder-${folder.id}`}
                      onClick={() => handleOpenFolder(folder)}
                      className={`group hover:bg-slate-50/80 cursor-pointer transition-colors duration-150 ${isSelected ? "bg-blue-50/40" : ""}`}
                    >
                      {canManage && (
                        <td className="py-2.5 sm:py-3.5 pl-3.5 pr-2 w-9 sm:w-10 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                e.stopPropagation();
                                toggleFolderSelect(folder.id);
                              }}
                              className="w-3.5 h-3.5 rounded-[4px] border border-gray-300 text-blue-600 accent-blue-600 focus:ring-0 focus:outline-none cursor-pointer transition-all duration-150 hover:border-blue-500"
                            />
                          </div>
                        </td>
                      )}
                      {/* Name Column */}
                      <td className="py-2.5 sm:py-3.5 px-3 sm:px-4">
                        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-500 shrink-0 group-hover:scale-105 transition-transform">
                            <Folder size={16} className="sm:w-[18px] sm:h-[18px]" fill="#fef3c7" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h4
                              className="text-xs font-semibold text-gray-800 truncate group-hover:text-blue-600 transition-colors"
                              title={folder.name}
                            >
                              {folder.name}
                            </h4>
                          </div>
                        </div>
                      </td>

                      {/* Type Column */}
                      <td className="hidden sm:table-cell py-3.5 px-2.5 text-xs w-24 sm:w-28 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10.5px] text-gray-400 font-medium">
                            {folder.is_system ? "System Folder" : "Custom Folder"}
                          </span>
                        </div>
                      </td>


                      {/* Date Column */}
                      <td className="hidden sm:table-cell py-3.5 px-2.5 text-xs text-gray-500 font-medium w-28 sm:w-32 whitespace-nowrap">
                        {formatDate(folder.updated_at || folder.created_at)}
                      </td>

                      {/* Policy Column */}
                      <td className="hidden sm:table-cell py-3.5 px-2.5 text-xs w-32 sm:w-36 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {folder.policy ? (
                          <button
                            type="button"
                            onClick={() => setDetailsModalItem(folder)}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-blue-50 text-[#1a73e8] border border-blue-200 cursor-pointer hover:bg-blue-100 hover:border-blue-300 transition-all shadow-xs"
                            title={`Folder Policy: ${folder.policy.policy_name} (${folder.policy.action_type || 'ALL'}) • Click to view details & review pipeline`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse shrink-0"></span>
                            <span className="truncate max-w-[105px]">{folder.policy.policy_name}</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-gray-300 font-normal italic select-none pl-1">—</span>
                        )}
                      </td>

                      {/* Actions Column */}
                      <td className="py-2.5 sm:py-3.5 px-3 sm:px-4 w-24 sm:w-28 text-right whitespace-nowrap">
                        {/* Mobile View Actions (< sm:) */}
                        <div className="flex sm:hidden items-center justify-end gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailsModalItem(folder);
                            }}
                            className="p-1 text-gray-500 hover:text-[#1a73e8] hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
                            title="View Details & Policy"
                          >
                            <Eye size={15} />
                          </button>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenFolder(folder);
                            }}
                            className="p-1 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
                            title="Open Folder"
                          >
                            <FolderOpen size={15} className="text-amber-500" />
                          </button>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const estimatedHeight = 135;
                              const estimatedWidth = 140;
                              const wouldOverflow = rect.bottom + estimatedHeight > window.innerHeight - 10;
                              const top = wouldOverflow
                                ? Math.max(10, rect.top - estimatedHeight - 4)
                                : rect.bottom + 4;
                              const left = Math.max(10, Math.min(rect.right - estimatedWidth, window.innerWidth - estimatedWidth - 10));

                              setMenuPos({ top, left });
                              setOpenMenuId(openMenuId === `folder-${folder.id}` ? null : `folder-${folder.id}`);
                            }}
                            className="p-1 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg cursor-pointer transition-colors"
                            title="More Actions"
                          >
                            <MoreVertical size={15} />
                          </button>
                        </div>

                        {/* Desktop View Actions (>= sm:) */}
                        <div className="hidden sm:flex items-center justify-end gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailsModalItem(folder);
                            }}
                            className="p-1.5 text-gray-400 hover:text-[#1a73e8] hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
                            title="View Folder Details & Policy"
                          >
                            <Eye size={13} />
                          </button>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenFolder(folder);
                            }}
                            className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
                            title="Open Folder"
                          >
                            <ChevronRight size={15} />
                          </button>

                          {/* Delete Folder */}
                          {canManage && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setTargetItem({ id: folder.id, name: folder.name, type: "folder" });
                                setShowDeleteModal(true);
                              }}
                              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                              title="Delete Folder"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                } else {
                  const template = item;
                  const ext = getExt(template.filename);
                  const isProcessing = actionLoadingId === template.id;
                  const isSelected = selectedTemplateIds.includes(template.id);

                  return (
                    <tr
                      key={`template-${template.id}`}
                      onClick={() => setPreviewTemplate(template)}
                      className={`group hover:bg-slate-50/80 cursor-pointer transition-colors duration-150 ${isSelected ? "bg-blue-50/40" : ""}`}
                    >
                      {canManage && (
                        <td className="py-2.5 sm:py-3.5 pl-3.5 pr-2 w-9 sm:w-10 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                e.stopPropagation();
                                toggleTemplateSelect(template.id);
                              }}
                              className="w-3.5 h-3.5 rounded-[4px] border border-gray-300 text-blue-600 accent-blue-600 focus:ring-0 focus:outline-none cursor-pointer transition-all duration-150 hover:border-blue-500"
                            />
                          </div>
                        </td>
                      )}
                      {/* Name Column */}
                      <td className="py-2.5 sm:py-3.5 px-3 sm:px-4">
                        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                          <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg border flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform ${getIconWrapperClass(template.filename)}`}>
                            {renderCardIcon(template.filename)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h4
                              className="text-xs font-semibold text-gray-800 truncate group-hover:text-blue-600 transition-colors"
                              title={template.filename}
                            >
                              {template.name || template.filename}
                            </h4>
                            <p className="text-[10px] sm:text-[10.5px] text-gray-400 font-medium truncate">
                              {template.filename}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* Type / Category Column */}
                      <td className="hidden sm:table-cell py-3.5 px-2.5 text-xs w-24 sm:w-28 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10.5px] text-gray-400 font-medium">
                            {template.is_system ? "System" : "Custom"}
                          </span>
                          <span className={`text-[9.5px] font-bold tracking-wider uppercase border px-2 py-0.5 rounded-full ${getTypeBadgeClass(template.filename)}`}>
                            {ext}
                          </span>
                        </div>
                      </td>


                      {/* Date Column */}
                      <td className="hidden sm:table-cell py-3.5 px-2.5 text-xs text-gray-500 font-medium w-28 sm:w-32 whitespace-nowrap">
                        {formatDate(template.updated_at || template.created_at)}
                      </td>

                      {/* Policy Column */}
                      <td className="hidden sm:table-cell py-3.5 px-2.5 text-xs w-32 sm:w-36 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {template.policy ? (
                          <button
                            type="button"
                            onClick={() => setDetailsModalItem(template)}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold cursor-pointer transition-all shadow-xs bg-blue-50 text-[#1a73e8] border border-blue-200 hover:bg-blue-100 hover:border-blue-300"
                            title={`${template.policy.policy_name} (${template.policy.action_type || 'USE'}) • ${template.policy.inherited ? 'Inherited from folder policy' : 'Direct template policy'} • Click to view details & pipeline`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${template.policy.inherited ? 'bg-blue-400' : 'bg-blue-600 animate-pulse'}`}></span>
                            <span className="truncate max-w-[95px]">{template.policy.policy_name}</span>
                            {template.policy.inherited && (
                              <span className="text-[9px] font-medium text-blue-600/80 bg-blue-100/60 px-1 rounded">(Inherited)</span>
                            )}
                          </button>
                        ) : (
                          <span className="text-[11px] text-gray-300 font-normal italic select-none pl-1">—</span>
                        )}
                      </td>

                      {/* Actions Column */}
                      <td className="py-2.5 sm:py-3.5 px-3 sm:px-4 w-24 sm:w-28 text-right whitespace-nowrap">
                        {/* Mobile View Actions (< sm:) */}
                        <div className="flex sm:hidden items-center justify-end gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {/* Use Button */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleUseTemplate(template);
                            }}
                            disabled={isProcessing}
                            className="flex items-center gap-1 bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-all disabled:opacity-50"
                            title="Use Template"
                          >
                            {isProcessing ? (
                              <div className="w-2.5 h-2.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <Play size={9} strokeWidth={2.5} className="fill-current" />
                            )}
                            <span>Use</span>
                          </button>

                          {/* Eye button for details */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailsModalItem(template);
                            }}
                            className="p-1 text-gray-500 hover:text-[#1a73e8] hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
                            title="View Template & Policy Details"
                          >
                            <Eye size={15} />
                          </button>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const estimatedHeight = 155;
                              const estimatedWidth = 140;
                              const wouldOverflow = rect.bottom + estimatedHeight > window.innerHeight - 10;
                              const top = wouldOverflow
                                ? Math.max(10, rect.top - estimatedHeight - 4)
                                : rect.bottom + 4;
                              const left = Math.max(10, Math.min(rect.right - estimatedWidth, window.innerWidth - estimatedWidth - 10));

                              setMenuPos({ top, left });
                              setOpenMenuId(openMenuId === `template-${template.id}` ? null : `template-${template.id}`);
                            }}
                            className="p-1 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg cursor-pointer transition-colors"
                            title="More Actions"
                          >
                            <MoreVertical size={15} />
                          </button>
                        </div>

                        {/* Desktop View Actions (>= sm:) */}
                        <div className="hidden sm:flex items-center justify-end gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity duration-150" onClick={(e) => e.stopPropagation()}>
                          {/* Use Button */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleUseTemplate(template);
                            }}
                            disabled={isProcessing}
                            className="flex items-center gap-1 bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-all duration-150 disabled:opacity-50"
                            title="Use this template"
                          >
                            {isProcessing ? (
                              <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <Play size={11} strokeWidth={2.5} className="fill-current" />
                            )}
                            <span>Use</span>
                          </button>

                          {/* Eye button for Details & Policy */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailsModalItem(template);
                            }}
                            className="p-1.5 text-gray-400 hover:text-[#1a73e8] hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
                            title="View Template & Policy Details"
                          >
                            <Eye size={13} />
                          </button>

                          {/* View Preview Button */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewTemplate(template);
                            }}
                            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg cursor-pointer transition-colors"
                            title="Preview Template Content"
                          >
                            <FileText size={13} />
                          </button>

                          {/* Edit Button (Permitted Users) */}
                          {canManage && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                const win = window.open(`/editor/${template.id}?type=template`, "_blank");
                                if (win) win.opener = null;
                              }}
                              className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
                              title="Edit Template File"
                            >
                              <Edit3 size={13} />
                            </button>
                          )}

                          {/* Delete Button */}
                          {canManage && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setTargetItem({ id: template.id, name: template.name || template.filename, type: "template" });
                                setShowDeleteModal(true);
                              }}
                              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                              title="Delete Template"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                }
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 🔹 Mobile 3-Dots Dropdown Menu */}
      {openMenuId && (
        <div
          ref={mobileMenuRef}
          className="fixed bg-white border border-gray-100 rounded-xl shadow-xl py-1 z-[9999] min-w-[140px] animate-in fade-in duration-100"
          style={{
            top: `${menuPos.top}px`,
            left: `${menuPos.left}px`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {openMenuId.startsWith("folder-") ? (() => {
            const fId = openMenuId.replace("folder-", "");
            const fObj = folders.find((f) => String(f.id) === String(fId));
            if (!fObj) return null;
            return (
              <>
                <button
                  onClick={() => {
                    handleOpenFolder(fObj);
                    setOpenMenuId(null);
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <FolderOpen size={14} className="text-amber-500" />
                  <span>Open</span>
                </button>

                <button
                  onClick={() => {
                    setDetailsModalItem({ ...fObj, type: "folder" });
                    setOpenMenuId(null);
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <FileText size={14} className="text-gray-500" />
                  <span>Details</span>
                </button>

                {canManage && (
                  <>
                    <div className="h-[1px] bg-gray-100 my-0.5" />
                    <button
                      onClick={() => {
                        setTargetItem({ id: fObj.id, name: fObj.name, type: "folder" });
                        setShowDeleteModal(true);
                        setOpenMenuId(null);
                      }}
                      className="w-full text-left px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <Trash2 size={14} className="text-red-500" />
                      <span>Delete</span>
                    </button>
                  </>
                )}
              </>
            );
          })() : openMenuId.startsWith("template-") ? (() => {
            const tId = openMenuId.replace("template-", "");
            const tObj = templates.find((t) => String(t.id) === String(tId));
            if (!tObj) return null;
            return (
              <>
                <button
                  onClick={() => {
                    setPreviewTemplate(tObj);
                    setOpenMenuId(null);
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Eye size={14} className="text-gray-500" />
                  <span>View</span>
                </button>

                <button
                  onClick={() => {
                    handleUseTemplate(tObj);
                    setOpenMenuId(null);
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Play size={14} className="text-blue-600" />
                  <span>Use Template</span>
                </button>

                <button
                  onClick={() => {
                    setDetailsModalItem({ ...tObj, type: "template" });
                    setOpenMenuId(null);
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-blue-50/60 hover:text-blue-600 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <FileText size={14} className="text-gray-500" />
                  <span>Details</span>
                </button>

                {canManage && (
                  <>
                    <div className="h-[1px] bg-gray-100 my-0.5" />
                    <button
                      onClick={() => {
                        setTargetItem({ id: tObj.id, name: tObj.name || tObj.filename, type: "template" });
                        setShowDeleteModal(true);
                        setOpenMenuId(null);
                      }}
                      className="w-full text-left px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <Trash2 size={14} className="text-red-500" />
                      <span>Delete</span>
                    </button>
                  </>
                )}
              </>
            );
          })() : null}
        </div>
      )}


      {/* =========================================================
         CREATE FOLDER MODAL
      ========================================================= */}
      {showCreateFolderModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[10000] p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <FolderPlus size={20} />
                </div>
                <h3 className="text-sm font-bold text-gray-900">Create Template Folder</h3>
              </div>
              <button
                onClick={() => setShowCreateFolderModal(false)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mb-5">
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Folder Name</label>
              <input
                type="text"
                placeholder="e.g., HR, Legal, Marketing..."
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                autoFocus
                onKeyDown={(e) => e.key === "Enter" && handleCreateFolderSubmit()}
                className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all"
              />
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setShowCreateFolderModal(false)}
                className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-full cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateFolderSubmit}
                disabled={creatingFolder}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full cursor-pointer shadow-xs transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {creatingFolder && (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>Create Folder</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
         UPLOAD TEMPLATE MODAL
      ========================================================= */}
      {showUploadModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[10000] p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Upload size={20} />
                </div>
                <h3 className="text-sm font-bold text-gray-900">Upload Template</h3>
              </div>
              <button
                onClick={() => {
                  setShowUploadModal(false);
                  setUploadFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = null;
                }}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mb-4 bg-slate-50 p-3 rounded-xl border border-gray-200/60 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                <div className="w-7 h-7 rounded-lg bg-white border border-gray-100 flex items-center justify-center shrink-0 shadow-2xs">
                  {renderCardIcon(uploadFile?.name, 20)}
                </div>
                <span className="text-xs font-semibold text-gray-800 truncate">{uploadFile?.name}</span>
              </div>
              <span className="text-[10px] text-gray-400 shrink-0">{formatFileSize(uploadFile?.size)}</span>
            </div>

            <div className="mb-5">
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Template Display Name</label>
              <input
                type="text"
                placeholder="Enter template name..."
                value={uploadTemplateName}
                onChange={(e) => setUploadTemplateName(e.target.value)}
                className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all"
              />
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => {
                  setShowUploadModal(false);
                  setUploadFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = null;
                }}
                className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-full cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleUploadSubmit}
                disabled={uploading}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full cursor-pointer shadow-xs transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {uploading && (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>Save Template</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
         CREATE TEMPLATE MODAL
      ========================================================= */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[10000] p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-lg shadow-2xl border border-gray-100 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Plus size={20} strokeWidth={2.5} />
                </div>
                <h3 className="text-sm font-bold text-gray-900">Create New Template</h3>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-gray-600 mb-2">Select Document Type</label>
              <div className="grid grid-cols-2 gap-2.5">
                {templateTypesList.map((item) => {
                  const selected = createType === item.id;

                  return (
                    <div
                      key={item.id}
                      onClick={() => setCreateType(item.id)}
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                        selected
                          ? "border-blue-600 bg-blue-50/50 shadow-xs ring-1 ring-blue-500/20"
                          : "border-gray-200 hover:border-gray-300 bg-white"
                      }`}
                    >
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-white border border-gray-100 shadow-2xs">
                        <img src={item.iconImg} alt={item.label} className="w-5 h-5 object-contain" />
                      </div>
                      <span className="text-xs font-semibold text-gray-800">{item.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mb-5">
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Template Name</label>
              <input
                type="text"
                placeholder="Enter template name..."
                value={createTemplateName}
                onChange={(e) => setCreateTemplateName(e.target.value)}
                autoFocus
                className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-xs outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-all"
              />
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-full cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateSubmit}
                disabled={creating}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full cursor-pointer shadow-xs transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {creating && (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>Create & Open</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
         DELETE CONFIRMATION MODAL
      ========================================================= */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[10000] p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl border border-gray-100 text-center animate-in fade-in zoom-in duration-150">
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <AlertCircle size={24} />
            </div>
            <h3 className="text-sm font-bold text-gray-900 mb-1">
              Delete {targetItem?.type === "folder" ? "Folder" : "Template"}?
            </h3>
            <p className="text-xs text-gray-500 mb-5">
              Are you sure you want to delete <span className="font-semibold text-gray-800">"{targetItem?.name}"</span>?
              {targetItem?.type === "folder" && " All items inside will also be removed."}
            </p>

            <div className="flex justify-center gap-2.5">
              <button
                onClick={() => {
                  setShowDeleteModal(false);
                  setTargetItem(null);
                }}
                className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-full cursor-pointer transition-colors"
              >
                Cancel
              </button>

              <button
                onClick={handleDeleteConfirm}
                disabled={deleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-full cursor-pointer shadow-xs transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {deleting && (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
         BULK DELETE CONFIRMATION MODAL
      ========================================================= */}
      {showBulkDeleteModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[10000] p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl border border-gray-100 text-center animate-in fade-in zoom-in duration-150">
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Trash2 size={24} />
            </div>
            <h3 className="text-sm font-bold text-gray-900 mb-1">
              Delete {totalSelected} Selected Item{totalSelected > 1 ? "s" : ""}?
            </h3>
            <p className="text-xs text-gray-500 mb-5 leading-relaxed">
              Are you sure you want to permanently delete{" "}
              <span className="font-semibold text-gray-800">
                {selectedFolderIds.length > 0 && `${selectedFolderIds.length} folder${selectedFolderIds.length > 1 ? "s" : ""}`}
                {selectedFolderIds.length > 0 && selectedTemplateIds.length > 0 && " and "}
                {selectedTemplateIds.length > 0 && `${selectedTemplateIds.length} template${selectedTemplateIds.length > 1 ? "s" : ""}`}
              </span>?
              {selectedFolderIds.length > 0 && " All contents inside the selected folders will also be removed."}
            </p>

            <div className="flex justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowBulkDeleteModal(false)}
                disabled={bulkDeleting}
                className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-full cursor-pointer transition-colors"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleBulkDeleteConfirm}
                disabled={bulkDeleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-full cursor-pointer shadow-xs transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {bulkDeleting && (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>Delete All Selected</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
         USE TEMPLATE MODAL (CUSTOM DOCUMENT NAME)
      ========================================================= */}
      {showUseModal && useTemplateTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[10000] p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                  <Play size={18} className="fill-current" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-gray-900">Create Document from Template</h3>
                  <p className="text-[11px] text-gray-500">Specify the file name for your new document</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowUseModal(false);
                  setUseTemplateTarget(null);
                }}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Template Info Card */}
            <div className="flex items-center gap-3 bg-slate-50 border border-slate-100 rounded-2xl p-3 mb-4">
              <div className="w-9 h-9 rounded-xl bg-white border border-gray-200/80 flex items-center justify-center shrink-0">
                {renderCardIcon(useTemplateTarget.filename, 20)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-gray-800 truncate">
                  {useTemplateTarget.name || useTemplateTarget.filename}
                </p>
                <p className="text-[10.5px] text-gray-400 font-mono mt-0.5">
                  Base template • .{getExt(useTemplateTarget.filename)}
                </p>
              </div>
            </div>

            <form onSubmit={handleConfirmUseTemplate}>
              <div className="mb-5 text-left">
                <label className="block text-[11px] font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                  New Document Name
                </label>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    value={customDocName}
                    onChange={(e) => setCustomDocName(e.target.value)}
                    placeholder="Enter document name"
                    autoFocus
                    required
                    className="w-full pl-3 pr-16 py-2.5 text-xs text-gray-800 bg-white border border-gray-200 rounded-xl focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all shadow-2xs font-medium"
                  />
                  <span className="absolute right-3 px-1.5 py-0.5 bg-gray-100 text-gray-500 rounded text-[10.5px] font-mono font-medium pointer-events-none">
                    .{getExt(useTemplateTarget.filename)}
                  </span>
                </div>
                <p className="text-[10.5px] text-gray-400 mt-1.5">
                  This document will be saved in your documents with this name when edited in OnlyOffice.
                </p>
              </div>

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowUseModal(false);
                    setUseTemplateTarget(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-full cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full cursor-pointer shadow-xs transition-all flex items-center gap-1.5"
                >
                  <Play size={12} strokeWidth={2.5} className="fill-current" />
                  <span>Create & Open Editor</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Standalone Template Viewer Overlay Modal */}
      {previewTemplate && (
        <TemplateViewer
          templateId={previewTemplate.id}
          onClose={() => setPreviewTemplate(null)}
          onUseTemplate={() => {
            const target = previewTemplate;
            setPreviewTemplate(null);
            handleUseTemplate(target);
          }}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {/* =========================================================
         TEMPLATE & POLICY DETAILS MODAL
      ========================================================= */}
      {(detailsModalItem || policyModalItem) && (() => {
        const item = detailsModalItem || policyModalItem;
        const isFolder = item.isFolder || item.type === "folder";
        const hasPolicy = Boolean(item.policy);
        const policy = item.policy;

        const closeModal = () => {
          setDetailsModalItem(null);
          setPolicyModalItem(null);
        };

        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[10000] p-4">
            <div className="bg-white rounded-3xl w-full max-w-2xl sm:max-w-3xl max-h-[90vh] shadow-2xl border border-gray-100 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              {/* Header */}
              <div className="flex items-center justify-between p-5 sm:p-6 border-b border-gray-100 shrink-0 bg-white">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-2xs ${isFolder ? "bg-amber-50 text-amber-500 border border-amber-100" : "bg-blue-50 text-[#1a73e8] border border-blue-100"}`}>
                    {isFolder ? <Folder size={22} fill="#fef3c7" /> : <FileText size={22} />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold text-gray-900 m-0 leading-tight truncate" title={item.name || item.filename}>
                      {item.name || item.filename}
                    </h3>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[11px] font-semibold text-gray-400">
                        {isFolder ? "Folder Details & Governance" : "Template Details & Governance"}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 uppercase">
                        {item.is_system ? "System" : "Custom"}
                      </span>
                      {!isFolder && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase border ${getTypeBadgeClass(item.filename)}`}>
                          {getExt(item.filename)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  className="p-2 text-gray-400 hover:text-gray-700 hover:bg-slate-100 rounded-xl cursor-pointer bg-transparent border-none transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Scrollable Content */}
              <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
                {/* Section 1: Item Information */}
                <div>
                  <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2.5">
                    {isFolder ? "Folder Information" : "Template File Information"}
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50/80 p-4 rounded-2xl border border-slate-100 text-xs">
                    <div className="col-span-2">
                      <span className="text-gray-400 block text-[10.5px]">Item Name</span>
                      <span className="font-semibold text-gray-900 break-words">{item.name || item.filename}</span>
                    </div>
                    {!isFolder && (
                      <div className="col-span-2 sm:col-span-2">
                        <span className="text-gray-400 block text-[10.5px]">Original Filename</span>
                        <span className="font-medium text-gray-800 break-words">{item.filename}</span>
                      </div>
                    )}
                    <div>
                      <span className="text-gray-400 block text-[10.5px]">Size</span>
                      <span className="font-semibold text-gray-900">{formatFileSize(item.size || item.folder_size || 0)}</span>
                    </div>
                    <div>
                      <span className="text-gray-400 block text-[10.5px]">Classification</span>
                      <span className="font-medium text-gray-800">
                        {item.is_system ? (isFolder ? "System Folder" : "System Template") : (isFolder ? "Custom Folder" : "Custom Template")}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 block text-[10.5px]">Created Date</span>
                      <span className="font-medium text-gray-800">{formatDate(item.created_at) || "—"}</span>
                    </div>
                    <div>
                      <span className="text-gray-400 block text-[10.5px]">Last Modified</span>
                      <span className="font-medium text-gray-800">{formatDate(item.updated_at || item.created_at) || "—"}</span>
                    </div>
                    <div className="col-span-2 sm:col-span-4 pt-2.5 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-1">
                      <span className="text-gray-400 text-[11px]">Author / Created By:</span>
                      <span className="text-gray-800 text-[11.5px]">
                        {item.created_by_name ? (
                          <>
                            <span className="font-bold text-gray-900">{item.created_by_name}</span>
                            {item.created_by_email && (
                              <span className="text-[#1a73e8] font-medium ml-1.5 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                                {item.created_by_email}
                              </span>
                            )}
                          </>
                        ) : item.is_system ? "System Default" : "Administrator"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Section 2: Approval Policy & Governance */}
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                      Approval Policy & Review Hierarchy
                    </span>
                    {hasPolicy ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1a73e8] bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></span>
                        Active Policy Attached
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-gray-400 bg-gray-100 px-2.5 py-0.5 rounded-full">
                        No Policy Attached
                      </span>
                    )}
                  </div>

                  {hasPolicy ? (
                    <div className="space-y-3.5">
                      {/* Policy Summary Card */}
                      <div className="bg-blue-50/50 p-4 rounded-2xl border border-blue-100 text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-2">
                            <div className="flex justify-between items-center pr-2">
                              <span className="text-gray-500 font-medium">Policy Name:</span>
                              <span className="font-bold text-gray-900">{policy.policy_name}</span>
                            </div>
                            <div className="flex justify-between items-center pr-2">
                              <span className="text-gray-500 font-medium">Monitored Action:</span>
                              <span className="font-semibold text-[#1a73e8] bg-blue-100/70 border border-blue-200 px-2.5 py-0.5 rounded text-[11px]">
                                {policy.action_type || "USE"}
                              </span>
                            </div>
                            <div className="flex justify-between items-center pr-2">
                              <span className="text-gray-500 font-medium">Policy Scope:</span>
                              <span className="font-semibold text-gray-800">{policy.scope_code || "GLOBAL"}</span>
                            </div>
                          </div>

                          <div className="space-y-2 sm:border-l sm:border-blue-100 sm:pl-4">
                            <div className="flex justify-between items-center">
                              <span className="text-gray-500 font-medium">Coverage:</span>
                              <span className="font-medium">
                                {policy.inherited ? (
                                  <span className="text-blue-600 font-semibold">Inherited from parent folder</span>
                                ) : (
                                  <span className="text-[#1a73e8] font-semibold">Directly applied to this item</span>
                                )}
                              </span>
                            </div>
                            {policy.creator_name && (
                              <div className="flex justify-between items-center">
                                <span className="text-gray-500 font-medium">Configured By:</span>
                                <span className="text-gray-800 font-semibold">{policy.creator_name}</span>
                              </div>
                            )}
                            {policy.created_at && (
                              <div className="flex justify-between items-center">
                                <span className="text-gray-500 font-medium">Created On:</span>
                                <span className="font-medium text-gray-700">{formatDate(policy.created_at)}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Approval Review Stages */}
                      <div>
                        <span className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2">
                          Review Hierarchy ({Array.isArray(policy.approval_levels) ? policy.approval_levels.length : 1} Stage{Array.isArray(policy.approval_levels) && policy.approval_levels.length > 1 ? "s" : ""})
                        </span>
                        <div className="flex flex-col gap-2.5 max-h-56 overflow-y-auto pr-1">
                          {Array.isArray(policy.approval_levels) && policy.approval_levels.length > 0 ? (
                            policy.approval_levels.map((lvl, idx) => (
                              <div key={idx} className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs shadow-2xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2.5">
                                    <span className="w-6 h-6 rounded-full bg-[#1a73e8] text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                                      {idx + 1}
                                    </span>
                                    <span className="font-bold text-gray-900 text-xs sm:text-[13px]">{lvl.level_name || `Stage ${idx + 1}: Review`}</span>
                                  </div>
                                  {lvl.escalation_after_hours && (
                                    <span className="text-[10.5px] font-semibold text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                                      ⏱️ {lvl.escalation_after_hours}h SLA
                                    </span>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px] text-gray-600 pl-8 pt-1 border-t border-slate-100">
                                  <div>
                                    <span className="text-gray-400 block text-[10.5px]">Approver:</span>
                                    <span className="font-semibold text-gray-800">
                                      {lvl.approver_name ? (
                                        <>
                                          <span>{lvl.approver_name}</span>
                                          {lvl.approver_email && (
                                            <span className="text-gray-500 font-normal ml-1">({lvl.approver_email})</span>
                                          )}
                                        </>
                                      ) : lvl.approver_role_name ? (
                                        `Role: ${lvl.approver_role_name}`
                                      ) : lvl.approver_type === "MANAGER_OF_REQUESTER" ? (
                                        "Requester's Direct Manager"
                                      ) : lvl.approver_type === "TEAM_LEAD" ? (
                                        "Requester's Team Lead"
                                      ) : lvl.approver_type === "MANAGER_OF_MANAGER" ? (
                                        "Skip-Level Manager"
                                      ) : (
                                        lvl.approver_type || "Designated Approver"
                                      )}
                                    </span>
                                  </div>

                                  {lvl.escalate_user_name && (
                                    <div>
                                      <span className="text-gray-400 block text-[10.5px]">Auto-Escalate Backup:</span>
                                      <span className="font-medium text-gray-800">
                                        {lvl.escalate_user_name}
                                        {lvl.escalate_user_email && <span className="text-gray-400 ml-1">({lvl.escalate_user_email})</span>}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))
                          ) : (
                            <div className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs text-gray-600">
                              Standard designated reviewer
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-slate-50/90 p-4 rounded-2xl border border-slate-100 flex items-center gap-3.5 text-xs">
                      <div className="w-10 h-10 rounded-xl bg-blue-50/80 text-[#1a73e8] border border-blue-100 flex items-center justify-center shrink-0">
                        <Shield size={20} />
                      </div>
                      <div>
                        <p className="font-bold text-gray-800 text-xs sm:text-sm m-0">No Approval Policy Required</p>
                        <p className="text-[11.5px] text-gray-500 m-0 mt-0.5">This template/folder does not require approvals. Actions can be performed directly without restrictions.</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between p-4 sm:p-5 border-t border-gray-100 shrink-0 bg-slate-50/70">
                <span className="text-[11px] text-gray-400">
                  {isFolder ? `Folder ID: #${item.id}` : `Template ID: #${item.id}`}
                </span>

                <div className="flex items-center gap-2">
                  {!isFolder && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const target = item;
                          closeModal();
                          setPreviewTemplate(target);
                        }}
                        className="px-4 py-2 bg-white hover:bg-slate-100 text-gray-700 border border-gray-200 text-xs font-semibold rounded-xl cursor-pointer transition-colors flex items-center gap-1.5 shadow-2xs"
                      >
                        <FileText size={13} />
                        <span>Preview</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const target = item;
                          closeModal();
                          handleUseTemplate(target);
                        }}
                        className="px-4 py-2 bg-blue-50 hover:bg-blue-100 text-[#1a73e8] border border-blue-200 text-xs font-semibold rounded-xl cursor-pointer transition-colors flex items-center gap-1.5 shadow-2xs"
                      >
                        <Play size={11} strokeWidth={2.5} className="fill-current" />
                        <span>Use Template</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={closeModal}
                    className="px-5 py-2 bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold rounded-xl cursor-pointer shadow-xs transition-all border-none"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 🔹 Floating Bottom Action Bar for Easy Bulk Actions without scrolling back up */}
      {canManage && totalSelected > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#1e293b]/95 text-white backdrop-blur-md px-4 sm:px-5 py-2 sm:py-2.5 rounded-full shadow-2xl border border-slate-700/80 flex items-center gap-3 sm:gap-4 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
            <span className="text-xs font-semibold text-white whitespace-nowrap">
              {totalSelected} item{totalSelected > 1 ? "s" : ""} selected
            </span>
            <span className="hidden sm:inline text-[11px] text-slate-400 font-medium">
              ({selectedFolderIds.length} folder{selectedFolderIds.length !== 1 ? "s" : ""}, {selectedTemplateIds.length} template{selectedTemplateIds.length !== 1 ? "s" : ""})
            </span>
          </div>

          <div className="h-4 w-px bg-slate-700" />

          <button
            type="button"
            onClick={() => {
              setSelectedFolderIds([]);
              setSelectedTemplateIds([]);
            }}
            className="text-xs font-medium text-slate-300 hover:text-white px-2.5 py-1 rounded-full hover:bg-white/10 transition cursor-pointer"
          >
            Clear
          </button>

          <button
            type="button"
            onClick={() => setShowBulkDeleteModal(true)}
            className="inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold px-3.5 py-1.5 rounded-full shadow-md hover:shadow-lg transition cursor-pointer active:scale-95"
          >
            <Trash2 size={13} />
            <span>Delete Selected ({totalSelected})</span>
          </button>
        </div>
      )}
    </div>
  );
}

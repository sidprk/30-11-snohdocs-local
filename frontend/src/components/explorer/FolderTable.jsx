import React, { useMemo, useState, useRef, useEffect } from "react";
import {
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  SlidersHorizontal,
  RotateCcw,
  ChevronUp,
  ChevronDown,
  X,
  Search,
  Check,
} from "lucide-react";
import File from "../file/File";
import { computeFolderSizes } from "../../utils/folderSizeHelper";

const STORAGE_KEY = "snohdocs_table_columns_config";

const COLUMN_META = {
  name: { label: "Name", required: true, description: "File or folder name", defaultVisible: true },
  date: { label: "Date Modified", required: false, description: "Creation or upload timestamp", defaultVisible: true },
  size: { label: "Size", required: false, description: "File size in bytes/KB/MB", defaultVisible: true },
  owner: { label: "Owner / Uploader", required: false, description: "Uploaded or created by user", defaultVisible: true },
  file_type: { label: "File Type", required: false, description: "Extension format (PDF, Word, Excel, CSV, etc.)", defaultVisible: false },
  version: { label: "Version", required: false, description: "Document revision number (v1.0, etc.)", defaultVisible: false },
  status: { label: "Status", required: false, description: "Document status (Active, Draft, etc.)", defaultVisible: false },
  updated_at: { label: "Last Updated", required: false, description: "Last modified date and time", defaultVisible: false },
  summary: { label: "AI Summary", required: false, description: "AI document content summary", defaultVisible: false },
  doc_id: { label: "Document ID", required: false, description: "Unique database document ID", defaultVisible: false },
  folder_path: { label: "Folder Path", required: false, description: "Directory location path", defaultVisible: false },
  mimetype: { label: "MIME Type", required: false, description: "Full MIME content type", defaultVisible: false },
  alert_date: { label: "Expiry / Alert Date", required: false, description: "Document expiration or review reminder", defaultVisible: false },
};

const DEFAULT_CONFIG = {
  widths: {
    checkbox: 52,
    name: 320,
    date: 180,
    size: 110,
    owner: 150,
    file_type: 110,
    version: 90,
    status: 120,
    updated_at: 170,
    summary: 220,
    doc_id: 100,
    folder_path: 160,
    mimetype: 150,
    alert_date: 160,
    actions: 100,
  },
  visibility: {
    name: true,
    date: true,
    size: true,
    owner: true,
    file_type: false,
    version: false,
    status: false,
    updated_at: false,
    summary: false,
    doc_id: false,
    folder_path: false,
    mimetype: false,
    alert_date: false,
  },
  order: [
    "name",
    "date",
    "size",
    "owner",
    "file_type",
    "version",
    "status",
    "updated_at",
    "summary",
    "doc_id",
    "folder_path",
    "mimetype",
    "alert_date",
  ],
};

const MIN_WIDTHS = {
  checkbox: 44,
  name: 160,
  date: 120,
  size: 80,
  owner: 110,
  file_type: 80,
  version: 70,
  status: 90,
  updated_at: 120,
  summary: 140,
  doc_id: 80,
  folder_path: 100,
  mimetype: 100,
  alert_date: 110,
  actions: 80,
};

const FolderTable = ({
  folders,
  filteredFiles,
  currentFolderId,
  filteredFolders,
  groupByType,
  allFiles,
  selectedItems,
  handleCheckboxChange = () => { },
  setSelectedItems,
  setPreviewingFile,
  openMenuId,
  setOpenMenuId,
  handleOpenFolder,
  menuPosition,
  handleShare,
  handleRenameClick,
  handleFolderDownload,
  handleDeleteFolder,
  handleDownload,
  handleDelete,
  handlePreview,
  handleClosePreview,
  setSidebarExplorerMode,
  handleMoveClick,
  sortOrder,
  setSortOrder,
  sortField = "name",
  setSortField,
  handleCopyClick,
  handlePin,
  fetchVersions,
  setShowUploadModal,
  previewingFile,
  handleToggleFavourite,
  handleToggleShortcut,
  onClose,
  onDetailsClick,
  fetchDocuments,
  source,
  axiosInstance,
  RAG_URL,
  API_URL,
  useUpload,
  toast,
  containerStyle,
  containerClassName = "",
  isSuperAdmin = false,
  onFileDrop,
  onSetAlert,
  onRedact,
  onGrantAccess,
  showColumnModal: propShowColModal = null,
  setShowColumnModal: propSetShowColModal = null,
}) => {

  // State for Column Preferences (Widths, Visibility, Order)
  const [columnConfig, setColumnConfig] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const savedOrder = Array.isArray(parsed.order) ? parsed.order : [];
        const completeOrder = [
          ...savedOrder.filter((key) => COLUMN_META[key]),
          ...Object.keys(COLUMN_META).filter((key) => !savedOrder.includes(key)),
        ];
        return {
          widths: { ...DEFAULT_CONFIG.widths, ...(parsed.widths || {}) },
          visibility: { ...DEFAULT_CONFIG.visibility, ...(parsed.visibility || {}) },
          order: completeOrder.length > 0 ? completeOrder : DEFAULT_CONFIG.order,
        };
      }
    } catch (e) {
      console.error("Failed to load table column config from localStorage", e);
    }
    return DEFAULT_CONFIG;
  });

  const columnWidths = columnConfig.widths;
  const columnsVisibility = columnConfig.visibility;
  const columnOrder = columnConfig.order;

  const [internalShowColModal, setInternalShowColModal] = useState(false);
  const showColModal = propShowColModal !== null && propShowColModal !== undefined ? propShowColModal : internalShowColModal;
  const setShowColModal = (val) => {
    if (propSetShowColModal) {
      propSetShowColModal(val);
    } else {
      setInternalShowColModal(val);
    }
  };

  const [searchColQuery, setSearchColQuery] = useState("");
  const [activeResizeCol, setActiveResizeCol] = useState(null);
  const resizingRef = useRef(null);
  const colModalRef = useRef(null);

  // Compute folder sizes recursively across all files and folders
  const allFolderItems = useMemo(() => {
    return folders && folders.length > 0 ? folders : filteredFolders;
  }, [folders, filteredFolders]);

  const allFileItems = useMemo(() => {
    return allFiles && allFiles.length > 0 ? allFiles : filteredFiles;
  }, [allFiles, filteredFiles]);

  const folderSizesMap = useMemo(() => {
    return computeFolderSizes(allFolderItems, allFileItems);
  }, [allFolderItems, allFileItems]);

  // Resize Handler with real-time mouse drag
  const handleResizeStart = (colKey, e) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startWidth = columnWidths[colKey] || DEFAULT_CONFIG.widths[colKey] || 150;
    resizingRef.current = { colKey, startX, startWidth };
    setActiveResizeCol(colKey);

    const handleMouseMove = (moveEvent) => {
      if (!resizingRef.current) return;
      const { colKey, startX, startWidth } = resizingRef.current;
      const deltaX = moveEvent.clientX - startX;
      const minW = MIN_WIDTHS[colKey] || 80;
      const newWidth = Math.max(minW, Math.round(startWidth + deltaX));

      setColumnConfig((prev) => ({
        ...prev,
        widths: {
          ...prev.widths,
          [colKey]: newWidth,
        },
      }));
    };

    const handleMouseUp = () => {
      setColumnConfig((current) => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
        } catch (err) {
          console.error("Failed to save column config to localStorage", err);
        }
        return current;
      });

      resizingRef.current = null;
      setActiveResizeCol(null);
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  // Double click resizer handle to reset specific column
  const handleResetColumnWidth = (colKey, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const defaultW = DEFAULT_CONFIG.widths[colKey] || 150;
    setColumnConfig((prev) => {
      const updated = {
        ...prev,
        widths: {
          ...prev.widths,
          [colKey]: defaultW,
        },
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch (err) { }
      return updated;
    });
  };

  // Toggle Column Visibility
  const handleToggleColumnVisibility = (colKey) => {
    if (colKey === "name") return; // Name cannot be hidden
    setColumnConfig((prev) => {
      const updated = {
        ...prev,
        visibility: {
          ...prev.visibility,
          [colKey]: !prev.visibility[colKey],
        },
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch (err) { }
      return updated;
    });
  };

  // Reorder Column (Move Left/Right)
  const handleMoveColumn = (index, direction) => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= columnOrder.length) return;

    setColumnConfig((prev) => {
      const newOrder = [...prev.order];
      const [moved] = newOrder.splice(index, 1);
      newOrder.splice(targetIndex, 0, moved);
      const updated = {
        ...prev,
        order: newOrder,
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch (err) { }
      return updated;
    });
  };

  // Reset all column preferences to default
  const handleResetAllConfig = () => {
    setColumnConfig(DEFAULT_CONFIG);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_CONFIG));
    } catch (err) { }
    toast?.success?.("Columns reset to default settings.");
  };

  // Select All Columns
  const handleSelectAllColumns = () => {
    setColumnConfig((prev) => {
      const updatedVis = {};
      Object.keys(COLUMN_META).forEach((key) => {
        updatedVis[key] = true;
      });
      const updated = {
        ...prev,
        visibility: updatedVis,
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch (err) { }
      return updated;
    });
  };

  // Deselect Optional Columns (only required stay active)
  const handleDeselectOptionalColumns = () => {
    setColumnConfig((prev) => {
      const updatedVis = {};
      Object.keys(COLUMN_META).forEach((key) => {
        updatedVis[key] = !!COLUMN_META[key].required;
      });
      const updated = {
        ...prev,
        visibility: updatedVis,
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch (err) { }
      return updated;
    });
  };

  // Search filtered column keys
  const filteredColumnKeys = useMemo(() => {
    if (!searchColQuery.trim()) return columnOrder;
    const q = searchColQuery.toLowerCase();
    return columnOrder.filter((key) => {
      const meta = COLUMN_META[key];
      return (
        meta?.label?.toLowerCase().includes(q) ||
        meta?.description?.toLowerCase().includes(q) ||
        key.toLowerCase().includes(q)
      );
    });
  }, [columnOrder, searchColQuery]);

  // Close customize modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && showColModal) {
        setShowColModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showColModal]);

  // Total min-width calculation so table allows smooth horizontal scroll when columns grow
  const totalTableWidth = useMemo(() => {
    let width = (columnWidths.checkbox || 52) + (columnWidths.actions || 100);
    columnOrder.forEach((colKey) => {
      if (columnsVisibility[colKey] !== false) {
        width += (columnWidths[colKey] || DEFAULT_CONFIG.widths[colKey] || 150);
      }
    });
    return width;
  }, [columnWidths, columnsVisibility, columnOrder]);

  const visibleColumnCount = useMemo(() => {
    let count = 2; // Checkbox + Actions
    columnOrder.forEach((k) => {
      if (columnsVisibility[k] !== false) count++;
    });
    return count;
  }, [columnOrder, columnsVisibility]);

  // Column header click handler
  const handleHeaderSort = (field) => {
    if (!setSortField || !setSortOrder) return;
    if (sortField === field) {
      setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
    } else {
      setSortField(field);
      setSortOrder("ascending");
    }
  };

  // Render sort arrow icon for a given column field
  const renderSortIcon = (field) => {
    if (sortField === field) {
      return sortOrder === "ascending"
        ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" />
        : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />;
    }
    return <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />;
  };

  const groupByNameRange = (items) => {
    const groups = {
      "0-9": [],
      "A-H": [],
      "I-P": [],
      "Q-Z": [],
    };
    items.forEach((item) => {
      const char = (item.name || item.filename || "")[0]?.toUpperCase() || "";
      if (/[0-9]/.test(char)) groups["0-9"].push(item);
      else if (/[A-H]/.test(char)) groups["A-H"].push(item);
      else if (/[I-P]/.test(char)) groups["I-P"].push(item);
      else if (/[Q-Z]/.test(char)) groups["Q-Z"].push(item);
    });
    return groups;
  };

  const groupByDate = (items) => {
    const now = new Date();
    const groups = { Today: [], Yesterday: [], "This Week": [], Older: [] };
    items.forEach((item) => {
      const date = new Date(item.updated_at || item.created_at || item.date);
      const diffDays = (now - date) / (1000 * 60 * 60 * 24);
      if (diffDays < 1) groups.Today.push(item);
      else if (diffDays < 2) groups.Yesterday.push(item);
      else if (diffDays < 7) groups["This Week"].push(item);
      else groups.Older.push(item);
    });
    return groups;
  };

  const groupBySizeFn = (items) => {
    const groups = {
      "Folders": [],
      "Tiny (< 10 KB)": [],
      "Small (10 KB - 1 MB)": [],
      "Medium (1 MB - 10 MB)": [],
      "Large (10 MB - 100 MB)": [],
      "Huge (> 100 MB)": [],
    };

    items.forEach((item) => {
      const isFile = !!item.filename;
      if (!isFile) {
        groups["Folders"].push(item);
      } else {
        const bytes = Number(item.size || 0);
        if (bytes < 10 * 1024) {
          groups["Tiny (< 10 KB)"].push(item);
        } else if (bytes < 1024 * 1024) {
          groups["Small (10 KB - 1 MB)"].push(item);
        } else if (bytes < 10 * 1024 * 1024) {
          groups["Medium (1 MB - 10 MB)"].push(item);
        } else if (bytes < 100 * 1024 * 1024) {
          groups["Large (10 MB - 100 MB)"].push(item);
        } else {
          groups["Huge (> 100 MB)"].push(item);
        }
      }
    });

    const cleanGroups = {};
    Object.entries(groups).forEach(([key, val]) => {
      if (val.length > 0) {
        cleanGroups[key] = val;
      }
    });

    return cleanGroups;
  };

  const groupByTypeFn = (items) => {
    const groups = {};

    items.forEach((item) => {
      let type = "";
      if (!item.filename) {
        type = "File Folders";
      }
      else if (item.file_type) {
        type = item.file_type;
      }
      else {
        const name = item.filename.toLowerCase();
        if (name.endsWith(".pdf")) type = "pdf";
        else if (name.match(/\.(doc|docx)$/)) type = "word";
        else if (name.match(/\.(xls|xlsx|csv)$/)) type = "excel";
        else if (name.match(/\.(ppt|pptx)$/)) type = "ppt";
        else if (name.match(/\.(txt|log|md)$/)) type = "text";
        else if (name.match(/\.(jpg|jpeg|png|gif|webp|bmp|svg|tiff)$/)) type = "image";
        else type = "Other";
      }

      if (!groups[type]) groups[type] = [];
      groups[type].push(item);
    });

    return groups;
  };

  const sortItems = (items, order = "asc", field = "name") => {
    return [...items].sort((a, b) => {
      // Pinned items always float to the top
      if (a.is_pinned && !b.is_pinned) return -1;
      if (!a.is_pinned && b.is_pinned) return 1;

      let valA, valB;
      switch (field) {
        case "date":
          valA = new Date(a.updated_at || a.upload_date || a.created_at || a.date || 0).getTime();
          valB = new Date(b.updated_at || b.upload_date || b.created_at || b.date || 0).getTime();
          return order === "asc" ? valA - valB : valB - valA;
        case "updated_at":
          valA = new Date(a.updated_at || a.upload_date || a.created_at || 0).getTime();
          valB = new Date(b.updated_at || b.upload_date || b.created_at || 0).getTime();
          return order === "asc" ? valA - valB : valB - valA;
        case "alert_date":
          valA = a.alert_date ? new Date(a.alert_date).getTime() : 0;
          valB = b.alert_date ? new Date(b.alert_date).getTime() : 0;
          return order === "asc" ? valA - valB : valB - valA;
        case "size":
          valA = Number(a.size !== undefined && a.size !== null ? a.size : (a.folder_size || 0));
          valB = Number(b.size !== undefined && b.size !== null ? b.size : (b.folder_size || 0));
          return order === "asc" ? valA - valB : valB - valA;
        case "owner":
          valA = (a.uploaded_by || a.created_by || a.owner || a.owner_name || "").toLowerCase();
          valB = (b.uploaded_by || b.created_by || b.owner || b.owner_name || "").toLowerCase();
          return order === "asc"
            ? valA.localeCompare(valB)
            : valB.localeCompare(valA);
        case "file_type":
          valA = (a.isFolder || !a.filename ? "folder" : (a.file_type || a.mimetype || "file")).toLowerCase();
          valB = (b.isFolder || !b.filename ? "folder" : (b.file_type || b.mimetype || "file")).toLowerCase();
          return order === "asc"
            ? valA.localeCompare(valB)
            : valB.localeCompare(valA);
        case "version":
          valA = Number(a.version_number !== undefined && a.version_number !== null ? a.version_number : (a.version || 1));
          valB = Number(b.version_number !== undefined && b.version_number !== null ? b.version_number : (b.version || 1));
          return order === "asc" ? valA - valB : valB - valA;
        case "status":
          valA = (a.status || a.file_status || "Active").toLowerCase();
          valB = (b.status || b.file_status || "Active").toLowerCase();
          return order === "asc"
            ? valA.localeCompare(valB)
            : valB.localeCompare(valA);
        case "doc_id":
          valA = Number(a.document_id || a.id || 0);
          valB = Number(b.document_id || b.id || 0);
          return order === "asc" ? valA - valB : valB - valA;
        case "folder_path":
          valA = (a.folder_path || "/").toLowerCase();
          valB = (b.folder_path || "/").toLowerCase();
          return order === "asc"
            ? valA.localeCompare(valB)
            : valB.localeCompare(valA);
        case "mimetype":
          valA = (a.mimetype || (a.isFolder || !a.filename ? "inode/directory" : "")).toLowerCase();
          valB = (b.mimetype || (b.isFolder || !b.filename ? "inode/directory" : "")).toLowerCase();
          return order === "asc"
            ? valA.localeCompare(valB)
            : valB.localeCompare(valA);
        case "summary":
          valA = (a.summary || "").toLowerCase();
          valB = (b.summary || "").toLowerCase();
          return order === "asc"
            ? valA.localeCompare(valB)
            : valB.localeCompare(valA);
        case "name":
        default:
          valA = (a.name || a.filename || "").toLowerCase();
          valB = (b.name || b.filename || "").toLowerCase();
          return order === "asc"
            ? valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' })
            : valB.localeCompare(valA, undefined, { numeric: true, sensitivity: 'base' });
      }
    });
  };

  const groupedData = useMemo(() => {
    const isFolderMatch = (f) => {
      if (currentFolderId === null || currentFolderId === undefined) {
        return f.parent_id === null || f.parent_id === undefined;
      }
      return String(f.parent_id) === String(currentFolderId);
    };
    const isFileMatch = (f) => {
      if (currentFolderId === null || currentFolderId === undefined) {
        return f.folder_id === null || f.folder_id === undefined;
      }
      return String(f.folder_id) === String(currentFolderId);
    };

    const allItems = [
      ...filteredFolders.filter(isFolderMatch).map((f) => ({
        ...f,
        isFolder: true,
        size: folderSizesMap.get(Number(f.id)) || 0,
        folder_size: folderSizesMap.get(Number(f.id)) || 0,
      })),
      ...filteredFiles.filter(isFileMatch).map((f) => ({
        ...f,
        isFolder: false,
      })),
    ];

    const sortGroupItems = (groupObj) => {
      const res = {};
      Object.entries(groupObj).forEach(([k, items]) => {
        res[k] = sortItems(items, sortOrder === "descending" ? "desc" : "asc", sortField);
      });
      return res;
    };

    switch (groupByType) {
      case "name": {
        const nameGroups = sortGroupItems(groupByNameRange(allItems));
        return sortOrder === "descending"
          ? Object.fromEntries(Object.entries(nameGroups).reverse())
          : nameGroups;
      }

      case "date": {
        const dateGroups = sortGroupItems(groupByDate(allItems));
        return sortOrder === "descending"
          ? Object.fromEntries(Object.entries(dateGroups).reverse())
          : dateGroups;
      }

      case "type": {
        const typeGroups = sortGroupItems(groupByTypeFn(allItems));
        const sortedTypes = Object.keys(typeGroups).sort((a, b) =>
          sortOrder === "ascending" ? a.localeCompare(b) : b.localeCompare(a)
        );
        return Object.fromEntries(
          sortedTypes.map((key) => [key, typeGroups[key]])
        );
      }

      case "size": {
        const sizeGroups = sortGroupItems(groupBySizeFn(allItems));
        const sizeOrder = [
          "Folders",
          "Tiny (< 10 KB)",
          "Small (10 KB - 1 MB)",
          "Medium (1 MB - 10 MB)",
          "Large (10 MB - 100 MB)",
          "Huge (> 100 MB)"
        ];
        const activeSizeKeys = sizeOrder.filter(key => sizeGroups[key] !== undefined);
        const sortedSizeKeys = sortOrder === "descending" ? activeSizeKeys.reverse() : activeSizeKeys;
        return Object.fromEntries(
          sortedSizeKeys.map((key) => [key, sizeGroups[key]])
        );
      }

      default:
        return null;
    }
  }, [groupByType, filteredFolders, filteredFiles, currentFolderId, folderSizesMap, sortOrder, sortField]);

  const displayedItems = useMemo(() => {
    const currentFolders = filteredFolders
      .filter((f) => {
        if (currentFolderId === null || currentFolderId === undefined) {
          return f.parent_id === null || f.parent_id === undefined;
        }
        return String(f.parent_id) === String(currentFolderId);
      })
      .map((f) => ({
        ...f,
        isFolder: true,
        size: folderSizesMap.get(Number(f.id)) || 0,
        folder_size: folderSizesMap.get(Number(f.id)) || 0,
      }));

    const currentFiles = filteredFiles
      .filter((f) => {
        if (currentFolderId === null || currentFolderId === undefined) {
          return f.folder_id === null || f.folder_id === undefined || Boolean(f.is_granted_access);
        }
        return String(f.folder_id) === String(currentFolderId);
      })
      .map((f) => ({
        ...f,
        isFolder: false,
      }));

    // Unified list of folders and files, sorted together ("shuffle" / latest at top)
    const combined = [...currentFolders, ...currentFiles];
    return sortItems(combined, sortOrder === "descending" ? "desc" : "asc", sortField);
  }, [filteredFolders, filteredFiles, currentFolderId, folderSizesMap, sortOrder, sortField]);

  const displayedFolders = useMemo(() => displayedItems.filter((i) => i.isFolder), [displayedItems]);
  const displayedFiles = useMemo(() => displayedItems.filter((i) => !i.isFolder), [displayedItems]);

  const renderFileRow = (item) => {
    const isFolder = item.isFolder !== undefined ? item.isFolder : !item.filename;
    return (
      <File
        key={isFolder ? `folder-${item.id}` : `file-${item.document_id || item.id}`}
        file={{
          ...item,
          isFolder,
        }}
        view="list"
        columnWidths={columnWidths}
        columnsVisibility={columnsVisibility}
        columnOrder={columnOrder}
        onPreview={!isFolder && item.filename ? handlePreview : (f) => handleOpenFolder(f?.id || f)}
        onFolderClick={(f) => handleOpenFolder(f?.id || f)}
        onShare={() =>
          handleShare({
            ...item,
            id: item.document_id || item.id,
            type: isFolder ? "folder" : "file",
            filename: item.filename || item.name,
            name: item.name || item.filename,
            mimetype: item.mimetype || item.file_type || item.mime_type,
            isVersion: false,
            versionNumber: 0
          })
        }
        onDownload={isFolder ? handleFolderDownload : handleDownload}
        onDelete={isFolder ? handleDeleteFolder : handleDelete}
        onCheckboxChange={handleCheckboxChange}
        isSelected={selectedItems.some(
          (sel) =>
            (Number(sel.id) === Number(item.id) || (item.document_id && Number(sel.id) === Number(item.document_id))) &&
            sel.type === (isFolder ? "folder" : "file")
        )}
        openMenuId={openMenuId}
        setOpenMenuId={setOpenMenuId}
        onRename={handleRenameClick}
        onMove={handleMoveClick}
        onCopy={handleCopyClick}
        onPin={handlePin}
        onUploadVersion={(file) => setShowUploadModal({ file })}
        onCheckVersions={(file) => fetchVersions(file)}
        onToggleFavourite={handleToggleFavourite}
        onToggleShortcut={handleToggleShortcut}
        onDetailsClick={onDetailsClick}
        fetchDocuments={fetchDocuments}
        source={source}
        onSetAlert={onSetAlert}
        role={isSuperAdmin ? "Super Admin" : ""}
        axiosInstance={axiosInstance}
        RAG_URL={RAG_URL}
        API_URL={API_URL}
        useUpload={useUpload}
        toast={toast}
        onFileDrop={onFileDrop}
        onRedact={onRedact}
        onGrantAccess={onGrantAccess}
      />
    );
  };

  // Resizer handle for table headers
  const renderResizeHandle = (colKey) => (
    <div
      className={`absolute right-0 top-0 bottom-0 w-3 cursor-col-resize flex items-center justify-center group/resizer z-30 select-none ${activeResizeCol === colKey ? "bg-blue-500/20" : "hover:bg-blue-500/10 active:bg-blue-500/20"
        }`}
      onMouseDown={(e) => handleResizeStart(colKey, e)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => handleResetColumnWidth(colKey, e)}
      title="Drag to resize column (Double-click to reset)"
    >
      <div
        className={`w-[1.5px] transition-all duration-150 ${activeResizeCol === colKey
            ? "h-full bg-blue-600 w-[2px]"
            : "h-3.5 bg-gray-200 group-hover/resizer:bg-blue-500 group-hover/resizer:h-full"
          }`}
      />
    </div>
  );

  // Render individual column header based on key
  const renderHeaderCell = (colKey) => {
    if (columnsVisibility[colKey] === false) return null;

    const meta = COLUMN_META[colKey] || { label: colKey };
    const width = columnWidths[colKey] || DEFAULT_CONFIG.widths[colKey] || 140;

    if (colKey === "name") {
      return (
        <th
          key="name"
          className={`sticky top-0 bg-white z-20 px-2 sm:px-4 py-2 font-bold text-[9.5px] uppercase tracking-widest select-none cursor-pointer hover:bg-slate-50/80 transition-colors relative border-b border-gray-100 ${source === "myfiles" ? "text-[#64748b]" : "text-[#9ba1a6]"
            }`}
          style={{ width: `${width}px` }}
          onClick={() => handleHeaderSort("name")}
        >
          <div className="flex items-center gap-1.5 pr-2">
            <span>NAME</span>
            {renderSortIcon("name")}
          </div>
          {renderResizeHandle("name")}
        </th>
      );
    }

    return (
      <th
        key={colKey}
        className={`sticky top-0 bg-white z-20 hidden sm:table-cell px-3 sm:px-4 py-2 font-bold text-[9.5px] uppercase tracking-widest select-none cursor-pointer hover:bg-slate-50/80 transition-colors whitespace-nowrap relative border-b border-gray-100 ${source === "myfiles" ? "text-[#64748b]" : "text-[#9ba1a6]"
          }`}
        style={{ width: `${width}px` }}
        onClick={() => handleHeaderSort(colKey)}
        title={`Sort by ${meta.label}`}
      >
        <div className="flex items-center gap-1.5 pr-2">
          <span>{meta.label.toUpperCase()}</span>
          {renderSortIcon(colKey)}
        </div>
        {renderResizeHandle(colKey)}
      </th>
    );
  };

  return (
    <div
      className={`flex-1 overflow-y-auto overflow-x-auto min-h-0 border border-gray-100 rounded-[14px] bg-white shadow-sm flex flex-col w-full relative ${containerClassName}`}
      style={containerStyle}
    >
      <table
        className="w-full border-collapse bg-white text-left table-fixed min-w-full"
        style={{ minWidth: `${totalTableWidth}px` }}
      >
        <colgroup>
          <col style={{ width: `${columnWidths.checkbox}px` }} />
          {columnOrder.map((colKey) => {
            if (columnsVisibility[colKey] === false) return null;
            return (
              <col
                key={colKey}
                style={{ width: `${columnWidths[colKey] || DEFAULT_CONFIG.widths[colKey]}px` }}
              />
            );
          })}
          <col style={{ width: `${columnWidths.actions}px` }} />
        </colgroup>

        <thead className="sticky top-0 bg-white z-20 border-b border-gray-200/90 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)]">
          <tr className="h-[40px]">
            {/* Checkbox Header */}
            <th
              className="sticky top-0 bg-white z-20 p-2 sm:p-3 text-center align-middle pl-2 sm:pl-5 shrink-0 border-b border-gray-100"
              style={{ width: `${columnWidths.checkbox}px` }}
            >
              <input
                type="checkbox"
                className="rounded-[3px] border-gray-300 text-blue-600 focus:ring-blue-500 w-[13px] h-[13px] cursor-pointer shadow-sm"
                checked={
                  displayedItems.length > 0 &&
                  displayedItems.every((item) =>
                    selectedItems.some(
                      (sel) =>
                        (Number(sel.id) === Number(item.document_id || item.id) || Number(sel.id) === Number(item.id)) &&
                        sel.type === (item.isFolder || !item.filename ? "folder" : "file")
                    )
                  )
                }
                onChange={(e) => {
                  if (e.target.checked) {
                    const toSelect = displayedItems.map((item) => ({
                      id: Number(item.document_id || item.id),
                      type: item.isFolder || !item.filename ? "folder" : "file",
                      isVersion: false,
                      document_id: item.document_id || item.id
                    }));

                    setSelectedItems((prev) => {
                      const existingKeys = new Set(prev.map(i => `${i.type}-${i.id}`));
                      const newItems = toSelect.filter(i => !existingKeys.has(`${i.type}-${i.id}`));
                      return [...prev, ...newItems];
                    });
                  } else {
                    const displayedKeys = new Set(
                      displayedItems.map((i) => `${i.isFolder || !i.filename ? "folder" : "file"}-${Number(i.document_id || i.id)}`)
                    );
                    setSelectedItems((prev) =>
                      prev.filter((i) => !displayedKeys.has(`${i.type}-${Number(i.id)}`))
                    );
                  }
                }}
              />
            </th>

            {/* Dynamic Headers based on columnOrder */}
            {columnOrder.map(renderHeaderCell)}

            {/* Actions Header with Column Customize Button */}
            <th
              className={`sticky top-0 bg-white z-20 px-2 sm:px-4 py-2 font-bold text-[9.5px] uppercase tracking-widest text-right shrink-0 relative border-b border-gray-100 ${source === "myfiles" ? "text-[#64748b]" : "text-[#9ba1a6]"
                }`}
              style={{ width: `${columnWidths.actions}px` }}
            >
              <div className="flex items-center justify-end gap-1.5">
                <span>ACTIONS</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowColModal((prev) => !prev);
                  }}
                  className={`p-1 rounded transition-colors cursor-pointer border-none ${showColModal
                      ? "bg-blue-50 text-blue-600"
                      : "bg-transparent text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                    }`}
                  title="Customize & Reorder Columns"
                  aria-label="Customize columns"
                >
                  <SlidersHorizontal size={12} />
                </button>
              </div>
            </th>
          </tr>
        </thead>

        <tbody onContextMenu={(e) => e.stopPropagation()} >
          {!groupByType || groupByType === "clear" ? (
            displayedItems.map(renderFileRow)
          ) : (
            Object.entries(groupedData || {}).map(([groupName, items]) => (
              <React.Fragment key={groupName}>
                <tr>
                  <td
                    colSpan={visibleColumnCount}
                    className="bg-blue-50/30 text-[#6a8bce] font-medium text-[11.5px] py-1.5 px-5 border-y border-gray-100/60 capitalize tracking-wide"
                  >
                    {groupName}
                  </td>
                </tr>
                {items.length > 0 ? (
                  items.map(renderFileRow)
                ) : (
                  <tr>
                    <td colSpan={visibleColumnCount} className="p-2.5 text-[#999]">
                      (No items)
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))
          )}
        </tbody>
      </table>

      {/* Modern Customize Columns Modal Dialog */}
      {showColModal && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4 animate-in fade-in duration-150"
          onClick={() => setShowColModal(false)}
        >
          <div
            ref={colModalRef}
            className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-lg flex flex-col max-h-[85vh] overflow-hidden text-left animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-slate-50/60">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-xs">
                  <SlidersHorizontal size={16} />
                </div>
                <div>
                  <h3 className="text-[14px] font-bold text-gray-900 tracking-tight">Customize Table Columns</h3>
                  <p className="text-[11px] text-gray-500">Toggle columns to display and reorder them with the arrows.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowColModal(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors border-none bg-transparent cursor-pointer"
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            {/* Search & Batch Actions Bar */}
            <div className="px-5 py-2.5 border-b border-gray-100 bg-white flex items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchColQuery}
                  onChange={(e) => setSearchColQuery(e.target.value)}
                  placeholder="Search available columns..."
                  className="w-full pl-8 pr-7 py-1.5 text-[11.5px] bg-gray-50/80 border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white transition"
                />
                {searchColQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchColQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 border-none bg-transparent cursor-pointer p-0.5"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleSelectAllColumns}
                  className="px-2.5 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-50 rounded-md transition border-none bg-transparent cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleDeselectOptionalColumns}
                  className="px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-100 rounded-md transition border-none bg-transparent cursor-pointer"
                >
                  Clear Optional
                </button>
              </div>
            </div>

            {/* Columns List */}
            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-1.5 max-h-[380px]">
              {filteredColumnKeys.map((colKey) => {
                const actualIndex = columnOrder.indexOf(colKey);
                const meta = COLUMN_META[colKey] || { label: colKey };
                const isVisible = columnsVisibility[colKey] !== false;

                return (
                  <div
                    key={colKey}
                    className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${isVisible
                        ? "bg-blue-50/30 border-blue-100/90 shadow-xs"
                        : "bg-white border-gray-100 hover:bg-gray-50/80"
                      }`}
                  >
                    <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-0 select-none">
                      <input
                        type="checkbox"
                        checked={isVisible}
                        disabled={meta.required}
                        onChange={() => handleToggleColumnVisibility(colKey)}
                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      />
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[12px] font-semibold text-gray-800 truncate">
                            {meta.label}
                          </span>
                          {meta.required && (
                            <span className="text-[9px] font-bold text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded uppercase">
                              Required
                            </span>
                          )}
                        </div>
                        {meta.description && (
                          <span className="text-[10px] text-gray-400 truncate mt-0.5">
                            {meta.description}
                          </span>
                        )}
                      </div>
                    </label>

                    <div className="flex items-center gap-1 shrink-0 ml-3">
                      <span className="text-[10px] text-gray-400 font-mono mr-1 bg-gray-100 px-1.5 py-0.5 rounded">
                        {columnWidths[colKey] || DEFAULT_CONFIG.widths[colKey]}px
                      </span>
                      <button
                        type="button"
                        disabled={actualIndex <= 0}
                        onClick={() => handleMoveColumn(actualIndex, "up")}
                        className="p-1 text-gray-400 hover:text-blue-600 disabled:opacity-20 disabled:cursor-not-allowed rounded-md hover:bg-gray-100 transition border-none bg-transparent cursor-pointer"
                        title="Move Left (Earlier in table)"
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={actualIndex >= columnOrder.length - 1}
                        onClick={() => handleMoveColumn(actualIndex, "down")}
                        className="p-1 text-gray-400 hover:text-blue-600 disabled:opacity-20 disabled:cursor-not-allowed rounded-md hover:bg-gray-100 transition border-none bg-transparent cursor-pointer"
                        title="Move Right (Later in table)"
                      >
                        <ChevronDown size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer with Hint, Reset & Apply */}
            <div className="px-5 py-3 border-t border-gray-100 bg-slate-50/60 flex items-center justify-between">
              <button
                type="button"
                onClick={handleResetAllConfig}
                className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 hover:text-rose-600 transition px-2 py-1 rounded-lg hover:bg-rose-50/60 border-none bg-transparent cursor-pointer"
              >
                <RotateCcw size={12} />
                <span>Reset to Default</span>
              </button>
              <div className="flex items-center gap-2.5">
                <span className="text-[10.5px] text-gray-400">
                  {columnOrder.filter(k => columnsVisibility[k] !== false).length} of {columnOrder.length} visible
                </span>
                <button
                  type="button"
                  onClick={() => setShowColModal(false)}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-medium text-[12px] rounded-lg shadow-sm transition border-none cursor-pointer"
                >
                  Apply & Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FolderTable;


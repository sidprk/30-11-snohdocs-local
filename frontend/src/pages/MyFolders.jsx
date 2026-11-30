// MyFolders.jsx
import React, { useState, useEffect, useRef } from "react";
import File from "../components/file/File";
import Folder from "../components/folder/Folder";
import ShareModal from "../components/modals/ShareModal";
import RenameModal from "../components/modals/RenameModal";
import TransferModal from "../components/modals/TransferModal";
import MoveModal from "../components/modals/MoveModal";
import CopyModal from "../components/modals/CopyModal";
import ConflictResolverModal from "../components/modals/ConflictResolverModal";
import { FolderSymlink, Copy, Download, Share2, Trash2, X, Check, File as FileIcon, Eye, Upload, ChevronUp, ChevronDown, FileSpreadsheet, FileText, FileImage, FileArchive } from "lucide-react";
import axios from "axios";
import uploadFiles from "../utils/uploadService";
import FolderTable from "../components/explorer/FolderTable";
import FolderGrid from "../components/explorer/FolderGrid";
import FolderHead from "../components/explorer/FolderHead";
import DocumentViewer from "../components/viewer/DocumentViewer";
import UploadConfirmModal from "../components/modals/UploadConfirmModal";
import AlertConfigModal from "../components/modals/AlertConfigModal";
import RedactModal from "../components/modals/RedactModal";
import GrantAccessModal from "../components/modals/GrantAccessModal";
import { useOutletContext } from "react-router-dom";
import { useFolderFilters, flattenMetadata, parseDateRobust } from "../hooks/useFolderFilters";
import useFolderActions from "../hooks/useFolderActions";
import useMarqueeSelection from "../hooks/useMarqueeSelection";
import socket from "../socket";
import { showApprovalToast } from "../utils/approvalToast";
import { showUndoToast, executeLatestUndo, hasActiveUndoAction } from "../utils/undoToast";
import { subscribeDocumentUpdates } from "../utils/documentSync";

const CsvSvgIcon = ({ size = 16, opacity = 1 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ opacity }}>
    <rect x="2" y="2" width="24" height="24" rx="4" fill="#D1FAE5" stroke="#10B981" strokeWidth="1.5" />
    <text x="14" y="18" fontSize="8.5" fontWeight="900" fill="#047857" textAnchor="middle" fontFamily="system-ui, sans-serif">CSV</text>
  </svg>
);

const JsonSvgIcon = ({ size = 16, opacity = 1 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ opacity }}>
    <rect x="2" y="2" width="24" height="24" rx="4" fill="#FEF08A" stroke="#EAB308" strokeWidth="1.5" />
    <text x="14" y="18" fontSize="8.5" fontWeight="900" fill="#A16207" textAnchor="middle" fontFamily="system-ui, sans-serif">JSON</text>
  </svg>
);
const MyFolders = ({ axiosInstance, API_URL, RAG_URL, useUpload, toast }) => {
  const { setShowCreateFolder, showCreateFolder, globalQuery, currentFolderId, setCurrentFolderId, setPreviewFilesInfo, setIsMobileSidebarOpen } = useOutletContext();
  const [documents, setDocuments] = useState({ files: [], folders: [] });
  const [previewingFile, setPreviewingFile] = useState(null);
  const [activeFolder, setActiveFolder] = useState(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [folders, setFolders] = useState([]);
  const [folderPath, setFolderPath] = useState([]);
  const [files, setFiles] = useState([]);
  const [shareItem, setShareItem] = useState({ id: null, type: null });
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState("list"); // "compact" | "list"
  const [showViewOptions, setShowViewOptions] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState(null);
  const [showUploadModal, setShowUploadModal] = useState(null);
  const [selectedItems, setSelectedItems] = useState([]);
  const viewDropdownRef = useRef(null);
  const [allFiles, setAllFiles] = useState([]);
  const [allFolders, setAllFolders] = useState([]);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [history, setHistory] = useState([null]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [selectedFileToMove, setSelectedFileToMove] = useState(null);
  const [targetFolderId, setTargetFolderId] = useState(null);
  const [targetFolderIdForCopy, setTargetFolderIdForCopy] = useState(null);
  const [fileToCopy, setFileToCopy] = useState(null);
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [conflictData, setConflictData] = useState(null);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [selectedFileForAlert, setSelectedFileForAlert] = useState(null);
  const [showRedactModal, setShowRedactModal] = useState(false);
  const [selectedFileForRedact, setSelectedFileForRedact] = useState(null);
  const [activeRedactions, setActiveRedactions] = useState([]);
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [showGrantAccessModal, setShowGrantAccessModal] = useState(false);
  const [selectedFileForAccess, setSelectedFileForAccess] = useState(null);

  const handleGrantAccess = (file) => {
    setSelectedFileForAccess(file);
    setShowGrantAccessModal(true);
  };

  const handleOpenRedact = (fileItem, initialRedactions = null) => {
    const docId = fileItem?.document_id || fileItem?.documentId || fileItem?.id;
    // Clear any stale local cache for this document so modal opens completely clean
    if (docId) {
      try {
        localStorage.removeItem(`snoh_doc_redactions_${docId}`);
        sessionStorage.removeItem(`snoh_doc_redactions_${docId}`);
      } catch (e) { }
    }

    let masks = [];
    if (Array.isArray(initialRedactions)) {
      masks = initialRedactions;
    } else if (fileItem?.redactions && Array.isArray(fileItem.redactions)) {
      masks = fileItem.redactions;
    }

    const targetFile = { ...fileItem, redactions: masks };
    setSelectedFileForRedact(targetFile);
    setActiveRedactions(masks);
    setShowRedactModal(true);
  };

  const handleOpenShareFromRedact = (fileItem, redactionsList = []) => {
    setActiveRedactions(redactionsList || []);
    setShareItem({ ...fileItem, type: "file", redactions: redactionsList });
  };
  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 });
  const [groupByType, setGroupByType] = useState("");
  const [fileTypes, setFileTypes] = useState([]);
  const [showGroupByMenu, setShowGroupByMenu] = useState(false);
  const [selectedGroupLabel, setSelectedGroupLabel] = useState("All");
  const groupByMenuRef = useRef(null);
  const { setUploadProgress, setUploadStatus } = useUpload();
  const [sortOrder, setSortOrder] = useState("ascending"); // default
  const [sortField, setSortField] = useState("name"); // "name" | "date" | "size"
  const [selectedDocType, setSelectedDocType] = useState("All");
  const [folderColor, setFolderColor] = useState("#FFD700");
  const [showMoveMultipleModal, setShowMoveMultipleModal] = useState(false);
  const [showCopyMultipleModal, setShowCopyMultipleModal] = useState(false);
  const [selectedItemsToMove, setSelectedItemsToMove] = useState([]);
  const [selectedItemsToCopy, setSelectedItemsToCopy] = useState([]);
  const [targetFolderIdForMultiple, setTargetFolderIdForMultiple] = useState(null);
  const [copyrightText, setCopyrightText] = useState("");
  const [copyrightLoading, setCopyrightLoading] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [ragSearchQuery, setRagSearchQuery] = useState("");
  const [ragSearchResults, setRagSearchResults] = useState(null); // null means no active search
  const [isRagSearching, setIsRagSearching] = useState(false);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [appliedFromDate, setAppliedFromDate] = useState("");
  const [appliedToDate, setAppliedToDate] = useState("");
  const [dynamicMetadataFields, setDynamicFields] = useState([]);
  const [dynamicFilters, setDynamicFilters] = useState({});
  const [dbFileTypes, setDbFileTypes] = useState([]);
  const [pendingDragDropFiles, setPendingDragDropFiles] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const [sidebarExplorerMode, setSidebarExplorerMode] = useState(false);
  const [sidebarCurrentFolderId, setSidebarCurrentFolderId] = useState(null);
  const [folderHistory, setFolderHistory] = useState([]);
  const [currentHistoryIndex, setCurrentHistoryIndex] = useState(-1);
  const [showAuditSummary, setShowAuditSummary] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [selectedDetailsFile, setSelectedDetailsFile] = useState(null);
  const [detailsData, setDetailsData] = useState(null);
  const [isFileDetailsOpen, setIsFileDetailsOpen] = useState(true);
  const [isHasAccessOpen, setIsHasAccessOpen] = useState(true);
  const [showRemainingEditors, setShowRemainingEditors] = useState(false);
  const [showRemainingViewers, setShowRemainingViewers] = useState(false);

  // Refs to avoid stale closures in socket listener and async logs fetching
  const showAuditSummaryRef = useRef(showAuditSummary);
  const selectedDetailsFileRef = useRef(selectedDetailsFile);
  const filteredFilesRef = useRef([]);
  const filteredFoldersRef = useRef([]);
  const lastAuditQueryKeyRef = useRef("");
  const auditDrawerRef = useRef(null);

  useEffect(() => {
    showAuditSummaryRef.current = showAuditSummary;
  }, [showAuditSummary]);

  useEffect(() => {
    selectedDetailsFileRef.current = selectedDetailsFile;
  }, [selectedDetailsFile]);

  // Hook 1: Filters
  const { filteredFiles, filteredFolders } = useFolderFilters({
    files,
    folders,
    currentFolderId,
    searchQuery,
    globalQuery,
    selectedDocType,
    ragSearchResults,
    appliedFromDate,
    appliedToDate,
    dynamicFilters,
  });

  useEffect(() => {
    filteredFilesRef.current = filteredFiles;
  }, [filteredFiles]);

  useEffect(() => {
    filteredFoldersRef.current = filteredFolders;
  }, [filteredFolders]);

  // Hook 2: Actions
  const {
    handleCreateFolder,
    handleRenameFolder,
    handleRenameClick,
    handlePreview,
    handleClosePreview,
    downloadVersion,
    handleDownload,
    handleToggleFavourite,
    handleToggleShortcut,
    handleDelete,
    handleDeleteFolder,
    handlePin,
    handleFolderDownload,
  } = useFolderActions({
    axiosInstance,
    toast,
    setFiles,
    setAllFiles,
    setFolders,
    setAllFolders,
    fetchDocuments: () => fetchDocuments(),
    fetchFolders: () => fetchFolders(),
    currentFolderId,
    folderColor,
    setFolderColor,
    newFolderName,
    setNewFolderName,
    setShowCreateFolder,
    setSelectedFolder,
    setShowRenameModal,
    setSidebarExplorerMode,
    folderHistory,
    setFolderHistory,
    currentHistoryIndex,
    setCurrentHistoryIndex,
    setPreviewingFile,
    setSelectedItems,
    folders,
  });

  const handleSetAlertClick = (file) => {
    setSelectedFileForAlert(file);
    setShowAlertModal(true);
  };

  useEffect(() => {
    if (previewingFile) {
      setSidebarExplorerMode(true);
    } else {
      setSidebarExplorerMode(false);
      setSidebarCurrentFolderId(null);
      setFolderHistory([]);
      setCurrentHistoryIndex(-1);
    }
  }, [previewingFile]);

  useEffect(() => {
    if (previewingFile && setPreviewFilesInfo) {
      setPreviewFilesInfo({
        previewMode: true,
        files: allFiles,
        folders: allFolders,
        activeFileId: previewingFile.documentId,
        onFileClick: handleSidebarFileClick,
        onRefresh: () => {
          fetchDocuments();
          fetchFolders();
        }
      });
    } else if (setPreviewFilesInfo) {
      setPreviewFilesInfo(null);
    }
    return () => {
      if (setPreviewFilesInfo) {
        setPreviewFilesInfo(null);
      }
    };
  }, [previewingFile, allFiles, allFolders, setPreviewFilesInfo]);

  useEffect(() => {
    setSelectedItems([]);
    if (currentFolderId === null) {
      setFolderPath([]);
      setHistory([null]);
      setHistoryIndex(0);
    }
  }, [currentFolderId]);

  const handleSidebarFileClick = (file) => {
    const isVersion = Boolean(
      file.isVersion === true ||
      file.isVersion === 1 ||
      file.file_type === "version" ||
      (file.document_id && String(file.document_id) !== String(file.id))
    );
    const normalizedFile = {
      documentId: file.document_id || file.id,
      parentDocId: file.document_id || file.id,
      fileName: file.filename,
      versionNum: isVersion ? (file.version_number || 0) : 0,
      isVersion: isVersion,
      source: "myfiles",
    };
    setPreviewingFile(normalizedFile);
    setSidebarExplorerMode(true);
  };

  const handleDragEnter = (e) => {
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
    const isFileDrag = Array.from(e.dataTransfer?.types || []).includes("Files");
    if (!isFileDrag) return;

    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = async (e) => {
    const isFileDrag = Array.from(e.dataTransfer?.types || []).includes("Files");
    if (!isFileDrag) return;

    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounterRef.current = 0;

    const dtFiles = e.dataTransfer?.files;
    if (!dtFiles || dtFiles.length === 0) return;

    setPendingDragDropFiles(dtFiles);
    setShowConfirmModal(true);
  };

  const executeDragDropUpload = async (organizeByMetadata, alertSettings) => {
    if (!pendingDragDropFiles) return;

    try {
      setShowConfirmModal(false);
      setIsUploading(true);
      await uploadFiles(pendingDragDropFiles, currentFolderId, {
        setUploadProgress,
        setUploadStatus,
        onUploadSuccess: fetchDocuments,
        axiosInstance,
        organizeByMetadata,
        alertSettings,
      });
    } catch (err) {
      console.error("Drop upload failed", err);
      toast.error("Upload failed");
    } finally {
      setIsUploading(false);
      setPendingDragDropFiles(null);
      setShowConfirmModal(false);
    }
  };

  // Generate dynamic filters
  useEffect(() => {
    // Normalize selectedDocType to array of lowercase strings
    const activeTypes = Array.isArray(selectedDocType)
      ? selectedDocType.map(t => t.toLowerCase())
      : [(selectedDocType || "All").toLowerCase()];

    if (activeTypes.includes("all") || activeTypes.includes("all types")) {
      setDynamicFields([]);
      setDynamicFilters({});
      return;
    }

    const typeFiles = files.filter(f => {
      const mt = (f.mimetype || "").toLowerCase();
      const ext = (f.filename || "").toLowerCase().split(".").pop();

      const isPdf = () => mt.includes("pdf") || ext === "pdf";
      const isWord = () => mt.includes("word") || ext.match(/^(doc|docx)$/);
      const isCsv = () => mt.includes("csv") || ext === "csv";
      const isExcel = () => (mt.includes("excel") || mt.includes("spreadsheet") || ext.match(/^(xls|xlsx)$/)) && !isCsv();
      const isPpt = () => mt.includes("powerpoint") || mt.includes("presentation") || ext.match(/^(ppt|pptx)$/);
      const isImage = () => mt.includes("image") || ext.match(/^(jpg|jpeg|png|gif|webp|bmp|svg|tiff)$/);
      const isText = () => ext.match(/^(txt|log|md)$/);
      const isJson = () => mt.includes("json") || ext === "json";
      const isOther = () => !isPdf() && !isWord() && !isCsv() && !isExcel() && !isPpt() && !isImage() && !isText() && !isJson();

      // Match if file matches ANY of the selected types (multi-select support)
      return activeTypes.some(selected => {
        if (selected === "pdf") return isPdf();
        if (selected === "word") return isWord();
        if (selected === "csv") return isCsv();
        if (selected === "excel") return isExcel();
        if (selected === "ppt") return isPpt();
        if (selected === "image") return isImage();
        if (selected === "text") return isText();
        if (selected === "json") return isJson();
        if (selected === "other") return isOther();
        return (f.file_type || "").toLowerCase() === selected;
      });
    });

    const fieldValues = {};

    typeFiles.forEach(f => {
      let meta = {};
      try {
        meta = typeof f.metadata === 'string' ? JSON.parse(f.metadata) : (f.metadata || {});
      } catch (e) { }

      const flatMeta = flattenMetadata(meta);

      for (const [key, value] of Object.entries(flatMeta)) {
        if ((typeof value === 'string' || typeof value === 'number') && String(value).length < 60) {
          if (["summary", "reason", "file_type"].includes(key)) continue;

          if (!fieldValues[key]) fieldValues[key] = new Set();
          fieldValues[key].add(String(value).trim());
        }
      }
    });

    const fields = [];
    for (const [key, valuesSet] of Object.entries(fieldValues)) {
      const values = Array.from(valuesSet);
      if (values.length === 0) continue;

      let dateCount = 0;
      let yearCount = 0;
      let textCount = 0;

      values.forEach(v => {
        const strVal = String(v).trim();
        if (/^\d{4}$/.test(strVal) && Number(strVal) >= 1900 && Number(strVal) <= 2099) {
          yearCount++;
        }
        else if (strVal.length >= 6 && isNaN(Number(strVal)) && !isNaN(parseDateRobust(strVal))) {
          dateCount++;
        }
        else {
          textCount++;
        }
      });

      const total = values.length;

      if (dateCount > 0 && dateCount >= total * 0.5) {
        fields.push({ key, label: key.replace(/_/g, ' '), type: 'date' });
      } else if (yearCount > 0 && yearCount >= total * 0.5) {
        fields.push({ key, label: key.replace(/_/g, ' '), type: 'year' });
      } else {
        fields.push({ key, label: key.replace(/_/g, ' '), type: 'text' });
      }
    }

    setDynamicFields(fields);
    setDynamicFilters({});
  }, [selectedDocType, files]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (groupByMenuRef.current && !groupByMenuRef.current.contains(event.target)) {
        setShowGroupByMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (viewDropdownRef.current && !viewDropdownRef.current.contains(event.target)) {
        setShowViewOptions(false);
      }
    };

    if (showViewOptions) {
      document.addEventListener("mousedown", handleClickOutside);
    } else {
      document.removeEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showViewOptions]);

  const buildFolderPath = (folderId) => {
    if (!folderId) return [];
    const path = [];
    let current = folders.find((f) => Number(f.id) === Number(folderId));
    while (current) {
      path.unshift({ id: current.id, name: current.name });
      current = folders.find((f) => Number(f.id) === Number(current.parent_id));
    }
    return path;
  };

  const handleShare = (item) => {
    setActiveRedactions([]);

    if (item && item.id && (!item.filename || !item.mimetype)) {
      const fullDoc = (allFiles || filteredFiles || []).find((f) => Number(f.id) === Number(item.id));
      if (fullDoc) {
        setShareItem({
          ...fullDoc,
          ...item,
          id: fullDoc.document_id || fullDoc.id,
          type: item.type || (fullDoc.filename ? "file" : "folder"),
          isVersion: false,
          versionNumber: 0,
          redactions: [],
        });
        return;
      }
    }
    setShareItem(item ? {
      ...item,
      id: item.document_id || item.id,
      isVersion: false,
      versionNumber: 0,
      redactions: [],
    } : item);
  };

  const fetchFolders = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.get(`/api/documents`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setFolders(response.data.folders);
    } catch (err) {
      console.error("Error fetching folders:", err);
    }
  };

  useEffect(() => {
    fetchFolders();
  }, [showUploadModal]);

  const fetchDocuments = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.get(`/api/documents`);

      const fetchedFiles = (response.data.files || []).map((file) => {
        if (file.expiry_date) {
          file.expired = new Date() >= new Date(file.expiry_date);
        }
        file.folder_id =
          file.folder_id !== undefined && file.folder_id !== null
            ? Number(file.folder_id)
            : null;
        return file;
      });

      const fetchedFolders = response.data.folders || [];
      const distinctTypes = [
        ...new Set(
          fetchedFiles
            .map((f) => f.file_type)
            .filter((t) => t && t.toString().trim() !== "")
        ),
      ];

      const sortedFiles = fetchedFiles.sort((a, b) => {
        if (a.is_pinned && !b.is_pinned) return -1;
        if (!a.is_pinned && b.is_pinned) return 1;
        return a.filename.localeCompare(b.filename);
      });

      setFiles(sortedFiles);
      setAllFiles(sortedFiles);
      setFolders(fetchedFolders);
      setFileTypes(distinctTypes);
      setAllFolders(fetchedFolders);
      return { files: sortedFiles, folders: fetchedFolders };
    } catch (error) {
      console.error("Error fetching documents:", error);
    }
  };

  useEffect(() => {
    fetchDocuments();
  }, [showUploadModal]);

  useEffect(() => {
    const refreshHandler = () => {
      fetchDocuments();
      fetchFolders();
      if (selectedDetailsFileRef.current) {
        fetchFileDetails(selectedDetailsFileRef.current);
        fetchAuditLogs(selectedDetailsFileRef.current);
      }
    };

    const handleShortcutsUpdate = (e) => {
      const folderId = e?.detail?.folderId;
      const action = e?.detail?.action;
      const newVal = action === "add" ? 1 : 0;
      if (folderId) {
        setFolders((prev) =>
          prev.map((f) =>
            Number(f.id) === Number(folderId)
              ? { ...f, is_shortcut: newVal, isShortcut: newVal === 1 }
              : f
          )
        );
        setAllFolders((prev) =>
          prev.map((f) =>
            Number(f.id) === Number(folderId)
              ? { ...f, is_shortcut: newVal, isShortcut: newVal === 1 }
              : f
          )
        );
      }
    };

    const unsubscribe = subscribeDocumentUpdates(refreshHandler);
    window.addEventListener("shortcutsUpdated", handleShortcutsUpdate);

    return () => {
      unsubscribe();
      window.removeEventListener("shortcutsUpdated", handleShortcutsUpdate);
    };
  }, []);

  const fetchAuditLogs = async (fileObj = null, force = false) => {
    const token = localStorage.getItem("token");
    if (!token) return;

    const currentItem = fileObj !== null && fileObj !== undefined ? fileObj : selectedDetailsFileRef.current;

    if (currentItem) {
      const isFolder = !currentItem.filename && (currentItem.isFolder || currentItem.type === 'folder' || !!currentItem.name);
      const targetId = Number(currentItem.document_id || currentItem.id);

      if (!targetId) {
        setAuditLogs([]);
        return;
      }

      const queryKey = `item_${isFolder ? 'folder' : 'file'}_${targetId}`;
      if (!force && lastAuditQueryKeyRef.current === queryKey) return;
      lastAuditQueryKeyRef.current = queryKey;

      try {
        setAuditLoading(true);
        const reqPayload = isFolder
          ? { fileIds: [], folderIds: [targetId] }
          : { fileIds: [targetId], folderIds: [] };

        const logsRes = await axiosInstance.post(
          "/api/documents/audit-trail",
          reqPayload,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        setAuditLogs(logsRes.data || []);
      } catch (error) {
        console.error("Error refreshing specific item audit logs:", error);
      } finally {
        setAuditLoading(false);
      }
      return;
    }

    const fileIds = filteredFilesRef.current.map((f) => Number(f.document_id || f.id)).filter(Boolean);
    const folderIds = filteredFoldersRef.current.map((f) => Number(f.id)).filter(Boolean);

    if (fileIds.length === 0 && folderIds.length === 0) {
      setAuditLogs([]);
      lastAuditQueryKeyRef.current = "";
      return;
    }

    const queryKey = `page_${currentFolderId}_${fileIds.join(",")}_${folderIds.join(",")}`;
    if (!force && lastAuditQueryKeyRef.current === queryKey) return;
    lastAuditQueryKeyRef.current = queryKey;

    try {
      setAuditLoading(true);
      const res = await axiosInstance.post(
        "/api/documents/audit-trail",
        { fileIds, folderIds },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setAuditLogs(res.data || []);
    } catch (error) {
      console.error("Error fetching audit logs:", error);
    } finally {
      setAuditLoading(false);
    }
  };

  const fetchFileDetails = async (fileObj) => {
    const token = localStorage.getItem("token");
    if (!token || !fileObj) return;

    const isFolder = !fileObj.filename && (fileObj.isFolder || fileObj.type === 'folder' || !!fileObj.name);

    if (isFolder) {
      setDetailsData({
        id: fileObj.id,
        name: fileObj.name,
        isFolder: true,
        owner: fileObj.owner || fileObj.owner_name || "Folder Owner",
        updated_at: fileObj.updated_at || fileObj.created_at,
        shared_users: fileObj.shared_users || []
      });
    } else {
      try {
        const detailsRes = await axiosInstance.get(`/api/documents/${fileObj.document_id || fileObj.id}/details`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        setDetailsData(detailsRes.data);
      } catch (error) {
        console.error("Error fetching file details:", error);
      }
    }
  };

  const handleDetailsClick = async (fileObj) => {
    if (!fileObj) return;

    // Clear previous state immediately to avoid UI glitches
    setDetailsData(null);
    setAuditLogs([]);
    setSelectedDetailsFile(fileObj);
    setShowAuditSummary(true);

    await fetchFileDetails(fileObj);
    await fetchAuditLogs(fileObj);
  };

  const handleGeneralDetailsToggle = () => {
    if (selectedDetailsFile) {
      setSelectedDetailsFile(null);
      setDetailsData(null);
      fetchAuditLogs();
      setShowAuditSummary(true);
    } else {
      if (!showAuditSummary) {
        fetchAuditLogs();
      }
      setShowAuditSummary(prev => !prev);
    }
  };

  useEffect(() => {
    if (showAuditSummary) {
      if (selectedDetailsFile) {
        if (!detailsData) {
          fetchFileDetails(selectedDetailsFile);
          fetchAuditLogs(selectedDetailsFile);
        }
      } else {
        fetchAuditLogs();
      }
    }
  }, [showAuditSummary, currentFolderId, selectedDetailsFile?.id]);

  useEffect(() => {
    if (previewingFile) {
      setShowAuditSummary(false);
      setSelectedDetailsFile(null);
      setDetailsData(null);
    } else if (showAuditSummary) {
      fetchAuditLogs();
    }
  }, [previewingFile]);

  // Real-time socket & cross-tab updates for folders, files, versions, and audit summary logs
  useEffect(() => {
    const handleRealtimeUpdate = async (data) => {
      console.log("🔥 Real-time update received in MyFolders:", data);
      await fetchDocuments();
      await fetchFolders();
      if (showAuditSummaryRef.current) {
        const currentItem = selectedDetailsFileRef.current;
        if (currentItem) {
          fetchFileDetails(currentItem);
          fetchAuditLogs(currentItem);
        } else {
          fetchAuditLogs();
        }
      }
    };

    const cleanup = subscribeDocumentUpdates(handleRealtimeUpdate);
    return cleanup;
  }, []);

  useEffect(() => {
    // If the share modal is closed and we have a details panel open, refresh details
    if (!shareItem.id && selectedDetailsFile) {
      const refreshDetails = async () => {
        const token = localStorage.getItem("token");
        if (!token) return;
        try {
          const detailsRes = await axiosInstance.get(`/api/documents/${selectedDetailsFile.id}/details`, {
            headers: { Authorization: `Bearer ${token}` }
          });
          setDetailsData(detailsRes.data);

          const logsRes = await axiosInstance.post(
            "/api/documents/audit-trail",
            { fileIds: [Number(selectedDetailsFile.id)], folderIds: [] },
            { headers: { Authorization: `Bearer ${token}` } }
          );
          setAuditLogs(logsRes.data || []);
        } catch (err) {
          console.error("Error refreshing details on share close:", err);
        }
      };
      refreshDetails();
    }
  }, [shareItem.id]);

  useEffect(() => {
    const handleClickOutsideDrawer = (event) => {
      if (!showAuditSummaryRef.current) return;

      if (auditDrawerRef.current && auditDrawerRef.current.contains(event.target)) {
        return;
      }

      if (
        event.target.closest(".modal-overlay") ||
        event.target.closest("[data-no-drawer-close]") ||
        event.target.closest("button")?.getAttribute("title") === "File Details" ||
        event.target.closest("button")?.getAttribute("title") === "Audit Summary"
      ) {
        return;
      }

      setShowAuditSummary(false);
      setSelectedDetailsFile(null);
      setDetailsData(null);
    };

    document.addEventListener("mousedown", handleClickOutsideDrawer);
    return () => {
      document.removeEventListener("mousedown", handleClickOutsideDrawer);
    };
  }, []);

  useEffect(() => {
    const handleGlobalClick = () => {
      setShowRemainingEditors(false);
      setShowRemainingViewers(false);
    };
    if (showRemainingEditors || showRemainingViewers) {
      window.addEventListener("click", handleGlobalClick);
    }
    return () => {
      window.removeEventListener("click", handleGlobalClick);
    };
  }, [showRemainingEditors, showRemainingViewers]);

  useEffect(() => {
    if (currentFolderId === null) {
      setFolderPath([]);
      return;
    }

    if (folders.length > 0 && currentFolderId !== null) {
      const restoredPath = buildFolderPath(currentFolderId);
      setFolderPath(restoredPath);

      setHistory((prev) => {
        if (prev[prev.length - 1] !== currentFolderId) {
          const newHist = [...prev, currentFolderId];
          setHistoryIndex(newHist.length - 1);
          return newHist;
        }
        return prev;
      });
    }
  }, [folders, currentFolderId]);

  const handleOpenFolder = (folderOrId) => {
    if (!folderOrId) {
      goHome();
      return;
    }
    const targetFolder = typeof folderOrId === "object" ? folderOrId : folders.find((f) => Number(f.id) === Number(folderOrId));
    const targetId = targetFolder ? Number(targetFolder.id) : (Number(folderOrId) || null);

    if (targetId) {
      const newHistory = history.slice(0, historyIndex + 1).concat([targetId]);
      setHistory(newHistory);
      setHistoryIndex(newHistory.length - 1);
      setCurrentFolderId(targetId);
      setFolderPath(buildFolderPath(targetId));
    } else {
      goHome();
    }
  };

  const handleFolderClick = (folderOrId) => {
    handleOpenFolder(folderOrId);
  };

  const handleBreadcrumbClick = (index) => {
    const selected = folderPath[index];
    if (!selected) return;
    const newHistory = history.slice(0, historyIndex + 1).concat([selected.id]);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);

    setCurrentFolderId(selected.id);
    setFolderPath(folderPath.slice(0, index + 1));
  };

  const goHome = () => {
    const newHistory = history.slice(0, historyIndex + 1).concat([null]);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);

    setCurrentFolderId(null);
    setFolderPath([]);
  };

  const handleHistoryBack = () => {
    if (historyIndex <= 0) return;
    const newIndex = historyIndex - 1;
    const folderId = history[newIndex];
    setHistoryIndex(newIndex);
    setCurrentFolderId(folderId);
    setFolderPath(buildFolderPath(folderId));
  };

  const handleHistoryForward = () => {
    if (historyIndex >= history.length - 1) return;
    const newIndex = historyIndex + 1;
    const folderId = history[newIndex];
    setHistoryIndex(newIndex);
    setCurrentFolderId(folderId);
    setFolderPath(buildFolderPath(folderId));
  };

  useEffect(() => {
    if (files.length > 0) {
      const uniqueMimeTypes = files.map((f) => {
        const mt = f.mimetype?.toLowerCase() || "";
        const ext = (f.filename || "").toLowerCase().split(".").pop();
        if (mt.includes("pdf") || ext === "pdf") return "pdf";
        if (mt.includes("word") || ext.match(/^(doc|docx)$/)) return "word";
        if (mt.includes("csv") || ext === "csv") return "csv";
        if ((mt.includes("excel") || mt.includes("spreadsheet") || ext.match(/^(xls|xlsx)$/)) && ext !== "csv") return "excel";
        if (mt.includes("powerpoint") || mt.includes("presentation") || ext.match(/^(ppt|pptx)$/)) return "ppt";
        if (mt.includes("image") || ext.match(/^(jpg|jpeg|png|gif|webp|bmp|svg|tiff)$/)) return "image";
        if (mt.includes("json") || ext === "json") return "json";
        if (ext.match(/^(txt|log|md)$/)) return "text";
        return "other";
      });

      const uniqueDbTypes = files.map(f => f.file_type).filter(t => t && t.toString().trim() !== "");

      setFileTypes(Array.from(new Set(uniqueMimeTypes)));
      setDbFileTypes(Array.from(new Set(uniqueDbTypes)));
    }
  }, [files]);


  const currentViewFolders = filteredFolders.filter((f) => {
    if (currentFolderId === null || currentFolderId === undefined) {
      return f.parent_id === null || f.parent_id === undefined;
    }
    return String(f.parent_id) === String(currentFolderId);
  });
  const currentViewFiles = filteredFiles.filter((f) => {
    if (currentFolderId === null || currentFolderId === undefined) {
      return f.folder_id === null || f.folder_id === undefined;
    }
    return String(f.folder_id) === String(currentFolderId);
  });

  const marqueeContainerRef = useRef(null);
  const { isMarqueeSelecting, marqueeBox, dragMode, handleMouseDown: handleMarqueeMouseDown } = useMarqueeSelection({
    containerRef: marqueeContainerRef,
    currentViewFiles,
    currentViewFolders,
    selectedItems,
    setSelectedItems,
    enabled: !previewingFile && !showUploadModal && !showRenameModal && !showMoveModal && !showCopyModal && !showAlertModal && !showRedactModal && !showConflictModal,
  });

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && selectedItems.length > 0) {
        setSelectedItems([]);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedItems]);

  const handleDeselectAll = () => {
    const currentViewItemIds = new Set([
      ...currentViewFolders.map((f) => Number(f.id)),
      ...currentViewFiles.map((f) => Number(f.document_id || f.id)),
      ...currentViewFiles.map((f) => Number(f.id)),
    ]);
    setSelectedItems((prev) => prev.filter((item) => !currentViewItemIds.has(Number(item.id))));
  };

  const handleSelectAll = (checked) => {
    if (checked) {
      const toSelect = [
        ...currentViewFolders.map((f) => ({
          id: Number(f.id),
          type: "folder",
        })),
        ...currentViewFiles.map((f) => ({
          id: Number(f.document_id || f.id),
          type: "file",
          isVersion: false,
          document_id: f.document_id || f.id,
        })),
      ];

      setSelectedItems((prev) => {
        const existingKeys = new Set(prev.map((i) => `${i.type}-${i.id}`));
        const newItems = toSelect.filter((i) => !existingKeys.has(`${i.type}-${i.id}`));
        return [...prev, ...newItems];
      });
    } else {
      handleDeselectAll();
    }
  };

  const isAllSelected =
    (currentViewFolders.length > 0 || currentViewFiles.length > 0) &&
    currentViewFolders.every((folder) =>
      selectedItems.some((item) => Number(item.id) === Number(folder.id) && item.type === "folder")
    ) &&
    currentViewFiles.every((file) =>
      selectedItems.some(
        (item) =>
          (Number(item.id) === Number(file.document_id || file.id) || Number(item.id) === Number(file.id)) &&
          item.type === "file"
      )
    );

  useEffect(() => {
    const handleClickOutside = () => {
      setMenuOpenId(null);
      setOpenMenuId(null);
    };
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleTriggerPreview = (e) => {
      console.log("🔥 Triggering preview from search:", e.detail);
      setPreviewingFile(e.detail);
    };
    window.addEventListener("trigger-file-preview", handleTriggerPreview);
    return () => {
      window.removeEventListener("trigger-file-preview", handleTriggerPreview);
    };
  }, []);


  const handleCheckboxChange = (itemOrId, type) => {
    let item;
    if (typeof itemOrId === "object" && itemOrId !== null) {
      item = itemOrId;
      if (!type) {
        type = item.isFolder || (!item.filename && item.name !== undefined) ? "folder" : "file";
      }
    } else {
      const targetId = Number(itemOrId);
      if (type === "file") {
        item = currentViewFiles.find(f => Number(f.document_id || f.id) === targetId || Number(f.id) === targetId);
      } else if (type === "folder") {
        item = currentViewFolders.find(f => Number(f.id) === targetId);
      } else {
        item = currentViewFiles.find(f => Number(f.document_id || f.id) === targetId || Number(f.id) === targetId);
        if (item) type = "file";
        else {
          item = currentViewFolders.find(f => Number(f.id) === targetId);
          if (item) type = "folder";
        }
      }
    }

    if (!item) return;

    const normalizedId = Number(item.document_id || item.id);
    const itemData = {
      id: normalizedId,
      type,
      isVersion: false,
      document_id: item.document_id || item.id
    };

    setSelectedItems((prev) => {
      const exists = prev.find((i) => Number(i.id) === normalizedId && i.type === type);
      if (exists) {
        return prev.filter((i) => !(Number(i.id) === normalizedId && i.type === type));
      }
      return [...prev, itemData];
    });
  };

  const handleMultipleDownload = async () => {
    const token = localStorage.getItem("token");

    const selectedFiles = selectedItems.filter(
      (item) => item.type === "file" && currentViewFiles.some((f) => Number(f.id) === Number(item.id))
    );

    const selectedFolders = selectedItems.filter(
      (item) => item.type === "folder" && currentViewFolders.some((f) => Number(f.id) === Number(item.id))
    );

    const fileIds = selectedFiles.map((f) => Number(f.document_id || f.id));
    const folderIds = selectedFolders.map((f) => Number(f.id));

    if (fileIds.length === 0 && folderIds.length === 0) {
      toast.info("No items selected for download.");
      return;
    }

    // If only 1 file and 0 folders selected, use standard single file download
    if (fileIds.length === 1 && folderIds.length === 0) {
      const singleFile = currentViewFiles.find((f) => Number(f.id) === Number(fileIds[0]));
      if (singleFile) {
        await handleDownload(singleFile.id, singleFile.filename, singleFile.document_id || singleFile.id);
        setSelectedItems([]);
        return;
      }
    }

    // If only 1 folder and 0 files selected, use standard folder download
    if (folderIds.length === 1 && fileIds.length === 0) {
      const singleFolder = currentViewFolders.find((f) => Number(f.id) === Number(folderIds[0]));
      if (singleFolder) {
        if (typeof handleFolderDownload === "function") {
          await handleFolderDownload(singleFolder.id, singleFolder.name);
        }
        setSelectedItems([]);
        return;
      }
    }

    // MULTIPLE ITEMS: Send 1 batch request
    let toastId;
    try {
      if (typeof toast?.info === "function") {
        toastId = toast.info("Preparing download package...", { autoClose: false });
      }

      const response = await axiosInstance.post(
        `/api/documents/multiple-download`,
        {
          documentIds: fileIds,
          folderIds: folderIds,
        },
        {
          responseType: "blob",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (toastId && typeof toast?.dismiss === "function") {
        toast.dismiss(toastId);
      }

      if (response.status === 202) {
        const text = await response.data.text();
        const obj = JSON.parse(text);
        showApprovalToast(obj.message || "This action requires approval. Approval request sent to approver.");
        setSelectedItems([]);
        return;
      }

      const blob = new Blob([response.data], { type: "application/zip" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `Download_${new Date().toISOString().slice(0, 10)}.zip`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      toast.success("Download started!");
      setSelectedItems([]);
    } catch (err) {
      if (toastId && typeof toast?.dismiss === "function") {
        toast.dismiss(toastId);
      }
      console.error("Multiple download failed:", err);
      toast.error("Failed to download items.");
    }
  };

  const handleMultipleShare = () => {
    const currentFolderSelectedItems = selectedItems.filter((item) => {
      if (item.type === "folder") {
        return currentViewFolders.some((f) => Number(f.id) === Number(item.id));
      } else {
        return currentViewFiles.some((f) => Number(f.id) === Number(item.id));
      }
    });

    if (currentFolderSelectedItems.length === 0) return;

    const hasGrantedFile = currentFolderSelectedItems.some((item) => {
      if (item.type === "file") {
        const fileObj = (allFiles || files || currentViewFiles).find((f) => Number(f.id) === Number(item.id));
        return fileObj?.is_granted_access;
      }
      return false;
    });

    if (hasGrantedFile) {
      toast.error("You cannot share files granted to you by other users.");
      return;
    }

    if (currentFolderSelectedItems.length === 1) {
      const singleItem = currentFolderSelectedItems[0];
      if (singleItem.type === "folder") {
        const fullFolder = (allFolders || folders || currentViewFolders).find((f) => Number(f.id) === Number(singleItem.id)) || singleItem;
        setShareItem({
          ...fullFolder,
          id: fullFolder.id,
          type: "folder",
          name: fullFolder.name || fullFolder.filename,
        });
      } else {
        const fullDoc = (allFiles || files || currentViewFiles).find((f) => Number(f.id) === Number(singleItem.id)) || singleItem;
        setShareItem({
          ...fullDoc,
          id: fullDoc.document_id || fullDoc.id,
          type: "file",
          filename: fullDoc.filename || fullDoc.name,
          document_id: fullDoc.document_id || fullDoc.id,
          isVersion: false,
          versionNumber: 0,
        });
      }
    } else if (currentFolderSelectedItems.length > 1) {
      setShareItem({
        id: currentFolderSelectedItems[0].id,
        type: currentFolderSelectedItems[0].type,
        multiple: currentFolderSelectedItems,
      });
    }
  };

  const handleMultipleDelete = async () => {
    const currentFolderSelectedItems = selectedItems.filter((item) => {
      if (item.type === "folder") {
        return currentViewFolders.some((f) => Number(f.id) === Number(item.id));
      } else {
        return currentViewFiles.some((f) => Number(f.id) === Number(item.id));
      }
    });
    if (currentFolderSelectedItems.length === 0) return;

    const hasGrantedFile = currentFolderSelectedItems.some((item) => {
      if (item.type === "file") {
        const fileObj = currentViewFiles.find((f) => Number(f.id) === Number(item.id));
        return fileObj?.is_granted_access;
      }
      return false;
    });

    if (hasGrantedFile) {
      toast.error("You cannot delete files granted to you by other users.");
      return;
    }

    if (window.confirm(`Are you sure you want to delete ${currentFolderSelectedItems.length} items?`)) {
      const token = localStorage.getItem("token");
      try {
        const response = await axiosInstance.post(
          `/api/documents/multiple-delete`,
          { items: currentFolderSelectedItems },
          { headers: { Authorization: `Bearer ${token}` } }
        );

        if (response && response.status === 202) {
          showApprovalToast(response.data?.message || "Delete action requires approval. Request sent to approver.");
          setSelectedItems([]);
          return;
        }

        const deletedCount = currentFolderSelectedItems.length;
        const itemsToRestore = [...currentFolderSelectedItems];
        fetchDocuments();
        fetchFolders();
        setSelectedItems([]);

        showUndoToast({
          title: "Items Deleted",
          message: `${deletedCount} item(s) moved to Recycle Bin`,
          actionType: "delete",
          onUndo: async () => {
            const restoreToken = localStorage.getItem("token");
            await axiosInstance.post(
              `/api/documents/recyclebin/restore`,
              { ids: itemsToRestore, items: itemsToRestore },
              { headers: { Authorization: `Bearer ${restoreToken}` } }
            );
            await fetchDocuments();
            await fetchFolders();
            toast.success(`Action undone: Restored ${deletedCount} item(s)`);
          },
        });
      } catch (error) {
        console.error("Multi-delete error:", error);
        toast.error(error.response?.data?.message || "Failed to delete items.");
      }
    }
  };

  const handleSearch = async (query, mode) => {
    console.log("🔥 handleSearch triggered:", query, mode);

    if (!query?.trim()) {
      setFiles(allFiles);
      return;
    }

    try {
      const ragPromise = axiosInstance.post(`${RAG_URL}/search`, {
        question: query,
        filter: mode
      });

      const dbPromise = axiosInstance.post(`/api/documents/search`, {
        question: query,
        filter: mode
      });

      const [ragRes, dbRes] = await Promise.allSettled([ragPromise, dbPromise]);

      let ragFiles = [];
      let dbFiles = [];

      if (ragRes.status === "fulfilled") {
        ragFiles = ragRes.value?.data?.document || [];
      }

      if (dbRes.status === "fulfilled") {
        dbFiles = dbRes.value?.data?.document || [];
      }

      const combined = [...new Set([...ragFiles, ...dbFiles])];

      if (combined.length > 0) {
        const matchedFiles = allFiles.filter((f) => combined.includes(f.filename));
        setFiles(matchedFiles);
      } else {
        setFiles([]);
      }
    } catch (err) {
      console.error("❌ Search error:", err);
      setFiles(allFiles);
    }
  };

  useEffect(() => {
    const query = typeof globalQuery === "string" ? globalQuery : globalQuery?.query || "";
    const mode = typeof globalQuery === "object" ? globalQuery?.mode || "AND" : "AND";
    handleSearch(query, mode);
  }, [globalQuery]);

  useEffect(() => {
    const handleGlobalKeyDown = async (e) => {
      // 1. Check if user is typing in a textual input, textarea or editable element
      const activeEl = document.activeElement;
      const isTextInput = activeEl && (
        (activeEl.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "file", "range", "color", "image"].includes(activeEl.type)) ||
        activeEl.tagName === "TEXTAREA" ||
        activeEl.isContentEditable
      );
      if (isTextInput) return;

      // 2. Detect modifiers (Ctrl or Cmd)
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const modifier = isMac ? e.metaKey : e.ctrlKey;

      if (modifier) {
        if (e.key === "c" || e.key === "C" || e.code === "KeyC") {
          // Ctrl+C: Copy
          e.preventDefault();

          // Select only valid currently checked items from state
          const itemsToCopy = selectedItems.map(item => ({
            id: item.id,
            type: item.type,
            document_id: item.document_id,
            name: item.name || item.filename,
            filename: item.filename
          }));

          if (itemsToCopy.length === 0) {
            toast.info("Please select files or folders to copy first.");
            return;
          }

          sessionStorage.setItem("dms-clipboard-items", JSON.stringify(itemsToCopy));
          toast.success(`Copied ${itemsToCopy.length} item(s) to clipboard.`);
        } else if (e.key === "v" || e.key === "V" || e.code === "KeyV") {
          // Ctrl+V: Paste
          e.preventDefault();

          const clipboardStr = sessionStorage.getItem("dms-clipboard-items");
          if (!clipboardStr) {
            toast.info("Clipboard is empty. Copy files/folders first.");
            return;
          }

          let items = [];
          try {
            items = JSON.parse(clipboardStr);
          } catch (err) {
            console.error("Failed to parse clipboard items:", err);
          }

          if (!items || items.length === 0) {
            toast.info("Clipboard is empty. Copy files/folders first.");
            return;
          }

          const fileIds = items.filter(i => i.type === "file").map(i => Number(i.document_id || i.id));
          const folderIds = items.filter(i => i.type === "folder").map(i => Number(i.id));

          if (fileIds.length === 0 && folderIds.length === 0) {
            toast.info("Clipboard contains no valid items to copy.");
            return;
          }

          // Check if pasting a folder inside itself
          if (currentFolderId && folderIds.includes(Number(currentFolderId))) {
            toast.error("Cannot copy a folder into itself.");
            return;
          }

          const targetFolderId = currentFolderId ? Number(currentFolderId) : null;
          const targetFolderName = currentFolderId
            ? (folders.find(f => Number(f.id) === Number(currentFolderId))?.name || "current folder")
            : "My Folders";

          try {
            // Check conflicts before pasting
            const conflictRes = await axiosInstance.post(`/api/documents/copy/check-conflicts`, {
              fileIds,
              folderIds,
              targetFolderId
            });

            if (conflictRes.data && conflictRes.data.hasConflicts) {
              const allConflicts = [
                ...(conflictRes.data.fileConflicts || []),
                ...(conflictRes.data.folderConflicts || [])
              ];
              setConflictData({
                fileIds,
                folderIds,
                targetFolderId,
                conflicts: allConflicts,
                targetFolderName
              });
              setShowConflictModal(true);
              return;
            }

            toast.info(`Pasting ${items.length} item(s)...`);
            await executeCopyOperation({ fileIds, folderIds, targetFolderId });
          } catch (err) {
            console.error("Failed to check conflicts / paste items:", err);
            const errMsg = err.response?.data?.error || err.response?.data?.message || "Failed to paste items.";
            toast.error(errMsg);
          }
        } else if ((e.key === "z" || e.key === "Z" || e.code === "KeyZ") && !e.shiftKey && !e.altKey) {
          // Ctrl+Z / Cmd+Z: Undo / Rollback last action
          if (hasActiveUndoAction()) {
            e.preventDefault();
            executeLatestUndo();
          }
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [selectedItems, currentFolderId, folders, axiosInstance, toast, fetchDocuments, fetchFolders]);

  const handleMoveClick = (file) => {
    setSelectedFileToMove(file);
    setShowMoveModal(true);
    setOpenMenuId(null);
  };

  const handleCopyClick = (file) => {
    setFileToCopy(file);
    setShowCopyModal(true);
    setOpenMenuId(null);
  };

  const handleConfirmMove = async (overrideTargetFolderId) => {
    const destinationFolderId = overrideTargetFolderId !== undefined ? overrideTargetFolderId : targetFolderId;
    if (!selectedFileToMove) {
      toast.info("Please select a file or folder to move.");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      const isFolder = selectedFileToMove.name !== undefined && selectedFileToMove.filename === undefined;
      const fileId = selectedFileToMove.document_id || selectedFileToMove.id;
      const fileName = selectedFileToMove.filename || selectedFileToMove.name || "Item";
      const sourceFolderId = selectedFileToMove.folder_id !== undefined ? selectedFileToMove.folder_id : (selectedFileToMove.parent_id !== undefined ? selectedFileToMove.parent_id : currentFolderId);

      const payload = isFolder
        ? { folderId: selectedFileToMove.id, targetFolderId: destinationFolderId }
        : { documentId: fileId, targetFolderId: destinationFolderId };

      await axiosInstance.post(`/api/documents/move`, payload, {
        headers: { Authorization: `Bearer ${token}` }
      });

      const destFolderObj = folders.find((f) => Number(f.id) === Number(destinationFolderId));
      const targetFolderName = destinationFolderId === null ? "Home" : (destFolderObj?.name || "Folder");

      await fetchDocuments();
      await fetchFolders();

      if (destinationFolderId === null) {
        setCurrentFolderId(null);
        setFolderPath([]);
      } else {
        setCurrentFolderId(Number(destinationFolderId));
        setFolderPath(buildFolderPath(Number(destinationFolderId)));
      }
      setSelectedItems([]);
      setShowMoveModal(false);
      setSelectedFileToMove(null);
      setTargetFolderId(null);

      showUndoToast({
        title: isFolder ? "Folder Moved" : "File Moved",
        message: `${isFolder ? "Folder" : "File"} '${fileName}' moved to ${targetFolderName}`,
        actionType: "move",
        onUndo: async () => {
          const moveToken = localStorage.getItem("token");
          const undoPayload = isFolder
            ? { folderId: selectedFileToMove.id, targetFolderId: sourceFolderId || null }
            : { documentId: fileId, targetFolderId: sourceFolderId || null };
          await axiosInstance.post(`/api/documents/move`, undoPayload, {
            headers: { Authorization: `Bearer ${moveToken}` }
          });
          await fetchDocuments();
          await fetchFolders();
          toast.success(`Action undone: '${fileName}' moved back`);
        },
      });
    } catch (err) {
      console.error("Move file error:", err);
      toast.error("Failed to move file.");
    }
  };

  const handleFileDrop = async (fileId, fileName, targetFolderId, targetFolderName) => {
    const confirmed = window.confirm(`Are you sure you want to move "${fileName}" to "${targetFolderName}"?`);
    if (!confirmed) return;

    try {
      const token = localStorage.getItem("token");
      const originalFolderId = currentFolderId;
      const payload = {
        documentId: Number(fileId),
        targetFolderId: Number(targetFolderId)
      };

      await axiosInstance.post(`/api/documents/move`, payload, {
        headers: { Authorization: `Bearer ${token}` }
      });

      await fetchDocuments();
      await fetchFolders();
      setSelectedItems([]);

      showUndoToast({
        title: "File Moved",
        message: `File '${fileName}' moved to ${targetFolderName || "Folder"}`,
        actionType: "move",
        onUndo: async () => {
          const moveToken = localStorage.getItem("token");
          await axiosInstance.post(
            `/api/documents/move`,
            { documentId: Number(fileId), targetFolderId: originalFolderId || null },
            { headers: { Authorization: `Bearer ${moveToken}` } }
          );
          await fetchDocuments();
          await fetchFolders();
          toast.success(`Action undone: '${fileName}' moved back`);
        },
      });
    } catch (err) {
      console.error("Move file drop error:", err);
      toast.error("Failed to move file.");
    }
  };

  const executeCopyOperation = async ({ fileIds, folderIds, targetFolderId, resolutions = null }) => {
    try {
      const payload = {
        fileIds,
        folderIds,
        targetFolderId,
        resolutions
      };

      const response = await axiosInstance.post(`/api/documents/copy`, payload);

      if (response && response.status === 202) {
        showApprovalToast(response.data?.message || "Copy action requires approval. Request sent to approver.");
      } else {
        const {
          copiedDocuments = 0,
          copiedFolders = 0,
          skippedDocuments = 0,
          skippedFolders = 0,
          replacedDocuments = 0
        } = response.data || {};

        const details = [];
        if (copiedDocuments > 0 || copiedFolders > 0) details.push(`${copiedDocuments + copiedFolders} copied`);
        if (replacedDocuments > 0) details.push(`${replacedDocuments} replaced`);
        if (skippedDocuments > 0 || skippedFolders > 0) details.push(`${skippedDocuments + skippedFolders} skipped`);

        const msg = details.length > 0 ? `Paste completed: ${details.join(", ")}.` : "Items copied successfully!";
        toast.success(msg);
      }

      // Auto-close conflict and copy modals immediately
      setShowConflictModal(false);
      setConflictData(null);
      setShowCopyModal(false);
      setShowCopyMultipleModal(false);

      // Uncheck all selected items and reset selection state
      setSelectedItems([]);
      setSelectedItemsToCopy([]);
      setSelectedItemsToMove([]);
      setFileToCopy(null);
      setTargetFolderIdForCopy(null);
      setTargetFolderIdForMultiple(null);

      // Auto-reflect: fetch documents and folders immediately without manual page refresh
      await fetchDocuments();
      if (typeof fetchFolders === "function") {
        await fetchFolders();
      }
    } catch (err) {
      console.error("Execute copy error:", err);
      const errMsg = err.response?.data?.error || err.response?.data?.message || "Failed to copy items.";
      toast.error(errMsg);
      // Auto-close modals on error to avoid stuck modal UI
      setShowConflictModal(false);
      setConflictData(null);
      setShowCopyModal(false);
      setShowCopyMultipleModal(false);
    }
  };

  const handleConfirmCopy = async (overrideTargetFolderId) => {
    const destinationFolderId = overrideTargetFolderId !== undefined ? overrideTargetFolderId : targetFolderIdForCopy;
    if (!fileToCopy) {
      toast.info("Please select a file or folder to copy.");
      return;
    }

    try {
      const isFolder = fileToCopy.name !== undefined && fileToCopy.filename === undefined;
      const fileIds = isFolder ? [] : [Number(fileToCopy.document_id || fileToCopy.id)];
      const folderIds = isFolder ? [Number(fileToCopy.id)] : [];
      const targetFolderId = destinationFolderId;
      const targetFolderName = destinationFolderId
        ? (folders.find(f => Number(f.id) === Number(destinationFolderId))?.name || "folder")
        : "My Folders";

      // Check conflicts first
      const conflictRes = await axiosInstance.post(`/api/documents/copy/check-conflicts`, {
        fileIds,
        folderIds,
        targetFolderId
      });

      if (conflictRes.data && conflictRes.data.hasConflicts) {
        const allConflicts = [
          ...(conflictRes.data.fileConflicts || []),
          ...(conflictRes.data.folderConflicts || [])
        ];
        setShowCopyModal(false);
        setConflictData({
          fileIds,
          folderIds,
          targetFolderId,
          conflicts: allConflicts,
          targetFolderName
        });
        setShowConflictModal(true);
        return;
      }

      await executeCopyOperation({ fileIds, folderIds, targetFolderId });
      setShowCopyModal(false);
    } catch (err) {
      console.error("Copy file error:", err);
      toast.error(err.response?.data?.message || "Failed to copy file.");
    }
  };

  const handleMultipleMove = () => {
    const currentFolderSelectedItems = selectedItems.filter((item) => {
      if (item.type === "folder") {
        return currentViewFolders.some((f) => Number(f.id) === Number(item.id));
      } else {
        return currentViewFiles.some((f) => Number(f.id) === Number(item.id));
      }
    });

    if (currentFolderSelectedItems.length === 0) {
      toast.info("Please select items to move");
      return;
    }

    const hasGrantedFile = currentFolderSelectedItems.some((item) => {
      if (item.type === "file") {
        const fileObj = currentViewFiles.find((f) => Number(f.id) === Number(item.id));
        return fileObj?.is_granted_access;
      }
      return false;
    });

    if (hasGrantedFile) {
      toast.error("You cannot move files granted to you by other users.");
      return;
    }

    setSelectedItemsToMove(currentFolderSelectedItems);
    setShowMoveMultipleModal(true);
  };

  const handleMultipleCopy = () => {
    const currentFolderSelectedItems = selectedItems.filter((item) => {
      if (item.type === "folder") {
        return currentViewFolders.some((f) => Number(f.id) === Number(item.id));
      } else {
        return currentViewFiles.some((f) => Number(f.id) === Number(item.id));
      }
    });

    if (currentFolderSelectedItems.length === 0) {
      toast.info("Please select items to copy");
      return;
    }

    setSelectedItemsToCopy(currentFolderSelectedItems);
    setShowCopyMultipleModal(true);
  };

  const handleConfirmMultipleMove = async (overrideTargetFolderId) => {
    const destinationFolderId = overrideTargetFolderId !== undefined ? overrideTargetFolderId : targetFolderIdForMultiple;
    if (selectedItemsToMove.length === 0) {
      toast.info("Please select items to move.");
      return;
    }

    try {
      const fileIds = selectedItemsToMove
        .filter(item => item.type === "file")
        .map(item => Number(item.document_id || item.id));

      const folderIds = selectedItemsToMove
        .filter(item => item.type === "folder")
        .map(item => Number(item.id));

      const response = await axiosInstance.post(`/api/documents/move`, {
        documentIds: fileIds,
        folderIds,
        targetFolderId: destinationFolderId,
      });

      if (response && response.status === 202) {
        showApprovalToast(response.data?.message || "Move action requires approval. Request sent to approver.");
        setShowMoveMultipleModal(false);
        setSelectedItems([]);
        setSelectedItemsToMove([]);
        setTargetFolderIdForMultiple(null);
        return;
      }

      const count = fileIds.length + folderIds.length;
      const sourceFolderId = currentFolderId;
      const destFolderObj = folders.find((f) => Number(f.id) === Number(destinationFolderId));
      const targetFolderName = destinationFolderId === null ? "Home" : (destFolderObj?.name || "Folder");

      await fetchDocuments();
      await fetchFolders();

      if (destinationFolderId === null) {
        setCurrentFolderId(null);
        setFolderPath([]);
      } else {
        setCurrentFolderId(Number(destinationFolderId));
        setFolderPath(buildFolderPath(Number(destinationFolderId)));
      }

      setShowMoveMultipleModal(false);
      setSelectedItems([]);
      setSelectedItemsToMove([]);
      setTargetFolderIdForMultiple(null);

      showUndoToast({
        title: "Items Moved",
        message: `${count} item(s) moved to ${targetFolderName}`,
        actionType: "move",
        onUndo: async () => {
          const moveToken = localStorage.getItem("token");
          await axiosInstance.post(
            `/api/documents/move`,
            {
              documentIds: fileIds,
              folderIds,
              targetFolderId: sourceFolderId || null,
            },
            {
              headers: { Authorization: `Bearer ${moveToken}` },
            }
          );
          await fetchDocuments();
          await fetchFolders();
          toast.success(`Action undone: ${count} item(s) moved back`);
        },
      });
    } catch (err) {
      console.error("Multiple move error:", err);
      toast.error(err.response?.data?.message || "Failed to move items.");
    }
  };

  const handleConfirmMultipleCopy = async (overrideTargetFolderId) => {
    const destinationFolderId = overrideTargetFolderId !== undefined ? overrideTargetFolderId : targetFolderIdForMultiple;

    if (selectedItemsToCopy.length === 0) {
      toast.info("Please select items to copy.");
      return;
    }

    try {
      const fileIds = selectedItemsToCopy
        .filter(item => item.type === "file")
        .map(item => Number(item.document_id || item.id));

      const folderIds = selectedItemsToCopy
        .filter(item => item.type === "folder")
        .map(item => Number(item.id));

      if (!fileIds.length && !folderIds.length) {
        toast.error("Nothing selected for copy");
        return;
      }

      const targetFolderId = destinationFolderId;
      const targetFolderName = destinationFolderId
        ? (folders.find(f => Number(f.id) === Number(destinationFolderId))?.name || "folder")
        : "My Folders";

      // Check conflicts first
      const conflictRes = await axiosInstance.post(`/api/documents/copy/check-conflicts`, {
        fileIds,
        folderIds,
        targetFolderId
      });

      if (conflictRes.data && conflictRes.data.hasConflicts) {
        const allConflicts = [
          ...(conflictRes.data.fileConflicts || []),
          ...(conflictRes.data.folderConflicts || [])
        ];
        setShowCopyMultipleModal(false);
        setConflictData({
          fileIds,
          folderIds,
          targetFolderId,
          conflicts: allConflicts,
          targetFolderName
        });
        setShowConflictModal(true);
        return;
      }

      await executeCopyOperation({ fileIds, folderIds, targetFolderId });
      setShowCopyMultipleModal(false);
    } catch (err) {
      console.error("Multiple copy error:", err);
      toast.error(err.response?.data?.message || "Failed to copy items.");
    }
  };

  return (
    <>
      {isUploading && (
        <div className="fixed inset-0 w-full h-full bg-white bg-opacity-70 flex justify-center items-center z-[2000]">
          <div className="spinner"></div>
          <span className="ml-2.5 font-semibold text-lg">
            Uploading... Please wait
          </span>
        </div>
      )}

      <div
        className="flex gap-4 sm:gap-6 h-full w-full bg-[#F8FAFC] overflow-hidden p-3.5 sm:p-5 md:p-[20px] relative"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragging && (
          <div className="absolute inset-0 bg-blue-500/10 backdrop-blur-[2px] border-2 border-dashed border-blue-500 rounded-[24px] z-[9999] flex flex-col items-center justify-center pointer-events-none m-[20px] animate-in fade-in duration-200">
            <div className="bg-white/90 backdrop-blur-md rounded-2xl p-6 shadow-2xl border border-blue-100 flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center animate-bounce">
                <Upload size={24} />
              </div>
              <span className="font-bold text-sm text-slate-800">
                Drop your files here to upload
              </span>
              <span className="text-[10px] text-slate-500">
                Supports PDF, Word, Excel, CSV, Images, and Text files
              </span>
            </div>
          </div>
        )}
        <div className="flex-1 relative flex flex-col overflow-hidden pb-0">
          <div
            className="flex flex-col flex-1 min-h-0 pt-1.5 pb-0 px-0"
          >
            <div className="relative shrink-0">
              <FolderHead
                historyIndex={historyIndex}
                history={history}
                handleHistoryBack={handleHistoryBack}
                handleHistoryForward={handleHistoryForward}
                folderPath={folderPath}
                previewingFile={previewingFile}
                goHome={goHome}
                handleBreadcrumbClick={handleBreadcrumbClick}
                setShowCreateFolder={setShowCreateFolder}
                viewMode={viewMode}
                setViewMode={setViewMode}
                showGroupByMenu={showGroupByMenu}
                setShowGroupByMenu={setShowGroupByMenu}
                groupByMenuRef={groupByMenuRef}
                groupByType={groupByType}
                files={files}
                sortOrder={sortOrder}
                setSortOrder={setSortOrder}
                sortField={sortField}
                setSortField={setSortField}
                setGroupByType={setGroupByType}
                setSelectedGroupLabel={setSelectedGroupLabel}
                selectedDocType={selectedDocType}
                setSelectedDocType={setSelectedDocType}
                fileTypes={fileTypes}
                isFav={false}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                currentFolderId={currentFolderId}
                axiosInstance={axiosInstance}
                API_URL={API_URL}
                RAG_URL={RAG_URL}
                useUpload={useUpload}
                toast={toast}
                bulkSelectedCount={
                  selectedItems.filter((item) => {
                    if (item.type === "folder") {
                      return currentViewFolders.some((f) => Number(f.id) === Number(item.id));
                    } else {
                      return currentViewFiles.some(
                        (f) =>
                          Number(f.document_id || f.id) === Number(item.id) ||
                          Number(f.id) === Number(item.id)
                      );
                    }
                  }).length
                }
                handleSelectAll={handleSelectAll}
                handleMultipleMove={handleMultipleMove}
                handleMultipleCopy={handleMultipleCopy}
                handleMultipleShare={handleMultipleShare}
                handleMultipleDownload={handleMultipleDownload}
                handleMultipleDelete={handleMultipleDelete}
                handleDeselectAll={handleDeselectAll}
                onDetailsToggle={handleGeneralDetailsToggle}
                onOpenColumnModal={() => setShowColumnModal(true)}
              />
            </div>

            <div
              ref={marqueeContainerRef}
              onMouseDown={handleMarqueeMouseDown}
              className="flex-1 min-h-0 relative flex flex-col overflow-hidden"
            >
              {viewMode === "compact" ? (
                <FolderGrid
                  filteredFolders={filteredFolders}
                  filteredFiles={filteredFiles}
                  currentFolderId={currentFolderId}
                  allFiles={allFiles}
                  groupByType={groupByType}
                  handleFolderClick={handleFolderClick}
                  handleShare={handleShare}
                  handleRenameClick={handleRenameClick}
                  onSetAlert={handleSetAlertClick}
                  handleFolderDownload={handleFolderDownload}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                  setMenuPosition={setMenuPosition}
                  handleDownload={handleDownload}
                  menuPosition={menuPosition}
                  handleDelete={handleDelete}
                  handleDeleteFolder={handleDeleteFolder}
                  handlePreview={handlePreview}
                  handleClosePreview={handleClosePreview}
                  previewingFile={previewingFile}
                  setPreviewingFile={setPreviewingFile}
                  setShowUploadModal={setShowUploadModal}
                  handleMoveClick={handleMoveClick}
                  fetchVersions={fetchFolders}
                  handleCopyClick={handleCopyClick}
                  sortOrder={sortOrder}
                  sortField={sortField}
                  setSortField={setSortField}
                  folders={folders}
                  selectedItems={selectedItems}
                  handleCheckboxChange={handleCheckboxChange}
                  fetchDocuments={fetchDocuments}
                  axiosInstance={axiosInstance}
                  API_URL={API_URL}
                  RAG_URL={RAG_URL}
                  useUpload={useUpload}
                  toast={toast}
                  isAllSelected={isAllSelected}
                  handleSelectAll={handleSelectAll}
                  handlePin={handlePin}
                  handleToggleFavourite={handleToggleFavourite}
                  handleToggleShortcut={handleToggleShortcut}
                  onFileDrop={handleFileDrop}
                  onRedact={handleOpenRedact}
                  onGrantAccess={handleGrantAccess}
                  source="myfiles"
                />
              ) : (
                <FolderTable
                  folders={folders}
                  filteredFiles={filteredFiles}
                  filteredFolders={filteredFolders}
                  currentFolderId={currentFolderId}
                  groupByType={groupByType}
                  allFiles={allFiles}
                  selectedItems={selectedItems}
                  handleCheckboxChange={handleCheckboxChange}
                  setSelectedItems={setSelectedItems}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                  handleOpenFolder={handleOpenFolder}
                  setMenuPosition={setMenuPosition}
                  handleShare={handleShare}
                  handleRenameClick={handleRenameClick}
                  onSetAlert={handleSetAlertClick}
                  onRedact={handleOpenRedact}
                  handleFolderDownload={handleFolderDownload}
                  handleDeleteFolder={handleDeleteFolder}
                  handleDownload={handleDownload}
                  handleDelete={handleDelete}
                  handlePreview={handlePreview}
                  handleClosePreview={handleClosePreview}
                  handleMoveClick={handleMoveClick}
                  handleCopyClick={handleCopyClick}
                  handlePin={handlePin}
                  fetchVersions={fetchFolders}
                  setShowUploadModal={setShowUploadModal}
                  setPreviewingFile={setPreviewingFile}
                  previewingFile={previewingFile}
                  sortOrder={sortOrder}
                  setSortOrder={setSortOrder}
                  sortField={sortField}
                  setSortField={setSortField}
                  handleToggleFavourite={handleToggleFavourite}
                  handleToggleShortcut={handleToggleShortcut}
                  setSidebarExplorerMode={setSidebarExplorerMode}
                  source="myfiles"
                  onDetailsClick={handleDetailsClick}
                  axiosInstance={axiosInstance}
                  API_URL={API_URL}
                  RAG_URL={RAG_URL}
                  useUpload={useUpload}
                  toast={toast}
                  onFileDrop={handleFileDrop}
                  onGrantAccess={handleGrantAccess}
                  showColumnModal={showColumnModal}
                  setShowColumnModal={setShowColumnModal}
                />
              )}

              {/* OS-Style Visual Marquee Selection Overlay */}
              {isMarqueeSelecting && marqueeBox && (
                <div
                  style={{
                    position: "fixed",
                    left: `${marqueeBox.left}px`,
                    top: `${marqueeBox.top}px`,
                    width: `${marqueeBox.width}px`,
                    height: `${marqueeBox.height}px`,
                    pointerEvents: "none",
                    zIndex: 9999,
                  }}
                  className={`border-2 rounded-[3px] transition-colors ${dragMode === "subtract"
                      ? "border-red-500 bg-red-500/15 shadow-[0_0_0_1px_rgba(239,68,68,0.25)]"
                      : dragMode === "toggle"
                        ? "border-indigo-500 bg-indigo-500/15 shadow-[0_0_0_1px_rgba(99,102,241,0.25)]"
                        : "border-[#2962ff] bg-[#2962ff]/15 shadow-[0_0_0_1px_rgba(41,98,255,0.25)]"
                    }`}
                >
                  {marqueeBox.width > 50 && marqueeBox.height > 25 && (
                    <div
                      className={`absolute right-1 bottom-1 px-1.5 py-0.5 rounded text-white text-[10px] font-bold tracking-wide shadow-sm flex items-center gap-1 opacity-90 select-none ${dragMode === "subtract"
                          ? "bg-red-600"
                          : dragMode === "toggle"
                            ? "bg-indigo-600"
                            : "bg-[#2962ff]"
                        }`}
                    >
                      {dragMode === "subtract" ? (
                        <span>✕ Deselecting</span>
                      ) : dragMode === "toggle" ? (
                        <span>± Toggle ({selectedItems.length})</span>
                      ) : (
                        <span>{selectedItems.length} selected</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {shareItem.id && (
              <ShareModal
                isOpen={!!shareItem.id}
                fileId={shareItem.type === "file" ? shareItem.id : null}
                folderId={shareItem.type === "folder" ? shareItem.id : null}
                isVersion={shareItem?.isVersion || false}
                versionNumber={shareItem?.versionNumber || 0}
                multipleItems={shareItem.multiple || []}
                selectedGroup={selectedGroup}
                shareItem={shareItem}
                setShareItem={setShareItem}
                onClose={() => {
                  setShareItem({ id: null, type: null });
                  setActiveRedactions([]);
                }}
                setSelectedItems={setSelectedItems}
                redactions={activeRedactions}
                onClearRedactions={() => setActiveRedactions([])}
                onOpenRedactModal={handleOpenRedact}
                axiosInstance={axiosInstance}
                API_URL={API_URL}
                RAG_URL={RAG_URL}
                useUpload={useUpload}
                toast={toast}
              />
            )}

            {showGrantAccessModal && selectedFileForAccess && (
              <GrantAccessModal
                isOpen={showGrantAccessModal}
                file={selectedFileForAccess}
                onClose={() => {
                  setShowGrantAccessModal(false);
                  setSelectedFileForAccess(null);
                }}
                axiosInstance={axiosInstance}
                toast={toast}
                onSuccess={() => {
                  fetchFolders();
                }}
              />
            )}
          </div>
        </div>

        <div ref={auditDrawerRef} className={`absolute right-0 top-0 w-[380px] bg-white border-l border-gray-200 shadow-2xl flex flex-col overflow-hidden h-full z-[80] transition-transform duration-500 ease-in-out transform ${showAuditSummary ? "translate-x-0 pointer-events-auto" : "translate-x-full pointer-events-none"}`}>
          {selectedDetailsFile ? (() => {
            const isItemFolder = !selectedDetailsFile.filename && (selectedDetailsFile.isFolder || selectedDetailsFile.type === 'folder' || !!selectedDetailsFile.name);
            const itemCatDetails = !isItemFolder ? getFileCategoryDetails(selectedDetailsFile.filename, selectedDetailsFile.mimetype) : null;
            return (
              /* ================= ITEM SPECIFIC DETAILS DRAWER ================= */
              <>
                {/* Header */}
                <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 flex-shrink-0">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-[12px] flex items-center justify-center ${isItemFolder ? "bg-[#eff6ff] text-[#2563eb]" : itemCatDetails.bg}`}>
                      {isItemFolder ? <FolderSymlink size={18} /> : itemCatDetails.icon}
                    </div>
                    <div>
                      <h3 className="text-[13px] font-bold text-[#1e293b] leading-tight max-w-[240px] truncate m-0">
                        {selectedDetailsFile.filename || selectedDetailsFile.name}
                      </h3>
                      <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block mt-0.5">
                        {isItemFolder ? "Folder" : itemCatDetails.label}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setShowAuditSummary(false);
                      setSelectedDetailsFile(null);
                      setDetailsData(null);
                    }}
                    className="text-gray-400 hover:text-gray-600 transition-colors bg-transparent border-none cursor-pointer p-1.5 rounded-full hover:bg-gray-50 flex items-center justify-center"
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* Scrollable Content */}
                <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">

                  {/* 1. ITEM DETAILS SECTION */}
                  <div className="border-b border-gray-100/60 pb-1">
                    <button
                      onClick={() => setIsFileDetailsOpen(!isFileDetailsOpen)}
                      className="w-full flex justify-between items-center bg-transparent border-none cursor-pointer text-gray-500 font-bold text-[10px] uppercase tracking-wider py-2"
                    >
                      <span>{isItemFolder ? "Folder Details" : "File Details"}</span>
                      {isFileDetailsOpen ? <ChevronUp size={14} className="text-gray-400" /> : <ChevronDown size={14} className="text-gray-400" />}
                    </button>

                    {isFileDetailsOpen && (
                      <div className="mt-2 bg-white border border-gray-100 rounded-[20px] p-4 flex flex-col gap-3.5 shadow-[0_2px_8px_rgba(0,0,0,0.01)]">
                        <div className="flex justify-between items-center text-[11.5px]">
                          <span className="text-gray-400 font-medium">Type</span>
                          <span className="font-bold text-[#1e293b] uppercase">
                            {isItemFolder ? "Folder" : ((selectedDetailsFile.filename || "").split(".").pop() || "File")}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-[11.5px]">
                          <span className="text-gray-400 font-medium">Size</span>
                          <span className="font-bold text-[#1e293b]">
                            {isItemFolder ? "--" : formatSize(selectedDetailsFile.size)}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-[11.5px]">
                          <span className="text-gray-400 font-medium">Location</span>
                          <span className="font-bold text-[#1e293b] text-right truncate max-w-[200px]" title={folderPath.length > 0 ? folderPath.map(f => f.name).join(" / ") : "My Files"}>
                            {folderPath.length > 0 ? folderPath.map(f => f.name).join(" / ") : "My Files"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-[11.5px]">
                          <span className="text-gray-400 font-medium">Date Modified</span>
                          <span className="font-bold text-[#1e293b]">
                            {selectedDetailsFile.updated_at || selectedDetailsFile.created_at || selectedDetailsFile.upload_date
                              ? new Date(selectedDetailsFile.updated_at || selectedDetailsFile.created_at || selectedDetailsFile.upload_date).toLocaleString("en-US", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: true
                              })
                              : "--"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-[11.5px]">
                          <span className="text-gray-400 font-medium">Owner</span>
                          <div className="flex items-center gap-1.5">
                            <div className="w-[18px] h-[18px] rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-[9px] font-bold">
                              {getAvatarInitial(detailsData?.owner || selectedDetailsFile.owner || "Owner")}
                            </div>
                            <span className="font-bold text-[#1e293b]">{detailsData?.owner || selectedDetailsFile.owner || "Owner"}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 2. HAS ACCESS SECTION */}
                  <div className="border-b border-gray-100/60 pb-1">
                    <button
                      onClick={() => setIsHasAccessOpen(!isHasAccessOpen)}
                      className="w-full flex justify-between items-center bg-transparent border-none cursor-pointer text-gray-500 font-bold text-[10px] uppercase tracking-wider py-2"
                    >
                      <span>Has Access</span>
                      {isHasAccessOpen ? <ChevronUp size={14} className="text-gray-400" /> : <ChevronDown size={14} className="text-gray-400" />}
                    </button>

                    {isHasAccessOpen && (() => {
                      const rawUsers = detailsData?.shared_users || [];

                      const editorsMap = new Map();
                      rawUsers
                        .filter(u => (u.role || "").toLowerCase() === "editor")
                        .forEach((u, idx) => {
                          const key = u.user_id || u.email || u.name || `ed_${idx}`;
                          editorsMap.set(key, u);
                        });
                      const editorsList = Array.from(editorsMap.values());

                      const viewersMap = new Map();
                      rawUsers
                        .filter(u => (u.role || "").toLowerCase() === "viewer")
                        .forEach((u, idx) => {
                          const key = u.user_id || u.email || u.name || `vw_${idx}`;
                          viewersMap.set(key, u);
                        });
                      const viewersList = Array.from(viewersMap.values());

                      return (
                        <div className="mt-2 bg-white border border-gray-100 rounded-[20px] p-4 flex flex-col gap-3.5 shadow-[0_2px_8px_rgba(0,0,0,0.01)]">
                          {/* Owner Info */}
                          <div className="flex justify-between items-center text-[11.5px]">
                            <span className="text-gray-400 font-medium">Owner</span>
                            <div className="flex items-center gap-1.5 bg-[#f8fafc] px-3 py-1 rounded-full border border-gray-100">
                              <div className="w-[16px] h-[16px] rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-[8px] font-bold" title={detailsData?.owner || selectedDetailsFile.owner || "Owner"}>
                                {getAvatarInitial(detailsData?.owner || selectedDetailsFile.owner || "Owner")}
                              </div>
                              <span className="font-semibold text-gray-700 text-[11px]">{detailsData?.owner || selectedDetailsFile.owner || "Owner"}</span>
                            </div>
                          </div>

                          {/* Editors Info */}
                          <div className="flex justify-between items-center text-[11.5px]">
                            <span className="text-gray-400 font-medium">Editors</span>
                            <div className="flex items-center gap-1.5">
                              {editorsList.length > 0 ? (
                                <>
                                  <div className="flex -space-x-1.5 overflow-hidden">
                                    {editorsList.slice(0, 3).map((ed, idx) => (
                                      <div
                                        key={idx}
                                        className="inline-block h-[20px] w-[20px] rounded-full ring-2 ring-white bg-blue-50 text-blue-600 flex items-center justify-center text-[9px] font-semibold cursor-default"
                                        title={ed.name || ed.email}
                                      >
                                        {getAvatarInitial(ed.name)}
                                      </div>
                                    ))}
                                  </div>
                                  {editorsList.length > 3 && (
                                    <div className="relative flex items-center">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setShowRemainingEditors(!showRemainingEditors);
                                          setShowRemainingViewers(false);
                                        }}
                                        className="text-[10px] text-gray-400 hover:text-blue-600 font-bold cursor-pointer bg-gray-50 hover:bg-gray-100 border border-gray-100 rounded-full px-1.5 py-0.5 transition-colors flex items-center justify-center h-[20px]"
                                      >
                                        +{editorsList.length - 3}
                                      </button>
                                      {showRemainingEditors && (
                                        <div
                                          className="absolute bottom-full right-0 mb-1.5 bg-slate-900 text-white text-[10px] font-semibold rounded-[8px] p-2 shadow-lg z-[150] min-w-[120px] max-w-[200px]"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <div className="border-b border-slate-800 pb-1 mb-1 text-slate-400 text-[8px] uppercase tracking-wider">
                                            Other Editors
                                          </div>
                                          <div className="flex flex-col gap-1">
                                            {editorsList.slice(3).map((ed, idx) => (
                                              <div key={idx} className="truncate flex items-center gap-1.5" title={ed.name || ed.email}>
                                                <div className="w-[12px] h-[12px] rounded-full bg-slate-800 flex items-center justify-center text-[7px] text-slate-300">
                                                  {getAvatarInitial(ed.name)}
                                                </div>
                                                <span className="truncate">{ed.name || ed.email}</span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <span className="text-gray-400 text-[10px] italic">No editors</span>
                              )}
                            </div>
                          </div>

                          {/* Viewers Info */}
                          <div className="flex justify-between items-center text-[11.5px]">
                            <span className="text-gray-400 font-medium">Viewers</span>
                            <div className="flex items-center gap-1.5">
                              {viewersList.length > 0 ? (
                                <>
                                  <div className="flex -space-x-1.5 overflow-hidden">
                                    {viewersList.slice(0, 3).map((vw, idx) => (
                                      <div
                                        key={idx}
                                        className="inline-block h-[20px] w-[20px] rounded-full ring-2 ring-white bg-gray-50 text-gray-600 flex items-center justify-center text-[9px] font-semibold cursor-default"
                                        title={vw.name || vw.email}
                                      >
                                        {getAvatarInitial(vw.name)}
                                      </div>
                                    ))}
                                  </div>
                                  {viewersList.length > 3 && (
                                    <div className="relative flex items-center">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setShowRemainingViewers(!showRemainingViewers);
                                          setShowRemainingEditors(false);
                                        }}
                                        className="text-[10px] text-gray-400 hover:text-blue-600 font-bold cursor-pointer bg-gray-50 hover:bg-gray-100 border border-gray-100 rounded-full px-1.5 py-0.5 transition-colors flex items-center justify-center h-[20px]"
                                      >
                                        +{viewersList.length - 3}
                                      </button>
                                      {showRemainingViewers && (
                                        <div
                                          className="absolute bottom-full right-0 mb-1.5 bg-slate-900 text-white text-[10px] font-semibold rounded-[8px] p-2 shadow-lg z-[150] min-w-[120px] max-w-[200px]"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <div className="border-b border-slate-800 pb-1 mb-1 text-slate-400 text-[8px] uppercase tracking-wider">
                                            Other Viewers
                                          </div>
                                          <div className="flex flex-col gap-1">
                                            {viewersList.slice(3).map((vw, idx) => (
                                              <div key={idx} className="truncate flex items-center gap-1.5" title={vw.name || vw.email}>
                                                <div className="w-[12px] h-[12px] rounded-full bg-slate-800 flex items-center justify-center text-[7px] text-slate-300">
                                                  {getAvatarInitial(vw.name)}
                                                </div>
                                                <span className="truncate">{vw.name || vw.email}</span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <span className="text-gray-400 text-[10px] italic">No viewers</span>
                              )}
                            </div>
                          </div>

                          {/* Manage Access Button */}
                          <div className="text-right mt-1">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleShare({ id: selectedDetailsFile.id, type: isItemFolder ? "folder" : "file" });
                              }}
                              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 transition-colors bg-transparent border-none cursor-pointer"
                            >
                              Manage Access
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* 3. AUDIT SUMMARY SECTION */}
                  <div>
                    <h4 className="text-gray-500 font-bold text-[10px] uppercase tracking-wider mb-2.5">
                      Audit Summary
                    </h4>

                    {auditLoading ? (
                      <div className="flex justify-center items-center py-8">
                        <div className="animate-spin rounded-full h-5 w-5 border-2 border-blue-600 border-t-transparent"></div>
                      </div>
                    ) : auditLogs.length === 0 ? (
                      <div className="text-center text-gray-400 text-[11px] py-8 italic bg-white border border-gray-100 rounded-[20px]">
                        No activities recorded for this {isItemFolder ? "folder" : "document"}.
                      </div>
                    ) : (
                      <div className="border border-gray-100 rounded-[20px] p-4 bg-white shadow-[0_2px_8px_rgba(0,0,0,0.01)] flex flex-col gap-4">
                        {auditLogs.map((log, idx) => {
                          const actionLower = (log.action || "").toLowerCase();
                          const moduleLower = (log.module || "").toLowerCase();

                          const isShare = actionLower === "share" || moduleLower === "share";
                          const isDelete = actionLower === "delete";
                          const isEdit = actionLower === "update" || actionLower === "role_change" || actionLower === "view";
                          const isCreate = actionLower === "create";

                          let iconBg = "bg-gray-50";
                          let iconColor = "text-gray-500";
                          let IconComponent = FileIcon;

                          if (isShare) {
                            iconBg = "bg-[#eff6ff]";
                            iconColor = "text-[#2563eb]";
                            IconComponent = Share2;
                          } else if (isEdit) {
                            iconBg = "bg-[#f8fafc]";
                            iconColor = "text-gray-600";
                            IconComponent = Eye;
                          } else if (isCreate) {
                            iconBg = "bg-[#f0fdf4]";
                            iconColor = "text-[#16a34a]";
                            IconComponent = Upload;
                          } else if (isDelete) {
                            iconBg = "bg-[#fef2f2]";
                            iconColor = "text-[#dc2626]";
                            IconComponent = Trash2;
                          }

                          return (
                            <div key={log.id ? `${log.id}-${idx}` : idx} className="flex gap-2.5 items-start">
                              <div className={`p-1.5 rounded-[8px] ${iconBg} ${iconColor} flex-shrink-0 flex items-center justify-center`}>
                                <IconComponent size={13} strokeWidth={2.2} />
                              </div>
                              <div className="flex-1 min-w-0">
                                {renderLogText(log)}
                                <span className="text-[10px] text-gray-400 mt-0.5 block font-medium">
                                  {formatTimeAgo(log.created_at)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                </div>
              </>
            );
          })() : (
            /* ================= PAGE LEVEL GENERAL AUDIT DRAWER ================= */
            <>
              {/* Header */}
              <div className="flex justify-between items-center px-6 py-3 border-b border-gray-100 flex-shrink-0">
                <h3 className="text-[12px] font-bold text-[#1e293b] uppercase tracking-wider">
                  Audit Summary
                </h3>
                <button
                  onClick={() => setShowAuditSummary(false)}
                  className="text-gray-400 hover:text-gray-600 transition-colors bg-transparent border-none cursor-pointer p-1.5 rounded-full hover:bg-gray-50 flex items-center justify-center"
                >
                  <X size={15} />
                </button>
              </div>

              {/* List Content */}
              <div className="flex-1 overflow-y-auto p-4">
                {auditLoading ? (
                  <div className="flex justify-center items-center h-48">
                    <div className="animate-spin rounded-full h-7 w-7 border-2 border-blue-600 border-t-transparent"></div>
                  </div>
                ) : auditLogs.length === 0 ? (
                  <div className="text-center text-gray-400 text-[12px] py-16">
                    No recent activities found for files/folders on this page.
                  </div>
                ) : (
                  <div className="border border-gray-100 rounded-[24px] p-4 bg-white shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col gap-4">
                    {auditLogs.map((log, idx) => {
                      const actionLower = (log.action || "").toLowerCase();
                      const moduleLower = (log.module || "").toLowerCase();

                      const isShare = actionLower === "share" || moduleLower === "share";
                      const isDelete = actionLower === "delete";
                      const isEdit = actionLower === "update" || actionLower === "role_change" || actionLower === "view";
                      const isCreate = actionLower === "create";

                      let iconBg = "bg-gray-50";
                      let iconColor = "text-gray-500";
                      let IconComponent = FileIcon;

                      if (isShare) {
                        iconBg = "bg-[#eff6ff]";
                        iconColor = "text-[#2563eb]";
                        IconComponent = Share2;
                      } else if (isEdit) {
                        iconBg = "bg-[#f8fafc]";
                        iconColor = "text-gray-600";
                        IconComponent = Eye;
                      } else if (isCreate) {
                        iconBg = "bg-[#f0fdf4]";
                        iconColor = "text-[#16a34a]";
                        IconComponent = Upload;
                      } else if (isDelete) {
                        iconBg = "bg-[#fef2f2]";
                        iconColor = "text-[#dc2626]";
                        IconComponent = Trash2;
                      }

                      return (
                        <div key={log.id ? `${log.id}-${idx}` : idx} className="flex gap-2.5 items-start">
                          <div className={`p-1.5 rounded-[8px] ${iconBg} ${iconColor} flex-shrink-0 flex items-center justify-center`}>
                            <IconComponent size={13} strokeWidth={2.2} />
                          </div>
                          <div className="flex-1 min-w-0">
                            {renderLogText(log)}
                            <span className="text-[10px] text-gray-400 mt-0.5 block font-medium">
                              {formatTimeAgo(log.created_at)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {showCreateFolder && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] flex justify-center items-center z-[2000]"
          onClick={() => setShowCreateFolder(false)}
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
                className="flex-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-xs font-semibold cursor-pointer border-none transition-colors"
                onClick={() => setShowCreateFolder(false)}
              >
                Cancel
              </button>
              <button
                className="flex-1 px-3 py-1.5 bg-[#1967d2] hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer border-none shadow-sm transition-colors"
                onClick={handleCreateFolder}
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {showRenameModal && selectedFolder && (
        <RenameModal
          isOpen={showRenameModal}
          currentName={selectedFolder.name}
          onClose={() => setShowRenameModal(false)}
          onSave={(newName) => {
            handleRenameFolder(selectedFolder.id, newName);
            setShowRenameModal(false);
          }}
          axiosInstance={axiosInstance}
          API_URL={API_URL}
          RAG_URL={RAG_URL}
          toast={toast}
        />
      )}

      {showMoveModal && selectedFileToMove && (
        <MoveModal
          isOpen={showMoveModal}
          onClose={() => setShowMoveModal(false)}
          fetchDocuments={fetchDocuments}
          folders={folders}
          file={selectedFileToMove}
          targetFolderId={targetFolderId}
          setTargetFolderId={setTargetFolderId}
          handleConfirmMove={handleConfirmMove}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {showMoveMultipleModal && (
        <MoveModal
          isOpen={showMoveMultipleModal}
          onClose={() => setShowMoveMultipleModal(false)}
          fetchDocuments={fetchDocuments}
          file={null}
          targetFolderId={targetFolderIdForMultiple}
          folders={folders}
          selectedItems={selectedItemsToMove}
          setTargetFolderId={setTargetFolderIdForMultiple}
          handleConfirmMove={handleConfirmMultipleMove}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}
      {showCopyModal && fileToCopy && (
        <CopyModal
          isOpen={showCopyModal}
          onClose={() => setShowCopyModal(false)}
          fetchDocuments={fetchDocuments}
          file={fileToCopy}
          folders={folders}
          targetFolderId={targetFolderIdForCopy}
          setTargetFolderId={setTargetFolderIdForCopy}
          handleConfirmCopy={handleConfirmCopy}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {showCopyMultipleModal && (
        <CopyModal
          isOpen={showCopyMultipleModal}
          onClose={() => setShowCopyMultipleModal(false)}
          fetchDocuments={fetchDocuments}
          file={null}
          folders={folders}
          selectedItems={selectedItemsToCopy}
          targetFolderId={targetFolderIdForMultiple}
          setTargetFolderId={setTargetFolderIdForMultiple}
          handleConfirmCopy={handleConfirmMultipleCopy}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {showConflictModal && conflictData && (
        <ConflictResolverModal
          isOpen={showConflictModal}
          onClose={() => {
            setShowConflictModal(false);
            setConflictData(null);
          }}
          conflicts={conflictData.conflicts}
          targetFolderName={conflictData.targetFolderName}
          onResolve={async (resolutions) => {
            await executeCopyOperation({
              fileIds: conflictData.fileIds,
              folderIds: conflictData.folderIds,
              targetFolderId: conflictData.targetFolderId,
              resolutions
            });
          }}
        />
      )}

      {previewingFile && (
        <div className="fixed inset-0 lg:absolute lg:inset-0 z-[100] flex bg-[#f5f6f7]">
          <DocumentViewer
            documentId={previewingFile.documentId}
            parentDocId={previewingFile.parentDocId}
            isVersion={previewingFile.isVersion}
            versionNum={previewingFile.versionNum}
            fileName={previewingFile.fileName}
            sharedId={previewingFile.sharedId}
            isShared={previewingFile.isShared}
            onClose={() => {
              setPreviewingFile(null);
              setSidebarExplorerMode(false);
            }}
            setSidebarExplorerMode={setSidebarExplorerMode}
            copyrightText={copyrightText}
            setCopyrightText={setCopyrightText}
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

      <UploadConfirmModal
        isOpen={showConfirmModal}
        filesCount={pendingDragDropFiles?.length || 0}
        onClose={() => {
          setShowConfirmModal(false);
          setPendingDragDropFiles(null);
        }}
        onConfirm={(organize, alertSettings) => {
          executeDragDropUpload(organize, alertSettings);
        }}
      />

      {showAlertModal && (
        <AlertConfigModal
          isOpen={showAlertModal}
          file={selectedFileForAlert}
          onClose={() => {
            setShowAlertModal(false);
            setSelectedFileForAlert(null);
          }}
          onSave={() => {
            fetchFolders();
          }}
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {showRedactModal && selectedFileForRedact && (
        <RedactModal
          isOpen={showRedactModal}
          file={selectedFileForRedact}
          initialRedactions={activeRedactions}
          onClose={() => {
            setShowRedactModal(false);
            setSelectedFileForRedact(null);
          }}
          onClearRedactions={() => setActiveRedactions([])}
          onOpenShareModal={handleOpenShareFromRedact}
          axiosInstance={axiosInstance}
          API_URL={API_URL}
          toast={toast}
        />
      )}
    </>
  );
};

const formatTimeAgo = (dateInput) => {
  if (!dateInput) return "Some time ago";
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return "Some time ago";

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHr / 24);

  if (diffSec < 60) return "Just now";
  if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? "minute" : "minutes"} ago`;
  if (diffHr < 24) return `${diffHr} ${diffHr === 1 ? "hour" : "hours"} ago`;
  if (diffDays < 7) return `${diffDays} ${diffDays === 1 ? "day" : "days"} ago`;

  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

const renderLogText = (log) => {
  const actor = log.actor_name || "Someone";
  const desc = log.description || "";

  let cleanDesc = desc;
  if (cleanDesc.toLowerCase().startsWith(actor.toLowerCase())) {
    cleanDesc = cleanDesc.slice(actor.length).trim();
  }

  let verb = "";
  let rest = cleanDesc;

  const words = cleanDesc.split(" ");
  const firstWord = words[0]?.toLowerCase();

  if (["created", "uploaded", "edited", "shared", "deleted", "downloaded", "opened", "moved", "copied", "renamed", "viewed"].includes(firstWord)) {
    verb = words[0];
    rest = words.slice(1).join(" ");
  }

  if (verb) {
    return (
      <span className="text-[11.5px] text-[#1e293b] leading-snug font-normal">
        <span className="font-semibold text-gray-900">{actor}</span>{" "}
        <span className="text-[#334155]">{verb.toLowerCase()}</span>{" "}
        <span className="text-[#334155]">{rest}</span>
      </span>
    );
  }

  return (
    <span className="text-[11.5px] text-[#1e293b] leading-snug font-normal">
      <span className="font-semibold text-gray-900">{actor}</span>{" "}
      <span className="text-gray-700">{cleanDesc}</span>
    </span>
  );
};

const formatSize = (bytes) => {
  if (bytes === undefined || bytes === null || isNaN(Number(bytes))) return "--";
  const numBytes = Number(bytes);
  if (numBytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(numBytes) / Math.log(k));
  return parseFloat((numBytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
};

const getAvatarInitial = (name = "") => {
  const clean = (name || "").trim();
  if (!clean) return "U";
  return clean.charAt(0).toUpperCase();
};

const getFileCategoryDetails = (filename = "", mimetype = "") => {
  const ext = filename.split(".").pop().toLowerCase();
  const mime = mimetype.toLowerCase();

  if (ext === "csv" || mime.includes("csv")) {
    return {
      label: "CSV Document",
      bg: "bg-[#ecfdf5]",
      color: "text-[#059669]",
      icon: <CsvSvgIcon size={16} />
    };
  }
  if (ext === "json" || mime.includes("json")) {
    return {
      label: "JSON File",
      bg: "bg-[#fffbeb]",
      color: "text-[#d97706]",
      icon: <JsonSvgIcon size={16} />
    };
  }
  if (ext === "xlsx" || ext === "xls" || mime.includes("excel") || mime.includes("spreadsheet")) {
    return {
      label: "XLSX Document",
      bg: "bg-[#eefcf1]",
      color: "text-[#16a34a]",
      icon: <FileSpreadsheet size={16} className="text-[#16a34a]" />
    };
  }
  if (ext === "pdf" || mime.includes("pdf")) {
    return {
      label: "PDF Document",
      bg: "bg-[#fff1f0]",
      color: "text-[#dc2626]",
      icon: <FileText size={16} className="text-[#dc2626]" />
    };
  }
  if (ext === "docx" || ext === "doc" || mime.includes("word") || mime.includes("document")) {
    return {
      label: "Word Document",
      bg: "bg-[#f0f4ff]",
      color: "text-[#2563eb]",
      icon: <FileText size={16} className="text-[#2563eb]" />
    };
  }
  if (ext === "pptx" || ext === "ppt" || mime.includes("presentation") || mime.includes("powerpoint")) {
    return {
      label: "PowerPoint Presentation",
      bg: "bg-[#fff3e0]",
      color: "text-[#ea580c]",
      icon: <FileText size={16} className="text-[#ea580c]" />
    };
  }
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext) || mime.includes("image")) {
    return {
      label: "Image file",
      bg: "bg-[#faf0ff]",
      color: "text-[#9333ea]",
      icon: <FileImage size={16} className="text-[#9333ea]" />
    };
  }
  if (ext === "zip" || ext === "rar" || mime.includes("zip") || mime.includes("archive")) {
    return {
      label: "Archive file",
      bg: "bg-[#fffce0]",
      color: "text-[#ca8a04]",
      icon: <FileArchive size={16} className="text-[#ca8a04]" />
    };
  }
  return {
    label: `${ext.toUpperCase()} File`,
    bg: "bg-gray-50",
    color: "text-gray-500",
    icon: <FileIcon size={16} className="text-gray-500" />
  };
};

export default MyFolders;

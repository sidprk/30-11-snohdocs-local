import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useOutletContext } from "react-router-dom";
import ReactDOM from "react-dom";
import { jwtDecode } from "jwt-decode";
import ShareModal from "../components/modals/ShareModal";
import File from "../components/file/File";
// import axiosInstance from "../auth/axiosInstance";
import { Calendar, Search, ArrowUpDown, Upload, History, FileText, X, Download, Share2, Check, FiMenu, FiFolderPlus, ChevronLeft, ChevronRight, User, Folder as FolderIcon, UserCircle, FolderOpen, FileSpreadsheet, Presentation, Image as ImageIcon, MoreHorizontal } from "lucide-react";
// import Folder from "../components/folder/Folder";
// import { CiMenuBurger } from "react-icons/ci";
// import MoveModal from "../components/modals/MoveModal";
// import CopyModal from "../components/modals/CopyModal";
// import { toast } from "react-toastify";
import Folder from "../components/folder/Folder";
import { CiMenuBurger } from "react-icons/ci";
import MoveModal from "../components/modals/MoveModal";
import CopyModal from "../components/modals/CopyModal";
import { toast } from "react-toastify";
import FolderTable from "../components/explorer/FolderTable";
import DocumentViewer from "../components/viewer/DocumentViewer";
import { FiArrowLeft } from "react-icons/fi";
import socket from "../socket";
import { showApprovalToast } from "../utils/approvalToast";
import { computeFolderSizes, formatFileSize } from "../utils/folderSizeHelper";
import { CsvSvgIcon, JsonSvgIcon } from "../components/file/fileIconHelper";
import { subscribeDocumentUpdates } from "../utils/documentSync";


const General = ({ axiosInstance, setAccessToken, API_URL, RAG_URL, useUpload, toast }) => {
  const { setPreviewFilesInfo, setIsMobileSidebarOpen } = useOutletContext() || {};
  const [dynamicFilters, setDynamicFilters] = useState({});
  const [dbFileTypes, setDbFileTypes] = useState([]);

  const isSuperAdmin = useMemo(() => {
    const token = localStorage.getItem("token");
    if (!token) return false;
    try {
      const decoded = jwtDecode(token);
      return decoded.role === "Super Admin";
    } catch (e) {
      return false;
    }
  }, []);

  // Approvals & Permissions
  const [approvalStatusMap, setApprovalStatusMap] = useState({});

  const fetchApprovalStatus = async () => {
    try {
      const response = await axiosInstance.get("/api/documents/permissions/actions-status");
      setApprovalStatusMap(response.data || {});
    } catch (err) {
      console.error("Error fetching approval status map:", err);
    }
  };

  useEffect(() => {
    fetchApprovalStatus();
  }, [axiosInstance]);

  const [allFiles, setAllFiles] = useState([]);
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detailsModalItem, setDetailsModalItem] = useState(null);
  const [tempSelectedTypes, setTempSelectedTypes] = useState(["All"]);
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0 });
  const portalRef = useRef(null);
  const moreButtonRef = useRef(null);
  const [error, setError] = useState(null);
  const [previewingFile, setPreviewingFile] = useState(null);
  const [selectedItems, setSelectedItems] = useState([]);
  const [files, setFiles] = useState([]);
  const [documents, setDocuments] = useState({ files: [], folders: [] });
  const [showUploadVersionModal, setShowUploadVersionModal] = useState(false);
  const [selectedFileForVersion, setSelectedFileForVersion] = useState(null);
  const [newVersionFile, setNewVersionFile] = useState(null);
  const [newVersionComment, setNewVersionComment] = useState("");
  const [showVersionsModal, setShowVersionsModal] = useState(false);
  const [versionsList, setVersionsList] = useState([]);
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [summaryText, setSummaryText] = useState("");
  const [shareItem, setShareItem] = useState({ id: null, type: null });
  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [folderPath, setFolderPath] = useState([]);
  const [currentFolderFiles, setCurrentFolderFiles] = useState([]);
  const [currentSubfolders, setCurrentSubfolders] = useState([]);
  const [userFolders, setUserFolders] = useState([]);

  const currentFolderIdRef = useRef(currentFolderId);
  const selectedUserIdRef = useRef(selectedUserId);

  useEffect(() => {
    currentFolderIdRef.current = currentFolderId;
  }, [currentFolderId]);

  useEffect(() => {
    selectedUserIdRef.current = selectedUserId;
  }, [selectedUserId]);

  const sortedUserFolders = useMemo(() => {
    const token = localStorage.getItem("token");
    if (!token) return userFolders;
    try {
      const decoded = jwtDecode(token);
      const currentUserId = decoded.id || decoded.userId || null;
      if (!currentUserId) return userFolders;
      return [...userFolders].sort((a, b) => {
        if (a.id === currentUserId) return -1;
        if (b.id === currentUserId) return 1;
        return 0;
      });
    } catch (e) {
      console.error(e);
      return userFolders;
    }
  }, [userFolders]);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [selectedFileToMove, setSelectedFileToMove] = useState(null);
  const [targetFolderId, setTargetFolderId] = useState(null);
  const [targetFolderIdForCopy, setTargetFolderIdForCopy] = useState(null);
  const [fileToCopy, setFileToCopy] = useState(null);
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 });
  const [viewMode, setViewMode] = useState("list");
  const [showViewOptions, setShowViewOptions] = useState(false);
  const viewDropdownRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [groupByType, setGroupByType] = useState("");
  const [sortOrder, setSortOrder] = useState("ascending");
  const [sortField, setSortField] = useState("name");
  const [selectedDocType, setSelectedDocType] = useState("All");
  const [fileTypes, setFileTypes] = useState([]);
  const [showGroupByMenu, setShowGroupByMenu] = useState(false);
  const groupByMenuRef = useRef(null);

  const [showMoreDocTypes, setShowMoreDocTypes] = useState(false);
  const moreTypesDropdownRef = useRef(null);
  const getFileExtension = useCallback((filename = "") => {
    if (!filename || !filename.includes(".")) return "";
    return filename.split(".").pop().toLowerCase();
  }, []);

  const normalizeType = useCallback((ext = "") => {
    if (["pdf"].includes(ext)) return "pdf";
    if (["csv"].includes(ext)) return "csv";
    if (["json"].includes(ext)) return "json";
    if (["doc", "docx"].includes(ext)) return "word";
    if (["xls", "xlsx"].includes(ext)) return "excel";
    if (["ppt", "pptx"].includes(ext)) return "ppt";
    if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "tiff"].includes(ext)) return "image";
    if (["txt", "log", "md"].includes(ext)) return "text";
    return "other";
  }, []);

  const getTypeFromFile = useCallback((file = {}) => {
    const fileName = file.filename || file.name || "";
    return normalizeType(getFileExtension(fileName));
  }, [getFileExtension, normalizeType]);

  const derivedCurrentFileTypes = useMemo(() => {
    return Array.from(new Set(currentFolderFiles.map((f) => getTypeFromFile(f)))).filter(
      (t) => t !== "other"
    );
  }, [currentFolderFiles, getTypeFromFile]);

  // Close dropdown on click outside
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
    const handleTriggerPreview = (e) => {
      console.log("🔥 Triggering preview from search (General):", e.detail);
      setPreviewingFile(e.detail);
    };
    window.addEventListener("trigger-file-preview", handleTriggerPreview);
    return () => {
      window.removeEventListener("trigger-file-preview", handleTriggerPreview);
    };
  }, []);

  useEffect(() => {
    setSelectedDocType((prev) => {
      const currentSelection = Array.isArray(prev) ? prev : [prev];
      const cleaned = currentSelection
        .map((t) => (t || "").toLowerCase())
        .filter((t) => t === "all" || t === "all types" || derivedCurrentFileTypes.includes(t));

      const nextSelection = cleaned.length === 0 || cleaned.includes("all") || cleaned.includes("all types")
        ? "All"
        : Array.from(new Set(cleaned));

      const prevKey = Array.isArray(prev)
        ? prev.map((t) => (t || "").toLowerCase()).sort().join("|")
        : (prev || "").toLowerCase();
      const nextKey = Array.isArray(nextSelection)
        ? nextSelection.map((t) => (t || "").toLowerCase()).sort().join("|")
        : (nextSelection || "").toLowerCase();

      return prevKey === nextKey ? prev : nextSelection;
    });
  }, [derivedCurrentFileTypes]);

  const selectedUser = useMemo(() => {
    return userFolders.find((u) => u.id === selectedUserId);
  }, [userFolders, selectedUserId]);

  const filteredFoldersList = useMemo(() => {
    let list = currentFolderId ? currentSubfolders : folders;
    if (searchQuery) {
      list = list.filter((f) => f.name.toLowerCase().includes(searchQuery.toLowerCase()));
    }
    const isAllActive = Array.isArray(selectedDocType)
      ? selectedDocType.map(t => t.toLowerCase()).includes("all")
      : (selectedDocType || "All").toLowerCase() === "all";

    if (!isAllActive) {
      return [];
    }
    return list;
  }, [currentFolderId, currentSubfolders, folders, searchQuery, selectedDocType]);

  const filteredFilesList = useMemo(() => {
    let list = currentFolderFiles;
    if (searchQuery) {
      list = list.filter((f) => (f.name || f.filename || "").toLowerCase().includes(searchQuery.toLowerCase()));
    }

    const isAllActive = Array.isArray(selectedDocType)
      ? selectedDocType.map(t => t.toLowerCase()).includes("all")
      : (selectedDocType || "All").toLowerCase() === "all";

    if (!isAllActive) {
      const activeTypes = Array.isArray(selectedDocType)
        ? selectedDocType.map(t => t.toLowerCase())
        : [selectedDocType.toLowerCase()];

      list = list.filter((f) => {
        const type = getTypeFromFile(f);
        return activeTypes.includes(type);
      });
    }
    return list;
  }, [currentFolderFiles, searchQuery, selectedDocType, getTypeFromFile]);

  const allFolderItems = useMemo(() => {
    return folders && folders.length > 0 ? folders : (currentSubfolders || []);
  }, [folders, currentSubfolders]);

  const allFileItems = useMemo(() => {
    return allFiles && allFiles.length > 0 ? allFiles : (currentFolderFiles || []);
  }, [allFiles, currentFolderFiles]);

  const folderSizesMap = useMemo(() => {
    return computeFolderSizes(allFolderItems, allFileItems);
  }, [allFolderItems, allFileItems]);

  const combinedGridItems = useMemo(() => {
    const folderItems = filteredFoldersList.map((f) => ({
      ...f,
      isFolder: true,
      size: folderSizesMap.get(Number(f.id)) || 0,
      folder_size: folderSizesMap.get(Number(f.id)) || 0,
    }));
    const fileItems = filteredFilesList.map((f) => ({
      ...f,
      isFolder: false,
    }));
    const combined = [...folderItems, ...fileItems];

    return combined.sort((a, b) => {
      let valA, valB;
      switch (sortField) {
        case "date":
        case "updated_at":
          valA = new Date(a.updated_at || a.upload_date || a.created_at || a.date || 0).getTime();
          valB = new Date(b.updated_at || b.upload_date || b.created_at || b.date || 0).getTime();
          return sortOrder === "ascending" ? valA - valB : valB - valA;
        case "size":
          valA = Number(a.size !== undefined && a.size !== null ? a.size : (a.folder_size || 0));
          valB = Number(b.size !== undefined && b.size !== null ? b.size : (b.folder_size || 0));
          return sortOrder === "ascending" ? valA - valB : valB - valA;
        case "name":
        default:
          valA = (a.name || a.filename || "").toLowerCase();
          valB = (b.name || b.filename || "").toLowerCase();
          return sortOrder === "ascending"
            ? valA.localeCompare(valB, undefined, { numeric: true, sensitivity: "base" })
            : valB.localeCompare(valA, undefined, { numeric: true, sensitivity: "base" });
      }
    });
  }, [filteredFoldersList, filteredFilesList, folderSizesMap, sortField, sortOrder]);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [sidebarExplorerMode, setSidebarExplorerMode] = useState(false);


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

  const fetchAdminUsersWithFolders = useCallback(async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.get(
        `/api/documents/admin/users-with-folders`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const { folders, files } = response.data;
      const userMap = new Map();

      folders.forEach((user) => {
        userMap.set(user.id, {
          id: user.id,
          username: `${user.firstname || ""} ${user.lastname || ""}`.trim() || user.email,
          folder_count: user.folder_count || 0,
          document_count: 0,
          role: user.role_name || "EDITOR",
        });
      });

      files.forEach((user) => {
        const fullName = `${user.firstname || ""} ${user.lastname || ""}`.trim() || user.email;
        if (userMap.has(user.id)) {
          userMap.get(user.id).document_count = user.document_count || 0;
          if (user.role_name) {
            userMap.get(user.id).role = user.role_name;
          }
        } else {
          userMap.set(user.id, {
            id: user.id,
            username: fullName,
            folder_count: 0,
            document_count: user.document_count || 0,
            role: user.role_name || "EDITOR",
          });
        }
      });
      setUserFolders(Array.from(userMap.values()));
    } catch (err) {
      console.error("Error fetching users with folders:", err);
    }
  }, []);

  const handleConfirmCopy = async (overrideTargetFolderId) => {
    const destinationFolderId = overrideTargetFolderId !== undefined ? overrideTargetFolderId : targetFolderIdForCopy;
    if (!fileToCopy) {
      toast.info("Please select a file or folder to copy.");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      const isFolder = fileToCopy.name !== undefined && fileToCopy.filename === undefined;
      const payload = isFolder
        ? { folderIds: [fileToCopy.id], target_folder_id: destinationFolderId }
        : { fileIds: [fileToCopy.document_id || fileToCopy.id], target_folder_id: destinationFolderId };

      await axiosInstance.post(
        `/api/documents/copy`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success("File copied successfully!");
      await fetchDocuments();

      if (destinationFolderId === null) {
        setCurrentFolderId(null);
        if (selectedUserId) {
          setFolderPath([{ id: selectedUserId, name: folderPath[0]?.name || "User Root", type: "user" }]);
          await fetchAdminRootFolders(selectedUserId);
        } else {
          setFolderPath([]);
          await fetchAdminUsersWithFolders();
        }
      } else {
        setCurrentFolderId(Number(destinationFolderId));
        setFolderPath(buildFolderPath(Number(destinationFolderId)));
        await Promise.all([
          fetchAdminSubfolders(Number(destinationFolderId)),
          fetchAdminFolderFiles(Number(destinationFolderId))
        ]);
      }

      setShowCopyModal(false);
      setSelectedItems([]);
      setFileToCopy(null);
      setTargetFolderIdForCopy(null);
    } catch (err) {
      console.error("Copy file error:", err);
      toast.error("Failed to copy file.");
    }
  };

  // Fetch root folders for specific user or all
  const fetchAdminRootFolders = useCallback(async (userId = null) => {
    try {
      const token = localStorage.getItem("token");
      let url = "/api/documents/admin/root-folders";
      if (userId) {
        url += `/${userId}`;
      }

      const response = await axiosInstance.get(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setFolders(response.data.folders || []);
      setCurrentFolderFiles(response.data.files || []);
    } catch (err) {
      console.error("Error fetching admin folders:", err);
      setError("Failed to load folders");
    }
  }, []);

  // Fetch subfolders for current folder
  const fetchAdminSubfolders = useCallback(async (folderId) => {
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.get(
        `/api/documents/admin/subfolders/${folderId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      setCurrentSubfolders(response.data || []);
    } catch (err) {
      console.error("Error fetching subfolders:", err);
    }
  }, []);

  // Fetch files for current folder
  const fetchAdminFolderFiles = useCallback(async (folderId) => {
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.get(
        `/api/documents/admin/folder-files/${folderId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      setCurrentFolderFiles(response.data || []);
    } catch (err) {
      console.error("Error fetching folder files:", err);
    }
  }, []);

  useEffect(() => {
    const handleUpdate = () => {
      fetchApprovalStatus();
      fetchAdminUsersWithFolders();
      if (currentFolderIdRef.current) {
        fetchAdminSubfolders(currentFolderIdRef.current);
        fetchAdminFolderFiles(currentFolderIdRef.current);
      } else if (selectedUserIdRef.current) {
        fetchAdminRootFolders(selectedUserIdRef.current);
      }
    };

    const cleanup = subscribeDocumentUpdates(handleUpdate);
    return cleanup;
  }, [fetchAdminUsersWithFolders, fetchAdminSubfolders, fetchAdminFolderFiles, fetchAdminRootFolders]);

  const handleUserFolderClick = useCallback(
    async (user) => {
      setSelectedUserId(user.id);
      setFolderPath([{ id: user.id, name: user.username, type: "user" }]);
      setCurrentFolderId(null);
      await fetchAdminRootFolders(user.id);
    },
    [fetchAdminRootFolders]
  );

  // Handle folder click - navigate into folder
  const handleFolderClick = useCallback(
    async (folderOrId) => {
      if (!folderOrId) return;
      let targetId = null;
      let targetName = "Folder";

      if (typeof folderOrId === "object") {
        targetId = folderOrId.id ? Number(folderOrId.id) : null;
        targetName = folderOrId.name || "Folder";
      } else {
        targetId = Number(folderOrId);
        const currentList = [
          ...(currentSubfolders || []),
          ...(folders || [])
        ];
        const found = currentList.find((f) => Number(f.id) === targetId);
        if (found) {
          targetName = found.name;
        }
      }

      if (!targetId) return;

      setCurrentFolderId(targetId);
      setFolderPath((prev) => [...prev, { id: targetId, name: targetName }]);

      // Clear current data for better UX
      setCurrentSubfolders([]);
      setCurrentFolderFiles([]);

      // Load subfolders and files for this folder
      await Promise.all([
        fetchAdminSubfolders(targetId),
        fetchAdminFolderFiles(targetId),
      ]);
    },
    [fetchAdminSubfolders, fetchAdminFolderFiles, currentSubfolders, folders]
  );

  const handleGoBack = useCallback(async () => {
    const newPath = [...folderPath];
    newPath.pop();
    setFolderPath(newPath);

    const lastItem = newPath[newPath.length - 1];

    if (lastItem?.type === "user") {
      setSelectedUserId(lastItem.id);
      setCurrentFolderId(null);
      setCurrentSubfolders([]);
      setCurrentFolderFiles([]);
      await fetchAdminRootFolders(lastItem.id);
    } else if (lastItem && lastItem.id) {
      const targetId = Number(lastItem.id);
      setCurrentFolderId(targetId);
      setCurrentSubfolders([]);
      setCurrentFolderFiles([]);
      await Promise.all([
        fetchAdminSubfolders(targetId),
        fetchAdminFolderFiles(targetId),
      ]);
    } else {
      setSelectedUserId(null);
      setCurrentFolderId(null);
      setCurrentSubfolders([]);
      setCurrentFolderFiles([]);
      setFolderPath([]);
      fetchAdminUsersWithFolders();
    }
  }, [
    folderPath,
    fetchAdminSubfolders,
    fetchAdminFolderFiles,
    fetchAdminRootFolders,
    fetchAdminUsersWithFolders,
  ]);

  useEffect(() => {
    const initializeAdminView = async () => {
      setLoading(true);
      try {
        await fetchAdminUsersWithFolders();
      } catch (err) {
        console.error("Initialization error:", err);
      } finally {
        setLoading(false);
      }
    };

    initializeAdminView();
  }, [fetchAdminUsersWithFolders]);

  useEffect(() => {
    if (currentFolderId) {
      Promise.all([
        fetchAdminSubfolders(currentFolderId),
        fetchAdminFolderFiles(currentFolderId),
      ]);
    }
  }, [currentFolderId, fetchAdminSubfolders, fetchAdminFolderFiles]);

  // Multi-select functionality
  const handleCheckboxChange = (id, type) => {
    setSelectedItems((prevSelected) => {
      const itemIndex = prevSelected.findIndex(
        (item) => item.id === id && item.type === type
      );
      if (itemIndex > -1) {
        return prevSelected.filter(
          (item) => item.id !== id || item.type !== type
        );
      } else {
        return [...prevSelected, { id, type }];
      }
    });
  };

  const handleDeselectAll = () => {
    setSelectedItems([]);
  };

  const handleSelectAllVisible = useCallback(() => {
    const toSelect = [
      ...filteredFoldersList.map((f) => ({ id: Number(f.id), type: "folder" })),
      ...filteredFilesList.map((f) => ({ id: Number(f.id), type: "file" })),
    ];

    setSelectedItems((prev) => {
      const existingKeys = new Set(prev.map((i) => `${i.type}-${Number(i.id)}`));
      const newItems = toSelect.filter((i) => !existingKeys.has(`${i.type}-${Number(i.id)}`));
      return [...prev, ...newItems];
    });
  }, [filteredFoldersList, filteredFilesList]);

  const handleConfirmMove = async (overrideTargetFolderId) => {
    const destinationFolderId = overrideTargetFolderId !== undefined ? overrideTargetFolderId : targetFolderId;
    if (!selectedFileToMove) {
      toast.info("Please select a file or folder to move.");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      const isFolder = selectedFileToMove.name !== undefined && selectedFileToMove.filename === undefined;
      const payload = isFolder
        ? { folderId: selectedFileToMove.id, targetFolderId: destinationFolderId }
        : { documentId: selectedFileToMove.document_id || selectedFileToMove.id, targetFolderId: destinationFolderId };

      await axiosInstance.post(
        `/api/documents/move`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      toast.success("File moved successfully!");
      await fetchDocuments();

      if (destinationFolderId === null) {
        setCurrentFolderId(null);
        if (selectedUserId) {
          setFolderPath([{ id: selectedUserId, name: folderPath[0]?.name || "User Root", type: "user" }]);
          await fetchAdminRootFolders(selectedUserId);
        } else {
          setFolderPath([]);
          await fetchAdminUsersWithFolders();
        }
      } else {
        setCurrentFolderId(Number(destinationFolderId));
        setFolderPath(buildFolderPath(Number(destinationFolderId)));
        await Promise.all([
          fetchAdminSubfolders(Number(destinationFolderId)),
          fetchAdminFolderFiles(Number(destinationFolderId))
        ]);
      }

      setShowMoveModal(false);
      setSelectedItems([]);
      setSelectedFileToMove(null);
      setTargetFolderId(null);
    } catch (err) {
      console.error("Move file error:", err);
      toast.error("Failed to move file.");
    }
  };

  const handleMultipleShare = () => {
    if (selectedItems.length > 0) {
      const firstItem = selectedItems[0];
      setShareItem({
        id: firstItem.id,
        type: firstItem.type,
        multiple: selectedItems,
        user_id: firstItem.user_id || firstItem.owner_id || selectedUserId,
        owner_id: firstItem.owner_id || firstItem.user_id || selectedUserId,
      });
    }
  };

  const handleFolderDownload = async (folderId, folderName) => {
    const token = localStorage.getItem("token");
    try {
      const currentFolders = currentFolderId ? currentSubfolders : folders;
      const resolvedName =
        folderName ||
        currentFolders.find((f) => Number(f.id) === Number(folderId))?.name ||
        "Folder";

      const response = await axiosInstance.get(
        `/api/documents/download-folder/${folderId}`,
        {
          responseType: "blob",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (response.status === 202) {
        const text = await response.data.text();
        const obj = JSON.parse(text);
        showApprovalToast(obj.message || "This action requires approval.");
        return;
      }

      const fileUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = fileUrl;
      link.setAttribute("download", `${resolvedName}.zip`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(fileUrl);
    } catch (err) {
      console.error("Folder download error:", err);
      toast.error("Failed to download folder.");
    }
  };

  const handleMultipleDownload = async () => {
    const currentFolders = currentFolderId ? currentSubfolders : folders;

    const selectedFiles = selectedItems.filter(
      (item) => item.type === "file" && currentFolderFiles.some((f) => Number(f.id) === Number(item.id))
    );

    const selectedFoldersList = selectedItems.filter(
      (item) => item.type === "folder" && currentFolders.some((f) => Number(f.id) === Number(item.id))
    );

    const fileIds = selectedFiles.map((f) => Number(f.document_id || f.id));
    const folderIds = selectedFoldersList.map((f) => Number(f.id));

    if (fileIds.length === 0 && folderIds.length === 0) {
      toast.info("No items selected for download.");
      return;
    }

    if (fileIds.length === 1 && folderIds.length === 0) {
      const fileToDownload = currentFolderFiles.find((f) => Number(f.id) === Number(fileIds[0]));
      if (fileToDownload) {
        await handleDownload(fileToDownload.id, fileToDownload.filename || fileToDownload.name);
      }
      setSelectedItems([]);
      return;
    }

    if (folderIds.length === 1 && fileIds.length === 0) {
      const folderToDownload = currentFolders.find((f) => Number(f.id) === Number(folderIds[0]));
      if (folderToDownload) {
        await handleFolderDownload(folderToDownload.id, folderToDownload.name);
      }
      setSelectedItems([]);
      return;
    }

    const token = localStorage.getItem("token");
    let toastId;
    try {
      if (typeof toast?.info === "function") {
        toastId = toast.info("Preparing download package...", { autoClose: false });
      }

      const response = await axiosInstance.post(
        `/api/documents/multiple-download`,
        { documentIds: fileIds, folderIds: folderIds },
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
        showApprovalToast(obj.message || "This action requires approval. Request sent to approver.");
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
      console.error("Multiple download error:", err);
      toast.error("Failed to download items.");
    }
  };

  const handleDownload = (fileId, filename) => {
    const token = localStorage.getItem("token");
    const url = `/api/documents/download/${fileId}`;
    axiosInstance
      .get(url, {
        responseType: "blob",
        headers: { Authorization: `Bearer ${token}` },
      })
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
        link.setAttribute("download", filename);
        document.body.appendChild(link);
        link.click();
        link.parentNode.removeChild(link);
      })
      .catch((err) => {
        console.error("Download error:", err);
        toast.error("Failed to download file.");
      });
  };

  const normalizeFile = (file) => {
    if (!file) return null;

    return {
      id: file.id ?? file.document_id ?? null,
      document_id: file.document_id ?? file.parent_id ?? null,
      version_number: file.version_number ?? file.versionNum ?? 0,
      file_type: file.file_type ?? (file.version_number && file.version_number !== 0 ? 'version' : 'original'),
      filename: file.filename ?? file.name,
      raw: file
    };
  };

  // const handlePreview = (file) => {
  //   const normalized = normalizeFile(file);
  //   if (!normalized || !normalized.id) {
  //     console.error('Cannot preview â€” missing file id', file);
  //     toast.error('Cannot preview this file (missing id).');
  //     return;
  //   }
  //   setPreviewingFile(normalized);
  // };
  const handlePreview = async (file) => {
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        "/api/documents/mark-open",
        {
          documentId: file.document_id || file.id,
          sharedId: file.shared_id || null,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
    } catch (err) {
      console.error("mark-open failed:", err);
    }

    const isVersion = Boolean(
      file.isVersion === true ||
      file.isVersion === 1 ||
      file.file_type === "version" ||
      (file.document_id && String(file.document_id) !== String(file.id))
    );

    setPreviewingFile({
      id: file.id,
      documentId: file.document_id || file.id,
      parentDocId: file.document_id || file.id,
      fileName: file.filename,
      versionNum: isVersion ? (file.version_number || 0) : 0,
      isVersion: isVersion,
      source: "general",
    });
  };


  const handleClosePreview = useCallback(() => {
    console.log('GENERAL CLOSE CALLED ')
    setPreviewingFile(null);
    setSidebarExplorerMode(false);
  }, []);

  useEffect(() => {
    if (previewingFile && setPreviewFilesInfo) {
      setPreviewFilesInfo({
        previewMode: true,
        files: allFiles,
        folders: folders,
        activeFileId: previewingFile.documentId,
        onFileClick: handlePreview,
        onRefresh: fetchDocuments
      });
    } else if (setPreviewFilesInfo) {
      setPreviewFilesInfo(null);
    }
    return () => {
      if (setPreviewFilesInfo) {
        setPreviewFilesInfo(null);
      }
    };
  }, [previewingFile, allFiles, folders, setPreviewFilesInfo]);

  const handleDelete = async (fileId) => {
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.delete(`/api/documents/${fileId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success("File deleted successfully!");
      setAllFiles((prevFiles) => prevFiles.filter((doc) => doc.id !== fileId));
    } catch (error) {
      console.error("Delete error:", error);
      toast.error("Failed to delete file.");
    }
  };

  const handleShare = (itemOrId, type = "file") => {
    if (typeof itemOrId === "object" && itemOrId !== null) {
      const inferredType =
        itemOrId.type ||
        (itemOrId.filename || itemOrId.mimetype ? "file" : "folder");

      setShareItem({
        ...itemOrId,
        id: itemOrId.id ?? itemOrId.document_id ?? null,
        type: inferredType,
        user_id: itemOrId.user_id || itemOrId.owner_id || selectedUserId,
        owner_id: itemOrId.owner_id || itemOrId.user_id || selectedUserId,
      });
      return;
    }

    let resolvedUserId = selectedUserId;
    if (type === "folder") {
      const currentFolders = currentFolderId ? currentSubfolders : folders;
      const foundFolder = currentFolders.find((f) => Number(f.id) === Number(itemOrId));
      if (foundFolder) {
        resolvedUserId = foundFolder.user_id || foundFolder.owner_id || selectedUserId;
      }
    } else {
      const currentFiles = allFiles.length > 0 ? allFiles : currentFolderFiles;
      const foundFile = currentFiles.find(
        (f) => Number(f.id) === Number(itemOrId) || Number(f.document_id) === Number(itemOrId)
      );
      if (foundFile) {
        resolvedUserId = foundFile.user_id || foundFile.owner_id || selectedUserId;
      }
    }

    setShareItem({
      id: itemOrId,
      type,
      user_id: resolvedUserId,
      owner_id: resolvedUserId,
    });
  };

  const fetchDocuments = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.get(`/api/documents`);
      const fetchedFiles = (response.data.files || []).map((file) => {
        if (file.expiry_date) {
          file.expired = new Date() >= new Date(file.expiry_date);
        }
        return file;
      });

      const fetchedFolders = response.data.folders || [];
      const sortedFiles = fetchedFiles.sort((a, b) => {
        if (a.is_pinned && !b.is_pinned) return -1;
        if (!a.is_pinned && b.is_pinned) return 1;
        return a.filename.localeCompare(b.filename);
      });

      setFiles(fetchedFiles);
      setAllFiles(fetchedFiles);
      setFolders(fetchedFolders);
      fetchApprovalStatus();

      const activeFolderId = currentFolderIdRef.current;
      const activeUserId = selectedUserIdRef.current;

      if (activeFolderId) {
        await Promise.all([
          fetchAdminSubfolders(activeFolderId),
          fetchAdminFolderFiles(activeFolderId),
        ]);
      } else if (activeUserId) {
        await fetchAdminRootFolders(activeUserId);
      } else {
        await fetchAdminUsersWithFolders();
      }
    } catch (error) {
      console.error("Error fetching documents:", error);
    }
  };

  useEffect(() => {
    fetchDocuments();

    const handleRealtimeUpdate = (data) => {
      console.log("Real-time update received on General page:", data);
      fetchDocuments();
    };

    const cleanup = subscribeDocumentUpdates(handleRealtimeUpdate);
    return cleanup;
  }, []);

  const handleRenameClick = (folderId, currentName) => {
    setSelectedFolder({ id: folderId, name: currentName });
    setShowRenameModal(true);
  };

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

  const buildFolderPath = (folderId) => {
    if (!folderId) return [];
    const path = [];
    let current = folders.find((f) => f.id === folderId);
    while (current) {
      path.unshift({ id: current.id, name: current.name });
      current = folders.find((f) => f.parent_id === current.id);
    }
    return path;
  };

  // Get all items for select all functionality
  const getAllItems = () => {
    const allFolders = currentFolderId ? currentSubfolders : folders;
    const allFiles = currentFolderFiles;

    const folderItems = allFolders.map(folder => ({
      id: folder.id,
      type: 'folder'
    }));

    const fileItems = allFiles.map(file => ({
      id: file.id,
      type: 'file'
    }));

    return [...folderItems, ...fileItems];
  };

  const handleToggleFavourite = async (file) => {
    const token = localStorage.getItem("token");
    try {
      const newVal = file.is_favourite ? 0 : 1;
      // await axiosInstance.put(
      //   `/api/favDocs/${file.id}/addFavDocuments`,
      //   { is_favourite: newVal },
      //   { headers: { Authorization: `Bearer ${token}` } }
      // );

      await axiosInstance.put(
        `/api/favDocs/${file.id}/addFavDocuments`,
        {
          is_favourite: newVal,
          isVersion: Boolean(
            file.isVersion === true ||
            file.isVersion === 1 ||
            file.file_type === "version" ||
            (file.document_id && String(file.document_id) !== String(file.id))
          ),
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      // update local state fast:
      setFiles((prev) =>
        prev.map((f) => (f.id === file.id ? { ...f, is_favourite: newVal } : f))
      );
      setAllFiles((prev) =>
        prev.map((f) => (f.id === file.id ? { ...f, is_favourite: newVal } : f))
      );
      toast.success(newVal ? "Added to favourites" : "Removed from favourites");
    } catch (err) {
      console.error(err);
      toast.error("Failed to update favourite");
    }
  };


  return (
    <div className="flex flex-col flex-1 h-full w-full bg-[#F8FAFC] overflow-y-auto min-h-0 p-[20px] pt-[22px]">
      <div>
        {!selectedUserId ? (
          <>
            <div className="flex justify-between items-center gap-2 mb-2 w-full">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-[15px] sm:text-[17px] md:text-[19px] font-bold text-[#111827] leading-none">
                  General (Admin View)
                </h1>
              </div>

              {userFolders.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] sm:text-[10.5px] font-bold text-gray-500 uppercase tracking-wider">
                    REGISTERED USERS
                  </span>
                  <span className="bg-blue-50 text-blue-600 text-[9.5px] sm:text-[10.5px] font-bold px-2 py-0.5 rounded-full">
                    {userFolders.length}
                  </span>
                </div>
              )}
            </div>
            <p className="text-[#8a9096] text-[11px] sm:text-[11.5px] mb-4 sm:mb-5 -mt-0.5 font-medium">
              Manage directory user privileges, access structures, and security credentials.
            </p>

            {/* âœ… Breadcrumb Navigation */}
            <div className="flex items-center mb-5 border-b border-gray-200 text-sm flex-wrap gap-1">
              <div>
                {folderPath.map((item, index) => (
                  <React.Fragment key={item.id || index}>
                    <span className="text-gray-500 font-normal mx-0.5 text-base leading-none">/</span>
                    <span
                      className="text-blue-600 cursor-pointer px-0.25 py-1.5 rounded transition-all duration-200 ease-in-out font-medium hover:bg-gray-100 hover:text-blue-700 bg-transparent border-none text-sm font-sans leading-normal"
                      onClick={async () => {
                        const newPath = folderPath.slice(0, index + 1);
                        setFolderPath(newPath);

                        if (item.type === "user") {
                          setSelectedUserId(item.id);
                          setCurrentFolderId(null);
                          setCurrentSubfolders([]);
                          setCurrentFolderFiles([]);
                          await fetchAdminRootFolders(item.id);
                        } else {
                          const targetId = Number(item.id);
                          setCurrentFolderId(targetId);
                          setCurrentSubfolders([]);
                          setCurrentFolderFiles([]);
                          await Promise.all([
                            fetchAdminSubfolders(targetId),
                            fetchAdminFolderFiles(targetId),
                          ]);
                        }
                      }}
                    >
                      {item.name}
                    </span>
                  </React.Fragment>
                ))}
              </div>

              <hr />

              {/* âœ… Back Button */}
              {(currentFolderId || selectedUserId) && (
                <div onClick={handleGoBack} className="inline-flex items-center px-4 py-2 bg-gray-50 border border-gray-300 rounded-md cursor-pointer text-sm font-medium text-blue-600 mb-5 transition-all duration-200 ease-in-out hover:bg-gray-100">
                  ← Back
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="-mt-1 mb-3 relative">
            {/* Bulk Selection Bar */}
            {selectedItems.length > 0 ? (
              <div className="relative z-[60] flex items-center justify-between bg-[#eff4fa] rounded-[8px] px-4 shadow-[0_2px_4px_rgba(0,0,0,0.05)] border border-blue-100 h-[38px] w-full mb-3 md:mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="bg-[#2962ff] text-white rounded-[4px] flex items-center justify-center w-[18px] h-[18px] shadow-sm">
                    <Check size={12} strokeWidth={3} />
                  </div>
                  <span className="font-bold text-[12px] text-[#202124]">
                    {selectedItems.length} {selectedItems.length === 1 ? "item" : "items"} selected
                  </span>
                  <span className="text-gray-300 mx-0.5">•</span>
                  <button
                    onClick={handleSelectAllVisible}
                    className="text-[#2962ff] hover:text-blue-800 text-[12px] font-medium bg-transparent border-none cursor-pointer"
                  >
                    Select all
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleMultipleShare}
                    className="flex items-center gap-1 cursor-pointer bg-white border border-gray-200 rounded-full px-2.5 py-1 text-[#3c4043] text-[11.5px] font-medium hover:bg-gray-50 shadow-sm transition-all"
                    title="Share selected items"
                  >
                    <Share2 size={13} className="text-gray-500" />
                    <span>Share</span>
                  </button>
                  <button
                    onClick={handleMultipleDownload}
                    className="flex items-center gap-1 cursor-pointer bg-white border border-gray-200 rounded-full px-2.5 py-1 text-[#3c4043] text-[11.5px] font-medium hover:bg-gray-50 shadow-sm transition-all"
                    title="Download selected items"
                  >
                    <Download size={13} className="text-gray-500" />
                    <span>Download</span>
                  </button>

                  <div className="w-[1px] h-4 bg-gray-300 mx-0.5"></div>

                  <button
                    onClick={handleDeselectAll}
                    className="bg-transparent border-none text-gray-500 hover:text-gray-800 cursor-pointer flex items-center justify-center p-0.5 rounded-full hover:bg-blue-100/50 transition-colors"
                    title="Clear selection"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
            ) : (
              /* Desktop Back Button (>= md:) */
              <div className="hidden md:flex mb-4 h-[38px] items-center">
                <button
                  onClick={() => {
                    setSelectedUserId(null);
                    setCurrentFolderId(null);
                    setCurrentSubfolders([]);
                    setCurrentFolderFiles([]);
                    setFolderPath([]);
                    fetchAdminUsersWithFolders();
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-white border border-[#e2e8f0] rounded-lg text-[12px] font-bold text-gray-800 hover:bg-gray-50 hover:border-gray-300 transition-all shadow-[0_1px_2px_rgba(0,0,0,0.03)] cursor-pointer inline-flex"
                >
                  <FiArrowLeft size={14} className="text-gray-700" />
                  <span>Back</span>
                </button>
              </div>
            )}

            {/* =========================================================
               DESKTOP VIEW: USER HEADER CARD (>= md:)
            ========================================================= */}
            {selectedUser && (
              <div className="hidden md:flex py-4 px-6 rounded-[24px] bg-white border border-[#e2e8f0] items-center justify-start gap-[45px] mb-5 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
                {/* Left Side: Avatar, Name, and Role Badge */}
                <div className="flex items-center gap-3.5 shrink-0">
                  {(() => {
                    const initials = selectedUser.username ? selectedUser.username.trim().charAt(0).toUpperCase() : "?";
                    const colors = [
                      'bg-blue-50 text-blue-700 border border-blue-100',
                      'bg-indigo-50 text-indigo-700 border border-indigo-100',
                      'bg-purple-50 text-purple-700 border border-purple-100',
                      'bg-pink-50 text-pink-700 border border-pink-100',
                      'bg-teal-50 text-teal-700 border border-teal-100'
                    ];
                    const colorIndex = (selectedUser.username ? selectedUser.username.charCodeAt(0) : 0) % colors.length;
                    const colorClass = colors[colorIndex];
                    return (
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 shadow-sm ${colorClass}`}>
                        {initials}
                      </div>
                    );
                  })()}

                  <div className="flex flex-col">
                    <div className="flex items-center gap-2.5">
                      <span className="font-bold text-gray-900 text-[16px] tracking-tight whitespace-nowrap">
                        {selectedUser.username}
                      </span>
                      {(() => {
                        const role = selectedUser.role ? selectedUser.role.toUpperCase() : "EDITOR";
                        let badgeColors = "bg-[#f3f4f6] text-[#4b5563]";
                        if (role === "SUPER ADMIN" || role === "ADMIN" || role === "OWNER") {
                          badgeColors = "bg-[#eff6ff] text-[#2563eb]";
                        } else if (role === "CO-ADMIN") {
                          badgeColors = "bg-[#e0f2fe] text-[#0284c7]";
                        } else if (role === "MANAGER") {
                          badgeColors = "bg-[#ecfdf5] text-[#059669]";
                        }
                        return (
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded-[6px] tracking-wide uppercase ${badgeColors}`}>
                            {role}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                {/* Profile-to-Stats Vertical Divider */}
                <div className="h-8 w-px bg-gray-200/80 shrink-0" />

                {/* Files Stat */}
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-[36px] h-[36px] rounded-[10px] bg-[#eff6ff] flex items-center justify-center text-[#2563eb] shadow-sm shrink-0">
                    <FileText size={16} className="text-[#2563eb]" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[16px] font-bold text-gray-900 leading-none">
                      {selectedUser.document_count || 0}
                    </span>
                    <span className="text-[11px] text-gray-400 font-medium mt-0.5">Files</span>
                  </div>
                </div>

                {/* Divider */}
                <div className="h-8 w-px bg-gray-200/80 shrink-0" />

                {/* Folders Stat */}
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-[36px] h-[36px] rounded-[10px] bg-[#fff7ed] flex items-center justify-center text-[#ea580c] shadow-sm shrink-0">
                    <FolderIcon size={16} className="text-[#ea580c]" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[16px] font-bold text-gray-900 leading-none">
                      {selectedUser.folder_count || 0}
                    </span>
                    <span className="text-[11px] text-gray-400 font-medium mt-0.5">Folders</span>
                  </div>
                </div>

                {/* Divider */}
                <div className="h-8 w-px bg-gray-200/80 shrink-0" />

                {/* Last Updated Stat */}
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-[36px] h-[36px] rounded-[10px] bg-[#ecfdf5] flex items-center justify-center text-[#10b981] shadow-sm shrink-0">
                    <Calendar size={16} className="text-[#10b981]" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[14px] font-bold text-gray-900 leading-none">
                      {(() => {
                        const allItems = [...(folders || []), ...(currentFolderFiles || [])];
                        if (allItems.length > 0) {
                          const dates = allItems.flatMap((item) => {
                            const itemDates = [];
                            if (item.updated_at) itemDates.push(new Date(item.updated_at).getTime());
                            if (item.upload_date) itemDates.push(new Date(item.upload_date).getTime());
                            if (item.created_at) itemDates.push(new Date(item.created_at).getTime());
                            return itemDates;
                          }).filter(t => t > 0 && !isNaN(t));

                          if (dates.length > 0) {
                            const latest = new Date(Math.max(...dates));
                            return latest.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + ", " + latest.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
                          }
                        }
                        return "Today, 10:47 AM";
                      })()}
                    </span>
                    <span className="text-[11px] text-gray-400 font-medium mt-0.5">Last Updated</span>
                  </div>
                </div>
              </div>
            )}

            {/* =========================================================
               MOBILE VIEW: COMPACT USER CARD (< md:)
            ========================================================= */}
            {selectedUser && (
              <div className="flex md:hidden p-3 sm:p-3.5 rounded-2xl bg-white border border-gray-200/80 items-center justify-between gap-3 mb-3 shadow-2xs">
                {/* Left: Avatar + Name + Role + Last Updated */}
                <div className="flex items-center gap-3 min-w-0">
                  {(() => {
                    const initials = selectedUser.username ? selectedUser.username.trim().charAt(0).toUpperCase() : "?";
                    const colors = [
                      'bg-blue-50 text-blue-700 border border-blue-100',
                      'bg-indigo-50 text-indigo-700 border border-indigo-100',
                      'bg-purple-50 text-purple-700 border border-purple-100',
                      'bg-pink-50 text-pink-700 border border-pink-100',
                      'bg-teal-50 text-teal-700 border border-teal-100'
                    ];
                    const colorIndex = (selectedUser.username ? selectedUser.username.charCodeAt(0) : 0) % colors.length;
                    const colorClass = colors[colorIndex];
                    return (
                      <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center text-sm sm:text-base font-bold shrink-0 shadow-xs ${colorClass}`}>
                        {initials}
                      </div>
                    );
                  })()}

                  <div className="flex flex-col min-w-0">
                    {/* Line 1: Name + Role */}
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      <span className="font-bold text-gray-900 text-xs sm:text-sm tracking-tight truncate">
                        {selectedUser.username}
                      </span>
                      {(() => {
                        const role = selectedUser.role ? selectedUser.role.toUpperCase() : "EDITOR";
                        let badgeColors = "bg-[#f3f4f6] text-[#4b5563]";
                        if (role === "SUPER ADMIN" || role === "ADMIN" || role === "OWNER") {
                          badgeColors = "bg-[#eff6ff] text-[#2563eb]";
                        } else if (role === "CO-ADMIN") {
                          badgeColors = "bg-[#e0f2fe] text-[#0284c7]";
                        } else if (role === "MANAGER") {
                          badgeColors = "bg-[#ecfdf5] text-[#059669]";
                        }
                        return (
                          <span className={`text-[8px] sm:text-[9px] font-bold px-1.5 sm:px-2 py-0.5 rounded-[6px] tracking-wide uppercase shrink-0 ${badgeColors}`}>
                            {role}
                          </span>
                        );
                      })()}
                    </div>

                    {/* Line 2: Last Updated */}
                    <div className="flex items-center gap-1 text-[10px] sm:text-[11px] text-gray-400 font-medium mt-0.5">
                      <Calendar size={11} className="text-emerald-500 shrink-0" />
                      <span className="truncate">
                        Last updated {(() => {
                          const allItems = [...(folders || []), ...(currentFolderFiles || [])];
                          if (allItems.length > 0) {
                            const dates = allItems.flatMap((item) => {
                              const itemDates = [];
                              if (item.updated_at) itemDates.push(new Date(item.updated_at).getTime());
                              if (item.upload_date) itemDates.push(new Date(item.upload_date).getTime());
                              if (item.created_at) itemDates.push(new Date(item.created_at).getTime());
                              return itemDates;
                            }).filter(t => t > 0 && !isNaN(t));

                            if (dates.length > 0) {
                              const latest = new Date(Math.max(...dates));
                              return latest.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
                            }
                          }
                          return "Today";
                        })()}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Folders & Files stats */}
                <div className="flex items-center gap-2 sm:gap-3.5 shrink-0 pl-1">
                  <div className="flex items-center gap-1">
                    <FolderIcon size={12} className="text-[#2563eb]" />
                    <span className="text-xs sm:text-sm font-bold text-gray-900 leading-none">{selectedUser.folder_count || 0}</span>
                    <span className="text-[10px] sm:text-[11px] text-gray-400 hidden xs:inline">{selectedUser.folder_count === 1 ? "Folder" : "Folders"}</span>
                  </div>
                  <div className="h-3 w-px bg-gray-200" />
                  <div className="flex items-center gap-1">
                    <FileText size={12} className="text-[#2563eb]" />
                    <span className="text-xs sm:text-sm font-bold text-gray-900 leading-none">{selectedUser.document_count || 0}</span>
                    <span className="text-[10px] sm:text-[11px] text-gray-400 hidden xs:inline">{selectedUser.document_count === 1 ? "File" : "Files"}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Filters Row (Responsive: on desktop flex-between with search, on mobile filters row + single line back/search) */}
            <div className="flex justify-between items-center flex-wrap gap-2.5 md:gap-4 mb-2.5 md:mb-5">
              {/* Document Type Filters */}
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                {(() => {
                  const getVisibleTypes = () => {
                    const activeTypes = (Array.isArray(selectedDocType) ? selectedDocType : [selectedDocType || "All"])
                      .map(t => t.toLowerCase())
                      .filter((t) => t !== "all" && t !== "all types" && derivedCurrentFileTypes.includes(t));

                    const visible = [...activeTypes];

                    for (const t of derivedCurrentFileTypes) {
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
                    return derivedCurrentFileTypes.filter(t => !visible.includes(t.toLowerCase()));
                  };

                  const getIconForType = (type, isActive) => {
                    if (type === "All") return null;
                    switch (type.toLowerCase()) {
                      case "pdf":
                        return <FileText size={12} className={isActive ? "text-white" : "text-red-500"} />;
                      case "word":
                        return <FileText size={12} className={isActive ? "text-white" : "text-blue-500"} />;
                      case "csv":
                        return <CsvSvgIcon size={12} opacity={isActive ? 1 : 0.8} />;
                      case "excel":
                        return <FileSpreadsheet size={12} className={isActive ? "text-white" : "text-green-600"} />;
                      case "ppt":
                        return <Presentation size={12} className={isActive ? "text-white" : "text-orange-500"} />;
                      case "image":
                        return <ImageIcon size={12} className={isActive ? "text-white" : "text-purple-600"} />;
                      case "text":
                        return <FileText size={12} className={isActive ? "text-white" : "text-slate-500"} />;
                      case "json":
                        return <JsonSvgIcon size={12} opacity={isActive ? 1 : 0.8} />;
                      default:
                        return <MoreHorizontal size={12} className={isActive ? "text-white" : "text-gray-500"} />;
                    }
                  };

                  return (
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap flex-1 pr-1 md:pr-2.5">
                      {/* Mobile Back Button (< md:) placed before "All" */}
                      <button
                        onClick={() => {
                          setSelectedUserId(null);
                          setCurrentFolderId(null);
                          setCurrentSubfolders([]);
                          setCurrentFolderFiles([]);
                          setFolderPath([]);
                          fetchAdminUsersWithFolders();
                        }}
                        className="flex md:hidden items-center gap-1 px-2.5 sm:px-3 text-[11px] sm:text-[11.5px] bg-white border border-gray-200/80 rounded-full font-semibold text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-all shadow-2xs cursor-pointer shrink-0 h-[26px]"
                      >
                        <FiArrowLeft size={12} className="text-gray-600" />
                        <span>Back</span>
                      </button>

                      {/* Visible pills */}
                      {["All", ...getVisibleTypes()].map((type, index) => {
                        const displayLabel = {
                          "All": "All",
                          "pdf": "Pdf",
                          "csv": "CSV",
                          "excel": "Excel",
                          "word": "Word",
                          "image": "Image",
                          "text": "Text",
                          "ppt": "Ppt",
                          "json": "JSON",
                          "other": "Others",
                        };

                        const isAllActive = Array.isArray(selectedDocType)
                          ? selectedDocType.map(t => t.toLowerCase()).includes("all")
                          : (selectedDocType || "All").toLowerCase() === "all";

                        const isActive = type === "All"
                          ? isAllActive
                          : (Array.isArray(selectedDocType)
                            ? selectedDocType.map(t => t.toLowerCase()).includes(type.toLowerCase())
                            : selectedDocType?.toLowerCase() === type.toLowerCase());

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
                            className={`flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 text-[11px] sm:text-[12px] cursor-pointer whitespace-nowrap transition-all duration-150 border h-[26px] md:h-[28px] ${isActive
                              ? "border-blue-600 bg-blue-600 text-white font-medium shadow-2xs md:shadow-sm"
                              : "border-gray-200/80 bg-white text-gray-500 font-medium hover:bg-gray-50 hover:text-gray-800"
                              }`}
                          >
                            {getIconForType(type, isActive)}
                            <span>{displayLabel[type] || type.charAt(0).toUpperCase() + type.slice(1)}</span>
                          </button>
                        );
                      })}

                      {/* "... more" popover button */}
                      {derivedCurrentFileTypes.length > 2 && (
                        <div ref={moreTypesDropdownRef} className="relative">
                          <button
                            ref={moreButtonRef}
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = moreButtonRef.current?.getBoundingClientRect();
                              if (rect) {
                                const popoverWidth = 220;
                                const left = Math.max(10, Math.min(rect.left + window.scrollX, window.innerWidth - popoverWidth - 10));
                                const top = rect.bottom + window.scrollY + 6;
                                setPopoverPos({ top, left });
                              }
                              const currentSelection = (Array.isArray(selectedDocType) ? selectedDocType : [selectedDocType || "All"])
                                .map((t) => (t || "").toLowerCase())
                                .filter((t) => t === "all" || t === "all types" || derivedCurrentFileTypes.includes(t));
                              setTempSelectedTypes(currentSelection.length ? currentSelection : ["All"]);
                              setShowMoreDocTypes((prev) => !prev);
                            }}
                            className={`flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 text-[11px] sm:text-[12px] cursor-pointer whitespace-nowrap transition-all duration-150 border h-[26px] md:h-[28px] ${showMoreDocTypes
                              ? "border-blue-600 bg-blue-50 text-blue-600 font-medium"
                              : "border-gray-200/80 bg-white text-gray-500 font-medium hover:bg-gray-50 hover:text-gray-700"
                              }`}
                          >
                            <MoreHorizontal size={12} />
                            <span>more</span>
                            {getHiddenTypes().length > 0 && (
                              <span className="bg-gray-200 text-gray-600 rounded-full text-[9px] sm:text-[10px] px-1.5 py-0.2 font-bold">
                                +{getHiddenTypes().length}
                              </span>
                            )}
                          </button>

                          {/* Portal */}
                          {showMoreDocTypes && ReactDOM.createPortal(
                            <div
                              ref={portalRef}
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                position: "absolute",
                                top: popoverPos.top,
                                left: popoverPos.left,
                                zIndex: 99999,
                                animation: "fadeSlideIn 0.15s ease-out",
                              }}
                              className="bg-white border border-gray-100 rounded-2xl shadow-[0_12px_48px_rgba(0,0,0,0.15)] w-[220px] max-w-[calc(100vw-20px)] p-4 text-left"
                            >
                              <div className="flex justify-between items-center mb-3">
                                <span className="text-xs font-bold text-gray-800">Filter by Type</span>
                                <button
                                  onClick={() => setTempSelectedTypes(["All"])}
                                  className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold bg-transparent border-none cursor-pointer"
                                >
                                  Clear all
                                </button>
                              </div>

                              <div className="text-[9px] font-bold text-gray-400 uppercase tracking-wider mb-2.5">
                                File Type
                              </div>

                              <div className="flex flex-col gap-1.5 mb-4 max-h-48 overflow-y-auto">
                                {[
                                  { key: "All", label: "All Types" },
                                  ...derivedCurrentFileTypes.map(t => ({
                                    key: t,
                                    label: {
                                      pdf: "PDF",
                                      word: "Word (DOCX)",
                                      excel: "Excel (XLSX)",
                                      ppt: "PowerPoint (PPTX)",
                                      csv: "CSV",
                                      image: "Image",
                                      text: "Text",
                                      json: "JSON",
                                      other: "Others",
                                    }[t] || (t.charAt(0).toUpperCase() + t.slice(1)),
                                  }))
                                ].map((opt) => {
                                  const isChecked = tempSelectedTypes.map(t => t.toLowerCase()).includes(opt.key.toLowerCase());
                                  return (
                                    <div
                                      key={opt.key}
                                      onClick={() => {
                                        if (opt.key === "All") {
                                          setTempSelectedTypes(["All"]);
                                        } else {
                                          let updated = [...tempSelectedTypes].filter(t => t.toLowerCase() !== "all");
                                          if (isChecked) {
                                            updated = updated.filter(t => t.toLowerCase() !== opt.key.toLowerCase());
                                            if (updated.length === 0) updated = ["All"];
                                          } else {
                                            updated.push(opt.key);
                                          }
                                          setTempSelectedTypes(updated);
                                        }
                                      }}
                                      className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-gray-600 hover:text-gray-900 font-medium py-1 px-2 rounded-lg hover:bg-gray-50 transition-colors"
                                    >
                                      <div className={`w-[15px] h-[15px] rounded-[4px] border flex items-center justify-center transition-all flex-shrink-0 ${isChecked
                                        ? "bg-blue-600 border-blue-600 text-white"
                                        : "bg-white border-gray-300"
                                        }`}>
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

                              <button
                                onClick={() => {
                                  const validTypes = tempSelectedTypes
                                    .map((t) => (t || "").toLowerCase())
                                    .filter((t) => derivedCurrentFileTypes.includes(t));
                                  setSelectedDocType(validTypes.length === 0 ? "All" : Array.from(new Set(validTypes)));
                                  setShowMoreDocTypes(false);
                                }}
                                className="w-full py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer border-none shadow-sm transition-colors text-center"
                              >
                                Apply Filters
                              </button>
                            </div>,
                            document.body
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Desktop Search Input (>= md:) */}
              <div className="hidden md:flex items-center gap-3">
                <div className="relative">
                  <Search size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder={`Search in ${selectedUser?.username || "user"}...`}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 pr-8 py-1.5 w-64 text-xs bg-white border border-gray-200 rounded-full outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all font-medium text-gray-700 placeholder-gray-400"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 bg-transparent border-none cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile Full-Width Search Bar (< md:) */}
            <div className="flex md:hidden items-center mb-3 w-full">
              <div className="relative w-full">
                <Search size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder={`Search in ${selectedUser?.username || "user"}...`}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-1.5 text-xs bg-white border border-gray-200 rounded-full outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all font-medium text-gray-700 placeholder-gray-400 shadow-2xs"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 bg-transparent border-none cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {loading && <p className="text-gray-600 text-sm">Loading...</p>}
        {error && <p className="text-red-500 font-medium">🚨 {error}</p>}

        {/* ✅ USER FOLDERS SECTION - Show when no user selected */}
        {!selectedUserId && !currentFolderId && userFolders.length > 0 && (
          <div className="mb-8">
            <div className="flex flex-wrap gap-3 sm:gap-4 justify-start items-start">
              {sortedUserFolders.map((user) => {
                const roleLower = (user.role || "").toLowerCase();
                const isOwner = roleLower === "owner" || roleLower === "super admin" || roleLower === "admin";
                const isCoAdmin = roleLower === "co-admin";

                // Highlight owner cards
                const isHighlighted = isOwner;

                const initials = user.username ? user.username.trim().charAt(0).toUpperCase() : "?";
                const colors = [
                  'bg-blue-50 text-blue-700 border border-blue-100',
                  'bg-indigo-50 text-indigo-700 border border-indigo-100',
                  'bg-purple-50 text-purple-700 border border-purple-100',
                  'bg-pink-50 text-pink-700 border border-pink-100',
                  'bg-teal-50 text-teal-700 border border-teal-100'
                ];
                const colorIndex = (user.username ? user.username.charCodeAt(0) : 0) % colors.length;
                const colorClass = colors[colorIndex];

                // Role badge classes
                let badgeClass = "bg-gray-100 text-gray-600";
                if (isOwner) {
                  badgeClass = "bg-[#eff6ff] text-[#2563eb]";
                } else if (isCoAdmin) {
                  badgeClass = "bg-[#e0f2fe] text-[#0284c7]";
                } else {
                  badgeClass = "bg-[#f3f4f6] text-[#4b5563]";
                }

                return (
                  <div
                    key={user.id}
                    onClick={() => handleUserFolderClick(user)}
                    className={`rounded-2xl md:rounded-[18px] transition-all duration-200 cursor-pointer border w-full sm:max-w-[320px] ${isHighlighted
                      ? "bg-[#eef4ff] border-[#2842ff] shadow-xs"
                      : "bg-white border-gray-200/80 hover:border-blue-300 shadow-2xs"
                      } p-3 sm:p-3.5 md:p-[18px] md:h-[110px] flex flex-row md:flex-col items-center md:items-stretch md:justify-between gap-3 md:gap-0 hover:shadow-md`}
                  >
                    {/* Mobile View Card (< md:) */}
                    <div className="flex md:hidden items-center gap-3 w-full">
                      {/* Big Capital Letter Avatar on Left */}
                      <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center text-sm sm:text-base font-bold shrink-0 shadow-xs ${colorClass}`}>
                        {initials}
                      </div>

                      {/* Right: Line 1 Name & Role, Line 2 Folders & Files Count */}
                      <div className="flex-1 min-w-0">
                        {/* Line 1: Name + Role */}
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-gray-900 truncate text-[13px] sm:text-[14px]">
                            {user.username}
                          </span>
                          <span className={`text-[8.5px] sm:text-[9px] font-bold px-1.5 sm:px-2 py-0.5 rounded-[6px] tracking-wide uppercase shrink-0 ${badgeClass}`}>
                            {user.role || "EDITOR"}
                          </span>
                        </div>

                        {/* Line 2: Folders & Files Count */}
                        <div className="flex items-center gap-2.5 text-[11px] sm:text-xs text-gray-500 mt-1">
                          <div className="flex items-center gap-1">
                            <FolderIcon size={12} className="text-[#2563eb]" />
                            <span className="font-bold text-gray-800">{user.folder_count || 0}</span>
                            <span className="text-gray-400">{user.folder_count === 1 ? "Folder" : "Folders"}</span>
                          </div>

                          <div className="h-3 w-px bg-gray-200" />

                          <div className="flex items-center gap-1">
                            <FileText size={12} className="text-[#2563eb]" />
                            <span className="font-bold text-gray-800">{user.document_count || 0}</span>
                            <span className="text-gray-400">{user.document_count === 1 ? "File" : "Files"}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Desktop View Card (>= md:) - Original Layout */}
                    <div className="hidden md:flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 shadow-sm ${colorClass}`}>
                        {initials}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-gray-900 truncate text-[14px]">
                            {user.username}
                          </span>
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded-[6px] tracking-wide uppercase ${badgeClass}`}>
                            {user.role || "EDITOR"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="hidden md:flex items-center gap-4 pl-1">
                      <div className="flex items-center gap-1.5">
                        <FolderIcon size={15} className="text-[#2563eb]" />
                        <span className="text-[15px] font-bold text-gray-900 leading-none">{user.folder_count || 0}</span>
                        <span className="text-[11.5px] text-gray-400">{user.folder_count === 1 ? "Folder" : "Folders"}</span>
                      </div>

                      <div className="h-4 w-px bg-gray-200/80 mx-1" />

                      <div className="flex items-center gap-1.5">
                        <FileText size={15} className="text-[#2563eb]" />
                        <span className="text-[15px] font-bold text-gray-900 leading-none">{user.document_count || 0}</span>
                        <span className="text-[11.5px] text-gray-400">{user.document_count === 1 ? "File" : "Files"}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* New Breadcrumb */}
        {selectedUserId && (
          <div className="flex items-center gap-2 mb-3 w-full">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              {folderPath.length > 1 && (
                <>
                  <span
                    className="text-[11.5px] text-gray-400 cursor-pointer hover:text-blue-500 transition-colors"
                    onClick={async () => {
                      if (!selectedUserId) return;
                      setCurrentFolderId(null);
                      setCurrentSubfolders([]);
                      setFolderPath((prev) => (prev.length > 0 ? [prev[0]] : prev));
                      await fetchAdminRootFolders(selectedUserId);
                    }}
                  >
                    Root Folder
                  </span>
                  <span className="text-gray-300 text-[11px] select-none">›</span>
                </>
              )}
              {folderPath.slice(1).map((f, idx) => (
                <span key={f.id || idx} className="flex items-center gap-1 min-w-0">
                  {idx > 0 && <span className="text-gray-300 text-[11px] select-none">›</span>}
                  {idx < folderPath.length - 2 ? (
                    <span
                      className="text-[11.5px] text-gray-400 cursor-pointer hover:text-blue-500 transition-colors truncate max-w-[120px]"
                      onClick={async () => {
                        const newPath = folderPath.slice(0, idx + 2);
                        setFolderPath(newPath);
                        const targetId = Number(f.id);
                        setCurrentFolderId(targetId);
                        setCurrentSubfolders([]);
                        setCurrentFolderFiles([]);
                        await Promise.all([
                          fetchAdminSubfolders(targetId),
                          fetchAdminFolderFiles(targetId),
                        ]);
                      }}
                      title={f.name}
                    >
                      {f.name}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 bg-[#eff4fa] border border-[#d3e3fd] text-[#0b57d0] text-[11px] font-medium px-2.5 py-0.5 rounded-full max-w-[180px] truncate" title={f.name}>
                      {f.name}
                    </span>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* ✅ FOLDERS AND FILES IN SINGLE TABLE */}
        {selectedUserId && (
          viewMode === "list" ? (
            <FolderTable
              folders={folders.length > 0 ? folders : filteredFoldersList}
              filteredFiles={filteredFilesList}
              filteredFolders={filteredFoldersList}
              currentFolderId={currentFolderId}
              groupByType={groupByType}
              allFiles={allFiles.length > 0 ? allFiles : filteredFilesList}
              selectedItems={selectedItems}
              visibleFolders={filteredFoldersList}
              visibleFiles={filteredFilesList}
              handleCheckboxChange={handleCheckboxChange}
              setSelectedItems={setSelectedItems}
              openMenuId={openMenuId}
              setOpenMenuId={setOpenMenuId}
              handleOpenFolder={handleFolderClick}
              handleShare={handleShare}
              handleRenameClick={handleRenameClick}
              handleFolderDownload={handleFolderDownload}
              handleDeleteFolder={() => { }}
              handleDownload={handleDownload}
              handleDelete={handleDelete}
              handlePreview={handlePreview}
              handleMoveClick={handleMoveClick}
              handleCopyClick={handleCopyClick}
              handlePin={() => { }}
              fetchVersions={() => { }}
              setShowUploadModal={() => { }}
              sortOrder={sortOrder}
              setSortOrder={setSortOrder}
              sortField={sortField}
              setSortField={setSortField}
              source="general"
              isSuperAdmin={isSuperAdmin}
              containerStyle={{ maxHeight: "calc(100vh - 315px)" }}
              axiosInstance={axiosInstance}
              useUpload={useUpload}
              toast={toast}
              approvalStatusMap={approvalStatusMap}
              onRefreshApprovalStatus={fetchApprovalStatus}
              onDetailsClick={(item) => setDetailsModalItem(item)}
            />
          ) : (
            // Grid View (keep existing grid view)
            <div>
              {/* Select All Checkbox Bar for Grid View */}
              <div className="flex items-center px-3 py-2 bg-gray-50 rounded-lg mb-3 border border-gray-200 gap-2.5">
                <input
                  type="checkbox"
                  checked={
                    (() => {
                      const visibleFolders = filteredFoldersList;
                      const visibleFiles = filteredFilesList;
                      if (visibleFolders.length === 0 && visibleFiles.length === 0) return false;
                      return (
                        visibleFolders.every((folder) =>
                          selectedItems.some(
                            (item) => Number(item.id) === Number(folder.id) && item.type === "folder"
                          )
                        ) &&
                        visibleFiles.every((file) =>
                          selectedItems.some(
                            (item) => Number(item.id) === Number(file.id) && item.type === "file"
                          )
                        )
                      );
                    })()
                  }
                  onChange={(e) => {
                    const visibleFolders = filteredFoldersList;
                    const visibleFiles = filteredFilesList;
                    if (e.target.checked) {
                      const toSelect = [
                        ...visibleFolders.map((f) => ({ id: Number(f.id), type: "folder" })),
                        ...visibleFiles.map((f) => ({ id: Number(f.id), type: "file" })),
                      ];
                      setSelectedItems((prev) => {
                        const existingKeys = new Set(prev.map((i) => `${i.type}-${i.id}`));
                        const newItems = toSelect.filter((i) => !existingKeys.has(`${i.type}-${i.id}`));
                        return [...prev, ...newItems];
                      });
                    } else {
                      const displayedIds = new Set([
                        ...visibleFolders.map((f) => Number(f.id)),
                        ...visibleFiles.map((f) => Number(f.id)),
                      ]);
                      setSelectedItems((prev) =>
                        prev.filter((i) => !displayedIds.has(Number(i.id)))
                      );
                    }
                  }}
                  className="w-4 h-4 cursor-pointer"
                />
                <span className="text-sm text-gray-700 font-normal">
                  Select All
                </span>
              </div>

              {filteredFoldersList.length === 0 && filteredFilesList.length === 0 ? (
                <div className="text-center text-gray-500 py-10 text-sm">
                  This folder is empty
                </div>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-4 px-6 py-5 overflow-y-auto h-[calc(100vh-200px)] content-start">
                  {combinedGridItems.map((item) => {
                    if (item.isFolder) {
                      const folder = item;
                      return (
                        <div
                          key={`folder-${folder.id}`}
                          className="bg-white border border-gray-200 rounded-lg p-2 flex flex-col items-center justify-center text-center cursor-pointer h-[85px] w-[110px] relative"
                          onClick={() => handleFolderClick(folder)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setOpenMenuId(`f-${folder.id}`);
                            setMenuPosition({ x: e.clientX, y: e.clientY });
                          }}
                        >
                          {/* CHECKBOX */}
                          <input
                            type="checkbox"
                            checked={selectedItems.some(
                              (it) => it.id === folder.id && it.type === "folder"
                            )}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              e.stopPropagation();
                              handleCheckboxChange(folder.id, "folder");
                            }}
                            className="absolute top-1.5 left-1.5 z-10 w-3.5 h-3.5 cursor-pointer"
                          />
                          <Folder
                            key={folder.id}
                            id={folder.id}
                            name={folder.name}
                            size={folder.size}
                            iconOnly
                            onFolderClick={() => handleFolderClick(folder)}
                            onDelete={(id) => console.log("Delete folder", id)}
                            onShare={() => handleShare(folder, "folder")}
                            onDownload={(id, name) => handleFolderDownload(id, name || folder.name)}
                            openMenuId={openMenuId}
                            setOpenMenuId={setOpenMenuId}
                            onRename={handleRenameClick}
                            onMove={handleMoveClick}
                            onCopy={handleCopyClick}
                            onRightClick={(e, folderItem) => {
                              e.preventDefault();
                              setOpenMenuId(`f-${folderItem.id}`);
                              setMenuPosition({ x: e.clientX, y: e.clientY });
                            }}
                            menuPosition={menuPosition}
                            onClose={handleClosePreview}
                            axiosInstance={axiosInstance}
                            API_URL={API_URL}
                            RAG_URL={RAG_URL}
                            useUpload={useUpload}
                            toast={toast}
                          />
                          <div className="text-xs mt-1">
                            {folder.name}
                          </div>
                        </div>
                      );
                    } else {
                      const file = item;
                      return (
                        <div
                          key={`file-${file.id}`}
                          className="bg-white border border-gray-200 rounded-lg p-2 flex flex-col items-center justify-center text-center cursor-pointer h-[85px] w-[110px] relative"
                          onClick={() => handlePreview(file)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setOpenMenuId(`d-${file.id}`);
                            setMenuPosition({ x: e.clientX, y: e.clientY });
                          }}
                        >
                          {/* CHECKBOX */}
                          <input
                            type="checkbox"
                            checked={selectedItems.some(
                              (it) => it.id === file.id && it.type === "file"
                            )}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              e.stopPropagation();
                              handleCheckboxChange(file.id, "file");
                            }}
                            className="absolute top-1.5 left-1.5 z-10 w-3.5 h-3.5 cursor-pointer"
                          />
                          <File
                            key={file.id}
                            file={file}
                            view="compact"
                            iconOnly
                            onDownload={handleDownload}
                            onDelete={handleDelete}
                            onPreview={handlePreview}
                            onShare={() => handleShare(file)}
                            onMove={handleMoveClick}
                            onCopy={handleCopyClick}
                            menuPosition={menuPosition}
                            openMenuId={openMenuId}
                            setOpenMenuId={setOpenMenuId}
                            axiosInstance={axiosInstance}
                            RAG_URL={RAG_URL}
                            API_URL={API_URL}
                            useUpload={useUpload}
                            toast={toast}
                            onUploadVersion={fetchDocuments}
                          />
                          <div
                            title={file.name || file.filename}
                            className="text-[13px] font-medium max-w-full truncate"
                          >
                            {file.name || file.filename}
                          </div>

                          <div className="text-[10px] text-gray-400">
                            {new Date(file.upload_date).toLocaleDateString()}
                          </div>
                        </div>
                      );
                    }
                  })}
                </div>
              )}
            </div>
          )
        )}

        {!loading &&
          !error &&
          !selectedUserId &&
          !currentFolderId &&
          userFolders.length === 0 && (
            <p className="text-center text-gray-600 p-10">
              No users with folders found
            </p>
          )}

        {!loading &&
          !error &&
          selectedUserId &&
          folders.length === 0 &&
          currentSubfolders.length === 0 &&
          currentFolderFiles.length === 0 && (
            <p className="text-center text-gray-600 p-10">
              No folders found for this user
            </p>
          )}
      </div>

      {/* Share Modal */}
      <ShareModal
        isOpen={shareItem.id !== null}
        onClose={() => setShareItem({ id: null, type: null })}
        fileId={shareItem.type === "file" ? shareItem.id : null}
        folderId={shareItem.type === "folder" ? shareItem.id : null}
        isVersion={shareItem?.isVersion || false}
        versionNumber={shareItem?.versionNumber || 0}
        multipleItems={shareItem.multiple || []}
        shareItem={shareItem}
        ownerUserId={selectedUserId || shareItem?.user_id || shareItem?.owner_id}
        setShareItem={setShareItem}
        setSelectedItems={setSelectedItems}
        axiosInstance={axiosInstance}
        API_URL={API_URL}
        RAG_URL={RAG_URL}
        useUpload={useUpload}
        toast={toast}
      />

      {/* Move Modal */}
      <MoveModal
        isOpen={showMoveModal}
        onClose={() => setShowMoveModal(false)}
        folders={folders}
        file={selectedFileToMove}
        handleConfirmMove={handleConfirmMove}
        targetFolderId={targetFolderId}
        setTargetFolderId={setTargetFolderId}
        currentFolderId={currentFolderId}
        fetchDocuments={fetchDocuments}
        axiosInstance={axiosInstance}
        toast={toast}
      />

      {/* Copy Modal */}
      <CopyModal
        isOpen={showCopyModal}
        onClose={() => {
          setShowCopyModal(false);
          setFileToCopy(null);
          setTargetFolderIdForCopy(null);
        }}
        folders={folders}
        fetchDocuments={fetchDocuments}
        file={fileToCopy}
        handleConfirmCopy={handleConfirmCopy}
        targetFolderId={targetFolderIdForCopy}
        setTargetFolderId={setTargetFolderIdForCopy}
        axiosInstance={axiosInstance}
        toast={toast}
      />

      {previewingFile && (
        <div className="fixed inset-0 lg:absolute lg:inset-0 z-[100] flex bg-[#f5f6f7]">
          <DocumentViewer
            documentId={previewingFile.documentId}
            parentDocId={previewingFile.parentDocId}
            fileName={previewingFile.fileName}
            versionNum={previewingFile.versionNum}
            isVersion={previewingFile.isVersion}
            source={previewingFile.source}
            onClose={handleClosePreview}
            axiosInstance={axiosInstance}
            setAccessToken={setAccessToken}
            API_URL={API_URL}
            RAG_URL={RAG_URL}
            toast={toast}
            setIsMobileSidebarOpen={setIsMobileSidebarOpen}
          />
        </div>
      )}

      {/* 🔹 Details Modal for General View */}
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
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-sm shrink-0">
                  {detailsModalItem.isFolder ? "📁" : "📄"}
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-gray-800 truncate" title={detailsModalItem.filename || detailsModalItem.name}>
                  {detailsModalItem.filename || detailsModalItem.name}
                </h3>
              </div>
              <button
                onClick={() => setDetailsModalItem(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors border-none bg-transparent cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="py-3.5 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Type</span>
                <span className="text-gray-800 font-semibold uppercase">
                  {detailsModalItem.isFolder
                    ? "Folder"
                    : (detailsModalItem.file_type || detailsModalItem.mimetype?.split("/")[1] || "Document")}
                </span>
              </div>
              {!detailsModalItem.isFolder && (
                <div className="flex justify-between items-center py-1 border-b border-gray-50">
                  <span className="text-gray-500 font-medium">Size</span>
                  <span className="text-gray-800 font-semibold">
                    {(() => {
                      const bytes = detailsModalItem.size;
                      if (!bytes || bytes === 0) return "0 B";
                      const k = 1024;
                      const sizes = ["B", "KB", "MB", "GB", "TB"];
                      const i = Math.floor(Math.log(bytes) / Math.log(k));
                      return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
                    })()}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Date Modified</span>
                <span className="text-gray-800 font-semibold text-right">
                  {detailsModalItem.upload_date || detailsModalItem.updated_at || detailsModalItem.created_at
                    ? new Date(detailsModalItem.upload_date || detailsModalItem.updated_at || detailsModalItem.created_at).toLocaleString()
                    : "--"}
                </span>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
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
    </div>
  );
};

export default General;
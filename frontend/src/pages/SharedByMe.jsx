import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useOutletContext } from "react-router-dom";
import { FiArrowLeft, FiX, FiInfo } from "react-icons/fi";
import {
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileText,
  FileSpreadsheet,
  Presentation,
  Image as ImageIcon,
  MoreHorizontal,
  Folder as FolderIcon,
  Share2,
  Download,
  Trash2,
  Eye,
  MoreVertical,
  Users,
  User,
  Globe,
  Shield,
  ShieldAlert,
  RotateCcw,
  Mail,
} from "lucide-react";
import ShareModal from "../components/modals/ShareModal";
import DocumentViewer from "../components/viewer/DocumentViewer";
import { showApprovalToast } from "../utils/approvalToast";
import { computeFolderSizes, formatFileSize } from "../utils/folderSizeHelper";
import { subscribeDocumentUpdates } from "../utils/documentSync";

import WordIcon from "../assets/icons/word-icon.png";
import ExcelIcon from "../assets/icons/excel-icon.png";
import PdfIcon from "../assets/icons/pdf-icon.png";
import PptIcon from "../assets/icons/ppt-icon.png";
import TxtIcon from "../assets/icons/txt-icon.png";
import CsvIcon from "../assets/icons/csv-icon.png";
import ImgIcon from "../assets/icons/img-icon.png";
import { CsvSvgIcon, JsonSvgIcon } from "../components/file/fileIconHelper";

const SharedByMe = ({ axiosInstance, API_URL, RAG_URL, useUpload, toast, onPreviewChange }) => {
  const { setPreviewFilesInfo, setIsMobileSidebarOpen } = useOutletContext() || {};
  const [sharedItems, setSharedItems] = useState({ folders: [], files: [], currentFolder: null });
  const [externalShares, setExternalShares] = useState([]);
  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [folderPath, setFolderPath] = useState([]);
  const [loading, setLoading] = useState(true);
  const [previewingFile, setPreviewingFile] = useState(null);

  useEffect(() => {
    onPreviewChange?.(Boolean(previewingFile));
    return () => {
      onPreviewChange?.(false);
    };
  }, [previewingFile, onPreviewChange]);
  const [shareItem, setShareItem] = useState({ id: null, type: null });
  const [, setSidebarExplorerMode] = useState(false);
  const [, setSelectedItems] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState("ascending");
  const [sortField, setSortField] = useState("name");
  const [shareFilter, setShareFilter] = useState("all"); // 'all' | 'direct' | 'team' | 'external'
  const [selectedDocType, setSelectedDocType] = useState("All");
  const [showMoreDocTypes, setShowMoreDocTypes] = useState(false);
  const [tempSelectedTypes, setTempSelectedTypes] = useState(["All"]);
  const [detailsModalItem, setDetailsModalItem] = useState(null);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const moreTypesDropdownRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = () => {
      setOpenActionMenuId(null);
    };
    window.addEventListener("click", handleOutsideClick);
    return () => window.removeEventListener("click", handleOutsideClick);
  }, []);

  const aggregateItemsByID = useCallback((items) => {
    const aggregated = {};

    items.forEach((item) => {
      const id = item.id;
      if (!aggregated[id]) {
        aggregated[id] = {
          ...item,
          shared_to_names: Array.isArray(item.shared_to_names) ? [...item.shared_to_names] : [],
          shared_to_emails: Array.isArray(item.shared_to_emails) ? [...item.shared_to_emails] : [],
          shared_to_user_ids: item.shared_to_user_id ? [item.shared_to_user_id] : [],
          group_ids: item.group_id ? [item.group_id] : [],
          share_ids: item.share_id ? [item.share_id] : [],
          roles: Array.isArray(item.roles) ? [...item.roles] : (item.role ? [item.role] : []),
          shared_to_groups: Array.isArray(item.shared_to_groups) ? [...item.shared_to_groups] : [],
          is_team_share: Boolean(item.is_team_share),
          is_direct_share: Boolean(item.is_direct_share),
        };
      } else {
        if (item.shared_to_user_id && !aggregated[id].shared_to_user_ids.includes(item.shared_to_user_id)) {
          aggregated[id].shared_to_user_ids.push(item.shared_to_user_id);
        }
        if (item.group_id && !aggregated[id].group_ids.includes(item.group_id)) {
          aggregated[id].group_ids.push(item.group_id);
        }
        if (item.share_id && !aggregated[id].share_ids.includes(item.share_id)) {
          aggregated[id].share_ids.push(item.share_id);
        }
      }

      // Check group / team info
      const gName = item.group_name || item.groupName;
      const gId = item.group_id || item.groupId;

      if (gName || gId) {
        aggregated[id].is_team_share = true;
        if (gName && !aggregated[id].shared_to_groups.some(g => g.name === gName || (gId && g.id === gId))) {
          aggregated[id].shared_to_groups.push({ id: gId, name: gName });
        }
      }

      // Direct recipient info
      if (item.shared_to_name && !aggregated[id].shared_to_names.includes(item.shared_to_name)) {
        if (!gName && !gId) {
          aggregated[id].is_direct_share = true;
        }
        aggregated[id].shared_to_names.push(item.shared_to_name);
      }
      if (item.shared_to_email && !aggregated[id].shared_to_emails.includes(item.shared_to_email)) {
        aggregated[id].shared_to_emails.push(item.shared_to_email);
      }

      if (item.role && !aggregated[id].roles.includes(item.role)) {
        aggregated[id].roles.push(item.role);
      }
    });

    return Object.values(aggregated).map((item) => {
      const isTeam = Boolean(item.is_team_share || (item.shared_to_groups && item.shared_to_groups.length > 0));
      const isDirect = Boolean(item.is_direct_share || (item.shared_to_names && item.shared_to_names.length > 0 && !isTeam));
      return {
        ...item,
        shared_to_count: item.shared_to_names.length + item.shared_to_groups.length,
        role: item.roles[0] || item.role || "Viewer",
        is_team_share: isTeam,
        is_direct_share: isDirect,
      };
    });
  }, []);

  const fetchSharedByMe = useCallback(
    async (folderId = null) => {
      try {
        setLoading(true);

        // Also fetch external shares
        try {
          const extRes = await axiosInstance.get("/api/documents/external-shares-by-me");
          setExternalShares(extRes.data || []);
        } catch (e) {
          console.error("Error fetching external shares:", e);
        }

        if (folderId) {
          const response = await axiosInstance.get(`/api/documents/shared-folder-contents/${folderId}`);
          const data = response.data;

          const aggregatedFolders = aggregateItemsByID(data.folders || []);
          const aggregatedFiles = aggregateItemsByID(data.files || []);

          setSharedItems({
            folders: aggregatedFolders,
            files: aggregatedFiles,
            currentFolder: data.folder,
          });
        } else {
          const documentsResponse = await axiosInstance.get("/api/documents/shared-by-me");
          const foldersResponse = await axiosInstance.get("/api/documents/shared-folders-by-me");

          const documents = documentsResponse.data || [];
          const folders = foldersResponse.data || [];

          const aggregatedDocuments = aggregateItemsByID(documents);
          const aggregatedFolders = aggregateItemsByID(folders);

          setSharedItems({
            folders: aggregatedFolders,
            files: aggregatedDocuments,
            currentFolder: null,
          });
        }
      } catch (err) {
        console.error("Error fetching shared by me items:", err);
        toast.error("Failed to load shared items");
      } finally {
        setLoading(false);
      }
    },
    [aggregateItemsByID, axiosInstance, toast]
  );

  const handleUpdateInternalRole = async (item, newRole) => {
    try {
      const isFolder = item.type === "folder";
      const recipientId = item.shared_to_user_ids?.[0] || item.shared_to_user_id || item.group_ids?.[0] || item.group_id;
      const recipientType = (item.group_ids && item.group_ids.length > 0) || item.group_id ? "group" : "user";

      await axiosInstance.put("/api/documents/share-permission", {
        itemType: isFolder ? "folder" : "file",
        itemId: item.id || item.document_id || item.folder_id,
        targetId: recipientId,
        targetType: recipientType,
        recipientId: recipientId,
        recipientType: recipientType,
        shareId: item.share_id || item.share_ids?.[0],
        role: newRole,
      });

      toast.success(`Permission updated to ${newRole}`);
      fetchSharedByMe(currentFolderId);
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error updating internal permission:", err);
      toast.error(err.response?.data?.message || "Failed to update permission");
    }
  };

  const handleUpdateExternalShareRole = async (shareId, newRole) => {
    try {
      await axiosInstance.put(`/api/documents/external-share-permission/${shareId}`, {
        role: newRole,
      });
      toast.success(`External share permission updated to ${newRole}`);
      fetchSharedByMe(currentFolderId);
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error updating external share role:", err);
      toast.error(err.response?.data?.message || "Failed to update permission");
    }
  };

  const handleRevokeExternalShare = async (shareId, email) => {
    if (!window.confirm(`Revoke external access for ${email || "this share"}?`)) return;
    try {
      await axiosInstance.post(`/api/documents/revoke-external-share/${shareId}`);
      toast.success("External share access revoked");
      fetchSharedByMe(currentFolderId);
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error revoking external share:", err);
      toast.error(err.response?.data?.message || "Failed to revoke access");
    }
  };

  const handleRestoreExternalShare = async (shareId, email) => {
    try {
      await axiosInstance.post(`/api/documents/restore-external-share/${shareId}`);
      toast.success("External share access restored");
      fetchSharedByMe(currentFolderId);
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error restoring external share:", err);
      toast.error(err.response?.data?.message || "Failed to restore access");
    }
  };

  const handleDeleteExternalShare = async (shareId) => {
    if (!window.confirm("Delete external share record?")) return;
    try {
      await axiosInstance.delete(`/api/documents/external-share/${shareId}`);
      toast.success("External share record deleted");
      fetchSharedByMe(currentFolderId);
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error deleting external share:", err);
      toast.error(err.response?.data?.message || "Failed to delete external share");
    }
  };

  useEffect(() => {
    fetchSharedByMe(currentFolderId);
  }, [fetchSharedByMe, currentFolderId]);

  useEffect(() => {
    const handleUpdate = () => {
      fetchSharedByMe(currentFolderId);
    };

    const unsubscribe = subscribeDocumentUpdates(handleUpdate);
    return () => unsubscribe();
  }, [fetchSharedByMe, currentFolderId]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        moreTypesDropdownRef.current &&
        !moreTypesDropdownRef.current.contains(event.target)
      ) {
        setShowMoreDocTypes(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleFolderClick = (folder) => {
    const folderId = folder.id;
    const folderName = folder.name;

    if (folderId) {
      setFolderPath((prev) => [...prev, { id: folderId, name: folderName }]);
      setCurrentFolderId(folderId);
    }
  };

  const handleGoBack = () => {
    const newPath = [...folderPath];
    newPath.pop();
    setFolderPath(newPath);

    const lastFolder = newPath[newPath.length - 1];
    setCurrentFolderId(lastFolder ? lastFolder.id : null);
  };

  const handleBreadcrumbClick = (index) => {
    const newPath = folderPath.slice(0, index + 1);
    setFolderPath(newPath);

    const folder = newPath[newPath.length - 1];
    setCurrentFolderId(folder ? folder.id : null);
  };

  const handlePreview = (file) => {
    setPreviewingFile({
      documentId: file.document_id || file.id,
      parentDocId: file.document_id || file.id,
      fileName: file.filename || file.name,
      versionNum: null,
      isVersion: false,
      isShared: false,
      sharedId: null,
      source: "shared",
    });
  };

  useEffect(() => {
    if (previewingFile && setPreviewFilesInfo) {
      setPreviewFilesInfo({
        previewMode: true,
        files: sharedItems.files || [],
        folders: sharedItems.folders || [],
        activeFileId: previewingFile.documentId,
        onFileClick: handlePreview,
        onRefresh: () => fetchSharedByMe(currentFolderId)
      });
    } else if (setPreviewFilesInfo) {
      setPreviewFilesInfo(null);
    }
    return () => {
      if (setPreviewFilesInfo) {
        setPreviewFilesInfo(null);
      }
    };
  }, [previewingFile, sharedItems, currentFolderId, setPreviewFilesInfo]);

  const handleDownload = async (fileId, filename) => {
    try {
      const response = await axiosInstance.get(`/api/documents/download/${fileId}`, {
        responseType: "blob",
      });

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
      window.URL.revokeObjectURL(fileUrl);
    } catch (err) {
      console.error("Download error:", err);
      toast.error("Failed to download file");
    }
  };

  const handleShare = (id, type) => {
    if (typeof id === "object") {
      setShareItem(id);
    } else {
      setShareItem({ id, type });
    }
  };

  const handleUnshare = async (itemId, itemType) => {
    try {
      if (itemType === "file") {
        await axiosInstance.delete(`/api/documents/unshare-document/${itemId}`);
      } else {
        await axiosInstance.delete(`/api/documents/unshare-folder/${itemId}`);
      }

      toast.success("Item unshared successfully");
      fetchSharedByMe(currentFolderId);
    } catch (err) {
      console.error("Unshare error:", err);
      toast.error("Failed to unshare item");
    }
  };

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
    return Array.from(new Set((sharedItems.files || []).map((f) => getTypeFromFile(f)))).filter(
      (t) => t !== "other"
    );
  }, [sharedItems.files, getTypeFromFile]);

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

  const getRoleClass = (value) => {
    const role = (value || "Viewer").toLowerCase();
    if (role === "owner" || role === "editor") return "bg-[#f1f5ff] text-[#2f6df6]";
    if (role === "viewer") return "bg-[#f6f7f8] text-[#6b7280]";
    if (role === "commenter") return "bg-[#fff7e8] text-[#e37400]";
    return "bg-[#f6f7f8] text-[#6b7280]";
  };

  const getStatusLabel = (item = {}) => {
    if (item.is_external) {
      if (item.is_revoked) return "Revoked";
      if (item.expires_at && new Date(item.expires_at).getTime() < Date.now()) return "Expired";
      return "Active";
    }

    const rawStatus =
      item.view_status ||
      item.viewStatus ||
      item.open_status ||
      item.openStatus;

    if (rawStatus) {
      const normalized = String(rawStatus).trim().toLowerCase();
      if (normalized.includes("not")) return "Not viewed";
      if (normalized.includes("view") || normalized.includes("open") || normalized.includes("seen")) {
        return "Viewed";
      }
    }

    const viewedCount = Number(
      item.viewed_count ||
      item.viewedCount ||
      item.opened_count ||
      item.openedCount ||
      item.open_count ||
      item.openCount ||
      0
    );

    if (viewedCount > 0) return "Viewed";

    if (item.status) {
      const norm = String(item.status).trim().toLowerCase();
      if (norm.includes("not")) return "Not viewed";
      if (norm.includes("view") || norm.includes("open") || norm.includes("seen")) {
        return "Viewed";
      }
    }

    return "Not viewed";
  };

  const getStatusClass = (value) => {
    const status = (value || "").toLowerCase();
    if (status.includes("revoked") || status.includes("expired")) return "bg-[#ffebee] text-[#d32f2f]";
    if (status.includes("active")) return "bg-[#e8f5e9] text-[#2e7d32]";
    if (status.includes("not")) return "bg-[#fff8e7] text-[#cc8b00]";
    if (status.includes("view")) return "bg-[#e6f9e8] text-[#179c3a]";
    return "bg-[#f5f6f7] text-[#6b7280]";
  };

  const folderSizesMap = useMemo(() => {
    return computeFolderSizes(sharedItems.folders || [], sharedItems.files || []);
  }, [sharedItems.folders, sharedItems.files]);

  const sortedFolders = useMemo(() => {
    const arr = (sharedItems.folders || []).map((f) => ({
      ...f,
      type: "folder",
      isFolder: true,
      size: folderSizesMap.get(Number(f.id)) || 0,
      folder_size: folderSizesMap.get(Number(f.id)) || 0,
    }));
    return arr;
  }, [sharedItems.folders, folderSizesMap]);

  const counts = useMemo(() => {
    const isFolderTeam = Boolean(sharedItems.currentFolder?.is_team_share);
    const isFolderDirect = Boolean(sharedItems.currentFolder?.is_direct_share);

    const allItems = [...(sharedItems.folders || []), ...(sharedItems.files || [])];
    const direct = allItems.filter(item => item.is_direct_share || (currentFolderId && isFolderDirect)).length;
    const team = allItems.filter(item => item.is_team_share || (currentFolderId && isFolderTeam)).length;
    return {
      all: allItems.length + (externalShares?.length || 0),
      direct,
      team,
      external: externalShares.length,
    };
  }, [sharedItems.folders, sharedItems.files, sharedItems.currentFolder, currentFolderId, externalShares]);

  const filteredExternalShares = useMemo(() => {
    let list = externalShares.map((ext) => {
      const targetEmail =
        ext.recipient_email ||
        ext.email ||
        (ext.shared_to_email && ext.shared_to_email !== "Public Link" ? ext.shared_to_email : "Public Link");

      return {
        id: ext.item_id || ext.document_id || ext.folder_id || ext.id,
        share_id: ext.id,
        name: ext.name || ext.item_name || ext.filename || (ext.item_type === "folder" || ext.folder_id ? "Shared Folder" : "Shared File"),
        filename: ext.filename || ext.name || ext.item_name,
        type: ext.item_type || (ext.folder_id ? "folder" : "file"),
        isFolder: ext.item_type === "folder" || !!ext.folder_id,
        size: ext.size || 0,
        role: ext.role || "Viewer",
        shared_to_names: [targetEmail],
        shared_to_emails: [targetEmail],
        shared_to_name: targetEmail,
        shared_to_email: targetEmail,
        recipient_email: targetEmail,
        is_external: true,
        is_revoked: ext.is_revoked === 1,
        expires_at: ext.expires_at || ext.expiry_date,
        created_at: ext.created_at,
        updated_at: ext.updated_at,
      };
    });

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (item) =>
          (item.name || "").toLowerCase().includes(q) ||
          (item.shared_to_email || "").toLowerCase().includes(q)
      );
    }

    return list;
  }, [externalShares, searchQuery]);

  const filteredFiles = useMemo(() => {
    let list = [...(sharedItems.files || [])];
    const isFolderTeam = Boolean(sharedItems.currentFolder?.is_team_share);
    const isFolderDirect = Boolean(sharedItems.currentFolder?.is_direct_share);

    if (shareFilter === "direct") {
      list = list.filter((f) => f.is_direct_share || (currentFolderId && isFolderDirect));
    } else if (shareFilter === "team") {
      list = list.filter((f) => f.is_team_share || (currentFolderId && isFolderTeam));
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
          valA = new Date(a.updated_at || a.created_at || 0).getTime();
          valB = new Date(b.updated_at || b.created_at || 0).getTime();
          return (valA - valB) * order;
        case "size":
          valA = Number(a.size || 0);
          valB = Number(b.size || 0);
          return (valA - valB) * order;
        case "shared_to":
          valA = (a.shared_to_names?.[0] || a.shared_to_name || "").toLowerCase();
          valB = (b.shared_to_names?.[0] || b.shared_to_name || "").toLowerCase();
          return valA.localeCompare(valB) * order;
        case "role":
          valA = (a.role || "").toLowerCase();
          valB = (b.role || "").toLowerCase();
          return valA.localeCompare(valB) * order;
        case "status":
          valA = getStatusLabel(a).toLowerCase();
          valB = getStatusLabel(b).toLowerCase();
          return valA.localeCompare(valB) * order;
        default:
          valA = (a.filename || a.name || "").toLowerCase();
          valB = (b.filename || b.name || "").toLowerCase();
          return valA.localeCompare(valB) * order;
      }
    });

    return list;
  }, [sharedItems.files, sharedItems.currentFolder, currentFolderId, shareFilter, searchQuery, isAllTypeActive, selectedDocType, getTypeFromFile, sortOrder, sortField]);

  const filteredFolders = useMemo(() => {
    if (!isAllTypeActive) return [];
    let list = [...sortedFolders];
    const isFolderTeam = Boolean(sharedItems.currentFolder?.is_team_share);
    const isFolderDirect = Boolean(sharedItems.currentFolder?.is_direct_share);

    if (shareFilter === "direct") {
      list = list.filter((f) => f.is_direct_share || (currentFolderId && isFolderDirect));
    } else if (shareFilter === "team") {
      list = list.filter((f) => f.is_team_share || (currentFolderId && isFolderTeam));
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter((f) => (f.name || "").toLowerCase().includes(q));
    }
    return list;
  }, [sortedFolders, sharedItems.currentFolder, currentFolderId, shareFilter, searchQuery, isAllTypeActive]);

  const combinedItems = useMemo(() => {
    if (shareFilter === "external") {
      const order = sortOrder === "ascending" ? 1 : -1;
      return [...filteredExternalShares].sort((a, b) => {
        let valA, valB;
        switch (sortField) {
          case "date":
            valA = new Date(a.created_at || 0).getTime();
            valB = new Date(b.created_at || 0).getTime();
            return (valA - valB) * order;
          case "shared_to":
            valA = (a.shared_to_email || "").toLowerCase();
            valB = (b.shared_to_email || "").toLowerCase();
            return valA.localeCompare(valB) * order;
          case "role":
            valA = (a.role || "").toLowerCase();
            valB = (b.role || "").toLowerCase();
            return valA.localeCompare(valB) * order;
          case "status":
            valA = getStatusLabel(a).toLowerCase();
            valB = getStatusLabel(b).toLowerCase();
            return valA.localeCompare(valB) * order;
          case "name":
          default:
            valA = (a.name || "").toLowerCase();
            valB = (b.name || "").toLowerCase();
            return valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' }) * order;
        }
      });
    }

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
      ...(shareFilter === "all" ? filteredExternalShares : []),
    ];

    const order = sortOrder === "ascending" ? 1 : -1;
    return rawItems.sort((a, b) => {
      let valA, valB;
      switch (sortField) {
        case "date":
          valA = new Date(a.updated_at || a.created_at || a.upload_date || 0).getTime();
          valB = new Date(b.updated_at || b.created_at || b.upload_date || 0).getTime();
          return (valA - valB) * order;
        case "size":
          valA = Number(a.size !== undefined && a.size !== null ? a.size : (a.folder_size || 0));
          valB = Number(b.size !== undefined && b.size !== null ? b.size : (b.folder_size || 0));
          return (valA - valB) * order;
        case "shared_to":
          valA = (a.shared_to_names?.[0] || a.shared_to_name || "").toLowerCase();
          valB = (b.shared_to_names?.[0] || b.shared_to_name || "").toLowerCase();
          return valA.localeCompare(valB) * order;
        case "role":
          valA = (a.role || "").toLowerCase();
          valB = (b.role || "").toLowerCase();
          return valA.localeCompare(valB) * order;
        case "status":
          valA = getStatusLabel(a).toLowerCase();
          valB = getStatusLabel(b).toLowerCase();
          return valA.localeCompare(valB) * order;
        case "name":
        default:
          valA = (a.filename || a.name || "").toLowerCase();
          valB = (b.filename || b.name || "").toLowerCase();
          return valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' }) * order;
      }
    });
  }, [shareFilter, filteredExternalShares, filteredFolders, filteredFiles, folderSizesMap, sortOrder, sortField]);

  const getFileIcon = (item) => {
    if (item.type === "folder" || item.isFolder) {
      return (
        <div
          className="flex items-center justify-center w-7 h-7 rounded-[10px] shrink-0"
          style={{
            backgroundColor: item.color ? `${item.color}15` : "rgba(255, 215, 0, 0.15)"
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill={item.color ? `${item.color}30` : "rgba(255, 215, 0, 0.3)"}
            stroke={item.color || "#FFD700"}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
        </div>
      );
    }

    const filename = item.filename || item.name || "";
    let iconImg = <img src={TxtIcon} alt="File" className="w-[14px] h-[14px] object-contain inline-block align-middle" />;

    if (filename.match(/\.(csv)$/i)) iconImg = <CsvSvgIcon size={16} />;
    else if (filename.match(/\.(json)$/i)) iconImg = <JsonSvgIcon size={16} />;
    else if (filename.match(/\.(pdf)$/i)) iconImg = <img src={PdfIcon} alt="PDF" className="w-[14px] h-[14px] object-contain inline-block align-middle" />;
    else if (filename.match(/\.(doc|docx)$/i)) iconImg = <img src={WordIcon} alt="Word" className="w-[14px] h-[14px] object-contain inline-block align-middle" />;
    else if (filename.match(/\.(xls|xlsx)$/i)) iconImg = <img src={ExcelIcon} alt="Excel" className="w-[14px] h-[14px] object-contain inline-block align-middle" />;
    else if (filename.match(/\.(ppt|pptx)$/i)) iconImg = <img src={PptIcon} alt="PowerPoint" className="w-[14px] h-[14px] object-contain inline-block align-middle" />;
    else if (filename.match(/\.(txt)$/i)) iconImg = <img src={TxtIcon} alt="Text" className="w-[14px] h-[14px] object-contain inline-block align-middle" />;
    else if (filename.match(/\.(jpg|jpeg|png|gif|webp|bmp|svg|tiff)$/i)) iconImg = <img src={ImgIcon} alt="Image" className="w-[14px] h-[14px] object-contain inline-block align-middle" />;

    return (
      <div className="flex items-center justify-center w-7 h-7 rounded-[10px] shrink-0 bg-gray-50 border border-gray-100">
        <span className="flex items-center justify-center shrink-0">
          {iconImg}
        </span>
      </div>
    );
  };

  const formatDisplayName = (name = "") => {
    const clean = (name || "").trim();
    if (!clean) return "";
    return clean
      .split(/\s+/)
      .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ""))
      .join(" ");
  };

  const getAvatarInitial = (name = "") => {
    const clean = (name || "").trim();
    if (!clean) return "U";
    return clean.charAt(0).toUpperCase();
  };

  const getSharedToNames = (item = {}) => {
    const names = Array.isArray(item.shared_to_names) ? item.shared_to_names.filter(Boolean) : [];
    const list = names.length > 0 ? names : (item.shared_to_name ? [item.shared_to_name] : []);
    return list.map((n) => formatDisplayName(n));
  };

  return (
    <main
      className={`flex h-full min-h-0 flex-1 flex-col overflow-hidden relative ${previewingFile ? "p-0" : "px-2 sm:px-[10px] py-1.5 sm:py-3"
        }`}
    >
      <div className="mb-3 sm:mb-4 shrink-0">
        <div className="mb-2 sm:mb-4 flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {currentFolderId && (
              <button
                onClick={handleGoBack}
                className="flex items-center justify-center rounded-md border-none bg-transparent p-1 text-[#1a73e8] transition-colors hover:bg-blue-50 cursor-pointer"
              >
                <FiArrowLeft size={16} />
              </button>
            )}

            <h1 className="m-0 text-sm sm:text-base md:text-[18px] font-bold text-[#111827] tracking-tight leading-tight">Shared by me</h1>

            {folderPath.length > 0 && (
              <div className="flex items-center gap-1">
                {folderPath.map((item, index) => (
                  <React.Fragment key={item.id || index}>
                    <span className="select-none text-[11px] text-gray-300">{">"}</span>
                    <button
                      className={`rounded px-1 leading-none transition-colors cursor-pointer border-none bg-transparent ${index === folderPath.length - 1
                        ? "border border-blue-100 bg-blue-50 py-0.5 text-[10.5px] font-semibold text-blue-700"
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
          </div>
          <p className="m-0 text-[10.5px] sm:text-[12px] text-gray-500 font-medium">
            Access files and folders shared by you to individuals and teams.
          </p>
        </div>

        {/* Share Category Sub-Tabs */}
        <div className="mb-2.5 flex flex-wrap items-center gap-1.5 p-0.5 bg-gray-100/90 rounded-xl w-fit border border-gray-200/60">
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
            <span>Team Shares</span>
            <span className={`px-1.5 py-0.2 text-[9.5px] rounded-full font-bold ${shareFilter === "team" ? "bg-purple-100 text-purple-700" : "bg-gray-200/80 text-gray-600"}`}>
              {counts.team}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShareFilter("external")}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer border-none ${shareFilter === "external"
              ? "bg-white text-emerald-900 shadow-xs"
              : "bg-transparent text-gray-500 hover:text-gray-800"
              }`}
          >
            <Globe size={12} className={shareFilter === "external" ? "text-emerald-600" : "text-gray-400"} />
            <span>External Shares</span>
            <span className={`px-1.5 py-0.2 text-[9.5px] rounded-full font-bold ${shareFilter === "external" ? "bg-emerald-100 text-emerald-700" : "bg-gray-200/80 text-gray-600"}`}>
              {counts.external || 0}
            </span>
          </button>
        </div>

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
                  onClick={() => {
                    const currentSelection = Array.isArray(selectedDocType)
                      ? selectedDocType
                      : [selectedDocType || "All"];
                    setTempSelectedTypes(currentSelection);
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

                {showMoreDocTypes && (
                  <div className="absolute left-0 top-full mt-1.5 z-[99999] w-[220px] rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-[0_12px_48px_rgba(0,0,0,0.18)]">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-800">Filter by Type</span>
                      <button
                        onClick={() => setTempSelectedTypes(["All"])}
                        className="border-none bg-transparent text-[10px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        Clear all
                      </button>
                    </div>

                    <div className="mb-2.5 text-[9px] font-bold uppercase tracking-wider text-gray-400">
                      File Type
                    </div>

                    <div className="mb-4 flex max-h-48 flex-col gap-1.5 overflow-y-auto">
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
                      onClick={() => {
                        const validTypes = tempSelectedTypes
                          .map((t) => (t || "").toLowerCase())
                          .filter((t) => derivedCurrentFileTypes.includes(t));
                        setSelectedDocType(
                          validTypes.length === 0 ? "All" : Array.from(new Set(validTypes))
                        );
                        setShowMoreDocTypes(false);
                      }}
                      className="w-full rounded-full border-none bg-blue-600 py-2 text-center text-[11px] font-semibold text-white transition-colors hover:bg-blue-700 cursor-pointer"
                    >
                      Apply Filters
                    </button>
                  </div>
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
                  className="bg-white pl-3 sm:pl-6 pr-2 sm:pr-4 py-2.5 sm:py-3 text-left text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096] cursor-pointer hover:bg-slate-50/60 transition-colors select-none min-w-[160px] sm:min-w-[220px] w-auto"
                  onClick={() => {
                    if (sortField === "name") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("name"); setSortOrder("ascending"); }
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Name</span>
                    {sortField === "name"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </div>
                </th>
                <th
                  className="hidden lg:table-cell bg-white px-3 sm:px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096] cursor-pointer hover:bg-slate-50/60 transition-colors select-none w-24"
                  onClick={() => {
                    if (sortField === "size") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("size"); setSortOrder("ascending"); }
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Size</span>
                    {sortField === "size"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </div>
                </th>
                <th
                  className="hidden sm:table-cell bg-white px-3 sm:px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096] cursor-pointer hover:bg-slate-50/60 transition-colors select-none w-32 sm:w-44"
                  onClick={() => {
                    if (sortField === "shared_to") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("shared_to"); setSortOrder("ascending"); }
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Shared To</span>
                    {sortField === "shared_to"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </div>
                </th>
                <th
                  className="hidden md:table-cell bg-white px-3 sm:px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096] cursor-pointer hover:bg-slate-50/60 transition-colors select-none w-24"
                  onClick={() => {
                    if (sortField === "role") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("role"); setSortOrder("ascending"); }
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Role</span>
                    {sortField === "role"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </div>
                </th>
                <th
                  className="hidden md:table-cell bg-white px-3 sm:px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096] cursor-pointer hover:bg-slate-50/60 transition-colors select-none w-28 sm:w-32"
                  onClick={() => {
                    if (sortField === "status") setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    else { setSortField("status"); setSortOrder("ascending"); }
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Status</span>
                    {sortField === "status"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </div>
                </th>
                <th className="bg-white pl-1 pr-3 sm:pl-4 sm:pr-6 py-2.5 sm:py-3 text-right text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8a9096] w-[76px] md:w-[220px] lg:w-[250px] select-none">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && combinedItems.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-4 py-16 text-center text-sm text-gray-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-8 h-8 rounded-full border-2 border-blue-600 border-t-transparent animate-spin" />
                      <span className="text-xs text-gray-500 font-medium">Loading shared items...</span>
                    </div>
                  </td>
                </tr>
              ) : combinedItems.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center justify-center gap-2 text-gray-400">
                      <div className="w-12 h-12 rounded-2xl bg-gray-50 flex items-center justify-center text-gray-300 border border-gray-100">
                        {shareFilter === "team" ? <Users size={24} className="text-purple-400" /> : <Share2 size={24} className="text-blue-400" />}
                      </div>
                      <p className="text-sm font-semibold text-gray-700 m-0">
                        {searchQuery
                          ? "No matching items found"
                          : shareFilter === "team"
                            ? "No items shared with teams"
                            : shareFilter === "direct"
                              ? "No items shared directly with users"
                              : "No shared items yet"}
                      </p>
                      <p className="text-xs text-gray-400 m-0 max-w-sm">
                        {searchQuery
                          ? "Try searching with a different keyword or clear the search filter."
                          : "Items you share with users or teams will appear here."}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                combinedItems.map((item) => {
                  const names = getSharedToNames(item);
                  const visibleNames = names.slice(0, 3);
                  const extraCount = Math.max(0, names.length - visibleNames.length);
                  const roleLabel = item.role || "Viewer";
                  const statusLabel = getStatusLabel(item);

                  return (
                    <tr
                      key={item.is_external ? `ext-${item.share_id}` : `${item.type}-${item.id}`}
                      className="cursor-pointer border-b border-gray-100/50 h-[46px] text-[11.5px] text-[#5f6368] transition-colors hover:bg-[#fafcff]"
                      onClick={() => {
                        if (item.type === "folder") {
                          handleFolderClick(item);
                        } else {
                          handlePreview(item);
                        }
                      }}
                    >
                      <td className="pl-3 sm:pl-6 pr-2 sm:pr-4 py-2 min-w-[160px] sm:min-w-[220px] overflow-hidden">
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                          {getFileIcon(item)}
                          <div className="min-w-0 flex-1 overflow-hidden">
                            <span className="block truncate font-medium text-[#202124]" title={item.filename || item.name}>
                              {item.filename || item.name}
                            </span>
                            {/* Mobile subline: Shared To, Role and Size */}
                            <div className="flex sm:hidden items-center gap-1.5 mt-0.5 min-w-0 text-[10px] text-gray-400">
                              {item.is_external ? (
                                <span className="inline-flex items-center gap-1 text-[10px] text-blue-700 font-medium truncate max-w-[140px]" title={item.shared_to_email || "Public Link"}>
                                  <Mail size={10} className="text-blue-500 shrink-0" />
                                  <span className="truncate">{item.shared_to_email || "Public Link"}</span>
                                </span>
                              ) : item.shared_to_groups && item.shared_to_groups.length > 0 ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 font-semibold text-[9.5px]">
                                  <Users size={9} className="text-purple-600" />
                                  <span className="truncate max-w-[80px]">
                                    {item.shared_to_groups.map(g => g.name).join(", ")}
                                  </span>
                                </span>
                              ) : (
                                <span className="truncate max-w-[110px]">
                                  {names.length > 0 ? `To: ${names.join(", ")}` : "Not shared"}
                                </span>
                              )}
                              <span>•</span>
                              <span className={`px-1 rounded text-[9.5px] font-semibold ${getRoleClass(roleLabel)}`}>
                                {roleLabel}
                              </span>
                              {item.is_external && item.is_revoked && (
                                <>
                                  <span>•</span>
                                  <span className="text-[9.5px] font-bold text-rose-600 bg-rose-50 px-1 rounded">Revoked</span>
                                </>
                              )}
                              {item.type !== "folder" && (
                                <>
                                  <span>•</span>
                                  <span>{formatFileSize(item.size)}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="hidden lg:table-cell px-3 sm:px-4 py-2 text-[11px] w-24">
                        {formatFileSize(item.size !== undefined && item.size !== null ? item.size : item.folder_size)}
                      </td>

                      <td className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] w-32 sm:w-44">
                        <div className="flex flex-col gap-1 min-w-0">
                          {item.is_external ? (
                            <div className="flex items-center gap-1.5 min-w-0" title={item.shared_to_email || "Public Link"}>
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-50 text-blue-600 shrink-0 border border-blue-200">
                                <Mail size={11} />
                              </span>
                              <div className="truncate text-gray-800 font-semibold text-[11px]">
                                {item.shared_to_email && item.shared_to_email !== "Public Link" ? (
                                  <span className="text-blue-700 hover:text-blue-900">{item.shared_to_email}</span>
                                ) : (
                                  <span className="text-gray-400 italic">Public Link</span>
                                )}
                              </div>
                            </div>
                          ) : item.shared_to_groups && item.shared_to_groups.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1 min-w-0">
                              {item.shared_to_groups.map((grp, gIdx) => (
                                <span
                                  key={`${grp.name}-${gIdx}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/60 font-bold text-[10px] shrink-0"
                                  title={`Shared to Team: ${grp.name}`}
                                >
                                  <Users size={10} className="text-purple-600 shrink-0" />
                                  <span className="truncate max-w-[90px]">{grp.name}</span>
                                </span>
                              ))}
                              {item.is_direct_share && names.length > 0 && (
                                <span className="text-[9.5px] text-gray-400 font-medium">
                                  +{names.length} direct
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="relative inline-flex group">
                              <div className="flex items-center">
                                {visibleNames.length > 0 ? (
                                  visibleNames.map((name, index) => (
                                    <span
                                      key={`${name}-${index}`}
                                      className={`flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-[#202124] text-[10px] font-semibold text-white ${index > 0 ? "-ml-1.5" : ""}`}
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
                              </div>

                              {names.length > 0 && (
                                <div className="pointer-events-none invisible absolute left-0 top-full z-20 mt-1.5 w-[180px] rounded-lg border border-gray-200 bg-white p-1.5 opacity-0 shadow-lg transition-all duration-150 group-hover:visible group-hover:opacity-100">
                                  <div className="max-h-40 overflow-auto">
                                    {names.map((name, idx) => (
                                      <div key={`${name}-tooltip-${idx}`} className="flex items-center gap-2 rounded px-1.5 py-1 text-[10.5px] text-gray-700">
                                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#202124] text-[9px] font-semibold text-white">
                                          {getAvatarInitial(name)}
                                        </span>
                                        <span className="truncate">{name}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="hidden md:table-cell px-3 sm:px-4 py-2 w-28">
                        {item.is_external ? (
                          <select
                            value={roleLabel}
                            disabled={item.is_revoked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleUpdateExternalShareRole(item.share_id, e.target.value)}
                            className="text-[10.5px] font-semibold text-gray-700 bg-white border border-gray-200 hover:border-gray-300 rounded px-1.5 py-0.5 outline-none cursor-pointer shadow-2xs transition"
                          >
                            <option value="Viewer">Viewer</option>
                            <option value="Editor">Editor</option>
                            <option value="Owner">Owner</option>
                          </select>
                        ) : (
                          <select
                            value={roleLabel}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleUpdateInternalRole(item, e.target.value)}
                            className="text-[10.5px] font-semibold text-gray-700 bg-white border border-gray-200 hover:border-gray-300 rounded px-1.5 py-0.5 outline-none cursor-pointer shadow-2xs transition"
                          >
                            <option value="Viewer">Viewer</option>
                            <option value="Editor">Editor</option>
                            <option value="Owner">Owner</option>
                          </select>
                        )}
                      </td>

                      <td className="hidden md:table-cell px-3 sm:px-4 py-2.5 w-28 sm:w-32 whitespace-nowrap">
                        <span className={`inline-flex items-center justify-center whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-semibold leading-none ${getStatusClass(statusLabel)}`}>
                          {statusLabel}
                        </span>
                      </td>

                      <td className="pl-1 pr-3 sm:pl-4 sm:pr-6 py-2.5 relative w-[76px] md:w-[220px] lg:w-[250px] text-right shrink-0 whitespace-nowrap">
                        {/* Mobile Actions Menu (< 768px) */}
                        {(() => {
                          const actionMenuTargetId = item.is_external ? `ext-${item.share_id}` : `${item.type}-${item.id}`;
                          return (
                            <div className="flex md:hidden items-center justify-end gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (item.type === "folder") handleFolderClick(item);
                                  else handlePreview(item);
                                }}
                                className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                                title="View"
                              >
                                <Eye size={14} />
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenActionMenuId((prev) => (prev === actionMenuTargetId ? null : actionMenuTargetId));
                                }}
                                className="w-6 h-6 hover:bg-gray-100 active:bg-gray-200 rounded-full text-gray-500 hover:text-gray-800 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center -mr-1"
                                title="Actions"
                              >
                                <MoreVertical size={15} />
                              </button>

                              {openActionMenuId === actionMenuTargetId && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-2 top-9 z-[60] w-56 rounded-xl border border-gray-100 bg-white py-1.5 text-left shadow-[0_10px_35px_rgba(15,23,42,0.18)] animate-in fade-in zoom-in-95 duration-100"
                                >
                                  {/* Mobile Info Header: Size, Status & Role Selector */}
                                  <div className="px-3 py-2 border-b border-gray-100 bg-gray-50/70 rounded-t-xl mb-1 text-[11px] space-y-1.5">
                                    <div className="flex justify-between items-center text-gray-500">
                                      <span className="text-[10px] font-semibold uppercase text-gray-400">Size:</span>
                                      <span className="font-medium text-gray-700">{item.type === "folder" ? "--" : formatFileSize(item.size)}</span>
                                    </div>
                                    <div className="flex justify-between items-center text-gray-500">
                                      <span className="text-[10px] font-semibold uppercase text-gray-400">Status:</span>
                                      <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold ${getStatusClass(statusLabel)}`}>{statusLabel}</span>
                                    </div>
                                    {/* 🔹 Interactive Role / Permission Selector in Mobile Menu */}
                                    <div className="flex justify-between items-center pt-1 border-t border-gray-200/60">
                                      <span className="text-[10px] font-semibold uppercase text-gray-500">Role:</span>
                                      {item.is_external ? (
                                        <select
                                          value={roleLabel}
                                          disabled={item.is_revoked}
                                          onClick={(e) => e.stopPropagation()}
                                          onChange={(e) => {
                                            handleUpdateExternalShareRole(item.share_id, e.target.value);
                                          }}
                                          className="text-[10.5px] font-semibold text-gray-800 bg-white border border-gray-300 rounded px-1.5 py-0.5 outline-none cursor-pointer focus:ring-1 focus:ring-blue-500 shadow-2xs"
                                        >
                                          <option value="Viewer">Viewer</option>
                                          <option value="Editor">Editor</option>
                                          <option value="Owner">Owner</option>
                                        </select>
                                      ) : (
                                        <select
                                          value={roleLabel}
                                          onClick={(e) => e.stopPropagation()}
                                          onChange={(e) => {
                                            handleUpdateInternalRole(item, e.target.value);
                                          }}
                                          className="text-[10.5px] font-semibold text-gray-800 bg-white border border-gray-300 rounded px-1.5 py-0.5 outline-none cursor-pointer focus:ring-1 focus:ring-blue-500 shadow-2xs"
                                        >
                                          <option value="Viewer">Viewer</option>
                                          <option value="Editor">Editor</option>
                                          <option value="Owner">Owner</option>
                                        </select>
                                      )}
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    className="flex w-full items-center gap-2 px-3.5 py-1.5 text-left text-[12px] font-normal transition border-none bg-transparent text-gray-700 hover:bg-gray-50 cursor-pointer"
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      setDetailsModalItem(item);
                                    }}
                                  >
                                    <FiInfo className="text-[13px] text-indigo-500 shrink-0" />
                                    Details & Permissions
                                  </button>

                                  {item.is_external ? (
                                    <>
                                      {item.is_revoked ? (
                                        <button
                                          type="button"
                                          className="flex w-full items-center gap-2 px-3.5 py-1.5 text-left text-[12px] font-semibold transition border-none bg-transparent text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                                          onClick={() => {
                                            setOpenActionMenuId(null);
                                            handleRestoreExternalShare(item.share_id, item.shared_to_email);
                                          }}
                                        >
                                          <RotateCcw size={13} className="text-emerald-600 shrink-0" />
                                          <span>Restore Access</span>
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          className="flex w-full items-center gap-2 px-3.5 py-1.5 text-left text-[12px] font-semibold transition border-none bg-transparent text-red-600 hover:bg-red-50/50 cursor-pointer"
                                          onClick={() => {
                                            setOpenActionMenuId(null);
                                            handleRevokeExternalShare(item.share_id, item.shared_to_email);
                                          }}
                                        >
                                          <Trash2 className="text-[13px] text-red-500 shrink-0" />
                                          <span>Revoke Access</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="flex w-full items-center gap-2 px-3.5 py-1.5 text-left text-[12px] font-normal transition border-none bg-transparent text-gray-600 hover:bg-gray-50 cursor-pointer"
                                        onClick={() => {
                                          setOpenActionMenuId(null);
                                          handleDeleteExternalShare(item.share_id);
                                        }}
                                      >
                                        <Trash2 className="text-[13px] text-gray-400 shrink-0" />
                                        <span>Delete Share</span>
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        className="flex w-full items-center gap-2 px-3.5 py-1.5 text-left text-[12px] font-normal transition border-none bg-transparent text-gray-700 hover:bg-gray-50 cursor-pointer"
                                        onClick={() => {
                                          setOpenActionMenuId(null);
                                          handleShare(item);
                                        }}
                                      >
                                        <Share2 className="text-[13px] text-blue-500 shrink-0" />
                                        Share
                                      </button>

                                      <button
                                        type="button"
                                        className="flex w-full items-center gap-2 px-3.5 py-1.5 text-left text-[12px] font-normal transition border-none bg-transparent text-red-600 hover:bg-red-50/50 cursor-pointer"
                                        onClick={() => {
                                          setOpenActionMenuId(null);
                                          handleUnshare(item.id, item.type);
                                        }}
                                      >
                                        <Trash2 className="text-[13px] text-red-500 shrink-0" />
                                        Unshare
                                      </button>
                                    </>
                                  )}

                                  {item.type === "file" && (
                                    <button
                                      type="button"
                                      className="flex w-full items-center gap-2 px-3.5 py-1.5 text-left text-[12px] font-normal transition border-none bg-transparent text-gray-700 hover:bg-gray-50 cursor-pointer"
                                      onClick={() => {
                                        setOpenActionMenuId(null);
                                        handleDownload(item.id, item.filename || item.name);
                                      }}
                                    >
                                      <Download className="text-[13px] text-emerald-600 shrink-0" />
                                      Download
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Desktop & Tablet View Actions (>= 768px) */}
                        {item.is_external ? (
                          <div className="hidden md:flex items-center justify-end gap-1.5 shrink-0 whitespace-nowrap">
                            {item.is_revoked ? (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer shrink-0 transition"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRestoreExternalShare(item.share_id, item.shared_to_email);
                                }}
                              >
                                <RotateCcw size={10} />
                                <span>Restore</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0 transition"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRevokeExternalShare(item.share_id, item.shared_to_email);
                                }}
                              >
                                <span>Revoke</span>
                              </button>
                            )}

                            <button
                              type="button"
                              className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2 py-1 text-[10px] font-semibold text-gray-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0 transition"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteExternalShare(item.share_id);
                              }}
                              title="Delete share record"
                            >
                              <Trash2 size={11} />
                            </button>

                            {item.type === "file" && (
                              <button
                                className="inline-flex items-center gap-1 rounded-full border border-[#cfeee0] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#13a368] hover:bg-[#f2fff8] cursor-pointer shrink-0 transition"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDownload(item.id, item.filename || item.name);
                                }}
                              >
                                <Download size={11} />
                                <span>Download</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="hidden md:flex items-center justify-end gap-1.5 shrink-0 whitespace-nowrap">
                            <button
                              className="inline-flex items-center gap-1 rounded-full border border-[#dbe7ff] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#2f6df6] hover:bg-[#f4f8ff] cursor-pointer shrink-0 transition"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleShare(item);
                              }}
                            >
                              <Share2 size={11} />
                              <span>Share</span>
                            </button>

                            <button
                              className="inline-flex items-center gap-1 rounded-full border border-[#ffd7d3] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#d93025] hover:bg-[#fff5f4] cursor-pointer shrink-0 transition"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUnshare(item.id, item.type);
                              }}
                            >
                              <Trash2 size={11} />
                              <span>Unshare</span>
                            </button>

                            {item.type === "file" && (
                              <button
                                className="inline-flex items-center gap-1 rounded-full border border-[#cfeee0] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#13a368] hover:bg-[#f2fff8] cursor-pointer shrink-0 transition"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDownload(item.id, item.filename || item.name);
                                }}
                              >
                                <Download size={11} />
                                <span>Download</span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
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
            source="myfiles"
            onClose={() => {
              setPreviewingFile(null);
              setSidebarExplorerMode(false);
              onPreviewChange?.(false);
            }}
            setSidebarExplorerMode={setSidebarExplorerMode}
            axiosInstance={axiosInstance}
            API_URL={API_URL}
            RAG_URL={RAG_URL}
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
        RAG_URL={RAG_URL}
        API_URL={API_URL}
        useUpload={useUpload}
        toast={toast}
      />

      {/* 🔹 Shared By Me Item Details Modal */}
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
                  {detailsModalItem.type === "folder" ? "📁" : "📄"}
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-gray-900 truncate" title={detailsModalItem.filename || detailsModalItem.name}>
                    {detailsModalItem.filename || detailsModalItem.name}
                  </h3>
                  <p className="text-[10.5px] text-gray-400 truncate">
                    {detailsModalItem.type === "folder" ? "Folder" : (detailsModalItem.file_type || detailsModalItem.mimetype?.split("/")[1] || "File")}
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
                  {detailsModalItem.type === "folder" ? "Folder" : (detailsModalItem.file_type || "Document")}
                </span>
              </div>
              {detailsModalItem.shared_to_groups && detailsModalItem.shared_to_groups.length > 0 && (
                <div className="flex justify-between items-center py-1 border-b border-gray-50">
                  <span className="text-gray-500 font-medium">Shared via Team</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/60 font-bold text-[10.5px]">
                    <Users size={11} className="text-purple-600" />
                    {detailsModalItem.shared_to_groups.map((g) => g.name).join(", ")}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-start py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">
                  {detailsModalItem.is_external ? "Shared To" : (detailsModalItem.shared_to_groups && detailsModalItem.shared_to_groups.length > 0 ? "Team Members" : "Shared To")}
                </span>
                <span className="text-gray-800 font-semibold truncate max-w-[180px] text-right">
                  {detailsModalItem.is_external ? (
                    <span className="inline-flex items-center gap-1 text-blue-700">
                      <Mail size={12} className="text-blue-500 shrink-0" />
                      <span className="truncate">{detailsModalItem.shared_to_email || "Public Link"}</span>
                    </span>
                  ) : (
                    getSharedToNames(detailsModalItem).join(", ") || "No users"
                  )}
                </span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Role / Permission</span>
                {detailsModalItem.is_external ? (
                  <select
                    value={detailsModalItem.role || "Viewer"}
                    disabled={detailsModalItem.is_revoked}
                    onChange={(e) => {
                      const newRole = e.target.value;
                      handleUpdateExternalShareRole(detailsModalItem.share_id, newRole);
                      setDetailsModalItem((prev) => ({ ...prev, role: newRole }));
                    }}
                    className="text-[11px] font-semibold text-gray-800 bg-white border border-gray-300 rounded px-2 py-0.5 outline-none cursor-pointer focus:ring-1 focus:ring-blue-500 shadow-2xs"
                  >
                    <option value="Viewer">Viewer</option>
                    <option value="Editor">Editor</option>
                    <option value="Owner">Owner</option>
                  </select>
                ) : (
                  <select
                    value={detailsModalItem.role || "Viewer"}
                    onChange={(e) => {
                      const newRole = e.target.value;
                      handleUpdateInternalRole(detailsModalItem, newRole);
                      setDetailsModalItem((prev) => ({ ...prev, role: newRole }));
                    }}
                    className="text-[11px] font-semibold text-gray-800 bg-white border border-gray-300 rounded px-2 py-0.5 outline-none cursor-pointer focus:ring-1 focus:ring-blue-500 shadow-2xs"
                  >
                    <option value="Viewer">Viewer</option>
                    <option value="Editor">Editor</option>
                    <option value="Owner">Owner</option>
                  </select>
                )}
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Status</span>
                <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${getStatusClass(getStatusLabel(detailsModalItem))}`}>
                  {getStatusLabel(detailsModalItem)}
                </span>
              </div>
              {detailsModalItem.type !== "folder" && (
                <div className="flex justify-between items-center py-1 border-b border-gray-50">
                  <span className="text-gray-500 font-medium">File Size</span>
                  <span className="text-gray-800 font-semibold">
                    {formatFileSize(detailsModalItem.size)}
                  </span>
                </div>
              )}
            </div>

            <div className="pt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100">
              <div className="flex items-center gap-1.5">
                {detailsModalItem.is_external ? (
                  <>
                    {detailsModalItem.is_revoked ? (
                      <button
                        onClick={() => {
                          const item = detailsModalItem;
                          setDetailsModalItem(null);
                          handleRestoreExternalShare(item.share_id, item.shared_to_email);
                        }}
                        className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-xs rounded-lg border border-emerald-200 transition cursor-pointer flex items-center gap-1"
                      >
                        <RotateCcw size={12} />
                        Restore Access
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          const item = detailsModalItem;
                          setDetailsModalItem(null);
                          handleRevokeExternalShare(item.share_id, item.shared_to_email);
                        }}
                        className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs rounded-lg border border-rose-200 transition cursor-pointer flex items-center gap-1"
                      >
                        <Trash2 size={12} />
                        Revoke Access
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    onClick={() => {
                      const item = detailsModalItem;
                      setDetailsModalItem(null);
                      handleUnshare(item.id, item.type);
                    }}
                    className="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 font-semibold text-xs rounded-lg border border-red-200 transition cursor-pointer flex items-center gap-1"
                  >
                    <Trash2 size={12} />
                    Unshare
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {detailsModalItem.type !== "folder" && (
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
        </div>
      )}
    </main>
  );
};

export default SharedByMe;

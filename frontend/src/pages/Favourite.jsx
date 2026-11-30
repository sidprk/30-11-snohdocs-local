import React, { useState, useEffect, useCallback, useRef } from "react";
import { useOutletContext } from "react-router-dom";
// import axiosInstance from "../auth/axiosInstance";
import File from "../components/file/File";
import FolderHead from "../components/explorer/FolderHead";
import ShareModal from "../components/modals/ShareModal";
import MoveModal from "../components/modals/MoveModal";
import CopyModal from "../components/modals/CopyModal";
import TransferModal from "../components/modals/TransferModal";
import DocumentViewer from "../components/viewer/DocumentViewer";
import socket from "../socket";
import { FolderSymlink, Copy, Download, Share2, Trash2, X, ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import { showApprovalToast } from "../utils/approvalToast";
// import { useUpload } from "../context/UploadContext";

const Favourite = ({ axiosInstance, setAccessToken, API_URL, RAG_URL, useUpload, toast }) => {
  const { setPreviewFilesInfo, setIsMobileSidebarOpen } = useOutletContext() || {};
  console.log("toast", toast);
  const [files, setFiles] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDocType, setSelectedDocType] = useState("All");
  const [fileTypes, setFileTypes] = useState([]);
  const [selectedItems, setSelectedItems] = useState([]);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 });
  const [previewingFile, setPreviewingFile] = useState(null);
  const [shareItem, setShareItem] = useState({ id: null, type: null });
  const [selectedFileToMove, setSelectedFileToMove] = useState(null);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [targetFolderId, setTargetFolderId] = useState(null);
  const [fileToCopy, setFileToCopy] = useState(null);
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [viewMode, setViewMode] = useState("list");
  const [showViewOptions, setShowViewOptions] = useState(false);
  const [showGroupByMenu, setShowGroupByMenu] = useState(false);
  const [groupByType, setGroupByType] = useState("");
  const [sortOrder, setSortOrder] = useState("ascending");
  const [sortField, setSortField] = useState("date");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [groupByMenuRef] = useState(useRef(null));
  const [viewDropdownRef] = useState(useRef(null));
  const [filteredFiles, setFilteredFiles] = useState([]);
  const [sidebarExplorerMode, setSidebarExplorerMode] = useState(false);
  const [detailsModalFile, setDetailsModalFile] = useState(null);

  const formatFileSize = (bytes) => {
    if (bytes === undefined || bytes === null || isNaN(Number(bytes))) return "--";
    const numBytes = Number(bytes);
    if (numBytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(numBytes) / Math.log(k));
    return parseFloat((numBytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  };


  // multiple modal states (similar to MyFolders)
  const [showMoveMultipleModal, setShowMoveMultipleModal] = useState(false);
  const [showCopyMultipleModal, setShowCopyMultipleModal] = useState(false);
  const [selectedItemsToMove, setSelectedItemsToMove] = useState([]);
  const [selectedItemsToCopy, setSelectedItemsToCopy] = useState([]);
  const [targetFolderIdForMultiple, setTargetFolderIdForMultiple] =
    useState(null);
  // folders + allFiles so TransferModal can browse destination folders (same as MyFolders)
  const [folders, setFolders] = useState([]); // <-- NEW
  const [allFiles, setAllFiles] = useState([]); // optional, if you want same data shape

  // copy/move single-file: targetFolderIdForCopy used in handleConfirmCopy
  const [targetFolderIdForCopy, setTargetFolderIdForCopy] = useState(null); // <-- NEW

  const fetchFolders = async () => {
    try {
      const token = localStorage.getItem("token");
      const resp = await axiosInstance.get(`/api/documents`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      // MyFolders uses response.data.folders and response.data.files
      const fetchedFolders = resp.data.folders || [];
      const fetchedFiles = (resp.data.files || []).map((f) => ({
        ...f,
        folder_id:
          f.folder_id !== undefined && f.folder_id !== null
            ? Number(f.folder_id)
            : null,
      }));
      setFolders(fetchedFolders);
      setAllFiles(fetchedFiles);
    } catch (err) {
      console.error("Error fetching folders/documents:", err);
    }
  };

  // Multiple-move confirm
  const handleConfirmMultipleMove = async (overrideTargetFolderId) => {
    const destinationFolderId = overrideTargetFolderId !== undefined ? overrideTargetFolderId : targetFolderIdForMultiple;
    if (selectedItemsToMove.length === 0) {
      toast.info("Please select items to move.");
      return;
    }

    try {
      const token = localStorage.getItem("token");
      const documentIds = selectedItemsToMove.map((i) => Number(i.id));

      await axiosInstance.post(
        `/api/documents/move`,
        {
          documentIds,
          targetFolderId: destinationFolderId,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`${documentIds.length} items moved successfully!`);
      // refresh both favourites and folders view
      await fetchFavouriteFiles();
      await fetchFolders();
      // clear selection for these items (only those visible in current filtered list)
      const movedIds = selectedItemsToMove.map((i) => i.id);
      setSelectedItems((prev) => prev.filter((i) => !movedIds.includes(i.id)));
      setShowMoveMultipleModal(false);
      setSelectedItemsToMove([]);
      setSelectedItems([]);
      setTargetFolderIdForMultiple(null);
    } catch (err) {
      console.error("Multiple move error:", err);
      toast.error("Failed to move items.");
    }
  };

  // Multiple-copy confirm
  const handleConfirmMultipleCopy = async (overrideTargetFolderId) => {
    const destinationFolderId = overrideTargetFolderId !== undefined ? overrideTargetFolderId : targetFolderIdForMultiple;
    if (selectedItemsToCopy.length === 0) {
      toast.info("Please select items to copy.");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      const fileIds = selectedItemsToCopy.map((i) => Number(i.id));

      await axiosInstance.post(
        `/api/documents/copy`,
        {
          fileIds,
          targetFolderId: destinationFolderId,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`${selectedItemsToCopy.length} items copied successfully!`);
      await fetchFavouriteFiles();
      await fetchFolders();
      setShowCopyMultipleModal(false);
      setSelectedItemsToCopy([]);
      setSelectedItems([]);
      setTargetFolderIdForMultiple(null);
    } catch (err) {
      console.error("Multiple copy error:", err);
      toast.error("Failed to copy items.");
    }
  };
  useEffect(() => {
    if (previewingFile) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "auto";
    }

    return () => {
      document.body.style.overflow = "auto";
    };
  }, [previewingFile]);

  useEffect(() => {
    if (previewingFile && setPreviewFilesInfo) {
      setPreviewFilesInfo({
        previewMode: true,
        files: files,
        folders: folders,
        activeFileId: previewingFile.documentId,
        onFileClick: handlePreview,
        onRefresh: () => {
          fetchFavouriteFiles();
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
  }, [previewingFile, files, folders, setPreviewFilesInfo]);


  // const fetchFavouriteFiles = async () => {
  //   try {
  //     const token = localStorage.getItem("token");
  //     const response = await axiosInstance.get(`/api/favDocs/getFavDocuments`, {
  //       headers: { Authorization: `Bearer ${token}` },
  //     });

  //     const fetchedFiles = response.data.files || [];
  //     setFiles(fetchedFiles);
  //     setFilteredFiles(fetchedFiles);

  //     // Extract file types for filter
  //     const types = new Set([]);
  //     fetchedFiles.forEach((file) => {
  //       const mimeType = file.mimetype?.toLowerCase() || "";
  //       const filename = file.filename?.toLowerCase() || "";

  //       if (mimeType.includes("pdf") || filename.endsWith(".pdf")) {
  //         types.add("pdf");
  //       } else if (
  //         mimeType.includes("word") ||
  //         filename.endsWith(".doc") ||
  //         filename.endsWith(".docx")
  //       ) {
  //         types.add("word");
  //       } else if (
  //         mimeType.includes("excel") ||
  //         filename.endsWith(".xls") ||
  //         filename.endsWith(".xlsx")
  //       ) {
  //         types.add("excel");
  //       } else if (
  //         mimeType.includes("powerpoint") ||
  //         filename.endsWith(".ppt") ||
  //         filename.endsWith(".pptx")
  //       ) {
  //         types.add("powerpoint");
  //       } else if (mimeType.includes("image")) {
  //         types.add("image");
  //       } else if (mimeType.includes("text") || filename.endsWith(".txt")) {
  //         types.add("text");
  //       } else if (mimeType.includes("csv") || filename.endsWith(".csv")) {
  //         types.add("csv");
  //       }
  //     });

  //     setFileTypes(Array.from(types));
  //   } catch (error) {
  //     console.error("Error fetching favourite files:", error);
  //     toast.error("Failed to load favourite files.");
  //   }
  // };

  const fetchFavouriteFiles = async () => {
    try {
      const token = localStorage.getItem("token");
      // Get full documents (same as MyFolders)
      const resp = await axiosInstance.get(`/api/documents`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      // files from backend (normalize folder_id as before)
      const allFetched = (resp.data.files || []).map((f) => ({
        ...f,
        folder_id:
          f.folder_id !== undefined && f.folder_id !== null
            ? Number(f.folder_id)
            : null,
      }));

      // Filter favourites locally (use both boolean and numeric checks)
      const favFiles = allFetched.filter(
        (f) =>
          f.is_favourite === 1 ||
          f.is_favourite === true ||
          String(f.is_favourite) === "1"
      );

      // Keep same state variable names so rest of flow unchanged
      setFiles(favFiles);
      setFilteredFiles(favFiles);

      // Extract file types for filter (same logic you had, but run on favFiles)
      const types = new Set([]);
      favFiles.forEach((file) => {
        const mimeType = file.mimetype?.toLowerCase() || "";
        const filename = file.filename?.toLowerCase() || "";

        if (mimeType.includes("pdf") || filename.endsWith(".pdf")) {
          types.add("pdf");
        } else if (
          mimeType.includes("word") ||
          filename.endsWith(".doc") ||
          filename.endsWith(".docx")
        ) {
          types.add("word");
        } else if (
          mimeType.includes("excel") ||
          filename.endsWith(".xls") ||
          filename.endsWith(".xlsx")
        ) {
          types.add("excel");
        } else if (
          mimeType.includes("powerpoint") ||
          filename.endsWith(".ppt") ||
          filename.endsWith(".pptx")
        ) {
          types.add("powerpoint");
        } else if (mimeType.includes("image")) {
          types.add("image");
        } else if (mimeType.includes("text") || filename.endsWith(".txt")) {
          types.add("text");
        } else if (mimeType.includes("csv") || filename.endsWith(".csv")) {
          types.add("csv");
        }
      });

      setFileTypes(Array.from(types));
    } catch (error) {
      console.error("Error fetching folders/documents for favourites:", error);
      toast.error("Failed to load favourite files.");
    }
  };

  useEffect(() => {
    fetchFavouriteFiles();
    fetchFolders();
  }, []);

  useEffect(() => {
    let debounceTimer = null;
    const handleUpdate = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchFavouriteFiles();
        fetchFolders();
      }, 500);
    };

    window.addEventListener("documentsUpdated", handleUpdate);
    if (socket) {
      socket.on("documentsUpdated", handleUpdate);
      socket.on("new_notification", handleUpdate);
    }

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener("documentsUpdated", handleUpdate);
      if (socket) {
        socket.off("documentsUpdated", handleUpdate);
        socket.off("new_notification", handleUpdate);
      }
    };
  }, []);

  // console.log("folders of my favourite", folders);

  // 📌 Apply filters whenever search query or document type changes
  useEffect(() => {
    let result = files;

    // Apply document type filter
    const activeTypes = Array.isArray(selectedDocType)
      ? selectedDocType.map((t) => t.toLowerCase())
      : [(selectedDocType || "all").toLowerCase()];

    if (!activeTypes.includes("all") && !activeTypes.includes("all types")) {
      result = result.filter((file) => {
        const mimeType = file.mimetype?.toLowerCase() || "";
        const filename = file.filename?.toLowerCase() || "";
        const ext = filename.includes('.') ? filename.split('.').pop().toLowerCase() : "";
        return activeTypes.some((type) => {
          if (type === "pdf") return mimeType.includes("pdf") || ext === "pdf";
          if (type === "word") return mimeType.includes("word") || ["doc", "docx"].includes(ext);
          if (type === "csv") return mimeType.includes("csv") || ext === "csv";
          if (type === "excel") return (mimeType.includes("excel") || ["xls", "xlsx"].includes(ext)) && !mimeType.includes("csv") && ext !== "csv";
          if (type === "powerpoint" || type === "ppt") return mimeType.includes("powerpoint") || mimeType.includes("presentation") || ["ppt", "pptx"].includes(ext);
          if (type === "image") return mimeType.includes("image") || ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "tiff"].includes(ext);
          if (type === "text") return mimeType.includes("text") || ["txt", "log", "md"].includes(ext);
          if (type === "json") return mimeType.includes("json") || ext === "json";
          if (type === "other") {
            const isPdf = mimeType.includes("pdf") || ext === "pdf";
            const isWord = mimeType.includes("word") || ["doc", "docx"].includes(ext);
            const isCsv = mimeType.includes("csv") || ext === "csv";
            const isExcel = (mimeType.includes("excel") || ["xls", "xlsx"].includes(ext)) && !isCsv;
            const isPpt = mimeType.includes("powerpoint") || mimeType.includes("presentation") || ["ppt", "pptx"].includes(ext);
            const isImage = mimeType.includes("image") || ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "tiff"].includes(ext);
            const isText = ["txt", "log", "md"].includes(ext);
            const isJson = mimeType.includes("json") || ext === "json";
            return !isPdf && !isWord && !isCsv && !isExcel && !isPpt && !isImage && !isText && !isJson;
          }
          return false;
        });
      });
    }

    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (file) =>
          file.filename?.toLowerCase().includes(query) ||
          file.description?.toLowerCase().includes(query)
      );
    }

    setFilteredFiles(result);
  }, [selectedDocType, searchQuery, files]);

  // 📌 File download handler

  const handleDownload = async (
    fileId,
    filename,
    document_id,
    watermark = true
  ) => {
    try {
      const token = localStorage.getItem("token");
      let targetDocId = document_id;
      let targetFilename = filename;
      let isWatermark = watermark;

      if (typeof fileId === "object" && fileId !== null) {
        targetDocId = fileId.document_id || fileId.id;
        targetFilename = fileId.filename || fileId.name || "download";
        if (filename !== undefined && typeof filename === "boolean") {
          isWatermark = filename;
        }
      } else {
        if (!targetDocId || targetDocId === "undefined") {
          targetDocId = fileId;
        }
        if (typeof document_id === "boolean") {
          isWatermark = document_id;
        }
      }

      if (!targetDocId || targetDocId === "undefined") {
        toast.error("Invalid document ID for download.");
        return;
      }

      const response = await axiosInstance.get(
        `/api/documents/download/${targetDocId}`,
        {
          responseType: "blob",
          headers: { Authorization: `Bearer ${token}` },
          params: { watermark: isWatermark ? 1 : 0 },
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
      link.setAttribute("download", targetFilename || "download");
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(fileUrl);
    } catch (error) {
      console.error("Download error:", error);
      toast.error(error.response?.data?.message || "Failed to download file.");
    }
  };

  // 📌 File delete handler
  const handleDelete = async (fileId) => {
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.delete(`/api/documents/${fileId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      // Remove from local state
      setFiles((prev) => prev.filter((file) => file.id !== fileId));
      toast.success("File removed from favourites.");
    } catch (error) {
      console.error("Delete error:", error);
      toast.error("Failed to delete file.");
    }
  };

  // 📌 Toggle favourite status
  const handleToggleFavourite = async (file) => {
    try {
      const token = localStorage.getItem("token");
      const newVal = file.is_favourite ? 0 : 1;

      await axiosInstance.put(
        `/api/favDocs/${file.id}/addFavDocuments`,
        { is_favourite: newVal },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      // Update local state
      if (newVal === 0) {
        // Remove from list if unfavourited
        setFiles((prev) => prev.filter((f) => f.id !== file.id));
      } else {
        // Update favourite status
        setFiles((prev) =>
          prev.map((f) =>
            f.id === file.id ? { ...f, is_favourite: newVal } : f
          )
        );
      }

      toast.success(newVal ? "Added to favourites" : "Removed from favourites");
    } catch (err) {
      console.error(err);
      toast.error("Failed to update favourite status.");
    }
  };

  // 📌 File preview handler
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

    setSidebarExplorerMode(true);

    setPreviewingFile({
      documentId: file.id,
      parentDocId: file.document_id || file.id,
      fileName: file.filename,
      versionNum: (file.isVersion || file.file_type === "version") ? (file.version_number || 0) : 0,
      isVersion: Boolean(file.isVersion === true || file.isVersion === 1 || file.file_type === "version" || (file.document_id && String(file.document_id) !== String(file.id))),
      source: "favourites",
    });
  };

  // 📌 File move handler
  const handleMoveClick = (file) => {
    setSelectedFileToMove(file);
    setShowMoveModal(true);
    setOpenMenuId(null);
  };

  // 📌 File copy handler
  const handleCopyClick = (file) => {
    setFileToCopy(file);
    setShowCopyModal(true);
    setOpenMenuId(null);
  };

  // 📌 Share handler
  const handleShare = (id, type) => {
    if (typeof id === "object") {
      // If object passed, use it directly (contains id, type, isVersion, etc.)
      setShareItem(id);
    } else {
      setShareItem({ id, type });
    }
  };

  const handleMultipleDownload = async () => {
    if (selectedItems.length === 0) return;
    const filesToDownload = selectedItems.filter(
      (item) => item.type === "file"
    );
    const fileIds = filesToDownload.map((f) => Number(f.document_id || f.id));

    if (fileIds.length === 0) return;

    if (fileIds.length === 1) {
      const file = filteredFiles.find((f) => f.id === fileIds[0]);
      if (file) {
        await handleDownload(file.id, file.filename, file.document_id);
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
        { documentIds: fileIds, folderIds: [] },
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

  const handleMultipleShare = () => {
    // For Favourite page: just pick current selected file items
    const currentSelected = selectedItems.filter(
      (item) => item.type === "file"
    );
    if (currentSelected.length > 0) {
      setShareItem({
        id: currentSelected[0].id, // first id for backward compatibility
        type: "file",
        multiple: currentSelected, // ShareModal will use multipleItems
      });
    }
  };

  const handleMultipleDelete = async () => {
    const currentSelected = selectedItems.filter(
      (item) => item.type === "file"
    );
    if (currentSelected.length === 0) return;
    if (
      !window.confirm(
        `Are you sure you want to delete ${currentSelected.length} items?`
      )
    )
      return;

    const token = localStorage.getItem("token");
    try {
      const response = await axiosInstance.post(
        "/api/documents/multiple-delete",
        { items: currentSelected },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (response && response.status === 202) {
        showApprovalToast(response.data?.message || "Delete action requires approval. Request sent to approver.");
        setSelectedItems([]);
        return;
      }
      toast.success("Selected items deleted.");
      const deletedIds = currentSelected.map((i) => i.id);
      setFiles((prev) => prev.filter((f) => !deletedIds.includes(f.id)));
      setFilteredFiles((prev) =>
        prev.filter((f) => !deletedIds.includes(f.id))
      );
      // clear selection
      setSelectedItems((prev) =>
        prev.filter((i) => !deletedIds.includes(i.id))
      );
    } catch (err) {
      console.error("Multi-delete error", err);
      toast.error(err.response?.data?.message || "Failed to delete items.");
    }
  };

  const handleMultipleMove = () => {
    const currentSelected = selectedItems.filter(
      (item) => item.type === "file"
    );
    if (currentSelected.length === 0) {
      toast.info("Please select items to move");
      return;
    }
    setSelectedItemsToMove(currentSelected);
    setShowMoveMultipleModal(true);
  };

  // ✅ Single file move confirm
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
      // refresh favourites list
      await fetchFavouriteFiles(); // <-- tumhara refresh function

      // Navigate or adjust current view if you want:
      // setCurrentFolderId(Number(targetFolderId));
      // setFolderPath(buildFolderPath(Number(targetFolderId)));

      setShowMoveModal(false);
      setSelectedFileToMove(null);
      setSelectedItems([]);
      setTargetFolderId(null);
    } catch (err) {
      console.error("Move file error:", err);
      toast.error("Failed to move file.");
    }
  };

  // ✅ Single file copy confirm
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
      await fetchFavouriteFiles(); // <-- refresh favourites

      // optional navigation:
      // setCurrentFolderId(Number(targetFolderIdForCopy));
      // setFolderPath(buildFolderPath(Number(targetFolderIdForCopy)));

      setShowCopyModal(false);
      setFileToCopy(null);
      setSelectedItems([]);
      setTargetFolderIdForCopy(null);
    } catch (err) {
      console.error("Copy file error:", err);
      toast.error("Failed to copy file.");
    }
  };

  const handleMultipleCopy = () => {
    const currentSelected = selectedItems.filter(
      (item) => item.type === "file"
    );
    if (currentSelected.length === 0) {
      toast.info("Please select items to copy");
      return;
    }
    setSelectedItemsToCopy(currentSelected);
    setShowCopyMultipleModal(true);
  };

  // 📌 Pin handler
  const handlePin = async (fileId) => {
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        `/api/documents/pin/${fileId}`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      fetchFavouriteFiles();
    } catch (error) {
      console.error("Error pinning/unpinning:", error);
      toast.error("Failed to update pin status.");
    }
  };

  // 📌 Checkbox handler for multiple selection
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

  // 📌 Deselect all items
  const handleDeselectAll = () => {
    setSelectedItems([]);
  };



  // 📌 Handle context menu for files
  const handleContextMenu = (e, file) => {
    e.preventDefault();
    setOpenMenuId(file.id);
    setMenuPosition({ x: e.clientX, y: e.clientY });
  };
  const handleClosePreview = useCallback(() => {
    setPreviewingFile(null);
    setSidebarExplorerMode(false);
  }, []);





  return (
    <div className="flex flex-col h-full w-full bg-[#F8FAFC] overflow-hidden p-[20px]">
      {/* 🔹 Customized FolderHead without breadcrumb and navigation */}
      <div className="mb-1">
        {/* <h1 style={styles.pageTitle}>Favourites</h1> */}

        {/* Modified FolderHead component */}
        <FolderHead
          styles={{
            pageHeader: {
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "10px",
            },
            pageTitle: {
              fontSize: "24px",
              fontWeight: "600",
              color: "#202124",
              margin: 0,
            },
            controlButton: {

              background: "none",
              border: "1px solid #EAEAEA",
              borderRadius: "6px",
              padding: "8px 12px",
              display: "flex",
              alignItems: "center",
              fontSize: "14px",
              fontWeight: "500",
              color: "#5f6368",
              cursor: "pointer",
            },
            controlIcon: {
              width: "16px",
              height: "16px",
              marginRight: "8px",
            },
            dropdownMenu: {
              position: "absolute",
              top: "100%",
              right: 0,
              background: "#fff",
              border: "1px solid #EAEAEA",
              borderRadius: "8px",
              boxShadow: "0 2px 8px rgba(0,0,0,0.1)",
              zIndex: 1000,
            },
            dropdownItem: {
              padding: "10px 16px",
              cursor: "pointer",
              fontSize: "14px",
              display: "flex",
              gap: "3px",
              alignItems: "center",
              justifyContent: "space-between",
              color: "#5f6368",
            },
          }}
          files={files}
          selectedDocType={selectedDocType}
          setSelectedDocType={setSelectedDocType}
          fileTypes={fileTypes}
          showGroupByMenu={showGroupByMenu}
          setShowGroupByMenu={setShowGroupByMenu}
          groupByMenuRef={groupByMenuRef}
          groupByType={groupByType}
          setGroupByType={setGroupByType}
          sortOrder={sortOrder}
          setSortOrder={setSortOrder}
          sortField={sortField}
          setSortField={setSortField}
          showViewOptions={showViewOptions}
          setShowViewOptions={setShowViewOptions}
          viewDropdownRef={viewDropdownRef}
          setViewMode={setViewMode}
          // Hide breadcrumb and navigation by passing empty props
          folderPath={[]}
          goHome={() => { }}
          handleBreadcrumbClick={() => { }}
          historyIndex={0}
          history={[]}
          handleHistoryBack={() => { }}
          handleHistoryForward={() => { }}
          previewingFile={previewingFile}
          setShowCreateFolder={() => { }}
          isFav={true}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          toast={toast}
          selectedCount={files.length}
        />
      </div>

      {/* 🔹 Selected Items Bar */}

      {/* 🔹 Files Display - Grid or List View */}
      {viewMode === "compact" ? (
        // Grid View
        <div className="flex flex-wrap overflow-y-auto h-[56vh] p-2.5 justify-start gap-0 thin-scrollbar">
          {filteredFiles.map((file) => (
            <File
              key={file.id}
              file={file}
              onPreview={handlePreview}
              onDownload={handleDownload}
              onDelete={handleDelete}
              onShare={handleShare}
              onMove={handleMoveClick}
              onCopy={handleCopyClick}
              onToggleFavourite={handleToggleFavourite}
              openMenuId={openMenuId}
              setOpenMenuId={setOpenMenuId}
              view={viewMode === "grid" ? "compact" : "list"}
              source="favourites"
              axiosInstance={axiosInstance}
              setAccessToken={setAccessToken}
              onCheckboxChange={handleCheckboxChange}
              isSelected={selectedItems.some(
                (item) => item.id === file.id && item.type === "file"
              )}
              API_URL={API_URL}
              RAG_URL={RAG_URL}
              useUpload={useUpload}
              toast={toast}
              onPin={handlePin}
            />
          ))}
        </div>
      ) : (
        <div className="max-h-[73vh] overflow-y-auto overflow-x-hidden sm:overflow-x-auto rounded-[16px] border border-gray-200 bg-white shadow-sm thin-scrollbar mt-2">
          <table className="w-full border-collapse bg-white table-fixed sm:table-auto">
            <thead className="sticky top-0 bg-white z-10">
              <tr className="border-b border-gray-100 text-left text-[#8a9096] text-[10.5px] font-bold uppercase tracking-wider">
                <th
                  className="px-3 sm:px-4 py-2.5 sm:py-3 pl-3 sm:pl-6 cursor-pointer hover:bg-slate-50/60 transition-colors select-none text-left"
                  onClick={() => {
                    if (sortField === "name") {
                      setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    } else {
                      setSortField("name");
                      setSortOrder("ascending");
                    }
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span>NAME</span>
                    {sortField === "name"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </div>
                </th>
                <th
                  className="hidden sm:table-cell px-4 py-3 cursor-pointer hover:bg-slate-50/60 transition-colors select-none text-left"
                  onClick={() => {
                    if (sortField === "date") {
                      setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    } else {
                      setSortField("date");
                      setSortOrder("ascending");
                    }
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span>DATE MODIFIED</span>
                    {sortField === "date"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </div>
                </th>
                <th
                  className="hidden sm:table-cell px-4 py-3 w-36 cursor-pointer hover:bg-slate-50/60 transition-colors select-none text-left"
                  onClick={() => {
                    if (sortField === "size") {
                      setSortOrder(sortOrder === "ascending" ? "descending" : "ascending");
                    } else {
                      setSortField("size");
                      setSortOrder("ascending");
                    }
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span>SIZE</span>
                    {sortField === "size"
                      ? (sortOrder === "ascending" ? <ArrowUp size={10} strokeWidth={2.5} className="text-blue-500" /> : <ArrowDown size={10} strokeWidth={2.5} className="text-blue-500" />)
                      : <ArrowUpDown size={10} strokeWidth={2} className="text-gray-300" />}
                  </div>
                </th>
                <th className="px-3 sm:px-4 py-2.5 sm:py-3 pr-3 sm:pr-6 text-right sm:text-left w-20 sm:w-24 text-[10.5px] font-bold uppercase tracking-wider">ACTIONS</th>
              </tr>
            </thead>

            <tbody>
              {[...filteredFiles].sort((a, b) => {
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
                  default:
                    valA = (a.filename || "").toLowerCase();
                    valB = (b.filename || "").toLowerCase();
                    return valA.localeCompare(valB) * order;
                }
              }).map((file) => (
                <File
                  key={file.id}
                  file={file}
                  onPreview={handlePreview}
                  onDownload={handleDownload}
                  onDelete={handleDelete}
                  onShare={handleShare}
                  onMove={handleMoveClick}
                  onCopy={handleCopyClick}
                  onToggleFavourite={handleToggleFavourite}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                  view={viewMode === "grid" ? "compact" : "list"}
                  source="favourites"
                  axiosInstance={axiosInstance}
                  setAccessToken={setAccessToken}
                  onCheckboxChange={handleCheckboxChange}
                  isSelected={selectedItems.some(
                    (item) => item.id === file.id && item.type === "file"
                  )}
                  API_URL={API_URL}
                  RAG_URL={RAG_URL}
                  useUpload={useUpload}
                  toast={toast}
                  onPin={handlePin}
                  onDetailsClick={(f) => setDetailsModalFile(f)}
                />
              ))}
            </tbody>
          </table>
        </div>

      )}

      {previewingFile && (
        <div className="fixed inset-0 lg:absolute lg:inset-0 bg-[#f5f6f7] z-[100] flex">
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
            setSelectedItems={setSelectedItems}
            API_URL={API_URL}
            RAG_URL={RAG_URL}
            toast={toast}
            setIsMobileSidebarOpen={setIsMobileSidebarOpen}
          />
        </div>
      )}
      {/* 🔹 Modals */}
      {shareItem.id && (
        <ShareModal
          isOpen={!!shareItem.id}
          fileId={shareItem.type === "file" ? shareItem.id : null}
          folderId={shareItem.type === "folder" ? shareItem.id : null}
          fileName={shareItem.filename || shareItem.name || "Document"}
          onClose={() => setShareItem({ id: null, type: null })}
          multipleItems={shareItem.multiple || []}
          shareItem={shareItem}
          setShareItem={setShareItem}
          setSelectedItems={setSelectedItems}
          isVersion={shareItem?.isVersion || false}
          versionNumber={shareItem?.versionNumber || 0}
          axiosInstance={axiosInstance}
          API_URL={API_URL}
          RAG_URL={RAG_URL}
          useUpload={useUpload}
          toast={toast}
        />
      )}

      {/* Single-file Move (TransferModal) */}
      {showMoveModal && selectedFileToMove && (
        <TransferModal
          isOpen={showMoveModal}
          onClose={() => setShowMoveModal(false)}
          fetchDocuments={fetchFavouriteFiles} // used by modal to refresh (optional)
          folders={folders}
          file={selectedFileToMove}
          targetFolderId={targetFolderId}
          setTargetFolderId={setTargetFolderId}
          handleConfirmMove={handleConfirmMove}
          handleConfirmCopy={handleConfirmCopy}
          actionType="move" // or "move-multiple" if your TransferModal expects that; MyFolders uses "move-multiple" for multi
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {/* Multiple move */}
      {showMoveMultipleModal && (
        <TransferModal
          isOpen={showMoveMultipleModal}
          onClose={() => setShowMoveMultipleModal(false)}
          fetchDocuments={fetchFavouriteFiles}
          file={null} // multiple mode uses selectedItems array inside modal or you pass selectedItems prop
          targetFolderId={targetFolderIdForMultiple}
          folders={folders}
          selectedItems={selectedItemsToMove}
          setTargetFolderId={setTargetFolderIdForMultiple}
          handleConfirmMove={handleConfirmMultipleMove}
          handleConfirmCopy={handleConfirmMultipleCopy}
          actionType="move"
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {/* Single-file Copy (TransferModal) */}
      {showCopyModal && fileToCopy && (
        <TransferModal
          isOpen={showCopyModal}
          onClose={() => setShowCopyModal(false)}
          fetchDocuments={fetchFavouriteFiles}
          file={fileToCopy}
          folders={folders}
          targetFolderId={targetFolderIdForCopy}
          setTargetFolderId={setTargetFolderIdForCopy}
          handleConfirmMove={handleConfirmMove}
          handleConfirmCopy={handleConfirmCopy}
          actionType="copy"
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {showCopyMultipleModal && (
        <TransferModal
          isOpen={showCopyMultipleModal}
          onClose={() => setShowCopyMultipleModal(false)}
          fetchDocuments={fetchFavouriteFiles}
          file={null}
          folders={folders}
          targetFolderId={targetFolderIdForMultiple}
          setTargetFolderId={setTargetFolderIdForMultiple}
          handleConfirmMove={handleConfirmMultipleMove}
          handleConfirmCopy={handleConfirmMultipleCopy}
          actionType="copy"
          axiosInstance={axiosInstance}
          toast={toast}
        />
      )}

      {/* 🔹 Small File Details Modal */}
      {detailsModalFile && (
        <div
          className="fixed inset-0 z-[100000] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailsModalFile(null)}
        >
          <div
            className="bg-white rounded-2xl p-5 shadow-2xl max-w-xs sm:max-w-sm w-full border border-gray-100 animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-sm shrink-0">
                  📄
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-gray-800 truncate" title={detailsModalFile.filename || detailsModalFile.name}>
                  {detailsModalFile.filename || detailsModalFile.name}
                </h3>
              </div>
              <button
                onClick={() => setDetailsModalFile(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors border-none bg-transparent cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="py-3.5 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Type</span>
                <span className="text-gray-800 font-semibold uppercase">{detailsModalFile.file_type || detailsModalFile.mimetype?.split("/")[1] || "Document"}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Size</span>
                <span className="text-gray-800 font-semibold">{formatFileSize(detailsModalFile.size)}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-50">
                <span className="text-gray-500 font-medium">Date Modified</span>
                <span className="text-gray-800 font-semibold text-right">
                  {detailsModalFile.upload_date || detailsModalFile.updated_at || detailsModalFile.created_at
                    ? new Date(detailsModalFile.upload_date || detailsModalFile.updated_at || detailsModalFile.created_at).toLocaleString()
                    : "--"}
                </span>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setDetailsModalFile(null)}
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

export default Favourite;

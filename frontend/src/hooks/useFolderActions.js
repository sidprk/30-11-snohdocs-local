import { showApprovalToast } from "../utils/approvalToast";
import { showUndoToast } from "../utils/undoToast";

// useFolderActions.js
export const useFolderActions = ({
  axiosInstance,
  toast,
  setFiles,
  setAllFiles,
  setFolders,
  setAllFolders,
  fetchDocuments,
  fetchFolders,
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
}) => {
  
  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) {
      toast.info("Please enter a folder name");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.post(
        `/api/documents/folders/create`,
        {
          name: newFolderName,
          parentId: currentFolderId || null,
          color: folderColor || "#FFD700",
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      console.log("Folder created:", response.data);
      if (typeof fetchDocuments === "function") fetchDocuments();
      if (typeof fetchFolders === "function") fetchFolders();
      setNewFolderName("");
      setShowCreateFolder(false);
      setFolderColor("#FFD700");
    } catch (err) {
      console.error("Create folder error:", err);
      if (err.response && err.response.status === 409) {
        toast.error(
          "A folder with this name already exists in the current location."
        );
      } else {
        toast.error(
          "Failed to create folder. Please ensure the parent folder exists and you have permissions."
        );
      }
    }
  };

  const handleRenameFolder = async (folderId, newName) => {
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        "/api/documents/folders/rename",
        {
          folderId,
          newName,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      toast.success("Folder renamed successfully");
      if (typeof fetchDocuments === "function") fetchDocuments();
    } catch (err) {
      console.error("Error renaming folder:", err);
      toast.error("Failed to rename folder");
    }
  };

  const handleRenameClick = (folderId, currentName) => {
    setSelectedFolder({ id: folderId, name: currentName });
    setShowRenameModal(true);
  };

  const normalizeFileForPreview = (file) => {
    // A file is only a version if explicitly flagged or has a distinct parent document_id
    const isVersion = Boolean(
      file.isVersion === true ||
      file.isVersion === 1 ||
      file.file_type === "version" ||
      (file.document_id && String(file.document_id) !== String(file.id))
    );
    return {
      ...file,
      id: file.id,
      uniqueId: isVersion ? `v-${file.id}` : `d-${file.id}`,
      parentDocId: isVersion ? (file.document_id || file.id) : file.id,
      version_number: isVersion ? (file.version_number || file.version || 0) : 0,
      isVersion: isVersion,
    };
  };

  const handlePreview = async (file) => {
    console.log("📁 File data for preview:", {
      id: file.id,
      document_id: file.document_id,
      isVersion: file.isVersion,
      version_number: file.version_number,
    });

    try {
      const payload = {
        documentId: file.document_id || file.id,
        sharedId: file.shared_id || null,
      };
      await axiosInstance.post("/api/documents/mark-open", payload);
      console.log("success mark-open");
    } catch (err) {
      console.error("mark-open failed:", err);
    }

    setSidebarExplorerMode(true);

    const newHistory = [...folderHistory.slice(0, currentHistoryIndex + 1), file.folder_id];
    setFolderHistory(newHistory);
    setCurrentHistoryIndex(newHistory.length - 1);

    const normalized = normalizeFileForPreview(file);

    setPreviewingFile({
      documentId: normalized.id,
      parentDocId: normalized.document_id || normalized.id,
      fileName: normalized.filename,
      versionNum: normalized.version_number || 0,
      isVersion: normalized.isVersion,
      isShared: false,
      sharedId: null,
      source: "myfiles",
    });
    console.log("✅ previewingFile state set");
  };

  const handleClosePreview = () => {
    setPreviewingFile(null);
    setSidebarExplorerMode(false);
  };

  const downloadVersion = async (versionId) => {
    const token = localStorage.getItem("token");
    try {
      // 🔒 1. Request short-lived signed URL (ISO 27001 A.8.3 / SOC 2 CC6.1 - 5 Min TTL)
      let downloadEndpoint = `/api/documents/download-version/${versionId}`;
      try {
        const signRes = await axiosInstance.post(
          `/api/documents/signed-download-url`,
          { versionId },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (signRes.status === 202) {
          showApprovalToast(signRes.data?.message || "This action requires approval.");
          return;
        }
        if (signRes.data?.downloadUrl) {
          downloadEndpoint = signRes.data.downloadUrl;
        }
      } catch (signErr) {
        if (signErr.response?.status === 202) {
          showApprovalToast(signErr.response?.data?.message || "This action requires approval.");
          return;
        }
      }

      const response = await axiosInstance.get(
        downloadEndpoint,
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

      let versionFilename = `version-${versionId}`;
      const disposition = response.headers?.["content-disposition"] || response.headers?.get?.("content-disposition");
      if (disposition && disposition.indexOf("filename") !== -1) {
        const matches = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
        if (matches != null && matches[1]) {
          versionFilename = decodeURIComponent(matches[1].trim().replace(/^["']|["']$/g, ""));
        }
      }

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.style.display = "none";
      link.href = url;
      link.setAttribute("download", versionFilename);
      link.download = versionFilename;
      document.body.appendChild(link);
      link.click();

      setTimeout(() => {
        try {
          link.remove();
          window.URL.revokeObjectURL(url);
        } catch (e) {}
      }, 15000);
    } catch (error) {
      console.error("Error downloading version:", error);
      toast.error("Failed to download version.");
    }
  };

  const handleDownload = async (fileId, filename, document_id, watermark = true) => {
    const token = localStorage.getItem("token");
    try {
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
        if (typeof document_id === "boolean") {
          isWatermark = document_id;
          targetDocId = fileId;
        } else if (!targetDocId || targetDocId === "undefined") {
          targetDocId = fileId;
        }
      }

      if (!targetDocId || targetDocId === "undefined") {
        toast.error("Invalid document ID for download.");
        return;
      }

      // 🔒 1. Request short-lived signed URL (ISO 27001 A.8.3 / SOC 2 CC6.1 - 5 Min TTL)
      let downloadEndpoint = `/api/documents/download/${targetDocId}?watermark=${isWatermark ? 1 : 0}`;
      try {
        const signRes = await axiosInstance.post(
          `/api/documents/signed-download-url`,
          {
            documentId: targetDocId,
            watermark: isWatermark ? 1 : 0,
          },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (signRes.status === 202) {
          showApprovalToast(signRes.data?.message || "This action requires approval.");
          return;
        }
        if (signRes.data?.downloadUrl) {
          downloadEndpoint = signRes.data.downloadUrl;
        }
      } catch (signErr) {
        if (signErr.response?.status === 202) {
          showApprovalToast(signErr.response?.data?.message || "This action requires approval.");
          return;
        }
      }

      const response = await axiosInstance.get(
        downloadEndpoint,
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

      // Extract filename from Content-Disposition header if available
      let downloadFilename = targetFilename || "download";
      const disposition = response.headers?.["content-disposition"] || response.headers?.get?.("content-disposition");
      if (disposition && disposition.indexOf("filename") !== -1) {
        const matches = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
        if (matches != null && matches[1]) {
          downloadFilename = decodeURIComponent(matches[1].trim().replace(/^["']|["']$/g, ""));
        }
      }

      // Sanitize illegal filesystem characters
      let safeFilename = (downloadFilename || targetFilename || "download")
        .replace(/[\\/:*?"<>|]/g, "_")
        .replace(/^_+|_+$/g, "")
        .trim();

      // Ensure file extension is preserved
      if (!/\.[a-zA-Z0-9]+$/.test(safeFilename) && targetFilename && /\.[a-zA-Z0-9]+$/.test(targetFilename)) {
        safeFilename = `${safeFilename}${targetFilename.match(/\.[a-zA-Z0-9]+$/)[0]}`;
      }

      const fileUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.style.display = "none";
      link.href = fileUrl;
      link.setAttribute("download", safeFilename);
      link.download = safeFilename;
      document.body.appendChild(link);
      link.click();

      setTimeout(() => {
        try {
          link.remove();
          window.URL.revokeObjectURL(fileUrl);
        } catch (e) {}
      }, 15000);
      if (typeof setSelectedItems === "function") setSelectedItems([]);
    } catch (error) {
      console.error("Download error:", error);
      toast.error(error.response?.data?.message || "Failed to download file.");
    }
  };

  const handleToggleFavourite = async (file) => {
    const token = localStorage.getItem("token");
    try {
      const newVal = file.is_favourite ? 0 : 1;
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
      
      setFiles((prev) =>
        prev.map((f) => (f.id === file.id ? { ...f, is_favourite: newVal } : f))
      );
      setAllFiles((prev) =>
        prev.map((f) => (f.id === file.id ? { ...f, is_favourite: newVal } : f))
      );
      if (typeof setSelectedItems === "function") setSelectedItems([]);
      toast.success(newVal ? "Added to favourites" : "Removed from favourites");
    } catch (err) {
      console.error(err);
      toast.error("Failed to update favourite");
    }
  };

  const handleToggleShortcut = async (item) => {
    const token = localStorage.getItem("token");
    const folderId = item?.id;
    if (!folderId) return;

    let shortcutIds = [];
    try {
      shortcutIds = JSON.parse(localStorage.getItem("userShortcutFolderIds") || "[]");
    } catch (e) {}

    const isCurrentlyShortcut = Boolean(
      item.is_shortcut === 1 ||
      item.is_shortcut === true ||
      item.isShortcut ||
      shortcutIds.includes(Number(folderId))
    );
    const newVal = isCurrentlyShortcut ? 0 : 1;

    try {
      if (isCurrentlyShortcut) {
        await axiosInstance.delete(`/api/documents/shortcuts/${folderId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success("Shortcut removed successfully");
        const nextIds = shortcutIds.filter((id) => Number(id) !== Number(folderId));
        localStorage.setItem("userShortcutFolderIds", JSON.stringify(nextIds));
      } else {
        await axiosInstance.post(
          `/api/documents/shortcuts`,
          { folderId },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        toast.success("Shortcut added successfully");
        if (!shortcutIds.includes(Number(folderId))) {
          shortcutIds.push(Number(folderId));
          localStorage.setItem("userShortcutFolderIds", JSON.stringify(shortcutIds));
        }
      }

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
      setFiles((prev) =>
        prev.map((f) =>
          Number(f.id) === Number(folderId)
            ? { ...f, is_shortcut: newVal, isShortcut: newVal === 1 }
            : f
        )
      );
      setAllFiles((prev) =>
        prev.map((f) =>
          Number(f.id) === Number(folderId)
            ? { ...f, is_shortcut: newVal, isShortcut: newVal === 1 }
            : f
        )
      );

      window.dispatchEvent(
        new CustomEvent("shortcutsUpdated", {
          detail: { folderId, action: newVal ? "add" : "remove" },
        })
      );
    } catch (err) {
      console.error("Failed to update shortcut:", err);
      toast.error(err.response?.data?.message || "Failed to update shortcut");
    }
  };

  const handleDelete = async (fileId, fileData = null) => {
    if (fileData?.is_granted_access) {
      toast.error("You cannot delete files granted to you by other users.");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      const isVersion = Boolean(
        fileData?.isVersion === true ||
        fileData?.isVersion === 1 ||
        fileData?.file_type === "version" ||
        (fileData?.document_id && String(fileData?.document_id) !== String(fileData?.id))
      );

      let endpoint;
      if (isVersion) {
        endpoint = `/api/documents/versions/${fileId}`;
      } else {
        endpoint = `/api/documents/${fileId}`;
      }

      const response = await axiosInstance.delete(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (response.status === 202 && response.data?.approval_required) {
        showApprovalToast(response.data.message || "This action requires approval.");
        return;
      }

      setFiles((prevFiles) => prevFiles.filter((doc) => doc.id !== fileId));
      if (typeof fetchDocuments === "function") fetchDocuments();
      if (typeof setSelectedItems === "function") setSelectedItems([]);

      const fileName = fileData?.filename || fileData?.name || "File";
      showUndoToast({
        title: "Item Deleted",
        message: `File '${fileName}' moved to Recycle Bin`,
        actionType: "delete",
        onUndo: async () => {
          const restoreToken = localStorage.getItem("token");
          await axiosInstance.post(
            "/api/documents/recyclebin/restore",
            {
              ids: [{ id: fileId, type: isVersion ? "version" : "file" }],
              items: [{ id: fileId, type: isVersion ? "version" : "file" }]
            },
            { headers: { Authorization: `Bearer ${restoreToken}` } }
          );
          if (typeof fetchDocuments === "function") await fetchDocuments();
          toast.success(`Action undone: Restored '${fileName}'`);
        },
      });
    } catch (error) {
      console.error("Delete error:", error);
      toast.error("Failed to delete file.");
    }
  };

  const handleDeleteFolder = async (folderId, folderData = null) => {
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.delete(`/api/documents/folders/${folderId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (response.status === 202 && response.data?.approval_required) {
        showApprovalToast(response.data.message || "This action requires approval.");
        return;
      }

      let folderName = "Folder";
      if (folderData?.name || folderData?.filename) {
        folderName = folderData.name || folderData.filename;
      } else if (Array.isArray(folders)) {
        const found = folders.find((f) => Number(f.id) === Number(folderId));
        if (found?.name) folderName = found.name;
      }

      setFolders((prevFolders) => prevFolders.filter((f) => f.id !== folderId));
      setAllFolders((prevFolders) => prevFolders.filter((f) => f.id !== folderId));
      if (typeof setSelectedItems === "function") setSelectedItems([]);

      showUndoToast({
        title: "Folder Deleted",
        message: `Folder '${folderName}' moved to Recycle Bin`,
        actionType: "delete",
        onUndo: async () => {
          const restoreToken = localStorage.getItem("token");
          await axiosInstance.post(
            "/api/documents/recyclebin/restore",
            {
              ids: [{ id: folderId, type: "folder" }],
              items: [{ id: folderId, type: "folder" }]
            },
            { headers: { Authorization: `Bearer ${restoreToken}` } }
          );
          if (typeof fetchFolders === "function") await fetchFolders();
          if (typeof fetchDocuments === "function") await fetchDocuments();
          toast.success(`Action undone: Restored folder '${folderName}'`);
        },
      });
    } catch (error) {
      console.error("Error deleting folder:", error);
      toast.error("Failed to delete folder.");
    }
  };

  const handlePin = async (fileId) => {
    const token = localStorage.getItem("token");
    try {
      const res = await axiosInstance.post(
        `/api/documents/pin/${fileId}`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const updatedPinnedStatus = res.data.is_pinned !== undefined ? res.data.is_pinned : res.data.isPinned;
      setFiles((prev) =>
        prev.map((f) => (f.id === fileId ? { ...f, is_pinned: updatedPinnedStatus } : f))
      );
      if (typeof setAllFiles === "function") {
        setAllFiles((prev) =>
          prev.map((f) => (f.id === fileId ? { ...f, is_pinned: updatedPinnedStatus } : f))
        );
      }
      if (typeof setSelectedItems === "function") setSelectedItems([]);
      toast.success(updatedPinnedStatus ? "File pinned" : "File unpinned");
    } catch (err) {
      console.error(err);
      toast.error("Failed to pin file");
    }
  };

  const handleFolderDownload = async (folderId, folderName) => {
    const token = localStorage.getItem("token");
    let toastId;
    try {
      if (typeof toast?.loading === "function") {
        toastId = toast.loading("Preparing folder download...");
      } else if (typeof toast?.info === "function") {
        toastId = toast.info("Preparing folder download...", { autoClose: false });
      }

      const response = await axiosInstance.get(
        `/api/documents/download-folder/${folderId}`,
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
        showApprovalToast(obj.message || "This action requires approval.");
        return;
      }

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${folderName || "Folder"}.zip`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      if (typeof setSelectedItems === "function") setSelectedItems([]);
    } catch (error) {
      if (toastId && typeof toast?.dismiss === "function") {
        toast.dismiss(toastId);
      }
      console.error("Folder download error:", error);
      toast.error("Failed to download folder");
    }
  };

  return {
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
  };
};
export default useFolderActions;

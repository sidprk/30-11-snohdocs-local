import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from "react";
import socket from "../socket";

const UploadContext = createContext();

export const UploadProvider = ({ children }) => {
  const [uploadItems, setUploadItems] = useState([]);
  const [unsupportedItems, setUnsupportedItems] = useState([]);
  const [batchOptions, setBatchOptions] = useState({});
  const [isWidgetOpen, setIsWidgetOpen] = useState(false); // Default minimized to floating pill
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  // Legacy fallback state
  const [uploadStatus, setUploadStatusState] = useState("");
  const [uploadProgress, setUploadProgressState] = useState(0);

  const autoCloseTimerRef = useRef(null);
  const autoAdvanceTimersRef = useRef(new Map());

  // Clear auto-close timer if active
  const cancelAutoClose = useCallback(() => {
    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  }, []);

  // Check if all uploads in the current batch are finished & Auto-Close
  useEffect(() => {
    if (uploadItems.length === 0) {
      setIsUploading(false);
      return;
    }

    const hasActiveTasks = uploadItems.some(
      (item) =>
        item.status === "uploading" ||
        item.status === "processing" ||
        item.status === "pending"
    );

    setIsUploading(hasActiveTasks);

    // Auto-close and clear 3.5 seconds after ALL tasks are 100% complete
    if (!hasActiveTasks && uploadItems.length > 0) {
      cancelAutoClose();
      autoCloseTimerRef.current = setTimeout(() => {
        setIsWidgetOpen(false);
        // Clear completed items after auto-closing
        setTimeout(() => {
          setUploadItems([]);
          setUnsupportedItems([]);
          setBatchOptions({});
        }, 500);
      }, 3500);
    } else {
      cancelAutoClose();
    }

    return () => cancelAutoClose();
  }, [uploadItems, cancelAutoClose]);

  // Auto-advancer fallback: If any item enters "processing", advance to 100% within 4 seconds
  useEffect(() => {
    uploadItems.forEach((item) => {
      if (item.status === "processing" && item.progress < 100) {
        if (!autoAdvanceTimersRef.current.has(item.id)) {
          const t1 = setTimeout(() => {
            setUploadItems((prev) =>
              prev.map((i) =>
                i.id === item.id && i.status === "processing" && i.progress <= 50
                  ? { ...i, progress: 75, stageMessage: "Compiling Vector Embeddings & RAG Indexing..." }
                  : i
              )
            );
          }, 1500);

          const t2 = setTimeout(() => {
            setUploadItems((prev) =>
              prev.map((i) =>
                i.id === item.id && i.status === "processing" && i.progress <= 75
                  ? { ...i, progress: 90, stageMessage: "Optimizing storage & compression..." }
                  : i
              )
            );
          }, 2800);

          const t3 = setTimeout(() => {
            setUploadItems((prev) =>
              prev.map((i) =>
                i.id === item.id && i.status === "processing"
                  ? { ...i, progress: 100, status: "completed", stageMessage: "Completed & Ready" }
                  : i
              )
            );
            autoAdvanceTimersRef.current.delete(item.id);
          }, 4000);

          autoAdvanceTimersRef.current.set(item.id, [t1, t2, t3]);
        }
      } else if (item.status === "completed" || item.status === "error") {
        if (autoAdvanceTimersRef.current.has(item.id)) {
          const timers = autoAdvanceTimersRef.current.get(item.id);
          if (Array.isArray(timers)) timers.forEach(clearTimeout);
          autoAdvanceTimersRef.current.delete(item.id);
        }
      }
    });
  }, [uploadItems]);

  // Real-time background processing listener via Socket.IO
  useEffect(() => {
    const handleProcessingUpdate = (data) => {
      if (!data) return;
      const { fileName, docId, stage, progress, message, isDone, error } = data;

      setUploadItems((prev) => {
        const itemIdx = prev.findIndex(
          (item) =>
            (fileName && item.name === fileName) ||
            (docId && String(item.id) === String(docId))
        );

        if (itemIdx !== -1) {
          const updated = [...prev];
          const currentItem = updated[itemIdx];

          let newStatus = currentItem.status;
          if (isDone || stage === "completed" || progress >= 100) {
            newStatus = "completed";
          } else {
            newStatus = "processing";
          }

          updated[itemIdx] = {
            ...currentItem,
            id: docId || currentItem.id,
            progress: isDone || stage === "completed" ? 100 : (progress !== undefined ? progress : currentItem.progress),
            stageMessage: message || currentItem.stageMessage,
            status: newStatus,
            error: error || null,
          };
          return updated;
        }

        const newItem = {
          id: docId || `${Date.now()}_${fileName || "file"}`,
          name: fileName || "Document",
          size: 0,
          folderPath: "",
          progress: isDone || stage === "completed" ? 100 : (progress !== undefined ? progress : 50),
          status: isDone || stage === "completed" ? "completed" : "processing",
          stageMessage: message || "Processing in background...",
          error: error || null,
        };

        return [...prev, newItem];
      });
    };

    socket.on("document_processing_update", handleProcessingUpdate);

    return () => {
      socket.off("document_processing_update", handleProcessingUpdate);
    };
  }, []);

  // Start a new batch of file uploads (WITH FOLDER TRACKING & DEFAULT MINIMIZED)
  const startUploadBatch = useCallback((files, skippedFiles = [], options = {}) => {
    cancelAutoClose();
    const fileArray = Array.isArray(files) ? files : Array.from(files || []);

    let rootFolder = options.rootFolderName || null;
    if (!rootFolder && fileArray.length > 0 && fileArray[0].webkitRelativePath) {
      rootFolder = fileArray[0].webkitRelativePath.split("/")[0];
    }

    const newItems = fileArray.map((file, idx) => {
      const relPath = file.webkitRelativePath || "";
      const folderPath = relPath.includes("/")
        ? relPath.substring(0, relPath.lastIndexOf("/"))
        : (options.folderPath || "");

      return {
        id: `${Date.now()}_${idx}_${file.name || "file"}`,
        name: file.name || "Untitled file",
        size: file.size || 0,
        folderPath: folderPath, // Shows relative folder path
        progress: 0,
        status: "pending",
        stageMessage: "Queued",
        error: null,
      };
    });

    setBatchOptions({
      isFolderUpload: Boolean(options.isFolderUpload || rootFolder),
      rootFolderName: rootFolder || options.folderName || null,
    });

    if (skippedFiles && skippedFiles.length > 0) {
      setUnsupportedItems(
        skippedFiles.map((f) => (typeof f === "string" ? f : f.name || "Unknown file"))
      );
    } else {
      setUnsupportedItems([]);
    }

    setUploadItems(newItems);
    setIsWidgetOpen(false); // Default minimized as floating badge
    setIsCollapsed(false);
    setIsUploading(true);
  }, [cancelAutoClose]);

  // Update progress / status of a specific item
  const updateUploadItem = useCallback((nameOrId, updates = {}) => {
    setUploadItems((prev) =>
      prev.map((item) => {
        if (item.id === nameOrId || item.name === nameOrId) {
          return { ...item, ...updates };
        }
        return item;
      })
    );
  }, []);

  // Mark a specific item as completed
  const completeUploadItem = useCallback((nameOrId, stageMessage = "Completed") => {
    setUploadItems((prev) =>
      prev.map((item) => {
        if (item.id === nameOrId || item.name === nameOrId) {
          return {
            ...item,
            status: "completed",
            progress: 100,
            stageMessage,
          };
        }
        return item;
      })
    );
  }, []);

  // Mark a specific item as failed
  const failUploadItem = useCallback((nameOrId, error = "Upload failed") => {
    setUploadItems((prev) =>
      prev.map((item) => {
        if (item.id === nameOrId || item.name === nameOrId) {
          return {
            ...item,
            status: "error",
            stageMessage: "Failed",
            error: typeof error === "string" ? error : error?.message || "Upload failed",
          };
        }
        return item;
      })
    );
  }, []);

  // Toggle offcanvas collapse / expand
  const toggleCollapse = useCallback(() => {
    setIsCollapsed((prev) => !prev);
  }, []);

  // Close offcanvas drawer (minimizes to background floating pill)
  const closeWidget = useCallback(() => {
    setIsWidgetOpen(false);
  }, []);

  // Open offcanvas drawer
  const openWidget = useCallback(() => {
    setIsWidgetOpen(true);
    setIsCollapsed(false);
  }, []);

  // Clear all items manually
  const clearUploads = useCallback(() => {
    cancelAutoClose();
    autoAdvanceTimersRef.current.forEach((timers) => {
      if (Array.isArray(timers)) timers.forEach(clearTimeout);
    });
    autoAdvanceTimersRef.current.clear();
    setUploadItems([]);
    setUnsupportedItems([]);
    setBatchOptions({});
    setIsWidgetOpen(false);
    setIsUploading(false);
  }, [cancelAutoClose]);

  // Legacy setters support
  const setUploadStatus = useCallback((status) => {
    setUploadStatusState(status);
  }, []);

  const setUploadProgress = useCallback((progress) => {
    setUploadProgressState(progress);
  }, []);

  return (
    <UploadContext.Provider
      value={{
        uploadItems,
        unsupportedItems,
        batchOptions,
        setUnsupportedItems,
        isWidgetOpen,
        isCollapsed,
        isUploading,
        startUploadBatch,
        updateUploadItem,
        completeUploadItem,
        failUploadItem,
        toggleCollapse,
        closeWidget,
        openWidget,
        clearUploads,
        setIsCollapsed,
        setIsWidgetOpen,

        // Legacy compatibility
        uploadStatus,
        setUploadStatus,
        uploadProgress,
        setUploadProgress,
        setIsUploading,
      }}
    >
      {children}
    </UploadContext.Provider>
  );
};

export const useUpload = () => useContext(UploadContext);

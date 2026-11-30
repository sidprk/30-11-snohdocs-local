  // src/utils/uploadService.js

const MAX_DIRECT_UPLOAD = 25 * 1024 * 1024; // 25MB (direct upload for files <= 25MB)
const CHUNK_SIZE = 10 * 1024 * 1024; // 10MB chunks (fast 1-3s transfer, immune to WAN timeouts & proxy resets)

const uploadFileInChunks = async (file, folderId, onProgress, axiosInstance, organizeByMetadata = false, alertSettings = null) => {
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  const uniqueName = Date.now() + "_" + file.name;

  for (let i = 0; i < totalChunks; i++) {
    const chunk = file.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);

    const formData = new FormData();
    formData.append("chunk", chunk);
    formData.append("fileName", uniqueName);
    formData.append("chunkIndex", i);

    // Auto-retry up to 3 times with exponential backoff on network/proxy drop
    const MAX_RETRIES = 3;
    let attempt = 0;
    let chunkSuccess = false;

    while (!chunkSuccess && attempt < MAX_RETRIES) {
      try {
        attempt++;
        await axiosInstance.post("/api/documents/upload-chunk", formData, {
          timeout: 120000, // 2 minutes per 10MB chunk
        });
        chunkSuccess = true;
      } catch (err) {
        console.warn(`[Chunk Upload] Chunk ${i + 1}/${totalChunks} failed on attempt ${attempt}:`, err?.message || err);
        if (attempt >= MAX_RETRIES) {
          throw err;
        }
        // Exponential backoff: wait 1.5s, 3s... before retrying
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
    }

    if (onProgress) {
      const percent = Math.round(((i + 1) / totalChunks) * 100);
      onProgress(percent);
    }
  }

  // MERGE
  const mergePayload = {
    fileName: uniqueName,
    totalChunks,
    folder_id: folderId,
    organizeByMetadata: organizeByMetadata ? "true" : "false"
  };

  if (alertSettings) {
    mergePayload.alert_date = alertSettings.alert_date;
    mergePayload.alert_lead_days = alertSettings.alert_lead_days;
    mergePayload.alert_interval_days = alertSettings.alert_interval_days;
    mergePayload.alert_notify_in_app = alertSettings.alert_notify_in_app ? "true" : "false";
    mergePayload.alert_notify_email = alertSettings.alert_notify_email ? "true" : "false";
  }

  const res = await axiosInstance.post("/api/documents/merge-chunks", mergePayload, {
    timeout: 600000 // 10 minutes timeout for server disk merge of large files
  });

  return res.data;
};

export default async function uploadFiles(filesArray, folderId = null, {
  setUploadProgress = () => { },
  setUploadStatus = () => { },
  startUploadBatch,
  updateUploadItem,
  completeUploadItem,
  failUploadItem,
  onUploadSuccess = () => { },
  axiosInstance,
  organizeByMetadata = false,
  alertSettings = null
} = {}) {
  if (!filesArray || filesArray.length === 0) return;

  const files = Array.from(filesArray);
  const totalFiles = files.length;

  try {
    if (startUploadBatch) {
      startUploadBatch(files);
    } else {
      setUploadProgress(0);
    }

    for (let i = 0; i < totalFiles; i++) {
      const file = files[i];
      if (updateUploadItem) {
        updateUploadItem(file.name, {
          status: "uploading",
          progress: 0,
          stageMessage: "Uploading file...",
        });
      }
      setUploadStatus(`📤 Uploading: ${file.name}`);

      if (file.size <= MAX_DIRECT_UPLOAD) {
        const formData = new FormData();
        formData.append("documents", file);
        if (folderId !== null && folderId !== undefined) {
          formData.append("folder_id", folderId);
        }
        if (organizeByMetadata) {
          formData.append("organizeByMetadata", "true");
        }
        if (alertSettings) {
          formData.append("alert_date", alertSettings.alert_date);
          formData.append("alert_lead_days", alertSettings.alert_lead_days);
          formData.append("alert_interval_days", alertSettings.alert_interval_days);
          formData.append("alert_notify_in_app", alertSettings.alert_notify_in_app ? "true" : "false");
          formData.append("alert_notify_email", alertSettings.alert_notify_email ? "true" : "false");
        }

        await axiosInstance.post(`/api/documents/upload`, formData, {
          onUploadProgress: (e) => {
            const percent = Math.round((e.loaded * 100) / e.total);
            if (updateUploadItem) {
              updateUploadItem(file.name, {
                progress: percent,
                status: percent < 100 ? "uploading" : "processing",
                stageMessage: percent < 100 ? `Uploading (${percent}%)...` : "Processing AI summary & RAG...",
              });
            }
            const overall = ((i + percent / 100) / totalFiles) * 100;
            setUploadProgress(Math.round(overall));
          },
        });
      } else {
        await uploadFileInChunks(file, folderId, (chunkPercent) => {
          if (updateUploadItem) {
            updateUploadItem(file.name, {
              progress: chunkPercent,
              status: chunkPercent < 100 ? "uploading" : "processing",
              stageMessage: chunkPercent < 100 ? `Uploading chunks (${chunkPercent}%)...` : "Merging & indexing AI...",
            });
          }
          const overall = ((i + chunkPercent / 100) / totalFiles) * 100;
          setUploadProgress(Math.round(overall));
        }, axiosInstance, organizeByMetadata, alertSettings);
      }

      if (updateUploadItem) {
        updateUploadItem(file.name, {
          status: "processing",
          progress: 45,
          stageMessage: "Generating AI Summary & Vector Indexing...",
        });
      }
    }

    setUploadStatus("🎉 Upload complete!");
    setUploadProgress(100);

    setTimeout(() => setUploadStatus(""), 2000);

    if (onUploadSuccess) await onUploadSuccess();
    window.dispatchEvent(new Event("documentsUpdated"));

  } catch (err) {
    console.error("uploadFiles error", err);
    if (failUploadItem && files) {
      files.forEach((f) => failUploadItem(f.name, err.response?.data?.message || "Upload failed"));
    }
    setUploadStatus("❌ Upload failed.");
    setUploadProgress(0);
    throw err;
  }
}

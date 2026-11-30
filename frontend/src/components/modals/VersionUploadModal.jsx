// VersionUploadModal.jsx
import React, { useState } from "react";
import { UploadCloud, X, FileText } from "lucide-react";

const VersionUploadModal = ({
  file,
  onClose,
  onUploadSuccess,
  axiosInstance,
  toast,
  useUpload,
}) => {
  const [newVersionFile, setNewVersionFile] = useState(null);
  const [newVersionComment, setNewVersionComment] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  const {
    setUploadProgress,
    setUploadStatus,
    setIsUploading,
    startUploadBatch,
    updateUploadItem,
    completeUploadItem,
    failUploadItem,
  } = useUpload();

  const getDocumentId = (fileObj) => {
    return fileObj.document_id || fileObj.id;
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setNewVersionFile(e.dataTransfer.files[0]);
    }
  };

  const handleVersionUpload = async () => {
    if (!newVersionFile) {
      toast.info("Please select a file to upload.");
      return;
    }

    const ALLOWED_EXTENSIONS = [
      "docx", "doc", "pdf",
      "xls", "xlsx", "csv",
      "ppt", "pptx",
      "jpg", "jpeg", "png",
      "json", "txt"
    ];
    const isFileAllowed = (filename) => {
      if (!filename) return false;
      const ext = filename.split('.').pop().toLowerCase();
      return ALLOWED_EXTENSIONS.includes(ext);
    };
    if (!isFileAllowed(newVersionFile.name)) {
      toast.error("Unsupported file extension! (svg, webp, gif, tiff, bmp are not allowed)");
      return;
    }

    const currentFileName = file.filename || "";
    const newFileName = newVersionFile.name || "";
    const currentExt = currentFileName.includes(".")
      ? currentFileName.split(".").pop().toLowerCase()
      : "";
    const newExt = newFileName.includes(".")
      ? newFileName.split(".").pop().toLowerCase()
      : "";

    if (currentExt !== newExt) {
      toast.error(
        `File type mismatch. Original file is .${currentExt}, but you selected .${newExt}. Please upload the same file type.`
      );
      return;
    }

    const documentIdToUse = getDocumentId(file);

    const formData = new FormData();
    formData.append("file", newVersionFile);
    formData.append("comment", newVersionComment || "No comment provided.");

    try {
      const token = localStorage.getItem("token");
      if (startUploadBatch) {
        startUploadBatch([newVersionFile]);
        updateUploadItem(newVersionFile.name, {
          status: "uploading",
          progress: 30,
          stageMessage: "Uploading new version...",
        });
      } else {
        setIsUploading(true);
        setUploadStatus("📤 Uploading new version...");
        setUploadProgress(30);
      }

      const response = await axiosInstance.put(
        `/api/documents/upload-version/${documentIdToUse}`,
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "multipart/form-data",
          },
          onUploadProgress: (e) => {
            const percent = Math.round((e.loaded * 100) / e.total);
            setUploadProgress(percent);
            if (updateUploadItem) {
              updateUploadItem(newVersionFile.name, {
                progress: percent,
                status: percent < 100 ? "uploading" : "processing",
                stageMessage: percent < 100 ? `Uploading (${percent}%)...` : "Processing version & AI summary...",
              });
            }
          },
        }
      );

      if (completeUploadItem) {
        completeUploadItem(newVersionFile.name, "Completed");
      }

      setUploadStatus("📤 Upload complete. Processing in background...");
      setUploadProgress(100);

      setTimeout(() => {
        setUploadStatus("");
        setIsUploading(false);
      }, 2000);

      if (onUploadSuccess) {
        onUploadSuccess();
      }

      onClose();
    } catch (error) {
      console.error("❌ Version upload error:", error);
      if (failUploadItem) {
        failUploadItem(newVersionFile.name, error.response?.data?.message || "Version upload failed");
      }
      setUploadStatus("❌ Upload failed");
      setUploadProgress(0);
      setTimeout(() => setIsUploading(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 transition-opacity duration-300"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-[20px] w-full max-w-[390px] shadow-2xl border border-gray-100 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 pb-2.5 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-600">
              <UploadCloud className="w-[18px] h-[18px]" />
            </div>
            <div>
              <h3 className="text-[13px] font-bold text-gray-900 leading-tight">
                Upload New Version
              </h3>
              <p className="text-[10px] text-gray-400 mt-0.5">
                for <span className="text-gray-700 font-medium truncate max-w-[180px] inline-block align-bottom">{file.filename}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-6 h-6 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 flex flex-col gap-3.5">
          {/* File Input and Drop Zone */}
          <div>
            <input
              type="file"
              id="fileUploadInput"
              className="hidden"
              onChange={(e) => setNewVersionFile(e.target.files[0])}
            />

            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => document.getElementById("fileUploadInput").click()}
              className={`border-2 border-dashed rounded-[14px] p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-200 ${
                isDragging
                  ? "border-blue-500 bg-blue-50/40 scale-[0.99]"
                  : "border-blue-200 hover:border-blue-400 bg-blue-50/10 hover:bg-blue-50/20"
              }`}
            >
              <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-500 mb-2">
                <UploadCloud className="w-4 h-4" />
              </div>
              <p className="text-xs font-semibold text-gray-800">
                Drag & drop your file here
              </p>
              <p className="text-[9px] text-gray-400 mt-0.5 mb-3 text-center">
                or click to browse from your computer
              </p>
              <span
                className="inline-block px-3.5 py-1.5 bg-white border border-gray-200 hover:border-gray-300 rounded-full text-[9px] font-semibold text-gray-700 hover:bg-gray-50 transition-all shadow-sm select-none"
              >
                Browse File
              </span>
            </div>
          </div>

          {/* Selected File Details */}
          {newVersionFile && (
            <div className="bg-gray-50 border border-gray-100 rounded-[12px] p-2 flex items-center justify-between animate-in slide-in-from-top-2 duration-200">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-rose-50 flex items-center justify-center text-rose-500">
                  <FileText className="w-3.5 h-3.5" />
                </div>
                <div className="text-left">
                  <p className="text-[10px] font-semibold text-gray-800 truncate max-w-[190px]">
                    {newVersionFile.name}
                  </p>
                  <p className="text-[8px] text-gray-400 mt-0.5">
                    Size: {(newVersionFile.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setNewVersionFile(null);
                }}
                className="w-5 h-5 rounded-full bg-rose-100/50 hover:bg-rose-100 flex items-center justify-center text-rose-500 transition-colors"
                title="Remove selected file"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Version Comment Input */}
          <div>
            <label className="block text-[10px] font-semibold text-gray-700 mb-1">
              Version Comment
            </label>
            <input
              className="w-full px-3 py-1.5 rounded-full border border-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-xs placeholder-gray-400 transition-all"
              type="text"
              placeholder="Add a comment for this version..."
              value={newVersionComment}
              onChange={(e) => setNewVersionComment(e.target.value)}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 p-3 bg-gray-50/50 border-t border-gray-100">
          <button
            className="px-3.5 py-1.5 rounded-full border border-gray-200 hover:bg-gray-100 text-gray-700 font-semibold text-[10px] transition-colors"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="px-3.5 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center gap-1.5 text-[10px] transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={handleVersionUpload}
            disabled={!newVersionFile}
          >
            <UploadCloud className="w-3 h-3" />
            Upload Version
          </button>
        </div>
      </div>
    </div>
  );
};

export default VersionUploadModal;

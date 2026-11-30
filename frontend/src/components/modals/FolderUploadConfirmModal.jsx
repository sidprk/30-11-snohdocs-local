import React from "react";
import ReactDOM from "react-dom";
import { Folder, Upload, X, CheckCircle2, AlertTriangle } from "lucide-react";

const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
};

const FolderUploadConfirmModal = ({
  isOpen,
  onClose,
  onConfirm,
  folderData,
  currentFolderName,
}) => {
  if (!isOpen || !folderData) return null;

  const {
    folderName = "Folder",
    allowedFiles = [],
    unallowedFiles = [],
    totalSize = 0,
  } = folderData;

  const handleUpload = () => {
    onConfirm();
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[360px] bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden flex flex-col transition-all duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-md bg-purple-50 text-purple-600 flex items-center justify-center shrink-0 border border-purple-100">
              <Folder size={14} className="fill-purple-500/20 text-purple-600" />
            </div>
            <h3 className="text-[13.5px] font-semibold text-slate-800 leading-tight">
              Upload Folder
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Close"
          >
            <X size={14} />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 space-y-2.5">
          {/* Trust Prompt Text placed ABOVE folder details */}
          <p className="text-[12px] text-slate-600 leading-relaxed m-0">
            Upload all files from this folder? Only do this if you trust the site.
          </p>

          {/* Folder Info Box with smaller folder name */}
          <div className="bg-slate-50/80 border border-slate-200/80 rounded-lg p-2.5 flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-white border border-slate-200 flex items-center justify-center shrink-0 text-purple-600 shadow-2xs">
              <Folder size={15} className="fill-purple-500/20 text-purple-600" />
            </div>
            <div className="min-w-0 flex-1">
              <h4 className="text-[12px] font-medium text-slate-800 truncate" title={folderName}>
                {folderName}
              </h4>
              <p className="text-[10.5px] text-slate-500 mt-0.5 truncate m-0">
                To: <span className="font-medium text-slate-700">{currentFolderName || "My Files (Root)"}</span> • {formatBytes(totalSize)}
              </p>
            </div>
          </div>

          {/* Compact Count Pills */}
          <div className="flex items-center gap-2 text-[11px] pt-0.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-medium">
              <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />
              <span><strong>{allowedFiles.length}</strong> Supported</span>
            </span>

            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium ${
                unallowedFiles.length > 0
                  ? "bg-amber-50 text-amber-800 border-amber-200/80"
                  : "bg-slate-50 text-slate-500 border-slate-200/80"
              }`}
            >
              <AlertTriangle
                size={12}
                className={unallowedFiles.length > 0 ? "text-amber-600 shrink-0" : "text-slate-400 shrink-0"}
              />
              <span>
                <strong>{unallowedFiles.length}</strong> Unsupported {unallowedFiles.length > 0 ? "(Skipped)" : ""}
              </span>
            </span>
          </div>

          {unallowedFiles.length > 0 && (
            <p className="text-[11px] text-amber-700 m-0">
              Note: Only the {allowedFiles.length} supported files will be uploaded.
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-[12px] font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleUpload}
            disabled={allowedFiles.length === 0}
            className={`px-3 py-1.5 text-[12px] font-semibold text-white rounded-lg shadow-xs hover:shadow transition-all flex items-center gap-1.5 cursor-pointer active:scale-[0.98] ${
              allowedFiles.length === 0
                ? "bg-slate-400 cursor-not-allowed opacity-60"
                : "bg-purple-600 hover:bg-purple-700 active:bg-purple-800"
            }`}
          >
            <Upload size={13} />
            <span>Upload ({allowedFiles.length})</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default FolderUploadConfirmModal;

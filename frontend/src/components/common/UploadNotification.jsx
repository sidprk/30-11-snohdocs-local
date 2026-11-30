import React from "react";
import {
  X,
  ChevronDown,
  ChevronUp,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  FileText,
  Upload,
  BrainCircuit,
  Maximize2,
  AlertTriangle,
  Folder,
} from "lucide-react";
import {
  FaFilePdf,
  FaFileWord,
  FaFileExcel,
  FaFileImage,
  FaFilePowerpoint,
  FaFileAlt,
} from "react-icons/fa";
import { useUpload as defaultUseUpload } from "../../context/UploadContext";

const formatBytes = (bytes, decimals = 1) => {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
};

const getFileIcon = (filename) => {
  if (!filename) return <FileText className="w-4 h-4 text-slate-400" />;
  const ext = filename.split(".").pop().toLowerCase();

  switch (ext) {
    case "pdf":
      return <FaFilePdf className="w-4 h-4 text-rose-500" />;
    case "doc":
    case "docx":
      return <FaFileWord className="w-4 h-4 text-blue-600" />;
    case "xls":
    case "xlsx":
    case "csv":
      return <FaFileExcel className="w-4 h-4 text-emerald-600" />;
    case "ppt":
    case "pptx":
      return <FaFilePowerpoint className="w-4 h-4 text-amber-500" />;
    case "png":
    case "jpg":
    case "jpeg":
    case "webp":
    case "svg":
      return <FaFileImage className="w-4 h-4 text-purple-600" />;
    case "txt":
    case "json":
      return <FaFileAlt className="w-4 h-4 text-teal-600" />;
    default:
      return <FileText className="w-4 h-4 text-slate-400" />;
  }
};

const UploadNotification = ({ useUpload: customUseUpload }) => {
  const context = customUseUpload ? customUseUpload() : defaultUseUpload();
  const {
    uploadItems = [],
    unsupportedItems = [],
    batchOptions = {},
    isWidgetOpen,
    isCollapsed,
    toggleCollapse,
    closeWidget,
    openWidget,
    clearUploads,
    uploadStatus,
    uploadProgress,
  } = context;

  const totalItems = uploadItems.length;
  const completedItems = uploadItems.filter((i) => i.status === "completed").length;
  const errorItems = uploadItems.filter((i) => i.status === "error").length;
  const activeItems = uploadItems.filter(
    (i) => i.status === "uploading" || i.status === "processing" || i.status === "pending"
  ).length;

  const isAllDone = totalItems > 0 && activeItems === 0;
  const hasErrors = errorItems > 0;
  const isFolder = batchOptions.isFolderUpload || Boolean(batchOptions.rootFolderName);

  // Overall batch progress calculation
  let overallPercent = 0;
  if (totalItems > 0) {
    const sum = uploadItems.reduce((acc, curr) => {
      if (curr.status === "completed") return acc + 100;
      if (curr.status === "error") return acc + 100;
      return acc + (curr.progress || 0);
    }, 0);
    overallPercent = Math.round(sum / totalItems);
  } else if (uploadProgress) {
    overallPercent = uploadProgress;
  }

  // ─────────────────────────────────────────────────────────────
  // 1️⃣ MINIMIZED FLOATING BADGE (DEFAULT STATE)
  // ─────────────────────────────────────────────────────────────
  if (!isWidgetOpen) {
    if (activeItems > 0 || (totalItems > 0 && !isAllDone)) {
      return (
        <button
          type="button"
          onClick={openWidget}
          className="fixed bottom-6 right-6 z-[99999] flex items-center space-x-2.5 bg-white hover:bg-slate-50 text-slate-800 px-4 py-2.5 rounded-full shadow-xl border border-slate-200/90 cursor-pointer transition-all duration-300 ease-out hover:scale-105 group animate-in slide-in-from-bottom-5"
          style={{
            boxShadow: "0 10px 25px -4px rgba(0, 0, 0, 0.12), 0 4px 10px -2px rgba(0, 0, 0, 0.06)",
          }}
          title="Click to view upload & background processing"
        >
          <div className="relative flex items-center justify-center">
            {isFolder ? (
              <Folder className="w-4 h-4 text-blue-600 animate-pulse" />
            ) : (
              <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
            )}
            <span className="absolute -top-1 -right-1 flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-600"></span>
            </span>
          </div>
          <span className="text-xs font-semibold text-slate-800 truncate max-w-[210px]">
            {isFolder && batchOptions.rootFolderName
              ? `Folder: ${batchOptions.rootFolderName}`
              : `${activeItems} processing in background`}
          </span>
          <span className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200/60 px-2 py-0.5 rounded-full">
            {overallPercent}%
          </span>
          <Maximize2 className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 transition-colors" />
        </button>
      );
    }
    return null;
  }

  // ─────────────────────────────────────────────────────────────
  // 2️⃣ OFFCANVAS DRAWER (WHITE BACKGROUND & BLACK TEXT THEME)
  // ─────────────────────────────────────────────────────────────
  return (
    <div
      className="fixed bottom-6 right-6 z-[99999] w-[420px] max-w-[calc(100vw-32px)] overflow-hidden rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200/90 transition-all duration-300 ease-out animate-in slide-in-from-bottom-6"
      style={{
        boxShadow: "0 20px 45px -10px rgba(0, 0, 0, 0.18), 0 8px 18px -4px rgba(0, 0, 0, 0.08)",
      }}
    >
      {/* ── HEADER ── */}
      <div
        className="flex items-center justify-between px-4 py-3.5 bg-slate-50 border-b border-slate-200/80 cursor-pointer select-none"
        onClick={toggleCollapse}
      >
        <div className="flex items-center space-x-3 min-w-0 pr-2">
          {/* Main Status Icon */}
          <div className="flex-shrink-0">
            {isAllDone ? (
              hasErrors ? (
                <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                </div>
              ) : (
                <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
              )
            ) : isFolder ? (
              <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center">
                <Folder className="w-4 h-4 text-blue-600" />
              </div>
            ) : (
              <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center">
                <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
              </div>
            )}
          </div>

          {/* Title & Detail Counter */}
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-slate-900 truncate">
              {isFolder && batchOptions.rootFolderName
                ? `Folder: ${batchOptions.rootFolderName}`
                : totalItems > 0
                ? isAllDone
                  ? hasErrors
                    ? `Processing Complete (${errorItems} failed)`
                    : `All ${totalItems} Documents Processed`
                  : `Processing ${activeItems} Document${activeItems > 1 ? "s" : ""}`
                : uploadStatus || "Upload & Background Processing"}
            </div>
            <div className="text-[11px] text-slate-500 font-medium truncate flex items-center space-x-1.5 mt-0.5">
              <span>
                {completedItems}/{totalItems || 1} completed
              </span>
              <span>•</span>
              <span className="text-blue-600 flex items-center">
                <BrainCircuit className="w-3 h-3 inline mr-1" />
                AI Summary & RAG
              </span>
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center space-x-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={toggleCollapse}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors"
            title={isCollapsed ? "Expand" : "Collapse"}
            aria-label={isCollapsed ? "Expand drawer" : "Collapse drawer"}
          >
            {isCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={closeWidget}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
            title="Minimize to background"
            aria-label="Minimize drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ── OVERALL PROGRESS BAR LINE ── */}
      <div className="h-1.5 w-full bg-slate-100 overflow-hidden relative">
        <div
          className={`h-full transition-all duration-300 ${
            isAllDone
              ? hasErrors
                ? "bg-amber-500"
                : "bg-emerald-500"
              : "bg-gradient-to-r from-blue-600 to-indigo-600"
          }`}
          style={{ width: `${overallPercent}%` }}
        />
      </div>

      {/* ── UNSUPPORTED FILES WARNING BANNER (IF ANY) ── */}
      {unsupportedItems && unsupportedItems.length > 0 && (
        <div className="px-4 py-2 bg-amber-50/90 border-b border-amber-200/80 flex items-start space-x-2 text-[11px] text-amber-800">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="font-semibold">Skipped unsupported file(s): </span>
            <span className="truncate">{unsupportedItems.join(", ")}</span>
          </div>
        </div>
      )}

      {/* ── OFFCANVAS BODY: ACTIVE PIPELINE LIST ── */}
      {!isCollapsed && (
        <div className="max-h-[300px] overflow-y-auto divide-y divide-slate-100 bg-white text-xs">
          {totalItems > 0 ? (
            uploadItems.map((item) => {
              const isItemActive = item.status === "uploading" || item.status === "processing";
              const isItemCompleted = item.status === "completed";
              const isItemError = item.status === "error";
              const isItemPending = item.status === "pending";

              return (
                <div
                  key={item.id}
                  className="px-4 py-3 hover:bg-slate-50/80 transition-colors space-y-2"
                >
                  {/* Top Row: Icon, Name, Size, Folder Path & Status Badge */}
                  <div className="flex items-center justify-between space-x-2">
                    <div className="flex items-center space-x-2.5 min-w-0">
                      <div className="flex-shrink-0">{getFileIcon(item.name)}</div>
                      <div className="min-w-0">
                        {/* Folder indicator if file belongs to a folder */}
                        {item.folderPath && (
                          <div className="text-[10px] text-blue-600 font-semibold flex items-center truncate max-w-[210px] mb-0.5">
                            <Folder className="w-2.5 h-2.5 inline mr-1 text-blue-500" />
                            {item.folderPath}
                          </div>
                        )}
                        <div
                          className="font-medium text-slate-800 truncate max-w-[210px] text-[12px]"
                          title={item.name}
                        >
                          {item.name}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {item.size ? formatBytes(item.size) : "Ready"}
                        </div>
                      </div>
                    </div>

                    <div className="flex-shrink-0">
                      {isItemPending && (
                        <span className="inline-flex items-center text-[10px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                          <Clock className="w-3 h-3 mr-1" />
                          Queued
                        </span>
                      )}

                      {item.status === "uploading" && (
                        <span className="inline-flex items-center text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                          <Upload className="w-3 h-3 mr-1 animate-bounce" />
                          {item.progress || 0}%
                        </span>
                      )}

                      {item.status === "processing" && (
                        <span className="inline-flex items-center text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200 animate-pulse">
                          <Sparkles className="w-3 h-3 mr-1 text-indigo-600" />
                          {item.progress ? `${item.progress}%` : "Processing"}
                        </span>
                      )}

                      {isItemCompleted && (
                        <span className="inline-flex items-center text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          Completed
                        </span>
                      )}

                      {isItemError && (
                        <span
                          className="inline-flex items-center text-[10px] font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200"
                          title={item.error || "Failed"}
                        >
                          <AlertCircle className="w-3 h-3 mr-1" />
                          Failed
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Processing Step Progress Bar */}
                  {isItemActive && (
                    <div className="space-y-1.5 pt-0.5">
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            item.status === "processing"
                              ? "bg-gradient-to-r from-blue-600 to-indigo-600"
                              : "bg-blue-600"
                          }`}
                          style={{ width: `${item.progress || 25}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                        <span className="truncate flex items-center text-indigo-700 font-medium">
                          <Sparkles className="w-3 h-3 inline mr-1 text-indigo-600" />
                          {item.stageMessage || "Processing AI & indexing..."}
                        </span>
                        <span className="text-slate-600 font-bold flex-shrink-0 ml-2">
                          {item.progress || 25}%
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Error hint */}
                  {isItemError && item.error && (
                    <div className="text-[10.5px] text-rose-600 bg-rose-50 p-1 rounded border border-rose-200" title={item.error}>
                      {item.error}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            // Single Legacy upload fallback
            <div className="px-4 py-3 space-y-2">
              <div className="flex items-center justify-between text-[12px] text-slate-700">
                <span>{uploadStatus || "Processing document..."}</span>
                <span className="font-bold text-blue-600">{uploadProgress || 0}%</span>
              </div>
              <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${uploadProgress || 0}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── FOOTER ── */}
      <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between text-[11px] text-slate-500">
        <div>
          {activeItems > 0 ? (
            <span className="text-blue-700 font-medium">Running in background...</span>
          ) : (
            <span className="text-emerald-700 font-medium">All tasks completed (Auto-closing...)</span>
          )}
        </div>
        <div className="flex items-center space-x-2">
          {isAllDone && (
            <button
              type="button"
              onClick={clearUploads}
              className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-0.5 rounded hover:bg-slate-200/60 transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={closeWidget}
            className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-0.5 rounded hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            Minimize
          </button>
        </div>
      </div>
    </div>
  );
};

export default UploadNotification;

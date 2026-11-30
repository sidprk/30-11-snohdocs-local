import React, { useState, useEffect } from "react";
import {
  AlertTriangle,
  Copy,
  FileText,
  Folder,
  X,
  Check,
  RefreshCw,
  ArrowRight,
  Info,
  ChevronLeft,
  ChevronRight,
  Layers,
  FileSpreadsheet,
  FileCode,
  Image as ImageIcon
} from "lucide-react";

const formatBytes = (bytes) => {
  if (bytes === undefined || bytes === null || isNaN(bytes)) return "—";
  if (Number(bytes) === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

const formatDate = (dateStr) => {
  if (!dateStr) return "—";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch (e) {
    return "—";
  }
};

const getItemIcon = (type, name) => {
  if (type === "folder") {
    return <Folder size={20} className="text-amber-500 fill-amber-500 shrink-0" />;
  }
  const ext = (name || "").split(".").pop().toLowerCase();
  if (["png", "jpg", "jpeg", "webp", "gif", "svg"].includes(ext)) {
    return <ImageIcon size={20} className="text-purple-500 shrink-0" />;
  }
  if (["xls", "xlsx", "csv"].includes(ext)) {
    return <FileSpreadsheet size={20} className="text-emerald-500 shrink-0" />;
  }
  if (["js", "jsx", "ts", "tsx", "html", "css", "json", "py"].includes(ext)) {
    return <FileCode size={20} className="text-indigo-500 shrink-0" />;
  }
  return <FileText size={20} className="text-blue-500 shrink-0" />;
};

const ConflictResolverModal = ({
  isOpen,
  onClose,
  conflicts = [],
  onResolve,
  targetFolderName = "Destination"
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [applyToAll, setApplyToAll] = useState(false);
  const [selectedResolutions, setSelectedResolutions] = useState({});
  const [folderFilesResolution, setFolderFilesResolution] = useState("skip"); // 'skip' | 'rename' | 'replace'
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Initialize default resolutions (default to 'rename' / Keep Both)
  useEffect(() => {
    if (conflicts && conflicts.length > 0) {
      const initial = {};
      conflicts.forEach((c) => {
        initial[`${c.type}_${c.id}`] = "rename";
      });
      setSelectedResolutions(initial);
      setCurrentIndex(0);
      setApplyToAll(false);
    }
  }, [conflicts, isOpen]);

  if (!isOpen || !conflicts || conflicts.length === 0) return null;

  const currentConflict = conflicts[currentIndex] || conflicts[0];
  const currentKey = `${currentConflict.type}_${currentConflict.id}`;
  const currentChoice = selectedResolutions[currentKey] || "rename";

  const handleSelectAction = (action) => {
    if (applyToAll) {
      // Apply to all conflicts of same or all types
      const updated = { ...selectedResolutions };
      conflicts.forEach((c) => {
        if (c.type === "folder" && action === "replace") {
          updated[`${c.type}_${c.id}`] = "merge";
        } else {
          updated[`${c.type}_${c.id}`] = action;
        }
      });
      setSelectedResolutions(updated);
    } else {
      setSelectedResolutions((prev) => ({
        ...prev,
        [currentKey]: action
      }));

      // If not on last item, optionally advance to next
      if (currentIndex < conflicts.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      }
    }
  };

  const handleApplyAllBatch = (action) => {
    const updated = { ...selectedResolutions };
    conflicts.forEach((c) => {
      if (c.type === "folder" && action === "replace") {
        updated[`${c.type}_${c.id}`] = "merge";
      } else {
        updated[`${c.type}_${c.id}`] = action;
      }
    });
    setSelectedResolutions(updated);
  };

  const handleConfirm = async () => {
    const fileResolutions = {};
    const folderResolutions = {};

    conflicts.forEach((c) => {
      const choice = selectedResolutions[`${c.type}_${c.id}`] || "rename";
      if (c.type === "file") {
        fileResolutions[c.id] = choice;
      } else {
        folderResolutions[c.id] = choice;
      }
    });

    setIsSubmitting(true);
    try {
      if (onResolve) {
        await onResolve({
          files: fileResolutions,
          folders: folderResolutions,
          folderFilesResolution
        });
      }
    } catch (err) {
      console.error("Conflict resolve error:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalConflicts = conflicts.length;

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[1200] p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl w-full max-w-[540px] shadow-2xl flex flex-col overflow-hidden border border-slate-100 animate-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/60 flex items-center justify-center text-amber-600 shadow-xs">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-gray-800 leading-tight">
                Duplicate Name Conflict
              </h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {totalConflicts === 1
                  ? "An item with this name already exists in destination"
                  : `${totalConflicts} items have identical names in destination`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer border-none bg-transparent"
            title="Cancel"
          >
            <X size={16} />
          </button>
        </div>

        {/* Multi-item Pagination Bar (if > 1 item) */}
        {totalConflicts > 1 && (
          <div className="px-5 py-2.5 bg-blue-50/50 border-b border-blue-100/60 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-gray-600 font-medium">
              <Layers size={13} className="text-[#2962ff]" />
              <span>
                Conflict <strong className="text-gray-900">{currentIndex + 1}</strong> of{" "}
                <strong className="text-gray-900">{totalConflicts}</strong>
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                className="w-6 h-6 flex items-center justify-center rounded border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                title="Previous conflict"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                disabled={currentIndex === totalConflicts - 1}
                onClick={() => setCurrentIndex((prev) => Math.min(totalConflicts - 1, prev + 1))}
                className="w-6 h-6 flex items-center justify-center rounded border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                title="Next conflict"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <div className="p-5 overflow-y-auto max-h-[62vh] space-y-4">
          
          {/* Conflicting Item Header Info */}
          <div className="flex items-center gap-3 p-3 bg-gray-50/80 rounded-xl border border-gray-200/80">
            <div className="w-10 h-10 rounded-lg bg-white border border-gray-200 flex items-center justify-center shrink-0 shadow-xs">
              {getItemIcon(currentConflict.type, currentConflict.name)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-gray-200 text-gray-700">
                  {currentConflict.type}
                </span>
                <span className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                  {currentConflict.name}
                </span>
              </div>
              <p className="text-[11px] text-gray-500 truncate mt-0.5">
                Already exists in <span className="font-medium text-gray-700">{targetFolderName || "current folder"}</span>
              </p>
            </div>
          </div>

          {/* Comparison Details (Source vs Existing) */}
          {currentConflict.type === "file" ? (
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-lg border border-blue-100 bg-blue-50/30 flex flex-col gap-1">
                <div className="font-bold text-blue-900 flex items-center gap-1">
                  <span>Source (Copying)</span>
                </div>
                <div className="text-gray-600">
                  Size: <strong className="text-gray-800">{formatBytes(currentConflict.sourceSize)}</strong>
                </div>
                <div className="text-gray-500 text-[10px]">
                  Date: {formatDate(currentConflict.sourceUpdatedAt)}
                </div>
              </div>

              <div className="p-2.5 rounded-lg border border-gray-200 bg-white flex flex-col gap-1">
                <div className="font-bold text-gray-700 flex items-center gap-1">
                  <span>Existing in Destination</span>
                </div>
                <div className="text-gray-600">
                  Size: <strong className="text-gray-800">{formatBytes(currentConflict.existingSize)}</strong>
                </div>
                <div className="text-gray-500 text-[10px]">
                  Date: {formatDate(currentConflict.existingUpdatedAt)}
                </div>
              </div>
            </div>
          ) : (
            currentConflict.duplicateFilesCount > 0 && (
              <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50/50 text-[11px] text-amber-800">
                <div className="font-semibold flex items-center gap-1.5">
                  <Info size={13} className="text-amber-600 shrink-0" />
                  <span>
                    Folder contains {currentConflict.duplicateFilesCount} file(s) that also already exist inside the destination folder.
                  </span>
                </div>
              </div>
            )
          )}

          {/* Resolution Options */}
          <div className="space-y-2 pt-1">
            <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
              Choose an action:
            </label>

            {/* Option 1: Keep Both (Auto-rename) */}
            <div
              onClick={() => handleSelectAction("rename")}
              className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-3 select-none ${
                currentChoice === "rename"
                  ? "border-[#2962ff] bg-blue-50/50 shadow-xs"
                  : "border-gray-200 hover:border-blue-300 hover:bg-gray-50/60"
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                  currentChoice === "rename"
                    ? "border-[#2962ff] bg-[#2962ff] text-white"
                    : "border-gray-300 bg-white"
                }`}
              >
                {currentChoice === "rename" && <Check size={10} strokeWidth={3} />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-[13px] font-bold text-gray-800">
                    Keep Both (Auto-rename)
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-blue-100 text-[#2962ff]">
                    Recommended
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                  Copy will be renamed to:{" "}
                  <strong className="text-gray-700">{currentConflict.suggestedName}</strong>
                </p>
              </div>
            </div>

            {/* Option 2: Replace / Merge with new */}
            {currentConflict.type === "file" ? (
              <div
                onClick={() => handleSelectAction("replace")}
                className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-3 select-none ${
                  currentChoice === "replace"
                    ? "border-amber-500 bg-amber-50/50 shadow-xs"
                    : "border-gray-200 hover:border-amber-300 hover:bg-gray-50/60"
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                    currentChoice === "replace"
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-gray-300 bg-white"
                  }`}
                >
                  {currentChoice === "replace" && <Check size={10} strokeWidth={3} />}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-xs sm:text-[13px] font-bold text-gray-800 block">
                    Replace with new
                  </span>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Overwrite the existing file with the copied item.
                  </p>
                </div>
              </div>
            ) : (
              <div
                onClick={() => handleSelectAction("merge")}
                className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-3 select-none ${
                  currentChoice === "merge"
                    ? "border-amber-500 bg-amber-50/50 shadow-xs"
                    : "border-gray-200 hover:border-amber-300 hover:bg-gray-50/60"
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                    currentChoice === "merge"
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-gray-300 bg-white"
                  }`}
                >
                  {currentChoice === "merge" && <Check size={10} strokeWidth={3} />}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-xs sm:text-[13px] font-bold text-gray-800 block">
                    Merge / Continue into existing folder
                  </span>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Keep the existing folder and copy non-duplicate items into it.
                  </p>
                </div>
              </div>
            )}

            {/* Option 3: Skip */}
            <div
              onClick={() => handleSelectAction("skip")}
              className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-3 select-none ${
                currentChoice === "skip"
                  ? "border-slate-500 bg-slate-50 shadow-xs"
                  : "border-gray-200 hover:border-slate-300 hover:bg-gray-50/60"
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                  currentChoice === "skip"
                    ? "border-slate-600 bg-slate-600 text-white"
                    : "border-gray-300 bg-white"
                }`}
              >
                {currentChoice === "skip" && <Check size={10} strokeWidth={3} />}
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-xs sm:text-[13px] font-bold text-gray-800 block">
                  Skip
                </span>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Do not copy this item. Existing file remains unchanged.
                </p>
              </div>
            </div>
          </div>

          {/* Sub-setting for Folders if Merge is selected */}
          {currentConflict.type === "folder" && currentChoice === "merge" && (
            <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs space-y-2 animate-in fade-in">
              <label className="font-semibold text-gray-700 block text-[11px]">
                For duplicate files inside this folder:
              </label>
              <div className="flex items-center gap-4 text-[11px]">
                <label className="flex items-center gap-1.5 cursor-pointer text-gray-700">
                  <input
                    type="radio"
                    name="folderFilesResolution"
                    value="skip"
                    checked={folderFilesResolution === "skip"}
                    onChange={() => setFolderFilesResolution("skip")}
                    className="accent-[#2962ff]"
                  />
                  <span>Skip duplicate files</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer text-gray-700">
                  <input
                    type="radio"
                    name="folderFilesResolution"
                    value="rename"
                    checked={folderFilesResolution === "rename"}
                    onChange={() => setFolderFilesResolution("rename")}
                    className="accent-[#2962ff]"
                  />
                  <span>Auto-rename files</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer text-gray-700">
                  <input
                    type="radio"
                    name="folderFilesResolution"
                    value="replace"
                    checked={folderFilesResolution === "replace"}
                    onChange={() => setFolderFilesResolution("replace")}
                    className="accent-[#2962ff]"
                  />
                  <span>Replace files</span>
                </label>
              </div>
            </div>
          )}

          {/* Apply to All Checkbox & Batch Buttons */}
          {totalConflicts > 1 && (
            <div className="pt-2 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer select-none text-[11px] text-gray-700 font-semibold">
                <input
                  type="checkbox"
                  checked={applyToAll}
                  onChange={(e) => setApplyToAll(e.target.checked)}
                  className="rounded border-gray-300 text-[#2962ff] focus:ring-[#2962ff] accent-[#2962ff]"
                />
                <span>Apply choice to all remaining conflicts</span>
              </label>

              <div className="flex items-center gap-1.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => handleApplyAllBatch("rename")}
                  className="px-2 py-1 rounded bg-blue-50 text-[#2962ff] hover:bg-blue-100 font-semibold cursor-pointer border-none transition-colors"
                >
                  Rename All
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyAllBatch("replace")}
                  className="px-2 py-1 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 font-semibold cursor-pointer border-none transition-colors"
                >
                  Replace All
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyAllBatch("skip")}
                  className="px-2 py-1 rounded bg-gray-100 text-gray-700 hover:bg-gray-200 font-semibold cursor-pointer border-none transition-colors"
                >
                  Skip All
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-gray-100 bg-gray-50/70 flex items-center justify-between gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-full border border-gray-200 hover:bg-gray-100 text-gray-700 text-xs font-semibold cursor-pointer transition-colors bg-white shadow-xs"
          >
            Cancel
          </button>

          <button
            onClick={handleConfirm}
            disabled={isSubmitting}
            className={`px-5 py-2 rounded-full bg-[#2962ff] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer transition-colors flex items-center gap-2 shadow-xs border-none outline-none ${
              isSubmitting ? "opacity-75 cursor-not-allowed" : ""
            }`}
          >
            {isSubmitting ? (
              <>
                <RefreshCw size={13} className="animate-spin" />
                <span>Applying...</span>
              </>
            ) : (
              <>
                <span>Resolve & Continue</span>
                <ArrowRight size={13} />
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
};

export default ConflictResolverModal;

import React, { useState } from "react";
import { toast } from "react-toastify";
import { RotateCcw, Trash2, FolderSymlink, Loader2 } from "lucide-react";

// Track the latest undoable action across the application
let latestUndoAction = null;
let isUndoingGlobally = false;

export const hasActiveUndoAction = () => {
  if (!latestUndoAction || !latestUndoAction.onUndo) return false;
  const isExpired = Date.now() - latestUndoAction.timestamp > (latestUndoAction.autoClose + 1000);
  if (isExpired) {
    latestUndoAction = null;
    return false;
  }
  return true;
};

export const executeLatestUndo = async () => {
  if (!hasActiveUndoAction() || isUndoingGlobally) {
    return false;
  }

  isUndoingGlobally = true;
  const action = latestUndoAction;
  latestUndoAction = null; // Clear immediately to avoid duplicate triggers

  try {
    action.dismissToast?.();
  } catch (e) {
    // ignore
  }

  try {
    await action.onUndo();
    return true;
  } catch (err) {
    console.error("Undo failed:", err);
    const errMsg = err.response?.data?.message || err.message || "Failed to undo action.";
    toast.error(errMsg);
    return false;
  } finally {
    isUndoingGlobally = false;
  }
};

// Global keydown listener for Ctrl+Z / Cmd+Z rollback
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => {
    // 1. Guard against text inputs, textareas, and contentEditable elements
    const activeEl = document.activeElement;
    const isTextInput =
      activeEl &&
      ((activeEl.tagName === "INPUT" &&
        ![
          "checkbox",
          "radio",
          "button",
          "submit",
          "file",
          "range",
          "color",
          "image",
        ].includes(activeEl.type)) ||
        activeEl.tagName === "TEXTAREA" ||
        activeEl.isContentEditable);

    if (isTextInput) return;

    // 2. Modifiers (Ctrl on Windows/Linux, Cmd on Mac)
    const isMac =
      typeof navigator !== "undefined" &&
      navigator.platform?.toUpperCase().indexOf("MAC") >= 0;
    const modifier = isMac ? e.metaKey : e.ctrlKey;

    if (
      modifier &&
      !e.altKey &&
      !e.shiftKey &&
      (e.key === "z" || e.key === "Z" || e.code === "KeyZ")
    ) {
      if (hasActiveUndoAction()) {
        e.preventDefault();
        executeLatestUndo();
      }
    }
  });
}

/**
 * Custom Interactive Action Toast with Instant Undo
 */
const UndoToastContent = ({
  title,
  message,
  actionType = "move", // "move" | "delete"
  onUndo,
  closeToast,
}) => {
  const [isUndoing, setIsUndoing] = useState(false);

  const isMac =
    typeof navigator !== "undefined" &&
    navigator.platform?.toUpperCase().indexOf("MAC") >= 0;
  const shortcutLabel = isMac ? "⌘Z" : "Ctrl+Z";

  const handleUndoClick = async (e) => {
    e.stopPropagation();
    if (isUndoing || !onUndo) return;

    try {
      setIsUndoing(true);
      await onUndo();
      closeToast?.();
    } catch (err) {
      console.error("Undo action failed:", err);
      const errMsg = err.response?.data?.message || err.message || "Failed to undo action.";
      toast.error(errMsg);
      setIsUndoing(false);
    }
  };

  const getIcon = () => {
    if (actionType === "delete") {
      return <Trash2 size={16} className="text-rose-600" />;
    }
    return <FolderSymlink size={16} className="text-blue-600" />;
  };

  return (
    <div className="flex items-center justify-between gap-3 w-full py-0.5 select-none">
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border shadow-xs ${
            actionType === "delete"
              ? "bg-rose-50 border-rose-200"
              : "bg-blue-50 border-blue-200"
          }`}
        >
          {getIcon()}
        </div>
        <div className="flex flex-col min-w-0 flex-1">
          {title && (
            <span className="text-[10.5px] font-bold text-gray-400 uppercase tracking-wider leading-none mb-0.5">
              {title}
            </span>
          )}
          <p
            className="text-[12.5px] text-gray-800 leading-snug font-medium m-0 truncate"
            title={message}
          >
            {message}
          </p>
        </div>
      </div>

      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={handleUndoClick}
          disabled={isUndoing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-900 hover:bg-black text-white text-[11.5px] font-bold shadow-sm hover:shadow transition active:scale-95 cursor-pointer border-none disabled:opacity-50 disabled:cursor-not-allowed"
          title={`Click or press ${shortcutLabel} to undo`}
        >
          {isUndoing ? (
            <>
              <Loader2 size={13} className="animate-spin text-white" />
              <span>Undoing...</span>
            </>
          ) : (
            <>
              <RotateCcw size={13} className="text-blue-300" />
              <span>Undo</span>
              <kbd className="hidden sm:inline-block ml-1 px-1.5 py-0.5 bg-gray-800 text-gray-300 rounded text-[9.5px] font-mono border border-gray-700">
                {shortcutLabel}
              </kbd>
            </>
          )}
        </button>
      </div>
    </div>
  );
};

/**
 * Display a 5-second interactive Action Toast offering instant [Undo]
 * @param {object} params
 * @param {string} params.message - The descriptive message (e.g. "File 'Q3_Draft.docx' moved to Archive")
 * @param {string} [params.title] - Optional label (e.g. "File Moved", "Item Deleted")
 * @param {("move"|"delete")} [params.actionType="move"] - Determines the badge icon & styling
 * @param {Function} params.onUndo - Async function to revert the move/delete action
 * @param {number} [params.autoClose=5000] - Duration in ms before the action permanently commits
 */
export const showUndoToast = ({
  message,
  title,
  actionType = "move",
  onUndo,
  autoClose = 5000,
}) => {
  let toastId = null;

  const wrappedUndo = async () => {
    latestUndoAction = null;
    await onUndo();
  };

  toastId = toast(
    ({ closeToast }) => (
      <UndoToastContent
        title={title}
        message={message}
        actionType={actionType}
        onUndo={wrappedUndo}
        closeToast={closeToast}
      />
    ),
    {
      position: "bottom-center",
      autoClose: autoClose, // 5 seconds
      hideProgressBar: false,
      closeOnClick: false, // Prevent immediate dismissal so Undo button handles click first
      pauseOnHover: true,
      draggable: true,
      theme: "light",
      onClose: () => {
        if (latestUndoAction && latestUndoAction.id === toastId) {
          latestUndoAction = null;
        }
      },
      style: {
        borderRadius: "14px",
        boxShadow:
          "0 10px 25px -5px rgba(0, 0, 0, 0.12), 0 4px 6px -2px rgba(0, 0, 0, 0.05)",
        border: "1px solid rgba(226, 232, 240, 0.9)",
        background: "#ffffff",
        minWidth: "340px",
        maxWidth: "500px",
        padding: "10px 14px",
      },
    }
  );

  latestUndoAction = {
    id: toastId,
    onUndo,
    message,
    timestamp: Date.now(),
    autoClose: autoClose || 5000,
    dismissToast: () => toast.dismiss(toastId),
  };

  return toastId;
};

export default showUndoToast;


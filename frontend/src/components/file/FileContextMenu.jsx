// FileContextMenu.jsx
import React, { useState, useLayoutEffect, useEffect, useRef } from "react";
import axios from "axios";
import PrintModal from "../modals/PrintModal";
import { toast } from "react-toastify";
import {
  Download,
  Share2,
  FileText,
  Pin,
  PinOff,
  Upload,
  Trash2,
  FolderSymlink,
  Pencil,
  FolderOpen,
  Copy,
  RefreshCw,
  Sparkles,
  ChevronRight,
  Printer,
  Bell,
  Eye,
  Shield,
  X,
  Users
} from "lucide-react";
import { FaRegStar } from "react-icons/fa6";

const FileContextMenu = ({
  file,
  menuPosition,
  source,
  role,
  onDownload,
  onShare,
  onGrantAccess,
  onPreview,
  onDelete,
  onRename,
  onMove,
  onCopy,
  onPin,
  onToggleFavourite,
  setShowUploadModal,
  handleGetSummary,
  handleGetDetails,
  handleConvertOptionClick,
  navigate,
  menuRef,
  setOpenMenuId,
  onDetailsClick,
  onSetAlert,
  onPrint,
  onAddShortcut,
  onToggleShortcut,
  onRedact,
}) => {
  const [showDownloadSubmenu, setShowDownloadSubmenu] = useState(false);
  const [showShareSubmenu, setShowShareSubmenu] = useState(false);
  const [showConvertSubmenu, setShowConvertSubmenu] = useState(false);
  const [adjustedPosition, setAdjustedPosition] = useState(menuPosition);

  const localRef = useRef(null);
  const effectiveMenuRef = menuRef || localRef;
  const lastActiveParentRef = useRef(null);

  const normRole = (role || file.role || file.permission || "viewer").toLowerCase();
  const isOwner = normRole === "owner";
  const isEditor = normRole === "editor" || isOwner;
  const isViewer = normRole === "viewer" || (!isOwner && !isEditor);

  const formatSize = (bytes) => {
    if (bytes === undefined || bytes === null || isNaN(Number(bytes))) return "0 Bytes";
    const numBytes = Number(bytes);
    if (numBytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(numBytes) / Math.log(k));
    return parseFloat((numBytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  useLayoutEffect(() => {
    if (!effectiveMenuRef.current) return;
    const rect = effectiveMenuRef.current.getBoundingClientRect();
    let newX = menuPosition?.x || 0;
    let newY = menuPosition?.y || 0;

    if (newX + rect.width > window.innerWidth) {
      newX = window.innerWidth - rect.width - 10;
    }
    if (newX < 0) {
      newX = 10;
    }

    if (newY + rect.height > window.innerHeight) {
      newY = window.innerHeight - rect.height - 10;
    }
    if (newY < 0) {
      newY = 10;
    }

    setAdjustedPosition({ x: newX, y: newY });
  }, [menuPosition, effectiveMenuRef]);

  const handlePrint = () => {
    const isFolder = !file.filename;
    if (isFolder) return;
    if (onPrint) {
      onPrint(file);
      setOpenMenuId(null);
      return;
    }
    onPrint();
    setOpenMenuId(null);
  };

  useEffect(() => {
    if (source !== "myfiles") return;

    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
        handlePrint();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [file, source]);

  const handleDownloadWithWatermark = (fileId, filename, document_id) => {
    onDownload(fileId, filename, document_id, true);
    setShowDownloadSubmenu(false);
    setOpenMenuId(null);
  };

  const handleDownloadWithoutWatermark = (fileId, filename, document_id) => {
    onDownload(fileId, filename, document_id, false);
    setShowDownloadSubmenu(false);
    setOpenMenuId(null);
  };

  const isPdfOrImage = (file) => {
    if (!file || file.isFolder) return false;
    const lowerName = (file.filename || file.name || "").toLowerCase();
    const mimeType = (file.mimetype || file.file_type || file.mime_type || "").toLowerCase();

    return (
      mimeType.includes("pdf") ||
      lowerName.endsWith(".pdf") ||
      mimeType.includes("image/") ||
      mimeType.startsWith("image/") ||
      mimeType.includes("word") ||
      mimeType.includes("officedocument") ||
      [".jpg", ".jpeg", ".png", ".gif", ".bmp", ".tiff", ".webp", ".svg", ".docx", ".doc", ".odt", ".rtf"].some((ext) =>
        lowerName.endsWith(ext)
      )
    );
  };

  const isEditable = (file) => {
    if (!file || file.isFolder) return false;
    const lowerName = (file.filename || file.name || "").toLowerCase();
    const mimeType = (file.mimetype || "").toLowerCase();

    const permittedExtensions = [
      "txt",
      "text",
      "html",
      "htm",
      "docx",
      "doc",
      "xlsx",
      "xls",
      "pptx",
      "ppt",
      "csv",
      "json",
      "md",
      "markdown",
      "log",
    ];

    const hasPermittedExtension = permittedExtensions.some((ext) =>
      lowerName.endsWith(`.${ext}`)
    );

    const permittedMimeTypes = [
      "text/plain",
      "text/html",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.ms-powerpoint",
      "text/csv",
      "application/json",
      "text/markdown",
    ];

    const hasPermittedMimeType = permittedMimeTypes.includes(mimeType);

    return hasPermittedExtension || hasPermittedMimeType;
  };

  useEffect(() => {
    // Prevent background page scrolling when context menu is open
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const preventScroll = (e) => {
      if (effectiveMenuRef?.current && effectiveMenuRef.current.contains(e.target)) {
        return;
      }
      e.preventDefault();
    };

    window.addEventListener("wheel", preventScroll, { passive: false });
    window.addEventListener("touchmove", preventScroll, { passive: false });

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("wheel", preventScroll);
      window.removeEventListener("touchmove", preventScroll);
    };
  }, [effectiveMenuRef]);

  // Auto-focus first menu item on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      if (effectiveMenuRef?.current) {
        const firstItem = effectiveMenuRef.current.querySelector('[data-menu-item="main"]');
        if (firstItem) {
          firstItem.focus({ preventScroll: true });
        }
      }
    }, 40);

    return () => clearTimeout(timer);
  }, [effectiveMenuRef]);

  // Keyboard navigation listener (Arrow keys, Enter, Esc, Tab)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!effectiveMenuRef?.current) return;

      // Ignore shortcuts with Ctrl/Cmd/Alt
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      // If an unrelated text input or textarea outside menu is active, ignore
      const activeEl = document.activeElement;
      const isInsideMenu = effectiveMenuRef.current.contains(activeEl);
      if (!isInsideMenu && (activeEl?.tagName === "INPUT" || activeEl?.tagName === "TEXTAREA")) {
        return;
      }

      const key = e.key;
      const navKeys = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Enter", "Escape", "Tab"];
      if (!navKeys.includes(key)) {
        return;
      }

      const isSubActive = activeEl && activeEl.getAttribute && activeEl.getAttribute("data-menu-item") === "sub";
      const isMainActive = activeEl && activeEl.getAttribute && activeEl.getAttribute("data-menu-item") === "main";

      // 1. ESCAPE: Close submenu if open, otherwise close entire menu
      if (key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (showDownloadSubmenu || showShareSubmenu || showConvertSubmenu) {
          setShowDownloadSubmenu(false);
          setShowShareSubmenu(false);
          setShowConvertSubmenu(false);
          if (lastActiveParentRef.current && effectiveMenuRef.current.contains(lastActiveParentRef.current)) {
            lastActiveParentRef.current.focus({ preventScroll: true });
          } else {
            const firstMain = effectiveMenuRef.current.querySelector('[data-menu-item="main"]');
            firstMain?.focus({ preventScroll: true });
          }
        } else {
          setOpenMenuId(null);
        }
        return;
      }

      // 2. ARROW RIGHT: Expand submenu on expandable parent
      if (key === "ArrowRight") {
        if (isMainActive) {
          const subType = activeEl.getAttribute("data-has-submenu");
          if (subType) {
            e.preventDefault();
            e.stopPropagation();
            lastActiveParentRef.current = activeEl;
            if (subType === "download") {
              setShowDownloadSubmenu(true);
              setShowShareSubmenu(false);
              setShowConvertSubmenu(false);
            } else if (subType === "share") {
              setShowShareSubmenu(true);
              setShowDownloadSubmenu(false);
              setShowConvertSubmenu(false);
            } else if (subType === "convert") {
              setShowConvertSubmenu(true);
              setShowDownloadSubmenu(false);
              setShowShareSubmenu(false);
            }
            setTimeout(() => {
              const firstSubItem = effectiveMenuRef.current?.querySelector(
                `[data-submenu="${subType}"] [data-menu-item="sub"]:not([data-disabled="true"])`
              );
              firstSubItem?.focus({ preventScroll: true });
            }, 30);
            return;
          }
        }
        return;
      }

      // 3. ARROW LEFT: Close submenu and return to parent
      if (key === "ArrowLeft") {
        if (isSubActive || showDownloadSubmenu || showShareSubmenu || showConvertSubmenu) {
          e.preventDefault();
          e.stopPropagation();
          setShowDownloadSubmenu(false);
          setShowShareSubmenu(false);
          setShowConvertSubmenu(false);
          if (lastActiveParentRef.current && effectiveMenuRef.current.contains(lastActiveParentRef.current)) {
            lastActiveParentRef.current.focus({ preventScroll: true });
          } else {
            const firstMain = effectiveMenuRef.current.querySelector('[data-menu-item="main"]');
            firstMain?.focus({ preventScroll: true });
          }
          return;
        }
        return;
      }

      // 4. ENTER: Trigger item action or expand submenu
      if (key === "Enter") {
        if (isSubActive) {
          e.preventDefault();
          e.stopPropagation();
          if (activeEl.getAttribute("data-disabled") !== "true") {
            activeEl.click();
          }
          return;
        }
        if (isMainActive) {
          const subType = activeEl.getAttribute("data-has-submenu");
          if (subType) {
            e.preventDefault();
            e.stopPropagation();
            lastActiveParentRef.current = activeEl;
            if (subType === "download") {
              setShowDownloadSubmenu(true);
              setShowShareSubmenu(false);
              setShowConvertSubmenu(false);
            } else if (subType === "share") {
              setShowShareSubmenu(true);
              setShowDownloadSubmenu(false);
              setShowConvertSubmenu(false);
            } else if (subType === "convert") {
              setShowConvertSubmenu(true);
              setShowDownloadSubmenu(false);
              setShowShareSubmenu(false);
            }
            setTimeout(() => {
              const firstSubItem = effectiveMenuRef.current?.querySelector(
                `[data-submenu="${subType}"] [data-menu-item="sub"]:not([data-disabled="true"])`
              );
              firstSubItem?.focus({ preventScroll: true });
            }, 30);
            return;
          } else {
            e.preventDefault();
            e.stopPropagation();
            activeEl.click();
            return;
          }
        }
        // If neither is focused but menu is open, click first main item
        const firstMain = effectiveMenuRef.current.querySelector('[data-menu-item="main"]');
        if (firstMain) {
          e.preventDefault();
          e.stopPropagation();
          firstMain.click();
        }
        return;
      }

      // 5. ARROW DOWN / ARROW UP / TAB: Cycle items
      const isDown = key === "ArrowDown" || (key === "Tab" && !e.shiftKey);
      const isUp = key === "ArrowUp" || (key === "Tab" && e.shiftKey);

      if (isDown || isUp) {
        e.preventDefault();
        e.stopPropagation();

        if (isSubActive) {
          const activeSubmenuContainer = activeEl.closest('[data-submenu]');
          const subItems = activeSubmenuContainer
            ? Array.from(activeSubmenuContainer.querySelectorAll('[data-menu-item="sub"]:not([data-disabled="true"])'))
            : Array.from(effectiveMenuRef.current.querySelectorAll('[data-menu-item="sub"]:not([data-disabled="true"])'));

          if (subItems.length > 0) {
            const currentIndex = subItems.indexOf(activeEl);
            let nextIndex;
            if (isDown) {
              nextIndex = currentIndex === -1 || currentIndex === subItems.length - 1 ? 0 : currentIndex + 1;
            } else {
              nextIndex = currentIndex <= 0 ? subItems.length - 1 : currentIndex - 1;
            }
            subItems[nextIndex]?.focus({ preventScroll: true });
          }
          return;
        }

        // Main menu navigation - close submenus if open
        if (showDownloadSubmenu || showShareSubmenu || showConvertSubmenu) {
          setShowDownloadSubmenu(false);
          setShowShareSubmenu(false);
          setShowConvertSubmenu(false);
        }

        const mainItems = Array.from(
          effectiveMenuRef.current.querySelectorAll('[data-menu-item="main"]:not([data-disabled="true"])')
        );

        if (mainItems.length > 0) {
          const currentIndex = mainItems.indexOf(activeEl);
          let nextIndex;
          if (isDown) {
            nextIndex = currentIndex === -1 || currentIndex === mainItems.length - 1 ? 0 : currentIndex + 1;
          } else {
            nextIndex = currentIndex <= 0 ? mainItems.length - 1 : currentIndex - 1;
          }
          mainItems[nextIndex]?.focus({ preventScroll: true });
        }
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [showDownloadSubmenu, showShareSubmenu, showConvertSubmenu, setOpenMenuId, effectiveMenuRef]);

  const checkIsShortcut = () => {
    try {
      const stored = localStorage.getItem("userShortcutFolderIds");
      if (stored !== null) {
        const ids = JSON.parse(stored || "[]");
        if (Array.isArray(ids)) {
          return ids.includes(Number(file?.id));
        }
      }
    } catch (e) {}
    if (file?.is_shortcut === 1 || file?.is_shortcut === true || file?.isShortcut === true) return true;
    return false;
  };

  const [isShortcut, setIsShortcut] = useState(checkIsShortcut());

  useEffect(() => {
    setIsShortcut(checkIsShortcut());
  }, [file?.is_shortcut, file?.isShortcut, file?.id]);

  useEffect(() => {
    const handleUpdate = (e) => {
      if (e?.detail?.folderId && Number(e.detail.folderId) === Number(file?.id)) {
        setIsShortcut(e.detail.action === "add");
      } else {
        setIsShortcut(checkIsShortcut());
      }
    };
    window.addEventListener("shortcutsUpdated", handleUpdate);
    return () => window.removeEventListener("shortcutsUpdated", handleUpdate);
  }, [file?.id]);

  const handleDownloadOptionClick = (handler) => {
    handler();
    setShowDownloadSubmenu(false);
    setOpenMenuId(null);
  };

  const handleToggleShortcut = async () => {
    setOpenMenuId(null);
    if (typeof onToggleShortcut === "function") {
      onToggleShortcut(file);
      return;
    }
    const token = localStorage.getItem("token");
    const folderId = file?.id;
    const API_URL = process.env.REACT_APP_API_URL || "";

    if (isShortcut) {
      try {
        const res = await axios.delete(
          `${API_URL}/api/documents/shortcuts/${folderId}`,
          {
            headers: { Authorization: `Bearer ${token}` }
          }
        );
        toast.success(res.data?.message || "Shortcut removed successfully");
        if (file) {
          file.is_shortcut = 0;
          file.isShortcut = false;
        }
        setIsShortcut(false);
        try {
          const ids = JSON.parse(localStorage.getItem("userShortcutFolderIds") || "[]");
          const next = ids.filter((id) => Number(id) !== Number(folderId));
          localStorage.setItem("userShortcutFolderIds", JSON.stringify(next));
        } catch (e) {}
        window.dispatchEvent(new CustomEvent("shortcutsUpdated", { detail: { folderId, action: "remove" } }));
      } catch (err) {
        console.error("Failed to remove shortcut:", err);
        toast.error(err.response?.data?.message || "Failed to remove shortcut");
      }
    } else {
      try {
        const res = await axios.post(
          `${API_URL}/api/documents/shortcuts`,
          { folderId },
          {
            headers: { Authorization: `Bearer ${token}` }
          }
        );
        toast.success(res.data?.message || "Shortcut added successfully");
        if (file) {
          file.is_shortcut = 1;
          file.isShortcut = true;
        }
        setIsShortcut(true);
        try {
          const ids = JSON.parse(localStorage.getItem("userShortcutFolderIds") || "[]");
          if (!ids.includes(Number(folderId))) {
            ids.push(Number(folderId));
            localStorage.setItem("userShortcutFolderIds", JSON.stringify(ids));
          }
        } catch (e) {}
        window.dispatchEvent(new CustomEvent("shortcutsUpdated", { detail: { folderId, action: "add" } }));
      } catch (err) {
        console.error("Failed to add shortcut:", err);
        toast.error(err.response?.data?.message || "Failed to add shortcut");
      }
    }
  };

  const isFolder = !file.filename;
  const openSubmenuLeft = typeof window !== 'undefined' && (adjustedPosition?.x || 0) > window.innerWidth / 2;

  const itemClass = "px-2 py-[3.5px] mx-1 my-0.5 cursor-pointer text-[11.5px] text-[#3c4043] font-medium text-left flex items-center justify-between rounded-[4px] hover:bg-[#f0f4ff] focus:bg-[#f0f4ff] focus:outline-none outline-none transition-colors duration-150 w-[calc(100%-8px)] box-border select-none";
  const subItemClass = "px-2 py-[3.5px] mx-1 my-0.5 text-[11.5px] text-[#3c4043] font-medium cursor-pointer flex items-center gap-2 hover:bg-[#f0f4ff] focus:bg-[#f0f4ff] focus:outline-none outline-none rounded-[4px] transition-colors select-none";
  const iconClass = "text-[#5f6368] w-[13px] h-[13px]";
  const dividerClass = "h-[1px] bg-gray-100 w-full my-0.5";

  return (
    <>
      {true && (
        <div
          ref={effectiveMenuRef}
          className="fixed bg-white border border-gray-100 rounded-[6px] shadow-[0_2px_8px_rgba(0,0,0,0.06)] py-1 px-0 z-[9999] whitespace-nowrap overflow-visible min-w-[160px] flex flex-col items-start text-left"
          style={{
            left: adjustedPosition?.x || 0,
            top: adjustedPosition?.y || 0,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header with Title and Close (X) button */}
          <div className="w-full flex items-center justify-between px-2 py-1 border-b border-gray-100 bg-[#f8fafc] rounded-t-[5px] text-[11px] text-gray-500 font-medium mb-1">
            <span className="truncate max-w-[125px] font-semibold text-gray-700 text-[10.5px]">
              {file.filename || file.name || (isFolder ? "Folder" : "File")}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuId(null);
              }}
              className="text-gray-400 hover:text-gray-700 p-0.5 rounded hover:bg-gray-200/60 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center ml-2"
              title="Close menu"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {/* Shared Info Banner for Tablet / Mobile */}
          {source === "shared" && (
            <div className="w-full px-3 py-1.5 border-b border-gray-100 bg-gray-50/70 text-[11px] mb-1">
              <div className="flex justify-between items-center text-gray-500 gap-3">
                <span className="text-[10px] font-semibold uppercase text-gray-400">Size:</span>
                <span className="font-medium text-gray-700">{formatSize(file.size !== undefined && file.size !== null ? file.size : file.folder_size)}</span>
              </div>
              {(file.shared_at || file.sharedDate || file.updated_at || file.created_at) && (
                <div className="flex justify-between items-center text-gray-500 gap-3 mt-0.5">
                  <span className="text-[10px] font-semibold uppercase text-gray-400">Shared Date:</span>
                  <span className="font-medium text-gray-700">{file.sharedDate || new Date(file.shared_at || file.updated_at || file.created_at).toLocaleDateString()}</span>
                </div>
              )}
            </div>
          )}
      {isFolder ? (
        source === "general" ? (
          <>
            {/* General Folder Menu: Open, Download, Share, Details */}
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                onPreview(file);
                setOpenMenuId(null);
              }}
            >
              <div className="flex items-center gap-3">
                <FolderOpen className={iconClass} strokeWidth={1.5} />
                <span>Open</span>
              </div>
            </div>

            {isShortcut ? (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={handleToggleShortcut}
              >
                <div className="flex items-center gap-3">
                  <FolderSymlink className="text-amber-600 w-[13px] h-[13px]" strokeWidth={1.5} />
                  <span>Remove from Shortcuts</span>
                </div>
              </div>
            ) : (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={handleToggleShortcut}
              >
                <div className="flex items-center gap-3">
                  <FolderSymlink className={iconClass} strokeWidth={1.5} />
                  <span>Add to Shortcuts</span>
                </div>
              </div>
            )}

            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                setOpenMenuId(null);
                if (onDownload) {
                  onDownload(file.id, file.name || file.filename, "folder");
                }
              }}
            >
              <div className="flex items-center gap-3">
                <Download className={iconClass} strokeWidth={1.5} />
                <span>Download</span>
              </div>
            </div>

            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                setOpenMenuId(null);
                if (onShare)
                  onShare({
                    id: file.id,
                    type: "folder",
                    name: file.name,
                  });
              }}
            >
              <div className="flex items-center gap-3">
                <Share2 className={iconClass} strokeWidth={1.5} />
                <span>Share</span>
              </div>
            </div>

            {onDetailsClick && (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={() => {
                  setOpenMenuId(null);
                  onDetailsClick(file);
                }}
              >
                <div className="flex items-center gap-3">
                  <FileText className={iconClass} strokeWidth={1.5} />
                  <span>Details</span>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                onPreview(file);
                setOpenMenuId(null);
              }}
            >
              <div className="flex items-center gap-3">
                <FolderOpen className={iconClass} strokeWidth={1.5} />
                <span>Open</span>
              </div>
            </div>

            {isShortcut ? (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={handleToggleShortcut}
              >
                <div className="flex items-center gap-3">
                  <FolderSymlink className="text-amber-600 w-[13px] h-[13px]" strokeWidth={1.5} />
                  <span>Remove from Shortcuts</span>
                </div>
              </div>
            ) : (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={handleToggleShortcut}
              >
                <div className="flex items-center gap-3">
                  <FolderSymlink className={iconClass} strokeWidth={1.5} />
                  <span>Add to Shortcuts</span>
                </div>
              </div>
            )}

            {!(source === "shared" && !isOwner) && (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={() => {
                  setOpenMenuId(null);
                  if (onDownload) {
                    onDownload(file.id, file.name || file.filename, "folder");
                  }
                }}
              >
                <div className="flex items-center gap-3">
                  <Download className={iconClass} strokeWidth={1.5} />
                  <span>Download</span>
                </div>
              </div>
            )}
            {!(source === "shared" && !isOwner) && (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={() => {
                  setOpenMenuId(null);
                  if (onShare)
                    onShare({
                      id: file.id,
                      type: "folder",
                      name: file.name,
                    });
                }}
              >
                <div className="flex items-center gap-3">
                  <Share2 className={iconClass} strokeWidth={1.5} />
                  <span>Share</span>
                </div>
              </div>
            )}

            <div className={dividerClass}></div>

            {!(source === "shared" && !isEditor) && (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={() => {
                  setOpenMenuId(null);
                  if (onRename) {
                    onRename(file.id, file.name);
                  }
                }}
              >
                <div className="flex items-center gap-3">
                  <Pencil className={iconClass} strokeWidth={1.5} />
                  <span>Rename</span>
                </div>
              </div>
            )}

            {!(source === "shared" && !isOwner) && onDelete && (
              <>
                <div className={dividerClass}></div>
                <div
                  tabIndex={-1}
                  role="menuitem"
                  data-menu-item="main"
                  className={`${itemClass} hover:bg-red-50 focus:bg-red-50 text-[#d93025] focus:text-[#d93025]`}
                  onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                  onClick={() => {
                    onDelete(file.id);
                    setOpenMenuId(null);
                  }}
                >
                  <div className="flex items-center gap-3">
                    <Trash2 className="text-[#d93025] w-[14px] h-[14px]" strokeWidth={1.5} />
                    <span>Delete</span>
                  </div>
                </div>
              </>
            )}
          </>
        )
      ) : source === "general" ? (
        <>
          {/* General File Menu: View, Download, Share, Details */}
          <div
            tabIndex={-1}
            role="menuitem"
            data-menu-item="main"
            className={itemClass}
            onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              onPreview(file);
              setOpenMenuId(null);
            }}
          >
            <div className="flex items-center gap-3">
              <Eye className={iconClass} strokeWidth={1.5} />
              <span>View</span>
            </div>
          </div>

          <div
            tabIndex={-1}
            role="menuitem"
            data-menu-item="main"
            className={itemClass}
            onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              setOpenMenuId(null);
              if (onDownload) {
                onDownload(file.id, file.filename || file.name, file.document_id);
              }
            }}
          >
            <div className="flex items-center gap-3">
              <Download className={iconClass} strokeWidth={1.5} />
              <span>Download</span>
            </div>
          </div>

          {/* General File Share with side dropdown for PDF/Images */}
          <div className="relative w-full">
            {isPdfOrImage(file) && onRedact ? (
              <>
                <div
                  tabIndex={-1}
                  role="menuitem"
                  data-menu-item="main"
                  data-has-submenu="share"
                  className={`${itemClass} ${showShareSubmenu ? "bg-[#f0f4ff]" : ""}`}
                  onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                  onClick={(e) => {
                    e.stopPropagation();
                    lastActiveParentRef.current = e.currentTarget;
                    setShowShareSubmenu(!showShareSubmenu);
                    setShowDownloadSubmenu(false);
                    setShowConvertSubmenu(false);
                  }}
                >
                  <div className="flex items-center gap-3">
                    <Share2 className={iconClass} strokeWidth={1.5} />
                    <span>Share</span>
                  </div>
                  <ChevronRight size={14} className="text-gray-400" />
                </div>

                {showShareSubmenu && (
                  <div
                    data-submenu="share"
                    className={`absolute ${openSubmenuLeft ? 'right-[calc(100%-4px)] mr-0.5' : 'left-[calc(100%-4px)] ml-0.5'} top-0 bg-white border border-gray-100 rounded-[6px] w-[130px] shadow-[0_2px_8px_rgba(0,0,0,0.06)] py-1 z-[10001]`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div
                      tabIndex={-1}
                      role="menuitem"
                      data-menu-item="sub"
                      className={subItemClass}
                      onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                      onClick={() => {
                        setShowShareSubmenu(false);
                        setOpenMenuId(null);
                        if (onShare)
                          onShare({
                            id: file.id,
                            type: "file",
                            name: file.filename,
                          });
                      }}
                    >
                      <Share2 size={12} className="text-[#5f6368]" />
                      <span>Share</span>
                    </div>
                    <div
                      tabIndex={-1}
                      role="menuitem"
                      data-menu-item="sub"
                      className={subItemClass}
                      onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                      onClick={() => {
                        setShowShareSubmenu(false);
                        setOpenMenuId(null);
                        if (onRedact) onRedact(file);
                      }}
                    >
                      <Shield size={12} className="text-blue-600" />
                      <span>Mask & Share</span>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={itemClass}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={() => {
                  setOpenMenuId(null);
                  if (onShare)
                    onShare({
                      id: file.id,
                      type: "file",
                      name: file.filename,
                    });
                }}
              >
                <div className="flex items-center gap-3">
                  <Share2 className={iconClass} strokeWidth={1.5} />
                  <span>Share</span>
                </div>
              </div>
            )}
          </div>

          {onGrantAccess && !file.isFolder && !file.is_granted_access && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                setOpenMenuId(null);
                onGrantAccess(file);
              }}
            >
              <div className="flex items-center gap-3">
                <Users className={iconClass} strokeWidth={1.5} />
                <span>Grant Access</span>
              </div>
            </div>
          )}

          {onDetailsClick && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                setOpenMenuId(null);
                onDetailsClick(file);
              }}
            >
              <div className="flex items-center gap-3">
                <FileText className={iconClass} strokeWidth={1.5} />
                <span>Details</span>
              </div>
            </div>
          )}
        </>
      ) : source === "favourites" ? (
        <>
          {/* Favourites Specific Menu: View, Download, Details, Remove */}
          <div
            tabIndex={-1}
            role="menuitem"
            data-menu-item="main"
            className={itemClass}
            onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              onPreview(file);
              setOpenMenuId(null);
            }}
          >
            <div className="flex items-center gap-3">
              <Eye className={iconClass} strokeWidth={1.5} />
              <span>View</span>
            </div>
          </div>

          <div
            tabIndex={-1}
            role="menuitem"
            data-menu-item="main"
            className={itemClass}
            onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              setOpenMenuId(null);
              if (onDownload) {
                onDownload(file.id, file.filename || file.name, file.document_id);
              }
            }}
          >
            <div className="flex items-center gap-3">
              <Download className={iconClass} strokeWidth={1.5} />
              <span>Download</span>
            </div>
          </div>

          {onDetailsClick && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                setOpenMenuId(null);
                onDetailsClick(file);
              }}
            >
              <div className="flex items-center gap-3">
                <FileText className={iconClass} strokeWidth={1.5} />
                <span>Details</span>
              </div>
            </div>
          )}

          <div className={dividerClass}></div>

          <div
            tabIndex={-1}
            role="menuitem"
            data-menu-item="main"
            className={itemClass}
            onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              if (typeof onToggleFavourite === "function") {
                onToggleFavourite(file);
              }
              setOpenMenuId(null);
            }}
          >
            <div className="flex items-center gap-3">
              <FaRegStar className={iconClass} strokeWidth={1.5} />
              <span>Remove from Favourite</span>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Group 0: View / Preview */}
          <div
            tabIndex={-1}
            role="menuitem"
            data-menu-item="main"
            className={itemClass}
            onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              onPreview(file);
              setOpenMenuId(null);
            }}
          >
            <div className="flex items-center gap-3">
              <Eye className={iconClass} strokeWidth={1.5} />
              <span>Preview / View</span>
            </div>
          </div>

          <div className={dividerClass}></div>

          {/* Group 1: Download & Share */}
          {!(source === "shared" && !isOwner) && (
            <div className="relative w-full">
              {isPdfOrImage(file) ? (
                <>
                  <div
                    tabIndex={-1}
                    role="menuitem"
                    data-menu-item="main"
                    data-has-submenu="download"
                    className={`${itemClass} ${showDownloadSubmenu ? "bg-[#f0f4ff]" : ""}`}
                    onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                    onClick={(e) => {
                      e.stopPropagation();
                      lastActiveParentRef.current = e.currentTarget;
                      setShowDownloadSubmenu(!showDownloadSubmenu);
                      setShowShareSubmenu(false);
                      setShowConvertSubmenu(false);
                    }}
                  >
                    <div className="flex items-center gap-3">
                      <Download className={iconClass} strokeWidth={1.5} />
                      <span>Download</span>
                    </div>
                    <ChevronRight size={14} className="text-gray-400" />
                  </div>

                  {showDownloadSubmenu && (
                    <div
                      data-submenu="download"
                      className={`absolute ${openSubmenuLeft ? 'right-[calc(100%-4px)] mr-0.5' : 'left-[calc(100%-4px)] ml-0.5'} top-0 bg-white border border-gray-100 rounded-[6px] w-[130px] shadow-[0_2px_8px_rgba(0,0,0,0.06)] py-1 z-[10001]`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div
                        tabIndex={-1}
                        role="menuitem"
                        data-menu-item="sub"
                        className={subItemClass}
                        onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                        onClick={() =>
                          handleDownloadOptionClick(() =>
                            handleDownloadWithWatermark(
                              file.id,
                              file.filename,
                              file.document_id
                            )
                          )
                        }
                      >
                        <span>With Watermark</span>
                      </div>
                      <div
                        tabIndex={-1}
                        role="menuitem"
                        data-menu-item="sub"
                        className={subItemClass}
                        onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                        onClick={() =>
                          handleDownloadOptionClick(() =>
                            handleDownloadWithoutWatermark(
                              file.id,
                              file.filename,
                              file.document_id
                            )
                          )
                        }
                      >
                        <span>Without Watermark</span>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div
                  tabIndex={-1}
                  role="menuitem"
                  data-menu-item="main"
                  className={itemClass}
                  onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                  onClick={() => {
                    if (onDownload) onDownload(file.id, file.filename || file.name, file.document_id || file.id, false);
                    setOpenMenuId(null);
                  }}
                >
                  <div className="flex items-center gap-3">
                    <Download className={iconClass} strokeWidth={1.5} />
                    <span>Download</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {!(source === "shared" && !isOwner) && (
            <div className="relative w-full">
              {isPdfOrImage(file) && onRedact ? (
                <>
                  <div
                    tabIndex={-1}
                    role="menuitem"
                    data-menu-item="main"
                    data-has-submenu="share"
                    className={`${itemClass} ${showShareSubmenu ? "bg-[#f0f4ff]" : ""}`}
                    onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                    onClick={(e) => {
                      e.stopPropagation();
                      lastActiveParentRef.current = e.currentTarget;
                      setShowShareSubmenu(!showShareSubmenu);
                      setShowDownloadSubmenu(false);
                      setShowConvertSubmenu(false);
                    }}
                  >
                    <div className="flex items-center gap-3">
                      <Share2 className={iconClass} strokeWidth={1.5} />
                      <span>Share</span>
                    </div>
                    <ChevronRight size={14} className="text-gray-400" />
                  </div>

                  {showShareSubmenu && (
                    <div
                      data-submenu="share"
                      className={`absolute ${openSubmenuLeft ? 'right-[calc(100%-4px)] mr-0.5' : 'left-[calc(100%-4px)] ml-0.5'} top-0 bg-white border border-gray-100 rounded-[6px] w-[130px] shadow-[0_2px_8px_rgba(0,0,0,0.06)] py-1 z-[10001]`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div
                        tabIndex={-1}
                        role="menuitem"
                        data-menu-item="sub"
                        className={subItemClass}
                        onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                        onClick={() => {
                          setShowShareSubmenu(false);
                          setOpenMenuId(null);
                          if (onShare) onShare(file);
                        }}
                      >
                        <Share2 size={12} className="text-[#5f6368]" />
                        <span>Share</span>
                      </div>
                      <div
                        tabIndex={-1}
                        role="menuitem"
                        data-menu-item="sub"
                        className={subItemClass}
                        onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                        onClick={() => {
                          setShowShareSubmenu(false);
                          setOpenMenuId(null);
                          if (onRedact) onRedact(file);
                        }}
                      >
                        <Shield size={12} className="text-blue-600" />
                        <span>Mask & Share</span>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div
                  tabIndex={-1}
                  role="menuitem"
                  data-menu-item="main"
                  className={itemClass}
                  onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                  onClick={() => {
                    setOpenMenuId(null);
                    if (onShare) onShare(file);
                  }}
                >
                  <div className="flex items-center gap-3">
                    <Share2 className={iconClass} strokeWidth={1.5} />
                    <span>Share</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {onGrantAccess && !file.isFolder && !file.is_granted_access && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                setOpenMenuId(null);
                onGrantAccess(file);
              }}
            >
              <div className="flex items-center gap-3">
                <Users className={iconClass} strokeWidth={1.5} />
                <span>Grant Access</span>
              </div>
            </div>
          )}

          {source === "myfiles" && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={handlePrint}
            >
              <div className="flex items-center gap-3">
                <Printer className={iconClass} strokeWidth={1.5} />
                <span>Print</span>
              </div>
            </div>
          )}

          <div className={dividerClass}></div>

          {/* Group 2: Summary, Details, Convert */}
          {handleGetSummary && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                handleGetSummary(file);
                setOpenMenuId(null);
              }}
            >
              <div className="flex items-center gap-3">
                <Sparkles className="text-[#2962ff] w-[13px] h-[13px]" strokeWidth={1.5} />
                <span className="text-[#3c4043]">Get Summary</span>
              </div>
              <span className="bg-[#e8f0fe] text-[#1967d2] text-[8.5px] font-bold px-1.5 py-[1px] rounded-[3px]">AI</span>
            </div>
          )}

          {(handleGetDetails || onDetailsClick) && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                if (onDetailsClick) onDetailsClick(file);
                else if (handleGetDetails) handleGetDetails(file);
                setOpenMenuId(null);
              }}
            >
              <div className="flex items-center gap-3">
                <FileText className={iconClass} strokeWidth={1.5} />
                <span>Details</span>
              </div>
            </div>
          )}

          {!(source === "shared") && file.mimetype && (
            <div className="relative w-full">
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                data-has-submenu="convert"
                className={`${itemClass} ${showConvertSubmenu ? "bg-[#f0f4ff]" : ""}`}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={(e) => {
                  e.stopPropagation();
                  lastActiveParentRef.current = e.currentTarget;
                  setShowConvertSubmenu(!showConvertSubmenu);
                  setShowDownloadSubmenu(false);
                  setShowShareSubmenu(false);
                }}
              >
                <div className="flex items-center gap-3">
                  <RefreshCw className={iconClass} strokeWidth={1.5} />
                  <span>Convert To</span>
                </div>
                <ChevronRight size={14} className="text-gray-400" />
              </div>

              {showConvertSubmenu && (
                <div
                  data-submenu="convert"
                  className={`absolute ${openSubmenuLeft ? 'right-[calc(100%-4px)] mr-0.5' : 'left-[calc(100%-4px)] ml-0.5'} top-0 bg-white border border-gray-100 rounded-[6px] w-[120px] shadow-[0_2px_8px_rgba(0,0,0,0.06)] py-1 z-[10001]`}
                >
                  {(() => {
                    const ext = (file.filename || "").toLowerCase();
                    const mime = (file.mimetype || "").toLowerCase();

                    if (mime.includes("word") || ext.endsWith(".docx") || ext.endsWith(".doc")) {
                      return (
                        <div
                          tabIndex={-1}
                          role="menuitem"
                          data-menu-item="sub"
                          className={subItemClass}
                          onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                          onClick={() => { handleConvertOptionClick(file, "pdf"); setOpenMenuId(null); }}
                        >
                          <span>PDF</span>
                        </div>
                      );
                    } else if (mime.includes("excel") || ext.endsWith(".xlsx") || ext.endsWith(".xls")) {
                      return (
                        <div
                          tabIndex={-1}
                          role="menuitem"
                          data-menu-item="sub"
                          className={subItemClass}
                          onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                          onClick={() => { handleConvertOptionClick(file, "pdf"); setOpenMenuId(null); }}
                        >
                          <span>PDF</span>
                        </div>
                      );
                    } else if (mime.includes("image/")) {
                      return (
                        <div
                          tabIndex={-1}
                          role="menuitem"
                          data-menu-item="sub"
                          className={subItemClass}
                          onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                          onClick={() => { handleConvertOptionClick(file, "pdf"); setOpenMenuId(null); }}
                        >
                          <span>PDF</span>
                        </div>
                      );
                    } else if (mime.includes("pdf") || ext.endsWith(".pdf")) {
                      return (
                        <div
                          tabIndex={-1}
                          role="menuitem"
                          data-menu-item="sub"
                          className={subItemClass}
                          onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                          onClick={() => { handleConvertOptionClick(file, "word"); setOpenMenuId(null); }}
                        >
                          <span>Word</span>
                        </div>
                      );
                    } else {
                      return (
                        <div
                          tabIndex={-1}
                          role="menuitem"
                          data-menu-item="sub"
                          data-disabled="true"
                          className="px-2 py-[3.5px] mx-1 my-0.5 text-[11.5px] text-gray-400 font-medium cursor-not-allowed flex items-center gap-2 focus:outline-none"
                        >
                          <span>No conversion</span>
                        </div>
                      );
                    }
                  })()}
                </div>
              )}
            </div>
          )}

          <div className={dividerClass}></div>

          {/* Group 3: Edit, Move, Copy */}
          {!(source === "shared" && !isEditor) && !file.isFolder && isEditable(file) && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                setOpenMenuId(null);
                const originalDocId = file.document_id || file.id;
                const versionId = file.file_type === "version" || (file.version_number > 0 && file.id !== file.document_id) ? file.id : null;
                if (versionId) {
                  const win = window.open(`/editor/${originalDocId}?versionId=${versionId}`, "_blank");
                  if (win) win.opener = null;
                } else {
                  const win = window.open(`/editor/${originalDocId}`, "_blank");
                  if (win) win.opener = null;
                }
              }}
            >
              <div className="flex items-center gap-3">
                <Pencil className={iconClass} strokeWidth={1.5} />
                <span>Edit</span>
              </div>
            </div>
          )}

          {!(source === "shared") && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                onMove(file);
                setOpenMenuId(null);
              }}
            >
              <div className="flex items-center gap-3">
                <FolderSymlink className={iconClass} strokeWidth={1.5} />
                <span>Move To</span>
              </div>
            </div>
          )}

          {!(source === "shared") && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                onCopy(file);
                setOpenMenuId(null);
              }}
            >
              <div className="flex items-center gap-3">
                <Copy className={iconClass} strokeWidth={1.5} />
                <span>Copy To</span>
              </div>
            </div>
          )}

          <div className={dividerClass}></div>

          {/* Group 4: Pin, Upload, Favourite */}
          {!(source === "shared") && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                onPin(file.id);
                setOpenMenuId(null);
              }}
            >
              <div className="flex items-center gap-3">
                {file.is_pinned ? (
                  <PinOff className={iconClass} strokeWidth={1.5} />
                ) : (
                  <Pin className={iconClass} strokeWidth={1.5} />
                )}
                <span>{file.is_pinned ? "Unpin" : "Pin"}</span>
              </div>
            </div>
          )}

          {!(source === "shared" || source === "general") && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                if (typeof onToggleFavourite === "function") {
                  onToggleFavourite(file);
                }
                setOpenMenuId(null);
              }}
            >
              <div className="flex items-center gap-3">
                <FaRegStar className={iconClass} strokeWidth={1.5} />
                <span>{file.is_favourite ? "Remove from Favourite" : "Add to Favourite"}</span>
              </div>
            </div>
          )}

          {!(source === "shared") && (
            <div
              tabIndex={-1}
              role="menuitem"
              data-menu-item="main"
              className={itemClass}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                setOpenMenuId(null);
                if (onSetAlert) {
                  onSetAlert(file);
                }
              }}
            >
              <div className="flex items-center gap-3">
                <Bell className={iconClass} strokeWidth={1.5} />
                <span>Set Alert</span>
              </div>
            </div>
          )}

          {/* Group 5: Delete */}
          {!(source === "shared" && !isOwner) && onDelete && (
            <>
              <div className={dividerClass}></div>
              <div
                tabIndex={-1}
                role="menuitem"
                data-menu-item="main"
                className={`${itemClass} hover:bg-red-50 focus:bg-red-50 text-[#d93025] focus:text-[#d93025]`}
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={() => {
                  onDelete(file.id, file);
                  setOpenMenuId(null);
                }}
              >
                <div className="flex items-center gap-3">
                  <Trash2 className="text-[#d93025] w-[13px] h-[13px]" strokeWidth={1.5} />
                  <span>Delete</span>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )}
    </>
  );
};

export default FileContextMenu;

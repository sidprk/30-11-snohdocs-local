import React, { useState, useRef, useLayoutEffect, useEffect } from "react";
import { FaFolder } from "react-icons/fa";
import {
  Pencil,
  Trash2,
  Share2,
  FolderOpen,
  Download,
  MoreVertical,
  FileText,
  FolderSymlink,
  Users,
} from "lucide-react";
import axios from "axios";
import { toast as reactToast } from "react-toastify";
import { formatFileSize } from "../../utils/folderSizeHelper";

const Folder = ({
  id,
  name,
  color,
  sharedBy,
  groupName,
  group_name,
  onDelete,
  onRightClick,
  onFolderClick,
  onDoubleClick,
  menuPosition,
  setMenuPosition,
  setOpenMenuId,
  openMenuId,
  onShare,
  source = "myfiles",
  isList = false,
  iconOnly = false,
  onRename, 
  toast,
  size,
  sharedId,
  sharedDate,
  permissionLabel,
  sharedTableMode = false,
  onFileDrop,
  onDownload,
  onDetailsClick,
  isShortcut: propIsShortcut,
  is_shortcut: propIs_shortcut,
  onToggleShortcut,
  fetchDocuments,
}) => {
  const wrapperRef = useRef(null);
  const menuRef = useRef(null);
  const [adjustedPosition, setAdjustedPosition] = useState(menuPosition);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const checkIsShortcut = () => {
    if (propIsShortcut || propIs_shortcut) return true;
    try {
      const ids = JSON.parse(localStorage.getItem("userShortcutFolderIds") || "[]");
      if (ids.includes(Number(id))) return true;
    } catch (e) {}
    return false;
  };

  const [isShortcut, setIsShortcut] = useState(checkIsShortcut());

  useEffect(() => {
    setIsShortcut(checkIsShortcut());
  }, [propIsShortcut, propIs_shortcut, id]);

  useEffect(() => {
    const handleUpdate = (e) => {
      if (e?.detail?.folderId && Number(e.detail.folderId) === Number(id)) {
        setIsShortcut(e.detail.action === "add");
      } else {
        setIsShortcut(checkIsShortcut());
      }
    };
    window.addEventListener("shortcutsUpdated", handleUpdate);
    return () => window.removeEventListener("shortcutsUpdated", handleUpdate);
  }, [id]);

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    try {
      const dataStr = e.dataTransfer.getData("application/json");
      if (!dataStr) return;
      const dragData = JSON.parse(dataStr);
      if (dragData.type === "file" && dragData.id) {
        if (typeof onFileDrop === "function") {
          onFileDrop(dragData.id, dragData.name, id, name);
        }
      }
    } catch (err) {
      console.error("Error parsing drag data:", err);
    }
  };

  useLayoutEffect(() => {
    if (!menuRef.current || !openMenuId) return;
    const rect = menuRef.current.getBoundingClientRect();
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
  }, [menuPosition, openMenuId]);

  const getAvatarInitial = (name = "") => {
    const clean = (name || "").trim();
    if (!clean) return "U";
    return clean.charAt(0).toUpperCase();
  };

  const getPermissionClass = (value) => {
    const p = (value || "").toLowerCase();
    if (p === "owner") return "bg-[#e8f0fe] text-[#1a73e8]";
    if (p === "editor") return "bg-[#e8f0fe] text-[#1a73e8]";
    if (p === "viewer") return "bg-[#e6f4ea] text-[#137333]";
    if (p === "commenter") return "bg-[#fef7e0] text-[#e37400]";
    return "bg-[#f8f9fa] text-[#5f6368]";
  };

  const handleToggleShortcut = async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setOpenMenuId(null);
    if (typeof onToggleShortcut === "function") {
      onToggleShortcut({ id, is_shortcut: isShortcut ? 1 : 0 });
      return;
    }
    const token = localStorage.getItem("token");
    const API_URL = process.env.REACT_APP_API_URL || "";
    const toastFn = toast || reactToast;

    if (isShortcut) {
      try {
        const res = await axios.delete(
          `${API_URL}/api/documents/shortcuts/${id}`,
          {
            headers: { Authorization: `Bearer ${token}` }
          }
        );
        setIsShortcut(false);
        try {
          const ids = JSON.parse(localStorage.getItem("userShortcutFolderIds") || "[]");
          const next = ids.filter((fid) => Number(fid) !== Number(id));
          localStorage.setItem("userShortcutFolderIds", JSON.stringify(next));
        } catch (err) {}
        if (toastFn) toastFn.success(res.data?.message || "Shortcut removed successfully");
        window.dispatchEvent(new CustomEvent("shortcutsUpdated", { detail: { folderId: id, action: "remove" } }));
        if (typeof fetchDocuments === "function") fetchDocuments();
      } catch (err) {
        console.error("Failed to remove shortcut:", err);
        if (toastFn) toastFn.error(err.response?.data?.message || "Failed to remove shortcut");
      }
    } else {
      try {
        const res = await axios.post(
          `${API_URL}/api/documents/shortcuts`,
          { folderId: id },
          {
            headers: { Authorization: `Bearer ${token}` }
          }
        );
        setIsShortcut(true);
        try {
          const ids = JSON.parse(localStorage.getItem("userShortcutFolderIds") || "[]");
          if (!ids.includes(Number(id))) {
            ids.push(Number(id));
            localStorage.setItem("userShortcutFolderIds", JSON.stringify(ids));
          }
        } catch (err) {}
        if (toastFn) toastFn.success(res.data?.message || "Shortcut added successfully");
        window.dispatchEvent(new CustomEvent("shortcutsUpdated", { detail: { folderId: id, action: "add" } }));
        if (typeof fetchDocuments === "function") fetchDocuments();
      } catch (err) {
        console.error("Failed to add shortcut:", err);
        if (toastFn) toastFn.error(err.response?.data?.message || "Failed to add shortcut");
      }
    }
  };

  if (isList) {
    return (
      <>
        <tr
          ref={wrapperRef}
          className={`cursor-pointer select-none transition-all duration-150 border-b border-gray-100/50 h-[46px] ${
            isDragOver ? "bg-blue-50/80 border-y-2 border-dashed border-blue-400" : "hover:bg-[#fcfdff]"
          }`}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRightClick?.(e, { id, name, type: "folder" });
          }}
          onClick={() => onFolderClick?.(id)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (onDoubleClick) {
              onDoubleClick(e);
            } else if (onRightClick) {
              onRightClick(e, { id, name, type: "folder" });
            } else {
              onFolderClick?.(id);
            }
          }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <td className={`py-2 text-[11.5px] text-gray-700 font-medium min-w-[160px] sm:min-w-[220px] md:min-w-[260px] overflow-hidden ${source === "shared" && sharedTableMode ? "pl-2 sm:pl-6 pr-1 sm:pr-4" : "px-4"}`}>
            <div 
              className="flex items-center gap-2.5 sm:gap-3 min-w-0 cursor-pointer select-none group/folder-title"
              onClick={(e) => {
                e.stopPropagation();
                onFolderClick?.(id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (onDoubleClick) {
                  onDoubleClick(e);
                } else if (onRightClick) {
                  onRightClick(e, { id, name, type: "folder" });
                } else {
                  onFolderClick?.(id);
                }
              }}
            >
              <div
                className="flex items-center justify-center w-7 h-7 rounded-[10px] shrink-0 transition-transform group-hover/folder-title:scale-105"
                style={{
                  backgroundColor: color ? `${color}15` : "rgba(255, 215, 0, 0.15)"
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill={color ? `${color}30` : "rgba(255, 215, 0, 0.3)"}
                  stroke={color || "#FFD700"}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                </svg>
              </div>
              <div className="min-w-0 flex-1 overflow-hidden">
                <span className="truncate block max-w-full font-semibold group-hover/folder-title:text-blue-600 transition-colors" title={name}>
                  {name}
                </span>
                {source === "shared" && sharedTableMode && (
                  <div className="flex sm:hidden items-center gap-1.5 mt-0.5 min-w-0 text-[10px] text-gray-400">
                    {(groupName || group_name) ? (
                      <span className="inline-flex items-center gap-1 px-1 rounded bg-purple-50 text-purple-700 font-semibold text-[9.5px] truncate max-w-[100px]">
                        👥 {groupName || group_name}
                      </span>
                    ) : (
                      <span className="truncate max-w-[100px]">{sharedBy ? `By: ${sharedBy}` : ""}</span>
                    )}
                    {sharedBy && <span>•</span>}
                    <span className={`rounded px-1 py-0.5 text-[9.5px] font-semibold leading-tight ${getPermissionClass(permissionLabel || "viewer")}`}>
                      {permissionLabel || "Viewer"}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </td>

          {source === "shared" && sharedTableMode ? (
            <>
              <td className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-gray-500 w-32 sm:w-44">
                <div className="flex flex-col gap-0.5 min-w-0">
                  {(groupName || group_name) ? (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/60 font-bold text-[10px] shrink-0" title={`Shared via Team: ${groupName || group_name}`}>
                        <Users size={10} className="text-purple-600" />
                        <span className="truncate max-w-[90px]">{groupName || group_name}</span>
                      </span>
                      <span className="text-[10px] text-gray-400 truncate" title={`By: ${sharedBy || '-'}`}>
                        by {sharedBy || "-"}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#202124] text-[10px] font-semibold text-white shrink-0">
                        {getAvatarInitial(sharedBy || "U")}
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="truncate text-gray-700 font-medium">{sharedBy || "-"}</span>
                        <span className="text-[9.5px] text-gray-400 leading-none">Direct share</span>
                      </div>
                    </div>
                  )}
                </div>
              </td>
              <td className="hidden lg:table-cell px-3 sm:px-4 py-2 text-[11px] text-[#8a9096] font-normal w-32">
                {sharedDate || "-"}
              </td>
              <td className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-[#8a9096] font-normal w-24 sm:w-28">
                <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-none ${getPermissionClass(permissionLabel)}`}>
                  {permissionLabel || "Viewer"}
                </span>
              </td>
            </>
          ) : source === "shared" ? (
            <td className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-gray-500">
              {sharedBy || "-"}
            </td>
          ) : (
            <td className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-[#8a9096] font-normal">
              {new Date().toLocaleString()}
            </td>
          )}

          <td className={`${source === "shared" && sharedTableMode ? "hidden lg:table-cell pl-2 pr-3 sm:pr-4 text-right w-20 lg:w-24" : "hidden sm:table-cell px-4 w-36"} py-2 text-[11px] text-[#8a9096] font-normal relative`}>
            {formatFileSize(size)}
          </td>

          {source === "shared" && sharedTableMode && (
            <td className="pl-2 pr-3 sm:pr-4 py-2 relative w-[76px] sm:w-[90px] lg:w-40 text-right shrink-0">
              {/* Mobile & Tablet View Actions (< 1024px) */}
              <div className="flex lg:hidden items-center gap-1 justify-end shrink-0">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onFolderClick) onFolderClick(id);
                  }}
                  className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                  title="Open Folder"
                >
                  <FolderOpen size={14} />
                </button>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const sid = sharedId || "";
                    const suffix = sid ? `-s${sid}` : "";
                    const targetId = `f-${id}${suffix}`;
                    setOpenMenuId?.(openMenuId === targetId ? null : targetId);
                    setMenuPosition?.({
                      x: Math.min(window.innerWidth - 170, e.clientX || 100),
                      y: Math.min(window.innerHeight - 150, e.clientY || 100),
                    });
                  }}
                  className="w-6 h-6 hover:bg-gray-100 active:bg-gray-200 rounded-full text-gray-500 hover:text-gray-800 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center -mr-1"
                  title="More Actions"
                >
                  <MoreVertical size={15} />
                </button>
              </div>

              {/* Desktop View Actions (>= 1024px) */}
              <div
                className={`hidden lg:flex items-center gap-1 transition-opacity duration-150 ${
                  isHovered ? "opacity-100 justify-end" : "opacity-0 pointer-events-none justify-end"
                }`}
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onFolderClick) onFolderClick(id);
                  }}
                  className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                  title="Open Folder"
                >
                  <FolderOpen size={13} />
                </button>

                {(permissionLabel || "").toLowerCase() === "owner" && (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onShare) onShare(id, "folder");
                      }}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                      title="Share Folder"
                    >
                      <Share2 size={13} />
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onDownload) onDownload(id, name);
                      }}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                      title="Download Folder"
                    >
                      <Download size={13} />
                    </button>
                  </>
                )}
              </div>

              {openMenuId === `f-${id}${sharedId ? `-s${sharedId}` : ''}` && (
                <div
                  ref={menuRef}
                  className="fixed bg-white border border-gray-100 rounded-xl py-1.5 min-w-[150px] z-[9999] shadow-[0_10px_35px_rgba(15,23,42,0.18)] text-left"
                  style={{ left: adjustedPosition?.x || 0, top: adjustedPosition?.y || 0 }}
                >
                  {/* Tablet / Mobile Info Header: Size & Shared Date */}
                  <div className="px-3 py-1.5 border-b border-gray-100 bg-gray-50/70 text-[11px] mb-1">
                    <div className="flex justify-between items-center text-gray-500 gap-3">
                      <span className="text-[10px] font-semibold uppercase text-gray-400">Size:</span>
                      <span className="font-medium text-gray-700">{formatFileSize(size)}</span>
                    </div>
                    {sharedDate && (
                      <div className="flex justify-between items-center text-gray-500 gap-3 mt-0.5">
                        <span className="text-[10px] font-semibold uppercase text-gray-400">Shared Date:</span>
                        <span className="font-medium text-gray-700">{sharedDate}</span>
                      </div>
                    )}
                  </div>
                  <div
                    className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuId(null);
                      onFolderClick?.(id);
                    }}
                  >
                    <FolderOpen size={13.5} /> Open
                  </div>

                  {isShortcut ? (
                    <div
                      className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                      onClick={handleToggleShortcut}
                    >
                      <FolderSymlink size={13.5} className="text-amber-600" /> Remove from Shortcuts
                    </div>
                  ) : (
                    <div
                      className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                      onClick={handleToggleShortcut}
                    >
                      <FolderSymlink size={13.5} /> Add to Shortcuts
                    </div>
                  )}

                  {onDetailsClick && (
                    <div
                      className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(null);
                        onDetailsClick({ id, name, isFolder: true, sharedBy, permissionLabel, size });
                      }}
                    >
                      <FileText size={13.5} /> Details
                    </div>
                  )}

                  {(source !== "shared" || (permissionLabel || "").toLowerCase() === "owner") && (
                    <div
                      className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(null);
                        onDownload?.(id, name);
                      }}
                    >
                      <Download size={13.5} /> Download
                    </div>
                  )}

                  {(source !== "shared" || (permissionLabel || "").toLowerCase() === "owner") && (
                    <div
                      className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(null);
                        onShare?.(id, "folder");
                      }}
                    >
                      <Share2 size={13.5} /> Share
                    </div>
                  )}

                  {(source !== "shared" || (permissionLabel || "").toLowerCase() === "editor" || (permissionLabel || "").toLowerCase() === "owner") && (
                    <div
                      className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(null);
                        onRename?.(id, name);
                      }}
                    >
                      <Pencil size={13.5} /> Rename
                    </div>
                  )}

                  {(source !== "shared" || (permissionLabel || "").toLowerCase() === "owner") && onDelete && (
                    <div
                      className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-red-600 flex items-center gap-2 hover:bg-red-50 transition-colors duration-150"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(null);
                        onDelete?.(id);
                      }}
                    >
                      <Trash2 size={13.5} /> Delete
                    </div>
                  )}
                </div>
              )}
            </td>
          )}
        </tr>
      </>
    );
  }

  return (
    <div ref={wrapperRef} className="relative inline-block select-none">
      <div
        className={`flex flex-col items-center p-2.5 cursor-pointer gap-2 rounded transition-all duration-200 ${
          isDragOver ? "bg-blue-50/80 border-2 border-dashed border-blue-400 scale-105" : "hover:bg-white hover:shadow-md"
        }`}
        onClick={() => onFolderClick?.(id)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (onDoubleClick) {
            onDoubleClick(e);
          } else if (onRightClick) {
            onRightClick(e, { id, name, type: "folder" });
          } else {
            onFolderClick?.(id);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onRightClick?.(e, { id, name, type: "folder" });
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <FaFolder size={28} color={color || "#FFD700"} />
        
        {!iconOnly && (
          <span className="text-xs text-center truncate max-w-[100px] block text-[#202124] font-medium">{name}</span>
        )}
      </div>

      {openMenuId === `f-${id}${sharedId ? `-s${sharedId}` : ''}` && (
        <div
          ref={menuRef}
          className="fixed bg-white border border-gray-200 rounded-md py-1 min-w-[110px] z-[9999] shadow-lg text-left"
          style={{ left: adjustedPosition?.x || 0, top: adjustedPosition?.y || 0 }}
        >
          <div
            className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(null);
              onFolderClick?.(id);
            }}
          >
            <FolderOpen size={13.5} /> Open
          </div>

          {isShortcut ? (
            <div
              className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
              onClick={handleToggleShortcut}
            >
              <FolderSymlink size={13.5} className="text-amber-600" /> Remove from Shortcuts
            </div>
          ) : (
            <div
              className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
              onClick={handleToggleShortcut}
            >
              <FolderSymlink size={13.5} /> Add to Shortcuts
            </div>
          )}

          {source !== "shared" && (
            <>
              <div
                className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuId(null);
                  onDownload?.(id, name);
                }}
              >
                <Download size={13.5} /> Download
              </div>

              <div
                className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuId(null);
                  onShare?.(id, "folder");
                }}
              >
                <Share2 size={13.5} /> Share
              </div>

              <div
                className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-gray-700 flex items-center gap-2 hover:bg-gray-100 transition-colors duration-150"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuId(null);
                  onRename?.(id, name);
                }}
              >
                <Pencil size={13.5} /> Rename
              </div>

              <div
                className="px-2.5 py-1.5 cursor-pointer text-[11.5px] text-red-600 flex items-center gap-2 hover:bg-red-50 transition-colors duration-150"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuId(null);
                  onDelete?.(id);
                }}
              >
                <Trash2 size={13.5} /> Delete
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default Folder;

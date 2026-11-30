import React, { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Pin, Star, Share2, MoreVertical, Eye, Pencil, Download, Users } from "lucide-react";
import getFileIcon from "./fileIconHelper";
import FileContextMenu from "./FileContextMenu";

const FileRow = ({
  file,
  source,
  role,
  isSelected,
  onCheckboxChange = () => {},
  onPreview,
  handleContextMenu,
  openMenuId,
  getUniqueId,
  menuRef,
  menuPosition,
  setOpenMenuId,
  navigate,
  onDownload,
  onShare,
  onDelete,
  onRename,
  onMove,
  onCopy,
  onPin,
  onToggleFavourite,
  onToggleShortcut,
  setShowUploadModal,
  handleGetSummary,
  handleGetDetails,
  handleConvertOptionClick,
  sharedBy,
  sharedDate,
  permissionLabel,
  groupName,
  sharedTableMode = false,
  onFolderClick,
  onDetailsClick,
  onFileDrop,
  onSetAlert,
  onPrint,
  onRedact,
  columnWidths,
  columnsVisibility,
  columnOrder,
  onGrantAccess
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const uniqueId = getUniqueId(file);
  const [isDragOver, setIsDragOver] = useState(false);
  const navigateHook = useNavigate();
  const nav = navigate || navigateHook;
  const clickTimerRef = useRef(null);

  const triggerCheckboxChange = (id, type) => {
    if (typeof onCheckboxChange === "function") {
      onCheckboxChange(id, type);
    }
  };

  useEffect(() => {
    return () => {
      if (clickTimerRef.current) {
        clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  const handleFileOpenInEditor = (e) => {
    if (e) e.stopPropagation();
    if (file.isFolder) {
      if (onFolderClick) onFolderClick(file);
      else if (onPreview) onPreview(file);
      return;
    }

    const normRole = (permissionLabel || role || file.role || file.permission || "viewer").toLowerCase();
    const canEditPermission = source === "shared" ? (normRole === "editor" || normRole === "owner") : true;

    if (!isEditableFile(file) || (source === "shared" && !canEditPermission)) {
      if (onPreview) onPreview(file);
      return;
    }

    const originalDocId = file.document_id || file.id;
    const versionId = file.file_type === "version" || (file.version_number > 0 && file.id !== file.document_id) ? file.id : null;
    const shouldOpenEditMode = canEditPermission;

    let queryParams = [];
    if (versionId) queryParams.push(`versionId=${versionId}`);
    if (!shouldOpenEditMode) queryParams.push(`view=true`);

    const queryString = queryParams.length > 0 ? `?${queryParams.join("&")}` : "";
    const win = window.open(`/editor/${originalDocId}${queryString}`, "_blank");
    if (win) win.opener = null;
  };

  const handleEditClick = (e) => {
    e.stopPropagation();
    handleFileOpenInEditor(e);
  };

  const handleDragStart = (e) => {
    if (file.isFolder) return;
    e.dataTransfer.setData(
      "application/json",
      JSON.stringify({ type: "file", id: file.id, name: file.filename })
    );
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e) => {
    if (!file.isFolder) return;
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    if (!file.isFolder) return;
    setIsDragOver(false);
  };

  const handleDrop = (e) => {
    if (!file.isFolder) return;
    e.preventDefault();
    setIsDragOver(false);
    try {
      const dataStr = e.dataTransfer.getData("application/json");
      if (!dataStr) return;
      const dragData = JSON.parse(dataStr);
      if (dragData.type === "file" && dragData.id) {
        if (typeof onFileDrop === "function") {
          onFileDrop(dragData.id, dragData.name, file.id, file.name);
        }
      }
    } catch (err) {
      console.error("Error parsing drag data:", err);
    }
  };

  const formatSize = (bytes) => {
    if (bytes === undefined || bytes === null || isNaN(Number(bytes))) return "0 Bytes";
    const numBytes = Number(bytes);
    if (numBytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(numBytes) / Math.log(k));
    return parseFloat((numBytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const getIconContainerStyle = (fileObj) => {
    if (fileObj.isFolder) return "bg-[#eff4fe]";
    const mime = (fileObj.mimetype || "").toLowerCase();
    const name = (fileObj.filename || "").toLowerCase();
    if (mime.includes("pdf") || name.endsWith(".pdf")) return "bg-[#fff1f0]";
    if (mime.includes("word") || name.endsWith(".doc") || name.endsWith(".docx")) return "bg-[#f0f4ff]";
    if (mime.includes("csv") || name.endsWith(".csv")) return "bg-[#ecfdf5]";
    if (mime.includes("excel") || name.endsWith(".xls") || name.endsWith(".xlsx")) return "bg-[#eefcf1]";
    if (mime.includes("powerpoint") || name.endsWith(".ppt") || name.endsWith(".pptx")) return "bg-[#fff3e0]";
    if (mime.includes("image") || name.endsWith(".jpg") || name.endsWith(".png") || name.endsWith(".webp") || name.endsWith(".jpeg")) return "bg-[#faf0ff]";
    if (mime.includes("json") || name.endsWith(".json")) return "bg-[#fefce8]";
    if (mime.includes("zip") || name.endsWith(".zip")) return "bg-[#fffce0]";
    return "bg-gray-50";
  };

  const isEditableFile = (fileObj) => {
    if (!fileObj || fileObj.isFolder) return false;
    const lowerName = (fileObj.filename || fileObj.name || "").toLowerCase();
    const mimeType = (fileObj.mimetype || "").toLowerCase();

    const permittedExtensions = [
      ".doc", ".docs", ".docx",
      ".xls", ".xlsx",
      ".csv",
      ".txt", ".text",
      ".ppt", ".pptx"
    ];

    const hasPermittedExtension = permittedExtensions.some((ext) => lowerName.endsWith(ext));

    const hasPermittedMime = (
      mimeType.includes("word") ||
      mimeType.includes("excel") ||
      mimeType.includes("spreadsheet") ||
      mimeType.includes("powerpoint") ||
      mimeType.includes("presentation") ||
      mimeType.includes("csv") ||
      mimeType.includes("text/plain")
    );

    return hasPermittedExtension || hasPermittedMime;
  };


  const handleFavouriteClick = (e) => {
    e.stopPropagation();
    if (typeof onToggleFavourite === "function") {
      onToggleFavourite(file);
    }
  };

  const handleShareClick = (e) => {
    e.stopPropagation();
    if (typeof onShare === "function") {
      onShare(file);
    }
  };

  const handleMoreClick = (e) => {
    e.stopPropagation();
    handleContextMenu(e, file);
  };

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

  return (
    <tr
      key={file.id}
      data-selectable-item="true"
      data-item-id={file.document_id || file.id}
      data-item-type={file.isFolder ? "folder" : "file"}
      className={`cursor-pointer transition-all duration-150 border-b border-gray-100/50 h-[46px] ${isSelected ? "bg-[#f8faff]" : isDragOver ? "bg-blue-50/80 border-y-2 border-dashed border-blue-400" : "hover:bg-[#fcfdff]"
        }`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          e.stopPropagation();
          triggerCheckboxChange(file.id, file.isFolder ? "folder" : "file");
          return;
        }
        if (e.target.closest('button, input[type="checkbox"], [data-row-clickable="true"], [data-action-button="true"], .action-buttons')) {
          return;
        }
        triggerCheckboxChange(file.id, file.isFolder ? "folder" : "file");
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (file.is_granted_access) {
          handleFileOpenInEditor(e);
          return;
        }
        handleContextMenu(e, file);
      }}
      onContextMenu={(e) => {
        if (file.is_granted_access) {
          e.preventDefault();
          return;
        }
        handleContextMenu(e, file);
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Checkbox */}
      {source !== "shared" && source !== "favourites" && (
        <td
          className="p-2 sm:p-3 w-[36px] sm:w-14 text-center align-middle pl-2 sm:pl-5 shrink-0"
          style={columnWidths?.checkbox ? { width: `${columnWidths.checkbox}px` } : undefined}
        >
          <input
            type="checkbox"
            checked={isSelected}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              e.stopPropagation();
              triggerCheckboxChange(file.id, file.isFolder ? "folder" : "file");
            }}
            className="rounded-[3px] border-gray-300 text-blue-600 focus:ring-blue-500 w-[13px] h-[13px] cursor-pointer transition-opacity duration-150 shadow-sm"
            style={{
              opacity: isSelected ? 1 : 0.6,
            }}
          />
        </td>
      )}

      {source === "shared" ? (
        <>
          <td className={`py-2 text-[11.5px] text-gray-700 font-medium min-w-[160px] sm:min-w-[220px] md:min-w-[260px] overflow-hidden ${source === "favourites" ? "pl-2 sm:pl-6 pr-1 sm:pr-4" : ""} ${sharedTableMode ? "pl-2 sm:pl-6 pr-1 sm:pr-4" : "px-2 sm:px-4"}`}>
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 overflow-hidden">
              {file.is_pinned === 1 && (
                <Pin
                  size={12}
                  color="#636466"
                  strokeWidth={2.5}
                  className="-mr-0.5 rotate-[45deg] text-gray-500 shrink-0"
                />
              )}
              <div
                data-row-clickable="true"
                draggable={!file.isFolder}
                onDragStart={handleDragStart}
                className="bg-transparent border-none cursor-pointer flex items-center gap-2 sm:gap-3.5 text-inherit font-inherit hover:text-blue-600 transition-colors min-w-0 flex-1 text-left w-full overflow-hidden"
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) {
                    e.stopPropagation();
                    triggerCheckboxChange(file.id, file.isFolder ? "folder" : "file");
                    return;
                  }
                  e.stopPropagation();
                  if (clickTimerRef.current) {
                    clearTimeout(clickTimerRef.current);
                  }
                  clickTimerRef.current = setTimeout(() => {
                    if (file.isFolder && onFolderClick) {
                      onFolderClick(file);
                    } else if (!file.isFolder) {
                      const normRole = (permissionLabel || role || file.role || file.permission || "viewer").toLowerCase();
                      const canEditPermission = normRole === "editor" || normRole === "owner";
                      if (isEditableFile(file) && canEditPermission) {
                        handleFileOpenInEditor(e);
                      } else if (onPreview) {
                        onPreview(file);
                      } else {
                        handleFileOpenInEditor(e);
                      }
                    }
                  }, 220);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (clickTimerRef.current) {
                    clearTimeout(clickTimerRef.current);
                    clickTimerRef.current = null;
                  }
                  handleContextMenu(e, file);
                }}
              >
                {file.isFolder ? (
                  <div
                    className="flex items-center justify-center w-7 h-7 rounded-[10px] shrink-0"
                    style={{
                      backgroundColor: file.color ? `${file.color}15` : "rgba(255, 215, 0, 0.15)"
                    }}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill={file.color ? `${file.color}30` : "rgba(255, 215, 0, 0.3)"}
                      stroke={file.color || "#FFD700"}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                    </svg>
                  </div>
                ) : (
                  <div className={`flex items-center justify-center w-7 h-7 rounded-[10px] shrink-0 ${getIconContainerStyle(file)}`}>
                    <span className="flex items-center justify-center shrink-0 scale-[0.65]">
                      {getFileIcon(file.mimetype, file.filename)}
                    </span>
                  </div>
                )}
                <div className="min-w-0 flex-1 overflow-hidden">
                  <span
                    className="truncate block"
                    title={file.isFolder ? file.name : file.filename}
                  >
                    {file.isFolder ? file.name : file.filename}
                  </span>
                  {sharedTableMode && (
                    <div className="flex sm:hidden items-center gap-1.5 mt-0.5 min-w-0 text-[10px] text-gray-400">
                      {(groupName || file.group_name || file.groupName) ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 font-semibold text-[9.5px]">
                          <Users size={9} className="text-purple-600" />
                          <span className="truncate max-w-[80px]">{groupName || file.group_name || file.groupName}</span>
                        </span>
                      ) : (
                        <span className="truncate max-w-[110px]">{sharedBy ? `By: ${sharedBy}` : ""}</span>
                      )}
                      {sharedBy && <span>•</span>}
                      <span className={`rounded px-1 py-0.5 text-[9.5px] font-semibold leading-tight ${getPermissionClass(permissionLabel || file.role || file.permission || "viewer")}`}>
                        {permissionLabel || file.role || file.permission || "Viewer"}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </td>

          {/* Shared By */}
          {sharedTableMode ? (
            <td className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-gray-500 w-32 sm:w-44">
              <div className="flex flex-col gap-0.5 min-w-0">
                {(groupName || file.group_name || file.groupName) ? (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/60 font-bold text-[10px] shrink-0" title={`Shared via Team: ${groupName || file.group_name || file.groupName}`}>
                      <Users size={10} className="text-purple-600" />
                      <span className="truncate max-w-[90px]">{groupName || file.group_name || file.groupName}</span>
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
          ) : (
            <td className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-gray-500">
              {sharedBy || "-"}
            </td>
          )}

          {sharedTableMode && (
            <td className="hidden lg:table-cell px-3 sm:px-4 py-2 text-[11px] text-[#8a9096] font-normal w-32">
              {sharedDate || "-"}
            </td>
          )}

          {sharedTableMode && (
            <td className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-[#5f6368] font-normal w-24 sm:w-28">
              <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-none ${getPermissionClass(permissionLabel)}`}>
                {permissionLabel || "Viewer"}
              </span>
            </td>
          )}

          <td className={`${sharedTableMode ? "hidden lg:table-cell pl-2 pr-3 sm:pr-4 text-right w-20 lg:w-24" : "hidden sm:table-cell px-4 w-36"} py-2 text-[11px] text-[#8a9096] font-normal`}>
            {formatSize(file.size !== undefined && file.size !== null ? file.size : file.folder_size)}
          </td>
        </>
      ) : (
        /* Regular View: Dynamically rendered based on columnOrder */
        (columnOrder || ["name", "date", "size", "owner"]).map((colKey) => {
          if (columnsVisibility && columnsVisibility[colKey] === false) return null;

          if (colKey === "name") {
            return (
              <td
                key="name"
                className={`py-2 text-[11.5px] text-gray-700 font-medium overflow-hidden ${source === "favourites" ? "pl-2 sm:pl-6 pr-1 sm:pr-4" : "px-2 sm:px-4"}`}
                style={columnWidths?.name ? { width: `${columnWidths.name}px` } : undefined}
              >
                <div className="flex items-center gap-2 sm:gap-3 min-w-0 overflow-hidden">
                  {file.is_pinned === 1 && (
                    <Pin
                      size={12}
                      color="#636466"
                      strokeWidth={2.5}
                      className="-mr-0.5 rotate-[45deg] text-gray-500 shrink-0"
                    />
                  )}
                  <div
                    data-row-clickable="true"
                    draggable={!file.isFolder}
                    onDragStart={handleDragStart}
                    className="bg-transparent border-none cursor-pointer flex items-center gap-2 sm:gap-3.5 text-inherit font-inherit hover:text-blue-600 transition-colors min-w-0 flex-1 text-left w-full overflow-hidden"
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey || e.shiftKey) {
                        e.stopPropagation();
                        triggerCheckboxChange(file.id, file.isFolder ? "folder" : "file");
                        return;
                      }
                      e.stopPropagation();
                      if (clickTimerRef.current) {
                        clearTimeout(clickTimerRef.current);
                      }
                      clickTimerRef.current = setTimeout(() => {
                        if (file.isFolder && onFolderClick) {
                          onFolderClick(file);
                        } else if (!file.isFolder) {
                          const normRole = (permissionLabel || role || file.role || file.permission || "viewer").toLowerCase();
                          const canEditPermission = normRole === "editor" || normRole === "owner";
                          if (isEditableFile(file) && (source !== "shared" || canEditPermission)) {
                            handleFileOpenInEditor(e);
                          } else if (onPreview) {
                            onPreview(file);
                          } else {
                            handleFileOpenInEditor(e);
                          }
                        }
                      }, 220);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (clickTimerRef.current) {
                        clearTimeout(clickTimerRef.current);
                        clickTimerRef.current = null;
                      }
                      handleContextMenu(e, file);
                    }}
                  >
                    {file.isFolder ? (
                      <div
                        className="flex items-center justify-center w-7 h-7 rounded-[10px] shrink-0"
                        style={{
                          backgroundColor: file.color ? `${file.color}15` : "rgba(255, 215, 0, 0.15)"
                        }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill={file.color ? `${file.color}30` : "rgba(255, 215, 0, 0.3)"}
                          stroke={file.color || "#FFD700"}
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                        </svg>
                      </div>
                    ) : (
                      <div className={`flex items-center justify-center w-7 h-7 rounded-[10px] shrink-0 ${getIconContainerStyle(file)}`}>
                        <span className="flex items-center justify-center shrink-0 scale-[0.65]">
                          {getFileIcon(file.mimetype, file.filename)}
                        </span>
                      </div>
                    )}
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <span
                        className={`truncate block ${source === "favourites" || source === "general" || source === "myfiles" ? "font-bold text-[#1e293b]" : ""}`}
                        title={file.isFolder ? file.name : file.filename}
                      >
                        {file.isFolder ? file.name : file.filename}
                      </span>
                      {source === "myfiles" && file.uploaded_by && !file.isFolder && (!columnsVisibility?.owner) && (
                        <div className="text-[10px] sm:text-[10.5px] text-gray-400 font-normal truncate mt-0.5">
                          Uploaded by: <span className="text-gray-600 font-semibold">{file.uploaded_by}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </td>
            );
          }

          if (colKey === "owner") {
            return (
              <td
                key="owner"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-[#5f6368] font-normal truncate"
                style={columnWidths?.owner ? { width: `${columnWidths.owner}px` } : undefined}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-800 text-[9.5px] font-semibold text-white shrink-0">
                    {(file.uploaded_by || file.created_by || (file.isFolder ? "F" : "M"))[0].toUpperCase()}
                  </span>
                  <span className="truncate text-gray-700 font-medium text-[11px]">
                    {file.uploaded_by || file.created_by || (file.isFolder ? "--" : "Me")}
                  </span>
                </div>
              </td>
            );
          }

          if (colKey === "date") {
            return (
              <td
                key="date"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-[#8a9096] font-normal whitespace-nowrap overflow-hidden text-ellipsis"
                style={columnWidths?.date ? { width: `${columnWidths.date}px` } : undefined}
              >
                {file.isFolder
                  ? new Date(file.created_at).toLocaleString("en-US", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
                  : new Date(file.upload_date).toLocaleString("en-US", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </td>
            );
          }

          if (colKey === "size") {
            return (
              <td
                key="size"
                className="hidden sm:table-cell px-4 py-2 text-[11px] text-[#8a9096] font-normal overflow-hidden text-ellipsis"
                style={columnWidths?.size ? { width: `${columnWidths.size}px` } : undefined}
              >
                {formatSize(file.size !== undefined && file.size !== null ? file.size : file.folder_size)}
              </td>
            );
          }

          if (colKey === "file_type") {
            const rawType = (file.file_type || (file.filename ? file.filename.split(".").pop() : "") || "").toLowerCase();
            const isFolder = !!file.isFolder;

            let badgeStyle = "bg-gray-100 text-gray-700 border-gray-200/80";
            let label = rawType.toUpperCase() || "FILE";

            if (isFolder) {
              badgeStyle = "bg-amber-50 text-amber-700 border-amber-200/80";
              label = "FOLDER";
            } else if (rawType.includes("pdf")) {
              badgeStyle = "bg-rose-50 text-rose-700 border-rose-200/80";
              label = "PDF";
            } else if (rawType.match(/^(doc|docx|word)$/)) {
              badgeStyle = "bg-blue-50 text-blue-700 border-blue-200/80";
              label = "WORD";
            } else if (rawType.match(/^(xls|xlsx|excel|spreadsheet)$/)) {
              badgeStyle = "bg-emerald-50 text-emerald-700 border-emerald-200/80";
              label = "EXCEL";
            } else if (rawType === "csv") {
              badgeStyle = "bg-emerald-50 text-emerald-700 border-emerald-200/80";
              label = "CSV";
            } else if (rawType.match(/^(ppt|pptx|presentation)$/)) {
              badgeStyle = "bg-amber-50 text-amber-700 border-amber-200/80";
              label = "PPT";
            } else if (rawType.match(/^(jpg|jpeg|png|gif|webp|svg|image)$/)) {
              badgeStyle = "bg-indigo-50 text-indigo-700 border-indigo-200/80";
              label = "IMAGE";
            } else if (rawType.match(/^(txt|log|text)$/)) {
              badgeStyle = "bg-slate-100 text-slate-700 border-slate-200/80";
              label = "TEXT";
            } else if (rawType === "json") {
              badgeStyle = "bg-yellow-50 text-yellow-700 border-yellow-200/80";
              label = "JSON";
            }

            return (
              <td
                key="file_type"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] font-normal overflow-hidden text-ellipsis"
                style={columnWidths?.file_type ? { width: `${columnWidths.file_type}px` } : undefined}
              >
                <span className={`inline-block px-2 py-0.5 text-[9.5px] font-bold rounded border tracking-wider ${badgeStyle}`}>
                  {label}
                </span>
              </td>
            );
          }

          if (colKey === "version") {
            const verNum = file.version_number !== undefined && file.version_number !== null
              ? file.version_number
              : (file.version || 1);

            return (
              <td
                key="version"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] font-normal overflow-hidden text-ellipsis"
                style={columnWidths?.version ? { width: `${columnWidths.version}px` } : undefined}
              >
                {!file.isFolder ? (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200/70">
                    v{verNum}.0
                  </span>
                ) : (
                  <span className="text-gray-400">--</span>
                )}
              </td>
            );
          }

          if (colKey === "status") {
            const statusText = file.status || file.file_status || "Active";
            const norm = statusText.toLowerCase();
            let badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200/70";
            let dotClass = "bg-emerald-500";

            if (norm.includes("pending") || norm.includes("review")) {
              badgeClass = "bg-amber-50 text-amber-700 border-amber-200/70";
              dotClass = "bg-amber-500";
            } else if (norm.includes("draft")) {
              badgeClass = "bg-slate-50 text-slate-700 border-slate-200/70";
              dotClass = "bg-slate-400";
            } else if (norm.includes("delete") || norm.includes("archived") || norm.includes("reject")) {
              badgeClass = "bg-rose-50 text-rose-700 border-rose-200/70";
              dotClass = "bg-rose-500";
            }

            return (
              <td
                key="status"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] font-normal overflow-hidden text-ellipsis"
                style={columnWidths?.status ? { width: `${columnWidths.status}px` } : undefined}
              >
                {!file.isFolder ? (
                  <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${badgeClass}`}>
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`}></span>
                    <span className="capitalize truncate">{statusText}</span>
                  </span>
                ) : (
                  <span className="text-gray-400">--</span>
                )}
              </td>
            );
          }

          if (colKey === "updated_at") {
            const rawDate = file.updated_at || file.upload_date || file.created_at;
            return (
              <td
                key="updated_at"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-[#8a9096] font-normal whitespace-nowrap overflow-hidden text-ellipsis"
                style={columnWidths?.updated_at ? { width: `${columnWidths.updated_at}px` } : undefined}
              >
                {rawDate
                  ? new Date(rawDate).toLocaleString("en-US", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
                  : "--"}
              </td>
            );
          }

          if (colKey === "summary") {
            const summary = file.summary?.trim();
            return (
              <td
                key="summary"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] font-normal overflow-hidden"
                style={columnWidths?.summary ? { width: `${columnWidths.summary}px` } : undefined}
              >
                {!file.isFolder ? (
                  summary ? (
                    <span
                      className="block truncate text-gray-600 hover:text-gray-900 cursor-help"
                      title={summary}
                    >
                      {summary}
                    </span>
                  ) : (
                    <span className="text-gray-300 italic text-[10.5px]">No summary</span>
                  )
                ) : (
                  <span className="text-gray-400">--</span>
                )}
              </td>
            );
          }

          if (colKey === "doc_id") {
            return (
              <td
                key="doc_id"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] font-normal overflow-hidden text-ellipsis"
                style={columnWidths?.doc_id ? { width: `${columnWidths.doc_id}px` } : undefined}
              >
                <span className="font-mono text-[10.5px] text-gray-600 bg-gray-100/90 px-1.5 py-0.5 rounded border border-gray-200/80">
                  {file.isFolder ? `#F-${file.id}` : `#${file.document_id || file.id}`}
                </span>
              </td>
            );
          }

          if (colKey === "folder_path") {
            return (
              <td
                key="folder_path"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] text-gray-500 font-normal overflow-hidden text-ellipsis"
                style={columnWidths?.folder_path ? { width: `${columnWidths.folder_path}px` } : undefined}
              >
                <span className="truncate block font-mono text-[10.5px] text-gray-600" title={file.folder_path || "/"}>
                  {file.folder_path || "/"}
                </span>
              </td>
            );
          }

          if (colKey === "mimetype") {
            return (
              <td
                key="mimetype"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] font-normal overflow-hidden text-ellipsis"
                style={columnWidths?.mimetype ? { width: `${columnWidths.mimetype}px` } : undefined}
              >
                <span
                  className="font-mono text-[10px] text-gray-500 truncate block"
                  title={file.isFolder ? "inode/directory" : (file.mimetype || "--")}
                >
                  {file.isFolder ? "inode/directory" : (file.mimetype || "--")}
                </span>
              </td>
            );
          }

          if (colKey === "alert_date") {
            const hasAlert = !file.isFolder && file.alert_date;
            return (
              <td
                key="alert_date"
                className="hidden sm:table-cell px-3 sm:px-4 py-2 text-[11px] font-normal overflow-hidden text-ellipsis"
                style={columnWidths?.alert_date ? { width: `${columnWidths.alert_date}px` } : undefined}
              >
                {hasAlert ? (
                  <span className="inline-flex items-center gap-1.5 text-[10.5px] text-amber-700 font-medium bg-amber-50/70 border border-amber-200/60 px-2 py-0.5 rounded">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
                    <span className="truncate">{new Date(file.alert_date).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}</span>
                  </span>
                ) : (
                  <span className="text-gray-400">--</span>
                )}
              </td>
            );
          }

          return null;
        })
      )}

      {/* Actions */}
      <td
        className={`pl-2 pr-3 sm:pr-4 py-2 relative ${source === "shared" && sharedTableMode ? "w-[76px] sm:w-[90px] lg:w-40" : "w-[76px] sm:w-28"} text-right shrink-0`}
        style={columnWidths?.actions ? { width: `${columnWidths.actions}px` } : undefined}
      >
        {/* Mobile & Tablet View Actions (< 1024px for shared, < 640px for others) */}
        <div className={`items-center gap-1 justify-end shrink-0 ${source === "shared" && sharedTableMode ? "flex lg:hidden" : "flex sm:hidden"}`}>
          {source === "favourites" ? (
            <>
              {!file.isFolder && (
                <button
                  onClick={handleFavouriteClick}
                  className="p-1 rounded-full text-amber-500 hover:bg-amber-50 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                  title={file.is_favourite ? "Remove from Favourites" : "Add to Favourites"}
                >
                  <Star size={15} className="fill-amber-500 text-amber-500" />
                </button>
              )}
              <button
                onClick={handleMoreClick}
                className="w-6 h-6 hover:bg-gray-100 active:bg-gray-200 rounded-full text-gray-500 hover:text-gray-800 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center -mr-1"
                title="More Actions"
                aria-label="More actions"
              >
                <MoreVertical size={15} />
              </button>
            </>
          ) : file.is_granted_access ? (
            <>
              {!file.isFolder && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onPreview) onPreview(file);
                  }}
                  className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                  title="Preview Document"
                  aria-label="Preview document"
                >
                  <Eye size={14} />
                </button>
              )}
              {!file.isFolder && isEditableFile(file) && (
                <button
                  onClick={handleEditClick}
                  className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                  title="Edit Document"
                  aria-label="Edit document"
                >
                  <Pencil size={14} />
                </button>
              )}
            </>
          ) : (
            <>
              {!file.isFolder && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onPreview) onPreview(file);
                  }}
                  className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                  title="Preview Document"
                  aria-label="Preview document"
                >
                  <Eye size={14} />
                </button>
              )}

              {source === "myfiles" && onDetailsClick && !file.isFolder && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDetailsClick(file);
                  }}
                  className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                  title="File Details & Summary"
                  aria-label="File details & summary"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-gray-500">
                    <rect x="3" y="3" width="18" height="18" rx="5" />
                    <line x1="15" y1="3" x2="15" y2="21" />
                    <path d="M10 9l-3 3 3 3" />
                    <line x1="7" y1="12" x2="12" y2="12" />
                  </svg>
                </button>
              )}

              <button
                onClick={handleMoreClick}
                className="w-6 h-6 hover:bg-gray-100 active:bg-gray-200 rounded-full text-gray-500 hover:text-gray-800 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center -mr-1"
                title="More Actions"
                aria-label="More actions"
              >
                <MoreVertical size={15} />
              </button>
            </>
          )}
        </div>

        {/* Desktop View Actions (>= 1024px for shared, >= 640px for others) */}
        <div
          className={`items-center gap-1 transition-opacity duration-150 ${source === "shared" && sharedTableMode ? "hidden lg:flex" : "hidden sm:flex"} ${source === "favourites" ? "opacity-100 justify-start pl-1" : isHovered ? "opacity-100 justify-end" : "opacity-0 pointer-events-none justify-end"
            }`}
        >
          {!file.isFolder && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onPreview(file);
              }}
              className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
              title="Preview / View Document"
            >
              <Eye size={13} />
            </button>
          )}

          {source === "shared" ? (() => {
            const normRole = (permissionLabel || role || file.role || file.permission || "viewer").toLowerCase();
            const isOwnerRole = normRole === "owner";
            const isEditorRole = normRole === "editor" || isOwnerRole;

            return (
              <>
                {isEditorRole && !file.isFolder && isEditableFile(file) && (
                  <button
                    onClick={handleEditClick}
                    className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                    title="Edit in Editor"
                  >
                    <Pencil size={13} />
                  </button>
                )}

                {isOwnerRole && (
                  <>
                    <button
                      onClick={handleShareClick}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                      title="Share"
                    >
                      <Share2 size={13} />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onDownload) onDownload(file.id, file.filename || file.name, file.file_type === "version" || file.version_number > 0);
                      }}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                      title="Download"
                    >
                      <Download size={13} />
                    </button>
                  </>
                )}
              </>
            );
          })() : source === "general" ? (
            <>
              <button
                onClick={handleShareClick}
                className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                title="Share"
              >
                <Share2 size={13} />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (onDownload) onDownload(file.id, file.filename, file.document_id);
                }}
                className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                title="Download"
              >
                <Download size={13} />
              </button>
            </>
          ) : (
            <>
              {file.is_granted_access ? (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onPreview) onPreview(file);
                    }}
                    className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                    title="View Document"
                  >
                    <Eye size={13} />
                  </button>
                  {!file.isFolder && isEditableFile(file) && (
                    <button
                      onClick={handleEditClick}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                      title="Edit in Editor"
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                  <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 whitespace-nowrap">
                    Granted Access
                  </span>
                </>
              ) : (
                <>
                  {!file.isFolder && (
                    <button
                      onClick={handleFavouriteClick}
                      className={`p-1 rounded-full transition-colors cursor-pointer border-none flex items-center justify-center ${source === "favourites" ? "bg-transparent hover:bg-gray-100/50" : "bg-transparent text-gray-400 hover:text-amber-500"}`}
                      title={file.is_favourite ? "Remove from Favourites" : "Add to Favourites"}
                    >
                      <Star
                        size={15}
                        className={file.is_favourite || source === "favourites" ? "fill-amber-500 text-amber-500" : "text-gray-400"}
                      />
                    </button>
                  )}

                  {source === "favourites" ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onDownload) onDownload(file.id, file.filename, file.document_id);
                      }}
                      className="w-[28px] h-[28px] hover:bg-gray-50 border border-gray-200 rounded-full text-gray-400 hover:text-gray-600 transition-colors cursor-pointer bg-white flex items-center justify-center ml-1"
                      title="Download"
                    >
                      <Download size={13} />
                    </button>
                  ) : (
                    <>
                      {source === "myfiles" && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onDetailsClick) onDetailsClick(file);
                          }}
                          className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                          title="File Details"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-gray-500">
                            <rect x="3" y="3" width="18" height="18" rx="5" />
                            <line x1="15" y1="3" x2="15" y2="21" />
                            <path d="M10 9l-3 3 3 3" />
                            <line x1="7" y1="12" x2="12" y2="12" />
                          </svg>
                        </button>
                      )}

                      {/* 👥 Grant Access Button for Owner Files */}
                      {source === "myfiles" && !file.isFolder && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onGrantAccess) onGrantAccess(file);
                          }}
                          className="p-1 hover:bg-indigo-50 rounded-full text-gray-400 hover:text-indigo-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                          title="Grant / Manage Access"
                          aria-label="Grant access"
                        >
                          <Users size={13} />
                        </button>
                      )}

                      <button
                        onClick={handleShareClick}
                        className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-blue-600 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                        title="Share"
                      >
                        <Share2 size={13} />
                      </button>
                      <button
                        onClick={handleMoreClick}
                        className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-gray-700 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                        title="More Actions"
                      >
                        <MoreVertical size={13} />
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {openMenuId === uniqueId && (
          <FileContextMenu
            file={file}
            menuPosition={menuPosition}
            source={source}
            role={role}
            onDownload={onDownload}
            onShare={onShare}
            onPreview={onPreview}
            onDelete={onDelete}
            onRename={onRename}
            onMove={onMove}
            onCopy={onCopy}
            onPin={onPin}
            onToggleFavourite={onToggleFavourite}
            onToggleShortcut={onToggleShortcut}
            setShowUploadModal={setShowUploadModal}
            handleGetSummary={handleGetSummary}
            handleGetDetails={handleGetDetails}
            handleConvertOptionClick={handleConvertOptionClick}
            onDetailsClick={onDetailsClick}
            navigate={navigate}
            menuRef={menuRef}
            setOpenMenuId={setOpenMenuId}
            onSetAlert={onSetAlert}
            onPrint={onPrint}
            onRedact={onRedact}
            onGrantAccess={onGrantAccess}
          />
        )}
      </td>

    </tr>
  );
};

export default FileRow;

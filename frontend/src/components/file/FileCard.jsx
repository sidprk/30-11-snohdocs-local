import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, Pencil } from "lucide-react";
import getFileIcon from "./fileIconHelper";
import FileContextMenu from "./FileContextMenu";

const isEditableFileCard = (fileObj) => {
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

const FileCard = ({
  file,
  iconOnly,
  isSelected,
  onCheckboxChange = () => {},
  onPreview,
  onFolderClick,
  handleContextMenu,
  openMenuId,
  getUniqueId,
  menuPosition,
  setOpenMenuId,
  navigate,
  source,
  role,
  onDownload,
  onShare,
  onGrantAccess,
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
  menuRef,
  onSetAlert,
  onPrint,
  onRedact
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const navigateHook = useNavigate();
  const nav = navigate || navigateHook;

  const splitFileName = (name, maxBaseLength = 8) => {
    if (!name) return { shortBase: "", ext: "" };
    const parts = name.split(".");
    const extParts = parts.length > 1 ? "." + parts.pop() : "";
    const base = parts.join(".");
    const shortBase = base.length > maxBaseLength ? base.substring(0, 5) + "..." : base;
    return { shortBase, ext: extParts };
  };

  const { shortBase, ext } = splitFileName(file.filename);
  const uniqueId = getUniqueId(file);

  const handleCardClick = (e) => {
    if (e) e.stopPropagation();
    if (e && (e.ctrlKey || e.metaKey || e.shiftKey)) {
      if (typeof onCheckboxChange === "function") {
        onCheckboxChange(file.id, file.isFolder ? "folder" : "file");
      }
      return;
    }
    if (!file || file.isFolder) {
      if (onFolderClick) onFolderClick(file);
      else if (onPreview) onPreview(file);
      return;
    }

    const normRole = (role || file.role || file.permission || "viewer").toLowerCase();
    const canEditPermission = source === "shared" ? (normRole === "editor" || normRole === "owner") : true;

    if (isEditableFileCard(file) && (source !== "shared" || canEditPermission)) {
      const originalDocId = file.document_id || file.id;
      const versionId = file.file_type === "version" || (file.version_number > 0 && file.id !== file.document_id) ? file.id : null;

      let queryParams = [];
      if (versionId) queryParams.push(`versionId=${versionId}`);

      const queryString = queryParams.length > 0 ? `?${queryParams.join("&")}` : "";
      const win = window.open(`/editor/${originalDocId}${queryString}`, "_blank");
      if (win) win.opener = null;
    } else {
      if (onPreview) onPreview(file);
    }
  };

  const handleDragStart = (e) => {
    e.dataTransfer.setData(
      "application/json",
      JSON.stringify({ type: "file", id: file.id, name: file.filename })
    );
    e.dataTransfer.effectAllowed = "move";
  };

  return (
    <div
      className="relative inline-block overflow-visible"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div
        className="relative flex flex-col items-center justify-start w-[70px] p-2.5 rounded cursor-pointer transition-all duration-200 overflow-hidden gap-[3px] hover:bg-white hover:shadow-md"
        title={file.filename}
        onClick={handleCardClick}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (file.is_granted_access) return;
          handleContextMenu && handleContextMenu(e, file);
        }}
        onContextMenu={(e) => {
          if (file.is_granted_access) {
            e.preventDefault();
            return;
          }
          handleContextMenu && handleContextMenu(e, file);
        }}
        draggable={!file.isFolder && !file.is_granted_access}
        onDragStart={handleDragStart}
      >
        {getFileIcon(file.mimetype, file.filename)}

        {!iconOnly && (
          <span className="text-[11px] font-medium text-[#202124] text-center line-clamp-2 break-all max-w-[45px] leading-[1.2em]">
            {shortBase}
            <span className="text-[#202124]">{ext}</span>
          </span>
        )}

        {isHovered && !file.isFolder && (
          <div className="absolute top-1 right-1 flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onPreview && onPreview(file);
              }}
              className="p-0.5 bg-white/90 rounded-full text-gray-500 hover:text-blue-600 shadow-sm border border-gray-200"
              title="Preview in Viewer"
            >
              <Eye size={11} />
            </button>
            {Boolean(file.is_granted_access) && isEditableFileCard(file) && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const originalDocId = file.document_id || file.id;
                  const versionId = file.file_type === "version" || (file.version_number > 0 && file.id !== file.document_id) ? file.id : null;
                  let queryParams = [];
                  if (versionId) queryParams.push(`versionId=${versionId}`);
                  const queryString = queryParams.length > 0 ? `?${queryParams.join("&")}` : "";
                  const win = window.open(`/editor/${originalDocId}${queryString}`, "_blank");
                  if (win) win.opener = null;
                }}
                className="p-0.5 bg-white/90 rounded-full text-gray-500 hover:text-blue-600 shadow-sm border border-gray-200"
                title="Edit Document"
              >
                <Pencil size={11} />
              </button>
            )}
          </div>
        )}
      </div>

      {openMenuId === uniqueId && !file.is_granted_access && (
        <FileContextMenu
          file={file}
          menuPosition={menuPosition}
          source={source}
          role={role}
          onDownload={onDownload}
          onShare={onShare}
          onGrantAccess={onGrantAccess}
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
          navigate={navigate}
          menuRef={menuRef}
          setOpenMenuId={setOpenMenuId}
          onSetAlert={onSetAlert}
          onPrint={onPrint}
          onRedact={onRedact}
        />
      )}
    </div>
  );
};

export default FileCard;

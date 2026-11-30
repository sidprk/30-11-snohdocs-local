import React, { useMemo, useRef, useEffect } from "react";
import Folder from "../folder/Folder";
import File from "../file/File";
import { MoreVertical, Eye, Pencil } from "lucide-react";
import { computeFolderSizes } from "../../utils/folderSizeHelper";

const FolderGrid = ({
  filteredFolders,
  filteredFiles,
  currentFolderId,
  folders,
  allFiles,
  groupByType,
  handleFolderClick,
  handleShare,
  handleRenameClick,
  handleFolderDownload,
  openMenuId,
  setOpenMenuId,
  setMenuPosition,
  handleDownload,
  handleDelete,
  menuPosition,
  handlePreview,
  handleClosePreview,
  previewingFile,
  setPreviewingFile,
  handleMoveClick,
  handleCopyClick,
  sortOrder,
  sortField = "name",
  fetchVersions,
  setShowUploadModal,
  selectedItems,
  handleCheckboxChange = () => {},
  axiosInstance,
  RAG_URL,
  API_URL,
  useUpload,
  toast,
  isAllSelected,
  handleSelectAll,
  handleDeleteFolder,
  handlePin,
  handleToggleFavourite,
  handleToggleShortcut,
  onFileDrop,
  source,
  onSetAlert,
  onRedact,
  onGrantAccess
}) => {
  const gridClickTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (gridClickTimerRef.current) {
        clearTimeout(gridClickTimerRef.current);
      }
    };
  }, []);

  // Compute folder sizes recursively across all files and folders
  const allFolderItems = useMemo(() => {
    return folders && folders.length > 0 ? folders : filteredFolders;
  }, [folders, filteredFolders]);

  const allFileItems = useMemo(() => {
    return allFiles && allFiles.length > 0 ? allFiles : filteredFiles;
  }, [allFiles, filteredFiles]);

  const folderSizesMap = useMemo(() => {
    return computeFolderSizes(allFolderItems, allFileItems);
  }, [allFolderItems, allFileItems]);
  const formatSize = (bytes) => {
    if (!bytes) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  };

  const handleMenuClick = (e, item, isFile) => {
    e.preventDefault();
    e.stopPropagation();
    const sid = item.shared_id || item.sharedId || "";
    const suffix = sid ? `-s${sid}` : "";
    const uniqueId = isFile ? `d-${item.id}${suffix}` : `f-${item.id}${suffix}`;

    if (openMenuId === uniqueId) {
      setOpenMenuId(null);
    } else {
      setOpenMenuId(uniqueId);
      setMenuPosition({ x: e.clientX, y: e.clientY });
    }
  };

  const getCardColors = (item) => {
    const isFile = !!item.filename;
    if (!isFile) {
      return {
        bg: "bg-purple-50/70",
        iconColor: "text-purple-600",
        accentColor: "accent-purple-600",
      };
    }
    const name = (item.filename || "").toLowerCase();
    if (name.endsWith(".pdf")) {
      return {
        bg: "bg-red-50/70",
        iconColor: "text-red-600",
        accentColor: "accent-red-600",
      };
    }
    if (name.match(/\.(doc|docx)$/)) {
      return {
        bg: "bg-blue-50/70",
        iconColor: "text-blue-600",
        accentColor: "accent-blue-600",
      };
    }
    if (name.match(/\.(xls|xlsx|csv)$/)) {
      return {
        bg: "bg-green-50/70",
        iconColor: "text-green-600",
        accentColor: "accent-green-600",
      };
    }
    if (name.match(/\.(ppt|pptx)$/)) {
      return {
        bg: "bg-orange-50/70",
        iconColor: "text-orange-600",
        accentColor: "accent-orange-600",
      };
    }
    if (name.match(/\.(jpg|jpeg|png|gif|webp|svg)$/)) {
      return {
        bg: "bg-purple-50/70",
        iconColor: "text-purple-600",
        accentColor: "accent-purple-600",
      };
    }
    return {
      bg: "bg-gray-50/70",
      iconColor: "text-gray-600",
      accentColor: "accent-gray-600",
    };
  };

  const groupByNameRange = (items) => {
    const groups = {
      "0-9": [],
      "A-H": [],
      "I-P": [],
      "Q-Z": [],
    };
    items.forEach((item) => {
      const first = (item.name || item.filename || "")[0]?.toUpperCase() || "";
      if (/[0-9]/.test(first)) groups["0-9"].push(item);
      else if (/[A-H]/.test(first)) groups["A-H"].push(item);
      else if (/[I-P]/.test(first)) groups["I-P"].push(item);
      else if (/[Q-Z]/.test(first)) groups["Q-Z"].push(item);
    });
    return groups;
  };

  const groupByDate = (items) => {
    const now = new Date();
    const groups = { Today: [], Yesterday: [], "This Week": [], Older: [] };
    items.forEach((item) => {
      const date = new Date(item.updated_at || item.created_at || item.date);
      const diff = (now - date) / (1000 * 60 * 60 * 24);
      if (diff < 1) groups.Today.push(item);
      else if (diff < 2) groups.Yesterday.push(item);
      else if (diff < 7) groups["This Week"].push(item);
      else groups.Older.push(item);
    });
    return groups;
  };

  const groupBySizeFn = (items) => {
    const groups = {
      "Folders": [],
      "Tiny (< 10 KB)": [],
      "Small (10 KB - 1 MB)": [],
      "Medium (1 MB - 10 MB)": [],
      "Large (10 MB - 100 MB)": [],
      "Huge (> 100 MB)": [],
    };

    items.forEach((item) => {
      const isFile = !!item.filename;
      if (!isFile) {
        groups["Folders"].push(item);
      } else {
        const bytes = Number(item.size || 0);
        if (bytes < 10 * 1024) {
          groups["Tiny (< 10 KB)"].push(item);
        } else if (bytes < 1024 * 1024) {
          groups["Small (10 KB - 1 MB)"].push(item);
        } else if (bytes < 10 * 1024 * 1024) {
          groups["Medium (1 MB - 10 MB)"].push(item);
        } else if (bytes < 100 * 1024 * 1024) {
          groups["Large (10 MB - 100 MB)"].push(item);
        } else {
          groups["Huge (> 100 MB)"].push(item);
        }
      }
    });

    const cleanGroups = {};
    Object.entries(groups).forEach(([key, val]) => {
      if (val.length > 0) {
        cleanGroups[key] = val;
      }
    });

    return cleanGroups;
  };

  const groupByTypeFn = (items) => {
    const groups = {};

    items.forEach((item) => {
      let type = "";
      if (!item.filename) {
        type = "File Folders";
      }
      else if (item.file_type) {
        type = item.file_type;
      }
      else {
        const name = item.filename.toLowerCase();
        if (name.endsWith(".pdf")) type = "pdf";
        else if (name.match(/\.(doc|docx)$/)) type = "word";
        else if (name.match(/\.(xls|xlsx|csv)$/)) type = "excel";
        else if (name.match(/\.(ppt|pptx)$/)) type = "ppt";
        else if (name.match(/\.(txt|log|md)$/)) type = "text";
        else if (name.match(/\.(jpg|jpeg|png|gif|webp|bmp|svg|tiff)$/)) type = "image";
        else type = "Other";
      }

      if (!groups[type]) groups[type] = [];
      groups[type].push(item);
    });

    return groups;
  };

  const sortItems = (items, order = "asc", field = "name") => {
    return [...items].sort((a, b) => {
      // Pinned items always float to the top
      if (a.is_pinned && !b.is_pinned) return -1;
      if (!a.is_pinned && b.is_pinned) return 1;

      let valA, valB;
      switch (field) {
        case "date":
          valA = new Date(a.updated_at || a.upload_date || a.created_at || a.date || 0).getTime();
          valB = new Date(b.updated_at || b.upload_date || b.created_at || b.date || 0).getTime();
          return order === "asc" ? valA - valB : valB - valA;
        case "updated_at":
          valA = new Date(a.updated_at || a.upload_date || a.created_at || 0).getTime();
          valB = new Date(b.updated_at || b.upload_date || b.created_at || 0).getTime();
          return order === "asc" ? valA - valB : valB - valA;
        case "size":
          valA = Number(a.size !== undefined && a.size !== null ? a.size : (a.folder_size || 0));
          valB = Number(b.size !== undefined && b.size !== null ? b.size : (b.folder_size || 0));
          return order === "asc" ? valA - valB : valB - valA;
        case "name":
        default:
          valA = (a.name || a.filename || "").toLowerCase();
          valB = (b.name || b.filename || "").toLowerCase();
          return order === "asc"
            ? valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' })
            : valB.localeCompare(valA, undefined, { numeric: true, sensitivity: 'base' });
      }
    });
  };

  const displayedItems = useMemo(() => {
    const currentFolders = filteredFolders
      .filter((f) => {
        if (currentFolderId === null || currentFolderId === undefined) {
          return f.parent_id === null || f.parent_id === undefined;
        }
        return String(f.parent_id) === String(currentFolderId);
      })
      .map((f) => ({
        ...f,
        isFolder: true,
        size: folderSizesMap.get(Number(f.id)) || 0,
        folder_size: folderSizesMap.get(Number(f.id)) || 0,
      }));

    const currentFiles = filteredFiles
      .filter((f) => {
        if (currentFolderId === null || currentFolderId === undefined) {
          return f.folder_id === null || f.folder_id === undefined || Boolean(f.is_granted_access);
        }
        return String(f.folder_id) === String(currentFolderId);
      })
      .map((f) => ({
        ...f,
        isFolder: false,
      }));

    const combined = [...currentFolders, ...currentFiles];
    return sortItems(combined, sortOrder === "descending" ? "desc" : "asc", sortField);
  }, [filteredFolders, filteredFiles, currentFolderId, folderSizesMap, sortOrder, sortField]);

  const groupedData = useMemo(() => {
    const allItems = [
      ...filteredFolders.filter((f) => {
        if (currentFolderId === null || currentFolderId === undefined) {
          return f.parent_id === null || f.parent_id === undefined;
        }
        return String(f.parent_id) === String(currentFolderId);
      }).map((f) => ({
        ...f,
        isFolder: true,
        size: folderSizesMap.get(Number(f.id)) || 0,
        folder_size: folderSizesMap.get(Number(f.id)) || 0,
      })),
      ...filteredFiles.filter((f) => {
        if (currentFolderId === null || currentFolderId === undefined) {
          return f.folder_id === null || f.folder_id === undefined || Boolean(f.is_granted_access);
        }
        return String(f.folder_id) === String(currentFolderId);
      }).map((f) => ({
        ...f,
        isFolder: false,
      })),
    ];

    const sortGroupItems = (groupObj) => {
      const res = {};
      Object.entries(groupObj).forEach(([k, items]) => {
        res[k] = sortItems(items, sortOrder === "descending" ? "desc" : "asc", sortField);
      });
      return res;
    };

    switch (groupByType) {
      case "name": {
        const nameGroups = sortGroupItems(groupByNameRange(allItems));
        return sortOrder === "descending"
          ? Object.fromEntries(Object.entries(nameGroups).reverse())
          : nameGroups;
      }

      case "date": {
        const dateGroups = sortGroupItems(groupByDate(allItems));
        return sortOrder === "descending"
          ? Object.fromEntries(Object.entries(dateGroups).reverse())
          : dateGroups;
      }

      case "type": {
        const typeGroups = sortGroupItems(groupByTypeFn(allItems));
        const sortedTypes = Object.keys(typeGroups).sort((a, b) =>
          sortOrder === "ascending" ? a.localeCompare(b) : b.localeCompare(a)
        );
        return Object.fromEntries(
          sortedTypes.map((key) => [key, typeGroups[key]])
        );
      }

      case "size": {
        const sizeGroups = sortGroupItems(groupBySizeFn(allItems));
        const sizeOrder = [
          "Folders",
          "Tiny (< 10 KB)",
          "Small (10 KB - 1 MB)",
          "Medium (1 MB - 10 MB)",
          "Large (10 MB - 100 MB)",
          "Huge (> 100 MB)"
        ];
        const activeSizeKeys = sizeOrder.filter(key => sizeGroups[key] !== undefined);
        const sortedSizeKeys = sortOrder === "descending" ? activeSizeKeys.reverse() : activeSizeKeys;
        return Object.fromEntries(
          sortedSizeKeys.map((key) => [key, sizeGroups[key]])
        );
      }

      default:
        return null;
    }
  }, [groupByType, filteredFolders, filteredFiles, currentFolderId, folderSizesMap, sortOrder, sortField]);

  const renderItem = (item) => {
    const isFile = !!item.filename;
    const isItemSelected = selectedItems?.some(
      (i) =>
        (Number(i.id) === Number(item.document_id || item.id) || Number(i.id) === Number(item.id)) &&
        i.type === (isFile ? "file" : "folder")
    );

    return (
      <div
        key={isFile ? `file-${item.id}` : `folder-${item.id}`}
        data-selectable-item="true"
        data-item-id={item.document_id || item.id}
        data-item-type={isFile ? "file" : "folder"}
        onClick={() => {
          if (gridClickTimerRef.current) {
            clearTimeout(gridClickTimerRef.current);
          }
          gridClickTimerRef.current = setTimeout(() => {
            if (isFile) handlePreview(item);
            else handleFolderClick(item.id);
          }, 220);
        }}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (gridClickTimerRef.current) {
            clearTimeout(gridClickTimerRef.current);
            gridClickTimerRef.current = null;
          }
          if (isFile && item.is_granted_access) return;
          handleMenuClick(e, item, isFile);
        }}
        onContextMenu={(e) => {
          if (isFile && item.is_granted_access) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }}
        className={`bg-white border ${
          isItemSelected
            ? "border-blue-500 bg-blue-50/40 shadow-sm ring-1 ring-blue-500/30"
            : "border-gray-200"
        } rounded-xl p-2 flex flex-col items-center justify-between text-center cursor-pointer transition-all duration-200 relative hover:shadow-sm w-full h-[90px] select-none`}
      >
        <input
          type="checkbox"
          checked={isItemSelected}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            e.stopPropagation();
            if (typeof handleCheckboxChange === "function") {
              handleCheckboxChange(
                item.id,
                isFile ? "file" : "folder"
              );
            }
          }}
          className="absolute top-2 left-2 cursor-pointer w-3 h-3 rounded border-gray-300 text-blue-600 focus:ring-blue-500 accent-blue-600 bg-white"
        />

        {Boolean(isFile && item.is_granted_access) ? (
          <div className="absolute top-1.5 right-1.5 flex items-center gap-1 z-10" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handlePreview(item);
              }}
              className="p-1 rounded text-gray-500 hover:text-blue-600 hover:bg-blue-50 transition-colors"
              title="View document"
            >
              <Eye size={12} />
            </button>
          </div>
        ) : (
          <button
            data-action-button="true"
            onClick={(e) => handleMenuClick(e, item, isFile)}
            className="absolute top-1.5 right-1.5 p-0.5 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
          >
            <MoreVertical size={13} />
          </button>
        )}

        <div className="flex-1 flex items-center justify-center my-0.5">
          {isFile ? (
            <File
              file={item}
              isSelected={isItemSelected}
              onPreview={handlePreview}
              onDownload={handleDownload}
              onDelete={handleDelete}
              openMenuId={openMenuId}
              setOpenMenuId={setOpenMenuId}
              iconOnly
              view="compact"
              axiosInstance={axiosInstance}
              API_URL={API_URL}
              RAG_URL={RAG_URL}
              useUpload={useUpload}
              toast={toast}
              menuPosition={menuPosition}
              onShare={(fileArg) => {
                const target = typeof fileArg === "object" && fileArg ? fileArg : item;
                handleShare({
                  ...target,
                  id: target.id || item.id,
                  type: "file",
                  filename: target.filename || item.filename || target.name,
                  name: target.name || item.name || target.filename,
                  mimetype: target.mimetype || item.mimetype || target.file_type || item.file_type
                });
              }}
              onRename={handleRenameClick}
              onMove={handleMoveClick}
              onCopy={handleCopyClick}
              onPin={handlePin}
              onToggleFavourite={handleToggleFavourite}
              onToggleShortcut={handleToggleShortcut}
              source={source}
              onSetAlert={onSetAlert}
              onRedact={onRedact}
              onGrantAccess={onGrantAccess}
            />
          ) : (
            <Folder
              id={item.id}
              name={item.name}
              color={item.color || "#FFD700"}
              size={item.folder_size !== undefined && item.folder_size !== null ? item.folder_size : item.size}
              iconOnly
              openMenuId={openMenuId}
              setOpenMenuId={setOpenMenuId}
              sharedId={item.shared_id || item.sharedId}
              onFolderClick={handleFolderClick}
              source={item.shared_id ? "shared" : "myfiles"}
              menuPosition={menuPosition}
              onShare={() => handleShare({ ...item, id: item.id, type: "folder", user_id: item.user_id || item.owner_id })}
              onRename={handleRenameClick}
              onDelete={handleDeleteFolder}
              onFileDrop={onFileDrop}
              isShortcut={item.is_shortcut === 1 || item.is_shortcut === true || item.isShortcut}
              is_shortcut={item.is_shortcut}
              onToggleShortcut={handleToggleShortcut}
              toast={toast}
            />
          )}
        </div>

        <div className="w-full flex flex-col items-center">
          <span
            title={item.name || item.filename}
            className="text-[10px] font-medium text-gray-900 truncate w-full px-1 block mb-0.5"
          >
            {item.name || item.filename}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-[calc(100vh-200px)] overflow-hidden w-full bg-[#F8FAFC]">
      <div className="flex items-center py-1.5 px-6 gap-2 bg-transparent shrink-0 mt-2">
        <input
          type="checkbox"
          checked={isAllSelected}
          onChange={(e) => handleSelectAll(e.target.checked)}
          className="cursor-pointer w-3.5 h-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500 accent-blue-600 bg-white"
        />
        <span className="text-[11px] font-bold text-gray-500 select-none uppercase tracking-wider">
          Select All
        </span>
      </div>

      <div className="flex-1 grid grid-cols-[repeat(auto-fill,minmax(115px,1fr))] gap-3 py-3 px-6 overflow-y-auto content-start">
        {!groupByType || groupByType === "clear" ? (
          displayedItems.map((item) => renderItem(item))
        ) : (
          <div className="w-[96%]">
            {Object.entries(groupedData || {}).map(([groupName, items]) => (
              <div key={groupName} className="mb-4">
                <div className="w-full bg-blue-50/30 text-[#6a8bce] font-medium text-[11.5px] py-1.5 px-3.5 rounded-[8px] border border-blue-50 tracking-wide mb-3 capitalize">
                  {groupName}
                </div>

                <div className="grid grid-cols-[repeat(auto-fill,minmax(115px,1fr))] gap-[14px] py-2.5 px-1.25">
                  {items.length > 0 ? (
                    items.map((item) => renderItem(item))
                  ) : (
                    <p className="text-[#999] text-center col-span-full p-5 text-sm">
                      (No items)
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default FolderGrid;

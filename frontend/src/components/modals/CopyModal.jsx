import React, { useState, useEffect } from "react";
import { FolderPlus, X, Search, SlidersHorizontal, ArrowLeft, ChevronRight, Folder, Info, Copy as CopyIcon } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import ConflictResolverModal from "./ConflictResolverModal";
const CopyModal = ({
  isOpen,
  onClose,
  folders = [],
  fetchDocuments,
  file,
  selectedItems = [],
  handleConfirmCopy,
  targetFolderId,
  setTargetFolderId,
  axiosInstance,
  toast
}) => {
  const getTimeAgo = (dateString) => {
      if (!dateString) return '—';
      try {
          return formatDistanceToNow(new Date(dateString), { addSuffix: true });
      } catch (e) {
          return '—';
      }
  };
  const [internalTargetFolderId, setInternalTargetFolderId] = useState(null);
  const activeTargetFolderId = targetFolderId !== undefined ? targetFolderId : internalTargetFolderId;
  const activeSetTargetFolderId = setTargetFolderId !== undefined ? setTargetFolderId : setInternalTargetFolderId;

  const [searchTerm, setSearchTerm] = useState("");
  const [localFolders, setLocalFolders] = useState(folders || []);
  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [folderPath, setFolderPath] = useState([]);
  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderColor, setFolderColor] = useState("#FFD700"); 
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [pendingConflictData, setPendingConflictData] = useState(null);

  useEffect(() => {
    if (folders && folders.length > 0) {
      setLocalFolders(folders);
    } else if (axiosInstance) {
      const fetchFolders = async () => {
        try {
          const token = localStorage.getItem("token");
          const res = await axiosInstance.get("/api/documents", {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (res.data && Array.isArray(res.data.folders)) {
            setLocalFolders(res.data.folders);
          }
        } catch (err) {
          console.error("Error fetching folders in CopyModal:", err);
        }
      };
      fetchFolders();
    }
  }, [folders, axiosInstance]);

  useEffect(() => {
    if (!isOpen) {
      setSearchTerm("");
      setCurrentFolderId(null);
      setFolderPath([]);
      activeSetTargetFolderId(null);
    }
    return () => {
      setSearchTerm("");
      setCurrentFolderId(null);
      setFolderPath([]);
      activeSetTargetFolderId(null);
    };
  }, [isOpen]);

  console.log("🔥 CopyModal DEBUG START");
  console.log("👉 file:", file);
  console.log("👉 folders:", folders);
  console.log("👉 localFolders:", localFolders);
  console.log("👉 currentFolderId:  ", currentFolderId);

  const sourceFolderId = file?.type === 'folder' ? file?.id : (file?.filename?.includes('.') ? null : file?.id);

  const visibleFolders = (localFolders || [])
  .filter((folder) => folder && folder.name)
  .filter((folder) =>
    folder.name.toLowerCase().includes(searchTerm.toLowerCase())
  )
  .filter((folder) => folder.parent_id === currentFolderId)
  .filter((folder) => {
    // 🚀 NEW: Filter out the folder being copied if it's a folder
    return folder.id !== sourceFolderId;
  });

  const handleOpenFolder = (folder) => {
    setCurrentFolderId(folder.id);
    setFolderPath((prev) => [...prev, { id: folder.id, name: folder.name }]);
    activeSetTargetFolderId(null);
  };

  const handleBreadcrumbClick = (index) => {
    const selected = folderPath[index];
    if (!selected) return;
    setFolderPath(folderPath.slice(0, index + 1));
    setCurrentFolderId(selected.id);
    activeSetTargetFolderId(null);
  };

  const handleGoBack = () => {
    if (folderPath.length === 0) {
      setCurrentFolderId(null);
      activeSetTargetFolderId(null);
      return;
    }
    const updatedPath = [...folderPath];
    updatedPath.pop();
    setFolderPath(updatedPath);
    setCurrentFolderId(
      updatedPath.length > 0 ? updatedPath[updatedPath.length - 1].id : null
    );
    activeSetTargetFolderId(null);
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) {
      toast.info("Please enter a folder name");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      const response = await axiosInstance.post(
        `/api/documents/folders/create`,
        {
          name: newFolderName,
          parentId: currentFolderId || null,
          color: folderColor,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      toast.success("Folder created successfully!");
      await fetchDocuments();
      setNewFolderName("");
      setShowCreateFolder(false);
      setFolderColor("#FFD700");
    } catch (err) {
      console.error("Create folder error:", err);
      toast.error("Failed to create folder.");
    }
  };

  const onCopyHere = async () => {
    const finalTargetId = activeTargetFolderId !== null ? activeTargetFolderId : currentFolderId;
    const isCopyingSelf = file?.id === finalTargetId && (file?.type === 'folder' || !file?.filename?.includes('.'));
    if (isCopyingSelf) {
      toast.info("Cannot copy a folder into itself.");
      return;
    }

    try {
      if (handleConfirmCopy) {
        await handleConfirmCopy(finalTargetId);
        onClose?.();
      } else {
        const isFolder = file.name !== undefined && file.filename === undefined;
        const fileIds = isFolder ? [] : [Number(file.document_id || file.id)];
        const folderIds = isFolder ? [Number(file.id)] : [];

        // Check conflicts
        const conflictRes = await axiosInstance.post(`/api/documents/copy/check-conflicts`, {
          fileIds,
          folderIds,
          targetFolderId: finalTargetId
        });

        if (conflictRes.data && conflictRes.data.hasConflicts) {
          const allConflicts = [
            ...(conflictRes.data.fileConflicts || []),
            ...(conflictRes.data.folderConflicts || [])
          ];
          setPendingConflictData({
            fileIds,
            folderIds,
            targetFolderId: finalTargetId,
            conflicts: allConflicts,
            targetFolderName: localFolders.find(f => Number(f.id) === Number(finalTargetId))?.name || "folder"
          });
          setShowConflictModal(true);
          return;
        }

        const payload = isFolder
          ? { folderIds: [file.id], target_folder_id: finalTargetId }
          : { fileIds: [file.document_id || file.id], target_folder_id: finalTargetId };

        await axiosInstance.post(`/api/documents/copy`, payload);
        toast.success("File copied successfully!");
        await fetchDocuments();
        onClose?.();
      }
    } catch (err) {
      console.error("Copy error (from modal wrapper):", err);
      toast.error("Failed to copy file.");
    }
  };

  if (!isOpen) return null;

  return (
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-[1000] p-3 sm:p-4">
          <div className="bg-white rounded-2xl w-full max-w-[92vw] sm:max-w-[500px] max-h-[88vh] h-full shadow-2xl flex flex-col overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 duration-150">

              {/* Header */}
              <div className="flex items-center justify-between px-3.5 sm:px-4 py-3 border-b border-gray-100 shrink-0 gap-2">
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                      <div className="flex items-center justify-center bg-blue-50 text-[#2962ff] rounded-lg w-7 h-7 sm:w-8 sm:h-8 shrink-0">
                          <CopyIcon size={14} />
                      </div>
                      <div className="flex flex-col min-w-0">
                          <h3 className="text-xs sm:text-[13px] font-bold text-gray-800 leading-tight truncate">Copy to folder</h3>
                          <div className="text-[9px] sm:text-[10px] text-gray-400 flex items-center gap-1 truncate">
                              <span>Copying:</span>
                              <span className="inline-flex items-center gap-0.5 bg-blue-50 text-[#2962ff] rounded px-1.5 py-0.5 text-[9px] sm:text-[10px] font-semibold truncate max-w-[120px] sm:max-w-[160px]">
                                  {file ? (
                                      <span className="truncate">{file.filename || file.name}</span>
                                  ) : selectedItems.length > 0 ? (
                                      <span>{selectedItems.length} items</span>
                                  ) : (
                                      <span>...</span>
                                  )}
                              </span>
                          </div>
                      </div>
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <button
                          onClick={() => setShowCreateFolder(true)}
                          className="flex items-center gap-1 bg-[#2962ff] hover:bg-blue-700 text-white rounded-full px-2.5 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-[11px] font-semibold cursor-pointer transition-colors border-none outline-none shadow-xs"
                      >
                          <FolderPlus size={12} />
                          <span className="hidden sm:inline">Create Folder</span>
                          <span className="sm:hidden">New</span>
                      </button>
                      <button
                          onClick={onClose}
                          className="flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full w-7 h-7 cursor-pointer transition-colors border-none bg-transparent"
                      >
                          <X size={15} />
                      </button>
                  </div>
              </div>

              {/* Create Folder Modal Overlay */}
              {showCreateFolder && (
                  <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-[1010] p-4">
                      <div className="bg-white rounded-2xl w-full max-w-xs p-4 shadow-2xl flex flex-col border border-gray-100">
                          <h3 className="text-[13px] font-bold text-gray-800 mb-3">Create New Folder</h3>

                          <input
                              type="text"
                              value={newFolderName}
                              onChange={(e) => setNewFolderName(e.target.value)}
                              placeholder="Enter folder name"
                              className="w-full bg-gray-50 border border-gray-200 rounded px-2.5 py-1.5 text-[11px] text-gray-700 placeholder-gray-400 focus:outline-none focus:border-[#0078d4] focus:bg-white mb-3"
                          />

                          {/* Folder Color Picker */}
                          <div className="w-full mb-3 text-left">
                              <p className="text-[10px] text-gray-500 font-semibold mb-2">Choose Color:</p>
                              <div className="flex gap-2 flex-wrap">
                                  {['#FFD700', 'rgba(33, 150, 243, 1)', '#4CAF50', '#FF5722', '#9C27B0', '#607D8B'].map((color) => (
                                      <div
                                          key={color}
                                          onClick={() => setFolderColor(color)}
                                          className={`w-5 h-5 rounded-full cursor-pointer transition-all border ${folderColor === color ? 'border-gray-800 scale-110' : 'border-transparent hover:scale-110'
                                              }`}
                                          style={{ backgroundColor: color }}
                                      />
                                  ))}
                              </div>
                          </div>

                          <div className="flex justify-end gap-2 text-[11px] font-semibold">
                              <button
                                  onClick={() => setShowCreateFolder(false)}
                                  className="bg-transparent border border-gray-200 hover:bg-gray-50 text-gray-600 rounded px-3 py-1.5 cursor-pointer"
                              >
                                  Cancel
                              </button>
                              <button
                                  onClick={handleCreateFolder}
                                  className="bg-[#0078d4] hover:bg-blue-700 text-white rounded px-3 py-1.5 cursor-pointer border-none shadow-sm"
                              >
                                  Create
                              </button>
                          </div>
                      </div>
                  </div>
              )}

              {/* Search Bar */}
              <div className="px-4 pt-2.5 pb-2 shrink-0">
                  <div className="relative w-full">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={13} />
                      <input
                          type="text"
                          placeholder="Search folders..."
                          className="w-full bg-[#f8fafc] border border-[#e2e8f0] rounded-full pl-9 pr-8 py-1.5 text-[11px] text-gray-700 placeholder-gray-400 focus:outline-none focus:border-[#cbd5e1] focus:bg-white transition-colors shadow-sm"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                      />
                      <SlidersHorizontal className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={13} />
                  </div>
              </div>

              {/* Breadcrumbs / Path */}
              <div className="px-3.5 sm:px-4 pb-2 flex items-center gap-1 text-[11px] text-gray-400 font-medium select-none shrink-0 overflow-x-auto whitespace-nowrap py-1">
                  {folderPath.length > 0 && (
                      <button
                          onClick={handleGoBack}
                          className="flex items-center gap-0.5 bg-transparent border border-gray-200 rounded px-1.5 py-0.5 text-gray-500 hover:bg-gray-50 transition-colors mr-1 cursor-pointer font-semibold text-[10px] shrink-0"
                      >
                          <ArrowLeft size={10} />
                          Back
                      </button>
                  )}

                  <span
                      onClick={() => {
                          setCurrentFolderId(null);
                          setFolderPath([]);
                          activeSetTargetFolderId(null);
                      }}
                      className={`cursor-pointer hover:text-[#2962ff] shrink-0 ${folderPath.length === 0 ? 'text-gray-700 font-semibold' : 'text-[#2962ff]'
                          }`}
                  >
                      My Folders
                  </span>
                  {folderPath.map((f, i) => (
                      <span key={f.id} className="flex items-center gap-1 shrink-0">
                          <ChevronRight size={10} className="text-gray-300 shrink-0" />
                          <span
                              onClick={() => {
                                  setFolderPath(folderPath.slice(0, i + 1));
                                  setCurrentFolderId(f.id);
                                  activeSetTargetFolderId(null);
                              }}
                              className={`cursor-pointer hover:text-[#2962ff] max-w-[90px] sm:max-w-[130px] truncate inline-block align-bottom ${i === folderPath.length - 1 ? 'text-gray-700 font-semibold' : 'text-[#2962ff]'
                                  }`}
                              title={f.name}
                          >
                              {f.name}
                          </span>
                      </span>
                  ))}
              </div>

              {/* Table */}
              <div className="flex-1 overflow-y-auto min-h-0 mx-3.5 sm:mx-4 mb-2 border border-gray-100 rounded bg-white">
                  <table className="w-full border-collapse text-left text-[11px]">
                      <thead>
                          <tr className="bg-gray-50/80 sticky top-0 border-b border-gray-100 text-[9px] text-[#64748b] font-bold uppercase tracking-wider select-none z-10">
                              <th className="px-3 py-2 w-[65%] lg:w-[50%]">Name</th>
                              <th className="px-3 py-2 w-[35%] lg:w-[25%]">Modified</th>
                              <th className="px-3 py-2 hidden lg:table-cell lg:w-[25%]">Modified By</th>
                          </tr>
                      </thead>
                      <tbody>
                          {visibleFolders.length === 0 ? (
                              <tr>
                                  <td colSpan="3" className="text-center py-8 text-gray-400 text-[11px] font-medium">
                                      No folders found
                                  </td>
                              </tr>
                          ) : (
                              visibleFolders.map((folder) => (
                                  <tr
                                      key={folder.id}
                                      onDoubleClick={() => handleOpenFolder(folder)}
                                      onClick={() => activeSetTargetFolderId(folder.id)}
                                      className={`hover:bg-blue-50/80 border-b border-gray-50 transition-colors cursor-pointer ${activeTargetFolderId === folder.id ? 'bg-blue-50' : ''
                                          }`}
                                  >
                                      <td className="px-3 py-2">
                                          <div className="flex items-center gap-2 sm:gap-2.5 text-gray-700 font-medium min-w-0">
                                              <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-amber-50 border border-amber-100 flex items-center justify-center shrink-0 shadow-xs">
                                                  <Folder size={12} className="shrink-0" style={{ color: folder.color || '#eab308', fill: folder.color || '#eab308' }} />
                                              </div>
                                              <span className="truncate max-w-[130px] sm:max-w-[180px]">{folder.name}</span>
                                          </div>
                                      </td>
                                      <td className="px-3 py-2 text-gray-400 font-normal whitespace-nowrap text-[10px] sm:text-[11px]">
                                          {getTimeAgo(folder.modifiedAt || folder.updated_at || folder.created_at)}
                                      </td>
                                      <td className="px-3 py-2 text-gray-400 font-normal hidden lg:table-cell whitespace-nowrap">
                                          {folder.modifiedBy || '—'}
                                      </td>
                                  </tr>
                              ))
                          )}
                      </tbody>
                  </table>
              </div>

              {/* Footer */}
              <div className="px-3.5 sm:px-4 py-2.5 border-t border-gray-100 flex items-center justify-between gap-2 bg-white shrink-0">
                  <div className="flex items-center gap-1.5 text-[10px] text-gray-500 font-medium min-w-0">
                      <div className="flex items-center justify-center text-[#2962ff] bg-blue-50 rounded-full w-4 h-4 shrink-0">
                          <Info size={10} />
                      </div>
                      <span className="hidden sm:inline truncate">Select destination folder, then click Copy Here</span>
                      <span className="sm:hidden text-[9.5px] truncate">Select folder</span>
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <button
                          onClick={onClose}
                          className="bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-full px-3 sm:px-4 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors shadow-xs whitespace-nowrap"
                      >
                          Cancel
                      </button>
                      <button
                          onClick={onCopyHere}
                          className="bg-[#2962ff] hover:bg-blue-700 text-white rounded-full px-3.5 sm:px-4 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1.5 border-none outline-none shadow-xs whitespace-nowrap"
                      >
                          <CopyIcon size={12} />
                          Copy Here
                      </button>
                  </div>
              </div>

          </div>

          {showConflictModal && pendingConflictData && (
              <ConflictResolverModal
                  isOpen={showConflictModal}
                  onClose={() => {
                      setShowConflictModal(false);
                      setPendingConflictData(null);
                  }}
                  conflicts={pendingConflictData.conflicts}
                  targetFolderName={pendingConflictData.targetFolderName}
                  onResolve={async (resolutions) => {
                      try {
                          const payload = {
                              fileIds: pendingConflictData.fileIds,
                              folderIds: pendingConflictData.folderIds,
                              target_folder_id: pendingConflictData.targetFolderId,
                              resolutions
                          };
                          const response = await axiosInstance.post(`/api/documents/copy`, payload);
                          const { copiedDocuments = 0, copiedFolders = 0, skippedDocuments = 0, skippedFolders = 0, replacedDocuments = 0 } = response.data || {};
                          const details = [];
                          if (copiedDocuments > 0 || copiedFolders > 0) details.push(`${copiedDocuments + copiedFolders} copied`);
                          if (replacedDocuments > 0) details.push(`${replacedDocuments} replaced`);
                          if (skippedDocuments > 0 || skippedFolders > 0) details.push(`${skippedDocuments + skippedFolders} skipped`);
                          const msg = details.length > 0 ? `Paste completed: ${details.join(", ")}.` : "Copy completed!";
                          toast.success(msg);
                          setShowConflictModal(false);
                          setPendingConflictData(null);
                          onClose?.();
                          await fetchDocuments();
                      } catch (err) {
                          console.error("Resolve copy error:", err);
                          toast.error(err.response?.data?.error || err.response?.data?.message || "Failed to copy file.");
                          setShowConflictModal(false);
                          setPendingConflictData(null);
                      }
                  }}
              />
          )}
      </div>
  );
};

export default CopyModal;

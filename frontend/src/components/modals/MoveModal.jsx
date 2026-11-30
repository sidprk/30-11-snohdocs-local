// MoveModal.jsx
import React, { useState, useEffect } from 'react';
import {
    FolderSymlink,
    Search,
    FolderPlus,
    X,
    ChevronRight,
    Info,
    ArrowLeft,
    Folder,
    SlidersHorizontal
} from 'lucide-react';
import { showUndoToast } from '../../utils/undoToast';

const MoveModal = ({
    isOpen,
    onClose,
    folders,
    file,             // Added
    selectedItems = [], // Added
    handleConfirmMove,
    targetFolderId,
    setTargetFolderId,
    fetchDocuments,
    axiosInstance,
    toast
}) => {
    const [internalTargetFolderId, setInternalTargetFolderId] = useState(null);
    const activeTargetFolderId = targetFolderId !== undefined ? targetFolderId : internalTargetFolderId;
    const activeSetTargetFolderId = setTargetFolderId !== undefined ? setTargetFolderId : setInternalTargetFolderId;

    const [searchTerm, setSearchTerm] = useState('');
    const [showCreateFolder, setShowCreateFolder] = useState(false);
    const [newFolderName, setNewFolderName] = useState("");
    const [localFolders, setLocalFolders] = useState(folders || []);
    const [folderColor, setFolderColor] = useState('#FFD700'); // default yellow
    const [folderPath, setFolderPath] = useState([]);
    const [currentFolderId, setCurrentFolderId] = useState(null);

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
                    console.error("Error fetching folders in MoveModal:", err);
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
            setShowCreateFolder(false);
            activeSetTargetFolderId(null);
        }
        return () => {
            setSearchTerm("");
            setCurrentFolderId(null);
            setFolderPath([]);
            activeSetTargetFolderId(null);
        };
    }, [isOpen]);

    if (!isOpen) {
        return null;
    }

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
            console.log("Folder created:", response.data);
            fetchDocuments();
            setNewFolderName("");
            setShowCreateFolder(false);
            setFolderColor("#FFD700");
        } catch (err) {
            console.error("Create folder error:", err);
            toast.error("Failed to create folder.");
        }
    };

    const getTimeAgo = (timestamp) => {
        if (!timestamp) return '—';
        const now = new Date();
        const modified = new Date(timestamp);
        const diffMs = now - modified;
        const diffSec = Math.floor(diffMs / 1000);
        const diffMin = Math.floor(diffSec / 60);
        const diffHr = Math.floor(diffMin / 60);
        const diffDay = Math.floor(diffHr / 24);

        if (diffSec < 60) return 'Last few sec';
        if (diffMin < 60) return `${diffMin} min ago`;
        if (diffHr < 24) return `${diffHr} hr ago`;
        return `${diffDay} d ago`;
    };

    const visibleFolders = localFolders
        .filter(f => f.parent_id === currentFolderId)
        .filter((folder) => {
            const isSourceFolder = file?.id === folder.id && (file?.type === 'folder' || !file?.filename?.includes('.'));
            const isSelectedItem = selectedItems?.some(item => item.type === 'folder' && Number(item.id) === Number(folder.id));
            return !isSourceFolder && !isSelectedItem;
        })
        .filter(folder => folder && folder.name && folder.name.toLowerCase().includes(searchTerm.toLowerCase()));

    const handleOpenFolder = (folder) => {
        setCurrentFolderId(folder.id);
        setFolderPath(prev => [...prev, { id: folder.id, name: folder.name }]);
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
        setCurrentFolderId(updatedPath.length > 0 ? updatedPath[updatedPath.length - 1].id : null);
        activeSetTargetFolderId(null);
    };

    const onMoveHere = async () => {
        const finalTargetId = activeTargetFolderId !== null ? activeTargetFolderId : currentFolderId;
        const isMovingSelf = file?.id === finalTargetId && (file?.type === 'folder' || !file?.filename?.includes('.'));
        const isSelectedItemSelf = selectedItems?.some(item => item.type === 'folder' && Number(item.id) === Number(finalTargetId));
        if (isMovingSelf || isSelectedItemSelf) {
            toast.info("Cannot move a folder into itself.");
            return;
        }

        try {
            if (handleConfirmMove) {
                await handleConfirmMove(finalTargetId);
            } else {
                const token = localStorage.getItem("token");
                const isFolder = file.name !== undefined && file.filename === undefined;
                const fileId = file.document_id || file.id;
                const fileName = file.filename || file.name || "Item";
                const sourceFolderId = file.folder_id !== undefined ? file.folder_id : (file.parent_id !== undefined ? file.parent_id : null);
                const payload = isFolder
                    ? { folderId: file.id, targetFolderId: finalTargetId }
                    : { documentId: fileId, targetFolderId: finalTargetId };

                await axiosInstance.post(
                    `/api/documents/move`,
                    payload,
                    { headers: { Authorization: `Bearer ${token}` } }
                );

                const destFolderObj = localFolders.find((f) => Number(f.id) === Number(finalTargetId));
                const targetFolderName = finalTargetId === null ? "Home" : (destFolderObj?.name || "Folder");

                await fetchDocuments();

                showUndoToast({
                    title: isFolder ? "Folder Moved" : "File Moved",
                    message: `${isFolder ? "Folder" : "File"} '${fileName}' moved to ${targetFolderName}`,
                    actionType: "move",
                    onUndo: async () => {
                        const moveToken = localStorage.getItem("token");
                        const undoPayload = isFolder
                            ? { folderId: file.id, targetFolderId: sourceFolderId || null }
                            : { documentId: fileId, targetFolderId: sourceFolderId || null };
                        await axiosInstance.post(`/api/documents/move`, undoPayload, {
                            headers: { Authorization: `Bearer ${moveToken}` }
                        });
                        await fetchDocuments();
                        toast.success(`Action undone: '${fileName}' moved back`);
                    },
                });
            }
            onClose?.();
        } catch (err) {
            console.error("Move error:", err);
            toast.error("Failed to move file.");
        }
    };

    return (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-[1000] p-3 sm:p-4">
            <div className="bg-white rounded-2xl w-full max-w-[92vw] sm:max-w-[500px] max-h-[88vh] h-full shadow-2xl flex flex-col overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 duration-150">

                {/* Header */}
                <div className="flex items-center justify-between px-3.5 sm:px-4 py-3 border-b border-gray-100 shrink-0 gap-2">
                    <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                        <div className="flex items-center justify-center bg-blue-50 text-[#2962ff] rounded-lg w-7 h-7 sm:w-8 sm:h-8 shrink-0">
                            <FolderSymlink size={14} />
                        </div>
                        <div className="flex flex-col min-w-0">
                            <h3 className="text-xs sm:text-[13px] font-bold text-gray-800 leading-tight truncate">Move to folder</h3>
                            <div className="text-[9px] sm:text-[10px] text-gray-400 flex items-center gap-1 truncate">
                                <span>Moving:</span>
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
                                    {['#FFD700', '#2196F3', '#4CAF50', '#FF5722', '#9C27B0', '#607D8B'].map((color) => (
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
                        <span className="hidden sm:inline truncate">Select destination folder, then click Move Here</span>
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
                            onClick={onMoveHere}
                            className="bg-[#2962ff] hover:bg-blue-700 text-white rounded-full px-3.5 sm:px-4 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors flex items-center gap-1.5 border-none outline-none shadow-xs whitespace-nowrap"
                        >
                            <FolderSymlink size={12} />
                            Move Here
                        </button>
                    </div>
                </div>

            </div>
        </div>
    );
};

export default MoveModal;
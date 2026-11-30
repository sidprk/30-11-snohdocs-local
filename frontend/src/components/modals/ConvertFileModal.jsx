// ConvertFileModal.jsx
import React, { useState, useEffect } from 'react';
import { FiFolder, FiFile, FiChevronRight, FiChevronDown, FiSearch, FiX } from 'react-icons/fi';
// import axiosInstance from '../auth/axiosInstance';

const ConvertFileModal = ({ file, conversionType, axiosInstance, onClose, onSuccess,toast }) => {
    const [folders, setFolders] = useState([]);
    const [selectedFolder, setSelectedFolder] = useState(null);
    const [expandedFolders, setExpandedFolders] = useState({});
    const [loading, setLoading] = useState(false);
    const [saveInSameLocation, setSaveInSameLocation] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    // Fetch user's folder structure
    useEffect(() => {
        fetchFolders();
    }, []);

    const fetchFolders = async () => {
        try {
            const token = localStorage.getItem('token');
            const response = await axiosInstance.get('/api/documents/folders', {
                headers: { Authorization: `Bearer ${token}` },
            });
            setFolders(response.data);
        } catch (error) {
            console.error('Error fetching folders:', error);
            toast.error('Failed to load folders');
        }
    };

    const toggleFolder = (folderId) => {
        setExpandedFolders(prev => ({
            ...prev,
            [folderId]: !prev[folderId]
        }));
    };

    const getSubfolders = (parentId) => {
        return folders.filter(folder => folder.parent_id === parentId);
    };

    const renderFolderTree = (parentId = null, level = 0) => {
        const subfolders = getSubfolders(parentId);

        return subfolders.map(folder => (
            <div key={folder.id} style={{ marginLeft: level > 0 ? '12px' : '0px' }}>
                <div
                    className={`flex items-center p-1.5 rounded-md cursor-pointer transition-colors duration-150 mb-1 text-xs border-l-2 ${
                        selectedFolder === folder.id
                            ? 'bg-blue-50 text-blue-600 font-semibold border-blue-600'
                            : 'hover:bg-slate-100 text-slate-600 border-transparent'
                    }`}
                    onClick={() => setSelectedFolder(folder.id)}
                    onDoubleClick={() => toggleFolder(folder.id)}
                >
                    {getSubfolders(folder.id).length > 0 ? (
                        expandedFolders[folder.id] ? (
                            <FiChevronDown size={12} className="mr-1.5 text-slate-400 shrink-0" />
                        ) : (
                            <FiChevronRight size={12} className="mr-1.5 text-slate-400 shrink-0" />
                        )
                    ) : (
                        <div className="w-3 mr-1.5 shrink-0"></div>
                    )}
                    <FiFolder size={14} className={`mr-1.5 shrink-0 ${selectedFolder === folder.id ? 'text-amber-500' : 'text-amber-400'}`} />
                    <span className="truncate">{folder.name}</span>
                </div>
                {expandedFolders[folder.id] && renderFolderTree(folder.id, level + 1)}
            </div>
        ));
    };

    const fetchDocuments = async () => {
        try {
            const token = localStorage.getItem("token");
            const response = await axiosInstance.get(`/api/documents`);

            // const fetchedFiles = response.data.files 

        } catch (error) {
            console.error("Error fetching documents:", error);
        }
    };
    // const handleConvert = async () => {
    // try {
    //     setLoading(true);
    //     const token = localStorage.getItem('token');

    //     const payload = {
    //     documentId: file.id,
    //     conversionType,
    //     saveInSameLocation,
    //     targetFolderId: saveInSameLocation ? null : selectedFolder,
    //     };

    //     await axiosInstance.post('/api/documents/convert', payload, {
    //     headers: { Authorization: `Bearer ${token}` },
    //     });

    //     toast.success('File converted successfully');
        

    //     // ✅ GLOBAL REFRESH TRIGGER (CRITICAL LINE)
    //     window.dispatchEvent(new Event("documentsUpdated"));

    //     if (typeof onSuccess === 'function') {
    //     onSuccess();
    //     }

    //     onClose();
    // } catch (error) {
    //     console.error('Conversion error:', error);
    //     toast.error(error.response?.data?.message || 'Conversion failed');
    // } finally {
    //     setLoading(false);
    // }
    // };


const handleConvert = async () => {
  try {
    setLoading(true);
    const token = localStorage.getItem('token');

    const payload = {
      documentId: file.id,
      conversionType,
      saveInSameLocation,
      targetFolderId: saveInSameLocation ? null : selectedFolder,
    };

    await axiosInstance.post('/api/documents/convert', payload, {
      headers: { Authorization: `Bearer ${token}` },
    });

    // ✅ FIRST: refresh documents properly
    if (typeof onSuccess === 'function') {
      await onSuccess();   // 🔥 VERY IMPORTANT
    }

    // ✅ THEN close modal
    onClose();

    // ✅ toast last
    toast.success('File converted successfully');

    // optional global event
    window.dispatchEvent(new Event("documentsUpdated"));

  } catch (err) {
  console.error('Conversion error:', err);
  toast.error(err.response?.data?.message || 'Conversion failed');
} finally {
        setLoading(false);
    }
};

    const getConversionInfo = () => {

        if (!file || !file.filename) {
            return { from: '', to: '', description: '' };
        }

        const baseName = file.filename.replace(/\.[^/.]+$/, "");

        if (conversionType === "pdf") {
            return {
                from: file.filename,
                to: `${baseName}.pdf`,
                description: "Convert to PDF format"
            };
        }

        if (conversionType === "excel") {
            return {
                from: file.filename,
                to: `${baseName}.xlsx`,
                description: "Convert to Excel format"
            };
        }

        if (conversionType === "word") {
            return {
                from: file.filename,
                to: `${baseName}.docx`,
                description: "Convert to Word format"
            };
        }

        return {
            from: file.filename,
            to: `${baseName}.${conversionType}`,
            description: `Convert to ${conversionType}`
        };
    };

    const getFolderPathName = (folder) => {
        const path = [];
        let current = folder;
        while (current) {
            path.unshift(current.name);
            current = folders.find(f => f.id === current.parent_id);
        }
        return ['Root', ...path].join(' / ');
    };

    const filteredFolders = folders.filter(folder =>
        folder.name.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const conversionInfo = getConversionInfo();

    return (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex justify-center items-center z-[9999] transition-opacity duration-300 p-3 sm:p-4">
            <div className="bg-white rounded-2xl shadow-xl border border-slate-100 p-4 sm:p-5 w-full max-w-[92vw] sm:max-w-sm max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                <h3 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-1.5 shrink-0">
                    <FiFile className="text-blue-500 shrink-0" size={14} />
                    Convert File
                </h3>

                {/* Conversion Info */}
                <div className="mb-4 p-3 bg-slate-50 border border-slate-100 rounded-lg text-xs space-y-1.5 shrink-0">
                    <div className="flex justify-between items-center gap-4">
                        <span className="font-semibold text-slate-500 shrink-0">Source:</span>
                        <span className="text-slate-700 truncate" title={conversionInfo.from}>{conversionInfo.from}</span>
                    </div>
                    <div className="flex justify-between items-center gap-4">
                        <span className="font-semibold text-slate-500 shrink-0">Target:</span>
                        <span className="text-blue-600 font-semibold truncate" title={conversionInfo.to}>{conversionInfo.to}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 italic pt-1 border-t border-slate-200/60">
                        {conversionInfo.description}
                    </div>
                </div>

                {/* Save Location Options */}
                <div className="space-y-3 mb-4 shrink-0">
                    <label className="flex items-start gap-2.5 cursor-pointer group">
                        <input
                            type="radio"
                            checked={saveInSameLocation}
                            onChange={() => setSaveInSameLocation(true)}
                            className="mt-0.5 w-3.5 h-3.5 text-blue-600 focus:ring-blue-500 border-slate-300"
                        />
                        <div>
                            <div className="text-xs font-semibold text-slate-700 group-hover:text-blue-600 transition-colors">Save in same location</div>
                            <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                                Converted file will be saved in the same folder as original
                            </div>
                        </div>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer group">
                        <input
                            type="radio"
                            checked={!saveInSameLocation}
                            onChange={() => setSaveInSameLocation(false)}
                            className="mt-0.5 w-3.5 h-3.5 text-blue-600 focus:ring-blue-500 border-slate-300"
                        />
                        <div>
                            <div className="text-xs font-semibold text-slate-700 group-hover:text-blue-600 transition-colors">Choose different location</div>
                            <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                                Select a folder to save the converted file
                            </div>
                        </div>
                    </label>
                </div>

                {/* Folder Browser */}
                {!saveInSameLocation && (
                    <div className="mb-4 flex flex-col min-h-0 flex-1">
                        <div className="text-xs font-semibold text-slate-700 mb-1.5 shrink-0">Select Folder:</div>
                        
                        {/* Folder Search Bar */}
                        <div className="relative mb-2 shrink-0">
                            <FiSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
                            <input
                                type="text"
                                placeholder="Search folders..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-8 pr-7 py-1 text-xs bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-colors"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                                >
                                    <FiX size={12} />
                                </button>
                            )}
                        </div>

                        <div className="border border-slate-200 rounded-lg p-2 max-h-[160px] overflow-y-auto bg-slate-50/50 min-h-[100px] flex-1">
                            {searchQuery.trim() === '' ? (
                                <>
                                    {/* Root Option */}
                                    <div
                                        className={`flex items-center p-1.5 rounded-md cursor-pointer transition-colors duration-150 mb-1 text-xs border-l-2 ${
                                            selectedFolder === null
                                                ? 'bg-blue-50 text-blue-600 font-semibold border-blue-600'
                                                : 'hover:bg-slate-100 text-slate-600 border-transparent'
                                        }`}
                                        onClick={() => setSelectedFolder(null)}
                                    >
                                        <FiFolder size={14} className={`mr-1.5 shrink-0 ${selectedFolder === null ? 'text-blue-500' : 'text-slate-400'}`} />
                                        <span className="font-medium">Root (My Files)</span>
                                    </div>

                                    {/* Folder Tree */}
                                    <div className="space-y-0.5">
                                        {renderFolderTree()}
                                    </div>
                                </>
                            ) : (
                                <div className="space-y-0.5">
                                    {filteredFolders.length > 0 ? (
                                        filteredFolders.map(folder => (
                                            <div
                                                key={folder.id}
                                                className={`flex flex-col p-1.5 rounded-md cursor-pointer transition-colors duration-150 mb-1 text-xs border-l-2 ${
                                                    selectedFolder === folder.id
                                                        ? 'bg-blue-50 text-blue-600 font-semibold border-blue-600'
                                                        : 'hover:bg-slate-100 border-transparent'
                                                }`}
                                                onClick={() => setSelectedFolder(folder.id)}
                                            >
                                                <div className="flex items-center">
                                                    <FiFolder size={14} className={`mr-1.5 shrink-0 ${selectedFolder === folder.id ? 'text-amber-500' : 'text-amber-400'}`} />
                                                    <span className="font-semibold truncate text-slate-700">{folder.name}</span>
                                                </div>
                                                <span className="text-[10px] text-slate-400 pl-5 truncate block">
                                                    {getFolderPathName(folder)}
                                                </span>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="text-xs text-slate-400 text-center py-4">
                                            No folders found matching "{searchQuery}"
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        {selectedFolder !== null && (
                            <div className="text-[11px] text-blue-600 font-medium mt-1.5 flex items-center gap-1 shrink-0">
                                <span className="text-slate-400 font-normal">Selected:</span>
                                <span className="underline">{folders.find(f => f.id === selectedFolder)?.name || 'Root'}</span>
                            </div>
                        )}
                    </div>
                )}

                {/* Action Buttons */}
                <div className="flex justify-end gap-2 mt-auto pt-3 border-t border-slate-100 shrink-0">
                    <button
                        onClick={onClose}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors duration-150"
                        disabled={loading}
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleConvert}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed rounded-md shadow-sm transition-colors duration-150 flex items-center gap-1.5"
                        disabled={loading || (!saveInSameLocation && selectedFolder === null)}
                    >
                        {loading ? 'Converting...' : 'Convert & Save'}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ConvertFileModal;
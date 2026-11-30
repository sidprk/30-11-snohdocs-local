import React, { useEffect, useState, useRef } from "react";
import ReactDOM from "react-dom";
import {
  FileText,
  FileSpreadsheet,
  Presentation,
  Image as ImageIcon,
  MoreHorizontal,
  ArrowUpDown,
  SlidersHorizontal,
  ChevronDown,
  List,
  Grid,
  Search,
  ChevronLeft,
  ChevronRight,
  User,
  Layers,
  Calendar,
  BarChart2,
  Check,
  ArrowUp,
  ArrowDown,
  FolderSymlink,
  Copy,
  Share2,
  Download,
  Trash2,
  X,
  File as FileIcon
} from "lucide-react";
import CreateDocument from "../CreateDocument";

const CsvSvgIcon = ({ size = 14, opacity = 1 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ opacity }}>
    <rect x="2" y="2" width="24" height="24" rx="4" fill="#D1FAE5" stroke="#10B981" strokeWidth="1.5"/>
    <text x="14" y="18" fontSize="8.5" fontWeight="900" fill="#047857" textAnchor="middle" fontFamily="system-ui, sans-serif">CSV</text>
  </svg>
);

const JsonSvgIcon = ({ size = 14, opacity = 1 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ opacity }}>
    <rect x="2" y="2" width="24" height="24" rx="4" fill="#FEF08A" stroke="#EAB308" strokeWidth="1.5"/>
    <text x="14" y="18" fontSize="8.5" fontWeight="900" fill="#A16207" textAnchor="middle" fontFamily="system-ui, sans-serif">JSON</text>
  </svg>
);

const FolderHead = ({
  files,
  historyIndex,
  history,
  handleHistoryBack,
  handleHistoryForward,
  folderPath,
  previewingFile,
  goHome,
  handleBreadcrumbClick,
  setShowCreateFolder,
  setViewMode,
  viewMode = "list",
  showGroupByMenu,
  setShowGroupByMenu,
  groupByMenuRef,
  selectedDocType,
  setSelectedDocType,
  fileTypes,
  sortOrder,
  setSortOrder,
  sortField = "name",
  setSortField,
  groupByType,
  setGroupByType,
  setSelectedGroupLabel,
  searchQuery,
  setSearchQuery,
  isFav,
  currentFolderId,
  axiosInstance,
  useUpload,
  API_URL,
  toast,
  selectedCount = 0,
  bulkSelectedCount = 0,
  handleSelectAll,
  handleMultipleMove,
  handleMultipleCopy,
  handleMultipleShare,
  handleMultipleDownload,
  handleMultipleDelete,
  handleDeselectAll,
  onDetailsToggle,
  onOpenColumnModal,
}) => {
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [tempSelectedTypes, setTempSelectedTypes] = useState(["All"]);
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0 });
  const [sortPos, setSortPos] = useState({ top: 0, left: 0 });
  const [groupByPos, setGroupByPos] = useState({ top: 0, left: 0 });
  
  const sortMenuRef = useRef(null);
  const sortButtonRef = useRef(null);
  const sortPortalRef = useRef(null);

  const groupByButtonRef = useRef(null);
  const groupByPortalRef = useRef(null);

  const moreMenuRef = useRef(null);
  const moreButtonRef = useRef(null);
  const portalRef = useRef(null);

  const groupOptions = [
    { key: "name", label: "Name", icon: User },
    { key: "type", label: "File Type", icon: Layers },
    { key: "date", label: "Date Modified", icon: Calendar },
    { key: "size", label: "Size", icon: BarChart2 },
  ];

  const getVisibleTypes = () => {
    const activeTypes = (Array.isArray(selectedDocType) ? selectedDocType : [selectedDocType])
      .map(t => t.toLowerCase())
      .filter(t => t !== "all" && t !== "all types");

    const visible = [...activeTypes];

    for (const t of derivedFileTypes) {
      if (visible.length >= 2) break;
      const lowerT = t.toLowerCase();
      if (!visible.includes(lowerT)) {
        visible.push(lowerT);
      }
    }

    return visible.slice(0, 2);
  };

  // Hidden types = all derived types NOT in the visible pills
  const getHiddenTypes = () => {
    const visible = getVisibleTypes();
    return derivedFileTypes.filter(t => !visible.includes(t.toLowerCase()));
  };

  useEffect(() => {
    const handleClickOutside = (e) => {
      const clickedInsideSortBtn = sortButtonRef.current?.contains(e.target);
      const clickedInsideSortPortal = sortPortalRef.current?.contains(e.target);
      if (!clickedInsideSortBtn && !clickedInsideSortPortal) {
        setShowSortMenu(false);
      }

      const clickedInsideGroupByBtn = groupByButtonRef.current?.contains(e.target);
      const clickedInsideGroupByPortal = groupByPortalRef.current?.contains(e.target);
      if (!clickedInsideGroupByBtn && !clickedInsideGroupByPortal) {
        setShowGroupByMenu(false);
      }

      // For the portal-based popover: close if click is outside both the button and the portal content
      const clickedInsideButton = moreButtonRef.current?.contains(e.target);
      const clickedInsidePortal = portalRef.current?.contains(e.target);
      if (!clickedInsideButton && !clickedInsidePortal) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [setShowGroupByMenu]);

  const getIconForType = (type, isActive) => {
    if (type === "All") return null;
    switch (type.toLowerCase()) {
      case "pdf":
        return <FileText size={14} className={isActive ? "text-white" : "text-red-500"} />;
      case "word":
        return <FileText size={14} className={isActive ? "text-white" : "text-blue-500"} />;
      case "excel":
        return <FileSpreadsheet size={14} className={isActive ? "text-white" : "text-green-600"} />;
      case "csv":
        return <CsvSvgIcon size={14} opacity={isActive ? 1 : 0.8} />;
      case "ppt":
        return <Presentation size={14} className={isActive ? "text-white" : "text-orange-500"} />;
      case "image":
        return <ImageIcon size={14} className={isActive ? "text-white" : "text-blue-500"} />;
      case "text":
        return <FileText size={14} className={isActive ? "text-white" : "text-slate-500"} />;
      case "json":
        return <JsonSvgIcon size={14} opacity={isActive ? 1 : 0.8} />;
      default:
        return <MoreHorizontal size={14} className={isActive ? "text-white" : "text-gray-500"} />;
    }
  };

  const getFileExtension = (filename = "") => {
    if (!filename.includes(".")) return "";
    return filename.split(".").pop().toLowerCase();
  };

  const getNormalizedTypeForFile = (f) => {
    if (!f) return "other";
    const filename = (f.filename || "").toLowerCase();
    const mt = (f.mimetype || "").toLowerCase();
    const ext = filename.includes(".") ? filename.split(".").pop() : "";

    const isPdf = mt.includes("pdf") || ext === "pdf";
    const isWord = mt.includes("word") || ext.match(/^(doc|docx)$/);
    const isCsv = mt.includes("csv") || ext === "csv";
    const isExcel = (mt.includes("excel") || mt.includes("spreadsheet") || ext.match(/^(xls|xlsx)$/)) && !isCsv;
    const isPpt = mt.includes("powerpoint") || mt.includes("presentation") || ext.match(/^(ppt|pptx)$/);
    const isImage = mt.includes("image") || ext.match(/^(jpg|jpeg|png|gif|webp|bmp|svg|tiff)$/);
    const isText = ext.match(/^(txt|log|md)$/);
    const isJson = mt.includes("json") || ext === "json";

    if (isPdf) return "pdf";
    if (isWord) return "word";
    if (isCsv) return "csv";
    if (isExcel) return "excel";
    if (isPpt) return "ppt";
    if (isImage) return "image";
    if (isText) return "text";
    if (isJson) return "json";

    const ft = (f.file_type || "").toLowerCase();
    if (["pdf", "word", "excel", "csv", "ppt", "image", "text", "json", "other"].includes(ft)) {
      return ft;
    }

    return "other";
  };

  const currentFiles = isFav
    ? files
    : (currentFolderId
      ? files.filter((f) => Number(f.folder_id) === Number(currentFolderId))
      : files.filter((f) => !f.folder_id || f.folder_id === null));

  const derivedFileTypes = Array.from(
    new Set(
      (currentFiles || []).map((f) => getNormalizedTypeForFile(f))
    )
  ).filter(t => ["pdf", "word", "excel", "csv", "ppt", "image", "text", "json", "other"].includes(t));

  return (
    <div>
      {bulkSelectedCount > 0 ? (
        <div className="flex items-center justify-between bg-[#eff4fa] rounded-[8px] px-3 sm:px-4 shadow-[0_2px_4px_rgba(0,0,0,0.05)] border border-blue-100 min-h-[38px] sm:h-[38px] w-full mb-3 mt-[-4px] py-1 sm:py-0 gap-2 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="bg-[#2962ff] text-white rounded-[4px] flex items-center justify-center w-[18px] h-[18px] shadow-sm">
              <Check size={12} strokeWidth={3} />
            </div>
            <span className="font-bold text-[12px] text-[#202124]">
              {bulkSelectedCount} {bulkSelectedCount === 1 ? "item" : "items"} selected
            </span>
            <span className="text-gray-300 mx-0.5">•</span>
            <button onClick={(e) => handleSelectAll(true)} className="text-[#2962ff] hover:text-blue-800 text-[12px] font-medium bg-transparent border-none cursor-pointer">
              Select all
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-0.5 max-w-full">
            <button onClick={handleMultipleMove} className="flex items-center gap-1 cursor-pointer bg-white border border-gray-200 rounded-full px-2.5 py-0.5 text-[#3c4043] text-[11.5px] font-medium hover:bg-gray-50 shadow-sm transition-all shrink-0" title="Move selected items">
              <FolderSymlink size={13} className="text-gray-500" />
              <span>Move</span>
            </button>
            <button onClick={handleMultipleCopy} className="flex items-center gap-1 cursor-pointer bg-white border border-gray-200 rounded-full px-2.5 py-0.5 text-[#3c4043] text-[11.5px] font-medium hover:bg-gray-50 shadow-sm transition-all shrink-0" title="Copy selected items">
              <Copy size={13} className="text-gray-500" />
              <span>Copy</span>
            </button>
            <button onClick={handleMultipleShare} className="flex items-center gap-1 cursor-pointer bg-white border border-gray-200 rounded-full px-2.5 py-0.5 text-[#3c4043] text-[11.5px] font-medium hover:bg-gray-50 shadow-sm transition-all shrink-0" title="Share selected items">
              <Share2 size={13} className="text-gray-500" />
              <span>Share</span>
            </button>
            <button onClick={handleMultipleDownload} className="flex items-center gap-1 cursor-pointer bg-white border border-gray-200 rounded-full px-2.5 py-0.5 text-[#3c4043] text-[11.5px] font-medium hover:bg-gray-50 shadow-sm transition-all shrink-0" title="Download selected items">
              <Download size={13} className="text-gray-500" />
              <span>Download</span>
            </button>
            <button onClick={handleMultipleDelete} className="flex items-center gap-1 cursor-pointer bg-white border border-red-200 rounded-full px-2.5 py-0.5 text-[#d93025] text-[11.5px] font-medium hover:bg-red-50 shadow-sm transition-all shrink-0" title="Delete selected items">
              <Trash2 size={13} className="text-red-400" />
              <span>Delete</span>
            </button>

            <div className="w-[1px] h-4 bg-gray-300 mx-0.5 shrink-0"></div>

            <button onClick={handleDeselectAll} className="bg-transparent border-none text-gray-500 hover:text-gray-800 cursor-pointer flex items-center justify-center p-0.5 rounded-full hover:bg-blue-100/50 transition-colors shrink-0" title="Clear selection">
              <X size={15} />
            </button>
          </div>
        </div>
      ) : (
        <div className={`flex justify-between gap-2 mb-2 mt-[-2px] min-h-[38px] w-full ${isFav ? "flex-row items-center" : "flex-col items-start sm:flex-row sm:items-center"}`}>
          <div className="flex items-center justify-start gap-2 flex-wrap min-w-0 w-full sm:w-auto">

            {/* Compact breadcrumb row */}
            {isFav ? (  
              <div className="flex items-center justify-start gap-1.5 sm:gap-2.5 min-w-0">
                <span className="text-[13.5px] sm:text-[16px] md:text-[18px] font-bold text-gray-800 leading-none">Favourites</span>
                {selectedCount > 0 && (
                  <span className="inline-flex items-center bg-[#E3EEFC] text-[#2842ff] rounded-full text-[9px] sm:text-[10px] px-2 sm:px-2.5 py-0.5 font-bold whitespace-nowrap">
                    {selectedCount} {selectedCount === 1 ? "File" : "Files"}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-start gap-1 flex-wrap min-w-0">
                {/* Root label */}
                <span
                  onClick={goHome}
                  className="text-[15px] sm:text-[16px] md:text-[18px] font-bold text-gray-800 cursor-pointer hover:text-blue-600 transition-colors whitespace-nowrap leading-none"
                >
                  My Files
                </span>

                {/* Breadcrumb path */}
                {folderPath && folderPath.map((f, idx) => (
                  <span key={f.id} className="flex items-center gap-1 min-w-0">
                    <span className="text-gray-300 text-[11px] select-none">›</span>
                    {idx < folderPath.length - 1 ? (
                      /* Intermediate folders — clickable, muted */
                      <span
                        className="text-[11.5px] text-gray-400 cursor-pointer hover:text-blue-500 transition-colors truncate max-w-[120px]"
                        onClick={() => handleBreadcrumbClick(idx)}
                        title={f.name}
                      >
                        {f.name}
                      </span>
                    ) : (
                      /* Current (last) folder — highlighted chip */
                      <span className="flex items-center gap-1 bg-blue-50 border border-blue-100 text-blue-700 text-[10.5px] font-semibold px-2 py-0.5 rounded-full max-w-[180px] truncate" title={f.name}>
                        {f.name}
                      </span>
                    )}
                  </span>
                ))}

                {/* Previewing file */}
                {previewingFile && (
                  <span className="flex items-center gap-1 min-w-0">
                    <span className="text-gray-300 text-[11px] select-none">›</span>
                    <span className="text-[12px] font-medium text-gray-600 truncate max-w-[160px]" title={previewingFile.filename}>
                      {previewingFile.filename}
                    </span>
                  </span>
                )}
              </div>
            )}

            {/* Back / Forward nav */}
            {!isFav && folderPath.length > 0 && (
              <div className="flex gap-0.5 bg-white border border-gray-200 rounded-full p-0.5 shadow-sm flex-shrink-0">
                <button
                  className={`bg-transparent rounded-full w-5 h-5 flex items-center justify-center transition-colors ${historyIndex <= 0 ? "opacity-30 cursor-not-allowed text-gray-400" : "cursor-pointer text-gray-600 hover:bg-gray-100"
                    }`}
                  onClick={handleHistoryBack}
                  disabled={historyIndex <= 0}
                  title="Back"
                >
                  <ChevronLeft size={12} />
                </button>
                <button
                  className={`bg-transparent rounded-full w-5 h-5 flex items-center justify-center transition-colors ${historyIndex >= history.length - 1 ? "opacity-30 cursor-not-allowed text-gray-400" : "cursor-pointer text-gray-600 hover:bg-gray-100"
                    }`}
                  onClick={handleHistoryForward}
                  disabled={historyIndex >= history.length - 1}
                  title="Forward"
                >
                  <ChevronRight size={12} />
                </button>
              </div>
            )}
          </div>

          <div className={`flex items-center gap-1.5 sm:gap-2 flex-nowrap shrink-0 relative ${isFav ? "justify-end w-auto" : "justify-start sm:justify-end w-full sm:w-auto overflow-x-auto no-scrollbar py-0.5"}`}>
            {!isFav && (
              <CreateDocument
                currentFolderId={currentFolderId}
                axiosInstance={axiosInstance}
                API_URL={API_URL}
                toast={toast}
              />
            )}

            {/* Sort Dropdown */}
            <div className="relative shrink-0">
              <button
                ref={sortButtonRef}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = sortButtonRef.current?.getBoundingClientRect();
                  if (rect) {
                    setSortPos({
                      top: rect.bottom + window.scrollY + 6,
                      left: Math.max(10, Math.min(rect.left + window.scrollX, window.innerWidth - 170)),
                    });
                  }
                  setShowSortMenu((prev) => !prev);
                  setShowGroupByMenu(false);
                }}
                className={`bg-white border border-gray-200 px-2.5 sm:px-[12px] cursor-pointer flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-[12px] text-gray-800 hover:bg-gray-50 transition-all shadow-sm font-medium h-[26px] sm:h-[28px] ${
                  isFav ? "rounded-[10px]" : "rounded-full"
                }`}
              >
                <ArrowUpDown size={12} className={isFav ? "text-[#1e293b]" : "text-gray-400"} />
                <span>
                  {`Sort: ${{ name: "Name", date: "Date", size: "Size" }[sortField] || "Name"}`}
                </span>
                <ChevronDown size={10} className={isFav ? "text-[#1e293b]" : "text-gray-400"} />
              </button>

              {showSortMenu && ReactDOM.createPortal(
                <div
                  ref={sortPortalRef}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: "absolute",
                    top: sortPos.top,
                    left: sortPos.left,
                    zIndex: 99999,
                  }}
                  className="bg-white border border-gray-100 rounded-[12px] shadow-2xl w-[155px] sm:w-[165px] py-1 animate-in fade-in slide-in-from-top-1 duration-150 text-left"
                >
                  <div className="px-3 py-1 text-[9px] font-bold text-[#8a9096] uppercase tracking-wider">
                    Sort By
                  </div>
                  <div className="border-b border-gray-100 mb-0.5"></div>

                  {[
                    { key: "name", label: "Name" },
                    { key: "date", label: "Date Modified" },
                    { key: "size", label: "Size" },
                  ].map((opt) => (
                    <div
                      key={opt.key}
                      onClick={() => {
                        if (setSortField) setSortField(opt.key);
                        setShowSortMenu(false);
                      }}
                      className={`px-3 py-1.5 cursor-pointer text-[11.5px] flex items-center justify-between transition-colors ${sortField === opt.key ? "text-blue-600 bg-blue-50/40 font-medium" : "text-gray-800 hover:bg-gray-50 font-normal"
                        }`}
                    >
                      <span>{opt.label}</span>
                      {sortField === opt.key && <Check size={12} strokeWidth={2.5} className="text-blue-600" />}
                    </div>
                  ))}

                  <div className="border-b border-gray-100 my-0.5"></div>
                  <div className="px-3 py-1 text-[9px] font-bold text-[#8a9096] uppercase tracking-wider">
                    Sort Order
                  </div>
                  <div className="border-b border-gray-100 mb-0.5"></div>

                  <div
                    onClick={() => {
                      setSortOrder("ascending");
                      setShowSortMenu(false);
                    }}
                    className={`px-3 py-1.5 cursor-pointer text-[11.5px] flex items-center justify-between transition-colors ${sortOrder === "ascending" ? "text-blue-600 bg-blue-50/40 font-medium" : "text-gray-800 hover:bg-gray-50 font-normal"
                      }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <ArrowUp size={13} strokeWidth={2} className={sortOrder === "ascending" ? "text-blue-600" : "text-gray-500"} />
                      <span>Ascending</span>
                    </div>
                    {sortOrder === "ascending" && <Check size={12} strokeWidth={2.5} className="text-blue-600" />}
                  </div>

                  <div
                    onClick={() => {
                      setSortOrder("descending");
                      setShowSortMenu(false);
                    }}
                    className={`px-3 py-1.5 cursor-pointer text-[11.5px] flex items-center justify-between transition-colors ${sortOrder === "descending" ? "text-blue-600 bg-blue-50/40 font-medium" : "text-gray-800 hover:bg-gray-50 font-normal"
                      }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <ArrowDown size={13} strokeWidth={2} className={sortOrder === "descending" ? "text-blue-600" : "text-gray-500"} />
                      <span>Descending</span>
                    </div>
                    {sortOrder === "descending" && <Check size={12} strokeWidth={2.5} className="text-blue-600" />}
                  </div>
                </div>,
                document.body
              )}
            </div>

            {/* Group By Dropdown */}
            {!isFav && (
              <div className="relative shrink-0">
                <button
                  ref={groupByButtonRef}
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = groupByButtonRef.current?.getBoundingClientRect();
                    if (rect) {
                      setGroupByPos({
                        top: rect.bottom + window.scrollY + 6,
                        left: Math.max(10, Math.min(rect.left + window.scrollX, window.innerWidth - 160)),
                      });
                    }
                    setShowGroupByMenu((prev) => !prev);
                    setShowSortMenu(false);
                  }}
                  className="bg-white border border-gray-200 rounded-full px-2.5 sm:px-[12px] cursor-pointer flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-[12px] text-gray-800 hover:bg-gray-50 transition-all shadow-sm font-medium h-[26px] sm:h-[28px]"
                >
                  <Layers size={12} className="text-gray-400" />
                  <span>Group By</span>
                  <ChevronDown size={10} className="text-gray-400" />
                </button>

                {showGroupByMenu && ReactDOM.createPortal(
                  <div
                    ref={groupByPortalRef}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: "absolute",
                      top: groupByPos.top,
                      left: groupByPos.left,
                      zIndex: 99999,
                    }}
                    className="bg-white border border-gray-100 rounded-[12px] shadow-2xl w-[145px] sm:w-[155px] py-1 animate-in fade-in slide-in-from-top-1 duration-150 text-left"
                  >
                    <div className="px-3 py-1 text-[9px] font-bold text-[#8a9096] uppercase tracking-wider">
                      Group By
                    </div>
                    <div className="border-b border-gray-100 mb-0.5"></div>

                    {groupOptions.map((opt) => {
                      const Icon = opt.icon;
                      return (
                        <div
                          key={opt.key}
                          onClick={() => {
                            setGroupByType(opt.key);
                            setSelectedGroupLabel(opt.label);
                            setShowGroupByMenu(false);
                          }}
                          className={`px-3 py-1.5 cursor-pointer text-[11.5px] flex items-center justify-between transition-colors ${groupByType === opt.key ? "text-blue-600 bg-blue-50/40 font-medium" : "text-gray-800 hover:bg-gray-50 font-normal"
                            }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {Icon && <Icon size={13} strokeWidth={2} className={groupByType === opt.key ? "text-blue-600" : "text-gray-500"} />}
                            <span>{opt.label}</span>
                          </div>
                          {groupByType === opt.key && <Check size={12} strokeWidth={2.5} className="text-blue-600" />}
                        </div>
                      );
                    })}

                    {groupByType && (
                      <>
                        <div className="border-b border-gray-100 mt-0.5 mb-0.5"></div>
                        <div
                          onClick={() => {
                            setGroupByType("");
                            setShowGroupByMenu(false);
                          }}
                          className="px-3 py-1.5 cursor-pointer text-[#d93025] text-[11px] font-medium text-center hover:bg-red-50/50"
                        >
                          Clear all
                        </div>
                      </>
                    )}
                  </div>,
                  document.body
                )}
              </div>
            )}

            {/* Customize Columns Button (for List View) */}
            {!isFav && viewMode === "list" && onOpenColumnModal && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenColumnModal();
                }}
                className="bg-white border border-gray-200 rounded-full px-2.5 sm:px-[12px] cursor-pointer flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-[12px] text-gray-800 hover:bg-gray-50 transition-all shadow-sm font-medium h-[26px] sm:h-[28px] shrink-0"
                title="Customize Table Columns"
              >
                <SlidersHorizontal size={12} className="text-gray-400" />
                <span>Columns</span>
              </button>
            )}

            {/* View Mode Toggle */}
            {!isFav && (
              <div className="flex items-center bg-white rounded-full p-0.5 border border-gray-200 h-[26px] sm:h-[28px] gap-0.5 shrink-0">
                <button
                  onClick={() => setViewMode("list")}
                  className={`w-[20px] sm:w-[22px] h-[20px] sm:h-[22px] rounded-full cursor-pointer flex items-center justify-center transition-all ${
                    viewMode === "list"
                      ? "bg-[#eff1f2] text-[#3c4043]"
                      : "bg-transparent text-gray-400 hover:text-gray-600"
                  }`}
                  title="List View"
                >
                  <List size={12} />
                </button>
                <button
                  onClick={() => setViewMode("compact")}
                  className={`w-[20px] sm:w-[22px] h-[20px] sm:h-[22px] rounded-full cursor-pointer flex items-center justify-center transition-all ${
                    viewMode === "compact"
                      ? "bg-[#eff1f2] text-[#3c4043]"
                      : "bg-transparent text-gray-400 hover:text-gray-600"
                  }`}
                  title="Grid View"
                >
                  <Grid size={12} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {isFav && (
        <p className="text-[#8a9096] text-[11px] mb-3 -mt-2 font-medium">
          Manage, review, and query your high-priority starred files integrated with SNOHAI Engine.
        </p>
      )}

      {/* Filter Row - Responsive flex-col on mobile, flex-row on desktop */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 my-2.5 py-0.5 w-full">
        {/* Visible pills: All + at most 2 types */}
        <div className="flex items-center justify-start gap-2 overflow-x-auto w-full sm:flex-1 pr-1 no-scrollbar py-0.5">
          {["All", ...getVisibleTypes()].map((type, index) => {
            const displayLabel = {
              "All": "All",
              "pdf": "Pdf",
              "excel": "Excel",
              "csv": "CSV",
              "word": "Word",
              "image": "Image",
              "text": "Text",
              "ppt": "Ppt",
              "json": "JSON",
              "other": "Others",
            };

            const isAllActive = Array.isArray(selectedDocType)
              ? selectedDocType.map(t => t.toLowerCase()).includes("all")
              : (selectedDocType || "All").toLowerCase() === "all";

            const isActive = type === "All"
              ? isAllActive
              : (Array.isArray(selectedDocType)
                ? selectedDocType.map(t => t.toLowerCase()).includes(type.toLowerCase())
                : selectedDocType?.toLowerCase() === type.toLowerCase());

            return (
              <button
                key={index}
                onClick={() => {
                  if (type === "All") {
                    setSelectedDocType("All");
                  } else {
                    const currentSelection = Array.isArray(selectedDocType)
                      ? selectedDocType.filter(t => t.toLowerCase() !== "all")
                      : [];
                    const lowerType = type.toLowerCase();
                    const isCurrentlyActive = currentSelection.map(t => t.toLowerCase()).includes(lowerType);

                    if (isCurrentlyActive) {
                      const filtered = currentSelection.filter(t => t.toLowerCase() !== lowerType);
                      setSelectedDocType(filtered.length === 0 ? "All" : filtered);
                    } else {
                      // Always keep as array for consistency
                      setSelectedDocType([...currentSelection, type]);
                    }
                  }
                }}
                className={`flex items-center gap-1.5 rounded-full px-[12px] sm:px-[16px] text-[11px] sm:text-[12px] cursor-pointer whitespace-nowrap transition-all duration-150 border h-[26px] sm:h-[28px] shrink-0 ${isActive
                  ? "border-[#2962ff] bg-[#2962ff] text-white font-medium shadow-sm"
                  : "border-gray-200 bg-white text-gray-800 font-medium hover:bg-gray-50 hover:text-gray-900"
                  }`}
              >
                {getIconForType(type, isActive)}
                <span>{displayLabel[type] || type.charAt(0).toUpperCase() + type.slice(1)}</span>
              </button>
            );
          })}

          {/* "... more" popover button — only show when there are hidden types */}
          {(getHiddenTypes().length > 0 || derivedFileTypes.length > 2) && (
            <div ref={moreMenuRef} className="relative shrink-0">
              <button
                ref={moreButtonRef}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = moreButtonRef.current?.getBoundingClientRect();
                  if (rect) {
                    const popoverWidth = 220;
                    const left = Math.max(10, Math.min(rect.left + window.scrollX, window.innerWidth - popoverWidth - 10));
                    const top = rect.bottom + window.scrollY + 6;
                    setPopoverPos({ top, left });
                  }
                  const currentSelection = Array.isArray(selectedDocType)
                    ? selectedDocType
                    : [selectedDocType];
                  setTempSelectedTypes(currentSelection);
                  setShowMoreMenu((prev) => !prev);
                }}
                className={`flex items-center gap-1.5 rounded-full px-[10px] sm:px-[12px] text-[11px] sm:text-[12px] cursor-pointer whitespace-nowrap transition-all duration-150 border h-[26px] sm:h-[28px] ${showMoreMenu
                  ? "border-[#2962ff] bg-blue-50 text-[#2962ff] font-medium"
                  : "border-gray-200 bg-white text-gray-800 font-medium hover:bg-gray-50 hover:text-gray-900"
                  }`}
              >
                <MoreHorizontal size={14} className={showMoreMenu ? "text-[#2962ff]" : "text-gray-500"} />
                <span>more</span>
                {getHiddenTypes().length > 0 && (
                  <span className="bg-gray-100 text-gray-500 rounded-full text-[9px] px-1.5 py-0.5 ml-1 font-bold">
                    +{getHiddenTypes().length}
                  </span>
                )}
              </button>

              {/* Portal: renders positioned right below the button like in General.jsx */}
              {showMoreMenu && ReactDOM.createPortal(
                <div
                  ref={portalRef}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: "absolute",
                    top: popoverPos.top,
                    left: popoverPos.left,
                    zIndex: 99999,
                    animation: "fadeSlideIn 0.15s ease-out",
                  }}
                  className="bg-white border border-gray-100 rounded-2xl shadow-[0_12px_48px_rgba(0,0,0,0.15)] w-[220px] max-w-[calc(100vw-20px)] p-4 text-left"
                >
                  {/* Header */}
                  <div className="flex justify-between items-center mb-3">
                    <span className="text-xs font-bold text-gray-800">Filter by Type</span>
                    <button
                      onClick={() => setTempSelectedTypes(["All"])}
                      className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold bg-transparent border-none cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>

                  <div className="text-[9px] font-bold text-gray-400 uppercase tracking-wider mb-2.5">
                    File Type
                  </div>

                  {/* Options List — only types that actually exist in this folder */}
                  <div className="flex flex-col gap-1.5 mb-4 max-h-[220px] overflow-y-auto pr-1">
                    {/* "All Types" always first */}
                    {[
                      { key: "All", label: "All Types" },
                      // Dynamically add only types found in current folder
                      ...derivedFileTypes.map(t => ({
                        key: t,
                        label: {
                          pdf: "PDF",
                          word: "Word (DOCX)",
                          excel: "Excel (XLSX)",
                          csv: "CSV",
                          ppt: "PowerPoint (PPTX)",
                          image: "Image",
                          text: "Text",
                          json: "JSON",
                          other: "Others",
                        }[t] || (t.charAt(0).toUpperCase() + t.slice(1)),
                      }))
                    ].map((opt) => {
                      const isChecked = tempSelectedTypes.map(t => t.toLowerCase()).includes(opt.key.toLowerCase());
                      return (
                        <div
                          key={opt.key}
                          onClick={() => {
                            if (opt.key === "All") {
                              setTempSelectedTypes(["All"]);
                            } else {
                              let updated = [...tempSelectedTypes].filter(t => t.toLowerCase() !== "all");
                              if (isChecked) {
                                updated = updated.filter(t => t.toLowerCase() !== opt.key.toLowerCase());
                                if (updated.length === 0) updated = ["All"];
                              } else {
                                updated.push(opt.key);
                              }
                              setTempSelectedTypes(updated);
                            }
                          }}
                          className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-gray-600 hover:text-gray-900 font-medium py-1 px-2 rounded-lg hover:bg-gray-50 transition-colors"
                        >
                          <div className={`w-[15px] h-[15px] rounded-[4px] border flex items-center justify-center transition-all flex-shrink-0 ${isChecked
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-white border-gray-300"
                            }`}>
                            {isChecked && (
                              <svg className="w-2 h-2 fill-current" viewBox="0 0 20 20">
                                <path d="M0 11l2-2 5 5L18 3l2 2L7 18z" />
                              </svg>
                            )}
                          </div>
                          <span>{opt.label}</span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Apply Button */}
                  <button
                    onClick={() => {
                      setSelectedDocType(tempSelectedTypes);
                      setShowMoreMenu(false);
                    }}
                    className="w-full py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer border-none shadow-sm transition-colors text-center"
                  >
                    Apply Filters
                  </button>
                </div>,
                document.body
              )}
            </div>
          )}
        </div>

        {/* Search & Details Button Row - Centered on mobile */}
        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 justify-center sm:justify-end">
          <div className="flex-1 sm:w-[220px] md:w-[240px] relative min-w-0 max-w-[360px] sm:max-w-none">
            <input
              type="text"
              placeholder="Search files..."
              className="w-full py-1.5 pl-9 pr-4 border border-gray-200/80 rounded-full text-[11.5px] outline-none transition-all duration-150 bg-white placeholder-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-sm h-[28px]"
              onChange={(e) => {
                if (typeof setSearchQuery === "function") {
                  setSearchQuery(e.target.value);
                }
              }}
            />
            <Search
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
            />
          </div>

          {onDetailsToggle && (
            <button
              onClick={onDetailsToggle}
              className="bg-white border border-gray-200 rounded-[12px] px-2 sm:px-2.5 cursor-pointer flex items-center gap-1 text-[11.5px] text-gray-700 hover:bg-gray-50 transition-all shadow-sm font-medium h-[28px] shrink-0"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-gray-500">
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <line x1="15" y1="3" x2="15" y2="21" />
                <path d="M10 9l-3 3 3 3" />
                <line x1="7" y1="12" x2="12" y2="12" />
              </svg>
              <span>Details</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default FolderHead;

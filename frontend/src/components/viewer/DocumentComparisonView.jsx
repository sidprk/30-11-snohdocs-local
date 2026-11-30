import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { renderAsync } from "docx-preview";
import * as XLSX from "xlsx";
import JSZip from "jszip";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf";
import {
  ArrowLeftRight,
  Link2,
  Unlink2,
  X,
  Columns2,
  ChevronDown,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Calendar,
  Clock,
  HardDrive,
  FileText,
  AlertCircle,
  Eye,
  Check,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

const formatSize = (bytes) => {
  if (bytes === undefined || bytes === null || isNaN(Number(bytes))) return "--";
  const numBytes = Number(bytes);
  if (numBytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(numBytes) / Math.log(k));
  return parseFloat((numBytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
};

const formatDate = (dateStr) => {
  if (!dateStr) return "N/A";
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (e) {
    return String(dateStr);
  }
};

/**
 * Individual Document Pane inside the comparison view
 */
const ComparisonPane = ({
  paneTitle,
  paneBadgeColor,
  version,
  allVersions,
  onSelectVersion,
  scrollRef,
  onScroll,
  axiosInstance,
  API_URL,
  token,
  parentDocId,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mimeType, setMimeType] = useState("");
  const [fileName, setFileName] = useState("");
  const [zoom, setZoom] = useState(0.85);

  // Content states
  const [docxReady, setDocxReady] = useState(false);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pdfNumPages, setPdfNumPages] = useState(0);
  const [pdfCurrentPage, setPdfCurrentPage] = useState(1);
  const [pdfPageObj, setPdfPageObj] = useState(null);
  const [excelSheets, setExcelSheets] = useState(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [textContent, setTextContent] = useState("");
  const [imageUrl, setImageUrl] = useState(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const docxMountRef = useRef(null);
  const dropdownRef = useRef(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch document when version changes
  useEffect(() => {
    if (!version) return;

    let mounted = true;
    let cancelled = false;

    setLoading(true);
    setError("");
    setDocxReady(false);
    setPdfDoc(null);
    setPdfPageObj(null);
    setExcelSheets(null);
    setTextContent("");
    if (imageUrl) {
      URL.revokeObjectURL(imageUrl);
      setImageUrl(null);
    }

    const fetchVersionDoc = async () => {
      try {
        const isOriginal = version.tag === "original" || version.version_number === 0;
        const fileId = isOriginal ? (parentDocId || version.document_id || version.id) : version.id;

        const res = await axiosInstance.get(`/api/documents/fetchSingleDoc/${fileId}`, {
          responseType: "arraybuffer",
          headers: { Authorization: `Bearer ${token}` },
          params: {
            versionNum: version.version_number || 0,
            isVersion: isOriginal ? "false" : "true",
          },
        });

        if (!mounted || cancelled) return;

        const contentType = (res.headers["content-type"] || "").toLowerCase();
        const disposition = res.headers["content-disposition"] || "";
        const buffer = res.data;

        let detectedName = version.filename || version.name || "";
        const filenameMatch = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
        if (filenameMatch && filenameMatch[1]) {
          detectedName = decodeURIComponent(filenameMatch[1].trim());
        }
        setFileName(detectedName);
        setMimeType(contentType);

        const lowerName = detectedName.toLowerCase();

        // 1. PDF
        if (contentType.includes("pdf") || lowerName.endsWith(".pdf")) {
          try {
            const loadingTask = pdfjsLib.getDocument({
              data: new Uint8Array(buffer),
              isEvalSupported: false,
            });
            const pdf = await loadingTask.promise;
            if (cancelled || !mounted) return;
            setPdfDoc(pdf);
            setPdfNumPages(pdf.numPages);
            setPdfCurrentPage(1);
            setLoading(false);
          } catch (pdfErr) {
            console.error("PDF load failed in comparison:", pdfErr);
            setError("Failed to load PDF document");
            setLoading(false);
          }
        }
        // 2. Word (DOCX)
        else if (
          contentType.includes("wordprocessingml.document") ||
          contentType.includes("msword") ||
          lowerName.endsWith(".docx") ||
          lowerName.endsWith(".doc")
        ) {
          setTimeout(async () => {
            if (cancelled || !mounted) return;
            if (docxMountRef.current) {
              try {
                docxMountRef.current.innerHTML = "";
                await renderAsync(buffer, docxMountRef.current, null, {
                  experimental: false,
                  inWrapper: true,
                  ignoreWidth: false,
                  breakPages: true,
                  ignoreLastRenderedPageBreak: true,
                });
                setDocxReady(true);
                setLoading(false);
              } catch (renderErr) {
                console.error("Docx render failed in comparison:", renderErr);
                setError("Failed to render Word document preview");
                setLoading(false);
              }
            }
          }, 60);
        }
        // 3. Excel
        else if (
          contentType.includes("spreadsheetml") ||
          contentType.includes("excel") ||
          contentType.includes("text/csv") ||
          lowerName.endsWith(".xlsx") ||
          lowerName.endsWith(".xls") ||
          lowerName.endsWith(".csv")
        ) {
          try {
            const wb = XLSX.read(buffer, { type: "array" });
            const parsedSheets = wb.SheetNames.map((sName) => {
              const sheet = wb.Sheets[sName];
              const json = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
              return { name: sName, rows: json };
            });
            setExcelSheets(parsedSheets);
            setLoading(false);
          } catch (xlsxErr) {
            console.error("Excel parse error in comparison:", xlsxErr);
            setError("Failed to parse spreadsheet");
            setLoading(false);
          }
        }
        // 4. Image
        else if (
          contentType.startsWith("image/") ||
          /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(lowerName)
        ) {
          const blob = new Blob([buffer], { type: contentType || "image/png" });
          const url = URL.createObjectURL(blob);
          setImageUrl(url);
          setLoading(false);
        }
        // 5. Plain Text / Code
        else if (
          contentType.includes("text/") ||
          contentType.includes("json") ||
          /\.(txt|json|html|xml|js|jsx|ts|tsx|css|md|yaml|yml|log)$/i.test(lowerName)
        ) {
          const decoder = new TextDecoder("utf-8");
          let text = decoder.decode(buffer);
          if (contentType.includes("json") || lowerName.endsWith(".json")) {
            try {
              text = JSON.stringify(JSON.parse(text), null, 2);
            } catch (e) {}
          }
          setTextContent(text);
          setLoading(false);
        }
        // Fallback
        else {
          setError("Preview format not supported for split-screen comparison");
          setLoading(false);
        }
      } catch (err) {
        console.error("Failed to fetch version document:", err);
        if (mounted) {
          setError(err.response?.data?.message || err.message || "Failed to load document");
          setLoading(false);
        }
      }
    };

    fetchVersionDoc();

    return () => {
      mounted = false;
      cancelled = true;
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [version, parentDocId, axiosInstance, token]);

  // Load PDF Page when page or zoom changes
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;

    const renderPdfPage = async () => {
      try {
        const page = await pdfDoc.getPage(pdfCurrentPage);
        const viewport = page.getViewport({ scale: zoom * 1.25 });
        if (!cancelled) {
          setPdfPageObj({ page, viewport, pageNumber: pdfCurrentPage });
        }
      } catch (e) {
        console.error("Failed to render PDF page:", e);
      }
    };

    renderPdfPage();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pdfCurrentPage, zoom]);

  // Render PDF canvas using useEffect
  const pdfCanvasRef = useRef(null);
  useEffect(() => {
    if (!pdfPageObj || !pdfCanvasRef.current) return;
    const canvas = pdfCanvasRef.current;
    const context = canvas.getContext("2d");
    const { viewport, page } = pdfPageObj;

    canvas.height = viewport.height;
    canvas.width = viewport.width;

    const renderContext = {
      canvasContext: context,
      viewport: viewport,
    };
    const renderTask = page.render(renderContext);
    return () => {
      renderTask.cancel?.();
    };
  }, [pdfPageObj]);

  const versionLabel =
    version.tag === "original" || version.version_number === 0
      ? "Original (v0)"
      : `Version ${version.version_number}`;

  return (
    <div className="flex flex-col h-full w-full bg-slate-50 overflow-hidden relative">
      {/* Pane Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-white border-b border-slate-200/90 shadow-2xs shrink-0 gap-2 z-10">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full shrink-0 uppercase tracking-wider ${paneBadgeColor}`}
          >
            {paneTitle}
          </span>

          {/* Version Selector Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800 transition cursor-pointer max-w-[200px]"
              title="Click to select different version"
            >
              <span className="truncate">{versionLabel}</span>
              <ChevronDown size={12} className="text-slate-500 shrink-0" />
            </button>

            {isDropdownOpen && (
              <div className="absolute left-0 top-[calc(100%+4px)] w-60 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-2.5 py-1 border-b border-slate-100 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                  Select Version to Compare
                </div>
                <div className="max-h-56 overflow-y-auto py-1">
                  {allVersions.map((v) => {
                    const isSelected =
                      (v.tag === "original" && version.tag === "original") ||
                      v.version_number === version.version_number;
                    const itemLabel =
                      v.tag === "original" || v.version_number === 0
                        ? "Original Version (v0)"
                        : `Version ${v.version_number}`;

                    return (
                      <button
                        key={v.id || v.version_number}
                        type="button"
                        onClick={() => {
                          onSelectVersion(v);
                          setIsDropdownOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 text-left text-[11px] transition cursor-pointer ${
                          isSelected
                            ? "bg-blue-50 text-blue-700 font-bold"
                            : "hover:bg-slate-50 text-slate-700"
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-1.5 truncate">
                            <span>{itemLabel}</span>
                            {isSelected && <Check size={12} className="text-blue-600 shrink-0" />}
                          </div>
                          <div className="flex items-center gap-2 text-[9px] text-slate-400 mt-0.5">
                            <span>{formatDate(v.upload_date)}</span>
                            {v.size && <span>• {formatSize(v.size)}</span>}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Zoom & Page Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {pdfNumPages > 0 && (
            <div className="flex items-center gap-1 mr-1 bg-slate-100 px-1.5 py-0.5 rounded-md text-[10px] font-semibold text-slate-600">
              <button
                type="button"
                disabled={pdfCurrentPage <= 1}
                onClick={() => setPdfCurrentPage((p) => Math.max(1, p - 1))}
                className="disabled:opacity-40 p-0.5 hover:text-slate-900 cursor-pointer disabled:cursor-not-allowed"
                title="Previous page"
              >
                <ChevronLeft size={11} />
              </button>
              <span>
                {pdfCurrentPage}/{pdfNumPages}
              </span>
              <button
                type="button"
                disabled={pdfCurrentPage >= pdfNumPages}
                onClick={() => setPdfCurrentPage((p) => Math.min(pdfNumPages, p + 1))}
                className="disabled:opacity-40 p-0.5 hover:text-slate-900 cursor-pointer disabled:cursor-not-allowed"
                title="Next page"
              >
                <ChevronRight size={11} />
              </button>
            </div>
          )}

          <div className="flex items-center bg-slate-100 rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
              className="p-1 hover:bg-white rounded text-slate-600 hover:text-slate-900 transition cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut size={12} />
            </button>
            <span className="text-[10px] font-bold text-slate-700 px-1 min-w-[34px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.1).toFixed(2))))}
              className="p-1 hover:bg-white rounded text-slate-600 hover:text-slate-900 transition cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn size={12} />
            </button>
            <button
              type="button"
              onClick={() => setZoom(0.85)}
              className="p-1 hover:bg-white rounded text-slate-400 hover:text-slate-700 transition cursor-pointer ml-0.5"
              title="Reset zoom"
            >
              <RotateCcw size={10} />
            </button>
          </div>
        </div>
      </div>

      {/* Pane Metadata Info Bar */}
      <div className="flex items-center justify-between px-3 py-1 bg-slate-100/70 border-b border-slate-200/60 text-[9.5px] text-slate-500 shrink-0">
        <div className="flex items-center gap-2 truncate">
          <span className="font-semibold text-slate-700 truncate" title={fileName}>
            {fileName || "Document"}
          </span>
          {version.comment && version.comment !== "No comment provided." && (
            <span className="italic text-slate-400 truncate">"{version.comment}"</span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span>{formatDate(version.upload_date)}</span>
          {version.size && <span>• {formatSize(version.size)}</span>}
        </div>
      </div>

      {/* Pane Scrollable Content Container */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex-1 overflow-auto bg-[#f8fafc] p-3 text-left relative"
      >
        {loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/80 z-20">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600" />
            <span className="text-[11px] font-medium text-slate-500">Loading version preview...</span>
          </div>
        )}

        {error && (
          <div className="m-3 p-3 rounded-lg border border-red-200 bg-red-50 text-[11px] text-red-700 flex items-start gap-2">
            <AlertCircle size={14} className="text-red-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Preview error</p>
              <p className="mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {/* Word Document Preview */}
        <style>{`
          .comparison-docx-mount .docx-wrapper {
            background: transparent !important;
            padding: 6px 0 !important;
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            width: 100% !important;
            box-sizing: border-box !important;
          }
          .comparison-docx-mount .docx-wrapper > section.docx {
            margin: 0 auto 12px auto !important;
            box-shadow: 0 1px 6px rgba(0, 0, 0, 0.08) !important;
            border-radius: 4px !important;
            box-sizing: border-box !important;
            max-width: 98% !important;
            background: white !important;
          }
        `}</style>
        <div
          ref={docxMountRef}
          className={`comparison-docx-mount ${loading ? "hidden" : "flex flex-col items-center"} w-full origin-top transition-transform duration-75`}
          style={{ zoom: zoom }}
        />

        {/* PDF Page Canvas */}
        {pdfPageObj && !loading && (
          <div
            className="flex flex-col items-center justify-center mx-auto my-2 shadow-md rounded-lg overflow-hidden bg-white border border-slate-200 w-fit"
          >
            <canvas ref={pdfCanvasRef} className="block" />
          </div>
        )}

        {/* Excel Spreadsheet Preview */}
        {excelSheets && !loading && (
          <div className="w-full origin-top" style={{ zoom: zoom }}>
            {excelSheets.length > 1 && (
              <div className="flex items-center gap-1 mb-2 border-b border-slate-200 pb-1">
                {excelSheets.map((s, idx) => (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => setActiveSheetIdx(idx)}
                    className={`px-2.5 py-1 text-[10.5px] font-semibold rounded transition cursor-pointer ${
                      activeSheetIdx === idx
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                    }`}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}
            <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white shadow-xs">
              <table className="min-w-full divide-y divide-slate-200 text-[10px]">
                <tbody className="divide-y divide-slate-100">
                  {excelSheets[activeSheetIdx]?.rows?.slice(0, 50).map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={rIdx === 0 ? "bg-slate-50 font-bold" : "hover:bg-slate-50/60"}
                    >
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className="px-2 py-1 border-r border-slate-100 whitespace-nowrap"
                        >
                          {String(cell ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Text Document Preview */}
        {textContent && !loading && (
          <div
            className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs origin-top"
            style={{ zoom: zoom }}
          >
            <pre className="text-[11px] font-mono leading-relaxed text-slate-800 whitespace-pre-wrap">
              {textContent}
            </pre>
          </div>
        )}

        {/* Image Preview */}
        {imageUrl && !loading && (
          <div className="flex items-center justify-center p-2">
            <img
              src={imageUrl}
              alt="Version preview"
              className="max-w-full rounded shadow-md object-contain"
              style={{ transform: `scale(${zoom})`, transformOrigin: "top center" }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * Main Split-Screen Document Comparison View Component
 */
const DocumentComparisonView = ({
  versionsList = [],
  activeFile,
  parentDocId,
  fileName,
  axiosInstance,
  API_URL,
  token,
  onCloseComparison,
  initialLeftVersion,
  initialRightVersion,
}) => {
  // Normalize versions list so original is always present
  const allVersions = React.useMemo(() => {
    if (!versionsList || versionsList.length === 0) {
      return [
        {
          id: parentDocId || activeFile?.id,
          document_id: parentDocId || activeFile?.id,
          version_number: 0,
          tag: "original",
          filename: fileName || "Document",
          upload_date: new Date().toISOString(),
          size: 0,
        },
      ];
    }
    return versionsList;
  }, [versionsList, parentDocId, activeFile, fileName]);

  // Determine initial versions
  const defaultRightVersion = useMemo(() => {
    if (initialRightVersion) return initialRightVersion;
    // Current active version
    const activeNum = activeFile?.isVersion ? activeFile.versionNum : 0;
    const found = allVersions.find(
      (v) => (v.version_number === activeNum) || (activeNum === 0 && (v.tag === "original" || v.version_number === 0))
    );
    return found || allVersions[0];
  }, [allVersions, activeFile, initialRightVersion]);

  const defaultLeftVersion = useMemo(() => {
    if (initialLeftVersion) return initialLeftVersion;
    // Try to find previous version or original
    if (allVersions.length > 1) {
      const rightIdx = allVersions.indexOf(defaultRightVersion);
      if (rightIdx > 0) {
        return allVersions[rightIdx - 1];
      } else if (allVersions.length > 1) {
        return allVersions[1];
      }
    }
    return allVersions[0];
  }, [allVersions, defaultRightVersion, initialLeftVersion]);

  const [leftVersion, setLeftVersion] = useState(defaultLeftVersion);
  const [rightVersion, setRightVersion] = useState(defaultRightVersion);
  const [isSyncScroll, setIsSyncScroll] = useState(true);

  // Scroll synchronization refs
  const leftScrollRef = useRef(null);
  const rightScrollRef = useRef(null);
  const isSyncingRef = useRef(false);

  // Synchronized scroll handlers
  const handleLeftScroll = useCallback(() => {
    if (!isSyncScroll || isSyncingRef.current) return;
    if (!leftScrollRef.current || !rightScrollRef.current) return;

    isSyncingRef.current = true;
    const leftEl = leftScrollRef.current;
    const rightEl = rightScrollRef.current;

    const leftMax = leftEl.scrollHeight - leftEl.clientHeight;
    if (leftMax > 0) {
      const ratio = leftEl.scrollTop / leftMax;
      const rightMax = rightEl.scrollHeight - rightEl.clientHeight;
      rightEl.scrollTop = ratio * rightMax;
    } else {
      rightEl.scrollTop = leftEl.scrollTop;
    }

    requestAnimationFrame(() => {
      isSyncingRef.current = false;
    });
  }, [isSyncScroll]);

  const handleRightScroll = useCallback(() => {
    if (!isSyncScroll || isSyncingRef.current) return;
    if (!leftScrollRef.current || !rightScrollRef.current) return;

    isSyncingRef.current = true;
    const leftEl = leftScrollRef.current;
    const rightEl = rightScrollRef.current;

    const rightMax = rightEl.scrollHeight - rightEl.clientHeight;
    if (rightMax > 0) {
      const ratio = rightEl.scrollTop / rightMax;
      const leftMax = leftEl.scrollHeight - leftEl.clientHeight;
      leftEl.scrollTop = ratio * leftMax;
    } else {
      leftEl.scrollTop = rightEl.scrollTop;
    }

    requestAnimationFrame(() => {
      isSyncingRef.current = false;
    });
  }, [isSyncScroll]);

  // Swap Left and Right versions
  const handleSwapVersions = () => {
    setLeftVersion(rightVersion);
    setRightVersion(leftVersion);
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-100 overflow-hidden relative">
      {/* Top Split View Global Header */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-white border-b border-slate-200/90 shadow-xs shrink-0 z-20">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center justify-center p-1.5 bg-indigo-50 border border-indigo-100 text-indigo-600 rounded-lg">
            <Columns2 size={15} />
          </div>
          <div>
            <h3 className="text-[12px] font-bold text-slate-800 leading-tight">
              Split-Screen Comparison View
            </h3>
            <p className="text-[9.5px] text-slate-500 leading-none mt-0.5">
              Side-by-side version comparison with synchronized vertical scrolling
            </p>
          </div>
        </div>

        {/* Global Action Bar */}
        <div className="flex items-center gap-2">
          {/* Swap Button */}
          <button
            type="button"
            onClick={handleSwapVersions}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 transition shadow-2xs cursor-pointer"
            title="Swap Left and Right documents"
          >
            <ArrowLeftRight size={13} className="text-slate-600" />
            <span className="hidden sm:inline">Swap Sides</span>
          </button>

          {/* Sync Scroll Toggle */}
          <button
            type="button"
            onClick={() => setIsSyncScroll(!isSyncScroll)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition shadow-2xs cursor-pointer ${
              isSyncScroll
                ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            title={
              isSyncScroll
                ? "Synchronized scrolling enabled. Click to unlock."
                : "Synchronized scrolling disabled. Click to lock."
            }
          >
            {isSyncScroll ? (
              <Link2 size={13} className="text-emerald-600" />
            ) : (
              <Unlink2 size={13} className="text-slate-400" />
            )}
            <span className="hidden sm:inline">
              {isSyncScroll ? "Sync Scroll: ON" : "Sync Scroll: OFF"}
            </span>
          </button>

          {/* Exit Comparison Button */}
          <button
            type="button"
            onClick={onCloseComparison}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100/80 text-[11px] font-bold text-red-700 transition shadow-2xs cursor-pointer ml-1"
            title="Exit comparison mode and return to single viewer"
          >
            <X size={13} />
            <span>Exit Compare</span>
          </button>
        </div>
      </div>

      {/* Dual Pane Side-by-Side Area */}
      <div className="flex-1 flex overflow-hidden divide-x divide-slate-300/80">
        {/* Left Pane (Reference Document) */}
        <div className="flex-1 h-full min-w-0 overflow-hidden flex flex-col">
          <ComparisonPane
            paneTitle="Reference"
            paneBadgeColor="bg-amber-50 border border-amber-200 text-amber-800"
            version={leftVersion}
            allVersions={allVersions}
            onSelectVersion={setLeftVersion}
            scrollRef={leftScrollRef}
            onScroll={handleLeftScroll}
            axiosInstance={axiosInstance}
            API_URL={API_URL}
            token={token}
            parentDocId={parentDocId}
          />
        </div>

        {/* Right Pane (Working Document) */}
        <div className="flex-1 h-full min-w-0 overflow-hidden flex flex-col">
          <ComparisonPane
            paneTitle="Working"
            paneBadgeColor="bg-blue-50 border border-blue-200 text-blue-800"
            version={rightVersion}
            allVersions={allVersions}
            onSelectVersion={setRightVersion}
            scrollRef={rightScrollRef}
            onScroll={handleRightScroll}
            axiosInstance={axiosInstance}
            API_URL={API_URL}
            token={token}
            parentDocId={parentDocId}
          />
        </div>
      </div>
    </div>
  );
};

export default DocumentComparisonView;

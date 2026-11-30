import React, { useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import * as XLSX from "xlsx";
import { ArrowLeft, Maximize2, Minimize2, Minus, Plus, Play } from "lucide-react";

import DocxViewer from "./DocxViewer";
import ExcelViewer from "./ExcelViewer";
import TextViewer from "./TextViewer";
import PptViewer from "./PptViewer";

export default function TemplateViewer({
  templateId,
  onClose,
  onUseTemplate,
  axiosInstance,
  toast: propToast,
}) {
  const toast = propToast || {
    success: (msg) => console.log("Success:", msg),
    error: (msg) => console.error("Error:", msg),
  };

  const containerRef = useRef(null);
  const previewPaneRef = useRef(null);
  const previewScrollRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mimeType, setMimeType] = useState(null);
  const [fileName, setFileName] = useState("");
  const [isDocxType, setIsDocxType] = useState(false);
  const [excelData, setExcelData] = useState(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [selectedCell, setSelectedCell] = useState(null);
  const [patchesMap, setPatchesMap] = useState({});
  const [textContent, setTextContent] = useState("");
  const [pptBuffer, setPptBuffer] = useState(null);

  const [viewerZoom, setViewerZoom] = useState(0.8);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const token = localStorage.getItem("token");

  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 2;
  const STEP_ZOOM = 0.1;
  const currentZoom = viewerZoom;
  const displayedZoom = Math.round((currentZoom || 1) * 100);

  const handleZoomOut = () => {
    if (!mimeType) return;
    setViewerZoom((z) => Math.max(MIN_ZOOM, Number((z - STEP_ZOOM).toFixed(2))));
  };

  const handleZoomIn = () => {
    if (!mimeType) return;
    setViewerZoom((z) => Math.min(MAX_ZOOM, Number((z + STEP_ZOOM).toFixed(2))));
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await previewPaneRef.current?.requestFullscreen?.();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch (err) {
      console.error("Fullscreen toggle error:", err);
    }
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  // 1. Fetch Template Filename
  useEffect(() => {
    const fetchFilename = async () => {
      try {
        const response = await axiosInstance.get(`/api/templates/getFileName/${templateId}`);
        setFileName(response.data.filename || "Template Document");
      } catch (err) {
        console.error("Error fetching template filename:", err);
        setFileName("Template Document");
      }
    };

    if (templateId) {
      fetchFilename();
    }
  }, [templateId]);

  // 2. Fetch and Prepare Template Stream
  useEffect(() => {
    if (!templateId) return;

    let mounted = true;

    setLoading(true);
    setError("");
    setIsDocxType(false);
    setExcelData(null);
    setTextContent("");
    setPptBuffer(null);

    const fetchAndRender = async () => {
      try {
        let resolvedFileName = fileName;
        if (!resolvedFileName || resolvedFileName === "Template Document") {
          try {
            const fnRes = await axiosInstance.get(`/api/templates/getFileName/${templateId}`);
            if (fnRes.data?.filename) {
              resolvedFileName = fnRes.data.filename;
              setFileName(resolvedFileName);
            }
          } catch (e) {}
        }

        const res = await axiosInstance.get(`/api/templates/fetchSingleDoc/${templateId}`, {
          responseType: "arraybuffer",
          headers: { Authorization: `Bearer ${token}` }
        });

        if (!mounted) return;

        const contentType = res.headers["content-type"] || "";
        const buffer = res.data;
        const ext = (resolvedFileName || "").toLowerCase().split(".").pop();

        const isDocx =
          contentType.includes("wordprocessingml") ||
          contentType.includes("msword") ||
          ext === "docx" ||
          ext === "doc";
        const isExcel =
          contentType.includes("spreadsheetml") ||
          contentType.includes("excel") ||
          contentType.includes("text/csv") ||
          contentType.includes("csv") ||
          ext === "xlsx" ||
          ext === "xls" ||
          ext === "csv";
        const isPpt =
          contentType.includes("presentationml") ||
          contentType.includes("powerpoint") ||
          ext === "pptx" ||
          ext === "ppt";
        const isText =
          contentType.includes("text/plain") ||
          ext === "txt";

        setMimeType(contentType || "application/octet-stream");

        if (isDocx) {
          setIsDocxType(true);
          const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;
          setViewerZoom(isMobile ? 0.5 : 0.8);
          setTimeout(async () => {
            if (!mounted) return;
            const mountNode = containerRef.current?.querySelector("#docx-mount");
            if (mountNode) {
              try {
                mountNode.innerHTML = "";
                await renderAsync(buffer, mountNode, null, {
                  experimental: false,
                  inWrapper: true,
                  ignoreWidth: false,
                  breakPages: true,
                  ignoreLastRenderedPageBreak: true,
                });
                setLoading(false);
              } catch (renderErr) {
                console.error("Docx render error:", renderErr);
                setError("Failed to render Word document preview");
                setLoading(false);
              }
            }
          }, 100);
        } else if (isExcel) {
          try {
            const wb = XLSX.read(buffer, { type: "array" });
            const sheetsData = wb.SheetNames.map((sheetName) => {
              const sheet = wb.Sheets[sheetName];
              const jsonData = XLSX.utils.sheet_to_json(sheet, {
                header: 1,
                defval: "",
              });

              const maxCols = Math.max(11, ...jsonData.map((r) => r.length || 0));
              const filled = jsonData.map((row) => {
                const newRow = [...row];
                while (newRow.length < maxCols) newRow.push("");
                return newRow;
              });

              while (filled.length < 20) {
                filled.push(new Array(maxCols).fill(""));
              }

              const colWidths = new Array(maxCols).fill(100).map((_, cIdx) => {
                let maxLen = 6;
                jsonData.forEach((r) => {
                  if (r && r[cIdx] !== undefined && r[cIdx] !== null) {
                    const firstLine = String(r[cIdx]).split("\n")[0];
                    if (firstLine.length > maxLen) maxLen = firstLine.length;
                  }
                });
                return Math.min(360, Math.max(90, Math.round(maxLen * 8.5 + 24)));
              });

              return { name: sheetName, data: filled, colWidths, maxColumns: maxCols };
            });

            setExcelData(sheetsData);
            setLoading(false);
          } catch (excelErr) {
            console.error("Excel parse error:", excelErr);
            setError("Failed to load spreadsheet preview");
            setLoading(false);
          }
        } else if (isPpt) {
          setViewerZoom(1);
          setPptBuffer(buffer);
          setLoading(false);
        } else if (isText) {
          const decoder = new TextDecoder("utf-8");
          const text = decoder.decode(buffer);
          setTextContent(text);
          setLoading(false);
        } else {
          setError(`File format .${ext || "unknown"} is not supported for template preview. Allowed formats: Word (.doc, .docx), Excel (.xls, .xlsx, .csv), PowerPoint (.ppt, .pptx), Text (.txt)`);
          setLoading(false);
        }
      } catch (err) {
        console.error("Error fetching template file:", err);
        if (mounted) {
          setError(err.response?.data?.message || "Failed to load template preview");
          setLoading(false);
        }
      }
    };

    fetchAndRender();

    return () => {
      mounted = false;
    };
  }, [templateId]);

  return (
    <div className="fixed inset-0 z-[2000] bg-white flex flex-col w-full h-full overflow-hidden">
      <div
        ref={previewPaneRef}
        className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white relative"
      >
        {/* Top Header Bar */}
        <div className="flex items-center border-b border-[#e9edf5] bg-[#f8fbff] px-4 py-2 shrink-0">
          <div className="flex w-full items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <button
                onClick={onClose}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#d8dde7] text-[#374151] transition hover:bg-[#edf2fb] cursor-pointer"
                title="Close Viewer"
                type="button"
              >
                <ArrowLeft size={16} />
              </button>
              <span className="truncate text-xs font-bold text-[#1f2937]" title={fileName}>
                {fileName || "Template Preview"}
              </span>
            </div>

            {/* Controls Right */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Zoom Controls */}
              <button
                onClick={handleZoomOut}
                disabled={!mimeType || currentZoom <= MIN_ZOOM}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#d8dde7] transition ${
                  !mimeType || currentZoom <= MIN_ZOOM
                    ? "cursor-not-allowed bg-[#f3f4f6] text-[#9ca3af]"
                    : "text-[#374151] hover:bg-[#edf2fb] cursor-pointer"
                }`}
                title="Zoom out"
                type="button"
              >
                <Minus size={13} />
              </button>
              <div className="inline-flex h-7 min-w-[52px] items-center justify-center rounded-md border border-[#d8dde7] bg-white px-2 text-[10px] font-semibold text-[#374151]">
                {displayedZoom}%
              </div>
              <button
                onClick={handleZoomIn}
                disabled={!mimeType || currentZoom >= MAX_ZOOM}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#d8dde7] transition ${
                  !mimeType || currentZoom >= MAX_ZOOM
                    ? "cursor-not-allowed bg-[#f3f4f6] text-[#9ca3af]"
                    : "text-[#374151] hover:bg-[#edf2fb] cursor-pointer"
                }`}
                title="Zoom in"
                type="button"
              >
                <Plus size={13} />
              </button>

              {/* Fullscreen */}
              <button
                onClick={toggleFullscreen}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#d8dde7] text-[#374151] transition hover:bg-[#edf2fb] cursor-pointer"
                title={isFullscreen ? "Exit full view" : "Full view"}
                type="button"
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>

              {/* USE TEMPLATE BUTTON */}
              <button
                onClick={() => onUseTemplate && onUseTemplate(templateId)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-blue-600 hover:bg-blue-700 px-4 text-xs font-semibold text-white transition cursor-pointer shadow-xs ml-2"
                title="Use this template to create a new document"
                type="button"
              >
                <Play size={12} strokeWidth={2.5} className="fill-current" />
                <span>Use Template</span>
              </button>
            </div>
          </div>
        </div>

        {/* Content Preview Container */}
        <div
          ref={previewScrollRef}
          className="relative flex-1 overflow-auto bg-[#f8fafc]"
        >
          {loading && !error && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/80 text-xs font-medium text-[#64748b]">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#dbe7ff] border-t-[#1a73e8]" />
              <span>Loading template preview...</span>
            </div>
          )}

          {error && (
            <div className="m-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
              <span className="font-bold">Preview notice:</span> {error}
            </div>
          )}

          {/* Docx Mount */}
          {!error && isDocxType && (
            <div
              className={`${loading ? "hidden" : "block"} w-full origin-top`}
              style={{ zoom: viewerZoom }}
            >
              <DocxViewer containerRef={containerRef} />
            </div>
          )}

          {!loading && !error && (
            <>
              {/* Excel Viewer */}
              {excelData && (
                <div className="origin-top" style={{ zoom: viewerZoom }}>
                  <ExcelViewer
                    excelData={excelData}
                    setExcelData={setExcelData}
                    activeSheet={activeSheet}
                    setActiveSheet={setActiveSheet}
                    selectedCell={selectedCell}
                    setSelectedCell={setSelectedCell}
                    patchesMap={patchesMap}
                    setPatchesMap={setPatchesMap}
                    documentIdState={templateId}
                    axiosInstance={axiosInstance}
                    toast={toast}
                    setLoading={setLoading}
                    readOnly={true}
                  />
                </div>
              )}

              {/* PPT / Presentation Viewer */}
              {pptBuffer && (
                <PptViewer
                  buffer={pptBuffer}
                  fileName={fileName}
                  zoom={viewerZoom}
                  isFullscreen={isFullscreen}
                />
              )}

              {/* Text Viewer */}
              {textContent && (
                <div className="origin-top" style={{ zoom: viewerZoom }}>
                  <TextViewer textContent={textContent} fileName={fileName} />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

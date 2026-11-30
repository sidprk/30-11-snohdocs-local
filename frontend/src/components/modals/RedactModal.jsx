import React, { useState, useEffect, useRef, useCallback } from "react";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf";
import pdfWorkerSrc from "pdfjs-dist/build/pdf.worker.min.js";
import axios from "axios";
import * as XLSX from "xlsx";
import { parsePptxBuffer, SlideChartRenderer, SlideTableRenderer } from "../viewer/PptViewer";
import {
  Shield,
  X,
  Plus,
  Trash2,
  Download,
  Share2,
  Save,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Search,
  Eye,
  Check,
  RotateCcw,
  Square,
  FileText,
  AlertCircle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  RefreshCw,
  Loader2,
  CreditCard,
  Mail,
  Phone,
  Lock,
  CheckCircle2,
  Table,
} from "lucide-react";

// Resolve worker source safely across different bundlers
let resolvedWorkerSrc = "/pdf.worker.min.js";
if (typeof pdfWorkerSrc === "string") {
  resolvedWorkerSrc = pdfWorkerSrc;
} else if (pdfWorkerSrc && typeof pdfWorkerSrc === "object") {
  if (typeof pdfWorkerSrc.default === "string") {
    resolvedWorkerSrc = pdfWorkerSrc.default;
  } else if (
    pdfWorkerSrc.default &&
    typeof pdfWorkerSrc.default === "object" &&
    typeof pdfWorkerSrc.default.default === "string"
  ) {
    resolvedWorkerSrc = pdfWorkerSrc.default.default;
  }
}
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = resolvedWorkerSrc;
} catch (e) {
  console.warn("Could not set pdf workerSrc:", e);
}

// Supported sensitive PII / PHI patterns
const PII_PATTERNS = [
  {
    category: "creditCard",
    label: "CARD",
    displayName: "Credit Card",
    badgeColor: "bg-rose-50 text-rose-700 border-rose-200",
    regex: /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|6(?:011|5[0-9]{2})[0-9]{12}|3[47][0-9]{13}|(?:\d{4}[\s-]?){3}\d{4})\b/g,
  },
  {
    category: "aadhaar",
    label: "AADHAAR",
    displayName: "Aadhaar Card",
    badgeColor: "bg-amber-50 text-amber-700 border-amber-200",
    regex: /\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?!\d|[\s-]\d{4})\b/g,
  },
  {
    category: "ssn",
    label: "SSN",
    displayName: "SSN (US)",
    badgeColor: "bg-orange-50 text-orange-700 border-orange-200",
    regex: /\b(?!000|666|9\d{2})\d{3}[ -](?!00)\d{2}[ -](?!0000)\d{4}\b/g,
  },
  {
    category: "pan",
    label: "PAN",
    displayName: "PAN Card",
    badgeColor: "bg-emerald-50 text-emerald-700 border-emerald-200",
    regex: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g,
  },
  {
    category: "email",
    label: "EMAIL",
    displayName: "Email Address",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
    regex: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
  },
  {
    category: "phone",
    label: "PHONE",
    displayName: "Phone Number",
    badgeColor: "bg-purple-50 text-purple-700 border-purple-200",
    regex: /(?:\+91[\s-]?)?[6-9]\d{9}|\b(?:\+?1[\s-]?)?\(?\d{3}\)?[\s-]\d{3}[\s-]\d{4}\b/g,
  },
];

// Helper to safely format masked preview of sensitive values
function maskSensitiveValue(val, category) {
  if (!val) return "";
  const clean = val.trim();
  if (category === "creditCard" || category === "aadhaar") {
    const digits = clean.replace(/\D/g, "");
    return "•••• •••• •••• " + (digits.slice(-4) || "••••");
  }
  if (category === "ssn") {
    const digits = clean.replace(/\D/g, "");
    return "•••-••-" + (digits.slice(-4) || "••••");
  }
  if (category === "email") {
    const parts = clean.split("@");
    if (parts.length === 2) {
      const name = parts[0];
      return (name.length > 2 ? name.slice(0, 2) + "••••" : "••••") + "@" + parts[1];
    }
    return "••••@••••";
  }
  if (category === "phone") {
    const digits = clean.replace(/\D/g, "");
    return "••••••" + (digits.slice(-4) || "••••");
  }
  if (category === "pan") {
    return "•••••" + (clean.slice(-5) || "••••");
  }
  return clean.length > 4 ? clean.slice(0, 2) + "••••" + clean.slice(-2) : "••••";
}

const RedactModal = ({
  isOpen,
  onClose,
  file,
  initialRedactions = [],
  axiosInstance,
  API_URL: propApiUrl,
  toast: propToast,
  onOpenShareModal,
  onClearRedactions,
}) => {
  const toast = propToast || {
    success: (msg) => alert(msg),
    error: (msg) => alert(msg),
    warn: (msg) => alert(msg),
    info: (msg) => alert(msg),
  };

  const documentId = file?.document_id || file?.documentId || file?.id;
  const filename = file?.filename || file?.file_name || file?.name || "Document";
  const rawMime = file?.mimetype || file?.file_type || file?.mime_type || "";

  const isImageFile =
    rawMime.startsWith("image/") ||
    /\.(jpg|jpeg|png|webp|bmp|gif|svg)$/i.test(filename);
  const isPdfFile =
    rawMime.includes("pdf") ||
    /\.pdf$/i.test(filename);
  const isPptFile =
    rawMime.includes("presentation") ||
    rawMime.includes("powerpoint") ||
    /\.(pptx?|odp)$/i.test(filename);
  const isExcelFile =
    rawMime.includes("sheet") ||
    rawMime.includes("excel") ||
    /\.(xlsx?|ods|csv)$/i.test(filename);
  const isDocFile =
    !isPptFile &&
    !isExcelFile && (
      rawMime.includes("word") ||
      rawMime.includes("officedocument") ||
      rawMime.startsWith("text/") ||
      /\.(docx?|odt|rtf|txt|log)$/i.test(filename)
    );

  const isSupportedType = isImageFile || isPdfFile || isDocFile || isPptFile || isExcelFile;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [docType, setDocType] = useState(
    isImageFile ? "image" : isPptFile ? "ppt" : isExcelFile ? "excel" : "pdf"
  ); // "pdf" | "image" | "ppt" | "excel"
  const [pptSlides, setPptSlides] = useState([]);
  const [excelSheets, setExcelSheets] = useState([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [selectedExcelCell, setSelectedExcelCell] = useState(null); // { row, col, cellRef, value }
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [imageUrl, setImageUrl] = useState("");
  const [zoomScale, setZoomScale] = useState(1.0);
  const [maskColor, setMaskColor] = useState("black"); // "black" | "white"

  // Helper to load initial redactions from props or file
  const getInitialRedactions = useCallback(() => {
    if (Array.isArray(initialRedactions) && initialRedactions.length > 0) {
      return initialRedactions;
    }
    if (Array.isArray(file?.redactions) && file.redactions.length > 0) {
      return file.redactions;
    }
    return [];
  }, [initialRedactions, file]);

  // Redactions list: [{ id, pageNumber, x, y, width, height, label, color, type }]
  const [redactions, setRedactions] = useState(() => getInitialRedactions());
  const [history, setHistory] = useState(() => [getInitialRedactions()]);
  const [historyStep, setHistoryStep] = useState(0);

  // Drawing state
  const [isDrawing, setIsDrawing] = useState(false);
  const [startPoint, setStartPoint] = useState(null);
  const [currentBox, setCurrentBox] = useState(null);
  const [selectedBoxId, setSelectedBoxId] = useState(null);
  const [editingBoxId, setEditingBoxId] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Auto-detect PII / PHI state
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectModalOpen, setDetectModalOpen] = useState(false);
  const [detectedItems, setDetectedItems] = useState([]);
  const [selectedItemIds, setSelectedItemIds] = useState(new Set());
  const [scanScope, setScanScope] = useState("all"); // "all" | "current"
  const [activeTab, setActiveTab] = useState("all");

  // Keyword search & mask state
  const [keywordModalOpen, setKeywordModalOpen] = useState(false);
  const [keywordQuery, setKeywordQuery] = useState("");
  const [keywordCaseSensitive, setKeywordCaseSensitive] = useState(false);
  const [keywordScope, setKeywordScope] = useState("all");
  const [keywordMatches, setKeywordMatches] = useState([]);
  const [isSearchingKeyword, setIsSearchingKeyword] = useState(false);

  // Box Transform (Move / Resize) state
  const [transformMode, setTransformMode] = useState(null); // null | "move" | "resize"
  const [transformHandle, setTransformHandle] = useState(null); // "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w"
  const [activeBoxInitial, setActiveBoxInitial] = useState(null);
  const [dragStartPoint, setDragStartPoint] = useState(null);

  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const imageRef = useRef(null);
  const renderTaskRef = useRef(null);

  // Helper for API calls
  const getApiBase = () => {
    return (
      propApiUrl ||
      process.env.REACT_APP_API_URL ||
      (typeof window !== "undefined" ? window.location.origin : "")
    );
  };

  const apiRequest = async (endpoint, config = {}) => {
    const token = localStorage.getItem("token");
    const headers = {
      ...(config.headers || {}),
      Authorization: token ? `Bearer ${token}` : "",
    };

    const client = axiosInstance;
    if (client && typeof client.get === "function") {
      try {
        return await client({
          url: endpoint,
          ...config,
          headers,
        });
      } catch (err) {
        if (!endpoint.startsWith("http")) {
          const fullUrl = `${getApiBase()}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;
          return await axios({
            url: fullUrl,
            ...config,
            headers,
          });
        }
        throw err;
      }
    } else {
      const fullUrl = endpoint.startsWith("http")
        ? endpoint
        : `${getApiBase()}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;
      return await axios({
        url: fullUrl,
        ...config,
        headers,
      });
    }
  };

  // Push new state to undo history
  const pushHistory = (newRedactions) => {
    const updated = history.slice(0, historyStep + 1);
    updated.push(newRedactions);
    setHistory(updated);
    setHistoryStep(updated.length - 1);
  };

  const handleUndo = () => {
    if (historyStep > 0) {
      const prev = history[historyStep - 1];
      setHistoryStep(historyStep - 1);
      setRedactions(prev);
    }
  };

  // Load Document Preview
  const loadDocument = useCallback(async () => {
    if (!documentId) {
      setLoadError("Invalid document ID.");
      setLoading(false);
      return;
    }

    if (!isSupportedType) {
      setLoadError("Masking is supported for PDF, Word documents, PowerPoint presentations, Excel spreadsheets, Text files, and Images.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError("");
    setCurrentPage(1);

    try {
      if (isExcelFile) {
        setDocType("excel");
        const res = await apiRequest(`/api/documents/fetchSingleDoc/${documentId}`, {
          responseType: "arraybuffer",
        });
        const wb = XLSX.read(res.data, { type: "array" });
        const sheetsData = wb.SheetNames.map((sheetName, sIdx) => {
          const sheet = wb.Sheets[sheetName];
          const jsonData = XLSX.utils.sheet_to_json(sheet, {
            header: 1,
            defval: "",
          });
          const maxCols = Math.max(12, ...jsonData.map((r) => (r ? r.length : 0)));
          const filled = jsonData.map((row) => {
            const newRow = [...(row || [])];
            while (newRow.length < maxCols) newRow.push("");
            return newRow;
          });
          while (filled.length < 25) {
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
          return {
            name: sheetName,
            sheetIdx: sIdx,
            data: filled,
            colWidths,
            maxColumns: maxCols,
          };
        });

        setExcelSheets(sheetsData);
        setNumPages(sheetsData.length);
        setActiveSheetIdx(0);
        setCurrentPage(1);
        setLoading(false);
        return;
      }

      if (isPptFile) {
        setDocType("ppt");
        const res = await apiRequest(`/api/documents/fetchSingleDoc/${documentId}`, {
          responseType: "arraybuffer",
        });
        const { slides: extractedSlides } = await parsePptxBuffer(res.data);
        if (extractedSlides && extractedSlides.length > 0) {
          setPptSlides(extractedSlides);
          setNumPages(extractedSlides.length);
          setCurrentPage(1);

          setLoading(false);
        } else {
          try {
            const pdfRes = await apiRequest(`/api/documents/fetchSingleDoc/${documentId}?asPdf=true`, {
              responseType: "arraybuffer",
            });
            setDocType("pdf");
            const uint8 = new Uint8Array(pdfRes.data);
            const loadingTask = pdfjsLib.getDocument({
              data: uint8,
              isEvalSupported: false,
            });
            const loadedPdf = await loadingTask.promise;
            setPdfDoc(loadedPdf);
            setNumPages(loadedPdf.numPages);
            setCurrentPage(1);
            setLoading(false);
            return;
          } catch (pdfFallbackErr) {
            console.warn("PDF fallback failed for PPT:", pdfFallbackErr);
            setLoadError("No slides could be extracted from this presentation.");
            setLoading(false);
          }
        }
        return;
      }

      const endpoint = isDocFile
        ? `/api/documents/fetchSingleDoc/${documentId}?asPdf=true`
        : `/api/documents/fetchSingleDoc/${documentId}`;
      const res = await apiRequest(endpoint, {
        responseType: "arraybuffer",
      });

      const contentType = res.headers["content-type"] || "";
      const isImageRes = isImageFile || contentType.startsWith("image/");

      if (isImageRes) {
        setDocType("image");
        const blob = new Blob([res.data], {
          type: contentType || "image/jpeg",
        });
        const url = URL.createObjectURL(blob);
        setImageUrl(url);
        setNumPages(1);
        setLoading(false);
      } else {
        setDocType("pdf");
        const uint8 = new Uint8Array(res.data);
        const loadingTask = pdfjsLib.getDocument({
          data: uint8,
          isEvalSupported: false,
        });
        const loadedPdf = await loadingTask.promise;
        setPdfDoc(loadedPdf);
        setNumPages(loadedPdf.numPages);
        setLoading(false);
      }
    } catch (err) {
      console.error("Error loading document preview for redaction:", err);
      let errorMsg = "Unable to load document preview.";
      if (err.response?.data) {
        if (typeof err.response.data === "string") {
          errorMsg = err.response.data;
        } else if (err.response.data instanceof ArrayBuffer) {
          try {
            const decoded = new TextDecoder().decode(err.response.data);
            const parsed = JSON.parse(decoded);
            if (parsed.message) errorMsg = parsed.message;
          } catch (e) {
            errorMsg = err.message || errorMsg;
          }
        } else if (err.response.data?.message) {
          errorMsg = err.response.data.message;
        }
      } else if (err.message) {
        errorMsg = err.message;
      }
      setLoadError(errorMsg);
      setLoading(false);
    }
  }, [documentId, isImageFile]);

  // Initial load when modal opens
  useEffect(() => {
    if (isOpen && documentId) {
      setZoomScale(1.0);
      loadDocument();
    }

    return () => {
      if (imageUrl) {
        URL.revokeObjectURL(imageUrl);
      }
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (e) { }
      }
    };
  }, [isOpen, documentId]);

  const initializedKeyRef = useRef("");

  // Synchronize redactions when modal opens or documentId changes
  useEffect(() => {
    if (!isOpen || !documentId) {
      initializedKeyRef.current = "";
      return;
    }

    const currentKey = `${documentId}_${isOpen}`;
    if (initializedKeyRef.current === currentKey) return;
    initializedKeyRef.current = currentKey;

    let incoming = [];
    if (Array.isArray(initialRedactions) && initialRedactions.length > 0) {
      incoming = initialRedactions;
    } else if (Array.isArray(file?.redactions) && file.redactions.length > 0) {
      incoming = file.redactions;
    }

    const normalized = incoming.map((b, idx) => ({
      ...b,
      id: b.id || `box_${Date.now()}_${idx}`,
      pageNumber: b.pageNumber !== undefined && b.pageNumber !== null ? Number(b.pageNumber) : 1,
      color: b.color || "black",
      label: b.label || "",
      type: b.type || "manual",
    }));

    setRedactions(normalized);
    setHistory([normalized]);
    setHistoryStep(0);
    setSelectedBoxId(null);
    setEditingBoxId(null);
  }, [isOpen, documentId]);


  // Render PDF Page onto Canvas
  const renderPdfPage = useCallback(async () => {
    if (!pdfDoc || !canvasRef.current || docType !== "pdf") return;

    try {
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (e) { }
      }

      const page = await pdfDoc.getPage(currentPage);
      const containerWidth = containerRef.current?.clientWidth
        ? Math.max(350, containerRef.current.clientWidth - 64)
        : 800;

      const unscaledViewport = page.getViewport({ scale: 1.0 });
      // Calculate standard crisp scale that comfortably fills width
      const baseScale = Math.min(1.5, Math.max(0.85, (containerWidth / unscaledViewport.width) * 0.95));
      const finalScale = baseScale * zoomScale;
      const viewport = page.getViewport({ scale: finalScale });

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");

      // Handle HiDPI displays for crisp rendering
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.scale(dpr, dpr);

      const renderContext = {
        canvasContext: ctx,
        viewport,
      };

      const renderTask = page.render(renderContext);
      renderTaskRef.current = renderTask;
      await renderTask.promise;
    } catch (err) {
      if (err.name !== "RenderingCancelledException") {
        console.error("PDF page render error:", err);
      }
    }
  }, [pdfDoc, currentPage, docType, zoomScale]);

  useEffect(() => {
    if (pdfDoc && docType === "pdf" && !loading) {
      renderPdfPage();
    }
  }, [pdfDoc, currentPage, docType, zoomScale, loading, renderPdfPage]);

  // Zoom handlers
  const handleZoomIn = () => setZoomScale((z) => Math.min(2.8, Number((z + 0.15).toFixed(2))));
  const handleZoomOut = () => setZoomScale((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))));
  const handleResetZoom = () => setZoomScale(1.0);

  // Mouse coordinate helpers (Normalized to 0..1 scale relative to stage container)
  const getNormalizedPoint = (e) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  // Drawing Handlers
  const handleMouseDown = (e) => {
    if (e.button !== 0 || loading || !!loadError) return;
    if (transformMode) return;
    if (e.target.closest && e.target.closest(".redaction-box-el")) {
      return;
    }
    // Deselect active box if user clicks empty canvas area
    setSelectedBoxId(null);

    const point = getNormalizedPoint(e);
    setIsDrawing(true);
    setStartPoint(point);
    setCurrentBox({
      x: point.x,
      y: point.y,
      width: 0,
      height: 0,
    });
  };

  // Start moving an existing box
  const handleBoxMouseDown = (e, box) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelectedBoxId(box.id);
    setTransformMode("move");
    setActiveBoxInitial({ ...box });
    const point = getNormalizedPoint(e);
    setDragStartPoint(point);
  };

  // Start resizing an existing box from a specific handle
  const handleResizeHandleMouseDown = (e, box, handle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelectedBoxId(box.id);
    setTransformMode("resize");
    setTransformHandle(handle);
    setActiveBoxInitial({ ...box });
    const point = getNormalizedPoint(e);
    setDragStartPoint(point);
  };

  // Quick adjust width from sidebar (+ / - 2%)
  const handleNudgeBoxWidth = (boxId, deltaPercent, e) => {
    if (e) e.stopPropagation();
    const delta = deltaPercent / 100;
    const updated = redactions.map((b) => {
      if (b.id !== boxId) return b;
      const newW = Math.max(0.01, Math.min(1 - b.x, b.width + delta));
      return { ...b, width: Number(newW.toFixed(4)) };
    });
    setRedactions(updated);
    pushHistory(updated);
  };

  // Global window listeners for smooth drag & resize
  useEffect(() => {
    if (!transformMode || !selectedBoxId || !activeBoxInitial || !dragStartPoint) return;

    const handleWindowMouseMove = (e) => {
      const currentPoint = getNormalizedPoint(e);
      const dx = currentPoint.x - dragStartPoint.x;
      const dy = currentPoint.y - dragStartPoint.y;

      if (transformMode === "move") {
        const newX = Math.max(0, Math.min(1 - activeBoxInitial.width, activeBoxInitial.x + dx));
        const newY = Math.max(0, Math.min(1 - activeBoxInitial.height, activeBoxInitial.y + dy));

        setRedactions((prev) =>
          prev.map((b) =>
            b.id === selectedBoxId
              ? {
                ...b,
                x: Number(newX.toFixed(4)),
                y: Number(newY.toFixed(4)),
              }
              : b
          )
        );
      } else if (transformMode === "resize" && transformHandle) {
        let newX = activeBoxInitial.x;
        let newY = activeBoxInitial.y;
        let newW = activeBoxInitial.width;
        let newH = activeBoxInitial.height;
        const minSize = 0.005;

        if (transformHandle.includes("e")) {
          newW = Math.max(minSize, Math.min(1 - newX, activeBoxInitial.width + dx));
        } else if (transformHandle.includes("w")) {
          const maxX = activeBoxInitial.x + activeBoxInitial.width - minSize;
          newX = Math.max(0, Math.min(maxX, activeBoxInitial.x + dx));
          newW = activeBoxInitial.width + (activeBoxInitial.x - newX);
        }

        if (transformHandle.includes("s")) {
          newH = Math.max(minSize, Math.min(1 - newY, activeBoxInitial.height + dy));
        } else if (transformHandle.includes("n")) {
          const maxY = activeBoxInitial.y + activeBoxInitial.height - minSize;
          newY = Math.max(0, Math.min(maxY, activeBoxInitial.y + dy));
          newH = activeBoxInitial.height + (activeBoxInitial.y - newY);
        }

        setRedactions((prev) =>
          prev.map((b) =>
            b.id === selectedBoxId
              ? {
                ...b,
                x: Number(newX.toFixed(4)),
                y: Number(newY.toFixed(4)),
                width: Number(newW.toFixed(4)),
                height: Number(newH.toFixed(4)),
              }
              : b
          )
        );
      }
    };

    const handleWindowMouseUp = () => {
      setRedactions((currentRedactions) => {
        pushHistory(currentRedactions);
        return currentRedactions;
      });
      setTransformMode(null);
      setTransformHandle(null);
      setActiveBoxInitial(null);
      setDragStartPoint(null);
    };

    window.addEventListener("mousemove", handleWindowMouseMove);
    window.addEventListener("mouseup", handleWindowMouseUp);

    return () => {
      window.removeEventListener("mousemove", handleWindowMouseMove);
      window.removeEventListener("mouseup", handleWindowMouseUp);
    };
  }, [transformMode, transformHandle, selectedBoxId, activeBoxInitial, dragStartPoint]);

  const handleMouseMove = (e) => {
    if (!isDrawing || !startPoint) return;
    const point = getNormalizedPoint(e);

    const x = Math.min(startPoint.x, point.x);
    const y = Math.min(startPoint.y, point.y);
    const width = Math.abs(point.x - startPoint.x);
    const height = Math.abs(point.y - startPoint.y);

    setCurrentBox({ x, y, width, height });
  };

  const handleMouseUp = async () => {
    if (!isDrawing || !currentBox) {
      setIsDrawing(false);
      setStartPoint(null);
      setCurrentBox(null);
      return;
    }

    const boxCopy = { ...currentBox };
    setIsDrawing(false);
    setStartPoint(null);
    setCurrentBox(null);

    // Threshold check (minimum 0.5% width/height to avoid accidental clicks)
    if (boxCopy.width > 0.005 && boxCopy.height > 0.005) {
      let matchedText = "";
      if (pdfDoc) {
        try {
          const page = await pdfDoc.getPage(currentPage);
          const textContent = await page.getTextContent();
          const viewport = page.getViewport({ scale: 1.0 });
          const viewW = viewport.width;
          const viewH = viewport.height;

          const overlapping = [];
          for (const it of textContent.items) {
            if (!it.str || !it.str.trim()) continue;
            const tx = it.transform[4];
            const ty = it.transform[5];
            const [vx, vy] = viewport.convertToViewportPoint(tx, ty);
            const fontH = Math.hypot(it.transform[2], it.transform[3]) || it.height || 12;

            const itemX = vx / viewW;
            const itemY = (vy - fontH) / viewH;
            const itemW = it.width / viewW;
            const itemH = fontH / viewH;

            const xOverlap = Math.max(0, Math.min(boxCopy.x + boxCopy.width, itemX + itemW) - Math.max(boxCopy.x, itemX));
            const yOverlap = Math.max(0, Math.min(boxCopy.y + boxCopy.height, itemY + itemH) - Math.max(boxCopy.y, itemY));

            if (xOverlap > 0 && yOverlap > 0) {
              const yRatio = itemH > 0 ? yOverlap / itemH : 1;
              const xRatio = itemW > 0 ? xOverlap / itemW : 1;
              if (yRatio >= 0.35 && (xRatio >= 0.15 || xOverlap >= boxCopy.width * 0.4)) {
                overlapping.push({ str: it.str, vx, vy });
              }
            }
          }

          overlapping.sort((a, b) => {
            if (Math.abs(a.vy - b.vy) > 3.5) return a.vy - b.vy;
            return a.vx - b.vx;
          });

          // Group overlapping items by visual line
          const lineGroups = [];
          let curLine = [];
          for (let i = 0; i < overlapping.length; i++) {
            if (i === 0) {
              curLine.push(overlapping[i].str);
            } else {
              if (Math.abs(overlapping[i].vy - overlapping[i - 1].vy) > 3.5) {
                lineGroups.push(curLine.join(" ").trim());
                curLine = [overlapping[i].str];
              } else {
                curLine.push(overlapping[i].str);
              }
            }
          }
          if (curLine.length > 0) {
            lineGroups.push(curLine.join(" ").trim());
          }

          matchedText = lineGroups.join("\n").trim();
        } catch (err) {
          console.warn("Could not extract text under box:", err);
        }
      } else if (docType === "ppt" && currentPptSlide) {
        try {
          const overlappingTexts = [];
          if (stageRef.current) {
            const stageRect = stageRef.current.getBoundingClientRect();
            const boxPx = {
              left: boxCopy.x * stageRect.width,
              top: boxCopy.y * stageRect.height,
              right: (boxCopy.x + boxCopy.width) * stageRect.width,
              bottom: (boxCopy.y + boxCopy.height) * stageRect.height,
            };

            const textEls = stageRef.current.querySelectorAll("[data-ppt-text]");
            textEls.forEach((el) => {
              const elRect = el.getBoundingClientRect();
              const elPx = {
                left: elRect.left - stageRect.left,
                top: elRect.top - stageRect.top,
                right: elRect.right - stageRect.left,
                bottom: elRect.bottom - stageRect.top,
              };

              const xOverlap = Math.max(0, Math.min(boxPx.right, elPx.right) - Math.max(boxPx.left, elPx.left));
              const yOverlap = Math.max(0, Math.min(boxPx.bottom, elPx.bottom) - Math.max(boxPx.top, elPx.top));

              if (xOverlap > 5 && yOverlap > 5) {
                const textVal = el.getAttribute("data-ppt-text") || el.innerText || "";
                if (textVal.trim()) {
                  overlappingTexts.push(textVal.trim());
                }
              }
            });
          }
          matchedText = overlappingTexts.join("\n").trim();
        } catch (pptTxtErr) {
          console.warn("Could not extract PPT text under box:", pptTxtErr);
        }
      }

      const newBox = {
        id: `box_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        pageNumber: currentPage,
        x: Number(boxCopy.x.toFixed(4)),
        y: Number(boxCopy.y.toFixed(4)),
        width: Number(boxCopy.width.toFixed(4)),
        height: Number(boxCopy.height.toFixed(4)),
        label: "",
        matchedText: matchedText || "",
        color: maskColor,
        type: "manual",
      };

      setRedactions((prev) => {
        const updated = [...prev, newBox];
        pushHistory(updated);
        return updated;
      });
      setSelectedBoxId(newBox.id);
    }
  };

  const handleDeleteBox = (id, e) => {
    if (e) e.stopPropagation();
    const updated = redactions.filter((b) => b.id !== id);
    setRedactions(updated);
    pushHistory(updated);
    if (selectedBoxId === id) setSelectedBoxId(null);
    if (file) {
      file.redactions = updated;
    }
    if (updated.length === 0 && typeof onClearRedactions === "function") {
      onClearRedactions();
    }
  };

  const handleClearAll = () => {
    setRedactions([]);
    pushHistory([]);
    setSelectedBoxId(null);
    setEditingBoxId(null);
    setSelectedExcelCell(null);
    if (file) {
      file.redactions = [];
    }
    if (documentId) {
      try {
        localStorage.removeItem(`snoh_doc_redactions_${documentId}`);
        sessionStorage.removeItem(`snoh_doc_redactions_${documentId}`);
      } catch (e) { }
    }
    if (typeof onClearRedactions === "function") {
      onClearRedactions();
    }
    toast.info("All masks cleared.");
  };

  const handleModalClose = () => {
    if (file) {
      file.redactions = redactions;
    }
    if (redactions.length === 0 && typeof onClearRedactions === "function") {
      onClearRedactions();
    }
    onClose();
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!isOpen) return;
      if (e.key === "Escape") {
        handleModalClose();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedBoxId && document.activeElement.tagName !== "INPUT") {
          handleDeleteBox(selectedBoxId);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        handleUndo();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, selectedBoxId, historyStep, history, redactions]);

  // Save Masked Copy to Folder
  const handleSaveCopy = async () => {
    if (redactions.length === 0) {
      toast.warn("Please draw at least one mask box before saving.");
      return;
    }

    try {
      setActionLoading(true);
      const ext =
        filename.lastIndexOf(".") !== -1
          ? filename.substring(filename.lastIndexOf("."))
          : ".pdf";
      const base = filename.replace(ext, "");
      let targetExt = ext;
      if (/\.ppt$/i.test(ext)) {
        targetExt = ".pptx";
      } else if (/\.(xlsx?|ods|csv)$/i.test(ext)) {
        targetExt = ".xlsx";
      } else if (/\.(docx?|odt|rtf)$/i.test(ext)) {
        targetExt = ".pdf";
      }
      const newFilename = `${base}_masked${targetExt}`;

      const res = await apiRequest(`/api/documents/${documentId}/redact/save-copy`, {
        method: "POST",
        data: {
          redactions,
          newFilename,
          folderId: file?.folder_id || null,
        },
      });

      toast.success(res.data?.message || "Masked copy saved successfully!");
      if (documentId) {
        try {
          localStorage.removeItem(`snoh_doc_redactions_${documentId}`);
          sessionStorage.removeItem(`snoh_doc_redactions_${documentId}`);
        } catch (e) { }
      }
      window.dispatchEvent(new Event("documentsUpdated"));
      onClose();
    } catch (err) {
      console.error("Save masked copy error:", err);
      toast.error(err.response?.data?.message || "Failed to save masked copy.");
    } finally {
      setActionLoading(false);
    }
  };

  // Download Masked Copy
  const handleDownloadMasked = async () => {
    if (redactions.length === 0) {
      toast.warn("Please draw at least one mask box before downloading.");
      return;
    }

    try {
      setActionLoading(true);
      const res = await apiRequest(`/api/documents/${documentId}/redact/preview`, {
        method: "POST",
        data: { redactions },
        responseType: "blob",
      });

      const ext =
        filename.lastIndexOf(".") !== -1
          ? filename.substring(filename.lastIndexOf("."))
          : ".pdf";
      const base = filename.replace(ext, "");
      let targetExt = ext;
      if (/\.ppt$/i.test(ext)) {
        targetExt = ".pptx";
      } else if (/\.(xlsx?|ods|csv)$/i.test(ext)) {
        targetExt = ".xlsx";
      } else if (/\.(docx?|odt|rtf)$/i.test(ext)) {
        targetExt = ".pdf";
      }
      const downloadName = `${base}_masked${targetExt}`;

      const blobUrl = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);

      toast.success("Masked file downloaded successfully!");
    } catch (err) {
      console.error("Download masked error:", err);
      toast.error("Failed to generate masked download.");
    } finally {
      setActionLoading(false);
    }
  };

  // Share Document with current masks (or clean if 0 masks)
  const handleProceedToShare = () => {
    const docId = file?.id || file?.document_id || file?.documentId || documentId;
    if (docId) {
      try {
        if (Array.isArray(redactions) && redactions.length > 0) {
          sessionStorage.setItem(`snoh_doc_redactions_${docId}`, JSON.stringify(redactions));
          localStorage.setItem(`snoh_doc_redactions_${docId}`, JSON.stringify(redactions));
        } else {
          sessionStorage.removeItem(`snoh_doc_redactions_${docId}`);
          localStorage.removeItem(`snoh_doc_redactions_${docId}`);
        }
      } catch (e) {}
    }
    const updatedFile = { ...file, redactions };
    if (file) {
      file.redactions = redactions;
    }
    if (onOpenShareModal) {
      onOpenShareModal(updatedFile, redactions);
      onClose();
    } else {
      if (redactions.length > 0) {
        toast.info("Opening share modal with masks applied...");
      } else {
        toast.info("Opening share modal without masks...");
      }
      onClose();
    }
  };

  // Smart Automatic PII / PHI Scanner with Server OCR Fallback for Scanned Docs & Images
  const scanDocumentForPII = async (scopeToScan = scanScope) => {
    try {
      setIsDetecting(true);
      const pagesToScan =
        scopeToScan === "current"
          ? [currentPage]
          : Array.from({ length: numPages || 1 }, (_, i) => i + 1);

      let allDetected = [];

      // 1. Try Client-side text layer scan if digital PDF
      if (docType === "pdf" && pdfDoc) {
        for (const pageNum of pagesToScan) {
          const page = await pdfDoc.getPage(pageNum);
          const textContent = await page.getTextContent();
          const viewport = page.getViewport({ scale: 1.0 });
          const viewW = viewport.width;
          const viewH = viewport.height;

          // Collect valid text items with baseline and font calculations
          const rawItems = [];
          for (const it of textContent.items) {
            if (!it.str || it.str.trim() === "") continue;
            const tx = it.transform[4];
            const ty = it.transform[5];
            const [vx, vy] = viewport.convertToViewportPoint(tx, ty);
            const fontH =
              Math.hypot(it.transform[2], it.transform[3]) || it.height || 12;

            rawItems.push({
              str: it.str,
              vx,
              vy,
              fontH,
              width: it.width,
              y: vy - fontH,
            });
          }

          // Group into lines based on baseline tolerance (3.5px)
          const sorted = [...rawItems].sort((a, b) => {
            if (Math.abs(a.vy - b.vy) > 3.5) return a.vy - b.vy;
            return a.vx - b.vx;
          });

          const lines = [];
          let currentLine = null;
          for (const item of sorted) {
            if (!currentLine) {
              currentLine = { vy: item.vy, items: [item] };
            } else if (Math.abs(item.vy - currentLine.vy) <= 3.5) {
              currentLine.items.push(item);
            } else {
              lines.push(currentLine);
              currentLine = { vy: item.vy, items: [item] };
            }
          }
          if (currentLine) lines.push(currentLine);

          // Process each line with multi-item character mapping and gap handling
          for (const line of lines) {
            let lineStr = "";
            const charMap = [];

            for (let i = 0; i < line.items.length; i++) {
              const it = line.items[i];
              if (i > 0) {
                const prev = line.items[i - 1];
                const gap = it.vx - (prev.vx + prev.width);
                if (gap > 2.5 && !prev.str.endsWith(" ") && !it.str.startsWith(" ")) {
                  charMap.push({
                    item: prev,
                    charOffset: prev.str.length,
                    isVirtual: true,
                  });
                  lineStr += " ";
                }
              }
              for (let c = 0; c < it.str.length; c++) {
                charMap.push({ item: it, charOffset: c, isVirtual: false });
              }
              lineStr += it.str;
            }

            const occupiedRanges = [];

            for (const pattern of PII_PATTERNS) {
              const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
              let match;
              while ((match = regex.exec(lineStr)) !== null) {
                const matchStart = match.index;
                const matchEnd = match.index + match[0].length;

                // Avoid overlapping with higher-priority matches
                const isOverlapping = occupiedRanges.some(
                  ([s, e]) => Math.max(s, matchStart) < Math.min(e, matchEnd)
                );
                if (isOverlapping) continue;

                occupiedRanges.push([matchStart, matchEnd]);

                const rawMatchText = match[0].trim();
                if (!rawMatchText) continue;

                const startEntry = charMap[matchStart];
                const endEntry = charMap[matchEnd - 1] || charMap[charMap.length - 1];
                if (!startEntry || !endEntry) continue;

                const startItem = startEntry.item;
                const endItem = endEntry.item;

                const fracStart =
                  startItem.str.length > 0
                    ? Math.min(1, Math.max(0, startEntry.charOffset / startItem.str.length))
                    : 0;
                const x1 = startItem.vx + fracStart * startItem.width;

                const fracEnd =
                  endItem.str.length > 0
                    ? Math.min(1, Math.max(0, (endEntry.charOffset + 1) / endItem.str.length))
                    : 1;
                const x2 = endItem.vx + fracEnd * endItem.width;

                const boxVx = Math.min(x1, x2);
                const calculatedW = Math.abs(x2 - x1);
                const maxFontH = Math.max(startItem.fontH, endItem.fontH);
                const boxVy = Math.min(startItem.y, endItem.y);

                const minContentW = rawMatchText.length * maxFontH * 0.48;
                const boxVw = Math.max(calculatedW, minContentW);

                const padX = Math.max(2, Math.round(maxFontH * 0.12));
                const padY = Math.max(1, Math.round(maxFontH * 0.08));

                const finalVx = Math.max(0, boxVx - padX);
                const finalVy = Math.max(0, boxVy - padY);
                const finalVw = boxVw + padX * 2;
                const finalVh = maxFontH + padY * 2;

                const normX = Math.max(0, Number((finalVx / viewW).toFixed(4)));
                const normY = Math.max(0, Number((finalVy / viewH).toFixed(4)));
                const normW = Math.min(1 - normX, Number((finalVw / viewW).toFixed(4)));
                const normH = Math.min(1 - normY, Number((finalVh / viewH).toFixed(4)));

                allDetected.push({
                  id: `detected_${pageNum}_${matchStart}_${Math.random().toString(36).substr(2, 5)}`,
                  pageNumber: pageNum,
                  category: pattern.category,
                  label: pattern.label,
                  displayName: pattern.displayName,
                  badgeColor: pattern.badgeColor,
                  rawText: rawMatchText,
                  maskedText: maskSensitiveValue(rawMatchText, pattern.category),
                  normX,
                  normY,
                  normW,
                  normH,
                });
              }
            }
          }
        }
      }

      // PPT Slide Scanner for PII
      if (docType === "ppt" && pptSlides.length > 0) {
        for (const pageNum of pagesToScan) {
          const sld = pptSlides[pageNum - 1];
          if (!sld) continue;
          const textSources = [
            sld.title || "",
            ...(sld.paragraphs || []),
          ];

          for (const text of textSources) {
            if (!text || !text.trim()) continue;
            for (const pattern of PII_PATTERNS) {
              const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
              let match;
              while ((match = regex.exec(text)) !== null) {
                const rawMatchText = match[0].trim();
                if (!rawMatchText) continue;

                allDetected.push({
                  id: `detected_ppt_${pageNum}_${match.index}_${Math.random().toString(36).substr(2, 5)}`,
                  pageNumber: pageNum,
                  category: pattern.category,
                  label: pattern.label,
                  displayName: pattern.displayName,
                  badgeColor: pattern.badgeColor,
                  rawText: rawMatchText,
                  maskedText: maskSensitiveValue(rawMatchText, pattern.category),
                  normX: 0.1,
                  normY: Math.min(0.8, 0.18 + (allDetected.length % 5) * 0.12),
                  normW: 0.35,
                  normH: 0.08,
                });
              }
            }
          }
        }
      }

      // Native Excel Scanner for PII / Sensitive Data
      if (docType === "excel" && excelSheets && excelSheets.length > 0) {
        const sheetsToScan = scopeToScan === "current"
          ? [excelSheets[activeSheetIdx] || excelSheets[0]].filter(Boolean)
          : excelSheets;

        for (const sheet of sheetsToScan) {
          const sIdx = sheet.sheetIdx !== undefined ? sheet.sheetIdx : excelSheets.indexOf(sheet);
          const sName = sheet.name;
          (sheet.data || []).forEach((row, rIdx) => {
            (row || []).forEach((cellVal, cIdx) => {
              if (cellVal === undefined || cellVal === null || String(cellVal).trim() === "") return;
              const cellStr = String(cellVal).trim();
              const cellRef = `${getColumnLetter(cIdx)}${rIdx + 1}`;

              for (const pattern of PII_PATTERNS) {
                const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
                let match;
                while ((match = regex.exec(cellStr)) !== null) {
                  const rawMatchText = match[0].trim();
                  if (!rawMatchText) continue;

                  allDetected.push({
                    id: `pii_excel_${sIdx}_${rIdx}_${cIdx}_${pattern.category}_${Date.now()}_${allDetected.length}`,
                    category: pattern.category,
                    categoryLabel: pattern.label,
                    displayName: pattern.displayName,
                    matchedText: rawMatchText,
                    rawText: cellStr,
                    maskedText: maskSensitiveValue(rawMatchText, pattern.category),
                    maskedPreview: maskSensitiveValue(rawMatchText, pattern.category),
                    pageNumber: sIdx + 1,
                    sheetIndex: sIdx,
                    sheetName: sName,
                    cellRef: cellRef,
                    row: rIdx,
                    col: cIdx,
                    normX: 0,
                    normY: 0,
                    normW: 0,
                    normH: 0,
                    badgeColor: pattern.badgeColor,
                    isExcel: true,
                  });
                }
              }
            });
          });
        }
      }

      // 2. Server OCR Detection Fallback (for scanned documents, images, or empty text layer)
      if (allDetected.length === 0 && documentId) {
        try {
          const res = await apiRequest(`/api/documents/${documentId}/redact/detect`, {
            method: "POST",
            data: {
              scope: scopeToScan,
              currentPage,
            },
          });
          if (res.data?.success && Array.isArray(res.data?.items) && res.data.items.length > 0) {
            allDetected = res.data.items;
          }
        } catch (serverErr) {
          console.warn("Backend OCR detect error:", serverErr);
        }
      }

      setDetectedItems(allDetected);
      setSelectedItemIds(new Set(allDetected.map((d) => d.id)));
      setDetectModalOpen(true);
      if (allDetected.length === 0) {
        toast.info("No sensitive PII/PHI patterns detected on this document.");
      } else {
        toast.success(`Found ${allDetected.length} sensitive pattern${allDetected.length > 1 ? "s" : ""}!`);
      }
    } catch (err) {
      console.error("Auto-detect PII error:", err);
      toast.error("Failed to scan document for sensitive data.");
    } finally {
      setIsDetecting(false);
    }
  };

  const handleSelectAllDetected = () => {
    if (selectedItemIds.size === detectedItems.length) {
      setSelectedItemIds(new Set());
    } else {
      setSelectedItemIds(new Set(detectedItems.map((d) => d.id)));
    }
  };

  const handleToggleItem = (id) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleApplyDetectedMasks = () => {
    const selected = detectedItems.filter((d) => selectedItemIds.has(d.id));
    if (selected.length === 0) return;

    const newBoxes = selected.map((d) => ({
      id: `box_pii_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      pageNumber: d.pageNumber,
      sheetIndex: d.sheetIndex !== undefined ? d.sheetIndex : (d.pageNumber ? d.pageNumber - 1 : 0),
      sheetName: d.sheetName || "",
      cellRef: d.cellRef || "",
      row: d.row !== undefined ? d.row : null,
      col: d.col !== undefined ? d.col : null,
      x: d.normX || 0,
      y: d.normY || 0,
      width: d.normW || 0,
      height: d.normH || 0,
      label: "",
      matchedText: d.rawText || d.matchedText || "",
      rawText: d.rawText || "",
      color: maskColor,
      type: d.category,
    }));

    const updated = [...redactions, ...newBoxes];
    setRedactions(updated);
    pushHistory(updated);
    setDetectModalOpen(false);
    toast.success(`Successfully applied ${newBoxes.length} sensitive data masks!`);

    if (newBoxes[0]?.pageNumber && newBoxes[0].pageNumber !== currentPage) {
      setCurrentPage(newBoxes[0].pageNumber);
    }
  };

  // Keyword Search & Mask Scanner
  const scanDocumentForKeyword = async (query, scope = keywordScope, caseSens = keywordCaseSensitive) => {
    if (!query || query.trim() === "") {
      setKeywordMatches([]);
      return;
    }

    try {
      setIsSearchingKeyword(true);
      const pagesToScan =
        scope === "current"
          ? [currentPage]
          : Array.from({ length: numPages || 1 }, (_, i) => i + 1);

      let matches = [];
      const flags = caseSens ? "g" : "gi";
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(escaped, flags);

      if (docType === "pdf" && pdfDoc) {
        for (const pageNum of pagesToScan) {
          const page = await pdfDoc.getPage(pageNum);
          const textContent = await page.getTextContent();
          const viewport = page.getViewport({ scale: 1.0 });
          const viewW = viewport.width;
          const viewH = viewport.height;

          const rawItems = [];
          for (const it of textContent.items) {
            if (!it.str || it.str.trim() === "") continue;
            const tx = it.transform[4];
            const ty = it.transform[5];
            const [vx, vy] = viewport.convertToViewportPoint(tx, ty);
            const fontH =
              Math.hypot(it.transform[2], it.transform[3]) || it.height || 12;

            rawItems.push({
              str: it.str,
              vx,
              vy,
              fontH,
              width: it.width,
              y: vy - fontH,
            });
          }

          const sorted = [...rawItems].sort((a, b) => {
            if (Math.abs(a.vy - b.vy) > 3.5) return a.vy - b.vy;
            return a.vx - b.vx;
          });

          const lines = [];
          let currentLine = null;
          for (const item of sorted) {
            if (!currentLine) {
              currentLine = { vy: item.vy, items: [item] };
            } else if (Math.abs(item.vy - currentLine.vy) <= 3.5) {
              currentLine.items.push(item);
            } else {
              lines.push(currentLine);
              currentLine = { vy: item.vy, items: [item] };
            }
          }
          if (currentLine) lines.push(currentLine);

          for (const line of lines) {
            let lineStr = "";
            const charMap = [];

            for (let i = 0; i < line.items.length; i++) {
              const it = line.items[i];
              if (i > 0) {
                const prev = line.items[i - 1];
                const gap = it.vx - (prev.vx + prev.width);
                if (gap > 2.5 && !prev.str.endsWith(" ") && !it.str.startsWith(" ")) {
                  charMap.push({
                    item: prev,
                    charOffset: prev.str.length,
                    isVirtual: true,
                  });
                  lineStr += " ";
                }
              }
              for (let c = 0; c < it.str.length; c++) {
                charMap.push({ item: it, charOffset: c, isVirtual: false });
              }
              lineStr += it.str;
            }

            pattern.lastIndex = 0;
            let m;
            while ((m = pattern.exec(lineStr)) !== null) {
              const matchStart = m.index;
              const matchEnd = m.index + m[0].length;
              const startEntry = charMap[matchStart];
              const endEntry = charMap[matchEnd - 1] || charMap[charMap.length - 1];
              if (!startEntry || !endEntry) continue;

              const startItem = startEntry.item;
              const endItem = endEntry.item;

              const fracStart =
                startItem.str.length > 0
                  ? Math.min(1, Math.max(0, startEntry.charOffset / startItem.str.length))
                  : 0;
              const x1 = startItem.vx + fracStart * startItem.width;

              const fracEnd =
                endItem.str.length > 0
                  ? Math.min(1, Math.max(0, (endEntry.charOffset + 1) / endItem.str.length))
                  : 1;
              const x2 = endItem.vx + fracEnd * endItem.width;

              const boxVx = Math.min(x1, x2);
              const calculatedW = Math.abs(x2 - x1);
              const maxFontH = Math.max(startItem.fontH, endItem.fontH);
              const boxVy = Math.min(startItem.y, endItem.y);

              const minContentW = m[0].length * maxFontH * 0.48;
              const boxVw = Math.max(calculatedW, minContentW);

              const padX = Math.max(2, Math.round(maxFontH * 0.12));
              const padY = Math.max(1, Math.round(maxFontH * 0.08));

              const finalVx = Math.max(0, boxVx - padX);
              const finalVy = Math.max(0, boxVy - padY);
              const finalVw = boxVw + padX * 2;
              const finalVh = maxFontH + padY * 2;

              const normX = Math.max(0, Number((finalVx / viewW).toFixed(4)));
              const normY = Math.max(0, Number((finalVy / viewH).toFixed(4)));
              const normW = Math.min(1 - normX, Number((finalVw / viewW).toFixed(4)));
              const normH = Math.min(1 - normY, Number((finalVh / viewH).toFixed(4)));

              matches.push({
                id: `kw_${pageNum}_${matchStart}_${Math.random().toString(36).substr(2, 5)}`,
                pageNumber: pageNum,
                matchedText: m[0],
                normX,
                normY,
                normW,
                normH,
              });
            }
          }
        }
      }

      // PPT Slide Scanner for Keyword Search
      if (docType === "ppt" && pptSlides.length > 0) {
        for (const pageNum of pagesToScan) {
          const sld = pptSlides[pageNum - 1];
          if (!sld) continue;
          const textSources = [sld.title || "", ...(sld.paragraphs || [])];
          for (const text of textSources) {
            if (!text || !text.trim()) continue;
            pattern.lastIndex = 0;
            let m;
            while ((m = pattern.exec(text)) !== null) {
              const matchedStr = m[0];
              matches.push({
                id: `kw_ppt_${pageNum}_${m.index}_${Math.random().toString(36).substr(2, 5)}`,
                pageNumber: pageNum,
                matchedText: matchedStr,
                normX: 0.15,
                normY: Math.min(0.8, 0.18 + (matches.length % 5) * 0.12),
                normW: Math.min(0.65, Math.max(0.18, (matchedStr.length * 14) / 880)),
                normH: 0.08,
              });
            }
          }
        }
      }

      // Native Excel Scanner for Keyword Search
      if (docType === "excel" && excelSheets.length > 0) {
        const sheetsToScan = scope === "current"
          ? [excelSheets[activeSheetIdx] || excelSheets[0]].filter(Boolean)
          : excelSheets;

        for (const sheet of sheetsToScan) {
          const sIdx = sheet.sheetIdx !== undefined ? sheet.sheetIdx : excelSheets.indexOf(sheet);
          const sName = sheet.name;
          (sheet.data || []).forEach((row, rIdx) => {
            (row || []).forEach((cellVal, cIdx) => {
              if (cellVal === undefined || cellVal === null || String(cellVal).trim() === "") return;
              const cellStr = String(cellVal);
              pattern.lastIndex = 0;
              let m;
              while ((m = pattern.exec(cellStr)) !== null) {
                const matchedStr = m[0];
                const cellRef = `${getColumnLetter(cIdx)}${rIdx + 1}`;
                matches.push({
                  id: `kw_excel_${sIdx}_${rIdx}_${cIdx}_${m.index}_${Math.random().toString(36).substr(2, 5)}`,
                  pageNumber: sIdx + 1,
                  sheetIndex: sIdx,
                  sheetName: sName,
                  cellRef: cellRef,
                  row: rIdx,
                  col: cIdx,
                  matchedText: cellStr,
                  normX: 0,
                  normY: 0,
                  normW: 0,
                  normH: 0,
                  isExcel: true,
                });
              }
            });
          });
        }
      }

      // Server OCR Fallback for scanned documents & images
      if (matches.length === 0 && documentId) {
        try {
          const res = await apiRequest(`/api/documents/${documentId}/redact/detect`, {
            method: "POST",
            data: {
              keyword: query,
              scope,
              currentPage,
            },
          });
          if (res.data?.success && Array.isArray(res.data?.items)) {
            const kwItems = res.data.items.filter((i) => i.category === "keyword");
            matches = kwItems.map((k) => ({
              id: k.id,
              pageNumber: k.pageNumber,
              matchedText: k.rawText,
              normX: k.normX,
              normY: k.normY,
              normW: k.normW,
              normH: k.normH,
            }));
          }
        } catch (serverErr) {
          console.warn("Backend keyword search error:", serverErr);
        }
      }

      setKeywordMatches(matches);
    } catch (err) {
      console.error("Keyword search error:", err);
      toast.error("Error searching document for keyword.");
    } finally {
      setIsSearchingKeyword(false);
    }
  };

  const handleApplyKeywordMasks = () => {
    if (keywordMatches.length === 0) return;

    const label = keywordQuery.trim().toUpperCase().slice(0, 16);
    const newBoxes = keywordMatches.map((m) => ({
      id: `box_kw_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      pageNumber: m.pageNumber,
      sheetIndex: m.sheetIndex !== undefined ? m.sheetIndex : (m.pageNumber ? m.pageNumber - 1 : 0),
      sheetName: m.sheetName || "",
      cellRef: m.cellRef || "",
      row: m.row !== undefined ? m.row : null,
      col: m.col !== undefined ? m.col : null,
      x: m.normX || 0,
      y: m.normY || 0,
      width: m.normW || 0,
      height: m.normH || 0,
      label: "",
      matchedText: m.matchedText || keywordQuery,
      rawText: m.matchedText || keywordQuery,
      color: maskColor,
      type: "keyword",
    }));

    const updated = [...redactions, ...newBoxes];
    setRedactions(updated);
    pushHistory(updated);
    setKeywordModalOpen(false);
    toast.success(`Masked ${newBoxes.length} occurrences of "${keywordQuery}"!`);

    if (newBoxes[0]?.pageNumber && newBoxes[0].pageNumber !== currentPage) {
      setCurrentPage(newBoxes[0].pageNumber);
    }
  };

  const filteredDetectedItems =
    activeTab === "all"
      ? detectedItems
      : detectedItems.filter((d) => d.category === activeTab);

  const currentPageRedactions = redactions.filter((b) => {
    const boxPage = b.pageNumber !== undefined && b.pageNumber !== null ? Number(b.pageNumber) : 1;
    const curPage = currentPage !== undefined && currentPage !== null ? Number(currentPage) : 1;
    return boxPage === curPage;
  });

  const currentPptSlide =
    docType === "ppt" && pptSlides.length > 0
      ? pptSlides[Math.min(currentPage - 1, pptSlides.length - 1)]
      : null;

  const getColumnLetter = (index) => {
    let result = "";
    while (index >= 0) {
      result = String.fromCharCode(65 + (index % 26)) + result;
      index = Math.floor(index / 26) - 1;
    }
    return result;
  };

  const currentExcelSheet =
    docType === "excel" && excelSheets.length > 0
      ? (excelSheets[activeSheetIdx] || excelSheets[0])
      : null;

  const getCellMask = (sheetIdx, rIdx, cIdx, cellRef, cellVal) => {
    return redactions.find((r) => {
      // 1. Direct cellRef match
      if (r.cellRef && cellRef && r.cellRef.toUpperCase() === cellRef.toUpperCase()) {
        if (r.sheetIndex !== null && r.sheetIndex !== undefined) {
          return r.sheetIndex === sheetIdx;
        }
        if (r.pageNumber) {
          return r.pageNumber === sheetIdx + 1;
        }
        return true;
      }
      // 2. Exact row and column coordinates
      if (r.row !== null && r.row !== undefined && r.col !== null && r.col !== undefined) {
        if (r.row === rIdx && r.col === cIdx) {
          if (r.sheetIndex !== null && r.sheetIndex !== undefined) {
            return r.sheetIndex === sheetIdx;
          }
          if (r.pageNumber) {
            return r.pageNumber === sheetIdx + 1;
          }
          return true;
        }
      }
      // 3. Exact cell value match
      if (r.matchedText && cellVal !== undefined && cellVal !== null && String(cellVal).trim() !== "") {
        const valStr = String(cellVal).trim().toLowerCase();
        const matchStr = String(r.matchedText).trim().toLowerCase();
        if (valStr === matchStr || (matchStr.length >= 3 && valStr.includes(matchStr))) {
          if (r.sheetIndex !== null && r.sheetIndex !== undefined) {
            return r.sheetIndex === sheetIdx;
          }
          if (r.pageNumber) {
            return r.pageNumber === sheetIdx + 1;
          }
          return true;
        }
      }
      return false;
    });
  };

  const isCellMasked = (sheetIdx, rIdx, cIdx, cellRef, cellVal) => {
    return Boolean(getCellMask(sheetIdx, rIdx, cIdx, cellRef, cellVal));
  };

  const handleMaskCell = (sheetIdx, rIdx, cIdx, cellRef, cellVal, customLabel = "") => {
    const sheetName = excelSheets[sheetIdx]?.name || `Sheet${sheetIdx + 1}`;
    const newBox = {
      id: `box_excel_${sheetIdx}_${rIdx}_${cIdx}_${Date.now()}`,
      pageNumber: sheetIdx + 1,
      sheetIndex: sheetIdx,
      sheetName,
      cellRef,
      row: rIdx,
      col: cIdx,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      label: customLabel || "",
      matchedText: cellVal !== undefined && cellVal !== null ? String(cellVal) : "",
      rawText: cellVal !== undefined && cellVal !== null ? String(cellVal) : "",
      color: maskColor,
      type: "excel",
    };
    const updated = [...redactions, newBox];
    setRedactions(updated);
    pushHistory(updated);
    setSelectedBoxId(newBox.id);
    toast.success(`Masked cell ${cellRef}!`);
  };

  const handleUnmaskCell = (sheetIdx, rIdx, cIdx, cellRef, cellVal) => {
    const mask = getCellMask(sheetIdx, rIdx, cIdx, cellRef, cellVal);
    if (mask) {
      handleDeleteBox(mask.id);
      toast.info(`Unmasked cell ${cellRef}!`);
    }
  };

  const renderExcelStudio = () => {
    if (!currentExcelSheet) return null;
    const maxCols = currentExcelSheet.maxColumns || 12;
    const rows = currentExcelSheet.data || [];

    return (
      <div className="w-full h-full flex-1 flex flex-col bg-white rounded-xl shadow-sm border border-slate-300 overflow-hidden min-h-0">
        {/* Spreadsheet Header Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-gradient-to-r from-slate-50 via-emerald-50/20 to-slate-50 border-b border-slate-200 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-xs shadow-xs">
              <Table size={14} />
              <span>Native Excel</span>
            </div>

            {/* Sheet Selector & Switcher */}
            <div className="flex items-center gap-1 bg-white border border-slate-300 px-2 py-0.5 rounded-lg text-xs font-medium shadow-2xs">
              <button
                type="button"
                disabled={activeSheetIdx === 0}
                onClick={() => {
                  const prev = Math.max(0, activeSheetIdx - 1);
                  setActiveSheetIdx(prev);
                  setCurrentPage(prev + 1);
                  setSelectedExcelCell(null);
                }}
                className="p-1 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer"
                title="Previous Sheet"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="font-bold text-slate-800 px-1 font-mono text-[11.5px]">
                Sheet {activeSheetIdx + 1} of {excelSheets.length} ({currentExcelSheet.name})
              </span>
              <button
                type="button"
                disabled={activeSheetIdx >= excelSheets.length - 1}
                onClick={() => {
                  const next = Math.min(excelSheets.length - 1, activeSheetIdx + 1);
                  setActiveSheetIdx(next);
                  setCurrentPage(next + 1);
                  setSelectedExcelCell(null);
                }}
                className="p-1 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer"
                title="Next Sheet"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            <div className="flex items-center gap-1.5 bg-white border border-slate-300 px-2.5 py-1 rounded-lg text-xs font-mono shadow-2xs">
              <span className="text-slate-400 font-semibold">Active:</span>
              <span className="font-bold text-blue-700">
                {selectedExcelCell ? selectedExcelCell.cellRef : "(Select cell)"}
              </span>
            </div>

            {selectedExcelCell && (
              <div className="max-w-xs md:max-w-md truncate bg-white border border-slate-300 px-2.5 py-1 rounded-lg text-xs font-mono shadow-2xs">
                <span className="text-slate-400 mr-1.5 font-semibold">Value:</span>
                <span className="font-semibold text-slate-800">
                  {selectedExcelCell.value !== "" ? String(selectedExcelCell.value) : "(empty)"}
                </span>
              </div>
            )}
          </div>

          {/* Action buttons for Selected Cell & Hint */}
          <div className="flex items-center gap-2">
            <span className="hidden xl:inline-block text-[11px] text-slate-500 font-medium bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200">
              Click any cell to mask / unmask
            </span>
            {selectedExcelCell && (
              isCellMasked(activeSheetIdx, selectedExcelCell.row, selectedExcelCell.col, selectedExcelCell.cellRef, selectedExcelCell.value) ? (
                <button
                  type="button"
                  onClick={() => handleUnmaskCell(activeSheetIdx, selectedExcelCell.row, selectedExcelCell.col, selectedExcelCell.cellRef, selectedExcelCell.value)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-300 rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>Unmask Cell ({selectedExcelCell.cellRef})</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleMaskCell(activeSheetIdx, selectedExcelCell.row, selectedExcelCell.col, selectedExcelCell.cellRef, selectedExcelCell.value)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-900 text-white hover:bg-black rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  <Lock size={13} />
                  <span>Mask Cell ({selectedExcelCell.cellRef})</span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Sheet Tabs Bar */}
        <div className="flex items-center gap-1 px-4 py-1.5 bg-slate-100 border-b border-slate-200 overflow-x-auto shrink-0 scrollbar-thin">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">Sheets:</span>
          {excelSheets.map((s, idx) => {
            const sheetMaskCount = redactions.filter(r => (r.sheetIndex === idx || r.pageNumber === idx + 1)).length;
            const isActive = idx === activeSheetIdx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setActiveSheetIdx(idx);
                  setCurrentPage(idx + 1);
                  setSelectedExcelCell(null);
                }}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 border cursor-pointer ${isActive
                  ? "bg-white text-emerald-800 border-slate-300 shadow-xs"
                  : "bg-slate-200/70 text-slate-600 hover:bg-slate-200 border-transparent"
                  }`}
              >
                <span>{s.name}</span>
                {sheetMaskCount > 0 && (
                  <span className="bg-slate-900 text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                    {sheetMaskCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Spreadsheet Grid Container - Full Height and Full Width */}
        <div className="flex-1 overflow-auto min-h-0 w-full scrollbar-thin bg-slate-50">
          <table
            className="w-full border-collapse text-left text-xs"
            style={{
              fontSize: `${Math.round(12 * zoomScale)}px`,
            }}
          >
            <thead className="sticky top-0 z-20 bg-slate-100 shadow-2xs">
              <tr>
                <th className="w-12 min-w-12 p-2 bg-slate-200 text-center font-bold text-slate-500 border border-slate-300 select-none">
                  #
                </th>
                {Array.from({ length: maxCols }).map((_, cIdx) => (
                  <th
                    key={cIdx}
                    style={{
                      width: Math.round((currentExcelSheet.colWidths?.[cIdx] || 110) * zoomScale),
                      minWidth: Math.round(80 * zoomScale),
                    }}
                    className="p-2 bg-slate-100 font-bold text-center text-slate-700 border border-slate-300 select-none tracking-wider"
                  >
                    {getColumnLetter(cIdx)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50/70">
                  <td className="p-1.5 bg-slate-100 text-center font-mono text-[11px] font-bold text-slate-500 border border-slate-300 select-none">
                    {rIdx + 1}
                  </td>
                  {Array.from({ length: maxCols }).map((_, cIdx) => {
                    const cellVal = row[cIdx] ?? "";
                    const cellRef = `${getColumnLetter(cIdx)}${rIdx + 1}`;
                    const mask = getCellMask(activeSheetIdx, rIdx, cIdx, cellRef, cellVal);
                    const isSelected = selectedExcelCell && selectedExcelCell.row === rIdx && selectedExcelCell.col === cIdx;

                    return (
                      <td
                        key={cIdx}
                        onClick={() => {
                          setSelectedExcelCell({ row: rIdx, col: cIdx, cellRef, value: cellVal });
                          if (mask) setSelectedBoxId(mask.id);
                        }}
                        className={`p-1 border border-slate-300 relative transition-all cursor-pointer font-sans text-xs ${isSelected ? "ring-2 ring-blue-500 ring-inset bg-blue-50/50 z-10" : ""
                          } ${mask
                            ? (mask.color === "white"
                              ? "!bg-white border-2 !border-dashed !border-slate-400 !text-slate-800"
                              : "!bg-slate-900 !text-white") + " font-mono"
                            : ""
                          }`}
                        title={
                          mask
                            ? `Masked Cell ${cellRef}${mask.label ? `: "${mask.label}"` : ""} (Click to select, click ✕ to unmask)`
                            : `Cell ${cellRef} (Click to select & mask)`
                        }
                      >
                        {mask ? (
                          <div className="flex items-center justify-between gap-1 px-1 py-0.5 min-h-[22px]">
                            <span className="truncate font-bold text-[11px] tracking-wide flex items-center gap-1">
                              {mask.label && mask.label.trim() ? (
                                <>
                                  <Lock size={10} className="text-amber-400 shrink-0" />
                                  <span className={mask.color === "white" ? "text-slate-900" : "text-slate-100"}>
                                    [ {mask.label.trim()} ]
                                  </span>
                                </>
                              ) : null}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteBox(mask.id, e);
                              }}
                              className={`opacity-60 hover:opacity-100 p-0.5 rounded transition ml-auto ${mask.color === "white"
                                ? "text-rose-600 hover:bg-rose-100"
                                : "text-rose-300 hover:text-rose-100 hover:bg-rose-900/40"
                                }`}
                              title="Unmask cell"
                            >
                              <X size={11} />
                            </button>
                          </div>
                        ) : (
                          <div className="px-1 py-0.5 min-h-[22px] truncate [overflow-wrap:anywhere] text-slate-800">
                            {String(cellVal)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Spreadsheet Footer Info */}
        <div className="flex items-center justify-between px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 font-medium shrink-0">
          <span>Sheet: <strong className="text-slate-700">{currentExcelSheet.name}</strong> | Total Rows: {rows.length} | Columns: {maxCols}</span>
          <span className="font-semibold text-emerald-700">Native Excel Redaction (Zero PDF conversion)</span>
        </div>
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[11000] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-1.5 sm:p-3 overflow-hidden"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-[98vw] max-w-[1600px] h-[96vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100 bg-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold shadow-2xs border border-blue-100">
              <Shield size={19} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[14px] sm:text-[15px] font-bold text-slate-800">
                  Document Redact & Masking
                </h2>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider border ${docType === "ppt"
                  ? "bg-amber-50 border-amber-200 text-amber-700"
                  : docType === "excel"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-blue-50 border-blue-100 text-blue-700"
                  }`}>
                  {docType === "image"
                    ? "Image"
                    : docType === "ppt"
                      ? "PowerPoint (PPT)"
                      : docType === "excel"
                        ? "Excel Spreadsheet (Native)"
                        : /\.(docx?|odt|rtf)$/i.test(filename)
                          ? "DOCX (PDF View)"
                          : /\.(txt|log)$/i.test(filename)
                            ? "Text (PDF View)"
                            : isDocFile
                              ? "Office (PDF View)"
                              : "PDF"}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <FileText size={12} className="text-slate-400 shrink-0" />
                <span className="text-[12px] font-semibold text-slate-600 truncate max-w-[340px] sm:max-w-[540px]" title={filename}>
                  {filename}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleModalClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="px-5 py-2.5 bg-slate-50/90 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          {/* Instructions / Status */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-slate-200 rounded-md text-[11.5px] font-semibold text-slate-700 shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
              {docType === "excel" ? "Click any cell to mask / unmask" : "Click & drag on document to draw mask boxes"}
            </span>

            {/* Smart Detection & Search Buttons */}
            {!loading && !loadError && (
              <>
                <button
                  type="button"
                  onClick={() => scanDocumentForPII(scanScope)}
                  disabled={isDetecting}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:to-indigo-800 text-white text-[11.5px] font-bold shadow-xs hover:shadow transition disabled:opacity-50 cursor-pointer"
                  title="Automatically scan and blackout Credit Cards, Aadhaar, SSN, PAN, Email & Phone"
                >
                  {isDetecting ? (
                    <Loader2 size={13} className="animate-spin text-white" />
                  ) : (
                    <Sparkles size={13} className="text-yellow-200" />
                  )}
                  <span>{isDetecting ? "Scanning..." : "Auto-detect Sensitive Data"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setKeywordModalOpen(true);
                    if (keywordQuery) {
                      scanDocumentForKeyword(keywordQuery, keywordScope, keywordCaseSensitive);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11.5px] font-semibold shadow-2xs transition cursor-pointer"
                  title="Search for specific keywords and mask them across the document"
                >
                  <Search size={13} className="text-slate-500" />
                  <span>Search & Mask</span>
                </button>
              </>
            )}
          </div>

          {/* Mask Style, Zoom & Undo */}
          <div className="flex items-center gap-2">
            {/* Zoom Controls */}
            <div className="flex items-center bg-white border border-slate-200 rounded-md shadow-xs overflow-hidden">
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-1.5 text-slate-600 hover:bg-slate-50 transition"
                title="Zoom Out"
              >
                <ZoomOut size={13} />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                className="px-2 py-0.5 text-[10.5px] font-bold text-slate-700 hover:bg-slate-50 border-x border-slate-100 min-w-[50px] text-center"
                title="Reset Zoom to 100%"
              >
                {Math.round(zoomScale * 100)}%
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-1.5 text-slate-600 hover:bg-slate-50 transition"
                title="Zoom In"
              >
                <ZoomIn size={13} />
              </button>
            </div>

            {/* Blackout / Whiteout */}
            <div className="flex items-center bg-white border border-slate-200 rounded-md p-0.5 shadow-xs">
              <button
                type="button"
                onClick={() => setMaskColor("black")}
                className={`px-2.5 py-0.5 text-[10.5px] font-semibold rounded transition ${maskColor === "black"
                  ? "bg-slate-900 text-white shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
                  }`}
              >
                Blackout
              </button>
              <button
                type="button"
                onClick={() => setMaskColor("white")}
                className={`px-2.5 py-0.5 text-[10.5px] font-semibold rounded transition ${maskColor === "white"
                  ? "bg-slate-200 text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
                  }`}
              >
                Whiteout
              </button>
            </div>

            {/* Undo */}
            <button
              type="button"
              onClick={handleUndo}
              disabled={historyStep <= 0}
              className={`p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition shadow-xs ${historyStep <= 0 ? "opacity-40 cursor-not-allowed" : "cursor-pointer"
                }`}
              title="Undo last mask (Ctrl+Z)"
            >
              <RotateCcw size={13} />
            </button>

            {/* Clear All */}
            {redactions.length > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="text-[10.5px] font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-2 py-1 rounded border border-rose-200 transition"
              >
                Clear All ({redactions.length})
              </button>
            )}
          </div>
        </div>

        {/* Studio Body: Canvas Left + Redactions List Right */}
        <div className="flex-1 flex overflow-hidden bg-slate-100 min-h-0">
          {/* Main Drawing Area with full scrollability */}
          <div
            ref={containerRef}
            className={`flex-1 min-h-0 min-w-0 relative select-none flex flex-col ${docType === "excel"
              ? "p-2 sm:p-2.5 overflow-hidden bg-slate-100/90"
              : "overflow-auto p-4 md:p-6 bg-slate-200/60 items-center justify-start"
              }`}
          >
            {/* Multi-page controls for PDF / PPT */}
            {(docType === "pdf" || docType === "ppt") && numPages > 1 && !loading && (
              <div className="sticky top-0 z-30 mb-3 bg-white/95 backdrop-blur-xs border border-slate-200 px-3.5 py-1.5 rounded-full shadow-md flex items-center gap-2.5">
                <button
                  disabled={currentPage === 1}
                  onClick={() => {
                    const prev = Math.max(1, currentPage - 1);
                    setCurrentPage(prev);
                  }}
                  className="p-1 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent"
                  title={docType === "ppt" ? "Previous Slide" : "Previous Page"}
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="text-[11.5px] font-bold text-slate-800 tracking-wide">
                  {docType === "ppt"
                    ? `Slide ${currentPage} of ${numPages}`
                    : `Page ${currentPage} of ${numPages}`}
                </span>
                <button
                  disabled={currentPage === numPages}
                  onClick={() => {
                    const next = Math.min(numPages, currentPage + 1);
                    setCurrentPage(next);
                  }}
                  className="p-1 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:hover:bg-transparent"
                  title={docType === "ppt" ? "Next Slide" : "Next Page"}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}

            {/* Instruction Banner for non-excel */}
            {!loading && !loadError && docType !== "excel" && (
              <div className="mb-3 text-[11px] text-slate-600 font-medium flex items-center gap-1.5 bg-white/95 border border-slate-200/90 px-3.5 py-1 rounded-full shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
                Click & drag with mouse over any area to hide/mask. Scroll freely to cover entire document.
              </div>
            )}

            {/* Loading State */}
            {loading && (
              <div className="my-auto flex flex-col items-center justify-center p-12 text-slate-500">
                <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
                <p className="text-[13px] font-bold text-slate-700">
                  Loading Full Document Preview...
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Preparing document for redaction
                </p>
              </div>
            )}

            {/* Error State */}
            {!loading && loadError && (
              <div className="my-auto flex flex-col items-center justify-center p-8 bg-white border border-rose-200 rounded-xl max-w-md text-center shadow-md">
                <AlertCircle className="w-10 h-10 text-rose-500 mb-2" />
                <h3 className="text-[14px] font-bold text-slate-800">
                  Preview Failed
                </h3>
                <p className="text-[11.5px] text-slate-500 mt-1 mb-4">
                  {loadError}
                </p>
                <button
                  type="button"
                  onClick={loadDocument}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 text-white text-[11.5px] font-semibold rounded-lg hover:bg-blue-700 transition"
                >
                  <RefreshCw size={13} />
                  Retry Loading
                </button>
              </div>
            )}

            {/* Native Excel Studio OR Canvas / Image / PPT Container */}
            {!loading && !loadError && (
              docType === "excel" ? (
                renderExcelStudio()
              ) : (
                <div
                  ref={stageRef}
                  className="relative w-fit mx-auto select-none shadow-2xl rounded-lg bg-white border border-slate-300/90 cursor-crosshair mb-8"
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={handleMouseUp}
                >
                  {docType === "pdf" ? (
                    <canvas ref={canvasRef} className="block pointer-events-none rounded-lg" />
                  ) : docType === "image" ? (
                    <img
                      ref={imageRef}
                      src={imageUrl}
                      alt="Document preview"
                      style={{
                        width: `${Math.round(Math.min(containerRef.current?.clientWidth ? containerRef.current.clientWidth - 48 : 960, 1050) * zoomScale)}px`,
                        maxWidth: "none",
                        height: "auto",
                      }}
                      className="block pointer-events-none rounded-lg"
                    />
                  ) : (
                    /* PowerPoint Presentation 16:9 Slide Canvas */
                    currentPptSlide && (
                      <div
                        style={{
                          width: `${Math.round(Math.min(containerRef.current?.clientWidth ? containerRef.current.clientWidth - 48 : 1000, 1100) * zoomScale)}px`,
                        }}
                        className="aspect-[16/9] w-full min-h-[495px] overflow-hidden rounded-xl bg-white p-6 sm:p-8 md:p-10 flex flex-col justify-between pointer-events-none select-none relative"
                      >
                        {/* Slide Header */}
                        <div className="flex items-center justify-between border-b border-gray-100 pb-3 shrink-0">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shadow-xs" />
                            <span className="text-[11px] font-bold tracking-wider uppercase text-gray-500">
                              Slide {currentPptSlide.slideNumber} of {numPages}
                            </span>
                            <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ml-1">
                              Presentation Slide
                            </span>
                          </div>
                          <span className="text-xs font-semibold text-gray-400 truncate max-w-[200px] sm:max-w-xs">
                            {filename}
                          </span>
                        </div>

                        {/* Slide Body Content */}
                        <div className="flex-1 flex flex-col justify-start py-4 sm:py-5 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-200">
                          {currentPptSlide.title && (
                            <h2
                              data-ppt-text={currentPptSlide.title}
                              className="text-base sm:text-xl md:text-2xl font-bold text-gray-900 tracking-tight mb-3 sm:mb-4 break-words leading-snug"
                            >
                              {currentPptSlide.title}
                            </h2>
                          )}

                          {/* Text Paragraphs */}
                          {currentPptSlide.paragraphs?.length > 0 && (
                            <div className="space-y-2.5 sm:space-y-3.5 mb-4">
                              {currentPptSlide.paragraphs.map((p, pIdx) => (
                                <div
                                  key={pIdx}
                                  data-ppt-text={p}
                                  className="flex items-start gap-2.5 text-xs sm:text-sm text-gray-700 leading-relaxed break-words"
                                >
                                  <span className="text-amber-500 font-bold mt-0.5 text-sm shrink-0 select-none">•</span>
                                  <span className="flex-1 whitespace-pre-line">
                                    {p}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Embedded Slide Charts */}
                          {currentPptSlide.charts?.length > 0 && (
                            <div className="my-2 space-y-4">
                              {currentPptSlide.charts.map((chart, cIdx) => (
                                <SlideChartRenderer
                                  key={cIdx}
                                  chart={chart}
                                  chIdx={cIdx}
                                  slideIdx={currentPage - 1}
                                />
                              ))}
                            </div>
                          )}

                          {/* Embedded Slide Tables */}
                          {currentPptSlide.tables?.length > 0 && (
                            <div className="my-2 space-y-4">
                              {currentPptSlide.tables.map((table, tIdx) => (
                                <SlideTableRenderer
                                  key={tIdx}
                                  table={table}
                                  tIdx={tIdx}
                                  slideIdx={currentPage - 1}
                                />
                              ))}
                            </div>
                          )}

                          {/* Embedded Slide Images Preview */}
                          {currentPptSlide.images?.length > 0 && (
                            <div className="mt-4 flex flex-col items-center justify-center">
                              <div className="w-full flex flex-wrap items-center justify-center gap-4">
                                {currentPptSlide.images.map((imgUrl, imgIdx) => (
                                  <div
                                    key={imgIdx}
                                    className="relative overflow-hidden rounded-2xl border border-gray-200/90 bg-gray-50/80 p-2 shadow-xs flex flex-col items-center max-w-full"
                                  >
                                    <img
                                      src={imgUrl}
                                      alt={`Slide ${currentPptSlide.slideNumber} graphic ${imgIdx + 1}`}
                                      className="max-h-64 sm:max-h-80 md:max-h-[380px] w-auto max-w-full rounded-xl object-contain"
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Slide Footer */}
                        <div className="flex items-center justify-between border-t border-gray-100 pt-3 text-[11px] text-gray-400 font-medium shrink-0">
                          <span>SnohDocs Presentation Redaction</span>
                          <span>Slide {currentPptSlide.slideNumber}</span>
                        </div>
                      </div>
                    )
                  )}

                  {/* Render existing redaction boxes on current page */}
                  {currentPageRedactions.map((box) => {
                    const isSelected = selectedBoxId === box.id;
                    return (
                      <div
                        key={box.id}
                        onMouseDown={(e) => handleBoxMouseDown(e, box)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setSelectedBoxId(box.id);
                          setEditingBoxId(box.id);
                        }}
                        style={{
                          left: `${box.x * 100}%`,
                          top: `${box.y * 100}%`,
                          width: `${box.width * 100}%`,
                          height: `${box.height * 100}%`,
                          backgroundColor:
                            box.color === "white" ? "#ffffff" : "#111827",
                          borderColor: isSelected
                            ? "#3b82f6"
                            : box.color === "white"
                              ? "#cbd5e1"
                              : "#374151",
                          cursor: isSelected ? "move" : "pointer",
                        }}
                        className={`redaction-box-el absolute rounded-xs border transition-all group flex items-center justify-center select-none ${isSelected ? "ring-2 ring-blue-500 ring-offset-1 z-20 shadow-md" : "z-5 hover:border-blue-400"
                          }`}
                        title={box.label ? `Heading: "${box.label}" (Double-click to edit)` : "Double-click to type heading"}
                      >
                        {/* Inline Manual Heading Input when double-clicked */}
                        {editingBoxId === box.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={box.label || ""}
                            placeholder="Type heading..."
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const val = e.target.value;
                              const updated = redactions.map((b) =>
                                b.id === box.id ? { ...b, label: val } : b
                              );
                              setRedactions(updated);
                            }}
                            onBlur={() => setEditingBoxId(null)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === "Escape") {
                                e.stopPropagation();
                                setEditingBoxId(null);
                              }
                            }}
                            className="w-[92%] px-1 text-center bg-transparent border-none outline-none font-bold text-[10px] tracking-wide uppercase truncate"
                            style={{
                              color: box.color === "white" ? "#1e293b" : "#ffffff",
                            }}
                          />
                        ) : (box.label && box.label.trim()) ? (
                          <span
                            style={{
                              color: box.color === "white" ? "#1e293b" : "#ffffff",
                              fontSize: `${Math.max(8.5, Math.min(12, Math.round(box.height * 180)))}px`,
                              fontWeight: 700,
                              letterSpacing: "0.04em",
                              userSelect: "none",
                              pointerEvents: "none",
                              textAlign: "center",
                              padding: "0 4px",
                              maxWidth: "96%",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {box.label}
                          </span>
                        ) : null}

                        {/* Delete button on hover or selection */}
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => handleDeleteBox(box.id, e)}
                          className={`absolute -top-2.5 -right-2.5 bg-rose-600 text-white rounded-full w-4 h-4 flex items-center justify-center shadow-sm transition hover:scale-110 z-30 cursor-pointer ${isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                            }`}
                          title="Delete mask"
                        >
                          <X size={10} />
                        </button>

                        {/* 8 Resize Handles when box is selected */}
                        {isSelected && (
                          <>
                            {/* NW */}
                            <div
                              onMouseDown={(e) => handleResizeHandleMouseDown(e, box, "nw")}
                              className="absolute -top-1.5 -left-1.5 w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-2xs cursor-nwse-resize z-30 shadow-xs hover:bg-blue-100"
                            />
                            {/* N */}
                            <div
                              onMouseDown={(e) => handleResizeHandleMouseDown(e, box, "n")}
                              className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-2xs cursor-ns-resize z-30 shadow-xs hover:bg-blue-100"
                            />
                            {/* NE */}
                            <div
                              onMouseDown={(e) => handleResizeHandleMouseDown(e, box, "ne")}
                              className="absolute -top-1.5 -right-1.5 w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-2xs cursor-nesw-resize z-30 shadow-xs hover:bg-blue-100"
                            />
                            {/* E */}
                            <div
                              onMouseDown={(e) => handleResizeHandleMouseDown(e, box, "e")}
                              className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-2xs cursor-ew-resize z-30 shadow-xs hover:bg-blue-100"
                            />
                            {/* SE */}
                            <div
                              onMouseDown={(e) => handleResizeHandleMouseDown(e, box, "se")}
                              className="absolute -bottom-1.5 -right-1.5 w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-2xs cursor-nwse-resize z-30 shadow-xs hover:bg-blue-100"
                            />
                            {/* S */}
                            <div
                              onMouseDown={(e) => handleResizeHandleMouseDown(e, box, "s")}
                              className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-2xs cursor-ns-resize z-30 shadow-xs hover:bg-blue-100"
                            />
                            {/* SW */}
                            <div
                              onMouseDown={(e) => handleResizeHandleMouseDown(e, box, "sw")}
                              className="absolute -bottom-1.5 -left-1.5 w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-2xs cursor-nesw-resize z-30 shadow-xs hover:bg-blue-100"
                            />
                            {/* W */}
                            <div
                              onMouseDown={(e) => handleResizeHandleMouseDown(e, box, "w")}
                              className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-2xs cursor-ew-resize z-30 shadow-xs hover:bg-blue-100"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}

                  {/* Live drawing preview box */}
                  {isDrawing && currentBox && (
                    <div
                      style={{
                        left: `${currentBox.x * 100}%`,
                        top: `${currentBox.y * 100}%`,
                        width: `${currentBox.width * 100}%`,
                        height: `${currentBox.height * 100}%`,
                        backgroundColor:
                          maskColor === "white"
                            ? "rgba(255,255,255,0.85)"
                            : "rgba(9, 10, 14, 0.85)",
                      }}
                      className="absolute border-2 border-dashed border-blue-500 rounded-xs pointer-events-none z-30"
                    />
                  )}
                </div>
              )
            )}
          </div>

          {/* Right Sidebar */}
          <div className="w-[280px] bg-white border-l border-slate-200 flex flex-col shrink-0">
            <div className="p-3.5 border-b border-slate-100 bg-slate-50/60">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-bold text-slate-800">
                    Masked Areas ({redactions.length})
                  </span>
                  {redactions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="text-[10px] font-bold text-rose-600 hover:text-rose-800 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <span className="text-[10px] font-semibold text-slate-400">
                  {docType === "ppt" ? "Slide" : docType === "excel" ? "Sheet" : "Page"} {currentPage} ({currentPageRedactions.length})
                </span>
              </div>
              <p className="text-[10.5px] text-slate-400 font-medium leading-tight">
                Masked areas are burned into the document on the server before sharing.
              </p>
            </div>

            {/* Redactions List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {redactions.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-400">
                  <Square size={28} className="mb-2 text-slate-300 stroke-[1.5]" />
                  <p className="text-[11.5px] font-semibold text-slate-600">
                    No Masks Added Yet
                  </p>
                  <p className="text-[10.5px] text-slate-400 mt-1">
                    {docType === "excel"
                      ? "Click any cell to mask it, or use Auto-detect Sensitive Data."
                      : "Drag anywhere on the document to draw a mask over sensitive fields."}
                  </p>
                </div>
              ) : (
                redactions.map((box, idx) => {
                  const isSelected = selectedBoxId === box.id;
                  return (
                    <div
                      key={box.id}
                      onClick={() => {
                        setSelectedBoxId(box.id);
                        if (box.pageNumber !== currentPage) {
                          setCurrentPage(box.pageNumber);
                          if (docType === "excel" && box.sheetIndex !== null && box.sheetIndex !== undefined) {
                            setActiveSheetIdx(box.sheetIndex);
                          }
                        }
                        if (docType === "excel" && box.cellRef) {
                          setSelectedExcelCell({ row: box.row, col: box.col, cellRef: box.cellRef, value: box.matchedText });
                        }
                      }}
                      className={`p-2 rounded-lg border text-left transition cursor-pointer ${isSelected
                        ? "border-blue-500 bg-blue-50/50 shadow-2xs"
                        : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2.5 h-2.5 rounded-xs ${box.color === "white"
                              ? "bg-slate-200 border border-slate-400"
                              : "bg-slate-900"
                              }`}
                          ></span>
                          <span className="text-[11px] font-bold text-slate-700">
                            Mask #{idx + 1}
                          </span>
                          {box.cellRef ? (
                            <span className="text-[9px] font-bold uppercase px-1 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {box.cellRef}
                            </span>
                          ) : box.type && box.type !== "manual" ? (
                            <span className="text-[9px] font-bold uppercase px-1 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {box.type === "keyword" ? "Search" : "Auto"}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-[9.5px] font-semibold text-slate-400">
                            {docType === "ppt" ? "S." : docType === "excel" ? "Sheet " : "P."}{box.pageNumber}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteBox(box.id, e)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      <div className="mt-1.5">
                        <label className="block text-[9.5px] font-bold uppercase text-slate-400 mb-0.5">
                          Custom Label (optional):
                        </label>
                        <input
                          type="text"
                          value={box.label || ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            const updated = redactions.map((b) =>
                              b.id === box.id ? { ...b, label: val } : b
                            );
                            setRedactions(updated);
                          }}
                          className="w-full text-[11px] font-semibold text-slate-800 bg-white border border-slate-300 rounded px-2 py-1 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all placeholder:text-slate-400 placeholder:font-normal"
                          placeholder="Leave blank or type label..."
                        />
                      </div>

                      {/* Quick Width Controls */}
                      {docType !== "excel" && (
                        <div className="flex items-center justify-between gap-1 mt-1 text-[10px] text-slate-500">
                          <span className="font-semibold text-slate-400">
                            Width: {Math.round(box.width * 100)}%
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => handleNudgeBoxWidth(box.id, -2, e)}
                              className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border border-slate-200 cursor-pointer"
                              title="Decrease width by 2%"
                            >
                              - Width
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleNudgeBoxWidth(box.id, 2, e)}
                              className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border border-slate-200 cursor-pointer"
                              title="Increase width by 2%"
                            >
                              + Width
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleModalClose}
            className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-[12px] font-semibold hover:bg-slate-50 transition cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            {/* Share Document */}
            <button
              type="button"
              onClick={handleProceedToShare}
              disabled={actionLoading || loading}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 text-white text-[12px] font-semibold hover:bg-blue-700 transition shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Share2 size={13} />
              {redactions.length > 0
                ? `Share Masked Document (${redactions.length})`
                : "Proceed to Share (Clean Document)"}
            </button>
          </div>
        </div>

        {/* Smart Sensitive Data (PII/PHI) Detection Modal */}
        {detectModalOpen && (
          <div
            className="fixed inset-0 z-[12000] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 overflow-y-auto"
            onClick={() => setDetectModalOpen(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-[620px] max-h-[90vh] flex flex-col border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="p-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-yellow-300 shadow-inner">
                    <Sparkles size={20} />
                  </div>
                  <div>
                    <h3 className="text-[15px] font-bold text-white flex items-center gap-2">
                      Auto-detect Sensitive Data
                      <span className="text-[10px] bg-blue-500/30 text-blue-200 px-2 py-0.5 rounded-full font-bold border border-blue-400/20">
                        PII & PHI
                      </span>
                    </h3>
                    <p className="text-[11.5px] text-slate-300 mt-0.5">
                      Pattern detection for Cards, Aadhaar, SSN, PAN, Emails & Phones
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetectModalOpen(false)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Scope & Rescan Toolbar */}
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => {
                      setScanScope("all");
                      scanDocumentForPII("all");
                    }}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition ${scanScope === "all"
                      ? "bg-blue-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    All Pages (1 - {numPages})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScanScope("current");
                      scanDocumentForPII("current");
                    }}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition ${scanScope === "current"
                      ? "bg-blue-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    Current Page (Page {currentPage})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => scanDocumentForPII(scanScope)}
                  disabled={isDetecting}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200 rounded-lg shadow-2xs transition"
                >
                  <RefreshCw size={11} className={isDetecting ? "animate-spin text-blue-600" : ""} />
                  <span>Rescan</span>
                </button>
              </div>

              {/* Detected Category Summary Badges */}
              <div className="p-3 bg-white border-b border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-1 mb-2">
                  <span className="text-[11px] font-bold text-slate-700">
                    Detected Items ({detectedItems.length})
                  </span>
                  {detectedItems.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSelectAllDetected}
                        className="text-[10.5px] font-semibold text-blue-600 hover:underline"
                      >
                        {selectedItemIds.size === detectedItems.length
                          ? "Deselect All"
                          : "Select All"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Filter Pills */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveTab("all")}
                    className={`px-2 py-0.5 text-[10.5px] font-bold rounded-full border transition ${activeTab === "all"
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
                      }`}
                  >
                    All ({detectedItems.length})
                  </button>
                  {PII_PATTERNS.map((p) => {
                    const count = detectedItems.filter((d) => d.category === p.category).length;
                    if (count === 0) return null;
                    return (
                      <button
                        key={p.category}
                        type="button"
                        onClick={() => setActiveTab(p.category)}
                        className={`px-2 py-0.5 text-[10.5px] font-bold rounded-full border transition ${activeTab === p.category
                          ? "bg-blue-600 text-white border-blue-600 shadow-2xs"
                          : `${p.badgeColor} hover:opacity-90`
                          }`}
                      >
                        {p.displayName} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Detected Items List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2 max-h-[340px]">
                {isDetecting ? (
                  <div className="py-12 flex flex-col items-center justify-center text-slate-500">
                    <Loader2 size={28} className="animate-spin text-blue-600 mb-2" />
                    <p className="text-[12.5px] font-bold text-slate-700">
                      Scanning PDF Text Layers...
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Identifying Credit Cards, Aadhaar, PAN, SSN, Emails & Phones
                    </p>
                  </div>
                ) : filteredDetectedItems.length === 0 ? (
                  <div className="py-10 flex flex-col items-center justify-center text-slate-400 text-center">
                    <AlertCircle size={32} className="text-slate-300 mb-2" />
                    <p className="text-[13px] font-bold text-slate-700">
                      No Sensitive Patterns Found
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1 max-w-xs">
                      {detectedItems.length === 0
                        ? "No Credit Cards, Aadhaar, SSN, PAN, Emails, or Phone numbers were found in the scanned page(s)."
                        : "No items match the active category filter."}
                    </p>
                  </div>
                ) : (
                  filteredDetectedItems.map((item) => {
                    const isChecked = selectedItemIds.has(item.id);
                    return (
                      <div
                        key={item.id}
                        onClick={() => handleToggleItem(item.id)}
                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition select-none ${isChecked
                          ? "bg-blue-50/60 border-blue-300 shadow-2xs"
                          : "bg-white border-slate-200 hover:border-slate-300 opacity-60"
                          }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => { }}
                            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span
                                className={`text-[9.5px] font-extrabold uppercase px-1.5 py-0.2 rounded border ${item.badgeColor}`}
                              >
                                {item.displayName}
                              </span>
                              <span className="text-[10px] font-bold text-slate-400">
                                Page {item.pageNumber}
                              </span>
                            </div>
                            <div className="font-mono text-[12px] font-bold text-slate-800 tracking-wide truncate">
                              {item.maskedText}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <span className="text-[10px] font-semibold text-slate-400">
                            Mask: {maskColor === "white" ? "Whiteout" : "Blackout"}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setDetectModalOpen(false)}
                  className="px-3.5 py-1.5 text-[12px] font-semibold text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-200 transition"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  disabled={selectedItemIds.size === 0}
                  onClick={handleApplyDetectedMasks}
                  className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-bold shadow-xs hover:shadow transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Sparkles size={13} className="text-yellow-300" />
                  <span>
                    Apply {selectedItemIds.size} {selectedItemIds.size === 1 ? "Mask" : "Masks"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Keyword Search & Mask Modal */}
        {keywordModalOpen && (
          <div
            className="fixed inset-0 z-[12000] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 overflow-y-auto"
            onClick={() => setKeywordModalOpen(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-[520px] max-h-[85vh] flex flex-col border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="p-4 bg-slate-900 text-white flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-600/30 border border-blue-400/30 flex items-center justify-center text-blue-300">
                    <Search size={19} />
                  </div>
                  <div>
                    <h3 className="text-[15px] font-bold text-white">
                      Search & Mask Keywords
                    </h3>
                    <p className="text-[11.5px] text-slate-300 mt-0.5">
                      Find any specific word, name, or phrase and mask all occurrences
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setKeywordModalOpen(false)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Search Inputs */}
              <div className="p-4 bg-white space-y-3 border-b border-slate-100">
                <div className="relative">
                  <input
                    type="text"
                    value={keywordQuery}
                    onChange={(e) => {
                      const val = e.target.value;
                      setKeywordQuery(val);
                      scanDocumentForKeyword(val, keywordScope, keywordCaseSensitive);
                    }}
                    placeholder="Enter keyword to search and mask (e.g. Salary, John Doe)..."
                    className="w-full pl-9 pr-8 py-2 text-[12.5px] font-semibold text-slate-800 bg-slate-50 border border-slate-300 rounded-xl outline-none focus:border-blue-500 focus:bg-white transition"
                    autoFocus
                  />
                  <Search size={15} className="absolute left-3 top-3 text-slate-400" />
                  {keywordQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setKeywordQuery("");
                        setKeywordMatches([]);
                      }}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-600">
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setKeywordScope("all");
                        scanDocumentForKeyword(keywordQuery, "all", keywordCaseSensitive);
                      }}
                      className={`px-2 py-0.5 font-bold rounded-md transition ${keywordScope === "all" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                        }`}
                    >
                      All Pages
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setKeywordScope("current");
                        scanDocumentForKeyword(keywordQuery, "current", keywordCaseSensitive);
                      }}
                      className={`px-2 py-0.5 font-bold rounded-md transition ${keywordScope === "current" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                        }`}
                    >
                      Current Page
                    </button>
                  </div>

                  <label className="flex items-center gap-1.5 cursor-pointer font-medium select-none">
                    <input
                      type="checkbox"
                      checked={keywordCaseSensitive}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setKeywordCaseSensitive(next);
                        scanDocumentForKeyword(keywordQuery, keywordScope, next);
                      }}
                      className="w-3.5 h-3.5 text-blue-600 rounded border-slate-300"
                    />
                    <span>Match Case</span>
                  </label>
                </div>
              </div>

              {/* Matches Preview */}
              <div className="flex-1 overflow-y-auto p-4 max-h-[260px] bg-slate-50/50">
                {isSearchingKeyword ? (
                  <div className="py-8 flex flex-col items-center justify-center text-slate-400">
                    <Loader2 size={24} className="animate-spin text-blue-600 mb-2" />
                    <span className="text-[12px] font-semibold">Searching document...</span>
                  </div>
                ) : !keywordQuery ? (
                  <div className="py-8 text-center text-slate-400 text-[11.5px]">
                    Type a keyword above to find matches across the document.
                  </div>
                ) : keywordMatches.length === 0 ? (
                  <div className="py-8 text-center text-slate-500">
                    <p className="text-[12.5px] font-bold">No matches found</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      "{keywordQuery}" was not found in the selected scope.
                    </p>
                  </div>
                ) : (
                  <div>
                    <div className="text-[11px] font-bold text-slate-700 mb-2">
                      Found {keywordMatches.length} {keywordMatches.length === 1 ? "match" : "matches"}:
                    </div>
                    <div className="space-y-1.5">
                      {keywordMatches.map((m, idx) => (
                        <div
                          key={m.id || idx}
                          className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg flex items-center justify-between text-[11.5px]"
                        >
                          <span className="font-semibold text-slate-800">
                            "{m.matchedText}"
                          </span>
                          <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                            Page {m.pageNumber}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-3.5 bg-white border-t border-slate-200 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setKeywordModalOpen(false)}
                  className="px-3.5 py-1.5 text-[12px] font-semibold text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  disabled={keywordMatches.length === 0}
                  onClick={handleApplyKeywordMasks}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-bold shadow-xs hover:shadow transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Check size={13} />
                  <span>
                    Mask All ({keywordMatches.length})
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default RedactModal;

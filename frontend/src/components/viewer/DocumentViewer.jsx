import React, { useEffect, useRef, useState, useMemo } from "react";
import { jwtDecode } from "jwt-decode";
import { renderAsync } from "docx-preview";
import * as XLSX from "xlsx";
import JSZip from "jszip";
import { ArrowLeft, Download, Maximize2, Minimize2, Minus, Plus, Printer, Sparkles, X, Folder, Search, FileText, Columns2, PanelLeft } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf";
import pdfWorkerSrc from "pdfjs-dist/build/pdf.worker.min.js";

import PdfViewer from "./PdfViewer";
import DocxViewer from "./DocxViewer";
import ExcelViewer from "./ExcelViewer";
import TextViewer from "./TextViewer";
import PptViewer from "./PptViewer";
import ViewerSidebar from "./ViewerSidebar";
import DocumentComparisonView from "./DocumentComparisonView";
import ViewerSearchBar from "./ViewerSearchBar";
import DocumentNavSidebar from "./DocumentNavSidebar";
import PrintModal from "../modals/PrintModal";
import { showApprovalToast } from "../../utils/approvalToast";
import { findSectionForPage } from "./utils/pdfSectionHelper";
import { subscribeDocumentUpdates } from "../../utils/documentSync";
import socket from "../../socket";

// Resolve worker source safely across different pdfjs-dist versions and bundlers
let resolvedWorkerSrc = "/pdf.worker.min.js"; // Fallback to locally hosted public worker

if (typeof pdfWorkerSrc === "string") {
  resolvedWorkerSrc = pdfWorkerSrc;
} else if (pdfWorkerSrc && typeof pdfWorkerSrc === "object") {
  if (typeof pdfWorkerSrc.default === "string") {
    resolvedWorkerSrc = pdfWorkerSrc.default;
  } else if (pdfWorkerSrc.default && typeof pdfWorkerSrc.default === "object" && typeof pdfWorkerSrc.default.default === "string") {
    resolvedWorkerSrc = pdfWorkerSrc.default.default;
  }
}

pdfjsLib.GlobalWorkerOptions.workerSrc = resolvedWorkerSrc;

export default function DocumentViewer({
  documentId: propDocumentId,
  source = "myfiles",
  versionNum = 0,
  parentDocId,
  isVersion = false,
  isShared = false,
  sharedId,
  shareRole,
  fileName: propFileName,
  onClose,
  setSidebarExplorerMode,
  onClosePreview,
  setSelectedItems,
  axiosInstance,
  API_URL,
  RAG_URL,
  toast: propToast,
  useUpload,
  setIsMobileSidebarOpen,
}) {
  const toast = propToast || {
    success: (msg) => console.log("Success:", msg),
    error: (msg) => console.error("Error:", msg),
    warn: (msg) => console.warn("Warn:", msg),
    info: (msg) => console.log("Info:", msg),
  };

  const [activeFile, setActiveFile] = useState({
    id: propDocumentId,
    parentId: parentDocId ?? propDocumentId,
    versionNum: versionNum || 0,
    isVersion: isVersion || false,
  });

  const activeFileRef = useRef(activeFile);
  useEffect(() => {
    activeFileRef.current = activeFile;
  }, [activeFile]);

  useEffect(() => {
    document.body.classList.add("document-viewer-open");
    return () => {
      document.body.classList.remove("document-viewer-open");
    };
  }, []);

  useEffect(() => {
    setActiveFile((prev) => {
      const nextId = propDocumentId;
      const nextParentId = parentDocId ?? propDocumentId;
      const nextVersionNum = versionNum || 0;
      const nextIsVersion = isVersion || false;

      if (
        prev.id === nextId &&
        prev.parentId === nextParentId &&
        prev.versionNum === nextVersionNum &&
        prev.isVersion === nextIsVersion
      ) {
        return prev;
      }
      return {
        id: nextId,
        parentId: nextParentId,
        versionNum: nextVersionNum,
        isVersion: nextIsVersion,
      };
    });
    setDocumentIdState(propDocumentId);
    setCurrentVersionNum(versionNum || 0);
  }, [propDocumentId, parentDocId, versionNum, isVersion]);

  useEffect(() => {
    if (activeFile?.id) {
      setSummaryText("");
      setDocDetails("");
      setDocumentDetails(null);
      setAiAnswer("");
      setActiveSection(null);
      setDocumentSections([]);
      setDocumentIdState(activeFile.id);
      const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;
      setViewerZoom(isMobile ? 0.5 : 0.8);
      setPdfZoom(1);
      setChatMessages([]);
      if (propFileName && !activeFile.isVersion) {
        setFileName(propFileName);
        setFileUrl(propFileName);
        setFileUrlState(propFileName);
      }
      setExcelData(null);
      setTextContent("");
      setPdfData(null);
      setDocxRendered(false);
      setPptBuffer(null);
      setPptSearchResultsCount(0);
      setShowNavSidebar(false);
      setPptSlidesList([]);
      setCurrentPptSlideIndex(0);
      setSearchQuery("");
      setIsSearchOpen(false);
    }
  }, [activeFile?.id, activeFile?.versionNum, propFileName]);

  const containerRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [fileUrl, setFileUrl] = useState(propFileName || null);
  const [error, setError] = useState("");
  const [blobUrl, setBlobUrl] = useState(null);
  const [mimeType, setMimeType] = useState(null);
  const [fileName, setFileName] = useState(propFileName || "");
  const [excelData, setExcelData] = useState(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [selectedCell, setSelectedCell] = useState(null);
  const [pdfPages, setPdfPages] = useState([]);
  const [pdfData, setPdfData] = useState(null);
  const token = localStorage.getItem("token");
  const [numPages, setNumPages] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [fileUrlState, setFileUrlState] = useState(propFileName || "");
  const [documentIdState, setDocumentIdState] = useState(propDocumentId || null);
  const [patchesMap, setPatchesMap] = useState({});
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");
  const [summaryTextVal, setSummaryText] = useState("");
  const [chatMessages, setChatMessages] = useState([]);
  const [activeSection, setActiveSection] = useState(null);
  const [documentSections, setDocumentSections] = useState([]);
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("aiAssistant");
  const [documentDetails, setDocumentDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [versionsList, setVersionsList] = useState([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [showShareWithinModal, setShowShareWithinModal] = useState(false);
  const [currentVersionNum, setCurrentVersionNum] = useState(versionNum || 0);
  const [aiLoading, setAiLoading] = useState(false);
  const [copyrightText, setCopyrightText] = useState("");
  const [copyrightLoading, setCopyrightLoading] = useState(false);
  const [docxRendered, setDocxRendered] = useState(false);
  const [textContent, setTextContent] = useState("");
  const [pptBuffer, setPptBuffer] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [currentPdfPageObj, setCurrentPdfPageObj] = useState(null);
  const [pdfZoom, setPdfZoom] = useState(1);
  const [viewerZoom, setViewerZoom] = useState(0.8);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [shareItem, setShareItem] = useState({ id: null, type: null });
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [docDetails, setDocDetails] = useState("");

  const effectiveWatermark = useMemo(() => {
    if (copyrightText && copyrightText.trim()) {
      return copyrightText.trim();
    }
    const userObj = (() => {
      try {
        return JSON.parse(localStorage.getItem("user") || "{}");
      } catch (e) {
        return {};
      }
    })();
    return (
      docDetails?.shared_by_email ||
      docDetails?.owner_email ||
      userObj?.email ||
      "© 2026 All rights reserved."
    );
  }, [copyrightText, docDetails]);

  // Ensure watermark is attached directly to each rendered DOCX section/page
  useEffect(() => {
    if (!effectiveWatermark) return;
    const timer = setTimeout(() => {
      const mountNode = document.getElementById("docx-mount");
      if (!mountNode) return;
      const sections = mountNode.querySelectorAll("section.docx");
      sections.forEach((sec) => {
        let wmDiv = sec.querySelector(".docx-page-watermark");
        if (!wmDiv) {
          wmDiv = document.createElement("div");
          wmDiv.className = "docx-page-watermark";
          const wmSpan = document.createElement("span");
          wmSpan.textContent = effectiveWatermark;
          wmDiv.appendChild(wmSpan);
          sec.appendChild(wmDiv);
        } else {
          const span = wmDiv.querySelector("span");
          if (span) span.textContent = effectiveWatermark;
        }
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [effectiveWatermark, loading, blobUrl]);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printFileId, setPrintFileId] = useState(null);
  const [printVersionNum, setPrintVersionNum] = useState(0);
  const [printFileName, setPrintFileName] = useState("");
  const [showSidebar, setShowSidebar] = useState(false);
  const [isComparisonMode, setIsComparisonMode] = useState(false);
  const [comparisonInitialLeftVersion, setComparisonInitialLeftVersion] = useState(null);
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);

  const handleCompareVersion = (version) => {
    setComparisonInitialLeftVersion(version);
    setIsComparisonMode(true);
  };

  const handleCloseComparison = () => {
    setIsComparisonMode(false);
    setComparisonInitialLeftVersion(null);

    // Reset to original document
    const origId = parentDocId || propDocumentId || activeFile?.parentId;
    setActiveFile({
      id: origId,
      parentId: origId,
      versionNum: 0,
      isVersion: false,
    });
    if (propFileName) {
      setFileName(propFileName);
    }
    setDocumentIdState(origId);
    setCurrentVersionNum(0);
    setDocxRendered(false);
    setLoading(true);
    setError("");
    setPreviewRefreshKey((k) => k + 1);
  };

  // Native In-Viewer Full-Text Search State
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [pdfSearchResults, setPdfSearchResults] = useState([]);
  const [textSearchResultsCount, setTextSearchResultsCount] = useState(0);
  const [docxSearchResultsCount, setDocxSearchResultsCount] = useState(0);
  const [pptSearchResultsCount, setPptSearchResultsCount] = useState(0);
  const [showNavSidebar, setShowNavSidebar] = useState(false);
  // Track if ShareModal is open to ensure navigation sidebar is hidden
  const [isShareModalOpen, setIsShareModalOpen] = useState(() => {
    return typeof document !== "undefined" && document.body.classList.contains("share-modal-open");
  });

  useEffect(() => {
    const handleShareModalToggle = (e) => {
      setIsShareModalOpen(Boolean(e.detail?.isOpen));
    };
    window.addEventListener("share-modal-toggle", handleShareModalToggle);
    return () => {
      window.removeEventListener("share-modal-toggle", handleShareModalToggle);
    };
  }, []);
  const [pptSlidesList, setPptSlidesList] = useState([]);
  const [currentPptSlideIndex, setCurrentPptSlideIndex] = useState(0);
  const [isScannedPdf, setIsScannedPdf] = useState(false);
  const [ocrSearchResults, setOcrSearchResults] = useState([]);
  const [isOcrSearching, setIsOcrSearching] = useState(false);
  const [isOcrActive, setIsOcrActive] = useState(false);
  const pdfTextCacheRef = useRef(new Map());

  // Check whether loaded PDF has any digital text layer or is a scanned raster image
  useEffect(() => {
    if (!pdfDoc) {
      setIsScannedPdf(false);
      return;
    }

    let isCancelled = false;
    const inspectPdfText = async () => {
      try {
        let totalItemsFound = 0;
        const pagesToCheck = Math.min(pdfDoc.numPages, 5);
        for (let i = 1; i <= pagesToCheck; i++) {
          let textContent = pdfTextCacheRef.current.get(i);
          if (!textContent) {
            const page = await pdfDoc.getPage(i);
            textContent = await page.getTextContent();
            pdfTextCacheRef.current.set(i, textContent);
          }
          if (textContent && Array.isArray(textContent.items)) {
            const validItems = textContent.items.filter((item) => item.str && item.str.trim());
            totalItemsFound += validItems.length;
          }
        }
        if (!isCancelled) {
          setIsScannedPdf(totalItemsFound === 0);
        }
      } catch (err) {
        if (!isCancelled) setIsScannedPdf(false);
      }
    };

    inspectPdfText();
    return () => {
      isCancelled = true;
    };
  }, [pdfDoc]);

  // Reset OCR search results whenever search query changes
  useEffect(() => {
    setIsOcrActive(false);
    setOcrSearchResults([]);
  }, [searchQuery]);

  // Trigger OCR search for scanned image PDFs
  const handleTriggerOcrSearch = async () => {
    if (!searchQuery || !searchQuery.trim()) return;
    const docId = activeFile?.isVersion ? (activeFile?.parentId || activeFile?.id) : activeFile?.id;
    if (!docId) return;

    setIsOcrSearching(true);
    try {
      const versionParam = activeFile?.isVersion ? `&versionId=${activeFile.id}` : "";
      const res = await axiosInstance.get(
        `/api/documents/ocr-search/${docId}?q=${encodeURIComponent(searchQuery.trim())}${versionParam}`
      );
      const matches = res.data?.matches || [];
      setOcrSearchResults(matches);
      setIsOcrActive(true);
      setActiveMatchIndex(0);
      if (matches.length > 0 && matches[0].pageNum !== currentPage) {
        setCurrentPage(matches[0].pageNum);
      }
    } catch (err) {
      console.error("OCR Search request error:", err);
    } finally {
      setIsOcrSearching(false);
    }
  };

  // Fetch Document Sections for PDF
  useEffect(() => {
    if (!activeFile?.id) {
      setDocumentSections([]);
      setActiveSection(null);
      return;
    }

    let isMounted = true;
    const fetchSections = async () => {
      try {
        setSectionsLoading(true);
        const resolvedId = activeFile.isVersion ? (activeFile.parentId || activeFile.id) : activeFile.id;
        const versionParam = activeFile.isVersion && activeFile.versionNum ? `?versionId=${activeFile.id}` : "";
        const res = await axiosInstance.get(`/api/documents/sections/${resolvedId}${versionParam}`);
        if (isMounted && res.data?.success && Array.isArray(res.data.sections) && res.data.sections.length > 0) {
          setDocumentSections(res.data.sections);
          const initialSec = findSectionForPage(res.data.sections, currentPage || 1);
          if (initialSec) {
            setActiveSection(initialSec);
          }
        }
      } catch (err) {
        // Fallback gracefully to client-side detection in DocumentNavSidebar
      } finally {
        if (isMounted) setSectionsLoading(false);
      }
    };

    fetchSections();

    return () => {
      isMounted = false;
    };
  }, [activeFile?.id, activeFile?.parentId, activeFile?.isVersion, activeFile?.versionNum, mimeType]);

  // Synchronize activeSection with currentPage
  useEffect(() => {
    if (documentSections.length > 0 && currentPage) {
      const sec = findSectionForPage(documentSections, currentPage);
      if (sec) {
        setActiveSection(sec);
      }
    }
  }, [currentPage, documentSections]);

  // Reset search when document or version changes
  useEffect(() => {
    setIsSearchOpen(false);
    setSearchQuery("");
    setActiveMatchIndex(0);
    setPdfSearchResults([]);
    setTextSearchResultsCount(0);
    setDocxSearchResultsCount(0);
    setOcrSearchResults([]);
    setIsOcrActive(false);
    setIsOcrSearching(false);
    pdfTextCacheRef.current.clear();
  }, [activeFile.id, activeFile.parentId, activeFile.versionNum, propDocumentId, previewRefreshKey]);

  // Global Ctrl + F / Cmd + F keyboard shortcut listener
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        e.stopPropagation();
        setIsSearchOpen(true);
      } else if (e.key === "Escape" && isSearchOpen) {
        setIsSearchOpen(false);
        setSearchQuery("");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSearchOpen]);

  // Full-Text PDF Search across all pages
  useEffect(() => {
    if (!pdfDoc || !searchQuery || !searchQuery.trim()) {
      setPdfSearchResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);

    const runPdfSearch = async () => {
      try {
        const query = searchQuery.trim().toLowerCase();
        const matches = [];

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
          if (cancelled) return;
          let textContent = pdfTextCacheRef.current.get(pageNum);
          if (!textContent) {
            try {
              const page = await pdfDoc.getPage(pageNum);
              textContent = await page.getTextContent();
              pdfTextCacheRef.current.set(pageNum, textContent);
            } catch (e) {
              continue;
            }
          }

          if (!textContent || !textContent.items) continue;

          textContent.items.forEach((item, itemIdx) => {
            const text = item.str || "";
            if (!text) return;
            const lower = text.toLowerCase();
            let pos = 0;
            while ((pos = lower.indexOf(query, pos)) !== -1) {
              matches.push({
                id: `pdf-match-${pageNum}-${itemIdx}-${pos}`,
                pageNum,
                itemIdx,
                startIdx: pos,
                length: query.length,
                item,
              });
              pos += query.length;
            }
          });
        }

        if (!cancelled) {
          setPdfSearchResults(matches);
          setActiveMatchIndex(0);
          setIsSearching(false);

          if (matches.length > 0 && matches[0].pageNum !== currentPage) {
            setCurrentPage(matches[0].pageNum);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setIsSearching(false);
        }
      }
    };

    const timer = setTimeout(runPdfSearch, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pdfDoc, searchQuery]);

  // DOCX Full-Text Search in #docx-mount container
  useEffect(() => {
    const mount = containerRef.current?.querySelector("#docx-mount");
    if (!mount || !docxRendered) return;

    // Clear previous marks
    mount.querySelectorAll("mark.snoh-docx-highlight, mark.snoh-docx-highlight-active").forEach((m) => {
      const parent = m.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(m.textContent), m);
        parent.normalize();
      }
    });

    if (!isSearchOpen || !searchQuery || !searchQuery.trim()) {
      setDocxSearchResultsCount(0);
      return;
    }

    const query = searchQuery.trim();
    const walker = document.createTreeWalker(mount, NodeFilter.SHOW_TEXT, null, false);
    const textNodes = [];
    while (walker.nextNode()) {
      if (
        walker.currentNode.parentElement?.tagName !== "SCRIPT" &&
        walker.currentNode.parentElement?.tagName !== "STYLE"
      ) {
        textNodes.push(walker.currentNode);
      }
    }

    const createdMarks = [];
    textNodes.forEach((node) => {
      const text = node.nodeValue;
      if (!text) return;
      const lower = text.toLowerCase();
      const qLower = query.toLowerCase();
      let pos = lower.indexOf(qLower);
      if (pos === -1) return;

      const frag = document.createDocumentFragment();
      let lastPos = 0;
      while (pos !== -1) {
        if (pos > lastPos) {
          frag.appendChild(document.createTextNode(text.substring(lastPos, pos)));
        }
        const mark = document.createElement("mark");
        mark.className =
          "snoh-docx-highlight bg-yellow-300 text-slate-900 rounded-xs px-0.5 transition-all";
        mark.textContent = text.substring(pos, pos + query.length);
        frag.appendChild(mark);
        createdMarks.push(mark);

        lastPos = pos + query.length;
        pos = lower.indexOf(qLower, lastPos);
      }
      if (lastPos < text.length) {
        frag.appendChild(document.createTextNode(text.substring(lastPos)));
      }
      if (node.parentNode) {
        node.parentNode.replaceChild(frag, node);
      }
    });

    setDocxSearchResultsCount(createdMarks.length);
    if (createdMarks.length > 0) {
      const validIndex = Math.min(activeMatchIndex, createdMarks.length - 1);
      createdMarks.forEach((m, idx) => {
        if (idx === validIndex) {
          m.className =
            "snoh-docx-highlight-active bg-amber-400 font-bold text-slate-900 ring-2 ring-amber-500 shadow-xs rounded-xs px-0.5 transition-all";
          m.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }
  }, [docxRendered, searchQuery, activeMatchIndex, isSearchOpen]);

  const isPdfDoc = Boolean(pdfDoc && mimeType?.includes("pdf"));
  const isTextDoc = Boolean(textContent);
  const isDocxDoc = Boolean(docxRendered);
  const isExcelDoc = Boolean(excelData && excelData.length > 0);
  const isPptDoc = Boolean(pptBuffer);

  // Excel Full-Text Search across all sheets
  const excelSearchResults = useMemo(() => {
    if (!excelData || !isSearchOpen || !searchQuery || !searchQuery.trim()) return [];
    const query = searchQuery.trim().toLowerCase();
    const results = [];
    excelData.forEach((sheet, sheetIdx) => {
      (sheet.data || []).forEach((row, rowIdx) => {
        row.forEach((cellVal, colIdx) => {
          if (cellVal !== undefined && cellVal !== null && cellVal !== "") {
            const strVal = String(cellVal).toLowerCase();
            if (strVal.includes(query)) {
              results.push({
                sheetIdx,
                row: rowIdx,
                col: colIdx,
                id: `excel-match-${sheetIdx}-${rowIdx}-${colIdx}`,
              });
            }
          }
        });
      });
    });
    return results;
  }, [excelData, isSearchOpen, searchQuery]);

  const totalMatches = isOcrActive
    ? ocrSearchResults.length
    : isPdfDoc
      ? pdfSearchResults.length
      : isTextDoc
        ? textSearchResultsCount
        : isDocxDoc
          ? docxSearchResultsCount
          : isExcelDoc
            ? excelSearchResults.length
            : isPptDoc
              ? pptSearchResultsCount
              : 0;

  const handleNextMatch = () => {
    if (totalMatches === 0) return;
    const nextIndex = (activeMatchIndex + 1) % totalMatches;
    setActiveMatchIndex(nextIndex);

    if (isOcrActive && ocrSearchResults[nextIndex]) {
      const match = ocrSearchResults[nextIndex];
      if (match.pageNum !== currentPage) {
        setCurrentPage(match.pageNum);
      }
    } else if (isPdfDoc && pdfSearchResults[nextIndex]) {
      const match = pdfSearchResults[nextIndex];
      if (match.pageNum !== currentPage) {
        setCurrentPage(match.pageNum);
      }
    } else if (isExcelDoc && excelSearchResults[nextIndex]) {
      const match = excelSearchResults[nextIndex];
      if (match.sheetIdx !== activeSheet) {
        setActiveSheet(match.sheetIdx);
      }
      setSelectedCell({ row: match.row, col: match.col });
    }
  };

  const handlePrevMatch = () => {
    if (totalMatches === 0) return;
    const prevIndex = (activeMatchIndex - 1 + totalMatches) % totalMatches;
    setActiveMatchIndex(prevIndex);

    if (isOcrActive && ocrSearchResults[prevIndex]) {
      const match = ocrSearchResults[prevIndex];
      if (match.pageNum !== currentPage) {
        setCurrentPage(match.pageNum);
      }
    } else if (isPdfDoc && pdfSearchResults[prevIndex]) {
      const match = pdfSearchResults[prevIndex];
      if (match.pageNum !== currentPage) {
        setCurrentPage(match.pageNum);
      }
    } else if (isExcelDoc && excelSearchResults[prevIndex]) {
      const match = excelSearchResults[prevIndex];
      if (match.sheetIdx !== activeSheet) {
        setActiveSheet(match.sheetIdx);
      }
      setSelectedCell({ row: match.row, col: match.col });
    }
  };

  const currentPdfPageMatches = useMemo(() => {
    if (!isSearchOpen || !pdfSearchResults.length) return [];
    return pdfSearchResults.filter((m) => m.pageNum === currentPage);
  }, [isSearchOpen, pdfSearchResults, currentPage]);

  const activePdfMatchId = isSearchOpen && pdfSearchResults[activeMatchIndex]
    ? pdfSearchResults[activeMatchIndex].id
    : null;

  const currentPdfPageOcrMatches = useMemo(() => {
    if (!isSearchOpen || !isOcrActive || !ocrSearchResults.length) return [];
    return ocrSearchResults.filter((m) => m.pageNum === currentPage);
  }, [isSearchOpen, isOcrActive, ocrSearchResults, currentPage]);

  const activePdfOcrMatchId = isSearchOpen && isOcrActive && ocrSearchResults[activeMatchIndex]
    ? ocrSearchResults[activeMatchIndex].id
    : null;

  const [isWindowFocused, setIsWindowFocused] = useState(() => typeof document !== "undefined" ? document.hasFocus() : true);
  const [isLocked, setIsLocked] = useState(() => {
    const key = `document-screenshot-locked-${propDocumentId}`;
    if (typeof document !== "undefined" && document.hasFocus()) {
      sessionStorage.removeItem(key);
      return false;
    }
    return sessionStorage.getItem(key) === "true";
  });

  const isViewerOnly = () => {
    const key = `document-screenshot-locked-${propDocumentId}`;
    if (sessionStorage.getItem(key) === "true") {
      return true;
    }
    if (!docDetails) {
      if (source === "shared" || isShared) return true;
      return false;
    }
    const role = (docDetails.shared_role || "").toLowerCase();
    if (docDetails.access_type === "shared" && (role === "viewer" || role === "view")) {
      return true;
    }
    return false;
  };

  const canDownloadDocument = () => {
    if (isViewerOnly()) return false;
    const sharedRole = String(docDetails?.shared_role || "").toLowerCase();
    if (sharedRole === "viewer" || sharedRole === "view") return false;

    // Check if user is owner
    if (source === "owner") return true;
    if (docDetails?.access_type === "owner") return true;

    // Check admin
    try {
      if (token) {
        const decoded = jwtDecode(token);
        const userRole = (decoded?.role || "").toLowerCase();
        if (userRole === "super admin" || userRole === "admin") return true;
        const currentUserId = decoded?.userId || decoded?.id;
        if (
          currentUserId &&
          (Number(docDetails?.user_id) === Number(currentUserId) ||
            Number(documentDetails?.user_id) === Number(currentUserId))
        ) {
          return true;
        }
      }
    } catch (e) {}

    return false;
  };

  const previewPaneRef = useRef(null);
  const previewScrollRef = useRef(null);

  const fetchCopyright = async () => {
    try {
      setCopyrightLoading(true);
      const response = await axiosInstance.get("/api/documents/copyright");
      const payload = response.data ?? {};
      const text = typeof payload === "string" ? payload : payload.text || "";

      if (text) {
        setCopyrightText(text);
      } else {
        setCopyrightText("");
      }
    } catch (error) {
      console.error("Error fetching copyright:", error);
    } finally {
      setCopyrightLoading(false);
    }
  };

  useEffect(() => {
    fetchCopyright();
  }, []);

  useEffect(() => {
    if (!isViewerOnly()) return;

    // Prevent context menu, copy, and image dragging
    const preventDefault = (e) => e.preventDefault();
    document.addEventListener("contextmenu", preventDefault);
    document.addEventListener("dragstart", preventDefault);
    document.addEventListener("copy", preventDefault);

    const triggerLockSync = () => {
      const key = `document-screenshot-locked-${propDocumentId}`;
      sessionStorage.setItem(key, "true");
      const overlay = document.getElementById("screenshot-lock-overlay");
      if (overlay) {
        overlay.style.display = "flex";
      }
      const contentEl = previewScrollRef.current;
      if (contentEl) {
        contentEl.style.transition = "none";
        contentEl.style.webkitTransition = "none";
        contentEl.style.filter = "blur(40px)";
        contentEl.style.webkitFilter = "blur(40px)";
      }
    };

    // Clear clipboard on screenshot shortcuts
    const handleKeyDown = async (e) => {
      // Preemptively detect OS/Meta key combined with Shift (Win+Shift)
      if ((e.metaKey && e.shiftKey) || (e.key === "Meta" && e.shiftKey) || (e.key === "Shift" && e.metaKey)) {
        triggerLockSync();
        setIsLocked(true);
        setIsWindowFocused(false);
      }

      // Preemptively detect Ctrl + Shift
      if (e.ctrlKey && e.shiftKey) {
        triggerLockSync();
        setIsLocked(true);
        setIsWindowFocused(false);
      }

      if (e.key === "PrintScreen" || e.keyCode === 44) {
        triggerLockSync();
        setIsLocked(true);
        setIsWindowFocused(false);
        try {
          await navigator.clipboard.writeText("Unauthorized Action - Screenshot Blocked");
        } catch (err) { }
        toast.warning("Screenshots are disabled for viewers of this document.");
      }

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "s" || e.key === "S" || e.key === "4" || e.key === "3")) {
        triggerLockSync();
        setIsLocked(true);
        setIsWindowFocused(false);
        try {
          await navigator.clipboard.writeText("Unauthorized Action - Screenshot Blocked");
        } catch (err) { }
        toast.warning("Screenshots are disabled for viewers of this document.");
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);

    const handleBlur = () => {
      triggerLockSync();
      setIsWindowFocused(false);
      setIsLocked(true);
    };
    const handleFocus = () => {
      setIsWindowFocused(true);
    };

    const handleMouseLeave = () => {
      triggerLockSync();
      setIsWindowFocused(false);
      setIsLocked(true);
    };

    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("mouseleave", handleMouseLeave);

    // Check initial focus state
    if (!document.hasFocus()) {
      setIsWindowFocused(false);
    }

    return () => {
      document.removeEventListener("contextmenu", preventDefault);
      document.removeEventListener("dragstart", preventDefault);
      document.removeEventListener("copy", preventDefault);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, [docDetails]);

  const handlePrintDocument = () => {
    const fileId = activeFile.isVersion ? activeFile.id : activeFile.parentId;
    if (!fileId) return;

    setPrintFileId(fileId);
    setPrintVersionNum(activeFile.versionNum || 0);
    setPrintFileName(fileName || "Document");
    setShowPrintModal(true);
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
        handlePrintDocument();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [activeFile]);



  useEffect(() => {
    const fetchFilename = async () => {
      try {
        const idToUse = activeFile.id;
        const vNumToUse = activeFile.versionNum;

        const endpoint = `/api/documents/getFileName/${idToUse}`;
        const params = { versionNum: vNumToUse };
        const response = await axiosInstance.get(endpoint, { params });

        setFileUrl(response.data.filename);
        setFileName(response.data.filename);
        setFileUrlState(response.data.filename);
      } catch (err) {
        console.error("❌ Error fetching filename:", err);
        setError(err.response ? err.response.data.message : "Failed to fetch storage name");
      }
    };

    if (propDocumentId) {
      fetchFilename();
    }
  }, [activeFile.id, activeFile.versionNum, propDocumentId, previewRefreshKey]);


  useEffect(() => {
    if (!activeFile || !activeFile.id) return;

    let mounted = true;
    let cancelled = false;

    setLoading(true);
    setError("");

    const fetchAndRender = async () => {
      try {
        const fileId = activeFile.isVersion ? activeFile.id : activeFile.parentId;

        const res = await axiosInstance.get(`/api/documents/fetchSingleDoc/${fileId}`, {
          responseType: "arraybuffer",
          headers: { Authorization: `Bearer ${token}` },
          params: {
            versionNum: activeFile.versionNum || 0,
            isVersion: activeFile.isVersion ? "true" : "false",
            isShared: isShared ? "true" : (source === "shared" ? "true" : "false"),
            source: source || (isShared ? "shared" : ""),
            sharedId: sharedId || undefined,
          },
        });

        if (!mounted) return;

        const contentType = (res.headers["content-type"] || "").toLowerCase();
        const disposition = res.headers["content-disposition"] || "";
        const buffer = res.data;

        let headerFilename = "";
        const filenameMatch = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
        if (filenameMatch && filenameMatch[1]) {
          headerFilename = decodeURIComponent(filenameMatch[1].trim());
        }

        if (headerFilename) {
          setFileName(headerFilename);
          setFileUrl(headerFilename);
          setFileUrlState(headerFilename);
        } else if (propFileName) {
          setFileName(propFileName);
          setFileUrl(propFileName);
          setFileUrlState(propFileName);
        }

        const effectiveName = (
          headerFilename ||
          propFileName ||
          fileName ||
          fileUrlState ||
          activeFile?.filename ||
          activeFile?.name ||
          ""
        ).toLowerCase();

        setMimeType(contentType);
        setDocxRendered(false);
        setPdfDoc(null);
        setCurrentPdfPageObj(null);
        setNumPages(null);
        setCurrentPage(1);

        if (blobUrl) {
          URL.revokeObjectURL(blobUrl);
          setBlobUrl(null);
        }

        setExcelData(null);
        setPdfPages([]);
        setPdfData(null);
        setTextContent("");
        setPptBuffer(null);
        setViewerZoom(0.8);

        const isTextPlain =
          contentType.includes("text/plain") ||
          /\.(txt|json|html|xml|js|jsx|ts|tsx|css|md|yaml|yml|ini|conf|log)$/i.test(effectiveName);

        // Check if file is PDF (checked first so masked/burned PDFs override original extensions)
        const isPdf = contentType.includes("pdf") || effectiveName.endsWith(".pdf");

        // Check if file is a PowerPoint Presentation (.pptx / .ppt)
        const isPptxOrPpt =
          !isPdf &&
          !isTextPlain &&
          (contentType.includes("presentationml") ||
            contentType.includes("powerpoint") ||
            contentType.includes("presentation") ||
            effectiveName.endsWith(".pptx") ||
            effectiveName.endsWith(".ppt"));

        // Check if file is Word (.docx / .doc)
        const isDocxOrDoc =
          !isPdf &&
          !isTextPlain &&
          (contentType.includes("wordprocessingml.document") ||
            contentType.includes("msword") ||
            effectiveName.endsWith(".docx") ||
            effectiveName.endsWith(".doc"));

        // Check if file is Excel / Spreadsheet (.xlsx / .xls / .csv)
        const isExcelOrCsv =
          !isPdf &&
          !isTextPlain &&
          (contentType.includes("spreadsheetml") ||
            contentType.includes("excel") ||
            contentType.includes("text/csv") ||
            effectiveName.endsWith(".xlsx") ||
            effectiveName.endsWith(".xls") ||
            effectiveName.endsWith(".csv"));

        // Check if file is an Image
        const isImage =
          contentType.startsWith("image/") ||
          /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(effectiveName);

        if (isPdf) {
          setMimeType("application/pdf");
          setPdfData(new Uint8Array(buffer));
        } else if (isPptxOrPpt) {
          setViewerZoom(1);
          setPptBuffer(buffer);
          setLoading(false);
        } else if (isDocxOrDoc) {
          const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;
          setViewerZoom(isMobile ? 0.5 : 0.8);
          setTimeout(async () => {
            if (cancelled || !mounted) return;
            const mountNode = containerRef.current?.querySelector("#docx-mount");
            if (!mountNode) {
              console.warn("⚠️ Docx mount node not found in DOM, retrying...");
              return;
            }
            try {
              mountNode.innerHTML = "";
              await renderAsync(buffer, mountNode, null, {
                experimental: false,
                inWrapper: true,
                ignoreWidth: false,
                breakPages: true,
                ignoreLastRenderedPageBreak: true,
              });
              if (effectiveWatermark) {
                mountNode.querySelectorAll("section.docx").forEach((sec) => {
                  if (!sec.querySelector(".docx-page-watermark")) {
                    const wmDiv = document.createElement("div");
                    wmDiv.className = "docx-page-watermark";
                    const wmSpan = document.createElement("span");
                    wmSpan.textContent = effectiveWatermark;
                    wmDiv.appendChild(wmSpan);
                    sec.appendChild(wmDiv);
                  }
                });
              }
              setDocxRendered(true);
              setLoading(false);
            } catch (renderErr) {
              console.error("❌ Docx rendering failed:", renderErr);
              setError("Failed to render document preview");
            }
          }, 100);
        } else if (isExcelOrCsv) {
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

              return {
                name: sheetName,
                data: filled,
                colWidths: colWidths,
                maxColumns: maxCols,
              };
            });

            setExcelData(sheetsData);
            setTimeout(() => {
              setLoading(false);
            }, 100);
          } catch (xlsxErr) {
            console.error("Excel parse failed:", xlsxErr);
            setError("Failed to parse spreadsheet data");
          }
        } else if (isImage) {
          const blob = new Blob([buffer], { type: contentType || "image/png" });
          const url = URL.createObjectURL(blob);
          setBlobUrl(url);
          setLoading(false);
        } else if (
          contentType.includes("text/plain") ||
          contentType.includes("application/json") ||
          contentType.includes("text/html") ||
          contentType.includes("text/css") ||
          contentType.includes("javascript") ||
          contentType.includes("xml") ||
          /\.(txt|json|html|xml|js|jsx|ts|tsx|css|md|yaml|yml|ini|conf|log)$/i.test(effectiveName)
        ) {
          const decoder = new TextDecoder("utf-8");
          let text = decoder.decode(buffer);
          if (contentType.includes("application/json") || effectiveName.endsWith(".json")) {
            try {
              text = JSON.stringify(JSON.parse(text), null, 2);
            } catch (e) { }
          }
          setTextContent(text);
          setLoading(false);
        } else {
          // Fallback: Check if the buffer is a ZIP containing presentation/word/excel files
          try {
            const uint8 = new Uint8Array(buffer);
            const isZip = uint8.length > 4 && uint8[0] === 0x50 && uint8[1] === 0x4B && uint8[2] === 0x03 && uint8[3] === 0x04;
            if (isZip) {
              const zip = await JSZip.loadAsync(buffer);
              if (zip.file("ppt/presentation.xml") || Object.keys(zip.files).some(k => k.startsWith("ppt/"))) {
                setViewerZoom(1);
                setPptBuffer(buffer);
                setLoading(false);
                return;
              }
            }
          } catch (zipProbeErr) { }

          const fallbackId = activeFile.isVersion ? activeFile.id : activeFile.parentId;
          const url = `${API_URL}/api/documents/download/${fallbackId}`;
          setBlobUrl(url);
          setLoading(false);
        }
      } catch (err) {
        console.error("❌ Preview render failed:", err);
        if (mounted) {
          const errMsg = err.response?.data?.message || err.response?.data?.error || err.message || "Failed to render document preview";
          setError(`Failed to render document preview: ${errMsg}`);
        }
      }
    };

    fetchAndRender();

    const fileData = {
      id: activeFile.isVersion ? activeFile.id : activeFile.parentId,
      isVersion: activeFile.isVersion,
      version_number: activeFile.versionNum || 0,
    };

    // Pre-fetch details (owner, size, cached metadata) on document load without auto-triggering summary text
    handleGetDetails?.(fileData);

    return () => {
      mounted = false;
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [activeFile.id, activeFile.parentId, activeFile.versionNum, activeFile.isVersion, previewRefreshKey, API_URL, token]);



  const isInvalidContent = (text) => {
    if (!text || typeof text !== "string") return true;
    const lower = text.toLowerCase();
    return (
      lower.includes("traceback (most recent call last)") ||
      lower.includes("modulenotfounderror") ||
      lower.includes("file processing failed") ||
      lower.includes("python exited with code")
    );
  };

  const handleGetSummary = async (fileObj, forceRegenerate = false) => {
    if (!fileObj?.id) return null;
    const tokenVal = localStorage.getItem("token");

    const isVersion =
      fileObj.isVersion === true ||
      fileObj.isVersion === 1 ||
      fileObj.file_type === "version" ||
      (fileObj.document_id && String(fileObj.document_id) !== String(fileObj.id));

    const endpoint = isVersion
      ? `/api/documents/version-summary/${fileObj.id}`
      : `/api/documents/summary/${fileObj.id}`;

    const currentResolvedId = activeFileRef.current?.isVersion
      ? activeFileRef.current.id
      : (activeFileRef.current?.parentId || activeFileRef.current?.id);

    const isCurrentFile =
      String(fileObj.id) === String(currentResolvedId) ||
      String(fileObj.id) === String(activeFileRef.current?.id) ||
      String(fileObj.id) === String(activeFileRef.current?.parentId);

    try {
      setSummaryLoading(true);
      setActiveSection("summary");

      // 1. If not forcing regenerate, ALWAYS check if existing summary is in DB or memory first
      if (!forceRegenerate) {
        // Fast-path: In-memory cache
        if (summaryTextVal && !isInvalidContent(summaryTextVal)) {
          setSummaryLoading(false);
          return {
            summary: summaryTextVal,
            metadata: documentDetails?.metadata || docDetails?.metadata,
            file_type: documentDetails?.file_type || docDetails?.file_type,
            cached: true,
          };
        }
        if (documentDetails?.summary && !isInvalidContent(documentDetails.summary)) {
          setSummaryText(documentDetails.summary);
          setSummaryLoading(false);
          return {
            summary: documentDetails.summary,
            metadata: documentDetails.metadata,
            file_type: documentDetails.file_type,
            cached: true,
          };
        }
        if (docDetails?.summary && !isInvalidContent(docDetails.summary)) {
          setSummaryText(docDetails.summary);
          setSummaryLoading(false);
          return {
            summary: docDetails.summary,
            metadata: docDetails.metadata,
            file_type: docDetails.file_type,
            cached: true,
          };
        }

        // Try existing summary endpoint (GET from DB)
        try {
          const existing = await axiosInstance.get(endpoint, {
            headers: { Authorization: `Bearer ${tokenVal}` },
            validateStatus: (status) => status < 500,
          });

          if (existing.status === 200 && existing.data?.summary && !isInvalidContent(existing.data.summary)) {
            if (isCurrentFile) {
              setSummaryText(existing.data.summary);
              if (existing.data?.metadata) {
                setDocumentDetails((prev) => ({
                  ...(prev || {}),
                  metadata: existing.data.metadata,
                  file_type: existing.data.file_type || prev?.file_type,
                  summary: existing.data.summary,
                }));
                setDocDetails((prev) => {
                  const base = typeof prev === "object" && prev !== null ? prev : {};
                  return {
                    ...base,
                    metadata: existing.data.metadata,
                    file_type: existing.data.file_type || base?.file_type,
                    summary: existing.data.summary,
                  };
                });
              }
              setSummaryLoading(false);
            }
            return existing.data;
          }
        } catch (fetchErr) {
          console.warn("Existing summary fetch check:", fetchErr.message);
        }

        // Also check details endpoint which might already contain the cached summary in DB
        try {
          const detailsEndpoint = isVersion
            ? `/api/documents/version-details/${fileObj.id}`
            : `/api/documents/${fileObj.id}/details`;

          const detailsRes = await axiosInstance.get(detailsEndpoint, {
            headers: { Authorization: `Bearer ${tokenVal}` },
            validateStatus: (status) => status < 500,
          });

          if (detailsRes.status === 200 && detailsRes.data?.summary && !isInvalidContent(detailsRes.data.summary)) {
            if (isCurrentFile) {
              setSummaryText(detailsRes.data.summary);
              setDocumentDetails(detailsRes.data);
              setDocDetails(detailsRes.data);
              setSummaryLoading(false);
            }
            return {
              summary: detailsRes.data.summary,
              metadata: detailsRes.data.metadata,
              file_type: detailsRes.data.file_type,
              cached: true,
            };
          }
        } catch (detailsErr) {
          console.warn("Details summary check:", detailsErr.message);
        }
      }

      // 2. Do NOT call POST /api/documents/summary. Summary and metadata are already stored in DB during upload.
      setSummaryLoading(false);
      return {
        summary: summaryTextVal || documentDetails?.summary || docDetails?.summary || "",
        metadata: documentDetails?.metadata || docDetails?.metadata || {},
        file_type: documentDetails?.file_type || docDetails?.file_type || "",
        cached: true,
      };
    } catch (error) {
      console.error("❌ Summary retrieval failed:", error);
      setSummaryLoading(false);
      return null;
    }
  };

  const handleGetDetails = async (fileObj) => {
    try {
      if (!fileObj || !fileObj.id) return;
      const tokenVal = localStorage.getItem("token");

      setDetailsLoading(true);
      let endpoint;

      const isVersion =
        fileObj.isVersion === true ||
        fileObj.isVersion === 1 ||
        fileObj.file_type === "version" ||
        (fileObj.document_id && String(fileObj.document_id) !== String(fileObj.id));

      if (isVersion) {
        endpoint = `/api/documents/version-details/${fileObj.id}`;
      } else {
        endpoint = `/api/documents/${fileObj.id}/details`;
      }

      const response = await axiosInstance.get(endpoint, {
        headers: { Authorization: `Bearer ${tokenVal}` },
      });

      const currentResolvedId = activeFileRef.current?.isVersion
        ? activeFileRef.current.id
        : (activeFileRef.current?.parentId || activeFileRef.current?.id);

      const isCurrentFile =
        String(fileObj.id) === String(currentResolvedId) ||
        String(fileObj.id) === String(activeFileRef.current?.id) ||
        String(fileObj.id) === String(activeFileRef.current?.parentId);

      if (isCurrentFile) {
        setDocumentDetails(response.data);
        setDocDetails(response.data);

        // Pre-populate summaryText if already generated in database!
        if (response.data?.summary && !isInvalidContent(response.data.summary)) {
          setSummaryText(response.data.summary);
        }
      }
      return response.data;
    } catch (error) {
      console.error("❌ Error fetching details:", error);
      return null;
    } finally {
      setDetailsLoading(false);
    }
  };

  const getFileData = () => {
    if (!activeFile || !activeFile.id) return null;

    const resolvedId = activeFile.isVersion ? activeFile.id : activeFile.parentId;

    return {
      id: resolvedId,
      document_id: activeFile.parentId,
      isVersion: activeFile.isVersion,
      version_number: activeFile.versionNum,
      file_type: activeFile.isVersion ? "version" : "original",
      share_id: resolvedId,
    };
  };

  const formatFileSize = (bytes) => {
    if (!bytes) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  };

  const handleShareClick = () => {
    const data = getShareFileData();
    setShareItem({
      id: data.id,
      type: "file",
      isVersion: data.isVersion,
      versionNumber: data.version_number,
      filename: data.filename,
    });
    setShowShareWithinModal(true);
  };

  const fetchVersions = async () => {
    try {
      const fileData = getFileData();
      if (!fileData?.document_id) return;

      setVersionsLoading(true);
      const docId = fileData.document_id;
      const endpoint = `/api/documents/versions/${docId}?document_id=${docId}`;

      const response = await axiosInstance.get(endpoint);
      setVersionsList(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.warn("Could not fetch version history for document:", error?.message);
      // Gracefully fallback to empty array without firing error toast
      setVersionsList([]);
    } finally {
      setVersionsLoading(false);
    }
  };

  useEffect(() => {
    if (!activeFile?.parentId) return;
    fetchVersions();

    const handleVersionUpdate = (data) => {
      const fileData = getFileData();
      const currentDocId = fileData?.document_id || activeFile?.parentId;
      if (!data?.documentId || Number(data.documentId) === Number(currentDocId)) {
        fetchVersions();
      }
    };

    const cleanup = subscribeDocumentUpdates(handleVersionUpdate);
    return cleanup;
  }, [activeFile?.parentId, activeFile?.id]);

  const getShareFileData = () => {
    const isVersionActive = activeFile.isVersion;
    return {
      id: activeFile.id,
      document_id: activeFile.parentId,
      isVersion: isVersionActive,
      version_number: activeFile.versionNum || 0,
      file_type: isVersionActive ? "version" : "original",
      filename: fileName || "Document",
    };
  };

  const handleVersionClick = (version) => {
    setError("");
    setLoading(true);

    setSummaryText("");
    setAiAnswer("");
    setActiveSection(null);

    const isOriginal = version.tag === "original" || version.version_number === 0;
    const resolvedParentId = parentDocId ?? version.document_id;

    const newActiveFile = {
      id: isOriginal ? resolvedParentId : version.id,
      parentId: resolvedParentId,
      versionNum: isOriginal ? 0 : version.version_number,
      isVersion: !isOriginal,
    };

    if (version.filename || version.version_filename || version.name) {
      setFileName(version.filename || version.version_filename || version.name);
    } else if (isOriginal && propFileName) {
      setFileName(propFileName);
    }

    setActiveFile(newActiveFile);
  };

  const getCurrentFileData = () => {
    const isVersion =
      currentVersionNum !== undefined && currentVersionNum !== null && currentVersionNum !== 0;

    let documentId = isVersion ? propDocumentId : parentDocId || propDocumentId;

    return {
      id: documentId,
      document_id: parentDocId || propDocumentId,
      isVersion: isVersion,
      version_number: currentVersionNum || 0,
      file_type: isVersion ? "version" : "original",
    };
  };

  const handleAskQuestion = async () => {
    if (!aiQuestion.trim()) return;

    const questionText = aiQuestion.trim();
    setChatMessages((prev) => [...prev, { sender: "user", text: questionText }]);
    setAiQuestion("");
    setAiLoading(true);
    setAiAnswer(null);

    try {
      const currentFileData = getFileData();
      const currentFileId = currentFileData.id;

      const res = await axiosInstance.post(`${RAG_URL}/generate-query`, {
        question: questionText,
        file_ids: [currentFileId],
      });

      const responseText = res.data.message || "No response";

      setChatMessages((prev) => [
        ...prev,
        { sender: "ai", text: responseText }
      ]);
      setAiAnswer(responseText);
    } catch (error) {
      console.error("Error:", error);
      setChatMessages((prev) => [
        ...prev,
        { sender: "ai", text: "⚠️ Error fetching response" }
      ]);
      setAiAnswer("⚠️ Error fetching response");
    } finally {
      setAiLoading(false);
    }
  };

  const handleDownloadCurrent = async () => {
    if (!canDownloadDocument()) {
      toast.error("Download is not permitted in viewer mode.");
      return;
    }
    try {
      const fileId = activeFile.isVersion ? activeFile.id : activeFile.parentId;
      const endpoint = activeFile.isVersion
        ? `/api/documents/download-version/${fileId}`
        : `/api/documents/download/${fileId}`;

      const res = await axiosInstance.get(endpoint, {
        responseType: "blob",
        headers: { Authorization: `Bearer ${token}` },
        params: {
          versionNum: activeFile.versionNum || 0,
          isVersion: activeFile.isVersion ? "true" : "false",
          isVersionNahiHai: activeFile.isVersion ? "false" : "true",
        },
      });

      if (res.status === 202) {
        const text = await res.data.text();
        const obj = JSON.parse(text);
        showApprovalToast(obj.message || "This action requires approval.");
        return;
      }

      const blob =
        res.data instanceof Blob
          ? res.data
          : new Blob([res.data], { type: mimeType || "application/octet-stream" });

      // Determine downloaded filename from Content-Disposition header if available
      let dlName = "";
      const disposition =
        res.headers?.["content-disposition"] ||
        (typeof res.headers?.get === "function" ? res.headers.get("content-disposition") : "") ||
        "";
      if (disposition && disposition.indexOf("filename") !== -1) {
        const filenameMatch = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
        if (filenameMatch && filenameMatch[1]) {
          dlName = decodeURIComponent(filenameMatch[1].trim().replace(/^["']|["']$/g, ""));
        }
      }
      if (!dlName) {
        if (activeFile.isVersion && activeFile.versionNum) {
          const currentName = fileName || `document-${fileId}`;
          const extMatch = currentName.match(/\.[^.]+$/);
          const ext = extMatch ? extMatch[0] : "";
          const base = ext ? currentName.slice(0, -ext.length) : currentName;
          dlName = currentName.includes(`-v${activeFile.versionNum}`)
            ? currentName
            : `${base}-v${activeFile.versionNum}${ext}`;
        } else {
          dlName = fileName || `document-${fileId}`;
        }
      }

      // Sanitize illegal filesystem characters
      let safeName = (dlName || fileName || `document-${fileId}`)
        .replace(/[\\/:*?"<>|]/g, "_")
        .replace(/^_+|_+$/g, "")
        .trim();

      // Ensure file has a proper extension
      if (!/\.[a-zA-Z0-9]+$/.test(safeName)) {
        let ext = "";
        if (fileName && /\.[a-zA-Z0-9]+$/.test(fileName)) {
          ext = fileName.match(/\.[a-zA-Z0-9]+$/)[0];
        } else if (mimeType?.includes("pdf")) {
          ext = ".pdf";
        } else if (mimeType?.includes("word") || mimeType?.includes("docx") || mimeType?.includes("officedocument")) {
          ext = ".docx";
        } else if (mimeType?.includes("sheet") || mimeType?.includes("excel") || mimeType?.includes("xlsx")) {
          ext = ".xlsx";
        } else if (mimeType?.includes("presentation") || mimeType?.includes("powerpoint") || mimeType?.includes("pptx")) {
          ext = ".pptx";
        } else if (mimeType?.includes("png")) {
          ext = ".png";
        } else if (mimeType?.includes("jpeg") || mimeType?.includes("jpg")) {
          ext = ".jpg";
        } else if (mimeType?.includes("csv")) {
          ext = ".csv";
        }
        if (ext) {
          safeName = `${safeName}${ext}`;
        }
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.style.display = "none";
      link.href = url;
      link.setAttribute("download", safeName);
      link.download = safeName;
      document.body.appendChild(link);
      link.click();

      // Delayed cleanup ensures Chromium finishes binding filename & metadata before revocation
      setTimeout(() => {
        try {
          link.remove();
          URL.revokeObjectURL(url);
        } catch (e) { }
      }, 15000);
    } catch (err) {
      console.error("❌ Download failed:", err);
      const errMsg = err.response?.data?.message || err.message || "Failed to download document";
      toast.error(errMsg);
    }
  };

  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 2;
  const STEP_ZOOM = 0.1;
  const isPdfFile = mimeType?.includes("pdf");
  const currentZoom = isPdfFile ? pdfZoom : viewerZoom;
  const displayedZoom = Math.round((currentZoom || 1) * 100);

  const handleZoomOut = () => {
    if (!mimeType) return;
    if (isPdfFile) {
      setPdfZoom((z) => Math.max(MIN_ZOOM, Number((z - STEP_ZOOM).toFixed(2))));
    } else {
      setViewerZoom((z) => Math.max(MIN_ZOOM, Number((z - STEP_ZOOM).toFixed(2))));
    }
  };

  const handleZoomIn = () => {
    if (!mimeType) return;
    if (isPdfFile) {
      setPdfZoom((z) => Math.min(MAX_ZOOM, Number((z + STEP_ZOOM).toFixed(2))));
    } else {
      setViewerZoom((z) => Math.min(MAX_ZOOM, Number((z + STEP_ZOOM).toFixed(2))));
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await previewPaneRef.current?.requestFullscreen?.();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.error("Fullscreen toggle failed:", err);
    }
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  // Real-time masking update listener: re-renders the document if masking configuration changes
  useEffect(() => {
    const handleMaskingUpdate = () => {
      setPreviewRefreshKey((k) => k + 1);
    };

    window.addEventListener("maskingConfigChanged", handleMaskingUpdate);
    if (socket && typeof socket.on === "function") {
      socket.on("maskingConfigUpdated", handleMaskingUpdate);
    }

    return () => {
      window.removeEventListener("maskingConfigChanged", handleMaskingUpdate);
      if (socket && typeof socket.off === "function") {
        socket.off("maskingConfigUpdated", handleMaskingUpdate);
      }
    };
  }, []);

  useEffect(() => {
    const isPdfFile = mimeType?.includes("pdf") || String(fileName || "").toLowerCase().endsWith(".pdf");
    if (!pdfData || !isPdfFile) return;

    let cancelled = false;

    const loadPdf = async () => {
      try {
        const loadingTask = pdfjsLib.getDocument({
          data: pdfData,
          isEvalSupported: false,
        });
        const pdf = await loadingTask.promise;

        if (cancelled) return;

        setPdfDoc(pdf);
        setNumPages(pdf.numPages);
        const firstPage = await pdf.getPage(1);
        const firstViewport = firstPage.getViewport({ scale: 1 });
        const containerWidth = previewScrollRef.current?.clientWidth || 900;
        const availableWidth = Math.max(320, containerWidth - 56);
        const fitScale = Math.min(
          0.95,
          Math.max(0.5, (availableWidth / firstViewport.width) * 0.9)
        );
        setPdfZoom(Number(fitScale.toFixed(2)));
        setCurrentPage(1);
        setError("");
      } catch (e) {
        console.error("❌ PDF load failed:", e);
        const message = e?.message ? `Failed to load PDF (${e.message})` : "Failed to load PDF";
        setError(message);
        setLoading(false);
      }
    };

    loadPdf();

    return () => {
      cancelled = true;
    };
  }, [pdfData, mimeType]);

  useEffect(() => {
    if (!pdfDoc) return;

    let cancelled = false;

    const fetchPage = async () => {
      try {
        const page = await pdfDoc.getPage(currentPage);
        const viewport = page.getViewport({ scale: pdfZoom });

        if (!cancelled) {
          setCurrentPdfPageObj({ page, viewport, pageNumber: currentPage });
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              setLoading(false);
            });
          });
        }
      } catch (error) {
        console.error("Error loading specific page", error);
        const message = error?.message
          ? `Failed to load PDF page (${error.message})`
          : "Failed to load PDF page";
        setError(message);
        setLoading(false);
      }
    };

    fetchPage();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage, pdfZoom]);



  return (
    <div className="flex h-full min-h-0 w-full bg-white text-left relative">
      {showPrintModal && (
        <PrintModal
          isOpen={showPrintModal}
          onClose={() => setShowPrintModal(false)}
          fileId={printFileId}
          versionNum={printVersionNum}
          fileName={printFileName}
          axiosInstance={axiosInstance}
        />
      )}
      <div
        ref={previewPaneRef}
        className="flex min-w-0 flex-1 flex-col overflow-hidden border-r border-[#e9edf5] bg-white relative"
      >
        {isViewerOnly() && (
          <div
            id="screenshot-lock-overlay"
            style={{ display: (isLocked || !isWindowFocused) ? "flex" : "none" }}
            className="absolute inset-0 bg-gray-900/60 z-[99999] flex flex-col items-center justify-center text-center p-6 select-none pointer-events-auto"
          >
            <div className="bg-white/95 rounded-[24px] p-8 shadow-2xl flex flex-col items-center gap-4 max-w-xs border border-gray-100/50">
              <svg className="w-12 h-12 text-red-500 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m0 0v3m0-3h3m-3 0H9m12-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div>
                <h4 className="text-[14px] font-bold text-gray-800 tracking-tight font-sans">Screenshot Protection</h4>
                <p className="text-[11.5px] text-gray-500 mt-1.5 leading-relaxed font-sans">This document is protected. Content is blurred when focus is lost or capture is detected.</p>
              </div>
              <button
                onClick={() => {
                  const key = `document-screenshot-locked-${propDocumentId}`;
                  sessionStorage.removeItem(key);
                  setIsLocked(false);
                  setIsWindowFocused(true);
                  const overlay = document.getElementById("screenshot-lock-overlay");
                  if (overlay) overlay.style.display = "none";
                  const contentEl = previewScrollRef.current;
                  if (contentEl) {
                    contentEl.style.transition = "";
                    contentEl.style.webkitTransition = "";
                    contentEl.style.filter = "";
                    contentEl.style.webkitFilter = "";
                  }
                }}
                className="w-full mt-2 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[12px] font-bold shadow-md transition duration-150"
              >
                Resume Viewing
              </button>
            </div>
          </div>
        )}
        <div className="flex items-center border-b border-[#e2e8f0] bg-white px-3 sm:px-4 py-2 shrink-0 shadow-xs">
          <div className="flex w-full items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
              <button
                onClick={() => {
                  if (onClose) onClose();
                  if (onClosePreview) onClosePreview();
                }}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gray-200 text-gray-700 transition hover:bg-gray-100 hover:text-gray-900 cursor-pointer shadow-xs"
                title="Go back"
                type="button"
              >
                <ArrowLeft size={16} />
              </button>

              {/* Toggle Left Navigation Sidebar (Thumbnails & Outline) */}
              <button
                onClick={() => setShowNavSidebar((prev) => !prev)}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-[11px] font-bold transition cursor-pointer shadow-xs shrink-0 ${showNavSidebar
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                title={showNavSidebar ? "Hide Navigation Sidebar" : "Page Thumbnails & Outline"}
                type="button"
              >
                <PanelLeft size={14} className={showNavSidebar ? "text-blue-600" : "text-gray-600"} />
                <span className="hidden sm:inline text-[11px]">Pages & Outline</span>
              </button>

              {/* Mobile/Tablet Toggle Main Left Sidebar Button */}
              {setIsMobileSidebarOpen && (
                <button
                  onClick={() => setIsMobileSidebarOpen(true)}
                  className="lg:hidden inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 px-2 sm:px-2.5 text-[11px] font-semibold text-gray-700 shadow-xs cursor-pointer shrink-0 transition"
                  title="Open Folder Sidebar"
                  type="button"
                >
                  <Folder size={14} className="text-amber-500 fill-amber-500/20" />
                  <span className="text-[11px]">Sidebar</span>
                </button>
              )}

              <div className="hidden lg:flex items-center gap-1.5 sm:gap-2 min-w-0">
                <span className="truncate text-[12px] sm:text-[13.5px] font-bold text-gray-900 max-w-[300px] md:max-w-[480px]" title={fileName}>
                  {fileName || "Document"}
                </span>
                {activeFile.isVersion && (
                  <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full shrink-0">
                    v{activeFile.versionNum}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Zoom Controls */}
              <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg p-0.5 shadow-xs">
                <button
                  onClick={handleZoomOut}
                  disabled={!mimeType || currentZoom <= MIN_ZOOM}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition cursor-pointer ${!mimeType || currentZoom <= MIN_ZOOM
                      ? "cursor-not-allowed text-gray-300"
                      : "text-gray-600 hover:bg-white hover:text-gray-900"
                    }`}
                  title="Zoom out"
                  type="button"
                >
                  <Minus size={13} />
                </button>
                <div className="inline-flex h-7 min-w-[46px] sm:min-w-[52px] items-center justify-center bg-white rounded border border-gray-200/60 px-1 text-[10px] font-bold text-gray-700">
                  {displayedZoom}%
                </div>
                <button
                  onClick={handleZoomIn}
                  disabled={!mimeType || currentZoom >= MAX_ZOOM}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition cursor-pointer ${!mimeType || currentZoom >= MAX_ZOOM
                      ? "cursor-not-allowed text-gray-300"
                      : "text-gray-600 hover:bg-white hover:text-gray-900"
                    }`}
                  title="Zoom in"
                  type="button"
                >
                  <Plus size={13} />
                </button>
              </div>

              {/* In-Viewer Full-Text Search Button */}
              <button
                onClick={() => {
                  setIsSearchOpen((prev) => !prev);
                }}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 sm:px-3 text-[11px] font-bold transition-all cursor-pointer shadow-xs ${isSearchOpen
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                title="Search in document (Ctrl + F)"
                type="button"
              >
                <Search size={13} className={isSearchOpen ? "text-white" : "text-slate-600"} />
                <span className="hidden sm:inline text-[11px]">Find</span>
              </button>

              {/* Split-Screen Document Comparison Button */}
              <button
                onClick={() => {
                  if (isComparisonMode) {
                    handleCloseComparison();
                  } else {
                    setIsComparisonMode(true);
                  }
                }}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 sm:px-3 text-[11px] font-bold transition-all cursor-pointer shadow-xs ${isComparisonMode
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-indigo-200 bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100"
                  }`}
                title={isComparisonMode ? "Exit Split View" : "Split-Screen Document Comparison View"}
                type="button"
              >
                <Columns2 size={13} className={isComparisonMode ? "text-white" : "text-indigo-600"} />
                <span className="hidden sm:inline text-[11px]">
                  {isComparisonMode ? "Exit Compare" : "Compare"}
                </span>
              </button>

              {/* Action Buttons */}
              {canDownloadDocument() && (
                <button
                  onClick={handleDownloadCurrent}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 transition hover:bg-gray-50 hover:text-gray-900 cursor-pointer shadow-xs"
                  title="Download"
                  type="button"
                >
                  <Download size={14} />
                </button>
              )}
              <button
                onClick={handlePrintDocument}
                className="hidden xs:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 transition hover:bg-gray-50 hover:text-gray-900 cursor-pointer shadow-xs"
                title="Print"
                type="button"
              >
                <Printer size={14} />
              </button>
              <button
                onClick={toggleFullscreen}
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 transition hover:bg-gray-50 hover:text-gray-900 cursor-pointer shadow-xs"
                title={isFullscreen ? "Exit full view" : "Full view"}
                type="button"
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>

              {/* Mobile/Tablet AI & Details Drawer Toggle Button */}
              <button
                onClick={() => setShowSidebar(!showSidebar)}
                className={`lg:hidden inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 sm:px-3 text-[11px] font-bold transition-all cursor-pointer shadow-xs ${showSidebar
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-blue-200 bg-blue-50/80 text-blue-700 hover:bg-blue-100"
                  }`}
                title={showSidebar ? "Close AI Insights & Details" : "Open AI Insights & Details"}
                type="button"
              >
                <Sparkles size={13} className={showSidebar ? "text-white" : "text-blue-600"} />
                <span className="hidden xs:inline text-[11px]">AI & Details</span>
              </button>
            </div>
          </div>
        </div>

        {/* Mobile File Name Strip (shows full name clearly below header) */}
        <div className="lg:hidden flex items-center justify-between gap-2 px-3.5 py-1.5 bg-[#f8fbff] border-b border-slate-200/80 shadow-2xs shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-[12px] font-bold text-slate-800 truncate" title={fileName}>
              {fileName || "Document"}
            </span>
            {activeFile.isVersion && (
              <span className="text-[9.5px] font-bold text-blue-600 bg-blue-50 border border-blue-200/80 px-1.5 py-0.2 rounded-full shrink-0">
                v{activeFile.versionNum}
              </span>
            )}
          </div>
        </div>

        {isComparisonMode && (
          <div className="flex-1 overflow-hidden relative">
            <DocumentComparisonView
              versionsList={versionsList}
              activeFile={activeFile}
              parentDocId={parentDocId}
              fileName={fileName}
              axiosInstance={axiosInstance}
              API_URL={API_URL}
              token={token}
              onCloseComparison={handleCloseComparison}
              initialLeftVersion={comparisonInitialLeftVersion}
            />
          </div>
        )}

        <div className={`${isComparisonMode ? "hidden" : "flex flex-col"} relative flex-1 min-h-0 overflow-hidden`}>
          {/* Floating In-Viewer Search Bar */}
          <ViewerSearchBar
            isOpen={isSearchOpen}
            onClose={() => {
              setIsSearchOpen(false);
              setSearchQuery("");
              setIsOcrActive(false);
              setOcrSearchResults([]);
              setPptSearchResultsCount(0);
            }}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            totalMatches={totalMatches}
            currentMatchIndex={activeMatchIndex}
            onNextMatch={handleNextMatch}
            onPrevMatch={handlePrevMatch}
            isSearching={isSearching}
            isScannedPdf={isScannedPdf}
            onTriggerOcrSearch={handleTriggerOcrSearch}
            isOcrSearching={isOcrSearching}
            isOcrActive={isOcrActive}
          />

          {/* Main Viewer Body with Left Navigation Sidebar */}
          <div className="flex flex-1 min-h-0 overflow-hidden relative">
            <DocumentNavSidebar
              isOpen={showNavSidebar && !showShareWithinModal}
              onClose={() => setShowNavSidebar(false)}
              docType={isPdfDoc ? "pdf" : isDocxDoc ? "docx" : isPptDoc ? "ppt" : "other"}
              pdfDoc={pdfDoc}
              numPages={numPages}
              currentPage={currentPage}
              onSelectPage={(p) => setCurrentPage(p)}
              docxContainerRef={containerRef}
              docxRendered={docxRendered}
              pptSlides={pptSlidesList}
              currentPptSlide={currentPptSlideIndex}
              onSelectPptSlide={(idx) => setCurrentPptSlideIndex(idx)}
              sections={documentSections}
              activeSection={activeSection}
              onSelectSection={(sec) => {
                setActiveSection(sec);
                if (sec.startPage || sec.page) {
                  setCurrentPage(sec.startPage || sec.page);
                }
              }}
            />

            <div
              ref={previewScrollRef}
              className={`relative flex-1 overflow-auto bg-[#f8fafc] ${isViewerOnly() ? "anti-screenshot-no-select" : ""} ${isViewerOnly() && (isLocked || !isWindowFocused) ? "anti-screenshot-blur" : ""}`}
              style={{
                filter: (isViewerOnly() && (isLocked || !isWindowFocused)) ? "blur(40px)" : "",
                webkitFilter: (isViewerOnly() && (isLocked || !isWindowFocused)) ? "blur(40px)" : "",
                transition: "none"
              }}
            >
              {loading && !error && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/70 text-[11px] font-medium text-[#64748b]">
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#dbe7ff] border-t-[#1a73e8]" />
                  <span>Loading document preview...</span>
                </div>
              )}

              {error && (
                <div className="m-3 rounded-lg border border-[#fecaca] bg-[#fff1f2] px-3 py-2 text-[11px] text-[#b91c1c]">
                  <span className="font-semibold">Preview error:</span> {error}
                </div>
              )}

              {/* Docx Viewer needs to be in the DOM even during loading for docx-preview to mount */}
              {!error && mimeType?.includes("wordprocessingml.document") && (
                <div
                  className={`${loading ? "hidden" : "flex flex-col items-center"} w-full origin-top`}
                  style={{ zoom: viewerZoom }}
                >
                  <DocxViewer containerRef={containerRef} />
                </div>
              )}

              {!loading && !error && (
                <>
                  {/* PDF Viewer */}
                  {(mimeType?.includes("pdf") || String(fileName || "").toLowerCase().endsWith(".pdf")) && (
                    <PdfViewer
                      currentPdfPageObj={currentPdfPageObj}
                      numPages={numPages}
                      currentPage={currentPage}
                      setCurrentPage={setCurrentPage}
                      copyrightText={effectiveWatermark}
                      matches={currentPdfPageMatches}
                      activeMatchId={activePdfMatchId}
                      ocrMatches={currentPdfPageOcrMatches}
                      activeOcrMatchId={activePdfOcrMatchId}
                      sections={documentSections}
                      activeSection={activeSection}
                      onSelectSection={(sec) => {
                        setActiveSection(sec);
                        if (sec.startPage || sec.page) {
                          setCurrentPage(sec.startPage || sec.page);
                        }
                      }}
                    />
                  )}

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
                        documentIdState={documentIdState}
                        axiosInstance={axiosInstance}
                        toast={toast}
                        setLoading={setLoading}
                        readOnly={true}
                        searchQuery={isSearchOpen ? searchQuery : ""}
                        activeExcelMatch={excelSearchResults[activeMatchIndex] || null}
                      />
                    </div>
                  )}

                  {/* Text Viewer */}
                  {textContent && (
                    <div className="origin-top" style={{ zoom: viewerZoom }}>
                      <TextViewer
                        textContent={textContent}
                        fileName={fileName}
                        searchQuery={isSearchOpen ? searchQuery : ""}
                        activeMatchIndex={activeMatchIndex}
                        onTotalMatchesChange={setTextSearchResultsCount}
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
                      searchQuery={isSearchOpen ? searchQuery : ""}
                      activeMatchIndex={activeMatchIndex}
                      onTotalMatchesChange={setPptSearchResultsCount}
                      onSlidesLoaded={(slides) => setPptSlidesList(slides)}
                      externalSlideIndex={currentPptSlideIndex}
                    />
                  )}

                  {/* Image Preview with Watermark stuck directly on page */}
                  {blobUrl && mimeType && mimeType.startsWith("image/") && (
                    <div
                      className="mx-auto flex items-center justify-center p-3"
                      style={{
                        width: `${100 * viewerZoom}%`,
                        minHeight: `calc((100vh - 120px) * ${viewerZoom})`
                      }}
                    >
                      <div className="relative inline-block max-h-full max-w-full overflow-hidden rounded-md shadow-[0_2px_10px_rgba(0,0,0,0.08)]">
                        <img
                          src={blobUrl}
                          alt={fileName || "preview"}
                          className="rounded-md object-contain max-h-full max-w-full block"
                        />
                        {effectiveWatermark && (
                          <div
                            className="pointer-events-none absolute inset-0 flex items-center justify-center select-none overflow-hidden z-10"
                            style={{ clipPath: "inset(0)", isolation: "isolate" }}
                          >
                            <span
                              className="-rotate-[30deg] whitespace-nowrap font-bold tracking-[0.08em] uppercase select-none pointer-events-none text-center max-w-[85%]"
                              style={{
                                fontSize: "20px",
                                color: "rgba(15, 23, 42, 0.18)",
                              }}
                            >
                              {effectiveWatermark}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Center Diagonal Watermark for other non-PDF/non-DOCX documents */}
              {!loading && !error && effectiveWatermark && !mimeType?.includes("pdf") && !mimeType?.includes("wordprocessingml.document") && !mimeType?.startsWith("image/") && (
                <div className="pointer-events-none sticky inset-0 z-20 flex items-center justify-center select-none overflow-hidden min-h-[300px]">
                  <span
                    className="-rotate-[30deg] whitespace-nowrap font-bold tracking-[0.08em] uppercase select-none pointer-events-none text-center max-w-[85%]"
                    style={{
                      fontSize: "20px",
                      color: "rgba(15, 23, 42, 0.18)",
                    }}
                  >
                    {effectiveWatermark}
                  </span>
                </div>
              )}

            </div>
          </div>
        </div>

        {/* Fixed Bottom Confidential Security Card - Strictly for shared recipients only (never for document owner or sharer) */}
        {(() => {
          if (loading || error) return null;
          if (docDetails?.access_type === "owner") return null;

          const currentUserEmail = (() => {
            try {
              return JSON.parse(localStorage.getItem("user") || "{}")?.email || "";
            } catch (e) {
              return "";
            }
          })();

          // If current user is the owner or the sharer who shared the file, do not show the pill
          if (currentUserEmail && docDetails?.owner_email && currentUserEmail.toLowerCase() === docDetails.owner_email.toLowerCase()) {
            return null;
          }
          if (currentUserEmail && docDetails?.shared_by_email && currentUserEmail.toLowerCase() === docDetails.shared_by_email.toLowerCase()) {
            return null;
          }

          const isSharedView = isShared || source === "shared" || docDetails?.access_type === "shared";
          const sharer = docDetails?.shared_by_email || (docDetails?.owner_email && isSharedView ? docDetails.owner_email : "");

          if (!isSharedView || !sharer) return null;

          return (
            <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 z-30 select-none">
              <div className="inline-flex items-center justify-center gap-1.5 px-3 py-0.5 rounded-md bg-white/95 backdrop-blur-sm border border-slate-200/90 shadow-[0_1px_4px_rgba(0,0,0,0.06)] text-[10px] font-medium text-slate-600 tracking-tight select-none">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500/70 inline-block shrink-0" />
                <span>
                  Confidential: Shared by {sharer}
                </span>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Desktop Sidebar (>= 1024px) - Always Open by default on Desktop */}
      <div className="hidden lg:flex h-full shrink-0">
        <ViewerSidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          summaryLoading={summaryLoading}
          summaryText={summaryTextVal}
          activeSection={activeSection}
          setActiveSection={setActiveSection}
          docDetails={docDetails}
          detailsLoading={detailsLoading}
          documentDetails={documentDetails}
          versionsList={versionsList}
          versionsLoading={versionsLoading}
          source={source}
          shareRole={shareRole}
          activeFile={activeFile}
          handleVersionClick={handleVersionClick}
          handleShareClick={handleShareClick}
          showShareWithinModal={showShareWithinModal}
          setShowShareWithinModal={setShowShareWithinModal}
          shareItem={shareItem}
          setShareItem={setShareItem}
          setSelectedItems={setSelectedItems}
          axiosInstance={axiosInstance}
          API_URL={API_URL}
          RAG_URL={RAG_URL}
          toast={toast}
          aiQuestion={aiQuestion}
          setAiQuestion={setAiQuestion}
          aiAnswer={aiAnswer}
          setAiAnswer={setAiAnswer}
          aiLoading={aiLoading}
          handleAskQuestion={handleAskQuestion}
          getFileData={getFileData}
          getShareFileData={getShareFileData}
          handleGetSummary={handleGetSummary}
          handleGetDetails={handleGetDetails}
          formatFileSize={formatFileSize}
          chatMessages={chatMessages}
          setChatMessages={setChatMessages}
          fileName={fileName || "Document"}
          handleCompareVersion={handleCompareVersion}
          isComparisonMode={isComparisonMode}
        />
      </div>

      {/* Mobile & Tablet Slide-over Drawer (< 1024px) - Toggleable on Mobile */}
      {showSidebar && (
        <div className="lg:hidden fixed inset-0 z-[99990] flex justify-end">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-150"
            onClick={() => setShowSidebar(false)}
          />
          {/* Slide-over Drawer Panel */}
          <div className="relative z-10 h-full w-[90vw] max-w-[360px] bg-white shadow-2xl animate-in slide-in-from-right duration-200 flex flex-col">
            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-gray-100 bg-[#f8fbff] shrink-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-gray-800">
                <Sparkles size={13} className="text-blue-600" />
                <span>AI Insights & Details</span>
              </div>
              <button
                onClick={() => setShowSidebar(false)}
                className="h-7 w-7 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100 border-none bg-transparent cursor-pointer"
                title="Close"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              <ViewerSidebar
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                summaryLoading={summaryLoading}
                summaryText={summaryTextVal}
                activeSection={activeSection}
                setActiveSection={setActiveSection}
                docDetails={docDetails}
                detailsLoading={detailsLoading}
                documentDetails={documentDetails}
                versionsList={versionsList}
                versionsLoading={versionsLoading}
                source={source}
                shareRole={shareRole}
                activeFile={activeFile}
                handleVersionClick={handleVersionClick}
                handleShareClick={handleShareClick}
                showShareWithinModal={showShareWithinModal}
                setShowShareWithinModal={setShowShareWithinModal}
                shareItem={shareItem}
                setShareItem={setShareItem}
                setSelectedItems={setSelectedItems}
                axiosInstance={axiosInstance}
                API_URL={API_URL}
                RAG_URL={RAG_URL}
                toast={toast}
                aiQuestion={aiQuestion}
                setAiQuestion={setAiQuestion}
                aiAnswer={aiAnswer}
                setAiAnswer={setAiAnswer}
                aiLoading={aiLoading}
                handleAskQuestion={handleAskQuestion}
                getFileData={getFileData}
                getShareFileData={getShareFileData}
                handleGetSummary={handleGetSummary}
                handleGetDetails={handleGetDetails}
                formatFileSize={formatFileSize}
                chatMessages={chatMessages}
                setChatMessages={setChatMessages}
                fileName={fileName || "Document"}
                handleCompareVersion={handleCompareVersion}
                isComparisonMode={isComparisonMode}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  LayoutGrid,
  ListTree,
  ChevronRight,
  ChevronDown,
  Search,
  FileText,
  Bookmark,
  Layers,
  ArrowRight,
  Sparkles,
  Folder,
  FolderOpen,
  Check,
  Image as ImageIcon,
  BarChart3,
  Table as TableIcon,
} from "lucide-react";
import {
  detectPdfSections,
  findSectionForPage,
  getSectionRangeLabel,
  cleanSectionTitle,
} from "./utils/pdfSectionHelper";

// ==========================================
// PDF MINI THUMBNAIL CARD COMPONENT
// ==========================================
function PdfThumbnailCard({
  pdfDoc,
  pageNum,
  isActive,
  onClick,
  thumbCacheRef,
}) {
  const [thumbUrl, setThumbUrl] = useState(() => thumbCacheRef?.current?.get(pageNum) || null);
  const [loading, setLoading] = useState(!thumbCacheRef?.current?.has(pageNum));
  const cardRef = useRef(null);

  useEffect(() => {
    if (thumbCacheRef?.current?.has(pageNum)) {
      setThumbUrl(thumbCacheRef.current.get(pageNum));
      setLoading(false);
      return;
    }

    if (!pdfDoc) return;

    let cancelled = false;

    const renderThumb = async () => {
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        // Render at thumbnail scale ~0.22 (produces crisp ~120px wide preview)
        const viewport = page.getViewport({ scale: 0.22 });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext("2d");

        await page.render({
          canvasContext: ctx,
          viewport,
        }).promise;

        if (cancelled) return;

        const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
        thumbCacheRef?.current?.set(pageNum, dataUrl);
        setThumbUrl(dataUrl);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    renderThumb();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNum, thumbCacheRef]);

  useEffect(() => {
    if (isActive && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [isActive]);

  return (
    <div
      ref={cardRef}
      onClick={() => onClick(pageNum)}
      className={`group relative flex flex-col items-center p-2 rounded-xl border transition-all cursor-pointer ${isActive
        ? "border-blue-600 bg-blue-50/40 ring-2 ring-blue-500/30 shadow-md"
        : "border-slate-200 bg-white hover:border-blue-300 hover:shadow-xs"
        }`}
    >
      <div className="relative w-full aspect-[1/1.38] rounded-lg overflow-hidden bg-slate-50 border border-slate-100 flex items-center justify-center shadow-2xs">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-1.5 text-[10px] text-slate-400">
            <div className="h-4 w-4 rounded-full border-2 border-slate-300 border-t-blue-500 animate-spin" />
            <span>P.{pageNum}</span>
          </div>
        ) : thumbUrl ? (
          <img
            src={thumbUrl}
            alt={`Page ${pageNum}`}
            className="w-full h-full object-contain pointer-events-none"
            loading="lazy"
          />
        ) : (
          <div className="text-[11px] font-bold text-slate-300">P.{pageNum}</div>
        )}

        {/* Hover Overlay */}
        <div className="absolute inset-0 bg-blue-600/0 group-hover:bg-blue-600/5 transition-colors" />
      </div>

      <div className="mt-1.5 flex items-center justify-between w-full px-0.5">
        <span
          className={`text-[11px] font-bold ${isActive ? "text-blue-700" : "text-slate-600 group-hover:text-slate-900"
            }`}
        >
          Page {pageNum}
        </span>
        {isActive && (
          <span className="h-1.5 w-1.5 rounded-full bg-blue-600 animate-pulse" />
        )}
      </div>
    </div>
  );
}

// ==========================================
// SECTION GROUP ACCORDION IN PAGES TAB
// ==========================================
function PdfSectionGroup({
  section,
  pdfDoc,
  currentPage,
  onSelectPage,
  thumbCacheRef,
  isExpanded,
  onToggleExpand,
}) {
  const isCurrentSection = section.pages?.includes(currentPage);

  return (
    <div
      className={`rounded-xl border transition-all overflow-hidden ${isCurrentSection
        ? "border-blue-300/80 bg-blue-50/20 shadow-xs ring-1 ring-blue-500/20"
        : "border-slate-200 bg-white hover:border-slate-300"
        }`}
    >
      {/* Section Header */}
      <button
        type="button"
        onClick={onToggleExpand}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer transition select-none ${isCurrentSection ? "bg-blue-50/60" : "bg-slate-50/70 hover:bg-slate-100/70"
          }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {isExpanded ? (
            <FolderOpen
              size={14}
              className={isCurrentSection ? "text-blue-600" : "text-slate-500"}
            />
          ) : (
            <Folder
              size={14}
              className={isCurrentSection ? "text-blue-600" : "text-slate-500"}
            />
          )}

          <div className="flex flex-col min-w-0">
            <span
              className={`text-xs font-bold truncate leading-tight ${isCurrentSection ? "text-blue-900" : "text-slate-800"
                }`}
              title={section.title}
            >
              {section.title}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${isCurrentSection
              ? "bg-blue-100 text-blue-700 font-bold"
              : "bg-slate-200/70 text-slate-600"
              }`}
          >
            {getSectionRangeLabel(section.startPage, section.endPage)}
          </span>

          <span className="p-0.5 text-slate-400">
            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
        </div>
      </button>

      {/* Pages inside this Section */}
      {isExpanded && (
        <div className="p-2 border-t border-slate-100/80 bg-slate-50/30">
          <div className="grid grid-cols-2 gap-2">
            {section.pages?.map((pageNum) => (
              <PdfThumbnailCard
                key={pageNum}
                pdfDoc={pdfDoc}
                pageNum={pageNum}
                isActive={pageNum === currentPage}
                onClick={(p) => onSelectPage(p)}
                thumbCacheRef={thumbCacheRef}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// OUTLINE TREE NODE (RECURSIVE)
// ==========================================
function OutlineTreeNode({ item, level = 0, onSelectPage, filterQuery = "", currentPage = 1 }) {
  const [isExpanded, setIsExpanded] = useState(true);
  const hasChildren = item.items && item.items.length > 0;
  const isCurrentPage = item.page === currentPage || (item.startPage && currentPage >= item.startPage && currentPage <= item.endPage);

  const matchesFilter = (node) => {
    if (!filterQuery) return true;
    const lower = filterQuery.toLowerCase();
    if (node.title?.toLowerCase().includes(lower)) return true;
    return node.items?.some(matchesFilter);
  };

  if (!matchesFilter(item)) return null;

  return (
    <div className="flex flex-col select-none">
      <div
        onClick={() => {
          if (item.page || item.startPage) {
            onSelectPage(item.page || item.startPage);
          }
        }}
        className={`group flex items-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition cursor-pointer ${isCurrentPage
          ? "bg-blue-50 text-blue-800 font-bold border border-blue-200/80 shadow-2xs"
          : "hover:bg-blue-50/60 hover:text-blue-700 text-slate-700"
          } ${level > 0 ? `ml-${Math.min(level * 3, 6)}` : ""}`}
        style={{ paddingLeft: `${Math.max(8, level * 14)}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded((prev) => !prev);
            }}
            className="p-0.5 rounded hover:bg-slate-200/60 text-slate-400 group-hover:text-slate-600 transition shrink-0"
          >
            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        ) : (
          <Folder
            size={12}
            className={`shrink-0 ${isCurrentPage ? "text-blue-600" : "text-slate-400"}`}
          />
        )}

        <span className="flex-1 truncate tracking-tight">
          {item.title}
        </span>

        {(item.page || item.startPage) && (
          <span
            className={`text-[10px] font-semibold px-1.5 py-0.2 rounded shrink-0 ${isCurrentPage
              ? "bg-blue-100 text-blue-700 font-bold"
              : "text-slate-400 group-hover:text-blue-600 bg-slate-100 group-hover:bg-blue-100/60"
              }`}
          >
            {getSectionRangeLabel(item.startPage || item.page, item.endPage || item.page)}
          </span>
        )}
      </div>

      {hasChildren && isExpanded && (
        <div className="flex flex-col">
          {item.items.map((sub, idx) => (
            <OutlineTreeNode
              key={idx}
              item={sub}
              level={level + 1}
              onSelectPage={onSelectPage}
              filterQuery={filterQuery}
              currentPage={currentPage}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ==========================================
// MAIN DOCUMENT NAVIGATION SIDEBAR
// ==========================================
export default function DocumentNavSidebar({
  isOpen,
  onClose,
  docType = "pdf", // 'pdf' | 'docx' | 'ppt'
  pdfDoc = null,
  numPages = 0,
  currentPage = 1,
  onSelectPage = () => { },
  docxContainerRef = null,
  docxRendered = false,
  pptSlides = [],
  currentPptSlide = 0,
  onSelectPptSlide = () => { },
  sections: propSections = [],
  activeSection = null,
  onSelectSection = () => { },
}) {
  const [activeTab, setActiveTab] = useState("thumbnails"); // 'thumbnails' | 'outline'
  const [pagesViewMode, setPagesViewMode] = useState("sections"); // 'sections' | 'flat'
  const [filterQuery, setFilterQuery] = useState("");
  const [pdfOutline, setPdfOutline] = useState([]);
  const [pdfSections, setPdfSections] = useState(propSections || []);
  const [docxHeadings, setDocxHeadings] = useState([]);
  const [docxSections, setDocxSections] = useState([]);
  const [loadingOutline, setLoadingOutline] = useState(false);
  const [expandedSectionIds, setExpandedSectionIds] = useState(new Set());
  const thumbCacheRef = useRef(new Map());

  // Track if ShareModal is open to hide document nav sidebar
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

  // Clear thumbnail cache when document changes
  useEffect(() => {
    thumbCacheRef.current.clear();
  }, [pdfDoc]);

  // Keep pdfSections in sync with propSections if passed
  useEffect(() => {
    if (propSections && propSections.length > 0) {
      setPdfSections(propSections);
      setPdfOutline(propSections);
      // Expand all sections by default
      setExpandedSectionIds(new Set(propSections.map((s) => s.id)));
    }
  }, [propSections]);

  // Auto-detect PDF sections if not passed from prop
  useEffect(() => {
    if (!pdfDoc || docType !== "pdf") {
      setPdfOutline([]);
      setPdfSections([]);
      return;
    }

    if (propSections && propSections.length > 0) {
      return;
    }

    let cancelled = false;
    setLoadingOutline(true);

    const resolveSections = async () => {
      try {
        const detected = await detectPdfSections(pdfDoc, numPages || pdfDoc.numPages, null);
        if (cancelled) return;

        setPdfSections(detected);
        setPdfOutline(detected);
        setExpandedSectionIds(new Set(detected.map((s) => s.id)));
        setLoadingOutline(false);
      } catch (err) {
        if (!cancelled) {
          setPdfOutline([]);
          setPdfSections([]);
          setLoadingOutline(false);
        }
      }
    };

    resolveSections();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, numPages, docType, propSections]);

  // Auto-expand section containing current page
  useEffect(() => {
    if (pdfSections.length > 0 && currentPage) {
      const active = findSectionForPage(pdfSections, currentPage);
      if (active?.id) {
        setExpandedSectionIds((prev) => {
          if (prev.has(active.id)) return prev;
          const next = new Set(prev);
          next.add(active.id);
          return next;
        });
      }
    }
  }, [currentPage, pdfSections]);

  const toggleSectionExpand = (secId) => {
    setExpandedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(secId)) {
        next.delete(secId);
      } else {
        next.add(secId);
      }
      return next;
    });
  };

  // Extract DOCX Headings & Sections from #docx-mount DOM
  useEffect(() => {
    if (docType !== "docx" || !docxRendered || !docxContainerRef?.current) {
      setDocxHeadings([]);
      setDocxSections([]);
      return;
    }

    const timer = setTimeout(() => {
      const mount = docxContainerRef.current?.querySelector("#docx-mount");
      if (!mount) return;

      // 1. Headings (H1 - H6)
      const hElements = mount.querySelectorAll("h1, h2, h3, h4, h5, h6");
      const headingsList = [];
      hElements.forEach((el, idx) => {
        const text = el.textContent?.trim();
        if (!text) return;
        const level = parseInt(el.tagName.replace("H", ""), 10) || 1;
        if (!el.id) {
          el.id = `snoh-docx-heading-${idx}`;
        }
        headingsList.push({
          id: el.id,
          title: text,
          level,
        });
      });
      setDocxHeadings(headingsList);

      // 2. Page Sections
      const sectionElements = mount.querySelectorAll(".docx-wrapper > section.docx");
      const sectionsList = [];
      sectionElements.forEach((sec, idx) => {
        if (!sec.id) {
          sec.id = `snoh-docx-section-${idx}`;
        }
        const firstP = sec.querySelector("p, h1, h2, h3")?.textContent?.trim() || "";
        sectionsList.push({
          id: sec.id,
          pageNumber: idx + 1,
          snippet: firstP ? firstP.slice(0, 50) + (firstP.length > 50 ? "…" : "") : "Page Content",
        });
      });
      setDocxSections(sectionsList);
    }, 250);

    return () => clearTimeout(timer);
  }, [docType, docxRendered, docxContainerRef]);

  // Filtered Outline Items
  const filteredPdfOutline = useMemo(() => {
    if (!filterQuery) return pdfOutline;
    const lower = filterQuery.toLowerCase();
    return pdfOutline.filter((item) => item.title?.toLowerCase().includes(lower));
  }, [pdfOutline, filterQuery]);

  // Filtered DOCX Headings
  const filteredDocxHeadings = useMemo(() => {
    if (!filterQuery) return docxHeadings;
    const lower = filterQuery.toLowerCase();
    return docxHeadings.filter((h) => h.title.toLowerCase().includes(lower));
  }, [docxHeadings, filterQuery]);

  // Filtered PPT Slide Outline
  const filteredPptSlides = useMemo(() => {
    if (!filterQuery) return pptSlides;
    const lower = filterQuery.toLowerCase();
    return pptSlides.filter((s) => s.title?.toLowerCase().includes(lower));
  }, [pptSlides, filterQuery]);

  if (!isOpen) return null;

  const totalPagesOrSlides =
    docType === "pdf"
      ? numPages || 0
      : docType === "docx"
        ? docxSections.length || 1
        : docType === "ppt"
          ? pptSlides.length || 0
          : 0;

  const totalOutlineItems =
    docType === "pdf"
      ? pdfOutline.length
      : docType === "docx"
        ? docxHeadings.length
        : docType === "ppt"
          ? pptSlides.length
          : 0;

  return (
    <aside
      id="document-nav-sidebar"
      data-sidebar="document-nav-sidebar"
      className={`doc-nav-sidebar w-68 sm:w-80 bg-white border-r border-slate-200/90 flex flex-col shrink-0 h-full select-none z-30 shadow-[2px_0_12px_rgba(0,0,0,0.03)] animate-in slide-in-from-left-2 duration-150 transition-opacity duration-200 ${isShareModalOpen ? "pointer-events-none opacity-50 cursor-not-allowed" : ""}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/60">
        <div className="flex items-center gap-2">
          <Layers size={15} className="text-blue-600" />
          <h3 className="text-xs font-bold text-slate-800 tracking-tight">Navigation</h3>
        </div>
        <button
          onClick={onClose}
          type="button"
          className="h-6 w-6 rounded-md hover:bg-slate-200/70 text-slate-400 hover:text-slate-700 flex items-center justify-center transition cursor-pointer"
          title="Close Navigation Sidebar"
        >
          <X size={14} />
        </button>
      </div>

      {/* Segmented Tab Switcher */}
      <div className="p-2 border-b border-slate-100 bg-white">
        <div className="grid grid-cols-2 p-0.5 rounded-lg bg-slate-100 text-[11px] font-semibold text-slate-600">
          <button
            type="button"
            onClick={() => setActiveTab("thumbnails")}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md transition cursor-pointer ${activeTab === "thumbnails"
              ? "bg-white text-blue-700 font-bold shadow-2xs"
              : "hover:text-slate-900"
              }`}
          >
            <LayoutGrid size={13} />
            <span>Pages ({totalPagesOrSlides})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("outline")}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md transition cursor-pointer ${activeTab === "outline"
              ? "bg-white text-blue-700 font-bold shadow-2xs"
              : "hover:text-slate-900"
              }`}
          >
            <ListTree size={13} />
            <span>Outline ({totalOutlineItems})</span>
          </button>
        </div>
      </div>

      {/* Pages Tab View Mode Toggle (Sections vs All Pages) */}
      {activeTab === "thumbnails" && docType === "pdf" && pdfSections.length > 0 && (
        <div className="px-3 py-1.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            View Layout
          </span>
          <div className="flex items-center p-0.5 rounded-md bg-slate-200/60 text-[10.5px]">
            <button
              type="button"
              onClick={() => setPagesViewMode("sections")}
              className={`px-2 py-0.5 rounded font-semibold transition cursor-pointer flex items-center gap-1 ${pagesViewMode === "sections"
                ? "bg-white text-blue-700 font-bold shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <Folder size={11} />
              <span>By Sections ({pdfSections.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setPagesViewMode("flat")}
              className={`px-2 py-0.5 rounded font-semibold transition cursor-pointer flex items-center gap-1 ${pagesViewMode === "flat"
                ? "bg-white text-blue-700 font-bold shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <LayoutGrid size={11} />
              <span>All Pages</span>
            </button>
          </div>
        </div>
      )}

      {/* Search / Filter Input (for Outline tab) */}
      {activeTab === "outline" && totalOutlineItems > 0 && (
        <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/40">
          <div className="flex items-center gap-1.5 px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs">
            <Search size={12} className="text-slate-400 shrink-0" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter section headings..."
              className="w-full bg-transparent outline-none text-slate-800 placeholder:text-slate-400 text-[11px]"
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery("")}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={11} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Sidebar Content Area */}
      <div className="flex-1 overflow-y-auto p-3 scrollbar-thin scrollbar-thumb-slate-200">
        {/* ========================================== */}
        {/* TAB 1: THUMBNAILS / PAGES VIEW             */}
        {/* ========================================== */}
        {activeTab === "thumbnails" && (
          <>
            {/* PDF SECTION-WISE VIEW */}
            {docType === "pdf" && pagesViewMode === "sections" && pdfSections.length > 0 && (
              <div className="flex flex-col gap-2.5">
                {pdfSections.map((sec) => (
                  <PdfSectionGroup
                    key={sec.id}
                    section={sec}
                    pdfDoc={pdfDoc}
                    currentPage={currentPage}
                    onSelectPage={onSelectPage}
                    thumbCacheRef={thumbCacheRef}
                    isExpanded={expandedSectionIds.has(sec.id)}
                    onToggleExpand={() => toggleSectionExpand(sec.id)}
                  />
                ))}
              </div>
            )}

            {/* PDF FLAT THUMBNAILS GRID */}
            {docType === "pdf" && (pagesViewMode === "flat" || pdfSections.length === 0) && (
              <div className="grid grid-cols-2 gap-2.5">
                {Array.from({ length: numPages || 0 }).map((_, idx) => {
                  const pageNum = idx + 1;
                  return (
                    <PdfThumbnailCard
                      key={pageNum}
                      pdfDoc={pdfDoc}
                      pageNum={pageNum}
                      isActive={pageNum === currentPage}
                      onClick={(p) => onSelectPage(p)}
                      thumbCacheRef={thumbCacheRef}
                    />
                  );
                })}
              </div>
            )}

            {/* DOCX SECTIONS / PAGES */}
            {docType === "docx" && (
              <div className="flex flex-col gap-2">
                {docxSections.length > 0 ? (
                  docxSections.map((sec) => (
                    <div
                      key={sec.id}
                      onClick={() => {
                        const el = document.getElementById(sec.id);
                        el?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className="group p-2.5 rounded-xl border border-slate-200 bg-white hover:border-blue-400 hover:shadow-xs transition cursor-pointer flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800 group-hover:text-blue-600 flex items-center gap-1.5">
                          <FileText size={13} className="text-blue-500" />
                          Page {sec.pageNumber}
                        </span>
                        <ArrowRight size={12} className="text-slate-300 group-hover:text-blue-500 transition-transform group-hover:translate-x-0.5" />
                      </div>
                      <p className="text-[10.5px] text-slate-400 line-clamp-2">
                        {sec.snippet}
                      </p>
                    </div>
                  ))
                ) : (
                  <div className="p-4 text-center text-xs text-slate-400">
                    Scanning Word document pages...
                  </div>
                )}
              </div>
            )}

            {/* PPT SLIDES */}
            {docType === "ppt" && (
              <div className="grid grid-cols-1 gap-2.5">
                {pptSlides.map((slide, sIdx) => (
                  <div
                    key={sIdx}
                    onClick={() => onSelectPptSlide(sIdx)}
                    className={`group p-2.5 rounded-xl border transition cursor-pointer flex flex-col gap-1.5 ${sIdx === currentPptSlide
                      ? "border-amber-500 bg-amber-50/30 ring-2 ring-amber-500/20 shadow-xs"
                      : "border-slate-200 bg-white hover:border-amber-300"
                      }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-amber-600">Slide {slide.slideNumber}</span>
                      <div className="flex items-center gap-1.5">
                        {slide.charts?.length > 0 && (
                          <span className="text-blue-500" title="Contains Charts">
                            <BarChart3 size={11} />
                          </span>
                        )}
                        {slide.tables?.length > 0 && (
                          <span className="text-emerald-500" title="Contains Tables">
                            <TableIcon size={11} />
                          </span>
                        )}
                        {slide.images?.length > 0 && (
                          <span className="text-amber-600 flex items-center gap-0.5" title="Contains Images">
                            <ImageIcon size={11} />
                          </span>
                        )}
                        {sIdx === currentPptSlide && (
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse ml-0.5" />
                        )}
                      </div>
                    </div>
                    <h5 className="text-xs font-semibold text-slate-800 line-clamp-2">
                      {slide.title || `Slide ${slide.slideNumber}`}
                    </h5>
                    {slide.images?.length > 0 && (
                      <div className="mt-1 h-20 w-full overflow-hidden rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center">
                        <img
                          src={slide.images[0]}
                          alt={`Slide ${slide.slideNumber} preview`}
                          className="h-full w-auto max-w-full object-contain"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* FALLBACK / OTHER */}
            {docType !== "pdf" && docType !== "docx" && docType !== "ppt" && (
              <div className="p-6 text-center text-xs text-slate-400">
                Thumbnails are supported for PDF, Word, and PowerPoint documents.
              </div>
            )}
          </>
        )}

        {/* ========================================== */}
        {/* TAB 2: OUTLINE / SECTIONS VIEW             */}
        {/* ========================================== */}
        {activeTab === "outline" && (
          <>
            {loadingOutline ? (
              <div className="flex flex-col items-center justify-center py-10 gap-2 text-xs text-slate-400">
                <div className="h-5 w-5 rounded-full border-2 border-slate-300 border-t-blue-500 animate-spin" />
                <span>Extracting document sections & outline...</span>
              </div>
            ) : docType === "pdf" ? (
              filteredPdfOutline.length > 0 ? (
                <div className="flex flex-col gap-1">
                  {filteredPdfOutline.map((item, idx) => (
                    <OutlineTreeNode
                      key={item.id || idx}
                      item={item}
                      level={0}
                      onSelectPage={onSelectPage}
                      filterQuery={filterQuery}
                      currentPage={currentPage}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-6 text-center text-xs text-slate-400 gap-2">
                  <Bookmark size={24} className="text-slate-300" />
                  <p className="font-semibold text-slate-600">No Headings Found</p>
                  <p className="text-[11px] text-slate-400">
                    Use the <strong>Pages</strong> tab to jump directly to any page or section.
                  </p>
                </div>
              )
            ) : docType === "docx" ? (
              filteredDocxHeadings.length > 0 ? (
                <div className="flex flex-col gap-1">
                  {filteredDocxHeadings.map((h) => (
                    <div
                      key={h.id}
                      onClick={() => {
                        const el = document.getElementById(h.id);
                        el?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className={`group flex items-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition cursor-pointer hover:bg-blue-50 hover:text-blue-700 ${h.level === 1
                        ? "font-bold text-slate-800"
                        : h.level === 2
                          ? "ml-3 font-semibold text-slate-700"
                          : "ml-6 text-slate-600"
                        }`}
                    >
                      <span className="text-[9.5px] font-bold text-blue-500 bg-blue-50 px-1 py-0.2 rounded border border-blue-100 shrink-0">
                        H{h.level}
                      </span>
                      <span className="truncate flex-1">{h.title}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-6 text-center text-xs text-slate-400 gap-2">
                  <FileText size={24} className="text-slate-300" />
                  <p className="font-semibold text-slate-600">No Headings Found</p>
                  <p className="text-[11px]">
                    {docxHeadings.length === 0
                      ? "This Word document does not contain heading tags (H1-H6)."
                      : "No headings match your filter query."}
                  </p>
                </div>
              )
            ) : docType === "ppt" ? (
              filteredPptSlides.length > 0 ? (
                <div className="flex flex-col gap-1">
                  {filteredPptSlides.map((slide, sIdx) => (
                    <div
                      key={sIdx}
                      onClick={() => onSelectPptSlide(sIdx)}
                      className="group flex items-center gap-2 py-1.5 px-2.5 rounded-lg text-xs font-medium hover:bg-amber-50 hover:text-amber-800 transition cursor-pointer"
                    >
                      <span className="text-[10px] font-bold text-amber-700 bg-amber-100/70 px-1.5 py-0.2 rounded shrink-0">
                        S.{slide.slideNumber}
                      </span>
                      <span className="truncate flex-1 text-slate-700 group-hover:text-amber-900 font-semibold">
                        {slide.title || `Slide ${slide.slideNumber}`}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-slate-400">
                  No slides match your search.
                </div>
              )
            ) : null}
          </>
        )}
      </div>

      {/* Footer info pill */}
      <div className="px-3.5 py-2 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-[10.5px] text-slate-400 font-medium">
        <span>Click to jump to section</span>
        <span className="font-semibold text-slate-600 capitalize">
          {docType === "pdf" && pdfSections.length > 0
            ? `${pdfSections.length} Sections`
            : docType.toUpperCase()}
        </span>
      </div>
    </aside>
  );
}

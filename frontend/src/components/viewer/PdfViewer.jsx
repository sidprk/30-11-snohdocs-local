import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Folder,
  Layers,
  ChevronDown,
  Bookmark,
  Check,
} from "lucide-react";
import PdfPage from "./PdfPage";
import { findSectionForPage, getSectionRangeLabel } from "./utils/pdfSectionHelper";

const PdfViewer = ({
  currentPdfPageObj,
  numPages,
  currentPage,
  setCurrentPage,
  copyrightText,
  matches = [],
  activeMatchId = null,
  ocrMatches = [],
  activeOcrMatchId = null,
  sections = [],
  activeSection: propActiveSection = null,
  onSelectSection = () => { },
}) => {
  const [isSectionMenuOpen, setIsSectionMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // Compute active section based on current page
  const currentSection = useMemo(() => {
    if (propActiveSection) return propActiveSection;
    return findSectionForPage(sections, currentPage);
  }, [propActiveSection, sections, currentPage]);

  // Current section index (0-based)
  const currentSectionIndex = useMemo(() => {
    if (!currentSection || !sections.length) return -1;
    return sections.findIndex((s) => s.id === currentSection.id);
  }, [currentSection, sections]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setIsSectionMenuOpen(false);
      }
    };
    if (isSectionMenuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isSectionMenuOpen]);

  const handleJumpToSection = (sec) => {
    if (!sec) return;
    setIsSectionMenuOpen(false);
    if (sec.startPage || sec.page) {
      setCurrentPage(sec.startPage || sec.page);
      onSelectSection(sec);
    }
  };

  const handlePrevSection = () => {
    if (currentSectionIndex > 0) {
      const prevSec = sections[currentSectionIndex - 1];
      handleJumpToSection(prevSec);
    }
  };

  const handleNextSection = () => {
    if (currentSectionIndex < sections.length - 1) {
      const nextSec = sections[currentSectionIndex + 1];
      handleJumpToSection(nextSec);
    }
  };

  if (!currentPdfPageObj) return null;

  return (
    <div className="mx-auto flex w-full flex-col px-3 py-2">
      {/* Sticky Header with Page & Section Controls */}
      <div className="sticky top-0 z-[15] mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2e8f0] bg-white/95 px-3 py-1.5 shadow-[0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur-md">
        {/* Page Step Navigator */}
        <div className="flex items-center gap-1.5">
          <button
            disabled={currentPage === 1}
            onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border text-[#1f2937] transition ${currentPage === 1
                ? "cursor-not-allowed border-[#e2e8f0] bg-[#f8fafc] text-[#94a3b8]"
                : "border-[#cbd5e1] bg-white hover:bg-blue-50 hover:text-blue-600 hover:border-blue-300 shadow-2xs"
              }`}
            type="button"
            title="Previous Page"
          >
            <ChevronLeft size={13} />
          </button>

          <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-50 border border-slate-200/60">
            <span className="text-[11.5px] font-bold text-slate-800">
              Page {currentPage}
            </span>
            <span className="text-[11px] text-slate-400">/</span>
            <span className="text-[11px] font-semibold text-slate-500">
              {numPages || 1}
            </span>
          </div>

          <button
            disabled={currentPage === numPages}
            onClick={() => setCurrentPage((p) => Math.min(p + 1, numPages))}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border text-[#1f2937] transition ${currentPage === numPages
                ? "cursor-not-allowed border-[#e2e8f0] bg-[#f8fafc] text-[#94a3b8]"
                : "border-[#cbd5e1] bg-white hover:bg-blue-50 hover:text-blue-600 hover:border-blue-300 shadow-2xs"
              }`}
            type="button"
            title="Next Page"
          >
            <ChevronRight size={13} />
          </button>
        </div>

        {/* Section Navigation & Dropdown */}
        {sections && sections.length > 0 && (
          <div className="relative flex items-center gap-1.5" ref={menuRef}>
            {/* Prev Section Button */}
            <button
              type="button"
              disabled={currentSectionIndex <= 0}
              onClick={handlePrevSection}
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-medium transition ${currentSectionIndex <= 0
                  ? "border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200"
                }`}
              title="Jump to previous section"
            >
              <ChevronLeft size={11} />
              <span>Prev Section</span>
            </button>

            {/* Current Section Dropdown Pill */}
            <button
              type="button"
              onClick={() => setIsSectionMenuOpen((prev) => !prev)}
              className="flex items-center gap-2 max-w-[240px] sm:max-w-[320px] px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50/60 hover:bg-blue-100/70 text-blue-900 transition shadow-2xs cursor-pointer group"
              title="Click to view all sections"
            >
              <div className="flex items-center gap-1.5 shrink-0 text-blue-600 font-bold text-[11px]">
                <Folder size={13} className="text-blue-600 shrink-0" />
                <span className="hidden md:inline">Section:</span>
              </div>

              <span className="truncate text-xs font-bold text-blue-950 text-left">
                {currentSection?.title || "Document Section"}
              </span>

              {currentSection && (
                <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.2 rounded bg-blue-200/60 text-blue-800">
                  {getSectionRangeLabel(currentSection.startPage, currentSection.endPage)}
                </span>
              )}

              <ChevronDown
                size={12}
                className={`text-blue-600 transition-transform shrink-0 ${isSectionMenuOpen ? "rotate-180" : ""
                  }`}
              />
            </button>

            {/* Next Section Button */}
            <button
              type="button"
              disabled={currentSectionIndex === -1 || currentSectionIndex >= sections.length - 1}
              onClick={handleNextSection}
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-medium transition ${currentSectionIndex === -1 || currentSectionIndex >= sections.length - 1
                  ? "border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200"
                }`}
              title="Jump to next section"
            >
              <span>Next Section</span>
              <ChevronRight size={11} />
            </button>

            {/* Section Selector Dropdown Menu */}
            {isSectionMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-2 py-1 border-b border-slate-100 text-[10.5px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                  <span>Document Sections ({sections.length})</span>
                  <span>Pages</span>
                </div>
                <div className="flex flex-col gap-0.5 mt-1">
                  {sections.map((sec, idx) => {
                    const isActive = currentSection?.id === sec.id;
                    return (
                      <button
                        key={sec.id || idx}
                        type="button"
                        onClick={() => handleJumpToSection(sec)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition cursor-pointer ${isActive
                            ? "bg-blue-50 text-blue-900 font-bold border border-blue-200/70"
                            : "hover:bg-slate-50 text-slate-700"
                          }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isActive ? (
                            <Check size={13} className="text-blue-600 shrink-0" />
                          ) : (
                            <Folder size={12} className="text-slate-400 shrink-0" />
                          )}
                          <span className="truncate">{sec.title}</span>
                        </div>
                        <span
                          className={`shrink-0 text-[10.5px] px-1.5 py-0.2 rounded font-semibold ${isActive
                              ? "bg-blue-200/70 text-blue-900"
                              : "bg-slate-100 text-slate-500"
                            }`}
                        >
                          {getSectionRangeLabel(sec.startPage, sec.endPage)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Render Current PDF Page Canvas */}
      <div className="relative mx-auto w-fit rounded-[14px] border border-[#e6ecf6] bg-white p-1.5 shadow-[0_6px_20px_rgba(15,23,42,0.08)] overflow-hidden">
        <PdfPage
          page={currentPdfPageObj.page}
          viewport={currentPdfPageObj.viewport}
          pageNumber={currentPdfPageObj.pageNumber}
          watermark={copyrightText}
          matches={matches}
          activeMatchId={activeMatchId}
          ocrMatches={ocrMatches}
          activeOcrMatchId={activeOcrMatchId}
        />
      </div>
    </div>
  );
};

export default PdfViewer;

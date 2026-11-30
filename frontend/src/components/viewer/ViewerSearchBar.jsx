import React, { useEffect, useRef, useState } from "react";
import { Search, ChevronUp, ChevronDown, X, Loader2, AlertTriangle, Sparkles } from "lucide-react";

const ViewerSearchBar = ({
  isOpen,
  onClose,
  searchQuery,
  setSearchQuery,
  totalMatches = 0,
  currentMatchIndex = 0,
  onNextMatch,
  onPrevMatch,
  isSearching = false,
  isScannedPdf = false,
  onTriggerOcrSearch,
  isOcrSearching = false,
  isOcrActive = false,
}) => {
  const inputRef = useRef(null);
  const [localQuery, setLocalQuery] = useState(searchQuery || "");
  const debounceTimerRef = useRef(null);

  // Sync local query when external searchQuery resets or changes
  useEffect(() => {
    setLocalQuery(searchQuery || "");
  }, [searchQuery]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
    }
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleInputChange = (e) => {
    const val = e.target.value;
    setLocalQuery(val);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      setSearchQuery(val);
    }, 180);
  };

  const handleClear = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    setLocalQuery("");
    setSearchQuery("");
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      if (localQuery !== searchQuery) {
        setSearchQuery(localQuery);
      }

      if (isScannedPdf && !isOcrActive && onTriggerOcrSearch) {
        onTriggerOcrSearch();
        return;
      }
      if (e.shiftKey) {
        onPrevMatch?.();
      } else {
        onNextMatch?.();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      onClose?.();
    }
  };

  const hasQuery = Boolean(localQuery && localQuery.trim());

  return (
    <div
      className="absolute top-3 right-4 sm:right-8 z-40 flex flex-col items-end select-none"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5 bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-[0_10px_25px_-5px_rgba(15,23,42,0.15),0_4px_10px_-2px_rgba(15,23,42,0.06)] rounded-xl px-2.5 py-1.5 text-xs transition-shadow">
        <div className="flex items-center gap-1.5 min-w-0">
          <Search size={14} className="text-slate-400 shrink-0 ml-0.5" />
          <input
            ref={inputRef}
            type="text"
            value={localQuery}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={isScannedPdf ? "Search scanned PDF..." : "Find in document..."}
            className="w-36 sm:w-48 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none border-none py-0.5 px-1 font-medium"
          />
          {hasQuery && (
            <button
              onClick={handleClear}
              type="button"
              className="h-4 w-4 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-600 transition shrink-0 cursor-pointer"
              title="Clear search"
            >
              <X size={11} />
            </button>
          )}
        </div>

        {/* Stable Match Counter / OCR status */}
        <div className="flex items-center px-1.5 shrink-0 justify-center text-[11px] min-w-[64px]">
          {isOcrSearching ? (
            <span className="flex items-center gap-1 text-amber-600 font-semibold whitespace-nowrap">
              <Loader2 size={11} className="animate-spin" />
              <span className="text-[10px]">Scanning...</span>
            </span>
          ) : isOcrActive ? (
            totalMatches > 0 ? (
              <span className="font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 whitespace-nowrap flex items-center gap-1">
                <Sparkles size={10} className="text-amber-500" />
                <span>{currentMatchIndex + 1} of {totalMatches} (OCR)</span>
              </span>
            ) : (
              <span className="font-semibold text-rose-500 whitespace-nowrap">
                0 results
              </span>
            )
          ) : hasQuery ? (
            isScannedPdf ? (
              <button
                onClick={onTriggerOcrSearch}
                type="button"
                className="flex items-center gap-1 text-[10.5px] font-semibold bg-amber-500 hover:bg-amber-600 active:scale-95 text-white px-2 py-0.5 rounded-md shadow-xs transition cursor-pointer whitespace-nowrap"
                title="Scan document using OCR to find this text"
              >
                <Sparkles size={11} />
                <span>OCR</span>
              </button>
            ) : totalMatches > 0 ? (
              <span className="font-semibold text-slate-600 whitespace-nowrap">
                {currentMatchIndex + 1} of {totalMatches}
              </span>
            ) : isSearching ? (
              <span className="flex items-center gap-1 text-slate-400 font-medium">
                <Loader2 size={10} className="animate-spin text-blue-500" />
                <span className="text-[10px]">Finding...</span>
              </span>
            ) : (
              <span className="font-semibold text-rose-500 whitespace-nowrap">
                0 results
              </span>
            )
          ) : isScannedPdf ? (
            <span
              className="text-[10.5px] font-medium text-amber-700 bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 rounded-md flex items-center gap-1 whitespace-nowrap cursor-help"
              title="Scanned PDF: This document is an image. Use OCR Search to find text."
            >
              <AlertTriangle size={10} className="shrink-0 text-amber-500" />
              Scanned
            </span>
          ) : null}
        </div>

        <div className="h-4 w-px bg-slate-200 mx-0.5 shrink-0" />

        {/* Navigation Buttons */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={onPrevMatch}
            disabled={totalMatches === 0}
            type="button"
            className="h-6 w-6 rounded-md hover:bg-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
            title="Previous match (Shift + Enter)"
          >
            <ChevronUp size={14} />
          </button>
          <button
            onClick={onNextMatch}
            disabled={totalMatches === 0}
            type="button"
            className="h-6 w-6 rounded-md hover:bg-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
            title="Next match (Enter)"
          >
            <ChevronDown size={14} />
          </button>
        </div>

        <div className="h-4 w-px bg-slate-200 mx-0.5 shrink-0" />

        {/* Close Button */}
        <button
          onClick={onClose}
          type="button"
          className="h-6 w-6 rounded-md hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 transition cursor-pointer shrink-0"
          title="Close search (Esc)"
        >
          <X size={14} />
        </button>
      </div>

      {/* Scanned PDF Context Banner with OCR Trigger Button */}
      {isScannedPdf && hasQuery && !isOcrActive && (
        <div className="mt-1.5 w-72 sm:w-80 bg-amber-50/95 backdrop-blur-md border border-amber-200/90 text-amber-900 p-2.5 rounded-xl shadow-[0_8px_20px_-4px_rgba(245,158,11,0.2)] text-[11px] leading-relaxed">
          <div className="flex items-center gap-1.5 font-semibold text-amber-900 mb-1">
            <Sparkles size={13} className="text-amber-600 shrink-0" />
            <span>Scanned Document (OCR Available)</span>
          </div>
          <p className="text-[10.5px] text-amber-800 mb-2">
            Yeh document ek scanned paper image hai. OCR technology se iske andar ka text read karke match find kiya ja sakta hai.
          </p>
          <button
            onClick={onTriggerOcrSearch}
            disabled={isOcrSearching}
            type="button"
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 active:scale-98 text-white font-semibold text-[11px] shadow-sm transition cursor-pointer disabled:opacity-60"
          >
            {isOcrSearching ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>Reading document text with OCR...</span>
              </>
            ) : (
              <>
                <Sparkles size={13} />
                <span>Find "{localQuery}" with OCR</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

export default ViewerSearchBar;

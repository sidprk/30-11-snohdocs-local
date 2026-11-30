import React, { useState, useMemo, useEffect } from "react";
import { FileText, AlignLeft, Hash, Copy, Check } from "lucide-react";

const TextViewer = ({
  textContent,
  fileName = "",
  searchQuery = "",
  activeMatchIndex = 0,
  onTotalMatchesChange = null,
}) => {
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [copied, setCopied] = useState(false);

  const lines = useMemo(() => {
    if (!textContent) return [];
    return textContent.split(/\r\n|\r|\n/);
  }, [textContent]);

  const stats = useMemo(() => {
    if (!textContent) return { lines: 0, words: 0, chars: 0 };
    const words = textContent.trim() ? textContent.trim().split(/\s+/).length : 0;
    const chars = textContent.length;
    return {
      lines: lines.length,
      words,
      chars,
    };
  }, [textContent, lines]);

  // Compute occurrences for full-text search
  const matchesList = useMemo(() => {
    if (!searchQuery || !searchQuery.trim() || !textContent) return [];
    const query = searchQuery.trim().toLowerCase();
    const result = [];
    lines.forEach((line, lineIdx) => {
      const lower = line.toLowerCase();
      let pos = 0;
      while ((pos = lower.indexOf(query, pos)) !== -1) {
        result.push({
          lineIdx,
          start: pos,
          length: query.length,
          globalIndex: result.length,
        });
        pos += query.length;
      }
    });
    return result;
  }, [searchQuery, lines, textContent]);

  useEffect(() => {
    onTotalMatchesChange?.(matchesList.length);
  }, [matchesList.length, onTotalMatchesChange]);

  useEffect(() => {
    if (matchesList.length > 0 && activeMatchIndex >= 0 && activeMatchIndex < matchesList.length) {
      const el = document.getElementById(`text-match-${activeMatchIndex}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeMatchIndex, matchesList]);

  const handleCopyAll = () => {
    if (!textContent) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textContent).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  };

  const renderLineContent = (line, lineIdx) => {
    if (!searchQuery || !searchQuery.trim()) {
      return line || "\u00A0";
    }
    const lineMatches = matchesList.filter((m) => m.lineIdx === lineIdx);
    if (lineMatches.length === 0) {
      return line || "\u00A0";
    }

    const chunks = [];
    let lastIdx = 0;
    lineMatches.forEach((m) => {
      if (m.start > lastIdx) {
        chunks.push({ text: line.substring(lastIdx, m.start), isMatch: false });
      }
      chunks.push({
        text: line.substring(m.start, m.start + m.length),
        isMatch: true,
        matchIdx: m.globalIndex,
      });
      lastIdx = m.start + m.length;
    });
    if (lastIdx < line.length) {
      chunks.push({ text: line.substring(lastIdx), isMatch: false });
    }

    return chunks.map((c, i) => {
      if (!c.isMatch) return <span key={i}>{c.text}</span>;
      const isActive = c.matchIdx === activeMatchIndex;
      return (
        <mark
          key={i}
          id={`text-match-${c.matchIdx}`}
          className={`transition-all rounded-xs px-0.5 ${
            isActive
              ? "bg-amber-400 font-bold text-slate-900 ring-2 ring-amber-500 shadow-xs"
              : "bg-yellow-300 text-slate-900"
          }`}
        >
          {c.text}
        </mark>
      );
    });
  };

  return (
    <div className="w-full flex flex-col items-center py-6 sm:py-10 px-3 sm:px-6 bg-slate-100/70 min-h-full font-sans">
      {/* Centered A4 Page Sheet */}
      <div className="w-full max-w-[850px] min-h-[950px] bg-white rounded-xl shadow-[0_4px_25px_rgba(0,0,0,0.07),0_1px_4px_rgba(0,0,0,0.04)] border border-slate-200/90 flex flex-col justify-between transition-all relative overflow-hidden">
        
        {/* Document Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 sm:px-10 pt-6 pb-4 border-b border-slate-100 bg-slate-50/50 select-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100/80 shadow-xs shrink-0">
              <FileText size={16} />
            </div>
            <div className="flex flex-col min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-slate-800 truncate" title={fileName || "Text Document"}>
                {fileName || "Text Document"}
              </h3>
              <div className="flex items-center gap-2 text-[10.5px] text-slate-400 font-medium">
                <span>{stats.lines} lines</span>
                <span>•</span>
                <span>{stats.words} words</span>
                <span>•</span>
                <span>{stats.chars} chars</span>
              </div>
            </div>
          </div>

          {/* Header Action Tools */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setShowLineNumbers(!showLineNumbers)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition cursor-pointer ${
                showLineNumbers
                  ? "bg-blue-50 text-blue-600 border-blue-200"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
              title="Toggle Line Numbers"
              type="button"
            >
              <Hash size={12} />
              <span>Lines</span>
            </button>

            <button
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition cursor-pointer"
              title="Copy All Content"
              type="button"
            >
              {copied ? (
                <>
                  <Check size={12} className="text-emerald-600" />
                  <span className="text-emerald-600">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={12} />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Document Page Content Area */}
        <div className="flex-1 p-6 sm:p-10 md:p-12 overflow-x-auto select-text">
          {lines.length === 0 ? (
            <div className="flex items-center justify-center h-48 text-xs text-slate-400 font-medium italic">
              Empty text document
            </div>
          ) : (
            <div className="font-mono text-xs sm:text-[13px] leading-[1.7] text-slate-800">
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="flex items-start hover:bg-blue-50/40 rounded-sm -mx-2 px-2 transition-colors group"
                >
                  {showLineNumbers && (
                    <span className="w-9 sm:w-11 shrink-0 text-right pr-3.5 select-none text-[11px] font-medium text-slate-300 group-hover:text-slate-400 font-mono pt-0.5">
                      {idx + 1}
                    </span>
                  )}
                  <span className="flex-1 whitespace-pre-wrap break-words">
                    {renderLineContent(line, idx)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Document Page Footer */}
        <div className="flex items-center justify-between px-6 sm:px-10 py-3.5 border-t border-slate-100 bg-slate-50/40 text-[10.5px] text-slate-400 font-medium select-none">
          <span>SnohDocs Document Page</span>
          <span>Page 1 of 1</span>
        </div>
      </div>
    </div>
  );
};

export default TextViewer;

// SummaryModal.jsx
import React from "react";
import { FiAlignLeft, FiX } from "react-icons/fi";

const SummaryModal = ({ summaryText, onClose }) => {
  return (
    <div
      className="fixed inset-0 z-[10000] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[92vw] sm:max-w-lg md:max-w-xl max-h-[88vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-100 p-4 sm:p-6 animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center pb-3 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 shrink-0">
              <FiAlignLeft size={16} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-800 m-0">
              Document Summary
            </h3>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-700 transition border-none cursor-pointer"
            aria-label="Close"
          >
            <FiX size={15} />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto my-3 sm:my-4 p-3.5 bg-slate-50/70 border border-slate-100 rounded-xl leading-relaxed text-xs sm:text-[13px] text-slate-700 text-left whitespace-pre-wrap">
          {summaryText || <span className="text-slate-400 italic">No summary available.</span>}
        </div>

        {/* Footer Actions */}
        <div className="flex justify-end pt-2 shrink-0">
          <button
            className="w-full sm:w-auto px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold rounded-xl transition shadow-xs border-none cursor-pointer"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default SummaryModal;

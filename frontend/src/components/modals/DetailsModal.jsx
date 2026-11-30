// DetailsModal.jsx
import React from "react";
import { FiFileText, FiX } from "react-icons/fi";

const DetailsModal = ({ docDetails, onClose }) => {
  const renderObject = (obj) => {
    if (!obj || typeof obj !== "object") return String(obj);

    return Object.entries(obj).map(([key, value]) => (
      <div key={key} className="mb-2 sm:mb-2.5 text-left">
        <div className="font-semibold text-blue-600 text-xs sm:text-[13px]">{key}:</div>

        {Array.isArray(value) ? (
          <ul className="ml-3 sm:ml-4 mt-1 space-y-1">
            {value.map((item, index) => (
              <li key={index} className="text-xs sm:text-[13px]">
                {typeof item === "object" ? (
                  <div className="bg-blue-50/60 border border-blue-100 p-2 sm:p-2.5 rounded-lg">
                    {renderObject(item)}
                  </div>
                ) : (
                  <span className="text-slate-700">{String(item)}</span>
                )}
              </li>
            ))}
          </ul>
        ) : typeof value === "object" ? (
          <div className="bg-slate-50 border border-slate-100 p-2 sm:p-2.5 rounded-lg mt-1 text-xs sm:text-[13px]">
            {renderObject(value)}
          </div>
        ) : (
          <div className="text-slate-700 ml-2 text-xs sm:text-[13px] break-all">{String(value)}</div>
        )}
      </div>
    ));
  };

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
              <FiFileText size={16} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-800 m-0">
              Document Details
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

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto my-3 sm:my-4 p-3 bg-slate-50/70 border border-slate-100 rounded-xl leading-relaxed text-xs sm:text-[13px]">
          {docDetails ? renderObject(docDetails) : <span className="text-slate-400">No details available.</span>}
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

export default DetailsModal;

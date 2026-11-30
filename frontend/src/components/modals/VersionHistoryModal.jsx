// VersionHistoryModal.jsx
import React from "react";
import { FiClock, FiDownload, FiX } from "react-icons/fi";

const VersionHistoryModal = ({
  versionsList,
  onClose,
  downloadVersion,
}) => {
  return (
    <div
      className="fixed inset-0 z-[10000] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[92vw] sm:max-w-md md:max-w-lg max-h-[85vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-100 p-4 sm:p-5 animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center pb-3 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 shrink-0">
              <FiClock size={16} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-800 m-0 truncate">
                Version History
              </h3>
              <p className="text-[10px] sm:text-[11px] text-slate-400 m-0 truncate">
                {versionsList[0]?.filename || "Document"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-700 transition border-none cursor-pointer shrink-0"
            aria-label="Close"
          >
            <FiX size={15} />
          </button>
        </div>

        {/* Versions List Body */}
        <div className="flex-1 overflow-y-auto my-3 space-y-2 pr-0.5">
          {versionsList && versionsList.length > 0 ? (
            versionsList.map((version) => {
              const isOriginal = version.tag === "original";
              return (
                <div
                  key={version.id}
                  className={`p-3 rounded-xl border flex flex-col sm:flex-row justify-between sm:items-center gap-2.5 transition ${
                    isOriginal
                      ? "bg-emerald-50/40 border-emerald-200/80"
                      : "bg-slate-50/60 border-slate-200/80 hover:bg-slate-50"
                  }`}
                >
                  <div className="text-left min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isOriginal
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-blue-100 text-blue-800"
                        }`}
                      >
                        {isOriginal ? "📄 Original" : `🔄 v${version.version_number}`}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {new Date(version.upload_date).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-slate-800 mt-1 truncate">
                      {version.filename}
                    </div>

                    {version.comment && (
                      <p className="text-[11px] text-slate-500 mt-0.5 mb-0 italic">
                        "{version.comment}"
                      </p>
                    )}
                  </div>

                  <button
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border-none cursor-pointer transition shadow-xs shrink-0 self-end sm:self-center ${
                      isOriginal
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "bg-blue-600 hover:bg-blue-700 text-white"
                    }`}
                    onClick={() =>
                      downloadVersion(
                        version.id,
                        isOriginal,
                        version
                      )
                    }
                  >
                    <FiDownload size={13} />
                    Download
                  </button>
                </div>
              );
            })
          ) : (
            <p className="text-xs text-slate-400 text-center py-6">No versions available.</p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex justify-end pt-2 shrink-0">
          <button
            className="w-full sm:w-auto px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition border-none cursor-pointer"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default VersionHistoryModal;

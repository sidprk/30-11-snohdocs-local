import React, { useEffect, useState } from "react";
import axiosInstance from "../../auth/axiosInstance";
import { FiMail, FiX, FiDownload } from "react-icons/fi";

const MailInboxModal = ({ onClose }) => {
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");

  useEffect(() => {
    fetchInbox();
  }, []);

  const fetchInbox = async () => {
    try {
      const res = await axiosInstance.post("/api/mail/fetch-inbox");
      setFiles(res.data || []);
    } catch {
      console.error("Failed to fetch inbox");
    }
    setLoading(false);
  };

  const saveFile = async (tempId) => {
    setSaving(tempId);
    try {
      await axiosInstance.post("/api/mail/save-document", {
        tempId,
        folder_id: 1
      });
      alert("Saved successfully");
    } catch {
      alert("Save failed");
    }
    setSaving("");
  };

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
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 shrink-0">
              <FiMail size={16} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-800 m-0">
              Email Attachments
            </h3>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-700 transition border-none cursor-pointer"
          >
            <FiX size={15} />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto my-3 space-y-2 pr-0.5">
          {loading && (
            <p className="text-xs text-slate-400 text-center py-6">Loading email attachments...</p>
          )}

          {!loading && files.length === 0 && (
            <p className="text-xs text-slate-400 text-center py-6">No documents found.</p>
          )}

          {files.map((file) => (
            <div
              key={file.tempId}
              className="p-3 bg-slate-50 border border-slate-100 rounded-xl flex items-center justify-between gap-3"
            >
              <span className="text-xs font-semibold text-slate-700 truncate">{file.fileName}</span>
              <button
                disabled={saving === file.tempId}
                onClick={() => saveFile(file.tempId)}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold border-none cursor-pointer transition shrink-0 shadow-xs"
              >
                {saving === file.tempId ? "Saving..." : "Save"}
              </button>
            </div>
          ))}
        </div>

        {/* Footer Actions */}
        <div className="flex justify-end pt-2 shrink-0">
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition border-none cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default MailInboxModal;

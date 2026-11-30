import React, { useState } from "react";
import { FileText, FileSpreadsheet, Presentation, Plus, X, ChevronDown, AlertCircle, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

export default function CreateDocument({ currentFolderId, axiosInstance, API_URL, toast }) {
  const [showTypeModal, setShowTypeModal] = useState(false);
  const [showNameModal, setShowNameModal] = useState(false);
  const [selectedType, setSelectedType] = useState(null);
  const [fileName, setFileName] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [creating, setCreating] = useState(false);

  const navigate = useNavigate();

  const handleTypeClick = (type) => {
    setSelectedType(type);
    setErrorMsg("");
    setShowTypeModal(false);
    setShowNameModal(true);
  };

  const handleCreate = async () => {
    const trimmed = fileName.trim();
    if (!trimmed) {
      setErrorMsg("Please enter a file name.");
      if (toast?.error) toast.error("Please enter a file name.");
      return;
    }

    setCreating(true);
    setErrorMsg("");

    try {
      const token = localStorage.getItem("token");

      const res = await axiosInstance.post(
        `/api/onlyoffice/create`,
        {
          name: trimmed,
          type: selectedType,
          folder_id: currentFolderId || null
        },
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      const data = res.data;

      setShowNameModal(false);
      setFileName("");
      setErrorMsg("");

      if (toast?.success) {
        toast.success(`Created "${data.filename || trimmed}" successfully.`);
      }

      const win = window.open(`/editor/${data.id}`, "_blank");
      if (win) win.opener = null;

    } catch (err) {
      console.error("Create document failed:", err);
      const serverMsg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        "Failed to create document. Please try again.";
      setErrorMsg(serverMsg);
      if (toast?.error) {
        toast.error(serverMsg);
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <button
        onClick={() => {
          setErrorMsg("");
          setShowTypeModal(true);
        }}
        className="flex items-center bg-[#2962ff] hover:bg-[#1a56db] text-white font-medium text-[12px] px-[12px] rounded-full shadow-sm cursor-pointer select-none transition-colors duration-150 h-[28px] shrink-0 whitespace-nowrap"
      >
        <Plus size={13} strokeWidth={2.5} className="mr-0.5" />
        <span className="ml-0.5">Create</span>
        <span className="opacity-30 mx-2">|</span>
        <ChevronDown size={11} strokeWidth={2} />
      </button>

      {/* TYPE SELECTION MODAL */}
      {showTypeModal && (
        <div className="fixed inset-0 bg-black/40 flex justify-center items-center z-[2000] backdrop-blur-sm">
          <div className="bg-white p-4 rounded-2xl w-[280px] shadow-2xl relative animate-in fade-in zoom-in-95 duration-200">
            <button 
              onClick={() => setShowTypeModal(false)}
              className="absolute top-3.5 right-3.5 text-gray-400 hover:text-gray-600 bg-transparent border-none cursor-pointer"
            >
              <X size={16} strokeWidth={2} />
            </button>
            
            <h3 className="text-[14px] font-bold text-gray-800 mb-3.5">Create New</h3>

            <div className="grid grid-cols-2 gap-2">
              <div 
                className="flex flex-col items-center justify-center p-3 border border-gray-100 rounded-[14px] cursor-pointer hover:shadow-md transition-all duration-200 bg-white hover:border-blue-200"
                onClick={() => handleTypeClick("docx")}
              >
                <div className="w-[32px] h-[32px] rounded-[10px] bg-blue-50 flex items-center justify-center mb-2.5">
                  <FileText size={15} className="text-blue-600" strokeWidth={2.5} />
                </div>
                <span className="text-[10.5px] font-semibold text-gray-700">Document</span>
              </div>

              <div 
                className="flex flex-col items-center justify-center p-3 border border-gray-100 rounded-[14px] cursor-pointer hover:shadow-md transition-all duration-200 bg-white hover:border-green-200"
                onClick={() => handleTypeClick("xlsx")}
              >
                <div className="w-[32px] h-[32px] rounded-[10px] bg-green-50 flex items-center justify-center mb-2.5">
                  <FileSpreadsheet size={15} className="text-green-600" strokeWidth={2.5} />
                </div>
                <span className="text-[10.5px] font-semibold text-gray-700">Spreadsheet</span>
              </div>

              <div 
                className="flex flex-col items-center justify-center p-3 border border-gray-100 rounded-[14px] cursor-pointer hover:shadow-md transition-all duration-200 bg-white hover:border-orange-200"
                onClick={() => handleTypeClick("pptx")}
              >
                <div className="w-[32px] h-[32px] rounded-[10px] bg-[#fff3e0] flex items-center justify-center mb-2.5">
                  <Presentation size={15} className="text-orange-500" strokeWidth={2.5} />
                </div>
                <span className="text-[10.5px] font-semibold text-gray-700">Presentation</span>
              </div>

              <div 
                className="flex flex-col items-center justify-center p-3 border border-gray-100 rounded-[14px] cursor-pointer hover:shadow-md transition-all duration-200 bg-white hover:border-slate-200"
                onClick={() => handleTypeClick("txt")}
              >
                <div className="w-[32px] h-[32px] rounded-[10px] bg-[#f1f5f9] flex items-center justify-center mb-2.5">
                  <FileText size={15} className="text-slate-600" strokeWidth={2.5} />
                </div>
                <span className="text-[10.5px] font-semibold text-gray-700">Text File</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NAME INPUT MODAL */}
      {showNameModal && (
        <div className="fixed inset-0 bg-black/40 flex justify-center items-center z-[2000] backdrop-blur-sm">
          <div className="bg-[#f2f4f7] p-4 rounded-[18px] w-[300px] shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <h3 className="text-[14px] font-bold text-[#1f2937] mb-4">
              Name your Document
            </h3>

            <div className="mb-4">
              <label className="block text-[10.5px] text-gray-500 mb-1.5 font-medium">File Name</label>
              <input
                type="text"
                placeholder="Enter file name..."
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !creating) {
                    e.preventDefault();
                    handleCreate();
                  }
                }}
                autoFocus
                className="w-full px-2.5 py-1.5 bg-transparent border border-gray-300 rounded-[10px] text-[11.5px] text-gray-800 outline-none focus:border-blue-600 transition-colors"
              />
            </div>

            <div className="flex justify-end items-center gap-3">
              <button
                onClick={() => setShowNameModal(false)}
                className="text-gray-500 hover:text-gray-700 text-[11px] font-medium cursor-pointer border-none bg-transparent"
              >
                Cancel
              </button>

              <button
                onClick={handleCreate}
                disabled={creating}
                className="px-3.5 py-1.5 rounded-full bg-[#1a56db] hover:bg-blue-700 disabled:opacity-60 text-white text-[11px] font-medium cursor-pointer border-none transition-colors shadow-md"
              >
                {creating ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
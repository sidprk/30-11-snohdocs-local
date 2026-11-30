import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import { X, Printer, FileText, AlertCircle } from "lucide-react";

const PrintModal = ({ isOpen, onClose, fileId, versionNum, fileName, axiosInstance }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [pdfUrl, setPdfUrl] = useState(null);
  const iframeRef = useRef(null);

  useEffect(() => {
    let active = true;

    if (isOpen && fileId) {
      setLoading(true);
      setError(null);
      setPdfUrl(null);

      const fetchPdf = async () => {
        try {
          const token = localStorage.getItem("token");
          const API_URL = process.env.REACT_APP_API_URL || "";

          const getClient = () => {
            if (axiosInstance && typeof axiosInstance.get === "function") {
              return axiosInstance;
            }
            if (axios && typeof axios.get === "function") {
              return axios;
            }
            if (axios && axios.default && typeof axios.default.get === "function") {
              return axios.default;
            }
            if (axios && axios.default && axios.default.default && typeof axios.default.default.get === "function") {
              return axios.default.default;
            }
            return axios;
          };

          const client = getClient();

          const response = await client.get(
            `${API_URL}/api/documents/print/${fileId}`,
            {
              responseType: "blob",
              headers: { Authorization: `Bearer ${token}` },
              validateStatus: (status) => status >= 200 && status < 300,
              params: {
                versionNum: versionNum || 0,
                isVersion: versionNum > 0 ? "true" : "false",
              }
            }
          );

          if (!active) return;

          if (response.status === 202) {
            const text = typeof response.data?.text === "function" ? await response.data.text() : response.data;
            let msg = "This action requires approval.";
            try {
              const obj = typeof text === "string" ? JSON.parse(text) : text;
              msg = obj.message || msg;
            } catch (e) { }
            setError(msg);
            setLoading(false);
            return;
          }

          const fileBlob = new Blob([response.data], { type: "application/pdf" });
          const blobUrl = URL.createObjectURL(fileBlob);
          setPdfUrl(blobUrl);
          setLoading(false);
        } catch (err) {
          console.error("Failed to load print PDF:", err);
          if (!active) return;

          let errMsg = "Failed to convert document to PDF for printing.";
          if (err.response?.data instanceof Blob) {
            try {
              const text = await err.response.data.text();
              const json = JSON.parse(text);
              errMsg = json.message || errMsg;
            } catch (e) {
              errMsg = err.response?.statusText || errMsg;
            }
          } else if (err.response?.data?.message) {
            errMsg = err.response.data.message;
          }
          setError(errMsg);
          setLoading(false);
        }
      };

      fetchPdf();
    }

    return () => {
      active = false;
    };
  }, [isOpen, fileId, versionNum, axiosInstance]);

  if (!isOpen) return null;

  const handlePrint = () => {
    if (iframeRef.current) {
      try {
        iframeRef.current.contentWindow.focus();
        iframeRef.current.contentWindow.print();
        return;
      } catch (err) {
        console.warn("Direct iframe print failed, opening print window:", err);
      }
    }
    if (pdfUrl) {
      const printWin = window.open(pdfUrl, "_blank");
      if (printWin) {
        printWin.focus();
        setTimeout(() => {
          try {
            printWin.print();
          } catch (e) {}
        }, 600);
      }
    }
  };

  const handleClose = () => {
    if (pdfUrl) {
      URL.revokeObjectURL(pdfUrl);
    }
    setPdfUrl(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 w-full h-full bg-slate-900/50 backdrop-blur-xs flex justify-center items-center z-[110000] p-2 sm:p-4"
      onClick={handleClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-[95vw] md:max-w-4xl h-[88vh] shadow-2xl flex flex-col overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center px-4 sm:px-6 py-3 sm:py-4 border-b border-gray-100 bg-gray-50/50">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="text-blue-600 w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <h3 className="text-xs sm:text-[15px] font-bold text-gray-800 truncate">
              Print Preview: {fileName || "Document"}
            </h3>
          </div>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full p-1 transition-colors border-none bg-transparent cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 bg-gray-100 p-4 relative">
          {loading ? (
            <div className="w-full h-full flex flex-col justify-center items-center gap-4 bg-white rounded-lg shadow-sm">
              <div className="relative flex items-center justify-center w-16 h-16">
                <div className="absolute inset-0 rounded-full border-4 border-blue-100 border-t-blue-600 animate-spin"></div>
                <Printer className="w-7 h-7 text-blue-600 animate-pulse" />
              </div>
              <div className="text-center">
                <h4 className="text-[14px] font-bold text-gray-800 tracking-tight">Preparing Document</h4>
                <p className="text-[11.5px] text-gray-500 mt-1.5 leading-relaxed">
                  Please wait while we convert and generate your print preview...
                </p>
              </div>
            </div>
          ) : error ? (
            <div className="w-full h-full flex flex-col justify-center items-center gap-3 bg-white rounded-lg p-6 text-center shadow-sm">
              <AlertCircle className="w-12 h-12 text-red-500" />
              <h4 className="text-[14px] font-bold text-gray-800">Failed to Load Print Preview</h4>
              <p className="text-[12px] text-red-500 max-w-md">{error}</p>
            </div>
          ) : pdfUrl ? (
            <iframe
              ref={iframeRef}
              src={`${pdfUrl}#toolbar=0`}
              title="PDF Print Preview"
              className="w-full h-full rounded border-0 shadow-sm bg-white"
            />
          ) : (
            <div className="w-full h-full flex flex-col justify-center items-center gap-2 bg-white rounded-lg shadow-sm">
              <span className="text-gray-500 text-[12px]">No document to display.</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end items-center px-6 py-4 gap-3 border-t border-gray-100 bg-gray-50/50">
          <button
            onClick={handleClose}
            className="bg-white border border-gray-300 hover:bg-gray-50 text-gray-800 rounded-lg px-4 py-2 cursor-pointer text-[12px] font-semibold transition-colors shadow-sm"
          >
            Close
          </button>
          <button
            onClick={handlePrint}
            disabled={loading || !!error || !pdfUrl}
            className={`rounded-lg px-5 py-2 text-[12px] font-semibold flex items-center gap-2 transition-colors shadow-sm border-none text-white ${loading || !!error || !pdfUrl
              ? "bg-gray-300 cursor-not-allowed text-gray-500"
              : "bg-blue-600 hover:bg-blue-700 cursor-pointer"
              }`}
          >
            <Printer size={14} />
            Print
          </button>
        </div>
      </div>
    </div>
  );
};

export default PrintModal;

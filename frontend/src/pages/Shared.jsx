// src/components/Shared.jsx
import React, { useState } from "react";
import SharedToMe from "./SharedToMe";
import SharedByMe from "./SharedByMe"; // We'll need to create this component


const Shared = ({axiosInstance,API_URL,RAG_URL,useUpload,toast}) => {
  const [activeTab, setActiveTab] = useState("withYou");
  const [isPreviewing, setIsPreviewing] = useState(false);

  return (
    <div
      className={`flex h-full flex-col overflow-hidden bg-[#F8FAFC] transition-all duration-150 ${
        isPreviewing ? "p-0" : "p-2.5 sm:p-[20px] pt-3 sm:pt-[22px]"
      }`}
    >
      {!isPreviewing && (
        <div className="mb-2 sm:mb-3 flex items-center shrink-0">
          <div className="inline-flex items-center bg-[#e2e8f0]/60 p-[3px] rounded-full border border-gray-200/20 shadow-[inset_0_1px_2px_rgba(0,0,0,0.02)]">
            <button
              onClick={() => setActiveTab("withYou")}
              className={`h-[26px] sm:h-[28px] rounded-full px-3.5 sm:px-4 text-[11px] sm:text-[11.5px] font-bold transition-all duration-150 flex items-center justify-center cursor-pointer border-none ${
                activeTab === "withYou"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "bg-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {activeTab === "withYou" && (
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600 mr-1.5 inline-block shrink-0" />
              )}
              With You
            </button>
            <button
              onClick={() => setActiveTab("byYou")}
              className={`h-[26px] sm:h-[28px] rounded-full px-3.5 sm:px-4 text-[11px] sm:text-[11.5px] font-bold transition-all duration-150 flex items-center justify-center cursor-pointer border-none ${
                activeTab === "byYou"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "bg-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {activeTab === "byYou" && (
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600 mr-1.5 inline-block shrink-0" />
              )}
              By You
            </button>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {activeTab === "withYou" && (
          <SharedToMe
            axiosInstance={axiosInstance}
            API_URL={API_URL}
            RAG_URL={RAG_URL}
            useUpload={useUpload}
            toast={toast}
            onPreviewChange={setIsPreviewing}
          />
        )}
        {activeTab === "byYou" && (
          <SharedByMe
            axiosInstance={axiosInstance}
            API_URL={API_URL}
            RAG_URL={RAG_URL}
            useUpload={useUpload}
            toast={toast}
            onPreviewChange={setIsPreviewing}
          />
        )}
      </div>
    </div>
  );
};

export default Shared;

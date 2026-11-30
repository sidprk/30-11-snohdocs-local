// DocxViewer.jsx
import React from "react";

const DocxViewer = ({ containerRef }) => {
  return (
    <div ref={containerRef} className="docx-container flex w-full flex-col items-center justify-center py-2 sm:py-4 px-1 sm:px-3">
      <style>{`
        #docx-mount {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          width: 100%;
          max-width: 100%;
        }
        #docx-mount .docx-wrapper {
          background: transparent !important;
          padding: 8px 0 !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: center !important;
          justify-content: center !important;
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }
        #docx-mount .docx-wrapper > section.docx {
          margin: 0 auto 16px auto !important;
          box-shadow: 0 1px 6px rgba(0, 0, 0, 0.08) !important;
          border-radius: 4px !important;
          box-sizing: border-box !important;
          max-width: 100% !important;
          position: relative !important;
          overflow: hidden !important;
        }
        .docx-page-watermark {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          pointer-events: none;
          user-select: none;
          z-index: 5;
          overflow: hidden;
          clip-path: inset(0);
          isolation: isolate;
        }
        .docx-page-watermark span {
          transform: rotate(-30deg);
          white-space: nowrap;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          font-size: 20px;
          max-width: 85%;
          text-align: center;
          color: rgba(15, 23, 42, 0.18);
          pointer-events: none;
        }
        #docx-mount .docx-wrapper table,
        .docx-wrapper table {
          direction: ltr !important;
          writing-mode: horizontal-tb !important;
          border-collapse: collapse !important;
        }
        #docx-mount .docx-wrapper table td,
        #docx-mount .docx-wrapper table th,
        #docx-mount .docx-wrapper p,
        #docx-mount .docx-wrapper span,
        #docx-mount .docx-wrapper div {
          writing-mode: horizontal-tb !important;
          direction: ltr !important;
        }
        #docx-mount span[style*="background-color: black"],
        #docx-mount span[style*="background-color: rgb(0, 0, 0)"],
        #docx-mount span[style*="background-color:#000000"],
        #docx-mount span[style*="background-color: #000000"] {
          background-color: #000000 !important;
          color: #000000 !important;
          border-radius: 2px !important;
          user-select: none !important;
        }
        #docx-mount span[style*="background-color: white"],
        #docx-mount span[style*="background-color: rgb(255, 255, 255)"],
        #docx-mount span[style*="background-color:#ffffff"],
        #docx-mount span[style*="background-color: #ffffff"] {
          background-color: #ffffff !important;
          color: #ffffff !important;
          border-radius: 2px !important;
          user-select: none !important;
        }
        @media (max-width: 768px) {
          .docx-container {
            padding: 4px 0 !important;
          }
          #docx-mount .docx-wrapper {
            padding: 4px 0 !important;
          }
          #docx-mount .docx-wrapper > section.docx {
            width: 96% !important;
            min-width: 0 !important;
            max-width: 96% !important;
            padding: 16px 12px !important;
            margin: 0 auto 12px auto !important;
            box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06) !important;
            box-sizing: border-box !important;
          }
        }
      `}</style>
      <div id="docx-mount" className="w-full flex flex-col items-center" />
    </div>
  );
};

export default DocxViewer;


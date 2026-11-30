import React from "react";
import { toast } from "react-toastify";
import { ShieldAlert, Clock, CheckCircle, ArrowRight } from "lucide-react";

/**
 * Custom Approval Toast Content Component
 */
const ApprovalToastContent = ({ title, message, subtext }) => {
  return (
    <div className="flex items-start gap-3.5 w-full py-1">
      {/* Icon Badge */}
      <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0 shadow-sm mt-0.5">
        <ShieldAlert size={22} className="text-amber-600" />
      </div>

      {/* Text Content */}
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[14px] font-bold text-gray-900 tracking-tight">
            {title || "Approval Required"}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-100 text-amber-800 border border-amber-300/80 shadow-xs">
            <Clock size={11} className="text-amber-700 animate-pulse" />
            <span>Pending Review</span>
          </span>
        </div>

        <p className="text-[12.5px] text-gray-700 leading-snug m-0 font-medium">
          {message}
        </p>

        <span className="text-[11px] text-gray-500 flex items-center gap-1.5 mt-0.5">
          <span>{subtext || "Request sent to designated approver."}</span>
        </span>
      </div>
    </div>
  );
};

/**
 * Show a prominent, readable Approval Toast that stays for 8.5 seconds (or pauses on hover).
 * @param {string} message - The approval message from backend or default text
 * @param {object} options - Optional configuration overrides
 */
export const showApprovalToast = (message, options = {}) => {
  const displayMsg =
    message ||
    "This action requires approval. Approval request has been created and sent to your designated approver.";

  return toast(
    <ApprovalToastContent
      title={options.title || "Approval Required"}
      message={displayMsg}
      subtext={options.subtext || "Request sent to designated approver. Hover to pause."}
    />,
    {
      position: "bottom-center",
      autoClose: options.autoClose || 8500, // 8.5 seconds to comfortably read!
      hideProgressBar: false,
      closeOnClick: true,
      pauseOnHover: true,
      draggable: true,
      className: "approval-custom-toast",
      bodyClassName: "approval-custom-toast-body",
      progressClassName: "approval-custom-toast-progress",
      ...options,
    }
  );
};

export default showApprovalToast;

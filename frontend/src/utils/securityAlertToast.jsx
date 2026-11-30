import React from "react";
import { toast } from "react-toastify";
import { ShieldAlert, AlertTriangle, ExternalLink, Globe, HardDriveDownload } from "lucide-react";

/**
 * Play a subtle, non-intrusive dual-tone emergency alert beep using browser Web Audio API
 */
const playSecurityAudioChime = () => {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    // Dual pitch emergency chime (880Hz -> 587Hz)
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(587, ctx.currentTime + 0.15);

    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch (e) {
    // Audio autoplay restrictions or unsupported browser
  }
};

/**
 * Custom High-Priority Security Anomaly Toast Content Component
 */
const SecurityAlertToastContent = ({ alert, onNavigate, closeToast }) => {
  const isBulkDownload = alert.alertType === "BULK_DOWNLOAD";

  return (
    <div className="w-full flex flex-col gap-2.5 p-1 select-none">
      {/* Top Banner Header */}
      <div className="flex items-center justify-between gap-2 border-b border-red-200/80 pb-2">
        <div className="flex items-center gap-2">
          <div className="relative flex items-center justify-center w-8 h-8 rounded-lg bg-red-600 text-white shadow-md shadow-red-500/30">
            <ShieldAlert size={18} className="animate-pulse" />
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white animate-ping" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-black tracking-wider uppercase px-1.5 py-0.5 rounded bg-red-100 text-red-800 border border-red-300">
                CRITICAL SECURITY ALERT
              </span>
              <span className="text-[11px] font-bold text-red-700">
                {isBulkDownload ? "Data Exfiltration Risk" : "Suspicious Login"}
              </span>
            </div>
            <h4 className="text-[13px] font-extrabold text-slate-900 leading-tight m-0">
              {alert.title || "Security Anomaly Detected"}
            </h4>
          </div>
        </div>
      </div>

      {/* Message & Context */}
      <div className="text-[12px] text-slate-700 font-medium leading-relaxed bg-red-50/70 p-2.5 rounded-lg border border-red-100">
        <p className="m-0 mb-1.5 text-slate-900 font-semibold">
          {alert.message}
        </p>
        <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-600 pt-1 border-t border-red-200/60">
          <div className="truncate">
            <span className="font-bold text-slate-700">User:</span>{" "}
            {alert.userName || alert.userEmail || "Unknown"}
          </div>
          <div className="truncate font-mono">
            <span className="font-bold font-sans text-slate-700">IP:</span>{" "}
            {alert.ipAddress || "Unknown"}
          </div>
          {alert.locationInfo && (
            <div className="col-span-2 truncate flex items-center gap-1 text-slate-600">
              <Globe size={11} className="text-slate-400 shrink-0" />
              <span>{alert.locationInfo}</span>
            </div>
          )}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[10px] text-slate-600 font-semibold">
          SnohDocs Threat Monitor
        </span>
        <button
          type="button"
          onClick={() => {
            closeToast?.();
            if (onNavigate) {
              onNavigate("/settings/system-audit");
            } else {
              window.location.href = "/settings/system-audit";
            }
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11.5px] font-bold shadow-xs hover:shadow transition-all cursor-pointer"
        >
          <span>Inspect in Audit</span>
          <ExternalLink size={12} />
        </button>
      </div>
    </div>
  );
};

/**
 * Show High-Priority Persistent Security Alert Toast
 */
export const showSecurityAlertToast = (alertData, navigate = null) => {
  // Play subtle warning sound
  playSecurityAudioChime();

  return toast(
    ({ closeToast }) => (
      <SecurityAlertToastContent
        alert={alertData}
        onNavigate={navigate}
        closeToast={closeToast}
      />
    ),
    {
      position: "top-right",
      autoClose: 12000, // Stays 12 seconds so admin has ample time to react
      hideProgressBar: false,
      closeOnClick: false,
      pauseOnHover: true,
      draggable: true,
      className: "security-anomaly-custom-toast border-2 border-red-500 shadow-2xl rounded-xl bg-white",
      bodyClassName: "p-1",
      progressClassName: "bg-red-600"
    }
  );
};

export default showSecurityAlertToast;

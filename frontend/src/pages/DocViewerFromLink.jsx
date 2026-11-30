import React, { useRef, useState, useEffect } from "react";
import { renderAsync } from "docx-preview";
import { redirect, useLocation } from "react-router-dom";
import * as XLSX from "xlsx";
import PptViewer from "../components/viewer/PptViewer";
// import axiosInstance from "../auth/axiosInstance";
import axios from "axios";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Pencil, ExternalLink } from "lucide-react";

// Use public/ worker copied during postinstall (served from root)
const resolvedWorkerSrc =
  typeof window !== "undefined" && window.location?.origin
    ? `${window.location.origin}/pdf.worker.min.js`
    : "/pdf.worker.min.js";

try {
  if (pdfjsLib?.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = resolvedWorkerSrc;
  }
} catch (e) {
  console.warn("Could not set pdf workerSrc:", e);
}

console.log("AXIOS IMPORT =", axios);
console.log("AXIOS TYPE =", typeof axios);
console.log("AXIOS.POST =", typeof axios?.post);

export default function DocViewerFromLink({ source = "owner", axiosInstance, setAccessToken, toast, API_URL }) {
  const activeApiUrl = API_URL || process.env.REACT_APP_API_URL || "http://localhost:3009";
  const location = useLocation();
  const containerRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [fileUrl, setFileUrl] = useState(null);
  const [error, setError] = useState("");
  const [blobUrl, setBlobUrl] = useState(null);
  const [pdfBytes, setPdfBytes] = useState(null);
  const [mimeType, setMimeType] = useState(null);
  const [fileName, setFileName] = useState("");
  const [pptBuffer, setPptBuffer] = useState(null);
  const [excelData, setExcelData] = useState(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [selectedCell, setSelectedCell] = useState(null);
  const [payloadData, setPayloadData] = useState("");
  const [emailFromVerifyToken, setEmailFromVerifyToken] = useState("");
  const [fileUrlState, setFileUrlState] = useState(fileUrl || "");
  const [documentIdState, setDocumentIdState] = useState(
    payloadData.documentId || null
  );
  const [patchesMap, setPatchesMap] = useState({});
  const [tokenPayload, setTokenPayload] = useState(null);
  const [isLinkExpired, setIsLinkExpired] = useState(false);
  const [isLinkRevoked, setIsLinkRevoked] = useState(false);
  const [isLinkInvalid, setIsLinkInvalid] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [canDownload, setCanDownload] = useState(false);
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [passwordValue, setPasswordValue] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [verifyingPassword, setVerifyingPassword] = useState(false);
  const [verifiedToken, setVerifiedToken] = useState(null);
  const verifiedTokenRef = useRef(null);
  const [isLocked, setIsLocked] = useState(false);
  const isLockedRef = useRef(false);
  const lastScreenshotAlertRef = useRef(0);

  useEffect(() => {
    isLockedRef.current = isLocked;
  }, [isLocked]);
  const [timeRemainingSec, setTimeRemainingSec] = useState(null);
  const [isStandaloneApp, setIsStandaloneApp] = useState(false);

  useEffect(() => {
    try {
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true ||
        (window.screenTop === 0 && window.screenY === 0 && !window.menubar?.visible);
      setIsStandaloneApp(!!isStandalone);
    } catch (e) { }
  }, []);

  // Extract shared user email immediately from token in URL for confidential watermark
  useEffect(() => {
    try {
      const qs = new URLSearchParams(location.search);
      const token = qs.get("token");
      if (token) {
        const parts = token.split(".");
        if (parts.length === 3) {
          const parsed = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
          if (parsed?.email) {
            setEmailFromVerifyToken(parsed.email);
          }
        }
      }
    } catch (e) {
      console.warn("Immediate token decode warning:", e);
    }
  }, [location.search]);

  const [copyrightText, setCopyrightText] = useState("");

  // Fetch configured watermark / copyright text from backend
  useEffect(() => {
    let isMounted = true;
    const fetchCopyright = async () => {
      try {
        const res = await axios.get(`${activeApiUrl}/api/documents/copyright`);
        const payload = res.data ?? {};
        const text = typeof payload === "string" ? payload : payload.text || "";
        if (isMounted && text && text.trim()) {
          setCopyrightText(text.trim());
        }
      } catch (err) {
        console.warn("Could not fetch global copyright text:", err);
      }
    };
    fetchCopyright();
    return () => {
      isMounted = false;
    };
  }, [activeApiUrl]);

  const confidentialEmail =
    emailFromVerifyToken ||
    payloadData?.email ||
    tokenPayload?.email ||
    "";

  // Watermark text configured in system (from Copyright & Watermark settings)
  const watermarkText =
    copyrightText ||
    payloadData?.watermarkText ||
    payloadData?.copyrightText ||
    "© 2026 All rights reserved.";

  // Ensure watermark is attached to each page of multi-page rendered DOCX
  useEffect(() => {
    if (!watermarkText) return;
    const timer = setTimeout(() => {
      const mountNode = document.getElementById("docx-mount");
      if (!mountNode) return;
      const sections = mountNode.querySelectorAll("section.docx");
      sections.forEach((sec) => {
        let wmDiv = sec.querySelector(".docx-page-watermark");
        if (!wmDiv) {
          wmDiv = document.createElement("div");
          wmDiv.className = "docx-page-watermark";
          const wmSpan = document.createElement("span");
          wmSpan.textContent = watermarkText;
          wmDiv.appendChild(wmSpan);
          sec.appendChild(wmDiv);
        } else {
          const span = wmDiv.querySelector("span");
          if (span) span.textContent = watermarkText;
        }
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [watermarkText, loading, blobUrl]);

  const getDecodedData = async (token, password) => {
    console.log("TOKEN RECEIVED =", token);
    console.log("activeApiUrl =", activeApiUrl);
    console.log("AXIOS =", axios);
    console.log("AXIOS.POST =", typeof axios?.post);

    const res = await axios.post(
      `${activeApiUrl}/api/documents/verify-download-token`,
      { token, password },
      {
        headers: {
          "Content-Type": "application/json",
        },
      }
    );

    console.log("VERIFY RESPONSE =", res);

    return res.data;
  };

  const fetchPayload = React.useCallback(async (password = null) => {
    console.log("========== fetchPayload START ==========");

    try {
      console.log("location.search =>", location.search);

      const qs = new URLSearchParams(location.search);
      const token = qs.get("token");

      console.log("token =>", token);
      console.log("activeApiUrl =>", activeApiUrl);

      if (!token) {
        console.error("❌ Token not found in URL");
        setError("Invalid or Missing Link.");
        setIsLinkInvalid(true);
        setLoading(false);
        return;
      }

      // If already verified with password and no password passed, skip unauthenticated check
      if (!password && verifiedTokenRef.current) {
        console.log("Document already verified with password, skipping unauthenticated check");
        return;
      }

      // If verifying password, show loader or clear errors
      if (!password) {
        setLoading(true);
      }
      setError("");

      console.log("🚀 Calling getDecodedData()");
      const responseData = await getDecodedData(token, password);

      if (responseData && responseData.passwordRequired) {
        console.log("🔑 Password required for this token");
        setPasswordRequired(true);
        setLoading(false);
        return;
      }

      const payload = responseData?.data;
      const fileAccessToken = responseData?.fileAccessToken;

      if (responseData?.watermarkText) {
        setCopyrightText(responseData.watermarkText);
      } else if (responseData?.copyrightText) {
        setCopyrightText(responseData.copyrightText);
      }

      if (fileAccessToken) {
        verifiedTokenRef.current = fileAccessToken;
        setVerifiedToken(fileAccessToken);
      }

      // Password verified successfully, close password modal immediately
      setPasswordRequired(false);
      setPasswordError("");

      setPayloadData(payload || {});
      if (payload?.email) {
        setEmailFromVerifyToken(payload.email);
      }

      if (!payload) {
        console.error("❌ Payload is null/undefined");
        setError("Access Denied...");
        setIsLinkInvalid(true);
        setCanEdit(false);
        setCanDownload(false);
        setLoading(false);
        return;
      }

      console.log("Setting token payload...");
      setTokenPayload(payload);

      const nowSec = Math.floor(Date.now() / 1000);
      console.log("nowSec =>", nowSec);

      let expSec = null;
      if (payload.exp) {
        expSec = Number(payload.exp);
        console.log("payload.exp =>", payload.exp);
      } else if (payload.expiry) {
        console.log("payload.expiry =>", payload.expiry);
        const d = new Date(payload.expiry);
        if (!isNaN(d)) {
          expSec = Math.floor(d.getTime() / 1000);
        }
      }

      console.log("expSec =>", expSec);

      if (expSec && nowSec >= expSec) {
        console.error("❌ Link Expired");
        setIsLinkExpired(true);
        setError("Link expired");
        setCanEdit(false);
        setLoading(false);
        return;
      }

      console.log("✅ Link Valid");
      setIsLinkExpired(false);
      setIsLinkRevoked(false);
      setIsLinkInvalid(false);

      const role = String(payload.role || payload.roleName || payload.permission || source || "").toLowerCase();
      console.log("role =>", role);

      const isOwner = role === "owner" || role.includes("owner");
      const isEditor = !isOwner && (role === "edit" || role === "editor" || role.includes("edit"));
      const isViewer = !isOwner && !isEditor;

      // Edit permission: ONLY for Owner or Editor
      const editable = isOwner || isEditor;
      console.log("editable =>", editable);
      setCanEdit(editable);

      // Download permission: ONLY for Owner (Viewers and Editors cannot download)
      const allowDownload = isOwner;
      console.log("allowDownload =>", allowDownload);
      setCanDownload(allowDownload);

      if (payload.documentId) {
        console.log("Setting documentIdState =>", payload.documentId);
        setDocumentIdState((prev) => prev || payload.documentId);
      }

      const initialFilename = payload.filename || payload.fileName || payload.itemName || "";
      if (initialFilename) {
        setFileName((prev) => prev || initialFilename);
        setFileUrl((prev) => prev || initialFilename);
        setFileUrlState((prev) => prev || initialFilename);
      }

      try {
        const versionNum = payload.versionNumber || 0;
        console.log(
          "Calling getFileName API =>",
          `${activeApiUrl}/api/documents/getFileName/${payload.documentId}?versionNum=${versionNum}`
        );

        const response = await axios.get(
          `${activeApiUrl}/api/documents/getFileName/${payload.documentId}?versionNum=${versionNum}`
        );

        console.log("getFileName Response =>", response);
        if (response.data && response.data.filename) {
          setFileUrl(response.data.filename);
          setFileName(response.data.filename);
          setFileUrlState(response.data.filename);
        }
      } catch (err) {
        console.warn("⚠️ getFileName API Warning (non-fatal, continuing to document download):", err);
        // Do NOT call setError() here! getFileName is only for displaying the filename in the header.
        // It should never block the document preview or download.
        if (!initialFilename) {
          setFileName("Document");
          setFileUrl("Document");
          setFileUrlState("Document");
        }
      } finally {
        setPasswordRequired(false);
        console.log("Loading false");
        setLoading(false);
      }
    } catch (err) {
      console.error("❌ fetchPayload Main Error", err);
      if (password) {
        setPasswordError(err.response?.data?.message || "Invalid or incorrect password");
      } else {
        const status = err.response?.status;
        const msg = String(err.response?.data?.message || "").toLowerCase();
        if (status === 403 || msg.includes("revoked")) {
          setIsLinkRevoked(true);
          setError("This share link has been revoked by the owner.");
        } else if (status === 410 || msg.includes("expired") || err.response?.data?.error?.name === "TokenExpiredError") {
          setIsLinkExpired(true);
          setError("This share link has expired.");
        } else {
          setIsLinkInvalid(true);
          setError(err.response?.data?.message || "Invalid or inaccessible link");
        }
        setCanEdit(false);
        setCanDownload(false);
      }
      setLoading(false);
    }

    console.log("========== fetchPayload END ==========");
  }, [location.search, activeApiUrl]);

  useEffect(() => {
    fetchPayload();
  }, [fetchPayload]);

  useEffect(() => {
    setFileUrlState(fileUrl || "");
    if (payloadData.documentId) setDocumentIdState(payloadData.documentId);
  }, [fileUrl, payloadData.documentId]);

  // Live Auto-Expiration Countdown Timer
  useEffect(() => {
    if (!tokenPayload || isLinkExpired) return;

    let targetExpSec = null;
    if (tokenPayload.exp) {
      targetExpSec = Number(tokenPayload.exp);
    } else if (tokenPayload.expiry) {
      const d = new Date(tokenPayload.expiry);
      if (!isNaN(d.getTime())) {
        targetExpSec = Math.floor(d.getTime() / 1000);
      }
    }

    if (!targetExpSec) return;

    const initialNow = Math.floor(Date.now() / 1000);
    // If expiration is more than 1 year (e.g. permanent link), do not show ticking countdown
    if (targetExpSec - initialNow > 365 * 24 * 3600) {
      setTimeRemainingSec(null);
      return;
    }

    const checkAndTick = () => {
      const currentNow = Math.floor(Date.now() / 1000);
      const diff = targetExpSec - currentNow;
      if (diff <= 0) {
        setTimeRemainingSec(0);
        setIsLinkExpired(true);
        setError("This share link has expired.");
        setCanEdit(false);
        setCanDownload(false);
        setBlobUrl(null);
      } else {
        setTimeRemainingSec(diff);
      }
    };

    checkAndTick();
    const timerInterval = setInterval(checkAndTick, 1000);
    return () => clearInterval(timerInterval);
  }, [tokenPayload, isLinkExpired]);

  const formatCountdown = (seconds) => {
    if (seconds == null || seconds <= 0) return "00s";
    const days = Math.floor(seconds / (24 * 3600));
    const hours = Math.floor((seconds % (24 * 3600)) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (days > 0) {
      return `${days}d ${hours}h ${minutes}m ${secs}s`;
    }
    if (hours > 0) {
      return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
    }
    return `${String(minutes).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  };

  useEffect(() => {
    // Only enable screenshot protection if document is fully unlocked and rendered
    if (loading || isLinkExpired || passwordRequired) return;

    // Screenshot protection is strictly for Viewers (Owners & Editors have edit and download privileges)
    if (canEdit) return;

    const preventDefault = (e) => e.preventDefault();
    document.addEventListener("contextmenu", preventDefault);
    document.addEventListener("dragstart", preventDefault);
    document.addEventListener("copy", preventDefault);

    const triggerLock = async (showAlert = false) => {
      setIsLocked(true);
      isLockedRef.current = true;
      const overlay = document.getElementById("screenshot-lock-overlay");
      if (overlay) {
        overlay.style.display = "flex";
      }
      const viewerContainer = document.querySelector(".document-viewer-container");
      if (viewerContainer) {
        viewerContainer.style.filter = "blur(40px)";
        viewerContainer.style.webkitFilter = "blur(40px)";
      }
      const contentEl = document.querySelector(".document-content");
      if (contentEl) {
        contentEl.style.filter = "blur(40px)";
        contentEl.style.webkitFilter = "blur(40px)";
      }
      document.querySelectorAll("canvas, .docx-container, img").forEach((el) => {
        el.style.filter = "blur(40px)";
        el.style.webkitFilter = "blur(40px)";
      });

      // Clear clipboard gracefully only when user explicitly tried to capture
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText("").catch(() => { });
        }
      } catch (err) { }

      // ONLY show the toast alert if user explicitly attempted a screenshot
      // Throttled with a 4s cooldown and unique toastId so it never appears repeatedly/continuously
      if (showAlert) {
        const now = Date.now();
        if (now - lastScreenshotAlertRef.current > 4000) {
          lastScreenshotAlertRef.current = now;
          const toastOptions = {
            toastId: "doc-screenshot-protection-alert",
            autoClose: 3500,
            hideProgressBar: false,
            closeOnClick: true,
            pauseOnHover: true,
          };
          if (toast && typeof toast.error === "function") {
            toast.error("⚠️ Screenshot Alert: Capturing screenshots is strictly disabled on this document!", toastOptions);
          } else if (toast && typeof toast.warning === "function") {
            toast.warning("⚠️ Screenshot Alert: Capturing screenshots is strictly disabled on this document!", toastOptions);
          }
        }
      }
    };

    const handleKeyDown = (e) => {
      // Ignore keydown auto-repeats from holding a key
      if (e.repeat) return;

      const isInput = e.target && (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "TEXTAREA" ||
        e.target.isContentEditable ||
        (typeof e.target.closest === "function" && e.target.closest("input, textarea, [contenteditable='true']"))
      );

      // 1. Direct PrintScreen key
      if (e.key === "PrintScreen" || e.code === "PrintScreen") {
        e.preventDefault();
        e.stopPropagation();
        triggerLock(true);
        return;
      }

      // If user is actively typing in an input field, do not treat character keys as screenshots
      if (isInput) return;

      // 2. Windows Snipping Tool: Win + Shift + S
      if (e.metaKey && e.shiftKey && (e.key === "s" || e.key === "S" || e.code === "KeyS")) {
        e.preventDefault();
        e.stopPropagation();
        triggerLock(true);
        return;
      }

      // 3. Browser / Edge capture: Ctrl + Shift + S / Ctrl + Shift + X
      if (e.ctrlKey && e.shiftKey && (e.code === "KeyS" || e.code === "KeyX" || e.key === "s" || e.key === "S" || e.key === "x" || e.key === "X")) {
        e.preventDefault();
        e.stopPropagation();
        triggerLock(true);
        return;
      }

      // 4. Mac Screenshot shortcuts: Cmd + Shift + 3 / 4 / 5
      if (e.metaKey && e.shiftKey && ["3", "4", "5"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        triggerLock(true);
        return;
      }

      // 5. Block Ctrl+S / Cmd+S (Save) for non-editors
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        if (!canEdit) {
          e.preventDefault();
          return;
        }
      }

      // 6. Block Ctrl+P / Cmd+P (Print to PDF/save) for viewers
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        if (!canDownload) {
          e.preventDefault();
          return;
        }
      }
    };

    const handleKeyUp = (e) => {
      if (e.key === "PrintScreen" || e.code === "PrintScreen") {
        // Ensure screen lock remains active, but do not show another duplicate toast
        if (!isLockedRef.current) {
          triggerLock(false);
        }
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);

    return () => {
      document.removeEventListener("contextmenu", preventDefault);
      document.removeEventListener("dragstart", preventDefault);
      document.removeEventListener("copy", preventDefault);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
    };
  }, [loading, isLinkExpired, passwordRequired, toast, canEdit, canDownload]);

  useEffect(() => {
    const targetDocId = payloadData?.documentId || documentIdState;
    if (!targetDocId) return;
    if (isLinkExpired) {
      setLoading(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    setError("");
    setBlobUrl(null);
    setPdfBytes(null);
    setPptBuffer(null);
    setExcelData(null);
    containerRef.current && (containerRef.current.innerHTML = "");

    const fetchAndRender = async () => {
      try {
        let requestUrl;

        const qs = new URLSearchParams(location.search);
        const token = qs.get("token");

        if (token && targetDocId) {
          const versionNum = payloadData?.versionNumber || 0;
          const activeToken = verifiedToken || verifiedTokenRef.current || token;
          requestUrl = `${activeApiUrl}/api/documents/downloadByLink/${targetDocId}?token=${activeToken}&versionNum=${versionNum}&preview=true`;
        } else if (source === "shared" && targetDocId) {
          requestUrl = `${activeApiUrl}/api/documents/fetch-shared-doc-by-url/${targetDocId}`;
        } else if (source === "owner" && targetDocId) {
          requestUrl = `${activeApiUrl}/api/documents/fetchSingleDoc/${targetDocId}`;
        } else {
          throw new Error("No valid file source or URL provided");
        }

        const res = await axios.get(requestUrl, {
          responseType: "arraybuffer",
        });
        if (!mounted) return;
        const contentType = res.headers["content-type"] || "";
        setMimeType(contentType);
        const arrayBuffer = res.data;

        // Try extracting real filename from Content-Disposition header if available
        const contentDisposition = res.headers["content-disposition"] || "";
        let currentExtractedName = fileUrlState || fileName || "";
        if (contentDisposition) {
          const match = contentDisposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
          if (match && match[1]) {
            const headerName = decodeURIComponent(match[1].trim());
            currentExtractedName = headerName;
            setFileName(headerName);
            setFileUrl(headerName);
            setFileUrlState(headerName);
          }
        }

        const effectiveFileName = (currentExtractedName || fileName || fileUrlState || "").toLowerCase();
        const isPdf = contentType.includes("application/pdf") || effectiveFileName.endsWith(".pdf");
        const isPpt =
          !isPdf &&
          (contentType.includes("presentationml") ||
            contentType.includes("powerpoint") ||
            contentType.includes("presentation") ||
            effectiveFileName.endsWith(".pptx") ||
            effectiveFileName.endsWith(".ppt") ||
            effectiveFileName.endsWith(".odp"));
        const isDocx = !isPdf && !isPpt && (contentType.includes("vnd.openxmlformats-officedocument.wordprocessingml.document") || effectiveFileName.endsWith(".docx"));
        const isExcel = !isPdf && !isPpt && (contentType.includes("spreadsheetml.sheet") || effectiveFileName.endsWith(".xlsx") || effectiveFileName.endsWith(".xls"));
        const isImage = !isPpt && (contentType.startsWith("image/") || /\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(effectiveFileName));
        const isText =
          contentType.includes("text/plain") ||
          contentType.includes("application/json") ||
          contentType.includes("text/html") ||
          contentType.includes("text/css") ||
          contentType.includes("text/csv") ||
          contentType.includes("javascript") ||
          contentType.includes("xml") ||
          fileUrlState.toLowerCase().endsWith(".txt") ||
          fileUrlState.toLowerCase().endsWith(".json") ||
          fileUrlState.toLowerCase().endsWith(".html") ||
          fileUrlState.toLowerCase().endsWith(".xml") ||
          fileUrlState.toLowerCase().endsWith(".js") ||
          fileUrlState.toLowerCase().endsWith(".jsx") ||
          fileUrlState.toLowerCase().endsWith(".ts") ||
          fileUrlState.toLowerCase().endsWith(".tsx") ||
          fileUrlState.toLowerCase().endsWith(".css") ||
          fileUrlState.toLowerCase().endsWith(".csv") ||
          fileUrlState.toLowerCase().endsWith(".md") ||
          fileUrlState.toLowerCase().endsWith(".yaml") ||
          fileUrlState.toLowerCase().endsWith(".yml") ||
          fileUrlState.toLowerCase().endsWith(".ini") ||
          fileUrlState.toLowerCase().endsWith(".conf") ||
          fileUrlState.toLowerCase().endsWith(".log");

        // PDF
        if (isPdf) {
          setPdfBytes(arrayBuffer.slice(0));
          const blob = new Blob([arrayBuffer], { type: "application/pdf" });
          const urlObj = URL.createObjectURL(blob);
          setBlobUrl(urlObj);
          setMimeType("application/pdf");
        }

        // DOCX
        else if (isDocx) {
          setMimeType("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
          try {
            setTimeout(async () => {
              const mountNode = containerRef.current?.querySelector("#docx-mount") || containerRef.current;
              if (mountNode) {
                mountNode.innerHTML = "";
                await renderAsync(arrayBuffer, mountNode, null, {
                  experimental: false,
                  inWrapper: true,
                  ignoreWidth: false,
                  breakPages: true,
                  ignoreLastRenderedPageBreak: true,
                  useBase64URL: true,
                  useMathMLPolyfill: true,
                });
                if (watermarkText) {
                  const sections = mountNode.querySelectorAll("section.docx");
                  sections.forEach((sec) => {
                    if (!sec.querySelector(".docx-page-watermark")) {
                      const wmDiv = document.createElement("div");
                      wmDiv.className = "docx-page-watermark";
                      const wmSpan = document.createElement("span");
                      wmSpan.textContent = watermarkText;
                      wmDiv.appendChild(wmSpan);
                      sec.appendChild(wmDiv);
                    }
                  });
                }
                // Style blackout runs in docx-preview
                const allDocxSpans = mountNode.querySelectorAll("span");
                allDocxSpans.forEach((sp) => {
                  if (sp.textContent && sp.textContent.includes("█")) {
                    sp.style.backgroundColor = "#090a0e";
                    sp.style.color = "#090a0e";
                    sp.style.borderRadius = "2px";
                    sp.style.display = "inline-block";
                    sp.style.lineHeight = "1.1";
                  }
                });
              }
            }, 50);
          } catch (e) {
            console.error("docx-preview failed:", e);
            setError("DOCX preview failed — try downloading the file.");
          }
        }

        // XLSX / Excel
        else if (isExcel) {
          setMimeType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
          const wb = XLSX.read(arrayBuffer, { type: "array" });

          const sheetsData = wb.SheetNames.map((sheetName) => {
            const sheet = wb.Sheets[sheetName];
            const jsonData = XLSX.utils.sheet_to_json(sheet, {
              header: 1,
              defval: "",
            });
            let maxColumns = 0;
            if (jsonData.length > 0)
              maxColumns = Math.max(...jsonData.map((r) => r.length));
            const containerCols = 11;
            const displayColumns = Math.max(maxColumns, containerCols);
            const filled = jsonData.map((row) => {
              const nr = Array.isArray(row) ? [...row] : [];
              while (nr.length < displayColumns) nr.push("");
              return nr;
            });
            const minRows = 20;
            while (filled.length < minRows) {
              filled.push(new Array(displayColumns).fill(""));
            }
            const colWidths = [];
            if (sheet["!cols"]) {
              sheet["!cols"].forEach((c) => colWidths.push(c.width || 100));
            } else {
              for (let i = 0; i < displayColumns; i++) {
                let maxW = 80;
                for (let r = 0; r < filled.length; r++) {
                  const v = filled[r][i];
                  if (v !== undefined && v !== "") {
                    const cw = String(v).length * 8 + 16;
                    if (cw > maxW) maxW = Math.min(cw, 300);
                  }
                }
                colWidths.push(maxW);
              }
            }

            return {
              name: sheetName,
              data: filled,
              colWidths,
              maxColumns: displayColumns,
            };
          });
          setExcelData(sheetsData);
          if (documentIdState) {
            await applyServerPatches(documentIdState);
          }
        }

        // image fallback
        else if (isImage) {
          setMimeType(contentType.startsWith("image/") ? contentType : "image/png");
          const blob = new Blob([arrayBuffer], {
            type: contentType.startsWith("image/") ? contentType : "image/*",
          });
          const urlObj = URL.createObjectURL(blob);
          setBlobUrl(urlObj);
        }

        // PPT / PPTX Presentation
        else if (isPpt) {
          setMimeType("application/vnd.openxmlformats-officedocument.presentationml.presentation");
          setPptBuffer(arrayBuffer);
        }

        // text fallback
        else if (isText) {
          setMimeType("text/plain");
          let text = new TextDecoder("utf-8").decode(arrayBuffer);
          if (contentType.includes("application/json") || fileUrlState.toLowerCase().endsWith(".json")) {
            try {
              text = JSON.stringify(JSON.parse(text), null, 2);
            } catch (e) {
              // fallback
            }
          }
          const pre = document.createElement("pre");
          pre.textContent = text;
          pre.style.whiteSpace = "pre-wrap";
          pre.style.wordBreak = "break-all";
          pre.style.fontFamily = "monospace";
          pre.style.padding = "16px";
          pre.style.background = "#fafafa";
          pre.style.borderRadius = "8px";
          pre.style.margin = "12px";
          pre.style.border = "1px solid #e9ecef";
          pre.style.maxHeight = "calc(100vh - 120px)";
          pre.style.overflow = "auto";
          containerRef.current.appendChild(pre);
        }

        // Unsupported / Fallback (.doc, etc.)
        else {
          setMimeType(contentType || "application/octet-stream");
          console.log("Unsupported file format for direct preview:", contentType || fileUrlState);
        }
      } catch (err) {
        console.error("Document fetch error:", err);
        if (err.response?.status === 404) setError("❌ File not found");
        else setError("⚠️ Could not load document");
      } finally {
        if (mounted) setLoading(false);
      }
    };
    fetchAndRender();
    return () => {
      mounted = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [fileUrlState, documentIdState, verifiedToken, payloadData]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!excelData || !selectedCell) return;
      const { key } = e;
      const { row, col } = selectedCell;
      const sheet = excelData[activeSheet];
      const maxRow = sheet.data.length - 1;
      const maxCol = sheet.maxColumns - 1;

      if (key === "ArrowRight" && col < maxCol) {
        e.preventDefault();
        setSelectedCell({ row, col: col + 1 });
      } else if (key === "ArrowLeft" && col > 0) {
        e.preventDefault();
        setSelectedCell({ row, col: col - 1 });
      } else if (key === "ArrowDown" && row < maxRow) {
        e.preventDefault();
        setSelectedCell({ row: row + 1, col });
      } else if (key === "ArrowUp" && row > 0) {
        e.preventDefault();
        setSelectedCell({ row: row - 1, col });
      } else if (key === "Tab") {
        e.preventDefault();
        if (e.shiftKey && col > 0) {
          setSelectedCell({ row, col: col - 1 });
        } else if (!e.shiftKey && col < maxCol) {
          setSelectedCell({ row, col: col + 1 });
        }
      } else if (key === "Enter") {
        e.preventDefault();
        if (e.shiftKey && row > 0) {
          setSelectedCell({ row: row - 1, col });
        } else if (!e.shiftKey && row < maxRow) {
          setSelectedCell({ row: row + 1, col });
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [excelData, selectedCell, activeSheet]);

  useEffect(() => {
    if (selectedCell) {
      const cellElement = document.querySelector(
        `[data-cell="${activeSheet}_${selectedCell.row + 1}_${selectedCell.col
        }"]`
      );
      if (cellElement) {
        cellElement.focus();
        const range = document.createRange();
        const selection = window.getSelection();
        range.selectNodeContents(cellElement);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  }, [selectedCell, activeSheet]);

  const addColumn = (sheetIndex) => {
    setExcelData((prev) => {
      const copy = JSON.parse(JSON.stringify(prev));
      const sheet = copy[sheetIndex];
      sheet.data.forEach((row) => row.push(""));
      sheet.maxColumns += 1;
      sheet.colWidths.push(80);
      return copy;
    });
  };

  async function applyServerPatches(documentId) {
    try {
      const resp = await axios.get(
        `${activeApiUrl}/api/documents/patches/${documentId}`
      );
      const serverPatches = resp.data?.patches || [];
      if (!serverPatches.length) return;
      setExcelData((prev) => {
        if (!prev) return prev;
        const copy = JSON.parse(JSON.stringify(prev));
        for (const p of serverPatches) {
          const si = Number(p.sheetIndex) || 0;
          const rowIdx = Number(p.rowIndex) - 1;
          const colIdx = Number(p.colIndex) - 1;
          if (!copy[si]) continue;
          const sheet = copy[si];
          while (sheet.data.length <= rowIdx)
            sheet.data.push(new Array(sheet.maxColumns).fill(""));
          while (sheet.data[rowIdx].length <= colIdx)
            sheet.data[rowIdx].push("");
          sheet.data[rowIdx][colIdx] = p.value === null ? "" : p.value;
        }
        return copy;
      });
    } catch (e) {
      console.warn("Failed to fetch server patches:", e);
    }
  }

  const getColumnLetter = (index) => {
    let result = "";
    while (index >= 0) {
      result = String.fromCharCode(65 + (index % 26)) + result;
      index = Math.floor(index / 26) - 1;
    }
    return result;
  };

  const commitEdit = (sheetIndex, rowIndex0, colIndex0, textContent) => {
    const cleaned = sanitizeText(textContent);
    setExcelData((prev) => {
      const copy = JSON.parse(JSON.stringify(prev));
      if (!copy[sheetIndex]) return prev;
      const sheet = copy[sheetIndex];
      while (sheet.data.length <= rowIndex0)
        sheet.data.push(new Array(sheet.maxColumns).fill(""));
      while (sheet.data[rowIndex0].length <= colIndex0)
        sheet.data[rowIndex0].push("");
      sheet.data[rowIndex0][colIndex0] = cleaned;
      return copy;
    });

    const key = `${sheetIndex}_${rowIndex0 + 1}_${colIndex0 + 1}`;
    setPatchesMap((prev) => {
      const next = { ...prev };
      next[key] = {
        sheetIndex,
        rowIndex: rowIndex0 + 1,
        colIndex: colIndex0 + 1,
        value: cleaned,
      };
      return next;
    });
  };

  function sanitizeText(s) {
    return String(s ?? "").replace(/<\/?[^>]+(>|$)/g, "");
  }

  const handleSave = async () => {
    if (!documentIdState) {
      toast.warn(
        "Document id required to save. Make sure DocumentTable provides documentId."
      );
      return;
    }
    const patches = Object.values(patchesMap);
    if (!patches.length) {
      toast.info("No changes to save.");
      return;
    }
    try {
      setLoading(true);
      const resp = await axios.post(
        `${activeApiUrl}/api/documents/${documentIdState}/save`,
        { patches }
      );
      const body = resp.data;
      console.log("body from server", body);
      if (!resp.status || resp.status >= 400 || !body.ok) {
        throw new Error(body.message || "Save failed");
      }
      let newUrl = body.url || body.relative_path || null;
      newUrl = newUrl.substring(newUrl.lastIndexOf("/") + 1);
      if (newUrl) {
        setFileUrlState(newUrl.startsWith("http") ? newUrl : newUrl);
      }
      setPatchesMap({});
      await applyServerPatches(documentIdState);
      toast.success("Saved successfully.");
    } catch (e) {
      console.error("Save failed:", e);
      toast.error("Save failed: " + (e.message || "unknown"));
    } finally {
      setLoading(false);
    }
  };

  const renderExcelSheet = () => {
    if (!excelData || !excelData[activeSheet]) return null;
    const sheet = excelData[activeSheet];
    const rows = sheet.data || [];
    const maxColumns = sheet.maxColumns || 0;

    return (
      <div className="excel-viewer">
        <div className="excel-toolbar">
          <div className="sheet-tabs">
            {excelData.map((s, idx) => (
              <div
                key={idx}
                className={`sheet-tab ${idx === activeSheet ? "active" : ""}`}
                onClick={() => {
                  setActiveSheet(idx);
                  setSelectedCell(null);
                }}
              >
                {s.name}
              </div>
            ))}
          </div>

          <div className="formula-bar">
            <div className="cell-address">
              {selectedCell
                ? `${getColumnLetter(selectedCell.col)}${selectedCell.row + 1}`
                : ""}
            </div>
            <div className="formula-input">
              {selectedCell
                ? rows[selectedCell.row][selectedCell.col] || ""
                : ""}
            </div>

            <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
              <button
                onClick={handleSave}
                disabled={
                  !canEdit &&
                  !documentIdState &&
                  Object.keys(patchesMap).length === 0
                }
                style={{
                  padding: "6px 10px",
                  background: "#0d6efd",
                  color: "white",
                  borderRadius: 6,
                  border: "none",
                  opacity: !canEdit ? 0.6 : 1,
                  cursor: !canEdit ? "not-allowed" : "pointer",
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>

        <div className="excel-table-container">
          <table className="excel-table">
            <colgroup>
              <col style={{ width: "40px" }} />
              {Array.from({ length: maxColumns }).map((_, i) => (
                <col key={i} style={{ width: `${sheet.colWidths[i]}px` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th className="corner-header"></th>
                {Array.from({ length: maxColumns }).map((_, i) => (
                  <th key={i} className="column-header">
                    {getColumnLetter(i)}
                  </th>
                ))}
                <th
                  className="column-header add-col cursor-pointer"
                  onClick={() => addColumn(activeSheet)}
                >
                  ➕
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  <td className="row-header">{rIdx + 1}</td>
                  {Array.from({ length: maxColumns }).map((_, cIdx) => {
                    const val = row[cIdx] ?? "";
                    const isSelected =
                      selectedCell &&
                      selectedCell.row === rIdx &&
                      selectedCell.col === cIdx;
                    return (
                      <td
                        key={cIdx}
                        className={`excel-cell ${isSelected ? "selected" : ""
                          } ${val === "" ? "empty-cell" : ""}`}
                        onClick={() =>
                          setSelectedCell({ row: rIdx, col: cIdx })
                        }
                      >

                        <div
                          contentEditable={!!canEdit}
                          suppressContentEditableWarning
                          onBlur={(e) =>
                            commitEdit(
                              activeSheet,
                              rIdx,
                              cIdx,
                              e.target.textContent
                            )
                          }
                          style={{
                            minHeight: 18,
                            outline: "none",
                            padding: "2px 4px",
                            wordWrap: "break-word",
                            overflow: "visible",
                            whiteSpace: "pre-wrap",
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              e.target.blur();
                              if (rIdx < rows.length - 1) {
                                setSelectedCell({ row: rIdx + 1, col: cIdx });
                              }
                            } else if (e.key === "Tab") {
                              e.preventDefault();
                              e.target.blur();
                              if (e.shiftKey && cIdx > 0) {
                                setSelectedCell({ row: rIdx, col: cIdx - 1 });
                              } else if (!e.shiftKey && cIdx < maxColumns - 1) {
                                setSelectedCell({ row: rIdx, col: cIdx + 1 });
                              }
                            }
                          }}
                          data-cell={`${activeSheet}_${rIdx + 1}_${cIdx}`}
                          tabIndex={0}
                        >
                          {String(val)}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}

              <tr>
                <td
                  className="row-header add-row-btn cursor-pointer"
                  onClick={() => {
                    setExcelData((prev) => {
                      const copy = JSON.parse(JSON.stringify(prev));
                      const sheet = copy[activeSheet];
                      const newRow = new Array(sheet.maxColumns).fill("");
                      sheet.data.push(newRow);
                      return copy;
                    });
                  }}
                >
                  ➕
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const handleOpenEditor = () => {
    const targetDocId = documentIdState || payloadData?.documentId;
    if (!targetDocId) {
      if (toast?.warn) toast.warn("Document ID not available for editor.");
      else alert("Document ID not available.");
      return;
    }

    const qs = new URLSearchParams(location.search);
    const token = verifiedToken || verifiedTokenRef.current || qs.get("token");
    let editorUrl = `/editor/${targetDocId}`;
    const params = new URLSearchParams();
    if (token) {
      params.set("token", token);
    }
    // Only pass versionId if specifically viewing a frozen historical version snapshot
    if (payloadData?.isVersion && (payloadData?.versionId || payloadData?.versionNumber)) {
      params.set("versionId", payloadData.versionId || payloadData.versionNumber);
    }
    const queryString = params.toString();
    if (queryString) {
      editorUrl += `?${queryString}`;
    }

    const win = window.open(editorUrl, "_blank");
    if (!win || win.closed || typeof win.closed === "undefined") {
      window.location.href = editorUrl;
    }
  };

  console.log('can download', canDownload);
  console.log("blob url", blobUrl);
  console.log("fileUrl state", fileUrlState);

  if (passwordRequired) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100vw",
          height: "100vh",
          backgroundColor: "#f8f9fa",
          fontFamily: "Inter, system-ui, -apple-system, sans-serif"
        }}
      >
        <div
          style={{
            backgroundColor: "#ffffff",
            padding: "36px",
            borderRadius: "16px",
            border: "1px solid #e9ecef",
            boxShadow: "0 10px 25px rgba(0, 0, 0, 0.05)",
            maxWidth: "380px",
            width: "100%",
            margin: "0 16px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            boxSizing: "border-box"
          }}
        >
          <div
            style={{
              backgroundColor: "#e8f0fe",
              color: "#1a73e8",
              padding: "16px",
              borderRadius: "50%",
              marginBottom: "16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <h2
            style={{
              fontSize: "18px",
              fontWeight: "700",
              color: "#202124",
              margin: "0 0 6px 0",
              textAlign: "center"
            }}
          >
            Password Required
          </h2>
          <p
            style={{
              fontSize: "12px",
              color: "#5f6368",
              textAlign: "center",
              margin: "0 0 24px 0",
              lineHeight: "1.6"
            }}
          >
            This document is protected with a password. Please enter the password sent to your email to decrypt and access the file.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (verifyingPassword) return;
              setPasswordError("");
              setVerifyingPassword(true);
              try {
                await fetchPayload(passwordValue);
              } catch (err) {
                console.error("Password verification error:", err);
              } finally {
                setVerifyingPassword(false);
              }
            }}
            style={{
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: "16px"
            }}
          >
            <div style={{ position: "relative", width: "100%" }}>
              <input
                type="text"
                placeholder="Enter access password"
                value={passwordValue}
                onChange={(e) => {
                  setPasswordValue(e.target.value);
                  setPasswordError("");
                }}
                required
                style={{
                  width: "100%",
                  padding: "10px 14px",
                  fontSize: "13px",
                  border: "1px solid #dadce0",
                  borderRadius: "8px",
                  outline: "none",
                  boxSizing: "border-box",
                  transition: "border-color 0.15s",
                  fontFamily: "inherit"
                }}
                onFocus={(e) => (e.target.style.borderColor = "#1a73e8")}
                onBlur={(e) => (e.target.style.borderColor = "#dadce0")}
              />
            </div>
            {passwordError && (
              <span
                style={{
                  color: "#d93025",
                  fontSize: "11px",
                  fontWeight: "600",
                  textAlign: "center"
                }}
              >
                {passwordError}
              </span>
            )}
            <button
              type="submit"
              style={{
                width: "100%",
                padding: "10px",
                backgroundColor: verifyingPassword ? "#aecbfa" : "#1a73e8",
                color: "#ffffff",
                fontWeight: "600",
                fontSize: "13px",
                border: "none",
                borderRadius: "8px",
                cursor: verifyingPassword ? "not-allowed" : "pointer",
                opacity: verifyingPassword ? 0.7 : 1,
                pointerEvents: verifyingPassword ? "none" : "auto",
                transition: "background-color 0.15s",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px"
              }}
              onMouseEnter={(e) => {
                if (!verifyingPassword) e.target.style.backgroundColor = "#1557b0";
              }}
              onMouseLeave={(e) => {
                if (!verifyingPassword) e.target.style.backgroundColor = "#1a73e8";
              }}
            >
              {verifyingPassword ? "Accessing..." : "Access Document"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (isLinkRevoked) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100vw",
          height: "100vh",
          backgroundColor: "#f8fafc",
          fontFamily: "Inter, system-ui, -apple-system, sans-serif",
          padding: "16px",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            backgroundColor: "#ffffff",
            padding: "36px 32px",
            borderRadius: "18px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.05)",
            maxWidth: "400px",
            width: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "16px",
              backgroundColor: "#fef2f2",
              color: "#dc2626",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: "16px",
              border: "1px solid #fee2e2",
            }}
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
            </svg>
          </div>
          <h2
            style={{
              fontSize: "19px",
              fontWeight: "700",
              color: "#0f172a",
              margin: "0 0 6px 0",
              letterSpacing: "-0.02em",
            }}
          >
            Access Has Been Revoked
          </h2>
          <p
            style={{
              fontSize: "12.5px",
              color: "#64748b",
              margin: "0 0 20px 0",
              lineHeight: "1.6",
            }}
          >
            The owner of this document has revoked external access for this share link.
          </p>
          <div
            style={{
              padding: "10px 14px",
              backgroundColor: "#f1f5f9",
              borderRadius: "8px",
              fontSize: "11.5px",
              color: "#475569",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            Please contact the document owner if you require access.
          </div>

          <button
            type="button"
            onClick={() => {
              const currentUrl = window.location.href;
              const breakoutUrl = currentUrl.includes("localhost")
                ? currentUrl.replace("localhost", "127.0.0.1")
                : currentUrl;
              window.open(breakoutUrl, "_blank");
            }}
            style={{
              marginTop: "16px",
              background: "#ffffff",
              color: "#2563eb",
              borderRadius: "8px",
              border: "1px solid #bfdbfe",
              cursor: "pointer",
              padding: "8px 16px",
              fontSize: "12px",
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            <ExternalLink size={13} />
            <span>Open in Browser Tab</span>
          </button>
        </div>
      </div>
    );
  }

  if (isLinkInvalid) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100vw",
          height: "100vh",
          backgroundColor: "#f8fafc",
          fontFamily: "Inter, system-ui, -apple-system, sans-serif",
          padding: "16px",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            backgroundColor: "#ffffff",
            padding: "36px 32px",
            borderRadius: "18px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.05)",
            maxWidth: "400px",
            width: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "16px",
              backgroundColor: "#fef3c7",
              color: "#d97706",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: "16px",
              border: "1px solid #fde68a",
            }}
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>
          <h2
            style={{
              fontSize: "19px",
              fontWeight: "700",
              color: "#0f172a",
              margin: "0 0 6px 0",
              letterSpacing: "-0.02em",
            }}
          >
            Invalid Share Link
          </h2>
          <p
            style={{
              fontSize: "12.5px",
              color: "#64748b",
              margin: "0 0 20px 0",
              lineHeight: "1.6",
            }}
          >
            {error || "The share link provided is invalid or missing access credentials."}
          </p>
          <div
            style={{
              padding: "10px 14px",
              backgroundColor: "#f1f5f9",
              borderRadius: "8px",
              fontSize: "11.5px",
              color: "#475569",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            Please check the link in your email or contact the sender.
          </div>

          <button
            type="button"
            onClick={() => {
              const currentUrl = window.location.href;
              const breakoutUrl = currentUrl.includes("localhost")
                ? currentUrl.replace("localhost", "127.0.0.1")
                : currentUrl;
              window.open(breakoutUrl, "_blank");
            }}
            style={{
              marginTop: "16px",
              background: "#ffffff",
              color: "#2563eb",
              borderRadius: "8px",
              border: "1px solid #bfdbfe",
              cursor: "pointer",
              padding: "8px 16px",
              fontSize: "12px",
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            <ExternalLink size={13} />
            <span>Open in Browser Tab</span>
          </button>
        </div>
      </div>
    );
  }

  if (isLinkExpired) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100vw",
          height: "100vh",
          backgroundColor: "#f8fafc",
          fontFamily: "Inter, system-ui, -apple-system, sans-serif",
          padding: "16px",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            backgroundColor: "#ffffff",
            padding: "36px 32px",
            borderRadius: "18px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.05)",
            maxWidth: "400px",
            width: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "16px",
              backgroundColor: "#fef2f2",
              color: "#dc2626",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: "16px",
              border: "1px solid #fee2e2",
            }}
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </div>
          <h2
            style={{
              fontSize: "19px",
              fontWeight: "700",
              color: "#0f172a",
              margin: "0 0 6px 0",
              letterSpacing: "-0.02em",
            }}
          >
            Share Link Has Expired
          </h2>
          <p
            style={{
              fontSize: "12.5px",
              color: "#64748b",
              margin: "0 0 20px 0",
              lineHeight: "1.6",
            }}
          >
            The access time limit for this document link has ended. Preview and download have been automatically disabled.
          </p>
          <div
            style={{
              padding: "10px 14px",
              backgroundColor: "#f1f5f9",
              borderRadius: "8px",
              fontSize: "11.5px",
              color: "#475569",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            Please contact the document owner to request a new share link.
          </div>

          <button
            type="button"
            onClick={() => {
              const currentUrl = window.location.href;
              const breakoutUrl = currentUrl.includes("localhost")
                ? currentUrl.replace("localhost", "127.0.0.1")
                : currentUrl;
              window.open(breakoutUrl, "_blank");
            }}
            style={{
              marginTop: "16px",
              background: "#ffffff",
              color: "#2563eb",
              borderRadius: "8px",
              border: "1px solid #bfdbfe",
              cursor: "pointer",
              padding: "8px 16px",
              fontSize: "12px",
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            <ExternalLink size={13} />
            <span>Open in Browser Tab</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="document-viewer-container"
      style={{ width: "100%", height: "100vh", position: "relative" }}
    >
      {isStandaloneApp && (
        <div
          style={{
            backgroundColor: "#1e40af",
            color: "#ffffff",
            padding: "8px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: "12px",
            fontWeight: 500,
            boxShadow: "0 2px 4px rgba(0,0,0,0.1)",
            zIndex: 99999,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span>🌐</span>
            <span>
              <strong>Desktop App Window Detected:</strong> Click the button to open this document directly in a Google Chrome browser tab.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const currentUrl = window.location.href;
              const breakoutUrl = currentUrl.includes("localhost")
                ? currentUrl.replace("localhost", "127.0.0.1")
                : currentUrl;
              window.open(breakoutUrl, "_blank");
            }}
            style={{
              backgroundColor: "#ffffff",
              color: "#1e40af",
              border: "none",
              borderRadius: "6px",
              padding: "5px 12px",
              fontSize: "11.5px",
              fontWeight: 700,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
            }}
          >
            <ExternalLink size={13} />
            <span>Open in Google Chrome</span>
          </button>
        </div>
      )}
      <div
        className="viewer-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "10px 20px",
          borderBottom: "1px solid #e2e8f0",
          backgroundColor: "#ffffff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          <h3
            className="file-name"
            style={{
              margin: 0,
              fontSize: "14px",
              fontWeight: 600,
              color: "#1e293b",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {fileName || fileUrlState}
          </h3>



          {/* Live Expiration Countdown Badge */}
          {timeRemainingSec !== null && !isLinkExpired && (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "3px 10px",
                borderRadius: "9999px",
                fontSize: "11px",
                fontWeight: 600,
                letterSpacing: "0.01em",
                backgroundColor:
                  timeRemainingSec <= 300
                    ? "#fef2f2"
                    : timeRemainingSec <= 3600
                      ? "#fffbeb"
                      : "#eff6ff",
                color:
                  timeRemainingSec <= 300
                    ? "#dc2626"
                    : timeRemainingSec <= 3600
                      ? "#d97706"
                      : "#2563eb",
                border:
                  timeRemainingSec <= 300
                    ? "1px solid #fecaca"
                    : timeRemainingSec <= 3600
                      ? "1px solid #fde68a"
                      : "1px solid #bfdbfe",
                boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
              }}
              title="Time remaining before this share link auto-expires"
            >
              <span style={{ fontSize: "12px", display: "flex", alignItems: "center" }}>⏱️</span>
              <span>
                {timeRemainingSec <= 300 ? "Expiring soon: " : "Expires in: "}
                <span style={{ fontFamily: "monospace", fontWeight: 700 }}>
                  {formatCountdown(timeRemainingSec)}
                </span>
              </span>
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {/* <button
            type="button"
            onClick={() => {
              const currentUrl = window.location.href;
              const breakoutUrl = currentUrl.includes("localhost")
                ? currentUrl.replace("localhost", "127.0.0.1")
                : currentUrl;
              window.open(breakoutUrl, "_blank");
            }}
            style={{
              background: "#f8fafc",
              color: "#334155",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              cursor: "pointer",
              padding: "6px 12px",
              fontSize: "12px",
              fontWeight: 500,
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              transition: "all 0.15s ease",
            }}
            title="Open in normal Google Chrome browser tab"
          >
            <ExternalLink size={13} className="text-blue-600" />
            <span>Open in Browser</span>
          </button> */}

          {!loading && !error && !isLinkExpired && canEdit && (/\.(docx?|xlsx?|pptx?|csv|txt|odt|ods|odp|rtf)$/i.test(fileName || payloadData?.filename || tokenPayload?.filename || "")) && (
            <button
              type="button"
              onClick={handleOpenEditor}
              className="edit-btn"
              style={{
                background: "#2563eb",
                color: "white",
                borderRadius: "6px",
                border: "none",
                cursor: "pointer",
                padding: "6px 14px",
                fontSize: "12px",
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
                transition: "background 0.15s ease",
              }}
              onMouseEnter={(e) => (e.target.style.background = "#1d4ed8")}
              onMouseLeave={(e) => (e.target.style.background = "#2563eb")}
              title="Open document in Editor"
            >
              <Pencil size={13} />
              <span>Edit</span>
            </button>
          )}

          {!loading && !error && !isLinkExpired && canDownload && (
            <a
              href={`${activeApiUrl}/api/documents/downloadByLink/${documentIdState}?token=${verifiedToken || verifiedTokenRef.current || new URLSearchParams(location.search).get("token")}` || fileUrlState}
              download={fileName || ""}
              className="download-btn"
              style={{
                background: "#0d6efd",
                color: "white",
                borderRadius: 6,
                border: "none",
                cursor: "pointer",
                padding: "6px 14px",
                textDecoration: "none",
                fontSize: "12px",
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              Download
            </a>
          )}
        </div>
      </div>

      <div
        id="screenshot-lock-overlay"
        className="absolute inset-0 bg-gray-900/60 z-[99999] flex flex-col items-center justify-center text-center p-6 select-none pointer-events-auto"
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, display: isLocked ? "flex" : "none" }}
      >
        <div className="bg-white/95 rounded-[24px] p-8 shadow-2xl flex flex-col items-center gap-4 max-w-xs border border-gray-100/50">
          <svg className="w-12 h-12 text-red-500 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m0 0v3m0-3h3m-3 0H9m12-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div>
            <h4 className="text-[14px] font-bold text-gray-800 tracking-tight font-sans" style={{ margin: 0, fontFamily: "sans-serif" }}>Screenshot Protection</h4>
            <p className="text-[11.5px] text-gray-500 mt-1.5 leading-relaxed font-sans" style={{ margin: 0, marginTop: "6px", fontFamily: "sans-serif" }}>Screenshots and screen snips are disabled on this document.</p>
          </div>
          <button
            onClick={() => {
              const token = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "").get("token");
              const key = `document-screenshot-locked-${token || "default"}`;
              sessionStorage.removeItem(key);
              setIsLocked(false);
              isLockedRef.current = false;
              lastScreenshotAlertRef.current = 0;
              const overlay = document.getElementById("screenshot-lock-overlay");
              if (overlay) overlay.style.display = "none";
              const viewerContainer = document.querySelector(".document-viewer-container");
              if (viewerContainer) {
                viewerContainer.style.filter = "";
                viewerContainer.style.webkitFilter = "";
              }
              const contentEl = document.querySelector(".document-content");
              if (contentEl) {
                contentEl.style.filter = "";
                contentEl.style.webkitFilter = "";
              }
              document.querySelectorAll("canvas, .docx-container, img").forEach((el) => {
                el.style.filter = "";
                el.style.webkitFilter = "";
              });
            }}
            style={{
              width: "100%",
              marginTop: "12px",
              padding: "8px 16px",
              background: "#0d6efd",
              color: "white",
              border: "none",
              borderRadius: "6px",
              fontSize: "12px",
              fontWeight: "bold",
              cursor: "pointer",
              boxShadow: "0 2px 4px rgba(0,0,0,0.1)",
              fontFamily: "sans-serif",
            }}
          >
            Resume Viewing
          </button>
        </div>
      </div>

      <div
        className={`document-content anti-screenshot-no-select ${isLocked ? "anti-screenshot-blur" : ""}`}
        style={{
          height: "calc(100% - 56px)",
          overflow: "auto",
          filter: isLocked ? "blur(40px)" : "none",
          WebkitFilter: isLocked ? "blur(40px)" : "none",
          transition: "none"
        }}
      >
        {loading && <div>Loading...</div>}
        {error && <div style={{ color: "red" }}>{error}</div>}

        {/* Secure PDF Canvas Preview - No Browser PDF controls or download buttons */}
        {!loading && pdfBytes && mimeType && mimeType.includes("pdf") && (
          <SafePdfViewer
            pdfBytes={pdfBytes}
            isLocked={isLocked}
            canEdit={canEdit}
            fileName={fileName || fileUrlState}
            watermarkText={watermarkText}
            confidentialEmail={confidentialEmail}
            redactions={payloadData?.redactions || tokenPayload?.redactions || []}
          />
        )}

        {/* Excel Preview */}
        {!loading && excelData && renderExcelSheet()}

        {/* Image Preview with Confidential Watermark */}
        {!loading && blobUrl && mimeType && mimeType.startsWith("image/") && (
          <div
            className="image-container"
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              height: "calc(100vh - 120px)",
              padding: "16px",
              boxSizing: "border-box",
              background: "#f8f9fa",
            }}
          >
            <div
              style={{
                position: "relative",
                display: "inline-block",
                maxWidth: "100%",
                maxHeight: "100%",
              }}
            >
              <img
                src={blobUrl}
                alt={fileName || fileUrlState || "preview"}
                className="preview-image"
                style={{
                  maxWidth: "100%",
                  maxHeight: "calc(100vh - 160px)",
                  objectFit: "contain",
                  display: "block",
                  margin: "0 auto",
                  borderRadius: "4px",
                  boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
                }}
              />
              {/* Image visual mask overlays */}
              {(payloadData?.redactions || tokenPayload?.redactions || []).map((box, idx) => {
                const isNormalized = box.x <= 1 && box.y <= 1 && box.width <= 1 && box.height <= 1;
                const left = isNormalized ? `${box.x * 100}%` : `${box.x}px`;
                const top = isNormalized ? `${box.y * 100}%` : `${box.y}px`;
                const width = isNormalized ? `${box.width * 100}%` : `${box.width}px`;
                const height = isNormalized ? `${box.height * 100}%` : `${box.height}px`;
                const isWhite = box.color === "white";

                return (
                  <div
                    key={box.id || idx}
                    style={{
                      position: "absolute",
                      left,
                      top,
                      width,
                      height,
                      backgroundColor: isWhite ? "#ffffff" : "#090a0e",
                      border: isWhite ? "1px solid #cbd5e1" : "1px solid #111827",
                      borderRadius: "2px",
                      zIndex: 15,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      pointerEvents: "none",
                      userSelect: "none",
                      overflow: "hidden",
                    }}
                  >
                    {box.label ? (
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          color: isWhite ? "#475569" : "#ffffff",
                          letterSpacing: "0.05em",
                          textTransform: "uppercase",
                          padding: "0 4px",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {box.label}
                      </span>
                    ) : null}
                  </div>
                );
              })}
              {watermarkText && (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    pointerEvents: "none",
                    userSelect: "none",
                    overflow: "hidden",
                    zIndex: 10,
                    clipPath: "inset(0 round 4px)",
                    isolation: "isolate",
                  }}
                >
                  <span
                    style={{
                      transform: "rotate(-30deg)",
                      whiteSpace: "nowrap",
                      fontWeight: 700,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      fontSize: "20px",
                      maxWidth: "85%",
                      textAlign: "center",
                      color: "rgba(15, 23, 42, 0.18)",
                    }}
                  >
                    {watermarkText}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Text and DOCX Mount Container */}
        <div
          ref={containerRef}
          className="docx-container flex w-full flex-col items-center justify-center py-2 sm:py-4 px-1 sm:px-3"
          style={{ position: "relative" }}
          onCopy={(e) => { if (!canEdit) e.preventDefault(); }}
          onCut={(e) => { if (!canEdit) e.preventDefault(); }}
          onContextMenu={(e) => { if (!canEdit) e.preventDefault(); }}
        >
          <div id="docx-mount" className="w-full flex flex-col items-center select-none" />
        </div>

        {/* PPT / Presentation Viewer */}
        {!loading && pptBuffer && (
          <div className="w-full flex justify-center py-4 px-2">
            <PptViewer
              buffer={pptBuffer}
              fileName={fileUrlState || fileName}
              zoom={1}
            />
          </div>
        )}

        {/* Fallback for unsupported / non-previewable formats (.doc, zip, etc.) */}
        {!loading &&
          !error &&
          !pptBuffer &&
          !mimeType?.includes("pdf") &&
          !excelData &&
          !(mimeType?.includes("wordprocessingml.document") || fileUrlState?.toLowerCase().endsWith(".docx")) &&
          !(mimeType?.startsWith("image/") || /\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(fileUrlState)) &&
          !(mimeType?.includes("text/plain") || fileUrlState?.toLowerCase().endsWith(".txt")) && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                height: "calc(100vh - 120px)",
                gap: "16px",
                color: "#5f6368",
                padding: "20px",
                textAlign: "center"
              }}
            >
              <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#0d6efd" strokeWidth="2" style={{ opacity: 0.8 }}>
                <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6z" />
                <path d="M14 2v6h6" />
                <path d="M16 13H8" />
                <path d="M16 17H8" />
                <path d="M10 9H8" />
              </svg>
              <h4 style={{ margin: 0, fontSize: "18px", fontWeight: "600", color: "#333" }}>
                {fileName || fileUrlState || "Document"}
              </h4>
              <p style={{ margin: 0, fontSize: "14px", color: "#666", maxWidth: "320px" }}>
                Direct preview is not supported for this file type. You can download it to view on your device.
              </p>
              {canDownload ? (
                <a
                  href={`${activeApiUrl}/api/documents/downloadByLink/${documentIdState}?token=${verifiedToken || verifiedTokenRef.current || new URLSearchParams(location.search).get("token")}`}
                  download={fileName || ""}
                  style={{
                    marginTop: "8px",
                    padding: "10px 24px",
                    background: "#0d6efd",
                    color: "white",
                    textDecoration: "none",
                    borderRadius: "6px",
                    fontSize: "14px",
                    fontWeight: "500",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    boxShadow: "0 2px 4px rgba(0,0,0,0.1)",
                    transition: "background 0.2s"
                  }}
                  onMouseEnter={(e) => (e.target.style.background = "#0b5ed7")}
                  onMouseLeave={(e) => (e.target.style.background = "#0d6efd")}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
                  </svg>
                  Download File
                </a>
              ) : (
                <p style={{ margin: "8px 0 0 0", fontSize: "12px", color: "#888", fontStyle: "italic" }}>
                  Downloading is not permitted for viewer access.
                </p>
              )}
            </div>
          )}
      </div>



      <style>{`
        .document-viewer-container {
          width: 100%;
          height: 100vh;
          display: flex;
          flex-direction: column;
          background: white;
          border-radius: 8px;
          overflow: hidden;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
        }
        .viewer-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 12px 16px;
          background: #f8f9fa;
          border-bottom: 1px solid #e9ecef;
        }
        .file-name {
          margin: 0;
          font-size: 16px;
          font-weight: 600;
          color: #212529;
        }
        .download-btn {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 12px;
          background: #0d6efd;
          color: white;
          text-decoration: none;
          border-radius: 4px;
          font-size: 14px;
          font-weight: 500;
          transition: background 0.2s;
        }
        .download-btn:hover {
          background: #0b5ed7;
        }
        .document-content {
          flex: 1;
          overflow: auto;
          position: relative;
        }
        @media print {
          body, #root, .document-viewer-container, .document-content, canvas, img {
            display: none !important;
            visibility: hidden !important;
          }
        }
        .anti-screenshot-blur {
          filter: blur(40px) !important;
          -webkit-filter: blur(40px) !important;
        }
        .anti-screenshot-no-select {
          user-select: none !important;
          -webkit-user-select: none !important;
        }
        .loading-container,
        .error-container {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          height: 100%;
          gap: 12px;
          color: #6c757d;
        }
        .loading-spinner {
          width: 40px;
          height: 40px;
          border: 4px solid #e9ecef;
          border-top: 4px solid #0d6efd;
          border-radius: 50%;
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          0% {
            transform: rotate(0deg);
          }
          100% {
            transform: rotate(360deg);
          }
        }
        .error-icon {
          font-size: 32px;
        }
        /* Excel Viewer Styles */
        .excel-viewer {
          height: 100%;
          display: flex;
          flex-direction: column;
          background: white;
          font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
        }
        .excel-toolbar {
          display: flex;
          flex-direction: column;
          border-bottom: 1px solid #d0d7de;
          background: #f8f9fa;
        }
        .sheet-tabs {
          display: flex;
          padding: 0 8px;
          background: #f1f3f4;
          border-bottom: 1px solid #d0d7de;
        }
        .sheet-tab {
          padding: 6px 12px;
          margin: 4px 2px 0 2px;
          background: #e8eaed;
          border: 1px solid #d0d7de;
          border-bottom: none;
          border-radius: 4px 4px 0 0;
          cursor: pointer;
          font-size: 13px;
          min-width: 60px;
          text-align: center;
        }
        .sheet-tab.active {
          background: white;
          font-weight: 500;
        }
        .formula-bar {
          display: flex;
          align-items: center;
          padding: 4px 8px;
          gap: 8px;
        }
        .cell-address {
          min-width: 50px;
          padding: 4px 8px;
          background: white;
          border: 1px solid #d0d7de;
          border-radius: 2px;
          text-align: center;
          font-size: 12px;
          font-family: monospace;
          height: 25px;
        }
        .formula-input {
          flex: 1;
          padding: 4px 8px;
          background: white;
          border: 1px solid #d0d7de;
          border-radius: 2px;
          font-size: 13px;
          font-family: monospace;
          height: 25px;
        }
        .excel-table-container {
          flex: 1;
          overflow: auto;
          width: 100%;
          height: 100%;
        }
        .excel-table {
          border-collapse: collapse;
          //   width: 100%;
          min-width: max-content;
        }
        .excel-table th,
        .excel-table td {
          border: 1px solid #d0d7de;
          padding: 2px 4px;
          font-size: 13px;
          user-select: none;
          overflow: visible;
          text-overflow: clip;
          white-space: pre-wrap;
          word-wrap: break-word;
        }
        .excel-cell > div {
          /* Ensure content doesn't get clipped */
          overflow: visible !important;
          white-space: pre-wrap !important;
          word-wrap: break-word !important;
        }
        .corner-header {
          background: #f1f3f4;
          width: 40px;
          min-width: 40px;
          max-width: 40px;
          border-right: 1px solid #d0d7de !important;
          border-bottom: 1px solid #d0d7de !important;
        }
        .column-header,
        .row-header {
          background: #f1f3f4;
          text-align: center;
          font-weight: 500;
          color: #5f6368;
        }
        .row-header {
          width: 40px;
          min-width: 40px;
          max-width: 40px;
          border-right: 1px solid #d0d7de !important;
        }
        .excel-cell {
          background: white;
        }
        .excel-cell.empty-cell {
          background-color: #f8f9fa;
        }
        .excel-cell.selected {
          outline: 2px solid #1a73e8;
          outline-offset: -2px;
        }
        /* PDF and Image Styles */
        .pdf-container {
          width: 100%;
          height: 100%;
        }
        .pdf-iframe {
          width: 100%;
          height: 100%;
          border: none;
        }
        .image-container {
          display: flex;
          justify-content: center;
          align-items: center;
          height: 100%;
          padding: 16px;
        }
        .preview-image {
          max-width: 100%;
          max-height: 100%;
          object-fit: contain;
        }
        .text-preview {
          padding: 16px;
          white-space: pre-wrap;
          font-family: monospace;
          font-size: 14px;
          line-height: 1.5;
          color: #212529;
        }
        .docx-container,
        #docx-mount,
        #docx-mount * {
          user-select: none !important;
          -webkit-user-select: none !important;
        }
        .docx-container {
          padding: 16px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          width: 100%;
          box-sizing: border-box;
        }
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
          background: #ffffff !important;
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
        #docx-mount .docx-wrapper div,
        .docx-wrapper table td,
        .docx-wrapper table th,
        .docx-wrapper p,
        .docx-wrapper span,
        .docx-wrapper div {
          writing-mode: horizontal-tb !important;
          direction: ltr !important;
        }
        #docx-mount span[style*="background-color: black"],
        #docx-mount span[style*="background-color: #000000"],
        #docx-mount span[style*="background-color: rgb(0, 0, 0)"],
        #docx-mount .docx-wrapper [style*="background-color: black"],
        #docx-mount .docx-wrapper [style*="background-color: #000000"] {
          background-color: #090a0e !important;
          color: #090a0e !important;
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
        .add-col {
          cursor: pointer;
          color: #1a73e8;
          font-weight: bold;
          text-align: center;
          user-select: none;
        }
        .add-col:hover {
          background: #e8f0fe;
        }
        .add-row {
          font-size: 12px;
          margin-top: 2px;
        }
        .add-row-btn {
          background: #f1f3f4;
          text-align: center;
          font-weight: bold;
          cursor: pointer;
          color: #1a73e8;
        }
        .add-row-btn:hover {
          background: #e2e6ea;
        }
      `}</style>
    </div>
  );
}

// ==========================================
// Safe View-Only Canvas-Based PDF Viewer
// Removes all browser PDF controls, download, print
// ==========================================
function SafePdfViewer({ pdfBytes, isLocked, canEdit, fileName, watermarkText, confidentialEmail, redactions = [] }) {
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.05);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewMode, setViewMode] = useState("continuous");
  const containerRef = useRef(null);
  const pageRefs = useRef([]);

  useEffect(() => {
    if (!pdfBytes) return;
    let cancelled = false;
    setLoading(true);
    setError("");

    const loadDoc = async () => {
      try {
        const loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(pdfBytes),
          isEvalSupported: false,
        });
        const doc = await loadingTask.promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
        if (doc.numPages > 12) {
          setViewMode("single");
        } else {
          setViewMode("continuous");
        }
        setLoading(false);
      } catch (err) {
        console.error("PDF load error:", err);
        if (!cancelled) {
          setError("Failed to render PDF document.");
          setLoading(false);
        }
      }
    };

    loadDoc();
    return () => {
      cancelled = true;
    };
  }, [pdfBytes]);

  useEffect(() => {
    if (viewMode !== "continuous" || !containerRef.current) return;
    const container = containerRef.current;

    const handleScroll = () => {
      const containerTop = container.scrollTop;
      const containerMid = containerTop + container.clientHeight / 3;

      for (let i = 0; i < pageRefs.current.length; i++) {
        const el = pageRefs.current[i];
        if (el) {
          const elTop = el.offsetTop;
          const elBottom = elTop + el.clientHeight;
          if (containerMid >= elTop && containerMid <= elBottom) {
            setCurrentPage(i + 1);
            break;
          }
        }
      }
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleScroll);
  }, [viewMode, numPages]);

  const scrollToPage = (pageNum) => {
    const targetPage = Math.max(1, Math.min(pageNum, numPages));
    setCurrentPage(targetPage);
    if (viewMode === "continuous" && pageRefs.current[targetPage - 1]) {
      pageRefs.current[targetPage - 1].scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handlePrevPage = () => {
    if (currentPage > 1) scrollToPage(currentPage - 1);
  };

  const handleNextPage = () => {
    if (currentPage < numPages) scrollToPage(currentPage + 1);
  };

  const handleZoomIn = () => {
    setZoom((z) => Math.min(Number((z + 0.15).toFixed(2)), 2.5));
  };

  const handleZoomOut = () => {
    setZoom((z) => Math.max(Number((z - 0.15).toFixed(2)), 0.5));
  };

  const handleFitWidth = () => {
    setZoom(1.0);
  };

  if (loading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "calc(100vh - 120px)", gap: "12px", color: "#64748b" }}>
        <div className="loading-spinner" />
        <span style={{ fontSize: "13px", fontWeight: 500 }}>Rendering document preview...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: "20px", color: "#dc2626", textAlign: "center" }}>
        {error}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", width: "100%", background: "#f8fafc", position: "relative" }}>
      {/* Sticky Top Toolbar with Page Navigation & Zoom - Absolutely NO download/print controls */}
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "8px 16px",
          background: "rgba(255, 255, 255, 0.95)",
          backdropFilter: "blur(8px)",
          borderBottom: "1px solid #e2e8f0",
          boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
          gap: "8px",
        }}
      >
        {/* Page Navigation */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={handlePrevPage}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: "28px",
              height: "28px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              background: currentPage <= 1 ? "#f8fafc" : "#ffffff",
              color: currentPage <= 1 ? "#94a3b8" : "#334155",
              cursor: currentPage <= 1 ? "not-allowed" : "pointer",
              transition: "all 0.15s",
            }}
            title="Previous Page"
          >
            <ChevronLeft size={16} />
          </button>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              padding: "3px 8px",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderRadius: "6px",
              fontSize: "12px",
              fontWeight: 600,
              color: "#334155",
            }}
          >
            <span>Page</span>
            <input
              type="number"
              min={1}
              max={numPages || 1}
              value={currentPage}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                if (!isNaN(val)) scrollToPage(val);
              }}
              style={{
                width: "36px",
                textAlign: "center",
                fontWeight: 700,
                border: "1px solid #cbd5e1",
                borderRadius: "4px",
                padding: "1px 2px",
                fontSize: "12px",
                background: "#ffffff",
              }}
            />
            <span style={{ color: "#94a3b8" }}>/</span>
            <span style={{ color: "#64748b" }}>{numPages || 1}</span>
          </div>

          <button
            type="button"
            disabled={currentPage >= numPages}
            onClick={handleNextPage}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: "28px",
              height: "28px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              background: currentPage >= numPages ? "#f8fafc" : "#ffffff",
              color: currentPage >= numPages ? "#94a3b8" : "#334155",
              cursor: currentPage >= numPages ? "not-allowed" : "pointer",
              transition: "all 0.15s",
            }}
            title="Next Page"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Center / Zoom & View Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {/* Zoom Out */}
          <button
            type="button"
            disabled={zoom <= 0.5}
            onClick={handleZoomOut}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: "28px",
              height: "28px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              background: zoom <= 0.5 ? "#f8fafc" : "#ffffff",
              color: zoom <= 0.5 ? "#94a3b8" : "#334155",
              cursor: zoom <= 0.5 ? "not-allowed" : "pointer",
            }}
            title="Zoom Out"
          >
            <ZoomOut size={14} />
          </button>

          <span style={{ fontSize: "11.5px", fontWeight: 700, minWidth: "44px", textAlign: "center", color: "#475569" }}>
            {Math.round(zoom * 100)}%
          </span>

          {/* Zoom In */}
          <button
            type="button"
            disabled={zoom >= 2.5}
            onClick={handleZoomIn}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: "28px",
              height: "28px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              background: zoom >= 2.5 ? "#f8fafc" : "#ffffff",
              color: zoom >= 2.5 ? "#94a3b8" : "#334155",
              cursor: zoom >= 2.5 ? "not-allowed" : "pointer",
            }}
            title="Zoom In"
          >
            <ZoomIn size={14} />
          </button>

          {/* Fit Width */}
          <button
            type="button"
            onClick={handleFitWidth}
            style={{
              padding: "4px 10px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              color: "#334155",
              fontSize: "11.5px",
              fontWeight: 600,
              cursor: "pointer",
            }}
            title="Reset Zoom to Fit Width"
          >
            Fit
          </button>

          {/* View Mode Toggle (Continuous vs Single Page) */}
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === "continuous" ? "single" : "continuous"))}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              padding: "4px 10px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              color: "#334155",
              fontSize: "11px",
              fontWeight: 600,
              cursor: "pointer",
            }}
            title={viewMode === "continuous" ? "Switch to Single Page View" : "Switch to Continuous Scrolling View"}
          >
            {viewMode === "continuous" ? "Continuous" : "Single Page"}
          </button>
        </div>
      </div>

      {/* Pages Container */}
      <div
        ref={containerRef}
        style={{
          flex: 1,
          overflowY: "auto",
          overflowX: "auto",
          padding: "20px 10px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "20px",
        }}
      >
        {viewMode === "continuous" ? (
          // Render All Pages in Continuous Scroll
          Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
            <div
              key={pageNum}
              ref={(el) => (pageRefs.current[pageNum - 1] = el)}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
              }}
            >
              <PdfCanvasPage
                pdfDoc={pdfDoc}
                pageNum={pageNum}
                zoom={zoom}
                isLocked={isLocked}
                canEdit={canEdit}
                watermarkText={watermarkText}
                confidentialEmail={confidentialEmail}
                redactions={redactions}
              />
              <span
                style={{
                  marginTop: "6px",
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#94a3b8",
                }}
              >
                Page {pageNum} of {numPages}
              </span>
            </div>
          ))
        ) : (
          // Render Single Page View
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            <PdfCanvasPage
              pdfDoc={pdfDoc}
              pageNum={currentPage}
              zoom={zoom}
              isLocked={isLocked}
              canEdit={canEdit}
              watermarkText={watermarkText}
              confidentialEmail={confidentialEmail}
              redactions={redactions}
            />
            <span
              style={{
                marginTop: "6px",
                fontSize: "11px",
                fontWeight: 600,
                color: "#94a3b8",
              }}
            >
              Page {currentPage} of {numPages}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function PdfCanvasPage({ pdfDoc, pageNum, zoom, isLocked, canEdit, watermarkText, confidentialEmail, redactions = [] }) {
  const canvasRef = useRef(null);
  const [rendering, setRendering] = useState(true);
  const renderTaskRef = useRef(null);

  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;

    const renderPage = async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch (e) { }
        }

        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: zoom });
        const canvas = canvasRef.current;
        if (!canvas) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext("2d");
        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null;

        const renderContext = {
          canvasContext: ctx,
          transform: transform,
          viewport: viewport,
        };

        const renderTask = page.render(renderContext);
        renderTaskRef.current = renderTask;

        await renderTask.promise;
        if (!cancelled) setRendering(false);
      } catch (err) {
        if (err.name !== "RenderingCancelledException") {
          console.error("Canvas render error on page", pageNum, err);
        }
      }
    };

    renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (e) { }
      }
    };
  }, [pdfDoc, pageNum, zoom]);

  return (
    <div
      style={{
        position: "relative",
        background: "#ffffff",
        borderRadius: "4px",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.05)",
        border: "1px solid #e2e8f0",
        overflow: "hidden",
        userSelect: "none",
        WebkitUserSelect: "none",
        filter: isLocked ? "blur(40px)" : "none",
        WebkitFilter: isLocked ? "blur(40px)" : "none",
        transition: "filter 0.2s",
      }}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <canvas ref={canvasRef} style={{ display: "block" }} />
      {watermarkText && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
            userSelect: "none",
            overflow: "hidden",
            zIndex: 10,
            clipPath: "inset(0 round 4px)",
            isolation: "isolate",
          }}
        >
          <span
            style={{
              transform: "rotate(-30deg)",
              whiteSpace: "nowrap",
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              fontSize: `${Math.max(15, Math.min(22, Math.round(18 * (zoom || 1))))}px`,
              maxWidth: "85%",
              textAlign: "center",
              color: "rgba(15, 23, 42, 0.18)",
            }}
          >
            {watermarkText}
          </span>
        </div>
      )}

      {/* Visual Mask Overlays */}
      {(redactions || []).filter(b => Number(b.pageNumber || b.page || 1) === Number(pageNum)).map((box, idx) => {
        const isNormalized = box.x <= 1 && box.y <= 1 && box.width <= 1 && box.height <= 1;
        const left = isNormalized ? `${box.x * 100}%` : `${box.x}px`;
        const top = isNormalized ? `${box.y * 100}%` : `${box.y}px`;
        const width = isNormalized ? `${box.width * 100}%` : `${box.width}px`;
        const height = isNormalized ? `${box.height * 100}%` : `${box.height}px`;
        const isWhite = box.color === "white";

        return (
          <div
            key={box.id || idx}
            style={{
              position: "absolute",
              left,
              top,
              width,
              height,
              backgroundColor: isWhite ? "#ffffff" : "#090a0e",
              border: isWhite ? "1px solid #cbd5e1" : "1px solid #111827",
              borderRadius: "2px",
              zIndex: 15,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              userSelect: "none",
              overflow: "hidden",
            }}
          >
            {box.label ? (
              <span
                style={{
                  fontSize: `${Math.max(9, Math.min(14, Math.round(11 * (zoom || 1))))}px`,
                  fontWeight: 700,
                  color: isWhite ? "#475569" : "#ffffff",
                  letterSpacing: "0.05em",
                  textTransform: "uppercase",
                  padding: "0 4px",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {box.label}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}


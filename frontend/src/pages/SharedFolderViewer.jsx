import React, { useState, useEffect } from "react";
import axios from "axios";
import {
  FiFolder,
  FiUpload,
  FiPlus,
  FiSearch,
  FiDownload,
  FiExternalLink,
  FiEdit,
  FiLock,
  FiChevronRight
} from "react-icons/fi";

import WordIcon from "../assets/icons/word-icon.png";
import ExcelIcon from "../assets/icons/excel-icon.png";
import PdfIcon from "../assets/icons/pdf-icon.png";
import PptIcon from "../assets/icons/ppt-icon.png";
import TxtIcon from "../assets/icons/txt-icon.png";
import CsvIcon from "../assets/icons/csv-icon.png";
import ImgIcon from "../assets/icons/img-icon.png";
import { computeFolderSizes, formatFileSize } from "../utils/folderSizeHelper";

export default function SharedFolderViewer({ API_URL, toast }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [role, setRole] = useState("Viewer"); // Viewer or Editor
  const [email, setEmail] = useState("");
  const [rootFolder, setRootFolder] = useState(null);

  // Current view states
  const [currentFolder, setCurrentFolder] = useState(null);
  const [folders, setFolders] = useState([]);
  const [files, setFiles] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");

  // Navigation history for breadcrumbs
  const [pathHistory, setPathHistory] = useState([]);

  // Modals & Upload states
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  // Password state variables
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [passwordValue, setPasswordValue] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [verifyingPassword, setVerifyingPassword] = useState(false);

  // Auto-expiration Countdown States
  const [timeRemainingSec, setTimeRemainingSec] = useState(null);
  const [isLinkExpired, setIsLinkExpired] = useState(false);
  const [tokenExp, setTokenExp] = useState(null);

  // Load token and initial data
  useEffect(() => {
    const queryParams = new URLSearchParams(window.location.search);
    const urlToken = queryParams.get("token");
    if (!urlToken) {
      setError("Access Denied: Sharing token is missing.");
      setLoading(false);
      return;
    }
    setToken(urlToken);
    fetchRootData(urlToken);
  }, []);

  const fetchRootData = async (verifyToken, password = null) => {
    setLoading(true);
    try {
      const payload = { token: verifyToken };
      if (password) payload.password = password;

      const response = await axios.post(`${API_URL}/api/documents/verify-folder-token`, payload);

      if (response.data.passwordRequired) {
        setPasswordRequired(true);
        setLoading(false);
        return;
      }

      const { role, email, rootFolder, contents, folderAccessToken, expiry, exp } = response.data;
      if (folderAccessToken) {
        setToken(folderAccessToken);
      }

      let expTimestamp = exp;
      if (!expTimestamp && expiry) {
        const d = new Date(expiry);
        if (!isNaN(d.getTime())) expTimestamp = Math.floor(d.getTime() / 1000);
      }
      if (expTimestamp) {
        setTokenExp(expTimestamp);
      }

      setPasswordRequired(false);
      setRole(role);
      setEmail(email);
      setRootFolder(rootFolder);
      setCurrentFolder(rootFolder);
      setFolders(contents.folders || []);
      setFiles(contents.files || []);
      setPathHistory([rootFolder]);
      setError("");
    } catch (err) {
      console.error("Error verifying folder token:", err);
      if (err.response?.status === 401 && err.response?.data?.message === "Incorrect password") {
        setPasswordError("Incorrect password. Please try again.");
      } else {
        setError(err.response?.data?.message || "Link has expired or is invalid.");
      }
    } finally {
      setLoading(false);
    }
  };

  // Live Auto-Expiration Countdown Timer
  useEffect(() => {
    if (!tokenExp || isLinkExpired) return;

    const initialNow = Math.floor(Date.now() / 1000);
    // If set to more than 1 year (permanent link), no ticking timer needed
    if (tokenExp - initialNow > 365 * 24 * 3600) {
      setTimeRemainingSec(null);
      return;
    }

    const checkAndTick = () => {
      const currentNow = Math.floor(Date.now() / 1000);
      const diff = tokenExp - currentNow;
      if (diff <= 0) {
        setTimeRemainingSec(0);
        setIsLinkExpired(true);
        setError("This shared folder link has expired.");
      } else {
        setTimeRemainingSec(diff);
      }
    };

    checkAndTick();
    const interval = setInterval(checkAndTick, 1000);
    return () => clearInterval(interval);
  }, [tokenExp, isLinkExpired]);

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

  const navigateToFolder = async (folder) => {
    setLoading(true);
    try {
      const response = await axios.get(
        `${API_URL}/api/documents/public-folder-contents/${folder.id}?token=${token}`
      );

      const { contents } = response.data;
      setCurrentFolder(folder);
      setFolders(contents.folders || []);
      setFiles(contents.files || []);

      // Update breadcrumbs path history
      const idx = pathHistory.findIndex((p) => p.id === folder.id);
      if (idx !== -1) {
        // Go back up to an existing folder in history
        setPathHistory(pathHistory.slice(0, idx + 1));
      } else {
        // Go deeper
        setPathHistory([...pathHistory, folder]);
      }
      setSearchQuery("");
    } catch (err) {
      console.error("Error fetching public folder contents:", err);
      toast?.error?.("Failed to load folder contents.");
    } finally {
      setLoading(false);
    }
  };

  const handleBreadcrumbClick = (folder, index) => {
    if (index === pathHistory.length - 1) return;
    navigateToFolder(folder);
  };

  const handleCreateFolder = async (e) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;

    setIsCreatingFolder(true);
    try {
      const parentId = currentFolder.id;
      await axios.post(`${API_URL}/api/documents/public-folders/create`, {
        name: newFolderName,
        parentId,
        token,
      });

      toast?.success?.("Folder created successfully!");
      setNewFolderName("");
      setShowNewFolderModal(false);

      // Refresh current folder view
      navigateToFolder(currentFolder);
    } catch (err) {
      console.error("Failed to create subfolder:", err);
      toast?.error?.(err.response?.data?.message || "Failed to create folder.");
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const handleFileUpload = async (e) => {
    const filesList = e.target.files;
    if (!filesList || filesList.length === 0) return;

    const ALLOWED_EXTENSIONS = [
      "docx", "doc", "pdf",
      "xls", "xlsx", "csv",
      "ppt", "pptx",
      "jpg", "jpeg", "png",
      "json", "txt"
    ];
    const isFileAllowed = (filename) => {
      if (!filename) return false;
      const ext = filename.split(".").pop().toLowerCase();
      return ALLOWED_EXTENSIONS.includes(ext);
    };
    const unallowedFiles = Array.from(filesList).filter((file) => !isFileAllowed(file.name));
    if (unallowedFiles.length > 0) {
      toast?.error?.("Unsupported file extension! (svg, webp, gif, tiff, bmp are not allowed)");
      e.target.value = null;
      return;
    }

    setIsUploading(true);
    const formData = new FormData();
    formData.append("token", token);
    formData.append("folder_id", currentFolder.id);
    for (let i = 0; i < filesList.length; i++) {
      formData.append("documents", filesList[i]);
    }

    try {
      await axios.post(`${API_URL}/api/documents/public-upload`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      toast?.success?.("Files uploaded successfully!");
      // Refresh current folder
      navigateToFolder(currentFolder);
    } catch (err) {
      console.error("Failed to upload files:", err);
      toast?.error?.("Failed to upload files.");
    } finally {
      setIsUploading(false);
      e.target.value = null; // Reset file input
    }
  };

  const openFilePreview = async (file) => {
    try {
      // Get single-use short-lived file token
      const response = await axios.post(`${API_URL}/api/documents/public-file-token`, {
        token,
        fileId: file.id,
      });
      const fileToken = response.data.token;
      const origin = window.location.origin.includes("localhost")
        ? window.location.origin.replace("localhost", "127.0.0.1")
        : window.location.origin;
      window.open(`${origin}/document-viewer?token=${fileToken}`, "_blank");
    } catch (err) {
      console.error("Error generating file token:", err);
      toast?.error?.("Failed to open file preview.");
    }
  };

  const downloadFile = async (file) => {
    try {
      const response = await axios.post(`${API_URL}/api/documents/public-file-token`, {
        token,
        fileId: file.id,
      });
      const fileToken = response.data.token;
      const downloadUrl = `${API_URL}/api/documents/downloadByLink/${file.id}?token=${fileToken}`;
      window.open(downloadUrl, "_blank");
    } catch (err) {
      console.error("Error downloading file:", err);
      toast?.error?.("Failed to download file.");
    }
  };

  const isOwner =
    String(role || "").toLowerCase() === "owner" ||
    String(role || "").toLowerCase().includes("owner");
  const isEditor =
    !isOwner &&
    (String(role || "").toLowerCase() === "editor" ||
      String(role || "").toLowerCase().includes("edit"));
  const canEdit = isOwner || isEditor;
  const canDownload = isOwner;

  const isFileEditable = (filename) => {
    if (!filename) return false;
    const ext = filename.split(".").pop().toLowerCase();
    return ["docx", "doc", "xlsx", "xls", "pptx", "ppt"].includes(ext);
  };

  const openFileEditor = async (file) => {
    try {
      const response = await axios.post(`${API_URL}/api/documents/public-file-token`, {
        token,
        fileId: file.id,
      });
      const fileToken = response.data.token;
      window.open(`/editor/${file.id}?token=${encodeURIComponent(fileToken)}`, "_blank");
    } catch (err) {
      console.error("Error generating editor token:", err);
      toast?.error?.("Failed to open file in editor.");
    }
  };

  const getFileIcon = (filename, mimetype) => {
    const name = filename?.toLowerCase() || "";
    const type = mimetype?.toLowerCase() || "";

    if (type.includes("pdf") || name.endsWith(".pdf"))
      return <img src={PdfIcon} alt="PDF" className="w-5 h-5 sm:w-6 sm:h-6 object-contain" />;
    if (type.includes("word") || name.endsWith(".doc") || name.endsWith(".docx"))
      return <img src={WordIcon} alt="Word" className="w-5 h-5 sm:w-6 sm:h-6 object-contain" />;
    if (type.includes("excel") || type.includes("spreadsheet") || name.endsWith(".xls") || name.endsWith(".xlsx"))
      return <img src={ExcelIcon} alt="Excel" className="w-5 h-5 sm:w-6 sm:h-6 object-contain" />;
    if (type.includes("presentation") || type.includes("powerpoint") || name.endsWith(".ppt") || name.endsWith(".pptx"))
      return <img src={PptIcon} alt="PowerPoint" className="w-5 h-5 sm:w-6 sm:h-6 object-contain" />;
    if (type.includes("csv") || name.endsWith(".csv"))
      return <img src={CsvIcon} alt="CSV" className="w-5 h-5 sm:w-6 sm:h-6 object-contain" />;
    if (type.includes("image") || /\.(jpg|jpeg|png|gif|bmp|svg)$/i.test(name))
      return <img src={ImgIcon} alt="Thumbnail" className="w-5 h-5 sm:w-6 sm:h-6 object-contain" />;

    return <img src={TxtIcon} alt="File" className="w-5 h-5 sm:w-6 sm:h-6 object-contain" />;
  };

  // Compute folder sizes
  const folderSizesMap = computeFolderSizes(folders, files);

  // Filters folders and files by search query
  const filteredFolders = folders
    .filter((f) => f.name.toLowerCase().includes(searchQuery.toLowerCase()))
    .map((f) => ({
      ...f,
      isFolder: true,
      size: folderSizesMap.get(Number(f.id)) || 0,
      folder_size: folderSizesMap.get(Number(f.id)) || 0,
    }));

  const filteredFiles = files
    .filter((f) => f.filename.toLowerCase().includes(searchQuery.toLowerCase()))
    .map((f) => ({
      ...f,
      isFolder: false,
    }));

  const combinedItems = [...filteredFolders, ...filteredFiles].sort((a, b) => {
    const nameA = (a.name || a.filename || "").toLowerCase();
    const nameB = (b.name || b.filename || "").toLowerCase();
    return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: "base" });
  });

  // Loading View
  if (loading && !currentFolder) {
    return (
      <div className="flex flex-col justify-center items-center w-full h-screen bg-slate-50 p-4">
        <div className="w-10 h-10 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin"></div>
        <p className="mt-4 text-sm font-medium text-slate-600">Verifying shared access...</p>
      </div>
    );
  }

  // Error or Expired View
  if (error || isLinkExpired) {
    return (
      <div className="flex flex-col justify-center items-center w-full h-screen bg-slate-50 p-6 text-center font-sans">
        <div className="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center text-3xl shadow-sm mb-4 border border-red-100">
          ⏱️
        </div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-800 tracking-tight">
          {isLinkExpired ? "Shared Folder Link Has Expired" : "Link Not Available"}
        </h2>
        <p className="mt-2 text-sm text-slate-500 max-w-sm leading-relaxed">
          {isLinkExpired
            ? "The access time limit for this shared folder has ended. Access to explore or download files is no longer available."
            : error}
        </p>
      </div>
    );
  }

  // Password Protected View
  if (passwordRequired) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-100 p-4 font-sans">
        <div className="bg-white p-6 sm:p-8 rounded-2xl shadow-xl border border-slate-200/80 w-full max-w-md flex flex-col items-center">
          <div className="w-14 h-14 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
            <FiLock size={26} />
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-800 text-center tracking-tight">
            Folder is Password Protected
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 text-center mt-2 mb-6 leading-relaxed">
            Please enter the access password sent to you to view this shared folder.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPasswordError("");
              setVerifyingPassword(true);
              try {
                await fetchRootData(token, passwordValue);
              } catch (err) {
                console.error("Password verification error:", err);
              } finally {
                setVerifyingPassword(false);
              }
            }}
            className="w-full flex flex-col gap-4"
          >
            <div>
              <input
                type="text"
                placeholder="Enter password"
                value={passwordValue}
                onChange={(e) => {
                  setPasswordValue(e.target.value);
                  setPasswordError("");
                }}
                required
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all placeholder:text-slate-400"
              />
            </div>
            {passwordError && (
              <span className="text-xs font-semibold text-red-600 text-center">
                {passwordError}
              </span>
            )}
            <button
              type="submit"
              disabled={verifyingPassword}
              className={`w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-white shadow-md transition-all flex items-center justify-center gap-2 ${verifyingPassword
                  ? "bg-blue-400 cursor-not-allowed"
                  : "bg-blue-600 hover:bg-blue-700 active:scale-[0.98]"
                }`}
            >
              {verifyingPassword ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  Verifying...
                </>
              ) : (
                "Access Folder"
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full h-screen bg-slate-50 text-slate-800 font-sans overflow-hidden">
      {/* Navbar Header */}
      <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 bg-white border-b border-slate-200/90 shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 bg-blue-50 text-blue-600 rounded-xl shadow-xs shrink-0">
            <FiFolder size={22} />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-slate-800 tracking-tight truncate">
              Shared Folder Explorer
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
              {email && (
                <span className="truncate max-w-[180px] sm:max-w-xs">
                  Shared with: <strong className="font-semibold text-slate-700">{email}</strong>
                </span>
              )}
              {email && <span>•</span>}
              <span className="flex items-center gap-1">
                Mode:{" "}
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-semibold ${role === "Editor"
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : "bg-slate-100 text-slate-600 border border-slate-200"
                    }`}
                >
                  {role}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Live Auto-Expiration Countdown Timer Badge */}
        {timeRemainingSec !== null && !isLinkExpired && (
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-all shadow-xs ${timeRemainingSec <= 300
                ? "bg-red-50 text-red-600 border border-red-200 animate-pulse"
                : timeRemainingSec <= 3600
                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                  : "bg-blue-50 text-blue-700 border border-blue-200"
              }`}
            title="Time remaining before this shared folder link auto-expires"
          >
            <span className="text-sm">⏱️</span>
            <span>
              {timeRemainingSec <= 300 ? "Expiring soon: " : "Expires in: "}
              <strong className="font-mono">{formatCountdown(timeRemainingSec)}</strong>
            </span>
          </div>
        )}
      </header>

      {/* Breadcrumbs and Actions Toolbar */}
      <div className="flex flex-col gap-3 px-4 pt-4 pb-2 sm:px-6 sm:pt-5 sm:pb-3 shrink-0">
        {/* Breadcrumbs */}
        <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap text-xs sm:text-sm py-1 scrollbar-none">
          {pathHistory.map((folder, idx) => {
            const isLast = idx === pathHistory.length - 1;
            return (
              <React.Fragment key={folder.id}>
                {idx > 0 && <FiChevronRight className="text-slate-400 shrink-0 text-xs" />}
                <button
                  type="button"
                  onClick={() => handleBreadcrumbClick(folder, idx)}
                  disabled={isLast}
                  className={`font-medium transition-colors px-1.5 py-0.5 rounded-md truncate max-w-[140px] sm:max-w-[200px] ${isLast
                      ? "text-slate-900 font-semibold cursor-default bg-slate-200/50"
                      : "text-blue-600 hover:text-blue-800 hover:bg-blue-50 cursor-pointer"
                    }`}
                  title={folder.name}
                >
                  {folder.name}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {/* Toolbar Search & Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          {/* Search Box */}
          <div className="relative flex items-center w-full sm:w-72">
            <FiSearch className="absolute left-3 text-slate-400 text-sm pointer-events-none" />
            <input
              type="text"
              placeholder="Search in this folder..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 placeholder:text-slate-400 shadow-xs"
            />
          </div>

          {/* Action Buttons for Editor / Owner */}
          {canEdit && (
            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={() => setShowNewFolderModal(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] rounded-xl shadow-xs transition-all"
              >
                <FiPlus className="text-sm text-blue-600" />
                <span>New Folder</span>
              </button>

              <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.98] rounded-xl shadow-xs transition-all cursor-pointer">
                <FiUpload className="text-sm" />
                <span>Upload</span>
                <input
                  type="file"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                  disabled={isUploading}
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Content Browser Area */}
      <div className="flex flex-col flex-1 px-4 pb-4 sm:px-6 sm:pb-6 overflow-hidden">
        {isUploading && (
          <div className="flex items-center gap-2.5 p-3 mb-3 bg-blue-50 border border-blue-200 text-blue-700 text-xs sm:text-sm font-medium rounded-xl shadow-xs shrink-0 animate-pulse">
            <div className="w-4 h-4 border-2 border-blue-400 border-t-blue-700 rounded-full animate-spin" />
            <span>Uploading items... Please wait.</span>
          </div>
        )}

        {filteredFolders.length === 0 && filteredFiles.length === 0 ? (
          <div className="flex flex-col justify-center items-center flex-1 bg-white rounded-2xl border-2 border-dashed border-slate-200 p-8 text-center">
            <div className="w-16 h-16 bg-slate-50 text-slate-300 rounded-2xl flex items-center justify-center mb-3">
              <FiFolder size={32} />
            </div>
            <p className="text-sm font-semibold text-slate-600">This folder is empty</p>
            <p className="text-xs text-slate-400 mt-1">No items found matching your current view or query.</p>
          </div>
        ) : (
          <div className="flex-1 bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col">
            <div className="overflow-y-auto overflow-x-hidden flex-1">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50/90 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="py-3 px-3 sm:px-6 text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Name
                    </th>
                    <th className="hidden sm:table-cell py-3 px-4 sm:px-6 text-xs font-bold text-slate-500 uppercase tracking-wider w-24 sm:w-32">
                      Size
                    </th>
                    <th className="py-3 px-3 sm:px-6 text-xs font-bold text-slate-500 uppercase tracking-wider w-20 sm:w-28 text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {combinedItems.map((item) => {
                    if (item.isFolder) {
                      const folder = item;
                      return (
                        <tr
                          key={`folder-${folder.id}`}
                          onClick={() => navigateToFolder(folder)}
                          onDoubleClick={() => navigateToFolder(folder)}
                          className="hover:bg-blue-50/40 transition-colors group cursor-pointer"
                        >
                          <td className="py-2.5 px-3 sm:px-6">
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                              <FiFolder
                                size={20}
                                color={folder.color || "#eab308"}
                                className="shrink-0 transition-transform group-hover:scale-110"
                              />
                              <span
                                onClick={() => navigateToFolder(folder)}
                                className="font-medium text-slate-800 group-hover:text-blue-600 transition-colors truncate"
                                title={folder.name}
                              >
                                {folder.name}
                              </span>
                            </div>
                          </td>
                          <td className="hidden sm:table-cell py-2.5 px-4 sm:px-6 text-slate-500 font-normal">
                            {formatFileSize(folder.size)}
                          </td>
                          <td className="py-2.5 px-3 sm:px-6 text-right">
                            <button
                              type="button"
                              onClick={() => navigateToFolder(folder)}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                              title="Open Folder"
                            >
                              <FiExternalLink size={16} />
                            </button>
                          </td>
                        </tr>
                      );
                    } else {
                      const file = item;
                      return (
                        <tr
                          key={`file-${file.id}`}
                          className="hover:bg-slate-50/80 transition-colors group"
                        >
                          <td className="py-2.5 px-3 sm:px-6">
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                              <div className="shrink-0 flex items-center transition-transform group-hover:scale-105">
                                {getFileIcon(file.filename, file.mimetype)}
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span
                                  onClick={() => openFilePreview(file)}
                                  className="font-medium text-slate-800 hover:text-blue-600 cursor-pointer transition-colors truncate"
                                  title={file.filename}
                                >
                                  {file.filename}
                                </span>
                                <span className="sm:hidden text-[10px] text-slate-400 font-mono">
                                  {formatFileSize(file.size)}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="hidden sm:table-cell py-2.5 px-4 sm:px-6 text-slate-500 font-mono text-[11px] sm:text-xs">
                            {formatFileSize(file.size)}
                          </td>
                          <td className="py-2.5 px-3 sm:px-6 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {canEdit && isFileEditable(file.filename) && (
                                <button
                                  type="button"
                                  onClick={() => openFileEditor(file)}
                                  className="inline-flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                                  title="Edit in OnlyOffice Editor"
                                >
                                  <FiEdit size={14} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openFilePreview(file)}
                                className="inline-flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                                title="Preview File"
                              >
                                <FiExternalLink size={15} />
                              </button>
                              {canDownload && (
                                <button
                                  type="button"
                                  onClick={() => downloadFile(file)}
                                  className="inline-flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
                                  title="Download File"
                                >
                                  <FiDownload size={15} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    }
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* New Folder Modal Dialog */}
      {showNewFolderModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-6 sm:p-7 shadow-2xl border border-slate-200 w-full max-w-sm flex flex-col gap-4">
            <h3 className="text-base sm:text-lg font-bold text-slate-800 tracking-tight">
              Create New Folder
            </h3>
            <form onSubmit={handleCreateFolder} className="flex flex-col gap-4">
              <input
                type="text"
                placeholder="Enter folder name"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                autoFocus
                required
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all placeholder:text-slate-400"
              />
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewFolderModal(false)}
                  className="px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingFolder}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.98] rounded-xl shadow-xs transition-all disabled:opacity-60"
                >
                  {isCreatingFolder ? "Creating..." : "Create"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// File.jsx
import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import { useNavigate } from "react-router-dom";

import FileCard from "./FileCard";
import FileRow from "./FileRow";
import VersionUploadModal from "../modals/VersionUploadModal";
import VersionHistoryModal from "../modals/VersionHistoryModal";
import SummaryModal from "../modals/SummaryModal";
import DetailsModal from "../modals/DetailsModal";
import ConvertFileModal from "../modals/ConvertFileModal";
import CopyModal from "../modals/CopyModal";
import PrintModal from "../modals/PrintModal";
import DocumentViewer from "../viewer/DocumentViewer";
import axios from "axios";
import { showApprovalToast } from "../../utils/approvalToast";
import { subscribeDocumentUpdates } from "../../utils/documentSync";

const File = ({
  file,
  iconOnly = false,
  onDownload,
  onPreview,
  onDelete,
  onShare,
  onGrantAccess,
  onUploadVersion,
  onCheckVersions,
  isPreviewing,
  onCheckboxChange = () => { },
  isSelected,
  onPin,
  view,
  source,
  role,
  openMenuId,
  setOpenMenuId,
  onRename,
  onMove,
  onCopy,
  fetchDocuments,
  versionId,
  onToggleFavourite,
  onToggleShortcut,
  setSidebarExplorerMode,
  isFav,
  onClose,
  onDetailsClick,
  axiosInstance,
  API_URL,
  RAG_URL,
  useUpload,
  toast,
  sharedBy,
  sharedDate,
  permissionLabel,
  groupName,
  sharedTableMode = false,
  onFolderClick,
  menuPosition: propMenuPosition,
  onFileDrop,
  onSetAlert,
  onRedact,
  columnWidths,
  columnsVisibility,
  columnOrder
}) => {
  const navigate = useNavigate();

  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [summaryText, setSummaryText] = useState("");
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showVersionsModal, setShowVersionsModal] = useState(false);
  const [versionsList, setVersionsList] = useState([]);
  const menuRef = useRef(null);

  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 });
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [copyFile, setCopyFile] = useState(null);

  const [docDetails, setDocDetails] = useState("");
  const [docDetailModal, setDocDetailModal] = useState(false);

  const [showConvertModal, setShowConvertModal] = useState(false);
  const [conversionType, setConversionType] = useState("");
  const [fileToConvert, setFileToConvert] = useState(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printFileId, setPrintFileId] = useState(null);
  const [printVersionNum, setPrintVersionNum] = useState(0);
  const [printFileName, setPrintFileName] = useState("");

  const handlePrint = () => {
    if (file.isFolder) {
      toast.error("Cannot print a folder");
      return;
    }
    setPrintFileId(file.id);
    setPrintVersionNum(file.version_number || 0);
    setPrintFileName(file.filename || file.name || "Document");
    setShowPrintModal(true);
  };

  useLayoutEffect(() => {
    if (!menuRef.current || !openMenuId) return;

    const rect = menuRef.current.getBoundingClientRect();
    let newX = menuPosition.x;
    let newY = menuPosition.y;

    if (rect.right > window.innerWidth) {
      newX = window.innerWidth - rect.width - 8;
    }

    if (rect.bottom > window.innerHeight) {
      newY = window.innerHeight - rect.height - 8;
    }

    if (newX !== menuPosition.x || newY !== menuPosition.y) {
      setMenuPosition({ x: newX, y: newY });
    }
  }, [openMenuId]);

  const handleCopyClick = (fileObj) => {
    setCopyFile(fileObj);
    setShowCopyModal(true);
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpenMenuId(null);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [setOpenMenuId]);

  const getUniqueId = (fileObj) => {
    const sid = fileObj.shared_id || fileObj.sharedId || "";
    const suffix = sid ? `-s${sid}` : "";
    const isVersion = Boolean(
      fileObj.isVersion === true ||
      fileObj.isVersion === 1 ||
      fileObj.file_type === "version" ||
      (fileObj.document_id && String(fileObj.document_id) !== String(fileObj.id))
    );
    if (fileObj.isFolder) {
      return `f-${fileObj.id}${suffix}`;
    }
    if (isVersion) {
      return `v-${fileObj.id}${suffix}`;
    }
    return `d-${fileObj.id}${suffix}`;
  };

  const handleContextMenu = (e, fileObj) => {
    if (source === "general" && role !== "Super Admin") {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    const targetRect = e.currentTarget?.getBoundingClientRect?.();
    const clickX = e.clientX || (targetRect ? targetRect.left : 0);
    const clickY = e.clientY || (targetRect ? targetRect.bottom + 4 : 0);

    const MENU_WIDTH = 180;
    const MENU_HEIGHT = 220;

    const posX =
      clickX + MENU_WIDTH > window.innerWidth
        ? Math.max(10, window.innerWidth - MENU_WIDTH - 10)
        : clickX;

    const posY =
      clickY + MENU_HEIGHT > window.innerHeight
        ? Math.max(10, window.innerHeight - MENU_HEIGHT - 10)
        : clickY;

    const uniqueId = getUniqueId(fileObj);

    setMenuPosition({ x: posX, y: posY });
    setOpenMenuId(uniqueId);
  };

  const handleGetSummary = async (fileObj) => {
    try {
      const token = localStorage.getItem("token");
      let endpoint;

      const isVersion = Boolean(
        fileObj.isVersion === true ||
        fileObj.isVersion === 1 ||
        fileObj.file_type === "version" ||
        (fileObj.document_id && String(fileObj.document_id) !== String(fileObj.id))
      );

      if (isVersion) {
        endpoint = `/api/documents/version-summary/${fileObj.id}`;
      } else {
        endpoint = `/api/documents/summary/${fileObj.id}`;
      }

      const response = await axiosInstance.get(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });

      setSummaryText(response.data.summary || "No summary available");
      setShowSummaryModal(true);
    } catch (error) {
      console.error("❌ Error fetching summary:", error);
      toast.error("Failed to fetch summary");
    }
  };

  const handleGetDetails = async (fileObj) => {
    try {
      const token = localStorage.getItem("token");
      let endpoint;

      const isVersion = Boolean(
        fileObj.isVersion === true ||
        fileObj.isVersion === 1 ||
        fileObj.file_type === "version" ||
        (fileObj.document_id && String(fileObj.document_id) !== String(fileObj.id))
      );

      if (isVersion) {
        endpoint = `/api/documents/version-details/${fileObj.id}`;
      } else {
        endpoint = `/api/documents/summary/${fileObj.id}`;
      }

      const response = await axiosInstance.get(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });

      setDocDetails(response.data);
      setDocDetailModal(true);
    } catch (error) {
      console.error("❌ Error fetching details:", error);
      toast.error("Failed to fetch details");
    }
  };

  const handleClosePreview = () => {
    onClose?.();
  };

  const handleConvertOptionClick = async (fileObj, type) => {
    setFileToConvert(fileObj);
    setConversionType(type);
    setShowConvertModal(true);
    setOpenMenuId(null);
  };

  const fetchVersions = async () => {
    const token = localStorage.getItem("token");
    try {
      const response = await axiosInstance.get(`/api/documents/versions/${file.id}`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { document_id: file.document_id },
      });
      setVersionsList(response.data);
      setShowVersionsModal(true);
    } catch (error) {
      console.error("Error fetching versions:", error);
      toast.error("Failed to fetch document versions.");
    }
  };

  useEffect(() => {
    if (!showVersionsModal) return;

    const refreshVersions = async () => {
      const token = localStorage.getItem("token");
      try {
        const response = await axiosInstance.get(`/api/documents/versions/${file.id}`, {
          headers: { Authorization: `Bearer ${token}` },
          params: { document_id: file.document_id },
        });
        setVersionsList(response.data);
      } catch (error) {
        console.error("Error refreshing versions in real time:", error);
      }
    };

    const unsubscribe = subscribeDocumentUpdates((data) => {
      const updatedDocId = data?.documentId;
      const currentDocId = file?.document_id || file?.id;
      if (
        !updatedDocId ||
        String(updatedDocId) === String(currentDocId) ||
        String(updatedDocId) === String(file?.id)
      ) {
        refreshVersions();
      }
    });

    return () => unsubscribe();
  }, [showVersionsModal, file?.id, file?.document_id, axiosInstance]);

  const downloadVersion = async (vId, isOriginal = false, versionData) => {
    const token = localStorage.getItem("token");
    try {
      let endpoint, downloadFilename;

      if (isOriginal) {
        endpoint = `/api/documents/download/${versionData.document_id}`;
        downloadFilename = versionData.filename;
      } else {
        endpoint = `/api/documents/download-version/${vId}`;
        downloadFilename = versionData.filename || `version-${versionData.version_number}.file`;
      }

      const response = await axiosInstance.get(endpoint, {
        responseType: "blob",
        headers: { Authorization: `Bearer ${token}` },
        params: { isVersionNahiHai: true },
      });

      if (response.status === 202) {
        const text = await response.data.text();
        const obj = JSON.parse(text);
        showApprovalToast(obj.message || "This action requires approval.");
        return;
      }

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", downloadFilename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error downloading version:", error);
      toast.error("Failed to download version.");
    }
  };

  if (!file) {
    return null;
  }

  return (
    <>
      {view === "compact" ? (
        <FileCard
          file={file}
          iconOnly={iconOnly}
          isSelected={isSelected}
          onCheckboxChange={onCheckboxChange}
          onPreview={onPreview}
          onFolderClick={onFolderClick}
          handleContextMenu={handleContextMenu}
          openMenuId={openMenuId}
          getUniqueId={getUniqueId}
          menuPosition={propMenuPosition || menuPosition}
          setOpenMenuId={setOpenMenuId}
          navigate={navigate}
          source={source}
          role={role}
          onDownload={onDownload}
          onShare={onShare}
          onDelete={onDelete}
          onRename={onRename}
          onMove={onMove}
          onCopy={onCopy || handleCopyClick}
          onPin={onPin}
          onToggleFavourite={onToggleFavourite}
          onToggleShortcut={onToggleShortcut}
          setShowUploadModal={setShowUploadModal}
          handleGetSummary={handleGetSummary}
          handleGetDetails={handleGetDetails}
          handleConvertOptionClick={handleConvertOptionClick}
          menuRef={menuRef}
          onSetAlert={onSetAlert}
          onPrint={handlePrint}
          onRedact={onRedact}
          onGrantAccess={onGrantAccess}
        />
      ) : (
        <FileRow
          file={file}
          source={source}
          role={role}
          isSelected={isSelected}
          onCheckboxChange={onCheckboxChange}
          onPreview={onPreview}
          handleContextMenu={handleContextMenu}
          openMenuId={openMenuId}
          getUniqueId={getUniqueId}
          menuRef={menuRef}
          menuPosition={propMenuPosition || menuPosition}
          setOpenMenuId={setOpenMenuId}
          navigate={navigate}
          onDownload={onDownload}
          onShare={onShare}
          onGrantAccess={onGrantAccess}
          onDelete={onDelete}
          onRename={onRename}
          onMove={onMove}
          onCopy={onCopy || handleCopyClick}
          onPin={onPin}
          onToggleFavourite={onToggleFavourite}
          onToggleShortcut={onToggleShortcut}
          onDetailsClick={onDetailsClick}
          setShowUploadModal={setShowUploadModal}
          handleGetSummary={handleGetSummary}
          handleGetDetails={handleGetDetails}
          handleConvertOptionClick={handleConvertOptionClick}
          onSetAlert={onSetAlert}
          sharedBy={sharedBy}
          sharedDate={sharedDate}
          permissionLabel={permissionLabel}
          groupName={groupName || file.group_name || file.groupName}
          sharedTableMode={sharedTableMode}
          onFolderClick={onFolderClick}
          onFileDrop={onFileDrop}
          onPrint={handlePrint}
          onRedact={onRedact}
          columnWidths={columnWidths}
          columnsVisibility={columnsVisibility}
          columnOrder={columnOrder}
        />
      )}

      {showUploadModal && (
        <VersionUploadModal
          file={file}
          onClose={() => setShowUploadModal(false)}
          onUploadSuccess={onUploadVersion}
          axiosInstance={axiosInstance}
          toast={toast}
          useUpload={useUpload}
        />
      )}

      {showVersionsModal && (
        <VersionHistoryModal
          versionsList={versionsList}
          onClose={() => setShowVersionsModal(false)}
          downloadVersion={downloadVersion}
        />
      )}

      {showSummaryModal && (
        <SummaryModal
          summaryText={summaryText}
          onClose={() => setShowSummaryModal(false)}
        />
      )}

      {docDetailModal && (
        <DetailsModal
          docDetails={docDetails}
          onClose={() => setDocDetailModal(false)}
        />
      )}

      {showCopyModal && (
        <CopyModal
          file={copyFile}
          onClose={() => setShowCopyModal(false)}
          fetchDocuments={fetchDocuments}
          axiosInstance={axiosInstance}
          toast={toast}
          API_URL={API_URL}
        />
      )}

      {showConvertModal && (
        <ConvertFileModal
          file={fileToConvert}
          conversionType={conversionType}
          axiosInstance={axiosInstance}
          onClose={() => {
            setShowConvertModal(false);
            setFileToConvert(null);
            setConversionType("");
          }}
          onSuccess={async () => {
            if (typeof fetchDocuments === "function") {
              await fetchDocuments();
            }
          }}
          toast={toast}
        />
      )}

      {isPreviewing && (
        <div className="fixed inset-0 lg:absolute lg:inset-0 z-[100] flex bg-[#f5f6f7]">
          <DocumentViewer
            documentId={file.id}
            versionNum={file.version_number}
            parentDocId={file.document_id}
            setSidebarExplorerMode={setSidebarExplorerMode}
            onClose={handleClosePreview}
            axiosInstance={axiosInstance}
            API_URL={API_URL}
            RAG_URL={RAG_URL}
            toast={toast}
          />
        </div>
      )}
      {showPrintModal && (
        <PrintModal
          isOpen={showPrintModal}
          onClose={() => setShowPrintModal(false)}
          fileId={printFileId}
          versionNum={printVersionNum}
          fileName={printFileName}
          axiosInstance={axiosInstance}
        />
      )}
    </>
  );
};

export default File;

import React, { useState, useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Header from "./Header";
import Sidebar from "./Sidebar";
import Footer from "./Footer";

const MainLayout = ({ axiosInstance, API_URL, RAG_URL, toast, useUpload, FolderUploadConfirmModal }) => {
  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const location = useLocation();

  // ✅ SINGLE SOURCE OF TRUTH
  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [canUploadSharedFolder, setCanUploadSharedFolder] = useState(false);
  const [sharedFolderRole, setSharedFolderRole] = useState(null);

  // Automatically reset shared folder upload access on route changes
  useEffect(() => {
    if (location.pathname !== "/shared") {
      setCanUploadSharedFolder(false);
      setSharedFolderRole(null);
    }
  }, [location.pathname]);

  // 🔥 GLOBAL SEARCH STATE (CRITICAL FIX)
  const [globalQuery, setGlobalQuery] = useState("");

  // State to hold preview files structure for tree-like sidebar
  const [previewFilesInfo, setPreviewFilesInfo] = useState(null);

  // Mobile sidebar drawer state
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(() => {
    return typeof document !== "undefined" && document.body.classList.contains("share-modal-open");
  });

  useEffect(() => {
    const handleShareModalToggle = (e) => {
      const open = Boolean(e.detail?.isOpen);
      setIsShareModalOpen(open);
      if (open) {
        setIsMobileSidebarOpen(false);
      }
    };
    window.addEventListener("share-modal-toggle", handleShareModalToggle);
    return () => {
      window.removeEventListener("share-modal-toggle", handleShareModalToggle);
    };
  }, []);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#f8fafc] relative">
      {/* Mobile & Tablet Backdrop Overlay */}
      {isMobileSidebarOpen && !isShareModalOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[140] lg:hidden transition-all duration-300 ease-out animate-in fade-in cursor-pointer"
          onClick={() => setIsMobileSidebarOpen(false)}
        />
      )}

      {/* Sidebar on the left */}
      <Sidebar
        setShowCreateFolder={setShowCreateFolder}
        currentFolderId={currentFolderId}
        setCurrentFolderId={setCurrentFolderId}
        canUploadSharedFolder={canUploadSharedFolder}
        sharedFolderRole={sharedFolderRole}
        axiosInstance={axiosInstance}
        API_URL={API_URL}
        RAG_URL={RAG_URL}
        toast={toast}
        useUpload={useUpload}
        previewFilesInfo={previewFilesInfo}
        isMobileSidebarOpen={isMobileSidebarOpen}
        setIsMobileSidebarOpen={setIsMobileSidebarOpen}
        FolderUploadConfirmModal={FolderUploadConfirmModal}
      />

      {/* Main panel on the right */}
      <div className="flex flex-col flex-1 h-screen overflow-hidden w-full min-w-0">
        {/* Header at the top of the main panel */}
        <Header
          onGlobalSearch={setGlobalQuery}
          axiosInstance={axiosInstance}
          toast={toast}
          useUpload={useUpload}
          isMobileSidebarOpen={isMobileSidebarOpen}
          setIsMobileSidebarOpen={setIsMobileSidebarOpen}
        />

        {/* Content area */}
        <main className="flex-1 overflow-hidden relative bg-[#f8fafc] flex flex-col">
          {/* ✅ GLOBAL QUERY EXPOSED TO ALL PAGES.. */}
          <Outlet
            context={{
              setShowCreateFolder,
              showCreateFolder,
              currentFolderId,
              setCurrentFolderId,
              canUploadSharedFolder,
              setCanUploadSharedFolder,
              sharedFolderRole,
              setSharedFolderRole,
              globalQuery, // 🔥 REQUIRED FOR SEARCH
              previewFilesInfo,
              setPreviewFilesInfo,
              setIsMobileSidebarOpen,
            }}
          />
        </main>

        {/* Footer at the bottom */}
        <Footer axiosInstance={axiosInstance} />
      </div>
    </div>
  );
};

export default MainLayout;


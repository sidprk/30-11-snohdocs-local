import React, { useState, useEffect } from "react";
import { FiX, FiSearch, FiFolderPlus } from "react-icons/fi";
import { FaFolder } from "react-icons/fa";
// import axiosInstance from "../auth/axiosInstance";

const TransferModal = ({
  isOpen,
  onClose,
  folders = [],
  fetchDocuments,
  file,
  selectedItems = [], // Added
  targetFolderId,
  setTargetFolderId,
  handleConfirmMove,
  handleConfirmCopy,
  actionType, // "move" or "copy"
  axiosInstance,
  toast
}) => {

  // console.log('folder in transfer modal' , folders);
  
  const [searchTerm, setSearchTerm] = useState("");
  const [localFolders, setLocalFolders] = useState(folders || []);
  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [folderPath, setFolderPath] = useState([]);
  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderColor, setFolderColor] = useState("#FFD700");

  useEffect(() => {
    setLocalFolders(folders || []);
  }, [folders]);

  useEffect(() => {
    if (!isOpen) {
      setSearchTerm("");
      setCurrentFolderId(null);
      setFolderPath([]);
      setShowCreateFolder(false);
    }
  }, [isOpen]);

  const visibleFolders = (localFolders || [])
    .filter((folder) => folder && folder.name)
    .filter((folder) =>
      folder.name.toLowerCase().includes(searchTerm.toLowerCase())
    )
    .filter((folder) => folder.parent_id === currentFolderId)
    .filter((folder) => {
      // 🚀 NEW: Filter out the folder being moved/copied
      const isSourceFolder = file?.id === folder.id && (file?.type === 'folder' || !file?.filename?.includes('.'));
      const isSelectedItem = selectedItems?.some(item => item.type === 'folder' && Number(item.id) === Number(folder.id));
      return !isSourceFolder && !isSelectedItem;
    });

  const handleOpenFolder = (folder) => {
    setCurrentFolderId(folder.id);
    setFolderPath((prev) => [...prev, { id: folder.id, name: folder.name }]);
    setTargetFolderId(null);
  };

  const handleBreadcrumbClick = (index) => {
    const selected = folderPath[index];
    if (!selected) return;
    setFolderPath(folderPath.slice(0, index + 1));
    setCurrentFolderId(selected.id);
    setTargetFolderId(null);
  };

  const handleGoBack = () => {
    if (folderPath.length === 0) {
      setCurrentFolderId(null);
      setTargetFolderId(null);
      return;
    }
    const updatedPath = [...folderPath];
    updatedPath.pop();
    setFolderPath(updatedPath);
    setCurrentFolderId(
      updatedPath.length > 0 ? updatedPath[updatedPath.length - 1].id : null
    );
    setTargetFolderId(null);
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) {
      toast.info("Please enter a folder name");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        `/api/documents/folders/create`,
        {
          name: newFolderName,
          parentId: currentFolderId || null,
          color: folderColor,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success("Folder created successfully!");
      await fetchDocuments();
      setNewFolderName("");
      setShowCreateFolder(false);
      setFolderColor("#FFD700");
    } catch (err) {
      console.error("Create folder error:", err);
      toast.error("Failed to create folder.");
    }
  };

  const handleConfirm = async () => {
    const finalTargetId = targetFolderId !== null ? targetFolderId : currentFolderId;

    const isMovingSelf = file?.id === finalTargetId && (file?.type === 'folder' || !file?.filename?.includes('.'));
    const isSelectedItemSelf = selectedItems?.some(item => item.type === 'folder' && Number(item.id) === Number(finalTargetId));
    if (isMovingSelf || isSelectedItemSelf) {
      toast.info(`Cannot ${actionType} a folder into itself.`);
      return;
    }

    try {
      if (actionType === "move") {
        await handleConfirmMove(finalTargetId);
      } else {
        await handleConfirmCopy(finalTargetId);
      }
      onClose?.();
    } catch (err) {
      console.error(`${actionType} error:`, err);
      toast.error(`Failed to ${actionType} file.`);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(15, 23, 42, 0.4)",
        backdropFilter: "blur(4px)",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        zIndex: 2000,
        padding: "16px",
        boxSizing: "border-box",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          borderRadius: "16px",
          width: "100%",
          maxWidth: "960px",
          height: "88vh",
          maxHeight: "88vh",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          padding: "18px",
          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)",
          border: "1px solid #F1F5F9",
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        {/* HEADER */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #e2e8f0",
            paddingBottom: "12px",
            flexWrap: "wrap",
            gap: "10px",
            flexShrink: 0,
          }}
        >
          <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 700, color: "#1e293b", fontFamily: "sans-serif" }}>
            {actionType === "move"
              ? `Move "${file?.filename || "item"}" to folder`
              : `Copy "${file?.filename || "item"}" to folder`}
          </h3>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button
              style={{
                padding: "6px 12px",
                border: "1px solid #2563eb",
                borderRadius: "8px",
                backgroundColor: "#eff6ff",
                color: "#2563eb",
                fontSize: "12px",
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                gap: "6px",
                cursor: "pointer",
              }}
              onClick={() => setShowCreateFolder(true)}
            >
              <FiFolderPlus style={{ fontSize: "14px" }} /> Create Folder
            </button>
            <button
              onClick={onClose}
              style={{
                background: "#f1f5f9",
                border: "none",
                borderRadius: "50%",
                width: "28px",
                height: "28px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                color: "#64748b",
              }}
            >
              <FiX style={{ fontSize: "16px" }} />
            </button>
          </div>
        </div>

        {/* ✅ CREATE FOLDER POPUP */}
        {showCreateFolder && (
          <div
            style={{
              position: "fixed",
              top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: "rgba(15, 23, 42, 0.4)",
              backdropFilter: "blur(2px)",
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              zIndex: 3000,
              padding: "16px",
              boxSizing: "border-box",
            }}
            onClick={() => setShowCreateFolder(false)}
          >
            <div
              style={{
                width: "100%",
                maxWidth: "360px",
                backgroundColor: "#fff",
                display: "flex",
                flexDirection: "column",
                zIndex: 3001,
                borderRadius: "14px",
                padding: "18px",
                boxShadow: "0 10px 25px -5px rgba(0,0,0,0.2)",
                boxSizing: "border-box",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 style={{ margin: "0 0 12px 0", fontSize: "15px", fontWeight: 700, color: "#1e293b", fontFamily: "sans-serif" }}>Create New Folder</h3>

              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Enter folder name"
                autoFocus
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  border: "1px solid #cbd5e1",
                  borderRadius: "8px",
                  marginBottom: "12px",
                  fontSize: "13px",
                  boxSizing: "border-box",
                  outline: "none",
                }}
              />

              {/* 🎨 Folder Color Picker */}
              <div style={{ width: "100%", marginBottom: "14px" }}>
                <p
                  style={{
                    margin: "0 0 6px 0",
                    color: "#475569",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  Choose Color:
                </p>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {[
                    "#FFD700",
                    "#2196F3",
                    "#4CAF50",
                    "#FF5722",
                    "#9C27B0",
                    "#607D8B",
                  ].map((color) => (
                    <div
                      key={color}
                      onClick={() => setFolderColor(color)}
                      style={{
                        width: "24px",
                        height: "24px",
                        borderRadius: "50%",
                        cursor: "pointer",
                        backgroundColor: color,
                        border:
                          folderColor === color
                            ? "3px solid #0f172a"
                            : "1px solid #cbd5e1",
                        boxSizing: "border-box",
                      }}
                    />
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button
                  style={{
                    padding: "7px 14px",
                    background: "#f1f5f9",
                    color: "#475569",
                    border: "none",
                    borderRadius: "8px",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  onClick={() => setShowCreateFolder(false)}
                >
                  Cancel
                </button>
                <button
                  style={{
                    padding: "7px 16px",
                    background: "#2563eb",
                    color: "#fff",
                    border: "none",
                    borderRadius: "8px",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  onClick={handleCreateFolder}
                >
                  Create
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 🔹 BREADCRUMB SECTION */}
        <div style={{ marginTop: "12px", fontSize: "13px", display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px", flexShrink: 0 }}>
          {folderPath.length > 0 && (
            <button
              onClick={handleGoBack}
              style={{
                background: "#eff6ff",
                border: "none",
                color: "#2563eb",
                padding: "3px 8px",
                borderRadius: "6px",
                cursor: "pointer",
                fontSize: "11.5px",
                fontWeight: 600,
              }}
            >
              ← Back
            </button>
          )}
          <span
            onClick={() => {
              setCurrentFolderId(null);
              setFolderPath([]);
              setTargetFolderId(null);
            }}
            style={{
              cursor: "pointer",
              color: "#2563eb",
              fontWeight: 600,
              textDecoration: folderPath.length === 0 ? "none" : "underline",
            }}
          >
            Root
          </span>
          {folderPath.map((folder, index) => (
            <span key={folder.id} style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <span style={{ color: "#94a3b8" }}>›</span>
              <span
                onClick={() => handleBreadcrumbClick(index)}
                style={{
                  cursor: "pointer",
                  color: "#2563eb",
                  fontWeight: 600,
                  textDecoration: "underline",
                }}
              >
                {folder.name}
              </span>
            </span>
          ))}
        </div>

        {/* SEARCH BAR */}
        <div style={{ position: "relative", marginTop: "10px", flexShrink: 0 }}>
          <FiSearch
            style={{
              position: "absolute",
              left: "12px",
              top: "50%",
              transform: "translateY(-50%)",
              color: "#94a3b8",
              fontSize: "14px",
            }}
          />
          <input
            type="text"
            placeholder="Search folders..."
            style={{
              width: "100%",
              padding: "8px 12px 8px 34px",
              border: "1px solid #cbd5e1",
              borderRadius: "8px",
              fontSize: "12.5px",
              boxSizing: "border-box",
              outline: "none",
              fontFamily: "sans-serif",
            }}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        {/* FOLDER LIST */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            overflowX: "auto",
            marginTop: "12px",
            border: "1px solid #f1f5f9",
            borderRadius: "10px",
          }}
        >
          {visibleFolders.length === 0 ? (
            <div style={{ textAlign: "center", color: "#94a3b8", padding: "40px 16px", fontSize: "13px" }}>
              No folders found
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "320px" }}>
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    borderBottom: "1px solid #e2e8f0",
                    backgroundColor: "#f8fafc",
                    fontSize: "11px",
                    fontWeight: 700,
                    color: "#64748b",
                    textTransform: "uppercase",
                  }}
                >
                  <th style={{ padding: "10px 12px" }}>Folder Name</th>
                  <th style={{ padding: "10px 12px" }}>Modified</th>
                  <th style={{ padding: "10px 12px" }}>Modified By</th>
                </tr>
              </thead>
              <tbody>
                {visibleFolders.map((folder) => (
                  <tr
                    key={folder.id}
                    onClick={() => setTargetFolderId(folder.id)}
                    onDoubleClick={() => handleOpenFolder(folder)}
                    style={{
                      backgroundColor:
                        targetFolderId === folder.id ? "#eff6ff" : "transparent",
                      borderBottom: "1px solid #f1f5f9",
                      cursor: "pointer",
                      fontSize: "12.5px",
                    }}
                  >
                    <td
                      style={{
                        padding: "10px 12px",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        fontWeight: targetFolderId === folder.id ? 600 : 500,
                        color: "#1e293b",
                      }}
                    >
                      <FaFolder
                        style={{
                          color: folder.color || "#FFD700",
                          fontSize: "16px",
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{folder.name}</span>
                    </td>
                    <td style={{ padding: "10px 12px", color: "#64748b", fontSize: "11.5px", whiteSpace: "nowrap" }}>
                      {folder.modifiedAt
                        ? new Date(folder.modifiedAt).toLocaleDateString()
                        : "—"}
                    </td>
                    <td style={{ padding: "10px 12px", color: "#64748b", fontSize: "11.5px", whiteSpace: "nowrap" }}>
                      {folder.modifiedBy || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* FOOTER */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            borderTop: "1px solid #e2e8f0",
            paddingTop: "12px",
            marginTop: "12px",
            gap: "10px",
            flexShrink: 0,
          }}
        >
          <button
            onClick={onClose}
            style={{
              padding: "8px 16px",
              background: "#f1f5f9",
              color: "#475569",
              border: "none",
              borderRadius: "8px",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            style={{
              padding: "8px 18px",
              background: "#2563eb",
              color: "white",
              border: "none",
              borderRadius: "8px",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {actionType === "move" ? "Move Here" : "Copy Here"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default TransferModal;

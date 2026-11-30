// RenameModal.jsx
import React, { useState } from "react";

const RenameModal = ({ isOpen, currentName, onClose, onSave, toast }) => {
  const [newName, setNewName] = useState(currentName || "");

  if (!isOpen) return null;

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <h3 style={styles.title}>Rename Folder</h3>
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          style={styles.input}
          placeholder="Enter new name"
          autoFocus
        />
        <div style={styles.actions}>
          <button style={styles.cancelBtn} onClick={onClose}>Cancel</button>
          <button
            style={styles.saveBtn}
            onClick={() => {
              if (newName.trim() !== "") {
                onSave(newName.trim());
              }
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};

const styles = {
  overlay: {
    position: "fixed",
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    backdropFilter: "blur(4px)",
    display: "flex", alignItems: "center", justifyContent: "center",
    zIndex: 10000,
    padding: "16px",
    boxSizing: "border-box",
  },
  modal: {
    backgroundColor: "#fff",
    padding: "20px",
    borderRadius: "14px",
    width: "100%",
    maxWidth: "360px",
    boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.1)",
    border: "1px solid #F1F5F9",
    boxSizing: "border-box",
  },
  title: { margin: "0 0 14px 0", fontSize: "16px", fontWeight: 700, color: "#1E293B", fontFamily: "sans-serif" },
  input: {
    width: "100%",
    padding: "9px 12px",
    fontSize: "13px",
    borderRadius: "8px",
    border: "1px solid #CBD5E1",
    marginBottom: "16px",
    boxSizing: "border-box",
    outline: "none",
    fontFamily: "sans-serif",
  },
  actions: {
    display: "flex",
    justifyContent: "flex-end",
    gap: "10px",
  },
  cancelBtn: {
    backgroundColor: "#F1F5F9",
    border: "none",
    color: "#475569",
    borderRadius: "8px",
    padding: "8px 14px",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  saveBtn: {
    backgroundColor: "#2563EB",
    color: "#fff",
    border: "none",
    borderRadius: "8px",
    padding: "8px 16px",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
};

export default RenameModal;

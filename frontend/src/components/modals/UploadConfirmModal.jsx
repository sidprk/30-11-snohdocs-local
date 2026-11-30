// UploadConfirmModal.jsx
import React, { useState } from "react";
import ReactDOM from "react-dom";

const UploadConfirmModal = ({ isOpen, onClose, onConfirm, filesCount }) => {
  const [enableAlert, setEnableAlert] = useState(false);
  const [alertDate, setAlertDate] = useState("");
  const [leadDaysType, setLeadDaysType] = useState("30"); // "90", "60", "30", "15", "7", "custom"
  const [customLeadDays, setCustomLeadDays] = useState("30");
  const [intervalType, setIntervalType] = useState("1"); // "1" (daily), "2", "3", "7" (weekly), "custom"
  const [customInterval, setCustomInterval] = useState("1");
  const [notifyInApp, setNotifyInApp] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);

  if (!isOpen) return null;

  const getAlertSettings = () => {
    if (!enableAlert) return null;
    return {
      alert_date: alertDate,
      alert_lead_days: leadDaysType === "custom" ? Number(customLeadDays) : Number(leadDaysType),
      alert_interval_days: intervalType === "custom" ? Number(customInterval) : Number(intervalType),
      alert_notify_in_app: notifyInApp,
      alert_notify_email: notifyEmail,
    };
  };

  const handleConfirmClick = (organizeByMetadata) => {
    onConfirm(organizeByMetadata, getAlertSettings());
  };

  return ReactDOM.createPortal(
    <div style={styles.overlay}>
      <div style={styles.modal}>
        <div style={styles.header}>
          <h3 style={styles.title}>Smart AI Organization</h3>
        </div>
        
        <p style={styles.desc}>
          You are uploading {filesCount || 1} file{filesCount > 1 ? "s" : ""}. How would you like SNOHAI to organize them?
        </p>

        {/* Alert configuration section */}
        <div style={styles.alertSection}>
          <label style={styles.checkboxLabel}>
            <input 
              type="checkbox" 
              checked={enableAlert} 
              onChange={(e) => setEnableAlert(e.target.checked)} 
              style={styles.checkbox}
            />
            <span style={styles.checkboxText}>📅 Configure Document Alert (Optional)</span>
          </label>
          
          {enableAlert && (
            <div style={styles.alertFields}>
              <div style={styles.fieldRow}>
                <label style={styles.fieldLabel}>Alert Date:</label>
                <input 
                  type="date" 
                  value={alertDate} 
                  onChange={(e) => setAlertDate(e.target.value)} 
                  style={styles.dateInput}
                  required={enableAlert}
                />
              </div>
              
              <div style={styles.fieldRow}>
                <label style={styles.fieldLabel}>Start Reminders:</label>
                <select 
                  value={leadDaysType} 
                  onChange={(e) => setLeadDaysType(e.target.value)} 
                  style={styles.select}
                >
                  <option value="90">90 days before</option>
                  <option value="60">60 days before</option>
                  <option value="30">30 days before</option>
                  <option value="15">15 days before</option>
                  <option value="7">7 days before</option>
                  <option value="custom">Custom number of days</option>
                </select>
                {leadDaysType === "custom" && (
                  <input 
                    type="number" 
                    value={customLeadDays} 
                    onChange={(e) => setCustomLeadDays(e.target.value)} 
                    style={styles.numberInput} 
                    min="0"
                  />
                )}
              </div>
              
              <div style={styles.fieldRow}>
                <label style={styles.fieldLabel}>Reminder Frequency:</label>
                <select 
                  value={intervalType} 
                  onChange={(e) => setIntervalType(e.target.value)} 
                  style={styles.select}
                >
                  <option value="1">Daily</option>
                  <option value="2">Every 2 days</option>
                  <option value="3">Every 3 days</option>
                  <option value="7">Weekly</option>
                  <option value="custom">Custom interval (days)</option>
                </select>
                {intervalType === "custom" && (
                  <input 
                    type="number" 
                    value={customInterval} 
                    onChange={(e) => setCustomInterval(e.target.value)} 
                    style={styles.numberInput} 
                    min="1"
                  />
                )}
              </div>
              
              <div style={styles.fieldRow}>
                <label style={styles.fieldLabel}>Notify via:</label>
                <div style={styles.checkboxGroup}>
                  <label style={styles.inlineCheckboxLabel}>
                    <input 
                      type="checkbox" 
                      checked={notifyInApp} 
                      onChange={(e) => setNotifyInApp(e.target.checked)}
                      style={styles.inlineCheckbox}
                    /> In-app
                  </label>
                  <label style={styles.inlineCheckboxLabel}>
                    <input 
                      type="checkbox" 
                      checked={notifyEmail} 
                      onChange={(e) => setNotifyEmail(e.target.checked)}
                      style={styles.inlineCheckbox}
                    /> Email
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>

        <div style={styles.optionContainer}>
          {/* Option 1: AI Metadata Organization */}
          <button 
            style={styles.optionCard}
            onClick={() => handleConfirmClick(true)}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "#3B82F6";
              e.currentTarget.style.backgroundColor = "#EFF6FF";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "#E5E7EB";
              e.currentTarget.style.backgroundColor = "#FFFFFF";
            }}
          >
            <div style={styles.iconBgBlue}>🧠</div>
            <div style={styles.optionDetails}>
              <span style={styles.optionTitle}>Organize by Metadata (AI)</span>
              <span style={styles.optionDesc}>
                Automatically scan document contents and place them into: Category Folder &gt; Your Email
              </span>
            </div>
          </button>

          {/* Option 2: Standard Upload to Current Folder */}
          <button 
            style={styles.optionCard}
            onClick={() => handleConfirmClick(false)}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "#10B981";
              e.currentTarget.style.backgroundColor = "#ECFDF5";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "#E5E7EB";
              e.currentTarget.style.backgroundColor = "#FFFFFF";
            }}
          >
            <div style={styles.iconBgGreen}>📁</div>
            <div style={styles.optionDetails}>
              <span style={styles.optionTitle}>Upload to Current Folder</span>
              <span style={styles.optionDesc}>
                Save file(s) directly to the folder you are currently viewing
              </span>
            </div>
          </button>
        </div>

        <div style={styles.actions}>
          <button 
            style={styles.cancelBtn} 
            onClick={onClose}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "#E5E7EB"}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "#F3F4F6"}
          >
            Cancel Upload
          </button>
        </div> 
      </div>
    </div>,
    document.body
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
    backgroundColor: "#ffffff",
    padding: "20px",
    borderRadius: "16px",
    width: "100%",
    maxWidth: "460px",
    maxHeight: "90vh",
    overflowY: "auto",
    boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
    border: "1px solid #F1F5F9",
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
  },
  header: {
    marginBottom: "8px",
  },
  title: { 
    margin: 0,
    fontSize: "16px", 
    fontWeight: 700, 
    color: "#1E293B",
    fontFamily: "sans-serif",
  },
  desc: {
    fontSize: "12.5px",
    color: "#64748B",
    lineHeight: "1.5",
    marginTop: 0,
    marginBottom: "16px",
    fontFamily: "sans-serif",
  },
  alertSection: {
    backgroundColor: "#F8FAFC",
    border: "1px solid #E2E8F0",
    borderRadius: "12px",
    padding: "12px 14px",
    marginBottom: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  checkboxLabel: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    cursor: "pointer",
  },
  checkbox: {
    cursor: "pointer",
  },
  checkboxText: {
    fontSize: "12px",
    fontWeight: "600",
    color: "#334155",
    fontFamily: "sans-serif",
  },
  alertFields: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    marginTop: "4px",
    borderTop: "1px dashed #CBD5E1",
    paddingTop: "10px",
  },
  fieldRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  fieldLabel: {
    fontSize: "11.5px",
    fontWeight: "600",
    color: "#64748B",
    width: "130px",
    fontFamily: "sans-serif",
  },
  dateInput: {
    padding: "6px 8px",
    fontSize: "11.5px",
    borderRadius: "6px",
    border: "1px solid #CBD5E1",
    outline: "none",
    fontFamily: "sans-serif",
    flexGrow: 1,
  },
  select: {
    padding: "6px 8px",
    fontSize: "11.5px",
    borderRadius: "6px",
    border: "1px solid #CBD5E1",
    outline: "none",
    backgroundColor: "#FFFFFF",
    fontFamily: "sans-serif",
    flexGrow: 1,
  },
  numberInput: {
    padding: "6px 8px",
    fontSize: "11.5px",
    borderRadius: "6px",
    border: "1px solid #CBD5E1",
    width: "60px",
    outline: "none",
    fontFamily: "sans-serif",
  },
  checkboxGroup: {
    display: "flex",
    gap: "15px",
    alignItems: "center",
  },
  inlineCheckboxLabel: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    fontSize: "11px",
    color: "#475569",
    cursor: "pointer",
    fontFamily: "sans-serif",
  },
  inlineCheckbox: {
    cursor: "pointer",
  },
  optionContainer: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    marginBottom: "20px",
  },
  optionCard: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    padding: "14px",
    borderRadius: "12px",
    border: "1px solid #E5E7EB",
    backgroundColor: "#FFFFFF",
    textAlign: "left",
    cursor: "pointer",
    transition: "all 0.2s ease",
    outline: "none",
  },
  iconBgBlue: {
    width: "36px",
    height: "36px",
    borderRadius: "10px",
    backgroundColor: "#EFF6FF",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "18px",
    flexShrink: 0,
  },
  iconBgGreen: {
    width: "36px",
    height: "36px",
    borderRadius: "10px",
    backgroundColor: "#ECFDF5",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "18px",
    flexShrink: 0,
  },
  optionDetails: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  optionTitle: {
    fontSize: "12.5px",
    fontWeight: 650,
    color: "#1E293B",
    fontFamily: "sans-serif",
  },
  optionDesc: {
    fontSize: "10px",
    color: "#64748B",
    lineHeight: "1.4",
    fontFamily: "sans-serif",
  },
  actions: {
    display: "flex",
    justifyContent: "flex-end",
  },
  cancelBtn: {
    backgroundColor: "#F3F4F6",
    color: "#475569",
    border: "none",
    borderRadius: "8px",
    padding: "8px 16px",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "background-color 0.15s ease",
  },
};

export default UploadConfirmModal;

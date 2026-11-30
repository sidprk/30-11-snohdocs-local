// AlertConfigModal.jsx
import React, { useState, useEffect } from "react";

const AlertConfigModal = ({ isOpen, file, onClose, onSave, axiosInstance, toast }) => {
  const [loading, setLoading] = useState(true);
  const [enableAlert, setEnableAlert] = useState(false);
  const [alertDate, setAlertDate] = useState("");
  const [leadDaysType, setLeadDaysType] = useState("30"); // "90", "60", "30", "15", "7", "custom"
  const [customLeadDays, setCustomLeadDays] = useState("30");
  const [intervalType, setIntervalType] = useState("1"); // "1" (daily), "2", "3", "7" (weekly), "custom"
  const [customInterval, setCustomInterval] = useState("1");
  const [notifyInApp, setNotifyInApp] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [hasExistingAlert, setHasExistingAlert] = useState(false);

  const targetDocId = file?.document_id || file?.id;
  const isVersion = Boolean(
    file?.isVersion ||
    file?.file_type === "version" ||
    (file?.document_id && String(file?.document_id) !== String(file?.id))
  );
  const versionNum = file?.version_number || file?.versionNum || (isVersion ? 1 : 0);

  useEffect(() => {
    if (isOpen && file) {
      fetchAlertSettings();
    }
  }, [isOpen, file]);

  const fetchAlertSettings = async () => {
    if (!file) return;
    setLoading(true);
    try {
      const endpointId = file.document_id || file.id;
      const res = await axiosInstance.get(`/api/documents/${endpointId}/alert`, {
        params: {
          document_id: file.document_id || undefined,
          versionId: file.id || undefined,
          isVersion: isVersion,
        },
      });
      if (res.data && res.data.success && res.data.alert) {
        const alert = res.data.alert;
        if (alert.alert_date) {
          setEnableAlert(true);
          setHasExistingAlert(true);
          // Format alert_date to YYYY-MM-DD
          const dateOnly = new Date(alert.alert_date).toISOString().split("T")[0];
          setAlertDate(dateOnly);
          
          // Map lead days
          const leadDays = alert.alert_lead_days;
          if ([90, 60, 30, 15, 7].includes(leadDays)) {
            setLeadDaysType(String(leadDays));
          } else {
            setLeadDaysType("custom");
            setCustomLeadDays(String(leadDays));
          }

          // Map interval days
          const interval = alert.alert_interval_days;
          if ([1, 2, 3, 7].includes(interval)) {
            setIntervalType(String(interval));
          } else {
            setIntervalType("custom");
            setCustomInterval(String(interval));
          }

          setNotifyInApp(alert.alert_notify_in_app);
          setNotifyEmail(alert.alert_notify_email);
        } else {
          setEnableAlert(false);
          setHasExistingAlert(false);
        }
      }
    } catch (err) {
      console.error("Failed to fetch alert settings:", err);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const handleSave = async () => {
    if (enableAlert && !alertDate) {
      toast.error("Please select an alert date.");
      return;
    }

    const endpointId = file?.document_id || file?.id;
    const payload = {
      alert_date: enableAlert ? alertDate : null,
      alert_lead_days: enableAlert ? (leadDaysType === "custom" ? Number(customLeadDays) : Number(leadDaysType)) : 0,
      alert_interval_days: enableAlert ? (intervalType === "custom" ? Number(customInterval) : Number(intervalType)) : 1,
      alert_notify_in_app: enableAlert ? notifyInApp : true,
      alert_notify_email: enableAlert ? notifyEmail : true,
      document_id: file?.document_id || undefined,
      version_id: isVersion ? file?.id : undefined,
    };

    try {
      const res = await axiosInstance.post(`/api/documents/${endpointId}/alert`, payload, {
        params: {
          document_id: file?.document_id || undefined,
          versionId: file?.id || undefined,
        },
      });
      if (res.data && res.data.success) {
        toast.success(enableAlert ? "Alert configured successfully!" : "Alert disabled successfully!");
        if (onSave) onSave();
        onClose();
      } else {
        toast.error("Failed to configure alert.");
      }
    } catch (err) {
      console.error("Save alert error:", err);
      toast.error("Error updating alert settings.");
    }
  };

  const handleDisable = async () => {
    const endpointId = file?.document_id || file?.id;
    try {
      const res = await axiosInstance.post(
        `/api/documents/${endpointId}/alert`,
        {
          alert_date: null,
          document_id: file?.document_id || undefined,
          version_id: isVersion ? file?.id : undefined,
        },
        {
          params: {
            document_id: file?.document_id || undefined,
            versionId: file?.id || undefined,
          },
        }
      );
      if (res.data && res.data.success) {
        toast.success("Alert disabled successfully!");
        if (onSave) onSave();
        onClose();
      }
    } catch (err) {
      console.error("Disable alert error:", err);
      toast.error("Error disabling alert.");
    }
  };

  return (
    <div style={styles.overlay}>
      <div style={styles.modal}>
        <div style={styles.header}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h3 style={styles.title}>Document Alert Timeline</h3>
            {isVersion && (
              <span style={{
                fontSize: "11px",
                fontWeight: 600,
                color: "#2563EB",
                backgroundColor: "#EFF6FF",
                padding: "2px 8px",
                borderRadius: "12px",
                border: "1px solid #DBEAFE"
              }}>
                {versionNum > 0 ? `Version v${versionNum}` : "Version"}
              </span>
            )}
          </div>
          <span style={styles.docName}>{file?.filename || file?.name || "Document"}</span>
        </div>

        {loading ? (
          <div style={styles.loaderContainer}>
            <div className="spinner"></div>
            <span style={styles.loaderText}>Loading alert settings...</span>
          </div>
        ) : (
          <>
            <div style={styles.formContent}>
              <label style={styles.checkboxLabel}>
                <input 
                  type="checkbox" 
                  checked={enableAlert} 
                  onChange={(e) => setEnableAlert(e.target.checked)} 
                  style={styles.checkbox}
                />
                <span style={styles.checkboxText}>Enable reminders for this document</span>
              </label>

              {enableAlert && (
                <div style={styles.fieldsContainer}>
                  <div style={styles.fieldRow}>
                    <label style={styles.fieldLabel}>Alert Date</label>
                    <input 
                      type="date" 
                      value={alertDate} 
                      onChange={(e) => setAlertDate(e.target.value)} 
                      style={styles.dateInput}
                    />
                  </div>

                  <div style={styles.fieldRow}>
                    <label style={styles.fieldLabel}>Start Reminders</label>
                    <div style={styles.selectWrapper}>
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
                        <option value="custom">Custom days</option>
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
                  </div>

                  <div style={styles.fieldRow}>
                    <label style={styles.fieldLabel}>Frequency</label>
                    <div style={styles.selectWrapper}>
                      <select 
                        value={intervalType} 
                        onChange={(e) => setIntervalType(e.target.value)} 
                        style={styles.select}
                      >
                        <option value="1">Daily</option>
                        <option value="2">Every 2 days</option>
                        <option value="3">Every 3 days</option>
                        <option value="7">Weekly</option>
                        <option value="custom">Custom interval</option>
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
                  </div>

                  <div style={styles.fieldRow}>
                    <label style={styles.fieldLabel}>Channels</label>
                    <div style={styles.checkboxGroup}>
                      <label style={styles.inlineCheckboxLabel}>
                        <input 
                          type="checkbox" 
                          checked={notifyInApp} 
                          onChange={(e) => setNotifyInApp(e.target.checked)}
                          style={styles.inlineCheckbox}
                        /> In-app Notification
                      </label>
                      <label style={styles.inlineCheckboxLabel}>
                        <input 
                          type="checkbox" 
                          checked={notifyEmail} 
                          onChange={(e) => setNotifyEmail(e.target.checked)}
                          style={styles.inlineCheckbox}
                        /> Email Reminder
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div style={styles.actions}>
              {hasExistingAlert && (
                <button style={styles.disableBtn} onClick={handleDisable}>
                  Disable Alert
                </button>
              )}
              <div style={styles.rightActions}>
                <button style={styles.cancelBtn} onClick={onClose}>
                  Cancel
                </button>
                <button style={styles.saveBtn} onClick={handleSave}>
                  Save Alert
                </button>
              </div>
            </div>
          </>
        )}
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
    backgroundColor: "#ffffff",
    padding: "20px",
    borderRadius: "16px",
    width: "100%",
    maxWidth: "440px",
    maxHeight: "90vh",
    overflowY: "auto",
    boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
    border: "1px solid #F1F5F9",
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
  },
  header: {
    marginBottom: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  title: { 
    margin: 0,
    fontSize: "16px", 
    fontWeight: 700, 
    color: "#1E293B",
    fontFamily: "sans-serif",
  },
  docName: {
    fontSize: "12px",
    color: "#64748B",
    fontFamily: "sans-serif",
    wordBreak: "break-all",
  },
  loaderContainer: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "40px 0",
    gap: "12px",
  },
  loaderText: {
    fontSize: "12.5px",
    color: "#64748B",
    fontFamily: "sans-serif",
  },
  formContent: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    marginBottom: "20px",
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
    fontSize: "13px",
    fontWeight: "600",
    color: "#334155",
    fontFamily: "sans-serif",
  },
  fieldsContainer: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    backgroundColor: "#F8FAFC",
    border: "1px solid #E2E8F0",
    borderRadius: "12px",
    padding: "14px",
    marginTop: "4px",
    boxSizing: "border-box",
  },
  fieldRow: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  fieldLabel: {
    fontSize: "11.5px",
    fontWeight: "750",
    color: "#475569",
    fontFamily: "sans-serif",
    textTransform: "uppercase",
    letterSpacing: "0.5px",
  },
  dateInput: {
    padding: "8px 10px",
    fontSize: "13px",
    borderRadius: "8px",
    border: "1px solid #CBD5E1",
    outline: "none",
    fontFamily: "sans-serif",
    width: "100%",
    boxSizing: "border-box",
  },
  selectWrapper: {
    display: "flex",
    gap: "8px",
    width: "100%",
    flexWrap: "wrap",
  },
  select: {
    padding: "8px 10px",
    fontSize: "13px",
    borderRadius: "8px",
    border: "1px solid #CBD5E1",
    outline: "none",
    backgroundColor: "#FFFFFF",
    fontFamily: "sans-serif",
    flexGrow: 1,
    minWidth: "140px",
    boxSizing: "border-box",
  },
  numberInput: {
    padding: "8px 10px",
    fontSize: "13px",
    borderRadius: "8px",
    border: "1px solid #CBD5E1",
    width: "80px",
    outline: "none",
    fontFamily: "sans-serif",
    boxSizing: "border-box",
  },
  checkboxGroup: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    marginTop: "2px",
  },
  inlineCheckboxLabel: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "12.5px",
    color: "#334155",
    cursor: "pointer",
    fontFamily: "sans-serif",
  },
  inlineCheckbox: {
    cursor: "pointer",
  },
  actions: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "10px",
  },
  rightActions: {
    display: "flex",
    gap: "8px",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    flexGrow: 1,
  },
  cancelBtn: {
    backgroundColor: "#F1F5F9",
    color: "#475569",
    border: "none",
    borderRadius: "8px",
    padding: "8px 16px",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "background-color 0.15s ease",
  },
  saveBtn: {
    backgroundColor: "#3B82F6",
    color: "#FFFFFF",
    border: "none",
    borderRadius: "8px",
    padding: "8px 16px",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "background-color 0.15s ease",
  },
  disableBtn: {
    backgroundColor: "#FFFFFF",
    color: "#EF4444",
    border: "1px solid #FCA5A5",
    borderRadius: "8px",
    padding: "8px 12px",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.15s ease",
  },
};

export default AlertConfigModal;

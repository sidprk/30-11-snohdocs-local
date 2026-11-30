import React, { useEffect, useRef, useState } from "react";
import {
  FiClock,
  FiFileText,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
  FiX,
  FiMail,
  FiCheckCircle,
  FiXCircle,
  FiEye,
  FiEyeOff,
  FiChevronDown,
} from "react-icons/fi";
import { SiGoogle, SiMicrosoftoutlook, SiYahoo } from "react-icons/si";

const MailConfigForm = ({ axiosInstance, toast, API_URL, onConfigured }) => {
  const [provider, setProvider] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mailConfigs, setMailConfigs] = useState([]);
  const [tableLoading, setTableLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [showAppPassword, setShowAppPassword] = useState(false);
  const [validationErrors, setValidationErrors] = useState({});
  const [timeTick, setTimeTick] = useState(Date.now());

  const [showLogsDrawer, setShowLogsDrawer] = useState(false);
  const [selectedConfig, setSelectedConfig] = useState(null);
  const [logs, setLogs] = useState([]);
  const [logsSearch, setLogsSearch] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);
  const [logsLoading, setLogsLoading] = useState(false);

  const activeDrawerConfigIdRef = useRef(null);
  const logsEndRef = useRef(null);

  const [form, setForm] = useState({
    email: "",
    imap_host: "",
    imap_port: 993,
    username: "",
    password: "",
  });

  const providers = [
    { value: "", label: "Select Provider", host: "", port: 993 },
    { value: "gmail", label: "Gmail", host: "imap.gmail.com", port: 993 },
    { value: "outlook", label: "Outlook", host: "outlook.office365.com", port: 993 },
    { value: "yahoo", label: "Yahoo", host: "imap.mail.yahoo.com", port: 993 },
    { value: "custom", label: "Custom IMAP", host: "", port: 993 },
  ];

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeTick(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const validateEmailDomain = (email, selectedProvider) => {
    if (!email || !selectedProvider) return true;

    const domainMap = {
      gmail: ["gmail.com"],
      outlook: ["outlook.com", "hotmail.com", "live.com", "office365.com"],
      yahoo: ["yahoo.com", "yahoo.in", "ymail.com", "rocketmail.com"],
    };

    if (!domainMap[selectedProvider]) return true;

    const emailDomain = email.split("@")[1]?.toLowerCase();
    return domainMap[selectedProvider].some((domain) => emailDomain === domain);
  };

  const validateForm = () => {
    const errors = {};

    if (!provider) errors.provider = "Please select a provider";
    if (!form.email.trim()) errors.email = "Email is required";
    if (!form.username.trim()) errors.username = "Username is required";
    if (!form.password.trim()) errors.password = "App Password is required";

    if (form.email && !/\S+@\S+\.\S+/.test(form.email)) {
      errors.email = "Please enter a valid email address";
    }

    if (provider && ["gmail", "outlook", "yahoo"].includes(provider) && form.email) {
      if (!validateEmailDomain(form.email, provider)) {
        errors.email = `For ${provider}, please use a valid ${provider} domain email`;
      }
    }

    if (provider === "custom" && !form.imap_host.trim()) {
      errors.imap_host = "IMAP Host is required for custom provider";
    }

    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const fetchMailConfigs = async () => {
    setTableLoading(true);
    try {
      const res = await axiosInstance.get("/api/mailConfigs/list");
      if (res.data.success) {
        setMailConfigs(res.data.data || []);
      }
    } catch (err) {
      console.error("Fetch mail configs error", err);
    } finally {
      setTableLoading(false);
    }
  };

  useEffect(() => {
    fetchMailConfigs();
  }, []);

  useEffect(() => {
    let eventSource;
    let reconnectTimer;

    const connectSSE = () => {
      const currentToken = localStorage.getItem("token");

      eventSource = new EventSource(`${API_URL}/api/realtime/mail-status?token=${currentToken}`);

      eventSource.onerror = (err) => {
        console.error("SSE connection error", err);
        eventSource.close();
        reconnectTimer = setTimeout(connectSSE, 5000);
      };

      eventSource.addEventListener("mail_status", (event) => {
        const data = JSON.parse(event.data);

        setMailConfigs((prev) =>
          prev.map((m) =>
            Number(m.id) === Number(data.mailConfigId)
              ? {
                ...m,
                sync_status: data.status,
                last_sync: data.lastSync || m.last_sync,
              }
              : m
          )
        );
      });

      eventSource.addEventListener("mail_log", (event) => {
        const data = JSON.parse(event.data);
        if (activeDrawerConfigIdRef.current === Number(data.mailConfigId)) {
          setLogs((prev) => [...prev, data]);
        }
      });
    };

    connectSSE();

    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (eventSource) eventSource.close();
    };
  }, [API_URL]);

  const fetchLogs = async (configId) => {
    setLogsLoading(true);
    try {
      const res = await axiosInstance.get(`/api/mailConfigs/logs/${configId}`);
      if (res.data.success) {
        setLogs(res.data.logs || []);
      }
    } catch (err) {
      console.error("Failed to fetch logs:", err);
    } finally {
      setLogsLoading(false);
    }
  };

  const openLogsDrawer = (config) => {
    setSelectedConfig(config);
    activeDrawerConfigIdRef.current = Number(config.id);
    setLogs([]);
    setLogsSearch("");
    setShowLogsDrawer(true);
    fetchLogs(config.id);
  };

  const closeLogsDrawer = () => {
    setShowLogsDrawer(false);
    setSelectedConfig(null);
    activeDrawerConfigIdRef.current = null;
    setLogs([]);
  };

  useEffect(() => {
    if (autoScroll && logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, autoScroll, showLogsDrawer]);

  const getTimeAgo = (dateString) => {
    if (!dateString) return "-";

    const date = new Date(dateString);
    const now = new Date(timeTick);
    const seconds = Math.floor((now - date) / 1000);

    if (seconds < 60) return "Just now";
    if (seconds < 120) return "1 min ago";

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} mins ago`;

    const hours = Math.floor(minutes / 60);
    if (hours === 1) return "1 hr ago";
    if (hours < 24) return `${hours} hrs ago`;

    const days = Math.floor(hours / 24);
    if (days === 1) return "1 day ago";
    if (days < 30) return `${days} days ago`;

    const months = Math.floor(days / 30);
    if (months === 1) return "1 mo ago";
    if (months < 12) return `${months} mos ago`;

    const years = Math.floor(days / 365);
    if (years === 1) return "1 yr ago";
    return `${years} yrs ago`;
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Are you sure you want to delete this configuration?")) return;
    try {
      await axiosInstance.delete(`/api/mailConfigs/delete/${id}`);
      fetchMailConfigs();
    } catch (err) {
      console.error("Delete error", err);
      alert("Failed to delete configuration");
    }
  };

  const handleStatusToggle = async (id, currentStatus) => {
    const newStatus = currentStatus === "active" ? "inactive" : "active";

    setMailConfigs((prev) =>
      prev.map((m) => {
        if (Number(m.id) === Number(id)) {
          if (newStatus === "active") {
            return { ...m, status: "active", sync_status: "processing" };
          }
          return { ...m, status: "inactive", sync_status: "pending" };
        }
        if (newStatus === "active") {
          return { ...m, status: "inactive", sync_status: "pending" };
        }
        return m;
      })
    );

    try {
      await axiosInstance.post(`/api/mailConfigs/activate/${id}`, { status: newStatus });
    } catch (err) {
      console.error("Toggle status error", err);
      fetchMailConfigs();
    }
  };

  const handleProviderChange = (e) => {
    const value = e.target.value;
    setProvider(value);

    const selected = providers.find((p) => p.value === value);
    if (selected) {
      setForm((prev) => ({
        ...prev,
        imap_host: selected.host,
        imap_port: selected.port,
      }));
    }

    if (validationErrors.provider) {
      setValidationErrors((prev) => ({ ...prev, provider: "" }));
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setError("");

    if (validationErrors[name]) {
      setValidationErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  const configureMail = async () => {
    if (!validateForm()) return;

    setLoading(true);
    setError("");

    try {
      const payload = {
        provider,
        ...form,
        imap_port: Number(form.imap_port),
      };

      const res = await axiosInstance.post("/api/mailConfigs/save-config", payload);
      if (res.data.success) {
        if (res.data.warning) {
          if (toast && typeof toast.warn === "function") {
            toast.warn(res.data.message, { autoClose: 6000 });
          } else {
            alert(res.data.message);
          }
        } else {
          if (toast && typeof toast.success === "function") {
            toast.success(res.data.message || "Mail configuration saved successfully.");
          }
        }
        setForm({
          email: "",
          imap_host: "",
          imap_port: 993,
          username: "",
          password: "",
        });
        setProvider("");
        setValidationErrors({});
        setShowModal(false);
        fetchMailConfigs();
        if (typeof onConfigured === "function") onConfigured();
      }
    } catch (err) {
      const errMsg = err?.response?.data?.message || "Failed to connect. Check your details.";
      setError(errMsg);
      if (toast && typeof toast.error === "function") {
        toast.error(errMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  const openModal = () => {
    setShowModal(true);
    setError("");
    setValidationErrors({});
  };

  const closeModal = () => {
    setShowModal(false);
    setForm({
      email: "",
      imap_host: "",
      imap_port: 993,
      username: "",
      password: "",
    });
    setProvider("");
    setError("");
    setValidationErrors({});
  };

  const StatusChip = ({ status }) => {
    const normalized = String(status || "pending").toLowerCase();
    if (normalized === "completed") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10.5px] sm:text-[11px] font-bold text-emerald-600">
          <FiCheckCircle className="text-[11px] sm:text-[12px]" />
          Completed
        </span>
      );
    }
    if (normalized === "processing") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-[#fff8f2] px-2.5 py-0.5 text-[10.5px] sm:text-[11px] font-bold text-[#e65100]">
          <FiClock className="text-[11px] sm:text-[12px]" />
          Processing
        </span>
      );
    }
    if (normalized === "failed") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10.5px] sm:text-[11px] font-bold text-rose-600">
          <FiXCircle className="text-[11px] sm:text-[12px]" />
          Failed
        </span>
      );
    }
    // Default: pending
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10.5px] sm:text-[11px] font-bold text-indigo-600">
        <FiClock className="text-[11px] sm:text-[12px]" />
        Pending
      </span>
    );
  };

  const ProviderBadge = ({ providerName }) => {
    const prov = String(providerName || "custom").toLowerCase();
    if (prov === "gmail") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#fff1f2] px-2 py-0.5 text-[10.5px] sm:text-[11px] font-bold text-[#f43f5e] border border-[#fecdd3] shadow-2xs select-none">
          <SiGoogle className="text-[11px] text-[#f43f5e]" />
          Gmail
        </span>
      );
    } else if (prov === "outlook") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#eff6ff] px-2 py-0.5 text-[10.5px] sm:text-[11px] font-bold text-[#3b82f6] border border-[#dbeafe] shadow-2xs select-none">
          <SiMicrosoftoutlook className="text-[11px] text-[#3b82f6]" />
          Outlook
        </span>
      );
    } else if (prov === "yahoo") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#faf5ff] px-2 py-0.5 text-[10.5px] sm:text-[11px] font-bold text-[#a855f7] border border-[#f3e8ff] shadow-2xs select-none">
          <SiYahoo className="text-[11px] text-[#a855f7]" />
          Yahoo
        </span>
      );
    } else {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f1f5f9] px-2 py-0.5 text-[10.5px] sm:text-[11px] font-bold text-[#64748b] border border-[#e2e8f0] shadow-2xs select-none">
          <FiMail className="text-[11px] text-[#64748b]" />
          {providerName ? providerName.charAt(0).toUpperCase() + providerName.slice(1) : "Custom"}
        </span>
      );
    }
  };

  const filteredLogs = logs.filter((log) => {
    if (!logsSearch) return true;
    const query = logsSearch.toLowerCase();
    return (
      log.message?.toLowerCase().includes(query) || log.type?.toLowerCase().includes(query)
    );
  });

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto p-3 sm:p-5 md:p-6 bg-[#f8fafc] font-sans box-border pb-16 sm:pb-8">
      {/* Modal: Add Email Configuration */}
      {showModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 backdrop-blur-xs px-3 sm:px-4 animate-in fade-in duration-150">
          <div
            className="w-full max-w-[420px] max-h-[92vh] flex flex-col rounded-2xl sm:rounded-[24px] bg-white shadow-2xl p-4 sm:p-6 relative overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Area */}
            <div className="mb-4 sm:mb-5 pr-6 shrink-0">
              <h3 className="text-base sm:text-lg md:text-[20px] font-extrabold text-[#0f172a] leading-tight m-0">
                Connect Email (IMAP)
              </h3>
              <p className="text-xs sm:text-[12px] text-gray-400 font-medium mt-1">
                Integrate your system with secure IMAP settings.
              </p>
              <button
                type="button"
                className="absolute top-4 sm:top-6 right-4 sm:right-6 text-gray-400 hover:text-gray-600 transition cursor-pointer border-none bg-transparent p-1"
                onClick={closeModal}
              >
                <FiX className="text-[18px]" />
              </button>
            </div>

            {/* Form Fields Container */}
            <div className="flex-1 overflow-y-auto pr-0.5 space-y-3.5 sm:space-y-4">
              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10.5px] sm:text-[11px] font-bold text-gray-900 uppercase tracking-wide">
                  Provider <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <select
                    value={provider}
                    onChange={handleProviderChange}
                    className={`h-[40px] sm:h-[44px] w-full rounded-xl sm:rounded-[14px] border bg-[#f8fafc] pl-3.5 sm:pl-4 pr-10 text-xs sm:text-[12.5px] text-[#0f172a] outline-none transition focus:border-[#2563eb] cursor-pointer appearance-none box-border ${
                      validationErrors.provider ? "border-rose-400" : "border-gray-200"
                    }`}
                  >
                    {providers.map((p) => (
                      <option key={p.value} value={p.value} disabled={p.value === ""}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <FiChevronDown className="pointer-events-none absolute right-3.5 sm:right-4 top-1/2 -translate-y-1/2 text-gray-400 text-[14px]" />
                </div>
                {validationErrors.provider && (
                  <p className="mt-1 text-[10px] text-rose-500">{validationErrors.provider}</p>
                )}
              </div>

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10.5px] sm:text-[11px] font-bold text-gray-900 uppercase tracking-wide">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  name="email"
                  value={form.email}
                  onChange={handleChange}
                  placeholder="example@gmail.com"
                  className={`h-[40px] sm:h-[44px] w-full rounded-xl sm:rounded-[14px] border bg-[#f8fafc] px-3.5 sm:px-4 text-xs sm:text-[12.5px] text-[#0f172a] outline-none transition focus:border-[#2563eb] box-border ${
                    validationErrors.email ? "border-rose-400" : "border-gray-200"
                  }`}
                />
                {validationErrors.email ? (
                  <p className="mt-1 text-[10px] text-rose-500">{validationErrors.email}</p>
                ) : (
                  provider &&
                  ["gmail", "outlook", "yahoo"].includes(provider) && (
                    <p className="mt-1 text-[10px] text-[#7b8798]">Must be a {provider} domain email</p>
                  )
                )}
              </div>

              {provider === "custom" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="mb-1 sm:mb-1.5 block text-[10.5px] sm:text-[11px] font-bold text-gray-900 uppercase tracking-wide">
                      IMAP Host <span className="text-red-500">*</span>
                    </label>
                    <input
                      name="imap_host"
                      placeholder="imap.yourdomain.com"
                      value={form.imap_host}
                      onChange={handleChange}
                      className={`h-[40px] sm:h-[44px] w-full rounded-xl sm:rounded-[14px] border bg-[#f8fafc] px-3.5 sm:px-4 text-xs sm:text-[12.5px] text-[#0f172a] outline-none transition focus:border-[#2563eb] box-border ${
                        validationErrors.imap_host ? "border-rose-400" : "border-gray-200"
                      }`}
                    />
                    {validationErrors.imap_host && (
                      <p className="mt-1 text-[10px] text-rose-500">{validationErrors.imap_host}</p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 sm:mb-1.5 block text-[10.5px] sm:text-[11px] font-bold text-gray-900 uppercase tracking-wide">
                      Port
                    </label>
                    <input
                      name="imap_port"
                      type="number"
                      placeholder="Port"
                      value={form.imap_port}
                      onChange={handleChange}
                      className="h-[40px] sm:h-[44px] w-full rounded-xl sm:rounded-[14px] border border-gray-200 bg-[#f8fafc] px-3.5 sm:px-4 text-xs sm:text-[12.5px] text-[#0f172a] outline-none transition focus:border-[#2563eb] box-border"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10.5px] sm:text-[11px] font-bold text-gray-900 uppercase tracking-wide">
                  Username <span className="text-red-500">*</span>
                </label>
                <input
                  name="username"
                  placeholder="Enter username"
                  value={form.username}
                  onChange={handleChange}
                  className={`h-[40px] sm:h-[44px] w-full rounded-xl sm:rounded-[14px] border bg-[#f8fafc] px-3.5 sm:px-4 text-xs sm:text-[12.5px] text-[#0f172a] outline-none transition focus:border-[#2563eb] box-border ${
                    validationErrors.username ? "border-rose-400" : "border-gray-200"
                  }`}
                />
                {validationErrors.username && (
                  <p className="mt-1 text-[10px] text-rose-500">{validationErrors.username}</p>
                )}
              </div>

              <div>
                <label className="mb-1 sm:mb-1.5 block text-[10.5px] sm:text-[11px] font-bold text-gray-900 uppercase tracking-wide">
                  App Password <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showAppPassword ? "text" : "password"}
                    name="password"
                    placeholder="Enter app password"
                    value={form.password}
                    onChange={handleChange}
                    className={`h-[40px] sm:h-[44px] w-full rounded-xl sm:rounded-[14px] border bg-[#f8fafc] pl-3.5 sm:pl-4 pr-10 text-xs sm:text-[12.5px] text-[#0f172a] outline-none transition focus:border-[#2563eb] box-border ${
                      validationErrors.password ? "border-rose-400" : "border-gray-200"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAppPassword((prev) => !prev)}
                    className="absolute right-3.5 sm:right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition cursor-pointer bg-transparent border-none p-1"
                  >
                    {showAppPassword ? <FiEyeOff size={15} /> : <FiEye size={15} />}
                  </button>
                </div>
                {validationErrors.password && (
                  <p className="mt-1 text-[10px] text-rose-500">{validationErrors.password}</p>
                )}
              </div>

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-[#e11d48]">
                  {error}
                </div>
              )}
            </div>

            {/* Submit Button */}
            <div className="mt-4 pt-3 border-t border-gray-100 shrink-0">
              <button
                type="button"
                disabled={loading}
                onClick={configureMail}
                className="inline-flex h-[42px] sm:h-[46px] w-full items-center justify-center rounded-xl sm:rounded-[14px] bg-[#2563eb] hover:bg-[#1d4ed8] px-4 text-xs sm:text-[13px] font-bold text-white transition disabled:cursor-not-allowed disabled:bg-[#9fbde7] shadow-xs select-none border-none cursor-pointer active:scale-95"
              >
                {loading ? "Connecting..." : "Connect Email"}
              </button>
            </div>
          </div>
          <div className="fixed inset-0 -z-10" onClick={closeModal} />
        </div>
      )}

      {/* Main Container */}
      <div className="mx-auto w-full max-w-[1240px]">
        {/* Page Header */}
        <div className="mb-4 sm:mb-6 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-[15px] sm:text-base md:text-[18px] font-bold tracking-tight text-gray-900 leading-tight m-0 truncate">
              Mail Configurations
            </h1>
            <button
              type="button"
              onClick={openModal}
              className="inline-flex h-[32px] sm:h-[36px] items-center justify-center gap-1.5 rounded-xl bg-[#277eff] px-3 sm:px-4 text-xs sm:text-[12px] font-bold text-white shadow-xs hover:bg-[#1d4ed8] transition duration-200 cursor-pointer border-none shrink-0 active:scale-95"
            >
              <FiPlus className="text-[12px]" />
              <span className="hidden xs:inline sm:inline">Add Email Account</span>
              <span className="inline xs:hidden sm:hidden">Add</span>
            </button>
          </div>
          <p className="mt-1 text-xs sm:text-[12px] text-gray-400 font-medium">
            Manage and configure your email accounts for system notifications and sync.
          </p>
        </div>

        {/* Card: Configured Mail Accounts */}
        <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-[0_4px_20px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 sm:px-6 py-3.5 sm:py-4 gap-2">
            <h2 className="text-sm sm:text-[15px] font-bold text-gray-900 leading-none m-0">Configured Mail Accounts</h2>
            <span className="inline-flex rounded-full bg-[#f8fafc] px-2.5 sm:px-3 py-0.5 sm:py-1 text-[10px] sm:text-[11px] font-semibold text-gray-500 shrink-0">
              {mailConfigs.length} Active {mailConfigs.length === 1 ? 'Integration' : 'Integrations'}
            </span>
          </div>

          {tableLoading ? (
            <div className="px-6 py-12 text-center text-xs sm:text-[12px] text-gray-400">Loading configurations...</div>
          ) : mailConfigs.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs sm:text-[12px] text-gray-400">No mail accounts configured yet.</div>
          ) : (
            <>
              {/* Desktop Table View (>= lg) */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full border-separate border-spacing-0">
                  <thead>
                    <tr>
                      <th className="border-b border-gray-100 px-6 py-4 text-left text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a] w-[26%]">
                        Email
                      </th>
                      <th className="border-b border-gray-100 px-6 py-4 text-left text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a] w-[12%]">
                        Username
                      </th>
                      <th className="border-b border-gray-100 px-6 py-4 text-left text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a] w-[10%]">
                        Provider
                      </th>
                      <th className="border-b border-gray-100 px-6 py-4 text-left text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a] w-[10%]">
                        Status
                      </th>
                      <th className="border-b border-gray-100 px-6 py-4 text-left text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a] w-[12%]">
                        <div className="leading-tight text-[10px] text-[#9a9a9a]">
                          SYNC<br />STATUS
                        </div>
                      </th>
                      <th className="border-b border-gray-100 px-6 py-4 text-left text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a] w-[12%]">
                        Last Sync
                      </th>
                      <th className="border-b border-gray-100 px-6 py-4 text-right text-[10px] font-bold uppercase tracking-wider text-[#9a9a9a] w-[18%]">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {mailConfigs.map((m) => (
                      <tr key={m.id} className="hover:bg-gray-50/50 transition duration-150">
                        <td className="border-b border-gray-100 px-6 py-4 w-[26%]">
                          <div className="flex items-center gap-3">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-gray-400 shrink-0">
                              <FiMail className="text-[13px]" />
                            </div>
                            <span className="text-[13px] font-semibold text-gray-900">{m.email}</span>
                          </div>
                        </td>
                        <td className="border-b border-gray-100 px-6 py-4 text-[13px] font-medium text-gray-400 w-[12%]">
                          {m.username || m.email.split("@")[0]}
                        </td>
                        <td className="border-b border-gray-100 px-6 py-4 w-[10%]">
                          <ProviderBadge providerName={m.provider} />
                        </td>
                        <td className="border-b border-gray-100 px-6 py-4 w-[10%]">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleStatusToggle(m.id, m.status || "inactive")}
                              className={`relative h-[22px] w-[38px] rounded-full transition-colors duration-200 outline-none cursor-pointer shrink-0 border-none ${
                                m.status === "active" ? "bg-[#2563eb]" : "bg-[#cbd5e1]"
                              }`}
                            >
                              <span
                                className={`absolute top-[3px] left-[3px] h-4 w-4 rounded-full bg-white transition-transform duration-200 shadow-[0_1px_3px_rgba(0,0,0,0.1)] ${
                                  m.status === "active" ? "translate-x-[16px]" : "translate-x-0"
                                }`}
                              />
                            </button>
                            <span
                              className={`text-[12px] font-bold transition-colors duration-150 ${
                                m.status === "active" ? "text-gray-900" : "text-gray-400"
                              }`}
                            >
                              {m.status === "active" ? "Active" : "Inactive"}
                            </span>
                          </div>
                        </td>
                        <td className="border-b border-gray-100 px-6 py-4 w-[12%]">
                          <StatusChip status={m.sync_status || "pending"} />
                        </td>
                        <td className="border-b border-gray-100 px-6 py-4 w-[12%]">
                          <div className="text-[12px] font-medium text-gray-400 whitespace-nowrap">
                            {m.last_sync ? getTimeAgo(m.last_sync) : "Never"}
                          </div>
                        </td>
                        <td className="border-b border-gray-100 px-6 py-4 text-right w-[18%]">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => openLogsDrawer(m)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-blue-100 bg-[#f4f9ff] px-4 text-[11px] font-semibold text-[#1a73e8] hover:bg-[#e8f2ff] transition cursor-pointer whitespace-nowrap active:scale-95"
                            >
                              <FiFileText className="text-[12px]" />
                              View Logs
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(m.id)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-100 bg-[#fff5f5] px-4 text-[11px] font-semibold text-[#dc2626] hover:bg-[#ffebeb] transition cursor-pointer whitespace-nowrap active:scale-95"
                            >
                              <FiTrash2 className="text-[12px]" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile & Tablet Card List View (< lg) */}
              <div className="block lg:hidden divide-y divide-gray-100">
                {mailConfigs.map((m) => (
                  <div key={m.id} className="p-3.5 sm:p-5 flex flex-col gap-2.5 sm:gap-3 hover:bg-slate-50/50 transition">
                    {/* Line 1: Email info on Left, Status Toggle on Right (Amne Samne) */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-gray-400 shrink-0">
                          <FiMail className="text-[13px] sm:text-[14px]" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs sm:text-[13.5px] font-semibold text-gray-900 block truncate leading-tight">
                            {m.email}
                          </span>
                          <span className="text-[10.5px] sm:text-[11px] text-gray-400 font-medium block truncate mt-0.5">
                            User: {m.username || m.email.split("@")[0]}
                          </span>
                        </div>
                      </div>

                      {/* Toggle on Right (Amne Samne) */}
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleStatusToggle(m.id, m.status || "inactive")}
                          className={`relative h-[20px] sm:h-[22px] w-[36px] sm:w-[38px] rounded-full transition-colors duration-200 outline-none cursor-pointer shrink-0 border-none ${
                            m.status === "active" ? "bg-[#2563eb]" : "bg-[#cbd5e1]"
                          }`}
                        >
                          <span
                            className={`absolute top-[2px] sm:top-[3px] left-[2px] sm:left-[3px] h-4 w-4 rounded-full bg-white transition-transform duration-200 shadow-xs ${
                              m.status === "active" ? "translate-x-[16px]" : "translate-x-0"
                            }`}
                          />
                        </button>
                        <span className={`text-[11px] sm:text-[12px] font-bold ${m.status === "active" ? "text-gray-900" : "text-gray-400"}`}>
                          {m.status === "active" ? "Active" : "Inactive"}
                        </span>
                      </div>
                    </div>

                    {/* Line 2: Provider & Sync Status on Left, Actions (Logs, Delete) on Right */}
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 flex-wrap">
                      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        <ProviderBadge providerName={m.provider} />
                        <StatusChip status={m.sync_status || "pending"} />
                      </div>

                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openLogsDrawer(m)}
                          className="inline-flex h-[28px] sm:h-[30px] items-center gap-1 sm:gap-1.5 rounded-full border border-blue-100 bg-[#f4f9ff] px-2.5 sm:px-3.5 text-[10.5px] sm:text-[11px] font-semibold text-[#1a73e8] hover:bg-[#e8f2ff] transition cursor-pointer active:scale-95"
                        >
                          <FiFileText className="text-[11px] sm:text-[12px]" />
                          Logs
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(m.id)}
                          className="inline-flex h-[28px] sm:h-[30px] items-center gap-1 sm:gap-1.5 rounded-full border border-red-100 bg-[#fff5f5] px-2.5 sm:px-3.5 text-[10.5px] sm:text-[11px] font-semibold text-[#dc2626] hover:bg-[#ffebeb] transition cursor-pointer active:scale-95"
                        >
                          <FiTrash2 className="text-[11px] sm:text-[12px]" />
                          Delete
                        </button>
                      </div>
                    </div>

                    {/* Line 3: Prominent Last Sync Indicator */}
                    <div className="flex items-center justify-between text-[10.5px] sm:text-[11px] text-gray-500 bg-slate-50/80 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-100">
                      <span className="flex items-center gap-1">
                        <FiClock className="text-gray-400 text-[10px]" />
                        Last Sync: <strong className="text-gray-700 font-semibold">{m.last_sync ? getTimeAgo(m.last_sync) : "Never synced"}</strong>
                      </span>
                      <span className="text-[9.5px] text-gray-400 uppercase tracking-wider font-semibold">IMAP :993</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Terminal Console Logs Drawer */}
      {showLogsDrawer && (
        <div className="fixed inset-0 z-[1050] bg-slate-900/40 backdrop-blur-xs flex justify-end animate-in fade-in duration-150" onClick={closeLogsDrawer}>
          <div
            className="w-full sm:w-[440px] max-w-full sm:max-w-[94vw] h-full border-l border-slate-700 bg-[#020617] shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-slate-700 bg-slate-800 px-3 sm:px-4 py-2.5 shrink-0">
              <div className="flex min-w-0 items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <h3 className="truncate text-xs font-semibold text-slate-100 m-0">
                  Terminal Console - {selectedConfig?.email}
                </h3>
              </div>
              <button
                type="button"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-700 hover:text-slate-100 border-none bg-transparent cursor-pointer"
                onClick={closeLogsDrawer}
              >
                <FiX className="text-[13px]" />
              </button>
            </div>

            {/* Filter Bar in Drawer */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2 shrink-0">
              <div className="relative flex-1">
                <FiSearch className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-500" />
                <input
                  type="text"
                  placeholder="Filter logs..."
                  value={logsSearch}
                  onChange={(e) => setLogsSearch(e.target.value)}
                  className="h-7 w-full rounded-md border border-slate-700 bg-slate-800 pl-7 pr-7 text-[11px] text-slate-100 outline-none focus:border-sky-400 box-border"
                />
                {logsSearch && (
                  <button
                    type="button"
                    onClick={() => setLogsSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[12px] text-slate-400 hover:text-slate-200 border-none bg-transparent cursor-pointer"
                  >
                    <FiX />
                  </button>
                )}
              </div>

              <label className="inline-flex items-center gap-1 text-[10px] text-slate-400 select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(e) => setAutoScroll(e.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer"
                />
                Auto
              </label>

              <button
                type="button"
                className="inline-flex h-7 items-center rounded-md border border-rose-600/60 px-2 text-[10px] font-semibold text-rose-300 transition hover:bg-rose-500/10 cursor-pointer bg-transparent"
                onClick={() => setLogs([])}
              >
                Clear
              </button>
            </div>

            {/* Terminal Body */}
            <div className="flex-1 overflow-y-auto px-3 py-3 font-mono text-[11px] leading-5 text-slate-200">
              {logsLoading ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-500 py-12">
                  <FiRefreshCw className="animate-spin text-[15px]" />
                  <span className="text-[11px]">Retrieving log history...</span>
                </div>
              ) : filteredLogs.length === 0 ? (
                <div className="mt-8 rounded-md border border-dashed border-slate-700 px-3 py-6 text-center text-[11px] text-slate-500">
                  No log events recorded yet.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredLogs.map((log, index) => {
                    const dateStr = log.timestamp
                      ? new Date(log.timestamp).toLocaleTimeString()
                      : new Date().toLocaleTimeString();
                    const type = String(log.type || "info").toLowerCase();

                    const badgeClass =
                      type === "success"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : type === "warning"
                          ? "bg-amber-500/15 text-amber-300"
                          : type === "error"
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-sky-500/15 text-sky-300";

                    const messageClass =
                      type === "success"
                        ? "text-emerald-300"
                        : type === "warning"
                          ? "text-amber-300"
                          : type === "error"
                            ? "text-rose-300"
                            : "text-slate-200";

                    return (
                      <div key={index} className="flex items-start gap-1.5 break-all">
                        <span className="shrink-0 text-[10px] text-slate-500">[{dateStr}]</span>
                        <span className={`shrink-0 rounded px-1 py-[1px] text-[9px] font-bold uppercase ${badgeClass}`}>
                          {type}
                        </span>
                        <span className={`whitespace-pre-wrap ${messageClass}`}>{log.message}</span>
                      </div>
                    );
                  })}
                  <div ref={logsEndRef} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MailConfigForm;

import React, { useEffect, useState, useMemo } from "react";
import {
  Search,
  Download,
  Info,
  X,
  RefreshCw,
  Mail,
  Users,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Shield,
  Copy,
  Check,
  User,
  Layers,
  FileText,
  Globe,
} from "lucide-react";

const SystemAudit = ({ axiosInstance, toast }) => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [moduleFilter, setModuleFilter] = useState("All");
  const [actionFilter, setActionFilter] = useState("All");
  const [timeFilter, setTimeFilter] = useState("All");
  const [selectedLog, setSelectedLog] = useState(null);
  const [copied, setCopied] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setSelectedLog(null);
      }
    };
    if (selectedLog) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedLog]);

  const handleCopyDetails = (log) => {
    if (!log) return;
    try {
      navigator.clipboard.writeText(JSON.stringify(log, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      if (toast?.success) toast.success("Audit log details copied to clipboard");
    } catch (e) {
      if (toast?.error) toast.error("Failed to copy details");
    }
  };

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const response = await axiosInstance.get("/api/documents/system-audit-logs");
      if (response.data && response.data.success) {
        setLogs(response.data.logs || []);
      } else {
        toast.error("Failed to load audit logs");
      }
    } catch (err) {
      console.error("Error fetching system audit logs:", err);
      toast.error(err.response?.data?.message || "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const formatModule = (mod) => {
    return String(mod || "").toUpperCase();
  };

  const formatAction = (act, description, module) => {
    const rawAction = String(act || "").toUpperCase();
    if (
      rawAction === "CREATE" &&
      String(module || "").toUpperCase() === "DOCUMENT" &&
      description &&
      description.toLowerCase().includes("upload")
    ) {
      return "UPLOAD";
    }
    return rawAction;
  };

  const getModuleBadgeColor = (mod) => {
    switch (String(mod).toUpperCase()) {
      case "DOCUMENT":
        return "bg-blue-50 text-blue-700 border-blue-100";
      case "FOLDER":
        return "bg-amber-50 text-amber-700 border-amber-100";
      case "TEMPLATE":
        return "bg-cyan-50 text-cyan-700 border-cyan-100";
      case "USER":
        return "bg-purple-50 text-purple-700 border-purple-100";
      case "ROLE":
        return "bg-pink-50 text-pink-700 border-pink-100";
      case "SYSTEM":
        return "bg-red-50 text-red-700 border-red-100";
      case "SECURITY":
        return "bg-red-100 text-red-800 border-red-200 font-bold";
      case "EMAIL":
        return "bg-emerald-50 text-emerald-700 border-emerald-100";
      case "APPROVAL":
        return "bg-violet-50 text-violet-700 border-violet-100 font-medium";
      default:
        return "bg-gray-50 text-gray-700 border-gray-100";
    }
  };

  const getActionBadgeColor = (act) => {
    switch (String(act).toUpperCase()) {
      case "CREATE":
        return "bg-emerald-50 text-emerald-700 border-emerald-100";
      case "UPLOAD":
        return "bg-blue-50 text-blue-700 border-blue-100";
      case "USE":
        return "bg-cyan-50 text-cyan-700 border-cyan-100";
      case "VIEW":
        return "bg-sky-50 text-sky-700 border-sky-100";
      case "UPDATE":
        return "bg-amber-50 text-amber-700 border-amber-100";
      case "DELETE":
        return "bg-rose-50 text-rose-700 border-rose-100";
      case "SHARE":
        return "bg-indigo-50 text-indigo-700 border-indigo-100";
      case "APPROVE":
      case "APPROVED":
        return "bg-emerald-50 text-emerald-700 border-emerald-100 font-medium";
      case "REJECT":
      case "REJECTED":
        return "bg-rose-50 text-rose-700 border-rose-100 font-medium";
      case "DOWNLOAD":
        return "bg-emerald-50 text-emerald-800 border-emerald-200";
      case "RAPID_DOWNLOAD_ALERT":
      case "BULK_DOWNLOAD_ALERT":
      case "SUSPICIOUS_DOWNLOAD":
        return "bg-red-100 text-red-800 border-red-300 font-bold";
      default:
        return "bg-gray-50 text-gray-700 border-gray-100";
    }
  };

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      const actorName = log.actor_name || "";
      const actorEmail = log.actor_email || "";
      const targetName = log.target_user_name || "";
      const desc = log.description || "";
      const ip = log.ip_address || "";
      const newVal = typeof log.new_value === "string" ? log.new_value : JSON.stringify(log.new_value || "");
      const query = searchQuery.toLowerCase();

      const matchesSearch =
        actorName.toLowerCase().includes(query) ||
        actorEmail.toLowerCase().includes(query) ||
        targetName.toLowerCase().includes(query) ||
        desc.toLowerCase().includes(query) ||
        newVal.toLowerCase().includes(query) ||
        ip.toLowerCase().includes(query);

      if (!matchesSearch) return false;

      // 2. Module filter
      if (moduleFilter !== "All") {
        if (formatModule(log.module) !== moduleFilter) return false;
      }

      // 3. Action filter
      if (actionFilter !== "All") {
        if (formatAction(log.action, log.description, log.module) !== actionFilter) return false;
      }

      // 4. Time filter
      if (timeFilter !== "All") {
        const logDate = new Date(log.created_at);
        const now = new Date();
        if (timeFilter === "Today") {
          const isToday =
            logDate.getDate() === now.getDate() &&
            logDate.getMonth() === now.getMonth() &&
            logDate.getFullYear() === now.getFullYear();
          if (!isToday) return false;
        } else if (timeFilter === "7Days") {
          const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          if (logDate < sevenDaysAgo) return false;
        } else if (timeFilter === "30Days") {
          const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          if (logDate < thirtyDaysAgo) return false;
        }
      }

      return true;
    });
  }, [logs, searchQuery, moduleFilter, actionFilter, timeFilter]);

  // Pagination for logs
  const totalPages = Math.ceil(filteredLogs.length / rowsPerPage) || 1;
  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * rowsPerPage;
    return filteredLogs.slice(start, start + rowsPerPage);
  }, [filteredLogs, currentPage, rowsPerPage]);

  const exportToCSV = () => {
    const headers = [
      "ID",
      "Actor Name",
      "Actor Email",
      "Module",
      "Action",
      "Description",
      "Target Entity Type",
      "Target Entity ID",
      "Target User",
      "IP Address",
      "Timestamp",
    ];

    const rows = filteredLogs.map((log) => [
      log.id,
      log.actor_name || "System",
      log.actor_email || "-",
      log.module || "-",
      log.action || "-",
      log.description || "-",
      log.entity_type || "-",
      log.entity_id || "-",
      log.target_user_name || "-",
      log.ip_address || "-",
      new Date(log.created_at).toISOString(),
    ]);

    const csvContent = [
      headers.join(","),
      ...rows.map((r) => r.map((val) => `"${String(val || "").replace(/"/g, '""')}"`).join(",")),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `system_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const formatJSONValue = (val) => {
    if (!val) return "None";
    try {
      const parsed = typeof val === "string" ? JSON.parse(val) : val;
      return JSON.stringify(parsed, null, 2);
    } catch (e) {
      return String(val);
    }
  };

  const extractRecipients = (log) => {
    if (!log) return [];
    let list = [];
    try {
      const parsed = typeof log.new_value === "string" ? JSON.parse(log.new_value) : log.new_value;
      if (parsed && typeof parsed === "object") {
        if (Array.isArray(parsed.recipients) && parsed.recipients.length > 0) {
          list.push(...parsed.recipients);
        } else if (parsed.recipient_names) {
          list.push(...String(parsed.recipient_names).split(/[,;]+/).map((s) => s.trim()).filter(Boolean));
        } else if (parsed.recipient && typeof parsed.recipient === "string" && parsed.recipient !== "public link") {
          list.push(...parsed.recipient.split(/[,;]+/).map((s) => s.trim()).filter(Boolean));
        }
      }
    } catch (e) { }

    // Fallback: extract emails / names from description if it has format (... recipient(s) (email1, email2))
    if (list.length === 0 && log.description) {
      const match = log.description.match(/\(([^)]+@[^)]+)\)/);
      if (match && match[1]) {
        list.push(...match[1].split(/[,;]+/).map((s) => s.trim()).filter(Boolean));
      }
    }

    if (list.length === 0 && log.target_user_email) {
      list.push(log.target_user_name ? `${log.target_user_name} (${log.target_user_email})` : log.target_user_email);
    }

    return [...new Set(list.filter(Boolean))];
  };

  const uniqueModules = useMemo(() => {
    const set = new Set();
    logs.forEach((log) => {
      if (log.module) set.add(formatModule(log.module));
    });
    return ["All", ...Array.from(set).sort()];
  }, [logs]);

  const uniqueActions = useMemo(() => {
    const set = new Set();
    logs.forEach((log) => {
      if (log.action) set.add(formatAction(log.action, log.description, log.module));
    });
    return ["All", ...Array.from(set).sort()];
  }, [logs]);

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col bg-[#f8fafc] font-sans p-3 sm:p-5 md:p-6 overflow-hidden box-border">
      {/* Title Header */}
      <div className="mb-4 sm:mb-5 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[15px] sm:text-base md:text-[18px] font-bold text-gray-900 tracking-tight leading-tight m-0 truncate">
            System Audit Trail
          </h1>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchLogs}
              className="inline-flex h-[32px] sm:h-[34px] items-center justify-center gap-1.5 px-2.5 sm:px-3.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 rounded-full text-xs sm:text-[12.5px] font-semibold shadow-xs transition cursor-pointer active:scale-95"
              title="Refresh logs"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-gray-700 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={exportToCSV}
              className="inline-flex h-[32px] sm:h-[34px] items-center justify-center gap-1.5 px-2.5 sm:px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-full text-xs sm:text-[12.5px] font-semibold shadow-xs transition cursor-pointer border-none active:scale-95"
              title="Export CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export CSV</span>
            </button>
          </div>
        </div>
        <p className="text-xs sm:text-[12px] text-gray-500 mt-1">
          Monitor system actions, changes, configurations, and administrative activities in real-time.
        </p>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl sm:rounded-xl border border-gray-200/80 p-3 sm:p-4 shadow-xs flex flex-col md:flex-row gap-2.5 sm:gap-3 mb-4 sm:mb-6 shrink-0">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by actor, description, IP..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 h-[36px] sm:h-[38px] border border-gray-200 rounded-xl sm:rounded-lg text-xs sm:text-[12.5px] focus:outline-none focus:border-blue-500 placeholder-gray-400 transition-colors box-border bg-white text-gray-800"
          />
        </div>

        <div className="grid grid-cols-3 md:flex md:items-center gap-1.5 sm:gap-2">
          {/* Module Filter */}
          <div className="relative min-w-0">
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="w-full h-[36px] sm:h-[38px] border border-gray-200 rounded-xl sm:rounded-lg py-1 px-2 sm:px-2.5 bg-white text-[11px] sm:text-xs text-gray-700 font-medium focus:outline-none focus:border-blue-500 transition-all truncate"
            >
              <option value="All">Mod: All</option>
              {uniqueModules
                .filter((m) => m !== "All")
                .map((mod) => (
                  <option key={mod} value={mod}>
                    {mod}
                  </option>
                ))}
            </select>
          </div>

          {/* Action Filter */}
          <div className="relative min-w-0">
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full h-[36px] sm:h-[38px] border border-gray-200 rounded-xl sm:rounded-lg py-1 px-2 sm:px-2.5 bg-white text-[11px] sm:text-xs text-gray-700 font-medium focus:outline-none focus:border-blue-500 transition-all truncate"
            >
              <option value="All">Act: All</option>
              {uniqueActions
                .filter((a) => a !== "All")
                .map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
            </select>
          </div>

          {/* Time Filter */}
          <div className="relative min-w-0">
            <select
              value={timeFilter}
              onChange={(e) => setTimeFilter(e.target.value)}
              className="w-full h-[36px] sm:h-[38px] border border-gray-200 rounded-xl sm:rounded-lg py-1 px-2 sm:px-2.5 bg-white text-[11px] sm:text-xs text-gray-700 font-medium focus:outline-none focus:border-blue-500 transition-all truncate"
            >
              <option value="All">All Time</option>
              <option value="Today">Today</option>
              <option value="7Days">Last 7 Days</option>
              <option value="30Days">Last 30 Days</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table Container */}
      <div className="flex-1 min-h-0 bg-white border border-slate-200/80 rounded-xl shadow-2xs flex flex-col overflow-hidden">
        <div className="flex-1 overflow-x-hidden overflow-y-auto">
          <table className="w-full text-left border-collapse table-fixed">
            <colgroup>
              <col className="w-[145px]" />
              <col className="w-[155px]" />
              <col className="w-[90px]" />
              <col className="w-[90px]" />
              <col />
              <col className="w-[110px]" />
              <col className="w-[68px]" />
            </colgroup>
            <thead className="bg-slate-50/90 sticky top-0 z-10 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Timestamp
                </th>
                <th className="py-2.5 px-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Actor
                </th>
                <th className="py-2.5 px-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Module
                </th>
                <th className="py-2.5 px-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Action
                </th>
                <th className="py-2.5 px-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Description
                </th>
                <th className="py-2.5 px-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  IP Address
                </th>
                <th className="py-2.5 px-3 text-[11px] font-bold text-slate-500 uppercase tracking-wider text-right">
                  Details
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto text-blue-500 mb-2" />
                    <span>Loading audit trail...</span>
                  </td>
                </tr>
              ) : paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    No activity records found matching filters.
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((log) => {
                  const mod = formatModule(log.module);
                  const act = formatAction(log.action, log.description, log.module);
                  const recipients = extractRecipients(log);
                  return (
                    <tr
                      key={log.id}
                      onClick={() => setSelectedLog(log)}
                      className="hover:bg-blue-50/50 cursor-pointer transition-colors group"
                      title="Click row to view full audit details"
                    >
                      <td className="py-2.5 px-3 text-slate-500 font-medium whitespace-nowrap text-[11px]">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 truncate">
                        <span className="font-semibold text-slate-800 block truncate text-[11.5px] group-hover:text-blue-600 transition-colors">
                          {log.actor_name || "System"}
                        </span>
                        <span className="text-[10.5px] text-slate-400 block truncate">
                          {log.actor_email || "-"}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getModuleBadgeColor(
                            mod
                          )}`}
                        >
                          {mod}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getActionBadgeColor(
                            act
                          )}`}
                        >
                          {act}
                        </span>
                      </td>
                      <td
                        className="py-2.5 px-3 text-slate-700 font-medium truncate"
                        title={log.description}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="truncate text-xs">{log.description}</span>
                          {recipients.length > 1 && (
                            <span className="inline-flex items-center shrink-0 px-1.5 py-0.5 text-[9.5px] font-bold bg-blue-50 text-blue-700 border border-blue-200/80 rounded-md">
                              {recipients.length} emails
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px] truncate">
                        {log.ip_address || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLog(log);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-md transition cursor-pointer"
                        >
                          <Info size={12} />
                          <span>View</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="p-3 bg-slate-50/80 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div>
            Showing {(currentPage - 1) * rowsPerPage + 1} to{" "}
            {Math.min(currentPage * rowsPerPage, filteredLogs.length)} of {filteredLogs.length} logs
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition text-xs font-semibold"
            >
              Prev
            </button>
            <span className="text-xs font-bold text-slate-700 px-1">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition text-xs font-semibold"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Side Offcanvas Details Drawer */}
      {selectedLog && (
        <div className="fixed inset-0 z-[9999] flex justify-end animate-in fade-in duration-200">
          <div
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity cursor-pointer"
            onClick={() => setSelectedLog(null)}
            aria-hidden="true"
          />

          <div className="relative w-full max-w-lg bg-white h-full shadow-2xl flex flex-col z-10 animate-in slide-in-from-right duration-200 border-l border-slate-200 overflow-hidden">
            {/* Drawer Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50/70 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <Shield className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 m-0">Audit Log Details</h3>
                  <span className="text-[10.5px] text-slate-400 font-mono block mt-0.5">
                    Log ID: #{selectedLog.id}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCopyDetails(selectedLog)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer shadow-2xs"
                  title="Copy full JSON details"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-600">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  className="p-1.5 hover:bg-slate-200/70 rounded-full transition-colors text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Close (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Drawer Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Core Metadata Grid */}
              <div className="grid grid-cols-2 gap-3 bg-slate-50/90 rounded-xl p-3.5 border border-slate-200/80 text-xs">
                {/* Actor */}
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">
                    Actor (User)
                  </span>
                  <span className="text-slate-900 font-bold block truncate mt-0.5 text-xs">
                    {selectedLog.actor_name || "System"}
                  </span>
                  <span className="text-slate-500 text-[10.5px] block truncate font-mono">
                    {selectedLog.actor_email || "-"}
                  </span>
                  {selectedLog.user_id && (
                    <span className="text-[10px] text-slate-400 block font-mono">
                      User ID: #{selectedLog.user_id}
                    </span>
                  )}
                </div>

                {/* Timestamp */}
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">
                    Timestamp
                  </span>
                  <span className="text-slate-800 block font-medium mt-0.5 text-xs">
                    {new Date(selectedLog.created_at).toLocaleString()}
                  </span>
                  <span className="text-slate-400 text-[10px] block font-mono">
                    {selectedLog.created_at}
                  </span>
                </div>

                {/* Module & Action */}
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">
                    Module & Action
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getModuleBadgeColor(
                        formatModule(selectedLog.module)
                      )}`}
                    >
                      {formatModule(selectedLog.module)}
                    </span>
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getActionBadgeColor(
                        formatAction(
                          selectedLog.action,
                          selectedLog.description,
                          selectedLog.module
                        )
                      )}`}
                    >
                      {formatAction(
                        selectedLog.action,
                        selectedLog.description,
                        selectedLog.module
                      )}
                    </span>
                  </div>
                </div>

                {/* Target Entity */}
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">
                    Target Resource
                  </span>
                  <span className="text-slate-800 block mt-0.5 font-semibold text-xs">
                    {selectedLog.entity_type
                      ? `${selectedLog.entity_type.toUpperCase()} ${
                          selectedLog.entity_id ? `(#${selectedLog.entity_id})` : ""
                        }`
                      : "N/A"}
                  </span>
                  {(selectedLog.target_user_name || selectedLog.target_user_email) && (
                    <span className="text-[10.5px] text-slate-500 block truncate mt-0.5">
                      User: {selectedLog.target_user_name || selectedLog.target_user_email}
                      {selectedLog.target_user_id ? ` (#${selectedLog.target_user_id})` : ""}
                    </span>
                  )}
                </div>

                {/* IP Address */}
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">
                    IP Address
                  </span>
                  <span className="text-slate-900 font-mono block mt-0.5 text-xs font-semibold">
                    {selectedLog.ip_address || "N/A"}
                  </span>
                </div>

                {/* User Agent */}
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">
                    Client / Browser
                  </span>
                  <span
                    className="text-slate-700 font-mono text-[10.5px] block mt-0.5 break-all max-h-12 overflow-y-auto leading-tight"
                    title={selectedLog.user_agent || "N/A"}
                  >
                    {selectedLog.user_agent || "N/A"}
                  </span>
                </div>
              </div>

              {/* Full Action Description */}
              <div className="bg-white rounded-xl border border-slate-200/80 p-3.5">
                <h4 className="text-xs font-bold text-slate-800 mb-1 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  <span>Full Action Description</span>
                </h4>
                <p className="text-xs text-slate-700 bg-blue-50/50 border border-blue-100 rounded-lg p-2.5 leading-relaxed m-0 break-words font-medium">
                  {selectedLog.description || "No description provided."}
                </p>
              </div>

              {/* Extracted Recipients (if present) */}
              {(() => {
                const recipients = extractRecipients(selectedLog);
                if (recipients.length === 0) return null;
                return (
                  <div className="bg-white rounded-xl border border-slate-200/80 p-3.5">
                    <h4 className="text-xs font-bold text-slate-800 mb-1.5 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-blue-600" />
                      <span>Extracted Recipients ({recipients.length})</span>
                    </h4>
                    <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 border border-slate-200/80 rounded-lg max-h-[140px] overflow-y-auto">
                      {recipients.map((rec, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-white border border-slate-200 text-slate-700 rounded-md text-xs font-medium shadow-2xs break-all"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                          {rec}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* State Changes (Old & New State) */}
              {(selectedLog.old_value || selectedLog.new_value) && (
                <div className="grid grid-cols-1 gap-3">
                  {selectedLog.old_value && (
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase font-bold block mb-1">
                        Old State
                      </span>
                      <div className="bg-slate-900 rounded-xl p-3 overflow-x-auto text-[11px] font-mono text-slate-300 max-h-[160px] border border-slate-800 shadow-inner">
                        <pre className="m-0">{formatJSONValue(selectedLog.old_value)}</pre>
                      </div>
                    </div>
                  )}

                  {selectedLog.new_value && (
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase font-bold block mb-1">
                        New State
                      </span>
                      <div className="bg-slate-900 rounded-xl p-3 overflow-x-auto text-[11px] font-mono text-emerald-400 max-h-[200px] border border-slate-800 shadow-inner">
                        <pre className="m-0">{formatJSONValue(selectedLog.new_value)}</pre>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Drawer Footer */}
            <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-200 flex items-center justify-between shrink-0">
              <span className="text-xs text-slate-400 font-mono">Press Esc to close</span>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition cursor-pointer shadow-2xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SystemAudit;

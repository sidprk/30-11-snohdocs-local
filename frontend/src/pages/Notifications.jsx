// frontend/src/pages/Notifications.jsx
import React, { useEffect, useState } from "react";
import { 
  FiClock, FiFileText, FiX, FiCheckCircle, FiTrash2, FiBell, FiSearch,
  FiCheck, FiEye, FiLayers, FiAlertCircle, FiArrowRight, FiFilter
} from "react-icons/fi";
import { formatDistanceToNow } from "date-fns";

const Notifications = ({ axiosInstance, toast }) => {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeFilter, setActiveFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Module 36: Quick action states
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [rejectNoteOpenId, setRejectNoteOpenId] = useState(null);
  const [rejectComment, setRejectComment] = useState("");

  const fetchNotifications = async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get("/api/notifications");
      setNotifications(res.data || []);
    } catch (err) {
      console.error("Failed to fetch notifications", err);
      toast.error("Failed to load notifications");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const markAllAsRead = async () => {
    try {
      await axiosInstance.post("/api/notifications/read-all");
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      toast.success("All notifications marked as read");
    } catch (err) {
      console.error("Failed to mark all read", err);
      toast.error("Failed to mark all as read");
    }
  };

  const markAsRead = async (id) => {
    try {
      await axiosInstance.post(`/api/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n))
      );
    } catch (err) {
      console.error("Mark read failed", err);
    }
  };

  const deleteNotification = async (id) => {
    if (!window.confirm("Delete this notification?")) return;
    try {
      await axiosInstance.post(`/api/notifications/deleteNotification/${id}`);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      toast.success("Notification deleted");
    } catch (err) {
      console.error("Delete failed", err);
      toast.error("Failed to delete notification");
    }
  };

  const formatDate = (dateStr) => {
    try {
      const date = new Date(dateStr);
      return formatDistanceToNow(date, { addSuffix: true });
    } catch {
      return dateStr;
    }
  };

  const formatExactDate = (dateStr) => {
    try {
      return new Date(dateStr).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return dateStr;
    }
  };

  // Quick View Handler
  const handleQuickView = (notif) => {
    if (notif.resource_type === 'FILE' && notif.resource_id) {
      const win = window.open(`/editor/${notif.resource_id}?view=true`, "_blank");
      if (win) win.opener = null;
    } else if (notif.resource_type === 'FOLDER' && notif.resource_id) {
      const win = window.open(`/folders/${notif.resource_id}`, "_blank");
      if (win) win.opener = null;
    } else if (notif.metadata_snapshot) {
      try {
        const meta = typeof notif.metadata_snapshot === 'string' ? JSON.parse(notif.metadata_snapshot) : notif.metadata_snapshot;
        if (meta.items && meta.items.length > 0 && meta.items[0].id) {
          const win = window.open(`/editor/${meta.items[0].id}?view=true`, "_blank");
          if (win) win.opener = null;
          return;
        }
      } catch (e) {}
      if (toast) toast.info("Opening resource details...");
    } else {
      if (toast) toast.info("No document preview available.");
    }
  };

  // Direct Inline Approve / Reject with Remarks
  const handleInlineDecision = async (notif, decision, commentText = "") => {
    if (!notif.reference_id) return;
    setActionLoadingId(notif.reference_id);
    try {
      await axiosInstance.post(`/api/approvals/requests/${notif.reference_id}/decide`, {
        decision,
        comment: commentText?.trim() || null
      });

      // Immediate Optimistic Update
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === notif.id || (n.reference_table === 'approval_requests' && n.reference_id === notif.reference_id)
            ? { ...n, request_status: decision, is_read: 1 }
            : n
        )
      );
      setRejectNoteOpenId(null);
      setRejectComment("");

      if (toast) {
        toast.success(
          decision === 'APPROVED'
            ? "Request approved successfully! Action executed."
            : "Request rejected successfully."
        );
      }
    } catch (err) {
      console.error("Direct decision error:", err);
      const msg = err.response?.data?.message || `Failed to ${decision.toLowerCase()} request.`;
      if (toast) toast.error(msg);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Filter calculations
  const pendingApprovalsCount = notifications.filter(
    (n) => n.event_type === 'PENDING_APPROVAL' && (!n.request_status || n.request_status === 'PENDING')
  ).length;

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const filteredNotifications = notifications.filter((n) => {
    // 1. Tab filter
    if (activeFilter === "needs_action") {
      return n.event_type === 'PENDING_APPROVAL' && (!n.request_status || n.request_status === 'PENDING');
    }
    if (activeFilter === "unread" && n.is_read) return false;
    if (activeFilter === "read" && !n.is_read) return false;

    // 2. Search query filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const titleMatch = (n.title || "").toLowerCase().includes(query);
      const messageMatch = (n.message || "").toLowerCase().includes(query);
      return titleMatch || messageMatch;
    }

    return true;
  });

  const renderMessageWithFilenameHighlight = (msg) => {
    if (!msg) return "";
    const match = msg.match(/^(.*?)("[^"]*")(.*)$/);
    if (match) {
      const [_, textBefore, quotedText, textAfter] = match;
      return (
        <span className="text-slate-600 text-[13px] leading-relaxed">
          {textBefore ? `${textBefore.trim()} ` : ""}
          <span className="text-blue-700 bg-blue-50/80 px-1.5 py-0.5 rounded font-semibold border border-blue-100/70 inline-block">
            {quotedText}
          </span>
          {textAfter && textAfter.trim() ? ` ${textAfter.trim()}` : ""}
        </span>
      );
    }
    return <span className="text-slate-600 text-[13px] leading-relaxed">{msg}</span>;
  };

  return (
    <div className="flex h-full flex-col p-4 sm:p-6 md:p-8 min-h-0 bg-[#F8FAFC] overflow-hidden text-slate-800 box-border">
      {/* Title Header with Action Hub Badges */}
      <div className="max-w-4xl mx-auto w-full mb-4 sm:mb-6 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="m-0 font-bold text-xl sm:text-2xl text-slate-900 tracking-tight">
                Notifications Hub
              </h1>
              {unreadCount > 0 && (
                <span className="bg-[#1a73e8] text-white text-xs font-bold px-2 py-0.5 rounded-full shadow-xs">
                  {unreadCount} new
                </span>
              )}
            </div>
            <p className="m-0 text-slate-500 text-xs sm:text-[13px] mt-1 font-normal">
              Review and act on pending approval requests, security events, and document activities.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#1a73e8] shadow-xs transition-all cursor-pointer"
              >
                <FiCheckCircle size={14} className="text-[#1a73e8]" />
                <span>Mark all read</span>
              </button>
            )}
          </div>
        </div>

        {/* Filters Tabs & Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-4">
          {/* Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
            {[
              { id: "all", label: "All", count: notifications.length },
              { id: "needs_action", label: "⚡ Needs Decision", count: pendingApprovalsCount, highlight: true },
              { id: "unread", label: "Unread", count: unreadCount },
              { id: "read", label: "Read", count: notifications.length - unreadCount },
            ].map((tab) => {
              const isActive = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all border-none cursor-pointer whitespace-nowrap ${
                    isActive
                      ? "bg-[#1a73e8] text-white shadow-xs"
                      : tab.highlight && tab.count > 0
                      ? "bg-amber-50 text-amber-800 hover:bg-amber-100/80 border border-amber-200"
                      : "bg-white hover:bg-slate-100 text-slate-600 border border-slate-200/80"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                    isActive
                      ? "bg-white/25 text-white"
                      : tab.highlight && tab.count > 0
                      ? "bg-amber-200/60 text-amber-900"
                      : "bg-slate-100 text-slate-500"
                  }`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-[260px] shrink-0">
            <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
            <input
              type="text"
              placeholder="Search notifications..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg py-1.5 pl-9 pr-8 text-xs font-medium placeholder-slate-400 focus:outline-none focus:border-[#1a73e8] focus:ring-2 focus:ring-blue-500/10 transition-all shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 border-none bg-transparent cursor-pointer flex items-center justify-center p-0.5"
              >
                <FiX size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Notifications List Body */}
      <div className="max-w-4xl mx-auto w-full flex-1 min-h-0 overflow-y-auto pr-1">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-8 h-8 rounded-full border-[3px] border-slate-200 border-t-[#1a73e8] animate-spin" />
            <span className="text-slate-500 text-xs font-semibold">Loading notifications...</span>
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#1a73e8] mb-3">
              <FiBell size={24} />
            </div>
            <h3 className="text-sm font-bold text-slate-800 m-0">No notifications found</h3>
            <p className="text-slate-500 text-xs max-w-xs mt-1 mb-0 leading-relaxed">
              {searchQuery.trim() 
                ? `No results matched "${searchQuery}". Try different keywords.` 
                : activeFilter === "needs_action"
                ? "You don't have any pending approval requests needing your decision."
                : activeFilter === "unread" 
                ? "You're all caught up! No unread notifications." 
                : "No notifications available in this view."}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 pb-8">
            {filteredNotifications.map((notif) => {
              const isApproval = notif.event_type === 'PENDING_APPROVAL';
              const isPending = !notif.request_status || notif.request_status === 'PENDING';

              return (
                <div
                  key={notif.id}
                  onClick={() => !notif.is_read && markAsRead(notif.id)}
                  className={`relative rounded-xl p-4 sm:p-5 border transition-all duration-200 flex flex-col gap-3 cursor-pointer shadow-2xs ${
                    notif.is_read
                      ? "bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs"
                      : isApproval && isPending
                      ? "bg-amber-50/20 border-amber-200/90 hover:bg-amber-50/40 hover:shadow-xs ring-1 ring-amber-400/20"
                      : "bg-blue-50/25 border-blue-200/80 hover:bg-blue-50/50 hover:shadow-xs"
                  }`}
                >
                  {/* Card Header: Category Icon, Badge, Timestamp & Delete button */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Category Icon */}
                      <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                        isApproval
                          ? "bg-amber-100/80 border-amber-200 text-amber-700"
                          : notif.is_read
                          ? "bg-slate-100 border-slate-200 text-slate-500"
                          : "bg-blue-50 border-blue-200 text-[#1a73e8]"
                      }`}>
                        {isApproval ? <FiLayers size={17} /> : <FiFileText size={17} />}
                      </div>

                      {/* Title & Stage Tag */}
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-xs sm:text-sm text-slate-900 m-0 leading-snug">
                            {notif.title}
                          </h4>

                          {/* Approval Status Badge */}
                          {isApproval && (
                            <div className="shrink-0">
                              {notif.request_status === 'APPROVED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  <FiCheck size={10} /> Approved
                                </span>
                              ) : notif.request_status === 'REJECTED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                  <FiX size={10} /> Rejected
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                                  ⚡ Needs Decision
                                </span>
                              )}
                            </div>
                          )}

                          {!notif.is_read && (
                            <span className="w-2 h-2 bg-[#1a73e8] rounded-full shrink-0" title="Unread" />
                          )}
                        </div>

                        {/* Timestamp relative & absolute */}
                        <div className="flex items-center gap-1 text-[11px] text-slate-400 font-medium">
                          <FiClock size={11} className="shrink-0" />
                          <span title={formatExactDate(notif.created_at)}>{formatDate(notif.created_at)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Quick Right Actions (Mark read / Delete) */}
                    <div className="flex items-center gap-1 shrink-0">
                      {!notif.is_read && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            markAsRead(notif.id);
                          }}
                          className="px-2.5 py-1 rounded-md text-[11px] font-bold text-[#1a73e8] hover:bg-blue-50 border border-blue-200/80 transition-all cursor-pointer bg-white"
                          title="Mark as read"
                        >
                          Mark read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteNotification(notif.id);
                        }}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 border-none bg-transparent transition-colors cursor-pointer"
                        title="Delete notification"
                      >
                        <FiTrash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Message Content */}
                  <div className="pl-12 text-slate-700">
                    {renderMessageWithFilenameHighlight(notif.message)}
                  </div>

                  {/* Decision Actions Toolbar for Pending Approvals */}
                  {isApproval && isPending && (
                    <div 
                      className="ml-12 pt-3 border-t border-slate-200/80 flex flex-col gap-2.5" 
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickView(notif);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-all cursor-pointer shadow-2xs"
                        >
                          <FiEye size={13} className="text-slate-500" />
                          <span>Quick Preview Resource</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRejectNoteOpenId(prev => prev === notif.id ? null : notif.id);
                          }}
                          disabled={actionLoadingId === notif.reference_id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 rounded-lg transition-all cursor-pointer shadow-2xs"
                        >
                          <FiX size={13} className="text-rose-600" />
                          <span>Reject with Note</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleInlineDecision(notif, 'APPROVED');
                          }}
                          disabled={actionLoadingId === notif.reference_id}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-all cursor-pointer shadow-xs active:scale-98"
                        >
                          {actionLoadingId === notif.reference_id ? (
                            <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <FiCheck size={14} />
                          )}
                          <span>Approve Request</span>
                        </button>
                      </div>

                      {/* Expandable Rejection Note Input */}
                      {rejectNoteOpenId === notif.id && (
                        <div className="p-3 bg-rose-50/90 border border-rose-200 rounded-xl flex flex-col gap-2 max-w-lg animate-in fade-in zoom-in-95 duration-150">
                          <span className="text-[11px] font-bold text-rose-800 uppercase tracking-wider">
                            Rejection Remarks / Reason for Requester:
                          </span>
                          <input
                            type="text"
                            value={rejectComment}
                            onChange={(e) => setRejectComment(e.target.value)}
                            placeholder="Provide reason for rejecting this authorization..."
                            className="w-full h-9 px-3 text-xs border border-rose-300 rounded-lg bg-white text-slate-800 outline-none focus:ring-2 focus:ring-rose-500/20 box-border"
                            autoFocus
                          />
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setRejectNoteOpenId(null);
                                setRejectComment("");
                              }}
                              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/60 rounded-lg border-none cursor-pointer bg-transparent"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={actionLoadingId === notif.reference_id}
                              onClick={() => handleInlineDecision(notif, 'REJECTED', rejectComment)}
                              className="px-3.5 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg border-none cursor-pointer flex items-center gap-1.5 shadow-2xs"
                            >
                              {actionLoadingId === notif.reference_id ? "Rejecting..." : "Confirm Rejection"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default Notifications;

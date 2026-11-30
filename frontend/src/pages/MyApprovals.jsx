// frontend/src/pages/MyApprovals.jsx
import React, { useState, useEffect } from 'react';
import {
  FiCheck,
  FiX,
  FiSearch,
  FiFileText,
  FiFolder,
  FiClock,
  FiMessageSquare,
  FiSend,
  FiInbox,
  FiCheckCircle,
  FiArrowLeft,
  FiShare2,
  FiDownload,
  FiTrash2,
  FiPrinter,
  FiEye,
  FiUpload,
  FiEdit2,
  FiActivity,
  FiAlertTriangle,
  FiAlertCircle,
  FiShield,
  FiLayers,
  FiMaximize2,
  FiUser,
  FiMail,
  FiChevronRight,
  FiUserCheck,
  FiExternalLink,
  FiPlay
} from 'react-icons/fi';
import socket from '../socket';

export default function MyApprovals({ axiosInstance, toast }) {
  const [requests, setRequests] = useState([]); // Inbox (Incoming pending)
  const [sentRequests, setSentRequests] = useState([]); // Outgoing sent
  const [historyRequests, setHistoryRequests] = useState([]); // Resolved decisions
  const [activeTab, setActiveTab] = useState('inbox'); // 'inbox' | 'sent' | 'history'

  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Modal State for Reviewers & Approval Hierarchy
  const [hierarchyModalRequest, setHierarchyModalRequest] = useState(null);
  const [modalComment, setModalComment] = useState('');

  // Live clock tick for real-time SLA countdown
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchData = async (tabToFetch = activeTab) => {
    setLoading(true);
    try {
      if (tabToFetch === 'inbox') {
        const res = await axiosInstance.get('/api/approvals/requests/pending');
        setRequests(Array.isArray(res.data) ? res.data : []);
      } else if (tabToFetch === 'sent') {
        const res = await axiosInstance.get('/api/approvals/requests/my-requests');
        setSentRequests(Array.isArray(res.data) ? res.data : []);
      } else if (tabToFetch === 'history') {
        const res = await axiosInstance.get('/api/approvals/requests/history');
        setHistoryRequests(Array.isArray(res.data) ? res.data : []);
      }
    } catch (err) {
      console.error(`Error fetching approvals data for tab ${tabToFetch}:`, err);
      // If 404 or empty data, default to empty list gracefully without showing scary toast
      if (err?.response?.status === 404) {
        if (tabToFetch === 'inbox') setRequests([]);
        else if (tabToFetch === 'sent') setSentRequests([]);
        else if (tabToFetch === 'history') setHistoryRequests([]);
      } else if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
        toast.error("Failed to load approvals data.");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedRequest(null);
    setComment('');
    fetchData(activeTab);
  }, [activeTab]);

  // Real-time Socket Listener for instant escalation & approval refresh
  useEffect(() => {
    let debounceTimer = null;
    const handleSocketUpdate = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchData(activeTab);
      }, 500);
    };
    if (socket) {
      socket.on("approvalUpdated", handleSocketUpdate);
    }
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (socket) {
        socket.off("approvalUpdated", handleSocketUpdate);
      }
    };
  }, [activeTab]);

  /**
   * Calculate live SLA metrics & visual pulse indicators
   */
  const getSlaInfo = (r, currentTime = Date.now()) => {
    if (!r) return null;
    const hours = r.escalation_after_hours;
    const isEscalated = r.is_escalated === 1 || !!r.escalated_at;

    if (!hours || hours <= 0) {
      if (isEscalated) {
        return {
          hasSla: true,
          status: 'ESCALATED',
          isEscalated: true,
          badgeText: 'Auto-Escalated',
          badgeClass: 'bg-rose-50 text-rose-700 border-rose-300 ring-1 ring-rose-400/40 animate-pulse',
          pulseClass: 'bg-rose-600',
          bannerTitle: '🚨 SLA Breached & Escalated',
          bannerMsg: `This request was auto-escalated to ${r.escalate_user_name || 'backup reviewer'}.`,
          escalatedTo: r.escalate_user_name
        };
      }
      return {
        hasSla: false,
        status: 'NONE',
        badgeText: 'No SLA Limit',
        badgeClass: 'bg-slate-50 text-slate-500 border-slate-200'
      };
    }

    const createdMs = new Date(r.created_at).getTime();
    const totalSlaMs = hours * 3600 * 1000;
    const deadlineMs = createdMs + totalSlaMs;
    const diffMs = deadlineMs - currentTime;
    const percentRemaining = Math.max(0, Math.min(100, Math.round((diffMs / totalSlaMs) * 100)));
    const percentElapsed = Math.min(100, Math.max(0, 100 - percentRemaining));

    // For Resolved History items
    if (r.status === 'APPROVED' || r.status === 'REJECTED') {
      if (isEscalated) {
        return {
          hasSla: true,
          status: 'RESOLVED_ESCALATED',
          isEscalated: true,
          hoursLimit: hours,
          deadline: new Date(deadlineMs),
          badgeText: 'Decided Post-Escalation',
          badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
          bannerTitle: 'Resolution Recorded (Escalated)',
          bannerMsg: `This request was resolved after the SLA deadline and auto-escalation.`
        };
      }
      return {
        hasSla: true,
        status: 'RESOLVED_ON_TIME',
        isEscalated: false,
        hoursLimit: hours,
        deadline: new Date(deadlineMs),
        badgeText: 'Decided Within SLA',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        bannerTitle: 'Resolution Within SLA Window',
        bannerMsg: `Review was successfully concluded within the ${hours}-hour SLA limit.`
      };
    }

    // Pending requests checks
    if (isEscalated || diffMs <= 0) {
      const overdueMs = Math.abs(diffMs);
      const overdueHours = Math.floor(overdueMs / (3600 * 1000));
      const overdueMins = Math.floor((overdueMs % (3600 * 1000)) / (60 * 1000));
      const overdueText = overdueHours > 0 ? `${overdueHours}h ${overdueMins}m overdue` : `${overdueMins}m overdue`;

      return {
        hasSla: true,
        status: 'BREACHED',
        isBreached: true,
        isEscalated: true,
        diffMs,
        percentRemaining: 0,
        percentElapsed: 100,
        hoursLimit: hours,
        deadline: new Date(deadlineMs),
        badgeText: isEscalated ? 'SLA Breached • Auto-Escalated' : `SLA Breached (${overdueText})`,
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-300 ring-1 ring-rose-400/40 animate-pulse',
        pulseClass: 'bg-rose-600',
        bannerTitle: '🚨 SLA Deadline Breached (Auto-Escalated)',
        bannerMsg: `The ${hours}-hour review window has elapsed. This request has been escalated to ensure workflow execution without delays.`,
        escalatedTo: r.escalate_user_name,
        originalApprover: r.original_approver_name
      };
    }

    // Active Countdown Calculation
    const totalSecs = Math.floor(diffMs / 1000);
    const remHours = Math.floor(totalSecs / 3600);
    const remMins = Math.floor((totalSecs % 3600) / 60);
    const remSecs = totalSecs % 60;

    const timeFormatted = remHours > 0
      ? `${remHours}h ${remMins}m left`
      : `${remMins}m ${remSecs}s left`;

    // Warning amber threshold: <= 6 hours or <= 25% of SLA remaining
    const isWarning = diffMs <= 6 * 3600 * 1000 || percentRemaining <= 25;

    if (isWarning) {
      return {
        hasSla: true,
        status: 'WARNING',
        isWarning: true,
        diffMs,
        percentRemaining,
        percentElapsed,
        hoursLimit: hours,
        deadline: new Date(deadlineMs),
        timeFormatted,
        badgeText: `⚠️ ${timeFormatted} • SLA Ending Soon`,
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-300 ring-1 ring-amber-400/40 animate-pulse',
        pulseClass: 'bg-amber-500',
        bannerTitle: '⚠️ SLA Warning: Review Ending Soon',
        bannerMsg: `Only ${timeFormatted} remaining before auto-escalation dispatches to backup reviewer (${r.escalate_user_name || 'Designated Manager'}).`,
        escalatedTo: r.escalate_user_name
      };
    }

    // Healthy Safe state (> 25% remaining)
    return {
      hasSla: true,
      status: 'HEALTHY',
      diffMs,
      percentRemaining,
      percentElapsed,
      hoursLimit: hours,
      deadline: new Date(deadlineMs),
      timeFormatted,
      badgeText: `⏱️ ${timeFormatted} remaining`,
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
      pulseClass: 'bg-blue-500',
      bannerTitle: '⏱️ SLA Review On Track',
      bannerMsg: `${timeFormatted} remaining of ${hours}-hour review window before auto-escalation triggers.`,
      escalatedTo: r.escalate_user_name
    };
  };

  /**
   * Helper to render live SLA badge with pulsing alert dots
   */
  const renderSlaBadge = (r, isCompact = false) => {
    const sla = getSlaInfo(r, now);
    if (!sla || !sla.hasSla) return null;

    if (sla.status === 'BREACHED') {
      return (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-semibold border transition-all ${sla.badgeClass} ${isCompact ? 'text-[10px]' : 'text-[11px]'}`}>
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-600"></span>
          </span>
          <span>{sla.badgeText}</span>
        </span>
      );
    }

    if (sla.status === 'WARNING') {
      return (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-semibold border transition-all ${sla.badgeClass} ${isCompact ? 'text-[10px]' : 'text-[11px]'}`}>
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
          </span>
          <span>{sla.badgeText}</span>
        </span>
      );
    }

    return (
      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-medium border ${sla.badgeClass} ${isCompact ? 'text-[10px]' : 'text-[11px]'}`}>
        <FiClock size={11} className="shrink-0 text-blue-500" />
        <span>{sla.badgeText}</span>
      </span>
    );
  };

  const handleDecision = async (requestId, decision, customComment = null) => {
    setSubmitting(true);
    const commentToSend = customComment !== null ? customComment : comment;
    try {
      await axiosInstance.post(`/api/approvals/requests/${requestId}/decide`, {
        decision,
        comment: commentToSend?.trim() || null
      });
      toast.success(`Request ${decision.toLowerCase()} successfully.`);
      setComment('');
      setModalComment('');
      setSelectedRequest(null);
      setHierarchyModalRequest(null);
      setRequests((prev) => prev.filter((r) => r.id !== requestId));
      window.dispatchEvent(new Event("documentsUpdated"));
      fetchData();
    } catch (err) {
      console.error("Error deciding request:", err);
      toast.error(err.response?.data?.message || "Failed to submit decision.");
    } finally {
      setSubmitting(false);
    }
  };

  const formatSize = (bytes) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const getParsedMeta = (r) => {
    if (!r || !r.metadata_snapshot) return null;
    try {
      return typeof r.metadata_snapshot === 'string' ? JSON.parse(r.metadata_snapshot) : r.metadata_snapshot;
    } catch (e) {
      return null;
    }
  };

  const getFilteredList = () => {
    let list = [];
    if (activeTab === 'inbox') list = Array.isArray(requests) ? requests : [];
    else if (activeTab === 'sent') list = Array.isArray(sentRequests) ? sentRequests : [];
    else if (activeTab === 'history') list = Array.isArray(historyRequests) ? historyRequests : [];

    return list.filter(r => {
      if (!r) return false;
      const meta = getParsedMeta(r);
      const isCombo = meta?.is_combo || (Array.isArray(meta?.items) && meta.items.length > 1);
      const name = isCombo ? (meta.summary_name || meta.filename || 'Combo Request') : (r.doc_name || r.folder_name || '');
      const requester = r.requester_firstname ? `${r.requester_firstname} ${r.requester_lastname || ''}`.toLowerCase() : (r.requester_email || '');
      const approver = r.approver_name ? r.approver_name.toLowerCase() : '';
      const query = (searchQuery || '').toLowerCase();
      return (name || '').toLowerCase().includes(query) ||
        (requester || '').includes(query) ||
        (approver || '').includes(query) ||
        (r.action_type && r.action_type.toLowerCase().includes(query));
    });
  };

  const filteredList = getFilteredList();

  const getStatusBadgeClass = (status) => {
    switch (status) {
      case 'APPROVED':
        return 'bg-[#e6f4ea] text-[#137333] border border-[#ceead6]';
      case 'REJECTED':
        return 'bg-[#fce8e6] text-[#c5221f] border border-[#fad2cf]';
      case 'PENDING':
      default:
        return 'bg-[#fef7e0] text-[#b06000] border border-[#fde293]';
    }
  };

  /* Helper to render Action Type with distinct icon (normal text, no chips) */
  const renderActionType = (actionType) => {
    const act = (actionType || '').toUpperCase().trim();
    let icon = <FiActivity size={13} className="shrink-0 text-slate-500" />;

    switch (act) {
      case 'SHARE':
        icon = <FiShare2 size={13} className="shrink-0 text-blue-600" />;
        break;
      case 'DOWNLOAD':
        icon = <FiDownload size={13} className="shrink-0 text-emerald-600" />;
        break;
      case 'DELETE':
        icon = <FiTrash2 size={13} className="shrink-0 text-rose-600" />;
        break;
      case 'PRINT':
        icon = <FiPrinter size={13} className="shrink-0 text-purple-600" />;
        break;
      case 'PREVIEW':
      case 'VIEW':
        icon = <FiEye size={13} className="shrink-0 text-amber-600" />;
        break;
      case 'UPLOAD':
        icon = <FiUpload size={13} className="shrink-0 text-teal-600" />;
        break;
      case 'EDIT':
      case 'UPDATE':
        icon = <FiEdit2 size={13} className="shrink-0 text-indigo-600" />;
        break;
      case 'USE':
        icon = <FiPlay size={13} className="shrink-0 text-emerald-600" />;
        break;
      default:
        icon = <FiActivity size={13} className="shrink-0 text-slate-500" />;
        break;
    }

    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
        {icon}
        <span>{actionType}</span>
      </span>
    );
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-[#F8FAFC] p-3 sm:p-5 md:p-6 lg:px-10 lg:py-6 overflow-hidden font-sans box-border">
      {/* Header */}
      <div className="mb-3 sm:mb-4 lg:mb-5 shrink-0">
        <h1 className="text-sm sm:text-base md:text-[18px] font-semibold text-slate-800 m-0 leading-tight">
          Approvals Tracking Dashboard
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 m-0">
          Track your sent authorization requests and manage decisions history.
        </p>
      </div>

      {/* Modern Tabs Bar */}
      <div className="flex gap-4 sm:gap-6 border-b border-slate-200 mb-3 sm:mb-4 lg:mb-5 shrink-0 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab('inbox')}
          className={`flex items-center gap-2 py-2.5 sm:py-3 px-1 sm:px-2 text-xs sm:text-sm transition-all duration-150 border-b-[3px] outline-none cursor-pointer whitespace-nowrap bg-transparent ${activeTab === 'inbox'
            ? 'border-[#1a73e8] text-[#1a73e8] font-semibold'
            : 'border-transparent text-slate-500 hover:text-slate-700 font-medium'
            }`}
        >
          <FiInbox size={16} />
          Inbox (Pending Reviews)
        </button>
        <button
          onClick={() => setActiveTab('sent')}
          className={`flex items-center gap-2 py-2.5 sm:py-3 px-1 sm:px-2 text-xs sm:text-sm transition-all duration-150 border-b-[3px] outline-none cursor-pointer whitespace-nowrap bg-transparent ${activeTab === 'sent'
            ? 'border-[#1a73e8] text-[#1a73e8] font-semibold'
            : 'border-transparent text-slate-500 hover:text-slate-700 font-medium'
            }`}
        >
          <FiSend size={15} />
          My Sent Requests
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`flex items-center gap-2 py-2.5 sm:py-3 px-1 sm:px-2 text-xs sm:text-sm transition-all duration-150 border-b-[3px] outline-none cursor-pointer whitespace-nowrap bg-transparent ${activeTab === 'history'
            ? 'border-[#1a73e8] text-[#1a73e8] font-semibold'
            : 'border-transparent text-slate-500 hover:text-slate-700 font-medium'
            }`}
        >
          <FiCheckCircle size={16} />
          Decisions History
        </button>
      </div>

      {/* Main Content Layout */}
      <div className="flex gap-4 lg:gap-6 items-stretch flex-1 min-h-0 w-full overflow-hidden">
        {/* Left Side: List */}
        <div className={`flex-1 flex flex-col bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden ${selectedRequest ? 'hidden lg:flex' : 'flex'
          }`}>
          {/* Search Bar */}
          <div className="flex items-center px-3.5 sm:px-4 py-2.5 sm:py-3 border-b border-slate-200 bg-white shrink-0">
            <FiSearch className="text-slate-400 mr-2 text-base shrink-0" />
            <input
              className="w-full border-none outline-none text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 bg-transparent"
              type="text"
              placeholder={`Search in ${activeTab === 'inbox' ? 'inbox' : activeTab === 'sent' ? 'sent requests' : 'decisions history'}...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {loading ? (
            <div className="flex justify-center items-center flex-1 p-8">
              <div className="border-[3px] border-slate-100 border-t-[#1a73e8] rounded-full w-[30px] h-[30px] animate-spin"></div>
            </div>
          ) : filteredList.length === 0 ? (
            <div className="flex justify-center items-center flex-1 p-8 sm:p-10">
              <p className="text-slate-500 text-xs sm:text-sm text-center">No requests found in this tab.</p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto flex flex-col divide-y divide-slate-100">
              {filteredList.map(r => {
                const isSelected = selectedRequest && selectedRequest.id === r.id;
                const meta = getParsedMeta(r);
                const isCombo = meta?.is_combo || (Array.isArray(meta?.items) && meta.items.length > 1);
                const resourceName = isCombo
                  ? (meta.summary_name || `Batch (${meta.items?.length || meta.total_items} items)`)
                  : (r.doc_name || r.folder_name || meta?.filename || meta?.name || 'Unnamed Resource');

                return (
                  <div
                    key={r.id}
                    onClick={() => { setSelectedRequest(r); setComment(''); }}
                    className={`p-3.5 sm:p-4 cursor-pointer transition-colors duration-150 flex flex-col gap-1.5 sm:gap-2 border-l-4 ${isSelected
                      ? 'border-l-[#1a73e8] bg-slate-50'
                      : 'border-l-transparent bg-white hover:bg-slate-50/60'
                      }`}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                        {activeTab === 'sent'
                          ? `To Approver: ${r.approver_name || 'System'}`
                          : `${r.requester_firstname} ${r.requester_lastname}`}
                      </span>
                      <span className="text-[11px] sm:text-xs text-slate-500 flex items-center shrink-0">
                        <FiClock size={12} className="mr-1" />
                        {new Date(r.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="flex items-center shrink-0">
                        {isCombo ? (
                          <span className="bg-indigo-100 text-indigo-700 text-[10px] font-bold px-1.5 py-0.5 rounded">COMBO</span>
                        ) : r.resource_type === 'TEMPLATE' ? (
                          <span className="inline-flex items-center gap-1">
                            <FiLayers size={15} className="text-emerald-600" />
                            <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-bold px-1 rounded">TMPL</span>
                          </span>
                        ) : r.resource_type === 'TEMPLATE_FOLDER' ? (
                          <span className="inline-flex items-center gap-1">
                            <FiFolder size={15} className="text-emerald-600" />
                            <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-bold px-1 rounded">FOLDER</span>
                          </span>
                        ) : r.resource_type === 'FILE' ? (
                          <FiFileText size={16} className="text-slate-600" />
                        ) : (
                          <FiFolder size={16} className="text-amber-500" />
                        )}
                      </span>
                      <span className="text-xs sm:text-sm text-slate-700 truncate font-medium" title={resourceName}>
                        {resourceName}
                      </span>
                    </div>
                    <div className="flex justify-between items-center gap-2 mt-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {renderActionType(r.action_type)}
                        {r.total_levels > 1 && (
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              setHierarchyModalRequest(r);
                            }}
                            className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-[#1a73e8] border border-blue-200 cursor-pointer hover:bg-blue-100 transition-colors"
                            title="Click to view full manager details"
                          >
                            <FiLayers size={10} />
                            Stage {r.current_level}/{r.total_levels}
                          </span>
                        )}
                        {isCombo && (
                          <span className="text-[10px] text-slate-500 font-medium">
                            ({meta.items?.length || meta.total_items} items)
                          </span>
                        )}
                        {renderSlaBadge(r, true)}
                      </div>

                      {/* Show status badge for Sent requests or History decisions */}
                      {activeTab !== 'inbox' ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {r.is_escalated === 1 && activeTab === 'sent' && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                              Escalated
                            </span>
                          )}
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${getStatusBadgeClass(r.status)}`}>
                            {r.status}
                          </span>
                        </div>
                      ) : (
                        !isCombo && r.resource_type === 'FILE' && r.doc_size > 0 && (
                          <span className="text-xs text-slate-500">{formatSize(r.doc_size)}</span>
                        )
                      )}
                    </div>

                    {/* 👥 Manager Chain Preview Bar */}
                    {(() => {
                      let levels = [];
                      if (r.levels_snapshot) {
                        try {
                          levels = typeof r.levels_snapshot === 'string' ? JSON.parse(r.levels_snapshot) : r.levels_snapshot;
                        } catch (e) { }
                      }

                      if (Array.isArray(levels) && levels.length > 0) {
                        return (
                          <div className="mt-1 pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1.5 flex-wrap">
                            <div className="flex items-center gap-1 flex-wrap min-w-0">
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Reviewers:</span>
                              {levels.map((lvl, idx) => {
                                const isPassed = lvl.status === 'APPROVED';
                                const isRejected = lvl.status === 'REJECTED';
                                const isCurrent = lvl.status === 'PENDING' || (!isPassed && !isRejected && lvl.level === r.current_level);

                                return (
                                  <React.Fragment key={idx}>
                                    <span
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-medium transition-all ${isPassed
                                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                        : isRejected
                                          ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                          : isCurrent
                                            ? 'bg-blue-50 text-[#1a73e8] border border-blue-200 font-bold'
                                            : 'bg-slate-50 text-slate-500 border border-slate-200'
                                        }`}
                                      title={`Level ${lvl.level}: ${lvl.approver_name || 'Manager'}`}
                                    >
                                      <span className="truncate max-w-[90px] sm:max-w-[120px]">{lvl.approver_name || `Stage ${lvl.level}`}</span>
                                      {isPassed ? <FiCheck size={10} className="text-emerald-600" /> : isCurrent ? <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" /> : null}
                                    </span>
                                    {idx < levels.length - 1 && (
                                      <span className="text-slate-300 text-[10px]">➔</span>
                                    )}
                                  </React.Fragment>
                                );
                              })}
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setHierarchyModalRequest(r);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1a73e8] hover:text-blue-700 bg-blue-50/70 hover:bg-blue-100 px-2 py-0.5 rounded-md border border-blue-200/80 transition-all cursor-pointer shrink-0 ml-auto"
                              title="Click to view full manager details in modal"
                            >
                              <span>Hierarchy</span>
                              <FiChevronRight size={11} />
                            </button>
                          </div>
                        );
                      }

                      // Fallback for single approver
                      return (
                        <div className="mt-1 pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-slate-500 truncate">
                            Approver: <strong className="text-slate-700 font-semibold">{r.approver_name || 'Designated Approver'}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setHierarchyModalRequest(r);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1a73e8] hover:underline bg-transparent border-none p-0 cursor-pointer shrink-0"
                          >
                            <span>Details</span>
                            <FiChevronRight size={11} />
                          </button>
                        </div>
                      );
                    })()}

                    {/* Reassigned tag if request was escalated to current user */}
                    {r.original_approver_name && activeTab === 'inbox' && (
                      <div className="text-[10px] text-rose-600 font-medium flex items-center gap-1">
                        <span>⚡ Reassigned from {r.original_approver_name}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Side: Request Details */}
        <div className={`w-full lg:w-[380px] xl:w-[420px] lg:shrink-0 bg-white border border-slate-200 rounded-xl shadow-xs flex flex-col overflow-hidden ${selectedRequest ? 'flex flex-1 lg:flex-initial' : 'hidden lg:flex'
          }`}>
          {selectedRequest ? (() => {
            const selectedMeta = getParsedMeta(selectedRequest);
            const isSelectedCombo = selectedMeta?.is_combo || (Array.isArray(selectedMeta?.items) && selectedMeta.items.length > 1);
            const selectedItemsList = selectedMeta?.items || [];

            return (
              <div className="p-4 sm:p-6 flex flex-col h-full box-border overflow-y-auto">
                {/* Mobile Back Button */}
                <button
                  type="button"
                  onClick={() => setSelectedRequest(null)}
                  className="flex lg:hidden items-center gap-1.5 text-[#1a73e8] font-semibold text-xs mb-3.5 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg border-none cursor-pointer w-fit transition-colors"
                >
                  <FiArrowLeft size={13} /> Back to Requests
                </button>

                <h2 className="text-base sm:text-lg font-semibold text-slate-800 m-0 mb-3 sm:mb-4">
                  Request Overview
                </h2>

                {/* Resource Panel */}
                <div className="bg-slate-50 border border-slate-200 p-3.5 sm:p-4 rounded-lg mb-4 sm:mb-5">
                  <div className="flex gap-3 items-start">
                    {isSelectedCombo ? (
                      <span className="bg-indigo-100 text-indigo-700 text-xs font-bold px-2 py-1 rounded shrink-0 mt-0.5">BATCH</span>
                    ) : selectedRequest.resource_type === 'FILE' ? (
                      <FiFileText size={24} className="text-[#1a73e8] shrink-0 mt-0.5" />
                    ) : (
                      <FiFolder size={24} className="text-amber-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-[15px] font-semibold text-slate-700 m-0 break-all leading-tight">
                        {isSelectedCombo
                          ? `Combo Request (${selectedItemsList.length} Items)`
                          : (selectedRequest.doc_name || selectedRequest.folder_name || selectedMeta?.filename || selectedMeta?.name || 'Resource')}
                      </h3>
                      <div className="flex items-center gap-2 text-xs text-slate-500 mt-1.5 flex-wrap">
                        <span>Type: <strong className="text-slate-700">{isSelectedCombo ? 'Multiple Items' : selectedRequest.resource_type}</strong></span>
                        <span>•</span>
                        <span className="flex items-center gap-1.5">Action: {renderActionType(selectedRequest.action_type)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Combo Items breakdown list */}
                  {isSelectedCombo && selectedItemsList.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-200 flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                      <span className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide">Included Items:</span>
                      {selectedItemsList.map((it, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs bg-white p-2 rounded border border-slate-200">
                          <div className="flex items-center gap-2 min-w-0">
                            {it.resource_type === 'FOLDER' ? (
                              <FiFolder size={14} className="text-amber-500 shrink-0" />
                            ) : (
                              <FiFileText size={14} className="text-slate-600 shrink-0" />
                            )}
                            <span className="truncate font-medium text-slate-700" title={it.name || it.filename}>
                              {it.name || it.filename}
                            </span>
                          </div>
                          {it.size > 0 && (
                            <span className="text-[10px] text-slate-400 shrink-0 ml-2">{formatSize(it.size)}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 🔄 Sequential Approval Hierarchy Pipeline Stepper */}
                {(() => {
                  let levels = [];
                  if (selectedRequest.levels_snapshot) {
                    try {
                      levels = typeof selectedRequest.levels_snapshot === 'string'
                        ? JSON.parse(selectedRequest.levels_snapshot)
                        : selectedRequest.levels_snapshot;
                    } catch (e) { }
                  }

                  if (!Array.isArray(levels) || levels.length <= 1) return null;

                  return (
                    <div className="bg-white border border-slate-200 p-3.5 sm:p-4 rounded-xl mb-4 sm:mb-5 shadow-xs">
                      <div className="flex items-center justify-between gap-2 mb-3 pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-1.5">
                          <FiLayers className="text-[#1a73e8]" size={15} />
                          <h4 className="text-xs sm:text-[13px] font-bold text-slate-800 m-0">
                            Sequential Approval Pipeline
                          </h4>
                        </div>
                        <button
                          type="button"
                          onClick={() => setHierarchyModalRequest(selectedRequest)}
                          className="text-[11px] font-semibold text-[#1a73e8] hover:text-blue-700 bg-blue-50 hover:bg-blue-100 px-2.5 py-0.5 rounded-full border border-blue-200 transition-colors flex items-center gap-1 cursor-pointer"
                          title="Click to view full manager details in modal"
                        >
                          <FiMaximize2 size={10} />
                          <span>Stage {selectedRequest.current_level} of {selectedRequest.total_levels}</span>
                        </button>
                      </div>

                      {/* Stepper Steps List */}
                      <div className="flex flex-col gap-2.5">
                        {levels.map((lvl, idx) => {
                          const isPassed = lvl.status === 'APPROVED';
                          const isRejected = lvl.status === 'REJECTED';
                          const isCurrent = lvl.status === 'PENDING' || (!isPassed && !isRejected && lvl.level === selectedRequest.current_level);
                          const isWaiting = !isPassed && !isRejected && !isCurrent;

                          return (
                            <div key={idx} className="flex items-start gap-2.5 relative">
                              {/* Step Number Circle */}
                              <div className="flex flex-col items-center">
                                <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-all ${isPassed
                                  ? 'bg-[#0f9d58] text-white'
                                  : isRejected
                                    ? 'bg-[#d93025] text-white'
                                    : isCurrent
                                      ? 'bg-[#1a73e8] text-white ring-2 ring-blue-500/20 animate-pulse'
                                      : 'bg-slate-100 text-slate-400 border border-slate-200'
                                  }`}>
                                  {isPassed ? <FiCheck size={11} /> : isRejected ? <FiX size={11} /> : lvl.level}
                                </div>
                                {idx < levels.length - 1 && (
                                  <div className={`w-0.5 h-6 my-0.5 ${isPassed ? 'bg-emerald-300' : isRejected ? 'bg-rose-200' : 'bg-slate-200'
                                    }`}></div>
                                )}
                              </div>

                              {/* Step Details */}
                              <div className="flex-1 min-w-0 pt-0.5">
                                <div className="flex items-center justify-between gap-1 flex-wrap">
                                  <span className={`text-xs font-semibold leading-tight ${isCurrent ? 'text-[#1a73e8]' : isPassed ? 'text-emerald-800' : isRejected ? 'text-rose-800' : 'text-slate-600'
                                    }`}>
                                    {lvl.level_name || `Stage ${lvl.level}`}
                                  </span>
                                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${isPassed
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : isRejected
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : isCurrent
                                        ? 'bg-blue-50 text-[#1a73e8] border border-blue-200 animate-pulse'
                                        : 'bg-slate-50 text-slate-400 border border-slate-200'
                                    }`}>
                                    {isPassed ? 'Approved' : isRejected ? 'Rejected' : isCurrent ? 'Pending Review' : 'Waiting'}
                                  </span>
                                </div>

                                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                  <span>Reviewer: </span>
                                  <strong className="text-slate-700">
                                    {lvl.decided_by_name || lvl.approver_name || (lvl.approver_type === 'ROLE' ? (lvl.approver_role_name || 'Designated Role') : 'Designated Manager')}
                                  </strong>
                                </div>

                                {lvl.decided_at && (
                                  <span className="text-[10px] text-slate-400 block mt-0.5">
                                    {new Date(lvl.decided_at).toLocaleString()}
                                  </span>
                                )}
                                {lvl.decision_comment && (
                                  <div className="mt-1 p-1.5 bg-slate-50 rounded border-l-2 border-slate-300 text-[11px] text-slate-700 italic">
                                    "{lvl.decision_comment}"
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Expand Modal Button */}
                      <button
                        type="button"
                        onClick={() => setHierarchyModalRequest(selectedRequest)}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 mt-3 text-xs font-semibold text-[#1a73e8] bg-blue-50/70 hover:bg-blue-100/90 border border-blue-200/90 rounded-lg transition-all cursor-pointer shadow-2xs"
                      >
                        <FiMaximize2 size={12} />
                        <span>View Complete Managers Hierarchy</span>
                      </button>
                    </div>
                  );
                })()}

                {/* ⏱️ Approval SLA Countdown & Auto-Escalation Engine Card */}
                {(() => {
                  const sla = getSlaInfo(selectedRequest, now);
                  if (!sla || !sla.hasSla) return null;

                  return (
                    <div className={`p-3.5 sm:p-4 rounded-xl border mb-4 sm:mb-5 transition-all shadow-xs ${sla.status === 'BREACHED'
                      ? 'bg-rose-50/80 border-rose-200 ring-1 ring-rose-400/20'
                      : sla.status === 'WARNING'
                        ? 'bg-amber-50/80 border-amber-200 ring-1 ring-amber-400/20'
                        : 'bg-blue-50/50 border-blue-100'
                      }`}>
                      <div className="flex items-start gap-2.5 sm:gap-3">
                        <div className={`p-2 rounded-lg shrink-0 mt-0.5 ${sla.status === 'BREACHED'
                          ? 'bg-rose-100 text-rose-700 animate-pulse'
                          : sla.status === 'WARNING'
                            ? 'bg-amber-100 text-amber-700 animate-pulse'
                            : 'bg-blue-100 text-[#1a73e8]'
                          }`}>
                          {sla.status === 'BREACHED' ? (
                            <FiAlertTriangle size={18} />
                          ) : sla.status === 'WARNING' ? (
                            <FiClock size={18} />
                          ) : (
                            <FiClock size={18} />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <h4 className={`text-xs sm:text-[13px] font-bold m-0 leading-tight ${sla.status === 'BREACHED'
                              ? 'text-rose-900'
                              : sla.status === 'WARNING'
                                ? 'text-amber-900'
                                : 'text-slate-800'
                              }`}>
                              {sla.bannerTitle}
                            </h4>
                            {selectedRequest.status === 'PENDING' && (
                              <span className={`text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-full ${sla.status === 'BREACHED'
                                ? 'bg-rose-200/80 text-rose-800'
                                : sla.status === 'WARNING'
                                  ? 'bg-amber-200/80 text-amber-900'
                                  : 'bg-blue-100 text-blue-800'
                                }`}>
                                {sla.status === 'BREACHED' ? 'Overdue' : sla.timeFormatted}
                              </span>
                            )}
                          </div>
                          <p className={`text-[11px] sm:text-xs m-0 mt-1 leading-relaxed ${sla.status === 'BREACHED'
                            ? 'text-rose-700'
                            : sla.status === 'WARNING'
                              ? 'text-amber-800'
                              : 'text-slate-500'
                            }`}>
                            {sla.bannerMsg}
                          </p>
                        </div>
                      </div>

                      {/* Progress Bar (Only for pending requests with SLA) */}
                      {selectedRequest.status === 'PENDING' && (
                        <div className="mt-3 pt-2.5 border-t border-slate-200/60">
                          <div className="flex justify-between items-center text-[10px] sm:text-[11px] font-semibold text-slate-600 mb-1">
                            <span>Review Timeline Progress</span>
                            <span className={sla.status === 'BREACHED' ? 'text-rose-700 font-bold' : sla.status === 'WARNING' ? 'text-amber-700 font-bold' : 'text-slate-700'}>
                              {sla.status === 'BREACHED' ? '100% (Breached)' : `${sla.percentElapsed}% elapsed`}
                            </span>
                          </div>
                          <div className="w-full bg-white/90 border border-slate-200 rounded-full h-2 overflow-hidden p-0.5">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${sla.status === 'BREACHED'
                                ? 'bg-rose-500 w-full animate-pulse'
                                : sla.status === 'WARNING'
                                  ? 'bg-amber-500 animate-pulse'
                                  : 'bg-[#1a73e8]'
                                }`}
                              style={{ width: `${sla.status === 'BREACHED' ? 100 : Math.max(5, sla.percentElapsed)}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Detailed SLA Configuration Grid */}
                      <div className="mt-3 pt-2.5 border-t border-slate-200/60 grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">SLA Window:</span>
                          <span className="font-semibold text-slate-800">{sla.hoursLimit} Hours</span>
                        </div>
                        {sla.deadline && (
                          <div>
                            <span className="text-slate-500 block">SLA Deadline:</span>
                            <span className="font-semibold text-slate-800">
                              {sla.deadline.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, {sla.deadline.toLocaleDateString()}
                            </span>
                          </div>
                        )}
                        {selectedRequest.escalate_user_name && (
                          <div className="col-span-2">
                            <span className="text-slate-500 block">Auto-Escalation Target:</span>
                            <span className="font-semibold text-slate-800">
                              {selectedRequest.escalate_user_name}
                            </span>
                          </div>
                        )}
                        {selectedRequest.original_approver_name && (
                          <div className="col-span-2 bg-rose-100/70 p-2 rounded-lg border border-rose-200/80">
                            <span className="text-rose-800 font-semibold block text-[11px]">
                              ⚠️ Reassigned Due to SLA Breach:
                            </span>
                            <span className="text-rose-700 text-[11px]">
                              Originally assigned to <strong>{selectedRequest.original_approver_name}</strong>
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Sender Details / Approver Details */}
                {activeTab !== 'sent' && (
                  <div className="flex justify-between items-center py-2.5 sm:py-3 border-b border-slate-100 text-xs sm:text-[13px] gap-2">
                    <span className="text-slate-500 font-medium shrink-0">Requested By:</span>
                    <span className="text-slate-700 font-medium text-right break-all">
                      {selectedRequest.requester_firstname} {selectedRequest.requester_lastname} ({selectedRequest.requester_email})
                    </span>
                  </div>
                )}

                {activeTab === 'sent' && (
                  <div className="flex justify-between items-center py-2.5 sm:py-3 border-b border-slate-100 text-xs sm:text-[13px] gap-2">
                    <span className="text-slate-500 font-medium shrink-0">Assigned Approver:</span>
                    <span className="text-slate-700 font-medium text-right break-all">{selectedRequest.approver_name || 'System Default'}</span>
                  </div>
                )}

                <div className="flex justify-between items-center py-2.5 sm:py-3 border-b border-slate-100 text-xs sm:text-[13px] gap-2">
                  <span className="text-slate-500 font-medium shrink-0">Request Time:</span>
                  <span className="text-slate-700 font-medium text-right">
                    {new Date(selectedRequest.created_at).toLocaleString()}
                  </span>
                </div>

                {!isSelectedCombo && selectedRequest.doc_size > 0 && (
                  <div className="flex justify-between items-center py-2.5 sm:py-3 border-b border-slate-100 text-xs sm:text-[13px] gap-2">
                    <span className="text-slate-500 font-medium shrink-0">File Size:</span>
                    <span className="text-slate-700 font-medium text-right">{formatSize(selectedRequest.doc_size)}</span>
                  </div>
                )}

                {/* Status & Resolution fields for already resolved items (sent / history tabs) */}
                {activeTab !== 'inbox' && (
                  <>
                    <div className="flex justify-between items-center py-2.5 sm:py-3 border-b border-slate-100 text-xs sm:text-[13px] gap-2">
                      <span className="text-slate-500 font-medium shrink-0">Current Status:</span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${getStatusBadgeClass(selectedRequest.status)}`}>
                        {selectedRequest.status}
                      </span>
                    </div>
                    {selectedRequest.resolved_at && (
                      <div className="flex justify-between items-center py-2.5 sm:py-3 border-b border-slate-100 text-xs sm:text-[13px] gap-2">
                        <span className="text-slate-500 font-medium shrink-0">Resolved At:</span>
                        <span className="text-slate-700 font-medium text-right">
                          {new Date(selectedRequest.resolved_at).toLocaleString()}
                        </span>
                      </div>
                    )}
                    {selectedRequest.decision_comment && (
                      <div className="mt-4 sm:mt-5 p-3 bg-slate-50 rounded-lg border-l-[3px] border-slate-300">
                        <span className="text-xs font-bold text-slate-500 block mb-1">Approver Comment:</span>
                        <span className="text-xs sm:text-[13px] text-slate-700 italic">"{selectedRequest.decision_comment}"</span>
                      </div>
                    )}
                  </>
                )}

                {/* Actions panel only for Pending inbox tab */}
                {activeTab === 'inbox' && (
                  <>
                    <div className="mt-5 sm:mt-6">
                      <label className="flex items-center text-xs sm:text-[13px] font-semibold text-slate-600 mb-2">
                        <FiMessageSquare size={14} className="mr-1.5 text-slate-500" />
                        Decision Feedback / Comment (Optional)
                      </label>
                      <textarea
                        className="w-full p-2.5 sm:p-3 text-xs sm:text-[13px] border border-slate-300 rounded-lg outline-none box-border font-sans resize-none focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all bg-white text-slate-800 placeholder:text-slate-400"
                        rows={4}
                        placeholder="Enter comments explaining approval or rejection details..."
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3 mt-5 sm:mt-6 shrink-0">
                      <button
                        onClick={() => handleDecision(selectedRequest.id, 'REJECTED')}
                        disabled={submitting}
                        className="flex-1 text-white border-none rounded-lg p-2.5 sm:p-3 text-xs sm:text-[13px] font-semibold cursor-pointer flex items-center justify-center gap-1.5 shadow-xs bg-[#d93025] hover:bg-[#c5221f] transition-colors disabled:opacity-50 disabled:cursor-not-allowed outline-none active:scale-[0.98]"
                      >
                        <FiX size={15} /> Reject Request
                      </button>
                      <button
                        onClick={() => handleDecision(selectedRequest.id, 'APPROVED')}
                        disabled={submitting}
                        className="flex-1 text-white border-none rounded-lg p-2.5 sm:p-3 text-xs sm:text-[13px] font-semibold cursor-pointer flex items-center justify-center gap-1.5 shadow-xs bg-[#0f9d58] hover:bg-[#0d8a4d] transition-colors disabled:opacity-50 disabled:cursor-not-allowed outline-none active:scale-[0.98]"
                      >
                        <FiCheck size={15} />
                        {selectedRequest.total_levels > 1 && selectedRequest.current_level < selectedRequest.total_levels
                          ? `Approve Stage ${selectedRequest.current_level} ➔`
                          : (selectedRequest.total_levels > 1 ? `Approve Final Stage (${selectedRequest.total_levels})` : 'Approve Action')}
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })() : (
            <div className="flex flex-col justify-center items-center flex-1 p-8 sm:p-10 text-center">
              <FiFileText size={48} className="text-slate-300 mb-4" />
              <p className="text-slate-500 text-xs sm:text-sm m-0">Select a request from the list to review tracking details.</p>
            </div>
          )}
        </div>
      </div>

      {/* 🌟 Rich Approval Hierarchy & Managers Workflow Modal */}
      {hierarchyModalRequest && (() => {
        const modalMeta = getParsedMeta(hierarchyModalRequest);
        const isCombo = modalMeta?.is_combo || (Array.isArray(modalMeta?.items) && modalMeta.items.length > 1);
        const resourceName = isCombo
          ? (modalMeta.summary_name || `Batch (${modalMeta.items?.length || modalMeta.total_items} items)`)
          : (hierarchyModalRequest.doc_name || hierarchyModalRequest.folder_name || modalMeta?.filename || modalMeta?.name || 'Resource');

        let levels = [];
        if (hierarchyModalRequest.levels_snapshot) {
          try {
            levels = typeof hierarchyModalRequest.levels_snapshot === 'string'
              ? JSON.parse(hierarchyModalRequest.levels_snapshot)
              : hierarchyModalRequest.levels_snapshot;
          } catch (e) { }
        }

        if (!Array.isArray(levels) || levels.length === 0) {
          levels = [{
            level: 1,
            level_name: "Primary Review",
            approver_name: hierarchyModalRequest.approver_name || 'Designated Approver',
            approver_type: hierarchyModalRequest.approver_type || 'SPECIFIC_USER',
            approver_email: hierarchyModalRequest.approver_email || null,
            status: hierarchyModalRequest.status,
            decided_at: hierarchyModalRequest.resolved_at,
            decision_comment: hierarchyModalRequest.decision_comment,
            decided_by_name: hierarchyModalRequest.approver_name
          }];
        }

        const currentLevelNum = hierarchyModalRequest.current_level || 1;
        const isPendingInbox = activeTab === 'inbox' && hierarchyModalRequest.status === 'PENDING';

        return (
          <div
            className="fixed inset-0 z-[2500] flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
            onClick={() => setHierarchyModalRequest(null)}
          >
            <div
              className="bg-white rounded-2xl sm:rounded-[24px] shadow-2xl border border-slate-200/90 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100 bg-slate-50/50 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200/80 text-[#1a73e8] flex items-center justify-center shrink-0">
                    <FiLayers size={19} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 m-0 leading-tight truncate">
                      Approval Hierarchy & Workflow
                    </h3>
                    <p className="text-xs text-slate-500 m-0 mt-0.5 truncate">
                      Track sequential reviewer stages, assigned managers, and decision status.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setHierarchyModalRequest(null)}
                  className="w-8 h-8 rounded-full bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer shrink-0 ml-3"
                  title="Close modal"
                >
                  <FiX size={15} />
                </button>
              </div>

              {/* Modal Scrollable Content */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 flex flex-col gap-5">
                {/* Resource & Overview Summary Card */}
                <div className="p-4 rounded-xl bg-gradient-to-r from-slate-50 to-blue-50/30 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 rounded-lg bg-white border border-slate-200 text-slate-600 shrink-0 mt-0.5">
                      {isCombo ? (
                        <FiLayers size={18} className="text-indigo-600" />
                      ) : hierarchyModalRequest.resource_type === 'FOLDER' ? (
                        <FiFolder size={18} className="text-amber-500" />
                      ) : (
                        <FiFileText size={18} className="text-blue-600" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                        Target Resource
                      </span>
                      <h4 className="text-sm sm:text-[15px] font-bold text-slate-900 m-0 truncate" title={resourceName}>
                        {resourceName}
                      </h4>
                      <div className="flex items-center gap-2 mt-1 text-xs text-slate-500 flex-wrap">
                        <span className="flex items-center gap-1 font-semibold text-slate-700">
                          Action: {renderActionType(hierarchyModalRequest.action_type)}
                        </span>
                        <span>•</span>
                        <span>Requested by <strong className="text-slate-800">{hierarchyModalRequest.requester_firstname} {hierarchyModalRequest.requester_lastname}</strong></span>
                      </div>
                    </div>
                  </div>

                  {/* Overall Status Badge */}
                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/60">
                    <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${getStatusBadgeClass(hierarchyModalRequest.status)}`}>
                      {hierarchyModalRequest.status}
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">
                      Stage {currentLevelNum} of {hierarchyModalRequest.total_levels || levels.length}
                    </span>
                  </div>
                </div>

                {/* Sequential Pipeline Stepper */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs sm:text-sm font-bold text-slate-800 m-0 flex items-center gap-1.5">
                      <FiUserCheck size={16} className="text-[#1a73e8]" />
                      Reviewers & Managers Sequence ({levels.length} Stage{levels.length > 1 ? 's' : ''})
                    </h4>
                    <span className="text-xs text-slate-400 font-medium">
                      Sequential progression
                    </span>
                  </div>

                  <div className="flex flex-col gap-3">
                    {levels.map((lvl, idx) => {
                      const isPassed = lvl.status === 'APPROVED';
                      const isRejected = lvl.status === 'REJECTED';
                      const isCurrent = lvl.status === 'PENDING' || (!isPassed && !isRejected && lvl.level === currentLevelNum);
                      const isWaiting = !isPassed && !isRejected && !isCurrent;

                      return (
                        <div
                          key={idx}
                          className={`rounded-xl border p-4 transition-all relative ${isCurrent
                            ? 'bg-blue-50/40 border-blue-300 ring-2 ring-blue-500/10 shadow-xs'
                            : isPassed
                              ? 'bg-emerald-50/20 border-emerald-200'
                              : isRejected
                                ? 'bg-rose-50/30 border-rose-200'
                                : 'bg-white border-slate-200 opacity-80'
                            }`}
                        >
                          <div className="flex items-start gap-3.5">
                            {/* Step Badge */}
                            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-all shadow-xs ${isPassed
                              ? 'bg-[#0f9d58] text-white'
                              : isRejected
                                ? 'bg-[#d93025] text-white'
                                : isCurrent
                                  ? 'bg-[#1a73e8] text-white ring-4 ring-blue-500/20 animate-pulse'
                                  : 'bg-slate-100 text-slate-500 border border-slate-300'
                              }`}>
                              {isPassed ? <FiCheck size={14} /> : isRejected ? <FiX size={14} /> : lvl.level}
                            </div>

                            {/* Main Stage Info */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-sm text-slate-900">
                                    {lvl.level_name || `Stage ${lvl.level} Review`}
                                  </span>
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                                    Level {lvl.level}
                                  </span>
                                </div>

                                {/* Stage Status Chip */}
                                <span className={`text-[10.5px] font-bold px-2.5 py-0.5 rounded-full ${isPassed
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  : isRejected
                                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                    : isCurrent
                                      ? 'bg-blue-100 text-[#1a73e8] border border-blue-200 animate-pulse'
                                      : 'bg-slate-100 text-slate-500 border border-slate-200'
                                  }`}>
                                  {isPassed ? '✓ Approved' : isRejected ? '✕ Rejected' : isCurrent ? '⏳ Currently In Review' : '⏸️ Waiting'}
                                </span>
                              </div>

                              {/* Reviewer / Manager Details */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs text-slate-600 mt-2 p-2.5 bg-white rounded-lg border border-slate-200/80">
                                <div className="flex items-center gap-2">
                                  <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-[10px] shrink-0">
                                    {(lvl.approver_name || 'M')[0].toUpperCase()}
                                  </div>
                                  <div>
                                    <span className="text-slate-400 text-[11px] block">Assigned Reviewer / Manager:</span>
                                    <strong className="text-slate-800 font-semibold">
                                      {lvl.approver_name || (lvl.approver_type === 'ROLE' ? (lvl.approver_role_name || 'Designated Role') : 'Designated Manager')}
                                    </strong>
                                    {lvl.approver_email && (
                                      <span className="text-slate-400 text-[11px] ml-1.5">({lvl.approver_email})</span>
                                    )}
                                  </div>
                                </div>

                                <span className="text-[10.5px] font-medium text-slate-500 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 self-start sm:self-center">
                                  Type: {lvl.approver_type || 'SPECIFIC_USER'}
                                </span>
                              </div>

                              {/* Decision Comment / Reason */}
                              {lvl.decision_comment && (
                                <div className="mt-2 p-2.5 bg-slate-50 rounded-lg border-l-[3px] border-[#1a73e8] text-xs text-slate-700 italic">
                                  <span className="font-semibold text-slate-500 not-italic block text-[10px] uppercase mb-0.5">
                                    Reviewer Note ({lvl.decided_by_name || 'Approver'}):
                                  </span>
                                  "{lvl.decision_comment}"
                                </div>
                              )}

                              {/* Timestamp */}
                              {lvl.decided_at && (
                                <div className="flex items-center gap-1 text-[10.5px] text-slate-400 mt-1.5">
                                  <FiClock size={11} />
                                  <span>Decided on {new Date(lvl.decided_at).toLocaleString()}</span>
                                </div>
                              )}

                              {/* SLA Auto-Escalation Target */}
                              {lvl.escalation_after_hours && (
                                <div className="mt-1.5 text-[11px] text-slate-500 flex items-center gap-1">
                                  <FiClock size={11} className="text-amber-600" />
                                  <span>Auto-escalates after <strong>{lvl.escalation_after_hours}h</strong> to <strong>{lvl.escalate_user_name || 'Designated Manager'}</strong></span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Decision Box inside Modal (if pending in inbox) */}
                {isPendingInbox && (
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex flex-col gap-3">
                    <h4 className="text-xs font-bold text-slate-800 m-0 flex items-center gap-1.5">
                      <FiMessageSquare size={14} className="text-[#1a73e8]" />
                      Submit Decision for Level {currentLevelNum}
                    </h4>
                    <textarea
                      className="w-full p-2.5 text-xs border border-slate-300 rounded-lg outline-none bg-white text-slate-800 focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] resize-none"
                      rows={2}
                      placeholder="Optional remarks explaining your decision..."
                      value={modalComment}
                      onChange={(e) => setModalComment(e.target.value)}
                    />
                    <div className="flex items-center gap-2.5 justify-end">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleDecision(hierarchyModalRequest.id, 'REJECTED', modalComment)}
                        className="px-4 py-2 text-xs font-semibold text-white bg-[#d93025] hover:bg-[#c5221f] rounded-lg border-none cursor-pointer flex items-center gap-1.5 shadow-xs transition-all active:scale-98"
                      >
                        <FiX size={14} />
                        <span>Reject Request</span>
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleDecision(hierarchyModalRequest.id, 'APPROVED', modalComment)}
                        className="px-4 py-2 text-xs font-bold text-white bg-[#0f9d58] hover:bg-[#0d8a4d] rounded-lg border-none cursor-pointer flex items-center gap-1.5 shadow-xs transition-all active:scale-98"
                      >
                        <FiCheck size={14} />
                        <span>
                          {hierarchyModalRequest.total_levels > 1 && hierarchyModalRequest.current_level < hierarchyModalRequest.total_levels
                            ? `Approve Stage ${hierarchyModalRequest.current_level} ➔`
                            : 'Approve Final Stage'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-5 sm:px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between shrink-0">
                <span className="text-xs text-slate-500">
                  Request ID #{hierarchyModalRequest.id}
                </span>
                <button
                  type="button"
                  onClick={() => setHierarchyModalRequest(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer transition-colors shadow-2xs"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

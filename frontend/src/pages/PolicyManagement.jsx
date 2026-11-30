// frontend/src/pages/PolicyManagement.jsx
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  FiPlus, 
  FiTrash2, 
  FiEdit, 
  FiToggleLeft, 
  FiToggleRight, 
  FiSearch, 
  FiCopy,
  FiShare2,
  FiDownload,
  FiPrinter,
  FiEye,
  FiUpload,
  FiEdit2,
  FiActivity,
  FiLayers,
  FiShield,
  FiClock,
  FiX,
  FiCheckCircle,
  FiFolder,
  FiFileText,
  FiUser,
  FiAlertCircle
} from 'react-icons/fi';

export default function PolicyManagement({ axiosInstance, toast }) {
  const navigate = useNavigate();
  const [policies, setPolicies] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [policyTypeFilter, setPolicyTypeFilter] = useState('ALL'); // 'ALL' | 'DOCUMENT' | 'TEMPLATE'
  const [loading, setLoading] = useState(true);
  const [detailsPolicy, setDetailsPolicy] = useState(null);

  const fetchPolicies = async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get('/api/approvals/policies');
      setPolicies(res.data || []);
    } catch (err) {
      console.error("Error fetching policies:", err);
      toast.error("Failed to load approval policies.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPolicies();
  }, []);

  const handleToggleActive = async (policyId, currentStatus) => {
    try {
      await axiosInstance.put(`/api/approvals/policies/${policyId}/toggle`, {
        is_active: !currentStatus
      });
      toast.success(`Policy ${!currentStatus ? 'activated' : 'deactivated'} successfully.`);
      fetchPolicies();
    } catch (err) {
      console.error("Error toggling policy active state:", err);
      toast.error("Failed to update policy status.");
    }
  };

  const handleDeletePolicy = async (policyId) => {
    if (!window.confirm("Are you sure you want to delete this approval policy?")) return;
    try {
      await axiosInstance.delete(`/api/approvals/policies/${policyId}`);
      toast.success("Policy deleted successfully.");
      fetchPolicies();
    } catch (err) {
      console.error("Error deleting policy:", err);
      toast.error("Failed to delete policy.");
    }
  };

  const handleClonePolicy = (policy) => {
    if (policy.is_template_policy) {
      navigate('/approvals/policies/new-template', { state: { cloneFrom: policy } });
    } else {
      navigate('/approvals/policies/new', { state: { cloneFrom: policy } });
    }
  };

  const handleEditPolicy = (policy) => {
    if (policy.is_template_policy) {
      navigate(`/approvals/policies/edit-template/${policy.id}`, { state: { policy } });
    } else {
      navigate(`/approvals/policies/edit/${policy.id}`, { state: { policy } });
    }
  };

  const docCount = policies.filter(p => !p.is_template_policy).length;
  const templateCount = policies.filter(p => !!p.is_template_policy).length;

  const filteredPolicies = policies.filter(p => {
    // Type Filter
    if (policyTypeFilter === 'DOCUMENT' && p.is_template_policy) return false;
    if (policyTypeFilter === 'TEMPLATE' && !p.is_template_policy) return false;

    // Search Query
    const query = searchQuery.toLowerCase();
    const targetSummary = (p.target_summary || '').toLowerCase();
    return (
      p.policy_name.toLowerCase().includes(query) ||
      (p.scope_code || '').toLowerCase().includes(query) ||
      (p.action_type || '').toLowerCase().includes(query) ||
      targetSummary.includes(query)
    );
  });

  const getScopeLabel = (p) => {
    if (p.scope_code === 'RESOURCE') {
      const resName = p.scope_file_name || p.scope_folder_name;
      return resName ? `Resource: ${resName}` : `Resource (ID: ${p.scope_ref_id})`;
    } else if (p.scope_code === 'TEAM') {
      return p.scope_team_name ? `Team: ${p.scope_team_name}` : `Team (ID: ${p.scope_ref_id})`;
    } else if (p.scope_code === 'ROLE') {
      return p.scope_role_name ? `Role: ${p.scope_role_name}` : `Role (ID: ${p.scope_ref_id})`;
    } else if (p.scope_code === 'USER') {
      return p.scope_user_name ? `User: ${p.scope_user_name}` : `User (ID: ${p.scope_ref_id})`;
    }
    return p.scope_code;
  };

  const getApproverDisplay = (p) => {
    let levels = [];
    if (p.approval_levels) {
      try {
        levels = typeof p.approval_levels === 'string' ? JSON.parse(p.approval_levels) : p.approval_levels;
      } catch (e) {}
    }

    if (Array.isArray(levels) && levels.length > 1) {
      const summaryChain = levels.map((l, i) => `${i + 1}. ${l.level_name || l.approver_type}`).join(' ➔ ');
      return (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="bg-blue-50 text-[#1a73e8] border border-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap">
              {levels.length} Stages
            </span>
            <span className="text-xs font-semibold text-slate-700 truncate max-w-[160px]" title={summaryChain}>
              {levels[0].level_name || 'Stage 1'} ➔ ...
            </span>
          </div>
          <span className="text-[10px] text-slate-400 truncate max-w-[200px]" title={summaryChain}>
            {summaryChain}
          </span>
        </div>
      );
    }

    if (p.approver_type === 'SPECIFIC_USER') {
      return p.approver_user_name ? `User: ${p.approver_user_name}` : `User (ID: ${p.approver_ref})`;
    } else if (p.approver_type === 'ROLE') {
      return p.approver_role_name ? `Role: ${p.approver_role_name}` : `Role (ID: ${p.approver_ref})`;
    } else if (p.approver_type === 'TEAM_LEAD') {
      return 'Team Lead';
    } else if (p.approver_type === 'MANAGER_OF_REQUESTER') {
      return 'Reporting Manager';
    } else if (p.approver_type === 'MANAGER_OF_MANAGER') {
      return 'Skip-Level Manager';
    }
    return p.approver_type || 'Designated Approver';
  };

  /* Helper to render Action Type with distinct icon (normal text, no chips) */
  const renderActionType = (actionType) => {
    const act = (actionType || '').toUpperCase().trim();
    let icon = <FiActivity size={14} className="shrink-0 text-slate-500" />;

    switch (act) {
      case 'SHARE':
        icon = <FiShare2 size={14} className="shrink-0 text-blue-600" />;
        break;
      case 'DOWNLOAD':
        icon = <FiDownload size={14} className="shrink-0 text-emerald-600" />;
        break;
      case 'DELETE':
        icon = <FiTrash2 size={14} className="shrink-0 text-rose-600" />;
        break;
      case 'PRINT':
        icon = <FiPrinter size={14} className="shrink-0 text-purple-600" />;
        break;
      case 'PREVIEW':
      case 'VIEW':
        icon = <FiEye size={14} className="shrink-0 text-amber-600" />;
        break;
      case 'UPLOAD':
        icon = <FiUpload size={14} className="shrink-0 text-teal-600" />;
        break;
      case 'EDIT':
      case 'UPDATE':
        icon = <FiEdit2 size={14} className="shrink-0 text-indigo-600" />;
        break;
      default:
        icon = <FiActivity size={14} className="shrink-0 text-slate-500" />;
        break;
    }

    return (
      <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-700">
        {icon}
        <span>{actionType}</span>
      </span>
    );
  };

  return (
    <div className="flex-1 min-h-0 w-full bg-[#F8FAFC] p-3 sm:p-5 md:p-6 lg:px-10 lg:py-6 pb-16 sm:pb-8 overflow-y-auto font-sans box-border">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4 mb-4 sm:mb-6 shrink-0">
        <div>
          <h1 className="text-sm sm:text-base md:text-[18px] font-semibold text-slate-800 m-0 leading-tight">
            Approval Policies
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 m-0">
            Define no-code triggers and constraints for document and template governance.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button 
            onClick={() => navigate('/approvals/policies/new')}
            className="inline-flex items-center justify-center gap-1.5 bg-[#1a73e8] hover:bg-[#1557b0] text-white px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-xs sm:text-[13px] font-medium transition-colors shadow-xs border-none cursor-pointer outline-none shrink-0 active:scale-95"
            title="Create policy for regular files and folders"
          >
            <FiPlus size={15} /> New Policy
          </button>
          <button 
            onClick={() => navigate('/approvals/policies/new-template')}
            className="inline-flex items-center justify-center gap-1.5 bg-[#1a73e8] hover:bg-[#1557b0] text-white px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-xs sm:text-[13px] font-medium transition-colors shadow-xs border-none cursor-pointer outline-none shrink-0 active:scale-95"
            title="Create policy for template folders and individual templates"
          >
            <FiLayers size={14} /> Template Policy
          </button>
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 sm:mb-6 shrink-0">
        {/* Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200/80 w-fit">
          <button
            onClick={() => setPolicyTypeFilter('ALL')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold border-none cursor-pointer transition-all ${
              policyTypeFilter === 'ALL'
                ? 'bg-white text-slate-800 shadow-xs'
                : 'bg-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            All Policies ({policies.length})
          </button>
          <button
            onClick={() => setPolicyTypeFilter('DOCUMENT')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold border-none cursor-pointer transition-all ${
              policyTypeFilter === 'DOCUMENT'
                ? 'bg-white text-[#1a73e8] shadow-xs'
                : 'bg-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Document Policies ({docCount})
          </button>
          <button
            onClick={() => setPolicyTypeFilter('TEMPLATE')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold border-none cursor-pointer transition-all ${
              policyTypeFilter === 'TEMPLATE'
                ? 'bg-white text-[#1a73e8] shadow-xs'
                : 'bg-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Template Policies ({templateCount})
          </button>
        </div>

        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
          <input 
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg outline-none bg-white text-slate-800 placeholder:text-slate-400 shadow-xs focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all box-border"
            type="text"
            placeholder="Search policies, scopes, targets..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Content Area */}
      {loading ? (
        <div className="flex justify-center items-center py-12">
          <div className="border-[3px] border-slate-100 border-t-[#1a73e8] rounded-full w-[30px] h-[30px] animate-spin"></div>
        </div>
      ) : filteredPolicies.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 sm:p-10 text-center">
          <p className="text-slate-500 text-xs sm:text-sm m-0">
            {searchQuery || policyTypeFilter !== 'ALL'
              ? "No policies match the selected filter."
              : "No policies configured yet. Click \"New Policy\" or \"Template Policy\" to create one."}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden">
          {/* Desktop & Tablet Table View - Compact 5 Columns, No Horizontal Scrollbar */}
          <div className="hidden md:block w-full">
            <table className="w-full border-collapse text-left table-auto">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3 text-left">Policy Name & Targets</th>
                  <th className="px-3 py-3 text-left">Scope Level</th>
                  <th className="px-3 py-3 text-left">Monitored Action</th>
                  <th className="px-3 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPolicies.map((p) => {
                  const scopeLabel = getScopeLabel(p);
                  let stageCount = 1;
                  if (p.approval_levels) {
                    try {
                      const lvls = typeof p.approval_levels === 'string' ? JSON.parse(p.approval_levels) : p.approval_levels;
                      if (Array.isArray(lvls)) stageCount = lvls.length;
                    } catch (e) {}
                  }

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      {/* Name & Target Column */}
                      <td className="px-4 py-3 text-xs sm:text-sm font-medium text-slate-800">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span 
                              onClick={() => setDetailsPolicy(p)}
                              className="font-semibold text-slate-800 hover:text-[#1a73e8] cursor-pointer transition-colors"
                              title="Click to view full policy details"
                            >
                              {p.policy_name}
                            </span>
                            {p.is_template_policy ? (
                              <span className="inline-flex items-center gap-1 bg-blue-50 text-[#1a73e8] border border-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                                <FiLayers size={10} /> Template
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-600 text-[10px] font-medium px-1.5 py-0.5 rounded-full">
                                Document
                              </span>
                            )}
                            <span className="text-[10px] font-semibold text-blue-700 bg-blue-50/80 px-1.5 py-0.5 rounded">
                              {stageCount} Stage{stageCount > 1 ? 's' : ''}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-500 truncate max-w-xs" title={p.is_template_policy ? (p.target_summary || 'Selected Templates') : `Applies to: ${p.resource_type}`}>
                            {p.is_template_policy ? (p.target_summary || 'Selected Templates') : `Target: ${p.resource_type}`}
                          </span>
                        </div>
                      </td>

                      {/* Scope Level Column */}
                      <td className="px-3 py-3 text-xs text-slate-600">
                        <span className="inline-block px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-700">
                          {scopeLabel}
                        </span>
                      </td>

                      {/* Action Type Column */}
                      <td className="px-3 py-3 text-xs">
                        {renderActionType(p.action_type)}
                      </td>

                      {/* Status Column */}
                      <td className="px-3 py-3 text-xs text-center">
                        <button 
                          onClick={() => handleToggleActive(p.id, p.is_active)}
                          className="bg-transparent border-none cursor-pointer p-0 inline-flex items-center justify-center outline-none"
                          title={p.is_active ? "Deactivate Policy" : "Activate Policy"}
                        >
                          {p.is_active ? (
                            <FiToggleRight size={26} className="text-[#1a73e8]" />
                          ) : (
                            <FiToggleLeft size={26} className="text-slate-300" />
                          )}
                        </button>
                      </td>

                      {/* Actions Column */}
                      <td className="px-4 py-3 text-xs text-right">
                        <div className="flex items-center justify-end gap-1 sm:gap-2">
                          <button 
                            className="bg-transparent border-none cursor-pointer p-1.5 rounded-lg hover:bg-blue-50 flex items-center transition-colors text-slate-500 hover:text-[#1a73e8] outline-none" 
                            onClick={() => setDetailsPolicy(p)} 
                            title="View Policy Details"
                          >
                            <FiEye size={16} />
                          </button>
                          <button 
                            className="bg-transparent border-none cursor-pointer p-1.5 rounded-lg hover:bg-slate-100 flex items-center transition-colors text-slate-500 hover:text-slate-800 outline-none" 
                            onClick={() => handleEditPolicy(p)} 
                            title="Edit Policy"
                          >
                            <FiEdit size={15} />
                          </button>
                          <button 
                            className="bg-transparent border-none cursor-pointer p-1.5 rounded-lg hover:bg-blue-50 flex items-center transition-colors text-[#1a73e8] hover:text-[#1557b0] outline-none" 
                            onClick={() => handleClonePolicy(p)} 
                            title="Clone Policy"
                          >
                            <FiCopy size={15} />
                          </button>
                          <button 
                            className="bg-transparent border-none cursor-pointer p-1.5 rounded-lg hover:bg-red-50 flex items-center transition-colors text-[#d93025] hover:text-[#b3261e] outline-none" 
                            onClick={() => handleDeletePolicy(p.id)} 
                            title="Delete Policy"
                          >
                            <FiTrash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List View (< md) */}
          <div className="block md:hidden divide-y divide-slate-100">
            {filteredPolicies.map((p) => {
              const scopeLabel = getScopeLabel(p);
              const approverDisplay = getApproverDisplay(p);

              return (
                <div key={p.id} className="p-4 flex flex-col gap-2.5">
                  {/* Title & Status */}
                  <div className="flex justify-between items-start gap-2">
                    <span 
                      onClick={() => setDetailsPolicy(p)}
                      className="text-sm font-semibold text-slate-800 break-words flex-1 cursor-pointer hover:text-[#1a73e8]"
                    >
                      {p.policy_name}
                    </span>
                    <button 
                      onClick={() => handleToggleActive(p.id, p.is_active)}
                      className="bg-transparent border-none cursor-pointer p-0 flex items-center outline-none shrink-0"
                      title={p.is_active ? "Deactivate Policy" : "Activate Policy"}
                    >
                      {p.is_active ? (
                        <FiToggleRight size={26} className="text-[#1a73e8]" />
                      ) : (
                        <FiToggleLeft size={26} className="text-slate-300" />
                      )}
                    </button>
                  </div>

                  {/* Badges & Meta */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {p.is_template_policy ? (
                      <span className="inline-flex items-center gap-1 bg-blue-50 text-[#1a73e8] border border-blue-200 text-[11px] font-bold px-2 py-0.5 rounded-md">
                        <FiLayers size={11} /> Template Policy
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-600">
                        Document
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-600">
                      {scopeLabel}
                    </span>
                    {renderActionType(p.action_type)}
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-50 text-slate-500 border border-slate-200 truncate max-w-[200px]">
                      {p.is_template_policy ? (p.target_summary || 'Templates') : p.resource_type}
                    </span>
                  </div>

                  {/* Approver row */}
                  <div className="text-xs text-slate-500 flex items-center gap-1">
                    <span className="font-medium text-slate-600">Approver:</span>
                    <span className="text-slate-700 truncate">{approverDisplay}</span>
                  </div>

                  {/* Action buttons */}
                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-50 mt-1">
                    <button 
                      onClick={() => setDetailsPolicy(p)} 
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-blue-50 hover:bg-blue-100 rounded-md border-none cursor-pointer transition-colors"
                    >
                      <FiEye size={13} /> Details
                    </button>
                    <button 
                      onClick={() => handleEditPolicy(p)} 
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md border-none cursor-pointer transition-colors"
                    >
                      <FiEdit size={13} /> Edit
                    </button>
                    <button 
                      onClick={() => handleClonePolicy(p)} 
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1a73e8] bg-blue-50 hover:bg-blue-100 rounded-md border-none cursor-pointer transition-colors"
                    >
                      <FiCopy size={13} /> Clone
                    </button>
                    <button 
                      onClick={() => handleDeletePolicy(p.id)} 
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#d93025] bg-red-50 hover:bg-red-100 rounded-md border-none cursor-pointer transition-colors"
                    >
                      <FiTrash2 size={13} /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =========================================================
         COMPREHENSIVE POLICY DETAILS MODAL
      ========================================================= */}
      {detailsPolicy && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[10000] p-4">
          <div className="bg-white rounded-2xl w-full max-w-xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in duration-150 flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 shrink-0 bg-slate-50/50">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1a73e8] flex items-center justify-center shrink-0 border border-blue-200/60">
                  <FiShield size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 m-0 leading-tight truncate">
                      {detailsPolicy.policy_name}
                    </h3>
                    {detailsPolicy.is_template_policy ? (
                      <span className="inline-flex items-center gap-1 bg-blue-50 text-[#1a73e8] border border-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                        <FiLayers size={10} /> Template Policy
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 text-[10px] font-medium px-2 py-0.5 rounded-full">
                        Document Policy
                      </span>
                    )}
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${detailsPolicy.is_active ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'}`}>
                      {detailsPolicy.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 m-0">
                    Policy Configuration & Review Pipeline Specifications
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDetailsPolicy(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer bg-transparent border-none transition-colors"
                title="Close"
              >
                <FiX size={18} />
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
              {/* Section 1: Governance Scope & Action */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/70 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block mb-1">
                    Monitored Action
                  </span>
                  <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                    {renderActionType(detailsPolicy.action_type)}
                  </div>
                </div>

                <div>
                  <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block mb-1">
                    Governance Scope
                  </span>
                  <span className="font-semibold text-slate-800 bg-white px-2 py-1 rounded border border-slate-200 inline-block">
                    {getScopeLabel(detailsPolicy)}
                  </span>
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-slate-200/60">
                  <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block mb-1">
                    Protected Target(s)
                  </span>
                  <div className="font-medium text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200">
                    {detailsPolicy.is_template_policy ? (
                      <div className="flex items-center gap-2 text-slate-800">
                        <FiFolder size={14} className="text-amber-500 shrink-0" />
                        <span>{detailsPolicy.target_summary || 'All configured templates and folders'}</span>
                      </div>
                    ) : (
                      <span>Resource Type: <strong>{detailsPolicy.resource_type}</strong> (Inheritance: {detailsPolicy.inheritance_mode || 'Inherit to children'})</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Section 2: Sequential Approval Hierarchy Pipeline */}
              <div>
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-2.5">
                  Approval Pipeline Stages
                </span>

                <div className="flex flex-col gap-2.5">
                  {(() => {
                    let lvls = [];
                    if (detailsPolicy.approval_levels) {
                      try {
                        lvls = typeof detailsPolicy.approval_levels === 'string' ? JSON.parse(detailsPolicy.approval_levels) : detailsPolicy.approval_levels;
                      } catch (e) {}
                    }
                    if (!Array.isArray(lvls) || lvls.length === 0) {
                      lvls = [{
                        level: 1,
                        level_name: 'Primary Review',
                        approver_type: detailsPolicy.approver_type,
                        approver_ref: detailsPolicy.approver_ref,
                        escalation_after_hours: detailsPolicy.escalation_after_hours,
                        escalate_to_user_id: detailsPolicy.escalate_to_user_id
                      }];
                    }

                    return lvls.map((lvl, idx) => (
                      <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-[#1a73e8] text-white flex items-center justify-center text-[10px] font-black shrink-0">
                              {idx + 1}
                            </span>
                            <span className="font-bold text-slate-800 text-xs sm:text-[13px]">
                              {lvl.level_name || `Stage ${idx + 1} Review`}
                            </span>
                          </div>

                          {lvl.escalation_after_hours && (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 text-[10.5px]">
                              <FiClock size={11} /> {lvl.escalation_after_hours}h SLA
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px] pt-1 border-t border-slate-100">
                          <div>
                            <span className="text-slate-400 block">Approver Type:</span>
                            <span className="font-semibold text-slate-700">
                              {lvl.approver_type === 'MANAGER_OF_REQUESTER'
                                ? "Requester's Direct Manager"
                                : lvl.approver_type === 'ROLE'
                                ? `Designated Role (${detailsPolicy.approver_role_name || `Role #${lvl.approver_ref}`})`
                                : lvl.approver_type === 'SPECIFIC_USER'
                                ? `Specific User (${detailsPolicy.approver_user_name || `User #${lvl.approver_ref}`})`
                                : lvl.approver_type === 'TEAM_LEAD'
                                ? "Requester's Team Lead"
                                : lvl.approver_type === 'MANAGER_OF_MANAGER'
                                ? "Skip-Level Manager"
                                : lvl.approver_type}
                            </span>
                          </div>

                          {lvl.escalate_to_user_id && (
                            <div>
                              <span className="text-slate-400 block">Auto-Escalate Backup:</span>
                              <span className="font-semibold text-slate-700">
                                {detailsPolicy.escalate_user_name || `User #${lvl.escalate_to_user_id}`}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between p-4 border-t border-slate-100 shrink-0 bg-slate-50/50">
              <span className="text-[11px] text-slate-400">
                Policy ID: #{detailsPolicy.id}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const p = detailsPolicy;
                    setDetailsPolicy(null);
                    handleEditPolicy(p);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-[#1a73e8] border border-blue-200 text-xs font-semibold rounded-lg cursor-pointer transition-colors"
                >
                  <FiEdit size={13} /> Edit Policy
                </button>
                <button
                  type="button"
                  onClick={() => setDetailsPolicy(null)}
                  className="px-4 py-1.5 bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold rounded-lg cursor-pointer transition-all border-none shadow-xs"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

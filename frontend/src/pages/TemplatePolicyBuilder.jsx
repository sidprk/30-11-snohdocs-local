// frontend/src/pages/TemplatePolicyBuilder.jsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, useParams } from 'react-router-dom';
import { 
  FiArrowLeft, 
  FiSave, 
  FiAlertCircle, 
  FiX, 
  FiChevronDown, 
  FiChevronRight,
  FiCheck,
  FiPlus,
  FiTrash2,
  FiLayers,
  FiFolder,
  FiFileText,
  FiSearch,
  FiCheckSquare,
  FiSquare,
  FiClock,
  FiShield
} from 'react-icons/fi';

// Custom Modern Dropdown Component
function CustomSelect({ 
  value, 
  onChange, 
  options = [], 
  placeholder = "-- Select --", 
  required = false 
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [isOpen]);

  const selectedOption = options.find(opt => String(opt.value) === String(value));

  return (
    <div className="relative w-full" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full px-3 py-2 sm:py-2.5 text-xs sm:text-[13px] border rounded-lg outline-none bg-white text-left flex items-center justify-between transition-all cursor-pointer ${
          isOpen
            ? 'border-[#1a73e8] ring-2 ring-blue-500/10'
            : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <span className={`truncate ${selectedOption && selectedOption.value !== '' ? 'text-slate-800 font-medium' : 'text-slate-400'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <FiChevronDown 
          size={14} 
          className={`text-slate-400 shrink-0 ml-2 transition-transform duration-200 ${isOpen ? 'rotate-180 text-[#1a73e8]' : ''}`} 
        />
      </button>

      {isOpen && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-50 max-h-56 overflow-y-auto divide-y divide-slate-50 animate-in fade-in zoom-in-95 duration-150">
          {options.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-400">No options available</div>
          ) : (
            options.map((opt) => {
              const isSelected = String(opt.value) === String(value);
              return (
                <div
                  key={opt.value}
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`px-3 py-2 text-xs sm:text-[13px] flex items-center justify-between cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-blue-50 text-[#1a73e8] font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <FiCheck size={14} className="text-[#1a73e8] shrink-0 ml-2" />}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export default function TemplatePolicyBuilder({ axiosInstance, toast }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams();

  const editPolicy = location.state?.policy;
  const cloneFrom = location.state?.cloneFrom;

  // Form Fields
  const [name, setName] = useState('');
  const [scopeCode, setScopeCode] = useState('GLOBAL');
  const [scopeRefId, setScopeRefId] = useState('');
  const [actionType, setActionType] = useState('USE');

  // Target Selection States
  const [selectedFolderIds, setSelectedFolderIds] = useState([]);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState([]);
  const [treeData, setTreeData] = useState({ tree: [], rootTemplates: [], allFolders: [], allTemplates: [] });
  const [treeLoading, setTreeLoading] = useState(true);
  const [targetSearchQuery, setTargetSearchQuery] = useState('');
  const [expandedFolders, setExpandedFolders] = useState({});

  // Dynamic Sequential Approval Levels Hierarchy State
  const [levels, setLevels] = useState([
    {
      level: 1,
      level_name: 'Stage 1: Primary Review',
      approver_type: 'MANAGER_OF_REQUESTER',
      approver_ref: '',
      escalation_after_hours: '',
      escalate_to_user_id: ''
    }
  ]);

  // Database Option Lists
  const [roles, setRoles] = useState([]);
  const [groups, setGroups] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  // Available Template Actions
  const templateActions = [
    { value: 'USE', label: 'Template Use / Instantiate Document' },
    { value: 'DELETE', label: 'Template or Folder Delete' },
    { value: 'ALL', label: 'All Actions (Use, Delete, etc.)' }
  ];

  // Fetch Options & Template Tree
  useEffect(() => {
    const fetchData = async () => {
      try {
        const [rolesRes, groupsRes, usersRes, treeRes] = await Promise.all([
          axiosInstance.get('/api/roles/getRoles'),
          axiosInstance.get('/api/groups'),
          axiosInstance.get('/api/users'),
          axiosInstance.get('/api/approvals/template-tree')
        ]);
        setRoles(rolesRes.data || []);
        setGroups(groupsRes.data || []);
        setUsers(usersRes.data || []);
        if (treeRes.data) {
          setTreeData(treeRes.data);
          // Default all folders closed
          setExpandedFolders({});
        }
      } catch (err) {
        console.error("Error loading template policy builder data:", err);
        toast.error("Failed to load options or template tree.");
      } finally {
        setTreeLoading(false);
      }
    };
    fetchData();
  }, []);

  // Prefill Form for Edit / Clone
  useEffect(() => {
    const active = editPolicy || cloneFrom;
    if (active) {
      setName(cloneFrom ? `Clone of ${active.policy_name}` : active.policy_name);
      setScopeCode(active.scope_code || 'GLOBAL');
      setScopeRefId(active.scope_ref_id ? String(active.scope_ref_id) : '');
      setActionType(active.action_type || 'USE');

      // Populate targets
      let targets = {};
      try {
        targets = typeof active.template_targets === 'string'
          ? JSON.parse(active.template_targets || '{}')
          : (active.template_targets || {});
      } catch (e) {}

      if (Array.isArray(targets.folder_ids)) {
        setSelectedFolderIds(targets.folder_ids.map(Number));
      }
      if (Array.isArray(targets.template_ids)) {
        setSelectedTemplateIds(targets.template_ids.map(Number));
      }

      // Populate multi-level hierarchy
      if (active.approval_levels) {
        try {
          const parsed = typeof active.approval_levels === 'string'
            ? JSON.parse(active.approval_levels)
            : active.approval_levels;
          if (Array.isArray(parsed) && parsed.length > 0) {
            setLevels(parsed.map((lvl, i) => ({
              level: i + 1,
              level_name: lvl.level_name || `Stage ${i + 1} Review`,
              approver_type: lvl.approver_type || 'MANAGER_OF_REQUESTER',
              approver_ref: lvl.approver_ref ? String(lvl.approver_ref) : '',
              escalation_after_hours: lvl.escalation_after_hours !== undefined && lvl.escalation_after_hours !== null ? String(lvl.escalation_after_hours) : '',
              escalate_to_user_id: lvl.escalate_to_user_id ? String(lvl.escalate_to_user_id) : ''
            })));
          }
        } catch (e) {}
      } else if (active.approver_type) {
        setLevels([
          {
            level: 1,
            level_name: 'Stage 1: Primary Review',
            approver_type: active.approver_type || 'MANAGER_OF_REQUESTER',
            approver_ref: active.approver_ref ? String(active.approver_ref) : '',
            escalation_after_hours: active.escalation_after_hours ? String(active.escalation_after_hours) : '',
            escalate_to_user_id: active.escalate_to_user_id ? String(active.escalate_to_user_id) : ''
          }
        ]);
      }
    }
  }, [editPolicy, cloneFrom]);

  // Target Selection Toggles
  const toggleFolder = (folderId) => {
    const fId = Number(folderId);
    setSelectedFolderIds(prev => 
      prev.includes(fId) ? prev.filter(id => id !== fId) : [...prev, fId]
    );
  };

  const toggleTemplate = (templateId) => {
    const tId = Number(templateId);
    setSelectedTemplateIds(prev => 
      prev.includes(tId) ? prev.filter(id => id !== tId) : [...prev, tId]
    );
  };

  const toggleExpand = (folderId) => {
    setExpandedFolders(prev => ({
      ...prev,
      [folderId]: !prev[folderId]
    }));
  };

  const handleExpandAll = () => {
    const all = {};
    const markAll = (folders) => {
      (folders || []).forEach(f => {
        all[f.id] = true;
        if (f.children && f.children.length > 0) {
          markAll(f.children);
        }
      });
    };
    markAll(treeData.tree || []);
    setExpandedFolders(all);
  };

  const handleCollapseAll = () => {
    setExpandedFolders({});
  };

  const handleSelectAllFolders = () => {
    const allFolderIds = (treeData.allFolders || []).map(f => Number(f.id));
    setSelectedFolderIds(allFolderIds);
  };

  const handleSelectAllTemplates = () => {
    const allTemplateIds = (treeData.allTemplates || []).map(t => Number(t.id));
    setSelectedTemplateIds(allTemplateIds);
  };

  const handleClearAllTargets = () => {
    setSelectedFolderIds([]);
    setSelectedTemplateIds([]);
  };

  // Level Management Handlers
  const handleAddLevel = () => {
    const nextNum = levels.length + 1;
    setLevels([
      ...levels,
      {
        level: nextNum,
        level_name: `Stage ${nextNum} Review`,
        approver_type: 'ROLE',
        approver_ref: '',
        escalation_after_hours: '',
        escalate_to_user_id: ''
      }
    ]);
  };

  const handleRemoveLevel = (index) => {
    if (levels.length <= 1) return;
    const filtered = levels.filter((_, idx) => idx !== index);
    const reindexed = filtered.map((lvl, idx) => ({
      ...lvl,
      level: idx + 1
    }));
    setLevels(reindexed);
  };

  const handleUpdateLevel = (index, field, value) => {
    setLevels(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      if (field === 'approver_type') {
        updated[index].approver_ref = '';
      }
      return updated;
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!name.trim()) {
      const msg = "Please enter a policy name.";
      setErrorMessage(msg);
      return toast.error(msg);
    }

    if (selectedFolderIds.length === 0 && selectedTemplateIds.length === 0) {
      const msg = "Please select at least one template folder or template document.";
      setErrorMessage(msg);
      return toast.error(msg);
    }

    if (!levels || levels.length === 0) {
      const msg = "Please configure at least one approval level.";
      setErrorMessage(msg);
      return toast.error(msg);
    }

    for (let i = 0; i < levels.length; i++) {
      const lvl = levels[i];
      if (!lvl.approver_type) {
        const msg = `Please select an Approver Type for Stage ${i + 1}.`;
        setErrorMessage(msg);
        return toast.error(msg);
      }
      if (['SPECIFIC_USER', 'ROLE'].includes(lvl.approver_type) && !lvl.approver_ref) {
        const msg = `Please designate a specific ${lvl.approver_type === 'ROLE' ? 'Role' : 'User'} for Stage ${i + 1}.`;
        setErrorMessage(msg);
        return toast.error(msg);
      }
      if (lvl.escalation_after_hours && parseInt(lvl.escalation_after_hours) < 0) {
        const msg = `SLA Review Window for Stage ${i + 1} cannot be negative.`;
        setErrorMessage(msg);
        return toast.error(msg);
      }
    }

    setLoading(true);

    const payload = {
      policy_name: name.trim(),
      scope_code: scopeCode,
      scope_ref_id: scopeCode === 'GLOBAL' ? null : parseInt(scopeRefId) || null,
      resource_type: selectedFolderIds.length > 0 && selectedTemplateIds.length === 0 ? 'TEMPLATE_FOLDER' : 'TEMPLATE',
      is_template_policy: 1,
      template_targets: {
        folder_ids: selectedFolderIds,
        template_ids: selectedTemplateIds
      },
      action_type: actionType,
      inheritance_mode: 'INHERIT_TO_CHILDREN',
      approver_type: levels[0].approver_type,
      approver_ref: ['SPECIFIC_USER', 'ROLE'].includes(levels[0].approver_type) ? levels[0].approver_ref : null,
      escalation_after_hours: levels[0].escalation_after_hours ? parseInt(levels[0].escalation_after_hours) : null,
      escalate_to_user_id: levels[0].escalate_to_user_id ? parseInt(levels[0].escalate_to_user_id) : null,
      approval_levels: levels.map((lvl, i) => ({
        level: i + 1,
        level_name: (lvl.level_name || `Stage ${i + 1} Review`).trim(),
        approver_type: lvl.approver_type,
        approver_ref: ['SPECIFIC_USER', 'ROLE'].includes(lvl.approver_type) ? lvl.approver_ref : null,
        escalation_after_hours: lvl.escalation_after_hours ? parseInt(lvl.escalation_after_hours) : null,
        escalate_to_user_id: lvl.escalate_to_user_id ? parseInt(lvl.escalate_to_user_id) : null
      }))
    };

    try {
      if (id && editPolicy) {
        await axiosInstance.put(`/api/approvals/policies/${id}`, payload);
        toast.success("Template policy updated successfully.");
      } else {
        await axiosInstance.post('/api/approvals/policies', payload);
        toast.success("Template policy created successfully.");
      }
      navigate('/approvals/policies');
    } catch (err) {
      console.error("Error saving template policy:", err);
      const serverMsg = err.response?.data?.message || "Failed to save template policy.";
      setErrorMessage(serverMsg);
      toast.error(serverMsg);
    } finally {
      setLoading(false);
    }
  };

  // Render Folder Node Recursively
  const renderFolderNode = (folder, depth = 0) => {
    const isFolderSelected = selectedFolderIds.includes(Number(folder.id));
    const isExpanded = !!expandedFolders[folder.id];
    const hasTemplates = folder.templates && folder.templates.length > 0;
    const hasChildren = folder.children && folder.children.length > 0;

    // Filter templates if searching
    const filteredTemplates = (folder.templates || []).filter(t => 
      !targetSearchQuery || 
      (t.name && t.name.toLowerCase().includes(targetSearchQuery.toLowerCase())) ||
      (t.filename && t.filename.toLowerCase().includes(targetSearchQuery.toLowerCase()))
    );

    // If search active, check if folder or any nested matches
    const folderMatches = !targetSearchQuery || folder.name.toLowerCase().includes(targetSearchQuery.toLowerCase());
    const anyChildMatches = filteredTemplates.length > 0;

    if (targetSearchQuery && !folderMatches && !anyChildMatches) {
      return null;
    }

    return (
      <div key={`folder-${folder.id}`} className="flex flex-col border-b border-slate-100 last:border-b-0">
        {/* Folder Row */}
        <div 
          className={`flex items-center justify-between py-2.5 px-3 hover:bg-slate-50 transition-colors ${
            isFolderSelected ? 'bg-emerald-50/50' : ''
          }`}
          style={{ paddingLeft: `${12 + depth * 18}px` }}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => toggleExpand(folder.id)}
              className="p-1 rounded hover:bg-slate-200/60 text-slate-400 hover:text-slate-600 border-none bg-transparent cursor-pointer outline-none shrink-0"
              title={isExpanded ? "Collapse" : "Expand"}
            >
              {isExpanded ? <FiChevronDown size={14} /> : <FiChevronRight size={14} />}
            </button>

            <div 
              onClick={() => toggleFolder(folder.id)}
              className="flex items-center gap-2 cursor-pointer select-none min-w-0 flex-1"
            >
              <div className="shrink-0 text-[#1a73e8]">
                {isFolderSelected ? (
                  <FiCheckSquare size={17} className="text-[#1a73e8]" />
                ) : (
                  <FiSquare size={17} className="text-slate-300" />
                )}
              </div>
              <FiFolder size={17} className="text-amber-500 shrink-0" />
              <span className="font-semibold text-xs sm:text-[13px] text-slate-800 truncate" title={folder.name}>
                {folder.name}
              </span>
              <span className="text-[10px] text-slate-400 font-medium">
                ({(folder.templates || []).length} templates)
              </span>
            </div>
          </div>

          {isFolderSelected && (
            <span className="shrink-0 ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
              Entire Folder Protected
            </span>
          )}
        </div>

        {/* Nested Templates & Subfolders */}
        {isExpanded && (
          <div className="flex flex-col bg-slate-50/40">
            {/* Child Folders */}
            {hasChildren && folder.children.map(child => renderFolderNode(child, depth + 1))}

            {/* Templates Inside This Folder */}
            {hasTemplates && (
              <div className="flex flex-col">
                {filteredTemplates.map(template => {
                  const isTemplateSelected = selectedTemplateIds.includes(Number(template.id));
                  const isCoveredByFolder = isFolderSelected;

                  return (
                    <div
                      key={`tmpl-${template.id}`}
                      onClick={() => !isCoveredByFolder && toggleTemplate(template.id)}
                      className={`flex items-center justify-between py-2 px-3 transition-colors ${
                        isCoveredByFolder
                          ? 'opacity-80 bg-blue-50/20 cursor-default'
                          : isTemplateSelected
                          ? 'bg-blue-50/50 cursor-pointer'
                          : 'hover:bg-slate-100/70 cursor-pointer'
                      }`}
                      style={{ paddingLeft: `${32 + depth * 18}px` }}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className="shrink-0">
                          {isCoveredByFolder ? (
                            <FiCheckSquare size={15} className="text-[#1a73e8] opacity-70" />
                          ) : isTemplateSelected ? (
                            <FiCheckSquare size={15} className="text-[#1a73e8]" />
                          ) : (
                            <FiSquare size={15} className="text-slate-300" />
                          )}
                        </div>
                        <FiFileText size={15} className="text-blue-500 shrink-0" />
                        <span className="text-xs text-slate-700 truncate font-medium" title={template.filename}>
                          {template.name || template.filename}
                        </span>
                        <span className="text-[10.5px] text-slate-400 truncate">
                          ({template.filename})
                        </span>
                      </div>

                      {isCoveredByFolder ? (
                        <span className="shrink-0 ml-2 text-[9.5px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                          Inherited from folder
                        </span>
                      ) : isTemplateSelected ? (
                        <span className="shrink-0 ml-2 text-[9.5px] font-semibold text-blue-700 bg-blue-100 border border-blue-200 px-1.5 py-0.5 rounded">
                          Directly Protected
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const totalSelectedCount = selectedFolderIds.length + selectedTemplateIds.length;

  return (
    <div className="flex-1 min-h-0 w-full bg-[#F8FAFC] p-3 sm:p-5 md:p-6 lg:px-8 lg:py-5 pb-20 sm:pb-12 overflow-y-auto font-sans box-border">
      {/* Centered bounded container with comfortable width */}
      <div className="max-w-4xl mx-auto flex flex-col gap-4 sm:gap-5">
        {/* Top Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/approvals/policies')}
              className="p-1.5 sm:p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg transition-colors border-none bg-transparent cursor-pointer outline-none shrink-0"
              title="Back to Policies"
            >
              <FiArrowLeft size={17} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base md:text-[17px] font-bold text-slate-800 m-0 leading-tight">
                  {id ? 'Edit Template Policy' : 'Create Template Approval Policy'}
                </h1>
                <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-[#1a73e8] border border-blue-200 shrink-0">
                  <FiLayers size={11} /> Template Module
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 m-0 truncate sm:whitespace-normal">
                Configure approval hierarchies for template folders and individual templates.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={loading}
            className="inline-flex items-center gap-1.5 sm:gap-2 bg-[#1a73e8] hover:bg-[#1557b0] text-white px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs sm:text-[13px] font-semibold transition-all shadow-xs border-none cursor-pointer outline-none active:scale-95 disabled:opacity-50 shrink-0 whitespace-nowrap"
          >
            <FiSave size={14} />
            {loading ? 'Saving...' : id ? 'Update Policy' : 'Save Policy'}
          </button>
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-3 text-red-700 text-xs">
            <div className="flex items-center gap-2">
              <FiAlertCircle size={16} className="shrink-0 text-red-500" />
              <span>{errorMessage}</span>
            </div>
            <button 
              type="button"
              onClick={() => setErrorMessage(null)} 
              className="text-red-400 hover:text-red-700 p-1 border-none bg-transparent cursor-pointer outline-none"
            >
              <FiX size={15} />
            </button>
          </div>
        )}

        <form onSubmit={handleSave} className="flex flex-col gap-4 sm:gap-5 w-full">
          {/* SECTION 1: Policy Basics */}
          <div className="bg-white rounded-xl p-3.5 sm:p-5 shadow-xs border border-slate-200">
            <h2 className="text-xs sm:text-[13px] font-bold text-slate-700 uppercase tracking-wider mb-3.5 m-0 flex items-center gap-2">
              <span className="w-5 h-5 rounded-md bg-blue-50 text-[#1a73e8] flex items-center justify-center text-[11px] font-black">1</span>
              Policy Basics & Scope
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
              {/* Policy Name */}
              <div className="sm:col-span-2 lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Policy Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Legal Templates Approval Protocol"
                  className="w-full px-3 py-2 text-xs sm:text-[13px] border border-slate-300 rounded-lg outline-none bg-white text-slate-800 placeholder:text-slate-400 focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all box-border"
                  required
                />
              </div>

              {/* Monitored Action */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Monitored Action <span className="text-red-500">*</span>
                </label>
                <CustomSelect
                  value={actionType}
                  onChange={(val) => setActionType(val)}
                  options={templateActions}
                  placeholder="Select action..."
                />
              </div>

              {/* Scope Level */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Governance Scope <span className="text-red-500">*</span>
                </label>
                <CustomSelect
                  value={scopeCode}
                  onChange={(val) => {
                    setScopeCode(val);
                    setScopeRefId('');
                  }}
                  options={[
                    { value: 'GLOBAL', label: 'Global (All Users & Teams)' },
                    { value: 'ROLE', label: 'Role Specific' },
                    { value: 'TEAM', label: 'Team / Group Specific' },
                    { value: 'USER', label: 'Specific User' }
                  ]}
                  placeholder="Select scope..."
                />
              </div>

              {/* Scope Reference Dropdown (if not GLOBAL) */}
              {scopeCode !== 'GLOBAL' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Designated {scopeCode === 'ROLE' ? 'Role' : scopeCode === 'TEAM' ? 'Team' : 'User'} <span className="text-red-500">*</span>
                  </label>
                  <CustomSelect
                    value={scopeRefId}
                    onChange={(val) => setScopeRefId(val)}
                    options={
                      scopeCode === 'ROLE'
                        ? roles.map(r => ({ value: String(r.id), label: r.name || r.role_name }))
                        : scopeCode === 'TEAM'
                        ? groups.map(g => ({ value: String(g.id), label: g.name || g.group_name }))
                        : users.map(u => ({ value: String(u.id), label: u.email ? `${u.email}${u.firstname ? ` (${u.firstname} ${u.lastname || ''})` : ''}` : `${u.firstname || ''} ${u.lastname || ''}`.trim() || `User #${u.id}` }))
                    }
                    placeholder={`Select ${scopeCode.toLowerCase()}...`}
                  />
                </div>
              )}
            </div>
          </div>

          {/* SECTION 2: Target Selection (Folder & Template Tree) */}
          <div className="bg-white rounded-xl p-3.5 sm:p-5 shadow-xs border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3.5 pb-2.5 border-b border-slate-100">
              <div>
                <h2 className="text-xs sm:text-[13px] font-bold text-slate-700 uppercase tracking-wider m-0 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-md bg-blue-50 text-[#1a73e8] flex items-center justify-center text-[11px] font-black">2</span>
                  Template Target Selection (Folders & Documents)
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 m-0">
                  Choose folder(s) to protect all templates inside, or cherry-pick specific individual templates.
                </p>
              </div>

              {/* Quick Actions */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={handleExpandAll}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md border-none cursor-pointer transition-colors"
                  title="Expand all folders"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={handleCollapseAll}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md border-none cursor-pointer transition-colors"
                  title="Collapse all folders"
                >
                  Collapse All
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={handleSelectAllFolders}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md border-none cursor-pointer transition-colors"
                >
                  Select Folders
                </button>
                <button
                  type="button"
                  onClick={handleSelectAllTemplates}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md border-none cursor-pointer transition-colors"
                >
                  Select Templates
                </button>
                {totalSelectedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllTargets}
                    className="px-2 py-1 text-[11px] font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-md border-none cursor-pointer transition-colors"
                  >
                    Clear Selection
                  </button>
                )}
              </div>
            </div>

          {/* Search Targets Bar */}
          <div className="relative mb-3">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
            <input
              type="text"
              value={targetSearchQuery}
              onChange={(e) => setTargetSearchQuery(e.target.value)}
              placeholder="Search folders or templates..."
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg outline-none bg-slate-50 text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all box-border"
            />
          </div>

          {/* Selection Counter Bar */}
          <div className="flex items-center justify-between text-xs py-2 px-3 bg-slate-50 rounded-lg mb-3 border border-slate-200/70">
            <span className="text-slate-600 font-medium">
              Currently Selected:
            </span>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                📁 {selectedFolderIds.length} Folder{selectedFolderIds.length === 1 ? '' : 's'}
              </span>
              <span className="font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                📄 {selectedTemplateIds.length} Individual Template{selectedTemplateIds.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {/* Tree View Box */}
          <div className="border border-slate-200 rounded-xl overflow-hidden max-h-96 overflow-y-auto divide-y divide-slate-100 bg-white">
            {treeLoading ? (
              <div className="flex justify-center items-center py-10">
                <div className="border-[3px] border-slate-100 border-t-[#1a73e8] rounded-full w-[26px] h-[26px] animate-spin"></div>
              </div>
            ) : (treeData.tree || []).length === 0 && (treeData.rootTemplates || []).length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No template folders or templates found in the system.
              </div>
            ) : (
              <>
                {/* Folders and their templates */}
                {(treeData.tree || []).map(folder => renderFolderNode(folder, 0))}

                {/* Root Templates (not inside any folder) */}
                {(treeData.rootTemplates || []).length > 0 && (
                  <div className="p-3 bg-slate-50/70 border-t border-slate-200">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-2">
                      Root Templates (Unfiled)
                    </span>
                    <div className="flex flex-col gap-1">
                      {treeData.rootTemplates
                        .filter(t => !targetSearchQuery || t.filename.toLowerCase().includes(targetSearchQuery.toLowerCase()))
                        .map(template => {
                          const isSelected = selectedTemplateIds.includes(Number(template.id));
                          return (
                            <div
                              key={`root-${template.id}`}
                              onClick={() => toggleTemplate(template.id)}
                              className={`flex items-center justify-between py-1.5 px-2.5 rounded-lg cursor-pointer transition-colors ${
                                isSelected ? 'bg-blue-50 text-blue-800' : 'hover:bg-slate-100 text-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                {isSelected ? (
                                  <FiCheckSquare size={15} className="text-[#1a73e8] shrink-0" />
                                ) : (
                                  <FiSquare size={15} className="text-slate-300 shrink-0" />
                                )}
                                <FiFileText size={15} className="text-blue-500 shrink-0" />
                                <span className="text-xs truncate font-medium">{template.name || template.filename}</span>
                                <span className="text-[10px] text-slate-400 truncate">({template.filename})</span>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* SECTION 3: Sequential Approval Hierarchy */}
        <div className="bg-white rounded-xl p-4 sm:p-6 shadow-xs border border-slate-200">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-700 uppercase tracking-wider m-0 flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-blue-50 text-[#1a73e8] flex items-center justify-center text-xs font-black">3</span>
                Sequential Approval Pipeline
              </h2>
              <p className="text-xs text-slate-500 mt-1 m-0">
                Define the multi-stage review order. Each stage must approve before the request advances.
              </p>
            </div>

            <button
              type="button"
              onClick={handleAddLevel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-[#1a73e8] border border-blue-200 rounded-lg text-xs font-semibold cursor-pointer transition-colors outline-none"
            >
              <FiPlus size={14} /> Add Another Stage
            </button>
          </div>

          {/* Level Cards */}
          <div className="flex flex-col gap-4">
            {levels.map((lvl, index) => {
              return (
                <div 
                  key={index} 
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-slate-300 transition-all flex flex-col gap-3.5 relative"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-[#1a73e8] text-white flex items-center justify-center text-[10px] font-black">
                        {lvl.level}
                      </span>
                      <input
                        type="text"
                        value={lvl.level_name}
                        onChange={(e) => handleUpdateLevel(index, 'level_name', e.target.value)}
                        placeholder={`Stage ${lvl.level} Review`}
                        className="font-bold text-xs sm:text-sm text-slate-800 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-[#1a73e8] outline-none px-1 py-0.5"
                      />
                    </div>

                    {levels.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLevel(index)}
                        className="text-slate-400 hover:text-red-600 p-1 rounded hover:bg-red-50 border-none bg-transparent cursor-pointer transition-colors"
                        title="Remove Stage"
                      >
                        <FiTrash2 size={15} />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {/* Approver Type */}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Approver Type <span className="text-red-500">*</span>
                      </label>
                      <CustomSelect
                        value={lvl.approver_type}
                        onChange={(val) => handleUpdateLevel(index, 'approver_type', val)}
                        options={[
                          { value: 'MANAGER_OF_REQUESTER', label: 'Requester\'s Direct Manager' },
                          { value: 'ROLE', label: 'Designated Role' },
                          { value: 'SPECIFIC_USER', label: 'Specific User' },
                          { value: 'TEAM_LEAD', label: 'Requester\'s Team Lead' },
                          { value: 'MANAGER_OF_MANAGER', label: 'Skip-Level Manager' }
                        ]}
                      />
                    </div>

                    {/* Specific User / Role reference */}
                    {['SPECIFIC_USER', 'ROLE'].includes(lvl.approver_type) ? (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Designate {lvl.approver_type === 'ROLE' ? 'Role' : 'User'} <span className="text-red-500">*</span>
                        </label>
                        <CustomSelect
                          value={lvl.approver_ref}
                          onChange={(val) => handleUpdateLevel(index, 'approver_ref', val)}
                          options={
                            lvl.approver_type === 'ROLE'
                              ? roles.map(r => ({ value: String(r.id), label: r.name || r.role_name }))
                              : users.map(u => ({ value: String(u.id), label: u.email ? `${u.email}${u.firstname ? ` (${u.firstname} ${u.lastname || ''})` : ''}` : `${u.firstname || ''} ${u.lastname || ''}`.trim() || `User #${u.id}` }))
                          }
                          placeholder={`Select ${lvl.approver_type === 'ROLE' ? 'role' : 'user'}...`}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col justify-end">
                        <span className="text-[11px] text-slate-400 italic py-2">
                          Automatically resolved dynamically from organization hierarchy.
                        </span>
                      </div>
                    )}

                    {/* SLA Review Hours */}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        SLA Window (Hours)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={lvl.escalation_after_hours}
                        onChange={(e) => handleUpdateLevel(index, 'escalation_after_hours', e.target.value)}
                        placeholder="e.g. 24 (Optional)"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg outline-none bg-white text-slate-800 placeholder:text-slate-400 focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all box-border"
                      />
                    </div>

                    {/* Auto-Escalate To User */}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Auto-Escalate To (Backup)
                      </label>
                      <CustomSelect
                        value={lvl.escalate_to_user_id}
                        onChange={(val) => handleUpdateLevel(index, 'escalate_to_user_id', val)}
                        options={users.map(u => ({ value: String(u.id), label: u.email ? `${u.email}${u.firstname ? ` (${u.firstname} ${u.lastname || ''})` : ''}` : `${u.firstname || ''} ${u.lastname || ''}`.trim() || `User #${u.id}` }))}
                        placeholder="Select backup user..."
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Save & Cancel Bar */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/approvals/policies')}
            className="px-4 sm:px-5 py-2.5 rounded-lg text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 cursor-pointer transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 bg-[#1a73e8] hover:bg-[#1557b0] text-white px-5 sm:px-7 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all shadow-xs border-none cursor-pointer outline-none active:scale-95 disabled:opacity-50"
          >
            <FiSave size={16} />
            {loading ? 'Saving...' : id ? 'Update Policy' : 'Save Template Policy'}
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}

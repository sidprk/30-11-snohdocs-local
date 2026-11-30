// frontend/src/pages/PolicyBuilder.jsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, useParams } from 'react-router-dom';
import { 
  FiArrowLeft, 
  FiSave, 
  FiAlertCircle, 
  FiX, 
  FiChevronDown, 
  FiCheck,
  FiPlus,
  FiTrash2,
  FiLayers,
  FiArrowDown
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
                      ? 'bg-blue-50/70 text-[#1a73e8] font-semibold'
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

export default function PolicyBuilder({ axiosInstance, toast }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams(); // For Edit mode

  // Edit / Clone States
  const editPolicy = location.state?.policy;
  const cloneFrom = location.state?.cloneFrom;

  // Form Fields
  const [name, setName] = useState('');
  const [scopeCode, setScopeCode] = useState('GLOBAL');
  const [scopeRefId, setScopeRefId] = useState('');
  const [resourceType, setResourceType] = useState('FILE');
  const [actionType, setActionType] = useState('SHARE');
  const [selectedFileTypes, setSelectedFileTypes] = useState([]);
  const [tags, setTags] = useState([]); // confidential, legal
  const [inheritanceMode, setInheritanceMode] = useState('INHERIT_TO_CHILDREN');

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

  // Dynamic Rule Builder (Condition JSON)
  const [useFileSizeLimit, setUseFileSizeLimit] = useState(false);
  const [fileSizeMb, setFileSizeMb] = useState('');

  // Database Option Lists
  const [roles, setRoles] = useState([]);
  const [groups, setGroups] = useState([]);
  const [users, setUsers] = useState([]);
  const [fileTypes, setFileTypes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  // Actions lists
  const fileActions = ['SHARE', 'DOWNLOAD', 'DELETE', 'PRINT'];
  const folderActions = ['SHARE', 'DOWNLOAD', 'DELETE'];

  // Load Dropdown Options
  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const [rolesRes, groupsRes, usersRes, typesRes] = await Promise.all([
          axiosInstance.get('/api/roles/getRoles'),
          axiosInstance.get('/api/groups'),
          axiosInstance.get('/api/users'),
          axiosInstance.get('/api/approvals/file-types')
        ]);
        setRoles(rolesRes.data || []);
        setGroups(groupsRes.data || []);
        setUsers(usersRes.data || []);
        setFileTypes(typesRes.data || []);
      } catch (err) {
        console.error("Error loading builder options:", err);
      }
    };
    fetchOptions();
  }, []);

  // Prefill Form for Edit / Clone
  useEffect(() => {
    const active = editPolicy || cloneFrom;
    if (active) {
      setName(cloneFrom ? `Clone of ${active.policy_name}` : active.policy_name);
      setScopeCode(active.scope_code || 'GLOBAL');
      setScopeRefId(active.scope_ref_id ? String(active.scope_ref_id) : '');
      setResourceType(active.resource_type || 'FILE');
      setActionType(active.action_type || 'SHARE');
      setInheritanceMode(active.inheritance_mode || 'INHERIT_TO_CHILDREN');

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
        // Fallback for single level policy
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

      // Parse JSON arrays/objects safely
      if (active.file_type_filter) {
        try {
          const types = typeof active.file_type_filter === 'string' ? JSON.parse(active.file_type_filter) : active.file_type_filter;
          setSelectedFileTypes(types || []);
        } catch (e) {}
      }
      if (active.tag_filter) {
        try {
          const parsedTags = typeof active.tag_filter === 'string' ? JSON.parse(active.tag_filter) : active.tag_filter;
          setTags(parsedTags || []);
        } catch (e) {}
      }
      if (active.condition_json) {
        try {
          const cond = typeof active.condition_json === 'string' ? JSON.parse(active.condition_json) : active.condition_json;
          if (cond && cond.conditions && cond.conditions.length > 0) {
            const sizeCond = cond.conditions.find(c => c.field === 'file_size_mb');
            if (sizeCond) {
              setUseFileSizeLimit(true);
              setFileSizeMb(sizeCond.value);
            }
          }
        } catch (e) {}
      }
    }
  }, [editPolicy, cloneFrom]);

  // Adjust default action type when switching Resource Type
  useEffect(() => {
    if (resourceType === 'FOLDER') {
      if (!folderActions.includes(actionType)) {
        setActionType('SHARE');
      }
    }
  }, [resourceType]);

  const handleToggleFileType = (type) => {
    if (selectedFileTypes.includes(type)) {
      setSelectedFileTypes(selectedFileTypes.filter(t => t !== type));
    } else {
      setSelectedFileTypes([...selectedFileTypes, type]);
    }
  };

  const handleToggleTag = (tag) => {
    if (tags.includes(tag)) {
      setTags(tags.filter(t => t !== tag));
    } else {
      setTags([...tags, tag]);
    }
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

    if (useFileSizeLimit && fileSizeMb && parseFloat(fileSizeMb) < 0) {
      const msg = "File size limit cannot be negative.";
      setErrorMessage(msg);
      return toast.error(msg);
    }

    setLoading(true);

    // Build condition_json
    let condition_json = null;
    if (useFileSizeLimit && fileSizeMb) {
      condition_json = {
        operator: "AND",
        conditions: [
          { field: "file_size_mb", op: ">", value: parseFloat(fileSizeMb) }
        ]
      };
    }

    const payload = {
      policy_name: name,
      scope_code: scopeCode,
      scope_ref_id: scopeCode === 'GLOBAL' ? null : parseInt(scopeRefId) || null,
      resource_type: resourceType,
      file_type_filter: selectedFileTypes.length > 0 ? selectedFileTypes : null,
      tag_filter: tags.length > 0 ? tags : null,
      action_type: actionType,
      condition_json,
      inheritance_mode: inheritanceMode,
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
        // Edit Mode
        await axiosInstance.put(`/api/approvals/policies/${id}`, payload);
        toast.success("Policy updated successfully with multi-level approval chain.");
      } else {
        // Create Mode
        await axiosInstance.post('/api/approvals/policies', payload);
        toast.success("Policy created successfully with multi-level approval chain.");
      }
      navigate('/approvals/policies');
    } catch (err) {
      console.error("Error saving policy:", err);
      const serverMsg = err.response?.data?.message || "Failed to save approval policy.";
      setErrorMessage(serverMsg);
    } finally {
      setLoading(false);
    }
  };

  // Scope Level Options
  const scopeOptions = [
    { value: 'GLOBAL', label: 'Global (Applies to all users)' },
    { value: 'ROLE', label: 'Role-based (Applies to a specific Role)' },
    { value: 'TEAM', label: 'Team-based (Applies to group members)' },
    { value: 'USER', label: 'User-based (Applies to single user)' }
  ];

  // Resource Target Options
  const resourceTypeOptions = [
    { value: 'FILE', label: 'Files Only' },
    { value: 'FOLDER', label: 'Folders Only' },
    { value: 'BOTH', label: 'Files & Folders (Both)' }
  ];

  // Action Options
  const actionOptions = (resourceType === 'FOLDER' ? folderActions : fileActions).map(act => ({
    value: act,
    label: act
  }));

  // Approver Type Options (Multi-level Hierarchy)
  const approverTypeOptions = [
    { value: 'MANAGER_OF_REQUESTER', label: 'Requester Reporting Manager (Direct Manager)' },
    { value: 'ROLE', label: 'Designated Approver Role (Department/Team)' },
    { value: 'SPECIFIC_USER', label: 'Specific Designated User' },
    { value: 'TEAM_LEAD', label: 'Team Lead of Requester Group' },
    { value: 'MANAGER_OF_MANAGER', label: 'Skip-Level Manager (Manager of Manager)' }
  ];

  return (
    <div className="flex-1 min-h-0 w-full bg-[#F8FAFC] p-3 sm:p-5 md:p-6 lg:px-8 lg:py-5 pb-16 sm:pb-8 overflow-y-auto font-sans box-border">
      <div className="max-w-4xl mx-auto flex flex-col gap-4">
        {/* Header */}
        <div className="flex flex-col gap-1.5 shrink-0 pb-1">
          <button 
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 text-[#1a73e8] hover:text-[#1557b0] text-xs font-medium cursor-pointer border-none bg-transparent p-0 outline-none w-fit transition-colors"
          >
            <FiArrowLeft size={15} /> Back to Policies
          </button>
          <h1 className="text-sm sm:text-base md:text-[17px] font-semibold text-slate-800 m-0 leading-tight">
            {id && editPolicy ? 'Edit Approval Policy' : 'Configure Multi-Level Approval Policy'}
          </h1>
        </div>

        {/* Main Form Card */}
        <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 shadow-xs">
          {/* Policy Name */}
          <div className="mb-4 sm:mb-5 max-w-lg">
            <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5">
              Policy Label Name
            </label>
            <input 
              className="w-full px-3 py-2 text-xs sm:text-[13px] border border-slate-300 rounded-lg outline-none bg-white text-slate-800 focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all box-border"
              type="text"
              placeholder="e.g. Multi-Stage Finance Document Governance Policy"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

        {/* Scope Type Selection */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 mb-4 sm:mb-5">
          <div>
            <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5 sm:mb-2">
              Scope Level
            </label>
            <CustomSelect
              value={scopeCode}
              onChange={(newVal) => {
                setScopeCode(newVal);
                setScopeRefId('');
              }}
              options={scopeOptions}
            />
          </div>

          {/* Dynamic Scope Reference Dropdowns */}
          {scopeCode !== 'GLOBAL' && (
            <div>
              <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5 sm:mb-2">
                Select Target Scope Item
              </label>
              {scopeCode === 'ROLE' && (
                <CustomSelect
                  value={scopeRefId}
                  onChange={(newVal) => setScopeRefId(newVal)}
                  placeholder="-- Choose Role --"
                  options={roles.map(r => ({ value: String(r.id), label: r.name }))}
                />
              )}
              {scopeCode === 'TEAM' && (
                <CustomSelect
                  value={scopeRefId}
                  onChange={(newVal) => setScopeRefId(newVal)}
                  placeholder="-- Choose Team/Group --"
                  options={groups.map(g => ({ value: String(g.id), label: g.name }))}
                />
              )}
              {scopeCode === 'USER' && (
                <CustomSelect
                  value={scopeRefId}
                  onChange={(newVal) => setScopeRefId(newVal)}
                  placeholder="-- Choose User --"
                  options={users.map(u => ({ value: String(u.id), label: u.email ? `${u.email}${u.firstname ? ` (${u.firstname} ${u.lastname || ''})` : ''}` : `${u.firstname || ''} ${u.lastname || ''}`.trim() || `User #${u.id}` }))}
                />
              )}
              {scopeCode === 'RESOURCE' && (
                <input 
                  className="w-full px-3 py-2 sm:py-2.5 text-xs sm:text-[13px] border border-slate-300 rounded-lg outline-none bg-white text-slate-800 focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all box-border"
                  type="number" 
                  placeholder="Enter File or Folder ID" 
                  value={scopeRefId} 
                  onChange={(e) => setScopeRefId(e.target.value)} 
                  required
                />
              )}
            </div>
          )}
        </div>

        {/* Resource and Action Toggles */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 mb-4 sm:mb-5">
          <div>
            <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5 sm:mb-2">
              Resource Target
            </label>
            <CustomSelect
              value={resourceType}
              onChange={(newVal) => setResourceType(newVal)}
              options={resourceTypeOptions}
            />
          </div>

          <div>
            <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5 sm:mb-2">
              Action to Monitor
            </label>
            <CustomSelect
              value={actionType}
              onChange={(newVal) => setActionType(newVal)}
              options={actionOptions}
            />
          </div>
        </div>

        {/* Dynamic File Type Dropdowns */}
        {resourceType !== 'FOLDER' && (
          <div className="mb-4 sm:mb-5">
            <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5 sm:mb-2">
              Filter by Document Type / Category (Optional - Leave blank to monitor all types)
            </label>
            <div className="flex flex-wrap gap-2 mt-2">
              {fileTypes.map(t => {
                const isSelected = selectedFileTypes.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleToggleFileType(t)}
                    className={`px-3 py-1.5 text-xs sm:text-[13px] font-medium rounded-lg cursor-pointer transition-all border outline-none ${
                      isSelected 
                        ? 'bg-blue-50 text-[#1a73e8] border-[#1a73e8]' 
                        : 'bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Custom Rule Logic Builder */}
        <div className="mb-4 sm:mb-5">
          <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5 sm:mb-2">
            Dynamic Logic Rules
          </label>
          <div className="bg-slate-50 border border-slate-200 p-3.5 sm:p-4 rounded-lg">
            <label className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-slate-700 cursor-pointer select-none">
              <input 
                type="checkbox" 
                checked={useFileSizeLimit} 
                onChange={(e) => setUseFileSizeLimit(e.target.checked)} 
                className="w-4 h-4 rounded text-[#1a73e8] focus:ring-[#1a73e8] cursor-pointer"
              /> 
              File Size Limit Check
            </label>
            {useFileSizeLimit && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-600">
                <span>Require approval if file size is greater than</span>
                <input 
                  className="w-20 px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-lg outline-none bg-white text-slate-800 focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all box-border"
                  type="number" 
                  min="0"
                  placeholder="50" 
                  value={fileSizeMb} 
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "" || (!val.includes("-") && parseFloat(val) >= 0)) {
                      setFileSizeMb(val);
                    }
                  }}
                  required
                />
                <span className="font-semibold">MB</span>
              </div>
            )}
          </div>
        </div>

        {/* ------------------------------------------------------------- */}
        {/* SEQUENTIAL APPROVAL HIERARCHY BUILDER SECTION */}
        {/* ------------------------------------------------------------- */}
        <div className="mt-8 sm:mt-10 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3 mb-5">
            <div>
              <div className="flex items-center gap-2">
                <FiLayers className="text-[#1a73e8]" size={18} />
                <h3 className="text-sm sm:text-base font-semibold text-slate-800 m-0">
                  Sequential Approval Hierarchy
                </h3>
                <span className="bg-blue-50 text-[#1a73e8] border border-blue-200 text-[11px] font-bold px-2 py-0.5 rounded-full">
                  {levels.length} {levels.length === 1 ? 'Stage' : 'Stages'}
                </span>
              </div>
              <p className="text-xs text-slate-500 m-0 mt-1">
                Configure sequential stages. Requests progress step-by-step; final stage execution occurs only after all stages approve.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddLevel}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#1a73e8] hover:bg-[#1557b0] px-3.5 py-2 rounded-lg transition-colors cursor-pointer border-none shadow-xs shrink-0 active:scale-95"
            >
              <FiPlus size={15} /> Add Next Approval Stage
            </button>
          </div>

          {/* Render List of Levels */}
          <div className="flex flex-col gap-4">
            {levels.map((lvl, index) => {
              const stageNum = index + 1;
              const isFirst = index === 0;
              const isLast = index === levels.length - 1;

              return (
                <React.Fragment key={index}>
                  <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 sm:p-5 transition-all shadow-xs relative">
                    {/* Level Card Header */}
                    <div className="flex items-center justify-between gap-2 mb-4 pb-2.5 border-b border-slate-200/80">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-[#1a73e8] text-white flex items-center justify-center text-xs font-bold shrink-0">
                          {stageNum}
                        </span>
                        <input
                          type="text"
                          value={lvl.level_name}
                          onChange={(e) => handleUpdateLevel(index, 'level_name', e.target.value)}
                          placeholder={`Stage ${stageNum} Review Name`}
                          className="text-xs sm:text-sm font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] w-full max-w-sm"
                        />
                        {isFirst && (
                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
                            Entry Point
                          </span>
                        )}
                        {isLast && levels.length > 1 && (
                          <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full shrink-0">
                            Final Sign-off
                          </span>
                        )}
                      </div>

                      {levels.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveLevel(index)}
                          className="text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 p-1.5 rounded-lg border border-rose-200/60 transition-colors cursor-pointer shrink-0"
                          title="Delete this approval stage"
                        >
                          <FiTrash2 size={14} />
                        </button>
                      )}
                    </div>

                    {/* Level Fields Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 mb-4">
                      <div>
                        <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5">
                          Approver Type
                        </label>
                        <CustomSelect
                          value={lvl.approver_type}
                          onChange={(newVal) => handleUpdateLevel(index, 'approver_type', newVal)}
                          placeholder="-- Select Approver Type --"
                          options={approverTypeOptions}
                        />
                      </div>

                      {/* Dynamic Approver Reference */}
                      {['SPECIFIC_USER', 'ROLE'].includes(lvl.approver_type) ? (
                        <div>
                          <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5">
                            Select Designated Approver
                          </label>
                          {lvl.approver_type === 'SPECIFIC_USER' ? (
                            <CustomSelect
                              value={lvl.approver_ref}
                              onChange={(newVal) => handleUpdateLevel(index, 'approver_ref', newVal)}
                              placeholder="-- Choose User --"
                              options={users.map(u => ({ value: String(u.id), label: u.email ? `${u.email}${u.firstname ? ` (${u.firstname} ${u.lastname || ''})` : ''}` : `${u.firstname || ''} ${u.lastname || ''}`.trim() || `User #${u.id}` }))}
                            />
                          ) : (
                            <CustomSelect
                              value={lvl.approver_ref}
                              onChange={(newVal) => handleUpdateLevel(index, 'approver_ref', newVal)}
                              placeholder="-- Choose Role --"
                              options={roles.map(r => ({ value: String(r.id), label: r.name }))}
                            />
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col justify-center">
                          <span className="text-xs text-slate-500 font-medium">Automatic Resolution:</span>
                          <span className="text-xs font-semibold text-[#1a73e8] mt-1 bg-white p-2.5 rounded-lg border border-slate-200">
                            {lvl.approver_type === 'MANAGER_OF_REQUESTER' && '👤 Resolved via requester reporting manager (userstable.manager_id)'}
                            {lvl.approver_type === 'TEAM_LEAD' && '👥 Resolved via requester team leader / group owner'}
                            {lvl.approver_type === 'MANAGER_OF_MANAGER' && '👔 Resolved via skip-level department director (manager of manager)'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* SLA and Backup Reviewer for this Stage */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 pt-3 border-t border-slate-200/60">
                      <div>
                        <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5">
                          Stage SLA Review Window (Hours - Optional)
                        </label>
                        <input 
                          className="w-full px-3 py-2 text-xs sm:text-[13px] border border-slate-300 rounded-lg outline-none bg-white text-slate-800 focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-all box-border"
                          type="number"
                          min="0"
                          placeholder="e.g. 24 or 48"
                          value={lvl.escalation_after_hours}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "" || (!val.includes("-") && parseFloat(val) >= 0)) {
                              handleUpdateLevel(index, 'escalation_after_hours', val);
                            }
                          }}
                        />
                        <span className="block text-[11px] text-slate-400 mt-1">
                          Deadline for this specific stage before auto-escalating to backup reviewer.
                        </span>
                      </div>

                      <div>
                        <label className="block text-xs sm:text-[13px] font-semibold text-slate-600 mb-1.5">
                          Auto-Escalate To Backup Reviewer (Optional)
                        </label>
                        <CustomSelect
                          value={lvl.escalate_to_user_id}
                          onChange={(newVal) => handleUpdateLevel(index, 'escalate_to_user_id', newVal)}
                          placeholder="-- No Escalation --"
                          options={[
                            { value: '', label: '-- No Escalation --' },
                            ...users.map(u => ({ value: String(u.id), label: u.email ? `${u.email}${u.firstname ? ` (${u.firstname} ${u.lastname || ''})` : ''}` : `${u.firstname || ''} ${u.lastname || ''}`.trim() || `User #${u.id}` }))
                          ]}
                        />
                        <span className="block text-[11px] text-slate-400 mt-1">
                          Receives reassigned request on SLA breach at this stage.
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Downward Sequential Arrow Between Stages */}
                  {!isLast && (
                    <div className="flex items-center justify-center gap-2 py-1">
                      <div className="h-6 w-0.5 bg-blue-300"></div>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-50 border border-blue-200 text-[#1a73e8] text-[11px] font-semibold rounded-full shadow-2xs">
                        <FiArrowDown size={13} />
                        Stage {stageNum + 1} unlocks after Stage {stageNum} approval
                      </span>
                      <div className="h-6 w-0.5 bg-blue-300"></div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Dismissible Error Alert Banner */}
        {errorMessage && (
          <div className="bg-red-50 border border-red-200 border-l-4 border-l-red-600 rounded-lg p-3.5 sm:p-4 mb-5 sm:mb-6 flex justify-between items-start gap-3 shadow-xs">
            <div className="flex items-start gap-3 flex-1">
              <FiAlertCircle size={20} className="text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <strong className="block mb-1 text-xs sm:text-sm font-semibold text-red-900">
                  Policy Conflict / Configuration Error
                </strong>
                <span className="text-xs sm:text-[13px] text-red-700 leading-relaxed block">
                  {errorMessage}
                </span>
              </div>
            </div>
            <button 
              type="button" 
              onClick={() => setErrorMessage(null)} 
              className="bg-transparent border-none text-red-800 hover:text-red-950 cursor-pointer p-1 flex items-center justify-center rounded outline-none transition-colors"
              title="Dismiss warning"
            >
              <FiX size={18} />
            </button>
          </div>
        )}

        {/* Save Actions */}
        <div className="mt-8 sm:mt-10 flex justify-end">
          <button 
            type="submit" 
            disabled={loading}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#1a73e8] hover:bg-[#1557b0] text-white px-5 sm:px-6 py-2.5 sm:py-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors shadow-xs border-none cursor-pointer outline-none disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
          >
            <FiSave size={16} /> {loading ? 'Saving...' : 'Save & Publish Policy'}
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}

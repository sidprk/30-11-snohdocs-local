import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  FiShield,
  FiFileText,
  FiEye,
  FiEyeOff,
  FiSearch,
  FiPlus,
  FiTrash2,
  FiEdit3,
  FiCheck,
  FiX,
  FiUploadCloud,
  FiRefreshCw,
  FiAlertCircle,
  FiInfo,
  FiLayers,
  FiFilter,
  FiLock,
  FiCheckCircle,
  FiArrowRight,
  FiCpu,
  FiTag,
  FiCornerDownRight,
  FiList
} from "react-icons/fi";
import { jwtDecode } from "jwt-decode";

const SUPPORTED_FIELD_TYPES = [
  { value: "text", label: "Text", color: "bg-slate-100 text-slate-700 border-slate-200" },
  { value: "number", label: "Number", color: "bg-sky-50 text-sky-700 border-sky-200" },
  { value: "id_number", label: "ID Number", color: "bg-purple-50 text-purple-700 border-purple-200" },
  { value: "phone", label: "Phone", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  { value: "email", label: "Email", color: "bg-blue-50 text-blue-700 border-blue-200" },
  { value: "date", label: "Date", color: "bg-amber-50 text-amber-700 border-amber-200" },
  { value: "currency", label: "Currency", color: "bg-green-50 text-green-700 border-green-200" },
  { value: "address", label: "Address", color: "bg-orange-50 text-orange-700 border-orange-200" },
  { value: "boolean", label: "Boolean", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  { value: "url", label: "URL", color: "bg-cyan-50 text-cyan-700 border-cyan-200" },
];

function getFieldTypeBadge(type) {
  const match = SUPPORTED_FIELD_TYPES.find((t) => t.value === String(type).toLowerCase()) || {
    label: type || "Text",
    color: "bg-slate-100 text-slate-700 border-slate-200",
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold border ${match.color}`}
    >
      {match.label}
    </span>
  );
}

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export default function DocumentTypeMasking({ axiosInstance, toast }) {
  // Tabs: 'default' (Tab 1), 'manual' (Tab 2), 'ai' (Tab 3)
  const [activeTab, setActiveTab] = useState("default");

  // User auth and permissions
  const [userRole, setUserRole] = useState("");
  const [canManage, setCanManage] = useState(true);

  // -------------------------------------------------------------------------
  // TAB 1: DEFAULT / PREDEFINED DOCUMENT TYPES & MASKING STATE
  // -------------------------------------------------------------------------
  const [documentTypes, setDocumentTypes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState("all");
  const [searchDocQuery, setSearchDocQuery] = useState("");
  const [selectedDocType, setSelectedDocType] = useState(null);
  const [docTypeFields, setDocTypeFields] = useState([]);
  const [loadingTypes, setLoadingTypes] = useState(false);
  const [loadingFields, setLoadingFields] = useState(false);

  // Masking state tracking for selected doc type
  // Map of fieldId -> boolean (is_masked)
  const [maskState, setMaskState] = useState({});
  const [savedMaskState, setSavedMaskState] = useState({});
  const [savingMask, setSavingMask] = useState(false);

  // -------------------------------------------------------------------------
  // TAB 2: MANUAL DOCUMENT TYPE CREATION FORM STATE
  // -------------------------------------------------------------------------
  const [manualName, setManualName] = useState("");
  const [manualCategory, setManualCategory] = useState("business");
  const [customCategory, setCustomCategory] = useState("");
  const [manualDescription, setManualDescription] = useState("");
  const [manualFields, setManualFields] = useState([
    {
      field_label: "",
      field_key: "",
      field_type: "text",
      is_required: false,
      is_sensitive: false,
      is_masked: false, // MANDATORY DEFAULT: false
    },
  ]);
  const [creatingDocType, setCreatingDocType] = useState(false);

  // -------------------------------------------------------------------------
  // TAB 3: UPLOAD SAMPLE DOCUMENT & AI/OCR SCHEMA EXTRACTION
  // -------------------------------------------------------------------------
  const [sampleFile, setSampleFile] = useState(null);
  const [analyzingSample, setAnalyzingSample] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [analysisStep, setAnalysisStep] = useState("");
  const [analysisResult, setAnalysisResult] = useState(null);
  const [approvedFieldsReview, setApprovedFieldsReview] = useState([]);
  const [approvingSchema, setApprovingSchema] = useState(false);
  const fileInputRef = useRef(null);

  // Check RBAC permission on mount
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    try {
      const decoded = jwtDecode(token);
      setUserRole(decoded.role || "");
      const perms = decoded.permissions || {};
      const isAllowed =
        decoded.role === "Super Admin" ||
        decoded.role === "Admin" ||
        perms.canManageDocumentTypes ||
        perms.canManageFieldMasking ||
        perms.canViewRoleMangPage ||
        perms.canViewGeneralPage;
      setCanManage(Boolean(isAllowed));
    } catch (err) {
      console.error("Token decode error:", err);
    }
  }, []);

  // Fetch document types
  const fetchDocumentTypes = async (selectTypeId = null) => {
    setLoadingTypes(true);
    try {
      const res = await axiosInstance.get("/api/document-types");
      const list = res.data.documentTypes || [];
      setDocumentTypes(list);
      setCategories(res.data.categories || []);

      if (list.length > 0) {
        if (selectTypeId) {
          const matched = list.find((t) => t.id === selectTypeId);
          if (matched) {
            handleSelectDocType(matched);
            return;
          }
        }
        if (!selectedDocType) {
          handleSelectDocType(list[0]);
        } else {
          // Refresh currently selected doc type
          const refreshed = list.find((t) => t.id === selectedDocType.id);
          if (refreshed) {
            handleSelectDocType(refreshed);
          }
        }
      }
    } catch (err) {
      console.error("Error fetching document types:", err);
      toast?.error("Failed to load document types");
    } finally {
      setLoadingTypes(false);
    }
  };

  useEffect(() => {
    fetchDocumentTypes();
  }, []);

  // Handle document type selection in Tab 1
  const handleSelectDocType = async (docType) => {
    setSelectedDocType(docType);
    setLoadingFields(true);
    try {
      const res = await axiosInstance.get(`/api/document-types/${docType.id}`);
      const fields = res.data.documentType?.fields || [];
      setDocTypeFields(fields);

      // Build mask state (fieldId -> boolean)
      const currentMask = {};
      fields.forEach((f) => {
        currentMask[f.id] = Boolean(f.is_masked);
      });
      setMaskState(currentMask);
      setSavedMaskState(currentMask);
    } catch (err) {
      console.error("Error loading fields:", err);
      toast?.error("Failed to load fields for document type");
    } finally {
      setLoadingFields(false);
    }
  };

  // Toggle mask checkbox for a field in Tab 1
  const toggleFieldMask = (fieldId) => {
    setMaskState((prev) => ({
      ...prev,
      [fieldId]: !prev[fieldId],
    }));
  };

  // Check if there are unsaved masking changes
  const hasUnsavedMaskChanges = useMemo(() => {
    for (const key of Object.keys(maskState)) {
      if (Boolean(maskState[key]) !== Boolean(savedMaskState[key])) {
        return true;
      }
    }
    return false;
  }, [maskState, savedMaskState]);

  // Save masking configuration to backend
  const handleSaveMasking = async () => {
    if (!selectedDocType) return;
    setSavingMask(true);
    try {
      // Gather array of masked field IDs
      const maskedIds = Object.keys(maskState)
        .filter((id) => maskState[id] === true)
        .map((id) => Number(id));

      const res = await axiosInstance.put(`/api/document-types/${selectedDocType.id}/masking`, {
        maskedFieldIds: maskedIds,
      });

      toast?.success(res.data.message || "Masking configuration saved successfully!");
      setSavedMaskState({ ...maskState });

      // Dispatch event to notify DocumentViewer or other components in real time
      try {
        window.dispatchEvent(
          new CustomEvent("maskingConfigChanged", {
            detail: { docTypeId: selectedDocType.id },
          })
        );
      } catch (_) {}

      // Update total masked count in local documentTypes list
      setDocumentTypes((prev) =>
        prev.map((dt) =>
          dt.id === selectedDocType.id
            ? { ...dt, masked_fields_count: maskedIds.length }
            : dt
        )
      );
    } catch (err) {
      console.error("Error saving masking configuration:", err);
      toast?.error(err.response?.data?.message || "Failed to save masking configuration");
    } finally {
      setSavingMask(false);
    }
  };

  // Reset masking configuration back to database saved state
  const handleResetMasking = () => {
    setMaskState({ ...savedMaskState });
    toast?.info("Reverted to last saved masking configuration");
  };

  // Filtered document types in Tab 1
  const filteredDocTypes = useMemo(() => {
    let result = documentTypes;

    if (selectedCategoryId !== "all") {
      result = result.filter(
        (t) => String(t.category).toLowerCase() === selectedCategoryId.toLowerCase()
      );
    }

    if (searchDocQuery.trim()) {
      const q = searchDocQuery.toLowerCase().trim();
      result = result.filter(
        (t) =>
          (t.name || "").toLowerCase().includes(q) ||
          (t.type_key || "").toLowerCase().includes(q) ||
          (t.category || "").toLowerCase().includes(q) ||
          (t.description || "").toLowerCase().includes(q)
      );
    }

    return result;
  }, [documentTypes, selectedCategoryId, searchDocQuery]);

  // -------------------------------------------------------------------------
  // TAB 2: MANUAL DYNAMIC FIELD ACTIONS
  // -------------------------------------------------------------------------
  const handleAddManualField = () => {
    setManualFields((prev) => [
      ...prev,
      {
        field_label: "",
        field_key: "",
        field_type: "text",
        is_required: false,
        is_sensitive: false,
        is_masked: false, // MANDATORY DEFAULT: false
      },
    ]);
  };

  const handleUpdateManualField = (index, key, val) => {
    setManualFields((prev) => {
      const updated = [...prev];
      const item = { ...updated[index], [key]: val };

      // Auto slugify field_key when field_label is typed (if field_key wasn't manually edited)
      if (key === "field_label" && (!item.keyManuallyEdited || !item.field_key)) {
        item.field_key = slugify(val);
      }
      if (key === "field_key") {
        item.keyManuallyEdited = true;
      }

      updated[index] = item;
      return updated;
    });
  };

  const handleRemoveManualField = (index) => {
    setManualFields((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCreateDocumentType = async (e) => {
    e.preventDefault();
    if (!manualName.trim()) {
      toast?.error("Document Type Name is required");
      return;
    }

    const finalCategory = manualCategory === "__custom__" ? customCategory.trim() : manualCategory.trim();
    if (!finalCategory) {
      toast?.error("Document Category is required");
      return;
    }

    // Validate fields
    const validFields = [];
    const keySet = new Set();

    for (let i = 0; i < manualFields.length; i++) {
      const f = manualFields[i];
      const label = (f.field_label || "").trim();
      if (!label) {
        toast?.error(`Field #${i + 1} has an empty label. Please specify a label or remove it.`);
        return;
      }
      const key = slugify(f.field_key || label);
      if (!key) {
        toast?.error(`Field #${i + 1} has an invalid key.`);
        return;
      }
      if (keySet.has(key)) {
        toast?.error(`Duplicate field key "${key}" detected. Each field key must be unique.`);
        return;
      }
      keySet.add(key);

      validFields.push({
        field_label: label,
        field_key: key,
        field_type: f.field_type || "text",
        is_required: Boolean(f.is_required),
        is_sensitive: Boolean(f.is_sensitive),
        is_masked: Boolean(f.is_masked), // Default false
      });
    }

    setCreatingDocType(true);
    try {
      const res = await axiosInstance.post("/api/document-types", {
        name: manualName.trim(),
        category: finalCategory,
        description: manualDescription.trim() || null,
        fields: validFields,
      });

      toast?.success(res.data.message || "Document type created successfully!");

      // Reset form
      setManualName("");
      setManualDescription("");
      setManualFields([
        {
          field_label: "",
          field_key: "",
          field_type: "text",
          is_required: false,
          is_sensitive: false,
          is_masked: false,
        },
      ]);

      // Switch to Tab 1 and select the new document type
      const newId = res.data.documentType?.id;
      await fetchDocumentTypes(newId);
      setActiveTab("default");
    } catch (err) {
      console.error("Error creating document type:", err);
      toast?.error(err.response?.data?.message || "Failed to create document type");
    } finally {
      setCreatingDocType(false);
    }
  };

  // -------------------------------------------------------------------------
  // TAB 3: SAMPLE DOCUMENT AI/OCR EXTRACTION HANDLERS
  // -------------------------------------------------------------------------
  const handleSelectSampleFile = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setSampleFile(file);
      setAnalysisResult(null);
    }
  };

  const handleStartAnalysis = async () => {
    if (!sampleFile) {
      toast?.error("Please choose a sample document first");
      return;
    }

    setAnalyzingSample(true);
    setAnalysisProgress(15);
    setAnalysisStep("Validating file & format signature...");

    const formData = new FormData();
    formData.append("sampleFile", sampleFile);

    try {
      setTimeout(() => {
        setAnalysisProgress(40);
        setAnalysisStep("Extracting text layers & optical character recognition (OCR)...");
      }, 700);

      setTimeout(() => {
        setAnalysisProgress(75);
        setAnalysisStep("Analyzing semantic structure with Azure OpenAI GPT...");
      }, 1800);

      const res = await axiosInstance.post("/api/document-types/ai/analyze", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      setAnalysisProgress(100);
      setAnalysisStep("Schema extraction completed!");

      const data = res.data;
      setAnalysisResult(data);

      // Prepare review fields
      // Default: ALL new fields have is_masked: false
      const allFieldsToReview = [
        ...(data.newFields || []).map((f) => ({
          ...f,
          isNew: true,
          includeInApproval: true,
          is_masked: false, // MANDATORY: default false
        })),
      ];
      setApprovedFieldsReview(allFieldsToReview);

      toast?.success(`Detected document type: "${data.detectedDocumentType}"`);
    } catch (err) {
      console.error("Error analyzing sample document:", err);
      toast?.error(err.response?.data?.message || "Sample document analysis failed");
      setAnalysisResult(null);
    } finally {
      setAnalyzingSample(false);
    }
  };

  const handleToggleIncludeReviewField = (index) => {
    setApprovedFieldsReview((prev) => {
      const copy = [...prev];
      copy[index].includeInApproval = !copy[index].includeInApproval;
      return copy;
    });
  };

  const handleToggleMaskReviewField = (index) => {
    setApprovedFieldsReview((prev) => {
      const copy = [...prev];
      copy[index].is_masked = !copy[index].is_masked;
      return copy;
    });
  };

  const handleApproveSchema = async () => {
    if (!analysisResult) return;
    setApprovingSchema(true);
    try {
      const fieldsToSave = approvedFieldsReview
        .filter((f) => f.includeInApproval)
        .map((f) => ({
          field_label: f.field_label,
          field_key: f.field_key,
          field_type: f.field_type || "text",
          is_required: Boolean(f.is_required),
          is_sensitive: Boolean(f.is_sensitive),
          is_masked: Boolean(f.is_masked),
          aliases: f.aliases || [],
        }));

      const payload = {
        jobId: analysisResult.jobId,
        approvedType: {
          id: analysisResult.matchedDocumentType?.id || null,
          name: analysisResult.detectedDocumentType,
          type_key: analysisResult.typeKey,
          category: analysisResult.category,
        },
        approvedFields: fieldsToSave,
      };

      const res = await axiosInstance.post("/api/document-types/ai/approve", payload);

      toast?.success(res.data.message || "Schema approved and master tables updated!");

      // Reset extraction state
      setSampleFile(null);
      setAnalysisResult(null);
      if (fileInputRef.current) fileInputRef.current.value = "";

      // Refresh document types and switch to Tab 1
      const docTypeId = res.data.documentTypeId || analysisResult.matchedDocumentType?.id;
      await fetchDocumentTypes(docTypeId);
      setActiveTab("default");
    } catch (err) {
      console.error("Error approving schema:", err);
      toast?.error(err.response?.data?.message || "Failed to approve schema");
    } finally {
      setApprovingSchema(false);
    }
  };

  const handleRejectSchema = async () => {
    if (!analysisResult) return;
    try {
      await axiosInstance.post("/api/document-types/ai/reject", {
        jobId: analysisResult.jobId,
      });
      toast?.info("Sample extraction dismissed and temporary file cleaned up.");
      setSampleFile(null);
      setAnalysisResult(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      console.error("Error rejecting schema:", err);
    }
  };

  return (
    <div className="flex-1 w-full h-full min-h-0 overflow-hidden p-3 sm:p-4 bg-[#f8fafc] flex flex-col relative">
      {/* Header Area */}
      <div className="mb-2.5 sm:mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <FiShield size={18} />
            </div>
            <h1 className="text-base sm:text-lg md:text-[20px] font-bold tracking-tight text-gray-900 leading-tight">
              Document Type & Field Masking
            </h1>
          </div>
          <p className="mt-1 text-[11px] sm:text-[12.5px] text-gray-500 font-medium">
            Configure enterprise document schemas, define dynamic attributes, and manage global field masking rules.
          </p>
        </div>

        {/* Global Security Policy Badge */}
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 text-white shadow-xs self-start sm:self-auto">
          <FiLock className="text-amber-400 shrink-0" size={13} />
          <div className="text-left">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-semibold">
              Masking Policy
            </span>
            <span className="text-[11.5px] font-bold text-slate-100">
              Universal Global Masking (Zero-Bypass)
            </span>
          </div>
        </div>
      </div>

      {/* Main Tab Navigation Buttons */}
      <div className="mb-3 flex border-b border-slate-200 gap-2 shrink-0 overflow-x-auto select-none no-scrollbar">
        <button
          onClick={() => setActiveTab("default")}
          className={`pb-2.5 px-3.5 text-[12.5px] font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === "default"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
          }`}
        >
          <FiLayers size={14} />
          <span>Default Document Types</span>
          <span className="bg-slate-100 text-slate-600 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
            {documentTypes.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("manual")}
          className={`pb-2.5 px-3.5 text-[12.5px] font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === "manual"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
          }`}
        >
          <FiPlus size={14} />
          <span>Manual Document Type Creation</span>
        </button>

        <button
          onClick={() => setActiveTab("ai")}
          className={`pb-2.5 px-3.5 text-[12.5px] font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === "ai"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
          }`}
        >
          <FiCpu size={14} className="text-purple-600" />
          <span>Upload Document & AI/OCR Extraction</span>
          <span className="bg-purple-100 text-purple-700 text-[9.5px] font-bold px-1.5 py-0.5 rounded-full uppercase tracking-wider">
            AI Powered
          </span>
        </button>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: DEFAULT DOCUMENT TYPES & FIELD MASKING CONFIGURATION */}
      {/* ==================================================================== */}
      {activeTab === "default" && (
        <div className="flex-1 min-h-0 w-full flex flex-col lg:flex-row gap-3 sm:gap-4 overflow-hidden h-full">
          {/* Left Column: Document Types List & Category Filter */}
          <div className="lg:w-80 w-full flex flex-col bg-white rounded-2xl border border-slate-200/80 shadow-xs shrink-0 overflow-hidden h-full min-h-0">
            {/* Search Box */}
            <div className="p-3 border-b border-slate-100">
              <div className="relative flex items-center bg-slate-50 rounded-xl px-3 py-1.5 text-slate-500 border border-slate-200 focus-within:border-blue-500 focus-within:bg-white transition-all">
                <FiSearch size={14} className="text-slate-400 mr-2 shrink-0" />
                <input
                  type="text"
                  placeholder="Search document types..."
                  value={searchDocQuery}
                  onChange={(e) => setSearchDocQuery(e.target.value)}
                  className="bg-transparent border-none outline-none text-[12px] w-full text-slate-800 placeholder-slate-400"
                />
                {searchDocQuery && (
                  <button
                    onClick={() => setSearchDocQuery("")}
                    className="text-[11px] text-slate-400 hover:text-slate-600 font-bold ml-1"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* Category Filter Pills */}
            <div className="p-2.5 border-b border-slate-100 flex gap-1.5 overflow-x-auto no-scrollbar shrink-0 bg-slate-50/60">
              <button
                onClick={() => setSelectedCategoryId("all")}
                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition-all shrink-0 cursor-pointer ${
                  selectedCategoryId === "all"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "bg-white text-slate-600 hover:bg-slate-200/60 border border-slate-200/60"
                }`}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategoryId(cat)}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold capitalize transition-all shrink-0 cursor-pointer ${
                    selectedCategoryId === cat
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-white text-slate-600 hover:bg-slate-200/60 border border-slate-200/60"
                  }`}
                >
                  {cat.replace(/_/g, " ")}
                </button>
              ))}
            </div>

            {/* Document Types List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
              {loadingTypes ? (
                <div className="flex flex-col items-center justify-center py-12 text-slate-400 gap-2">
                  <FiRefreshCw className="animate-spin text-blue-600" size={20} />
                  <span className="text-[11.5px] font-medium">Loading document types...</span>
                </div>
              ) : filteredDocTypes.length === 0 ? (
                <div className="text-center py-10 px-3 text-slate-400">
                  <FiFileText size={24} className="mx-auto mb-2 opacity-40" />
                  <p className="text-[12px] font-semibold text-slate-600">No document types found</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Try clearing your search query</p>
                </div>
              ) : (
                filteredDocTypes.map((t) => {
                  const isSelected = selectedDocType?.id === t.id;
                  const isMaskedAny = t.masked_fields_count > 0;

                  return (
                    <div
                      key={t.id}
                      onClick={() => handleSelectDocType(t)}
                      className={`p-2.5 rounded-xl cursor-pointer transition-all duration-150 flex items-center justify-between gap-2 select-none border ${
                        isSelected
                          ? "bg-blue-50/80 border-blue-200 text-blue-900 shadow-xs"
                          : "bg-white hover:bg-slate-50 border-transparent text-slate-700"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-bold truncate">{t.name}</span>
                          {t.source === "system" ? (
                            <span className="text-[9px] bg-slate-100 text-slate-600 px-1 py-0.2 rounded font-semibold uppercase">
                              Master
                            </span>
                          ) : t.source === "ai" ? (
                            <span className="text-[9px] bg-purple-100 text-purple-700 px-1 py-0.2 rounded font-semibold uppercase">
                              AI
                            </span>
                          ) : (
                            <span className="text-[9px] bg-emerald-100 text-emerald-700 px-1 py-0.2 rounded font-semibold uppercase">
                              Custom
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 capitalize block truncate mt-0.5">
                          {t.category?.replace(/_/g, " ")} • {t.total_fields} fields
                        </span>
                      </div>

                      {/* Mask Status Pill */}
                      {isMaskedAny ? (
                        <span
                          title={`${t.masked_fields_count} field(s) currently masked`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold shrink-0"
                        >
                          <FiEyeOff size={10} />
                          {t.masked_fields_count}
                        </span>
                      ) : (
                        <span
                          title="All fields unmasked"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-400 text-[10px] font-semibold shrink-0"
                        >
                          <FiEye size={10} />
                          0
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Main Panel: Selected Document Type Fields & Masking Configuration */}
          <div className="flex-1 w-full min-w-0 flex flex-col bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden h-full min-h-0">
            {selectedDocType ? (
              <>
                {/* Header Bar of Selected Document Type */}
                <div className="px-4 py-3 border-b border-slate-100 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base sm:text-lg font-bold text-gray-900 leading-tight">
                        {selectedDocType.name}
                      </h2>
                      <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 capitalize">
                        {selectedDocType.category?.replace(/_/g, " ")}
                      </span>
                      {hasUnsavedMaskChanges && (
                        <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 animate-pulse">
                          Unsaved Changes
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] sm:text-[12px] text-gray-400 mt-1">
                      {selectedDocType.description || "System predefined document type schema"}
                    </p>
                  </div>

                  {/* Actions: Save & Reset */}
                  <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                    {hasUnsavedMaskChanges && (
                      <button
                        onClick={handleResetMasking}
                        className="px-3 py-1.5 rounded-xl text-[12px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-all cursor-pointer"
                      >
                        Reset
                      </button>
                    )}

                    <button
                      onClick={handleSaveMasking}
                      disabled={savingMask || !hasUnsavedMaskChanges}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-bold text-white transition-all shadow-xs ${
                        hasUnsavedMaskChanges
                          ? "bg-blue-600 hover:bg-blue-700 cursor-pointer shadow-blue-500/20"
                          : "bg-slate-300 cursor-not-allowed opacity-80"
                      }`}
                    >
                      {savingMask ? (
                        <>
                          <FiRefreshCw className="animate-spin" size={13} />
                          <span>Saving...</span>
                        </>
                      ) : (
                        <>
                          <FiCheck size={14} />
                          <span>Save Masking Configuration</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Info Note on Strict Masking Defaults */}
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 text-[11px] text-slate-500 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2">
                    <FiInfo className="text-blue-500 shrink-0" size={13} />
                    <span>
                      Check the box to mask a field. <strong>All checkboxes start unchecked by default.</strong> Masks are applied across the entire system for all users.
                    </span>
                  </div>
                  <span className="font-semibold text-slate-700 shrink-0">
                    {Object.values(maskState).filter(Boolean).length} / {docTypeFields.length} masked
                  </span>
                </div>

                {/* Fields Table */}
                <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
                  {loadingFields ? (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-400 gap-2">
                      <FiRefreshCw className="animate-spin text-blue-600" size={22} />
                      <span className="text-[12px] font-medium">Loading fields schema...</span>
                    </div>
                  ) : docTypeFields.length === 0 ? (
                    <div className="text-center py-16 text-slate-400">
                      <p className="text-[13px] font-semibold text-slate-600">No fields configured</p>
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-[#f8fafc] text-[11px] uppercase tracking-wider text-slate-500 sticky top-0 z-10 border-b border-slate-200 shadow-2xs">
                        <tr>
                          <th className="py-2.5 px-4 font-bold">Field Label</th>
                          <th className="py-2.5 px-3 font-bold">Field Key</th>
                          <th className="py-2.5 px-3 font-bold">Type</th>
                          <th className="py-2.5 px-3 font-bold text-center">Attributes</th>
                          <th className="py-2.5 px-4 font-bold text-center w-28">
                            <span className="inline-flex items-center gap-1">
                              <FiEyeOff size={12} />
                              Mask Field
                            </span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-[12px]">
                        {docTypeFields.map((f) => {
                          const isMasked = Boolean(maskState[f.id]);

                          return (
                            <tr
                              key={f.id}
                              onClick={() => toggleFieldMask(f.id)}
                              className={`transition-colors cursor-pointer select-none ${
                                isMasked
                                  ? "bg-amber-50/40 hover:bg-amber-50/70"
                                  : "hover:bg-slate-50/80"
                              }`}
                            >
                              {/* Field Label */}
                              <td className="py-3 px-4 font-bold text-slate-800">
                                <div className="flex items-center gap-2">
                                  <span>{f.field_label}</span>
                                  {f.aliases && f.aliases.length > 0 && (
                                    <span
                                      title={`Aliases: ${f.aliases.join(", ")}`}
                                      className="text-[10px] text-slate-400 font-normal italic"
                                    >
                                      ({f.aliases[0]})
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Field Key */}
                              <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                                {f.field_key}
                              </td>

                              {/* Field Type */}
                              <td className="py-3 px-3">
                                {getFieldTypeBadge(f.field_type)}
                              </td>

                              {/* Attributes (Required / Sensitive) */}
                              <td className="py-3 px-3 text-center">
                                <div className="inline-flex items-center gap-1.5">
                                  {f.is_required && (
                                    <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                      Required
                                    </span>
                                  )}
                                  {f.is_sensitive && (
                                    <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                      Sensitive
                                    </span>
                                  )}
                                  {!f.is_required && !f.is_sensitive && (
                                    <span className="text-[10px] text-slate-300">—</span>
                                  )}
                                </div>
                              </td>

                              {/* Mask Checkbox */}
                              <td
                                className="py-3 px-4 text-center"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <label className="inline-flex items-center justify-center cursor-pointer p-1">
                                  <input
                                    type="checkbox"
                                    checked={isMasked}
                                    onChange={() => toggleFieldMask(f.id)}
                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 cursor-pointer transition-all"
                                  />
                                </label>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center py-20 text-slate-400">
                <FiLayers size={36} className="text-slate-300 mb-2" />
                <p className="text-[13px] font-semibold text-slate-600">Select a document type to view fields</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: MANUAL DOCUMENT TYPE CREATION FORM */}
      {/* ==================================================================== */}
      {activeTab === "manual" && (
        <div className="flex-1 min-h-0 h-full w-full bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-6 overflow-y-auto">
          <form onSubmit={handleCreateDocumentType} className="max-w-4xl space-y-6">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-gray-900">
                Create Custom Document Type
              </h2>
              <p className="text-[12px] text-gray-500 mt-0.5">
                Define a new document schema with customized attributes and masking defaults.
              </p>
            </div>

            {/* General Info Row */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Document Type Name */}
              <div>
                <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                  Document Type Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Vendor Agreement"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-[12px] border border-slate-200 focus:border-blue-500 outline-none text-slate-800 bg-white"
                />
              </div>

              {/* Category */}
              <div>
                <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                  Category <span className="text-red-500">*</span>
                </label>
                <select
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-[12px] border border-slate-200 focus:border-blue-500 outline-none text-slate-800 bg-white capitalize"
                >
                  <option value="business">Business</option>
                  <option value="financial">Financial</option>
                  <option value="government">Government</option>
                  <option value="hr">HR</option>
                  <option value="legal">Legal</option>
                  <option value="infrastructure_construction">Infrastructure & Construction</option>
                  <option value="insurance">Insurance</option>
                  <option value="education">Education</option>
                  <option value="general">General</option>
                  <option value="__custom__">+ Enter custom category...</option>
                </select>

                {manualCategory === "__custom__" && (
                  <input
                    type="text"
                    required
                    placeholder="Enter category name"
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    className="w-full mt-2 px-3 py-1.5 rounded-xl text-[12px] border border-slate-200 focus:border-blue-500 outline-none text-slate-800 bg-white"
                  />
                )}
              </div>

              {/* Description */}
              <div>
                <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  placeholder="Brief description of the document purpose"
                  value={manualDescription}
                  onChange={(e) => setManualDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-[12px] border border-slate-200 focus:border-blue-500 outline-none text-slate-800 bg-white"
                />
              </div>
            </div>

            {/* Dynamic Fields Section */}
            <div className="border-t border-slate-100 pt-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-[13px] font-bold text-slate-800">Dynamic Document Fields</h3>
                  <p className="text-[11px] text-slate-400">
                    All new fields default to <strong>unmasked (false)</strong>. Configure only required masks.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddManualField}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11.5px] font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 transition-colors cursor-pointer"
                >
                  <FiPlus size={13} />
                  <span>Add Field</span>
                </button>
              </div>

              {/* Field Rows */}
              <div className="space-y-2.5">
                {manualFields.map((field, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col md:flex-row md:items-center gap-3"
                  >
                    {/* Field Label */}
                    <div className="flex-1">
                      <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                        Field Label <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Contract ID"
                        value={field.field_label}
                        onChange={(e) => handleUpdateManualField(idx, "field_label", e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg text-[12px] border border-slate-200 focus:border-blue-500 outline-none text-slate-800 bg-white"
                      />
                    </div>

                    {/* Field Key */}
                    <div className="w-full md:w-44">
                      <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                        Field Key
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. contract_id"
                        value={field.field_key}
                        onChange={(e) => handleUpdateManualField(idx, "field_key", e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg text-[11.5px] font-mono border border-slate-200 focus:border-blue-500 outline-none text-slate-800 bg-white"
                      />
                    </div>

                    {/* Field Type */}
                    <div className="w-full md:w-36">
                      <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                        Type
                      </label>
                      <select
                        value={field.field_type}
                        onChange={(e) => handleUpdateManualField(idx, "field_type", e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg text-[11.5px] border border-slate-200 focus:border-blue-500 outline-none text-slate-800 bg-white"
                      >
                        {SUPPORTED_FIELD_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Checkboxes: Required, Sensitive, Mask */}
                    <div className="flex items-center gap-4 pt-4 md:pt-0 shrink-0">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={field.is_required}
                          onChange={(e) => handleUpdateManualField(idx, "is_required", e.target.checked)}
                          className="rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                        />
                        Required
                      </label>

                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={field.is_sensitive}
                          onChange={(e) => handleUpdateManualField(idx, "is_sensitive", e.target.checked)}
                          className="rounded text-amber-600 focus:ring-amber-500 border-slate-300"
                        />
                        Sensitive
                      </label>

                      <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-purple-700 bg-purple-50 px-2 py-1 rounded-md border border-purple-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={field.is_masked}
                          onChange={(e) => handleUpdateManualField(idx, "is_masked", e.target.checked)}
                          className="rounded text-purple-600 focus:ring-purple-500 border-slate-300"
                        />
                        Mask
                      </label>

                      {manualFields.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveManualField(idx)}
                          className="p-1.5 text-slate-400 hover:text-red-500 rounded-md transition-colors cursor-pointer"
                          title="Remove field"
                        >
                          <FiTrash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Submit Button */}
            <div className="pt-4 flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={creatingDocType}
                className="px-6 py-2.5 rounded-xl text-[12.5px] font-bold text-white bg-blue-600 hover:bg-blue-700 transition-all shadow-sm cursor-pointer disabled:opacity-60 flex items-center gap-2"
              >
                {creatingDocType ? (
                  <>
                    <FiRefreshCw className="animate-spin" size={14} />
                    <span>Creating Schema...</span>
                  </>
                ) : (
                  <>
                    <FiCheck size={16} />
                    <span>Create Document Type</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: UPLOAD SAMPLE DOCUMENT & AI/OCR SCHEMA EXTRACTION */}
      {/* ==================================================================== */}
      {activeTab === "ai" && (
        <div className="flex-1 min-h-0 h-full w-full bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-6 overflow-y-auto">
          {!analysisResult ? (
            <div className="max-w-2xl mx-auto py-8">
              <div className="text-center mb-6">
                <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center mx-auto mb-3 shadow-xs">
                  <FiCpu size={24} />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-gray-900">
                  AI Schema & Field Extraction
                </h2>
                <p className="text-[12px] text-gray-500 mt-1 max-w-md mx-auto">
                  Upload a sample document. Our system will extract the text, analyze the document type, match existing schemas, and extract all relevant fields.
                </p>
              </div>

              {/* Privacy / Security Notice */}
              <div className="mb-6 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-900 text-[11.5px] flex items-start gap-2.5">
                <FiAlertCircle className="text-amber-600 shrink-0 mt-0.5" size={16} />
                <div className="leading-relaxed">
                  <strong>Strict Non-Retention Policy:</strong> This sample document is used exclusively for temporary schema analysis. It is <strong>never saved to your permanent DMS storage</strong> and will be automatically purged after processing.
                </div>
              </div>

              {/* Dropzone Area */}
              <div
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
                  sampleFile
                    ? "border-blue-400 bg-blue-50/30"
                    : "border-slate-300 hover:border-blue-400 hover:bg-slate-50/50"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleSelectSampleFile}
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                  className="hidden"
                />

                <FiUploadCloud size={40} className="mx-auto text-blue-500 mb-3" />

                {sampleFile ? (
                  <div>
                    <span className="text-[13px] font-bold text-blue-700 block">
                      {sampleFile.name}
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      {(sampleFile.size / 1024 / 1024).toFixed(2)} MB • Click to change file
                    </span>
                  </div>
                ) : (
                  <div>
                    <span className="text-[13px] font-bold text-slate-700 block">
                      Choose or drop a sample file here
                    </span>
                    <span className="text-[11px] text-slate-400 block mt-1">
                      Supports PDF, DOC, DOCX, XLS, XLSX, PNG, JPG (up to 25MB)
                    </span>
                  </div>
                )}
              </div>

              {/* Progress and status if analyzing */}
              {analyzingSample && (
                <div className="mt-6 p-4 rounded-xl border border-purple-100 bg-purple-50/40">
                  <div className="flex items-center justify-between text-[11.5px] font-bold text-purple-900 mb-1.5">
                    <span>{analysisStep}</span>
                    <span>{analysisProgress}%</span>
                  </div>
                  <div className="w-full bg-purple-100 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-purple-600 h-2 rounded-full transition-all duration-300"
                      style={{ width: `${analysisProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Analyze Button */}
              <div className="mt-6 text-center">
                <button
                  type="button"
                  disabled={!sampleFile || analyzingSample}
                  onClick={handleStartAnalysis}
                  className="px-8 py-2.5 rounded-xl text-[13px] font-bold text-white bg-blue-600 hover:bg-blue-700 transition-all shadow-sm cursor-pointer disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {analyzingSample ? (
                    <>
                      <FiRefreshCw className="animate-spin" size={15} />
                      <span>Extracting Schema...</span>
                    </>
                  ) : (
                    <>
                      <FiCpu size={16} />
                      <span>Extract Schema with AI</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            /* AI Analysis Review & Approval Screen */
            <div className="space-y-6">
              {/* Result Header Bar */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-50/60 to-purple-50/60 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 uppercase tracking-wider">
                      AI Detected Type
                    </span>
                    <h2 className="text-base sm:text-lg font-bold text-gray-900">
                      {analysisResult.detectedDocumentType}
                    </h2>
                  </div>
                  <p className="text-[11.5px] text-gray-500 mt-1">
                    Category: <strong className="capitalize">{analysisResult.category}</strong> • Sample: "{analysisResult.sampleFilename}"
                  </p>
                </div>

                {/* Existing vs New Type status */}
                <div>
                  {analysisResult.isExistingType ? (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11.5px] font-bold">
                      <FiCheckCircle size={14} className="text-emerald-600" />
                      <span>Matches Existing Master: "{analysisResult.matchedDocumentType?.name}"</span>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-50 text-purple-800 border border-purple-200 text-[11.5px] font-bold">
                      <FiPlus size={14} className="text-purple-600" />
                      <span>New Document Type Will Be Created</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Existing Fields (if existing type matched) */}
              {analysisResult.isExistingType && analysisResult.existingFields?.length > 0 && (
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-[12px] font-bold text-slate-700">
                      Existing Configured Fields ({analysisResult.existingFields.length})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Masking settings are strictly preserved
                    </span>
                  </div>
                  <div className="p-3 bg-white flex flex-wrap gap-2">
                    {analysisResult.existingFields.map((ef) => (
                      <div
                        key={ef.id}
                        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50/70 text-[11.5px]"
                      >
                        <span className="font-semibold text-slate-700">{ef.field_label}</span>
                        {getFieldTypeBadge(ef.field_type)}
                        {ef.is_masked ? (
                          <span className="text-[10px] bg-amber-100 text-amber-800 px-1 py-0.2 rounded font-bold">
                            Masked
                          </span>
                        ) : (
                          <span className="text-[10px] bg-slate-200 text-slate-600 px-1 py-0.2 rounded font-semibold">
                            Visible
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Newly Detected Fields for Approval */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h3 className="text-[13px] font-bold text-slate-800">
                      {analysisResult.isExistingType
                        ? `Newly Discovered Fields to Add (${approvedFieldsReview.length})`
                        : `Extracted Schema Fields (${approvedFieldsReview.length})`}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Review fields before approving. All new fields default to <strong>unmasked (false)</strong>.
                    </p>
                  </div>
                </div>

                {approvedFieldsReview.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 border border-slate-200 rounded-xl">
                    <p className="text-[12.5px] font-semibold text-slate-600">
                      No new fields detected beyond the existing schema.
                    </p>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-[#f8fafc] text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 text-center w-12">Include</th>
                          <th className="py-2.5 px-3 font-bold">Field Label</th>
                          <th className="py-2.5 px-3 font-bold">Field Key</th>
                          <th className="py-2.5 px-3 font-bold">Type</th>
                          <th className="py-2.5 px-3 font-bold text-center">Attributes</th>
                          <th className="py-2.5 px-3 font-bold text-center w-28">
                            <span className="inline-flex items-center gap-1">
                              <FiEyeOff size={11} />
                              Mask Field
                            </span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-[12px]">
                        {approvedFieldsReview.map((rf, idx) => (
                          <tr
                            key={idx}
                            className={`transition-colors ${
                              rf.includeInApproval ? "bg-white" : "bg-slate-50/50 opacity-60"
                            }`}
                          >
                            {/* Include Checkbox */}
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={rf.includeInApproval}
                                onChange={() => handleToggleIncludeReviewField(idx)}
                                className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                              />
                            </td>

                            {/* Field Label */}
                            <td className="py-2.5 px-3 font-bold text-slate-800">
                              <input
                                type="text"
                                value={rf.field_label}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setApprovedFieldsReview((prev) => {
                                    const copy = [...prev];
                                    copy[idx].field_label = val;
                                    return copy;
                                  });
                                }}
                                className="w-full px-2 py-1 text-[12px] rounded border border-slate-200 focus:border-blue-500 outline-none"
                              />
                            </td>

                            {/* Field Key */}
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                              {rf.field_key}
                            </td>

                            {/* Type Dropdown */}
                            <td className="py-2.5 px-3">
                              <select
                                value={rf.field_type}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setApprovedFieldsReview((prev) => {
                                    const copy = [...prev];
                                    copy[idx].field_type = val;
                                    return copy;
                                  });
                                }}
                                className="px-2 py-1 text-[11px] rounded border border-slate-200 focus:border-blue-500 outline-none"
                              >
                                {SUPPORTED_FIELD_TYPES.map((t) => (
                                  <option key={t.value} value={t.value}>
                                    {t.label}
                                  </option>
                                ))}
                              </select>
                            </td>

                            {/* Attributes */}
                            <td className="py-2.5 px-3 text-center">
                              <div className="inline-flex items-center gap-1.5">
                                {rf.is_required && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                    Required
                                  </span>
                                )}
                                {rf.is_sensitive && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                    Sensitive
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Mask Checkbox (Strictly false by default) */}
                            <td className="py-2.5 px-3 text-center">
                              <label className="inline-flex items-center cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(rf.is_masked)}
                                  onChange={() => handleToggleMaskReviewField(idx)}
                                  className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 cursor-pointer"
                                />
                              </label>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleRejectSchema}
                  className="px-4 py-2 rounded-xl text-[12px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-all cursor-pointer"
                >
                  Discard & Try Another File
                </button>

                <button
                  type="button"
                  disabled={approvingSchema}
                  onClick={handleApproveSchema}
                  className="px-6 py-2.5 rounded-xl text-[12.5px] font-bold text-white bg-blue-600 hover:bg-blue-700 transition-all shadow-sm cursor-pointer disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {approvingSchema ? (
                    <>
                      <FiRefreshCw className="animate-spin" size={14} />
                      <span>Updating Master Catalog...</span>
                    </>
                  ) : (
                    <>
                      <FiCheck size={16} />
                      <span>Approve & Save Schema</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

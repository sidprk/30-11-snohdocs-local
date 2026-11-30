import React, { useMemo, useState, useEffect, useRef } from "react";
import {
  Bot,
  Building,
  Calendar,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  DollarSign,
  FastForward,
  FileText,
  Hash,
  Info,
  KeyRound,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Tag,
  User,
  X,
  Columns2,
} from "lucide-react";
import ShareModal from "../modals/ShareModal";

const ViewerSidebar = ({
  activeTab,
  setActiveTab,
  summaryLoading,
  summaryText,
  activeSection,
  setActiveSection,
  docDetails,
  detailsLoading,
  documentDetails,
  versionsList,
  versionsLoading,
  source,
  shareRole,
  activeFile,
  handleVersionClick,
  handleShareClick,
  showShareWithinModal,
  setShowShareWithinModal,
  shareItem,
  setShareItem,
  setSelectedItems,
  axiosInstance,
  API_URL,
  RAG_URL,
  toast,
  aiQuestion,
  setAiQuestion,
  aiAnswer,
  setAiAnswer,
  aiLoading,
  handleAskQuestion,
  getFileData,
  getShareFileData,
  handleGetSummary,
  handleGetDetails,
  formatFileSize,
  chatMessages = [],
  setChatMessages,
  fileName = "Document",
  handleCompareVersion,
  isComparisonMode,
}) => {
  const isAssistantTab = activeTab === "aiAssistant";
  const [showChatPanel, setShowChatPanel] = useState(false);
  const chatBottomRef = useRef(null);
  const chatPanelRef = useRef(null);
  const chatInputContainerRef = useRef(null);

  // Auto-close chat panel on outside click, Escape key, or when switching tabs/document/version
  useEffect(() => {
    if (!showChatPanel) return;

    const handleClickOutside = (e) => {
      const isInsideChat = chatPanelRef.current && chatPanelRef.current.contains(e.target);
      const isInsideInput = chatInputContainerRef.current && chatInputContainerRef.current.contains(e.target);
      if (!isInsideChat && !isInsideInput) {
        setShowChatPanel(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setShowChatPanel(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showChatPanel]);

  // Typewriter and Generation States
  const [displayedSummary, setDisplayedSummary] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [isMetaStreaming, setIsMetaStreaming] = useState(false);
  const [hasAnimatedMetadata, setHasAnimatedMetadata] = useState(false);
  const [hasGenerated, setHasGenerated] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState("summary"); // 'summary' | 'metadata'
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedKey, setCopiedKey] = useState(null);
  const [metadataAnimKey, setMetadataAnimKey] = useState(0);
  const [revealedMetaCount, setRevealedMetaCount] = useState(0);
  const [generatingStep, setGeneratingStep] = useState(0);

  useEffect(() => {
    setShowChatPanel(false);
  }, [activeTab, activeSubTab, activeFile?.id, activeFile?.versionNum]);

  const streamTimeoutRef = useRef(null);
  const metaIntervalRef = useRef(null);
  const stepIntervalRef = useRef(null);
  const summaryScrollRef = useRef(null);

  // Helper to detect if a text contains internal technical error / Python traceback
  const isInvalidContent = (text) => {
    if (!text || typeof text !== "string") return true;
    const lower = text.toLowerCase();
    return (
      lower.includes("traceback (most recent call last)") ||
      lower.includes("modulenotfounderror") ||
      lower.includes("file processing failed") ||
      lower.includes("python exited with code")
    );
  };

  // Helper to format insight keys into clean Title Case labels
  const formatInsightKey = (key) => {
    if (!key) return "";
    return key
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase())
      .trim();
  };

  // Structured Metadata Entries List - strictly filters out internal tracebacks & reasons
  const metadataEntries = useMemo(() => {
    const list = [];
    const seenKeys = new Set();

    // 1. Classification / Document Type (displayed directly inside metadata list as regular entry)
    const docType = documentDetails?.file_type || docDetails?.file_type;
    if (docType && docType !== "other" && !seenKeys.has("document type")) {
      list.push({
        rawKey: "file_type",
        label: "Document Type",
        value: formatInsightKey(docType),
      });
      seenKeys.add("document type");
      seenKeys.add("document category");
      seenKeys.add("file_type");
    }

    // 2. Alert Date / Critical Expiry Date
    const alertDate =
      documentDetails?.alert_date ||
      docDetails?.alert_date ||
      docDetails?.metadata?.alert_date;
    if (alertDate && !seenKeys.has("alert date")) {
      list.push({
        rawKey: "alert_date",
        label: "Critical / Alert Date",
        value: alertDate,
        isDate: true,
      });
      seenKeys.add("alert date");
      seenKeys.add("alert_date");
    }

    // 3. Raw metadata entries
    let metaSource =
      docDetails?.metadata ||
      documentDetails?.metadata ||
      (typeof docDetails === "object" ? docDetails : {});

    if (typeof metaSource === "string") {
      try {
        metaSource = JSON.parse(metaSource);
      } catch (e) {
        metaSource = {};
      }
    }

    if (typeof metaSource === "object" && metaSource !== null) {
      Object.entries(metaSource).forEach(([k, val]) => {
        const lowerKey = k.toLowerCase().trim();
        const valStr = typeof val === "string" ? val.toLowerCase() : "";

        // Strictly filter out internal reasons, errors, and Python tracebacks
        const isErrorKey =
          lowerKey === "reason" ||
          lowerKey.includes("error") ||
          lowerKey.includes("failure") ||
          lowerKey.includes("fail") ||
          lowerKey.includes("traceback") ||
          lowerKey.includes("exception");

        const isErrorVal =
          typeof val === "string" &&
          (valStr.includes("traceback") ||
            valStr.includes("modulenotfounderror") ||
            valStr.includes("file processing failed") ||
            valStr.includes("failed to") ||
            valStr.includes("exited with code") ||
            valStr.includes("error:") ||
            valStr.includes("exception:") ||
            (valStr.includes("line ") && valStr.includes(".py")));

        if (
          isErrorKey ||
          isErrorVal ||
          lowerKey.includes("summary") ||
          lowerKey === "file_type" ||
          lowerKey === "alert_date" ||
          lowerKey === "id" ||
          lowerKey === "is_deleted" ||
          lowerKey === "filepath" ||
          lowerKey === "user_id" ||
          lowerKey === "shared_users" ||
          lowerKey === "mimetype" ||
          lowerKey === "folder_name" ||
          lowerKey === "is_pinned" ||
          lowerKey === "is_versioned" ||
          lowerKey === "access_type" ||
          seenKeys.has(lowerKey)
        ) {
          return;
        }

        seenKeys.add(lowerKey);
        list.push({
          rawKey: k,
          label: formatInsightKey(k),
          value: val,
        });
      });
    }

    return list;
  }, [docDetails, documentDetails]);

  // Step information for progressive reveal of cards and nested key-pairs
  const itemStepInfo = useMemo(() => {
    let currentStep = 0;
    return metadataEntries.map((item) => {
      const startIndex = currentStep;
      let val = item.value;
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
          try {
            val = JSON.parse(trimmed);
          } catch (e) {}
        }
      }
      let stepCount = 1;
      if (typeof val === "object" && val !== null && !Array.isArray(val)) {
        const nested = Object.entries(val).filter(
          ([k]) => !k.toLowerCase().includes("summary")
        );
        stepCount = Math.max(nested.length, 1);
      }
      currentStep += stepCount;
      return { startIndex, stepCount, totalSteps: currentStep };
    });
  }, [metadataEntries]);

  const totalRevealSteps = useMemo(() => {
    if (itemStepInfo.length === 0) return 0;
    return itemStepInfo[itemStepInfo.length - 1].totalSteps;
  }, [itemStepInfo]);


  // Clean valid summary (ignoring any saved python tracebacks)
  const cleanSummary = useMemo(() => {
    if (summaryText && !isInvalidContent(summaryText)) return summaryText;
    if (documentDetails?.summary && !isInvalidContent(documentDetails.summary)) {
      return documentDetails.summary;
    }
    if (docDetails?.summary && !isInvalidContent(docDetails.summary)) {
      return docDetails.summary;
    }
    return "";
  }, [summaryText, documentDetails?.summary, docDetails?.summary]);

  // Dynamic step titles for AI thinking status
  const generatingStepMessages = [
    "Analyzing document structure and text...",
    "Extracting key entities, dates & classification...",
    "Synthesizing executive summary...",
  ];

  // Reset streaming state on file or version change - NEVER auto-display summary by default
  useEffect(() => {
    if (streamTimeoutRef.current) clearTimeout(streamTimeoutRef.current);
    if (stepIntervalRef.current) clearInterval(stepIntervalRef.current);
    if (metaIntervalRef.current) clearInterval(metaIntervalRef.current);

    setIsStreaming(false);
    setIsMetaStreaming(false);
    setHasAnimatedMetadata(false);
    setIsGenerating(false);
    setHasGenerated(false);
    setDisplayedSummary("");
    setRevealedMetaCount(0);
    setCopiedSummary(false);
    setActiveSubTab("summary");
  }, [activeFile?.id, activeFile?.versionNum]);

  // Keep displayed text in sync ONLY IF user has already clicked generate
  useEffect(() => {
    if (hasGenerated && !isStreaming && !isGenerating && cleanSummary && !displayedSummary) {
      setDisplayedSummary(cleanSummary);
    }
  }, [cleanSummary, hasGenerated, isStreaming, isGenerating, displayedSummary]);

  // Sync metadata progressive reveal or full display
  useEffect(() => {
    if (
      hasGenerated &&
      !isGenerating &&
      !isStreaming &&
      !isMetaStreaming &&
      totalRevealSteps > 0
    ) {
      if (activeSubTab === "metadata" && !hasAnimatedMetadata) {
        startMetadataStreaming(totalRevealSteps);
      } else if (hasAnimatedMetadata && revealedMetaCount < totalRevealSteps) {
        setRevealedMetaCount(totalRevealSteps);
      }
    }
  }, [
    hasGenerated,
    isGenerating,
    isStreaming,
    isMetaStreaming,
    activeSubTab,
    hasAnimatedMetadata,
    totalRevealSteps,
    revealedMetaCount,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (streamTimeoutRef.current) clearTimeout(streamTimeoutRef.current);
      if (metaIntervalRef.current) clearInterval(metaIntervalRef.current);
      if (stepIntervalRef.current) clearInterval(stepIntervalRef.current);
    };
  }, []);

  // Scroll chat bottom
  useEffect(() => {
    if (chatBottomRef.current) {
      chatBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, aiLoading, showChatPanel]);

  // Typewriter streaming function
  const startStreaming = (text) => {
    if (!text) return;
    if (streamTimeoutRef.current) clearTimeout(streamTimeoutRef.current);

    setIsStreaming(true);
    setDisplayedSummary("");

    // Tokenize text into words / whitespace chunks
    const tokens = text.match(/([^\s]+|\s+)/g) || [text];
    let currentIndex = 0;
    let accumulated = "";

    const typeNext = () => {
      if (currentIndex >= tokens.length) {
        setIsStreaming(false);
        setDisplayedSummary(text);
        return;
      }

      const token = tokens[currentIndex];
      accumulated += token;
      currentIndex++;
      setDisplayedSummary(accumulated);

      // Smooth auto-scroll
      if (summaryScrollRef.current) {
        summaryScrollRef.current.scrollTop = summaryScrollRef.current.scrollHeight;
      }

      // Dynamic pacing
      let delay = 18;
      if (token.includes(".") || token.includes(":") || token.includes("?")) {
        delay = 40;
      } else if (token.includes("\n")) {
        delay = 30;
      } else if (/^\s+$/.test(token)) {
        delay = 8;
      }

      streamTimeoutRef.current = setTimeout(typeNext, delay);
    };

    streamTimeoutRef.current = setTimeout(typeNext, 25);
  };

  // Metadata progressive reveal animation (appends key:pair cards one by one with animation)
  const startMetadataStreaming = (totalCount) => {
    if (metaIntervalRef.current) clearInterval(metaIntervalRef.current);
    const countToReveal = totalCount ?? totalRevealSteps;
    if (!countToReveal || countToReveal <= 0) {
      setRevealedMetaCount(0);
      setIsMetaStreaming(false);
      setHasAnimatedMetadata(true);
      return;
    }

    setIsMetaStreaming(true);
    setRevealedMetaCount(1);
    let count = 1;

    // Reset scroll position to top
    if (summaryScrollRef.current) {
      summaryScrollRef.current.scrollTop = 0;
    }

    metaIntervalRef.current = setInterval(() => {
      count++;
      setRevealedMetaCount(count);

      // Smooth auto-scroll so newly revealed card is in view
      if (summaryScrollRef.current) {
        summaryScrollRef.current.scrollTo({
          top: summaryScrollRef.current.scrollHeight,
          behavior: "smooth",
        });
      }

      if (count >= countToReveal) {
        if (metaIntervalRef.current) clearInterval(metaIntervalRef.current);
        setIsMetaStreaming(false);
        setHasAnimatedMetadata(true);
      }
    }, 280);
  };

  // Trigger Generation / Display from DB
  const triggerGenerate = async (forceRegenerate = false) => {
    const fileData = getFileData();
    if (!fileData) return;

    if (streamTimeoutRef.current) clearTimeout(streamTimeoutRef.current);
    if (stepIntervalRef.current) clearInterval(stepIntervalRef.current);
    if (metaIntervalRef.current) clearInterval(metaIntervalRef.current);

    setIsGenerating(true);
    setHasGenerated(true);
    setDisplayedSummary("");
    setRevealedMetaCount(0);
    setIsStreaming(false);
    setIsMetaStreaming(false);
    setHasAnimatedMetadata(false);
    setGeneratingStep(0);
    setMetadataAnimKey((prev) => prev + 1);

    // Step animation interval (cycles AI steps: Analyzing structure -> Extracting entities -> Synthesizing summary)
    stepIntervalRef.current = setInterval(() => {
      setGeneratingStep((prev) => (prev < 2 ? prev + 1 : prev));
    }, 450);

    try {
      // Summary and metadata are already stored in DB during file upload.
      // We NEVER call POST /api/documents/summary. We strictly retrieve/use DB data:
      let targetSummary = cleanSummary;

      // If not in memory yet, fetch existing summary & metadata from DB via GET
      if (!targetSummary && typeof handleGetSummary === "function") {
        const result = await handleGetSummary(fileData, false);
        const fetchedText = result?.summary || "";
        targetSummary = isInvalidContent(fetchedText) ? "" : fetchedText;
      }

      // Also ensure document details & metadata are fetched from DB if needed
      if (typeof handleGetDetails === "function") {
        handleGetDetails(fileData);
      }

      // Smooth ~1.2s delay for AI thinking step visualization
      await new Promise((resolve) => setTimeout(resolve, 1200));

      if (stepIntervalRef.current) clearInterval(stepIntervalRef.current);
      setIsGenerating(false);

      const finalSummaryText =
        targetSummary ||
        "No summary available in database for this document.";

      if (activeSubTab === "metadata") {
        setDisplayedSummary(finalSummaryText);
        startMetadataStreaming(totalRevealSteps);
      } else {
        // Start typewriter streaming animation for summary!
        startStreaming(finalSummaryText);
        setHasAnimatedMetadata(false);
        setRevealedMetaCount(0);
      }
      setMetadataAnimKey((prev) => prev + 1);
    } catch (err) {
      console.error("Error displaying summary/metadata:", err);
      if (stepIntervalRef.current) clearInterval(stepIntervalRef.current);
      if (metaIntervalRef.current) clearInterval(metaIntervalRef.current);
      setIsGenerating(false);
      setIsStreaming(false);
      setIsMetaStreaming(false);
      toast.error("Failed to load document insights");
    }
  };

  // Skip animation and reveal full text instantly
  const handleSkipStreaming = () => {
    if (streamTimeoutRef.current) clearTimeout(streamTimeoutRef.current);
    if (metaIntervalRef.current) clearInterval(metaIntervalRef.current);
    setIsStreaming(false);
    setIsMetaStreaming(false);
    setHasAnimatedMetadata(true);
    const targetText = cleanSummary || displayedSummary;
    setDisplayedSummary(targetText);
    setRevealedMetaCount(totalRevealSteps);
  };


  // Copy Summary or Key Insights to clipboard
  const handleCopySummary = async () => {
    let textToCopy = "";
    if (activeSubTab === "summary") {
      textToCopy = displayedSummary || cleanSummary;
    } else {
      textToCopy = metadataEntries
        .map(
          (item) =>
            `${item.label}: ${
              typeof item.value === "object"
                ? JSON.stringify(item.value)
                : item.value
            }`
        )
        .join("\n");
    }
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
      toast.info(activeSubTab === "summary" ? "Summary copied" : "Insights copied");
    } catch (e) {
      toast.error("Failed to copy");
    }
  };

  // Copy specific metadata value
  const handleCopyMetadataValue = async (key, val) => {
    try {
      const textVal =
        typeof val === "object" && val !== null
          ? JSON.stringify(val, null, 2)
          : String(val ?? "");
      await navigator.clipboard.writeText(textVal);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch (e) {}
  };



  // Helper to get matching icon for metadata keys
  const getMetadataIcon = (key) => {
    const lk = (key || "").toLowerCase();
    if (
      lk.includes("date") ||
      lk.includes("expiry") ||
      lk.includes("valid") ||
      lk.includes("alert") ||
      lk.includes("time")
    ) {
      return <Calendar size={13} className="text-amber-600 shrink-0" />;
    }
    if (
      lk.includes("name") ||
      lk.includes("person") ||
      lk.includes("candidate") ||
      lk.includes("author") ||
      lk.includes("father")
    ) {
      return <User size={13} className="text-blue-600 shrink-0" />;
    }
    if (
      lk.includes("vendor") ||
      lk.includes("company") ||
      lk.includes("party") ||
      lk.includes("org") ||
      lk.includes("address")
    ) {
      return <Building size={13} className="text-indigo-600 shrink-0" />;
    }
    if (
      lk.includes("amount") ||
      lk.includes("price") ||
      lk.includes("total") ||
      lk.includes("salary") ||
      lk.includes("cost") ||
      lk.includes("tax")
    ) {
      return <DollarSign size={13} className="text-emerald-600 shrink-0" />;
    }
    if (
      lk.includes("id") ||
      lk.includes("number") ||
      lk.includes("no") ||
      lk.includes("code") ||
      lk.includes("invoice") ||
      lk.includes("pan") ||
      lk.includes("aadhaar")
    ) {
      return <Hash size={13} className="text-purple-600 shrink-0" />;
    }
    if (lk.includes("category") || lk.includes("type")) {
      return <Tag size={13} className="text-violet-600 shrink-0" />;
    }
    return <Sparkles size={13} className="text-blue-500 shrink-0" />;
  };

  // Helper to render insight values in clean UI
  const renderInsightValue = (value, startIndex = 0) => {
    if (value === null || value === undefined || value === "") {
      return <span className="text-gray-400 italic">N/A</span>;
    }

    let parsedValue = value;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (
        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]"))
      ) {
        try {
          parsedValue = JSON.parse(trimmed);
        } catch (e) {
          parsedValue = value;
        }
      }
    }

    if (typeof parsedValue === "boolean") {
      return (
        <span
          className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
            parsedValue
              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
              : "bg-red-50 text-red-700 border border-red-200"
          }`}
        >
          {parsedValue ? "Yes" : "No"}
        </span>
      );
    }

    if (Array.isArray(parsedValue)) {
      if (parsedValue.length === 0)
        return <span className="text-gray-400 italic">None</span>;
      return (
        <div className="flex flex-wrap gap-1.5 mt-1">
          {parsedValue.map((item, idx) => (
            <span
              key={idx}
              className="inline-block rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[9.5px] font-medium text-slate-700 break-all"
            >
              {typeof item === "object" && item !== null
                ? renderInsightValue(item, startIndex)
                : String(item)}
            </span>
          ))}
        </div>
      );
    }

    if (typeof parsedValue === "object" && parsedValue !== null) {
      const nestedEntries = Object.entries(parsedValue).filter(
        ([k]) => !k.toLowerCase().includes("summary")
      );
      if (nestedEntries.length === 0)
        return <span className="text-gray-400 italic">N/A</span>;

      const visibleLimit =
        !isMetaStreaming || hasAnimatedMetadata
          ? nestedEntries.length
          : Math.max(0, revealedMetaCount - startIndex);

      const visibleEntries = nestedEntries.slice(0, visibleLimit);

      return (
        <div className="mt-1 w-full space-y-1 rounded-lg bg-slate-50/80 p-2.5 border border-slate-200/80">
          {visibleEntries.map(([subKey, subVal]) => (
            <div
              key={subKey}
              className={`flex items-start justify-between gap-2 py-1 border-b border-gray-100 last:border-b-0 text-[10px] ${
                isMetaStreaming ? "ai-card-reveal" : ""
              }`}
            >
              <span className="font-semibold text-gray-600 shrink-0">
                {formatInsightKey(subKey)}:
              </span>
              <span className="text-gray-800 text-right break-words font-medium">
                {typeof subVal === "object" && subVal !== null
                  ? renderInsightValue(subVal, startIndex)
                  : String(subVal ?? "N/A")}
              </span>
            </div>
          ))}
        </div>
      );
    }

    const str = String(parsedValue);
    if (str.includes("\n")) {
      return (
        <div className="whitespace-pre-wrap text-[10.5px] leading-relaxed text-gray-700">
          {str}
        </div>
      );
    }
    return (
      <span className="text-[10.5px] text-gray-800 font-medium leading-relaxed break-words">
        {str}
      </span>
    );
  };

  // Helper for inline markdown bold parsing
  const renderInlineFormatting = (str) => {
    if (!str) return "";
    const parts = str.split(/(\*\*.*?\*\*)/g);
    return parts.map((part, pIdx) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return (
          <strong key={pIdx} className="font-bold text-slate-900">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return part;
    });
  };

  // Markdown Formatted Summary Renderer with clean, comfortable typography
  const renderFormattedMarkdown = (text, isCurrentlyStreaming) => {
    if (!text) return null;
    const lines = text.split("\n");

    return (
      <div className="space-y-2.5 text-[11px] sm:text-[11.5px] leading-[1.65] text-slate-700 font-sans select-text">
        {lines.map((line, lineIdx) => {
          const trimmed = line.trim();
          if (!trimmed) {
            return <div key={lineIdx} className="h-1" />;
          }

          // Header line
          if (trimmed.startsWith("### ") || trimmed.startsWith("## ")) {
            const headingText = trimmed.replace(/^#+\s*/, "");
            return (
              <h5
                key={lineIdx}
                className="text-[12px] sm:text-[12.5px] font-bold text-slate-900 mt-2.5 mb-1 tracking-tight flex items-center gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600 inline-block" />
                <span>{headingText}</span>
              </h5>
            );
          }

          // Bullet item
          if (/^[-•*]\s+/.test(trimmed)) {
            const bulletContent = trimmed.replace(/^[-•*]\s+/, "");
            return (
              <div key={lineIdx} className="flex items-start gap-1.5 pl-0.5">
                <span className="text-blue-500 font-bold shrink-0 text-[12px] leading-tight">•</span>
                <span className="flex-1">{renderInlineFormatting(bulletContent)}</span>
              </div>
            );
          }

          // Numbered item
          const numberMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
          if (numberMatch) {
            return (
              <div key={lineIdx} className="flex items-start gap-1.5 pl-0.5">
                <span className="font-bold text-blue-600 shrink-0 text-[9px] bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded-sm mt-0.5">
                  {numberMatch[1]}
                </span>
                <span className="flex-1">{renderInlineFormatting(numberMatch[2])}</span>
              </div>
            );
          }

          // Regular paragraph
          return (
            <p key={lineIdx} className="text-slate-700">
              {renderInlineFormatting(line)}
            </p>
          );
        })}
        {isCurrentlyStreaming && <span className="ai-typing-cursor" title="Typing..." />}
      </div>
    );
  };

  // Details Tab Rows (Details & Sharing)
  const detailRows = useMemo(() => {
    if (!documentDetails) return [];
    return [
      {
        label: "Owner",
        value: documentDetails.owner || documentDetails.owner_email || "N/A",
      },
      {
        label: "Created",
        value: documentDetails.upload_date
          ? new Date(documentDetails.upload_date).toLocaleString("en-GB")
          : "N/A",
      },
      {
        label: "Last Updated",
        value: documentDetails.updated_at
          ? new Date(documentDetails.updated_at).toLocaleString("en-GB")
          : "N/A",
      },
      {
        label: "Size",
        value: documentDetails.size ? formatFileSize(documentDetails.size) : "N/A",
      },
    ];
  }, [documentDetails, formatFileSize]);

  const versionRows = versionsList || [];
  const askDisabled = !aiQuestion.trim() || aiLoading || !isAssistantTab;

  const handleAsk = () => {
    if (!aiQuestion.trim()) return;
    setShowChatPanel(true);
    handleAskQuestion();
  };

  const handleCloseChat = () => {
    setShowChatPanel(false);
    setAiQuestion("");
    if (typeof setAiAnswer === "function") setAiAnswer("");
    if (typeof setChatMessages === "function") setChatMessages([]);
  };

  return (
    <div className="flex h-full min-h-0 w-full lg:w-[340px] shrink-0 flex-col border-l-0 lg:border-l border-[#e9edf5] bg-[#f8fbff] text-left">
      {/* Top Header & Tab Toggle */}
      <div className="border-b border-[#e9edf5] bg-white px-3 py-2.5 shadow-2xs">
        <div className="flex items-center justify-between gap-1 mb-2">
          <div className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-tight text-[#0f172a]">
            <div className="flex h-4.5 w-4.5 items-center justify-center rounded-md bg-blue-600 text-white shadow-2xs">
              <Sparkles size={10} className="animate-pulse" />
            </div>
            <span>AI ASSISTANT</span>
          </div>
          <span className="rounded-full bg-blue-50 border border-blue-200/60 px-1.5 py-0.2 text-[8px] font-bold text-blue-600">
            AI 2.0
          </span>
        </div>

        <div className="grid w-full grid-cols-2 gap-0.5 rounded-lg bg-[#f1f5f9] p-0.5 border border-slate-200/50">
          <button
            onClick={() => setActiveTab("aiAssistant")}
            className={`inline-flex h-7 items-center justify-center gap-1 rounded-md px-1.5 text-center text-[9.5px] font-bold transition cursor-pointer ${
              isAssistantTab
                ? "bg-white text-blue-600 shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
                : "text-slate-500 hover:text-slate-800"
            }`}
            type="button"
          >
            <Sparkles size={11} className={isAssistantTab ? "text-blue-600" : "text-slate-400"} />
            <span>Assistant</span>
          </button>
          <button
            onClick={() => setActiveTab("detailsSharing")}
            className={`inline-flex h-7 items-center justify-center gap-1 rounded-md px-1.5 text-center text-[9.5px] font-bold transition cursor-pointer ${
              !isAssistantTab
                ? "bg-white text-blue-600 shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
                : "text-slate-500 hover:text-slate-800"
            }`}
            type="button"
          >
            <Info size={11} className={!isAssistantTab ? "text-blue-600" : "text-slate-400"} />
            <span>Details & Sharing</span>
          </button>
        </div>
      </div>

      {isAssistantTab ? (
        <div className="flex min-h-0 flex-1 flex-col px-3 py-2.5">
          {/* Sub-Tab Navigation Bar: Exactly 2 tabs (Summary & Key Metadata) - smaller than the top buttons */}
          <div className="mb-2 grid grid-cols-2 gap-0.5 rounded-lg bg-[#f1f5f9] p-0.5 border border-slate-200/60">
            <button
              onClick={() => setActiveSubTab("summary")}
              className={`inline-flex h-6 items-center justify-center gap-1 rounded-md text-[9px] font-bold transition cursor-pointer ${
                activeSubTab === "summary"
                  ? "bg-white text-blue-600 shadow-2xs border border-slate-200/40"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              type="button"
            >
              <FileText size={10} />
              <span>Summary</span>
            </button>
            <button
              onClick={() => {
                setActiveSubTab("metadata");
                if (
                  hasGenerated &&
                  !hasAnimatedMetadata &&
                  !isMetaStreaming &&
                  totalRevealSteps > 0
                ) {
                  startMetadataStreaming(totalRevealSteps);
                }
              }}
              className={`inline-flex h-6 items-center justify-center gap-1 rounded-md text-[9px] font-bold transition cursor-pointer ${
                activeSubTab === "metadata"
                  ? "bg-white text-blue-600 shadow-2xs border border-slate-200/40"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              type="button"
            >
              <KeyRound size={10} />
              <span>Key Metadata</span>
              {hasGenerated && metadataEntries.length > 0 && (
                <span className="rounded-full bg-blue-100 text-blue-700 px-1 py-0 text-[7.5px] font-bold">
                  {metadataEntries.length}
                </span>
              )}
            </button>
          </div>

          {/* Main Content Card */}
          <div
            className={`flex min-h-0 flex-1 flex-col rounded-xl border border-blue-100/80 bg-white p-3 shadow-xs relative overflow-hidden transition-all ${
              showChatPanel ? "h-[220px]" : "flex-1"
            }`}
          >
            {/* STATE 1: Ready to Generate Hero Card (Shown by default for all documents until user clicks Generate) */}
            {!hasGenerated && !isGenerating && !isStreaming && !isMetaStreaming ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center p-3 my-auto">
                <div className="relative mb-3">
                  <div className="absolute inset-0 rounded-2xl bg-blue-500 blur-md opacity-25 animate-pulse" />
                  <div className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-md shadow-blue-500/25">
                    {activeSubTab === "metadata" ? <KeyRound size={20} /> : <Sparkles size={20} />}
                  </div>
                </div>

                <h4 className="text-[12.5px] font-bold text-slate-800 tracking-tight">
                  {activeSubTab === "metadata" ? "Key Metadata & Insights" : "Document Intelligence"}
                </h4>
                <p className="mt-1 text-[10px] text-slate-500 max-w-[240px] leading-relaxed">
                  {activeSubTab === "metadata"
                    ? "Click generate to extract structured metadata, document category and alert dates using AI."
                    : "Generate an executive summary and extract structured metadata using AI."}
                </p>

                {/* Feature Pills */}
                <div className="mt-2.5 flex flex-wrap justify-center gap-1 max-w-[260px]">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-100 px-2 py-0.5 text-[8.5px] font-semibold text-blue-700">
                    <FileText size={9.5} /> Smart Summary
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-100 px-2 py-0.5 text-[8.5px] font-semibold text-indigo-700">
                    <Tag size={9.5} /> Metadata & Entities
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-100 px-2 py-0.5 text-[8.5px] font-semibold text-amber-700">
                    <Calendar size={9.5} /> Alerts & Dates
                  </span>
                </div>

                {/* Fixed, Clean Primary Button with Proper Padding */}
                <button
                  onClick={() => triggerGenerate(false)}
                  disabled={summaryLoading || isGenerating}
                  className="mt-4 w-full max-w-[210px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-[11.5px] font-bold py-2.5 px-4 shadow-sm hover:shadow transition-all cursor-pointer"
                  type="button"
                >
                  <Sparkles size={14} className="shrink-0" />
                  <span>Generate {activeSubTab === "metadata" ? "Metadata" : "Summary"}</span>
                </button>
              </div>
            ) : isGenerating ? (
              /* STATE 2: AI Thinking / Processing */
              <div className="flex flex-1 flex-col items-center justify-center text-center p-4 my-auto">
                <div className="h-10 w-10 relative flex items-center justify-center mb-3">
                  <div className="absolute inset-0 rounded-full border-2 border-blue-100 border-t-blue-600 animate-spin" />
                  <Sparkles size={16} className="text-blue-600 animate-pulse" />
                </div>
                <h4 className="text-[12px] font-bold text-slate-800">
                  {activeSubTab === "metadata" ? "Analyzing Metadata..." : "Generating Summary..."}
                </h4>
                <p className="mt-1 text-[10px] text-blue-600 font-medium max-w-[240px] animate-pulse">
                  {generatingStepMessages[generatingStep]}
                </p>

                {/* Shimmering Progress Bar */}
                <div className="mt-3.5 h-1.5 w-48 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full w-full ai-shimmer" />
                </div>
              </div>
            ) : (
              /* STATE 3: Streaming or Completed Content View */
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Content Action Toolbar */}
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sparkles size={12} className="text-blue-600 shrink-0" />
                    <span className="text-[10.5px] font-bold text-slate-800 truncate">
                      {activeSubTab === "summary"
                        ? "Document Summary"
                        : "Key Metadata"}
                    </span>
                    {(activeSubTab === "summary" ? isStreaming : isMetaStreaming) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-1.5 py-0.2 text-[8px] font-bold text-blue-600 animate-pulse shrink-0">
                        Streaming
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(activeSubTab === "summary" ? isStreaming : isMetaStreaming) ? (
                      <button
                        onClick={handleSkipStreaming}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-0.8 text-[9px] font-bold transition cursor-pointer"
                        title="Skip typing animation"
                        type="button"
                      >
                        <FastForward size={10} />
                        <span>Skip</span>
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={handleCopySummary}
                          className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-blue-600 transition cursor-pointer"
                          title="Copy summary"
                          type="button"
                        >
                          {copiedSummary ? (
                            <Check size={11} className="text-emerald-600" />
                          ) : (
                            <Copy size={10.5} />
                          )}
                        </button>
                        <button
                          onClick={() => triggerGenerate(true)}
                          disabled={isGenerating || summaryLoading}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 px-2 py-0.8 text-[9px] font-bold transition cursor-pointer"
                          title="Re-analyze with AI"
                          type="button"
                        >
                          <RefreshCw size={9.5} className={isGenerating ? "animate-spin" : ""} />
                          <span>Regenerate</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* SubTab Views */}
                <div
                  ref={summaryScrollRef}
                  className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden pr-1 space-y-2"
                >
                  {/* Summary Section - ONLY SUMMARY IN ITS OWN BOX */}
                  {activeSubTab === "summary" && (
                    <div className="rounded-lg bg-[#fbfdff] p-2.5 border border-slate-150/80">
                      {displayedSummary ? (
                        renderFormattedMarkdown(displayedSummary, isStreaming)
                      ) : (
                        <p className="text-[11px] text-slate-400 italic">
                          No summary content available. Click Generate Summary above.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Metadata Section - Original Clean Cards UI with no horizontal scroll */}
                  {activeSubTab === "metadata" && (
                    <div className="space-y-1.5">
                      {metadataEntries.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-6 text-center text-[10px] text-slate-400">
                          <p>No structured metadata available for this document.</p>
                        </div>
                      ) : (
                        <div key={metadataAnimKey} className="space-y-1.5">
                          {metadataEntries.map((item, idx) => {
                            const stepInfo = itemStepInfo[idx] || { startIndex: 0 };
                            const isCardVisible =
                              !isMetaStreaming ||
                              hasAnimatedMetadata ||
                              revealedMetaCount > stepInfo.startIndex;

                            if (!isCardVisible) return null;

                            return (
                              <div
                                key={item.rawKey || item.label || idx}
                                className={`group rounded-lg border border-slate-200/80 bg-white p-2.5 text-left shadow-2xs hover:border-blue-200 hover:shadow-xs transition-all overflow-hidden ${
                                  isMetaStreaming ? "ai-card-reveal" : ""
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {getMetadataIcon(item.rawKey || item.label)}
                                    <span className="text-[10px] font-bold text-slate-800 truncate">
                                      {item.label}
                                    </span>
                                  </div>
                                  <button
                                    onClick={() =>
                                      handleCopyMetadataValue(item.label, item.value)
                                    }
                                    className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 text-slate-400 hover:text-blue-600 rounded cursor-pointer shrink-0"
                                    title="Copy value"
                                    type="button"
                                  >
                                    {copiedKey === item.label ? (
                                      <Check size={11} className="text-emerald-600" />
                                    ) : (
                                      <Copy size={10.5} />
                                    )}
                                  </button>
                                </div>
                                <div className="pl-4.5 break-words">
                                  {item.isDate ? (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[9.5px] font-bold text-amber-800">
                                      <Calendar size={10} />
                                      <span>{String(item.value)}</span>
                                    </span>
                                  ) : (
                                    renderInsightValue(item.value, stepInfo.startIndex)
                                  )}
                                </div>
                              </div>
                            );
                          })}

                          {isMetaStreaming && revealedMetaCount < totalRevealSteps && (
                            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-dashed border-blue-200 bg-blue-50/50 text-[9.5px] font-medium text-blue-600 animate-pulse">
                              <Sparkles size={11} className="shrink-0 text-blue-500" />
                              <span>Extracting next insight...</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Chat Panel (when active) */}
          {showChatPanel && (
            <div ref={chatPanelRef} className="mt-2 flex h-[180px] min-h-[180px] min-w-0 flex-col rounded-xl border border-blue-100 bg-white p-2.5 shadow-xs">
              <div className="mb-1.5 flex items-center justify-between pb-1 border-b border-slate-100">
                <div className="flex items-center gap-1 text-[10px] font-bold text-slate-800">
                  <Bot size={12} className="text-blue-600" />
                  <span>AI Assistant</span>
                </div>
                <button
                  onClick={handleCloseChat}
                  type="button"
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                  title="Close chat"
                >
                  <X size={11} />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto flex flex-col gap-2 p-1">
                {chatMessages.length === 0 && !aiLoading && (
                  <div className="flex flex-col items-center justify-center flex-1 py-4 text-center text-slate-400 select-none">
                    <div className="h-7 w-7 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center mb-1.5">
                      <Bot size={14} className="text-blue-600" />
                    </div>
                    <p className="text-[10px] font-bold text-slate-700">Ask AI about this document</p>
                    <p className="text-[8.5px] text-slate-400 mt-0.5">Type your question below and press Enter</p>
                  </div>
                )}
                {chatMessages.map((msg, index) => (
                  <div
                    key={index}
                    className={`flex flex-col ${
                      msg.sender === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    {msg.sender === "ai" && (
                      <div className="flex items-center gap-1 mb-0.5 select-none">
                        <Bot size={10} className="text-blue-600" />
                        <span className="text-[8px] font-bold text-blue-600 uppercase tracking-wider">
                          AI Assistant
                        </span>
                      </div>
                    )}
                    <div
                      className={`px-2.5 py-1.5 rounded-xl text-[9.5px] leading-normal break-words max-w-[85%] ${
                        msg.sender === "user"
                          ? "bg-blue-600 text-white rounded-tr-none"
                          : "bg-slate-100 text-slate-800 rounded-tl-none border border-slate-200/60"
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    </div>
                  </div>
                ))}

                {aiLoading && (
                  <div className="flex flex-col items-start">
                    <div className="flex items-center gap-1 mb-0.5 select-none">
                      <Bot size={10} className="text-blue-600" />
                      <span className="text-[8px] font-bold text-blue-600 uppercase tracking-wider">
                        AI Assistant
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5 bg-blue-50 text-blue-600 rounded-xl rounded-tl-none border border-blue-200 text-[9.5px] font-medium flex items-center gap-1">
                      <span className="w-1 h-1 bg-blue-600 rounded-full animate-bounce duration-1000" />
                      <span className="w-1 h-1 bg-blue-600 rounded-full animate-bounce duration-1000 [animation-delay:0.2s]" />
                      <span className="w-1 h-1 bg-blue-600 rounded-full animate-bounce duration-1000 [animation-delay:0.4s]" />
                    </div>
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Details & Sharing Tab */
        <div className="flex-1 overflow-y-auto px-3.5 py-3">
          <div className="rounded-xl border border-[#e6edf8] bg-white p-3 shadow-2xs">
            <div className="mb-3">
              <h4 className="mb-2 flex items-center gap-1 text-[10px] font-bold text-slate-900">
                <Info size={11} className="text-blue-600" />
                <span>Document Details</span>
                {detailsLoading && (
                  <span className="text-[8.5px] font-medium text-slate-400">Loading...</span>
                )}
              </h4>

              {detailRows.length > 0 ? (
                <div className="space-y-1.5">
                  {detailRows.map((row) => (
                    <div
                      key={row.label}
                      className="flex items-start gap-1.5 text-[9.5px] leading-[1.35]"
                    >
                      <span className="w-[72px] shrink-0 font-semibold text-slate-500">
                        {row.label}
                      </span>
                      <span className="break-words text-slate-900 font-medium">
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[9.5px] text-slate-400">
                  {detailsLoading ? "Loading details..." : "No details available."}
                </p>
              )}
            </div>

            <div className="mb-3 border-t border-slate-100 pt-3">
              <h4 className="mb-1.5 flex items-center gap-1 text-[10px] font-bold text-slate-900">
                <Clock3 size={11} className="text-blue-600" />
                <span>Version History</span>
                {source === "shared" && versionRows.length === 1 && (
                  <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[8px] font-semibold text-blue-700">
                    Shared only
                  </span>
                )}
              </h4>

              <div className="max-h-[180px] space-y-1.5 overflow-y-auto pr-1">
                {versionRows.length > 0 ? (
                  versionRows.map((version) => {
                    const isCurrentVersion =
                      activeFile &&
                      ((!activeFile.isVersion &&
                        (version.tag === "original" || version.version_number === 0)) ||
                        (activeFile.isVersion &&
                          version.version_number === activeFile.versionNum));

                    const isClickable = !isCurrentVersion;
                    const versionLabel =
                      version.tag === "original"
                        ? "Original Version"
                        : `Version ${version.version_number}`;

                    return (
                      <button
                        key={version.id}
                        onClick={() => isClickable && handleVersionClick(version)}
                        disabled={!isClickable}
                        type="button"
                        className={`w-full rounded-lg border px-2 py-1.5 text-left transition ${
                          isCurrentVersion
                            ? "border-blue-200 bg-blue-50/70 cursor-default"
                            : "border-slate-200/80 bg-slate-50 hover:border-blue-300 hover:bg-white cursor-pointer"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[9.5px] font-bold text-slate-800">
                            {versionLabel}
                          </p>
                          <div className="flex items-center gap-1 shrink-0">
                            {handleCompareVersion && versionRows.length > 1 && (
                              <span
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCompareVersion(version);
                                }}
                                className="inline-flex items-center gap-1 rounded bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-1.5 py-0.5 text-[8px] font-bold text-indigo-700 transition cursor-pointer"
                                title={`Compare ${versionLabel} with Current in Split View`}
                              >
                                <Columns2 size={9} />
                                <span>Compare</span>
                              </span>
                            )}
                            {isCurrentVersion && (
                              <span className="rounded-full bg-blue-600 px-1.5 py-0.2 text-[8px] font-bold text-white">
                                Current
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="mt-0.5 text-[8.5px] text-slate-500">
                          Uploaded:{" "}
                          {version.upload_date
                            ? new Date(version.upload_date).toLocaleString("en-GB")
                            : "N/A"}
                        </p>
                        {version.comment && version.comment !== "No comment provided." && (
                          <p className="mt-0.5 text-[8.5px] text-slate-500">
                            Comment: {version.comment}
                          </p>
                        )}
                        <p className="mt-0.5 text-[8.5px] text-slate-500">
                          Size: {version.size ? formatFileSize(version.size) : "N/A"}
                        </p>
                      </button>
                    );
                  })
                ) : (
                  <p className="py-2 text-center text-[9.5px] text-slate-400">
                    {versionsLoading
                      ? "Loading versions..."
                      : "No version history available."}
                  </p>
                )}
              </div>
            </div>

            {(source !== "shared" ||
              (
                shareRole ||
                docDetails?.shared_role ||
                docDetails?.role ||
                ""
              ).toLowerCase() === "owner") && (
              <div className="border-t border-slate-100 pt-3">
                <h4 className="mb-2 flex items-center gap-1 text-[10px] font-bold text-slate-900">
                  <Share2 size={11} className="text-blue-600" />
                  <span>Sharing & Collaboration</span>
                </h4>
                <button
                  onClick={handleShareClick}
                  type="button"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] py-2.5 px-4 text-[11.5px] font-bold text-white transition-all shadow-sm hover:shadow cursor-pointer"
                >
                  <Share2 size={13} className="shrink-0" />
                  <span>Share with People</span>
                  <ChevronRight size={13} className="shrink-0 ml-1 opacity-80" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom Ask Question Input */}
      <div ref={chatInputContainerRef} className="border-t border-[#e8edf7] bg-white px-3 py-2.5">
        <div className="relative">
          <input
            type="text"
            placeholder={
              isAssistantTab
                ? "e.g., What is the main conclusion?"
                : "AI Assistant tab is disabled..."
            }
            value={aiQuestion}
            onFocus={() => {
              if (isAssistantTab) {
                setShowChatPanel(true);
              }
            }}
            onClick={() => {
              if (isAssistantTab) {
                setShowChatPanel(true);
              }
            }}
            onChange={(e) => setAiQuestion(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAsk()}
            disabled={!isAssistantTab}
            className={`h-8 w-full rounded-full border border-slate-200 pl-3 pr-9 text-[10px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 ${
              !isAssistantTab
                ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                : "bg-white"
            }`}
          />
          <button
            onClick={handleAsk}
            disabled={askDisabled}
            type="button"
            className={`absolute right-1 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full transition ${
              askDisabled
                ? "cursor-not-allowed bg-slate-200 text-slate-400"
                : "bg-blue-600 text-white hover:bg-blue-700 cursor-pointer shadow-xs"
            }`}
            title="Ask AI"
          >
            <Send size={10} />
          </button>
        </div>
      </div>

      {showShareWithinModal && (
        <ShareModal
          fileId={getShareFileData().id}
          fileName={getShareFileData().filename}
          isVersion={getShareFileData().isVersion}
          versionNumber={getShareFileData().version_number}
          shareItem={shareItem}
          setShareItem={setShareItem}
          isOpen={showShareWithinModal}
          onClose={() => setShowShareWithinModal(false)}
          onShareSuccess={() => setShowShareWithinModal(false)}
          setSelectedItems={setSelectedItems}
          axiosInstance={axiosInstance}
          API_URL={API_URL}
          RAG_URL={RAG_URL}
          toast={toast}
        />
      )}
    </div>
  );
};

export default ViewerSidebar;

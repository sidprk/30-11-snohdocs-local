import React, { useState, useEffect, useMemo, useCallback } from "react";
import ReactDOM from "react-dom";
import axios from "axios";
import Select from "react-select";
import { jwtDecode } from "jwt-decode";
import { FaRegCopy, FaInfinity } from "react-icons/fa";
import { FiSettings, FiLock } from "react-icons/fi";
import { FaEye, FaPencilAlt, FaCrown } from "react-icons/fa";
import { Share2, X, Users, Globe, Check, Clock, Link as LinkIcon, AlertCircle, Shield, Mail, Trash2, RefreshCw, ChevronDown } from "lucide-react";
import { showApprovalToast } from "../../utils/approvalToast";

const ShareModal = ({
  fileId,
  folderId,
  fileName,
  folderName,
  isOpen,
  onClose,
  onShareSuccess,
  multipleItems,
  selectedGroup,
  shareItem,
  ownerUserId,
  setShareItem,
  setSelectedItems,
  isVersion,
  versionNumber,
  axiosInstance,
  API_URL,
  toast: propToast,
  redactions,
  onClearRedactions,
  onOpenRedactModal,
}) => {
  // Sync body class and dispatch global event when ShareModal is toggled
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add("share-modal-open");
      window.dispatchEvent(new CustomEvent("share-modal-toggle", { detail: { isOpen: true } }));
    } else {
      document.body.classList.remove("share-modal-open");
      window.dispatchEvent(new CustomEvent("share-modal-toggle", { detail: { isOpen: false } }));
    }
    return () => {
      document.body.classList.remove("share-modal-open");
      window.dispatchEvent(new CustomEvent("share-modal-toggle", { detail: { isOpen: false } }));
    };
  }, [isOpen]);

  console.log("📤 ShareModal props toast:", propToast);
  const toast = propToast || {
    success: (msg) => {
      console.log("Success Toast:", msg);
      alert(msg);
    },
    error: (msg) => {
      console.error("Error Toast:", msg);
      alert(msg);
    },
    warn: (msg) => {
      console.warn("Warning Toast:", msg);
      alert(msg);
    },
    info: (msg) => {
      console.log("Info Toast:", msg);
      alert(msg);
    }
  };
  const finalIsVersion = isVersion || shareItem?.isVersion || false;
  const finalVersionNumber = versionNumber || shareItem?.versionNumber || shareItem?.version_number || 0;

  console.log("🔥 SHARE MODAL DATA", {
    fileId,
    finalIsVersion,
    finalVersionNumber,
    shareItem
  });

  const targetFileName = fileName || shareItem?.filename || shareItem?.file_name || shareItem?.name || "";
  const targetMime = (shareItem?.mimetype || shareItem?.file_type || shareItem?.mime_type || "").toLowerCase();
  const isMultiple = Array.isArray(multipleItems) && multipleItems.length > 1;
  const isOfficeDoc =
    /\.(docx?|pptx?|xlsx?|odt|ods|odp|rtf|csv|txt|log)$/i.test(targetFileName) ||
    targetMime.includes("word") ||
    targetMime.includes("presentation") ||
    targetMime.includes("sheet") ||
    targetMime.includes("excel") ||
    targetMime.includes("officedocument") ||
    targetMime.startsWith("text/");
  const isMaskable =
    !folderId &&
    shareItem?.type !== "folder" &&
    !isMultiple &&
    (targetMime.includes("pdf") ||
      targetMime.startsWith("image/") ||
      isOfficeDoc ||
      /\.(pdf|jpg|jpeg|png|webp|bmp|gif|svg|docx?|pptx?|xlsx?|odt|ods|odp|rtf|csv|txt|log)$/i.test(targetFileName));

  // Resolve effective redactions from props, shareItem, or localStorage
  const effectiveDocId = fileId || shareItem?.id || shareItem?.document_id || shareItem?.documentId;

  const [localRedactions, setLocalRedactions] = useState(() => {
    if (Array.isArray(redactions) && redactions.length > 0) return redactions;
    if (Array.isArray(shareItem?.redactions) && shareItem.redactions.length > 0) return shareItem.redactions;
    if (effectiveDocId) {
      try {
        const stored = sessionStorage.getItem(`snoh_doc_redactions_${effectiveDocId}`) || localStorage.getItem(`snoh_doc_redactions_${effectiveDocId}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (e) {}
    }
    return [];
  });

  useEffect(() => {
    if (isOpen) {
      if (Array.isArray(redactions) && redactions.length > 0) {
        setLocalRedactions(redactions);
      } else if (Array.isArray(shareItem?.redactions) && shareItem.redactions.length > 0) {
        setLocalRedactions(shareItem.redactions);
      } else if (effectiveDocId) {
        try {
          const stored = sessionStorage.getItem(`snoh_doc_redactions_${effectiveDocId}`) || localStorage.getItem(`snoh_doc_redactions_${effectiveDocId}`);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setLocalRedactions(parsed);
              return;
            }
          }
        } catch (e) {}
        setLocalRedactions([]);
      } else {
        setLocalRedactions([]);
      }
    }
  }, [redactions, shareItem?.redactions, effectiveDocId, isOpen]);

  const effectiveRedactions = useMemo(() => {
    if (Array.isArray(localRedactions) && localRedactions.length > 0) return localRedactions;
    if (Array.isArray(redactions) && redactions.length > 0) return redactions;
    if (Array.isArray(shareItem?.redactions) && shareItem.redactions.length > 0) return shareItem.redactions;
    if (effectiveDocId) {
      try {
        const stored = sessionStorage.getItem(`snoh_doc_redactions_${effectiveDocId}`) || localStorage.getItem(`snoh_doc_redactions_${effectiveDocId}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (e) {}
    }
    return [];
  }, [localRedactions, redactions, shareItem, effectiveDocId]);

  const handleClearMasks = () => {
    if (effectiveDocId) {
      try {
        localStorage.removeItem(`snoh_doc_redactions_${effectiveDocId}`);
        sessionStorage.removeItem(`snoh_doc_redactions_${effectiveDocId}`);
      } catch (e) { }
    }
    setLocalRedactions([]);
    if (shareItem) {
      shareItem.redactions = [];
    }
    if (typeof setShareItem === "function") {
      setShareItem((prev) => (prev ? { ...prev, redactions: [] } : prev));
    }
    if (typeof onClearRedactions === "function") {
      onClearRedactions();
    }
    toast.info("Masks removed for this share.");
  };

  const handleEditMasks = () => {
    const targetItem = shareItem ? { ...shareItem } : { id: fileId, filename: fileName };
    targetItem.redactions = effectiveRedactions;
    if (onOpenRedactModal) {
      onOpenRedactModal(targetItem, effectiveRedactions);
    }
    if (typeof setShareItem === "function") {
      setShareItem({ id: null, type: null });
    }
  };

  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [selectedRecipients, setSelectedRecipients] = useState([]);
  const [fetchedOwnerId, setFetchedOwnerId] = useState(null);

  const currentUserId = useMemo(() => {
    try {
      const token = localStorage.getItem("token");
      if (token) {
        const decoded = jwtDecode(token);
        if (decoded?.userId || decoded?.id) return Number(decoded.userId || decoded.id);
      }
      const userStr = localStorage.getItem("user");
      if (userStr) {
        const u = JSON.parse(userStr);
        if (u?.id || u?.userId) return Number(u.id || u.userId);
      }
    } catch (e) {
      console.error("Error decoding token in ShareModal:", e);
    }
    return null;
  }, []);

  const effectiveOwnerId = useMemo(() => {
    if (ownerUserId) return Number(ownerUserId);
    if (shareItem?.user_id) return Number(shareItem.user_id);
    if (shareItem?.owner_id) return Number(shareItem.owner_id);
    if (shareItem?.created_by) return Number(shareItem.created_by);
    if (fetchedOwnerId) return Number(fetchedOwnerId);
    if (Array.isArray(multipleItems) && multipleItems.length > 0) {
      const firstOwner = multipleItems[0]?.user_id || multipleItems[0]?.owner_id || multipleItems[0]?.created_by;
      if (firstOwner) return Number(firstOwner);
    }
    return null;
  }, [ownerUserId, shareItem, fetchedOwnerId, multipleItems]);

  const excludedUserIds = useMemo(() => {
    const ids = new Set();
    if (currentUserId) ids.add(Number(currentUserId));
    if (effectiveOwnerId) ids.add(Number(effectiveOwnerId));
    if (ownerUserId) ids.add(Number(ownerUserId));
    if (fetchedOwnerId) ids.add(Number(fetchedOwnerId));
    if (shareItem?.user_id) ids.add(Number(shareItem.user_id));
    if (shareItem?.owner_id) ids.add(Number(shareItem.owner_id));
    if (shareItem?.created_by) ids.add(Number(shareItem.created_by));
    if (Array.isArray(multipleItems)) {
      multipleItems.forEach((item) => {
        if (item?.user_id) ids.add(Number(item.user_id));
        if (item?.owner_id) ids.add(Number(item.owner_id));
        if (item?.created_by) ids.add(Number(item.created_by));
      });
    }
    return ids;
  }, [currentUserId, effectiveOwnerId, ownerUserId, fetchedOwnerId, shareItem, multipleItems]);
  const [expiry, setExpiry] = useState("");
  const [publicLink, setPublicLink] = useState("");
  const [selectedRole, setSelectedRole] = useState("Viewer");
  const [copySuccess, setCopySuccess] = useState(false);
  const [settingsMode, setSettingsMode] = useState(false);
  const [shareType, setShareType] = useState("within");
  const [email, setEmail] = useState("");
  const [emailList, setEmailList] = useState([]);
  const [emailInput, setEmailInput] = useState("");
  const [sharingDuration, setSharingDuration] = useState("temporary");
  const [expirationType, setExpirationType] = useState("24h"); // "24h", "7d", "custom", "permanent"
  const [customExpiry, setCustomExpiry] = useState("");
  const [isGeneratingLink, setIsGeneratingLink] = useState(false); // NEW: loading state
  const [isSharing, setIsSharing] = useState(false);
  const [advancedSettingsOpen, setAdvancedSettingsOpen] = useState(true); // Open by default so expiry options are immediately clear
  const [passwordProtected, setPasswordProtected] = useState(false);
  const [password, setPassword] = useState("");
  const [generatedPassword, setGeneratedPassword] = useState("");
  const [keyCopied, setKeyCopied] = useState(false);

  const addEmails = (inputStr) => {
    if (!inputStr || !inputStr.trim()) return;
    const pieces = inputStr
      .split(/[,;\s\n]+/)
      .map((p) => p.trim())
      .filter(Boolean);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const validToAdd = [];
    const invalid = [];

    const ownerOrSelfEmails = new Set(
      users
        .filter((u) => excludedUserIds.has(Number(u.id)))
        .map((u) => (u.email || "").toLowerCase().trim())
        .filter(Boolean)
    );
    if (shareItem?.owner_email) ownerOrSelfEmails.add(shareItem.owner_email.toLowerCase().trim());
    if (shareItem?.uploader_email) ownerOrSelfEmails.add(shareItem.uploader_email.toLowerCase().trim());

    for (const piece of pieces) {
      if (!emailRegex.test(piece)) {
        invalid.push(piece);
        continue;
      }
      const lower = piece.toLowerCase();
      if (ownerOrSelfEmails.has(lower)) {
        toast.warn(`Cannot share with owner/self: ${piece}`);
        continue;
      }
      if (emailList.some((e) => e.toLowerCase() === lower) || validToAdd.some((e) => e.toLowerCase() === lower)) {
        continue;
      }
      validToAdd.push(piece);
    }

    if (invalid.length > 0) {
      toast.warn(`Invalid email format: ${invalid.join(", ")}`);
    }

    if (validToAdd.length > 0) {
      setEmailList((prev) => [...prev, ...validToAdd]);
    }
    setEmailInput("");
  };

  const removeEmail = (indexToRemove) => {
    setEmailList((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleEmailKeyDown = (e) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";" || e.key === "Tab" || e.key === " ") {
      e.preventDefault();
      addEmails(emailInput);
    } else if (e.key === "Backspace" && !emailInput && emailList.length > 0) {
      removeEmail(emailList.length - 1);
    }
  };

  const handleEmailPaste = (e) => {
    const pasteData = e.clipboardData.getData("text");
    if (pasteData && (pasteData.includes("@") || pasteData.includes(",") || pasteData.includes(";") || pasteData.includes("\n"))) {
      e.preventDefault();
      addEmails(pasteData);
    }
  };

  const handleEmailBlur = () => {
    if (emailInput.trim()) {
      addEmails(emailInput);
    }
  };

  const getEffectiveExpiryDate = () => {
    const now = new Date();
    if (expirationType === "24h") {
      return new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    }
    if (expirationType === "7d") {
      return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    }
    if (expirationType === "custom") {
      if (!customExpiry) return null;
      const parsed = new Date(customExpiry);
      if (isNaN(parsed.getTime())) return null;
      return parsed.toISOString();
    }
    if (expirationType === "permanent") {
      return new Date(now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000).toISOString();
    }
    return null;
  };

  const handleSendEmail = async () => {
    if (expirationType === "custom" && !customExpiry) {
      toast.warn("Please select a custom expiration date & time first.");
      return;
    }

    // Collect all emails (chips + any uncommitted text in the input)
    let allEmails = [...emailList];
    if (emailInput.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const uncommitted = emailInput
        .split(/[,;\s\n]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      for (const piece of uncommitted) {
        if (emailRegex.test(piece) && !allEmails.some((e) => e.toLowerCase() === piece.toLowerCase())) {
          allEmails.push(piece);
        }
      }
    }

    allEmails = [...new Set(allEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))];

    if (allEmails.length === 0) {
      toast.warn("Please enter at least one recipient email address.");
      return;
    }

    // Always generate link with all current recipient emails to ensure all recipients are logged and signed
    const generated = await handleGenerateLink(allEmails);
    if (!generated || !generated.url) {
      toast.error("Failed to generate link for sharing.");
      return;
    }
    const currentLink = generated.url;
    const currentGeneratedPassword = generated.encryptedPassword || generatedPassword || "";

    let shareToken = "";
    if (currentLink.includes("token=")) {
      shareToken = currentLink.split("token=")[1].split("&")[0];
    }

    if (!shareToken) {
      toast.error("Invalid public link token. Please re-generate the link.");
      return;
    }

    setIsSharing(true);
    try {
      const token = localStorage.getItem("token");
      const isFolder = !!folderId || shareItem?.type === "folder";

      await axiosInstance.post(
        `/api/send-email`,
        {
          recipient: allEmails,
          token: shareToken,
          shareType: isFolder ? "folder" : "document",
          documentId: !isFolder ? (shareItem?.document_id || fileId || shareItem?.id) : undefined,
          folderId: isFolder ? (folderId || shareItem?.id) : undefined,
          role: selectedRole,
          sharingDuration: expirationType === "permanent" ? "permanent" : "temporary",
          expirationType: expirationType,
          expiryDate: getEffectiveExpiryDate(),
          accessPassword: currentGeneratedPassword || (passwordProtected ? password : ""),
          itemName: targetFileName || fileName || folderName || "",
          frontendUrl: typeof window !== "undefined" ? window.location.origin : undefined,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (typeof setSelectedItems === "function") setSelectedItems([]);
      fetchCollaborators();
      window.dispatchEvent(new Event("documentsUpdated"));
      if (allEmails.length === 1) {
        toast.success(`Email sent successfully to ${allEmails[0]}!`);
      } else {
        toast.success(`Successfully shared with ${allEmails.length} recipients!`);
      }
      setEmailList([]);
      setEmailInput("");
      setEmail("");
      onClose();
    } catch (err) {
      console.error("DEBUG: Error sending email:", err);
      const errorMsg = err.response?.data?.details || err.response?.data?.message || err.message || "Failed to send email.";
      toast.error(`Failed to send email: ${errorMsg}`);
    } finally {
      setIsSharing(false);
    }
  };

  const effectiveItemType = folderId || shareItem?.type === "folder" ? "folder" : "file";
  const effectiveShareItemId = folderId || fileId || shareItem?.id || shareItem?.document_id || shareItem?.documentId;

  const [collaborators, setCollaborators] = useState({ owner: null, internal: [], external: [] });
  const [loadingCollaborators, setLoadingCollaborators] = useState(false);
  const [updatingRecipientId, setUpdatingRecipientId] = useState(null);

  const fetchCollaborators = useCallback(async () => {
    if (!effectiveShareItemId || (Array.isArray(multipleItems) && multipleItems.length > 1)) return;
    try {
      setLoadingCollaborators(true);
      const token = localStorage.getItem("token");
      const res = await axiosInstance.get(`/api/documents/item-shares/${effectiveItemType}/${effectiveShareItemId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.data) {
        setCollaborators({
          owner: res.data.owner || null,
          internal: res.data.internal || [],
          external: res.data.external || [],
        });
        if (res.data.owner?.id) {
          setFetchedOwnerId(res.data.owner.id);
        }
      }
    } catch (err) {
      console.error("Error fetching item shares:", err);
    } finally {
      setLoadingCollaborators(false);
    }
  }, [axiosInstance, effectiveItemType, effectiveShareItemId, multipleItems]);

  const handleUpdateInternalRole = async (collab, newRole) => {
    const recId = collab.recipient_id || collab.user_id || collab.group_id;
    const recType = collab.recipient_type || collab.target_type || "user";
    try {
      setUpdatingRecipientId(`internal-${recType}-${recId}`);
      const token = localStorage.getItem("token");
      await axiosInstance.put(
        "/api/documents/share-permission",
        {
          itemType: effectiveItemType,
          itemId: effectiveShareItemId,
          targetId: recId,
          targetType: recType,
          recipientId: recId,
          recipientType: recType,
          shareId: collab.share_id,
          role: newRole,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`Permission updated to ${newRole} for ${collab.recipient_name || collab.name || "user"}`);
      fetchCollaborators();
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error updating share permission:", err);
      toast.error(err.response?.data?.message || "Failed to update permission");
    } finally {
      setUpdatingRecipientId(null);
    }
  };

  const handleRemoveInternalRecipient = async (collab) => {
    const recId = collab.recipient_id || collab.user_id || collab.group_id;
    const recType = collab.recipient_type || collab.target_type || "user";
    if (!window.confirm(`Are you sure you want to remove access for ${collab.recipient_name || collab.name || "this recipient"}?`)) {
      return;
    }
    try {
      setUpdatingRecipientId(`internal-${recType}-${recId}`);
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        "/api/documents/unshare-recipient",
        {
          itemType: effectiveItemType,
          itemId: effectiveShareItemId,
          targetId: recId,
          targetType: recType,
          recipientId: recId,
          recipientType: recType,
          shareId: collab.share_id,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`Access removed for ${collab.recipient_name || collab.name || "recipient"}`);
      fetchCollaborators();
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error unsharing recipient:", err);
      toast.error(err.response?.data?.message || "Failed to remove recipient");
    } finally {
      setUpdatingRecipientId(null);
    }
  };

  const handleUpdateExternalRole = async (extShare, newRole) => {
    try {
      setUpdatingRecipientId(`ext-${extShare.id}`);
      const token = localStorage.getItem("token");
      await axiosInstance.put(
        `/api/documents/external-share-permission/${extShare.id}`,
        { role: newRole },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`Permission updated to ${newRole} for ${extShare.email || "external link"}`);
      fetchCollaborators();
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error updating external share role:", err);
      toast.error(err.response?.data?.message || "Failed to update permission");
    } finally {
      setUpdatingRecipientId(null);
    }
  };

  const handleRevokeExternalShare = async (extShare) => {
    if (!window.confirm(`Revoke access for ${extShare.email || "this external link"}?`)) {
      return;
    }
    try {
      setUpdatingRecipientId(`ext-${extShare.id}`);
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        `/api/documents/revoke-external-share/${extShare.id}`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`Access revoked for ${extShare.email || "external link"}`);
      fetchCollaborators();
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error revoking external share:", err);
      toast.error(err.response?.data?.message || "Failed to revoke access");
    } finally {
      setUpdatingRecipientId(null);
    }
  };

  const handleRestoreExternalShare = async (extShare) => {
    try {
      setUpdatingRecipientId(`ext-${extShare.id}`);
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        `/api/documents/restore-external-share/${extShare.id}`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`Access restored for ${extShare.email || "external link"}`);
      fetchCollaborators();
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error restoring external share:", err);
      toast.error(err.response?.data?.message || "Failed to restore access");
    } finally {
      setUpdatingRecipientId(null);
    }
  };

  const handleDeleteExternalShare = async (extShare) => {
    if (!window.confirm(`Delete external share record for ${extShare.email || "this link"}?`)) {
      return;
    }
    try {
      setUpdatingRecipientId(`ext-${extShare.id}`);
      const token = localStorage.getItem("token");
      await axiosInstance.delete(
        `/api/documents/external-share/${extShare.id}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success("External share deleted");
      fetchCollaborators();
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (err) {
      console.error("Error deleting external share:", err);
      toast.error(err.response?.data?.message || "Failed to delete share");
    } finally {
      setUpdatingRecipientId(null);
    }
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const token = localStorage.getItem("token");
        const fetchPromises = [
          axiosInstance.get(`/api/users/all`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          axiosInstance.get(`/api/groups/all-groups`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ];

        const needOwnerFetch = !ownerUserId && !shareItem?.user_id && !shareItem?.owner_id && !!fileId;
        if (needOwnerFetch) {
          fetchPromises.push(
            axiosInstance.get(`/api/documents/${fileId}/details`, {
              headers: { Authorization: `Bearer ${token}` },
            })
          );
        }

        const results = await Promise.allSettled(fetchPromises);
        const usersRes = results[0];
        const groupsRes = results[1];
        const detailsRes = results[2];

        if (usersRes.status === "fulfilled" && usersRes.value?.data) {
          setUsers(usersRes.value.data);
        }
        if (groupsRes.status === "fulfilled" && groupsRes.value?.data) {
          setGroups(groupsRes.value.data);
        }
        if (detailsRes && detailsRes.status === "fulfilled" && detailsRes.value?.data) {
          const docData = detailsRes.value.data.document || detailsRes.value.data;
          if (docData?.user_id || docData?.owner_id) {
            setFetchedOwnerId(docData.user_id || docData.owner_id);
          }
        }
      } catch (err) {
        console.error("Error fetching users or groups:", err);
      }
    };

    if (isOpen) {
      setFetchedOwnerId(null);
      fetchData();
      fetchCollaborators();
      // Reset to default within organization share mode when modal opens
      setSelectedRecipients([]);
      setSelectedRole("Viewer");
      setShareType("within");
      setSharingDuration("temporary");
      setExpirationType("24h");
      setCustomExpiry("");
      setExpiry("");
      setPublicLink("");
      setEmail("");
      setEmailList([]);
      setEmailInput("");
      setAdvancedSettingsOpen(true);
      setPasswordProtected(false);
      setPassword("");
      setGeneratedPassword("");
    }
  }, [isOpen]);

  // Reset all public link and advanced settings when toggling shareType tab
  useEffect(() => {
    setSelectedRecipients([]);
    setSelectedRole("Viewer");
    setSharingDuration("temporary");
    setExpirationType("24h");
    setCustomExpiry("");
    setExpiry("");
    setPublicLink("");
    setEmail("");
    setEmailList([]);
    setEmailInput("");
    setAdvancedSettingsOpen(true);
    setPasswordProtected(false);
    setPassword("");
    setGeneratedPassword("");
    setCopySuccess(false);
  }, [shareType]);

  // Reset public link when sharing options or expiry change, to force regeneration
  useEffect(() => {
    setPublicLink("");
    setGeneratedPassword("");
  }, [expirationType, customExpiry, expiry, sharingDuration, selectedRole, password, passwordProtected]);

  const roleOptions = [
    {
      value: "Viewer",
      label: "Viewer",
      icon: <FaEye size={13} />,
    },
    {
      value: "Editor",
      label: "Editor",
      icon: <FaPencilAlt size={12} />,
    },
    {
      value: "Owner",
      label: "Owner",
      icon: <FaCrown size={12} />,
    },
  ];

  const externalRoleOptions = [
    {
      value: "Viewer",
      label: "Viewer",
      icon: <FaEye size={13} />,
    },
    {
      value: "Editor",
      label: "Editor",
      icon: <FaPencilAlt size={12} />,
    },
    {
      value: "Owner",
      label: "Owner",
      icon: <FaCrown size={12} />,
    },
  ];

  const normalizeRole = (roleLabel) => {
    switch (roleLabel) {
      case "Can View":
        return "Viewer";
      case "Can Edit":
        return "Editor";
      case "Owner":
        return "Owner";
      default:
        return "Viewer";
    }
  };

  const RoleOption = (props) => (
    <div
      {...props.innerProps}
      className={`flex items-center justify-between px-3 py-2 cursor-pointer text-[12px] font-medium transition-colors ${
        props.isSelected
          ? "bg-blue-50 text-[#2c65e2] font-semibold"
          : props.isFocused
          ? "bg-slate-50 text-gray-800"
          : "bg-white text-gray-700"
      }`}
    >
      <div className="flex items-center gap-2">
        <span className={props.isSelected ? "text-[#2c65e2]" : "text-gray-500"}>
          {props.data.icon}
        </span>
        <span>{props.data.label}</span>
      </div>
      {props.isSelected && <Check size={13} className="text-[#2c65e2] shrink-0" />}
    </div>
  );

  const RoleSingleValue = ({ data }) => (
    <div className="flex items-center gap-1.5 text-[12px] font-medium text-gray-700 select-none overflow-hidden">
      <span className="shrink-0 text-gray-500">{data.icon}</span>
      <span className="truncate">{data.label}</span>
    </div>
  );

  const RoleDropdownIndicator = (props) => (
    <div {...props.innerProps} className="pr-2 text-gray-400 flex items-center justify-center">
      <ChevronDown
        size={13}
        className={`transition-transform duration-200 ${
          props.selectProps.menuIsOpen ? "rotate-180 text-[#2c65e2]" : "text-gray-400"
        }`}
      />
    </div>
  );

  const roleSelectStyles = {
    control: (base) => ({
      ...base,
      height: "36px",
      minHeight: "36px",
      borderRadius: "6px",
      borderColor: "transparent",
      boxShadow: "none",
      backgroundColor: "transparent",
      cursor: "pointer",
      width: "100%",
      "&:hover": { borderColor: "transparent" },
    }),
    valueContainer: (base) => ({
      ...base,
      height: "36px",
      display: "flex",
      alignItems: "center",
      padding: "0 2px 0 8px",
    }),
    singleValue: (base) => ({
      ...base,
      display: "flex",
      alignItems: "center",
      margin: 0,
      color: "#374151",
      maxWidth: "100%",
    }),
    indicatorsContainer: (base) => ({
      ...base,
      height: "36px",
      padding: 0,
    }),
    dropdownIndicator: (base) => ({
      ...base,
      padding: 0,
    }),
    indicatorSeparator: () => ({
      display: "none",
    }),
    menu: (base) => ({
      ...base,
      borderRadius: "8px",
      overflow: "hidden",
      boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
      border: "1px solid #e5e7eb",
      minWidth: "130px",
      right: 0,
      zIndex: 99999,
    }),
  };

  const selectedIds = selectedRecipients.map(r => r.id);
  const allRecipients = [
    ...users.map((user) => ({
      name: `${user.username} (User)`,
      type: "user",
      value: `user:${user.id}`,
      id: user.id,
    })),
    ...groups.map((group) => ({
      name: `${group.name} (Group)`,
      type: "group",
      value: `group:${group.id}`,
      id: group.id,
    })),
  ];

  const recipientOptions = [
    {
      label: "Teams / Groups",
      options: groups
        .filter((g) => !selectedRecipients.some((r) => r.type === "group" && Number(r.id) === Number(g.id)))
        .map((g) => ({
          value: { ...g, type: "group" },
          label: g.name,
          icon: "👥",
        })),
    },
    {
      label: "Users",
      options: users
        .filter((u) => {
          if (selectedRecipients.some((r) => r.type === "user" && Number(r.id) === Number(u.id))) {
            return false;
          }
          if (excludedUserIds.has(Number(u.id))) {
            return false;
          }
          return true;
        })
        .map((u) => {
          const fullName = `${u.firstname || ""} ${u.lastname || ""}`.trim();
          const displayName = fullName || u.username || `User #${u.id}`;
          return {
            value: { ...u, type: "user" },
            label: u.email ? `${displayName} (${u.email})` : displayName,
            icon: "👤",
          };
        }),
    },
  ].filter((group) => group.options.length > 0);

  const CustomOption = (props) => (
    <div
      {...props.innerProps}
      className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer transition-colors ${
        props.isFocused ? "bg-blue-50 text-blue-900" : "bg-white text-gray-700"
      }`}
    >
      <span className="text-[14px] flex items-center justify-center bg-gray-100 rounded-full w-7 h-7 shrink-0">
        {props.data.icon}
      </span>
      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
        <div className="text-[12px] font-semibold truncate leading-snug">
          {props.data.label}
        </div>
        <div className="text-[10px] text-gray-400 font-medium leading-none">
          {props.data.value.type === "group" ? "Team / Group" : "User"}
        </div>
      </div>
    </div>
  );

  const handleRecipientsChange = (e) => {
    const options = Array.from(e.target.selectedOptions);
    const newRecipients = options.map((opt) => {
      const [type, id] = opt.value.split(":");
      return { type, id: Number(id), role: "Viewer" };
    });
    setSelectedRecipients(newRecipients);
  };

  const handleRoleChange = (id, type, newRole) => {
    setSelectedRecipients((prev) =>
      prev.map((r) =>
        r.id === id && r.type === type ? { ...r, role: newRole } : r
      )
    );
  };

  // const handleShare = async () => {
  //   if (selectedRecipients.length === 0) {
  //     toast.info("Please select at least one user or group.");
  //     return;
  //   }

  //   try {
  //     const token = localStorage.getItem("token");

  //     const isMultiple = multipleItems && multipleItems.length > 0;





  //     const sharedToUsers = [];
  //     selectedRecipients.forEach((r) => {
  //       if (r.type === "group") {
  //         (r.members || []).forEach((u) => {
  //           if (!sharedToUsers.find((s) => s.id === u.id)) {
  //             sharedToUsers.push({ id: u.id, type: "user" });
  //           }
  //         });
  //       } else {
  //         if (!sharedToUsers.find((s) => s.id === r.id)) {
  //           sharedToUsers.push({ id: r.id, type: "user" });
  //         }
  //       }
  //     });

  //     if(isMultiple){
  //       // Sabhi items ke liye loop chalao
  //     const promises = multipleItems.map((item) => {
  //       const payload = item.type === "file" 
  //         ? {
  //             documentId: item.id,
  //             sharedTo: sharedToUsers,
  //             roles: sharedToUsers.map(() => selectedRole),
  //             isVersion: isVersion || false,
  //             versionNumber: versionNumber || 0
  //           }
  //         : {
  //             folderId: item.id,
  //             sharedTo: sharedToUsers,
  //             roles: sharedToUsers.map(() => selectedRole),
  //           };
  //  const url = item.type === "file" 
  //         ? `/api/documents/share` 
  //         : `/api/documents/shareFolder`;

  //       return axiosInstance.post(url, payload, {
  //         headers: { Authorization: `Bearer ${token}` },
  //       });
  //     });

  //     // Sabhi API calls ek saath chalao
  //     await Promise.all(promises);

  //     toast.success(`${multipleItems.length} items shared successfully!`);

  //     }else{
  //       const url = fileId ? `/api/documents/share` : `/api/documents/shareFolder`;
  //     const payload = fileId
  //       ? {
  //         documentId: fileId,
  //         sharedTo: sharedToUsers,
  //         roles: sharedToUsers.map(() => selectedRole),
  //         expiryDate: expiry,
  //         isVersion: isVersion || false,
  //         versionNumber: versionNumber || 0
  //       }
  //       : {
  //         folderId: folderId,
  //         sharedTo: sharedToUsers,
  //         roles: sharedToUsers.map(() => selectedRole),
  //       };

  //     console.log("Sharing payload:", payload);

  //     await axiosInstance.post(url, payload, {
  //       headers: { Authorization: `Bearer ${token}` },
  //     });

  //     toast.success(
  //       fileId
  //         ? `File ${isVersion ? '(Version)' : ''} shared successfully!`
  //         : "Folder and all its contents shared successfully!"
  //     );}


  //     setSelectedItems([]);
  //     onClose();
  //     if (onShareSuccess) onShareSuccess();
  //   } catch (err) {
  //     console.error("Error sharing item:", err);
  //     toast.error("Failed to share item.");
  //   }
  // };
  const handleShare = async () => {
    if (selectedRecipients.length === 0) {
      toast.info("Please select at least one user or group.");
      return;
    }

    const invalidRecipients = selectedRecipients.filter(
      (r) => r.type === "user" && excludedUserIds.has(Number(r.id))
    );
    if (invalidRecipients.length > 0) {
      toast.warn("You cannot share this item with its owner or yourself.");
      return;
    }

    setIsSharing(true);
    try {
      const token = localStorage.getItem("token");

      const isMultiple = Array.isArray(multipleItems) && multipleItems.length > 0;

      const sharedToRecipients = selectedRecipients.map((r) => ({
        id: r.id,
        type: r.type || "user",
      }));

      console.log("shareItem:", shareItem);

      // Get files
      const fileIds = isMultiple
        ? multipleItems.filter(i => i.type === "file" || i.type === "document" || i.type === "version").map(i => i.document_id || i.id)
        : (shareItem?.type === "file" || shareItem?.type === "document" || shareItem?.type === "version" || fileId ? [shareItem?.document_id || fileId || shareItem?.id] : []);

      // Get folders
      const folderIds = isMultiple
        ? multipleItems.filter(i => i.type === "folder").map(i => i.id)
        : (shareItem?.type === "folder" || folderId ? [folderId || shareItem?.id] : []);

      if (fileIds.length === 0 && folderIds.length === 0) {
        toast.error("No items selected to share");
        setIsSharing(false);
        return;
      }

      // ---------------- FOLDER SHARE ----------------
      let folderRes;
      if (folderIds.length > 0 && folderIds[0]) {
        const payload = {
          ...(folderIds.length === 1
            ? { folderId: folderIds[0] }     // ✅ single folder
            : { folderIds }),                // ✅ multiple folders

          sharedTo: sharedToRecipients,
          roles: sharedToRecipients.map(() => selectedRole),
        };

        console.log("FOLDER SHARE PAYLOAD:", payload);

        folderRes = await axiosInstance.post('/api/documents/shareFolder', payload, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }

      // ---------------- FILE SHARE ----------------
      let fileRes;
      if (fileIds.length > 0 && fileIds[0]) {
        const payload = {
          documentIds: fileIds,
          sharedTo: sharedToRecipients,
          roles: sharedToRecipients.map(() => selectedRole),
          expiryDate: expiry,
          isVersion: finalIsVersion,
          versionNumber: finalVersionNumber,
          redactions: effectiveRedactions
        };

        console.log("FILE SHARE PAYLOAD:", payload);

        fileRes = await axiosInstance.post('/api/documents/share', payload, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }

      const isFolderPending = folderRes && folderRes.status === 202;
      const isFilePending = fileRes && fileRes.status === 202;

      if (isFolderPending || isFilePending) {
        const pendingMsg = (folderRes?.data?.message || fileRes?.data?.message || "Share action is pending approval.");
        showApprovalToast(pendingMsg);
      } else {
        toast.success("Shared successfully!");
      }
      if (typeof setSelectedItems === "function") setSelectedItems([]);
      if (effectiveDocId) {
        try {
          localStorage.removeItem(`snoh_doc_redactions_${effectiveDocId}`);
          sessionStorage.removeItem(`snoh_doc_redactions_${effectiveDocId}`);
        } catch (e) { }
      }
      setLocalRedactions([]);
      onClose();
      window.dispatchEvent(new Event("documentsUpdated"));
      if (onShareSuccess) onShareSuccess();

    } catch (err) {
      console.error("❌ Share error caught:", err);

      // 🔥 Robust Duplicate Detection
      if (err.response && err.response.status === 409) {
        const errorData = err.response.data || {};
        const duplicates = errorData.duplicates || [];
        const reshareFileName = errorData.fileName || fileName || "Document";

        const uniqueNames = Array.from(new Set(duplicates.map(u => u.firstname).filter(Boolean)));
        const names = uniqueNames.length > 0
          ? uniqueNames.join(", ")
          : "selected recipients";

        const confirmReshare = window.confirm(
          `${reshareFileName} is already shared with: \n${names}\n\nDo you want to share it again?`
        );

        if (!confirmReshare) {
          setIsSharing(false);
          return;
        }

        try {
          const token = localStorage.getItem("token");
          const freshSharedToRecipients = selectedRecipients.map((r) => ({
            id: r.id,
            type: r.type || "user",
          }));

          const isMultiple = Array.isArray(multipleItems) && multipleItems.length > 0;
          const fileIds = isMultiple
            ? multipleItems.filter(i => i.type === "file" || i.type === "document" || i.type === "version").map(i => i.document_id || i.id)
            : (shareItem?.type === "file" || shareItem?.type === "document" || shareItem?.type === "version" || fileId ? [shareItem?.document_id || fileId || shareItem?.id] : []);

          const payload = {
            documentIds: fileIds,
            sharedTo: freshSharedToRecipients,
            roles: freshSharedToRecipients.map(() => selectedRole),
            expiryDate: expiry,
            forceReshare: true,
            isVersion: finalIsVersion,
            versionNumber: finalVersionNumber,
            redactions: effectiveRedactions
          };

          const reshareRes = await axiosInstance.post('/api/documents/share', payload, {
            headers: { Authorization: `Bearer ${token}` },
          });

          if (reshareRes && reshareRes.status === 202) {
            showApprovalToast(reshareRes.data?.message || "Reshare action is pending approval.");
          } else {
            toast.success("Reshared successfully!");
          }
          if (typeof setSelectedItems === "function") setSelectedItems([]);
          if (effectiveDocId) {
            try {
              localStorage.removeItem(`snoh_doc_redactions_${effectiveDocId}`);
              sessionStorage.removeItem(`snoh_doc_redactions_${effectiveDocId}`);
            } catch (e) { }
          }
          setLocalRedactions([]);
          onClose();
          window.dispatchEvent(new Event("documentsUpdated"));
          if (onShareSuccess) onShareSuccess();
        } catch (reshareErr) {
          console.error("❌ Reshare failed:", reshareErr);
          toast.error("Reshare failed.");
        } finally {
          setIsSharing(false);
        }
        return;
      }

      toast.error(err.response?.data?.message || "Failed to share item.");
    } finally {
      setIsSharing(false);
    }
  };



  const handleShareToGroup = async () => {
    if (!shareItem.fileId || !selectedGroup) return;

    try {
      const token = localStorage.getItem("token");
      await axiosInstance.post(
        `/api/documents/share`,
        {
          fileId: shareItem.fileId,
          sharedTo: selectedGroup.members,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      toast.success(
        `File shared to group "${selectedGroup.name}" successfully!`
      );
      setShareItem({ id: null, type: null });
      window.dispatchEvent(new Event("documentsUpdated"));
    } catch (error) {
      console.error("Error sharing file to group:", error);
      toast.error("Failed to share file to group.");
    }
  };

  // UPDATED: Handle generate link with customizable expiration options and all emails
  const handleGenerateLink = async (overrideEmails) => {
    if (expirationType === "custom") {
      if (!customExpiry) {
        toast.info("Please select a custom expiration date and time.");
        return;
      }
      const customDate = new Date(customExpiry);
      if (customDate <= new Date()) {
        toast.info("Custom expiration must be set in the future.");
        return;
      }
    }

    if (passwordProtected && !password.trim()) {
      toast.info("Please set a valid access password.");
      return;
    }

    try {
      setIsGeneratingLink(true);
      const token = localStorage.getItem("token");

      let expiryDate = getEffectiveExpiryDate();
      if (!expiryDate) {
        expiryDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const isArrayOverride = Array.isArray(overrideEmails) && overrideEmails.length > 0;
      let targetEmails = isArrayOverride
        ? [...overrideEmails]
        : [...emailList];

      if (emailInput.trim()) {
        const uncommitted = emailInput
          .split(/[,;\s\n]+/)
          .map((p) => p.trim())
          .filter(Boolean);
        for (const piece of uncommitted) {
          if (emailRegex.test(piece) && !targetEmails.some((e) => e.toLowerCase() === piece.toLowerCase())) {
            targetEmails.push(piece);
          }
        }
      }

      targetEmails = [...new Set(targetEmails.map((e) => e.trim()).filter(Boolean))];
      const primaryEmail = targetEmails.length > 0 ? targetEmails[0] : (email && email.trim() ? email.trim() : "external@user.com");
      const fullEmailString = targetEmails.length > 0 ? targetEmails.join(", ") : primaryEmail;

      const isFolder = !!folderId || shareItem?.type === "folder";
      const payload = isFolder
        ? {
          folderId: folderId || shareItem?.id,
          expiry: expiryDate,
          role: selectedRole,
          email: fullEmailString,
          emails: targetEmails,
          primaryEmail: primaryEmail,
          password: passwordProtected && password ? password : "",
          groupId: selectedGroup?.id || shareItem?.group_id || shareItem?.groupId || null,
        }
        : {
          documentId: shareItem?.document_id || fileId || shareItem?.id,
          expiry: expiryDate,
          role: selectedRole,
          email: fullEmailString,
          emails: targetEmails,
          primaryEmail: primaryEmail,
          isVersion: finalIsVersion,
          versionNumber: finalVersionNumber,
          password: passwordProtected && password ? password : "",
          redactions: effectiveRedactions,
          groupId: selectedGroup?.id || shareItem?.group_id || shareItem?.groupId || null,
        };

      const response = await axiosInstance.post(
        `/api/documents/generate-signed-url`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (response && response.status === 202) {
        showApprovalToast(response.data?.message || "Outside share action is pending approval.");
        setIsGeneratingLink(false);
        return null;
      }

      let finalPublicUrl = response.data.url || "";
      if (finalPublicUrl && !finalPublicUrl.startsWith("http://") && !finalPublicUrl.startsWith("https://")) {
        finalPublicUrl = "http://" + finalPublicUrl;
      }
      setPublicLink(finalPublicUrl);
      if (response.data.encryptedPassword) {
        setGeneratedPassword(response.data.encryptedPassword);
      } else {
        setGeneratedPassword("");
      }


      const label =
        expirationType === "permanent"
          ? "Permanent"
          : expirationType === "24h"
            ? "24-Hour"
            : expirationType === "7d"
              ? "7-Day"
              : "Time-limited";
      fetchCollaborators();
      window.dispatchEvent(new Event("documentsUpdated"));
      toast.success(`${label} link generated successfully!`);
      return { url: response.data.url, encryptedPassword: response.data.encryptedPassword };
    } catch (err) {
      console.error("Error generating link:", err);
      const errMsg = err.response?.data?.message || err.response?.data?.error || err.message || "Failed to generate link.";
      toast.error(`Error generating link: ${errMsg}`);
      return null;
    } finally {
      setIsGeneratingLink(false);
    }
  };

  // NEW: Copy link function
  const copyToClipboard = () => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(publicLink)
        .then(() => {
          setCopySuccess(true);
          setTimeout(() => setCopySuccess(false), 2000);
        })
        .catch((err) => {
          console.error("Clipboard write failed: ", err);
          fallbackCopyText(publicLink);
        });
    } else {
      fallbackCopyText(publicLink);
    }
  };

  const fallbackCopyText = (text) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.position = "fixed";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      const successful = document.execCommand("copy");
      if (successful) {
        setCopySuccess(true);
        setTimeout(() => setCopySuccess(false), 2000);
      } else {
        console.error("Fallback copy failed");
      }
    } catch (err) {
      console.error("Fallback copy error:", err);
    }
    document.body.removeChild(textArea);
  };

  const copyKeyToClipboard = (keyText) => {
    const textToCopy = keyText || generatedPassword;
    if (!textToCopy) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textToCopy)
        .then(() => {
          setKeyCopied(true);
          setTimeout(() => setKeyCopied(false), 2000);
        })
        .catch((err) => {
          console.error("Clipboard write failed: ", err);
          fallbackCopyText(textToCopy);
        });
    } else {
      fallbackCopyText(textToCopy);
    }
  };

  const selectValue = selectedRecipients.map((rec) => {
    if (rec.type === "group") {
      const groupObj = groups.find((g) => g.id === rec.id);
      return {
        value: { id: rec.id, type: "group", ...(groupObj || {}) },
        label: groupObj?.name || rec.name || `Team ${rec.id}`,
        icon: "👥",
      };
    }
    const userObj = users.find((u) => u.id === rec.id);
    return {
      value: { id: rec.id, type: "user", ...(userObj || {}) },
      label: userObj
        ? `${userObj.firstname || ""} ${userObj.lastname || ""}`.trim() || userObj.email
        : rec.name || `User ${rec.id}`,
      icon: "👤",
    };
  });

  if (!isOpen) return null;

  const modalContent = (
    <div
      id="share-modal-overlay"
      className="fixed inset-0 w-full h-full bg-slate-900/50 backdrop-blur-xs flex justify-center items-center z-[100000] p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-[92vw] sm:max-w-[540px] max-h-[90vh] shadow-2xl flex flex-col overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header Bar with Mask & Share Option */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-gray-100 bg-white shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Share2 size={16} className="text-[#2c65e2] shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-gray-800 truncate">Share Options</h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Direct Mask & Share Button for PDF and Image files */}
            {isMaskable && onOpenRedactModal && (
              <button
                type="button"
                onClick={handleEditMasks}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50/90 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold transition cursor-pointer shadow-2xs group"
                title="Mask sensitive info before sharing"
              >
                <Shield size={12} className="text-blue-600 group-hover:scale-110 transition-transform" />
                <span>
                  {effectiveRedactions.length > 0
                    ? `${effectiveRedactions.length} Masked (Edit)`
                    : "Mask & Share"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex flex-col">

          {/* Mask / Redaction Badge or Prompt (PDF and Images only) */}
          {isMaskable && (
            effectiveRedactions.length > 0 ? (
              <div className="mb-3 px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shield size={14} className="text-blue-600 shrink-0" />
                  <span className="text-[11.5px] font-semibold text-blue-900">
                    {effectiveRedactions.length} Mask(s) Applied
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  {onOpenRedactModal && (
                    <button
                      type="button"
                      onClick={handleEditMasks}
                      className="text-[10.5px] font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                    >
                      Edit Masks
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleClearMasks}
                    className="text-[10.5px] font-bold text-rose-600 hover:text-rose-800 hover:underline cursor-pointer"
                    title="Remove all masks and share clean unmasked document"
                  >
                    Clear Masks
                  </button>
                </div>
              </div>
            ) : (
              onOpenRedactModal && (
                <button
                  type="button"
                  onClick={handleEditMasks}
                  className="mb-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold transition cursor-pointer"
                >
                  <Shield size={12} className="text-blue-600" />
                  Mask / Hide Private Info Before Sharing
                </button>
              )
            )
          )}

          <div className="flex flex-col gap-3 mb-4">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                value="within"
                checked={shareType === "within"}
                onChange={() => setShareType("within")}
                className="w-[16px] h-[16px] accent-[#2c65e2]"
              />
              <span className="text-[13px] text-gray-700 font-medium">
                Share within organization
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                value="outside"
                checked={shareType === "outside"}
                onChange={() => setShareType("outside")}
                className="w-[16px] h-[16px] accent-[#2c65e2]"
              />
              <span className="text-[13px] text-gray-700 font-medium">
                Share outside organization
              </span>
            </label>
          </div>

          {shareType === "within" ? (
            <>
              {/* Within Org UI */}
              <div className="flex items-center gap-2 mb-4 relative">
                <div className="flex-1 border border-gray-200 rounded-md focus-within:border-[#2c65e2] focus-within:ring-1 focus-within:ring-[#2c65e2] transition-all bg-white min-h-[38px] flex items-center w-full">
                  <Select
                    className="w-full"
                    isMulti
                    menuPosition="fixed"
                    closeMenuOnSelect={false}
                    options={recipientOptions}
                    value={selectValue}
                    placeholder="Add a name or email"
                    components={{
                      Option: CustomOption,
                    }}
                    onChange={(selected) => {
                      const mapped = (selected || []).map((s) => ({
                        id: s.value.id,
                        type: s.value.type || "user",
                        name: s.label,
                      }));
                      setSelectedRecipients(mapped);
                    }}
                    styles={{
                      container: (base) => ({
                        ...base,
                        width: "100%",
                        flex: 1,
                      }),
                      control: (base) => ({
                        ...base,
                        borderRadius: "6px",
                        borderColor: "transparent",
                        minHeight: "36px",
                        height: "auto",
                        boxShadow: "none",
                        width: "100%",
                        "&:hover": { borderColor: "transparent" },
                      }),
                      valueContainer: (base) => ({
                        ...base,
                        minHeight: "36px",
                        height: "auto",
                        padding: "2px 8px",
                      }),
                      indicatorsContainer: (base) => ({
                        ...base,
                        minHeight: "36px",
                        height: "auto",
                      }),
                      placeholder: (base) => ({
                        ...base,
                        fontSize: "12px",
                        color: "#9ca3af",
                      }),
                      multiValue: (base) => ({
                        ...base,
                        background: "#f3f4f6",
                        borderRadius: "4px",
                        padding: "1px 4px",
                      }),
                      multiValueLabel: (base) => ({
                        ...base,
                        fontSize: "12px",
                        color: "#374151",
                      }),
                      groupHeading: (base) => ({
                        ...base,
                        fontSize: "11px",
                        fontWeight: "bold",
                        color: "#0078d4",
                        backgroundColor: "#f9fafb",
                        padding: "6px 10px",
                        margin: 0,
                      }),
                      menu: (base) => ({
                        ...base,
                        width: "100%",
                        minWidth: "100%",
                        borderRadius: "8px",
                        boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
                        border: "1px solid #e5e7eb",
                        zIndex: 99999,
                      }),
                      menuList: (base) => ({
                        ...base,
                        overflowX: "hidden",
                        padding: "4px 0",
                      }),
                    }}
                  />
                </div>
                <div className="w-[110px] border border-gray-200 rounded-md shrink-0 bg-white hover:border-gray-300 focus-within:border-[#2c65e2] focus-within:ring-1 focus-within:ring-[#2c65e2] transition-all h-[38px] flex items-center shadow-2xs group">
                  <Select
                    options={roleOptions}
                    menuPosition="fixed"
                    value={roleOptions.find((opt) => opt.value === selectedRole) || roleOptions[0]}
                    onChange={(selected) => setSelectedRole(selected.value)}
                    components={{
                      Option: RoleOption,
                      SingleValue: RoleSingleValue,
                      IndicatorSeparator: () => null,
                      DropdownIndicator: RoleDropdownIndicator,
                    }}
                    styles={roleSelectStyles}
                    isSearchable={false}
                  />
                </div>
              </div>

              {/* Public Link Section - UNCHANGED */}
              {publicLink && (
                <div className="mt-3">
                  <div className="relative w-full">
                    <input
                      type="text"
                      readOnly
                      value={publicLink}
                      className="w-[90%] py-2.5 pl-2.5 pr-10 rounded-md border border-gray-300 text-[13px] text-gray-700"
                    />
                    <FaRegCopy
                      onClick={copyToClipboard}
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-gray-500"
                      size={18}
                    />
                  </div>
                  {copySuccess && (
                    <div className="mt-2 text-green-600 text-[14px] font-medium flex items-center gap-1.5">
                      <span>✔</span> <span>Link Copied</span>
                    </div>
                  )}
                  {generatedPassword && (
                    <div className="mt-2.5 p-2 bg-blue-50/70 rounded-md border border-blue-200 flex items-center justify-between w-[90%]">
                      <div className="flex items-center gap-2">
                        <FiLock size={13} className="text-blue-600" />
                        <span className="text-[11px] font-semibold text-gray-700">Access Key:</span>
                        <span className="px-2 py-0.5 bg-white text-blue-700 rounded font-mono font-bold text-[12px] tracking-wider border border-blue-200">
                          {generatedPassword}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyKeyToClipboard(generatedPassword)}
                        className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 bg-transparent border-none cursor-pointer"
                      >
                        <FaRegCopy size={12} />
                        <span>{keyCopied ? "Key Copied!" : "Copy Key"}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Status / Step guidance banner */}
              {!publicLink ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-blue-50/70 border border-blue-200 rounded-md text-blue-900 text-[11px] font-medium mb-3">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Mail size={14} className="shrink-0 text-blue-600" />
                    <span className="truncate">Enter recipient email(s) below and click <strong>"Share"</strong>.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGenerateLink()}
                    disabled={isGeneratingLink}
                    className="text-[10px] font-bold text-blue-700 bg-white border border-blue-300 hover:bg-blue-100 px-2 py-0.5 rounded cursor-pointer shrink-0 transition"
                  >
                    {isGeneratingLink ? "Generating..." : "Get Link Only"}
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-md text-emerald-800 text-[11px] font-medium mb-3">
                  <Check size={14} className="shrink-0 text-emerald-600" />
                  <span>Public link active! Enter recipient email(s) and click <strong>"Share"</strong>.</span>
                </div>
              )}

              {/* Outside Organization Multi-Email UI */}
              <div className="flex flex-col gap-1.5 mb-4">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-gray-700 flex items-center gap-1.5">
                    <Mail size={13} className="text-[#2c65e2]" />
                    <span>Recipient Email Addresses:</span>
                  </label>
                  {emailList.length > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                        {emailList.length} recipient{emailList.length > 1 ? "s" : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEmailList([])}
                        className="text-[10px] font-semibold text-gray-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                      >
                        Clear all
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-start gap-2">
                  <div className="flex-1 flex flex-wrap items-center gap-1.5 p-1.5 border border-gray-200 rounded-md min-h-[38px] max-h-[120px] overflow-y-auto bg-white focus-within:border-[#2c65e2] focus-within:ring-1 focus-within:ring-[#2c65e2] transition-all scrollbar-thin">
                    {/* Rendered Email Chips */}
                    {emailList.map((em, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 bg-blue-50 text-blue-800 border border-blue-200/80 px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 animate-in fade-in zoom-in-95 duration-100"
                      >
                        <Mail size={10} className="text-blue-500" />
                        <span className="max-w-[190px] truncate">{em}</span>
                        <button
                          type="button"
                          onClick={() => removeEmail(idx)}
                          className="hover:bg-blue-200/60 text-blue-600 hover:text-rose-600 rounded p-0.5 transition-colors cursor-pointer border-none bg-transparent flex items-center justify-center"
                          title={`Remove ${em}`}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}

                    {/* Multi-Email Input */}
                    <input
                      type="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      onKeyDown={handleEmailKeyDown}
                      onPaste={handleEmailPaste}
                      onBlur={handleEmailBlur}
                      placeholder={
                        emailList.length === 0
                          ? "Type email and press Enter, comma or space (multiple allowed)..."
                          : "Add another email..."
                      }
                      className="flex-1 min-w-[170px] border-none outline-none text-[12px] placeholder-gray-400 bg-transparent py-0.5 px-1 h-[26px]"
                    />
                  </div>

                  {/* Role Selector dropdown */}
                  <div className="w-[110px] border border-gray-200 rounded-md shrink-0 bg-white hover:border-gray-300 focus-within:border-[#2c65e2] focus-within:ring-1 focus-within:ring-[#2c65e2] transition-all h-[38px] flex items-center shadow-2xs group">
                    <Select
                      options={externalRoleOptions}
                      menuPosition="fixed"
                      value={externalRoleOptions.find((opt) => opt.value === selectedRole) || externalRoleOptions[0]}
                      onChange={(selected) => setSelectedRole(selected.value)}
                      components={{
                        Option: RoleOption,
                        SingleValue: RoleSingleValue,
                        IndicatorSeparator: () => null,
                        DropdownIndicator: RoleDropdownIndicator,
                      }}
                      styles={roleSelectStyles}
                      isSearchable={false}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px] text-gray-400 px-0.5">
                  <span>Press <kbd className="font-mono bg-gray-100 px-1 py-0.5 rounded border border-gray-200 text-gray-600">Enter</kbd>, <kbd className="font-mono bg-gray-100 px-1 py-0.5 rounded border border-gray-200 text-gray-600">,</kbd> or paste multiple emails</span>
                  {emailList.length > 0 && <span className="text-blue-600 font-medium">Ready to share</span>}
                </div>
              </div>

              {/* Advanced Settings Toggle */}
              <div className="mb-4">
                <button
                  type="button"
                  onClick={() => setAdvancedSettingsOpen(!advancedSettingsOpen)}
                  className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-500 hover:text-gray-700 bg-transparent border-none cursor-pointer p-0 outline-none"
                >
                  <FiSettings size={14} className={advancedSettingsOpen ? "rotate-90 transition-transform duration-200" : "transition-transform duration-200"} />
                  <span>Advanced Settings</span>
                </button>
              </div>

              {advancedSettingsOpen && (
                <div className="mb-4 p-3 bg-gray-50 rounded-lg border border-gray-100 flex flex-col gap-3">
                  {/* Link Expiration Options */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-semibold text-gray-700 flex items-center gap-1.5">
                        <Clock size={13} className="text-[#2c65e2]" />
                        <span>Link Expiration Options:</span>
                      </label>
                      <span className="text-[10px] text-gray-400 font-medium">Auto-expires for security</span>
                    </div>

                    {/* Expiration Preset Pills */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-2">
                      <button
                        type="button"
                        onClick={() => {
                          setExpirationType("24h");
                          setSharingDuration("temporary");
                        }}
                        className={`px-2 py-1.5 rounded-md text-[11px] font-semibold border transition-all flex items-center justify-center gap-1 cursor-pointer ${expirationType === "24h"
                          ? "bg-blue-50 border-[#2c65e2] text-[#2c65e2] shadow-2xs"
                          : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                          }`}
                      >
                        <span>⚡</span>
                        <span>24 Hours</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setExpirationType("7d");
                          setSharingDuration("temporary");
                        }}
                        className={`px-2 py-1.5 rounded-md text-[11px] font-semibold border transition-all flex items-center justify-center gap-1 cursor-pointer ${expirationType === "7d"
                          ? "bg-blue-50 border-[#2c65e2] text-[#2c65e2] shadow-2xs"
                          : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                          }`}
                      >
                        <span>📅</span>
                        <span>7 Days</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setExpirationType("custom");
                          setSharingDuration("temporary");
                        }}
                        className={`px-2 py-1.5 rounded-md text-[11px] font-semibold border transition-all flex items-center justify-center gap-1 cursor-pointer ${expirationType === "custom"
                          ? "bg-blue-50 border-[#2c65e2] text-[#2c65e2] shadow-2xs"
                          : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                          }`}
                      >
                        <span>🕒</span>
                        <span>Custom</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setExpirationType("permanent");
                          setSharingDuration("permanent");
                        }}
                        className={`px-2 py-1.5 rounded-md text-[11px] font-semibold border transition-all flex items-center justify-center gap-1 cursor-pointer ${expirationType === "permanent"
                          ? "bg-emerald-50 border-emerald-500 text-emerald-700 shadow-2xs"
                          : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                          }`}
                      >
                        <FaInfinity size={10} />
                        <span>Permanent</span>
                      </button>
                    </div>

                    {/* Custom DateTime picker */}
                    {expirationType === "custom" && (
                      <div className="mt-2 p-2 bg-white rounded-md border border-gray-200 flex flex-col gap-1">
                        <label className="text-[10.5px] font-semibold text-gray-600">
                          Select Exact Expiration Date & Time:
                        </label>
                        <input
                          type="datetime-local"
                          value={customExpiry}
                          onChange={(e) => setCustomExpiry(e.target.value)}
                          min={(() => {
                            const now = new Date();
                            now.setMinutes(now.getMinutes() + 5);
                            return now.toISOString().slice(0, 16);
                          })()}
                          className="w-full px-2.5 py-1.5 rounded border border-gray-200 text-[11px] outline-none bg-slate-50 focus:bg-white focus:border-[#2c65e2]"
                        />
                      </div>
                    )}

                    {/* Expiration descriptive text preview */}
                    <div className="mt-1.5 text-[10px] sm:text-[10.5px] font-medium flex items-center gap-1">
                      {expirationType === "24h" && (
                        <span className="text-blue-700">⏱️ Active for 24 hours. Recipient will see a live countdown timer.</span>
                      )}
                      {expirationType === "7d" && (
                        <span className="text-blue-700">📅 Active for 7 days. Recipient will see a live countdown timer.</span>
                      )}
                      {expirationType === "custom" && customExpiry && (
                        <span className="text-purple-700">
                          🕒 Link expires on: <strong>{new Date(customExpiry).toLocaleString()}</strong>
                        </span>
                      )}
                      {expirationType === "custom" && !customExpiry && (
                        <span className="text-amber-600">⚠️ Please pick an expiration date & time above.</span>
                      )}
                      {expirationType === "permanent" && (
                        <span className="text-emerald-700">♾️ Link will not auto-expire until manually revoked.</span>
                      )}
                    </div>
                  </div>

                  {/* Password Protection */}
                  <div className="border-t border-gray-200/60 pt-2.5">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={passwordProtected}
                        onChange={(e) => {
                          setPasswordProtected(e.target.checked);
                          if (!e.target.checked) setPassword("");
                        }}
                        className="w-[13px] h-[13px] accent-blue-600"
                      />
                      <span className="text-[11px] text-gray-600 font-semibold">
                        Enable Password Protection
                      </span>
                    </label>
                    {passwordProtected && (
                      <div className="mt-2 flex flex-col gap-1">
                        <input
                          type="text"
                          placeholder="Set access password (any length)"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-gray-200 rounded text-[11px] outline-none focus:border-[#2c65e2] bg-white text-gray-700 font-medium"
                        />
                        <span className="text-[9.5px] text-slate-400 font-medium leading-none">
                          Set any password. A unique 6-character access key will be generated for each share.
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Generate Public Link - UPDATED */}
              <div className="mb-2">
                <button
                  onClick={() => handleGenerateLink()}
                  disabled={isGeneratingLink}
                  className={`bg-white text-[#0078d4] border border-[#0078d4] hover:bg-blue-50 rounded px-3 py-1.5 text-[11px] font-semibold transition-colors flex items-center gap-1.5 ${isGeneratingLink ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
                >
                  <LinkIcon size={12} />
                  {isGeneratingLink ? "Generating..." : "Generate Public Link"}
                </button>

                {publicLink && (
                  <div className="mt-3 bg-gray-50 p-2 rounded-lg border border-gray-100">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-[11px] font-semibold text-gray-700">
                        {expirationType === "permanent" ? "Permanent Link:" : "Time-Limited Link:"}
                      </span>
                      {expirationType === "permanent" ? (
                        <span className="bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1">
                          <FaInfinity size={9} /> Never Expires
                        </span>
                      ) : (
                        <span className="bg-blue-100 text-[#2c65e2] px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1">
                          <Clock size={10} />
                          {expirationType === "24h"
                            ? "Expires in 24 Hours"
                            : expirationType === "7d"
                              ? "Expires in 7 Days"
                              : "Custom Expiry"}
                        </span>
                      )}
                    </div>
                    <div className="relative w-full">
                      <input
                        type="text"
                        readOnly
                        value={publicLink}
                        className="w-full py-1.5 pl-2.5 pr-8 rounded border border-gray-200 text-[11px] text-gray-700 bg-white"
                      />
                      <FaRegCopy
                        onClick={copyToClipboard}
                        className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-gray-400 hover:text-[#0078d4] transition-colors"
                        size={14}
                      />
                    </div>
                    {copySuccess && (
                      <div className="mt-1.5 text-green-600 text-[11px] font-semibold flex items-center gap-1">
                        <Check size={12} /> <span>Copied!</span>
                      </div>
                    )}
                    {generatedPassword && (
                      <div className="mt-2.5 p-2 bg-blue-50/70 rounded-md border border-blue-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <FiLock size={13} className="text-blue-600" />
                          <span className="text-[11px] font-semibold text-gray-700">Access Key:</span>
                          <span className="px-2 py-0.5 bg-white text-blue-700 rounded font-mono font-bold text-[12px] tracking-wider border border-blue-200">
                            {generatedPassword}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyKeyToClipboard(generatedPassword)}
                          className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 bg-transparent border-none cursor-pointer"
                        >
                          <FaRegCopy size={12} />
                          <span>{keyCopied ? "Key Copied!" : "Copy Key"}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

        </div>

        {/* Footer */}
        <div className="flex justify-end items-center px-5 pb-5 gap-2 mt-2">
          <button
            onClick={() => {
              if (shareType === "within") {
                if (!isSharing) handleShare();
              } else if (shareType === "outside") {
                if (!isSharing) handleSendEmail();
              }
            }}
            disabled={isSharing}
            className={`rounded px-4 py-1.5 border-none text-white text-[12px] font-medium flex items-center gap-1.5 transition-colors shadow-sm ${isSharing ? "bg-blue-300 cursor-not-allowed" : "bg-[#2c65e2] hover:bg-blue-700 cursor-pointer"}`}
          >
            {isSharing ? (
              <>
                <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                Sharing...
              </>
            ) : (
              "Share"
            )}
          </button>
          <button
            onClick={onClose}
            className="bg-white border border-gray-300 hover:bg-gray-50 text-gray-800 rounded px-3 py-1.5 cursor-pointer text-[12px] font-medium transition-colors shadow-sm"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? ReactDOM.createPortal(modalContent, document.body)
    : modalContent;
};

export default ShareModal;
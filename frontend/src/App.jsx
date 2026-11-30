import React, { useState, useEffect, useRef } from "react";
import { Routes, Route, useNavigate, Navigate, useLocation } from "react-router-dom";
import {
  Send,
  User,
  Bot,
  Paperclip,
  X,
  Smile,
  MessageCircle,
  Plus,
  History,
  Mic
} from 'lucide-react';
import { jwtDecode } from "jwt-decode";
// yeh comment uncomment hoga .....======================----=========
import MyFolders from "./pages/MyFolders";
/////////////////////////////////////////////////////
import LoginPage from "./pages/LoginPage";
import Signup from "./pages/Signup";
// yeh comment uncomment hoga .....
import Favourite from "./pages/Favourite";
import General from "./pages/General";
import SharedToMe from "./pages/SharedToMe";
import Announcements from "./pages/Announcements";
import RecycleBin from "./pages/RecycleBin";
import Settings from "./pages/Settings";
import UserManagement from "./pages/UserManagement";
import WorkflowManagement from "./pages/WorkflowManagement";
import Profile from "./pages/Profile";
import Groups from "./pages/Groups";
import Shared from "./pages/Shared";
import Notifications from "./pages/Notifications";
import Templates from "./pages/Templates";
////////////////////////////////////////////
import AvatarImage from "./logo/image (1).png";
import axios from "axios";
import socket from "./socket";
import DocViewerFromLink from "./pages/DocViewerFromLink";
import SharedFolderViewer from "./pages/SharedFolderViewer";
//////////////////////////////
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { UploadProvider } from "./context/UploadContext";
import { showApprovalToast } from "./utils/approvalToast";
import { showSecurityAlertToast } from "./utils/securityAlertToast";
// yeh comment uncomment hoga .....
import UploadNotification from "./components/common/UploadNotification";
import "./index.css";
import "./App.css";
import Home from "./pages/Home";

////////////////////////////////////////////
import MainLayout from "./components/common/MainLayout";
// yeh comment uncomment hoga .....
import "./App.css";
import Copyright from "./components/common/Copyright";
import MailConfigure from "./pages/MailImport";

// import { Home } from "@company/common-ui/src/components/Home";
// import { MainLayout } from "@company/common-ui/src/components/MainLayout";
// import {Login} from "@company/common-ui";
////////////////////////////////////////////////
import axiosInstance from "./auth/axiosInstance"
import { setAccessToken } from "./auth/axiosInstance"
// import {
//   Favourite,
//   General,
//   SharedToMe,
//   Announcements,
//   RecycleBin,
//   Settings,
//   UserManagement,
//   WorkflowManagement,
//   Profile,
//   Groups,
//   Shared,
//   DocViewerFromLink,
//   UploadNotification,
//   Home,
//   // MainLayout,
//   Copyright,
//   MyFolders,
//   RoleManagement,
//   EditorWrapper,
//   AgreementPage,
//   MailConfigure

// } from "@company/common-ui";
import { useUpload } from "./context/UploadContext"
import { format } from "date-fns";
import { toast } from "react-toastify";
import RoleManagement from "./pages/RoleManagement";
import EditorWrapper from "./pages/Editor";
import AgreementPage from "./pages/AgreementPage";
import PolicyManagement from "./pages/PolicyManagement";
import PolicyBuilder from "./pages/PolicyBuilder";
import TemplatePolicyBuilder from "./pages/TemplatePolicyBuilder";
import MyApprovals from "./pages/MyApprovals";
import DocumentTypeMasking from "./pages/DocumentTypeMasking";
import FolderUploadConfirmModal from "./components/modals/FolderUploadConfirmModal"
// import config from "./config"
// console.log('config',config)


//helo
const API_URL = process.env.REACT_APP_API_URL;
const RAG_URL = process.env.REACT_APP_TRAIL_RAG;



const ProtectedRoute = ({
  children,
  requireGeneral,
  requireUserManagement,
  requireCopyright,
  requireRoleManagement,
  requireSystemLogs,
  requireApprovalPolicies,
  requireDocumentTypes,
}) => {

  const token = localStorage.getItem("token");
  const userStr = localStorage.getItem("user");

  /* ✅ NOT LOGGED IN → LOGIN */
  if (!token) {
    return <Navigate to="/login" replace />;
  }

  /* ✅ AGREEMENT ENFORCEMENT (CRITICAL FIX) */
  if (userStr) {
    try {
      const user = JSON.parse(userStr);

      if (
        user.agreementRequired &&
        window.location.pathname !== "/agreement"
      ) {
        return <Navigate to="/agreement" replace />;
      }

    } catch (e) {
      console.error("User parse error:", e);
    }
  }

  try {
    const decoded = jwtDecode(token);

    const role = decoded.role || null;
    const permissions = decoded.permissions || {};

    const isSuperAdmin = role === "Super Admin";

    const canViewGeneral =
      isSuperAdmin || !!permissions.canViewGeneralPage;

    const canViewUserManagement =
      isSuperAdmin || !!permissions.canViewUserMangPage;

    const canViewCopyRight =
      isSuperAdmin || !!permissions.canViewCopyrightPage;

    const canViewSystemLogs =
      isSuperAdmin || !!permissions.canViewSystemLogs;

    const canViewRoleManagement =
      isSuperAdmin || !!permissions.canViewRoleMangPage;

    const canManageApprovalPolicies =
      isSuperAdmin || !!permissions.canManageApprovalPolicies;

    const canManageDocumentTypes =
      isSuperAdmin ||
      role === "Admin" ||
      !!permissions.canManageDocumentTypes ||
      !!permissions.canManageFieldMasking ||
      !!permissions.canViewRoleMangPage ||
      !!permissions.canViewGeneralPage;

    let allowed = true;

    if (requireGeneral && !canViewGeneral) allowed = false;
    if (requireUserManagement && !canViewUserManagement) allowed = false;
    if (requireCopyright && !canViewCopyRight) allowed = false;
    if (requireSystemLogs && !canViewSystemLogs) allowed = false;
    if (requireRoleManagement && !canViewRoleManagement) allowed = false;
    if (requireApprovalPolicies && !canManageApprovalPolicies) allowed = false;
    if (requireDocumentTypes && !canManageDocumentTypes) allowed = false;

    if (!allowed) {
      return <Navigate to="/myfolders" replace />;
    }

    return children;

  } catch (err) {
    console.error("Invalid token:", err);
    return <Navigate to="/login" replace />;
  }
};

const PublicRoute = ({ children }) => {
  const token = localStorage.getItem("token");
  const userStr = localStorage.getItem("user");

  if (token) {
    try {
      const decoded = jwtDecode(token);
      if (!decoded.exp || decoded.exp * 1000 > Date.now()) {
        if (userStr) {
          try {
            const user = JSON.parse(userStr);
            if (user.agreementRequired) {
              return <Navigate to="/agreement" replace />;
            }
          } catch (e) { }
        }
        return <Navigate to="/myfolders" replace />;
      } else {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
      }
    } catch (e) {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
    }
  }

  return children;
};


function App() {
  const navigate = useNavigate();
  const token = localStorage.getItem("token");

  useEffect(() => {
    const handlePopState = () => {
      const storedToken = localStorage.getItem("token");
      if (storedToken) {
        if (window.location.pathname === "/login" || window.location.pathname === "/") {
          navigate("/myfolders", { replace: true });
        }
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [navigate]);

  // 🔒 Real-time Device Session Revocation Listener
  useEffect(() => {
    const handleSessionRevoked = (data) => {
      const currentSessionId = localStorage.getItem("sessionId");
      if (!data?.sessionId || data?.sessionId === currentSessionId) {
        toast.error(data?.message || "Your session was logged out because your account was accessed from another device.", {
          autoClose: 5000,
        });
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        localStorage.removeItem("sessionId");
        window.location.replace("/login");
      }
    };

    socket.on("session_revoked", handleSessionRevoked);

    return () => {
      socket.off("session_revoked", handleSessionRevoked);
    };
  }, []);

  let currentUser = null;
  if (token) {
    try {
      currentUser = jwtDecode(token);
    } catch (e) {
      console.error("Invalid token in App.jsx:", e);
    }
  }

  // 🚨 Real-time Security Anomaly Alert Listener (Module 46)
  useEffect(() => {
    const handleSecurityAlert = (data) => {
      const isSuperAdmin =
        currentUser?.role === "Super Admin" ||
        currentUser?.permissions?.canViewSystemLogs === true;
      if (isSuperAdmin && data) {
        showSecurityAlertToast(data, navigate);
      }
    };

    socket.on("security_anomaly_alert", handleSecurityAlert);

    return () => {
      socket.off("security_anomaly_alert", handleSecurityAlert);
    };
  }, [currentUser, navigate]);

  const location = useLocation();
  const isEditorPage = location.pathname.startsWith("/editor/");
  const isPublicPage =
    location.pathname === "/login" ||
    location.pathname === "/" ||
    location.pathname === "/signup";

  // Chat state
  const [chatOpen, setChatOpen] = useState(false);
  const chatRef = useRef(null)
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [documents, setDocuments] = useState([]);
  const [showGreeting, setShowGreeting] = useState(false);
  const [showInitialGreeting, setShowInitialGreeting] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);

  const tokenValue = localStorage.getItem("token")
  // 🔹 Fetch all documents once
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;

    const fetchDocuments = async () => {
      try {
        const res = await axios.get(`${API_URL}/api/documents`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        setDocuments(res.data.files || []);
      } catch (error) {
        console.error("Error fetching documents:", error);
      }
    };
    fetchDocuments();
  }, [tokenValue]);


  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (chatRef.current && !chatRef.current.contains(event.target)) {
        setChatOpen(false);
      }
    };

    if (chatOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [chatOpen]);

  // useEffect(() => {
  //   const interval = setInterval(() => {
  //     const storedToken = localStorage.getItem("token");
  //     console.log("Checking token change...", { storedToken, tokenValue });
  //     if (storedToken !== tokenValue) {
  //       setTokenValue(storedToken);
  //     }
  //   }, 1000);

  //   return () => clearInterval(interval);
  // }, [tokenValue]);

  // Show greeting once after login
  useEffect(() => {
    if (tokenValue && !localStorage.getItem("hasShownGreeting")) {
      setShowInitialGreeting(true);
      localStorage.setItem("hasShownGreeting", "true");

      const timer = setTimeout(() => {
        setShowInitialGreeting(false);
      }, 10000);

      return () => clearTimeout(timer);
    }
  }, [tokenValue]);

  const handleDownload = async (fileId, filename) => {
    const token = localStorage.getItem("token");
    try {
      const response = await axios.get(
        `${API_URL}/api/documents/download/${fileId}`, // ✅ fileId based
        {
          responseType: "blob",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (response.status === 202) {
        const text = await response.data.text();
        const obj = JSON.parse(text);
        showApprovalToast(obj.message || "This action requires approval.");
        return;
      }

      const fileUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = fileUrl;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(fileUrl);
    } catch (error) {
      console.error("Download error:", error);
      alert("Failed to download file.");
    }
  };

  const normalizeFilenameForMatching = (filename) => {
    if (!filename) return "";
    let normalized = filename.replace(/\.[a-zA-Z0-9]+$/, "");
    normalized = normalized.replace(/^v\d+_+/, "");
    normalized = normalized.replace(/^\d+-+/, "");
    return normalized.toLowerCase().replace(/[\s\-_]+/g, "").trim();
  };

  // Handle send
  const handleSend = async () => {

    if (!input.trim()) return;
    setShowSuggestions(false);

    const newMessage = { sender: "user", text: input };
    setMessages((prev) => [...prev, newMessage]);
    setInput("");
    setLoading(true);

    try {
      const accessibleFileIds = documents.map((doc) => doc.id);
      const res = await axios.post(`${RAG_URL}/generate-query`, {
        question: input,
        file_ids: accessibleFileIds,
      });

      // AI response
      const filenames = res.data.document || [];
      const matchedFiles = documents.filter((doc) =>
        filenames.some((fname) => {
          const normFname = normalizeFilenameForMatching(fname);
          const normDocName = normalizeFilenameForMatching(doc.filename);
          return normFname === normDocName || normFname.includes(normDocName) || normDocName.includes(normFname);
        })
      );

      const aiMessage = {
        sender: "ai",
        text: res.data.message || "No response",
        files: matchedFiles, // attach full file objects
      };

      setMessages((prev) => [...prev, aiMessage]);

    } catch (error) {
      console.error("Error:", error);
      setMessages((prev) => [
        ...prev,
        { sender: "ai", text: "⚠️ Error fetching response", files: [] },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleClearChat = () => {
    if (loading) return; // 🔥 block during loading
    setMessages([]);
    setShowSuggestions(true);
  };
  // const quickSuggestions = [
  // "Tell me about products",
  // "Check order status",
  // "I need help with payment",
  // "Speak to human"
  // ];


  const chatContainerRef = useRef(null);
  const [showBlinkingText, setShowBlinkingText] = useState(true);
  const [blinkingIndex, setBlinkingIndex] = useState(0);
  const blinkingTexts = [
    "Hello! I'm here 👋",
    "Need any help?",
    "Hi there! 😄",
    "Ask me anything!"
  ];
  useEffect(() => {
    if (!chatOpen && showBlinkingText) {
      const interval = setInterval(() => {
        setBlinkingIndex((prev) => (prev + 1) % blinkingTexts.length);
      }, 5000);

      return () => clearInterval(interval);
    }
  }, [chatOpen, showBlinkingText]);

  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [messages, loading, chatOpen]);

  // ... inside your component
  return (
    <UploadProvider>
      <>
        <ToastContainer
          position="bottom-center"
          autoClose={2500} // 2.5 seconds
          hideProgressBar={true}
          closeOnClick
          pauseOnFocusLoss={false}
          pauseOnHover
          draggable
          rtl={false}
          toastClassName="custom-toast"
          progressClassName="custom-progress"
        />
        <Routes>
          {/* Public routes */}
          <Route path="/" element={<PublicRoute><LoginPage /></PublicRoute>} />
          <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
          <Route path="/signup" element={<PublicRoute><Signup API_URL={API_URL} /></PublicRoute>} />

          {/* 🔐 Protected + Layout */}
          <Route
            element={
              <ProtectedRoute>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route path="/home" element={<Home setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} format={format} RAG_URL={RAG_URL} toast={toast} />} />
            <Route path="/myfolders" element={<MyFolders setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} useUpload={useUpload} RAG_URL={RAG_URL} toast={toast} />} />
            <Route path="/favourite" element={<Favourite setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} useUpload={useUpload} RAG_URL={RAG_URL} toast={toast} />} />
            <Route path="/shared" element={<Shared setAccessToken={setAccessToken} API_URL={API_URL} RAG_URL={RAG_URL} axiosInstance={axiosInstance} useUpload={useUpload} toast={toast} />} />
            <Route path="/announcements" element={<Announcements setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} />} />
            <Route path="/recycle-bin" element={<RecycleBin setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} RAG_URL={RAG_URL} useUpload={useUpload} />} />
            <Route path="/profile" element={<Profile setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} />} />
            <Route path="/settings/groups" element={<Groups setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} useUpload={useUpload} />} />
            <Route path="/settings/mail-configure" element={<MailConfigure setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} useUpload={useUpload} />} />
            <Route path="/notifications" element={<Notifications axiosInstance={axiosInstance} toast={toast} />} />
            <Route path="/templates" element={<Templates axiosInstance={axiosInstance} API_URL={API_URL} toast={toast} />} />
          </Route>

          {/* 🔐 Permission based */}
          <Route
            element={
              <ProtectedRoute requireGeneral>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route path="/general" element={<General setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} RAG_URL={RAG_URL} useUpload={useUpload} toast={toast} />} />
          </Route>

          <Route
            element={
              <ProtectedRoute requireUserManagement>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route path="/user-management" element={<UserManagement setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} useUpload={useUpload} />} />
          </Route>

          <Route
            element={
              <ProtectedRoute requireCopyright>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route path="/settings/copyright" element={<Settings setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} useUpload={useUpload} />} />
          </Route>
          <Route
            element={
              <ProtectedRoute requireSystemLogs>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route path="/settings/system-audit" element={<Settings setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} useUpload={useUpload} />} />
          </Route>
          <Route
            element={
              <ProtectedRoute requireRoleManagement>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route
              path="/role-management"
              element={<RoleManagement axiosInstance={axiosInstance} toast={toast} useUpload={useUpload} setAccessToken={setAccessToken} API_URL={API_URL} />}
            />
          </Route>

          <Route
            element={
              <ProtectedRoute requireDocumentTypes>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route
              path="/document-types"
              element={<DocumentTypeMasking axiosInstance={axiosInstance} toast={toast} />}
            />
          </Route>

          <Route
            element={
              <ProtectedRoute>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route
              path="/approvals/pending"
              element={<MyApprovals axiosInstance={axiosInstance} toast={toast} />}
            />
          </Route>

          <Route
            element={
              <ProtectedRoute requireApprovalPolicies>
                <MainLayout axiosInstance={axiosInstance} API_URL={API_URL} RAG_URL={RAG_URL} toast={toast} useUpload={useUpload} FolderUploadConfirmModal={FolderUploadConfirmModal} />
              </ProtectedRoute>
            }
          >
            <Route
              path="/approvals/policies"
              element={<PolicyManagement axiosInstance={axiosInstance} toast={toast} />}
            />
            <Route
              path="/approvals/policies/new"
              element={<PolicyBuilder axiosInstance={axiosInstance} toast={toast} />}
            />
            <Route
              path="/approvals/policies/edit/:id"
              element={<PolicyBuilder axiosInstance={axiosInstance} toast={toast} />}
            />
            <Route
              path="/approvals/policies/new-template"
              element={<TemplatePolicyBuilder axiosInstance={axiosInstance} toast={toast} />}
            />
            <Route
              path="/approvals/policies/edit-template/:id"
              element={<TemplatePolicyBuilder axiosInstance={axiosInstance} toast={toast} />}
            />
          </Route>


          <Route path="/editor/:id" element={<EditorWrapper setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} />} />
          <Route path="/agreement" element={<AgreementPage setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} />} />

          {/* Without layout */}
          <Route path="/document-viewer" element={<DocViewerFromLink setAccessToken={setAccessToken} API_URL={API_URL} axiosInstance={axiosInstance} toast={toast} useUpload={useUpload} RAG_URL={RAG_URL} />} />
          <Route path="/shared-folder-viewer" element={<SharedFolderViewer API_URL={API_URL} toast={toast} />} />

        </Routes>



        {/* Floating Avatar */}
        {!isPublicPage && !isEditorPage && token && (
          <>
            {/* Floating Avatar with Blinking Greeting */}
            <style>{`
              @keyframes fadeInOut {
                0%   { opacity: 0; transform: translateY(10px); }
                20%  { opacity: 1; transform: translateY(0); }
                80%  { opacity: 1; transform: translateY(0); }
                100% { opacity: 0; transform: translateY(-10px); }
              }
            `}</style>

            <div className="fixed bottom-[6px] right-6 z-[1000] snohai-assistant-widget">
              <div
                onClick={() => setChatOpen(!chatOpen)}
                onMouseEnter={() => setShowGreeting(true)}
                onMouseLeave={() => setShowGreeting(false)}
                className="relative cursor-pointer"
              >
                {/* Blinking text bubble */}
                {!chatOpen && showInitialGreeting && (
                  <div className="absolute bottom-[52px] right-0 bg-[#1d3cbd] text-white px-3 py-1.5 rounded-full shadow-[0_6px_20px_rgba(0,0,0,0.2)] text-[11px] font-medium whitespace-nowrap animate-[fadeInOut_5s_infinite] opacity-95">
                    Hi there!
                  </div>
                )}

                {/* Normal greeting (hover pe) */}
                {showGreeting && !chatOpen && !showInitialGreeting && (
                  <div className="absolute bottom-[52px] right-0 bg-[#1d3cbd] text-white px-3 py-1.5 rounded-full shadow-[0_6px_20px_rgba(0,0,0,0.2)] text-[11px] whitespace-nowrap">
                    Hi there!
                  </div>
                )}

                {/* Small robot icon badge trigger */}
                <div className="w-11 h-11 rounded-full bg-slate-100/90 shadow-[0_4px_16px_rgba(0,0,0,0.12)] border border-slate-200/50 flex items-center justify-center transition-all duration-300 hover:scale-105 hover:bg-slate-200/40 text-blue-700">
                  <Bot size={18} />
                </div>
              </div>
            </div>

            {/* Chat Window Wrapper */}
            <div ref={chatRef}>
              {chatOpen && (
                <div className="fixed bottom-[62px] right-6 w-[310px] max-h-[440px] h-[min(440px,80vh)] bg-white rounded-[20px] shadow-2xl flex flex-col overflow-hidden border border-gray-100 z-[999] animate-[slideUp_0.3s_ease-out] snohai-assistant-chat">

                  {/* Header */}
                  <div className="p-3 pb-2 flex items-center justify-between border-b border-gray-100 bg-white">
                    <div className="flex items-center gap-2">
                      {/* Robot icon avatar */}
                      <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
                        <Bot size={16} />
                      </div>
                      <div className="text-left">
                        <h3 className="text-xs font-bold text-blue-900 leading-tight">
                          SNOHAI Assistant
                        </h3>
                        <p className="text-[9px] text-gray-400 font-semibold mt-0.5">
                          Powered by AI
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-gray-400">
                      <button
                        onClick={handleClearChat}
                        disabled={loading}
                        className="p-1 hover:bg-gray-100 rounded-full transition-colors"
                        title="New Chat"
                      >
                        <Plus size={14} className="text-gray-500" />
                      </button>
                      <button
                        onClick={() => {
                          setChatOpen(false);
                          setShowGreeting(false);
                        }}
                        className="p-1 hover:bg-gray-100 rounded-full transition-colors"
                        title="Close"
                      >
                        <X size={14} className="text-gray-500" />
                      </button>
                    </div>
                  </div>

                  {/* Messages Area */}
                  <div
                    ref={chatContainerRef}
                    className="flex-1 p-3 overflow-y-auto bg-slate-50/50 flex flex-col gap-3 scroll-smooth"
                  >
                    {messages.length === 0 ? (
                      /* State A: Empty Greeting State */
                      <div className="flex-1 flex flex-col items-center justify-center text-center px-3 animate-in fade-in duration-300">
                        {/* Centered Robot Icon Box */}
                        <div className="w-14 h-14 bg-blue-50/60 rounded-2xl flex items-center justify-center mb-3.5 shadow-sm border border-blue-50/20">
                          <Bot size={28} className="text-blue-600" />
                        </div>
                        <h2 className="text-base font-bold text-gray-900 mb-1">
                          Hi there 👋
                        </h2>
                        <p className="text-[11px] text-gray-500 leading-relaxed max-w-[200px]">
                          I'm your AI document assistant. How can I help you work faster today?
                        </p>
                      </div>
                    ) : (
                      /* State B: Active Conversation */
                      <div className="flex flex-col gap-3">
                        {/* Date separator */}
                        <div className="self-center my-0.5">
                          <span className="bg-gray-100 text-gray-400 px-2 py-0.5 text-[9px] font-bold rounded-full select-none uppercase tracking-wider">
                            Today
                          </span>
                        </div>

                        {messages.map((msg, i) => {
                          if (msg.sender === "user") {
                            return (
                              <div
                                key={i}
                                className="flex flex-col items-end max-w-[85%] self-end animate-in slide-in-from-bottom-2 duration-200"
                              >
                                <div className="px-3 py-1.5 bg-[#1d3cbd] text-white rounded-[16px] text-xs leading-relaxed break-words shadow-sm">
                                  {msg.text}
                                </div>
                              </div>
                            );
                          } else {
                            return (
                              <div
                                key={i}
                                className="flex flex-col items-start max-w-[85%] self-start animate-in slide-in-from-bottom-2 duration-200"
                              >
                                {/* AI Sender Tag */}
                                <div className="flex items-center gap-1 mb-1 ml-0.5 select-none">
                                  <div className="w-4 h-4 rounded-full bg-blue-600 flex items-center justify-center text-white">
                                    <Bot size={10} />
                                  </div>
                                  <span className="text-[9px] font-bold text-blue-900 uppercase tracking-wider">
                                    SNOHAI
                                  </span>
                                </div>

                                <div className="px-3 py-1.5 bg-gray-100 text-gray-800 rounded-[16px] text-xs leading-relaxed break-words">
                                  {msg.text}
                                </div>

                                {/* Attached Files list */}
                                {msg.files?.length > 0 && (
                                  <div className="flex flex-col gap-1 mt-1.5 ml-0.5">
                                    {msg.files.map((file) => (
                                      <div
                                        key={file.id}
                                        onClick={() => handleDownload(file.id, file.filename)}
                                        className="text-[10px] text-blue-600 hover:text-blue-700 cursor-pointer underline flex items-center gap-1 font-medium transition-colors"
                                      >
                                        <Paperclip size={10} />
                                        {file.filename}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          }
                        })}

                        {/* Loading / Thinking State */}
                        {loading && (
                          <div className="flex flex-col items-start self-start max-w-[85%] animate-in fade-in duration-200">
                            {/* AI Sender Tag */}
                            <div className="flex items-center gap-1 mb-1 ml-0.5 select-none">
                              <div className="w-4 h-4 rounded-full bg-blue-600 flex items-center justify-center text-white">
                                <Bot size={10} />
                              </div>
                              <span className="text-[9px] font-bold text-blue-900 uppercase tracking-wider">
                                SNOHAI
                              </span>
                            </div>

                            <div className="px-3 py-2 bg-gray-100 rounded-[16px] flex items-center gap-1 w-fit">
                              <span className="w-1 h-1 bg-gray-500 rounded-full animate-bounce duration-1000"></span>
                              <span className="w-1 h-1 bg-gray-500 rounded-full animate-bounce duration-1000 [animation-delay:0.2s]"></span>
                              <span className="w-1 h-1 bg-gray-500 rounded-full animate-bounce duration-1000 [animation-delay:0.4s]"></span>
                            </div>
                            <span className="text-[9px] text-gray-400 mt-0.5 ml-0.5 font-semibold select-none animate-pulse">
                              SNOHAI is thinking...
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bottom Pill Input Box */}
                  <div className="bg-white px-3 pb-3 pt-1">
                    <div className="flex items-center gap-2 bg-white border border-gray-200 px-3 py-1.5 rounded-full shadow-[0_4px_12px_rgba(0,0,0,0.05)]">
                      <input
                        type="text"
                        placeholder="Ask anything about your files..."
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && !loading && handleSend()}
                        disabled={loading}
                        className="flex-1 bg-transparent text-xs text-gray-800 focus:outline-none placeholder-gray-400 disabled:opacity-50"
                      />
                      <button
                        onClick={handleSend}
                        disabled={loading || !input.trim()}
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-white transition-all shadow-sm flex-shrink-0 ${input.trim()
                          ? "bg-blue-600 hover:bg-blue-700 cursor-pointer"
                          : "bg-gray-300 cursor-not-allowed"
                          }`}
                      >
                        <Send size={10} className="fill-current text-white" />
                      </button>
                    </div>
                  </div>

                </div>
              )}
            </div>
            {/* Animations */}
            <style>{`
              @keyframes slideUp {
                from { transform: translateY(30px); opacity: 0; }
                to   { transform: translateY(0);   opacity: 1; }
              }
              @keyframes fadeIn {
                from { opacity: 0; transform: translateY(10px); }
                to   { opacity: 1; transform: translateY(0);    }
              }
              @keyframes fadeInMessage {
                from { opacity: 0; transform: translateY(20px); }
                to   { opacity: 1; transform: translateY(0);    }
              }
            `}</style>
          </>
        )}

        <UploadNotification useUpload={useUpload} />
      </>
    </UploadProvider>
  );
}

export default App;
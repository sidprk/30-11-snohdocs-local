import { useNavigate } from "react-router-dom";
import React ,{ useState, useEffect, useRef } from "react";
import { renderAsync } from "docx-preview";
import {
  ChevronRight,
  ChevronLeft,
  FileText,
  AlertCircle,
  Loader2,
  ShieldCheck,
} from "lucide-react";
//=======================sdsdvsdsdcsdvsdv
const AgreementPage = ({ axiosInstance }) => {
  const navigate = useNavigate();
  const docRef = useRef(null);
  const scrollContainerRef = useRef(null);

  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [currentDocument, setCurrentDocument] = useState(0);
  const [docData, setDocData] = useState(null);

  const documents = [
    { name: "EULA", url: "/api/agreement/get-doc/eula" },
    { name: "SLA", url: "/api/agreement/get-doc/sla" },
    { name: "MSSA", url: "/api/agreement/get-mssa" },
  ];

  const loadDocument = async (index) => {
    try {
      setLoading(true);
      setError("");

      const res = await axiosInstance.get(documents[index].url, {
        responseType: "arraybuffer",
      });

      setDocData(res.data);
      setCurrentDocument(index);
    } catch (err) {
      setError("Failed to load document.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const userStr = localStorage.getItem("user");
    if (!userStr) return navigate("/login", { replace: true });

    const user = JSON.parse(userStr);
    if (!user.agreementRequired) return navigate("/home", { replace: true });

    loadDocument(0);
  }, []);

  useEffect(() => {
    if (!docData || !docRef.current) return;

    docRef.current.innerHTML = "";

    renderAsync(docData, docRef.current).catch(() =>
      setError("Document render failed")
    );

    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [docData]);

  const handleNext = () => {
    if (currentDocument < documents.length - 1) {
      loadDocument(currentDocument + 1);
    }
  };

  const handleBack = () => {
    if (currentDocument > 0) {
      loadDocument(currentDocument - 1);
    }
  };

  const handleSubmit = async () => {
    setIsSubmitted(true);
    try {
      await axiosInstance.post("/api/agreement/submit", {
        userAgent: navigator.userAgent,
      });

      const user = JSON.parse(localStorage.getItem("user"));
      localStorage.setItem(
        "user",
        JSON.stringify({ ...user, agreementRequired: false })
      );

      window.location.href = "/home";
    } catch {
      alert("Submission failed.");
    } finally {
      setIsSubmitted(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#f8fafc] flex flex-col">
      <header className="h-[60px] bg-white flex items-center px-5 border-b border-[#e5e7eb] shrink-0">
        <span className="font-semibold text-gray-800">Agreements</span>
      </header>

      <main className="flex-1 flex justify-center p-5 min-h-0">
        <div className="w-full max-w-[1100px] bg-white rounded-[16px] shadow-[0_20px_60px_rgba(0,0,0,0.1)] flex flex-col min-h-0">
          <div className="h-[70px] flex items-center px-5 border-b border-[#f1f5f9] shrink-0">
            <div className="flex items-center gap-[10px]">
              <FileText size={18} className="text-gray-600" />
              <h2 className="m-0 text-[1.25rem] font-semibold text-gray-850">{documents[currentDocument].name}</h2>
            </div>
          </div>

          <div className="flex-1 relative min-h-0 flex flex-col overflow-hidden bg-[#f9f9f9]">
            {loading && (
              <div className="absolute inset-0 bg-white/80 backdrop-blur-[2px] flex items-center justify-center gap-3 text-[1rem] text-[#475569] z-10 rounded-[8px]">
                <Loader2 className="animate-spin" size={20} />
                <span>Loading document...</span>
              </div>
            )}

            {error && (
              <div className="absolute top-5 left-5 right-5 bg-[#fee2e2] border border-[#fecaca] text-[#b91c1c] p-[12px_16px] rounded-[12px] flex items-center gap-[10px] z-10">
                <AlertCircle size={16} />
                <p>{error}</p>
              </div>
            )}

            <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-5 bg-white rounded-[8px] m-[10px] shadow-[inset_0_2px_8px_rgba(0,0,0,0.02)]">
              <div ref={docRef} className="docx-viewer w-full max-w-full overflow-x-auto break-words font-sans leading-relaxed [&_*]:max-w-full [&_*]:box-border [&_img]:max-w-full [&_img]:h-auto [&_table]:max-w-full [&_table]:h-auto [&_p]:m-0 [&_p]:mb-[1em]"></div>
            </div>
          </div>

          <div className="p-[16px_20px] border-t border-[#f1f5f9] shrink-0 flex items-center justify-between bg-white rounded-b-[16px] max-sm:flex-wrap max-sm:gap-3">
            {/* Left section: Back button */}
            <div className="flex-1 flex justify-start max-sm:flex-none max-sm:w-auto">
              {currentDocument > 0 && (
                <button onClick={handleBack} className="bg-white hover:bg-[#f8fafc] hover:border-[#94a3b8] text-[#334155] border border-[#cbd5e1] py-[9px] px-[18px] rounded-[30px] text-[0.95rem] font-medium cursor-pointer inline-flex items-center gap-[6.5px] transition-all duration-200">
                  <ChevronLeft size={16} />
                  Back
                </button>
              )}
            </div>

            {/* Center section: Accept checkbox (only on last doc) */}
            {currentDocument === documents.length - 1 && (
              <label className="mx-5 flex items-center gap-2 text-[0.95rem] text-[#1e293b] whitespace-nowrap max-sm:order-2 max-sm:m-0">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={() => setAccepted(!accepted)}
                />
                I accept terms
              </label>
            )}

            {/* Right section: Next or Submit button */}
            <div className="flex-1 flex justify-end max-sm:flex-none max-sm:w-auto">
              {currentDocument === documents.length - 1 ? (
                <button
                  onClick={handleSubmit}
                  disabled={!accepted || isSubmitted}
                  className="bg-[#3b82f6] hover:bg-[#2563eb] active:scale-[0.98] disabled:bg-[#94a3b8] disabled:cursor-not-allowed disabled:shadow-none text-white border-none py-[10px] px-5 rounded-[30px] text-[0.95rem] font-medium cursor-pointer inline-flex items-center gap-[6.5px] transition-all duration-200 shadow-[0_4px_10px_rgba(59,130,246,0.3)]"
                >
                  {isSubmitted ? "Signing..." : "Agree & Sign"}
                </button>
              ) : (
                <button onClick={handleNext} className="bg-[#3b82f6] hover:bg-[#2563eb] active:scale-[0.98] disabled:bg-[#94a3b8] disabled:cursor-not-allowed disabled:shadow-none text-white border-none py-[10px] px-5 rounded-[30px] text-[0.95rem] font-medium cursor-pointer inline-flex items-center gap-[6.5px] transition-all duration-200 shadow-[0_4px_10px_rgba(59,130,246,0.3)]">
                  Next Step <ChevronRight size={16} />
                </button>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default AgreementPage;
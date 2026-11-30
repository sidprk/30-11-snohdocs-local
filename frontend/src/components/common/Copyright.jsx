import React, { useEffect, useState } from 'react';
import {
  FiAlertCircle,
  FiEdit3,
  FiFileText,
  FiInfo,
  FiRefreshCw,
  FiShield,
} from 'react-icons/fi';

const Copyright = ({ axiosInstance, toast }) => {
  const [copyright, setCopyright] = useState({ text: '', is_active: 1 });
  const [editableText, setEditableText] = useState('');
  const [loading, setLoading] = useState(false);
  const [userRole, setUserRole] = useState('User');

  const getRoleFromToken = () => {
    try {
      const token = localStorage.getItem('token');
      if (!token) return 'User';

      const payload = token.split('.')[1];
      if (!payload) return 'User';

      const decodedPayload = JSON.parse(atob(payload));
      return decodedPayload.role || decodedPayload.Role || 'User';
    } catch (error) {
      console.error('Error decoding token:', error);
      return 'User';
    }
  };

  const fetchCopyright = async () => {
    try {
      const response = await axiosInstance.get('/api/documents/copyright');
      const payload = response.data ?? {};
      const text = typeof payload === 'string' ? payload : payload.text ?? '';
      const isActive =
        typeof payload === 'object' && payload.is_active !== undefined ? payload.is_active : 1;

      setCopyright({ text, is_active: isActive });
      setEditableText(text);
    } catch (error) {
      console.error('Error fetching copyright:', error);
      toast.error('Error loading copyright text');
    }
  };

  useEffect(() => {
    setUserRole(getRoleFromToken());
    fetchCopyright();
  }, []);

  const isAdmin = userRole === 'Super Admin';
  const hasChanges = editableText !== (copyright.text ?? '');

  const handleUpdate = async () => {
    if (!isAdmin) {
      toast.warn(`Access denied: Your role is "${userRole}". Only Administrators can modify copyright.`);
      return;
    }

    if (!editableText.trim()) {
      toast.error('Copyright text cannot be empty');
      return;
    }

    setLoading(true);
    try {
      await axiosInstance.put('/api/documents/copyright', {
        text: editableText,
        is_active: 1,
      });

      setCopyright((prev) => ({ ...prev, text: editableText }));
      toast.success('Copyright updated successfully');
    } catch (error) {
      console.error('Error updating copyright:', error);
      toast.error('Error updating copyright text');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    if (!isAdmin) {
      toast.warn(`Access denied: Your role is "${userRole}". Only Administrators can modify copyright.`);
      return;
    }

    if (!window.confirm('Are you sure you want to reset copyright to default?')) {
      return;
    }

    setLoading(true);
    try {
      await axiosInstance.put('/api/documents/deleteCopyright');
      await fetchCopyright();
      toast.success('Copyright reset to default');
    } catch (error) {
      console.error('Error resetting copyright:', error);
      toast.error('Error resetting copyright');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[800px] px-3 sm:px-6 py-4 sm:py-5">
      {/* Header */}
      <div className="mb-3.5 sm:mb-[17px]">        
        <h1 className="text-[16px] sm:text-[18px] font-bold leading-tight sm:leading-none text-[#111827]">
          Copyright Management
        </h1>
        <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-[12px] text-[#6b7280] leading-normal">
          Manage and configure global copyright, licensing texts, and dynamic system variables.
        </p>
      </div>

      {/* Permissions Banner */}
      <div className="mb-2.5 rounded-xl border border-[#fde2e2] bg-[#fff7f7] px-3 sm:px-4 py-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-2.5">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#ffe7e7] text-[#dc2626]">
              <FiShield className="text-[11px]" />
            </span>
            <div className="flex flex-col text-[11px] font-semibold text-[#7f1d1d] py-0.5">
              <p className="font-bold uppercase tracking-[0.06em] text-[#b42318] m-0 text-[10px] sm:text-[11px]">
                System Permissions:
              </p>
              <p className="m-0 text-[10px] sm:text-[10.5px] mt-0.5 text-gray-500 font-medium flex items-center flex-wrap gap-1">
                <span>Current Role: <span className="font-bold text-[#7f1d1d]">{userRole}</span></span>
                <span className="text-[#c2410c] select-none mx-1">|</span>
                <span>Is Admin: <span className="font-bold text-[#7f1d1d]">{isAdmin ? 'YES' : 'NO'}</span></span>
              </p>
            </div>
          </div>

          <span
            className={`inline-flex self-start sm:self-auto rounded-full px-2.5 py-[2px] text-[8px] font-bold uppercase tracking-[0.06em] shrink-0 ${
              isAdmin ? 'bg-[#ef4444] text-white' : 'bg-[#f1f5f9] text-[#64748b]'
            }`}
          >
            {isAdmin ? 'Privileged' : 'Standard'}
          </span>
        </div>
      </div>

      {/* Settings Card */}
      <div className="overflow-hidden rounded-xl border border-[#e8edf7] bg-white shadow-[0_4px_12px_rgba(15,23,42,0.03)]">
        <div className="flex items-center justify-between border-b border-[#edf2fb] px-3.5 sm:px-4 py-2">
          <p className="inline-flex items-center gap-1.5 text-[11.5px] sm:text-[12px] font-bold text-[#111827]">
            <FiEdit3 className="text-[11px] text-[#1a73e8]" />
            Copyright Text Settings
          </p>
        </div>

        <div className="p-3 sm:p-4">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#9a9a9a]">
            Global Copyright & Watermark Text
          </p>

          {isAdmin ? (
            <>
              <div className="relative">
                <textarea
                  value={editableText}
                  onChange={(e) => setEditableText(e.target.value)}
                  placeholder="Enter copyright text here... (e.g. © 2026 SnohDocs. All rights reserved.)"
                  rows={2}
                  disabled={loading}
                  className="min-h-[64px] sm:min-h-[56px] w-full resize-none rounded-xl border border-[#e4eaf5] bg-[#fbfdff] p-2.5 sm:p-3 pr-2 sm:pr-24 text-[11.5px] sm:text-[12px] font-medium leading-[1.45] text-[#111827] outline-none transition focus:border-[#1a73e8] disabled:cursor-not-allowed disabled:bg-[#f5f7fb]"
                />
                <span className="absolute bottom-2 right-2.5 sm:bottom-2.5 sm:right-3 rounded-md border border-[#e6ebf3] bg-white px-1.5 sm:px-2 py-[1px] text-[9px] sm:text-[9.5px] text-[#7b8699] font-medium">
                  {editableText.length} characters
                </span>
              </div>

              {hasChanges && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[9.5px] font-semibold text-[#b45309]">
                  <FiAlertCircle className="text-[10px] shrink-0" />
                  <span>You have unsaved changes</span>
                </div>
              )}

              <div className="mt-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onClick={handleUpdate}
                  disabled={!hasChanges || loading}
                  className={`inline-flex h-[34px] sm:h-[32px] items-center justify-center gap-1.5 rounded-lg px-4 text-[11px] font-bold text-white transition ${
                    hasChanges && !loading
                      ? 'cursor-pointer bg-[#1a73e8] hover:bg-[#155fc1] active:scale-[0.98]'
                      : 'cursor-not-allowed bg-[#9fbde7]'
                  }`}
                >
                  <FiFileText className="text-[11px]" />
                  {loading ? 'Updating...' : 'Update Copyright'}
                </button>

                <button
                  type="button"
                  onClick={handleReset}
                  disabled={loading}
                  className="inline-flex h-[34px] sm:h-[32px] items-center justify-center gap-1.5 rounded-lg border border-[#fecaca] bg-white px-4 text-[11px] font-bold text-[#dc2626] transition hover:bg-[#fff5f5] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer active:scale-[0.98]"
                >
                  <FiRefreshCw className="text-[11px]" />
                  Reset to Default
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl border border-[#e4eaf5] bg-[#fbfdff] p-2.5 sm:p-3 text-[11.5px] sm:text-[12px] font-medium leading-[1.5] text-[#334155] break-words">
                {copyright.text}
              </div>

              <div className="mt-2.5 rounded-lg border border-[#fde68a] bg-[#fffbeb] p-3 text-[11px] text-[#92400e]">
                <p>Only administrators can modify copyright text.</p>
                <p className="mt-0.5">
                  Your current role: <strong>{userRole}</strong>
                </p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-2 inline-flex h-7 items-center rounded-md bg-[#1a73e8] px-3 text-[10px] font-bold text-white transition hover:bg-[#155fc1] cursor-pointer"
                >
                  Refresh Page
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Usage Instructions Box */}
      {isAdmin && (
        <div className="mt-3 rounded-xl border border-[#dbeafe] bg-[#f4f9ff] p-3 flex items-start gap-2.5 sm:gap-3">
          <FiInfo className="w-4 h-4 text-[#1a73e8] shrink-0 mt-0.5" />
          <div className="text-[10.5px] sm:text-[11px] text-[#475569] space-y-1 leading-normal">
            <p className="font-bold text-[#0f172a] m-0">Dynamic Watermarking & Usage Information:</p>
            <p className="m-0">• The text configured above appears as the primary diagonal watermark across document pages.</p>
            <p className="m-0">• <strong>Mandatory Bottom Watermark:</strong> On <strong>Download</strong>, <strong>Print</strong>, and <strong>Share</strong> actions, a secure confidential watermark with the user's email ID is automatically attached at the bottom (e.g. <code className="bg-blue-100 text-blue-800 px-1 py-0.5 rounded text-[10px] font-mono">Confidential: Download by user@example.com</code>).</p>
            <p className="m-0">• Click <strong>Update Copyright</strong> to save changes or <strong>Reset to Default</strong> to restore system defaults.</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default Copyright;

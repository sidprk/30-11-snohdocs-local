// src/pages/CreateAnnouncement.jsx
import React, { useState, useEffect, useRef } from 'react';
import { Megaphone, X, Send, ChevronDown, Search, Check, Loader2 } from 'lucide-react';

const CreateAnnouncementModal = ({
  isOpen,
  onClose,
  onSubmit,
  hasPermission,
  groups = [],
  message,
  setMessage,
  selectedGroups = [],
  setSelectedGroups,
  sendToAll,
  setSendToAll,
  userCount,
  isSuperAdmin,
  axiosInstance,
  setAccessToken,
  API_URL,
  toast
}) => {
  const [showGroupDropdown, setShowGroupDropdown] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filteredGroups, setFilteredGroups] = useState(groups || []);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dropdownRef = useRef(null);

  // Filter groups based on search
  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredGroups(groups || []);
    } else {
      const filtered = (groups || []).filter(g =>
        g.name?.toLowerCase().includes(searchQuery.toLowerCase())
      );
      setFilteredGroups(filtered);
    }
  }, [searchQuery, groups]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowGroupDropdown(false);
      }
    };
    if (showGroupDropdown) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [showGroupDropdown]);

  const toggleGroupSelection = (groupId) => {
    setSelectedGroups(prev =>
      prev.includes(groupId)
        ? prev.filter(id => id !== groupId)
        : [...prev, groupId]
    );
  };

  const removeSelectedGroup = (groupId) => {
    setSelectedGroups(prev => prev.filter(id => id !== groupId));
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (isSubmitting) return;

    if (!message.trim()) {
      if (toast?.error) {
        toast.error("Message cannot be empty!");
      } else {
        alert("Message cannot be empty!");
      }
      return;
    }

    if (!sendToAll && (!selectedGroups || selectedGroups.length === 0)) {
      if (toast?.error) {
        toast.error("Please select at least one group.");
      } else {
        alert("Please select at least one group.");
      }
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit();
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetForm = () => {
    if (isSubmitting) return;
    setMessage('');
    setSelectedGroups([]);
    setSendToAll(false);
    setShowGroupDropdown(false);
    setSearchQuery('');
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div 
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-[1000]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          resetForm();
        }
      }}
    >
      <div className="bg-white rounded-2xl p-4 sm:p-5 w-full max-w-[480px] max-h-[92vh] flex flex-col shadow-2xl font-sans relative">
        {/* Modal header */}
        <div className="flex justify-between items-center mb-3 sm:mb-3.5 shrink-0">
          <div className="flex gap-2.5 sm:gap-3 items-center min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#eff6ff] flex items-center justify-center text-[#2563eb] shrink-0 border border-blue-100">
              <Megaphone size={15} />
            </div>
            <div className="flex flex-col min-w-0">
              <h2 className="m-0 text-[13px] sm:text-sm font-bold text-slate-900 leading-tight truncate">
                Create New Announcement
              </h2>
              <span className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 leading-tight truncate">
                Compose and send a message to your team
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={resetForm}
            disabled={isSubmitting}
            className="bg-slate-100 hover:bg-slate-200 border-none w-7 h-7 rounded-full flex items-center justify-center cursor-pointer text-slate-500 hover:text-slate-800 transition-all duration-200 shrink-0 disabled:opacity-50"
            aria-label="Close modal"
          >
            <X size={13} />
          </button>
        </div>

        <hr className="border-none border-t border-slate-100 mb-3 sm:mb-3.5 shrink-0" />

        {/* Modal scrollable body */}
        <div className="flex-1 overflow-y-auto pr-0.5 space-y-3.5 pb-2">
          {/* Message Input */}
          <div>
            <label className="block mb-1.5 font-semibold text-slate-800 text-[11.5px] sm:text-xs">
              Announcement Message
            </label>
            <textarea
              placeholder="Write your announcement here... Be clear and concise."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={isSubmitting}
              rows={4}
              className="w-full min-h-[85px] sm:min-h-[95px] p-2.5 sm:p-3 bg-slate-50/70 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-sans resize-y box-border outline-none text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/10 transition-all disabled:opacity-60"
              maxLength={1000}
            />
            <div className="text-right mt-1 text-[10px] sm:text-[10.5px] text-slate-400">
              {message.length} / 1000 characters
            </div>
          </div>

          {/* Audience Selection */}
          <div>
            <label className="block mb-1.5 font-semibold text-slate-800 text-[11.5px] sm:text-xs">
              Audience Selection
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
              {/* Send to All Users Option Card */}
              <div
                role="button"
                onClick={() => {
                  if (!isSubmitting) {
                    setSendToAll(true);
                    setShowGroupDropdown(false);
                  }
                }}
                className={`flex items-center gap-2.5 p-2.5 sm:p-3 rounded-xl border cursor-pointer transition-all duration-200 select-none ${
                  sendToAll === true
                    ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-500/20 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <div className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                  sendToAll === true ? 'border-blue-600 bg-blue-600' : 'border-slate-300 bg-white'
                }`}>
                  {sendToAll === true && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                </div>
                <div className="flex flex-col text-left min-w-0">
                  <span className={`text-xs font-bold leading-tight truncate ${sendToAll === true ? 'text-blue-700' : 'text-slate-800'}`}>
                    Send to All Users
                  </span>
                  <span className={`text-[10px] sm:text-[10.5px] mt-0.5 leading-tight truncate ${sendToAll === true ? 'text-blue-600/80' : 'text-slate-500'}`}>
                    Everyone will receive this
                  </span>
                </div>
              </div>

              {/* Send to Specific Groups Option Card */}
              <div
                role="button"
                onClick={() => {
                  if (!isSubmitting) {
                    setSendToAll(false);
                  }
                }}
                className={`flex items-center gap-2.5 p-2.5 sm:p-3 rounded-xl border cursor-pointer transition-all duration-200 select-none ${
                  sendToAll === false
                    ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-500/20 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <div className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                  sendToAll === false ? 'border-blue-600 bg-blue-600' : 'border-slate-300 bg-white'
                }`}>
                  {sendToAll === false && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                </div>
                <div className="flex flex-col text-left min-w-0">
                  <span className={`text-xs font-bold leading-tight truncate ${sendToAll === false ? 'text-blue-700' : 'text-slate-800'}`}>
                    Send to Specific Groups
                  </span>
                  <span className={`text-[10px] sm:text-[10.5px] mt-0.5 leading-tight truncate ${sendToAll === false ? 'text-blue-600/80' : 'text-slate-500'}`}>
                    Target selected groups only
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Group Selector Dropdown */}
          {!sendToAll && (
            <div className="space-y-1.5">
              <label className="block font-semibold text-[11.5px] sm:text-xs text-slate-800">
                Select Groups
              </label>

              <div className="relative" ref={dropdownRef}>
                {/* Dropdown Container Trigger */}
                <div
                  onClick={() => {
                    if (!isSubmitting) {
                      setShowGroupDropdown((prev) => !prev);
                    }
                  }}
                  className={`min-h-[38px] border rounded-xl py-1.5 px-3 pr-9 flex flex-wrap gap-1.5 items-center bg-slate-50/70 cursor-pointer transition-all ${
                    showGroupDropdown
                      ? 'border-blue-500 bg-white ring-2 ring-blue-500/10'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {selectedGroups.length === 0 ? (
                    <span className="text-xs text-slate-400 select-none">
                      {hasPermission ? "Select target groups..." : "Select your group..."}
                    </span>
                  ) : (
                    selectedGroups.map((groupId) => {
                      const group = (groups || []).find((g) => g.id === groupId);
                      if (!group) return null;
                      return (
                        <span
                          key={group.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-blue-200 text-[10.5px] sm:text-xs font-semibold bg-blue-50 text-blue-700 max-w-[160px] sm:max-w-[200px]"
                        >
                          <span className="truncate">{group.name}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeSelectedGroup(group.id);
                            }}
                            className="text-blue-500 hover:text-red-500 p-0.5 rounded transition-colors cursor-pointer border-none bg-transparent inline-flex items-center"
                          >
                            <X size={11} />
                          </button>
                        </span>
                      );
                    })
                  )}
                </div>

                {/* Dropdown Arrow */}
                <div className={`absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none transition-transform duration-200 ${
                  showGroupDropdown ? 'rotate-180 text-blue-600' : ''
                }`}>
                  <ChevronDown size={14} />
                </div>

                {/* Dropdown Menu Popup (Absolute to prevent modal resizing/shrinking) */}
                {showGroupDropdown && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 right-0 top-full mt-1.5 border border-slate-200 rounded-xl bg-white z-50 shadow-2xl overflow-hidden"
                  >
                    {/* Search Input */}
                    <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-1.5">
                      <Search size={13} className="text-slate-400 shrink-0 ml-1" />
                      <input
                        type="text"
                        placeholder="Search groups..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full py-1 px-2 bg-transparent text-xs sm:text-[13px] text-slate-800 placeholder:text-slate-400 border-none outline-none"
                        onClick={(e) => e.stopPropagation()}
                        autoFocus
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSearchQuery("");
                          }}
                          className="text-slate-400 hover:text-slate-600 p-1 border-none bg-transparent cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>

                    {/* Quick Select All bar if multiple groups exist */}
                    {filteredGroups.length > 1 && (
                      <div className="px-3 py-1.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between text-[10.5px] sm:text-xs text-slate-500">
                        <span>{filteredGroups.length} groups</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const allFilteredIds = filteredGroups.map(g => g.id);
                            const allSelected = allFilteredIds.every(id => selectedGroups.includes(id));
                            if (allSelected) {
                              setSelectedGroups(prev => prev.filter(id => !allFilteredIds.includes(id)));
                            } else {
                              setSelectedGroups(prev => Array.from(new Set([...prev, ...allFilteredIds])));
                            }
                          }}
                          className="text-blue-600 hover:underline font-semibold cursor-pointer border-none bg-transparent"
                        >
                          {filteredGroups.every(g => selectedGroups.includes(g.id)) ? "Deselect All" : "Select All"}
                        </button>
                      </div>
                    )}

                    {/* Group List */}
                    <div className="max-h-[170px] overflow-y-auto divide-y divide-slate-50">
                      {filteredGroups.length === 0 ? (
                        <div className="py-4 px-3 text-center text-xs text-slate-400 font-medium">
                          No groups found matching &ldquo;{searchQuery}&rdquo;
                        </div>
                      ) : (
                        filteredGroups.map((g) => {
                          const isSelected = selectedGroups.includes(g.id);
                          return (
                            <div
                              key={g.id}
                              onClick={() => toggleGroupSelection(g.id)}
                              className={`py-2 px-3 text-xs sm:text-[12.5px] flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                                isSelected ? 'bg-blue-50/70 text-blue-900 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  isSelected ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'
                                }`}>
                                  {isSelected && <Check size={11} strokeWidth={3} />}
                                </div>
                                <span className="truncate">{g.name}</span>
                              </div>
                              {g.members_count !== undefined && (
                                <span className="text-[10.5px] text-slate-400 shrink-0 font-normal">
                                  {g.members_count} members
                                </span>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Modal footer */}
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-2.5 mt-4 sm:mt-5 border-t border-slate-100 pt-3.5 sm:pt-4 shrink-0">
          <button
            type="button"
            onClick={resetForm}
            disabled={isSubmitting}
            className="w-full sm:w-auto px-4 py-2 sm:py-1.5 bg-white border border-slate-200 rounded-xl sm:rounded-full cursor-pointer text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 outline-none transition-all text-center disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || !message.trim() || (sendToAll === false && selectedGroups.length === 0)}
            className="w-full sm:w-auto px-4 py-2 sm:py-1.5 bg-blue-600 text-white border-none rounded-xl sm:rounded-full cursor-pointer text-xs font-semibold hover:bg-blue-700 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed outline-none shadow-sm shadow-blue-500/20"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>Sending...</span>
              </>
            ) : (
              <>
                <Send size={12} />
                <span>Send Announcement</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CreateAnnouncementModal;
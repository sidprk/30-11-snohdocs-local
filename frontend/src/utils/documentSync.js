import socket from "../socket";

const BROADCAST_CHANNEL_NAME = "snoh_documents_sync";

let broadcastChannel = null;
try {
  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
  }
} catch (e) {
  console.warn("BroadcastChannel not supported in this environment:", e);
}

/**
 * Broadcast document / version updates across all open tabs, windows, and socket rooms.
 */
export const broadcastDocumentUpdate = (payload = {}) => {
  const syncData = {
    type: "versionCreated",
    timestamp: Date.now(),
    ...payload,
  };

  // 1. Cross-tab BroadcastChannel
  try {
    if (broadcastChannel) {
      broadcastChannel.postMessage(syncData);
    }
  } catch (e) {}

  // 2. Cross-tab localStorage event fallback
  try {
    localStorage.setItem("snoh_last_doc_sync", JSON.stringify(syncData));
  } catch (e) {}

  // 3. Same-tab CustomEvents
  try {
    window.dispatchEvent(new CustomEvent("documentsUpdated", { detail: syncData }));
    window.dispatchEvent(new CustomEvent("versionCreated", { detail: syncData }));
  } catch (e) {}

  // 4. Socket emit to backend so other connected clients also update
  try {
    if (socket) {
      socket.emit("versionCreated", syncData);
      socket.emit("documentsUpdated", syncData);
    }
  } catch (e) {}
};

/**
 * Subscribe a component or page to document / version updates.
 * Listens to Socket events, BroadcastChannel, localStorage storage events, and window focus/visibility.
 *
 * @param {Function} onUpdate Callback invoked when updates occur
 * @param {Object} options Configuration options
 * @returns {Function} Unsubscribe / cleanup function
 */
export const subscribeDocumentUpdates = (onUpdate, options = {}) => {
  if (typeof onUpdate !== "function") return () => {};

  let lastTriggered = 0;
  const throttleMs = options.throttleMs !== undefined ? options.throttleMs : 500;

  const safeHandler = (data) => {
    const now = Date.now();
    if (now - lastTriggered < throttleMs) return;
    lastTriggered = now;
    try {
      onUpdate(data || {});
    } catch (err) {
      console.error("Error in document update subscriber:", err);
    }
  };

  // 1. Socket.IO events
  if (socket) {
    socket.on("documentsUpdated", safeHandler);
    socket.on("versionCreated", safeHandler);
    socket.on("versionUpdated", safeHandler);
    socket.on("new_notification", safeHandler);
    socket.on("activityLogged", safeHandler);
    socket.on("activityUpdated", safeHandler);
  }

  // 2. Local window events
  const handleCustomEvent = (e) => safeHandler(e?.detail || {});
  window.addEventListener("documentsUpdated", handleCustomEvent);
  window.addEventListener("versionCreated", handleCustomEvent);
  window.addEventListener("activityUpdated", handleCustomEvent);
  window.addEventListener("activityLogged", handleCustomEvent);

  // 3. BroadcastChannel message (cross-tab)
  let localBc = null;
  try {
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      localBc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      localBc.onmessage = (event) => {
        if (event.data) safeHandler(event.data);
      };
    }
  } catch (e) {}

  // 4. LocalStorage event (cross-tab event in other open tabs)
  const handleStorage = (e) => {
    if (e.key === "snoh_last_doc_sync" && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue);
        safeHandler(parsed);
      } catch (err) {}
    }
  };
  window.addEventListener("storage", handleStorage);

  // 5. Window Focus & Visibility Change (when user switches back from Editor tab to previous tab!)
  const handleFocus = () => safeHandler({ type: "focus" });
  const handleVisibility = () => {
    if (document.visibilityState === "visible") {
      safeHandler({ type: "visibility" });
    }
  };

  window.addEventListener("focus", handleFocus);
  document.addEventListener("visibilitychange", handleVisibility);

  // Return comprehensive cleanup function
  return () => {
    if (socket) {
      socket.off("documentsUpdated", safeHandler);
      socket.off("versionCreated", safeHandler);
      socket.off("versionUpdated", safeHandler);
      socket.off("new_notification", safeHandler);
      socket.off("activityLogged", safeHandler);
      socket.off("activityUpdated", safeHandler);
    }
    window.removeEventListener("documentsUpdated", handleCustomEvent);
    window.removeEventListener("versionCreated", handleCustomEvent);
    window.removeEventListener("activityUpdated", handleCustomEvent);
    window.removeEventListener("activityLogged", handleCustomEvent);
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener("focus", handleFocus);
    document.removeEventListener("visibilitychange", handleVisibility);
    if (localBc) {
      try {
        localBc.close();
      } catch (e) {}
    }
  };
};

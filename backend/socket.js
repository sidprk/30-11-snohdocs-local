let io = null;

module.exports = {
  initSocket: (server) => {
    const { Server } = require("socket.io");

    // 🚀 Support both /socket.io and /api/socket.io (QA/production reverse proxies)
    if (server) {
      const originalEmit = server.emit;
      server.emit = function (event, ...args) {
        if ((event === "request" || event === "upgrade") && args[0] && args[0].url) {
          if (args[0].url.startsWith("/api/socket.io")) {
            args[0].url = args[0].url.replace(/^\/api\/socket\.io/, "/socket.io");
          }
        }
        return originalEmit.apply(this, [event, ...args]);
      };
    }

    io = new Server(server, {
      path: "/socket.io/",
      cors: {
        origin: (origin, callback) => {
          return callback(null, true);
        },
        credentials: true,
      },
      transports: ["websocket", "polling"],
      maxHttpBufferSize: 1e7, // 10MB to prevent disconnect on larger payloads

      /* 🔥 CRITICAL FIX */
      pingInterval: 25000,   // how often server pings client
      pingTimeout: 60000,    // ✅ allow 60 sec before disconnect
    });

const activeDocumentSessions = new Map(); // documentId -> Map<socketId, { socketId, tabId, userId, name, email, role, joinedAt }>

function broadcastDocumentUsers(documentId) {
  if (!io) return;
  const numDocId = Number(documentId);
  const docUsers = activeDocumentSessions.get(numDocId);
  const userList = docUsers ? Array.from(docUsers.values()) : [];
  io.to(`document_${numDocId}`).emit("activeDocumentUsers", {
    documentId: numDocId,
    users: userList,
    count: userList.length
  });
}

    io.on("connection", (socket) => {
      console.log("✅ Socket connected:", socket.id);

      // Handle socket errors gracefully so process doesn't crash
      socket.on("error", (err) => {
        console.warn("⚠️ Socket connection error for", socket.id, ":", err?.message || err);
      });

      socket.on("join", (userId) => {
        if (userId) {
          socket.join(`user_${userId}`);
          console.log("👤 Joined room:", `user_${userId}`);
        }
      });

      socket.on("join_session", ({ userId, sessionId } = {}) => {
        if (userId) socket.join(`user_${userId}`);
        if (sessionId) socket.join(`session_${sessionId}`);
        console.log("👤 Joined session room:", `session_${sessionId}`);
      });

      // 👥 Live Document Co-editing Presence Room
      socket.on("joinDocument", ({ documentId, tabId, user } = {}) => {
        if (!documentId) return;
        const numDocId = Number(documentId);
        const roomName = `document_${numDocId}`;
        socket.join(roomName);

        if (!activeDocumentSessions.has(numDocId)) {
          activeDocumentSessions.set(numDocId, new Map());
        }
        const docUsers = activeDocumentSessions.get(numDocId);
        docUsers.set(socket.id, {
          socketId: socket.id,
          tabId: tabId || socket.id,
          userId: user?.id,
          name: user?.name || "Collaborator",
          email: user?.email || "",
          role: user?.role || "Editor",
          joinedAt: Date.now()
        });

        console.log(`👥 User ${user?.name || socket.id} joined document_${numDocId} room. Total active: ${docUsers.size}`);
        broadcastDocumentUsers(numDocId);
      });

      socket.on("leaveDocument", ({ documentId } = {}) => {
        if (!documentId) return;
        const numDocId = Number(documentId);
        socket.leave(`document_${numDocId}`);

        const docUsers = activeDocumentSessions.get(numDocId);
        if (docUsers) {
          docUsers.delete(socket.id);
          if (docUsers.size === 0) {
            activeDocumentSessions.delete(numDocId);
          }
        }
        broadcastDocumentUsers(numDocId);
      });

      // Flood guard & broadcast to OTHER clients (excluding sender to prevent infinite echo loops)
      let lastDocUpdate = 0;
      socket.on("documentsUpdated", (data) => {
        const now = Date.now();
        if (now - lastDocUpdate < 500) return; // Ignore rapid flood
        lastDocUpdate = now;
        socket.broadcast.emit("documentsUpdated", data);
      });

      let lastVerCreated = 0;
      socket.on("versionCreated", (data) => {
        const now = Date.now();
        if (now - lastVerCreated < 500) return; // Ignore rapid flood
        lastVerCreated = now;
        socket.broadcast.emit("versionCreated", data);
      });

      socket.on("disconnect", (reason) => {
        console.log("❌ Socket disconnected:", socket.id, "Reason:", reason);
        for (const [docId, docUsers] of activeDocumentSessions.entries()) {
          if (docUsers.has(socket.id)) {
            docUsers.delete(socket.id);
            if (docUsers.size === 0) {
              activeDocumentSessions.delete(docId);
            }
            broadcastDocumentUsers(docId);
          }
        }
      });
    });

    return io;
  },

  getIO: () => {
    if (!io) {
      console.warn("⚠️ Socket.io accessed before initialization or unavailable");
      return null;
    }
    return io;
  },
};


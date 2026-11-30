import { io } from "socket.io-client";
import { jwtDecode } from "jwt-decode";

const SOCKET_URL = process.env.REACT_APP_API_URL;

const socket = io(SOCKET_URL, {
  path: "/api/socket.io/",
  transports: ["websocket", "polling"],
  withCredentials: true,

  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
});

const joinUserRoom = () => {
  try {
    const token = localStorage.getItem("token");
    if (!token) return;
    const decoded = jwtDecode(token);
    const userId = decoded?.userId || decoded?.id;
    if (userId) {
      socket.emit("join", userId);
      console.log("👤 Joined user socket room:", userId);
    }
  } catch (err) {
    console.warn("Could not decode token for socket room join:", err.message);
  }
};

/* ✅ Normal connect */
socket.on("connect", () => {
  console.log("✅ SOCKET CONNECTED:", socket.id);
  joinUserRoom();
});

/* 🔥 Rejoin after reconnect */
socket.on("reconnect", () => {
  console.log("🔁 SOCKET RECONNECTED");
  joinUserRoom();
});

socket.on("connect_error", (err) => {
  console.warn("⚠️ SOCKET CONNECT ERROR:", err?.message || err);
});

/* ✅ Debugging */
socket.on("disconnect", (reason) => {
  console.log("❌ SOCKET DISCONNECTED:", reason);
});

export default socket;
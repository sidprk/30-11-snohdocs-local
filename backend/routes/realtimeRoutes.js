const express = require("express");
const router = express.Router();
const { addClient, removeClient } = require("../services/realtime/sseManager");
const {authenticateToken} = require("../middlewares/auth");

router.get("/mail-status", authenticateToken, (req, res) => {
  const userId = req.user.userId;

  console.log("🟢 [SSE] /mail-status hit by user:", userId);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no"); // 🔥 Prevent Nginx buffering SSE

  res.flushHeaders();

  // ✅ add client (userId normalized to String inside addClient)
  addClient(userId, res);

  // 🔥 KEEP-ALIVE START (YAHI ADD KARNA HAI)
  const interval = setInterval(() => {
    res.write(":\n\n"); // ping
  }, 25000);

  // 🔴 CONNECTION CLOSE HANDLE
  req.on("close", () => {
    console.log("🔴 [SSE] Connection closed for user:", userId);

    clearInterval(interval); // 🔥 IMPORTANT
    removeClient(userId, res); // 🔥 res pass karna
  });
});
module.exports = router;

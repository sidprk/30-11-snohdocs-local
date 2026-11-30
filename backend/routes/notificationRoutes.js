const express = require("express");
const router = express.Router();

const notificationController = require("../controllers/notificationController");
const { authenticateToken } = require("../middlewares/auth");

// Get all notifications
router.get("/", authenticateToken, notificationController.getNotifications);

// Get unread notification count
router.get(
  "/unread-count",
  authenticateToken,
  notificationController.getUnreadCount
);

// Mark single notification as read
router.post(
  "/:id/read",
  authenticateToken,
  notificationController.markAsRead
);

// Mark all notifications as read
router.post(
  "/read-all",
  authenticateToken,
  notificationController.markAllAsRead  
);
router.post("/deleteNotification/:id", authenticateToken, notificationController.deleteNotification);
module.exports = router;

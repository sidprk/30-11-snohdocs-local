const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middlewares/auth');
const {getMyAnnouncements, createAnnouncement, getUnreadCount, markRead,getCreatedByMe} = require('../controllers/announcementController');

router.get('/my-announcements', authenticateToken, getMyAnnouncements)
router.post('/create-annoucement', authenticateToken, createAnnouncement)
router.get('/unread-count', authenticateToken, getUnreadCount)
router.put('/mark-read', authenticateToken, markRead)
router.get('/created-by-me', authenticateToken, getCreatedByMe)

module.exports = router;


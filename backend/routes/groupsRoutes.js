// routes/groupsRoutes.js
const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middlewares/auth');
const groupsController = require('../controllers/groupsController');
const { applyIdParamValidation } = require('../middlewares/applyIdParamValidation');

applyIdParamValidation(router);

// Create group
router.post('/create', authenticateToken, groupsController.createGroup);

// Get all groups (prevent 404 in frontend policy builder)
router.get('/', authenticateToken, groupsController.getAllGroupsForAnnouncement);

// Get my groups
router.get('/my', authenticateToken, groupsController.getMyGroups);

// Get my groups for announcement
router.get('/my-group-annoucement', authenticateToken, groupsController.getMyGroupsForAnnouncement);

// Add member
router.post('/add-member', authenticateToken, groupsController.addMember);

// Add members (multiple)
router.post('/:groupId/add-members', authenticateToken, groupsController.addMembers);

// Get group members
router.get('/:groupId/members', authenticateToken, groupsController.getGroupMembers);

// Get group activity logs
router.get('/:groupId/activity-logs', authenticateToken, groupsController.getGroupActivityLogs);

router.delete('/:id', authenticateToken, groupsController.deleteGroup);

//get all groups
router.get('/all-groups' , authenticateToken , groupsController.getAllGroupsForAnnouncement )

module.exports = router;

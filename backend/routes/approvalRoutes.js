// backend/routes/approvalRoutes.js
const express = require('express');
const router = express.Router();
const approvalController = require('../controllers/approvalController');
const { authenticateToken } = require('../middlewares/auth');

// Policy CRUD
router.post('/policies', authenticateToken, approvalController.createPolicy);
router.get('/policies', authenticateToken, approvalController.getPolicies);
router.put('/policies/:id', authenticateToken, approvalController.updatePolicy);
router.put('/policies/:id/toggle', authenticateToken, approvalController.togglePolicyActive);
router.delete('/policies/:id', authenticateToken, approvalController.deletePolicy);

// File types dynamic dropdown source
router.get('/file-types', authenticateToken, approvalController.getFileTypes);

// Template Folders and Templates tree for template policy targeting
router.get('/template-tree', authenticateToken, approvalController.getTemplateTree);

// Runtime Request Inbox & Action Decisions
router.get('/requests/pending', authenticateToken, approvalController.getPendingRequests);
router.get('/requests/my-requests', authenticateToken, approvalController.getMyRequests);
router.get('/requests/history', authenticateToken, approvalController.getApproverHistory);
router.post('/requests/:id/decide', authenticateToken, approvalController.decideRequest);

module.exports = router;

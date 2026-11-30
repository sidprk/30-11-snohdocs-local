// routes/workflowRoutes.js
const express = require('express');
const router = express.Router();
const workflowController = require('../controllers/workflowController');
const { authenticateToken, isAdmin } = require('../middlewares/auth');

router.post('/', authenticateToken, isAdmin, workflowController.createWorkflow);
router.get('/', authenticateToken, isAdmin, workflowController.getWorkflows);
 
module.exports = router;
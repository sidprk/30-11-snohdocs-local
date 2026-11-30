const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middlewares/auth');
const { submitAgreement, checkStatus, getMssa, getAgreement } = require('../controllers/agreementController.js');

router.post('/submit', authenticateToken, submitAgreement);
router.get('/status', authenticateToken, checkStatus);
router.get('/get-mssa', authenticateToken, getMssa);
router.get('/get-doc/:type', authenticateToken, getAgreement);

module.exports = router;

const express = require('express');
const router = express.Router();
const {getAllPermissions} = require('../controllers/permissionController')
const { authenticateToken, isAdmin } = require('../middlewares/auth');

router.get('/getAllPermission' , authenticateToken, getAllPermissions)

module.exports = router;
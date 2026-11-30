const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { authenticateToken, authorizedUserManagement } = require('../middlewares/auth');
const { applyIdParamValidation } = require('../middlewares/applyIdParamValidation');

applyIdParamValidation(router);


// router.get('/', authenticateToken, authorizedUserManagement("getUsers"), userController.getUsers);
router.get('/', authenticateToken, userController.getUsers);
router.post('/', authenticateToken, authorizedUserManagement("addUser"), userController.addUser);
router.put('/:id', authenticateToken, authorizedUserManagement("updateUser"), userController.updateUser);
router.delete('/:id', authenticateToken, authorizedUserManagement("deleteUser") , userController.deleteUser);
router.get('/all', authenticateToken, userController.getAllUsers);
router.put('/updateUser/:id' , authenticateToken, userController.updateUserDetails )
router.get('/getUserDetails/:id' , authenticateToken , userController.getUserDetails)

// Session & Device Management Routes
router.get('/active-sessions', authenticateToken, userController.getActiveSessions);
router.post('/revoke-session/:sessionId', authenticateToken, userController.revokeSession);
router.post('/revoke-all-sessions', authenticateToken, userController.revokeAllOtherSessions);
router.get('/session-logs', authenticateToken, userController.getSessionLogs);

router.post('/reset-2fa/:id', authenticateToken, authorizedUserManagement("updateUser"), userController.resetUser2FA);
module.exports = router;

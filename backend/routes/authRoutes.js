const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticateToken } = require('../middlewares/auth');

// Route for user signup
router.post('/signup', authController.signup);

// Route for user login
router.post('/login', authController.login);
router.post('/resolve-device-conflict', authController.resolveDeviceConflict);
router.post('/login/2fa', authController.verify2FALogin);
router.post('/send-email-otp', authController.sendEmailOTP);

router.post('/update-password', authenticateToken, authController.updatePassword);

router.post('/refresh-token', authController.refreshToken)
router.post('/logout', authController.logout);

router.get('/decodedToken', authController.decodedToken)
router.get('/check-lockout', authController.checkLockout);

// Password reset via Authenticator TOTP
router.post('/reset-password/verify-authenticator', authController.verifyResetAuthenticator);
router.post('/reset-password/complete', authController.completePasswordReset);

// router.get('/refresh/verify', authController.verifyRefreshToekn) 

module.exports = router;

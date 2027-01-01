const express = require('express');
const router = express.Router();
const authController = require('./auth.controller');
const accountController = require('./account.controller');
const validate = require('../../middleware/validate.middleware');
const { 
    loginSchema, 
    sendOTPSchema, 
    verifyOTPSchema, 
    setPasswordSchema, 
    setMpinSchema,
    forgotPasswordSchema, 
    resetPasswordSchema,
    resetMpinSchema
} = require('../../validators/auth.validator');
const { authMiddleware } = require('../../middleware/auth.middleware');
const authorize = require('../../middleware/role.middleware');
const { authLimiter, otpSendLimiter } = require('../../middleware/rateLimit.middleware');

// Apply strict rate limiters to sensitive auth routes
router.post('/login',        authLimiter, validate(loginSchema), authController.login);
router.post('/check-status', authLimiter, authController.checkStatus);
router.post('/send-otp',     otpSendLimiter, validate(sendOTPSchema), authController.sendOTP);
router.post('/verify-otp',   authLimiter, validate(verifyOTPSchema), authController.verifyOTP);

// MPIN / Password reset
router.post('/forgot-password', otpSendLimiter, validate(forgotPasswordSchema), authController.forgotPassword);
router.post('/forgot-mpin',     otpSendLimiter, validate(forgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password',  authLimiter, validate(resetPasswordSchema), authController.resetPassword);
router.post('/reset-mpin',      authLimiter, validate(resetMpinSchema), authController.resetPassword);

// Authenticated routes (Set MPIN / Password)
router.post('/logout',       authMiddleware, authController.logout);
router.post('/set-password',  authMiddleware, authorize.blockImpersonated, validate(setPasswordSchema), authController.setPassword);
router.patch('/set-password', authMiddleware, authorize.blockImpersonated, validate(setPasswordSchema), authController.setPassword);
router.post('/set-mpin',      authMiddleware, authorize.blockImpersonated, validate(setMpinSchema), authController.setPassword);
router.patch('/set-mpin',     authMiddleware, authorize.blockImpersonated, validate(setMpinSchema), authController.setPassword);
router.get('/me',            authMiddleware, authController.getMe);
router.delete('/account',    authLimiter, authMiddleware, authorize.blockImpersonated, authorize('CUSTOMER', 'WORKER', 'SHOP'), accountController.deleteMyAccount);

module.exports = router;

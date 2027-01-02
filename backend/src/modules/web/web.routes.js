const express = require('express');
const helmet = require('helmet');
const { authLimiter } = require('../../middleware/rateLimit.middleware');
const web = require('./web.controller');

const router = express.Router();

const headers = helmet();

router.get('/privacy-policy', headers, web.privacyPolicy);
router.get('/delete-account', headers, web.deleteAccountPage);
router.post('/delete-account', headers, authLimiter, express.urlencoded({ extended: false, limit: '5kb' }), web.deleteAccount);

module.exports = router;

const express = require('express');
const rateLimit = require('express-rate-limit');
const Joi = require('joi');
const validate = require('../../middleware/validate.middleware');
const { report } = require('./appCrash.controller');

const router = express.Router();

// One broken phone must not flood the list
const crashLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false, default: false },
    message: { status: 'error', message: 'Too many reports. Please try again later.' }
});

const short = Joi.string().max(80).allow('', null);
const crashSchema = Joi.object({
    message: Joi.string().max(2000).required(),
    stack: Joi.string().max(20000).allow('', null),
    screen: short,
    os: Joi.string().valid('android', 'ios').required(),
    osVersion: short,
    device: short,
    appVersion: short,
    role: Joi.string().valid('CUSTOMER', 'WORKER', 'SHOP').allow(null),
    fatal: Joi.boolean().default(true)
});

router.post('/crash', crashLimiter, validate(crashSchema), report);

module.exports = router;

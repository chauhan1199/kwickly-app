const Joi = require('joi');
const logger = require('../helpers/logger.helper');
const { errorResponse } = require('../helpers/response.helper');

const version = Joi.string().trim().pattern(/^\d{1,4}(\.\d{1,4}){1,2}$/).allow('')
    .messages({ 'string.pattern.base': 'Write the version like 1.9.26' });

const updateSettingsSchema = Joi.object({
    feeAmount: Joi.number().min(0),
    feeType: Joi.string().valid('flat', 'percent', 'percentage', 'tiered'),
    feeMinAmount: Joi.number().min(0),
    feeThreshold: Joi.number().min(0),
    feePercentage: Joi.number().min(0).max(100),
    gstPercentage: Joi.number().min(0).max(100),
    qrExpiry: Joi.number().min(5),
    cashEnabled: Joi.boolean(),
    walletMinimum: Joi.number().min(0),
    topupPresets: Joi.string().regex(/^(\d+\s*,\s*)*\d+$/).allow(''), // comma separated numbers
    freeTrialDays: Joi.number().min(0).max(365),
    trialDays: Joi.number().min(0),
    maxRadius: Joi.number().min(1).max(100),
    expansionIntervalMinutes: Joi.number().min(1).max(60),
    radiusRound1Wait: Joi.number().min(1),
    radiusRound2Wait: Joi.number().min(1),
    otpValidity: Joi.number().min(1),
    otpMaxAttempts: Joi.number().min(1),
    otpResendCooldown: Joi.number().min(10),
    referralEnabled: Joi.boolean(),
    referralServices: Joi.number().integer().min(1).max(10),
    referralMaxOff: Joi.number().min(1).max(5000),
    appLink: Joi.string().trim().uri({ scheme: ['http', 'https'] }).allow(''),
    latestVersion: version,
    minVersion: version,
    updateMessage: Joi.string().trim().max(200).allow(''),
    iosLink: Joi.string().trim().uri({ scheme: ['http', 'https', 'itms-apps'] }).allow(''),
    maintenanceMode: Joi.boolean(),
    maintenanceMsg: Joi.string().allow(''),
    appName: Joi.string().min(1).max(50),
    supportPhone: Joi.string().trim().pattern(/^\+?\d[\d\s-]{2,17}$/).allow('')
        .messages({ 'string.pattern.base': 'Please enter a valid phone number' }),
    supportEmail: Joi.string().trim().email({ tlds: { allow: false } }).allow(''),
    logoUrl: Joi.string().uri({ scheme: ['http', 'https'] }).allow(''),
    iconUrl: Joi.string().uri({ scheme: ['http', 'https'] }).allow(''),
    monthlyPlan: Joi.number().min(0),
    semiPlan: Joi.number().min(0),
    annualPlan: Joi.number().min(0),
    subscriptionPlans: Joi.array().items(
        Joi.object({
            id: Joi.string().allow(''),
            label: Joi.string().allow(''),
            name: Joi.string().allow(''),
            price: Joi.number().min(0),
            durationDays: Joi.number().min(0),
            features: Joi.array().items(Joi.string()).default([]),
            isActive: Joi.boolean().default(true),
            targetRole: Joi.string().valid('WORKER', 'SHOP').default('WORKER')
        }).unknown(true)
    ),
    termsOfService: Joi.string().allow(''),
    privacyPolicy: Joi.string().allow('')
}).min(1).unknown(true); // allow future keys without breaking validation


const validateUpdateSettings = (req, res, next) => {
    const { error } = updateSettingsSchema.validate(req.body);
    if (error) {
        logger.error('Settings validation failed:', error.details);
        return errorResponse(res, error.details[0].message, require('http-status-codes').StatusCodes.BAD_REQUEST);
    }
    next();
};

module.exports = {
    validateUpdateSettings
};

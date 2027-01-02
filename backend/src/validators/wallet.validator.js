const Joi = require('joi');

const topupSchema = Joi.object({
    amount: Joi.number().min(1).required(),
    paymentDetails: Joi.object({
        method: Joi.string().required(),
        txnId: Joi.string().allow(null, '').optional()
    }).allow(null).optional(),
    planId: Joi.string().allow(null, '').optional(),
    razorpayOrderId: Joi.string().allow(null, '').optional(),
    razorpayPaymentId: Joi.string().allow(null, '').optional(),
    razorpaySignature: Joi.string().allow(null, '').optional(),
    utrNumber: Joi.string().allow(null, '').optional(),
    upiTransactionId: Joi.string().allow(null, '').optional(),
    pendingTxnId: Joi.string().hex().length(24).allow(null, '').optional() // the intent-mode record this UTR pays
});

const withdrawSchema = Joi.object({
    amount: Joi.number().min(1).required(),
    payoutMethod: Joi.string().required()
});

const adjustSchema = Joi.object({
    userId: Joi.string().required(),
    amount: Joi.number().min(1).required(),
    type: Joi.string().valid('ADJUSTMENT').required(),
    debit: Joi.boolean().default(false),
    description: Joi.string().optional()
});

module.exports = {
    topupSchema,
    withdrawSchema,
    adjustSchema
};

const Joi = require('joi');

const createJobSchema = Joi.object({
    category: Joi.string().required(),
    subcategory: Joi.string().optional(),
    description: Joi.string().max(1000).optional(),
    budget: Joi.number().min(0).allow(null).optional(),
    media: Joi.array().items(Joi.string().uri({ scheme: ['http', 'https'] })).max(5).optional(),
    preferredDate: Joi.date().iso().optional(),
    timeSlot: Joi.string().valid('urgent', 'morning', 'afternoon', 'evening').optional(),
    location: Joi.object({
        type: Joi.string().valid('Point').default('Point'),
        coordinates: Joi.array().items(Joi.number()).length(2).required() // [longitude, latitude]
    }).required(),
    addressDetails: Joi.alternatives().try(
        Joi.string().max(500),
        Joi.object({
            city: Joi.string().allow(''),
            fullAddress: Joi.string().allow('')
        })
    ).optional(),
    city: Joi.string().optional(),
    preferredWorkerId: Joi.string().hex().length(24).allow(null, '').optional(),
    workerId: Joi.string().hex().length(24).allow(null, '').optional()
});

const rescheduleSchema = Joi.object({
    preferredDate: Joi.date().iso().required(),
    timeSlot: Joi.string().valid('urgent', 'morning', 'afternoon', 'evening').required()
});

const rescheduleResponseSchema = Joi.object({
    accept: Joi.boolean().required(),
    requestedAt: Joi.date().iso().required()
});

const photo = Joi.string().uri({ scheme: ['http', 'https'] }).max(2048).optional();
const workPhotosSchema = Joi.object({ before: photo, after: photo });

module.exports = {
    createJobSchema,
    rescheduleSchema,
    rescheduleResponseSchema,
    workPhotosSchema
};

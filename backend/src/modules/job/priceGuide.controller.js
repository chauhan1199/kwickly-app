const { StatusCodes } = require('http-status-codes');
const Job = require('./job.model');
const catchAsync = require('../../helpers/async.helper');
const { successResponse, errorResponse } = require('../../helpers/response.helper');
const { EARTH_RADIUS_KM } = require('../../helpers/geo.helper');

const NEAR_KM = 25;
const DAYS = 180;
const MIN_JOBS = 5;   // fewer paid jobs than this say nothing about the usual price
const MIN_PEOPLE = 3; // different workers and customers, so that two people cannot set the price shown to all

const at = (sorted, part) => {
    const i = (sorted.length - 1) * part;
    const low = Math.floor(i);
    return sorted[low] + ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * (i - low);
};

/** The usual price, from paid jobs: the middle half of them, rounded to ₹10. Null when there are too few. */
const usualPrice = (jobs) => {
    const people = (field) => new Set(jobs.map((j) => String(j[field]))).size;
    if (jobs.length < MIN_JOBS || people('workerId') < MIN_PEOPLE || people('customerId') < MIN_PEOPLE) return null;
    const prices = jobs.map((j) => j.payment.workerPayout).sort((a, b) => a - b);
    return { low: Math.floor(at(prices, 0.25) / 10) * 10, high: Math.ceil(at(prices, 0.75) / 10) * 10, jobs: jobs.length };
};

// ─── GET /api/v1/jobs/price-guide?category=&subcategory=&lat=&lng= ───────────
exports.getPriceGuide = catchAsync(async (req, res) => {
    const { category, subcategory } = req.query;
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const valid = typeof category === 'string' && category && typeof subcategory === 'string' && subcategory
        && req.query.lat && req.query.lng && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    if (!valid) return errorResponse(res, 'Service and location are required', StatusCodes.BAD_REQUEST);

    const jobs = await Job.find({
        category,
        subcategory,
        status: { $in: ['PAID', 'CLOSED'] },
        'payment.workerPayout': { $gt: 0 },
        createdAt: { $gte: new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000) },
        location: { $geoWithin: { $centerSphere: [[lng, lat], NEAR_KM / EARTH_RADIUS_KM] } }
    }).sort('-createdAt').limit(200).select('payment.workerPayout workerId customerId').lean();

    return successResponse(res, usualPrice(jobs), 'Price guide fetched');
});

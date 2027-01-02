const crypto = require('crypto');
const { StatusCodes } = require('http-status-codes');
const AppCrash = require('./appCrash.model');
const catchAsync = require('../../helpers/async.helper');
const { successResponse, errorResponse } = require('../../helpers/response.helper');
const { delCache } = require('../../helpers/redis.helper');

const MAX_KINDS = 1000; // anyone can call the report route, so the list cannot grow without end

// Phone numbers, OTPs, ids, e-mails and tokens have no place in a crash report
const withoutPersonal = (text) => String(text || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\b[a-f\d]{24}\b/gi, '[id]')
    .replace(/(?<![\d.:])\+?\d[\d\s-]{8,14}\d(?![\d.:])/g, '[number]');

// ─── POST /api/v1/app/crash (no login: the app can also crash before it) ─────
exports.report = catchAsync(async (req, res) => {
    const { screen, os, fatal, role, device, osVersion, appVersion } = req.body;
    const message = withoutPersonal(req.body.message).slice(0, 500);
    const key = crypto.createHash('sha1')
        .update([os, screen, message.replace(/\d+/g, '#')].join('|'))
        .digest('hex');

    const now = new Date();
    const last = { stack: withoutPersonal(req.body.stack).slice(0, 4000), role, device, osVersion, appVersion, fatal, lastAt: now, resolved: false };
    const known = await AppCrash.updateOne({ key }, { $set: last, $inc: { count: 1 } });
    if (!known.matchedCount && (await AppCrash.estimatedDocumentCount()) < MAX_KINDS) {
        await AppCrash.updateOne(
            { key },
            { $set: last, $inc: { count: 1 }, $setOnInsert: { message, screen, os, firstAt: now } },
            { upsert: true }
        );
    }
    return successResponse(res, null, 'Report received', StatusCodes.ACCEPTED);
});

// ─── GET /api/v1/admin/crashes ───────────────────────────────────────────────
exports.list = catchAsync(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));
    const [crashes, total] = await Promise.all([
        AppCrash.find().sort({ resolved: 1, lastAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
        AppCrash.countDocuments()
    ]);
    return successResponse(res, { crashes, total }, 'App crashes fetched');
});

// ─── PATCH /api/v1/admin/crashes/:id ─────────────────────────────────────────
exports.setResolved = catchAsync(async (req, res) => {
    const crash = await AppCrash.findByIdAndUpdate(req.params.id, { resolved: req.body.resolved === true }, { returnDocument: 'after' }).lean();
    if (!crash) return errorResponse(res, 'This crash report is no longer here.', StatusCodes.NOT_FOUND);
    await delCache('admin_badge_counts'); // the number in the admin menu
    return successResponse(res, crash, 'Saved');
});

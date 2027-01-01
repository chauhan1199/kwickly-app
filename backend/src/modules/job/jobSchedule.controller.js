const { StatusCodes } = require('http-status-codes');
const Job = require('./job.model');
const Quote = require('../quote/quote.model');
const catchAsync = require('../../helpers/async.helper');
const { successResponse, errorResponse } = require('../../helpers/response.helper');
const { emitToRoom, emitToAll } = require('../../helpers/socket.helper');
const { notifyUser } = require('../../helpers/notifyUser.helper');
const { validateMediaUrl } = require('../../helpers/uploadValidation.helper');
const { HOUR, indiaDayStart, slotTimes, jobTimeText } = require('../../helpers/jobTime.helper');

const MAX_DAYS_AHEAD = 30;

/** Why this day and slot cannot be booked, or null */
const timeProblem = (date, timeSlot) => {
    const today = indiaDayStart(Date.now()).getTime();
    const day = indiaDayStart(date).getTime();
    if (day < today || (slotTimes(date, timeSlot)?.end ?? Infinity) <= Date.now()) return 'This time has already passed. Please choose a later one.';
    if (day > today + MAX_DAYS_AHEAD * 24 * HOUR) return `Please choose a day within the next ${MAX_DAYS_AHEAD} days.`;
    return null;
};

const other = (role) => (role === 'WORKER' ? 'CUSTOMER' : 'WORKER');
const personOf = (job, role) => (role === 'WORKER' ? job.workerId : job.customerId);

/** Both open screens reload the job; the other side also gets a notification */
const tell = (job, role, title, message) => {
    for (const r of ['CUSTOMER', 'WORKER']) {
        if (personOf(job, r)) emitToRoom(`${r.toLowerCase()}_${personOf(job, r)}`, 'JOB_STATUS_CHANGED', { jobId: job._id, status: job.status });
    }
    emitToAll('DASHBOARD_UPDATE', { type: 'JOB_STATUS_CHANGED', jobId: job._id, status: job.status });
    notifyUser({
        userId: personOf(job, role),
        title,
        message,
        action: 'JOB_UPDATED',
        entityType: 'JOB',
        entityId: job._id,
        targetRole: role
    });
};

const shown = (job) => ({ _id: job._id, status: job.status, preferredDate: job.preferredDate, timeSlot: job.timeSlot, reschedule: job.reschedule });

// ─── POST /api/v1/jobs/:id/reschedule (Customer, Worker) ─────────────────────
// Before a worker is hired the customer simply changes the time. Once hired, the time is an
// agreement: either side asks, and it changes only when the other side accepts.
exports.requestReschedule = catchAsync(async (req, res) => {
    const { preferredDate, timeSlot } = req.body;
    const role = req.user.role;
    const mine = role === 'WORKER' ? { workerId: req.user._id } : { customerId: req.user._id };

    const job = await Job.findOne({ _id: req.params.id, ...mine }).select('status preferredDate timeSlot').lean();
    if (!job) return errorResponse(res, 'Job not found', StatusCodes.NOT_FOUND);

    const problem = timeProblem(preferredDate, timeSlot);
    if (problem) return errorResponse(res, problem, StatusCodes.BAD_REQUEST);
    if (job.timeSlot === timeSlot && job.preferredDate && +indiaDayStart(job.preferredDate) === +indiaDayStart(preferredDate)) {
        return errorResponse(res, 'The job is already booked for this time.', StatusCodes.BAD_REQUEST);
    }

    const open = ['BROADCASTING', 'QUOTES_RECEIVED'];
    if (role === 'CUSTOMER' && open.includes(job.status)) {
        const changed = await Job.findOneAndUpdate(
            { _id: job._id, status: { $in: open } },
            { $set: { preferredDate, timeSlot }, $unset: { reminderSentAt: 1 } },
            { returnDocument: 'after' }
        ).lean();
        if (!changed) return errorResponse(res, 'This job has just changed. Please open it again.', StatusCodes.CONFLICT);

        // Workers who already sent a price must know: they may want to withdraw it
        const workerIds = await Quote.distinct('workerId', { jobId: job._id, status: 'PENDING' });
        for (const workerId of workerIds) {
            tell({ ...changed, workerId }, 'WORKER', 'Job Time Changed',
                `The customer moved the ${changed.category} job you quoted on to ${jobTimeText(preferredDate, timeSlot)}.`);
        }
        return successResponse(res, shown(changed), 'Job time changed');
    }

    if (job.status !== 'ALLOCATED') {
        return errorResponse(res, 'The time can only be changed before the worker starts travelling.', StatusCodes.BAD_REQUEST);
    }
    const asked = await Job.findOneAndUpdate(
        { _id: job._id, ...mine, status: 'ALLOCATED' },
        { $set: { reschedule: { requestedBy: role, preferredDate, timeSlot, requestedAt: new Date() } } },
        { returnDocument: 'after' }
    ).lean();
    if (!asked) return errorResponse(res, 'This job has just changed. Please open it again.', StatusCodes.CONFLICT);

    tell(asked, other(role), 'New Time Requested',
        `${role === 'WORKER' ? 'Your worker' : 'The customer'} asks to move the ${asked.category} job to ${jobTimeText(preferredDate, timeSlot)}. Open the job to accept or decline.`);
    return successResponse(res, shown(asked), 'New time requested');
});

// ─── POST /api/v1/jobs/:id/reschedule/respond (Customer, Worker) ─────────────
// The other side accepts or declines; the side that asked can only take its request back.
exports.respondReschedule = catchAsync(async (req, res) => {
    const { accept, requestedAt } = req.body;
    const role = req.user.role;
    const mine = role === 'WORKER' ? { workerId: req.user._id } : { customerId: req.user._id };

    const job = await Job.findOne({ _id: req.params.id, ...mine }).select('status reschedule').lean();
    if (!job) return errorResponse(res, 'Job not found', StatusCodes.NOT_FOUND);
    const asked = job.reschedule;
    // requestedAt: the answer is for the time shown on the screen, not for one asked a moment later
    if (job.status !== 'ALLOCATED' || !asked?.requestedAt || +asked.requestedAt !== +requestedAt) {
        return errorResponse(res, 'This request is no longer open. Please open the job again.', StatusCodes.CONFLICT);
    }
    const isOwn = asked.requestedBy === role;
    if (accept && isOwn) return errorResponse(res, 'The other person has to accept the new time.', StatusCodes.FORBIDDEN);
    const problem = accept && timeProblem(asked.preferredDate, asked.timeSlot);
    if (problem) return errorResponse(res, problem, StatusCodes.BAD_REQUEST);

    const done = await Job.findOneAndUpdate(
        { _id: job._id, ...mine, status: 'ALLOCATED', 'reschedule.requestedAt': asked.requestedAt },
        accept
            ? { $set: { preferredDate: asked.preferredDate, timeSlot: asked.timeSlot }, $unset: { reschedule: 1, reminderSentAt: 1 } }
            : { $unset: { reschedule: 1 } },
        { returnDocument: 'after' }
    ).lean();
    if (!done) return errorResponse(res, 'This job has just changed. Please open it again.', StatusCodes.CONFLICT);

    const when = jobTimeText(asked.preferredDate, asked.timeSlot);
    const now = done.timeSlot ? ` It stays on ${jobTimeText(done.preferredDate || done.createdAt, done.timeSlot)}.` : '';
    if (accept) tell(done, other(role), 'New Time Accepted', `Your ${done.category} job is now booked for ${when}.`);
    else if (isOwn) tell(done, other(role), 'Time Request Withdrawn', `The request to move the ${done.category} job was taken back.${now}`);
    else tell(done, other(role), 'New Time Declined', `The ${done.category} job could not be moved to ${when}.${now}`);
    return successResponse(res, shown(done), accept ? 'New time accepted' : 'Request closed');
});

// ─── PATCH /api/v1/jobs/:id/work-photos (Worker) ─────────────────────────────
// Saved as soon as they are taken, so they are not lost when the app closes during the work
exports.saveWorkPhotos = catchAsync(async (req, res) => {
    const set = {};
    for (const slot of ['before', 'after']) {
        if (!req.body[slot]) continue;
        const { url } = validateMediaUrl(req.body[slot]);
        if (!url) return errorResponse(res, 'Invalid photo', StatusCodes.BAD_REQUEST);
        set[`workPhotos.${slot}`] = url;
    }
    if (Object.keys(set).length === 0) return errorResponse(res, 'No photo provided', StatusCodes.BAD_REQUEST);

    const job = await Job.findOneAndUpdate(
        { _id: req.params.id, workerId: req.user._id, status: 'IN_PROGRESS' },
        { $set: set },
        { returnDocument: 'after' }
    ).select('status workPhotos customerId').lean();
    if (!job) return errorResponse(res, 'Work photos can only be added while the job is in progress.', StatusCodes.BAD_REQUEST);

    emitToRoom(`customer_${job.customerId}`, 'JOB_STATUS_CHANGED', { jobId: job._id, status: job.status });
    return successResponse(res, job.workPhotos, 'Photo saved');
});

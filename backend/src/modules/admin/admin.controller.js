const { StatusCodes } = require('http-status-codes');
const mongoose = require('mongoose');
const Customer   = require('../customer/customer.model');
const Job        = require('../job/job.model');
const WalletTxn  = require('../wallet/wallet.model');
const Payout     = require('../payout/payout.model');
const Dispute    = require('../dispute/dispute.model');
const Suggestion = require('../suggestion/suggestion.model');
const Shop       = require('../shop/shop.model');
const AppCrash   = require('../appCrash/appCrash.model');
const Product    = require('../product/product.model');
const ShopOrder  = require('../shoporder/shoporder.model');
const Notification = require('../notification/notification.model');
const { AdminWallet, AdminWalletTxn } = require('../adminWallet/adminWallet.model');
const catchAsync = require('../../helpers/async.helper');
const { ADMIN, AUTH } = require('../../constants/messages');
const { successResponse, errorResponse } = require('../../helpers/response.helper');
const { uploadImage, cleanupImage } = require('../../services/cloudinary.service');
const { getCache, setCache, delCache, fetchWithCache } = require('../../helpers/redis.helper');
const { triggerDashboardUpdate, getIO, emitToAll, emitToRoom } = require('../../helpers/socket.helper');
const bcrypt = require('bcryptjs');
const logger = require('../../helpers/logger.helper');

const crypto = require('crypto');
const { logAdminActivity } = require('../../helpers/adminActivity.helper');
const { supportsTransactions } = require('../../helpers/transaction.helper');
const { BADGE_COUNTS_TTL, DASHBOARD_STATS_TTL } = require('../../constants/business');

// Helper: escape user input to prevent ReDoS in regex queries
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ─── Dashboard Stats ──────────────────────────────────────────────────────────
exports.getBadgeCounts = catchAsync(async (req, res) => {
    const cacheKey = 'admin_badge_counts';
    const cached = await getCache(cacheKey);
    if (cached) return successResponse(res, cached, 'Badges fetched');

    const [kyc, payouts, ticketDisputes, jobDisputes, suggestions, shopKyc, crashes] = await Promise.all([
        Customer.countDocuments({ role: 'WORKER', 'kyc.status': 'PENDING' }),
        Payout.countDocuments({ status: 'PENDING' }),
        Dispute.countDocuments({ status: 'OPEN' }),
        // Worker-reported part-payment disputes live on the job itself (status DISPUTED)
        Job.countDocuments({ status: 'DISPUTED' }),
        Suggestion.countDocuments({ status: 'PENDING' }),
        Shop.countDocuments({ 'kyc.status': 'PENDING' }),
        AppCrash.countDocuments({ resolved: false })
    ]);

    const disputes = ticketDisputes + jobDisputes;
    const data = { kyc, payouts, disputes, jobDisputes, suggestions, shopKyc, crashes };
    await setCache(cacheKey, data, BADGE_COUNTS_TTL); // 1 min TTL for real-time feel
    return successResponse(res, data, 'Badges fetched');
});

exports.getStats = catchAsync(async (req, res) => {
    const range = req.query.range || 'week';
    const cacheKey = `admin_dashboard_stats_${range}`;

    const computeStats = async () => {
        const rangeStart = () => {
            const d = new Date();
            if (range === 'today') { d.setHours(0,0,0,0); }
            else if (range === 'week') { d.setDate(d.getDate() - 6); d.setHours(0,0,0,0); }
            else if (range === 'month') { d.setMonth(d.getMonth() - 1); d.setHours(0,0,0,0); }
            else if (range === 'quarter') { d.setMonth(d.getMonth() - 3); d.setHours(0,0,0,0); }
            else if (range === 'year') { d.setFullYear(d.getFullYear() - 1); d.setHours(0,0,0,0); }
            else { d.setFullYear(2000); }
            return d;
        };

        const matchDate = rangeStart();

        // Platform revenue = what the platform keeps (fee + GST) on settled money only.
        const JOB_PLATFORM_CUT = { $add: [{ $ifNull: ['$payment.platformFee', 0] }, { $ifNull: ['$payment.gst', { $ifNull: ['$payment.gstAmount', 0] }] }] };
        const ORDER_PLATFORM_CUT = { $add: [{ $ifNull: ['$platformFee', 0] }, { $ifNull: ['$gstAmount', 0] }] };
        const paidOrderMatch = (from) => ({
            createdAt: { $gte: from },
            status: { $ne: 'CANCELLED' },
            'payment.status': { $ne: 'REFUNDED' },
            $or: [{ status: 'DELIVERED' }, { 'payment.status': 'PAID' }]
        });

        // Chart buckets follow the selected range: daily for today/week/month, monthly otherwise
        // ('all' shows the last 12 months).
        const monthly = ['quarter', 'year', 'all'].includes(range);
        const now = new Date();
        let chartStart;
        if (range === 'all') { chartStart = new Date(now.getFullYear(), now.getMonth() - 11, 1); }
        else if (monthly) { chartStart = new Date(matchDate.getFullYear(), matchDate.getMonth(), 1); }
        else { chartStart = new Date(matchDate); }
        const buckets = [];
        for (const d = new Date(chartStart); d <= now; monthly ? d.setMonth(d.getMonth() + 1) : d.setDate(d.getDate() + 1)) {
            buckets.push(new Date(d));
        }
        const pad = (n) => String(n).padStart(2, '0');
        const bucketKey = (d) => monthly ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}` : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const groupId = { $dateToString: { format: monthly ? '%Y-%m' : '%Y-%m-%d', date: '$createdAt', timezone } };

        const [
            totalCustomers,
            totalWorkers,
            totalShops,
            activeJobsCount,
            revenueData,
            jobPlatformData,
            orderPlatformData,
            chartJobsRaw,
            chartOrdersRaw,
            recentJobs,
            topWorkersRaw
        ] = await Promise.all([
            Customer.countDocuments({ role: 'CUSTOMER' }),
            Customer.countDocuments({ role: 'WORKER' }),
            Shop.countDocuments(),
            Job.countDocuments({ status: { $in: ['BROADCASTING', 'QUOTES_RECEIVED', 'ALLOCATED', 'ARRIVING', 'IN_PROGRESS', 'DISPUTED'] } }),
            // Gross booked value (customer payable on all non-cancelled jobs) — kept as totalRevenue for compatibility
            Job.aggregate([
                { $match: { createdAt: { $gte: matchDate }, status: { $ne: 'CANCELLED' } } },
                { $group: { _id: null, total: { $sum: '$payment.amount' } } }
            ]),
            Job.aggregate([
                { $match: { createdAt: { $gte: matchDate }, 'payment.status': 'PAID' } },
                { $group: { _id: null, total: { $sum: JOB_PLATFORM_CUT } } }
            ]),
            ShopOrder.aggregate([
                { $match: paidOrderMatch(matchDate) },
                { $group: { _id: null, total: { $sum: ORDER_PLATFORM_CUT } } }
            ]),
            Job.aggregate([
                { $match: { createdAt: { $gte: chartStart } } },
                { $group: {
                    _id: groupId,
                    jobs: { $sum: { $cond: [{ $ne: ['$status', 'CANCELLED'] }, 1, 0] } },
                    revenue: { $sum: { $cond: [{ $eq: ['$payment.status', 'PAID'] }, JOB_PLATFORM_CUT, 0] } }
                }}
            ]),
            ShopOrder.aggregate([
                { $match: paidOrderMatch(chartStart) },
                { $group: { _id: groupId, revenue: { $sum: ORDER_PLATFORM_CUT } } }
            ]),
            Job.find()
                .select('category status customerId createdAt')
                .populate('customerId', 'name')
                .sort('-createdAt')
                .limit(10)
                .lean(),
            Job.aggregate([
                { $match: { status: { $in: ['COMPLETED', 'PAID', 'CLOSED'] }, workerId: { $ne: null } } },
                { $group: { _id: '$workerId', totalJobs: { $sum: 1 }, totalEarnings: { $sum: '$payment.workerPayout' }, jobCategory: { $first: '$category' } } },
                { $sort: { totalJobs: -1 } },
                { $limit: 5 },
                { $lookup: { from: 'customers', localField: '_id', foreignField: '_id', as: 'worker' } },
                { $unwind: '$worker' }
            ])
        ]);

        const totalRevenue = revenueData[0]?.total || 0;
        const jobPlatformRevenue = jobPlatformData[0]?.total || 0;
        const shopPlatformRevenue = orderPlatformData[0]?.total || 0;
        const platformRevenue = jobPlatformRevenue + shopPlatformRevenue;

        const chartData = buckets.map(date => {
            const key = bucketKey(date);
            const jobRec = chartJobsRaw.find(r => r._id === key);
            const orderRec = chartOrdersRaw.find(r => r._id === key);
            const day = monthly
                ? date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
                : buckets.length <= 7 ? date.toLocaleDateString('en-US', { weekday: 'short' }) : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            return { day, date: key, jobs: jobRec?.jobs || 0, revenue: (jobRec?.revenue || 0) + (orderRec?.revenue || 0) };
        });
        const chartRangeLabel = range === 'all' ? 'Last 12 months' : null;

        const activities = recentJobs.map(job => ({
            color: ['COMPLETED', 'PAID', 'CLOSED'].includes(job.status) ? 'green' : job.status === 'CANCELLED' ? 'red' : 'blue',
            text: `Job #${job._id.toString().slice(-6)} — ${job.category} [${job.status}]${job.customerId?.name ? ' by ' + job.customerId.name : ''}`,
            time: job.createdAt
        }));

        const topWorkers = topWorkersRaw.map(row => ({
            name:     row.worker.name || 'Unknown',
            category: row.worker.services?.[0]?.categoryName || row.jobCategory || 'Service',
            jobs:     row.totalJobs,
            rating:   row.worker.rating?.average?.toFixed(1) || '0.0',
            earned:   `₹${(row.totalEarnings || 0).toFixed(0)}`,
            status:   row.worker.isOnline ? 'online' : 'offline'
        }));

        return {
            totalCustomers, totalWorkers, totalShops,
            activeJobs: activeJobsCount, totalRevenue, grossValue: totalRevenue,
            platformRevenue, jobPlatformRevenue, shopPlatformRevenue,
            connectedClients: 0, activities, topWorkers, chartData, chartRangeLabel
        };
    };

    let statsData = await fetchWithCache(cacheKey, DASHBOARD_STATS_TTL, computeStats);
    // Fallback for test mocks where fetchWithCache is stubbed with jest.fn()
    if (!statsData) statsData = await computeStats();

    let connectedClients = 0;
    try {
        const io = getIO();
        connectedClients = io?.engine?.clientsCount || 0;
    } catch (e) { /* Socket not ready */ }

    return successResponse(res, { ...statsData, connectedClients }, ADMIN.STATS_FETCHED);
});

// ─── User Management ──────────────────────────────────────────────────────────
exports.getCustomers = catchAsync(async (req, res) => {
    const { page = 1, limit = 20, search } = req.query;
    const query = { role: 'CUSTOMER' };
    if (search) { const safeSearch = escapeRegex(search); query.$or = [{ name: { $regex: safeSearch, $options: 'i' } }, { phone: { $regex: safeSearch, $options: 'i' } }]; }

    const total = await Customer.countDocuments(query);
    const customers = await Customer.find(query)
        .select('-password')
        .sort('-createdAt')
        .limit(Number(limit))
        .skip((Number(page) - 1) * Number(limit))
        .lean();

    // Platform-wide aggregates (independent of the current page/search) for admin KPI cards
    const [activeTotal, inactiveTotal] = await Promise.all([
        Customer.countDocuments({ role: 'CUSTOMER', isVerified: true }),
        Customer.countDocuments({ role: 'CUSTOMER', isVerified: { $ne: true } })
    ]);

    return successResponse(res, { customers, total, page: Number(page), totalPages: Math.ceil(total / limit), stats: { active: activeTotal, inactive: inactiveTotal } }, ADMIN.CUSTOMERS_FETCHED);
});

exports.getWorkers = catchAsync(async (req, res) => {
    const { page = 1, limit = 20, search, kycStatus } = req.query;
    const query = { role: 'WORKER' };
    if (search) { const safeSearch = escapeRegex(search); query.$or = [{ name: { $regex: safeSearch, $options: 'i' } }, { phone: { $regex: safeSearch, $options: 'i' } }]; }
    if (kycStatus) query['kyc.status'] = kycStatus.toUpperCase();

    const total = await Customer.countDocuments(query);
    const workers = await Customer.find(query)
        .select('-password')
        .sort('-createdAt')
        .limit(Number(limit))
        .skip((Number(page) - 1) * Number(limit))
        .lean();

    // Platform-wide aggregates (independent of the current page/search) for admin KPI cards
    const [activeTotal, kycPendingTotal, onlineTotal] = await Promise.all([
        Customer.countDocuments({ role: 'WORKER', isVerified: true }),
        Customer.countDocuments({ role: 'WORKER', 'kyc.status': 'PENDING' }),
        Customer.countDocuments({ role: 'WORKER', isOnline: true })
    ]);

    return successResponse(res, { workers, total, page: Number(page), totalPages: Math.ceil(total / limit), stats: { active: activeTotal, kycPending: kycPendingTotal, online: onlineTotal } }, ADMIN.WORKERS_FETCHED);
});

// Max page size enforced across all admin list endpoints
const MAX_PAGE_SIZE = 50;
const clampLimit = (raw, fallback = 20) => {
    const n = Number(raw) || fallback;
    return Math.min(Math.max(1, Math.floor(n)), MAX_PAGE_SIZE);
};

exports.getPendingKYC = catchAsync(async (req, res) => {
    const { page = 1, limit = 20, search, kycType } = req.query;
    const pageNum = Math.max(1, Number(page) || 1);
    const pageSize = clampLimit(limit, 20);

    const workerQuery = { role: 'WORKER', 'kyc.status': 'PENDING' };
    const shopQuery = { 'kyc.status': 'PENDING' };
    if (search) {
        const safeSearch = escapeRegex(search);
        workerQuery.$or = [{ name: { $regex: safeSearch, $options: 'i' } }, { phone: { $regex: safeSearch, $options: 'i' } }];
        shopQuery.$or = [{ name: { $regex: safeSearch, $options: 'i' } }, { phone: { $regex: safeSearch, $options: 'i' } }];
    }

    // Union pagination: the merged worker+shop queue is sorted by createdAt, so
    // fetch one page from each source and merge+slice to the requested page.
    const [workerTotal, shopTotal] = await Promise.all([
        Customer.countDocuments(workerQuery),
        Shop.countDocuments(shopQuery)
    ]);

    // Fetch enough rows from each source to cover the requested page window
    const fetchLimit = pageNum * pageSize;
    let [workers, shops] = await Promise.all([
        kycType === 'SHOP' ? Promise.resolve([]) : Customer.find(workerQuery)
            .select('-password')
            .sort('createdAt')
            .limit(fetchLimit)
            .lean(),
        kycType === 'WORKER' ? Promise.resolve([]) : Shop.find(shopQuery)
            .populate('ownerId', 'name phone')
            .sort('createdAt')
            .limit(fetchLimit)
            .lean()
    ]);

    const items = [
        ...(workers || []).filter(Boolean).map(w => ({ ...w, _id: w._id?.toString() || w._id, kycType: 'WORKER' })),
        ...(shops || []).filter(Boolean).map(s => ({ ...s, _id: s._id?.toString() || s._id, kycType: 'SHOP', name: s.name, phone: s.ownerId?.phone }))
    ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    const total = kycType === 'SHOP' ? shopTotal : kycType === 'WORKER' ? workerTotal : workerTotal + shopTotal;
    const paged = items.slice((pageNum - 1) * pageSize, pageNum * pageSize);

    return successResponse(res, {
        items: paged,
        total,
        page: pageNum,
        totalPages: Math.ceil(total / pageSize),
        stats: { workers: workerTotal, shops: shopTotal }
    }, ADMIN.WORKERS_FETCHED);
});

exports.updateKYC = catchAsync(async (req, res) => {
    const { id } = req.params;
    const { status, reason } = req.body;

    const worker = await Customer.findById(id);
    if (!worker || worker.role !== 'WORKER') return errorResponse(res, AUTH.USER_NOT_FOUND, StatusCodes.NOT_FOUND);

    if (status === 'APPROVED' && (!worker.kyc?.documents || worker.kyc.documents.length === 0)) {
        return errorResponse(res, 'Cannot approve KYC. No documents uploaded.', StatusCodes.BAD_REQUEST);
    }

    if (!worker.kyc) worker.kyc = { status: 'PENDING', documents: [] };
    worker.kyc.status = status;
    if (status === 'REJECTED') worker.kyc.rejectReason = (reason || '').trim() || null;
    if (status === 'APPROVED') worker.isVerified = true;
    await worker.save();

    await delCache('admin_workers_list');
    await delCache('admin_dashboard_stats');
    await delCache('admin_badge_counts');
    await delCache(`session:${worker._id}`);
    triggerDashboardUpdate();

    logAdminActivity('KYC', 'KYC', id, `KYC ${status}`, `KYC for worker "${worker.name}" was ${status.toLowerCase()}${reason ? ` (${reason})` : ''}`, req.user?._id);

    const title = `KYC ${status.toLowerCase()}`;
    const message = status === 'APPROVED'
        ? `Your KYC has been approved. You can now accept jobs.`
        : `Your KYC has been rejected.${(reason || '').trim() ? ` Reason: ${reason.trim()}` : ''} Please resubmit your documents.`;

    try {
        const notification = await Notification.create({
            userId: worker._id,
            title,
            message,
            type: 'DIRECT',
            action: 'KYC',
            entityType: 'WORKER',
            entityId: worker._id,
            performedBy: req.user?._id,
            targetRole: 'WORKER'
        });
        try {
            const io = getIO();
            if (io) {
                io.to(`worker_${worker._id}`).emit('NEW_NOTIFICATION', notification);
            }
        } catch (_) {}
    } catch (_) {}

    return successResponse(res, worker, ADMIN.KYC_UPDATED);
});

exports.extendWorkerSubscription = catchAsync(async (req, res) => {
    const { id } = req.params;
    const { days } = req.body;

    if (!days || days <= 0) return errorResponse(res, 'Please provide a valid number of days', StatusCodes.BAD_REQUEST);

    let target = await Customer.findById(id);
    let isShop = false;
    if (target && target.role !== 'WORKER') target = null; // Customer ids are not valid targets
    if (!target) {
        target = await Shop.findById(id);
        if (target) isShop = true;
    }

    if (!target) {
        return errorResponse(res, 'Worker or Shop not found', StatusCodes.NOT_FOUND);
    }

    const now = new Date();
    target.subscription = target.subscription || {};
    const currentExpiry = target.subscription?.expiryDate && new Date(target.subscription.expiryDate) > now
        ? new Date(target.subscription.expiryDate)
        : (target.subscription?.trialEndDate && new Date(target.subscription.trialEndDate) > now
            ? new Date(target.subscription.trialEndDate)
            : now);

    target.subscription.expiryDate = new Date(currentExpiry.getTime() + days * 24 * 60 * 60 * 1000);
    target.subscription.isTrial = false;
    target.subscription.status = 'ACTIVE';
    target.subscription.planId = target.subscription.planId || 'ADMIN_EXTEND';
    target.markModified('subscription');
    await target.save();

    if (isShop) {
        const { delCacheByPattern } = require('../../helpers/redis.helper');
        await delCacheByPattern('*shops_list*');
        if (target.ownerId) {
            await Customer.findByIdAndUpdate(target.ownerId, {
                'subscription.expiryDate': target.subscription.expiryDate,
                'subscription.isTrial': false
            });
        }
    } else {
        await delCache(`session:${id}`);
    }

    triggerDashboardUpdate();

    const role = isShop ? 'SHOP' : target.role;
    logAdminActivity('EXTEND_SUBSCRIPTION', role, id, 'Subscription Extended', `Extended "${target.name}" subscription by ${days} days. New expiry: ${target.subscription.expiryDate}`, req.user?._id);

    const { notifyUser } = require('../../helpers/notifyUser.helper');
    notifyUser({
        userId: isShop ? target.ownerId : target._id,
        title: 'Subscription Extended',
        message: `Your subscription has been extended by ${days} days by the admin.`,
        action: 'OTHER',
        entityType: isShop ? 'SHOP' : 'WORKER',
        entityId: target._id,
        targetRole: isShop ? 'SHOP' : 'WORKER'
    });

    return successResponse(res, { target, expiryDate: target.subscription.expiryDate }, `Subscription extended by ${days} days`);
});

exports.addKycDocument = catchAsync(async (req, res) => {
    const { id } = req.params;
    const { docType } = req.body;

    const worker = await Customer.findById(id);
    if (!worker || worker.role !== 'WORKER') return errorResponse(res, AUTH.USER_NOT_FOUND, StatusCodes.NOT_FOUND);

    if (!req.file) return errorResponse(res, 'No file uploaded', StatusCodes.BAD_REQUEST);

    const { url, public_id } = await uploadImage(req.file.buffer, 'kwickly/kyc');
    worker.kyc.documents.push({
        type: docType || 'OTHER',
        url,
        public_id,
        uploadedAt: new Date()
    });
    worker.kyc.status = 'PENDING';
    await worker.save();

    await delCache(`session:${id}`);

    logAdminActivity('KYC', 'KYC', id, 'KYC Document Added', `Admin added ${docType || 'document'} for worker "${worker.name}"`, req.user?._id);

    return successResponse(res, worker, 'Document uploaded successfully');
});

exports.removeKycDocument = catchAsync(async (req, res) => {
    const { id, docIndex } = req.params;

    const worker = await Customer.findById(id);
    if (!worker || worker.role !== 'WORKER') return errorResponse(res, AUTH.USER_NOT_FOUND, StatusCodes.NOT_FOUND);

    if (!worker.kyc.documents || !worker.kyc.documents[docIndex]) {
        return errorResponse(res, 'Document not found', StatusCodes.NOT_FOUND);
    }

    const doc = worker.kyc.documents[docIndex];
    cleanupImage(doc, worker._id);

    worker.kyc.documents.splice(Number(docIndex), 1);
    await worker.save();
    
    await delCache(`session:${id}`);

    return successResponse(res, worker, 'Document removed');
});

exports.createUser = catchAsync(async (req, res) => {
    const { name, phone, role, password, email, city, bio, profileImage, address, location, services, serviceRadius, wallet } = req.body;

    const existing = await Customer.findOne({ phone, role }).lean();
    if (existing) return errorResponse(res, 'User with this phone and role already exists', StatusCodes.BAD_REQUEST);

    const hashedPassword = password ? await bcrypt.hash(password, 12) : undefined;

    const userData = { name, phone, role, email, city, bio, profileImage, isVerified: true, password: hashedPassword };

    if (address) {
        userData.addresses = [{
            isPrimary: true,
            label: address.label || 'Home',
            street: address.street || '',
            area: address.area || '',
            city: address.city || city || '',
            pincode: address.pincode || '',
            location: { type: 'Point', coordinates: [0, 0] }
        }];
        userData.activeLocation = {
            type: 'Point',
            coordinates: [0, 0],
            addressDetails: { city: address.city || city || '', pincode: address.pincode || '', area: address.area || '' }
        };
    }

    if (location && location.latitude && location.longitude) {
        const coords = [location.longitude, location.latitude];
        if (userData.addresses && userData.addresses[0]) {
            userData.addresses[0].location = { type: 'Point', coordinates: coords };
        }
        userData.activeLocation = {
            type: 'Point',
            coordinates: coords,
            addressDetails: { city: address?.city || city || '', pincode: address?.pincode || '', area: address?.area || '' }
        };
    }

    if (services && services.length > 0) {
        userData.services = services.map(s => ({
            category: s.category,
            subcategories: s.subcategories || [],
            isActive: s.isActive !== false
        }));
    }
    if (serviceRadius) userData.serviceRadius = serviceRadius;
    if (wallet) {
        if (wallet.bankDetails) {
            userData.wallet = userData.wallet || {};
            userData.wallet.bankDetails = wallet.bankDetails;
        }
        if (wallet.upiId !== undefined) {
            userData.wallet = userData.wallet || {};
            userData.wallet.upiId = wallet.upiId;
        }
    }

    if (role === 'WORKER' || role === 'SHOP') {
        const AppSettings = require('../settings/settings.model');
        const settings = await AppSettings.findOne({ isSingleton: 'CONFIG' }).lean();
        const freeTrialDays = settings?.subscription?.freeTrialDays || 14;
        const trialEndDate = new Date();
        trialEndDate.setDate(trialEndDate.getDate() + freeTrialDays);
        
        userData.subscription = {
            isTrial: true,
            trialEndDate: trialEndDate,
            expiryDate: trialEndDate
        };
    }

    const user = await Customer.create(userData);

    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    const entityType = role === 'WORKER' ? 'WORKER' : 'CUSTOMER';
    logAdminActivity('CREATE', entityType, user._id, `${entityType.charAt(0) + entityType.slice(1).toLowerCase()} Created`, `New ${entityType.toLowerCase()} "${name}" (${phone}) was added to the platform`, req.user?._id);

    const { notifyUser } = require('../../helpers/notifyUser.helper');
    notifyUser({
        userId: user._id,
        title: 'Account Created',
        message: `Welcome! Your ${entityType.toLowerCase()} account has been created by the admin.`,
        action: 'OTHER',
        entityType,
        entityId: user._id,
        targetRole: entityType
    });

    return successResponse(res, user, 'User created successfully', StatusCodes.CREATED);
});

exports.updateUser = catchAsync(async (req, res) => {
    const { id } = req.params;
    const { name, phone, email, city, bio, profileImage, address, location, services, serviceRadius, wallet } = req.body;

    const user = await Customer.findById(id);
    if (!user) return errorResponse(res, AUTH.USER_NOT_FOUND, StatusCodes.NOT_FOUND);

    // Security: prevent modifying other admins unless you are super admin
    if (user.role === 'ADMIN' && req.user._id.toString() !== id) {
        return errorResponse(res, 'Cannot modify other admin accounts', StatusCodes.FORBIDDEN);
    }

    if (name) user.name = name;
    if (phone) user.phone = phone;
    if (email !== undefined) user.email = email;
    if (city) user.city = city;
    if (bio !== undefined) user.bio = bio;
    if (profileImage !== undefined) user.profileImage = profileImage;

    if (address) {
        const primaryIdx = user.addresses?.findIndex(a => a.isPrimary) ?? -1;
        const addrData = {
            label: address.label || 'Home',
            street: address.street || '',
            area: address.area || '',
            city: address.city || city || user.city || '',
            pincode: address.pincode || '',
            location: { type: 'Point', coordinates: user.activeLocation?.coordinates || [0, 0] }
        };
        if (primaryIdx >= 0) {
            user.addresses[primaryIdx] = { ...user.addresses[primaryIdx].toObject(), ...addrData };
        } else {
            user.addresses = user.addresses || [];
            user.addresses.push({ ...addrData, isPrimary: true });
        }
        user.activeLocation = {
            type: 'Point',
            coordinates: user.activeLocation?.coordinates || [0, 0],
            addressDetails: { city: address.city || city || user.city || '', pincode: address.pincode || '', area: address.area || '' }
        };
    }

    if (location && location.latitude && location.longitude) {
        const coords = [location.longitude, location.latitude];
        const existingAddrDetails = (user.activeLocation && user.activeLocation.addressDetails) ? user.activeLocation.addressDetails : {};
        user.activeLocation = {
            type: 'Point',
            coordinates: coords,
            addressDetails: address ? { city: address.city || city || '', pincode: address.pincode || '', area: address.area || '' } : existingAddrDetails
        };
        if (user.addresses && user.addresses.length > 0) {
            const primary = user.addresses.find(a => a.isPrimary) || user.addresses[0];
            primary.location = { type: 'Point', coordinates: coords };
        }
    }

    if (services !== undefined) {
        user.services = services.map(s => ({
            category: s.category,
            subcategories: s.subcategories || [],
            isActive: s.isActive !== false
        }));
    }
    if (serviceRadius !== undefined) user.serviceRadius = serviceRadius;
    if (wallet) {
        if (wallet.bankDetails) {
            user.wallet = user.wallet || {};
            user.wallet.bankDetails = { ...(user.wallet.bankDetails || {}), ...wallet.bankDetails };
        }
        if (wallet.upiId !== undefined) {
            user.wallet = user.wallet || {};
            user.wallet.upiId = wallet.upiId;
        }
    }

    await user.save();

    await delCache(`session:${id}`);
    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    const changes = [name && 'name', phone && 'phone', email !== undefined && 'email', city && 'city', bio !== undefined && 'bio', profileImage !== undefined && 'image', address && 'address', location && 'location', services && 'services', serviceRadius !== undefined && 'service radius', wallet && 'wallet'].filter(Boolean).join(', ');
    const entityType = user.role === 'WORKER' ? 'WORKER' : 'CUSTOMER';
    logAdminActivity('UPDATE', entityType, user._id, `${entityType.charAt(0) + entityType.slice(1).toLowerCase()} Updated`, `${entityType.charAt(0) + entityType.slice(1).toLowerCase()} "${user.name}" was updated${changes ? ' (' + changes + ')' : ''}`, req.user?._id);
    const { notifyUser } = require('../../helpers/notifyUser.helper');
    notifyUser({
        userId: user._id,
        title: 'Profile Updated',
        message: `Your profile has been updated by the admin${changes ? ' (' + changes + ')' : ''}.`,
        action: 'UPDATE',
        entityType,
        entityId: user._id,
        targetRole: entityType
    });

    return successResponse(res, user, 'User updated successfully');
});

exports.toggleUserStatus = catchAsync(async (req, res) => {
    const { id } = req.params;
    const user = await Customer.findById(id);
    if (!user) return errorResponse(res, AUTH.USER_NOT_FOUND, StatusCodes.NOT_FOUND);

    user.isVerified = !user.isVerified;
    user.isSuspended = !user.isVerified;
    if (user.isSuspended) user.isOnline = false;
    await user.save();

    // Invalidate the user's session so the status change takes effect immediately
    await delCache(`session:${id}`);
    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    const statusText = user.isVerified ? 'activated' : 'deactivated';
    logAdminActivity('TOGGLE_STATUS', 'CUSTOMER', user._id, `Customer ${statusText}`, `Customer "${user.name}" was ${statusText}`, req.user?._id);

    const { notifyUser } = require('../../helpers/notifyUser.helper');
    notifyUser({
        userId: user._id,
        title: `Account ${user.isVerified ? 'Activated' : 'Deactivated'}`,
        message: `Your account has been ${user.isVerified ? 'activated' : 'deactivated'} by the admin.`,
        action: 'OTHER',
        entityType: user.role === 'WORKER' ? 'WORKER' : 'CUSTOMER',
        entityId: user._id,
        targetRole: user.role === 'WORKER' ? 'WORKER' : 'CUSTOMER'
    });

    return successResponse(res, user, ADMIN.USER_UPDATED);
});

exports.deleteUser = catchAsync(async (req, res) => {
    const { id } = req.params;
    const user = await Customer.findByIdAndUpdate(id, { isDeleted: true, deletedAt: new Date(), isOnline: false }, { returnDocument: 'after' });

    if (!user) {
        return errorResponse(res, AUTH.USER_NOT_FOUND, StatusCodes.NOT_FOUND);
    }

    await delCache(`session:${id}`);
    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    logAdminActivity('DELETE', 'CUSTOMER', id, 'Customer Deleted', `Customer "${user.name}" (${user.phone}) was permanently deleted`, req.user?._id);

    const { notifyUser } = require('../../helpers/notifyUser.helper');
    notifyUser({
        userId: user._id,
        title: 'Account Deleted',
        message: `Your account has been deleted by the admin.`,
        action: 'OTHER',
        entityType: user.role === 'WORKER' ? 'WORKER' : 'CUSTOMER',
        entityId: user._id,
        targetRole: user.role === 'WORKER' ? 'WORKER' : 'CUSTOMER'
    });

    return successResponse(res, null, ADMIN.USER_DELETED);
});

exports.impersonateUser = catchAsync(async (req, res) => {
    const { id } = req.params;
    const user = await Customer.findById(id).lean();
    if (!user) return errorResponse(res, 'User not found', StatusCodes.NOT_FOUND);
    // Never mint a session for another admin, or for a deleted / suspended account.
    if (user.role === 'ADMIN') {
        return errorResponse(res, 'Admin accounts cannot be impersonated', StatusCodes.FORBIDDEN);
    }
    if (user.isDeleted || user.isSuspended) {
        return errorResponse(res, 'Cannot impersonate a deleted or suspended account', StatusCodes.BAD_REQUEST);
    }

    const jwt = require('jsonwebtoken');
    const token = jwt.sign(
        { id: user._id, role: user.role, isImpersonated: true, impersonatedBy: req.user._id },
        process.env.JWT_SECRET,
        { expiresIn: '30m' }
    );

    // Audit log for impersonation MUST be durable before the token is handed
    // out — await instead of fire-and-forget.
    await logAdminActivity('IMPERSONATE', 'CUSTOMER', user._id, 'Admin Impersonation', `Admin impersonated user "${user.name}" (${user.phone})`, req.user?._id);

    return successResponse(res, { token, user: { name: user.name, role: user.role } }, 'Impersonation token generated');
});

// ─── Shop Management (P1 FIX: Missing admin shop visibility) ─────────────────
exports.getShops = catchAsync(async (req, res) => {
    const { page = 1, limit = 20, search, kycStatus } = req.query;
    const query = { isDeleted: { $ne: true } };
    if (search) query.name = { $regex: escapeRegex(search), $options: 'i' };
    if (kycStatus) query['kyc.status'] = kycStatus.toUpperCase();

    const total = await Shop.countDocuments(query);
    const shops = await Shop.find(query)
        .populate('ownerId', 'name phone')
        .sort('-createdAt')
        .limit(Number(limit))
        .skip((Number(page) - 1) * Number(limit))
        .lean();

    // Platform-wide aggregates (independent of the current page/search) for admin KPI cards
    const [approvedTotal, pendingTotal, onlineTotal] = await Promise.all([
        Shop.countDocuments({ isDeleted: { $ne: true }, 'kyc.status': 'APPROVED' }),
        Shop.countDocuments({ isDeleted: { $ne: true }, 'kyc.status': 'PENDING' }),
        Shop.countDocuments({ isDeleted: { $ne: true }, isOnline: true })
    ]);

    return successResponse(res, { shops, total, page: Number(page), totalPages: Math.ceil(total / limit), stats: { approved: approvedTotal, pending: pendingTotal, online: onlineTotal } }, 'Shops fetched');
});

exports.updateShopKYC = catchAsync(async (req, res) => {
    const { id } = req.params;
    const { status, reason } = req.body;

    const shop = await Shop.findById(id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    if (status === 'APPROVED' && (!shop.kyc?.documents || shop.kyc.documents.length === 0)) {
        return errorResponse(res, 'Cannot approve shop KYC. No documents uploaded.', StatusCodes.BAD_REQUEST);
    }

    if (!shop.kyc) shop.kyc = { status: 'PENDING', documents: [] };
    shop.kyc.status = status;
    if (status === 'REJECTED') shop.kyc.rejectReason = (reason || '').trim() || null;
    await shop.save();

    await delCache('admin_badge_counts');
    await delCache('admin_dashboard_stats');
    await delCache('admin_shops_list');
    triggerDashboardUpdate();

    logAdminActivity('KYC', 'SHOP', shop._id, `Shop KYC ${status}`, `KYC for shop "${shop.name}" was ${status.toLowerCase()}${reason ? ` (${reason})` : ''}`, req.user?._id);

    const title = `Shop KYC ${status.toLowerCase()}`;
    const message = status === 'APPROVED'
        ? `Your shop KYC has been approved. Your shop is now visible to customers.`
        : `Your shop KYC has been rejected.${(reason || '').trim() ? ` Reason: ${reason.trim()}` : ''} Please resubmit your documents.`;

    try {
        const notification = await Notification.create({
            userId: shop.ownerId,
            title,
            message,
            type: 'DIRECT',
            action: 'KYC',
            entityType: 'SHOP',
            entityId: shop._id,
            performedBy: req.user?._id,
            targetRole: 'SHOP'
        });
        try {
            const io = getIO();
            if (io) {
                io.to(`shop_${shop.ownerId}`).emit('NEW_NOTIFICATION', notification);
            }
        } catch (_) {}
    } catch (_) {}

    return successResponse(res, shop, 'Shop KYC updated');
});

exports.toggleShopStatus = catchAsync(async (req, res) => {
    const { id } = req.params;
    const shop = await Shop.findById(id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    shop.isOnline = !shop.isOnline;
    await shop.save();

    await delCache('admin_badge_counts');
    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    const statusText = shop.isOnline ? 'enabled' : 'disabled';
    logAdminActivity('TOGGLE_STATUS', 'SHOP', shop._id, `Shop ${statusText}`, `Shop "${shop.name}" was ${statusText}`, req.user?._id);

    return successResponse(res, shop, `Shop ${shop.isOnline ? 'enabled' : 'disabled'}`);
});

exports.createShopAdmin = catchAsync(async (req, res) => {
    const { ownerPhone, ownerName, ownerEmail, name, category, description, address, location, delivery, deliveryConfig, businessHours, subscription } = req.body;

    let owner = await Customer.findOne({ phone: ownerPhone, role: 'SHOP' }).lean();
    let tempPassword = null;
    if (!owner) {
        tempPassword = crypto.randomBytes(8).toString('hex');
        const hashedPwd = await bcrypt.hash(tempPassword, 12);
        owner = await Customer.create({
            name: ownerName || 'Shop Owner',
            phone: ownerPhone,
            email: ownerEmail || undefined,
            role: 'SHOP',
            password: hashedPwd,
            isVerified: true
        });
    }

    const existingShop = await Shop.findOne({ ownerId: owner._id }).lean();
    if (existingShop) return errorResponse(res, 'This owner already has a registered shop', StatusCodes.CONFLICT);

    const AppSettings = require('../settings/settings.model');
    const appSettings = await AppSettings.findOne({ isSingleton: 'CONFIG' }).lean();
    const freeTrialDays = appSettings?.subscription?.freeTrialDays || 14;
    const defaultTrialEndDate = new Date();
    defaultTrialEndDate.setDate(defaultTrialEndDate.getDate() + freeTrialDays);

    const shopData = {
        ownerId: owner._id,
        name, category, description, address,
        location: location || { type: 'Point', coordinates: [0, 0] },
        delivery: delivery || { radiusKm: 3, fee: 40, freeAbove: 1000 },
        deliveryConfig: deliveryConfig || { deliveryRadiusKm: 3, deliveryCharge: 40, freeDeliveryAbove: 1000, minOrderAmount: 100, discountEnabled: false, discountAbove: 1000, discountType: 'flat', discountValue: 100, discountPct: 10, maxDiscountCap: 200, sameDayDelivery: true, deliverySlots: [] },
        businessHours: businessHours || { monFri: '9 AM - 10 PM', sat: '9 AM - 10 PM', sun: '9 AM - 10 PM' },
        subscription: (() => {
            if (!subscription) {
                return {
                    status: 'TRIAL',
                    isTrial: true,
                    planId: 'shop_trial',
                    trialEndDate: defaultTrialEndDate,
                    expiryDate: defaultTrialEndDate
                };
            }
            const sub = { ...subscription };
            if (sub.plan && !sub.planId) sub.planId = sub.plan;
            if (!sub.expiryDate && !sub.trialEndDate) {
                sub.trialEndDate = defaultTrialEndDate;
                sub.expiryDate = defaultTrialEndDate;
            }
            return sub;
        })(),
        kyc: { status: 'PENDING' }
    };

    if (req.file) {
        const { url } = await uploadImage(req.file.buffer, 'kwickly/shops');
        shopData.logoUrl = url;
    }

    const shop = await Shop.create(shopData);

    const populated = await shop.populate('ownerId', 'name phone email');

    const { delCacheByPattern } = require('../../helpers/redis.helper');
    await delCacheByPattern('*shops_list*');

    logAdminActivity('CREATE', 'SHOP', shop._id, 'Shop Created', `Admin created shop "${shop.name}" for owner "${owner.name}"`, req.user?._id);

    triggerDashboardUpdate();

    const responseData = { populated };
    // Include temp password in response so admin can share it with the shop owner
    if (tempPassword) responseData.tempPassword = tempPassword;

    return successResponse(res, responseData, 'Shop created successfully', StatusCodes.CREATED);
});

exports.updateShopAdminFull = catchAsync(async (req, res) => {
    const { name, category, description, address, logoUrl, location, delivery, deliveryConfig, businessHours, subscription, isOnline } = req.body;

    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    if (name) shop.name = name.trim();
    if (category) shop.category = category.trim();
    if (description !== undefined) shop.description = description.trim();
    if (address) shop.address = address.trim();
    if (logoUrl !== undefined) shop.logoUrl = logoUrl;
    if (isOnline !== undefined) shop.isOnline = isOnline;

    const safeParse = (val) => { if (!val) return null; if (typeof val === 'object') return val; try { return JSON.parse(val); } catch { return null; } };

    const parsedLocation = safeParse(location);
    if (parsedLocation) shop.location = parsedLocation;

    const parsedDelivery = safeParse(delivery);
    if (parsedDelivery) {
        if (!shop.deliveryConfig) shop.deliveryConfig = {};
        for (const key in parsedDelivery) {
            shop.deliveryConfig[key] = parsedDelivery[key];
        }
    }

    const parsedDeliveryConfig = safeParse(deliveryConfig);
    if (parsedDeliveryConfig) {
        if (!shop.deliveryConfig) shop.deliveryConfig = {};
        for (const key in parsedDeliveryConfig) {
            shop.deliveryConfig[key] = parsedDeliveryConfig[key];
        }
    }

    const parsedHours = safeParse(businessHours);
    if (parsedHours) shop.businessHours = { ...shop.businessHours, ...parsedHours };

    const parsedSub = safeParse(subscription);
    if (parsedSub) {
        shop.subscription = { ...shop.subscription, ...parsedSub };
        if (parsedSub.plan && !parsedSub.planId) shop.subscription.planId = parsedSub.plan;
        if (parsedSub.planId) shop.subscription.planId = parsedSub.planId;
    }

    if (req.file) {
        const oldLogo = shop.logoUrl;
        const { url } = await uploadImage(req.file.buffer, 'kwickly/shops');
        shop.logoUrl = url;
        if (oldLogo && oldLogo !== url) {
            cleanupImage(oldLogo, shop._id);
        }
    }

    shop.markModified('delivery');
    shop.markModified('deliveryConfig');
    shop.markModified('businessHours');
    shop.markModified('subscription');

    await shop.save();
    const populated = await shop.populate('ownerId', 'name phone email');

    const { delCacheByPattern } = require('../../helpers/redis.helper');
    await delCacheByPattern('*shops_list*');

    await delCache('admin_badge_counts');
    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    logAdminActivity('UPDATE', 'SHOP', shop._id, 'Shop Updated', `Admin updated shop "${shop.name}"`, req.user?._id);

    return successResponse(res, populated, 'Shop updated successfully');
});

exports.deleteShopAdmin = catchAsync(async (req, res) => {
    const shop = await Shop.findById(req.params.id).lean();
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    // Clean up shop logo from Cloudinary
    if (shop.logoUrl) {
        cleanupImage(shop.logoUrl, shop._id);
    }

    await Shop.findByIdAndUpdate(req.params.id, { isDeleted: true, deletedAt: new Date(), isOnline: false }, { returnDocument: 'after' });

    const Product = require('../product/product.model');
    await Product.updateMany({ shopId: shop._id }, { isActive: false });

    const { delCacheByPattern } = require('../../helpers/redis.helper');
    await delCacheByPattern('*shops_list*');

    logAdminActivity('DELETE', 'SHOP', shop._id, 'Shop Deleted', `Admin deleted shop "${shop.name}"`, req.user?._id);

    await delCache('admin_badge_counts');
    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    return successResponse(res, null, 'Shop and all products deleted');
});

exports.getShopDetailAdmin = catchAsync(async (req, res) => {
    const shop = await Shop.findById(req.params.id).populate('ownerId', 'name phone email').lean();
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    const products = await Product.find({ shopId: shop._id }).sort('-createdAt').lean();
    const walletTxns = shop.ownerId ? await WalletTxn.find({ userId: shop.ownerId._id }).sort('-createdAt').limit(20).lean() : [];

    return successResponse(res, { shop, products, walletTxns }, 'Shop detail fetched');
});

exports.creditShopWallet = catchAsync(async (req, res) => {
    const { amount, description } = req.body;
    const shop = await Shop.findById(req.params.id).populate('ownerId', 'name phone').lean();
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    let adminWallet = await AdminWallet.findOne().lean();
    if (!adminWallet) adminWallet = await AdminWallet.create({ balance: 0 });
    if (adminWallet.balance < amount) {
        return errorResponse(res, `Insufficient admin wallet balance. Available: ₹${adminWallet.balance}`, StatusCodes.BAD_REQUEST);
    }

    // Atomic: debit admin wallet with $gte guard
    const debitedAdminWallet = await AdminWallet.findOneAndUpdate(
        { _id: adminWallet._id, balance: { $gte: amount } },
        { $inc: { balance: -amount } },
        { returnDocument: 'after' }
    );
    if (!debitedAdminWallet) {
        return errorResponse(res, `Insufficient admin wallet balance. Available: ₹${adminWallet.balance}`, StatusCodes.BAD_REQUEST);
    }

    // Atomic: credit shop wallet
    const creditedShop = await Shop.findOneAndUpdate(
        { _id: shop._id },
        { $inc: { 'wallet.balance': amount } },
        { returnDocument: 'after' }
    );
    if (!creditedShop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    await WalletTxn.create({
        userId: shop.ownerId._id,
        type: 'ADJUSTMENT',
        amount,
        balance: creditedShop.wallet.balance,
        status: 'COMPLETED',
        description: description || `Admin credit to "${shop.name}"`,
        refId: shop._id.toString()
    });

    await AdminWalletTxn.create({
        type: 'SHOP_PAYOUT',
        amount,
        balanceAfter: debitedAdminWallet.balance,
        description: `₹${amount} credited to "${shop.name}" wallet`,
        referenceId: shop._id,
        referenceModel: 'Shop',
        meta: { performedBy: req.user?._id }
    });

    logAdminActivity('WALLET_CREDIT', 'SHOP', shop._id, 'Shop Wallet Credited', `₹${amount} credited to "${shop.name}" wallet from admin wallet`, req.user?._id);

    await delCache('admin_badge_counts');
    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    return successResponse(res, { shop: creditedShop, adminBalance: debitedAdminWallet.balance }, `₹${amount} credited successfully`);
});

exports.debitShopWallet = catchAsync(async (req, res) => {
    const { amount, description } = req.body;
    const shop = await Shop.findById(req.params.id).populate('ownerId', 'name phone').lean();
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    // Atomic: debit shop wallet with $gte guard
    const debitedShop = await Shop.findOneAndUpdate(
        { _id: shop._id, 'wallet.balance': { $gte: amount } },
        { $inc: { 'wallet.balance': -amount } },
        { returnDocument: 'after' }
    );
    if (!debitedShop) {
        return errorResponse(res, `Insufficient balance. Available: ₹${shop.wallet.balance}`, StatusCodes.BAD_REQUEST);
    }

    // Atomic: credit admin wallet
    let adminWallet = await AdminWallet.findOne().lean();
    if (!adminWallet) adminWallet = await AdminWallet.create({ balance: 0 });
    const creditedAdminWallet = await AdminWallet.findOneAndUpdate(
        { _id: adminWallet._id },
        { $inc: { balance: amount } },
        { returnDocument: 'after' }
    );

    await WalletTxn.create({
        userId: shop.ownerId._id,
        type: 'ADJUSTMENT',
        amount,
        balance: debitedShop.wallet.balance,
        status: 'COMPLETED',
        description: description || `Admin debit from "${shop.name}"`,
        refId: shop._id.toString()
    });

    await AdminWalletTxn.create({
        type: 'COMMISSION_COLLECTED',
        amount,
        balanceAfter: creditedAdminWallet.balance,
        description: `₹${amount} debited from "${shop.name}" wallet to admin`,
        referenceId: shop._id,
        referenceModel: 'Shop',
        meta: { performedBy: req.user?._id }
    });

    logAdminActivity('WALLET_DEBIT', 'SHOP', shop._id, 'Shop Wallet Debited', `₹${amount} debited from "${shop.name}" wallet to admin wallet`, req.user?._id);

    await delCache('admin_badge_counts');
    await delCache('admin_dashboard_stats');
    triggerDashboardUpdate();

    return successResponse(res, { shop: debitedShop, adminBalance: creditedAdminWallet.balance }, `₹${amount} debited successfully`);
});

exports.uploadShopKycDoc = catchAsync(async (req, res) => {
    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    if (!req.file) return errorResponse(res, 'No file uploaded', StatusCodes.BAD_REQUEST);

    const { url: docUrl, public_id: docPublicId } = await uploadImage(req.file.buffer, 'kwickly/kyc');
    const docName = req.body.name || req.file.originalname;
    const docType = req.body.type || 'OTHER';

    shop.kyc.documents.push({ name: docName, url: docUrl, public_id: docPublicId, docType: docType });
    shop.kyc.status = 'PENDING';
    await shop.save();

    logAdminActivity('KYC_DOC', 'SHOP', shop._id, 'KYC Document Uploaded', `KYC document "${docName}" uploaded for "${shop.name}"`, req.user?._id);

    return successResponse(res, shop, 'KYC document uploaded');
});

exports.deleteShopKycDoc = catchAsync(async (req, res) => {
    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    const docIndex = Number(req.params.docIndex);
    if (docIndex < 0 || docIndex >= shop.kyc.documents.length) {
        return errorResponse(res, 'Document not found', StatusCodes.NOT_FOUND);
    }

    const doc = shop.kyc.documents[docIndex];
    cleanupImage(doc, shop._id);

    const docName = doc.name;
    shop.kyc.documents.splice(docIndex, 1);
    await shop.save();

    logAdminActivity('KYC_DOC', 'SHOP', shop._id, 'KYC Document Deleted', `KYC document "${docName}" deleted from "${shop.name}"`, req.user?._id);

    return successResponse(res, shop, 'KYC document deleted');
});

exports.editShopKycDoc = catchAsync(async (req, res) => {
    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);

    const docIndex = Number(req.params.docIndex);
    if (docIndex < 0 || docIndex >= shop.kyc.documents.length) {
        return errorResponse(res, 'Document not found', StatusCodes.NOT_FOUND);
    }

    const { name, docType } = req.body;
    if (name) shop.kyc.documents[docIndex].name = name;
    if (docType) shop.kyc.documents[docIndex].docType = docType;

    if (req.file) {
        const oldDoc = shop.kyc.documents[docIndex];
        cleanupImage({ url: oldDoc.url, public_id: oldDoc.public_id }, shop._id);
        const { url: docUrl, public_id: docPublicId } = await uploadImage(req.file.buffer, 'kwickly/kyc');
        shop.kyc.documents[docIndex].url = docUrl;
        shop.kyc.documents[docIndex].public_id = docPublicId;
    }

    await shop.save();
    logAdminActivity('KYC_DOC', 'SHOP', shop._id, 'KYC Document Updated', `KYC document updated on "${shop.name}"`, req.user?._id);
    return successResponse(res, shop, 'KYC document updated');
});

// ─── Platform Health (P1 FIX: Real socket count) ─────────────────────────────
exports.getPlatformHealth = catchAsync(async (req, res) => {
    const dbStatus = mongoose.connection.readyState === 1 ? '✓ Connected' : '✗ Disconnected';

    let connectedClients = 0;
    let socketStatus = '✗ Not initialized';
    try {
        const io = getIO();
        connectedClients = io.engine.clientsCount;
        socketStatus = '✓ Active';
    } catch (e) { /* io not ready */ }

    const health = {
        dbStatus,
        socketStatus,
        apiVersion: '2.0.0',
        connectedClients,
        environment: process.env.NODE_ENV || 'development',
        jobsToday: await Job.countDocuments({
            createdAt: { $gte: new Date(new Date().setHours(0,0,0,0)) }
        }),
        ordersToday: await ShopOrder.countDocuments({
            createdAt: { $gte: new Date(new Date().setHours(0,0,0,0)) }
        }),
        uptime: `${Math.floor(process.uptime() / 3600)}h ${Math.floor((process.uptime() % 3600) / 60)}m`
    };

    return successResponse(res, health, 'Platform health fetched');
});

// Checks the Firebase key; with a phone number it also sends a test push to that user's phone
exports.testPush = catchAsync(async (req, res) => {
    const { phone } = req.body;
    let users = [];
    if (phone) {
        users = await Customer.find({ phone, isDeleted: { $ne: true } }).select('+fcmToken').sort('-updatedAt').lean();
        if (!users.length) return errorResponse(res, 'No user has this phone number.', StatusCodes.NOT_FOUND);
        users = users.filter((u) => u.fcmToken);
        if (!users.length) {
            return errorResponse(res, 'This user\'s phone is not registered. Open the new app on it, sign in and allow notifications.', StatusCodes.BAD_REQUEST);
        }
    }
    const { testPush } = require('../../helpers/notifyUser.helper');
    const problem = await testPush(users[0]?.fcmToken);
    if (problem) return errorResponse(res, problem, StatusCodes.BAD_REQUEST);
    return successResponse(res, null, phone ? 'Sent. The notification should be on the phone now.' : 'The Firebase key is working.');
});

// ─── P1 FIX: Ledger now uses WalletTxn (not legacy Transaction model) ─────────
exports.getLedger = catchAsync(async (req, res) => {
    const { page = 1, limit = 50, type } = req.query;

    const query = {};
    if (type && type !== 'all') query.type = type.toUpperCase();

    const total = await WalletTxn.countDocuments(query);
    const transactions = await WalletTxn.find(query)
        .populate('userId', 'name phone role')
        .sort('-createdAt')
        .limit(Number(limit))
        .skip((Number(page) - 1) * Number(limit))
        .lean();

    return successResponse(res, {
        transactions, total,
        page: Number(page),
        totalPages: Math.ceil(total / limit)
    }, 'Ledger fetched');
});

// ─── Detail Views ────────────────────────────────────────────────────────────
exports.getUserDetail = catchAsync(async (req, res) => {
    const user = await Customer.findById(req.params.id).select('-password').lean();
    if (!user) return errorResponse(res, AUTH.USER_NOT_FOUND, StatusCodes.NOT_FOUND);

    const jobStats = await Job.aggregate([
        { $match: { customerId: user._id } },
        { $group: { _id: '$status', count: { $sum: 1 }, totalSpent: { $sum: '$payment.amount' } } }
    ]);

    const { page = 1, limit = 10 } = req.query;
    const recentJobs = await Job.find({ customerId: user._id })
        .populate('workerId', 'name phone profileImage')
        .sort('-createdAt')
        .limit(Number(limit))
        .skip((Number(page) - 1) * Number(limit))
        .lean();

    return successResponse(res, { user, jobStats, recentJobs }, 'User detail fetched');
});

// ─── Admin manages customer activities (jobs & orders on behalf of customer) ───

exports.getCustomerJobs = catchAsync(async (req, res) => {
    const { id } = req.params;
    const customer = await Customer.findById(id).select('name phone').lean();
    if (!customer) return errorResponse(res, 'Customer not found', StatusCodes.NOT_FOUND);

    const { page = 1, limit = 20 } = req.query;
    const jobs = await Job.find({ customerId: id })
        .populate('workerId', 'name phone')
        .sort('-createdAt')
        .limit(Number(limit))
        .skip((Number(page) - 1) * Number(limit))
        .lean();

    return successResponse(res, { customer, jobs }, 'Customer jobs fetched');
});

exports.getCustomerOrders = catchAsync(async (req, res) => {
    const { id } = req.params;
    const customer = await Customer.findById(id).select('name phone').lean();
    if (!customer) return errorResponse(res, 'Customer not found', StatusCodes.NOT_FOUND);

    const { page = 1, limit = 20 } = req.query;
    const orders = await ShopOrder.find({ customerId: id })
        .populate('shopId', 'name')
        .populate('items.productId', 'name price imageUrl')
        .sort('-createdAt')
        .limit(Number(limit))
        .skip((Number(page) - 1) * Number(limit))
        .lean();

    return successResponse(res, { customer, orders }, 'Customer orders fetched');
});

exports.adminCreateJob = catchAsync(async (req, res) => {
    const { customerId, category, subcategory, description, media, preferredDate, timeSlot, location, addressDetails } = req.body;

    const customer = await Customer.findById(customerId).lean();
    if (!customer) return errorResponse(res, 'Customer not found', StatusCodes.NOT_FOUND);
    if (customer.role !== 'CUSTOMER') return errorResponse(res, 'Target user must be a customer', StatusCodes.BAD_REQUEST);

    const job = await Job.create({
        customerId,
        category,
        subcategory,
        description,
        media,
        preferredDate,
        timeSlot,
        location: location || { type: 'Point', coordinates: [0, 0] },
        addressDetails,
        status: 'BROADCASTING',
        payment: { amount: 0, status: 'PENDING' }
    });

    let settings = await getCache('app_settings');
    if (!settings) {
        const AppSettings = require('../settings/settings.model');
        settings = await AppSettings.findOne({ isSingleton: 'CONFIG' }).lean();
        if (settings) await setCache('app_settings', settings, 600);
    }
    const radiusKm = settings?.radius?.maxKm || 15;
    const radiusRadians = radiusKm / 6371;

    const now = new Date();
    const jobLocation = location || { type: 'Point', coordinates: [0, 0] };
    const eligibleWorkers = await Customer.find({
        role: 'WORKER',
        isVerified: true,
        'kyc.status': 'APPROVED',
        isOnline: true,
        $or: [
            { 'subscription.isTrial': true },
            { 'subscription.expiryDate': { $gt: now } }
        ],
        'wallet.balance': { $gte: settings?.wallet?.minimumBalance ?? 100 },
        activeLocation: {
            $geoWithin: {
                $centerSphere: [jobLocation.coordinates, radiusRadians]
            }
        }
    }).select('_id').lean();

    // Alert only the eligible workers (as the customer flow does), never every connected client
    const alertPayload = {
        jobId: job._id,
        category: job.category,
        subcategory: job.subcategory,
        description: job.description,
        location: job.location,
        addressDetails: job.addressDetails,
        timeSlot: job.timeSlot,
        preferredDate: job.preferredDate,
        workerCount: eligibleWorkers.length,
        customerId: { _id: customer._id, name: customer.name, profileImage: customer.profileImage }
    };
    eligibleWorkers.forEach(w => emitToRoom(`worker_${w._id}`, 'NEW_JOB_ALERT', alertPayload));
    const { notifyNewJob } = require('../../helpers/notifyUser.helper');
    notifyNewJob(job, eligibleWorkers.map(w => w._id));

    await delCache('admin_dashboard_stats');
    await delCache('admin_badge_counts');
    emitToAll('DASHBOARD_UPDATE', { type: 'NEW_JOB', id: job._id });

    logAdminActivity('CREATE', 'JOB', job._id, 'Job Created (Admin)', `Admin created job "${category}" for customer "${customer.name}"`, req.user?._id);

    return successResponse(res, job, 'Job created on behalf of customer', StatusCodes.CREATED);
});

exports.adminUpdateJob = catchAsync(async (req, res) => {
    const { id } = req.params;
    const { category, subcategory, description, preferredDate, timeSlot, addressDetails } = req.body;

    const job = await Job.findById(id);
    if (!job) return errorResponse(res, 'Job not found', StatusCodes.NOT_FOUND);

    if (!['BROADCASTING', 'QUOTES_RECEIVED'].includes(job.status)) {
        return errorResponse(res, 'Only broadcasting or quotes-received jobs can be edited', StatusCodes.BAD_REQUEST);
    }

    if (category !== undefined) job.category = category;
    if (subcategory !== undefined) job.subcategory = subcategory;
    if (description !== undefined) job.description = description;
    if (preferredDate !== undefined) job.preferredDate = preferredDate;
    if (timeSlot !== undefined) job.timeSlot = timeSlot;
    if (addressDetails !== undefined) job.addressDetails = addressDetails;

    await job.save();

    await delCache('admin_dashboard_stats');
    emitToAll('DASHBOARD_UPDATE', { type: 'JOB_UPDATED', id: job._id });

    logAdminActivity('UPDATE', 'JOB', job._id, 'Job Updated (Admin)', `Admin updated job #${id.slice(-6)}`, req.user?._id);

    return successResponse(res, job, 'Job updated successfully');
});

exports.adminCreateOrder = catchAsync(async (req, res) => {
    const { customerId, shopId, items, deliveryAddress, deliveryLocation, paymentMethod } = req.body;

    const customer = await Customer.findById(customerId).lean();
    if (!customer) return errorResponse(res, 'Customer not found', StatusCodes.NOT_FOUND);
    if (customer.role !== 'CUSTOMER') return errorResponse(res, 'Target user must be a customer', StatusCodes.BAD_REQUEST);

    const shop = await Shop.findById(shopId).lean();
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);
    if (shop.kyc?.status !== 'APPROVED') return errorResponse(res, 'Shop is not approved to receive orders', StatusCodes.FORBIDDEN);

    const Product = require('../product/product.model');

    let session = null;
    let useTransaction = false;
    if (supportsTransactions()) {
        try {
            session = await mongoose.startSession();
            session.startTransaction();
            useTransaction = true;
        } catch (e) {
            session = null;
            useTransaction = false;
        }
    }

    try {
        // Resolve verified DB prices before decrementing stock
        const productIds = items.filter(i => i.productId).map(i => i.productId);
        const dbProducts = await Product.find({ _id: { $in: productIds }, shopId, isActive: true }).lean();
        const productMap = new Map(dbProducts.map(p => [String(p._id), p]));

        for (const item of items) {
            if (!item.productId) continue;
            const dbProduct = productMap.get(String(item.productId));
            if (!dbProduct || dbProduct.stock < item.qty) {
                if (useTransaction && session) await session.abortTransaction();
                if (session) session.endSession();
                return errorResponse(res, `Product "${item.name}" is out of stock or unavailable`, StatusCodes.CONFLICT);
            }
            item.price = dbProduct.price;
        }

        const decremented = [];
        for (const item of items) {
            if (!item.productId) continue;
            const updated = await Product.findOneAndUpdate(
                { _id: item.productId, shopId, stock: { $gte: item.qty }, isActive: true },
                { $inc: { stock: -item.qty } },
                { returnDocument: 'after', ...(useTransaction ? { session } : {}) }
            );
            if (!updated) {
                if (useTransaction && session) await session.abortTransaction();
                else if (decremented.length) {
                    await Promise.all(decremented.map(d => Product.findByIdAndUpdate(d.id, { $inc: { stock: d.qty } }).catch(() => {})));
                }
                if (session) session.endSession();
                return errorResponse(res, `Product "${item.name}" is out of stock or unavailable`, StatusCodes.CONFLICT);
            }
            decremented.push({ id: item.productId, qty: item.qty });
        }

        const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
        const deliveryFee = subtotal >= (shop.deliveryConfig?.freeDeliveryAbove || 1000) ? 0 : (shop.deliveryConfig?.deliveryCharge || 40);
        const total = subtotal + deliveryFee;

        let paymentStatus = 'PENDING';
        if (paymentMethod === 'WALLET') {
            const cust = await Customer.findOneAndUpdate(
                { _id: customerId, 'wallet.balance': { $gte: total } },
                { $inc: { 'wallet.balance': -total } },
                { returnDocument: 'after', ...(useTransaction ? { session } : {}) }
            );
            if (!cust) {
                if (useTransaction && session) await session.abortTransaction();
                else if (decremented.length) {
                    await Promise.all(decremented.map(d => Product.findByIdAndUpdate(d.id, { $inc: { stock: d.qty } }).catch(() => {})));
                }
                if (session) session.endSession();
                return errorResponse(res, 'Customer has insufficient wallet balance', StatusCodes.PAYMENT_REQUIRED);
            }
            await WalletTxn.create([{
                userId: customerId,
                type: 'ORDER_PAYMENT',
                amount: total,
                balance: cust.wallet.balance,
                status: 'COMPLETED',
                description: `Order payment to ${shop.name} (placed by admin)`
            }], useTransaction ? { session } : {});
            paymentStatus = 'PAID';
            await delCache(`session:${customerId}`);
        }

        const deliveryOtp = crypto.randomInt(1000, 10000).toString();
        const orderCount = await ShopOrder.countDocuments();
        const orderNumber = `ORD-${new Date().getFullYear()}-${String(orderCount + 1).padStart(4, '0')}`;

        const [order] = await ShopOrder.create([{
            orderNumber,
            shopId,
            customerId,
            items,
            subtotal,
            deliveryFee,
            total,
            deliveryAddress,
            deliveryLocation,
            deliveryOtp,
            payment: { amount: total, status: paymentStatus, method: paymentMethod || 'WALLET' },
            statusHistory: [{ status: 'NEW', timestamp: new Date(), note: 'Order placed by admin' }]
        }], { session });

        if (useTransaction) await session.commitTransaction();
        if (useTransaction) session.endSession();

        emitToRoom(`shop_${shopId}`, 'NEW_ORDER', { orderId: order._id, total });
        emitToAll('DASHBOARD_UPDATE', { type: 'NEW_SHOP_ORDER', id: order._id });

        logAdminActivity('CREATE', 'ORDER', order._id, 'Order Created (Admin)', `Admin placed order #${orderNumber} for customer "${customer.name}" at "${shop.name}"`, req.user?._id);

        return successResponse(res, order, 'Order placed on behalf of customer', StatusCodes.CREATED);
    } catch (error) {
        if (useTransaction && session) await session.abortTransaction();
        if (session) session.endSession();
        throw error;
    }
});

exports.getWorkerDetail = catchAsync(async (req, res) => {
    const worker = await Customer.findById(req.params.id).select('-password').lean();
    if (!worker || worker.role !== 'WORKER') return errorResponse(res, 'Worker not found', StatusCodes.NOT_FOUND);

    const jobStats = await Job.aggregate([
        { $match: { workerId: worker._id } },
        { $group: { _id: '$status', count: { $sum: 1 }, totalEarned: { $sum: '$payment.workerPayout' } } }
    ]);

    const recentJobs = await Job.find({ workerId: worker._id })
        .populate('customerId', 'name phone')
        .sort('-createdAt')
        .limit(10)
        .lean();

    const earnings = await WalletTxn.aggregate([
        { $match: { userId: worker._id, type: { $in: ['JOB_CREDIT', 'ORDER_CREDIT'] } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    return successResponse(res, {
        worker, jobStats, recentJobs,
        totalEarnings: earnings[0]?.total || 0
    }, 'Worker detail fetched');
});

exports.getJobDetail = catchAsync(async (req, res) => {
    const job = await Job.findById(req.params.id)
        .populate('customerId', 'name phone email')
        .populate('workerId', 'name phone rating')
        .lean();

    if (!job) return errorResponse(res, 'Job not found', StatusCodes.NOT_FOUND);

    const quotes = await require('../quote/quote.model').find({ jobId: job._id })
        .populate('workerId', 'name profileImage rating')
        .lean();

    const walletTxns = await WalletTxn.find({ refId: job._id.toString() })
        .sort('-createdAt')
        .lean();

    return successResponse(res, { job, quotes, walletTxns }, 'Job detail fetched');
});

// ─── CSV Export Helpers ──────────────────────────────────────────────────────

const csvCell = (val) => {
    let str = val === null || val === undefined ? '' : String(val);
    // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
    if (/^[\s]*[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
};

const toCsvRow = (fields) => fields.map(csvCell).join(',') + '\n';

exports.exportCustomers = catchAsync(async (req, res) => {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=customers.csv');
    res.write('ID,Name,Phone,Email,Verified,CreatedAt\n');
    
    const cursor = Customer.find({ role: 'CUSTOMER' }).select('-password').lean().cursor();
    for await (const doc of cursor) {
        res.write(toCsvRow([doc._id, doc.name || '', doc.phone || '', doc.email || '', doc.isVerified ? 'Yes' : 'No', doc.createdAt]));
    }
    res.end();
});

exports.exportWorkers = catchAsync(async (req, res) => {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=workers.csv');
    res.write('ID,Name,Phone,KYC Status,Verified,CreatedAt\n');

    const cursor = Customer.find({ role: 'WORKER' }).select('-password').lean().cursor();
    for await (const doc of cursor) {
        res.write(toCsvRow([doc._id, doc.name || '', doc.phone || '', doc.kyc?.status || 'PENDING', doc.isVerified ? 'Yes' : 'No', doc.createdAt]));
    }
    res.end();
});

exports.exportJobs = catchAsync(async (req, res) => {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=jobs.csv');
    res.write('ID,Customer,Worker,Category,Status,Amount,CreatedAt\n');

    const cursor = Job.find().populate('customerId', 'name phone').populate('workerId', 'name phone').lean().cursor();
    for await (const doc of cursor) {
        res.write(toCsvRow([doc._id, doc.customerId?.name || '', doc.workerId?.name || '', doc.category || '', doc.status || '', doc.payment?.amount || 0, doc.createdAt]));
    }
    res.end();
});

exports.exportPayments = catchAsync(async (req, res) => {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=payments.csv');
    res.write('ID,User,Type,Amount,Status,RefId,CreatedAt\n');

    const cursor = WalletTxn.find().populate('userId', 'name phone role').sort('-createdAt').lean().cursor();
    for await (const doc of cursor) {
        res.write(toCsvRow([doc._id, doc.userId?.name || '', doc.type || '', doc.amount || 0, doc.status || '', doc.refId || '', doc.createdAt]));
    }
    res.end();
});

// ─── Payout Management ────────────────────────────────────────────────────────
exports.getPayouts = catchAsync(async (req, res) => {
    const { status, page = 1, limit = 20 } = req.query;
    const query = {};
    if (status && status !== 'all') query.status = status.toUpperCase();

    const total = await Payout.countDocuments(query);
    const payouts = await Payout.find(query)
        .populate('workerId', 'name phone city address wallet')
        .populate('shopId', 'name city address wallet')
        .sort('-createdAt')
        .limit(Number(limit))
        .skip((Number(page) - 1) * Number(limit))
        .lean();

    return successResponse(res, { payouts, total, page: Number(page), totalPages: Math.ceil(total / limit) }, 'Payouts fetched');
});

exports.updatePayoutStatus = catchAsync(async (req, res) => {
    const { id } = req.params;
    const { status, txnId, rejectReason } = req.body;

    // Only forward transitions are allowed; claim the payout atomically on its current status
    // so a repeated or concurrent request can't refund twice or debit the treasury again.
    const ALLOWED_FROM = { APPROVED: ['PENDING'], TRANSFERRED: ['PENDING', 'APPROVED'], REJECTED: ['PENDING', 'APPROVED'] };
    if (!ALLOWED_FROM[status]) return errorResponse(res, 'Invalid payout status', StatusCodes.BAD_REQUEST);

    const existing = await Payout.findById(id).select('status').lean();
    if (!existing) return errorResponse(res, 'Payout not found', StatusCodes.NOT_FOUND);

    const update = { status, processedAt: new Date() };
    if (txnId) update.txnId = txnId;
    if (rejectReason) update.rejectReason = rejectReason;
    const payout = await Payout.findOneAndUpdate(
        { _id: id, status: { $in: ALLOWED_FROM[status] } },
        { $set: update },
        { returnDocument: 'after' }
    );
    if (!payout) {
        return errorResponse(res, `Payout is already ${existing.status} and cannot be changed to ${status}`, StatusCodes.CONFLICT);
    }

    // Update corresponding withdrawal WalletTxn (enum: PENDING | COMPLETED | FAILED)
    const mappedStatus = status === 'TRANSFERRED' ? 'COMPLETED' : status === 'REJECTED' ? 'FAILED' : 'PENDING';
    const entityId = payout.workerId || payout.shopId;

    // In Kwickly Shop logic, WalletTxn userId is the owner's userId, but for shop it might be different.
    // Usually Shop Owner ID created it, so we fallback to finding by amount if walletTxnId is missing.
    let wTxn;
    if (payout.walletTxnId) {
        wTxn = await WalletTxn.findByIdAndUpdate(payout.walletTxnId, { status: mappedStatus }, { returnDocument: 'after' });
    } else {
        // Fallback for existing payouts
        wTxn = await WalletTxn.findOneAndUpdate({
            amount: payout.amount,
            status: 'PENDING',
            type: 'WITHDRAWAL',
            ...(payout.workerId ? { userId: payout.workerId } : {})
        }, { status: mappedStatus }, { returnDocument: 'after' });
    }

    if (status === 'REJECTED') {
        // Refund the deducted amount and record it as a REFUND transaction
        const refundNote = `Refund for rejected payout: ${rejectReason || 'Admin rejected'}`;
        if (payout.shopId) {
            const shop = await Shop.findByIdAndUpdate(payout.shopId, { $inc: { 'wallet.balance': payout.amount } }, { returnDocument: 'after' });
            const ownerId = shop?.ownerId || wTxn?.userId;
            if (shop && ownerId) {
                await WalletTxn.create({ userId: ownerId, type: 'REFUND', amount: payout.amount, balance: shop.wallet?.balance || 0, refId: payout._id.toString(), status: 'COMPLETED', description: refundNote });
            }
        } else if (payout.workerId) {
            const worker = await Customer.findByIdAndUpdate(payout.workerId, { $inc: { 'wallet.balance': payout.amount } }, { returnDocument: 'after' });
            if (worker) {
                await WalletTxn.create({ userId: worker._id, type: 'REFUND', amount: payout.amount, balance: worker.wallet?.balance || 0, refId: payout._id.toString(), status: 'COMPLETED', description: refundNote });
            }
            await delCache(`session:${payout.workerId}`);
        }
    }

    // Send Notification
    let title = 'Withdrawal Request Updated';
    let message = `Your withdrawal request of ₹${payout.amount} has been ${status.toLowerCase()}.`;
    if (status === 'REJECTED') message += ` Reason: ${rejectReason}`;
    if (status === 'TRANSFERRED') message += ` Txn ID: ${txnId}`;

    const notification = await Notification.create({
        userId: wTxn ? wTxn.userId : entityId,
        title,
        message,
        type: 'DIRECT',
        action: 'WALLET_UPDATE',
        targetRole: payout.shopId ? 'SHOP' : 'WORKER'
    });

    try {
        const { emitToUser } = require('../../helpers/socket.helper');
        emitToUser(wTxn ? wTxn.userId.toString() : entityId.toString(), 'NEW_NOTIFICATION', notification);
    } catch (e) { /* io not ready */ }

    await delCache('admin_badge_counts');
    triggerDashboardUpdate();

    logAdminActivity('PAYOUT', 'PAYOUT', payout._id, `Payout ${status}`, `Payout of ₹${payout.amount} was ${status.toLowerCase()}`, req.user?._id);

    if (status === 'TRANSFERRED') {
        try {
            const { debitForPayout } = require('../adminWallet/adminWallet.service');
            const recipientName = payout.shopId ? 'shop' : 'worker';
            await debitForPayout(
                payout.amount,
                `Payout transferred to ${recipientName} — Txn: ${txnId || 'N/A'}`,
                payout._id,
                'Payout',
                { workerId: payout.workerId, shopId: payout.shopId }
            );
        } catch (e) {
            logger.error('Failed to debit admin wallet for payout:', e.message);
        }
    }

    return successResponse(res, payout, 'Payout status updated');
});

exports.addShopPayoutMethod = catchAsync(async (req, res) => {
    const { type, detail, details, isPrimary, label } = req.body;
    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);
    let finalIsPrimary = isPrimary;
    if (shop.payoutMethods.length === 0) finalIsPrimary = true;
    shop.payoutMethods.push({ type, detail: detail || details, isPrimary: finalIsPrimary, label });
    await shop.save();
    logAdminActivity('UPDATE', 'SHOP', shop._id, 'Payout Method Added', `Added ${type} payout method to "${shop.name}"`, req.user?._id);
    await delCache('admin_badge_counts');
    triggerDashboardUpdate();
    return successResponse(res, shop.payoutMethods, 'Payout method added');
});

exports.deleteShopPayoutMethod = catchAsync(async (req, res) => {
    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);
    shop.payoutMethods = shop.payoutMethods.filter(m => String(m._id) !== String(req.params.methodId));
    await shop.save();
    logAdminActivity('UPDATE', 'SHOP', shop._id, 'Payout Method Deleted', `Deleted payout method from "${shop.name}"`, req.user?._id);
    await delCache('admin_badge_counts');
    triggerDashboardUpdate();
    return successResponse(res, shop.payoutMethods, 'Payout method deleted');
});

exports.editShopPayoutMethod = catchAsync(async (req, res) => {
    const { type, detail, details, isPrimary, label } = req.body;
    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);
    const method = shop.payoutMethods.id(req.params.methodId);
    if (!method) return errorResponse(res, 'Payout method not found', StatusCodes.NOT_FOUND);
    if (type) method.type = type;
    if (detail || details) method.detail = detail || details;
    if (label !== undefined) method.label = label;
    if (isPrimary !== undefined) {
        if (isPrimary) {
            shop.payoutMethods.forEach(m => { m.isPrimary = String(m._id) === String(method._id); });
        } else {
            method.isPrimary = false;
        }
    }
    await shop.save();
    logAdminActivity('UPDATE', 'SHOP', shop._id, 'Payout Method Updated', `Updated payout method on "${shop.name}"`, req.user?._id);
    await delCache('admin_badge_counts');
    triggerDashboardUpdate();
    return successResponse(res, shop.payoutMethods, 'Payout method updated');
});

exports.setShopPrimaryPayout = catchAsync(async (req, res) => {
    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);
    shop.payoutMethods.forEach(m => { m.isPrimary = String(m._id) === String(req.params.methodId); });
    await shop.save();
    logAdminActivity('UPDATE', 'SHOP', shop._id, 'Primary Payout Updated', `Updated primary payout for "${shop.name}"`, req.user?._id);
    await delCache('admin_badge_counts');
    triggerDashboardUpdate();
    return successResponse(res, shop.payoutMethods, 'Primary payout updated');
});

exports.updateShopOwner = catchAsync(async (req, res) => {
    const { name, phone, email } = req.body;
    const shop = await Shop.findById(req.params.id);
    if (!shop) return errorResponse(res, 'Shop not found', StatusCodes.NOT_FOUND);
    const customer = await Customer.findById(shop.ownerId);
    if (!customer) return errorResponse(res, 'Owner not found', StatusCodes.NOT_FOUND);
    if (name) customer.name = name.trim();
    if (phone) customer.phone = phone.trim();
    if (email !== undefined) customer.email = email || undefined;
    await customer.save();
    const populated = await shop.populate('ownerId', 'name phone email');
    logAdminActivity('UPDATE', 'SHOP', shop._id, 'Owner Updated', `Updated owner details for "${shop.name}"`, req.user?._id);
    await delCache('admin_badge_counts');
    triggerDashboardUpdate();
    return successResponse(res, populated, 'Owner updated successfully');
});

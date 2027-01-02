const AppSettings = require('./settings.model');
const { StatusCodes } = require('http-status-codes');
const catchAsync = require('../../helpers/async.helper');
const { successResponse, errorResponse } = require('../../helpers/response.helper');
const { getCache, setCache, delCache } = require('../../helpers/redis.helper');
const { triggerDashboardUpdate } = require('../../helpers/socket.helper');
const { logAdminActivity } = require('../../helpers/adminActivity.helper');
const Notification = require('../notification/notification.model');
const {
    DEFAULT_TERMS_OF_SERVICE,
    DEFAULT_PRIVACY_POLICY,
    DEFAULT_FAQS
} = require('../../constants/legal');

const CACHE_KEY = 'app_settings';

const DEFAULT_SUBSCRIPTION_PLANS = [
    {
        id: 'worker_trial',
        label: 'Free Trial',
        name: 'Free Trial',
        price: 0,
        durationDays: 14,
        features: ['14 Days Free Platform Access', 'Receive Service Requests', 'Standard Support'],
        isActive: true,
        targetRole: 'WORKER'
    },
    {
        id: 'worker_monthly',
        label: 'Worker Monthly',
        name: 'Worker Monthly',
        price: 499,
        durationDays: 30,
        features: ['Unlimited Job Broadcasts', 'Direct Customer Calling', 'Standard 10% Commission Cap', 'In-App Wallet Payouts'],
        isActive: true,
        targetRole: 'WORKER'
    },
    {
        id: 'worker_annual',
        label: 'Worker Annual',
        name: 'Worker Annual',
        price: 4499,
        durationDays: 365,
        features: ['Priority Lead Dispatch', 'Verified Pro Badge', 'Zero Commission on First 10 Jobs', 'Instant Daily Settlements'],
        isActive: true,
        targetRole: 'WORKER'
    },
    {
        id: 'shop_monthly',
        label: 'Shop Starter Monthly',
        name: 'Shop Starter Monthly',
        price: 299,
        durationDays: 30,
        features: ['List up to 100 Products', 'Order Management & Invoicing', 'Local Discovery Search'],
        isActive: true,
        targetRole: 'SHOP'
    },
    {
        id: 'shop_annual',
        label: 'Shop Pro Annual',
        name: 'Shop Pro Annual',
        price: 2499,
        durationDays: 365,
        features: ['Unlimited Product Catalog', 'Featured Store Placement', 'Promo Banner Boosts', 'Fast Bank Settlements'],
        isActive: true,
        targetRole: 'SHOP'
    }
];

/** "1.9.9" is older than "1.10" */
const isOlder = (a, b) => {
    const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
    const i = [0, 1, 2].find((n) => (x[n] || 0) !== (y[n] || 0));
    return i !== undefined && (x[i] || 0) < (y[i] || 0);
};

// Helper to check if FAQs are valid or just empty/dummy placeholder
const isFaqListValid = (faqs) => {
    if (!Array.isArray(faqs) || faqs.length === 0) return false;
    if (faqs.length === 1 && (faqs[0].question === 'New Question?' || !faqs[0].question)) return false;
    return true;
};

// Helper to flatten nested settings for frontend
const flattenSettings = (s) => ({
    feeAmount: s.fees?.amount || 50,
    feeType: s.fees?.type || 'tiered',
    feeMinAmount: s.fees?.minFee !== undefined ? s.fees.minFee : (s.fees?.amount || 50),
    feeThreshold: s.fees?.threshold !== undefined ? s.fees.threshold : 500,
    feePercentage: s.fees?.percentage !== undefined ? s.fees.percentage : 12,
    gstPercentage: s.fees?.gstPercentage || 18,
    walletMinimum: s.wallet?.minimumBalance ?? 100,
    topupPresets: (s.wallet?.topupPresets || [50, 100, 200, 500]).join(','),
    maxRadius: s.radius?.maxKm || 25,
    expansionIntervalMinutes: s.radius?.expansionIntervalMinutes || 1,
    referralEnabled: s.referral?.enabled !== false,
    referralServices: s.referral?.services ?? 2,
    referralMaxOff: s.referral?.maxOff ?? 100,
    appLink: s.referral?.appLink || '',
    latestVersion: s.appUpdate?.latest || '',
    minVersion: s.appUpdate?.min || '',
    updateMessage: s.appUpdate?.message || '',
    iosLink: s.appUpdate?.iosLink || '',
    maintenanceMode: s.maintenance?.mode || false,
    maintenanceMsg: s.maintenance?.message || '',
    appName: s.branding?.appName || 'Kwickly',
    supportPhone: s.support?.phone || '',
    supportEmail: s.support?.email || 'support@kwickly.com',
    logoUrl: s.branding?.logoUrl || '',
    iconUrl: s.branding?.iconUrl || '',
    // Subscriptions (Flat keys for standard plans)
    freeTrialDays: s.subscription?.freeTrialDays || 14,
    monthlyPlan: s.subscriptionPlans?.find(p => p.id === 'worker_monthly' || p.id === 'monthly')?.price || 499,
    semiPlan: s.subscriptionPlans?.find(p => p.id === 'semi')?.price || 2499,
    annualPlan: s.subscriptionPlans?.find(p => p.id === 'worker_annual' || p.id === 'annual')?.price || 4499,
    subscriptionPlans: (s.subscriptionPlans && s.subscriptionPlans.length > 0) ? s.subscriptionPlans : DEFAULT_SUBSCRIPTION_PLANS,
    termsOfService: s.legal?.termsOfService || DEFAULT_TERMS_OF_SERVICE,
    privacyPolicy: s.legal?.privacyPolicy || DEFAULT_PRIVACY_POLICY,
    faqs: isFaqListValid(s.faqs) ? s.faqs : DEFAULT_FAQS,
    ...s.toObject() // Keep original nested for fallback
});

// Helper to map flat keys to nested paths
const mapFlatToNested = (body) => {
    const update = {};
    const mapping = {
        feeAmount: 'fees.amount',
        feeType: 'fees.type',
        feeMinAmount: 'fees.minFee',
        feeThreshold: 'fees.threshold',
        feePercentage: 'fees.percentage',
        gstPercentage: 'fees.gstPercentage',
        walletMinimum: 'wallet.minimumBalance',
        topupPresets: 'wallet.topupPresets',
        maxRadius: 'radius.maxKm',
        expansionIntervalMinutes: 'radius.expansionIntervalMinutes',
        referralEnabled: 'referral.enabled',
        referralServices: 'referral.services',
        referralMaxOff: 'referral.maxOff',
        appLink: 'referral.appLink',
        latestVersion: 'appUpdate.latest',
        minVersion: 'appUpdate.min',
        updateMessage: 'appUpdate.message',
        iosLink: 'appUpdate.iosLink',
        maintenanceMode: 'maintenance.mode',
        maintenanceMsg: 'maintenance.message',
        appName: 'branding.appName',
        supportPhone: 'support.phone',
        supportEmail: 'support.email',
        logoUrl: 'branding.logoUrl',
        iconUrl: 'branding.iconUrl',
        freeTrialDays: 'subscription.freeTrialDays',
        monthlyPlan: 'subscriptionPlans.0.price',
        semiPlan: 'subscriptionPlans.1.price',
        annualPlan: 'subscriptionPlans.2.price',
        termsOfService: 'legal.termsOfService',
        privacyPolicy: 'legal.privacyPolicy'
    };

    const numericFields = [
        'feeAmount', 'feeMinAmount', 'feeThreshold', 'feePercentage', 'gstPercentage', 'walletMinimum',
        'monthlyPlan', 'semiPlan', 'annualPlan', 'maxRadius', 'freeTrialDays', 'expansionIntervalMinutes',
        'referralServices', 'referralMaxOff'
    ];
    const booleanFields = ['maintenanceMode', 'referralEnabled'];

    Object.keys(body).forEach(key => {
        let val = body[key];
        const path = mapping[key];
        
        if (path) {
            // Numeric casting
            if (numericFields.includes(key) && typeof val === 'string') {
                val = parseFloat(val) || 0;
            }
            // Boolean casting
            if (booleanFields.includes(key)) {
                val = val === true || val === 'true';
            }
            // Array casting (topupPresets)
            if (key === 'topupPresets' && typeof val === 'string') {
                val = val.split(',').map(v => parseFloat(v.trim())).filter(v => !isNaN(v));
            }

            update[path] = val;

            // Mirror fee and GST configurations to serviceJobFee & shopOrderFee
            if (key === 'feeMinAmount') {
                update['serviceJobFee.minFee'] = val;
            } else if (key === 'feeThreshold') {
                update['serviceJobFee.threshold'] = val;
            } else if (key === 'feePercentage') {
                update['serviceJobFee.percentage'] = val;
                update['serviceJobFee.percentAboveThreshold'] = val;
                update['fees.percentAboveThreshold'] = val;
            } else if (key === 'gstPercentage') {
                update['serviceJobFee.gstPercent'] = val;
                update['shopOrderFee.gstPercent'] = val;
            } else if (key === 'feeType') {
                const upper = String(val).toUpperCase();
                update['serviceJobFee.mode'] = (upper === 'PERCENT' || upper === 'PERCENTAGE') ? 'PERCENTAGE'
                    : (upper === 'FIXED' || upper === 'FLAT') ? 'FIXED' : 'TIERED';
            } else if (key === 'feeAmount') {
                update['serviceJobFee.fixedFee'] = val;
            }
        }
    });

    return update;
};

exports.getSettings = catchAsync(async (req, res) => {
    // Not from the cache: 'app_settings' holds the plain document there, without the flat fields this page shows
    let settings = await AppSettings.findOne({ isSingleton: 'CONFIG' });
    if (!settings) {
        settings = await AppSettings.create({ 
            isSingleton: 'CONFIG', 
            subscriptionPlans: DEFAULT_SUBSCRIPTION_PLANS,
            faqs: DEFAULT_FAQS
        });
    } else {
        let modified = false;
        if (!settings.subscriptionPlans || settings.subscriptionPlans.length === 0) {
            settings.subscriptionPlans = DEFAULT_SUBSCRIPTION_PLANS;
            modified = true;
        }
        if (!isFaqListValid(settings.faqs)) {
            settings.faqs = DEFAULT_FAQS;
            modified = true;
        }
        if (modified) {
            await settings.save();
        }
    }

    return successResponse(res, flattenSettings(settings), 'Settings fetched successfully');
});

// Settings the mobile app may read without logging in. Built in one place so the
// cache pre-warm in updateSettings can never drift from getPublicSettings.
const buildPublicSettings = (settings) => ({
    subscriptionPlans: (settings.subscriptionPlans && settings.subscriptionPlans.length > 0) ? settings.subscriptionPlans : DEFAULT_SUBSCRIPTION_PLANS,
    maintenanceMode: settings.maintenance?.mode || false,
    maintenanceMsg: settings.maintenance?.message || '',
    appName: settings.branding?.appName || 'Kwickly',
    supportPhone: settings.support?.phone || '',
    supportEmail: settings.support?.email || 'support@kwickly.com',
    logoUrl: settings.branding?.logoUrl || '',
    iconUrl: settings.branding?.iconUrl || '',
    maxRadius: settings.radius?.maxKm || 25,
    searchRadius: settings.radius?.maxKm || 25,
    expansionIntervalMinutes: settings.radius?.expansionIntervalMinutes || 1,
    freeTrialDays: settings.subscription?.freeTrialDays || 14,
    // Fee rules, so app-side totals match what the server will charge
    serviceJobFee: {
        mode: settings.serviceJobFee?.mode || 'TIERED',
        threshold: settings.serviceJobFee?.threshold ?? 500,
        minFee: settings.serviceJobFee?.minFee ?? 50,
        percentAboveThreshold: settings.serviceJobFee?.percentAboveThreshold ?? 12,
        percentage: settings.serviceJobFee?.percentage ?? 12,
        fixedFee: settings.serviceJobFee?.fixedFee ?? 50,
        gstPercent: settings.serviceJobFee?.gstPercent ?? 18
    },
    shopOrderFee: {
        mode: settings.shopOrderFee?.mode || 'PERCENTAGE',
        percentage: settings.shopOrderFee?.percentage ?? 5,
        minFee: settings.shopOrderFee?.minFee ?? 10,
        fixedFee: settings.shopOrderFee?.fixedFee ?? 10,
        gstPercent: settings.shopOrderFee?.gstPercent ?? 18
    },
    appUpdate: {
        latest: settings.appUpdate?.latest || '',
        min: settings.appUpdate?.min || '',
        message: settings.appUpdate?.message || '',
        link: settings.referral?.appLink || '',
        iosLink: settings.appUpdate?.iosLink || ''
    },
    termsOfService: settings.legal?.termsOfService || DEFAULT_TERMS_OF_SERVICE,
    privacyPolicy: settings.legal?.privacyPolicy || DEFAULT_PRIVACY_POLICY,
    faqs: isFaqListValid(settings.faqs) ? settings.faqs : DEFAULT_FAQS
});

exports.getPublicSettings = catchAsync(async (req, res) => {
    const cachedData = await getCache('public_settings');
    if (cachedData && cachedData.shopOrderFee && cachedData.appUpdate && cachedData.supportPhone !== undefined && isFaqListValid(cachedData.faqs)) {
        return successResponse(res, cachedData, 'Public settings from cache');
    }

    let settings = await AppSettings.findOne({ isSingleton: 'CONFIG' });
    if (!settings) {
        settings = await AppSettings.create({ 
            isSingleton: 'CONFIG', 
            subscriptionPlans: DEFAULT_SUBSCRIPTION_PLANS,
            faqs: DEFAULT_FAQS
        });
    } else {
        let modified = false;
        if (!settings.subscriptionPlans || settings.subscriptionPlans.length === 0) {
            settings.subscriptionPlans = DEFAULT_SUBSCRIPTION_PLANS;
            modified = true;
        }
        if (!isFaqListValid(settings.faqs)) {
            settings.faqs = DEFAULT_FAQS;
            modified = true;
        }
        if (modified) {
            await settings.save();
        }
    }

    const publicSettings = buildPublicSettings(settings);

    await setCache('public_settings', publicSettings, 86400);
    return successResponse(res, publicSettings, 'Public settings fetched');
});

/**
 * @desc Public platform stats for the app's welcome screen — real counts only.
 *       Each value is computed from the database; nothing is padded or rounded up.
 * @route GET /api/v1/settings/public/stats
 */
exports.getPublicStats = catchAsync(async (req, res) => {
    const CACHE_KEY = 'public_platform_stats';
    const cachedData = await getCache(CACHE_KEY);
    if (cachedData) return successResponse(res, cachedData, 'Public stats from cache');

    const Category = require('../category/category.model');
    const Customer = require('../customer/customer.model');
    const Job = require('../job/job.model');

    const [categories, customers, ratingAgg] = await Promise.all([
        Category.countDocuments({ active: { $ne: false } }),
        Customer.countDocuments({ role: 'CUSTOMER', isDeleted: { $ne: true } }),
        Job.aggregate([
            { $match: { 'rating.score': { $gt: 0 } } },
            { $group: { _id: null, average: { $avg: '$rating.score' }, count: { $sum: 1 } } }
        ])
    ]);

    const ratingRow = ratingAgg[0];
    const stats = {
        categories,
        customers,
        averageRating: ratingRow ? Math.round(ratingRow.average * 10) / 10 : 0,
        ratingCount: ratingRow ? ratingRow.count : 0
    };

    await setCache(CACHE_KEY, stats, 3600);
    return successResponse(res, stats, 'Public stats fetched');
});

exports.getBranding = catchAsync(async (req, res) => {
    const cachedData = await getCache('app_branding');
    if (cachedData) return successResponse(res, cachedData, 'Branding from cache');

    let settings = await AppSettings.findOne({ isSingleton: 'CONFIG' }).lean();
    if (!settings) {
        settings = await AppSettings.create({ isSingleton: 'CONFIG' });
    }

    const branding = {
        appName: settings.branding?.appName || 'Kwickly',
        logoUrl: settings.branding?.logoUrl || '',
        iconUrl: settings.branding?.iconUrl || ''
    };
    
    await setCache('app_branding', branding, 86400); 
    return successResponse(res, branding, 'Branding fetched successfully');
});

/** A wrong "oldest version" would lock everyone out of the app. Returns what is wrong, or null. */
const updateProblem = (body, saved) => {
    const now = {
        latest: saved?.appUpdate?.latest, min: saved?.appUpdate?.min,
        link: saved?.referral?.appLink, iosLink: saved?.appUpdate?.iosLink
    };
    const { latestVersion: latest = now.latest, minVersion: min = now.min, appLink: link = now.link, iosLink = now.iosLink } = body;
    if (!min) return null;
    if (!latest || isOlder(latest, min)) return 'The oldest allowed version cannot be newer than the newest version.';
    if (!link && !iosLink) return 'Add the download link first. Without it, people could not update and could not use the app.';
    return null;
};

exports.updateSettings = catchAsync(async (req, res) => {
    if (['latestVersion', 'minVersion', 'appLink', 'iosLink'].some((key) => req.body[key] !== undefined)) {
        const problem = updateProblem(req.body, await AppSettings.findOne({ isSingleton: 'CONFIG' }).select('appUpdate referral').lean());
        if (problem) return errorResponse(res, problem, StatusCodes.BAD_REQUEST);
    }
    const updatePaths = mapFlatToNested(req.body);
    
    // Explicitly pass through complex arrays that shouldn't be flattened
    if (req.body.subscriptionPlans) {
        updatePaths.subscriptionPlans = req.body.subscriptionPlans;
    } else if (req.body.freeTrialDays !== undefined) {
        const days = Number(req.body.freeTrialDays) || 14;
        const current = await AppSettings.findOne({ isSingleton: 'CONFIG' }).lean();
        if (current?.subscriptionPlans?.length) {
            updatePaths.subscriptionPlans = current.subscriptionPlans.map(p => {
                if (p.id === 'worker_trial' || p.name === 'Free Trial' || p.label === 'Free Trial') {
                    return {
                        ...p,
                        durationDays: days,
                        features: [`${days} Days Free Platform Access`, 'Receive Service Requests', 'Standard Support']
                    };
                }
                return p;
            });
        }
    }
    if (req.body.faqs) {
        updatePaths.faqs = req.body.faqs;
    }
    
    const settings = await AppSettings.findOneAndUpdate(
        { isSingleton: 'CONFIG' },
        { $set: updatePaths },
        { returnDocument: 'after', upsert: true }
    );
    
    await delCache(CACHE_KEY);
    await delCache('app_branding');
    await delCache('admin_dashboard_stats');

    // Immediately pre-warm public_settings in Redis with fresh database values
    const publicSettings = buildPublicSettings(settings);
    await setCache('public_settings', publicSettings, 86400);

    triggerDashboardUpdate();

    logAdminActivity('UPDATE', 'SETTINGS', req.user?._id, 'Platform Settings Updated', 'Admin updated core platform settings', req.user?._id);

    // If subscription plans were updated, notify the respective users
    if (req.body.subscriptionPlans) {
        // Send a broadcast notification about plan updates to Workers
        await Notification.create({
            userId: null,
            title: 'Subscription Plans Updated',
            message: 'We have updated our subscription plans. Check out the new benefits in the app!',
            type: 'BROADCAST',
            action: 'UPDATE',
            entityType: 'SETTINGS',
            targetRole: 'WORKER'
        });

        // Send a broadcast notification about plan updates to Shops
        await Notification.create({
            userId: null,
            title: 'Subscription Plans Updated',
            message: 'We have updated our subscription plans. Check out the new benefits in the app!',
            type: 'BROADCAST',
            action: 'UPDATE',
            entityType: 'SETTINGS',
            targetRole: 'SHOP'
        });

        const { emitToAll } = require('../../helpers/socket.helper');
        emitToAll('NEW_NOTIFICATION', {
            title: 'Subscription Plans Updated',
            message: 'We have updated our subscription plans. Check out the new benefits in the app!',
            targetRole: 'WORKER',
            action: 'UPDATE',
            entityType: 'SETTINGS'
        });
        emitToAll('NEW_NOTIFICATION', {
            title: 'Subscription Plans Updated',
            message: 'We have updated our subscription plans. Check out the new benefits in the app!',
            targetRole: 'SHOP',
            action: 'UPDATE',
            entityType: 'SETTINGS'
        });
    }

    return successResponse(res, flattenSettings(settings), 'Settings updated successfully');
});

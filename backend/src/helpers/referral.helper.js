const crypto = require('crypto');
const Customer = require('../modules/customer/customer.model');
const Job = require('../modules/job/job.model');
const SettingsService = require('../modules/settings/settings.service');
const { delCache } = require('./redis.helper');
const { notifyUser } = require('./notifyUser.helper');
const logger = require('./logger.helper');

// Refer & Earn: a customer invites a new customer. When the friend's first service is paid, both get Kwickly's
// own fee off on their next services. The worker always gets the full quote; no money enters any wallet.

const referralConfig = (settings) => ({
    enabled: settings?.referral?.enabled !== false,
    services: settings?.referral?.services ?? 2,   // services each of the two gets
    maxOff: settings?.referral?.maxOff ?? 100,     // most fee (₹, before GST) taken off one service
    appLink: settings?.referral?.appLink || ''
});

const PAID_STATUSES = ['PAID', 'CLOSED'];
// No 0/O or 1/I/L: codes are read out and typed by hand
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');

const getOrCreateCode = async (userId) => {
    for (let i = 0; i < 5; i++) {
        const me = await Customer.findById(userId).select('referral.code').lean();
        if (me?.referral?.code) return me.referral.code;
        try {
            await Customer.updateOne({ _id: userId, 'referral.code': { $exists: false } }, { $set: { 'referral.code': newCode() } });
        } catch (err) {
            if (err.code !== 11000) throw err; // taken by someone else: try another
        }
    }
    throw new Error('Could not create a referral code');
};

/** Fee-off services this customer still has. A cancelled job gives its one back by itself, as it is not counted. */
const servicesLeft = async (customerId, exceptJobId) => {
    const me = await Customer.findById(customerId).select('referral.services').lean();
    const earned = me?.referral?.services || 0;
    if (!earned) return 0;
    const used = await Job.countDocuments({
        customerId,
        'payment.feeOff': { $gt: 0 },
        status: { $ne: 'CANCELLED' },
        ...(exceptJobId ? { _id: { $ne: exceptJobId } } : {})
    });
    return Math.max(0, earned - used);
};

/** The most fee (₹) that can come off this job: what it was hired with, or what the offer gives now. */
const feeOffFor = async (job, settings) => {
    if (job.workerId) return job.payment?.feeOff || 0;
    return (await servicesLeft(job.customerId, job._id)) > 0 ? referralConfig(settings).maxOff : 0;
};

/** Saves who invited this customer. Returns null when saved, else the reason to show. */
const addFriendCode = async (userId, typed) => {
    const settings = await SettingsService.getAppSettings();
    if (!referralConfig(settings).enabled) return 'The refer offer is closed right now.';

    const code = String(typed || '').trim().toUpperCase();
    const friend = /^[A-Z0-9]{6}$/.test(code)
        ? await Customer.findOne({ 'referral.code': code, role: 'CUSTOMER', isDeleted: { $ne: true }, isSuspended: { $ne: true } })
            .select('_id referral.referredBy').lean()
        : null;
    if (!friend) return 'This referral code is not right. Please check it with your friend.';
    if (String(friend._id) === String(userId)) return 'You cannot use your own referral code.';
    if (String(friend.referral?.referredBy || '') === String(userId)) return 'You invited this friend, so you cannot use their code.';
    if (await Job.exists({ customerId: userId, status: { $in: PAID_STATUSES } })) {
        return 'A referral code works only before your first paid service.';
    }
    const saved = await Customer.updateOne(
        { _id: userId, role: 'CUSTOMER', 'referral.referredBy': { $exists: false } },
        { $set: { 'referral.referredBy': friend._id } }
    );
    return saved.modifiedCount ? null : 'You have already added a referral code.';
};

/**
 * Called after a job is paid. The first paid service of an invited customer gives the offer to both, once.
 * Never throws: the payment is already done.
 */
const rewardReferral = async (customerId) => {
    try {
        const { enabled, services } = referralConfig(await SettingsService.getAppSettings());
        if (!enabled || !(services > 0)) return;
        const friend = await Customer.findOneAndUpdate(
            { _id: customerId, 'referral.referredBy': { $exists: true }, 'referral.rewardedAt': { $exists: false } },
            { $set: { 'referral.rewardedAt': new Date() }, $inc: { 'referral.services': services } },
            { returnDocument: 'after' }
        ).select('name referral').lean();
        if (!friend) return;
        const inviterId = friend.referral.referredBy;
        await Customer.updateOne({ _id: inviterId }, { $inc: { 'referral.services': services } });

        for (const [userId, message] of [
            [customerId, `Your first service is done. Kwickly's fee is off on your next ${services} services.`],
            [inviterId, `${friend.name || 'Your friend'} finished their first service. Kwickly's fee is off on your next ${services} services.`]
        ]) {
            await delCache(`session:${userId}`);
            notifyUser({
                userId,
                title: 'Refer & Earn offer unlocked 🎁',
                message,
                action: 'UPDATE',
                entityType: 'CUSTOMER',
                entityId: userId,
                targetRole: 'CUSTOMER'
            });
        }
    } catch (err) {
        logger.error(`[Referral] Reward after a paid job of ${customerId} failed: ${err.message}`);
    }
};

/** What the Refer & Earn screen shows */
const referralSummary = async (userId) => {
    const config = referralConfig(await SettingsService.getAppSettings());
    const [code, me, left, joined, done, paidBefore] = await Promise.all([
        getOrCreateCode(userId),
        Customer.findById(userId).select('referral').lean(),
        servicesLeft(userId),
        Customer.countDocuments({ 'referral.referredBy': userId }),
        Customer.countDocuments({ 'referral.referredBy': userId, 'referral.rewardedAt': { $exists: true } }),
        Job.exists({ customerId: userId, status: { $in: PAID_STATUSES } })
    ]);
    return {
        ...config,
        code,
        left,
        friendsJoined: joined,
        friendsDone: done,
        canAddCode: config.enabled && !me?.referral?.referredBy && !paidBefore
    };
};

/** Once after an update: the Help answer saved earlier promised wallet cash. An answer the admin wrote stays. */
const correctReferralFaq = async () => {
    const AppSettings = require('../modules/settings/settings.model');
    const { REFERRAL_ANSWER, OLD_REFERRAL_ANSWER } = require('../constants/legal');
    const changed = await AppSettings.updateOne(
        { isSingleton: 'CONFIG', 'faqs.answer': OLD_REFERRAL_ANSWER },
        { $set: { 'faqs.$.answer': REFERRAL_ANSWER } }
    );
    if (changed.modifiedCount) await Promise.all([delCache('app_settings'), delCache('public_settings')]);
};

module.exports = { correctReferralFaq, referralConfig, feeOffFor, addFriendCode, rewardReferral, referralSummary };

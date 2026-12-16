const { Promotion, UserPromoUsage } = require('../modules/promotion/promotion.model');
const { acquireLock, releaseLock } = require('./redis.helper');

/**
 * Atomically claims one usage slot for (promo, userId) against both per-user
 * and global promotion limits. Serialized with Redis lock AND backed by a
 * unique (promoId, userId, useIndex) partial MongoDB index so concurrent
 * requests cannot exceed maxUsesPerUser even when Redis is unavailable.
 */
async function claimPromoUse({ promo, userId, sessOpts = {} }) {
    const lockKey = `promo_claim:${promo._id}:${userId}`;
    const lockToken = await acquireLock(lockKey, 5);

    try {
        const session = sessOpts?.session || null;
        let claimedUsage = null;

        if (promo.maxUsesPerUser && promo.maxUsesPerUser > 0) {
            let slot = (await UserPromoUsage.countDocuments({ promoId: promo._id, userId }).session(session)) + 1;
            while (slot <= promo.maxUsesPerUser) {
                try {
                    const [created] = await UserPromoUsage.create(
                        [{ promoId: promo._id, userId, useIndex: slot }],
                        sessOpts
                    );
                    claimedUsage = created;
                    break;
                } catch (err) {
                    if (err.code === 11000) {
                        slot += 1;
                        continue;
                    }
                    throw err;
                }
            }

            if (!claimedUsage) {
                return { ok: false, reason: 'You have reached the usage limit for this promo code' };
            }
        } else {
            const [created] = await UserPromoUsage.create([{ promoId: promo._id, userId }], sessOpts);
            claimedUsage = created;
        }

        const incremented = await Promotion.findOneAndUpdate(
            {
                _id: promo._id,
                isActive: true,
                $or: [
                    { maxUsesTotal: { $exists: false } },
                    { maxUsesTotal: { $in: [null, 0] } },
                    { $expr: { $lt: ['$usesCount', '$maxUsesTotal'] } }
                ]
            },
            { $inc: { usesCount: 1 } },
            { returnDocument: 'after', ...sessOpts }
        );

        if (!incremented) {
            await UserPromoUsage.deleteOne({ _id: claimedUsage._id }, sessOpts).catch(() => {});
            return { ok: false, reason: 'Promo code usage limit reached' };
        }

        return { ok: true, usageId: claimedUsage._id };
    } finally {
        if (lockToken) await releaseLock(lockKey, lockToken);
    }
}

/**
 * Server-side eligibility that must hold at redemption time (the client-side validate call can
 * be skipped, and its role is client-supplied). Returns a user-facing reason, or null if eligible.
 * Only the unambiguous scoping rules are enforced here: start date and applicable roles.
 */
function promoIneligibleReason(promo, { role, now = new Date() } = {}) {
    if (promo.startAt && new Date(promo.startAt) > now) {
        return 'This promo code is not active yet';
    }
    if (Array.isArray(promo.applicableRoles) && promo.applicableRoles.length > 0 && !promo.applicableRoles.includes(role)) {
        return 'This promo code is not available for your account type';
    }
    return null;
}

module.exports = { claimPromoUse, promoIneligibleReason };

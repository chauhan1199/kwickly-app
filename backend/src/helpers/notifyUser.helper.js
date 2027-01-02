/**
 * notifyUser — Triple-redundancy notification system.
 * 1. Persists to DB (in-app bell icon)
 * 2. Emits real-time socket event to user's room
 * 3. Sends FCM push notification if user has a device token
 *
 * @param {Object} params
 * @param {string} params.userId      - Target user _id
 * @param {string} params.title       - Short title
 * @param {string} params.message     - Longer body text
 * @param {string} params.action      - From the Notification.action enum
 * @param {string} params.entityType  - From the Notification.entityType enum
 * @param {string} [params.entityId]  - Optional reference _id
 * @param {string} [params.targetRole] - 'CUSTOMER' | 'WORKER' | 'SHOP' (default 'CUSTOMER')
 */
const Notification = require('../modules/notification/notification.model');
const logger = require('./logger.helper');

const notifyUser = async (params = {}) => {
    let {
        userId,
        title,
        message,
        action,
        type,
        entityType,
        entityId,
        referenceId,
        targetRole = 'CUSTOMER'
    } = params;

    // Harmonize legacy parameter aliases
    action = action || type || 'WALLET_CREDIT';
    entityType = entityType || (String(action).startsWith('JOB') ? 'JOB' : String(action).startsWith('ORDER') ? 'ORDER' : 'WALLET');
    entityId = entityId || referenceId || undefined;

    let notification = null;

    // ── 1. Persist to Database ────────────────────────────────────────────────
    try {
        notification = await Notification.create({
            userId,
            title,
            message,
            type: 'DIRECT',
            action,
            entityType,
            entityId,
            targetRole
        });
    } catch (err) {
        // Fallback with generic entityType if specific enum failed
        try {
            notification = await Notification.create({
                userId,
                title,
                message,
                type: 'DIRECT',
                action: 'OTHER',
                entityType: 'OTHER',
                targetRole
            });
        } catch (innerErr) {
            logger.error('[notifyUser] Failed to create DB notification:', innerErr.message);
        }
    }

    // ── 2. Real-time Socket Push ──────────────────────────────────────────────
    try {
        const { emitToUser } = require('./socket.helper');
        emitToUser(String(userId), 'NEW_NOTIFICATION', {
            _id: notification?._id,
            title,
            message,
            action,
            entityType,
            entityId,
            targetRole,
            createdAt: new Date()
        });
    } catch (err) {
        logger.error('[notifyUser] Socket emit failed:', err.message);
    }

    // ── 3. FCM Push Notification ──────────────────────────────────────────────
    try {
        const Customer = require('../modules/customer/customer.model');
        const user = await Customer.findById(userId).select('+fcmToken').lean();

        if (user?.fcmToken) {
            await sendFCMPush(user.fcmToken, title, message, {
                targetRole,
                action,
                entityType,
                entityId: entityId ? String(entityId) : undefined,
                notificationId: notification?._id ? String(notification._id) : undefined
            });
        }
    } catch (err) {
        logger.error('[notifyUser] FCM push failed:', err.message);
    }
};

/**
 * notifyNewJob — Tell nearby workers about a new job: bell, in-app banner and phone push,
 * so a worker hears about it on any screen and also with the app closed.
 * A job is broadcast again each time its search radius grows; a worker is told only once.
 */
const notifyNewJob = async (job, workerIds = []) => {
    try {
        const told = await Notification.distinct('userId', {
            userId: { $in: workerIds },
            action: 'NEW_JOB',
            entityId: job._id
        });
        const skip = new Set([...told, job.preferredWorkerId].filter(Boolean).map(String)); // the chosen worker got a direct request
        const targets = workerIds.filter(id => !skip.has(String(id)));

        const service = job.subcategory ? `${job.category} (${job.subcategory})` : job.category;
        const place = [job.addressDetails?.area, job.addressDetails?.city].filter(Boolean).join(', ');

        for (let i = 0; i < targets.length; i += 20) {
            await Promise.all(targets.slice(i, i + 20).map(userId => notifyUser({
                userId,
                title: 'New Job Near You!',
                message: `${service}${place ? ' in ' + place : ''}. Open the app and send your quote.`,
                action: 'NEW_JOB',
                entityType: 'JOB',
                entityId: job._id,
                targetRole: 'WORKER'
            })));
        }
    } catch (err) {
        logger.error('[notifyNewJob] Failed:', err.message);
    }
};

const PUSH_TIMEOUT_MS = 10000;
const JOB_PUSH_TTL = '1800s'; // a phone that comes back online later must not ring for an old job

/** The Firebase service account from FIREBASE_SERVICE_ACCOUNT (the JSON itself, or that JSON in base64) */
const getServiceAccount = () => {
    const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
    if (!raw) return null;
    try {
        const account = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
        if (account.project_id && account.client_email && account.private_key) return account;
    } catch { /* reported below */ }
    logger.error('[FCM] FIREBASE_SERVICE_ACCOUNT is not a valid service account JSON');
    return null;
};

let accessToken = { value: null, expiresAt: 0, email: null };
const getAccessToken = async (account) => {
    if (accessToken.value && accessToken.email === account.client_email && Date.now() < accessToken.expiresAt) {
        return accessToken.value;
    }
    const assertion = require('jsonwebtoken').sign(
        { scope: 'https://www.googleapis.com/auth/firebase.messaging' },
        account.private_key,
        { algorithm: 'RS256', issuer: account.client_email, audience: 'https://oauth2.googleapis.com/token', expiresIn: 3600 }
    );
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
        signal: AbortSignal.timeout(PUSH_TIMEOUT_MS)
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) throw new Error(`Google sign-in failed (${res.status}) ${body.error || ''}`);
    accessToken = {
        value: body.access_token,
        expiresAt: Date.now() + ((body.expires_in || 3600) - 300) * 1000,
        email: account.client_email
    };
    return accessToken.value;
};

const postToFcm = async (account, payload) => fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await getAccessToken(account)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS)
});

/** FCM HTTP v1. A device that no longer has the app is forgotten; only then it returns 'UNREGISTERED'. */
const sendViaServiceAccount = async (account, fcmToken, title, body, data) => {
    const res = await postToFcm(account, {
        message: {
            token: fcmToken,
            notification: { title, body },
            data,
            android: {
                priority: 'HIGH',
                ...(data.action === 'NEW_JOB' || data.action === 'DIRECT_JOB_REQUEST' ? { ttl: JOB_PUSH_TTL } : {}),
                notification: { sound: 'default', channel_id: 'kwickly_notifications' }
            },
            apns: { payload: { aps: { sound: 'default', badge: 1 } } }
        }
    });
    if (res.ok) return;

    const error = (await res.json().catch(() => ({}))).error || {};
    if (res.status === 401) accessToken = { value: null, expiresAt: 0, email: null };
    if ((error.details || []).some(d => d.errorCode === 'UNREGISTERED')) {
        const Customer = require('../modules/customer/customer.model');
        await Customer.updateMany({ fcmToken }, { $unset: { fcmToken: 1 } });
        return 'UNREGISTERED';
    }
    throw new Error(`${res.status} ${error.status || ''} ${error.message || ''}`);
};

/**
 * For the admin's test button. Without a phone it only asks Google to accept the key (nothing is sent);
 * with one it sends a real push. Returns null when it worked, else the reason to show.
 */
const testPush = async (fcmToken) => {
    if (!(process.env.FIREBASE_SERVICE_ACCOUNT || '').trim()) {
        return 'The Firebase key is not on the server. Add FIREBASE_SERVICE_ACCOUNT in Render and save.';
    }
    const account = getServiceAccount();
    if (!account) return 'The Firebase key on the server is incomplete. Paste the whole JSON file again in Render.';
    accessToken = { value: null, expiresAt: 0, email: null }; // a key deleted in Firebase must not pass on an old sign-in
    try {
        if (fcmToken) {
            const gone = await sendViaServiceAccount(account, fcmToken, 'Kwickly test', 'Notifications are working on this phone.', { action: 'UPDATE' });
            return gone ? 'The app is no longer on this phone. Install it, sign in again and retry.' : null;
        }
        const res = await postToFcm(account, { validate_only: true, message: { topic: 'kwickly_test', notification: { title: 'Kwickly test', body: 'Test' } } });
        if (res.ok) return null;
        const error = (await res.json().catch(() => ({}))).error || {};
        throw new Error(`${res.status} ${error.status || ''} ${error.message || ''}`);
    } catch (err) {
        logger.error('[FCM] Test failed: ' + err.message);
        return `Firebase did not accept it: ${err.message}`;
    }
};

/**
 * sendFCMPush — Send push notification via Firebase Cloud Messaging
 * Uses the FCM HTTP v1 API with FIREBASE_SERVICE_ACCOUNT; without it, the Firebase Admin SDK
 * (if initialized) or the legacy API as fallback
 */
const sendFCMPush = async (fcmToken, title, body, data = {}) => {
    if (!fcmToken) return;

    // Sanitize data — FCM only accepts string values
    const sanitizedData = Object.fromEntries(
        Object.entries(data)
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => [k, String(v)])
    );

    const account = getServiceAccount();
    if (account) {
        try {
            await sendViaServiceAccount(account, fcmToken, title, body, sanitizedData);
        } catch (err) {
            logger.error('[FCM] Push failed: ' + err.message);
        }
        return;
    }

    // Try Firebase Admin SDK next
    try {
        const admin = getFirebaseAdmin();
        if (admin) {
            await admin.messaging().send({
                token: fcmToken,
                notification: { title, body },
                data: sanitizedData,
                android: {
                    priority: 'high',
                    notification: { sound: 'default', channelId: 'kwickly_notifications' }
                },
                apns: {
                    payload: { aps: { sound: 'default', badge: 1 } }
                }
            });
            return;
        }
    } catch (err) {
        logger.error('[FCM] Admin SDK send failed:', err.message);
    }

    // Fallback: Legacy FCM HTTP API
    const serverKey = process.env.FCM_SERVER_KEY;
    if (!serverKey || serverKey === 'firebase_cloud_messaging_server_key') return;

    try {
        const https = require('https');
        const payload = JSON.stringify({
            to: fcmToken,
            notification: { title, body, sound: 'default' },
            data: sanitizedData,
            priority: 'high'
        });

        await new Promise((resolve, reject) => {
            const req = https.request({
                hostname: 'fcm.googleapis.com',
                path: '/fcm/send',
                method: 'POST',
                headers: {
                    'Authorization': `key=${serverKey}`,
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(payload)
                }
            }, (res) => {
                res.on('data', () => {});
                res.on('end', resolve);
            });
            req.on('error', reject);
            req.write(payload);
            req.end();
        });
    } catch (err) {
        logger.error('[FCM] Legacy HTTP send failed:', err.message);
    }
};

/**
 * Initialize Firebase Admin SDK (lazy singleton)
 */
let firebaseAdminApp = null;
const getFirebaseAdmin = () => {
    if (firebaseAdminApp) return firebaseAdminApp;

    const projectId = process.env.FIREBASE_PROJECT_ID;
    if (!projectId || projectId === 'your_firebase_project_id') return null;

    try {
        const admin = require('firebase-admin');
        if (admin.apps.length > 0) {
            firebaseAdminApp = admin.apps[0];
            return firebaseAdminApp;
        }

        // Initialize with application default credentials or service account
        firebaseAdminApp = admin.initializeApp({
            credential: admin.credential.applicationDefault(),
            projectId
        });

        logger.info('[Firebase] Admin SDK initialized for project: ' + projectId);
        return firebaseAdminApp;
    } catch (err) {
        // firebase-admin not installed or credentials not configured — graceful fallback
        logger.warn('[Firebase] Admin SDK not available:', err.message);
        return null;
    }
};

module.exports = { notifyUser, notifyNewJob, sendFCMPush, testPush };

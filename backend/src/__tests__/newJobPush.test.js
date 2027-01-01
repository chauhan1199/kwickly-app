/** Nearby workers hear about a new job through the bell and a phone push, also with the app closed. */
const { setup, teardown, clearCollections } = require('./testSetup');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../app');
const Customer = require('../modules/customer/customer.model');
const Notification = require('../modules/notification/notification.model');
const { notifyNewJob, notifyUser } = jest.requireActual('../helpers/notifyUser.helper');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const account = { project_id: 'kwickly-test', client_email: 'push@kwickly-test.iam.gserviceaccount.com', private_key: privateKey };
const savedAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
const realFetch = global.fetch;
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
let fcmReply;
const pushes = () => global.fetch.mock.calls.filter(([url]) => url.includes('fcm.googleapis.com')).map(([url, o]) => ({ url, auth: o.headers.Authorization, ...JSON.parse(o.body).message }));

let n = 0;
const worker = (fcmToken) => Customer.create({ name: 'Worker', phone: `98765${String(10000 + n++)}`, role: 'WORKER', ...(fcmToken ? { fcmToken } : {}) });
const newJob = (extra) => ({ _id: new mongoose.Types.ObjectId(), category: 'Plumbing', subcategory: 'Tap Repair', addressDetails: { fullAddress: 'Flat 12, Secret Tower', area: 'Satellite', city: 'Ahmedabad' }, ...extra });

beforeAll(setup);
afterAll(async () => {
    if (savedAccount === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT; else process.env.FIREBASE_SERVICE_ACCOUNT = savedAccount;
    global.fetch = realFetch;
    await teardown();
});
beforeEach(async () => {
    await clearCollections();
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(account);
    fcmReply = () => json(200, { name: 'x' });
    global.fetch = jest.fn(async (url, o) => (url.includes('oauth2') ? json(200, { access_token: 'ya29', expires_in: 3600 }) : fcmReply(url, o)));
});

it('signs in with the service account and sends the push to every worker who has a phone registered', async () => {
    const [a, b, c] = [await worker('tok-a'), await worker('tok-b'), await worker()];
    const job = newJob();
    await notifyNewJob(job, [a, b, c].map((w) => String(w._id)));

    const login = global.fetch.mock.calls.find(([url]) => url.includes('oauth2'));
    const claims = jwt.verify(login[1].body.get('assertion'), publicKey, { algorithms: ['RS256'] });
    expect(claims).toMatchObject({ iss: account.client_email, aud: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/firebase.messaging' });

    const sent = pushes();
    expect(sent.map((p) => p.token).sort()).toEqual(['tok-a', 'tok-b']);
    expect(sent[0]).toMatchObject({
        url: 'https://fcm.googleapis.com/v1/projects/kwickly-test/messages:send', auth: 'Bearer ya29',
        data: { action: 'NEW_JOB', entityType: 'JOB', entityId: String(job._id), targetRole: 'WORKER' },
        android: { priority: 'HIGH', ttl: '1800s', notification: { channel_id: 'kwickly_notifications' } }
    });
    expect(sent[0].notification.body).toContain('Plumbing (Tap Repair) in Satellite, Ahmedabad');
    expect(JSON.stringify(sent)).not.toContain('Secret Tower');
    expect(await Notification.countDocuments({ action: 'NEW_JOB', entityId: job._id, targetRole: 'WORKER' })).toBe(3);
});

it('a wider search round tells only the workers who were not told yet', async () => {
    const [a, b, chosen] = [await worker('tok-a'), await worker('tok-b'), await worker('tok-c')];
    const job = newJob({ preferredWorkerId: chosen._id });
    await notifyNewJob(job, [String(a._id), String(chosen._id)]);
    await notifyNewJob(job, [String(a._id), String(b._id), String(chosen._id)]);
    expect(pushes().map((p) => p.token)).toEqual(['tok-a', 'tok-b']);
});

it('forgets a phone that no longer has the app, and keeps it on any other error', async () => {
    const a = await worker('tok-a');
    const token = async () => (await Customer.findById(a._id).select('+fcmToken').lean()).fcmToken;
    fcmReply = () => json(503, { error: { status: 'UNAVAILABLE' } });
    await notifyNewJob(newJob(), [String(a._id)]);
    expect(await token()).toBe('tok-a');
    fcmReply = () => json(404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } });
    await notifyNewJob(newJob(), [String(a._id)]);
    expect(await token()).toBeUndefined();
});

it('accepts the account in base64; without one the bell still works', async () => {
    const a = await worker('tok-a');
    process.env.FIREBASE_SERVICE_ACCOUNT = Buffer.from(JSON.stringify(account)).toString('base64');
    await notifyNewJob(newJob(), [String(a._id)]);
    expect(pushes()).toHaveLength(1);
    for (const bad of ['', '{broken']) {
        process.env.FIREBASE_SERVICE_ACCOUNT = bad;
        await notifyNewJob(newJob(), [String(a._id)]);
    }
    expect(pushes()).toHaveLength(1);
    expect(await Notification.countDocuments({ userId: a._id, action: 'NEW_JOB' })).toBe(3);
});

it('keeps the job on a direct request notification', async () => {
    const a = await worker();
    const jobId = new mongoose.Types.ObjectId();
    await notifyUser({ userId: a._id, title: 't', message: 'm', action: 'DIRECT_JOB_REQUEST', entityType: 'JOB', entityId: jobId, targetRole: 'WORKER' });
    expect(await Notification.findOne({ userId: a._id }).lean()).toMatchObject({ action: 'DIRECT_JOB_REQUEST', entityId: jobId });
});

it('a phone belongs to the account that signed in last', async () => {
    const [a, b] = [await worker('same-phone'), await worker()];
    const token = jwt.sign({ id: b._id, role: 'WORKER' }, process.env.JWT_SECRET);
    const res = await request(app).post('/api/v1/notifications/push-token').set('Authorization', `Bearer ${token}`).send({ fcmToken: 'same-phone' });
    expect(res.status).toBe(200);
    const has = async (w) => (await Customer.findById(w._id).select('+fcmToken').lean()).fcmToken;
    expect([await has(a), await has(b)]).toEqual([undefined, 'same-phone']);
});

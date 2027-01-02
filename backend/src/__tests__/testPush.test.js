/** The admin's "Test notification" button: says whether the Firebase key works and sends one real push to a chosen user. */
const { setup, teardown, clearCollections } = require('./testSetup');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../app');
const Customer = require('../modules/customer/customer.model');

const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const account = { project_id: 'kwickly-test', client_email: 'push@kwickly-test.iam.gserviceaccount.com', private_key: privateKey };
const saved = process.env.FIREBASE_SERVICE_ACCOUNT;
const realFetch = global.fetch;
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
let loginReply, fcmReply;
const sent = () => global.fetch.mock.calls.filter(([u]) => u.includes('fcm.googleapis.com')).map(([, o]) => JSON.parse(o.body));

const as = async (role, phone) => {
    const u = await Customer.create({ name: role, phone, role, isVerified: true });
    return jwt.sign({ id: u._id, role }, process.env.JWT_SECRET);
};
let admin;
const press = (body = {}, token = admin) => request(app).post('/api/v1/admin/test-push').set('Authorization', `Bearer ${token}`).send(body);

beforeAll(setup);
afterAll(async () => {
    if (saved === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT; else process.env.FIREBASE_SERVICE_ACCOUNT = saved;
    global.fetch = realFetch;
    await teardown();
});
beforeEach(async () => {
    await clearCollections();
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(account);
    loginReply = () => json(200, { access_token: 'ya29', expires_in: 3600 });
    fcmReply = () => json(200, { name: 'x' });
    global.fetch = jest.fn(async (url) => (url.includes('oauth2') ? loginReply() : fcmReply()));
    admin = await as('ADMIN', '9000000001');
});

it('without a number checks the key only: Google is asked to validate, nothing is sent', async () => {
    const res = await press({ phone: '' });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/key is working/);
    expect(sent()).toHaveLength(1);
    expect(sent()[0].validate_only).toBe(true);
});

it('says what is wrong with a missing, cut-off or deleted key', async () => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT;
    expect((await press()).body.message).toMatch(/not on the server/);
    process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"kwick';
    expect((await press()).body.message).toMatch(/incomplete/);
    expect(global.fetch).not.toHaveBeenCalled();

    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(account);
    expect((await press()).status).toBe(200);
    loginReply = () => json(400, { error: 'invalid_grant' }); // deleted in Firebase after an earlier good sign-in
    const res = await press();
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid_grant/);
    expect(JSON.stringify(res.body)).not.toContain('PRIVATE KEY');
});

it('a damaged private key is reported, not a crash, and is never shown', async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ ...account, private_key: '-----BEGIN PRIVATE KEY-----\nc2VjcmV0\n-----END PRIVATE KEY-----' });
    const res = await press();
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('c2VjcmV0');
});

it('sends a real push to the phone of the chosen user', async () => {
    await Customer.create({ name: 'Worker', phone: '9876500001', role: 'WORKER', fcmToken: 'tok-w' });
    await Customer.create({ name: 'Same person', phone: '9876500001', role: 'CUSTOMER' });
    const res = await press({ phone: '9876500001' });
    expect(res.status).toBe(200);
    expect(sent()).toHaveLength(1);
    expect(sent()[0].validate_only).toBeUndefined();
    expect(sent()[0].message.token).toBe('tok-w');
});

it('explains an unknown number, a phone without the app, and a wrong number', async () => {
    await Customer.create({ name: 'Worker', phone: '9876500002', role: 'WORKER' });
    const gone = await Customer.create({ name: 'Gone', phone: '9876500003', role: 'WORKER', fcmToken: 'tok-old' });
    expect((await press({ phone: '9876599999' })).status).toBe(404);
    expect((await press({ phone: '9876500002' })).body.message).toMatch(/not registered/);
    expect((await press({ phone: '12345' })).body.message).toMatch(/valid 10-digit/);
    expect(sent()).toHaveLength(0);
    fcmReply = () => json(404, { error: { details: [{ errorCode: 'UNREGISTERED' }] } });
    expect((await press({ phone: '9876500003' })).body.message).toMatch(/no longer on this phone/);
    expect((await Customer.findById(gone._id).select('+fcmToken').lean()).fcmToken).toBeUndefined();
});

it('only an admin can use it', async () => {
    expect((await press({}, await as('WORKER', '9000000002'))).status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
});

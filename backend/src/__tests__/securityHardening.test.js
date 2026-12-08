const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../app');
const Payment = require('../modules/payment/payment.model');
const Job = require('../modules/job/job.model');
const Message = require('../modules/chat/message.model');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

const auth = (t) => ({ Authorization: `Bearer ${t}` });
const impersonate = async (adminToken, userId) =>
    request(app).post(`/api/v1/admin/users/${userId}/impersonate`).set(auth(adminToken));

describe('Impersonation limits', () => {
    let admin, adminToken, customer, impToken;

    beforeEach(async () => {
        admin = await createTestUser({ role: 'ADMIN', email: 'a@t.com', phone: '8100000001' });
        adminToken = generateToken(admin);
        customer = await createTestUser({
            role: 'CUSTOMER', email: 'c@t.com', phone: '8100000002', wallet: { balance: 1000 }
        });
        const res = await impersonate(adminToken, customer._id);
        impToken = res.body.data.token;
    });

    it('mints a 30 minute token flagged as impersonated', async () => {
        const decoded = jwt.verify(impToken, process.env.JWT_SECRET);
        expect(decoded.isImpersonated).toBe(true);
        expect(String(decoded.impersonatedBy)).toBe(String(admin._id));
        expect(decoded.exp - decoded.iat).toBe(30 * 60);
    });

    it('refuses to impersonate another ADMIN', async () => {
        const other = await createTestUser({ role: 'ADMIN', email: 'a2@t.com', phone: '8100000003' });
        const res = await impersonate(adminToken, other._id);
        expect(res.status).toBe(403);
        expect(res.body.data?.token).toBeUndefined();
    });

    it('refuses to impersonate a suspended account', async () => {
        const u = await createTestUser({ role: 'CUSTOMER', email: 's@t.com', phone: '8100000004', isSuspended: true });
        const res = await impersonate(adminToken, u._id);
        expect(res.status).toBe(400);
        expect(res.body.data?.token).toBeUndefined();
    });

    it('refuses to impersonate a deleted account', async () => {
        const u = await createTestUser({ role: 'CUSTOMER', email: 'd@t.com', phone: '8100000005', isDeleted: true });
        const res = await impersonate(adminToken, u._id);
        expect(res.status).toBe(400);
    });

    it('still lets an admin impersonate a normal customer and read their profile', async () => {
        const res = await request(app).get('/api/v1/customers/me/profile').set(auth(impToken));
        expect(res.status).toBe(200);
    });

    it('blocks wallet transfer during impersonation', async () => {
        await createTestUser({ role: 'CUSTOMER', email: 'r@t.com', phone: '8100000006' });
        const res = await request(app).post('/api/v1/wallet/transfer').set(auth(impToken))
            .send({ recipientPhone: '8100000006', amount: 10 });
        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/impersonation/i);
    });

    it('blocks wallet withdrawal during impersonation', async () => {
        const res = await request(app).post('/api/v1/wallet/withdraw').set(auth(impToken))
            .send({ amount: 100, method: 'UPI', upiId: 'a@upi' });
        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/impersonation/i);
    });

    it.each([
        ['post', '/api/v1/auth/set-password', { password: 'newpass1' }],
        ['patch', '/api/v1/auth/set-password', { password: 'newpass1' }],
        ['post', '/api/v1/auth/set-mpin', { mpin: '4321' }],
        ['patch', '/api/v1/auth/set-mpin', { mpin: '4321' }],
    ])('blocks %s %s during impersonation', async (method, url, body) => {
        const res = await request(app)[method](url).set(auth(impToken)).send(body);
        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/impersonation/i);
    });

    it('does NOT block the same actions for a normal (non-impersonated) session', async () => {
        const res = await request(app).post('/api/v1/auth/set-mpin')
            .set(auth(generateToken(customer))).send({ mpin: '4321' });
        expect(res.status).not.toBe(403);
    });

    it('does NOT block the same wallet route for a normal session', async () => {
        await createTestUser({ role: 'CUSTOMER', email: 'r2@t.com', phone: '8100000007' });
        const res = await request(app).post('/api/v1/wallet/transfer').set(auth(generateToken(customer)))
            .send({ recipientPhone: '8100000007', amount: 10 });
        expect(res.body.message || '').not.toMatch(/impersonation/i);
    });

    it('non-admin cannot call the impersonate endpoint', async () => {
        const res = await impersonate(generateToken(customer), customer._id);
        expect(res.status).toBe(403);
    });
});

describe('Payment ownership', () => {
    let owner, other, admin, ownedId, ownerlessId;

    beforeEach(async () => {
        owner = await createTestUser({ role: 'CUSTOMER', email: 'o@t.com', phone: '8200000001' });
        other = await createTestUser({ role: 'CUSTOMER', email: 'x@t.com', phone: '8200000002' });
        admin = await createTestUser({ role: 'ADMIN', email: 'ad@t.com', phone: '8200000003' });

        ownedId = new mongoose.Types.ObjectId();
        ownerlessId = new mongoose.Types.ObjectId();
        await Payment.create({
            amount: 100, userId: owner._id, orderId: ownedId, razorpayOrderId: 'own_1', status: 'PENDING'
        });
        // userId is required by the schema; legacy / corrupt rows are simulated with a raw insert.
        await Payment.collection.insertOne({
            amount: 100, orderId: ownerlessId, razorpayOrderId: 'ownerless_1', status: 'PENDING',
            createdAt: new Date(), updatedAt: new Date()
        });
    });

    it('owner can fetch their payment', async () => {
        const res = await request(app).get(`/api/v1/payments/${ownedId}`).set(auth(generateToken(owner)));
        expect(res.status).toBe(200);
    });

    it('another user cannot fetch it', async () => {
        const res = await request(app).get(`/api/v1/payments/${ownedId}`).set(auth(generateToken(other)));
        expect(res.status).toBe(403);
    });

    it('admin can fetch it', async () => {
        const res = await request(app).get(`/api/v1/payments/${ownedId}`).set(auth(generateToken(admin)));
        expect(res.status).toBe(200);
    });

    it('ownerless payment is NOT readable by a regular user', async () => {
        const res = await request(app).get(`/api/v1/payments/${ownerlessId}`).set(auth(generateToken(other)));
        expect(res.status).toBe(403);
    });

    it('ownerless payment IS readable by an admin', async () => {
        const res = await request(app).get(`/api/v1/payments/${ownerlessId}`).set(auth(generateToken(admin)));
        expect(res.status).toBe(200);
    });

    it('ownerless payment status is NOT readable by a regular user', async () => {
        const res = await request(app).get('/api/v1/payments/status/ownerless_1').set(auth(generateToken(other)));
        expect(res.status).toBe(403);
    });

    it("another user cannot verify someone else's payment", async () => {
        const res = await request(app).post('/api/v1/payments/verify').set(auth(generateToken(other)))
            .send({ razorpayOrderId: 'own_1', utrNumber: '412345678901', amount: 100 });
        expect(res.status).toBe(403);
        const p = await Payment.findOne({ razorpayOrderId: 'own_1' }).lean();
        expect(p.status).toBe('PENDING');
    });

    it('a regular user cannot verify an ownerless payment', async () => {
        const res = await request(app).post('/api/v1/payments/verify').set(auth(generateToken(other)))
            .send({ razorpayOrderId: 'ownerless_1', utrNumber: '412345678902', amount: 100 });
        expect(res.status).toBe(403);
    });
});

describe('Chat counterpart enforcement', () => {
    let customer, worker, stranger, job;

    beforeEach(async () => {
        customer = await createTestUser({ role: 'CUSTOMER', email: 'cc@t.com', phone: '8300000001' });
        worker = await createTestUser({ role: 'WORKER', email: 'ww@t.com', phone: '8300000002' });
        stranger = await createTestUser({ role: 'WORKER', email: 'ss@t.com', phone: '8300000003' });
        job = await Job.create({
            customerId: customer._id, workerId: worker._id, category: 'Plumbing', status: 'ALLOCATED',
            location: { type: 'Point', coordinates: [77.1, 28.6] }
        });
    });

    const send = (user, body) =>
        request(app).post('/api/v1/chat/send').set(auth(generateToken(user))).send(body);

    it('customer can message the job worker', async () => {
        const res = await send(customer, { jobId: String(job._id), receiverId: String(worker._id), text: 'hi' });
        expect(res.status).toBeLessThan(300);
    });

    it('worker can message the job customer', async () => {
        const res = await send(worker, { jobId: String(job._id), receiverId: String(customer._id), text: 'on my way' });
        expect(res.status).toBeLessThan(300);
    });

    it('participant can message support (receiverId "admin") inside a job', async () => {
        const res = await send(customer, { jobId: String(job._id), receiverId: 'admin', text: 'help' });
        expect(res.status).toBeLessThan(300);
    });

    it('participant cannot redirect a job message to a third user', async () => {
        const res = await send(customer, { jobId: String(job._id), receiverId: String(stranger._id), text: 'x' });
        expect(res.status).toBe(403);
        expect(await Message.countDocuments({ receiverId: stranger._id })).toBe(0);
    });

    it('participant cannot message themselves through a job', async () => {
        const res = await send(customer, { jobId: String(job._id), receiverId: String(customer._id), text: 'x' });
        expect(res.status).toBe(403);
    });

    it('non-participant cannot message on the job at all', async () => {
        const res = await send(stranger, { jobId: String(job._id), receiverId: String(customer._id), text: 'x' });
        expect(res.status).toBe(403);
    });

    it('job without an assigned worker rejects a customer-to-arbitrary-user message', async () => {
        const open = await Job.create({
            customerId: customer._id, category: 'Plumbing', status: 'BROADCASTING',
            location: { type: 'Point', coordinates: [77.1, 28.6] }
        });
        const res = await send(customer, { jobId: String(open._id), receiverId: String(stranger._id), text: 'x' });
        expect(res.status).toBe(403);
    });

    it('admin can still reply to any user on a job', async () => {
        const admin = await createTestUser({ role: 'ADMIN', email: 'adm@t.com', phone: '8300000009' });
        const res = await send(admin, { jobId: String(job._id), receiverId: String(customer._id), text: 'support' });
        expect(res.status).toBeLessThan(300);
    });

    it('support message without a job still works', async () => {
        const res = await send(customer, { receiverId: 'admin', text: 'help' });
        expect(res.status).toBeLessThan(300);
    });
});

describe('Wallet recipient lookup', () => {
    let me, token;

    beforeEach(async () => {
        me = await createTestUser({ role: 'CUSTOMER', email: 'me@t.com', phone: '8400000001' });
        token = generateToken(me);
    });

    const lookup = (phone, t = token) =>
        request(app).post('/api/v1/wallet/lookup-recipient').set(auth(t)).send({ phone });

    it('finds an active user', async () => {
        await createTestUser({ role: 'CUSTOMER', email: 'f@t.com', phone: '8400000002', name: 'Found' });
        const res = await lookup('8400000002');
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Found');
    });

    it('does not reveal a deleted account', async () => {
        await createTestUser({ role: 'CUSTOMER', email: 'g@t.com', phone: '8400000003', isDeleted: true });
        const res = await lookup('8400000003');
        expect(res.status).toBe(404);
    });

    it('rejects your own number', async () => {
        const res = await lookup('8400000001');
        expect(res.status).toBe(400);
    });

    it('rejects a malformed phone', async () => {
        const res = await lookup('123');
        expect(res.status).toBe(400);
    });

    it('requires authentication', async () => {
        const res = await request(app).post('/api/v1/wallet/lookup-recipient').send({ phone: '8400000002' });
        expect(res.status).toBe(401);
    });
});

describe('Quote acceptance guards', () => {
    let customer, worker, job, token;

    beforeEach(async () => {
        customer = await createTestUser({ role: 'CUSTOMER', email: 'qc@t.com', phone: '8500000001' });
        worker = await createTestUser({ role: 'WORKER', email: 'qw@t.com', phone: '8500000002' });
        token = generateToken(customer);
        job = await Job.create({
            customerId: customer._id, category: 'Plumbing', status: 'QUOTES_RECEIVED',
            location: { type: 'Point', coordinates: [77.1, 28.6] }
        });
    });

    const Quote = require('../modules/quote/quote.model');
    const makeQuote = (status) => Quote.create({ jobId: job._id, workerId: worker._id, amount: 500, status });
    const accept = (id, t = token) => request(app).patch(`/api/v1/quotes/${id}/accept`).set(auth(t));

    it('accepts a PENDING quote and allocates the job', async () => {
        const q = await makeQuote('PENDING');
        const res = await accept(q._id);
        expect(res.status).toBe(200);
        expect((await Job.findById(job._id).lean()).status).toBe('ALLOCATED');
    });

    it.each(['WITHDRAWN', 'REJECTED', 'ACCEPTED'])('refuses a %s quote and leaves the job unassigned', async (status) => {
        const q = await makeQuote(status);
        const res = await accept(q._id);
        expect(res.status).toBe(409);
        const j = await Job.findById(job._id).lean();
        expect(j.status).toBe('QUOTES_RECEIVED');
        expect(j.workerId).toBeUndefined();
    });

    it('refuses a quote from a suspended worker', async () => {
        const q = await makeQuote('PENDING');
        await worker.constructor.findByIdAndUpdate(worker._id, { isSuspended: true });
        const res = await accept(q._id);
        expect(res.status).toBe(409);
        expect((await Job.findById(job._id).lean()).status).toBe('QUOTES_RECEIVED');
    });

    it("another customer cannot accept a quote on someone else's job", async () => {
        const q = await makeQuote('PENDING');
        const other = await createTestUser({ role: 'CUSTOMER', email: 'qo@t.com', phone: '8500000003' });
        const res = await accept(q._id, generateToken(other));
        expect(res.status).toBe(403);
    });

    it('a worker cannot accept a quote', async () => {
        const q = await makeQuote('PENDING');
        const res = await accept(q._id, generateToken(worker));
        expect(res.status).toBe(403);
    });

    it('two simultaneous accepts allocate the job exactly once', async () => {
        const w2 = await createTestUser({ role: 'WORKER', email: 'qw2@t.com', phone: '8500000004' });
        const q1 = await makeQuote('PENDING');
        const q2 = await Quote.create({ jobId: job._id, workerId: w2._id, amount: 400, status: 'PENDING' });
        const [a, b] = await Promise.all([accept(q1._id), accept(q2._id)]);
        expect([a.status, b.status].filter((s) => s === 200).length).toBe(1);
        const j = await Job.findById(job._id).lean();
        expect(j.status).toBe('ALLOCATED');
        expect(await Quote.countDocuments({ jobId: job._id, status: 'ACCEPTED' })).toBe(1);
    });
});

describe('Shop owner cannot write protected fields (JSON and multipart)', () => {
    const Shop = require('../modules/shop/shop.model');
    let owner, token, shop;

    beforeEach(async () => {
        owner = await createTestUser({ role: 'SHOP', email: 'so@t.com', phone: '8700000001' });
        token = generateToken(owner);
        shop = await Shop.getOrCreateForOwner(owner._id, 'Test Shop');
        await Shop.updateOne({ _id: shop._id }, { $set: { 'wallet.balance': 50, 'kyc.status': 'PENDING' } });
    });

    const fresh = () => Shop.findById(shop._id).lean();

    it('multipart dotted keys (wallet.balance, kyc.status, subscription.*, rating.*) are ignored', async () => {
        const res = await request(app).patch('/api/v1/shops/my').set(auth(token))
            .field('name', 'Renamed Shop')
            .field('wallet.balance', '999999')
            .field('kyc.status', 'APPROVED')
            .field('subscription.expiryDate', '2099-01-01')
            .field('rating.average', '5');
        expect(res.status).toBeLessThan(300);
        const s = await fresh();
        expect(s.name).toBe('Renamed Shop');
        expect(s.wallet.balance).toBe(50);
        expect(s.kyc.status).toBe('PENDING');
        expect(String(s.subscription?.expiryDate || '')).not.toMatch(/2099/);
        expect(s.rating?.average || 0).not.toBe(5);
    });

    it('JSON nested protected objects are ignored', async () => {
        await request(app).patch('/api/v1/shops/my').set(auth(token))
            .send({ name: 'Another Name', wallet: { balance: 999999 }, rating: { average: 5 }, isDeleted: true });
        const s = await fresh();
        expect(s.wallet.balance).toBe(50);
        expect(s.isDeleted).not.toBe(true);
    });

    it('editing KYC documents always resets status to PENDING and takes the shop offline', async () => {
        await Shop.updateOne({ _id: shop._id }, { $set: { 'kyc.status': 'APPROVED', isOnline: true } });
        const res = await request(app).patch('/api/v1/shops/my').set(auth(token))
            .send({ kyc: { status: 'APPROVED', documents: [] } });
        expect(res.status).toBeLessThan(300);
        const s = await fresh();
        expect(s.kyc.status).toBe('PENDING');
        expect(s.isOnline).toBe(false);
    });

    it('cannot go online without approved KYC', async () => {
        const res = await request(app).patch('/api/v1/shops/my').set(auth(token)).send({ isOnline: true });
        expect(res.status).toBe(403);
    });
});

describe('Email login without a role resolves to the admin account only', () => {
    const bcrypt = require('bcryptjs');
    let admin, customer;

    beforeEach(async () => {
        // The customer is created FIRST on purpose: without the fix, an email-only lookup returns
        // whichever matching row Mongo finds first, i.e. the customer's.
        customer = await createTestUser({
            role: 'CUSTOMER', email: 'shared@t.com', phone: '8900000002', password: await bcrypt.hash('custpass1', 4)
        });
        admin = await createTestUser({
            role: 'ADMIN', email: 'shared@t.com', phone: '8900000001', password: await bcrypt.hash('adminpass1', 4)
        });
    });

    const login = (body) => request(app).post('/api/v1/auth/login').send(body);

    it('admin logs in with email + password and no role', async () => {
        const res = await login({ email: 'shared@t.com', password: 'adminpass1' });
        expect(res.status).toBe(200);
        expect(res.body.data.user.role).toBe('ADMIN');
    });

    it("a customer's password does not work on the admin email when no role is given", async () => {
        const res = await login({ email: 'shared@t.com', password: 'custpass1' });
        expect(res.status).toBe(401);
    });

    it('a customer can still log in by email when the role is stated', async () => {
        const res = await login({ email: 'shared@t.com', password: 'custpass1', role: 'CUSTOMER' });
        expect(res.status).toBe(200);
        expect(res.body.data.user.role).toBe('CUSTOMER');
    });

    it('phone login is unchanged and does not need a role', async () => {
        const res = await login({ phone: '8900000002', password: 'custpass1' });
        expect(res.status).toBe(200);
    });
});

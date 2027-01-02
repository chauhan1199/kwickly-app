/**
 * Attacks that once worked against this API, replayed. Each test acts as the attacker.
 */
const http = require('http');
const { io: connect } = require('socket.io-client');
const request = require('supertest');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

// testSetup mocks the redis helper without an atomic counter; give the mock a small working store.
const redis = require('../helpers/redis.helper');
const store = new Map();
redis.getCache = jest.fn(async (k) => (store.has(k) ? store.get(k) : null));
redis.setCache = jest.fn(async (k, v) => { store.set(k, v); });
redis.delCache = jest.fn(async (k) => { store.delete(k); });
redis.incrCache = jest.fn(async (k) => { const n = (Number(store.get(k)) || 0) + 1; store.set(k, n); return n; });

const { v2: cloudinary } = require('cloudinary');
const destroy = jest.spyOn(cloudinary.uploader, 'destroy').mockResolvedValue({ result: 'ok' });

const app = require('../app');
const { cleanupImage } = require('../services/cloudinary.service');
const Customer = require('../modules/customer/customer.model');
const Shop = require('../modules/shop/shop.model');
const Job = require('../modules/job/job.model');
const ShopOrder = require('../modules/shoporder/shoporder.model');
const WalletTxn = require('../modules/wallet/wallet.model');
const { Promotion } = require('../modules/promotion/promotion.model');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
beforeEach(() => { store.clear(); destroy.mockClear(); });
afterEach(async () => { await clearCollections(); }, 10000);

const POINT = { type: 'Point', coordinates: [77.2, 28.6] };
const as = (user) => ({ Authorization: `Bearer ${generateToken(user)}` });

const people = async () => ({
    customer: await createTestUser({ role: 'CUSTOMER', email: 'ar-c@t.com', phone: '8700000001', wallet: { balance: 0 } }),
    worker: await createTestUser({ role: 'WORKER', email: 'ar-w@t.com', phone: '8700000002', wallet: { balance: 500 } }),
    owner: await createTestUser({ role: 'SHOP', email: 'ar-s@t.com', phone: '8700000003' }),
});

describe('socket', () => {
    it('an empty or junk chat message cannot stop the server', async () => {
        const { initSocket, getIO } = jest.requireActual('../helpers/socket.helper');
        const { initSocketHandlers } = require('../sockets');
        const server = http.createServer();
        initSocket(server);
        require('../helpers/socket.helper').getIO.mockReturnValue(getIO());
        initSocketHandlers();
        await new Promise((r) => server.listen(0, r));
        const thrown = [];
        const onThrow = (e) => thrown.push(e);
        process.on('uncaughtException', onThrow);
        const { customer } = await people();
        const socket = connect(`http://localhost:${server.address().port}`, { auth: { token: generateToken(customer) }, transports: ['websocket'], reconnection: false });
        try {
            await new Promise((r, j) => { socket.on('connect', r); socket.on('connect_error', j); });
            for (const junk of [undefined, null, 5, 'x', []]) socket.emit('SEND_MESSAGE', junk);
            await new Promise((r) => setTimeout(r, 300));
            expect(thrown).toEqual([]);
            expect(socket.connected).toBe(true);
        } finally {
            process.off('uncaughtException', onThrow);
            socket.close();
            getIO()?.close();
        }
    });
});

describe('shop order races', () => {
    let customer, owner, shop;
    const makeOrder = (status) => ShopOrder.create({
        orderNumber: `AR-${Math.random().toString(36).slice(2, 9)}`,
        customerId: customer._id, shopId: shop._id, status,
        items: [{ name: 'Atta', price: 200, qty: 1 }], subtotal: 200, total: 200,
        deliveryAddress: 'Test address', deliveryOtp: '4321', deliveryOtpGeneratedAt: new Date(),
        payment: { method: 'WALLET', status: 'PAID' }
    });
    const setStatus = (id, body) => request(app).patch(`/api/v1/shoporders/${id}/status`).set(as(owner)).send(body);
    const refunds = (id) => WalletTxn.countDocuments({ refId: String(id), type: 'REFUND' });

    beforeEach(async () => {
        ({ customer, owner } = await people());
        shop = await Shop.create({ ownerId: owner._id, name: 'S', address: 'A', location: POINT, kyc: { status: 'APPROVED' } });
    });

    it('parallel shop cancels and a customer cancel refund exactly once', async () => {
        for (let i = 0; i < 5; i++) {
            const before = (await Customer.findById(customer._id).lean()).wallet.balance;
            const order = await makeOrder('CONFIRMED');
            const res = await Promise.all([
                setStatus(order._id, { status: 'CANCELLED' }),
                setStatus(order._id, { status: 'CANCELLED' }),
                request(app).post(`/api/v1/shoporders/${order._id}/cancel`).set(as(customer)).send({}),
            ]);
            expect(res.filter((r) => r.status === 200)).toHaveLength(1);
            expect(await refunds(order._id)).toBe(1);
            expect((await Customer.findById(customer._id).lean()).wallet.balance - before).toBe(200);
        }
    });

    it('delivering and cancelling at once never pays the shop and refunds the customer', async () => {
        for (let i = 0; i < 5; i++) {
            const paidBefore = (await Shop.findById(shop._id).lean()).wallet.balance;
            const order = await makeOrder('OUT_FOR_DELIVERY');
            await Promise.all([
                setStatus(order._id, { status: 'DELIVERED', otp: '4321' }),
                setStatus(order._id, { status: 'CANCELLED' }),
            ]);
            const shopPaid = (await Shop.findById(shop._id).lean()).wallet.balance > paidBefore;
            const refunded = (await refunds(order._id)) > 0;
            expect([shopPaid, refunded].filter(Boolean)).toHaveLength(1);
            const { status } = await ShopOrder.findById(order._id).lean();
            expect(status).toBe(shopPaid ? 'DELIVERED' : 'CANCELLED');
        }
    });

    it('a confirm cannot bring a cancelled order back', async () => {
        for (let i = 0; i < 5; i++) {
            const order = await makeOrder('NEW');
            const [, cancel] = await Promise.all([
                setStatus(order._id, { status: 'CONFIRMED' }),
                request(app).post(`/api/v1/shoporders/${order._id}/cancel`).set(as(customer)).send({}),
            ]);
            expect(cancel.status).toBe(200);
            const after = await ShopOrder.findById(order._id).lean();
            expect([after.status, after.payment.status]).toEqual(['CANCELLED', 'REFUNDED']);
        }
    });

    it('parallel delivery OTP guesses stay within five attempts', async () => {
        const order = await makeOrder('OUT_FOR_DELIVERY');
        for (let round = 0; round < 6; round++) {
            await Promise.all([1, 2, 3, 4].map((n) => setStatus(order._id, { status: 'DELIVERED', otp: `000${n}` })));
        }
        const after = await ShopOrder.findById(order._id).lean();
        expect(after.deliveryOtpAttempts).toBe(5);
        expect(after.status).toBe('OUT_FOR_DELIVERY');
        expect((await setStatus(order._id, { status: 'DELIVERED', otp: '4321' })).status).toBe(400);
    });

    it('the normal order still walks through every step with its history', async () => {
        const order = await makeOrder('NEW');
        for (const status of ['CONFIRMED', 'PACKING', 'OUT_FOR_DELIVERY']) {
            expect((await setStatus(order._id, { status })).status).toBe(200);
        }
        const done = await setStatus(order._id, { status: 'DELIVERED', otp: '4321' });
        expect(done.status).toBe(200);
        const after = await ShopOrder.findById(order._id).lean();
        expect(after.status).toBe('DELIVERED');
        expect(after.payment.escrowStatus).toBe('SETTLED');
        expect(after.statusHistory.slice(-4).map((h) => h.status)).toEqual(['CONFIRMED', 'PACKING', 'OUT_FOR_DELIVERY', 'DELIVERED']);
    });
});

describe('jobs', () => {
    let customer, worker, job;
    beforeEach(async () => {
        ({ customer, worker } = await people());
        job = await Job.create({
            customerId: customer._id, workerId: worker._id, category: 'Plumbing', status: 'COMPLETED', location: POINT,
            payment: { amount: 500, platformFee: 50, gst: 9, workerPayout: 441, status: 'PENDING' },
            security: { completionOtp: '8765' }
        });
    });
    const post = (path, body, user = customer) => request(app).post(`/api/v1/jobs/${job._id}/${path}`).set(as(user)).send(body);

    it('the completion OTP cannot be guessed on either payment route', async () => {
        const codes = [];
        for (let i = 0; i < 6; i++) codes.push((await post('pay', { method: 'CASH', completionOtp: `000${i}` })).status);
        for (let i = 0; i < 6; i++) codes.push((await post('request-cash-payment', { completionOtp: `000${i}` })).status);
        expect(codes.filter((c) => c === 400)).toHaveLength(10);
        expect(codes.slice(10)).toEqual([429, 429]);
        expect((await post('pay', { method: 'CASH', completionOtp: '8765' })).status).toBe(429);
        expect((await Job.findById(job._id).lean()).status).toBe('COMPLETED');
    });

    it('correct entries do not use up the limit', async () => {
        for (let i = 0; i < 12; i++) {
            expect((await post('request-cash-payment', { completionOtp: '8765' })).status).toBe(200);
        }
    });

    it('cancelling a cash request gives the promo code back', async () => {
        await Promotion.create({ code: 'SAVE50', title: 'Save', type: 'FLAT_DISCOUNT', value: 50, isActive: true, usageLimit: 1, perUserLimit: 1 });
        const cash = { completionOtp: '8765', promoCode: 'SAVE50' };
        expect((await post('request-cash-payment', cash)).status).toBe(200);
        expect((await Promotion.findOne({ code: 'SAVE50' }).lean()).usesCount).toBe(1);
        expect((await post('cancel-cash-payment', {})).status).toBe(200);
        expect((await Promotion.findOne({ code: 'SAVE50' }).lean()).usesCount).toBe(0);
        expect((await post('request-cash-payment', cash)).status).toBe(200);
    });

    it('parallel ratings count once', async () => {
        const rate = () => request(app).post(`/api/v1/jobs/${job._id}/rate`).set(as(customer)).send({ score: 5 });
        const res = await Promise.all(Array.from({ length: 8 }, rate));
        expect(res.filter((r) => r.status === 200)).toHaveLength(1);
        expect((await Customer.findById(worker._id).lean()).rating.count).toBe(1);
    });
});

describe('private data', () => {
    it("a shop's identity documents and owner phone stay hidden from buyers", async () => {
        const { customer, owner } = await people();
        const shop = await Shop.create({
            ownerId: owner._id, name: 'S', address: 'A', location: POINT,
            kyc: { status: 'APPROVED', documents: [{ name: 'PAN', url: 'https://x.test/pan.webp', docType: 'PAN' }] }
        });
        const seen = (await request(app).get(`/api/v1/shops/${shop._id}`).set(as(customer))).body.data;
        expect(seen.kyc).toEqual({ status: 'APPROVED' });
        expect(seen.ownerId.phone).toBeUndefined();
        const own = (await request(app).get(`/api/v1/shops/${shop._id}`).set(as(owner))).body.data;
        expect(own.kyc.documents).toHaveLength(1);
    });

    it('address changes never return the password hash', async () => {
        const { customer } = await people();
        const url = '/api/v1/customers/me/addresses';
        const added = await request(app).post(url).set(as(customer)).send({ label: 'Home', street: '1 Road', city: 'Noida', pincode: '201301' });
        expect(added.body.data.addresses).toHaveLength(1);
        const id = added.body.data.addresses[0]._id;
        const edited = await request(app).put(`${url}/${id}`).set(as(customer)).send({ city: 'Delhi' });
        const removed = await request(app).delete(`${url}/${id}`).set(as(customer));
        for (const res of [added, edited, removed]) {
            expect(res.status).toBeLessThan(300);
            expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$|"password"/);
        }
    });
});

describe('image clean-up', () => {
    const link = (id, v = 'v1') => `https://res.cloudinary.com/demo/image/upload/${v}/${id}.webp`;

    it("keeps a picture that belongs to someone else and removes the user's own", async () => {
        const { customer, worker, owner } = await people();
        await Shop.create({ ownerId: owner._id, name: 'S', address: 'A', location: POINT, logoUrl: link('kwickly/shops/victim') });
        await cleanupImage(link('kwickly/shops/victim', 'v999'), worker._id);
        expect(destroy).not.toHaveBeenCalled();

        await Customer.updateOne({ _id: customer._id }, { profileImage: link('kwickly/customers/mine') });
        await cleanupImage(link('kwickly/customers/mine'), customer._id);
        expect(destroy).toHaveBeenCalledWith('kwickly/customers/mine', { invalidate: true });
    });
});

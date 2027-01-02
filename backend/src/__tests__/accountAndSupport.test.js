const request = require('supertest');
const app = require('../app');
const Customer = require('../modules/customer/customer.model');
const Job = require('../modules/job/job.model');
const Quote = require('../modules/quote/quote.model');
const Shop = require('../modules/shop/shop.model');
const ShopOrder = require('../modules/shoporder/shoporder.model');
const BankCredit = require('../modules/payment/bankCredit.model');
const WalletTxn = require('../modules/wallet/wallet.model');
const { registerPaymentIntent } = require('../services/upiProvider.service');
const { AdminWallet } = require('../modules/adminWallet/adminWallet.model');
const AppSettings = require('../modules/settings/settings.model');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

const auth = (user) => ({ Authorization: `Bearer ${generateToken(user)}` });
let customer; let worker; let admin;

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
beforeEach(async () => {
    await clearCollections();
    customer = await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '9600000001' });
    worker = await createTestUser({ role: 'WORKER', email: 'w@t.com', phone: '9600000002' });
    admin = await createTestUser({ role: 'ADMIN', email: 'a@t.com', phone: '9600000003' });
});

const job = (over = {}) => Job.create({
    customerId: customer._id, workerId: worker._id, category: 'Plumber', status: 'COMPLETED', description: 'x',
    location: { type: 'Point', coordinates: [72.5, 23] },
    payment: { amount: 500, workerPayout: 441, status: 'PENDING' },
    security: { arrivalOtp: '1111', completionOtp: '2222' }, ...over
});

describe('worker sends the UPI reference', () => {
    const pay = (id, user, body) => request(app).post(`/api/v1/jobs/${id}/pay`).set(auth(user)).send(body);
    const utr = '482915730264';

    it('waits for the bank or the admin, and is not paid by the worker saying so', async () => {
        const j = await job();
        const res = await pay(j._id, worker, { method: 'UPI', utrNumber: utr, completionOtp: '2222' });
        expect(res.status).toBe(200);
        const after = await Job.findById(j._id).lean();
        expect(after.status).toBe('COMPLETED');
        expect(after.payment.status).toBe('PENDING_VERIFICATION');
        expect((await Customer.findById(worker._id)).wallet.balance).toBe(worker.wallet?.balance || 0);
    });

    it('refuses the wallet, a wrong PIN and another worker', async () => {
        const j = await job();
        expect((await pay(j._id, worker, { method: 'WALLET', completionOtp: '2222' })).status).toBe(403);
        expect((await pay(j._id, worker, { method: 'UPI', utrNumber: utr, completionOtp: '9999' })).status).toBeGreaterThanOrEqual(400);
        const other = await createTestUser({ role: 'WORKER', email: 'o@t.com', phone: '9600000009' });
        expect((await pay(j._id, other, { method: 'UPI', utrNumber: utr, completionOtp: '2222' })).status).toBe(404);
        expect((await Job.findById(j._id)).payment.status).toBe('PENDING');
        expect(await BankCredit.countDocuments()).toBe(0);
    });
});

describe('deleting an account erases the photo and saved addresses', () => {
    const { v2: cloudinary } = require('cloudinary');
    const photo = (name) => `https://res.cloudinary.com/demo/image/upload/v1700000000/kwickly/customers/${name}.webp`;
    const address = { label: 'Home', street: 'B-204', city: 'Ahmedabad', location: { type: 'Point', coordinates: [72.5, 23] } };
    let destroy;
    beforeEach(() => { destroy = jest.spyOn(cloudinary.uploader, 'destroy').mockResolvedValue({ result: 'ok' }); });
    afterEach(() => destroy.mockRestore());
    const remove = (user, password = 'password123') => request(app).delete('/api/v1/auth/account').set(auth(user)).send({ password });
    const give = (user, name) => Customer.findByIdAndUpdate(user._id, { profileImage: photo(name), addresses: [address], 'kyc.documents': [{ type: 'PAN', url: photo('pan') }] });
    const settle = () => new Promise((r) => setTimeout(r, 150));

    it.each(['CUSTOMER', 'WORKER', 'SHOP'])('%s: gone from the database and the image store; the rest stays', async (role) => {
        const user = await createTestUser({ role, email: 'x@t.com', phone: '9600000021' });
        await give(user, 'mine');
        await give(worker, 'other');
        const past = await job({ customerId: user._id, status: 'PAID', addressDetails: { fullAddress: 'B-204, Ahmedabad' } });
        expect((await remove(user)).status).toBe(200);
        await settle();
        const after = await Customer.findById(user._id).lean();
        expect(after.profileImage).toBeUndefined();
        expect(after.addresses).toEqual([]);
        expect(after).toMatchObject({ isDeleted: true, name: user.name, phone: user.phone });
        expect(after.kyc.documents).toHaveLength(1);
        expect((await Job.findById(past._id).lean()).addressDetails.fullAddress).toBe('B-204, Ahmedabad');
        expect(destroy.mock.calls).toEqual([['kwickly/customers/mine', { invalidate: true }]]);
        expect(await Customer.findById(worker._id).lean()).toMatchObject({ profileImage: photo('other'), addresses: [{ street: 'B-204' }] });
    });

    it('a refused deletion erases nothing', async () => {
        await give(customer, 'mine');
        expect((await remove(customer, 'wrong')).status).toBe(401);
        await job({ status: 'IN_PROGRESS' });
        expect((await remove(customer)).status).toBe(409);
        await settle();
        expect(destroy).not.toHaveBeenCalled();
        expect(await Customer.findById(customer._id).lean()).toMatchObject({ profileImage: photo('mine'), addresses: [{ street: 'B-204' }] });
    });

    it('keeps a picture that someone else, or a job, still shows', async () => {
        await give(customer, 'shared');
        await give(worker, 'work');
        await job({ status: 'PAID', workPhotos: { after: photo('work') } });
        await createTestUser({ role: 'CUSTOMER', email: 'y@t.com', phone: '9600000022' }).then((u) => give(u, 'shared'));
        expect((await remove(customer)).status).toBe(200);
        expect((await remove(worker)).status).toBe(200);
        await settle();
        expect(destroy).not.toHaveBeenCalled();
        expect((await Customer.findById(customer._id).lean()).profileImage).toBeUndefined();
    });

    it('the account is closed also when the image store does not answer, or there is no photo', async () => {
        destroy.mockRejectedValue(new Error('down'));
        await give(customer, 'mine');
        expect((await remove(customer)).status).toBe(200);
        expect((await remove(worker)).status).toBe(200);
        await settle();
        expect((await Customer.findById(customer._id).lean())).toMatchObject({ isDeleted: true, addresses: [] });
    });
});

describe('deleting an account', () => {
    const remove = (user, password = 'password123') => request(app).delete('/api/v1/auth/account').set(auth(user)).send({ password });

    it('closes a worker, takes back open quotes and ends the session', async () => {
        const j = await job({ workerId: undefined, status: 'QUOTES_RECEIVED' });
        await Quote.create({ jobId: j._id, workerId: worker._id, amount: 300, status: 'PENDING' });
        expect((await remove(worker, 'nope')).status).toBe(401);
        expect((await remove(worker)).status).toBe(200);
        expect((await Customer.findById(worker._id)).isDeleted).toBe(true);
        expect((await Quote.findOne({ workerId: worker._id })).status).toBe('WITHDRAWN');
        expect((await request(app).get('/api/v1/auth/me').set(auth(worker))).status).toBe(403);
    });

    it('does not close a worker in the middle of a job, nor a customer who has not paid', async () => {
        await job();
        expect((await remove(worker)).status).toBe(409);
        expect((await remove(customer)).status).toBe(409);
        expect(await Customer.countDocuments({ isDeleted: true })).toBe(0);
    });

    it('cancels the jobs of a customer that have not started', async () => {
        const j = await job({ status: 'ALLOCATED' });
        expect((await remove(customer)).status).toBe(200);
        expect((await Job.findById(j._id)).status).toBe('CANCELLED');
    });

    it('closes a shop only when no order is open, and hides it', async () => {
        const owner = await createTestUser({ role: 'SHOP', email: 's@t.com', phone: '9600000004' });
        const shop = await Shop.create({ ownerId: owner._id, name: 'S', location: { type: 'Point', coordinates: [72.5, 23] }, kyc: { status: 'APPROVED' } });
        const order = await ShopOrder.collection.insertOne({ shopId: shop._id, customerId: customer._id, status: 'NEW' });
        expect((await remove(owner)).status).toBe(409);
        await ShopOrder.collection.updateOne({ _id: order.insertedId }, { $set: { status: 'DELIVERED' } });
        expect((await remove(owner)).status).toBe(200);
        expect((await Shop.findById(shop._id)).isDeleted).toBe(true);
        const list = await request(app).get('/api/v1/shops').set(auth(customer));
        expect(JSON.stringify(list.body)).not.toContain(String(shop._id));
    });
});

describe('support contact', () => {
    const publicSettings = async () => (await request(app).get('/api/v1/settings/public')).body.data;
    const set = (body) => request(app).patch('/api/v1/admin/settings').set(auth(admin)).send(body);

    it('is set by the admin and reaches the app at once', async () => {
        await AppSettings.create({ isSingleton: 'CONFIG' });
        expect(await publicSettings()).toMatchObject({ supportPhone: '', supportEmail: 'support@kwickly.com' });
        expect((await set({ supportPhone: '+91 98765 43210' })).status).toBe(200);
        expect((await publicSettings()).supportPhone).toBe('+91 98765 43210');
        expect((await set({ supportPhone: 'call me' })).status).toBe(400);
        expect((await set({ supportPhone: '' })).status).toBe(200);
        expect((await publicSettings()).supportPhone).toBe('');
    });
});

describe('UPI payment link', () => {
    const topup = () => request(app).post('/api/v1/wallet/topup').set(auth(customer)).send({ amount: 200 });
    afterEach(() => { process.env.NODE_ENV = 'test'; });

    it('is never made for an invented UPI ID when the admin has not set one', async () => {
        const saved = { a: process.env.PLATFORM_UPI_ID, b: process.env.ADMIN_UPI_ID };
        delete process.env.PLATFORM_UPI_ID;
        delete process.env.ADMIN_UPI_ID;
        process.env.NODE_ENV = 'development';
        try {
            const none = await topup();
            expect(none.status).toBe(400);
            expect(none.body.message).toBe('UPI payment is not available right now. Please try again later.');
            expect(await WalletTxn.countDocuments()).toBe(0);
            await expect(registerPaymentIntent({ amount: 10, internalId: 'x', purpose: 'shop_order', userId: customer._id })).rejects.toMatchObject({ statusCode: 400 });
            await AdminWallet.create({ upiId: 'real@bank' });
            const set = await topup();
            expect(set.status).toBeLessThan(300);
            expect(JSON.stringify(set.body)).toContain('pa=real@bank');
        } finally {
            if (saved.a) process.env.PLATFORM_UPI_ID = saved.a;
            if (saved.b) process.env.ADMIN_UPI_ID = saved.b;
        }
    });
});

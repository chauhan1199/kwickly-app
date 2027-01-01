// Small mistakes found while going through the whole app, each one kept fixed here
jest.mock('../helpers/notifyUser.helper', () => ({
    ...jest.requireActual('../helpers/notifyUser.helper'),
    sendFCMPush: jest.fn().mockResolvedValue(true)
}));

const request = require('supertest');
const app = require('../app');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');
const Shop = require('../modules/shop/shop.model');
const Product = require('../modules/product/product.model');
const Job = require('../modules/job/job.model');
const Message = require('../modules/chat/message.model');
const { sendFCMPush } = require('../helpers/notifyUser.helper');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);

let customer, worker, owner;
const call = (method, url, user, body) => request(app)[method](`/api/v1${url}`)
    .set('Authorization', `Bearer ${generateToken(user)}`).send(body);

beforeEach(async () => {
    sendFCMPush.mockClear();
    customer = await createTestUser({ role: 'CUSTOMER', name: 'Sagar', email: 'af-c@test.com', phone: '9811100001' });
    worker = await createTestUser({ role: 'WORKER', email: 'af-w@test.com', phone: '9811100002', fcmToken: 'worker-phone' });
    owner = await createTestUser({ role: 'SHOP', email: 'af-s@test.com', phone: '9811100003' });
});
afterEach(async () => { await clearCollections(); }, 10000);

it('a product the shop deleted leaves the cart, the rest stays', async () => {
    const shop = await Shop.create({ ownerId: owner._id, name: 'Shop', category: 'General', kyc: { status: 'APPROVED' }, isOnline: true });
    const [milk, bread] = await Product.create([
        { shopId: shop._id, name: 'Milk', price: 50, stock: 9, isActive: true, category: 'General' },
        { shopId: shop._id, name: 'Bread', price: 40, stock: 9, isActive: true, category: 'General' }
    ]);
    for (const p of [milk, bread]) await call('post', '/cart', customer, { shopId: String(shop._id), productId: String(p._id), qty: 1 });
    await Product.deleteOne({ _id: bread._id });

    const res = await call('get', '/cart', customer);
    expect(res.status).toBe(200);
    expect(res.body.data.items.map(i => i.productId.name)).toEqual(['Milk']);
    expect(res.body.data.subtotal).toBe(50);
});

it('a long chat shows its newest messages, oldest of them first', async () => {
    const start = Date.now() - 1e6;
    await Message.insertMany(Array.from({ length: 103 }, (_, i) => ({
        senderId: customer._id, receiverId: worker._id, text: `m${i}`, createdAt: new Date(start + i * 1000)
    })));
    const texts = (await call('get', `/chat/history?partnerId=${worker._id}`, customer)).body.data.map(m => m.text);
    expect(texts).toHaveLength(100);
    expect([texts[0], texts[99]]).toEqual(['m3', 'm102']);
});

it('a chat message also reaches the phone of someone without the app open', async () => {
    await call('post', '/chat/send', customer, { receiverId: String(worker._id), text: 'Where are you?' });
    for (let i = 0; i < 40 && !sendFCMPush.mock.calls.length; i++) await new Promise(r => setTimeout(r, 25));
    expect(sendFCMPush).toHaveBeenCalledWith('worker-phone', 'Sagar', 'Where are you?', expect.objectContaining({ action: 'CHAT_MESSAGE', targetRole: 'WORKER' }));
});

it('a new shop keeps the hours and delivery its owner typed; the rest gets the defaults', async () => {
    const res = await call('post', '/shops', owner, {
        name: 'Sagar Store', category: 'Grocery', address: 'Ahmedabad', location: { type: 'Point', coordinates: [72.5, 23] },
        businessHours: { monFri: '8 AM', sat: '10 AM', sun: 'Closed' }, delivery: { radiusKm: 7, fee: 0 }
    });
    expect(res.status).toBe(201);
    const shop = await Shop.findOne({ ownerId: owner._id }).lean();
    expect(shop.businessHours).toMatchObject({ monFri: '8 AM', sun: 'Closed' });
    expect(shop.deliveryConfig).toMatchObject({ deliveryRadiusKm: 7, deliveryCharge: 0, freeDeliveryAbove: 1000, minOrderAmount: 100 });
});

const doneJob = (status, paymentStatus) => Job.create({
    customerId: customer._id, workerId: worker._id, category: 'Plumbing', description: 'Fix leaking pipe',
    location: { type: 'Point', coordinates: [72.5, 23] }, status,
    payment: { amount: 459, quotedAmount: 400, workerPayout: 400, platformFee: 50, gst: 9, status: paymentStatus },
    security: { arrivalOtp: '1111', completionOtp: '2222' }
});

it('cash cannot be taken on top of a UPI payment that is still being checked', async () => {
    const job = await doneJob('COMPLETED', 'PENDING_VERIFICATION');
    const res = await call('post', `/jobs/${job._id}/confirm-cash-payment`, worker, { completionOtp: '2222' });
    expect(res.status).toBe(409);
    expect((await Job.findById(job._id).lean()).status).toBe('COMPLETED');
});

it('a paid job still counts as completed for the worker', async () => {
    await doneJob('COMPLETED', 'PENDING');
    await doneJob('PAID', 'PAID');
    expect((await call('get', '/workers/me/stats', worker)).body.data.completed).toBe(2);
});

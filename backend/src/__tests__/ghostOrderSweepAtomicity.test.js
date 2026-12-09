const { setup, teardown, clearCollections, createTestUser } = require('./testSetup');
const ShopOrder = require('../modules/shoporder/shoporder.model');
const Customer = require('../modules/customer/customer.model');
const WalletTxn = require('../modules/wallet/wallet.model');
const { sweepGhostOrders, sweepGhostQuotes } = require('../workers/cronEngine');
const Job = require('../modules/job/job.model');

jest.mock('../helpers/socket.helper', () => ({ emitToRoom: jest.fn(), emitToAll: jest.fn(), initSocket: jest.fn() }));
jest.mock('../helpers/notifyUser.helper', () => ({ notifyUser: jest.fn() }));

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

const makeOrder = async (status = 'NEW') => {
    const customer = await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '8500000001', wallet: { balance: 1000 } });
    const shop = await createTestUser({ role: 'SHOP', email: 's@t.com', phone: '8500000002' });
    const old = new Date(Date.now() - 45 * 60 * 1000);
    const order = await ShopOrder.create({
        shopId: shop._id, customerId: customer._id, items: [{ name: 'A', price: 100, qty: 1 }],
        subtotal: 100, total: 100, status,
        payment: { amount: 100, status: 'PAID', method: 'WALLET' },
        statusHistory: [{ status: 'NEW', timestamp: old }]
    });
    await ShopOrder.collection.updateOne({ _id: order._id }, { $set: { createdAt: old } });
    return { customer, order };
};

describe('ghost order sweep', () => {
    it('refunds a stale paid order exactly once, even when two sweeps overlap', async () => {
        const { customer, order } = await makeOrder();
        await Promise.all([sweepGhostOrders(), sweepGhostOrders(), sweepGhostOrders()]);
        const c = await Customer.findById(customer._id).lean();
        expect(c.wallet.balance).toBe(1100);
        expect(await WalletTxn.countDocuments({ userId: customer._id, type: 'REFUND', refId: String(order._id) })).toBe(1);
        expect((await ShopOrder.findById(order._id).lean()).status).toBe('CANCELLED');
    });

    it('does not touch an order the shop accepted in the meantime', async () => {
        const { customer, order } = await makeOrder();
        // Shop accepts after the sweep's query but before it writes: simulate by accepting first,
        // while the sweep still holds a stale copy.
        const realFind = ShopOrder.find.bind(ShopOrder);
        jest.spyOn(ShopOrder, 'find').mockImplementationOnce(async (...a) => {
            const stale = await realFind(...a);
            await ShopOrder.updateOne({ _id: order._id }, { $set: { status: 'ACCEPTED' } });
            return stale;
        });
        await sweepGhostOrders();
        expect((await ShopOrder.findById(order._id).lean()).status).toBe('ACCEPTED');
        expect((await Customer.findById(customer._id).lean()).wallet.balance).toBe(1000);
        expect(await WalletTxn.countDocuments({ type: 'REFUND' })).toBe(0);
    });
});

describe('ghost quote sweep', () => {
    it('does not cancel a job the customer accepted while the sweep was running', async () => {
        const customer = await createTestUser({ role: 'CUSTOMER', email: 'c2@t.com', phone: '8500000003' });
        const job = await Job.create({
            customerId: customer._id, category: 'Plumbing', description: 'x', status: 'QUOTES_RECEIVED',
            location: { type: 'Point', coordinates: [77.2, 28.6], address: 'a' }, timeSlot: 'urgent'
        });
        if (!job) throw new Error('fixture failed');
        await Job.collection.updateOne({ _id: job._id }, { $set: { createdAt: new Date(Date.now() - 3 * 3600 * 1000) } });
        const realFind = Job.find.bind(Job);
        jest.spyOn(Job, 'find').mockImplementationOnce(async (...a) => {
            const stale = await realFind(...a);
            await Job.updateOne({ _id: job._id }, { $set: { status: 'ASSIGNED' } });
            return stale;
        });
        await sweepGhostQuotes();
        expect((await Job.findById(job._id).lean()).status).toBe('ASSIGNED');
    });
});

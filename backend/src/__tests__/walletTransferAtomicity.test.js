const request = require('supertest');
const app = require('../app');
const Customer = require('../modules/customer/customer.model');
const WalletTxn = require('../modules/wallet/wallet.model');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { jest.restoreAllMocks(); await clearCollections(); }, 10000);

let sender, recipient, token;
const bal = async (u) => (await Customer.findById(u._id).lean()).wallet.balance;
const transfer = (amount, phone = '8800000002', t = token) =>
    request(app).post('/api/v1/wallet/transfer').set({ Authorization: `Bearer ${t}` })
        .send({ recipientPhone: phone, amount });

beforeEach(async () => {
    sender = await createTestUser({ role: 'CUSTOMER', email: 's@t.com', phone: '8800000001', wallet: { balance: 1000 } });
    recipient = await createTestUser({ role: 'CUSTOMER', email: 'r@t.com', phone: '8800000002', wallet: { balance: 0 } });
    token = generateToken(sender);
});

describe('wallet transfer is all-or-nothing', () => {
    it('moves the money and writes both ledger rows', async () => {
        const res = await transfer(250);
        expect(res.status).toBe(200);
        expect(await bal(sender)).toBe(750);
        expect(await bal(recipient)).toBe(250);
        const rows = await WalletTxn.find({ type: { $in: ['TRANSFER_SENT', 'TRANSFER_RECEIVED'] } }).lean();
        expect(rows.map((r) => r.type).sort()).toEqual(['TRANSFER_RECEIVED', 'TRANSFER_SENT']);
    });

    it('reverses everything when the first ledger row cannot be written', async () => {
        jest.spyOn(WalletTxn, 'create').mockRejectedValueOnce(new Error('disk full'));
        const res = await transfer(250);
        expect(res.status).toBe(500);
        expect(res.body.message).toMatch(/no money was moved/i);
        expect(await bal(sender)).toBe(1000);
        expect(await bal(recipient)).toBe(0);
        expect(await WalletTxn.countDocuments({ type: { $in: ['TRANSFER_SENT', 'TRANSFER_RECEIVED'] } })).toBe(0);
    });

    it('reverses everything (and removes the first row) when the second ledger row fails', async () => {
        const real = WalletTxn.create.bind(WalletTxn);
        let calls = 0;
        jest.spyOn(WalletTxn, 'create').mockImplementation((doc, ...rest) => {
            calls += 1;
            if (calls === 2) return Promise.reject(new Error('write conflict'));
            return real(doc, ...rest);
        });
        const res = await transfer(250);
        expect(res.status).toBe(500);
        expect(await bal(sender)).toBe(1000);
        expect(await bal(recipient)).toBe(0);
        expect(await WalletTxn.countDocuments({ type: 'TRANSFER_SENT' })).toBe(0);
    });

    it('does not move money when the balance is insufficient', async () => {
        const res = await transfer(5000);
        expect(res.status).toBe(402);
        expect(await bal(sender)).toBe(1000);
        expect(await bal(recipient)).toBe(0);
    });

    it('20 parallel transfers of 100 from a 1000 balance succeed exactly 10 times (no overspend)', async () => {
        const results = await Promise.all(Array.from({ length: 20 }, () => transfer(100)));
        expect(results.filter((r) => r.status === 200).length).toBe(10);
        expect(results.filter((r) => r.status === 402).length).toBe(10);
        expect(await bal(sender)).toBe(0);
        expect(await bal(recipient)).toBe(1000);
        expect(await WalletTxn.countDocuments({ type: 'TRANSFER_SENT' })).toBe(10);
    });

    it('total money is conserved across a mixed burst', async () => {
        await Promise.all([transfer(300), transfer(300), transfer(300), transfer(300), transfer(300)]);
        expect((await bal(sender)) + (await bal(recipient))).toBe(1000);
    });

    it.each([0, -5, 'abc', null, 100001, Infinity])('rejects invalid amount %p without moving money', async (amt) => {
        const res = await transfer(amt);
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(await bal(sender)).toBe(1000);
    });

    it('rejects a transfer to yourself and to an unknown number', async () => {
        expect((await transfer(10, '8800000001')).status).toBe(400);
        expect((await transfer(10, '8899999999')).status).toBe(404);
        expect(await bal(sender)).toBe(1000);
    });

    it('a worker cannot drain the platform safety reserve', async () => {
        const w = await createTestUser({ role: 'WORKER', email: 'w@t.com', phone: '8800000003', wallet: { balance: 150 } });
        const wt = generateToken(w);
        expect((await transfer(100, '8800000002', wt)).status).toBe(402);
        expect((await transfer(50, '8800000002', wt)).status).toBe(200);
        expect(await bal(w)).toBe(100);
    });
});

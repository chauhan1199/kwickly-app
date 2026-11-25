const request = require('supertest');
const mongoose = require('mongoose');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');
const app = require('../app');

const Customer = require('../modules/customer/customer.model');
const Shop = require('../modules/shop/shop.model');
const Job = require('../modules/job/job.model');
const Payout = require('../modules/payout/payout.model');
const Settlement = require('../modules/settlement/settlement.model');
const Dispute = require('../modules/dispute/dispute.model');
const Payment = require('../modules/payment/payment.model');
const Product = require('../modules/product/product.model');
const ShopOrder = require('../modules/shoporder/shoporder.model');
const AppSettings = require('../modules/settings/settings.model');
const { WorkerSubscription } = require('../modules/subscription/subscription.model');
const { sweepExpiredSubscriptions, sweepGhostOrders } = require('../workers/cronEngine');
const { emitToRoom } = require('../helpers/socket.helper');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

describe('Security, Isolation & Financial Loophole Regressions', () => {
    let admin, adminToken, customer1, cust1Token, customer2, cust2Token, worker, workerToken, shopOwner, shopToken, shop;

    beforeEach(async () => {
        await AppSettings.create({ isSingleton: 'CONFIG', wallet: { minimumBalance: 100 } });

        admin = await createTestUser({ role: 'ADMIN', email: 'lh-admin@test.com', phone: '9100000001' });
        adminToken = generateToken(admin);

        customer1 = await createTestUser({ role: 'CUSTOMER', email: 'lh-c1@test.com', phone: '9100000002', wallet: { balance: 2000 } });
        cust1Token = generateToken(customer1);

        customer2 = await createTestUser({ role: 'CUSTOMER', email: 'lh-c2@test.com', phone: '9100000003', wallet: { balance: 2000 } });
        cust2Token = generateToken(customer2);

        worker = await createTestUser({
            role: 'WORKER', email: 'lh-w@test.com', phone: '9100000004',
            wallet: { balance: 250 }, kyc: { status: 'APPROVED' }
        });
        workerToken = generateToken(worker);

        shopOwner = await createTestUser({ role: 'SHOP', email: 'lh-s@test.com', phone: '9100000005' });
        shopToken = generateToken(shopOwner);
        shop = await Shop.create({
            ownerId: shopOwner._id, name: 'Loophole Test Shop', address: 'Test Addr',
            location: { type: 'Point', coordinates: [77.36, 28.62] },
            kyc: { status: 'APPROVED' }, isOnline: true, wallet: { balance: 500 }
        });
    });

    it('hides security.completionOtp from GET /api/v1/customers/jobs/active', async () => {
        await Job.create({
            customerId: customer1._id,
            workerId: worker._id,
            category: 'Plumbing',
            status: 'IN_PROGRESS',
            location: { type: 'Point', coordinates: [77.36, 28.62] },
            security: { arrivalOtp: '1234', completionOtp: '9876' }
        });

        const res = await request(app)
            .get('/api/v1/customers/jobs/active')
            .set('Authorization', `Bearer ${cust1Token}`);

        expect(res.status).toBe(200);
        expect(res.body.data).toBeTruthy();
        expect(res.body.data.security?.completionOtp).toBeUndefined();
    });

    it('blocks cross-user IDOR on GET /api/v1/payments/:id and /status/:id', async () => {
        const payment = await Payment.create({
            razorpayOrderId: 'upi_ord_idor_1',
            amount: 500,
            userId: customer1._id,
            status: 'CREATED',
            method: 'UPI'
        });

        const r1 = await request(app)
            .get(`/api/v1/payments/${payment._id}`)
            .set('Authorization', `Bearer ${cust2Token}`);
        expect(r1.status).toBe(403);

        const r2 = await request(app)
            .get(`/api/v1/payments/status/${payment._id}`)
            .set('Authorization', `Bearer ${cust2Token}`);
        expect(r2.status).toBe(403);

        const ownerRead = await request(app)
            .get(`/api/v1/payments/${payment._id}`)
            .set('Authorization', `Bearer ${cust1Token}`);
        expect(ownerRead.status).toBe(200);
    });

    it('rejects negative/excess payment refunds and blocks concurrent double refunds', async () => {
        const payment = await Payment.create({
            razorpayOrderId: 'upi_ord_ref_race',
            amount: 400,
            userId: customer1._id,
            status: 'CAPTURED',
            method: 'UPI'
        });

        const negRes = await request(app)
            .post('/api/v1/payments/refund')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ orderId: undefined, amount: -50 });
        expect([400, 404]).toContain(negRes.status);

        const orderId = new mongoose.Types.ObjectId();
        await Payment.findByIdAndUpdate(payment._id, { orderId });

        const overRes = await request(app)
            .post('/api/v1/payments/refund')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ orderId: String(orderId), amount: 999 });
        expect(overRes.status).toBe(400);

        const [a, b] = await Promise.all([
            request(app).post('/api/v1/payments/refund').set('Authorization', `Bearer ${adminToken}`).send({ orderId: String(orderId), amount: 400 }),
            request(app).post('/api/v1/payments/refund').set('Authorization', `Bearer ${adminToken}`).send({ orderId: String(orderId), amount: 400 })
        ]);
        expect([a.status, b.status].sort()).toEqual([200, 400]);

        const freshCust = await Customer.findById(customer1._id).lean();
        expect(freshCust.wallet.balance).toBe(2400);
    });

    it('enforces minimum safety reserve on worker /earnings/withdraw and P2P transfers', async () => {
        // Worker has 250; minBalance is 100 -> max withdrawable is 150
        const bypassWithdraw = await request(app)
            .post('/api/v1/workers/earnings/withdraw')
            .set('Authorization', `Bearer ${workerToken}`)
            .send({ amount: 200, payoutMethod: 'worker@upi' });
        expect(bypassWithdraw.status).toBe(402);

        const bypassP2p = await request(app)
            .post('/api/v1/wallet/transfer')
            .set('Authorization', `Bearer ${workerToken}`)
            .send({ recipientPhone: customer1.phone, amount: 200 });
        expect(bypassP2p.status).toBe(402);

        const okWithdraw = await request(app)
            .post('/api/v1/workers/earnings/withdraw')
            .set('Authorization', `Bearer ${workerToken}`)
            .send({ amount: 150, payoutMethod: 'worker@upi' });
        expect(okWithdraw.status).toBe(200);

        const freshWorker = await Customer.findById(worker._id).lean();
        expect(freshWorker.wallet.balance).toBe(100);
    });

    it('routes SHOP P2P transfer cleanly through Shop.wallet instead of Customer.wallet', async () => {
        const custToShop = await request(app)
            .post('/api/v1/wallet/transfer')
            .set('Authorization', `Bearer ${cust1Token}`)
            .send({ recipientPhone: shopOwner.phone, recipientRole: 'SHOP', amount: 200 });
        expect(custToShop.status).toBe(200);

        const freshShop = await Shop.findById(shop._id).lean();
        expect(freshShop.wallet.balance).toBe(700);
    });

    it('blocks backward TRANSFERRED -> REJECTED and concurrent double-reject on /api/v1/payouts/:id/status', async () => {
        const payout = await Payout.create({
            workerId: worker._id, amount: 100, status: 'PENDING', paymentMethod: 'UPI', paymentDetails: 'w@upi'
        });

        const transferred = await request(app)
            .patch(`/api/v1/payouts/${payout._id}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'TRANSFERRED', txnId: '483920194857' });
        expect(transferred.status).toBe(200);

        const backwardReject = await request(app)
            .patch(`/api/v1/payouts/${payout._id}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'REJECTED', rejectReason: 'Attempt refund after payout' });
        expect(backwardReject.status).toBe(409);

        // Concurrent reject race on a PENDING payout refunds only once
        const p2 = await Payout.create({
            workerId: worker._id, amount: 100, status: 'PENDING', paymentMethod: 'UPI', paymentDetails: 'w@upi'
        });
        const [r1, r2] = await Promise.all([
            request(app).patch(`/api/v1/payouts/${p2._id}/status`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'REJECTED', rejectReason: 'Race 1' }),
            request(app).patch(`/api/v1/payouts/${p2._id}/status`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'REJECTED', rejectReason: 'Race 2' })
        ]);
        expect([r1.status, r2.status].sort()).toEqual([200, 409]);

        const freshWorker = await Customer.findById(worker._id).lean();
        expect(freshWorker.wallet.balance).toBe(350);
    });

    it('blocks concurrent double-settlement on /api/v1/admin/settlements/:id/settle', async () => {
        const settlement = await Settlement.create({
            type: 'PRODUCT_ORDER', orderId: new mongoose.Types.ObjectId(), shopId: shop._id,
            customerId: customer1._id, totalAmount: 300, platformCommission: 0, shopEarning: 300, status: 'PENDING'
        });

        const [s1, s2] = await Promise.all([
            request(app).post(`/api/v1/admin/settlements/${settlement._id}/settle`).set('Authorization', `Bearer ${adminToken}`).send({}),
            request(app).post(`/api/v1/admin/settlements/${settlement._id}/settle`).set('Authorization', `Bearer ${adminToken}`).send({})
        ]);
        expect([s1.status, s2.status].sort()).toEqual([200, 400]);

        const freshShop = await Shop.findById(shop._id).lean();
        expect(freshShop.wallet.balance).toBe(800);
    });

    it('blocks negative refundAmount and concurrent double-refund on /api/v1/admin/disputes/:id/status', async () => {
        const job = await Job.create({
            customerId: customer1._id, workerId: worker._id, category: 'Plumbing', status: 'PAID',
            location: { type: 'Point', coordinates: [77.36, 28.62] },
            payment: { amount: 300, status: 'PAID', platformFee: 30, gst: 5.4, workerPayout: 264.6 }
        });
        const dispute = await Dispute.create({
            jobId: job._id, customerId: customer1._id, workerId: worker._id,
            issue: 'Test', reason: 'Test', status: 'OPEN'
        });

        const negRes = await request(app)
            .patch(`/api/v1/admin/disputes/${dispute._id}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'REFUNDED', refundAmount: -100 });
        expect(negRes.status).toBe(400);

        const [d1, d2] = await Promise.all([
            request(app).patch(`/api/v1/admin/disputes/${dispute._id}/status`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'REFUNDED', refundAmount: 300 }),
            request(app).patch(`/api/v1/admin/disputes/${dispute._id}/status`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'REFUNDED', refundAmount: 300 })
        ]);
        expect([d1.status, d2.status].sort()).toEqual([200, 409]);

        const freshCust = await Customer.findById(customer1._id).lean();
        expect(freshCust.wallet.balance).toBe(2300);
    });

    it('blocks concurrent double-approval on /api/v1/subscriptions/pending/:id/approve', async () => {
        const sub = await WorkerSubscription.create({
            workerId: worker._id, planId: 'monthly_pro', planName: 'Monthly Pro',
            amount: 199, startDate: new Date(), endDate: new Date(Date.now() + 86400000),
            payment: { status: 'PENDING', method: 'UPI', razorpayPaymentId: '412345678901' }
        });

        const [a1, a2] = await Promise.all([
            request(app).post(`/api/v1/subscriptions/pending/${sub._id}/approve`).set('Authorization', `Bearer ${adminToken}`).send({}),
            request(app).post(`/api/v1/subscriptions/pending/${sub._id}/approve`).set('Authorization', `Bearer ${adminToken}`).send({})
        ]);
        expect([a1.status, a2.status].sort()).toEqual([200, 400]);
    });

    it('requires password on /api/v1/customers/me/account instead of crashing 500', async () => {
        const res = await request(app)
            .delete('/api/v1/customers/me/account')
            .set('Authorization', `Bearer ${cust1Token}`)
            .send({});
        expect(res.status).toBe(400);
    });

    it('sweepExpiredSubscriptions marks both SHOP owner User and Shop offline and emits FORCED_OFFLINE', async () => {
        await Customer.findByIdAndUpdate(shopOwner._id, {
            isOnline: true,
            'subscription.isTrial': false,
            'subscription.expiryDate': new Date(Date.now() - 60 * 60 * 1000)
        });
        await Shop.findByIdAndUpdate(shop._id, { isOnline: true });

        await sweepExpiredSubscriptions();

        const freshOwner = await Customer.findById(shopOwner._id).lean();
        const freshShop = await Shop.findById(shop._id).lean();
        expect(freshOwner.isOnline).toBe(false);
        expect(freshShop.isOnline).toBe(false);
        expect(emitToRoom).toHaveBeenCalledWith(`shop_${shop._id}`, 'FORCED_OFFLINE', expect.objectContaining({ reason: expect.any(String) }));
        expect(emitToRoom).toHaveBeenCalledWith(`user_${shopOwner._id}`, 'FORCED_OFFLINE', expect.objectContaining({ reason: expect.any(String) }));
    });

    it('sweepGhostOrders cancels stale NEW orders older than 30m and restores Product stock', async () => {
        const product = await Product.create({
            shopId: shop._id,
            name: 'Cron Ghost Test Item',
            price: 150,
            stock: 7,
            category: 'Hardware',
            isAvailable: true
        });
        const order = await ShopOrder.create({
            orderNumber: `GHOST-${Date.now()}`,
            shopId: shop._id,
            customerId: customer1._id,
            items: [{ productId: product._id, name: product.name, price: 150, qty: 3, unit: 'pc' }],
            subtotal: 450,
            deliveryFee: 0,
            total: 450,
            paymentMethod: 'WALLET',
            payment: { method: 'WALLET', status: 'PAID', amount: 450 },
            deliveryAddress: '123 Ghost St',
            status: 'NEW'
        });
        await ShopOrder.collection.updateOne({ _id: order._id }, { $set: { createdAt: new Date(Date.now() - 35 * 60 * 1000) } });

        await sweepGhostOrders();

        const freshOrder = await ShopOrder.findById(order._id).lean();
        const freshProduct = await Product.findById(product._id).lean();
        const freshCust = await Customer.findById(customer1._id).lean();
        expect(freshOrder.status).toBe('CANCELLED');
        expect(freshOrder.payment.status).toBe('REFUNDED');
        expect(freshProduct.stock).toBe(10);
        expect(freshCust.wallet.balance).toBe(2450);
    });
});

const crypto = require('crypto');
const request = require('supertest');
const mongoose = require('mongoose');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');
const app = require('../app');

const Customer = require('../modules/customer/customer.model');
const Shop = require('../modules/shop/shop.model');
const Product = require('../modules/product/product.model');
const Job = require('../modules/job/job.model');
const ShopOrder = require('../modules/shoporder/shoporder.model');
const Payment = require('../modules/payment/payment.model');
const BankCredit = require('../modules/payment/bankCredit.model');
const { Promotion, UserPromoUsage } = require('../modules/promotion/promotion.model');
const AppSettings = require('../modules/settings/settings.model');
const { emitToRoom } = require('../helpers/socket.helper');
const { getCache } = require('../helpers/redis.helper');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); jest.clearAllMocks(); }, 10000);

describe('Security Audit Loophole Fixes — Regression Suite', () => {
    it('blocks cross-shop product injection and non-shop product writes', async () => {
        const customer = await createTestUser({ role: 'CUSTOMER', email: 'sec-c@test.com', phone: '9500000001' });
        const shop1Owner = await createTestUser({ role: 'SHOP', email: 'sec-s1@test.com', phone: '9500000002' });
        const shop2Owner = await createTestUser({ role: 'SHOP', email: 'sec-s2@test.com', phone: '9500000003' });

        const shop1 = await Shop.create({
            ownerId: shop1Owner._id, name: 'Shop 1', address: 'Addr 1',
            location: { type: 'Point', coordinates: [77.2, 28.6] }, kyc: { status: 'APPROVED' }
        });
        const shop2 = await Shop.create({
            ownerId: shop2Owner._id, name: 'Shop 2', address: 'Addr 2',
            location: { type: 'Point', coordinates: [77.2, 28.6] }, kyc: { status: 'APPROVED' }
        });

        const custRes = await request(app)
            .post('/api/v1/products')
            .set('Authorization', `Bearer ${generateToken(customer)}`)
            .send({ name: 'Hacker Item', price: 1, stock: 5 });
        expect(custRes.status).toBe(403);

        // Even if Shop 1 passes Shop 2's ID in body, created product belongs strictly to Shop 1
        const spoofRes = await request(app)
            .post('/api/v1/products')
            .set('Authorization', `Bearer ${generateToken(shop1Owner)}`)
            .send({ name: 'Legit Widget', price: 99, stock: 5, shopId: String(shop2._id) });
        expect(spoofRes.status).toBe(201);
        expect(String(spoofRes.body.data.shopId)).toBe(String(shop1._id));
        expect(await Product.countDocuments({ shopId: shop2._id })).toBe(0);
    });

    it('prevents non-shop shop creation, duplicate shops, trial resets, and unverified online toggle', async () => {
        const customer = await createTestUser({ role: 'CUSTOMER', email: 'sh-c@test.com', phone: '9500000010' });
        const rCust = await request(app)
            .post('/api/v1/shops')
            .set('Authorization', `Bearer ${generateToken(customer)}`)
            .send({ name: 'Rogue Shop', category: 'General', address: '123 Road' });
        expect(rCust.status).toBe(403);

        const oldOwner = await createTestUser({
            role: 'SHOP', email: 'sh-old@test.com', phone: '9500000011',
            subscription: { isTrial: false, trialEndDate: new Date(Date.now() - 86400000), expiryDate: new Date(Date.now() - 86400000) }
        });
        const oldToken = generateToken(oldOwner);

        const createRes = await request(app)
            .post('/api/v1/shops')
            .set('Authorization', `Bearer ${oldToken}`)
            .send({ name: 'Old Owner Shop', category: 'General', address: '123 Road' });
        expect(createRes.status).toBe(201);
        // Should NOT mint a fresh free trial
        expect(createRes.body.data.subscription.status).toBe('EXPIRED');
        expect(createRes.body.data.subscription.isTrial).toBe(false);

        const dupRes = await request(app)
            .post('/api/v1/shops')
            .set('Authorization', `Bearer ${oldToken}`)
            .send({ name: 'Second Shop', category: 'General', address: '123 Road' });
        expect(dupRes.status).toBe(409);

        // Cannot toggle online while KYC is PENDING or subscription is EXPIRED
        const onlineUnverified = await request(app)
            .patch('/api/v1/shops/my')
            .set('Authorization', `Bearer ${oldToken}`)
            .send({ isOnline: true });
        expect(onlineUnverified.status).toBe(403);

        await Shop.findByIdAndUpdate(createRes.body.data._id, { 'kyc.status': 'APPROVED' });
        const onlineExpired = await request(app)
            .patch('/api/v1/shops/my')
            .set('Authorization', `Bearer ${oldToken}`)
            .send({ isOnline: true });
        expect(onlineExpired.status).toBe(402);
    });

    it('stops reassignWorker OTP leak and blocks resolveDispute free-money minting & race', async () => {
        const admin = await createTestUser({ role: 'ADMIN', email: 'dj-a@test.com', phone: '9500000020' });
        const customer = await createTestUser({ role: 'CUSTOMER', email: 'dj-c@test.com', phone: '9500000021', wallet: { balance: 100 } });
        const worker = await createTestUser({ role: 'WORKER', email: 'dj-w@test.com', phone: '9500000022', wallet: { balance: 500 } });
        const poorWorker = await createTestUser({ role: 'WORKER', email: 'dj-w2@test.com', phone: '9500000023', wallet: { balance: 20 } });

        const jobToReassign = await Job.create({
            customerId: customer._id, workerId: worker._id, category: 'Plumbing',
            status: 'ALLOCATED', location: { type: 'Point', coordinates: [77.2, 28.6] },
            payment: { amount: 500, workerPayout: 441 }
        });
        const reassignRes = await request(app)
            .patch(`/api/v1/jobs/${jobToReassign._id}/reassign`)
            .set('Authorization', `Bearer ${generateToken(admin)}`)
            .send({ workerId: String(poorWorker._id) });
        expect(reassignRes.status).toBe(200);
        const quoteCall = emitToRoom.mock.calls.find(c => c[0] === `worker_${poorWorker._id}` && c[1] === 'QUOTE_ACCEPTED');
        expect(quoteCall).toBeDefined();
        expect(quoteCall[2].arrivalOtp).toBeUndefined();

        // Dispute with insufficient worker balance cannot mint free customer money
        const cashDisputed = await Job.create({
            customerId: customer._id, workerId: poorWorker._id, category: 'Plumbing',
            status: 'DISPUTED', location: { type: 'Point', coordinates: [77.2, 28.6] },
            payment: { amount: 500, status: 'PENDING', platformFee: 50, gst: 9 },
            dispute: { reportedBy: 'WORKER', amountReceived: 300, shortAmount: 200, status: 'OPEN' }
        });
        const failRefund = await request(app)
            .patch(`/api/v1/jobs/${cashDisputed._id}/resolve-dispute`)
            .set('Authorization', `Bearer ${generateToken(admin)}`)
            .send({ resolution: 'REFUND_CUSTOMER' });
        expect(failRefund.status).toBe(400);
        expect((await Customer.findById(customer._id)).wallet.balance).toBe(100);

        // With funded worker, concurrent REFUND_CUSTOMER succeeds strictly once and debits worker
        const fundedDisputed = await Job.create({
            customerId: customer._id, workerId: worker._id, category: 'Plumbing',
            status: 'DISPUTED', location: { type: 'Point', coordinates: [77.2, 28.6] },
            payment: { amount: 500, status: 'PENDING', platformFee: 50, gst: 9 },
            dispute: { reportedBy: 'WORKER', amountReceived: 300, shortAmount: 200, status: 'OPEN' }
        });
        const [r1, r2] = await Promise.all([
            request(app).patch(`/api/v1/jobs/${fundedDisputed._id}/resolve-dispute`).set('Authorization', `Bearer ${generateToken(admin)}`).send({ resolution: 'REFUND_CUSTOMER' }),
            request(app).patch(`/api/v1/jobs/${fundedDisputed._id}/resolve-dispute`).set('Authorization', `Bearer ${generateToken(admin)}`).send({ resolution: 'REFUND_CUSTOMER' })
        ]);
        expect([r1.status, r2.status].sort()).toEqual([200, 409]);
        expect((await Customer.findById(worker._id)).wallet.balance).toBe(300);
        expect((await Customer.findById(customer._id)).wallet.balance).toBe(300);
    });

    it('enforces ownership, PAID state, and purpose integrity in verifyPayment', async () => {
        const cust1 = await createTestUser({ role: 'CUSTOMER', email: 'vp-c1@test.com', phone: '9500000030' });
        const cust2 = await createTestUser({ role: 'CUSTOMER', email: 'vp-c2@test.com', phone: '9500000031' });
        const shopOwner = await createTestUser({ role: 'SHOP', email: 'vp-s@test.com', phone: '9500000032' });
        const shop = await Shop.create({
            ownerId: shopOwner._id, name: 'VP Shop', address: 'Addr',
            location: { type: 'Point', coordinates: [77.2, 28.6] }, kyc: { status: 'APPROVED' }
        });
        const order = await ShopOrder.create({
            orderNumber: 'SEC-ORD-1',
            shopId: shop._id, customerId: cust1._id, items: [{ name: 'Item', price: 200, qty: 1 }],
            subtotal: 200, total: 200, status: 'NEW', payment: { amount: 200, status: 'PENDING', method: 'UPI' }
        });
        const payment = await Payment.create({
            orderId: order._id, razorpayOrderId: 'upi_ord_owner_1', amount: 200,
            userId: cust1._id, status: 'CREATED', method: 'UPI',
            metadata: { notes: { purpose: 'shop_order', orderId: String(order._id) } }
        });

        // Cross-user verify attempt is forbidden
        const idorRes = await request(app)
            .post('/api/v1/payments/verify')
            .set('Authorization', `Bearer ${generateToken(cust2)}`)
            .send({ upiOrderId: 'upi_ord_owner_1', orderId: String(order._id), utrNumber: '482910384756' });
        expect(idorRes.status).toBe(403);

        // Already-PAID order cannot be re-verified back to PENDING_VERIFICATION
        await ShopOrder.findByIdAndUpdate(order._id, { 'payment.status': 'PAID' });
        const paidRes = await request(app)
            .post('/api/v1/payments/verify')
            .set('Authorization', `Bearer ${generateToken(cust1)}`)
            .send({ upiOrderId: 'upi_ord_owner_1', orderId: String(order._id), utrNumber: '482910384756' });
        expect(paidRes.status).toBe(409);

        // Purpose diversion blocked on a fresh unpaid shop_order intent
        const order2 = await ShopOrder.create({
            orderNumber: 'SEC-ORD-2',
            shopId: shop._id, customerId: cust1._id, items: [{ name: 'Item 2', price: 200, qty: 1 }],
            subtotal: 200, total: 200, status: 'NEW', payment: { amount: 200, status: 'PENDING', method: 'UPI' }
        });
        const payment2 = await Payment.create({
            orderId: order2._id, razorpayOrderId: 'upi_ord_owner_2', amount: 200,
            userId: cust1._id, status: 'CREATED', method: 'UPI',
            metadata: { notes: { purpose: 'shop_order', orderId: String(order2._id) } }
        });
        await BankCredit.create({ utr: '592837461029', amount: 200, isClaimed: false });
        const divertRes = await request(app)
            .post('/api/v1/payments/verify')
            .set('Authorization', `Bearer ${generateToken(cust1)}`)
            .send({ upiOrderId: payment2.razorpayOrderId, utrNumber: '592837461029', purpose: 'wallet_topup', amount: 200 });
        expect(divertRes.status).toBe(200);
        expect((await Customer.findById(cust1._id)).wallet.balance).toBe(0);
    });

    it('enforces subscription role binding and activates when BankCredit already exists', async () => {
        await AppSettings.create({
            isSingleton: 'CONFIG',
            subscriptionPlans: [
                { id: 'worker_pro', label: 'Worker Pro', price: 199, durationDays: 30, isActive: true, targetRole: 'WORKER' },
                { id: 'shop_pro', label: 'Shop Pro', price: 399, durationDays: 30, isActive: true, targetRole: 'SHOP' }
            ]
        });
        const shopOwner = await createTestUser({ role: 'SHOP', email: 'sb-s@test.com', phone: '9500000035', wallet: { balance: 0 } });
        await Shop.create({
            ownerId: shopOwner._id, name: 'Sub Shop', address: 'Addr',
            location: { type: 'Point', coordinates: [77.2, 28.6] }, wallet: { balance: 500 }
        });

        // Shop owner omitting targetRole cannot subscribe to worker_pro under Customer wallet
        const crossRoleRes = await request(app)
            .post('/api/v1/subscriptions/subscribe')
            .set('Authorization', `Bearer ${generateToken(shopOwner)}`)
            .send({ planId: 'worker_pro', paymentMethod: 'WALLET' });
        expect(crossRoleRes.status).toBe(404);

        // Pre-received BankCredit instantly activates valid Direct-UPI shop subscription
        await BankCredit.create({ utr: '738291046582', amount: 399, isClaimed: false });
        const instantSub = await request(app)
            .post('/api/v1/subscriptions/subscribe')
            .set('Authorization', `Bearer ${generateToken(shopOwner)}`)
            .send({ planId: 'shop_pro', paymentMethod: 'UPI', utrNumber: '738291046582' });
        expect(instantSub.status).toBe(201);
        expect(instantSub.body.data.verified).toBe(true);
        expect(instantSub.body.data.status).toBe('COMPLETED');
    });

    it('rejects webhook query-string secrets and stale timestamps while verifying valid HMAC SMS', async () => {
        const prevEnv = process.env.NODE_ENV;
        const prevSecret = process.env.UPI_PROVIDER_WEBHOOK_SECRET;
        process.env.NODE_ENV = 'production';
        process.env.UPI_PROVIDER_WEBHOOK_SECRET = 'LiveWebhookSecret_9876';

        try {
            const querySecretRes = await request(app)
                .post('/api/v1/payments/free-upi-webhook?secret=LiveWebhookSecret_9876')
                .send({ message: 'A/c credited Rs 100 UPI Ref 412345678901' });
            expect(querySecretRes.status).toBe(401);

            const caseSecretRes = await request(app)
                .post('/api/v1/payments/free-upi-webhook')
                .send({ secret: 'livewebhooksecret_9876', message: 'A/c credited Rs 100 UPI Ref 412345678901' });
            expect(caseSecretRes.status).toBe(401);

            const stalePayload = JSON.stringify({
                message: 'A/c XX1 credited by Rs 100.00 Ref No 412345678901',
                timestamp: Date.now() - 10 * 60 * 1000
            });
            const staleSig = crypto.createHmac('sha256', process.env.UPI_PROVIDER_WEBHOOK_SECRET).update(stalePayload).digest('hex');
            const staleRes = await request(app)
                .post('/api/v1/payments/free-upi-webhook')
                .set('Content-Type', 'application/json')
                .set('X-Upi-Signature', staleSig)
                .send(stalePayload);
            expect(staleRes.status).toBe(400);

            const freshPayload = JSON.stringify({
                message: 'Your A/c XX12 credited by Rs.350.00 UPI Ref No 612345678904',
                timestamp: Date.now()
            });
            const freshSig = crypto.createHmac('sha256', process.env.UPI_PROVIDER_WEBHOOK_SECRET).update(freshPayload).digest('hex');
            const okRes = await request(app)
                .post('/api/v1/payments/free-upi-webhook')
                .set('Content-Type', 'application/json')
                .set('X-Upi-Signature', freshSig)
                .send(freshPayload);
            expect(okRes.status).toBe(200);
            expect(okRes.body.utr).toBe('612345678904');
        } finally {
            process.env.NODE_ENV = prevEnv;
            if (prevSecret === undefined) delete process.env.UPI_PROVIDER_WEBHOOK_SECRET;
            else process.env.UPI_PROVIDER_WEBHOOK_SECRET = prevSecret;
        }
    });

    it('blocks suspended users, locks MPIN brute force, strips checkStatus PII, and prevents promo race & deletion leaks', async () => {
        const admin = await createTestUser({ role: 'ADMIN', email: 'su-a@test.com', phone: '9500000040' });
        const cust = await createTestUser({ role: 'CUSTOMER', name: 'Private Name', email: 'su-c@test.com', phone: '9500000041', wallet: { balance: 1000 } });
        const custToken = generateToken(cust);

        // checkStatus strips PII
        getCache.mockResolvedValue(null);
        const csRes = await request(app).post('/api/v1/auth/check-status').send({ phone: '9500000041' });
        expect(csRes.status).toBe(200);
        expect(csRes.body.data.name).toBeUndefined();
        expect(csRes.body.data.accounts[0].name).toBeUndefined();

        // MPIN brute-force lockout after 5 bad guesses
        let failedCount = 0;
        getCache.mockImplementation(async (key) => (
            key === `otp_verify_attempts:mpin_${cust._id}` && failedCount > 0 ? { verifyCount: failedCount } : null
        ));
        for (let i = 0; i < 5; i++) {
            const badLogin = await request(app).post('/api/v1/auth/login').send({ phone: '9500000041', mpin: '9999', role: 'CUSTOMER' });
            expect(badLogin.status).toBe(401);
            failedCount++;
        }
        const lockedLogin = await request(app).post('/api/v1/auth/login').send({ phone: '9500000041', password: 'password123', role: 'CUSTOMER' });
        expect(lockedLogin.status).toBe(429);
        getCache.mockResolvedValue(null);

        // Admin deactivate revokes access
        const toggleRes = await request(app)
            .patch(`/api/v1/admin/users/${cust._id}/toggle-status`)
            .set('Authorization', `Bearer ${generateToken(admin)}`);
        expect(toggleRes.status).toBe(200);
        expect(toggleRes.body.data.isSuspended).toBe(true);

        const blockedApi = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${custToken}`);
        expect(blockedApi.status).toBe(403);

        const blockedLogin = await request(app).post('/api/v1/auth/login').send({ phone: '9500000041', password: 'password123', role: 'CUSTOMER' });
        expect(blockedLogin.status).toBe(403);

        // Re-activate and verify promo concurrency & deleteAccount restoration
        await request(app).patch(`/api/v1/admin/users/${cust._id}/toggle-status`).set('Authorization', `Bearer ${generateToken(admin)}`);

        const shopOwner = await createTestUser({ role: 'SHOP', email: 'pr-s@test.com', phone: '9500000042' });
        const shop = await Shop.create({
            ownerId: shopOwner._id, name: 'Promo Shop', address: 'Addr',
            location: { type: 'Point', coordinates: [77.2, 28.6] }, kyc: { status: 'APPROVED' }
        });
        const prod = await Product.create({ shopId: shop._id, name: 'Bolt', price: 100, stock: 10, isActive: true });
        await Promotion.create({ code: 'ONCE50', title: 'Once 50', type: 'FLAT_DISCOUNT', value: 50, isActive: true, maxUsesPerUser: 1, maxUsesTotal: 10 });
        await AppSettings.create({ isSingleton: 'CONFIG' });

        const orderPayload = {
            shopId: String(shop._id),
            items: [{ productId: String(prod._id), name: 'Bolt', price: 100, qty: 1 }],
            paymentMethod: 'WALLET',
            deliveryAddress: '123 Street',
            deliveryLocation: { type: 'Point', coordinates: [77.2, 28.6] },
            promoCode: 'ONCE50'
        };
        const [o1, o2, o3] = await Promise.all([
            request(app).post('/api/v1/shoporders').set('Authorization', `Bearer ${custToken}`).send(orderPayload),
            request(app).post('/api/v1/shoporders').set('Authorization', `Bearer ${custToken}`).send(orderPayload),
            request(app).post('/api/v1/shoporders').set('Authorization', `Bearer ${custToken}`).send(orderPayload)
        ]);
        const statuses = [o1.status, o2.status, o3.status];
        expect(statuses.filter(s => s === 201).length).toBe(1);
        expect(statuses.filter(s => s === 400).length).toBe(2);

        // Deleting account restores stock and refunds PAID order
        const delRes = await request(app)
            .delete('/api/v1/customers/me/account')
            .set('Authorization', `Bearer ${custToken}`)
            .send({ password: 'password123' });
        expect(delRes.status).toBe(200);
        expect((await Product.findById(prod._id)).stock).toBe(10);
        expect((await Customer.findById(cust._id)).wallet.balance).toBe(1000);
    });

    it('blocks unsafe file uploads, unsafe URLs, and CSV formula injection', async () => {
        const admin = await createTestUser({ role: 'ADMIN', email: 'ex-a@test.com', phone: '9500000050' });
        const worker = await createTestUser({ role: 'WORKER', email: 'ex-w@test.com', phone: '9500000051' });

        // Unsafe documentUrl blocked
        const ssrfRes = await request(app)
            .patch('/api/v1/workers/me/kyc')
            .set('Authorization', `Bearer ${generateToken(worker)}`)
            .send({ documentType: 'AADHAR', documentUrl: 'http://127.0.0.1/secret' });
        expect(ssrfRes.status).toBe(400);

        // SVG upload rejected
        const svgRes = await request(app)
            .post(`/api/v1/admin/workers/${worker._id}/kyc-documents`)
            .set('Authorization', `Bearer ${generateToken(admin)}`)
            .attach('document', Buffer.from('<svg onload="alert(1)"></svg>'), { filename: 'x.svg', contentType: 'image/svg+xml' });
        expect([400, 500]).toContain(svgRes.status);

        // Spoofed octet-stream non-image rejected
        const exeRes = await request(app)
            .post(`/api/v1/admin/workers/${worker._id}/kyc-documents`)
            .set('Authorization', `Bearer ${generateToken(admin)}`)
            .attach('document', Buffer.from('MZ\x90\x00notanimage'), { filename: 'evil.bin', contentType: 'application/octet-stream' });
        expect(exeRes.status).toBe(400);

        // CSV formula prefix neutralized
        await createTestUser({ role: 'CUSTOMER', name: '=CMD("calc")', email: 'formula@test.com', phone: '9500000052' });
        const csvRes = await request(app)
            .get('/api/v1/admin/customers/export')
            .set('Authorization', `Bearer ${generateToken(admin)}`);
        expect(csvRes.status).toBe(200);
        expect(csvRes.text).toContain('"\'=CMD(""calc"")"');
    });
});

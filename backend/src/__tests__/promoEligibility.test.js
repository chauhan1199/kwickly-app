const request = require('supertest');
const app = require('../app');
const { Promotion } = require('../modules/promotion/promotion.model');
const { promoIneligibleReason } = require('../helpers/promo.helper');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

const mkPromo = (over = {}) => Promotion.create({
    code: 'TESTPROMO', title: 'Test', type: 'FLAT_DISCOUNT', value: 10, isActive: true, minOrderAmount: 0, ...over,
});
const validate = (token, body = {}) =>
    request(app).post('/api/v1/promotions/validate').set({ Authorization: `Bearer ${token}` })
        .send({ code: 'TESTPROMO', orderAmount: 500, ...body });

describe('promoIneligibleReason', () => {
    it('blocks a promo that has not started', () => {
        expect(promoIneligibleReason({ startAt: new Date(Date.now() + 86400000) }, { role: 'CUSTOMER' })).toMatch(/not active yet/);
    });
    it('blocks a role outside applicableRoles, allows empty list', () => {
        expect(promoIneligibleReason({ applicableRoles: ['SHOP'] }, { role: 'CUSTOMER' })).toMatch(/account type/);
        expect(promoIneligibleReason({ applicableRoles: [] }, { role: 'CUSTOMER' })).toBeNull();
        expect(promoIneligibleReason({ applicableRoles: ['CUSTOMER'] }, { role: 'CUSTOMER' })).toBeNull();
    });
});

describe('POST /promotions/validate', () => {
    it('rejects a not-yet-active promo', async () => {
        const u = await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '8700000001' });
        await mkPromo({ startAt: new Date(Date.now() + 86400000) });
        const res = await validate(generateToken(u));
        expect(res.status).toBe(400);
    });
    it('uses the authenticated role, not the client-supplied one', async () => {
        const u = await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '8700000001' });
        await mkPromo({ applicableRoles: ['SHOP'] });
        const res = await validate(generateToken(u), { userRole: 'SHOP' });
        expect(res.status).toBe(400);
    });
});

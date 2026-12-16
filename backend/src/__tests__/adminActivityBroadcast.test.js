const request = require('supertest');
const app = require('../app');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

const auth = (u) => ({ Authorization: `Bearer ${generateToken(u)}` });

describe('admin panel activity log via /admin/notifications/broadcast (targetRole ADMIN)', () => {
    it('is accepted, shows in the admin activity feed and never reaches customers', async () => {
        const admin = await createTestUser({ role: 'ADMIN', email: 'a@t.com', phone: '8100000001' });
        const customer = await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '8100000002' });

        const res = await request(app).post('/api/v1/admin/notifications/broadcast').set(auth(admin))
            .send({ title: 'Banner Created', message: 'Admin created banner "x"', targetRole: 'ADMIN' });
        expect(res.status).toBe(201);

        const feed = await request(app).get('/api/v1/admin/notifications/activity-logs').set(auth(admin));
        expect(JSON.stringify(feed.body)).toContain('Banner Created');

        const mine = await request(app).get('/api/v1/notifications/my').set(auth(customer));
        expect(JSON.stringify(mine.body)).not.toContain('Banner Created');
    });

    it('customers cannot broadcast', async () => {
        const customer = await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '8100000002' });
        const res = await request(app).post('/api/v1/admin/notifications/broadcast').set(auth(customer))
            .send({ title: 'x', message: 'y', targetRole: 'ADMIN' });
        expect(res.status).toBe(403);
    });
});

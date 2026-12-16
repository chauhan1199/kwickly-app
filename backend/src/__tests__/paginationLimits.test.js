const { normalizePagination } = require('../middleware/sanitize.middleware');

describe('normalizePagination', () => {
    it('clamps oversized limits to 500', () => {
        expect(normalizePagination({ limit: '99999999' }).limit).toBe('500');
    });
    it('keeps sane values and floors decimals', () => {
        expect(normalizePagination({ limit: '25', page: '3' })).toEqual({ limit: '25', page: '3' });
        expect(normalizePagination({ limit: '10.9' }).limit).toBe('10');
    });
    it('drops non-numeric, zero and negative values so defaults apply', () => {
        const q = normalizePagination({ limit: 'abc', page: '-4' });
        expect(q.limit).toBeUndefined();
        expect(q.page).toBeUndefined();
        expect(normalizePagination({ limit: '0' }).limit).toBeUndefined();
    });
    it('leaves queries without pagination untouched', () => {
        expect(normalizePagination({ search: 'x' })).toEqual({ search: 'x' });
    });
});

// Through the real app: Express 5 ignores `req.query = x`, so this guards the wiring itself.
const request = require('supertest');
const app = require('../app');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

describe('pagination and query sanitising through the app', () => {
    beforeAll(async () => { await setup(); }, 60000);
    afterAll(async () => { await teardown(); }, 30000);
    afterEach(async () => { await clearCollections(); }, 10000);

    it('a negative page / huge limit no longer causes a 500', async () => {
        const admin = await createTestUser({ role: 'ADMIN', email: 'a@t.com', phone: '8600000001' });
        const res = await request(app).get('/api/v1/admin/customers?page=-1&limit=999999')
            .set({ Authorization: `Bearer ${generateToken(admin)}` });
        expect(res.status).toBe(200);
    });

    it('strips $-operator keys from the query string (Express 5 getter case)', async () => {
        const express = require('express');
        const sanitizeMw = require('../middleware/sanitize.middleware');
        const probe = express();
        probe.use(sanitizeMw);
        probe.get('/p', (req, res) => res.json(req.query));
        const res = await request(probe).get('/p?$where=1&limit=99999&ok=1');
        expect(res.body).toEqual({ limit: '500', ok: '1' });
    });
});

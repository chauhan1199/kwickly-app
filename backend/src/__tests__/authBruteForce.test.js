/**
 * Brute-force lockouts must hold under PARALLEL guessing. The old read-then-write counter let a
 * burst of N concurrent wrong guesses count as a single failure, so the 5-try MPIN lockout and the
 * 15-try OTP lockout could be defeated by sending the guesses at the same time.
 */
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { setup, teardown, clearCollections, createTestUser } = require('./testSetup');

// testSetup mocks the redis helper without an atomic counter; give the mock a small working store.
const redis = require('../helpers/redis.helper');
const store = new Map();
redis.getCache = jest.fn(async (k) => (store.has(k) ? store.get(k) : null));
redis.setCache = jest.fn(async (k, v) => { store.set(k, v); });
redis.delCache = jest.fn(async (k) => { store.delete(k); });
redis.incrCache = jest.fn(async (k) => { const n = (Number(store.get(k)) || 0) + 1; store.set(k, n); return n; });

const app = require('../app');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
beforeEach(() => store.clear());
afterEach(async () => { await clearCollections(); }, 10000);

// NOTE: createTestUser stores a plain-text `password` override as-is, so pass a bcrypt hash.
const login = (phone, mpin) =>
    request(app).post('/api/v1/auth/login').send({ phone, mpin, role: 'CUSTOMER' });

describe('MPIN lockout', () => {
    beforeEach(async () => {
        await createTestUser({ role: 'CUSTOMER', email: 'b@t.com', phone: '9600000001', password: await bcrypt.hash('4821', 4) });
    });

    it('locks after 5 sequential wrong guesses, even for the correct MPIN afterwards', async () => {
        for (let i = 0; i < 5; i++) expect((await login('9600000001', '0000')).status).toBe(401);
        expect((await login('9600000001', '4821')).status).toBe(429);
    });

    it('holds when the wrong guesses are sent in parallel', async () => {
        const burst = await Promise.all(Array.from({ length: 30 }, () => login('9600000001', '0000')));
        expect(burst.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
        expect(burst.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(25);
        expect((await login('9600000001', '4821')).status).toBe(429);
    });

    it('a correct MPIN before the limit logs in and resets the counter', async () => {
        for (let i = 0; i < 3; i++) await login('9600000001', '0000');
        expect((await login('9600000001', '4821')).status).toBe(200);
        for (let i = 0; i < 4; i++) expect((await login('9600000001', '0000')).status).toBe(401);
        expect((await login('9600000001', '4821')).status).toBe(200);
    });

    it('lockout on one account does not lock another', async () => {
        await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '9600000002', password: await bcrypt.hash('1357', 4) });
        for (let i = 0; i < 6; i++) await login('9600000001', '0000');
        expect((await login('9600000002', '1357')).status).toBe(200);
    });
});

describe('OTP verify lockout', () => {
    const verify = (code) => request(app).post('/api/v1/auth/verify-otp')
        .send({ phone: '9600000010', code, role: 'CUSTOMER', name: 'Otp User' });

    beforeEach(() => { store.set('otp:9600000010', '1234'); });

    it('holds when wrong codes are sent in parallel', async () => {
        const burst = await Promise.all(Array.from({ length: 40 }, (_, i) => verify(String(5000 + i))));
        expect(burst.filter((r) => r.status === 400).length).toBeLessThanOrEqual(15);
        expect(burst.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(25);
        // the real code is now refused too
        expect((await verify('1234')).status).toBe(429);
    });

    it('the correct code works when under the limit', async () => {
        for (let i = 0; i < 3; i++) expect((await verify('0001')).status).toBe(400);
        expect((await verify('1234')).status).toBe(200);
    });
});

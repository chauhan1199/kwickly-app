/**
 * The arrival OTP is the only real proof a worker is physically at the job (GPS comes from the
 * worker's own device), so wrong guesses must be capped per job - including parallel guesses.
 */
const request = require('supertest');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

// testSetup mocks the redis helper without an atomic counter; give the mock a small working store.
const redis = require('../helpers/redis.helper');
const store = new Map();
redis.getCache = jest.fn(async (k) => (store.has(k) ? store.get(k) : null));
redis.setCache = jest.fn(async (k, v) => { store.set(k, v); });
redis.delCache = jest.fn(async (k) => { store.delete(k); });
redis.incrCache = jest.fn(async (k) => { const n = (Number(store.get(k)) || 0) + 1; store.set(k, n); return n; });

const app = require('../app');
const Job = require('../modules/job/job.model');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
beforeEach(() => store.clear());
afterEach(async () => { await clearCollections(); }, 10000);

const COORDS = [77.1, 28.6];
let customer, worker, workerToken, job;

beforeEach(async () => {
    customer = await createTestUser({ role: 'CUSTOMER', email: 'jc@t.com', phone: '8600000001' });
    worker = await createTestUser({ role: 'WORKER', email: 'jw@t.com', phone: '8600000002' });
    workerToken = generateToken(worker);
    job = await Job.create({
        customerId: customer._id, workerId: worker._id, category: 'Plumbing', status: 'ARRIVING',
        location: { type: 'Point', coordinates: COORDS },
        security: { arrivalOtp: '4321', completionOtp: '8765' }
    });
});

const start = (otp, t = workerToken) => request(app).post(`/api/v1/jobs/${job._id}/start`)
    .set({ Authorization: `Bearer ${t}` })
    .send({ arrivalOtp: otp, currentCoordinates: COORDS });

describe('Job arrival OTP', () => {
    it('correct OTP at the job location starts the job', async () => {
        const res = await start('4321');
        expect(res.status).toBe(200);
        expect((await Job.findById(job._id).lean()).status).toBe('IN_PROGRESS');
    });

    it('a wrong OTP is rejected and the job does not start', async () => {
        const res = await start('0000');
        expect(res.status).toBe(400);
        expect((await Job.findById(job._id).lean()).status).toBe('ARRIVING');
    });

    it('a few honest typos do not lock the worker out', async () => {
        for (let i = 0; i < 3; i++) expect((await start('0000')).status).toBe(400);
        expect((await start('4321')).status).toBe(200);
    });

    it('after 10 attempts further guesses are refused, even the correct OTP', async () => {
        for (let i = 0; i < 10; i++) expect((await start('0000')).status).toBe(400);
        expect((await start('0001')).status).toBe(429);
        expect((await start('4321')).status).toBe(429);
        expect((await Job.findById(job._id).lean()).status).toBe('ARRIVING');
    });

    it('holds against 60 parallel guesses', async () => {
        const guesses = Array.from({ length: 60 }, (_, i) => String(1000 + i));
        const burst = await Promise.all(guesses.map((g) => start(g)));
        expect(burst.filter((r) => r.status === 400).length).toBeLessThanOrEqual(10);
        expect(burst.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(50);
        expect((await Job.findById(job._id).lean()).status).toBe('ARRIVING');
    });

    it('the limit is per job, not global', async () => {
        for (let i = 0; i < 11; i++) await start('0000');
        const other = await Job.create({
            customerId: customer._id, workerId: worker._id, category: 'Electrician', status: 'ARRIVING',
            location: { type: 'Point', coordinates: COORDS }, security: { arrivalOtp: '1111' }
        });
        const res = await request(app).post(`/api/v1/jobs/${other._id}/start`)
            .set({ Authorization: `Bearer ${workerToken}` })
            .send({ arrivalOtp: '1111', currentCoordinates: COORDS });
        expect(res.status).toBe(200);
    });

    it("another worker cannot start someone else's job", async () => {
        const w2 = await createTestUser({ role: 'WORKER', email: 'jw2@t.com', phone: '8600000003' });
        expect((await start('4321', generateToken(w2))).status).toBe(404);
    });

    it('a customer cannot start a job', async () => {
        expect((await start('4321', generateToken(customer))).status).toBe(403);
    });
});

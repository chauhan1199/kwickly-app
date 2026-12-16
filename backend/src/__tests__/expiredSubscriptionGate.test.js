const request = require('supertest');
const app = require('../app');
const Job = require('../modules/job/job.model');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

const place = async (sub) => {
    const customer = await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '8300000001' });
    const worker = await createTestUser({
        role: 'WORKER', email: 'w@t.com', phone: '8300000002', isVerified: true, kyc: { status: 'APPROVED' },
        wallet: { balance: 500 }, subscription: sub
    });
    const job = await Job.create({
        customerId: customer._id, category: 'Plumbing', description: 'x', status: 'BROADCASTING', timeSlot: 'urgent',
        location: { type: 'Point', coordinates: [77.2, 28.6], address: 'a' }
    });
    return request(app).post('/api/v1/quotes').set({ Authorization: `Bearer ${generateToken(worker)}` })
        .send({ jobId: String(job._id), amount: 300, description: 'fix', timeToReach: '10 min' });
};

describe('quote gate respects an ended trial / expired plan even for a new account', () => {
    it('blocks a worker whose plan expired (isTrial=false) although the account is only days old', async () => {
        const res = await place({ isTrial: false, expiryDate: new Date(Date.now() - 86400000), trialEndDate: new Date(Date.now() - 2 * 86400000) });
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.status).not.toBe(500);
    });
    it('still allows a worker on a valid paid plan', async () => {
        const res = await place({ isTrial: false, expiryDate: new Date(Date.now() + 86400000) });
        expect([200, 201]).toContain(res.status);
    });
});

const request = require('supertest');
const app = require('../app');
const Customer = require('../modules/customer/customer.model');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

const docs = (n) => Array.from({ length: n }, (_, i) => ({ type: 'PAN', name: 'd' + i, docType: 'PAN', url: `https://res.cloudinary.com/demo/image/upload/d${i}.jpg` }));
const upload = (token) => request(app).patch('/api/v1/workers/me/kyc').set({ Authorization: `Bearer ${token}` })
    .send({ documentType: 'PAN', documentUrl: 'https://res.cloudinary.com/demo/image/upload/new.jpg' });

describe('worker KYC document cap', () => {
    it('accepts the 10th document and rejects the 11th without storing it', async () => {
        const w = await createTestUser({ role: 'WORKER', email: 'w@t.com', phone: '8400000001', kyc: { status: 'PENDING', documents: docs(9) } });
        const token = generateToken(w);
        expect((await upload(token)).status).toBe(200);
        const res = await upload(token);
        expect(res.status).toBe(400);
        expect((await Customer.findById(w._id).lean()).kyc.documents).toHaveLength(10);
    });
});

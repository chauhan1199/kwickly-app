/** The 25 > 50 > 75 km search: who is alerted, and who sees the job, in each round. */
const request = require('supertest');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');
const app = require('../app');
const Job = require('../modules/job/job.model');
const Quote = require('../modules/quote/quote.model');
const Category = require('../modules/category/category.model');
const { findEligibleWorkers } = require('../helpers/worker.helper');
const { sweepGhostQuotes } = require('../workers/cronEngine');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

const LOC = [72.5293, 23.0350];
const away = (km) => [LOC[0], LOC[1] + km / 111.19];

describe('job search rounds', () => {
    let job, workers, customer;

    beforeEach(async () => {
        const category = await Category.create({ name: 'Plumbing', subcategories: [{ name: 'Tap' }] });
        customer = await createTestUser({ role: 'CUSTOMER', email: 'jr@t.com', phone: '9700000000' });
        const worker = (n, km, city, extra = {}) => createTestUser({
            role: 'WORKER', email: `jr${n}@t.com`, phone: `970000000${n}`, isVerified: true, kyc: { status: 'APPROVED' }, isOnline: true, city,
            wallet: { balance: 500 }, subscription: { isTrial: true, trialEndDate: new Date(Date.now() + 864e5) },
            services: [{ category: category._id, categoryName: 'Plumbing', isActive: true }],
            activeLocation: { type: 'Point', coordinates: away(km) }, ...extra
        });
        workers = {
            near: await worker(1, 20, 'Ahmedabad'), // past the 10 km default, inside 25
            town: await worker(2, 40, 'Nadiad'),
            far: await worker(3, 70, 'Anand'),
            own15: await worker(4, 40, 'Ahmedabad', { serviceRadius: 15 }),
            own10: await worker(5, 20, 'Ahmedabad', { serviceRadius: 10, serviceRadiusSet: true })
        };
        job = await Job.create({
            customerId: customer._id, category: 'Plumbing', description: 'Tap leaking badly', status: 'BROADCASTING',
            location: { type: 'Point', coordinates: LOC }, addressDetails: { city: 'Ahmedabad', fullAddress: '1 Road' },
            broadcast: { round: 1, radiusKm: 25, lastAttemptAt: new Date() }, payment: { amount: 0, status: 'PENDING' }
        });
    });

    const names = (ids) => Object.keys(workers).filter((k) => ids.includes(String(workers[k]._id)));
    const listed = async () => {
        const out = [];
        for (const k of Object.keys(workers)) {
            const res = await request(app).get('/api/v1/jobs/available').set('Authorization', `Bearer ${generateToken(workers[k])}`);
            if (res.body.data?.length) out.push(k);
        }
        return out;
    };

    it.each([
        [1, 25, ['near']],
        [2, 50, ['near', 'town']],
        [3, 75, ['near', 'town', 'far']]
    ])('round %i (%i km) alerts and lists the same workers, and keeps to a distance the worker picked', async (round, km, expected) => {
        job.broadcast.round = round;
        job.broadcast.radiusKm = km;
        await job.save();
        expect(names(await findEligibleWorkers(job, km, 100))).toEqual(expected);
        expect(await listed()).toEqual(expected);
    });

    it('a distance saved in the app counts as picked', async () => {
        const res = await request(app).patch('/api/v1/workers/me/location').set('Authorization', `Bearer ${generateToken(workers.near)}`).send({ radius: 10 });
        expect(res.status).toBe(200);
        expect(names(await findEligibleWorkers(job, 25, 100))).toEqual([]);
    });

    it('closing a job after 2 hours without an accepted quote closes its quotes', async () => {
        const quote = await Quote.create({ jobId: job._id, workerId: workers.near._id, amount: 300, status: 'PENDING' });
        await Job.collection.updateOne({ _id: job._id }, { $set: { status: 'QUOTES_RECEIVED', createdAt: new Date(Date.now() - 121 * 60 * 1000) } });
        await sweepGhostQuotes();
        expect((await Job.findById(job._id)).status).toBe('CANCELLED');
        expect((await Quote.findById(quote._id)).status).toBe('REJECTED');
    });
});

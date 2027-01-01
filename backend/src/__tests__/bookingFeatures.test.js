// Changing the time of a booking, the reminder before it, work photos and favourite workers
jest.mock('../helpers/notifyUser.helper', () => ({ notifyUser: jest.fn(), notifyNewJob: jest.fn(), sendFCMPush: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');
const Job = require('../modules/job/job.model');
const Quote = require('../modules/quote/quote.model');
const Customer = require('../modules/customer/customer.model');
const { notifyUser } = require('../helpers/notifyUser.helper');
const { sendBookingReminders } = require('../workers/cronEngine');
const { slotTimes, indiaDayStart, jobTimeText } = require('../helpers/jobTime.helper');

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString();
let customer, worker, stranger;
const call = (method, url, user, body) => request(app)[method](`/api/v1${url}`)
    .set('Authorization', `Bearer ${generateToken(user)}`).send(body);
const makeJob = (more = {}) => Job.create({
    customerId: customer._id, workerId: worker._id, category: 'Plumbing', description: 'Fix leaking pipe',
    location: { type: 'Point', coordinates: [72.5, 23] }, status: 'ALLOCATED', preferredDate: inDays(1), timeSlot: 'morning', ...more
});
const told = () => notifyUser.mock.calls.map(([n]) => [String(n.userId) === String(worker._id) ? 'worker' : 'customer', n.title]);

beforeEach(async () => {
    notifyUser.mockClear();
    customer = await createTestUser({ role: 'CUSTOMER', email: 'bf-c@test.com', phone: '9822200001' });
    worker = await createTestUser({ role: 'WORKER', name: 'Ramesh', email: 'bf-w@test.com', phone: '9822200002' });
    stranger = await createTestUser({ role: 'WORKER', email: 'bf-x@test.com', phone: '9822200003' });
});
afterEach(async () => { await clearCollections(); }, 10000);

describe('changing the time', () => {
    it('before hiring the customer just changes it, and workers who sent a price are told', async () => {
        const job = await makeJob({ status: 'QUOTES_RECEIVED', workerId: undefined });
        await Quote.create({ jobId: job._id, workerId: worker._id, amount: 300 });
        const res = await call('post', `/jobs/${job._id}/reschedule`, customer, { preferredDate: inDays(2), timeSlot: 'evening' });
        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({ timeSlot: 'evening', status: 'QUOTES_RECEIVED' });
        expect(told()).toEqual([['worker', 'Job Time Changed']]);
    });

    it('after hiring it changes only when the other side accepts', async () => {
        const job = await makeJob({ reminderSentAt: new Date() });
        const asked = await call('post', `/jobs/${job._id}/reschedule`, worker, { preferredDate: inDays(3), timeSlot: 'evening' });
        expect(asked.status).toBe(200);
        const { requestedAt } = asked.body.data.reschedule;
        expect((await Job.findById(job._id).lean()).timeSlot).toBe('morning');

        const answer = (user, accept, at = requestedAt) => call('post', `/jobs/${job._id}/reschedule/respond`, user, { accept, requestedAt: at });
        expect((await answer(worker, true)).status).toBe(403);           // not by the one who asked
        expect((await answer(stranger, true)).status).toBe(404);
        expect((await answer(customer, true, inDays(0))).status).toBe(409); // an older request on the screen
        expect((await answer(customer, true)).status).toBe(200);

        const fresh = await Job.findById(job._id).lean();
        expect(fresh.timeSlot).toBe('evening');
        expect(fresh.reschedule).toBeUndefined();
        expect(fresh.reminderSentAt).toBeUndefined();                    // reminded again for the new time
        expect(told()).toEqual([['customer', 'New Time Requested'], ['worker', 'New Time Accepted']]);
        expect((await answer(customer, true)).status).toBe(409);
    });

    it('a declined or withdrawn request leaves the time as it was', async () => {
        const job = await makeJob();
        for (const who of [customer, worker]) { // the other side declines, then the asker takes it back
            const asked = await call('post', `/jobs/${job._id}/reschedule`, worker, { preferredDate: inDays(3), timeSlot: 'evening' });
            const res = await call('post', `/jobs/${job._id}/reschedule/respond`, who, { accept: false, requestedAt: asked.body.data.reschedule.requestedAt });
            expect(res.status).toBe(200);
            expect(res.body.data).toMatchObject({ timeSlot: 'morning' });
            expect(res.body.data.reschedule).toBeUndefined();
        }
        expect(told().map(t => t[1])).toEqual(['New Time Requested', 'New Time Declined', 'New Time Requested', 'Time Request Withdrawn']);
    });

    it('refuses the past, the same time, a far day, a started trip and other people', async () => {
        const job = await makeJob();
        const ask = (user, preferredDate, timeSlot, id = job._id) => call('post', `/jobs/${id}/reschedule`, user, { preferredDate, timeSlot });
        expect((await ask(customer, inDays(-1), 'evening')).status).toBe(400);
        expect((await ask(customer, inDays(1), 'morning')).status).toBe(400);
        expect((await ask(customer, inDays(60), 'morning')).status).toBe(400);
        expect((await ask(customer, inDays(2), 'midnight')).status).toBe(400);
        expect((await ask(stranger, inDays(2), 'evening')).status).toBe(404);
        const arriving = await makeJob({ status: 'ARRIVING' });
        expect((await ask(customer, inDays(2), 'evening', arriving._id)).status).toBe(400);
        const open = await makeJob({ status: 'BROADCASTING', workerId: undefined });
        expect((await ask(worker, inDays(2), 'evening', open._id)).status).toBe(404);
    });
});

describe('the reminder', () => {
    // 7:30 in the morning in India, half an hour before the morning slot
    const today = new Date(indiaDayStart(Date.now()).getTime() + 7.5 * 60 * 60 * 1000);

    it('knows the slots in India time', () => {
        expect(slotTimes('2027-01-02T20:00:00Z', 'morning').start.toISOString()).toBe('2027-01-03T02:30:00.000Z');
        expect(slotTimes('2027-01-02T10:00:00Z', 'urgent')).toBeNull();
        expect(jobTimeText('2027-01-02T20:00:00Z', 'evening')).toBe('3 Jan, Evening');
    });

    it('reaches both once, in the hour before the slot', async () => {
        await makeJob({ preferredDate: today });
        await makeJob({ preferredDate: today, timeSlot: 'evening' });
        await makeJob({ preferredDate: new Date(+today + DAY) });
        await makeJob({ preferredDate: today, status: 'CANCELLED' });
        await sendBookingReminders(new Date(+today - 60 * 60 * 1000)); // 6:30 is too early
        expect(notifyUser).not.toHaveBeenCalled();
        await sendBookingReminders(today);
        await sendBookingReminders(today);
        expect(told().sort()).toEqual([['customer', 'Booking Reminder'], ['worker', 'Booking Reminder']]);
        expect(notifyUser.mock.calls[0][0].message).toContain('8 AM');
    });
});

describe('work photos', () => {
    it('are saved one by one during the job, and the customer sees them', async () => {
        const job = await makeJob({ status: 'IN_PROGRESS' });
        const save = (user, body) => call('patch', `/jobs/${job._id}/work-photos`, user, body);
        expect((await save(worker, { before: 'https://res.cloudinary.com/x/a.jpg' })).status).toBe(200);
        expect((await save(worker, { after: 'https://res.cloudinary.com/x/b.jpg' })).status).toBe(200);
        expect((await call('get', `/jobs/${job._id}`, customer)).body.data.workPhotos)
            .toEqual({ before: 'https://res.cloudinary.com/x/a.jpg', after: 'https://res.cloudinary.com/x/b.jpg' });
        expect((await save(worker, {})).status).toBe(400);
        expect((await save(worker, { before: 'javascript:alert(1)' })).status).toBe(400);
        expect((await save(stranger, { before: 'https://res.cloudinary.com/x/c.jpg' })).status).toBe(400);
        expect((await save(customer, { before: 'https://res.cloudinary.com/x/c.jpg' })).status).toBe(403);
        await Job.updateOne({ _id: job._id }, { status: 'PAID' });
        expect((await save(worker, { after: 'https://res.cloudinary.com/x/c.jpg' })).status).toBe(400);
    });
});

describe('favourite workers', () => {
    it('are saved once, listed with the newest first, and removed', async () => {
        await call('put', `/customers/me/favourites/${worker._id}`, customer);
        await call('put', `/customers/me/favourites/${worker._id}`, customer);
        expect((await call('put', `/customers/me/favourites/${stranger._id}`, customer)).body.data).toHaveLength(2);
        const list = (await call('get', '/customers/me/favourites', customer)).body.data;
        expect(list.map(w => String(w._id))).toEqual([String(stranger._id), String(worker._id)]);
        expect(list[1]).toMatchObject({ name: 'Ramesh', completedJobs: 0 });
        expect(list[1].phone).toBeUndefined();
        expect(list[1].kyc?.documents).toBeUndefined();
        expect((await call('delete', `/customers/me/favourites/${worker._id}`, customer)).body.data).toHaveLength(1);
    });

    it('only real workers, and a deleted one leaves the list', async () => {
        expect((await call('put', `/customers/me/favourites/${customer._id}`, customer)).status).toBe(404);
        expect((await call('put', '/customers/me/favourites/abc', customer)).status).toBe(404);
        expect((await call('get', '/customers/me/favourites', worker)).status).toBe(403);
        await call('put', `/customers/me/favourites/${worker._id}`, customer);
        await Customer.updateOne({ _id: worker._id }, { isDeleted: true });
        expect((await call('get', '/customers/me/favourites', customer)).body.data).toEqual([]);
    });
});

/** Crash reports, the update screen's settings, the usual price of a service, and the public web pages. */
const { setup, teardown, clearCollections } = require('./testSetup');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../app');
const AppCrash = require('../modules/appCrash/appCrash.model');
const AppSettings = require('../modules/settings/settings.model');
const Customer = require('../modules/customer/customer.model');
const Job = require('../modules/job/job.model');

let n = 0;
const person = (role, extra = {}) => Customer.create({ name: 'Person', phone: `98${String(10000000 + n++)}`, role, isVerified: true, ...extra });
const tokenOf = (u) => `Bearer ${jwt.sign({ id: u._id, role: u.role }, process.env.JWT_SECRET)}`;
let admin;

beforeAll(setup);
afterAll(teardown);
beforeEach(async () => {
    await clearCollections();
    admin = tokenOf(await person('ADMIN'));
});

describe('crash reports', () => {
    const crash = { message: "Cannot read property 'name' of undefined", stack: 'at Card (index.android.bundle:1:234567)', screen: 'LiveBids', os: 'android', osVersion: '14', device: 'Samsung A15', appVersion: '1.9.26', role: 'CUSTOMER' };
    const send = (body) => request(app).post('/api/v1/app/crash').send(body);
    const list = async () => (await request(app).get('/api/v1/admin/crashes').set('Authorization', admin)).body.data;

    it('need no login; the same crash is one row with a count and the last phone', async () => {
        expect((await send(crash)).status).toBe(202);
        await send({ ...crash, device: 'Vivo Y20' });
        await send({ ...crash, screen: 'Cart' });
        const { crashes, total } = await list();
        expect(total).toBe(2);
        expect(crashes.find((c) => c.screen === 'LiveBids')).toMatchObject({ count: 2, device: 'Vivo Y20', appVersion: '1.9.26', resolved: false });
    });

    it('a fixed crash opens again when it comes back', async () => {
        await send(crash);
        const [{ _id }] = (await list()).crashes;
        await request(app).patch(`/api/v1/admin/crashes/${_id}`).set('Authorization', admin).send({ resolved: true });
        expect((await list()).crashes[0].resolved).toBe(true);
        await send(crash);
        expect((await list()).crashes[0]).toMatchObject({ resolved: false, count: 2 });
    });

    it('keeps no phone number, e-mail, id or token, but keeps the line numbers', async () => {
        await send({ ...crash, message: 'Failed for 9876543210 and a.b@mail.com', stack: 'id 65a1b2c3d4e5f60718293a4b eyJhbGci.eyJpZCI6.abc-_ +91 98765 43210 index.bundle:1:1234567' });
        const saved = JSON.stringify(await AppCrash.findOne().select('message stack -_id').lean());
        ['9876543210', 'a.b@mail.com', '65a1b2c3d4e5f60718293a4b', 'eyJ', '98765 43210'].forEach((x) => expect(saved).not.toContain(x));
        expect(saved).toContain('index.bundle:1:1234567');
    });

    it('refuses nonsense, and only an admin sees the list', async () => {
        expect((await send({ os: 'android' })).status).toBe(400);
        expect((await send({ ...crash, os: 'windows' })).status).toBe(400);
        const worker = tokenOf(await person('WORKER'));
        expect((await request(app).get('/api/v1/admin/crashes').set('Authorization', worker)).status).toBe(403);
    });

    it('counts the open ones for the admin menu', async () => {
        await send(crash);
        const badges = await request(app).get('/api/v1/admin/badges').set('Authorization', admin);
        expect(badges.body.data.crashes).toBe(1);
    });
});

describe('app update settings', () => {
    const save = (body) => request(app).patch('/api/v1/admin/settings').set('Authorization', admin).send(body);
    const shown = async () => (await request(app).get('/api/v1/settings/public')).body.data.appUpdate;

    it('are empty at first, and reach the app once saved', async () => {
        expect(await shown()).toEqual({ latest: '', min: '', message: '', link: '', iosLink: '' });
        expect((await save({ appLink: 'https://kwickly.app/get' })).status).toBe(200);
        expect((await save({ latestVersion: '1.10.0' })).status).toBe(200);
        expect((await save({ minVersion: '1.9.26' })).status).toBe(200);
        expect(await shown()).toMatchObject({ latest: '1.10.0', min: '1.9.26', link: 'https://kwickly.app/get' });
        const back = (await request(app).get('/api/v1/admin/settings').set('Authorization', admin)).body.data;
        expect(back).toMatchObject({ latestVersion: '1.10.0', minVersion: '1.9.26' });
    });

    it('cannot lock everyone out', async () => {
        expect((await save({ minVersion: '1.9.26' })).status).toBe(400); // no newest version
        await save({ latestVersion: '1.9.26' });
        expect((await save({ minVersion: '1.9.26' })).body.message).toMatch(/download link/);
        await save({ appLink: 'https://kwickly.app/get' });
        expect((await save({ minVersion: '1.10.0' })).body.message).toMatch(/newer/); // 1.10 is newer than 1.9.26
        expect((await save({ minVersion: '1.9.26' })).status).toBe(200);
        expect((await save({ appLink: '' })).status).toBe(400);
        expect((await save({ latestVersion: '1.9.25' })).status).toBe(400);
        expect((await save({ latestVersion: 'new' })).body.message).toMatch(/like 1\.9\.26/);
        expect((await save({ minVersion: '' })).status).toBe(200);
        expect((await save({ appLink: '' })).status).toBe(200);
    });
});

describe('usual price', () => {
    const HERE = [72.57, 23.02];
    let asker;
    const job = (amount, people, extra = {}) => Job.create({
        customerId: people[0], workerId: people[1], category: 'Plumbing', subcategory: 'Tap Repair', status: 'PAID',
        location: { type: 'Point', coordinates: HERE }, payment: { workerPayout: amount, amount: amount + 59, status: 'PAID' }, ...extra
    });
    const ask = (q = {}) => request(app).get('/api/v1/jobs/price-guide').query({ category: 'Plumbing', subcategory: 'Tap Repair', lat: 23.02, lng: 72.57, ...q }).set('Authorization', asker);
    const pairs = async (count) => Promise.all(Array.from({ length: count }, async () => [(await person('CUSTOMER'))._id, (await person('WORKER'))._id]));
    beforeEach(async () => { asker = tokenOf(await person('CUSTOMER')); });

    it('is the middle half of the paid jobs, so one odd price does not change it', async () => {
        const p = await pairs(5);
        const prices = [300, 350, 400, 450, 9000];
        for (let i = 0; i < 5; i++) await job(prices[i], p[i]);
        expect((await ask()).body.data).toEqual({ low: 350, high: 450, jobs: 5 });
    });

    it('says nothing with too few jobs or too few people', async () => {
        const p = await pairs(5);
        for (let i = 0; i < 4; i++) await job(300, p[i]);
        expect((await ask()).body.data).toBeNull();
        await job(300, p[4]);
        expect((await ask()).body.data).not.toBeNull();
        await Job.updateMany({}, { workerId: p[0][1] });
        expect((await ask()).body.data).toBeNull();
    });

    it('leaves out far, old, unpaid and other work', async () => {
        const p = await pairs(5);
        for (let i = 0; i < 4; i++) await job(300, p[i]);
        await job(300, p[4], { location: { type: 'Point', coordinates: [72.83, 18.96] } });
        await job(300, p[4], { status: 'CANCELLED' });
        await job(300, p[4], { subcategory: 'Geyser' });
        const old = await job(300, p[4]);
        await Job.collection.updateOne({ _id: old._id }, { $set: { createdAt: new Date(Date.now() - 200 * 86400000) } });
        expect((await ask()).body.data).toBeNull();
    });

    it('needs a service and a place', async () => {
        expect((await ask({ lat: '' })).status).toBe(400);
        expect((await ask({ lat: 'x' })).status).toBe(400);
        expect((await ask({ category: '' })).status).toBe(400);
        expect((await ask({ category: { $ne: 1 } })).status).toBe(400);
    });
});

describe('web pages', () => {
    const mpin = '4821';
    const page = (body) => request(app).post('/delete-account').type('form').send(body);

    it('the privacy policy opens without signing in, and shows the admin\'s text as text', async () => {
        const first = await request(app).get('/privacy-policy');
        expect(first.status).toBe(200);
        expect(first.headers['content-type']).toMatch(/html/);
        expect(first.text).toContain('<h2>1. INFORMATION WE COLLECT</h2>');
        await AppSettings.create({ isSingleton: 'CONFIG', legal: { privacyPolicy: '1. MINE\n• one <script>alert(1)</script>' } });
        const own = await request(app).get('/privacy-policy');
        expect(own.text).toContain('<h2>1. MINE</h2>');
        expect(own.text).not.toContain('<script>');
    });

    it.each(['CUSTOMER', 'WORKER', 'SHOP'])('%s deletes the account with the right MPIN', async (role) => {
        const user = await person(role, { password: await bcrypt.hash(mpin, 4) });
        const other = await person(role === 'SHOP' ? 'CUSTOMER' : 'SHOP', { phone: user.phone, password: await bcrypt.hash(mpin, 4) });
        const res = await page({ phone: user.phone, role, mpin, sure: 'yes' });
        expect(res.status).toBe(200);
        expect(res.text).toContain('Your account is deleted');
        expect((await Customer.findById(user._id)).isDeleted).toBe(true);
        expect((await Customer.findById(other._id)).isDeleted).not.toBe(true);
        expect((await page({ phone: user.phone, role, mpin, sure: 'yes' })).status).toBe(403);
    });

    it('a browser may send the form (it adds an Origin), and the API still refuses other sites', async () => {
        const user = await person('CUSTOMER', { password: await bcrypt.hash(mpin, 4) });
        for (const origin of ['null', 'https://kwickly-backend-r6zb.onrender.com', 'https://kwickly-app.vercel.app']) {
            const res = await page({ phone: user.phone, role: 'CUSTOMER', mpin: '0000', sure: 'yes' }).set('Origin', origin);
            expect(res.status).toBe(401);
            expect(res.text).toContain('Invalid 4-digit MPIN');
        }
        expect((await request(app).post('/delete-account')).status).toBe(400);
        expect((await request(app).get('/api/v1/settings/public').set('Origin', 'https://evil.example')).status).toBe(403);
    });

    it('changes nothing without the right MPIN, the tick, or an MPIN on the account', async () => {
        const user = await person('CUSTOMER', { password: await bcrypt.hash(mpin, 4) });
        const noMpin = await person('CUSTOMER');
        const good = { phone: user.phone, role: 'CUSTOMER', mpin, sure: 'yes' };
        expect((await page({ ...good, mpin: '0000' })).status).toBe(401);
        expect((await page({ ...good, sure: undefined })).status).toBe(400);
        expect((await page({ ...good, role: 'ADMIN' })).status).toBe(400);
        expect((await page({ ...good, role: 'constructor' })).status).toBe(400);
        expect((await page({ ...good, phone: noMpin.phone })).status).toBe(400);
        expect(await Customer.countDocuments({ isDeleted: true })).toBe(0);
        const odd = await page({ ...good, phone: '"><img src=x>' });
        expect(odd.text).not.toContain('<img');
    });

    it('does not close an account with unfinished work', async () => {
        const worker = await person('WORKER', { password: await bcrypt.hash(mpin, 4) });
        const c = await person('CUSTOMER');
        await Job.create({ customerId: c._id, workerId: worker._id, category: 'Plumbing', status: 'IN_PROGRESS', location: { type: 'Point', coordinates: [72.5, 23] } });
        const res = await page({ phone: worker.phone, role: 'WORKER', mpin, sure: 'yes' });
        expect(res.status).toBe(409);
        expect(res.text).toContain('not finished and paid');
        expect((await Customer.findById(worker._id)).isDeleted).not.toBe(true);
    });
});

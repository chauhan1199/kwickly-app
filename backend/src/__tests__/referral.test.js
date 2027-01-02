// Refer & Earn: both friends get Kwickly's fee off; the worker is always paid in full
jest.mock('../helpers/notifyUser.helper', () => ({ notifyUser: jest.fn(), notifyNewJob: jest.fn(), sendFCMPush: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const { setCache, delCache } = require('../helpers/redis.helper'); // before testSetup: the one the app uses
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');
const Job = require('../modules/job/job.model');
const Quote = require('../modules/quote/quote.model');
const Customer = require('../modules/customer/customer.model');
const AppSettings = require('../modules/settings/settings.model');
const { AdminWallet } = require('../modules/adminWallet/adminWallet.model');
const { notifyUser } = require('../helpers/notifyUser.helper');
const { correctReferralFaq } = require('../helpers/referral.helper');
const { OLD_REFERRAL_ANSWER, REFERRAL_ANSWER } = require('../constants/legal');

beforeAll(async () => { await setup(); await Customer.init(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);

let inviter, friend, worker, admin;
const call = (method, url, user, body) => request(app)[method](`/api/v1${url}`)
    .set('Authorization', `Bearer ${generateToken(user)}`).send(body);
const referral = async (user) => (await call('get', '/customers/me/referral', user)).body.data;
const balance = async (user) => (await Customer.findById(user._id).lean()).wallet?.balance || 0;
const openJob = (customer) => Job.create({
    customerId: customer._id, category: 'Plumbing', description: 'Fix leaking pipe',
    location: { type: 'Point', coordinates: [72.5, 23] }, status: 'QUOTES_RECEIVED'
});
const hire = async (customer, amount = 400, payable) => {
    const job = await openJob(customer);
    const quote = await Quote.create({ jobId: job._id, workerId: worker._id, amount });
    const res = await call('patch', `/quotes/${quote._id}/accept`, customer, payable === undefined ? undefined : { payable });
    return { res, job: await Job.findById(job._id) };
};
const finish = async (customer, job, method = 'WALLET') => {
    await Job.updateOne({ _id: job._id }, { status: 'COMPLETED' });
    return call('post', `/jobs/${job._id}/pay`, customer, { method, completionOtp: job.security.completionOtp });
};
const give = (user, services) => Customer.updateOne({ _id: user._id }, { 'referral.services': services });

beforeEach(async () => {
    notifyUser.mockClear();
    await delCache('app_settings');
    const rich = { wallet: { balance: 5000 } };
    inviter = await createTestUser({ role: 'CUSTOMER', name: 'Asha', email: 'rf-a@test.com', phone: '9833300001', ...rich });
    friend = await createTestUser({ role: 'CUSTOMER', name: 'Bina', email: 'rf-b@test.com', phone: '9833300002', ...rich });
    worker = await createTestUser({
        role: 'WORKER', name: 'Ramesh', email: 'rf-w@test.com', phone: '9833300003', ...rich,
        subscription: { isTrial: false, isActive: true, expiryDate: new Date(Date.now() + 864e5) }
    });
    admin = await createTestUser({ role: 'ADMIN', email: 'rf-ad@test.com', phone: '9833300004' });
});
afterEach(async () => { await clearCollections(); }, 10000);

it('a code is made once and is a customer feature only', async () => {
    const first = await referral(inviter);
    expect(first).toMatchObject({ enabled: true, services: 2, maxOff: 100, left: 0, friendsJoined: 0, canAddCode: true });
    expect(first.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect((await referral(inviter)).code).toBe(first.code);
    expect((await call('get', '/customers/me/referral', worker)).status).toBe(403);
});

it('wrong, own, second and circular codes are refused', async () => {
    const mine = (await referral(inviter)).code;
    const theirs = (await referral(friend)).code;
    const add = (user, code) => call('post', '/customers/me/referral', user, { code });
    for (const bad of ['', 'ZZZZZZ', undefined, { $ne: null }]) expect((await add(friend, bad)).status).toBe(400);
    expect((await add(inviter, mine)).body.message).toMatch(/your own/);
    const ok = await add(friend, ` ${mine.toLowerCase()} `);
    expect(ok.status).toBe(200);
    expect(ok.body.data.canAddCode).toBe(false);
    expect((await add(friend, mine)).body.message).toMatch(/already added/);
    expect((await add(inviter, theirs)).body.message).toMatch(/You invited this friend/);
    expect((await referral(inviter)).friendsJoined).toBe(1);
});

it('a code is too late after the first paid service', async () => {
    const { code } = await referral(inviter);
    const { job } = await hire(friend);
    expect((await finish(friend, job)).status).toBe(200);
    expect((await call('post', '/customers/me/referral', friend, { code })).body.message).toMatch(/only before your first paid/);
});

it.each(['WALLET', 'CASH'])('the first paid service (%s) gives the offer to both, once', async (method) => {
    const { code } = await referral(inviter);
    await call('post', '/customers/me/referral', friend, { code });
    const first = await hire(friend);
    expect(first.job.payment).toMatchObject({ amount: 459, platformFee: 50, feeOff: 0, gst: 9 }); // the first one costs the full fee
    expect((await finish(friend, first.job, method)).status).toBe(200);
    expect([(await referral(inviter)).left, (await referral(friend)).left]).toEqual([2, 2]);
    expect(notifyUser.mock.calls.filter(([n]) => /Refer & Earn/.test(n.title)).map(([n]) => String(n.userId)).sort())
        .toEqual([String(inviter._id), String(friend._id)].sort());

    const second = await hire(friend);
    expect((await finish(friend, second.job, method)).status).toBe(200);
    expect([(await referral(inviter)).left, (await referral(friend)).left]).toEqual([2, 1]);
    expect(await referral(inviter)).toMatchObject({ friendsJoined: 1, friendsDone: 1 });
});

it('a fee-off job: the customer pays the quote only, the worker gets all of it, no fee or GST is booked', async () => {
    await give(friend, 1);
    const { res, job } = await hire(friend, 400, 400);
    expect(res.status).toBe(200);
    expect(job.payment).toMatchObject({ amount: 400, workerPayout: 400, platformFee: 0, feeOff: 50, gst: 0 });
    const before = [await balance(friend), await balance(worker)];
    expect((await finish(friend, job)).status).toBe(200);
    expect([await balance(friend) - before[0], await balance(worker) - before[1]]).toEqual([-400, 400]);
    const treasury = await AdminWallet.findOne().lean();
    expect([treasury.balance, treasury.gstLiability]).toEqual([0, 0]);
});

it('a fee-off job paid in cash takes nothing from the worker', async () => {
    await give(friend, 1);
    const { job } = await hire(friend);
    const before = await balance(worker);
    expect((await finish(friend, job, 'CASH')).status).toBe(200);
    expect(await balance(worker)).toBe(before);
});

it('only the allowed part of a big fee comes off, and the list shows the price that is charged', async () => {
    await give(friend, 1);
    const job = await openJob(friend);
    const quote = await Quote.create({ jobId: job._id, workerId: worker._id, amount: 5000 }); // fee 600
    const [shown] = (await call('get', `/quotes/job/${job._id}`, friend)).body.data;
    expect(shown).toMatchObject({ platformFee: 500, feeOff: 100, gst: 90, customerPayable: 5590 });
    expect((await call('patch', `/quotes/${quote._id}/accept`, friend, { payable: shown.customerPayable })).status).toBe(200);
    expect((await Job.findById(job._id)).payment.amount).toBe(5590);
    const [after] = (await call('get', `/quotes/job/${job._id}`, friend)).body.data;
    expect(after.customerPayable).toBe(5590); // still, now that it is used
});

it('a cancelled job gives its service back; another price than the shown one is never charged', async () => {
    await give(friend, 1);
    const first = await hire(friend);
    expect((await referral(friend)).left).toBe(0);
    const late = await hire(friend, 400, 400); // the screen still showed the offer
    expect(late.res.status).toBe(409);
    expect(late.res.body.message).toMatch(/now ₹459/);
    expect(late.job.status).toBe('QUOTES_RECEIVED');
    expect((await call('patch', `/jobs/${first.job._id}/cancel`, friend)).status).toBe(200);
    expect((await referral(friend)).left).toBe(1);
});

it('sign-up with a code: a right one is saved, a wrong one does not stop the sign-up', async () => {
    const { code } = await referral(inviter);
    const signUp = async (phone, referralCode, role = 'CUSTOMER') => {
        await setCache(`otp:${phone}`, '4321', 300);
        return request(app).post('/api/v1/auth/verify-otp').send({ phone, code: '4321', role, name: 'New One', referralCode });
    };
    const good = await signUp('9833300011', code);
    expect(good.status).toBe(200);
    expect(good.body.data.referralProblem).toBeUndefined();
    expect(String((await Customer.findOne({ phone: '9833300011' }).lean()).referral.referredBy)).toBe(String(inviter._id));
    const wrong = await signUp('9833300012', 'ZZZZZZ');
    expect(wrong.status).toBe(200);
    expect(wrong.body.data.token).toBeTruthy();
    expect(wrong.body.data.referralProblem).toMatch(/not right/);
    const asWorker = await signUp('9833300013', code, 'WORKER');
    expect(asWorker.status).toBe(200);
    expect((await Customer.findOne({ phone: '9833300013' }).lean()).referral?.referredBy).toBeUndefined();
});

it('the admin changes the offer; when it is off nobody new gets it but earned services stay', async () => {
    await AppSettings.create({ isSingleton: 'CONFIG' });
    const save = (body) => call('patch', '/admin/settings', admin, body);
    expect((await save({ referralServices: 3, referralMaxOff: 20, appLink: 'https://kwickly.app/get' })).status).toBe(200);
    expect(await referral(inviter)).toMatchObject({ services: 3, maxOff: 20, appLink: 'https://kwickly.app/get' });
    for (const bad of [{ referralServices: 0 }, { referralMaxOff: -5 }, { appLink: 'javascript:alert(1)' }]) expect((await save(bad)).status).toBe(400);

    const { code } = await referral(inviter);
    await call('post', '/customers/me/referral', friend, { code });
    expect((await save({ referralEnabled: false })).status).toBe(200);
    const { job } = await hire(friend);
    await finish(friend, job);
    expect([(await referral(inviter)).left, (await referral(friend)).left]).toEqual([0, 0]);
    await give(inviter, 1);
    expect((await hire(inviter)).job.payment).toMatchObject({ platformFee: 30, feeOff: 20 });
});

it('the admin page shows what was saved, also after the app has read the settings', async () => {
    await AppSettings.create({ isSingleton: 'CONFIG' });
    await call('patch', '/admin/settings', admin, { supportPhone: '9876543210', referralServices: 4 });
    await referral(inviter); // the server now holds the settings in its cache
    expect((await call('get', '/admin/settings', admin)).body.data).toMatchObject({ supportPhone: '9876543210', referralServices: 4, feeMinAmount: 50 });
});

it('the old Help answer is corrected, an answer written by the admin is not', async () => {
    await AppSettings.create({ isSingleton: 'CONFIG', faqs: [{ question: 'Q1', answer: 'Mine' }, { question: 'Q2', answer: OLD_REFERRAL_ANSWER }] });
    await correctReferralFaq();
    await correctReferralFaq();
    expect((await AppSettings.findOne().lean()).faqs.map((f) => f.answer)).toEqual(['Mine', REFERRAL_ANSWER]);
});

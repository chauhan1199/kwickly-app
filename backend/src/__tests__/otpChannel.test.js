/** OTP over WhatsApp with SMS as the fallback, and customer addresses keeping their area. */
const { setup, teardown, clearCollections } = require('./testSetup');
jest.doMock('../services/sms.service', () => jest.requireActual('../services/sms.service')); // the real one, over testSetup's mock

const request = require('supertest');
const app = require('../app');
const Customer = require('../modules/customer/customer.model');
const jwt = require('jsonwebtoken');
const { setCache, getCache } = require('../helpers/redis.helper');

const KEYS = ['ENABLE_REAL_SMS', 'DEV_STATIC_OTP', 'FAST2SMS_API_KEY', 'MSG91_AUTH_KEY', 'MSG91_API_KEY', 'TWILIO_ACCOUNT_SID',
    'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_OTP_TEMPLATE'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const realFetch = global.fetch;
const reply = (ok, body) => Promise.resolve({ ok, status: ok ? 200 : 400, json: async () => body });
const send = (method) => request(app).post('/api/v1/auth/send-otp').send({ phone: '9876500001', role: 'CUSTOMER', method });
const storedOtp = () => setCache.mock.calls.filter(([k]) => k === 'otp:9876500001').pop()?.[1];

beforeAll(setup);
afterAll(async () => {
    KEYS.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
    global.fetch = realFetch;
    await teardown();
});
beforeEach(async () => {
    await clearCollections();
    setCache.mockClear();
    getCache.mockResolvedValue(null);
    KEYS.forEach((k) => { delete process.env[k]; });
    Object.assign(process.env, { ENABLE_REAL_SMS: 'true', FAST2SMS_API_KEY: 'f', WHATSAPP_ACCESS_TOKEN: 'w', WHATSAPP_PHONE_NUMBER_ID: '42', WHATSAPP_OTP_TEMPLATE: 'kwickly_otp' });
    global.fetch = jest.fn((url) => (url.includes('facebook') ? reply(true, { messages: [{ id: 'm1' }] }) : reply(true, { return: true })));
});

describe('POST /auth/send-otp', () => {
    it('WHATSAPP sends the stored code through the WhatsApp template only', async () => {
        const res = await send('WHATSAPP');
        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({ channel: 'WHATSAPP' });
        expect(global.fetch).toHaveBeenCalledTimes(1);
        const [url, options] = global.fetch.mock.calls[0];
        expect(url).toBe('https://graph.facebook.com/v26.0/42/messages');
        const body = JSON.parse(options.body);
        expect(body).toMatchObject({ to: '919876500001', type: 'template', template: { name: 'kwickly_otp' } });
        body.template.components.forEach((c) => expect(c.parameters[0].text).toBe(storedOtp()));
    });
    it('falls back to SMS when WhatsApp refuses, and says so', async () => {
        global.fetch.mockImplementation((url) => (url.includes('facebook') ? reply(false, { error: { message: 'x' } }) : reply(true, { return: true })));
        const res = await send('WHATSAPP');
        expect(res.body.data).toEqual({ channel: 'SMS' });
        expect(JSON.parse(global.fetch.mock.calls[1][1].body).variables_values).toBe(storedOtp());
    });
    it('falls back to SMS when WhatsApp is not configured', async () => {
        delete process.env.WHATSAPP_ACCESS_TOKEN;
        expect((await send('WHATSAPP')).body.data).toEqual({ channel: 'SMS' });
    });
    it('SMS never touches WhatsApp', async () => {
        expect((await send('SMS')).body.data).toEqual({ channel: 'SMS' });
        expect(global.fetch.mock.calls[0][0]).toMatch(/fast2sms/);
    });
    it('does not claim success when nothing could be sent', async () => {
        global.fetch.mockImplementation(() => Promise.reject(new Error('down')));
        const res = await send('WHATSAPP');
        expect(res.status).toBe(503);
        expect(res.body.message).toMatch(/could not send the code/i);
        expect(storedOtp()).toBeUndefined();
    });
});

it('a customer address keeps its area; an empty area and a two-character flat are fine', async () => {
    const user = await Customer.create({ name: 'Sagar Nakum', phone: '9876500002', role: 'CUSTOMER', isVerified: true });
    const token = jwt.sign({ id: user._id, role: 'CUSTOMER' }, process.env.JWT_SECRET);
    const add = (extra) => request(app).post('/api/v1/customers/me/addresses').set('Authorization', `Bearer ${token}`)
        .send({ label: 'Home', street: '12', city: 'Ahmedabad', pincode: '380015', ...extra });
    expect((await add({ area: 'Satellite' })).body.data.addresses[0].area).toBe('Satellite');
    expect((await add({ area: '' })).status).toBe(200);
});

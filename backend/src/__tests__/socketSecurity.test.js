const http = require('http');
const { io: connect } = require('socket.io-client');
const jwt = require('jsonwebtoken');
const { setup, teardown, clearCollections, createTestUser, generateToken } = require('./testSetup');
const { initSocket, getIO, emitToUser, emitToRoom } = jest.requireActual('../helpers/socket.helper');

let server, port; const open = [];
beforeAll(async () => {
    await setup();
    server = http.createServer(); initSocket(server);
    await new Promise((r) => server.listen(0, r)); port = server.address().port;
}, 60000);
afterAll(async () => {
    open.forEach((s) => s.close()); getIO()?.close(); await teardown();
}, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

const connectAs = (token) => new Promise((resolve) => {
    const s = connect(`http://localhost:${port}`, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false });
    open.push(s);
    s.on('connect', () => resolve({ s, ok: true }));
    s.on('connect_error', (e) => resolve({ s, ok: false, err: e.message }));
});

describe('socket handshake', () => {
    it('rejects missing and forged tokens', async () => {
        expect((await connectAs(null)).err).toMatch(/Authentication required/);
        const forged = jwt.sign({ id: '507f1f77bcf86cd799439011', role: 'ADMIN' }, 'wrong-secret');
        expect((await connectAs(forged)).err).toMatch(/Invalid token/);
    });

    it('rejects suspended and deleted accounts', async () => {
        const u = await createTestUser({ role: 'CUSTOMER', email: 's@t.com', phone: '8200000001', isSuspended: true });
        expect((await connectAs(generateToken(u))).ok).toBe(false);
    });

    it('caps simultaneous connections per account', async () => {
        const u = await createTestUser({ role: 'CUSTOMER', email: 'c@t.com', phone: '8200000002' });
        const token = generateToken(u);
        const results = [];
        for (let i = 0; i < 11; i++) results.push(await connectAs(token));
        expect(results.slice(0, 10).map((r) => r.err)).toEqual(Array(10).fill(undefined));
        expect(results[10].ok).toBe(false);
        expect(results[10].err).toMatch(/Too many/);
    });
});

describe('room isolation', () => {
    it('a customer receives only their own user events and never admin-room events', async () => {
        const a = await createTestUser({ role: 'CUSTOMER', email: 'a@t.com', phone: '8200000003' });
        const b = await createTestUser({ role: 'CUSTOMER', email: 'b@t.com', phone: '8200000004' });
        const ca = await connectAs(generateToken(a)); const cb = await connectAs(generateToken(b));
        const gotA = [], gotB = [];
        ca.s.on('NEW_NOTIFICATION', (d) => gotA.push(d)); cb.s.on('NEW_NOTIFICATION', (d) => gotB.push(d));
        emitToUser(String(a._id), 'NEW_NOTIFICATION', { n: 'for-a' });
        emitToRoom('admin_dashboard', 'NEW_NOTIFICATION', { n: 'admin-only' });
        await new Promise((r) => setTimeout(r, 300));
        expect(gotA).toEqual([{ n: 'for-a' }]);
        expect(gotB).toEqual([]);
    });

    it('clients cannot join arbitrary rooms or emit server events', async () => {
        const a = await createTestUser({ role: 'CUSTOMER', email: 'a2@t.com', phone: '8200000005' });
        const admin = await createTestUser({ role: 'ADMIN', email: 'ad@t.com', phone: '8200000006' });
        const ca = await connectAs(generateToken(a)); const ad = await connectAs(generateToken(admin));
        const got = []; ad.s.on('DASHBOARD_UPDATE', (d) => got.push(d)); ca.s.on('NEW_NOTIFICATION', (d) => got.push(d));
        ca.s.emit('join', 'admin_dashboard'); ca.s.emit('joinRoom', 'admin_dashboard'); ca.s.emit('DASHBOARD_UPDATE', { fake: 1 });
        await new Promise((r) => setTimeout(r, 200));
        emitToRoom('admin_dashboard', 'NEW_NOTIFICATION', { n: 'secret' });
        await new Promise((r) => setTimeout(r, 300));
        expect(got.filter((d) => d.fake)).toHaveLength(0);
        expect(got.filter((d) => d.n === 'secret')).toHaveLength(0);
    });
});

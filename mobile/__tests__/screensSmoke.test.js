/**
 * Renders every screen headlessly with hostile API responses (empty object, null, array, network
 * error) and asserts it never throws. Catches "Cannot read properties of undefined" crashes that
 * only appear when the backend returns an unexpected/empty payload.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import fs from 'fs';
import path from 'path';

let mockMode = 'empty';
const mockResponse = () => {
  switch (mockMode) {
    case 'null': return Promise.resolve({ data: null });
    case 'nodata': return Promise.resolve({ data: { status: 'success', data: null } });
    case 'array': return Promise.resolve({ data: { status: 'success', data: [] } });
    case 'reject': return Promise.reject(Object.assign(new Error('Network Error'), { response: undefined }));
    case 'error500': return Promise.reject(Object.assign(new Error('x'), { response: { status: 500, data: { message: 'boom' } } }));
    default: return Promise.resolve({ data: { status: 'success', data: {} } });
  }
};
jest.mock('../src/services/api', () => {
  const m = { get: jest.fn(() => mockResponse()), post: jest.fn(() => mockResponse()), put: jest.fn(() => mockResponse()), patch: jest.fn(() => mockResponse()), delete: jest.fn(() => mockResponse()), interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } }, defaults: { headers: { common: {} } } };
  return { __esModule: true, default: m, warmUpBackend: jest.fn(), api: m };
});

const mockUser = { _id: 'u1', id: 'u1', name: 'Test', role: 'CUSTOMER', phone: '9000000000', wallet: { balance: 100 }, kyc: { status: 'APPROVED' }, subscription: {}, services: [], addresses: [] };
const mockNav = { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn(), push: jest.fn(), pop: jest.fn(), popToTop: jest.fn(), reset: jest.fn(), setOptions: jest.fn(), dispatch: jest.fn(), canGoBack: () => true, addListener: jest.fn(() => () => {}), isFocused: () => true, getParent: () => undefined };
let mockRole = 'CUSTOMER';
// Stable identity across renders, like the real AuthProvider state (screens use `user` in effect deps).
const mockAuthByRole = {};
const mockAuthFor = (role) => (mockAuthByRole[role] ||= { userToken: 't', userRole: role, user: { ...mockUser, role }, isLoading: false, signOut: jest.fn(), signIn: jest.fn(), refreshUser: jest.fn(() => Promise.resolve()), fetchUser: jest.fn(() => Promise.resolve()), updateUser: jest.fn(), pendingDeepLink: null, clearPendingDeepLink: jest.fn() });
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuthFor(mockRole), AuthProvider: ({ children }) => children }));
const mockNotif = { notifications: [], unreadCount: 0, fetchNotifications: jest.fn(), markAsRead: jest.fn(), markAllAsRead: jest.fn(), refresh: jest.fn() };
jest.mock('../src/context/NotificationContext', () => ({ useNotifications: () => mockNotif, NotificationProvider: ({ children }) => children }));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return { ...actual, useNavigation: () => mockNav, useRoute: () => ({ params: global.__routeParams || {}, key: 'k', name: 'Screen' }), useFocusEffect: (cb) => { const React = require('react'); React.useEffect(() => { const c = cb(); return typeof c === 'function' ? c : undefined; }, [cb]); }, useIsFocused: () => true };
});
jest.mock('../src/hooks/useSocket', () => ({ __esModule: true, default: () => ({ socket: null, connected: false }), useSocket: () => ({ socket: null, connected: false }) }));

const { ThemeProvider } = require('../src/context/ThemeContext');
const { CartProvider } = require('../src/context/CartContext');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const root = path.join(__dirname, '..', 'src', 'features');
const screens = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/Screen\.js$/.test(e.name)) screens.push(p); });
walk(root);
const only = process.env.SMOKE_ONLY;
if (only) { for (let i = screens.length - 1; i >= 0; i--) if (!screens[i].endsWith('/' + only)) screens.splice(i, 1); }
const roleOf = (p) => (p.includes('/worker/') ? 'WORKER' : p.includes('/shop/') ? 'SHOP' : 'CUSTOMER');
const PARAMS = { jobId: 'j1', job: { _id: 'j1', status: 'BROADCASTING', location: { coordinates: [77, 28] } }, orderId: 'o1', order: { _id: 'o1', items: [] }, shopId: 's1', shop: { _id: 's1' }, workerId: 'w1', category: { _id: 'c1', name: 'Cat', subcategories: [] }, categoryId: 'c1', quote: { _id: 'q1' }, phone: '9000000000', role: 'CUSTOMER' };

const MODES = ['empty', 'null', 'nodata', 'array', 'reject', 'error500'];
const failures = [];

describe('screen smoke (hostile API responses)', () => {
  const origErr = console.error; const origWarn = console.warn; const origLog = console.log;
  beforeAll(() => { console.error = jest.fn(); console.warn = jest.fn(); console.log = jest.fn(); });
  afterAll(() => { console.error = origErr; console.warn = origWarn; console.log = origLog; });

  test.each(screens.map((s) => [path.relative(root, s), s]))('%s', async (rel, file) => {
    mockRole = roleOf(file);
    global.__routeParams = PARAMS;
    for (const mode of MODES) {
      mockMode = mode;
      const m = require(file); const Comp = m.default || Object.values(m)[0];
      if (typeof Comp !== 'function' && typeof Comp !== 'object') { failures.push(`${rel}: no component export`); continue; }
      let r; let err = null;
      try {
        await ReactTestRenderer.act(async () => { r = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider><CartProvider><Comp navigation={mockNav} route={{ params: PARAMS, key: 'k', name: 'S' }} /></CartProvider></ThemeProvider></SafeAreaProvider>); });
        await ReactTestRenderer.act(async () => { await new Promise((res) => setTimeout(res, 20)); });
      } catch (e) { err = e; }
      try { if (r) await ReactTestRenderer.act(async () => { r.unmount(); }); } catch (e) { err = err || e; }
      if (err) failures.push(`${rel} [${mode}]: ${String(err.message).split('\n')[0].slice(0, 140)}`);
    }
  }, 120000);

  afterAll(() => { if (failures.length) process.stdout.write('\nSMOKE FAILURES (' + failures.length + '):\n' + [...new Set(failures)].join('\n') + '\n'); });
  test('no screen crashes on empty / null / failing API responses', () => { expect(failures).toEqual([]); });
});

/** Reschedule, sign-in with fingerprint (the MPIN always works too), longer lists, blocked accounts. */
import React from 'react';
import { Alert, DeviceEventEmitter, Switch, TextInput } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockAuth = {};
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/context/NotificationContext', () => ({ useNotifications: () => ({ unreadCount: 0 }) }));
jest.mock('../src/hooks/useSocket', () => ({ __esModule: true, default: () => ({ socket: null }), activeJobTracking: {} }));

const api = require('../src/services/api').default;
const { ThemeProvider } = require('../src/context/ThemeContext');
const { mergePages } = require('../src/utils/mergePages');
const { isForLater, isSlotOver, TIME_SLOTS } = require('../src/utils/jobTime');
const RescheduleCard = require('../src/components/RescheduleCard').default;
const BiometricRow = require('../src/components/BiometricRow').default;
const DeleteAccount = require('../src/components/DeleteAccount').default;
const FavouriteButton = require('../src/components/FavouriteButton').default;
const LoginScreen = require('../src/features/auth/LoginScreen').default;
const WorkerNavigateJobScreen = require('../src/features/worker/WorkerNavigateJobScreen').default;
const ShopOrdersScreen = require('../src/features/shop/ShopOrdersScreen').default;
const ShopWalletScreen = require('../src/features/shop/ShopWalletScreen').default;

const Stack = createStackNavigator();
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const PHONE = '9876543210';
let calls;
let reply; // (config) => data, or throws { status, message }
let stored; // what the phone's secure storage holds

const fail = (status, message) => { throw { status, message }; }; // eslint-disable-line no-throw-literal
beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {}).mockClear();
  await AsyncStorage.clear();
  calls = [];
  reply = () => ({});
  stored = {};
  Object.keys(mockAuth).forEach((k) => delete mockAuth[k]);
  Object.assign(mockAuth, { user: { _id: 'u1', phone: PHONE, role: 'CUSTOMER' }, userRole: 'CUSTOMER', userToken: 't', signIn: jest.fn(), signOut: jest.fn(), fetchUser: jest.fn(async () => {}) });
  api.defaults.adapter = async (config) => {
    const body = config.data ? JSON.parse(config.data) : undefined;
    calls.push({ method: config.method, url: config.url, body, params: config.params });
    try {
      return { data: { status: 'success', data: reply({ ...config, body }) }, status: 200, headers: {}, config };
    } catch (e) {
      if (!e.status) throw Object.assign(new Error('Network Error'), { config });
      throw Object.assign(new Error(String(e.status)), { config, response: { status: e.status, data: { message: e.message } } });
    }
  };
  Keychain.getSupportedBiometryType.mockImplementation(async () => 'Fingerprint');
  Keychain.hasGenericPassword.mockImplementation(async ({ service }) => service in stored);
  Keychain.getGenericPassword.mockImplementation(async ({ service }) => (service in stored ? { password: stored[service] } : false));
  Keychain.setGenericPassword.mockImplementation(async (_, password, { service }) => { stored[service] = password; return { service }; });
  Keychain.resetGenericPassword.mockImplementation(async ({ service }) => { delete stored[service]; return true; });
});

const settle = (ms = 60) => ReactTestRenderer.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const mount = async (children) => {
  let r;
  await ReactTestRenderer.act(async () => {
    r = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider>{children}</ThemeProvider></SafeAreaProvider>);
  });
  await settle();
  return r;
};
const mountScreen = (Screen, params) => mount(
  <NavigationContainer><Stack.Navigator><Stack.Screen name="Test" component={Screen} initialParams={params} /></Stack.Navigator></NavigationContainer>
);
const close = (r) => ReactTestRenderer.act(async () => { r.unmount(); });
const textOf = (n) => (n === null ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(textOf).join(' ') : textOf(n.children));
const words = (r) => textOf(r.toJSON()).replace(/\s+/g, ' ');
// The innermost pressable around the text
const press = async (r, label) => {
  const hits = r.root.findAll((n) => typeof n.props.onPress === 'function' && n.findAll((c) => typeof c.type === 'string' && [].concat(c.props.children).join('') === label).length > 0);
  if (!hits.length) throw new Error(`No button "${label}" in: ${words(r)}`);
  await ReactTestRenderer.act(async () => { await hits[hits.length - 1].props.onPress(); });
  await settle();
};
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString(); };

test('a slot that is over cannot be booked today, and only a later booking waits for its time', () => {
  const noon = new Date(2026, 5, 10, 13, 0);
  const [, morning, afternoon] = TIME_SLOTS;
  expect([isSlotOver(morning, noon, noon), isSlotOver(afternoon, noon, noon)]).toEqual([true, false]);
  expect(isSlotOver(morning, new Date(2026, 5, 11), noon)).toBe(false);
  const at = (day, timeSlot) => isForLater({ preferredDate: day, timeSlot }, noon.getTime());
  expect(at(new Date(2026, 5, 11), 'morning')).toBe(true);
  expect(at(new Date(2026, 5, 10), 'evening')).toBe(true);
  expect(at(new Date(2026, 5, 10), 'afternoon')).toBe(false);
  expect(at(new Date(2026, 5, 11), 'urgent')).toBe(false);
});

test('"Show more" keeps every entry once, newest first', () => {
  const at = (id, day, v) => ({ _id: id, createdAt: `2026-01-0${day}`, v });
  const list = mergePages([at('c', 3), at('b', 2, 'old')], [at('b', 2, 'new'), at('a', 1)]);
  expect(list.map((x) => x._id)).toEqual(['c', 'b', 'a']);
  expect(list[1].v).toBe('new');
});

test('the customer asks for a new time, the worker can accept the one shown to them', async () => {
  const job = { _id: 'j1', status: 'ALLOCATED', preferredDate: inDays(1), timeSlot: 'morning' };
  const onChanged = jest.fn();
  let r = await mount(<RescheduleCard job={job} role="CUSTOMER" onChanged={onChanged} />);
  await press(r, 'Change time');
  await press(r, 'Evening');
  await press(r, 'Ask for this time');
  const sent = calls.find((c) => /reschedule/.test(c.url));
  expect(sent.body.timeSlot).toBe('evening');
  expect(new Date(sent.body.preferredDate).toDateString()).toBe(new Date(job.preferredDate).toDateString());
  expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ reschedule: null }));
  await close(r);

  const requestedAt = new Date().toISOString();
  const asked = { ...job, reschedule: { requestedBy: 'CUSTOMER', requestedAt, preferredDate: inDays(2), timeSlot: 'evening' } };
  r = await mount(<RescheduleCard job={asked} role="WORKER" onChanged={onChanged} />);
  await press(r, 'Accept');
  expect(calls[calls.length - 1].body).toEqual({ accept: true, requestedAt });
  await close(r);

  r = await mount(<RescheduleCard job={{ ...job, status: 'IN_PROGRESS' }} role="CUSTOMER" />);
  expect(words(r)).toBe('');
  await close(r);
});

test('opening a job booked for tomorrow does not tell the customer that the worker is on the way', async () => {
  const job = { _id: 'j1', status: 'ALLOCATED', category: 'Plumbing', preferredDate: inDays(1), timeSlot: 'morning', location: { coordinates: [72.5, 23] }, customerId: { _id: 'c1', name: 'Sagar' } };
  reply = ({ url }) => (/jobs\/j1$/.test(url) ? job : {});
  const arrived = () => calls.filter((c) => /arriv/i.test(c.url)).length;
  let r = await mountScreen(WorkerNavigateJobScreen, { jobId: 'j1', job });
  expect(arrived()).toBe(0);
  await press(r, 'Start travelling now');
  expect(arrived()).toBe(1);
  await close(r);

  calls = [];
  job.timeSlot = 'urgent';
  r = await mountScreen(WorkerNavigateJobScreen, { jobId: 'j1', job });
  expect(arrived()).toBe(1); // as before for a job that is due now
  await close(r);
});

describe('sign-in with fingerprint', () => {
  const KEY = `kwickly.login.CUSTOMER.${PHONE}`;

  test('the profile switch stores only the right MPIN, and is not there on a phone without a sensor', async () => {
    let r = await mount(<BiometricRow />);
    await ReactTestRenderer.act(async () => { await r.root.findByType(Switch).props.onValueChange(true); });
    const type = (t) => ReactTestRenderer.act(async () => { r.root.findAllByType(TextInput)[0].props.onChangeText(t); });
    reply = () => fail(401, 'Invalid MPIN');
    await type('1111');
    await press(r, 'Turn on');
    expect(stored).toEqual({});
    reply = () => ({ token: 'x' });
    await type('4826');
    await press(r, 'Turn on');
    expect(stored).toEqual({ [KEY]: '4826' });
    expect(r.root.findByType(Switch).props.value).toBe(true);
    await ReactTestRenderer.act(async () => { await r.root.findByType(Switch).props.onValueChange(false); });
    expect(stored).toEqual({});
    await close(r);

    Keychain.getSupportedBiometryType.mockImplementation(async () => null);
    r = await mount(<BiometricRow />);
    expect(r.root.findAllByType(Switch)).toHaveLength(0);
    await close(r);
  });

  let rightMpin;
  const openLogin = async () => {
    reply = ({ url, body }) => {
      if (url === '/auth/login') return JSON.stringify(body).includes(`"${rightMpin}"`) ? { token: 'T', user: { _id: 'u1' } } : fail(401, 'Invalid MPIN');
      return { exists: true, accounts: [{ role: 'CUSTOMER', name: 'Sagar', hasMpin: true }] };
    };
    const r = await mountScreen(LoginScreen, { prefillPhone: PHONE });
    await settle(150);
    return r;
  };
  const mpinBox = (r) => r.root.findAllByType(TextInput).find((x) => x.props.maxLength === 4);
  const typeMpin = async (r, mpin) => {
    await ReactTestRenderer.act(async () => { mpinBox(r).props.onChangeText(mpin); });
    await settle();
  };

  test('a matching finger signs in with the stored MPIN', async () => {
    stored[KEY] = rightMpin = '4826';
    const r = await openLogin();
    expect(mockAuth.signIn).toHaveBeenCalledTimes(1);
    expect(mockAuth.signIn.mock.calls[0][0]).toBe('T');
    await close(r);
  });

  test('when the fingerprint does not work or is cancelled, the MPIN still signs in', async () => {
    rightMpin = '4826';
    for (const code of ['E_AUTH_CANCELED', 'E_AUTH_ERROR', 'E_AUTH_INVALIDATED']) {
      stored[KEY] = '4826';
      mockAuth.signIn.mockClear();
      Keychain.getGenericPassword.mockImplementation(async () => { throw Object.assign(new Error('no'), { code }); });
      const r = await openLogin();
      expect(mockAuth.signIn).not.toHaveBeenCalled();
      expect(words(r).includes('That did not work. Please enter your MPIN.')).toBe(code !== 'E_AUTH_CANCELED');
      expect(KEY in stored).toBe(code !== 'E_AUTH_INVALIDATED');
      await typeMpin(r, '4826');
      expect(mockAuth.signIn).toHaveBeenCalledTimes(1);
      await close(r);
    }
  });

  test('an MPIN that was changed later is not tried a second time', async () => {
    stored[KEY] = '4826';
    rightMpin = '7351';
    const r = await openLogin();
    expect(words(r)).toContain('Your MPIN has changed. Please enter the new one.');
    expect(stored).toEqual({});
    await typeMpin(r, '7351');
    expect(mockAuth.signIn).toHaveBeenCalledTimes(1);
    await close(r);
  });

  test('a phone without a sensor signs in exactly as before, one with it is asked once', async () => {
    rightMpin = '4826';
    Keychain.getSupportedBiometryType.mockImplementation(async () => null);
    let r = await openLogin();
    expect(words(r)).not.toMatch(/Sign in with (Fingerprint|Face|Touch)/);
    await typeMpin(r, '4826');
    expect(mockAuth.signIn).toHaveBeenCalledTimes(1);
    expect(Alert.alert).not.toHaveBeenCalled();
    await close(r);

    Keychain.getSupportedBiometryType.mockImplementation(async () => 'FaceID');
    for (let i = 0; i < 2; i += 1) {
      r = await openLogin();
      await typeMpin(r, '4826');
      await close(r);
    }
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(Alert.alert.mock.calls[0][1]).toBe('Use Face ID to sign in next time? Your MPIN keeps working too.');
    await ReactTestRenderer.act(async () => { await Alert.alert.mock.calls[0][2][1].onPress(); });
    expect(stored).toEqual({ [KEY]: '4826' });
  });
});

test('a wrong MPIN in the delete box does not sign out; the right one deletes the account', async () => {
  const r = await mount(<DeleteAccount />);
  const type = (t) => ReactTestRenderer.act(async () => { r.root.findAllByType(TextInput)[0].props.onChangeText(t); });
  const out = jest.fn();
  const sub = DeviceEventEmitter.addListener('UNAUTHORIZED_ACCESS', out);
  await AsyncStorage.setItem('userToken', 't');
  await press(r, 'Delete Account');
  await settle(700); // on iOS a sheet waits until the one before it has closed
  reply = () => fail(401, 'Incorrect MPIN');
  await type('1111');
  await press(r, 'Delete');
  expect(out).not.toHaveBeenCalled();
  expect(mockAuth.signOut).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenLastCalledWith('Account not deleted', 'Incorrect MPIN. Please try again.');
  reply = () => ({});
  await type('4826');
  await press(r, 'Delete');
  expect(calls[calls.length - 1]).toMatchObject({ method: 'delete', url: '/auth/account', body: { password: '4826' } });
  expect(mockAuth.signOut).toHaveBeenCalledTimes(1);
  sub.remove();
  await close(r);
});

test('a suspended account is told why, any other 403 signs nobody out', async () => {
  const out = jest.fn();
  const sub = DeviceEventEmitter.addListener('UNAUTHORIZED_ACCESS', out);
  await AsyncStorage.setItem('userToken', 't');
  reply = () => fail(403, 'Only the customer can pay this way');
  await expect(api.get('/jobs')).rejects.toThrow('403');
  expect(out).not.toHaveBeenCalled();
  reply = () => fail(403, 'Your account has been deactivated. Please contact support.');
  await expect(api.get('/jobs')).rejects.toThrow('403');
  expect(out).toHaveBeenCalledWith('Your account has been deactivated. Please contact support.');
  sub.remove();
});

test('the heart saves and removes a worker', async () => {
  const r = await mount(<FavouriteButton workerId="w1" />);
  const heart = () => r.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel)[0];
  expect(heart().props.accessibilityLabel).toBe('Save to favourites');
  await ReactTestRenderer.act(async () => { await heart().props.onPress(); });
  expect(calls[0]).toMatchObject({ url: expect.stringContaining('favourites/w1') });
  expect(calls[0].method).not.toBe('delete');
  await close(r);
  mockAuth.user.favouriteWorkers = ['w1'];
  const r2 = await mount(<FavouriteButton workerId="w1" />);
  const on = r2.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel)[0];
  expect(on.props.accessibilityLabel).toBe('Remove from favourites');
  await ReactTestRenderer.act(async () => { await on.props.onPress(); });
  expect(calls[1].method).toBe('delete');
  await close(r2);
});

test('the shop can load orders after the first 100', async () => {
  const order = (i) => ({ _id: `order${1000 + i}`, orderNumber: `KW${1000 + i}`, status: 'DELIVERED', items: [], totalAmount: 10, createdAt: new Date(2026, 0, 1, 0, 200 - i).toISOString() });
  reply = ({ url, params }) => {
    if (!/orders/.test(url)) return {};
    const page = Number(params?.page || /page=(\d+)/.exec(url)?.[1] || 1);
    return { orders: Array.from({ length: page === 1 ? 100 : 3 }, (_, i) => order((page - 1) * 100 + i)), total: 103 };
  };
  const r = await mountScreen(ShopOrdersScreen);
  await settle(200);
  expect(words(r)).not.toContain('KW1102');
  await press(r, 'Show more');
  expect(words(r)).toContain('KW1102');
  expect(words(r)).not.toContain('Show more');
  await close(r);
});

test('without internet the shop wallet says so instead of showing ₹0', async () => {
  reply = () => { throw new Error('offline'); };
  const r = await mountScreen(ShopWalletScreen);
  await settle(200);
  expect(words(r)).toContain('Could not load your balance. Tap to try again.');
  expect(words(r)).toContain('₹ –');
  await close(r);
});

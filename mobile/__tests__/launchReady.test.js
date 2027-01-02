/** Crash reports, the update screen, the usual price on the job form, and photos without the storage permission. */
import React from 'react';
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';

const mockAuth = { user: { _id: 'c1', role: 'CUSTOMER', addresses: [{ isPrimary: true, label: 'Home', street: 'B-204', city: 'Ahmedabad', location: { coordinates: [72.57, 23.02] } }] }, token: 't' };
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/context/NotificationContext', () => ({ useNotifications: () => ({ unreadCount: 0 }) }));
jest.mock('react-native-image-picker', () => ({ launchCamera: jest.fn(async () => ({ didCancel: true })), launchImageLibrary: jest.fn(async () => ({ didCancel: true })) }));
jest.mock('@react-navigation/native', () => {
  const R = require('react');
  return { ...jest.requireActual('@react-navigation/native'), useFocusEffect: (cb) => R.useEffect(() => cb(), [cb]), useNavigation: () => ({ navigate: () => {} }), useIsFocused: () => true };
});

const api = require('../src/services/api').default;
const { ThemeProvider } = require('../src/context/ThemeContext');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const { default: UpdateGate, updateFor } = require('../src/components/UpdateGate');
const { APP_VERSION, isOlder } = require('../src/utils/appVersion');
const crash = require('../src/utils/crashReporter');
const { ErrorBoundary } = require('../ErrorBoundary');
const DescribeJobScreen = require('../src/features/customer/DescribeJobScreen').default;
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const root = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let tree; let answers; let asked;

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(Linking, 'openURL').mockImplementation(async () => true).mockClear();
  await AsyncStorage.clear();
  answers = {}; asked = [];
  api.defaults.adapter = async (config) => {
    asked.push([config.url, config.params]);
    const key = Object.keys(answers).find((k) => config.url.includes(k));
    if (answers[key] instanceof Error) throw answers[key];
    return { data: { status: 'success', data: answers[key] ?? {} }, status: 200, headers: {}, config };
  };
});
afterEach(async () => { await ReactTestRenderer.act(async () => { tree?.unmount(); tree = null; }); jest.restoreAllMocks(); });

const settle = (ms = 60) => ReactTestRenderer.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const textOf = (n) => (typeof n === 'string' ? n : (n?.children || []).map(textOf).join(''));
const shown = () => textOf(tree.root);
const show = async (el) => {
  await ReactTestRenderer.act(async () => { tree = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider>{el}</ThemeProvider></SafeAreaProvider>); });
  await settle();
};
const press = async (label) => {
  const hit = tree.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n).includes(label)).pop();
  if (!hit) throw new Error(`No button "${label}" in: ${shown().slice(0, 400)}`);
  await ReactTestRenderer.act(async () => { await hit.props.onPress(); });
  await settle();
};

describe('version', () => {
  it('is the same number in the app, Android and iPhone projects', () => {
    expect(root('android/app/build.gradle')).toContain(`versionName "${APP_VERSION}"`);
    const ios = root('ios/KwicklyMobile.xcodeproj/project.pbxproj').match(/MARKETING_VERSION = [^;]+/g);
    ios.forEach((line) => expect(line).toBe(`MARKETING_VERSION = ${APP_VERSION}`));
  });
  it('compares by number, not by letters', () => {
    expect([isOlder('1.9.9', '1.10'), isOlder('1.10', '1.9.9'), isOlder('1.9', '1.9.0'), isOlder('1.9.25', '1.9.26')]).toEqual([true, false, false, true]);
  });
});

describe('update screen', () => {
  const openGate = async () => { await show(<UpdateGate />); await settle(650); }; // on iPhone a popup waits until the one before has closed
  const live = { latest: '99.0.0', min: '', message: 'New: voice', link: 'https://kwickly.app/get', iosLink: 'https://apps.apple.com/x' };
  it('is decided by version and phone, and never blocks without a link', () => {
    const on = (s, os = 'android') => updateFor({ ...live, ...s }, { current: '1.9.26', os });
    expect(on({})).toMatchObject({ must: false, link: live.link });
    expect(on({}, 'ios').link).toBe(live.iosLink);
    expect(on({ min: '1.9.27' }).must).toBe(true);
    expect(on({ min: '1.9.26' }).must).toBe(false);
    expect(on({ latest: '1.9.26' })).toBeNull();
    expect(on({ min: '9.0.0', link: '' })).toBeNull();
    expect(on({ min: '9.0.0', iosLink: '' }, 'ios')).toBeNull();
    expect(updateFor(undefined)).toBeNull();
  });
  const os = Platform.OS === 'ios' ? live.iosLink : live.link;
  it('offers the update; "Later" hides it for a day, a newer version asks again', async () => {
    answers['/settings/public'] = { appUpdate: live };
    await openGate();
    expect(shown()).toContain('A new version is here');
    expect(shown()).toContain('New: voice');
    await press('Update now');
    expect(Linking.openURL).toHaveBeenCalledWith(os);
    await press('Later');
    expect(shown()).not.toContain('A new version');
    await ReactTestRenderer.act(async () => tree.unmount());
    await openGate();
    expect(shown()).not.toContain('A new version');
    await ReactTestRenderer.act(async () => tree.unmount());
    answers['/settings/public'] = { appUpdate: { ...live, latest: '99.1.0' } };
    await openGate();
    expect(shown()).toContain('A new version is here');
  });
  it('an app that is too old cannot be used: no "Later", and Back does not close it', async () => {
    answers['/settings/public'] = { appUpdate: { ...live, min: '98.0.0' } };
    await openGate();
    expect(shown()).toContain('Please update Kwickly');
    expect(shown()).not.toContain('Later');
    const modal = tree.root.findAll((n) => typeof n.props.onRequestClose === 'function')[0];
    await ReactTestRenderer.act(async () => modal.props.onRequestClose());
    expect(shown()).toContain('Please update Kwickly');
  });
  it('shows nothing with an old server, no settings or no internet', async () => {
    for (const a of [{}, { appUpdate: { latest: '', min: '', link: '', iosLink: '' } }, new Error('Network Error')]) {
      answers['/settings/public'] = a;
      await openGate();
      expect(shown()).toBe('');
      await ReactTestRenderer.act(async () => tree.unmount());
    }
  });
});

describe('crash reports', () => {
  const waiting = async () => JSON.parse(await AsyncStorage.getItem('@kwickly_crashes')) || [];
  const report = (e, o) => crash.reportCrash(e, { evenInDev: true, ...o });

  it('sends the screen, phone and role, but nothing about who it is', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({});
    crash.setCrashUserContext('65a1b2c3d4e5f60718293a4b', 'WORKER');
    crash.setCrashScreen('ActiveJob');
    await report(new Error('boom'), { componentStack: 'in Card' });
    await settle();
    const [url, body] = post.mock.calls[0];
    expect(url).toMatch(/\/api\/v1\/app\/crash$/);
    expect(body).toMatchObject({ message: 'boom', screen: 'ActiveJob', role: 'WORKER', os: Platform.OS, appVersion: APP_VERSION, fatal: true });
    expect(body.stack).toContain('in Card');
    expect(JSON.stringify(body)).not.toContain('65a1b2c3');
    expect(await waiting()).toEqual([]);
    crash.setCrashUserContext(null, null);
  });

  it('keeps the report without internet and sends it later; a refused one is dropped', async () => {
    const post = jest.spyOn(axios, 'post').mockRejectedValue(new Error('Network Error'));
    for (let i = 0; i < 7; i++) await report(new Error(`e${i}`));
    await crash.sendWaitingCrashes();
    expect((await waiting()).map((r) => r.message)).toEqual(['e2', 'e3', 'e4', 'e5', 'e6']);
    post.mockReset().mockRejectedValueOnce({ response: { status: 400 } }).mockRejectedValueOnce({ response: { status: 429 } }).mockResolvedValue({});
    await crash.sendWaitingCrashes();
    expect((await waiting()).map((r) => r.message)).toEqual(['e3']);
  });

  it('a fatal error is saved before the app is allowed to close', async () => {
    jest.spyOn(axios, 'post').mockRejectedValue(new Error('offline'));
    const order = [];
    const before = global.ErrorUtils;
    let handler = async () => order.push(`closed with ${(await waiting()).length} saved`);
    global.ErrorUtils = { getGlobalHandler: () => handler, setGlobalHandler: (h) => { handler = h; } };
    try {
      expect(crash.initCrashReporting({ evenInDev: true })).toBe(true);
      handler(new Error('fatal'), true);
      expect(order).toEqual([]);
      await settle(100);
      expect(order).toEqual(['closed with 1 saved']);
    } finally { global.ErrorUtils = before; }
  });

  it('a broken screen shows a friendly page, and "Try again" opens the app', async () => {
    let broken = true;
    const Screen = () => { if (broken) throw new Error('bad screen'); return <ReactNativeText />; };
    const { Text } = require('react-native');
    const ReactNativeText = () => <Text>Home again</Text>;
    await show(<ErrorBoundary><Screen /></ErrorBoundary>);
    expect(shown()).toContain('Something went wrong');
    broken = false;
    await press('Try again');
    expect(shown()).toBe('Home again');
  });
});

describe('job form', () => {
  const open = () => show(<DescribeJobScreen navigation={{ navigate: jest.fn(), goBack: jest.fn(), setParams: jest.fn() }} route={{ params: { category: { name: 'Plumbing' }, subcategory: 'Tap Repair' } }} />);

  it('shows the usual price near the chosen address', async () => {
    answers['/jobs/price-guide'] = { low: 300, high: 450, jobs: 12 };
    await open();
    expect(asked.find(([u]) => u.includes('price-guide'))[1]).toEqual({ category: 'Plumbing', subcategory: 'Tap Repair', lat: 23.02, lng: 72.57 });
    expect(shown()).toContain('This work usually costs ₹300–₹450 near you');
    expect(shown()).toContain('From 12 paid jobs');
  });
  it('shows no price when there are too few jobs or the request fails', async () => {
    for (const a of [null, new Error('Network Error')]) {
      answers = { '/jobs/price-guide': a };
      if (a === null) api.defaults.adapter = async (config) => ({ data: { status: 'success', data: null }, status: 200, headers: {}, config });
      await open();
      expect(shown()).toContain('Estimated Budget');
      expect(shown()).not.toContain('usually costs');
      await ReactTestRenderer.act(async () => tree.unmount());
    }
  });
  it('opens the photo picker without asking for the storage permission', async () => {
    const ask = jest.spyOn(PermissionsAndroid, 'requestMultiple');
    await open();
    await press('Upload Photos or Videos');
    await press('Choose Photo');
    await settle(200);
    expect(launchImageLibrary).toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });
  it('no screen asks for storage, and the Android app does not list it', () => {
    const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(d, f.name)) : f.name.endsWith('.js') ? [path.join(d, f.name)] : []));
    files(path.join(__dirname, '../src')).forEach((f) => {
      const code = fs.readFileSync(f, 'utf8');
      expect([f, /READ_MEDIA_|_EXTERNAL_STORAGE|saveToPhotos: true/.test(code)]).toEqual([f, false]);
    });
    const listed = root('android/app/src/main/AndroidManifest.xml').match(/<uses-permission[^>]*(MEDIA_|EXTERNAL_STORAGE)[^>]*>/g);
    listed.forEach((line) => expect(line).toContain('tools:node="remove"'));
    expect(launchCamera).not.toHaveBeenCalled();
  });
});

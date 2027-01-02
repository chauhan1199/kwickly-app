/** Refer & Earn screen, the fee-off price of a quote, and "Tell your family" on WhatsApp. */
import React from 'react';
import { Alert, Linking, Share } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import fs from 'fs';
import path from 'path';

const mockAuth = { user: { _id: 'c1', role: 'CUSTOMER' }, userRole: 'CUSTOMER', fetchUser: jest.fn(async () => {}), signIn: jest.fn(async () => {}) };
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/context/NotificationContext', () => ({ useNotifications: () => ({ unreadCount: 0, refreshUnread: () => {} }) }));
jest.mock('../src/hooks/useSocket', () => ({ __esModule: true, default: () => ({ socket: null }), activeJobTracking: {} }));
jest.mock('@react-navigation/native', () => {
  const R = require('react');
  return { ...jest.requireActual('@react-navigation/native'), useFocusEffect: (cb) => R.useEffect(() => cb(), [cb]), useNavigation: () => ({ navigate: () => {}, goBack: () => {} }), useIsFocused: () => true };
});

const api = require('../src/services/api').default;
const { ThemeProvider } = require('../src/context/ThemeContext');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const ReferEarnScreen = require('../src/features/customer/ReferEarnScreen').default;
const LiveBidsScreen = require('../src/features/customer/LiveBidsScreen').default;
const LiveTrackingScreen = require('../src/features/customer/LiveTrackingScreen').default;
const OTPVerifyScreen = require('../src/features/auth/OTPVerifyScreen').default;
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const nav = { navigate: jest.fn(), replace: jest.fn(), goBack: jest.fn(), addListener: () => () => {} };
const offer = { enabled: true, services: 2, maxOff: 100, appLink: 'https://kwickly.app/get', code: 'ABC234', left: 1, friendsJoined: 3, friendsDone: 2, canAddCode: true };
let tree; let sent; let answers;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {}).mockClear();
  jest.spyOn(Linking, 'openURL').mockImplementation(async () => true).mockClear();
  jest.spyOn(Share, 'share').mockImplementation(async () => ({})).mockClear();
  Object.values(nav).forEach((f) => f.mockClear?.());
  sent = [];
  answers = {};
  api.defaults.adapter = async (config) => {
    if (config.method !== 'get') sent.push([config.url, config.data && JSON.parse(config.data)]);
    const key = Object.keys(answers).find((k) => config.url.includes(k));
    const answer = typeof answers[key] === 'function' ? answers[key](config) : answers[key];
    if (answer?.fail) throw Object.assign(new Error(answer.fail), { response: { status: 400, data: { message: answer.fail } }, config });
    return { data: { status: 'success', data: answer ?? {} }, status: 200, headers: {}, config };
  };
});
afterEach(async () => { await ReactTestRenderer.act(async () => { tree?.unmount(); tree = null; }); });

const settle = (ms = 60) => ReactTestRenderer.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const textOf = (n) => (typeof n === 'string' ? n : (n?.children || []).map(textOf).join(''));
const press = async (label) => {
  const hit = tree.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n).includes(label)).pop();
  if (!hit) throw new Error(`no button: ${label}`);
  await ReactTestRenderer.act(async () => { await hit.props.onPress(); });
  await settle(700);
};
const open = async (Screen, params = {}) => {
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider><Screen navigation={nav} route={{ params }} /></ThemeProvider></SafeAreaProvider>);
  });
  await settle(250);
};
const whatsApp = () => decodeURIComponent(Linking.openURL.mock.calls[0][0]);

it('shows the code and what is left, and sends the code and the link on WhatsApp', async () => {
  answers['/me/referral'] = offer;
  await open(ReferEarnScreen);
  const text = textOf(tree.root);
  ['ABC234', 'next 2 services (up to ₹100 each)', 'fee off: 1', 'Friends joined: 3', 'First service done: 2'].forEach((t) => expect(text).toContain(t));
  await press('Share via WhatsApp');
  expect(whatsApp()).toMatch(/^whatsapp:\/\/send\?text=/);
  ['Use my code ABC234', 'next 2 services', 'https://kwickly.app/get'].forEach((t) => expect(whatsApp()).toContain(t));
});

it('without WhatsApp the phone\'s share list opens, and sharing works while the offer is off or not loaded', async () => {
  answers['/me/referral'] = { fail: 'No internet' };
  Linking.openURL.mockImplementation(async () => { throw new Error('no app'); });
  await open(ReferEarnScreen);
  expect(textOf(tree.root)).toContain('Share Kwickly');
  await press('Share via WhatsApp');
  expect(Share.share.mock.calls[0][0].message).toMatch(/Check out Kwickly/);
  expect(Share.share.mock.calls[0][0].message).not.toMatch(/undefined|null|code/);
});

it('adds a friend\'s code once, and says why when it is refused', async () => {
  let refused = true;
  answers['/me/referral'] = (c) => (c.method === 'post' ? (refused ? { fail: 'This referral code is not right.' } : { ...offer, canAddCode: false }) : offer);
  await open(ReferEarnScreen);
  const input = () => tree.root.findAll((n) => n.props.placeholder === "Friend's code" && n.props.onChangeText)[0];
  await ReactTestRenderer.act(async () => { input().props.onChangeText('xy z-234q'); });
  expect(input().props.value).toBe('XYZ234Q');
  await ReactTestRenderer.act(async () => { input().props.onChangeText('xyz234'); });
  await press('Add');
  expect(sent).toEqual([['/customers/me/referral', { code: 'XYZ234' }]]);
  expect(Alert.alert.mock.calls[0]).toEqual(['Code not added', 'This referral code is not right.']);
  refused = false;
  await press('Add');
  expect(Alert.alert.mock.calls[1][0]).toBe('Code added');
  expect(input()).toBeUndefined();
});

it('a quote shows the fee off, and the shown total is what is accepted', async () => {
  const worker = { _id: 'w1', name: 'Ramesh' };
  answers['/quotes/job'] = [{ _id: 'q1', workerId: worker, amount: 1000, customerPayable: 1023.6, platformFee: 20, feeOff: 100, status: 'PENDING' }];
  answers['/accept'] = { job: { _id: 'j1', status: 'ALLOCATED' }, quote: { amount: 1000 } };
  answers['/jobs/j1'] = { _id: 'j1', status: 'QUOTES_RECEIVED', category: 'Plumbing' };
  await open(LiveBidsScreen, { jobId: 'j1' });
  expect(textOf(tree.root)).toContain('Refer offer: ₹100 fee off');
  await press('Accept');
  expect(sent).toContainEqual(['/quotes/q1/accept', { payable: 1023.6 }]);
});

const job = (more) => ({
  _id: 'aaaaaaaaaaaaaaaaaa123456', status: 'ALLOCATED', category: 'Plumbing', subcategory: 'Tap Repair', timeSlot: 'morning', preferredDate: '2027-01-05T06:00:00Z',
  addressDetails: { fullAddress: 'B-204 Test Flats' }, location: { coordinates: [72.5, 23] },
  workerId: { _id: 'w1', name: 'Ramesh', phone: '9000000001', profileImage: 'https://img.test/r.jpg', rating: { average: 4.5, count: 3 } }, security: { arrivalOtp: '7391' }, ...more,
});

it('tells the family who is coming, without the OTP or the phone number', async () => {
  answers['/jobs/'] = job();
  await open(LiveTrackingScreen, { job: job() });
  await press('Tell your family');
  ['Worker: Ramesh', 'Rating: 4.5 / 5', 'Service: Plumbing - Tap Repair', 'Time: 5 Jan, Morning', 'Address: B-204 Test Flats', 'Photo: https://img.test/r.jpg', 'Job ID: #123456']
    .forEach((t) => expect(whatsApp()).toContain(t));
  expect(whatsApp()).not.toMatch(/7391|9000000001|undefined|null/);
});

it('missing details are left out, and a finished or cancelled job has no such button', async () => {
  const bare = job({ workerId: { _id: 'w1', name: 'Ramesh' }, addressDetails: undefined, subcategory: undefined, status: 'IN_PROGRESS' });
  answers['/jobs/'] = bare;
  await open(LiveTrackingScreen, { job: bare });
  await press('Tell your family');
  expect(whatsApp()).not.toMatch(/Rating|Address|Photo|undefined|null/);
  for (const status of ['COMPLETED', 'PAID', 'CANCELLED']) {
    await ReactTestRenderer.act(async () => { tree.unmount(); });
    answers['/jobs/'] = job({ status });
    await open(LiveTrackingScreen, { job: job({ status }) });
    expect(textOf(tree.root)).not.toContain('Tell your family');
  }
});

it('sign-up sends the friend\'s code, and a wrong one is only a message', async () => {
  answers['/auth/verify-otp'] = { token: 't', isNew: true, user: { _id: 'c9' }, referralProblem: 'This referral code is not right.' };
  await open(OTPVerifyScreen, { phone: '9000000009', role: 'CUSTOMER', fullName: 'Asha', referralCode: 'ABC234' });
  const box = tree.root.findAll((n) => typeof n.props.onChangeText === 'function' && n.props.keyboardType)[0];
  await ReactTestRenderer.act(async () => { box.props.onChangeText('4321'); });
  await settle(200);
  if (!sent.length) await press('Verify');
  expect(sent[0][1]).toMatchObject({ referralCode: 'ABC234', code: '4321' });
  expect(Alert.alert).toHaveBeenCalledWith('Referral code not added', 'This referral code is not right.');
  expect(nav.navigate).toHaveBeenCalledWith('SetMpin', expect.objectContaining({ token: 't' }));
});

it('every new text has Hindi and Gujarati', () => {
  const words = (l) => JSON.parse(fs.readFileSync(path.join(__dirname, `../src/i18n/${l}.json`), 'utf8'));
  for (const l of ['hi', 'gu']) {
    const w = words(l);
    ['Tell your family', 'Refer & Earn', 'You both save!', 'Your code', 'Use my code {0} when you sign up.', "Have a friend's code?", 'Refer offer: ₹{0} fee off'].forEach((t) => expect(w[t]).toBeTruthy());
  }
});

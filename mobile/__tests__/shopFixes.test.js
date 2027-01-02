/** Shop: a tapped notification opens its order, and a wrong bank account is not saved. */
import React from 'react';
import { Alert } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import fs from 'fs';
import path from 'path';

const mockAuth = { user: { _id: 's1', role: 'SHOP' }, userRole: 'SHOP', fetchUser: jest.fn(async () => {}), signOut: jest.fn() };
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/context/NotificationContext', () => ({ useNotifications: () => ({ unreadCount: 0, refreshUnread: () => {} }) }));
jest.mock('../src/hooks/useSocket', () => ({ __esModule: true, default: () => ({ socket: null }), activeJobTracking: {} }));
jest.mock('@react-navigation/native', () => {
  const R = require('react');
  return { ...jest.requireActual('@react-navigation/native'), useFocusEffect: (cb) => R.useEffect(() => cb(), [cb]) };
});

const api = require('../src/services/api').default;
const { ThemeProvider } = require('../src/context/ThemeContext');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const ShopNotificationsScreen = require('../src/features/shop/ShopNotificationsScreen').default;
const ShopSettingsScreen = require('../src/features/shop/ShopSettingsScreen').default;
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const nav = { navigate: jest.fn(), goBack: jest.fn(), addListener: () => () => {} };
let tree; let sent; let notifications;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {}).mockClear();
  nav.navigate.mockClear();
  sent = [];
  api.defaults.adapter = async (config) => {
    if (config.method !== 'get') sent.push(config.url);
    const data = /notifications/.test(config.url) ? { notifications } : { _id: 'shop1', name: 'Store', payoutMethods: [] };
    return { data: { status: 'success', data }, status: 200, headers: {}, config };
  };
});
afterEach(async () => { await ReactTestRenderer.act(async () => { tree?.unmount(); tree = null; }); });

const settle = (ms = 60) => ReactTestRenderer.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const textOf = (n) => (typeof n === 'string' ? n : (n?.children || []).map(textOf).join(''));
const press = async (label) => {
  const hit = tree.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n).includes(label)).pop();
  if (!hit) throw new Error(`no button: ${label}`);
  await ReactTestRenderer.act(async () => { await hit.props.onPress(); });
  await settle(800);
};
const open = async (Screen) => {
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider><Screen navigation={nav} route={{ params: {} }} /></ThemeProvider></SafeAreaProvider>);
  });
  await settle(200);
};

it('a tapped order notification opens that order, read or not', async () => {
  const row = { createdAt: new Date().toISOString(), message: 'm', entityType: 'ORDER' };
  notifications = [{ ...row, _id: 'n1', title: 'New order A', entityId: 'o1', readBy: [] }, { ...row, _id: 'n2', title: 'Old order B', entityId: 'o2', readBy: ['s1'] }];
  await open(ShopNotificationsScreen);
  await press('New order A');
  await press('Old order B');
  expect(nav.navigate.mock.calls.map((c) => [c[0], c[1].screen, c[1].params.orderId])).toEqual([['Orders', 'ShopOrderDetails', 'o1'], ['Orders', 'ShopOrderDetails', 'o2']]);
  expect(sent).toEqual(['/notifications/n1/read']);
});

it('a wrong account number or IFSC is not saved as a payout method', async () => {
  await open(ShopSettingsScreen);
  await press('Payout Bank & UPI');
  await press('Add Payout Method');
  const type = async (values) => {
    for (const [hint, value] of Object.entries(values)) {
      const input = tree.root.findAll((n) => n.props.placeholder?.includes(hint) && n.props.onChangeText).pop();
      await ReactTestRenderer.act(async () => { input.props.onChangeText(value); });
    }
  };
  await type({ 'e.g. HDFC': 'SBI', '12345678901234': '150', HDFC0001234: 'SBIN0001234' });
  await press('Save');
  await type({ '12345678901234': '123456789012', HDFC0001234: 'TEST' });
  await press('Save');
  expect(Alert.alert.mock.calls.map((c) => c[0])).toEqual(['Invalid Account', 'Invalid IFSC']);
  expect(sent).toEqual([]);
  await type({ HDFC0001234: 'sbin0001234' });
  await press('Save');
  expect(sent).toEqual(['/shops/my/payout-methods']);
}, 20000); // many taps: a busy computer needs more than 5 seconds

it('the bell on the Help screen has a screen to open in every role', () => {
  for (const f of ['CustomerTabs', 'WorkerTabs', 'ShopTabs']) {
    const src = fs.readFileSync(path.join(__dirname, '../src/app/navigation', `${f}.js`), 'utf8');
    for (const stack of src.split('<Stack.Navigator').slice(1).filter((s) => s.split('</Stack.Navigator>')[0].includes('"HelpSupport"'))) {
      expect(stack.split('</Stack.Navigator>')[0]).toContain('name="Notifications"');
    }
  }
});

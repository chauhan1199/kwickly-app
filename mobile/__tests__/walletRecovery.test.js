/** A wallet top-up that was paid but left unfinished or marked cancelled can still be claimed. */
import React from 'react';
import { Alert } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockAuth = { user: { _id: 'u1', role: 'CUSTOMER', wallet: { balance: 40 } }, fetchUser: jest.fn(async () => {}) };
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/context/NotificationContext', () => ({ useNotifications: () => ({ unreadCount: 0 }) }));
jest.mock('../src/hooks/useSocket', () => ({ __esModule: true, default: () => ({ socket: null }), activeJobTracking: {} }));

const api = require('../src/services/api').default;
const { ThemeProvider } = require('../src/context/ThemeContext');
const { parseBankSms, validateSmsPayment } = require('../src/utils/upiValidation');
const CustomerWalletScreen = require('../src/features/customer/CustomerWalletScreen').default;

const Stack = createStackNavigator();
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const UTR = '700212345678';
let calls; let wallet; let tree;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  calls = [];
  wallet = { balance: 40, transactions: [], total: 0 };
  api.defaults.adapter = async (config) => {
    calls.push({ url: config.url, body: config.data ? JSON.parse(config.data) : undefined });
    const data = /wallet\/balance/.test(config.url) ? wallet : /verify/.test(config.url) ? { status: 'PENDING_VERIFICATION' } : {};
    return { data: { status: 'success', data }, status: 200, headers: {}, config };
  };
});
afterEach(async () => { await ReactTestRenderer.act(async () => { tree?.unmount(); tree = null; }); });

const settle = (ms = 60) => ReactTestRenderer.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const textOf = (n) => (typeof n === 'string' ? n : (n?.children || []).map(textOf).join(''));
const shows = (t) => textOf(tree.root).includes(t);
const press = async (label) => {
  const hit = tree.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n).includes(label)).pop();
  if (!hit) throw new Error(`no button: ${label}`);
  await ReactTestRenderer.act(async () => { await hit.props.onPress(); });
  // On iPhone the next window opens only after the last one has gone
  await settle(800);
};
const open = async () => {
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={metrics}><ThemeProvider><NavigationContainer><Stack.Navigator>
        <Stack.Screen name="Wallet" component={CustomerWalletScreen} />
      </Stack.Navigator></NavigationContainer></ThemeProvider></SafeAreaProvider>
    );
  });
  await settle(200);
};
const sent = (re) => calls.filter((c) => re.test(c.url));

it('an unfinished top-up can be checked, and "No" asks about the bank before it cancels', async () => {
  wallet.unfinishedTopup = { orderId: 'upi_ord_1', amount: 100 };
  await open();
  await press('Check this payment');
  await press("Didn't Pay");
  expect(shows('Was money cut from your bank?')).toBe(true);
  expect(sent(/cancel/)).toHaveLength(0);
  await press('Yes, money was cut');
  expect(shows('Confirm UPI Reference')).toBe(true);
  expect(sent(/cancel/)).toHaveLength(0);
});

it('cancels once the customer says no money was cut', async () => {
  wallet.unfinishedTopup = { orderId: 'upi_ord_1', amount: 100 };
  await open();
  await press('Check this payment');
  await press("Didn't Pay");
  await press('No money cut, cancel payment');
  expect(sent(/cancel/)[0].body).toMatchObject({ razorpayOrderId: 'upi_ord_1' });
});

it('a cancelled top-up takes its UTR and sends it for that same payment', async () => {
  wallet.transactions = [{ _id: 't1', type: 'TOPUP', status: 'FAILED', amount: 100, refId: 'upi_ord_9', description: 'Wallet Top-up Cancelled (x)', createdAt: new Date().toISOString() }];
  await open();
  await press('Wallet Top-up Cancelled');
  await press('I paid this, enter UTR');
  const input = tree.root.findAll((n) => n.props.placeholder?.includes('661513309006') && n.props.onChangeText).pop();
  await ReactTestRenderer.act(async () => { input.props.onChangeText(UTR); });
  await settle(800);
  expect(sent(/verify/)[0].body).toMatchObject({ razorpayOrderId: 'upi_ord_9', utrNumber: UTR, amount: 100 });
});

it('an unfinished shop order payment sends its UTR for that order', async () => {
  wallet.unfinishedTopup = { orderId: 'upi_ord_5', amount: 212, forOrder: 'o1', shopOrderOpen: true };
  await open();
  expect(shows('₹212 order payment is not finished')).toBe(true);
  await press('Check this payment');
  await press('Yes, I Completed Payment');
  const input = tree.root.findAll((n) => n.props.placeholder?.includes('661513309006') && n.props.onChangeText).pop();
  await ReactTestRenderer.act(async () => { input.props.onChangeText('700212345679'); });
  await settle(800);
  expect(sent(/verify/)[0].body).toMatchObject({ razorpayOrderId: 'upi_ord_5', utrNumber: '700212345679' });
  expect(sent(/cancel/)).toHaveLength(0);
});

it('a shop order payment whose order was closed can still be claimed for the wallet', async () => {
  wallet.transactions = [{ _id: 't1', type: 'ORDER_PAYMENT', status: 'FAILED', amount: 212, refId: 'upi_ord_6', description: 'Order payment', createdAt: new Date().toISOString() }];
  await open();
  await press('Order payment');
  expect(shows('I paid this, enter UTR')).toBe(true);
});

it('a top-up the admin rejected, or a very old one, offers no claim button', async () => {
  const row = { type: 'TOPUP', status: 'FAILED', amount: 100, refId: 'upi_ord_9', createdAt: new Date().toISOString() };
  wallet.transactions = [{ ...row, _id: 't1', description: 'Rejected one', razorpayPaymentId: UTR }, { ...row, _id: 't2', description: 'Old one', createdAt: '2026-01-01' }];
  await open();
  await press('Rejected one');
  expect(shows('I paid this, enter UTR')).toBe(false);
  await press('Old one');
  expect(shows('I paid this, enter UTR')).toBe(false);
});

it('reads the UTR, not the phone number, and amounts with a comma', () => {
  const sms = `Rs 1,500.00 debited from A/c XX12 via UPI to 919876543210@ybl. Ref No ${UTR}`;
  expect(parseBankSms(sms)).toMatchObject({ utr: UTR, amount: 1500 });
  expect(validateSmsPayment({ text: sms, expectedAmount: 1500 }).isValid).toBe(true);
  expect(parseBankSms(`Paid Rs.100 to 919876543210@ybl ${UTR}`).utr).toBe(UTR);
});

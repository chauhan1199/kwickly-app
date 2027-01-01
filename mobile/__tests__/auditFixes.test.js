/** Small mistakes found while going through the whole app, each one kept fixed here. */
import React from 'react';
import { Animated, DeviceEventEmitter, Text, TextInput } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'u1' }, userToken: 't' }) }));
jest.mock('../src/context/NotificationContext', () => ({ useNotifications: () => ({ unreadCount: 0 }) }));
let mockOnEvent;
jest.mock('../src/hooks/useSocket', () => ({ __esModule: true, default: (o) => { mockOnEvent = o.onEvent; return { socket: null }; } }));

const api = require('../src/services/api').default;
const { ThemeProvider } = require('../src/context/ThemeContext');
const { tabFadeLayout } = require('../src/app/navigation/motion');
const { replaceJobSteps } = require('../src/utils/workerNavigation');
const { isCreditTxn } = require('../src/utils/receiptGenerator');
const { addressLine } = require('../src/utils/helpers');
const LiveBidsScreen = require('../src/features/customer/LiveBidsScreen').default;
const ShopDeliveryConfigScreen = require('../src/features/shop/ShopDeliveryConfigScreen').default;

const answers = {};
const calls = [];
beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  calls.length = 0;
  api.defaults.adapter = async (config) => {
    calls.push(config.url);
    const hit = Object.keys(answers).filter((k) => config.url.includes(k)).sort((a, b) => b.length - a.length)[0];
    return { data: { status: 'success', data: hit ? answers[hit] : {} }, status: 200, headers: {}, config };
  };
});
afterEach(() => { Object.keys(answers).forEach((k) => delete answers[k]); });

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const settle = () => ReactTestRenderer.act(async () => { await new Promise((res) => setTimeout(res, 50)); });
const mount = async (children) => {
  let r;
  await ReactTestRenderer.act(async () => {
    r = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider>{children}</ThemeProvider></SafeAreaProvider>);
  });
  await settle();
  return r;
};
const close = (r) => ReactTestRenderer.act(async () => { r.unmount(); });
const textOf = (n) => (n === null ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(textOf).join(' ') : textOf(n.children));
const words = (r) => textOf(r.toJSON());

test('a wrong MPIN on the login screen does not sign anyone out, an expired login does', async () => {
  const out = jest.fn();
  const sub = DeviceEventEmitter.addListener('UNAUTHORIZED_ACCESS', out);
  api.defaults.adapter = async (config) => { throw Object.assign(new Error('401'), { config, response: { status: 401, data: {} } }); };
  await AsyncStorage.removeItem('userToken');
  await expect(api.post('/auth/login', {})).rejects.toThrow('401');
  expect(out).not.toHaveBeenCalled();
  await AsyncStorage.setItem('userToken', 'old');
  await expect(api.post('/jobs', {})).rejects.toThrow('401');
  expect(out).toHaveBeenCalledTimes(1);
  sub.remove();
});

test('a live quote is loaded in full, with its real price', async () => {
  answers['/jobs/j1'] = { _id: 'j1', status: 'BROADCASTING', category: 'Plumbing', addressDetails: 'B-204, Satellite' };
  answers['/quotes/job/j1'] = [];
  answers['/jobs/j1/quotes'] = [];
  const Stack = createStackNavigator();
  const r = await mount(
    <NavigationContainer><Stack.Navigator><Stack.Screen name="LiveBids" component={LiveBidsScreen} initialParams={{ jobId: 'j1', address: { street: 'B-204' } }} /></Stack.Navigator></NavigationContainer>
  );
  expect(words(r)).toContain('B-204, Satellite');
  const quote = [{ _id: 'q1', jobId: 'j1', amount: 400, customerPayable: 459, workerId: { _id: 'w1', name: 'Ramesh' } }];
  answers['/quotes/job/j1'] = quote;
  answers['/jobs/j1/quotes'] = quote;
  const before = calls.length;
  await ReactTestRenderer.act(async () => { mockOnEvent('NEW_QUOTE', { jobId: 'j1', quoteId: 'q1', amount: 400 }); });
  await settle();
  expect(calls.slice(before).some((u) => u.includes('quotes'))).toBe(true);
  expect(words(r)).toContain('Ramesh');
  expect(words(r)).toContain('459');
  await close(r);
});

test('a shop can type a decimal such as 2.5 km', async () => {
  answers['/shops'] = { _id: 's1', deliveryConfig: { deliveryRadiusKm: 3, minOrderAmount: 100, deliveryCharge: 40, freeDeliveryAbove: 1000 } };
  const Stack = createStackNavigator();
  const r = await mount(<NavigationContainer><Stack.Navigator><Stack.Screen name="Delivery" component={ShopDeliveryConfigScreen} /></Stack.Navigator></NavigationContainer>);
  const radius = () => r.root.findAllByType(TextInput)[0];
  expect(radius().props.value).toBe('3');
  for (const typed of ['', '2', '2.', '2.5']) {
    await ReactTestRenderer.act(async () => { radius().props.onChangeText(typed); });
    expect(radius().props.value).toBe(typed);
  }
  await close(r);
});

test('a tab stays visible behind a screen that opens above it, and fades in again after another tab', async () => {
  const Stack = createStackNavigator();
  const Tab = createBottomTabNavigator();
  const ref = createNavigationContainerRef();
  // Tests have no native side to run the fade: it ends at once
  const timing = jest.spyOn(Animated, 'timing').mockImplementation((value, { toValue }) => ({ start: (done) => { value.setValue(toValue); done?.({ finished: true }); }, stop: () => {} }));
  const Page = ({ route }) => <Text>{route.name}</Text>;
  const Tabs = () => <Tab.Navigator screenLayout={tabFadeLayout}><Tab.Screen name="Jobs" component={Page} /><Tab.Screen name="Profile" component={Page} /></Tab.Navigator>;
  const r = await mount(<NavigationContainer ref={ref}><Stack.Navigator><Stack.Screen name="Tabs" component={Tabs} /><Stack.Screen name="Chat" component={Page} /></Stack.Navigator></NavigationContainer>);
  // The innermost animated box around the page is the one that fades
  const opacity = () => {
    let n = r.root.findAllByType(Page).find((p) => p.props.route.name === 'Jobs');
    while (!(n.props.style?.[1]?.opacity instanceof Animated.Value)) n = n.parent;
    return n.props.style[1].opacity.__getValue();
  };
  const go = async (to) => { await ReactTestRenderer.act(async () => to()); await settle(); };
  const shown = [opacity()];
  await go(() => ref.navigate('Chat'));
  shown.push(opacity());
  await go(() => ref.goBack());
  await go(() => ref.navigate('Tabs', { screen: 'Profile' }));
  shown.push(opacity());
  await go(() => ref.navigate('Tabs', { screen: 'Jobs' }));
  shown.push(opacity());
  timing.mockRestore();
  expect(shown).toEqual([1, 1, 0, 1]);
  await close(r);
});

test('the next step of a job closes the earlier ones', () => {
  let state = { index: 2, routes: [{ name: 'Jobs', key: 'a' }, { name: 'WorkerNavigateJob', key: 'b' }, { name: 'WorkerArrivalOTP', key: 'c' }] };
  replaceJobSteps({ dispatch: (make) => { state = make(state).payload; } }, 'WorkerActiveJob', { jobId: 'j1' });
  expect(state.routes.map((x) => x.name)).toEqual(['Jobs', 'WorkerActiveJob']);
  expect(state.index).toBe(1);
});

test('plus or minus comes from the server when it says so', () => {
  expect(isCreditTxn({ type: 'TOPUP', direction: 'DEBIT' })).toBe(false);
  expect(isCreditTxn({ type: 'WITHDRAWAL' })).toBe(false);
  expect(isCreditTxn({ type: 'JOB_CREDIT' })).toBe(true);
});

test('a saved address is written in full, its area only once', () => {
  expect(addressLine({ street: 'B-204', area: 'Satellite', city: 'Ahmedabad', pincode: '380015' })).toBe('B-204, Satellite, Ahmedabad 380015');
  expect(addressLine({ street: 'B-204, Satellite', area: 'Satellite', city: 'Ahmedabad' })).toBe('B-204, Satellite, Ahmedabad');
});

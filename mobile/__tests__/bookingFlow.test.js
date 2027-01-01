/**
 * Posting a job through the real customer tabs: the address saved during booking reaches the form,
 * the form is closed after posting, and "book again" works from the Profile tab.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockPost = jest.fn();
const mockCancelled = { _id: 'j0', status: 'CANCELLED', category: 'Plumbing Service', subcategory: 'Tap Repair', createdAt: new Date().toISOString() };
jest.mock('../src/services/api', () => {
  const ok = (data) => Promise.resolve({ data: { status: 'success', data } });
  const m = { get: jest.fn((url) => ok(url === '/jobs/j0' ? mockCancelled : [])), post: (...a) => mockPost(...a), put: jest.fn(() => ok({})), patch: jest.fn(() => ok({})), delete: jest.fn(() => ok({})) };
  return { __esModule: true, default: m, getApiErrorMessage: (e, f) => f };
});
const mockAuth = { userToken: 't', userRole: 'CUSTOMER', user: null, isLoading: false, fetchUser: jest.fn(() => Promise.resolve()) };
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/context/NotificationContext', () => ({ useNotifications: () => ({ unreadCount: 0, liveTick: 0, refreshUnread: () => {} }) }));
jest.mock('../src/hooks/useSocket', () => ({ __esModule: true, default: () => ({ socket: null, connected: false }), activeJobTracking: {} }));
jest.mock('../src/components/AddressMapModal', () => ({ __esModule: true, default: () => null }));

const AddressMapModal = require('../src/components/AddressMapModal').default;
const CustomerTabs = require('../src/app/navigation/CustomerTabs').default;
const { ThemeProvider } = require('../src/context/ThemeContext');
const { CartProvider } = require('../src/context/CartContext');

const { act } = ReactTestRenderer;
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const HOME = { _id: 'a1', label: 'Home', street: 'B-204', area: 'Satellite', city: 'Ahmedabad', pincode: '380015', isPrimary: true, location: { type: 'Point', coordinates: [72.5293, 23.035] } };
const OFFICE = { _id: 'a2', label: 'Office', street: '12', area: 'Navrangpura', city: 'Ahmedabad', pincode: '380009', location: { type: 'Point', coordinates: [72.56, 23.04] } };
const settle = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

let app; let nav;
const textOf = (n) => (typeof n === 'string' ? n : (n?.children || []).map(textOf).join(''));
const button = (label) => app.root.findAll((n) => typeof n.type !== 'string' && n.props.onPress && textOf(n).includes(label)).pop();
const press = async (label) => { await act(async () => { button(label).props.onPress(); }); await settle(); };
const describeJob = () => app.root.findAllByType(require('../src/features/customer/DescribeJobScreen').default);
const typeProblem = () => act(async () => {
  app.root.findAll((n) => n.props.placeholder?.startsWith('e.g. AC not') && n.props.onChangeText)[0].props.onChangeText('Kitchen tap is leaking badly');
});
const go = async (tab, screen, params) => { await act(async () => { nav.navigate(tab, { screen, params, initial: false }); }); await settle(); };
const postedJobs = () => mockPost.mock.calls.filter(([url]) => url === '/jobs').map(([, body]) => body);

beforeEach(async () => {
  mockPost.mockReset();
  mockPost.mockImplementation((url) => Promise.resolve({ data: { status: 'success', data: url === '/jobs' ? { _id: 'j1' }
    : { _id: 'u1', name: 'Sagar Nakum', city: '', addresses: [...mockAuth.user.addresses, OFFICE] } } }));
  mockAuth.user = { _id: 'u1', name: 'Sagar Nakum', role: 'CUSTOMER', wallet: { balance: 0 }, addresses: [HOME] };
  nav = createNavigationContainerRef();
  await act(async () => {
    app = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={metrics}><ThemeProvider><CartProvider>
        <NavigationContainer ref={nav}><CustomerTabs /></NavigationContainer>
      </CartProvider></ThemeProvider></SafeAreaProvider>
    );
  });
  await settle();
});
afterEach(async () => { await act(async () => { app.unmount(); }); await new Promise((r) => setTimeout(r, 50)); });

const SERVICE = { category: { name: 'Plumbing Service' }, subcategory: 'Tap Repair' };

test('an address added while booking is used for the job, with its map pin', async () => {
  await go('Book', 'DescribeJob', SERVICE);
  await typeProblem();
  await press('Pick from Map / Saved Addresses');
  await act(async () => { await app.root.findByType(AddressMapModal).props.onSave(OFFICE); });
  await settle(400);
  await press('Post Job');
  expect(postedJobs()).toHaveLength(1);
  expect(postedJobs()[0]).toMatchObject({ addressDetails: '12, Navrangpura, Ahmedabad 380009', location: OFFICE.location });
});

test('after posting, the Book tab is ready for the next job', async () => {
  await go('Book', 'DescribeJob', SERVICE);
  await typeProblem();
  await press('Post Job');
  expect(nav.getCurrentRoute().name).toBe('HomeMain');
  await act(async () => { nav.navigate('Book'); });
  await settle(400);
  expect(nav.getCurrentRoute().name).toBe('BookMain');
  expect(describeJob()).toHaveLength(0);
});

test('"Re-post / Book Again" on a cancelled booking opens the job form from the Profile tab', async () => {
  await go('Profile', 'PastJobDetails', { job: mockCancelled, jobId: 'j0' });
  await press('Re-post / Book Again');
  expect(nav.getCurrentRoute().name).toBe('DescribeJob');
  await typeProblem();
  await press('Post Job');
  expect(postedJobs()[0]).toMatchObject({ category: 'Plumbing Service', subcategory: 'Tap Repair' });
});

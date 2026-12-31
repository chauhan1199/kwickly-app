/**
 * RootNavigator must pick the app for the verified role and must NEVER fall through to
 * the worker app for an unknown / non-mobile role (e.g. ADMIN).
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

let mockAuth;
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/app/navigation/AuthStack', () => () => 'AUTH_STACK');
jest.mock('../src/app/navigation/CustomerTabs', () => () => 'CUSTOMER_APP');
jest.mock('../src/app/navigation/ShopTabs', () => () => 'SHOP_APP');
jest.mock('../src/app/navigation/WorkerTabs', () => () => 'WORKER_APP');
jest.mock('../src/features/chat/ChatScreen', () => () => 'CHAT');
jest.mock('../src/utils/deepLink', () => ({ watchDeepLinksWhileLoggedOut: () => () => {} }));

const RootNavigator = require('../src/app/navigation/RootNavigator').default;
const { ThemeProvider } = require('../src/context/ThemeContext');

const render = async (overrides) => {
  mockAuth = {
    userToken: 'tok', userRole: 'CUSTOMER', user: {}, isLoading: false,
    pendingDeepLink: null, clearPendingDeepLink: jest.fn(), ...overrides,
  };
  let r;
  await ReactTestRenderer.act(async () => { r = ReactTestRenderer.create(<ThemeProvider><RootNavigator /></ThemeProvider>); });
  const text = JSON.stringify(r.toJSON());
  await ReactTestRenderer.act(async () => { r.unmount(); });
  // let react-navigation's InteractionManager handles settle before the suite ends
  await new Promise((res) => setTimeout(res, 50));
  return text;
};

describe('RootNavigator role routing', () => {
  it('logged out -> Auth stack', async () => {
    expect(await render({ userToken: null, userRole: null })).toContain('AUTH_STACK');
  });
  it('CUSTOMER -> customer app only', async () => {
    const t = await render({ userRole: 'CUSTOMER' });
    expect(t).toContain('CUSTOMER_APP');
    expect(t).not.toMatch(/WORKER_APP|SHOP_APP/);
  });
  it('SHOP -> shop app only', async () => {
    const t = await render({ userRole: 'SHOP' });
    expect(t).toContain('SHOP_APP');
    expect(t).not.toMatch(/WORKER_APP|CUSTOMER_APP/);
  });
  it('WORKER -> worker app only', async () => {
    const t = await render({ userRole: 'WORKER' });
    expect(t).toContain('WORKER_APP');
    expect(t).not.toMatch(/SHOP_APP|CUSTOMER_APP/);
  });
  it.each(['ADMIN', 'SUPERUSER', '', undefined])('role %p never opens the worker app', async (role) => {
    const t = await render({ userRole: role });
    expect(t).not.toMatch(/WORKER_APP|SHOP_APP|CUSTOMER_APP/);
    expect(t).toContain('AUTH_STACK');
  });
});

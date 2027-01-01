/** Phone push: registering, sign-out, and what a tapped notification opens. */
import { PermissionsAndroid } from 'react-native';

const mockApi = {
  getMessaging: jest.fn(() => 'm'),
  getToken: jest.fn(async () => 'tok-1'),
  deleteToken: jest.fn(async () => {}),
  onTokenRefresh: jest.fn(() => jest.fn()),
  setBackgroundMessageHandler: jest.fn(),
  getInitialNotification: jest.fn(async () => null),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
};
jest.mock('@react-native-firebase/messaging', () => mockApi);
jest.mock('../src/services/notificationService', () => ({ notificationService: { registerPushToken: jest.fn(async () => {}) } }));
jest.mock('../src/services/jobService', () => ({ jobService: { getAvailableJobsForWorker: jest.fn() } }));

let push; let register; let jobService;
beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  mockApi.getMessaging.mockImplementation(() => 'm');
  mockApi.getToken.mockImplementation(async () => 'tok-1');
  register = require('../src/services/notificationService').notificationService.registerPushToken;
  ({ jobService } = require('../src/services/jobService'));
  require('react-native').Platform.OS = 'android';
  push = require('../src/utils/pushNotification');
});

describe('registering the phone', () => {
  it('sends the token once, and again when a new user signs in', async () => {
    await push.registerForPushNotifications();
    await push.registerForPushNotifications();
    expect(register.mock.calls).toEqual([['tok-1']]);
    push.unregisterFromPushNotifications();
    expect(mockApi.deleteToken).toHaveBeenCalledTimes(1);
    await push.registerForPushNotifications();
    expect(register).toHaveBeenCalledTimes(2);
  });
  it('tries again after the server could not be reached', async () => {
    register.mockRejectedValueOnce(new Error('offline'));
    await push.registerForPushNotifications();
    await push.registerForPushNotifications();
    expect(register).toHaveBeenCalledTimes(2);
  });
  it('does not register a user who signed out meanwhile', async () => {
    let give;
    mockApi.getToken.mockImplementation(() => new Promise((res) => { give = res; }));
    const running = push.registerForPushNotifications();
    await new Promise((res) => setTimeout(res, 20));
    push.unregisterFromPushNotifications();
    give('tok-1');
    await running;
    expect(register).not.toHaveBeenCalled();
  });
  it('asks for the notification permission on Android 13+', async () => {
    const RN = require('react-native');
    Object.defineProperty(RN.Platform, 'Version', { configurable: true, get: () => 34 });
    const ask = jest.spyOn(RN.PermissionsAndroid, 'request').mockResolvedValue('denied');
    await push.registerForPushNotifications();
    expect(ask).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    expect(register).toHaveBeenCalledWith('tok-1');
  });
  it('an iPhone never loads Firebase, which is not in the iOS build', async () => {
    require('react-native').Platform.OS = 'ios';
    push.setUpBackgroundPush();
    await push.registerForPushNotifications();
    push.listenForPushTaps(() => {})();
    push.unregisterFromPushNotifications();
    expect(mockApi.getMessaging).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });
  it('a build without google-services.json works as before', async () => {
    mockApi.getMessaging.mockImplementation(() => { throw new Error('No Firebase App'); });
    await push.registerForPushNotifications();
    push.unregisterFromPushNotifications();
    push.setUpBackgroundPush();
    push.listenForPushTaps(() => {})();
    expect(register).not.toHaveBeenCalled();
  });
});

describe('tapping a notification', () => {
  const navigation = { navigate: jest.fn() };
  const job = { _id: 'j1', category: 'Plumbing' };

  it('reads the tap that opened the closed app, and later taps', async () => {
    mockApi.getInitialNotification.mockResolvedValueOnce({ data: { action: 'NEW_JOB' } });
    const onTap = jest.fn();
    push.listenForPushTaps(onTap);
    await new Promise((res) => setTimeout(res, 0));
    mockApi.onNotificationOpenedApp.mock.calls[0][1]({ data: { action: 'OTHER' } });
    expect(onTap.mock.calls).toEqual([[{ action: 'NEW_JOB' }], [{ action: 'OTHER' }]]);
  });
  it('a new job opens that job for the worker', async () => {
    jobService.getAvailableJobsForWorker.mockResolvedValue({ data: { data: [job] } });
    await push.openPush(navigation, { action: 'NEW_JOB', entityId: 'j1', targetRole: 'WORKER' }, 'WORKER');
    expect(navigation.navigate).toHaveBeenCalledWith('WorkerApp', {
      screen: 'Dashboard', params: { screen: 'WorkerJobDetails', params: { job }, initial: false },
    });
  });
  it('a job that is gone opens the dashboard and says so', async () => {
    const alert = jest.spyOn(require('react-native').Alert, 'alert').mockImplementation(() => {});
    jobService.getAvailableJobsForWorker.mockResolvedValue({ data: { data: [] } });
    await push.openPush(navigation, { action: 'NEW_JOB', entityId: 'j1' }, 'WORKER');
    expect(navigation.navigate).toHaveBeenCalledWith('WorkerApp', { screen: 'Dashboard', params: { screen: 'WorkerDashboard' } });
    expect(alert).toHaveBeenCalledTimes(1);
  });
  it('other notifications open the list; one for another role opens nothing', () => {
    push.openPush(navigation, { action: 'ORDER_PLACED', targetRole: 'SHOP_OWNER' }, 'SHOP');
    push.openPush(navigation, { action: 'NEW_JOB', targetRole: 'WORKER' }, 'CUSTOMER');
    expect(navigation.navigate.mock.calls).toEqual([['ShopApp', { screen: 'Dashboard', params: { screen: 'ShopNotifications', initial: false } }]]);
  });
});

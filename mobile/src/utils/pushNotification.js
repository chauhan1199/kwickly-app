/**
 * Phone push notifications through Firebase Cloud Messaging.
 *
 * Firebase needs the project owner's `android/app/google-services.json`. In a build made
 * without that file every function here does nothing and the app works as before.
 * The iOS build has no Firebase (react-native.config.js), so iPhones skip all of this.
 */
import { PermissionsAndroid, Platform } from 'react-native';
import { notificationService } from '../services/notificationService';
import { openWorkerJob } from './openWorkerJob';

let registeredToken = null;
let session = 0; // goes up at sign-out, so a registration still running for that user stops
let stopTokenRefresh = null;
let tokenRemoval = Promise.resolve();
let launchPushRead = false;

const loadMessaging = () => {
  // On iOS even loading the package would crash the app: its native half is not in the build
  if (Platform.OS !== 'android') return null;
  try {
    // eslint-disable-next-line global-require
    const api = require('@react-native-firebase/messaging');
    return { api, messaging: api.getMessaging() }; // throws when Firebase is not configured
  } catch (e) {
    return null;
  }
};

const registerToken = async (token) => {
  if (!token || token === registeredToken) return;
  await notificationService.registerPushToken(token);
  registeredToken = token;
};

const askPermission = async () => {
  if (Platform.Version >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }
};

/**
 * Register this phone for the signed-in user. The token is sent even when the permission was
 * refused, so notifications start as soon as the user allows them in the phone settings.
 */
export const registerForPushNotifications = async () => {
  const push = loadMessaging();
  if (!push) return;
  const { api, messaging } = push;
  const current = session;
  try {
    await tokenRemoval;
    await askPermission().catch(() => {});
    const token = await api.getToken(messaging);
    if (current !== session) return;
    stopTokenRefresh?.();
    stopTokenRefresh = api.onTokenRefresh(messaging, (next) => {
      registerToken(next).catch((e) => console.warn('[Push] Token registration failed:', e.message));
    });
    await registerToken(token);
  } catch (e) {
    console.warn('[Push] Setup skipped:', e.message);
  }
};

/** After sign-out this phone must not get the old user's notifications. */
export const unregisterFromPushNotifications = () => {
  session += 1;
  registeredToken = null;
  stopTokenRefresh?.();
  stopTokenRefresh = null;
  const push = loadMessaging();
  if (push) tokenRemoval = push.api.deleteToken(push.messaging).catch(() => {});
};

/** Android shows the notification itself while the app is closed; Firebase only needs a handler to exist. */
export const setUpBackgroundPush = () => {
  const push = loadMessaging();
  if (push) push.api.setBackgroundMessageHandler(push.messaging, async () => {});
};

/** Calls onTap(data) for a tapped notification, also the one that opened the closed app. Returns a stop function. */
export const listenForPushTaps = (onTap) => {
  const push = loadMessaging();
  if (!push) return () => {};
  if (!launchPushRead) {
    launchPushRead = true;
    push.api.getInitialNotification(push.messaging)
      .then((message) => { if (message) onTap(message.data || {}); })
      .catch(() => {});
  }
  return push.api.onNotificationOpenedApp(push.messaging, (message) => onTap(message?.data || {}));
};

const NOTIFICATION_SCREENS = {
  CUSTOMER: ['CustomerApp', 'Home', 'Notifications'],
  WORKER: ['WorkerApp', 'Dashboard', 'Notifications'],
  SHOP: ['ShopApp', 'Dashboard', 'ShopNotifications'],
};

/** Opens the screen for a tapped push: the job itself for a worker's job request, else the notification list. */
export const openPush = (navigation, data, role) => {
  const target = NOTIFICATION_SCREENS[role];
  if (!target || (data.targetRole && data.targetRole.replace('SHOP_OWNER', 'SHOP') !== role)) return undefined;
  if (data.action === 'CHAT_MESSAGE' && data.partnerId) {
    return navigation.navigate('Chat', { partnerId: data.partnerId, partnerName: data.partnerName, partnerRole: data.partnerRole, jobId: data.jobId });
  }
  if (role === 'WORKER' && ['NEW_JOB', 'DIRECT_JOB_REQUEST'].includes(data.action) && data.entityId) {
    return openWorkerJob(navigation, data.entityId);
  }
  const [app, tab, screen] = target;
  return navigation.navigate(app, { screen: tab, params: { screen, initial: false } });
};

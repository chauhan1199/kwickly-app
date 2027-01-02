/**
 * Tells the admin panel about crashes of the app's own code (App Crashes page).
 *
 * A report is saved on the phone first and sent after that: a crash can close the app before anything is sent, so
 * what is left goes out at the next start. It holds the error, the screen, the phone model and the role. It holds no
 * name, number or id of the user; the server also removes numbers and addresses from the error text.
 *
 * A crash inside Android or iOS code itself is not seen here.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { API_BASE_URL } from '../config/env';
import { APP_VERSION } from './appVersion';

const WAITING_KEY = '@kwickly_crashes';
const MAX_WAITING = 5;
const SAVE_MS = 1500; // the app stays open this long at most to save the report

let userContext = null;
let screen = null;

/** Attach user context for error reports. Safe to call before init. */
export const setCrashUserContext = (userId, role) => {
  userContext = userId || role ? { userId: userId || null, role: role || null } : null;
};

export const getCrashUserContext = () => userContext;

/** The screen on top. Kept here because the navigator is already gone when a crash is reported. */
export const setCrashScreen = (name) => { screen = name || null; };

const formatError = (error, isFatal) => {
  const ctx = userContext ? ` user={id:${userContext.userId},role:${userContext.role}}` : '';
  return `[CrashReporter]${isFatal ? ' [FATAL]' : ''}${ctx} ${error?.stack || error?.message || String(error)}`;
};

const phone = () => {
  const c = Platform.constants || {};
  return Platform.OS === 'ios'
    ? { device: c.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone', osVersion: c.osVersion }
    : { device: [c.Brand, c.Model].filter(Boolean).join(' '), osVersion: c.Release };
};

const buildReport = (error, { fatal, componentStack }) => {
  const { device, osVersion } = phone();
  const role = userContext?.role;
  return {
    message: String(error?.message || error || 'Unknown error').slice(0, 1000),
    stack: [error?.stack, componentStack].filter(Boolean).map((s) => String(s).slice(0, 4000)).join('\n---\n'),
    screen: String(screen || (role ? 'Starting' : 'Signed out')).slice(0, 80),
    os: Platform.OS,
    osVersion: String(osVersion || '').slice(0, 80),
    device: String(device || '').slice(0, 80),
    appVersion: APP_VERSION,
    role: ['CUSTOMER', 'WORKER', 'SHOP'].includes(role) ? role : null,
    fatal: fatal !== false,
  };
};

const readWaiting = async () => {
  try {
    const list = JSON.parse(await AsyncStorage.getItem(WAITING_KEY));
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return [];
  }
};

// One change of the saved list at a time, so that a report added while others are sent is not lost
let queue = Promise.resolve();
const inTurn = (work) => {
  queue = queue.then(work).catch(() => {});
  return queue;
};

const save = (report) => inTurn(async () => {
  const list = await readWaiting();
  await AsyncStorage.setItem(WAITING_KEY, JSON.stringify([...list, report].slice(-MAX_WAITING)));
});

/** Sends the saved reports. What cannot be sent now stays for the next start. */
export const sendWaitingCrashes = () => inTurn(async () => {
  const list = await readWaiting();
  if (!list.length) return;
  const left = [];
  for (const report of list) {
    try {
      await axios.post(`${API_BASE_URL}/app/crash`, report, { timeout: 20000 });
    } catch (e) {
      const refused = e?.response?.status >= 400 && e.response.status < 500 && e.response.status !== 429;
      if (!refused) left.push(report);
    }
  }
  if (left.length) await AsyncStorage.setItem(WAITING_KEY, JSON.stringify(left));
  else await AsyncStorage.removeItem(WAITING_KEY);
});

/** Resolves when the report is saved on the phone. Never throws. */
export const reportCrash = async (error, options = {}) => {
  if (__DEV__ && !options.evenInDev) return;
  try {
    await save(buildReport(error, options));
    sendWaitingCrashes();
  } catch (_) {
    // Never let the reporter itself crash the app.
  }
};

/**
 * Install the global JS error handler. No-op when ErrorUtils is unavailable
 * (e.g. tests / non-RN environments).
 */
export const initCrashReporting = (options = {}) => {
  if (typeof ErrorUtils === 'undefined' || typeof ErrorUtils.setGlobalHandler !== 'function') {
    return false;
  }
  const previousHandler = ErrorUtils.getGlobalHandler && ErrorUtils.getGlobalHandler();

  ErrorUtils.setGlobalHandler((error, isFatal) => {
    try {
      // eslint-disable-next-line no-console
      console.error(formatError(error, isFatal));
    } catch (_) {
      // Never let the reporter itself crash the app.
    }
    const pass = () => { if (typeof previousHandler === 'function') previousHandler(error, isFatal); };
    const saved = reportCrash(error, { ...options, fatal: Boolean(isFatal) });
    // The previous handler closes the app on a fatal error: let the report be saved first
    if (isFatal) Promise.race([saved, new Promise((r) => setTimeout(r, SAVE_MS))]).then(pass, pass);
    else pass();
  });
  if (!__DEV__) sendWaitingCrashes();
  return true;
};

export default { initCrashReporting, setCrashUserContext, getCrashUserContext, setCrashScreen, reportCrash, sendWaitingCrashes };

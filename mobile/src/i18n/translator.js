/**
 * The free Firefox translator for text people typed (chat, job details, reviews). The app's own JavaScript engine has
 * no WebAssembly, so it runs in a hidden WebView (components/TranslatorHost.js) that is open only while it is needed.
 * The files (about 16 MB a language) come from our own server once and stay on the phone; the text never leaves it.
 *
 * It takes about 300 MB of memory while it is open, so it closes as soon as the work is done. If the app was closed
 * by the phone while it started, it stays off for a week: names and our own words still change, sentences stay English.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const STARTING_KEY = '@kwickly_translator_starting';
const OFF_MS = 7 * 24 * 60 * 60 * 1000;

let mayRun = null;
const checkMayRun = () => {
  mayRun ??= AsyncStorage.getItem(STARTING_KEY).then((at) => !at || Date.now() - Number(at) > OFF_MS).catch(() => true);
  return mayRun;
};
let next = 0;
let isOpen = false;
let view = null; // set by the WebView when its page is ready
let unable = false; // this phone's WebView is too old
const waiting = new Map(); // id -> { lang, texts, resolve, reject }
const listeners = new Set();

const setOpen = (open) => {
  if (isOpen === open) return;
  isOpen = open;
  listeners.forEach((notify) => notify());
};

const send = (id) => {
  const { lang, texts } = waiting.get(id);
  // JSON is a safe JavaScript text, except for these two line separators in old engines
  const args = [id, lang, texts].map((x) => JSON.stringify(x).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'));
  view.injectJavaScript(`window.translate(${args.join(',')});true;`);
};

export const runTranslator = async (lang, texts) => {
  if (unable || !(await checkMayRun())) throw new Error('No translator on this phone');
  return new Promise((resolve, reject) => {
    next += 1;
    waiting.set(next, { lang, texts, resolve, reject });
    if (view) send(next);
    setOpen(true);
  });
};

export const translatorHost = {
  subscribe: (notify) => {
    listeners.add(notify);
    return () => listeners.delete(notify);
  },
  isOpen: () => isOpen,
  isBusy: () => waiting.size > 0,
  close: (reason = 'closed') => {
    view = null;
    const failed = [...waiting.values()];
    waiting.clear();
    failed.forEach(({ reject }) => reject(new Error(reason)));
    setOpen(false);
  },
  /** The phone ended the translator's page, mostly for too little memory: not again for a week. */
  crashed: () => {
    unable = true;
    AsyncStorage.setItem(STARTING_KEY, String(Date.now())).catch(() => {});
    translatorHost.close('crashed');
  },
  /** A message from the page: { ready }, { starting }, { id, result }, { id, error } or { failed } */
  receive: (json, webView) => {
    let data;
    try { data = JSON.parse(json); } catch { return; }
    if (data.ready === true) {
      view = webView;
      [...waiting.keys()].forEach(send);
    } else if (data.starting) {
      AsyncStorage.setItem(STARTING_KEY, String(Date.now())).catch(() => {});
    } else if (Array.isArray(data.result)) {
      AsyncStorage.removeItem(STARTING_KEY).catch(() => {});
      waiting.get(data.id)?.resolve(data.result.map(String));
      waiting.delete(data.id);
    } else {
      AsyncStorage.removeItem(STARTING_KEY).catch(() => {});
      unable = data.ready === false;
      translatorHost.close(data.error || data.failed);
    }
  },
};

/**
 * The free Firefox translator for text people typed (chat, job details, reviews). The app's own JavaScript engine has
 * no WebAssembly, so it runs in a hidden WebView (components/TranslatorHost.js) that is open only while it is needed.
 * The files (about 16 MB a language) come from our own server once and stay on the phone; the text never leaves it.
 */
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

export const runTranslator = (lang, texts) => new Promise((resolve, reject) => {
  if (unable) {
    reject(new Error('No translator on this phone'));
    return;
  }
  next += 1;
  waiting.set(next, { lang, texts, resolve, reject });
  if (view) send(next);
  setOpen(true);
});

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
  /** A message from the page: { ready }, { id, result }, { id, error } or { failed } */
  receive: (json, webView) => {
    let data;
    try { data = JSON.parse(json); } catch { return; }
    if (data.ready === true) {
      view = webView;
      [...waiting.keys()].forEach(send);
    } else if (Array.isArray(data.result)) {
      waiting.get(data.id)?.resolve(data.result.map(String));
      waiting.delete(data.id);
    } else {
      unable = data.ready === false;
      translatorHost.close(data.error || data.failed);
    }
  },
};

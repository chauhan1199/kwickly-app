import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createTranslator } from './engine';
import { createNative } from './native';
import { createShown } from './shown';
import { runTranslator, translatorHost } from './translator';

export const LANGUAGES = [
  { id: 'en', name: 'English', short: 'EN' },
  { id: 'hi', name: 'हिन्दी', short: 'हि' },
  { id: 'gu', name: 'ગુજરાતી', short: 'ગુ' },
];

const STORAGE_KEY = '@kwickly_language';
// Typed text that was translated, so that it shows at once the next time. Removed when the user signs out.
const KEPT_KEY = '@kwickly_translations_';
// Loaded only for the language in use
const WORDS = { hi: () => require('./hi.json'), gu: () => require('./gu.json') };

let current = 'en'; // the language chosen
let active = 'en'; // the language on the screen
let shown = null; // createShown() of the language in use, null = English
let native = null;
const listeners = new Set();

const apply = async (lang) => {
  if (lang === current) return;
  current = lang; // the last language chosen wins when two are tapped quickly
  let next = null;
  let letters = null;
  if (WORDS[lang]) {
    const kept = await AsyncStorage.getItem(KEPT_KEY + lang).then((x) => JSON.parse(x)).catch(() => null);
    if (current !== lang) return;
    letters = createNative(require('./words.json'), lang);
    next = createShown({
      lang,
      native: letters,
      find: createTranslator(lang, WORDS[lang]()),
      run: (texts) => runTranslator(lang, texts),
      kept,
      onKeep: (all) => AsyncStorage.setItem(KEPT_KEY + lang, JSON.stringify(all)).catch(() => {}),
    });
  }
  shown?.stop();
  translatorHost.close(); // the old language's translator: only one may be in memory
  shown = next;
  native = letters;
  active = lang;
  listeners.forEach((notify) => notify());
};

/**
 * The text in the chosen language. Use only for what is shown, never for values that are sent or compared.
 * `onLater` is called when a better text is ready (typed text goes through the translator).
 */
export const tr = (text, onLater) => {
  if (!shown) return text;
  return typeof text === 'string' && /^[A-Z]$/.test(text) ? native.letter(text) : shown.text(text, onLater);
};

/** A text to share, line by line. */
export const trLines = (text) => (shown ? text.split('\n').map((line) => tr(line)).join('\n') : text);

/** true when the machine translated this text: the original should then be one tap away. */
export const isMachineText = (text) => !!shown && shown.byMachine(text);

/** The letter in the round picture of a person. */
export const initialOf = (name) => {
  const first = String(name || '').trim();
  return native && /^[A-Za-z]/.test(first) ? native.initial(first) : first.charAt(0).toUpperCase();
};

/** Signing out: what this person typed or read does not stay on the phone. */
export const forgetTranslations = () => {
  shown?.forget();
  return AsyncStorage.multiRemove(Object.keys(WORDS).map((lang) => KEPT_KEY + lang)).catch(() => {});
};

export const getLanguage = () => active;

export const setLanguage = (lang) => {
  AsyncStorage.setItem(STORAGE_KEY, lang).catch(() => {});
  return apply(lang);
};

/** Brings back the language chosen last time. */
export const restoreLanguage = () =>
  AsyncStorage.getItem(STORAGE_KEY)
    .then((saved) => { if (LANGUAGES.some((l) => l.id === saved)) return apply(saved); return undefined; })
    .catch(() => {});

const subscribe = (notify) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

/** The language in use; the component draws again when it changes. */
export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage, getLanguage);

/** Search by the English name or by the name as it is shown. */
export const matchesSearch = (text, query) => {
  const q = String(query).trim().toLowerCase();
  const name = String(text || '');
  return name.toLowerCase().includes(q) || tr(name).toLowerCase().includes(q);
};

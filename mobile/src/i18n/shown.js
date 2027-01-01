/**
 * Decides what a text looks like in Hindi or Gujarati:
 *   1. our own lists (engine.js)
 *   2. names, addresses, products: the same words in that script (native.js), at once
 *   3. sentences people typed (chat, job details, reviews): the free Firefox translator, which runs on this device.
 *      Until it answers the English text shows; `onLater` is called when the translation is there.
 *
 * The same file is used by the mobile app and the admin panel: keep both copies equal.
 */
const LETTER = /[A-Za-z]/;
const SENTENCE = /\b(the|is|are|was|were|am|be|been|has|have|had|will|would|can|could|should|please|kindly|not|no|yes|i|you|your|my|we|our|it|its|this|that|they|he|she|to|from|when|if|but|because|there|here|very|need|want|what|how|why|where|don't|didn't|can't|isn't)\b/i;
const PIECE = /[A-Za-z][^\u0900-\u097F\u0A80-\u0AFF]*/g; // what is left in English inside a translated text
// Gujarati endings are part of the word before them: "OTP ની" -> "ઓટીપીની"
const ENDING = /([A-Za-z]) (?=(?:ની|નો|નું|ના|નાં|માં|માંથી|થી|ને)(?![\u0A80-\u0AFF]))/g;
const MAX_KEPT = 400;
const RETRY_MS = 120000;

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const padded = (from, to) => /^\s*/.exec(from)[0] + to + /\s*$/.exec(from)[0];
// small words that a name may have: "PVC Pipe 1 inch (pack of 3)"
const IN_NAMES = /\b(and|of|for|with|inch(es)?|feet|foot|litres?|liters?|grams?|metres?|meters?|pcs|pieces?|packs?|pairs?|sets?|dozen|watts?|volts?)\b/g;
const looksName = (s) => !/[?!;]|\. /.test(s) && s.split(' ').length <= 14 && !/(^|[ (])[a-z]{3,}/.test(s.replace(IN_NAMES, ''));

/** The same numbers in both, or the translation is not used: an amount or a date must never change. */
const numbers = (s) => (westernDigits(s)
  .replace(/(\d),(?=\d)/g, '$1')
  .match(/\d+/g) ?? []).sort().join();
export const westernDigits = (s) => s
  .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x966))
  .replace(/[\u0AE6-\u0AEF]/g, (c) => String(c.charCodeAt(0) - 0xae6));

/** "TAP IS LEAKING SINCE MORNING" is understood better as "Tap is leaking since morning". */
const calm = (s) => {
  if (/[a-z]/.test(s) || s.length < 12) return s;
  const low = s.replace(/[A-Z]{2,}/g, (w) => (w.length > 3 || SENTENCE.test(w) ? w.toLowerCase() : w));
  return low.charAt(0).toUpperCase() + low.slice(1);
};

/**
 * @param find    text -> our own translation, or null
 * @param native  createNative(...)
 * @param run     (texts) -> Promise of the translations, or null when this device has no translator
 * @param kept    { sentences: {…}, words: {…} } from last time
 * @param onKeep  called with the same shape after something new was learned
 */
export const createShown = ({ lang, find, native, run, kept, onKeep = () => {} }) => {
  const sentences = new Map(Object.entries(kept?.sentences ?? {}));
  const words = new Map(Object.entries(kept?.words ?? {}));
  words.forEach((spelled, w) => { if (spelled) native.learn(w, spelled); });
  const cache = new Map(); // finished answers
  const waiting = new Map(); // "s:sentence" / "w:word" -> the callbacks of the texts that wait for it
  let queue = [];
  let busy = false;
  let failures = 0;
  let retryAt = 0;
  let stopped = false;
  const canRun = () => !!run && !stopped && (failures < 2 || Date.now() > retryAt);

  const ask = (key, onLater) => {
    if (!waiting.has(key)) {
      waiting.set(key, new Set());
      queue.push(key);
    }
    if (onLater) waiting.get(key).add(onLater);
    if (!busy) {
      busy = true;
      setTimeout(work, 20);
    }
  };

  const spelledWord = (w, answer) => {
    // Gujarati letters come back as Devanagari, the script words are kept in
    const parts = answer.replace(/[।.,]/g, '').trim().replace(/[\u0A80-\u0AE3]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x180)).split(/\s+/);
    const own = parts[1];
    return parts.length === 2 && /^[\u0900-\u0963]+$/.test(own) && own.length <= w.length * 1.6 + 2 ? own : '';
  };

  const work = async () => {
    while (queue.length && !stopped) {
      const wordKeys = queue.filter((k) => k[0] === 'w').slice(0, 40);
      const batch = wordKeys.length ? wordKeys : queue.slice(0, 6);
      queue = queue.filter((k) => !batch.includes(k));
      const what = batch.map((k) => k.slice(2));
      try {
        if (!canRun()) throw new Error('no translator');
        if (wordKeys.length) {
          // a name is spelled best as the last word of a full name
          const out = await run(what.map((w) => `Rameshbhai ${w.charAt(0).toUpperCase()}${w.slice(1)}`));
          what.forEach((w, i) => {
            const own = spelledWord(w, out[i]);
            words.set(w, own);
            if (own) native.learn(w, own);
          });
        } else {
          const list = await run(what.map((t) => calm(squash(t))));
          what.forEach((t, i) => {
            const out = westernDigits(list[i].trim());
            const right = out && numbers(out) === numbers(t) && native.codes(t).every((c) => out.includes(c));
            sentences.set(t, right ? out : null); // null: got a number or a code wrong
          });
        }
        failures = 0;
      } catch {
        failures += 1; // after two in a row the words are only spelled, until it is tried again
        retryAt = Date.now() + RETRY_MS;
      }
      if (stopped) return;
      cache.clear();
      const redraw = new Set();
      batch.forEach((k) => {
        waiting.get(k)?.forEach((f) => redraw.add(f));
        waiting.delete(k);
      });
      redraw.forEach((f) => f());
      if (failures === 0) {
        onKeep({
          sentences: Object.fromEntries([...sentences].filter(([, v]) => v).slice(-MAX_KEPT)),
          words: Object.fromEntries([...words].slice(-MAX_KEPT * 2)),
        });
      }
    }
    busy = false;
  };

  /** A text from our lists, and what is left in English inside it; else other() */
  const whole = (text, onLater, state) => {
    const own = find(squash(text));
    return own === null
      ? other(text, onLater, state)
      : native.times(own).replace(ENDING, '$1').replace(PIECE, (piece) => padded(piece, other(piece, onLater, state, true)));
  };

  /** Text that is not in our lists. `state.later` = the answer can still get better, `state.machine` = translated by the machine */
  const other = (text, onLater, state, isPiece = false) => {
    const core = text.trim();
    // "Hello, {0}!" leaves "Rajesh Kumar!": still a name
    if (isPiece && /[^!]!$/.test(core) && looksName(core.slice(0, -1)) && !SENTENCE.test(core)) return `${other(core.slice(0, -1), onLater, state)}!`;
    if (core.includes('\n')) return core.split('\n').map((line) => (LETTER.test(line) ? padded(line, whole(line, onLater, state)) : line)).join('\n');
    if (/[a-z]{2}/.test(core)) state.data = true;
    if (native.isTyped(core)) return native.typed(core);
    const isName = !SENTENCE.test(core.replace(/\d ?[ap]\.?m\b/gi, '')) && (looksName(core) || (core.split(/\s+/).length < 4 && native.known(core)));
    if (!isName) {
      const said = sentences.get(core);
      if (said) {
        state.machine = true;
        return native.all(said);
      }
      if (said === undefined && canRun()) {
        state.later = true;
        ask(`s:${core}`, onLater);
        return core;
      }
      if (said === undefined) state.later = true; // tried again another time
      return core; // readable English, not its sounds in another script
    }
    if (canRun()) {
      native.unknown(core).filter((w) => !words.has(w)).forEach((w) => {
        state.later = true;
        ask(`w:${w}`, onLater);
      });
    }
    return native.all(core);
  };

  const look = (text, onLater) => {
    const ready = cache.get(text);
    if (ready) return ready;
    const state = { later: false, machine: false, data: false };
    native.keepCodes(text);
    state.text = padded(text, whole(text, onLater, state));
    if (state.text !== text) state.text = native.digits(state.text); // an English sentence that waits stays whole
    if (!state.later) {
      if (cache.size > 5000) cache.clear();
      cache.set(text, state);
    }
    return state;
  };
  const isText = (text) => typeof text === 'string' && LETTER.test(text);
  const plain = (text) => (typeof text === 'string' && /\d/.test(text) ? native.digits(text) : text);

  return {
    text: (text, onLater) => (isText(text) ? look(text, onLater).text : plain(text)),
    /** true for names and typed text: anything that did not come whole from our own lists */
    isData: (text) => isText(text) && look(text).data,
    /** true when the machine translated it, so the original should be one tap away */
    byMachine: (text) => isText(text) && look(text).machine,
    stop: () => { stopped = true; },
    forget: () => {
      sentences.clear();
      words.clear();
      cache.clear();
    },
    lang,
  };
};

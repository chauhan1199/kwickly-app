/**
 * Names, addresses, shops and products in Hindi or Gujarati letters: "Keyur Patel" -> "केयूर पटेल",
 * "Sector 62, Noida" -> "सेक्टर 62, नोएडा". Nothing is translated here, only spelled.
 *
 * words.json holds the spelling of known words once, in Devanagari; Gujarati has the same letters in the same
 * order, so it is worked out from it. A word that is not in the list is spelled by its sound.
 * Amounts, dates and phone numbers get that script's digits. E-mails, links, UPI IDs, codes (ORD-2026-1001) and bank
 * references stay as they are: they have to be typed or compared exactly like that.
 *
 * The same file is used by the mobile app and the admin panel: keep both copies equal.
 */
const LETTERS = {
  a: 'ए', b: 'बी', c: 'सी', d: 'डी', e: 'ई', f: 'एफ', g: 'जी', h: 'एच', i: 'आई', j: 'जे', k: 'के', l: 'एल', m: 'एम',
  n: 'एन', o: 'ओ', p: 'पी', q: 'क्यू', r: 'आर', s: 'एस', t: 'टी', u: 'यू', v: 'वी', w: 'डब्ल्यू', x: 'एक्स', y: 'वाई', z: 'ज़ेड',
};
const CONSONANTS = {
  ksh: 'क्ष', chh: 'छ', kh: 'ख', gh: 'घ', ch: 'च', jh: 'झ', th: 'थ', dh: 'ध', ph: 'फ', bh: 'भ', sh: 'श', gn: 'ज्ञ', ck: 'क',
  k: 'क', g: 'ग', c: 'क', j: 'ज', t: 'त', d: 'द', n: 'न', p: 'प', f: 'फ़', b: 'ब', m: 'म', y: 'य', r: 'र', l: 'ल', v: 'व',
  w: 'व', s: 'स', h: 'ह', z: 'ज़', q: 'क', x: 'क्स',
};
// [at the start of a syllable, after a consonant]
const VOWELS = {
  aa: ['आ', 'ा'], ai: ['ऐ', 'ै'], au: ['औ', 'ौ'], ee: ['ई', 'ी'], ii: ['ई', 'ी'], oo: ['ऊ', 'ू'], ou: ['औ', 'ौ'], ei: ['ए', 'े'],
  a: ['अ', ''], e: ['ए', 'े'], i: ['इ', 'ि'], o: ['ओ', 'ो'], u: ['उ', 'ु'],
};
const LONG_END = { a: ['आ', 'ा'], i: ['ई', 'ी'], u: ['उ', 'ु'] };
const SIGN_TO_LETTER = { 'ा': 'आ', 'े': 'ए', 'ि': 'इ' };
// Endings with a spelling of their own; "~" joins to the letter before it (ramolIYA)
const ENDS = Object.entries({
  bhai: 'भाई', bahen: 'बहन', bhen: 'बेन', ben: 'बेन', kumari: 'कुमारी', kumar: 'कुमार', sinhji: 'सिंहजी', sinh: 'सिंह', singh: 'सिंह',
  chandra: 'चंद्र', endra: '~ेंद्र', indra: '~िंद्र', kant: 'कांत', nath: 'नाथ', lal: 'लाल', das: 'दास', bapu: 'बापू', wala: 'वाला',
  vala: 'वाला', walla: 'वाला', nagar: 'नगर', pura: 'पुरा', puri: 'पुरी', pur: 'पुर', bibi: 'बीबी', banu: 'बानू', devi: 'देवी',
  abad: '~ाबाद', garh: 'गढ़', gadh: 'गढ़', ani: '~ाणी', adiya: '~ाडिया', ariya: '~ारिया', aliya: '~ालिया', aniya: '~ाणिया', iya: '~िया',
  ia: '~िया', ata: '~ाता', ava: '~ावा', ara: '~ारा', ala: '~ाला', ada: '~ाडा', tion: 'शन', sion: 'शन', ment: 'मेंट', ji: 'जी',
});
const UNITS = {
  g: 'ग्राम', gm: 'ग्राम', gms: 'ग्राम', kg: 'किग्रा', kgs: 'किग्रा', mg: 'मिग्रा', l: 'ली', ltr: 'ली', ml: 'मिली', m: 'मी', cm: 'सेमी', mm: 'मिमी',
  km: 'किमी', ft: 'फ़ीट', w: 'वॉट', hr: 'घंटा', hrs: 'घंटे', min: 'मिनट', mins: 'मिनट', d: 'दिन', h: 'घंटे', s: 'से', x: '×', pcs: 'पीस', pc: 'पीस',
};
// Said letter by letter although they have a vowel
const SHORT = new Set('KYC OTP UPI IFSC NEFT RTGS IMPS CIBIL ICICI FSSAI GSTIN AIIMS SBIN USB GIDC AUDA'.split(' '));
// The map makers' licence asks for their name: always in their own letters
const BRAND = /^(openfreemap|openmaptiles|openstreetmap)$/i;

// Never changed: links, e-mails and UPI IDs, file names, #codes, CODES_WITH_LINES
const KEEP = /(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w.-]+|\b[\w-]+\.(?:pdf|xlsx?|csv|jpe?g|png|svg|com|in|org|net|io)\b\S*|#\w+|\b[A-Z0-9]+(?:_[A-Z0-9]+)+\b/g;
const CODE = /\b(?=[A-Za-z0-9/_-]*\d)(?=[A-Za-z0-9/_-]*[A-Za-z])[A-Za-z0-9]+(?:[-/_][A-Za-z0-9]+)*\b/;
const TOKEN = new RegExp(`${CODE.source}|[A-Za-z]+(?:['’][a-z]+)?`, 'g');
const DIGITS = new RegExp(`${CODE.source}|\\d+`, 'g');
const HOURS = { hi: ['रात', 'सुबह', 'दोपहर', 'शाम'], gu: ['રાત્રે', 'સવારે', 'બપોરે', 'સાંજે'] };
const ORDER = {
  hi: { '1st': 'पहला', '2nd': 'दूसरा', '3rd': 'तीसरा', '4th': 'चौथा', end: 'वाँ' },
  gu: { '1st': 'પહેલો', '2nd': 'બીજો', '3rd': 'ત્રીજો', '4th': 'ચોથો', end: 'મો' },
};
const PLACE = /^(near|nr|opp|opposite|behind|beside|above|below)\b\.? (.+)$/i;

const bySound = (word, whole = true, sayLastE = false) => {
  const w = word.replace(/([pfsz])\1/g, '$1');
  let out = '';
  let open = false; // a consonant is waiting for its vowel
  for (let i = 0; i < w.length;) {
    const c = [3, 2, 1].map((n) => w.slice(i, i + n)).find((x) => CONSONANTS[x]);
    if (c) {
      const next = w[i + c.length] ?? '';
      if (!open && out && ((c === 'n' && /[bcdfgjkpqstzx]/.test(next)) || (c === 'm' && /[bp]/.test(next)))) {
        out += 'ं';
        i += 1;
        continue;
      }
      if (open) out += '्';
      out += c === 'c' && /[eiy]/.test(next) ? 'स' : CONSONANTS[c];
      open = true;
      i += c.length;
      continue;
    }
    const two = w.slice(i, i + 2);
    const v = VOWELS[two] ? two : w[i];
    if (!VOWELS[v]) { i += 1; continue; }
    // "house", "office": the last e is not said
    if (v === 'e' && whole && !sayLastE && open && w.length > 3 && i === w.length - 1) break;
    const last = whole && w.length > 2 && i + v.length === w.length;
    out += (last && LONG_END[v] ? LONG_END[v] : VOWELS[v])[open ? 1 : 0];
    open = false;
    i += v.length;
  }
  return out;
};

export const createNative = (words, lang) => {
  const known = new Map(Object.entries(words.all));
  if (lang === 'gu') Object.entries(words.gu).forEach(([k, v]) => known.set(k, v));
  const typed = new Map(Object.entries(words.typed)); // "nahi", "chahiye": Hindi and Gujarati typed in English letters
  const done = new Map();
  const codes = new Set(); // "Use code WELCOME": has to be typed exactly like that

  const toScript = (s) => (lang === 'hi' ? s : s
    .replace(/ज़/g, 'झ')
    .replace(/़/g, '')
    .replace(/ँ/g, 'ं')
    .replace(/[\u0900-\u0963]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x180)));

  const spell = (w, depth = 0) => {
    const own = known.get(w);
    if (own) return own;
    if (depth > 2) return bySound(w);
    for (const [end, to] of ENDS) {
      if (w.length < end.length + 2 || !w.endsWith(end)) continue;
      const head = w.slice(0, -end.length);
      if (to[0] !== '~') return spell(head, depth + 1) + to;
      const start = bySound(head, false);
      return /[aeiou]$/.test(head) ? start + (SIGN_TO_LETTER[to[1]] ?? to[1]) + to.slice(2) : start + to.slice(1);
    }
    for (let i = 4; i <= w.length - 4; i += 1) { // greenVALLEY
      if (known.has(w.slice(0, i)) && known.has(w.slice(i))) return known.get(w.slice(0, i)) + known.get(w.slice(i));
    }
    return bySound(w);
  };

  const covered = (w, depth = 0) => known.has(w)
    || (depth < 3 && ENDS.some(([e, to]) => to[0] !== '~' && w.length >= e.length + 2 && w.endsWith(e) && covered(w.slice(0, -e.length), depth + 1)));
  const letters = (w) => [...w.toLowerCase()].map((c) => (lang === 'gu' && c === 'u' ? 'यु' : LETTERS[c])).join('');
  const isShort = (w) => w.length === 1 || (w === w.toUpperCase() && (w.length <= 3 || !/[AEIOU]/.test(w) || SHORT.has(w)));

  const word = (w) => {
    if (BRAND.test(w) || codes.has(w)) return w;
    const kept = done.get(w);
    if (kept) return kept;
    const low = w.toLowerCase();
    let out;
    const joined = known.has(low) ? null : /^([A-Z][a-z]{2,}|[A-Z]{2,})([A-Z][a-z]{2,})$/.exec(w); // FreshMart
    if (joined) return word(joined[1]) + word(joined[2]);
    if (known.has(low)) out = known.get(low).replace(/_/g, ' ');
    else if (isShort(w)) out = letters(w);
    else if (/^[A-Z]{2,}s$/.test(w)) out = letters(w.slice(0, -1));
    else out = spell(low);
    if (lang === 'gu') { // કેન્સર and સ્ટેન્ડ, not કૈંસર and સ્ટેંડ
      if (!/ai/.test(low)) out = out.replace(/ै/g, 'े').replace(/ऐ/g, 'ए');
      out = out.replace(/([ेॅि])ं(?=[टस])|([ेॅ])ं(?=ड)/g, (_, a, b) => `${a ?? b}न्`);
    }
    out = toScript(out);
    done.set(w, out);
    return out;
  };

  /** "175ml" is a number and a unit, "B-204" and "45/A" a letter and a number; every other code stays as it is. */
  const mixed = (w) => {
    const m = /^(\d+)([A-Za-z]+)$/.exec(w);
    const unit = m && UNITS[m[2] === m[2].toUpperCase() && m[2].length === 1 && m[2] !== 'L' && m[2] !== 'W' ? '' : m[2].toLowerCase()];
    if (unit) return `${m[1]} ${toScript(lang === 'gu' ? unit.replace(/^घंट.$/, 'कलाक').replace('मिनट', 'मिनिट') : unit)}`;
    if (m && m[1].length < 3 && /^[A-Z]$/.test(m[2])) return m[1] + word(m[2]); // 6A
    if (/^\d+(st|nd|rd|th)$/i.test(w)) return ORDER[lang][w.toLowerCase()] ?? w.replace(/\D+/, ORDER[lang].end); // 2nd Floor
    const plot = /^(\d+)([-/])([A-Z])$/.exec(w); // 45/A
    if (plot && plot[1].length < 5) return plot[1] + plot[2] + word(plot[3]);
    const flat = /^([A-Z])([-/]?)(\d+)$/.exec(w);
    if (flat && (flat[2] ? flat[3].length < 5 : flat[3].length < 3)) return word(flat[1]) + flat[2] + flat[3];
    return w;
  };

  /** "05:03 pm" -> "शाम 05:03" */
  const times = (s) => s.replace(/\b(\d{1,2})(:\d{2}(?::\d{2})?)? ?([ap])\.?m\b\.?/gi, (_, h, m, half) => {
    const hour = (Number(h) % 12) + (/p/i.test(half) ? 12 : 0);
    return `${HOURS[lang][hour < 4 || hour >= 20 ? 0 : hour < 12 ? 1 : hour < 16 ? 2 : 3]} ${h}${m ?? ''}`;
  });

  // "Near Shiv Temple" -> "शिव मंदिर के पास"
  const place = (s) => s.replace(/\bPack of (\d+)/gi, '$1 packof').split(',').map((part) => {
    const at = /^\s*/.exec(part)[0];
    const m = PLACE.exec(part.slice(at.length));
    return m ? `${at}${m[2]} ${m[1].toLowerCase()}` : part;
  }).join(',');

  const outside = (s, change) => {
    let out = '';
    let at = 0;
    for (const m of s.matchAll(KEEP)) {
      out += change(s.slice(at, m.index)) + m[0];
      at = m.index + m[0].length;
    }
    return out + change(s.slice(at));
  };
  const change = (s, one) => outside(place(s), (part) => times(part).replace(/(\dh \d+)m\b/g, '$1min').replace(/(\d) ([mhgl])\b(?!['’])/g, '$1$2').replace(/ & /g, ' and ').replace(/\b(Pvt|Ltd|Govt|Co|Dr|Mr|Mrs|Ms|No)\./g, '$1')
    .replace(TOKEN, (w) => (/\d/.test(w) ? mixed(w) : one(w.replace(/['’]s$/, '')))));

  // Runs of 11 digits and more are bank references (UTR): people compare them with their bank's message
  const zero = lang === 'hi' ? 0x966 : 0xae6;
  const digits = (s) => outside(s, (part) => part.replace(DIGITS, (w) => (
    /[A-Za-z]/.test(w) || w.length > 10 ? w : w.replace(/\d/g, (d) => String.fromCharCode(zero + Number(d))))));

  return {
    times,
    digits,
    /** every name and word that is still in English letters */
    all: (s) => (/[A-Za-z]/.test(s) ? change(s, word) : s),
    /** a sentence of Hindi or Gujarati typed in English letters: "pani nahi aa raha hai" */
    typed: (s) => change(s, (w) => {
      const low = w.toLowerCase();
      if (typed.has(low)) return toScript(typed.get(low));
      return known.has(low) || w !== low ? word(w) : toScript(bySound(low, true, true));
    }),
    isTyped: (s) => {
      const list = s.toLowerCase().match(/[a-z]+/g) ?? [];
      const own = list.filter((w) => typed.has(w) && !/^(to|the|me|do|h|main|mate|ha|han|par|pan|mere|thai|su|ji|band)$/.test(w)).length;
      return own > 1 ? own * 4 >= list.length : own === 1 && list.length < 5;
    },
    /** the first letter of a name, for the round picture of a person */
    initial: (s) => {
      const first = toScript(spell(s.trim().split(/[^A-Za-z]/)[0].toLowerCase()))[0];
      return first ?? s;
    },
    letter: (s) => toScript([...s.toLowerCase()].map((c) => (c === 'c' ? 'च' : CONSONANTS[c]) ?? VOWELS[c]?.[0] ?? c).join('')),
    known: (s) => (s.match(/[A-Za-z]{2,}/g) ?? []).every((w) => isShort(w) || BRAND.test(w) || covered(w.toLowerCase())),
    /** words that can only be spelled by their sound: the translator spells these better */
    unknown: (s) => {
      const out = [];
      outside(s, (part) => {
        for (const w of part.match(TOKEN) ?? []) if (/^[A-Za-z]{3,}$/.test(w) && !isShort(w) && !BRAND.test(w) && !covered(w.toLowerCase())) out.push(w.toLowerCase());
        return part;
      });
      return out;
    },
    /** codes and addresses that a translation must still have */
    codes: (s) => [...(s.match(KEEP) ?? []), ...(s.match(/[A-Z]{4,}/g) ?? []).filter((w) => codes.has(w)), ...(s.replace(KEEP, ' ').match(new RegExp(CODE.source, 'g')) ?? []).filter((w) => mixed(w) === w)],
    /** remembers the promo codes named in this text */
    keepCodes: (s) => {
      for (const m of s.matchAll(/\b(?:(?:code|promo)\b[ :(]*|discount \()([A-Z]{4,})\b/gi)) if (m[1] === m[1].toUpperCase()) codes.add(m[1]);
    },
    learn: (w, spelled) => {
      known.set(w, spelled);
      done.clear();
    },
  };
};

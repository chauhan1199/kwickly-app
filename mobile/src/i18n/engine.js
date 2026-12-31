/**
 * Finds the Hindi / Gujarati text for an English one. The screens stay written in English; the lists hi.json and
 * gu.json hold the translations, so nothing is sent to any translation service.
 *
 *   "Cancel"                     an exact text
 *   "{0} services available"     {0}, {1}... stand for a value (a number, an amount, a name)
 *
 * The same file is used by the mobile app and the admin panel: keep both copies equal.
 */
const MONTHS = {
  hi: 'Jan:जन॰,Feb:फ़र॰,Mar:मार्च,Apr:अप्रैल,May:मई,Jun:जून,Jul:जुलाई,Aug:अग॰,Sep:सित॰,Sept:सित॰,Oct:अक्टू॰,Nov:नव॰,Dec:दिस॰,January:जनवरी,February:फ़रवरी,March:मार्च,April:अप्रैल,June:जून,July:जुलाई,August:अगस्त,September:सितंबर,October:अक्टूबर,November:नवंबर,December:दिसंबर,Mon:सोम,Tue:मंगल,Wed:बुध,Thu:गुरु,Fri:शुक्र,Sat:शनि,Sun:रवि,Monday:सोमवार,Tuesday:मंगलवार,Wednesday:बुधवार,Thursday:गुरुवार,Friday:शुक्रवार,Saturday:शनिवार,Sunday:रविवार,Today:आज,Tomorrow:कल,Yesterday:कल',
  gu: 'Jan:જાન્યુ,Feb:ફેબ્રુ,Mar:માર્ચ,Apr:એપ્રિલ,May:મે,Jun:જૂન,Jul:જુલાઈ,Aug:ઑગ,Sep:સપ્ટે,Sept:સપ્ટે,Oct:ઑક્ટો,Nov:નવે,Dec:ડિસે,January:જાન્યુઆરી,February:ફેબ્રુઆરી,March:માર્ચ,April:એપ્રિલ,June:જૂન,July:જુલાઈ,August:ઑગસ્ટ,September:સપ્ટેમ્બર,October:ઑક્ટોબર,November:નવેમ્બર,December:ડિસેમ્બર,Mon:સોમ,Tue:મંગળ,Wed:બુધ,Thu:ગુરુ,Fri:શુક્ર,Sat:શનિ,Sun:રવિ,Monday:સોમવાર,Tuesday:મંગળવાર,Wednesday:બુધવાર,Thursday:ગુરુવાર,Friday:શુક્રવાર,Saturday:શનિવાર,Sunday:રવિવાર,Today:આજે,Tomorrow:આવતીકાલે,Yesterday:ગઈકાલે',
};

const LETTER = /[A-Za-z]/;
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A short pattern such as "by {0}" may only take a number, a code or a name, never a whole sentence
const isName = (v) => /^(?:[A-Z0-9₹#+(~]|(?=[a-z]*\d))[\w.'()&/₹,:#+\-@~]*( [A-Z0-9(&/₹~-][\w.'()&/₹,:~-]*| (and|of|for|min|hr|km|m|am|pm)){0,8}$/.test(v);

const buildPattern = (from, to) => {
  const order = [];
  const pieces = from.split(/\{\d+\}/);
  const re = from.split(/(\{\d+\})/).map((part) => {
    const m = /^\{(\d+)\}$/.exec(part);
    if (!m) return escapeRe(part);
    order.push(Number(m[1]));
    return '(.+?)';
  }).join('');
  return {
    re: new RegExp(`^${re}$`),
    to,
    order,
    hint: pieces.reduce((a, b) => (b.length > a.length ? b : a), ''),
    letters: pieces.join('').replace(/[^A-Za-z]/g, '').length,
  };
};

export const createTranslator = (lang, words) => {
  const exact = new Map(Object.entries(words));
  const folded = new Map(); // "ON THE WAY" and "On the way" share one entry
  const patterns = [];
  exact.forEach((to, from) => {
    if (/\{\d+\}/.test(from)) patterns.push(buildPattern(from, to));
    folded.set(from.toLowerCase(), to);
  });
  patterns.sort((a, b) => b.letters - a.letters); // the most telling one first
  const months = Object.fromEntries(MONTHS[lang].split(',').map((x) => x.split(':')));
  const cache = new Map();

  const dateText = (s) => {
    const found = s.match(/[A-Za-z]+/g);
    if (!found || !found.some((w) => months[w]) || !found.every((w) => months[w] || /^(am|pm|at)$/i.test(w))) return null;
    return s.replace(/[A-Za-z]+/g, (w) => months[w] ?? (/^at$/i.test(w) ? '·' : w));
  };

  const parts = (s, sep, depth) => {
    const list = s.split(sep);
    const out = list.map((x) => (LETTER.test(x) ? find(x, depth + 1) : null));
    return out.some((x) => x !== null) ? list.map((x, i) => out[i] ?? x).join(sep) : null;
  };

  const look = (s, depth) => {
    const known = exact.get(s) ?? folded.get(s.toLowerCase()) ?? dateText(s);
    if (known !== null && known !== undefined) return known;

    // "26 services available" -> "{0} services available"
    const numbers = [];
    const shape = s.replace(NUMBER, (n) => `{${numbers.push(n) - 1}}`);
    const counted = numbers.length ? exact.get(shape) ?? folded.get(shape.toLowerCase()) : undefined;
    if (counted !== undefined) return counted.replace(/\{(\d+)\}/g, (_, i) => numbers[i]);
    if (depth > 3) return null;

    for (const p of patterns) {
      const m = s.includes(p.hint) ? p.re.exec(s) : null;
      if (!m) continue;
      const values = [];
      const fits = p.order.every((n, i) => {
        const raw = m[i + 1];
        const own = LETTER.test(raw) ? find(raw, depth + 1) : null;
        values[n] = own ?? raw;
        if (!LETTER.test(raw)) return true;
        return p.letters >= 12 || (p.letters >= 2 && (own !== null || isName(raw)));
      });
      if (fits) return p.to.replace(/\{(\d+)\}/g, (_, n) => values[n] ?? '');
    }

    for (const sep of [' · ', ' • ', ' — ', ' | ', ' - ', ' – ']) if (s.includes(sep)) return parts(s, sep, depth);

    // "🟢 Round 1 (Immediate)": the sign in front goes first, so a bracket or full stop at the end stays
    const front = /^[^A-Za-z\d(₹]+/.exec(s);
    if (front) {
      const own = find(s.slice(front[0].length), depth + 1);
      if (own !== null) return front[0] + own;
    }
    // "Create Account →", "✓ KYC", "Shop Name *", "“Plumber”": the words without the signs around them
    const edge = /^([^A-Za-z\d]*)(.*?)([^A-Za-z\d]*)$/s.exec(s);
    if (edge && edge[2] !== s && LETTER.test(edge[2])) {
      const own = find(edge[2], depth + 1);
      if (own !== null) return edge[1] + own + edge[3];
    }
    const colon = s.indexOf(': ');
    if (colon > 0) {
      const head = find(s.slice(0, colon), depth + 1);
      const rest = s.slice(colon + 2);
      if (head !== null) return `${head}: ${(LETTER.test(rest) && find(rest, depth + 1)) || rest}`;
    }
    const count = /^(.+?) (\(\d[\d,]*\))$/.exec(s);
    if (count) {
      const own = find(count[1], depth + 1);
      if (own !== null) return `${own} ${count[2]}`;
    }
    // "26 Services", "4.9 ★"
    const amount = /^(\d[\d,.]*\+?) (.+)$/.exec(s);
    if (amount) {
      const own = find(amount[2], depth + 1);
      if (own !== null) return `${amount[1]} ${own}`;
    }
    // "Tap Repair, Pipe Leakage": only when every part is known, so an address is never half translated
    if (s.includes(', ')) {
      const out = s.split(', ').map((x) => find(x, depth + 1));
      if (out.every((x) => x !== null)) return out.join(', ');
    }
    // "Your order is ready. Please collect it.": known sentences one after the other
    const lines = s.match(/[^.!?]+[.!?]+(?=\s|$)/g);
    if (lines && lines.length > 1 && squash(lines.join('')) === s) {
      const out = lines.map((x) => find(squash(x), depth + 1));
      if (out.every((x) => x !== null)) return out.join(' ');
    }
    return null;
  };

  function find(s, depth = 0) {
    if (cache.has(s)) return cache.get(s);
    const out = s.length > 1200 ? null : look(s, depth);
    if (cache.size > 5000) cache.clear();
    cache.set(s, out);
    return out;
  }

  /** The text in this language, or null when the lists do not have it. */
  return (s) => find(squash(s));
};

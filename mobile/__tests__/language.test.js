import fs from 'fs';
import path from 'path';
import { createTranslator } from '../src/i18n/engine';
import { createNative } from '../src/i18n/native';
import { createShown, westernDigits } from '../src/i18n/shown';
import names from '../src/i18n/words.json';
import { receiptPage, receiptWords } from '../src/utils/receiptPage';
import { formatMinutes, formatDate, countOf } from '../src/utils/helpers';
import { setPendingBooking, takePendingBooking } from '../src/utils/pendingBooking';
import hi from '../src/i18n/hi.json';
import gu from '../src/i18n/gu.json';

const words = {
  Cancel: 'रद्द करें',
  Plumber: 'प्लंबर',
  'On the way': 'रास्ते में',
  'Order is ready.': 'ऑर्डर तैयार है।',
  'Please collect it.': 'कृपया ले जाएं।',
  '{0} services available': '{0} सर्विस उपलब्ध',
  'by {0}': '{0} द्वारा',
  '{0} has arrived for {1}': '{1} के लिए {0} आ गए हैं',
};

describe('translator', () => {
  const t = createTranslator('hi', words);

  test('finds a text, whatever its capitals and the signs around it', () => {
    expect(t('Cancel')).toBe('रद्द करें');
    expect(t('ON THE WAY')).toBe('रास्ते में');
    expect(t('✓ Cancel *')).toBe('✓ रद्द करें *');
    expect(t('  Cancel ')).toBe('रद्द करें');
  });

  test('puts values where the language needs them', () => {
    expect(t('26 services available')).toBe('26 सर्विस उपलब्ध');
    expect(t('Ramesh has arrived for Plumber')).toBe('प्लंबर के लिए Ramesh आ गए हैं');
  });

  test('translates the parts of a joined line, dates and following sentences', () => {
    expect(t('Plumber · 31 Dec 2026')).toBe('प्लंबर · 31 दिस॰ 2026');
    expect(t('Order is ready. Please collect it.')).toBe('ऑर्डर तैयार है। कृपया ले जाएं।');
  });

  test('says so when a text is not in the lists', () => {
    expect(t('Some typed sentence')).toBeNull();
    expect(t('by the time we came')).toBeNull();
  });
});

describe('Hindi and Gujarati lists', () => {
  const holders = (s) => (s.match(/\{\d+\}/g) || []).sort().join();

  test('hold the same texts, and every value has its place in both', () => {
    expect(Object.keys(hi).length).toBeGreaterThan(2000);
    expect(Object.keys(gu)).toEqual(Object.keys(hi));
    const wrong = Object.keys(hi).filter((k) => holders(hi[k]) !== holders(k) || holders(gu[k]) !== holders(k));
    expect(wrong).toEqual([]);
  });

  test('do not mix the two scripts', () => {
    expect(Object.values(hi).filter((v) => /[\u0A80-\u0AFF]/.test(v))).toEqual([]);
    expect(Object.values(gu).filter((v) => /[\u0900-\u0963\u0966-\u097F]/.test(v))).toEqual([]);
  });

  test('the app and the admin panel use the same files', () => {
    const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8').replace(/\r\n/g, '\n');
    ['engine.js', 'native.js', 'shown.js', 'words.json'].forEach((file) => {
      expect(read(`../../admin/src/i18n/${file}`)).toBe(read(`../src/i18n/${file}`));
    });
  });
});

describe('names, addresses and typed text', () => {
  const LISTS = { hi, gu };
  const build = (lang, run = null, more = {}) =>
    createShown({ lang, find: createTranslator(lang, LISTS[lang]), native: createNative(names, lang), run, ...more });
  const hindi = build('hi');
  const gujarati = build('gu');
  const settle = () => new Promise((done) => { setTimeout(done, 60); });

  test('are written in the script of the language', () => {
    expect(hindi.text('Rajesh Kumar')).toBe('राजेश कुमार');
    expect(gujarati.text('Rajesh Kumar')).toBe('રાજેશ કુમાર');
    expect(hindi.text('B-204, Rosewood Heights, Sector 62, Noida 201301')).toBe('बी-२०४, रोज़वुड हाइट्स, सेक्टर ६२, नोएडा २०१३०१');
    expect(gujarati.text('Near Shiv Temple, Satellite, Ahmedabad')).toBe('શિવ મંદિર પાસે, સેટેલાઇટ, અમદાવાદ');
    expect(hindi.text('Amul Taaza Milk 1L × 2')).toBe('अमूल ताज़ा मिल्क १ ली × २');
    expect(hindi.text('Rajesh Kumar is on the way')).toBe('राजेश कुमार रास्ते में हैं');
    expect(hindi.text('31 Dec, 12:34 pm')).toBe('३१ दिस॰, दोपहर १२:३४');
  });

  test('Hindi typed in English letters is only written in the script', () => {
    expect(hindi.text('pani nahi aa raha hai')).toBe('पानी नहीं आ रहा है');
  });

  test('amounts, dates, phone numbers and the name of the app are in the script too', () => {
    expect(hindi.text('₹1,250.50')).toBe('₹१,२५०.५०');
    expect(gujarati.text('₹1,250.50')).toBe('₹૧,૨૫૦.૫૦');
    expect(gujarati.text('+91 9876543210')).toBe('+૯૧ ૯૮૭૬૫૪૩૨૧૦');
    expect(hindi.text('Kwickly')).toBe('क्विकली');
    expect(hindi.text('100 m')).toBe('१०० मी');
    expect(hindi.text('25s')).toBe('२५ से');
    expect(build('hi', async () => []).text('9 AM – 10 PM')).toBe('सुबह ९ – रात १०');
    expect(build('gu', async () => []).text('Hi, Rajesh Kumar!')).toBe('નમસ્તે, રાજેશ કુમાર!');
    expect(westernDigits(gujarati.text('+91 9876543210'))).toBe('+91 9876543210');
  });

  test('codes, e-mails, UPI IDs, links and bank references are never changed', () => {
    ['ORD-2026-1001', 'support@kwickly.com', 'rajesh@upi', 'https://kwickly.in/r/AB12', 'HDFC0001234', '412345678901', '#FACADE', 'TXN_REF_9'].forEach((value) => {
      expect(hindi.text(value)).toBe(value);
      expect(gujarati.text(value)).toBe(value);
    });
    expect(hindi.text('Use code WELCOME today')).toContain('WELCOME');
    expect(gujarati.text('Discount (SAVE)')).toBe('છૂટ (SAVE)');
    expect(hindi.text(undefined)).toBeUndefined();
  });

  test('a typed sentence shows in English first and changes by itself when it is translated', async () => {
    const run = jest.fn(async (texts) => texts.map(() => 'मैं 10 मिनट में पहुँचूँगा'));
    const onKeep = jest.fn();
    const onLater = jest.fn();
    const t = build('hi', run, { onKeep });
    expect(t.text('I will reach in 10 minutes', onLater)).toBe('I will reach in 10 minutes');
    await settle();
    expect(onLater).toHaveBeenCalledTimes(1);
    expect(t.text('I will reach in 10 minutes')).toBe('मैं १० मिनट में पहुँचूँगा');
    expect(t.byMachine('I will reach in 10 minutes')).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    // kept for the next start: no translator needed
    const again = build('hi', null, { kept: onKeep.mock.calls[0][0] });
    expect(again.text('I will reach in 10 minutes')).toBe('मैं १० मिनट में पहुँचूँगा');
  });

  test('a translation with another number or a lost code is not used', async () => {
    const t = build('hi', async (texts) => texts.map(() => 'मैं 50 रुपये दूँगा'));
    t.text('I will pay 500 rupees');
    t.text('Please check order ORD-2026-1001');
    await settle();
    expect(t.text('I will pay 500 rupees')).toBe('I will pay 500 rupees');
    expect(t.text('Please check order ORD-2026-1001')).toContain('ORD-2026-1001');
    expect(t.byMachine('I will pay 500 rupees')).toBe(false);
  });

  test('without a working translator a typed sentence stays readable English, and nothing breaks', async () => {
    const run = jest.fn(async () => { throw new Error('offline'); });
    const t = build('gu', run);
    const redraw = () => t.text('Please come to the market', redraw);
    redraw();
    await settle();
    await settle();
    expect(run).toHaveBeenCalledTimes(2);
    expect(t.text('Please come to the market')).toBe('Please come to the market');
  });
});

test('the terms, line by line, come from our own list', () => {
  const t = createShown({ lang: 'gu', find: createTranslator('gu', gu), native: createNative(names, 'gu'), run: null });
  const out = t.text('25 notes\n1. INFORMATION WE COLLECT\n• To improve application performance, usability, and customer support.').split('\n');
  expect(out[1]).toMatch(/અમે કઈ માહિતી લઈએ છીએ/);
  expect(out[2]).toMatch(/ઝડપ/);
});

describe('receipt in the chosen language', () => {
  const shown = createShown({ lang: 'gu', find: createTranslator('gu', gu), native: createNative(names, 'gu') });
  const receipt = {
    title: 'PAYMENT RECEIPT', statusLabel: 'PAID', statusTone: 'ok', headline: 'Plumbing - Tap repair', receiptNo: 'KW-JOB-AB12CD34', date: '2026-12-31T06:00:00Z',
    parties: [{ label: 'CUSTOMER', name: 'Rajesh </script> Kumar', lines: ['rajesh@upi', ''] }],
    details: [['Reference', '412345678901'], ['Notes', null]],
    charges: [['Service charge', 'Rs. 450.00 for the visit', 450]], totalLabel: 'Amount paid', totalAmount: 1473.6,
  };
  const words = receiptWords(receipt, shown.text, () => '31 Dec 2026');

  test('has translated words, and the numbers people compare as they are', () => {
    expect(words.totalLabel).toBe('ચૂકવેલી રકમ');
    expect(words.total).toBe('₹૧,૪૭૩.૬૦');
    expect(words.words.number).toBe('રસીદ નંબર: KW-JOB-AB12CD34');
    expect(words.parties[0].lines).toEqual(['rajesh@upi']);
    expect(words.details).toEqual([['રેફરન્સ', '412345678901']]);
    expect(words.statusTone).toBe('ok');
  });

  test('a name cannot end the script of the page', () => {
    expect(receiptPage({ ...words, title: 'A</script><script>bad()' }).match(/<\/script>/g)).toHaveLength(1);
  });
});

test('long times, dates and counts are easy to read', () => {
  expect(formatMinutes(1522)).toBe('25 hr 22 min');
  expect(formatMinutes(45)).toBe('45 min');
  expect(formatDate('2026-12-31T06:00:00Z')).toBe('31 Dec 2026');
  expect(countOf(1, 'item')).toBe('1 item');
  expect(countOf(3, 'item')).toBe('3 items');
});

test('a service picked before signing in is handed over once', () => {
  setPendingBooking({ subcategory: 'Tap Repair' });
  expect(takePendingBooking()).toEqual({ subcategory: 'Tap Repair' });
  expect(takePendingBooking()).toBeNull();
});

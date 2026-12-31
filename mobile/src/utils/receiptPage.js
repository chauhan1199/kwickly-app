/**
 * Draws a receipt on one A4 page inside a hidden WebView and gives it back as a PDF (base64). The server's own PDF
 * can only hold English letters; a WebView joins Hindi and Gujarati letters correctly. Same layout as
 * backend/src/helpers/receiptPdf.helper.js. All words arrive translated.
 */
import { KWICKLY_LOGO_BASE64 } from '../assets/logoBase64';

const draw = `
var W = 595, H = 842, M = 48, S = 2.5;
function send(d) { window.ReactNativeWebView.postMessage(JSON.stringify(d)); }
window.onerror = function (m) { send({ error: String(m) }); };
function pdfOf(canvas) {
  var img = atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]);
  var page = 'q ' + W + ' 0 0 ' + H + ' 0 0 cm /Im1 Do Q';
  var objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>',
    '<< /Length ' + page.length + ' >>\\nstream\\n' + page + '\\nendstream',
    '<< /Type /XObject /Subtype /Image /Width ' + canvas.width + ' /Height ' + canvas.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + img.length + ' >>\\nstream\\n' + img + '\\nendstream'
  ];
  var out = '%PDF-1.4\\n', at = [];
  objects.forEach(function (o, i) { at.push(out.length); out += (i + 1) + ' 0 obj\\n' + o + '\\nendobj\\n'; });
  var xref = out.length;
  out += 'xref\\n0 6\\n0000000000 65535 f \\n' + at.map(function (n) { return String(n).padStart(10, '0') + ' 00000 n \\n'; }).join('');
  return btoa(out + 'trailer\\n<< /Size 6 /Root 1 0 R >>\\nstartxref\\n' + xref + '\\n%%EOF\\n');
}
function paint(r, logo) {
  var canvas = document.createElement('canvas');
  canvas.width = Math.round(W * S); canvas.height = Math.round(H * S);
  var c = canvas.getContext('2d');
  c.scale(S, S);
  function rect(x, y, w, h, color) { c.fillStyle = color; c.fillRect(x, y, w, h); }
  function line(y) { rect(M, y, W - 2 * M, 1, '#E2E8F0'); }
  function text(str, x, y, o) {
    o = o || {};
    c.font = (o.bold ? '700 ' : '400 ') + (o.size || 10) + 'px Roboto, "Noto Sans Devanagari", "Noto Sans Gujarati", system-ui, sans-serif';
    c.fillStyle = o.color || '#1E293B'; c.textAlign = o.align || 'left';
    var s = String(str == null ? '' : str), max = o.max || W - 2 * M;
    if (c.measureText(s).width > max) {
      var letters = window.Intl && Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(s), function (g) { return g.segment; }) : Array.from(s);
      while (letters.length && c.measureText(letters.join('') + '…').width > max) letters.pop();
      s = letters.join('') + '…';
    }
    c.fillText(s, x, y);
  }
  rect(0, 0, W + 1, H + 1, '#FFFFFF');
  rect(0, 0, W + 1, 120, '#6C47FF');
  var lw = Math.round(62 * logo.width / logo.height);
  rect(M - 8, 22, lw + 16, 76, '#FFFFFF');
  c.drawImage(logo, M, 29, lw, 62);
  text(r.words.brand, M + lw + 22, 58, { size: 26, bold: true, color: '#FFFFFF' });
  text(r.words.tagline, M + lw + 22, 76, { size: 10, color: '#E0D7FF', max: 200 });
  text(r.title, W - M, 52, { size: 15, bold: true, color: '#FFFFFF', align: 'right', max: 210 });
  text(r.words.number, W - M, 70, { size: 9.5, color: '#E0D7FF', align: 'right', max: 210 });
  text(r.words.date, W - M, 85, { size: 9.5, color: '#E0D7FF', align: 'right', max: 210 });
  var tone = { ok: ['#D1FAE5', '#047857'], bad: ['#FEE2E2', '#B91C1C'] }[r.statusTone] || ['#FEF3C7', '#B45309'];
  c.font = '700 10px Roboto, system-ui, sans-serif';
  var pill = Math.max(86, c.measureText(r.statusLabel).width + 28);
  rect(M, 144, pill, 22, tone[0]);
  text(r.statusLabel, M + pill / 2, 159, { bold: true, color: tone[1], align: 'center' });
  text(r.headline, W - M, 160, { size: 13, bold: true, align: 'right', max: 330 });
  var y = 208;
  r.parties.forEach(function (p, i) {
    var x = [M, W / 2 + 10][i];
    text(p.label, x, y, { size: 8.5, bold: true, color: '#64748B', max: 235 });
    text(p.name, x, y + 17, { size: 12, bold: true, max: 235 });
    p.lines.forEach(function (l, j) { text(l, x, y + 33 + j * 15, { size: 9.5, color: '#475569', max: 235 }); });
  });
  line(272);
  y = 294;
  r.details.forEach(function (d) {
    text(d[0], M, y, { color: '#64748B', max: 125 });
    text(d[1], M + 130, y, { bold: true, max: W - 2 * M - 130 });
    y += 20;
  });
  y += 8;
  rect(M, y, W - 2 * M, 24, '#F1F5F9');
  text(r.words.description, M + 12, y + 16, { size: 9, bold: true, color: '#475569' });
  text(r.words.amount, W - M - 12, y + 16, { size: 9, bold: true, color: '#475569', align: 'right' });
  y += 46;
  r.charges.forEach(function (row) {
    text(row[0], M + 12, y, { size: 11, bold: true, max: 350 });
    text(row[1], M + 12, y + 14, { size: 8.5, color: '#64748B', max: 350 });
    text(row[2], W - M - 12, y + 5, { size: 11, align: 'right' });
    line(y + 24);
    y += 42;
  });
  rect(M, y, W - 2 * M, 34, '#6C47FF');
  text(r.totalLabel, M + 12, y + 22, { size: 12, bold: true, color: '#FFFFFF', max: 300 });
  text(r.total, W - M - 12, y + 22, { size: 14, bold: true, color: '#FFFFFF', align: 'right' });
  if (r.note) text(r.note, M, y + 54, { size: 9.5, color: '#475569' });
  line(750);
  text(r.words.thanks, W / 2, 768, { size: 10.5, bold: true, color: '#6C47FF', align: 'center' });
  text(r.words.computer, W / 2, 785, { size: 8.5, color: '#64748B', align: 'center' });
  text(r.words.made, W / 2, 799, { size: 8, color: '#94A3B8', align: 'center' });
  return canvas;
}
var logo = new Image();
logo.onload = function () { document.fonts.ready.then(function () { send({ pdfBase64: pdfOf(paint(RECEIPT, logo)) }); }); };
logo.onerror = function () { send({ error: 'logo' }); };
logo.src = LOGO;
`;

// Inside a <script>: "</script>" in a name must not end it
const inScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export const receiptPage = (receipt) => `<!doctype html><html><head><meta charset="utf-8"></head><body><script>
var RECEIPT = ${inScript(receipt)}, LOGO = ${inScript(KWICKLY_LOGO_BASE64)};
${draw}</script></body></html>`;

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The receipt the server describes, with every word passed through `say` (the translator). */
export const receiptWords = (r, say, dateText) => {
  const t = (text) => say(String(text ?? '').replace(/Rs\. ?/g, '₹'));
  return {
    title: t(r.title),
    statusLabel: t(r.statusLabel),
    statusTone: r.statusTone,
    headline: t(r.headline),
    parties: (r.parties || []).slice(0, 2).map((p) => ({ label: t(p.label), name: t(p.name || '-'), lines: (p.lines || []).filter(Boolean).slice(0, 2).map(t) })),
    details: (r.details || []).filter((d) => d && d[1]).map(([k, v]) => [t(k), t(v)]),
    charges: (r.charges || []).map(([label, sub, amount]) => [t(label), t(sub), t(rupees(amount))]),
    totalLabel: t(r.totalLabel),
    total: t(rupees(r.totalAmount)),
    note: r.note ? t(r.note) : '',
    words: {
      brand: t('Kwickly'),
      tagline: t('Local services & shops, delivered quickly'),
      number: `${t('Receipt No')}: ${r.receiptNo}`,
      date: `${t('Date')}: ${t(dateText(r.date))}`,
      description: t('DESCRIPTION'),
      amount: t('AMOUNT'),
      thanks: t('Thank you for choosing Kwickly.'),
      computer: t('This is a computer-generated receipt and does not require a signature.'),
      made: t(`Generated on ${dateText(new Date())}`),
    },
  };
};

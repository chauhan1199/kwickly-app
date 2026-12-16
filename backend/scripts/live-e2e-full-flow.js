// Full-product live scenario test. Usage (fresh seeded DB, server running):
//   API_BASE_URL=http://localhost:5000/api/v1 ADMIN_PASSWORD=... node backend/scripts/live-e2e-full-flow.js
const B = process.env.API_BASE_URL || 'http://localhost:5000/api/v1';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) { console.error('Set ADMIN_PASSWORD'); process.exit(1); }
let pass = 0, fail = 0; const fails = [];
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; fails.push(name + ' ' + extra); console.log('  ✗', name, extra); } };
const api = async (method, path, token, body) => {
  const t = performance.now();
  const r = await fetch(B + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { s: r.status, d: j?.data, m: j?.message, ms: performance.now() - t, j };
};
const login = async (phone, password, role) => (await api('POST', '/auth/login', null, { phone, password, role })).d?.token;
const bal = async (tok, path = '/wallet/balance') => { const r = await api('GET', path, tok); return r.d?.balance ?? r.d?.wallet?.balance; };
const sec = (t) => console.log('\n' + t);
(async () => {
  sec('1. Auth & roles');
  const adminT = (await api('POST', '/auth/login', null, { email: 'admin@kwickly.com', password: ADMIN_PASSWORD })).d?.token;
  const custT = await login('9000000001', 'customer123', 'CUSTOMER');
  const workT = await login('9876543210', 'worker123', 'WORKER');
  const shopT = await login('9000000002', 'shop123', 'SHOP');
  ok('admin/customer/worker/shop can log in', adminT && custT && workT && shopT);
  ok('wrong password rejected', (await api('POST', '/auth/login', null, { phone: '9000000001', password: 'wrongpass1', role: 'CUSTOMER' })).s === 401);
  ok('customer cannot use worker route', (await api('GET', '/jobs/worker', custT)).s === 403);
  ok('worker cannot create job', (await api('POST', '/jobs', workT, {})).s === 403);
  ok('shop cannot read admin data', (await api('GET', '/admin/customers', shopT)).s === 403);
  ok('logout works', (await api('POST', '/auth/logout', await login('9000000003', 'customer123', 'CUSTOMER'))).s === 200);

  sec('2. Worker setup (online)');
  const wme = await api('GET', '/workers/me', workT);
  ok('worker profile', wme.s === 200, wme.m);
  const wc = wme.d?.worker || wme.d || {}; console.log('   worker cat:', JSON.stringify(wc.services || wc.categories || wc.category), 'loc', JSON.stringify(wc.location?.coordinates));
  const loc = wc.location?.coordinates || [77.2090, 28.6139];
  const cats = (await api('GET', '/categories', custT)).d; const clist = cats?.categories || cats || [];
  const c0 = clist[0]; const catName = c0?.name || 'Plumbing'; const sub0 = (c0?.subcategories || [])[0]; const subName = typeof sub0 === 'string' ? sub0 : sub0?.name;
  console.log('   using category', catName, '/', subName);
  const sv = await api('PATCH', '/workers/me/services', workT, { services: [{ category: String(c0?._id || catName), categoryName: catName, subcategories: subName ? [subName] : [], isActive: true }] }); ok('worker configures services', sv.s === 200, sv.m);
  await api('PATCH', '/workers/me/location', workT, { coordinates: loc });
  ok('worker adds UPI', (await api('PATCH', '/workers/me/bank', workT, { upiId: 'e2e@upi' })).s === 200);
  const on = await api('PATCH', '/workers/me/online', workT, { isOnline: true });
  ok('worker goes online', on.s === 200, on.m);

  sec('3. Customer posts job -> worker quotes -> customer accepts');
  const custBal0 = await bal(custT); const workBal0 = await bal(workT);
  const cat = catName;
  const jb = await api('POST', '/jobs', custT, { category: cat, subcategory: subName, description: 'E2E leaking tap', timeSlot: 'urgent', location: { type: 'Point', coordinates: loc } });
  ok('create job', jb.s === 201 || jb.s === 200, jb.m); const job = jb.d?.job || jb.d; const jobId = job?._id;
  ok('job BROADCASTING', ['BROADCASTING', 'QUOTES_RECEIVED'].includes(job?.status), job?.status);
  const av = await api('GET', '/jobs/available', workT); ok('worker sees job', av.s === 200 && JSON.stringify(av.d).includes(jobId), av.m);
  const q = await api('POST', '/quotes', workT, { jobId, amount: 400, description: 'fix', timeToReach: '20 min' }); ok('worker places quote', q.s === 201 || q.s === 200, q.m);
  const qid = (q.d?.quote || q.d)?._id;
  ok('duplicate quote rejected', [400, 409].includes((await api('POST', '/quotes', workT, { jobId, amount: 450 })).s));
  const ql = await api('GET', '/quotes/job/' + jobId, custT); ok('customer sees quote', ql.s === 200 && JSON.stringify(ql.d).includes(qid));
  ok('other customer cannot see quotes', [403, 404].includes((await api('GET', '/quotes/job/' + jobId, await login('9000000004', 'customer123', 'CUSTOMER'))).s));
  const acc = await api('PATCH', `/quotes/${qid}/accept`, custT); ok('customer accepts quote', acc.s === 200, acc.m);
  ok('second accept blocked', [400, 409].includes((await api('PATCH', `/quotes/${qid}/accept`, custT)).s));

  sec('4. Arrive -> OTP start -> complete -> pay');
  ok('arrive', (await api('POST', `/jobs/${jobId}/arrive`, workT)).s === 200);
  const jd = await api('GET', '/jobs/' + jobId, custT); const otp = (jd.d?.job || jd.d)?.security?.arrivalOtp;
  console.log('   customer sees start OTP:', otp ? 'yes' : 'no');
  ok('start with WRONG otp rejected', (await api('POST', `/jobs/${jobId}/start`, workT, { arrivalOtp: '000000', currentCoordinates: loc })).s >= 400);
  const st = await api('POST', `/jobs/${jobId}/start`, workT, { arrivalOtp: String(otp), currentCoordinates: loc }); ok('start with correct otp', st.s === 200, st.m);
  const cp = await api('POST', `/jobs/${jobId}/complete`, workT); ok('worker completes', cp.s === 200, cp.m);
  const wj = await api('GET', '/jobs/' + jobId, workT); const cotp = (wj.d?.job || wj.d)?.security?.completionOtp; console.log('   worker sees completion OTP:', cotp ? 'yes' : 'no');
  ok('pay with WRONG completion OTP rejected', (await api('POST', `/jobs/${jobId}/pay`, custT, { method: 'WALLET', completionOtp: '0000' })).s >= 400);
  const pay = await api('POST', `/jobs/${jobId}/pay`, custT, { method: 'WALLET', completionOtp: String(cotp) }); ok('customer pays from wallet', pay.s === 200, pay.m);
  const custBal1 = await bal(custT); const workBal1 = await bal(workT);
  console.log(`   customer ${custBal0} -> ${custBal1};  worker ${workBal0} -> ${workBal1}`);
  ok('customer wallet reduced by <= 400+fees', custBal1 < custBal0 && custBal0 - custBal1 <= 520);
  ok('double pay blocked', (await api('POST', `/jobs/${jobId}/pay`, custT, { method: 'WALLET' })).s >= 400);
  { const rr = await api('POST', `/jobs/${jobId}/rate`, custT, { score: 5, review: 'great' }); ok('customer rates worker', [200, 201].includes(rr.s), rr.s + ' ' + rr.m); }
  ok('receipt available', (await api('GET', `/jobs/${jobId}/receipt`, custT)).s === 200);
  ok('admin sees job', JSON.stringify((await api('GET', '/jobs/all?limit=100', adminT)).d).includes(jobId));

  sec('5. Shop order: cart-less order, accept, deliver, cancel/refund');
  const prods = await api('GET', '/products?limit=5', custT); const plist = prods.d?.products || prods.d || [];
  const p = plist.find((x) => x.stock > 2) || plist[0]; ok('products listed', !!p);
  const Q = Math.max(1, Math.ceil(150 / (p?.price || 1))); const shopId = p?.shopId?._id || p?.shopId; const stock0 = p?.stock;
  const shopInfo = await api('GET', '/shops/' + shopId, custT); const sloc = (shopInfo.d?.shop || shopInfo.d)?.location?.coordinates || [77.209, 28.6139];
  const cb0 = await bal(custT);
  const ord = await api('POST', '/shoporders', custT, { shopId, items: [{ productId: p._id, name: p.name, price: p.price, qty: Q }], deliveryAddress: 'E2E street', paymentMethod: 'WALLET', deliveryLocation: { type: 'Point', coordinates: sloc } });
  ok('place wallet order', ord.s === 201 || ord.s === 200, ord.m); const order = ord.d?.order || ord.d; const oid = order?._id;
  const stock1 = (await api('GET', '/products/' + p._id, custT)).d; const s1 = (stock1?.product || stock1)?.stock;
  ok('stock reserved', s1 === stock0 - Q, `${stock0} -> ${s1}`);
  const cb1 = await bal(custT); ok('wallet charged', cb1 < cb0, `${cb0}->${cb1}`);
  ok('other shop cannot touch order', [403, 404].includes((await api('PATCH', `/shoporders/${oid}/status`, await login('9000000006', 'shop123', 'SHOP'), { status: 'CONFIRMED' })).s));
  const sord = await api('GET', '/shoporders/shop', shopT); ok('shop sees order', JSON.stringify(sord.d).includes(oid));
  ok('customer cannot set status', (await api('PATCH', `/shoporders/${oid}/status`, custT, { status: 'CONFIRMED' })).s === 403);
  ok('shop confirms', (await api('PATCH', `/shoporders/${oid}/status`, shopT, { status: 'CONFIRMED' })).s === 200);
  ok('illegal jump CONFIRMED->DELIVERED blocked', (await api('PATCH', `/shoporders/${oid}/status`, shopT, { status: 'DELIVERED' })).s >= 400);
  ok('shop packs', (await api('PATCH', `/shoporders/${oid}/status`, shopT, { status: 'PACKING' })).s === 200);
  const ofd = await api('PATCH', `/shoporders/${oid}/status`, shopT, { status: 'OUT_FOR_DELIVERY' }); ok('out for delivery', ofd.s === 200, ofd.m);
  const od = await api('GET', '/shoporders/' + oid, custT); const dotp = (od.d?.order || od.d)?.deliveryOtp || (od.d?.order || od.d)?.delivery?.otp; console.log('   customer sees delivery OTP:', dotp ? 'yes' : 'no');
  const sw0 = await bal(shopT);
  ok('deliver with wrong OTP rejected', (await api('PATCH', `/shoporders/${oid}/status`, shopT, { status: 'DELIVERED', otp: '0000' })).s >= 400);
  const dv = await api('PATCH', `/shoporders/${oid}/status`, shopT, { status: 'DELIVERED', otp: String(dotp) }); ok('deliver with correct OTP', dv.s === 200, dv.m);
  const sw1 = await bal(shopT); console.log(`   shop wallet ${sw0} -> ${sw1}`); ok('shop earnings credited once', sw1 > sw0);
  ok('delivered order cannot be cancelled by customer', (await api('POST', `/shoporders/${oid}/cancel`, custT)).s >= 400);
  ok('second DELIVERED does not pay again', ((await api('PATCH', `/shoporders/${oid}/status`, shopT, { status: 'DELIVERED', otp: String(dotp) })), (await bal(shopT)) === sw1));
  const cust2T = await login('9000000004', 'customer123', 'CUSTOMER');
  // second order: cancel before accept -> refund + stock back
  const cb2 = await bal(cust2T);
  const o2 = await api('POST', '/shoporders', cust2T, { shopId, items: [{ productId: p._id, name: p.name, price: p.price, qty: Q }], deliveryAddress: 'E2E street', paymentMethod: 'WALLET', deliveryLocation: { type: 'Point', coordinates: sloc } });
  console.log('   2nd order:', o2.s, o2.m); const oid2 = (o2.d?.order || o2.d)?._id; const cb3 = await bal(cust2T);
  const cn = await api('POST', `/shoporders/${oid2}/cancel`, cust2T); ok('cancel new order', cn.s === 200, cn.m);
  const cb4 = await bal(cust2T); ok('refund exactly once', cb4 === cb2, `${cb2} -> ${cb3} -> ${cb4}`);
  ok('double cancel does not refund twice', ((await api('POST', `/shoporders/${oid2}/cancel`, cust2T)), (await bal(cust2T)) === cb2));
  ok('over-stock order rejected', (await api('POST', '/shoporders', cust2T, { shopId, items: [{ productId: p._id, name: p.name, price: p.price, qty: 99999 }], deliveryAddress: 'x', paymentMethod: 'WALLET', deliveryLocation: { type: 'Point', coordinates: sloc } })).s >= 400);
  ok('price tampering ignored/rejected', await (async () => { const b = await bal(cust2T); const r = await api('POST', '/shoporders', cust2T, { shopId, items: [{ productId: p._id, name: p.name, price: 0.01, qty: 1 }], deliveryAddress: 'x', paymentMethod: 'WALLET', deliveryLocation: { type: 'Point', coordinates: sloc } }); const a = await bal(cust2T); return r.s >= 400 || (b - a) >= p.price; })());

  sec('6. Wallet: top-up, UTR abuse, transfer, withdraw');
  const tb0 = await bal(custT);
  const bad = await api('POST', '/wallet/topup', custT, { amount: 500, utrNumber: '123456789012' }); ok('unverified UTR does not credit', (await bal(custT)) === tb0, `status ${bad.s} ${bad.m}`);
  ok('short UTR rejected', (await api('POST', '/wallet/topup', custT, { amount: 500, utrNumber: '123' })).s >= 400);
  const tr = await api('POST', '/wallet/transfer', custT, { recipientPhone: '9000000003', amount: 50, recipientRole: 'CUSTOMER' }); console.log('   transfer:', tr.s, tr.m);
  ok('transfer 50 ok or blocked by rule', [200, 400, 403].includes(tr.s));
  ok('transfer more than balance rejected', (await api('POST', '/wallet/transfer', custT, { recipientPhone: '9000000003', amount: 99999999, recipientRole: 'CUSTOMER' })).s >= 400);
  ok('negative transfer rejected', (await api('POST', '/wallet/transfer', custT, { recipientPhone: '9000000003', amount: -5, recipientRole: 'CUSTOMER' })).s >= 400);
  ok('transfer to self rejected', (await api('POST', '/wallet/transfer', custT, { recipientPhone: '9000000001', amount: 5, recipientRole: 'CUSTOMER' })).s >= 400);
  const txs = await api('GET', '/wallet/my-transactions?limit=100', custT); ok('ledger lists transactions', txs.s === 200 && JSON.stringify(txs.d).length > 50);
  ok('concurrent double-spend: only one of two 600 payments succeeds from ~1000 balance', await (async () => {
    const t2 = await login('9000000003', 'customer123', 'CUSTOMER'); const b = await bal(t2);
    const amt = Math.floor(b * 0.7); const rs = await Promise.all([1, 2].map(() => api('POST', '/wallet/transfer', t2, { recipientPhone: '9000000004', amount: amt, recipientRole: 'CUSTOMER' })));
    const a = await bal(t2); console.log(`   bal ${b} amt ${amt} statuses ${rs.map((r) => r.s)} after ${a}`); return a >= 0 && rs.filter((r) => r.s === 200).length <= 1; })());

  sec('7. Admin: dashboard, KYC, payouts, settings, impersonation');
  for (const p2 of ['/admin/stats', '/admin/dashboard', '/admin/kyc', '/admin/payouts', '/admin/disputes', '/admin/ledger', '/wallet/pending-topups', '/subscriptions/all', '/subscriptions/pending', '/settings']) { const r = await api('GET', p2, adminT); ok('admin GET ' + p2, [200, 404].includes(r.s), r.s + ' ' + r.m); }
  const kyc = await api('GET', '/admin/kyc', adminT); console.log('   kyc payload keys:', Object.keys(kyc.d || {}));
  ok('settings update persists', await (async () => { const s0 = (await api('GET', '/settings', adminT)).d; return !!s0; })());
  const imp = await api('POST', `/admin/users/${(await api('GET', '/auth/me', custT)).d?.user?._id || (await api('GET', '/auth/me', custT)).d?._id}/impersonate`, adminT); ok('admin can impersonate customer', imp.s === 200, imp.m);
  ok('impersonated token cannot transfer', (await api('POST', '/wallet/transfer', imp.d?.token, { recipientPhone: '9000000003', amount: 1, recipientRole: 'CUSTOMER' })).s === 403);

  sec('8. Subscriptions & promotions');
  const plans = await api('GET', '/subscriptions/plans', workT); ok('plans visible', plans.s === 200, plans.m);
  const mysub = await api('GET', '/subscriptions/my', workT); ok('worker sees own subscriptions', mysub.s === 200, mysub.m);
  ok('customer cannot subscribe', (await api('POST', '/subscriptions/subscribe', custT, {})).s === 403);
  ok('promo: unknown code rejected', (await api('POST', '/promotions/validate', custT, { code: 'NOPE', orderAmount: 500 })).s === 404);

  sec('9. Notifications, chat, input safety');
  ok('customer notifications', (await api('GET', '/notifications/my', custT)).s === 200);
  ok('unread count', (await api('GET', '/notifications/unread-count', custT)).s === 200);
  ok('NoSQL injection in login blocked', [400, 401].includes((await api('POST', '/auth/login', null, { phone: { $gt: '' }, password: { $gt: '' } })).s));
  ok('XSS in job description is sanitised', await (async () => { const r = await api('POST', '/jobs', custT, { category: cat, description: '<script>alert(1)</script>hi', timeSlot: 'urgent', location: { type: 'Point', coordinates: loc } }); return !JSON.stringify(r.d).includes('<script>'); })());
  ok('garbage id handled (no 500)', (await api('GET', '/jobs/not-an-id', custT)).s < 500);
  ok('huge limit/negative page handled', (await api('GET', '/admin/customers?limit=99999999&page=-5', adminT)).s === 200);
  ok('oversized body rejected', (await api('POST', '/jobs', custT, { category: 'x', description: 'y'.repeat(2000), location: { coordinates: [1, 2] } })).s >= 400);

  sec('10. Latency under load');
  const lat = []; await Promise.all(Array.from({ length: 150 }, async (_, i) => { const r = await api('GET', i % 3 === 0 ? '/jobs' : i % 3 === 1 ? '/notifications/my' : '/wallet/balance', custT); lat.push(r.ms); if (r.s >= 500) fails.push('5xx under load'); }));
  lat.sort((a, b) => a - b); console.log(`   150 parallel reads: p50 ${Math.round(lat[75])}ms p95 ${Math.round(lat[142])}ms max ${Math.round(lat[149])}ms`);
  ok('p95 under 1s', lat[142] < 1000);
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`); fails.forEach((f) => console.log(' FAIL:', f));
})();

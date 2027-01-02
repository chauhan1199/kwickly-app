const SettingsService = require('../settings/settings.service');
const catchAsync = require('../../helpers/async.helper');
const { DEFAULT_PRIVACY_POLICY } = require('../../constants/legal');
const { login } = require('../auth/auth.controller');
const { deleteMyAccount } = require('../auth/account.controller');

// Public pages the app stores ask for. Plain HTML: they work without the app, without signing in and without scripts.

const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const layout = (title, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} - Kwickly</title>
<style>
body{margin:0;background:#f5f7fa;color:#1f2937;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 20px 56px}
header{font-weight:800;font-size:22px;color:#0e7490;margin-bottom:20px}
h1{font-size:28px;line-height:1.25;margin:0 0 16px}
h2{font-size:18px;margin:28px 0 8px}
p,ul,ol{margin:0 0 12px}ul,ol{padding-left:22px}
a{color:#0e7490}
form{background:#fff;border:1px solid #dbe2ea;border-radius:12px;padding:20px;margin-top:12px}
label{display:block;font-weight:600;margin-bottom:14px}
input:not([type=checkbox]),select{display:block;box-sizing:border-box;width:100%;margin-top:6px;padding:12px;font:inherit;border:1px solid #94a3b8;border-radius:8px;background:#fff;color:inherit}
label.check{display:flex;gap:10px;align-items:flex-start;font-weight:400}label.check input{margin-top:6px}
button{width:100%;padding:13px;font:inherit;font-weight:700;color:#fff;background:#b91c1c;border:0;border-radius:8px;cursor:pointer}
.note{padding:12px 14px;border-radius:8px;margin-bottom:16px;background:#fee2e2;color:#7f1d1d}
.note.ok{background:#dcfce7;color:#14532d}
footer{margin-top:36px;font-size:14px}
</style>
</head>
<body><main><header>Kwickly</header>
${body}
</main></body>
</html>`;

/** The policy is plain text written by the admin: "1. TITLE" lines are headings, "•" lines are lists */
const textToHtml = (text) => {
    const out = [];
    let list = false;
    const closeList = () => { if (list) out.push('</ul>'); list = false; };
    for (const line of String(text).split('\n').map((l) => l.trim())) {
        if (/^[•*-]\s+/.test(line)) {
            if (!list) out.push('<ul>');
            list = true;
            out.push(`<li>${escape(line.replace(/^[•*-]\s+/, ''))}</li>`);
            continue;
        }
        closeList();
        if (line) out.push(/^\d+\.\s/.test(line) ? `<h2>${escape(line)}</h2>` : `<p>${escape(line)}</p>`);
    }
    closeList();
    return out.join('\n');
};

const supportEmail = (settings) => escape(settings?.support?.email || 'support@kwickly.com');

// ─── GET /privacy-policy ─────────────────────────────────────────────────────
exports.privacyPolicy = catchAsync(async (req, res) => {
    const settings = await SettingsService.getAppSettings();
    res.send(layout('Privacy Policy', `<h1>Privacy Policy</h1>
${textToHtml(settings?.legal?.privacyPolicy || DEFAULT_PRIVACY_POLICY)}
<footer><a href="/delete-account">Delete your Kwickly account</a></footer>`));
});

const ROLES = { CUSTOMER: 'Customer', WORKER: 'Worker', SHOP: 'Shop' };

const deletePage = (settings, { problem, phone, role } = {}) => layout('Delete your account', `<h1>Delete your Kwickly account</h1>
${problem ? `<p class="note" role="alert">${escape(problem)}</p>` : ''}
<h2>In the app</h2>
<p>Open your profile, choose <b>Delete Account</b> and enter your MPIN.</p>
<h2>On this page</h2>
<form method="post" action="/delete-account">
<label>Account type<select name="role">${Object.entries(ROLES).map(([id, name]) => `<option value="${id}"${id === role ? ' selected' : ''}>${name}</option>`).join('')}</select></label>
<label>Mobile number<input name="phone" inputmode="numeric" autocomplete="tel-national" maxlength="10" pattern="[6-9][0-9]{9}" title="10-digit mobile number" value="${escape(phone)}" required></label>
<label>4-digit MPIN<input name="mpin" type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}" title="4 digits" required></label>
<label class="check"><input type="checkbox" name="sure" value="yes" required><span>I understand that this cannot be undone and that money left in my wallet will be lost.</span></label>
<button type="submit">Delete my account</button>
</form>
<h2>Forgot your MPIN?</h2>
<p>Write to <a href="mailto:${supportEmail(settings)}">${supportEmail(settings)}</a> with your mobile number and account type.</p>
<h2>What happens to your data</h2>
<ul>
<li>Your account is closed at once. You can no longer sign in with this number, and you get no more notifications.</li>
<li>Bookings and orders that have not started are cancelled.</li>
<li>Your profile photo and saved addresses are erased for good.</li>
<li>We keep your name, mobile number, shop details, identity documents (workers and shops), and the records of past jobs, orders and payments with the address they were for. They are needed for accounts, legal duties and fraud checks.</li>
<li>To have other details erased, write to <a href="mailto:${supportEmail(settings)}">${supportEmail(settings)}</a>.</li>
</ul>
<footer><a href="/privacy-policy">Privacy Policy</a></footer>`);

// ─── GET /delete-account ─────────────────────────────────────────────────────
exports.deleteAccountPage = catchAsync(async (req, res) => {
    res.send(deletePage(await SettingsService.getAppSettings()));
});

/** Runs an API handler and gives its answer back instead of sending it */
const answerOf = (handler, req) => new Promise((resolve, reject) => {
    let code = 200;
    const res = {
        status(c) { code = c; return res; },
        json(body) { resolve({ code, body }); return res; }
    };
    handler(req, res, reject);
});

// ─── POST /delete-account ────────────────────────────────────────────────────
// The app's own sign-in checks the MPIN (with its limit on wrong tries) and the app's own delete closes the account.
exports.deleteAccount = catchAsync(async (req, res) => {
    const { phone, mpin, role, sure } = req.body || {};
    const again = async (problem, code) => {
        res.status(code).send(deletePage(await SettingsService.getAppSettings(), { problem, phone, role }));
    };
    const filled = [phone, mpin, role].every((v) => typeof v === 'string')
        && /^[6-9]\d{9}$/.test(phone) && /^\d{4}$/.test(mpin) && Object.hasOwn(ROLES, role);
    if (!filled) return again('Please enter your 10-digit mobile number and your 4-digit MPIN.', 400);
    if (sure !== 'yes') return again('Please tick the box to confirm.', 400);

    const signedIn = await answerOf(login, { body: { phone, password: mpin, role }, headers: {} });
    if (signedIn.code !== 200) return again(signedIn.body.message, signedIn.code);

    const { user } = signedIn.body.data;
    const closed = await answerOf(deleteMyAccount, { user: { ...user, _id: user._id || user.id }, body: { password: mpin }, headers: {} });
    if (closed.code !== 200) return again(closed.body.message, closed.code);

    return res.send(layout('Account deleted', `<h1>Your account is deleted</h1>
<p class="note ok" role="status">You can no longer sign in with this number. You can remove the Kwickly app from your phone.</p>`));
});

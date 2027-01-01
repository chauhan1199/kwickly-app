/**
 * Startup configuration audit.
 *
 * Reads process.env only (never logs values) and returns human-readable
 * warnings about settings that are unsafe or incomplete for the current
 * NODE_ENV. It never changes behaviour or blocks boot — it exists so a
 * mis-set .env / Render dashboard shows up in the logs on the first deploy
 * instead of as a production incident.
 */

const has = (env, k) => Boolean(env[k] && String(env[k]).trim());

const auditEnvironment = (env = process.env) => {
    const warnings = [];
    const prod = env.NODE_ENV === 'production';
    const add = (msg) => warnings.push(msg);

    if (env.JWT_SECRET && env.JWT_SECRET.length < 32) {
        add('JWT_SECRET is shorter than 32 characters — use a long random value.');
    }

    // OTP / SMS
    if (has(env, 'DEV_STATIC_OTP')) {
        add(prod
            ? 'DEV_STATIC_OTP is set in production — every OTP is the same fixed code. Delete this variable.'
            : 'DEV_STATIC_OTP is set (fine for local testing, never on a live server).');
    }
    const smsProvider = has(env, 'FAST2SMS_API_KEY') || has(env, 'MSG91_AUTH_KEY') || has(env, 'MSG91_API_KEY')
        || (has(env, 'TWILIO_ACCOUNT_SID') && has(env, 'TWILIO_AUTH_TOKEN') && has(env, 'TWILIO_PHONE_NUMBER'));
    if (prod && env.ENABLE_REAL_SMS !== 'true') {
        add('ENABLE_REAL_SMS is not "true" — OTPs are written to the logs and never sent to users.');
    }
    if (env.ENABLE_REAL_SMS === 'true' && !smsProvider) {
        add('ENABLE_REAL_SMS=true but no SMS provider key is set (FAST2SMS_API_KEY, MSG91_AUTH_KEY or TWILIO_*).');
    }

    const whatsAppSet = ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_OTP_TEMPLATE'].filter((k) => has(env, k)).length;
    if (whatsAppSet !== 0 && whatsAppSet !== 3) {
        add('WhatsApp OTP is partly configured — set WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_OTP_TEMPLATE.');
    }

    // Push notifications
    if (prod && !has(env, 'FIREBASE_SERVICE_ACCOUNT')) {
        add('FIREBASE_SERVICE_ACCOUNT is not set — phones get no push notification while the app is closed.');
    }

    // Payments
    if (prod && !has(env, 'UPI_PROVIDER_WEBHOOK_SECRET')) {
        add('UPI_PROVIDER_WEBHOOK_SECRET is not set — bank-SMS top-ups cannot be auto-verified.');
    }

    // Admin seed
    if (has(env, 'ADMIN_DEFAULT_PASSWORD') && /^(admin123|password|123456|admin@123)$/i.test(env.ADMIN_DEFAULT_PASSWORD)) {
        add('ADMIN_DEFAULT_PASSWORD is a well-known weak password — change it.');
    }

    // Infrastructure
    if (prod && !has(env, 'REDIS_URL')) {
        add('REDIS_URL is not set — run exactly one server instance (no shared locks, sockets or rate limits).');
    }
    const cloudKeys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
    const cloudSet = cloudKeys.filter((k) => has(env, k)).length;
    if (cloudSet !== 0 && cloudSet !== cloudKeys.length) {
        add('Cloudinary is partly configured — set all of CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET.');
    } else if (prod && cloudSet === 0) {
        add('Cloudinary is not configured — image/KYC uploads will fail.');
    }
    if (prod) {
        const origins = String(env.ALLOWED_ORIGINS || '');
        if (origins.split(',').map((o) => o.trim()).includes('*')) {
            add('ALLOWED_ORIGINS contains "*" — any website can call the API from a browser.');
        }
        if (!has(env, 'ALLOWED_ORIGINS')) {
            add('ALLOWED_ORIGINS is not set — only the built-in first-party admin origin is allowed.');
        }
    }
    return warnings;
};

module.exports = { auditEnvironment };

/**
 * SMS Service — Kwickly
 * Abstracts OTP generation and third-party SMS dispatch.
 *
 * To use a real SMS gateway in production:
 * 1. Set ENABLE_REAL_SMS=true in your .env
 * 2. Set FAST2SMS_API_KEY (or MSG91_AUTH_KEY / TWILIO_*)
 *
 * Uses native Node.js fetch (Node 18+) for zero dependency bloat and minimal latency.
 */
const crypto = require('crypto');
const logger = require('../helpers/logger.helper');

// A provider that does not answer must not keep the person waiting on the login screen
const PROVIDER_TIMEOUT_MS = 8000;

/**
 * Sends an OTP on WhatsApp through Meta's WhatsApp Cloud API (an approved "authentication"
 * template with a copy-code button). Returns the OTP, or null when WhatsApp is not set up or
 * did not accept the message, so that the caller can send an SMS instead.
 */
exports.sendWhatsAppOTP = async (phone) => {
    const otp = String(crypto.randomInt(1000, 10000));
    if (process.env.ENABLE_REAL_SMS !== 'true') {
        const devOtp = process.env.DEV_STATIC_OTP || otp;
        logger.info(`[WhatsApp Dev] OTP for ${phone}: ${devOtp} (set ENABLE_REAL_SMS=true for production)`);
        return devOtp;
    }

    const { WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_OTP_TEMPLATE } = process.env;
    if (!WHATSAPP_ACCESS_TOKEN || !WHATSAPP_PHONE_NUMBER_ID || !WHATSAPP_OTP_TEMPLATE) {
        logger.warn('[WhatsApp] WHATSAPP_* is not configured. Sending the OTP by SMS instead.');
        return null;
    }
    try {
        const version = process.env.WHATSAPP_API_VERSION || 'v26.0';
        const parameters = [{ type: 'text', text: otp }];
        const res = await fetch(`https://graph.facebook.com/${version}/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
            signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: `91${phone.replace(/\D/g, '').slice(-10)}`,
                type: 'template',
                template: {
                    name: WHATSAPP_OTP_TEMPLATE,
                    language: { code: process.env.WHATSAPP_OTP_TEMPLATE_LANG || 'en' },
                    components: [
                        { type: 'body', parameters },
                        { type: 'button', sub_type: 'url', index: '0', parameters }
                    ]
                }
            })
        });
        const data = await res.json();
        if (res.ok && data?.messages?.[0]?.id) return otp;
        logger.warn(`[WhatsApp] OTP not accepted: ${data?.error?.message || res.status}`);
    } catch (err) {
        logger.error(`[WhatsApp] OTP dispatch failed: ${err.message}`);
    }
    return null;
};

exports.sendOTP = async (phone) => {
    // Generate a cryptographically secure 4-digit OTP
    const otp = String(crypto.randomInt(1000, 10000));
    const useRealSMS = process.env.ENABLE_REAL_SMS === 'true';

    if (useRealSMS) {
        let sent = false;

        // ── 1. Fast2SMS (India DLT / Quick OTP) ──────────────────────────────────
        if (process.env.FAST2SMS_API_KEY) {
            try {
                const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
                    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
                    method: 'POST',
                    headers: {
                        'authorization': process.env.FAST2SMS_API_KEY,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        route: 'otp',
                        variables_values: otp,
                        numbers: phone.replace(/\D/g, '').slice(-10)
                    })
                });
                const data = await res.json();
                if (data?.return) {
                    logger.info(`[SMS] Fast2SMS OTP sent successfully to +91${phone}`);
                    sent = true;
                } else {
                    logger.warn(`[SMS] Fast2SMS returned error:`, data);
                }
            } catch (err) {
                logger.error(`[SMS] Fast2SMS dispatch failed:`, err.message);
            }
        }

        // ── 2. MSG91 (India DLT Flow) ────────────────────────────────────────────
        if (!sent && (process.env.MSG91_AUTH_KEY || process.env.MSG91_API_KEY)) {
            try {
                const authKey = process.env.MSG91_AUTH_KEY || process.env.MSG91_API_KEY;
                const cleanPhone = phone.replace(/\D/g, '').slice(-10);
                const templateId = process.env.MSG91_TEMPLATE_ID || '';
                const url = `https://api.msg91.com/api/v5/otp?template_id=${templateId}&mobile=91${cleanPhone}&authkey=${authKey}&otp=${otp}`;

                const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
                const data = await res.json();
                if (data?.type === 'success') {
                    logger.info(`[SMS] MSG91 OTP sent successfully to +91${cleanPhone}`);
                    sent = true;
                } else {
                    logger.warn(`[SMS] MSG91 returned response:`, data);
                }
            } catch (err) {
                logger.error(`[SMS] MSG91 dispatch failed:`, err.message);
            }
        }

        // ── 3. Twilio (International Fallback) ────────────────────────────────────
        if (!sent && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER) {
            try {
                const cleanPhone = phone.replace(/\D/g, '').slice(-10);
                const sid = process.env.TWILIO_ACCOUNT_SID;
                const token = process.env.TWILIO_AUTH_TOKEN;
                const fromNumber = process.env.TWILIO_PHONE_NUMBER;
                const authHeader = 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64');

                const params = new URLSearchParams();
                params.append('To', `+91${cleanPhone}`);
                params.append('From', fromNumber);
                params.append('Body', `Your Kwickly verification code is: ${otp}. Valid for 5 minutes.`);

                const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
                    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
                    method: 'POST',
                    headers: {
                        'Authorization': authHeader,
                        'Content-Type': 'application/x-www-form-urlencoded'
                    },
                    body: params.toString()
                });
                if (res.ok) {
                    logger.info(`[SMS] Twilio OTP sent successfully to +91${cleanPhone}`);
                    sent = true;
                }
            } catch (err) {
                logger.error(`[SMS] Twilio dispatch failed:`, err.message);
            }
        }

        if (!sent) {
            logger.warn(`[SMS Warning] ENABLE_REAL_SMS is true but no SMS provider succeeded. The OTP was not delivered.`);
            return null; // the caller must not tell the person that a code is on its way
        }
        return otp;
    }

    // Development mode — log to console, use static OTP for automated/QA testing
    const devOtp = process.env.DEV_STATIC_OTP || otp;
    logger.info(`[SMS Dev] OTP for ${phone}: ${devOtp} (set ENABLE_REAL_SMS=true for production)`);
    return devOtp;
};

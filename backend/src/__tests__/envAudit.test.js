const { auditEnvironment } = require('../helpers/envAudit.helper');

const goodProd = {
    NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), ENABLE_REAL_SMS: 'true', FAST2SMS_API_KEY: 'k',
    UPI_PROVIDER_WEBHOOK_SECRET: 's', REDIS_URL: 'redis://x', CLOUDINARY_CLOUD_NAME: 'a',
    CLOUDINARY_API_KEY: 'b', CLOUDINARY_API_SECRET: 'c', ALLOWED_ORIGINS: 'https://kwickly-app.vercel.app',
    ADMIN_DEFAULT_PASSWORD: 'Str0ng-Pass!word', FIREBASE_SERVICE_ACCOUNT: '{}'
};

describe('auditEnvironment', () => {
    it('is silent for a complete production config', () => {
        expect(auditEnvironment(goodProd)).toEqual([]);
    });
    it('flags DEV_STATIC_OTP and disabled SMS in production', () => {
        const w = auditEnvironment({ ...goodProd, DEV_STATIC_OTP: '1234', ENABLE_REAL_SMS: 'false' }).join('|');
        expect(w).toMatch(/DEV_STATIC_OTP/);
        expect(w).toMatch(/ENABLE_REAL_SMS/);
    });
    it('flags real SMS without a provider, partial Cloudinary, missing Redis/webhook secret, weak admin password', () => {
        const w = auditEnvironment({ NODE_ENV: 'production', JWT_SECRET: 'short', ENABLE_REAL_SMS: 'true',
            CLOUDINARY_API_KEY: 'b', ADMIN_DEFAULT_PASSWORD: 'admin123', ALLOWED_ORIGINS: '*' }).join('|');
        ['JWT_SECRET', 'provider key', 'partly configured', 'REDIS_URL', 'UPI_PROVIDER_WEBHOOK_SECRET', 'weak password', '"\\*"']
            .forEach((p) => expect(w).toMatch(new RegExp(p)));
    });
    it('never leaks secret values', () => {
        const w = auditEnvironment({ ...goodProd, DEV_STATIC_OTP: '987654', JWT_SECRET: 'supersecretvalue' }).join('|');
        expect(w).not.toMatch(/987654|supersecretvalue/);
    });
    it('does not require production-only settings in development', () => {
        expect(auditEnvironment({ NODE_ENV: 'development', JWT_SECRET: 'x'.repeat(40) })).toEqual([]);
    });
});

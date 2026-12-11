const { validateUpdateSettings } = require('../validators/settings.validator');

const run = (body) => {
    let status = null; let nextCalled = false;
    const res = { status(c) { status = c; return this; }, json() { return this; } };
    validateUpdateSettings({ body }, res, () => { nextCalled = true; });
    return { status, nextCalled };
};

describe('settings validator URL scheme', () => {
    it('rejects javascript: logo/icon URLs', () => {
        expect(run({ logoUrl: 'javascript:alert(1)' }).nextCalled).toBe(false);
        expect(run({ iconUrl: 'data:text/html;base64,AAAA' }).nextCalled).toBe(false);
    });
    it('accepts https URLs and empty string', () => {
        expect(run({ logoUrl: 'https://cdn.example.com/logo.png' }).nextCalled).toBe(true);
        expect(run({ iconUrl: '' }).nextCalled).toBe(true);
    });
});

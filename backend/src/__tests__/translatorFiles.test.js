const request = require('supertest');
const app = require('../app');

// The app's hidden page and the admin panel load these from another origin, and the engine needs WebAssembly.
describe('Translator files', () => {
    test('are served to any origin, kept for a year, with a rule that lets the engine run', async () => {
        const res = await request(app).get('/translator/worker.js').set('Origin', 'http://localhost:5174');
        expect(res.status).toBe(200);
        expect(res.headers['access-control-allow-origin']).toBe('*');
        expect(res.headers['access-control-allow-credentials']).toBeUndefined();
        expect(res.headers['cache-control']).toContain('immutable');
        expect(res.headers['content-security-policy']).toContain("script-src 'self' 'unsafe-eval'");
    });

    test.each(['app.html', 'app.js', 'engine.js', 'engine-wasm.bin', 'hi-lex.bin', 'hi-vocab.bin', 'gu-lex.bin', 'gu-vocab.bin'])('%s is there', async (file) => {
        expect((await request(app).get(`/translator/${file}`)).status).toBe(200);
    });

    test('nothing outside the folder can be read, and other pages keep the strict rule', async () => {
        expect((await request(app).get('/translator/..%2f..%2fpackage.json')).status).not.toBe(200);
        expect((await request(app).get('/translator/')).status).not.toBe(200);
        expect((await request(app).get('/health')).headers['content-security-policy']).not.toContain('unsafe-eval');
    });
});

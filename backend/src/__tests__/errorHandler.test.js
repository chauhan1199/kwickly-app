const errorHandler = require('../middleware/error.middleware');

jest.mock('../helpers/logger.helper', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const run = (err, env) => {
    const old = process.env.NODE_ENV;
    process.env.NODE_ENV = env;
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    errorHandler(err, { method: 'GET', originalUrl: '/x', url: '/x', ip: '1.1.1.1', headers: {} }, res, jest.fn());
    process.env.NODE_ENV = old;
    return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
};

describe('error handler leaks nothing internal in production', () => {
    it('hides raw Mongo error text in production', () => {
        const e = new Error('E11000 index: kwickly.customers.$secret_idx'); e.name = 'MongoServerError'; e.code = 121;
        const { status, body } = run(e, 'production');
        expect(status).toBe(500);
        expect(JSON.stringify(body)).not.toMatch(/kwickly|secret_idx|E11000/);
    });
    it('hides TypeError messages in production', () => {
        const { status, body } = run(new TypeError("Cannot read properties of undefined (reading 'wallet')"), 'production');
        expect(status).toBe(500);
        expect(JSON.stringify(body)).not.toMatch(/wallet|undefined/);
    });
    it('still shows useful messages for client errors in production', () => {
        const e = new Error('x'); e.name = 'CastError'; e.path = '_id';
        const { status, body } = run(e, 'production');
        expect(status).toBe(400);
        expect(body.message).toMatch(/Invalid ID format/);
    });
    it('a duplicate key stays a 409 with a friendly message in production', () => {
        const e = new Error('dup'); e.code = 11000;
        const { status, body } = run(e, 'production');
        expect(status).toBe(409);
        expect(body.message).toMatch(/already exists/);
    });
    it('keeps the detailed message outside production (debuggability)', () => {
        const { body } = run(new TypeError('Cannot read properties of undefined'), 'development');
        expect(JSON.stringify(body)).toMatch(/Cannot read properties/);
    });
});

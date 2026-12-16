const xss = require('xss');

/**
 * Deep sanitization for NoSQL Injection and XSS
 * - Recursively traverses arrays and objects
 * - Safely handles prototype pollution vectors
 * - Deletes keys starting with '$' or containing '.' (NoSQL operators)
 * - Runs 'xss()' on all string values to strip malicious HTML/scripts
 */
const sanitize = (obj) => {
    if (typeof obj === 'string') {
        return xss(obj);
    }
    
    if (typeof obj !== 'object' || obj === null) {
        return obj;
    }

    if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
            obj[i] = sanitize(obj[i]);
        }
        return obj;
    }

    for (const key of Object.keys(obj)) {
        // Prevent Prototype Pollution
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
            delete obj[key];
            continue;
        }

        // Prevent NoSQL Injection Operators
        if (key.startsWith('$') || key.includes('.')) {
            delete obj[key];
            continue;
        }

        // Recursively sanitize nested properties
        obj[key] = sanitize(obj[key]);
    }
    
    return obj;
};

const MAX_PAGE_LIMIT = 500; // admin tables request up to 500 rows

/**
 * Keep pagination params sane for every list endpoint: an absurd `limit` would load a whole
 * collection into memory, and a non-numeric/negative one makes Mongo throw. Invalid values are
 * dropped so each controller's own default applies; oversized limits are clamped.
 */
const normalizePagination = (query) => {
    if (!query || typeof query !== 'object') return query;
    if ('limit' in query) {
        const n = Number(query.limit);
        if (!Number.isFinite(n) || n < 1) delete query.limit;
        else query.limit = String(Math.min(Math.floor(n), MAX_PAGE_LIMIT));
    }
    if ('page' in query) {
        const n = Number(query.page);
        if (!Number.isFinite(n) || n < 1) delete query.page;
        else query.page = String(Math.floor(n));
    }
    return query;
};

const sanitizeMiddleware = (req, res, next) => {
    if (req.body) req.body = sanitize(req.body);
    if (req.query) {
        // Express 5 exposes req.query as a getter-only property on the prototype, so a plain
        // `req.query = ...` is silently ignored. Shadow it with an own property instead.
        const cleaned = normalizePagination(sanitize(req.query));
        Object.defineProperty(req, 'query', { value: cleaned, writable: true, configurable: true, enumerable: true });
    }
    if (req.params) req.params = sanitize(req.params);
    next();
};

module.exports = sanitizeMiddleware;
module.exports.normalizePagination = normalizePagination;

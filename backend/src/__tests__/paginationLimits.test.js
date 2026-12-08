const { normalizePagination } = require('../middleware/sanitize.middleware');

describe('normalizePagination', () => {
    it('clamps oversized limits to 500', () => {
        expect(normalizePagination({ limit: '99999999' }).limit).toBe('500');
    });
    it('keeps sane values and floors decimals', () => {
        expect(normalizePagination({ limit: '25', page: '3' })).toEqual({ limit: '25', page: '3' });
        expect(normalizePagination({ limit: '10.9' }).limit).toBe('10');
    });
    it('drops non-numeric, zero and negative values so defaults apply', () => {
        const q = normalizePagination({ limit: 'abc', page: '-4' });
        expect(q.limit).toBeUndefined();
        expect(q.page).toBeUndefined();
        expect(normalizePagination({ limit: '0' }).limit).toBeUndefined();
    });
    it('leaves queries without pagination untouched', () => {
        expect(normalizePagination({ search: 'x' })).toEqual({ search: 'x' });
    });
});

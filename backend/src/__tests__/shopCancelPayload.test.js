const { updateOrderStatusSchema } = require('../validators/shoporder.validator');

// Installed apps send otp: null when a shop rejects an order; it used to be refused
// ("otp must be a string"), so a shop could not reject or cancel anything.
describe('updateOrderStatusSchema', () => {
    it('accepts a cancel without an OTP, however the app spells "none"', () => {
        for (const otp of [null, '', undefined]) {
            const { error } = updateOrderStatusSchema.validate({ status: 'CANCELLED', otp, note: 'Cancelled by shop' });
            expect(error).toBeUndefined();
        }
    });

    it('still refuses an OTP that is not text', () => {
        expect(updateOrderStatusSchema.validate({ status: 'DELIVERED', otp: 1234 }).error).toBeDefined();
    });
});

const mongoose = require('mongoose');
const Customer = require('../modules/customer/customer.model');
const { setup, teardown, clearCollections } = require('./testSetup');

jest.mock('../helpers/logger.helper', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()
}));

beforeAll(async () => { await setup(); }, 60000);
afterAll(async () => { await teardown(); }, 30000);
afterEach(async () => { await clearCollections(); }, 10000);

describe('Seeder refuses the default admin password on hosted databases', () => {
    const OLD = { ...process.env };
    afterEach(() => { process.env = { ...OLD }; });

    it('skips seeding on a mongodb+srv URI when ADMIN_DEFAULT_PASSWORD is unset', async () => {
        process.env.MONGO_URI = 'mongodb+srv://user:pw@cluster.example.mongodb.net/kwickly';
        delete process.env.ADMIN_DEFAULT_PASSWORD;
        const seedData = require('../helpers/seeder.helper');
        await seedData();
        expect(await Customer.countDocuments({ role: 'ADMIN' })).toBe(0);
    });

    it('seeds an admin on a hosted URI when a password IS provided', async () => {
        process.env.MONGO_URI = 'mongodb+srv://user:pw@cluster.example.mongodb.net/kwickly';
        process.env.ADMIN_DEFAULT_PASSWORD = 'S0me-Strong-Pass!';
        const seedData = require('../helpers/seeder.helper');
        await seedData();
        const admin = await Customer.findOne({ role: 'ADMIN' }).lean();
        expect(admin).toBeTruthy();
        const bcrypt = require('bcryptjs');
        expect(await bcrypt.compare('S0me-Strong-Pass!', admin.password)).toBe(true);
        expect(await bcrypt.compare('admin123', admin.password)).toBe(false);
    });

    it('still seeds on a local (non-Atlas) URI for development', async () => {
        process.env.MONGO_URI = 'mongodb://localhost:27017/kwickly';
        delete process.env.ADMIN_DEFAULT_PASSWORD;
        const seedData = require('../helpers/seeder.helper');
        await seedData();
        expect(await Customer.countDocuments({ role: 'ADMIN' })).toBe(1);
    });
});

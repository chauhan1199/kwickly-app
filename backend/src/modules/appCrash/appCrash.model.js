const mongoose = require('mongoose');

// One row for each different crash of the mobile app, however often it happens. No phone number, name or token is kept.
const AppCrashSchema = new mongoose.Schema({
    key: { type: String, required: true, unique: true }, // the same problem on the same screen has the same key
    message: { type: String, required: true },
    screen: { type: String },
    os: { type: String },
    fatal: { type: Boolean, default: true },
    count: { type: Number, default: 0 },
    firstAt: { type: Date },
    lastAt: { type: Date },
    resolved: { type: Boolean, default: false }, // set by the admin; a new one opens it again
    // From the last time it happened
    stack: { type: String },
    role: { type: String },
    device: { type: String },
    osVersion: { type: String },
    appVersion: { type: String }
});

AppCrashSchema.index({ resolved: 1, lastAt: -1 });
AppCrashSchema.index({ lastAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('AppCrash', AppCrashSchema);

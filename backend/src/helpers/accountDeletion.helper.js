const bcrypt = require('bcryptjs');
const { StatusCodes } = require('http-status-codes');
const { delCache } = require('./redis.helper');

/** Why this MPIN / password does not allow deleting the account: { message, status }, or null when it does */
const mpinProblem = async (user, password) => {
    if (!user.password) return null;
    if (!password || typeof password !== 'string') {
        return { message: 'Password / MPIN is required to delete account', status: StatusCodes.BAD_REQUEST };
    }
    if (await bcrypt.compare(password, user.password)) return null;
    return { message: 'Invalid password', status: StatusCodes.UNAUTHORIZED };
};

/** The records of past jobs and payments stay; the person can no longer sign in and gets no more messages */
const closeAccount = async (user) => {
    user.isDeleted = true;
    user.deletedAt = new Date();
    user.isVerified = false;
    user.isOnline = false;
    user.fcmToken = undefined;
    await user.save();
    await delCache(`session:${user._id}`);
};

module.exports = { mpinProblem, closeAccount };

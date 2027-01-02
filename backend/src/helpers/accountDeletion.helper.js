const bcrypt = require('bcryptjs');
const { StatusCodes } = require('http-status-codes');
const { delCache } = require('./redis.helper');
const { cleanupImage } = require('../services/cloudinary.service');

/** Why this MPIN / password does not allow deleting the account: { message, status }, or null when it does */
const mpinProblem = async (user, password) => {
    if (!user.password) return null;
    if (!password || typeof password !== 'string') {
        return { message: 'Password / MPIN is required to delete account', status: StatusCodes.BAD_REQUEST };
    }
    if (await bcrypt.compare(password, user.password)) return null;
    return { message: 'Invalid password', status: StatusCodes.UNAUTHORIZED };
};

/**
 * The person can no longer sign in and gets no more messages. Their photo and saved addresses are erased for good;
 * name, number, identity documents and the records of past jobs, orders and payments stay.
 */
const closeAccount = async (user) => {
    const photo = user.profileImage;
    user.profileImage = undefined;
    user.addresses = [];
    user.isDeleted = true;
    user.deletedAt = new Date();
    user.isVerified = false;
    user.isOnline = false;
    user.fcmToken = undefined;
    await user.save();
    await Promise.all([delCache(`session:${user._id}`), delCache(`worker_profile:${user._id}`)]);
    // The file itself. Not awaited: the account is already closed, and a slow image service must not hold up the answer.
    cleanupImage(photo, user._id);
};

module.exports = { mpinProblem, closeAccount };

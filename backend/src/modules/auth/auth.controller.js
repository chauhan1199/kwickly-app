const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { StatusCodes } = require('http-status-codes');
const Customer = require('../customer/customer.model');
const catchAsync = require('../../helpers/async.helper');
const { AUTH, COMMON } = require('../../constants/messages');
const { OTP_TTL, OTP_BLOCK_TTL, SESSION_TTL } = require('../../constants/business');
const { successResponse, errorResponse } = require('../../helpers/response.helper');
const { setCache, getCache, delCache, incrCache, delCacheByPattern } = require('../../helpers/redis.helper');

const getJwtSecret = () => process.env.JWT_SECRET; // Read at call time (server.js startup check or test setup)
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

const generateToken = (user) => jwt.sign(
    { id: user._id, role: user.role },
    getJwtSecret(),
    { expiresIn: JWT_EXPIRES_IN }
);

const smsService = require('../../services/sms.service');

const OTP_MAX_ATTEMPTS = process.env.NODE_ENV === 'test' ? 100 : 10;
const MPIN_MAX_ATTEMPTS = 5;

const checkOtpAttempts = async (phone) => {
    const key = `otp_attempts:${phone}`;
    const attempts = await getCache(key);
    return attempts ? parseInt(attempts) : 0;
};

const incrementOtpAttempts = async (phone) => {
    const key = `otp_attempts:${phone}`;
    try {
        await incrCache(key, OTP_BLOCK_TTL);
    } catch (e) {
        // Skip rate limiting attempts instead of failing
    }
};

const resetOtpAttempts = async (phone) => {
    await delCache(`otp_attempts:${phone}`);
};

const getVerifyAttempts = async (scopeKey) => {
    const val = await getCache(`otp_verify_attempts:${scopeKey}`);
    if (typeof val === 'number') return val;
    return (val && typeof val === 'object' && typeof val.verifyCount === 'number') ? val.verifyCount : 0;
};

/**
 * Counts one verification attempt BEFORE the code / MPIN is checked and returns the
 * attempt number. The increment is atomic (INCR), so parallel guesses cannot all read
 * the same stale count and slip past the lockout (the old read-then-write let a burst of
 * N requests count as one failure). Callers block when the returned number exceeds
 * their limit; a successful verification clears the counter.
 */
const beginVerifyAttempt = async (scopeKey) => {
    if (typeof incrCache === 'function') {
        return incrCache(`otp_verify_attempts:${scopeKey}`, OTP_BLOCK_TTL);
    }
    return (await getVerifyAttempts(scopeKey)) + 1;
};

const recordVerifyFailure = async (scopeKey) => {
    // Already counted by beginVerifyAttempt() when atomic counters are available.
    if (typeof incrCache === 'function') return;
    const prev = await getVerifyAttempts(scopeKey);
    await setCache(`otp_verify_attempts:${scopeKey}`, { verifyCount: prev + 1 }, OTP_BLOCK_TTL);
};

const clearVerifyAttempts = async (scopeKey) => {
    await delCache(`otp_verify_attempts:${scopeKey}`);
};

// ─── Controllers ─────────────────────────────────────────────────────────────

exports.checkStatus = catchAsync(async (req, res) => {
    const { phone, role } = req.body;
    const cacheKey = `auth_status:${phone}_${role ? role.toUpperCase() : 'all'}`;
    const cached = await getCache(cacheKey);
    if (cached) {
        return successResponse(res, cached, COMMON.SUCCESS);
    }
    
    // Find all active accounts associated with this mobile number (omit PII on unauthenticated lookup)
    const query = { phone, isDeleted: { $ne: true } };
    if (role) {
        query.role = role.toUpperCase();
    }

    const accounts = await Customer.find(query).select('role password isVerified').lean();

    if (!accounts || accounts.length === 0) {
        const notFoundData = {
            exists: false,
            hasPassword: false,
            hasMpin: false,
            accounts: []
        };
        await setCache(cacheKey, notFoundData, 15);
        return successResponse(res, notFoundData, COMMON.SUCCESS);
    }

    // Determine default/primary account
    let primaryUser = accounts[0];
    if (role) {
        primaryUser = accounts.find(a => a.role === role.toUpperCase()) || accounts[0];
    } else if (accounts.length > 1) {
        // If multiple, prioritize CUSTOMER -> SHOP -> WORKER
        primaryUser = accounts.find(a => a.role === 'CUSTOMER') || accounts[0];
    }

    const accountList = accounts.map(a => ({
        role: a.role,
        hasMpin: !!a.password,
        hasPassword: !!a.password,
        isVerified: !!a.isVerified
    }));

    const resultData = {
        exists: true,
        role: primaryUser.role,
        hasPassword: !!primaryUser.password,
        hasMpin: !!primaryUser.password,
        accounts: accountList,
        singleAccount: accounts.length === 1
    };

    await setCache(cacheKey, resultData, 30);
    return successResponse(res, resultData, COMMON.SUCCESS);
});

exports.sendOTP = catchAsync(async (req, res) => {
    const { phone, method } = req.body;

    // Check if this phone is rate-limited
    const attempts = await checkOtpAttempts(phone);
    if (attempts >= OTP_MAX_ATTEMPTS) {
        return errorResponse(
            res,
            'Too many OTP requests. Please try again in 1 hour.',
            StatusCodes.TOO_MANY_REQUESTS
        );
    }

    await incrementOtpAttempts(phone);

    // WhatsApp when asked for; SMS otherwise, and whenever WhatsApp cannot deliver
    let otp = method === 'WHATSAPP' ? await smsService.sendWhatsAppOTP(phone) : null;
    const channel = otp ? 'WHATSAPP' : 'SMS';
    if (!otp) otp = await smsService.sendOTP(phone);
    if (!otp) return errorResponse(res, AUTH.OTP_NOT_SENT, StatusCodes.SERVICE_UNAVAILABLE);

    // Store OTP in Redis
    await setCache(`otp:${phone}`, otp, OTP_TTL);

    return successResponse(res, { channel }, AUTH.OTP_SENT);
});

exports.verifyOTP = catchAsync(async (req, res) => {
    const { phone, code, role, fcmToken } = req.body;

    const verifyAttempts = await beginVerifyAttempt(`otp_${phone}`);
    if (verifyAttempts > 15) {
        return errorResponse(res, 'Too many invalid OTP attempts. Please try again in 1 hour.', StatusCodes.TOO_MANY_REQUESTS);
    }

    const cached = await getCache(`otp:${phone}`);

    if (!cached || String(cached) !== String(code)) {
        await recordVerifyFailure(`otp_${phone}`);
        return errorResponse(res, AUTH.OTP_INVALID, StatusCodes.BAD_REQUEST);
    }

    // OTP is valid — clean up
    await delCache(`otp:${phone}`);
    await resetOtpAttempts(phone);
    await clearVerifyAttempts(`otp_${phone}`);

    // P0 FIX: Do NOT silently change user role. Each {phone, role} pair is a separate account.
    let user = await Customer.findOne({ phone, role });
    let referralProblem; // a wrong friend's code never stops the sign-up; the app says so

    if (user) {
        if (user.isDeleted) {
            return errorResponse(res, 'Your account has been deleted. Please contact support.', StatusCodes.FORBIDDEN);
        }
        if (user.isSuspended) {
            return errorResponse(res, 'Your account has been deactivated. Please contact support.', StatusCodes.FORBIDDEN);
        }
        await clearVerifyAttempts(`mpin_${user._id}`);
    } else {
        if (!req.body.name) {
            return errorResponse(res, 'Name is required to create a new account.', StatusCodes.BAD_REQUEST);
        }
        // New account for this role
        const payload = { phone, role, name: req.body.name, isVerified: true };
        
        if (role === 'WORKER' || role === 'SHOP') {
            const AppSettings = require('../settings/settings.model');
            let settings = await AppSettings.findOne({ isSingleton: 'CONFIG' }).lean();
            const freeTrialDays = settings?.subscription?.freeTrialDays || 14;
            const trialEndDate = new Date();
            trialEndDate.setDate(trialEndDate.getDate() + freeTrialDays);
            
            payload.subscription = {
                isTrial: true,
                trialEndDate: trialEndDate,
                expiryDate: trialEndDate
            };
        }
        
        user = await Customer.create(payload);

        if (role === 'CUSTOMER' && req.body.referralCode) {
            const { addFriendCode } = require('../../helpers/referral.helper');
            referralProblem = await addFriendCode(user._id, req.body.referralCode).catch(() => 'This referral code could not be added. Please try again in Refer & Earn.');
        }

        if (role === 'SHOP') {
            const Shop = require('../shop/shop.model');
            await Shop.getOrCreateForOwner(user._id, user.name);
        }
    }

    // Save FCM device token if provided (for push notifications)
    if (fcmToken && fcmToken !== user.fcmToken) {
        await Customer.findByIdAndUpdate(user._id, { fcmToken });
        user.fcmToken = fcmToken;
    }

    const token = generateToken(user);

    // BUG FIX B2: Store user object directly — getCache already JSON.parses,
    // so we must NOT double-stringify here.
    const safeUser = user.toObject();
    delete safeUser.password;
    if (safeUser.wallet) {
        delete safeUser.wallet.bankDetails;
        delete safeUser.wallet.upiId;
    }
    await setCache(`session:${user._id}`, safeUser, SESSION_TTL);

    return successResponse(res, {
        token,
        user: safeUser,
        ...(referralProblem ? { referralProblem } : {}),
        isNew: !user.password // Prompt MPIN creation if MPIN is not set
    }, AUTH.OTP_VERIFIED);
});

exports.login = catchAsync(async (req, res) => {
    const { email, phone, password, mpin, role, fcmToken } = req.body;
    const secret = password || mpin;

    let query = email ? { email } : { phone };
    if (role) query.role = role.toUpperCase();
    // Email is only unique per role, and a customer can set any email on their own profile.
    // Email login with no role therefore means the admin console - never "whichever account
    // happens to match first", which a customer could otherwise steer onto their own record.
    else if (email) query.role = 'ADMIN';

    const user = await Customer.findOne(query).select('+password');

    if (!user) {
        const roleLabel = role ? role.toLowerCase() : 'account';
        return errorResponse(res, `No ${roleLabel} account found for this mobile number. Please check your number or register.`, StatusCodes.UNAUTHORIZED);
    }

    if (user.isDeleted) {
        return errorResponse(res, 'Your account has been deleted. Please contact support.', StatusCodes.FORBIDDEN);
    }
    if (user.isSuspended) {
        return errorResponse(res, 'Your account has been deactivated. Please contact support.', StatusCodes.FORBIDDEN);
    }

    if (!user.password) {
        return res.status(StatusCodes.BAD_REQUEST).json({
            success: false,
            mpinNotSet: true,
            message: 'MPIN is not set for this account. Please sign in with OTP.'
        });
    }

    const mpinScope = `mpin_${user._id}`;
    const failedMpinAttempts = await beginVerifyAttempt(mpinScope);
    if (failedMpinAttempts > MPIN_MAX_ATTEMPTS) {
        return errorResponse(
            res,
            'Too many invalid MPIN attempts. Please wait 1 hour or sign in with OTP.',
            StatusCodes.TOO_MANY_REQUESTS
        );
    }

    const isMatch = await bcrypt.compare(secret, user.password);
    if (!isMatch) {
        await recordVerifyFailure(mpinScope);
        const message = user.role === 'ADMIN'
            ? 'Invalid email or password.'
            : 'Invalid 4-digit MPIN. Please try again or sign in with OTP.';
        return errorResponse(res, message, StatusCodes.UNAUTHORIZED);
    }
    await clearVerifyAttempts(mpinScope);

    // Save FCM device token if provided
    if (fcmToken && fcmToken !== user.fcmToken) {
        await Customer.findByIdAndUpdate(user._id, { fcmToken });
        user.fcmToken = fcmToken;
    }

    const token = generateToken(user);

    // Store object directly — not double-stringified
    const userObj = user.toObject();
    delete userObj.password;
    await setCache(`session:${user._id}`, userObj, SESSION_TTL);

    return successResponse(res, {
        token,
        user: userObj
    }, AUTH.LOGIN_SUCCESS);
});

exports.logout = catchAsync(async (req, res) => {
    const token = req.headers.authorization?.split(' ')[1];
    if (token) {
        // Blacklist token until its expiry
        try {
            const decoded = jwt.verify(token, getJwtSecret());
            const ttl = decoded.exp - Math.floor(Date.now() / 1000);
            if (ttl > 0) {
                await setCache(`blacklist:${token}`, '1', ttl);
            }
        } catch (e) {
            // Token may already be invalid — that's fine
        }
        // Clear user session cache
        if (req.user) {
            await delCache(`session:${req.user._id}`);
        }
    }
    return successResponse(res, null, 'Logged out successfully');
});

exports.setPassword = catchAsync(async (req, res) => {
    const { password, mpin } = req.body;
    const secret = password || mpin;
    if (!secret) {
        return errorResponse(res, 'MPIN or password is required', StatusCodes.BAD_REQUEST);
    }
    const hashedPassword = await bcrypt.hash(secret, 12);

    await Customer.findByIdAndUpdate(req.user._id, { password: hashedPassword });

    // Invalidate session cache so new data is reflected
    await delCache(`session:${req.user._id}`);

    return successResponse(res, null, 'MPIN set successfully');
});

exports.getMe = catchAsync(async (req, res) => {
    // req.user is already populated by auth middleware (from Redis or DB)
    const user = await Customer.findById(req.user._id).select('-password').populate('services.category').lean();
    return successResponse(res, user, COMMON.SUCCESS);
});

exports.forgotPassword = catchAsync(async (req, res) => {
    const { phone, role } = req.body;
    const roleScope = (role || 'CUSTOMER').toUpperCase();

    const user = await Customer.findOne({ phone, role: roleScope, isDeleted: { $ne: true } }).lean();
    if (!user) {
        return errorResponse(res, 'No account found with this phone number', StatusCodes.NOT_FOUND);
    }
    if (user.isSuspended) {
        return errorResponse(res, 'Your account has been deactivated. Please contact support.', StatusCodes.FORBIDDEN);
    }

    // Rate limit OTP sends
    const attempts = await checkOtpAttempts(`reset_${roleScope}_${phone}`);
    if (attempts >= OTP_MAX_ATTEMPTS) {
        return errorResponse(res, 'Too many reset requests. Please try again later.', StatusCodes.TOO_MANY_REQUESTS);
    }
    await incrementOtpAttempts(`reset_${roleScope}_${phone}`);

    const otp = await smsService.sendOTP(phone);
    if (!otp) return errorResponse(res, AUTH.OTP_NOT_SENT, StatusCodes.SERVICE_UNAVAILABLE);
    await setCache(`reset_otp:${roleScope}:${phone}`, otp, 300);

    return successResponse(res, null, 'Reset OTP sent successfully');
});

exports.resetPassword = catchAsync(async (req, res) => {
    const { phone, code, newPassword, newMpin, role } = req.body;
    const roleScope = (role || 'CUSTOMER').toUpperCase();
    const secret = newPassword || newMpin;

    const verifyAttempts = await beginVerifyAttempt(`reset_${roleScope}_${phone}`);
    if (verifyAttempts > 15) {
        return errorResponse(res, 'Too many invalid reset attempts. Please try again later.', StatusCodes.TOO_MANY_REQUESTS);
    }

    const cached = await getCache(`reset_otp:${roleScope}:${phone}`);
    if (!cached || String(cached) !== String(code)) {
        await recordVerifyFailure(`reset_${roleScope}_${phone}`);
        return errorResponse(res, 'Invalid or expired reset code', StatusCodes.BAD_REQUEST);
    }

    await delCache(`reset_otp:${roleScope}:${phone}`);
    await resetOtpAttempts(`reset_${roleScope}_${phone}`);
    await clearVerifyAttempts(`reset_${roleScope}_${phone}`);

    const hashedPassword = await bcrypt.hash(secret, 12);
    const user = await Customer.findOneAndUpdate(
        { phone, role: roleScope, isDeleted: { $ne: true }, isSuspended: { $ne: true } },
        { password: hashedPassword },
        { returnDocument: 'after' }
    );

    if (!user) {
        return errorResponse(res, 'User not found', StatusCodes.NOT_FOUND);
    }

    await clearVerifyAttempts(`mpin_${user._id}`);
    await delCache(`session:${user._id}`);

    const token = generateToken(user);
    const safeUser = user.toObject();
    delete safeUser.password;
    if (safeUser.wallet) {
        delete safeUser.wallet.bankDetails;
        delete safeUser.wallet.upiId;
    }
    await setCache(`session:${user._id}`, safeUser, SESSION_TTL);

    return successResponse(res, {
        token,
        user: safeUser
    }, 'MPIN reset successfully');
});

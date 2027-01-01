const { StatusCodes } = require('http-status-codes');
const Customer = require('../customer/customer.model');
const catchAsync = require('../../helpers/async.helper');
const { successResponse, errorResponse } = require('../../helpers/response.helper');
const { delCacheByPattern } = require('../../helpers/redis.helper');
const { triggerDashboardUpdate } = require('../../helpers/socket.helper');
const { mpinProblem, closeAccount } = require('../../helpers/accountDeletion.helper');
const { deleteAccount: deleteCustomer } = require('../customer/customer.controller');

const OWES = 'Your wallet balance is below zero. Please add money first, then delete your account.';

// Each returns a message when something is still open, else closes what belongs to the account
const closeWorker = async (user) => {
    const Job = require('../job/job.model');
    const Quote = require('../quote/quote.model');
    const open = ['ALLOCATED', 'ARRIVING', 'IN_PROGRESS', 'COMPLETED', 'DISPUTED'];
    if (await Job.exists({ workerId: user._id, status: { $in: open } })) {
        return 'You still have a job that is not finished and paid. Please complete it first.';
    }
    if ((user.wallet?.balance || 0) < 0) return OWES;
    await Quote.updateMany({ workerId: user._id, status: 'PENDING' }, { status: 'WITHDRAWN' });
    return null;
};

const closeShop = async (user) => {
    const Shop = require('../shop/shop.model');
    const ShopOrder = require('../shoporder/shoporder.model');
    const shop = await Shop.findOne({ ownerId: user._id });
    if (!shop) return null;
    const open = ['NEW', 'CONFIRMED', 'PACKING', 'OUT_FOR_DELIVERY'];
    if (await ShopOrder.exists({ shopId: shop._id, status: { $in: open } })) {
        return 'You still have open orders. Please deliver or cancel them first.';
    }
    if ((shop.wallet?.balance || 0) < 0) return OWES;
    shop.isDeleted = true;
    shop.deletedAt = new Date();
    shop.isOnline = false;
    await shop.save();
    await delCacheByPattern('*shops_list*');
    return null;
};

// ─── DELETE /api/v1/auth/account (Customer, Worker, Shop) ────────────────────
exports.deleteMyAccount = catchAsync(async (req, res, next) => {
    if (req.user.role === 'CUSTOMER') return deleteCustomer(req, res, next);

    const user = await Customer.findById(req.user._id).select('+password');
    if (!user) return errorResponse(res, 'User not found', StatusCodes.NOT_FOUND);
    const wrong = await mpinProblem(user, req.body?.password);
    if (wrong) return errorResponse(res, wrong.message, wrong.status);

    const open = await (user.role === 'WORKER' ? closeWorker(user) : closeShop(user));
    if (open) return errorResponse(res, open, StatusCodes.CONFLICT);

    await closeAccount(user);
    triggerDashboardUpdate();
    return successResponse(res, null, 'Account deleted successfully');
});

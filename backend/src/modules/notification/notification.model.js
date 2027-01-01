const mongoose = require('mongoose');

const NotificationSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Customer',
        required: false // If null, it's a broadcast
    },
    title: {
        type: String,
        required: true
    },
    message: {
        type: String,
        required: true
    },
    type: {
        type: String,
        enum: ['BROADCAST', 'DIRECT', 'SYSTEM', 'ADMIN_ACTIVITY'],
        default: 'BROADCAST'
    },
    action: {
        type: String,
        enum: ['CREATE', 'UPDATE', 'DELETE', 'TOGGLE_STATUS', 'KYC', 'PAYOUT',
               'WALLET_CREDIT', 'WALLET_DEBIT', 'WALLET_UPDATE', 'IMPERSONATE', 'SETTLE',
               'BROADCAST', 'SYSTEM', 'OTHER', 'JOB_CREATED', 'JOB_UPDATED',
               'JOB_CANCELLED', 'QUOTE_RECEIVED', 'ORDER_PLACED', 'ORDER_UPDATED',
               'ORDER_CANCELLED', 'ORDER_DELIVERED', 'TOPUP', 'RATING_RECEIVED',
               'EXTEND_SUBSCRIPTION', 'SUBSCRIPTION_EXPIRING', 'SUBSCRIPTION_EXPIRED',
               'NEW_JOB', 'DIRECT_JOB_REQUEST'],
        default: 'OTHER'
    },
    entityType: {
        type: String,
        enum: ['CUSTOMER', 'WORKER', 'SHOP', 'JOB', 'ORDER', 'PAYOUT',
               'WALLET', 'KYC', 'CATEGORY', 'PROMOTION', 'PRODUCT',
               'SETTINGS', 'BANNER', 'PROMO', 'DISPUTE', 'SUBSCRIPTION', 'OTHER']
    },
    entityId: {
        type: mongoose.Schema.Types.ObjectId
    },
    performedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Customer'
    },
    targetRole: {
        type: String,
        enum: ['ALL', 'ADMIN', 'CUSTOMER', 'WORKER', 'SHOP', 'SHOP_OWNER'],
        default: 'ALL'
    },
    readBy: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Customer'
    }],
    deletedBy: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Customer'
    }]
}, { timestamps: true });

NotificationSchema.index({ type: 1, targetRole: 1, createdAt: -1 });
NotificationSchema.index({ type: 1, action: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, type: 1, deletedBy: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, readBy: 1 });

module.exports = mongoose.model('Notification', NotificationSchema);

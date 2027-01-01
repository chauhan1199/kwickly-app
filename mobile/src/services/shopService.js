import api from './api';
import { withErrorHandling } from '../utils/apiHandler';

export const shopService = {
  getShops: (params) =>
    withErrorHandling(() => api.get('/shops', { params })),

  getShopById: (id) =>
    withErrorHandling(() => api.get(`/shops/${id}`)),

  getMyShops: () =>
    withErrorHandling(() => api.get('/shops/my')),

  getMyShop: () =>
    withErrorHandling(() => api.get('/shops/my')),

  createShop: (data) =>
    withErrorHandling(() => api.post('/shops', data)),

  deleteShop: () =>
    withErrorHandling(() => api.delete('/shops/my')),

  deleteMyShop: () =>
    withErrorHandling(() => api.delete('/shops/my')),

  updateMyShop: (data) =>
    withErrorHandling(() => api.patch('/shops/my', data)),

  updateOwnerName: (name) =>
    withErrorHandling(() => api.patch('/shops/my/owner', { name })),

  setPrimaryPayoutMethod: (id) =>
    withErrorHandling(() => api.patch(`/shops/my/payout-methods/${id}/primary`)),

  withdraw: (amount, payoutMethod) =>
    withErrorHandling(() => api.post('/shops/my/withdraw', { amount, payoutMethod })),

  topUp: (amount, paymentDetails) =>
    withErrorHandling(() => api.post('/wallet/topup', { amount, paymentDetails })),

  // UPI → PENDING_VERIFICATION (admin verifies UTR); WALLET → instant activation
  subscribePlan: ({ planId, paymentMethod = 'UPI', utrNumber, targetRole = 'SHOP' } = {}) =>
    withErrorHandling(() => api.post('/subscriptions/subscribe', { planId, paymentMethod, utrNumber, targetRole })),

  updateDeliveryConfig: (shopId, config) =>
    withErrorHandling(() => api.patch(`/shops/${shopId}/delivery-config`, config)),

  updateOrderStatus: (orderId, status, otp, note, deliveryStaffId) =>
    withErrorHandling(() => api.patch(`/shoporders/${orderId}/status`, { status, otp, note, deliveryStaffId })),

  // Customer: issue a fresh delivery OTP (old one expired or locked by wrong attempts)
  regenerateDeliveryOtp: (orderId) =>
    withErrorHandling(() => api.post(`/shoporders/${orderId}/delivery-otp`)),

  getDeliveryStaff: () =>
    withErrorHandling(() => api.get('/delivery-staff')),

  addDeliveryStaff: (data) =>
    withErrorHandling(() => api.post('/delivery-staff', data)),

  removeDeliveryStaff: (staffId) =>
    withErrorHandling(() => api.delete(`/delivery-staff/${staffId}`)),


  cancelOrder: (orderId) =>
    withErrorHandling(() => api.post(`/shoporders/${orderId}/cancel`)),

  getProducts: (shopId, search) =>
    withErrorHandling(() => api.get('/products', { params: { shopId, search } })),

  getShopProducts: () =>
    withErrorHandling(() => api.get('/products/shop')),

  createProduct: (data) =>
    withErrorHandling(() => api.post('/products', data)),

  updateProduct: (id, data) =>
    withErrorHandling(() => api.patch(`/products/${id}`, data)),

  addProduct: (data) =>
    withErrorHandling(() => api.post('/products', data)),

  deleteProduct: (id) =>
    withErrorHandling(() => api.delete(`/products/${id}`)),

  placeOrder: (orderData) =>
    withErrorHandling(() => api.post('/shoporders', orderData)),

  getCustomerOrders: () =>
    withErrorHandling(() => api.get('/shoporders/customer')),

  getShopOrders: (status, page = 1) =>
    withErrorHandling(() => api.get('/shoporders/shop', { params: { status, page } })),

  // For the sales totals: every page, up to 2,000 orders
  getAllShopOrders: async () => {
    const orders = [];
    for (let page = 1; page <= 20; page += 1) {
      const data = (await shopService.getShopOrders('DELIVERED', page))?.data?.data;
      const list = Array.isArray(data) ? data : data?.orders;
      orders.push(...(Array.isArray(list) ? list : []));
      if (!(data?.totalPages > page)) break;
    }
    return orders;
  },

  getOrderById: (id) =>
    withErrorHandling(() => api.get(`/shoporders/${id}`)),

  getOrderInvoice: (id) =>
    withErrorHandling(() => api.get(`/shoporders/${id}/invoice`)),

  getNotifications: () =>
    withErrorHandling(() => api.get('/notifications/my')),

  getMyNotifications: () =>
    withErrorHandling(() => api.get('/notifications/my')),

  markNotificationRead: (id) =>
    withErrorHandling(() => api.patch(`/notifications/${id}/read`)),

  markAllNotificationsRead: () =>
    withErrorHandling(() => api.patch('/notifications/read-all')),

  getWalletBalance: () =>
    withErrorHandling(() => api.get('/wallet/balance')),

  withdrawFromWallet: (amount, payoutMethod) =>
    withErrorHandling(() => api.post('/wallet/withdraw', { amount, payoutMethod })),

  topupWallet: (amount, paymentDetails) =>
    withErrorHandling(() => api.post('/wallet/topup', { amount, paymentDetails })),

  addPayoutMethod: (data) =>
    withErrorHandling(() => api.post('/shops/my/payout-methods', data)),

  deletePayoutMethod: (id) =>
    withErrorHandling(() => api.delete(`/shops/my/payout-methods/${id}`)),

  getSettings: () =>
    withErrorHandling(() => api.get('/settings/public')),

  getPublicSettings: () =>
    withErrorHandling(() => api.get('/settings/public')),

  uploadChatImage: (data) =>
    withErrorHandling(() => api.post('/chat/upload-base64', data)),

  uploadBase64: (data) =>
    withErrorHandling(() => api.post('/chat/upload-base64', data)),

  uploadKycDocument: (data) =>
    withErrorHandling(() => api.post('/shops/my/kyc/documents', data)),

  removeKycDocument: (index) =>
    withErrorHandling(() => api.delete(`/shops/my/kyc/documents/${index}`)),
};

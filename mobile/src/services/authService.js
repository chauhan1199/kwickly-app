import api from './api';
import { withErrorHandling, handleResponse } from '../utils/apiHandler';

export const authService = {
  sendOtp: (phone, role, method = 'SMS') =>
    withErrorHandling(() => api.post('/auth/send-otp', { phone, role, method })),

  verifyOtp: (phone, otp, role, name) =>
    withErrorHandling(() => api.post('/auth/verify-otp', { phone, code: otp, role, name })),

  checkStatus: (phone, role) =>
    withErrorHandling(() => api.post('/auth/check-status', { phone, ...(role ? { role } : {}) })),

  login: (phone, passwordOrMpin, role) =>
    withErrorHandling(() => api.post('/auth/login', { 
      phone, 
      password: passwordOrMpin,
      mpin: passwordOrMpin, 
      ...(role ? { role } : {})
    })),

  loginWithMpin: (phone, roleOrMpin, maybeMpin) => {
    let role = null;
    let mpin = null;
    if (maybeMpin !== undefined) {
      if (typeof roleOrMpin === 'string' && ['CUSTOMER', 'WORKER', 'SHOP', 'ADMIN'].includes(roleOrMpin.toUpperCase())) {
        role = roleOrMpin;
        mpin = maybeMpin;
      } else {
        mpin = roleOrMpin;
        role = maybeMpin;
      }
    } else {
      mpin = roleOrMpin;
    }
    return withErrorHandling(() => api.post('/auth/login', {
      phone,
      password: mpin,
      mpin: mpin,
      ...(role ? { role: role.toUpperCase() } : {})
    }));
  },

  setMpin: async (mpin, token) => {
    try {
      const response = await api.post('/auth/set-mpin', { mpin }, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      return handleResponse(response);
    } catch (error) {
      console.error('[Auth] Set MPIN failed:', error);
      throw error;
    }
  },

  setPassword: async (password, token) => {
    try {
      const response = await api.post('/auth/set-password', { password, mpin: password }, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      return handleResponse(response);
    } catch (error) {
      console.error('[Auth] Set password failed:', error);
      throw error;
    }
  },

  getProfile: () =>
    withErrorHandling(() => api.get('/auth/me')),

  logout: () =>
    withErrorHandling(() => api.post('/auth/logout')),

  forgotMpin: (phone, role) =>
    withErrorHandling(() => api.post('/auth/forgot-mpin', { phone, role })),

  forgotPassword: (phone, role) =>
    withErrorHandling(() => api.post('/auth/forgot-password', { phone, role })),

  resetMpin: async (phone, code, newMpin, role) => {
    try {
      const response = await api.post('/auth/reset-mpin', { phone, code, newMpin, role });
      return handleResponse(response);
    } catch (error) {
      console.error('[Auth] Reset MPIN failed:', error);
      throw error;
    }
  },

  resetPassword: async (phone, code, newPassword, role) => {
    try {
      const response = await api.post('/auth/reset-password', { phone, code, newPassword, role });
      return handleResponse(response);
    } catch (error) {
      console.error('[Auth] Reset password failed:', error);
      throw error;
    }
  },

  deleteAccount: (mpin) =>
    withErrorHandling(() => api.delete('/auth/account', { data: { password: mpin } })),

  resetPasswordWithOtp: (phone, code, newPassword, role) =>
    authService.resetPassword(phone, code, newPassword, role),

  resetMpinWithOtp: (phone, code, newMpin, role) =>
    authService.resetMpin(phone, code, newMpin, role),
};

export default authService;

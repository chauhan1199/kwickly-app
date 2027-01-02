import api from './api';
import { withErrorHandling } from '../utils/apiHandler';

export const jobService = {
  /** The usual price near a place: { low, high, jobs }, or null when too few jobs were done there */
  getPriceGuide: (params) =>
    withErrorHandling(() => api.get('/jobs/price-guide', { params })),
  createJob: (jobData) =>
    withErrorHandling(() => api.post('/jobs', jobData)),

  getMyJobs: (status) =>
    withErrorHandling(() => api.get('/jobs/my', { params: { status } })),

  getActiveJob: () =>
    withErrorHandling(() => api.get('/customers/jobs/active')),

  getAvailableJobs: (params) =>
    withErrorHandling(() => api.get('/jobs', { params })),

  getJobById: (id) =>
    withErrorHandling(() => api.get(`/jobs/${id}`)),

  completeJob: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/complete`, data)),

  arriveJob: (id) =>
    withErrorHandling(() => api.post(`/jobs/${id}/arrive`)),

  rateJob: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/rate`, data)),

  reportPartialPayment: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/report-partial-payment`, data)),

  rateCustomer: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/rate-customer`, data)),

  startJob: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/start`, data)),

  payForJob: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/pay`, data)),

  requestCashPayment: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/request-cash-payment`, data)),

  confirmCashPayment: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/confirm-cash-payment`, data)),

  cancelCashPayment: (id) =>
    withErrorHandling(() => api.post(`/jobs/${id}/cancel-cash-payment`)),

  // Before a worker is hired this changes the time; after that it asks the other side
  reschedule: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/reschedule`, data)),

  respondReschedule: (id, data) =>
    withErrorHandling(() => api.post(`/jobs/${id}/reschedule/respond`, data)),

  saveWorkPhotos: (id, data) =>
    withErrorHandling(() => api.patch(`/jobs/${id}/work-photos`, data)),

  getJobReceipt: (id) =>
    withErrorHandling(() => api.get(`/customers/jobs/${id}/receipt`)),

  getAvailableJobsForWorker: () =>
    withErrorHandling(() => api.get('/jobs/available')),

  getWorkerJobs: (status) =>
    withErrorHandling(() => api.get('/jobs/worker', { params: { status } })),

  placeQuote: (quoteData) =>
    withErrorHandling(() => api.post('/quotes', quoteData)),

  getQuotesForJob: (jobId) =>
    withErrorHandling(() => api.get(`/quotes/job/${jobId}`)),

  getMyQuotes: (status) =>
    withErrorHandling(() => api.get('/quotes/worker', { params: { status } })),

  getWorkerQuotes: () =>
    withErrorHandling(() => api.get('/quotes/worker')),

  withdrawQuote: (id) =>
    withErrorHandling(() => api.patch(`/quotes/${id}/withdraw`)),

  /** payable: the total shown to the customer; the server refuses when it has changed */
  acceptQuote: (id, payable) =>
    withErrorHandling(() => api.patch(`/quotes/${id}/accept`, payable ? { payable } : undefined)),

  cancelJob: (id) =>
    withErrorHandling(() => api.patch(`/jobs/${id}/cancel`)),


  uploadMedia: (formData) =>
    withErrorHandling(() =>
      api.post('/jobs/upload-media', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        transformRequest: (data) => data,
      })
    ),

  getCategories: (params) =>
    withErrorHandling(() => api.get('/categories', { params })),

  getCategoryById: (categoryId) =>
    withErrorHandling(() => api.get(`/categories/${categoryId}`)),

  uploadChatImage: (formData) =>
    withErrorHandling(() => api.post('/chat/upload-image', formData)),
};

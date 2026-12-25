const API_BASE = '/api';

/**
 * Fetch wrapper supporting JSON requests and HTTP-only cookies
 */
async function request(endpoint, options = {}) {
  const defaultHeaders = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: defaultHeaders,
    credentials: 'include' // Always sends HTTP-only auth cookie
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(data.message || `Request failed with status ${response.status}`);
    error.statusCode = response.status;
    error.code = data.code;
    error.data = data;
    throw error;
  }

  return data;
}

export const api = {
  // Public Catalog & Package Management
  getServices: (category) => request(`/catalog/services${category ? `?category=${category}` : ''}`),
  getPackages: (eventType) => request(`/catalog/packages${eventType ? `?eventType=${eventType}` : ''}`),
  getPackageById: (id) => request(`/catalog/packages/${id}`),
  createPackage: (packageData) => request('/catalog/packages', { method: 'POST', body: JSON.stringify(packageData) }),
  updatePackage: (id, packageData) => request(`/catalog/packages/${id}`, { method: 'PUT', body: JSON.stringify(packageData) }),
  deletePackage: (id) => request(`/catalog/packages/${id}`, { method: 'DELETE' }),
  getGallery: () => request('/catalog/gallery'),
  getReviews: () => request('/catalog/reviews'),

  // Auth
  login: (credentials) => request('/auth/login', { method: 'POST', body: JSON.stringify(credentials) }),
  register: (userData) => request('/auth/register', { method: 'POST', body: JSON.stringify(userData) }),
  getCurrentUser: () => request('/auth/me'),
  updateProfile: (profileData) => request('/auth/profile', { method: 'PUT', body: JSON.stringify(profileData) }),
  changePassword: (passwordData) => request('/auth/change-password', { method: 'PUT', body: JSON.stringify(passwordData) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  verifyEmail: (token) => request('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) }),
  resendVerification: (email) => request('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email }) }),

  // Dashboard Aggregates (Role-scoped)
  getDashboardSummary: () => request('/dashboard/summary'),

  // Bookings
  createBooking: (bookingData) => request('/bookings', { method: 'POST', body: JSON.stringify(bookingData) }),
  getMyBookings: () => request('/bookings/my'),
  getBookings: () => request('/bookings/my'),
  getAllBookings: (filters = '') => request(`/bookings${filters}`),
  getBookingById: (id) => request(`/bookings/${id}`),
  getBookingAvailability: (id) => request(`/bookings/${id}/availability`),
  requestMissingInfo: (id, data) =>
    request(`/bookings/${id}/request-info`, { method: 'POST', body: JSON.stringify(data) }),
  addInternalNote: (id, content) =>
    request(`/bookings/${id}/internal-notes`, { method: 'POST', body: JSON.stringify({ content }) }),
  confirmBooking: (id, data = {}) =>
    request(`/bookings/${id}/confirm`, { method: 'POST', body: JSON.stringify(data) }),
  updateBookingStatus: (id, status, reason) =>
    request(`/bookings/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason }) }),
  claimBooking: (id, payload = {}) =>
    request(`/bookings/${id}/claim`, { method: 'POST', body: JSON.stringify(payload) }),
  assignCoordinator: (id, coordinatorId, reason) =>
    request(`/bookings/${id}/assign`, { method: 'PATCH', body: JSON.stringify({ coordinatorId, reason }) }),
  reassignBooking: (id, coordinatorId, reason) =>
    request(`/bookings/${id}/assign`, { method: 'PATCH', body: JSON.stringify({ coordinatorId, reason }) }),
  getAssignmentHistory: (id) =>
    request(`/bookings/${id}/assignment-history`),
  addBookingCollaborator: (id, data) =>
    request(`/bookings/${id}/collaborators`, { method: 'POST', body: JSON.stringify(data) }),
  removeBookingCollaborator: (id, staffId) =>
    request(`/bookings/${id}/collaborators/${staffId}`, { method: 'DELETE' }),
  getActiveCoordinators: () =>
    request('/bookings/meta/coordinators'),
  updateEventSchedule: (id, data) =>
    request(`/bookings/${id}/schedule`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Consultations
  getConsultationSlots: (date, coordinatorId) =>
    request(`/consultations/slots?date=${date}${coordinatorId ? `&coordinatorId=${coordinatorId}` : ''}`),
  getConsultations: (filters = '') => request(`/consultations${filters}`),
  getConsultationById: (id) => request(`/consultations/${id}`),
  generateGoogleMeetLink: () => request('/consultations/google-meet/generate-link'),
  scheduleConsultation: (data) => request('/consultations', { method: 'POST', body: JSON.stringify(data) }),
  updateConsultation: (id, data) => request(`/consultations/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  recordConsultationOutcome: (id, data) =>
    request(`/consultations/${id}/outcome`, { method: 'POST', body: JSON.stringify(data) }),
  addConsultationNote: (id, data) => request(`/consultations/${id}/notes`, { method: 'POST', body: JSON.stringify(data) }),
  addConsultationTask: (id, data) => request(`/consultations/${id}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  toggleConsultationTask: (taskId, isCompleted) => request(`/consultations/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify({ isCompleted }) }),

  // Quotations
  getQuotations: (filters = '') => request(`/quotations${filters}`),
  getQuotationById: (id) => request(`/quotations/${id}`),
  acceptQuotation: (id, note) => request(`/quotations/${id}/accept`, { method: 'POST', body: JSON.stringify({ note }) }),
  rejectQuotation: (id, reason, requestChanges = true) =>
    request(`/quotations/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason, requestChanges }) }),
  createQuotation: (data) => request('/quotations', { method: 'POST', body: JSON.stringify(data) }),
  updateDraftQuotation: (id, data) => request(`/quotations/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  sendQuotation: (id) => request(`/quotations/${id}/send`, { method: 'POST' }),
  reviseQuotation: (id, data) => request(`/quotations/${id}/revise`, { method: 'POST', body: JSON.stringify(data) }),

  // Contracts
  createContract: (data) => request('/contracts', { method: 'POST', body: JSON.stringify(data) }),
  getContracts: (filters = '') => request(`/contracts${filters}`),
  getContractById: (id) => request(`/contracts/${id}`),
  getContractTemplates: () => request('/contracts/templates'),
  sendContract: (id) => request(`/contracts/${id}/send`, { method: 'POST' }),
  signContract: (id, payload) =>
    request(`/contracts/${id}/sign`, {
      method: 'POST',
      body: JSON.stringify(typeof payload === 'string' ? { signatureEvidence: payload } : payload)
    }),
  createContractAmendment: (id, data) => request(`/contracts/${id}/amendments`, { method: 'POST', body: JSON.stringify(data) }),
  acceptContractAmendment: (amendmentId) => request(`/contracts/amendments/${amendmentId}/accept`, { method: 'POST' }),
  getContractPdfUrl: (id) => `/api/contracts/${id}/pdf`,

  // Finance & Payments
  submitPayment: (paymentData) => request('/finance/payments', { method: 'POST', body: JSON.stringify(paymentData) }),
  getMyPayments: () => request('/finance/payments/my'),
  getAllPayments: (filters = '') => {
    if (typeof filters === 'string') return request(`/finance/payments${filters}`);
    const qs = filters ? new URLSearchParams(filters).toString() : '';
    return request(`/finance/payments${qs ? `?${qs}` : ''}`);
  },
  getPaymentById: (id) => request(`/finance/payments/${id}`),
  getReceiptByNumber: (receiptNumber) => request(`/finance/receipts/${encodeURIComponent(receiptNumber)}`),
  getFinancialSummary: (bookingId) => request(`/finance/bookings/${bookingId}/summary`),
  verifyPayment: (id, isApproved, extra = {}) => {
    const payload = typeof extra === 'string'
      ? { isApproved, notes: extra }
      : { isApproved, rejectionReason: extra.rejectionReason, notes: extra.notes };
    return request(`/finance/payments/${id}/verify`, { method: 'POST', body: JSON.stringify(payload) });
  },
  issueReceipt: (paymentId) => request(`/finance/payments/${paymentId}/receipt`, { method: 'POST' }),
  processRefund: (data) => request('/finance/refunds', { method: 'POST', body: JSON.stringify(data) }),
  getRefundsAndAdjustments: (filters = '') => {
    if (typeof filters === 'string') return request(`/finance/refunds${filters}`);
    const qs = filters ? new URLSearchParams(filters).toString() : '';
    return request(`/finance/refunds${qs ? `?${qs}` : ''}`);
  },
  createRefundRequest: (data) => request('/finance/refunds', { method: 'POST', body: JSON.stringify(data) }),
  approveRefund: (id) => request(`/finance/refunds/${id}/approve`, { method: 'POST' }),
  rejectRefund: (id, rejectionReason) =>
    request(`/finance/refunds/${id}/reject`, { method: 'POST', body: JSON.stringify({ rejectionReason }) }),
  processRefundExecution: (id, data = {}) =>
    request(`/finance/refunds/${id}/process`, { method: 'POST', body: JSON.stringify(data) }),
  createFinancialAdjustment: (data) =>
    request('/finance/adjustments', { method: 'POST', body: JSON.stringify(data) }),
  getOutstandingBalances: (filters = '') => {
    if (typeof filters === 'string') return request(`/finance/balances${filters}`);
    const qs = filters ? new URLSearchParams(filters).toString() : '';
    return request(`/finance/balances${qs ? `?${qs}` : ''}`);
  },
  sendPaymentReminder: (bookingId, data = {}) =>
    request(`/finance/balances/${bookingId}/remind`, { method: 'POST', body: JSON.stringify(data) }),
  getFinancialReports: (filters = '') => {
    if (typeof filters === 'string') return request(`/finance/reports${filters}`);
    const qs = filters ? new URLSearchParams(filters).toString() : '';
    return request(`/finance/reports${qs ? `?${qs}` : ''}`);
  },

  // Chapa Payment Gateway (TEST MODE EXCLUSIVELY)
  getPaymentContext: (bookingId) => request(`/payments/context/${bookingId}`),
  initializeChapaPayment: (data) =>
    request('/payments/chapa/initialize', { method: 'POST', body: JSON.stringify(data) }),
  verifyChapaPayment: (txRef) => request(`/payments/chapa/verify/${encodeURIComponent(txRef)}`),

  // Operations - Inventory
  getInventoryItems: () => request('/operations/inventory/items'),
  createInventoryItem: (itemData) => request('/operations/inventory/items', { method: 'POST', body: JSON.stringify(itemData) }),
  updateInventoryItem: (id, updateData) =>
    request(`/operations/inventory/items/${id}`, { method: 'PATCH', body: JSON.stringify(updateData) }),
  deleteInventoryItem: (id) =>
    request(`/operations/inventory/items/${id}`, { method: 'DELETE' }),
  getInventoryReservations: (status) =>
    request(`/operations/inventory/reservations${status ? `?status=${status}` : ''}`),

  // Operations - Staff Tasks
  getTasks: (params) => {
    if (typeof params === 'string') return request(`/operations/tasks${params ? `?status=${params}` : ''}`);
    const qs = params ? new URLSearchParams(params).toString() : '';
    return request(`/operations/tasks${qs ? `?${qs}` : ''}`);
  },
  createTask: (taskData) => request('/operations/tasks', { method: 'POST', body: JSON.stringify(taskData) }),
  updateTask: (id, data) => request(`/operations/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteTask: (id) => request(`/operations/tasks/${id}`, { method: 'DELETE' }),
  updateTaskStatus: (id, status) =>
    request(`/operations/tasks/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  addTaskProgressNote: (taskId, note) =>
    request(`/operations/tasks/${taskId}/notes`, { method: 'POST', body: JSON.stringify({ note }) }),
  createTaskIncident: (taskId, data) =>
    request(`/operations/tasks/${taskId}/incidents`, { method: 'POST', body: JSON.stringify(data) }),
  getMyStaffEvents: () => request('/operations/staff/my-events'),
  getMyStaffSchedule: () => request('/operations/staff/my-schedule'),

  // Operations - Partners
  getPartners: () => request('/operations/partners'),
  createPartner: (data) => request('/operations/partners', { method: 'POST', body: JSON.stringify(data) }),
  updatePartner: (id, data) =>
    request(`/operations/partners/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  addPartnerService: (partnerId, data) =>
    request(`/operations/partners/${partnerId}/services`, { method: 'POST', body: JSON.stringify(data) }),
  updatePartnerAssignmentStatus: (assignmentId, status) =>
    request(`/operations/partners/assignments/${assignmentId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  getBookingPartners: (bookingId) => request(`/operations/bookings/${bookingId}/partners`),
  assignBookingPartner: (bookingId, data) =>
    request(`/operations/bookings/${bookingId}/partners`, { method: 'POST', body: JSON.stringify(data) }),

  // Operations - Staff & Milestones
  getBookingStaff: (bookingId) => request(`/operations/bookings/${bookingId}/staff`),
  assignBookingStaff: (bookingId, data) =>
    request(`/operations/bookings/${bookingId}/staff`, { method: 'POST', body: JSON.stringify(data) }),
  getAllMilestones: () => request('/operations/milestones'),
  getBookingMilestones: (bookingId) => request(`/operations/bookings/${bookingId}/milestones`),
  addBookingMilestone: (bookingId, data) =>
    request(`/operations/bookings/${bookingId}/milestones`, { method: 'POST', body: JSON.stringify(data) }),
  updateMilestone: (id, data) =>
    request(`/operations/milestones/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteMilestone: (id) =>
    request(`/operations/milestones/${id}`, { method: 'DELETE' }),
  completeEvent: (bookingId) =>
    request(`/operations/bookings/${bookingId}/complete`, { method: 'POST' }),

  // Staff & Admin Settings
  getStaffMembers: () => request('/operations/staff'),
  updateStaffRole: (id, data) => request(`/operations/staff/${id}/role`, { method: 'PATCH', body: JSON.stringify(data) }),
  getCompanySettings: () => request('/operations/settings'),
  updateCompanySettings: (data) => request('/operations/settings', { method: 'PATCH', body: JSON.stringify(data) }),
  getAuditLogs: (limit = 20, page = 1) => request(`/operations/audit-logs?limit=${limit}&page=${page}`),

  // Reviews
  getMyReviews: (params = '') => request(`/reviews/my${params ? `?${params}` : ''}`),
  submitReview: (reviewData) => request('/reviews', { method: 'POST', body: JSON.stringify(reviewData) }),
  approveReview: (id) => request(`/reviews/${id}/approve`, { method: 'PATCH' }),

  // Messaging & Event Dispatch
  getConversations: () => request('/messages/conversations'),
  getConversationById: (id) => request(`/messages/conversations/${id}`),
  sendMessage: (conversationId, data) =>
    request(`/messages/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  startConversation: (data) =>
    request('/messages/conversations', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  // Notifications
  getNotifications: (status) => request(`/notifications${status ? `?status=${status}` : ''}`),
  markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () => request('/notifications/read-all', { method: 'PATCH' }),

  // Executive Administration Portal
  getAdminDashboard: () => request('/admin/dashboard'),
  getAdminBookings: (params = '') => request(`/admin/bookings${params}`),
  getAdminEvents: (params = '') => request(`/admin/events${params}`),
  getAdminFinance: () => request('/admin/finance'),
  getAdminEmployees: (params = '') => request(`/admin/employees${params}`),
  createEmployee: (data) => request('/admin/employees', { method: 'POST', body: JSON.stringify(data) }),
  updateEmployee: (id, data) => request(`/admin/employees/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  getAdminPartners: () => request('/admin/partners'),
  getAdminReports: (params = '') => request(`/admin/reports${params}`),
  getAdminAuditLogs: (params = '') => request(`/admin/audit-logs${params}`),
  getAdminSettings: () => request('/admin/settings'),
  updateAdminSettings: (data) => request('/admin/settings', { method: 'PATCH', body: JSON.stringify(data) }),

  // Management Approvals
  getApprovals: (params = '') => request(`/approvals${params}`),
  getApprovalById: (id) => request(`/approvals/${id}`),
  createApproval: (data) => request('/approvals', { method: 'POST', body: JSON.stringify(data) }),
  decideApproval: (id, data) => request(`/approvals/${id}/decision`, { method: 'PATCH', body: JSON.stringify(data) }),
  addApprovalComment: (id, data) => request(`/approvals/${id}/comments`, { method: 'POST', body: JSON.stringify(data) })
};

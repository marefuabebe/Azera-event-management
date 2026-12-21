const express = require('express');
const router = express.Router();
const FinanceController = require('../controllers/financeController');
const { authenticate, requireRole, requireVerifiedEmail } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

router.use(authenticate);

// Payment submission & customer queries
router.post('/payments', requireRole(ROLES.CUSTOMER), requireVerifiedEmail, FinanceController.submitPayment);
router.get('/payments/my', FinanceController.getMyPayments);
router.get(
  '/bookings',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  FinanceController.getBookingsPaymentsOverview
);
router.get(
  '/bookings/:bookingId/details',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  FinanceController.getBookingPaymentDetails
);
router.get('/bookings/:bookingId/summary', FinanceController.getBookingFinancialSummary);

// Finance Officers & Admin Director operations
router.get(
  '/payments',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR),
  FinanceController.getAllPayments
);

router.get(
  '/payments/:id',
  FinanceController.getPaymentById
);

router.get(
  '/receipts/:receiptNumber',
  FinanceController.getReceiptByNumber
);

router.post(
  '/payments/:id/verify',
  requireRole(ROLES.FINANCE),
  FinanceController.verifyPayment
);

router.post(
  '/payments/:id/receipt',
  requireRole(ROLES.FINANCE),
  FinanceController.generateReceipt
);

router.get(
  '/payments/:id/receipt/pdf',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR, ROLES.CUSTOMER),
  FinanceController.downloadReceiptPdf
);

// Refunds & Financial Adjustments
router.get(
  '/refunds',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR),
  FinanceController.getAllRefundsAndAdjustments
);

router.post(
  '/refunds',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  FinanceController.createRefundRequest
);

router.post(
  '/refunds/:id/approve',
  requireRole(ROLES.ADMIN_DIRECTOR, ROLES.FINANCE),
  FinanceController.approveRefund
);

router.post(
  '/refunds/:id/reject',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  FinanceController.rejectRefund
);

router.post(
  '/refunds/:id/process',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  FinanceController.processRefundExecution
);

router.post(
  '/adjustments',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  FinanceController.createFinancialAdjustment
);

// Outstanding Balances & Customer Reminders
router.get(
  '/balances',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR),
  FinanceController.getOutstandingBalances
);

router.post(
  '/balances/:bookingId/remind',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  FinanceController.sendPaymentReminder
);

// Financial Reports & Analytics (Finance Officers & Managing Director)
router.get(
  '/reports',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  FinanceController.getFinancialReports
);

module.exports = router;

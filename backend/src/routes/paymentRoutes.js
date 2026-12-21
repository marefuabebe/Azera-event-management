const express = require('express');
const router = express.Router();
const PaymentController = require('../controllers/paymentController');
const { authenticate, requireRole, requireVerifiedEmail } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

// 1. PUBLIC WEBHOOK (No cookie auth; verified via HMAC SHA256 signature)
router.post('/chapa/webhook', PaymentController.handleChapaWebhook);

// 2. AUTHENTICATED ROUTES
router.use(authenticate);

// Get payment context: contract amounts, paid so far, stage due now, test status
router.get('/context/:bookingId', PaymentController.getPaymentContext);

// Initialize Chapa Hosted Checkout session (TEST MODE ONLY)
router.post(
  '/chapa/initialize',
  requireRole(ROLES.CUSTOMER),
  requireVerifiedEmail,
  PaymentController.initializeChapaPayment
);

// Verify Chapa transaction with gateway server
router.get('/chapa/verify/:txRef', PaymentController.verifyChapaPayment);

module.exports = router;

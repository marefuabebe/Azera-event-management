const express = require('express');
const router = express.Router();
const QuotationController = require('../controllers/quotationController');
const { authenticate, requireRole, requireVerifiedEmail } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

router.use(authenticate);

// 1. Create initial quotation (DRAFT or SENT)
router.post(
  '/',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  QuotationController.createQuotation
);

// 2. Update existing DRAFT quotation
router.patch(
  '/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  QuotationController.updateDraftQuotation
);

// 3. Issue / Send DRAFT quotation to customer
router.post(
  '/:id/send',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  QuotationController.sendQuotation
);

// 4. Create revised version of an existing quotation
router.post(
  '/:id/revise',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  QuotationController.reviseQuotation
);

// 5. Query quotations (Strictly Coordinator, Admin Director, Finance, Customer)
router.get(
  '/',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  QuotationController.getQuotations
);
router.get(
  '/booking/:bookingId',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  QuotationController.getBookingQuotations
);
router.get(
  '/:id/pdf',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  QuotationController.downloadQuotationPdf
);
router.get(
  '/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  QuotationController.getQuotationById
);

// 6. Customer response endpoints (Requires authenticated customer with verified email)
router.post(
  '/:id/accept',
  requireRole(ROLES.CUSTOMER, ROLES.ADMIN_DIRECTOR),
  requireVerifiedEmail,
  QuotationController.acceptQuotation
);

router.post(
  '/:id/reject',
  requireRole(ROLES.CUSTOMER, ROLES.ADMIN_DIRECTOR),
  requireVerifiedEmail,
  QuotationController.rejectQuotation
);

module.exports = router;

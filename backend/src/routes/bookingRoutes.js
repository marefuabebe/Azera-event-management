const express = require('express');
const router = express.Router();
const BookingController = require('../controllers/bookingController');
const { authenticate, requireRole, requireVerifiedEmail } = require('../middleware/auth');
const { requireBookingAccess } = require('../middleware/permissions');
const { ROLES } = require('../config/roles');

// Apply authentication to all booking routes
router.use(authenticate);

// Customer and Company creation endpoints
router.post('/', requireRole(ROLES.CUSTOMER, ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR), requireVerifiedEmail, BookingController.createBooking);
router.get('/my', requireRole(ROLES.CUSTOMER, ROLES.ADMIN_DIRECTOR), BookingController.getMyBookings);

// Coordinator & Management endpoints (Strictly Coordinator, Admin Director, Finance)
router.get(
  '/',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE),
  BookingController.getAllBookings
);

// Metadata endpoints
router.get('/meta/coordinators', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.getActiveCoordinators);

// Specific booking endpoints with access control
router.get('/:id', requireBookingAccess, BookingController.getBookingById);
router.get('/:id/availability', requireBookingAccess, BookingController.getBookingAvailability);
router.get('/:id/assignment-history', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE), BookingController.getAssignmentHistory);
router.post('/:id/claim', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.claimBooking);
router.post('/:id/collaborators', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.addCollaborator);
router.delete('/:id/collaborators/:staffId', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.removeCollaborator);
router.post('/:id/request-info', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.requestMissingInfo);
router.post(
  '/:id/package-removals/:serviceId/review',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  requireBookingAccess,
  BookingController.reviewPackageRemoval
);
router.post(
  '/:id/internal-notes',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.STAFF),
  BookingController.addInternalNote
);
router.post('/:id/confirm', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.confirmBooking);
router.post('/:id/expire', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.expireBooking);
router.post('/:id/past-date-decision', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.recordPastDateDecision);
router.post(
  '/:id/expedited-payment-exception',
  requireRole(ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR),
  BookingController.decideExpeditedPaymentException
);
router.patch('/:id/status', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.updateStatus);
router.patch('/:id/assign', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.assignCoordinator);
router.patch('/:id/schedule', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), BookingController.updateEventSchedule);

module.exports = router;

const express = require('express');
const router = express.Router();
const BranchController = require('../controllers/branchController');
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

router.use(authenticate);

router.get(
  '/service-areas',
  requireRole(ROLES.CUSTOMER, ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF, ROLES.ADMIN_DIRECTOR),
  BranchController.getServiceAreas
);
router.get(
  '/venues',
  requireRole(ROLES.CUSTOMER, ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF, ROLES.ADMIN_DIRECTOR),
  BranchController.getVenues
);
router.get(
  '/central-review',
  requireRole(ROLES.ADMIN_DIRECTOR),
  BranchController.getCentralReviewBookings
);
router.get(
  '/reports',
  requireRole(ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  BranchController.getReports
);
router.get(
  '/',
  requireRole(ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF, ROLES.ADMIN_DIRECTOR),
  BranchController.getBranches
);
router.get(
  '/:id',
  requireRole(ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF, ROLES.ADMIN_DIRECTOR),
  BranchController.getBranchDetails
);
router.post('/', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.createBranch);
router.patch('/:id', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.updateBranch);
router.post('/:id/service-areas', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.addServiceArea);
router.patch('/:id/service-areas/:areaId', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.updateServiceArea);
router.delete('/:id/service-areas/:areaId', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.removeServiceArea);
router.post('/:id/venues', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.createVenue);
router.patch('/:id/venues/:venueId', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.updateVenue);
router.post('/:id/employees', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.assignEmployee);
router.post('/:id/bookings/:bookingId/reassign', requireRole(ROLES.ADMIN_DIRECTOR), BranchController.reassignBooking);

module.exports = router;

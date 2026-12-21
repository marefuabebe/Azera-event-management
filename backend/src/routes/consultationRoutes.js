const express = require('express');
const router = express.Router();
const ConsultationController = require('../controllers/consultationController');
const { authenticate, requireRole, requireVerifiedEmail } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

router.use(authenticate);

// Public/Customer & Staff slot checking
router.get('/slots', ConsultationController.getAvailableSlots);

// Appointments (Customer must have verified email to schedule consultation)
router.post('/', requireVerifiedEmail, ConsultationController.scheduleConsultation);
router.get('/', ConsultationController.getConsultations);
router.get('/:id', ConsultationController.getConsultationById);
router.patch(
  '/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF),
  ConsultationController.updateConsultation
);
router.post(
  '/:id/outcome',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF),
  ConsultationController.recordOutcome
);
router.post('/:id/reschedule-request', requireVerifiedEmail, ConsultationController.requestReschedule);

// Notes & Follow-up Tasks
router.post('/:id/notes', ConsultationController.addNote);
router.post(
  '/:id/tasks',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF),
  ConsultationController.addTask
);
router.patch(
  '/tasks/:taskId',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF),
  ConsultationController.toggleTask
);

module.exports = router;

const express = require('express');
const router = express.Router();
const OperationsController = require('../controllers/operationsController');
const { authenticate, requireRole } = require('../middleware/auth');
const { requireBookingAccess } = require('../middleware/permissions');
const { ROLES } = require('../config/roles');

router.use(authenticate);

// Partner Assignments
router.post(
  '/bookings/:bookingId/partners',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  requireBookingAccess,
  OperationsController.assignPartner
);
router.get(
  '/bookings/:bookingId/partners',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.STAFF),
  requireBookingAccess,
  OperationsController.getBookingPartners
);

// Staff Assignments
router.post(
  '/bookings/:bookingId/staff',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  requireBookingAccess,
  OperationsController.assignStaff
);
router.get(
  '/bookings/:bookingId/staff',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF),
  requireBookingAccess,
  OperationsController.getBookingStaff
);

// Inventory Reservations
router.post(
  '/bookings/:bookingId/inventory',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.INVENTORY),
  requireBookingAccess,
  OperationsController.reserveInventory
);
router.get(
  '/bookings/:bookingId/inventory',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.INVENTORY, ROLES.STAFF),
  requireBookingAccess,
  OperationsController.getBookingInventory
);

// Milestones / Runsheet
router.get(
  '/milestones',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF),
  OperationsController.listAllMilestones
);
router.get(
  '/bookings/:bookingId/milestones',
  requireBookingAccess,
  OperationsController.getMilestones
);
router.post(
  '/bookings/:bookingId/milestones',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  requireBookingAccess,
  OperationsController.addMilestone
);
router.patch(
  '/milestones/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF),
  OperationsController.updateMilestone
);
router.delete(
  '/milestones/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.deleteMilestone
);

// Event Completion
router.post(
  '/bookings/:bookingId/complete',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  requireBookingAccess,
  OperationsController.completeEvent
);

// Inventory Management
router.get(
  '/inventory/items',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF, ROLES.INVENTORY),
  OperationsController.listInventoryItems
);
router.post(
  '/inventory/items',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.INVENTORY),
  OperationsController.createInventoryItem
);
router.patch(
  '/inventory/items/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.INVENTORY),
  OperationsController.updateInventoryItem
);
router.delete(
  '/inventory/items/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.deleteInventoryItem
);
router.get(
  '/inventory/reservations',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF, ROLES.INVENTORY),
  OperationsController.listInventoryReservations
);

// Tasks Management (Staff gets assigned tasks; Coordinator/Admin gets all)
router.get(
  '/tasks',
  requireRole(ROLES.STAFF, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.listTasks
);
router.post(
  '/tasks',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.createTask
);
router.patch(
  '/tasks/:id/status',
  requireRole(ROLES.STAFF, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.updateTaskStatus
);
router.post(
  '/tasks/:id/notes',
  requireRole(ROLES.STAFF, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.addTaskNote
);
router.patch(
  '/tasks/:id',
  requireRole(ROLES.STAFF, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.updateTask
);
router.delete(
  '/tasks/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.deleteTask
);
router.post(
  '/tasks/:id/incidents',
  requireRole(ROLES.STAFF, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.createTaskIncident
);

// Staff Portal Dedicated Endpoints (Events & Schedule)
router.get(
  '/staff/my-events',
  requireRole(ROLES.STAFF, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.getMyEvents
);
router.get(
  '/staff/my-schedule',
  requireRole(ROLES.STAFF, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.getMySchedule
);

// Partners Management
router.get(
  '/partners',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE),
  OperationsController.listPartners
);
router.post(
  '/partners',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.createPartner
);
router.patch(
  '/partners/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.updatePartner
);
router.post(
  '/partners/:id/services',
  requireRole(ROLES.ADMIN_DIRECTOR),
  OperationsController.addPartnerService
);
router.patch(
  '/partners/assignments/:id/status',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  OperationsController.updateAssignmentStatus
);

// Audit Logs (Strictly ADMIN_DIRECTOR)
router.get(
  '/audit-logs',
  requireRole(ROLES.ADMIN_DIRECTOR),
  OperationsController.listAuditLogs
);

// Staff Management
router.get(
  '/staff',
  requireRole(ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR),
  OperationsController.listStaff
);
router.patch(
  '/staff/:id/role',
  requireRole(ROLES.ADMIN_DIRECTOR),
  OperationsController.updateStaffRole
);

// Company Settings
router.get(
  '/settings',
  requireRole(ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR, ROLES.FINANCE, ROLES.INVENTORY),
  OperationsController.getSettings
);
router.patch(
  '/settings',
  requireRole(ROLES.ADMIN_DIRECTOR),
  OperationsController.updateSettings
);

module.exports = router;


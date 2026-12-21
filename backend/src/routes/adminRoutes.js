const express = require('express');
const router = express.Router();
const AdminController = require('../controllers/adminController');
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

// Strictly Executive Administration
router.use(authenticate, requireRole(ROLES.ADMIN_DIRECTOR));

// 1. Executive Dashboard
router.get('/dashboard', AdminController.getExecutiveDashboard);

// 2. Booking Oversight
router.get('/bookings', AdminController.getBookingOversight);

// 3. Event Oversight
router.get('/events', AdminController.getEventOversight);

// 4. Financial Overview (Read-only)
router.get('/finance', AdminController.getFinancialOverview);

// 5. Employee Management
router.get('/employees', AdminController.getEmployeeManagement);
router.post('/employees', AdminController.createEmployee);
router.patch('/employees/:id', AdminController.updateEmployee);
router.post('/employees/:id/recovery-email', AdminController.requestEmployeeRecoveryEmail);
router.post('/employees/:id/reassign-work', AdminController.reassignEmployeeWork);

// 6. Partner Overview
router.get('/partners', AdminController.getPartnerOverview);

// 7. Reports & Analytics
router.get('/reports', AdminController.getReports);

// 8. Audit Logs
router.get('/audit-logs', AdminController.getAuditLogs);

// 9. Company Settings
router.get('/settings', AdminController.getSettings);
router.patch('/settings', AdminController.updateSettings);

module.exports = router;


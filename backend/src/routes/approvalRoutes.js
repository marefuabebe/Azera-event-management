const express = require('express');
const router = express.Router();
const ApprovalController = require('../controllers/approvalController');
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

router.use(authenticate);

// View approvals list and details: Executive Administration, Coordinator, Finance Officer
router.get(
  '/',
  requireRole(ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR, ROLES.FINANCE),
  ApprovalController.listApprovals
);

router.get(
  '/:id',
  requireRole(ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR, ROLES.FINANCE),
  ApprovalController.getApproval
);

// Submit new approval request: Coordinator and Finance Officer (or Admin Director)
router.post(
  '/',
  requireRole(ROLES.COORDINATOR, ROLES.FINANCE, ROLES.ADMIN_DIRECTOR),
  ApprovalController.createApproval
);

// Executive Decision (Approve, Reject, Request Info): Strictly Executive Administration
router.patch(
  '/:id/decision',
  requireRole(ROLES.ADMIN_DIRECTOR),
  ApprovalController.decideApproval
);

// Add discussion/clarification comment
router.post(
  '/:id/comments',
  requireRole(ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR, ROLES.FINANCE),
  ApprovalController.addComment
);

module.exports = router;


const { prisma } = require('../config/prisma');
const { ROLES } = require('../config/roles');

const SUPPORT_CATEGORIES = Object.freeze([
  'SUPPORT_BOOKING',
  'QUOTATION',
  'CONTRACT',
  'PAYMENT',
  'CONSULTATION',
  'EVENT_PREPARATION',
  'ACCOUNT_AND_LOGIN',
  'TECHNICAL_ISSUES',
  'BRANCH_OPERATIONS',
  'OTHER'
]);

const CATEGORY_LABELS = Object.freeze({
  SUPPORT_BOOKING: 'Support Booking',
  QUOTATION: 'Quotation',
  CONTRACT: 'Contract',
  PAYMENT: 'Payment',
  CONSULTATION: 'Consultation',
  EVENT_PREPARATION: 'Event Preparation',
  ACCOUNT_AND_LOGIN: 'Account & Login',
  TECHNICAL_ISSUES: 'Technical Issues',
  BRANCH_OPERATIONS: 'Branch Operations',
  OTHER: 'Other'
});

const SUPPORT_STATUSES = Object.freeze([
  'OPEN',
  'IN_PROGRESS',
  'WAITING_FOR_CUSTOMER',
  'RESOLVED',
  'CLOSED'
]);

const STATUS_LABELS = Object.freeze({
  OPEN: 'Open',
  IN_PROGRESS: 'In Progress',
  WAITING_FOR_CUSTOMER: 'Waiting for Customer',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed'
});

const SUPPORT_PRIORITIES = Object.freeze(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

const PRIORITY_SLA_HOURS = Object.freeze({
  URGENT: 4,
  HIGH: 8,
  NORMAL: 24,
  LOW: 48
});

// Account, permission, and system-wide issues always go to the Admin Director.
const SYSTEM_WIDE_CATEGORIES = Object.freeze(['ACCOUNT_AND_LOGIN', 'TECHNICAL_ISSUES']);

const AUTHORIZED_HANDLER_ROLES = Object.freeze([
  ROLES.COORDINATOR,
  ROLES.FINANCE,
  ROLES.ADMIN_DIRECTOR
]);

const STATUS_TRANSITIONS = Object.freeze({
  OPEN: ['IN_PROGRESS'],
  IN_PROGRESS: ['WAITING_FOR_CUSTOMER', 'RESOLVED'],
  WAITING_FOR_CUSTOMER: ['IN_PROGRESS', 'RESOLVED'],
  RESOLVED: ['CLOSED'],
  CLOSED: []
});

const REOPEN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const isValidCategory = (category) => SUPPORT_CATEGORIES.includes(category);
const isValidPriority = (priority) => SUPPORT_PRIORITIES.includes(priority);
const isValidStatus = (status) => SUPPORT_STATUSES.includes(status);

/**
 * Resolves the employee's active branch from EmployeeBranchAssignment,
 * falling back to the user's stored branchId for accounts created before
 * branch assignment history existed.
 */
const resolveActiveBranchId = async (user) => {
  if (!user) return null;
  try {
    if (prisma.employeeBranchAssignment?.findFirst) {
      const active = await prisma.employeeBranchAssignment.findFirst({
        where: { userId: user.id, isCurrent: true },
        orderBy: { assignedAt: 'desc' },
        select: { branchId: true }
      });
      if (active?.branchId) return active.branchId;
    }
  } catch {
    // Fall back to the authenticated user's stored branch below.
  }
  return user.branchId || null;
};

const getActiveHandlers = async (role, branchId) => {
  if (!role) return [];
  const where = { role, status: 'ACTIVE' };
  if (role !== ROLES.ADMIN_DIRECTOR) {
    if (!branchId) return [];
    where.branchId = branchId;
  }
  return prisma.user.findMany({
    where,
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      branchId: true
    }
  });
};

/**
 * Determines the routing branch + responsible role for a new ticket.
 * - Customers: branch comes from their selected booking (validated by caller).
 * - Employees: branch comes from their active branch assignment.
 * - Account & Login / Technical Issues: Admin Director.
 * - Payment: branch Finance Officer.
 * - Other branch matters: branch Coordinator.
 * - No branch or no active handler in branch: Admin Director escalation.
 */
const resolveSupportRouting = async ({ requester, activeBranchId, booking, category }) => {
  let branchId = null;
  let routedToRole = ROLES.ADMIN_DIRECTOR;

  if (requester.role === ROLES.CUSTOMER) {
    branchId = booking?.branchId || null;
    if (SYSTEM_WIDE_CATEGORIES.includes(category) || !branchId) {
      routedToRole = ROLES.ADMIN_DIRECTOR;
    } else if (category === 'PAYMENT') {
      routedToRole = ROLES.FINANCE;
    } else {
      routedToRole = ROLES.COORDINATOR;
    }
  } else if (requester.role === ROLES.ADMIN_DIRECTOR) {
    branchId = activeBranchId || null;
    routedToRole = ROLES.ADMIN_DIRECTOR;
  } else {
    branchId = activeBranchId || null;
    if (SYSTEM_WIDE_CATEGORIES.includes(category) || !branchId) {
      routedToRole = ROLES.ADMIN_DIRECTOR;
    } else if (category === 'PAYMENT') {
      routedToRole = requester.role === ROLES.FINANCE ? ROLES.ADMIN_DIRECTOR : ROLES.FINANCE;
    } else if (requester.role === ROLES.COORDINATOR) {
      routedToRole = ROLES.ADMIN_DIRECTOR;
    } else {
      routedToRole = ROLES.COORDINATOR;
    }
  }

  let isEscalated = false;
  let escalationReason = null;

  if (routedToRole !== ROLES.ADMIN_DIRECTOR && branchId) {
    const expectedRole = routedToRole;
    const handlers = await getActiveHandlers(expectedRole, branchId);
    if (handlers.length === 0) {
      routedToRole = ROLES.ADMIN_DIRECTOR;
      isEscalated = true;
      escalationReason = `No active ${expectedRole === ROLES.FINANCE ? 'Finance Officer' : 'Coordinator'} found in the assigned branch; escalated to Admin Director.`;
    }
  }

  return {
    branchId,
    routedToRole,
    isEscalated,
    escalationReason
  };
};

const computeDueAt = (priority = 'NORMAL', fromDate = new Date()) => {
  const hours = PRIORITY_SLA_HOURS[priority] || PRIORITY_SLA_HOURS.NORMAL;
  return new Date(new Date(fromDate).getTime() + hours * 60 * 60 * 1000);
};

const canTransitionStatus = (fromStatus, toStatus) => {
  const allowed = STATUS_TRANSITIONS[fromStatus] || [];
  return allowed.includes(toStatus);
};

const isReopenWindowOpen = (ticket, now = new Date()) => {
  if (!ticket || !['RESOLVED', 'CLOSED'].includes(ticket.status)) return false;
  const resolvedAt = ticket.resolvedAt || ticket.closedAt;
  if (!resolvedAt) return false;
  return now.getTime() - new Date(resolvedAt).getTime() <= REOPEN_WINDOW_MS;
};

const reopenWindowRemainingMs = (ticket, now = new Date()) => {
  if (!ticket) return 0;
  const resolvedAt = ticket.resolvedAt || ticket.closedAt;
  if (!resolvedAt) return 0;
  return Math.max(0, REOPEN_WINDOW_MS - (now.getTime() - new Date(resolvedAt).getTime()));
};

module.exports = {
  SUPPORT_CATEGORIES,
  CATEGORY_LABELS,
  SUPPORT_STATUSES,
  STATUS_LABELS,
  SUPPORT_PRIORITIES,
  PRIORITY_SLA_HOURS,
  SYSTEM_WIDE_CATEGORIES,
  AUTHORIZED_HANDLER_ROLES,
  STATUS_TRANSITIONS,
  REOPEN_WINDOW_MS,
  isValidCategory,
  isValidPriority,
  isValidStatus,
  resolveActiveBranchId,
  getActiveHandlers,
  resolveSupportRouting,
  computeDueAt,
  canTransitionStatus,
  isReopenWindowOpen,
  reopenWindowRemainingMs
};

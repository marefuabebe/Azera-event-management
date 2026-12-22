const { ROLES } = require('../config/roles');
const { AppError } = require('../utils/response');
const {
  AUTHORIZED_HANDLER_ROLES,
  REOPEN_WINDOW_MS,
  isReopenWindowOpen,
  reopenWindowRemainingMs
} = require('./supportRoutingService');

const ACTIVE_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER'];

const isHandlerRole = (role) => AUTHORIZED_HANDLER_ROLES.includes(role);

const isBranchScopedHandler = (user, ticket) => {
  if (!user || !ticket) return false;
  if (![ROLES.COORDINATOR, ROLES.FINANCE].includes(user.role)) return false;
  if (!user.branchId || !ticket.branchId || ticket.branchId !== user.branchId) return false;
  return ticket.routedToRole === user.role || ticket.assignedToId === user.id;
};

const canManageTicket = (user, ticket) => {
  if (!user || !ticket) return false;
  if (user.role === ROLES.ADMIN_DIRECTOR) return true;
  return isBranchScopedHandler(user, ticket);
};

const canViewTicket = (user, ticket) => {
  if (!user || !ticket) return false;
  if (ticket.requesterId === user.id) return true;
  if (user.role === ROLES.ADMIN_DIRECTOR) return true;
  if ([ROLES.COORDINATOR, ROLES.FINANCE].includes(user.role)) {
    if (!user.branchId || !ticket.branchId || ticket.branchId !== user.branchId) return false;
    return ticket.routedToRole === user.role || ticket.assignedToId === user.id;
  }
  // STAFF, INVENTORY and CUSTOMER can only access their own submitted tickets.
  return false;
};

const assertCanViewTicket = (user, ticket) => {
  if (!ticket) {
    throw new AppError('Support ticket not found.', 404, null, 'SUPPORT_TICKET_NOT_FOUND');
  }
  if (!canViewTicket(user, ticket)) {
    throw new AppError(
      'Access denied. You do not have permission to view this support ticket.',
      403,
      null,
      'SUPPORT_ACCESS_DENIED'
    );
  }
  return ticket;
};

const canViewInternalNotes = (user, ticket) => canManageTicket(user, ticket);

const canReplyTicket = (user, ticket) => {
  if (!user || !ticket) return false;
  if (!canViewTicket(user, ticket)) return false;
  if (ticket.status === 'CLOSED') return false;

  if (canManageTicket(user, ticket)) return true;

  // Requester (customer or employee who submitted the request): resolved tickets
  // must be explicitly reopened before further conversation.
  if (ticket.requesterId === user.id) {
    return ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER'].includes(ticket.status);
  }
  return false;
};

const canResolveTicket = (user, ticket) => canManageTicket(user, ticket);

const canAssignTicket = (user, ticket) => canManageTicket(user, ticket);

const canAddInternalNote = (user, ticket) => canManageTicket(user, ticket);

const canReopenTicket = (user, ticket, now = new Date()) => {
  if (!user || !ticket) return false;
  if (ticket.requesterId !== user.id && !canManageTicket(user, ticket)) return false;
  return isReopenWindowOpen(ticket, now);
};

const buildTicketVisibilityWhere = (user) => {
  if (!user) return { id: { in: [] } };
  if (user.role === ROLES.ADMIN_DIRECTOR) return {};
  if (user.role === ROLES.CUSTOMER || user.role === ROLES.STAFF || user.role === ROLES.INVENTORY) {
    return { requesterId: user.id };
  }
  if (!user.branchId) {
    return { requesterId: user.id };
  }
  return {
    OR: [
      { requesterId: user.id },
      { branchId: user.branchId, routedToRole: user.role },
      { branchId: user.branchId, assignedToId: user.id }
    ]
  };
};

const buildQueueWhere = (user) => {
  if (!user || !isHandlerRole(user.role)) {
    throw new AppError('Only authorized support staff can access the assigned queue.', 403, null, 'FORBIDDEN');
  }
  const activeStatus = { status: { in: ACTIVE_STATUSES } };
  if (user.role === ROLES.ADMIN_DIRECTOR) {
    return { ...activeStatus, assignedToId: null };
  }
  if (!user.branchId) {
    throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
  }
  return {
    ...activeStatus,
    branchId: user.branchId,
    routedToRole: user.role,
    assignedToId: null
  };
};

const isOverdue = (ticket, now = new Date()) => {
  if (!ticket) return false;
  if (!ACTIVE_STATUSES.includes(ticket.status)) return false;
  if (!ticket.dueAt) return false;
  return new Date(ticket.dueAt).getTime() < now.getTime();
};

const buildTicketPermissions = (user, ticket, now = new Date()) => {
  const canManage = canManageTicket(user, ticket);
  const canReopen = canReopenTicket(user, ticket, now);
  return {
    canView: canViewTicket(user, ticket),
    canManage,
    canAssign: canAssignTicket(user, ticket),
    canResolve: canResolveTicket(user, ticket),
    canReply: canReplyTicket(user, ticket),
    canAddInternalNote: canAddInternalNote(user, ticket),
    canViewInternal: canViewInternalNotes(user, ticket),
    canReopen,
    reopenEligible: canReopen,
    reopenWindowRemainingMs: ['RESOLVED', 'CLOSED'].includes(ticket.status)
      ? reopenWindowRemainingMs(ticket, now)
      : 0
  };
};

const canSeeRequesterContact = (user, ticket) => {
  if (!user || !ticket) return false;
  if (ticket.requesterId === user.id) return true;
  if (user.role === ROLES.ADMIN_DIRECTOR) return true;
  return canManageTicket(user, ticket);
};

const serializeAttachment = (attachment) => ({
  id: attachment.id,
  fileName: attachment.fileName,
  mimeType: attachment.mimeType,
  sizeBytes: attachment.sizeBytes,
  createdAt: attachment.createdAt,
  downloadUrl: `/api/support/attachments/${attachment.id}`
});

const serializeAuthor = (author) => {
  if (!author) return null;
  return {
    id: author.id,
    fullName: author.fullName,
    role: author.role
  };
};

const serializeRequester = (user, ticket, viewer) => {
  if (!user) return null;
  const payload = {
    id: user.id,
    fullName: user.fullName,
    role: user.role,
    branch: user.branch ? { id: user.branch.id, name: user.branch.name, code: user.branch.code } : null
  };
  if (canSeeRequesterContact(viewer, ticket)) {
    payload.email = user.email;
  }
  return payload;
};

const serializeBookingSummary = (booking) => {
  if (!booking) return null;
  return {
    id: booking.id,
    reference: booking.reference,
    title: booking.title,
    eventType: booking.eventType,
    preferredDate: booking.preferredDate,
    status: booking.status,
    branch: booking.branch
      ? { id: booking.branch.id, name: booking.branch.name, code: booking.branch.code }
      : null
  };
};

const serializeTicket = (ticket, viewer, options = {}) => {
  const { includeRelations = true, unreadCount = 0, messageCount = null } = options;
  const now = new Date();
  const permissions = buildTicketPermissions(viewer, ticket, now);
  const payload = {
    id: ticket.id,
    ticketNumber: ticket.ticketNumber,
    subject: ticket.subject,
    description: ticket.description,
    category: ticket.category,
    status: ticket.status,
    priority: ticket.priority,
    requesterId: ticket.requesterId,
    requesterRole: ticket.requesterRole,
    bookingId: ticket.bookingId || null,
    branchId: ticket.branchId || null,
    routedToRole: ticket.routedToRole,
    assignedToId: ticket.assignedToId || null,
    assignedAt: ticket.assignedAt || null,
    resolvedAt: ticket.resolvedAt || null,
    closedAt: ticket.closedAt || null,
    reopenedAt: ticket.reopenedAt || null,
    dueAt: ticket.dueAt || null,
    isEscalated: Boolean(ticket.isEscalated),
    escalatedAt: ticket.escalatedAt || null,
    escalationReason: ticket.escalationReason || null,
    lastActivityAt: ticket.lastActivityAt,
    lastReplyAt: ticket.lastReplyAt || null,
    lastCustomerReplyAt: ticket.lastCustomerReplyAt || null,
    lastStaffReplyAt: ticket.lastStaffReplyAt || null,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    isOverdue: isOverdue(ticket, now),
    permissions,
    unreadCount
  };

  if (messageCount !== null) payload.messageCount = messageCount;

  if (includeRelations) {
    payload.requester = serializeRequester(ticket.requester, ticket, viewer);
    payload.booking = serializeBookingSummary(ticket.booking);
    payload.branch = ticket.branch
      ? { id: ticket.branch.id, name: ticket.branch.name, code: ticket.branch.code }
      : null;
    payload.assignedTo = ticket.assignedTo
      ? {
          id: ticket.assignedTo.id,
          fullName: ticket.assignedTo.fullName,
          role: ticket.assignedTo.role,
          branchId: ticket.assignedTo.branchId || null
        }
      : null;
  }

  return payload;
};

const serializeMessage = (message, options = {}) => {
  if (!message) return null;
  const { includeInternal = false } = options;
  if (message.isInternal && !includeInternal) return null;
  return {
    id: message.id,
    ticketId: message.ticketId,
    body: message.body,
    isInternal: Boolean(message.isInternal),
    createdAt: message.createdAt,
    author: serializeAuthor(message.author),
    attachments: Array.isArray(message.attachments)
      ? message.attachments.map(serializeAttachment)
      : []
  };
};

const serializeStatusHistory = (entry) => ({
  id: entry.id,
  fromStatus: entry.fromStatus,
  toStatus: entry.toStatus,
  reason: entry.reason,
  changedById: entry.changedById || null,
  changedBy: entry.changedBy ? serializeAuthor(entry.changedBy) : null,
  createdAt: entry.createdAt
});

const serializeAssignmentHistory = (entry) => ({
  id: entry.id,
  fromAssignee: entry.fromAssignee
    ? { id: entry.fromAssignee.id, fullName: entry.fromAssignee.fullName, role: entry.fromAssignee.role }
    : null,
  toAssignee: entry.toAssignee
    ? { id: entry.toAssignee.id, fullName: entry.toAssignee.fullName, role: entry.toAssignee.role }
    : null,
  assignedBy: entry.assignedBy
    ? { id: entry.assignedBy.id, fullName: entry.assignedBy.fullName, role: entry.assignedBy.role }
    : null,
  reason: entry.reason,
  createdAt: entry.createdAt
});

module.exports = {
  ACTIVE_STATUSES,
  REOPEN_WINDOW_MS,
  isHandlerRole,
  canManageTicket,
  canViewTicket,
  assertCanViewTicket,
  canViewInternalNotes,
  canReplyTicket,
  canResolveTicket,
  canAssignTicket,
  canAddInternalNote,
  canReopenTicket,
  buildTicketVisibilityWhere,
  buildQueueWhere,
  isOverdue,
  buildTicketPermissions,
  canSeeRequesterContact,
  serializeAttachment,
  serializeAuthor,
  serializeRequester,
  serializeBookingSummary,
  serializeTicket,
  serializeMessage,
  serializeStatusHistory,
  serializeAssignmentHistory
};

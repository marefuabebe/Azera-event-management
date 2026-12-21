const crypto = require('crypto');
const { prisma } = require('../config/prisma');
const { ROLES } = require('../config/roles');
const { AppError, sendSuccess } = require('../utils/response');
const logger = require('../utils/logger');
const {
  SUPPORT_CATEGORIES,
  SUPPORT_STATUSES,
  SUPPORT_PRIORITIES,
  CATEGORY_LABELS,
  STATUS_LABELS,
  AUTHORIZED_HANDLER_ROLES,
  isValidCategory,
  isValidPriority,
  isValidStatus,
  resolveActiveBranchId,
  resolveSupportRouting,
  computeDueAt,
  canTransitionStatus,
  isReopenWindowOpen
} = require('../services/supportRoutingService');
const {
  ACTIVE_STATUSES,
  isHandlerRole,
  canManageTicket,
  canViewTicket,
  assertCanViewTicket,
  canViewInternalNotes,
  canReplyTicket,
  canAssignTicket,
  canReopenTicket,
  buildTicketVisibilityWhere,
  buildQueueWhere,
  isOverdue,
  buildTicketPermissions,
  serializeTicket,
  serializeMessage,
  serializeAttachment,
  serializeStatusHistory,
  serializeAssignmentHistory
} = require('../services/supportAccessService');
const {
  MAX_SUPPORT_FILES,
  storeSupportFiles,
  cleanupSupportFiles,
  readSupportFile
} = require('../services/supportAttachmentService');
const supportNotificationService = require('../services/supportNotificationService');

const TICKET_PUBLIC_SELECT = {
  id: true,
  fullName: true,
  email: true,
  role: true,
  branchId: true,
  branch: { select: { id: true, name: true, code: true } }
};

const TICKET_RELATION_INCLUDE = {
  requester: { select: TICKET_PUBLIC_SELECT },
  booking: {
    select: {
      id: true,
      reference: true,
      title: true,
      eventType: true,
      preferredDate: true,
      status: true,
      branch: { select: { id: true, name: true, code: true } }
    }
  },
  branch: { select: { id: true, name: true, code: true } },
  assignedTo: { select: { id: true, fullName: true, role: true, branchId: true } }
};

const TICKET_DETAIL_INCLUDE = {
  ...TICKET_RELATION_INCLUDE,
  messages: {
    orderBy: { createdAt: 'asc' },
    include: {
      author: { select: { id: true, fullName: true, role: true } },
      attachments: { orderBy: { createdAt: 'asc' } }
    }
  },
  attachments: {
    where: { messageId: null },
    orderBy: { createdAt: 'asc' }
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' },
    include: { changedBy: { select: { id: true, fullName: true, role: true } } }
  },
  assignmentHistory: {
    orderBy: { createdAt: 'asc' },
    include: {
      fromAssignee: { select: { id: true, fullName: true, role: true } },
      toAssignee: { select: { id: true, fullName: true, role: true } },
      assignedBy: { select: { id: true, fullName: true, role: true } }
    }
  }
};

const cleanText = (value, maxLength = 5000) => {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return '';
  return text.length > maxLength ? text.slice(0, maxLength) : text;
};

const isTruthyQuery = (value) => ['true', '1', 'yes'].includes(String(value || '').toLowerCase());

const collectSupportFiles = (req) => {
  const raw = req.uploadedSupportFiles || req.uploadedMessageFiles || [];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((file) => file && Buffer.isBuffer(file.buffer) && file.buffer.length > 0)
    .map((file) => ({
      originalName: file.originalName || file.filename || 'attachment',
      mimeType: file.mimeType || 'application/octet-stream',
      buffer: file.buffer,
      sizeBytes: file.sizeBytes || file.buffer.length
    }));
};

const safeNotify = async (label, fn) => {
  try {
    await fn();
  } catch (error) {
    logger.error(`Support notification failed (${label}): ${error.message}`);
  }
};

const markTicketRead = async (ticketId, userId, at = new Date()) => {
  try {
    await prisma.supportTicketRead.upsert({
      where: { ticketId_userId: { ticketId, userId } },
      create: { ticketId, userId, lastReadAt: at },
      update: { lastReadAt: at }
    });
  } catch (error) {
    logger.warn(`Unable to update support read receipt: ${error.message}`);
  }
};

const computeUnreadMap = async (tickets, viewer) => {
  const map = new Map();
  if (!Array.isArray(tickets) || tickets.length === 0) return map;

  const ticketMap = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const ticketIds = tickets.map((ticket) => ticket.id);
  for (const id of ticketIds) {
    map.set(id, { unreadCount: 0, messageCount: 0 });
  }

  const [reads, messages] = await Promise.all([
    prisma.supportTicketRead.findMany({
      where: { userId: viewer.id, ticketId: { in: ticketIds } },
      select: { ticketId: true, lastReadAt: true }
    }),
    prisma.supportMessage.findMany({
      where: { ticketId: { in: ticketIds } },
      select: { id: true, ticketId: true, authorId: true, isInternal: true, createdAt: true }
    })
  ]);

  const readMap = new Map(reads.map((read) => [read.ticketId, read.lastReadAt]));

  for (const message of messages) {
    const ticket = ticketMap.get(message.ticketId);
    if (!ticket) continue;
    if (message.isInternal && !canViewInternalNotes(viewer, ticket)) continue;

    const entry = map.get(message.ticketId);
    entry.messageCount += 1;

    const lastReadAt = readMap.get(message.ticketId);
    const isUnread =
      message.authorId !== viewer.id &&
      (!lastReadAt || new Date(message.createdAt).getTime() > new Date(lastReadAt).getTime());
    if (isUnread) entry.unreadCount += 1;
  }

  return map;
};

const buildDetailPayload = (ticket, viewer, unreadCount = 0) => {
  const includeInternal = canViewInternalNotes(viewer, ticket);
  const messages = (ticket.messages || [])
    .filter((message) => includeInternal || !message.isInternal)
    .map((message) => serializeMessage(message, { includeInternal }))
    .filter(Boolean);

  return {
    ...serializeTicket(ticket, viewer, { includeRelations: true, unreadCount }),
    messages,
    attachments: (ticket.attachments || [])
      .filter((attachment) => !attachment.messageId)
      .map(serializeAttachment),
    statusHistory: (ticket.statusHistory || []).map(serializeStatusHistory),
    assignmentHistory: (ticket.assignmentHistory || []).map(serializeAssignmentHistory)
  };
};

const createTicketWithNumber = async (createFn) => {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const last = await prisma.supportTicket.findFirst({
      where: { ticketNumber: { startsWith: `SUP-${year}-` } },
      orderBy: { ticketNumber: 'desc' },
      select: { ticketNumber: true }
    });
    const lastSequence = last ? parseInt(String(last.ticketNumber).split('-')[2], 10) || 0 : 0;
    const ticketNumber = `SUP-${year}-${String(lastSequence + 1 + attempt).padStart(5, '0')}`;
    try {
      return await createFn(ticketNumber);
    } catch (error) {
      const target = Array.isArray(error?.meta?.target)
        ? error.meta.target.join(',')
        : String(error?.meta?.target || '');
      if (error?.code === 'P2002' && target.includes('ticketNumber') && attempt < 4) {
        continue;
      }
      throw error;
    }
  }
  throw new AppError('Unable to generate a unique support ticket number. Please try again.', 500);
};

const fetchTicketForViewer = async (ticketId, viewer) => {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: TICKET_DETAIL_INCLUDE
  });
  assertCanViewTicket(viewer, ticket);
  return ticket;
};

const parsePagination = (query, defaultLimit = 20) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const rawLimit = parseInt(query.limit, 10) || defaultLimit;
  const limit = Math.min(Math.max(rawLimit, 1), 100);
  return { page, limit };
};

const defaultStatusReason = (fromStatus, toStatus) => {
  if (toStatus === 'IN_PROGRESS') return fromStatus === 'WAITING_FOR_CUSTOMER' ? 'Resumed work on request' : 'Support team started working on the request';
  if (toStatus === 'WAITING_FOR_CUSTOMER') return 'Waiting for customer response';
  if (toStatus === 'RESOLVED') return 'Request resolved by support team';
  if (toStatus === 'CLOSED') return 'Request closed after resolution';
  return `Status changed from ${fromStatus} to ${toStatus}`;
};

const parseDateBoundary = (value, endOfDay = false) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError('Invalid date filter provided.', 400, null, 'INVALID_DATE_FILTER');
  }
  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(String(value).trim())) {
    date.setUTCHours(23, 59, 59, 999);
  }
  return date;
};

class SupportController {
  // =========================================================================
  // PUBLIC ENDPOINTS (FAQ + CONTACT INFO ONLY)
  // =========================================================================

  static async getPublicFaqs(req, res, next) {
    try {
      const faqs = await prisma.supportFaq.findMany({
        where: { isActive: true },
        orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }]
      });
      return sendSuccess(res, 200, 'Support FAQs retrieved successfully', { faqs });
    } catch (error) {
      next(error);
    }
  }

  static async getPublicContact(req, res, next) {
    try {
      const [settings, branches] = await Promise.all([
        prisma.companySettings.findFirst({ orderBy: { createdAt: 'asc' } }),
        prisma.branch.findMany({
          where: { isActive: true },
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true, phone: true, email: true, address: true }
        })
      ]);
      return sendSuccess(res, 200, 'Support contact information retrieved successfully', {
        contact: {
          companyName: settings?.companyName || 'AZRA Events & Celebrations',
          contactEmail: settings?.contactEmail || 'support@azeraevents.com',
          supportEmail: 'support@azeraevents.com',
          contactPhone: settings?.contactPhone || '+251 911 111 001',
          officeAddress: settings?.officeAddress || 'Bole Medhanialem, Addis Ababa, Ethiopia',
          businessHours: settings?.businessHours || {
            monday_friday: '08:30 - 18:00',
            saturday: '09:00 - 15:00',
            sunday: 'By Appointment'
          },
          branches
        }
      });
    } catch (error) {
      next(error);
    }
  }

  static async getPublicInfo(req, res, next) {
    try {
      const [faqs, settings, branches] = await Promise.all([
        prisma.supportFaq.findMany({
          where: { isActive: true },
          orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }]
        }),
        prisma.companySettings.findFirst({ orderBy: { createdAt: 'asc' } }),
        prisma.branch.findMany({
          where: { isActive: true },
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true, phone: true, email: true, address: true }
        })
      ]);

      return sendSuccess(res, 200, 'Public support information retrieved successfully', {
        faqs,
        contact: {
          companyName: settings?.companyName || 'AZRA Events & Celebrations',
          contactEmail: settings?.contactEmail || 'support@azeraevents.com',
          supportEmail: 'support@azeraevents.com',
          contactPhone: settings?.contactPhone || '+251 911 111 001',
          officeAddress: settings?.officeAddress || 'Bole Medhanialem, Addis Ababa, Ethiopia',
          businessHours: settings?.businessHours || {
            monday_friday: '08:30 - 18:00',
            saturday: '09:00 - 15:00',
            sunday: 'By Appointment'
          },
          branches
        },
        categories: SUPPORT_CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] })),
        requiresLoginToSubmit: true
      });
    } catch (error) {
      next(error);
    }
  }

  // =========================================================================
  // TICKET CREATION
  // =========================================================================

  static async createTicket(req, res, next) {
    let storedFiles = [];
    try {
      const user = req.user;
      const subject = cleanText(req.body.subject || req.body.title, 150);
      const description = cleanText(req.body.description || req.body.message, 5000);
      const category = String(req.body.category || '').trim().toUpperCase();
      const priority = String(req.body.priority || 'NORMAL').trim().toUpperCase();
      const bookingId = req.body.bookingId ? String(req.body.bookingId).trim() : null;

      if (!subject || subject.length < 3) {
        throw new AppError('Subject is required and must be at least 3 characters long.', 400, null, 'INVALID_SUBJECT');
      }
      if (!description || description.length < 5) {
        throw new AppError('Description is required and must be at least 5 characters long.', 400, null, 'INVALID_DESCRIPTION');
      }
      if (!isValidCategory(category)) {
        throw new AppError(
          `Invalid support category. Allowed categories: ${SUPPORT_CATEGORIES.join(', ')}.`,
          400,
          null,
          'INVALID_SUPPORT_CATEGORY'
        );
      }
      if (!isValidPriority(priority)) {
        throw new AppError(
          `Invalid priority. Allowed priorities: ${SUPPORT_PRIORITIES.join(', ')}.`,
          400,
          null,
          'INVALID_SUPPORT_PRIORITY'
        );
      }

      let booking = null;
      if (bookingId) {
        if (user.role !== ROLES.CUSTOMER) {
          throw new AppError('Only customers can link a booking to a support request.', 403, null, 'BOOKING_LINK_FORBIDDEN');
        }
        booking = await prisma.booking.findUnique({
          where: { id: bookingId },
          select: { id: true, customerId: true, branchId: true, reference: true, title: true }
        });
        if (!booking) {
          throw new AppError('The selected booking was not found.', 404, null, 'BOOKING_NOT_FOUND');
        }
        if (booking.customerId !== user.id) {
          throw new AppError(
            'Access denied. You can only link your own booking to a support request.',
            403,
            null,
            'BOOKING_OWNERSHIP_FORBIDDEN'
          );
        }
      }

      const files = collectSupportFiles(req);
      if (files.length > MAX_SUPPORT_FILES) {
        throw new AppError(`You can attach up to ${MAX_SUPPORT_FILES} files per request.`, 400, null, 'TOO_MANY_ATTACHMENTS');
      }

      const activeBranchId = user.role === ROLES.CUSTOMER ? null : await resolveActiveBranchId(user);
      const routing = await resolveSupportRouting({
        requester: user,
        activeBranchId,
        booking,
        category
      });

      const ticketId = crypto.randomUUID();
      storedFiles = await storeSupportFiles({ ticketId, files, uploadedById: user.id });

      let created;
      try {
        created = await createTicketWithNumber(async (ticketNumber) => {
          const now = new Date();
          return prisma.$transaction(async (tx) => {
            const ticket = await tx.supportTicket.create({
              data: {
                id: ticketId,
                ticketNumber,
                subject,
                description,
                category,
                priority,
                requesterId: user.id,
                requesterRole: user.role,
                bookingId: booking?.id || null,
                branchId: routing.branchId,
                routedToRole: routing.routedToRole,
                dueAt: computeDueAt(priority, now),
                isEscalated: routing.isEscalated,
                escalatedAt: routing.isEscalated ? now : null,
                escalationReason: routing.escalationReason,
                lastActivityAt: now,
                statusHistory: {
                  create: {
                    fromStatus: null,
                    toStatus: 'OPEN',
                    changedById: user.id,
                    reason: 'Support request created'
                  }
                },
                ...(storedFiles.length > 0
                  ? {
                      attachments: {
                        create: storedFiles.map((file) => ({
                          id: file.id,
                          uploadedById: file.uploadedById,
                          fileName: file.fileName,
                          fileKey: file.fileKey,
                          mimeType: file.mimeType,
                          sizeBytes: file.sizeBytes
                        }))
                      }
                    }
                  : {})
              },
              include: TICKET_DETAIL_INCLUDE
            });
            return ticket;
          });
        });
      } catch (error) {
        await cleanupSupportFiles(storedFiles.map((file) => file.fileKey));
        storedFiles = [];
        throw error;
      }

      await markTicketRead(created.id, user.id, created.createdAt);
      await safeNotify('ticket-created', () =>
        supportNotificationService.notifyTicketCreated(created, created.requester || user)
      );

      return sendSuccess(res, 201, 'Support request created successfully', {
        ticket: buildDetailPayload(created, user, 0)
      });
    } catch (error) {
      if (storedFiles.length > 0) {
        await cleanupSupportFiles(storedFiles.map((file) => file.fileKey));
      }
      return next(error);
    }
  }

  // =========================================================================
  // TICKET LISTING, SEARCH, FILTERS
  // =========================================================================

  static async listTickets(req, res, next) {
    try {
      const user = req.user;
      const query = req.query || {};
      const { page, limit } = parsePagination(query);
      const view = String(query.view || query.scope || 'all').trim().toLowerCase();
      const now = new Date();

      const andFilters = [buildTicketVisibilityWhere(user)];

      if (view === 'my') {
        andFilters.push({ requesterId: user.id });
      } else if (view === 'assigned') {
        if (!isHandlerRole(user.role)) {
          throw new AppError('Only authorized support staff can view assigned tickets.', 403, null, 'FORBIDDEN');
        }
        andFilters.push({ assignedToId: user.id });
      } else if (view === 'queue') {
        andFilters.push(buildQueueWhere(user));
      }

      const branchFilter = query.branchId ? String(query.branchId).trim() : null;
      if (branchFilter) {
        if (user.role === ROLES.ADMIN_DIRECTOR) {
          andFilters.push({ branchId: branchFilter });
        } else if (user.role === ROLES.COORDINATOR || user.role === ROLES.FINANCE) {
          if (!user.branchId || branchFilter !== user.branchId) {
            throw new AppError('Access denied: you can only view tickets in your assigned branch.', 403, null, 'BRANCH_FORBIDDEN');
          }
          andFilters.push({ branchId: branchFilter });
        } else {
          throw new AppError('Access denied: branch filtering is not available for your role.', 403, null, 'BRANCH_FORBIDDEN');
        }
      }

      if (query.status) {
        const statuses = String(query.status)
          .split(',')
          .map((status) => status.trim().toUpperCase())
          .filter(Boolean);
        const invalid = statuses.find((status) => !isValidStatus(status));
        if (invalid) {
          throw new AppError(`Invalid ticket status filter '${invalid}'.`, 400, null, 'INVALID_STATUS_FILTER');
        }
        if (statuses.length > 0) andFilters.push({ status: { in: statuses } });
      }

      if (query.category) {
        const categories = String(query.category)
          .split(',')
          .map((category) => category.trim().toUpperCase())
          .filter(Boolean);
        const invalid = categories.find((category) => !isValidCategory(category));
        if (invalid) {
          throw new AppError(`Invalid ticket category filter '${invalid}'.`, 400, null, 'INVALID_CATEGORY_FILTER');
        }
        if (categories.length > 0) andFilters.push({ category: { in: categories } });
      }

      if (query.priority) {
        const priorities = String(query.priority)
          .split(',')
          .map((priority) => priority.trim().toUpperCase())
          .filter(Boolean);
        const invalid = priorities.find((priority) => !isValidPriority(priority));
        if (invalid) {
          throw new AppError(`Invalid ticket priority filter '${invalid}'.`, 400, null, 'INVALID_PRIORITY_FILTER');
        }
        if (priorities.length > 0) andFilters.push({ priority: { in: priorities } });
      }

      if (query.requesterId && user.role === ROLES.ADMIN_DIRECTOR) {
        andFilters.push({ requesterId: String(query.requesterId).trim() });
      }

      if (query.assignedToId && user.role === ROLES.ADMIN_DIRECTOR) {
        andFilters.push({ assignedToId: String(query.assignedToId).trim() });
      }

      const search = cleanText(query.search || query.q, 120);
      if (search) {
        andFilters.push({
          OR: [
            { ticketNumber: { contains: search } },
            { subject: { contains: search } },
            { description: { contains: search } }
          ]
        });
      }

      if (isTruthyQuery(query.overdue)) {
        andFilters.push({ status: { in: ACTIVE_STATUSES }, dueAt: { lt: now } });
      }
      if (isTruthyQuery(query.escalated)) {
        andFilters.push({ isEscalated: true });
      }

      const where = { AND: andFilters };
      const unreadOnly = isTruthyQuery(query.unread);

      // Unread filtering depends on per-user read receipts, so it is applied after computing unread counts.
      if (unreadOnly) {
        const candidates = await prisma.supportTicket.findMany({
          where,
          include: TICKET_RELATION_INCLUDE,
          orderBy: [{ lastActivityAt: 'desc' }, { createdAt: 'desc' }],
          take: 500
        });
        const unreadMap = await computeUnreadMap(candidates, user);
        const filtered = candidates.filter((ticket) => (unreadMap.get(ticket.id)?.unreadCount || 0) > 0);
        const total = filtered.length;
        const paged = filtered.slice((page - 1) * limit, page * limit);
        const tickets = paged.map((ticket) => {
          const unread = unreadMap.get(ticket.id) || { unreadCount: 0, messageCount: 0 };
          return serializeTicket(ticket, user, {
            includeRelations: true,
            unreadCount: unread.unreadCount,
            messageCount: unread.messageCount
          });
        });
        return sendSuccess(res, 200, 'Support tickets retrieved successfully', { tickets }, {
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
          unreadOnly: true
        });
      }

      const [tickets, total] = await Promise.all([
        prisma.supportTicket.findMany({
          where,
          include: TICKET_RELATION_INCLUDE,
          orderBy: [{ lastActivityAt: 'desc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit
        }),
        prisma.supportTicket.count({ where })
      ]);

      const unreadMap = await computeUnreadMap(tickets, user);
      const serialized = tickets.map((ticket) => {
        const unread = unreadMap.get(ticket.id) || { unreadCount: 0, messageCount: 0 };
        return serializeTicket(ticket, user, {
          includeRelations: true,
          unreadCount: unread.unreadCount,
          messageCount: unread.messageCount
        });
      });

      return sendSuccess(res, 200, 'Support tickets retrieved successfully', { tickets: serialized }, {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit))
      });
    } catch (error) {
      return next(error);
    }
  }

  // =========================================================================
  // TICKET DETAIL + READ RECEIPTS
  // =========================================================================

  static async getTicket(req, res, next) {
    try {
      const user = req.user;
      const ticket = await fetchTicketForViewer(req.params.id, user);
      await markTicketRead(ticket.id, user.id);
      return sendSuccess(res, 200, 'Support ticket retrieved successfully', {
        ticket: buildDetailPayload(ticket, user, 0)
      });
    } catch (error) {
      return next(error);
    }
  }

  static async markTicketRead(req, res, next) {
    try {
      const user = req.user;
      const ticket = await fetchTicketForViewer(req.params.id, user);
      const readAt = new Date();
      await markTicketRead(ticket.id, user.id, readAt);
      return sendSuccess(res, 200, 'Support ticket marked as read', {
        ticketId: ticket.id,
        lastReadAt: readAt,
        unreadCount: 0
      });
    } catch (error) {
      return next(error);
    }
  }

  // =========================================================================
  // CONVERSATION: REPLIES + INTERNAL NOTES
  // =========================================================================

  static async addReply(req, res, next) {
    let storedFiles = [];
    try {
      const user = req.user;
      const ticket = await prisma.supportTicket.findUnique({
        where: { id: req.params.id },
        include: TICKET_RELATION_INCLUDE
      });
      assertCanViewTicket(user, ticket);

      if (!canReplyTicket(user, ticket)) {
        if (ticket.status === 'CLOSED') {
          throw new AppError('This support ticket is closed and cannot receive new replies.', 400, null, 'TICKET_CLOSED');
        }
        if (ticket.requesterId === user.id && ticket.status === 'RESOLVED') {
          throw new AppError(
            'This support ticket is resolved. Reopen it within seven days to continue the conversation.',
            400,
            null,
            'TICKET_RESOLVED_REQUIRES_REOPEN'
          );
        }
        throw new AppError('You are not authorized to reply to this support ticket.', 403, null, 'SUPPORT_ACCESS_DENIED');
      }

      const body = cleanText(req.body.body ?? req.body.message ?? req.body.content ?? req.body.reply, 5000);
      const files = collectSupportFiles(req);
      if (!body && files.length === 0) {
        throw new AppError('Reply message or at least one attachment is required.', 400, null, 'EMPTY_REPLY');
      }
      if (files.length > MAX_SUPPORT_FILES) {
        throw new AppError(`You can attach up to ${MAX_SUPPORT_FILES} files per reply.`, 400, null, 'TOO_MANY_ATTACHMENTS');
      }

      storedFiles = await storeSupportFiles({ ticketId: ticket.id, files, uploadedById: user.id });
      const authorIsRequester = ticket.requesterId === user.id;

      let createdMessage;
      try {
        createdMessage = await prisma.$transaction(async (tx) => {
          const now = new Date();
          const message = await tx.supportMessage.create({
            data: {
              ticketId: ticket.id,
              authorId: user.id,
              body: body || 'Attachment provided',
              isInternal: false,
              ...(storedFiles.length > 0
                ? {
                    attachments: {
                      create: storedFiles.map((file) => ({
                        id: file.id,
                        ticketId: ticket.id,
                        uploadedById: file.uploadedById,
                        fileName: file.fileName,
                        fileKey: file.fileKey,
                        mimeType: file.mimeType,
                        sizeBytes: file.sizeBytes
                      }))
                    }
                  }
                : {})
            },
            include: {
              author: { select: { id: true, fullName: true, role: true } },
              attachments: { orderBy: { createdAt: 'asc' } }
            }
          });

          await tx.supportTicket.update({
            where: { id: ticket.id },
            data: {
              lastActivityAt: now,
              lastReplyAt: now,
              ...(authorIsRequester ? { lastCustomerReplyAt: now } : { lastStaffReplyAt: now })
            }
          });

          return message;
        });
      } catch (error) {
        await cleanupSupportFiles(storedFiles.map((file) => file.fileKey));
        storedFiles = [];
        throw error;
      }

      await markTicketRead(ticket.id, user.id);
      await safeNotify('ticket-reply', () =>
        supportNotificationService.notifyReply({
          ticket: { ...ticket, assignedTo: ticket.assignedTo, requester: ticket.requester },
          message: createdMessage,
          author: user,
          authorIsRequester,
          requester: ticket.requester
        })
      );

      return sendSuccess(res, 201, 'Reply added successfully', {
        message: serializeMessage(createdMessage, { includeInternal: false })
      });
    } catch (error) {
      if (storedFiles.length > 0) {
        await cleanupSupportFiles(storedFiles.map((file) => file.fileKey));
      }
      return next(error);
    }
  }

  static async addInternalNote(req, res, next) {
    let storedFiles = [];
    try {
      const user = req.user;
      const ticket = await prisma.supportTicket.findUnique({
        where: { id: req.params.id },
        include: TICKET_RELATION_INCLUDE
      });
      assertCanViewTicket(user, ticket);

      if (!canManageTicket(user, ticket)) {
        throw new AppError(
          'Only authorized support employees can add internal notes to this ticket.',
          403,
          null,
          'INTERNAL_NOTE_FORBIDDEN'
        );
      }

      const body = cleanText(req.body.body ?? req.body.note ?? req.body.message ?? req.body.content, 5000);
      const files = collectSupportFiles(req);
      if (!body && files.length === 0) {
        throw new AppError('Internal note content is required.', 400, null, 'EMPTY_INTERNAL_NOTE');
      }
      if (files.length > MAX_SUPPORT_FILES) {
        throw new AppError(`You can attach up to ${MAX_SUPPORT_FILES} files per internal note.`, 400, null, 'TOO_MANY_ATTACHMENTS');
      }

      storedFiles = await storeSupportFiles({ ticketId: ticket.id, files, uploadedById: user.id });

      let createdNote;
      try {
        createdNote = await prisma.$transaction(async (tx) => {
          const now = new Date();
          const note = await tx.supportMessage.create({
            data: {
              ticketId: ticket.id,
              authorId: user.id,
              body: body || 'Internal attachment added',
              isInternal: true,
              ...(storedFiles.length > 0
                ? {
                    attachments: {
                      create: storedFiles.map((file) => ({
                        id: file.id,
                        ticketId: ticket.id,
                        uploadedById: file.uploadedById,
                        fileName: file.fileName,
                        fileKey: file.fileKey,
                        mimeType: file.mimeType,
                        sizeBytes: file.sizeBytes
                      }))
                    }
                  }
                : {})
            },
            include: {
              author: { select: { id: true, fullName: true, role: true } },
              attachments: { orderBy: { createdAt: 'asc' } }
            }
          });

          await tx.supportTicket.update({
            where: { id: ticket.id },
            data: { lastActivityAt: now }
          });

          return note;
        });
      } catch (error) {
        await cleanupSupportFiles(storedFiles.map((file) => file.fileKey));
        storedFiles = [];
        throw error;
      }

      await markTicketRead(ticket.id, user.id);
      await safeNotify('internal-note', () =>
        supportNotificationService.notifyInternalNote({ ticket, note: createdNote, author: user })
      );

      return sendSuccess(res, 201, 'Internal note added successfully', {
        note: serializeMessage(createdNote, { includeInternal: true })
      });
    } catch (error) {
      if (storedFiles.length > 0) {
        await cleanupSupportFiles(storedFiles.map((file) => file.fileKey));
      }
      return next(error);
    }
  }

  // =========================================================================
  // ASSIGNMENT / REASSIGNMENT
  // =========================================================================

  static async assignTicket(req, res, next) {
    try {
      const user = req.user;
      const ticket = await prisma.supportTicket.findUnique({
        where: { id: req.params.id },
        include: TICKET_RELATION_INCLUDE
      });
      assertCanViewTicket(user, ticket);

      if (!canAssignTicket(user, ticket)) {
        throw new AppError(
          'Only authorized support employees can assign or reassign this ticket.',
          403,
          null,
          'ASSIGNMENT_FORBIDDEN'
        );
      }

      const assigneeId = String(req.body.assigneeId || req.body.assignedToId || req.body.userId || '').trim();
      if (!assigneeId) {
        throw new AppError('assigneeId is required.', 400, null, 'ASSIGNEE_REQUIRED');
      }

      const assignee = await prisma.user.findUnique({
        where: { id: assigneeId },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          status: true,
          branchId: true,
          branch: { select: { id: true, name: true, code: true } }
        }
      });

      if (!assignee || assignee.status !== 'ACTIVE') {
        throw new AppError('Assignee must be an active employee account.', 400, null, 'INVALID_ASSIGNEE');
      }
      if (!AUTHORIZED_HANDLER_ROLES.includes(assignee.role)) {
        throw new AppError(
          'Only Coordinators, Finance Officers, and Admin Directors can be assigned support tickets.',
          400,
          null,
          'INVALID_ASSIGNEE_ROLE'
        );
      }
      if (assignee.role !== ROLES.ADMIN_DIRECTOR) {
        if (!ticket.branchId || assignee.branchId !== ticket.branchId) {
          throw new AppError(
            'Access denied: assignee must belong to the same branch as the support ticket.',
            403,
            null,
            'ASSIGNEE_BRANCH_MISMATCH'
          );
        }
      }
      if (ticket.assignedToId === assignee.id) {
        throw new AppError('This support ticket is already assigned to that employee.', 400, null, 'ALREADY_ASSIGNED');
      }

      const previousAssignee = ticket.assignedTo || null;
      const reasonInput = cleanText(req.body.reason, 500);
      const isReassign = Boolean(ticket.assignedToId);
      const assignmentReason =
        reasonInput ||
        (isReassign
          ? `Reassigned from ${previousAssignee?.fullName || 'previous assignee'} to ${assignee.fullName}`
          : `Assigned to ${assignee.fullName}`);
      const statusReason = reasonInput || `Ticket assigned to ${assignee.fullName}`;
      const shouldStartProgress = ticket.status === 'OPEN';

      const updated = await prisma.$transaction(async (tx) => {
        const now = new Date();
        await tx.supportTicket.update({
          where: { id: ticket.id },
          data: {
            assignedToId: assignee.id,
            assignedAt: now,
            assignedById: user.id,
            lastActivityAt: now,
            ...(shouldStartProgress ? { status: 'IN_PROGRESS' } : {})
          }
        });

        await tx.supportAssignmentHistory.create({
          data: {
            ticketId: ticket.id,
            fromAssigneeId: previousAssignee?.id || null,
            toAssigneeId: assignee.id,
            assignedById: user.id,
            reason: assignmentReason
          }
        });

        if (shouldStartProgress) {
          await tx.supportStatusHistory.create({
            data: {
              ticketId: ticket.id,
              fromStatus: 'OPEN',
              toStatus: 'IN_PROGRESS',
              changedById: user.id,
              reason: statusReason
            }
          });
        }

        return tx.supportTicket.findUnique({
          where: { id: ticket.id },
          include: TICKET_DETAIL_INCLUDE
        });
      });

      await safeNotify('ticket-assigned', () =>
        supportNotificationService.notifyTicketAssigned({
          ticket: updated,
          assignee,
          actor: user,
          previousAssignee,
          requester: ticket.requester,
          isReassign,
          reason: reasonInput
        })
      );

      return sendSuccess(res, 200, isReassign ? 'Support ticket reassigned successfully' : 'Support ticket assigned successfully', {
        ticket: buildDetailPayload(updated, user, 0)
      });
    } catch (error) {
      return next(error);
    }
  }

  // =========================================================================
  // STATUS WORKFLOW + REOPEN
  // =========================================================================

  static async updateStatus(req, res, next) {
    try {
      const user = req.user;
      const ticket = await prisma.supportTicket.findUnique({
        where: { id: req.params.id },
        include: TICKET_RELATION_INCLUDE
      });
      assertCanViewTicket(user, ticket);

      if (!canManageTicket(user, ticket)) {
        throw new AppError(
          'Only authorized support employees can update the status of this ticket.',
          403,
          null,
          'STATUS_UPDATE_FORBIDDEN'
        );
      }

      const targetStatus = String(req.body.status || req.body.toStatus || '').trim().toUpperCase();
      if (!isValidStatus(targetStatus)) {
        throw new AppError(
          `Invalid target status. Allowed statuses: ${SUPPORT_STATUSES.join(', ')}.`,
          400,
          null,
          'INVALID_STATUS'
        );
      }
      if (targetStatus === ticket.status) {
        throw new AppError(`Support ticket is already in ${STATUS_LABELS[targetStatus]} status.`, 400, null, 'SAME_STATUS');
      }

      const reasonInput = cleanText(req.body.reason, 1000);

      // Reopening from a resolved/closed ticket follows the 7-day reopen rule.
      if (targetStatus === 'OPEN' && ['RESOLVED', 'CLOSED'].includes(ticket.status)) {
        if (!canReopenTicket(user, ticket)) {
          if (!isReopenWindowOpen(ticket)) {
            throw new AppError(
              'Support tickets can only be reopened within seven days after resolution.',
              400,
              null,
              'REOPEN_WINDOW_EXPIRED'
            );
          }
          throw new AppError('You are not authorized to reopen this support ticket.', 403, null, 'REOPEN_FORBIDDEN');
        }

        const reopenReason = reasonInput || 'Reopened by support team';
        const reopened = await prisma.$transaction(async (tx) => {
          const now = new Date();
          await tx.supportTicket.update({
            where: { id: ticket.id },
            data: {
              status: 'OPEN',
              resolvedAt: null,
              resolvedById: null,
              closedAt: null,
              reopenedAt: now,
              lastActivityAt: now
            }
          });
          await tx.supportStatusHistory.create({
            data: {
              ticketId: ticket.id,
              fromStatus: ticket.status,
              toStatus: 'OPEN',
              changedById: user.id,
              reason: reopenReason
            }
          });
          return tx.supportTicket.findUnique({
            where: { id: ticket.id },
            include: TICKET_DETAIL_INCLUDE
          });
        });

        await markTicketRead(reopened.id, user.id);
        await safeNotify('ticket-reopened', () =>
          supportNotificationService.notifyTicketReopened({
            ticket: reopened,
            actor: user,
            reason: reopenReason,
            requester: reopened.requester
          })
        );
        return sendSuccess(res, 200, 'Support ticket reopened successfully', {
          ticket: buildDetailPayload(reopened, user, 0)
        });
      }

      if (!canTransitionStatus(ticket.status, targetStatus)) {
        throw new AppError(
          `Invalid status transition from ${ticket.status} to ${targetStatus}. Allowed workflow: OPEN -> IN_PROGRESS -> WAITING_FOR_CUSTOMER -> RESOLVED -> CLOSED.`,
          400,
          null,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const reason = reasonInput || defaultStatusReason(ticket.status, targetStatus);
      const fromStatus = ticket.status;

      const updated = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const data = {
          status: targetStatus,
          lastActivityAt: now
        };
        if (targetStatus === 'RESOLVED') {
          data.resolvedAt = now;
          data.resolvedById = user.id;
          data.closedAt = null;
        }
        if (targetStatus === 'CLOSED') {
          data.closedAt = now;
        }

        await tx.supportTicket.update({ where: { id: ticket.id }, data });
        await tx.supportStatusHistory.create({
          data: {
            ticketId: ticket.id,
            fromStatus,
            toStatus: targetStatus,
            changedById: user.id,
            reason
          }
        });
        return tx.supportTicket.findUnique({
          where: { id: ticket.id },
          include: TICKET_DETAIL_INCLUDE
        });
      });

      await markTicketRead(updated.id, user.id);
      await safeNotify('ticket-status', () =>
        supportNotificationService.notifyStatusChanged({
          ticket: updated,
          fromStatus,
          toStatus: targetStatus,
          actor: user,
          reason,
          requester: updated.requester
        })
      );

      return sendSuccess(res, 200, `Support ticket status updated to ${STATUS_LABELS[targetStatus]}`, {
        ticket: buildDetailPayload(updated, user, 0)
      });
    } catch (error) {
      return next(error);
    }
  }

  static async reopenTicket(req, res, next) {
    try {
      const user = req.user;
      const ticket = await prisma.supportTicket.findUnique({
        where: { id: req.params.id },
        include: TICKET_DETAIL_INCLUDE
      });
      assertCanViewTicket(user, ticket);

      if (ticket.requesterId !== user.id && !canManageTicket(user, ticket)) {
        throw new AppError('You are not authorized to reopen this support ticket.', 403, null, 'REOPEN_FORBIDDEN');
      }

      if (!['RESOLVED', 'CLOSED'].includes(ticket.status)) {
        throw new AppError('Only resolved or closed support tickets can be reopened.', 400, null, 'TICKET_NOT_RESOLVED');
      }
      if (!isReopenWindowOpen(ticket)) {
        throw new AppError(
          'Support tickets can only be reopened within seven days after resolution.',
          400,
          null,
          'REOPEN_WINDOW_EXPIRED'
        );
      }

      const reason = cleanText(req.body.reason, 1000) || 'Reopened by user within the 7-day window';
      const fromStatus = ticket.status;

      const reopened = await prisma.$transaction(async (tx) => {
        const now = new Date();
        await tx.supportTicket.update({
          where: { id: ticket.id },
          data: {
            status: 'OPEN',
            resolvedAt: null,
            resolvedById: null,
            closedAt: null,
            reopenedAt: now,
            lastActivityAt: now
          }
        });
        await tx.supportStatusHistory.create({
          data: {
            ticketId: ticket.id,
            fromStatus,
            toStatus: 'OPEN',
            changedById: user.id,
            reason
          }
        });
        return tx.supportTicket.findUnique({
          where: { id: ticket.id },
          include: TICKET_DETAIL_INCLUDE
        });
      });

      await markTicketRead(reopened.id, user.id);
      await safeNotify('ticket-reopened', () =>
        supportNotificationService.notifyTicketReopened({
          ticket: reopened,
          actor: user,
          reason,
          requester: reopened.requester
        })
      );

      return sendSuccess(res, 200, 'Support ticket reopened successfully', {
        ticket: buildDetailPayload(reopened, user, 0)
      });
    } catch (error) {
      return next(error);
    }
  }

  // =========================================================================
  // ATTACHMENTS
  // =========================================================================

  static async downloadAttachment(req, res, next) {
    try {
      const user = req.user;
      const attachment = await prisma.supportAttachment.findUnique({
        where: { id: req.params.id },
        include: { message: { select: { id: true, isInternal: true } } }
      });
      if (!attachment) {
        throw new AppError('Support attachment not found.', 404, null, 'ATTACHMENT_NOT_FOUND');
      }

      const ticket = await prisma.supportTicket.findUnique({
        where: { id: attachment.ticketId },
        select: { id: true, requesterId: true, branchId: true, routedToRole: true, assignedToId: true, status: true }
      });
      assertCanViewTicket(user, ticket);

      if (attachment.message?.isInternal && !canViewInternalNotes(user, ticket)) {
        throw new AppError('Access denied: internal note attachments are restricted.', 403, null, 'ATTACHMENT_FORBIDDEN');
      }

      const buffer = await readSupportFile(attachment.fileKey);
      const safeFileName = String(attachment.fileName || 'attachment')
        .replace(/[\r\n"]/g, '_')
        .slice(0, 200);

      res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).send(buffer);
    } catch (error) {
      return next(error);
    }
  }

  // =========================================================================
  // ASSIGNEES DIRECTORY
  // =========================================================================

  static async listAssignees(req, res, next) {
    try {
      const user = req.user;
      const { ticketId, branchId } = req.query || {};
      let resolvedBranchId = null;

      if (ticketId) {
        const ticket = await prisma.supportTicket.findUnique({
          where: { id: String(ticketId) },
          select: { id: true, requesterId: true, branchId: true, routedToRole: true, assignedToId: true, status: true }
        });
        assertCanViewTicket(user, ticket);
        if (!canAssignTicket(user, ticket)) {
          throw new AppError('Only authorized support employees can list assignees for this ticket.', 403, null, 'FORBIDDEN');
        }
        resolvedBranchId = ticket.branchId || null;
      } else {
        if (branchId) {
          if (user.role !== ROLES.ADMIN_DIRECTOR && branchId !== user.branchId) {
            throw new AppError('Access denied: you can only view assignees in your assigned branch.', 403, null, 'BRANCH_FORBIDDEN');
          }
          resolvedBranchId = String(branchId);
        } else if (user.role !== ROLES.ADMIN_DIRECTOR) {
          resolvedBranchId = user.branchId || null;
        }
      }

      const where = {
        status: 'ACTIVE',
        role: { in: AUTHORIZED_HANDLER_ROLES }
      };

      if (resolvedBranchId) {
        where.OR = [{ role: ROLES.ADMIN_DIRECTOR }, { branchId: resolvedBranchId }];
      } else if (user.role !== ROLES.ADMIN_DIRECTOR) {
        where.role = ROLES.ADMIN_DIRECTOR;
      }

      const assignees = await prisma.user.findMany({
        where,
        orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
        select: {
          id: true,
          fullName: true,
          role: true,
          branchId: true,
          branch: { select: { id: true, name: true, code: true } }
        }
      });

      return sendSuccess(res, 200, 'Assignable support employees retrieved successfully', { assignees });
    } catch (error) {
      return next(error);
    }
  }

  // =========================================================================
  // DASHBOARD
  // =========================================================================

  static async getDashboard(req, res, next) {
    try {
      const user = req.user;
      const now = new Date();
      const visibility = buildTicketVisibilityWhere(user);

      const tickets = await prisma.supportTicket.findMany({
        where: visibility,
        select: {
          id: true,
          requesterId: true,
          branchId: true,
          routedToRole: true,
          assignedToId: true,
          status: true,
          category: true,
          priority: true,
          dueAt: true,
          isEscalated: true,
          createdAt: true,
          resolvedAt: true,
          closedAt: true,
          reopenedAt: true,
          lastActivityAt: true
        }
      });

      const unreadMap = await computeUnreadMap(tickets, user);
      const counts = {
        total: tickets.length,
        open: 0,
        inProgress: 0,
        waitingForCustomer: 0,
        resolved: 0,
        closed: 0,
        overdue: 0,
        escalated: 0,
        unassigned: 0,
        assignedToMe: 0,
        myRequests: 0,
        unreadTickets: 0,
        unreadMessages: 0
      };
      const categoryMap = new Map();
      const statusMap = new Map();

      for (const ticket of tickets) {
        if (ticket.status === 'OPEN') counts.open += 1;
        if (ticket.status === 'IN_PROGRESS') counts.inProgress += 1;
        if (ticket.status === 'WAITING_FOR_CUSTOMER') counts.waitingForCustomer += 1;
        if (ticket.status === 'RESOLVED') counts.resolved += 1;
        if (ticket.status === 'CLOSED') counts.closed += 1;
        if (isOverdue(ticket, now)) counts.overdue += 1;
        if (ticket.isEscalated) counts.escalated += 1;
        if (ACTIVE_STATUSES.includes(ticket.status) && !ticket.assignedToId && isHandlerRole(user.role)) {
          counts.unassigned += 1;
        }
        if (ticket.assignedToId === user.id) counts.assignedToMe += 1;
        if (ticket.requesterId === user.id) counts.myRequests += 1;

        const unread = unreadMap.get(ticket.id) || { unreadCount: 0 };
        if (unread.unreadCount > 0) {
          counts.unreadTickets += 1;
          counts.unreadMessages += unread.unreadCount;
        }

        categoryMap.set(ticket.category, (categoryMap.get(ticket.category) || 0) + 1);
        statusMap.set(ticket.status, (statusMap.get(ticket.status) || 0) + 1);
      }

      const categoryBreakdown = SUPPORT_CATEGORIES.map((category) => ({
        category,
        label: CATEGORY_LABELS[category],
        count: categoryMap.get(category) || 0
      })).filter((item) => item.count > 0);

      const statusBreakdown = SUPPORT_STATUSES.map((status) => ({
        status,
        label: STATUS_LABELS[status],
        count: statusMap.get(status) || 0
      }));

      // Role-specific branch breakdown.
      let branchBreakdown = [];
      if (user.role === ROLES.ADMIN_DIRECTOR) {
        const branches = await prisma.branch.findMany({
          orderBy: { name: 'asc' },
          select: { id: true, name: true, code: true }
        });
        branchBreakdown = branches.map((branch) => {
          const branchTickets = tickets.filter((ticket) => ticket.branchId === branch.id);
          return {
            branchId: branch.id,
            name: branch.name,
            code: branch.code,
            total: branchTickets.length,
            active: branchTickets.filter((ticket) => ACTIVE_STATUSES.includes(ticket.status)).length,
            overdue: branchTickets.filter((ticket) => isOverdue(ticket, now)).length
          };
        });
      } else if ([ROLES.COORDINATOR, ROLES.FINANCE].includes(user.role) && user.branchId) {
        const branch = await prisma.branch.findUnique({
          where: { id: user.branchId },
          select: { id: true, name: true, code: true }
        });
        if (branch) {
          const branchTickets = tickets.filter((ticket) => ticket.branchId === branch.id);
          branchBreakdown = [
            {
              branchId: branch.id,
              name: branch.name,
              code: branch.code,
              total: branchTickets.length,
              active: branchTickets.filter((ticket) => ACTIVE_STATUSES.includes(ticket.status)).length,
              overdue: branchTickets.filter((ticket) => isOverdue(ticket, now)).length
            }
          ];
        }
      }

      const recentTicketsRaw = await prisma.supportTicket.findMany({
        where: visibility,
        include: TICKET_RELATION_INCLUDE,
        orderBy: [{ lastActivityAt: 'desc' }, { createdAt: 'desc' }],
        take: 5
      });
      const recentUnread = await computeUnreadMap(recentTicketsRaw, user);

      const overdueTicketsRaw = await prisma.supportTicket.findMany({
        where: {
          AND: [visibility, { status: { in: ACTIVE_STATUSES } }, { dueAt: { lt: now } }]
        },
        include: TICKET_RELATION_INCLUDE,
        orderBy: { dueAt: 'asc' },
        take: 5
      });
      const overdueUnread = await computeUnreadMap(overdueTicketsRaw, user);

      let escalatedTickets = [];
      if (isHandlerRole(user.role)) {
        const escalatedRaw = await prisma.supportTicket.findMany({
          where: { AND: [visibility, { isEscalated: true }] },
          include: TICKET_RELATION_INCLUDE,
          orderBy: [{ lastActivityAt: 'desc' }],
          take: 5
        });
        const escalatedUnread = await computeUnreadMap(escalatedRaw, user);
        escalatedTickets = escalatedRaw.map((ticket) =>
          serializeTicket(ticket, user, {
            includeRelations: true,
            unreadCount: escalatedUnread.get(ticket.id)?.unreadCount || 0,
            messageCount: escalatedUnread.get(ticket.id)?.messageCount || 0
          })
        );
      }

      let branchQueueCount = 0;
      if (isHandlerRole(user.role)) {
        if (user.role === ROLES.ADMIN_DIRECTOR) {
          branchQueueCount = counts.unassigned;
        } else if (user.branchId) {
          branchQueueCount = tickets.filter(
            (ticket) =>
              ticket.branchId === user.branchId &&
              ticket.routedToRole === user.role &&
              !ticket.assignedToId &&
              ACTIVE_STATUSES.includes(ticket.status)
          ).length;
        }
      }

      return sendSuccess(res, 200, 'Support dashboard retrieved successfully', {
        role: user.role,
        isHandler: isHandlerRole(user.role),
        branch: user.branch
          ? { id: user.branch.id, name: user.branch.name, code: user.branch.code }
          : user.branchId
            ? { id: user.branchId }
            : null,
        counts,
        statusBreakdown,
        categoryBreakdown,
        branchBreakdown,
        branchQueueCount,
        recentTickets: recentTicketsRaw.map((ticket) =>
          serializeTicket(ticket, user, {
            includeRelations: true,
            unreadCount: recentUnread.get(ticket.id)?.unreadCount || 0,
            messageCount: recentUnread.get(ticket.id)?.messageCount || 0
          })
        ),
        overdueTickets: overdueTicketsRaw.map((ticket) =>
          serializeTicket(ticket, user, {
            includeRelations: true,
            unreadCount: overdueUnread.get(ticket.id)?.unreadCount || 0,
            messageCount: overdueUnread.get(ticket.id)?.messageCount || 0
          })
        ),
        escalatedTickets
      });
    } catch (error) {
      return next(error);
    }
  }

  // =========================================================================
  // SUPPORT REPORTS
  // =========================================================================

  static async getReports(req, res, next) {
    try {
      const user = req.user;
      const query = req.query || {};
      const from = parseDateBoundary(query.from, false);
      const to = parseDateBoundary(query.to, true);
      if (from && to && from > to) {
        throw new AppError('The report start date must be before the end date.', 400, null, 'INVALID_DATE_RANGE');
      }

      const andFilters = [];
      if (user.role === ROLES.ADMIN_DIRECTOR) {
        // Global support reporting across all four branches.
      } else if (user.role === ROLES.COORDINATOR || user.role === ROLES.FINANCE) {
        if (!user.branchId) {
          throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
        }
        andFilters.push({ branchId: user.branchId, routedToRole: user.role });
      } else {
        throw new AppError('Support reports are only available to authorized support staff.', 403, null, 'FORBIDDEN');
      }

      if (from) andFilters.push({ createdAt: { gte: from } });
      if (to) andFilters.push({ createdAt: { lte: to } });

      const where = andFilters.length > 0 ? { AND: andFilters } : {};
      const tickets = await prisma.supportTicket.findMany({
        where,
        select: {
          id: true,
          status: true,
          category: true,
          priority: true,
          branchId: true,
          assignedToId: true,
          isEscalated: true,
          dueAt: true,
          reopenedAt: true,
          createdAt: true,
          resolvedAt: true,
          closedAt: true,
          branch: { select: { id: true, name: true, code: true } }
        }
      });

      const now = new Date();
      const byStatus = Object.fromEntries(SUPPORT_STATUSES.map((status) => [status, 0]));
      const byCategory = Object.fromEntries(SUPPORT_CATEGORIES.map((category) => [category, 0]));
      const byPriority = Object.fromEntries(SUPPORT_PRIORITIES.map((priority) => [priority, 0]));
      const branchMap = new Map();
      const assigneeMap = new Map();
      let overdue = 0;
      let escalated = 0;
      let reopened = 0;
      let resolutionHoursSum = 0;
      let resolutionSamples = 0;

      for (const ticket of tickets) {
        byStatus[ticket.status] = (byStatus[ticket.status] || 0) + 1;
        byCategory[ticket.category] = (byCategory[ticket.category] || 0) + 1;
        byPriority[ticket.priority] = (byPriority[ticket.priority] || 0) + 1;
        if (isOverdue(ticket, now)) overdue += 1;
        if (ticket.isEscalated) escalated += 1;
        if (ticket.reopenedAt) reopened += 1;
        if (ticket.resolvedAt) {
          resolutionHoursSum +=
            (new Date(ticket.resolvedAt).getTime() - new Date(ticket.createdAt).getTime()) / (1000 * 60 * 60);
          resolutionSamples += 1;
        }
        if (ticket.branchId) {
          const key = ticket.branchId;
          const existing = branchMap.get(key) || {
            branchId: key,
            name: ticket.branch?.name || 'Unknown branch',
            code: ticket.branch?.code || '',
            total: 0,
            resolved: 0,
            overdue: 0
          };
          existing.total += 1;
          if (['RESOLVED', 'CLOSED'].includes(ticket.status)) existing.resolved += 1;
          if (isOverdue(ticket, now)) existing.overdue += 1;
          branchMap.set(key, existing);
        }
        if (ticket.assignedToId) {
          assigneeMap.set(ticket.assignedToId, (assigneeMap.get(ticket.assignedToId) || 0) + 1);
        }
      }

      if (user.role === ROLES.ADMIN_DIRECTOR) {
        const branches = await prisma.branch.findMany({
          orderBy: { name: 'asc' },
          select: { id: true, name: true, code: true }
        });
        for (const branch of branches) {
          if (!branchMap.has(branch.id)) {
            branchMap.set(branch.id, {
              branchId: branch.id,
              name: branch.name,
              code: branch.code,
              total: 0,
              resolved: 0,
              overdue: 0
            });
          }
        }
      }

      const assigneeIds = Array.from(assigneeMap.keys());
      let topAssignees = [];
      if (assigneeIds.length > 0) {
        const assignees = await prisma.user.findMany({
          where: { id: { in: assigneeIds } },
          select: { id: true, fullName: true, role: true }
        });
        const nameMap = new Map(assignees.map((assignee) => [assignee.id, assignee]));
        topAssignees = assigneeIds
          .map((id) => ({
            id,
            fullName: nameMap.get(id)?.fullName || 'Support Employee',
            role: nameMap.get(id)?.role || null,
            assignedCount: assigneeMap.get(id) || 0
          }))
          .sort((a, b) => b.assignedCount - a.assignedCount)
          .slice(0, 5);
      }

      const total = tickets.length;
      const resolvedOrClosed = byStatus.RESOLVED + byStatus.CLOSED;
      const active = byStatus.OPEN + byStatus.IN_PROGRESS + byStatus.WAITING_FOR_CUSTOMER;

      return sendSuccess(res, 200, 'Support reports retrieved successfully', {
        generatedAt: now,
        scope: user.role === ROLES.ADMIN_DIRECTOR ? 'ALL_BRANCHES' : 'BRANCH',
        filters: { from, to },
        summary: {
          total,
          active,
          resolvedOrClosed,
          overdue,
          escalated,
          reopened,
          resolutionRate: total > 0 ? Math.round((resolvedOrClosed / total) * 10000) / 100 : 0,
          avgResolutionHours:
            resolutionSamples > 0 ? Math.round((resolutionHoursSum / resolutionSamples) * 100) / 100 : 0
        },
        byStatus: SUPPORT_STATUSES.map((status) => ({ status, label: STATUS_LABELS[status], count: byStatus[status] || 0 })),
        byCategory: SUPPORT_CATEGORIES.map((category) => ({
          category,
          label: CATEGORY_LABELS[category],
          count: byCategory[category] || 0
        })),
        byPriority: SUPPORT_PRIORITIES.map((priority) => ({ priority, count: byPriority[priority] || 0 })),
        byBranch: Array.from(branchMap.values()),
        topAssignees
      });
    } catch (error) {
      return next(error);
    }
  }

  // =========================================================================
  // FAQ ADMINISTRATION (ADMIN DIRECTOR)
  // =========================================================================

  static async listAllFaqs(req, res, next) {
    try {
      const faqs = await prisma.supportFaq.findMany({
        orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }]
      });
      return sendSuccess(res, 200, 'Support FAQs retrieved successfully', { faqs });
    } catch (error) {
      next(error);
    }
  }

  static async createFaq(req, res, next) {
    try {
      const question = cleanText(req.body.question, 255);
      const answer = cleanText(req.body.answer, 5000);
      const category = req.body.category ? String(req.body.category).trim().toUpperCase() : null;
      const displayOrder = parseInt(req.body.displayOrder, 10);
      if (!question || question.length < 5) {
        throw new AppError('FAQ question is required and must be at least 5 characters long.', 400, null, 'INVALID_FAQ_QUESTION');
      }
      if (!answer || answer.length < 5) {
        throw new AppError('FAQ answer is required and must be at least 5 characters long.', 400, null, 'INVALID_FAQ_ANSWER');
      }
      if (category && !isValidCategory(category)) {
        throw new AppError('Invalid FAQ category.', 400, null, 'INVALID_SUPPORT_CATEGORY');
      }
      const faq = await prisma.supportFaq.create({
        data: {
          question,
          answer,
          category: category || null,
          displayOrder: Number.isFinite(displayOrder) ? displayOrder : 0,
          isActive: req.body.isActive === undefined ? true : Boolean(req.body.isActive)
        }
      });
      return sendSuccess(res, 201, 'Support FAQ created successfully', { faq });
    } catch (error) {
      next(error);
    }
  }

  static async updateFaq(req, res, next) {
    try {
      const existing = await prisma.supportFaq.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        throw new AppError('Support FAQ not found.', 404, null, 'FAQ_NOT_FOUND');
      }
      const data = {};
      if (req.body.question !== undefined) {
        const question = cleanText(req.body.question, 255);
        if (question.length < 5) {
          throw new AppError('FAQ question must be at least 5 characters long.', 400, null, 'INVALID_FAQ_QUESTION');
        }
        data.question = question;
      }
      if (req.body.answer !== undefined) {
        const answer = cleanText(req.body.answer, 5000);
        if (answer.length < 5) {
          throw new AppError('FAQ answer must be at least 5 characters long.', 400, null, 'INVALID_FAQ_ANSWER');
        }
        data.answer = answer;
      }
      if (req.body.category !== undefined) {
        const category = req.body.category ? String(req.body.category).trim().toUpperCase() : null;
        if (category && !isValidCategory(category)) {
          throw new AppError('Invalid FAQ category.', 400, null, 'INVALID_SUPPORT_CATEGORY');
        }
        data.category = category;
      }
      if (req.body.displayOrder !== undefined) {
        const displayOrder = parseInt(req.body.displayOrder, 10);
        data.displayOrder = Number.isFinite(displayOrder) ? displayOrder : existing.displayOrder;
      }
      if (req.body.isActive !== undefined) {
        data.isActive = Boolean(req.body.isActive);
      }
      const faq = await prisma.supportFaq.update({ where: { id: req.params.id }, data });
      return sendSuccess(res, 200, 'Support FAQ updated successfully', { faq });
    } catch (error) {
      next(error);
    }
  }

  static async deleteFaq(req, res, next) {
    try {
      const existing = await prisma.supportFaq.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        throw new AppError('Support FAQ not found.', 404, null, 'FAQ_NOT_FOUND');
      }
      await prisma.supportFaq.delete({ where: { id: req.params.id } });
      return sendSuccess(res, 200, 'Support FAQ deleted successfully', null);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = SupportController;

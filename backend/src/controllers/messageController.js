const fs = require('fs');
const path = require('path');
const { prisma } = require('../config/prisma');
const { sendSuccess, AppError } = require('../utils/response');
const { ROLES } = require('../config/roles');
const logger = require('../utils/logger');
const realtimeMessageService = require('../services/realtimeMessageService');
const CallSignalingService = require('../services/callSignalingService');
const {
  assertNotExternalDocumentUrl,
  storePrivateMessageAttachment,
  readPrivateMessageAttachmentFile
} = require('../utils/secureDocumentStorage');

const COMPANY_MESSAGING_ROLES = [
  ROLES.COORDINATOR,
  ROLES.ADMIN_DIRECTOR,
  ROLES.STAFF,
  ROLES.FINANCE
];

const SENDER_SELECT = {
  id: true,
  fullName: true,
  email: true,
  role: true
};

const BOOKING_SUMMARY_SELECT = {
  id: true,
  reference: true,
  title: true,
  eventType: true,
  preferredDate: true,
  locationName: true,
  branchId: true,
  assignedCoordinatorId: true,
  customerId: true,
  status: true,
  eventStatus: true,
  branch: {
    select: { id: true, name: true, code: true }
  },
  customer: {
    select: { id: true, fullName: true, email: true, phone: true }
  },
  assignedCoordinator: {
    select: { id: true, fullName: true, email: true, phone: true, role: true }
  }
};

function sanitizeAttachmentForClient(att, conversationId) {
  if (!att || typeof att !== 'object') return null;
  const attachmentId = att.id || null;
  const { fileKey, malwareScan, ...rest } = att;
  return {
    ...rest,
    id: attachmentId,
    previewUrl: attachmentId && conversationId
      ? `/api/messages/conversations/${conversationId}/attachments/${attachmentId}`
      : null,
    downloadUrl: attachmentId && conversationId
      ? `/api/messages/conversations/${conversationId}/attachments/${attachmentId}?download=1`
      : null
  };
}

function getMessageDeliveryState(msg) {
  if (msg?.readAt || msg?.isRead) return 'READ';
  if (msg?.deliveredAt) return 'DELIVERED';
  return 'SENT';
}

function removeLegacyMeetDetails(message) {
  if (message?.messageType !== 'MEETING') return;
  if (message.meetingMetadata) {
    message.meetingMetadata = { ...message.meetingMetadata };
    delete message.meetingMetadata.googleMeetLink;
    delete message.meetingMetadata.googleEventId;
    delete message.meetingMetadata.conferenceStatus;
    delete message.meetingMetadata.reminders;
  }
  if (message.consultation) {
    message.consultation = { ...message.consultation, locationOrLink: null };
    delete message.consultation.googleEventId;
    delete message.consultation.conferenceStatus;
  }
}

function serializeMessageForViewer(msg, viewerUser) {
  if (!msg) return null;
  const isCustomer = viewerUser?.role === ROLES.CUSTOMER;

  if (isCustomer && msg.isInternalOnly) {
    return null;
  }

  const copy = { ...msg };
  removeLegacyMeetDetails(copy);

  if (copy.isDeleted) {
    copy.content = 'This message was deleted';
    copy.attachments = [];
    copy.meetingMetadata = null;
  } else if (Array.isArray(copy.attachments)) {
    copy.attachments = copy.attachments
      .map((att) => sanitizeAttachmentForClient(att, copy.conversationId))
      .filter(Boolean);
  }

  if (copy.replyTo) {
    if (isCustomer && copy.replyTo.isInternalOnly) {
      copy.replyTo = null;
    } else if (copy.replyTo.isDeleted) {
      copy.replyTo = {
        ...copy.replyTo,
        content: 'Original message was deleted',
        attachments: [],
        meetingMetadata: null
      };
    } else if (Array.isArray(copy.replyTo.attachments)) {
      copy.replyTo = {
        ...copy.replyTo,
        attachments: copy.replyTo.attachments
          .map((att) => sanitizeAttachmentForClient(att, copy.conversationId))
          .filter(Boolean)
      };
    }
    removeLegacyMeetDetails(copy.replyTo);
  }

  copy.deliveryState = getMessageDeliveryState(copy);
  return copy;
}

function buildConversationListWhereForUser(user, query = {}) {
  if (user.role === ROLES.CUSTOMER) {
    return { booking: { customerId: user.id } };
  }

  if (user.role === ROLES.ADMIN_DIRECTOR) {
    if (query.branchId) {
      return { booking: { branchId: query.branchId } };
    }
    return {};
  }

  if (!user.branchId) {
    throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
  }

  if (user.role === ROLES.COORDINATOR || user.role === ROLES.FINANCE) {
    if (query.scope === 'branch' || user.role === ROLES.FINANCE) {
      return { booking: { branchId: user.branchId } };
    }
    return {
      booking: {
        branchId: user.branchId,
        OR: [
          { assignedCoordinatorId: user.id },
          { assignedCoordinatorId: null },
          { staffAssignments: { some: { staffId: user.id } } }
        ]
      }
    };
  }

  if (user.role === ROLES.STAFF) {
    return {
      booking: {
        branchId: user.branchId,
        OR: [
          { staffAssignments: { some: { staffId: user.id } } },
          { staffTasks: { some: { assignedStaffId: user.id } } }
        ]
      }
    };
  }

  throw new AppError('You are not authorized to access booking conversations.', 403);
}

async function assertConversationAccess(user, booking) {
  if (!user || !booking) {
    throw new AppError('Conversation booking access could not be verified.', 403);
  }

  if (user.role === ROLES.CUSTOMER) {
    if (booking.customerId !== user.id) {
      throw new AppError('You are not authorized to access this conversation', 403);
    }
    return true;
  }

  if (user.role === ROLES.ADMIN_DIRECTOR) {
    return true;
  }

  if (!COMPANY_MESSAGING_ROLES.includes(user.role)) {
    throw new AppError('You are not authorized to access this conversation.', 403);
  }

  if (!user.branchId) {
    throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
  }

  if (!booking.branchId) {
    throw new AppError('This booking requires Central Admin Review.', 403, null, 'CENTRAL_REVIEW_REQUIRED');
  }

  if (booking.branchId !== user.branchId) {
    throw new AppError('Access denied: this booking belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN');
  }

  if (user.role === ROLES.STAFF) {
    const hasStaffAssignment =
      (Array.isArray(booking.staffAssignments) && booking.staffAssignments.some((a) => a.staffId === user.id)) ||
      (typeof prisma.staffTask?.findFirst === 'function' &&
        Boolean(
          await prisma.staffTask.findFirst({
            where: { bookingId: booking.id, assignedStaffId: user.id },
            select: { id: true }
          })
        ));
    if (!hasStaffAssignment) {
      throw new AppError(
        'Access denied: you are not assigned to tasks on this booking.',
        403,
        null,
        'STAFF_NOT_ASSIGNED'
      );
    }
  }

  return true;
}

async function createAuditRecord({ actorId, action, entity = 'Message', entityId, priorState = null, newState = null, reason = null, req = null }) {
  if (!prisma.auditLog || typeof prisma.auditLog.create !== 'function') return;
  try {
    await prisma.auditLog.create({
      data: {
        actorId: actorId || null,
        action,
        entity,
        entityId,
        priorState,
        newState,
        reason,
        ipAddress: req?.ip || null
      }
    });
  } catch (err) {
    logger.warn(`Audit log creation skipped (${action}): ${err.message}`);
  }
}

async function resolveConversationParticipants(booking) {
  const participantIds = new Set();
  if (booking?.customerId) participantIds.add(booking.customerId);
  if (booking?.assignedCoordinatorId) participantIds.add(booking.assignedCoordinatorId);
  if (Array.isArray(booking?.staffAssignments)) {
    for (const assign of booking.staffAssignments) {
      if (assign?.staffId) participantIds.add(assign.staffId);
    }
  }
  return Array.from(participantIds);
}

async function createMessageNotifications({ booking, conversationId, sender, message, internalOnly }) {
  if (!prisma.notification || typeof prisma.notification.create !== 'function') return;
  try {
    const recipientIds = new Set();

    if (sender.role === ROLES.CUSTOMER) {
      if (booking.assignedCoordinatorId && booking.assignedCoordinatorId !== sender.id) {
        recipientIds.add(booking.assignedCoordinatorId);
      } else if (booking.branchId && typeof prisma.user?.findMany === 'function') {
        const branchCoordinators = await prisma.user.findMany({
          where: {
            branchId: booking.branchId,
            role: ROLES.COORDINATOR,
            status: 'ACTIVE'
          },
          select: { id: true }
        });
        for (const coord of branchCoordinators) {
          if (coord.id !== sender.id) recipientIds.add(coord.id);
        }
      }
    } else if (internalOnly) {
      if (booking.assignedCoordinatorId && booking.assignedCoordinatorId !== sender.id) {
        recipientIds.add(booking.assignedCoordinatorId);
      }
      if (booking.branchId && typeof prisma.user?.findMany === 'function') {
        const branchCoordinators = await prisma.user.findMany({
          where: {
            branchId: booking.branchId,
            role: { in: [ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR] },
            status: 'ACTIVE'
          },
          select: { id: true }
        });
        for (const staffUser of branchCoordinators) {
          if (staffUser.id !== sender.id) recipientIds.add(staffUser.id);
        }
      }
    } else if (booking.customerId && booking.customerId !== sender.id) {
      recipientIds.add(booking.customerId);
    }

    const previewText =
      message.messageType === 'MEETING'
        ? 'Consultation details shared.'
        : message.messageType === 'AUDIO'
          ? 'Sent a voice message.'
          : (message.content || 'Sent an attachment.').slice(0, 140);

    for (const recipientId of recipientIds) {
      const isRecipientCustomer = recipientId === booking.customerId;
      await prisma.notification.create({
        data: {
          recipientId,
          title: internalOnly
            ? `Internal Note: ${booking.reference || booking.title || 'Booking'}`
            : message.messageType === 'MEETING'
              ? `Consultation: ${booking.reference || booking.title || 'Booking'}`
              : `New Message from ${sender.fullName || 'AZRA'}`,
          message: previewText,
          type: 'MESSAGE',
          link: isRecipientCustomer
            ? `/portal/messages?conversationId=${conversationId}`
            : `/company/messages?conversationId=${conversationId}`
        }
      });
    }
  } catch (err) {
    logger.warn(`Failed to create message notification: ${err.message}`);
  }
}

async function markUndeliveredForRecipient(conversations, user) {
  if (!Array.isArray(conversations) || conversations.length === 0) return;
  if (typeof prisma.message?.findMany !== 'function' || typeof prisma.message?.updateMany !== 'function') return;

  try {
    const convIds = conversations.map((c) => c.id);
    const undelivered = await prisma.message.findMany({
      where: {
        conversationId: { in: convIds },
        senderId: { not: user.id },
        deliveredAt: null,
        isDeleted: false,
        ...(user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {})
      },
      select: { id: true, conversationId: true, senderId: true, isInternalOnly: true }
    });

    if (!Array.isArray(undelivered) || undelivered.length === 0) return;

    const now = new Date();
    await prisma.message.updateMany({
      where: { id: { in: undelivered.map((m) => m.id) } },
      data: { deliveredAt: now }
    });

    const groupedByConv = new Map();
    for (const m of undelivered) {
      if (!groupedByConv.has(m.conversationId)) {
        groupedByConv.set(m.conversationId, []);
      }
      groupedByConv.get(m.conversationId).push(m);
    }

    for (const [convId, items] of groupedByConv.entries()) {
      const senderIds = Array.from(new Set(items.map((m) => m.senderId)));
      realtimeMessageService.emitToUsers(
        senderIds,
        'message:delivered',
        {
          conversationId: convId,
          messageIds: items.map((m) => m.id),
          deliveredAt: now.toISOString(),
          recipientId: user.id
        },
        { internalOnly: false }
      );
    }
  } catch (err) {
    logger.debug(`Skipped undelivered tick sweep: ${err.message}`);
  }
}

class MessageController {
  /**
   * Helper: Ensure planning channel conversations exist for customer bookings
   * without injecting any fake or hardcoded demo messages.
   */
  static async ensureConversationsForCustomer(customerId) {
    try {
      const customerBookings = await prisma.booking.findMany({
        where: { customerId },
        include: {
          conversations: true
        }
      });

      for (const booking of customerBookings) {
        if (!booking.conversations || booking.conversations.length === 0) {
          await prisma.conversation.create({
            data: {
              bookingId: booking.id,
              title: `${booking.title || 'Event'} - Direct Planning Channel`
            }
          });
        }
      }
    } catch (err) {
      logger.error('Failed to ensure customer conversation channels:', err);
    }
  }

  /**
   * GET /api/messages/stream
   * Opens an authenticated SSE real-time messaging stream for the user.
   */
  static async streamEvents(req, res, next) {
    try {
      const user = req.user;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
      }

      const client = realtimeMessageService.addClient(user, res);

      // Mark any pending incoming messages delivered immediately on stream connect
      const whereClause = buildConversationListWhereForUser(user, {});
      const userConvs = await prisma.conversation.findMany({
        where: whereClause,
        select: { id: true }
      });
      await markUndeliveredForRecipient(userConvs, user);

      realtimeMessageService.writeEvent(client, 'connected', {
        userId: user.id,
        role: user.role,
        onlineUserIds: realtimeMessageService.getOnlineUserIds(),
        connectedAt: new Date().toISOString()
      });

      req.on('close', () => {
        realtimeMessageService.removeClient(client);
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/messages/conversations
   * Fetch all authorized booking conversations for the authenticated user.
   */
  static async getConversations(req, res, next) {
    try {
      const user = req.user;

      if (user.role === ROLES.CUSTOMER) {
        await MessageController.ensureConversationsForCustomer(user.id);
      }

      const whereClause = buildConversationListWhereForUser(user, req.query || {});

      const conversations = await prisma.conversation.findMany({
        where: whereClause,
        include: {
          booking: {
            select: BOOKING_SUMMARY_SELECT
          },
          messages: {
            where: user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {},
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: {
              sender: { select: SENDER_SELECT }
            }
          }
        },
        orderBy: { updatedAt: 'desc' }
      });

      await markUndeliveredForRecipient(conversations, user);

      const augmented = await Promise.all(
        conversations.map(async (conv) => {
          const unreadCount = await prisma.message.count({
            where: {
              conversationId: conv.id,
              senderId: { not: user.id },
              isRead: false,
              isDeleted: false,
              ...(user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {})
            }
          });

          const rawLast = conv.messages?.[0] || null;
          const sanitizedLast = rawLast ? serializeMessageForViewer(rawLast, user) : null;
          const counterpartyId =
            user.role === ROLES.CUSTOMER
              ? conv.booking?.assignedCoordinator?.id || conv.booking?.assignedCoordinatorId
              : conv.booking?.customer?.id || conv.booking?.customerId;

          return {
            ...conv,
            unreadCount,
            lastMessage: sanitizedLast,
            counterpartyOnline:
              realtimeMessageService.isUserOnline(counterpartyId) ||
              CallSignalingService.isUserOnline(counterpartyId)
          };
        })
      );

      return sendSuccess(res, 200, 'Conversations retrieved successfully', augmented);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/messages/conversations/:id
   * Fetch full message history & linked booking consultations, and mark incoming messages read.
   */
  static async getConversationById(req, res, next) {
    try {
      const { id } = req.params;
      const user = req.user;

      const conversation = await prisma.conversation.findUnique({
        where: { id },
        include: {
          booking: {
            include: {
              branch: { select: { id: true, name: true, code: true } },
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true, role: true } },
              staffAssignments: { select: { staffId: true } }
            }
          }
        }
      });

      if (!conversation) {
        throw new AppError('Conversation thread not found', 404);
      }

      await assertConversationAccess(user, conversation.booking);

      const messages = await prisma.message.findMany({
        where: {
          conversationId: id,
          ...(user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {})
        },
        include: {
          sender: { select: SENDER_SELECT },
          replyTo: {
            select: {
              id: true,
              senderId: true,
              content: true,
              messageType: true,
              isInternalOnly: true,
              isDeleted: true,
              attachments: true,
              createdAt: true,
              sender: { select: SENDER_SELECT }
            }
          },
        },
        orderBy: { createdAt: 'asc' }
      });

      const now = new Date();
      let unreadIncoming = [];
      if (typeof prisma.message.findMany === 'function') {
        unreadIncoming = messages.filter(
          (m) =>
            m.senderId !== user.id &&
            !m.isDeleted &&
            (!m.isRead || !m.readAt) &&
            (user.role !== ROLES.CUSTOMER || !m.isInternalOnly)
        );
      }

      if (unreadIncoming.length > 0 || typeof prisma.message.updateMany === 'function') {
        await prisma.message.updateMany({
          where: {
            conversationId: id,
            senderId: { not: user.id },
            isRead: false,
            ...(user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {})
          },
          data: {
            isRead: true,
            readAt: now,
            deliveredAt: now,
            readById: user.id
          }
        });
      }

      if (unreadIncoming.length > 0) {
        const senderIds = Array.from(new Set(unreadIncoming.map((m) => m.senderId)));
        realtimeMessageService.emitToUsers(
          senderIds,
          'message:read',
          {
            conversationId: id,
            messageIds: unreadIncoming.map((m) => m.id),
            readAt: now.toISOString(),
            readById: user.id
          },
          { internalOnly: false }
        );

        // Best-effort mark matching message notifications read
        if (typeof prisma.notification?.updateMany === 'function') {
          prisma.notification
            .updateMany({
              where: {
                recipientId: user.id,
                type: 'MESSAGE',
                isRead: false,
                link: { contains: `conversationId=${id}` }
              },
              data: { isRead: true }
            })
            .catch(() => {});
        }
      }

      // Update in-memory copy of newly read messages so immediate render reflects READ state cleanly
      const readIdSet = new Set(unreadIncoming.map((m) => m.id));
      const serializedMessages = messages
        .map((m) => {
          const updated = readIdSet.has(m.id)
            ? { ...m, isRead: true, readAt: m.readAt || now, deliveredAt: m.deliveredAt || now, readById: user.id }
            : m;
          return serializeMessageForViewer(updated, user);
        })
        .filter(Boolean);

      let callHistory = [];
      if (conversation.booking?.id && typeof prisma.callSession?.findMany === 'function') {
        callHistory = await prisma.callSession.findMany({
          where: { bookingId: conversation.booking.id },
          orderBy: { createdAt: 'desc' },
          take: 25,
          include: {
            caller: { select: { id: true, fullName: true, role: true } },
            callee: { select: { id: true, fullName: true, role: true } }
          }
        });
      }

      const counterpartyId =
        user.role === ROLES.CUSTOMER
          ? conversation.booking?.assignedCoordinator?.id || conversation.booking?.assignedCoordinatorId
          : conversation.booking?.customer?.id || conversation.booking?.customerId;

      return sendSuccess(res, 200, 'Conversation loaded successfully', {
        conversation: {
          ...conversation,
          counterpartyOnline:
            realtimeMessageService.isUserOnline(counterpartyId) ||
            CallSignalingService.isUserOnline(counterpartyId)
        },
        messages: serializedMessages,
        callHistory
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/messages/conversations/:id/attachments
   * Validates & stores private message attachments (image or document).
   */
  static async uploadAttachment(req, res, next) {
    try {
      const { id } = req.params;
      const user = req.user;

      const conversation = await prisma.conversation.findUnique({
        where: { id },
        include: {
          booking: {
            include: { staffAssignments: { select: { staffId: true } } }
          }
        }
      });

      if (!conversation) {
        throw new AppError('Conversation not found', 404);
      }

      await assertConversationAccess(user, conversation.booking);

      const files = Array.isArray(req.uploadedMessageFiles) ? req.uploadedMessageFiles : [];
      if (files.length === 0) {
        throw new AppError('Attach at least one image or document from your device.', 400, null, 'FILE_REQUIRED');
      }

      const storedList = [];
      for (const file of files) {
        const stored = await storePrivateMessageAttachment({
          conversationId: id,
          buffer: file.buffer,
          declaredMime: file.mimeType,
          originalName: file.originalName
        });

        if (prisma.documentMetadata && typeof prisma.documentMetadata.create === 'function') {
          await prisma.documentMetadata.create({
            data: {
              id: stored.id,
              name: stored.name,
              fileKey: stored.fileKey,
              mimeType: stored.mimeType,
              sizeBytes: stored.sizeBytes,
              entity: 'MessageAttachment',
              entityId: id,
              isPublic: false,
              uploadedById: user.id
            }
          });
        }

        await createAuditRecord({
          actorId: user.id,
          action: 'MESSAGE_ATTACHMENT_UPLOADED',
          entity: 'MessageAttachment',
          entityId: stored.id,
          newState: {
            conversationId: id,
            name: stored.name,
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            sha256: stored.sha256
          },
          req
        });

        storedList.push(sanitizeAttachmentForClient(stored, id));
      }

      return sendSuccess(res, 201, 'Attachment uploaded securely', {
        attachments: storedList
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/messages/conversations/:id/attachments/:attachmentId
   * Private RBAC-verified binary preview/download for message attachments.
   */
  static async downloadAttachment(req, res, next) {
    try {
      const { id, attachmentId } = req.params;
      const user = req.user;
      const forceDownload = req.query.download === '1' || req.query.download === 'true';

      const conversation = await prisma.conversation.findUnique({
        where: { id },
        include: {
          booking: {
            include: { staffAssignments: { select: { staffId: true } } }
          }
        }
      });

      if (!conversation) {
        throw new AppError('Conversation not found', 404);
      }

      await assertConversationAccess(user, conversation.booking);

      const doc =
        prisma.documentMetadata && typeof prisma.documentMetadata.findUnique === 'function'
          ? await prisma.documentMetadata.findUnique({ where: { id: attachmentId } })
          : null;

      if (!doc || doc.entity !== 'MessageAttachment' || doc.entityId !== id) {
        throw new AppError('Attachment not found in this conversation.', 404);
      }

      // Check owning message permissions (block deleted attachments & internal-only attachments for customers)
      if (typeof prisma.message?.findMany === 'function') {
        const convMessages = await prisma.message.findMany({
          where: { conversationId: id },
          select: { id: true, isInternalOnly: true, isDeleted: true, attachments: true }
        });

        const matchingMessages = convMessages.filter(
          (m) => Array.isArray(m.attachments) && m.attachments.some((att) => att?.id === attachmentId)
        );

        if (matchingMessages.length > 0) {
          const allDeleted = matchingMessages.every((m) => m.isDeleted);
          if (allDeleted && user.role !== ROLES.ADMIN_DIRECTOR) {
            throw new AppError('This attachment belonged to a deleted message and is no longer available.', 410);
          }

          if (user.role === ROLES.CUSTOMER && matchingMessages.every((m) => m.isInternalOnly)) {
            throw new AppError('You are not authorized to access internal staff attachments.', 403);
          }
        }
      }

      const fileBuffer = await readPrivateMessageAttachmentFile(doc.fileKey);
      const inlineAllowed = /^(image\/(png|jpeg|webp)|application\/pdf|audio\/(webm|ogg|mp4|x-m4a|m4a|aac|mpeg|mp3|wav|wave|x-wav))$/i.test(
        doc.mimeType
      );
      const disposition = !forceDownload && inlineAllowed ? 'inline' : 'attachment';
      const safeName = String(doc.name || 'attachment').replace(/["\r\n]/g, '_');

      res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');

      const rangeHeader = req.headers?.range;
      if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
        const total = fileBuffer.length;
        const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-');
        const start = rawStart === '' ? Math.max(0, total - Number(rawEnd || 0)) : Number(rawStart);
        const end = rawEnd === '' || rawStart === '' ? total - 1 : Math.min(total - 1, Number(rawEnd));

        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end >= total) {
          res.setHeader('Content-Range', `bytes */${total}`);
          return res.status(416).end();
        }

        const slice = fileBuffer.subarray(start, end + 1);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', slice.length);
        return res.status(206).send(slice);
      }

      res.setHeader('Content-Length', fileBuffer.length);
      return res.status(200).send(fileBuffer);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/messages/conversations/:id/messages
   * Send a new text, attachment, or reply message.
   */
  static async sendMessage(req, res, next) {
    try {
      const { id } = req.params;
      const body = req.body || {};
      const user = req.user;

      const rawContent = typeof body.content === 'string' ? body.content.trim() : '';
      const rawInternal =
        body.isInternalOnly === true || body.isInternalOnly === 'true';
      const replyToMessageId = body.replyToMessageId || null;

      if (rawInternal && user.role === ROLES.CUSTOMER) {
        throw new AppError('Customers cannot create internal staff-only messages.', 403);
      }

      const conversation = await prisma.conversation.findUnique({
        where: { id },
        include: {
          booking: {
            include: { staffAssignments: { select: { staffId: true } } }
          }
        }
      });

      if (!conversation) {
        throw new AppError('Conversation not found', 404);
      }

      await assertConversationAccess(user, conversation.booking);

      // Process uploaded multipart files if supplied directly on sendMessage
      const uploadedFiles = Array.isArray(req.uploadedMessageFiles) ? req.uploadedMessageFiles : [];
      const parsedDuration = Number(body.audioDurationSeconds ?? body.durationSeconds);
      const cleanDuration =
        Number.isFinite(parsedDuration) && parsedDuration > 0
          ? Math.min(3600, Math.round(parsedDuration * 10) / 10)
          : null;
      let validatedAttachments = [];

      if (uploadedFiles.length > 0) {
        for (const file of uploadedFiles) {
          const stored = await storePrivateMessageAttachment({
            conversationId: id,
            buffer: file.buffer,
            declaredMime: file.mimeType,
            originalName: file.originalName
          });

          if (stored.category === 'AUDIO' && cleanDuration !== null) {
            stored.durationSeconds = cleanDuration;
          }

          if (prisma.documentMetadata && typeof prisma.documentMetadata.create === 'function') {
            await prisma.documentMetadata.create({
              data: {
                id: stored.id,
                name: stored.name,
                fileKey: stored.fileKey,
                mimeType: stored.mimeType,
                sizeBytes: stored.sizeBytes,
                entity: 'MessageAttachment',
                entityId: id,
                isPublic: false,
                uploadedById: user.id
              }
            });
          }
          validatedAttachments.push(stored);
        }
      } else if (Array.isArray(body.attachmentIds) && body.attachmentIds.length > 0) {
        if (prisma.documentMetadata && typeof prisma.documentMetadata.findMany === 'function') {
          const docs = await prisma.documentMetadata.findMany({
            where: {
              id: { in: body.attachmentIds },
              entity: 'MessageAttachment',
              entityId: id
            }
          });
          if (docs.length !== body.attachmentIds.length) {
            throw new AppError('One or more referenced attachments do not belong to this conversation.', 403);
          }
          validatedAttachments = docs.map((d) => ({
            id: d.id,
            name: d.name,
            mimeType: d.mimeType,
            sizeBytes: d.sizeBytes,
            category: String(d.mimeType || '').startsWith('image/')
              ? 'IMAGE'
              : String(d.mimeType || '').startsWith('audio/')
                ? 'AUDIO'
                : 'DOCUMENT',
            ...(String(d.mimeType || '').startsWith('audio/') && cleanDuration !== null
              ? { durationSeconds: cleanDuration }
              : {})
          }));
        }
      } else if (body.attachments) {
        const list = Array.isArray(body.attachments) ? body.attachments : [body.attachments];
        for (const item of list) {
          if (item && typeof item === 'object') {
            if (item.url) assertNotExternalDocumentUrl(item.url, 'Attachment URL');
            if (item.fileKey) assertNotExternalDocumentUrl(item.fileKey, 'Attachment fileKey');
            validatedAttachments.push(item);
          }
        }
      }

      if (!rawContent && validatedAttachments.length === 0) {
        throw new AppError('Message text or attachment is required', 400);
      }

      // Validate reply target belongs to same conversation and respects internal privacy
      if (replyToMessageId && typeof prisma.message?.findUnique === 'function') {
        const replyTarget = await prisma.message.findUnique({
          where: { id: replyToMessageId },
          select: { id: true, conversationId: true, isInternalOnly: true }
        });
        if (!replyTarget || replyTarget.conversationId !== id) {
          throw new AppError('Reply target message does not exist in this conversation.', 400);
        }
        if (user.role === ROLES.CUSTOMER && replyTarget.isInternalOnly) {
          throw new AppError('You cannot reply to an internal staff note.', 403);
        }
      }

      const hasAudioAttachment = validatedAttachments.some(
        (att) => att?.category === 'AUDIO' || String(att?.mimeType || '').startsWith('audio/')
      );
      const messageType = hasAudioAttachment
        ? 'AUDIO'
        : validatedAttachments.length > 0 && !rawContent
          ? 'ATTACHMENT'
          : 'TEXT';
      const finalContent =
        rawContent ||
        (hasAudioAttachment
          ? 'Voice message'
          : validatedAttachments.length === 1
            ? `Shared attachment: ${validatedAttachments[0].name}`
            : `Shared ${validatedAttachments.length} attachments`);

      const participantIds = await resolveConversationParticipants(conversation.booking);
      const counterpartyOnline = participantIds.some(
        (pid) => pid !== user.id && realtimeMessageService.isUserOnline(pid)
      );

      const createData = {
        conversationId: id,
        senderId: user.id,
        content: finalContent,
        attachments: validatedAttachments.length > 0 ? validatedAttachments : null,
        isInternalOnly: user.role === ROLES.CUSTOMER ? false : rawInternal,
        isRead: false
      };

      // Only attach newer fields when set or supported cleanly (preserves minimal unit test expectations too)
      if (messageType !== 'TEXT') createData.messageType = messageType;
      if (replyToMessageId) createData.replyToMessageId = replyToMessageId;
      if (counterpartyOnline) createData.deliveredAt = new Date();

      const created = await prisma.message.create({
        data: createData,
        include: {
          sender: { select: SENDER_SELECT },
          replyTo: {
            select: {
              id: true,
              senderId: true,
              content: true,
              messageType: true,
              isInternalOnly: true,
              isDeleted: true,
              createdAt: true,
              sender: { select: SENDER_SELECT }
            }
          }
        }
      });

      await prisma.conversation.update({
        where: { id },
        data: { updatedAt: new Date() }
      });

      await createAuditRecord({
        actorId: user.id,
        action: createData.isInternalOnly ? 'INTERNAL_MESSAGE_SENT' : 'MESSAGE_SENT',
        entity: 'Message',
        entityId: created.id,
        newState: {
          conversationId: id,
          bookingId: conversation.booking.id,
          isInternalOnly: Boolean(createData.isInternalOnly),
          hasAttachments: validatedAttachments.length > 0,
          replyToMessageId: replyToMessageId || null
        },
        req
      });

      await createMessageNotifications({
        booking: conversation.booking,
        conversationId: id,
        sender: user,
        message: created,
        internalOnly: Boolean(createData.isInternalOnly)
      });

      const broadcastPayload = {
        conversationId: id,
        bookingId: conversation.booking.id,
        message: sanitizeAttachmentListInPlace(created, id)
      };

      realtimeMessageService.emitToConversationParticipants({
        participantUserIds: participantIds,
        branchId: conversation.booking.branchId || null,
        eventName: 'message:new',
        payload: broadcastPayload,
        internalOnly: Boolean(createData.isInternalOnly)
      });

      return sendSuccess(
        res,
        201,
        'Message sent successfully',
        Array.isArray(created.attachments)
          ? sanitizeAttachmentListInPlace({ ...created, deliveryState: getMessageDeliveryState(created) }, id)
          : created
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/messages/messages/:messageId
   * Edit an existing message sent by the authenticated user.
   */
  static async editMessage(req, res, next) {
    try {
      const { messageId } = req.params;
      const { content } = req.body || {};
      const user = req.user;

      if (!content || typeof content !== 'string' || !content.trim()) {
        throw new AppError('Updated message text is required.', 400);
      }

      const existing = await prisma.message.findUnique({
        where: { id: messageId },
        include: {
          conversation: {
            include: {
              booking: { include: { staffAssignments: { select: { staffId: true } } } }
            }
          }
        }
      });

      if (!existing) {
        throw new AppError('Message not found.', 404);
      }

      await assertConversationAccess(user, existing.conversation.booking);

      if (existing.senderId !== user.id) {
        throw new AppError('You can only edit your own messages.', 403);
      }

      if (existing.isDeleted) {
        throw new AppError('Deleted messages cannot be edited.', 400);
      }

      const now = new Date();
      const trimmed = content.trim();

      const updated = await prisma.message.update({
        where: { id: messageId },
        data: {
          content: trimmed,
          isEdited: true,
          editedAt: now
        },
        include: {
          sender: { select: SENDER_SELECT },
          replyTo: {
            select: {
              id: true,
              senderId: true,
              content: true,
              isInternalOnly: true,
              isDeleted: true,
              sender: { select: SENDER_SELECT }
            }
          }
        }
      });

      await createAuditRecord({
        actorId: user.id,
        action: 'MESSAGE_EDITED',
        entity: 'Message',
        entityId: messageId,
        priorState: {
          content: existing.content,
          isEdited: existing.isEdited,
          editedAt: existing.editedAt
        },
        newState: {
          content: trimmed,
          isEdited: true,
          editedAt: now
        },
        req
      });

      const participantIds = await resolveConversationParticipants(existing.conversation.booking);
      const serialized = serializeMessageForViewer(updated, user.role === ROLES.CUSTOMER ? user : { role: ROLES.ADMIN_DIRECTOR });

      realtimeMessageService.emitToConversationParticipants({
        participantUserIds: participantIds,
        branchId: existing.conversation.booking.branchId || null,
        eventName: 'message:edited',
        payload: {
          conversationId: existing.conversationId,
          message: serialized
        },
        internalOnly: existing.isInternalOnly
      });

      return sendSuccess(res, 200, 'Message updated successfully', serializeMessageForViewer(updated, user));
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/messages/messages/:messageId
   * Soft-delete / unsend a message while preserving full priorState inside AuditLog.
   */
  static async deleteMessage(req, res, next) {
    try {
      const { messageId } = req.params;
      const user = req.user;

      const existing = await prisma.message.findUnique({
        where: { id: messageId },
        include: {
          conversation: {
            include: {
              booking: { include: { staffAssignments: { select: { staffId: true } } } }
            }
          }
        }
      });

      if (!existing) {
        throw new AppError('Message not found.', 404);
      }

      await assertConversationAccess(user, existing.conversation.booking);

      if (existing.senderId !== user.id && user.role !== ROLES.ADMIN_DIRECTOR) {
        throw new AppError('You can only delete your own messages.', 403);
      }

      if (existing.isDeleted) {
        return sendSuccess(res, 200, 'Message already deleted', serializeMessageForViewer(existing, user));
      }

      const now = new Date();
      await createAuditRecord({
        actorId: user.id,
        action: 'MESSAGE_DELETED',
        entity: 'Message',
        entityId: messageId,
        priorState: {
          content: existing.content,
          attachments: existing.attachments,
          messageType: existing.messageType,
          meetingMetadata: existing.meetingMetadata,
          isInternalOnly: existing.isInternalOnly
        },
        newState: {
          isDeleted: true,
          deletedAt: now,
          deletedById: user.id
        },
        reason: req.body?.reason || 'Deleted by sender',
        req
      });

      const updated = await prisma.message.update({
        where: { id: messageId },
        data: {
          isDeleted: true,
          deletedAt: now,
          deletedById: user.id,
          content: 'This message was deleted',
          attachments: null,
          meetingMetadata: null
        },
        include: {
          sender: { select: SENDER_SELECT }
        }
      });

      const participantIds = await resolveConversationParticipants(existing.conversation.booking);
      const masked = serializeMessageForViewer(updated, { role: ROLES.CUSTOMER });

      realtimeMessageService.emitToConversationParticipants({
        participantUserIds: participantIds,
        branchId: existing.conversation.booking.branchId || null,
        eventName: 'message:deleted',
        payload: {
          conversationId: existing.conversationId,
          messageId,
          deletedAt: now.toISOString(),
          message: masked || serializeMessageForViewer(updated, user)
        },
        internalOnly: existing.isInternalOnly
      });

      return sendSuccess(res, 200, 'Message deleted successfully', serializeMessageForViewer(updated, user));
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/messages/messages/:messageId/forward
   * Forward a message safely into another authorized booking conversation.
   */
  static async forwardMessage(req, res, next) {
    try {
      const { messageId } = req.params;
      const { targetConversationId, note, isInternalOnly } = req.body || {};
      const user = req.user;

      if (!targetConversationId) {
        throw new AppError('targetConversationId is required to forward a message.', 400);
      }

      const source = await prisma.message.findUnique({
        where: { id: messageId },
        include: {
          sender: { select: SENDER_SELECT },
          conversation: {
            include: {
              booking: { include: { staffAssignments: { select: { staffId: true } } } }
            }
          }
        }
      });

      if (!source) {
        throw new AppError('Source message not found.', 404);
      }

      await assertConversationAccess(user, source.conversation.booking);

      if (source.isDeleted) {
        throw new AppError('Deleted messages cannot be forwarded.', 400);
      }

      if (user.role === ROLES.CUSTOMER && source.isInternalOnly) {
        throw new AppError('You cannot access or forward internal staff notes.', 403);
      }

      const targetInternalOnly =
        user.role === ROLES.CUSTOMER
          ? false
          : source.isInternalOnly
            ? true
            : Boolean(isInternalOnly === true || isInternalOnly === 'true');

      if (user.role === ROLES.CUSTOMER && (isInternalOnly === true || isInternalOnly === 'true')) {
        throw new AppError('Customers cannot create internal staff-only messages.', 403);
      }

      if (source.isInternalOnly && isInternalOnly === false) {
        throw new AppError('Internal staff notes cannot be forwarded into customer-visible chat.', 403);
      }

      const target = await prisma.conversation.findUnique({
        where: { id: targetConversationId },
        include: {
          booking: { include: { staffAssignments: { select: { staffId: true } } } }
        }
      });

      if (!target) {
        throw new AppError('Target conversation not found.', 404);
      }

      await assertConversationAccess(user, target.booking);

      // Copy private attachment files into target conversation's private storage namespace
      let forwardedAttachments = null;
      if (Array.isArray(source.attachments) && source.attachments.length > 0) {
        forwardedAttachments = [];
        for (const att of source.attachments) {
          if (att?.fileKey) {
            try {
              const buffer = await readPrivateMessageAttachmentFile(att.fileKey);
              const cloned = await storePrivateMessageAttachment({
                conversationId: targetConversationId,
                buffer,
                declaredMime: att.mimeType,
                originalName: att.name
              });
              if (prisma.documentMetadata && typeof prisma.documentMetadata.create === 'function') {
                await prisma.documentMetadata.create({
                  data: {
                    id: cloned.id,
                    name: cloned.name,
                    fileKey: cloned.fileKey,
                    mimeType: cloned.mimeType,
                    sizeBytes: cloned.sizeBytes,
                    entity: 'MessageAttachment',
                    entityId: targetConversationId,
                    isPublic: false,
                    uploadedById: user.id
                  }
                });
              }
              forwardedAttachments.push(cloned);
            } catch (copyErr) {
              logger.warn(`Failed cloning forwarded attachment ${att.id}: ${copyErr.message}`);
            }
          }
        }
      }

      const forwardedMeta = {
        originalMessageId: source.id,
        originalConversationId: source.conversationId,
        originalBookingRef: source.conversation.booking.reference || null,
        originalBookingTitle: source.conversation.booking.title || null,
        originalSenderName: source.sender?.fullName || null,
        forwardedById: user.id,
        forwardedByName: user.fullName || null
      };

      const trimmedNote = typeof note === 'string' && note.trim() ? `${note.trim()}\n\n` : '';
      const forwardedContent = `${trimmedNote}${source.content}`;

      const participantIds = await resolveConversationParticipants(target.booking);
      const counterpartyOnline = participantIds.some(
        (pid) => pid !== user.id && realtimeMessageService.isUserOnline(pid)
      );

      const created = await prisma.message.create({
        data: {
          conversationId: targetConversationId,
          senderId: user.id,
          content: forwardedContent,
          messageType: source.messageType || 'TEXT',
          isInternalOnly: targetInternalOnly,
          attachments: forwardedAttachments && forwardedAttachments.length > 0 ? forwardedAttachments : null,
          forwardedFromMessageId: source.id,
          forwardedFromMetadata: forwardedMeta,
          consultationId: source.consultationId || null,
          meetingMetadata: source.meetingMetadata || null,
          isRead: false,
          deliveredAt: counterpartyOnline ? new Date() : null
        },
        include: {
          sender: { select: SENDER_SELECT }
        }
      });

      await prisma.conversation.update({
        where: { id: targetConversationId },
        data: { updatedAt: new Date() }
      });

      await createAuditRecord({
        actorId: user.id,
        action: 'MESSAGE_FORWARDED',
        entity: 'Message',
        entityId: created.id,
        newState: {
          targetConversationId,
          targetBookingId: target.booking.id,
          sourceMessageId: source.id,
          sourceConversationId: source.conversationId,
          isInternalOnly: targetInternalOnly
        },
        req
      });

      await createMessageNotifications({
        booking: target.booking,
        conversationId: targetConversationId,
        sender: user,
        message: created,
        internalOnly: targetInternalOnly
      });

      const serialized = serializeMessageForViewer(created, user);
      realtimeMessageService.emitToConversationParticipants({
        participantUserIds: participantIds,
        branchId: target.booking.branchId || null,
        eventName: 'message:new',
        payload: {
          conversationId: targetConversationId,
          bookingId: target.booking.id,
          message: serialized
        },
        internalOnly: targetInternalOnly
      });

      return sendSuccess(res, 201, 'Message forwarded successfully', serialized);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/messages/conversations/:id/read
   * Explicitly mark all incoming messages in a conversation as read.
   */
  static async markConversationRead(req, res, next) {
    try {
      const { id } = req.params;
      const user = req.user;

      const conversation = await prisma.conversation.findUnique({
        where: { id },
        include: {
          booking: { include: { staffAssignments: { select: { staffId: true } } } }
        }
      });

      if (!conversation) {
        throw new AppError('Conversation not found', 404);
      }

      await assertConversationAccess(user, conversation.booking);

      const unread = await prisma.message.findMany({
        where: {
          conversationId: id,
          senderId: { not: user.id },
          isRead: false,
          isDeleted: false,
          ...(user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {})
        },
        select: { id: true, senderId: true }
      });

      const now = new Date();
      if (unread.length > 0) {
        await prisma.message.updateMany({
          where: { id: { in: unread.map((m) => m.id) } },
          data: {
            isRead: true,
            readAt: now,
            deliveredAt: now,
            readById: user.id
          }
        });

        const senderIds = Array.from(new Set(unread.map((m) => m.senderId)));
        realtimeMessageService.emitToUsers(
          senderIds,
          'message:read',
          {
            conversationId: id,
            messageIds: unread.map((m) => m.id),
            readAt: now.toISOString(),
            readById: user.id
          },
          { internalOnly: false }
        );
      }

      return sendSuccess(res, 200, 'Conversation marked as read', {
        conversationId: id,
        updatedCount: unread.length,
        readAt: now.toISOString()
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/messages/conversations/:id/delivered
   * Explicitly mark incoming undelivered messages in a conversation as delivered.
   */
  static async markConversationDelivered(req, res, next) {
    try {
      const { id } = req.params;
      const user = req.user;

      const conversation = await prisma.conversation.findUnique({
        where: { id },
        include: {
          booking: { include: { staffAssignments: { select: { staffId: true } } } }
        }
      });

      if (!conversation) {
        throw new AppError('Conversation not found', 404);
      }

      await assertConversationAccess(user, conversation.booking);

      const pending = await prisma.message.findMany({
        where: {
          conversationId: id,
          senderId: { not: user.id },
          deliveredAt: null,
          isDeleted: false,
          ...(user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {})
        },
        select: { id: true, senderId: true }
      });

      const now = new Date();
      if (pending.length > 0) {
        await prisma.message.updateMany({
          where: { id: { in: pending.map((m) => m.id) } },
          data: { deliveredAt: now }
        });

        const senderIds = Array.from(new Set(pending.map((m) => m.senderId)));
        realtimeMessageService.emitToUsers(
          senderIds,
          'message:delivered',
          {
            conversationId: id,
            messageIds: pending.map((m) => m.id),
            deliveredAt: now.toISOString(),
            recipientId: user.id
          },
          { internalOnly: false }
        );
      }

      return sendSuccess(res, 200, 'Delivery confirmed', {
        conversationId: id,
        updatedCount: pending.length,
        deliveredAt: now.toISOString()
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/messages/conversations/:id/typing
   * Ephemeral typing indicator pushed over SSE.
   */
  static async sendTyping(req, res, next) {
    try {
      const { id } = req.params;
      const isTyping = req.body?.isTyping !== false;
      const user = req.user;

      const conversation = await prisma.conversation.findUnique({
        where: { id },
        include: {
          booking: { include: { staffAssignments: { select: { staffId: true } } } }
        }
      });

      if (!conversation) {
        throw new AppError('Conversation not found', 404);
      }

      await assertConversationAccess(user, conversation.booking);

      const participantIds = await resolveConversationParticipants(conversation.booking);
      realtimeMessageService.emitToConversationParticipants({
        participantUserIds: participantIds,
        branchId: conversation.booking.branchId || null,
        eventName: 'typing',
        payload: {
          conversationId: id,
          userId: user.id,
          userName: user.fullName,
          role: user.role,
          isTyping
        },
        excludeUserIds: [user.id]
      });

      return sendSuccess(res, 200, 'Typing state broadcast', { conversationId: id, isTyping });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/messages/conversations
   * Start a new conversation for an authorized booking.
   */
  static async startConversation(req, res, next) {
    try {
      const { bookingId, title, initialMessage } = req.body;
      const user = req.user;

      if (!bookingId) {
        throw new AppError('bookingId is required to start a conversation', 400);
      }

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          staffAssignments: { select: { staffId: true } }
        }
      });

      if (!booking) {
        throw new AppError('Booking not found', 404);
      }

      if (user.role === ROLES.CUSTOMER && booking.customerId !== user.id) {
        throw new AppError('You can only start conversations for your own bookings', 403);
      }
      if (user.role !== ROLES.CUSTOMER) {
        await assertConversationAccess(user, booking);
      }

      let conversation = await prisma.conversation.findFirst({
        where: { bookingId },
        orderBy: { createdAt: 'asc' }
      });

      if (!conversation) {
        conversation = await prisma.conversation.create({
          data: {
            bookingId,
            title: title || `${booking.title || 'Event'} Direct Channel`
          }
        });
      }

      if (initialMessage && initialMessage.trim()) {
        const participantIds = await resolveConversationParticipants(booking);
        const counterpartyOnline = participantIds.some(
          (pid) => pid !== user.id && realtimeMessageService.isUserOnline(pid)
        );
        const createdInitial = await prisma.message.create({
          data: {
            conversationId: conversation.id,
            senderId: user.id,
            content: initialMessage.trim(),
            deliveredAt: counterpartyOnline ? new Date() : null
          },
          include: {
            sender: { select: SENDER_SELECT }
          }
        });

        await prisma.conversation.update({
          where: { id: conversation.id },
          data: { updatedAt: new Date() }
        });

        await createMessageNotifications({
          booking,
          conversationId: conversation.id,
          sender: user,
          message: createdInitial,
          internalOnly: false
        });

        realtimeMessageService.emitToConversationParticipants({
          participantUserIds: participantIds,
          branchId: booking.branchId || null,
          eventName: 'message:new',
          payload: {
            conversationId: conversation.id,
            bookingId: booking.id,
            message: serializeMessageForViewer(createdInitial, user)
          },
          internalOnly: false
        });
      }

      return sendSuccess(res, 201, 'Conversation thread initialized', conversation);
    } catch (error) {
      next(error);
    }
  }
}

function sanitizeAttachmentListInPlace(msg, conversationId) {
  if (!msg || !Array.isArray(msg.attachments)) return msg;
  return {
    ...msg,
    attachments: msg.attachments
      .map((att) => sanitizeAttachmentForClient(att, conversationId))
      .filter(Boolean)
  };
}

module.exports = MessageController;
module.exports.assertConversationAccess = assertConversationAccess;
module.exports.serializeMessageForViewer = serializeMessageForViewer;

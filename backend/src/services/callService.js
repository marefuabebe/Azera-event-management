const crypto = require('crypto');
const config = require('../config/env');
const { prisma } = require('../config/prisma');
const { ROLES } = require('../config/roles');
const { AppError } = require('../utils/response');
const logger = require('../utils/logger');
const realtimeMessageService = require('./realtimeMessageService');

const ACTIVE_CALL_STATUSES = ['RINGING', 'ACTIVE'];

/**
 * Enforces strict AZRA 1:1 calling permission:
 * Only the booking's verified Customer and that booking's assigned Branch Coordinator
 * may place, accept, or exchange WebRTC signaling for a call.
 */
function assertCallAuthorization(user, booking, { allowDirectorRead = false } = {}) {
  if (!user || !booking) {
    throw new AppError('Booking access could not be verified for this call.', 403, null, 'CALL_FORBIDDEN');
  }

  if (allowDirectorRead && user.role === ROLES.ADMIN_DIRECTOR) {
    return {
      callerRole: ROLES.ADMIN_DIRECTOR,
      counterpartyId: null,
      counterpartyRole: null
    };
  }

  if (!booking.branchId) {
    throw new AppError('This booking has not been routed to a branch yet.', 403, null, 'BRANCH_NOT_ASSIGNED');
  }

  if (!booking.assignedCoordinatorId) {
    throw new AppError(
      'No branch Coordinator is assigned to this booking yet. Calls unlock once a Coordinator is assigned.',
      403,
      null,
      'CALL_COORDINATOR_NOT_ASSIGNED'
    );
  }

  if (user.role === ROLES.CUSTOMER) {
    if (booking.customerId !== user.id) {
      throw new AppError('You are only permitted to call Coordinators for your own bookings.', 403, null, 'CALL_FORBIDDEN');
    }
    if (booking.assignedCoordinatorId === user.id) {
      throw new AppError('Cannot call yourself.', 400, null, 'CALL_INVALID_PEER');
    }
    return {
      callerRole: ROLES.CUSTOMER,
      counterpartyId: booking.assignedCoordinatorId,
      counterpartyRole: ROLES.COORDINATOR
    };
  }

  if (user.role === ROLES.COORDINATOR) {
    if (!user.branchId) {
      throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
    }
    if (booking.branchId !== user.branchId) {
      throw new AppError('Access denied: this booking belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN');
    }
    if (booking.assignedCoordinatorId !== user.id) {
      throw new AppError(
        'Access denied: only the Coordinator assigned to this booking may call the customer.',
        403,
        null,
        'COORDINATOR_NOT_ASSIGNED_TO_BOOKING'
      );
    }
    return {
      callerRole: ROLES.COORDINATOR,
      counterpartyId: booking.customerId,
      counterpartyRole: ROLES.CUSTOMER
    };
  }

  throw new AppError(
    'Built-in voice and video calls are strictly limited to Customers and their assigned branch Coordinators.',
    403,
    null,
    'CALL_ROLE_FORBIDDEN'
  );
}

class CallService {
  static _ringTimers = new Map();

  static clearAllRingTimers() {
    for (const timer of this._ringTimers.values()) {
      clearTimeout(timer);
    }
    this._ringTimers.clear();
  }

  static _clearRingTimer(callId) {
    const existing = this._ringTimers.get(callId);
    if (existing) {
      clearTimeout(existing);
      this._ringTimers.delete(callId);
    }
  }

  /**
   * Builds dynamic STUN + TURN ICE configuration for RTCPeerConnection.
   * When WEBRTC_TURN_SHARED_SECRET is configured, emits short-lived RFC HMAC-SHA1 credentials.
   */
  static buildIceServersConfig(userId = 'azra-user') {
    const webrtc = config.webrtc || {};
    const stunUrls = Array.isArray(webrtc.stunUrls) && webrtc.stunUrls.length > 0
      ? webrtc.stunUrls
      : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];

    const iceServers = [{ urls: stunUrls }];
    const turnUrls = Array.isArray(webrtc.turnUrls) ? webrtc.turnUrls.filter(Boolean) : [];
    const ttlSeconds = Number(webrtc.turnTtlSeconds) || 3600;

    if (turnUrls.length > 0) {
      if (webrtc.turnSharedSecret) {
        const unixExpiry = Math.floor(Date.now() / 1000) + ttlSeconds;
        const username = `${unixExpiry}:${userId}`;
        const credential = crypto
          .createHmac('sha1', webrtc.turnSharedSecret)
          .update(username)
          .digest('base64');
        iceServers.push({
          urls: turnUrls,
          username,
          credential
        });
      } else if (webrtc.turnUsername && webrtc.turnCredential) {
        iceServers.push({
          urls: turnUrls,
          username: webrtc.turnUsername,
          credential: webrtc.turnCredential
        });
      } else {
        iceServers.push({ urls: turnUrls });
      }
    }

    return {
      iceServers,
      iceTransportPolicy: 'all',
      ttlSeconds,
      hasTurn: turnUrls.length > 0
    };
  }

  static assertSecureTransport(reqOrSocket) {
    const isProd = config.nodeEnv === 'production' || process.env.NODE_ENV === 'production';
    if (!isProd || config.tls?.enforceHttpsInProd === false) {
      return true;
    }
    const req = reqOrSocket?.request || reqOrSocket;
    const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
    const isEncrypted = Boolean(req?.secure || req?.connection?.encrypted || req?.socket?.encrypted);
    if (!isEncrypted && forwardedProto !== 'https') {
      throw new AppError(
        'WebRTC signaling requires HTTPS/WSS in production.',
        403,
        null,
        'HTTPS_REQUIRED'
      );
    }
    return true;
  }

  static _normalizeMediaType(mediaType) {
    const upper = String(mediaType || 'AUDIO').trim().toUpperCase();
    if (!['AUDIO', 'VIDEO'].includes(upper)) {
      throw new AppError('mediaType must be AUDIO or VIDEO.', 400, null, 'INVALID_MEDIA_TYPE');
    }
    return upper;
  }

  static async _expireStaleRingingCallsForUsers(userIds = []) {
    if (!Array.isArray(userIds) || userIds.length === 0) return;
    if (typeof prisma.callSession?.updateMany !== 'function') return;

    const timeoutMs = Number(config.webrtc?.callRingTimeoutMs) || 45000;
    const cutoff = new Date(Date.now() - timeoutMs);

    await prisma.callSession.updateMany({
      where: {
        status: 'RINGING',
        initiatedAt: { lt: cutoff },
        OR: [{ callerId: { in: userIds } }, { calleeId: { in: userIds } }]
      },
      data: {
        status: 'MISSED',
        endedAt: new Date(),
        endReason: 'Call timed out without answer'
      }
    }).catch(() => {});
  }

  static async _recordCallChatSummary(call, actorUser) {
    if (!call?.conversationId || typeof prisma.message?.create !== 'function') return null;
    if (!['COMPLETED', 'MISSED', 'REJECTED', 'CANCELLED', 'FAILED'].includes(call.status)) return null;

    try {
      const mediaLabel = call.mediaType === 'VIDEO' ? 'Video call' : 'Voice call';
      const durText =
        call.durationSeconds > 0
          ? `${Math.floor(call.durationSeconds / 60)}m ${call.durationSeconds % 60}s`
          : null;

      let summaryText = `${mediaLabel} (${call.status.toLowerCase()})`;
      if (call.status === 'COMPLETED' && durText) summaryText = `${mediaLabel} • ${durText}`;
      else if (call.status === 'MISSED') summaryText = `Missed ${mediaLabel.toLowerCase()}`;
      else if (call.status === 'REJECTED') summaryText = `Declined ${mediaLabel.toLowerCase()}`;
      else if (call.status === 'CANCELLED') summaryText = `Cancelled ${mediaLabel.toLowerCase()}`;
      else if (call.status === 'FAILED') summaryText = `${mediaLabel} failed to connect`;

      const callLogPayload = {
        callId: call.id,
        mediaType: call.mediaType,
        status: call.status,
        durationSeconds: call.durationSeconds || 0,
        callerId: call.callerId,
        callerName: call.caller?.fullName || null,
        calleeId: call.calleeId,
        calleeName: call.callee?.fullName || null,
        initiatedAt: call.initiatedAt,
        answeredAt: call.answeredAt || null,
        endedAt: call.endedAt || null,
        endReason: call.endReason || null
      };

      const msg = await prisma.message.create({
        data: {
          conversationId: call.conversationId,
          senderId: call.callerId,
          content: summaryText,
          messageType: 'CALL',
          meetingMetadata: callLogPayload,
          isInternalOnly: false,
          isRead: false
        },
        include: {
          sender: { select: { id: true, fullName: true, email: true, role: true } }
        }
      });

      if (typeof prisma.conversation?.update === 'function') {
        await prisma.conversation.update({
          where: { id: call.conversationId },
          data: { updatedAt: new Date() }
        }).catch(() => {});
      }

      realtimeMessageService.emitToUsers(
        [call.callerId, call.calleeId],
        'message:new',
        {
          conversationId: call.conversationId,
          bookingId: call.bookingId,
          message: msg
        },
        { internalOnly: false }
      );

      return msg;
    } catch (err) {
      logger.warn(`Failed recording call log message (${call.id}): ${err.message}`);
      return null;
    }
  }

  static async _createCallNotification({ recipientId, title, message, conversationId, isCustomer }) {
    if (!recipientId || typeof prisma.notification?.create !== 'function') return;
    try {
      await prisma.notification.create({
        data: {
          recipientId,
          title,
          message,
          type: 'CALL',
          link: isCustomer
            ? `/portal/messages${conversationId ? `?conversationId=${conversationId}` : ''}`
            : `/company/messages${conversationId ? `?conversationId=${conversationId}` : ''}`
        }
      });
    } catch (err) {
      logger.warn(`Failed creating call notification: ${err.message}`);
    }
  }

  static async _auditCall({ actorId, action, callId, priorState = null, newState = null, reason = null }) {
    if (typeof prisma.auditLog?.create !== 'function') return;
    try {
      await prisma.auditLog.create({
        data: {
          actorId: actorId || null,
          action,
          entity: 'CallSession',
          entityId: callId,
          priorState,
          newState,
          reason
        }
      });
    } catch (err) {
      logger.debug(`Call audit skipped (${action}): ${err.message}`);
    }
  }

  /**
   * Starts a 1:1 WebRTC call session between Customer and Assigned Branch Coordinator.
   */
  static async initiateCall({
    callerUser,
    bookingId,
    conversationId = null,
    mediaType = 'AUDIO',
    onTimeoutCallback = null
  }) {
    if (!bookingId) {
      throw new AppError('bookingId is required to initiate a call.', 400);
    }

    const normalizedMedia = this._normalizeMediaType(mediaType);

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        customer: { select: { id: true, fullName: true, email: true, role: true } },
        assignedCoordinator: { select: { id: true, fullName: true, email: true, role: true } }
      }
    });

    if (!booking) {
      throw new AppError('Booking not found for this call.', 404);
    }

    const { counterpartyId, counterpartyRole } = assertCallAuthorization(callerUser, booking);

    await this._expireStaleRingingCallsForUsers([callerUser.id, counterpartyId]);

    // Ensure neither caller nor callee already has an active or ringing call
    if (typeof prisma.callSession?.findFirst === 'function') {
      const existingActive = await prisma.callSession.findFirst({
        where: {
          status: { in: ACTIVE_CALL_STATUSES },
          OR: [
            { callerId: callerUser.id },
            { calleeId: callerUser.id },
            { callerId: counterpartyId },
            { calleeId: counterpartyId }
          ]
        }
      });

      if (existingActive) {
        throw new AppError(
          existingActive.callerId === callerUser.id || existingActive.calleeId === callerUser.id
            ? 'You already have an active call in progress.'
            : 'The other participant is currently on another call.',
          409,
          null,
          'CALL_BUSY'
        );
      }
    }

    let resolvedConversationId = conversationId || null;
    if (!resolvedConversationId && typeof prisma.conversation?.findFirst === 'function') {
      const existingConv = await prisma.conversation.findFirst({
        where: { bookingId },
        orderBy: { createdAt: 'asc' },
        select: { id: true }
      });
      if (existingConv) {
        resolvedConversationId = existingConv.id;
      } else if (typeof prisma.conversation?.create === 'function') {
        const createdConv = await prisma.conversation.create({
          data: {
            bookingId,
            title: `${booking.title || 'Event'} - Direct Planning Channel`
          },
          select: { id: true }
        });
        resolvedConversationId = createdConv.id;
      }
    }

    const created = await prisma.callSession.create({
      data: {
        bookingId,
        conversationId: resolvedConversationId,
        callerId: callerUser.id,
        calleeId: counterpartyId,
        branchId: booking.branchId,
        mediaType: normalizedMedia,
        status: 'RINGING',
        initiatedAt: new Date()
      },
      include: {
        booking: { select: { id: true, reference: true, title: true, branchId: true, branch: { select: { id: true, name: true } } } },
        caller: { select: { id: true, fullName: true, role: true } },
        callee: { select: { id: true, fullName: true, role: true } }
      }
    });

    await this._auditCall({
      actorId: callerUser.id,
      action: 'CALL_INITIATED',
      callId: created.id,
      newState: {
        bookingId,
        mediaType: normalizedMedia,
        calleeId: counterpartyId
      }
    });

    await this._createCallNotification({
      recipientId: counterpartyId,
      title: `Incoming ${normalizedMedia === 'VIDEO' ? 'Video' : 'Voice'} Call`,
      message: `${callerUser.fullName || 'AZRA Participant'} is calling about ${booking.reference || booking.title}.`,
      conversationId: resolvedConversationId,
      isCustomer: counterpartyRole === ROLES.CUSTOMER
    });

    // Server-side missed call timer if unaccepted
    if (typeof onTimeoutCallback === 'function') {
      const timeoutMs = Number(config.webrtc?.callRingTimeoutMs) || 45000;
      const timer = setTimeout(async () => {
        this._ringTimers.delete(created.id);
        try {
          const current = await prisma.callSession.findUnique({ where: { id: created.id } });
          if (current && current.status === 'RINGING') {
            const missed = await this.markMissed({ callId: created.id, reason: 'No answer' });
            onTimeoutCallback(missed);
          }
        } catch (err) {
          logger.debug(`Missed-call timeout handler skipped (${created.id}): ${err.message}`);
        }
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      this._ringTimers.set(created.id, timer);
    }

    return created;
  }

  static async _getAuthorizedCall(user, callId, { allowDirectorRead = false } = {}) {
    if (!callId) {
      throw new AppError('callId is required.', 400);
    }
    const call = await prisma.callSession.findUnique({
      where: { id: callId },
      include: {
        booking: {
          include: {
            branch: { select: { id: true, name: true } }
          }
        },
        caller: { select: { id: true, fullName: true, role: true } },
        callee: { select: { id: true, fullName: true, role: true } }
      }
    });

    if (!call) {
      throw new AppError('Call session not found.', 404);
    }

    assertCallAuthorization(user, call.booking, { allowDirectorRead });

    if (
      user.role !== ROLES.ADMIN_DIRECTOR &&
      call.callerId !== user.id &&
      call.calleeId !== user.id
    ) {
      throw new AppError('You are not a participant of this call.', 403, null, 'CALL_FORBIDDEN');
    }

    return call;
  }

  static async acceptCall({ user, callId }) {
    const call = await this._getAuthorizedCall(user, callId);
    if (call.calleeId !== user.id) {
      throw new AppError('Only the recipient can accept an incoming call.', 403, null, 'CALL_FORBIDDEN');
    }
    if (call.status !== 'RINGING') {
      throw new AppError(`Call cannot be accepted in ${call.status} state.`, 400, null, 'CALL_INVALID_STATE');
    }

    this._clearRingTimer(callId);

    const now = new Date();
    const updated = await prisma.callSession.update({
      where: { id: callId },
      data: {
        status: 'ACTIVE',
        answeredAt: now
      },
      include: {
        booking: { select: { id: true, reference: true, title: true, branchId: true, branch: { select: { id: true, name: true } } } },
        caller: { select: { id: true, fullName: true, role: true } },
        callee: { select: { id: true, fullName: true, role: true } }
      }
    });

    await this._auditCall({
      actorId: user.id,
      action: 'CALL_ACCEPTED',
      callId,
      priorState: { status: call.status },
      newState: { status: 'ACTIVE', answeredAt: now }
    });

    return updated;
  }

  static async rejectCall({ user, callId, reason = 'Declined by recipient' }) {
    const call = await this._getAuthorizedCall(user, callId);
    if (call.status !== 'RINGING') {
      throw new AppError(`Call is already ${call.status}.`, 400, null, 'CALL_INVALID_STATE');
    }

    this._clearRingTimer(callId);

    const now = new Date();
    const isCallee = call.calleeId === user.id;
    const nextStatus = isCallee ? 'REJECTED' : 'CANCELLED';

    const updated = await prisma.callSession.update({
      where: { id: callId },
      data: {
        status: nextStatus,
        endedAt: now,
        endedById: user.id,
        endReason: reason
      },
      include: {
        booking: { select: { id: true, reference: true, title: true, branchId: true, branch: { select: { id: true, name: true } } } },
        caller: { select: { id: true, fullName: true, role: true } },
        callee: { select: { id: true, fullName: true, role: true } }
      }
    });

    await this._auditCall({
      actorId: user.id,
      action: isCallee ? 'CALL_REJECTED' : 'CALL_CANCELLED',
      callId,
      priorState: { status: call.status },
      newState: { status: nextStatus, endReason: reason },
      reason
    });

    if (nextStatus === 'REJECTED') {
      await this._recordCallChatSummary(updated, user);
    }

    return updated;
  }

  static async markMissed({ callId, reason = 'No answer' }) {
    this._clearRingTimer(callId);
    const existing = await prisma.callSession.findUnique({ where: { id: callId } });
    if (!existing || existing.status !== 'RINGING') return existing;

    const now = new Date();
    const updated = await prisma.callSession.update({
      where: { id: callId },
      data: {
        status: 'MISSED',
        endedAt: now,
        endReason: reason
      },
      include: {
        booking: { select: { id: true, reference: true, title: true, branchId: true, branch: { select: { id: true, name: true } } } },
        caller: { select: { id: true, fullName: true, role: true } },
        callee: { select: { id: true, fullName: true, role: true } }
      }
    });

    await this._auditCall({
      actorId: null,
      action: 'CALL_MISSED',
      callId,
      priorState: { status: existing.status },
      newState: { status: 'MISSED', endReason: reason },
      reason
    });

    await this._createCallNotification({
      recipientId: updated.calleeId,
      title: `Missed ${updated.mediaType === 'VIDEO' ? 'Video' : 'Voice'} Call`,
      message: `Missed call from ${updated.caller?.fullName || 'AZRA'} for ${updated.booking?.reference || 'booking'}.`,
      conversationId: updated.conversationId,
      isCustomer: updated.callee?.role === ROLES.CUSTOMER
    });

    await this._recordCallChatSummary(updated, null);
    return updated;
  }

  static async endCall({ user, callId, reason = 'Ended by participant', networkQuality = null }) {
    const call = await this._getAuthorizedCall(user, callId);
    this._clearRingTimer(callId);

    if (!ACTIVE_CALL_STATUSES.includes(call.status)) {
      return call;
    }

    const now = new Date();
    const isRinging = call.status === 'RINGING';
    let nextStatus = 'COMPLETED';
    let durationSeconds = 0;

    if (isRinging) {
      if (reason === 'NETWORK_ERROR' || reason === 'PERMISSION_DENIED') {
        nextStatus = 'FAILED';
      } else if (call.callerId === user.id) {
        nextStatus = 'CANCELLED';
      } else {
        nextStatus = 'REJECTED';
      }
    } else {
      durationSeconds = call.answeredAt
        ? Math.max(0, Math.round((now.getTime() - new Date(call.answeredAt).getTime()) / 1000))
        : 0;
      nextStatus =
        reason === 'NETWORK_ERROR' && durationSeconds === 0 ? 'FAILED' : 'COMPLETED';
    }

    const updated = await prisma.callSession.update({
      where: { id: callId },
      data: {
        status: nextStatus,
        endedAt: now,
        durationSeconds,
        endedById: user.id,
        endReason: reason,
        ...(networkQuality ? { networkQuality: String(networkQuality).slice(0, 40) } : {})
      },
      include: {
        booking: { select: { id: true, reference: true, title: true, branchId: true, branch: { select: { id: true, name: true } } } },
        caller: { select: { id: true, fullName: true, role: true } },
        callee: { select: { id: true, fullName: true, role: true } }
      }
    });

    await this._auditCall({
      actorId: user.id,
      action: `CALL_${nextStatus}`,
      callId,
      priorState: { status: call.status },
      newState: { status: nextStatus, durationSeconds, endReason: reason },
      reason
    });

    if (nextStatus === 'CANCELLED' && reason !== 'CANCELLED_BY_CALLER_QUICK') {
      // Also notify missed if caller cancelled quickly after ringing
      await this._createCallNotification({
        recipientId: updated.calleeId,
        title: `Missed ${updated.mediaType === 'VIDEO' ? 'Video' : 'Voice'} Call`,
        message: `${updated.caller?.fullName || 'AZRA'} tried calling regarding ${updated.booking?.reference || 'your booking'}.`,
        conversationId: updated.conversationId,
        isCustomer: updated.callee?.role === ROLES.CUSTOMER
      });
    }

    await this._recordCallChatSummary(updated, user);
    return updated;
  }

  /**
   * Lists authorized call history across INCOMING, OUTGOING, MISSED, COMPLETED states.
   */
  static async listCallHistory({ user, bookingId = null, direction = 'ALL', status = null, limit = 50 }) {
    const where = {};
    if (bookingId) where.bookingId = bookingId;
    if (status && status !== 'ALL') {
      where.status = status.toUpperCase();
    }

    if (user.role === ROLES.CUSTOMER) {
      where.booking = { customerId: user.id };
      where.OR = [{ callerId: user.id }, { calleeId: user.id }];
    } else if (user.role === ROLES.COORDINATOR) {
      if (!user.branchId) {
        throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
      }
      where.booking = { branchId: user.branchId, assignedCoordinatorId: user.id };
      where.OR = [{ callerId: user.id }, { calleeId: user.id }];
    } else if (user.role === ROLES.ADMIN_DIRECTOR) {
      // Director audit visibility across all calls
    } else {
      throw new AppError(
        'Call history is available only to Customers, their assigned Coordinators, and Executive Administration.',
        403,
        null,
        'CALL_ROLE_FORBIDDEN'
      );
    }

    const dir = String(direction || 'ALL').toUpperCase();
    if (dir === 'OUTGOING') {
      delete where.OR;
      where.callerId = user.id;
    } else if (dir === 'INCOMING') {
      delete where.OR;
      where.calleeId = user.id;
    } else if (dir === 'MISSED') {
      delete where.OR;
      where.status = 'MISSED';
      where.calleeId = user.id;
    }

    const calls = await prisma.callSession.findMany({
      where,
      include: {
        booking: {
          select: {
            id: true,
            reference: true,
            title: true,
            branchId: true,
            branch: { select: { id: true, name: true } }
          }
        },
        caller: { select: { id: true, fullName: true, role: true } },
        callee: { select: { id: true, fullName: true, role: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Number(limit) || 50, 100)
    });

    return calls.map((c) => ({
      ...c,
      direction: c.callerId === user.id ? 'OUTGOING' : c.calleeId === user.id ? 'INCOMING' : 'AUDIT'
    }));
  }
}

module.exports = CallService;
module.exports.assertCallAuthorization = assertCallAuthorization;

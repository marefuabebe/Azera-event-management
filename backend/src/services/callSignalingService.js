const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { prisma } = require('../config/prisma');
const CallService = require('./callService');
const logger = require('../utils/logger');

function parseCookieHeader(cookieHeader = '') {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function extractSocketToken(socket) {
  const cookieHeader = socket?.handshake?.headers?.cookie || '';
  const cookies = parseCookieHeader(cookieHeader);
  if (cookies.token) return cookies.token;

  const authToken = socket?.handshake?.auth?.token;
  if (authToken && typeof authToken === 'string') return authToken;

  const authHeader = socket?.handshake?.headers?.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  return null;
}

class CallSignalingService {
  static _io = null;

  static getIO() {
    return this._io;
  }

  static isUserOnline(userId) {
    if (!this._io || !userId) return false;
    const room = this._io.sockets?.adapter?.rooms?.get(`user:${userId}`);
    return Boolean(room && room.size > 0);
  }

  static emitToUser(userId, eventName, payload) {
    if (!this._io || !userId) return false;
    this._io.to(`user:${userId}`).emit(eventName, payload);
    return true;
  }

  static initialize(httpServer) {
    if (!httpServer) return null;

    const allowedOrigins = [
      config.frontendUrl,
      'http://localhost:3000',
      'http://localhost:5173',
      'http://127.0.0.1:5173'
    ];

    const io = new Server(httpServer, {
      path: '/socket.io',
      cors: {
        origin: (origin, callback) => {
          if (!origin || allowedOrigins.includes(origin) || config.nodeEnv !== 'production') {
            return callback(null, true);
          }
          return callback(new Error('Socket CORS blocked'));
        },
        credentials: true
      },
      transports: ['websocket', 'polling']
    });

    // Authenticate every Socket.IO handshake cleanly
    io.use(async (socket, next) => {
      try {
        CallService.assertSecureTransport(socket);

        const token = extractSocketToken(socket);
        if (!token) {
          return next(new Error('UNAUTHORIZED'));
        }

        const decoded = jwt.verify(token, config.jwtSecret);
        const user = await prisma.user.findUnique({
          where: { id: decoded.id },
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
            status: true,
            branchId: true,
            tokenVersion: true
          }
        });

        if (!user || user.status !== 'ACTIVE' || (decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
          return next(new Error('UNAUTHORIZED'));
        }

        delete user.tokenVersion;
        socket.user = user;
        return next();
      } catch (err) {
        return next(new Error('UNAUTHORIZED'));
      }
    });

    io.on('connection', (socket) => {
      const user = socket.user;
      socket.join(`user:${user.id}`);
      if (user.branchId) {
        socket.join(`branch:${user.branchId}`);
      }

      // 1. Initiate a 1:1 Voice or Video Call
      socket.on('call:initiate', async (payload = {}, ack) => {
        try {
          const { bookingId, conversationId, mediaType } = payload;
          const call = await CallService.initiateCall({
            callerUser: user,
            bookingId,
            conversationId,
            mediaType,
            onTimeoutCallback: (missedCall) => {
              if (!missedCall) return;
              this.emitToUser(missedCall.callerId, 'call:missed', { call: missedCall });
              this.emitToUser(missedCall.calleeId, 'call:missed', { call: missedCall });
              this.emitToUser(missedCall.callerId, 'call:ended', { call: missedCall });
              this.emitToUser(missedCall.calleeId, 'call:ended', { call: missedCall });
            }
          });

          const iceConfig = CallService.buildIceServersConfig(user.id);
          const calleeOnline = this.isUserOnline(call.calleeId);

          this.emitToUser(call.calleeId, 'call:incoming', {
            call,
            iceConfig: CallService.buildIceServersConfig(call.calleeId)
          });

          ack?.({ ok: true, call, iceConfig, calleeOnline });
        } catch (err) {
          logger.warn(`call:initiate rejected (${user.id}): ${err.message}`);
          ack?.({
            ok: false,
            code: err.code || 'CALL_INITIATE_FAILED',
            message: err.message || 'Unable to start call.'
          });
        }
      });

      // 2. Accept Incoming Call
      socket.on('call:accept', async (payload = {}, ack) => {
        try {
          const call = await CallService.acceptCall({ user, callId: payload.callId });
          this.emitToUser(call.callerId, 'call:accepted', { call });
          // Dismiss incoming notification on any other open tabs of the callee
          socket.to(`user:${call.calleeId}`).emit('call:handled', { callId: call.id, status: 'ACTIVE' });
          ack?.({ ok: true, call });
        } catch (err) {
          ack?.({ ok: false, code: err.code || 'CALL_ACCEPT_FAILED', message: err.message });
        }
      });

      // 3. Reject Incoming Call
      socket.on('call:reject', async (payload = {}, ack) => {
        try {
          const call = await CallService.rejectCall({
            user,
            callId: payload.callId,
            reason: payload.reason || 'Declined'
          });
          this.emitToUser(call.callerId, 'call:rejected', { call });
          this.emitToUser(call.callerId, 'call:ended', { call });
          socket.to(`user:${user.id}`).emit('call:handled', { callId: call.id, status: call.status });
          ack?.({ ok: true, call });
        } catch (err) {
          ack?.({ ok: false, code: err.code || 'CALL_REJECT_FAILED', message: err.message });
        }
      });

      // 4. WebRTC Offer / Answer / ICE Candidate Relay (authorized participants only)
      const relaySignaling = async (eventName, payload = {}, ack) => {
        try {
          const { callId } = payload;
          const call = await CallService._getAuthorizedCall(user, callId);
          if (!['RINGING', 'ACTIVE'].includes(call.status)) {
            ack?.({ ok: false, message: 'Call is no longer active.' });
            return;
          }
          const peerId = call.callerId === user.id ? call.calleeId : call.callerId;
          this.emitToUser(peerId, eventName, {
            ...payload,
            fromUserId: user.id
          });
          ack?.({ ok: true });
        } catch (err) {
          ack?.({ ok: false, message: err.message });
        }
      };

      socket.on('call:offer', (payload, ack) => relaySignaling('call:offer', payload, ack));
      socket.on('call:answer', (payload, ack) => relaySignaling('call:answer', payload, ack));
      socket.on('call:ice-candidate', (payload, ack) => relaySignaling('call:ice-candidate', payload, ack));
      socket.on('call:media-state', (payload, ack) => relaySignaling('call:media-state', payload, ack));

      // 5. End / Cancel Call
      socket.on('call:end', async (payload = {}, ack) => {
        try {
          const call = await CallService.endCall({
            user,
            callId: payload.callId,
            reason: payload.reason || 'Ended by participant',
            networkQuality: payload.networkQuality || null
          });
          this.emitToUser(call.callerId, 'call:ended', { call });
          this.emitToUser(call.calleeId, 'call:ended', { call });
          ack?.({ ok: true, call });
        } catch (err) {
          ack?.({ ok: false, code: err.code || 'CALL_END_FAILED', message: err.message });
        }
      });

      // 6. Clean disconnect handling if user loses connection mid-call
      socket.on('disconnect', () => {
        if (!this.isUserOnline(user.id) && typeof prisma.callSession?.findMany === 'function') {
          setTimeout(async () => {
            if (this.isUserOnline(user.id)) return;
            try {
              const activeCalls = await prisma.callSession.findMany({
                where: {
                  status: { in: ['RINGING', 'ACTIVE'] },
                  OR: [{ callerId: user.id }, { calleeId: user.id }]
                }
              });
              for (const active of activeCalls) {
                const ended = await CallService.endCall({
                  user,
                  callId: active.id,
                  reason: active.status === 'ACTIVE' ? 'Participant disconnected' : 'NETWORK_ERROR'
                });
                this.emitToUser(ended.callerId, 'call:ended', { call: ended });
                this.emitToUser(ended.calleeId, 'call:ended', { call: ended });
              }
            } catch (err) {
              logger.debug(`Disconnect call cleanup skipped (${user.id}): ${err.message}`);
            }
          }, 3000);
        }
      });
    });

    this._io = io;
    return io;
  }
}

module.exports = CallSignalingService;
module.exports.parseCookieHeader = parseCookieHeader;
module.exports.extractSocketToken = extractSocketToken;

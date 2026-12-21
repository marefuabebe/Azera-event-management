const CallService = require('../services/callService');
const CallSignalingService = require('../services/callSignalingService');
const { sendSuccess } = require('../utils/response');

class CallController {
  static async getIceServers(req, res, next) {
    try {
      CallService.assertSecureTransport(req);
      const iceConfig = CallService.buildIceServersConfig(req.user.id);
      return sendSuccess(res, 200, 'WebRTC ICE server configuration retrieved.', iceConfig);
    } catch (err) {
      next(err);
    }
  }

  static async getCallHistory(req, res, next) {
    try {
      const { bookingId, direction, status, limit } = req.query || {};
      const calls = await CallService.listCallHistory({
        user: req.user,
        bookingId: bookingId || null,
        direction: direction || 'ALL',
        status: status || null,
        limit: limit ? parseInt(limit, 10) : 50
      });
      return sendSuccess(res, 200, 'Call history retrieved successfully.', calls);
    } catch (err) {
      next(err);
    }
  }

  static async getCallById(req, res, next) {
    try {
      const call = await CallService._getAuthorizedCall(req.user, req.params.callId, {
        allowDirectorRead: true
      });
      return sendSuccess(res, 200, 'Call details retrieved successfully.', call);
    } catch (err) {
      next(err);
    }
  }

  static async initiateCall(req, res, next) {
    try {
      CallService.assertSecureTransport(req);
      const { bookingId, conversationId, mediaType } = req.body || {};
      const call = await CallService.initiateCall({
        callerUser: req.user,
        bookingId,
        conversationId: conversationId || null,
        mediaType: mediaType || 'AUDIO',
        onTimeoutCallback: (missedCall) => {
          if (!missedCall) return;
          CallSignalingService.emitToUser(missedCall.callerId, 'call:missed', { call: missedCall });
          CallSignalingService.emitToUser(missedCall.calleeId, 'call:missed', { call: missedCall });
          CallSignalingService.emitToUser(missedCall.callerId, 'call:ended', { call: missedCall });
          CallSignalingService.emitToUser(missedCall.calleeId, 'call:ended', { call: missedCall });
        }
      });

      const iceConfig = CallService.buildIceServersConfig(req.user.id);
      CallSignalingService.emitToUser(call.calleeId, 'call:incoming', {
        call,
        iceConfig: CallService.buildIceServersConfig(call.calleeId)
      });

      return sendSuccess(res, 201, 'Call initiated.', { call, iceConfig });
    } catch (err) {
      next(err);
    }
  }

  static async acceptCall(req, res, next) {
    try {
      CallService.assertSecureTransport(req);
      const call = await CallService.acceptCall({ user: req.user, callId: req.params.callId });
      CallSignalingService.emitToUser(call.callerId, 'call:accepted', { call });
      return sendSuccess(res, 200, 'Call accepted.', call);
    } catch (err) {
      next(err);
    }
  }

  static async rejectCall(req, res, next) {
    try {
      const { reason } = req.body || {};
      const call = await CallService.rejectCall({
        user: req.user,
        callId: req.params.callId,
        reason: reason || 'Declined by recipient'
      });
      CallSignalingService.emitToUser(call.callerId, 'call:rejected', { call });
      CallSignalingService.emitToUser(call.callerId, 'call:ended', { call });
      return sendSuccess(res, 200, 'Call declined.', call);
    } catch (err) {
      next(err);
    }
  }

  static async endCall(req, res, next) {
    try {
      const { reason, networkQuality } = req.body || {};
      const call = await CallService.endCall({
        user: req.user,
        callId: req.params.callId,
        reason: reason || 'Ended by participant',
        networkQuality: networkQuality || null
      });
      CallSignalingService.emitToUser(call.callerId, 'call:ended', { call });
      CallSignalingService.emitToUser(call.calleeId, 'call:ended', { call });
      return sendSuccess(res, 200, 'Call ended.', call);
    } catch (err) {
      next(err);
    }
  }
}

module.exports = CallController;

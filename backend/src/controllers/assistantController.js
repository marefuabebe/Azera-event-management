const { sendSuccess } = require('../utils/response');
const AssistantService = require('../services/assistantService');

const writeSse = (res, payload) => {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
  if (typeof res.flush === 'function') res.flush();
};

class AssistantController {
  static async chat(req, res, next) {
    try {
      const { message, conversationId = null, history = [] } = req.body || {};
      const result = await AssistantService.chat({
        user: req.user || null,
        conversationId,
        message,
        history
      });
      return sendSuccess(res, 200, 'AZRA Assistant replied.', result);
    } catch (error) {
      return next(error);
    }
  }

  static async profile(req, res, next) {
    try {
      return sendSuccess(res, 200, 'AZRA Assistant profile retrieved.', {
        profile: AssistantService.profile(req.user || null)
      });
    } catch (error) {
      return next(error);
    }
  }

  static async chatStream(req, res, next) {
    const { message, conversationId = null, history = [] } = req.body || {};
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    try {
      const result = await AssistantService.chat({
        user: req.user || null,
        conversationId,
        message,
        history,
        onDelta: (text) => writeSse(res, { type: 'delta', text })
      });
      writeSse(res, { type: 'done', conversationId: result.conversationId || null });
      return res.end();
    } catch (error) {
      if (!res.headersSent) return next(error);
      writeSse(res, {
        type: 'error',
        message: error.message || 'AZRA Assistant could not respond. Please try again later.',
        code: error.code || 'ASSISTANT_UNAVAILABLE'
      });
      return res.end();
    }
  }

  static async listConversations(req, res, next) {
    try {
      const conversations = await AssistantService.listConversations(req.user.id);
      return sendSuccess(res, 200, 'Assistant conversations retrieved.', { conversations });
    } catch (error) {
      return next(error);
    }
  }

  static async getConversation(req, res, next) {
    try {
      const conversation = await AssistantService.getConversation(req.user.id, req.params.id);
      return sendSuccess(res, 200, 'Assistant conversation retrieved.', { conversation });
    } catch (error) {
      return next(error);
    }
  }

  static async deleteConversation(req, res, next) {
    try {
      await AssistantService.deleteConversation(req.user.id, req.params.id);
      return sendSuccess(res, 200, 'Assistant conversation deleted.');
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = AssistantController;

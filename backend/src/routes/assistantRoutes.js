const express = require('express');
const router = express.Router();
const AssistantController = require('../controllers/assistantController');
const { authenticate, optionalAuth } = require('../middleware/auth');
const { assistantChatLimiter } = require('../middleware/rateLimiter');

router.get('/profile', optionalAuth, AssistantController.profile);
router.post('/chat', assistantChatLimiter, optionalAuth, AssistantController.chat);
router.post('/chat/stream', assistantChatLimiter, optionalAuth, AssistantController.chatStream);
router.get('/conversations', authenticate, AssistantController.listConversations);
router.get('/conversations/:id', authenticate, AssistantController.getConversation);
router.delete('/conversations/:id', authenticate, AssistantController.deleteConversation);

module.exports = router;

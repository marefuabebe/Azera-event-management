const express = require('express');
const router = express.Router();
const MessageController = require('../controllers/messageController');
const { authenticate, requireVerifiedEmail } = require('../middleware/auth');
const { parseMessageMultipart } = require('../middleware/messageUpload');

// All messaging endpoints require authentication
router.use(authenticate);

// Real-time Server-Sent Events stream
router.get('/stream', MessageController.streamEvents);

// Booking-organized conversations
router.get('/conversations', MessageController.getConversations);
router.post('/conversations', requireVerifiedEmail, MessageController.startConversation);
router.get('/conversations/:id', MessageController.getConversationById);

// Read / delivery receipts & typing state
router.post('/conversations/:id/read', MessageController.markConversationRead);
router.post('/conversations/:id/delivered', MessageController.markConversationDelivered);
router.post('/conversations/:id/typing', MessageController.sendTyping);

// Private attachment upload & RBAC-guarded preview/download
router.post(
  '/conversations/:id/attachments',
  requireVerifiedEmail,
  parseMessageMultipart({ required: true }),
  MessageController.uploadAttachment
);
router.get('/conversations/:id/attachments/:attachmentId', MessageController.downloadAttachment);

// Send, edit, delete/unsend, and forward messages
router.post(
  '/conversations/:id/messages',
  requireVerifiedEmail,
  parseMessageMultipart({ required: false }),
  MessageController.sendMessage
);
router.patch('/messages/:messageId', requireVerifiedEmail, MessageController.editMessage);
router.delete('/messages/:messageId', requireVerifiedEmail, MessageController.deleteMessage);
router.post('/messages/:messageId/forward', requireVerifiedEmail, MessageController.forwardMessage);

module.exports = router;

const express = require('express');
const router = express.Router();
const CallController = require('../controllers/callController');
const { authenticate, requireVerifiedEmail } = require('../middleware/auth');

router.use(authenticate);

router.get('/ice-servers', CallController.getIceServers);
router.get('/', CallController.getCallHistory);
router.get('/:callId', CallController.getCallById);
router.post('/', requireVerifiedEmail, CallController.initiateCall);
router.post('/:callId/accept', requireVerifiedEmail, CallController.acceptCall);
router.post('/:callId/reject', CallController.rejectCall);
router.post('/:callId/end', CallController.endCall);

module.exports = router;

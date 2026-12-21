const express = require('express');
const router = express.Router();
const ReviewController = require('../controllers/reviewController');
const { authenticate, requireRole, requireVerifiedEmail } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

router.use(authenticate);

router.get('/my', ReviewController.getMyReviews);
router.post('/', requireRole(ROLES.CUSTOMER, ROLES.ADMIN_DIRECTOR), requireVerifiedEmail, ReviewController.submitReview);
router.get('/', requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR), ReviewController.getAllReviews);
router.patch('/:id/approve', requireRole(ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR), ReviewController.approveReview);

module.exports = router;

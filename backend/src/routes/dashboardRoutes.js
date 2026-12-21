const express = require('express');
const router = express.Router();
const DashboardController = require('../controllers/dashboardController');
const { authenticate } = require('../middleware/auth');

// All dashboard endpoints require authentication and auto-scope by req.user.role
router.use(authenticate);

router.get('/summary', DashboardController.getSummary);

module.exports = router;

const express = require('express');
const {
  register,
  login,
  googleAuth,
  logout,
  getMe,
  updateProfile,
  changePassword,
  createStaffUser,
  listUsers,
  verifyEmail,
  resendVerification,
  requestEmployeePasswordReset,
  resetEmployeePassword,
  verifyEmployeeRecoveryEmail
} = require('../controllers/authController');
const { authenticate, requireRole, optionalAuth } = require('../middleware/auth');
const { authLimiter, verificationResendLimiter, accountRecoveryLimiter } = require('../middleware/rateLimiter');
const { ROLES } = require('../config/roles');

const router = express.Router();

// Public auth endpoints
router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/google', authLimiter, googleAuth);
router.post('/logout', logout);
router.get('/verify-email', verifyEmail);
router.post('/verify-email', verifyEmail);
router.post('/resend-verification', verificationResendLimiter, optionalAuth, resendVerification);
router.post('/forgot-password', accountRecoveryLimiter, requestEmployeePasswordReset);
router.post('/reset-password', accountRecoveryLimiter, resetEmployeePassword);
router.post('/verify-recovery-email', verifyEmployeeRecoveryEmail);

// Google OAuth callback endpoint (verifies signed coordinator state; exchanges code on backend only; never returns tokens)
router.get('/google/callback', async (req, res) => {
  const { code, error, state } = req.query;
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  if (error) {
    return res.redirect(`${frontendUrl}/company/consultations?google_error=${encodeURIComponent(error)}`);
  }
  if (!code) {
    return res.redirect(`${frontendUrl}/company/consultations?google_error=${encodeURIComponent('Missing Google OAuth authorization code')}`);
  }
  try {
    const GoogleMeetService = require('../services/googleMeetService');
    const { prisma } = require('../config/prisma');
    const statePayload = GoogleMeetService.verifyOAuthStateToken(String(state || ''));

    const authorizingUser = await prisma.user.findUnique({
      where: { id: statePayload.userId },
      select: { id: true, role: true, status: true }
    });

    if (
      !authorizingUser ||
      authorizingUser.status !== 'ACTIVE' ||
      ![ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF].includes(authorizingUser.role)
    ) {
      return res.redirect(
        `${frontendUrl}/company/consultations?google_error=${encodeURIComponent('Only active authorized company users can connect Google Calendar.')}`
      );
    }

    await GoogleMeetService.exchangeCodeForTokens({
      code: String(code),
      connectedById: authorizingUser.id
    });
    return res.redirect(`${frontendUrl}/company/consultations?google_connected=true`);
  } catch (exchangeErr) {
    return res.redirect(`${frontendUrl}/company/consultations?google_error=${encodeURIComponent(exchangeErr.message || 'OAuth exchange failed')}`);
  }
});

// Authenticated user endpoints
router.get('/me', authenticate, getMe);
router.put('/profile', authenticate, updateProfile);
router.put('/change-password', authenticate, changePassword);

// Administrative user management
router.post('/staff', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), createStaffUser);
router.get('/users', authenticate, requireRole(ROLES.ADMIN_DIRECTOR, ROLES.COORDINATOR), listUsers);

module.exports = router;

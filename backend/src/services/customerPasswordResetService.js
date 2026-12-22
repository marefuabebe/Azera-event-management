const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { prisma } = require('../config/prisma');
const { ROLES } = require('../config/roles');
const { AppError } = require('../utils/response');
const emailService = require('./emailService');
const logger = require('../utils/logger');

const PASSWORD_RESET_TTL_MS = 20 * 60 * 1000;
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const generateToken = () => crypto.randomBytes(32).toString('hex');
const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const getFrontendUrl = () => config.frontendUrl.replace(/\/$/, '');
const buildCustomerPasswordResetUrl = (token) =>
  `${getFrontendUrl()}/reset-password?token=${encodeURIComponent(token)}`;

const isGoogleOnlyAccount = (user) => {
  if (!user || !user.googleSub) return false;
  const profile =
    user.profile && typeof user.profile === 'object' && !Array.isArray(user.profile)
      ? user.profile
      : {};
  if (profile.authMethod === 'GOOGLE_ONLY') return true;
  if (profile.hasLocalPassword === true) return false;
  // Legacy Google-created customer rows have googleSub set and no phone number
  return !String(user.phone || '').trim();
};

const requestPasswordReset = async (email) => {
  const normalizedEmail = normalizeEmail(email);
  if (!isValidEmail(normalizedEmail)) {
    throw new AppError('Please enter a valid email address.', 400, null, 'INVALID_EMAIL');
  }

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      googleSub: true,
      profile: true
    }
  });

  // Never leak or touch employee accounts through customer password recovery
  if (!user || user.role !== ROLES.CUSTOMER) {
    return {
      requested: true,
      deliveryStatus: 'not-sent',
      message: 'If a customer account exists for that email address, a password reset link has been sent.'
    };
  }

  if (user.status !== 'ACTIVE') {
    return {
      requested: true,
      deliveryStatus: 'not-sent',
      message: 'If a customer account exists for that email address, a password reset link has been sent.'
    };
  }

  if (isGoogleOnlyAccount(user)) {
    return {
      requested: true,
      authMethod: 'GOOGLE_ONLY',
      deliveryStatus: 'google-only',
      message: 'This account uses Google sign-in. Please return to Sign In and click Continue with Google.'
    };
  }

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordResetTokenHash: tokenHash,
      passwordResetExpires: expiresAt
    }
  });

  try {
    const result = await emailService.sendPasswordReset(
      { email: user.email, fullName: user.fullName },
      buildCustomerPasswordResetUrl(rawToken)
    );
    if (result?.failed || result?.skipped) {
      await prisma.user.updateMany({
        where: { id: user.id, passwordResetTokenHash: tokenHash },
        data: { passwordResetTokenHash: null, passwordResetExpires: null }
      });
      logger.error(`Customer password reset email delivery failed for user ${user.id}.`);
      throw new AppError(
        'We could not send the password reset email right now. Please try again shortly.',
        503,
        null,
        'RESET_EMAIL_DELIVERY_FAILED'
      );
    }
  } catch (error) {
    await prisma.user.updateMany({
      where: { id: user.id, passwordResetTokenHash: tokenHash },
      data: { passwordResetTokenHash: null, passwordResetExpires: null }
    });
    if (error instanceof AppError) throw error;
    logger.error(`Customer password reset email delivery error for user ${user.id}: ${error.message}`);
    throw new AppError(
      'We could not send the password reset email right now. Please try again shortly.',
      503,
      null,
      'RESET_EMAIL_DELIVERY_FAILED'
    );
  }

  return {
    requested: true,
    deliveryStatus: 'sent',
    message: 'If a customer account exists for that email address, a password reset link has been sent.'
  };
};

const validateResetToken = async (rawToken) => {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw new AppError('This password reset link is missing its token.', 400, null, 'INVALID_RESET_TOKEN');
  }

  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();
  const user = await prisma.user.findFirst({
    where: {
      passwordResetTokenHash: tokenHash,
      passwordResetExpires: { gt: now },
      role: ROLES.CUSTOMER,
      status: 'ACTIVE'
    },
    select: {
      id: true,
      email: true,
      phone: true,
      googleSub: true,
      profile: true,
      passwordResetExpires: true
    }
  });

  if (!user) {
    throw new AppError(
      'This password reset link is invalid, has already been used, or has expired.',
      400,
      null,
      'INVALID_RESET_TOKEN'
    );
  }

  if (isGoogleOnlyAccount(user)) {
    throw new AppError(
      'This account uses Google sign-in. Please return to Sign In and click Continue with Google.',
      400,
      null,
      'GOOGLE_ONLY_ACCOUNT'
    );
  }

  return {
    valid: true,
    expiresAt: user.passwordResetExpires
  };
};

const resetPassword = async (rawToken, newPassword, confirmPassword) => {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw new AppError('A password reset token is required.', 400, null, 'INVALID_RESET_TOKEN');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    throw new AppError('Password must be at least 8 characters long.', 400, null, 'INVALID_PASSWORD');
  }
  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    throw new AppError('The passwords do not match.', 400, null, 'PASSWORD_MISMATCH');
  }

  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();
  const user = await prisma.user.findFirst({
    where: {
      passwordResetTokenHash: tokenHash,
      passwordResetExpires: { gt: now },
      role: ROLES.CUSTOMER,
      status: 'ACTIVE'
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      googleSub: true,
      profile: true,
      tokenVersion: true
    }
  });

  if (!user) {
    throw new AppError(
      'This password reset link is invalid, has already been used, or has expired.',
      400,
      null,
      'INVALID_RESET_TOKEN'
    );
  }

  if (isGoogleOnlyAccount(user)) {
    throw new AppError(
      'This account uses Google sign-in. Please return to Sign In and click Continue with Google.',
      400,
      null,
      'GOOGLE_ONLY_ACCOUNT'
    );
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  const resetAt = new Date();

  await prisma.$transaction(async (tx) => {
    const consumed = await tx.user.updateMany({
      where: {
        id: user.id,
        passwordResetTokenHash: tokenHash,
        passwordResetExpires: { gt: resetAt },
        role: ROLES.CUSTOMER,
        status: 'ACTIVE'
      },
      data: {
        password: passwordHash,
        passwordResetTokenHash: null,
        passwordResetExpires: null,
        tokenVersion: { increment: 1 }
      }
    });

    if (consumed.count !== 1) {
      throw new AppError(
        'This password reset link is invalid, has already been used, or has expired.',
        400,
        null,
        'INVALID_RESET_TOKEN'
      );
    }

    await tx.auditLog.create({
      data: {
        action: 'CUSTOMER_PASSWORD_RESET_COMPLETED',
        entity: 'USER',
        entityId: user.id,
        priorState: { tokenVersion: user.tokenVersion },
        newState: { tokenVersion: user.tokenVersion + 1, passwordResetAt: resetAt.toISOString() },
        reason: 'Customer completed a single-use password reset.'
      }
    });

    await tx.notification.create({
      data: {
        recipientId: user.id,
        title: 'Password reset complete',
        message: 'Your AZRA password was reset successfully. If you did not request this change, secure your account immediately.',
        type: 'ACCOUNT',
        link: '/portal/profile'
      }
    });
  });

  try {
    const result = await emailService.sendPasswordChanged({
      email: user.email,
      fullName: user.fullName
    });
    if (result?.failed || result?.skipped) {
      logger.error(`Customer password changed confirmation email failed for user ${user.id}.`);
    }
  } catch (error) {
    logger.error(`Customer password changed confirmation email error for user ${user.id}: ${error.message}`);
  }

  return { reset: true };
};

module.exports = {
  PASSWORD_RESET_TTL_MS,
  hashToken,
  isGoogleOnlyAccount,
  requestPasswordReset,
  validateResetToken,
  resetPassword
};

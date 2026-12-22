const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { prisma } = require('../config/prisma');
const { STAFF_ROLES } = require('../config/roles');
const { AppError } = require('../utils/response');
const emailService = require('./emailService');
const logger = require('../utils/logger');

const PASSWORD_RESET_TTL_MS = 20 * 60 * 1000;
const RECOVERY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const generateToken = () => crypto.randomBytes(32).toString('hex');
const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const frontendUrl = config.frontendUrl.replace(/\/$/, '');
const buildPasswordResetUrl = (token) =>
  `${frontendUrl}/company/reset-password?token=${encodeURIComponent(token)}`;
const buildRecoveryEmailVerificationUrl = (token) =>
  `${frontendUrl}/company/recovery-email/verify?token=${encodeURIComponent(token)}`;

const requestPasswordReset = async (email) => {
  const normalizedEmail = normalizeEmail(email);
  if (!isValidEmail(normalizedEmail)) {
    throw new AppError('Enter a valid company email address.', 400, null, 'INVALID_EMAIL');
  }

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      recoveryEmail: true,
      recoveryEmailVerifiedAt: true
    }
  });

  if (!user || !STAFF_ROLES.includes(user.role)) {
    return { requested: true, deliveryStatus: 'not-sent' };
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

  const recipientEmail = user.recoveryEmailVerifiedAt && user.recoveryEmail
    ? user.recoveryEmail
    : user.email;
  let deliveryStatus = 'sent';

  try {
    const result = await emailService.sendEmployeePasswordReset(
      { email: recipientEmail, fullName: user.fullName },
      buildPasswordResetUrl(rawToken)
    );
    if (result?.failed || result?.skipped) {
      await prisma.user.updateMany({
        where: { id: user.id, passwordResetTokenHash: tokenHash },
        data: { passwordResetTokenHash: null, passwordResetExpires: null }
      });
      deliveryStatus = 'failed';
      logger.error(`Password reset email delivery failed for employee ${user.id}.`);
    }
  } catch (error) {
    await prisma.user.updateMany({
      where: { id: user.id, passwordResetTokenHash: tokenHash },
      data: { passwordResetTokenHash: null, passwordResetExpires: null }
    });
    deliveryStatus = 'failed';
    logger.error(`Password reset email delivery failed for employee ${user.id}: ${error.message}`);
  }

  return { requested: true, deliveryStatus };
};

const resetPassword = async (rawToken, newPassword) => {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw new AppError('A password reset token is required.', 400, null, 'INVALID_RESET_TOKEN');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    throw new AppError('Password must be at least 8 characters long.', 400, null, 'INVALID_PASSWORD');
  }

  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();
  const user = await prisma.user.findFirst({
    where: {
      passwordResetTokenHash: tokenHash,
      passwordResetExpires: { gt: now },
      role: { in: STAFF_ROLES }
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      recoveryEmail: true,
      recoveryEmailVerifiedAt: true,
      tokenVersion: true
    }
  });

  if (!user) {
    throw new AppError('This password reset link is invalid or has expired.', 400, null, 'INVALID_RESET_TOKEN');
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  const resetAt = new Date();
  const recipientEmail = user.recoveryEmailVerifiedAt && user.recoveryEmail
    ? user.recoveryEmail
    : user.email;

  await prisma.$transaction(async (tx) => {
    const consumed = await tx.user.updateMany({
      where: {
        id: user.id,
        passwordResetTokenHash: tokenHash,
        passwordResetExpires: { gt: resetAt },
        role: { in: STAFF_ROLES }
      },
      data: {
        password: passwordHash,
        passwordResetTokenHash: null,
        passwordResetExpires: null,
        tokenVersion: { increment: 1 }
      }
    });

    if (consumed.count !== 1) {
      throw new AppError('This password reset link is invalid or has expired.', 400, null, 'INVALID_RESET_TOKEN');
    }

    await tx.auditLog.create({
      data: {
        action: 'EMPLOYEE_PASSWORD_RESET_COMPLETED',
        entity: 'USER',
        entityId: user.id,
        priorState: { tokenVersion: user.tokenVersion },
        newState: { tokenVersion: user.tokenVersion + 1, passwordResetAt: resetAt.toISOString() },
        reason: 'Employee completed a single-use password reset.'
      }
    });

    await tx.notification.create({
      data: {
        recipientId: user.id,
        title: 'Password reset complete',
        message: 'Your password was reset successfully. If you did not make this change, contact Executive Administration immediately.',
        type: 'ACCOUNT',
        link: '/company/profile'
      }
    });
  });

  try {
    const result = await emailService.sendEmployeePasswordChanged({
      email: recipientEmail,
      fullName: user.fullName
    });
    if (result?.failed || result?.skipped) {
      logger.error(`Password reset confirmation email failed for employee ${user.id}.`);
    }
  } catch (error) {
    logger.error(`Password reset confirmation email failed for employee ${user.id}: ${error.message}`);
  }

  return { reset: true };
};

const requestRecoveryEmailChange = async ({
  employeeId,
  actor,
  recoveryEmail,
  identityVerified,
  identityVerificationNote
}) => {
  if (identityVerified !== true) {
    throw new AppError('Confirm that the employee identity was verified before continuing.', 400, null, 'IDENTITY_VERIFICATION_REQUIRED');
  }

  const note = String(identityVerificationNote || '').trim();
  if (note.length < 10 || note.length > 1000) {
    throw new AppError('Describe how the employee identity was verified (10–1000 characters).', 400, null, 'IDENTITY_VERIFICATION_NOTE_REQUIRED');
  }

  const normalizedEmail = normalizeEmail(recoveryEmail);
  if (!isValidEmail(normalizedEmail)) {
    throw new AppError('Enter a valid recovery email address.', 400, null, 'INVALID_EMAIL');
  }

  const employee = await prisma.user.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      recoveryEmail: true,
      recoveryEmailVerifiedAt: true
    }
  });
  if (!employee || !STAFF_ROLES.includes(employee.role)) {
    throw new AppError('Employee account not found.', 404, null, 'EMPLOYEE_NOT_FOUND');
  }
  if (normalizedEmail === employee.email) {
    throw new AppError('The recovery email must differ from the employee’s registered email.', 400, null, 'RECOVERY_EMAIL_MUST_DIFFER');
  }
  if (normalizedEmail === employee.recoveryEmail && employee.recoveryEmailVerifiedAt) {
    throw new AppError('This recovery email is already verified for the employee.', 409, null, 'RECOVERY_EMAIL_ALREADY_VERIFIED');
  }

  const conflict = await prisma.user.findFirst({
    where: {
      id: { not: employee.id },
      OR: [
        { email: normalizedEmail },
        { recoveryEmail: normalizedEmail },
        { pendingRecoveryEmail: normalizedEmail }
      ]
    },
    select: { id: true }
  });
  if (conflict) {
    throw new AppError('That email address is already associated with another account.', 409, null, 'RECOVERY_EMAIL_IN_USE');
  }

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + RECOVERY_EMAIL_TTL_MS);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: employee.id },
      data: {
        pendingRecoveryEmail: normalizedEmail,
        recoveryEmailTokenHash: tokenHash,
        recoveryEmailExpiresAt: expiresAt,
        passwordResetTokenHash: null,
        passwordResetExpires: null
      }
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'EMPLOYEE_RECOVERY_EMAIL_VERIFICATION_REQUESTED',
        entity: 'USER_RECOVERY_EMAIL',
        entityId: employee.id,
        priorState: {
          recoveryEmail: employee.recoveryEmail,
          recoveryEmailVerifiedAt: employee.recoveryEmailVerifiedAt?.toISOString() || null
        },
        newState: { pendingRecoveryEmail: normalizedEmail, expiresAt: expiresAt.toISOString() },
        reason: `Identity verified by ${actor.fullName}: ${note}`,
        ipAddress: actor.ipAddress || null
      }
    });
  });

  try {
    const result = await emailService.sendRecoveryEmailVerification(
      { email: normalizedEmail, fullName: employee.fullName },
      buildRecoveryEmailVerificationUrl(rawToken),
      actor.role
    );
    if (result?.failed || result?.skipped) {
      throw new Error('Recovery email verification message could not be delivered.');
    }
  } catch (error) {
    await prisma.user.updateMany({
      where: { id: employee.id, recoveryEmailTokenHash: tokenHash },
      data: {
        pendingRecoveryEmail: null,
        recoveryEmailTokenHash: null,
        recoveryEmailExpiresAt: null
      }
    });
    logger.error(`Recovery email verification delivery failed for employee ${employee.id}: ${error.message}`);
    throw new AppError('Verification email could not be sent. Please try again.', 503, null, 'RECOVERY_EMAIL_DELIVERY_FAILED');
  }

  return { pendingRecoveryEmail: normalizedEmail, expiresAt };
};

const verifyRecoveryEmail = async (rawToken) => {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw new AppError('A recovery email verification token is required.', 400, null, 'INVALID_RECOVERY_EMAIL_TOKEN');
  }

  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();
  const employee = await prisma.user.findUnique({
    where: { recoveryEmailTokenHash: tokenHash },
    select: {
      id: true,
      pendingRecoveryEmail: true,
      recoveryEmail: true,
      recoveryEmailExpiresAt: true
    }
  });

  if (!employee || !employee.pendingRecoveryEmail || !employee.recoveryEmailExpiresAt || employee.recoveryEmailExpiresAt <= now) {
    throw new AppError('This recovery email link is invalid or has expired.', 400, null, 'INVALID_RECOVERY_EMAIL_TOKEN');
  }

  await prisma.$transaction(async (tx) => {
    const verifiedAt = new Date();
    const updated = await tx.user.updateMany({
      where: {
        id: employee.id,
        recoveryEmailTokenHash: tokenHash,
        recoveryEmailExpiresAt: { gt: verifiedAt },
        pendingRecoveryEmail: employee.pendingRecoveryEmail
      },
      data: {
        recoveryEmail: employee.pendingRecoveryEmail,
        recoveryEmailVerifiedAt: verifiedAt,
        pendingRecoveryEmail: null,
        recoveryEmailTokenHash: null,
        recoveryEmailExpiresAt: null,
        passwordResetTokenHash: null,
        passwordResetExpires: null
      }
    });

    if (updated.count !== 1) {
      throw new AppError('This recovery email link is invalid or has expired.', 400, null, 'INVALID_RECOVERY_EMAIL_TOKEN');
    }

    await tx.auditLog.create({
      data: {
        action: 'EMPLOYEE_RECOVERY_EMAIL_VERIFIED',
        entity: 'USER_RECOVERY_EMAIL',
        entityId: employee.id,
        priorState: { recoveryEmail: employee.recoveryEmail },
        newState: { recoveryEmail: employee.pendingRecoveryEmail, verifiedAt: verifiedAt.toISOString() },
        reason: 'Recovery email verified through its single-use email link.'
      }
    });
  });

  return { verified: true };
};

module.exports = {
  PASSWORD_RESET_TTL_MS,
  RECOVERY_EMAIL_TTL_MS,
  hashToken,
  requestPasswordReset,
  resetPassword,
  requestRecoveryEmailChange,
  verifyRecoveryEmail
};

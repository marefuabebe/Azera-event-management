const crypto = require('crypto');
const config = require('../config/env');
const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');
const { sendVerificationEmail, sendWelcomeEmail } = require('./emailService');

const hashToken = (rawToken) => crypto.createHash('sha256').update(rawToken).digest('hex');

const generateRawToken = () => crypto.randomBytes(32).toString('hex');

const buildVerifyUrl = (rawToken) => `${config.frontendUrl.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(rawToken)}`;

const issueVerificationToken = async (user) => {
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + config.emailVerification.expiresMs);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      emailVerificationTokenHash: tokenHash,
      emailVerificationExpiresAt: expiresAt,
      emailVerificationLastSentAt: new Date()
    }
  });

  await sendVerificationEmail({
    to: user.email,
    fullName: user.fullName,
    verifyUrl: buildVerifyUrl(rawToken)
  });

  return { expiresAt };
};

const startCustomerEmailVerification = async (user) => {
  return issueVerificationToken(user);
};

const resendVerificationEmail = async ({ email, actorUser = null }) => {
  const normalizedEmail = (email || actorUser?.email || '').toLowerCase().trim();
  if (!normalizedEmail) {
    throw new AppError('Email address is required to resend verification.', 400, null, 'EMAIL_REQUIRED');
  }

  if (actorUser && actorUser.role === 'CUSTOMER' && actorUser.email !== normalizedEmail) {
    throw new AppError('You can only resend verification for your own email address.', 403, null, 'FORBIDDEN');
  }

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail }
  });

  // Do not reveal whether the account exists to anonymous callers.
  if (!user || user.role !== 'CUSTOMER') {
    return { sent: false, hidden: true };
  }

  if (user.emailStatus === 'VERIFIED') {
    return { sent: false, alreadyVerified: true };
  }

  const lastSent = user.emailVerificationLastSentAt ? new Date(user.emailVerificationLastSentAt).getTime() : 0;
  const elapsed = Date.now() - lastSent;
  if (lastSent && elapsed < config.emailVerification.resendCooldownMs) {
    const retryAfterSeconds = Math.ceil((config.emailVerification.resendCooldownMs - elapsed) / 1000);
    throw new AppError(
      `Please wait ${retryAfterSeconds} seconds before requesting another verification email.`,
      429,
      { retryAfterSeconds },
      'VERIFICATION_RATE_LIMITED'
    );
  }

  await issueVerificationToken(user);
  return { sent: true };
};

const verifyEmailToken = async (rawToken) => {
  if (!rawToken || typeof rawToken !== 'string') {
    throw new AppError('A verification token is required.', 400, null, 'INVALID_TOKEN');
  }

  const tokenHash = hashToken(rawToken.trim());
  const user = await prisma.user.findUnique({
    where: { emailVerificationTokenHash: tokenHash }
  });

  if (!user) {
    throw new AppError('This verification link is invalid.', 400, null, 'INVALID_TOKEN');
  }

  if (user.emailStatus === 'VERIFIED') {
    return { user, alreadyVerified: true };
  }

  if (user.emailVerificationExpiresAt && user.emailVerificationExpiresAt.getTime() < Date.now()) {
    throw new AppError('This verification link has expired. Please request a new email.', 400, null, 'EXPIRED_TOKEN');
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      emailStatus: 'VERIFIED',
      emailVerified: true,
      emailVerifiedAt: new Date()
    }
  });

  await sendWelcomeEmail({
    to: updated.email,
    fullName: updated.fullName
  });

  return { user: updated, alreadyVerified: false };
};

const isCustomerEmailVerified = (user) => {
  if (!user || user.role !== 'CUSTOMER') return true;
  return user.emailStatus === 'VERIFIED';
};

module.exports = {
  hashToken,
  startCustomerEmailVerification,
  resendVerificationEmail,
  verifyEmailToken,
  isCustomerEmailVerified
};

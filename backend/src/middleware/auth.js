const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');

const extractToken = (req) => {
  // 1. Check HTTP-only cookie first
  if (req.cookies && req.cookies.token) {
    return req.cookies.token;
  }
  // 2. Fall back to Authorization Bearer header
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  return null;
};

const authenticate = async (req, res, next) => {
  try {
    const token = extractToken(req);

    if (!token) {
      return next(new AppError('Authentication required. Please log in or provide a valid Bearer token.', 401, null, 'UNAUTHORIZED'));
    }

    const decoded = jwt.verify(token, config.jwtSecret);
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        branchId: true,
        branch: {
          select: { id: true, name: true, code: true, isActive: true }
        },
        emailStatus: true,
        emailVerifiedAt: true,
        isAuthorizedSignatory: true,
        signatoryTitle: true,
        preferences: true,
        profile: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true,
        tokenVersion: true
      }
    });

    if (!user) {
      return next(new AppError('The user belonging to this token no longer exists.', 401, null, 'USER_NOT_FOUND'));
    }

    if (user.status !== 'ACTIVE') {
      return next(new AppError(`Your account is ${user.status.toLowerCase()}. Please contact Eventora administration.`, 403, null, 'ACCOUNT_INACTIVE'));
    }

    if ((decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      return next(new AppError('Your session has expired. Please sign in again.', 401, null, 'SESSION_REVOKED'));
    }

    delete user.tokenVersion;
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
};

const optionalAuth = async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return next();
    }

    const decoded = jwt.verify(token, config.jwtSecret);
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        branchId: true,
        branch: {
          select: { id: true, name: true, code: true, isActive: true }
        },
        emailStatus: true,
        emailVerifiedAt: true,
        tokenVersion: true
      }
    });

    if (user && user.status === 'ACTIVE' && (decoded.tokenVersion ?? 0) === (user.tokenVersion ?? 0)) {
      delete user.tokenVersion;
      req.user = user;
    }
    next();
  } catch (err) {
    next();
  }
};

const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, null, 'UNAUTHORIZED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Role '${req.user.role}' is not authorized to access this resource.`,
          403,
          null,
          'FORBIDDEN'
        )
      );
    }

    next();
  };
};

const requireSelfOrRoles = (paramIdField = 'userId', ...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, null, 'UNAUTHORIZED'));
    }

    const targetId = req.params[paramIdField] || req.body[paramIdField];
    const isSelf = targetId && req.user.id.toString() === targetId.toString();
    const hasRole = allowedRoles.includes(req.user.role);

    if (!isSelf && !hasRole) {
      return next(
        new AppError('Access denied. You do not have permission to view or modify this record.', 403, null, 'FORBIDDEN')
      );
    }

    next();
  };
};

const requireVerifiedEmail = (req, res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401, null, 'UNAUTHORIZED'));
  }

  if (req.user.role !== 'CUSTOMER') {
    return next();
  }

  if (req.user.emailStatus === 'VERIFIED') {
    return next();
  }

  return next(
    new AppError(
      'Please verify your email address before performing this action. Check your inbox or request a new verification email.',
      403,
      null,
      'EMAIL_NOT_VERIFIED'
    )
  );
};

module.exports = {
  authenticate,
  optionalAuth,
  requireRole,
  requireSelfOrRoles,
  requireVerifiedEmail
};

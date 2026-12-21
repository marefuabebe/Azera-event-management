const rateLimit = require('express-rate-limit');
const config = require('../config/env');
const { errorResponse } = require('../utils/response');

// Skip rate limiting during automated test suites
const isTest = config.nodeEnv === 'test';

const generalLimiter = isTest || config.nodeEnv === 'development'
  ? (req, res, next) => next()
  : rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return errorResponse(res, 'Too many requests from this IP. Please try again later.', 429, null, 'RATE_LIMIT_EXCEEDED');
  }
});

const authLimiter = isTest ? (req, res, next) => next() : rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // 30 login/register attempts per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return errorResponse(res, 'Too many login attempts. Please try again after 15 minutes.', 429, null, 'AUTH_RATE_LIMIT_EXCEEDED');
  }
});

const verificationResendLimiter = isTest ? (req, res, next) => next() : rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return errorResponse(
      res,
      'Too many verification email requests. Please try again later.',
      429,
      null,
      'VERIFICATION_RATE_LIMITED'
    );
  }
});

const accountRecoveryLimiter = isTest ? (req, res, next) => next() : rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return errorResponse(
      res,
      'Too many account recovery requests. Please try again later.',
      429,
      null,
      'ACCOUNT_RECOVERY_RATE_LIMITED'
    );
  }
});

const assistantChatLimiter = isTest || config.nodeEnv === 'development'
  ? (req, res, next) => next()
  : rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) =>
    errorResponse(res, 'Too many assistant requests. Please try again later.', 429, null, 'ASSISTANT_RATE_LIMITED')
});

module.exports = {
  generalLimiter,
  authLimiter,
  verificationResendLimiter,
  accountRecoveryLimiter,
  assistantChatLimiter
};

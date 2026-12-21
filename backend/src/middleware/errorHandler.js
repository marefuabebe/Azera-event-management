const config = require('../config/env');
const logger = require('../utils/logger');
const { errorResponse } = require('../utils/response');

const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let code = err.code || 'SERVER_ERROR';
  let errors = err.errors || null;

  // Handle malformed JSON body
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    message = 'Malformed JSON in request body';
    code = 'INVALID_JSON';
  }

  // Handle Prisma Known Request Errors
  if (err.constructor && err.constructor.name === 'PrismaClientKnownRequestError') {
    switch (err.code) {
      case 'P2002': {
        statusCode = 409;
        code = 'DUPLICATE_ENTRY';
        const target = err.meta && err.meta.target ? [].concat(err.meta.target).join(', ') : 'field';
        message = `A record with this ${target} already exists.`;
        errors = [{ field: target, message: `${target} must be unique.` }];
        break;
      }
      case 'P2025': {
        statusCode = 404;
        code = 'NOT_FOUND';
        message = (err.meta && err.meta.cause) || 'Requested record was not found.';
        break;
      }
      case 'P2003': {
        statusCode = 400;
        code = 'FOREIGN_KEY_CONSTRAINT_FAILED';
        message = 'Referenced related record does not exist or cannot be modified.';
        break;
      }
      case 'P2034': {
        statusCode = 409;
        code = 'TRANSACTION_CONFLICT';
        message = 'The requested operation encountered a concurrent modification conflict. Please retry.';
        break;
      }
      default: {
        statusCode = 400;
        code = `PRISMA_${err.code}`;
        message = 'Database operation failed.';
      }
    }
  }

  // Handle Prisma Validation Errors
  if (err.constructor && err.constructor.name === 'PrismaClientValidationError') {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Invalid request data provided to database operation.';
  }

  // Handle Prisma Initialization Errors (DB Down)
  if (err.constructor && err.constructor.name === 'PrismaClientInitializationError') {
    statusCode = 503;
    code = 'DATABASE_UNAVAILABLE';
    message = 'Unable to establish database connection.';
  }

  // Handle JWT Errors
  if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    code = 'INVALID_TOKEN';
    message = 'Invalid authentication token. Please log in again.';
  }

  if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    code = 'TOKEN_EXPIRED';
    message = 'Authentication token has expired. Please log in again.';
  }

  // Log server errors
  if (statusCode >= 500) {
    logger.error(`[500 Error] ${req.method} ${req.originalUrl}: ${err.message}`, {
      stack: config.nodeEnv === 'development' ? err.stack : undefined
    });
  } else {
    logger.debug(`[${statusCode} Client Error] ${req.method} ${req.originalUrl}: ${message}`, { errors });
  }

  return errorResponse(res, message, statusCode, errors, code);
};

module.exports = errorHandler;

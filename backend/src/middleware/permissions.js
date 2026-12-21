const { hasPermission } = require('../config/permissions');
const { ROLES } = require('../config/roles');
const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');

const requirePermission = (permission) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, null, 'UNAUTHORIZED'));
    }

    if (!hasPermission(req.user.role, permission)) {
      return next(
        new AppError(
          `Access denied. Role '${req.user.role}' lacks the required permission: ${permission}.`,
          403,
          null,
          'PERMISSION_DENIED'
        )
      );
    }

    next();
  };
};

const requireBookingAccess = async (req, res, next) => {
  try {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, null, 'UNAUTHORIZED'));
    }

    const bookingId = req.params.bookingId || req.params.id || req.body.bookingId;
    if (!bookingId) {
      return next(new AppError('Booking ID is required for access verification.', 400));
    }

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId }
    });

    if (!booking) {
      return next(new AppError('Booking not found.', 404, null, 'BOOKING_NOT_FOUND'));
    }

    // Customer can only view their own booking
    if (req.user.role === ROLES.CUSTOMER && booking.customerId !== req.user.id) {
      return next(
        new AppError('Access denied: You do not have permission to view or manage another customer\'s booking.', 403, null, 'FORBIDDEN')
      );
    }

    if (req.user.role === ROLES.ADMIN_DIRECTOR) {
      req.booking = booking;
      return next();
    }

    if (req.user.role === ROLES.COORDINATOR || req.user.role === ROLES.FINANCE) {
      if (!req.user.branchId || booking.branchId !== req.user.branchId) {
        return next(new AppError('Access denied: this booking belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN'));
      }
    }

    if (req.user.role === ROLES.STAFF) {
      const task = await prisma.staffTask.findFirst({
        where: { bookingId, assignedStaffId: req.user.id },
        select: { id: true }
      });
      if (!task || !req.user.branchId || booking.branchId !== req.user.branchId) {
        return next(new AppError('Access denied: this booking is outside your assigned branch and tasks.', 403, null, 'BRANCH_FORBIDDEN'));
      }
    }

    req.booking = booking;
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = {
  requirePermission,
  requireBookingAccess
};

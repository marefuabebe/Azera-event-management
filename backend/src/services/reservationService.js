const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');

/**
 * Concurrency-safe exclusive resource reservation service.
 * Uses MySQL row-level locking (SELECT ... FOR UPDATE) inside an atomic transaction
 * to prevent double-booking race conditions between concurrent requests.
 */
const reserveExclusiveResource = async (resourceId, startTime, endTime, bookingRef, userId) => {
  const start = new Date(startTime);
  const end = new Date(endTime);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new AppError('Invalid start or end time format', 400);
  }

  if (start >= end) {
    throw new AppError('Start time must be before end time', 400);
  }

  return await prisma.$transaction(async (tx) => {
    // 1. Pessimistic row-level lock on the target resource.
    // In MySQL InnoDB, this blocks competing transactions targeting the same resource row until this tx finishes.
    const resources = await tx.$queryRaw`SELECT id, name, isExclusive FROM resources WHERE id = ${resourceId} FOR UPDATE`;

    if (!resources || resources.length === 0) {
      throw new AppError('Resource not found', 404, null, 'RESOURCE_NOT_FOUND');
    }

    const resource = resources[0];

    // 2. If the resource is exclusive, evaluate overlapping active commitments
    if (resource.isExclusive) {
      const conflicting = await tx.resourceReservation.findFirst({
        where: {
          resourceId,
          status: { in: ['PROVISIONAL', 'CONFIRMED'] },
          startTime: { lt: end },
          endTime: { gt: start }
        }
      });

      if (conflicting) {
        throw new AppError(
          `Conflict: Exclusive resource '${resource.name}' is already reserved for an overlapping time interval (${conflicting.startTime.toISOString()} to ${conflicting.endTime.toISOString()}).`,
          409,
          null,
          'RESOURCE_CONFLICT'
        );
      }
    }

    // 3. Create the reservation
    const reservation = await tx.resourceReservation.create({
      data: {
        resourceId,
        bookingRef,
        startTime: start,
        endTime: end,
        userId,
        status: 'PROVISIONAL'
      }
    });

    return reservation;
  }, {
    timeout: 10000
  });
};

module.exports = {
  reserveExclusiveResource
};

const { Prisma } = require('@prisma/client');
const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');

/**
 * Eventora Availability & Scheduling Engine (SRS v1.2)
 *
 * Enforces:
 * 1. Multi-event same-day capability (calendar dates are never blocked organization-wide).
 * 2. Fine-grained resource-level conflict checking (Partner, Staff, Inventory).
 * 3. Setup, teardown, and travel time buffers.
 * 4. Concurrency-safe atomic reservations with MySQL row locks.
 * 5. Automatic expiration of provisional reservations (AT-018).
 */
class AvailabilityService {
  /**
   * Helper to compute effective time window with buffers
   */
  static getEffectiveWindow(startTime, endTime, { setupMinutes = 0, teardownMinutes = 0, travelMinutes = 0 } = {}) {
    const start = new Date(startTime);
    const end = new Date(endTime);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new AppError('Invalid start or end time format.', 400);
    }
    if (start >= end) {
      throw new AppError('Start time must precede end time.', 400);
    }

    const totalPreBufferMs = (setupMinutes + travelMinutes) * 60 * 1000;
    const totalPostBufferMs = (teardownMinutes + travelMinutes) * 60 * 1000;

    const effectiveStart = new Date(start.getTime() - totalPreBufferMs);
    const effectiveEnd = new Date(end.getTime() + totalPostBufferMs);

    return { start, end, effectiveStart, effectiveEnd };
  }

  /**
   * Check Partner Availability for a specific service and time window.
   * Evaluates:
   * - Active partner status
   * - Daily event capacity (dailyCapacity)
   * - Simultaneous overlapping assignment capacity (simultaneousCapacity)
   * - Active assignments (TENTATIVE, CONFIRMED)
   * - Active provisional reservations (PROVISIONAL)
   */
  static async checkPartnerAvailability({
    partnerId,
    partnerServiceId = null,
    startTime,
    endTime,
    setupMinutes = 60,
    teardownMinutes = 60,
    travelMinutes = 45,
    excludeAssignmentId = null
  }) {
    const { start, end, effectiveStart, effectiveEnd } = this.getEffectiveWindow(startTime, endTime, {
      setupMinutes,
      teardownMinutes,
      travelMinutes
    });

    const partner = await prisma.partner.findUnique({
      where: { id: partnerId },
      include: {
        services: partnerServiceId ? { where: { id: partnerServiceId } } : true
      }
    });

    if (!partner) {
      throw new AppError('Partner record not found.', 404, null, 'PARTNER_NOT_FOUND');
    }

    if (!partner.isActive) {
      return {
        isAvailable: false,
        reason: `Partner '${partner.businessName}' is currently inactive.`,
        partner
      };
    }

    const selectedService = partnerServiceId
      ? partner.services.find((s) => s.id === partnerServiceId)
      : partner.services[0];

    const dailyLimit = selectedService ? selectedService.dailyCapacity : 1;
    const simultaneousLimit = selectedService ? selectedService.simultaneousCapacity : 1;

    // 1. Check daily calendar capacity for that calendar day (00:00:00 to 23:59:59 UTC/EAT)
    const dayStart = new Date(start);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(start);
    dayEnd.setUTCHours(23, 59, 59, 999);

    const sameDayAssignments = await prisma.partnerAssignment.count({
      where: {
        partnerId,
        id: excludeAssignmentId ? { not: excludeAssignmentId } : undefined,
        status: { in: ['TENTATIVE', 'CONFIRMED'] },
        startTime: { gte: dayStart, lte: dayEnd }
      }
    });

    if (sameDayAssignments >= dailyLimit) {
      return {
        isAvailable: false,
        reason: `Partner '${partner.businessName}' has reached their daily event limit (${sameDayAssignments}/${dailyLimit}) for this date.`,
        dailyLimit,
        currentDayAssignments: sameDayAssignments
      };
    }

    // 2. Check overlapping commitments within effective window (incorporating travel + setup/teardown buffers)
    const overlappingAssignments = await prisma.partnerAssignment.findMany({
      where: {
        partnerId,
        id: excludeAssignmentId ? { not: excludeAssignmentId } : undefined,
        status: { in: ['TENTATIVE', 'CONFIRMED'] },
        startTime: { lt: effectiveEnd },
        endTime: { gt: effectiveStart }
      },
      include: {
        booking: {
          select: { reference: true, locationName: true }
        }
      }
    });

    // Check active provisional reservations that have not expired
    const now = new Date();
    const overlappingReservations = await prisma.partnerReservation.findMany({
      where: {
        partnerId,
        status: { in: ['PROVISIONAL', 'CONFIRMED'] },
        startTime: { lt: effectiveEnd },
        endTime: { gt: effectiveStart },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }]
      }
    });

    const activeConcurrentCount = overlappingAssignments.length + overlappingReservations.length;

    if (activeConcurrentCount >= simultaneousLimit) {
      return {
        isAvailable: false,
        reason: `Overlapping commitment: Partner '${partner.businessName}' is already committed to ${activeConcurrentCount} simultaneous service(s) during this time window (including setup/travel buffers).`,
        simultaneousLimit,
        activeConcurrentCount,
        conflictingAssignments: overlappingAssignments.map((a) => ({
          bookingReference: a.booking.reference,
          startTime: a.startTime,
          endTime: a.endTime,
          location: a.booking.locationName
        }))
      };
    }

    return {
      isAvailable: true,
      partnerId: partner.id,
      partnerName: partner.businessName,
      dailyCapacity: dailyLimit,
      currentDayAssignments: sameDayAssignments,
      simultaneousCapacity: simultaneousLimit,
      activeConcurrentCount
    };
  }

  /**
   * Concurrency-safe atomic partner assignment.
   * Acquires row lock on Partner to prevent race condition double-bookings.
   */
  static async assignPartnerAtomic({
    bookingId,
    partnerId,
    partnerServiceId = null,
    startTime,
    endTime,
    agreedCost,
    depositRequired = 0,
    paymentDeadline = null,
    setupMinutes = 60,
    teardownMinutes = 60,
    travelMinutes = 45
  }) {
    const { start, end, effectiveStart, effectiveEnd } = this.getEffectiveWindow(startTime, endTime, {
      setupMinutes,
      teardownMinutes,
      travelMinutes
    });

    const agreedCostDec = new Prisma.Decimal(agreedCost);
    const depositDec = depositRequired ? new Prisma.Decimal(depositRequired) : null;

    return await prisma.$transaction(async (tx) => {
      // 1. Pessimistic lock on Partner row
      const partners = await tx.$queryRaw`SELECT id, businessName, isActive FROM partners WHERE id = ${partnerId} FOR UPDATE`;
      if (!partners || partners.length === 0) {
        throw new AppError('Partner not found.', 404);
      }

      const partnerRow = partners[0];
      if (!partnerRow.isActive) {
        throw new AppError(`Partner '${partnerRow.businessName}' is inactive.`, 400);
      }

      // Check partner service capacity
      let simultaneousLimit = 1;
      let dailyLimit = 1;
      if (partnerServiceId) {
        const s = await tx.partnerService.findUnique({ where: { id: partnerServiceId } });
        if (s) {
          simultaneousLimit = s.simultaneousCapacity;
          dailyLimit = s.dailyCapacity;
        }
      }

      // Check daily limit
      const dayStart = new Date(start);
      dayStart.setUTCHours(0, 0, 0, 0);
      const dayEnd = new Date(start);
      dayEnd.setUTCHours(23, 59, 59, 999);

      const dayCount = await tx.partnerAssignment.count({
        where: {
          partnerId,
          status: { in: ['TENTATIVE', 'CONFIRMED'] },
          startTime: { gte: dayStart, lte: dayEnd }
        }
      });

      if (dayCount >= dailyLimit) {
        throw new AppError(
          `Conflict: Partner '${partnerRow.businessName}' has already reached maximum daily event capacity (${dayCount}/${dailyLimit}) on this date.`,
          409,
          null,
          'DAILY_CAPACITY_EXCEEDED'
        );
      }

      // Check overlapping assignments
      const overlapping = await tx.partnerAssignment.findMany({
        where: {
          partnerId,
          status: { in: ['TENTATIVE', 'CONFIRMED'] },
          startTime: { lt: effectiveEnd },
          endTime: { gt: effectiveStart }
        }
      });

      if (overlapping.length >= simultaneousLimit) {
        throw new AppError(
          `Conflict: Partner '${partnerRow.businessName}' is already committed to an overlapping event in this time window.`,
          409,
          null,
          'RESOURCE_CONFLICT'
        );
      }

      // Create Assignment
      const assignment = await tx.partnerAssignment.create({
        data: {
          bookingId,
          partnerId,
          partnerServiceId,
          startTime: start,
          endTime: end,
          status: 'CONFIRMED',
          agreedCost: agreedCostDec,
          depositRequired: depositDec,
          paymentDeadline: paymentDeadline ? new Date(paymentDeadline) : null,
          confirmationReference: `CONF-${Date.now().toString().slice(-6)}`
        }
      });

      return assignment;
    });
  }

  /**
   * Check Staff schedule & overlapping assignments
   */
  static async checkStaffAvailability({ staffId, startTime, endTime, bufferMinutes = 60, excludeAssignmentId = null }) {
    const { start, end, effectiveStart, effectiveEnd } = this.getEffectiveWindow(startTime, endTime, {
      setupMinutes: bufferMinutes,
      teardownMinutes: bufferMinutes
    });

    const staffUser = await prisma.user.findUnique({
      where: { id: staffId }
    });

    if (!staffUser || staffUser.status !== 'ACTIVE') {
      return { isAvailable: false, reason: 'Staff member is not active or does not exist.' };
    }

    // Overlapping event assignments
    const overlappingStaffAssignments = await prisma.staffAssignment.findMany({
      where: {
        staffId,
        id: excludeAssignmentId ? { not: excludeAssignmentId } : undefined,
        status: { not: 'CANCELLED' },
        startTime: { lt: effectiveEnd },
        endTime: { gt: effectiveStart }
      },
      include: { booking: { select: { reference: true, title: true } } }
    });

    // Overlapping consultations if staff is coordinator
    const overlappingConsultations = await prisma.consultationAppointment.findMany({
      where: {
        coordinatorId: staffId,
        status: { in: ['REQUESTED', 'SCHEDULED', 'CONFIRMED'] },
        scheduledStartTime: { lt: effectiveEnd },
        scheduledEndTime: { gt: effectiveStart }
      }
    });

    const isAvailable = overlappingStaffAssignments.length === 0 && overlappingConsultations.length === 0;

    return {
      isAvailable,
      staffId: staffUser.id,
      staffName: staffUser.fullName,
      conflicts: [
        ...overlappingStaffAssignments.map((a) => ({
          type: 'EVENT_ASSIGNMENT',
          bookingRef: a.booking.reference,
          role: a.role,
          startTime: a.startTime,
          endTime: a.endTime
        })),
        ...overlappingConsultations.map((c) => ({
          type: 'CONSULTATION',
          startTime: c.scheduledStartTime,
          endTime: c.scheduledEndTime
        }))
      ]
    };
  }

  /**
   * Check Inventory Equipment Availability (Fungible quantities + time window)
   */
  static async checkInventoryAvailability({
    inventoryItemId,
    quantityNeeded,
    startTime,
    endTime,
    bufferMinutes = 120,
    excludeReservationId = null
  }) {
    const { effectiveStart, effectiveEnd } = this.getEffectiveWindow(startTime, endTime, {
      setupMinutes: bufferMinutes,
      teardownMinutes: bufferMinutes
    });

    const item = await prisma.inventoryItem.findUnique({
      where: { id: inventoryItemId }
    });

    if (!item) {
      throw new AppError('Inventory item not found.', 404);
    }

    if (item.condition === 'MAINTENANCE_REQUIRED') {
      return {
        isAvailable: false,
        reason: `Item '${item.name}' is currently in maintenance and cannot be reserved.`,
        availableQuantity: 0
      };
    }

    // Find all active reservations overlapping this effective window
    const activeReservations = await prisma.inventoryReservation.findMany({
      where: {
        inventoryItemId,
        id: excludeReservationId ? { not: excludeReservationId } : undefined,
        status: { in: ['PROVISIONAL', 'CONFIRMED'] },
        startTime: { lt: effectiveEnd },
        endTime: { gt: effectiveStart }
      }
    });

    const currentlyReserved = activeReservations.reduce((sum, r) => sum + r.quantityReserved, 0);
    const remainingAvailable = Math.max(0, item.totalQuantity - currentlyReserved);
    const isAvailable = remainingAvailable >= quantityNeeded;

    return {
      isAvailable,
      inventoryItemId: item.id,
      itemName: item.name,
      totalQuantity: item.totalQuantity,
      currentlyReserved,
      remainingAvailable,
      quantityNeeded,
      reason: isAvailable
        ? null
        : `Requested quantity (${quantityNeeded}) exceeds available stock (${remainingAvailable}) for this time interval.`
    };
  }

  /**
   * Concurrency-safe atomic inventory reservation
   */
  static async reserveInventoryAtomic({
    inventoryItemId,
    bookingId,
    quantityNeeded,
    startTime,
    endTime,
    bufferMinutes = 120
  }) {
    const { start, end, effectiveStart, effectiveEnd } = this.getEffectiveWindow(startTime, endTime, {
      setupMinutes: bufferMinutes,
      teardownMinutes: bufferMinutes
    });

    return await prisma.$transaction(async (tx) => {
      // 1. Pessimistic lock on inventory item row
      const items = await tx.$queryRaw`SELECT id, name, totalQuantity, \`condition\` FROM inventory_items WHERE id = ${inventoryItemId} FOR UPDATE`;
      if (!items || items.length === 0) {
        throw new AppError('Inventory item not found.', 404);
      }

      const item = items[0];
      if (item.condition === 'MAINTENANCE_REQUIRED') {
        throw new AppError(`Item '${item.name}' is under maintenance.`, 400);
      }

      // Check current reservations overlapping
      const active = await tx.inventoryReservation.findMany({
        where: {
          inventoryItemId,
          status: { in: ['PROVISIONAL', 'CONFIRMED'] },
          startTime: { lt: effectiveEnd },
          endTime: { gt: effectiveStart }
        }
      });

      const reservedSoFar = active.reduce((sum, r) => sum + r.quantityReserved, 0);
      const remaining = item.totalQuantity - reservedSoFar;

      if (remaining < quantityNeeded) {
        throw new AppError(
          `Inventory conflict: Only ${remaining} of '${item.name}' available; requested ${quantityNeeded}.`,
          409,
          null,
          'INSUFFICIENT_INVENTORY'
        );
      }

      const reservation = await tx.inventoryReservation.create({
        data: {
          inventoryItemId,
          bookingId,
          quantityReserved: quantityNeeded,
          startTime: start,
          endTime: end,
          status: 'PROVISIONAL'
        }
      });

      return reservation;
    });
  }

  /**
   * Automatic release / expiration of provisional reservations (AT-018)
   */
  static async releaseExpiredReservations() {
    const now = new Date();

    const [expiredPartners, expiredInventory] = await Promise.all([
      prisma.partnerReservation.updateMany({
        where: {
          status: 'PROVISIONAL',
          expiresAt: { not: null, lt: now }
        },
        data: { status: 'EXPIRED' }
      }),
      prisma.inventoryReservation.updateMany({
        where: {
          status: 'PROVISIONAL',
          createdAt: { lt: new Date(now.getTime() - 48 * 60 * 60 * 1000) } // Example 48h provisional TTL
        },
        data: { status: 'EXPIRED' }
      })
    ]);

    return {
      expiredPartnerReservations: expiredPartners.count,
      expiredInventoryReservations: expiredInventory.count
    };
  }

  /**
   * Holistic Availability & Scale Assessment for a Booking Request
   * (SRS v1.2 / Coordinator Inspection UI)
   *
   * Evaluates:
   * 1. Scale Category: Standard (<= 300) vs Large (> 300 guests)
   * 2. Venue Collision: Checks for overlapping events at the EXACT same location.
   *    (CRITICAL: Allows multi-event same-day coordination across different venues!)
   * 3. Coordinator Availability: Checks assigned coordinator's calendar/tasks.
   * 4. Partner & Inventory Readiness: Checks current allocation status.
   * 5. Returns overall assessment: AVAILABLE, CONFLICT_FOUND, NEEDS_MANUAL_REVIEW, or NOT_CHECKED.
   */
  static async assessBookingAvailability(bookingId) {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        assignedCoordinator: { select: { id: true, fullName: true, email: true } },
        items: { include: { service: true } },
        partnerAssignments: { include: { partner: true, partnerService: true } },
        inventoryReservations: { include: { inventoryItem: true } }
      }
    });

    if (!booking) {
      throw new AppError('Booking not found.', 404);
    }

    // 1. Scale Category Assessment
    const guestCount = booking.guestCount || 0;
    const isLargeScale = guestCount > 300;
    const scaleCategory = isLargeScale ? 'LARGE' : 'STANDARD';
    const scaleDescription = isLargeScale
      ? 'Large Scale (> 300 guests) — Requires senior coordinator sign-off and multi-vendor logistics buffer.'
      : 'Standard Scale (≤ 300 guests) — Single lead coordinator workflow permitted.';

    // 2. Effective Event Window
    const eventDate = new Date(booking.preferredDate);
    const dayStart = new Date(eventDate);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(eventDate);
    dayEnd.setUTCHours(23, 59, 59, 999);

    const startTime = booking.startTime || new Date(eventDate.getTime() + 9 * 3600000); // 09:00 default
    const endTime = booking.endTime || new Date(eventDate.getTime() + 18 * 3600000); // 18:00 default
    const setupStart = booking.setupStartTime || new Date(startTime.getTime() - 2 * 3600000);
    const teardownEnd = booking.teardownEndTime || new Date(endTime.getTime() + 2 * 3600000);

    // 3. Venue Collision Check (Exact Same Venue & Overlapping Time)
    let venueStatus = 'AVAILABLE';
    let venueMessage = 'Requested venue is available for the preferred date and time.';
    let conflictingVenueBookings = [];

    const normLocation = (booking.locationName || '').trim().toLowerCase();
    const isOffCatalogVenue = !normLocation || normLocation === 'to be determined' || normLocation === 'tbd';

    if (isOffCatalogVenue) {
      venueStatus = 'NEEDS_MANUAL_REVIEW';
      venueMessage = 'Venue location is unconfirmed or custom external; requires coordinator site survey.';
    } else {
      const sameDayBookings = await prisma.booking.findMany({
        where: {
          id: { not: bookingId },
          preferredDate: { gte: dayStart, lte: dayEnd },
          status: { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'QUOTATION_ACCEPTED', 'CONTRACT_PENDING'] }
        },
        select: {
          id: true,
          reference: true,
          title: true,
          locationName: true,
          startTime: true,
          endTime: true,
          setupStartTime: true,
          teardownEndTime: true
        }
      });

      // Filter by same venue (case-insensitive)
      const sameVenueBookings = sameDayBookings.filter(
        (b) => (b.locationName || '').trim().toLowerCase() === normLocation
      );

      for (const other of sameVenueBookings) {
        const otherStart = other.setupStartTime || other.startTime || dayStart;
        const otherEnd = other.teardownEndTime || other.endTime || dayEnd;

        // Check if windows overlap
        if (setupStart < otherEnd && teardownEnd > otherStart) {
          conflictingVenueBookings.push({
            reference: other.reference,
            title: other.title,
            location: other.locationName
          });
        }
      }

      if (conflictingVenueBookings.length > 0) {
        venueStatus = 'CONFLICT_FOUND';
        venueMessage = `Venue conflict: Confirmed event ${conflictingVenueBookings[0].reference} is booked at '${booking.locationName}' during overlapping hours.`;
      }
    }

    // Same-day concurrent events count across different venues
    const otherSameDayCount = await prisma.booking.count({
      where: {
        id: { not: bookingId },
        preferredDate: { gte: dayStart, lte: dayEnd },
        status: { notIn: ['CANCELLED'] }
      }
    });

    // 4. Coordinator Availability Check
    let coordinatorStatus = 'NOT_CHECKED';
    let coordinatorMessage = 'No coordinator assigned yet; manual review required.';

    if (booking.assignedCoordinatorId) {
      const staffCheck = await this.checkStaffAvailability({
        staffId: booking.assignedCoordinatorId,
        startTime,
        endTime,
        excludeAssignmentId: null
      });

      if (staffCheck.isAvailable) {
        coordinatorStatus = 'AVAILABLE';
        coordinatorMessage = `Assigned coordinator (${booking.assignedCoordinator.fullName}) has no overlapping commitments.`;
      } else {
        coordinatorStatus = 'CONFLICT_FOUND';
        coordinatorMessage = `Assigned coordinator (${booking.assignedCoordinator.fullName}) has an overlapping schedule conflict on this date.`;
      }
    } else {
      coordinatorStatus = 'NEEDS_MANUAL_REVIEW';
    }

    // 5. Partner & Resource Allocation Check
    let partnerStatus = 'NOT_CHECKED';
    let partnerMessage = 'Partner services have not yet been assigned.';

    if (booking.partnerAssignments && booking.partnerAssignments.length > 0) {
      let anyConflict = false;
      for (const assignment of booking.partnerAssignments) {
        const pCheck = await this.checkPartnerAvailability({
          partnerId: assignment.partnerId,
          partnerServiceId: assignment.partnerServiceId,
          startTime,
          endTime,
          excludeAssignmentId: assignment.id
        });
        if (!pCheck.isAvailable) {
          anyConflict = true;
          partnerMessage = pCheck.reason;
          break;
        }
      }
      if (anyConflict) {
        partnerStatus = 'CONFLICT_FOUND';
      } else {
        partnerStatus = 'AVAILABLE';
        partnerMessage = `${booking.partnerAssignments.length} partner assignment(s) verified available.`;
      }
    }

    // 6. Overall Assessment Status (Inventory module decommissioned; partner coordination governs external resources)
    const inventoryStatus = 'NOT_APPLICABLE';
    const inventoryMessage = 'Partner coordination governs external event resources.';

    let overallStatus = 'AVAILABLE';
    if (
      venueStatus === 'CONFLICT_FOUND' ||
      coordinatorStatus === 'CONFLICT_FOUND' ||
      partnerStatus === 'CONFLICT_FOUND'
    ) {
      overallStatus = 'CONFLICT_FOUND';
    } else if (venueStatus === 'NEEDS_MANUAL_REVIEW' || coordinatorStatus === 'NEEDS_MANUAL_REVIEW' || isLargeScale) {
      overallStatus = 'NEEDS_MANUAL_REVIEW';
    } else if (partnerStatus === 'NOT_CHECKED') {
      overallStatus = 'AVAILABLE';
    }

    return {
      bookingId: booking.id,
      assessmentStatus: overallStatus,
      scaleCategory,
      guestCount,
      scaleDescription,
      venueCheck: {
        status: venueStatus,
        hasCollision: conflictingVenueBookings.length > 0,
        collidingBookings: conflictingVenueBookings,
        venueName: booking.locationName,
        city: booking.city,
        address: booking.locationAddress,
        message: venueMessage,
        conflicts: conflictingVenueBookings,
        concurrentSameDayEvents: otherSameDayCount,
        multiEventPermitted: true,
        multiEventNote:
          'Eventora coordinates multiple events concurrently on the same date across different venues and partner teams.'
      },
      coordinatorCheck: {
        status: coordinatorStatus,
        coordinatorId: booking.assignedCoordinatorId,
        coordinatorName: booking.assignedCoordinator?.fullName || null,
        message: coordinatorMessage
      },
      resourceChecks: {
        partners: {
          status: partnerStatus,
          message: partnerMessage,
          assignedCount: booking.partnerAssignments?.length || 0
        },
        inventory: {
          status: inventoryStatus,
          message: inventoryMessage,
          reservationCount: booking.inventoryReservations?.length || 0
        }
      },
      evaluatedAt: new Date().toISOString()
    };
  }
}

module.exports = AvailabilityService;

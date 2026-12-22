const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');
const {
  calculateInstallmentAmounts,
  lockBookingForPayment,
  shouldIncludeSandboxPayments
} = require('./paymentInstallmentRules');
const FinanceService = require('./financeService');
const emailNotificationService = require('./emailNotificationService');
const logger = require('../utils/logger');

const INITIAL_PAYMENT_CUTOFF_DAYS = parseInt(process.env.INITIAL_PAYMENT_CUTOFF_DAYS, 10) || 7;

const PRE_CONFIRMATION_STATUSES = [
  'REQUESTED',
  'UNDER_REVIEW',
  'NEEDS_INFORMATION',
  'SERVICE_CHECK',
  'PARTNER_CONFIRMATION_PENDING',
  'QUOTATION_IN_PROGRESS',
  'QUOTATION_SENT',
  'CHANGES_REQUESTED',
  'QUOTATION_ACCEPTED',
  'CONTRACT_PENDING',
  'INITIAL_PAYMENT_PENDING'
];

const ALLOWED_TRANSITIONS = {
  REQUESTED: ['UNDER_REVIEW', 'NEEDS_INFORMATION', 'CANCELLED', 'EXPIRED'],
  UNDER_REVIEW: ['NEEDS_INFORMATION', 'SERVICE_CHECK', 'QUOTATION_IN_PROGRESS', 'CANCELLED', 'EXPIRED'],
  NEEDS_INFORMATION: ['UNDER_REVIEW', 'CANCELLED', 'EXPIRED'],
  SERVICE_CHECK: ['UNDER_REVIEW', 'PARTNER_CONFIRMATION_PENDING', 'QUOTATION_IN_PROGRESS', 'CANCELLED', 'EXPIRED'],
  PARTNER_CONFIRMATION_PENDING: ['SERVICE_CHECK', 'QUOTATION_IN_PROGRESS', 'UNDER_REVIEW', 'CANCELLED', 'EXPIRED'],
  QUOTATION_IN_PROGRESS: ['QUOTATION_SENT', 'UNDER_REVIEW', 'CANCELLED', 'EXPIRED'],
  QUOTATION_SENT: ['QUOTATION_ACCEPTED', 'CHANGES_REQUESTED', 'CANCELLED', 'EXPIRED'],
  CHANGES_REQUESTED: ['QUOTATION_IN_PROGRESS', 'CANCELLED', 'EXPIRED'],
  QUOTATION_ACCEPTED: ['CONTRACT_PENDING', 'CANCELLED', 'EXPIRED'],
  CONTRACT_PENDING: ['INITIAL_PAYMENT_PENDING', 'CANCELLED', 'EXPIRED'],
  INITIAL_PAYMENT_PENDING: ['CONFIRMED', 'CANCELLED', 'EXPIRED'],
  CONFIRMED: ['PREPARATION', 'CANCELLED'],
  PREPARATION: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'DISPUTED'],
  COMPLETED: ['DISPUTED'],
  CANCELLED: [],
  EXPIRED: [],
  DISPUTED: ['COMPLETED', 'CANCELLED']
};

/**
 * Booking Lifecycle & Workflow Integrity Service
 * Enforces the strict multi-stage confirmation gating from SRS v1.2.
 */
class BookingWorkflowService {
  static get ALLOWED_TRANSITIONS() {
    return ALLOWED_TRANSITIONS;
  }

  static get PRE_CONFIRMATION_STATUSES() {
    return PRE_CONFIRMATION_STATUSES;
  }

  static isPreConfirmationStatus(status) {
    return PRE_CONFIRMATION_STATUSES.includes(status);
  }

  static isFuneralSupportCategory(eventType) {
    return String(eventType || '').trim().toUpperCase() === 'FUNERAL_SUPPORT';
  }

  static getEATDateString(date) {
    if (!date) return null;
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
      return date.trim();
    }
    const d = new Date(date);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' });
  }

  static addDaysEAT(dateInput, deltaDays = 0) {
    const dayStr = this.getEATDateString(dateInput);
    if (!dayStr) return null;
    const [y, m, d] = dayStr.split('-').map(Number);
    const utcDt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
    const yy = utcDt.getUTCFullYear();
    const mm = String(utcDt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(utcDt.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  static resolveEventStartTimestampEAT(preferredDate, startTime = null) {
    if (!preferredDate) return null;
    if (startTime) {
      if (startTime instanceof Date) {
        return isNaN(startTime.getTime()) ? null : startTime;
      }
      const raw = String(startTime).trim();
      if (/^\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
        const dayStr = this.getEATDateString(preferredDate);
        if (!dayStr) return null;
        const normalized = raw.length === 5 ? `${raw}:00` : raw;
        const dt = new Date(`${dayStr}T${normalized}+03:00`);
        return isNaN(dt.getTime()) ? null : dt;
      }
      const parsed = new Date(raw);
      if (!isNaN(parsed.getTime())) return parsed;
    }
    return null;
  }

  static isEventDatePassedEAT(preferredDate, now = new Date()) {
    const eventDay = this.getEATDateString(preferredDate);
    const todayEAT = this.getEATDateString(now);
    if (!eventDay || !todayEAT) return false;
    return eventDay < todayEAT;
  }

  static isPastOrTodayEventDateEAT(preferredDate, now = new Date(), bookingOrOptions = null) {
    const eventDay = this.getEATDateString(preferredDate);
    const todayEAT = this.getEATDateString(now);
    if (!eventDay || !todayEAT) return false;
    if (eventDay < todayEAT) return true;
    if (eventDay > todayEAT) return false;

    // For same-day FUNERAL_SUPPORT bookings with an explicit future startTime, keep active until start time passes
    if (bookingOrOptions && this.isFuneralSupportCategory(bookingOrOptions.eventType) && bookingOrOptions.startTime) {
      const startTs = this.resolveEventStartTimestampEAT(preferredDate, bookingOrOptions.startTime);
      if (startTs && startTs.getTime() > new Date(now).getTime()) {
        return false;
      }
    }
    return true;
  }

  static assertEventDateNotPassedForUnconfirmedAction(booking, actionLabel = 'continue planning', now = new Date()) {
    if (!booking) return;
    if (['CANCELLED', 'EXPIRED'].includes(booking.status)) {
      throw new AppError(
        `Cannot ${actionLabel}: booking is already ${booking.status.toLowerCase()}.`,
        400,
        null,
        'BOOKING_CLOSED'
      );
    }
    if (
      this.isPreConfirmationStatus(booking.status) &&
      this.isPastOrTodayEventDateEAT(booking.preferredDate, now, booking)
    ) {
      throw new AppError(
        `Cannot ${actionLabel}: the requested event date (${this.getEATDateString(booking.preferredDate)}) has arrived or passed without confirmation. Unconfirmed requests automatically expire on their event date.`,
        400,
        null,
        'EVENT_DATE_PASSED'
      );
    }
  }

  static get INITIAL_PAYMENT_CUTOFF_DAYS() {
    return INITIAL_PAYMENT_CUTOFF_DAYS;
  }

  static getDaysUntilEventEAT(preferredDate, now = new Date()) {
    const eventDay = this.getEATDateString(preferredDate);
    const todayEAT = this.getEATDateString(now);
    if (!eventDay || !todayEAT) return null;
    const eventMs = new Date(`${eventDay}T00:00:00+03:00`).getTime();
    const todayMs = new Date(`${todayEAT}T00:00:00+03:00`).getTime();
    return Math.round((eventMs - todayMs) / (24 * 60 * 60 * 1000));
  }

  static getInitialPaymentDeadlineEAT(preferredDate, cutoffDays = INITIAL_PAYMENT_CUTOFF_DAYS) {
    const eventDay = this.getEATDateString(preferredDate);
    if (!eventDay) return null;
    const deadlineDayEAT = this.addDaysEAT(eventDay, -Number(cutoffDays));
    if (!deadlineDayEAT) return null;
    return {
      eventDayEAT: eventDay,
      deadlineDayEAT,
      deadlineTimestamp: new Date(`${deadlineDayEAT}T23:59:59.999+03:00`),
      cutoffDays: Number(cutoffDays)
    };
  }

  static getContractSigningDeadlineEAT(preferredDate, eventType = null, cutoffDays = INITIAL_PAYMENT_CUTOFF_DAYS) {
    const eventDay = this.getEATDateString(preferredDate);
    if (!eventDay) return null;
    if (this.isFuneralSupportCategory(eventType)) {
      return {
        isWaived: true,
        eventDayEAT: eventDay,
        deadlineDayEAT: null,
        deadlineTimestamp: null,
        cutoffDays: Number(cutoffDays)
      };
    }
    const deadlineDayEAT = this.addDaysEAT(eventDay, -Number(cutoffDays));
    return {
      isWaived: false,
      eventDayEAT: eventDay,
      deadlineDayEAT,
      deadlineTimestamp: new Date(`${deadlineDayEAT}T23:59:59.999+03:00`),
      cutoffDays: Number(cutoffDays)
    };
  }

  static hasRushPaymentApproval(booking) {
    if (!booking) return false;
    if (booking.expeditedPaymentApproved === true) return true;
    if (!Array.isArray(booking.statusHistory)) return false;
    const sorted = [...booking.statusHistory].sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    for (const entry of sorted) {
      const reason = entry?.reason || '';
      if (reason.includes('[RUSH_PAYMENT_REVOKED]') || reason.includes('[PAST DATE DECISION: NEW DATE]')) {
        return false;
      }
      if (reason.includes('[RUSH_PAYMENT_APPROVED]') || reason.includes('[EXPEDITED_PAYMENT_APPROVED]')) {
        return true;
      }
    }
    return false;
  }

  static isWithinInitialPaymentCutoffWindow(
    preferredDate,
    now = new Date(),
    cutoffDays = INITIAL_PAYMENT_CUTOFF_DAYS
  ) {
    const daysRemaining = this.getDaysUntilEventEAT(preferredDate, now);
    if (daysRemaining === null) return false;
    return daysRemaining < Number(cutoffDays);
  }

  /**
   * Canonical EAT booking date & category policy enforcement:
   * - Rejects past event dates for ALL event categories.
   * - Normal categories (anything except FUNERAL_SUPPORT): require >= 7 calendar days advance notice (7 days allowed; <=6 rejected).
   * - FUNERAL_SUPPORT only (from authoritative eventType): allows <7 days ahead (`isUrgent: true`); allows same-day ONLY when explicit startTime is in the future (EAT).
   * - Unauthorized staff cannot bypass; only ADMIN_DIRECTOR with explicit override can bypass when allowRushOverride=true.
   */
  static assertBookingDatePolicy({
    eventType = 'OTHER',
    preferredDate,
    startTime = null,
    isFullDay = false,
    userRole = 'CUSTOMER',
    allowRushOverride = false,
    minDays = INITIAL_PAYMENT_CUTOFF_DAYS,
    now = new Date()
  }) {
    const eventDayEAT = this.getEATDateString(preferredDate);
    const daysRemaining = this.getDaysUntilEventEAT(preferredDate, now);
    if (!eventDayEAT || daysRemaining === null) {
      throw new AppError('Invalid event date provided.', 400, null, 'INVALID_EVENT_DATE');
    }

    if (daysRemaining < 0) {
      throw new AppError(
        `Event date (${eventDayEAT}) is in the past (Addis Ababa time). Choose today (for urgent Funeral Support prior to start time) or a future date.`,
        400,
        null,
        'EVENT_DATE_IN_PAST'
      );
    }

    const isFuneral = this.isFuneralSupportCategory(eventType);

    if (isFuneral) {
      if (daysRemaining === 0) {
        if (isFullDay || !startTime) {
          throw new AppError(
            'Same-day Funeral Support requests require an explicit event start time (EAT) that has not yet started.',
            400,
            null,
            'SAME_DAY_START_TIME_REQUIRED'
          );
        }
        const startTs = this.resolveEventStartTimestampEAT(eventDayEAT, startTime);
        if (!startTs || startTs.getTime() <= new Date(now).getTime()) {
          throw new AppError(
            'Cannot submit a same-day Funeral Support request after the event start time has already passed (EAT).',
            400,
            null,
            'EVENT_ALREADY_STARTED'
          );
        }
      }
      return {
        isFuneralSupport: true,
        isUrgent: daysRemaining < Number(minDays),
        daysRemaining,
        eventDayEAT
      };
    }

    // Standard categories strictly require >= 7 calendar days advance notice (unless ADMIN_DIRECTOR explicitly overrides)
    const canAdminBypass = userRole === 'ADMIN_DIRECTOR' && Boolean(allowRushOverride);
    if (!canAdminBypass && daysRemaining < Number(minDays)) {
      throw new AppError(
        `Event date must be at least ${minDays} calendar days (1 week) in advance so consultation, physical contract signing, and the 50% initial payment can be completed at least 1 week before the event. Only Funeral Support qualifies for urgent short-notice requests.`,
        400,
        null,
        'BOOKING_LEAD_TIME_TOO_SHORT'
      );
    }

    return {
      isFuneralSupport: false,
      isUrgent: false,
      daysRemaining,
      eventDayEAT
    };
  }

  static assertBookingLeadTime({
    eventType = 'OTHER',
    preferredDate,
    startTime = null,
    isFullDay = false,
    userRole = 'CUSTOMER',
    allowRushOverride = false,
    minDays = INITIAL_PAYMENT_CUTOFF_DAYS,
    now = new Date()
  }) {
    return this.assertBookingDatePolicy({
      eventType,
      preferredDate,
      startTime,
      isFullDay,
      userRole,
      allowRushOverride,
      minDays,
      now
    });
  }

  static computeContractDeadlineState(contract, now = new Date(), cutoffDays = INITIAL_PAYMENT_CUTOFF_DAYS) {
    if (!contract) return null;
    const booking = contract.booking || {};
    const eventType = booking.eventType;
    const preferredDate = booking.preferredDate;
    const isFuneral = this.isFuneralSupportCategory(eventType);

    if (isFuneral) {
      return {
        isWaived: true,
        isFuneralSupport: true,
        deadlineStatus: 'WAIVED_FUNERAL',
        signingDeadlineAt: null,
        deadlineDayEAT: null,
        daysUntilEvent: preferredDate ? this.getDaysUntilEventEAT(preferredDate, now) : null,
        daysUntilDeadline: null,
        isDueToday: false,
        isOverdue: false,
        submittedOnTime: false,
        requiresExceptionApproval: false,
        exceptionApproved: false
      };
    }

    const computedInfo = preferredDate ? this.getContractSigningDeadlineEAT(preferredDate, eventType, cutoffDays) : null;
    const effectiveDeadlineTs = contract.signingDeadlineAt
      ? new Date(contract.signingDeadlineAt)
      : computedInfo?.deadlineTimestamp || null;
    const deadlineDayEAT = effectiveDeadlineTs
      ? this.getEATDateString(effectiveDeadlineTs)
      : computedInfo?.deadlineDayEAT || null;
    const daysUntilEvent = preferredDate ? this.getDaysUntilEventEAT(preferredDate, now) : null;
    const daysUntilDeadline = deadlineDayEAT ? this.getDaysUntilEventEAT(deadlineDayEAT, now) : null;

    // Determine earliest completed-scan upload timestamp (if customer/staff uploaded completed physical scan)
    const uploadTimestampCandidate =
      contract.latestPhysicalDocument?.createdAt ||
      contract.physicalDocuments?.[0]?.createdAt ||
      contract.completedScanUploadedAt ||
      null;
    const uploadTs = uploadTimestampCandidate ? new Date(uploadTimestampCandidate) : null;
    const hasCompletedScan = Boolean(uploadTs || contract.signedScanUrl || contract.status === 'AWAITING_VERIFICATION');

    const isSigned = contract.status === 'SIGNED' && Boolean(contract.isFullyExecuted);
    const exceptionApproved = Boolean(contract.lateSigningExceptionApproved);

    const submittedOnTime = Boolean(
      effectiveDeadlineTs &&
        ((isSigned && contract.executedAt && new Date(contract.executedAt).getTime() <= effectiveDeadlineTs.getTime()) ||
          (hasCompletedScan && uploadTs && !isNaN(uploadTs.getTime()) && uploadTs.getTime() <= effectiveDeadlineTs.getTime()))
    );

    if (isSigned) {
      return {
        isWaived: false,
        isFuneralSupport: false,
        deadlineStatus: exceptionApproved ? 'EXCEPTION_APPROVED' : 'COMPLETED_ON_TIME',
        signingDeadlineAt: effectiveDeadlineTs,
        deadlineDayEAT,
        daysUntilEvent,
        daysUntilDeadline,
        isDueToday: false,
        isOverdue: false,
        submittedOnTime: !exceptionApproved,
        requiresExceptionApproval: false,
        exceptionApproved
      };
    }

    // Crucial rule: If both parties signed and completed scan was uploaded BEFORE deadline,
    // do NOT mark overdue while AZRA verification finishes afterward.
    if (submittedOnTime) {
      return {
        isWaived: false,
        isFuneralSupport: false,
        deadlineStatus: 'ON_TRACK',
        signingDeadlineAt: effectiveDeadlineTs,
        deadlineDayEAT,
        daysUntilEvent,
        daysUntilDeadline,
        isDueToday: false,
        isOverdue: false,
        submittedOnTime: true,
        awaitingVerificationSubmittedOnTime: true,
        requiresExceptionApproval: false,
        exceptionApproved
      };
    }

    const nowMs = new Date(now).getTime();
    const pastDeadline = Boolean(effectiveDeadlineTs && nowMs > effectiveDeadlineTs.getTime());

    if (pastDeadline || contract.deadlineStatus === 'OVERDUE') {
      if (exceptionApproved) {
        return {
          isWaived: false,
          isFuneralSupport: false,
          deadlineStatus: 'EXCEPTION_APPROVED',
          signingDeadlineAt: effectiveDeadlineTs,
          deadlineDayEAT,
          daysUntilEvent,
          daysUntilDeadline,
          isDueToday: false,
          isOverdue: false,
          submittedOnTime: false,
          requiresExceptionApproval: false,
          exceptionApproved: true
        };
      }
      return {
        isWaived: false,
        isFuneralSupport: false,
        deadlineStatus: 'OVERDUE',
        signingDeadlineAt: effectiveDeadlineTs,
        deadlineDayEAT,
        daysUntilEvent,
        daysUntilDeadline,
        isDueToday: false,
        isOverdue: true,
        submittedOnTime: false,
        requiresExceptionApproval: true,
        exceptionApproved: false
      };
    }

    const isDueToday = Boolean(daysUntilDeadline === 0 || (daysUntilEvent !== null && daysUntilEvent === Number(cutoffDays)));
    return {
      isWaived: false,
      isFuneralSupport: false,
      deadlineStatus: isDueToday ? 'DUE_TODAY' : 'ON_TRACK',
      signingDeadlineAt: effectiveDeadlineTs,
      deadlineDayEAT,
      daysUntilEvent,
      daysUntilDeadline,
      isDueToday,
      isOverdue: false,
      submittedOnTime: false,
      requiresExceptionApproval: false,
      exceptionApproved
    };
  }

  static assertInitialPaymentCutoff({
    booking,
    paymentType = 'INITIAL_50_PERCENT',
    rushOverrideApproved = null,
    now = new Date()
  }) {
    if (!booking || paymentType !== 'INITIAL_50_PERCENT' || !booking.preferredDate) return;
    if (['CANCELLED', 'EXPIRED'].includes(booking.status)) {
      throw new AppError(
        `Cannot submit initial payment for a ${booking.status.toLowerCase()} booking.`,
        400,
        null,
        'BOOKING_CLOSED'
      );
    }
    const hasRush = rushOverrideApproved !== null ? Boolean(rushOverrideApproved) : this.hasRushPaymentApproval(booking);
    if (hasRush) return;

    if (this.isWithinInitialPaymentCutoffWindow(booking.preferredDate, now)) {
      const info = this.getInitialPaymentDeadlineEAT(booking.preferredDate);
      const isUrgentFuneral = this.isFuneralSupportCategory(booking.eventType);
      throw new AppError(
        isUrgentFuneral
          ? 'This urgent Funeral Support booking requires an authorized expedited payment exception before submitting the 50% initial payment. Please contact your coordinator or Executive Administration.'
          : `Initial 50% payment deadline (${info?.deadlineDayEAT || '7 days before event'}) has passed. Customers must complete the initial 50% deposit at least 7 calendar days (1 week) before the event date. Please contact your coordinator or Executive Administration for an exceptional payment arrangement or move the event date.`,
        400,
        null,
        'INITIAL_PAYMENT_DEADLINE_PASSED'
      );
    }
  }

  static getAllowedTransitions(currentStatus) {
    return ALLOWED_TRANSITIONS[currentStatus] || [];
  }

  /**
   * Transition booking status and record audit status history with state machine validation
   */
  static async transitionBookingStatus({ bookingId, newStatus, userId, reason, bypassValidation = false }) {
    if (newStatus === 'COMPLETED') {
      return this.completeEvent(bookingId, userId, reason);
    }

    // If transitioning to CONFIRMED, execute full confirmation prerequisite check
    if (newStatus === 'CONFIRMED' && !bypassValidation) {
      return await this.confirmBooking(bookingId);
    }

    return await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      const previousStatus = booking.status;

      if (previousStatus === newStatus) {
        return booking;
      }

      // Check transition validity
      if (!bypassValidation) {
        const allowed = ALLOWED_TRANSITIONS[previousStatus] || [];
        if (!allowed.includes(newStatus)) {
          throw new AppError(
            `Invalid status transition from '${previousStatus}' to '${newStatus}'. Permitted transitions: ${allowed.length ? allowed.join(', ') : 'None (Terminal state)'}.`,
            400,
            null,
            'INVALID_STATUS_TRANSITION'
          );
        }
      }

      // Guard execution stages against overdue or un-signed contracts / unconfirmed bookings
      if (['PREPARATION', 'IN_PROGRESS'].includes(newStatus)) {
        const activeContracts = tx.contract?.findMany
          ? await tx.contract.findMany({
              where: { bookingId, status: { notIn: ['CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'] } },
              orderBy: { version: 'desc' },
              take: 1
            })
          : [];
        const latestContract = activeContracts[0] || null;
        if (!latestContract || latestContract.status !== 'SIGNED' || !latestContract.isFullyExecuted) {
          throw new AppError(
            `Cannot enter event execution stage '${newStatus}': Physical contract must be verified and SIGNED first.`,
            400,
            null,
            'CONTRACT_NOT_SIGNED'
          );
        }
        if (latestContract.deadlineStatus === 'OVERDUE' && !latestContract.lateSigningExceptionApproved) {
          throw new AppError(
            `Cannot enter event execution stage '${newStatus}': Contract signing deadline is OVERDUE without Executive Administration approval.`,
            400,
            null,
            'CONTRACT_SIGNING_OVERDUE_EXCEPTION_REQUIRED'
          );
        }
      }

      // Rejection / Cancellation requires a reason
      if (newStatus === 'CANCELLED') {
        if (!reason || !reason.trim()) {
          throw new AppError(
            'A valid explanation/reason is strictly required to cancel or reject a booking request.',
            400,
            null,
            'REASON_REQUIRED'
          );
        }
      }

      const updated = await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: newStatus,
          statusHistory: {
            create: {
              previousStatus,
              newStatus,
              changedById: userId,
              reason: reason || `Status changed from ${previousStatus} to ${newStatus}`
            }
          }
        },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          statusHistory: { orderBy: { createdAt: 'desc' } }
        }
      });

      return updated;
    });
  }

  /**
   * Confirm a booking.
   * Gated strictly by: Accepted Quote + Signed Contract + Verified Initial 50% Payment.
   */
  static async confirmBooking(bookingId, actorRole, actorId, options = {}) {
    // 0. Authorization check: Only authorized Event Coordinators or Executive Administration can confirm
    if (actorRole && !['COORDINATOR', 'ADMIN_DIRECTOR'].includes(actorRole)) {
      throw new AppError('Unauthorized: Only authorized Event Coordinators or Executive Administration can mark a booking officially confirmed.', 403);
    }
    const confirmedBooking = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          quotations: { where: { status: 'ACCEPTED' } },
          contracts: { where: { status: 'SIGNED' } },
          payments: { where: { status: 'VERIFIED' } },
          refunds: { where: { status: 'PROCESSED' } }
        }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      if (booking.status === 'CONFIRMED') {
        return booking;
      }

      // Check 1: Service Proposal Acceptance
      const acceptedQuote = booking.quotations[0];
      if (!acceptedQuote) {
        throw new AppError('Cannot confirm booking: Requires an accepted Service Proposal.', 400, null, 'QUOTE_NOT_ACCEPTED');
      }

      // Check 2: Fully Executed Contract (and no unresolved overdue signing violation)
      const signedContract = booking.contracts[0];
      if (!signedContract) {
        throw new AppError('Cannot confirm booking: Requires an executed signed contract.', 400, null, 'CONTRACT_NOT_SIGNED');
      }
      if (signedContract.deadlineStatus === 'OVERDUE' && !signedContract.lateSigningExceptionApproved) {
        throw new AppError(
          'Cannot confirm booking: Contract signing missed the 7-day deadline and requires an Executive Administration late-signing exception.',
          400,
          null,
          'CONTRACT_SIGNING_OVERDUE_EXCEPTION_REQUIRED'
        );
      }

      // Check 3: Verified Initial 50% Payment (or authorized expedited payment arrangement for urgent Funeral Support)
      const includeSandbox = shouldIncludeSandboxPayments(booking);
      const installmentAmounts = calculateInstallmentAmounts({
        contract: signedContract,
        payments: booking.payments,
        refunds: booking.refunds,
        includeTestPayments: includeSandbox
      });

      const hasAuthorizedUrgentPaymentArrangement = Boolean(
        this.isFuneralSupportCategory(booking.eventType) &&
          booking.expeditedPaymentApproved === true &&
          booking.expeditedPaymentReason &&
          options.expeditedPaymentArrangementConfirmed === true
      );

      if (installmentAmounts.depositRemaining > 0 && !hasAuthorizedUrgentPaymentArrangement) {
        throw new AppError(
          `Cannot confirm booking: Verified ${includeSandbox ? '' : 'real '}deposit payments (${installmentAmounts.depositPaid} ETB) are less than the required initial 50% deposit (${installmentAmounts.depositRequired} ETB).${!includeSandbox ? ' Unverified or sandbox transactions cannot confirm production bookings.' : ''}`,
          400,
          null,
          'INSUFFICIENT_VERIFIED_PAYMENT'
        );
      }

      // Check 4: Manual External-Arrangement Verification
      if (options.providerVerificationConfirmed === false) {
        throw new AppError(
          'Cannot confirm booking: Required manual external-arrangement verification must be completed first.',
          400,
          null,
          'EXTERNAL_ARRANGEMENTS_UNVERIFIED'
        );
      }

      // Check 5: Required Management Approvals
      const ApprovalService = require('./approvalService');
      const pendingApprovals = await ApprovalService.list({ bookingId, status: 'PENDING' });
      if (pendingApprovals && pendingApprovals.length > 0) {
        throw new AppError(
          `Cannot confirm booking: There are ${pendingApprovals.length} pending management approval request(s) that must be resolved first.`,
          400,
          null,
          'PENDING_APPROVALS_EXIST'
        );
      }

      // Transition booking to CONFIRMED
      const updated = await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: 'CONFIRMED',
          statusHistory: {
            create: {
              previousStatus: booking.status,
              newStatus: 'CONFIRMED',
              changedById: actorId || null,
              reason: options.notes || 'All prerequisites met: Accepted Service Proposal, signed contract, verified 50% deposit, and coordinator verified real-world provider arrangements.'
            }
          }
        },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      });

      return updated;
    });

    // Dispatch Category 2 & 7: Booking Approved / Confirmed & Event Confirmed
    if (confirmedBooking && confirmedBooking.status === 'CONFIRMED') {
      emailNotificationService.sendBookingApproved({
        booking: confirmedBooking,
        customer: confirmedBooking.customer
      }).catch(() => {});

      emailNotificationService.sendEventConfirmed({
        booking: confirmedBooking,
        customer: confirmedBooking.customer,
        assignedStaff: []
      }).catch(() => {});
    }

    return confirmedBooking;
  }

  /**
   * Complete event delivery.
   * Event status becomes COMPLETED while paymentPosition remains BALANCE_OUTSTANDING
   * until the final 50% is verified.
   */
  static async completeEvent(bookingId, actorId = null, reason = null) {
    const { completedBooking, shouldNotify, remainingBalance } = await prisma.$transaction(async (tx) => {
      await lockBookingForPayment(tx, bookingId);
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          contracts: { where: { status: 'SIGNED' } },
          payments: { where: { status: 'VERIFIED' } }
        }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      const completableStatuses = ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'DISPUTED', 'COMPLETED'];
      if (!completableStatuses.includes(booking.status)) {
        throw new AppError(
          'Only confirmed bookings can be marked as event-completed.',
          409,
          null,
          'BOOKING_NOT_READY_FOR_COMPLETION'
        );
      }

      if (booking.preferredDate) {
        const eventDate = this.getEATDateString(booking.preferredDate);
        const today = this.getEATDateString(new Date());
        if (eventDate && today && eventDate > today) {
          throw new AppError(
            `This event is scheduled for ${eventDate} and cannot be completed before the event date.`,
            409,
            null,
            'EVENT_DATE_IN_FUTURE'
          );
        }
        if (eventDate === today && booking.endTime) {
          const endTime = new Date(booking.endTime);
          if (!isNaN(endTime.getTime()) && endTime.getTime() > Date.now()) {
            throw new AppError(
              'This event has not finished yet. Mark it complete after the scheduled end time.',
              409,
              null,
              'EVENT_STILL_IN_PROGRESS'
            );
          }
        }
      }

      const shouldNotify = booking.status !== 'COMPLETED' || booking.eventStatus !== 'COMPLETED';
      const updateData = {
        eventStatus: 'COMPLETED',
        status: 'COMPLETED'
      };
      if (booking.status !== 'COMPLETED') {
        updateData.statusHistory = {
          create: {
            previousStatus: booking.status,
            newStatus: 'COMPLETED',
            changedById: actorId,
            reason: reason || 'Event execution completed by authorized staff.'
          }
        };
      }

      await tx.booking.update({
        where: { id: bookingId },
        data: updateData
      });

      // Recalculate payment position (sets BALANCE_OUTSTANDING if remaining balance unpaid)
      const financials = await FinanceService.recalculateBookingPaymentPosition(tx, bookingId);
      if (!financials) {
        throw new AppError('Could not recalculate booking balance after completion.', 500, null, 'BALANCE_RECALCULATION_FAILED');
      }
      const remainingBalance = Math.max(0, financials.contractTotal.sub(financials.netPaid).toNumber());
      if (shouldNotify) {
        await tx.notification.create({
          data: {
            recipientId: booking.customerId,
            title: `Event completed: ${booking.reference}`,
            message: remainingBalance > 0
              ? `Event execution for ${booking.title} is complete. ETB ${remainingBalance.toLocaleString()} remains due. Pay through the payments portal.`
              : booking.contracts.length > 0
                ? `Event execution for ${booking.title} is complete. Your contract balance is settled.`
                : `Event execution for ${booking.title} is complete. No signed contract balance is recorded.`,
            type: 'BOOKING_UPDATE',
            link: remainingBalance > 0 ? '/portal/payments' : '/portal/bookings'
          }
        });
      }

      // Return fresh booking with updated paymentPosition and relations
      return {
        completedBooking: await tx.booking.findUnique({
          where: { id: bookingId },
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
            statusHistory: { orderBy: { createdAt: 'desc' } }
          }
        }),
        shouldNotify,
        remainingBalance
      };
    });

    // Dispatch Category 7 & 9: Event Completed & Review Request to Customer
    if (completedBooking && shouldNotify) {
      emailNotificationService.sendEventCompleted(
        null,
        completedBooking,
        completedBooking.customer,
        completedBooking.assignedCoordinator
      ).catch((error) => {
        logger.error('Failed to send event-completion email.', { bookingId, error: error.message });
      });

      if (remainingBalance > 0) {
        emailNotificationService.sendEventCompletionBalanceDue(
          completedBooking,
          completedBooking.customer,
          remainingBalance
        ).catch((error) => {
          logger.error('Failed to send completion balance email.', { bookingId, error: error.message });
        });
      }

      emailNotificationService.sendReviewRequest(
        completedBooking,
        completedBooking.customer
      ).catch((error) => {
        logger.error('Failed to send event review request.', { bookingId, error: error.message });
      });
    }

    return completedBooking;
  }
}

module.exports = BookingWorkflowService;

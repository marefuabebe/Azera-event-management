const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');
const logger = require('../utils/logger');
const BookingWorkflowService = require('./bookingWorkflowService');
const emailNotificationService = require('./emailNotificationService');

const DEFAULT_GRACE_HOURS = Number.isFinite(parseInt(process.env.BOOKING_EXPIRY_GRACE_HOURS, 10))
  ? parseInt(process.env.BOOKING_EXPIRY_GRACE_HOURS, 10)
  : 0;

/**
 * Booking Expiry & Past-Due Pre-Confirmation Cleanup Service
 *
 * Ensures unconfirmed booking requests whose requested event date arrives or passes
 * (zero manual workflow by default: graceHours = 0) do not remain stuck in review:
 * 1. Transitions pre-confirmation booking to EXPIRED with audit history.
 * 2. Closes any remaining unfinalized consultations.
 * 3. Releases any tentative/provisional resource or inventory holds.
 * 4. Sends both an in-app notification and an expiration email to the customer.
 */
class BookingExpiryScheduler {
  static timer = null;
  static activeExpiryPromises = new Map();

  static getExpiryCutoffDate(preferredDate, graceHours = DEFAULT_GRACE_HOURS) {
    const eventDayEAT = BookingWorkflowService.getEATDateString(preferredDate);
    if (!eventDayEAT) return null;
    if (Number(graceHours) <= 0) {
      return new Date(`${eventDayEAT}T00:00:00.000+03:00`);
    }
    const endOfEventDayEAT = new Date(`${eventDayEAT}T23:59:59.999+03:00`);
    return new Date(endOfEventDayEAT.getTime() + Number(graceHours) * 60 * 60 * 1000);
  }

  static isPastGracePeriod(preferredDateOrBooking, now = new Date(), graceHours = DEFAULT_GRACE_HOURS) {
    const isObj =
      preferredDateOrBooking &&
      typeof preferredDateOrBooking === 'object' &&
      !(preferredDateOrBooking instanceof Date);
    const preferredDate = isObj ? preferredDateOrBooking.preferredDate : preferredDateOrBooking;
    const bookingMeta = isObj ? preferredDateOrBooking : null;

    if (Number(graceHours) <= 0) {
      return BookingWorkflowService.isPastOrTodayEventDateEAT(preferredDate, now, bookingMeta);
    }
    const cutoff = this.getExpiryCutoffDate(preferredDate, graceHours);
    if (!cutoff) return false;
    return new Date(now).getTime() >= cutoff.getTime();
  }

  /**
   * Expires a single pre-confirmation booking, closes open consultations, releases holds, and emails the user.
   */
  static async expireBooking({
    bookingId,
    actorId = null,
    reason = null,
    triggeredBy = 'SYSTEM'
  }) {
    if (this.activeExpiryPromises.has(bookingId)) {
      return this.activeExpiryPromises.get(bookingId);
    }

    const expiryPromise = this._executeExpireBooking({
      bookingId,
      actorId,
      reason,
      triggeredBy
    }).finally(() => {
      this.activeExpiryPromises.delete(bookingId);
    });

    this.activeExpiryPromises.set(bookingId, expiryPromise);
    return expiryPromise;
  }

  static async _executeExpireBooking({
    bookingId,
    actorId = null,
    reason = null,
    triggeredBy = 'SYSTEM'
  }) {
    const expiryReason =
      (reason && reason.trim()) ||
      'Requested event date passed without consultation completion and booking confirmation.';

    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          consultations: {
            where: {
              status: { in: ['REQUESTED', 'SCHEDULED', 'CONFIRMED', 'RESCHEDULE_REQUESTED'] }
            }
          }
        }
      });

      if (!booking) {
        throw new AppError('Booking request not found.', 404);
      }

      if (booking.status === 'EXPIRED') {
        return { alreadyExpired: true, booking, closedConsultationIds: [] };
      }

      if (!BookingWorkflowService.isPreConfirmationStatus(booking.status)) {
        throw new AppError(
          `Cannot expire booking in status '${booking.status}'. Only pre-confirmation bookings can be expired.`,
          400,
          null,
          'INVALID_STATUS_TRANSITION'
        );
      }

      // Atomic conditional claim so concurrent readers/schedulers cannot double-expire or duplicate audit entries
      if (typeof tx.booking?.updateMany === 'function') {
        const claim = await tx.booking.updateMany({
          where: {
            id: bookingId,
            status: { in: BookingWorkflowService.PRE_CONFIRMATION_STATUSES }
          },
          data: { status: 'EXPIRED' }
        });
        if (!claim || claim.count === 0) {
          return {
            alreadyExpired: true,
            booking: { ...booking, status: 'EXPIRED' },
            closedConsultationIds: []
          };
        }
      }

      const statusHistoryActorId =
        triggeredBy === 'SYSTEM' && !actorId
          ? null
          : actorId || booking.assignedCoordinatorId || booking.customerId;
      const noteAuthorId = actorId || booking.assignedCoordinatorId || booking.customerId;

      const updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: 'EXPIRED',
          statusHistory: {
            create: {
              previousStatus: booking.status,
              newStatus: 'EXPIRED',
              changedById: statusHistoryActorId,
              reason: expiryReason
            }
          }
        },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      });

      const closedConsultationIds = [];
      for (const apt of booking.consultations || []) {
        await tx.consultationAppointment.update({
          where: { id: apt.id },
          data: {
            status: 'CANCELLED',
            outcome: 'CANCELLED',
            customerVisibleNotes: expiryReason
          }
        });

        await tx.consultationNote.create({
          data: {
            consultationId: apt.id,
            authorId: noteAuthorId,
            content: `[EXPIRED] Closed automatically/operationally because requested event date passed without confirmation. Reason: ${expiryReason}`,
            isInternalOnly: false
          }
        });

        closedConsultationIds.push(apt.id);
      }

      // Release provisional/requested holds if tables/methods are active
      if (typeof tx.partnerReservation?.updateMany === 'function') {
        await tx.partnerReservation.updateMany({
          where: { bookingId, status: { in: ['REQUESTED', 'PROVISIONAL'] } },
          data: { status: 'EXPIRED' }
        });
      }
      if (typeof tx.inventoryReservation?.updateMany === 'function') {
        await tx.inventoryReservation.updateMany({
          where: { bookingId, status: { in: ['REQUESTED', 'PROVISIONAL'] } },
          data: { status: 'EXPIRED' }
        });
      }
      if (typeof tx.resourceReservation?.updateMany === 'function' && booking.reference) {
        await tx.resourceReservation.updateMany({
          where: { bookingRef: booking.reference, status: { in: ['REQUESTED', 'PROVISIONAL'] } },
          data: { status: 'EXPIRED' }
        });
      }

      await this._cascadeBookingExpiryToQuotesAndContracts(tx, bookingId, {
        actorId: noteAuthorId,
        reason: expiryReason
      });

      const eventDateEAT = booking.preferredDate
        ? new Date(booking.preferredDate).toLocaleDateString('en-US', {
            timeZone: 'Africa/Addis_Ababa',
            dateStyle: 'medium'
          })
        : 'N/A';

      await tx.notification.create({
        data: {
          recipientId: booking.customerId,
          title: 'Booking Request Expired',
          message: `Your unconfirmed booking request "${booking.title}" (${booking.reference}) for ${eventDateEAT} has expired because the event date passed without confirmation. Submit a new booking request if you wish to choose a future date.`,
          type: 'BOOKING',
          link: '/portal/bookings'
        }
      });

      return {
        alreadyExpired: false,
        booking: updatedBooking,
        customer: booking.customer,
        coordinator: booking.assignedCoordinator,
        closedConsultationIds
      };
    });

    if (result.alreadyExpired) {
      return result;
    }

    // Dispatch expiration email notification to the customer (and coordinator)
    await emailNotificationService
      .sendBookingExpired({
        booking: result.booking,
        customer: result.customer || result.booking?.customer,
        coordinator: result.coordinator || result.booking?.assignedCoordinator,
        reason: expiryReason,
        triggeredBy
      })
      .catch((err) => {
        logger.error('Failed to send booking expiration email', {
          bookingId,
          error: err.message
        });
      });

    return result;
  }

  /**
   * Notifies assigned coordinators (or active coordinators if unassigned) whenever
   * an unconfirmed booking's preferredDate is today or already past without confirmation.
   */
  static async notifyCoordinatorsPastDueActionRequired({ now = new Date() } = {}) {
    const currentTime = new Date(now);
    const todayEAT = BookingWorkflowService.getEATDateString(currentTime);
    if (!todayEAT) return { notifiedCount: 0 };
    const endOfTodayEAT = new Date(`${todayEAT}T23:59:59.999+03:00`);

    const dueBookings = await prisma.booking.findMany({
      where: {
        status: { in: BookingWorkflowService.PRE_CONFIRMATION_STATUSES },
        preferredDate: { lte: endOfTodayEAT }
      },
      include: {
        customer: { select: { id: true, fullName: true, phone: true, email: true } },
        assignedCoordinator: { select: { id: true, fullName: true, email: true } }
      }
    });

    if (!dueBookings || dueBookings.length === 0) {
      return { notifiedCount: 0 };
    }

    let activeCoordinators = null;
    let notifiedCount = 0;

    for (const b of dueBookings) {
      if (!BookingWorkflowService.isPastOrTodayEventDateEAT(b.preferredDate, currentTime)) {
        continue;
      }

      let recipientIds = [];
      if (b.assignedCoordinatorId) {
        recipientIds = [b.assignedCoordinatorId];
      } else {
        if (!activeCoordinators && typeof prisma.user?.findMany === 'function') {
          activeCoordinators = await prisma.user.findMany({
            where: { role: 'COORDINATOR', status: 'ACTIVE' },
            select: { id: true }
          });
        }
        recipientIds = (activeCoordinators || []).map((c) => c.id);
      }

      const eventDateEAT = b.preferredDate
        ? new Date(b.preferredDate).toLocaleDateString('en-US', {
            timeZone: 'Africa/Addis_Ababa',
            dateStyle: 'medium'
          })
        : todayEAT;

      for (const recipientId of recipientIds) {
        if (typeof prisma.notification?.findFirst === 'function') {
          const alreadySent = await prisma.notification.findFirst({
            where: {
              recipientId,
              type: 'BOOKING_PAST_DATE_ACTION',
              message: { contains: b.id }
            }
          });
          if (alreadySent) continue;
        }

        if (typeof prisma.notification?.create === 'function') {
          await prisma.notification.create({
            data: {
              recipientId,
              title: 'Past Event Date – Action Required',
              message: `Unconfirmed booking "${b.title}" (${b.reference}) has event date ${eventDateEAT} without completed consultation, service proposal, contract, or payment. Contact ${b.customer?.fullName || 'customer'} to choose a new date or withdraw the request. [Ref:${b.id}]`,
              type: 'BOOKING_PAST_DATE_ACTION',
              link: `/company/bookings?bookingId=${b.id}`
            }
          });
          notifiedCount++;
        }
      }
    }

    return { notifiedCount };
  }

  /**
   * Checks bookings awaiting 50% initial payment against the 7-day-before-event cutoff:
   * - Exactly 7 days remaining: sends a customer payment reminder notification.
   * - Fewer than 7 days remaining (< 7 days) without verified/submitted payment or rush approval:
   *   alerts both the Coordinator (Action Required) and the Customer.
   */
  static async notifyInitialPaymentCutoff({ now = new Date() } = {}) {
    const currentTime = new Date(now);
    const todayEAT = BookingWorkflowService.getEATDateString(currentTime);
    if (!todayEAT) return { reminderCount: 0, cutoffAlertsSent: 0 };

    const eightDaysAhead = new Date(`${todayEAT}T23:59:59.999+03:00`);
    eightDaysAhead.setUTCDate(eightDaysAhead.getUTCDate() + BookingWorkflowService.INITIAL_PAYMENT_CUTOFF_DAYS + 1);

    const bookings = await prisma.booking.findMany({
      where: {
        status: { in: ['QUOTATION_ACCEPTED', 'CONTRACT_PENDING', 'INITIAL_PAYMENT_PENDING'] },
        preferredDate: { lte: eightDaysAhead }
      },
      include: {
        customer: { select: { id: true, fullName: true, email: true } },
        assignedCoordinator: { select: { id: true, fullName: true, email: true } },
        statusHistory: { orderBy: { createdAt: 'desc' }, take: 20 },
        payments: {
          where: { paymentType: 'INITIAL_50_PERCENT', status: { in: ['SUBMITTED', 'VERIFIED'] } },
          select: { id: true, status: true }
        }
      }
    });

    let reminderCount = 0;
    let cutoffAlertsSent = 0;

    for (const b of bookings || []) {
      const hasInitialSubmittedOrVerified = Array.isArray(b.payments) && b.payments.length > 0;
      if (hasInitialSubmittedOrVerified) continue;
      if (BookingWorkflowService.hasRushPaymentApproval(b)) continue;

      const daysLeft = BookingWorkflowService.getDaysUntilEventEAT(b.preferredDate, currentTime);
      if (daysLeft === null || daysLeft < 0) continue;

      const deadlineInfo = BookingWorkflowService.getInitialPaymentDeadlineEAT(b.preferredDate);

      if (daysLeft === BookingWorkflowService.INITIAL_PAYMENT_CUTOFF_DAYS) {
        if (typeof prisma.notification?.findFirst === 'function') {
          const sent = await prisma.notification.findFirst({
            where: {
              recipientId: b.customerId,
              type: 'INITIAL_PAYMENT_DEADLINE_REMINDER',
              message: { contains: b.id }
            }
          });
          if (sent) continue;
        }

        if (typeof prisma.notification?.create === 'function') {
          await prisma.notification.create({
            data: {
              recipientId: b.customerId,
              title: 'Initial 50% Payment Due Today (1 Week Before Event)',
              message: `Your initial 50% booking deposit for "${b.title}" (${b.reference}) is due by ${deadlineInfo?.deadlineDayEAT} (7 days before your event date) to lock in preparations. [Ref:${b.id}]`,
              type: 'INITIAL_PAYMENT_DEADLINE_REMINDER',
              link: `/portal/payments?bookingId=${b.id}`
            }
          });
          reminderCount++;
        }
      } else if (daysLeft < BookingWorkflowService.INITIAL_PAYMENT_CUTOFF_DAYS) {
        if (typeof prisma.notification?.findFirst === 'function') {
          const sentCustomer = await prisma.notification.findFirst({
            where: {
              recipientId: b.customerId,
              type: 'INITIAL_PAYMENT_CUTOFF_PASSED',
              message: { contains: b.id }
            }
          });
          if (!sentCustomer && typeof prisma.notification?.create === 'function') {
            await prisma.notification.create({
              data: {
                recipientId: b.customerId,
                title: 'Initial 50% Payment Deadline Passed',
                message: `The 7-day payment cutoff (${deadlineInfo?.deadlineDayEAT}) for "${b.title}" (${b.reference}) has passed without deposit verification. Please contact your coordinator to request rush approval or select a new event date. [Ref:${b.id}]`,
                type: 'INITIAL_PAYMENT_CUTOFF_PASSED',
                link: `/portal/payments?bookingId=${b.id}`
              }
            });
            cutoffAlertsSent++;
          }
        }

        if (b.assignedCoordinatorId && typeof prisma.notification?.findFirst === 'function') {
          const sentCoord = await prisma.notification.findFirst({
            where: {
              recipientId: b.assignedCoordinatorId,
              type: 'INITIAL_PAYMENT_CUTOFF_COORDINATOR',
              message: { contains: b.id }
            }
          });
          if (!sentCoord && typeof prisma.notification?.create === 'function') {
            await prisma.notification.create({
              data: {
                recipientId: b.assignedCoordinatorId,
                title: '7-Day Initial Payment Cutoff Passed – Action Required',
                message: `Booking "${b.title}" (${b.reference}) is within ${daysLeft} day(s) of the event without verified 50% initial deposit. Contact ${b.customer?.fullName || 'customer'} to choose a new date, approve a rush payment exception, or withdraw. [Ref:${b.id}]`,
                type: 'INITIAL_PAYMENT_CUTOFF_COORDINATOR',
                link: `/company/bookings?bookingId=${b.id}`
              }
            });
            cutoffAlertsSent++;
          }
        }
      }
    }

    return { reminderCount, cutoffAlertsSent };
  }

  static async _cascadeBookingExpiryToQuotesAndContracts(
    db,
    bookingId,
    { actorId = null, reason = '' } = {}
  ) {
    if (!bookingId || !db) return;
    const expirySummary =
      (reason && reason.trim()) ||
      'Automatically closed because the associated booking event date passed without confirmation or signed contract.';

    if (typeof db.quotation?.updateMany === 'function') {
      await db.quotation
        .updateMany({
          where: {
            bookingId,
            status: { in: ['DRAFT', 'SENT', 'CHANGE_REQUESTED', 'ACCEPTED'] }
          },
          data: { status: 'EXPIRED' }
        })
        .catch(() => {});
    }

    if (typeof db.contract?.findMany === 'function' && typeof db.contract?.updateMany === 'function') {
      const unexecutedContracts = await db.contract
        .findMany({
          where: {
            bookingId,
            isFullyExecuted: false,
            status: { notIn: ['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'] }
          },
          select: { id: true, status: true }
        })
        .catch(() => []);

      if (Array.isArray(unexecutedContracts) && unexecutedContracts.length > 0) {
        const ids = unexecutedContracts.map((c) => c.id);
        await db.contract
          .updateMany({
            where: { id: { in: ids }, isFullyExecuted: false },
            data: { status: 'VOIDED' }
          })
          .catch(() => {});

        if (typeof db.contractAuditLog?.create === 'function') {
          for (const uc of unexecutedContracts) {
            await db.contractAuditLog
              .create({
                data: {
                  contractId: uc.id,
                  previousStatus: uc.status,
                  newStatus: 'VOIDED',
                  actorId: actorId || null,
                  action: 'CONTRACT_VOIDED_BOOKING_EXPIRED',
                  notes: expirySummary
                }
              })
              .catch(() => {});
          }
        }
      }
    }
  }

  /**
   * Reconciles already-EXPIRED bookings that still have dangling open proposals or unexecuted contracts.
   */
  static async syncExpiredBookingsArtifacts({ bookingIds = null } = {}) {
    if (
      typeof prisma.quotation?.updateMany !== 'function' &&
      typeof prisma.contract?.updateMany !== 'function'
    ) {
      return;
    }

    let targetIds = Array.isArray(bookingIds) ? [...new Set(bookingIds.filter(Boolean))] : null;
    if (!targetIds && typeof prisma.booking?.findMany === 'function') {
      const expiredWithDangling = await prisma.booking
        .findMany({
          where: {
            status: 'EXPIRED',
            OR: [
              { quotations: { some: { status: { in: ['DRAFT', 'SENT', 'CHANGE_REQUESTED', 'ACCEPTED'] } } } },
              {
                contracts: {
                  some: {
                    isFullyExecuted: false,
                    status: { notIn: ['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'] }
                  }
                }
              }
            ]
          },
          select: { id: true }
        })
        .catch(() => []);
      targetIds = (expiredWithDangling || []).map((b) => b.id);
    }

    for (const bId of targetIds || []) {
      await this._cascadeBookingExpiryToQuotesAndContracts(prisma, bId);
    }
  }

  /**
   * Synchronously (lazily) auto-expires any overdue unconfirmed booking records
   * in a provided list or single record so API reads reflect real-time EXPIRED status immediately.
   */
  static async expireDueUnconfirmedBookingsForRecords(records, { now = new Date(), graceHours = DEFAULT_GRACE_HOURS } = {}) {
    const list = Array.isArray(records) ? records : records ? [records] : [];
    const expiredIds = new Set();
    const alreadyExpiredIds = [];
    const currentTime = new Date(now);

    for (const b of list) {
      if (!b || !b.id) continue;
      if (b.status === 'EXPIRED') {
        alreadyExpiredIds.push(b.id);
        continue;
      }
      if (!BookingWorkflowService.isPreConfirmationStatus(b.status)) continue;
      if (!b.preferredDate || !this.isPastGracePeriod(b.preferredDate, currentTime, graceHours)) continue;

      try {
        await this.expireBooking({
          bookingId: b.id,
          triggeredBy: 'SYSTEM',
          reason: 'Automatically expired on the event date because consultation and booking confirmation were not completed.'
        });
        b.status = 'EXPIRED';
        expiredIds.add(b.id);
      } catch (err) {
        logger.error('Real-time auto-expiry check failed for booking', {
          bookingId: b.id,
          error: err.message
        });
      }
    }

    if (alreadyExpiredIds.length > 0) {
      await this.syncExpiredBookingsArtifacts({ bookingIds: alreadyExpiredIds }).catch(() => {});
    }

    return expiredIds;
  }

  static async checkOverdueContractDeadlines({ now = new Date() } = {}) {
    if (typeof prisma.contract?.findMany !== 'function') {
      return { checkedCount: 0, dueTodayNotifiedCount: 0, overdueMarkedCount: 0 };
    }

    const currentTime = new Date(now);
    const openContracts = await prisma.contract.findMany({
      where: {
        status: {
          notIn: ['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED']
        },
        booking: {
          status: { notIn: ['CANCELLED', 'EXPIRED', 'COMPLETED'] }
        }
      },
      include: {
        booking: {
          include: {
            customer: { select: { id: true, fullName: true, email: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true } }
          }
        }
      }
    });

    if (!openContracts || openContracts.length === 0) {
      return { checkedCount: 0, dueTodayNotifiedCount: 0, overdueMarkedCount: 0 };
    }

    const contractIds = openContracts.map((c) => c.id);
    const scanDocs =
      typeof prisma.documentMetadata?.findMany === 'function'
        ? await prisma.documentMetadata.findMany({
            where: { entity: 'ContractPhysicalScan', entityId: { in: contractIds } },
            orderBy: { createdAt: 'desc' }
          })
        : [];
    const latestDocByContract = new Map();
    for (const d of scanDocs || []) {
      if (!latestDocByContract.has(d.entityId)) {
        latestDocByContract.set(d.entityId, d);
      }
    }

    let dueTodayNotifiedCount = 0;
    let overdueMarkedCount = 0;

    for (const c of openContracts) {
      const latestDoc = latestDocByContract.get(c.id) || null;
      const state = BookingWorkflowService.computeContractDeadlineState(
        { ...c, latestPhysicalDocument: latestDoc },
        currentTime
      );
      if (!state || state.isWaived || !state.signingDeadlineAt) continue;

      if (state.isOverdue) {
        const needsDbUpdate = c.deadlineStatus !== 'OVERDUE' || !c.overdueMarkedAt || !c.overdueNotifiedAt;
        if (needsDbUpdate && typeof prisma.contract?.update === 'function') {
          await prisma.contract.update({
            where: { id: c.id },
            data: {
              signingDeadlineAt: c.signingDeadlineAt || state.signingDeadlineAt,
              deadlineStatus: 'OVERDUE',
              overdueMarkedAt: c.overdueMarkedAt || currentTime,
              overdueNotifiedAt: c.overdueNotifiedAt || currentTime
            }
          });
        }

        if (!c.overdueNotifiedAt) {
          overdueMarkedCount += 1;
          if (typeof prisma.contractAuditLog?.create === 'function') {
            await prisma.contractAuditLog.create({
              data: {
                contractId: c.id,
                previousStatus: c.status,
                newStatus: c.status,
                actorId: c.booking?.assignedCoordinatorId || c.booking?.customerId || null,
                action: 'CONTRACT_DEADLINE_OVERDUE',
                notes: `7-day physical contract signing deadline (${state.deadlineDayEAT} EAT) passed without completed dual-signed scan. Marked OVERDUE; booking kept unconfirmed pending Executive Administration exception.`
              }
            }).catch(() => {});
          }

          if (typeof prisma.notification?.create === 'function') {
            if (c.booking?.customerId) {
              await prisma.notification.create({
                data: {
                  recipientId: c.booking.customerId,
                  title: 'Contract Signing Deadline Passed (OVERDUE)',
                  message: `The 7-day physical contract signing deadline (${state.deadlineDayEAT} EAT) for "${c.booking.title}" (${c.booking.reference}) has passed. An Executive Administration late-signing exception is required before confirmation.`,
                  type: 'CONTRACT_SIGNING_OVERDUE',
                  link: '/portal/contracts'
                }
              }).catch(() => {});
            }
            if (c.booking?.assignedCoordinatorId) {
              await prisma.notification.create({
                data: {
                  recipientId: c.booking.assignedCoordinatorId,
                  title: 'OVERDUE Contract Signing Deadline',
                  message: `Contract ${c.contractCode || c.booking.reference} missed its 7-day signing deadline (${state.deadlineDayEAT}). Booking remains unconfirmed; follow up with customer or escalate to Executive Administration.`,
                  type: 'CONTRACT_SIGNING_OVERDUE_COORDINATOR',
                  link: `/company/contracts?bookingId=${c.bookingId}`
                }
              }).catch(() => {});
            }
          }

          if (typeof emailNotificationService.sendContractDeadlineOverdue === 'function') {
            await emailNotificationService
              .sendContractDeadlineOverdue({
                contract: c,
                booking: c.booking,
                customer: c.booking?.customer,
                coordinator: c.booking?.assignedCoordinator,
                deadlineDayEAT: state.deadlineDayEAT
              })
              .catch(() => {});
          }
        }
      } else if (state.isDueToday && c.deadlineStatus !== 'DUE_TODAY') {
        if (typeof prisma.contract?.update === 'function') {
          await prisma.contract.update({
            where: { id: c.id },
            data: {
              signingDeadlineAt: c.signingDeadlineAt || state.signingDeadlineAt,
              deadlineStatus: 'DUE_TODAY'
            }
          });
        }
        dueTodayNotifiedCount += 1;

        if (typeof prisma.notification?.create === 'function') {
          if (c.booking?.customerId) {
            await prisma.notification.create({
              data: {
                recipientId: c.booking.customerId,
                title: 'Contract Signing Due Today (7 Days to Event)',
                message: `Physical handwritten signing and upload for "${c.booking.title}" (${c.booking.reference}) are due today (${state.deadlineDayEAT} EAT).`,
                type: 'CONTRACT_DEADLINE_DUE_TODAY',
                link: '/portal/contracts'
              }
            }).catch(() => {});
          }
          if (c.booking?.assignedCoordinatorId) {
            await prisma.notification.create({
              data: {
                recipientId: c.booking.assignedCoordinatorId,
                title: 'Contract Signing Due Today',
                message: `Contract ${c.contractCode || c.booking.reference} reaches its 7-day signing deadline today (${state.deadlineDayEAT}). Prioritize AZRA signing, dispatch, and customer follow-up.`,
                type: 'CONTRACT_DEADLINE_DUE_TODAY',
                link: `/company/contracts?bookingId=${c.bookingId}`
              }
            }).catch(() => {});
          }
        }

        if (typeof emailNotificationService.sendContractDeadlineDueToday === 'function') {
          await emailNotificationService
            .sendContractDeadlineDueToday({
              contract: c,
              booking: c.booking,
              customer: c.booking?.customer,
              coordinator: c.booking?.assignedCoordinator,
              deadlineDayEAT: state.deadlineDayEAT
            })
            .catch(() => {});
        }
      } else if (state.submittedOnTime && c.deadlineStatus === 'OVERDUE') {
        if (typeof prisma.contract?.update === 'function') {
          await prisma.contract.update({
            where: { id: c.id },
            data: {
              deadlineStatus: 'ON_TRACK',
              overdueMarkedAt: null
            }
          });
        }
      }
    }

    return { checkedCount: openContracts.length, dueTodayNotifiedCount, overdueMarkedCount };
  }

  /**
   * Scans for unconfirmed bookings on/past preferredDate (+ optional graceHours) and auto-expires them with email notification.
   */
  static async processExpiredBookings({ now = new Date(), graceHours = DEFAULT_GRACE_HOURS } = {}) {
    const currentTime = new Date(now);

    let paymentCutoffAlertsSent = 0;
    try {
      const cutoffSummary = await this.notifyInitialPaymentCutoff({ now: currentTime });
      paymentCutoffAlertsSent = (cutoffSummary.reminderCount || 0) + (cutoffSummary.cutoffAlertsSent || 0);
    } catch (err) {
      logger.error('BookingExpiryScheduler payment cutoff check failed', {
        error: err.message
      });
    }

    const todayEAT = BookingWorkflowService.getEATDateString(currentTime);
    const upperBoundCutoff = Number(graceHours) <= 0 && todayEAT
      ? new Date(`${todayEAT}T23:59:59.999+03:00`)
      : new Date(currentTime.getTime() - Math.max(0, Number(graceHours) - 24) * 60 * 60 * 1000);

    const candidates = await prisma.booking.findMany({
      where: {
        status: { in: BookingWorkflowService.PRE_CONFIRMATION_STATUSES },
        preferredDate: Number(graceHours) <= 0 ? { lte: upperBoundCutoff } : { lt: upperBoundCutoff }
      },
      select: {
        id: true,
        reference: true,
        eventType: true,
        preferredDate: true,
        startTime: true,
        status: true
      }
    });

    let expiredCount = 0;
    const expiredBookingIds = [];

    for (const candidate of candidates) {
      if (!this.isPastGracePeriod(candidate, currentTime, graceHours)) {
        continue;
      }

      try {
        const res = await this.expireBooking({
          bookingId: candidate.id,
          triggeredBy: 'SYSTEM',
          reason:
            Number(graceHours) <= 0
              ? 'Automatically expired on the event date because consultation and booking confirmation were not completed.'
              : `Automatically expired ${graceHours} hours after the requested event date passed without consultation completion or booking confirmation.`
        });
        if (!res.alreadyExpired) {
          expiredCount++;
          expiredBookingIds.push(candidate.id);
        }
      } catch (err) {
        logger.error('BookingExpiryScheduler failed to expire booking', {
          bookingId: candidate.id,
          error: err.message
        });
      }
    }

    let contractDeadlineSummary = { checkedCount: 0, dueTodayNotifiedCount: 0, overdueMarkedCount: 0 };
    try {
      await this.syncExpiredBookingsArtifacts();
    } catch (err) {
      logger.error('BookingExpiryScheduler expired artifact sync failed', {
        error: err.message
      });
    }
    try {
      contractDeadlineSummary = await this.checkOverdueContractDeadlines({ now: currentTime });
    } catch (err) {
      logger.error('BookingExpiryScheduler contract deadline check failed', {
        error: err.message
      });
    }

    return {
      scannedCount: candidates.length,
      coordinatorNotificationsSent: 0,
      paymentCutoffAlertsSent,
      contractDeadlineSummary,
      expiredCount,
      expiredBookingIds
    };
  }

  static startScheduler(intervalMs = 15 * 60 * 1000) {
    if (this.timer) return;
    logger.info(`[BookingExpiryScheduler] Starting background booking expiry worker (interval: ${intervalMs}ms)`);
    setTimeout(() => {
      this.processExpiredBookings().catch((err) => {
        logger.error('[BookingExpiryScheduler] Initial scan failed:', { error: err.message });
      });
    }, 8000);

    this.timer = setInterval(() => {
      this.processExpiredBookings().catch((err) => {
        logger.error('[BookingExpiryScheduler] Interval scan failed:', { error: err.message });
      });
    }, intervalMs);

    if (this.timer.unref) this.timer.unref();
  }

  static stopScheduler() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('[BookingExpiryScheduler] Stopped background booking expiry worker.');
    }
  }
}

module.exports = BookingExpiryScheduler;

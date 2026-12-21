const { prisma } = require('../config/prisma');
const config = require('../config/env');
const { sendSuccess, AppError } = require('../utils/response');
const { ROLES } = require('../config/roles');
const BookingWorkflowService = require('../services/bookingWorkflowService');
const {
  calculateInstallmentAmounts,
  dedupeVerifiedPayments,
  formatAzraReceiptNumber,
  selectBookingContract,
  shouldIncludeSandboxPayments
} = require('../services/paymentInstallmentRules');

const isEligibleAssignedTaskBooking = (booking, today) => {
  if (!booking || !['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'].includes(booking.status)) return false;
  if (['CANCELLED', 'COMPLETED'].includes(booking.eventStatus)) return false;
  const eventDate = booking.preferredDate ? new Date(booking.preferredDate) : null;
  const isUpcoming = eventDate && !Number.isNaN(eventDate.getTime()) && eventDate >= today;
  const isActive = ['PREPARATION', 'IN_PROGRESS'].includes(booking.status) ||
    ['PREPARING', 'IN_PROGRESS'].includes(booking.eventStatus);
  return isUpcoming || isActive;
};

class DashboardController {
  /**
   * GET /api/dashboard/summary
   * Returns role-scoped KPI metrics, alerts, and recent items
   */
  static async getSummary(req, res, next) {
    try {
      const user = req.user;
      let summary = {};

      switch (user.role) {
        case ROLES.CUSTOMER:
          summary = await DashboardController.getCustomerSummary(user.id);
          break;
        case ROLES.COORDINATOR:
          summary = await DashboardController.getCoordinatorSummary(user.id, user.branchId);
          break;
        case ROLES.FINANCE:
          summary = await DashboardController.getFinanceSummary(user.id, user.branchId);
          break;
        case ROLES.STAFF:
          summary = await DashboardController.getStaffSummary(user.id, user.branchId);
          break;
        case ROLES.ADMIN_DIRECTOR:
          summary = await DashboardController.getAdminSummary(user.id);
          break;
        default:
          throw new AppError('Unauthorized role for dashboard', 403);
      }

      return sendSuccess(res, 200, `${user.role} dashboard summary retrieved.`, {
        role: user.role,
        user: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          role: user.role
        },
        ...summary
      });
    } catch (err) {
      next(err);
    }
  }

  static async getCustomerSummary(customerId) {
    const [bookings, payments, consultations, notifications] = await Promise.all([
      prisma.booking.findMany({
        where: { customerId },
        include: {
          package: true,
          quotations: { orderBy: { version: 'desc' }, take: 1 },
          contracts: { orderBy: { version: 'desc' }, take: 1 },
          payments: {
            where: { environment: { not: 'TEST' } },
            orderBy: { createdAt: 'desc' }
          },
          milestones: { orderBy: { targetDate: 'asc' } }
        },
        orderBy: { preferredDate: 'asc' }
      }),
      prisma.payment.findMany({
        where: {
          environment: { not: 'TEST' },
          OR: [
            { submittedById: customerId },
            { booking: { customerId } }
          ]
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.consultationAppointment.findMany({
        where: { customerId },
        orderBy: { scheduledStartTime: 'asc' }
      }),
      prisma.notification.findMany({
        where: { recipientId: customerId },
        orderBy: { createdAt: 'desc' },
        take: 5
      })
    ]);

    const activeBookings = bookings.filter((b) =>
      ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'QUOTATION_ACCEPTED', 'CONTRACT_PENDING'].includes(b.status)
    );
    const completedBookings = bookings.filter((b) => b.status === 'COMPLETED');
    const pendingRequests = bookings.filter((b) =>
      ['REQUESTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION', 'QUOTATION_SENT'].includes(b.status)
    );
    const now = new Date();
    const upcomingEvents = bookings.filter((booking) =>
      ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'].includes(booking.status) &&
      booking.preferredDate &&
      new Date(booking.preferredDate) >= now
    );

    let totalPaid = 0;
    let pendingPaymentAmount = 0;

    payments.forEach((p) => {
      const amt = parseFloat(p.amount) || 0;
      if (p.status === 'VERIFIED') totalPaid += amt;
      else if (p.status === 'SUBMITTED' || p.status === 'UNDER_REVIEW') pendingPaymentAmount += amt;
    });

    return {
      metrics: {
        totalBookings: bookings.length,
        activeEvents: activeBookings.length,
        upcomingEvents: upcomingEvents.length,
        completedEvents: completedBookings.length,
        pendingRequests: pendingRequests.length,
        totalPaidETB: totalPaid,
        pendingPaymentETB: pendingPaymentAmount,
        upcomingConsultations: consultations.filter((c) => new Date(c.scheduledStartTime) >= new Date()).length
      },
      bookings,
      consultations,
      payments,
      notifications
    };
  }

  static async getCoordinatorSummary(coordinatorId, branchId) {
    const now = new Date();
    const branchWhere = branchId ? { branchId } : { branchId: null };

    // 1. Fetch real database counts concurrently
    const [
      newBookingRequestsCount,
      bookingsUnderReviewCount,
      upcomingConsultationsCount,
      quotationsAwaitingResponseCount,
      contractsPendingSignatureCount,
      confirmedUpcomingEventsCount,
      tasksInProgressCount,
      tasksOverdueCount
    ] = await Promise.all([
      prisma.booking.count({ where: { status: 'REQUESTED', ...branchWhere } }),
      prisma.booking.count({ where: { status: { in: ['UNDER_REVIEW', 'NEEDS_INFORMATION'] }, ...branchWhere } }),
      prisma.consultationAppointment.count({
        where: {
          status: { in: ['SCHEDULED', 'CONFIRMED'] },
          booking: branchWhere,
          scheduledStartTime: { gte: now }
        }
      }),
      prisma.quotation.count({ where: { status: 'SENT', booking: branchWhere } }),
      prisma.contract.count({
        where: {
          booking: branchWhere,
          status: {
            in: [
              'AWAITING_AZRA_SIGNATURE',
              'PREPARED',
              'COMPANY_SIGNED',
              'AWAITING_CUSTOMER_SIGNATURE',
              'AWAITING_VERIFICATION',
              'SENT',
              'PARTIALLY_SIGNED',
              'PENDING_SIGNATURES'
            ]
          }
        }
      }),
      prisma.booking.count({
        where: {
          ...branchWhere,
          status: { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'] },
          preferredDate: { gte: now }
        }
      }),
      prisma.staffTask.count({ where: { status: 'IN_PROGRESS', booking: branchWhere } }),
      prisma.staffTask.count({
        where: {
          booking: branchWhere,
          status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] },
          dueDate: { lt: now }
        }
      })
    ]);

    // 2. Fetch records for the 7 dashboard sections concurrently
    const [
      recentBookingRequestsRaw,
      upcomingConsultationsRaw,
      upcomingEventsRaw,
      pendingQuotationsRaw,
      pendingContractsRaw,
      partnerAssignmentsRaw,
      staffTasksRaw,
      recentNotificationsRaw
    ] = await Promise.all([
      // Section 1: Recent Booking Requests (Incoming & Under Review)
      prisma.booking.findMany({
        where: {
          status: { in: ['REQUESTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION', 'CHANGES_REQUESTED', 'QUOTATION_IN_PROGRESS'] },
          ...branchWhere
        },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true, profile: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true } },
          package: true,
          items: { include: { service: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: 6
      }),
      // Section 2: Upcoming Consultations
      prisma.consultationAppointment.findMany({
        where: {
          status: { in: ['SCHEDULED', 'CONFIRMED', 'REQUESTED'] },
          booking: branchWhere,
          scheduledStartTime: { gte: new Date(now.getTime() - 24 * 3600 * 1000) }
        },
        include: {
          customer: { select: { id: true, fullName: true, phone: true, email: true, profile: true } },
          booking: { select: { id: true, reference: true, title: true, eventType: true, preferredDate: true } }
        },
        orderBy: { scheduledStartTime: 'asc' },
        take: 5
      }),
      // Section 3: Upcoming Confirmed Events
      prisma.booking.findMany({
        where: {
          status: { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'] },
          ...branchWhere,
          preferredDate: { gte: new Date(now.getTime() - 24 * 3600 * 1000) }
        },
        include: {
          customer: { select: { id: true, fullName: true, phone: true, profile: true } },
          milestones: { orderBy: { order: 'asc' } },
          staffAssignments: { include: { staff: { select: { id: true, fullName: true } } } },
          partnerAssignments: { include: { partner: true } }
        },
        orderBy: { preferredDate: 'asc' },
        take: 5
      }),
      // Section 4a: Pending Quotations
      prisma.quotation.findMany({
        where: {
          status: { in: ['SENT', 'DRAFT', 'CHANGE_REQUESTED'] },
          booking: branchWhere
        },
        include: {
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              eventType: true,
              customer: { select: { fullName: true, email: true } }
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: 5
      }),
      // Section 4b: Pending Contracts
      prisma.contract.findMany({
        where: {
          booking: branchWhere,
          status: {
            in: [
              'AWAITING_AZRA_SIGNATURE',
              'PREPARED',
              'COMPANY_SIGNED',
              'AWAITING_CUSTOMER_SIGNATURE',
              'AWAITING_VERIFICATION',
              'SENT',
              'PARTIALLY_SIGNED',
              'DRAFT'
            ]
          }
        },
        include: {
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              eventType: true,
              preferredDate: true,
              isUrgent: true,
              status: true,
              isTestBooking: true,
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              payments: { orderBy: { createdAt: 'desc' } },
              refunds: { where: { status: 'PROCESSED' } }
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: 12
      }),
      // Section 5: Partner Commitment Status
      prisma.partnerAssignment.findMany({
        where: { booking: branchWhere },
        include: {
          partner: true,
          booking: { select: { id: true, reference: true, title: true, preferredDate: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: 6
      }),
      // Section 6: Staff Task Progress
      prisma.staffTask.findMany({
        where: { booking: branchWhere },
        include: {
          assignedStaff: { select: { id: true, fullName: true, email: true } },
          booking: { select: { id: true, reference: true, title: true } },
          incidentReports: { orderBy: { createdAt: 'desc' }, take: 1 }
        },
        orderBy: [{ priority: 'desc' }, { dueDate: 'asc' }],
        take: 8
      }),
      // Section 7: Recent Notifications
      prisma.notification.findMany({
        where: {
          recipientId: coordinatorId
        },
        orderBy: { createdAt: 'desc' },
        take: 6
      })
    ]);

    // Format Section 1: Recent Booking Requests (prioritizing urgent Funeral Support)
    const recentBookingRequests = recentBookingRequestsRaw
      .map((b) => {
        const isFuneral = BookingWorkflowService.isFuneralSupportCategory(b.eventType);
        const daysUntilEvent = b.preferredDate
          ? BookingWorkflowService.getDaysUntilEventEAT(b.preferredDate, now)
          : null;
        const isUrgent = Boolean(b.isUrgent || (isFuneral && daysUntilEvent !== null && daysUntilEvent < 7));

        let attentionTag = 'Needs review';
        if (isUrgent) attentionTag = 'URGENT Funeral Support';
        else if (b.status === 'NEEDS_INFORMATION') attentionTag = 'Missing details';
        else if (b.status === 'REQUESTED') attentionTag = 'Check availability';
        else if (b.status === 'UNDER_REVIEW') attentionTag = 'Under review';
        else if (b.status === 'QUOTATION_IN_PROGRESS') attentionTag = 'Proposal prep';

        return {
          id: b.id,
          reference: b.reference,
          title: b.title,
          eventType: b.eventType,
          isUrgent,
          daysUntilEvent,
          customerName: b.customer?.fullName || 'Customer record unavailable',
          customerPhone: b.customer?.phone || null,
          customerEmail: b.customer?.email || null,
          customerAvatar: b.customer?.profile?.avatarUrl || null,
          guestCount: b.guestCount,
          budgetEstimate: b.budgetEstimate ? parseFloat(b.budgetEstimate) : null,
          preferredDate: b.preferredDate,
          startTime: b.startTime,
          preferredDateFormatted: b.preferredDate
            ? new Date(b.preferredDate).toLocaleDateString('en-US', {
                timeZone: 'Africa/Addis_Ababa',
                month: 'short',
                day: 'numeric',
                year: 'numeric'
              })
            : 'Date TBD',
          location: b.locationName || b.city || null,
          status: b.status,
          attentionTag,
          assignedCoordinatorId: b.assignedCoordinatorId,
          assignedCoordinator: b.assignedCoordinator,
          createdAt: b.createdAt
        };
      })
      .sort((a, b) => Number(b.isUrgent) - Number(a.isUrgent));

    // Format Section 2: Upcoming Consultations
    const upcomingConsultations = upcomingConsultationsRaw.map((c) => {
      const dt = new Date(c.scheduledStartTime);
      const isToday = now.toDateString() === dt.toDateString();
      const timeStr = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
      const timeFormatted = isToday ? `Today, ${timeStr}` : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      const method = ({
        OFFICE_MEETING: 'IN_PERSON',
        VENUE_VISIT: 'IN_PERSON',
        PHONE_CALL: 'AZRA_VOICE_CALL',
        VIDEO_CALL: 'AZRA_VIDEO_CALL'
      })[c.method] || c.method;
      const meetingType = ({
        IN_PERSON: 'In-Person Consultation',
        AZRA_VOICE_CALL: 'AZRA Voice Call',
        AZRA_VIDEO_CALL: 'AZRA Video Call',
        AZRA_CHAT: 'AZRA Chat'
      })[method] || 'Consultation';
      const isLegacyMeetUrl = typeof c.locationOrLink === 'string'
        && /^https:\/\/meet\.google\.com\//i.test(c.locationOrLink.trim());

      return {
        id: c.id,
        bookingId: c.booking?.id,
        bookingReference: c.booking?.reference,
        bookingTitle: c.booking?.title,
        customerName: c.customer?.fullName || 'Customer record unavailable',
        customerPhone: c.customer?.phone,
        customerAvatar: c.customer?.profile?.avatarUrl,
        topic: c.customerVisibleNotes || `${c.booking?.eventType || 'Event'} Consultation`,
        timeFormatted,
        scheduledStartTime: c.scheduledStartTime,
        method,
        meetingType,
        location: method === 'IN_PERSON' && !isLegacyMeetUrl ? c.locationOrLink : null,
        status: c.status
      };
    });

    // Format Section 3: Upcoming Confirmed Events
    const upcomingEvents = upcomingEventsRaw.map((b) => {
      const totalMilestones = b.milestones.length;
      const completedMilestones = b.milestones.filter((m) => m.status === 'COMPLETED').length;
      const progressPercent = totalMilestones > 0
        ? Math.round((completedMilestones / totalMilestones) * 100)
        : null;
      const nextMilestone = b.milestones.find((m) => m.status !== 'COMPLETED')?.title || null;

      return {
        id: b.id,
        reference: b.reference,
        title: b.title,
        eventType: b.eventType,
        customerName: b.customer?.fullName,
        customerPhone: b.customer?.phone,
        dateFormatted: b.preferredDate
          ? new Date(b.preferredDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          : 'TBD',
        location: b.locationName || null,
        assignedStaffCount: b.staffAssignments.length,
        assignedPartnerCount: b.partnerAssignments.length,
        progressPercent,
        nextMilestone,
        status: b.status
      };
    });

    // Format Section 4: Pending Quotations and Contracts
    const pendingQuotations = pendingQuotationsRaw.map((q) => ({
      id: q.id,
      bookingId: q.booking?.id,
      bookingReference: q.booking?.reference,
      bookingTitle: q.booking?.title,
      customerName: q.booking?.customer?.fullName,
      version: q.version,
      status: q.status,
      totalAmountETB: parseFloat(q.totalAmount) || 0,
      createdAt: q.createdAt
    }));

    const pendingContracts = pendingContractsRaw.map((ct) => {
      const deadlineMeta = BookingWorkflowService.computeContractDeadlineState(ct, now);
      const installmentAmounts = calculateInstallmentAmounts({
        contract: ct,
        payments: ct.booking?.payments || [],
        refunds: ct.booking?.refunds || [],
        includeTestPayments: shouldIncludeSandboxPayments(ct.booking)
      });
      const paymentDeadline = BookingWorkflowService.getInitialPaymentDeadlineEAT(ct.booking?.preferredDate);
      const hasPendingDeposit = (ct.booking?.payments || []).some((payment) =>
        ['INITIAL_50_PERCENT', 'DEPOSIT'].includes(String(payment.paymentType || '').toUpperCase()) &&
        ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(payment.status)
      );
      return {
        id: ct.id,
        bookingId: ct.booking?.id,
        bookingReference: ct.booking?.reference,
        bookingTitle: ct.booking?.title,
        eventType: ct.booking?.eventType,
        preferredDate: ct.booking?.preferredDate,
        isUrgent: Boolean(ct.booking?.isUrgent),
        customerName: ct.booking?.customer?.fullName,
        customerPhone: ct.booking?.customer?.phone || null,
        customerEmail: ct.booking?.customer?.email || null,
        version: ct.version,
        status: ct.status,
        signingDeadlineAt: deadlineMeta?.signingDeadlineAt || ct.signingDeadlineAt || null,
        deadlineDayEAT: deadlineMeta?.deadlineDayEAT || null,
        deadlineStatus: deadlineMeta?.deadlineStatus || ct.deadlineStatus || 'ON_TRACK',
        isOverdue: Boolean(deadlineMeta?.isOverdue),
        isDueToday: Boolean(deadlineMeta?.isDueToday),
        lateSigningExceptionApproved: Boolean(ct.lateSigningExceptionApproved),
        totalAmountETB: parseFloat(ct.totalAmount) || 0,
        initialPaymentAmountETB: parseFloat(ct.initialPaymentAmount) || 0,
        depositPaidETB: installmentAmounts.depositPaid,
        depositRemainingETB: installmentAmounts.depositRemaining,
        paymentDeadlineDayEAT: paymentDeadline?.deadlineDayEAT || null,
        paymentStatus: installmentAmounts.depositRequired > 0 && installmentAmounts.depositRemaining <= 0
          ? 'VERIFIED'
          : hasPendingDeposit
            ? 'PENDING_VERIFICATION'
            : 'UNPAID',
        createdAt: ct.createdAt
      };
    });

    const urgentRequests = recentBookingRequests.filter((b) => b.isUrgent);
    const overdueContracts = pendingContracts.filter((ct) => ct.isOverdue);
    const upcomingContractDeadlines = pendingContracts.filter(
      (ct) => !ct.isOverdue && ct.deadlineStatus !== 'WAIVED_FUNERAL' && ct.deadlineDayEAT
    );

    // Format Section 5: Partner Commitment Status
    const partnerCommitmentStatus = partnerAssignmentsRaw.map((pa) => ({
      id: pa.id,
      partnerName: pa.partner?.businessName || 'Partner record unavailable',
      serviceCategory: Array.isArray(pa.partner?.serviceCategories) ? pa.partner.serviceCategories[0] : 'Vendor Service',
      bookingReference: pa.booking?.reference || 'Reference unavailable',
      bookingTitle: pa.booking?.title || 'Event title unavailable',
      status: pa.status,
      agreedCostETB: pa.agreedCost ? parseFloat(pa.agreedCost) : null,
      depositRequiredETB: pa.depositRequired ? parseFloat(pa.depositRequired) : null,
      partnerPhone: pa.partner?.contactPhone,
      partnerEmail: pa.partner?.contactEmail
    }));

    // Format Section 6: Staff Task Progress
    const staffTaskProgress = staffTasksRaw.map((st) => ({
      id: st.id,
      title: st.title,
      bookingReference: st.booking?.reference,
      bookingTitle: st.booking?.title,
      assignedStaffName: st.assignedStaff?.fullName || 'Unassigned',
      priority: st.priority,
      status: st.status,
      dueDate: st.dueDate,
      dueDateFormatted: st.dueDate
        ? new Date(st.dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
        : 'No deadline',
      isOverdue: st.status !== 'COMPLETED' && st.dueDate && new Date(st.dueDate) < now,
      hasBlocker: st.incidentReports?.length > 0 || st.status === 'BLOCKED',
      blockerNote: st.incidentReports?.[0]?.description || null
    }));

    return {
      metrics: {
        newBookingRequestsCount,
        bookingsUnderReviewCount,
        upcomingConsultationsCount,
        quotationsAwaitingResponseCount,
        contractsPendingSignatureCount,
        confirmedUpcomingEventsCount,
        tasksInProgressCount,
        tasksOverdueCount,
        urgentFuneralCount: urgentRequests.length,
        overdueContractsCount: overdueContracts.length,
        upcomingDeadlinesCount: upcomingContractDeadlines.length
      },
      sections: {
        recentBookingRequests,
        urgentRequests,
        upcomingConsultations,
        upcomingEvents,
        pendingQuotationsAndContracts: {
          quotations: pendingQuotations,
          contracts: pendingContracts,
          overdueContracts,
          upcomingContractDeadlines
        },
        partnerCommitmentStatus,
        staffTaskProgress,
        recentActivitiesAndNotifications: recentNotificationsRaw
      },
      // Backward-compatibility keys for existing UI consumers
      recentBookingRequests,
      urgentRequests,
      upcomingConsultations,
      upcomingEvents,
      partnerCommitmentStatus,
      staffTaskProgress,
      notifications: recentNotificationsRaw
    };
  }

  static async getFinanceSummary(userId, branchId) {
    const branchWhere = branchId ? { branchId } : { branchId: null };
    const [payments, bookings, receipts, refunds] = await Promise.all([
      prisma.payment.findMany({
        where: { booking: branchWhere },
        include: {
          booking: { select: { id: true, reference: true, title: true, status: true, budgetEstimate: true } },
          submittedBy: { select: { id: true, fullName: true, email: true } },
          verification: true
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.booking.findMany({
        where: {
          ...branchWhere,
          status: { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'] },
          contracts: { some: { status: 'SIGNED' } }
        },
        include: {
          contracts: { where: { status: 'SIGNED' }, orderBy: { version: 'desc' }, take: 1 },
          payments: { where: { status: 'VERIFIED' } },
          refunds: { where: { status: 'PROCESSED' } }
        }
      }),
      prisma.receipt.findMany({
        where: { booking: branchWhere },
        orderBy: { issuedAt: 'desc' },
        take: 10,
        include: {
          booking: { select: { reference: true, title: true } }
        }
      }),
      prisma.refund.findMany({
        where: { status: 'PENDING', booking: branchWhere },
        include: { booking: { select: { reference: true, title: true } } }
      })
    ]);

    const adjustments = bookings.length
      ? await prisma.financialAdjustment.findMany({
          where: { bookingId: { in: bookings.map((booking) => booking.id) } }
        })
      : [];

    let totalVerifiedRevenue = 0;
    let pendingVerificationAmount = 0;
    let testModePendingAmount = 0;
    let testModeRevenue = 0;
    let testModeTransactionsCount = 0;
    const pendingPayments = [];

    const includeSandboxInSummary = config.nodeEnv !== 'production' && config.nodeEnv !== 'test';
    payments.forEach((p) => {
      const amt = parseFloat(p.amount) || 0;
      const countSandboxAsLive = includeSandboxInSummary || p.environment !== 'TEST';
      if (p.environment === 'TEST') testModeTransactionsCount += 1;
      if (p.status === 'VERIFIED') {
        if (!countSandboxAsLive) testModeRevenue += amt;
        else totalVerifiedRevenue += amt;
      } else if (p.status === 'SUBMITTED' || p.status === 'UNDER_REVIEW') {
        if (!countSandboxAsLive) testModePendingAmount += amt;
        else {
          pendingVerificationAmount += amt;
          pendingPayments.push(p);
        }
      }
    });

    let totalOutstandingBalance = 0;
    let outstandingBookingsCount = 0;
    bookings.forEach((b) => {
      const signedContract = selectBookingContract(b.contracts);
      if (!signedContract) return;

      const contractTotal = parseFloat(signedContract.totalAmount) || 0;
      const includeBookingSandbox = shouldIncludeSandboxPayments(b);
      const verifiedPayments = dedupeVerifiedPayments(b.payments || [], {
        includeTestPayments: includeBookingSandbox
      });
      const verifiedPaid = verifiedPayments
        .reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);
      const verifiedPaymentIds = new Set(verifiedPayments.map((payment) => payment.id));
      const refunded = (b.refunds || [])
        .filter((refund) => refund.status === 'PROCESSED' && verifiedPaymentIds.has(refund.originalPaymentId))
        .reduce((sum, refund) => sum + (parseFloat(refund.amount) || 0), 0);
      const bookingAdjustments = adjustments.filter((adjustment) => adjustment.bookingId === b.id);
      const adjustmentBalance = bookingAdjustments.reduce((sum, adjustment) => {
        const amount = parseFloat(adjustment.amount) || 0;
        return sum + (adjustment.adjustmentType === 'DEBIT' ? amount : -amount);
      }, 0);
      const outstanding = Math.max(0, contractTotal - verifiedPaid + refunded + adjustmentBalance);
      if (outstanding > 0) {
        totalOutstandingBalance += outstanding;
        outstandingBookingsCount += 1;
      }
    });

    const formattedReceipts = receipts.map((r) => ({
      ...r,
      receiptNumber: formatAzraReceiptNumber(r.receiptNumber)
    }));

    return {
      metrics: {
        pendingSubmissionsCount: pendingPayments.length,
        pendingSubmissionsETB: pendingVerificationAmount,
        totalVerifiedRevenueETB: totalVerifiedRevenue,
        testModeRevenueETB: testModeRevenue,
        testModeCount: testModeTransactionsCount,
        testModePendingETB: testModePendingAmount,
        isTestModeNotice: null,
        totalOutstandingBalanceETB: totalOutstandingBalance,
        outstandingBookingsCount,
        receiptsIssuedCount: includeSandboxInSummary
          ? formattedReceipts.length
          : formattedReceipts.filter((receipt) => receipt.environment !== 'TEST').length,
        testModeReceiptsCount: formattedReceipts.filter((receipt) => receipt.environment === 'TEST').length,
        pendingRefundsCount: refunds.length
      },
      pendingPayments,
      recentPayments: payments.slice(0, 15),
      receipts: formattedReceipts,
      refunds
    };
  }

  static async getStaffSummary(staffId, branchId) {
    const branchConstraint = branchId ? { branch: { branchId } } : { branch: { branchId: null } };
    const [assignments, tasks, incidents, notifications] = await Promise.all([
      prisma.staffAssignment.findMany({
        where: { staffId, ...branchConstraint },
        include: {
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              eventType: true,
              preferredDate: true,
              startTime: true,
              endTime: true,
              locationName: true,
              locationAddress: true,
              city: true,
              status: true,
              eventStatus: true,
              assignedCoordinator: {
                select: { id: true, fullName: true, phone: true }
              }
            }
          }
        },
        orderBy: { startTime: 'asc' }
      }),
      prisma.staffTask.findMany({
        where: { assignedStaffId: staffId, booking: branchId ? { branchId } : { branchId: null } },
        include: {
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              eventType: true,
              preferredDate: true,
              startTime: true,
              endTime: true,
              locationName: true,
              locationAddress: true,
              city: true,
              status: true,
              eventStatus: true,
              assignedCoordinator: { select: { fullName: true } }
            }
          },
          incidentReports: {
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        },
        orderBy: [{ priority: 'desc' }, { dueDate: 'asc' }]
      }),
      prisma.incidentReport.findMany({
        where: {
          reportedById: staffId,
          booking: branchId ? { branchId } : { branchId: null }
        },
        include: {
          task: { select: { id: true, title: true } },
          booking: { select: { id: true, reference: true, title: true } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.notification.findMany({
        where: { recipientId: staffId },
        orderBy: { createdAt: 'desc' },
        take: 6
      })
    ]);

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    const pendingTasks = tasks.filter((t) => t.status === 'PENDING');
    const inProgressTasks = tasks.filter((t) => t.status === 'IN_PROGRESS');
    const completedTasks = tasks.filter((t) => t.status === 'COMPLETED');
    const blockedTasks = tasks.filter((t) => t.status === 'BLOCKED');

    const tasksDueToday = tasks.filter((t) => {
      if (t.status === 'COMPLETED' || !t.dueDate) return false;
      const d = new Date(t.dueDate);
      return d >= startOfToday && d <= endOfToday;
    });

    const overdueTasks = tasks.filter((t) => {
      if (t.status === 'COMPLETED' || !t.dueDate) return false;
      return new Date(t.dueDate) < startOfToday;
    });

    const assignedEvents = assignments.filter((a) => {
      const eventTime = a.endTime ? new Date(a.endTime) : (a.startTime ? new Date(a.startTime) : null);
      return eventTime && eventTime >= startOfToday;
    });
    const assignedBookingIds = new Set(assignedEvents.map((assignment) => assignment.bookingId));
    const taskBookings = new Map();
    for (const task of tasks) {
      const booking = task.booking;
      if (!booking || assignedBookingIds.has(booking.id) ||
          !isEligibleAssignedTaskBooking(booking, startOfToday)) continue;
      const eventDate = booking.preferredDate ? new Date(booking.preferredDate) : null;
      if (!eventDate || Number.isNaN(eventDate.getTime()) || eventDate < startOfToday) continue;
      if (!taskBookings.has(booking.id)) taskBookings.set(booking.id, { booking, tasks: [] });
      taskBookings.get(booking.id).tasks.push(task);
    }
    const taskAssignedEvents = Array.from(taskBookings.values()).map(({ booking, tasks: eventTasks }) => ({
      id: `task-booking-${booking.id}`,
      bookingId: booking.id,
      role: 'Task Assignment',
      status: 'TASK_ASSIGNED',
      isTaskAssignment: true,
      startTime: null,
      endTime: null,
      location: booking.locationName,
      booking,
      tasks: eventTasks
    }));
    const upcomingEvents = [...assignedEvents, ...taskAssignedEvents]
      .sort((a, b) => {
        const dateA = a.endTime || a.startTime || a.booking?.preferredDate;
        const dateB = b.endTime || b.startTime || b.booking?.preferredDate;
        return new Date(dateA) - new Date(dateB);
      });

    const todaysTasks = tasks.filter((t) => {
      if (t.status === 'COMPLETED') return false;
      if (t.status === 'IN_PROGRESS') return true;
      if (!t.dueDate) return false;
      const d = new Date(t.dueDate);
      return d <= endOfToday;
    });

    return {
      metrics: {
        myAssignedTasksCount: tasks.length,
        tasksDueTodayCount: tasksDueToday.length,
        overdueTasksCount: overdueTasks.length,
        tasksInProgressCount: inProgressTasks.length,
        completedTasksCount: completedTasks.length,
        blockedTasksCount: blockedTasks.length,
        upcomingAssignedEventsCount: upcomingEvents.length,
        totalTasksCount: tasks.length,
        assignedEventsCount: assignments.length,
        reportedIncidentsCount: incidents.length
      },
      todaysTasks,
      upcomingEvents,
      notifications,
      assignments,
      tasks,
      incidents
    };
  }

  static async getAdminSummary(adminId) {
    const [bookings, users, payments, auditLogs] = await Promise.all([
      prisma.booking.findMany({
        include: {
          customer: { select: { fullName: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true } },
          quotations: { where: { status: 'ACCEPTED' }, take: 1 },
          payments: { where: { status: 'VERIFIED' } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.user.findMany({
        select: { id: true, fullName: true, email: true, role: true, status: true, createdAt: true }
      }),
      prisma.payment.findMany({
        where: { status: 'VERIFIED' }
      }),
      prisma.auditLog.findMany({
        orderBy: { timestamp: 'desc' },
        take: 15,
        include: {
          actor: { select: { fullName: true, email: true, role: true } }
        }
      })
    ]);

    let totalVerifiedRevenue = 0;
    payments.forEach((p) => {
      totalVerifiedRevenue += parseFloat(p.amount) || 0;
    });

    let totalOutstandingBalance = 0;
    bookings.forEach((b) => {
      const target = b.quotations[0] ? parseFloat(b.quotations[0].totalAmount) : parseFloat(b.budgetEstimate) || 0;
      const paid = b.payments.reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0);
      const diff = target - paid;
      if (diff > 0) totalOutstandingBalance += diff;
    });

    const roleCounts = {};
    users.forEach((u) => {
      roleCounts[u.role] = (roleCounts[u.role] || 0) + 1;
    });

    return {
      metrics: {
        totalBookings: bookings.length,
        activeEvents: bookings.filter((b) => ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'].includes(b.status)).length,
        pendingReviewBookings: bookings.filter((b) => b.status === 'REQUESTED').length,
        totalVerifiedRevenueETB: totalVerifiedRevenue,
        totalOutstandingBalanceETB: totalOutstandingBalance,
        totalUsers: users.length,
        roleCounts,
        recentAuditCount: auditLogs.length
      },
      bookings: bookings.slice(0, 10),
      users: users.filter((u) => u.role !== 'CUSTOMER'),
      auditLogs
    };
  }
}

module.exports = DashboardController;

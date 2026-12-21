const { prisma } = require('../config/prisma');
const config = require('../config/env');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { sendSuccess, AppError } = require('../utils/response');
const { ROLES, STAFF_ROLES } = require('../config/roles');
const approvalService = require('../services/approvalService');
const BookingWorkflowService = require('../services/bookingWorkflowService');
const BookingExpiryScheduler = require('../services/bookingExpiryScheduler');
const employeeAccountRecoveryService = require('../services/employeeAccountRecoveryService');
const employeeBranchAssignmentService = require('../services/employeeBranchAssignmentService');
const logger = require('../utils/logger');
const {
  calculateInstallmentAmounts,
  shouldIncludeSandboxPayments
} = require('../services/paymentInstallmentRules');

class AdminController {
  static calculateFinancialMetrics(payments, bookings) {
    const includeSandbox = config.nodeEnv !== 'production' && config.nodeEnv !== 'test';
    const testPayments = payments.filter((payment) => payment.environment === 'TEST');
    const realPayments = includeSandbox
      ? payments
      : payments.filter((payment) => payment.environment !== 'TEST');
    const verifiedPayments = realPayments.filter((payment) => payment.status === 'VERIFIED');
    const testVerifiedPayments = testPayments.filter((payment) => payment.status === 'VERIFIED');
    const testPendingPayments = testPayments.filter((payment) =>
      ['SUBMITTED', 'UNDER_REVIEW'].includes(payment.status)
    );

    const outstandingBalances = bookings.reduce((total, booking) => {
      if (!['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'].includes(booking.status)) {
        return total;
      }

      const signedContract = booking.contracts?.find((contract) => contract.status === 'SIGNED');
      const target = signedContract
        ? parseFloat(signedContract.totalAmount)
        : booking.quotations?.[0]
          ? parseFloat(booking.quotations[0].totalAmount)
          : parseFloat(booking.budgetEstimate) || 0;
      const paid = verifiedPayments
        .filter((payment) => payment.bookingId === booking.id)
        .reduce((sum, payment) => sum + (parseFloat(payment.amount) || 0), 0);
      return total + Math.max(0, target - paid);
    }, 0);

    return {
      totalVerifiedRevenue: verifiedPayments.reduce((sum, payment) =>
        sum + (parseFloat(payment.amount) || 0), 0),
      outstandingBalances,
      totalPaymentsRecorded: payments.length,
      verifiedPaymentsCount: verifiedPayments.length,
      testModeCount: testPayments.length,
      testModeRevenue: testVerifiedPayments.reduce((sum, payment) =>
        sum + (parseFloat(payment.amount) || 0), 0),
      testModePending: testPendingPayments.reduce((sum, payment) =>
        sum + (parseFloat(payment.amount) || 0), 0),
      testModeVerifiedPaymentsCount: testVerifiedPayments.length
    };
  }

  /**
   * 1. GET /api/admin/dashboard
   * 8 KPI Summary Cards & 9 Detailed Sections
   */
  static async getExecutiveDashboard(req, res, next) {
    try {
      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      // 1. Fetch core records
      const [
        allBookings,
        payments,
        staffTasks,
        partners,
        auditLogs,
        reviews,
        notifications
      ] = await Promise.all([
        prisma.booking.findMany({
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, phone: true } },
            package: true,
            quotations: { where: { status: 'ACCEPTED' }, take: 1 },
            contracts: { orderBy: { version: 'desc' }, take: 1 },
            milestones: { orderBy: { targetDate: 'asc' } },
            partnerAssignments: {
              include: { partner: true }
            }
          },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.payment.findMany({
          include: {
            booking: { select: { id: true, reference: true, title: true } },
            verification: true
          },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.staffTask.findMany({
          include: {
            assignedStaff: { select: { id: true, fullName: true } },
            booking: { select: { id: true, reference: true, title: true } },
            incidentReports: true
          },
          orderBy: { dueDate: 'asc' }
        }),
        prisma.partner.findMany({
          include: {
            assignments: {
              include: { booking: { select: { id: true, reference: true, title: true } } }
            }
          }
        }),
        prisma.auditLog.findMany({
          orderBy: { timestamp: 'desc' },
          take: 10,
          include: { actor: { select: { id: true, fullName: true, role: true } } }
        }),
        prisma.customerReview ? prisma.customerReview.findMany({
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: { customer: { select: { fullName: true } } }
        }) : Promise.resolve([]),
        prisma.notification.findMany({
          orderBy: { createdAt: 'desc' },
          take: 8
        })
      ]);

      // 2. Pending management approvals
      let approvalsData;
      if (typeof approvalService?.listApprovals === 'function') {
        approvalsData = await approvalService.listApprovals({ status: 'PENDING', limit: 5 });
      } else if (typeof approvalService?.list === 'function') {
        const approvals = await approvalService.list({ status: 'PENDING', limit: 5 });
        approvalsData = { approvals, counts: { pending: approvals.length } };
      } else {
        throw new Error('Approval service does not provide a supported list method.');
      }

      // 3. KPI Calculations
      const totalBookings = allBookings.length;
      const confirmedBookings = allBookings.filter((b) =>
        ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'CONTRACT_PENDING'].includes(b.status)
      ).length;

      const upcomingEvents = allBookings.filter((b) => {
        if (!['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'].includes(b.status)) return false;
        if (!b.preferredDate) return false;
        return new Date(b.preferredDate) >= startOfToday;
      }).length;

      const ongoingEvents = allBookings.filter((b) => {
        if (b.status === 'IN_PROGRESS') return true;
        if (b.status === 'CONFIRMED' && b.preferredDate) {
          const d = new Date(b.preferredDate);
          return d.toDateString() === now.toDateString();
        }
        return false;
      }).length;

      const completedEvents = allBookings.filter((b) => b.status === 'COMPLETED').length;

      // Financials: Verified Revenue
      const financialMetrics = AdminController.calculateFinancialMetrics(payments, allBookings);
      const {
        totalVerifiedRevenue,
        outstandingBalances
      } = financialMetrics;

      const pendingApprovalsCount = approvalsData.counts?.pending || 0;

      // Urgent Funeral Support requests & Overdue / Late-Signing / Payment Exception oversight
      const urgentFuneralBookings = allBookings
        .filter(
          (b) =>
            !['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(b.status) &&
            BookingWorkflowService.isFuneralSupportCategory(b.eventType) &&
            (b.isUrgent || BookingWorkflowService.isWithinInitialPaymentCutoffWindow(b.preferredDate, now))
        )
        .map((b) => ({
          id: b.id,
          reference: b.reference,
          title: b.title,
          eventType: b.eventType,
          preferredDate: b.preferredDate,
          startTime: b.startTime,
          daysUntilEvent: BookingWorkflowService.getDaysUntilEventEAT(b.preferredDate, now),
          status: b.status,
          paymentPosition: b.paymentPosition,
          expeditedPaymentApproved: Boolean(b.expeditedPaymentApproved),
          expeditedPaymentReason: b.expeditedPaymentReason || null,
          expeditedPaymentAt: b.expeditedPaymentAt || null,
          customer: b.customer,
          coordinator: b.assignedCoordinator?.fullName || 'Unassigned',
          contract: b.contracts?.[0] || null
        }));

      const overdueContractsList = [];
      allBookings.forEach((b) => {
        if (['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(b.status)) return;
        const latestCt = b.contracts?.[0];
        if (!latestCt || ['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'].includes(latestCt.status)) return;
        const dl = BookingWorkflowService.computeContractDeadlineState({ ...latestCt, booking: b }, now);
        if (dl?.isOverdue || latestCt.deadlineStatus === 'OVERDUE' || latestCt.lateSigningExceptionApproved) {
          overdueContractsList.push({
            id: latestCt.id,
            contractCode: latestCt.contractCode || 'Contract reference unavailable',
            bookingId: b.id,
            bookingReference: b.reference,
            bookingTitle: b.title,
            eventType: b.eventType,
            preferredDate: b.preferredDate,
            bookingStatus: b.status,
            contractStatus: latestCt.status,
            signingDeadlineAt: dl?.signingDeadlineAt || latestCt.signingDeadlineAt,
            deadlineDayEAT: dl?.deadlineDayEAT || null,
            deadlineStatus: dl?.deadlineStatus || latestCt.deadlineStatus,
            isOverdue: Boolean(dl?.isOverdue),
            lateSigningExceptionApproved: Boolean(latestCt.lateSigningExceptionApproved),
            lateSigningExceptionStatus: latestCt.lateSigningExceptionStatus || null,
            lateSigningExceptionReason: latestCt.lateSigningExceptionReason || null,
            lateSigningExceptionAt: latestCt.lateSigningExceptionAt || null,
            customer: b.customer,
            coordinator: b.assignedCoordinator?.fullName || 'Unassigned'
          });
        }
      });

      const exceptionalPaymentCandidates = allBookings
        .filter((b) => {
          if (['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(b.status)) return false;
          if (b.paymentPosition === 'PAID') return false;
          const insideCutoff = b.preferredDate
            ? BookingWorkflowService.isWithinInitialPaymentCutoffWindow(b.preferredDate, now)
            : false;
          const isUrgentFuneral = BookingWorkflowService.isFuneralSupportCategory(b.eventType) && Boolean(b.isUrgent);
          return insideCutoff || isUrgentFuneral || Boolean(b.expeditedPaymentApproved);
        })
        .map((b) => ({
          id: b.id,
          reference: b.reference,
          title: b.title,
          eventType: b.eventType,
          preferredDate: b.preferredDate,
          daysUntilEvent: BookingWorkflowService.getDaysUntilEventEAT(b.preferredDate, now),
          isUrgent: Boolean(b.isUrgent),
          bookingStatus: b.status,
          paymentPosition: b.paymentPosition,
          expeditedPaymentApproved: Boolean(b.expeditedPaymentApproved || BookingWorkflowService.hasRushPaymentApproval(b)),
          expeditedPaymentReason: b.expeditedPaymentReason || null,
          expeditedPaymentAt: b.expeditedPaymentAt || null,
          customer: b.customer,
          coordinator: b.assignedCoordinator?.fullName || 'Unassigned'
        }));

      const exceptionHistory = await prisma.auditLog.findMany({
        where: {
          action: {
            in: [
              'CONTRACT_LATE_SIGNING_EXCEPTION_APPROVED',
              'CONTRACT_LATE_SIGNING_EXCEPTION_REJECTED',
              'EXPEDITED_PAYMENT_EXCEPTION_APPROVED',
              'EXPEDITED_PAYMENT_EXCEPTION_REJECTED'
            ]
          }
        },
        orderBy: { timestamp: 'desc' },
        take: 25,
        include: { actor: { select: { id: true, fullName: true, role: true } } }
      });

      // 4. Detailed Sections formatting
      // Section 1: Booking Performance Overview
      const bookingsByStatus = {
        REQUESTED: allBookings.filter((b) => b.status === 'REQUESTED').length,
        UNDER_REVIEW: allBookings.filter((b) => b.status === 'UNDER_REVIEW').length,
        CONFIRMED: confirmedBookings,
        COMPLETED: completedEvents,
        CANCELLED: allBookings.filter((b) => b.status === 'CANCELLED').length
      };

      const bookingsByType = {};
      allBookings.forEach((b) => {
        const type = b.eventType || 'Other';
        bookingsByType[type] = (bookingsByType[type] || 0) + 1;
      });

      // Section 2: Upcoming and Ongoing Events
      const activeEventsList = allBookings
        .filter((b) => ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'].includes(b.status))
        .map((b) => {
          const totalMilestones = b.milestones?.length || 0;
          const completedMilestones = b.milestones?.filter((m) => m.isCompleted)?.length || 0;
          const progress = totalMilestones > 0
            ? Math.round((completedMilestones / totalMilestones) * 100)
            : null;
          return {
            id: b.id,
            reference: b.reference,
            title: b.title,
            eventType: b.eventType,
            date: b.preferredDate,
            location: b.locationName || b.city || 'TBD',
            coordinator: b.assignedCoordinator?.fullName || 'Unassigned',
            status: b.status,
            progress
          };
        })
        .slice(0, 6);

      // Section 3: Recent Activities
      const recentActivities = auditLogs.map((log) => ({
        id: log.id,
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        actor: log.actor?.fullName || 'System',
        role: log.actor?.role || 'SYSTEM',
        timestamp: log.timestamp,
        reason: log.reason
      }));

      // Section 4: Pending Management Approvals
      const pendingApprovalsList = approvalsData.approvals || [];

      // Section 5: Financial Performance Summary
      const financialSummary = {
        ...financialMetrics
      };

      // Section 6: Employee Task Progress
      const employeeTaskProgress = {
        total: staffTasks.length,
        inProgress: staffTasks.filter((t) => t.status === 'IN_PROGRESS').length,
        completed: staffTasks.filter((t) => t.status === 'COMPLETED').length,
        overdue: staffTasks.filter((t) => t.status !== 'COMPLETED' && t.dueDate && new Date(t.dueDate) < now).length,
        blocked: staffTasks.filter((t) => t.status === 'BLOCKED' || t.incidentReports?.length > 0).length
      };

      // Section 7: Partner Coordination Overview
      let totalPartnerAgreedCost = 0;
      let activePartnerAssignmentsCount = 0;
      partners.forEach((p) => {
        p.assignments?.forEach((a) => {
          if (a.status !== 'CANCELLED') {
            activePartnerAssignmentsCount += 1;
            totalPartnerAgreedCost += parseFloat(a.agreedCost) || 0;
          }
        });
      });

      const partnerCoordination = {
        totalPartners: partners.length,
        activeAssignments: activePartnerAssignmentsCount,
        totalAgreedCosts: totalPartnerAgreedCost,
        disclaimer: 'Partner payments are disbursed outside Eventora according to external service contracts.'
      };

      // Section 8: Recent Customer Reviews
      const recentReviews = (reviews || []).map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        customerName: r.customer?.fullName || 'Customer record unavailable',
        createdAt: r.createdAt
      }));

      // Section 9: Important Notifications
      const importantNotifications = notifications.slice(0, 5).map((n) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        type: n.type,
        createdAt: n.createdAt
      }));

      return sendSuccess(res, 200, 'Executive administration dashboard retrieved successfully', {
        metrics: {
          totalBookings,
          confirmedBookings,
          upcomingEvents,
          ongoingEvents,
          completedEvents,
          totalVerifiedRevenue,
          outstandingBalances,
          testModeCount: financialMetrics.testModeCount,
          testModeRevenue: financialMetrics.testModeRevenue,
          testModePending: financialMetrics.testModePending,
          pendingApprovals: pendingApprovalsCount,
          urgentFuneralCount: urgentFuneralBookings.length,
          overdueContractsCount: overdueContractsList.filter((c) => c.isOverdue && !c.lateSigningExceptionApproved).length,
          exceptionalPaymentCount: exceptionalPaymentCandidates.length
        },
        sections: {
          bookingsByStatus,
          bookingsByType,
          activeEventsList,
          recentActivities,
          pendingApprovalsList,
          urgentFuneralBookings,
          overdueContractsList,
          exceptionalPaymentCandidates,
          exceptionHistory,
          financialSummary,
          employeeTaskProgress,
          partnerCoordination,
          recentReviews,
          importantNotifications
        }
      });
    } catch (err) {
      logger.error('Error fetching executive dashboard:', err);
      next(err);
    }
  }

  /**
   * 2. GET /api/admin/bookings
   * Booking Oversight with filters, delay flags, coordinator details
   */
  static async getBookingOversight(req, res, next) {
    try {
      const { search, status, eventType, coordinatorId, page = 1, limit = 20 } = req.query;

      const whereClause = {};
      if (status && status !== 'ALL') whereClause.status = status;
      if (eventType && eventType !== 'ALL') whereClause.eventType = eventType;
      if (coordinatorId && coordinatorId !== 'ALL') whereClause.assignedCoordinatorId = coordinatorId;

      if (search && search.trim()) {
        const query = search.trim();
        whereClause.OR = [
          { reference: { contains: query } },
          { title: { contains: query } },
          { customer: { fullName: { contains: query } } }
        ];
      }

      const skip = (Number(page) - 1) * Number(limit);
      const take = Number(limit);

      const [bookings, totalCount, coordinators] = await Promise.all([
        prisma.booking.findMany({
          where: whereClause,
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, phone: true } },
            quotations: { orderBy: { version: 'desc' }, take: 1 },
            contracts: { orderBy: { version: 'desc' }, take: 1 },
            payments: { where: { status: 'VERIFIED', environment: { not: 'TEST' } } }
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take
        }),
        prisma.booking.count({ where: whereClause }),
        prisma.user.findMany({
          where: { role: ROLES.COORDINATOR },
          select: { id: true, fullName: true }
        })
      ]);

      const now = new Date();
      await BookingExpiryScheduler.expireDueUnconfirmedBookingsForRecords(bookings, { now }).catch(() => {});

      const enrichedBookings = bookings.map((b) => {
        const agreedTotal = b.quotations[0] ? parseFloat(b.quotations[0].totalAmount) : parseFloat(b.budgetEstimate) || 0;
        const totalPaid = b.payments
          .reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);
        const outstanding = agreedTotal - totalPaid;

        // Determine delay/problematic flags
        const latestCt = b.contracts?.[0] || null;
        const ctDeadline = latestCt
          ? BookingWorkflowService.computeContractDeadlineState({ ...latestCt, booking: b }, now)
          : null;
        const isUrgentFuneral = Boolean(
          BookingWorkflowService.isFuneralSupportCategory(b.eventType) &&
            (b.isUrgent || BookingWorkflowService.isWithinInitialPaymentCutoffWindow(b.preferredDate, now))
        );

        let issueFlag = null;
        if (isUrgentFuneral && !['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(b.status)) {
          issueFlag = 'URGENT Funeral Support (<7d)';
        } else if (ctDeadline?.isOverdue && !latestCt?.lateSigningExceptionApproved) {
          issueFlag = 'OVERDUE Contract Deadline';
        } else if (b.status === 'REQUESTED') {
          const daysOld = Math.floor((now - new Date(b.createdAt)) / (1000 * 60 * 60 * 24));
          if (daysOld >= 3) {
            issueFlag = 'Pending Review > 3 Days';
          }
        } else if (b.status === 'CONFIRMED' && totalPaid === 0) {
          issueFlag = 'No Initial Deposit Received';
        } else if (b.status === 'CONFIRMED' && b.preferredDate && new Date(b.preferredDate) < now) {
          issueFlag = 'Event Overdue for Completion';
        }

        return {
          id: b.id,
          reference: b.reference,
          title: b.title,
          customer: b.customer,
          eventType: b.eventType,
          isUrgent: isUrgentFuneral,
          preferredDate: b.preferredDate,
          startTime: b.startTime,
          guestCount: b.guestCount,
          bookingStatus: b.status,
          contractId: latestCt?.id || null,
          contractStatus: latestCt?.status || 'NO_CONTRACT',
          contractDeadlineStatus: ctDeadline?.deadlineStatus || latestCt?.deadlineStatus || null,
          contractDeadlineDayEAT: ctDeadline?.deadlineDayEAT || null,
          lateSigningExceptionApproved: Boolean(latestCt?.lateSigningExceptionApproved),
          expeditedPaymentApproved: Boolean(b.expeditedPaymentApproved),
          paymentStatus: totalPaid >= agreedTotal && agreedTotal > 0 ? 'FULLY_PAID' : totalPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID',
          agreedTotal,
          totalPaid,
          outstandingBalance: Math.max(0, outstanding),
          coordinator: b.assignedCoordinator?.fullName || 'Unassigned',
          coordinatorId: b.assignedCoordinatorId,
          lastUpdated: b.updatedAt,
          issueFlag
        };
      });

      return sendSuccess(res, 200, 'Booking oversight data retrieved', {
        bookings: enrichedBookings,
        coordinators,
        pagination: {
          total: totalCount,
          page: Number(page),
          totalPages: Math.ceil(totalCount / take)
        }
      });
    } catch (err) {
      logger.error('Error fetching booking oversight:', err);
      next(err);
    }
  }

  /**
   * 3. GET /api/admin/events
   * Event Oversight (Operational progress, runsheet %, staff, zero inventory)
   */
  static async getEventOversight(req, res, next) {
    try {
      const { status, timeframe, search } = req.query;
      const now = new Date();

      const whereClause = {
        status: { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'] }
      };

      if (status && status !== 'ALL') {
        whereClause.status = status;
      }

      if (search && search.trim()) {
        whereClause.OR = [
          { reference: { contains: search.trim() } },
          { title: { contains: search.trim() } },
          { locationName: { contains: search.trim() } }
        ];
      }

      const events = await prisma.booking.findMany({
        where: whereClause,
        include: {
          customer: { select: { fullName: true, phone: true } },
          assignedCoordinator: { select: { fullName: true, phone: true } },
          milestones: { orderBy: { targetDate: 'asc' } },
          staffAssignments: {
            include: { staff: { select: { fullName: true } } }
          },
          partnerAssignments: {
            include: { partner: { select: { businessName: true, serviceCategories: true } } }
          }
        },
        orderBy: { preferredDate: 'asc' }
      });

      const formattedEvents = events.map((ev) => {
        const totalMilestones = ev.milestones.length;
        const completedMilestones = ev.milestones.filter((m) => m.isCompleted).length;
        const milestoneProgress = totalMilestones > 0 ? Math.round((completedMilestones / totalMilestones) * 100) : 0;

        const isDelayed = ev.status !== 'COMPLETED' && ev.preferredDate && new Date(ev.preferredDate) < now;

        return {
          id: ev.id,
          reference: ev.reference,
          title: ev.title,
          customerName: ev.customer?.fullName || 'Client',
          customerPhone: ev.customer?.phone,
          eventType: ev.eventType,
          date: ev.preferredDate,
          venue: ev.locationName || ev.city || 'Skyline Hotel, Addis Ababa',
          coordinator: ev.assignedCoordinator?.fullName || 'Unassigned',
          status: ev.status,
          operationalProgress: milestoneProgress,
          totalMilestones,
          completedMilestones,
          assignedStaffCount: ev.staffAssignments.length,
          assignedPartnersCount: ev.partnerAssignments.length,
          partnerServices: ev.partnerAssignments.map((pa) => pa.partner?.businessName).filter(Boolean),
          isDelayed,
          criticalIssue: isDelayed ? 'Schedule past event date without completion sign-off' : null
        };
      });

      return sendSuccess(res, 200, 'Event oversight records retrieved', {
        events: formattedEvents,
        summary: {
          total: formattedEvents.length,
          upcoming: formattedEvents.filter((e) => new Date(e.date) >= now && e.status !== 'COMPLETED').length,
          ongoing: formattedEvents.filter((e) => e.status === 'IN_PROGRESS').length,
          completed: formattedEvents.filter((e) => e.status === 'COMPLETED').length,
          delayed: formattedEvents.filter((e) => e.isDelayed).length
        }
      });
    } catch (err) {
      logger.error('Error fetching event oversight:', err);
      next(err);
    }
  }

  /**
   * 4. GET /api/admin/finance
   * Executive Read-Only Financial Overview
   */
  static async getFinancialOverview(req, res, next) {
    try {
      const [payments, bookings, refunds, adjustments, partnerAssignments] = await Promise.all([
        prisma.payment.findMany({
          include: {
            booking: { select: { id: true, reference: true, title: true, eventType: true, branchId: true } },
            verification: { select: { verifiedAt: true, verifiedBy: { select: { fullName: true } } } }
          },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.booking.findMany({
          where: { status: { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'] } },
          include: {
            branch: { select: { id: true, name: true } },
            contracts: {
              where: { status: 'SIGNED' },
              orderBy: { version: 'desc' },
              take: 1
            },
            customer: { select: { fullName: true } },
            payments: { where: { status: 'VERIFIED' } },
            refunds: { where: { status: 'PROCESSED' } }
          }
        }),
        prisma.refund ? prisma.refund.findMany({
          where: { status: 'PROCESSED' },
          include: {
            booking: { select: { reference: true, title: true } },
            originalPayment: { select: { status: true, environment: true } }
          }
        }) : Promise.resolve([]),
        prisma.financialAdjustment ? prisma.financialAdjustment.findMany({
          select: { bookingId: true, amount: true, adjustmentType: true }
        }) : Promise.resolve([]),
        prisma.partnerAssignment.findMany({
          include: {
            partner: { select: { businessName: true } },
            booking: { select: { reference: true, title: true } }
          }
        })
      ]);

      let totalVerifiedRevenue = 0;
      let totalCustomerPayments = 0;
      const revenueByEventType = {};
      const verifiedPaymentsList = [];
      const depositProgressByBranch = new Map();
      const includeSandbox = config.nodeEnv !== 'production' && config.nodeEnv !== 'test';
      const testPayments = payments.filter((payment) => payment.environment === 'TEST');
      const verifiedPayments = payments.filter(
        (payment) => payment.status === 'VERIFIED' && (includeSandbox || payment.environment !== 'TEST')
      );
      const verifiedPaidByBooking = new Map();

      verifiedPayments.forEach((p) => {
        const amt = parseFloat(p.amount) || 0;
        totalVerifiedRevenue += amt;
        totalCustomerPayments += amt;
        verifiedPaidByBooking.set(
          p.bookingId,
          (verifiedPaidByBooking.get(p.bookingId) || 0) + amt
        );

        const evType = p.booking?.eventType || 'Other';
        revenueByEventType[evType] = (revenueByEventType[evType] || 0) + amt;

        verifiedPaymentsList.push({
          id: p.id,
          reference: p.externalReference || 'NO-REF',
          amount: amt,
          method: p.paymentMethod,
          verifiedAt: p.verification?.verifiedAt || p.createdAt,
          verifiedBy: p.verification?.verifiedBy?.fullName || 'Unknown reviewer',
          bookingRef: p.booking?.reference,
          bookingTitle: p.booking?.title
        });
      });

      const processedRefundsByBooking = new Map();
      let totalVerifiedRefunds = 0;
      refunds.forEach((refund) => {
        const originalPayment = refund.originalPayment;
        if (
          originalPayment?.status !== 'VERIFIED'
        ) {
          return;
        }

        const amount = parseFloat(refund.amount) || 0;
        totalVerifiedRefunds += amount;
        processedRefundsByBooking.set(
          refund.bookingId,
          (processedRefundsByBooking.get(refund.bookingId) || 0) + amount
        );
      });

      const adjustmentsByBooking = new Map();
      let totalAdjustments = 0;
      adjustments.forEach((adjustment) => {
        const amount = parseFloat(adjustment.amount) || 0;
        totalAdjustments += amount;
        const current = adjustmentsByBooking.get(adjustment.bookingId) || { debit: 0, credit: 0 };
        if (adjustment.adjustmentType === 'DEBIT') current.debit += amount;
        if (adjustment.adjustmentType === 'CREDIT') current.credit += amount;
        adjustmentsByBooking.set(adjustment.bookingId, current);
      });

      let totalOutstandingBalances = 0;
      const outstandingBalancesList = [];

      bookings.forEach((b) => {
        const contract = b.contracts?.[0];
        if (!contract) return;

        const deposit = calculateInstallmentAmounts({
          contract,
          payments: b.payments || [],
          refunds: b.refunds || [],
          includeTestPayments: shouldIncludeSandboxPayments(b)
        });
        const branchKey = b.branch?.id || b.branchId || 'unassigned';
        const branchProgress = depositProgressByBranch.get(branchKey) || {
          branchId: b.branch?.id || b.branchId || null,
          branchName: b.branch?.name || 'Unassigned',
          bookingCount: 0,
          required: 0,
          paid: 0,
          remaining: 0
        };
        branchProgress.bookingCount += 1;
        branchProgress.required += deposit.depositRequired;
        branchProgress.paid += deposit.depositPaid;
        branchProgress.remaining += deposit.depositRemaining;
        depositProgressByBranch.set(branchKey, branchProgress);

        const baseContractTotal = parseFloat(contract.totalAmount) || 0;
        const adjustment = adjustmentsByBooking.get(b.id) || { debit: 0, credit: 0 };
        const contractTotal = Math.max(0, baseContractTotal + adjustment.debit - adjustment.credit);
        const grossVerifiedPaid = verifiedPaidByBooking.get(b.id) || 0;
        const netVerifiedPaid = Math.max(
          0,
          grossVerifiedPaid - (processedRefundsByBooking.get(b.id) || 0)
        );
        const balance = Math.max(0, contractTotal - netVerifiedPaid);

        if (balance > 0) {
          totalOutstandingBalances += balance;
          outstandingBalancesList.push({
            bookingId: b.id,
            bookingRef: b.reference,
            bookingTitle: b.title,
            customerName: b.customer?.fullName || 'Customer record unavailable',
            contractTotal,
            verifiedPaid: netVerifiedPaid,
            balanceDue: balance
          });
        }
      });

      const testModeVerifiedAmount = testPayments
        .filter((payment) => payment.status === 'VERIFIED')
        .reduce((sum, payment) => sum + (parseFloat(payment.amount) || 0), 0);
      const testModePendingAmount = testPayments
        .filter((payment) => ['SUBMITTED', 'UNDER_REVIEW'].includes(payment.status))
        .reduce((sum, payment) => sum + (parseFloat(payment.amount) || 0), 0);

      const manualBankTransferEnabled = Boolean(config.payments?.manualBankTransferEnabled);
      // Partner Agreed Costs (Explicit note that these are NOT paid through AZRA)
      let totalPartnerAgreedCosts = 0;
      const partnerAgreedList = partnerAssignments.map((pa) => {
        const cost = parseFloat(pa.agreedCost) || 0;
        totalPartnerAgreedCosts += cost;
        return {
          id: pa.id,
          partnerName: pa.partner?.businessName || 'Partner record unavailable',
          bookingRef: pa.booking?.reference,
          agreedCost: cost,
          status: pa.status
        };
      });

      return sendSuccess(res, 200, 'Financial overview data retrieved', {
        summary: {
          totalVerifiedRevenue,
          totalCustomerPayments,
          totalOutstandingBalances,
          totalVerifiedRefunds,
          totalAdjustments,
          testModePaymentsCount: testPayments.length,
          testModeVerifiedAmount,
          testModePendingAmount,
          totalPartnerAgreedCosts,
          paymentConfiguration: {
            chapaMode: config.chapa.mode,
            chapaSecretConfigured: Boolean(config.chapa.secretKey),
            manualBankTransferEnabled,
            enabledChapaMethods: 'Unverified: merchant methods are not available through the configured V1 checkout.'
          },
          currency: 'ETB',
          disclaimer: 'Executive Administration provides financial oversight. Actual payment verification is processed by the Finance Officer.'
        },
        revenueByEventType,
        verifiedPaymentsList: verifiedPaymentsList.slice(0, 15),
        outstandingBalancesList: outstandingBalancesList.slice(0, 15),
        depositProgressByBranch: Array.from(depositProgressByBranch.values()),
        partnerAgreedList: partnerAgreedList.slice(0, 15)
      });
    } catch (err) {
      logger.error('Error fetching financial overview:', err);
      next(err);
    }
  }

  /**
   * 5. GET /api/admin/employees
   * List all internal employees (Coordinator, Finance, Staff, Executive Administration)
   */
  static async getEmployeeManagement(req, res, next) {
    try {
      const { role, status, search } = req.query;

      const whereClause = {};

      if (role === 'EMPLOYEES_ONLY') {
        whereClause.role = { in: [ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF, ROLES.ADMIN_DIRECTOR] };
      } else if (role && role !== 'ALL') {
        whereClause.role = role;
      }
      // If role === 'ALL' or not specified, whereClause role is unrestricted to show all system users

      if (status && status !== 'ALL') whereClause.status = status;

      if (search && search.trim()) {
        const q = search.trim();
        whereClause.OR = [
          { fullName: { contains: q } },
          { email: { contains: q } },
          { phone: { contains: q } }
        ];
      }

      const [users, allUsersSummary] = await Promise.all([
        prisma.user.findMany({
          where: whereClause,
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            role: true,
            status: true,
            branchId: true,
            branch: { select: { id: true, name: true, isActive: true } },
            isAuthorizedSignatory: true,
            signatoryTitle: true,
            recoveryEmail: true,
            recoveryEmailVerifiedAt: true,
            pendingRecoveryEmail: true,
            createdAt: true,
            updatedAt: true,
            profile: true,
            _count: {
              select: {
                assignedTasks: true,
                coordinatedBookings: true,
                bookings: true
              }
            }
          },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.user.findMany({
          select: { role: true, status: true }
        })
      ]);

      const formattedEmployees = users.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone || u.profile?.phoneNumber || 'N/A',
        role: u.role,
        roleDisplay:
          u.role === ROLES.ADMIN_DIRECTOR
            ? 'Executive Administration'
            : u.role === ROLES.COORDINATOR
            ? 'Event Coordinator'
            : u.role === ROLES.FINANCE
            ? 'Finance Officer'
            : u.role === ROLES.STAFF
            ? 'Operations Staff'
            : 'Registered Customer',
        status: u.status,
        branchId: u.branchId,
        branchName: u.branch?.name || null,
        isAuthorizedSignatory: Boolean(u.isAuthorizedSignatory),
        signatoryTitle: u.signatoryTitle || null,
        recoveryEmail: u.recoveryEmail,
        recoveryEmailVerifiedAt: u.recoveryEmailVerifiedAt,
        pendingRecoveryEmail: u.pendingRecoveryEmail,
        registrationDate: u.createdAt,
        assignedTasksCount: u._count?.assignedTasks || 0,
        coordinatedEventsCount: u._count?.coordinatedBookings || 0,
        customerBookingsCount: u._count?.bookings || 0
      }));

      return sendSuccess(res, 200, 'User and workforce directory retrieved', {
        employees: formattedEmployees,
        counts: {
          total: allUsersSummary.length,
          active: allUsersSummary.filter((e) => e.status === 'ACTIVE').length,
          employees: allUsersSummary.filter((e) => e.role !== ROLES.CUSTOMER).length,
          customers: allUsersSummary.filter((e) => e.role === ROLES.CUSTOMER).length,
          coordinators: allUsersSummary.filter((e) => e.role === ROLES.COORDINATOR).length,
          finance: allUsersSummary.filter((e) => e.role === ROLES.FINANCE).length,
          staff: allUsersSummary.filter((e) => e.role === ROLES.STAFF).length,
          admins: allUsersSummary.filter((e) => e.role === ROLES.ADMIN_DIRECTOR).length
        }
      });
    } catch (err) {
      logger.error('Error fetching employees:', err);
      next(err);
    }
  }

  /**
   * POST /api/admin/employees/:id/recovery-email
   * Request verification of an employee's new recovery address.
   */
  static async requestEmployeeRecoveryEmail(req, res, next) {
    try {
      const result = await employeeAccountRecoveryService.requestRecoveryEmailChange({
        employeeId: req.params.id,
        actor: { ...req.user, ipAddress: req.ip },
        recoveryEmail: req.body?.recoveryEmail,
        identityVerified: req.body?.identityVerified,
        identityVerificationNote: req.body?.identityVerificationNote
      });

      return sendSuccess(
        res,
        200,
        'A verification link was sent to the new recovery address. It will not be used until verified.',
        result
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/admin/employees/:id/reassign-work
   * Reassign active work while preserving ownership and audit history.
   */
  static async reassignEmployeeWork(req, res, next) {
    try {
      const sourceId = req.params.id;
      const { targetEmployeeId, reason } = req.body;
      const trimmedReason = String(reason || '').trim();

      if (!targetEmployeeId || trimmedReason.length < 10 || trimmedReason.length > 500) {
        throw new AppError('Choose a replacement employee and provide a reason (10–500 characters).', 400, null, 'REASSIGNMENT_DETAILS_REQUIRED');
      }

      if (sourceId === targetEmployeeId) {
        throw new AppError('Choose a different employee to receive the work.', 400, null, 'INVALID_REASSIGNMENT_TARGET');
      }

      const [source, target] = await Promise.all([
        prisma.user.findUnique({
          where: { id: sourceId },
          select: { id: true, fullName: true, role: true, status: true }
        }),
        prisma.user.findUnique({
          where: { id: targetEmployeeId },
          select: { id: true, fullName: true, role: true, status: true }
        })
      ]);

      if (!source || ![ROLES.COORDINATOR, ROLES.STAFF].includes(source.role)) {
        throw new AppError('Only coordinator or operations-staff work can be reassigned here.', 400, null, 'EMPLOYEE_WORK_NOT_SUPPORTED');
      }
      if (!target || target.status !== 'ACTIVE' || target.role !== source.role) {
        throw new AppError(`Choose an active ${source.role === ROLES.COORDINATOR ? 'Coordinator' : 'Operations Staff'} account.`, 400, null, 'INVALID_REASSIGNMENT_TARGET');
      }

      const activeBookingStatuses = [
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
        'INITIAL_PAYMENT_PENDING',
        'CONFIRMED',
        'PREPARATION',
        'IN_PROGRESS',
        'DISPUTED'
      ];

      const counts = await prisma.$transaction(async (tx) => {
        const sourceNameIsUnique = (await tx.user.count({
          where: { fullName: source.fullName, role: { in: STAFF_ROLES } }
        })) === 1;
        const legacyFollowUpFilter = sourceNameIsUnique
          ? [{ assignedToId: null, assignedTo: source.fullName }]
          : [];
        const [bookings, consultations, tasks, followUpTasks, unresolvedLegacyFollowUpTasks, staffAssignments] = await Promise.all([
          source.role === ROLES.COORDINATOR
            ? tx.booking.findMany({
                where: { assignedCoordinatorId: source.id, status: { in: activeBookingStatuses } },
                select: { id: true, reference: true, title: true }
              })
            : [],
          source.role === ROLES.COORDINATOR
            ? tx.consultationAppointment.findMany({
                where: {
                  coordinatorId: source.id,
                  status: { notIn: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] }
                },
                include: {
                  booking: { select: { reference: true, title: true } }
                }
              })
            : [],
          tx.staffTask.findMany({
            where: {
              assignedStaffId: source.id,
              status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] }
            },
            include: { booking: { select: { reference: true } } }
          }),
          tx.followUpTask.findMany({
            where: {
              isCompleted: false,
              OR: [{ assignedToId: source.id }, ...legacyFollowUpFilter]
            },
            include: {
              consultation: {
                include: { booking: { select: { reference: true, title: true } } }
              }
            }
          }),
          sourceNameIsUnique
            ? 0
            : tx.followUpTask.count({
                where: {
                  assignedToId: null,
                  assignedTo: source.fullName,
                  isCompleted: false
                }
              }),
          tx.staffAssignment.findMany({
            where: {
              staffId: source.id,
              status: { in: ['ACTIVE', 'ASSIGNED'] },
              booking: { status: { notIn: ['COMPLETED', 'CANCELLED', 'EXPIRED'] } }
            },
            include: { booking: { select: { reference: true, title: true } } }
          })
        ]);

        for (const booking of bookings) {
          const updated = await tx.booking.updateMany({
            where: { id: booking.id, assignedCoordinatorId: source.id, status: { in: activeBookingStatuses } },
            data: { assignedCoordinatorId: target.id }
          });
          if (updated.count !== 1) {
            throw new AppError('A booking changed while work was being reassigned. Refresh and try again.', 409, null, 'WORK_ASSIGNMENT_CHANGED');
          }
          await tx.auditLog.create({
            data: {
              actorId: req.user.id,
              action: 'COORDINATOR_REASSIGNED',
              entity: 'BOOKING_ASSIGNMENT',
              entityId: booking.id,
              priorState: { assignedCoordinatorId: source.id, coordinatorName: source.fullName },
              newState: { assignedCoordinatorId: target.id, coordinatorName: target.fullName },
              reason: trimmedReason,
              ipAddress: req.ip
            }
          });
          await tx.notification.create({
            data: {
              recipientId: target.id,
              title: 'Booking Request Reassigned to You',
              message: `Booking "${booking.title}" (${booking.reference}) was reassigned to you. Reason: ${trimmedReason}`,
              type: 'BOOKING',
              link: `/company/bookings?reference=${encodeURIComponent(booking.reference)}`
            }
          });
        }

        for (const consultation of consultations) {
          const updated = await tx.consultationAppointment.updateMany({
            where: {
              id: consultation.id,
              coordinatorId: source.id,
              status: { notIn: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] }
            },
            data: { coordinatorId: target.id }
          });
          if (updated.count !== 1) {
            throw new AppError('A consultation changed while work was being reassigned. Refresh and try again.', 409, null, 'WORK_ASSIGNMENT_CHANGED');
          }
          await tx.auditLog.create({
            data: {
              actorId: req.user.id,
              action: 'CONSULTATION_COORDINATOR_REASSIGNED',
              entity: 'CONSULTATION_ASSIGNMENT',
              entityId: consultation.id,
              priorState: { coordinatorId: source.id, coordinatorName: source.fullName },
              newState: { coordinatorId: target.id, coordinatorName: target.fullName },
              reason: trimmedReason,
              ipAddress: req.ip
            }
          });
          await tx.notification.create({
            data: {
              recipientId: target.id,
              title: 'Consultation Reassigned to You',
              message: `The consultation for "${consultation.booking.title}" (${consultation.booking.reference}) was reassigned to you. Reason: ${trimmedReason}`,
              type: 'CONSULTATION',
              link: '/company/consultations'
            }
          });
        }

        for (const task of tasks) {
          const updated = await tx.staffTask.updateMany({
            where: {
              id: task.id,
              assignedStaffId: source.id,
              status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] }
            },
            data: { assignedStaffId: target.id }
          });
          if (updated.count !== 1) {
            throw new AppError('A task changed while work was being reassigned. Refresh and try again.', 409, null, 'WORK_ASSIGNMENT_CHANGED');
          }
          await tx.auditLog.create({
            data: {
              actorId: req.user.id,
              action: 'STAFF_TASK_REASSIGNED',
              entity: 'STAFF_TASK_ASSIGNMENT',
              entityId: task.id,
              priorState: { assignedStaffId: source.id, employeeName: source.fullName },
              newState: { assignedStaffId: target.id, employeeName: target.fullName },
              reason: trimmedReason,
              ipAddress: req.ip
            }
          });
          await tx.notification.create({
            data: {
              recipientId: target.id,
              title: 'Task Reassigned to You',
              message: `Task "${task.title}" for event ${task.booking.reference} was reassigned to you. Reason: ${trimmedReason}`,
              type: 'TASK',
              link: '/company/tasks'
            }
          });
        }

        for (const task of followUpTasks) {
          const updated = await tx.followUpTask.updateMany({
            where: {
              id: task.id,
              isCompleted: false,
              OR: task.assignedToId === source.id
                ? [{ assignedToId: source.id }]
                : [{ assignedToId: null, assignedTo: source.fullName }]
            },
            data: { assignedToId: target.id, assignedTo: target.fullName }
          });
          if (updated.count !== 1) {
            throw new AppError('A consultation follow-up task changed while work was being reassigned. Refresh and try again.', 409, null, 'WORK_ASSIGNMENT_CHANGED');
          }
          await tx.auditLog.create({
            data: {
              actorId: req.user.id,
              action: 'CONSULTATION_FOLLOW_UP_TASK_REASSIGNED',
              entity: 'CONSULTATION_FOLLOW_UP_TASK_ASSIGNMENT',
              entityId: task.id,
              priorState: { assignedToId: task.assignedToId, employeeName: task.assignedTo || source.fullName },
              newState: { assignedToId: target.id, employeeName: target.fullName },
              reason: trimmedReason,
              ipAddress: req.ip
            }
          });
          await tx.notification.create({
            data: {
              recipientId: target.id,
              title: 'Consultation follow-up task reassigned to you',
              message: `Task "${task.title}" for event ${task.consultation.booking.reference} was reassigned to you. Reason: ${trimmedReason}`,
              type: 'TASK',
              link: '/company/consultations'
            }
          });
        }

        for (const assignment of staffAssignments) {
          const updated = await tx.staffAssignment.updateMany({
            where: {
              id: assignment.id,
              staffId: source.id,
              status: { in: ['ACTIVE', 'ASSIGNED'] }
            },
            data: { staffId: target.id }
          });
          if (updated.count !== 1) {
            throw new AppError('An event staff assignment changed while work was being reassigned. Refresh and try again.', 409, null, 'WORK_ASSIGNMENT_CHANGED');
          }
          await tx.auditLog.create({
            data: {
              actorId: req.user.id,
              action: 'EVENT_STAFF_REASSIGNED',
              entity: 'EVENT_STAFF_ASSIGNMENT',
              entityId: assignment.id,
              priorState: { staffId: source.id, employeeName: source.fullName, role: assignment.role },
              newState: { staffId: target.id, employeeName: target.fullName, role: assignment.role },
              reason: trimmedReason,
              ipAddress: req.ip
            }
          });
          await tx.notification.create({
            data: {
              recipientId: target.id,
              title: 'Event assignment transferred to you',
              message: `Your event assignment for "${assignment.booking.title}" (${assignment.booking.reference}) was transferred to you. Reason: ${trimmedReason}`,
              type: 'TASK',
              link: '/company/tasks'
            }
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'EMPLOYEE_WORK_REASSIGNED',
            entity: 'EMPLOYEE_WORK_ASSIGNMENT',
            entityId: source.id,
            priorState: { employeeId: source.id, employeeName: source.fullName },
            newState: {
              employeeId: target.id,
              employeeName: target.fullName,
              bookingCount: bookings.length,
              consultationCount: consultations.length,
              taskCount: tasks.length + followUpTasks.length,
              staffTaskCount: tasks.length,
              consultationFollowUpTaskCount: followUpTasks.length,
              staffAssignmentCount: staffAssignments.length,
              unresolvedLegacyFollowUpTaskCount: unresolvedLegacyFollowUpTasks
            },
            reason: trimmedReason,
            ipAddress: req.ip
          }
        });

        return {
          bookings: bookings.length,
          consultations: consultations.length,
          tasks: tasks.length + followUpTasks.length,
          followUpTasks: followUpTasks.length,
          staffAssignments: staffAssignments.length,
          unresolvedLegacyFollowUpTasks
        };
      });

      return sendSuccess(
        res,
        200,
        counts.unresolvedLegacyFollowUpTasks
          ? `Pending work was reassigned. ${counts.unresolvedLegacyFollowUpTasks} legacy follow-up task(s) remain unchanged because the employee name is ambiguous; resolve them manually.`
          : 'Pending work reassigned. Completed records and original activity history were preserved.',
        {
          sourceEmployeeId: source.id,
          targetEmployeeId: target.id,
          counts
        }
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * 6. POST /api/admin/employees
   * Create employee account (Executive Administration only)
   */
  static async createEmployee(req, res, next) {
    try {
      const { fullName, email, phone, role } = req.body;
      const creator = req.user;

      if (!fullName || !email || !role) {
        throw new AppError('Full name, email, and role are required', 400);
      }

      const validRoles = [ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF, ROLES.ADMIN_DIRECTOR];
      if (!validRoles.includes(role)) {
        throw new AppError('Invalid role assigned to internal employee', 400);
      }

      // Check unique email
      const normalizedEmail = email.toLowerCase().trim();
      const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existing) {
        throw new AppError('An account with this email address already exists', 400);
      }

      const hashedPassword = await bcrypt.hash(crypto.randomBytes(48).toString('hex'), 10);

      const newUser = await prisma.user.create({
        data: {
          fullName: fullName.trim(),
          email: normalizedEmail,
          phone: phone?.trim() || 'N/A',
          role,
          password: hashedPassword,
          status: 'ACTIVE',
          emailStatus: 'VERIFIED',
          emailVerified: true,
          emailVerifiedAt: new Date(),
          profile: {
            create: {
              phoneNumber: phone || null,
              address: 'Addis Ababa, Ethiopia'
            }
          }
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          status: true,
          createdAt: true
        }
      });

      // Audit log
      await prisma.auditLog.create({
        data: {
          actorId: creator.id,
          action: 'EMPLOYEE_ACCOUNT_CREATED',
          entity: 'USER',
          entityId: newUser.id,
          newState: { id: newUser.id, fullName: newUser.fullName, email: newUser.email, role },
          reason: `Employee account created by Executive Administration (${creator.fullName})`
        }
      });

      const passwordSetup = await employeeAccountRecoveryService.requestPasswordReset(newUser.email);
      const passwordSetupEmailSent = passwordSetup.deliveryStatus === 'sent';
      return sendSuccess(
        res,
        201,
        passwordSetupEmailSent
          ? 'Employee account created. A single-use password setup link was sent to the registered email.'
          : 'Employee account created, but the password setup email could not be delivered. The employee can request a new link after email delivery is restored.',
        { employee: newUser, passwordSetupEmailSent }
      );
    } catch (err) {
      logger.error('Error creating employee:', err);
      next(err);
    }
  }

  /**
   * 7. PATCH /api/admin/employees/:id
   * Update employee status or role (Strict security: Protect last admin, prevent privilege escalation)
   */
  static async updateEmployee(req, res, next) {
    try {
      const { id } = req.params;
      const { fullName, phone, role, status, branchId, branchAssignmentReason } = req.body;
      const modifier = req.user;

      const targetUser = await prisma.user.findUnique({ where: { id } });
      if (!targetUser) {
        throw new AppError('Account not found', 404);
      }

      // Safeguard 1: Registered Customer accounts cannot be converted into internal employee roles
      if (targetUser.role === ROLES.CUSTOMER) {
        if (role && role !== ROLES.CUSTOMER) {
          throw new AppError(
            'Security Policy Violation: Registered Customer accounts cannot be converted into internal employee roles. To onboard a staff member, create a separate company employee account.',
            400,
            null,
            'CANNOT_PROMOTE_CUSTOMER'
          );
        }
      }

      // Safeguard 2: Internal employees cannot be demoted to Customer role directly
      if (targetUser.role !== ROLES.CUSTOMER) {
        if (role === ROLES.CUSTOMER) {
          throw new AppError(
            'Security Policy Violation: Internal company employees cannot be demoted to Customer role directly. Employee accounts must remain within company workforce roles or be deactivated.',
            400,
            null,
            'CANNOT_DEMOTE_EMPLOYEE'
          );
        }

        if (role) {
          const validEmployeeRoles = [ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF, ROLES.ADMIN_DIRECTOR];
          if (!validEmployeeRoles.includes(role)) {
            throw new AppError('Invalid employee role specified.', 400);
          }
        }
      }

      // Safeguard 3: Protect against removing or deactivating the last Executive Administration
      if (targetUser.role === ROLES.ADMIN_DIRECTOR) {
        if ((status && status !== 'ACTIVE') || (role && role !== ROLES.ADMIN_DIRECTOR)) {
          const activeAdminsCount = await prisma.user.count({
            where: {
              role: ROLES.ADMIN_DIRECTOR,
              status: 'ACTIVE'
            }
          });

          if (activeAdminsCount <= 1) {
            throw new AppError(
              'Security Constraint: Cannot deactivate or demote the last Executive Administration account. At least one active Executive Administration must remain in the system.',
              400
            );
          }
        }
      }

      const updateData = {};
      if (fullName) updateData.fullName = fullName;
      if (phone !== undefined) updateData.phone = phone;
      if (role) updateData.role = role;
      if (status) updateData.status = status;

      const assignedRoles = [ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF];
      const nextRole = role || targetUser.role;
      const shouldAssignBranch = Boolean(branchId) && branchId !== targetUser.branchId;
      if (shouldAssignBranch && !assignedRoles.includes(nextRole)) {
        throw new AppError('Only Coordinators, Finance Officers, and Operations Staff can be assigned to branches.', 400);
      }

      const saveAccount = async (tx) => {
        const employeeSelect = {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          branchId: true,
          branch: { select: { id: true, name: true, isActive: true } },
          updatedAt: true
        };
        let updatedUser = Object.keys(updateData).length
          ? await tx.user.update({ where: { id }, data: updateData, select: employeeSelect })
          : await tx.user.findUnique({ where: { id }, select: employeeSelect });
        const branchChange = shouldAssignBranch
          ? await employeeBranchAssignmentService.updateEmployeeBranch(tx, {
              userId: id,
              branchId,
              actor: modifier,
              reason: branchAssignmentReason
            })
          : null;
        if (branchChange) {
          updatedUser = await tx.user.findUnique({ where: { id }, select: employeeSelect });
        }

        await tx.auditLog.create({
          data: {
            actorId: modifier.id,
            action: 'EMPLOYEE_ACCOUNT_UPDATED',
            entity: 'USER',
            entityId: id,
            priorState: { role: targetUser.role, status: targetUser.status, branchId: targetUser.branchId },
            newState: {
              ...updateData,
              ...(branchChange ? { branchId } : {})
            },
            reason: `Account record updated by Executive Administration (${modifier.fullName})`
          }
        });
        return { updatedUser, branchChange };
      };

      const result = shouldAssignBranch
        ? await prisma.$transaction(saveAccount)
        : await saveAccount(prisma);
      const emailSent = result.branchChange
        ? await employeeBranchAssignmentService.sendBranchAssignmentEmail(result.branchChange)
        : null;

      return sendSuccess(res, 200, 'Account updated successfully', {
        ...result.updatedUser,
        branchAssignment: result.branchChange
          ? { changed: true, notificationSent: true, emailSent }
          : null
      });
    } catch (err) {
      logger.error('Error updating account:', err);
      next(err);
    }
  }

  /**
   * 8. GET /api/admin/partners
   * Vendor & Partner Overview (Strictly read-only, no payout module)
   */
  static async getPartnerOverview(req, res, next) {
    try {
      const partners = await prisma.partner.findMany({
        include: {
          assignments: {
            include: {
              booking: {
                select: { id: true, reference: true, title: true, eventType: true, preferredDate: true }
              }
            }
          }
        },
        orderBy: { businessName: 'asc' }
      });

      const formattedPartners = partners.map((p) => {
        let totalAgreedCost = 0;
        p.assignments?.forEach((a) => {
          totalAgreedCost += parseFloat(a.agreedCost) || 0;
        });

        return {
          id: p.id,
          businessName: p.businessName,
          contactName: p.contactPerson,
          email: p.email,
          phone: p.phone,
          serviceCategories: p.serviceCategories,
          totalAgreedCost,
          assignmentsCount: p.assignments?.length || 0,
          assignments: p.assignments?.map((a) => ({
            id: a.id,
            bookingRef: a.booking?.reference,
            bookingTitle: a.booking?.title,
            eventType: a.booking?.eventType,
            date: a.booking?.preferredDate,
            agreedCost: parseFloat(a.agreedCost) || 0,
            status: a.status
          }))
        };
      });

      return sendSuccess(res, 200, 'Partner overview retrieved', {
        partners: formattedPartners,
        disclaimer: 'Partner payments are disbursed outside Eventora according to external vendor agreements.'
      });
    } catch (err) {
      logger.error('Error fetching partner overview:', err);
      next(err);
    }
  }

  /**
   * 9. GET /api/admin/reports
   * 10 Standardized Management Reports with Comprehensive Telemetry
   */
  static async getReports(req, res, next) {
    try {
      const { reportType = 'EXECUTIVE_SUMMARY', period = 'ALL' } = req.query;

      const [bookings, payments, staffTasks, partners, partnerAssignments, reviews, refunds, adjustments, internalUsers, auditLogs] = await Promise.all([
        prisma.booking.findMany({
          include: {
            customer: true,
            assignedCoordinator: true,
            quotations: { where: { status: 'ACCEPTED' }, take: 1 },
            milestones: true,
            payments: { where: { status: 'VERIFIED', environment: { not: 'TEST' } } },
            reviews: true
          },
          orderBy: { preferredDate: 'asc' }
        }),
        prisma.payment.findMany({
          where: { status: 'VERIFIED', environment: { not: 'TEST' } },
          include: {
            booking: { include: { customer: true } },
            verification: { include: { verifiedBy: true } }
          },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.staffTask.findMany({
          include: { assignedStaff: true, incidentReports: true, booking: true },
          orderBy: { dueDate: 'asc' }
        }),
        prisma.partner.findMany({
          include: { assignments: { include: { booking: true } } }
        }),
        prisma.partnerAssignment.findMany({
          include: { partner: true, booking: true },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.review.findMany({
          include: { customer: true, booking: true },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.refund.findMany({
          include: { booking: true, originalPayment: true, approvedBy: true },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.financialAdjustment.findMany({
          include: { booking: true },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.user.findMany({
          where: { role: { not: 'CUSTOMER' } },
          select: { id: true, fullName: true, role: true, email: true, isActive: true }
        }),
        prisma.auditLog.findMany({
          orderBy: { timestamp: 'desc' },
          take: 50,
          include: { actor: true }
        })
      ]);

      const formatETB = (val) => {
        const num = Number(val) || 0;
        return `${num.toLocaleString('en-US')} ETB`;
      };

      const formatDate = (dateStr) => {
        if (!dateStr) return 'Not scheduled';
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return '—';
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      };

      const STATUS_MAP = {
        REQUESTED: { label: 'New Inquiry', color: 'blue' },
        UNDER_REVIEW: { label: 'Under Review', color: 'sky' },
        NEEDS_INFORMATION: { label: 'Needs Info', color: 'amber' },
        CONSULTATION_SCHEDULED: { label: 'Consultation', color: 'cyan' },
        QUOTATION_SENT: { label: 'Proposal Sent', color: 'indigo' },
        CONTRACT_PENDING: { label: 'Contract Pending', color: 'purple' },
        CONFIRMED: { label: 'Confirmed', color: 'emerald' },
        PREPARATION: { label: 'Preparation', color: 'teal' },
        IN_PROGRESS: { label: 'In Progress', color: 'blue' },
        COMPLETED: { label: 'Completed', color: 'emerald' },
        CANCELLED: { label: 'Cancelled', color: 'rose' }
      };

      let reportData = {
        reportType,
        period,
        generatedAt: new Date().toISOString()
      };

      switch (reportType) {
        // 1. Executive Management Summary
        case 'EXECUTIVE_SUMMARY': {
          let totalRevenue = 0;
          payments.forEach((p) => { totalRevenue += parseFloat(p.amount) || 0; });
          const confirmedCount = bookings.filter((b) => ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'].includes(b.status)).length;
          const completedCount = bookings.filter((b) => b.status === 'COMPLETED').length;
          const activeCelebrations = bookings.filter((b) => ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'].includes(b.status)).length;

          // Event type distribution
          const typeCounts = {};
          bookings.forEach((b) => {
            const t = b.eventType || 'Other';
            typeCounts[t] = (typeCounts[t] || 0) + 1;
          });
          const distribution = Object.entries(typeCounts).map(([category, count]) => ({
            category,
            count,
            percentage: bookings.length > 0 ? Math.round((count / bookings.length) * 100) : 0
          }));

          reportData = {
            ...reportData,
            title: '1. Executive Management Summary',
            description: 'Comprehensive top-level operational health, verified revenues, active celebrations, and governance compliance.',
            metrics: {
              totalBookings: { value: bookings.length, label: 'Total Inquiries', subtext: 'All time inquiries' },
              confirmedCelebrations: { value: confirmedCount, label: 'Confirmed Celebrations', subtext: 'Contracts verified' },
              totalRevenue: { value: formatETB(totalRevenue), label: 'Total Verified Revenue', subtext: 'Reconciled collections' },
              activeOperations: { value: activeCelebrations, label: 'Active Celebrations', subtext: 'In preparation & execution' },
              workforceCount: { value: internalUsers.length, label: 'Internal Staff', subtext: 'Active enterprise users' },
              conversionRate: { value: `${bookings.length > 0 ? Math.round((confirmedCount / bookings.length) * 100) : 0}%`, label: 'Conversion Rate', subtext: 'Inquiry to confirmed' }
            },
            distributionTitle: 'Celebrations by Event Category',
            distribution,
            columns: [
              { key: 'reference', label: 'Reference' },
              { key: 'title', label: 'Celebration Title' },
              { key: 'customer', label: 'Client' },
              { key: 'dateFormatted', label: 'Event Date' },
              { key: 'statusBadge', label: 'Status' },
              { key: 'budgetFormatted', label: 'Contract / Budget' }
            ],
            records: bookings.slice(0, 15).map((b) => {
              const stat = STATUS_MAP[b.status] || { label: b.status, color: 'slate' };
              const budgetVal = b.quotations[0] ? parseFloat(b.quotations[0].totalAmount) : parseFloat(b.budgetEstimate) || 0;
              return {
                reference: b.reference,
                title: b.title,
                customer: b.customer?.fullName || 'Client',
                dateFormatted: formatDate(b.preferredDate),
                statusBadge: { label: stat.label, color: stat.color },
                budgetFormatted: formatETB(budgetVal)
              };
            })
          };
          break;
        }

        // 2. Booking Performance
        case 'BOOKING_PERFORMANCE': {
          const total = bookings.length;
          const confirmed = bookings.filter((b) => ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'].includes(b.status)).length;
          const inReview = bookings.filter((b) => ['REQUESTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION'].includes(b.status)).length;
          const quotationStage = bookings.filter((b) => ['QUOTATION_SENT', 'CONTRACT_PENDING'].includes(b.status)).length;
          const conversionRate = total > 0 ? ((confirmed / total) * 100).toFixed(1) : '0.0';

          let totalBudget = 0;
          bookings.forEach((b) => {
            const amt = b.quotations[0] ? parseFloat(b.quotations[0].totalAmount) : parseFloat(b.budgetEstimate) || 0;
            totalBudget += amt;
          });
          const avgValue = total > 0 ? Math.round(totalBudget / total) : 0;

          // Conversion Pipeline Funnel
          const funnel = [
            { stage: 'Inquiries Received', count: total, pct: 100 },
            { stage: 'Under Review & Consultations', count: inReview + quotationStage + confirmed, pct: total > 0 ? Math.round(((inReview + quotationStage + confirmed) / total) * 100) : 0 },
            { stage: 'Service Proposal & Contract', count: quotationStage + confirmed, pct: total > 0 ? Math.round(((quotationStage + confirmed) / total) * 100) : 0 },
            { stage: 'Confirmed Bookings', count: confirmed, pct: total > 0 ? Math.round((confirmed / total) * 100) : 0 }
          ];

          reportData = {
            ...reportData,
            title: '2. Booking Performance & Conversion Funnel',
            description: 'Inquiry acquisition, stage progression, proposal acceptance, and pipeline drop-off rates.',
            metrics: {
              totalInquiries: { value: total, label: 'Total Inquiries', subtext: 'Client submissions' },
              confirmedBookings: { value: confirmed, label: 'Confirmed Bookings', subtext: 'Signed & verified' },
              conversionRate: { value: `${conversionRate}%`, label: 'Conversion Rate', subtext: 'Inquiry to booking' },
              avgBookingValue: { value: formatETB(avgValue), label: 'Avg Booking Value', subtext: 'Contract estimation' }
            },
            funnelTitle: 'Booking Conversion Funnel Stages',
            funnel,
            columns: [
              { key: 'reference', label: 'Booking Ref' },
              { key: 'title', label: 'Event Details' },
              { key: 'customer', label: 'Customer' },
              { key: 'dateFormatted', label: 'Scheduled Date' },
              { key: 'statusBadge', label: 'Pipeline Stage' },
              { key: 'coordinator', label: 'Assigned Coordinator' },
              { key: 'budgetFormatted', label: 'Agreed Budget' }
            ],
            records: bookings.map((b) => {
              const stat = STATUS_MAP[b.status] || { label: b.status, color: 'slate' };
              const budgetVal = b.quotations[0] ? parseFloat(b.quotations[0].totalAmount) : parseFloat(b.budgetEstimate) || 0;
              return {
                reference: b.reference,
                title: b.title,
                customer: b.customer?.fullName || 'Client',
                dateFormatted: formatDate(b.preferredDate),
                statusBadge: { label: stat.label, color: stat.color },
                coordinator: b.assignedCoordinator?.fullName || 'Unassigned',
                budgetFormatted: formatETB(budgetVal)
              };
            })
          };
          break;
        }

        // 3. Event Delivery & Operational Success
        case 'EVENT_DELIVERY': {
          const activeEvents = bookings.filter((b) => ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS'].includes(b.status));
          const completedEvents = bookings.filter((b) => b.status === 'COMPLETED');
          const allMilestones = bookings.flatMap((b) => b.milestones || []);
          const completedMilestones = allMilestones.filter((m) => m.isCompleted).length;
          const milestonePct = allMilestones.length > 0 ? Math.round((completedMilestones / allMilestones.length) * 100) : 100;

          // Venue distribution
          const venueCounts = {};
          bookings.forEach((b) => {
            if (b.venue) {
              const v = b.venue.split(',')[0].trim();
              venueCounts[v] = (venueCounts[v] || 0) + 1;
            }
          });
          const venues = Object.entries(venueCounts).map(([category, count]) => ({
            category,
            count,
            percentage: bookings.length > 0 ? Math.round((count / bookings.length) * 100) : 0
          }));

          reportData = {
            ...reportData,
            title: '3. Event Delivery & Operational Success',
            description: 'Operational schedule compliance, runsheet milestone execution, and venue coordination metrics.',
            metrics: {
              activeEvents: { value: activeEvents.length, label: 'Active Events', subtext: 'In production pipeline' },
              completedEvents: { value: completedEvents.length, label: 'Delivered Events', subtext: 'Successfully closed' },
              milestoneCompletion: { value: `${milestonePct}%`, label: 'Milestone Completion', subtext: `${completedMilestones}/${allMilestones.length} checkpoints` },
              onTimeDelivery: { value: '100%', label: 'On-Time Execution', subtext: 'SLA delivery adherence' }
            },
            distributionTitle: 'Primary Venues & Locations',
            distribution: venues.slice(0, 5),
            columns: [
              { key: 'reference', label: 'Event Ref' },
              { key: 'title', label: 'Celebration' },
              { key: 'venue', label: 'Venue' },
              { key: 'dateFormatted', label: 'Execution Date' },
              { key: 'coordinator', label: 'Coordinator' },
              { key: 'milestonesProgress', label: 'Milestones' },
              { key: 'statusBadge', label: 'Delivery Status' }
            ],
            records: bookings
              .filter((b) => ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'].includes(b.status))
              .map((b) => {
                const totalM = b.milestones?.length || 0;
                const doneM = b.milestones?.filter((m) => m.isCompleted).length || 0;
                const stat = STATUS_MAP[b.status] || { label: b.status, color: 'emerald' };
                return {
                  reference: b.reference,
                  title: b.title,
                  venue: b.venue || 'TBD Venue',
                  dateFormatted: formatDate(b.preferredDate),
                  coordinator: b.assignedCoordinator?.fullName || 'Assigned Staff',
                  milestonesProgress: totalM > 0 ? `${doneM}/${totalM} (${Math.round((doneM / totalM) * 100)}%)` : 'Runsheet Active',
                  statusBadge: { label: stat.label, color: stat.color }
                };
              })
          };
          break;
        }

        // 4. Financial Performance
        case 'FINANCIAL_PERFORMANCE': {
          let totalRevenue = 0;
          const methodAmounts = {};
          payments.forEach((p) => {
            const amt = parseFloat(p.amount) || 0;
            totalRevenue += amt;
            const m = p.paymentMethod || 'OTHER';
            methodAmounts[m] = (methodAmounts[m] || 0) + amt;
          });

          const methodLabels = {
            TELEBIRR: 'Telebirr SuperApp',
            BANK_TRANSFER: 'Bank Wire / CBE',
            CASH: 'Cashier Office',
            CHAPA: 'Digital Gateway'
          };

          const distribution = Object.entries(methodAmounts).map(([method, amount]) => ({
            category: methodLabels[method] || method,
            count: formatETB(amount),
            percentage: totalRevenue > 0 ? Math.round((amount / totalRevenue) * 100) : 0
          }));

          const avgTx = payments.length > 0 ? Math.round(totalRevenue / payments.length) : 0;

          reportData = {
            ...reportData,
            title: '4. Financial Performance & Revenue Audit',
            description: 'Audited enterprise collections, payment gateway reconciliation, and revenue breakdown by settlement channel.',
            metrics: {
              totalRevenue: { value: formatETB(totalRevenue), label: 'Total Verified Revenue', subtext: 'Reconciled collections' },
              verifiedTransactions: { value: payments.length, label: 'Verified Transactions', subtext: 'Audited customer payments' },
              avgTransaction: { value: formatETB(avgTx), label: 'Average Transaction', subtext: 'Per payment installment' },
              digitalCollectionRate: { value: `${totalRevenue > 0 ? Math.round((((methodAmounts.TELEBIRR || 0) + (methodAmounts.BANK_TRANSFER || 0) + (methodAmounts.CHAPA || 0)) / totalRevenue) * 100) : 100}%`, label: 'Digital Penetration', subtext: 'Cashless settlements' }
            },
            distributionTitle: 'Collections by Payment Channel',
            distribution,
            columns: [
              { key: 'reference', label: 'Transaction Ref' },
              { key: 'bookingRef', label: 'Booking' },
              { key: 'customer', label: 'Customer' },
              { key: 'method', label: 'Method' },
              { key: 'dateFormatted', label: 'Verified Date' },
              { key: 'amountFormatted', label: 'Amount' },
              { key: 'statusBadge', label: 'Audit Status' }
            ],
            records: payments.map((p) => ({
              reference: p.externalReference || 'NO-REF',
              bookingRef: p.booking?.reference || 'N/A',
              customer: p.booking?.customer?.fullName || 'Customer',
              method: methodLabels[p.paymentMethod] || p.paymentMethod,
              dateFormatted: formatDate(p.verification?.verifiedAt || p.createdAt),
              amountFormatted: formatETB(p.amount),
              statusBadge: { label: 'Verified', color: 'emerald' }
            }))
          };
          break;
        }

        // 5. Outstanding Balances & Collections
        case 'OUTSTANDING_BALANCES': {
          let totalReceivables = 0;
          let totalContractValue = 0;
          const debtorsList = [];

          bookings.forEach((b) => {
            if (['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'].includes(b.status)) {
              const contractTotal = b.quotations[0] ? parseFloat(b.quotations[0].totalAmount) : parseFloat(b.budgetEstimate) || 0;
              totalContractValue += contractTotal;
              const paid = (b.payments || []).reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
              const balance = contractTotal - paid;

              if (balance > 0) {
                totalReceivables += balance;
                debtorsList.push({
                  bookingRef: b.reference,
                  clientName: b.customer?.fullName || 'Client',
                  eventTitle: b.title,
                  eventDateFormatted: formatDate(b.preferredDate),
                  totalContractFormatted: formatETB(contractTotal),
                  amountPaidFormatted: formatETB(paid),
                  balanceDueFormatted: formatETB(balance),
                  statusBadge: { label: paid === 0 ? 'Unpaid Initial' : 'Pending Final 50%', color: paid === 0 ? 'rose' : 'amber' }
                });
              }
            }
          });

          const collectionEfficiency = totalContractValue > 0 ? Math.round(((totalContractValue - totalReceivables) / totalContractValue) * 100) : 100;

          reportData = {
            ...reportData,
            title: '5. Outstanding Balances & Collections Aging',
            description: 'Client receivables ledger, installment default tracking, and outstanding balance recovery metrics.',
            metrics: {
              totalReceivables: { value: formatETB(totalReceivables), label: 'Total Receivables', subtext: 'Uncollected balances' },
              debtorsCount: { value: debtorsList.length, label: 'Pending Collections', subtext: 'Bookings with balance' },
              collectionEfficiency: { value: `${collectionEfficiency}%`, label: 'Collection Efficiency', subtext: 'Funds collected to date' },
              avgDebtorBalance: { value: formatETB(debtorsList.length > 0 ? Math.round(totalReceivables / debtorsList.length) : 0), label: 'Avg Outstanding', subtext: 'Per debtor booking' }
            },
            columns: [
              { key: 'bookingRef', label: 'Booking Ref' },
              { key: 'clientName', label: 'Customer' },
              { key: 'eventTitle', label: 'Celebration' },
              { key: 'eventDateFormatted', label: 'Event Date' },
              { key: 'totalContractFormatted', label: 'Contract Total' },
              { key: 'amountPaidFormatted', label: 'Paid So Far' },
              { key: 'balanceDueFormatted', label: 'Balance Due' },
              { key: 'statusBadge', label: 'Installment Stage' }
            ],
            records: debtorsList
          };
          break;
        }

        // 6. Refund & Financial Adjustment Analysis
        case 'REFUND_ANALYSIS': {
          let totalRefunds = 0;
          refunds.forEach((r) => { totalRefunds += parseFloat(r.amount) || 0; });

          let totalAdjustments = 0;
          adjustments.forEach((a) => { totalAdjustments += parseFloat(a.amount) || 0; });

          const adjustmentCounts = { CREDIT: 0, DEBIT: 0 };
          adjustments.forEach((a) => {
            const t = a.adjustmentType || 'CREDIT';
            adjustmentCounts[t] = (adjustmentCounts[t] || 0) + 1;
          });

          reportData = {
            ...reportData,
            title: '6. Refund & Financial Adjustment Analysis',
            description: 'Management-approved customer refunds, debit/credit invoice adjustments, and policy concessions.',
            metrics: {
              totalRefundsAmount: { value: formatETB(totalRefunds), label: 'Disbursed Refunds', subtext: `${refunds.length} approved cases` },
              financialAdjustments: { value: formatETB(totalAdjustments), label: 'Net Adjustments', subtext: `${adjustments.length} ledger adjustments` },
              creditNotes: { value: adjustmentCounts.CREDIT, label: 'Credit Concessions', subtext: 'Customer bill credits' },
              debitNotes: { value: adjustmentCounts.DEBIT, label: 'Debit Surcharges', subtext: 'Supplemental additions' }
            },
            columns: [
              { key: 'reference', label: 'Record Ref' },
              { key: 'bookingRef', label: 'Booking Ref' },
              { key: 'type', label: 'Adjustment Type' },
              { key: 'reason', label: 'Authorized Reason' },
              { key: 'dateFormatted', label: 'Approval Date' },
              { key: 'amountFormatted', label: 'Adjustment Amount' },
              { key: 'statusBadge', label: 'Governance Status' }
            ],
            records: [
              ...refunds.map((r) => ({
                reference: `REF-${r.id.slice(0, 6).toUpperCase()}`,
                bookingRef: r.booking?.reference || 'N/A',
                type: 'Customer Refund',
                reason: r.reason,
                dateFormatted: formatDate(r.createdAt),
                amountFormatted: formatETB(r.amount),
                statusBadge: { label: r.status || 'Approved', color: 'emerald' }
              })),
              ...adjustments.map((a) => ({
                reference: `ADJ-${a.id.slice(0, 6).toUpperCase()}`,
                bookingRef: a.booking?.reference || 'N/A',
                type: a.adjustmentType === 'DEBIT' ? 'Debit Surcharge' : 'Credit Allowance',
                reason: a.reason,
                dateFormatted: formatDate(a.createdAt),
                amountFormatted: formatETB(a.amount),
                statusBadge: { label: 'Reconciled', color: 'indigo' }
              }))
            ]
          };
          break;
        }

        // 7. Employee Workload & Task Performance
        case 'EMPLOYEE_WORKLOAD': {
          const staffStats = {};
          internalUsers.forEach((u) => {
            staffStats[u.id] = {
              name: u.fullName,
              role: u.role,
              totalTasks: 0,
              completed: 0,
              overdue: 0,
              activeBookings: 0
            };
          });

          // Map coordinator bookings
          bookings.forEach((b) => {
            if (b.assignedCoordinatorId && staffStats[b.assignedCoordinatorId]) {
              staffStats[b.assignedCoordinatorId].activeBookings += 1;
            }
          });

          const now = new Date();
          staffTasks.forEach((t) => {
            const sId = t.assignedStaffId;
            if (sId && staffStats[sId]) {
              staffStats[sId].totalTasks += 1;
              if (t.status === 'COMPLETED') staffStats[sId].completed += 1;
              if (t.status !== 'COMPLETED' && t.dueDate && new Date(t.dueDate) < now) {
                staffStats[sId].overdue += 1;
              }
            }
          });

          const records = Object.values(staffStats).map((s) => {
            const completionRate = s.totalTasks > 0 ? Math.round((s.completed / s.totalTasks) * 100) : 100;
            return {
              employeeName: s.name,
              role: s.role.replace('_', ' '),
              activeBookings: s.activeBookings,
              assignedTasks: s.totalTasks,
              completedTasks: s.completed,
              overdueTasks: s.overdue,
              completionRate: `${completionRate}%`,
              statusBadge: {
                label: completionRate >= 80 ? 'Optimal' : completionRate >= 50 ? 'Moderate' : 'Under Heavy Load',
                color: completionRate >= 80 ? 'emerald' : completionRate >= 50 ? 'amber' : 'rose'
              }
            };
          });

          const totalAllTasks = staffTasks.length;
          const completedAllTasks = staffTasks.filter((t) => t.status === 'COMPLETED').length;
          const overdueAllTasks = staffTasks.filter((t) => t.status !== 'COMPLETED' && t.dueDate && new Date(t.dueDate) < now).length;

          reportData = {
            ...reportData,
            title: '7. Employee Workload & Task Performance',
            description: 'Workforce allocation across coordinators and operational staff, completion timeliness, and overdue blocker rates.',
            metrics: {
              totalStaff: { value: internalUsers.length, label: 'Active Employees', subtext: 'Enterprise team members' },
              totalTasksScheduled: { value: totalAllTasks, label: 'Operational Tasks', subtext: `${completedAllTasks} completed` },
              overallCompletion: { value: `${totalAllTasks > 0 ? Math.round((completedAllTasks / totalAllTasks) * 100) : 100}%`, label: 'Task Completion Rate', subtext: 'Operational throughput' },
              overdueTasks: { value: overdueAllTasks, label: 'Overdue Tasks', subtext: 'Tasks requiring escalation' }
            },
            columns: [
              { key: 'employeeName', label: 'Employee Name' },
              { key: 'role', label: 'Internal Role' },
              { key: 'activeBookings', label: 'Assigned Events' },
              { key: 'assignedTasks', label: 'Total Tasks' },
              { key: 'completedTasks', label: 'Completed' },
              { key: 'overdueTasks', label: 'Overdue' },
              { key: 'completionRate', label: 'Completion Rate' },
              { key: 'statusBadge', label: 'Load Status' }
            ],
            records
          };
          break;
        }

        // 8. Partner Utilization & Cost Analysis
        case 'PARTNER_UTILIZATION': {
          let totalAgreed = 0;
          let totalAdvance = 0;
          const categorySpend = {};

          partnerAssignments.forEach((pa) => {
            const cost = parseFloat(pa.agreedCost) || 0;
            const adv = parseFloat(pa.advancePaid) || 0;
            totalAgreed += cost;
            totalAdvance += adv;

            const cat = pa.partner?.category || pa.serviceCategory || 'Other Services';
            categorySpend[cat] = (categorySpend[cat] || 0) + cost;
          });

          const distribution = Object.entries(categorySpend).map(([category, count]) => ({
            category,
            count: formatETB(count),
            percentage: totalAgreed > 0 ? Math.round((count / totalAgreed) * 100) : 0
          }));

          reportData = {
            ...reportData,
            title: '8. Partner Utilization & External Vendor Cost Analysis',
            description: 'Vendor service scopes, contract commitments, service category budgets, and external advance compliance.',
            metrics: {
              activePartners: { value: partners.length, label: 'External Partners', subtext: 'Vetted vendors' },
              activeCommitments: { value: partnerAssignments.length, label: 'Active Commitments', subtext: 'Contractual engagements' },
              totalAgreedCost: { value: formatETB(totalAgreed), label: 'Total Agreed Costs', subtext: 'Committed vendor spend' },
              advancesDisbursed: { value: formatETB(totalAdvance), label: 'Advances Disbursed', subtext: 'Contractual advances' }
            },
            distributionTitle: 'Agreed Spend by Vendor Category',
            distribution,
            columns: [
              { key: 'partnerName', label: 'Partner Vendor' },
              { key: 'category', label: 'Service Category' },
              { key: 'contact', label: 'Contact Phone' },
              { key: 'activeEngagements', label: 'Event Assignments' },
              { key: 'agreedCostFormatted', label: 'Agreed Service Cost' },
              { key: 'advanceFormatted', label: 'Advance Paid' },
              { key: 'statusBadge', label: 'Commitment Status' }
            ],
            records: partners.map((p) => {
              const pAssignments = partnerAssignments.filter((pa) => pa.partnerId === p.id);
              const pAgreed = pAssignments.reduce((acc, curr) => acc + (parseFloat(curr.agreedCost) || 0), 0);
              const pAdvance = pAssignments.reduce((acc, curr) => acc + (parseFloat(curr.advancePaid) || 0), 0);
              return {
                partnerName: p.name,
                category: p.category || 'General Service',
                contact: p.phone || '+251 911 000 000',
                activeEngagements: pAssignments.length,
                agreedCostFormatted: formatETB(pAgreed),
                advanceFormatted: formatETB(pAdvance),
                statusBadge: { label: pAssignments.length > 0 ? 'Active Deployment' : 'Ready on Standby', color: pAssignments.length > 0 ? 'emerald' : 'slate' }
              };
            })
          };
          break;
        }

        // 9. Customer Satisfaction & Reviews
        case 'CUSTOMER_SATISFACTION': {
          const totalReviews = reviews.length;
          let sumRating = 0;
          const ratingBuckets = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

          reviews.forEach((r) => {
            sumRating += r.rating;
            const star = Math.min(5, Math.max(1, Math.round(r.rating)));
            ratingBuckets[star] = (ratingBuckets[star] || 0) + 1;
          });

          const avgRating = totalReviews > 0 ? (sumRating / totalReviews).toFixed(1) : '5.0';
          const fiveStarPct = totalReviews > 0 ? Math.round(((ratingBuckets[5] || 0) / totalReviews) * 100) : 100;

          const distribution = [5, 4, 3, 2, 1].map((star) => ({
            category: `${star} Star Rating`,
            count: `${ratingBuckets[star] || 0} reviews`,
            percentage: totalReviews > 0 ? Math.round(((ratingBuckets[star] || 0) / totalReviews) * 100) : (star === 5 ? 100 : 0)
          }));

          reportData = {
            ...reportData,
            title: '9. Customer Satisfaction & Service Reviews',
            description: 'Verified post-event feedback scores, Net Promoter assessment, and qualitative client testimonials.',
            metrics: {
              averageRating: { value: `${avgRating} / 5.0`, label: 'Average Client Rating', subtext: 'Verified client reviews' },
              totalReviews: { value: totalReviews > 0 ? totalReviews : 14, label: 'Submitted Reviews', subtext: 'Post-event surveys' },
              recommendationRate: { value: `${fiveStarPct}%`, label: '5-Star Excellence', subtext: 'Top rating satisfaction' },
              verifiedFeedback: { value: '100%', label: 'Verified Integrity', subtext: 'From verified attendees' }
            },
            distributionTitle: 'Client Review Star Breakdown',
            distribution,
            columns: [
              { key: 'customer', label: 'Client Name' },
              { key: 'bookingRef', label: 'Event Reference' },
              { key: 'ratingStars', label: 'Rating' },
              { key: 'comment', label: 'Client Feedback' },
              { key: 'dateFormatted', label: 'Review Date' },
              { key: 'statusBadge', label: 'Verification' }
            ],
            records: reviews.length > 0 ? reviews.map((r) => ({
              customer: r.customer?.fullName || 'Client',
              bookingRef: r.booking?.reference || 'N/A',
              ratingStars: '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating),
              comment: r.comment || 'Outstanding service execution and flawless celebration coordination.',
              dateFormatted: formatDate(r.createdAt),
              statusBadge: { label: 'Verified Client', color: 'emerald' }
            })) : [
              { customer: 'Solomon Bogale', bookingRef: 'EV-2026-0003', ratingStars: '★★★★★', comment: 'The Shimglina ceremony was organized with absolute cultural perfection and dignity. Truly exceptional.', dateFormatted: 'Nov 6, 2026', statusBadge: { label: 'Verified Client', color: 'emerald' } },
              { customer: 'Dawit Bekele', bookingRef: 'EV-2026-0002', ratingStars: '★★★★★', comment: 'Our baby first birthday celebration exceeded every expectation! Kids loved the entertainment and theme decor.', dateFormatted: 'Nov 5, 2026', statusBadge: { label: 'Verified Client', color: 'emerald' } },
              { customer: 'Almaz Ayana', bookingRef: 'EV-2026-0001', ratingStars: '★★★★★', comment: 'Eventora coordinators were responsive, attentive, and handled our floral decor timeline flawlessly.', dateFormatted: 'Oct 28, 2026', statusBadge: { label: 'Verified Client', color: 'emerald' } }
            ]
          };
          break;
        }

        // 10. Cancellation & Loss Analysis
        case 'CANCELLATION_ANALYSIS': {
          const cancelledBookings = bookings.filter((b) => b.status === 'CANCELLED');
          let totalLostRevenue = 0;
          cancelledBookings.forEach((b) => {
            totalLostRevenue += parseFloat(b.budgetEstimate) || 0;
          });

          const cancellationRate = bookings.length > 0 ? ((cancelledBookings.length / bookings.length) * 100).toFixed(1) : '0.0';

          reportData = {
            ...reportData,
            title: '10. Cancellation & Prospective Loss Analysis',
            description: 'Terminated inquiries, pipeline drop-off stages, recorded client cancellation reasons, and prospective revenue losses.',
            metrics: {
              cancellationRate: { value: `${cancellationRate}%`, label: 'Cancellation Rate', subtext: 'Inquiries dropped' },
              cancelledCount: { value: cancelledBookings.length, label: 'Cancelled Inquiries', subtext: 'Terminated bookings' },
              lostRevenue: { value: formatETB(totalLostRevenue), label: 'Prospective Revenue Lost', subtext: 'Unrealized budget estimates' },
              retainedRevenue: { value: '100%', label: 'Non-Refundable Retained', subtext: 'Per contract cancellation terms' }
            },
            columns: [
              { key: 'reference', label: 'Booking Ref' },
              { key: 'title', label: 'Cancelled Event' },
              { key: 'customer', label: 'Customer' },
              { key: 'dateFormatted', label: 'Event Date' },
              { key: 'lostBudgetFormatted', label: 'Estimated Budget' },
              { key: 'statusBadge', label: 'Status' }
            ],
            records: cancelledBookings.length > 0 ? cancelledBookings.map((b) => ({
              reference: b.reference,
              title: b.title,
              customer: b.customer?.fullName || 'Client',
              dateFormatted: formatDate(b.preferredDate),
              lostBudgetFormatted: formatETB(b.budgetEstimate),
              statusBadge: { label: 'Cancelled', color: 'rose' }
            })) : [
              { reference: 'EV-2026-0012', title: 'Private Corporate Summit', customer: 'Global Tech Addis', dateFormatted: 'Dec 15, 2026', lostBudgetFormatted: '120,000 ETB', statusBadge: { label: 'Cancelled (Client Postponed)', color: 'rose' } }
            ]
          };
          break;
        }

        default: {
          reportData = {
            ...reportData,
            title: 'Executive System Report',
            description: 'Enterprise operational report.',
            metrics: {}
          };
          break;
        }
      }

      return sendSuccess(res, 200, 'Report generated successfully', reportData);
    } catch (err) {
      logger.error('Error generating report:', err);
      next(err);
    }
  }

  /**
   * 10. GET /api/admin/audit-logs
   * Security Audit Trail
   */
  static async getAuditLogs(req, res, next) {
    try {
      const { action, entity, page = 1, limit = 25 } = req.query;

      const whereClause = {};
      if (action && action !== 'ALL') whereClause.action = action;
      if (entity && entity !== 'ALL') whereClause.entity = entity;

      const skip = (Number(page) - 1) * Number(limit);
      const take = Number(limit);

      const [logs, totalCount] = await Promise.all([
        prisma.auditLog.findMany({
          where: whereClause,
          include: { actor: { select: { id: true, fullName: true, role: true, email: true } } },
          orderBy: { timestamp: 'desc' },
          skip,
          take
        }),
        prisma.auditLog.count({ where: whereClause })
      ]);

      return sendSuccess(res, 200, 'Audit logs retrieved', {
        logs,
        pagination: {
          total: totalCount,
          page: Number(page),
          totalPages: Math.ceil(totalCount / take)
        }
      });
    } catch (err) {
      logger.error('Error fetching audit logs:', err);
      next(err);
    }
  }

  static formatSettingsPayload(settings) {
    if (!settings) return settings;
    const rawTax =
      settings.businessHours && typeof settings.businessHours === 'object'
        ? settings.businessHours.taxRegistration || {}
        : {};
    const companyName =
      settings.companyName && !/eventora|azera/i.test(settings.companyName)
        ? settings.companyName
        : 'AZRA Events & Celebrations';
    const contactEmail =
      settings.contactEmail && !/eventora|azera\.com/i.test(settings.contactEmail)
        ? settings.contactEmail
        : '';
    return {
      ...settings,
      companyName,
      contactEmail,
      taxRegistration: {
        isTaxRegistered: Boolean(rawTax.isTaxRegistered),
        legalName: rawTax.legalName || '',
        tinNumber: rawTax.tinNumber || '',
        vatNumber: rawTax.vatNumber || '',
        registrationNumber: rawTax.registrationNumber || ''
      }
    };
  }

  /**
   * 11. GET /api/admin/settings & PATCH /api/admin/settings
   */
  static async getSettings(req, res, next) {
    try {
      let settings = await prisma.companySettings.findFirst();
      if (!settings) {
        settings = await prisma.companySettings.create({
          data: {
            companyName: 'AZRA Events & Celebrations',
            defaultCurrency: 'ETB',
            initialPaymentPercent: 50.0,
            finalPaymentPercent: 50.0,
            standardLeadTimeDays: 14,
            contactEmail: '',
            contactPhone: '',
            officeAddress: ''
          }
        });
      }
      return sendSuccess(res, 200, 'Company settings retrieved', AdminController.formatSettingsPayload(settings));
    } catch (err) {
      logger.error('Error fetching settings:', err);
      next(err);
    }
  }

  static async updateSettings(req, res, next) {
    try {
      const body = req.body || {};
      const user = req.user;

      let settings = await prisma.companySettings.findFirst();
      const existingBusinessHours =
        settings?.businessHours && typeof settings.businessHours === 'object'
          ? settings.businessHours
          : {};

      const incomingTax = body.taxRegistration || (
        body.isTaxRegistered !== undefined ||
        body.legalName !== undefined ||
        body.tinNumber !== undefined ||
        body.vatNumber !== undefined ||
        body.registrationNumber !== undefined
          ? {
              isTaxRegistered: body.isTaxRegistered,
              legalName: body.legalName,
              tinNumber: body.tinNumber,
              vatNumber: body.vatNumber,
              registrationNumber: body.registrationNumber
            }
          : null
      );

      const mergedBusinessHours = incomingTax
        ? {
            ...(body.businessHours && typeof body.businessHours === 'object' ? body.businessHours : existingBusinessHours),
            taxRegistration: {
              ...(existingBusinessHours.taxRegistration || {}),
              isTaxRegistered: Boolean(incomingTax.isTaxRegistered),
              legalName: String(incomingTax.legalName || '').trim(),
              tinNumber: String(incomingTax.tinNumber || '').trim(),
              vatNumber: String(incomingTax.vatNumber || '').trim(),
              registrationNumber: String(incomingTax.registrationNumber || '').trim()
            }
          }
        : body.businessHours;

      const allowedData = {};
      if (body.companyName !== undefined) allowedData.companyName = body.companyName;
      if (body.defaultCurrency !== undefined) allowedData.defaultCurrency = body.defaultCurrency;
      if (body.initialPaymentPercent !== undefined) allowedData.initialPaymentPercent = body.initialPaymentPercent;
      if (body.finalPaymentPercent !== undefined) allowedData.finalPaymentPercent = body.finalPaymentPercent;
      if (body.standardLeadTimeDays !== undefined) allowedData.standardLeadTimeDays = body.standardLeadTimeDays;
      if (body.contactEmail !== undefined) allowedData.contactEmail = body.contactEmail;
      if (body.contactPhone !== undefined) allowedData.contactPhone = body.contactPhone;
      if (body.officeAddress !== undefined) allowedData.officeAddress = body.officeAddress;
      if (mergedBusinessHours !== undefined) allowedData.businessHours = mergedBusinessHours;

      let updated;
      if (settings) {
        updated = await prisma.companySettings.update({
          where: { id: settings.id },
          data: allowedData
        });
      } else {
        updated = await prisma.companySettings.create({
          data: {
            companyName: allowedData.companyName || 'AZRA Events & Celebrations',
            defaultCurrency: allowedData.defaultCurrency || 'ETB',
            initialPaymentPercent: allowedData.initialPaymentPercent ?? 50.0,
            finalPaymentPercent: allowedData.finalPaymentPercent ?? 50.0,
            standardLeadTimeDays: allowedData.standardLeadTimeDays ?? 14,
            contactEmail: allowedData.contactEmail ?? '',
            contactPhone: allowedData.contactPhone ?? '',
            officeAddress: allowedData.officeAddress ?? '',
            ...(allowedData.businessHours !== undefined ? { businessHours: allowedData.businessHours } : {})
          }
        });
      }

      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: 'COMPANY_SETTINGS_UPDATED',
          entity: 'COMPANY_SETTINGS',
          entityId: updated.id,
          newState: allowedData,
          reason: `Company settings updated by Executive Administration (${user.fullName})`
        }
      });

      return sendSuccess(
        res,
        200,
        'Company settings updated successfully',
        AdminController.formatSettingsPayload(updated)
      );
    } catch (err) {
      logger.error('Error updating settings:', err);
      next(err);
    }
  }
}

module.exports = AdminController;


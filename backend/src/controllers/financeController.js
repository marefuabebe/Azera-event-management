const { prisma } = require('../config/prisma');
const { Prisma } = require('@prisma/client');
const config = require('../config/env');
const { sendSuccess, AppError } = require('../utils/response');
const FinanceService = require('../services/financeService');
const { ROLES } = require('../config/roles');
const permissions = require('../config/permissions');
const emailNotificationService = require('../services/emailNotificationService');
const {
  calculateHistoricalReceiptSnapshot,
  calculateInstallmentAmounts,
  dedupeVerifiedPayments,
  DEPOSIT_PAYMENT_TYPE,
  FINAL_BALANCE_PAYMENT_TYPE,
  formatAzraReceiptNumber,
  generateNextAzraReceiptNumber,
  getReceiptNumberLookupCandidates,
  isEventCompleted,
  normalizePaymentType,
  selectBookingContract,
  shouldIncludeSandboxPayments
} = require('../services/paymentInstallmentRules');
const {
  resolveReceiptCompanyIdentity,
  formatReceiptInstallment,
  formatReceiptNumber,
  buildReceiptPayload,
  buildPaymentReceiptPdfBuffer
} = require('../services/paymentReceiptService');

const calculateReceiptRemainingBalance = (booking, targetPayment = null, targetReceipt = null) => {
  const contract = selectBookingContract(booking?.contracts || []);
  if (!contract?.totalAmount) return null;

  if (targetPayment) {
    return calculateHistoricalReceiptSnapshot({
      contract,
      payments: booking?.payments || [],
      refunds: booking?.refunds || [],
      targetPayment,
      targetReceipt,
      includeTestPayments: shouldIncludeSandboxPayments(booking)
    }).remainingBalance;
  }

  return calculateInstallmentAmounts({
    contract,
    payments: booking?.payments || [],
    refunds: booking?.refunds || [],
    includeTestPayments: shouldIncludeSandboxPayments(booking)
  }).remainingBalance;
};

class FinanceController {
  /**
   * POST /api/payments
   * Submit payment claim with evidence (Telebirr, Bank transfer, etc.)
   */
  static async submitPayment(req, res, next) {
    try {
      const {
        bookingId,
        amount,
        paymentMethod,
        externalReference,
        paymentDate,
        evidenceDocument,
        paymentType = 'INITIAL_50_PERCENT'
      } = req.body;

      if (!bookingId || !amount || !paymentMethod || !externalReference) {
        throw new AppError(
          'bookingId, amount, paymentMethod, and externalReference are required.',
          400
        );
      }

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      if (req.user.role === ROLES.CUSTOMER && booking.customerId !== req.user.id) {
        throw new AppError('Unauthorized: You cannot submit payments for other customers.', 403);
      }

      if (paymentMethod === 'BANK_TRANSFER' && !config.payments.manualBankTransferEnabled) {
        throw new AppError(
          'Manual bank transfer submissions are currently unavailable. Please use an enabled online payment method.',
          503,
          null,
          'MANUAL_BANK_TRANSFER_DISABLED'
        );
      }

      const payment = await FinanceService.submitPayment({
        bookingId,
        amount,
        paymentMethod,
        externalReference,
        paymentDate,
        evidenceDocument,
        submittedById: req.user.id,
        paymentType
      });

      // Dispatch Payment Submitted emails once (Branch Finance Officers [+ Admin Director if escalated] + Assigned Branch Coordinator)
      Promise.all([
        prisma.booking.findUnique({
          where: { id: bookingId },
          include: {
            branch: { select: { id: true, name: true } },
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        }),
        prisma.auditLog?.findFirst
          ? prisma.auditLog
              .findFirst({
                where: { entity: 'Payment', entityId: payment.id, action: 'PAYMENT_AMOUNT_REVIEW_REQUIRED' },
                select: { reason: true, newState: true }
              })
              .catch(() => null)
          : Promise.resolve(null)
      ])
        .then(([bookingRecord, amountReviewAudit]) => {
          if (!bookingRecord) return;
          const amountReview = amountReviewAudit
            ? { ...(amountReviewAudit.newState || {}), required: true, reasonText: amountReviewAudit.reason }
            : null;
          emailNotificationService
            .sendPaymentSubmitted({
              payment,
              customer: bookingRecord.customer || req.user,
              booking: bookingRecord,
              amountReview
            })
            .catch(() => {});
        })
        .catch(() => {});

      return sendSuccess(res, 201, 'Payment submitted successfully for verification.', { payment });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/payments/my
   * Customer views own payment history
   */
  static async getMyPayments(req, res, next) {
    try {
      const [payments, chapaTransactions] = await Promise.all([
        prisma.payment.findMany({
        where: {
          OR: [
            { submittedById: req.user.id },
            { booking: { customerId: req.user.id } }
          ]
        },
        include: {
          verification: {
            include: {
              verifiedBy: { select: { id: true, fullName: true, role: true } }
            }
          },
          chapaTransaction: {
            select: {
              id: true,
              txRef: true,
              amount: true,
              currency: true,
              environment: true,
              status: true,
              chapaReference: true,
              failureReason: true,
              paymentId: true,
              verifiedAt: true
            }
          },
          receipt: true,
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              branchId: true,
              eventType: true,
              preferredDate: true,
              status: true,
              eventStatus: true,
              paymentPosition: true,
              isTestBooking: true,
              contracts: {
                where: { status: { in: ['SIGNED', 'PARTIALLY_SIGNED'] } },
                select: {
                  id: true,
                  version: true,
                  status: true,
                  totalAmount: true,
                  initialPaymentAmount: true,
                  finalPaymentAmount: true,
                  currency: true
                }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
        }),
        prisma.chapaTransaction.findMany({
          where: { customerId: req.user.id },
          select: {
            id: true,
            txRef: true,
            bookingId: true,
            amount: true,
            currency: true,
            paymentType: true,
            environment: true,
            status: true,
            chapaReference: true,
            failureReason: true,
            paymentId: true,
            verifiedAt: true,
            createdAt: true,
            booking: { select: { reference: true, title: true } }
          },
          orderBy: { createdAt: 'desc' }
        })
      ]);

      return sendSuccess(res, 200, 'Customer payments retrieved.', {
        count: payments.length,
        payments,
        chapaTransactions
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/payments
   * Finance/Admin lists all payments with rich filtering, search, pagination, and backend metrics
   */
  static async getAllPayments(req, res, next) {
    try {
      const {
        status,
        paymentMethod,
        paymentType,
        receiptStatus,
        bookingId,
        branchId,
        search,
        environment,
        startDate,
        endDate,
        sortBy = 'createdAt',
        sortOrder = 'desc',
        page,
        limit
      } = req.query;

      const where = {};
      if (!req.user) {
        if (config.nodeEnv !== 'test') {
          throw new AppError('Authentication required.', 401, null, 'UNAUTHORIZED');
        }
      } else if (req.user.role !== ROLES.ADMIN_DIRECTOR) {
        if (!req.user.branchId) {
          throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
        }
        where.AND = [{ booking: { branchId: req.user.branchId } }];
      } else if (branchId && branchId !== 'ALL') {
        where.AND = [{ booking: { branchId } }];
      }

      // Status filtering
      if (status) {
        const upperStatus = status.toUpperCase();
        if (upperStatus === 'PENDING') {
          where.status = { in: ['SUBMITTED', 'UNDER_REVIEW'] };
        } else if (upperStatus === 'VERIFIED') {
          where.status = 'VERIFIED';
        } else if (upperStatus === 'REJECTED') {
          where.status = 'REJECTED';
        } else if (upperStatus === 'TEST') {
          where.environment = 'TEST';
        } else if (!['ALL', 'FAILED_ATTEMPTS'].includes(upperStatus)) {
          where.status = upperStatus;
        }
      }

      // Method filtering
      if (paymentMethod && paymentMethod !== 'ALL') {
        where.paymentMethod = paymentMethod;
      }

      // Payment Type / Stage filtering
      if (paymentType && paymentType !== 'ALL') {
        where.paymentType = paymentType;
      }

      // Receipt Status filtering
      if (receiptStatus) {
        const upperReceipt = receiptStatus.toUpperCase();
        if (upperReceipt === 'GENERATED') {
          where.receipt = { isNot: null };
        } else if (upperReceipt === 'NOT_GENERATED' || upperReceipt === 'PENDING') {
          where.receipt = null;
        }
      }

      // Booking ID filtering
      if (bookingId) {
        where.bookingId = bookingId;
      }

      // Environment filtering
      if (environment && environment !== 'ALL') {
        where.environment = environment;
      }

      // Date range filtering
      if (startDate || endDate) {
        where.createdAt = {};
        if (startDate) where.createdAt.gte = new Date(startDate);
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          where.createdAt.lte = end;
        }
      }

      // Free-text search
      if (search && search.trim()) {
        const q = search.trim();
        const receiptCandidates = getReceiptNumberLookupCandidates(q);
        where.OR = [
          { externalReference: { contains: q } },
          { chapaTransaction: { txRef: { contains: q } } },
          { receipt: { receiptNumber: { in: receiptCandidates } } },
          { receipt: { receiptNumber: { contains: q } } },
          { submittedBy: { fullName: { contains: q } } },
          { submittedBy: { phone: { contains: q } } },
          { booking: { reference: { contains: q } } },
          { booking: { title: { contains: q } } },
          { booking: { customer: { fullName: { contains: q } } } }
        ];
      }

      // Sorting
      const validSortFields = ['createdAt', 'amount', 'paymentDate'];
      const field = validSortFields.includes(sortBy) ? sortBy : 'createdAt';
      const order = sortOrder.toLowerCase() === 'asc' ? 'asc' : 'desc';
      const orderBy = { [field]: order };

      // Pagination
      const parsedPage = page ? Math.max(1, parseInt(page, 10)) : null;
      const parsedLimit = limit ? Math.max(1, parseInt(limit, 10)) : null;
      const paginationArgs = parsedPage && parsedLimit ? {
        skip: (parsedPage - 1) * parsedLimit,
        take: parsedLimit
      } : {};

      const verifiedDateFilter = (startDate || endDate) && where.createdAt ? { createdAt: where.createdAt } : {};
      const envConstraint = environment === 'TEST'
        ? { environment: 'TEST' }
        : {};
      const receiptEnvConstraint = environment === 'TEST'
        ? { environment: 'TEST' }
        : {};

      // Execute queries in parallel: records + live DB summary metrics
      const [
        totalCount,
        payments,
        pendingCount,
        verifiedCount,
        rejectedCount,
        pendingAgg,
        testCount,
        verifiedAgg,
        receiptsGeneratedCount,
        receiptsPendingCount
      ] = await Promise.all([
        prisma.payment.count({ where }),
        prisma.payment.findMany({
          where,
          include: {
            submittedBy: { select: { id: true, fullName: true, email: true, phone: true } },
            verification: {
              include: {
                verifiedBy: { select: { id: true, fullName: true, role: true } }
              }
            },
            receipt: true,
            chapaTransaction: {
              select: {
                id: true,
                txRef: true,
                status: true,
                environment: true,
                chapaReference: true,
                failureReason: true,
                verificationData: true,
                verifiedAt: true
              }
            },
            booking: {
              select: {
                id: true,
                reference: true,
                title: true,
                branchId: true,
                isTestBooking: true,
                eventType: true,
                preferredDate: true,
                paymentPosition: true,
                branch: { select: { id: true, name: true, address: true } },
                customer: { select: { id: true, fullName: true, email: true, phone: true } },
                assignedCoordinator: { select: { fullName: true, email: true, phone: true } },
                contracts: {
                  orderBy: { version: 'desc' },
                  select: {
                    id: true,
                    version: true,
                    status: true,
                    totalAmount: true,
                    initialPaymentAmount: true,
                    finalPaymentAmount: true,
                    currency: true
                  }
                }
              }
            }
          },
          orderBy,
          ...paginationArgs
        }),
        // 1. Pending claims awaiting review
        prisma.payment.count({
          where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] }, ...envConstraint }
        }),
        // 2. Successfully verified payments
        prisma.payment.count({
          where: { status: 'VERIFIED', ...envConstraint, ...verifiedDateFilter }
        }),
        // 3. Rejected claims
        prisma.payment.count({
          where: { status: 'REJECTED', ...envConstraint }
        }),
        // 4. Total pending amount awaiting verification
        prisma.payment.aggregate({
          _sum: { amount: true },
          where: {
            status: { in: ['SUBMITTED', 'UNDER_REVIEW'] },
            ...(environment === 'TEST' ? { environment: 'TEST' } : {})
          }
        }),
        // 5. TEST transactions separated from real funds
        prisma.payment.count({
          where: { environment: 'TEST' }
        }),
        // 6. Total verified amount received
        prisma.payment.aggregate({
          _sum: { amount: true },
          where: {
            status: 'VERIFIED',
            ...(environment === 'TEST' ? { environment: 'TEST' } : {}),
            ...verifiedDateFilter
          }
        }),
        // 7. Receipts generated count
        prisma.receipt.count({
          where: receiptEnvConstraint
        }),
        // 8. Receipts pending count (verified payments without receipt)
        prisma.payment.count({
          where: {
            status: 'VERIFIED',
            ...(environment === 'TEST' ? { environment: 'TEST' } : {}),
            receipt: null
          }
        })
      ]);

      const summary = {
        pendingCount,
        verifiedCount,
        rejectedCount,
        pendingAmount: Number(pendingAgg._sum.amount || 0),
        testCount,
        totalVerifiedAmount: Number(verifiedAgg._sum.amount || 0),
        receiptsGeneratedCount,
        receiptsPendingCount
      };
      const gatewayTransactions = await prisma.chapaTransaction.findMany({
        where: {
          paymentId: null,
          status: { in: ['PENDING', 'PROCESSING', 'FAILED', 'CANCELLED', 'EXPIRED'] },
          ...(req.user?.role === ROLES.ADMIN_DIRECTOR || !req.user
            ? (branchId && branchId !== 'ALL' ? { booking: { branchId } } : {})
            : { booking: { branchId: req.user.branchId } }),
          ...(search && search.trim()
            ? {
                OR: [
                  { txRef: { contains: search.trim() } },
                  { failureReason: { contains: search.trim() } },
                  { booking: { reference: { contains: search.trim() } } },
                  { booking: { title: { contains: search.trim() } } },
                  { customer: { fullName: { contains: search.trim() } } }
                ]
              }
            : {})
        },
        select: {
          id: true,
          txRef: true,
          amount: true,
          currency: true,
          paymentType: true,
          status: true,
          failureReason: true,
          createdAt: true,
          booking: { select: { id: true, reference: true, title: true, branch: { select: { id: true, name: true } } } },
          customer: { select: { fullName: true, email: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: 100
      });
      const paymentReviewLogs = payments.length
        ? await prisma.auditLog.findMany({
            where: {
              entity: 'Payment',
              entityId: { in: payments.map((payment) => payment.id) },
              action: 'PAYMENT_AMOUNT_REVIEW_REQUIRED'
            },
            orderBy: { timestamp: 'desc' },
            select: { entityId: true, newState: true, reason: true, timestamp: true }
          })
        : [];
      const amountReviewByPaymentId = new Map();
      paymentReviewLogs.forEach((entry) => {
        if (!amountReviewByPaymentId.has(entry.entityId)) {
          amountReviewByPaymentId.set(entry.entityId, {
            ...(entry.newState || {}),
            reasonText: entry.reason,
            flaggedAt: entry.timestamp
          });
        }
      });
      const paymentsWithReviewFlags = payments.map((payment) => ({
        ...payment,
        receipt: payment.receipt
          ? {
              ...payment.receipt,
              receiptNumber: formatReceiptNumber(payment.receipt.receiptNumber)
            }
          : null,
        amountReview: payment.chapaTransaction?.verificationData?.amountReview ||
          amountReviewByPaymentId.get(payment.id) ||
          null
      }));

      return sendSuccess(res, 200, 'Payments retrieved successfully.', {
        count: totalCount,
        summary,
        failedAttemptsCount: gatewayTransactions.length,
        pagination: parsedPage && parsedLimit ? {
          total: totalCount,
          page: parsedPage,
          limit: parsedLimit,
          totalPages: Math.max(1, Math.ceil(totalCount / parsedLimit))
        } : null,
        payments: paymentsWithReviewFlags,
        gatewayTransactions
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/payments/:id
   * Fetch full payment details, customer contact info, contract balance, previous payments
   */
  static async getPaymentById(req, res, next) {
    try {
      const { id } = req.params;

      const payment = await prisma.payment.findUnique({
        where: { id },
        include: {
          submittedBy: { select: { id: true, fullName: true, email: true, phone: true } },
          verification: {
            include: { verifiedBy: { select: { id: true, fullName: true, role: true } } }
          },
          receipt: true,
          chapaTransaction: true,
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              branchId: true,
              branch: { select: { id: true, name: true, address: true } },
              customerId: true,
              isTestBooking: true,
              paymentPosition: true,
              eventStatus: true,
              preferredDate: true,
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              contracts: {
                orderBy: { version: 'desc' },
                select: {
                  id: true,
                  version: true,
                  status: true,
                  totalAmount: true,
                  initialPaymentAmount: true,
                  finalPaymentAmount: true,
                  currency: true
                }
              },
              payments: {
                where: { status: 'VERIFIED' },
                include: {
                  receipt: { select: { id: true, receiptNumber: true, issuedAt: true } },
                  chapaTransaction: { select: { id: true, txRef: true } }
                },
                orderBy: { createdAt: 'desc' }
              },
              refunds: {
                select: { id: true, originalPaymentId: true, amount: true, status: true, reason: true, createdAt: true }
              }
            }
          }
        }
      });

      if (!payment) {
        throw new AppError('Payment not found.', 404);
      }

      if (req.user.role === ROLES.CUSTOMER && payment.booking.customerId !== req.user.id) {
        throw new AppError('Access denied: You do not have permission to view this payment.', 403);
      }
      if (
        req.user.role !== ROLES.ADMIN_DIRECTOR &&
        req.user.role !== ROLES.CUSTOMER &&
        (!req.user.branchId || payment.booking.branchId !== req.user.branchId)
      ) {
        throw new AppError('Access denied: this payment belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN');
      }

      const auditLogs = prisma.auditLog?.findMany
        ? await prisma.auditLog.findMany({
            where: {
              OR: [
                { entity: 'Payment', entityId: payment.id },
                ...(payment.chapaTransaction?.id
                  ? [{ entity: 'ChapaTransaction', entityId: payment.chapaTransaction.id }]
                  : [])
              ]
            },
            include: { actor: { select: { id: true, fullName: true, role: true } } },
            orderBy: { timestamp: 'desc' }
          })
        : [];
      const amountReviewLog = auditLogs.find((log) => log.action === 'PAYMENT_AMOUNT_REVIEW_REQUIRED') || null;

      // Financial balance calculations
      const activeContract = selectBookingContract(payment.booking?.contracts || []);
      const contractTotal = activeContract ? Number(activeContract.totalAmount) : 0;
      const includeSandbox = shouldIncludeSandboxPayments(payment.booking);
      const verifiedPayments = dedupeVerifiedPayments(payment.booking?.payments || [], {
        includeTestPayments: includeSandbox
      });
      const verifiedPaymentIds = new Set(verifiedPayments.map((p) => p.id));
      const processedRefunds = (payment.booking?.refunds || []).filter(
        (r) => r.status === 'PROCESSED' && verifiedPaymentIds.has(r.originalPaymentId)
      );
      const installmentAmounts = calculateInstallmentAmounts({
        contract: activeContract || {
          totalAmount: contractTotal,
          initialPaymentAmount: activeContract?.initialPaymentAmount || 0
        },
        payments: payment.booking?.payments || [],
        refunds: processedRefunds,
        includeTestPayments: includeSandbox
      });
      const totalVerifiedPaid = verifiedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
      const totalRefunded = processedRefunds.reduce((sum, r) => sum + Number(r.amount), 0);
      const netPaid = installmentAmounts.totalPaid;
      const outstandingBalance = installmentAmounts.remainingBalance;
      const paymentProgress = contractTotal > 0 ? Math.min(100, Math.round((netPaid / contractTotal) * 100)) : 0;

      // Filter previous verified payments excluding this specific payment
      const previousVerifiedPayments = verifiedPayments.filter((p) => p.id !== payment.id);

      const hasSeparateCustomerClaim = Boolean(
        payment.evidenceDocument &&
          !String(payment.evidenceDocument).startsWith('CHAPA_VERIFIED:')
      );

      return sendSuccess(res, 200, 'Payment details retrieved successfully.', {
        payment: {
          ...payment,
          receipt: payment.receipt
            ? {
                ...payment.receipt,
                receiptNumber: formatReceiptNumber(payment.receipt.receiptNumber)
              }
            : null,
          amountReview: payment.chapaTransaction?.verificationData?.amountReview || (
            amountReviewLog
              ? {
                  ...(amountReviewLog.newState || {}),
                  reasonText: amountReviewLog.reason,
                  flaggedAt: amountReviewLog.timestamp || amountReviewLog.createdAt
                }
              : null
          ),
          claimAudit: {
            hasSeparateCustomerClaim,
            submittedBy: payment.submittedBy || null,
            submittedAt: payment.createdAt,
            paymentDate: payment.paymentDate,
            paymentMethod: payment.paymentMethod,
            externalReference: payment.externalReference,
            evidenceDocument: payment.evidenceDocument || null,
            gatewayVerification: payment.chapaTransaction
              ? {
                  provider: 'Chapa',
                  txRef: payment.chapaTransaction.txRef,
                  chapaReference: payment.chapaTransaction.chapaReference,
                  status: payment.chapaTransaction.status,
                  verifiedAt: payment.chapaTransaction.verifiedAt,
                  failureReason: payment.chapaTransaction.failureReason,
                  verificationData: payment.chapaTransaction.verificationData || null
                }
              : null,
            financeReview: {
              officerName: payment.verification?.verifiedBy?.fullName || null,
              officerRole: payment.verification?.verifiedBy?.role || null,
              decision:
                payment.status === 'VERIFIED'
                  ? 'APPROVED'
                  : payment.status === 'REJECTED'
                  ? 'REJECTED'
                  : 'PENDING',
              verifiedAt: payment.verification?.verifiedAt || null,
              rejectionReason: payment.verification?.rejectionReason || null,
              notes: payment.verification?.notes || null
            },
            auditLogs: auditLogs.map((entry) => ({
              id: entry.id,
              action: entry.action,
              entity: entry.entity,
              reason: entry.reason,
              priorState: entry.priorState,
              newState: entry.newState,
              timestamp: entry.timestamp || entry.createdAt,
              actor: entry.actor || null
            }))
          },
          financialContext: {
            contractTotal,
            totalVerifiedPaid,
            totalRefunded,
            netPaid,
            outstandingBalance,
            depositRequired: installmentAmounts.depositRequired,
            depositPaid: installmentAmounts.depositPaid,
            depositRemaining: installmentAmounts.depositRemaining,
            finalBalanceRequired: installmentAmounts.finalBalanceRequired,
            finalBalancePaid: installmentAmounts.finalBalancePaid,
            finalBalanceRemaining: outstandingBalance,
            overpayment: installmentAmounts.overpayment,
            paymentProgress,
            activeContract,
            previousVerifiedPayments
          }
        }
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/payments/:id/verify
   * Finance officer approves or rejects payment claim
   */
  static async verifyPayment(req, res, next) {
    try {
      const { id } = req.params;
      const { isApproved, rejectionReason, notes } = req.body;

      if (typeof isApproved !== 'boolean') {
        throw new AppError('isApproved (boolean) is required.', 400);
      }

      const paymentForBranch = await prisma.payment.findUnique({
        where: { id },
        select: { booking: { select: { branchId: true } } }
      });
      if (
        req.user.role !== ROLES.ADMIN_DIRECTOR &&
        (!req.user.branchId || paymentForBranch?.booking?.branchId !== req.user.branchId)
      ) {
        throw new AppError('Access denied: this payment belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN');
      }

      const result = await FinanceService.verifyPayment({
        paymentId: id,
        verifiedById: req.user.id,
        isApproved,
        rejectionReason,
        notes
      });

      // Dispatch Customer + Assigned Branch Coordinator emails after payment approval/rejection
      prisma.payment.findUnique({
        where: { id },
        include: {
          receipt: true,
          chapaTransaction: true,
          verification: {
            include: { verifiedBy: { select: { id: true, fullName: true } } }
          },
          booking: {
            include: {
              branch: { select: { id: true, name: true, address: true } },
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
              package: { select: { name: true } },
              items: { select: { service: { select: { name: true } } } },
              contracts: {
                orderBy: { version: 'desc' },
                select: {
                  id: true,
                  version: true,
                  status: true,
                  totalAmount: true,
                  initialPaymentAmount: true,
                  serviceSnapshots: { select: { serviceTitle: true } }
                }
              },
              quotations: {
                where: { status: 'ACCEPTED' },
                orderBy: { version: 'desc' },
                take: 1,
                select: { lineItems: { select: { serviceTitle: true } } }
              },
              payments: {
                where: { status: 'VERIFIED' },
                select: {
                  id: true,
                  amount: true,
                  status: true,
                  environment: true,
                  paymentType: true,
                  paymentDate: true,
                  createdAt: true,
                  chapaTransaction: { select: { id: true, txRef: true } },
                  verification: { select: { verifiedAt: true } },
                  receipt: { select: { issuedAt: true } }
                }
              },
              refunds: {
                where: { status: 'PROCESSED' },
                select: { amount: true, originalPaymentId: true, status: true, processedAt: true, createdAt: true }
              }
            }
          }
        }
      }).then(async (payRecord) => {
        if (!payRecord || !payRecord.booking) return;
        const b = payRecord.booking;
        const cust = b.customer;
        const issuedReceipt = payRecord.receipt || result.receipt;

        if (isApproved) {
          let receiptSummary = null;
          let receiptPdfBuffer = null;
          let receiptFileName = null;
          if (issuedReceipt) {
            try {
              const generated = await buildPaymentReceiptPdfBuffer({
                payment: payRecord,
                receipt: issuedReceipt,
                isFinanceViewer: false
              });
              receiptSummary = generated.snapshot;
              receiptPdfBuffer = generated.pdfBuffer;
              receiptFileName = generated.fileName;
            } catch {
              receiptSummary = null;
            }
          }

          await emailNotificationService.sendPaymentVerified({
            payment: payRecord,
            receipt: issuedReceipt,
            receiptSummary,
            receiptPdfBuffer,
            receiptFileName,
            customer: cust,
            coordinator: b.assignedCoordinator,
            financeOfficer: req.user,
            booking: b
          }).catch(() => {});
        } else {
          await emailNotificationService.sendPaymentRejected({
            payment: payRecord,
            transaction: payRecord.chapaTransaction,
            customer: cust,
            coordinator: b.assignedCoordinator,
            financeOfficer: req.user,
            booking: b,
            reason: rejectionReason
          }).catch(() => {});
        }
      }).catch(() => {});

      const message = isApproved
        ? 'Payment verified successfully. Official receipt issued.'
        : 'Payment verification rejected.';

      return sendSuccess(res, 200, message, result);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/bookings/:bookingId/summary
   * Reconciled financial statement for a booking
   */
  static async getBookingFinancialSummary(req, res, next) {
    try {
      const { bookingId } = req.params;

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          contracts: {
            orderBy: { version: 'desc' }
          },
          payments: {
            include: { receipt: true, verification: true, chapaTransaction: true }
          },
          refunds: true
        }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      if (req.user.role === ROLES.CUSTOMER && booking.customerId !== req.user.id) {
        throw new AppError('Access denied.', 403);
      }
      if (
        req.user.role !== ROLES.ADMIN_DIRECTOR &&
        req.user.role !== ROLES.CUSTOMER &&
        (!req.user.branchId || booking.branchId !== req.user.branchId)
      ) {
        throw new AppError('Access denied: this booking belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN');
      }

      const activeContract = selectBookingContract(booking.contracts);
      const adjustments = await prisma.financialAdjustment.findMany({
        where: { bookingId },
        select: { amount: true, adjustmentType: true }
      });
      const adjustmentTotal = adjustments.reduce((total, adjustment) => {
        if (adjustment.adjustmentType === 'DEBIT') return total.add(adjustment.amount);
        if (adjustment.adjustmentType === 'CREDIT') return total.sub(adjustment.amount);
        return total;
      }, new Prisma.Decimal(0));
      const signedContractTotal = activeContract
        ? new Prisma.Decimal(activeContract.totalAmount)
        : new Prisma.Decimal(0);
      const adjustedContractTotal = signedContractTotal.add(adjustmentTotal);
      const totalContracted = adjustedContractTotal.greaterThan(0)
        ? adjustedContractTotal
        : new Prisma.Decimal(0);
      const initialDepositRequired = activeContract ? activeContract.initialPaymentAmount : new Prisma.Decimal(0);

      const includeSandbox = shouldIncludeSandboxPayments(booking);
      const eligiblePayments = booking.payments.filter(
        (payment) => includeSandbox || payment.environment === 'LIVE'
      );
      const verifiedPayments = dedupeVerifiedPayments(eligiblePayments, {
        includeTestPayments: includeSandbox
      });
      const testModeVerifiedPayments = booking.payments.filter(
        (p) => p.status === 'VERIFIED' && p.environment === 'TEST'
      );
      const totalVerifiedPaid = verifiedPayments.reduce((sum, p) => sum.add(p.amount), new Prisma.Decimal(0));
      const testModeVerifiedPaid = testModeVerifiedPayments.reduce((sum, p) => sum.add(p.amount), new Prisma.Decimal(0));

      const pendingPayments = eligiblePayments.filter((payment) =>
        ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(payment.status)
      );
      const totalPending = pendingPayments.reduce((sum, p) => sum.add(p.amount), new Prisma.Decimal(0));
      const testModePending = booking.payments
        .filter((p) => ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(p.status) && p.environment === 'TEST')
        .reduce((sum, p) => sum.add(p.amount), new Prisma.Decimal(0));

      const verifiedPaymentIds = new Set(verifiedPayments.map((payment) => payment.id));
      const processedRefunds = booking.refunds.filter(
        (refund) => refund.status === 'PROCESSED' && verifiedPaymentIds.has(refund.originalPaymentId)
      );
      const totalRefunded = processedRefunds.reduce((sum, refund) => sum.add(refund.amount), new Prisma.Decimal(0));
      const installmentAmounts = calculateInstallmentAmounts({
        contract: {
          ...(activeContract || {}),
          totalAmount: totalContracted,
          initialPaymentAmount: initialDepositRequired
        },
        payments: booking.payments,
        refunds: processedRefunds,
        includeTestPayments: includeSandbox
      });
      const finalPaymentDue = new Prisma.Decimal(installmentAmounts.finalBalanceRequired);
      const netPaid = new Prisma.Decimal(installmentAmounts.totalPaid);
      const balanceOutstanding = new Prisma.Decimal(installmentAmounts.remainingBalance);
      let paymentPosition = 'UNPAID';
      if (netPaid.greaterThan(0)) {
        paymentPosition = balanceOutstanding.isZero() ? 'PAID' : 'PARTIALLY_PAID';
      }
      if (booking.eventStatus === 'COMPLETED' && paymentPosition !== 'PAID') {
        paymentPosition = 'BALANCE_OUTSTANDING';
      }

      return sendSuccess(res, 200, 'Financial summary retrieved.', {
        summary: {
          bookingId: booking.id,
          reference: booking.reference,
          currency: 'ETB',
          totalContracted,
          initialDepositRequired,
          finalPaymentDue,
          initialDepositPaid: installmentAmounts.depositPaid,
          initialDepositRemaining: installmentAmounts.depositRemaining,
          totalVerifiedPaid,
          testModeVerifiedPaid,
          totalPending,
          testModePending,
          totalRefunded,
          netPaid,
          balanceOutstanding: balanceOutstanding.lessThan(0) ? new Prisma.Decimal(0) : balanceOutstanding,
          paymentPosition,
          isContractSigned: Boolean(activeContract),
          adjustments,
          payments: booking.payments,
          refunds: processedRefunds
        }
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/refunds
   * Retrieve all refund claims and financial adjustments with summary cards and eligible selection records
   */
  static async getAllRefundsAndAdjustments(req, res, next) {
    try {
      const {
        search,
        type,
        status,
        startDate,
        endDate,
        sortBy = 'date',
        sortOrder = 'desc',
        page,
        limit
      } = req.query;

      // 1. Fetch refunds
      const refunds = await prisma.refund.findMany({
        where:
          req.user.role === ROLES.ADMIN_DIRECTOR
            ? {}
            : req.user.branchId
              ? { booking: { branchId: req.user.branchId } }
              : { booking: { branchId: null } },
        include: {
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              isTestBooking: true,
              preferredDate: true,
              eventStatus: true,
              paymentPosition: true,
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              contracts: {
                where: { status: { in: ['SIGNED', 'PARTIALLY_SIGNED', 'PREPARED', 'SENT'] } },
                orderBy: { version: 'desc' },
                take: 1,
                select: {
                  id: true,
                  version: true,
                  totalAmount: true,
                  initialPaymentAmount: true,
                  serviceSnapshots: { select: { serviceTitle: true } }
                }
              },
              quotations: {
                where: { status: 'ACCEPTED' },
                orderBy: { version: 'desc' },
                take: 1,
                select: {
                  lineItems: { select: { serviceTitle: true } }
                }
              }
            }
          },
          originalPayment: {
            select: {
              id: true,
              amount: true,
              currency: true,
              paymentMethod: true,
              paymentType: true,
              externalReference: true,
              environment: true,
              status: true,
              createdAt: true
            }
          },
          approvedBy: { select: { id: true, fullName: true, email: true, role: true } },
          processedBy: { select: { id: true, fullName: true, email: true, role: true } }
        },
        orderBy: { createdAt: 'desc' }
      });

      // 2. Fetch financial adjustments
      const adjustments = await prisma.financialAdjustment.findMany({
        orderBy: { createdAt: 'desc' }
      });

      // Fetch bookings and approvers for adjustments
      const adjBookingIds = [...new Set(adjustments.map((a) => a.bookingId))];
      const adjApproverIds = [...new Set(adjustments.map((a) => a.approvedById))];
      const [adjBookings, adjApprovers] = await Promise.all([
        prisma.booking.findMany({
          where: {
            id: { in: adjBookingIds },
            ...(req.user.role === ROLES.ADMIN_DIRECTOR
              ? {}
              : req.user.branchId
                ? { branchId: req.user.branchId }
                : { branchId: null })
          },
          select: {
            id: true,
            reference: true,
            title: true,
            isTestBooking: true,
            preferredDate: true,
            eventStatus: true,
            paymentPosition: true,
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            contracts: {
              where: { status: { in: ['SIGNED', 'PARTIALLY_SIGNED', 'PREPARED', 'SENT'] } },
              select: { id: true, version: true, totalAmount: true }
            }
          }
        }),
        prisma.user.findMany({
          where: { id: { in: adjApproverIds } },
          select: { id: true, fullName: true, email: true, role: true }
        })
      ]);
      const adjBookingMap = new Map(adjBookings.map((b) => [b.id, b]));
      const adjApproverMap = new Map(adjApprovers.map((u) => [u.id, u]));
      const scopedAdjustments = adjustments.filter((adjustment) =>
        adjBookingMap.has(adjustment.bookingId)
      );

      // 3. Normalize into unified records
      const normalizedRefunds = refunds.map((r) => {
        const isTest = r.originalPayment?.environment === 'TEST' || Boolean(r.booking?.isTestBooking);
        return {
          id: r.id,
          recordType: 'REFUND',
          typeLabel: 'Refund',
          reference: `REF-${r.id.slice(0, 8).toUpperCase()}`,
          amount: Number(r.amount),
          currency: r.currency || 'ETB',
          reason: r.reason,
          status: r.status || 'PENDING_APPROVAL',
          isTest,
          createdAt: r.createdAt,
          processedAt: r.processedAt,
          bookingId: r.bookingId,
          booking: r.booking,
          originalPayment: r.originalPayment,
          approvedBy: r.approvedBy,
          processedBy: r.processedBy
        };
      });

      const normalizedAdjustments = scopedAdjustments.map((a) => {
        const booking = adjBookingMap.get(a.bookingId) || null;
        const isTest = Boolean(booking?.isTestBooking);
        const isCredit = a.adjustmentType === 'CREDIT';
        return {
          id: a.id,
          recordType: isCredit ? 'CREDIT_ADJUSTMENT' : 'DEBIT_ADJUSTMENT',
          typeLabel: isCredit ? 'Credit Adjustment' : 'Debit Adjustment',
          reference: `ADJ-${a.id.slice(0, 8).toUpperCase()}`,
          amount: Number(a.amount),
          currency: 'ETB',
          reason: a.reason,
          status: 'PROCESSED',
          isTest,
          createdAt: a.createdAt,
          processedAt: a.createdAt,
          bookingId: a.bookingId,
          booking,
          originalPayment: null,
          approvedBy: adjApproverMap.get(a.approvedById) || null,
          processedBy: adjApproverMap.get(a.approvedById) || null
        };
      });

      // 4. Summary cards calculation (strictly real funds, excluding TEST)
      const liveRefunds = normalizedRefunds.filter((r) => !r.isTest);
      const liveAdjustments = normalizedAdjustments.filter((a) => !a.isTest);

      const pendingApprovalCount = liveRefunds.filter(
        (r) => r.status === 'PENDING_APPROVAL' || r.status === 'PENDING'
      ).length;

      const approvedPendingDisbursementAmount = liveRefunds
        .filter((r) => r.status === 'APPROVED')
        .reduce((sum, r) => sum + r.amount, 0);

      const totalRefundedAmount = liveRefunds
        .filter((r) => r.status === 'PROCESSED')
        .reduce((sum, r) => sum + r.amount, 0);

      const creditAdjustments = liveAdjustments.filter((a) => a.recordType === 'CREDIT_ADJUSTMENT');
      const debitAdjustments = liveAdjustments.filter((a) => a.recordType === 'DEBIT_ADJUSTMENT');

      const creditAdjustmentsAmount = creditAdjustments.reduce((sum, a) => sum + a.amount, 0);
      const debitAdjustmentsAmount = debitAdjustments.reduce((sum, a) => sum + a.amount, 0);

      const summary = {
        pendingApprovalCount,
        approvedPendingDisbursementAmount,
        totalRefundedAmount,
        adjustmentsCount: liveAdjustments.length,
        adjustmentsCreditAmount: creditAdjustmentsAmount,
        adjustmentsDebitAmount: debitAdjustmentsAmount,
        netAdjustmentsAmount: debitAdjustmentsAmount - creditAdjustmentsAmount
      };

      // 5. Eligible payments for the New Refund Modal
      const verifiedPayments = await prisma.payment.findMany({
        where: { status: 'VERIFIED' },
        include: {
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { fullName: true, email: true, phone: true } },
              contracts: {
                where: { status: { in: ['SIGNED', 'PARTIALLY_SIGNED'] } },
                select: { id: true, totalAmount: true }
              }
            }
          },
          refunds: {
            where: { status: { not: 'REJECTED' } },
            select: { amount: true, status: true }
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      const eligiblePayments = verifiedPayments.map((p) => {
        const totalRefundedOnPayment = (p.refunds || []).reduce((sum, r) => sum + Number(r.amount), 0);
        const origAmount = Number(p.amount);
        const remainingRefundable = Math.max(0, origAmount - totalRefundedOnPayment);
        return {
          paymentId: p.id,
          bookingId: p.bookingId,
          bookingReference: p.booking?.reference,
          bookingTitle: p.booking?.title,
          customerName: p.booking?.customer?.fullName || 'Valued Customer',
          customerEmail: p.booking?.customer?.email,
          customerPhone: p.booking?.customer?.phone,
          originalAmount: origAmount,
          totalRefunded: totalRefundedOnPayment,
          remainingRefundable,
          paymentMethod: p.paymentMethod,
          externalReference: p.externalReference,
          paymentDate: p.paymentDate || p.createdAt
        };
      }).filter((p) => p.remainingRefundable > 0);

      // 6. Eligible bookings for the New Adjustment Modal
      const eligibleBookings = await prisma.booking.findMany({
        where: { isTestBooking: false },
        select: {
          id: true,
          reference: true,
          title: true,
          preferredDate: true,
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          contracts: {
            where: { status: { in: ['SIGNED', 'PARTIALLY_SIGNED', 'PREPARED', 'SENT'] } },
            select: { id: true, version: true, totalAmount: true }
          }
        },
        orderBy: { preferredDate: 'asc' }
      });

      // 7. Combine records and apply filters
      let combined = [...normalizedRefunds, ...normalizedAdjustments];

      // Filter by type
      if (type && type !== 'ALL') {
        const upperType = type.toUpperCase();
        if (upperType === 'REFUNDS' || upperType === 'REFUND') {
          combined = combined.filter((item) => item.recordType === 'REFUND');
        } else if (upperType === 'ADJUSTMENTS' || upperType === 'ADJUSTMENT') {
          combined = combined.filter((item) => item.recordType === 'CREDIT_ADJUSTMENT' || item.recordType === 'DEBIT_ADJUSTMENT');
        } else if (upperType === 'CREDIT_ADJUSTMENT') {
          combined = combined.filter((item) => item.recordType === 'CREDIT_ADJUSTMENT');
        } else if (upperType === 'DEBIT_ADJUSTMENT') {
          combined = combined.filter((item) => item.recordType === 'DEBIT_ADJUSTMENT');
        }
      }

      // Filter by status
      if (status && status !== 'ALL') {
        const upperStatus = status.toUpperCase();
        if (upperStatus === 'PENDING' || upperStatus === 'PENDING_APPROVAL') {
          combined = combined.filter((item) => item.status === 'PENDING_APPROVAL' || item.status === 'PENDING');
        } else {
          combined = combined.filter((item) => item.status === upperStatus);
        }
      }

      // Filter by date range
      if (startDate || endDate) {
        if (startDate) {
          const start = new Date(startDate);
          combined = combined.filter((item) => new Date(item.createdAt) >= start);
        }
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          combined = combined.filter((item) => new Date(item.createdAt) <= end);
        }
      }

      // Filter by search text
      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        combined = combined.filter((item) => {
          const custName = item.booking?.customer?.fullName?.toLowerCase() || '';
          const bookingRef = item.booking?.reference?.toLowerCase() || '';
          const origPayRef = item.originalPayment?.externalReference?.toLowerCase() || '';
          const recRef = item.reference.toLowerCase();
          const reason = item.reason.toLowerCase();
          return (
            custName.includes(q) ||
            bookingRef.includes(q) ||
            origPayRef.includes(q) ||
            recRef.includes(q) ||
            reason.includes(q)
          );
        });
      }

      // Sorting
      combined.sort((a, b) => {
        let valA = a.createdAt;
        let valB = b.createdAt;
        if (sortBy === 'amount') {
          valA = a.amount;
          valB = b.amount;
        } else if (sortBy === 'reference') {
          valA = a.reference;
          valB = b.reference;
        } else if (sortBy === 'customer') {
          valA = a.booking?.customer?.fullName || '';
          valB = b.booking?.customer?.fullName || '';
        }
        if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
        if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
        return 0;
      });

      // Pagination
      const parsedPage = page ? Math.max(1, parseInt(page, 10)) : 1;
      const parsedLimit = limit ? Math.max(1, parseInt(limit, 10)) : 10;
      const totalCount = combined.length;
      const totalPages = Math.max(1, Math.ceil(totalCount / parsedLimit));
      const paginatedRecords = page && limit
        ? combined.slice((parsedPage - 1) * parsedLimit, parsedPage * parsedLimit)
        : combined;

      return sendSuccess(res, 200, 'Refunds and adjustments retrieved successfully.', {
        summary,
        pagination: {
          total: totalCount,
          page: parsedPage,
          limit: parsedLimit,
          totalPages
        },
        records: paginatedRecords,
        eligiblePayments,
        eligibleBookings
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/finance/refunds
   * Create a new refund request (starts at PENDING_APPROVAL unless Admin Director auto-approves)
   */
  static async createRefundRequest(req, res, next) {
    try {
      const { bookingId, originalPaymentId, amount, reason, notes, refundMethod, autoApprove } = req.body;

      if (!bookingId || !amount || !reason) {
        throw new AppError('bookingId, amount, and reason are required.', 400);
      }

      const amountDec = new Prisma.Decimal(amount);
      if (amountDec.lessThanOrEqualTo(0)) {
        throw new AppError('Refund amount must be greater than zero.', 400);
      }

      let originalPayment = null;
      if (originalPaymentId) {
        originalPayment = await prisma.payment.findUnique({
          where: { id: originalPaymentId },
          include: {
            refunds: {
              where: { status: { not: 'REJECTED' } },
              select: { amount: true, status: true }
            },
            booking: { select: { id: true, reference: true } }
          }
        });

        if (!originalPayment) {
          throw new AppError('Original payment record not found.', 404);
        }

        if (originalPayment.status !== 'VERIFIED') {
          throw new AppError('Only VERIFIED payments are eligible for refund.', 400);
        }

        const alreadyRefunded = (originalPayment.refunds || []).reduce(
          (sum, r) => sum.add(r.amount),
          new Prisma.Decimal(0)
        );
        const maxRefundable = originalPayment.amount.sub(alreadyRefunded);
        if (amountDec.greaterThan(maxRefundable)) {
          throw new AppError(
            `Refund amount of ${amountDec} ETB exceeds the remaining refundable amount of ${maxRefundable} ETB on this payment.`,
            400
          );
        }
      }

      // Determine initial status based on role and explicit autoApprove request
      const isDirector = req.user.role === ROLES.ADMIN_DIRECTOR;
      const initialStatus = (isDirector && autoApprove) ? 'APPROVED' : 'PENDING_APPROVAL';

      const fullReason = notes && notes.trim()
        ? `${reason.trim()} | Method: ${refundMethod || 'Original Channel'} | Notes: ${notes.trim()}`
        : `${reason.trim()} | Method: ${refundMethod || 'Original Channel'}`;

      const refund = await prisma.$transaction(async (tx) => {
        const newRefund = await tx.refund.create({
          data: {
            bookingId,
            originalPaymentId,
            amount: amountDec,
            currency: 'ETB',
            reason: fullReason,
            approvedById: req.user.id,
            status: initialStatus
          }
        });

        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: initialStatus === 'APPROVED' ? 'REFUND_REQUEST_APPROVED' : 'REFUND_REQUEST_CREATED',
            entity: 'Refund',
            entityId: newRefund.id,
            reason: fullReason,
            metadata: {
              bookingId,
              originalPaymentId,
              amount: Number(amountDec),
              status: initialStatus
            }
          }
        });

        return newRefund;
      });

      return sendSuccess(res, 201, 'Refund request created successfully.', { refund });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/finance/refunds/:id/approve
   * Authorize a pending refund claim (Separation of duties: Admin Director or authorized approver)
   */
  static async approveRefund(req, res, next) {
    try {
      const { id } = req.params;

      const refund = await prisma.refund.findUnique({
        where: { id },
        include: {
          booking: {
            select: { id: true, reference: true, customerId: true }
          }
        }
      });

      if (!refund) {
        throw new AppError('Refund record not found.', 404);
      }

      if (refund.status === 'APPROVED') {
        return sendSuccess(res, 200, 'Refund is already approved.', { refund });
      }

      if (refund.status === 'PROCESSED') {
        throw new AppError('Cannot re-approve an already processed refund.', 400);
      }

      if (refund.status === 'REJECTED') {
        throw new AppError('Cannot approve a rejected refund request.', 400);
      }

      // Check permissions: only ADMIN_DIRECTOR or users with APPROVE_REFUNDS permission
      const hasApprovePerm = permissions.hasPermission(req.user.role, permissions.PERMISSIONS.APPROVE_REFUNDS) || req.user.role === ROLES.ADMIN_DIRECTOR;
      if (!hasApprovePerm) {
        throw new AppError('Access denied: You do not have permission to approve refunds.', 403);
      }

      // Separation of duties: regular Finance officer cannot self-approve their own created refund
      if (req.user.role !== ROLES.ADMIN_DIRECTOR && refund.approvedById === req.user.id) {
        throw new AppError('Separation of duties violation: You cannot approve your own refund request. Approval must be completed by the Admin Director.', 403);
      }

      const updatedRefund = await prisma.$transaction(async (tx) => {
        const approved = await tx.refund.update({
          where: { id },
          data: {
            status: 'APPROVED',
            approvedById: req.user.id
          }
        });

        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'REFUND_APPROVED',
            entity: 'Refund',
            entityId: id,
            metadata: {
              amount: Number(refund.amount),
              bookingReference: refund.booking?.reference
            }
          }
        });

        return approved;
      });

      return sendSuccess(res, 200, 'Refund request approved successfully.', { refund: updatedRefund });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/finance/refunds/:id/reject
   * Reject a refund request with mandatory documented reason
   */
  static async rejectRefund(req, res, next) {
    try {
      const { id } = req.params;
      const { rejectionReason } = req.body;

      if (!rejectionReason || !rejectionReason.trim()) {
        throw new AppError('rejectionReason is required when rejecting a refund claim.', 400);
      }

      const refund = await prisma.refund.findUnique({
        where: { id },
        include: {
          booking: {
            select: { id: true, reference: true, customerId: true }
          }
        }
      });

      if (!refund) {
        throw new AppError('Refund record not found.', 404);
      }

      if (refund.status === 'PROCESSED') {
        throw new AppError('Cannot reject an already processed refund.', 400);
      }

      const updatedRefund = await prisma.$transaction(async (tx) => {
        const rejected = await tx.refund.update({
          where: { id },
          data: {
            status: 'REJECTED',
            reason: `${refund.reason} [REJECTED: ${rejectionReason.trim()}]`
          }
        });

        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'REFUND_REJECTED',
            entity: 'Refund',
            entityId: id,
            reason: rejectionReason.trim(),
            metadata: {
              amount: Number(refund.amount),
              bookingReference: refund.booking?.reference,
              previousStatus: refund.status
            }
          }
        });

        if (refund.booking?.customerId) {
          await tx.notification.create({
            data: {
              recipientId: refund.booking.customerId,
              title: 'Refund Request Rejected',
              message: `Your refund request for booking ${refund.booking.reference} could not be approved. Reason: ${rejectionReason.trim()}`,
              type: 'REFUND_REJECTED',
              link: '/portal/payments'
            }
          });
        }

        return rejected;
      });

      return sendSuccess(res, 200, 'Refund request rejected successfully.', { refund: updatedRefund });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/finance/refunds/:id/process
   * Execute disbursement of an approved refund
   */
  static async processRefundExecution(req, res, next) {
    try {
      const { id } = req.params;
      const { refundTransactionRef, refundMethod, notes } = req.body;

      const refund = await prisma.refund.findUnique({
        where: { id },
        include: {
          booking: {
            select: { id: true, reference: true, customerId: true }
          }
        }
      });

      if (!refund) {
        throw new AppError('Refund record not found.', 404);
      }

      if (refund.status !== 'APPROVED') {
        throw new AppError(`Only APPROVED refunds can be processed for disbursement. Current status: ${refund.status}`, 400);
      }

      const processedRefund = await prisma.$transaction(async (tx) => {
        const updatedReason = refundTransactionRef
          ? `${refund.reason} [Disbursed: Ref ${refundTransactionRef}, Channel: ${refundMethod || 'Bank Transfer'}${notes ? `, Notes: ${notes}` : ''}]`
          : refund.reason;

        const processed = await tx.refund.update({
          where: { id },
          data: {
            status: 'PROCESSED',
            processedById: req.user.id,
            processedAt: new Date(),
            reason: updatedReason
          }
        });

        await FinanceService.recalculateBookingPaymentPosition(tx, refund.bookingId);

        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'REFUND_PROCESSED',
            entity: 'Refund',
            entityId: id,
            reason: notes || 'Refund disbursement completed',
            metadata: {
              refundTransactionRef,
              refundMethod,
              amount: Number(refund.amount),
              bookingReference: refund.booking?.reference
            }
          }
        });

        if (refund.booking?.customerId) {
          await tx.notification.create({
            data: {
              recipientId: refund.booking.customerId,
              title: 'Refund Processed',
              message: `Your refund of ${Number(refund.amount).toLocaleString()} ETB for booking ${refund.booking.reference} has been processed via ${refundMethod || 'Electronic Transfer'}. Disbursement Ref: ${refundTransactionRef || 'N/A'}.`,
              type: 'REFUND_PROCESSED',
              link: '/portal/payments'
            }
          });
        }

        return processed;
      });

      return sendSuccess(res, 200, 'Refund disbursement processed successfully.', { refund: processedRefund });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/finance/adjustments
   * Record an authorized debit or credit adjustment on customer account
   */
  static async createFinancialAdjustment(req, res, next) {
    try {
      const { bookingId, adjustmentType, amount, reason, authorizationRef } = req.body;

      if (!bookingId || !adjustmentType || !amount || !reason) {
        throw new AppError('bookingId, adjustmentType, amount, and reason are required.', 400);
      }

      if (!['CREDIT', 'DEBIT'].includes(adjustmentType.toUpperCase())) {
        throw new AppError('adjustmentType must be either CREDIT or DEBIT.', 400);
      }

      const amountDec = new Prisma.Decimal(amount);
      if (amountDec.lessThanOrEqualTo(0)) {
        throw new AppError('Adjustment amount must be greater than zero.', 400);
      }

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        select: { id: true, reference: true, customerId: true }
      });

      if (!booking) {
        throw new AppError('Booking record not found.', 404);
      }

      const cleanType = adjustmentType.toUpperCase();
      const fullReason = authorizationRef && authorizationRef.trim()
        ? `${reason.trim()} (Auth: ${authorizationRef.trim()})`
        : reason.trim();

      const adjustment = await prisma.$transaction(async (tx) => {
        const newAdjustment = await tx.financialAdjustment.create({
          data: {
            bookingId,
            amount: amountDec,
            adjustmentType: cleanType,
            reason: fullReason,
            approvedById: req.user.id
          }
        });

        await FinanceService.recalculateBookingPaymentPosition(tx, bookingId);

        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'FINANCIAL_ADJUSTMENT_CREATED',
            entity: 'FinancialAdjustment',
            entityId: newAdjustment.id,
            reason: fullReason,
            metadata: {
              bookingReference: booking.reference,
              adjustmentType: cleanType,
              amount: Number(amountDec),
              authorizationRef: authorizationRef || 'N/A'
            }
          }
        });

        if (booking.customerId) {
          const typeLabel = cleanType === 'CREDIT' ? 'Credit Note / Waiver' : 'Additional Fee / Debit';
          await tx.notification.create({
            data: {
              recipientId: booking.customerId,
              title: `Account Balance Adjustment: ${typeLabel}`,
              message: `A financial adjustment of ${Number(amountDec).toLocaleString()} ETB (${typeLabel}) was applied to your booking ${booking.reference}. Reason: ${fullReason}`,
              type: 'FINANCIAL_ADJUSTMENT',
              link: '/portal/payments'
            }
          });
        }

        return newAdjustment;
      });

      return sendSuccess(res, 201, 'Financial adjustment recorded successfully.', { adjustment });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/finance/refunds (Backwards compatibility wrapper)
   */
  static async processRefund(req, res, next) {
    return FinanceController.createRefundRequest(req, res, next);
  }

  /**
   * GET /api/finance/receipts/:receiptNumber
   * Retrieve Finance-approved receipt details for display and auditing
   */
  static async getReceiptByNumber(req, res, next) {
    try {
      const { receiptNumber } = req.params;

      const receiptInclude = {
        booking: {
          select: {
            id: true,
            reference: true,
            title: true,
            branchId: true,
            isTestBooking: true,
            eventType: true,
            specialRequirements: true,
            preferredDate: true,
            city: true,
            branch: { select: { id: true, name: true, address: true } },
            package: { select: { name: true } },
            items: { select: { service: { select: { name: true } } } },
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { fullName: true, email: true, phone: true } },
            contracts: {
              orderBy: { version: 'desc' },
              select: {
                id: true,
                version: true,
                status: true,
                totalAmount: true,
                initialPaymentAmount: true,
                serviceSnapshots: { select: { serviceTitle: true } }
              }
            },
            quotations: {
              where: { status: 'ACCEPTED' },
              orderBy: { version: 'desc' },
              take: 1,
              select: {
                lineItems: { select: { serviceTitle: true } }
              }
            },
            payments: {
              where: { status: 'VERIFIED' },
              select: {
                id: true,
                amount: true,
                status: true,
                environment: true,
                paymentType: true,
                paymentDate: true,
                createdAt: true,
                chapaTransaction: { select: { id: true, txRef: true } },
                verification: { select: { verifiedAt: true } },
                receipt: { select: { issuedAt: true } }
              }
            },
            refunds: {
              where: { status: 'PROCESSED' },
              select: { amount: true, originalPaymentId: true, status: true, processedAt: true, createdAt: true }
            }
          }
        },
        payment: {
          include: {
            chapaTransaction: { select: { id: true, txRef: true } },
            verification: {
              include: { verifiedBy: { select: { id: true, fullName: true, role: true } } }
            }
          }
        }
      };

      const lookupCandidates = getReceiptNumberLookupCandidates(receiptNumber);
      let receipt = await prisma.receipt.findUnique({
        where: { receiptNumber },
        include: receiptInclude
      });
      if (!receipt && lookupCandidates.length > 1 && prisma.receipt.findFirst) {
        receipt = await prisma.receipt.findFirst({
          where: { receiptNumber: { in: lookupCandidates } },
          include: receiptInclude
        });
      }

      if (!receipt) {
        throw new AppError('Receipt not found.', 404);
      }

      if (receipt.payment?.status !== 'VERIFIED') {
        throw new AppError('Receipt is available only after Finance approval.', 404);
      }

      // Check permission
      if (req.user.role === ROLES.CUSTOMER && receipt.booking?.customer?.id !== req.user.id) {
        throw new AppError('Access denied: You do not have permission to view this receipt.', 403);
      }

      const isFinanceViewer = [ROLES.FINANCE, ROLES.ADMIN_DIRECTOR].includes(req.user.role);
      const companyIdentity = await resolveReceiptCompanyIdentity();
      const paymentForSnapshot = {
        ...receipt.payment,
        receipt: { issuedAt: receipt.issuedAt }
      };

      return sendSuccess(res, 200, 'Official receipt retrieved successfully.', {
        receipt: buildReceiptPayload({
          receipt,
          payment: paymentForSnapshot,
          booking: receipt.booking,
          companyIdentity,
          isFinanceViewer
        })
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/finance/payments/:id/receipt
   * Issue receipt for an eligible Finance-verified payment
   */
  static async generateReceipt(req, res, next) {
    try {
      const { id } = req.params;

      const payment = await prisma.payment.findUnique({
        where: { id },
        include: {
          receipt: true,
          chapaTransaction: { select: { id: true, txRef: true } },
          booking: {
            include: {
              branch: { select: { id: true, name: true, address: true } },
              package: { select: { name: true } },
              items: { select: { service: { select: { name: true } } } },
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { fullName: true, email: true, phone: true } },
              contracts: {
                orderBy: { version: 'desc' },
                select: {
                  id: true,
                  version: true,
                  status: true,
                  totalAmount: true,
                  initialPaymentAmount: true,
                  serviceSnapshots: { select: { serviceTitle: true } }
                }
              },
              quotations: {
                where: { status: 'ACCEPTED' },
                orderBy: { version: 'desc' },
                take: 1,
                select: {
                  lineItems: { select: { serviceTitle: true } }
                }
              },
              payments: {
                where: { status: 'VERIFIED' },
                select: {
                  id: true,
                  amount: true,
                  status: true,
                  environment: true,
                  paymentType: true,
                  paymentDate: true,
                  createdAt: true,
                  chapaTransaction: { select: { id: true, txRef: true } },
                  verification: { select: { verifiedAt: true } },
                  receipt: { select: { issuedAt: true } }
                }
              },
              refunds: {
                where: { status: 'PROCESSED' },
                select: { amount: true, originalPaymentId: true, status: true, processedAt: true, createdAt: true }
              }
            }
          },
          verification: {
            include: { verifiedBy: { select: { id: true, fullName: true, role: true } } }
          }
        }
      });

      if (!payment) {
        throw new AppError('Payment record not found.', 404);
      }

      if (payment.status !== 'VERIFIED') {
        throw new AppError('Only VERIFIED payments are eligible for official receipt generation.', 400);
      }

      const companyIdentity = await resolveReceiptCompanyIdentity();

      if (payment.receipt) {
        return sendSuccess(res, 200, 'Official receipt already exists for this payment.', {
          receipt: {
            ...payment.receipt,
            ...buildReceiptPayload({
              receipt: payment.receipt,
              payment,
              booking: payment.booking,
              companyIdentity,
              isFinanceViewer: true
            })
          },
          isDuplicate: true
        });
      }

      const receipt = await prisma.$transaction(async (tx) => {
        const receiptNumber = await generateNextAzraReceiptNumber(
          tx.receipt?.findMany || tx.receipt?.count ? tx : prisma
        );
        const newReceipt = await tx.receipt.create({
          data: {
            receiptNumber,
            bookingId: payment.bookingId,
            paymentId: payment.id,
            amount: payment.amount,
            currency: payment.currency || 'ETB',
            environment: payment.environment,
            issuedById: req.user.id
          }
        });

        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'RECEIPT_GENERATED',
            entity: 'Receipt',
            entityId: newReceipt.id,
            metadata: {
              receiptNumber,
              paymentId: payment.id,
              bookingReference: payment.booking?.reference,
              amount: Number(payment.amount)
            }
          }
        });

        return newReceipt;
      });

      return sendSuccess(res, 201, 'Official receipt generated successfully.', {
        receipt: buildReceiptPayload({
          receipt,
          payment: { ...payment, receipt },
          booking: payment.booking,
          companyIdentity,
          isFinanceViewer: true
        })
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/payments/:id/receipt/pdf
   * Download the AZRA receipt for a Finance-approved payment.
   */
  static async downloadReceiptPdf(req, res, next) {
    try {
      const payment = await prisma.payment.findUnique({
        where: { id: req.params.id },
        include: {
          receipt: true,
          chapaTransaction: { select: { id: true, txRef: true } },
          booking: {
            include: {
              branch: { select: { id: true, name: true, address: true } },
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { fullName: true, email: true, phone: true } },
              package: { select: { name: true } },
              items: { select: { service: { select: { name: true } } } },
              contracts: {
                orderBy: { version: 'desc' },
                select: {
                  id: true,
                  version: true,
                  status: true,
                  totalAmount: true,
                  initialPaymentAmount: true,
                  serviceSnapshots: { select: { serviceTitle: true } }
                }
              },
              quotations: {
                where: { status: 'ACCEPTED' },
                orderBy: { version: 'desc' },
                take: 1,
                select: {
                  lineItems: { select: { serviceTitle: true } }
                }
              },
              payments: {
                where: { status: 'VERIFIED' },
                select: {
                  id: true,
                  amount: true,
                  status: true,
                  environment: true,
                  paymentType: true,
                  paymentDate: true,
                  createdAt: true,
                  chapaTransaction: { select: { id: true, txRef: true } },
                  verification: { select: { verifiedAt: true } },
                  receipt: { select: { issuedAt: true } }
                }
              },
              refunds: {
                where: { status: 'PROCESSED' },
                select: { amount: true, originalPaymentId: true, status: true, processedAt: true, createdAt: true }
              }
            }
          },
          verification: {
            include: { verifiedBy: { select: { id: true, fullName: true } } }
          }
        }
      });

      if (!payment || payment.status !== 'VERIFIED' || !payment.receipt) {
        throw new AppError('A receipt is available only after Finance verification and approval.', 404);
      }

      if (req.user.role === ROLES.CUSTOMER && payment.booking?.customer?.id !== req.user.id) {
        throw new AppError('Access denied: You do not have permission to download this payment document.', 403);
      }

      const isFinanceViewer = [ROLES.FINANCE, ROLES.ADMIN_DIRECTOR].includes(req.user.role);
      const { pdfBuffer, fileName } = await buildPaymentReceiptPdfBuffer({
        payment,
        receipt: payment.receipt,
        isFinanceViewer
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('Content-Length', pdfBuffer.length);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.status(200).send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/balances
   * Retrieve list of customer balances with calculated contract totals, verified paid,
   * outstanding balances, contractual due dates, and payment status.
   */
  static async getOutstandingBalances(req, res, next) {
    try {
      const {
        search,
        eventType,
        paymentStatus,
        branchId,
        startDate,
        endDate,
        sortBy = 'eventDate',
        sortOrder = 'asc',
        page,
        limit
      } = req.query;

      // Base query condition
      const where = {};

      if ([ROLES.FINANCE, ROLES.ADMIN_DIRECTOR].includes(req.user.role)) {
        where.status = { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'] };
        where.contracts = { some: { status: 'SIGNED' } };
      }

      if (req.user.role === ROLES.FINANCE) {
        if (!req.user.branchId) {
          if (config.nodeEnv !== 'test') {
            throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
          }
        } else {
          where.branchId = req.user.branchId;
        }
      } else if (req.user.role === ROLES.ADMIN_DIRECTOR && branchId && branchId !== 'ALL') {
        where.branchId = branchId;
      }

      // If customer role, restrict to their own records
      if (req.user.role === ROLES.CUSTOMER) {
        where.customerId = req.user.id;
      } else if (req.user.role === ROLES.COORDINATOR) {
        where.assignedCoordinatorId = req.user.id;
      }

      // Event type filter
      if (eventType && eventType !== 'ALL') {
        where.eventType = eventType;
      }

      // Date range filtering on event date (preferredDate)
      if (startDate || endDate) {
        where.preferredDate = {};
        if (startDate) where.preferredDate.gte = new Date(startDate);
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          where.preferredDate.lte = end;
        }
      }

      // Free-text search on customer, booking reference, or event title
      if (search && search.trim()) {
        const q = search.trim();
        where.OR = [
          { reference: { contains: q } },
          { title: { contains: q } },
          { customer: { fullName: { contains: q } } },
          { customer: { phone: { contains: q } } },
          { customer: { email: { contains: q } } }
        ];
      }

      // Fetch bookings with relations
      const bookings = await prisma.booking.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, address: true } },
          customer: {
            select: { id: true, fullName: true, email: true, phone: true }
          },
          assignedCoordinator: {
            select: { id: true, fullName: true, email: true, phone: true }
          },
          contracts: {
            orderBy: { version: 'desc' },
            select: {
              id: true,
              version: true,
              status: true,
              totalAmount: true,
              initialPaymentAmount: true,
              finalPaymentAmount: true,
              currency: true,
              termsAndConditions: true,
              executedAt: true,
              createdAt: true
            }
          },
          payments: {
            include: {
              receipt: true,
              chapaTransaction: { select: { id: true, txRef: true } },
              verification: {
                include: { verifiedBy: { select: { id: true, fullName: true, role: true } } }
              }
            },
            orderBy: { createdAt: 'desc' }
          },
          refunds: {
            where: { status: { in: ['PROCESSED', 'APPROVED'] } },
            orderBy: { createdAt: 'desc' }
          }
        }
      });

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // Process each booking's financial ledger
      const allBalances = bookings.map((b) => {
        const activeContract = selectBookingContract(b.contracts || []);
        const contractTotal = activeContract ? Number(activeContract.totalAmount) : 0;

        const initialRequired = activeContract
          ? Number(activeContract.initialPaymentAmount)
          : Math.round(contractTotal * 0.5);

        const includeSandbox = shouldIncludeSandboxPayments(b);
        const installmentAmounts = calculateInstallmentAmounts({
          contract: activeContract || {
            totalAmount: contractTotal,
            initialPaymentAmount: initialRequired
          },
          payments: b.payments || [],
          refunds: b.refunds || [],
          includeTestPayments: includeSandbox
        });
        const finalRequired = installmentAmounts.finalBalanceRequired;
        const verifiedPayments = dedupeVerifiedPayments(b.payments || [], {
          includeTestPayments: includeSandbox
        });
        const totalVerifiedPaid = verifiedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
        const verifiedPaymentIds = new Set(verifiedPayments.map((p) => p.id));
        const totalRefunded = (b.refunds || [])
          .filter((r) => r.status === 'PROCESSED' && verifiedPaymentIds.has(r.originalPaymentId))
          .reduce((sum, r) => sum + Number(r.amount), 0);

        const netPaid = installmentAmounts.totalPaid;
        const outstanding = installmentAmounts.remainingBalance;
        const paymentProgress = contractTotal > 0 ? Math.min(100, Math.round((netPaid / contractTotal) * 100)) : 0;
        const eventCompleted = isEventCompleted(b);

        // Determine contractual next due date and stage
        let nextDueAmount = 0;
        let nextDueDate = null;
        let nextStage = 'FULLY_SETTLED';
        let calculatedStatus = 'PAID';

        const eventDate = new Date(b.preferredDate);
        eventDate.setHours(0, 0, 0, 0);

        if (outstanding <= 0) {
          calculatedStatus = 'PAID';
          nextDueAmount = 0;
          nextDueDate = null;
          nextStage = 'FULLY_SETTLED';
        } else if (installmentAmounts.depositRemaining > 0) {
          // Initial deposit is still due
          nextDueAmount = installmentAmounts.depositRemaining;
          nextStage = DEPOSIT_PAYMENT_TYPE;
          // Due date is before the event (14 days before event date)
          const depositDueDate = new Date(eventDate);
          depositDueDate.setDate(depositDueDate.getDate() - 14);
          nextDueDate = depositDueDate;

          const diffDays = Math.ceil((depositDueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays < 0) {
            calculatedStatus = 'OVERDUE';
          } else if (diffDays === 0) {
            calculatedStatus = 'DUE';
          } else if (diffDays <= 7) {
            calculatedStatus = 'DUE_SOON';
          } else {
            calculatedStatus = netPaid > 0 ? 'PARTIALLY_PAID' : 'NOT_YET_DUE';
          }
        } else if (!eventCompleted) {
          nextDueAmount = 0;
          nextDueDate = null;
          nextStage = 'FINAL_BALANCE_NOT_YET_DUE';
          calculatedStatus = 'NOT_YET_DUE';
        } else {
          nextDueAmount = outstanding;
          nextStage = FINAL_BALANCE_PAYMENT_TYPE;
          nextDueDate = null;
          calculatedStatus = 'DUE';
        }

        return {
          bookingId: b.id,
          reference: b.reference,
          title: b.title,
          eventType: b.eventType,
          eventDate: b.preferredDate,
          eventStatus: b.eventStatus,
          bookingStatus: b.status,
          city: b.city,
          branch: b.branch || null,
          locationName: b.locationName,
          guestCount: b.guestCount,
          customer: b.customer,
          assignedCoordinator: b.assignedCoordinator,
          contract: activeContract,
          contractValue: contractTotal,
          initialDepositRequired: initialRequired,
          depositPaid: installmentAmounts.depositPaid,
          depositRemaining: installmentAmounts.depositRemaining,
          finalPaymentRequired: finalRequired,
          finalBalancePaid: installmentAmounts.finalBalancePaid,
          finalBalanceRemaining: outstanding,
          verifiedPaid: totalVerifiedPaid,
          refundedAmount: totalRefunded,
          netPaid,
          outstanding,
          paymentProgress,
          testVerifiedAmount: (b.payments || [])
            .filter((p) => p.status === 'VERIFIED' && p.environment === 'TEST')
            .reduce((sum, p) => sum + Number(p.amount), 0),
          isEventCompleted: eventCompleted,
          nextDueAmount,
          nextDueDate,
          nextStage,
          paymentStatus: calculatedStatus,
          payments: b.payments,
          refunds: b.refunds
        };
      });

      // Filter by paymentStatus if specified
      let filteredBalances = allBalances;
      if (paymentStatus && paymentStatus !== 'ALL') {
        const upperStatus = paymentStatus.toUpperCase();
        if (upperStatus === 'OUTSTANDING_ONLY') {
          filteredBalances = allBalances.filter((b) => b.outstanding > 0);
        } else if (upperStatus === 'OVERDUE') {
          filteredBalances = allBalances.filter((b) => b.paymentStatus === 'OVERDUE');
        } else if (upperStatus === 'DUE_SOON') {
          filteredBalances = allBalances.filter((b) => b.paymentStatus === 'DUE_SOON' || b.paymentStatus === 'DUE');
        } else if (upperStatus === 'PARTIALLY_PAID') {
          filteredBalances = allBalances.filter((b) => b.paymentStatus === 'PARTIALLY_PAID' || (b.netPaid > 0 && b.outstanding > 0));
        } else if (upperStatus === 'PAID') {
          filteredBalances = allBalances.filter((b) => b.paymentStatus === 'PAID');
        } else if (upperStatus === 'NOT_YET_DUE') {
          filteredBalances = allBalances.filter((b) => b.paymentStatus === 'NOT_YET_DUE');
        }
      }

      // Summary metrics across ALL eligible balances
      const balancesWithOutstanding = allBalances.filter((b) => b.outstanding > 0);
      const uniqueCustomersWithBalances = new Set(balancesWithOutstanding.map((b) => b.customer?.id || b.bookingId));
      
      const totalOutstanding = balancesWithOutstanding.reduce((sum, b) => sum + b.outstanding, 0);
      const dueSoonAmount = balancesWithOutstanding
        .filter((b) => b.paymentStatus === 'DUE_SOON' || b.paymentStatus === 'DUE')
        .reduce((sum, b) => sum + b.outstanding, 0);
      const overdueAmount = balancesWithOutstanding
        .filter((b) => b.paymentStatus === 'OVERDUE')
        .reduce((sum, b) => sum + b.outstanding, 0);

      const summary = {
        totalOutstanding,
        customersWithBalances: uniqueCustomersWithBalances.size,
        dueSoonAmount,
        overdueAmount,
        totalBookingsWithBalances: balancesWithOutstanding.length,
        totalContractedValue: allBalances.reduce((sum, b) => sum + b.contractValue, 0),
        totalVerifiedPaid: allBalances.reduce((sum, b) => sum + b.verifiedPaid, 0)
      };

      // Sorting
      filteredBalances.sort((a, b) => {
        let valA = a.eventDate;
        let valB = b.eventDate;
        if (sortBy === 'outstanding') {
          valA = a.outstanding;
          valB = b.outstanding;
        } else if (sortBy === 'contractValue') {
          valA = a.contractValue;
          valB = b.contractValue;
        } else if (sortBy === 'nextDueDate') {
          valA = a.nextDueDate ? new Date(a.nextDueDate).getTime() : 0;
          valB = b.nextDueDate ? new Date(b.nextDueDate).getTime() : 0;
        } else if (sortBy === 'customer') {
          valA = a.customer?.fullName || '';
          valB = b.customer?.fullName || '';
        }
        if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
        if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
        return 0;
      });

      // Pagination
      const parsedPage = page ? Math.max(1, parseInt(page, 10)) : 1;
      const parsedLimit = limit ? Math.max(1, parseInt(limit, 10)) : 10;
      const totalRecords = filteredBalances.length;
      const totalPages = Math.max(1, Math.ceil(totalRecords / parsedLimit));
      const paginatedBalances = page && limit
        ? filteredBalances.slice((parsedPage - 1) * parsedLimit, parsedPage * parsedLimit)
        : filteredBalances;

      return sendSuccess(res, 200, 'Outstanding balances retrieved successfully.', {
        summary,
        pagination: {
          total: totalRecords,
          page: parsedPage,
          limit: parsedLimit,
          totalPages
        },
        balances: paginatedBalances
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/finance/balances/:bookingId/remind
   * Send official payment reminder to customer through notification and messaging system
   */
  static async sendPaymentReminder(req, res, next) {
    try {
      const { bookingId } = req.params;
      const { customNote } = req.body;

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          contracts: {
            where: { status: { in: ['SIGNED', 'PARTIALLY_SIGNED'] } },
            select: { id: true, version: true, totalAmount: true, initialPaymentAmount: true, finalPaymentAmount: true }
          },
          payments: {
            where: { status: 'VERIFIED' }
          },
          refunds: {
            where: { status: 'PROCESSED' }
          }
        }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      if (!booking.customer) {
        throw new AppError('Customer record not associated with this booking.', 400);
      }

      const activeContract = booking.contracts[0] || null;
      const contractTotal = activeContract ? Number(activeContract.totalAmount) : Number(booking.budgetEstimate || 0);
      const installmentAmounts = calculateInstallmentAmounts({
        contract: activeContract || {
          totalAmount: contractTotal,
          initialPaymentAmount: contractTotal * 0.5
        },
        payments: booking.payments,
        refunds: booking.refunds,
        includeTestPayments: shouldIncludeSandboxPayments(booking)
      });
      const outstanding = installmentAmounts.depositRemaining > 0
        ? installmentAmounts.depositRemaining
        : installmentAmounts.remainingBalance;
      const eventCompleted = isEventCompleted(booking);

      if (outstanding <= 0) {
        throw new AppError('Customer has no outstanding balance for this booking. Payment reminder not required.', 400);
      }
      if (installmentAmounts.depositRemaining <= 0 && !eventCompleted) {
        throw new AppError(
          'The final balance reminder is available only after the contracted services are completed.',
          409,
          null,
          'FINAL_BALANCE_NOT_DUE'
        );
      }

      const formattedETB = `${outstanding.toLocaleString('en-US')} ETB`;
      const customerName = booking.customer.fullName || 'Valued Customer';
      const eventDateStr = new Date(booking.preferredDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });

      const isInitialDue = installmentAmounts.depositRemaining > 0;
      const dueStageText = isInitialDue
        ? 'before the event execution per your initial milestone deposit schedule'
        : 'after completion of the contracted event services per your final settlement schedule';

      let reminderMessage = `Dear ${customerName}, our records show an outstanding balance of ${formattedETB} for booking ${booking.reference} (${booking.title}, scheduled for ${eventDateStr}). According to your payment schedule, this amount is due ${dueStageText}. Please contact AZRA Finance if you need assistance.`;

      if (customNote && customNote.trim()) {
        reminderMessage += ` Note from Finance: ${customNote.trim()}`;
      }

      const notification = await prisma.$transaction(async (tx) => {
        const notif = await tx.notification.create({
          data: {
            recipientId: booking.customerId,
            title: `Payment Reminder: Outstanding Balance for ${booking.reference}`,
            message: reminderMessage,
            type: 'PAYMENT_REMINDER',
            link: '/portal/payments'
          }
        });

        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'PAYMENT_REMINDER_SENT',
            entity: 'Booking',
            entityId: booking.id,
            reason: customNote || 'Official payment reminder for outstanding balance',
            metadata: {
              bookingReference: booking.reference,
              customerId: booking.customerId,
              customerName,
              outstandingETB: outstanding,
              contractTotal
            }
          }
        });

        return notif;
      });

      return sendSuccess(res, 200, 'Payment reminder sent successfully to customer.', {
        reminder: {
          notificationId: notification.id,
          recipient: booking.customer,
          bookingReference: booking.reference,
          outstandingAmount: outstanding,
          message: reminderMessage,
          sentAt: notification.createdAt
        }
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/bookings
   * Grouped per-booking payment overview for the main Finance Payments dashboard.
   */
  static async getBookingsPaymentsOverview(req, res, next) {
    try {
      const {
        branchId,
        paymentStatus = 'ALL',
        search = '',
        sortBy = 'latestActivity',
        sortOrder = 'desc',
        page = '1',
        limit = '10'
      } = req.query;

      const isDirector = req.user.role === ROLES.ADMIN_DIRECTOR;
      if (!isDirector && !req.user.branchId) {
        throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
      }

      const where = {
        OR: [
          { contracts: { some: {} } },
          { payments: { some: {} } },
          { chapaTransactions: { some: {} } }
        ]
      };

      if (!isDirector) {
        where.branchId = req.user.branchId;
      } else if (branchId && branchId !== 'ALL') {
        where.branchId = branchId;
      }

      if (search && search.trim()) {
        const q = search.trim();
        where.AND = [
          {
            OR: [
              { reference: { contains: q } },
              { title: { contains: q } },
              { customer: { fullName: { contains: q } } },
              { customer: { phone: { contains: q } } },
              { customer: { email: { contains: q } } },
              { branch: { name: { contains: q } } },
              { payments: { some: { externalReference: { contains: q } } } },
              { chapaTransactions: { some: { txRef: { contains: q } } } }
            ]
          }
        ];
      }

      const [bookings, branches, unlinkedPendingAttemptsCount] = await Promise.all([
        prisma.booking.findMany({
          where,
          include: {
            branch: { select: { id: true, name: true, address: true } },
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true } },
            contracts: {
              orderBy: { version: 'desc' },
              select: {
                id: true,
                version: true,
                status: true,
                totalAmount: true,
                initialPaymentAmount: true,
                finalPaymentAmount: true,
                executedAt: true,
                createdAt: true
              }
            },
            payments: {
              include: {
                receipt: { select: { id: true, receiptNumber: true, issuedAt: true } },
                chapaTransaction: { select: { id: true, txRef: true, status: true } }
              },
              orderBy: { createdAt: 'desc' }
            },
            chapaTransactions: {
              orderBy: { createdAt: 'desc' },
              select: {
                id: true,
                txRef: true,
                amount: true,
                paymentType: true,
                status: true,
                failureReason: true,
                paymentId: true,
                createdAt: true
              }
            },
            refunds: {
              where: { status: 'PROCESSED' },
              select: { id: true, amount: true, originalPaymentId: true, status: true, processedAt: true }
            }
          }
        }),
        prisma.branch?.findMany
          ? prisma.branch.findMany({
              where: isDirector ? { isActive: true } : { id: req.user.branchId },
              select: { id: true, name: true, address: true },
              orderBy: { name: 'asc' }
            })
          : Promise.resolve([]),
        prisma.chapaTransaction?.count
          ? prisma.chapaTransaction.count({
              where: {
                paymentId: null,
                status: { in: ['PENDING', 'PROCESSING'] },
                ...(isDirector
                  ? (branchId && branchId !== 'ALL' ? { booking: { branchId } } : {})
                  : { booking: { branchId: req.user.branchId } })
              }
            })
          : Promise.resolve(0)
      ]);

      const rows = bookings.map((b) => {
        const activeContract = selectBookingContract(b.contracts || []);
        const contractAmount = activeContract ? Number(activeContract.totalAmount) : 0;
        const includeSandbox = shouldIncludeSandboxPayments(b);
        const installmentAmounts = calculateInstallmentAmounts({
          contract: activeContract || { totalAmount: contractAmount, initialPaymentAmount: 0 },
          payments: b.payments || [],
          refunds: b.refunds || [],
          includeTestPayments: includeSandbox
        });

        const totalReceived = installmentAmounts.totalPaid;
        const outstandingBalance = activeContract ? installmentAmounts.remainingBalance : 0;
        const paymentProgress = contractAmount > 0
          ? Math.min(100, Math.round((totalReceived / contractAmount) * 100))
          : 0;

        const pendingPayments = (b.payments || []).filter((p) =>
          ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(p.status)
        );
        const verifiedPayments = dedupeVerifiedPayments(b.payments || [], {
          includeTestPayments: includeSandbox
        });
        const rejectedPayments = (b.payments || []).filter((p) => p.status === 'REJECTED');
        const unlinkedChapaAttempts = (b.chapaTransactions || []).filter((tx) => !tx.paymentId);
        const pendingChapaAttempts = unlinkedChapaAttempts.filter((tx) =>
          ['PENDING', 'PROCESSING'].includes(tx.status)
        );
        const pendingAmount = pendingPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

        let computedStatus = 'UNPAID';
        if (contractAmount > 0 && outstandingBalance <= 0 && totalReceived > 0) {
          computedStatus = 'PAID';
        } else if (totalReceived > 0 && outstandingBalance > 0) {
          computedStatus = 'PARTIALLY_PAID';
        }

        const timestamps = [
          b.updatedAt,
          ...(b.payments || []).map((p) => p.createdAt),
          ...(b.chapaTransactions || []).map((tx) => tx.createdAt)
        ]
          .filter(Boolean)
          .map((d) => new Date(d).getTime());
        const latestActivityAt = timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : b.createdAt;

        return {
          bookingId: b.id,
          reference: b.reference,
          title: b.title,
          eventType: b.eventType,
          eventDate: b.preferredDate,
          eventStatus: b.eventStatus,
          bookingStatus: b.status,
          branch: b.branch
            ? { id: b.branch.id, name: b.branch.name, address: b.branch.address || null, city: b.city || null }
            : { id: null, name: b.city || 'Unassigned', address: null, city: b.city || null },
          customer: b.customer || { id: null, fullName: 'Client', email: '', phone: '' },
          assignedCoordinator: b.assignedCoordinator || null,
          contract: activeContract
            ? {
                id: activeContract.id,
                version: activeContract.version,
                reference: `CNT-v${activeContract.version}`,
                status: activeContract.status,
                totalAmount: Number(activeContract.totalAmount),
                initialPaymentAmount: Number(activeContract.initialPaymentAmount),
                finalPaymentAmount: Number(activeContract.finalPaymentAmount)
              }
            : null,
          contractAmount,
          totalReceived,
          outstandingBalance,
          paymentProgress,
          paymentStatus: computedStatus,
          hasPendingReview: pendingPayments.length > 0,
          pendingClaimsCount: pendingPayments.length,
          pendingAmount,
          pendingGatewayCount: pendingChapaAttempts.length,
          verifiedPaymentsCount: verifiedPayments.length,
          rejectedClaimsCount: rejectedPayments.length,
          installmentsSummary: {
            deposit: {
              required: installmentAmounts.depositRequired,
              paid: installmentAmounts.depositPaid,
              remaining: installmentAmounts.depositRemaining,
              status: installmentAmounts.depositRequired > 0 && installmentAmounts.depositRemaining <= 0
                ? 'VERIFIED'
                : pendingPayments.some((p) => p.paymentType === DEPOSIT_PAYMENT_TYPE)
                ? 'PENDING_VERIFICATION'
                : 'UNPAID'
            },
            finalBalance: {
              required: installmentAmounts.finalBalanceRequired,
              paid: installmentAmounts.finalBalancePaid,
              remaining: Math.max(0, installmentAmounts.finalBalanceRequired - installmentAmounts.finalBalancePaid),
              status: installmentAmounts.finalBalanceRequired > 0 && outstandingBalance <= 0
                ? 'VERIFIED'
                : pendingPayments.some((p) => p.paymentType === FINAL_BALANCE_PAYMENT_TYPE)
                ? 'PENDING_VERIFICATION'
                : isEventCompleted(b)
                ? 'UNPAID'
                : 'NOT_DUE'
            }
          },
          latestActivityAt
        };
      });

      const statusUpper = String(paymentStatus || 'ALL').toUpperCase();
      let filtered = rows;
      if (statusUpper === 'PENDING_REVIEW' || statusUpper === 'PENDING') {
        filtered = rows.filter((r) => r.pendingClaimsCount > 0 || r.pendingGatewayCount > 0);
      } else if (statusUpper === 'PAID') {
        filtered = rows.filter((r) => r.paymentStatus === 'PAID');
      } else if (statusUpper === 'PARTIALLY_PAID') {
        filtered = rows.filter((r) => r.paymentStatus === 'PARTIALLY_PAID');
      } else if (statusUpper === 'UNPAID') {
        filtered = rows.filter((r) => r.paymentStatus === 'UNPAID');
      }

      const direction = String(sortOrder).toLowerCase() === 'asc' ? 1 : -1;
      filtered.sort((left, right) => {
        if (sortBy === 'customer') {
          return direction * left.customer.fullName.localeCompare(right.customer.fullName);
        }
        if (sortBy === 'contractAmount') {
          return direction * (left.contractAmount - right.contractAmount);
        }
        if (sortBy === 'totalReceived') {
          return direction * (left.totalReceived - right.totalReceived);
        }
        if (sortBy === 'outstandingBalance') {
          return direction * (left.outstandingBalance - right.outstandingBalance);
        }
        if (sortBy === 'eventDate') {
          return direction * (new Date(left.eventDate || 0) - new Date(right.eventDate || 0));
        }
        // Prioritize bookings with pending review slightly or sort strictly by latestActivityAt
        if (left.pendingClaimsCount !== right.pendingClaimsCount && sortBy === 'latestActivity') {
          return right.pendingClaimsCount - left.pendingClaimsCount;
        }
        return direction * (new Date(left.latestActivityAt || 0) - new Date(right.latestActivityAt || 0));
      });

      const parsedPage = Math.max(1, parseInt(page, 10) || 1);
      const parsedLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 10));
      const paginated = filtered.slice((parsedPage - 1) * parsedLimit, parsedPage * parsedLimit);

      const summary = {
        totalBookings: rows.length,
        pendingVerificationBookings: rows.filter((r) => r.pendingClaimsCount > 0).length,
        pendingClaimsCount: rows.reduce((sum, r) => sum + r.pendingClaimsCount, 0),
        pendingAmount: rows.reduce((sum, r) => sum + r.pendingAmount, 0),
        partiallyPaidBookings: rows.filter((r) => r.paymentStatus === 'PARTIALLY_PAID').length,
        paidInFullBookings: rows.filter((r) => r.paymentStatus === 'PAID').length,
        unpaidBookings: rows.filter((r) => r.paymentStatus === 'UNPAID').length,
        unlinkedPendingAttemptsCount,
        totalContractValue: rows.reduce((sum, r) => sum + r.contractAmount, 0),
        totalReceived: rows.reduce((sum, r) => sum + r.totalReceived, 0),
        totalOutstanding: rows.reduce((sum, r) => sum + r.outstandingBalance, 0)
      };

      return sendSuccess(res, 200, 'Grouped booking payments retrieved successfully.', {
        bookings: paginated,
        summary,
        branches,
        pagination: {
          total: filtered.length,
          page: parsedPage,
          limit: parsedLimit,
          totalPages: Math.max(1, Math.ceil(filtered.length / parsedLimit))
        }
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/bookings/:bookingId/details
   * Full Finance breakdown for one booking: contract, separated 50%/50% installments,
   * transaction attempt history, historical receipts, and payment claim audit trail.
   */
  static async getBookingPaymentDetails(req, res, next) {
    try {
      const { bookingId } = req.params;
      const isDirector = req.user.role === ROLES.ADMIN_DIRECTOR;

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          branch: { select: { id: true, name: true, address: true } },
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          package: { select: { name: true } },
          items: { select: { service: { select: { name: true } } } },
          contracts: {
            orderBy: { version: 'desc' },
            select: {
              id: true,
              version: true,
              status: true,
              totalAmount: true,
              initialPaymentAmount: true,
              finalPaymentAmount: true,
              currency: true,
              executedAt: true,
              createdAt: true,
              serviceSnapshots: { select: { serviceTitle: true } }
            }
          },
          quotations: {
            where: { status: 'ACCEPTED' },
            orderBy: { version: 'desc' },
            take: 1,
            select: { lineItems: { select: { serviceTitle: true } } }
          },
          payments: {
            include: {
              submittedBy: { select: { id: true, fullName: true, email: true, phone: true } },
              receipt: true,
              chapaTransaction: true,
              verification: {
                include: { verifiedBy: { select: { id: true, fullName: true, role: true } } }
              }
            },
            orderBy: { createdAt: 'desc' }
          },
          chapaTransactions: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              payment: { select: { id: true, status: true } }
            },
            orderBy: { createdAt: 'desc' }
          },
          refunds: {
            where: { status: 'PROCESSED' },
            orderBy: { createdAt: 'desc' }
          }
        }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      if (!isDirector && (!req.user.branchId || booking.branchId !== req.user.branchId)) {
        throw new AppError('Access denied: this booking belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN');
      }

      const activeContract = selectBookingContract(booking.contracts || []);
      const includeSandbox = shouldIncludeSandboxPayments(booking);
      const installmentAmounts = calculateInstallmentAmounts({
        contract: activeContract || { totalAmount: 0, initialPaymentAmount: 0 },
        payments: booking.payments || [],
        refunds: booking.refunds || [],
        includeTestPayments: includeSandbox
      });
      const verifiedPayments = dedupeVerifiedPayments(booking.payments || [], {
        includeTestPayments: includeSandbox
      });

      const paymentIds = (booking.payments || []).map((p) => p.id);
      const chapaIds = (booking.chapaTransactions || []).map((t) => t.id);
      const receiptIds = (booking.payments || []).map((p) => p.receipt?.id).filter(Boolean);

      const [relatedAuditLogs, companyIdentity, bookingAdjustments] = await Promise.all([
        prisma.auditLog?.findMany
          ? prisma.auditLog.findMany({
              where: {
                OR: [
                  ...(paymentIds.length ? [{ entity: 'Payment', entityId: { in: paymentIds } }] : []),
                  ...(chapaIds.length ? [{ entity: 'ChapaTransaction', entityId: { in: chapaIds } }] : []),
                  ...(receiptIds.length ? [{ entity: 'Receipt', entityId: { in: receiptIds } }] : []),
                  { entity: 'Booking', entityId: booking.id }
                ]
              },
              include: { actor: { select: { id: true, fullName: true, role: true } } },
              orderBy: { timestamp: 'desc' }
            })
          : Promise.resolve([]),
        resolveReceiptCompanyIdentity(),
        prisma.financialAdjustment?.findMany
          ? prisma.financialAdjustment.findMany({
              where: { bookingId },
              orderBy: { createdAt: 'desc' }
            }).catch(() => [])
          : Promise.resolve([])
      ]);

      const auditLogsByEntityKey = new Map();
      relatedAuditLogs.forEach((entry) => {
        const key = `${entry.entity}:${entry.entityId}`;
        if (!auditLogsByEntityKey.has(key)) auditLogsByEntityKey.set(key, []);
        auditLogsByEntityKey.get(key).push({
          id: entry.id,
          action: entry.action,
          entity: entry.entity,
          entityId: entry.entityId,
          reason: entry.reason,
          priorState: entry.priorState,
          newState: entry.newState,
          timestamp: entry.timestamp || entry.createdAt,
          actor: entry.actor || null
        });
      });

      const receiptPayloadCache = new Map();
      const getReceiptForPayment = (payment) => {
        if (!payment?.receipt || payment.status !== 'VERIFIED') return null;
        if (!receiptPayloadCache.has(payment.id)) {
          receiptPayloadCache.set(
            payment.id,
            buildReceiptPayload({
              receipt: payment.receipt,
              payment,
              booking,
              companyIdentity,
              isFinanceViewer: true
            })
          );
        }
        return receiptPayloadCache.get(payment.id);
      };

      const matchesStage = (item, targetType) => {
        try {
          return normalizePaymentType(item?.paymentType) === targetType;
        } catch {
          return targetType === DEPOSIT_PAYMENT_TYPE;
        }
      };

      const eventCompleted = isEventCompleted(booking);
      const buildInstallmentCard = (stageType, label, requiredAmount, paidAmount, remainingAmount) => {
        const stagePayments = (booking.payments || []).filter((p) => matchesStage(p, stageType));
        const verifiedForStage = verifiedPayments.filter((p) => matchesStage(p, stageType));
        const pendingForStage = stagePayments.filter((p) =>
          ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(p.status)
        );
        const rejectedForStage = stagePayments.filter((p) => p.status === 'REJECTED');
        const stageChapa = (booking.chapaTransactions || []).filter(
          (tx) => !tx.paymentId && matchesStage(tx, stageType)
        );
        const pendingGateway = stageChapa.filter((tx) => ['PENDING', 'PROCESSING'].includes(tx.status));

        let status = 'UNPAID';
        let statusLabel = 'Awaiting Payment';
        if (verifiedForStage.length > 0 && remainingAmount <= 0) {
          status = 'VERIFIED';
          statusLabel = 'Verified';
        } else if (pendingForStage.length > 0) {
          status = 'PENDING_VERIFICATION';
          statusLabel = 'Awaiting Finance Review';
        } else if (verifiedForStage.length > 0) {
          status = 'PARTIALLY_PAID';
          statusLabel = 'Partially Paid';
        } else if (pendingGateway.length > 0) {
          status = 'GATEWAY_PENDING';
          statusLabel = 'Awaiting Gateway Confirmation';
        } else if (rejectedForStage.length > 0) {
          status = 'REJECTED';
          statusLabel = 'Rejected';
        } else if (stageType === FINAL_BALANCE_PAYMENT_TYPE && !eventCompleted) {
          status = 'NOT_DUE';
          statusLabel = 'Due After Event Completion';
        }

        const primaryPayment =
          verifiedForStage[0] || pendingForStage[0] || rejectedForStage[0] || stagePayments[0] || null;
        const pendingPayment = pendingForStage[0] || null;
        const receiptPayment = verifiedForStage.find((p) => p.receipt) || null;
        const receiptPayload = receiptPayment ? getReceiptForPayment(receiptPayment) : null;

        return {
          key: stageType,
          label,
          amountRequired: requiredAmount,
          amountPaid: paidAmount,
          amountRemaining: remainingAmount,
          status,
          statusLabel,
          paymentDate: primaryPayment
            ? primaryPayment.paymentDate || primaryPayment.verification?.verifiedAt || primaryPayment.createdAt
            : null,
          method: primaryPayment?.paymentMethod || stageChapa[0]?.paymentMethod || null,
          transactionReference:
            primaryPayment?.externalReference ||
            primaryPayment?.chapaTransaction?.txRef ||
            stageChapa[0]?.txRef ||
            null,
          primaryPaymentId: primaryPayment?.id || null,
          pendingPaymentId: pendingPayment?.id || null,
          canVerify: Boolean(
            pendingPayment &&
              (pendingPayment.paymentMethod !== 'CHAPA' ||
                pendingPayment.chapaTransaction?.status === 'GATEWAY_VERIFIED')
          ),
          canReject: Boolean(pendingPayment),
          hasReceipt: Boolean(receiptPayload),
          receiptNumber: receiptPayload?.receiptNumber || null,
          receiptPaymentId: receiptPayment?.id || null,
          receipt: receiptPayload,
          verifiedBy: verifiedForStage[0]?.verification?.verifiedBy?.fullName || null,
          verifiedAt: verifiedForStage[0]?.verification?.verifiedAt || null,
          attemptsCount: stagePayments.length + stageChapa.length
        };
      };

      const initialDeposit = buildInstallmentCard(
        DEPOSIT_PAYMENT_TYPE,
        'Initial Deposit – 50%',
        installmentAmounts.depositRequired,
        installmentAmounts.depositPaid,
        installmentAmounts.depositRemaining
      );

      const finalBalanceRemaining = Math.max(
        0,
        Math.min(
          installmentAmounts.remainingBalance,
          installmentAmounts.finalBalanceRequired - installmentAmounts.finalBalancePaid
        )
      );
      const finalBalance = buildInstallmentCard(
        FINAL_BALANCE_PAYMENT_TYPE,
        'Final Balance – 50%',
        installmentAmounts.finalBalanceRequired,
        installmentAmounts.finalBalancePaid,
        finalBalanceRemaining
      );

      const buildClaimAudit = (payment) => {
        const paymentLogs = auditLogsByEntityKey.get(`Payment:${payment.id}`) || [];
        const chapaLogs = payment.chapaTransaction?.id
          ? auditLogsByEntityKey.get(`ChapaTransaction:${payment.chapaTransaction.id}`) || []
          : [];
        const receiptLogs = payment.receipt?.id
          ? auditLogsByEntityKey.get(`Receipt:${payment.receipt.id}`) || []
          : [];
        const combinedLogs = [...paymentLogs, ...chapaLogs, ...receiptLogs].sort(
          (a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0)
        );
        const amountReviewLog = paymentLogs.find((l) => l.action === 'PAYMENT_AMOUNT_REVIEW_REQUIRED') || null;
        const hasSeparateCustomerClaim = Boolean(
          payment.evidenceDocument &&
            !String(payment.evidenceDocument).startsWith('CHAPA_VERIFIED:')
        );

        return {
          hasSeparateCustomerClaim,
          submittedBy: payment.submittedBy || booking.customer || null,
          submittedAt: payment.createdAt,
          paymentDate: payment.paymentDate,
          paymentMethod: payment.paymentMethod,
          externalReference: payment.externalReference,
          evidenceDocument: payment.evidenceDocument || null,
          gatewayVerification: payment.chapaTransaction
            ? {
                provider: 'Chapa',
                txRef: payment.chapaTransaction.txRef,
                chapaReference: payment.chapaTransaction.chapaReference,
                status: payment.chapaTransaction.status,
                verifiedAt: payment.chapaTransaction.verifiedAt,
                failureReason: payment.chapaTransaction.failureReason,
                verificationData: payment.chapaTransaction.verificationData || null
              }
            : null,
          financeReview: {
            officerName: payment.verification?.verifiedBy?.fullName || null,
            officerRole: payment.verification?.verifiedBy?.role || null,
            decision:
              payment.status === 'VERIFIED'
                ? 'APPROVED'
                : payment.status === 'REJECTED'
                ? 'REJECTED'
                : 'PENDING',
            verifiedAt: payment.verification?.verifiedAt || null,
            rejectionReason: payment.verification?.rejectionReason || null,
            notes: payment.verification?.notes || null
          },
          amountReview: payment.chapaTransaction?.verificationData?.amountReview || (
            amountReviewLog
              ? {
                  ...(amountReviewLog.newState || {}),
                  reasonText: amountReviewLog.reason,
                  flaggedAt: amountReviewLog.timestamp
                }
              : null
          ),
          auditLogs: combinedLogs
        };
      };

      const paymentHistoryRows = (booking.payments || []).map((p) => {
        const receiptPayload = getReceiptForPayment(p);
        return {
          id: p.id,
          recordKind: 'PAYMENT',
          paymentId: p.id,
          chapaTransactionId: p.chapaTransaction?.id || null,
          installmentType: p.paymentType,
          installmentLabel: formatReceiptInstallment(p.paymentType),
          amount: Number(p.amount),
          currency: p.currency || 'ETB',
          method: p.paymentMethod,
          transactionReference: p.externalReference || p.chapaTransaction?.txRef || null,
          externalReference: p.externalReference,
          txRef: p.chapaTransaction?.txRef || null,
          chapaReference: p.chapaTransaction?.chapaReference || null,
          status: p.status,
          gatewayStatus: p.chapaTransaction?.status || null,
          submittedAt: p.createdAt,
          paymentDate: p.paymentDate,
          verifiedAt: p.verification?.verifiedAt || null,
          verifiedBy: p.verification?.verifiedBy?.fullName || null,
          rejectionReason: p.verification?.rejectionReason || null,
          receiptNumber: receiptPayload?.receiptNumber || null,
          hasReceipt: Boolean(receiptPayload),
          receipt: receiptPayload,
          canVerify:
            ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(p.status) &&
            (p.paymentMethod !== 'CHAPA' || p.chapaTransaction?.status === 'GATEWAY_VERIFIED'),
          canReject: ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(p.status),
          canCheckChapa: false,
          claimAudit: buildClaimAudit(p)
        };
      });

      const unlinkedAttemptRows = (booking.chapaTransactions || [])
        .filter((tx) => !tx.paymentId)
        .map((tx) => ({
          id: `chapa-${tx.id}`,
          recordKind: 'GATEWAY_ATTEMPT',
          paymentId: null,
          chapaTransactionId: tx.id,
          installmentType: tx.paymentType,
          installmentLabel: formatReceiptInstallment(tx.paymentType),
          amount: Number(tx.amount),
          currency: tx.currency || 'ETB',
          method: 'CHAPA',
          transactionReference: tx.txRef,
          externalReference: null,
          txRef: tx.txRef,
          chapaReference: tx.chapaReference || null,
          status: tx.status,
          gatewayStatus: tx.status,
          submittedAt: tx.createdAt,
          paymentDate: tx.createdAt,
          verifiedAt: tx.verifiedAt || null,
          verifiedBy: null,
          rejectionReason: tx.failureReason || null,
          receiptNumber: null,
          hasReceipt: false,
          receipt: null,
          canVerify: false,
          canReject: false,
          canCheckChapa: ['PENDING', 'PROCESSING'].includes(tx.status),
          claimAudit: {
            hasSeparateCustomerClaim: false,
            submittedBy: tx.customer || booking.customer || null,
            submittedAt: tx.createdAt,
            paymentDate: tx.createdAt,
            paymentMethod: 'CHAPA',
            externalReference: tx.txRef,
            evidenceDocument: null,
            gatewayVerification: {
              provider: 'Chapa',
              txRef: tx.txRef,
              chapaReference: tx.chapaReference || null,
              status: tx.status,
              verifiedAt: tx.verifiedAt || null,
              failureReason: tx.failureReason || null,
              verificationData: tx.verificationData || null
            },
            financeReview: {
              officerName: null,
              officerRole: null,
              decision: 'PENDING',
              verifiedAt: null,
              rejectionReason: tx.failureReason || null,
              notes: null
            },
            amountReview: null,
            auditLogs: auditLogsByEntityKey.get(`ChapaTransaction:${tx.id}`) || []
          }
        }));

      const transactionHistory = [...paymentHistoryRows, ...unlinkedAttemptRows].sort(
        (left, right) => new Date(right.submittedAt || 0) - new Date(left.submittedAt || 0)
      );

      const contractAmount = activeContract ? Number(activeContract.totalAmount) : 0;
      const totalReceived = installmentAmounts.totalPaid;
      const outstandingBalance = activeContract ? installmentAmounts.remainingBalance : 0;
      const paymentProgress = contractAmount > 0
        ? Math.min(100, Math.round((totalReceived / contractAmount) * 100))
        : 0;

      const paymentStatus = contractAmount > 0 && outstandingBalance <= 0 && totalReceived > 0
        ? 'PAID'
        : totalReceived > 0 && outstandingBalance > 0
        ? 'PARTIALLY_PAID'
        : 'UNPAID';

      return sendSuccess(res, 200, 'Booking payment details retrieved successfully.', {
        booking: {
          id: booking.id,
          reference: booking.reference,
          title: booking.title,
          eventType: booking.eventType,
          eventDate: booking.preferredDate,
          eventStatus: booking.eventStatus,
          bookingStatus: booking.status,
          city: booking.city,
          locationName: booking.locationName,
          guestCount: booking.guestCount,
          isUrgent: Boolean(booking.isUrgent),
          customer: booking.customer || null,
          branch: booking.branch
            ? { id: booking.branch.id, name: booking.branch.name, address: booking.branch.address || null, city: booking.city || null }
            : { id: null, name: booking.city || 'Unassigned', address: null, city: booking.city || null },
          assignedCoordinator: booking.assignedCoordinator || null
        },
        contract: activeContract
          ? {
              id: activeContract.id,
              version: activeContract.version,
              reference: `CNT-v${activeContract.version}`,
              status: activeContract.status,
              totalAmount: Number(activeContract.totalAmount),
              initialPaymentAmount: Number(activeContract.initialPaymentAmount),
              finalPaymentAmount: Number(activeContract.finalPaymentAmount),
              executedAt: activeContract.executedAt,
              createdAt: activeContract.createdAt
            }
          : null,
        summary: {
          contractAmount,
          totalReceived,
          outstandingBalance,
          paymentProgress,
          paymentStatus,
          totalRefunded: (booking.refunds || []).reduce((sum, r) => sum + Number(r.amount || 0), 0),
          adjustmentsCount: bookingAdjustments.length
        },
        installments: {
          initialDeposit,
          finalBalance
        },
        transactionHistory,
        bookingAuditLogs: auditLogsByEntityKey.get(`Booking:${booking.id}`) || []
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/finance/reports
   * Comprehensive, decimal-safe aggregated reporting data for Finance Officers & Directors.
   */
  static async getFinancialReports(req, res, next) {
    try {
      const reports = await FinanceService.getFinancialReportsData(req.query);
      return sendSuccess(res, 200, 'Financial reports data retrieved successfully.', reports);
    } catch (err) {
      next(err);
    }
  }
}

module.exports = FinanceController;

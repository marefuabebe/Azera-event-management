const { Prisma } = require('@prisma/client');
const { prisma } = require('../config/prisma');
const config = require('../config/env');
const { AppError } = require('../utils/response');
const {
  DEPOSIT_PAYMENT_TYPE,
  FINAL_BALANCE_PAYMENT_TYPE,
  calculateInstallmentAmounts,
  dedupeVerifiedPayments,
  findActiveInstallmentAttempt,
  formatAzraReceiptNumber,
  generateNextAzraReceiptNumber,
  isEventCompleted,
  lockBookingForPayment,
  normalizePaymentType,
  selectBookingContract,
  shouldIncludeSandboxPayments
} = require('./paymentInstallmentRules');

/**
 * Finance Service
 * Enforces external payment recording, authorized verification,
 * automated receipt issuance, decimal balance reconciliation, and non-destructive refunds.
 */
class FinanceService {
  /**
   * Submit a customer payment claim for Finance review.
   */
  static async submitPayment({ bookingId, amount, paymentMethod, externalReference, paymentDate, evidenceDocument, submittedById, paymentType = 'INITIAL_50_PERCENT' }) {
    const amountDec = new Prisma.Decimal(amount);
    if (!amountDec.isFinite() || amountDec.lessThanOrEqualTo(0) || amountDec.decimalPlaces() > 2) {
      throw new AppError('Payment amount must be greater than zero and use at most two decimal places.', 400);
    }

    if (!externalReference) {
      throw new AppError('External payment reference (e.g. Telebirr Txn ID or Bank Slip number) is required.', 400);
    }

    const normalizedPaymentType = normalizePaymentType(paymentType);
    return await prisma.$transaction(async (tx) => {
      await lockBookingForPayment(tx, bookingId);
      const bookingRecord = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          contracts: { where: { status: 'SIGNED' }, orderBy: { createdAt: 'desc' }, take: 1 },
          payments: { include: { chapaTransaction: true } },
          chapaTransactions: { include: { payment: true } },
          refunds: { where: { status: 'PROCESSED' } },
          statusHistory: { orderBy: { createdAt: 'desc' }, take: 20 }
        }
      });
      if (!bookingRecord) throw new AppError('Booking not found.', 404, null, 'BOOKING_NOT_FOUND');
      const contract = bookingRecord.contracts[0];
      if (!contract) {
        throw new AppError('A signed contract is required before payment can be submitted.', 409, null, 'SIGNED_CONTRACT_REQUIRED');
      }

      const activeAttempt = findActiveInstallmentAttempt(bookingRecord, normalizedPaymentType);
      if (activeAttempt) {
        throw new AppError(
          `An installment payment is already ${activeAttempt.status === 'AWAITING_REVIEW' ? 'awaiting review' : 'being confirmed'}.`,
          409,
          { paymentId: activeAttempt.paymentId, txRef: activeAttempt.txRef },
          'INSTALLMENT_PAYMENT_ALREADY_ACTIVE'
        );
      }

      const financials = calculateInstallmentAmounts({
        contract,
        payments: bookingRecord.payments,
        refunds: bookingRecord.refunds,
        includeTestPayments: shouldIncludeSandboxPayments(bookingRecord)
      });
      if (normalizedPaymentType === FINAL_BALANCE_PAYMENT_TYPE && financials.depositRemaining > 0) {
        throw new AppError(
          'The initial deposit must be fully paid before the final balance can be submitted.',
          409,
          null,
          'INITIAL_PAYMENT_REQUIRED'
        );
      }
      const due = normalizedPaymentType === DEPOSIT_PAYMENT_TYPE
        ? financials.depositRemaining
        : financials.remainingBalance;
      const eventCompleted = isEventCompleted(bookingRecord);
      if (normalizedPaymentType === FINAL_BALANCE_PAYMENT_TYPE && !eventCompleted) {
        throw new AppError('The final balance can only be paid after the contracted services are completed.', 409, null, 'FINAL_BALANCE_NOT_DUE');
      }
      if (due <= 0) {
        throw new AppError('This installment has no outstanding balance.', 409, null, 'INSTALLMENT_ALREADY_PAID');
      }
      if (amountDec.greaterThan(new Prisma.Decimal(due))) {
        throw new AppError(
          `Payment amount cannot exceed the outstanding installment balance of ${new Prisma.Decimal(due).toFixed(2)} ETB.`,
          400,
          null,
          'PAYMENT_AMOUNT_EXCEEDS_DUE'
        );
      }

      const duplicate = await tx.payment.findFirst({
        where: {
          externalReference: externalReference.trim(),
          paymentMethod
        },
        select: { id: true }
      });
      if (duplicate) {
        throw new AppError(`A payment with reference '${externalReference}' has already been submitted.`, 409, null, 'DUPLICATE_PAYMENT_REFERENCE');
      }

      if (normalizedPaymentType === DEPOSIT_PAYMENT_TYPE) {
        const BookingWorkflowService = require('./bookingWorkflowService');
        BookingWorkflowService.assertInitialPaymentCutoff({
          booking: bookingRecord,
          paymentType: normalizedPaymentType
        });
      }

      const amountDifference = amountDec.minus(new Prisma.Decimal(due));
      const amountReview = amountDifference.abs().greaterThan('0.01')
        ? {
            required: true,
            reason: 'PARTIAL_PAYMENT_REQUIRES_FINANCE_REVIEW',
            expectedOutstanding: due,
            submittedAmount: Number(amountDec.toFixed(2)),
            partialPayment: amountDifference.lessThan(0)
          }
        : null;
      const payment = await tx.payment.create({
        data: {
          bookingId,
          amount: amountDec,
          currency: 'ETB',
          paymentType: normalizedPaymentType,
          paymentMethod,
          externalReference: externalReference.trim(),
          paymentDate: new Date(paymentDate || Date.now()),
          evidenceDocument: evidenceDocument || null,
          status: 'SUBMITTED',
          environment: 'LIVE',
          submittedById
        }
      });

      if (amountReview) {
        await tx.auditLog.create({
          data: {
            actorId: submittedById,
            action: 'PAYMENT_AMOUNT_REVIEW_REQUIRED',
            entity: 'Payment',
            entityId: payment.id,
            newState: amountReview,
            reason: 'Submitted amount differs from the outstanding installment balance and requires Finance review.'
          }
        });
      }
      return payment;
    });
  }

  /**
   * Finance officer verifies or rejects payment.
   * Only VERIFIED payments count toward cleared funds.
   */
  static async verifyPayment({ paymentId, verifiedById, isApproved, rejectionReason = null, notes = null }) {
    return await prisma.$transaction(async (tx) => {
      const target = await tx.payment.findUnique({
        where: { id: paymentId },
        select: { bookingId: true }
      });
      if (!target) throw new AppError('Payment record not found.', 404);
      await lockBookingForPayment(tx, target.bookingId);

      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: {
          chapaTransaction: true,
          booking: {
            select: {
              id: true,
              reference: true,
              customerId: true,
              status: true,
              assignedCoordinatorId: true,
              isTestBooking: true
            }
          }
        }
      });

      if (!payment) {
        throw new AppError('Payment record not found.', 404);
      }

      if (payment.status === 'VERIFIED') {
        throw new AppError('This payment has already been verified and cannot be re-processed.', 400);
      }
      if (!['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(payment.status)) {
        throw new AppError(`A payment in ${payment.status} status cannot be reviewed.`, 409, null, 'PAYMENT_NOT_REVIEWABLE');
      }
      if (payment.paymentMethod === 'CHAPA' && payment.chapaTransaction?.status !== 'GATEWAY_VERIFIED') {
        throw new AppError(
          'Chapa payment cannot be approved until server-side gateway verification has succeeded.',
          409,
          null,
          'CHAPA_NOT_GATEWAY_VERIFIED'
        );
      }

      if (!isApproved && (!rejectionReason || !rejectionReason.trim())) {
        throw new AppError('A valid rejection reason is required when rejecting a payment.', 400);
      }

      // Customers cannot verify their own payment claims
      if (payment.booking?.customerId === verifiedById) {
        throw new AppError('Customers cannot verify their own payment claims.', 403);
      }

      const newStatus = isApproved ? 'VERIFIED' : 'REJECTED';
      const cleanReason = rejectionReason ? rejectionReason.trim() : null;
      const cleanNotes = notes ? notes.trim() : null;

      // 1. Record verification decision
      await tx.paymentVerification.upsert({
        where: { paymentId },
        update: {
          verifiedById,
          isApproved,
          verifiedAt: new Date(),
          rejectionReason: cleanReason,
          notes: cleanNotes
        },
        create: {
          paymentId,
          verifiedById,
          isApproved,
          rejectionReason: cleanReason,
          notes: cleanNotes
        }
      });

      // 2. Preserve the environment established at submission. TEST approvals
      // remain simulated and are never counted as real cleared funds.
      const updatedPayment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: newStatus
        }
      });

      // 3. If approved, generate unique sequential AZRA receipt
      let receipt = null;
      if (isApproved) {
        const receiptNumber = await generateNextAzraReceiptNumber(tx);

        receipt = await tx.receipt.create({
          data: {
            receiptNumber,
            bookingId: payment.bookingId,
            paymentId: payment.id,
            amount: payment.amount,
            currency: payment.currency,
            environment: payment.environment,
            issuedById: verifiedById
          }
        });

        // 4. Update booking payment position
        await this.recalculateBookingPaymentPosition(tx, payment.bookingId);

        // 5. Notify assigned coordinator that initial deposit is verified and ready for real-world arrangement verification & confirmation
        const bookingRec = await tx.booking.findUnique({
          where: { id: payment.bookingId },
          include: {
            contracts: { orderBy: { version: 'desc' } },
            payments: {
              where: {
                status: 'VERIFIED'
              },
              include: { chapaTransaction: true }
            },
            refunds: { where: { status: 'PROCESSED' } }
          }
        });

        if (bookingRec && ['CONTRACT_PENDING', 'INITIAL_PAYMENT_PENDING'].includes(bookingRec.status)) {
          const activeContract = selectBookingContract(bookingRec.contracts);
          if (activeContract) {
            const installmentAmounts = calculateInstallmentAmounts({
              contract: activeContract,
              payments: bookingRec.payments,
              refunds: bookingRec.refunds,
              includeTestPayments: shouldIncludeSandboxPayments(bookingRec)
            });
            if (installmentAmounts.depositRemaining <= 0) {
              // Create notification for Coordinator
              if (bookingRec.assignedCoordinatorId) {
                await tx.notification.create({
                  data: {
                    recipientId: bookingRec.assignedCoordinatorId,
                    title: 'Initial 50% Deposit Verified',
                    message: `The verified initial deposit for "${bookingRec.title}" (${bookingRec.reference}) is complete at ${installmentAmounts.depositPaid.toLocaleString()} ETB. You may now verify external arrangements and formally confirm the booking.`,
                    type: 'BOOKING_UPDATE',
                    link: '/company/bookings'
                  }
                });
              }

              await tx.auditLog.create({
                data: {
                  actorId: verifiedById,
                  action: 'DEPOSIT_VERIFIED',
                  entity: 'Booking',
                  entityId: payment.bookingId,
                  newState: {
                    verifiedDeposit: installmentAmounts.depositPaid,
                    requiredDeposit: installmentAmounts.depositRequired,
                    status: bookingRec.status
                  },
                  reason: 'Initial 50% deposit cleared. Awaiting coordinator real-world provider verification and official confirmation.'
                }
              });
            }
          }
        }
      }

      if (payment.chapaTransaction) {
        const transactionStatus = isApproved ? 'FINANCE_APPROVED' : 'FINANCE_REJECTED';
        await tx.chapaTransaction.update({
          where: { id: payment.chapaTransaction.id },
          data: {
            status: transactionStatus,
            failureReason: isApproved ? null : cleanReason
          }
        });
        await tx.auditLog.create({
          data: {
            actorId: verifiedById,
            action: isApproved ? 'CHAPA_FINANCE_APPROVED' : 'CHAPA_FINANCE_REJECTED',
            entity: 'ChapaTransaction',
            entityId: payment.chapaTransaction.id,
            priorState: { status: payment.chapaTransaction.status },
            newState: { status: transactionStatus, paymentId: payment.id },
            reason: isApproved
              ? 'Finance approved the Chapa payment after reviewing gateway verification evidence.'
              : cleanReason
          }
        });
      }

      // 6. Audit Trail Logging
      await tx.auditLog.create({
        data: {
          actorId: verifiedById,
          action: isApproved ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
          entity: 'Payment',
          entityId: payment.id,
          priorState: { status: payment.status },
          newState: { status: newStatus, isApproved, rejectionReason: cleanReason },
          reason: isApproved
            ? (cleanNotes || (payment.paymentMethod === 'CHAPA'
                ? 'Approved by Finance after reviewing Chapa gateway verification'
                : 'Payment reconciled with bank statements'))
            : cleanReason
        }
      });

      // 7. Dispatch Customer Notification if customer exists
      if (payment.booking?.customerId) {
        await tx.notification.create({
          data: {
            recipientId: payment.booking.customerId,
            title: isApproved ? 'Payment verified' : 'Payment claim rejected',
            message: isApproved
              ? `Your payment of ${Number(payment.amount).toLocaleString()} ETB for booking ${payment.booking.reference} has been verified by Finance.`
              : `Your payment claim for booking ${payment.booking.reference} could not be verified. Reason: ${cleanReason}`,
            type: isApproved ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
            link: '/portal/payments'
          }
        });
      }

      if (payment.booking?.assignedCoordinatorId) {
        await tx.notification.create({
          data: {
            recipientId: payment.booking.assignedCoordinatorId,
            title: isApproved ? 'Payment verified' : 'Payment claim rejected',
            message: isApproved
              ? `Payment of ${Number(payment.amount).toLocaleString()} ETB for booking ${payment.booking.reference} was approved by Finance.`
              : `Payment claim for booking ${payment.booking.reference} was rejected by Finance. Reason: ${cleanReason}`,
            type: isApproved ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
            link: '/company/bookings'
          }
        });
      }

      return { payment: updatedPayment, receipt };
    });
  }

  /**
   * Reconcile booking balance and update paymentPosition
   */
  static async recalculateBookingPaymentPosition(tx, bookingId) {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: {
        contracts: { where: { status: 'SIGNED' } }
      }
    });

    if (!booking) return;

    // Sum all approved verified payments into booking balance.
    const verifiedPaymentsRaw = await tx.payment.findMany({
      where: {
        bookingId,
        status: 'VERIFIED'
      }
    });
    const verifiedPayments = dedupeVerifiedPayments(verifiedPaymentsRaw, {
      includeTestPayments: shouldIncludeSandboxPayments(booking)
    });

    const totalVerifiedPaid = verifiedPayments.reduce(
      (sum, p) => sum.add(p.amount),
      new Prisma.Decimal(0)
    );

    // Sum processed refunds (only processed refunds reduce customer net paid amount)
    const processedRefunds = tx.refund
      ? await tx.refund.findMany({
          where: { bookingId, status: 'PROCESSED' }
        })
      : [];
    const verifiedPaymentIds = new Set(verifiedPayments.map((payment) => payment.id));
    const totalRefunded = processedRefunds.reduce(
      (sum, r) => verifiedPaymentIds.has(r.originalPaymentId)
        ? sum.add(r.amount)
        : sum,
      new Prisma.Decimal(0)
    );

    // Fetch authorized financial adjustments
    const adjustments = tx.financialAdjustment
      ? await tx.financialAdjustment.findMany({
          where: { bookingId }
        })
      : [];
    let creditAdjustments = new Prisma.Decimal(0);
    let debitAdjustments = new Prisma.Decimal(0);
    for (const adj of adjustments) {
      if (adj.adjustmentType === 'CREDIT') {
        creditAdjustments = creditAdjustments.add(adj.amount);
      } else if (adj.adjustmentType === 'DEBIT') {
        debitAdjustments = debitAdjustments.add(adj.amount);
      }
    }

    // Get signed contract amount
    const activeContract = booking.contracts[0];
    let contractTotal = activeContract ? activeContract.totalAmount : new Prisma.Decimal(0);
    // Apply adjustments: Debit adds to obligation, Credit discounts/reduces obligation
    contractTotal = contractTotal.add(debitAdjustments).sub(creditAdjustments);
    if (contractTotal.lessThan(0)) contractTotal = new Prisma.Decimal(0);

    const netPaid = totalVerifiedPaid.sub(totalRefunded);

    let paymentPosition = 'UNPAID';
    if (netPaid.greaterThan(0)) {
      if (netPaid.greaterThanOrEqualTo(contractTotal) && contractTotal.greaterThan(0)) {
        paymentPosition = 'PAID';
      } else {
        paymentPosition = 'PARTIALLY_PAID';
      }
    }

    // If event is completed but not fully paid, mark BALANCE_OUTSTANDING
    if (booking.eventStatus === 'COMPLETED' && paymentPosition !== 'PAID') {
      paymentPosition = 'BALANCE_OUTSTANDING';
    }

    await tx.booking.update({
      where: { id: bookingId },
      data: { paymentPosition }
    });

    return { totalVerifiedPaid, totalRefunded, netPaid, contractTotal, paymentPosition };
  }

  /**
   * Record non-destructive refund
   */
  static async processRefund({ bookingId, originalPaymentId = null, amount, reason, approvedById, processedById }) {
    const amountDec = new Prisma.Decimal(amount);
    if (amountDec.lessThanOrEqualTo(0)) {
      throw new AppError('Refund amount must be greater than zero.', 400);
    }

    return await prisma.$transaction(async (tx) => {
      await lockBookingForPayment(tx, bookingId);
      const refund = await tx.refund.create({
        data: {
          bookingId,
          originalPaymentId,
          amount: amountDec,
          currency: 'ETB',
          reason,
          approvedById,
          processedById,
          status: 'PROCESSED',
          processedAt: new Date()
        }
      });

      await this.recalculateBookingPaymentPosition(tx, bookingId);
      return refund;
    });
  }

  /**
   * Helper: Parse Date Range Presets
   */
  static parseDateRange(dateRange = 'THIS_MONTH', customStart = null, customEnd = null) {
    const now = new Date();
    let periodStart = null;
    let periodEnd = null;
    let periodLabel = 'This Month';

    const rangeKey = (dateRange || 'THIS_MONTH').toUpperCase();

    if (rangeKey === 'TODAY') {
      periodStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      periodEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      periodLabel = 'Today';
    } else if (rangeKey === 'THIS_WEEK') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      periodStart = new Date(now.getFullYear(), now.getMonth(), diff, 0, 0, 0, 0);
      periodEnd = new Date(now.getFullYear(), now.getMonth(), diff + 6, 23, 59, 59, 999);
      periodLabel = 'This Week';
    } else if (rangeKey === 'THIS_MONTH') {
      periodStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
      periodLabel = 'This Month';
    } else if (rangeKey === 'LAST_MONTH') {
      periodStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      periodEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      periodLabel = 'Last Month';
    } else if (rangeKey === 'THIS_QUARTER') {
      const quarter = Math.floor(now.getMonth() / 3);
      periodStart = new Date(now.getFullYear(), quarter * 3, 1, 0, 0, 0, 0);
      periodEnd = new Date(now.getFullYear(), (quarter + 1) * 3, 0, 23, 59, 59, 999);
      periodLabel = `Q${quarter + 1} ${now.getFullYear()}`;
    } else if (rangeKey === 'THIS_YEAR') {
      periodStart = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      periodEnd = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
      periodLabel = `Year ${now.getFullYear()}`;
    } else if (rangeKey === 'CUSTOM' && customStart && customEnd) {
      periodStart = new Date(customStart);
      periodStart.setHours(0, 0, 0, 0);
      periodEnd = new Date(customEnd);
      periodEnd.setHours(23, 59, 59, 999);
      periodLabel = `${periodStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} – ${periodEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    } else if (rangeKey === 'ALL') {
      periodStart = null;
      periodEnd = null;
      periodLabel = 'All Fiscal Periods';
    } else {
      periodStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
      periodLabel = 'This Month';
    }

    let previousStart = null;
    let previousEnd = null;

    if (periodStart && periodEnd) {
      const durationMs = periodEnd.getTime() - periodStart.getTime();
      previousEnd = new Date(periodStart.getTime() - 1);
      previousStart = new Date(previousEnd.getTime() - durationMs);
    }

    return {
      periodStart,
      periodEnd,
      previousStart,
      previousEnd,
      periodLabel
    };
  }

  /**
   * Comprehensive Financial Reporting Engine (SRS v1.3)
   * Decimal-safe server-side aggregation for revenue, balances, refunds, and partner costs.
   */
  static async getFinancialReportsData(query = {}) {
    const {
      dateRange = 'THIS_MONTH',
      startDate = null,
      endDate = null,
      dateBasis = 'PAYMENT_DATE',
      eventType = 'ALL',
      paymentMethod = 'ALL',
      paymentStatus = 'ALL',
      search = '',
      reportTab = 'REVENUE',
      page = 1,
      limit = 10,
      sortBy = 'date',
      sortOrder = 'desc'
    } = query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 10));

    // 1. Resolve period boundaries
    const period = this.parseDateRange(dateRange, startDate, endDate);
    const basisKey = (dateBasis || 'PAYMENT_DATE').toUpperCase();

    // Normalize event type to Prisma EventTypeEnum
    const resolvedEventType = eventType && eventType.toUpperCase() !== 'ALL'
      ? (eventType.toUpperCase() === 'FUNERAL' ? 'FUNERAL_SUPPORT' : eventType.toUpperCase())
      : null;

    // 2. Build Prisma Where Conditions
    const paymentWhere = {};

    if (paymentStatus && paymentStatus.toUpperCase() !== 'ALL') {
      const ps = paymentStatus.toUpperCase();
      if (ps === 'PENDING') {
        paymentWhere.status = { in: ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'] };
      } else {
        paymentWhere.status = ps;
      }
    } else {
      // By default for revenue calculations, only consider VERIFIED
      paymentWhere.status = 'VERIFIED';
    }

    if (paymentMethod && paymentMethod.toUpperCase() !== 'ALL') {
      paymentWhere.paymentMethod = paymentMethod.toUpperCase();
    }

    if (period.periodStart && period.periodEnd) {
      if (basisKey === 'EVENT_DATE') {
        paymentWhere.booking = { preferredDate: { gte: period.periodStart, lte: period.periodEnd } };
      } else if (basisKey === 'BOOKING_DATE') {
        paymentWhere.booking = { createdAt: { gte: period.periodStart, lte: period.periodEnd } };
      } else {
        paymentWhere.paymentDate = { gte: period.periodStart, lte: period.periodEnd };
      }
    }

    if (resolvedEventType) {
      paymentWhere.booking = {
        ...(paymentWhere.booking || {}),
        eventType: resolvedEventType
      };
    }

    if (search && search.trim()) {
      const q = search.trim();
      paymentWhere.OR = [
        { externalReference: { contains: q } },
        { booking: { reference: { contains: q } } },
        { booking: { title: { contains: q } } },
        { submittedBy: { fullName: { contains: q } } }
      ];
    }

    // Previous Period Payments Where
    const prevPaymentWhere = {
      status: 'VERIFIED'
    };
    if (paymentMethod && paymentMethod.toUpperCase() !== 'ALL') {
      prevPaymentWhere.paymentMethod = paymentMethod.toUpperCase();
    }
    if (resolvedEventType) {
      prevPaymentWhere.booking = { eventType: resolvedEventType };
    }
    if (period.previousStart && period.previousEnd) {
      if (basisKey === 'EVENT_DATE') {
        prevPaymentWhere.booking = {
          ...(prevPaymentWhere.booking || {}),
          preferredDate: { gte: period.previousStart, lte: period.previousEnd }
        };
      } else if (basisKey === 'BOOKING_DATE') {
        prevPaymentWhere.booking = {
          ...(prevPaymentWhere.booking || {}),
          createdAt: { gte: period.previousStart, lte: period.previousEnd }
        };
      } else {
        prevPaymentWhere.paymentDate = { gte: period.previousStart, lte: period.previousEnd };
      }
    }

    // Refunds Where (Only PROCESSED refunds reduce real cash)
    const refundWhere = {
      status: 'PROCESSED'
    };
    if (period.periodStart && period.periodEnd) {
      if (basisKey === 'EVENT_DATE') {
        refundWhere.booking = { preferredDate: { gte: period.periodStart, lte: period.periodEnd } };
      } else if (basisKey === 'BOOKING_DATE') {
        refundWhere.booking = { createdAt: { gte: period.periodStart, lte: period.periodEnd } };
      } else {
        refundWhere.processedAt = { gte: period.periodStart, lte: period.periodEnd };
      }
    }
    if (resolvedEventType) {
      refundWhere.booking = {
        ...(refundWhere.booking || {}),
        eventType: resolvedEventType
      };
    }

    // Previous Period Refunds Where
    const prevRefundWhere = {
      status: 'PROCESSED'
    };
    if (resolvedEventType) {
      prevRefundWhere.booking = { eventType: resolvedEventType };
    }
    if (period.previousStart && period.previousEnd) {
      if (basisKey === 'EVENT_DATE') {
        prevRefundWhere.booking = {
          ...(prevRefundWhere.booking || {}),
          preferredDate: { gte: period.previousStart, lte: period.previousEnd }
        };
      } else if (basisKey === 'BOOKING_DATE') {
        prevRefundWhere.booking = {
          ...(prevRefundWhere.booking || {}),
          createdAt: { gte: period.previousStart, lte: period.previousEnd }
        };
      } else {
        prevRefundWhere.processedAt = { gte: period.previousStart, lte: period.previousEnd };
      }
    }

    // Partner Assignments Where (Committed Costs)
    const partnerWhere = {
      status: { notIn: ['CANCELLED', 'DECLINED'] }
    };
    if (period.periodStart && period.periodEnd) {
      if (basisKey === 'EVENT_DATE') {
        partnerWhere.booking = { preferredDate: { gte: period.periodStart, lte: period.periodEnd } };
      } else if (basisKey === 'BOOKING_DATE') {
        partnerWhere.booking = { createdAt: { gte: period.periodStart, lte: period.periodEnd } };
      } else {
        partnerWhere.startTime = { gte: period.periodStart, lte: period.periodEnd };
      }
    }
    if (resolvedEventType) {
      partnerWhere.booking = {
        ...(partnerWhere.booking || {}),
        eventType: resolvedEventType
      };
    }

    // 3. Parallel Database Retrieval
    const [
      currentPaymentActivity,
      previousVerifiedPayments,
      currentProcessedRefunds,
      previousProcessedRefunds,
      allActiveBookings,
      allPartnerAssignments,
      allRefundsAndAdjustmentsRaw,
      allBookingsInPeriod
    ] = await Promise.all([
      prisma.payment.findMany({
        where: { ...paymentWhere, status: 'VERIFIED' },
        include: {
          booking: {
            select: { id: true, reference: true, title: true, eventType: true, preferredDate: true, budgetEstimate: true }
          },
          submittedBy: {
            select: { id: true, fullName: true, email: true, phone: true }
          },
          verification: true,
          receipt: true
        },
        orderBy: { paymentDate: 'desc' }
      }),
      period.previousStart && period.previousEnd
        ? prisma.payment.findMany({
            where: prevPaymentWhere,
            select: { amount: true }
          })
        : Promise.resolve([]),
      prisma.refund.findMany({
        where: refundWhere,
        include: {
          originalPayment: { select: { status: true, environment: true } },
          booking: {
            select: { id: true, reference: true, title: true, eventType: true, preferredDate: true, customer: { select: { fullName: true, phone: true, email: true } } }
          }
        },
        orderBy: { processedAt: 'desc' }
      }),
      period.previousStart && period.previousEnd
        ? prisma.refund.findMany({
            where: prevRefundWhere,
            include: {
              originalPayment: { select: { status: true, environment: true } }
            }
          })
        : Promise.resolve([]),
      // Active bookings for Outstanding Balances
      prisma.booking.findMany({
        where: {
          status: { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'] },
          contracts: { some: { status: 'SIGNED' } },
          ...(resolvedEventType ? { eventType: resolvedEventType } : {})
        },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          contracts: { where: { status: 'SIGNED' }, orderBy: { version: 'desc' }, take: 1 },
          payments: { where: { status: 'VERIFIED' } },
          refunds: { where: { status: 'PROCESSED' } }
        }
      }),
      // Partner Assignments
      prisma.partnerAssignment.findMany({
        where: partnerWhere,
        include: {
          partner: { select: { id: true, businessName: true, contactPerson: true, phone: true, serviceCategories: true } },
          partnerService: { select: { id: true, title: true } },
          booking: { select: { id: true, reference: true, title: true, eventType: true, preferredDate: true } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      // Refunds & Adjustments (including non-processed for detailed audit)
      prisma.refund.findMany({
        include: {
          booking: { select: { id: true, reference: true, title: true, customer: { select: { fullName: true } } } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      // Bookings in period for Bookings Revenue Summary
      prisma.booking.findMany({
        where: {
          status: { in: ['CONFIRMED', 'PREPARATION', 'IN_PROGRESS', 'COMPLETED'] },
          contracts: { some: { status: 'SIGNED' } },
          ...(resolvedEventType ? { eventType: resolvedEventType } : {}),
          ...(period.periodStart && period.periodEnd
            ? basisKey === 'EVENT_DATE'
              ? { preferredDate: { gte: period.periodStart, lte: period.periodEnd } }
              : basisKey === 'BOOKING_DATE'
              ? { createdAt: { gte: period.periodStart, lte: period.periodEnd } }
              : {}
            : {})
        },
        include: {
          contracts: { where: { status: 'SIGNED' }, orderBy: { version: 'desc' }, take: 1 }
        }
      })
    ]);

    // Sandbox verified approvals remain internal in production, while in development they update operational metrics.
    const includeSandboxInReports = config.nodeEnv !== 'production' && config.nodeEnv !== 'test';
    const currentVerifiedPayments = includeSandboxInReports
      ? dedupeVerifiedPayments(currentPaymentActivity, { includeTestPayments: true })
      : currentPaymentActivity.filter((payment) => payment.environment === 'LIVE');

    // Fetch financial adjustments
    const allAdjustments = await prisma.financialAdjustment.findMany({
      orderBy: { createdAt: 'desc' }
    });

    // 4. Metric Calculations (Decimal Safe)
    let verifiedRevenueDec = new Prisma.Decimal(0);
    currentVerifiedPayments.forEach((p) => {
      verifiedRevenueDec = verifiedRevenueDec.add(new Prisma.Decimal(p.amount));
    });

    let prevVerifiedRevenueDec = new Prisma.Decimal(0);
    previousVerifiedPayments.forEach((p) => {
      prevVerifiedRevenueDec = prevVerifiedRevenueDec.add(new Prisma.Decimal(p.amount));
    });

    let refundsProcessedDec = new Prisma.Decimal(0);
    currentProcessedRefunds
      .filter(
        (r) =>
          r.originalPayment?.status === 'VERIFIED' &&
          (includeSandboxInReports || r.originalPayment?.environment === 'LIVE')
      )
      .forEach((r) => {
        refundsProcessedDec = refundsProcessedDec.add(new Prisma.Decimal(r.amount));
    });

    let prevRefundsProcessedDec = new Prisma.Decimal(0);
    previousProcessedRefunds
      .filter((r) => r.originalPayment?.status === 'VERIFIED' && r.originalPayment?.environment === 'LIVE')
      .forEach((r) => {
        prevRefundsProcessedDec = prevRefundsProcessedDec.add(new Prisma.Decimal(r.amount));
    });

    const netCashReceivedDec = verifiedRevenueDec.minus(refundsProcessedDec);
    const prevNetCashReceivedDec = prevVerifiedRevenueDec.minus(prevRefundsProcessedDec);

    // Outstanding balances calculation across active bookings
    const calculatedBalancesList = [];
    let totalOutstandingDec = new Prisma.Decimal(0);

    allActiveBookings.forEach((b) => {
      const activeContract = selectBookingContract(b.contracts);
      const bookingVerifiedPayments = dedupeVerifiedPayments(b.payments || [], {
        includeTestPayments: shouldIncludeSandboxPayments(b)
      });
      if (!activeContract) return;

      const contractTotal = new Prisma.Decimal(activeContract.totalAmount);
      const testVerifiedAmountDec = (b.payments || [])
        .filter((payment) => payment.status === 'VERIFIED' && payment.environment === 'TEST')
        .reduce((sum, payment) => sum.add(new Prisma.Decimal(payment.amount)), new Prisma.Decimal(0));

      let verifiedPaidDec = new Prisma.Decimal(0);
      bookingVerifiedPayments.forEach((p) => {
        verifiedPaidDec = verifiedPaidDec.add(new Prisma.Decimal(p.amount));
      });

      // Adjustments for this booking
      const bAdjustments = allAdjustments.filter((a) => a.bookingId === b.id);
      let debitsDec = new Prisma.Decimal(0);
      let creditsDec = new Prisma.Decimal(0);
      bAdjustments.forEach((adj) => {
        if (adj.adjustmentType === 'DEBIT') debitsDec = debitsDec.add(new Prisma.Decimal(adj.amount));
        else if (adj.adjustmentType === 'CREDIT') creditsDec = creditsDec.add(new Prisma.Decimal(adj.amount));
      });

      // Net paid after subtracting processed refunds
      let bookingRefundsDec = new Prisma.Decimal(0);
      (b.refunds || []).forEach((r) => {
        if (bookingVerifiedPayments.some((payment) => payment.id === r.originalPaymentId)) {
          bookingRefundsDec = bookingRefundsDec.add(new Prisma.Decimal(r.amount));
        }
      });
      const netPaidDec = verifiedPaidDec.minus(bookingRefundsDec);

      // Remaining balance = contractTotal - netPaid + debits - credits
      let remainingDec = contractTotal.minus(netPaidDec).add(debitsDec).minus(creditsDec);
      if (remainingDec.isNegative()) remainingDec = new Prisma.Decimal(0);

      if (remainingDec.greaterThan(0)) {
        totalOutstandingDec = totalOutstandingDec.add(remainingDec);
      }

      // Next due date logic
      let nextDueDate = null;
      if (b.preferredDate) {
        const evDate = new Date(b.preferredDate);
        const finalDue = new Date(evDate);
        finalDue.setDate(finalDue.getDate() - 3);
        nextDueDate = finalDue;
      }

      calculatedBalancesList.push({
        bookingId: b.id,
        bookingReference: b.reference,
        customerName: b.customer?.fullName || 'Valued Client',
        customerEmail: b.customer?.email || '',
        customerPhone: b.customer?.phone || '',
        eventType: b.eventType,
        eventDate: b.preferredDate,
        contractValue: contractTotal.toNumber(),
        verifiedPaid: verifiedPaidDec.toNumber(),
        testVerifiedAmount: testVerifiedAmountDec.toNumber(),
        approvedCreditsDebits: debitsDec.minus(creditsDec).toNumber(),
        outstandingAmount: remainingDec.toNumber(),
        nextPaymentDueDate: nextDueDate,
        paymentStatus: remainingDec.isZero() ? 'PAID' : netPaidDec.isZero() ? 'UNPAID' : 'PARTIALLY_PAID'
      });
    });

    // Partner Committed Costs calculation
    let partnerCommittedCostsDec = new Prisma.Decimal(0);
    allPartnerAssignments.forEach((pa) => {
      partnerCommittedCostsDec = partnerCommittedCostsDec.add(new Prisma.Decimal(pa.agreedCost));
    });

    // Bookings Revenue (Contracted Value of active bookings)
    let bookingsRevenueDec = new Prisma.Decimal(0);
    allBookingsInPeriod.forEach((b) => {
      const signedContract = b.contracts.find((contract) => contract.status === 'SIGNED');
      if (signedContract) {
        bookingsRevenueDec = bookingsRevenueDec.add(new Prisma.Decimal(signedContract.totalAmount));
      }
    });

    // Helper: Trend percentage calculation
    const computeTrend = (currDec, prevDec) => {
      if (!prevDec || prevDec.isZero()) return null;
      const diff = currDec.minus(prevDec);
      const pct = diff.dividedBy(prevDec).times(100).toNumber();
      return Math.round(pct * 10) / 10;
    };

    // Summary Cards Payload
    const summaryCards = {
      verifiedRevenue: {
        amount: verifiedRevenueDec.toNumber(),
        currency: 'ETB',
        label: 'Verified Revenue',
        explanation: 'Eligible real payments cleared and verified during period',
        trend: computeTrend(verifiedRevenueDec, prevVerifiedRevenueDec),
        previousAmount: prevVerifiedRevenueDec.toNumber()
      },
      netCashReceived: {
        amount: netCashReceivedDec.toNumber(),
        currency: 'ETB',
        label: 'Net Cash Received',
        explanation: 'Verified receipts minus successfully processed refunds',
        trend: computeTrend(netCashReceivedDec, prevNetCashReceivedDec),
        previousAmount: prevNetCashReceivedDec.toNumber()
      },
      outstandingBalances: {
        amount: totalOutstandingDec.toNumber(),
        currency: 'ETB',
        label: 'Outstanding Balances',
        explanation: 'Eligible customer receivables due across active events',
        trend: null,
        count: calculatedBalancesList.filter((b) => b.outstandingAmount > 0).length
      },
      refundsProcessed: {
        amount: refundsProcessedDec.toNumber(),
        currency: 'ETB',
        label: 'Refunds Processed',
        explanation: 'Total real disbursements successfully processed',
        trend: computeTrend(refundsProcessedDec, prevRefundsProcessedDec),
        previousAmount: prevRefundsProcessedDec.toNumber()
      },
      partnerCommittedCosts: {
        amount: partnerCommittedCostsDec.toNumber(),
        currency: 'ETB',
        label: 'Partner Committed Costs',
        explanation: 'Agreed contractual commitments (not actual platform payouts)',
        trend: null,
        count: allPartnerAssignments.length
      },
      bookingsRevenue: {
        amount: bookingsRevenueDec.toNumber(),
        currency: 'ETB',
        label: 'Bookings Revenue',
        explanation: 'Total contracted booking value for the current portfolio',
        trend: null,
        count: allBookingsInPeriod.length
      }
    };

    // 5. Visual Analytics Aggregations
    // A. Revenue Trend (Daily / Weekly / Monthly buckets)
    const trendMap = new Map();
    currentVerifiedPayments.forEach((p) => {
      const d = new Date(p.paymentDate || p.createdAt);
      let key;
      if (dateRange === 'TODAY' || dateRange === 'THIS_WEEK' || dateRange === 'THIS_MONTH' || dateRange === 'LAST_MONTH') {
        key = d.toISOString().slice(0, 10);
      } else if (dateRange === 'CUSTOM') {
        const durationDays = period.periodStart && period.periodEnd
          ? Math.round((period.periodEnd.getTime() - period.periodStart.getTime()) / (1000 * 60 * 60 * 24))
          : 30;
        key = durationDays <= 31 ? d.toISOString().slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      } else {
        key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      }

      const existing = trendMap.get(key) || { amount: 0, count: 0 };
      existing.amount += Number(p.amount);
      existing.count += 1;
      trendMap.set(key, existing);
    });

    const revenueTrend = Array.from(trendMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dateKey, val]) => ({
        date: dateKey,
        label: dateKey.length === 7
          ? new Date(`${dateKey}-01`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
          : new Date(dateKey).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        verifiedRevenue: val.amount,
        transactionsCount: val.count
      }));

    // B. Revenue by Event Type
    const eventTypeMap = new Map();
    currentVerifiedPayments.forEach((p) => {
      const type = p.booking?.eventType || 'OTHER';
      const existing = eventTypeMap.get(type) || { amount: 0, count: 0 };
      existing.amount += Number(p.amount);
      existing.count += 1;
      eventTypeMap.set(type, existing);
    });

    const totalVerifiedNum = verifiedRevenueDec.toNumber();
    const revenueByEventType = Array.from(eventTypeMap.entries()).map(([type, val]) => ({
      eventType: type,
      label: type === 'WEDDING' ? 'Weddings'
        : type === 'BIRTHDAY' ? 'Birthdays'
        : type === 'SHIMGLINA' ? 'Shimglina'
        : (type === 'FUNERAL' || type === 'FUNERAL_SUPPORT') ? 'Funerals'
        : type === 'CORPORATE' ? 'Corporate'
        : 'Other Celebrations',
      amount: val.amount,
      percentage: totalVerifiedNum > 0 ? Math.round((val.amount / totalVerifiedNum) * 100) : 0,
      count: val.count
    }));

    // C. Payment Method Breakdown
    const methodMap = new Map();
    const paymentActivityTotalDec = currentPaymentActivity.reduce(
      (total, payment) => total.add(new Prisma.Decimal(payment.amount)),
      new Prisma.Decimal(0)
    );
    currentPaymentActivity.forEach((p) => {
      const method = p.paymentMethod || 'BANK_TRANSFER';
      const existing = methodMap.get(method) || { amount: 0, count: 0 };
      existing.amount += Number(p.amount);
      existing.count += 1;
      methodMap.set(method, existing);
    });

    const paymentMethodBreakdown = Array.from(methodMap.entries()).map(([method, val]) => ({
      method,
      label: method === 'BANK_TRANSFER' ? 'Bank Transfer'
        : method === 'TELEBIRR' ? 'Telebirr'
        : method === 'CHAPA' ? 'Chapa'
        : method === 'CASH' ? 'Cash'
        : 'Other',
      amount: val.amount,
        percentage: paymentActivityTotalDec.greaterThan(0)
          ? Math.round((val.amount / paymentActivityTotalDec.toNumber()) * 100)
          : 0,
      count: val.count
    }));

    // D. Financial Overview Comparison
    const financialOverview = [
      { category: 'Verified Revenue', amount: verifiedRevenueDec.toNumber(), color: '#10B981', note: 'Real money cleared' },
      { category: 'Processed Refunds', amount: refundsProcessedDec.toNumber(), color: '#EF4444', note: 'Disbursed funds' },
      { category: 'Net Cash Received', amount: netCashReceivedDec.toNumber(), color: '#3B82F6', note: 'Receipts minus refunds' },
      { category: 'Outstanding Balances', amount: totalOutstandingDec.toNumber(), color: '#F59E0B', note: 'Unpaid customer receivables' },
      { category: 'Partner Committed Costs', amount: partnerCommittedCostsDec.toNumber(), color: '#8B5CF6', note: 'Contractual commitments' }
    ];

    // E. Partner Committed Costs by Category
    const partnerCatMap = new Map();
    allPartnerAssignments.forEach((pa) => {
      const cat = pa.partnerService?.title || 'Vendor Coordination';
      const existing = partnerCatMap.get(cat) || { amount: 0, count: 0 };
      existing.amount += Number(pa.agreedCost);
      existing.count += 1;
      partnerCatMap.set(cat, existing);
    });

    const partnerCommittedCostsByCategory = Array.from(partnerCatMap.entries()).map(([cat, val]) => ({
      category: cat,
      committedCost: val.amount,
      assignmentsCount: val.count
    }));

    // 6. Detailed Table Records (Filtered and Paginated)
    let detailedRecords = [];
    let detailedTotalCount = 0;

    const tabKey = (reportTab || 'REVENUE').toUpperCase();

    if (tabKey === 'REVENUE') {
      const allRows = currentVerifiedPayments.map((p) => ({
        id: p.id,
        transactionReference: p.externalReference || 'N/A',
        customerName: p.submittedBy?.fullName || 'Client',
        customerEmail: p.submittedBy?.email || '',
        customerPhone: p.submittedBy?.phone || '',
        bookingReference: p.booking?.reference || 'N/A',
        eventType: p.booking?.eventType || 'OTHER',
        paymentStage: p.paymentType || 'INITIAL_50_PERCENT',
        paymentMethod: p.paymentMethod || 'BANK_TRANSFER',
        amountReceived: Number(p.amount),
        verificationDate: p.verification?.verifiedAt || p.paymentDate || p.createdAt,
        receiptNumber: formatAzraReceiptNumber(p.receipt?.receiptNumber),
        receiptStatus: p.receipt ? 'ISSUED' : 'PENDING'
      }));

      detailedTotalCount = allRows.length;
      detailedRecords = allRows.slice((pageNum - 1) * limitNum, pageNum * limitNum);
    } else if (tabKey === 'BALANCES') {
      let filteredBalances = calculatedBalancesList;
      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        filteredBalances = filteredBalances.filter(
          (b) =>
            b.customerName.toLowerCase().includes(q) ||
            b.bookingReference.toLowerCase().includes(q)
        );
      }

      detailedTotalCount = filteredBalances.length;
      detailedRecords = filteredBalances.slice((pageNum - 1) * limitNum, pageNum * limitNum);
    } else if (tabKey === 'REFUNDS') {
      const refundRows = allRefundsAndAdjustmentsRaw.map((r) => ({
        id: r.id,
        reference: `RFD-${r.id.slice(0, 8).toUpperCase()}`,
        customerName: r.booking?.customer?.fullName || 'Client',
        bookingReference: r.booking?.reference || 'N/A',
        recordType: 'REFUND',
        amount: Number(r.amount),
        reason: r.reason,
        approvalStatus: r.status === 'REJECTED' ? 'REJECTED' : 'APPROVED',
        processingStatus: r.status,
        actualProcessingDate: r.processedAt || null,
        createdAt: r.createdAt
      }));

      const adjustmentRows = allAdjustments.map((a) => ({
        id: a.id,
        reference: `ADJ-${a.id.slice(0, 8).toUpperCase()}`,
        customerName: 'Contract Adjustment',
        bookingReference: a.bookingId,
        recordType: `ADJUSTMENT (${a.adjustmentType})`,
        amount: Number(a.amount),
        reason: a.reason,
        approvalStatus: 'APPROVED',
        processingStatus: 'APPLIED',
        actualProcessingDate: a.createdAt,
        createdAt: a.createdAt
      }));

      const combinedAudit = [...refundRows, ...adjustmentRows];
      detailedTotalCount = combinedAudit.length;
      detailedRecords = combinedAudit.slice((pageNum - 1) * limitNum, pageNum * limitNum);
    } else if (tabKey === 'PARTNERS') {
      const partnerRows = allPartnerAssignments.map((pa) => ({
        assignmentId: pa.id,
        partnerName: pa.partner?.businessName || 'Service Partner',
        partnerService: pa.partnerService?.title || 'Vendor Service',
        bookingReference: pa.booking?.reference || 'N/A',
        agreedCost: Number(pa.agreedCost),
        requiredAdvance: pa.depositRequired ? Number(pa.depositRequired) : null,
        dueDate: pa.paymentDeadline || null,
        commitmentStatus: pa.status,
        eventDate: pa.booking?.preferredDate || pa.startTime
      }));

      detailedTotalCount = partnerRows.length;
      detailedRecords = partnerRows.slice((pageNum - 1) * limitNum, pageNum * limitNum);
    } else if (tabKey === 'SUMMARY') {
      const summaryByEventType = revenueByEventType.map((item) => {
        const bookingsOfThisType = allBookingsInPeriod.filter((b) => (b.eventType || 'OTHER') === item.eventType);
        const balancesOfThisType = calculatedBalancesList.filter((b) => (b.eventType || 'OTHER') === item.eventType);
        const outstandingTotal = balancesOfThisType.reduce((acc, curr) => acc + curr.outstandingAmount, 0);

        return {
          eventType: item.eventType,
          label: item.label,
          totalBookings: bookingsOfThisType.length,
          confirmedCount: bookingsOfThisType.filter((b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED').length,
          contractedValue: bookingsOfThisType.reduce((sum, b) => {
            const v = b.contracts[0]?.totalAmount || b.quotations?.[0]?.totalAmount || b.budgetEstimate || 0;
            return sum + Number(v);
          }, 0),
          verifiedRevenue: item.amount,
          outstandingBalance: outstandingTotal
        };
      });

      detailedRecords = summaryByEventType;
      detailedTotalCount = summaryByEventType.length;
    }

    return {
      period: {
        dateRange,
        label: period.periodLabel,
        startDate: period.periodStart,
        endDate: period.periodEnd,
        dateBasis: basisKey
      },
      summaryCards,
      charts: {
        revenueTrend,
        revenueByEventType,
        paymentMethodBreakdown,
        financialOverview,
        partnerCommittedCostsByCategory
      },
      detailedReport: {
        tab: tabKey,
        records: detailedRecords,
        pagination: {
          total: detailedTotalCount,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.max(1, Math.ceil(detailedTotalCount / limitNum))
        }
      }
    };
  }
}

module.exports = FinanceService;

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const { prisma } = require('../config/prisma');
const config = require('../config/env');
const { AppError } = require('../utils/response');
const logger = require('../utils/logger');
const emailNotificationService = require('./emailNotificationService');
const {
  DEPOSIT_PAYMENT_TYPE,
  FINAL_BALANCE_PAYMENT_TYPE,
  calculateInstallmentAmounts,
  extractProviderTransactionLimitETB,
  findActiveInstallmentAttempt,
  getEffectiveChapaTransactionLimitETB,
  isEventCompleted,
  lockBookingForPayment,
  normalizePaymentType,
  resolveRequestedInstallmentAmount,
  shouldEnableMultipleDepositPayments,
  shouldIncludeSandboxPayments
} = require('./paymentInstallmentRules');

const CHAPA_REQUEST_TIMEOUT_MS = 15000;

const GENERIC_CHAPA_VERIFY_MESSAGE_REGEX =
  /^(?:payment details fetched successfully|transaction retrieved successfully|payment details|success)$/i;

const formatChapaErrorMessage = (value) => {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value.map(formatChapaErrorMessage).filter(Boolean).join(', ');
  }
  if (value && typeof value === 'object') {
    return Object.entries(value)
      .map(([field, detail]) => {
        const message = formatChapaErrorMessage(detail);
        return message ? `${field}: ${message}` : '';
      })
      .filter(Boolean)
      .join('; ');
  }
  return value == null ? '' : String(value);
};

const classifyNonSuccessGatewayStatus = (rawStatus) => {
  const normalized = String(rawStatus || '').trim().toLowerCase();
  if (!normalized) {
    return { status: 'PENDING', isPending: true, isExpired: false, isCancelled: false, isFailed: false };
  }
  if (/(^|[\/_\s-])(expired|timeout|timed_out)($|[\/_\s-])/.test(normalized)) {
    return { status: 'EXPIRED', isPending: false, isExpired: true, isCancelled: false, isFailed: false };
  }
  if (/(^|[\/_\s-])(failed|declined|rejected|error|reversed|abandoned)($|[\/_\s-])/.test(normalized)) {
    return {
      status: 'FAILED',
      isPending: false,
      isExpired: false,
      isCancelled: /cancel/.test(normalized),
      isFailed: true
    };
  }
  if (/(^|[\/_\s-])(cancelled|canceled)($|[\/_\s-])/.test(normalized)) {
    return { status: 'CANCELLED', isPending: false, isExpired: false, isCancelled: true, isFailed: false };
  }
  if (/(^|[\/_\s-])(pending|processing|initiated|queued)($|[\/_\s-])/.test(normalized)) {
    return { status: 'PENDING', isPending: true, isExpired: false, isCancelled: false, isFailed: false };
  }
  return { status: 'PENDING', isPending: true, isExpired: false, isCancelled: false, isFailed: false };
};

/**
 * Eventora Chapa Payment Service (STRICTLY TEST MODE EXCLUSIVELY)
 * 
 * Enforces:
 * - Test mode credentials only. Live credentials / mode strictly rejected.
 * - Server-side validation of customer-selected amounts against installment balances.
 * - Hosted checkout URL initialization.
 * - Server-side verification with currency/reference validation and Finance review flags for amount differences.
 * - Idempotency for redirects and webhooks.
 * - Segregation of test payments from real revenue.
 * - Protection against marking production bookings confirmed with simulated payments.
 */
class ChapaService {
  static async requestChapa(url, options) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CHAPA_REQUEST_TIMEOUT_MS);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error(`Chapa request timed out after ${CHAPA_REQUEST_TIMEOUT_MS / 1000} seconds.`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  static async setTransactionStatus({ id, status, failureReason = null, chapaReference = undefined, actorId = null, action }) {
    return prisma.$transaction(async (tx) => {
      const current = await tx.chapaTransaction.findUnique({ where: { id } });
      if (!current || current.paymentId) return current;

      const resolvedChapaRef = chapaReference !== undefined ? chapaReference : current.chapaReference;
      const updated = await tx.chapaTransaction.update({
        where: { id },
        data: {
          status,
          failureReason,
          ...(chapaReference !== undefined ? { chapaReference } : {})
        }
      });

      if (
        current.status !== status ||
        current.failureReason !== failureReason ||
        current.chapaReference !== resolvedChapaRef
      ) {
        await tx.auditLog.create({
          data: {
            actorId,
            action,
            entity: 'ChapaTransaction',
            entityId: id,
            priorState: { status: current.status, chapaReference: current.chapaReference || null },
            newState: { status, failureReason, chapaReference: resolvedChapaRef || null },
            reason: failureReason || `Chapa transaction status changed to ${status}.`
          }
        });
      }

      return updated;
    });
  }

  /**
   * Validates that Chapa is strictly configured in TEST MODE with valid test credentials.
   * Throws explicit configuration errors if missing, live, or invalid.
   */
  static validateChapaTestConfig(overrideSecretKey, overrideMode) {
    const mode = overrideMode !== undefined ? overrideMode : config.chapa.mode;
    const secretKey = overrideSecretKey !== undefined ? overrideSecretKey : config.chapa.secretKey;

    if (mode !== 'test') {
      throw new AppError(
        'Eventora is configured strictly for Chapa TEST MODE. Live payments and live mode are prohibited at this stage.',
        503,
        null,
        'CHAPA_LIVE_MODE_FORBIDDEN'
      );
    }

    if (!secretKey || !secretKey.trim()) {
      throw new AppError(
        'Chapa test secret key is not configured. Payment initialization cannot proceed.',
        503,
        null,
        'CHAPA_CREDENTIALS_MISSING'
      );
    }

    // Strictly forbid live keys
    if (secretKey.includes('LIVE') || secretKey.startsWith('CHASECK_LIVE-')) {
      throw new AppError(
        'Live credentials cannot be used by the test-mode payment flow. Real-money transactions are strictly prohibited.',
        400,
        null,
        'CHAPA_LIVE_KEY_DETECTED'
      );
    }

    // Must follow Chapa test key format
    if (!secretKey.startsWith('CHASECK_TEST-')) {
      throw new AppError(
        'Invalid Chapa test secret key format. Secret key must start with CHASECK_TEST-.',
        400,
        null,
        'CHAPA_INVALID_TEST_KEY'
      );
    }

    return true;
  }

  /**
   * Retrieves full payment context for a booking:
   * Contract details, installment balances, current stage, and active attempt state.
   */
  static async getPaymentContext({ bookingId, customerId, coordinatorId, db = prisma }) {
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      include: {
        customer: { select: { id: true, fullName: true, email: true, phone: true } },
        contracts: {
          orderBy: { version: 'desc' },
          include: { serviceSnapshots: true }
        },
        payments: {
          include: { verification: true, receipt: true },
          orderBy: { createdAt: 'desc' }
        },
        chapaTransactions: {
          select: {
            id: true,
            txRef: true,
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
            payment: {
              select: { id: true, paymentType: true, status: true }
            }
          },
          orderBy: { createdAt: 'desc' }
        },
        refunds: {
          where: { status: 'PROCESSED' },
          select: { amount: true, originalPaymentId: true, status: true }
        },
        quotations: {
          orderBy: { version: 'desc' },
          include: { lineItems: true },
          take: 1
        },
        statusHistory: {
          orderBy: { createdAt: 'desc' },
          take: 20
        }
      }
    });

    if (!booking) {
      throw new AppError('Booking not found.', 404);
    }

    // Customer authorization check (IDOR Protection)
    if (customerId && booking.customerId !== customerId) {
      throw new AppError('Access denied: You do not have permission to view payments for this booking.', 403);
    }
    if (coordinatorId && booking.assignedCoordinatorId !== coordinatorId) {
      throw new AppError('Access denied: You may only view payment details for bookings assigned to you.', 403);
    }

    // Find active signed contract
    const activeContract =
      booking.contracts.find((c) => ['SIGNED', 'PARTIALLY_SIGNED'].includes(c.status)) ||
      booking.contracts[0] ||
      null;

    const latestQuotation = booking.quotations?.[0] || null;

    const contractTotal = activeContract
      ? Number(activeContract.totalAmount)
      : latestQuotation
      ? Number(latestQuotation.totalAmount)
      : Number(booking.budgetEstimate || 0);

    const initialDepositRequired = activeContract
      ? Number(activeContract.initialPaymentAmount)
      : latestQuotation
      ? Number(latestQuotation.initialPaymentRequired)
      : Math.floor(contractTotal * 0.5);

    const includeSandbox = shouldIncludeSandboxPayments(booking);
    const installmentAmounts = calculateInstallmentAmounts({
      contract: {
        totalAmount: contractTotal,
        initialPaymentAmount: initialDepositRequired
      },
      payments: booking.payments,
      refunds: booking.refunds,
      includeTestPayments: includeSandbox
    });
    const finalBalanceDue = installmentAmounts.finalBalanceRequired;
    const realVerifiedPaid = installmentAmounts.totalPaid;
    const remainingBalance = installmentAmounts.remainingBalance;
    const eventCompleted = isEventCompleted(booking);

    const BookingWorkflowService = require('./bookingWorkflowService');
    const deadlineInfo = BookingWorkflowService.getInitialPaymentDeadlineEAT(booking.preferredDate);
    const daysUntilEvent = BookingWorkflowService.getDaysUntilEventEAT(booking.preferredDate);
    const rushPaymentApproved = BookingWorkflowService.hasRushPaymentApproval(booking);
    const isPaymentCutoffPassed = Boolean(
      booking.preferredDate &&
      BookingWorkflowService.isWithinInitialPaymentCutoffWindow(booking.preferredDate)
    );

    // Determine current payment stage & amount due
    let currentStage = 'COMPLETED';
    let currentStageLabel = 'Fully paid';
    let amountDueNow = 0;
    if (installmentAmounts.depositRemaining > 0) {
      currentStage = DEPOSIT_PAYMENT_TYPE;
      currentStageLabel = '50% contract deposit';
      amountDueNow = installmentAmounts.depositRemaining;
    } else if (remainingBalance > 0) {
      currentStage = FINAL_BALANCE_PAYMENT_TYPE;
      currentStageLabel = 'Remaining contract balance';
      amountDueNow = remainingBalance;
    }

    const observedLimitTransaction = currentStage === DEPOSIT_PAYMENT_TYPE
      ? booking.chapaTransactions.find((transaction) =>
        transaction.paymentType === DEPOSIT_PAYMENT_TYPE &&
        transaction.status === 'FAILED' &&
        (includeSandbox || transaction.environment !== 'TEST') &&
        extractProviderTransactionLimitETB(transaction.failureReason) !== null
      )
      : null;
    const providerReportedLimitETB = observedLimitTransaction
      ? extractProviderTransactionLimitETB(observedLimitTransaction.failureReason)
      : null;
    const effectiveSingleTransactionLimitETB = getEffectiveChapaTransactionLimitETB({
      accountLimitETB: config.chapa.accountTransactionLimitETB,
      enabledMethodLimitsETB: config.chapa.enabledMethodTransactionLimitsETB,
      providerReportedLimitETB
    });
    const multipleDepositPaymentsEnabled =
      currentStage === DEPOSIT_PAYMENT_TYPE &&
      shouldEnableMultipleDepositPayments(amountDueNow, effectiveSingleTransactionLimitETB);

    const depositAttempt = findActiveInstallmentAttempt(booking, DEPOSIT_PAYMENT_TYPE);
    const finalBalanceAttempt = findActiveInstallmentAttempt(booking, FINAL_BALANCE_PAYMENT_TYPE);
    const activeAttempt = currentStage === DEPOSIT_PAYMENT_TYPE
      ? depositAttempt
      : currentStage === FINAL_BALANCE_PAYMENT_TYPE
      ? finalBalanceAttempt
      : null;

    let canPay = true;
    let paymentEligibilityReason = null;

    if (['CANCELLED', 'EXPIRED'].includes(booking.status)) {
      canPay = false;
      paymentEligibilityReason = `This booking request is ${booking.status.toLowerCase()} and no longer accepts payments.`;
    } else if (!activeContract || activeContract.status !== 'SIGNED') {
      canPay = false;
      paymentEligibilityReason = 'A signed master contract is required before payment can be initiated.';
    } else if (currentStage === 'COMPLETED') {
      canPay = false;
      paymentEligibilityReason = 'Contract balance has been completely settled.';
    } else if (activeAttempt) {
      canPay = false;
      paymentEligibilityReason = activeAttempt.status === 'AWAITING_REVIEW'
        ? 'This installment is awaiting Finance review. You can try again after the review is complete.'
        : 'This installment is awaiting payment confirmation. You can try again after the current attempt is confirmed as failed or expired.';
    } else if (currentStage === FINAL_BALANCE_PAYMENT_TYPE && !eventCompleted) {
      canPay = false;
      paymentEligibilityReason = 'The final balance becomes payable after the contracted event services are completed.';
    } else if (currentStage === DEPOSIT_PAYMENT_TYPE) {
      if (isPaymentCutoffPassed && !rushPaymentApproved) {
        canPay = false;
        paymentEligibilityReason = `Initial 50% deposit deadline (${deadlineInfo?.deadlineDayEAT || '7 days prior'}) has passed. Deposits must be completed at least 7 calendar days (1 week) before the event date unless approved by your coordinator.`;
      }
    }

    // Extract real services (strictly from DB: contract snapshot if available, or quotation line items)
    let services = [];
    if (activeContract && activeContract.serviceSnapshots && activeContract.serviceSnapshots.length > 0) {
      services = activeContract.serviceSnapshots.map((s) => ({
        id: s.id,
        serviceName: s.serviceTitle,
        serviceTitle: s.serviceTitle,
        category: s.category,
        description: s.description || s.deliverables || '',
        deliverables: s.deliverables,
        quantity: s.quantity || 1,
        unit: (s.quantity && s.quantity > 1) ? 'Guests' : 'Event',
        unitPrice: Number(s.unitPrice),
        subtotal: Number(s.lineTotal),
        source: 'CONTRACT'
      }));
    } else if (latestQuotation && latestQuotation.lineItems && latestQuotation.lineItems.length > 0) {
      services = latestQuotation.lineItems.map((s) => ({
        id: s.id,
        serviceName: s.serviceTitle,
        serviceTitle: s.serviceTitle,
        category: s.category,
        description: s.description || s.deliverables || '',
        deliverables: s.deliverables,
        quantity: s.quantity || 1,
        unit: (s.quantity && s.quantity > 1) ? 'Guests' : 'Event',
        unitPrice: Number(s.unitPrice),
        subtotal: Number(s.lineTotal),
        source: 'QUOTATION'
      }));
    }

    return {
      services,
      booking: {
        id: booking.id,
        reference: booking.reference,
        title: booking.title,
        eventType: booking.eventType,
        isUrgent: Boolean(
          booking.isUrgent ||
            (BookingWorkflowService.isFuneralSupportCategory(booking.eventType) &&
              daysUntilEvent !== null &&
              daysUntilEvent < 7)
        ),
        preferredDate: booking.preferredDate,
        locationName: booking.locationName,
        city: booking.city,
        guestCount: booking.guestCount,
        status: booking.status,
        eventStatus: booking.eventStatus,
        isTestBooking: booking.isTestBooking,
        quotationNumber: latestQuotation ? `QT-${booking.reference}` : null,
        quotationStatus: latestQuotation?.status || null,
        quotationTotal: latestQuotation ? Number(latestQuotation.totalAmount) : null
      },
      contract: activeContract
        ? {
            id: activeContract.id,
            contractNumber: activeContract.contractNumber || `CT-${booking.reference}`,
            version: activeContract.version,
            status: activeContract.status,
            isFullyExecuted: activeContract.isFullyExecuted,
            deadlineStatus: activeContract.deadlineStatus,
            signingDeadlineAt: activeContract.signingDeadlineAt,
            lateSigningExceptionApproved: Boolean(activeContract.lateSigningExceptionApproved),
            totalAmount: Number(activeContract.totalAmount),
            initialPaymentAmount: Number(activeContract.initialPaymentAmount),
            finalPaymentAmount: Number(activeContract.finalPaymentAmount),
            policyVersion: activeContract.policyVersion,
            serviceSnapshots: services
          }
        : null,
      financials: {
        currency: 'ETB',
        manualBankTransferEnabled: config.payments.manualBankTransferEnabled,
        effectiveSingleTransactionLimitETB,
        multipleDepositPaymentsEnabled,
        contractTotal,
        initialDepositRequired,
        depositPaid: installmentAmounts.depositPaid,
        depositRemaining: installmentAmounts.depositRemaining,
        finalBalanceDue,
        finalBalancePaid: installmentAmounts.finalBalancePaid,
        finalBalanceRemaining: remainingBalance,
        totalVerifiedPaid: realVerifiedPaid,
        realVerifiedPaid,
        remainingBalance,
        overpayment: installmentAmounts.overpayment,
        installments: {
          deposit: {
            paymentType: DEPOSIT_PAYMENT_TYPE,
            required: initialDepositRequired,
            paid: installmentAmounts.depositPaid,
            remaining: installmentAmounts.depositRemaining,
            status: installmentAmounts.depositRemaining <= 0
              ? 'PAID'
              : depositAttempt?.status || 'DUE',
            activeAttempt: depositAttempt
          },
          finalBalance: {
            paymentType: FINAL_BALANCE_PAYMENT_TYPE,
            required: finalBalanceDue,
            paid: installmentAmounts.finalBalancePaid,
            remaining: remainingBalance,
            status: remainingBalance <= 0
              ? 'PAID'
              : finalBalanceAttempt?.status || (eventCompleted ? 'DUE' : 'NOT_YET_DUE'),
            activeAttempt: finalBalanceAttempt
          }
        },
        currentStage,
        currentStageLabel,
        amountDueNow,
        activeAttempt,
        canPay,
        paymentEligibilityReason,
        initialPaymentDeadline: deadlineInfo?.deadlineDayEAT || null,
        daysUntilEvent,
        isPaymentCutoffPassed,
        rushPaymentApproved,
        expeditedPaymentApproved: rushPaymentApproved,
        expeditedPaymentReason: booking.expeditedPaymentReason || null,
        expeditedPaymentAt: booking.expeditedPaymentAt || null,
        isFuneralSupport: BookingWorkflowService.isFuneralSupportCategory(booking.eventType)
      },
      payments: includeSandbox
        ? booking.payments
        : booking.payments.filter((payment) => payment.environment !== 'TEST'),
      chapaTransactions: booking.chapaTransactions
    };
  }

  /**
   * Initializes a Chapa TEST MODE payment session.
   * Generates a unique transaction reference, records a ChapaTransaction,
   * calls the Chapa API, and returns the hosted checkout URL.
   */
  static async initializeTestPayment({ bookingId, customerId, paymentType = 'INITIAL_50_PERCENT', amount, ipAddress }) {
    // 1. Enforce TEST MODE configuration
    this.validateChapaTestConfig();
    const normalizedPaymentType = normalizePaymentType(paymentType);

    // Reserve the installment while holding the booking row lock. Repeated clicks
    // reuse the existing checkout or fail closed while its URL is being created.
    const reservation = await prisma.$transaction(async (tx) => {
      await lockBookingForPayment(tx, bookingId);
      const context = await this.getPaymentContext({ bookingId, customerId, db: tx });
      const { booking, contract, financials } = context;

      if (!contract || contract.status !== 'SIGNED') {
        throw new AppError(
          'Payment rejected: A signed master contract is required before initiating payment.',
          400,
          null,
          'CONTRACT_NOT_SIGNED'
        );
      }

      if (!shouldIncludeSandboxPayments(booking)) {
        const verifiedTestPayment = await tx.payment.findFirst({
          where: {
            bookingId,
            paymentType: normalizedPaymentType,
            status: 'VERIFIED',
            environment: 'TEST'
          },
          select: { id: true }
        });
        if (verifiedTestPayment) {
          throw new AppError(
            'A payment attempt for this installment is already on record. Contact Finance to confirm the amount due before trying again.',
            409,
            null,
            'TEST_INSTALLMENT_ALREADY_VERIFIED'
          );
        }
      }

      if (normalizedPaymentType !== financials.currentStage) {
        throw new AppError(
          'The requested installment is not currently due for this booking.',
          409,
          null,
          'PAYMENT_INSTALLMENT_NOT_DUE'
        );
      }

      const outstandingAmount = normalizedPaymentType === DEPOSIT_PAYMENT_TYPE
        ? financials.depositRemaining
        : financials.remainingBalance;
      if (outstandingAmount <= 0) {
        throw new AppError('The installment has no outstanding amount.', 409, null, 'INSTALLMENT_ALREADY_PAID');
      }

      const activeAttempt = normalizedPaymentType === DEPOSIT_PAYMENT_TYPE
        ? financials.installments.deposit.activeAttempt
        : financials.installments.finalBalance.activeAttempt;
      if (activeAttempt) {
        const requestedAmount = resolveRequestedInstallmentAmount(amount, outstandingAmount);
        const activeTransaction = activeAttempt.txRef
          ? await tx.chapaTransaction.findUnique({
              where: { txRef: activeAttempt.txRef },
              include: { payment: true }
            })
          : null;

        if (activeTransaction?.checkoutUrl) {
          if (!new Prisma.Decimal(activeTransaction.amount).equals(requestedAmount)) {
            throw new AppError(
              'A checkout already exists for a different amount. Complete or cancel that checkout before starting another payment.',
              409,
              null,
              'PAYMENT_ATTEMPT_ACTIVE'
            );
          }
          return {
            reused: true,
            context,
            chapaTx: activeTransaction,
            customer: await tx.user.findUnique({ where: { id: customerId } })
          };
        }

        throw new AppError(
          activeAttempt.status === 'AWAITING_REVIEW'
            ? 'This installment is awaiting Finance review. Do not start another payment until the review is complete.'
            : 'A payment attempt for this installment is awaiting confirmation. Retry only after it is confirmed as failed or expired.',
          409,
          null,
          activeAttempt.status === 'AWAITING_REVIEW'
            ? 'PAYMENT_AWAITING_FINANCE_REVIEW'
            : 'PAYMENT_ATTEMPT_ACTIVE'
        );
      }

      const multipleDepositPaymentsEnabled =
        normalizedPaymentType === DEPOSIT_PAYMENT_TYPE &&
        shouldEnableMultipleDepositPayments(
          outstandingAmount,
          financials.effectiveSingleTransactionLimitETB
        );
      const amountToCharge = resolveRequestedInstallmentAmount(
        amount,
        outstandingAmount,
        normalizedPaymentType === DEPOSIT_PAYMENT_TYPE
          ? {
              maximumAmount: multipleDepositPaymentsEnabled
                ? financials.effectiveSingleTransactionLimitETB
                : null,
              requireFullAmount: !multipleDepositPaymentsEnabled
            }
          : {}
      );

      if (!financials.canPay) {
        throw new AppError(
          financials.paymentEligibilityReason || 'Payment cannot be initiated for this booking at this time.',
          409,
          null,
          'PAYMENT_INELIGIBLE'
        );
      }

      const customer = await tx.user.findUnique({ where: { id: customerId } });
      if (!customer?.email || !customer.fullName?.trim()) {
        throw new AppError(
          'A customer name and email are required before initializing online checkout.',
          400,
          null,
          'CUSTOMER_PAYMENT_PROFILE_INCOMPLETE'
        );
      }

      const txRef = `EVT-TX-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const chapaTx = await tx.chapaTransaction.create({
        data: {
          txRef,
          bookingId: booking.id,
          contractId: contract.id,
          customerId,
          amount: new Prisma.Decimal(amountToCharge).toDecimalPlaces(2),
          currency: 'ETB',
          paymentType: normalizedPaymentType,
          environment: 'TEST',
          status: 'PENDING',
          ipAddress: ipAddress || null
        }
      });

      return { context, chapaTx, customer, amountToCharge, reused: false };
    });

    const { context, chapaTx, customer, amountToCharge } = reservation;
    const { booking } = context;
    if (reservation.reused) {
      return {
        success: true,
        checkoutUrl: chapaTx.checkoutUrl,
        txRef: chapaTx.txRef,
        amount: Number(chapaTx.amount),
        currency: chapaTx.currency,
        environment: chapaTx.environment,
        paymentType: chapaTx.paymentType,
        message: 'An active checkout for this installment is already available.'
      };
    }

    const txRef = chapaTx.txRef;
    let checkoutUrl = '';
    let providerConfirmedFailure = false;
    let requestAttempted = false;
    try {
      const nameParts = customer.fullName.trim().split(/\s+/);
      const firstName = nameParts[0];
      const lastName = nameParts.slice(1).join(' ');

      // 6. Build Chapa Hosted Checkout payload
      const returnUrl = `${config.frontendUrl}/portal/payments/result?tx_ref=${txRef}`;
      const callbackUrl = `${config.backendUrl}/api/payments/chapa/webhook`;

      const chapaPayload = {
        amount: amountToCharge.toString(),
        currency: 'ETB',
        email: customer.email,
        first_name: firstName,
        tx_ref: txRef,
        callback_url: callbackUrl,
        return_url: returnUrl,
        ...(lastName ? { last_name: lastName } : {}),
        ...(customer.phone ? { phone_number: customer.phone } : {}),
        'customization[title]': `AZRA - ${normalizedPaymentType === DEPOSIT_PAYMENT_TYPE ? '50% Deposit' : 'Final Balance'}`,
        'customization[description]': `Payment for ${booking.title} (${booking.reference})`
      };

      requestAttempted = true;
      const response = await this.requestChapa(`${config.chapa.apiBaseUrl}/transaction/initialize`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.chapa.secretKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(chapaPayload)
      });

      const resData = await response.json().catch(() => ({}));

      if (!response.ok || resData.status !== 'success' || !resData.data?.checkout_url) {
        providerConfirmedFailure = response.status < 500 && resData.status !== 'success';
        const providerMessage = formatChapaErrorMessage(resData.message);
        throw new Error(providerMessage || `Chapa initialization failed with HTTP status ${response.status}`);
      }

      checkoutUrl = resData.data.checkout_url;
    } catch (apiErr) {
      if (!requestAttempted) {
        providerConfirmedFailure = true;
      }
      logger.error('Chapa API initialize error:', apiErr.message);

      // Record failure on internal transaction record
      await this.setTransactionStatus({
        id: chapaTx.id,
        status: providerConfirmedFailure ? 'FAILED' : 'PENDING',
        failureReason: apiErr.message,
        actorId: customerId,
        action: providerConfirmedFailure
          ? 'CHAPA_CHECKOUT_INITIALIZATION_FAILED'
          : 'CHAPA_CHECKOUT_INITIALIZATION_UNCONFIRMED'
      });

      throw new AppError(`Chapa initialization failed: ${apiErr.message}`, 502, null, 'CHAPA_API_ERROR');
    }

    // 7. Store checkoutUrl on transaction record
    await prisma.chapaTransaction.update({
      where: { id: chapaTx.id },
      data: { checkoutUrl }
    });

    return {
      success: true,
      checkoutUrl,
      txRef,
      amount: Number(amountToCharge),
      currency: 'ETB',
      environment: 'TEST',
      paymentType: normalizedPaymentType,
      message: 'Payment session created. Continue to complete your payment.'
    };
  }

  /**
   * Confirms gateway settlement server-to-server and creates a payment claim
   * for Finance review. Gateway verification is not human payment approval.
   */
  static async verifyTestTransaction({ txRef, customerId, actorId = null, forceGatewayVerification = false }) {
    const resolvedActorId = actorId ?? customerId ?? null;
    // 1. Enforce TEST MODE configuration
    this.validateChapaTestConfig();

    if (!txRef) {
      throw new AppError('Transaction reference (tx_ref) is required for verification.', 400);
    }

    // 2. Fetch internal transaction
    const chapaTx = await prisma.chapaTransaction.findUnique({
      where: { txRef },
      include: {
        booking: {
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            branch: { select: { id: true, name: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        },
        payment: {
          include: { receipt: true, verification: true }
        }
      }
    });

    if (!chapaTx) {
      throw new AppError(`Transaction with reference '${txRef}' was not found.`, 404);
    }

    // IDOR Protection
    if (customerId && chapaTx.customerId !== customerId) {
      throw new AppError('Unauthorized: You cannot verify transactions belonging to another customer.', 403);
    }

    // A linked payment is already safely persisted. Do not let a later callback
    // overwrite Finance's decision or create a second payment.
    if (chapaTx.payment && !forceGatewayVerification) {
      const paymentStatus = chapaTx.payment.status;
      return {
        alreadyProcessed: true,
        transaction: chapaTx,
        payment: chapaTx.payment,
        receipt: chapaTx.payment.receipt,
        environment: 'TEST',
        pendingFinanceReview: paymentStatus === 'SUBMITTED' || paymentStatus === 'UNDER_REVIEW',
        message: paymentStatus === 'REJECTED'
          ? 'Chapa transaction was rejected during Finance review. Start a new checkout to retry.'
          : paymentStatus === 'VERIFIED'
          ? 'Chapa transaction has already been approved by Finance.'
          : 'Chapa transaction is awaiting Finance review.'
      };
    }

    // 4. Server-to-server verification call with Chapa
    let chapaResponseData = null;
    let gatewayOk = true;
    try {
      const response = await this.requestChapa(
        `${config.chapa.apiBaseUrl}/transaction/verify/${encodeURIComponent(txRef)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${config.chapa.secretKey}`
          }
        }
      );

      gatewayOk = response.ok;
      const gatewayHttpStatus = response.status ?? (gatewayOk ? 200 : 500);
      chapaResponseData = await response.json().catch(() => null);

      const gatewayMessage = String(chapaResponseData?.message || '');
      const gatewayPayloadStatus = String(
        chapaResponseData?.data?.status || chapaResponseData?.status || ''
      ).toLowerCase();
      const isAuthOrConfigMessage = /secret key|unauthoriz|forbidden|invalid key|token/i.test(gatewayMessage);
      const classifiedHttpStatus = classifyNonSuccessGatewayStatus(gatewayPayloadStatus);
      // Treat explicit 400/404 Chapa rejection/not-found responses as gateway-confirmed non-settlement
      // while preserving PENDING on outages, rate limits, auth errors, and generic 404 responses.
      const isExplicitNotSettledResponse =
        !gatewayOk &&
        [400, 404].includes(gatewayHttpStatus) &&
        Boolean(chapaResponseData && typeof chapaResponseData === 'object') &&
        !isAuthOrConfigMessage &&
        (['FAILED', 'CANCELLED', 'EXPIRED'].includes(classifiedHttpStatus.status) ||
          /invalid transaction reference|transaction.*not found|payment.*not found/i.test(gatewayMessage));

      if (!gatewayOk && !isExplicitNotSettledResponse) {
        const errMsg = gatewayMessage || `Chapa verify failed with status ${gatewayHttpStatus}`;
        throw new Error(errMsg);
      }

      if (!chapaResponseData || typeof chapaResponseData !== 'object') {
        throw new Error(`Chapa verify returned an unreadable response (HTTP ${gatewayHttpStatus}).`);
      }
    } catch (apiErr) {
      logger.error('Chapa API verify error:', apiErr.message);
      const failReason = apiErr.message;

      await this.setTransactionStatus({
        id: chapaTx.id,
        status: 'PENDING',
        failureReason: failReason,
        actorId: resolvedActorId,
        action: 'CHAPA_SERVER_VERIFICATION_UNAVAILABLE'
      });

      throw new AppError(
        `Chapa payment verification failed: ${failReason}`,
        502,
        null,
        'CHAPA_VERIFICATION_FAILED'
      );
    }

    const payload = chapaResponseData.data && typeof chapaResponseData.data === 'object'
      ? chapaResponseData.data
      : {};
    let gatewayStatus = String(payload.status || chapaResponseData.status || '').toLowerCase();
    if (!gatewayOk) {
      gatewayStatus = ['expired', 'timeout', 'timed_out', 'cancelled', 'canceled'].includes(gatewayStatus)
        ? gatewayStatus
        : 'failed';
    }
    if (gatewayStatus === 'success' && !chapaResponseData.data) {
      const reason = 'Chapa verification response did not contain transaction details.';
      await this.setTransactionStatus({
        id: chapaTx.id,
        status: 'PENDING',
        failureReason: reason,
        actorId: resolvedActorId,
        action: 'CHAPA_SERVER_VERIFICATION_INCOMPLETE'
      });
      throw new AppError(reason, 502, null, 'CHAPA_VERIFICATION_INCOMPLETE');
    }

    if (gatewayStatus !== 'success') {
      const classified = classifyNonSuccessGatewayStatus(gatewayStatus);
      const rawGatewayMessage = String(payload.failure_reason || payload.error || payload.message || '').trim();
      const rawEnvelopeMessage = String(chapaResponseData.message || '').trim();
      const descriptiveMessage =
        rawGatewayMessage && !GENERIC_CHAPA_VERIFY_MESSAGE_REGEX.test(rawGatewayMessage)
          ? rawGatewayMessage
          : rawEnvelopeMessage && !GENERIC_CHAPA_VERIFY_MESSAGE_REGEX.test(rawEnvelopeMessage)
            ? rawEnvelopeMessage
            : '';
      const reason =
        descriptiveMessage ||
        `Chapa reported transaction status '${gatewayStatus || 'unknown'}'.`;
      const isPending = classified.isPending;
      const isExpired = classified.isExpired;
      const isCancelled = classified.isCancelled;
      const isFailed = classified.isFailed;
      const priorStatus = chapaTx.status;
      const transactionStatus = classified.status;
      const resolvedGatewayRef = payload.reference || chapaTx.chapaReference || null;

      await this.setTransactionStatus({
        id: chapaTx.id,
        status: transactionStatus,
        failureReason: reason,
        chapaReference: resolvedGatewayRef,
        actorId: resolvedActorId,
        action: isPending
          ? 'CHAPA_TRANSACTION_STILL_PENDING'
          : 'CHAPA_TRANSACTION_NOT_SETTLED'
      });

      if (isPending || transactionStatus === 'PENDING') {
        return {
          success: false,
          pending: true,
          transaction: { ...chapaTx, status: 'PENDING', failureReason: reason, chapaReference: resolvedGatewayRef },
          payment: null,
          receipt: null,
          environment: 'TEST',
          message: 'Chapa has not confirmed settlement yet. This transaction remains pending; retry verification later.'
        };
      }

      const failedTransaction = {
        ...chapaTx,
        status: transactionStatus,
        failureReason: reason,
        chapaReference: resolvedGatewayRef
      };

      if (['PENDING', 'PROCESSING'].includes(priorStatus)) {
        emailNotificationService.sendPaymentFailedNotification({
          booking: chapaTx.booking,
          customer: chapaTx.booking?.customer,
          transaction: failedTransaction,
          reason
        }).catch(() => {});
      }

      return {
        success: false,
        pending: false,
        expired: isExpired,
        cancelled: isCancelled,
        failed: isFailed,
        transaction: failedTransaction,
        payment: null,
        receipt: null,
        environment: 'TEST',
        message: isExpired
          ? 'This payment attempt expired. You can start a new payment.'
          : isFailed && isCancelled
          ? 'This payment attempt was cancelled or failed at the gateway. You can start a new payment.'
          : isCancelled
          ? 'This payment attempt was cancelled. You can start a new payment.'
          : 'Chapa could not confirm this payment. You can start a new payment attempt.'
      };
    }

    // Validate the verified payload. Amount differences are retained as a Finance
    // review flag instead of discarding a gateway-confirmed transaction.
    const expectedAmount = new Prisma.Decimal(chapaTx.amount);
    const verifiedAmountNumber = Number(payload.amount);
    if (!Number.isFinite(verifiedAmountNumber) || verifiedAmountNumber <= 0) {
      const reason = `Chapa returned an invalid transaction amount: ${payload.amount}`;
      await this.setTransactionStatus({
        id: chapaTx.id,
        status: 'FAILED',
        failureReason: reason,
        actorId: resolvedActorId,
        action: 'CHAPA_VERIFICATION_AMOUNT_MISMATCH'
      });
      throw new AppError(`Verification failed: ${reason}`, 400, null, 'AMOUNT_MISMATCH');
    }
    const verifiedAmount = new Prisma.Decimal(String(payload.amount));
    const amountDifference = verifiedAmount.minus(expectedAmount);
    const amountMismatch = amountDifference.abs().greaterThan('0.01');

    if ((payload.currency || '').toUpperCase() !== chapaTx.currency.toUpperCase()) {
      const reason = `Currency mismatch: expected ${chapaTx.currency} but received ${payload.currency}`;
      await this.setTransactionStatus({
        id: chapaTx.id,
        status: 'FAILED',
        failureReason: reason,
        actorId: resolvedActorId,
        action: 'CHAPA_VERIFICATION_CURRENCY_MISMATCH'
      });
      throw new AppError(`Verification failed: ${reason}`, 400, null, 'CURRENCY_MISMATCH');
    }

    if (payload.tx_ref !== chapaTx.txRef) {
      const reason = `Reference mismatch: expected ${chapaTx.txRef} but received ${payload.tx_ref}`;
      await this.setTransactionStatus({
        id: chapaTx.id,
        status: 'FAILED',
        failureReason: reason,
        actorId: resolvedActorId,
        action: 'CHAPA_VERIFICATION_REFERENCE_MISMATCH'
      });
      throw new AppError(`Verification failed: ${reason}`, 400, null, 'REFERENCE_MISMATCH');
    }

    // 6. Transactional Database Persistence
    const verifyOutcome = await prisma.$transaction(async (tx) => {
      await lockBookingForPayment(tx, chapaTx.bookingId);

      // Re-check idempotency inside transaction
      const currentTx = await tx.chapaTransaction.findUnique({
        where: { id: chapaTx.id },
        include: { payment: { include: { receipt: true, verification: true } } }
      });
      if (!currentTx) {
        throw new AppError('Chapa transaction no longer exists.', 404, null, 'CHAPA_TRANSACTION_NOT_FOUND');
      }

      if (currentTx.payment) {
        return {
          alreadyProcessed: true,
          transaction: currentTx,
          payment: currentTx.payment,
          receipt: currentTx.payment.receipt,
          environment: 'TEST',
          pendingFinanceReview: currentTx.payment.status === 'SUBMITTED' || currentTx.payment.status === 'UNDER_REVIEW',
          financeReviewComplete: ['VERIFIED', 'REJECTED'].includes(currentTx.payment.status),
          message: 'Transaction already recorded; Finance review remains required.'
        };
      }

      const claim = await tx.chapaTransaction.updateMany({
        where: { id: chapaTx.id, paymentId: null },
        data: { status: 'PROCESSING', failureReason: null }
      });
      if (claim.count !== 1) {
        const latest = await tx.chapaTransaction.findUnique({
          where: { id: chapaTx.id },
          include: { payment: { include: { receipt: true, verification: true } } }
        });
        if (latest?.payment) {
          return {
            alreadyProcessed: true,
            transaction: latest,
            payment: latest.payment,
            receipt: latest.payment.receipt,
            environment: 'TEST',
            pendingFinanceReview: latest.payment.status === 'SUBMITTED' || latest.payment.status === 'UNDER_REVIEW',
            message: 'Transaction already recorded; Finance review remains required.'
          };
        }
        throw new AppError('This Chapa transaction is already being processed. Retry shortly.', 409, null, 'CHAPA_TRANSACTION_PROCESSING');
      }

      const latestContext = await this.getPaymentContext({
        bookingId: chapaTx.bookingId,
        customerId: chapaTx.customerId,
        db: tx
      });
      const currentDue = chapaTx.paymentType === DEPOSIT_PAYMENT_TYPE
        ? latestContext.financials.depositRemaining
        : latestContext.financials.remainingBalance;
      const amountExceedsCurrentDue = verifiedAmount.greaterThan(new Prisma.Decimal(currentDue));
      const amountReviewRequired = amountMismatch || amountExceedsCurrentDue || currentDue <= 0;
      const amountReview = amountReviewRequired
        ? {
            required: true,
            reason: amountExceedsCurrentDue || currentDue <= 0
              ? 'VERIFIED_AMOUNT_EXCEEDS_INSTALLMENT_BALANCE'
              : 'VERIFIED_AMOUNT_DIFFERS_FROM_CHECKOUT',
            expectedAtCheckout: Number(expectedAmount.toFixed(2)),
            outstandingAtVerification: Number(new Prisma.Decimal(currentDue).toFixed(2)),
            verifiedAmount: Number(verifiedAmount.toFixed(2)),
            differenceFromCheckout: Number(amountDifference.toFixed(2)),
            overpayment: amountExceedsCurrentDue || currentDue <= 0
          }
        : null;

      const payment = await tx.payment.create({
        data: {
          bookingId: chapaTx.bookingId,
          amount: verifiedAmount.toDecimalPlaces(2),
          currency: chapaTx.currency,
          paymentType: chapaTx.paymentType,
          paymentMethod: 'CHAPA',
          externalReference: chapaTx.txRef,
          paymentDate: new Date(),
          evidenceDocument: `CHAPA_VERIFIED:${payload.reference || chapaTx.txRef}`,
          status: 'SUBMITTED',
          environment: 'TEST',
          submittedById: chapaTx.customerId
        }
      });

      // Gateway success only creates a Finance-reviewable claim. Finance's
      // explicit approval is the only operation that marks it VERIFIED.
      const updatedChapaTx = await tx.chapaTransaction.update({
        where: { id: chapaTx.id },
        data: {
          status: 'GATEWAY_VERIFIED',
          chapaReference: payload.reference || null,
          paymentId: payment.id,
          verifiedAt: new Date(),
          verificationData: {
            tx_ref: payload.tx_ref,
            reference: payload.reference || null,
            amount: payload.amount,
            currency: payload.currency,
            status: payload.status,
            created_at: payload.created_at || null,
            completed_at: payload.completed_at || null,
            amountReview
          }
        }
      });

      await tx.auditLog.create({
        data: {
          actorId: null,
          action: amountReviewRequired
            ? 'CHAPA_PAYMENT_AMOUNT_REVIEW_REQUIRED'
            : 'CHAPA_GATEWAY_VERIFIED_PENDING_FINANCE_REVIEW',
          entity: 'ChapaTransaction',
          entityId: chapaTx.id,
          priorState: { status: chapaTx.status },
          newState: {
            status: updatedChapaTx.status,
            paymentId: payment.id,
            amount: Number(payment.amount),
            currency: payment.currency,
            environment: 'TEST',
            amountReview
          },
          reason: amountReviewRequired
            ? 'Chapa server-side verification succeeded, but the verified amount differs from the installment due. Finance review is required before it can be applied.'
            : 'Chapa server-side verification succeeded. Payment remains pending until an authorized Finance Officer reviews it.'
        }
      });

      const targetBranchId = chapaTx.booking?.branchId || null;
      const financeUsers =
        targetBranchId && typeof tx.user?.findMany === 'function'
          ? await tx.user.findMany({
              where: { role: 'FINANCE', status: 'ACTIVE', branchId: targetBranchId },
              select: { id: true }
            })
          : [];
      const escalatedDirectors =
        (financeUsers.length === 0 || amountReviewRequired) && typeof tx.user?.findMany === 'function'
          ? await tx.user.findMany({
              where: { role: 'ADMIN_DIRECTOR', status: 'ACTIVE' },
              select: { id: true }
            })
          : [];
      const notifiedFinanceIds = Array.from(
        new Set([...financeUsers, ...escalatedDirectors].map((u) => u?.id).filter(Boolean))
      );
      if (notifiedFinanceIds.length > 0 && typeof tx.notification?.createMany === 'function') {
        await tx.notification.createMany({
          data: notifiedFinanceIds.map((recipientId) => ({
            recipientId,
            title: amountReviewRequired ? 'Payment requires verification (Amount review)' : 'Payment requires verification',
            message: `${Number(payment.amount).toLocaleString()} ETB payment for booking ${chapaTx.booking.reference} is confirmed by Chapa and awaiting Finance verification before applying to the booking balance.`,
            type: 'PAYMENT_SUBMITTED',
            link: `/company/finance/payments/${chapaTx.bookingId}`
          }))
        });
      }

      await tx.notification.create({
        data: {
          recipientId: chapaTx.customerId,
          title: 'Payment submitted',
          message: `Your payment of ${Number(payment.amount).toLocaleString()} ETB for booking ${chapaTx.booking.reference} is awaiting Finance verification.`,
          type: 'PAYMENT_SUBMITTED',
          link: '/portal/payments'
        }
      });

      if (chapaTx.booking.assignedCoordinatorId) {
        await tx.notification.create({
          data: {
            recipientId: chapaTx.booking.assignedCoordinatorId,
            title: 'Payment awaiting verification',
            message: `${Number(payment.amount).toLocaleString()} ETB payment for booking ${chapaTx.booking.reference} is awaiting Finance verification.`,
            type: 'PAYMENT_SUBMITTED',
            link: '/company/bookings'
          }
        });
      }

      return {
        success: true,
        transaction: updatedChapaTx,
        payment,
        receipt: null,
        pendingFinanceReview: true,
        amountReview,
        environment: 'TEST',
        message: amountReviewRequired
          ? 'Chapa confirmed the transaction amount. Finance must review the amount before it can be applied to the booking.'
          : 'Chapa confirmed the transaction. Finance review is still required before it can be applied to the booking.'
      };
    });

    if (verifyOutcome?.success && !verifyOutcome?.alreadyProcessed) {
      emailNotificationService.sendChapaPaymentConfirmedPendingFinance({
        booking: chapaTx.booking,
        customer: chapaTx.booking?.customer,
        payment: verifyOutcome.payment,
        transaction: verifyOutcome.transaction,
        amountReview: verifyOutcome.amountReview || null
      }).catch(() => {});
    }

    return verifyOutcome;
  }

  /**
   * Processes incoming Chapa webhook notifications.
   * Validates HMAC SHA256 signature, ensures idempotency, and records audit trail.
   */
  static async handleWebhook({ rawBody, signature, payload }) {
    // 1. Signature validation
    if (!signature) {
      throw new AppError('Missing Chapa webhook signature header.', 401, null, 'INVALID_SIGNATURE');
    }
    if (!payload || typeof payload !== 'object') {
      throw new AppError('Invalid webhook payload.', 400, null, 'INVALID_WEBHOOK_PAYLOAD');
    }

    const webhookSecret = config.chapa.webhookSecret;
    if (!webhookSecret) {
      throw new AppError('CHAPA_WEBHOOK_SECRET is not configured on the server.', 503);
    }

    const payloadString = rawBody
      ? (Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody)
      : JSON.stringify(payload);

    const calculatedHash = crypto
      .createHmac('sha256', webhookSecret)
      .update(payloadString)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'utf8');
    const hashBuf = Buffer.from(calculatedHash, 'utf8');

    if (sigBuf.length !== hashBuf.length || !crypto.timingSafeEqual(sigBuf, hashBuf)) {
      throw new AppError('Invalid Chapa webhook signature.', 401, null, 'INVALID_SIGNATURE');
    }

    const txRef = payload.tx_ref;
    if (!txRef) {
      throw new AppError('Missing tx_ref in webhook payload.', 400);
    }

    const eventId = payload.event_id || payload.id || null;

    // Deduplicate this event, not every event for the transaction. Providers may
    // send a pending event followed by a later successful event for one tx_ref.
    const existingEvent = await prisma.chapaWebhookEvent.findFirst({
      where: {
        txRef,
        ...(eventId ? { eventId } : { signature }),
        processed: true
      }
    });

    if (existingEvent) {
      return { status: 'already_processed', message: 'Webhook event already processed.' };
    }

    // 3. Find matching ChapaTransaction
    const chapaTx = await prisma.chapaTransaction.findUnique({
      where: { txRef }
    });

    if (!chapaTx) {
      await prisma.chapaWebhookEvent.create({
        data: {
          txRef,
          event: payload.event || 'payment.unknown',
          signature,
          payload,
          processed: false,
          error: 'Transaction reference not found in database.'
        }
      });
      return { status: 'ignored', message: 'Transaction reference not found.' };
    }

    // Never use webhook status/amount as proof: query Chapa's verification API
    // for every event and let that authoritative response set transaction state.
    try {
      const result = await this.verifyTestTransaction({ txRef, forceGatewayVerification: true });
      await prisma.chapaWebhookEvent.create({
        data: {
          eventId,
          txRef,
          event: payload.event || `payment.${payload.status || 'unknown'}`,
          signature,
          payload,
          processed: true,
          processedAt: new Date()
        }
      });
      return {
        status: result.expired
          ? 'expired'
          : result.cancelled
          ? 'cancelled'
          : result.failed
          ? 'failed'
          : result.pendingFinanceReview
          ? 'pending_finance_review'
          : result.pending
          ? 'pending'
          : 'verified',
        message: result.message
      };
    } catch (procErr) {
      await prisma.chapaWebhookEvent.create({
        data: {
          eventId,
          txRef,
          event: payload.event || `payment.${payload.status || 'unknown'}`,
          signature,
          payload,
          processed: false,
          error: procErr.message
        }
      });
      throw procErr;
    }
  }
}

module.exports = ChapaService;

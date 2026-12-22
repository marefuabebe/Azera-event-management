const { Prisma } = require('@prisma/client');
const config = require('../config/env');
const { AppError } = require('../utils/response');

const DEPOSIT_PAYMENT_TYPE = 'INITIAL_50_PERCENT';
const FINAL_BALANCE_PAYMENT_TYPE = 'FINAL_50_PERCENT';
const ACTIVE_PAYMENT_STATUSES = new Set(['SUBMITTED', 'UNDER_REVIEW', 'PENDING']);

const CONTRACT_STATUS_PRIORITY = {
  SIGNED: 100,
  SIGNED_VERIFIED: 95,
  AWAITING_VERIFICATION: 85,
  AWAITING_CUSTOMER_SIGNATURE: 80,
  PARTIALLY_SIGNED: 75,
  COMPANY_SIGNED: 70,
  SENT: 60,
  PREPARED: 50,
  DRAFT: 20,
  EXPIRED: 5,
  CANCELLED: 1,
  VOID: 1,
  VOIDED: 1,
  SUPERSEDED: 1
};

const normalizePaymentType = (paymentType = DEPOSIT_PAYMENT_TYPE) => {
  const normalized = String(paymentType).trim().toUpperCase();
  if (normalized === 'DEPOSIT') return DEPOSIT_PAYMENT_TYPE;
  if (normalized === 'FINAL_BALANCE') return FINAL_BALANCE_PAYMENT_TYPE;
  if ([DEPOSIT_PAYMENT_TYPE, FINAL_BALANCE_PAYMENT_TYPE].includes(normalized)) return normalized;
  throw new AppError(
    `Invalid payment installment '${paymentType}'. Allowed: DEPOSIT, FINAL_BALANCE.`,
    400,
    null,
    'INVALID_PAYMENT_INSTALLMENT'
  );
};

const toDecimal = (value) => new Prisma.Decimal(value == null ? 0 : value);
const toAmount = (value) => Number(value.toDecimalPlaces(2).toString());
const nonNegative = (value) => (value.lessThan(0) ? new Prisma.Decimal(0) : value);
const paymentTypeMatches = (payment, paymentType) =>
  normalizePaymentType(payment.paymentType) === paymentType;

function resolveRequestedInstallmentAmount(
  requestedAmount,
  outstandingAmount,
  { maximumAmount = null, requireFullAmount = false } = {}
) {
  const outstanding = toDecimal(outstandingAmount);
  let amount;

  try {
    amount = requestedAmount === undefined
      ? outstanding
      : new Prisma.Decimal(requestedAmount);
  } catch {
    throw new AppError('Payment amount must be a valid number.', 400, null, 'INVALID_PAYMENT_AMOUNT');
  }

  if (!outstanding.isFinite() || outstanding.lessThanOrEqualTo(0) ||
      !amount.isFinite() || amount.lessThanOrEqualTo(0) || amount.decimalPlaces() > 2) {
    throw new AppError(
      'Payment amount must be greater than zero and use at most two decimal places.',
      400,
      null,
      'INVALID_PAYMENT_AMOUNT'
    );
  }
  if (amount.greaterThan(outstanding)) {
    throw new AppError(
      'Payment amount cannot exceed the outstanding installment balance.',
      400,
      null,
      'PAYMENT_AMOUNT_EXCEEDS_DUE'
    );
  }
  if (maximumAmount !== null && maximumAmount !== undefined) {
    const maximum = toDecimal(maximumAmount);
    if (!maximum.isFinite() || maximum.lessThanOrEqualTo(0)) {
      throw new AppError(
        'The configured single-transaction limit is invalid.',
        500,
        null,
        'INVALID_PAYMENT_TRANSACTION_LIMIT'
      );
    }
    if (amount.greaterThan(maximum)) {
      throw new AppError(
        `Payment amount cannot exceed the current single-transaction limit of ${toAmount(maximum)} ETB.`,
        400,
        null,
        'PAYMENT_AMOUNT_EXCEEDS_TRANSACTION_LIMIT'
      );
    }
  }
  if (requireFullAmount && amount.lessThan(outstanding)) {
    throw new AppError(
      'The full outstanding deposit is within the current single-transaction limit and must be paid in one transaction.',
      400,
      null,
      'FULL_DEPOSIT_PAYMENT_REQUIRED'
    );
  }

  return amount;
}

function extractProviderTransactionLimitETB(message) {
  const match = String(message || '').match(
    /\b(?:must not exceed|cannot exceed|may not exceed)\s*(?:ETB\s*)?([\d,]+(?:\.\d{1,2})?)/i
  );
  if (!match) return null;

  const amount = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function getEffectiveChapaTransactionLimitETB({
  accountLimitETB = null,
  enabledMethodLimitsETB = {},
  providerReportedLimitETB = null
} = {}) {
  const accountLimits = [accountLimitETB, providerReportedLimitETB]
    .filter((limit) => limit !== null && limit !== undefined)
    .map(Number);
  const accountLimit = accountLimits.length ? Math.min(...accountLimits) : null;

  const methodLimits = Object.values(enabledMethodLimitsETB || {});
  const methodLimit = methodLimits.length === 0 || methodLimits.includes(null)
    ? null
    : Math.max(...methodLimits.map(Number));

  const knownLimits = [accountLimit, methodLimit].filter((limit) => limit !== null);
  return knownLimits.length ? Math.min(...knownLimits) : null;
}

function shouldEnableMultipleDepositPayments(outstandingDeposit, effectiveLimitETB) {
  if (effectiveLimitETB === null || effectiveLimitETB === undefined) return false;

  const outstanding = toDecimal(outstandingDeposit);
  const limit = toDecimal(effectiveLimitETB);
  if (!outstanding.isFinite() || !limit.isFinite() || limit.lessThanOrEqualTo(0)) {
    throw new AppError(
      'The deposit or configured single-transaction limit is invalid.',
      500,
      null,
      'INVALID_PAYMENT_TRANSACTION_LIMIT'
    );
  }
  return outstanding.greaterThan(limit);
}

function shouldIncludeSandboxPayments(booking) {
  if (config.nodeEnv === 'production') return false;
  if (config.nodeEnv === 'test') return Boolean(booking?.isTestBooking);
  return true;
}

function dedupeVerifiedPayments(payments = [], { includeTestPayments = false } = {}) {
  const seenIds = new Set();
  const seenGatewayIds = new Set();
  const seenTxRefs = new Set();
  const unique = [];

  for (const payment of payments) {
    if (!payment || payment.status !== 'VERIFIED') continue;
    if (!includeTestPayments && payment.environment === 'TEST') continue;

    if (payment.id && seenIds.has(payment.id)) continue;

    const gatewayId = payment.chapaTransactionId || payment.chapaTransaction?.id || null;
    if (gatewayId && seenGatewayIds.has(gatewayId)) continue;

    const rawRef =
      payment.externalReference ||
      payment.transactionReference ||
      payment.chapaTransaction?.txRef ||
      null;
    const normalizedRef = rawRef ? String(rawRef).trim().toUpperCase() : null;
    if (normalizedRef && seenTxRefs.has(normalizedRef)) continue;

    if (payment.id) seenIds.add(payment.id);
    if (gatewayId) seenGatewayIds.add(gatewayId);
    if (normalizedRef) seenTxRefs.add(normalizedRef);
    unique.push(payment);
  }

  return unique;
}

function selectBookingContract(contracts = []) {
  if (!Array.isArray(contracts) || contracts.length === 0) return null;
  const sorted = [...contracts].sort((left, right) => {
    const leftPriority = CONTRACT_STATUS_PRIORITY[String(left?.status || '').toUpperCase()] || 10;
    const rightPriority = CONTRACT_STATUS_PRIORITY[String(right?.status || '').toUpperCase()] || 10;
    if (rightPriority !== leftPriority) return rightPriority - leftPriority;

    const leftVersion = Number(left?.version || 0);
    const rightVersion = Number(right?.version || 0);
    if (rightVersion !== leftVersion) return rightVersion - leftVersion;

    return new Date(right?.createdAt || 0).getTime() - new Date(left?.createdAt || 0).getTime();
  });
  return sorted[0] || null;
}

const getPaymentEffectiveTimestamp = (payment, receipt = null) => {
  const candidate =
    payment?.verifiedAt ||
    receipt?.issuedAt ||
    payment?.receipt?.issuedAt ||
    payment?.paidAt ||
    payment?.paymentDate ||
    payment?.submittedAt ||
    payment?.createdAt ||
    0;
  const time = new Date(candidate).getTime();
  return Number.isFinite(time) ? time : 0;
};

function calculateInstallmentAmounts({ contract, payments = [], refunds = [], includeTestPayments = false }) {
  const contractTotal = toDecimal(contract?.totalAmount);
  const depositRequired = toDecimal(contract?.initialPaymentAmount);
  const verifiedPayments = dedupeVerifiedPayments(payments, { includeTestPayments });
  const verifiedPaymentIds = new Set(verifiedPayments.map((payment) => payment.id));
  const processedRefunds = refunds.filter(
    (refund) => refund.status === 'PROCESSED' && verifiedPaymentIds.has(refund.originalPaymentId)
  );
  const sumPayments = (items) =>
    items.reduce((sum, payment) => sum.plus(toDecimal(payment.amount)), new Prisma.Decimal(0));
  const totalRefunded = sumPayments(processedRefunds);
  const totalPaid = nonNegative(sumPayments(verifiedPayments).minus(totalRefunded));
  const depositPayments = verifiedPayments.filter((payment) =>
    paymentTypeMatches(payment, DEPOSIT_PAYMENT_TYPE)
  );
  const depositPaymentIds = new Set(depositPayments.map((payment) => payment.id));
  const depositRefunded = sumPayments(
    processedRefunds.filter((refund) => depositPaymentIds.has(refund.originalPaymentId))
  );
  const depositPaid = nonNegative(sumPayments(depositPayments).minus(depositRefunded));
  const finalPayments = verifiedPayments.filter((payment) =>
    paymentTypeMatches(payment, FINAL_BALANCE_PAYMENT_TYPE)
  );
  const finalPaymentIds = new Set(finalPayments.map((payment) => payment.id));
  const finalBalancePaid = nonNegative(
    sumPayments(finalPayments).minus(
      sumPayments(processedRefunds.filter((refund) => finalPaymentIds.has(refund.originalPaymentId)))
    )
  );
  const remainingBalance = nonNegative(contractTotal.minus(totalPaid));
  const depositRemaining = nonNegative(depositRequired.minus(depositPaid));
  const finalBalanceRequired = nonNegative(contractTotal.minus(depositRequired));

  return {
    contractTotal: toAmount(contractTotal),
    depositRequired: toAmount(depositRequired),
    depositPaid: toAmount(depositPaid),
    depositRemaining: toAmount(depositRemaining),
    finalBalanceRequired: toAmount(finalBalanceRequired),
    finalBalancePaid: toAmount(finalBalancePaid),
    totalPaid: toAmount(totalPaid),
    remainingBalance: toAmount(remainingBalance),
    overpayment: toAmount(nonNegative(totalPaid.minus(contractTotal)))
  };
}

function calculateHistoricalReceiptSnapshot({
  contract,
  payments = [],
  refunds = [],
  targetPayment,
  targetReceipt = null,
  includeTestPayments = false
}) {
  const contractTotal = toDecimal(contract?.totalAmount);
  const includeTargetSandbox =
    includeTestPayments || (targetPayment?.environment === 'TEST' && config.nodeEnv !== 'production');
  const verifiedPayments = dedupeVerifiedPayments(payments, {
    includeTestPayments: includeTargetSandbox
  });

  const sorted = [...verifiedPayments].sort((left, right) => {
    const leftReceipt = left.id === targetPayment?.id ? targetReceipt : left.receipt;
    const rightReceipt = right.id === targetPayment?.id ? targetReceipt : right.receipt;
    const leftTs = getPaymentEffectiveTimestamp(left, leftReceipt);
    const rightTs = getPaymentEffectiveTimestamp(right, rightReceipt);
    if (leftTs !== rightTs) return leftTs - rightTs;
    const leftCreated = new Date(left.createdAt || 0).getTime();
    const rightCreated = new Date(right.createdAt || 0).getTime();
    if (leftCreated !== rightCreated) return leftCreated - rightCreated;
    return String(left.id || '').localeCompare(String(right.id || ''));
  });

  const targetIndex = sorted.findIndex((item) => item.id === targetPayment?.id);
  const targetCutoff = getPaymentEffectiveTimestamp(targetPayment, targetReceipt);

  const paymentsBefore =
    targetIndex >= 0
      ? sorted.slice(0, targetIndex)
      : sorted.filter((item) => getPaymentEffectiveTimestamp(item) <= targetCutoff);
  const currentPaymentDecimal = toDecimal(
    targetIndex >= 0 ? sorted[targetIndex].amount : targetPayment?.amount
  );
  const includedPayments =
    targetIndex >= 0
      ? sorted.slice(0, targetIndex + 1)
      : [...paymentsBefore, ...(targetPayment ? [targetPayment] : [])];

  const sumItems = (items) =>
    items.reduce((sum, item) => sum.plus(toDecimal(item.amount)), new Prisma.Decimal(0));

  const previousIds = new Set(paymentsBefore.map((item) => item.id));
  const includedIds = new Set(includedPayments.map((item) => item.id));
  const isRefundAppliedByCutoff = (refund) => {
    if (refund?.status !== 'PROCESSED') return false;
    const refundTs = new Date(refund.processedAt || refund.createdAt || 0).getTime();
    return targetCutoff <= 0 || !Number.isFinite(refundTs) || refundTs <= targetCutoff;
  };

  const refundsBefore = refunds.filter(
    (refund) => previousIds.has(refund.originalPaymentId) && isRefundAppliedByCutoff(refund)
  );
  const refundsThroughTarget = refunds.filter(
    (refund) => includedIds.has(refund.originalPaymentId) && isRefundAppliedByCutoff(refund)
  );

  const previousPayments = nonNegative(sumItems(paymentsBefore).minus(sumItems(refundsBefore)));
  const totalReceived = nonNegative(
    sumItems(includedPayments).minus(sumItems(refundsThroughTarget))
  );
  const remainingBalance = contract?.totalAmount != null
    ? toAmount(nonNegative(contractTotal.minus(totalReceived)))
    : null;

  return {
    contractAmount: contract?.totalAmount != null ? toAmount(contractTotal) : null,
    previousPayments: toAmount(previousPayments),
    currentPayment: toAmount(currentPaymentDecimal),
    totalReceived: toAmount(totalReceived),
    remainingBalance
  };
}

function formatAzraReceiptNumber(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('AZRA-REC-')) return trimmed;
  if (/^TEST-REC(?=-|$)/i.test(trimmed)) return trimmed.replace(/^TEST-REC(?=-|$)/i, 'AZRA-REC');
  if (trimmed.startsWith('REC-')) return `AZRA-${trimmed}`;
  if (trimmed.startsWith('AZRA-')) return `AZRA-REC-${trimmed.slice(5)}`;
  return trimmed;
}

function getReceiptNumberLookupCandidates(value) {
  if (!value) return [];
  const trimmed = String(value).trim();
  if (!trimmed) return [];
  const candidates = new Set([trimmed]);
  const azraFormatted = formatAzraReceiptNumber(trimmed);
  if (azraFormatted) candidates.add(azraFormatted);
  if (trimmed.startsWith('AZRA-REC-')) {
    candidates.add(`REC-${trimmed.slice('AZRA-REC-'.length)}`);
    candidates.add(`TEST-REC-${trimmed.slice('AZRA-REC-'.length)}`);
  }
  return Array.from(candidates);
}

async function generateNextAzraReceiptNumber(tx, date = new Date()) {
  const year = new Date(date).getFullYear();
  if (typeof tx.receipt?.findMany !== 'function') {
    const count =
      typeof tx.receipt?.count === 'function'
        ? await tx.receipt.count()
        : 0;
    return `AZRA-REC-${year}-${String(count + 1).padStart(5, '0')}`;
  }

  const existing = await tx.receipt.findMany({
    select: { receiptNumber: true }
  }).catch(() => []);
  let maxSeq = 0;
  for (const row of existing || []) {
    const match = String(row?.receiptNumber || '').match(new RegExp(`(?:AZRA-|TEST-)?REC-${year}-(\\d+)$`));
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
    }
  }
  let nextSeq = maxSeq + 1;
  while (true) {
    const candidate = `AZRA-REC-${year}-${String(nextSeq).padStart(5, '0')}`;
    if (typeof tx.receipt?.findUnique !== 'function') {
      return candidate;
    }
    const conflict = await tx.receipt.findUnique({
      where: { receiptNumber: candidate },
      select: { id: true }
    }).catch(() => null);
    if (!conflict) return candidate;
    nextSeq += 1;
  }
}

function findActiveInstallmentAttempt(booking, paymentType) {
  const payments = booking?.payments || [];
  const transactions = booking?.chapaTransactions || [];
  const activePayments = payments
    .filter((payment) =>
      paymentTypeMatches(payment, paymentType) && ACTIVE_PAYMENT_STATUSES.has(payment.status)
    )
    .sort((left, right) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0));

  if (activePayments.length > 0) {
    const payment = activePayments[0];
    return {
      status: 'AWAITING_REVIEW',
      paymentId: payment.id,
      txRef: payment.chapaTransaction?.txRef || null
    };
  }

  const activeTransactions = transactions
    .filter((transaction) => {
      if (!paymentTypeMatches(transaction, paymentType)) return false;
      if (['PENDING', 'PROCESSING'].includes(transaction.status)) return true;
      if (transaction.status !== 'GATEWAY_VERIFIED') return false;

      const linkedPayment = transaction.payment ||
        payments.find((payment) => payment.id === transaction.paymentId);
      return !linkedPayment || ACTIVE_PAYMENT_STATUSES.has(linkedPayment.status);
    })
    .sort((left, right) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0));

  if (activeTransactions.length === 0) return null;

  const transaction = activeTransactions[0];
  return {
    status: transaction.status === 'GATEWAY_VERIFIED' ? 'AWAITING_REVIEW' : 'AWAITING_CONFIRMATION',
    paymentId: transaction.paymentId || transaction.payment?.id || null,
    txRef: transaction.txRef
  };
}

function isEventCompleted(booking) {
  return booking?.eventStatus === 'COMPLETED' || booking?.status === 'COMPLETED';
}

async function lockBookingForPayment(tx, bookingId) {
  const rows = await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${bookingId} FOR UPDATE`;
  if (!rows.length) {
    throw new AppError('Booking not found.', 404, null, 'BOOKING_NOT_FOUND');
  }
}

module.exports = {
  ACTIVE_PAYMENT_STATUSES,
  CONTRACT_STATUS_PRIORITY,
  DEPOSIT_PAYMENT_TYPE,
  FINAL_BALANCE_PAYMENT_TYPE,
  calculateHistoricalReceiptSnapshot,
  calculateInstallmentAmounts,
  dedupeVerifiedPayments,
  extractProviderTransactionLimitETB,
  findActiveInstallmentAttempt,
  formatAzraReceiptNumber,
  getEffectiveChapaTransactionLimitETB,
  generateNextAzraReceiptNumber,
  getReceiptNumberLookupCandidates,
  isEventCompleted,
  lockBookingForPayment,
  normalizePaymentType,
  resolveRequestedInstallmentAmount,
  selectBookingContract,
  shouldEnableMultipleDepositPayments,
  shouldIncludeSandboxPayments
};

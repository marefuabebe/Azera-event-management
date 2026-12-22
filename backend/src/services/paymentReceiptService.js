const PDFDocument = require('pdfkit');
const { prisma } = require('../config/prisma');
const config = require('../config/env');
const { formatEventCategory } = require('../utils/eventCategoryLabels');
const {
  calculateHistoricalReceiptSnapshot,
  DEPOSIT_PAYMENT_TYPE,
  FINAL_BALANCE_PAYMENT_TYPE,
  formatAzraReceiptNumber,
  normalizePaymentType,
  selectBookingContract,
  shouldIncludeSandboxPayments
} = require('./paymentInstallmentRules');

const PLACEHOLDER_COMPANY_FIELD_REGEX =
  /^(?:0092817462|118274619|0098451203|AA\/BOL\/2024\/0981|BL\/AA\/BOL\/2024\/4419|N\/A|NONE|NULL|-|\+251\s*11\s*661\s*2345)$/i;

const cleanVerifiedCompanyField = (value, { blockLegacyBrand = true } = {}) => {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (PLACEHOLDER_COMPANY_FIELD_REGEX.test(trimmed)) return null;
  if (blockLegacyBrand && /eventora|mickey\s*leland|azera\.com/i.test(trimmed)) return null;
  return trimmed;
};

const resolveReceiptCompanyIdentity = async () => {
  const [settings, template] = await Promise.all([
    prisma.companySettings?.findFirst
      ? prisma.companySettings.findFirst().catch(() => null)
      : Promise.resolve(null),
    prisma.masterContractTemplate?.findFirst
      ? prisma.masterContractTemplate.findFirst({
          where: { isActive: true },
          orderBy: { version: 'desc' }
        }).catch(() => null)
      : Promise.resolve(null)
  ]);

  const taxReg =
    settings?.businessHours && typeof settings.businessHours === 'object'
      ? settings.businessHours.taxRegistration || {}
      : {};

  const configuredName = cleanVerifiedCompanyField(settings?.companyName);
  const name =
    configuredName && /azra/i.test(configuredName)
      ? configuredName
      : 'AZRA Events & Celebrations';

  const legalName = cleanVerifiedCompanyField(taxReg.legalName || template?.companyLegalName);
  const address = cleanVerifiedCompanyField(
    settings?.officeAddress || settings?.address || template?.companyAddress
  );
  const phone = cleanVerifiedCompanyField(settings?.contactPhone || template?.companyPhone);
  const email = cleanVerifiedCompanyField(settings?.contactEmail || template?.companyEmail);

  const rawTin = cleanVerifiedCompanyField(taxReg.tinNumber || template?.companyTinNumber, {
    blockLegacyBrand: false
  });
  const rawVat = cleanVerifiedCompanyField(taxReg.vatNumber, {
    blockLegacyBrand: false
  });
  const rawReg = cleanVerifiedCompanyField(taxReg.registrationNumber || template?.companyRegistrationNo, {
    blockLegacyBrand: false
  });
  const isTaxRegistered = Boolean(taxReg.isTaxRegistered === true && (rawTin || rawVat));

  return {
    name,
    legalName: isTaxRegistered ? legalName : null,
    address,
    phone,
    email,
    tin: isTaxRegistered ? rawTin : null,
    vat: isTaxRegistered ? rawVat : null,
    registrationNumber: isTaxRegistered ? rawReg : null,
    isTaxRegistered
  };
};

const formatReceiptInstallment = (paymentType) => {
  try {
    const normalized = normalizePaymentType(paymentType);
    if (normalized === DEPOSIT_PAYMENT_TYPE) return 'Initial Deposit – 50%';
    if (normalized === FINAL_BALANCE_PAYMENT_TYPE) return 'Final Balance – 50%';
  } catch {
    // Fallback for legacy strings
  }
  return paymentType ? String(paymentType).replace(/_/g, ' ') : 'Not recorded';
};

const formatReceiptEventType = (eventType) => eventType ? formatEventCategory(eventType) : 'Not recorded';

const resolveReceiptEventType = (eventType, specialRequirements) => {
  const category = specialRequirements?.match(/(?:^|\n)\s*Category\s*:\s*([^\r\n]+)/i)?.[1]?.trim();
  return category || eventType;
};

const getReceiptBookedServices = (booking) => {
  const selectedContract = selectBookingContract(booking?.contracts || []);
  const contractServices = (selectedContract?.serviceSnapshots || []).map((s) => s.serviceTitle);
  const quotationServices = (booking?.quotations?.[0]?.lineItems || []).map((li) => li.serviceTitle);
  return [...new Set([
    booking?.package?.name,
    ...(booking?.items || []).map((item) => item.service?.name),
    ...(contractServices.length > 0 ? contractServices : quotationServices)
  ].filter(Boolean))];
};

const formatReceiptNumber = (receiptNumber) => formatAzraReceiptNumber(receiptNumber);

const buildReceiptPayload = ({
  receipt,
  payment,
  booking,
  companyIdentity,
  isFinanceViewer = true
}) => {
  const selectedContract = selectBookingContract(booking?.contracts || []);
  const snapshot = calculateHistoricalReceiptSnapshot({
    contract: selectedContract,
    payments: booking?.payments || [],
    refunds: booking?.refunds || [],
    targetPayment: payment,
    targetReceipt: receipt,
    includeTestPayments: shouldIncludeSandboxPayments(booking)
  });
  const verification = payment?.verification || null;
  const environment = receipt?.environment || payment?.environment || 'LIVE';

  return {
    receiptNumber: formatReceiptNumber(receipt.receiptNumber),
    customerName: booking?.customer?.fullName || 'Valued Client',
    customerPhone: booking?.customer?.phone || null,
    customerEmail: booking?.customer?.email || null,
    coordinatorName: booking?.assignedCoordinator?.fullName || '',
    coordinatorPhone: booking?.assignedCoordinator?.phone || '',
    coordinatorEmail: booking?.assignedCoordinator?.email || '',
    bookingId: booking?.id || receipt.bookingId,
    bookingReference: booking?.reference || 'N/A',
    bookingTitle: booking?.title || 'Event Booking',
    branchName: booking?.branch?.name || booking?.city || null,
    eventType: resolveReceiptEventType(booking?.eventType, booking?.specialRequirements),
    bookedServices: getReceiptBookedServices(booking),
    eventDate: booking?.preferredDate || null,
    contractReference: selectedContract?.id ? `CNT-v${selectedContract.version}` : 'N/A',
    amount: Number(receipt.amount),
    currency: receipt.currency || payment?.currency || 'ETB',
    contractAmount: snapshot.contractAmount,
    previousPayments: snapshot.previousPayments,
    currentPayment: snapshot.currentPayment || Number(receipt.amount),
    totalReceived: snapshot.totalReceived,
    remainingBalance: snapshot.remainingBalance,
    paymentMethod: payment?.paymentMethod || 'Not recorded',
    externalReference: payment?.externalReference || 'N/A',
    paymentType: payment?.paymentType || null,
    installmentLabel: formatReceiptInstallment(payment?.paymentType),
    paymentDate: payment?.paymentDate || verification?.verifiedAt || receipt.issuedAt,
    paymentStatus: payment?.status || 'VERIFIED',
    issuedAt: receipt.issuedAt,
    ...(isFinanceViewer && {
      environment,
      documentType:
        config.nodeEnv === 'test' && environment === 'TEST'
          ? 'PAYMENT_CONFIRMATION'
          : 'OFFICIAL_RECEIPT',
      verifiedAt: verification?.verifiedAt || receipt.issuedAt,
      verifiedBy: verification?.verifiedBy?.fullName || null,
      financeApproval: {
        status: verification ? (verification.isApproved ? 'APPROVED' : 'NOT APPROVED') : 'APPROVED',
        officerName: verification?.verifiedBy?.fullName || null,
        verifiedAt: verification?.verifiedAt || receipt.issuedAt,
        notes: verification?.notes || null
      }
    }),
    company: companyIdentity
  };
};

/**
 * Generates an official AZRA PDF payment receipt buffer from a verified payment & receipt.
 */
const buildPaymentReceiptPdfBuffer = async ({
  payment,
  receipt = payment?.receipt,
  companyIdentity = null,
  isFinanceViewer = false
}) => {
  const resolvedCompany = companyIdentity || await resolveReceiptCompanyIdentity();
  const booking = payment?.booking;
  const selectedContract = selectBookingContract(booking?.contracts || []);
  const snapshot = calculateHistoricalReceiptSnapshot({
    contract: selectedContract,
    payments: booking?.payments || [],
    refunds: booking?.refunds || [],
    targetPayment: payment,
    targetReceipt: receipt,
    includeTestPayments: shouldIncludeSandboxPayments(booking)
  });

  const receiptNumber = formatReceiptNumber(receipt.receiptNumber);
  const customerName = booking?.customer?.fullName || 'Valued Client';
  const contractReference = selectedContract?.version ? `CNT-v${selectedContract.version}` : 'N/A';
  const verifiedAt = payment.verification?.verifiedAt || receipt.issuedAt;
  const eventDate = booking?.preferredDate;
  const paymentDate = payment.paymentDate || verifiedAt;
  const installment = formatReceiptInstallment(payment.paymentType);
  const eventType = formatReceiptEventType(resolveReceiptEventType(
    booking?.eventType,
    booking?.specialRequirements
  ));
  const bookedServices = getReceiptBookedServices(booking);
  const formatDate = (date) => date ? new Date(date).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }) : 'Not recorded';
  const formatDateTime = (date) => date ? new Date(date).toLocaleString('en-US') : 'Not recorded';
  const formatETB = (val) => val == null
    ? 'Not available'
    : `ETB ${Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const pdfBufferPromise = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const line = (label, value) => {
    const y = doc.y;
    const valueText = String(value || 'Not recorded');
    doc.font('Helvetica').fontSize(9).fillColor('#64748B').text(label, 56, y, { width: 155 });
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#0F172A').text(valueText, 215, y, { width: 320 });
    doc.y = y + Math.max(19, doc.heightOfString(valueText, { width: 320 }) + 5);
  };

  doc.font('Helvetica-Bold').fontSize(20).fillColor('#122647').text('AZRA');
  doc.font('Helvetica').fontSize(9.5).fillColor('#475569').text(resolvedCompany.name || 'AZRA Events & Celebrations');
  if (resolvedCompany.address) doc.text(resolvedCompany.address);
  const contactParts = [
    resolvedCompany.phone ? `Tel: ${resolvedCompany.phone}` : null,
    resolvedCompany.email || null
  ].filter(Boolean);
  if (contactParts.length > 0) doc.text(contactParts.join('  |  '));
  doc.moveDown(1);
  doc.moveTo(48, doc.y).lineTo(547, doc.y).lineWidth(2).strokeColor('#122647').stroke();
  doc.moveDown(0.9);

  doc.font('Helvetica-Bold').fontSize(15).fillColor('#0F172A').text('AZRA PAYMENT RECEIPT');
  doc.font('Helvetica').fontSize(9).fillColor('#64748B')
    .text(`Receipt number: ${receiptNumber}`)
    .text(`Issue date: ${formatDate(receipt.issuedAt)}`);
  doc.moveDown(0.8);

  if (resolvedCompany.isTaxRegistered && (resolvedCompany.tin || resolvedCompany.vat)) {
    const taxBoxY = doc.y;
    doc.roundedRect(48, taxBoxY, 499, 34, 6).fill('#F8FAFC');
    const taxY = taxBoxY + 11;
    doc.font('Helvetica').fontSize(8.5).fillColor('#475569');
    if (resolvedCompany.tin) doc.text(`TIN: ${resolvedCompany.tin}`, 60, taxY);
    if (resolvedCompany.vat) doc.text(`VAT Reg No: ${resolvedCompany.vat}`, 330, taxY, { width: 205, align: 'right' });
    doc.y = taxBoxY + 46;
  }

  doc.font('Helvetica-Bold').fontSize(10).fillColor('#0F172A').text('CUSTOMER & BOOKING');
  doc.moveDown(0.4);
  line('Customer', customerName);
  line('Customer contact', booking?.customer?.phone || booking?.customer?.email || 'Not recorded');
  line('Booking reference', booking?.reference || 'N/A');
  if (booking?.branch?.name) line('Assigned branch', booking.branch.name);
  line('Event type', eventType);
  line('Booked package / services', bookedServices.join(', ') || 'Not recorded');
  line('Event date', formatDate(eventDate));
  line('Contract reference', contractReference);
  line('Coordinator', booking?.assignedCoordinator?.fullName || 'Not assigned');

  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#0F172A').text('INSTALLMENT & TRANSACTION DETAILS');
  doc.moveDown(0.4);
  line('Installment', installment);
  line('Payment date', formatDate(paymentDate));
  line('Payment method', payment.paymentMethod || 'Not recorded');
  line('Transaction reference', payment.externalReference || 'N/A');
  line('Payment status', isFinanceViewer ? 'Verified by Finance' : 'VERIFIED');

  doc.moveDown(0.5);
  const summaryBoxY = doc.y;
  doc.roundedRect(48, summaryBoxY, 499, 108, 6).fill('#F8FAFC');
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0F172A')
    .text('FINANCIAL STATEMENT AT RECEIPT ISSUANCE', 62, summaryBoxY + 11);

  const drawBalanceRow = (lbl, val, yOffset, highlightColor = '#0F172A') => {
    doc.font('Helvetica').fontSize(9).fillColor('#64748B').text(lbl, 62, summaryBoxY + yOffset);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(highlightColor)
      .text(val, 290, summaryBoxY + yOffset, { width: 245, align: 'right' });
  };
  drawBalanceRow('Contract amount', formatETB(snapshot.contractAmount), 30);
  drawBalanceRow('Previous payments', formatETB(snapshot.previousPayments), 46);
  drawBalanceRow('Current payment', formatETB(snapshot.currentPayment), 62, '#E11D48');
  drawBalanceRow('Total received', formatETB(snapshot.totalReceived), 78, '#047857');
  drawBalanceRow(
    'Remaining balance',
    formatETB(snapshot.remainingBalance),
    94,
    snapshot.remainingBalance === 0 ? '#047857' : '#B45309'
  );
  doc.y = summaryBoxY + 122;

  doc.moveTo(48, doc.y).lineTo(547, doc.y).lineWidth(0.75).strokeColor('#E2E8F0').stroke();
  doc.moveDown(0.6);
  if (isFinanceViewer) {
    line('Verified on', formatDateTime(verifiedAt));
    line('Finance officer', payment.verification?.verifiedBy?.fullName || 'Not recorded');
    line(
      'Finance approval',
      payment.verification
        ? (payment.verification.isApproved ? 'APPROVED' : 'NOT APPROVED')
        : 'Not recorded'
    );
    if (payment.verification?.notes) line('Approval details', payment.verification.notes);
  }
  doc.font('Helvetica').fontSize(8).fillColor('#64748B')
    .text(`Issued: ${formatDateTime(receipt.issuedAt)}`);
  doc.moveDown(0.3);
  doc.font('Helvetica').fontSize(8).fillColor('#64748B')
    .text('Computer-generated official receipt — AZRA Events & Celebrations');

  doc.end();
  const pdfBuffer = await pdfBufferPromise;
  return {
    pdfBuffer,
    fileName: `${receiptNumber}-AZRA-Payment-Receipt.pdf`,
    receiptNumber,
    snapshot
  };
};

module.exports = {
  cleanVerifiedCompanyField,
  resolveReceiptCompanyIdentity,
  formatReceiptInstallment,
  formatReceiptEventType,
  resolveReceiptEventType,
  getReceiptBookedServices,
  formatReceiptNumber,
  buildReceiptPayload,
  buildPaymentReceiptPdfBuffer
};

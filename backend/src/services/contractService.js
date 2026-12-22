const { prisma } = require('../config/prisma');
const { Prisma } = require('@prisma/client');
const { AppError } = require('../utils/response');
const BookingWorkflowService = require('./bookingWorkflowService');
const ContractPdfService = require('./contractPdfService');
const {
  ensureOriginalContractArtifacts,
  runPhysicalContractVerificationAnalysis,
  queuePhysicalContractVerificationAnalysis,
  getPreservedOriginalContractPdfBuffer
} = require('./contractVerificationOrchestrator');
const { readOriginalContractPdf } = require('./contractSnapshotService');
const {
  assertNotExternalDocumentUrl,
  isInternalContractDocumentUrl,
  detectAndValidateFileContent,
  storePrivateContractFile,
  readPrivateContractFile,
  computeSha256Hex
} = require('../utils/secureDocumentStorage');
const config = require('../config/env');
const { isAutomaticCompanySignatureEnabled } = config;
const CompanySignatureService = require('./companySignatureService');
const logger = require('../utils/logger');

const parseJsonSafe = (str) => {
  if (!str || typeof str !== 'string') return null;
  const trimmed = str.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
};

const formatContractReference = (contract) => {
  if (!contract) return 'CTR-UNKNOWN';
  const ver = contract.version || 1;
  if (contract.booking?.reference) {
    return `CTR-${contract.booking.reference}-v${ver}`;
  }
  return `CTR-${String(contract.id || '').slice(0, 8)}-v${ver}`;
};

const renderSignedScanImageAsA4Pdf = (imageBuffer) =>
  new Promise((resolve, reject) => {
    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument({ size: 'A4', margin: 0 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.image(imageBuffer, 0, 0, { fit: [595.28, 841.89], align: 'center', valign: 'center' });
    doc.end();
  });

/**
 * Eventora Dynamic Master Contract Generator Service
 * Enforces:
 * - Single master contract template covering any combination of services
 * - Generating contract exclusively from accepted quotation line items
 * - Server-side decimal reconciliation of 50-50 payment schedule
 * - Immutable service line snapshots protecting historical contracts
 * - One-time company asset authorization with customer wet-ink execution
 * - Bilateral formal amendments post-signing
 * - Complete audit logging for every status transition
 */
// shortcut: process-local only, add a database lease if signing runs across multiple backend instances.
const activeCompanyPdfGenerations = new Map();
const withActiveCompanyPdfGeneration = async (contractId, generate) => {
  const activeGeneration = activeCompanyPdfGenerations.get(contractId);
  if (activeGeneration) return activeGeneration;

  const generation = generate();
  activeCompanyPdfGenerations.set(contractId, generation);
  try {
    return await generation;
  } finally {
    if (activeCompanyPdfGenerations.get(contractId) === generation) {
      activeCompanyPdfGenerations.delete(contractId);
    }
  }
};

const assertAdminVersionedReissueEligible = async (contract, reason) => {
  const reasonText = String(reason || '').trim();
  if (reasonText.length < 10) {
    throw new AppError('Enter an Admin reissue reason with at least 10 characters.', 400, null, 'REISSUE_REASON_REQUIRED');
  }
  if (!contract) throw new AppError('Contract not found.', 404);
  if (!['PREPARED', 'AWAITING_AZRA_SIGNATURE'].includes(contract.status)) {
    throw new AppError('Only an unsigned, unsent prepared contract can be reissued.', 409, null, 'CONTRACT_NOT_REISSUABLE');
  }
  if (
    contract.sentAt ||
    contract.viewedAt ||
    contract.companySignedFileKey ||
    contract.companySignedDocId ||
    contract.companySignedSha256 ||
    contract.companySignAppliedMethod ||
    contract.companySignAppliedAt ||
    contract.companySignedAt ||
    contract.companySignedById ||
    contract.authorizedSignatureId ||
    contract.signedScanUrl ||
    contract.isFullyExecuted ||
    (contract.signatures || []).length > 0 ||
    (contract.amendments || []).length > 0 ||
    (contract.verificationReports || []).length > 0
  ) {
    throw new AppError(
      'This contract has already been sent, signed, verified, or amended; version reissue is not allowed.',
      409,
      null,
      'CONTRACT_ALREADY_IN_EXECUTION'
    );
  }
  if (
    contract.booking?.status !== 'CONTRACT_PENDING' ||
    contract.booking?.paymentPosition !== 'UNPAID' ||
    contract.quotation?.status !== 'ACCEPTED' ||
    Number(contract.quotation?.version) !== Number(contract.quotationVersion) ||
    !contract.originalPdfFileKey ||
    !contract.originalPdfSha256 ||
    !contract.immutableSnapshot ||
    Number(contract.originalPageCount || 0) < 1
  ) {
    throw new AppError(
      'Reissue requires an accepted current proposal, an unpaid pending booking, and a complete preserved original PDF.',
      409,
      null,
      'CONTRACT_REISSUE_PREREQUISITES_NOT_MET'
    );
  }

  const currentProposal = await prisma.quotation.findFirst({
    where: {
      bookingId: contract.bookingId,
      version: { gt: Number(contract.quotationVersion) },
      status: { not: 'SUPERSEDED' }
    },
    select: { id: true }
  });
  if (currentProposal) {
    throw new AppError('A newer proposal exists. Reissue from the current accepted proposal instead.', 409, null, 'PROPOSAL_SUPERSEDED');
  }

  const pageRecords = (contract.pageRecords || []).filter(
    (record) => Number(record.contractVersion) === Number(contract.version || 1)
  );
  if (pageRecords.length < Number(contract.originalPageCount)) {
    throw new AppError('The preserved PDF is missing page verification records; reissue was stopped.', 409, null, 'CONTRACT_PAGES_INCOMPLETE');
  }
  const originalPdf = await readOriginalContractPdf(contract.originalPdfFileKey);
  if (computeSha256Hex(originalPdf) !== contract.originalPdfSha256) {
    throw new AppError('The preserved original PDF failed its SHA-256 integrity check; reissue was stopped.', 409, null, 'ORIGINAL_PDF_INTEGRITY_FAILED');
  }
};

class ContractService {
  /**
   * Generate or prepare a contract from an accepted quotation.
   * @param {Object} params - { quotationId, templateId, actorId }
   */
  static async generateContractFromQuotation(arg) {
    const quotationId = typeof arg === 'string' ? arg : arg?.quotationId;
    const templateId = typeof arg === 'object' ? arg?.templateId : null;
    const actorId = typeof arg === 'object' ? arg?.actorId : null;
    const createdContract = await prisma.$transaction(async (tx) => {
      // 1. Fetch quotation with line items and booking
      const quote = await tx.quotation.findUnique({
        where: { id: quotationId },
        include: {
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          },
          lineItems: true
        }
      });

      if (!quote) {
        throw new AppError('Service Proposal not found.', 404);
      }

      // 2. Strict SRS condition: Service Proposal MUST be ACCEPTED (expired or superseded proposals cannot be used)
      if (quote.status === 'EXPIRED' || (quote.status === 'SENT' && quote.expiresAt && new Date(quote.expiresAt) < new Date())) {
        throw new AppError(
          'Cannot generate contract: This Service Proposal has expired. Expired proposals cannot be used to generate contracts.',
          400
        );
      }
      if (quote.status === 'SUPERSEDED') {
        throw new AppError(
          'Cannot generate contract: This Service Proposal version has been superseded by a newer revision.',
          400
        );
      }
      if (quote.status !== 'ACCEPTED') {
        throw new AppError(
          `Cannot generate contract: Service Proposal status is '${quote.status}'. Contract generation requires an 'ACCEPTED' Service Proposal.`,
          400
        );
      }

      if (tx.quotation?.findFirst) {
        const newerOrCurrentQuote = await tx.quotation.findFirst({
          where: {
            bookingId: quote.bookingId,
            version: { gt: quote.version },
            status: { not: 'SUPERSEDED' }
          },
          orderBy: { version: 'desc' }
        });
        if (newerOrCurrentQuote) {
          throw new AppError(
            `Cannot generate contract: Service Proposal v${quote.version} is not the current version (v${newerOrCurrentQuote.version} exists). Only an accepted, current proposal can generate a contract.`,
            400
          );
        }
      }

      if (!quote.lineItems || quote.lineItems.length === 0) {
        throw new AppError('Cannot generate contract from Service Proposal with no approved service line items.', 400);
      }

      BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(quote.booking, 'generate a contract');

      // 3. Check for existing contract for this quotation
      const existingContract = await tx.contract.findFirst({
        where: { bookingId: quote.bookingId, quotationId: quote.id },
        include: { serviceSnapshots: true, signatures: true, amendments: true }
      });

      if (existingContract) {
        // If contract is already SIGNED or fully executed, do NOT silently overwrite!
        if (existingContract.status === 'SIGNED' || existingContract.isFullyExecuted) {
          throw new AppError(
            'A signed, legally binding contract already exists for this Service Proposal. To alter agreed services, create a formal Contract Amendment.',
            409
          );
        }
        // If it was already generated in DRAFT/PREPARED/SENT/PENDING_SIGNATURES, return existing
        return existingContract;
      }

      // 4. Retrieve master contract template
      let template = null;
      if (templateId) {
        template = await tx.masterContractTemplate.findUnique({
          where: { id: templateId }
        });
        if (!template) {
          throw new AppError(`Master contract template '${templateId}' not found.`, 404);
        }
      } else {
        template = await tx.masterContractTemplate.findFirst({
          where: { isActive: true },
          orderBy: { version: 'desc' }
        });
      }

      const policyVersion = template ? template.policyVersion : 'v1.2';
      const companyDetails = template?.companyDetails || {};
      const standardClauses = template?.standardClauses || {};
      const cancellationPolicy = template?.cancellationPolicy || {};

      // 5. Server-side decimal calculation and reconciliation
      const subtotalDec = quote.lineItems.reduce(
        (sum, item) => sum.add(new Prisma.Decimal(item.lineTotal || 0)),
        new Prisma.Decimal(0)
      );
      const discountDec = new Prisma.Decimal(quote.discount || 0);
      const taxDec = new Prisma.Decimal(quote.taxAndFees || 0);
      const totalAmountDec = subtotalDec.sub(discountDec).add(taxDec);

      if (totalAmountDec.lessThanOrEqualTo(0)) {
        throw new AppError('Contract total amount must be greater than zero.', 400);
      }

      // Server-side 50-50 calculation with exact rounding reconciliation
      // e.g. 101 ETB -> initial = 50 ETB, final = 51 ETB (50 + 51 = 101)
      const totalNum = Number(totalAmountDec);
      const initialNum = Math.floor(totalNum * 0.5);
      const finalNum = totalNum - initialNum;

      const initialPaymentDec = new Prisma.Decimal(initialNum);
      const finalPaymentDec = new Prisma.Decimal(finalNum);

      // Determine version number for this booking
      const latestContract = await tx.contract.findFirst({
        where: { bookingId: quote.bookingId },
        orderBy: { version: 'desc' }
      });
      const nextVersion = latestContract ? latestContract.version + 1 : 1;

      // Format terms & conditions snapshot
      const termsSnapshot = JSON.stringify({
        masterTemplateTitle: template?.title || 'Azra Master Event Service Agreement',
        templateVersion: template?.version || 1,
        companyDetails,
        standardClauses,
        approvedServicesSummary: quote.lineItems.map((li) => ({
          title: li.serviceTitle,
          category: li.category,
          qty: li.quantity,
          price: Number(li.unitPrice),
          total: Number(li.lineTotal)
        }))
      });

      const cancellationPolicySnapshot = JSON.stringify(cancellationPolicy);

      const deadlineInfo = quote.booking?.preferredDate
        ? BookingWorkflowService.getContractSigningDeadlineEAT(quote.booking.preferredDate, quote.booking.eventType)
        : null;
      const initialDeadlineState = quote.booking?.preferredDate
        ? BookingWorkflowService.computeContractDeadlineState({
          status: 'PREPARED',
          signingDeadlineAt: deadlineInfo?.deadlineTimestamp || null,
          booking: quote.booking
        })
        : null;

      // 6. Create Master Contract record
      const contractCode = `CTR-${quote.booking?.reference || 'AGREEMENT'}-v${nextVersion}`;
      const contract = await tx.contract.create({
        data: {
          bookingId: quote.bookingId,
          quotationId: quote.id,
          templateId: template?.id || null,
          version: nextVersion,
          contractCode,
          status: 'PREPARED',
          signingDeadlineAt: deadlineInfo?.deadlineTimestamp || null,
          deadlineStatus: initialDeadlineState?.deadlineStatus || 'ON_TRACK',
          overdueMarkedAt: initialDeadlineState?.isOverdue ? new Date() : null,
          subtotal: subtotalDec,
          discount: discountDec,
          taxAndFees: taxDec,
          totalAmount: totalAmountDec,
          initialPaymentAmount: initialPaymentDec,
          finalPaymentAmount: finalPaymentDec,
          currency: 'ETB',
          quotationVersion: quote.version,
          policyVersion,
          termsAndConditions: termsSnapshot,
          cancellationPolicy: cancellationPolicySnapshot,
          disputeResolution: standardClauses.section16_dispute_resolution || null
        }
      });

      // 7. Create immutable service snapshots for each approved line item
      for (const item of quote.lineItems) {
        await tx.contractServiceSnapshot.create({
          data: {
            contractId: contract.id,
            serviceTitle: item.serviceTitle,
            category: item.category,
            description: item.description || null,
            deliverables: item.deliverables || item.notes || null,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineTotal: item.lineTotal,
            discount: item.discount || new Prisma.Decimal(0),
            specialConditions: item.specialConditions || null,
            exclusions: item.exclusions || null,
            serviceRef: item.serviceRef || null
          }
        });
      }
      // 8. Record audit log
      if (actorId) {
        await tx.contractAuditLog.create({
          data: {
            contractId: contract.id,
            previousStatus: null,
            newStatus: 'PREPARED',
            actorId,
            action: 'CONTRACT_GENERATED',
            notes: `Contract v${nextVersion} generated from accepted Service Proposal v${quote.version}. Company asset authorization and customer physical signing are enforced before dispatch. Deadline: ${deadlineInfo?.isWaived ? 'Waived (Funeral Support)' : deadlineInfo?.deadlineDayEAT || 'TBD'
              }. Total: ${totalAmountDec} ETB.`
          }
        });
      }

      // Notify immediately if contract signing deadline is TODAY (e.g., booking created exactly 7 days before event)
      if (initialDeadlineState?.isDueToday && tx.notification?.create) {
        if (quote.booking?.customerId) {
          await tx.notification.create({
            data: {
              recipientId: quote.booking.customerId,
              title: 'Contract Signing Due Today (7 Days to Event)',
              message: `Your event is 7 calendar days away. Customer physical signing and completed upload for "${quote.booking.title || quote.booking.reference}" are due today (${deadlineInfo?.deadlineDayEAT} EAT).`,
              type: 'CONTRACT_DEADLINE_DUE_TODAY',
              link: '/portal/contracts'
            }
          });
        }
        if (quote.booking?.assignedCoordinatorId) {
          await tx.notification.create({
            data: {
              recipientId: quote.booking.assignedCoordinatorId,
              title: 'Contract Signing Due Today (Same-Day 7-Day Window)',
              message: `Contract ${contractCode} was generated at the 7-day mark — company-signed dispatch and customer physical completion are due today (${deadlineInfo?.deadlineDayEAT}).`,
              type: 'CONTRACT_DEADLINE_DUE_TODAY',
              link: `/company/contracts?bookingId=${quote.bookingId}`
            }
          });
        }
      }

      // 9. Keep contract, booking, and payment statuses independent.
      // Only move booking from QUOTATION_ACCEPTED -> CONTRACT_PENDING (never auto-confirm or regress paid/confirmed bookings).
      if (quote.booking?.status === 'QUOTATION_ACCEPTED') {
        await tx.booking.update({
          where: { id: quote.bookingId },
          data: { status: 'CONTRACT_PENDING' }
        });
      }

      return await tx.contract.findUnique({
        where: { id: contract.id },
        include: {
          serviceSnapshots: true,
          signatures: true,
          template: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });
    });

    if (createdContract?.id) {
      if (arg?.autoSign === false || !isAutomaticCompanySignatureEnabled()) return createdContract;
      const autoSigned = await ContractService.applyAutomaticCompanySignatureIfEligible(createdContract.id, actorId);
      if (!autoSigned) return createdContract;
      return ContractService.attachPhysicalDocumentsToContracts(autoSigned);
    }
    return createdContract;
  }

  /**
   * Applies the current company signature-and-stamp pair when it is eligible for this environment.
   */
  static async applyAutomaticCompanySignatureIfEligible(contractId, actorId, options = {}) {
    return withActiveCompanyPdfGeneration(contractId, () =>
      ContractService._applyAutomaticCompanySignatureIfEligible(contractId, actorId, options)
    );
  }

  static async _applyAutomaticCompanySignatureIfEligible(contractId, actorId, options = {}) {
    if (!isAutomaticCompanySignatureEnabled()) return null;
    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        serviceSnapshots: true,
        signatures: true,
        pageRecords: { orderBy: { pageNumber: 'asc' } },
        amendments: { orderBy: { amendmentNumber: 'asc' } },
        verificationReports: { select: { id: true } },
        template: true,
        booking: {
          include: {
            customer: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                customerProfile: { select: { address: true, city: true } }
              }
            },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        },
        quotation: {
          include: {
            lineItems: true,
            createdBy: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        }
      }
    });
    if (!contract) return null;

    // PREPARED is used for new records; AWAITING_AZRA_SIGNATURE remains supported for legacy records.
    if (!['PREPARED', 'AWAITING_AZRA_SIGNATURE'].includes(contract.status)) return null;
    if (contract.companySignedFileKey || contract.companySignedDocId || contract.companySignedSha256) {
      throw new AppError(
        'A company-signed PDF already exists. Existing PDF was preserved.',
        409,
        null,
        'COMPANY_SIGNED_PDF_ALREADY_EXISTS'
      );
    }
    // Idempotency guard
    if (String(contract.companySignAppliedMethod || '').startsWith('AUTOMATIC_COMPANY_ASSETS_')) return null;
    const hasImmutableOriginal = Boolean(
      contract.originalPdfFileKey || contract.originalPdfSha256 || contract.immutableSnapshot
    );
    const isLegacyDevelopmentReissue = options.allowImmutableLegacyReissue === true;
    const isAdminVersionedReissue = options.allowAdminVersionedReissue === true;
    let reissueContext = null;

    if (hasImmutableOriginal && !isLegacyDevelopmentReissue && !isAdminVersionedReissue) {
      throw new AppError(
        'This prepared contract already has an immutable PDF. It cannot be replaced by automatic signing; preserve it and issue a new approved contract version.',
        409,
        null,
        'IMMUTABLE_UNSIGNED_CONTRACT_EXISTS'
      );
    }
    if (isAdminVersionedReissue) {
      await assertAdminVersionedReissueEligible(contract, options.reissueReason);
    }
    const sigMeta = options.activeSignature || await CompanySignatureService.getEligibleActiveSignature();
    if (!sigMeta) return null;
    if (isLegacyDevelopmentReissue) {
      if (!hasImmutableOriginal) {
        throw new AppError('A legacy reissue was requested, but this contract has no immutable original PDF.', 409);
      }
      if (options.confirmInternalTest !== true || options.suppressCustomerEmail !== true) {
        throw new AppError(
          'Development reissue requires explicit internal-test confirmation and email suppression.',
          400,
          null,
          'DEVELOPMENT_REISSUE_CONFIRMATION_REQUIRED'
        );
      }

      const actor = actorId
        ? await prisma.user.findUnique({ where: { id: actorId }, select: { id: true, role: true } })
        : null;
      if (actor?.role !== 'ADMIN_DIRECTOR') {
        throw new AppError('Only an ADMIN_DIRECTOR may reissue an immutable legacy contract.', 403);
      }

      const priorPageRecords = (contract.pageRecords || []).filter(
        (record) => Number(record.contractVersion) === Number(contract.version || 1)
      );
      const isEligibleLegacyContract =
        contract.status === 'AWAITING_AZRA_SIGNATURE' &&
        Number(contract.version || 1) === 1 &&
        !contract.sentAt &&
        !contract.companySignedFileKey &&
        !contract.companySignedSha256 &&
        !contract.companySignedDocId &&
        !contract.companySignAppliedMethod &&
        !contract.companySignAppliedAt &&
        !contract.authorizedSignatureId &&
        !contract.signedScanUrl &&
        !contract.companySignedAt &&
        !contract.companySignedById &&
        !contract.authorizedSignatureVersion &&
        !contract.isFullyExecuted &&
        (contract.signatures || []).length === 0 &&
        (contract.amendments || []).length === 0 &&
        (contract.verificationReports || []).length === 0 &&
        Boolean(contract.originalPdfFileKey && contract.originalPdfSha256 && contract.immutableSnapshot) &&
        Number(contract.originalPageCount || 0) > 0 &&
        priorPageRecords.length >= Number(contract.originalPageCount || 0) &&
        !(contract.pageRecords || []).some((record) => Number(record.contractVersion) > 1) &&
        contract.booking?.status === 'CONTRACT_PENDING' &&
        contract.booking?.paymentPosition === 'UNPAID' &&
        contract.quotation?.status === 'ACCEPTED' &&
        Number(contract.quotation?.version) === Number(contract.quotationVersion);

      if (!isEligibleLegacyContract) {
        throw new AppError(
          'This contract is not eligible for a development reissue. It must be an unsent, unsigned version-1 legacy contract with an accepted current quotation and an unconfirmed, unpaid booking.',
          409,
          null,
          'LEGACY_CONTRACT_REISSUE_NOT_ELIGIBLE'
        );
      }

      if (sigMeta.authorizationMode === 'PRODUCTION_AUTHORIZED') {
        throw new AppError(
          'This legacy reissue path is restricted to development-only assets and cannot establish production legal authorization.',
          403,
          null,
          'DEVELOPMENT_REISSUE_ONLY'
        );
      }

      const originalPdf = await readOriginalContractPdf(contract.originalPdfFileKey);
      if (computeSha256Hex(originalPdf) !== contract.originalPdfSha256) {
        throw new AppError(
          'The immutable version-1 contract PDF failed its SHA-256 integrity check; reissue was stopped.',
          409,
          null,
          'ORIGINAL_PDF_INTEGRITY_FAILED'
        );
      }

      const reissueVersion = Number(contract.version || 1) + 1;
      const contractCode = formatContractReference({
        ...contract,
        version: reissueVersion
      });
      reissueContext = {
        type: 'DEVELOPMENT_LEGACY',
        previousVersion: Number(contract.version || 1),
        previousContractCode: contract.contractCode || formatContractReference(contract),
        previousBookingIsTest: Boolean(contract.booking.isTestBooking),
        previousOriginalPdfFileKey: contract.originalPdfFileKey,
        previousOriginalPdfSha256: contract.originalPdfSha256,
        previousOriginalPageCount: contract.originalPageCount,
        previousSnapshotSha256: contract.immutableSnapshot?.snapshotSha256 || null,
        version: reissueVersion,
        contractCode,
        reason: String(options.reissueReason || 'Admin-confirmed internal development test').slice(0, 500)
      };
    }
    if (isAdminVersionedReissue) {
      const version = Number(contract.version || 1) + 1;
      reissueContext = {
        type: 'ADMIN_AUTHORIZED',
        previousVersion: Number(contract.version || 1),
        previousContractCode: contract.contractCode || formatContractReference(contract),
        previousOriginalPdfFileKey: contract.originalPdfFileKey,
        previousOriginalPdfSha256: contract.originalPdfSha256,
        previousOriginalPageCount: contract.originalPageCount,
        previousSnapshotSha256: contract.immutableSnapshot?.snapshotSha256 || null,
        version,
        contractCode: formatContractReference({ ...contract, version }),
        reason: String(options.reissueReason).trim().slice(0, 500)
      };
    }

    // Preserve 7-day rule: if OVERDUE without late-signing exception, require Executive Admin exception first
    const deadlineState = BookingWorkflowService.computeContractDeadlineState(contract, new Date());
    if (deadlineState?.requiresExceptionApproval) {
      return null;
    }

    const sigAppliedAt = new Date();
    const appliedMethod = sigMeta.authorizationMode === 'PRODUCTION_AUTHORIZED'
      ? 'AUTOMATIC_COMPANY_ASSETS_PRODUCTION'
      : 'AUTOMATIC_COMPANY_ASSETS_DEVELOPMENT';
    const signingMode = sigMeta.authorizationMode === 'PRODUCTION_AUTHORIZED' ? 'PRODUCTION' : 'DEVELOPMENT';
    const developmentTestSigning = config.nodeEnv !== 'production' && signingMode === 'DEVELOPMENT';

    // Generate the immutable QR-stamped PDF with both company assets embedded.
    // AND sync originalPdfFileKey + pageRecords so physical customer scans verify cleanly!
    let pdfBuffer;
    let artifactResult;
    try {
      const contractForPdf = {
        ...contract,
        ...(reissueContext
          ? {
              version: reissueContext.version,
              contractCode: reissueContext.contractCode,
              ...(isLegacyDevelopmentReissue
                ? { booking: { ...contract.booking, isTestBooking: true } }
                : {})
            }
          : {}),
        status: 'AWAITING_CUSTOMER_SIGNATURE',
        companySignerName: sigMeta.representativeName,
        companySignerTitle: sigMeta.representativeTitle,
        companySignedAt: sigAppliedAt,
        companySignAppliedMethod: appliedMethod,
        authorizedSignatureVersion: sigMeta.signatureVersion,
        companySigningMode: signingMode
      };
      artifactResult = await ensureOriginalContractArtifacts(
        contractForPdf,
        {
          companySignatureImageBuffer: sigMeta.buffer,
          companyStampImageBuffer: sigMeta.stampBuffer,
          companySignerName: sigMeta.representativeName,
          companySignerTitle: sigMeta.representativeTitle,
          companySignedAt: sigAppliedAt,
          companySigningMode: signingMode,
          ...(reissueContext ? { forceOriginalRegenerate: true, deferPersistence: true } : {})
        }
      );
      pdfBuffer = artifactResult?.pdfBuffer || (reissueContext
        ? null
        : await ContractPdfService.generateContractPdf(contractForPdf, {
        companySignatureImageBuffer: sigMeta.buffer,
        companyStampImageBuffer: sigMeta.stampBuffer,
        companySignerName: sigMeta.representativeName,
        companySignerTitle: sigMeta.representativeTitle,
        companySignedAt: sigAppliedAt,
        companySigningMode: signingMode
      }));
      if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
        throw new AppError('Contract reissue PDF generation did not return a valid PDF buffer.', 500);
      }
      if (reissueContext && computeSha256Hex(pdfBuffer) !== artifactResult.originalPdfSha256) {
        throw new AppError(
          'Version-2 company-signed PDF does not match the immutable original artifact hash.',
          500,
          null,
          'CONTRACT_REISSUE_HASH_MISMATCH'
        );
      }
    } catch (pdfErr) {
      console.error('[AutoSign] PDF generation failed:', pdfErr.message);
      throw pdfErr;
    }

    // Store company-signed PDF copy in private storage via object parameter signature
    let storedFile;
    try {
      storedFile = await storePrivateContractFile({
        contractId,
        buffer: pdfBuffer,
        declaredMime: 'application/pdf',
        originalName: `${reissueContext?.contractCode || contract.contractCode || formatContractReference(contract)}_azra_signed.pdf`
      });
    } catch (storeErr) {
      console.error('[AutoSign] Storage failed:', storeErr.message);
      throw storeErr;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (isLegacyDevelopmentReissue && reissueContext && contract.booking?.isTestBooking !== true) {
        await tx.booking.update({
          where: { id: contract.bookingId },
          data: { isTestBooking: true }
        });
        if (tx.auditLog?.create) {
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'BOOKING_MARKED_TEST_FOR_DEVELOPMENT_REISSUE',
              entity: 'Booking',
              entityId: contract.bookingId,
              priorState: {
                isTestBooking: reissueContext.previousBookingIsTest,
                status: contract.booking.status,
                paymentPosition: contract.booking.paymentPosition
              },
              newState: {
                isTestBooking: true,
                status: contract.booking.status,
                paymentPosition: contract.booking.paymentPosition
              },
              reason: reissueContext.reason
            }
          });
        }
      }

      if (reissueContext) {
        if (!tx.contractPageRecord?.upsert) {
          throw new AppError('Version-2 QR page records could not be persisted.', 500);
        }
        for (const pageRecord of artifactResult.pageRecords) {
          await tx.contractPageRecord.upsert({
            where: {
              contractId_contractVersion_pageNumber: {
                contractId: pageRecord.contractId,
                contractVersion: pageRecord.contractVersion,
                pageNumber: pageRecord.pageNumber
              }
            },
            update: {
              totalPages: pageRecord.totalPages,
              verificationTokenHash: pageRecord.verificationTokenHash,
              qrPayload: pageRecord.qrPayload,
              expectedTextSummary: pageRecord.expectedTextSummary,
              pageTextSha256: pageRecord.pageTextSha256
            },
            create: pageRecord
          });
        }
      }

      if (tx.documentMetadata?.create) {
        await tx.documentMetadata.create({
          data: {
            id: storedFile.documentId,
            name: storedFile.sanitizedName,
            fileKey: storedFile.fileKey,
            mimeType: storedFile.mimeType,
            sizeBytes: storedFile.sizeBytes,
            entity: 'ContractCompanySignedScan',
            entityId: contractId,
            isPublic: false,
            uploadedById: actorId || sigMeta.representativeId
          }
        });
      }

      if (tx.signatureRecord?.deleteMany && tx.signatureRecord?.create) {
        await tx.signatureRecord.deleteMany({
          where: { contractId, signerType: 'COMPANY_AUTHORIZED' }
        });
        await tx.signatureRecord.create({
          data: {
            contractId,
            signerId: sigMeta.representativeId,
            signerType: 'COMPANY_AUTHORIZED',
            signerName: sigMeta.representativeName,
            signedAt: sigAppliedAt,
            signatureEvidence: !developmentTestSigning
              ? `AZRA company signature and stamp assets v${sigMeta.signatureVersion} applied under authorization reference ${sigMeta.writtenAuthorizationRef}. PDF SHA-256: ${storedFile.sha256Hash}.`
              : `Development-only AZRA company signature and stamp assets v${sigMeta.signatureVersion} embedded for workflow testing; this record is not a production legal authorization. PDF SHA-256: ${storedFile.sha256Hash}.`,
            signingMethod: appliedMethod,
            documentUrl: `/api/contracts/${contractId}/company-signed-pdf`
          }
        });
      }

      const nextContract = await tx.contract.update({
        where: { id: contractId },
        data: {
          status: 'AWAITING_CUSTOMER_SIGNATURE',
          sentAt: contract.sentAt || sigAppliedAt,
          ...(reissueContext
            ? {
                version: reissueContext.version,
                contractCode: reissueContext.contractCode,
                originalPdfFileKey: artifactResult.originalPdfFileKey,
                originalPdfSha256: artifactResult.originalPdfSha256,
                originalPageCount: artifactResult.originalPageCount,
                immutableSnapshot: artifactResult.snapshot
              }
            : {}),
          companySignAppliedMethod: appliedMethod,
          companySignAppliedAt: sigAppliedAt,
          companySignAppliedById: actorId || sigMeta.representativeId,
          authorizedSignatureId: sigMeta.id,
          authorizedSignatureVersion: sigMeta.signatureVersion,
          authorizedSignatureSha256: sigMeta.sha256,
          authorizedStampSha256: sigMeta.stampSha256,
          companySigningMode: signingMode,
          companySignerName: sigMeta.representativeName,
          companySignedAt: sigAppliedAt,
          companySignedById: sigMeta.representativeId,
          companySignedDocId: storedFile.documentId,
          companySignedFileKey: storedFile.fileKey,
          companySignedSha256: storedFile.sha256Hash
        },
        include: {
          serviceSnapshots: true,
          signatures: true,
          template: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });

      if (tx.contractAuditLog?.create) {
        await tx.contractAuditLog.create({
          data: {
            contractId,
            previousStatus: contract.status,
            newStatus: 'AWAITING_CUSTOMER_SIGNATURE',
            actorId: actorId || sigMeta.representativeId,
            action: reissueContext
              ? (isAdminVersionedReissue ? 'ADMIN_CONTRACT_VERSION_REISSUED' : 'DEVELOPMENT_LEGACY_CONTRACT_REISSUED')
              : 'AUTOMATIC_COMPANY_ASSETS_APPLIED',
            notes: JSON.stringify({
              action: reissueContext
                ? (isAdminVersionedReissue ? 'ADMIN_CONTRACT_VERSION_REISSUED' : 'DEVELOPMENT_LEGACY_CONTRACT_REISSUED')
                : 'AUTOMATIC_COMPANY_SIGNATURE_APPLIED',
              authorizedSignatureId: sigMeta.id,
              representativeId: sigMeta.representativeId,
              representativeName: sigMeta.representativeName,
              representativeTitle: sigMeta.representativeTitle,
              authorizedSignatureVersion: sigMeta.signatureVersion,
              authorizedSignatureSha256: sigMeta.sha256,
              authorizedStampSha256: sigMeta.stampSha256,
              signingMode,
              ...(signingMode === 'PRODUCTION' ? { writtenAuthorizationRef: sigMeta.writtenAuthorizationRef } : {}),
              contractVersion: nextContract.version || 1,
              companySignedSha256: storedFile.sha256Hash,
              appliedAt: sigAppliedAt.toISOString(),
              ...(reissueContext
                ? {
                    reissueReason: reissueContext.reason,
                    customerEmailSuppressed: options.suppressCustomerEmail === true,
                    ...(isAdminVersionedReissue
                      ? {
                          preservedVersion: {
                            version: reissueContext.previousVersion,
                            contractCode: reissueContext.previousContractCode,
                            originalPdfFileKey: reissueContext.previousOriginalPdfFileKey,
                            originalPdfSha256: reissueContext.previousOriginalPdfSha256,
                            originalPageCount: reissueContext.previousOriginalPageCount,
                            snapshotSha256: reissueContext.previousSnapshotSha256
                          }
                        }
                      : {
                          preservedVersion1: {
                            contractCode: reissueContext.previousContractCode,
                            originalPdfFileKey: reissueContext.previousOriginalPdfFileKey,
                            originalPdfSha256: reissueContext.previousOriginalPdfSha256,
                            originalPageCount: reissueContext.previousOriginalPageCount,
                            snapshotSha256: reissueContext.previousSnapshotSha256
                          }
                        })
                  }
                : {})
            })
          }
        });
      }

      if (tx.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            actorId: actorId || sigMeta.representativeId,
            action: reissueContext
              ? (isAdminVersionedReissue ? 'ADMIN_CONTRACT_VERSION_REISSUED' : 'DEVELOPMENT_LEGACY_CONTRACT_REISSUED')
              : 'AUTOMATIC_COMPANY_ASSETS_APPLIED',
            entity: 'Contract',
            entityId: contractId,
            priorState: {
              status: contract.status,
              contractVersion: contract.version,
              contractCode: contract.contractCode,
              originalPdfFileKey: contract.originalPdfFileKey,
              originalPdfSha256: contract.originalPdfSha256
            },
            newState: {
              status: 'AWAITING_CUSTOMER_SIGNATURE',
              contractVersion: nextContract.version || 1,
              contractCode: nextContract.contractCode,
              originalPdfFileKey: nextContract.originalPdfFileKey,
              originalPdfSha256: nextContract.originalPdfSha256,
              authorizedSignatureId: sigMeta.id,
              authorizedSignatureVersion: sigMeta.signatureVersion,
              authorizedStampSha256: sigMeta.stampSha256,
              companySignerName: sigMeta.representativeName,
              companySignedSha256: storedFile.sha256Hash,
              signingMode,
              ...(reissueContext
                ? {
                    reissuedFromVersion: reissueContext.previousVersion,
                    ...(isLegacyDevelopmentReissue ? { bookingMarkedAsTest: true } : {}),
                    customerEmailSuppressed: options.suppressCustomerEmail === true,
                    reissueReason: reissueContext.reason,
                    preservedOriginalPdfSha256: reissueContext.previousOriginalPdfSha256
                  }
                : {})
            },
            reason: reissueContext
              ? isAdminVersionedReissue
                ? `Admin-authorized contract version ${reissueContext.version} issued from preserved version ${reissueContext.previousVersion}. Reason: ${reissueContext.reason}`
                : developmentTestSigning
                  ? `Development-only version ${reissueContext.version} issued from preserved version ${reissueContext.previousVersion}; internal test confirmed, customer email suppressed, and no booking/payment confirmation occurred. ${reissueContext.reason}`
                  : `Contract version ${reissueContext.version} issued from preserved version ${reissueContext.previousVersion}. ${reissueContext.reason}`
              : !developmentTestSigning
              ? `Authorized company signature and stamp v${sigMeta.signatureVersion} embedded; authorization reference: ${sigMeta.writtenAuthorizationRef}.`
              : `Development-only company signature and stamp v${sigMeta.signatureVersion} embedded for workflow testing; not a production legal authorization.`
          }
        });
      }

      if (nextContract.booking?.customer?.id && tx.notification?.create) {
        await tx.notification.create({
          data: {
            recipientId: nextContract.booking.customer.id,
            title: 'Your AZRA Contract Is Ready to Sign',
            message: reissueContext
              ? isAdminVersionedReissue
                ? `Contract version ${reissueContext.version} (${nextContract.contractCode || formatContractReference(nextContract)}) is ready for physical signing. Prior version ${reissueContext.previousVersion} remains preserved.`
                : developmentTestSigning
                  ? `Development-only contract ${nextContract.contractCode || formatContractReference(nextContract)} is available in your customer portal. Version ${reissueContext.previousVersion} remains preserved. No email was sent, and this is not a production legal authorization.`
                  : `Contract ${nextContract.contractCode || formatContractReference(nextContract)} is available in your customer portal. Version ${reissueContext.previousVersion} remains preserved.`
              : developmentTestSigning
              ? `Development test contract ${nextContract.contractCode || formatContractReference(nextContract)} has the configured company signature and stamp embedded. This is not a production legal authorization.`
              : `Your service agreement (${nextContract.contractCode || formatContractReference(nextContract)}) has the authorized AZRA signature and stamp embedded. Download, print, hand-sign, and upload your completed scan via /portal/contracts.`,
            type: 'CONTRACT_READY_FOR_SIGNING',
            link: '/portal/contracts'
          }
        });
      }
      const coordinatorId = nextContract.booking?.assignedCoordinator?.id;
      if (
        coordinatorId &&
        coordinatorId !== nextContract.booking?.customer?.id &&
        tx.notification?.create
      ) {
        await tx.notification.create({
          data: {
            recipientId: coordinatorId,
            title: 'Company-Signed Contract Sent to Customer',
            message: `Contract ${nextContract.contractCode || formatContractReference(nextContract)} is ready for customer hand-signing. The customer portal was updated and email delivery was attempted.`,
            type: 'CONTRACT_READY_FOR_SIGNING',
            link: `/company/contracts?selectedId=${nextContract.id}`
          }
        });
      }

      return nextContract;
    });

    const customer = updated.booking?.customer;
    if (customer?.email && options.suppressCustomerEmail !== true) {
      try {
        const EmailService = require('./emailNotificationService');
        await EmailService.sendContractReadyForSigning(updated, updated.booking, customer, {
          pdfBuffer,
          filename: `AZRA_Signed_${updated.contractCode || formatContractReference(updated)}.pdf`
        });
      } catch (emailErr) {
        console.error('[AutoSign] Email notification failed (non-fatal):', emailErr.message);
      }
    }

    return updated;
  }

  static async processPreparedContractsWithActiveCompanyAssets() {
    if (!isAutomaticCompanySignatureEnabled()) {
      return { scannedCount: 0, issuedCount: 0, failedContracts: [] };
    }

    const pendingContracts = await prisma.contract.findMany({
      where: {
        status: { in: ['PREPARED', 'AWAITING_AZRA_SIGNATURE'] },
        companySignedFileKey: null,
        companySignedDocId: null,
        companySignedSha256: null,
        companySignAppliedMethod: null,
        originalPdfFileKey: null,
        originalPdfSha256: null,
        immutableSnapshot: { equals: Prisma.DbNull },
        booking: {
          is: { status: { notIn: ['CANCELLED', 'EXPIRED', 'COMPLETED'] } }
        }
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 100
    });

    if (pendingContracts.length === 0) {
      return { scannedCount: 0, issuedCount: 0, failedContracts: [] };
    }

    const activeSignature = await CompanySignatureService.getEligibleActiveSignature();
    if (!activeSignature) {
      return { scannedCount: pendingContracts.length, issuedCount: 0, failedContracts: [] };
    }

    let issuedCount = 0;
    const failedContracts = [];
    for (const contract of pendingContracts) {
      try {
        const issued = await ContractService.applyAutomaticCompanySignatureIfEligible(
          contract.id,
          null,
          { activeSignature }
        );
        if (issued) issuedCount += 1;
      } catch (error) {
        failedContracts.push({ contractId: contract.id, message: error.message });
        logger.error('[ContractAutomation] Prepared contract could not be issued.', {
          contractId: contract.id,
          error: error.message
        });
      }
    }

    return { scannedCount: pendingContracts.length, issuedCount, failedContracts };
  }

  /**
   * Called after quotation acceptance; creates the contract and applies company assets when enabled.
   */
  static async handleQuotationAcceptedContract({ quotationId, actorId }) {
    return ContractService.generateContractFromQuotation({ quotationId, actorId });
  }

  /**
   * Manually applies the active company asset pair to a prepared or legacy contract.
   * Throws descriptive errors when prerequisites are missing.
   */
  static async applyAutomaticCompanySignatureStrict(contractId, actorId, options = {}) {
    const actor = actorId
      ? await prisma.user.findUnique({ where: { id: actorId }, select: { role: true, status: true } })
      : null;
    if (actor?.role !== 'ADMIN_DIRECTOR' || actor.status !== 'ACTIVE') {
      throw new AppError(
        'Only an active Admin Director may manually generate or retry a company-signed PDF.',
        403,
        null,
        'ADMIN_DIRECTOR_REQUIRED'
      );
    }

    return withActiveCompanyPdfGeneration(contractId, () =>
      ContractService.generateAutomaticCompanySignaturePdf(contractId, actorId, options)
    );
  }

  static async reissuePreparedContractVersion({ contractId, actorId, reason }) {
    const actor = actorId
      ? await prisma.user.findUnique({ where: { id: actorId }, select: { role: true, status: true } })
      : null;
    if (actor?.role !== 'ADMIN_DIRECTOR' || actor.status !== 'ACTIVE') {
      throw new AppError('Only an active Admin Director may reissue a contract version.', 403, null, 'ADMIN_DIRECTOR_REQUIRED');
    }

    return ContractService.applyAutomaticCompanySignatureStrict(contractId, actorId, {
      adminVersionedReissue: true,
      reissueReason: String(reason || '').trim()
    });
  }

  static async generateAutomaticCompanySignaturePdf(contractId, actorId, options = {}) {
    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: options.adminVersionedReissue
        ? {
            booking: true,
            quotation: true,
            signatures: true,
            amendments: true,
            verificationReports: true,
            pageRecords: { orderBy: { pageNumber: 'asc' } }
          }
        : { booking: true }
    });
    if (!contract) throw new AppError('Contract not found.', 404);
    if (contract.companySignedFileKey || contract.companySignedDocId || contract.companySignedSha256) {
      throw new AppError(
        'A company-signed PDF already exists. Existing PDF was preserved.',
        409,
        null,
        'COMPANY_SIGNED_PDF_ALREADY_EXISTS'
      );
    }

    if (!['PREPARED', 'AWAITING_AZRA_SIGNATURE'].includes(contract.status)) {
      throw new AppError(`Cannot auto-sign contract in status '${contract.status}'.`, 400);
    }
    if (
      !options.reissueImmutableLegacy &&
      !options.adminVersionedReissue &&
      (contract.originalPdfFileKey || contract.originalPdfSha256 || contract.immutableSnapshot)
    ) {
      throw new AppError(
        'This prepared contract already has an immutable PDF. It was preserved; create a fresh contract version before signing.',
        409,
        null,
        'IMMUTABLE_UNSIGNED_CONTRACT_EXISTS'
      );
    }
    if (options.adminVersionedReissue) {
      await assertAdminVersionedReissueEligible(contract, options.reissueReason);
    }

    if (!isAutomaticCompanySignatureEnabled()) {
      throw new AppError(
        'Automatic company asset signing is disabled or lacks production authorization.',
        400,
        null,
        'AUTO_SIGNATURE_DISABLED'
      );
    }

    const sigMeta = await CompanySignatureService.getEligibleActiveSignature();
    if (!sigMeta) {
      throw new AppError(
        'No eligible signature-and-stamp pair was found. Register the pair in Managing Director / Admin asset management and provide production authorization before production use.',
        400,
        null,
        'ACTIVE_COMPANY_ASSET_PAIR_REQUIRED'
      );
    }

    BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(contract.booking, 'auto-sign this contract');

    const deadlineState = BookingWorkflowService.computeContractDeadlineState(contract, new Date());
    if (deadlineState?.requiresExceptionApproval) {
      throw new AppError(
        `Contract missed its 7-day signing deadline (${deadlineState.deadlineDayEAT} EAT). Executive Administration must approve a late-signing exception first.`,
        400,
        null,
        'CONTRACT_SIGNING_OVERDUE_EXCEPTION_REQUIRED'
      );
    }

    if (options.suppressCustomerEmail === true && options.reissueImmutableLegacy !== true) {
      throw new AppError('Email suppression is only supported for the explicit development reissue path.', 400);
    }

    const updated = await ContractService._applyAutomaticCompanySignatureIfEligible(contractId, actorId, {
      activeSignature: sigMeta,
      allowImmutableLegacyReissue: options.reissueImmutableLegacy === true,
      allowAdminVersionedReissue: options.adminVersionedReissue === true,
      confirmInternalTest: options.confirmInternalTest === true,
      suppressCustomerEmail: options.suppressCustomerEmail === true,
      reissueReason: options.reissueReason
    });
    if (!updated) {
      throw new AppError('Could not apply automatic company signature to this contract.', 500);
    }
    return ContractService.attachPhysicalDocumentsToContracts(updated);
  }

  /**
   * Step 2 & 3 (AZRA-first): Authorized AZRA representative physically signs & stamps the generated PDF,
   * Coordinator/Admin uploads the company-signed scanned PDF into private storage, and optionally sends it to customer.
   */
  static async uploadCompanySignedContract({
    contractId,
    actorId,
    actorName = '',
    actorRole,
    file = null,
    documentUrl = null,
    companySignerName = '',
    companySignedAt = null,
    sendImmediately = false,
    notes = ''
  }) {
    if (!['COORDINATOR', 'ADMIN_DIRECTOR'].includes(actorRole)) {
      throw new AppError(
        'Unauthorized: Only an authorized Coordinator or Admin Director can upload company-signed contracts.',
        403
      );
    }

    if (documentUrl) {
      assertNotExternalDocumentUrl(documentUrl, 'Company-signed PDF');
    }

    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
      throw new AppError(
        'A valid company-signed scanned PDF file uploaded from your device is required.',
        400,
        null,
        'FILE_REQUIRED'
      );
    }

    const validatedFile = detectAndValidateFileContent(file.buffer, file.mimeType, file.originalName);
    if (validatedFile.typeKey !== 'pdf') {
      throw new AppError(
        'Upload the company-signed scanned contract strictly as a PDF file.',
        400,
        null,
        'COMPANY_SIGNED_PDF_REQUIRED'
      );
    }

    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        signatures: true,
        booking: {
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        }
      }
    });

    if (!contract) {
      throw new AppError('Contract not found.', 404);
    }

    if (['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'].includes(contract.status) || contract.isFullyExecuted) {
      throw new AppError(`Cannot upload company-signed PDF for contract in status '${contract.status}'.`, 400);
    }

    const uploadDeadlineState = BookingWorkflowService.computeContractDeadlineState(contract, new Date());
    if (uploadDeadlineState?.requiresExceptionApproval) {
      throw new AppError(
        `Contract missed its 7-day physical signing deadline (${uploadDeadlineState.deadlineDayEAT || '7 days before event'} EAT) and is marked OVERDUE. Only Executive Administration can approve a late-signing exception before AZRA signs or dispatches this contract.`,
        400,
        null,
        'CONTRACT_SIGNING_OVERDUE_EXCEPTION_REQUIRED'
      );
    }

    const resolvedSignerName = String(companySignerName || actorName || 'Authorized AZRA Representative').trim();
    if (!resolvedSignerName) {
      throw new AppError('Authorized AZRA signatory name is required.', 400);
    }

    const signedDate = companySignedAt ? new Date(companySignedAt) : new Date();
    const storedFile = await storePrivateContractFile({
      contractId: contract.id,
      buffer: file.buffer,
      declaredMime: file.mimeType || 'application/pdf',
      originalName: file.originalName || `AZRA_Signed_${formatContractReference(contract)}.pdf`
    });

    const contractReference = formatContractReference(contract);
    const now = new Date();
    const protectedCompanyPdfPath = `/api/contracts/${contract.id}/company-signed-pdf`;
    const nextStatus = sendImmediately ? 'AWAITING_CUSTOMER_SIGNATURE' : 'COMPANY_SIGNED';

    const outcome = await prisma.$transaction(async (tx) => {
      if (tx.documentMetadata?.create) {
        await tx.documentMetadata.create({
          data: {
            id: storedFile.documentId,
            name: storedFile.sanitizedName,
            fileKey: storedFile.fileKey,
            mimeType: 'application/pdf',
            sizeBytes: storedFile.sizeBytes,
            entity: 'ContractCompanySignedScan',
            entityId: contract.id,
            isPublic: false,
            uploadedById: actorId
          }
        });
      }

      if (tx.signatureRecord?.deleteMany && tx.signatureRecord?.create) {
        await tx.signatureRecord.deleteMany({
          where: { contractId: contract.id, signerType: 'COMPANY_AUTHORIZED' }
        });
        await tx.signatureRecord.create({
          data: {
            contractId: contract.id,
            signerId: actorId,
            signerType: 'COMPANY_AUTHORIZED',
            signerName: resolvedSignerName,
            signedAt: signedDate,
            signatureEvidence: `Authorized AZRA physical ink signature & stamp uploaded (${contractReference}). SHA-256: ${storedFile.sha256Hash}. Uploaded by ${actorName || resolvedSignerName} (${actorRole}).`,
            signingMethod: 'PHYSICAL_HANDWRITTEN',
            documentUrl: protectedCompanyPdfPath
          }
        });
      }

      const updatedContract = await tx.contract.update({
        where: { id: contract.id },
        data: {
          status: nextStatus,
          signingMethod: 'PHYSICAL_HANDWRITTEN',
          companySignedDocId: storedFile.documentId,
          companySignedFileKey: storedFile.fileKey,
          companySignedSha256: storedFile.sha256Hash,
          companySignedById: actorId,
          companySignerName: resolvedSignerName,
          companySignedAt: signedDate,
          ...(sendImmediately ? { sentAt: now } : {})
        },
        include: {
          signatures: true,
          serviceSnapshots: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });

      const auditPayload = {
        action: 'COMPANY_SIGNED_PDF_UPLOADED',
        documentId: storedFile.documentId,
        fileKey: storedFile.fileKey,
        fileName: storedFile.sanitizedName,
        sha256Hash: storedFile.sha256Hash,
        companySignerName: resolvedSignerName,
        companySignedAt: signedDate.toISOString(),
        sentToCustomer: Boolean(sendImmediately),
        notes: String(notes || '').trim() || 'Authorized AZRA representative wet-ink signature & stamp PDF stored privately.'
      };

      await tx.contractAuditLog.create({
        data: {
          contractId: contract.id,
          previousStatus: contract.status,
          newStatus: nextStatus,
          actorId,
          action: sendImmediately ? 'COMPANY_SIGNED_AND_SENT' : 'COMPANY_SIGNED_UPLOADED',
          notes: JSON.stringify(auditPayload)
        }
      });

      if (tx.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'CONTRACT_COMPANY_SIGNED_UPLOADED',
            entity: 'Contract',
            entityId: contract.id,
            priorState: { status: contract.status },
            newState: auditPayload,
            reason: `Uploaded AZRA-signed PDF (${storedFile.sha256Hash.slice(0, 12)}...)`
          }
        });
      }

      if (sendImmediately && contract.booking?.customerId && tx.notification?.create) {
        await tx.notification.create({
          data: {
            recipientId: contract.booking.customerId,
            title: 'AZRA-Signed Contract Ready for Your Signature',
            message: `AZRA has physically signed ${contractReference}. Download and print the company-signed PDF, sign in wet ink, and upload the completed copy.`,
            type: 'CONTRACT',
            link: '/portal/contracts'
          }
        });
      }

      return {
        contract: updatedContract,
        companySignedDocument: {
          id: storedFile.documentId,
          name: storedFile.sanitizedName,
          mimeType: 'application/pdf',
          sizeBytes: storedFile.sizeBytes,
          sha256Hash: storedFile.sha256Hash,
          signerName: resolvedSignerName,
          signedAt: signedDate.toISOString(),
          previewUrl: protectedCompanyPdfPath,
          downloadUrl: `${protectedCompanyPdfPath}?download=1`
        },
        fileHash: storedFile.sha256Hash,
        sentToCustomer: Boolean(sendImmediately)
      };
    });

    await ensureOriginalContractArtifacts(contract.id).catch(() => { });
    return outcome;
  }

  /**
   * Coordinator sends company-signed contract PDF to customer for handwritten signing
   */
  static async sendContract(contractId, actorId) {
    const sent = await prisma.$transaction(async (tx) => {
      const contract = await tx.contract.findUnique({
        where: { id: contractId },
        include: {
          signatures: true,
          booking: { select: { id: true, customerId: true, reference: true, eventType: true, preferredDate: true } }
        }
      });

      if (!contract) {
        throw new AppError('Contract not found.', 404);
      }

      const sendDeadlineState = BookingWorkflowService.computeContractDeadlineState(contract, new Date());
      if (sendDeadlineState?.requiresExceptionApproval) {
        throw new AppError(
          `Contract missed its 7-day physical signing deadline (${sendDeadlineState.deadlineDayEAT || '7 days before event'} EAT) and is marked OVERDUE. Only Executive Administration can approve a late-signing exception before issuing this contract to the customer.`,
          400,
          null,
          'CONTRACT_SIGNING_OVERDUE_EXCEPTION_REQUIRED'
        );
      }

      const hasCompanySignedPdf = Boolean(contract.companySignedFileKey || contract.companySignedDocId);
      const hasCompanySignature = Boolean(
        hasCompanySignedPdf || contract.signatures?.some((s) => s.signerType === 'COMPANY_AUTHORIZED')
      );

      if (!hasCompanySignature && ['AWAITING_AZRA_SIGNATURE', 'COMPANY_SIGNED', 'PREPARED', 'DRAFT', 'PENDING_SIGNATURES'].includes(contract.status)) {
        throw new AppError(
          'An authorized AZRA representative must physically sign and upload the company-signed PDF before sending this contract to the customer.',
          400,
          null,
          'AZRA_SIGNATURE_REQUIRED'
        );
      }

      const allowedSendStatuses = ['COMPANY_SIGNED', 'AWAITING_CUSTOMER_SIGNATURE', 'PREPARED', 'DRAFT', 'PENDING_SIGNATURES'];
      if (!allowedSendStatuses.includes(contract.status)) {
        throw new AppError(`Cannot send contract with current status '${contract.status}'.`, 400);
      }

      if (!hasCompanySignature) {
        throw new AppError(
          'An authorized AZRA representative must physically sign and upload the company-signed PDF before sending this contract to the customer.',
          400,
          null,
          'AZRA_SIGNATURE_REQUIRED'
        );
      }

      const updated = await tx.contract.update({
        where: { id: contractId },
        data: {
          status: 'AWAITING_CUSTOMER_SIGNATURE',
          sentAt: new Date()
        },
        include: {
          signatures: true,
          serviceSnapshots: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });

      await tx.contractAuditLog.create({
        data: {
          contractId,
          previousStatus: contract.status,
          newStatus: 'AWAITING_CUSTOMER_SIGNATURE',
          actorId,
          action: 'CONTRACT_SENT',
          notes: 'AZRA-signed contract PDF issued and sent to customer for handwritten signature.'
        }
      });

      if (contract.booking?.customerId && tx.notification?.create) {
        await tx.notification.create({
          data: {
            recipientId: contract.booking.customerId,
            title: 'AZRA-Signed Contract Ready for Your Signature',
            message: `AZRA has signed ${formatContractReference(contract)}. Download the company-signed PDF, print, hand-sign, and upload your completed scan.`,
            type: 'CONTRACT',
            link: '/portal/contracts'
          }
        });
      }

      return updated;
    });

    // Preserve write-once immutable original PDF, SHA-256, structured snapshot & page QR records
    await ensureOriginalContractArtifacts(sent.id).catch(() => { });
    return sent;
  }

  /**
   * Stamped when customer opens and views issued contract
   */
  static async markContractViewed(contractId, actorId) {
    return await prisma.$transaction(async (tx) => {
      const contract = await tx.contract.findUnique({
        where: { id: contractId }
      });

      if (!contract) return null;

      if (contract.status === 'SENT' || contract.status === 'AWAITING_CUSTOMER_SIGNATURE') {
        const nextStatus = contract.status === 'SENT' ? 'VIEWED' : contract.status;
        const shouldRecordFirstView = !contract.viewedAt;
        const updated = await tx.contract.update({
          where: { id: contractId },
          data: {
            status: nextStatus,
            viewedAt: contract.viewedAt || new Date()
          }
        });

        if (shouldRecordFirstView) {
          await tx.contractAuditLog.create({
            data: {
              contractId,
              previousStatus: contract.status,
              newStatus: nextStatus,
              actorId,
              action: 'CONTRACT_VIEWED',
              notes: 'AZRA-signed contract opened and inspected by customer.'
            }
          });
        }

        return updated;
      }

      return contract;
    });
  }

  /**
   * Enriches contract list or single contract with private DocumentMetadata & physical verification state.
   * Preserves existing historical records cleanly.
   */
  static async attachPhysicalDocumentsToContracts(contractsInput) {
    const isArray = Array.isArray(contractsInput);
    const list = isArray ? contractsInput : contractsInput ? [contractsInput] : [];
    if (list.length === 0) return isArray ? [] : null;

    const contractIds = list.map((c) => c.id).filter(Boolean);
    let docRows = [];
    if (contractIds.length > 0 && prisma.documentMetadata?.findMany) {
      docRows = await prisma.documentMetadata.findMany({
        where: {
          entity: { in: ['ContractPhysicalScan', 'ContractCompanySignedScan'] },
          entityId: { in: contractIds }
        },
        orderBy: { createdAt: 'desc' }
      });
    }

    let reportRows = [];
    if (contractIds.length > 0 && prisma.contractVerificationReport?.findMany) {
      reportRows = await prisma.contractVerificationReport.findMany({
        where: { contractId: { in: contractIds } },
        include: {
          uploadedBy: { select: { id: true, fullName: true, role: true } },
          processedBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } }
        },
        orderBy: { createdAt: 'desc' }
      });
    }

    const docsByContract = new Map();
    const companyDocsByContract = new Map();
    for (const d of docRows) {
      if (d.entity === 'ContractCompanySignedScan') {
        if (!companyDocsByContract.has(d.entityId)) companyDocsByContract.set(d.entityId, []);
        companyDocsByContract.get(d.entityId).push(d);
      } else {
        if (!docsByContract.has(d.entityId)) docsByContract.set(d.entityId, []);
        docsByContract.get(d.entityId).push(d);
      }
    }

    const reportsByContract = new Map();
    for (const r of reportRows) {
      if (!reportsByContract.has(r.contractId)) reportsByContract.set(r.contractId, []);
      reportsByContract.get(r.contractId).push(r);
    }

    const enriched = list.map((c) => {
      const audits = Array.isArray(c.auditLogs) ? c.auditLogs : [];
      const parsedUploadByDocId = new Map();
      const parsedCompanyByDocId = new Map();
      let latestUploadAudit = null;
      let latestReviewAudit = null;
      let latestCompanyAudit = null;

      for (const log of audits) {
        const parsed = parseJsonSafe(log.notes);
        if (log.action === 'PHYSICAL_SCAN_UPLOADED' && parsed) {
          if (!latestUploadAudit) latestUploadAudit = { ...parsed, createdAt: log.createdAt, actor: log.actor };
          if (parsed.documentId && !parsedUploadByDocId.has(parsed.documentId)) {
            parsedUploadByDocId.set(parsed.documentId, { ...parsed, createdAt: log.createdAt, actor: log.actor });
          }
        }
        if ((log.action === 'COMPANY_SIGNED_UPLOADED' || log.action === 'COMPANY_SIGNED_AND_SENT') && parsed) {
          if (!latestCompanyAudit) latestCompanyAudit = { ...parsed, createdAt: log.createdAt, actor: log.actor };
          if (parsed.documentId && !parsedCompanyByDocId.has(parsed.documentId)) {
            parsedCompanyByDocId.set(parsed.documentId, { ...parsed, createdAt: log.createdAt, actor: log.actor });
          }
        }
        if (
          (log.action === 'PHYSICAL_CONTRACT_VERIFIED_AND_SIGNED' ||
            log.action === 'PHYSICAL_VERIFICATION_REJECTED') &&
          parsed &&
          !latestReviewAudit
        ) {
          const isApprovedReview = log.action === 'PHYSICAL_CONTRACT_VERIFIED_AND_SIGNED';
          latestReviewAudit = {
            ...parsed,
            decision: isApprovedReview ? 'APPROVED' : 'REJECTED',
            verificationStatus: isApprovedReview ? 'SIGNED_VERIFIED' : 'REJECTED',
            action: log.action,
            createdAt: log.createdAt,
            actor: log.actor
          };
        }
      }

      const rawDocs = docsByContract.get(c.id) || [];
      const physicalDocuments = rawDocs.map((doc) => {
        const meta = parsedUploadByDocId.get(doc.id) || {};
        return {
          id: doc.id,
          name: doc.name,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          isPublic: Boolean(doc.isPublic),
          uploadedById: doc.uploadedById,
          uploaderName: meta.uploaderName || meta.actor?.fullName || null,
          uploaderRole: meta.uploaderRole || meta.actor?.role || null,
          createdAt: doc.createdAt,
          sha256Hash: meta.sha256Hash || null,
          contractReference: meta.contractReference || formatContractReference(c),
          contractVersion: meta.contractVersion || c.version || 1,
          signingLocation: meta.signingLocation || 'REMOTE_PRINT_UPLOAD',
          customerSignerName: meta.customerSignerName || null,
          malwareScan: meta.malwareScan || null,
          previewUrl: `/api/contracts/${c.id}/documents/${doc.id}`,
          downloadUrl: `/api/contracts/${c.id}/documents/${doc.id}?download=1`
        };
      });

      const rawCompanyDocs = companyDocsByContract.get(c.id) || [];
      const companySignedDocuments = rawCompanyDocs.map((doc) => {
        const meta = parsedCompanyByDocId.get(doc.id) || latestCompanyAudit || {};
        return {
          id: doc.id,
          name: doc.name,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          isPublic: Boolean(doc.isPublic),
          uploadedById: doc.uploadedById,
          uploaderName: meta.actor?.fullName || c.companySignerName || null,
          signerName: meta.companySignerName || c.companySignerName || null,
          signedAt: meta.companySignedAt || c.companySignedAt || doc.createdAt,
          createdAt: doc.createdAt,
          sha256Hash: meta.sha256Hash || c.companySignedSha256 || null,
          previewUrl: `/api/contracts/${c.id}/company-signed-pdf`,
          downloadUrl: `/api/contracts/${c.id}/company-signed-pdf?download=1`
        };
      });

      const latestPhysicalDocument = physicalDocuments[0] || null;
      const companySignedDocument =
        companySignedDocuments[0] ||
        (c.companySignedFileKey
          ? {
            id: c.companySignedDocId || c.id,
            name: `AZRA_Signed_${formatContractReference(c)}.pdf`,
            mimeType: 'application/pdf',
            sha256Hash: c.companySignedSha256 || null,
            signerName: c.companySignerName || null,
            signedAt: c.companySignedAt || null,
            uploadedById: c.companySignedById || null,
            previewUrl: `/api/contracts/${c.id}/company-signed-pdf`,
            downloadUrl: `/api/contracts/${c.id}/company-signed-pdf?download=1`
          }
          : null);

      let physicalVerificationState = 'NONE';
      let latestVerificationReview = latestReviewAudit;
      if (c.status === 'SIGNED' || c.status === 'SIGNED_VERIFIED' || c.isFullyExecuted) {
        physicalVerificationState = 'SIGNED_VERIFIED';
      } else if (latestReviewAudit && latestUploadAudit) {
        const revTime = new Date(latestReviewAudit.createdAt || 0).getTime();
        const upTime = new Date(latestUploadAudit.createdAt || 0).getTime();
        if (revTime < upTime) {
          latestVerificationReview = null;
          physicalVerificationState = 'PENDING_REVIEW';
        } else if (latestReviewAudit.decision === 'REJECTED') {
          physicalVerificationState = latestReviewAudit.requireOriginalInspection
            ? 'REJECTED_REQUIRES_ORIGINAL'
            : 'REJECTED_REQUIRES_RESCAN';
        } else {
          physicalVerificationState = 'PENDING_REVIEW';
        }
      } else if (latestPhysicalDocument || c.signedScanUrl || c.status === 'AWAITING_VERIFICATION') {
        physicalVerificationState = 'PENDING_REVIEW';
      }

      const verificationStatus =
        c.status === 'SIGNED' || c.status === 'SIGNED_VERIFIED' || c.isFullyExecuted
          ? 'SIGNED_VERIFIED'
          : physicalVerificationState === 'REJECTED_REQUIRES_ORIGINAL' ||
            physicalVerificationState === 'REJECTED_REQUIRES_RESCAN'
          ? 'REJECTED'
          : physicalVerificationState === 'PENDING_REVIEW'
          ? 'AWAITING_VERIFICATION'
          : c.status;

      const verificationReports = reportsByContract.get(c.id) || [];
      const latestVerificationReport = latestPhysicalDocument
        ? verificationReports.find((report) => report.documentId === latestPhysicalDocument.id) || null
        : verificationReports[0] || null;
      const deadlineMeta = BookingWorkflowService.computeContractDeadlineState({
        ...c,
        physicalDocuments,
        latestPhysicalDocument
      });

      return {
        ...c,
        contractReference: formatContractReference(c),
        contractCode: c.contractCode || formatContractReference(c),
        originalPdfUrl: `/api/contracts/${c.id}/original-pdf`,
        companySignedPdfUrl: companySignedDocument ? `/api/contracts/${c.id}/company-signed-pdf` : null,
        companySignedDocument,
        physicalDocuments,
        latestPhysicalDocument,
        latestVerificationReview,
        verificationReports,
        latestVerificationReport,
        physicalVerificationState,
        verificationStatus,
        deadlineMeta
      };
    });

    return isArray ? enriched : enriched[0];
  }

  /**
   * Retrieves the protected company-signed PDF (AZRA-first pre-signed copy) with strict RBAC and customer dispatch gating.
   */
  static async getCompanySignedPdfBuffer(contractId, requestingUser) {
    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        booking: { select: { id: true, customerId: true, reference: true } }
      }
    });

    if (!contract) {
      throw new AppError('Contract not found.', 404);
    }

    if (requestingUser?.role === 'CUSTOMER') {
      if (contract.booking.customerId !== requestingUser.id) {
        throw new AppError('Access denied: You do not have permission to access this contract PDF.', 403);
      }
      const customerVisibleStatuses = [
        'AWAITING_CUSTOMER_SIGNATURE',
        'AWAITING_VERIFICATION',
        'SENT',
        'VIEWED',
        'PARTIALLY_SIGNED',
        'PENDING_SIGNATURES',
        'SIGNED'
      ];
      if (!contract.sentAt && !customerVisibleStatuses.includes(contract.status)) {
        throw new AppError(
          'This contract is currently awaiting AZRA representative signature and coordinator dispatch.',
          403,
          null,
          'CONTRACT_NOT_YET_SENT'
        );
      }
    }

    let docMeta = null;
    if (prisma.documentMetadata?.findFirst) {
      docMeta = await prisma.documentMetadata.findFirst({
        where: {
          entity: 'ContractCompanySignedScan',
          entityId: contract.id,
          isPublic: false
        },
        orderBy: { createdAt: 'desc' }
      });
    }

    const fileKey = contract.companySignedFileKey || docMeta?.fileKey;
    if (!fileKey) {
      throw new AppError('Company-signed contract PDF has not been uploaded yet.', 404, null, 'COMPANY_SIGNED_PDF_MISSING');
    }

    const buffer = await readPrivateContractFile(fileKey);
    const sha256Hash = computeSha256Hex(buffer);

    return {
      contract,
      docMeta,
      buffer,
      sha256Hash,
      filename: docMeta?.name || `AZRA_Signed_${formatContractReference(contract)}.pdf`
    };
  }

  /**
   * Retrieves a private uploaded physical contract document after enforcing strict RBAC and contract ownership.
   */
  static async getProtectedPhysicalDocument(contractId, docId, requestingUser) {
    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        booking: { select: { id: true, customerId: true, reference: true } }
      }
    });

    if (!contract) {
      throw new AppError('Contract not found.', 404);
    }

    if (requestingUser?.role === 'CUSTOMER' && contract.booking?.customerId !== requestingUser.id) {
      throw new AppError('Access denied: You do not have permission to access this contract document.', 403);
    }

    const docMeta = await prisma.documentMetadata.findUnique({
      where: { id: docId }
    });

    if (
      !docMeta ||
      docMeta.entity !== 'ContractPhysicalScan' ||
      docMeta.entityId !== contract.id ||
      docMeta.isPublic
    ) {
      throw new AppError('Protected contract document not found for this agreement.', 404);
    }

    const buffer = await readPrivateContractFile(docMeta.fileKey);
    const sha256Hash = computeSha256Hex(buffer);

    return {
      contract,
      docMeta,
      buffer,
      sha256Hash
    };
  }

  /**
   * Upload signed physical contract scan document directly from device into private storage.
   * Rejects external URLs, validates magic bytes + malware scan, computes SHA-256 hash,
   * records uploader/timestamp/contractRef/version, and NEVER auto-marks SIGNED.
   */
  static async uploadPhysicalContractScan({
    contractId,
    uploaderId,
    uploaderName = '',
    uploaderRole,
    file = null,
    documentUrl = null,
    signingLocation = 'REMOTE_PRINT_UPLOAD', // 'OFFICE_IN_PERSON' | 'REMOTE_PRINT_UPLOAD'
    customerSignerName = '',
    customerSignedAt = null,
    notes = '',
    deferVerification = false
  }) {
    // Strictly reject arbitrary external document URLs
    if (documentUrl) {
      assertNotExternalDocumentUrl(documentUrl, 'Signed document upload');
      if (!file) {
        throw new AppError(
          'External document URLs or manual file links are prohibited. Upload the signed PDF, JPG, or PNG file directly from your device.',
          400,
          null,
          'EXTERNAL_DOCUMENT_URL_REJECTED'
        );
      }
    }

    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
      throw new AppError(
        'A valid signed PDF, JPG, or PNG file uploaded from your device is required.',
        400,
        null,
        'FILE_REQUIRED'
      );
    }

    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        booking: {
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true } }
          }
        },
        quotation: { select: { createdById: true } }
      }
    });

    if (!contract) {
      throw new AppError('Contract not found.', 404);
    }

    if (['VOIDED', 'CANCELLED', 'REJECTED'].includes(contract.status)) {
      throw new AppError(`Cannot upload signed scan: Contract is in status '${contract.status}'.`, 400);
    }

    if (
      uploaderRole === 'CUSTOMER' &&
      ['DRAFT', 'PREPARED', 'AWAITING_AZRA_SIGNATURE', 'COMPANY_SIGNED'].includes(contract.status)
    ) {
      throw new AppError(
        'Please wait until AZRA physically signs the contract and sends the company-signed PDF to you before uploading your completed scan.',
        400,
        null,
        'CONTRACT_NOT_ISSUED_TO_CUSTOMER'
      );
    }

    if (contract.status === 'SIGNED' && contract.isFullyExecuted) {
      throw new AppError(
        'This contract is already verified and fully executed. Upload amendment scans via the Contract Amendment workflow.',
        400
      );
    }

    // Validate extension, actual binary magic bytes, file size, malware scan, compute SHA-256 & persist privately
    const storedFile = await storePrivateContractFile({
      contractId: contract.id,
      buffer: file.buffer,
      declaredMime: file.mimeType,
      originalName: file.originalName
    });

    const contractReference = formatContractReference(contract);
    const uploadedAtIso = new Date().toISOString();
    const protectedDocumentPath = `/api/contracts/${contract.id}/documents/${storedFile.documentId}`;

    const uploadOutcome = await prisma.$transaction(async (tx) => {
      if (tx.documentMetadata?.create) {
        await tx.documentMetadata.create({
          data: {
            id: storedFile.documentId,
            name: storedFile.sanitizedName,
            fileKey: storedFile.fileKey,
            mimeType: storedFile.mimeType,
            sizeBytes: storedFile.sizeBytes,
            entity: 'ContractPhysicalScan',
            entityId: contract.id,
            isPublic: false,
            uploadedById: uploaderId
          }
        });
      }

      const resolvedSignerName =
        customerSignerName?.trim() || contract.booking?.customer?.fullName || uploaderName || 'Customer Signatory';

      const auditPayload = {
        action: 'PHYSICAL_CONTRACT_SCAN_UPLOADED',
        documentId: storedFile.documentId,
        protectedDocumentPath,
        fileKey: storedFile.fileKey,
        fileName: storedFile.sanitizedName,
        mimeType: storedFile.mimeType,
        sizeBytes: storedFile.sizeBytes,
        sha256Hash: storedFile.sha256Hash,
        contractReference,
        contractVersion: contract.version || 1,
        uploaderId,
        uploaderName: uploaderName || resolvedSignerName,
        uploaderRole,
        uploadedAt: uploadedAtIso,
        signingLocation,
        customerSignerName: resolvedSignerName,
        customerSignedAt: customerSignedAt ? new Date(customerSignedAt).toISOString() : uploadedAtIso,
        malwareScan: storedFile.malwareScan,
        verificationStatus: 'PENDING_EMPLOYEE_VERIFICATION',
        notes: notes?.trim() || 'Physical signed contract uploaded securely to private storage for authorized verification.'
      };

      // Never automatically mark an uploaded document as SIGNED
      const newStatus = [
        'AWAITING_AZRA_SIGNATURE',
        'COMPANY_SIGNED',
        'AWAITING_CUSTOMER_SIGNATURE',
        'AWAITING_VERIFICATION',
        'SENT',
        'VIEWED',
        'PARTIALLY_SIGNED',
        'PREPARED',
        'DRAFT'
      ].includes(contract.status)
        ? 'AWAITING_VERIFICATION'
        : contract.status;

      const scanDeadlineState = BookingWorkflowService.computeContractDeadlineState(
        {
          ...contract,
          status: newStatus,
          completedScanUploadedAt: uploadedAtIso,
          latestPhysicalDocument: { createdAt: uploadedAtIso }
        },
        new Date(uploadedAtIso)
      );
      const nextDeadlineStatus = scanDeadlineState?.deadlineStatus || contract.deadlineStatus || 'ON_TRACK';
      const nextOverdueMarkedAt =
        nextDeadlineStatus === 'OVERDUE'
          ? contract.overdueMarkedAt || new Date(uploadedAtIso)
          : scanDeadlineState?.submittedOnTime
            ? null
            : contract.overdueMarkedAt || null;

      const updatedContract = await tx.contract.update({
        where: { id: contractId },
        data: {
          signedScanUrl: protectedDocumentPath,
          signingMethod: 'PHYSICAL_HANDWRITTEN',
          status: newStatus,
          isFullyExecuted: false,
          deadlineStatus: nextDeadlineStatus,
          overdueMarkedAt: nextOverdueMarkedAt
        },
        include: {
          signatures: true,
          serviceSnapshots: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });

      await tx.contractAuditLog.create({
        data: {
          contractId,
          previousStatus: contract.status,
          newStatus,
          actorId: uploaderId,
          action: 'PHYSICAL_SCAN_UPLOADED',
          notes: JSON.stringify(auditPayload)
        }
      });

      if (tx.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            actorId: uploaderId,
            action: 'PHYSICAL_SCAN_UPLOADED',
            entity: 'Contract',
            entityId: contract.id,
            newState: {
              contractReference,
              contractVersion: contract.version || 1,
              documentId: storedFile.documentId,
              sha256Hash: storedFile.sha256Hash,
              sizeBytes: storedFile.sizeBytes,
              mimeType: storedFile.mimeType,
              verificationStatus: 'PENDING_EMPLOYEE_VERIFICATION'
            },
            reason: `Uploaded private contract scan ${storedFile.sanitizedName} (${storedFile.sha256Hash.slice(0, 12)}...)`
          }
        });
      }

      if (uploaderRole === 'CUSTOMER' && tx.notification?.create) {
        const coordRecipients = [
          ...new Set([contract.booking?.assignedCoordinatorId, contract.quotation?.createdById].filter(Boolean))
        ];
        for (const recipientId of coordRecipients) {
          await tx.notification.create({
            data: {
              recipientId,
              title: 'Signed Physical Contract Uploaded for Verification',
              message: `${contract.booking?.customer?.fullName || 'Customer'} uploaded signed ${contractReference} (${storedFile.sanitizedName}). Review document & verify handwritten signatures before marking SIGNED.`,
              type: 'CONTRACT',
              link: `/company/contracts?selectedId=${contract.id}`
            }
          });
        }
      }

      return {
        contract: updatedContract,
        document: {
          id: storedFile.documentId,
          name: storedFile.sanitizedName,
          mimeType: storedFile.mimeType,
          sizeBytes: storedFile.sizeBytes,
          sha256Hash: storedFile.sha256Hash,
          contractReference,
          contractVersion: contract.version || 1,
          uploadedById: uploaderId,
          uploaderName: uploaderName || resolvedSignerName,
          uploadedAt: uploadedAtIso,
          previewUrl: protectedDocumentPath,
          downloadUrl: `${protectedDocumentPath}?download=1`,
          malwareScan: storedFile.malwareScan
        },
        fileHash: storedFile.sha256Hash,
        signingLocation
      };
    });

    // Run local QR, OCR, and deterministic snapshot comparison; manual review remains mandatory.
    const verificationReport = deferVerification
      ? await queuePhysicalContractVerificationAnalysis({
          contractId: contract.id,
          documentId: uploadOutcome.document.id,
          actorId: uploaderId
        })
      : await runPhysicalContractVerificationAnalysis({
        contractId: contract.id,
        documentId: uploadOutcome.document.id,
        fileBuffer: file.buffer,
        mimeType: storedFile.mimeType,
        uploadedById: uploaderId,
        actorId: uploaderId
      });

    return {
      ...uploadOutcome,
      verificationReport
    };
  }

  /**
   * Authorized Employee Physical Contract Verification (APPROVE or REJECT).
   * Strict requirements:
   * - Only COORDINATOR or ADMIN_DIRECTOR can verify
   * - Mandatory review note on both APPROVE and REJECT
   * - Never accepts arbitrary external URLs
   * - If authenticity is uncertain, blocks APPROVE and requires original physical document inspection
   * - For remote signing, requires independent customer confirmation via registered phone/email
   * - Contract becomes SIGNED ONLY after dual handwritten signatures and verification approval pass
   */
  static async verifyAndExecutePhysicalContract({
    contractId,
    verifierId,
    verifierName,
    verifierRole,
    decision = 'APPROVE',
    requireOriginalInspection = false,
    authenticityUncertain = false,
    customerSignerName = '',
    customerSignedAt = null,
    representativeSignerName = '',
    representativeSignedAt = null,
    documentId = null,
    documentUrl = null,
    file = null,
    signingLocation = 'OFFICE_IN_PERSON',
    verificationNotes = '',
    reviewNote = '',
    verificationChecks = {},
    remoteContactConfirmed = false,
    remoteConfirmationChannel = '',
    remoteConfirmationDetails = ''
  }) {
    if (!['COORDINATOR', 'ADMIN_DIRECTOR'].includes(verifierRole)) {
      throw new AppError(
        'Unauthorized: Only an authorized Coordinator or Admin Director can verify physical contracts.',
        403
      );
    }

    if (documentUrl) {
      assertNotExternalDocumentUrl(documentUrl, 'Signed contract scan');
    }

    const normalizedDecision = String(decision || 'APPROVE').trim().toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(normalizedDecision)) {
      throw new AppError("Verification decision must be 'APPROVE' or 'REJECT'.", 400);
    }

    const effectiveReviewNote = String(reviewNote || verificationNotes || '').trim();
    if (!effectiveReviewNote) {
      throw new AppError('A mandatory review note is required to APPROVE or REJECT a physical contract.', 400);
    }

    const isUncertain = authenticityUncertain === true || authenticityUncertain === 'true';
    const needsOriginalInspection =
      isUncertain || requireOriginalInspection === true || requireOriginalInspection === 'true';

    if (normalizedDecision === 'APPROVE' && isUncertain) {
      throw new AppError(
        'Document authenticity is uncertain. Approval is blocked — reject the submission and require inspection of the original physical signed paper contract.',
        400,
        null,
        'ORIGINAL_PHYSICAL_INSPECTION_REQUIRED'
      );
    }

    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        signatures: true,
        booking: {
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        }
      }
    });

    if (!contract) {
      throw new AppError('Contract not found.', 404);
    }

    if (contract.status === 'SIGNED' && contract.isFullyExecuted) {
      throw new AppError('Contract is already verified and fully executed.', 400);
    }

    if (['VOIDED', 'CANCELLED'].includes(contract.status)) {
      throw new AppError(`Cannot verify contract in status '${contract.status}'.`, 400);
    }

    // Optional in-office scan upload performed directly by the Coordinator/Admin during verification
    let storedFile = null;
    if (file && Buffer.isBuffer(file.buffer) && file.buffer.length > 0) {
      storedFile = await storePrivateContractFile({
        contractId: contract.id,
        buffer: file.buffer,
        declaredMime: file.mimeType,
        originalName: file.originalName
      });
    }

    const contractReference = formatContractReference(contract);
    const reviewedAt = new Date();
    const reviewedAtIso = reviewedAt.toISOString();

    return await prisma.$transaction(async (tx) => {
      let activeDocMeta = null;

      if (storedFile && tx.documentMetadata?.create) {
        activeDocMeta = await tx.documentMetadata.create({
          data: {
            id: storedFile.documentId,
            name: storedFile.sanitizedName,
            fileKey: storedFile.fileKey,
            mimeType: storedFile.mimeType,
            sizeBytes: storedFile.sizeBytes,
            entity: 'ContractPhysicalScan',
            entityId: contract.id,
            isPublic: false,
            uploadedById: verifierId
          }
        });
      } else if (documentId && tx.documentMetadata?.findUnique) {
        const matched = await tx.documentMetadata.findUnique({ where: { id: documentId } });
        if (matched && matched.entity === 'ContractPhysicalScan' && matched.entityId === contract.id && !matched.isPublic) {
          activeDocMeta = matched;
        }
      } else if (tx.documentMetadata?.findFirst) {
        activeDocMeta = await tx.documentMetadata.findFirst({
          where: { entity: 'ContractPhysicalScan', entityId: contract.id, isPublic: false },
          orderBy: { createdAt: 'desc' }
        });
      }

      const protectedDocPath = activeDocMeta
        ? `/api/contracts/${contract.id}/documents/${activeDocMeta.id}`
        : isInternalContractDocumentUrl(contract.signedScanUrl, contract.id)
          ? contract.signedScanUrl
          : null;
      const reviewedDocumentId = activeDocMeta?.id || null;

      let resolvedHash = storedFile?.sha256Hash || null;
      if (!resolvedHash && activeDocMeta?.fileKey) {
        try {
          const docBuffer = await readPrivateContractFile(activeDocMeta.fileKey);
          resolvedHash = computeSha256Hex(docBuffer);
        } catch {
          resolvedHash = null;
        }
      }

      // REJECT decision branch (does NOT mark SIGNED; records decision + reviewer + timestamp; requests original if uncertain)
      if (normalizedDecision === 'REJECT') {
        const statusOnReject =
          ['AWAITING_VERIFICATION', 'AWAITING_CUSTOMER_SIGNATURE'].includes(contract.status) ||
            Boolean(contract.companySignedFileKey)
            ? 'AWAITING_CUSTOMER_SIGNATURE'
            : 'PENDING_SIGNATURES';
        const updatedRejected = await tx.contract.update({
          where: { id: contractId },
          data: {
            status: statusOnReject,
            isFullyExecuted: false,
            ...(protectedDocPath ? { signedScanUrl: protectedDocPath } : {})
          },
          include: {
            signatures: true,
            serviceSnapshots: true,
            booking: {
              include: {
                customer: { select: { id: true, fullName: true, email: true, phone: true } },
                assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
              }
            }
          }
        });

        const rejectPayload = {
          decision: 'REJECT',
          requireOriginalInspection: needsOriginalInspection,
          authenticityUncertain: isUncertain,
          reviewerId: verifierId,
          reviewerName: verifierName,
          reviewerRole: verifierRole,
          reviewedAt: reviewedAtIso,
          contractReference,
          contractVersion: contract.version || 1,
          documentId: activeDocMeta?.id || null,
          sha256Hash: resolvedHash,
          signingLocation,
          reviewNote: effectiveReviewNote
        };

        await tx.contractAuditLog.create({
          data: {
            contractId,
            previousStatus: contract.status,
            newStatus: statusOnReject,
            actorId: verifierId,
            action: 'PHYSICAL_VERIFICATION_REJECTED',
            notes: JSON.stringify(rejectPayload)
          }
        });

        if (tx.auditLog?.create) {
          await tx.auditLog.create({
            data: {
              actorId: verifierId,
              action: needsOriginalInspection
                ? 'CONTRACT_ORIGINAL_INSPECTION_REQUIRED'
                : 'CONTRACT_PHYSICAL_SCAN_REJECTED',
              entity: 'Contract',
              entityId: contract.id,
              priorState: { status: contract.status, documentId: activeDocMeta?.id || null },
              newState: rejectPayload,
              reason: effectiveReviewNote
            }
          });
        }

        if (contract.booking?.customerId && tx.notification?.create) {
          await tx.notification.create({
            data: {
              recipientId: contract.booking.customerId,
              title: needsOriginalInspection
                ? 'Original Signed Contract Inspection Required'
                : 'Contract Scan Rejected — Action Required',
              message: `${needsOriginalInspection
                ? `Authenticity verification for ${contractReference} requires inspection of your original signed paper contract at Azra HQ.`
                : `Your uploaded scan for ${contractReference} requires a clearer re-upload.`
                } Review note: "${effectiveReviewNote}"`,
              type: 'CONTRACT',
              link: '/portal/contracts'
            }
          });
        }

        if (tx.contractVerificationReport?.updateMany) {
          await tx.contractVerificationReport.updateMany({
            where: {
              contractId,
              documentId: reviewedDocumentId,
              humanDecisionStatus: 'PENDING_HUMAN_REVIEW'
            },
            data: {
              humanDecisionStatus: 'REJECTED',
              reviewedById: verifierId,
              reviewedAt
            }
          });
        }

        return updatedRejected;
      }

      // APPROVE decision branch
      if (!protectedDocPath || (!activeDocMeta && !isInternalContractDocumentUrl(protectedDocPath, contract.id))) {
        throw new AppError(
          'No verified private contract scan file found. Upload a signed PDF, JPG, or PNG file to private storage before approving.',
          400,
          null,
          'PRIVATE_DOCUMENT_REQUIRED'
        );
      }

      // Enforce 7-day contract deadline rule: block final approval if OVERDUE unless on-time scan, Funeral Support, or Executive Admin exception approved
      const approvalDeadlineState = BookingWorkflowService.computeContractDeadlineState(
        {
          ...contract,
          latestPhysicalDocument: activeDocMeta,
          completedScanUploadedAt: activeDocMeta?.createdAt || null
        },
        reviewedAt
      );
      if (approvalDeadlineState?.requiresExceptionApproval) {
        throw new AppError(
          `Contract missed its 7-day physical signing deadline (${approvalDeadlineState.deadlineDayEAT || '7 days before event'} EAT) and is marked OVERDUE. Only Executive Administration can approve a late-signing exception before completing verification.`,
          400,
          null,
          'CONTRACT_SIGNING_OVERDUE_EXCEPTION_REQUIRED'
        );
      }

      // Enforce separation of duties: an employee cannot approve their own uploaded document
      if (storedFile || (activeDocMeta?.uploadedById && activeDocMeta.uploadedById === verifierId)) {
        throw new AppError(
          'Separation of duties violation: An employee cannot approve their own uploaded contract document. Have another authorized Coordinator or Admin Director review and approve it.',
          403,
          null,
          'SELF_APPROVAL_FORBIDDEN'
        );
      }

      const effectiveRepSignerName = String(representativeSignerName || contract.companySignerName || '').trim();
      const effectiveRepSignedAt = representativeSignedAt || contract.companySignedAt || null;

      if (!customerSignerName || !String(customerSignerName).trim()) {
        throw new AppError('Customer legal signatory name is required for handwritten signature verification.', 400);
      }
      if (!customerSignedAt) {
        throw new AppError('Customer handwritten signing date is required.', 400);
      }
      if (!effectiveRepSignerName) {
        throw new AppError('Authorized Azra representative signatory name is required.', 400);
      }
      if (!effectiveRepSignedAt) {
        throw new AppError('Azra representative signing date is required.', 400);
      }

      // Parse & validate mandatory checklist flags when provided
      const parsedChecks =
        typeof verificationChecks === 'string' ? parseJsonSafe(verificationChecks) || {} : verificationChecks || {};
      const requiredCheckKeys = [
        'allPagesVerified',
        'customerDetailsVerified',
        'contractRefVersionVerified',
        'customerSignatureVerified',
        'representativeSignatureVerified',
        'signingDatesVerified'
      ];
      for (const checkKey of requiredCheckKeys) {
        if (parsedChecks[checkKey] !== true && parsedChecks[checkKey] !== 'true') {
          throw new AppError(
            `All mandatory document inspection checks must pass before marking contract SIGNED (missing: ${checkKey}).`,
            400,
            null,
            'VERIFICATION_CHECKLIST_INCOMPLETE'
          );
        }
      }

      // Remote signing requires independent customer confirmation via previously registered contact details
      const isRemoteConfirmed = remoteContactConfirmed === true || remoteContactConfirmed === 'true';
      if (signingLocation === 'REMOTE_PRINT_UPLOAD') {
        const regPhone = contract.booking?.customer?.phone;
        const regEmail = contract.booking?.customer?.email;
        if (!regPhone && !regEmail) {
          throw new AppError(
            'Cannot verify remote signing: customer has no registered phone or email on file for independent confirmation.',
            400
          );
        }
        if (!isRemoteConfirmed) {
          throw new AppError(
            'Remote signing requires independent customer confirmation through their previously registered contact details (phone or email) before approval.',
            400,
            null,
            'REMOTE_CONFIRMATION_REQUIRED'
          );
        }
        if (!remoteConfirmationChannel || !String(remoteConfirmationChannel).trim()) {
          throw new AppError('Specify the registered contact channel used for independent customer confirmation.', 400);
        }
      }

      if (!resolvedHash) {
        resolvedHash = computeSha256Hex(Buffer.from(`${contract.id}:${protectedDocPath}`));
      }

      const custSignedDate = new Date(customerSignedAt);
      const repSignedDate = new Date(effectiveRepSignedAt);

      // Record uploaded document metadata into ContractAuditLog if freshly uploaded during verification
      if (storedFile) {
        await tx.contractAuditLog.create({
          data: {
            contractId,
            previousStatus: contract.status,
            newStatus: contract.status,
            actorId: verifierId,
            action: 'PHYSICAL_SCAN_UPLOADED',
            notes: JSON.stringify({
              action: 'PHYSICAL_CONTRACT_SCAN_UPLOADED',
              documentId: activeDocMeta?.id || storedFile.documentId,
              protectedDocumentPath: protectedDocPath,
              fileName: storedFile.sanitizedName,
              mimeType: storedFile.mimeType,
              sizeBytes: storedFile.sizeBytes,
              sha256Hash: storedFile.sha256Hash,
              contractReference,
              contractVersion: contract.version || 1,
              uploaderId: verifierId,
              uploaderName: verifierName,
              uploaderRole: verifierRole,
              uploadedAt: reviewedAtIso,
              signingLocation,
              customerSignerName: String(customerSignerName).trim(),
              malwareScan: storedFile.malwareScan
            })
          }
        });
      }

      // Record both physical handwritten signatures cleanly
      await tx.signatureRecord.deleteMany({ where: { contractId } });

      await tx.signatureRecord.create({
        data: {
          contractId,
          signerId: contract.booking.customerId,
          signerType: 'CUSTOMER',
          signerName: String(customerSignerName).trim(),
          signedAt: custSignedDate,
          signatureEvidence: `Verified handwritten signature (${contractReference}). SHA-256: ${resolvedHash}. Verified by ${verifierName} (${verifierRole}).`,
          signingMethod: 'PHYSICAL_HANDWRITTEN',
          documentUrl: protectedDocPath
        }
      });

      const companyAppliedAuto =
        contract.companySignAppliedMethod === 'AUTOMATIC_APPROVED_SIGNATURE' ||
        String(contract.companySignAppliedMethod || '').startsWith('AUTOMATIC_COMPANY_ASSETS_');
      await tx.signatureRecord.create({
        data: {
          contractId,
          signerId: contract.companySignedById || verifierId,
          signerType: 'COMPANY_AUTHORIZED',
          signerName: effectiveRepSignerName,
          signedAt: repSignedDate,
          signatureEvidence: companyAppliedAuto
            ? `Authorized AZRA representative signature v${contract.authorizedSignatureVersion || 1} (${contractReference}). SHA-256: ${resolvedHash}. Verified by ${verifierName} (${verifierRole}).`
            : `Authorized Azra handwritten signature & seal (${contractReference}). SHA-256: ${resolvedHash}. Verified by ${verifierName} (${verifierRole}).`,
          signingMethod: companyAppliedAuto ? contract.companySignAppliedMethod : 'PHYSICAL_HANDWRITTEN',
          documentUrl: protectedDocPath
        }
      });

      const finalDeadlineStatus = approvalDeadlineState?.isWaived
        ? 'WAIVED_FUNERAL'
        : contract.lateSigningExceptionApproved
          ? 'EXCEPTION_APPROVED'
          : 'COMPLETED_ON_TIME';

      const updatedContract = await tx.contract.update({
        where: { id: contractId },
        data: {
          status: 'SIGNED',
          signingMethod: 'PHYSICAL_HANDWRITTEN',
          signedScanUrl: protectedDocPath,
          companySignerName: contract.companySignerName || effectiveRepSignerName,
          companySignedAt: contract.companySignedAt || repSignedDate,
          deadlineStatus: finalDeadlineStatus,
          isFullyExecuted: true,
          executedAt: reviewedAt
        },
        include: {
          signatures: true,
          serviceSnapshots: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });

      // Keep quotation, contract, booking, and payment statuses independent.
      // Only unlock pre-payment booking from QUOTATION_ACCEPTED / CONTRACT_PENDING -> INITIAL_PAYMENT_PENDING.
      if (['QUOTATION_ACCEPTED', 'CONTRACT_PENDING'].includes(contract.booking.status)) {
        await tx.booking.update({
          where: { id: contract.bookingId },
          data: { status: 'INITIAL_PAYMENT_PENDING' }
        });

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: contract.bookingId,
            previousStatus: contract.booking.status,
            newStatus: 'INITIAL_PAYMENT_PENDING',
            changedById: verifierId,
            reason: `Physical handwritten contract ${contractReference} verified & approved by ${verifierName}. 50% deposit schedule unlocked.`
          }
        });
      }

      const approvalPayload = {
        decision: 'APPROVED',
        verificationStatus: 'SIGNED_VERIFIED',
        reviewerId: verifierId,
        reviewerName: verifierName,
        reviewerRole: verifierRole,
        reviewedAt: reviewedAtIso,
        contractReference,
        contractVersion: contract.version || 1,
        customerSignerName: String(customerSignerName).trim(),
        customerSignedAt: custSignedDate.toISOString(),
        representativeSignerName: effectiveRepSignerName,
        representativeSignedAt: repSignedDate.toISOString(),
        signingLocation,
        documentId: activeDocMeta?.id || null,
        protectedDocumentPath: protectedDocPath,
        sha256Hash: resolvedHash,
        verificationChecks: parsedChecks,
        remoteContactConfirmed: signingLocation === 'REMOTE_PRINT_UPLOAD' ? isRemoteConfirmed : null,
        remoteConfirmationChannel: signingLocation === 'REMOTE_PRINT_UPLOAD' ? remoteConfirmationChannel : null,
        remoteConfirmationDetails:
          signingLocation === 'REMOTE_PRINT_UPLOAD' ? String(remoteConfirmationDetails || '').trim() : null,
        reviewNote: effectiveReviewNote,
        verificationNotes: effectiveReviewNote
      };

      await tx.contractAuditLog.create({
        data: {
          contractId,
          previousStatus: contract.status,
          newStatus: 'SIGNED',
          actorId: verifierId,
          action: 'PHYSICAL_CONTRACT_VERIFIED_AND_SIGNED',
          notes: JSON.stringify(approvalPayload)
        }
      });

      if (tx.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            actorId: verifierId,
            action: 'PHYSICAL_CONTRACT_APPROVED',
            entity: 'Contract',
            entityId: contract.id,
            priorState: { status: contract.status },
            newState: approvalPayload,
            reason: effectiveReviewNote
          }
        });
      }

      if (contract.booking?.customerId && tx.notification?.create) {
        await tx.notification.create({
          data: {
            recipientId: contract.booking.customerId,
            title: 'Physical Contract Verified & Executed',
            message: `Your signed physical contract (${contractReference}) has been verified and marked SIGNED. You may now proceed with your 50% initial deposit payment.`,
            type: 'CONTRACT',
            link: '/portal/payments'
          }
        });
      }

      if (tx.contractVerificationReport?.updateMany) {
        await tx.contractVerificationReport.updateMany({
          where: {
            contractId,
            documentId: reviewedDocumentId,
            humanDecisionStatus: 'PENDING_HUMAN_REVIEW'
          },
          data: {
            humanDecisionStatus: 'APPROVED',
            reviewedById: verifierId,
            reviewedAt
          }
        });
      }

      return {
        ...updatedContract,
        verificationStatus: 'SIGNED_VERIFIED',
        physicalVerificationState: 'SIGNED_VERIFIED'
      };
    });
  }

  /**
   * Dual Signature Process:
   * Strictly enforces physical handwritten signing on private verified documents.
   * Electronic affirmation and external URLs are rejected.
   */
  static async signContract(
    arg1,
    pSignerId,
    pSignerType,
    pSignerName,
    pSignatureEvidence,
    pIpAddress = null,
    pSigningMethod = 'PHYSICAL_HANDWRITTEN',
    pDocumentUrl = null
  ) {
    const isObj = typeof arg1 === 'object' && arg1 !== null;
    const contractId = isObj ? arg1.contractId : arg1;
    const signerId = isObj ? arg1.signerId : pSignerId;
    const signerType = isObj ? arg1.signerType : pSignerType;
    const signerName = isObj ? arg1.signerName : pSignerName;
    const signatureEvidence = isObj ? arg1.signatureEvidence : pSignatureEvidence;
    const ipAddress = isObj ? (arg1.ipAddress || null) : pIpAddress;
    const signingMethod = isObj ? (arg1.signingMethod || 'PHYSICAL_HANDWRITTEN') : pSigningMethod;
    const documentUrl = isObj ? (arg1.documentUrl || null) : pDocumentUrl;

    if (signingMethod !== 'PHYSICAL_HANDWRITTEN') {
      throw new AppError(
        'Electronic signing is strictly disabled. Azra enforces physical-only contract signing on printed documents with handwritten signatures.',
        400
      );
    }

    if (documentUrl) {
      assertNotExternalDocumentUrl(documentUrl, 'Signed document');
      if (!isInternalContractDocumentUrl(documentUrl, contractId)) {
        throw new AppError(
          'Arbitrary document links are prohibited. Upload the signed physical contract directly into private storage first.',
          400,
          null,
          'EXTERNAL_DOCUMENT_URL_REJECTED'
        );
      }
    }

    return await prisma.$transaction(async (tx) => {
      const contract = await tx.contract.findUnique({
        where: { id: contractId },
        include: { signatures: true, booking: true }
      });

      if (!contract) {
        throw new AppError('Contract not found.', 404);
      }

      if (['SIGNED', 'VOIDED', 'CANCELLED', 'REJECTED'].includes(contract.status)) {
        throw new AppError(`Cannot sign contract with status '${contract.status}'.`, 400);
      }

      // Check if this signerType already signed
      const existingSig = contract.signatures.find((s) => s.signerType === signerType);
      if (existingSig) {
        throw new AppError(`This contract has already been signed by ${signerType}.`, 400);
      }

      await tx.signatureRecord.create({
        data: {
          contractId,
          signerId,
          signerType,
          signerName,
          signatureEvidence: signatureEvidence || `Handwritten signature on printed contract verified via ${signingMethod}`,
          signingMethod: 'PHYSICAL_HANDWRITTEN',
          documentUrl: documentUrl || null,
          ipAddress
        }
      });

      const allSignatures = await tx.signatureRecord.findMany({
        where: { contractId }
      });

      const hasCustomer = allSignatures.some((s) => s.signerType === 'CUSTOMER');
      const hasCompany = allSignatures.some((s) => s.signerType === 'COMPANY_AUTHORIZED');

      let updatedStatus = 'PARTIALLY_SIGNED';
      let isFullyExecuted = false;
      let executedAt = null;

      if (hasCustomer && hasCompany) {
        updatedStatus = 'SIGNED';
        isFullyExecuted = true;
        executedAt = new Date();

        if (['QUOTATION_ACCEPTED', 'CONTRACT_PENDING'].includes(contract.booking.status)) {
          await tx.booking.update({
            where: { id: contract.bookingId },
            data: { status: 'INITIAL_PAYMENT_PENDING' }
          });

          await tx.bookingStatusHistory.create({
            data: {
              bookingId: contract.bookingId,
              previousStatus: contract.booking.status,
              newStatus: 'INITIAL_PAYMENT_PENDING',
              changedById: signerId,
              reason: 'Master contract physically executed by both Client and Azra Directorate. Unlocked 50% deposit.'
            }
          });
        }
      }

      const updatedContract = await tx.contract.update({
        where: { id: contractId },
        data: {
          status: updatedStatus,
          isFullyExecuted,
          executedAt,
          signedScanUrl: documentUrl || contract.signedScanUrl,
          signingMethod: 'PHYSICAL_HANDWRITTEN'
        },
        include: { signatures: true, serviceSnapshots: true }
      });

      await tx.contractAuditLog.create({
        data: {
          contractId,
          previousStatus: contract.status,
          newStatus: updatedStatus,
          actorId: signerId,
          action: 'CONTRACT_SIGNED',
          notes: `Handwritten physical signature recorded for ${signerType} (${signerName}). Fully executed: ${isFullyExecuted}.`
        }
      });

      return updatedContract;
    });
  }

  /**
   * Create a bilateral Contract Amendment post-signing
   */
  static async createAmendment({
    contractId,
    actorId,
    description,
    costAdjustment = 0,
    affectedServices = null
  }) {
    return await prisma.$transaction(async (tx) => {
      const contract = await tx.contract.findUnique({
        where: { id: contractId }
      });

      if (!contract) {
        throw new AppError('Contract not found.', 404);
      }

      // Amendments only apply to signed/executed contracts
      if (contract.status !== 'SIGNED' && !contract.isFullyExecuted) {
        throw new AppError(
          'Contract amendments can only be created for signed agreements. For unsigned contracts, revise the Service Proposal draft.',
          400
        );
      }

      const amendmentCount = await tx.contractAmendment.count({
        where: { contractId }
      });
      const openAmendmentCount = await tx.contractAmendment.count({
        where: {
          contractId,
          status: { in: ['PENDING', 'PENDING_REVIEW'] }
        }
      });

      if (openAmendmentCount > 0) {
        throw new AppError('Resolve the existing amendment before drafting another.', 409);
      }

      const costAdjDec = new Prisma.Decimal(costAdjustment);
      const previousTotalDec = contract.totalAmount;
      const newTotalDec = previousTotalDec.add(costAdjDec);

      if (newTotalDec.lessThanOrEqualTo(0)) {
        throw new AppError('Amended contract total must be greater than zero.', 400);
      }

      const amendment = await tx.contractAmendment.create({
        data: {
          contractId,
          amendmentNumber: amendmentCount + 1,
          description,
          costAdjustment: costAdjDec,
          previousTotal: previousTotalDec,
          newTotal: newTotalDec,
          affectedServices: affectedServices || null,
          approvedById: actorId,
          customerAccepted: false,
          status: 'PENDING'
        }
      });

      await tx.contract.update({
        where: { id: contractId },
        data: { status: 'AMENDMENT_REQUIRED' }
      });

      await tx.contractAuditLog.create({
        data: {
          contractId,
          previousStatus: contract.status,
          newStatus: 'AMENDMENT_REQUIRED',
          actorId,
          action: 'AMENDMENT_CREATED',
          notes: `Amendment #${amendment.amendmentNumber} drafted. Cost adjustment: ${costAdjDec} ETB. Pending client acceptance.`
        }
      });

      return amendment;
    });
  }

  /**
   * Store a customer's physically signed amendment scan for authorized review.
   */
  static async uploadAmendmentScan({
    amendmentId,
    uploaderId,
    uploaderRole,
    file,
    signingMethod,
    signerName,
    customerSignedAt
  }) {
    if (uploaderRole !== 'CUSTOMER') {
      throw new AppError('Only the contract customer can submit a signed amendment scan.', 403);
    }
    if (signingMethod !== 'PHYSICAL_HANDWRITTEN') {
      throw new AppError('A physically handwritten amendment scan is required.', 400);
    }
    const cleanSignerName = String(signerName || '').trim();
    if (!cleanSignerName || cleanSignerName.length > 100) {
      throw new AppError('A valid customer handwritten signatory name is required.', 400);
    }
    const signedAt = customerSignedAt ? new Date(customerSignedAt) : null;
    if (customerSignedAt && Number.isNaN(signedAt.getTime())) {
      throw new AppError('A valid physical signing date is required.', 400);
    }

    const amendmentLookup = await prisma.contractAmendment.findUnique({
      where: { id: amendmentId },
      include: { contract: { include: { booking: true } } }
    });

    if (!amendmentLookup) {
      throw new AppError('Contract amendment not found.', 404);
    }

    if (amendmentLookup.contract.booking.customerId !== uploaderId) {
      throw new AppError('Access denied: You do not have permission to submit this amendment.', 403);
    }
    if (!['PENDING', 'REJECTED'].includes(amendmentLookup.status)) {
      throw new AppError('Only pending or rejected amendments can receive a new signed scan.', 409);
    }
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
      throw new AppError('A PDF, JPG, or PNG physically signed amendment scan is required.', 400);
    }

    const storedFile = await storePrivateContractFile({
      contractId: amendmentLookup.contractId,
      buffer: file.buffer,
      declaredMime: file.mimeType,
      originalName: file.originalName
    });

    return await prisma.$transaction(async (tx) => {
      const amendment = await tx.contractAmendment.findUnique({
        where: { id: amendmentId },
        include: { contract: { include: { booking: true } } }
      });

      if (!amendment) {
        throw new AppError('Contract amendment not found.', 404);
      }
      if (amendment.contract.booking.customerId !== uploaderId) {
        throw new AppError('Access denied: You do not have permission to submit this amendment.', 403);
      }
      if (!['PENDING', 'REJECTED'].includes(amendment.status)) {
        throw new AppError('Only pending or rejected amendments can receive a new signed scan.', 409);
      }

      await tx.documentMetadata.create({
        data: {
          id: storedFile.documentId,
          name: storedFile.sanitizedName,
          fileKey: storedFile.fileKey,
          mimeType: storedFile.mimeType,
          sizeBytes: storedFile.sizeBytes,
          entity: 'ContractAmendmentScan',
          entityId: amendmentId,
          isPublic: false,
          uploadedById: uploaderId
        }
      });

      const updateResult = await tx.contractAmendment.updateMany({
        where: { id: amendmentId, status: { in: ['PENDING', 'REJECTED'] } },
        data: {
          status: 'PENDING_REVIEW',
          customerAccepted: false,
          acceptedAt: null,
          signedScanDocumentId: storedFile.documentId,
          customerSignerName: cleanSignerName,
          customerSignedAt: signedAt,
          customerUploadedAt: new Date(),
          reviewReason: null,
          reviewedById: null,
          reviewedAt: null
        }
      });
      if (updateResult.count !== 1) {
        throw new AppError('Amendment changed while the signed scan was uploading. Retry the upload.', 409);
      }

      await tx.contractAuditLog.create({
        data: {
          contractId: amendment.contractId,
          previousStatus: amendment.contract.status,
          newStatus: amendment.contract.status,
          actorId: uploaderId,
          action: 'AMENDMENT_SCAN_UPLOADED',
          notes: JSON.stringify({
            amendmentNumber: amendment.amendmentNumber,
            signerName: cleanSignerName,
            customerSignedAt: signedAt?.toISOString() || null,
            documentId: storedFile.documentId,
            sha256Hash: storedFile.sha256Hash
          })
        }
      });

      return {
        ...amendment,
        status: 'PENDING_REVIEW',
        customerAccepted: false,
        signedScanDocumentId: storedFile.documentId,
        customerSignerName: cleanSignerName,
        customerSignedAt: signedAt
      };
    });
  }

  static async reviewAmendment({ amendmentId, actorId, actorRole, decision, reason }) {
    if (!['COORDINATOR', 'ADMIN_DIRECTOR'].includes(actorRole)) {
      throw new AppError('Only an authorized Coordinator or Admin can review amendments.', 403);
    }
    const normalizedDecision = String(decision || '').trim().toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(normalizedDecision)) {
      throw new AppError('Amendment decision must be APPROVE or REJECT.', 400);
    }
    const reviewReason = String(reason || '').trim();
    if (reviewReason.length < 3 || reviewReason.length > 2000) {
      throw new AppError('A review reason between 3 and 2000 characters is required.', 400);
    }

    return await prisma.$transaction(async (tx) => {
      const amendment = await tx.contractAmendment.findUnique({
        where: { id: amendmentId },
        include: { contract: { include: { booking: true } } }
      });
      if (!amendment) {
        throw new AppError('Contract amendment not found.', 404);
      }
      if (amendment.status !== 'PENDING_REVIEW' || !amendment.signedScanDocumentId) {
        throw new AppError('Only amendments with a customer-uploaded scan can be reviewed.', 409);
      }
      if (
        amendment.contract.status !== 'AMENDMENT_REQUIRED' ||
        Number(amendment.contract.totalAmount) !== Number(amendment.previousTotal)
      ) {
        throw new AppError('The active contract changed after this amendment was drafted. Refresh before reviewing.', 409);
      }

      const document = await tx.documentMetadata.findUnique({
        where: { id: amendment.signedScanDocumentId }
      });
      if (
        !document ||
        document.entity !== 'ContractAmendmentScan' ||
        document.entityId !== amendmentId ||
        document.isPublic
      ) {
        throw new AppError('The private signed amendment scan is unavailable for review.', 409);
      }

      const reviewedAt = new Date();
      const accepted = normalizedDecision === 'APPROVE';
      const updateResult = await tx.contractAmendment.updateMany({
        where: {
          id: amendmentId,
          status: 'PENDING_REVIEW',
          signedScanDocumentId: amendment.signedScanDocumentId
        },
        data: {
          status: accepted ? 'ACCEPTED' : 'REJECTED',
          customerAccepted: accepted,
          acceptedAt: accepted ? reviewedAt : null,
          reviewReason,
          reviewedById: actorId,
          reviewedAt
        }
      });
      if (updateResult.count !== 1) {
        throw new AppError('Amendment was already reviewed. Refresh and retry.', 409);
      }

      const contractUpdate = accepted
        ? (() => {
            const total = Number(amendment.newTotal);
            const initial = Math.floor(total * 0.5);
            return {
              totalAmount: amendment.newTotal,
              initialPaymentAmount: new Prisma.Decimal(initial),
              finalPaymentAmount: new Prisma.Decimal(total - initial),
              status: 'SIGNED'
            };
          })()
        : { status: 'SIGNED' };
      await tx.contract.update({
        where: { id: amendment.contractId },
        data: contractUpdate
      });

      await tx.contractAuditLog.create({
        data: {
          contractId: amendment.contractId,
          previousStatus: amendment.contract.status,
          newStatus: 'SIGNED',
          actorId,
          action: accepted ? 'AMENDMENT_APPROVED' : 'AMENDMENT_REJECTED',
          notes: JSON.stringify({
            amendmentNumber: amendment.amendmentNumber,
            decision: normalizedDecision,
            reason: reviewReason,
            documentId: amendment.signedScanDocumentId,
            ...(accepted ? { reconciledTotalETB: Number(amendment.newTotal) } : {})
          })
        }
      });

      return {
        ...amendment,
        status: accepted ? 'ACCEPTED' : 'REJECTED',
        customerAccepted: accepted,
        acceptedAt: accepted ? reviewedAt : null,
        reviewReason,
        reviewedById: actorId,
        reviewedAt
      };
    });
  }

  static async getAmendmentForUser(amendmentId, requestingUser) {
    const amendment = await prisma.contractAmendment.findUnique({
      where: { id: amendmentId },
      include: {
        contract: {
          include: {
            booking: {
              include: { customer: { select: { fullName: true } } }
            }
          }
        }
      }
    });
    if (!amendment) {
      throw new AppError('Contract amendment not found.', 404);
    }
    if (
      requestingUser?.role === 'CUSTOMER' &&
      amendment.contract.booking.customerId !== requestingUser.id
    ) {
      throw new AppError('Access denied: You do not have permission to access this amendment.', 403);
    }
    return amendment;
  }

  static async getProtectedAmendmentDocument(amendmentId, requestingUser) {
    const amendment = await ContractService.getAmendmentForUser(amendmentId, requestingUser);
    if (!amendment.signedScanDocumentId) {
      throw new AppError('No signed amendment scan has been uploaded.', 404);
    }
    const docMeta = await prisma.documentMetadata.findUnique({
      where: { id: amendment.signedScanDocumentId }
    });
    if (
      !docMeta ||
      docMeta.entity !== 'ContractAmendmentScan' ||
      docMeta.entityId !== amendmentId ||
      docMeta.isPublic
    ) {
      throw new AppError('Protected amendment document not found.', 404);
    }
    const buffer = await readPrivateContractFile(docMeta.fileKey);
    return { docMeta, buffer, sha256Hash: computeSha256Hex(buffer) };
  }

  /**
   * Fetch PDF buffer for download / printing
   */
  static async getContractPdfBuffer(contractId, requestingUser, variant = null) {
    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        signatures: true,
        serviceSnapshots: true,
        amendments: { orderBy: { amendmentNumber: 'asc' } },
        template: true,
        booking: {
          include: {
            customer: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                customerProfile: { select: { address: true, city: true } }
              }
            },
            assignedCoordinator: {
              select: { id: true, fullName: true, email: true, phone: true }
            }
          }
        },
        quotation: {
          include: {
            lineItems: true,
            createdBy: {
              select: { id: true, fullName: true, email: true, phone: true }
            }
          }
        },
        authorizedSignatureRef: {
          select: { representativeTitle: true }
        }
      }
    });

    if (!contract) {
      throw new AppError('Contract not found.', 404);
    }

    // Permission enforcement: Customer can only access their own
    if (requestingUser.role === 'CUSTOMER' && contract.booking.customerId !== requestingUser.id) {
      throw new AppError('Access denied: You do not have permission to download this contract.', 403);
    }

    if (
      requestingUser.role === 'CUSTOMER' &&
      !contract.sentAt &&
      ['DRAFT', 'PREPARED', 'AWAITING_AZRA_SIGNATURE', 'COMPANY_SIGNED'].includes(contract.status)
    ) {
      throw new AppError(
        'Your company-signed contract is not yet available for customer signing and dispatch.',
        403,
        null,
        'CONTRACT_NOT_YET_SENT'
      );
    }

    if (variant === 'original') {
      return await getPreservedOriginalContractPdfBuffer(contractId, requestingUser);
    }
    if (variant === 'company-signed') {
      const companyPdf = await ContractService.getCompanySignedPdfBuffer(contractId, requestingUser);
      return companyPdf.buffer;
    }

    if (['SIGNED', 'SIGNED_VERIFIED'].includes(contract.status) && contract.isFullyExecuted) {
      if (!isInternalContractDocumentUrl(contract.signedScanUrl, contract.id)) {
        throw new AppError(
          'Verified signed contract scan is missing. The official PDF cannot be reconstructed without the original signed document.',
          404,
          null,
          'VERIFIED_SIGNED_SCAN_MISSING'
        );
      }

      const documentId = contract.signedScanUrl.match(/\/documents\/([a-f0-9-]{36})$/i)?.[1];
      const { docMeta, buffer } = await ContractService.getProtectedPhysicalDocument(
        contractId,
        documentId,
        requestingUser
      );
      if (docMeta.mimeType === 'application/pdf') return buffer;
      if (docMeta.mimeType === 'image/png' || docMeta.mimeType === 'image/jpeg') {
        return renderSignedScanImageAsA4Pdf(buffer);
      }
      throw new AppError(
        'Verified signed contract scan has an unsupported file type.',
        415,
        null,
        'VERIFIED_SIGNED_SCAN_UNSUPPORTED'
      );
    }

    let companySettings = null;
    if (prisma.companySettings?.findFirst) {
      try {
        companySettings = await prisma.companySettings.findFirst();
      } catch {
        companySettings = null;
      }
    }

    // Once AZRA has signed (manual or automatic), serve the exact same company-signed PDF to BOTH customer and staff
    // so both portals always view the identical contract document (?variant=original still serves the baseline original).
    if (
      (contract.status !== 'SIGNED' || !contract.isFullyExecuted) &&
      contract.companySignedFileKey
    ) {
      try {
        return await readPrivateContractFile(contract.companySignedFileKey);
      } catch {
        // Fallback safely to preserved original if missing from storage
      }
    }

    // For unsigned / in-progress contracts, return the preserved immutable issued PDF
    if (contract.status !== 'SIGNED' || !contract.isFullyExecuted) {
      return await getPreservedOriginalContractPdfBuffer(contractId, requestingUser);
    }

    let autoSigBuf = null;
    let autoStampBuf = null;
    const usesCompanyAssetPair = String(contract.companySignAppliedMethod || '').startsWith('AUTOMATIC_COMPANY_ASSETS_');
    if (
      (usesCompanyAssetPair || contract.companySignAppliedMethod === 'AUTOMATIC_APPROVED_SIGNATURE') &&
      contract.authorizedSignatureId
    ) {
      const { signatureBuffer, stampBuffer } =
        await CompanySignatureService.getCompanySignaturePairBuffers(contract.authorizedSignatureId, {
          includeStamp: usesCompanyAssetPair
        });
      autoSigBuf = signatureBuffer;
      if (usesCompanyAssetPair) autoStampBuf = stampBuffer;
    }

    return await ContractPdfService.generateContractPdf(
      {
        ...contract,
        contractReference: formatContractReference(contract),
        companySettings
      },
      autoSigBuf
        ? {
            companySignatureImageBuffer: autoSigBuf,
            companyStampImageBuffer: autoStampBuf,
            companySignerName: contract.companySignerName,
            companySignerTitle: contract.authorizedSignatureRef?.representativeTitle,
            companySignedAt: contract.companySignedAt,
            companySigningMode: contract.companySigningMode
          }
        : {}
    );
  }

  /**
   * Executive Administration ONLY: Approve or reject a late-signing exception for an OVERDUE normal contract.
   * Requires mandatory reason; preserves booking unconfirmed status and records complete audit history.
   */
  static async decideLateSigningException({
    contractId,
    actorId,
    actorName = '',
    actorRole,
    decision = 'APPROVE',
    reason = ''
  }) {
    if (actorRole !== 'ADMIN_DIRECTOR') {
      throw new AppError(
        'Forbidden: Only Executive Administration can approve or reject late contract signing exceptions.',
        403,
        null,
        'ADMIN_DIRECTOR_REQUIRED'
      );
    }

    const normalizedDecision = String(decision || '').trim().toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(normalizedDecision)) {
      throw new AppError("decision must be 'APPROVE' or 'REJECT'.", 400);
    }

    const trimmedReason = String(reason || '').trim();
    if (!trimmedReason) {
      throw new AppError('A mandatory reason is required to approve or reject a late-signing exception.', 400);
    }

    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      include: {
        booking: {
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        }
      }
    });

    if (!contract) {
      throw new AppError('Contract not found.', 404);
    }

    if (['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'].includes(contract.status) || contract.isFullyExecuted) {
      throw new AppError(`Cannot process late-signing exception for contract in status '${contract.status}'.`, 400);
    }

    if (BookingWorkflowService.isFuneralSupportCategory(contract.booking?.eventType)) {
      throw new AppError(
        'Funeral Support contracts waive the 7-day advance signing deadline and do not require a late-signing exception.',
        400,
        null,
        'DEADLINE_WAIVED_FOR_FUNERAL'
      );
    }

    const isApproved = normalizedDecision === 'APPROVE';
    const nowTs = new Date();
    const contractReference = formatContractReference(contract);

    const updatedContract = await prisma.$transaction(async (tx) => {
      const updated = await tx.contract.update({
        where: { id: contractId },
        data: {
          lateSigningExceptionApproved: isApproved,
          lateSigningExceptionStatus: isApproved ? 'APPROVED' : 'REJECTED',
          lateSigningExceptionReason: trimmedReason,
          lateSigningExceptionById: actorId,
          lateSigningExceptionAt: nowTs,
          deadlineStatus: isApproved ? 'EXCEPTION_APPROVED' : 'OVERDUE'
        },
        include: {
          signatures: true,
          lateSigningExceptionBy: { select: { id: true, fullName: true, role: true } },
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });

      const auditAction = isApproved
        ? 'CONTRACT_LATE_SIGNING_EXCEPTION_APPROVED'
        : 'CONTRACT_LATE_SIGNING_EXCEPTION_REJECTED';

      if (tx.contractAuditLog?.create) {
        await tx.contractAuditLog.create({
          data: {
            contractId,
            previousStatus: contract.status,
            newStatus: contract.status,
            actorId,
            action: auditAction,
            notes: JSON.stringify({
              decision: normalizedDecision,
              approved: isApproved,
              decidedById: actorId,
              decidedByName: actorName,
              decidedByRole: actorRole,
              decidedAt: nowTs.toISOString(),
              deadlineStatus: isApproved ? 'EXCEPTION_APPROVED' : 'OVERDUE',
              reason: trimmedReason
            })
          }
        });
      }

      if (tx.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            actorId,
            action: auditAction,
            entity: 'Contract',
            entityId: contract.id,
            priorState: {
              deadlineStatus: contract.deadlineStatus,
              lateSigningExceptionApproved: Boolean(contract.lateSigningExceptionApproved)
            },
            newState: {
              deadlineStatus: isApproved ? 'EXCEPTION_APPROVED' : 'OVERDUE',
              lateSigningExceptionApproved: isApproved,
              approverName: actorName,
              approverRole: actorRole,
              decidedAt: nowTs.toISOString(),
              bookingId: contract.bookingId,
              contractReference
            },
            reason: trimmedReason
          }
        });
      }

      if (tx.notification?.create) {
        if (contract.booking?.customerId) {
          await tx.notification.create({
            data: {
              recipientId: contract.booking.customerId,
              title: isApproved ? 'Late Contract Signing Exception Approved' : 'Late Contract Signing Exception Declined',
              message: isApproved
                ? `Executive Administration approved a late-signing exception for ${contractReference} ("${trimmedReason}"). You may complete physical signing and upload.`
                : `Executive Administration declined a late-signing exception for ${contractReference} ("${trimmedReason}"). Contact your coordinator to reschedule or cancel.`,
              type: 'CONTRACT',
              link: '/portal/contracts'
            }
          });
        }
        if (contract.booking?.assignedCoordinatorId) {
          await tx.notification.create({
            data: {
              recipientId: contract.booking.assignedCoordinatorId,
              title: isApproved ? 'Executive Late-Signing Exception Approved' : 'Executive Late-Signing Exception Declined',
              message: `${actorName || 'Executive Administration'} ${isApproved ? 'approved' : 'declined'} the late-signing exception for ${contractReference}. Reason: "${trimmedReason}"`,
              type: 'CONTRACT',
              link: `/company/contracts?bookingId=${contract.bookingId}`
            }
          });
        }
      }

      return updated;
    });

    const enriched = await ContractService.attachPhysicalDocumentsToContracts(updatedContract);
    return {
      decision: normalizedDecision,
      contract: enriched || updatedContract
    };
  }
}

module.exports = ContractService;

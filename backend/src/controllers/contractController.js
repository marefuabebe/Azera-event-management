const { prisma } = require('../config/prisma');
const { sendSuccess, AppError } = require('../utils/response');
const ContractService = require('../services/contractService');
const {
  queuePhysicalContractVerificationAnalysis,
  getPhysicalContractVerificationReport,
  getPreservedOriginalContractPdfBuffer
} = require('../services/contractVerificationOrchestrator');
const { ROLES } = require('../config/roles');
const emailNotificationService = require('../services/emailNotificationService');
const BookingExpiryScheduler = require('../services/bookingExpiryScheduler');
const ContractPdfService = require('../services/contractPdfService');
const {
  calculateInstallmentAmounts,
  selectBookingContract,
  shouldIncludeSandboxPayments
} = require('../services/paymentInstallmentRules');

/**
 * Shared Prisma booking payment relation select used across GET /api/contracts
 * and GET /api/contracts/:id so Customer/Company views get identical payment state.
 */
const CONTRACT_BOOKING_PAYMENT_RELATIONS_SELECT = {
  payments: {
    select: {
      id: true,
      bookingId: true,
      amount: true,
      currency: true,
      paymentType: true,
      paymentMethod: true,
      status: true,
      environment: true,
      externalReference: true,
      paymentDate: true,
      createdAt: true,
      chapaTransaction: {
        select: { id: true, txRef: true }
      },
      receipt: {
        select: { id: true, receiptNumber: true, issuedAt: true }
      }
    }
  },
  chapaTransactions: {
    select: {
      id: true,
      bookingId: true,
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
      createdAt: true
    },
    orderBy: { createdAt: 'desc' }
  },
  refunds: {
    where: { status: 'PROCESSED' },
    select: {
      id: true,
      originalPaymentId: true,
      amount: true,
      status: true
    }
  }
};

class ContractController {
  /**
   * POST /api/contracts
   * Generate contract from accepted quotation (Coordinator / Admin)
   */
  static async createContract(req, res, next) {
    try {
      const { quotationId, templateId } = req.body;

      if (!quotationId) {
        throw new AppError('quotationId is required to generate a contract.', 400);
      }

      const contract = await ContractService.generateContractFromQuotation({
        quotationId,
        templateId,
        actorId: req.user.id
      });

      return sendSuccess(res, 201, 'Master contract generated successfully from approved Service Proposal.', { contract });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/contracts/templates
   * List active master contract templates (Coordinator / Admin)
   */
  static async getTemplates(req, res, next) {
    try {
      const templates = await prisma.masterContractTemplate.findMany({
        where: { isActive: true },
        include: { templateVersions: { orderBy: { version: 'desc' } } },
        orderBy: { version: 'desc' }
      });

      return sendSuccess(res, 200, 'Master contract templates retrieved.', { templates });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/contracts
   * List contracts (scoping: Customer gets their own; Staff/Coord/Admin gets filtered)
   */
  static async getContracts(req, res, next) {
    try {
      const { status, bookingId } = req.query;
      const where = {};

      if (req.user.role === ROLES.CUSTOMER) {
        where.booking = { customerId: req.user.id };
      } else if (req.user.role !== ROLES.ADMIN_DIRECTOR) {
        if (!req.user.branchId) {
          throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
        }
        where.booking = { branchId: req.user.branchId };
      } else if (bookingId) {
        where.bookingId = bookingId;
      }

      if (status && status !== 'ALL') {
        where.status = status;
      }

      const contracts = await prisma.contract.findMany({
        where,
        include: {
          signatures: true,
          serviceSnapshots: true,
          template: true,
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              eventType: true,
              preferredDate: true,
              startTime: true,
              endTime: true,
              setupStartTime: true,
              teardownEndTime: true,
              locationName: true,
              locationAddress: true,
              city: true,
              guestCount: true,
              status: true,
              eventStatus: true,
              paymentPosition: true,
              isTestBooking: true,
              assignedCoordinator: {
                select: { id: true, fullName: true, email: true, phone: true }
              },
              customer: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phone: true,
                  customerProfile: { select: { address: true, city: true } }
                }
              },
              ...CONTRACT_BOOKING_PAYMENT_RELATIONS_SELECT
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
          amendments: {
            include: {
              approvedBy: { select: { id: true, fullName: true } },
              reviewedBy: { select: { id: true, fullName: true } }
            }
          },
          auditLogs: {
            include: {
              actor: { select: { id: true, fullName: true, role: true } }
            },
            orderBy: { createdAt: 'desc' }
          }
        },
        orderBy: [{ createdAt: 'desc' }, { version: 'desc' }]
      });

      const bookingMap = new Map();
      for (const c of contracts) {
        if (c.booking?.id && !bookingMap.has(c.booking.id)) {
          bookingMap.set(c.booking.id, c.booking);
        }
      }
      if (bookingMap.size > 0) {
        await BookingExpiryScheduler.expireDueUnconfirmedBookingsForRecords(
          Array.from(bookingMap.values())
        ).catch(() => {});
        for (const c of contracts) {
          if (
            c.booking?.status === 'EXPIRED' &&
            !c.isFullyExecuted &&
            !['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'].includes(c.status)
          ) {
            c.status = 'VOIDED';
          }
        }
      }

      const contractsByBooking = new Map();
      for (const contract of contracts) {
        if (!contract.booking?.id) continue;
        const group = contractsByBooking.get(contract.booking.id) || [];
        group.push(contract);
        contractsByBooking.set(contract.booking.id, group);
      }
      for (const contract of contracts) {
        const booking = contract.booking;
        if (!booking?.id) continue;
        const activeContract = selectBookingContract(contractsByBooking.get(booking.id) || []);
        const installmentAmounts = calculateInstallmentAmounts({
          contract: activeContract,
          payments: booking.payments || [],
          refunds: booking.refunds || [],
          includeTestPayments: shouldIncludeSandboxPayments(booking)
        });
        const hasPendingDeposit = (booking.payments || []).some((payment) =>
          ['INITIAL_50_PERCENT', 'DEPOSIT'].includes(String(payment.paymentType || '').toUpperCase()) &&
          ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(payment.status)
        );
        booking.paymentInstallments = {
          deposit: {
            required: installmentAmounts.depositRequired,
            paid: installmentAmounts.depositPaid,
            remaining: installmentAmounts.depositRemaining,
            status: installmentAmounts.depositRequired > 0 && installmentAmounts.depositRemaining <= 0
              ? 'VERIFIED'
              : hasPendingDeposit
                ? 'PENDING_VERIFICATION'
                : 'UNPAID'
          },
          finalBalance: {
            required: installmentAmounts.finalBalanceRequired,
            paid: installmentAmounts.finalBalancePaid,
            remaining: Math.max(0, installmentAmounts.finalBalanceRequired - installmentAmounts.finalBalancePaid)
          }
        };
      }

      const enrichedContracts = await ContractService.attachPhysicalDocumentsToContracts(contracts);

      return sendSuccess(res, 200, 'Contracts retrieved successfully.', {
        count: enrichedContracts.length,
        contracts: enrichedContracts
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/contracts/:id
   */
  static async getContractById(req, res, next) {
    try {
      const { id } = req.params;

      const contract = await prisma.contract.findUnique({
        where: { id },
        include: {
          signatures: true,
          serviceSnapshots: true,
          template: true,
          booking: {
            select: {
              id: true,
              reference: true,
              title: true,
              customerId: true,
              eventType: true,
              preferredDate: true,
              startTime: true,
              endTime: true,
              setupStartTime: true,
              teardownEndTime: true,
              locationName: true,
              locationAddress: true,
              city: true,
              guestCount: true,
              status: true,
              eventStatus: true,
              paymentPosition: true,
              isTestBooking: true,
              customer: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phone: true,
                  customerProfile: { select: { address: true, city: true } }
                }
              },
              ...CONTRACT_BOOKING_PAYMENT_RELATIONS_SELECT,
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
          amendments: {
            include: {
              approvedBy: { select: { id: true, fullName: true } },
              reviewedBy: { select: { id: true, fullName: true } }
            }
          },
          auditLogs: {
            include: {
              actor: { select: { id: true, fullName: true, role: true } }
            },
            orderBy: { createdAt: 'desc' }
          }
        }
      });

      if (!contract) {
        throw new AppError('Contract not found.', 404);
      }

      // Check customer permission
      if (req.user.role === ROLES.CUSTOMER && contract.booking.customerId !== req.user.id) {
        throw new AppError('Access denied: You do not have permission to view this contract.', 403);
      }

      // If customer views for the first time, stamp viewed
      if (req.user.role === ROLES.CUSTOMER && contract.status === 'SENT') {
        await ContractService.markContractViewed(id, req.user.id);
      }

      const enriched = await ContractService.attachPhysicalDocumentsToContracts(contract);

      return sendSuccess(res, 200, 'Contract retrieved successfully.', { contract: enriched });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/contracts/:id/documents/:docId
   * Protected preview/download of a privately stored signed physical contract document.
   */
  static async downloadPhysicalDocument(req, res, next) {
    try {
      const { id, docId } = req.params;
      const isDownload = req.query.download === '1' || req.query.download === 'true';

      const { docMeta, buffer, sha256Hash } = await ContractService.getProtectedPhysicalDocument(
        id,
        docId,
        req.user
      );

      const safeDownloadName = String(docMeta.name || 'signed_contract').replace(/"/g, '');
      res.setHeader('Content-Type', docMeta.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${safeDownloadName}"`
      );
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('X-Document-SHA256', sha256Hash);

      return res.end(buffer);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/contracts/:id/company-signed-pdf
   * Protected stream of the company-signed scanned PDF (AZRA-first handwritten signature copy).
   */
  static async downloadCompanySignedPdf(req, res, next) {
    try {
      const { id } = req.params;
      const isDownload = req.query.download === '1' || req.query.download === 'true';

      const { buffer, sha256Hash, filename } = await ContractService.getCompanySignedPdfBuffer(id, req.user);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${String(filename || 'Azra_Company_Signed_Contract.pdf').replace(/"/g, '')}"`
      );
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      if (sha256Hash) res.setHeader('X-Document-SHA256', sha256Hash);

      return res.end(buffer);
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/company-signed
   * Authorized Coordinator / Admin Director uploads AZRA-signed scanned PDF and optionally sends it to customer.
   */
  static async uploadCompanySignedPdf(req, res, next) {
    try {
      const { id } = req.params;
      const {
        companySignerName = '',
        companySignedAt = null,
        sendImmediately = false,
        documentUrl = null,
        notes = ''
      } = req.body || {};

      if (documentUrl) {
        throw new AppError(
          'External document URLs or manual file links are prohibited. Upload the company-signed PDF directly from your device.',
          400,
          null,
          'EXTERNAL_DOCUMENT_URL_REJECTED'
        );
      }

      if (!req.uploadedContractFile || !Buffer.isBuffer(req.uploadedContractFile.buffer)) {
        throw new AppError('Please attach the company-signed PDF file from your device.', 400, null, 'FILE_REQUIRED');
      }

      const shouldSend = sendImmediately === true || sendImmediately === 'true';

      const result = await ContractService.uploadCompanySignedContract({
        contractId: id,
        actorId: req.user.id,
        actorName: req.user.fullName || '',
        actorRole: req.user.role,
        file: req.uploadedContractFile,
        companySignerName,
        companySignedAt,
        sendImmediately: shouldSend,
        notes
      });

      if (shouldSend) {
        prisma.contract
          .findUnique({
            where: { id },
            include: {
              booking: {
                include: {
                  customer: { select: { id: true, fullName: true, email: true, phone: true } },
                  assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
                }
              }
            }
          })
          .then((fullContract) => {
            if (fullContract?.booking?.customer) {
              emailNotificationService
                .sendContractReadyForSigning(
                  fullContract,
                  fullContract.booking,
                  fullContract.booking.customer,
                  {
                    pdfBuffer: req.uploadedContractFile.buffer,
                    filename: result.companySignedDocument?.name || `AZRA_Signed_${id.slice(0, 8)}.pdf`
                  }
                )
                .catch(() => {});
            }
          })
          .catch(() => {});
      }

      return sendSuccess(
        res,
        200,
        shouldSend
          ? 'AZRA-signed contract PDF uploaded to private storage and sent to the customer.'
          : 'AZRA-signed contract PDF uploaded securely. Click Send Signed PDF to issue it to the customer.',
        result
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/send
   * Coordinator officially issues/sends company-signed contract PDF to customer
   */
  static async sendContract(req, res, next) {
    try {
      const { id } = req.params;
      const sendResult = await ContractService.sendContract(id, req.user.id);
      const contract = sendResult?.contract || sendResult;

      // Dispatch email with company-signed PDF attached (when SMTP active) and portal link
      prisma.contract
        .findUnique({
          where: { id },
          include: {
            booking: {
              include: {
                customer: { select: { id: true, fullName: true, email: true, phone: true } },
                assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
              }
            }
          }
        })
        .then(async (fullContract) => {
          if (fullContract?.booking?.customer) {
            let pdfData = {};
            try {
              const signedPdf = await ContractService.getCompanySignedPdfBuffer(id, req.user);
              if (signedPdf?.buffer) {
                pdfData = { pdfBuffer: signedPdf.buffer, filename: signedPdf.filename };
              }
            } catch {
              pdfData = {};
            }
            await emailNotificationService
              .sendContractReadyForSigning(
                fullContract,
                fullContract.booking,
                fullContract.booking.customer,
                pdfData
              )
              .catch(() => {});
          }
        })
        .catch(() => {});

      return sendSuccess(res, 200, 'AZRA-signed contract officially sent to customer.', { contract });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/physical-scan
   * Customer or Coordinator uploads signed physical contract file directly from device into private storage.
   */
  static async uploadPhysicalScan(req, res, next) {
    try {
      const { id } = req.params;
      const { documentUrl, signingLocation, customerSignerName, customerSignedAt, notes } = req.body || {};

      if (documentUrl) {
        throw new AppError(
          'External document URLs or manual file links are prohibited. Upload a PDF, JPG, or PNG file directly from your device.',
          400,
          null,
          'EXTERNAL_DOCUMENT_URL_REJECTED'
        );
      }

      if (!req.uploadedContractFile || !Buffer.isBuffer(req.uploadedContractFile.buffer)) {
        throw new AppError('Please attach a signed PDF, JPG, or PNG file from your device.', 400, null, 'FILE_REQUIRED');
      }

      const contract = await prisma.contract.findUnique({
        where: { id },
        include: { booking: true }
      });

      if (!contract) {
        throw new AppError('Contract not found.', 404);
      }

      if (req.user.role === ROLES.CUSTOMER && contract.booking.customerId !== req.user.id) {
        throw new AppError('Unauthorized: You can only upload scans for your own contracts.', 403);
      }

      const result = await ContractService.uploadPhysicalContractScan({
        contractId: id,
        uploaderId: req.user.id,
        uploaderName: req.user.fullName || '',
        uploaderRole: req.user.role,
        file: req.uploadedContractFile,
        signingLocation: signingLocation || (req.user.role === ROLES.CUSTOMER ? 'REMOTE_PRINT_UPLOAD' : 'OFFICE_IN_PERSON'),
        customerSignerName: customerSignerName || (req.user.role === ROLES.CUSTOMER ? req.user.fullName : ''),
        customerSignedAt,
        notes,
        deferVerification: true
      });

      return sendSuccess(
        res,
        200,
        'Signed physical contract uploaded securely. QR/OCR analysis is queued; human verification review remains mandatory before marking SIGNED.',
        result
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/verify-analyze
   * Triggers or re-runs QR validation, Tesseract OCR, deterministic snapshot comparison,
   * Deterministic results remain advisory; manual Coordinator approval is required.
   */
  static async analyzeVerification(req, res, next) {
    try {
      const { id } = req.params;
      const { documentId = null } = req.body || {};

      if (!['COORDINATOR', 'ADMIN_DIRECTOR'].includes(req.user.role)) {
        throw new AppError(
          'Unauthorized: Only an authorized Coordinator or Admin Director can run verification analysis.',
          403
        );
      }

      const report = await queuePhysicalContractVerificationAnalysis({
        contractId: id,
        documentId,
        actorId: req.user.id
      });

      return sendSuccess(res, 202, 'QR/OCR verification analysis queued. Human decision required.', {
        report
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/contracts/:id/verification-report
   * Returns the saved report for the requested upload, including queued/failed states.
   */
  static async getVerificationReport(req, res, next) {
    try {
      const { id } = req.params;
      const { documentId = null } = req.query || {};
      const contract = await prisma.contract.findUnique({
        where: { id },
        select: { id: true }
      });
      if (!contract) throw new AppError('Contract not found.', 404);

      const report = await getPhysicalContractVerificationReport({
        contractId: id,
        documentId: documentId || null
      });
      if (!report) throw new AppError('No verification report exists for this upload.', 404, null, 'REPORT_NOT_FOUND');
      if (report.analysisStatus === 'PENDING') {
        await queuePhysicalContractVerificationAnalysis({
          contractId: id,
          documentId: report.documentId,
          actorId: req.user.id
        });
      }

      return sendSuccess(res, 200, 'Saved QR/OCR verification report retrieved.', { report });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/verify-physical
   * Authorized Employee (Coordinator or Admin Director) verifies (APPROVE or REJECT) physical contract
   */
  static async verifyPhysicalContract(req, res, next) {
    try {
      const { id } = req.params;
      const {
        decision = 'APPROVE',
        requireOriginalInspection = false,
        authenticityUncertain = false,
        customerSignerName,
        customerSignedAt,
        representativeSignerName,
        representativeSignedAt,
        documentId,
        documentUrl,
        signingLocation = 'OFFICE_IN_PERSON',
        verificationNotes,
        reviewNote,
        verificationChecks,
        remoteContactConfirmed = false,
        remoteConfirmationChannel = '',
        remoteConfirmationDetails = ''
      } = req.body || {};

      if (!['COORDINATOR', 'ADMIN_DIRECTOR'].includes(req.user.role)) {
        throw new AppError(
          'Unauthorized: Only an authorized Coordinator or Admin Director can verify physical contracts.',
          403
        );
      }

      const normalizedDecision = String(decision || 'APPROVE').trim().toUpperCase();
      if (normalizedDecision === 'APPROVE' && (!customerSignerName || !String(customerSignerName).trim())) {
        throw new AppError('customerSignerName is required to verify physical handwritten signature.', 400);
      }

      const repName = representativeSignerName?.trim() || req.user.fullName;

      const updatedContract = await ContractService.verifyAndExecutePhysicalContract({
        contractId: id,
        verifierId: req.user.id,
        verifierName: req.user.fullName,
        verifierRole: req.user.role,
        decision: normalizedDecision,
        requireOriginalInspection,
        authenticityUncertain,
        customerSignerName: customerSignerName || '',
        customerSignedAt,
        representativeSignerName: repName,
        representativeSignedAt,
        documentId,
        documentUrl,
        file: req.uploadedContractFile || null,
        signingLocation,
        verificationNotes,
        reviewNote,
        verificationChecks,
        remoteContactConfirmed,
        remoteConfirmationChannel,
        remoteConfirmationDetails
      });

      if (normalizedDecision === 'APPROVE') {
        prisma.contract
          .findUnique({
            where: { id },
            include: {
              booking: {
                include: {
                  customer: { select: { id: true, fullName: true, email: true, phone: true } },
                  assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
                }
              }
            }
          })
          .then((fullContract) => {
            if (fullContract?.booking?.customer) {
              emailNotificationService
                .sendContractFullySigned(
                  fullContract,
                  fullContract.booking,
                  fullContract.booking.customer,
                  fullContract.booking.assignedCoordinator || req.user
                )
                .catch(() => {});
            }
          })
          .catch(() => {});

        return sendSuccess(
          res,
          200,
          'Physical contract verified and officially marked SIGNED. Initial 50% deposit schedule unlocked.',
          { contract: updatedContract, decision: 'APPROVE' }
        );
      }

      const isOriginalReq =
        authenticityUncertain === true ||
        authenticityUncertain === 'true' ||
        requireOriginalInspection === true ||
        requireOriginalInspection === 'true';

      return sendSuccess(
        res,
        200,
        isOriginalReq
          ? 'Verification rejected: customer notified to submit the original physical signed paper contract for inspection.'
          : 'Uploaded scan rejected with mandatory review note. Customer notified to re-upload a clear signed scan.',
        { contract: updatedContract, decision: 'REJECT', requireOriginalInspection: isOriginalReq }
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/sign
   * Sign contract (Deprecated electronic affirmation; enforces physical handwritten requirement)
   */
  static async signContract(req, res, next) {
    try {
      const { id } = req.params;
      const { signatureEvidence, signingMethod = 'PHYSICAL_HANDWRITTEN', documentUrl = null } = req.body;

      if (signingMethod === 'ELECTRONIC_AFFIRMATION') {
        throw new AppError(
          'Electronic signing is strictly disabled. Azra enforces physical-only contract signing on printed documents with handwritten signatures.',
          400
        );
      }

      if (!documentUrl) {
        throw new AppError('Uploaded physical signed document scan is required.', 400);
      }

      const contract = await prisma.contract.findUnique({
        where: { id },
        include: { booking: true }
      });

      if (!contract) {
        throw new AppError('Contract not found.', 404);
      }

      let signerType;
      if (req.user.role === ROLES.CUSTOMER) {
        if (contract.booking.customerId !== req.user.id) {
          throw new AppError('Unauthorized: You can only sign your own contracts.', 403);
        }
        signerType = 'CUSTOMER';
      } else if (['COORDINATOR', 'ADMIN_DIRECTOR'].includes(req.user.role)) {
        signerType = 'COMPANY_AUTHORIZED';
      } else {
        throw new AppError('Your role is not authorized to sign contracts.', 403);
      }

      const ipAddress = req.ip || req.headers['x-forwarded-for'] || '127.0.0.1';

      const updatedContract = await ContractService.signContract({
        contractId: id,
        signerId: req.user.id,
        signerType,
        signerName: req.user.fullName,
        signatureEvidence: signatureEvidence || `Handwritten physical signature on printed contract verified via ${signingMethod}`,
        ipAddress,
        signingMethod: 'PHYSICAL_HANDWRITTEN',
        documentUrl
      });

      return sendSuccess(res, 200, 'Physical handwritten signature recorded successfully.', { contract: updatedContract });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/amendments
   * Coordinator creates formal Contract Amendment
   */
  static async createAmendment(req, res, next) {
    try {
      const { id } = req.params;
      const { description, costAdjustment = 0, affectedServices = null } = req.body;

      if (!description) {
        throw new AppError('Amendment description is required.', 400);
      }

      const amendment = await ContractService.createAmendment({
        contractId: id,
        actorId: req.user.id,
        description,
        costAdjustment,
        affectedServices
      });

      return sendSuccess(res, 201, 'Contract amendment drafted. Awaiting physical customer signing.', { amendment });
    } catch (err) {
      next(err);
    }
  }

  static async uploadAmendmentScan(req, res, next) {
    try {
      const { amendmentId } = req.params;
      const { signingMethod, signerName, customerSignedAt } = req.body || {};
      const amendment = await ContractService.uploadAmendmentScan({
        amendmentId,
        uploaderId: req.user.id,
        uploaderRole: req.user.role,
        signingMethod,
        file: req.uploadedContractFile || null,
        signerName,
        customerSignedAt
      });
      return sendSuccess(res, 201, 'Physically signed amendment scan uploaded for AZRA review.', { amendment });
    } catch (err) {
      next(err);
    }
  }

  static async reviewAmendment(req, res, next) {
    try {
      const { amendmentId } = req.params;
      const amendment = await ContractService.reviewAmendment({
        amendmentId,
        actorId: req.user.id,
        actorRole: req.user.role,
        decision: req.body?.decision,
        reason: req.body?.reason
      });
      return sendSuccess(res, 200, `Amendment ${amendment.status.toLowerCase()} successfully.`, { amendment });
    } catch (err) {
      next(err);
    }
  }

  static async acceptAmendment(req, res, next) {
    try {
      const amendment = await ContractService.reviewAmendment({
        amendmentId: req.params.amendmentId,
        actorId: req.user.id,
        actorRole: req.user.role,
        decision: 'APPROVE',
        reason: req.body?.reason
      });
      return sendSuccess(res, 200, 'Physically signed amendment approved. Contract terms and payment schedule updated.', { amendment });
    } catch (err) {
      next(err);
    }
  }

  static async downloadAmendmentPdf(req, res, next) {
    try {
      const amendment = await ContractService.getAmendmentForUser(req.params.amendmentId, req.user);
      const buffer = await ContractPdfService.generateAmendmentPdf(amendment);
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename="AZRA_Amendment_${amendment.amendmentNumber}.pdf"`
      );
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.end(buffer);
    } catch (err) {
      next(err);
    }
  }

  static async downloadAmendmentScan(req, res, next) {
    try {
      const { docMeta, buffer, sha256Hash } = await ContractService.getProtectedAmendmentDocument(
        req.params.amendmentId,
        req.user
      );
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      const safeName = String(docMeta.name || 'signed_amendment').replace(/["\r\n]/g, '');
      res.setHeader('Content-Type', docMeta.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('X-Document-SHA256', sha256Hash);
      return res.end(buffer);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/contracts/:id/pdf
   * Generate and stream professional A4 Contract PDF
   */
  static async downloadPdf(req, res, next) {
    try {
      const { id } = req.params;
      const variant = req.query?.variant ? String(req.query.variant) : null;
      const pdfBuffer = await ContractService.getContractPdfBuffer(id, req.user, variant);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Azra_Contract_${id.slice(0, 8)}.pdf"`);
      res.setHeader('Content-Length', pdfBuffer.length);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');

      return res.end(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/contracts/:id/original-pdf
   * Stream exact immutable AZRA-issued original PDF preserved before customer printing/signing
   */
  static async downloadOriginalPdf(req, res, next) {
    try {
      const { id } = req.params;
      const pdfBuffer = await getPreservedOriginalContractPdfBuffer(id, req.user);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Azra_Original_Issued_${id.slice(0, 8)}.pdf"`);
      res.setHeader('Content-Length', pdfBuffer.length);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');

      return res.end(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/late-signing-exception
   * Strictly Executive Administration (ADMIN_DIRECTOR): approve or reject a late-signing exception
   * when a normal booking missed the 7-day physical contract signing deadline (OVERDUE).
   */
  static async decideLateSigningException(req, res, next) {
    try {
      const { id } = req.params;
      const { decision = 'APPROVE', reason = '' } = req.body || {};

      if (req.user.role !== ROLES.ADMIN_DIRECTOR) {
        throw new AppError(
          'Forbidden: Only Executive Administration can approve or reject late contract signing exceptions.',
          403,
          null,
          'ADMIN_DIRECTOR_REQUIRED'
        );
      }

      const result = await ContractService.decideLateSigningException({
        contractId: id,
        actorId: req.user.id,
        actorName: req.user.fullName || 'Executive Director',
        actorRole: req.user.role,
        decision,
        reason
      });

      return sendSuccess(
        res,
        200,
        result.decision === 'APPROVE'
          ? 'Late contract signing exception approved by Executive Administration.'
          : 'Late contract signing exception rejected by Executive Administration.',
        result
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/contracts/:id/apply-company-signature
   * Apply active approved AZRA representative signature automatically & send to customer.
   */
  static async applyAutomaticCompanySignature(req, res, next) {
    try {
      const options = req.body || {};
      const isDevelopmentReissue = options.reissueImmutableLegacy === true;
      const updated = await ContractService.applyAutomaticCompanySignatureStrict(
        req.params.id,
        req.user.id,
        {
          reissueImmutableLegacy: isDevelopmentReissue,
          confirmInternalTest: options.confirmInternalTest === true,
          suppressCustomerEmail: options.suppressCustomerEmail === true,
          reissueReason: options.reissueReason
        }
      );
      return sendSuccess(
        res,
        200,
        isDevelopmentReissue
          ? 'Development-only contract version issued to the customer portal; version 1 was preserved and no email was sent.'
          : updated.companySigningMode === 'DEVELOPMENT'
          ? 'Development test company assets embedded; this is not a production legal authorization.'
          : 'Authorized company signature and stamp embedded; the contract is available to the customer.',
        { contract: updated }
      );
    } catch (err) {
      next(err);
    }
  }

  /** POST /api/contracts/:id/reissue-version */
  static async reissueContractVersion(req, res, next) {
    try {
      const { reason } = req.body || {};
      const contract = await ContractService.reissuePreparedContractVersion({
        contractId: req.params.id,
        actorId: req.user.id,
        reason
      });
      return sendSuccess(
        res,
        200,
        `Contract version ${contract.version} issued. Prior PDF remains preserved; customer portal is updated for physical signing.`,
        { contract }
      );
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ContractController;

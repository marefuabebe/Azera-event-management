const { prisma } = require('../config/prisma');
const { sendSuccess, AppError } = require('../utils/response');
const QuotationService = require('../services/quotationService');
const QuotationPdfService = require('../services/quotationPdfService');
const { ROLES } = require('../config/roles');
const emailNotificationService = require('../services/emailNotificationService');
const BookingExpiryScheduler = require('../services/bookingExpiryScheduler');
// Lazy-required to avoid circular dependency; ContractService imports QuotationService
const getContractService = () => require('../services/contractService');

const QUOTATION_EMAIL_INCLUDE = {
  lineItems: true,
  booking: {
    include: {
      customer: { select: { id: true, fullName: true, email: true, phone: true } },
      assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
    }
  },
  createdBy: { select: { id: true, fullName: true, email: true, phone: true, role: true } }
};

class QuotationController {
  /**
   * POST /api/quotations
   * Coordinator generates an itemized quotation (DRAFT or SENT)
   */
  static async createQuotation(req, res, next) {
    try {
      const {
        bookingId,
        items,
        discount = 0,
        taxAndFees = 0,
        applicableTaxes,
        additionalCharges,
        packageId,
        packageSnapshot,
        inclusionsSummary,
        exclusionsSummary,
        specialConditions,
        paymentTerms,
        cancellationTerms,
        reschedulingTerms,
        changeTerms,
        customerRequirements,
        notes,
        expiresAt,
        status = 'SENT'
      } = req.body;

      if (!bookingId || !items || !Array.isArray(items) || items.length === 0) {
        throw new AppError('bookingId and a non-empty items array are required.', 400);
      }

      const quotation = await QuotationService.createQuotation({
        bookingId,
        items,
        discount,
        taxAndFees,
        applicableTaxes,
        additionalCharges,
        packageId,
        packageSnapshot,
        inclusionsSummary,
        exclusionsSummary,
        specialConditions,
        paymentTerms,
        cancellationTerms,
        reschedulingTerms,
        changeTerms,
        customerRequirements,
        notes,
        expiresAt,
        status,
        createdById: req.user.id
      });

      const message = status === 'DRAFT'
        ? 'Service Proposal saved as draft.'
        : 'Service Proposal created and sent to customer.';

      // Dispatch 6-Actor Category 4: Quotation Created and Sent (Coordinator -> Customer)
      if (status === 'SENT') {
        prisma.quotation.findUnique({
          where: { id: quotation.id },
          include: QUOTATION_EMAIL_INCLUDE
        }).then((fullQuote) => {
          if (fullQuote) {
            emailNotificationService.sendQuotationCreatedAndSent({
              quotation: fullQuote,
              customer: fullQuote?.booking?.customer,
              coordinator: fullQuote?.createdBy || req.user,
              booking: fullQuote?.booking
            }).catch(() => {});
          }
        }).catch(() => {});
      }

      return sendSuccess(res, 201, message, { quotation });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/quotations/:id
   * Update an existing DRAFT quotation
   */
  static async updateDraftQuotation(req, res, next) {
    try {
      const { id } = req.params;
      const {
        items,
        discount = 0,
        taxAndFees = 0,
        applicableTaxes,
        additionalCharges,
        packageId,
        packageSnapshot,
        inclusionsSummary,
        exclusionsSummary,
        specialConditions,
        paymentTerms,
        cancellationTerms,
        reschedulingTerms,
        changeTerms,
        customerRequirements,
        notes,
        expiresAt
      } = req.body;

      if (!items || !Array.isArray(items) || items.length === 0) {
        throw new AppError('Items array cannot be empty.', 400);
      }

      const updated = await QuotationService.updateDraftQuotation({
        id,
        items,
        discount,
        taxAndFees,
        applicableTaxes,
        additionalCharges,
        packageId,
        packageSnapshot,
        inclusionsSummary,
        exclusionsSummary,
        specialConditions,
        paymentTerms,
        cancellationTerms,
        reschedulingTerms,
        changeTerms,
        customerRequirements,
        notes,
        expiresAt,
        actorId: req.user.id
      });

      return sendSuccess(res, 200, 'Draft Service Proposal updated successfully.', { quotation: updated });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/quotations/:id/send
   * Send an existing DRAFT quotation to customer
   */
  static async sendQuotation(req, res, next) {
    try {
      const { id } = req.params;
      const sent = await QuotationService.sendQuotation(id, req.user.id);

      prisma.quotation.findUnique({
        where: { id: sent.id },
        include: QUOTATION_EMAIL_INCLUDE
      }).then((fullQuote) => {
        if (fullQuote) {
          emailNotificationService.sendQuotationCreatedAndSent({
            quotation: fullQuote,
            customer: fullQuote?.booking?.customer,
            coordinator: fullQuote?.createdBy || req.user,
            booking: fullQuote?.booking
          }).catch(() => {});
        }
      }).catch(() => {});

      return sendSuccess(res, 200, 'Service Proposal issued and sent to customer successfully.', { quotation: sent });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/quotations/:id/revise
   * Create a new revised version of an existing quotation
   */
  static async reviseQuotation(req, res, next) {
    try {
      const { id } = req.params;
      const {
        items,
        discount = 0,
        taxAndFees = 0,
        applicableTaxes,
        additionalCharges,
        packageId,
        packageSnapshot,
        inclusionsSummary,
        exclusionsSummary,
        specialConditions,
        paymentTerms,
        cancellationTerms,
        reschedulingTerms,
        changeTerms,
        customerRequirements,
        notes,
        expiresAt,
        revisionReason,
        status = 'SENT'
      } = req.body;

      if (!items || !Array.isArray(items) || items.length === 0) {
        throw new AppError('Items array cannot be empty.', 400);
      }

      const revised = await QuotationService.reviseQuotation({
        quotationId: id,
        items,
        discount,
        taxAndFees,
        applicableTaxes,
        additionalCharges,
        packageId,
        packageSnapshot,
        inclusionsSummary,
        exclusionsSummary,
        specialConditions,
        paymentTerms,
        cancellationTerms,
        reschedulingTerms,
        changeTerms,
        customerRequirements,
        notes,
        expiresAt,
        revisionReason,
        status,
        actorId: req.user.id
      });

      // Dispatch 6-Actor Category 4: Quotation Updated (Coordinator -> Customer)
      if (status === 'SENT') {
        prisma.quotation.findUnique({
          where: { id: revised.id },
          include: QUOTATION_EMAIL_INCLUDE
        }).then((fullRevised) => {
          if (fullRevised) {
            emailNotificationService.sendQuotationUpdated({
              quotation: fullRevised,
              customer: fullRevised?.booking?.customer,
              coordinator: fullRevised?.createdBy || req.user,
              booking: fullRevised?.booking
            }).catch(() => {});
          }
        }).catch(() => {});
      }

      return sendSuccess(res, 201, `Revised Service Proposal v${revised.version} created successfully.`, { quotation: revised });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/quotations
   * Customer gets all quotations for their bookings.
   * Coordinator/Admin/Finance gets all quotations with comprehensive metrics.
   */
  static async getQuotations(req, res, next) {
    try {
      const { status, bookingId, eventType, search } = req.query;
      const where = {};

      if (req.user.role === ROLES.CUSTOMER) {
        where.booking = { customerId: req.user.id };
      } else if (req.user.role !== ROLES.ADMIN_DIRECTOR) {
        if (!req.user.branchId) {
          throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
        }
        where.booking = { branchId: req.user.branchId };
      } else {
        if (bookingId) {
          where.bookingId = bookingId;
        }
      }

      if (status && status !== 'ALL') {
        where.status = status;
      }

      if (eventType && eventType !== 'ALL') {
        where.booking = {
          ...where.booking,
          eventType
        };
      }

      if (search && search.trim()) {
        const q = search.trim();
        where.OR = [
          { booking: { reference: { contains: q } } },
          { booking: { title: { contains: q } } },
          { booking: { customer: { fullName: { contains: q } } } },
          { notes: { contains: q } }
        ];
      }

      const quotations = await prisma.quotation.findMany({
        where,
        include: {
          lineItems: true,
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
              guestCount: true,
              budgetEstimate: true,
              theme: true,
              specialRequirements: true,
              status: true,
              package: {
                select: {
                  id: true,
                  name: true,
                  price: true,
                  inclusions: true,
                  exclusions: true,
                  items: {
                    include: {
                      service: { select: { id: true, name: true, category: true } }
                    }
                  }
                }
              },
              customer: {
                select: { id: true, fullName: true, email: true, phone: true }
              },
              assignedCoordinator: {
                select: { id: true, fullName: true, email: true, phone: true }
              },
              consultations: {
                select: {
                  id: true,
                  status: true,
                  method: true,
                  discussionSummary: true,
                  agreedDecisions: true,
                  customerVisibleNotes: true
                },
                orderBy: { scheduledStartTime: 'desc' },
                take: 3
              }
            }
          },
          createdBy: {
            select: { id: true, fullName: true, email: true, phone: true, role: true }
          },
          contracts: {
            select: { id: true, status: true, version: true, isFullyExecuted: true }
          }
        },
        orderBy: [{ createdAt: 'desc' }, { version: 'desc' }]
      });

      const bookingMap = new Map();
      for (const q of quotations) {
        if (q.booking?.id && !bookingMap.has(q.booking.id)) {
          bookingMap.set(q.booking.id, q.booking);
        }
      }
      if (bookingMap.size > 0) {
        await BookingExpiryScheduler.expireDueUnconfirmedBookingsForRecords(
          Array.from(bookingMap.values())
        ).catch(() => {});
        for (const q of quotations) {
          if (
            q.booking?.status === 'EXPIRED' &&
            ['DRAFT', 'SENT', 'CHANGE_REQUESTED', 'ACCEPTED'].includes(q.status)
          ) {
            q.status = 'EXPIRED';
          }
        }
      }

      // Calculate summary metrics for authorized coordinators/admins/finance
      const summaryMetrics = {
        total: quotations.length,
        draft: quotations.filter(q => q.status === 'DRAFT').length,
        sent: quotations.filter(q => q.status === 'SENT' && (!q.expiresAt || new Date(q.expiresAt) >= new Date())).length,
        changeRequested: quotations.filter(q => q.status === 'CHANGE_REQUESTED').length,
        accepted: quotations.filter(q => q.status === 'ACCEPTED' && q.booking?.status !== 'EXPIRED').length,
        rejected: quotations.filter(q => q.status === 'REJECTED').length,
        expired: quotations.filter(q => q.status === 'EXPIRED' || (q.expiresAt && new Date(q.expiresAt) < new Date() && q.status === 'SENT')).length
      };

      return sendSuccess(res, 200, 'Service Proposals retrieved successfully.', {
        count: quotations.length,
        summaryMetrics,
        quotations
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/quotations/:id
   */
  static async getQuotationById(req, res, next) {
    try {
      const { id } = req.params;

      const quotation = await prisma.quotation.findUnique({
        where: { id },
        include: {
          lineItems: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
              consultations: {
                select: {
                  id: true,
                  status: true,
                  method: true,
                  discussionSummary: true,
                  agreedDecisions: true,
                  customerVisibleNotes: true
                },
                orderBy: { scheduledStartTime: 'desc' }
              }
            }
          },
          createdBy: {
            select: { id: true, fullName: true, email: true, phone: true, role: true }
          },
          contracts: {
            select: { id: true, status: true, version: true, isFullyExecuted: true }
          }
        }
      });

      if (!quotation) {
        throw new AppError('Service Proposal not found.', 404);
      }

      // Check customer permission
      if (req.user.role === ROLES.CUSTOMER && quotation.booking.customerId !== req.user.id) {
        throw new AppError('Access denied: You do not have permission to view this Service Proposal.', 403);
      }

      // Check if proposal is expired
      const isExpired = quotation.expiresAt && new Date(quotation.expiresAt) < new Date() && quotation.status === 'SENT';

      // Fetch complete read-only version history for this booking
      const versionHistory = await prisma.quotation.findMany({
        where: { bookingId: quotation.bookingId },
        select: {
          id: true,
          reference: true,
          version: true,
          status: true,
          subtotal: true,
          discount: true,
          taxAndFees: true,
          totalAmount: true,
          initialPaymentRequired: true,
          finalPaymentDue: true,
          issuedAt: true,
          expiresAt: true,
          respondedAt: true,
          customerResponseNote: true,
          revisionReason: true,
          createdAt: true,
          createdBy: { select: { id: true, fullName: true, role: true } }
        },
        orderBy: { version: 'desc' }
      });

      const versionIds = versionHistory.map((v) => v.id);
      const auditLogs = versionIds.length
        ? await prisma.auditLog.findMany({
            where: { entity: 'Quotation', entityId: { in: versionIds } },
            include: {
              actor: { select: { id: true, fullName: true, role: true } }
            },
            orderBy: { timestamp: 'desc' }
          })
        : [];

      const versionById = new Map(versionHistory.map((v) => [v.id, v]));
      const auditHistory = auditLogs.map((log) => {
        const linkedVer = versionById.get(log.entityId);
        return {
          id: log.id,
          action: log.action,
          quotationId: log.entityId,
          version: linkedVer?.version || log.newState?.version || null,
          reference: linkedVer?.reference || log.newState?.reference || null,
          actor: log.actor || null,
          reason: log.reason || null,
          priorState: log.priorState || null,
          newState: log.newState || null,
          timestamp: log.timestamp
        };
      });

      return sendSuccess(res, 200, 'Service Proposal retrieved successfully.', {
        quotation: {
          ...quotation,
          isExpired,
          versionHistory,
          auditHistory
        }
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/quotations/:id/pdf
   * Stream downloadable A4 Quotation Proposal PDF
   */
  static async downloadQuotationPdf(req, res, next) {
    try {
      const { id } = req.params;

      const quotation = await prisma.quotation.findUnique({
        where: { id },
        include: {
          lineItems: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          },
          createdBy: { select: { id: true, fullName: true, email: true, phone: true, role: true } }
        }
      });

      if (!quotation) {
        throw new AppError('Service Proposal not found.', 404);
      }

      if (req.user.role === ROLES.CUSTOMER && quotation.booking.customerId !== req.user.id) {
        throw new AppError('Access denied: You do not have permission to download this Service Proposal.', 403);
      }

      const pdfBuffer = await QuotationPdfService.generateQuotationPdf(quotation);
      const quoteRef = quotation.reference || `QT-${quotation.booking?.reference || 'PROPOSAL'}-v${quotation.version || 1}`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${quoteRef}.pdf"`);
      return res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/quotations/booking/:bookingId
   */
  static async getBookingQuotations(req, res, next) {
    try {
      const { bookingId } = req.params;

      if (req.user.role === ROLES.CUSTOMER) {
        const booking = await prisma.booking.findUnique({
          where: { id: bookingId },
          select: { customerId: true }
        });
        if (!booking || booking.customerId !== req.user.id) {
          throw new AppError('Access denied: You do not have permission to view proposals for this booking.', 403);
        }
      }

      const quotations = await prisma.quotation.findMany({
        where: { bookingId },
        include: {
          lineItems: true,
          createdBy: { select: { id: true, fullName: true, role: true } },
          contracts: { select: { id: true, status: true, version: true, isFullyExecuted: true } }
        },
        orderBy: { version: 'desc' }
      });

      const versionIds = quotations.map((q) => q.id);
      const auditLogs = versionIds.length
        ? await prisma.auditLog.findMany({
            where: { entity: 'Quotation', entityId: { in: versionIds } },
            include: { actor: { select: { id: true, fullName: true, role: true } } },
            orderBy: { timestamp: 'desc' }
          })
        : [];

      return sendSuccess(res, 200, 'Booking Service Proposals retrieved successfully.', {
        count: quotations.length,
        quotations,
        auditHistory: auditLogs.map((log) => ({
          id: log.id,
          action: log.action,
          quotationId: log.entityId,
          version: log.newState?.version || null,
          actor: log.actor || null,
          reason: log.reason || null,
          newState: log.newState || null,
          timestamp: log.timestamp
        }))
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/quotations/:id/accept
   * Customer accepts quotation
   */
  static async acceptQuotation(req, res, next) {
    try {
      const { id } = req.params;
      const { note } = req.body;

      const updated = await QuotationService.acceptQuotation(id, req.user.id, note);

      // Dispatch 6-Actor Category 4: Quotation Accepted (Customer -> Coordinator) & Acceptance Confirmation (System -> Customer)
      prisma.quotation.findUnique({
        where: { id: updated.id },
        include: {
          lineItems: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      }).then((fullQuote) => {
        if (fullQuote) {
          emailNotificationService.sendQuotationAccepted({
            quotation: fullQuote,
            customer: fullQuote?.booking?.customer || req.user,
            coordinator: fullQuote?.booking?.assignedCoordinator,
            booking: fullQuote?.booking
          }).catch(() => {});
        }
      }).catch(() => {});

      // Automatically generate contract (and apply company signature if feature enabled).
      // Fire-and-forget: failure must NOT prevent the quotation acceptance API from succeeding.
      // Tests that call QuotationService.acceptQuotation directly are not affected.
      let autoContractResult = null;
      try {
        const ContractService = getContractService();
        autoContractResult = await ContractService.handleQuotationAcceptedContract({
          quotationId: updated.id,
          actorId: req.user.id
        });
      } catch (contractErr) {
        console.error('[acceptQuotation] Auto contract generation failed (non-fatal):', contractErr.message);
      }

      return sendSuccess(res, 200, 'Service Proposal accepted. Proceeding to contract preparation.', {
        quotation: updated,
        ...(autoContractResult ? {
          contract: {
            id: autoContractResult.id,
            contractCode: autoContractResult.contractCode,
            status: autoContractResult.status,
            companySignAppliedMethod: autoContractResult.companySignAppliedMethod || null
          }
        } : {})
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/quotations/:id/reject
   * Customer rejects quotation (optional reason) or requests changes (details required)
   */
  static async rejectQuotation(req, res, next) {
    try {
      const { id } = req.params;
      const { reason = '', requestChanges = true, changeDetails = null } = req.body;

      const updated = await QuotationService.rejectQuotation(
        id,
        req.user.id,
        reason,
        requestChanges,
        changeDetails
      );

      // Dispatch 6-Actor Category 4: Quotation Changes Requested / Rejected (Customer -> Coordinator)
      prisma.quotation.findUnique({
        where: { id: updated.id },
        include: {
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          },
          createdBy: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      }).then((fullQuote) => {
        if (fullQuote) {
          emailNotificationService.sendQuotationRejected({
            quotation: fullQuote,
            customer: fullQuote?.booking?.customer || req.user,
            coordinator: fullQuote?.booking?.assignedCoordinator || fullQuote?.createdBy,
            booking: fullQuote?.booking,
            feedback: updated.customerResponseNote || reason,
            requestChanges
          }).catch(() => {});
        }
      }).catch(() => {});

      const message = requestChanges
        ? 'Revision request submitted. Your coordinator has been notified.'
        : 'Service Proposal declined and recorded.';

      return sendSuccess(res, 200, message, { quotation: updated });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = QuotationController;

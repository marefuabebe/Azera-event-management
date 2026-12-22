const { Prisma } = require('@prisma/client');
const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');
const BookingWorkflowService = require('./bookingWorkflowService');

const VALID_SERVICE_CATEGORIES = new Set([
  'PHOTOGRAPHY',
  'CATERING',
  'DECORATION',
  'CLOTHING_RENTAL',
  'VENUE',
  'TRANSPORTATION',
  'SOUND_LIGHTING',
  'ENTERTAINMENT',
  'PLANNING_COORDINATION',
  'OTHER'
]);

const CATEGORY_ALIASES = {
  PLANNING: 'PLANNING_COORDINATION',
  COORDINATION: 'PLANNING_COORDINATION',
  AUDIO_VISUAL: 'SOUND_LIGHTING',
  LOGISTICS: 'TRANSPORTATION',
  SECURITY: 'OTHER',
  EVENT_SERVICE: 'OTHER'
};

/**
 * Quotation Management Service
 * Enforces versioned revisions, precise Prisma Decimal calculations,
 * duplicate package/service overlap protection, 50% / 50% payment splitting,
 * and customer acceptance rules.
 */
class QuotationService {
  static normalizeCategory(category) {
    if (!category) return null;
    const upper = String(category).trim().toUpperCase();
    const mapped = CATEGORY_ALIASES[upper] || upper;
    return VALID_SERVICE_CATEGORIES.has(mapped) ? mapped : 'OTHER';
  }

  static toDecimal(value, fieldLabel = 'Amount', { allowNegative = false } = {}) {
    if (value === undefined || value === null || value === '') {
      return new Prisma.Decimal(0);
    }
    const str = String(value).trim().replace(/,/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(str)) {
      throw new AppError(`${fieldLabel} must be a valid decimal number.`, 400);
    }
    const dec = new Prisma.Decimal(str).toDecimalPlaces(2);
    if (!allowNegative && dec.isNegative()) {
      throw new AppError(`${fieldLabel} cannot be negative.`, 400);
    }
    return dec;
  }

  static formatQuotationReference(bookingReference, version = 1) {
    const cleanRef = bookingReference || 'PROPOSAL';
    return `QT-${cleanRef}-v${version || 1}`;
  }

  static validateExpiryDate(expiresAt, booking, status = 'SENT') {
    const now = new Date();
    const defaultExpiry = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    let finalExpiry = expiresAt ? new Date(expiresAt) : defaultExpiry;

    if (isNaN(finalExpiry.getTime())) {
      throw new AppError('Invalid Service Proposal expiry date provided.', 400);
    }

    // Set end-of-day in EAT (+03:00 -> 20:59:59 UTC) when date-only string YYYY-MM-DD is supplied
    if (typeof expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expiresAt.trim())) {
      finalExpiry = new Date(`${expiresAt.trim()}T23:59:59.000+03:00`);
    }

    if (expiresAt && status === 'SENT') {
      const todayEAT = BookingWorkflowService.getEATDateString(now);
      const expiryEAT = BookingWorkflowService.getEATDateString(finalExpiry);
      if (todayEAT && expiryEAT && expiryEAT < todayEAT) {
        throw new AppError('Service Proposal expiry date cannot be in the past.', 400);
      }
      if (booking?.preferredDate) {
        const eventEAT = BookingWorkflowService.getEATDateString(booking.preferredDate);
        if (eventEAT && expiryEAT && expiryEAT > eventEAT) {
          throw new AppError(
            `Service Proposal expiry date (${expiryEAT}) cannot be after the scheduled event date (${eventEAT}).`,
            400
          );
        }
      }
    } else if (!expiresAt && booking?.preferredDate) {
      const eventDate = new Date(booking.preferredDate);
      if (!isNaN(eventDate.getTime()) && finalExpiry > eventDate && eventDate > now) {
        finalExpiry = new Date(eventDate.getTime() - 24 * 60 * 60 * 1000);
        if (finalExpiry < now) {
          finalExpiry = eventDate;
        }
      }
    }

    return finalExpiry;
  }

  static async validateCatalogItems(items = [], booking = {}, tx) {
    const serviceIds = new Set();
    const packageIds = new Set();
    for (const item of items) {
      if (!item) continue;
      if (item.itemType === 'PACKAGE' || item.packageId) {
        if (item.itemType === 'PACKAGE' && !item.packageId) {
          throw new AppError('Select an active package before adding it to a Service Proposal.', 400);
        }
        if (item.packageId) packageIds.add(item.packageId);
        for (const service of Array.isArray(item.includedServices) ? item.includedServices : []) {
          const serviceId = service?.serviceId || service?.id;
          if (serviceId) serviceIds.add(serviceId);
        }
      } else if (item.serviceRef) {
        serviceIds.add(item.serviceRef);
      }
    }

    let categoryId = booking?.eventCategoryId;
    if (!categoryId && (serviceIds.size || packageIds.size) && booking?.eventType) {
      const category = await tx.eventCategory.findFirst({
        where: { eventType: booking.eventType },
        select: { id: true }
      });
      categoryId = category?.id;
    }

    if ((serviceIds.size || packageIds.size) && !categoryId) {
      throw new AppError('Select an event category before adding catalog services to a Service Proposal.', 400);
    }

    if (serviceIds.size) {
      const activeServices = await tx.service.findMany({
        where: {
          id: { in: [...serviceIds] },
          isPublished: true,
          eventCategories: { some: { eventCategoryId: categoryId } }
        },
        select: { id: true }
      });
      if (activeServices.length !== serviceIds.size) {
        throw new AppError('Service proposals can include only active services assigned to the booking category.', 400);
      }
    }

    if (packageIds.size) {
      const activePackages = await tx.package.findMany({
        where: {
          id: { in: [...packageIds] },
          isPublished: true,
          eventType: booking.eventType,
          items: {
            some: {
              service: {
                isPublished: true,
                eventCategories: { some: { eventCategoryId: categoryId } }
              }
            },
            every: {
              service: {
                isPublished: true,
                eventCategories: { some: { eventCategoryId: categoryId } }
              }
            }
          }
        },
        select: { id: true }
      });
      if (activePackages.length !== packageIds.size) {
        throw new AppError('Service proposals can include only active packages for the booking category.', 400);
      }
    }
  }

  /**
   * Prevent duplicate service billing across standalone catalog items and curated packages.
   */
  static async validateNoServiceOverlaps(items = [], tx = null) {
    const seenPackageIds = new Set();
    const seenServiceRefs = new Set();
    const seenCustomTitles = new Set();

    const packageIdsToResolve = [];
    for (const item of items) {
      const isPkg = item.itemType === 'PACKAGE' || Boolean(item.packageId);
      if (isPkg && item.packageId) {
        if (seenPackageIds.has(item.packageId)) {
          throw new AppError(
            `Duplicate package "${item.serviceTitle}": this curated package is already included in the Service Proposal.`,
            400
          );
        }
        seenPackageIds.add(item.packageId);
        packageIdsToResolve.push(item.packageId);
      }
    }

    const dbPackageServicesMap = new Map();
    if (packageIdsToResolve.length > 0 && tx?.package?.findMany) {
      const pkgs = await tx.package.findMany({
        where: { id: { in: packageIdsToResolve } },
        include: {
          items: {
            include: {
              service: { select: { id: true, name: true, category: true } }
            }
          }
        }
      });
      for (const pkg of pkgs) {
        dbPackageServicesMap.set(
          pkg.id,
          (pkg.items || [])
            .map((pi) => ({
              serviceId: pi.serviceId || pi.service?.id,
              name: pi.service?.name || '',
              category: pi.service?.category || null,
              quantity: pi.quantity || 1
            }))
            .filter((s) => s.serviceId || s.name)
        );
      }
    }

    const coveredServicesById = new Map();
    const coveredServicesByName = new Map();

    for (const item of items) {
      const isPkg = item.itemType === 'PACKAGE' || Boolean(item.packageId);
      if (!isPkg) continue;

      const resolvedIncluded =
        Array.isArray(item.includedServices) && item.includedServices.length > 0
          ? item.includedServices
          : (dbPackageServicesMap.get(item.packageId) || []);

      for (const inc of resolvedIncluded) {
        const sid = inc?.serviceId || inc?.id;
        const sname = (inc?.name || inc?.serviceTitle || '').trim().toLowerCase();
        if (sid) coveredServicesById.set(sid, item.serviceTitle || 'Curated Package');
        if (sname) coveredServicesByName.set(sname, item.serviceTitle || 'Curated Package');
      }
    }

    for (const item of items) {
      const isPkg = item.itemType === 'PACKAGE' || Boolean(item.packageId);
      if (isPkg) continue;

      const cleanTitle = String(item.serviceTitle || '').trim();
      const lowerTitle = cleanTitle.toLowerCase();

      if (item.serviceRef) {
        if (seenServiceRefs.has(item.serviceRef)) {
          throw new AppError(
            `Duplicate service "${cleanTitle}": adjust its quantity instead of adding duplicate charges.`,
            400
          );
        }
        seenServiceRefs.add(item.serviceRef);

        if (coveredServicesById.has(item.serviceRef)) {
          throw new AppError(
            `Overlapping service charge detected: "${cleanTitle}" is already included inside "${coveredServicesById.get(item.serviceRef)}". Remove the individual line item to avoid double billing.`,
            400
          );
        }
      } else if (lowerTitle) {
        if (seenCustomTitles.has(lowerTitle)) {
          throw new AppError(
            `Duplicate line item "${cleanTitle}": adjust quantity rather than duplicating the same service.`,
            400
          );
        }
        seenCustomTitles.add(lowerTitle);
      }

      if (lowerTitle && coveredServicesByName.has(lowerTitle)) {
        throw new AppError(
          `Overlapping service charge detected: "${cleanTitle}" is already included inside "${coveredServicesByName.get(lowerTitle)}". Remove the individual line item to avoid double billing.`,
          400
        );
      }
    }
  }

  /**
   * Helper to compute line items and financial totals with Decimal precision
   */
  static computeTotals(items, discount = 0, taxAndFees = 0, pricingBreakdown = {}) {
    if (!items || !Array.isArray(items) || items.length === 0) {
      throw new AppError('Service Proposal must have at least one line item.', 400);
    }

    let subtotal = new Prisma.Decimal(0);
    const preparedLineItems = items.map((item) => {
      const qtyRaw = String(item.quantity ?? '').trim();
      if (!/^\d+(\.\d{1,3})?$/.test(qtyRaw)) {
        throw new AppError(`Invalid quantity for line item "${item.serviceTitle || 'Service'}". Use a positive number with up to three decimals.`, 400);
      }
      const qty = new Prisma.Decimal(qtyRaw);
      if (qty.lessThanOrEqualTo(0)) {
        throw new AppError(`Invalid quantity for line item "${item.serviceTitle || 'Service'}". Must be greater than zero.`, 400);
      }

      if (item.unitPrice === undefined || item.unitPrice === null || String(item.unitPrice).trim() === '') {
        throw new AppError(`Invalid unit price for line item "${item.serviceTitle || 'Service'}". Must be non-negative.`, 400);
      }
      let unitPrice;
      try {
        unitPrice = this.toDecimal(item.unitPrice, `Unit price for "${item.serviceTitle || 'Service'}"`);
      } catch {
        throw new AppError(`Invalid unit price for line item "${item.serviceTitle || 'Service'}". Must be non-negative.`, 400);
      }

      const lineTotal = unitPrice.mul(qty).toDecimalPlaces(2);
      subtotal = subtotal.add(lineTotal).toDecimalPlaces(2);

      const isPkg = item.itemType === 'PACKAGE' || Boolean(item.packageId);

      // Preserve deliveryMethod & separate inclusions/deliverables cleanly without breaking existing schema
      const rawDelivery = item.deliveryMethod ? String(item.deliveryMethod).trim() : '';
      const rawInclusions = item.inclusions ? String(item.inclusions).trim() : '';
      const rawDeliverables = item.deliverables ? String(item.deliverables).trim() : '';
      let mergedDeliverables = rawDeliverables;
      if (rawInclusions && rawDeliverables && !rawDeliverables.includes(rawInclusions)) {
        mergedDeliverables = `Inclusions: ${rawInclusions}\nDeliverables: ${rawDeliverables}`;
      } else if (rawInclusions && !rawDeliverables) {
        mergedDeliverables = `Inclusions: ${rawInclusions}`;
      }

      const rawNotes = item.notes ? String(item.notes).replace(/^\[Delivery:\s*[^\]]+\]\s*/i, '').trim() : '';
      let mergedNotes = rawNotes;
      if (rawDelivery) {
        mergedNotes = rawNotes ? `[Delivery: ${rawDelivery}] ${rawNotes}` : `[Delivery: ${rawDelivery}]`;
      }
      if (mergedNotes.length > 190) {
        mergedNotes = mergedNotes.slice(0, 190);
      }

      const lineDiscount = this.toDecimal(item.discount || 0, 'Line item discount');
      if (lineDiscount.greaterThan(0)) {
        throw new AppError('Per-line discounts are not supported. Use the approved proposal-level discount.', 400);
      }

      return {
        itemType: item.itemType || (isPkg ? 'PACKAGE' : (item.serviceRef ? 'SERVICE' : 'CUSTOM')),
        packageId: item.packageId || null,
        serviceTitle: String(item.serviceTitle || 'Service Item').trim(),
        category: this.normalizeCategory(item.category),
        description: item.description ? String(item.description).trim() : null,
        deliverables: mergedDeliverables || null,
        includedServices: Array.isArray(item.includedServices) && item.includedServices.length > 0
          ? item.includedServices
          : null,
        quantity: qty,
        unitPrice,
        lineTotal,
        discount: lineDiscount,
        specialConditions: item.specialConditions ? String(item.specialConditions).trim() : null,
        exclusions: item.exclusions ? String(item.exclusions).trim() : null,
        serviceRef: item.serviceRef || null,
        isPartnerConfirmed: Boolean(item.isPartnerConfirmed),
        notes: mergedNotes || null
      };
    });

    const discountDec = this.toDecimal(discount, 'Discount');
    if (discountDec.greaterThan(subtotal)) {
      throw new AppError('Approved discount cannot exceed the services subtotal.', 400);
    }

    const hasSplitCharges =
      pricingBreakdown &&
      (pricingBreakdown.applicableTaxes !== undefined || pricingBreakdown.additionalCharges !== undefined);

    const applicableTaxesDec = hasSplitCharges
      ? this.toDecimal(pricingBreakdown.applicableTaxes ?? 0, 'Applicable taxes')
      : new Prisma.Decimal(0);
    const additionalChargesDec = hasSplitCharges
      ? this.toDecimal(pricingBreakdown.additionalCharges ?? 0, 'Additional charges')
      : this.toDecimal(taxAndFees ?? 0, 'Taxes and fees');
    const taxAndFeesDec = applicableTaxesDec.add(additionalChargesDec).toDecimalPlaces(2);

    const totalAmount = subtotal.sub(discountDec).add(taxAndFeesDec).toDecimalPlaces(2);

    if (totalAmount.lessThanOrEqualTo(0)) {
      throw new AppError('Total Service Proposal amount must be greater than zero.', 400);
    }

    // Standard Eventora / Azra rule: 50% initial payment before event, 50% final payment due after event completion
    const initialPaymentRequired = totalAmount.mul(new Prisma.Decimal('0.5')).toDecimalPlaces(2);
    const finalPaymentDue = totalAmount.sub(initialPaymentRequired).toDecimalPlaces(2);

    return {
      preparedLineItems,
      subtotal,
      discountDec,
      applicableTaxesDec,
      additionalChargesDec,
      taxAndFeesDec,
      totalAmount,
      initialPaymentRequired,
      finalPaymentDue
    };
  }

  /**
   * Create a new quotation for a booking (either DRAFT or SENT).
   * Auto-increments version and preserves earlier versions.
   */
  static async createQuotation({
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
    status = 'SENT',
    createdById
  }) {
    return await prisma.$transaction(async (tx) => {
      // 1. Validate booking exists
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { customer: true, assignedCoordinator: true }
      });

      if (!booking) {
        throw new AppError('Booking request not found.', 404);
      }

      BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(booking, 'create a service proposal');

      // 2. Enforce no duplicate/overlapping package-service charges
      await this.validateCatalogItems(items, booking, tx);
      await this.validateNoServiceOverlaps(items, tx);

      // 3. Compute decimal-safe totals
      const {
        preparedLineItems,
        subtotal,
        discountDec,
        applicableTaxesDec,
        additionalChargesDec,
        taxAndFeesDec,
        totalAmount,
        initialPaymentRequired,
        finalPaymentDue
      } = this.computeTotals(items, discount, taxAndFees, { applicableTaxes, additionalCharges });

      // 4. Find highest existing version for this booking
      const latestQuote = await tx.quotation.findFirst({
        where: { bookingId },
        orderBy: { version: 'desc' }
      });

      if (latestQuote?.status === 'ACCEPTED') {
        throw new AppError(
          'An accepted Service Proposal already exists for this booking and is locked. Use the contract workflow or create an amendment instead.',
          400
        );
      }

      const nextVersion = latestQuote ? latestQuote.version + 1 : 1;
      const reference = this.formatQuotationReference(booking.reference, nextVersion);

      // 5. If sending, supersede any prior active draft or sent quotation
      if (status === 'SENT') {
        if (latestQuote && ['DRAFT', 'SENT', 'CHANGE_REQUESTED', 'REJECTED', 'EXPIRED'].includes(latestQuote.status)) {
          await tx.quotation.update({
            where: { id: latestQuote.id },
            data: { status: 'SUPERSEDED' }
          });
        }
      }

      const finalExpiry = this.validateExpiryDate(expiresAt, booking, status);
      const isShortLead = BookingWorkflowService.isWithinInitialPaymentCutoffWindow(booking.preferredDate);
      const deadlineInfo = BookingWorkflowService.getInitialPaymentDeadlineEAT(booking.preferredDate);
      const defaultPaymentTerms = isShortLead
        ? 'Short-Lead Rush Policy (<7 days before event): Verified 50% initial payment is required immediately after both parties physically sign the master service contract and strictly before official booking confirmation and the event date. Remaining 50% final balance is payable after contracted services are completed.'
        : `Initial 50% payment is due after both parties physically sign the contract and must be verified no later than ${deadlineInfo?.deadlineDayEAT ? `${deadlineInfo.deadlineDayEAT} (7 calendar days before the event date)` : '7 calendar days before the event date'}. Remaining 50% balance is payable after contracted services are completed.`;

      const quotation = await tx.quotation.create({
        data: {
          bookingId,
          reference,
          version: nextVersion,
          status,
          issuedAt: status === 'SENT' ? new Date() : null,
          subtotal,
          discount: discountDec,
          applicableTaxes: applicableTaxesDec,
          additionalCharges: additionalChargesDec,
          taxAndFees: taxAndFeesDec,
          totalAmount,
          initialPaymentRequired,
          finalPaymentDue,
          currency: 'ETB',
          packageId: packageId || null,
          packageSnapshot: packageSnapshot || null,
          inclusionsSummary: inclusionsSummary || null,
          exclusionsSummary: exclusionsSummary || null,
          specialConditions: specialConditions || null,
          paymentTerms: paymentTerms || defaultPaymentTerms,
          cancellationTerms: cancellationTerms || null,
          reschedulingTerms: reschedulingTerms || null,
          changeTerms: changeTerms || null,
          customerRequirements: customerRequirements || booking.specialRequirements || null,
          notes: notes || null,
          expiresAt: finalExpiry,
          createdById,
          lineItems: {
            create: preparedLineItems
          }
        },
        include: {
          lineItems: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          },
          createdBy: { select: { id: true, fullName: true, role: true } }
        }
      });

      // 6. Update booking status and notify customer if SENT
      if (status === 'SENT') {
        await tx.booking.update({
          where: { id: bookingId },
          data: { status: 'QUOTATION_SENT' }
        });

        await tx.bookingStatusHistory.create({
          data: {
            bookingId,
            previousStatus: booking.status,
            newStatus: 'QUOTATION_SENT',
            changedById: createdById,
            reason: `Service Proposal v${nextVersion} prepared and issued to customer.`
          }
        });

        // Instant in-app notification to the customer
        await tx.notification.create({
          data: {
            recipientId: booking.customerId,
            title: 'New Service Proposal Issued',
            message: `A formal Service Proposal (${reference}) for "${booking.title}" has been issued. Total: ${totalAmount.toNumber().toLocaleString()} ETB. Valid until ${finalExpiry.toLocaleDateString()}.`,
            type: 'QUOTATION',
            link: '/portal/quotations'
          }
        });

        // Audit Log
        await tx.auditLog.create({
          data: {
            actorId: createdById,
            action: 'QUOTATION_ISSUED',
            entity: 'Quotation',
            entityId: quotation.id,
            newState: {
              reference,
              version: nextVersion,
              totalAmount: totalAmount.toNumber(),
              currency: 'ETB',
              status: 'SENT'
            },
            reason: `Issued Service Proposal ${reference} for booking ${booking.reference}`
          }
        });
      } else {
        // DRAFT status: move booking to QUOTATION_IN_PROGRESS if REQUESTED or UNDER_REVIEW
        if (['REQUESTED', 'UNDER_REVIEW'].includes(booking.status)) {
          await tx.booking.update({
            where: { id: bookingId },
            data: { status: 'QUOTATION_IN_PROGRESS' }
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: createdById,
            action: 'QUOTATION_DRAFT_CREATED',
            entity: 'Quotation',
            entityId: quotation.id,
            newState: {
              reference,
              version: nextVersion,
              totalAmount: totalAmount.toNumber(),
              currency: 'ETB',
              status: 'DRAFT'
            },
            reason: `Saved draft Service Proposal ${reference} for booking ${booking.reference}`
          }
        });
      }

      return quotation;
    });
  }

  /**
   * Update an existing DRAFT quotation
   */
  static async updateDraftQuotation({
    id,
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
    actorId
  }) {
    return await prisma.$transaction(async (tx) => {
      const quote = await tx.quotation.findUnique({
        where: { id },
        include: { booking: true }
      });

      if (!quote) {
        throw new AppError('Service Proposal not found.', 404);
      }

      if (quote.status !== 'DRAFT') {
        throw new AppError(`Cannot directly edit Service Proposal in status "${quote.status}". Issued proposals must be updated via the revision workflow.`, 400);
      }

      BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(quote.booking, 'update draft service proposal');
      await this.validateCatalogItems(items, quote.booking, tx);
      await this.validateNoServiceOverlaps(items, tx);

      const {
        preparedLineItems,
        subtotal,
        discountDec,
        applicableTaxesDec,
        additionalChargesDec,
        taxAndFeesDec,
        totalAmount,
        initialPaymentRequired,
        finalPaymentDue
      } = this.computeTotals(items, discount, taxAndFees, { applicableTaxes, additionalCharges });

      const finalExpiry = expiresAt ? this.validateExpiryDate(expiresAt, quote.booking, 'DRAFT') : quote.expiresAt;

      // Remove existing line items and recreate with updated rows
      await tx.quotationLineItem.deleteMany({
        where: { quotationId: id }
      });

      const updated = await tx.quotation.update({
        where: { id },
        data: {
          subtotal,
          discount: discountDec,
          applicableTaxes: applicableTaxesDec,
          additionalCharges: additionalChargesDec,
          taxAndFees: taxAndFeesDec,
          totalAmount,
          initialPaymentRequired,
          finalPaymentDue,
          packageId: packageId !== undefined ? (packageId || null) : quote.packageId,
          packageSnapshot: packageSnapshot !== undefined ? (packageSnapshot || null) : quote.packageSnapshot,
          inclusionsSummary: inclusionsSummary !== undefined ? (inclusionsSummary || null) : quote.inclusionsSummary,
          exclusionsSummary: exclusionsSummary !== undefined ? (exclusionsSummary || null) : quote.exclusionsSummary,
          specialConditions: specialConditions !== undefined ? (specialConditions || null) : quote.specialConditions,
          paymentTerms: paymentTerms !== undefined ? paymentTerms : quote.paymentTerms,
          cancellationTerms: cancellationTerms !== undefined ? (cancellationTerms || null) : quote.cancellationTerms,
          reschedulingTerms: reschedulingTerms !== undefined ? (reschedulingTerms || null) : quote.reschedulingTerms,
          changeTerms: changeTerms !== undefined ? (changeTerms || null) : quote.changeTerms,
          customerRequirements: customerRequirements !== undefined ? (customerRequirements || null) : quote.customerRequirements,
          notes: notes !== undefined ? notes : quote.notes,
          expiresAt: finalExpiry,
          lineItems: {
            create: preparedLineItems
          }
        },
        include: {
          lineItems: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'QUOTATION_DRAFT_UPDATED',
          entity: 'Quotation',
          entityId: id,
          priorState: {
            version: quote.version,
            status: quote.status,
            totalAmount: quote.totalAmount !== undefined ? Number(quote.totalAmount) : undefined
          },
          newState: {
            version: quote.version,
            status: 'DRAFT',
            totalAmount: totalAmount.toNumber()
          },
          reason: `Updated draft Service Proposal v${quote.version}`
        }
      });

      return updated;
    });
  }

  /**
   * Send an existing DRAFT quotation to customer
   */
  static async sendQuotation(id, actorId) {
    return await prisma.$transaction(async (tx) => {
      const quote = await tx.quotation.findUnique({
        where: { id },
        include: {
          booking: {
            include: { customer: true }
          },
          lineItems: true
        }
      });

      if (!quote) {
        throw new AppError('Service Proposal not found.', 404);
      }

      if (quote.status !== 'DRAFT') {
        throw new AppError(`Service Proposal is not in DRAFT status (current status: ${quote.status}).`, 400);
      }

      BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(quote.booking, 'send service proposal');

      if (tx.quotation?.findFirst) {
        const acceptedOther = await tx.quotation.findFirst({
          where: { bookingId: quote.bookingId, id: { not: id }, status: 'ACCEPTED' }
        });
        if (acceptedOther?.status === 'ACCEPTED') {
          throw new AppError(
            `Cannot send Service Proposal: version v${acceptedOther.version} is already accepted and locked for contract generation.`,
            400
          );
        }
      }

      if (!quote.lineItems || quote.lineItems.length === 0) {
        throw new AppError('Cannot send Service Proposal without service line items.', 400);
      }
      await this.validateCatalogItems(quote.lineItems, quote.booking, tx);

      if (quote.expiresAt && new Date(quote.expiresAt) < new Date()) {
        throw new AppError('Cannot send an already expired draft Service Proposal. Please extend its expiry date first.', 400);
      }

      // Supersede any other active quotation for this booking
      await tx.quotation.updateMany({
        where: {
          bookingId: quote.bookingId,
          id: { not: id },
          status: { in: ['SENT', 'CHANGE_REQUESTED', 'REJECTED', 'EXPIRED'] }
        },
        data: { status: 'SUPERSEDED' }
      });

      const reference = quote.reference || this.formatQuotationReference(quote.booking?.reference, quote.version);
      const issuedAt = new Date();

      const updated = await tx.quotation.update({
        where: { id },
        data: {
          reference,
          status: 'SENT',
          issuedAt,
          updatedAt: issuedAt
        },
        include: {
          lineItems: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          }
        }
      });

      // Keep booking/contract/payment statuses independent: only update pre-contract booking workflow states
      const preContractBookingStates = [
        'REQUESTED',
        'UNDER_REVIEW',
        'NEEDS_INFORMATION',
        'SERVICE_CHECK',
        'PARTNER_CONFIRMATION_PENDING',
        'QUOTATION_IN_PROGRESS',
        'QUOTATION_SENT',
        'CHANGES_REQUESTED'
      ];
      if (!quote.booking?.status || preContractBookingStates.includes(quote.booking.status)) {
        await tx.booking.update({
          where: { id: quote.bookingId },
          data: { status: 'QUOTATION_SENT' }
        });

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: quote.bookingId,
            previousStatus: quote.booking.status,
            newStatus: 'QUOTATION_SENT',
            changedById: actorId,
            reason: `Service Proposal ${reference} sent to customer.`
          }
        });
      }

      // Notify customer
      await tx.notification.create({
        data: {
          recipientId: quote.booking.customerId,
          title: 'Service Proposal Ready for Review',
          message: `Your Service Proposal (${reference}) for "${quote.booking.title}" is ready. Total: ${Number(quote.totalAmount).toLocaleString()} ETB.`,
          type: 'QUOTATION',
          link: '/portal/quotations'
        }
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'QUOTATION_SENT',
          entity: 'Quotation',
          entityId: id,
          newState: { reference, status: 'SENT', version: quote.version, totalAmount: Number(quote.totalAmount) },
          reason: `Sent draft Service Proposal ${reference} to customer`
        }
      });

      return updated;
    });
  }

  /**
   * Create a revised quotation version from an existing quotation
   */
  static async reviseQuotation({
    quotationId,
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
    revisionReason = '',
    status = 'SENT',
    actorId
  }) {
    return await prisma.$transaction(async (tx) => {
      const originalQuote = await tx.quotation.findUnique({
        where: { id: quotationId },
        include: {
          booking: {
            include: { customer: true }
          }
        }
      });

      if (!originalQuote) {
        throw new AppError('Original Service Proposal not found.', 404);
      }

      if (originalQuote.status === 'ACCEPTED') {
        throw new AppError('Cannot revise an accepted Service Proposal. Accepted terms are locked for contract generation.', 400);
      }

      if (tx.quotation?.findFirst) {
        const acceptedOther = await tx.quotation.findFirst({
          where: { bookingId: originalQuote.bookingId, status: 'ACCEPTED' }
        });
        if (acceptedOther?.status === 'ACCEPTED') {
          throw new AppError(
            `Cannot create revision: Service Proposal v${acceptedOther.version} is already accepted and locked for contract generation.`,
            400
          );
        }
      }

      BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(originalQuote.booking, 'revise service proposal');
      await this.validateCatalogItems(items, originalQuote.booking, tx);
      await this.validateNoServiceOverlaps(items, tx);

      // Mark original quotation as SUPERSEDED
      await tx.quotation.update({
        where: { id: quotationId },
        data: { status: 'SUPERSEDED' }
      });

      // Also supersede any other active drafts or sent quotes for this booking
      await tx.quotation.updateMany({
        where: {
          bookingId: originalQuote.bookingId,
          id: { not: quotationId },
          status: { in: ['DRAFT', 'SENT', 'CHANGE_REQUESTED', 'REJECTED', 'EXPIRED'] }
        },
        data: { status: 'SUPERSEDED' }
      });

      // Compute new totals
      const {
        preparedLineItems,
        subtotal,
        discountDec,
        applicableTaxesDec,
        additionalChargesDec,
        taxAndFeesDec,
        totalAmount,
        initialPaymentRequired,
        finalPaymentDue
      } = this.computeTotals(items, discount, taxAndFees, { applicableTaxes, additionalCharges });

      // Determine next version number
      const highestVersionQuote = await tx.quotation.findFirst({
        where: { bookingId: originalQuote.bookingId },
        orderBy: { version: 'desc' }
      });
      const nextVersion = (highestVersionQuote ? highestVersionQuote.version : originalQuote.version) + 1;
      const reference = this.formatQuotationReference(originalQuote.booking?.reference, nextVersion);

      const cleanNotes = notes !== undefined ? notes : (originalQuote.notes || null);
      const finalExpiry = expiresAt
        ? this.validateExpiryDate(expiresAt, originalQuote.booking, status)
        : (originalQuote.expiresAt && originalQuote.expiresAt > new Date()
            ? originalQuote.expiresAt
            : this.validateExpiryDate(null, originalQuote.booking, status));

      const newQuote = await tx.quotation.create({
        data: {
          bookingId: originalQuote.bookingId,
          reference,
          version: nextVersion,
          status,
          issuedAt: status === 'SENT' ? new Date() : null,
          subtotal,
          discount: discountDec,
          applicableTaxes: applicableTaxesDec,
          additionalCharges: additionalChargesDec,
          taxAndFees: taxAndFeesDec,
          totalAmount,
          initialPaymentRequired,
          finalPaymentDue,
          currency: 'ETB',
          packageId: packageId !== undefined ? (packageId || null) : originalQuote.packageId,
          packageSnapshot: packageSnapshot !== undefined ? (packageSnapshot || null) : originalQuote.packageSnapshot,
          inclusionsSummary: inclusionsSummary !== undefined ? (inclusionsSummary || null) : originalQuote.inclusionsSummary,
          exclusionsSummary: exclusionsSummary !== undefined ? (exclusionsSummary || null) : originalQuote.exclusionsSummary,
          specialConditions: specialConditions !== undefined ? (specialConditions || null) : originalQuote.specialConditions,
          paymentTerms: paymentTerms || originalQuote.paymentTerms,
          cancellationTerms: cancellationTerms !== undefined ? (cancellationTerms || null) : originalQuote.cancellationTerms,
          reschedulingTerms: reschedulingTerms !== undefined ? (reschedulingTerms || null) : originalQuote.reschedulingTerms,
          changeTerms: changeTerms !== undefined ? (changeTerms || null) : originalQuote.changeTerms,
          customerRequirements: customerRequirements !== undefined ? (customerRequirements || null) : originalQuote.customerRequirements,
          revisionReason: revisionReason ? String(revisionReason).trim() : null,
          notes: cleanNotes,
          expiresAt: finalExpiry,
          createdById: actorId,
          lineItems: {
            create: preparedLineItems
          }
        },
        include: {
          lineItems: true,
          booking: {
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          },
          createdBy: { select: { id: true, fullName: true, role: true } }
        }
      });

      if (status === 'SENT') {
        await tx.booking.update({
          where: { id: originalQuote.bookingId },
          data: { status: 'QUOTATION_SENT' }
        });

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: originalQuote.bookingId,
            previousStatus: originalQuote.booking.status,
            newStatus: 'QUOTATION_SENT',
            changedById: actorId,
            reason: `Revised Service Proposal ${reference} issued: ${revisionReason || 'Updated services and pricing'}`
          }
        });

        // Notify customer
        await tx.notification.create({
          data: {
            recipientId: originalQuote.booking.customerId,
            title: 'Revised Service Proposal Issued',
            message: `A revised Service Proposal (${reference}) is ready for "${originalQuote.booking.title}". ${revisionReason ? `Note: ${revisionReason}` : ''} Total: ${totalAmount.toNumber().toLocaleString()} ETB.`,
            type: 'QUOTATION',
            link: '/portal/quotations'
          }
        });
      }

      // Audit Log
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'QUOTATION_REVISED',
          entity: 'Quotation',
          entityId: newQuote.id,
          priorState: { originalId: quotationId, originalVersion: originalQuote.version },
          newState: { reference, version: nextVersion, status, totalAmount: totalAmount.toNumber() },
          reason: revisionReason || 'Created revised Service Proposal version'
        }
      });

      return newQuote;
    });
  }

  /**
   * Customer accepts a specific quotation version.
   */
  static async acceptQuotation(quotationId, customerId, feedbackNote = '') {
    return await prisma.$transaction(async (tx) => {
      const quote = await tx.quotation.findUnique({
        where: { id: quotationId },
        include: {
          booking: {
            include: {
              customer: true,
              assignedCoordinator: true
            }
          }
        }
      });

      if (!quote) {
        throw new AppError('Service Proposal not found.', 404);
      }

      if (quote.booking.customerId !== customerId) {
        throw new AppError('Unauthorized: You can only respond to your own Service Proposals.', 403);
      }

      if (quote.status !== 'SENT') {
        throw new AppError(`Cannot accept Service Proposal with status '${quote.status}'. Only active 'SENT' proposals can be accepted.`, 400);
      }

      // Check if proposal has expired
      if (quote.expiresAt && new Date(quote.expiresAt) < new Date()) {
        throw new AppError('This Service Proposal has expired and can no longer be accepted. Please request a refreshed proposal from your coordinator.', 400);
      }

      const respondedAt = new Date();
      const updatedQuote = await tx.quotation.update({
        where: { id: quotationId },
        data: {
          status: 'ACCEPTED',
          customerResponseNote: feedbackNote && String(feedbackNote).trim() ? String(feedbackNote).trim() : null,
          respondedAt
        },
        include: {
          lineItems: true,
          booking: true
        }
      });

      // Keep quotation, contract, booking, and payment statuses independent:
      // accepting quotation records acceptance & moves pre-contract booking to QUOTATION_ACCEPTED (never auto-confirms)
      const preContractStatuses = [
        'REQUESTED',
        'UNDER_REVIEW',
        'NEEDS_INFORMATION',
        'SERVICE_CHECK',
        'PARTNER_CONFIRMATION_PENDING',
        'QUOTATION_IN_PROGRESS',
        'QUOTATION_SENT',
        'CHANGES_REQUESTED'
      ];
      if (!quote.booking?.status || preContractStatuses.includes(quote.booking.status)) {
        await tx.booking.update({
          where: { id: quote.bookingId },
          data: { status: 'QUOTATION_ACCEPTED' }
        });

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: quote.bookingId,
            previousStatus: quote.booking.status,
            newStatus: 'QUOTATION_ACCEPTED',
            changedById: customerId,
            reason: `Customer accepted Service Proposal v${quote.version}. ${feedbackNote ? `Note: ${feedbackNote}` : ''}`
          }
        });
      }

      // Notify Coordinator(s) (assigned coordinator and proposal author if distinct)
      const recipientIds = [...new Set([quote.booking.assignedCoordinatorId, quote.createdById].filter(Boolean))];
      for (const recipientId of recipientIds) {
        await tx.notification.create({
          data: {
            recipientId,
            title: 'Service Proposal Accepted by Customer',
            message: `${quote.booking.customer?.fullName || 'Customer'} accepted Service Proposal v${quote.version} for "${quote.booking.title}" (${Number(quote.totalAmount).toLocaleString()} ETB). Proceed to contract generation.`,
            type: 'QUOTATION',
            link: `/company/quotations?selectedId=${quotationId}`
          }
        });
      }

      // Audit Log
      await tx.auditLog.create({
        data: {
          actorId: customerId,
          action: 'QUOTATION_ACCEPTED',
          entity: 'Quotation',
          entityId: quotationId,
          priorState: { status: quote.status, version: quote.version },
          newState: {
            status: 'ACCEPTED',
            decision: 'ACCEPT',
            version: quote.version,
            respondedById: customerId,
            respondedAt
          },
          reason: (feedbackNote && String(feedbackNote).trim()) || 'Customer accepted Service Proposal'
        }
      });

      return updatedQuote;
    });
  }

  /**
   * Customer rejects service proposal (optional reason) or requests changes (details required)
   */
  static async rejectQuotation(quotationId, customerId, reason = '', requestChanges = true, changeDetails = null) {
    const cleanReasonText = reason !== undefined && reason !== null ? String(reason).trim() : '';
    const hasStructuredChanges =
      changeDetails &&
      typeof changeDetails === 'object' &&
      ((Array.isArray(changeDetails.categories) && changeDetails.categories.length > 0) ||
        String(changeDetails.details || '').trim().length > 0);

    if (requestChanges && !cleanReasonText && !hasStructuredChanges) {
      throw new AppError('Please specify the requested service, quantity, price, or condition changes.', 400);
    }

    return await prisma.$transaction(async (tx) => {
      const quote = await tx.quotation.findUnique({
        where: { id: quotationId },
        include: {
          booking: {
            include: {
              customer: true,
              assignedCoordinator: true
            }
          }
        }
      });

      if (!quote) {
        throw new AppError('Service Proposal not found.', 404);
      }

      if (quote.booking.customerId !== customerId) {
        throw new AppError('Unauthorized: You can only respond to your own Service Proposals.', 403);
      }

      if (quote.status !== 'SENT') {
        throw new AppError(`Cannot respond to Service Proposal with status '${quote.status}'. Only active 'SENT' proposals can be reviewed.`, 400);
      }

      if (quote.expiresAt && new Date(quote.expiresAt) < new Date()) {
        throw new AppError('This Service Proposal has expired and can no longer be responded to. Please ask your coordinator for an updated proposal.', 400);
      }

      BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(quote.booking, 'respond to service proposal');

      let formattedResponseNote = cleanReasonText || null;
      if (requestChanges && hasStructuredChanges) {
        const categoriesPart =
          Array.isArray(changeDetails.categories) && changeDetails.categories.length > 0
            ? `[Areas: ${changeDetails.categories.join(', ')}]`
            : '';
        const detailPart = cleanReasonText || String(changeDetails.details || '').trim();
        formattedResponseNote = [categoriesPart, detailPart].filter(Boolean).join(' ').trim();
      }

      const newQuoteStatus = requestChanges ? 'CHANGE_REQUESTED' : 'REJECTED';
      const newBookingStatus = requestChanges ? 'CHANGES_REQUESTED' : 'QUOTATION_IN_PROGRESS';
      const respondedAt = new Date();

      const updated = await tx.quotation.update({
        where: { id: quotationId },
        data: {
          status: newQuoteStatus,
          customerResponseNote: formattedResponseNote,
          respondedAt
        },
        include: {
          lineItems: true,
          booking: true
        }
      });

      const preContractStatuses = [
        'REQUESTED',
        'UNDER_REVIEW',
        'NEEDS_INFORMATION',
        'SERVICE_CHECK',
        'PARTNER_CONFIRMATION_PENDING',
        'QUOTATION_IN_PROGRESS',
        'QUOTATION_SENT',
        'CHANGES_REQUESTED'
      ];
      if (!quote.booking?.status || preContractStatuses.includes(quote.booking.status)) {
        await tx.booking.update({
          where: { id: quote.bookingId },
          data: { status: newBookingStatus }
        });

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: quote.bookingId,
            previousStatus: quote.booking.status,
            newStatus: newBookingStatus,
            changedById: customerId,
            reason: requestChanges
              ? `Customer requested changes on Service Proposal v${quote.version}: ${formattedResponseNote}`
              : `Customer declined Service Proposal v${quote.version}${formattedResponseNote ? `: ${formattedResponseNote}` : '.'}`
          }
        });
      }

      // Notify Coordinator(s)
      const recipientIds = [...new Set([quote.booking.assignedCoordinatorId, quote.createdById].filter(Boolean))];
      for (const recipientId of recipientIds) {
        await tx.notification.create({
          data: {
            recipientId,
            title: requestChanges ? 'Service Proposal Changes Requested' : 'Service Proposal Declined',
            message: `${quote.booking.customer?.fullName || 'Customer'} ${
              requestChanges ? 'requested changes on' : 'declined'
            } Service Proposal v${quote.version} for "${quote.booking.title}".${
              formattedResponseNote ? ` Note: "${formattedResponseNote}"` : ''
            }`,
            type: 'QUOTATION',
            link: `/company/quotations?selectedId=${quotationId}`
          }
        });
      }

      // Audit Log
      await tx.auditLog.create({
        data: {
          actorId: customerId,
          action: requestChanges ? 'QUOTATION_CHANGES_REQUESTED' : 'QUOTATION_REJECTED',
          entity: 'Quotation',
          entityId: quotationId,
          priorState: { status: quote.status, version: quote.version },
          newState: {
            status: newQuoteStatus,
            decision: requestChanges ? 'REQUEST_CHANGES' : 'REJECT',
            version: quote.version,
            reason: formattedResponseNote,
            changeDetails: changeDetails || null,
            respondedById: customerId,
            respondedAt
          },
          reason:
            formattedResponseNote ||
            (requestChanges ? 'Customer requested proposal changes' : 'Customer declined Service Proposal (no reason provided)')
        }
      });

      return updated;
    });
  }
}

module.exports = QuotationService;

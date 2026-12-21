const { prisma } = require('../config/prisma');
const { calculateServiceEstimate } = require('../utils/pricingCalculator');
const { sendSuccess, AppError } = require('../utils/response');
const { ROLES } = require('../config/roles');
const BookingWorkflowService = require('../services/bookingWorkflowService');
const BookingExpiryScheduler = require('../services/bookingExpiryScheduler');
const emailNotificationService = require('../services/emailNotificationService');
const {
  calculateInstallmentAmounts,
  selectBookingContract,
  shouldIncludeSandboxPayments
} = require('../services/paymentInstallmentRules');

const withInitialPaymentStatus = (booking) => {
  const amounts = calculateInstallmentAmounts({
    contract: selectBookingContract(booking.contracts || []),
    payments: booking.payments || [],
    refunds: booking.refunds || [],
    includeTestPayments: shouldIncludeSandboxPayments(booking)
  });
  const hasPendingDeposit = (booking.payments || []).some((payment) =>
    ['INITIAL_50_PERCENT', 'DEPOSIT'].includes(String(payment.paymentType || '').toUpperCase()) &&
    ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(payment.status)
  );
  const paymentDeadline = BookingWorkflowService.getInitialPaymentDeadlineEAT(booking.preferredDate);

  return {
    ...booking,
    initialPaymentVerified: amounts.depositRequired > 0 && amounts.depositRemaining <= 0,
    paymentInstallments: {
      deposit: {
        required: amounts.depositRequired,
        paid: amounts.depositPaid,
        remaining: amounts.depositRemaining,
        status: amounts.depositRequired > 0 && amounts.depositRemaining <= 0
          ? 'VERIFIED'
          : hasPendingDeposit
            ? 'PENDING_VERIFICATION'
            : 'UNPAID'
      },
      finalBalance: {
        required: amounts.finalBalanceRequired,
        paid: amounts.finalBalancePaid,
        remaining: Math.max(0, amounts.finalBalanceRequired - amounts.finalBalancePaid)
      },
      initialPaymentDeadline: paymentDeadline?.deadlineDayEAT || null
    }
  };
};

class BookingController {
  /**
   * Generate human-readable booking reference: EVT-YYYYMMDD-XXXX
   */
  static generateReference(dateStr) {
    const d = dateStr ? new Date(dateStr) : new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `EVT-${yyyy}${mm}${dd}-${rand}`;
  }

  /**
   * POST /api/bookings
   * Customer submits a new event booking request
   */
  static async createBooking(req, res, next) {
    try {
      const {
        eventType,
        title,
        preferredDate,
        startTime,
        endTime,
        guestCount,
        budgetEstimate,
        locationName,
        locationAddress,
        city = 'Addis Ababa',
        cityId,
        venueId,
        venueSelectionMode = 'OWN_VENUE',
        venuePreference,
        theme,
        specialRequirements,
        packageId,
        eventCategoryId,
        serviceIds = [],
        serviceQuantities = {},
        removedPackageServiceIds = []
      } = req.body;

      if (!eventType || !title || !preferredDate || !guestCount || !locationName) {
        throw new AppError(
          'Missing required fields: eventType, title, preferredDate, guestCount, and locationName are required.',
          400
        );
      }

      if (!Number.isInteger(Number(guestCount)) || Number(guestCount) <= 0) {
        throw new AppError('Guest count must be a positive whole number.', 400);
      }
      if (!serviceQuantities || typeof serviceQuantities !== 'object' || Array.isArray(serviceQuantities)) {
        throw new AppError('Service quantities must be provided as a service-to-quantity map.', 400);
      }
      if (budgetEstimate !== undefined && budgetEstimate !== null && budgetEstimate !== '') {
        const budget = Number(budgetEstimate);
        if (!Number.isFinite(budget) || budget < 0) {
          throw new AppError('Customer budget must be a non-negative amount.', 400);
        }
      }

      if (!Array.isArray(serviceIds) || serviceIds.some((id) => typeof id !== 'string' || !id.trim())) {
        throw new AppError('Selected services must contain valid catalog service IDs.', 400);
      }
      if (new Set(serviceIds).size !== serviceIds.length) {
        throw new AppError('A service cannot be selected more than once.', 400);
      }
      if (
        !Array.isArray(removedPackageServiceIds) ||
        removedPackageServiceIds.some((id) => typeof id !== 'string' || !id.trim()) ||
        new Set(removedPackageServiceIds).size !== removedPackageServiceIds.length
      ) {
        throw new AppError('Removed package services must contain unique catalog service IDs.', 400);
      }
      if (!packageId && removedPackageServiceIds.length > 0) {
        throw new AppError('Package services can only be removed from a selected package.', 400);
      }

      const eventCategory = eventCategoryId
        ? await prisma.eventCategory.findFirst({
            where: { id: eventCategoryId },
            select: { id: true, prismaEventType: true }
          })
        : null;
      if (eventCategoryId && (!eventCategory || eventCategory.prismaEventType !== eventType)) {
        throw new AppError('Select a valid event category for this booking.', 400);
      }
      if (serviceIds.length > 0 && !eventCategory) {
        throw new AppError('Select an event category before choosing services.', 400);
      }

      const prefDateObj = new Date(preferredDate);
      if (isNaN(prefDateObj.getTime())) {
        throw new AppError('Invalid preferredDate format.', 400);
      }

      // Parse startTime in EAT when provided as "HH:MM" or full ISO timestamp
      const parsedStartTime = startTime
        ? BookingWorkflowService.resolveEventStartTimestampEAT(prefDateObj, startTime) || new Date(startTime)
        : null;
      if (startTime && (!parsedStartTime || isNaN(parsedStartTime.getTime()))) {
        throw new AppError('Invalid startTime format.', 400);
      }

      const policyCheck = BookingWorkflowService.assertBookingDatePolicy({
        eventType,
        preferredDate: prefDateObj,
        startTime: parsedStartTime,
        isFullDay: Boolean(req.body.isFullDay),
        userRole: req.user.role,
        allowRushOverride: Boolean(req.body.allowRushOverride)
      });

      const reference = BookingController.generateReference(preferredDate);
      const branchArea = cityId
        ? await prisma.branchServiceArea.findUnique({
            where: { id: cityId },
            include: { branch: { select: { id: true, isActive: true } } }
          })
        : await prisma.branchServiceArea.findFirst({
            where: {
              city: city.trim(),
              isActive: true,
              branch: { isActive: true }
            },
            include: { branch: { select: { id: true, isActive: true } } }
          });
      if (cityId && (!branchArea || !branchArea.isActive || !branchArea.branch?.isActive)) {
        throw new AppError('Selected city is unavailable or inactive.', 400, null, 'CITY_UNAVAILABLE');
      }
      if (cityId && branchArea.city.toLowerCase() !== city.trim().toLowerCase()) {
        throw new AppError('Selected city does not match the city record.', 400, null, 'CITY_MISMATCH');
      }
      const routedBranchId = branchArea?.branchId || null;
      const resolvedCityId = branchArea?.id || null;

      if (!['SUGGESTED', 'OWN_VENUE', 'ASSISTANCE'].includes(venueSelectionMode)) {
        throw new AppError('Invalid venue selection mode.', 400);
      }
      if (eventType === 'FUNERAL_SUPPORT' && venueSelectionMode === 'SUGGESTED') {
        throw new AppError('Funeral Support bookings require the actual event location.', 400, null, 'FUNERAL_VENUE_MODE_INVALID');
      }

      let resolvedVenueId = null;
      let resolvedLocationName = locationName;
      let resolvedLocationAddress = locationAddress;
      if (venueSelectionMode === 'SUGGESTED') {
        if (!venueId) {
          throw new AppError('Select a suggested venue for this city.', 400);
        }
        const venue = await prisma.venue.findUnique({
          where: { id: venueId },
          select: {
            id: true,
            name: true,
            address: true,
            cityId: true,
            branchId: true,
            isSuggested: true,
            isActive: true
          }
        });
        if (
          !venue ||
          !venue.isActive ||
          !venue.isSuggested ||
          venue.cityId !== resolvedCityId ||
          venue.branchId !== routedBranchId
        ) {
          throw new AppError('Selected venue does not belong to this city and branch.', 400, null, 'VENUE_BRANCH_MISMATCH');
        }
        resolvedVenueId = venue.id;
        resolvedLocationName = venue.name;
        resolvedLocationAddress = resolvedLocationAddress || venue.address;
      } else if (venueSelectionMode === 'ASSISTANCE') {
        if (!venuePreference?.trim()) {
          throw new AppError('Venue preference is required when requesting venue assistance.', 400);
        }
        resolvedLocationName = 'Venue assistance requested';
      } else if (!resolvedLocationName?.trim()) {
        throw new AppError('Actual venue or event location is required.', 400);
      }

      // Create booking inside transaction with initial items and status history
      const booking = await prisma.$transaction(async (tx) => {
        let validPackageId = null;
        let packageSnapshot = null;
        if (packageId) {
          if (!eventCategory) {
            throw new AppError('Select an event category before choosing a package.', 400);
          }
          const validPackage = await tx.package.findFirst({
            where: {
              id: packageId,
              eventType,
              isPublished: true
            },
            include: {
              items: {
                where: { isActive: true },
                include: {
                  service: {
                    select: {
                      id: true,
                      name: true,
                      startingPrice: true,
                      pricingUnit: true,
                      currency: true,
                      isPublished: true,
                      eventCategories: {
                        where: { eventCategoryId: eventCategory.id },
                        select: { eventCategoryId: true }
                      }
                    }
                  }
                }
              }
            }
          });
          if (
            !validPackage ||
            validPackage.items.length === 0 ||
            validPackage.pricingUnit !== 'PER_EVENT' ||
            validPackage.items.some((item) =>
              !item.service.isPublished || item.service.eventCategories.length === 0
            )
          ) {
            throw new AppError('Selected package is unavailable for this event category.', 400);
          }
          const packageItemIds = new Set(validPackage.items.map((item) => item.serviceId));
          if (removedPackageServiceIds.some((id) => !packageItemIds.has(id))) {
            throw new AppError('Only services included in the selected package can be removed.', 400);
          }
          if (serviceIds.some((id) => removedPackageServiceIds.includes(id))) {
            throw new AppError('A removed package service cannot also be selected.', 400);
          }
          if (
            (validPackage.guestCapacityMin != null && Number(guestCount) < validPackage.guestCapacityMin) ||
            (validPackage.guestCapacityMax != null && Number(guestCount) > validPackage.guestCapacityMax)
          ) {
            throw new AppError(
              `Guest count must be between ${validPackage.guestCapacityMin || 1} and ${validPackage.guestCapacityMax || 'the package limit'} for this package.`,
              400,
              null,
              'PACKAGE_CAPACITY_EXCEEDED'
            );
          }
          validPackageId = validPackage.id;
          packageSnapshot = {
            id: validPackage.id,
            name: validPackage.name,
            price: validPackage.price != null ? Number(validPackage.price) : null,
            currency: validPackage.currency || 'ETB',
            pricingUnit: validPackage.pricingUnit,
            items: validPackage.items.map((item) => ({
              serviceId: item.serviceId,
              name: item.service.name,
              quantity: item.quantity
            })),
            removalPolicy: 'COORDINATOR_APPROVAL_REQUIRED',
            removalRequests: validPackage.items
              .filter((item) => removedPackageServiceIds.includes(item.serviceId))
              .map((item) => ({
                serviceId: item.serviceId,
                serviceName: item.service.name,
                status: 'PENDING',
                approvedAdjustment: null
              })),
            snapshotAt: new Date().toISOString()
          };
        }

        const validServices = serviceIds.length > 0
          ? await tx.service.findMany({
              where: {
                id: { in: serviceIds },
                isPublished: true,
                eventCategories: { some: { eventCategoryId } }
              },
              select: { id: true, name: true, startingPrice: true, pricingUnit: true, currency: true }
            })
          : [];
        if (validServices.length !== serviceIds.length) {
          throw new AppError(
            'One or more selected services are unavailable for this event category. Refresh the service list and try again.',
            400
          );
        }

        const newBooking = await tx.booking.create({
          data: {
            reference,
            customerId: (req.body.customerId && req.user.role !== 'CUSTOMER') ? req.body.customerId : req.user.id,
            eventType,
            title,
            preferredDate: prefDateObj,
            startTime: parsedStartTime,
            endTime: endTime ? new Date(endTime) : null,
            locationName: resolvedLocationName,
            locationAddress: resolvedLocationAddress,
            city,
            cityId: resolvedCityId,
            venueId: resolvedVenueId,
            venueSelectionMode,
            venuePreference: venueSelectionMode === 'ASSISTANCE' ? venuePreference.trim() : null,
            guestCount: parseInt(guestCount, 10),
            eventCategoryId,
            budgetEstimate: budgetEstimate == null || budgetEstimate === '' ? null : Number(budgetEstimate).toString(),
            currency: 'ETB',
            theme,
            specialRequirements,
            packageId: validPackageId,
            packageSnapshot,
            isUrgent: Boolean(policyCheck.isUrgent),
            branchId: routedBranchId,
            routingStatus: routedBranchId ? 'ROUTED' : 'CENTRAL_REVIEW',
            status: 'REQUESTED',
            eventStatus: 'SCHEDULED',
            paymentPosition: 'UNPAID'
          }
        });

        // Add service items if specified and existing in DB
        if (validServices.length > 0) {
          await tx.bookingItem.createMany({
            data: validServices.map((service) => {
              let estimate;
              try {
                estimate = calculateServiceEstimate({
                  startingPrice: service.startingPrice,
                  pricingUnit: service.pricingUnit,
                  guestCount,
                  quantity: serviceQuantities[service.id],
                  hours: serviceQuantities[service.id]
                });
              } catch (error) {
                throw new AppError(`Invalid quantity for "${service.name}": ${error.message}.`, 400);
              }
              const pricingQuantity = estimate.quantity || 1;
              const unitPrice = service.startingPrice != null ? Number(service.startingPrice) : null;
              const estimatedTotal = estimate.status === 'CALCULATED' ? estimate.total : null;
              return {
                bookingId: newBooking.id,
                serviceId: service.id,
                quantity: 1,
                serviceTitle: service.name,
                pricingUnit: service.pricingUnit,
                unitPrice,
                pricingQuantity,
                estimatedTotal,
                currency: service.currency || 'ETB',
                snapshotAt: new Date()
              };
            })
          });
        }

        // Add initial status history entry
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: newBooking.id,
            previousStatus: null,
            newStatus: 'REQUESTED',
            changedById: req.user.id,
            reason: policyCheck.isUrgent
              ? `Urgent Funeral Support booking request submitted (${policyCheck.daysRemaining} day(s) until event). Requires prompt availability review before confirmation.`
              : 'Initial booking request submitted by customer.'
          }
        });

        return newBooking;
      });

      const fullBooking = await prisma.booking.findUnique({
        where: { id: booking.id },
        include: {
          eventCategory: { select: { id: true, title: true, eventType: true } },
          items: { include: { service: true } },
          package: true,
          statusHistory: true,
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          cityArea: { select: { id: true, city: true, branchId: true } },
          venue: { select: { id: true, name: true, type: true, address: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      });

      // Notify active coordinators immediately (especially priority alerts for urgent Funeral Support)
      try {
        if (typeof prisma.user?.findMany === 'function' && typeof prisma.notification?.create === 'function') {
          const coordinators = routedBranchId ? await prisma.user.findMany({
            where: { role: 'COORDINATOR', status: 'ACTIVE', branchId: routedBranchId },
            select: { id: true }
          }) : [];
          const eventDayEAT = BookingWorkflowService.getEATDateString(fullBooking.preferredDate) || '';
          for (const coord of coordinators || []) {
            await prisma.notification.create({
              data: {
                recipientId: coord.id,
                title: fullBooking.isUrgent
                  ? `URGENT Funeral Support Request (${fullBooking.reference})`
                  : `New Booking Request (${fullBooking.reference})`,
                message: fullBooking.isUrgent
                  ? `URGENT Funeral Support booking "${fullBooking.title}" for ${eventDayEAT} (${policyCheck.daysRemaining} day(s) away) requires prompt availability & service capability review before confirmation.`
                  : `New ${fullBooking.eventType} inquiry "${fullBooking.title}" submitted for ${eventDayEAT}.`,
                type: fullBooking.isUrgent ? 'URGENT_FUNERAL_SUPPORT' : 'BOOKING',
                link: `/company/bookings?reference=${fullBooking.reference}`
              }
            });
          }
          if (!routedBranchId) {
            const admins = await prisma.user.findMany({
              where: { role: 'ADMIN_DIRECTOR', status: 'ACTIVE' },
              select: { id: true }
            });
            for (const admin of admins) {
              await prisma.notification.create({
                data: {
                  recipientId: admin.id,
                  title: `Central Review Required (${fullBooking.reference})`,
                  message: `Booking "${fullBooking.title}" for ${city} has no configured branch service area.`,
                  type: 'BOOKING',
                  link: '/company/admin/branches?tab=central-review'
                }
              });
            }
          }
        }
      } catch {
        // Non-blocking notification error
      }

      // Dispatch 6-Actor Notification (System & Coordinator emails)
      emailNotificationService.sendNewBookingRequest({
        booking: fullBooking,
        customer: fullBooking.customer || req.user,
        branchId: routedBranchId
      }).catch(() => {});

      return sendSuccess(res, 201, 'Booking request submitted successfully.', {
        booking: fullBooking,
        policyMeta: policyCheck
      });
    } catch (err) {
      next(err);
    }
  }

  static async reviewPackageRemoval(req, res, next) {
    try {
      const { id, serviceId } = req.params;
      const { decision, adjustmentAmount = 0, notes = '' } = req.body;
      if (!['APPROVED', 'REJECTED'].includes(decision)) {
        throw new AppError('Choose APPROVED or REJECTED for this package removal.', 400);
      }
      if (typeof notes !== 'string' || notes.length > 1000) {
        throw new AppError('Review notes must be 1000 characters or fewer.', 400);
      }
      const amountText = String(adjustmentAmount).trim();
      if (!/^\d+(\.\d{1,2})?$/.test(amountText)) {
        throw new AppError('Approved adjustment must be a non-negative amount with up to two decimals.', 400);
      }
      const amount = Number(amountText);
      const amountCents = Math.round(amount * 100);
      if (!Number.isSafeInteger(amountCents)) {
        throw new AppError('Approved adjustment is outside the supported amount range.', 400);
      }
      if (decision === 'REJECTED' && amount !== 0) {
        throw new AppError('Rejected package removals cannot include a price adjustment.', 400);
      }

      const booking = await prisma.$transaction(async (tx) => {
        const current = await tx.booking.findUnique({
          where: { id },
          select: { id: true, packageSnapshot: true }
        });
        if (!current) throw new AppError('Booking not found.', 404);
        const snapshot = current.packageSnapshot;
        if (!snapshot || typeof snapshot !== 'object') {
          throw new AppError('This booking has no package snapshot to review.', 409);
        }
        const requests = Array.isArray(snapshot.removalRequests) ? snapshot.removalRequests : [];
        const requestIndex = requests.findIndex((request) => request.serviceId === serviceId);
        if (requestIndex < 0) throw new AppError('Package removal request not found.', 404);
        if (requests[requestIndex].status !== 'PENDING') {
          throw new AppError('This package removal request has already been reviewed.', 409);
        }

        const approvedTotalCents = requests.reduce((sum, request, index) =>
          index !== requestIndex && request.status === 'APPROVED'
            ? sum + Math.round(Number(request.approvedAdjustment || 0) * 100)
            : sum, 0
        );
        const packagePriceCents = Math.round(Number(snapshot.price || 0) * 100);
        if (approvedTotalCents + amountCents > packagePriceCents) {
          throw new AppError('Approved package adjustments cannot exceed the package price.', 400);
        }

        const updatedRequests = requests.map((request, index) => index === requestIndex
          ? {
              ...request,
              status: decision,
              approvedAdjustment: decision === 'APPROVED' ? amountCents / 100 : 0,
              reviewedById: req.user.id,
              reviewedAt: new Date().toISOString(),
              notes: notes.trim() || null
            }
          : request
        );
        return tx.booking.update({
          where: { id },
          data: { packageSnapshot: { ...snapshot, removalRequests: updatedRequests } }
        });
      }, { isolationLevel: 'Serializable' });

      return sendSuccess(res, 200, `Package removal ${decision.toLowerCase()} successfully.`, { booking });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/bookings/my
   * Authenticated customer views their own bookings
   */
  static async getMyBookings(req, res, next) {
    try {
      const bookings = await prisma.booking.findMany({
        where: { customerId: req.user.id },
        include: {
          package: { select: { id: true, name: true, price: true } },
          assignedCoordinator: { select: { id: true, fullName: true, phone: true, email: true } },
          quotations: {
            where: { status: { in: ['SENT', 'ACCEPTED'] } },
            orderBy: { version: 'desc' },
            take: 1
          },
          contracts: {
            orderBy: { version: 'desc' },
            take: 1
          },
          payments: {
            orderBy: { createdAt: 'desc' }
          },
          refunds: {
            where: { status: 'PROCESSED' },
            select: { originalPaymentId: true, amount: true, status: true }
          }
        },
        orderBy: { preferredDate: 'asc' }
      });

      await BookingExpiryScheduler.expireDueUnconfirmedBookingsForRecords(bookings).catch(() => {});

      return sendSuccess(res, 200, 'Customer bookings retrieved successfully.', {
        count: bookings.length,
        bookings
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/bookings
   * Staff/Coordinators/Finance/Admin list all bookings
   */
  static async getAllBookings(req, res, next) {
    try {
      const { status, eventType, eventStatus, startDate, endDate, assignedCoordinatorId, search, page = 1, limit = 20 } = req.query;

      const where = {};
      if (req.user.role !== ROLES.ADMIN_DIRECTOR) {
        if (!req.user.branchId) {
          throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
        }
        where.branchId = req.user.branchId;
      }
      if (status) where.status = status;
      if (eventType) where.eventType = eventType;
      if (eventStatus) where.eventStatus = eventStatus;
      if (assignedCoordinatorId) {
        if (assignedCoordinatorId === 'unassigned') {
          where.assignedCoordinatorId = null;
        } else if (assignedCoordinatorId === 'me') {
          where.assignedCoordinatorId = req.user.id;
        } else {
          where.assignedCoordinatorId = assignedCoordinatorId;
        }
      }

      if (startDate || endDate) {
        where.preferredDate = {};
        if (startDate) where.preferredDate.gte = new Date(startDate);
        if (endDate) where.preferredDate.lte = new Date(endDate);
      }

      if (search) {
        where.OR = [
          { reference: { contains: search } },
          { title: { contains: search } },
          { locationName: { contains: search } },
          { customer: { fullName: { contains: search } } }
        ];
      }

      const pageNum = parseInt(page, 10);
      const limitNum = parseInt(limit, 10);
      const skip = (pageNum - 1) * limitNum;

      const [total, bookings] = await Promise.all([
        prisma.booking.count({ where }),
        prisma.booking.findMany({
          where,
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
            package: {
              select: {
                id: true,
                name: true,
                eventType: true,
                description: true,
                durationHours: true,
                guestCapacityMin: true,
                guestCapacityMax: true,
                inclusions: true,
                exclusions: true,
                price: true,
                currency: true,
                items: {
                  include: {
                    service: {
                      select: {
                        id: true,
                        name: true,
                        category: true,
                        description: true,
                        startingPrice: true,
                        inclusions: true,
                        exclusions: true
                      }
                    }
                  }
                }
              }
            },
            eventCategory: { select: { id: true, title: true, eventType: true } },
            quotations: {
              where: { status: { in: ['SENT', 'ACCEPTED'] } },
              select: { id: true, version: true, totalAmount: true, status: true },
              orderBy: { version: 'desc' },
              take: 1
            },
            contracts: {
              where: { status: { not: 'CANCELLED' } },
              select: { id: true, status: true, version: true, totalAmount: true, initialPaymentAmount: true },
              orderBy: { version: 'desc' },
              take: 1
            },
            payments: {
              select: {
                id: true,
                amount: true,
                status: true,
                paymentType: true,
                environment: true,
                externalReference: true
              }
            },
            refunds: { select: { originalPaymentId: true, amount: true, status: true } },
            milestones: {
              select: { id: true, title: true, isCompleted: true, targetDate: true, order: true },
              orderBy: { order: 'asc' }
            },
            staffAssignments: {
              include: { staff: { select: { id: true, fullName: true, role: true } } }
            },
            partnerAssignments: {
              include: { partner: { select: { id: true, businessName: true, contactPerson: true } } }
            },
            items: {
              include: {
                service: {
                  select: {
                    id: true,
                    name: true,
                    category: true,
                    description: true,
                    startingPrice: true,
                    inclusions: true,
                    exclusions: true
                  }
                }
              }
            }
          },
          orderBy: { preferredDate: 'asc' },
          skip,
          take: limitNum
        })
      ]);

      await BookingExpiryScheduler.expireDueUnconfirmedBookingsForRecords(bookings).catch(() => {});

      return sendSuccess(res, 200, 'Bookings retrieved successfully.', {
        total,
        page: pageNum,
        totalPages: Math.ceil(total / limitNum),
        bookings: bookings.map(withInitialPaymentStatus)
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/bookings/:id
   * Get comprehensive booking details
   */
  static async getBookingById(req, res, next) {
    try {
      const { id } = req.params;

      const detailInclude = {
        customer: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            role: true,
            profile: true
          }
        },
        assignedCoordinator: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            role: true
          }
        },
        package: true,
        eventCategory: { select: { id: true, title: true, eventType: true } },
        items: { include: { service: true } },
        statusHistory: { orderBy: { createdAt: 'desc' } },
        conversations: {
          include: {
            messages: {
              where: req.user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {},
              include: {
                sender: { select: { id: true, fullName: true, role: true, email: true } }
              },
              orderBy: { createdAt: 'asc' }
            }
          }
        },
        consultations: {
          include: {
            coordinator: { select: { id: true, fullName: true } }
          },
          orderBy: { scheduledStartTime: 'asc' }
        },
        quotations: {
          include: { lineItems: true },
          orderBy: { version: 'desc' }
        },
        contracts: {
          include: { signatures: true },
          orderBy: { version: 'desc' }
        },
        payments: {
          include: { verification: true, receipt: true },
          orderBy: { createdAt: 'desc' }
        },
        refunds: { select: { originalPaymentId: true, amount: true, status: true } },
        milestones: { orderBy: { order: 'asc' } },
        partnerAssignments: {
          include: { partner: true, partnerService: true }
        },
        staffAssignments: {
          include: { staff: { select: { id: true, fullName: true, role: true } } }
        },
        inventoryReservations: {
          include: { inventoryItem: true }
        },
        reviews: true
      };

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: detailInclude
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      // Check access permission: Customer can only view their own booking
      if (req.user.role === ROLES.CUSTOMER && booking.customerId !== req.user.id) {
        throw new AppError('Access denied: You do not have permission to view this booking.', 403);
      }

      // Real-time auto-expiry check when inspecting a booking on or past its event date
      const expiredIds = await BookingExpiryScheduler.expireDueUnconfirmedBookingsForRecords([booking]).catch(() => new Set());
      const freshBooking = expiredIds && expiredIds.has(booking.id)
        ? (await prisma.booking.findUnique({ where: { id }, include: detailInclude })) || booking
        : booking;

      // Resolve actor names for status history
      const actorIds = [...new Set(freshBooking.statusHistory.map((h) => h.changedById).filter(Boolean))];
      const actors = actorIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, fullName: true, role: true }
          })
        : [];
      const actorMap = Object.fromEntries(actors.map((a) => [a.id, a]));

      const enrichedStatusHistory = freshBooking.statusHistory.map((h) => ({
        ...h,
        changedBy: h.changedById ? actorMap[h.changedById] || null : null
      }));

      const allowedTransitions = BookingWorkflowService.getAllowedTransitions(freshBooking.status);
      const bookingWithPaymentStatus = withInitialPaymentStatus(freshBooking);

      return sendSuccess(res, 200, 'Booking details retrieved successfully.', {
        booking: {
          ...bookingWithPaymentStatus,
          statusHistory: enrichedStatusHistory,
          allowedTransitions
        },
        ...bookingWithPaymentStatus,
        statusHistory: enrichedStatusHistory,
        allowedTransitions
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/bookings/:id/availability
   * Real availability and scale assessment for booking preferred date/window
   */
  static async getBookingAvailability(req, res, next) {
    try {
      const { id } = req.params;
      const AvailabilityService = require('../services/availabilityService');
      const assessment = await AvailabilityService.assessBookingAvailability(id);

      return sendSuccess(res, 200, 'Availability assessment completed successfully.', assessment);
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/bookings/:id/request-info
   * Coordinator requests missing details from customer
   */
  static async requestMissingInfo(req, res, next) {
    try {
      const { id } = req.params;
      const missingFields = req.body.missingFields || req.body.missingItems || [];
      const customerMessage = req.body.customerMessage || req.body.message;

      if (!customerMessage || !customerMessage.trim()) {
        throw new AppError('A message explaining the missing details is required.', 400);
      }

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { customer: true, conversations: true }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      // Transition booking status to NEEDS_INFORMATION
      const updatedBooking = await BookingWorkflowService.transitionBookingStatus({
        bookingId: id,
        newStatus: 'NEEDS_INFORMATION',
        userId: req.user.id,
        reason: `Missing details requested by coordinator: ${missingFields.join(', ') || 'Requirements clarification'}`
      });

      // Ensure conversation exists
      let conversation = booking.conversations[0];
      if (!conversation) {
        conversation = await prisma.conversation.create({
          data: {
            bookingId: id,
            title: `${booking.title || 'Event'} Planning Channel`
          }
        });
      }

      // Format customer message with missing fields list
      let messageContent = customerMessage.trim();
      if (Array.isArray(missingFields) && missingFields.length > 0) {
        messageContent = `Missing Information Requested:\n• ${missingFields.join('\n• ')}\n\n${customerMessage.trim()}`;
      }

      // Post customer-visible message in conversation
      const message = await prisma.message.create({
        data: {
          conversationId: conversation.id,
          senderId: req.user.id,
          content: messageContent,
          isInternalOnly: false,
          isRead: false
        },
        include: {
          sender: { select: { id: true, fullName: true, role: true } }
        }
      });

      // Send notification to customer
      await prisma.notification.create({
        data: {
          recipientId: booking.customerId,
          title: `Information Needed for Booking ${booking.reference}`,
          message: customerMessage.trim(),
          type: 'BOOKING_UPDATE',
          link: '/portal/dashboard'
        }
      });

      return sendSuccess(res, 200, 'Missing information requested and dispatched to customer.', {
        booking: updatedBooking,
        message
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/bookings/:id/internal-notes
   * Add private coordinator/staff internal note (never visible to customer)
   */
  static async addInternalNote(req, res, next) {
    try {
      const { id } = req.params;
      const content = req.body.content || req.body.note;

      if (!content || !content.trim()) {
        throw new AppError('Note content is required.', 400);
      }

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { conversations: true }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      let conversation = booking.conversations[0];
      if (!conversation) {
        conversation = await prisma.conversation.create({
          data: {
            bookingId: id,
            title: `${booking.title || 'Event'} Direct Planning Channel`
          }
        });
      }

      const note = await prisma.message.create({
        data: {
          conversationId: conversation.id,
          senderId: req.user.id,
          content: content.trim(),
          isInternalOnly: true,
          isRead: true
        },
        include: {
          sender: { select: { id: true, fullName: true, role: true } }
        }
      });

      return sendSuccess(res, 201, 'Internal coordinator note recorded securely.', {
        note,
        ...note
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/bookings/:id/confirm
   * Gated formal booking confirmation (Requires Quote + Contract + 50% Verified)
   */
  static async confirmBooking(req, res, next) {
    try {
      const { id } = req.params;
      const { providerVerificationConfirmed = true, notes } = req.body || {};
      const confirmed = await BookingWorkflowService.confirmBooking(id, req.user.role, req.user.id, {
        providerVerificationConfirmed,
        notes
      });

      return sendSuccess(res, 200, 'Booking has been successfully confirmed.', {
        booking: confirmed
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/bookings/:id/status
   * Update booking status with state transition validation
   */
  static async updateStatus(req, res, next) {
    try {
      const { id } = req.params;
      const { status, reason } = req.body;

      if (!status) {
        throw new AppError('New status is required.', 400);
      }

      if (status === 'CANCELLED' && (!reason || !reason.trim())) {
        throw new AppError('Reason is mandatory when cancelling a booking request.', 400);
      }

      if (status === 'EXPIRED') {
        const expiryResult = await BookingExpiryScheduler.expireBooking({
          bookingId: id,
          actorId: req.user.id,
          reason: reason || 'Marked as expired because the requested event date passed without confirmation.',
          triggeredBy: 'COORDINATOR'
        });

        return sendSuccess(res, 200, 'Booking request marked as expired and customer notified.', {
          booking: expiryResult.booking,
          closedConsultations: expiryResult.closedConsultationIds?.length || 0
        });
      }

      const updated = await BookingWorkflowService.transitionBookingStatus({
        bookingId: id,
        newStatus: status,
        userId: req.user.id,
        reason: reason || `Status changed to ${status} by ${req.user.role}`
      });

      // Dispatch 6-Actor Category 2 Notifications
      if (status === 'CANCELLED') {
        emailNotificationService.sendBookingCancelled({
          booking: updated,
          customer: updated.customer,
          coordinator: updated.assignedCoordinator,
          cancelledByActor: req.user.role === 'CUSTOMER' ? 'Customer' : 'Coordinator',
          reason
        }).catch(() => {});
      } else if (status === 'UNDER_REVIEW') {
        emailNotificationService.sendBookingUnderReview({
          booking: updated,
          customer: updated.customer,
          coordinator: updated.assignedCoordinator
        }).catch(() => {});
      } else if (status === 'NEEDS_INFORMATION') {
        emailNotificationService.sendAdditionalInfoRequired({
          booking: updated,
          customer: updated.customer,
          coordinator: updated.assignedCoordinator,
          requestedInfo: reason
        }).catch(() => {});
      }

      return sendSuccess(res, 200, `Booking status successfully updated to ${status}.`, {
        booking: updated
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/bookings/:id/expire
   * Marks an overdue pre-confirmation booking as EXPIRED, closes open consultations,
   * releases provisional holds, and sends an expiration email to the customer.
   */
  static async expireBooking(req, res, next) {
    try {
      const { id } = req.params;
      const { reason } = req.body || {};
      const result = await BookingExpiryScheduler.expireBooking({
        bookingId: id,
        actorId: req.user.id,
        reason: reason || 'Closed by coordinator because the requested event date passed without confirmation.',
        triggeredBy: 'COORDINATOR'
      });

      return sendSuccess(res, 200, 'Booking request marked as expired and customer notified.', {
        booking: result.booking,
        alreadyExpired: Boolean(result.alreadyExpired),
        closedConsultations: result.closedConsultationIds?.length || 0
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/bookings/:id/past-date-decision
   * Coordinator contacts customer when requested event date is today/past without confirmation,
   * and records the customer's decision:
   * - NEW_DATE: Customer chooses a new future event date (request stays active, date updated, history & notifications created)
   * - WITHDRAW: Customer withdraws request (transitions to CANCELLED, closes consultations, notifies customer)
   * - EXPIRE: Close as expired (delegates to BookingExpiryScheduler.expireBooking)
   */
  static async recordPastDateDecision(req, res, next) {
    try {
      const { id } = req.params;
      const { decision, newPreferredDate, notes } = req.body || {};

      if (!['NEW_DATE', 'WITHDRAW', 'EXPIRE', 'APPROVE_RUSH_PAYMENT'].includes(decision)) {
        throw new AppError("decision must be 'NEW_DATE', 'WITHDRAW', 'EXPIRE', or 'APPROVE_RUSH_PAYMENT'.", 400);
      }

      if (decision === 'APPROVE_RUSH_PAYMENT') {
        const existingRush = await prisma.booking.findUnique({
          where: { id },
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        });
        if (!existingRush) {
          throw new AppError('Booking request not found.', 404);
        }
        const reasonNote = String(notes || '').trim();
        const rushReason = `[RUSH_PAYMENT_APPROVED] Coordinator approved late initial 50% payment inside the 7-day event window.${reasonNote ? ` Notes: ${reasonNote}` : ''}`;
        const nowTs = new Date();
        const updatedRush = await prisma.$transaction(async (tx) => {
          const updated = await tx.booking.update({
            where: { id },
            data: {
              expeditedPaymentApproved: true,
              expeditedPaymentReason: reasonNote || 'Approved rush/expedited initial payment arrangement',
              expeditedPaymentById: req.user.id,
              expeditedPaymentAt: nowTs,
              statusHistory: {
                create: {
                  previousStatus: existingRush.status,
                  newStatus: existingRush.status,
                  changedById: req.user.id,
                  reason: rushReason
                }
              }
            }
          });
          if (tx.auditLog?.create) {
            await tx.auditLog.create({
              data: {
                actorId: req.user.id,
                action: 'EXPEDITED_PAYMENT_EXCEPTION_APPROVED',
                entity: 'Booking',
                entityId: existingRush.id,
                newState: {
                  expeditedPaymentApproved: true,
                  approverName: req.user.fullName,
                  approverRole: req.user.role,
                  approvedAt: nowTs.toISOString()
                },
                reason: reasonNote || rushReason
              }
            });
          }
          await tx.notification.create({
            data: {
              recipientId: existingRush.customerId,
              title: 'Late Initial Payment Approved',
              message: `Your coordinator has approved an exception allowing you to complete the 50% initial payment for "${existingRush.title}" (${existingRush.reference}). You may now proceed with payment.`,
              type: 'PAYMENT',
              link: `/portal/payments?bookingId=${existingRush.id}`
            }
          });
          return updated;
        });
        return sendSuccess(res, 200, 'Rush payment exception approved for this booking.', {
          decision: 'APPROVE_RUSH_PAYMENT',
          booking: updatedRush
        });
      }

      if (decision === 'EXPIRE') {
        const result = await BookingExpiryScheduler.expireBooking({
          bookingId: id,
          actorId: req.user.id,
          reason: notes?.trim() || 'Coordinator recorded decision: request closed as expired after event date passed.',
          triggeredBy: 'COORDINATOR'
        });
        return sendSuccess(res, 200, 'Past-date decision recorded: booking marked as expired.', {
          decision: 'EXPIRE',
          booking: result.booking
        });
      }

      const existing = await prisma.booking.findUnique({
        where: { id },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          consultations: {
            where: { status: { in: ['REQUESTED', 'SCHEDULED', 'CONFIRMED', 'RESCHEDULE_REQUESTED'] } }
          }
        }
      });

      if (!existing) {
        throw new AppError('Booking request not found.', 404);
      }

      if (!BookingWorkflowService.isPreConfirmationStatus(existing.status)) {
        throw new AppError(
          `Cannot record past-date inquiry decision for booking in status '${existing.status}'.`,
          400
        );
      }

      if (decision === 'NEW_DATE') {
        if (!newPreferredDate) {
          throw new AppError('newPreferredDate is required when customer chooses a new event date.', 400);
        }
        const parsedNewDate = new Date(newPreferredDate);
        if (isNaN(parsedNewDate.getTime())) {
          throw new AppError('New preferred event date must be a valid date.', 400);
        }

        const datePolicy = BookingWorkflowService.assertBookingDatePolicy({
          eventType: existing.eventType,
          preferredDate: parsedNewDate,
          startTime: existing.startTime,
          userRole: req.user.role,
          allowRushOverride: false
        });

        const oldDate = existing.preferredDate;
        const formattedNewDate = parsedNewDate.toLocaleDateString('en-US', {
          timeZone: 'Africa/Addis_Ababa',
          dateStyle: 'medium'
        });
        const decisionReason = `[PAST DATE DECISION: NEW DATE] Customer chose new event date (${formattedNewDate} EAT).${notes?.trim() ? ` Notes: ${notes.trim()}` : ''}`;

        const updatedBooking = await prisma.$transaction(async (tx) => {
          const updated = await tx.booking.update({
            where: { id },
            data: {
              preferredDate: parsedNewDate,
              isUrgent: Boolean(datePolicy.isUrgent),
              expeditedPaymentApproved: false,
              statusHistory: {
                create: {
                  previousStatus: existing.status,
                  newStatus: existing.status,
                  changedById: req.user.id,
                  reason: decisionReason
                }
              }
            },
            include: {
              customer: { select: { id: true, fullName: true, email: true, phone: true } },
              assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
            }
          });

          if (tx.contract?.findMany && tx.contract?.update) {
            const newDeadlineInfo = BookingWorkflowService.getContractSigningDeadlineEAT(parsedNewDate, existing.eventType);
            const openContracts = await tx.contract.findMany({
              where: {
                bookingId: id,
                status: { notIn: ['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'] }
              }
            });
            for (const ct of openContracts) {
              const recalculated = BookingWorkflowService.computeContractDeadlineState({
                ...ct,
                deadlineStatus: 'ON_TRACK',
                overdueMarkedAt: null,
                overdueNotifiedAt: null,
                signingDeadlineAt: newDeadlineInfo?.deadlineTimestamp || null,
                booking: updated
              });
              await tx.contract.update({
                where: { id: ct.id },
                data: {
                  signingDeadlineAt: newDeadlineInfo?.deadlineTimestamp || null,
                  deadlineStatus: recalculated?.deadlineStatus || 'ON_TRACK',
                  overdueMarkedAt: null,
                  overdueNotifiedAt: null
                }
              });
            }
          }

          await tx.notification.create({
            data: {
              recipientId: existing.customerId,
              title: 'Event Date Updated After Coordinator Call',
              message: `As discussed with your coordinator, your booking request "${existing.title}" (${existing.reference}) has been updated to the new preferred event date: ${formattedNewDate} (EAT).`,
              type: 'BOOKING',
              link: '/portal/bookings'
            }
          });

          return updated;
        });

        if (existing.customer?.email) {
          emailNotificationService
            .sendBookingRescheduled(updatedBooking, existing.customer, oldDate, parsedNewDate)
            .catch(() => {});
        }

        return sendSuccess(res, 200, 'Customer decision recorded: new event date saved.', {
          decision: 'NEW_DATE',
          booking: updatedBooking
        });
      }

      // decision === 'WITHDRAW'
      const withdrawReason =
        notes?.trim() || 'Customer decided to withdraw the booking request after coordinator follow-up.';
      const auditReason = `[PAST DATE DECISION: CUSTOMER WITHDREW] ${withdrawReason}`;

      const cancelledBooking = await prisma.$transaction(async (tx) => {
        const updated = await tx.booking.update({
          where: { id },
          data: {
            status: 'CANCELLED',
            statusHistory: {
              create: {
                previousStatus: existing.status,
                newStatus: 'CANCELLED',
                changedById: req.user.id,
                reason: auditReason
              }
            }
          },
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
          }
        });

        for (const apt of existing.consultations || []) {
          await tx.consultationAppointment.update({
            where: { id: apt.id },
            data: {
              status: 'CANCELLED',
              outcome: 'CANCELLED',
              customerVisibleNotes: withdrawReason
            }
          });
        }

        if (typeof tx.partnerReservation?.updateMany === 'function') {
          await tx.partnerReservation.updateMany({
            where: { bookingId: id, status: { in: ['REQUESTED', 'PROVISIONAL'] } },
            data: { status: 'CANCELLED' }
          });
        }
        if (typeof tx.inventoryReservation?.updateMany === 'function') {
          await tx.inventoryReservation.updateMany({
            where: { bookingId: id, status: { in: ['REQUESTED', 'PROVISIONAL'] } },
            data: { status: 'CANCELLED' }
          });
        }

        await tx.notification.create({
          data: {
            recipientId: existing.customerId,
            title: 'Booking Request Withdrawn',
            message: `Your booking request "${existing.title}" (${existing.reference}) has been marked as withdrawn/cancelled per your decision. Submit a new request anytime if you choose a new date later.`,
            type: 'BOOKING',
            link: '/portal/bookings'
          }
        });

        return updated;
      });

      if (existing.customer?.email) {
        emailNotificationService
          .sendBookingCancelled(
            cancelledBooking,
            existing.customer,
            existing.assignedCoordinator,
            'Customer (Confirmed by Coordinator)',
            withdrawReason
          )
          .catch(() => {});
      }

      return sendSuccess(res, 200, 'Customer decision recorded: booking request withdrawn.', {
        decision: 'WITHDRAW',
        booking: cancelledBooking
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/bookings/:id/claim
   * Primary Coordinator Claims an Unassigned Booking Request
   * Enforces:
   * - Only authorized coordinators or admin can claim
   * - Single primary assigned coordinator
   * - Mutual exclusion: if already claimed, rejects with 409 Conflict
   * - Atomic conditional DB update in a transaction to eliminate race conditions
   * - Audit logging and in-app notifications
   * - Preserves workflow integrity (does NOT confirm booking, moves REQUESTED to UNDER_REVIEW)
   */
  static async claimBooking(req, res, next) {
    try {
      const { id } = req.params;
      const coordinatorId = req.user.id;

      if (!['COORDINATOR', 'ADMIN_DIRECTOR'].includes(req.user.role)) {
        throw new AppError('Only authorized Event Coordinators or Executive Administration can claim requests.', 403);
      }

      const updatedBooking = await prisma.$transaction(async (tx) => {
        // 1. Fetch current booking state
        const currentBooking = await tx.booking.findUnique({
          where: { id },
          include: {
            assignedCoordinator: { select: { id: true, fullName: true, email: true } },
            customer: { select: { id: true, fullName: true, email: true } }
          }
        });

        if (!currentBooking) {
          throw new AppError('Booking request not found.', 404);
        }

        if (
          req.user.role === ROLES.COORDINATOR &&
          (!req.user.branchId || currentBooking.branchId !== req.user.branchId)
        ) {
          throw new AppError('This booking belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN');
        }
        if (req.user.role === ROLES.COORDINATOR && !currentBooking.branchId) {
          throw new AppError('This booking requires Central Admin Review.', 403, null, 'CENTRAL_REVIEW_REQUIRED');
        }

        // 2. Mutual exclusion check
        if (currentBooking.assignedCoordinatorId) {
          if (currentBooking.assignedCoordinatorId === coordinatorId) {
            throw new AppError('You are already the primary coordinator for this booking request.', 400);
          }
          throw new AppError(
            `This booking request has already been claimed by ${currentBooking.assignedCoordinator?.fullName || 'another coordinator'}. Simultaneous claims are prohibited.`,
            409,
            null,
            'ALREADY_CLAIMED'
          );
        }

        // 3. Atomic conditional update: only update if assignedCoordinatorId is STILL null at execution time
        const nextStatus = currentBooking.status === 'REQUESTED' ? 'UNDER_REVIEW' : currentBooking.status;
        const updateResult = await tx.booking.updateMany({
          where: {
            id,
            assignedCoordinatorId: null
          },
          data: {
            assignedCoordinatorId: coordinatorId,
            status: nextStatus
          }
        });

        if (updateResult.count === 0) {
          throw new AppError(
            'Conflict: This booking request was claimed by another coordinator moments ago. Please refresh the queue.',
            409,
            null,
            'CONCURRENT_CLAIM_CONFLICT'
          );
        }

        // 4. Record in AuditLog for full traceability
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'COORDINATOR_CLAIMED',
            entity: 'BOOKING_ASSIGNMENT',
            entityId: id,
            priorState: { assignedCoordinatorId: null, coordinatorName: 'Unassigned' },
            newState: { assignedCoordinatorId: coordinatorId, coordinatorName: req.user.fullName },
            reason: req.body.reason || `Self-claimed by coordinator ${req.user.fullName} from incoming inquiry queue`
          }
        });

        // 5. Record status history entry if status transitioned
        if (currentBooking.status === 'REQUESTED') {
          await tx.bookingStatusHistory.create({
            data: {
              bookingId: id,
              previousStatus: 'REQUESTED',
              newStatus: 'UNDER_REVIEW',
              changedById: req.user.id,
              reason: `Primary ownership claimed by coordinator ${req.user.fullName}. Request is now under review.`
            }
          });
        }

        // 6. In-App Notifications for Executive Administration
        const admins = await tx.user.findMany({
          where: { role: 'ADMIN_DIRECTOR', status: 'ACTIVE' },
          select: { id: true }
        });
        for (const adm of admins) {
          await tx.notification.create({
            data: {
              recipientId: adm.id,
              title: 'Booking Request Claimed',
              message: `${req.user.fullName} has claimed primary ownership of request "${currentBooking.title}" (${currentBooking.reference}).`,
              type: 'BOOKING',
              link: `/company/bookings?reference=${currentBooking.reference}`
            }
          });
        }

        return tx.booking.findUnique({
          where: { id },
          include: {
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            staffAssignments: {
              include: { staff: { select: { id: true, fullName: true, role: true, email: true, phone: true } } }
            }
          }
        });
      });

      return sendSuccess(res, 200, `You have successfully claimed booking request "${updatedBooking.reference}". You are now the primary coordinator.`, {
        booking: updatedBooking
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/bookings/:id/assign
   * Assign or Reassign Booking Coordinator
   * Enforces:
   * - If already assigned, requires ADMIN_DIRECTOR role to reassign (prevents coordinator hijacking)
   * - Requires a reassignment reason when changing existing owner
   * - Records previous coordinator, new coordinator, date, changedById, and reason in AuditLog
   * - Dispatches in-app notifications to newly assigned and previously assigned coordinators
   */
  static async assignCoordinator(req, res, next) {
    try {
      const { id } = req.params;
      const coordinatorId = req.body.coordinatorId || req.user.id;
      const { reason } = req.body;

      const targetCoordinator = await prisma.user.findUnique({
        where: { id: coordinatorId },
        select: { id: true, role: true, status: true, branchId: true, fullName: true }
      });

      if (!targetCoordinator || !['COORDINATOR', 'ADMIN_DIRECTOR'].includes(targetCoordinator.role)) {
        throw new AppError('Assigned user must be an active Event Coordinator or Executive Administrator.', 400);
      }

      const updatedBooking = await prisma.$transaction(async (tx) => {
        const currentBooking = await tx.booking.findUnique({
          where: { id },
          include: {
            assignedCoordinator: { select: { id: true, fullName: true, email: true } },
            customer: { select: { id: true, fullName: true, email: true } }
          }
        });

        if (!currentBooking) {
          throw new AppError('Booking request not found.', 404);
        }

        if (
          req.user.role !== ROLES.ADMIN_DIRECTOR &&
          (!req.user.branchId ||
            currentBooking.branchId !== req.user.branchId ||
            targetCoordinator.branchId !== currentBooking.branchId)
        ) {
          throw new AppError('Coordinator assignment must stay within the booking branch.', 403, null, 'BRANCH_FORBIDDEN');
        }

        const isReassignment = Boolean(currentBooking.assignedCoordinatorId && currentBooking.assignedCoordinatorId !== coordinatorId);

        // Security Guard: Only Executive Administration can reassign an already claimed booking!
        if (isReassignment && req.user.role !== ROLES.ADMIN_DIRECTOR) {
          throw new AppError(
            `Only Executive Administration can reassign a booking request that is already claimed by ${currentBooking.assignedCoordinator?.fullName}.`,
            403,
            null,
            'REASSIGNMENT_UNAUTHORIZED'
          );
        }

        if (isReassignment && (!reason || !reason.trim())) {
          throw new AppError('A valid reassignment reason is required when reassigning primary coordinator.', 400);
        }

        const nextStatus = currentBooking.status === 'REQUESTED' ? 'UNDER_REVIEW' : currentBooking.status;

        const updated = await tx.booking.update({
          where: { id },
          data: {
            assignedCoordinatorId: coordinatorId,
            status: nextStatus
          },
          include: {
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            staffAssignments: {
              include: { staff: { select: { id: true, fullName: true, role: true, email: true, phone: true } } }
            }
          }
        });

        // Record in AuditLog
        const assignmentReason = reason?.trim() || (isReassignment ? 'Reassigned by Executive Administration' : `Assigned to ${targetCoordinator.fullName}`);
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: isReassignment ? 'COORDINATOR_REASSIGNED' : 'COORDINATOR_ASSIGNED',
            entity: 'BOOKING_ASSIGNMENT',
            entityId: id,
            priorState: {
              assignedCoordinatorId: currentBooking.assignedCoordinatorId,
              coordinatorName: currentBooking.assignedCoordinator?.fullName || 'Unassigned'
            },
            newState: {
              assignedCoordinatorId: coordinatorId,
              coordinatorName: targetCoordinator.fullName
            },
            reason: assignmentReason
          }
        });

        // Status history if transitioned from REQUESTED
        if (currentBooking.status === 'REQUESTED') {
          await tx.bookingStatusHistory.create({
            data: {
              bookingId: id,
              previousStatus: 'REQUESTED',
              newStatus: 'UNDER_REVIEW',
              changedById: req.user.id,
              reason: `Assigned to primary coordinator ${targetCoordinator.fullName}.`
            }
          });
        }

        // Notify new coordinator
        if (coordinatorId !== req.user.id) {
          await tx.notification.create({
            data: {
              recipientId: coordinatorId,
              title: isReassignment ? 'Booking Request Reassigned to You' : 'Booking Request Assigned to You',
              message: `You have been assigned as primary coordinator for "${currentBooking.title}" (${currentBooking.reference}). Reason: ${assignmentReason}`,
              type: 'BOOKING',
              link: `/company/bookings?reference=${currentBooking.reference}`
            }
          });
        }

        // Notify previous coordinator if reassigned
        if (isReassignment && currentBooking.assignedCoordinatorId && currentBooking.assignedCoordinatorId !== req.user.id) {
          await tx.notification.create({
            data: {
              recipientId: currentBooking.assignedCoordinatorId,
              title: 'Booking Request Reassigned',
              message: `Primary ownership of booking "${currentBooking.title}" (${currentBooking.reference}) was reassigned to ${targetCoordinator.fullName}. Reason: ${assignmentReason}`,
              type: 'BOOKING',
              link: `/company/bookings?reference=${currentBooking.reference}`
            }
          });
        }

        return updated;
      });

      return sendSuccess(res, 200, `Coordinator ${targetCoordinator.fullName} assigned successfully.`, {
        booking: updatedBooking
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/bookings/:id/assignment-history
   * Retrieve assignment and reassignment audit timeline for a booking
   */
  static async getAssignmentHistory(req, res, next) {
    try {
      const { id } = req.params;

      const history = await prisma.auditLog.findMany({
        where: {
          entity: 'BOOKING_ASSIGNMENT',
          entityId: id
        },
        include: {
          actor: { select: { id: true, fullName: true, role: true, email: true } }
        },
        orderBy: { timestamp: 'desc' }
      });

      return sendSuccess(res, 200, 'Assignment history retrieved.', {
        history: history.map((h) => ({
          id: h.id,
          action: h.action,
          previousCoordinator: h.priorState?.coordinatorName || 'Unassigned',
          previousCoordinatorId: h.priorState?.assignedCoordinatorId || null,
          newCoordinator: h.newState?.coordinatorName || 'Unassigned',
          newCoordinatorId: h.newState?.assignedCoordinatorId || null,
          assignedBy: h.actor?.fullName || 'System',
          assignedByRole: h.actor?.role || 'SYSTEM',
          reason: h.reason || 'No reason provided',
          date: h.timestamp
        }))
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/bookings/:id/collaborators
   * Add an Assisting Coordinator (does not change primary coordinator)
   */
  static async addCollaborator(req, res, next) {
    try {
      const { id } = req.params;
      const { staffId, notes } = req.body;

      if (!staffId) {
        throw new AppError('Assisting staffId / coordinatorId is required.', 400);
      }

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { assignedCoordinator: true }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      if (booking.assignedCoordinatorId === staffId) {
        throw new AppError('This user is already the primary assigned coordinator.', 400);
      }

      const collaboratorUser = await prisma.user.findUnique({
        where: { id: staffId }
      });

      if (!collaboratorUser || !['COORDINATOR', 'ADMIN_DIRECTOR', 'STAFF'].includes(collaboratorUser.role)) {
        throw new AppError('Assisting collaborator must be a Coordinator, Operations Staff, or Administrator.', 400);
      }

      // Check if already assigned as assisting coordinator
      const existing = await prisma.staffAssignment.findFirst({
        where: {
          bookingId: id,
          staffId,
          role: 'ASSISTING_COORDINATOR'
        }
      });

      if (existing) {
        throw new AppError(`${collaboratorUser.fullName} is already assisting on this booking.`, 400);
      }

      const assignmentDate = booking.preferredDate || new Date();
      const assignment = await prisma.staffAssignment.create({
        data: {
          bookingId: id,
          staffId,
          role: 'ASSISTING_COORDINATOR',
          startTime: assignmentDate,
          endTime: assignmentDate,
          location: notes || 'Assisting Coordinator Support',
          status: 'ACTIVE'
        },
        include: {
          staff: { select: { id: true, fullName: true, role: true, email: true, phone: true } }
        }
      });

      // Audit Log
      await prisma.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'ASSISTING_COORDINATOR_ADDED',
          entity: 'BOOKING_ASSIGNMENT',
          entityId: id,
          newState: { staffId, name: collaboratorUser.fullName, role: 'ASSISTING_COORDINATOR' },
          reason: notes || `Added as assisting coordinator by ${req.user.fullName}`
        }
      });

      // Notify assisting coordinator
      if (staffId !== req.user.id) {
        await prisma.notification.create({
          data: {
            recipientId: staffId,
            title: 'Added as Assisting Coordinator',
            message: `You were added as an assisting coordinator for "${booking.title}" (${booking.reference}). Primary Coordinator: ${booking.assignedCoordinator?.fullName || 'Unassigned'}.`,
            type: 'BOOKING',
            link: `/company/bookings?reference=${booking.reference}`
          }
        });
      }

      return sendSuccess(res, 201, `${collaboratorUser.fullName} added as assisting coordinator.`, {
        collaborator: assignment
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * DELETE /api/bookings/:id/collaborators/:staffId
   * Remove an Assisting Coordinator
   */
  static async removeCollaborator(req, res, next) {
    try {
      const { id, staffId } = req.params;

      const assignment = await prisma.staffAssignment.findFirst({
        where: {
          bookingId: id,
          staffId,
          role: 'ASSISTING_COORDINATOR'
        },
        include: {
          staff: { select: { fullName: true } }
        }
      });

      if (!assignment) {
        throw new AppError('Assisting coordinator record not found.', 404);
      }

      await prisma.staffAssignment.delete({
        where: { id: assignment.id }
      });

      await prisma.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'ASSISTING_COORDINATOR_REMOVED',
          entity: 'BOOKING_ASSIGNMENT',
          entityId: id,
          priorState: { staffId, name: assignment.staff.fullName },
          reason: `Assisting coordinator removed by ${req.user.fullName}`
        }
      });

      return sendSuccess(res, 200, `${assignment.staff.fullName} removed from assisting coordinators.`);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/bookings/meta/coordinators
   * Lightweight directory of active coordinators for assignment dropdowns
   */
  static async getActiveCoordinators(req, res, next) {
    try {
      const coordinators = await prisma.user.findMany({
        where: {
          role: { in: ['COORDINATOR', 'ADMIN_DIRECTOR'] },
          status: 'ACTIVE',
          ...(req.user.role === ROLES.ADMIN_DIRECTOR ? {} : { branchId: req.user.branchId })
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          _count: {
            select: { coordinatedBookings: true }
          }
        },
        orderBy: { fullName: 'asc' }
      });

      return sendSuccess(res, 200, 'Coordinators retrieved.', {
        coordinators: coordinators.map((c) => ({
          id: c.id,
          fullName: c.fullName,
          email: c.email,
          phone: c.phone || 'N/A',
          role: c.role,
          activeBookingsCount: c._count.coordinatedBookings
        }))
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/bookings/:id/expedited-payment-exception
   * Authorized expedited / exceptional initial 50% payment override:
   * - ADMIN_DIRECTOR may approve/reject exceptional payment arrangements for any booking.
   * - COORDINATOR may approve expedited payment arrangements strictly for urgent FUNERAL_SUPPORT bookings.
   * - Mandatory reason required; full audit trail & customer notification recorded.
   */
  static async decideExpeditedPaymentException(req, res, next) {
    try {
      const { id } = req.params;
      const { decision = 'APPROVE', reason = '' } = req.body || {};
      const normalizedDecision = String(decision || '').trim().toUpperCase();
      const trimmedReason = String(reason || '').trim();

      if (!['APPROVE', 'REJECT'].includes(normalizedDecision)) {
        throw new AppError("decision must be 'APPROVE' or 'REJECT'.", 400);
      }
      if (!trimmedReason) {
        throw new AppError('A mandatory reason is required to approve or reject a payment exception.', 400);
      }

      const existing = await prisma.booking.findUnique({
        where: { id },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      });

      if (!existing) {
        throw new AppError('Booking request not found.', 404);
      }
      if (['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(existing.status)) {
        throw new AppError(`Cannot modify payment exception on a ${existing.status.toLowerCase()} booking.`, 400);
      }

      const isUrgentFuneral = BookingWorkflowService.isFuneralSupportCategory(existing.eventType) && Boolean(existing.isUrgent);
      if (req.user.role !== ROLES.ADMIN_DIRECTOR) {
        if (!(req.user.role === ROLES.COORDINATOR && isUrgentFuneral)) {
          throw new AppError(
            'Only Executive Administration can authorize exceptional payment overrides for non-funeral or standard events. Coordinators may only authorize expedited payment arrangements for urgent Funeral Support bookings.',
            403,
            null,
            'PAYMENT_EXCEPTION_UNAUTHORIZED'
          );
        }
      }

      const isApproved = normalizedDecision === 'APPROVE';
      const nowTs = new Date();
      const historyTag = isApproved ? '[EXPEDITED_PAYMENT_APPROVED]' : '[RUSH_PAYMENT_REVOKED]';
      const auditAction = isApproved ? 'EXPEDITED_PAYMENT_EXCEPTION_APPROVED' : 'EXPEDITED_PAYMENT_EXCEPTION_REJECTED';

      const updatedBooking = await prisma.$transaction(async (tx) => {
        const updated = await tx.booking.update({
          where: { id },
          data: {
            expeditedPaymentApproved: isApproved,
            expeditedPaymentReason: trimmedReason,
            expeditedPaymentById: req.user.id,
            expeditedPaymentAt: nowTs,
            statusHistory: {
              create: {
                previousStatus: existing.status,
                newStatus: existing.status,
                changedById: req.user.id,
                reason: `${historyTag} ${isApproved ? 'Authorized' : 'Rejected'} by ${req.user.fullName} (${req.user.role}): ${trimmedReason}`
              }
            }
          },
          include: {
            customer: { select: { id: true, fullName: true, email: true, phone: true } },
            assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
            expeditedPaymentBy: { select: { id: true, fullName: true, role: true } }
          }
        });

        if (tx.auditLog?.create) {
          await tx.auditLog.create({
            data: {
              actorId: req.user.id,
              action: auditAction,
              entity: 'Booking',
              entityId: existing.id,
              priorState: {
                expeditedPaymentApproved: Boolean(existing.expeditedPaymentApproved),
                expeditedPaymentReason: existing.expeditedPaymentReason || null
              },
              newState: {
                expeditedPaymentApproved: isApproved,
                approverId: req.user.id,
                approverName: req.user.fullName,
                approverRole: req.user.role,
                decidedAt: nowTs.toISOString(),
                eventType: existing.eventType,
                isUrgent: Boolean(existing.isUrgent)
              },
              reason: trimmedReason
            }
          });
        }

        if (tx.notification?.create && existing.customerId) {
          await tx.notification.create({
            data: {
              recipientId: existing.customerId,
              title: isApproved ? 'Expedited Payment Arrangement Approved' : 'Exceptional Payment Request Declined',
              message: isApproved
                ? `An authorized ${isUrgentFuneral ? 'urgent Funeral Support expedited' : 'exceptional'} payment arrangement was approved for "${existing.title}" (${existing.reference}). Note: "${trimmedReason}"`
                : `Your exceptional payment request for "${existing.title}" (${existing.reference}) was declined (${trimmedReason}). Please coordinate an updated future date.`,
              type: 'PAYMENT',
              link: `/portal/payments?bookingId=${existing.id}`
            }
          });
        }

        return updated;
      });

      return sendSuccess(
        res,
        200,
        isApproved ? 'Expedited/exceptional payment exception approved.' : 'Exceptional payment request rejected.',
        { decision: normalizedDecision, booking: updatedBooking }
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/bookings/:id/schedule
   * Update event timeline, venue, eventStatus, setup/teardown times, and coordinator
   */
  static async updateEventSchedule(req, res, next) {
    try {
      const { id } = req.params;
      const {
        title,
        eventType,
        preferredDate,
        startTime,
        endTime,
        setupStartTime,
        teardownEndTime,
        locationName,
        locationAddress,
        guestCount,
        eventStatus,
        assignedCoordinatorId,
        allowRushOverride = false
      } = req.body;

      const existing = await prisma.booking.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError('Booking not found.', 404);
      }
      if (eventStatus === 'COMPLETED') {
        throw new AppError(
          'Use the event completion action to record completion and reconcile the contract balance.',
          409,
          null,
          'USE_EVENT_COMPLETION_ACTION'
        );
      }
      if (
        eventStatus &&
        (existing.status === 'COMPLETED' || existing.eventStatus === 'COMPLETED')
      ) {
        throw new AppError('A completed event cannot be reopened through schedule editing.', 409);
      }

      const targetEventType = eventType || existing.eventType;
      const targetPreferredDate = preferredDate ? new Date(preferredDate) : existing.preferredDate;
      const targetStartTime =
        startTime !== undefined
          ? startTime
            ? BookingWorkflowService.resolveEventStartTimestampEAT(targetPreferredDate, startTime) || new Date(startTime)
            : null
          : existing.startTime;

      let datePolicy = null;
      if (preferredDate || eventType || startTime !== undefined) {
        datePolicy = BookingWorkflowService.assertBookingDatePolicy({
          eventType: targetEventType,
          preferredDate: targetPreferredDate,
          startTime: targetStartTime,
          userRole: req.user.role,
          allowRushOverride: Boolean(allowRushOverride)
        });
      }

      const updateData = {};
      if (title) updateData.title = title.trim();
      if (eventType) updateData.eventType = eventType;
      if (preferredDate) updateData.preferredDate = targetPreferredDate;
      if (datePolicy) {
        updateData.isUrgent = Boolean(datePolicy.isUrgent);
      }
      if (startTime !== undefined) updateData.startTime = targetStartTime;
      if (endTime !== undefined) updateData.endTime = endTime ? new Date(endTime) : null;
      if (setupStartTime !== undefined) updateData.setupStartTime = setupStartTime ? new Date(setupStartTime) : null;
      if (teardownEndTime !== undefined) updateData.teardownEndTime = teardownEndTime ? new Date(teardownEndTime) : null;
      if (locationName) updateData.locationName = locationName.trim();
      if (locationAddress !== undefined) updateData.locationAddress = locationAddress ? locationAddress.trim() : null;
      if (guestCount) updateData.guestCount = parseInt(guestCount, 10);
      if (eventStatus) updateData.eventStatus = eventStatus;
      if (assignedCoordinatorId !== undefined) updateData.assignedCoordinatorId = assignedCoordinatorId || null;

      const booking = await prisma.booking.update({
        where: { id },
        data: updateData,
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          package: { select: { id: true, name: true } },
          quotations: {
            where: { status: { in: ['SENT', 'ACCEPTED'] } },
            select: { id: true, version: true, totalAmount: true, status: true },
            orderBy: { version: 'desc' },
            take: 1
          },
          contracts: {
            where: { status: { not: 'CANCELLED' } },
            select: { id: true, status: true, version: true, totalAmount: true },
            orderBy: { version: 'desc' },
            take: 1
          },
          payments: {
            select: { id: true, amount: true, status: true, paymentType: true }
          },
          milestones: {
            select: { id: true, title: true, isCompleted: true, targetDate: true, order: true },
            orderBy: { order: 'asc' }
          },
          staffAssignments: {
            include: { staff: { select: { id: true, fullName: true, role: true } } }
          },
          partnerAssignments: {
            include: { partner: { select: { id: true, businessName: true, contactPerson: true } } }
          },
          items: {
            include: { service: { select: { id: true, name: true, category: true } } }
          }
        }
      });

      if ((preferredDate || eventType) && typeof prisma.contract?.findMany === 'function') {
        const deadlineInfo = BookingWorkflowService.getContractSigningDeadlineEAT(booking.preferredDate, booking.eventType);
        const openContracts = await prisma.contract.findMany({
          where: {
            bookingId: id,
            status: { notIn: ['SIGNED', 'CANCELLED', 'VOIDED', 'REJECTED', 'SUPERSEDED'] }
          }
        });
        for (const ct of openContracts || []) {
          const recalculated = BookingWorkflowService.computeContractDeadlineState({
            ...ct,
            deadlineStatus: 'ON_TRACK',
            overdueMarkedAt: null,
            overdueNotifiedAt: null,
            signingDeadlineAt: deadlineInfo?.deadlineTimestamp || null,
            booking
          });
          await prisma.contract.update({
            where: { id: ct.id },
            data: {
              signingDeadlineAt: deadlineInfo?.deadlineTimestamp || null,
              deadlineStatus: recalculated?.deadlineStatus || 'ON_TRACK',
              overdueMarkedAt: recalculated?.isOverdue ? ct.overdueMarkedAt || new Date() : null,
              overdueNotifiedAt: recalculated?.isOverdue ? ct.overdueNotifiedAt || null : null
            }
          });
        }
      }

      // Dispatch 6-Actor Category 7 (Event Schedule Updated to Customer & Operations Staff)
      emailNotificationService.sendEventScheduleUpdated({
        booking,
        customer: booking.customer,
        assignedStaff: booking.staffAssignments?.map((s) => s.staff) || []
      }).catch(() => {});

      return sendSuccess(res, 200, 'Event schedule updated successfully.', { booking });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = BookingController;

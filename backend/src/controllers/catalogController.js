const { prisma } = require('../config/prisma');
const { sendSuccess, AppError } = require('../utils/response');

const PRICING_UNITS = new Set(['PER_EVENT', 'PER_GUEST', 'PER_ORDER', 'PER_ITEM', 'PER_HOUR']);
async function validatePackageServices(tx, eventType, items) {
  const packageItems = Array.isArray(items) ? items : [];
  if (packageItems.some((item) => !item || typeof item.serviceId !== 'string' || !item.serviceId)) {
    throw new AppError('Each package item must reference a service.', 400);
  }
  if (packageItems.some((item) =>
    item.quantity !== undefined &&
    (!Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0)
  )) {
    throw new AppError('Package service quantities must be positive whole numbers.', 400);
  }
  const serviceIds = packageItems.map((item) => item.serviceId);
  if (new Set(serviceIds).size !== serviceIds.length) {
    throw new AppError('A package cannot include the same service more than once.', 400);
  }
  if (serviceIds.length === 0) return;

  const category = await tx.eventCategory.findFirst({
    where: { eventType },
    select: { id: true }
  });
  if (!category) throw new AppError('Select a valid event category for this package.', 400);

  const activeServices = await tx.service.findMany({
    where: {
      id: { in: serviceIds },
      isPublished: true,
      eventCategories: { some: { eventCategoryId: category.id } }
    },
    select: { id: true }
  });
  if (activeServices.length !== serviceIds.length) {
    throw new AppError('Packages can include only active services assigned to their event category.', 400);
  }
}

const normalizeServiceName = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
const SERVICE_CATEGORY_VALUES = new Set([
  'PHOTOGRAPHY', 'CATERING', 'DECORATION', 'CLOTHING_RENTAL', 'VENUE',
  'TRANSPORTATION', 'SOUND_LIGHTING', 'ENTERTAINMENT', 'PLANNING_COORDINATION', 'OTHER'
]);

async function validateServiceNameInCategories(tx, name, categoryIds, excludeId) {
  const normalizedName = normalizeServiceName(name);
  if (!normalizedName) throw new AppError('Service name is required.', 400);
  if (normalizedName.length < 2 || normalizedName.length > 100) {
    throw new AppError('Service name must be between 2 and 100 characters.', 400);
  }

  const candidates = await tx.service.findMany({
    where: {
      ...(excludeId ? { id: { not: excludeId } } : {}),
      isPublished: true,
      eventCategories: { some: { eventCategoryId: { in: categoryIds } } }
    },
    include: { eventCategories: { select: { eventCategoryId: true } } }
  });
  const targetIds = new Set(categoryIds);
  if (candidates.some((service) =>
    normalizeServiceName(service.name) === normalizedName &&
    service.eventCategories.some(({ eventCategoryId }) => targetIds.has(eventCategoryId))
  )) {
    throw new AppError('A service with this name already exists in one of the selected categories.', 409);
  }
}

async function validateCategoryIds(tx, categoryIds) {
  if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
    throw new AppError('Select at least one event category.', 400);
  }
  if (new Set(categoryIds).size !== categoryIds.length) {
    throw new AppError('Event categories cannot be repeated.', 400);
  }
  const categories = await tx.eventCategory.findMany({
    where: { id: { in: categoryIds } },
    select: { id: true }
  });
  if (categories.length !== categoryIds.length) {
    throw new AppError('One or more event categories are invalid.', 400);
  }
}

function filterPackageItems(packageRecord) {
  const allItems = packageRecord.items || [];
  const items = allItems.filter(({ service }) =>
    service?.isPublished &&
    service.eventCategories?.some(({ eventCategory }) =>
      eventCategory?.eventType === packageRecord.eventType
    )
  );
  return items.length === allItems.length ? { ...packageRecord, items } : null;
}

class CatalogController {
  static async getCategories(req, res, next) {
    try {
      const categories = await prisma.eventCategory.findMany({
        include: {
          services: {
            where: { service: { isPublished: true } },
            include: { service: true },
            orderBy: { service: { name: 'asc' } }
          }
        },
        orderBy: { title: 'asc' }
      });
      return sendSuccess(res, 200, 'Event categories retrieved successfully.', {
        count: categories.length,
        categories: categories.map((category) => ({
          ...category,
          services: category.services.map(({ service }) => service)
        }))
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/catalog/services
   * List all published services (categorized, optional filter)
   */
  static async getServices(req, res, next) {
    try {
      const { category, eventCategoryId, eventType, search } = req.query;

      const where = { isPublished: true };
      if (category) {
        where.category = category;
      }
      if (eventCategoryId) {
        where.eventCategories = { some: { eventCategoryId } };
      } else if (eventType) {
        where.eventCategories = { some: { eventCategory: { eventType } } };
      }
      if (search) {
        where.OR = [
          { name: { contains: search } },
          { description: { contains: search } }
        ];
      }

      const services = await prisma.service.findMany({
        where,
        include: {
          eventCategories: { select: { eventCategoryId: true } }
        },
        orderBy: [{ category: 'asc' }, { name: 'asc' }]
      });

      return sendSuccess(res, 200, 'Services retrieved successfully.', {
        count: services.length,
        services
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/catalog/services/:id
   */
  static async getServiceById(req, res, next) {
    try {
      const { id } = req.params;
      const service = await prisma.service.findUnique({
        where: { id }
      });

      if (!service || !service.isPublished) {
        throw new AppError('Service not found or is not currently active.', 404);
      }

      return sendSuccess(res, 200, 'Service retrieved successfully.', { service });
    } catch (err) {
      next(err);
    }
  }

  static async getAdminServices(req, res, next) {
    try {
      const services = await prisma.service.findMany({
        include: {
          eventCategories: {
            include: {
              eventCategory: { select: { id: true, title: true, eventType: true } }
            }
          }
        },
        orderBy: [{ catalogKey: 'asc' }, { name: 'asc' }]
      });
      return sendSuccess(res, 200, 'Services retrieved successfully.', { count: services.length, services });
    } catch (err) {
      next(err);
    }
  }

  static async updateService(req, res, next) {
    try {
      const { id } = req.params;
      const { name, description, startingPrice, pricingUnit, images, isPublished, category, categoryIds } = req.body;
      const service = await prisma.$transaction(async (tx) => {
        const existing = await tx.service.findUnique({
          where: { id },
          include: { eventCategories: { select: { eventCategoryId: true } } }
        });
        if (!existing) throw new AppError('Service not found.', 404);

        const nextCategoryIds = categoryIds !== undefined
          ? categoryIds
          : existing.eventCategories.map(({ eventCategoryId }) => eventCategoryId);
        await validateCategoryIds(tx, nextCategoryIds);
        const nextName = name !== undefined ? String(name).trim().replace(/\s+/g, ' ') : existing.name;
        await validateServiceNameInCategories(tx, nextName, nextCategoryIds, id);

        const data = {};
        if (name !== undefined) data.name = nextName;
        if (description !== undefined) {
          if (typeof description !== 'string') throw new AppError('description must be a string.', 400);
          data.description = description;
        }
        if (category !== undefined) {
          if (!SERVICE_CATEGORY_VALUES.has(category)) throw new AppError('Invalid service category.', 400);
          data.category = category;
        }
        if (startingPrice !== undefined) {
          data.startingPrice = startingPrice === null || startingPrice === ''
            ? null
            : Number(startingPrice);
          if (data.startingPrice !== null && (!Number.isFinite(data.startingPrice) || data.startingPrice < 0)) {
            throw new AppError('startingPrice must be a non-negative number or null.', 400);
          }
        }
        if (pricingUnit !== undefined) {
          if (pricingUnit !== null && !PRICING_UNITS.has(pricingUnit)) {
            throw new AppError('Invalid pricing unit.', 400);
          }
          data.pricingUnit = pricingUnit;
        }
        if (images !== undefined) {
          if (images !== null && (!Array.isArray(images) || images.some((image) => typeof image !== 'string'))) {
            throw new AppError('images must be an array of URLs or null.', 400);
          }
          data.images = images;
        }
        if (isPublished !== undefined) {
          if (typeof isPublished !== 'boolean') throw new AppError('isPublished must be a boolean.', 400);
          data.isPublished = isPublished;
        }
        if (Object.keys(data).length === 0 && categoryIds === undefined) {
          throw new AppError('Provide at least one service field to update.', 400);
        }

        const updated = await tx.service.update({ where: { id }, data });
        if (categoryIds !== undefined) {
          await tx.eventCategoryService.deleteMany({ where: { serviceId: id } });
          await tx.eventCategoryService.createMany({
            data: nextCategoryIds.map((eventCategoryId) => ({ eventCategoryId, serviceId: id }))
          });
        }
        return tx.service.findUnique({
          where: { id: updated.id },
          include: { eventCategories: { include: { eventCategory: true } } }
        });
      });
      return sendSuccess(res, 200, 'Service updated successfully.', { service });
    } catch (err) {
      next(err);
    }
  }

  static async createService(req, res, next) {
    try {
      const { name, description = '', startingPrice = null, pricingUnit = null, images = null, isPublished = true, category = 'OTHER', categoryIds } = req.body;
      const service = await prisma.$transaction(async (tx) => {
        await validateCategoryIds(tx, categoryIds);
        await validateServiceNameInCategories(tx, name, categoryIds);
        if (!SERVICE_CATEGORY_VALUES.has(category)) throw new AppError('Invalid service category.', 400);
        if (typeof description !== 'string') throw new AppError('description must be a string.', 400);
        if (images !== null && (!Array.isArray(images) || images.some((image) => typeof image !== 'string'))) {
          throw new AppError('images must be an array of URLs or null.', 400);
        }
        if (typeof isPublished !== 'boolean') throw new AppError('isPublished must be a boolean.', 400);
        let price = startingPrice === null || startingPrice === '' ? null : Number(startingPrice);
        if (price !== null && (!Number.isFinite(price) || price < 0)) {
          throw new AppError('startingPrice must be a non-negative number or null.', 400);
        }
        if (pricingUnit !== null && !PRICING_UNITS.has(pricingUnit)) {
          throw new AppError('Invalid pricing unit.', 400);
        }

        const created = await tx.service.create({
          data: {
            name: String(name).trim().replace(/\s+/g, ' '),
            description,
            category,
            startingPrice: price,
            pricingUnit,
            currency: 'ETB',
            images,
            isPublished
          }
        });
        await tx.eventCategoryService.createMany({
          data: categoryIds.map((eventCategoryId) => ({ eventCategoryId, serviceId: created.id }))
        });
        return tx.service.findUnique({
          where: { id: created.id },
          include: { eventCategories: { include: { eventCategory: true } } }
        });
      });
      return sendSuccess(res, 201, 'Service created successfully.', { service });
    } catch (err) {
      next(err);
    }
  }

  static async deleteService(req, res, next) {
    try {
      const { id } = req.params;
      await prisma.$transaction(async (tx) => {
        const service = await tx.service.findUnique({ where: { id } });
        if (!service) throw new AppError('Service not found.', 404);

        const [bookingItems, packageItems, partnerServices, quotationRefs, contractRefs] =
          await Promise.all([
            tx.bookingItem.count({ where: { serviceId: id } }),
            tx.packageItem.count({ where: { serviceId: id } }),
            tx.partnerService.count({ where: { serviceId: id } }),
            tx.quotationLineItem.count({ where: { serviceRef: id } }),
            tx.contractServiceSnapshot.count({ where: { serviceRef: id } })
          ]);

        if (bookingItems + packageItems + partnerServices + quotationRefs + contractRefs > 0) {
          await tx.service.update({ where: { id }, data: { isPublished: false } });
          return;
        }

        await tx.eventCategoryService.deleteMany({ where: { serviceId: id } });
        await tx.service.delete({ where: { id } });
      });
      return sendSuccess(res, 200, 'Service removed successfully. Referenced services are archived instead.');
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/catalog/packages
   * List curated packages (Shimglina, Weddings, Corporate, etc.)
   */
  static async getPackages(req, res, next) {
    try {
      const { eventType } = req.query;

      const where = { isPublished: true };
      if (eventType) {
        where.eventType = eventType;
      }

      const packages = await prisma.package.findMany({
        where,
        include: {
          items: {
            where: { isActive: true },
            include: {
              service: {
                include: {
                  eventCategories: {
                    include: { eventCategory: { select: { eventType: true } } }
                  }
                }
              }
            }
          }
        },
        orderBy: { price: 'asc' }
      });

      const visiblePackages = packages
        .map(filterPackageItems)
        .filter((pkg) => pkg && pkg.items.length > 0);
      return sendSuccess(res, 200, 'Packages retrieved successfully.', {
        count: visiblePackages.length,
        packages: visiblePackages
      });
    } catch (err) {
      next(err);
    }
  }

  static async getAdminPackages(req, res, next) {
    try {
      const packages = await prisma.package.findMany({
        include: {
          items: {
            include: { service: true },
            orderBy: { createdAt: 'asc' }
          }
        },
        orderBy: { name: 'asc' }
      });
      return sendSuccess(res, 200, 'Admin packages retrieved successfully.', {
        count: packages.length,
        packages
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/catalog/packages/:id
   */
  static async getPackageById(req, res, next) {
    try {
      const { id } = req.params;
      const packageItem = await prisma.package.findFirst({
        where: { id, isPublished: true },
        include: {
          items: {
            where: { isActive: true },
            include: {
              service: {
                include: {
                  eventCategories: {
                    include: { eventCategory: { select: { eventType: true } } }
                  }
                }
              }
            }
          }
        }
      });

      if (!packageItem) {
        throw new AppError('Package not found.', 404);
      }

      const visiblePackage = filterPackageItems(packageItem);
      if (visiblePackage.items.length === 0) throw new AppError('Package not found.', 404);
      return sendSuccess(res, 200, 'Package retrieved successfully.', { package: visiblePackage });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/catalog/packages
   * Authorized Coordinator or Admin creates a new package with items
   */
  static async createPackage(req, res, next) {
    try {
      const {
        name,
        eventType,
        description,
        durationHours,
        guestCapacityMin,
        guestCapacityMax,
        inclusions,
        exclusions,
        price,
        currency = 'ETB',
        isPublished = true,
        images,
        items = []
      } = req.body;

      if (!name || !eventType || price === undefined) {
        throw new AppError('name, eventType, and price are required.', 400);
      }
      if (price === null || String(price).trim() === '' || !Number.isFinite(Number(price)) || Number(price) < 0) {
        throw new AppError('Package price must be a non-negative amount.', 400);
      }
      if (!Array.isArray(items)) {
        throw new AppError('Package items must be an array.', 400);
      }
      if (isPublished && items.length === 0) {
        throw new AppError('A published package must include at least one active service.', 400);
      }
      if (typeof isPublished !== 'boolean') throw new AppError('isPublished must be a boolean.', 400);

      const createdPackage = await prisma.$transaction(async (tx) => {
        await validatePackageServices(tx, eventType, items);
        const pkg = await tx.package.create({
          data: {
            name,
            eventType,
            description: description || '',
            durationHours: durationHours ? parseInt(durationHours, 10) : null,
            guestCapacityMin: guestCapacityMin ? parseInt(guestCapacityMin, 10) : null,
            guestCapacityMax: guestCapacityMax ? parseInt(guestCapacityMax, 10) : null,
            inclusions: inclusions || null,
            exclusions: exclusions || null,
            price: Number(price),
            currency,
            isPublished: Boolean(isPublished),
            images: images || null
          }
        });

        if (Array.isArray(items) && items.length > 0) {
          for (const it of items) {
            if (it.serviceId) {
              await tx.packageItem.create({
                data: {
                  packageId: pkg.id,
                  serviceId: it.serviceId,
                  quantity: it.quantity ? parseInt(it.quantity, 10) : 1,
                  notes: it.notes || null
                }
              });
            }
          }
        }

        return tx.package.findUnique({
          where: { id: pkg.id },
          include: {
            items: { include: { service: true } }
          }
        });
      });

      return sendSuccess(res, 201, 'Package created successfully.', { package: createdPackage });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PUT /api/catalog/packages/:id
   * Update existing package
   */
  static async updatePackage(req, res, next) {
    try {
      const { id } = req.params;
      const {
        name,
        eventType,
        description,
        durationHours,
        guestCapacityMin,
        guestCapacityMax,
        inclusions,
        exclusions,
        price,
        currency,
        isPublished,
        images,
        items
      } = req.body;

      const existing = await prisma.package.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError('Package not found.', 404);
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (items !== undefined && !Array.isArray(items)) {
          throw new AppError('Package items must be an array.', 400);
        }
        const nextItems = Array.isArray(items)
          ? items
          : await tx.packageItem.findMany({ where: { packageId: id, isActive: true }, select: { serviceId: true } });
        if ((isPublished ?? existing.isPublished) && nextItems.length === 0) {
          throw new AppError('A published package must include at least one active service.', 400);
        }
        if (price !== undefined && (
          price === null || String(price).trim() === '' ||
          !Number.isFinite(Number(price)) || Number(price) < 0
        )) {
          throw new AppError('Package price must be a non-negative amount.', 400);
        }
        if (isPublished !== undefined && typeof isPublished !== 'boolean') {
          throw new AppError('isPublished must be a boolean.', 400);
        }
        await validatePackageServices(
          tx,
          eventType || existing.eventType,
          nextItems.map((item) => ({ serviceId: item.serviceId }))
        );

        const data = {};
        if (name !== undefined) data.name = name;
        if (eventType !== undefined) data.eventType = eventType;
        if (description !== undefined) data.description = description;
        if (durationHours !== undefined) data.durationHours = durationHours ? parseInt(durationHours, 10) : null;
        if (guestCapacityMin !== undefined) data.guestCapacityMin = guestCapacityMin ? parseInt(guestCapacityMin, 10) : null;
        if (guestCapacityMax !== undefined) data.guestCapacityMax = guestCapacityMax ? parseInt(guestCapacityMax, 10) : null;
        if (inclusions !== undefined) data.inclusions = inclusions;
        if (exclusions !== undefined) data.exclusions = exclusions;
        if (price !== undefined) data.price = Number(price);
        if (currency !== undefined) data.currency = currency;
        if (isPublished !== undefined) data.isPublished = Boolean(isPublished);
        if (images !== undefined) data.images = images;

        await tx.package.update({
          where: { id },
          data
        });

        if (Array.isArray(items)) {
          const desiredIds = items.map((item) => item.serviceId);
          await tx.packageItem.updateMany({
            where: {
              packageId: id,
              isActive: true,
              ...(desiredIds.length ? { serviceId: { notIn: desiredIds } } : {})
            },
            data: { isActive: false }
          });
          for (const it of items) {
            if (it.serviceId) {
              const prior = await tx.packageItem.findFirst({
                where: { packageId: id, serviceId: it.serviceId },
                select: { id: true }
              });
              if (prior) {
                await tx.packageItem.update({
                  where: { id: prior.id },
                  data: {
                    isActive: true,
                    quantity: it.quantity ? parseInt(it.quantity, 10) : 1,
                    notes: it.notes || null
                  }
                });
              } else {
                await tx.packageItem.create({
                  data: {
                    packageId: id,
                    serviceId: it.serviceId,
                    quantity: it.quantity ? parseInt(it.quantity, 10) : 1,
                    notes: it.notes || null
                  }
                });
              }
            }
          }
        }

        return tx.package.findUnique({
          where: { id },
          include: { items: { include: { service: true } } }
        });
      });

      return sendSuccess(res, 200, 'Package updated successfully.', { package: updated });
    } catch (err) {
      next(err);
    }
  }

  /**
   * DELETE /api/catalog/packages/:id
   * Soft-deactivate or delete package (Admin only)
   */
  static async deletePackage(req, res, next) {
    try {
      const { id } = req.params;
      const existing = await prisma.package.findUnique({
        where: { id },
        include: { bookings: { select: { id: true }, take: 1 } }
      });

      if (!existing) {
        throw new AppError('Package not found.', 404);
      }

      const [quotationReferences, quotationLineItemReferences] = await Promise.all([
        prisma.quotation.count({ where: { packageId: id } }),
        prisma.quotationLineItem.count({ where: { packageId: id } })
      ]);
      if (
        (existing.bookings && existing.bookings.length > 0) ||
        quotationReferences > 0 ||
        quotationLineItemReferences > 0
      ) {
        await prisma.package.update({
          where: { id },
          data: { isPublished: false }
        });
        return sendSuccess(res, 200, 'Package has historical records; unpublished successfully.');
      }

      await prisma.packageItem.deleteMany({ where: { packageId: id } });
      await prisma.package.delete({ where: { id } });

      return sendSuccess(res, 200, 'Package deleted successfully.');
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/catalog/gallery
   * Public gallery of past events
   */
  static async getGallery(req, res, next) {
    try {
      const { eventType, featured } = req.query;

      const where = { isPublished: true };
      if (eventType) {
        where.eventType = eventType;
      }
      if (featured === 'true') {
        where.featured = true;
      }

      const items = await prisma.eventGallery.findMany({
        where,
        orderBy: [{ order: 'asc' }, { createdAt: 'desc' }]
      });

      return sendSuccess(res, 200, 'Gallery items retrieved successfully.', {
        count: items.length,
        items
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/catalog/reviews
   * Public approved customer reviews/testimonials
   */
  static async getReviews(req, res, next) {
    try {
      const reviews = await prisma.review.findMany({
        where: { isApprovedForPublic: true },
        select: {
          id: true,
          rating: true,
          comment: true,
          createdAt: true,
          booking: {
            select: {
              eventType: true,
              city: true
            }
          },
          customer: {
            select: {
              fullName: true
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: 20
      });

      // Anonymize/Format customer names (e.g., Abebe B.) for privacy
      const formatted = reviews.map((r) => {
        const parts = r.customer.fullName.split(' ');
        const displayName = parts.length > 1 ? `${parts[0]} ${parts[1][0]}.` : parts[0];
        return {
          id: r.id,
          rating: r.rating,
          comment: r.comment,
          eventType: r.booking.eventType,
          city: r.booking.city,
          customerName: displayName,
          createdAt: r.createdAt
        };
      });

      return sendSuccess(res, 200, 'Public reviews retrieved successfully.', {
        count: formatted.length,
        reviews: formatted
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = CatalogController;

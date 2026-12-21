const { prisma } = require('../config/prisma');
const { ROLES } = require('../config/roles');
const { sendSuccess, AppError } = require('../utils/response');
const { assertBranchAccess, canAccessAllBranches } = require('../utils/branchScope');
const employeeBranchAssignmentService = require('../services/employeeBranchAssignmentService');

const normalizeCity = (city) => String(city || '').trim();

const resolveBranchReport = async (branchId) => {
  const [payments, bookings, refunds] = await Promise.all([
    prisma.payment.findMany({
      where: { booking: { branchId } },
      include: {
        booking: { select: { id: true, eventType: true, reference: true } }
      }
    }),
    prisma.booking.findMany({
      where: {
        branchId,
        contracts: { some: { status: 'SIGNED' } }
      },
      include: {
        contracts: { where: { status: 'SIGNED' }, orderBy: { version: 'desc' }, take: 1 },
        payments: { where: { status: 'VERIFIED' } },
        refunds: { where: { status: 'PROCESSED' } }
      }
    }),
    prisma.refund.findMany({
      where: { status: 'PROCESSED', booking: { branchId } },
      select: { amount: true }
    })
  ]);

  const verifiedPayments = payments.filter((payment) =>
    payment.status === 'VERIFIED' && payment.environment !== 'TEST'
  );
  const pendingPayments = payments.filter((payment) =>
    ['SUBMITTED', 'UNDER_REVIEW'].includes(payment.status)
  );
  const verifiedRevenue = verifiedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const pendingAmount = pendingPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const processedRefunds = refunds.reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
  const revenueByEventCategory = {};
  const paymentTrends = {};

  verifiedPayments.forEach((payment) => {
    const category = payment.booking?.eventType || 'OTHER';
    revenueByEventCategory[category] = (revenueByEventCategory[category] || 0) + Number(payment.amount || 0);
    const month = payment.paymentDate
      ? new Date(payment.paymentDate).toISOString().slice(0, 7)
      : 'Unknown';
    paymentTrends[month] = (paymentTrends[month] || 0) + Number(payment.amount || 0);
  });

  let outstandingBalance = 0;
  let outstandingBookings = 0;
  for (const booking of bookings) {
    const contractTotal = Number(booking.contracts?.[0]?.totalAmount || 0);
    const paid = (booking.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const refunded = (booking.refunds || []).reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
    const outstanding = Math.max(0, contractTotal - paid + refunded);
    if (outstanding > 0) {
      outstandingBalance += outstanding;
      outstandingBookings += 1;
    }
  }

  return {
    verifiedRevenue,
    pendingPaymentsAmount: pendingAmount,
    outstandingBalance,
    outstandingBookings,
    processedRefunds,
    revenueByEventCategory,
    paymentTrends
  };
};

class BranchController {
  static async getBranches(req, res, next) {
    try {
      const branchScope = canAccessAllBranches(req.user)
        ? {}
        : { id: req.user.branchId };
      if (!canAccessAllBranches(req.user) && !req.user.branchId) {
        throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
      }
      const branches = await prisma.branch.findMany({
        where: branchScope,
        include: {
          serviceAreas: { where: { isActive: true }, orderBy: { city: 'asc' } },
          employees: {
            where: { status: 'ACTIVE' },
            select: { id: true, fullName: true, email: true, role: true, status: true }
          },
          _count: { select: { bookings: true, employees: true } }
        },
        orderBy: { name: 'asc' }
      });
      return sendSuccess(res, 200, 'Branches retrieved.', { branches });
    } catch (err) {
      next(err);
    }
  }

  static async getBranchDetails(req, res, next) {
    try {
      const { id } = req.params;
      assertBranchAccess(req.user, id);
      const branch = await prisma.branch.findUnique({
        where: { id },
        include: {
          serviceAreas: { orderBy: { city: 'asc' } },
          venues: {
            include: { city: { select: { id: true, city: true } } },
            orderBy: { name: 'asc' }
          },
          employees: {
            select: { id: true, fullName: true, email: true, phone: true, role: true, status: true }
          },
          employeeAssignments: {
            orderBy: { assignedAt: 'desc' },
            include: {
              user: { select: { id: true, fullName: true, email: true, role: true } },
              assignedBy: { select: { id: true, fullName: true } }
            }
          },
          _count: { select: { bookings: true, employees: true } }
        }
      });
      if (!branch) throw new AppError('Branch not found.', 404);
      const report = await resolveBranchReport(id);
      return sendSuccess(res, 200, 'Branch details retrieved.', { branch, report });
    } catch (err) {
      next(err);
    }
  }

  static async createBranch(req, res, next) {
    try {
      const { code, name, description, address, phone, email } = req.body;
      if (!code || !name) throw new AppError('Branch code and name are required.', 400);
      const branch = await prisma.branch.create({
        data: {
          code: code.trim().toUpperCase(),
          name: name.trim(),
          description: description?.trim() || null,
          address: address?.trim() || null,
          phone: phone?.trim() || null,
          email: email?.trim() || null
        }
      });
      return sendSuccess(res, 201, 'Branch created.', { branch });
    } catch (err) {
      next(err);
    }
  }

  static async updateBranch(req, res, next) {
    try {
      const { id } = req.params;
      const updateData = {};
      ['code', 'name', 'description', 'address', 'phone', 'email', 'isActive'].forEach((field) => {
        if (req.body[field] !== undefined) {
          updateData[field] = field === 'code'
            ? req.body[field].trim().toUpperCase()
            : typeof req.body[field] === 'string'
              ? req.body[field].trim()
              : req.body[field];
        }
      });
      const branch = await prisma.branch.update({ where: { id }, data: updateData });
      return sendSuccess(res, 200, 'Branch updated.', { branch });
    } catch (err) {
      next(err);
    }
  }

  static async addServiceArea(req, res, next) {
    try {
      const { id } = req.params;
      const city = normalizeCity(req.body.city);
      if (!city) throw new AppError('City is required.', 400);
      const area = await prisma.branchServiceArea.create({
        data: { branchId: id, city }
      });
      return sendSuccess(res, 201, 'Service area added.', { area });
    } catch (err) {
      next(err);
    }
  }

  static async removeServiceArea(req, res, next) {
    try {
      const { id, areaId } = req.params;
      const area = await prisma.branchServiceArea.findUnique({ where: { id: areaId } });
      if (!area || area.branchId !== id) throw new AppError('Service area not found.', 404);
      await prisma.branchServiceArea.update({
        where: { id: areaId },
        data: { isActive: false }
      });
      return sendSuccess(res, 200, 'Service area deactivated.');
    } catch (err) {
      next(err);
    }
  }

  static async updateServiceArea(req, res, next) {
    try {
      const { id, areaId } = req.params;
      const current = await prisma.branchServiceArea.findUnique({
        where: { id: areaId }
      });
      if (!current || current.branchId !== id) {
        throw new AppError('City service area not found.', 404);
      }

      const targetBranchId = req.body.branchId || id;
      const branch = await prisma.branch.findUnique({ where: { id: targetBranchId } });
      if (!branch || !branch.isActive) {
        throw new AppError('Active target branch not found.', 404);
      }

      const city = normalizeCity(req.body.city || current.city);
      if (!city) throw new AppError('City name is required.', 400);

      await prisma.$transaction(async (tx) => {
        await tx.branchServiceArea.update({
          where: { id: areaId },
          data: {
            city,
            branchId: targetBranchId,
            ...(req.body.isActive !== undefined ? { isActive: Boolean(req.body.isActive) } : {})
          }
        });
        if (targetBranchId !== current.branchId) {
          await tx.venue.updateMany({
            where: { cityId: areaId },
            data: { branchId: targetBranchId }
          });
        }
      });

      return sendSuccess(res, 200, 'City service area updated.');
    } catch (err) {
      next(err);
    }
  }

  static async createVenue(req, res, next) {
    try {
      const { id } = req.params;
      const { cityId, name, type = 'VENUE', address, phone, description, isSuggested = true } = req.body;
      if (!cityId || !name?.trim()) {
        throw new AppError('City and venue name are required.', 400);
      }
      if (!['HOTEL', 'VENUE'].includes(type)) {
        throw new AppError('Venue type must be HOTEL or VENUE.', 400);
      }

      const city = await prisma.branchServiceArea.findUnique({
        where: { id: cityId },
        include: { branch: { select: { id: true, isActive: true } } }
      });
      if (
        !city ||
        !city.isActive ||
        !city.branch?.isActive ||
        city.branchId !== id
      ) {
        throw new AppError('City does not belong to this active branch.', 400, null, 'CITY_BRANCH_MISMATCH');
      }

      const venue = await prisma.venue.create({
        data: {
          name: name.trim(),
          type,
          branchId: id,
          cityId,
          address: address?.trim() || null,
          phone: phone?.trim() || null,
          description: description?.trim() || null,
          isSuggested: Boolean(isSuggested)
        }
      });
      return sendSuccess(res, 201, 'Venue created.', { venue });
    } catch (err) {
      next(err);
    }
  }

  static async updateVenue(req, res, next) {
    try {
      const { id, venueId } = req.params;
      const existing = await prisma.venue.findUnique({
        where: { id: venueId },
        include: { city: { select: { id: true, branchId: true, isActive: true } } }
      });
      if (!existing || existing.branchId !== id) {
        throw new AppError('Venue not found in this branch.', 404);
      }

      const targetCityId = req.body.cityId || existing.cityId;
      const city = await prisma.branchServiceArea.findUnique({
        where: { id: targetCityId },
        include: { branch: { select: { id: true, isActive: true } } }
      });
      if (
        !city ||
        !city.isActive ||
        !city.branch?.isActive ||
        city.branchId !== id
      ) {
        throw new AppError('Venue city does not belong to this active branch.', 400, null, 'CITY_BRANCH_MISMATCH');
      }

      const updateData = {};
      if (req.body.name !== undefined) updateData.name = req.body.name.trim();
      if (req.body.type !== undefined) {
        if (!['HOTEL', 'VENUE'].includes(req.body.type)) {
          throw new AppError('Venue type must be HOTEL or VENUE.', 400);
        }
        updateData.type = req.body.type;
      }
      if (req.body.address !== undefined) updateData.address = req.body.address?.trim() || null;
      if (req.body.phone !== undefined) updateData.phone = req.body.phone?.trim() || null;
      if (req.body.description !== undefined) updateData.description = req.body.description?.trim() || null;
      if (req.body.isSuggested !== undefined) updateData.isSuggested = Boolean(req.body.isSuggested);
      if (req.body.isActive !== undefined) updateData.isActive = Boolean(req.body.isActive);
      updateData.cityId = targetCityId;

      const venue = await prisma.venue.update({
        where: { id: venueId },
        data: updateData
      });
      return sendSuccess(res, 200, 'Venue updated.', { venue });
    } catch (err) {
      next(err);
    }
  }

  static async getVenues(req, res, next) {
    try {
      const { cityId } = req.query;
      if (!cityId) throw new AppError('cityId is required.', 400);
      const city = await prisma.branchServiceArea.findUnique({
        where: { id: cityId },
        include: { branch: { select: { id: true, name: true, isActive: true } } }
      });
      if (!city || !city.isActive || !city.branch?.isActive) {
        throw new AppError('City service area is unavailable.', 404);
      }
      const venues = await prisma.venue.findMany({
        where: {
          cityId,
          branchId: city.branchId,
          isActive: true
        },
        orderBy: [{ isSuggested: 'desc' }, { name: 'asc' }]
      });
      return sendSuccess(res, 200, 'Venues retrieved.', { venues, city });
    } catch (err) {
      next(err);
    }
  }

  static async assignEmployee(req, res, next) {
    try {
      const { id } = req.params;
      const { userId, reason } = req.body;
      if (!userId) throw new AppError('Employee userId is required.', 400);
      const change = await prisma.$transaction((tx) =>
        employeeBranchAssignmentService.updateEmployeeBranch(tx, {
          userId,
          branchId: id,
          actor: req.user,
          reason
        })
      );
      const emailSent = change
        ? await employeeBranchAssignmentService.sendBranchAssignmentEmail(change)
        : null;
      return sendSuccess(res, 200, change ? 'Employee assigned to branch.' : 'Employee already belongs to this branch.', {
        branchAssignment: {
          changed: Boolean(change),
          notificationSent: Boolean(change),
          emailSent
        }
      });
    } catch (err) {
      next(err);
    }
  }

  static async reassignBooking(req, res, next) {
    try {
      const { id, bookingId } = req.params;
      const { reason } = req.body;
      if (!reason?.trim()) throw new AppError('A reassignment reason is required.', 400);
      const [booking, branch] = await Promise.all([
        prisma.booking.findUnique({ where: { id: bookingId } }),
        prisma.branch.findUnique({ where: { id } })
      ]);
      if (!booking) throw new AppError('Booking not found.', 404);
      if (!branch || !branch.isActive) throw new AppError('Active branch not found.', 404);

      await prisma.$transaction(async (tx) => {
        await tx.booking.update({
          where: { id: bookingId },
          data: {
            branchId: id,
            routingStatus: 'ROUTED',
            assignedCoordinatorId: null
          }
        });
        await tx.bookingBranchAssignmentHistory.create({
          data: {
            bookingId,
            fromBranchId: booking.branchId,
            toBranchId: id,
            assignedById: req.user.id,
            reason: reason.trim()
          }
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'BOOKING_BRANCH_REASSIGNED',
            entity: 'BOOKING',
            entityId: bookingId,
            priorState: { branchId: booking.branchId },
            newState: { branchId: id },
            reason: reason.trim()
          }
        });
      });
      return sendSuccess(res, 200, 'Booking reassigned to branch.');
    } catch (err) {
      next(err);
    }
  }

  static async getCentralReviewBookings(req, res, next) {
    try {
      const bookings = await prisma.booking.findMany({
        where: { branchId: null, routingStatus: 'CENTRAL_REVIEW' },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true } }
        },
        orderBy: { createdAt: 'desc' }
      });
      return sendSuccess(res, 200, 'Central review queue retrieved.', { bookings });
    } catch (err) {
      next(err);
    }
  }

  static async getReports(req, res, next) {
    try {
      const branchId = req.query.branchId;
      if (branchId) {
        assertBranchAccess(req.user, branchId);
        const report = await resolveBranchReport(branchId);
        return sendSuccess(res, 200, 'Branch report retrieved.', { report });
      }
      if (!canAccessAllBranches(req.user)) {
        throw new AppError('Only the Admin Director can view consolidated reports.', 403);
      }
      const branches = await prisma.branch.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' }
      });
      const branchReports = [];
      for (const branch of branches) {
        branchReports.push({ branch, report: await resolveBranchReport(branch.id) });
      }
      const consolidated = branchReports.reduce((total, item) => ({
        verifiedRevenue: total.verifiedRevenue + item.report.verifiedRevenue,
        pendingPaymentsAmount: total.pendingPaymentsAmount + item.report.pendingPaymentsAmount,
        outstandingBalance: total.outstandingBalance + item.report.outstandingBalance,
        processedRefunds: total.processedRefunds + item.report.processedRefunds
      }), {
        verifiedRevenue: 0,
        pendingPaymentsAmount: 0,
        outstandingBalance: 0,
        processedRefunds: 0
      });
      return sendSuccess(res, 200, 'Consolidated report retrieved.', { consolidated, branches: branchReports });
    } catch (err) {
      next(err);
    }
  }

  static async getServiceAreas(req, res, next) {
    try {
      const areas = await prisma.branchServiceArea.findMany({
        where: { isActive: true, branch: { isActive: true } },
        select: { id: true, city: true, branch: { select: { id: true, name: true } } },
        orderBy: { city: 'asc' }
      });
      return sendSuccess(res, 200, 'Service areas retrieved.', { areas });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = BranchController;

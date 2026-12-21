const { prisma } = require('../config/prisma');
const { sendSuccess, AppError } = require('../utils/response');
const { ROLES } = require('../config/roles');
const AvailabilityService = require('../services/availabilityService');
const BookingWorkflowService = require('../services/bookingWorkflowService');
const emailNotificationService = require('../services/emailNotificationService');

/**
 * Enriches consultation appointment with dynamic outcome tracking.
 * If scheduled time has passed and no outcome is recorded (status not COMPLETED, CANCELLED, or NO_SHOW),
 * the appointment automatically surfaces with effectiveStatus: 'NEEDS_FOLLOW_UP'.
 */
function parseRescheduleRequestMeta(internalNotes) {
  if (!internalNotes || typeof internalNotes !== 'string') return null;
  const match = internalNotes.match(/\[RESCHEDULE_REQUEST_META:(\{.*?\})\]/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function stripRescheduleRequestMeta(internalNotes) {
  if (!internalNotes || typeof internalNotes !== 'string') return internalNotes || null;
  const cleaned = internalNotes.replace(/\[RESCHEDULE_REQUEST_META:\{.*?\}\]/g, '').trim();
  return cleaned || null;
}

function normalizeAndValidateParticipants(rawParticipants, primaryCustomerEmail = null, { allowInvalidIgnore = false } = {}) {
  if (rawParticipants === undefined || rawParticipants === null) return [];
  const items = Array.isArray(rawParticipants)
    ? rawParticipants
    : typeof rawParticipants === 'string'
      ? rawParticipants.split(/[,;\n]+/)
      : null;

  if (!items) {
    if (allowInvalidIgnore) return [];
    throw new AppError('additionalParticipants must be an array or comma-separated list of valid email addresses.', 400);
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const primaryNormalized = primaryCustomerEmail ? String(primaryCustomerEmail).trim().toLowerCase() : null;
  const seen = new Set();
  const validated = [];

  for (const item of items) {
    const rawEmail = typeof item === 'string' ? item : item?.email;
    if (!rawEmail || typeof rawEmail !== 'string' || !rawEmail.trim()) continue;
    const normalized = rawEmail.trim().toLowerCase();
    if (!emailRegex.test(normalized)) {
      if (allowInvalidIgnore) continue;
      throw new AppError(`Invalid participant email address: ${rawEmail.trim()}`, 400);
    }
    if (normalized === primaryNormalized || seen.has(normalized)) continue;
    seen.add(normalized);
    validated.push(normalized);
  }

  return validated;
}

function hasStaffConsultationAccess(user) {
  return [ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.STAFF].includes(user?.role);
}

const CONSULTATION_METHODS = ['IN_PERSON', 'AZRA_VOICE_CALL', 'AZRA_VIDEO_CALL', 'AZRA_CHAT'];
const MEETING_LOCATION_TYPES = ['AZRA_OFFICE', 'CUSTOMER_PREFERRED', 'OTHER_AGREED'];
const LEGACY_CONSULTATION_METHODS = {
  OFFICE_MEETING: 'IN_PERSON',
  VENUE_VISIT: 'IN_PERSON',
  PHONE_CALL: 'AZRA_VOICE_CALL',
  VIDEO_CALL: 'AZRA_VIDEO_CALL'
};

function normalizeConsultationMethod(method) {
  const normalized = LEGACY_CONSULTATION_METHODS[method] || method;
  if (!CONSULTATION_METHODS.includes(normalized)) {
    throw new AppError(`Invalid consultation method. Must be one of: ${CONSULTATION_METHODS.join(', ')}.`, 400);
  }
  return normalized;
}

function isLegacyMeetUrl(value) {
  return typeof value === 'string' && /^https:\/\/meet\.google\.com\//i.test(value.trim());
}

function resolveMeetingDetails({ method, meetingLocationType, locationOrLink, current = null }) {
  const normalizedMethod = normalizeConsultationMethod(method || current?.method);
  if (normalizedMethod !== 'IN_PERSON') {
    return { method: normalizedMethod, meetingLocationType: null, locationOrLink: null };
  }

  const legacyLocationType = {
    OFFICE_MEETING: 'AZRA_OFFICE',
    VENUE_VISIT: 'OTHER_AGREED'
  }[method || current?.method];
  const resolvedLocationType = meetingLocationType || current?.meetingLocationType || legacyLocationType;
  if (!MEETING_LOCATION_TYPES.includes(resolvedLocationType)) {
    throw new AppError('Choose AZRA Office, Customer Preferred Location, or Other Agreed Location.', 400);
  }

  const currentLocation = (!method || current?.method === method) && !isLegacyMeetUrl(current?.locationOrLink)
    ? current.locationOrLink
    : null;
  let resolvedLocation = locationOrLink !== undefined ? locationOrLink : currentLocation;
  if (resolvedLocation !== undefined && resolvedLocation !== null && typeof resolvedLocation !== 'string') {
    throw new AppError('Meeting location must be text.', 400);
  }
  if (resolvedLocationType === 'AZRA_OFFICE') {
    resolvedLocation = resolvedLocation?.trim() || 'AZRA Office, Bole, Addis Ababa';
  } else if (typeof resolvedLocation !== 'string' || !resolvedLocation.trim()) {
    throw new AppError('Enter the agreed physical meeting location.', 400);
  } else {
    resolvedLocation = resolvedLocation.trim();
  }

  if (resolvedLocation.length > 255) {
    throw new AppError('Meeting location must be 255 characters or fewer.', 400);
  }

  return {
    method: normalizedMethod,
    meetingLocationType: resolvedLocationType,
    locationOrLink: resolvedLocation
  };
}

function assertConsultationBranchAccess(user, booking = null) {
  if (!user || user.role === ROLES.ADMIN_DIRECTOR || user.role === ROLES.CUSTOMER) {
    return;
  }
  if (!user.branchId) {
    throw new AppError('Your account is not assigned to a branch.', 403, null, 'BRANCH_NOT_ASSIGNED');
  }
  if (booking) {
    if (!booking.branchId) {
      throw new AppError('This booking requires Central Admin Review.', 403, null, 'CENTRAL_REVIEW_REQUIRED');
    }
    if (booking.branchId !== user.branchId) {
      throw new AppError('This booking belongs to another branch.', 403, null, 'BRANCH_FORBIDDEN');
    }
  }
}

function isAuthorizedConsultationViewer(consultation, user) {
  if (!consultation || !user) return false;
  if (hasStaffConsultationAccess(user)) return true;
  if (user.role === ROLES.CUSTOMER) {
    if (consultation.customerId === user.id) return true;
    const participantEmails = normalizeAndValidateParticipants(consultation.additionalParticipants, null, {
      allowInvalidIgnore: true
    });
    const userEmail = user.email ? String(user.email).trim().toLowerCase() : '';
    return Boolean(userEmail && participantEmails.includes(userEmail));
  }
  return false;
}

function enrichConsultation(c) {
  if (!c) return c;
  const endTime = c.scheduledEndTime
    ? new Date(c.scheduledEndTime)
    : new Date(new Date(c.scheduledStartTime).getTime() + 60 * 60 * 1000);
  const isPast = endTime < new Date();
  const isUnfinalized = ['SCHEDULED', 'CONFIRMED', 'REQUESTED', 'RESCHEDULE_REQUESTED'].includes(c.status);
  const needsFollowUp = isPast && isUnfinalized;

  // Resolve outcome if not explicitly set (for existing database records and backward compatibility)
  let resolvedOutcome = c.outcome || null;
  if (!resolvedOutcome) {
    if (c.status === 'COMPLETED') {
      resolvedOutcome = 'MEETING_COMPLETED';
    } else if (c.status === 'CANCELLED') {
      resolvedOutcome = 'CANCELLED';
    } else if (c.status === 'NO_SHOW') {
      if (c.internalNotes && (c.internalNotes.includes('COORDINATOR_NO_SHOW') || c.internalNotes.includes('COORDINATOR_DID_NOT_ATTEND') || c.internalNotes.includes('COORDINATOR'))) {
        resolvedOutcome = 'COORDINATOR_NO_SHOW';
      } else {
        resolvedOutcome = 'CUSTOMER_NO_SHOW';
      }
    }
  }

  const resolvedParticipants = normalizeAndValidateParticipants(c.additionalParticipants, c.customer?.email, {
    allowInvalidIgnore: true
  });
  const legacyMethod = c.method;
  const method = LEGACY_CONSULTATION_METHODS[legacyMethod] || legacyMethod;
  const legacyLocationType = {
    OFFICE_MEETING: 'AZRA_OFFICE',
    VENUE_VISIT: 'OTHER_AGREED'
  }[legacyMethod];
  const rescheduleRequest = parseRescheduleRequestMeta(c.internalNotes);
  if (rescheduleRequest) {
    const requestedMethod = rescheduleRequest.method;
    rescheduleRequest.method = LEGACY_CONSULTATION_METHODS[requestedMethod] || requestedMethod;
    rescheduleRequest.meetingLocationType =
      rescheduleRequest.meetingLocationType ||
      ({
        OFFICE_MEETING: 'AZRA_OFFICE',
        VENUE_VISIT: 'OTHER_AGREED'
      })[requestedMethod] ||
      null;
    if (rescheduleRequest.method !== 'IN_PERSON' || isLegacyMeetUrl(rescheduleRequest.locationOrLink)) {
      rescheduleRequest.locationOrLink = null;
    }
  }
  const safeConsultation = { ...c };
  delete safeConsultation.googleEventId;
  delete safeConsultation.conferenceStatus;
  const internalNotes = stripRescheduleRequestMeta(c.internalNotes);
  safeConsultation.internalNotes = typeof internalNotes === 'string'
    ? internalNotes.replace(/\[CONFERENCE_META:\{.*?\}\]/g, '').trim() || null
    : internalNotes;

  return {
    ...safeConsultation,
    method,
    meetingLocationType: c.meetingLocationType || legacyLocationType || null,
    locationOrLink: method === 'IN_PERSON' && !isLegacyMeetUrl(c.locationOrLink)
      ? c.locationOrLink
      : null,
    additionalParticipants: resolvedParticipants,
    outcome: resolvedOutcome,
    rescheduleRequest,
    isPastDueOutcome: needsFollowUp,
    effectiveStatus: needsFollowUp ? 'NEEDS_FOLLOW_UP' : c.status
  };
}

class ConsultationController {
  static _scheduleInFlight = new Map();
  static _scheduleCompletedCache = new Map();

  /**
   * GET /api/consultations/slots
   * Query available consultation slots for a coordinator on a date
   */
  static async getAvailableSlots(req, res, next) {
    try {
      const { date, coordinatorId } = req.query;

      if (!date) {
        throw new AppError('Date query parameter (YYYY-MM-DD) is required.', 400);
      }

      // If coordinator not specified, pick any active coordinator
      let targetCoordinatorId = coordinatorId;
      if (!targetCoordinatorId) {
        const defaultCoord = await prisma.user.findFirst({
          where: { role: 'COORDINATOR', status: 'ACTIVE' }
        });
        if (defaultCoord) {
          targetCoordinatorId = defaultCoord.id;
        }
      }

      // Generate standard hourly consultation windows: 09:00, 10:30, 14:00, 15:30, 17:00 (East Africa Time UTC+3)
      const slotTimes = [
        { start: '06:00:00.000Z', end: '07:00:00.000Z', label: '09:00 AM - 10:00 AM (EAT)' },
        { start: '07:30:00.000Z', end: '08:30:00.000Z', label: '10:30 AM - 11:30 AM (EAT)' },
        { start: '11:00:00.000Z', end: '12:00:00.000Z', label: '02:00 PM - 03:00 PM (EAT)' },
        { start: '12:30:00.000Z', end: '13:30:00.000Z', label: '03:30 PM - 04:30 PM (EAT)' },
        { start: '14:00:00.000Z', end: '15:00:00.000Z', label: '05:00 PM - 06:00 PM (EAT)' }
      ];

      const availableSlots = [];

      for (const slot of slotTimes) {
        const slotStart = new Date(`${date}T${slot.start}`);
        const slotEnd = new Date(`${date}T${slot.end}`);

        let isAvailable = true;

        if (targetCoordinatorId) {
          const check = await AvailabilityService.checkStaffAvailability({
            staffId: targetCoordinatorId,
            startTime: slotStart,
            endTime: slotEnd,
            bufferMinutes: 15
          });
          isAvailable = check.isAvailable;
        }

        availableSlots.push({
          startTime: slotStart.toISOString(),
          endTime: slotEnd.toISOString(),
          label: slot.label,
          coordinatorId: targetCoordinatorId,
          isAvailable
        });
      }

      return sendSuccess(res, 200, 'Consultation slots retrieved.', {
        date,
        coordinatorId: targetCoordinatorId,
        slots: availableSlots
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/consultations
   * Schedule consultation appointment
   */
  static async scheduleConsultation(req, res, next) {
    try {
      const {
        bookingId,
        coordinatorId,
        method: requestedMethod = 'IN_PERSON',
        scheduledStartTime,
        scheduledEndTime,
        meetingLocationType,
        locationOrLink,
        additionalParticipants,
        requestKey,
        customerVisibleNotes
      } = req.body;
      const meetingDetails = resolveMeetingDetails({
        method: requestedMethod,
        meetingLocationType,
        locationOrLink
      });

      if (!bookingId || !scheduledStartTime || !scheduledEndTime) {
        throw new AppError('bookingId, scheduledStartTime, and scheduledEndTime are required.', 400);
      }

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(
        booking,
        'schedule a consultation'
      );

      if (req.user.role === ROLES.CUSTOMER && booking.customerId !== req.user.id) {
        throw new AppError('Access denied: You cannot schedule consultations for other customers.', 403);
      }

      assertConsultationBranchAccess(req.user, booking);

      const scheduleIdemKey = requestKey ? `${req.user.id}:${bookingId}:${String(requestKey)}` : null;
      if (scheduleIdemKey) {
        const completedEntry = ConsultationController._scheduleCompletedCache.get(scheduleIdemKey);
        if (completedEntry && completedEntry.expiresAt > Date.now()) {
          return sendSuccess(res, 201, 'Consultation appointment scheduled successfully.', {
            consultation: completedEntry.consultation,
            deduplicated: true
          });
        }
        if (ConsultationController._scheduleInFlight.has(scheduleIdemKey)) {
          const existingResult = await ConsultationController._scheduleInFlight.get(scheduleIdemKey);
          return sendSuccess(res, 201, 'Consultation appointment scheduled successfully.', {
            consultation: existingResult,
            deduplicated: true
          });
        }
      }

      let resolveScheduleInFlight = null;
      let rejectScheduleInFlight = null;
      if (scheduleIdemKey) {
        const inFlightPromise = new Promise((resolve, reject) => {
          resolveScheduleInFlight = resolve;
          rejectScheduleInFlight = reject;
        });
        // Prevent unhandled rejection if caller doesn't await duplicate promise
        inFlightPromise.catch(() => {});
        ConsultationController._scheduleInFlight.set(scheduleIdemKey, inFlightPromise);
      }

      try {

      const assignedCoord = coordinatorId || booking.assignedCoordinatorId;

      // Check coordinator conflict if coordinator is assigned
      if (assignedCoord) {
        const availCheck = await AvailabilityService.checkStaffAvailability({
          staffId: assignedCoord,
          startTime: scheduledStartTime,
          endTime: scheduledEndTime,
          bufferMinutes: 15
        });

        if (!availCheck.isAvailable) {
          throw new AppError(
            `Selected coordinator is not available at this time: ${availCheck.reason}`,
            409,
            null,
            'STAFF_CONFLICT'
          );
        }
      }

      const validatedAdditionalParticipants = normalizeAndValidateParticipants(
        additionalParticipants,
        booking.customer?.email
      );

      const consultation = await prisma.$transaction(async (tx) => {
        const appointment = await tx.consultationAppointment.create({
          data: {
            bookingId,
            customerId: booking.customerId,
            coordinatorId: assignedCoord || null,
            method: meetingDetails.method,
            meetingLocationType: meetingDetails.meetingLocationType,
            scheduledStartTime: new Date(scheduledStartTime),
            scheduledEndTime: new Date(scheduledEndTime),
            locationOrLink: meetingDetails.locationOrLink,
            additionalParticipants: validatedAdditionalParticipants.length > 0 ? validatedAdditionalParticipants : undefined,
            customerVisibleNotes,
            status: 'SCHEDULED'
          }
        });

        // Move booking status to UNDER_REVIEW if currently REQUESTED
        if (booking.status === 'REQUESTED') {
          await tx.booking.update({
            where: { id: bookingId },
            data: { status: 'UNDER_REVIEW' }
          });

          await tx.bookingStatusHistory.create({
            data: {
              bookingId,
              previousStatus: booking.status,
              newStatus: 'UNDER_REVIEW',
              changedById: req.user.id,
              reason: `Consultation scheduled via ${meetingDetails.method}.`
            }
          });
        }

        const scheduledTimeEAT = new Date(scheduledStartTime).toLocaleString('en-US', {
          timeZone: 'Africa/Addis_Ababa',
          dateStyle: 'medium',
          timeStyle: 'short'
        });
        const methodLabel = {
          IN_PERSON: 'In-Person Consultation',
          AZRA_VOICE_CALL: 'AZRA Voice Call',
          AZRA_VIDEO_CALL: 'AZRA Video Call',
          AZRA_CHAT: 'AZRA Chat'
        }[meetingDetails.method];
        const locationText = meetingDetails.locationOrLink ? ` at ${meetingDetails.locationOrLink}` : '';
        const notifMessage = `Your ${methodLabel} is scheduled for ${scheduledTimeEAT} (EAT)${locationText}.`;

        await tx.notification.create({
          data: {
            recipientId: booking.customerId,
            title: 'Consultation Appointment Scheduled',
            message: notifMessage,
            type: 'CONSULTATION',
            link: '/portal/consultations'
          }
        });

        return appointment;
      });

      // Dispatch 6-Actor Category 3 Consultation notifications
      const fullAppointment = await prisma.consultationAppointment.findUnique({
        where: { id: consultation.id },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          coordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          booking: true
        }
      });

      const emailPayloadConsultation = {
        ...(fullAppointment || consultation),
        booking: fullAppointment?.booking || booking,
        additionalParticipants: validatedAdditionalParticipants
      };

      if (req.user.role === ROLES.CUSTOMER) {
        emailNotificationService.sendNewConsultationRequest(
          emailPayloadConsultation,
          fullAppointment?.customer || req.user,
          fullAppointment?.coordinator || null
        ).catch(() => {});
      } else {
        emailNotificationService.sendConsultationScheduled(
          emailPayloadConsultation,
          fullAppointment?.customer || booking.customer,
          fullAppointment?.coordinator || req.user
        ).catch(() => {});
      }

      const enriched = enrichConsultation(fullAppointment || consultation);
      if (scheduleIdemKey) {
        ConsultationController._scheduleCompletedCache.set(scheduleIdemKey, {
          consultation: enriched,
          expiresAt: Date.now() + 15 * 60 * 1000
        });
        if (resolveScheduleInFlight) resolveScheduleInFlight(enriched);
      }

      return sendSuccess(res, 201, 'Consultation appointment scheduled successfully.', {
        consultation: enriched
      });
      } catch (scheduleErr) {
        if (rejectScheduleInFlight) rejectScheduleInFlight(scheduleErr);
        throw scheduleErr;
      } finally {
        if (scheduleIdemKey) {
          ConsultationController._scheduleInFlight.delete(scheduleIdemKey);
        }
      }
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/consultations
   * Staff/Coordinators list appointments
   */
  static async getConsultations(req, res, next) {
    try {
      const { bookingId, status, coordinatorId, startDate, endDate } = req.query;

      const where = {};
      if (bookingId) where.bookingId = bookingId;
      if (status) {
        if (status === 'NEEDS_FOLLOW_UP') {
          where.status = { in: ['SCHEDULED', 'CONFIRMED', 'REQUESTED', 'RESCHEDULE_REQUESTED'] };
          where.scheduledStartTime = { lt: new Date() };
        } else {
          where.status = status;
        }
      }
      if (coordinatorId) where.coordinatorId = coordinatorId;
      if (startDate || endDate) {
        where.scheduledStartTime = {};
        if (startDate) where.scheduledStartTime.gte = new Date(startDate);
        if (endDate) where.scheduledStartTime.lte = new Date(endDate);
      }

      if (!hasStaffConsultationAccess(req.user)) {
        if (req.user.role === ROLES.CUSTOMER) {
          // Restrict to customer's own consultations or approved additional participant consultations
          where.customerId = req.user.id;
        } else {
          throw new AppError('Access denied: You are not authorized to view consultation schedules.', 403);
        }
      } else if (req.user.role !== ROLES.ADMIN_DIRECTOR) {
        assertConsultationBranchAccess(req.user, null);
        where.booking = { branchId: req.user.branchId };
      }

      const consultations = await prisma.consultationAppointment.findMany({
        where,
        include: {
          customer: { select: { id: true, fullName: true, phone: true, email: true } },
          coordinator: { select: { id: true, fullName: true, phone: true, email: true } },
          booking: {
            select: {
              id: true,
              reference: true,
              branchId: true,
              eventType: true,
              title: true,
              preferredDate: true,
              guestCount: true,
              locationName: true,
              budgetEstimate: true,
              status: true
            }
          },
          notes: {
            where: req.user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {},
            include: { author: { select: { id: true, fullName: true, role: true } } },
            orderBy: { createdAt: 'desc' }
          },
          followUpTasks: {
            orderBy: { createdAt: 'desc' }
          }
        },
        orderBy: { scheduledStartTime: 'asc' }
      });

      let enrichedConsultations = consultations.map(enrichConsultation);
      if (status === 'NEEDS_FOLLOW_UP') {
        enrichedConsultations = enrichedConsultations.filter((c) => c.effectiveStatus === 'NEEDS_FOLLOW_UP');
      }

      return sendSuccess(res, 200, 'Consultations retrieved successfully.', {
        count: enrichedConsultations.length,
        consultations: enrichedConsultations
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/consultations/:id
   * Get single consultation details
   */
  static async getConsultationById(req, res, next) {
    try {
      const { id } = req.params;
      const consultation = await prisma.consultationAppointment.findUnique({
        where: { id },
        include: {
          customer: { select: { id: true, fullName: true, phone: true, email: true } },
          coordinator: { select: { id: true, fullName: true, phone: true, email: true } },
          booking: {
            select: {
              id: true,
              reference: true,
              branchId: true,
              eventType: true,
              title: true,
              preferredDate: true,
              guestCount: true,
              locationName: true,
              budgetEstimate: true,
              status: true
            }
          },
          notes: {
            where: req.user.role === ROLES.CUSTOMER ? { isInternalOnly: false } : {},
            include: { author: { select: { id: true, fullName: true, role: true } } },
            orderBy: { createdAt: 'desc' }
          },
          followUpTasks: {
            orderBy: { createdAt: 'desc' }
          }
        }
      });

      if (!consultation) {
        throw new AppError('Consultation appointment not found.', 404);
      }

      if (!isAuthorizedConsultationViewer(consultation, req.user)) {
        throw new AppError('Access denied: You are not authorized to access this consultation.', 403);
      }

      assertConsultationBranchAccess(req.user, consultation.booking);

      return sendSuccess(res, 200, 'Consultation retrieved.', {
        consultation: enrichConsultation(consultation)
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/consultations/:id/notes
   * Add meeting note
   */
  static async addNote(req, res, next) {
    try {
      const { id } = req.params;
      const { content, isInternalOnly = true } = req.body;

      if (!content || !content.trim()) {
        throw new AppError('Note content is required.', 400);
      }

      const consultation = await prisma.consultationAppointment.findUnique({
        where: { id },
        include: { booking: { select: { id: true, branchId: true } } }
      });
      if (!consultation) throw new AppError('Consultation not found.', 404);
      if (!isAuthorizedConsultationViewer(consultation, req.user)) {
        throw new AppError('Access denied: You are not authorized to comment on this consultation.', 403);
      }
      assertConsultationBranchAccess(req.user, consultation.booking);

      const note = await prisma.consultationNote.create({
        data: {
          consultationId: id,
          authorId: req.user.id,
          content: content.trim(),
          isInternalOnly: Boolean(isInternalOnly)
        },
        include: { author: { select: { id: true, fullName: true, role: true } } }
      });

      return sendSuccess(res, 201, 'Consultation note recorded.', { note });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/consultations/:id/tasks
   * Add follow-up task
   */
  static async addTask(req, res, next) {
    try {
      const { id } = req.params;
      const { title, dueDate } = req.body;

      if (!title || !title.trim()) {
        throw new AppError('Task title is required.', 400);
      }

      const consultation = await prisma.consultationAppointment.findUnique({
        where: { id },
        include: { booking: { select: { id: true, branchId: true } } }
      });
      if (!consultation) throw new AppError('Consultation not found.', 404);
      assertConsultationBranchAccess(req.user, consultation.booking);

      const task = await prisma.followUpTask.create({
        data: {
          consultationId: id,
          title: title.trim(),
          assignedTo: req.user.fullName || null,
          assignedToId: req.user.id,
          dueDate: dueDate ? new Date(dueDate) : null
        }
      });

      return sendSuccess(res, 201, 'Follow-up task created.', { task });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/consultations/tasks/:taskId
   * Toggle task completion
   */
  static async toggleTask(req, res, next) {
    try {
      const { taskId } = req.params;
      const { isCompleted } = req.body;

      const task = await prisma.followUpTask.findUnique({
        where: { id: taskId },
        include: {
          consultation: {
            include: { booking: { select: { id: true, branchId: true } } }
          }
        }
      });
      if (!task) throw new AppError('Task not found.', 404);
      assertConsultationBranchAccess(req.user, task.consultation?.booking);

      const updated = await prisma.followUpTask.update({
        where: { id: taskId },
        data: {
          isCompleted: Boolean(isCompleted),
          completedAt: isCompleted ? new Date() : null
        }
      });

      return sendSuccess(res, 200, 'Task status updated.', { task: updated });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/consultations/:id
   * Update consultation status, notes, and decisions
   */
  static async updateConsultation(req, res, next) {
    try {
      const { id } = req.params;
      const {
        status,
        scheduledStartTime,
        scheduledEndTime,
        method,
        meetingLocationType,
        locationOrLink,
        additionalParticipants,
        discussionSummary,
        agreedDecisions,
        customerVisibleNotes,
        internalNotes
      } = req.body;

      const consultation = await prisma.consultationAppointment.findUnique({
        where: { id },
        include: {
          booking: true,
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          coordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      });

      if (!consultation) {
        throw new AppError('Consultation appointment not found.', 404);
      }

      assertConsultationBranchAccess(req.user, consultation.booking);

      if (status !== 'CANCELLED') {
        BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(
          consultation.booking,
          'update or reschedule a consultation'
        );
      }

      const updateData = {};
      if (status) updateData.status = status;
      if (scheduledStartTime) updateData.scheduledStartTime = new Date(scheduledStartTime);
      if (scheduledEndTime) updateData.scheduledEndTime = new Date(scheduledEndTime);
      if (method || meetingLocationType !== undefined || locationOrLink !== undefined) {
        Object.assign(updateData, resolveMeetingDetails({
          method: method || consultation.method,
          meetingLocationType,
          locationOrLink,
          current: consultation
        }));
      }
      if (discussionSummary !== undefined) updateData.discussionSummary = discussionSummary;
      if (agreedDecisions !== undefined) updateData.agreedDecisions = agreedDecisions;
      if (customerVisibleNotes !== undefined) updateData.customerVisibleNotes = customerVisibleNotes;
      if (internalNotes !== undefined) updateData.internalNotes = internalNotes;

      let resolvedParticipants = normalizeAndValidateParticipants(
        consultation.additionalParticipants,
        consultation.customer?.email,
        { allowInvalidIgnore: true }
      );
      if (additionalParticipants !== undefined) {
        resolvedParticipants = normalizeAndValidateParticipants(
          additionalParticipants,
          consultation.customer?.email
        );
        updateData.additionalParticipants = resolvedParticipants;
      }

      const targetMethod = normalizeConsultationMethod(updateData.method || consultation.method);

      const updated = await prisma.$transaction(async (tx) => {
        const resRecord = await tx.consultationAppointment.update({
          where: { id },
          data: updateData
        });

        if (status === 'CONFIRMED') {
          const confirmedTimeEAT = new Date(updateData.scheduledStartTime || consultation.scheduledStartTime).toLocaleString('en-US', {
            timeZone: 'Africa/Addis_Ababa',
            dateStyle: 'medium',
            timeStyle: 'short'
          });
          await tx.notification.create({
            data: {
              recipientId: consultation.customerId,
              title: 'Consultation Confirmed',
              message: `Your consultation on ${confirmedTimeEAT} (EAT) has been confirmed via ${targetMethod}${targetMethod === 'IN_PERSON' ? `. Location: ${updateData.locationOrLink || consultation.locationOrLink || 'AZRA Office'}` : ''}.`,
              type: 'CONSULTATION',
              link: '/portal/consultations'
            }
          });
        }

        return resRecord;
      });

      // Dispatch 6-Actor Category 3: Consultation Updated or Cancelled
      const fullUpdated = await prisma.consultationAppointment.findUnique({
        where: { id: updated.id },
        include: {
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          coordinator: { select: { id: true, fullName: true, email: true, phone: true } },
          booking: true
        }
      });

      const emailConsultation = {
        ...consultation,
        ...(fullUpdated || updated),
        booking: fullUpdated?.booking || consultation.booking,
        additionalParticipants: resolvedParticipants
      };

      if (status === 'CANCELLED') {
        emailNotificationService.sendConsultationCancelled(
          emailConsultation,
          fullUpdated?.customer || consultation.customer,
          fullUpdated?.coordinator || consultation.coordinator,
          req.user.role === ROLES.CUSTOMER ? 'Customer' : 'Coordinator',
          customerVisibleNotes || 'Consultation cancelled'
        ).catch(() => {});
      } else if (status === 'CONFIRMED' || discussionSummary || customerVisibleNotes || scheduledStartTime || additionalParticipants !== undefined) {
        emailNotificationService.sendConsultationUpdated(
          emailConsultation,
          fullUpdated?.customer || consultation.customer,
          fullUpdated?.coordinator || consultation.coordinator,
          status === 'CONFIRMED' ? 'Appointment confirmed' : 'Consultation details updated'
        ).catch(() => {});
      }

      return sendSuccess(res, 200, 'Consultation appointment updated.', {
        consultation: enrichConsultation(fullUpdated || updated)
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/consultations/:id/outcome
   * Record consultation outcome:
   * - MEETING_COMPLETED: Discussion summary, agreed decisions, follow-up tasks, booking transition to QUOTATION_IN_PROGRESS
   * - CUSTOMER_DID_NOT_ATTEND: Status NO_SHOW, internal notes, customer follow-up notification
   * - COORDINATOR_DID_NOT_ATTEND: Status NO_SHOW, internal notes, apology notification
   * - RESCHEDULE: New date, time, method, location, preserves history in notes, customer notification
   * - CANCELLED: Status CANCELLED, cancellation reason, customer notification
   */
  static async recordOutcome(req, res, next) {
    try {
      const { id } = req.params;
      const {
        outcome: rawOutcome,
        discussionSummary,
        agreedDecisions,
        followUpTasks,
        notes,
        reason,
        scheduledStartTime,
        scheduledEndTime,
        method,
        locationOrLink
      } = req.body;

      let outcome = rawOutcome;
      if (rawOutcome === 'CUSTOMER_DID_NOT_ATTEND') outcome = 'CUSTOMER_NO_SHOW';
      if (rawOutcome === 'COORDINATOR_DID_NOT_ATTEND') outcome = 'COORDINATOR_NO_SHOW';

      if (!outcome) {
        throw new AppError('Outcome type is required.', 400);
      }

      const validOutcomes = [
        'MEETING_COMPLETED',
        'CUSTOMER_NO_SHOW',
        'COORDINATOR_NO_SHOW',
        'RESCHEDULE',
        'CANCELLED'
      ];
      if (!validOutcomes.includes(outcome)) {
        throw new AppError(`Invalid outcome type. Must be one of: ${validOutcomes.join(', ')}`, 400);
      }

      const consultation = await prisma.consultationAppointment.findUnique({
        where: { id },
        include: {
          booking: true,
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          coordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      });

      if (!consultation) {
        throw new AppError('Consultation appointment not found.', 404);
      }

      assertConsultationBranchAccess(req.user, consultation.booking);

      if (outcome !== 'CANCELLED') {
        BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(
          consultation.booking,
          'record a consultation outcome or reschedule'
        );
      }

      const bookingTitle = consultation.booking?.title || consultation.booking?.reference || 'your event';
      const originalTimeEAT = new Date(consultation.scheduledStartTime).toLocaleString('en-US', {
        timeZone: 'Africa/Addis_Ababa',
        dateStyle: 'medium',
        timeStyle: 'short'
      });

      let updatedRecord = null;
      let resolvedParticipantsForEmail = normalizeAndValidateParticipants(
        consultation.additionalParticipants,
        consultation.customer?.email,
        { allowInvalidIgnore: true }
      );

      await prisma.$transaction(async (tx) => {
        if (outcome === 'MEETING_COMPLETED') {
          if (!discussionSummary || !discussionSummary.trim()) {
            throw new AppError('Discussion summary / meeting notes are required for completed consultations.', 400);
          }

          const parsedDecisions = Array.isArray(agreedDecisions)
            ? agreedDecisions
            : (typeof agreedDecisions === 'string' && agreedDecisions.trim()
                ? agreedDecisions.split('\n').map((s) => s.trim()).filter(Boolean)
                : null);

          updatedRecord = await tx.consultationAppointment.update({
            where: { id },
            data: {
              status: 'COMPLETED',
              outcome: 'MEETING_COMPLETED',
              discussionSummary: discussionSummary.trim(),
              agreedDecisions: parsedDecisions,
              internalNotes: notes ? notes.trim() : consultation.internalNotes
            }
          });

          // Add consultation note with discussion summary
          await tx.consultationNote.create({
            data: {
              consultationId: id,
              authorId: req.user.id,
              content: `[MEETING COMPLETED] ${discussionSummary.trim()}`,
              isInternalOnly: false
            }
          });

          // Create follow-up tasks if provided
          if (Array.isArray(followUpTasks) && followUpTasks.length > 0) {
            for (const task of followUpTasks) {
              if (task && task.title && task.title.trim()) {
                await tx.followUpTask.create({
                  data: {
                    consultationId: id,
                    title: task.title.trim(),
                    assignedTo: req.user.fullName || 'Coordinator',
                    assignedToId: req.user.id,
                    dueDate: task.dueDate ? new Date(task.dueDate) : null
                  }
                });
              }
            }
          }

          // Completing a consultation only updates the consultation record.
          // Keep the booking's existing valid status intact (do NOT advance to QUOTATION_IN_PROGRESS).

          // Customer Notification
          await tx.notification.create({
            data: {
              recipientId: consultation.customerId,
              title: 'Consultation Completed & Notes Recorded',
              message: `Your planning consultation for ${bookingTitle} has been recorded as completed. Your coordinator has documented the agreed items and meeting notes.`,
              type: 'CONSULTATION',
              link: '/portal/consultations'
            }
          });

        } else if (outcome === 'CUSTOMER_NO_SHOW') {
          const detailNote = notes?.trim() || 'Customer did not attend the scheduled consultation.';

          updatedRecord = await tx.consultationAppointment.update({
            where: { id },
            data: {
              status: 'NO_SHOW',
              outcome: 'CUSTOMER_NO_SHOW',
              internalNotes: `[OUTCOME:CUSTOMER_NO_SHOW] ${detailNote}`
            }
          });

          await tx.consultationNote.create({
            data: {
              consultationId: id,
              authorId: req.user.id,
              content: `[OUTCOME: CUSTOMER NO-SHOW] ${detailNote}`,
              isInternalOnly: false
            }
          });

          await tx.notification.create({
            data: {
              recipientId: consultation.customerId,
              title: 'Consultation Follow-up: Missed Appointment',
              message: `We missed you at your scheduled consultation for ${bookingTitle} on ${originalTimeEAT} (EAT). Please contact your coordinator to reschedule.`,
              type: 'CONSULTATION',
              link: '/portal/consultations'
            }
          });

        } else if (outcome === 'COORDINATOR_NO_SHOW') {
          const detailNote = notes?.trim() || 'Coordinator was unable to attend due to an operational conflict.';

          updatedRecord = await tx.consultationAppointment.update({
            where: { id },
            data: {
              status: 'NO_SHOW',
              outcome: 'COORDINATOR_NO_SHOW',
              internalNotes: `[OUTCOME:COORDINATOR_NO_SHOW] ${detailNote}`
            }
          });

          await tx.consultationNote.create({
            data: {
              consultationId: id,
              authorId: req.user.id,
              content: `[OUTCOME: COORDINATOR NO-SHOW] ${detailNote}`,
              isInternalOnly: true
            }
          });

          await tx.notification.create({
            data: {
              recipientId: consultation.customerId,
              title: 'Consultation Notice from Eventora',
              message: `Our sincere apologies from Eventora: Your coordinator was unavoidably detained and unable to attend your session on ${originalTimeEAT} (EAT). We will contact you promptly to reschedule.`,
              type: 'CONSULTATION',
              link: '/portal/consultations'
            }
          });

        } else if (outcome === 'RESCHEDULE') {
          if (!scheduledStartTime || !scheduledEndTime) {
            throw new AppError('New scheduledStartTime and scheduledEndTime are required to reschedule.', 400);
          }

          BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(
            consultation.booking,
            'reschedule a consultation'
          );

          const newStart = new Date(scheduledStartTime);
          const newEnd = new Date(scheduledEndTime);
          const meetingDetails = resolveMeetingDetails({
            method: method || consultation.method,
            meetingLocationType: req.body.meetingLocationType,
            locationOrLink,
            current: consultation
          });
          const newMethod = meetingDetails.method;

          const resolvedParticipants = req.body.additionalParticipants !== undefined
            ? normalizeAndValidateParticipants(req.body.additionalParticipants, consultation.customer?.email)
            : normalizeAndValidateParticipants(consultation.additionalParticipants, consultation.customer?.email, { allowInvalidIgnore: true });
          resolvedParticipantsForEmail = resolvedParticipants;

          const rescheduleReason = reason?.trim() || notes?.trim() || 'Rescheduled during follow-up review.';

          const newTimeEAT = newStart.toLocaleString('en-US', {
            timeZone: 'Africa/Addis_Ababa',
            dateStyle: 'medium',
            timeStyle: 'short'
          });

          const previousPhysicalLocation = isLegacyMeetUrl(consultation.locationOrLink)
            ? ''
            : consultation.locationOrLink
              ? ` at ${consultation.locationOrLink}`
              : '';
          await tx.consultationNote.create({
            data: {
              consultationId: id,
              authorId: req.user.id,
              content: `[RESCHEDULED] Previous appointment was scheduled for ${originalTimeEAT} (EAT) via ${consultation.method}${previousPhysicalLocation}. Rescheduled to ${newTimeEAT} (EAT) via ${newMethod}. Reason: ${rescheduleReason}`,
              isInternalOnly: false
            }
          });

          updatedRecord = await tx.consultationAppointment.update({
            where: { id },
            data: {
              scheduledStartTime: newStart,
              scheduledEndTime: newEnd,
              method: newMethod,
              meetingLocationType: meetingDetails.meetingLocationType,
              locationOrLink: meetingDetails.locationOrLink,
              additionalParticipants: resolvedParticipants.length > 0 ? resolvedParticipants : [],
              status: 'SCHEDULED',
              outcome: 'RESCHEDULED',
              customerVisibleNotes: rescheduleReason,
              internalNotes: stripRescheduleRequestMeta(consultation.internalNotes)
            }
          });

          await tx.notification.create({
            data: {
              recipientId: consultation.customerId,
              title: 'Consultation Rescheduled',
              message: `Your consultation for ${bookingTitle} has been rescheduled to ${newTimeEAT} (EAT) via ${newMethod}${meetingDetails.locationOrLink ? `. Location: ${meetingDetails.locationOrLink}` : ''}.`,
              type: 'CONSULTATION',
              link: '/portal/consultations'
            }
          });

        } else if (outcome === 'CANCELLED') {
          const cancelReason = reason?.trim() || notes?.trim() || 'Cancelled during follow-up review.';

          updatedRecord = await tx.consultationAppointment.update({
            where: { id },
            data: {
              status: 'CANCELLED',
              outcome: 'CANCELLED',
              customerVisibleNotes: cancelReason
            }
          });

          await tx.consultationNote.create({
            data: {
              consultationId: id,
              authorId: req.user.id,
              content: `[CANCELLED] Consultation cancelled on ${new Date().toLocaleString('en-US', { timeZone: 'Africa/Addis_Ababa' })} (EAT). Reason: ${cancelReason}`,
              isInternalOnly: false
            }
          });

          await tx.notification.create({
            data: {
              recipientId: consultation.customerId,
              title: 'Consultation Cancelled',
              message: `Your consultation for ${bookingTitle} originally scheduled for ${originalTimeEAT} has been cancelled. Reason: ${cancelReason}`,
              type: 'CONSULTATION',
              link: '/portal/consultations'
            }
          });
        }
      });

      // Dispatch email updates where appropriate
      const outcomeEmailConsultation = {
        ...consultation,
        ...updatedRecord,
        booking: consultation.booking,
        additionalParticipants: resolvedParticipantsForEmail
      };

      if (outcome === 'CANCELLED') {
        emailNotificationService.sendConsultationCancelled(
          outcomeEmailConsultation,
          consultation.customer,
          consultation.coordinator,
          'Coordinator',
          reason || notes || 'Consultation cancelled'
        ).catch(() => {});
      } else if (outcome === 'RESCHEDULE') {
        const rescheduledTimeEAT = new Date(updatedRecord.scheduledStartTime).toLocaleString('en-US', {
          timeZone: 'Africa/Addis_Ababa',
          dateStyle: 'medium',
          timeStyle: 'short'
        });
        emailNotificationService.sendConsultationUpdated(
          outcomeEmailConsultation,
          consultation.customer,
          consultation.coordinator,
          `Rescheduled to ${rescheduledTimeEAT} (EAT)`
        ).catch(() => {});
      } else if (outcome === 'MEETING_COMPLETED') {
        emailNotificationService.sendConsultationUpdated(
          outcomeEmailConsultation,
          consultation.customer,
          consultation.coordinator,
          'Meeting completed and notes recorded'
        ).catch(() => {});
      } else if (outcome === 'CUSTOMER_NO_SHOW') {
        emailNotificationService.sendConsultationUpdated(
          outcomeEmailConsultation,
          consultation.customer,
          consultation.coordinator,
          'Missed appointment recorded — please contact us to reschedule'
        ).catch(() => {});
      } else if (outcome === 'COORDINATOR_NO_SHOW') {
        emailNotificationService.sendConsultationUpdated(
          outcomeEmailConsultation,
          consultation.customer,
          consultation.coordinator,
          'Coordinator unavailable — we apologize and will reschedule promptly'
        ).catch(() => {});
      }

      return sendSuccess(res, 200, 'Consultation outcome successfully recorded.', {
        consultation: enrichConsultation(updatedRecord),
        outcome
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/consultations/:id/reschedule-request
   * Customer requests a new date, time, or meeting method
   */
  static async requestReschedule(req, res, next) {
    try {
      const { id } = req.params;
      const {
        requestedStartTime,
        requestedEndTime,
        method,
        meetingLocationType,
        locationOrLink,
        reason
      } = req.body || {};

      if (!requestedStartTime || !requestedEndTime) {
        throw new AppError('requestedStartTime and requestedEndTime are required.', 400);
      }

      const newStart = new Date(requestedStartTime);
      const newEnd = new Date(requestedEndTime);
      if (isNaN(newStart.getTime()) || isNaN(newEnd.getTime()) || newEnd <= newStart) {
        throw new AppError('Invalid requested consultation time window.', 400);
      }

      if (newStart <= new Date()) {
        throw new AppError('Requested consultation time must be in the future.', 400);
      }

      const consultation = await prisma.consultationAppointment.findUnique({
        where: { id },
        include: {
          booking: true,
          customer: { select: { id: true, fullName: true, email: true, phone: true } },
          coordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      });

      if (!consultation) {
        throw new AppError('Consultation appointment not found.', 404);
      }

      BookingWorkflowService.assertEventDateNotPassedForUnconfirmedAction(
        consultation.booking,
        'request a consultation reschedule'
      );

      if (req.user.role === ROLES.CUSTOMER && consultation.customerId !== req.user.id) {
        throw new AppError('Access denied: You can only request rescheduling for your own consultations.', 403);
      }

      if (['COMPLETED', 'CANCELLED'].includes(consultation.status)) {
        throw new AppError(`Cannot request reschedule for a consultation in status '${consultation.status}'.`, 400);
      }

      const meetingDetails = resolveMeetingDetails({
        method: method || consultation.method,
        meetingLocationType,
        locationOrLink,
        current: consultation
      });

      const requestedTimeEAT = newStart.toLocaleString('en-US', {
        timeZone: 'Africa/Addis_Ababa',
        dateStyle: 'medium',
        timeStyle: 'short'
      });

      const metaPayload = {
        requestedStartTime: newStart.toISOString(),
        requestedEndTime: newEnd.toISOString(),
        method: meetingDetails.method,
        meetingLocationType: meetingDetails.meetingLocationType,
        locationOrLink: meetingDetails.locationOrLink,
        reason: reason?.trim() || 'Client requested schedule or method update.',
        requestedAt: new Date().toISOString()
      };

      const baseNotes = stripRescheduleRequestMeta(consultation.internalNotes);
      const nextInternalNotes = `${baseNotes ? `${baseNotes}\n` : ''}[RESCHEDULE_REQUEST_META:${JSON.stringify(metaPayload)}]`;

      const updatedRecord = await prisma.$transaction(async (tx) => {
        const updated = await tx.consultationAppointment.update({
          where: { id },
          data: {
            status: 'RESCHEDULE_REQUESTED',
            internalNotes: nextInternalNotes
          }
        });

        await tx.consultationNote.create({
          data: {
            consultationId: id,
            authorId: req.user.id,
            content: `[RESCHEDULE REQUESTED] Customer requested ${requestedTimeEAT} (EAT) via ${meetingDetails.method}${reason?.trim() ? `. Reason: ${reason.trim()}` : ''}`,
            isInternalOnly: false
          }
        });

        const bookingRef = consultation.booking?.reference || 'Consultation';
        const notifMsg = `${consultation.customer?.fullName || 'Client'} requested to change consultation (${bookingRef}) to ${requestedTimeEAT} (EAT) via ${meetingDetails.method}${meetingDetails.locationOrLink ? ` at ${meetingDetails.locationOrLink}` : ''}.`;

        if (consultation.coordinatorId) {
          await tx.notification.create({
            data: {
              recipientId: consultation.coordinatorId,
              title: 'Consultation Reschedule Requested',
              message: notifMsg,
              type: 'CONSULTATION',
              link: '/company/consultations'
            }
          });
        } else {
          const coordinators = await tx.user.findMany({
            where: {
              role: ROLES.COORDINATOR,
              status: 'ACTIVE',
              ...(consultation.booking?.branchId ? { branchId: consultation.booking.branchId } : {})
            },
            select: { id: true }
          });
          for (const coord of coordinators) {
            await tx.notification.create({
              data: {
                recipientId: coord.id,
                title: 'Consultation Reschedule Requested',
                message: notifMsg,
                type: 'CONSULTATION',
                link: '/company/consultations'
              }
            });
          }
        }

        return updated;
      });

      // Notify coordinator(s) via email with the requested slot & method
      emailNotificationService.sendNewConsultationRequest(
        {
          ...consultation,
          ...updatedRecord,
          booking: consultation.booking,
          scheduledStartTime: newStart,
          method: meetingDetails.method,
          meetingLocationType: meetingDetails.meetingLocationType,
          locationOrLink: meetingDetails.locationOrLink
        },
        consultation.customer || req.user,
        consultation.coordinator || null
      ).catch(() => {});

      return sendSuccess(res, 200, 'Reschedule request submitted to your coordinator.', {
        consultation: enrichConsultation(updatedRecord)
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ConsultationController;

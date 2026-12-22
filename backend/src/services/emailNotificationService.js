const { sendRawMail } = require('../config/mailer');
const config = require('../config/env');
const templates = require('./emailTemplates');
const { prisma } = require('../config/prisma');
const logger = require('../utils/logger');

class EmailNotificationService {
  constructor() {
    this.sentLog = [];
    this._recentlyDispatchedKeys = new Map();
  }

  _recordLog(entry) {
    this.sentLog.push({
      ...entry,
      timestamp: new Date().toISOString()
    });
    if (this.sentLog.length > 200) {
      this.sentLog.shift();
    }
  }

  getSentLog() {
    return this.sentLog.slice();
  }

  clearSentLog() {
    this.sentLog.length = 0;
    this._recentlyDispatchedKeys.clear();
  }

  _claimDedupeKey(dedupeKey, to) {
    if (!dedupeKey || !to) return true;
    const now = Date.now();
    for (const [key, expiresAt] of this._recentlyDispatchedKeys.entries()) {
      if (expiresAt <= now) {
        this._recentlyDispatchedKeys.delete(key);
      }
    }
    const normalizedTo = String(to).trim().toLowerCase();
    const scopedKey = `${dedupeKey}:${normalizedTo}`;
    const existing = this._recentlyDispatchedKeys.get(scopedKey);
    if (existing && existing > now) {
      return false;
    }
    this._recentlyDispatchedKeys.set(scopedKey, now + 5 * 60 * 1000);
    return true;
  }

  /**
   * Safe asynchronous dispatcher that logs results and never crashes the caller
   */
  async _dispatch({ to, subject, html, text, attachments = [], category, triggerActor, targetActor, dedupeKey = null }) {
    if (!to) {
      logger.warn(`[EMAIL SKIPPED] No recipient email specified for "${subject}" (${category})`);
      return { skipped: true, reason: 'NO_RECIPIENT' };
    }

    if (!this._claimDedupeKey(dedupeKey, to)) {
      logger.info(`[EMAIL DEDUPLICATED] [${category}] "${subject}" -> ${to}`);
      return { skipped: true, reason: 'DUPLICATE_PREVENTED' };
    }

    try {
      const result = await sendRawMail({ to, subject, html, text, attachments });
      this._recordLog({
        category,
        triggerActor,
        targetActor,
        to,
        subject,
        provider: result?.provider || 'smtp/test'
      });
      logger.info(`[EMAIL DISPATCHED] [${category}] "${subject}" -> ${to} (Actor: ${targetActor})`);
      return result;
    } catch (err) {
      if (dedupeKey) {
        this._recentlyDispatchedKeys.delete(`${dedupeKey}:${String(to).trim().toLowerCase()}`);
      }
      logger.error(`[EMAIL DISPATCH FAILED] [${category}] "${subject}" -> ${to}: ${err.message}`);
      return { failed: true, error: err.message };
    }
  }

  // =========================================================================
  // ACTOR DIRECTORY RESOLVERS
  // =========================================================================

  async _resolveAssignedBranchCoordinators(booking) {
    if (!booking) return [];
    if (booking.assignedCoordinator?.email) {
      return [booking.assignedCoordinator];
    }
    try {
      if (booking.assignedCoordinatorId && prisma.user?.findUnique) {
        const assigned = await prisma.user.findUnique({
          where: { id: booking.assignedCoordinatorId },
          select: { id: true, fullName: true, email: true }
        });
        if (assigned?.email) return [assigned];
      }
      if (booking.branchId && prisma.user?.findMany) {
        const branchCoordinators = await prisma.user.findMany({
          where: { role: 'COORDINATOR', status: 'ACTIVE', branchId: booking.branchId },
          select: { id: true, fullName: true, email: true }
        });
        return branchCoordinators.filter((u) => Boolean(u?.email));
      }
    } catch {
      return [];
    }
    return [];
  }

  _normalizePaymentPayload(arg1, arg2, arg3, arg4) {
    if (arg1 && typeof arg1 === 'object' && ('payment' in arg1 || 'booking' in arg1 || 'transaction' in arg1)) {
      const booking = arg1.booking || null;
      return {
        ...arg1,
        booking,
        customer: arg1.customer || booking?.customer || null,
        coordinator: arg1.coordinator || booking?.assignedCoordinator || null
      };
    }
    return {
      payment: arg1 || null,
      booking: arg2 || null,
      customer: arg3 || arg2?.customer || null,
      reason: typeof arg4 === 'string' ? arg4 : undefined,
      coordinator: arg4 && typeof arg4 === 'object' ? arg4 : arg2?.assignedCoordinator || null
    };
  }

  async getActiveCoordinators(branchId = null) {
    try {
      const users = await prisma.user.findMany({
        where: {
          role: 'COORDINATOR',
          status: 'ACTIVE',
          ...(branchId ? { branchId } : {})
        },
        select: { id: true, fullName: true, email: true }
      });
      return users.length > 0 ? users : [{ email: 'coordinator@eventora.com', fullName: 'Lead Coordinator' }];
    } catch {
      return [{ email: 'coordinator@eventora.com', fullName: 'Lead Coordinator' }];
    }
  }

  async getFinanceOfficers(branchId = null) {
    try {
      const users = await prisma.user.findMany({
        where: {
          role: 'FINANCE',
          status: 'ACTIVE',
          ...(branchId ? { branchId } : {})
        },
        select: { id: true, fullName: true, email: true, branchId: true }
      });
      return users.filter((u) => {
        if (!u?.email) return false;
        if (branchId && u.branchId && u.branchId !== branchId) return false;
        return true;
      });
    } catch {
      return [];
    }
  }

  async _getActiveAdminDirectors() {
    try {
      if (typeof prisma.user?.findMany !== 'function') return [];
      const directors = await prisma.user.findMany({
        where: { role: 'ADMIN_DIRECTOR', status: 'ACTIVE' },
        select: { id: true, fullName: true, email: true }
      });
      return directors.filter((u) => Boolean(u?.email));
    } catch {
      return [];
    }
  }

  /**
   * Resolves Finance Officer recipients scoped strictly to booking.branchId.
   * Escalates to active Admin Director(s) when a branch has no assigned Finance Officer,
   * booking has no branchId, or an amount variance/refund flag requires centralized alert.
   * Deduplicates all recipients by normalized lowercase email.
   */
  async _resolveFinanceAlertRecipients(booking, { escalateToAdminDirector = false } = {}) {
    const branchId = booking?.branchId || null;
    const branchFinance = branchId ? await this.getFinanceOfficers(branchId) : [];

    const includeDirectors = Boolean(
      !branchId || branchFinance.length === 0 || escalateToAdminDirector
    );
    const directors = includeDirectors ? await this._getActiveAdminDirectors() : [];

    const seenEmails = new Set();
    const recipients = [];
    for (const officer of branchFinance) {
      const key = String(officer.email).trim().toLowerCase();
      if (!key || seenEmails.has(key)) continue;
      seenEmails.add(key);
      recipients.push({ user: officer, targetActor: 'FINANCE' });
    }
    for (const director of directors) {
      const key = String(director.email).trim().toLowerCase();
      if (!key || seenEmails.has(key)) continue;
      seenEmails.add(key);
      recipients.push({ user: director, targetActor: 'EXECUTIVE_ADMIN' });
    }
    return recipients;
  }

  async getExecutiveDirectors() {
    try {
      const users = await prisma.user.findMany({
        where: { role: 'ADMIN_DIRECTOR', status: 'ACTIVE' },
        select: { id: true, fullName: true, email: true }
      });
      return users.length > 0 ? users : [{ email: 'marefu933@gmail.com', fullName: 'Marefu (Managing Director)' }];
    } catch {
      return [{ email: 'marefu933@gmail.com', fullName: 'Marefu (Managing Director)' }];
    }
  }

  // =========================================================================
  // 1. CUSTOMER ACCOUNT NOTIFICATIONS
  // =========================================================================

  async sendWelcome(customer) {
    const template = templates.welcomeEmail({ fullName: customer.fullName });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  async sendVerification(customer, verifyUrl) {
    const template = templates.verificationEmail({ fullName: customer.fullName, verifyUrl });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  async sendVerificationReminder(customer, verifyUrl) {
    const template = templates.verificationReminderEmail({ fullName: customer.fullName, verifyUrl });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  async sendPasswordReset(customer, resetUrl) {
    const template = templates.passwordResetEmail({ fullName: customer.fullName, resetUrl });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'CUSTOMER',
      targetActor: 'CUSTOMER'
    });
  }

  async sendEmployeePasswordReset(employee, resetUrl) {
    const template = templates.passwordResetEmail({ fullName: employee.fullName, resetUrl });
    return this._dispatch({
      to: employee.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'SYSTEM',
      targetActor: 'EMPLOYEE'
    });
  }

  async sendEmployeeBranchAssignment(change) {
    const template = templates.employeeBranchAssignmentEmail({
      fullName: change.employee.fullName,
      previousBranchName: change.previousBranchName,
      newBranchName: change.newBranchName,
      reason: change.reason,
      changedBy: change.changedBy
    });
    return this._dispatch({
      to: change.employee.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'ADMIN_DIRECTOR',
      targetActor: 'EMPLOYEE'
    });
  }

  async sendRecoveryEmailVerification(employee, verifyUrl, actor) {
    const template = templates.recoveryEmailVerificationEmail({
      fullName: employee.fullName,
      verifyUrl
    });
    return this._dispatch({
      to: employee.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: actor || 'ADMIN_DIRECTOR',
      targetActor: 'EMPLOYEE'
    });
  }

  async sendPasswordChanged(customer) {
    const template = templates.passwordChangedEmail({
      fullName: customer.fullName,
      accountUrl: `${config.frontendUrl.replace(/\/$/, '')}/portal/profile`
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  async sendEmployeePasswordChanged(employee) {
    const template = templates.passwordChangedEmail({
      fullName: employee.fullName,
      accountUrl: `${config.frontendUrl.replace(/\/$/, '')}/company/profile`
    });
    return this._dispatch({
      to: employee.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'SYSTEM',
      targetActor: 'EMPLOYEE'
    });
  }

  async sendSecurityAlert(customer, alertDetails) {
    const template = templates.accountSecurityAlertEmail({ fullName: customer.fullName, ...alertDetails });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'ACCOUNT',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  // =========================================================================
  // 2. BOOKING NOTIFICATIONS
  // =========================================================================

  async sendNewBookingRequest(bookingOrOpts, customerArg, coordinator = null) {
    const isOpts =
      bookingOrOpts &&
      typeof bookingOrOpts === 'object' &&
      'booking' in bookingOrOpts &&
      !('reference' in bookingOrOpts);
    const booking = isOpts ? bookingOrOpts.booking : bookingOrOpts;
    const customer = isOpts ? bookingOrOpts.customer : customerArg;
    const targetCoordinator = isOpts ? (bookingOrOpts.coordinator || coordinator) : coordinator;
    const branchId = isOpts ? bookingOrOpts.branchId : null;

    if (!booking || !customer) return { skipped: true, reason: 'MISSING_DATA' };

    // 1. Alert Coordinator(s)
    let coordinators = targetCoordinator
      ? [targetCoordinator]
      : branchId
        ? await this.getActiveCoordinators(branchId)
        : [];
    for (const coord of coordinators) {
      const template = templates.newBookingRequestCoordinatorEmail({
        coordinatorName: coord.fullName,
        customerName: customer.fullName,
        booking
      });
      await this._dispatch({
        to: coord.email,
        ...template,
        category: 'BOOKING',
        triggerActor: 'CUSTOMER',
        targetActor: 'COORDINATOR'
      });
    }

    // 2. Acknowledge Customer (System -> Customer)
    const custTemplate = templates.bookingRequestReceivedCustomerEmail({
      customerName: customer.fullName,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...custTemplate,
      category: 'BOOKING',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  async sendBookingUnderReview(booking, customer, coordinatorName) {
    const template = templates.bookingUnderReviewEmail({
      customerName: customer.fullName,
      booking,
      coordinatorName
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'BOOKING',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendAdditionalInfoRequired(booking, customer, requirements, coordinatorName) {
    const template = templates.additionalInfoRequiredEmail({
      customerName: customer.fullName,
      booking,
      requirements,
      coordinatorName
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'BOOKING',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendCustomerInfoSubmitted(booking, customer, coordinator, notes) {
    const template = templates.customerInfoSubmittedEmail({
      coordinatorName: coordinator?.fullName || 'Lead Coordinator',
      customerName: customer.fullName,
      booking,
      notes
    });
    return this._dispatch({
      to: coordinator?.email || 'coordinator@eventora.com',
      ...template,
      category: 'BOOKING',
      triggerActor: 'CUSTOMER',
      targetActor: 'COORDINATOR'
    });
  }

  async sendBookingApproved(booking, customer) {
    const template = templates.bookingApprovedEmail({
      customerName: customer.fullName,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'BOOKING',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendBookingRejected(booking, customer, reason) {
    const template = templates.bookingRejectedEmail({
      customerName: customer.fullName,
      booking,
      reason
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'BOOKING',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendBookingCancelled(booking, customer, coordinator, cancelledBy, reason) {
    // Notify Customer
    const custTemplate = templates.bookingCancelledEmail({
      recipientName: customer.fullName,
      booking,
      cancelledBy,
      reason,
      isCoordinator: false
    });
    await this._dispatch({
      to: customer.email,
      ...custTemplate,
      category: 'BOOKING',
      triggerActor: cancelledBy,
      targetActor: 'CUSTOMER'
    });

    // Notify Coordinator
    if (coordinator?.email) {
      const coordTemplate = templates.bookingCancelledEmail({
        recipientName: coordinator.fullName,
        booking,
        cancelledBy,
        reason,
        isCoordinator: true
      });
      await this._dispatch({
        to: coordinator.email,
        ...coordTemplate,
        category: 'BOOKING',
        triggerActor: cancelledBy,
        targetActor: 'COORDINATOR'
      });
    }
  }

  async sendBookingExpired(bookingOrOpts, customerArg, coordinatorArg, reasonArg) {
    const isOptsObject =
      bookingOrOpts &&
      typeof bookingOrOpts === 'object' &&
      'booking' in bookingOrOpts &&
      !('reference' in bookingOrOpts);

    const booking = isOptsObject ? bookingOrOpts.booking : bookingOrOpts;
    const customer = isOptsObject ? bookingOrOpts.customer : customerArg;
    const coordinator = isOptsObject ? bookingOrOpts.coordinator : coordinatorArg;
    const reason = isOptsObject ? bookingOrOpts.reason : reasonArg;
    const triggeredBy = isOptsObject ? (bookingOrOpts.triggeredBy || 'SYSTEM') : 'SYSTEM';

    if (!booking) return { skipped: true, reason: 'NO_BOOKING' };

    let customerDispatch = { skipped: true, reason: 'NO_CUSTOMER_EMAIL' };
    if (customer?.email) {
      const custTemplate = templates.bookingExpiredEmail({
        recipientName: customer.fullName || 'Valued Client',
        booking,
        reason,
        isCoordinator: false
      });
      customerDispatch = await this._dispatch({
        to: customer.email,
        ...custTemplate,
        category: 'BOOKING',
        triggerActor: triggeredBy,
        targetActor: 'CUSTOMER'
      });
    }

    if (coordinator?.email) {
      const coordTemplate = templates.bookingExpiredEmail({
        recipientName: coordinator.fullName || 'Coordinator',
        booking,
        reason,
        isCoordinator: true
      });
      await this._dispatch({
        to: coordinator.email,
        ...coordTemplate,
        category: 'BOOKING',
        triggerActor: triggeredBy,
        targetActor: 'COORDINATOR'
      });
    }

    return customerDispatch;
  }

  async sendBookingRescheduled(booking, customer, oldDate, newDate) {
    const template = templates.bookingRescheduledEmail({
      customerName: customer.fullName,
      booking,
      oldDate,
      newDate
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'BOOKING',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  // =========================================================================
  // 3. CONSULTATION NOTIFICATIONS
  // =========================================================================

  _extractAdditionalParticipantEmails(consultation, primaryEmail = null) {
    let raw = consultation?.additionalParticipants;
    if (typeof raw === 'string') {
      raw = raw.split(/[,;]+/);
    }
    if (!Array.isArray(raw)) return [];
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const primaryNormalized = primaryEmail ? String(primaryEmail).trim().toLowerCase() : null;
    const seen = new Set();
    const emails = [];
    for (const item of raw) {
      const value = typeof item === 'string' ? item : item?.email;
      if (!value || typeof value !== 'string') continue;
      const normalized = value.trim().toLowerCase();
      if (!emailRegex.test(normalized) || normalized === primaryNormalized || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      emails.push(normalized);
    }
    return emails;
  }

  async sendConsultationScheduled(consultation, customer, coordinator) {
    const additionalEmails = this._extractAdditionalParticipantEmails(consultation, customer?.email);
    const slotKey = consultation?.scheduledStartTime ? new Date(consultation.scheduledStartTime).toISOString() : '';
    const dedupeKey = consultation?.id ? `CONSULT_SCHEDULED:${consultation.id}:${slotKey}` : null;
    const dispatchedRecipients = new Set();
    let primaryResult = { skipped: true, reason: 'NO_CUSTOMER_EMAIL' };

    if (customer?.email) {
      const normCust = String(customer.email).trim().toLowerCase();
      dispatchedRecipients.add(normCust);
      const template = templates.consultationScheduledEmail({
        customerName: customer.fullName || 'Valued Client',
        consultation,
        coordinatorName: coordinator?.fullName || 'Senior Coordinator'
      });
      primaryResult = await this._dispatch({
        to: customer.email,
        ...template,
        category: 'CONSULTATION',
        triggerActor: 'COORDINATOR',
        targetActor: 'CUSTOMER',
        dedupeKey
      });
    }

    for (const participantEmail of additionalEmails) {
      if (dispatchedRecipients.has(participantEmail)) continue;
      dispatchedRecipients.add(participantEmail);
      const participantTemplate = templates.consultationScheduledEmail({
        customerName: 'Invited Consultation Participant',
        consultation,
        coordinatorName: coordinator?.fullName || 'Senior Coordinator'
      });
      await this._dispatch({
        to: participantEmail,
        ...participantTemplate,
        category: 'CONSULTATION',
        triggerActor: 'COORDINATOR',
        targetActor: 'PARTICIPANT',
        dedupeKey
      });
    }

    return primaryResult;
  }

  async sendConsultationUpdated(consultation, customer, coordinator, changes) {
    const additionalEmails = this._extractAdditionalParticipantEmails(consultation, customer?.email);
    const slotKey = consultation?.scheduledStartTime ? new Date(consultation.scheduledStartTime).toISOString() : '';
    const dedupeKey = consultation?.id
      ? `CONSULT_UPDATED:${consultation.id}:${slotKey}:${String(changes || '').slice(0, 60)}`
      : null;
    const dispatchedRecipients = new Set();
    let primaryResult = { skipped: true, reason: 'NO_CUSTOMER_EMAIL' };

    if (customer?.email) {
      const normCust = String(customer.email).trim().toLowerCase();
      dispatchedRecipients.add(normCust);
      const template = templates.consultationUpdatedEmail({
        customerName: customer.fullName || 'Valued Client',
        consultation,
        coordinatorName: coordinator?.fullName || 'Senior Coordinator',
        changes
      });
      primaryResult = await this._dispatch({
        to: customer.email,
        ...template,
        category: 'CONSULTATION',
        triggerActor: 'COORDINATOR',
        targetActor: 'CUSTOMER',
        dedupeKey
      });
    }

    for (const participantEmail of additionalEmails) {
      if (dispatchedRecipients.has(participantEmail)) continue;
      dispatchedRecipients.add(participantEmail);
      const participantTemplate = templates.consultationUpdatedEmail({
        customerName: 'Invited Consultation Participant',
        consultation,
        coordinatorName: coordinator?.fullName || 'Senior Coordinator',
        changes
      });
      await this._dispatch({
        to: participantEmail,
        ...participantTemplate,
        category: 'CONSULTATION',
        triggerActor: 'COORDINATOR',
        targetActor: 'PARTICIPANT',
        dedupeKey
      });
    }

    return primaryResult;
  }

  async sendConsultationCancelled(consultation, customer, coordinator, cancelledBy, reason) {
    const additionalEmails = this._extractAdditionalParticipantEmails(consultation, customer?.email);
    const dedupeKey = consultation?.id ? `CONSULT_CANCELLED:${consultation.id}` : null;
    const dispatchedRecipients = new Set();

    // Notify Customer
    if (customer?.email) {
      dispatchedRecipients.add(String(customer.email).trim().toLowerCase());
      const custTemplate = templates.consultationCancelledEmail({
        recipientName: customer.fullName || 'Valued Client',
        consultation,
        cancelledBy,
        reason,
        isCoordinator: false
      });
      await this._dispatch({
        to: customer.email,
        ...custTemplate,
        category: 'CONSULTATION',
        triggerActor: cancelledBy,
        targetActor: 'CUSTOMER',
        dedupeKey
      });
    }

    // Notify Invited Additional Participants
    for (const participantEmail of additionalEmails) {
      if (dispatchedRecipients.has(participantEmail)) continue;
      dispatchedRecipients.add(participantEmail);
      const participantTemplate = templates.consultationCancelledEmail({
        recipientName: 'Invited Consultation Participant',
        consultation,
        cancelledBy,
        reason,
        isCoordinator: false
      });
      await this._dispatch({
        to: participantEmail,
        ...participantTemplate,
        category: 'CONSULTATION',
        triggerActor: cancelledBy,
        targetActor: 'PARTICIPANT',
        dedupeKey
      });
    }

    // Notify Coordinator
    if (coordinator?.email) {
      const normCoord = String(coordinator.email).trim().toLowerCase();
      if (!dispatchedRecipients.has(normCoord)) {
        dispatchedRecipients.add(normCoord);
        const coordTemplate = templates.consultationCancelledEmail({
          recipientName: coordinator.fullName || 'Coordinator',
          consultation,
          cancelledBy,
          reason,
          isCoordinator: true
        });
        await this._dispatch({
          to: coordinator.email,
          ...coordTemplate,
          category: 'CONSULTATION',
          triggerActor: cancelledBy,
          targetActor: 'COORDINATOR',
          dedupeKey
        });
      }
    }
  }

  async sendConsultationReminder(consultation, customer, coordinator, reminderWindow = null) {
    const additionalEmails = this._extractAdditionalParticipantEmails(consultation, customer?.email);
    const slotKey = consultation?.scheduledStartTime ? new Date(consultation.scheduledStartTime).toISOString() : '';
    const dedupeKey = consultation?.id
      ? `CONSULT_REMINDER_${reminderWindow || 'GEN'}:${consultation.id}:${slotKey}`
      : null;
    const dispatchedRecipients = new Set();

    // Reminder to Customer
    if (customer?.email) {
      dispatchedRecipients.add(String(customer.email).trim().toLowerCase());
      const custTemplate = templates.consultationReminderEmail({
        recipientName: customer.fullName || 'Valued Client',
        consultation,
        otherPartyName: coordinator?.fullName || 'Azera Event Director',
        isCoordinator: false,
        reminderWindow
      });
      await this._dispatch({
        to: customer.email,
        ...custTemplate,
        category: 'CONSULTATION',
        triggerActor: 'SYSTEM',
        targetActor: 'CUSTOMER',
        dedupeKey
      });
    }

    // Reminder to Invited Additional Participants
    for (const participantEmail of additionalEmails) {
      if (dispatchedRecipients.has(participantEmail)) continue;
      dispatchedRecipients.add(participantEmail);
      const participantTemplate = templates.consultationReminderEmail({
        recipientName: 'Invited Consultation Participant',
        consultation,
        otherPartyName: coordinator?.fullName || 'Azera Event Director',
        isCoordinator: false,
        reminderWindow
      });
      await this._dispatch({
        to: participantEmail,
        ...participantTemplate,
        category: 'CONSULTATION',
        triggerActor: 'SYSTEM',
        targetActor: 'PARTICIPANT',
        dedupeKey
      });
    }

    // Reminder to Coordinator
    if (coordinator?.email) {
      const normCoord = String(coordinator.email).trim().toLowerCase();
      if (!dispatchedRecipients.has(normCoord)) {
        dispatchedRecipients.add(normCoord);
        const coordTemplate = templates.consultationReminderEmail({
          recipientName: coordinator.fullName || 'Coordinator',
          consultation,
          otherPartyName: customer?.fullName || 'Client',
          isCoordinator: true,
          reminderWindow
        });
        await this._dispatch({
          to: coordinator.email,
          ...coordTemplate,
          category: 'CONSULTATION',
          triggerActor: 'SYSTEM',
          targetActor: 'COORDINATOR',
          dedupeKey
        });
      }
    }
  }

  async sendNewConsultationRequest(consultation, customer, coordinator = null) {
    const branchId = consultation?.booking?.branchId || null;
    const coordinators = coordinator ? [coordinator] : await this.getActiveCoordinators(branchId);
    for (const coord of coordinators) {
      const template = templates.newConsultationRequestEmail({
        coordinatorName: coord.fullName,
        customerName: customer.fullName,
        consultation
      });
      await this._dispatch({
        to: coord.email,
        ...template,
        category: 'CONSULTATION',
        triggerActor: 'CUSTOMER',
        targetActor: 'COORDINATOR'
      });
    }
  }

  // =========================================================================
  // 4. QUOTATION NOTIFICATIONS
  // =========================================================================

  _normalizeQuotationContext(quotationOrOpts, bookingArg, customerArg, coordinatorArg, extraArg) {
    const isOpts =
      quotationOrOpts &&
      typeof quotationOrOpts === 'object' &&
      'quotation' in quotationOrOpts &&
      !('totalAmount' in quotationOrOpts);

    const quotation = isOpts ? quotationOrOpts.quotation : quotationOrOpts;
    const booking = (isOpts ? quotationOrOpts.booking : bookingArg) || quotation?.booking || {};
    const customer = (isOpts ? quotationOrOpts.customer : customerArg) || booking?.customer || {};
    const coordinator = (isOpts ? quotationOrOpts.coordinator : coordinatorArg) || booking?.assignedCoordinator || quotation?.createdBy || {};
    const feedback = isOpts ? (quotationOrOpts.feedback ?? quotationOrOpts.reason) : extraArg;

    const computedRef =
      quotation?.reference ||
      `QT-${booking?.reference || 'PROPOSAL'}-v${quotation?.version || 1}`;

    return {
      quotation: quotation ? { ...quotation, reference: computedRef } : { reference: computedRef },
      booking,
      customer,
      coordinator,
      feedback
    };
  }

  async sendQuotationCreatedAndSent(quotationOrOpts, bookingArg, customerArg) {
    const { quotation, booking, customer } = this._normalizeQuotationContext(quotationOrOpts, bookingArg, customerArg);
    if (!customer?.email) return { skipped: true, reason: 'NO_CUSTOMER_EMAIL' };
    const template = templates.quotationCreatedAndSentEmail({
      customerName: customer.fullName || 'Valued Client',
      quotation,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'QUOTATION',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendQuotationUpdated(quotationOrOpts, bookingArg, customerArg) {
    const { quotation, booking, customer } = this._normalizeQuotationContext(quotationOrOpts, bookingArg, customerArg);
    if (!customer?.email) return { skipped: true, reason: 'NO_CUSTOMER_EMAIL' };
    const template = templates.quotationUpdatedEmail({
      customerName: customer.fullName || 'Valued Client',
      quotation,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'QUOTATION',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendQuotationAccepted(quotationOrOpts, bookingArg, customerArg, coordinatorArg) {
    const { quotation, booking, customer, coordinator } = this._normalizeQuotationContext(
      quotationOrOpts,
      bookingArg,
      customerArg,
      coordinatorArg
    );
    // Notify Coordinator
    const coordTemplate = templates.quotationAcceptedEmail({
      coordinatorName: coordinator?.fullName || 'Lead Coordinator',
      customerName: customer?.fullName || 'Valued Client',
      quotation,
      booking
    });
    await this._dispatch({
      to: coordinator?.email || 'coordinator@eventora.com',
      ...coordTemplate,
      category: 'QUOTATION',
      triggerActor: 'CUSTOMER',
      targetActor: 'COORDINATOR'
    });

    if (!customer?.email) return { skipped: true, reason: 'NO_CUSTOMER_EMAIL' };
    // Notify Customer with Acceptance Confirmation (System -> Customer)
    const custTemplate = templates.quotationAcceptanceConfirmationEmail({
      customerName: customer.fullName || 'Valued Client',
      quotation,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...custTemplate,
      category: 'QUOTATION',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  async sendQuotationRejected(quotationOrOpts, bookingArg, customerArg, coordinatorArg, feedbackArg) {
    const requestChanges =
      quotationOrOpts && typeof quotationOrOpts === 'object' && 'requestChanges' in quotationOrOpts
        ? Boolean(quotationOrOpts.requestChanges)
        : true;
    const { quotation, booking, customer, coordinator, feedback } = this._normalizeQuotationContext(
      quotationOrOpts,
      bookingArg,
      customerArg,
      coordinatorArg,
      feedbackArg
    );
    const template = templates.quotationRejectedEmail({
      coordinatorName: coordinator?.fullName || 'Lead Coordinator',
      customerName: customer?.fullName || 'Valued Client',
      quotation,
      booking,
      feedback,
      requestChanges
    });
    return this._dispatch({
      to: coordinator?.email || 'coordinator@eventora.com',
      ...template,
      category: 'QUOTATION',
      triggerActor: 'CUSTOMER',
      targetActor: 'COORDINATOR'
    });
  }

  // =========================================================================
  // 5. CONTRACT NOTIFICATIONS
  // =========================================================================

  async sendContractReadyForSigning(contract, booking, customer, options = {}) {
    if (!customer?.email) return { skipped: true, reason: 'NO_CUSTOMER_EMAIL' };
    const template = templates.contractReadyForSigningEmail({
      customerName: customer.fullName || 'Valued Client',
      contract,
      booking
    });
    const attachments = [];
    if (options?.pdfBuffer && Buffer.isBuffer(options.pdfBuffer)) {
      attachments.push({
        filename: options.filename || `AZRA_Signed_Contract_${contract.contractCode || booking?.reference || contract.id}.pdf`,
        content: options.pdfBuffer,
        contentType: 'application/pdf'
      });
    }
    return this._dispatch({
      to: customer.email,
      ...template,
      attachments,
      category: 'CONTRACT',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendContractSignedByCustomer(contract, booking, customer, coordinator) {
    if (!coordinator?.email) return { skipped: true, reason: 'NO_COORDINATOR_EMAIL' };
    const template = templates.contractSignedByCustomerEmail({
      coordinatorName: coordinator?.fullName || 'Lead Coordinator',
      customerName: customer?.fullName || 'Client',
      contract,
      booking
    });
    return this._dispatch({
      to: coordinator.email,
      ...template,
      category: 'CONTRACT',
      triggerActor: 'CUSTOMER',
      targetActor: 'COORDINATOR'
    });
  }

  async sendContractSignedByRepresentative(contract, booking, customer, representativeName) {
    if (!customer?.email) return { skipped: true, reason: 'NO_CUSTOMER_EMAIL' };
    const template = templates.contractSignedByRepresentativeEmail({
      customerName: customer.fullName || 'Valued Client',
      contract,
      booking,
      representativeName
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'CONTRACT',
      triggerActor: 'EXECUTIVE_ADMIN',
      targetActor: 'CUSTOMER'
    });
  }

  async sendContractDeadlineDueToday({ contract, booking, customer, coordinator, deadlineDayEAT }) {
    if (customer?.email && typeof templates.contractDeadlineDueTodayEmail === 'function') {
      const custTmpl = templates.contractDeadlineDueTodayEmail({
        recipientName: customer.fullName,
        customerName: customer.fullName,
        contract,
        booking,
        deadlineDayEAT,
        isCoordinator: false
      });
      await this._dispatch({
        to: customer.email,
        ...custTmpl,
        category: 'CONTRACT',
        triggerActor: 'SYSTEM',
        targetActor: 'CUSTOMER'
      });
    }
    if (coordinator?.email && typeof templates.contractDeadlineDueTodayEmail === 'function') {
      const coordTmpl = templates.contractDeadlineDueTodayEmail({
        recipientName: coordinator.fullName,
        customerName: customer?.fullName,
        contract,
        booking,
        deadlineDayEAT,
        isCoordinator: true
      });
      await this._dispatch({
        to: coordinator.email,
        ...coordTmpl,
        category: 'CONTRACT',
        triggerActor: 'SYSTEM',
        targetActor: 'COORDINATOR'
      });
    }
  }

  async sendContractDeadlineOverdue({ contract, booking, customer, coordinator, deadlineDayEAT }) {
    if (customer?.email && typeof templates.contractDeadlineOverdueEmail === 'function') {
      const custTmpl = templates.contractDeadlineOverdueEmail({
        recipientName: customer.fullName,
        customerName: customer.fullName,
        contract,
        booking,
        deadlineDayEAT,
        isCoordinator: false
      });
      await this._dispatch({
        to: customer.email,
        ...custTmpl,
        category: 'CONTRACT',
        triggerActor: 'SYSTEM',
        targetActor: 'CUSTOMER'
      });
    }
    if (coordinator?.email && typeof templates.contractDeadlineOverdueEmail === 'function') {
      const coordTmpl = templates.contractDeadlineOverdueEmail({
        recipientName: coordinator.fullName,
        customerName: customer?.fullName,
        contract,
        booking,
        deadlineDayEAT,
        isCoordinator: true
      });
      await this._dispatch({
        to: coordinator.email,
        ...coordTmpl,
        category: 'CONTRACT',
        triggerActor: 'SYSTEM',
        targetActor: 'COORDINATOR'
      });
    }
  }

  async sendContractFullySigned(contract, booking, customer, coordinator) {
    // Notify Customer
    if (customer?.email) {
      const custTemplate = templates.contractFullySignedEmail({
        recipientName: customer.fullName || 'Valued Client',
        customerName: customer.fullName || 'Valued Client',
        contract,
        booking,
        isCoordinator: false
      });
      await this._dispatch({
        to: customer.email,
        ...custTemplate,
        category: 'CONTRACT',
        triggerActor: 'SYSTEM',
        targetActor: 'CUSTOMER'
      });
    }

    // Notify Coordinator
    if (coordinator?.email) {
      const coordTemplate = templates.contractFullySignedEmail({
        recipientName: coordinator.fullName || 'Coordinator',
        customerName: customer?.fullName || 'Valued Client',
        contract,
        booking,
        isCoordinator: true
      });
      await this._dispatch({
        to: coordinator.email,
        ...coordTemplate,
        category: 'CONTRACT',
        triggerActor: 'SYSTEM',
        targetActor: 'COORDINATOR'
      });
    }
  }

  async sendContractUpdated(contract, booking, customer, amendmentSummary) {
    const template = templates.contractUpdatedEmail({
      customerName: customer.fullName,
      contract,
      booking,
      amendmentSummary
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'CONTRACT',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendContractSigningReminder(contract, booking, customer) {
    const template = templates.contractSigningReminderEmail({
      customerName: customer.fullName,
      contract,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'CONTRACT',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  // =========================================================================
  // 6. PAYMENT AND FINANCIAL NOTIFICATIONS
  // =========================================================================

  async sendPaymentInstructions(booking, customer, amount, paymentType = '50% Advance Booking Deposit') {
    const template = templates.paymentInstructionsEmail({
      customerName: customer.fullName,
      booking,
      amount,
      paymentType
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'PAYMENT',
      triggerActor: 'FINANCE',
      targetActor: 'CUSTOMER'
    });
  }

  async sendCoordinatorPaymentUpdate({
    eventType,
    booking,
    customer = null,
    payment = null,
    transaction = null,
    receipt = null,
    receiptSummary = null,
    reason = '',
    financeOfficer = null,
    coordinator = null
  }) {
    const recipients = coordinator?.email
      ? [coordinator]
      : await this._resolveAssignedBranchCoordinators(booking);
    const results = [];
    for (const coord of recipients) {
      const template = templates.coordinatorPaymentNotificationEmail({
        coordinatorName: coord.fullName,
        eventType,
        booking,
        customer: customer || booking?.customer || null,
        payment,
        transaction,
        receipt,
        receiptSummary,
        reason,
        financeOfficer
      });
      results.push(
        await this._dispatch({
          to: coord.email,
          ...template,
          category: 'PAYMENT',
          triggerActor: eventType === 'PAYMENT_APPROVED' || eventType === 'PAYMENT_REJECTED' ? 'FINANCE' : 'SYSTEM',
          targetActor: 'COORDINATOR'
        })
      );
    }
    return results;
  }

  /**
   * Payment Gateway Verified (Customer + Branch Finance Officers / Admin Director if escalated + Assigned Branch Coordinator):
   * Chapa confirmed payment -> notify customer that Finance verification is pending,
   * notify branch Finance Officer (and Admin Director when escalated/unstaffed) that payment is ready for approval,
   * and notify assigned branch Coordinator that customer completed payment.
   */
  async sendChapaPaymentConfirmedPendingFinance({
    booking,
    customer = null,
    payment = null,
    transaction = null,
    amountReview = null,
    skipCoordinator = false,
    skipFinance = false
  }) {
    const resolvedCustomer = customer || booking?.customer || null;
    const dispatchedEmails = new Set();

    if (resolvedCustomer?.email) {
      const custEmailKey = String(resolvedCustomer.email).trim().toLowerCase();
      dispatchedEmails.add(custEmailKey);
      const custTemplate = templates.paymentGatewayConfirmedCustomerEmail({
        customerName: resolvedCustomer.fullName,
        booking,
        payment,
        transaction
      });
      await this._dispatch({
        to: resolvedCustomer.email,
        ...custTemplate,
        category: 'PAYMENT',
        triggerActor: 'SYSTEM',
        targetActor: 'CUSTOMER'
      });
    }

    if (!skipFinance) {
      const financeRecipients = await this._resolveFinanceAlertRecipients(booking, {
        escalateToAdminDirector: Boolean(amountReview?.required)
      });
      for (const { user: recipient, targetActor } of financeRecipients) {
        const emailKey = String(recipient.email).trim().toLowerCase();
        if (dispatchedEmails.has(emailKey)) continue;
        dispatchedEmails.add(emailKey);
        const finTemplate = templates.paymentGatewayVerifiedFinanceEmail({
          financeOfficerName: recipient.fullName,
          customerName: resolvedCustomer?.fullName || 'Customer',
          payment,
          booking,
          transaction,
          amountReview,
          recipientRole: targetActor
        });
        await this._dispatch({
          to: recipient.email,
          ...finTemplate,
          category: 'PAYMENT',
          triggerActor: 'SYSTEM',
          targetActor
        });
      }
    }

    if (skipCoordinator || !booking) {
      return [];
    }

    return this.sendCoordinatorPaymentUpdate({
      eventType: 'PAYMENT_SUBMITTED',
      booking,
      customer: resolvedCustomer,
      payment,
      transaction
    });
  }

  /**
   * Payment Event 3 (Customer + Assigned Branch Coordinator):
   * Chapa payment failed / cancelled / expired -> notify customer with retry option
   * and notify assigned branch Coordinator for follow-up. No routine Finance email is sent.
   */
  async sendPaymentFailedNotification({ booking, customer = null, transaction = null, payment = null, reason = '' }) {
    const resolvedCustomer = customer || booking?.customer || null;
    if (resolvedCustomer?.email) {
      const custTemplate = templates.paymentFailedCustomerEmail({
        customerName: resolvedCustomer.fullName,
        booking,
        transaction,
        payment,
        reason
      });
      await this._dispatch({
        to: resolvedCustomer.email,
        ...custTemplate,
        category: 'PAYMENT',
        triggerActor: 'SYSTEM',
        targetActor: 'CUSTOMER'
      });
    }

    return this.sendCoordinatorPaymentUpdate({
      eventType: 'PAYMENT_FAILED',
      booking,
      customer: resolvedCustomer,
      payment,
      transaction,
      reason: reason || transaction?.failureReason || ''
    });
  }

  async sendPaymentSubmitted(arg1, arg2, arg3) {
    const {
      payment,
      booking,
      customer,
      transaction = null,
      amountReview = null,
      amountReviewRequired = false,
      skipCoordinator = false
    } = this._normalizePaymentPayload(arg1, arg2, arg3);

    const effectiveAmountReview = amountReview || (amountReviewRequired ? { required: true } : null);
    const financeRecipients = await this._resolveFinanceAlertRecipients(booking, {
      escalateToAdminDirector: Boolean(effectiveAmountReview?.required)
    });

    const dispatchedFinanceEmails = new Set();
    for (const { user: recipient, targetActor } of financeRecipients) {
      const emailKey = String(recipient.email).trim().toLowerCase();
      if (dispatchedFinanceEmails.has(emailKey)) continue;
      dispatchedFinanceEmails.add(emailKey);
      const template = templates.paymentSubmittedEmail({
        financeOfficerName: recipient.fullName,
        customerName: customer?.fullName || 'Customer',
        payment,
        booking,
        transaction,
        amountReview: effectiveAmountReview,
        recipientRole: targetActor
      });
      await this._dispatch({
        to: recipient.email,
        ...template,
        category: 'PAYMENT',
        triggerActor: 'CUSTOMER',
        targetActor
      });
    }

    if (!skipCoordinator && booking) {
      await this.sendCoordinatorPaymentUpdate({
        eventType: 'PAYMENT_SUBMITTED',
        booking,
        customer,
        payment,
        transaction
      });
    }
  }

  /**
   * Payment Event 2 (Customer + Assigned Branch Coordinator):
   * Dispatched ONLY after Finance Officer verifies and approves payment & issues receipt.
   */
  async sendPaymentVerified(arg1, arg2, arg3, arg4) {
    const {
      payment,
      booking,
      customer,
      coordinator,
      receipt = payment?.receipt || null,
      receiptSummary = null,
      receiptPdfBuffer = null,
      receiptFileName = null,
      financeOfficer = null,
      transaction = payment?.chapaTransaction || null
    } = this._normalizePaymentPayload(arg1, arg2, arg3, arg4);

    if (config.chapa?.mode === 'test_suppress_email' || process.env.SUPPRESS_PAYMENT_EMAILS === 'true') {
      logger.info(`[PAYMENT EMAIL SUPPRESSED] Payment ${payment?.id || 'unknown'} email suppressed by config.`);
      return { skipped: true, reason: 'PAYMENT_EMAIL_SUPPRESSED' };
    }

    const attachments =
      Buffer.isBuffer(receiptPdfBuffer) && receiptFileName
        ? [{ filename: receiptFileName, content: receiptPdfBuffer, contentType: 'application/pdf' }]
        : [];

    if (customer?.email) {
      const template = templates.paymentVerifiedEmail({
        customerName: customer.fullName,
        payment,
        booking,
        receipt,
        receiptSummary,
        transaction
      });
      await this._dispatch({
        to: customer.email,
        ...template,
        attachments,
        category: 'PAYMENT',
        triggerActor: 'FINANCE',
        targetActor: 'CUSTOMER'
      });
    }

    return this.sendCoordinatorPaymentUpdate({
      eventType: 'PAYMENT_APPROVED',
      booking,
      customer,
      coordinator,
      payment,
      transaction,
      receipt,
      receiptSummary,
      financeOfficer
    });
  }

  /**
   * Payment Event 4 (Customer + Assigned Branch Coordinator):
   * Dispatched when Finance rejects a payment claim -> includes rejection reason & next steps.
   */
  async sendPaymentRejected(arg1, arg2, arg3, arg4) {
    const {
      payment,
      booking,
      customer,
      reason,
      coordinator,
      financeOfficer = null,
      transaction = payment?.chapaTransaction || null
    } = this._normalizePaymentPayload(arg1, arg2, arg3, arg4);

    if (customer?.email) {
      const template = templates.paymentRejectedEmail({
        customerName: customer.fullName,
        payment,
        booking,
        reason,
        transaction
      });
      await this._dispatch({
        to: customer.email,
        ...template,
        category: 'PAYMENT',
        triggerActor: 'FINANCE',
        targetActor: 'CUSTOMER'
      });
    }

    return this.sendCoordinatorPaymentUpdate({
      eventType: 'PAYMENT_REJECTED',
      booking,
      customer,
      coordinator,
      payment,
      transaction,
      reason,
      financeOfficer
    });
  }

  async sendDepositPaymentConfirmation(arg1, arg2, arg3, arg4) {
    const { payment, booking, customer, coordinator } = this._normalizePaymentPayload(arg1, arg2, arg3, arg4);
    if (customer?.email) {
      const custTemplate = templates.depositPaymentConfirmationEmail({
        recipientName: customer.fullName,
        payment,
        booking,
        isCoordinator: false
      });
      await this._dispatch({
        to: customer.email,
        ...custTemplate,
        category: 'PAYMENT',
        triggerActor: 'SYSTEM',
        targetActor: 'CUSTOMER'
      });
    }

    const recipients = coordinator?.email
      ? [coordinator]
      : await this._resolveAssignedBranchCoordinators(booking);
    for (const coord of recipients) {
      const coordTemplate = templates.depositPaymentConfirmationEmail({
        recipientName: coord.fullName,
        payment,
        booking,
        isCoordinator: true
      });
      await this._dispatch({
        to: coord.email,
        ...coordTemplate,
        category: 'PAYMENT',
        triggerActor: 'SYSTEM',
        targetActor: 'COORDINATOR'
      });
    }
  }

  async sendDepositConfirmation(arg1, arg2, arg3, arg4) {
    return this.sendDepositPaymentConfirmation(arg1, arg2, arg3, arg4);
  }

  async sendOutstandingBalanceReminder(booking, customer, balanceAmount, dueDate) {
    const template = templates.outstandingBalanceReminderEmail({
      customerName: customer.fullName,
      booking,
      balanceAmount,
      dueDate
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'PAYMENT',
      triggerActor: 'FINANCE',
      targetActor: 'CUSTOMER'
    });
  }

  async sendEventCompletionBalanceDue(booking, customer, balanceAmount) {
    const template = templates.outstandingBalanceReminderEmail({
      customerName: customer.fullName,
      booking,
      balanceAmount,
      dueDate: null
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'PAYMENT',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendFinalPaymentVerified(arg1, arg2, arg3) {
    const { payment, booking, customer } = this._normalizePaymentPayload(arg1, arg2, arg3);
    if (!customer?.email) return { skipped: true, reason: 'NO_RECIPIENT' };
    const template = templates.finalPaymentVerifiedEmail({
      customerName: customer.fullName,
      payment,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'PAYMENT',
      triggerActor: 'FINANCE',
      targetActor: 'CUSTOMER'
    });
  }

  async sendRefundRequested(payment, booking, customer, reason) {
    const financeRecipients = await this._resolveFinanceAlertRecipients(booking, {
      escalateToAdminDirector: true
    });
    for (const { user: recipient, targetActor } of financeRecipients) {
      const template = templates.refundRequestedEmail({
        financeOfficerName: recipient.fullName,
        customerName: customer.fullName,
        payment,
        booking,
        reason
      });
      await this._dispatch({
        to: recipient.email,
        ...template,
        category: 'PAYMENT',
        triggerActor: 'CUSTOMER',
        targetActor
      });
    }
  }

  async sendRefundDecision(payment, booking, customer, approved, reason) {
    const template = templates.refundDecisionEmail({
      customerName: customer.fullName,
      booking,
      approved,
      reason
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'PAYMENT',
      triggerActor: 'FINANCE',
      targetActor: 'CUSTOMER'
    });
  }

  async sendRefundProcessed(payment, booking, customer, amount, method) {
    const template = templates.refundProcessedEmail({
      customerName: customer.fullName,
      booking,
      amount,
      method
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'PAYMENT',
      triggerActor: 'FINANCE',
      targetActor: 'CUSTOMER'
    });
  }

  // =========================================================================
  // 7. EVENT EXECUTION NOTIFICATIONS
  // =========================================================================

  async sendEventConfirmed(event, booking, customer, operationsStaff = []) {
    // Notify Customer
    const custTemplate = templates.eventConfirmedEmail({
      recipientName: customer.fullName,
      event,
      booking,
      isStaff: false
    });
    await this._dispatch({
      to: customer.email,
      ...custTemplate,
      category: 'EVENT',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });

    // Notify Assigned Operations Staff
    for (const staff of operationsStaff) {
      if (staff.email) {
        const staffTemplate = templates.eventConfirmedEmail({
          recipientName: staff.fullName,
          event,
          booking,
          isStaff: true
        });
        await this._dispatch({
          to: staff.email,
          ...staffTemplate,
          category: 'EVENT',
          triggerActor: 'COORDINATOR',
          targetActor: 'STAFF'
        });
      }
    }
  }

  async sendEventPreparationStarted(event, booking, operationsStaff, coordinator) {
    const template = templates.eventPreparationStartedEmail({
      coordinatorName: coordinator?.fullName || 'Lead Coordinator',
      operationsStaffName: operationsStaff.fullName,
      event,
      booking
    });
    return this._dispatch({
      to: coordinator?.email || 'coordinator@eventora.com',
      ...template,
      category: 'EVENT',
      triggerActor: 'STAFF',
      targetActor: 'COORDINATOR'
    });
  }

  async sendEventProgressUpdated(event, booking, customer, coordinator, progressNote) {
    // Customer
    const custTemplate = templates.eventProgressUpdatedEmail({
      recipientName: customer.fullName,
      event,
      booking,
      progressNote,
      isCustomer: true
    });
    await this._dispatch({
      to: customer.email,
      ...custTemplate,
      category: 'EVENT',
      triggerActor: 'STAFF',
      targetActor: 'CUSTOMER'
    });

    // Coordinator
    if (coordinator?.email) {
      const coordTemplate = templates.eventProgressUpdatedEmail({
        recipientName: coordinator.fullName,
        event,
        booking,
        progressNote,
        isCustomer: false
      });
      await this._dispatch({
        to: coordinator.email,
        ...coordTemplate,
        category: 'EVENT',
        triggerActor: 'STAFF',
        targetActor: 'COORDINATOR'
      });
    }
  }

  async sendEventTaskAssigned(task, event, coordinator, assignedStaff) {
    const template = templates.eventTaskAssignedEmail({
      staffName: assignedStaff.fullName,
      task,
      event,
      coordinatorName: coordinator?.fullName || 'Coordinator'
    });
    return this._dispatch({
      to: assignedStaff.email,
      ...template,
      category: 'EVENT',
      triggerActor: 'COORDINATOR',
      targetActor: 'STAFF'
    });
  }

  async sendTaskDeadlineReminder(task, event, assignedStaff) {
    const template = templates.taskDeadlineReminderEmail({
      staffName: assignedStaff.fullName,
      task,
      event
    });
    return this._dispatch({
      to: assignedStaff.email,
      ...template,
      category: 'EVENT',
      triggerActor: 'SYSTEM',
      targetActor: 'STAFF'
    });
  }

  async sendTaskCompleted(task, event, operationsStaff, coordinator) {
    const template = templates.taskCompletedEmail({
      coordinatorName: coordinator?.fullName || 'Lead Coordinator',
      operationsStaffName: operationsStaff.fullName,
      task,
      event
    });
    return this._dispatch({
      to: coordinator?.email || 'coordinator@eventora.com',
      ...template,
      category: 'EVENT',
      triggerActor: 'STAFF',
      targetActor: 'COORDINATOR'
    });
  }

  async sendEventScheduleUpdated(event, booking, customer, operationsStaff = [], updateDetails) {
    // Customer
    const custTemplate = templates.eventScheduleUpdatedEmail({
      recipientName: customer.fullName,
      event,
      booking,
      updateDetails,
      isStaff: false
    });
    await this._dispatch({
      to: customer.email,
      ...custTemplate,
      category: 'EVENT',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });

    // Staff
    for (const staff of operationsStaff) {
      if (staff.email) {
        const staffTemplate = templates.eventScheduleUpdatedEmail({
          recipientName: staff.fullName,
          event,
          booking,
          updateDetails,
          isStaff: true
        });
        await this._dispatch({
          to: staff.email,
          ...staffTemplate,
          category: 'EVENT',
          triggerActor: 'COORDINATOR',
          targetActor: 'STAFF'
        });
      }
    }
  }

  async sendEventReminder(event, booking, customer) {
    const template = templates.eventReminderEmail({
      customerName: customer.fullName,
      event,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'EVENT',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  async sendEventCompleted(event, booking, customer, coordinator) {
    const template = templates.eventCompletedEmail({
      customerName: customer.fullName,
      booking,
      coordinatorName: coordinator?.fullName
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'EVENT',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });
  }

  async sendEventCancelled(event, booking, customer, operationsStaff = [], reason) {
    // Customer
    const custTemplate = templates.eventCancelledEmail({
      recipientName: customer.fullName,
      booking,
      reason,
      isStaff: false
    });
    await this._dispatch({
      to: customer.email,
      ...custTemplate,
      category: 'EVENT',
      triggerActor: 'COORDINATOR',
      targetActor: 'CUSTOMER'
    });

    // Staff
    for (const staff of operationsStaff) {
      if (staff.email) {
        const staffTemplate = templates.eventCancelledEmail({
          recipientName: staff.fullName,
          booking,
          reason,
          isStaff: true
        });
        await this._dispatch({
          to: staff.email,
          ...staffTemplate,
          category: 'EVENT',
          triggerActor: 'COORDINATOR',
          targetActor: 'STAFF'
        });
      }
    }
  }

  // =========================================================================
  // 8. MANAGEMENT AND INTERNAL NOTIFICATIONS
  // =========================================================================

  async sendNewBookingAlert(booking, coordinator = null) {
    const coordinators = coordinator ? [coordinator] : await this.getActiveCoordinators();
    for (const coord of coordinators) {
      const template = templates.newBookingAlertEmail({
        coordinatorName: coord.fullName,
        booking
      });
      await this._dispatch({
        to: coord.email,
        ...template,
        category: 'MANAGEMENT',
        triggerActor: 'SYSTEM',
        targetActor: 'COORDINATOR'
      });
    }
  }

  async sendPaymentVerificationRequired(arg1, arg2) {
    const { payment, booking, amountReview = null, amountReviewRequired = false } =
      this._normalizePaymentPayload(arg1, arg2);
    const financeRecipients = await this._resolveFinanceAlertRecipients(booking, {
      escalateToAdminDirector: Boolean(amountReviewRequired || amountReview?.required)
    });
    for (const { user: recipient, targetActor } of financeRecipients) {
      const template = templates.paymentVerificationRequiredEmail({
        financeOfficerName: recipient.fullName,
        payment,
        booking
      });
      await this._dispatch({
        to: recipient.email,
        ...template,
        category: 'MANAGEMENT',
        triggerActor: 'SYSTEM',
        targetActor
      });
    }
  }

  async sendManagementApprovalRequired(approvalRequest, coordinator) {
    const executives = await this.getExecutiveDirectors();
    for (const exec of executives) {
      const template = templates.managementApprovalRequiredEmail({
        executiveName: exec.fullName,
        coordinatorName: coordinator.fullName,
        approvalType: approvalRequest.type || 'Operational Approval',
        details: approvalRequest.details
      });
      await this._dispatch({
        to: exec.email,
        ...template,
        category: 'MANAGEMENT',
        triggerActor: 'COORDINATOR',
        targetActor: 'EXECUTIVE_ADMIN'
      });
    }
  }

  async sendApprovalDecision(approvalRequest, executive, coordinator, decision, notes) {
    const template = templates.approvalDecisionEmail({
      coordinatorName: coordinator.fullName,
      approvalType: approvalRequest.type || 'Approval Request',
      decision,
      notes
    });
    return this._dispatch({
      to: coordinator.email,
      ...template,
      category: 'MANAGEMENT',
      triggerActor: 'EXECUTIVE_ADMIN',
      targetActor: 'COORDINATOR'
    });
  }

  async sendImportantEventIssueReported(issue, event, operationsStaff, coordinator) {
    const template = templates.importantEventIssueReportedEmail({
      coordinatorName: coordinator?.fullName || 'Lead Coordinator',
      operationsStaffName: operationsStaff.fullName,
      event,
      issueDescription: issue.description || issue.title
    });
    return this._dispatch({
      to: coordinator?.email || 'coordinator@eventora.com',
      ...template,
      category: 'MANAGEMENT',
      triggerActor: 'STAFF',
      targetActor: 'COORDINATOR'
    });
  }

  async sendCriticalOperationalAlert(alertTitle, alertDetails) {
    const executives = await this.getExecutiveDirectors();
    for (const exec of executives) {
      const template = templates.criticalOperationalAlertEmail({
        executiveName: exec.fullName,
        alertTitle,
        alertDetails
      });
      await this._dispatch({
        to: exec.email,
        ...template,
        category: 'MANAGEMENT',
        triggerActor: 'SYSTEM',
        targetActor: 'EXECUTIVE_ADMIN'
      });
    }
  }

  async sendFinancialReportReady(periodName, summaryMetrics) {
    const executives = await this.getExecutiveDirectors();
    for (const exec of executives) {
      const template = templates.financialReportReadyEmail({
        executiveName: exec.fullName,
        periodName,
        summaryMetrics
      });
      await this._dispatch({
        to: exec.email,
        ...template,
        category: 'MANAGEMENT',
        triggerActor: 'SYSTEM',
        targetActor: 'EXECUTIVE_ADMIN'
      });
    }
  }

  // =========================================================================
  // 9. REVIEW AND FEEDBACK NOTIFICATIONS
  // =========================================================================

  async sendReviewRequest(booking, customer) {
    const template = templates.reviewRequestEmail({
      customerName: customer.fullName,
      booking
    });
    return this._dispatch({
      to: customer.email,
      ...template,
      category: 'REVIEW',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  async sendReviewSubmitted(review, booking, customer, coordinator = null) {
    // Notify Coordinator
    if (coordinator?.email) {
      const coordTemplate = templates.reviewSubmittedEmail({
        recipientName: coordinator.fullName,
        customerName: customer.fullName,
        booking,
        rating: review.rating,
        reviewText: review.comment || review.reviewText,
        isExecutive: false
      });
      await this._dispatch({
        to: coordinator.email,
        ...coordTemplate,
        category: 'REVIEW',
        triggerActor: 'CUSTOMER',
        targetActor: 'COORDINATOR'
      });
    }

    // Notify Executive Directors
    const executives = await this.getExecutiveDirectors();
    for (const exec of executives) {
      const execTemplate = templates.reviewSubmittedEmail({
        recipientName: exec.fullName,
        customerName: customer.fullName,
        booking,
        rating: review.rating,
        reviewText: review.comment || review.reviewText,
        isExecutive: true
      });
      await this._dispatch({
        to: exec.email,
        ...execTemplate,
        category: 'REVIEW',
        triggerActor: 'CUSTOMER',
        targetActor: 'EXECUTIVE_ADMIN'
      });
    }

    // Feedback Received Confirmation to Customer (System -> Customer)
    const custTemplate = templates.feedbackReceivedConfirmationEmail({
      customerName: customer.fullName,
      booking
    });
    await this._dispatch({
      to: customer.email,
      ...custTemplate,
      category: 'REVIEW',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });

    // Thank You for Your Review (System -> Customer)
    const thankYouTemplate = templates.thankYouForReviewEmail({
      customerName: customer.fullName
    });
    return this._dispatch({
      to: customer.email,
      ...thankYouTemplate,
      category: 'REVIEW',
      triggerActor: 'SYSTEM',
      targetActor: 'CUSTOMER'
    });
  }

  // =========================================================================
  // SUPPORT MANAGEMENT NOTIFICATIONS
  // =========================================================================

  async sendSupportTicketEvent({
    to,
    recipientName,
    headline,
    message = '',
    ticket,
    actorBadge = 'AZRA Support',
    ctaLabel = 'View Support Request',
    ctaPath = '',
    targetActor = 'SUPPORT',
    dedupeKey = null
  }) {
    if (!to) return { skipped: true, reason: 'NO_RECIPIENT_EMAIL' };
    try {
      const template = templates.supportTicketEventEmail({
        recipientName,
        headline,
        message,
        ticket,
        actorBadge,
        ctaLabel,
        ctaPath
      });
      return await this._dispatch({
        to,
        ...template,
        category: 'SUPPORT',
        triggerActor: 'SUPPORT',
        targetActor,
        dedupeKey
      });
    } catch (error) {
      logger.error(`[SUPPORT EMAIL FAILED] ${headline || 'Support update'} -> ${to}: ${error.message}`);
      return { failed: true, error: error.message };
    }
  }
}

// Singleton instance
const emailNotificationService = new EmailNotificationService();

module.exports = emailNotificationService;

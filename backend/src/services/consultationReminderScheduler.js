const { prisma } = require('../config/prisma');
const logger = require('../utils/logger');
const emailNotificationService = require('./emailNotificationService');

function getConsultationReminderDetails(appointment) {
  const legacyMethods = {
    OFFICE_MEETING: 'IN_PERSON',
    VENUE_VISIT: 'IN_PERSON',
    PHONE_CALL: 'AZRA_VOICE_CALL',
    VIDEO_CALL: 'AZRA_VIDEO_CALL'
  };
  const method = legacyMethods[appointment.method] || appointment.method;

  if (method === 'IN_PERSON') {
    const isLegacyMeetUrl = /^https:\/\/meet\.google\.com\//i.test(appointment.locationOrLink || '');
    const location = !isLegacyMeetUrl && appointment.locationOrLink
      ? appointment.locationOrLink
      : 'AZRA Office, Bole, Addis Ababa';
    return { message: `Location: ${location}`, link: '/portal/consultations' };
  }

  const action = {
    AZRA_VOICE_CALL: 'Open your AZRA booking conversation for the voice call.',
    AZRA_VIDEO_CALL: 'Open your AZRA booking conversation for the video call.',
    AZRA_CHAT: 'Continue in your AZRA booking conversation.'
  }[method] || 'Open consultation details in your AZRA portal.';
  const bookingId = appointment.booking?.id;

  return {
    message: action,
    link: bookingId ? `/portal/messages?bookingId=${encodeURIComponent(bookingId)}` : '/portal/consultations'
  };
}

/**
 * Consultation Reminder Scheduler Service
 * 
 * Implements:
 * 1. 24-Hour Consultation Reminder Dispatch
 * 2. 30-Minute Consultation Reminder Dispatch
 * 3. Strict duplicate prevention using persistent Notification lookup
 * 4. Reliable periodic polling worker with start/stop lifecycle controls
 */
class ConsultationReminderScheduler {
  static timer = null;
  static _inFlight = null;

  static _buildExistingReminderWhere(recipientId, type, appointmentId, slotIso) {
    return {
      recipientId,
      type,
      OR: [
        {
          AND: [
            { message: { contains: appointmentId } },
            { message: { contains: `[Slot:${slotIso}]` } }
          ]
        },
        {
          AND: [
            { message: { contains: appointmentId } },
            { NOT: { message: { contains: '[Slot:' } } }
          ]
        }
      ]
    };
  }

  /**
   * Scans for upcoming consultations and dispatches due reminders
   */
  static async processReminders({ now = new Date() } = {}) {
    if (this._inFlight) {
      return this._inFlight;
    }

    this._inFlight = this._runProcessReminders({ now }).finally(() => {
      this._inFlight = null;
    });
    return this._inFlight;
  }

  static async _runProcessReminders({ now = new Date() } = {}) {
    const currentTime = new Date(now);
    const in25Hours = new Date(currentTime.getTime() + 25 * 60 * 60 * 1000);
    const past1Hour = new Date(currentTime.getTime() - 1 * 60 * 60 * 1000);

    // Find all scheduled or confirmed consultations in the upcoming window
    const upcomingConsultations = await prisma.consultationAppointment.findMany({
      where: {
        status: { in: ['CONFIRMED', 'SCHEDULED'] },
        scheduledStartTime: {
          gte: past1Hour,
          lte: in25Hours
        }
      },
      include: {
        customer: { select: { id: true, fullName: true, email: true } },
        coordinator: { select: { id: true, fullName: true, email: true } },
        booking: { select: { id: true, reference: true, title: true } }
      }
    });

    let reminders24hSent = 0;
    let reminders30mSent = 0;

    for (const apt of upcomingConsultations) {
      const startTime = new Date(apt.scheduledStartTime);
      const slotIso = startTime.toISOString();
      const diffMs = startTime.getTime() - currentTime.getTime();
      const diffMinutes = Math.floor(diffMs / (60 * 1000));
      const diffHours = diffMs / (60 * 60 * 1000);

      const { message: meetingDetails, link: consultationLink } = getConsultationReminderDetails(apt);

      const hasAnyEmailRecipient = Boolean(
        apt.customer?.email ||
        apt.coordinator?.email ||
        (Array.isArray(apt.additionalParticipants) && apt.additionalParticipants.length > 0)
      );

      // ---------------------------------------------------------
      // 1. 24-Hour Reminder Window (Between 30m and 24h away)
      // ---------------------------------------------------------
      if (diffHours > 0.5 && diffHours <= 24) {
        // Strict duplicate check against existing slot-scoped notifications
        const existing24hNotification = await prisma.notification.findFirst({
          where: this._buildExistingReminderWhere(apt.customerId, 'CONSULTATION_REMINDER_24H', apt.id, slotIso)
        });

        if (!existing24hNotification) {
          await prisma.notification.create({
            data: {
              recipientId: apt.customerId,
              title: 'Reminder: Consultation in 24 Hours',
              message: `Your planning consultation for ${apt.booking?.title || 'your event'} (${apt.booking?.reference}) is scheduled for tomorrow at ${startTime.toLocaleTimeString('en-US', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit' })} (EAT). ${meetingDetails} [Ref:${apt.id}][Slot:${slotIso}]`,
              type: 'CONSULTATION_REMINDER_24H',
              link: consultationLink
            }
          });

          if (hasAnyEmailRecipient) {
            await emailNotificationService.sendConsultationReminder(apt, apt.customer, apt.coordinator, '24H').catch(() => {});
          }

          reminders24hSent++;
        }
      }

      // ---------------------------------------------------------
      // 2. 30-Minute Reminder Window (Between 0 and 30m away)
      // ---------------------------------------------------------
      if (diffMinutes >= 0 && diffMinutes <= 30) {
        // Strict duplicate check against existing slot-scoped notifications
        const existing30mNotification = await prisma.notification.findFirst({
          where: this._buildExistingReminderWhere(apt.customerId, 'CONSULTATION_REMINDER_30M', apt.id, slotIso)
        });

        if (!existing30mNotification) {
          await prisma.notification.create({
            data: {
              recipientId: apt.customerId,
              title: 'Starting Soon: Consultation in 30 Minutes',
              message: `Your consultation for ${apt.booking?.title || 'your event'} starts in ${Math.max(1, diffMinutes)} minutes (${startTime.toLocaleTimeString('en-US', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit' })} EAT). ${meetingDetails} [Ref:${apt.id}][Slot:${slotIso}]`,
              type: 'CONSULTATION_REMINDER_30M',
              link: consultationLink
            }
          });

          if (hasAnyEmailRecipient) {
            await emailNotificationService.sendConsultationReminder(apt, apt.customer, apt.coordinator, '30M').catch(() => {});
          }

          // Also notify coordinator if assigned
          if (apt.coordinatorId) {
            await prisma.notification.create({
              data: {
                recipientId: apt.coordinatorId,
                title: 'Upcoming Consultation in 30 Minutes',
                message: `Client consultation with ${apt.customer?.fullName} starts in ${Math.max(1, diffMinutes)} minutes. [Ref:${apt.id}][Slot:${slotIso}]`,
                type: 'CONSULTATION_REMINDER_30M',
                link: '/company/consultations'
              }
            });
          }

          reminders30mSent++;
        }
      }
    }

    return {
      processedCount: upcomingConsultations.length,
      reminders24hSent,
      reminders30mSent
    };
  }

  /**
   * Starts periodic polling worker
   */
  static startScheduler(intervalMs = 60000) {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      try {
        await this.processReminders();
      } catch (err) {
        logger.error('Error during consultation reminders processing:', { error: err.message });
      }
    }, intervalMs);
    logger.info(`Consultation reminder scheduler started (interval: ${intervalMs}ms).`);
  }

  /**
   * Stops periodic polling worker
   */
  static stopScheduler() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('Consultation reminder scheduler stopped.');
    }
  }
}

module.exports = ConsultationReminderScheduler;


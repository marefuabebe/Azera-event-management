const { prisma } = require('../config/prisma');
const logger = require('../utils/logger');
const { ROLES } = require('../config/roles');
const emailNotificationService = require('./emailNotificationService');
const { CATEGORY_LABELS, STATUS_LABELS, getActiveHandlers } = require('./supportRoutingService');

const SUPPORT_NOTIFICATION_TYPE = 'SUPPORT';

const linkFor = (role, ticketId) => {
  if (role === ROLES.CUSTOMER) return `/portal/support/${ticketId}`;
  return `/company/support/${ticketId}`;
};

const previewText = (text, maxLength = 180) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1)}...`;
};

const uniqueRecipients = (recipients = []) => {
  const seen = new Set();
  const result = [];
  for (const recipient of recipients) {
    if (!recipient?.id || seen.has(recipient.id)) continue;
    seen.add(recipient.id);
    result.push(recipient);
  }
  return result;
};

const createInAppNotifications = async ({ recipients = [], title, message, ticketId }) => {
  const valid = uniqueRecipients(recipients);
  if (valid.length === 0) return [];
  try {
    const data = valid.map((recipient) => ({
      recipientId: recipient.id,
      title,
      message,
      type: SUPPORT_NOTIFICATION_TYPE,
      link: linkFor(recipient.role, ticketId)
    }));
    return await prisma.notification.createMany({ data });
  } catch (error) {
    logger.error(`Failed creating support notifications for ticket ${ticketId}: ${error.message}`);
    return [];
  }
};

const sendSupportEmails = async ({
  recipients = [],
  ticket,
  headline,
  message,
  ctaLabel = 'View Support Request',
  actorBadge = 'AZRA Support',
  dedupeKey = null
}) => {
  const valid = uniqueRecipients(recipients).filter((recipient) => Boolean(recipient.email));
  if (valid.length === 0) return [];
  const results = [];
  for (const recipient of valid) {
    try {
      const result = await emailNotificationService.sendSupportTicketEvent({
        to: recipient.email,
        recipientName: recipient.fullName,
        headline,
        message,
        ticket,
        actorBadge,
        ctaLabel,
        ctaPath: linkFor(recipient.role, ticket.id),
        targetActor: recipient.role,
        dedupeKey
      });
      results.push(result);
    } catch (error) {
      logger.error(`Support email failed for ${recipient.email}: ${error.message}`);
    }
  }
  return results;
};

const resolveTicketHandlers = async (ticket) => {
  if (!ticket) return [];
  if (ticket.assignedToId) {
    try {
      const assignee = await prisma.user.findUnique({
        where: { id: ticket.assignedToId },
        select: { id: true, fullName: true, email: true, role: true, status: true }
      });
      if (assignee && assignee.status === 'ACTIVE') return [assignee];
    } catch (error) {
      logger.warn(`Unable to resolve ticket assignee ${ticket.assignedToId}: ${error.message}`);
    }
  }
  try {
    const handlers = await getActiveHandlers(ticket.routedToRole, ticket.branchId);
    if (handlers.length > 0) return handlers;
    if (ticket.routedToRole !== ROLES.ADMIN_DIRECTOR) {
      return getActiveHandlers(ROLES.ADMIN_DIRECTOR, null);
    }
    return [];
  } catch (error) {
    logger.error(`Unable to resolve support handlers for ticket ${ticket.id}: ${error.message}`);
    return [];
  }
};

const resolveRequester = async (ticket) => {
  if (!ticket?.requester) {
    if (!ticket?.requesterId) return null;
    try {
      return await prisma.user.findUnique({
        where: { id: ticket.requesterId },
        select: { id: true, fullName: true, email: true, role: true }
      });
    } catch {
      return null;
    }
  }
  return ticket.requester;
};

const notifyTicketCreated = async (ticket, requester) => {
  const recipient = requester || (await resolveRequester(ticket));
  if (!recipient) return;
  const categoryLabel = CATEGORY_LABELS[ticket.category] || ticket.category;
  const routedLabel =
    ticket.routedToRole === ROLES.ADMIN_DIRECTOR
      ? 'the Admin Director'
      : ticket.routedToRole === ROLES.FINANCE
        ? 'your branch Finance Officer'
        : 'your branch Coordinator';

  // 1. Requester acknowledgement (in-app + email)
  await createInAppNotifications({
    recipients: [recipient],
    title: `Support request ${ticket.ticketNumber} received`,
    message: `We received "${ticket.subject}" (${categoryLabel}) and routed it to ${routedLabel}.`,
    ticketId: ticket.id
  });
  await sendSupportEmails({
    recipients: [recipient],
    ticket,
    headline: 'Support Request Received',
    message: `We have received your support request "${ticket.subject}" (${categoryLabel}). It has been routed to ${routedLabel}. Our team will review it and respond as soon as possible.`,
    ctaLabel: 'View Support Request',
    actorBadge: 'Support Confirmation',
    dedupeKey: `support-created-requester:${ticket.id}`
  });

  // 2. Responsible handlers (in-app + email)
  const handlers = uniqueRecipients(await getActiveHandlers(ticket.routedToRole, ticket.branchId)).filter(
    (handler) => handler.id !== recipient.id
  );
  if (handlers.length > 0) {
    await createInAppNotifications({
      recipients: handlers,
      title: `New support ticket ${ticket.ticketNumber}`,
      message: `${recipient.fullName} submitted a ${categoryLabel} request: "${ticket.subject}".`,
      ticketId: ticket.id
    });
    await sendSupportEmails({
      recipients: handlers,
      ticket,
      headline: `New Support Request ${ticket.ticketNumber}`,
      message: `${recipient.fullName} submitted a ${categoryLabel} request: "${ticket.subject}". Sign in to review the ticket and respond.`,
      ctaLabel: 'Open Support Queue',
      actorBadge: ticket.isEscalated ? 'Escalated to Admin Director' : 'New Support Request',
      dedupeKey: `support-created-handlers:${ticket.id}`
    });
  }
};

const notifyTicketAssigned = async ({
  ticket,
  assignee,
  actor,
  previousAssignee = null,
  requester = null,
  isReassign = false,
  reason = ''
}) => {
  if (!assignee) return;
  const actionWord = isReassign ? 'reassigned' : 'assigned';
  const actorName = actor?.fullName || 'Support team';
  const reasonSuffix = reason ? ` Reason: ${reason}` : '';

  if (assignee.id !== actor?.id) {
    await createInAppNotifications({
      recipients: [assignee],
      title: isReassign
        ? `Support ticket ${ticket.ticketNumber} reassigned to you`
        : `Support ticket ${ticket.ticketNumber} assigned to you`,
      message: `"${ticket.subject}" was ${actionWord} to you by ${actorName}.${reasonSuffix}`,
      ticketId: ticket.id
    });
    await sendSupportEmails({
      recipients: [assignee],
      ticket,
      headline: isReassign
        ? `Support Ticket ${ticket.ticketNumber} Reassigned to You`
        : `Support Ticket ${ticket.ticketNumber} Assigned to You`,
      message: `"${ticket.subject}" has been ${actionWord} to you by ${actorName}.${reasonSuffix}`,
      ctaLabel: 'Open Assigned Ticket',
      actorBadge: isReassign ? 'Ticket Reassigned' : 'Ticket Assigned'
    });
  }

  if (previousAssignee && previousAssignee.id !== assignee.id && previousAssignee.id !== actor?.id) {
    await createInAppNotifications({
      recipients: [previousAssignee],
      title: `Support ticket ${ticket.ticketNumber} reassigned`,
      message: `"${ticket.subject}" was reassigned from you to ${assignee.fullName} by ${actorName}.${reasonSuffix}`,
      ticketId: ticket.id
    });
  }

  if (requester && requester.id !== assignee.id && requester.id !== actor?.id) {
    await createInAppNotifications({
      recipients: [requester],
      title: `Support request ${ticket.ticketNumber} updated`,
      message: `Your request "${ticket.subject}" has been ${actionWord} to ${assignee.fullName}.`,
      ticketId: ticket.id
    });
  }
};

const notifyReply = async ({ ticket, message, author, authorIsRequester, requester = null }) => {
  const preview = previewText(message.body);
  const snippet = preview ? `: "${preview}"` : ' with new attachments';

  if (authorIsRequester) {
    const handlers = uniqueRecipients(await resolveTicketHandlers(ticket)).filter(
      (handler) => handler.id !== author.id
    );
    if (handlers.length > 0) {
      await createInAppNotifications({
        recipients: handlers,
        title: `New reply on ${ticket.ticketNumber}`,
        message: `${author.fullName} replied to "${ticket.subject}"${snippet}`,
        ticketId: ticket.id
      });
      await sendSupportEmails({
        recipients: handlers,
        ticket,
        headline: `New Reply on Support Ticket ${ticket.ticketNumber}`,
        message: `${author.fullName} replied to "${ticket.subject}"${snippet}`,
        ctaLabel: 'View Conversation',
        actorBadge: 'New Customer Reply',
        dedupeKey: `support-reply-handlers:${message.id}`
      });
    }
    return;
  }

  const ticketRequester = requester || (await resolveRequester(ticket));
  if (ticketRequester && ticketRequester.id !== author.id) {
    await createInAppNotifications({
      recipients: [ticketRequester],
      title: `Support team replied to ${ticket.ticketNumber}`,
      message: `${author.fullName} replied to "${ticket.subject}"${snippet}`,
      ticketId: ticket.id
    });
    await sendSupportEmails({
      recipients: [ticketRequester],
      ticket,
      headline: `Support Team Replied to ${ticket.ticketNumber}`,
      message: `${author.fullName} replied to your support request "${ticket.subject}"${snippet}`,
      ctaLabel: 'Read Reply',
      actorBadge: 'Support Reply',
      dedupeKey: `support-reply-requester:${message.id}`
    });
  }

  if (ticket.assignedToId && ticket.assignedToId !== author.id && ticket.assignedToId !== ticketRequester?.id) {
    await createInAppNotifications({
      recipients: [{ id: ticket.assignedToId, role: ROLES.ADMIN_DIRECTOR }],
      title: `Support team activity on ${ticket.ticketNumber}`,
      message: `${author.fullName} replied to "${ticket.subject}"${snippet}`,
      ticketId: ticket.id
    });
  }
};

const notifyInternalNote = async ({ ticket, note, author }) => {
  if (!ticket.assignedToId || ticket.assignedToId === author.id) return;
  try {
    const assignee = await prisma.user.findUnique({
      where: { id: ticket.assignedToId },
      select: { id: true, role: true, status: true }
    });
    if (!assignee || assignee.status !== 'ACTIVE') return;
    await createInAppNotifications({
      recipients: [assignee],
      title: `New internal note on ${ticket.ticketNumber}`,
      message: `${author.fullName} added an internal note to "${ticket.subject}".`,
      ticketId: ticket.id
    });
  } catch (error) {
    logger.error(`Internal note notification failed: ${error.message}`);
  }
};

const notifyStatusChanged = async ({ ticket, fromStatus, toStatus, actor, reason = '', requester = null }) => {
  const recipient = requester || (await resolveRequester(ticket));
  const statusLabel = STATUS_LABELS[toStatus] || toStatus;
  const reasonText = reason ? ` Reason: ${reason}` : '';

  if (recipient && recipient.id !== actor?.id) {
    await createInAppNotifications({
      recipients: [recipient],
      title: `Support request ${ticket.ticketNumber}: ${statusLabel}`,
      message: `Your request "${ticket.subject}" moved from ${STATUS_LABELS[fromStatus] || fromStatus} to ${statusLabel}.${reasonText}`,
      ticketId: ticket.id
    });

    if (['WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'].includes(toStatus)) {
      const headlines = {
        WAITING_FOR_CUSTOMER: `Action Needed on Support Ticket ${ticket.ticketNumber}`,
        RESOLVED: `Support Request ${ticket.ticketNumber} Resolved`,
        CLOSED: `Support Request ${ticket.ticketNumber} Closed`
      };
      const messages = {
        WAITING_FOR_CUSTOMER: `Your support request "${ticket.subject}" is waiting for your response.${reasonText}`,
        RESOLVED: `Your support request "${ticket.subject}" has been resolved.${reasonText} If the issue is not fully resolved, you can reopen it within 7 days.`,
        CLOSED: `Your support request "${ticket.subject}" has been closed.${reasonText}`
      };
      await sendSupportEmails({
        recipients: [recipient],
        ticket: { ...ticket, status: toStatus },
        headline: headlines[toStatus],
        message: messages[toStatus],
        ctaLabel: 'View Support Request',
        actorBadge: toStatus === 'RESOLVED' ? 'Resolved' : 'Support Update'
      });
    }
  }

  if (ticket.assignedToId && ticket.assignedToId !== actor?.id) {
    try {
      const assignee = await prisma.user.findUnique({
        where: { id: ticket.assignedToId },
        select: { id: true, role: true, status: true }
      });
      if (assignee && assignee.status === 'ACTIVE') {
        await createInAppNotifications({
          recipients: [assignee],
          title: `Support ticket ${ticket.ticketNumber}: ${statusLabel}`,
          message: `${actor?.fullName || 'Support team'} changed "${ticket.subject}" from ${STATUS_LABELS[fromStatus] || fromStatus} to ${statusLabel}.${reasonText}`,
          ticketId: ticket.id
        });
      }
    } catch (error) {
      logger.error(`Status notification to assignee failed: ${error.message}`);
    }
  }
};

const notifyTicketReopened = async ({ ticket, actor, reason = '', requester = null }) => {
  const reasonText = reason ? ` Reason: ${reason}` : '';
  const ticketRequester = requester || (await resolveRequester(ticket));

  if (ticketRequester) {
    const title = `Support request ${ticket.ticketNumber} reopened`;
    const message = `"${ticket.subject}" has been reopened by ${actor.fullName}.${reasonText}`;
    await createInAppNotifications({
      recipients: [ticketRequester],
      title,
      message,
      ticketId: ticket.id
    });
    if (actor.id !== ticketRequester.id) {
      await sendSupportEmails({
        recipients: [ticketRequester],
        ticket: { ...ticket, status: 'OPEN' },
        headline: `Support Request ${ticket.ticketNumber} Reopened`,
        message: `Your support request "${ticket.subject}" has been reopened.${reasonText}`,
        ctaLabel: 'View Support Request',
        actorBadge: 'Ticket Reopened'
      });
    }
  }

  const handlers = uniqueRecipients(await resolveTicketHandlers(ticket)).filter(
    (handler) => handler.id !== actor.id && handler.id !== ticketRequester?.id
  );
  if (handlers.length > 0) {
    await createInAppNotifications({
      recipients: handlers,
      title: `Support ticket ${ticket.ticketNumber} reopened`,
      message: `${actor.fullName} reopened "${ticket.subject}".${reasonText}`,
      ticketId: ticket.id
    });
    await sendSupportEmails({
      recipients: handlers,
      ticket: { ...ticket, status: 'OPEN' },
      headline: `Support Ticket ${ticket.ticketNumber} Reopened`,
      message: `${actor.fullName} reopened "${ticket.subject}".${reasonText}`,
      ctaLabel: 'Open Support Ticket',
      actorBadge: 'Ticket Reopened'
    });
  }
};

module.exports = {
  SUPPORT_NOTIFICATION_TYPE,
  linkFor,
  createInAppNotifications,
  sendSupportEmails,
  resolveTicketHandlers,
  notifyTicketCreated,
  notifyTicketAssigned,
  notifyReply,
  notifyInternalNote,
  notifyStatusChanged,
  notifyTicketReopened
};

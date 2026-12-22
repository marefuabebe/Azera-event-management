const config = require('../config/env');

const BRAND_COLOR = '#F20047';
const BG_COLOR = '#FFFFFF';
const CARD_COLOR = '#FFFFFF';
const BORDER_COLOR = 'rgba(15, 23, 42, 0.12)';
const TEXT_DARK = '#0F172A';
const TEXT_MUTED = 'rgba(15, 23, 42, 0.72)';
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[character]);
const isDevelopmentOrTest = () =>
  ['development', 'test'].includes(String(process.env.NODE_ENV || config.nodeEnv).toLowerCase());
const resolveContractReference = (contract = {}, booking = {}) =>
  contract.contractCode ||
  `CTR-${booking.reference || String(contract.id || 'UNKNOWN').slice(0, 8)}-v${contract.version || 1}`;

/**
 * Universal Responsive Email Layout
 */
const layout = ({
  preheader = '',
  title = '',
  actorBadge = '',
  details = null,
  bodyHtml = '',
  ctaLabel = '',
  ctaUrl = '',
  noticeText = ''
}) => {
  const frontendUrl = (config.frontendUrl || 'http://localhost:5173').replace(/\/$/, '');
  const resolvedCtaUrl = ctaUrl
    ? (ctaUrl.startsWith('http') ? ctaUrl : `${frontendUrl}${ctaUrl.startsWith('/') ? '' : '/'}${ctaUrl}`)
    : '';

  const button = resolvedCtaUrl
    ? `
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 28px auto 8px;">
        <tr>
          <td align="center" style="border: 1px solid ${BRAND_COLOR}; border-radius: 8px;">
            <a href="${resolvedCtaUrl}" target="_blank" style="display: inline-block; padding: 13px 28px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; font-weight: 700; color: ${TEXT_DARK}; text-decoration: none; border-radius: 8px; letter-spacing: 0.2px;">
              ${ctaLabel}
            </a>
          </td>
        </tr>
      </table>`
    : '';

  const detailsTable = details && Object.keys(details).length > 0
    ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin: 20px 0; background-color: ${BG_COLOR}; border: 1px solid ${BORDER_COLOR}; border-radius: 12px; overflow: hidden;">
        ${Object.entries(details).map(([key, val], idx, arr) => `
          <tr>
            <td style="padding: 10px 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 12px; font-weight: 700; text-transform: uppercase; color: ${TEXT_MUTED}; width: 38%; ${idx < arr.length - 1 ? `border-bottom: 1px solid ${BORDER_COLOR};` : ''}">
              ${key}
            </td>
            <td style="padding: 10px 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 13px; font-weight: 600; color: ${TEXT_DARK}; ${idx < arr.length - 1 ? `border-bottom: 1px solid ${BORDER_COLOR};` : ''}">
              ${val}
            </td>
          </tr>
        `).join('')}
      </table>`
    : '';

  const badgeHtml = actorBadge
    ? `
      <div style="margin-bottom: 14px;">
        <span style="display: inline-block; padding: 4px 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; border-radius: 999px; background-color: ${BG_COLOR}; color: ${TEXT_DARK}; border: 1px solid ${BRAND_COLOR};">
          ${actorBadge}
        </span>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${title}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .email-page-padding { padding: 18px 10px !important; }
      .email-header-padding { padding: 20px !important; }
      .email-content-padding { padding: 24px 20px 20px !important; }
      .email-footer-padding { padding: 18px 20px 22px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: ${BG_COLOR}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <span style="display: none; visibility: hidden; opacity: 0; height: 0; width: 0; max-height: 0; overflow: hidden; mso-hide: all;">
    ${preheader}
  </span>
  <table class="email-page-padding" role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: ${BG_COLOR}; padding: 28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; width: 100%; background-color: ${CARD_COLOR}; border-radius: 16px; overflow: hidden; border: 1px solid ${BORDER_COLOR};">
          <!-- Header Bar -->
          <tr>
            <td class="email-header-padding" style="background-color: ${BG_COLOR}; padding: 22px 32px; text-align: left; border-top: 4px solid ${BRAND_COLOR}; border-bottom: 1px solid ${BORDER_COLOR};">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td>
                    <p style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 20px; font-weight: 800; letter-spacing: 1px; color: ${TEXT_DARK};">
                      AZRA
                    </p>
                    <p style="margin: 3px 0 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 10px; font-weight: 600; letter-spacing: 0.5px; color: ${TEXT_DARK}; text-transform: uppercase;">
                      Bespoke Events &amp; Celebrations
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td class="email-content-padding" style="padding: 30px 32px 24px; color: ${TEXT_DARK};">
              ${badgeHtml}
              <h1 style="margin: 0 0 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 22px; font-weight: 800; line-height: 1.35; color: ${TEXT_DARK};">
                ${title}
              </h1>

              <div style="font-size: 14px; line-height: 1.65; color: ${TEXT_DARK};">
                ${bodyHtml}
              </div>

              ${detailsTable}
              ${button}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td class="email-footer-padding" style="padding: 20px 32px 26px; background-color: ${BG_COLOR}; border-top: 1px solid ${BORDER_COLOR}; font-size: 11px; line-height: 1.6; color: ${TEXT_MUTED};">
              ${noticeText ? `<p style="margin: 0 0 8px; color: ${TEXT_MUTED};">${noticeText}</p>` : ''}
              <p style="margin: 0;">
                This is an official transactional notification from <strong>AZRA</strong>.<br />
                Addis Ababa, Ethiopia &middot; Confidential &amp; Protected Communication.<br />
                &copy; ${new Date().getFullYear()} AZRA. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

// =========================================================================
// 1. CUSTOMER ACCOUNT NOTIFICATIONS
// =========================================================================

const welcomeEmail = ({ fullName }) => ({
  subject: 'Welcome to AZRA — Your Event Journey Begins',
  html: layout({
    preheader: 'Your customer account is ready. Plan your dream celebration with AZRA.',
    title: 'Welcome to AZRA',
    actorBadge: 'Customer Account',
    ctaLabel: 'Access Customer Portal',
    ctaUrl: '/portal/dashboard',
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${fullName || 'Valued Guest'},</p>
      <p style="margin: 0 0 12px;">Welcome to AZRA. Your account is active, giving you complete access to explore bespoke packages, request consultations, sign contracts, and track your celebration milestones in real time.</p>
      <p style="margin: 0;">Our executive coordinators look forward to creating an unforgettable celebration tailored to your vision.</p>
    `
  }),
  text: `Dear ${fullName || 'Valued Guest'},\n\nWelcome to AZRA. Your customer account is active.\nLog in to your portal: ${config.frontendUrl}/portal/dashboard`
});

const verificationEmail = ({ fullName, verifyUrl }) => ({
  subject: 'Verify Your AZRA Email Address',
  html: layout({
    preheader: 'Confirm your email to unlock bookings, proposals, and contracts.',
    title: 'Confirm Your Email Address',
    actorBadge: 'Account Verification',
    ctaLabel: 'Verify Email Address',
    ctaUrl: verifyUrl,
    noticeText: 'This secure link is valid for 24 hours and can only be used once.',
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${fullName || 'Valued Guest'},</p>
      <p style="margin: 0 0 12px;">Thank you for registering with AZRA. To maintain reliable booking records and protect your event specifications, please confirm your email address below.</p>
      <p style="margin: 0;">Once verified, any saved booking selections will be restored automatically.</p>
    `
  }),
  text: `Dear ${fullName || 'Valued Guest'},\n\nPlease verify your AZRA email address:\n${verifyUrl}\n\nThis link expires in 24 hours.`
});

const verificationReminderEmail = ({ fullName, verifyUrl }) => ({
  subject: 'Reminder: Complete Your AZRA Email Verification',
  html: layout({
    preheader: 'Complete verification to submit and finalize your event booking.',
    title: 'Action Needed: Verify Your Email',
    actorBadge: 'Verification Reminder',
    ctaLabel: 'Complete Verification',
    ctaUrl: verifyUrl,
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${fullName || 'Valued Guest'},</p>
      <p style="margin: 0 0 12px;">We noticed you have a pending event reservation waiting. Please verify your email to allow your assigned coordinator to prepare your bespoke service proposal and secure your preferred date.</p>
    `
  }),
  text: `Dear ${fullName || 'Valued Guest'},\n\nPlease complete your email verification to unlock your booking:\n${verifyUrl}`
});

const passwordResetEmail = ({ fullName, resetUrl }) => ({
  subject: 'Password Reset Request — AZRA Security',
  html: layout({
    preheader: 'Reset your AZRA account password.',
    title: 'Password Reset Request',
    actorBadge: 'Security Alert',
    ctaLabel: 'Reset Password',
    ctaUrl: resetUrl,
    noticeText: 'If you did not request this password reset, please contact security immediately.',
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${fullName || 'AZRA account holder'},</p>
      <p style="margin: 0 0 12px;">We received a request to reset your password. Click the button below to choose a new password. This single-use link will expire in 20 minutes.</p>
    `
  }),
  text: `Hello ${fullName || 'AZRA account holder'},\n\nReset your password at: ${resetUrl}\n\nThis single-use link expires in 20 minutes.`
});

const recoveryEmailVerificationEmail = ({ fullName, verifyUrl }) => ({
  subject: 'Verify Your AZRA Recovery Email',
  html: layout({
    preheader: 'Verify this address before it can receive account recovery links.',
    title: 'Verify Your Recovery Email',
    actorBadge: 'Account Security',
    ctaLabel: 'Verify Recovery Email',
    ctaUrl: verifyUrl,
    noticeText: 'If you did not expect this message, contact your company administrator.',
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${fullName || 'AZRA account holder'},</p>
      <p style="margin: 0 0 12px;">Your company administrator requested this address as your account recovery email. Verify it to allow password reset links to be sent here. This link expires in 24 hours.</p>
    `
  }),
  text: `Hello ${fullName || 'AZRA account holder'},\n\nVerify your recovery email at: ${verifyUrl}\n\nThis link expires in 24 hours.`
});

const passwordChangedEmail = ({ fullName, accountUrl = '/portal/profile' }) => ({
  subject: 'Password Changed Successfully — AZRA',
  html: layout({
    preheader: 'Your AZRA password was recently updated.',
    title: 'Password Changed Confirmation',
    actorBadge: 'Security Confirmation',
    ctaLabel: 'Review Account Security',
    ctaUrl: accountUrl,
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${fullName || 'Valued Guest'},</p>
      <p style="margin: 0 0 12px;">Your AZRA account password was successfully updated. If you made this change, no further action is required.</p>
      <p style="margin: 0; color: ${BRAND_COLOR}; font-weight: bold;">If you did not make this change, please contact our support team immediately.</p>
    `
  }),
  text: `Dear ${fullName || 'Valued Guest'},\n\nYour AZRA password was successfully changed. If this wasn't you, contact us immediately.`
});

const accountSecurityAlertEmail = ({ fullName, alertType, ipAddress, userAgent }) => ({
  subject: 'Security Alert: Important Notice About Your AZRA Account',
  html: layout({
    preheader: 'Security event detected on your account.',
    title: 'Account Security Alert',
    actorBadge: 'Security Notice',
    ctaLabel: 'Review Account Activity',
    ctaUrl: '/portal/profile',
    details: {
      'Alert Type': alertType || 'Unrecognized Login Activity',
      'IP Address': ipAddress || 'Undisclosed',
      'Device / Browser': userAgent || 'Web Browser',
      'Time': new Date().toUTCString()
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${fullName || 'Valued Guest'},</p>
      <p style="margin: 0 0 12px;">Our security system detected notable activity on your account. If this was you, you can safely disregard this notice.</p>
    `
  }),
  text: `Security Alert for ${fullName}: ${alertType} detected at ${new Date().toISOString()}. Review your account if this was not you.`
});

const employeeBranchAssignmentEmail = ({
  fullName,
  previousBranchName,
  newBranchName,
  reason,
  changedBy
}) => {
  const safeName = escapeHtml(fullName || 'Employee');
  const safePreviousBranch = escapeHtml(previousBranchName || 'Unassigned');
  const safeNewBranch = escapeHtml(newBranchName || 'Unknown branch');
  const safeReason = escapeHtml(reason || 'Branch assignment');
  const safeChangedBy = escapeHtml(changedBy || 'Admin Director');

  return {
    subject: 'Your AZRA Branch Assignment Changed',
    html: layout({
      preheader: `Your branch assignment is now ${escapeHtml(newBranchName || 'updated')}.`,
      title: 'Branch Assignment Updated',
      actorBadge: 'Employee Account',
      ctaLabel: 'Open Notifications',
      ctaUrl: '/company/notifications',
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${safeName},</p>
        <p style="margin: 0 0 12px;">An administrator updated your branch assignment.</p>
        <p style="margin: 0 0 8px;"><strong>Previous branch:</strong> ${safePreviousBranch}</p>
        <p style="margin: 0 0 8px;"><strong>New branch:</strong> ${safeNewBranch}</p>
        <p style="margin: 0 0 8px;"><strong>Reason:</strong> ${safeReason}</p>
        <p style="margin: 0;"><strong>Updated by:</strong> ${safeChangedBy}</p>
      `
    }),
    text: `Hello ${fullName || 'Employee'},\n\nYour branch assignment changed from ${previousBranchName || 'Unassigned'} to ${newBranchName || 'Unknown branch'}.\nReason: ${reason || 'Branch assignment'}\nUpdated by: ${changedBy || 'Admin Director'}.`
  };
};

// =========================================================================
// 2. BOOKING NOTIFICATIONS
// =========================================================================

const newBookingRequestCoordinatorEmail = ({ coordinatorName, customerName, booking }) => {
  const isUrgentFuneral = Boolean(booking.isUrgent || String(booking.eventType || '').toUpperCase() === 'FUNERAL_SUPPORT');
  return {
    subject: `${booking.isUrgent ? '[URGENT FUNERAL SUPPORT] ' : ''}New Booking Request: ${booking.reference} — ${booking.title}`,
    html: layout({
      preheader: booking.isUrgent
        ? `URGENT Funeral Support inquiry from ${customerName} requires prompt availability verification.`
        : `New event request from ${customerName} ready for review.`,
      title: booking.isUrgent ? 'URGENT: Funeral Support Request Assigned' : 'New Booking Request Assigned',
      actorBadge: booking.isUrgent ? 'URGENT Coordinator Review Required' : 'Coordinator Action Required',
      ctaLabel: 'Review Booking in Portal',
      ctaUrl: `/company/bookings?reference=${booking.reference}`,
      details: {
        'Booking Reference': booking.reference,
        'Event Title': booking.title,
        'Category': booking.eventType,
        'Priority': booking.isUrgent ? 'URGENT (< 7 Days Notice)' : 'Standard',
        'Customer': customerName,
        'Preferred Date': new Date(booking.preferredDate).toLocaleDateString('en-US', { timeZone: 'Africa/Addis_Ababa', dateStyle: 'full' }),
        'Expected Guests': `${booking.guestCount} Guests`,
        'Venue / Location': `${booking.locationName} (${booking.city || 'Addis Ababa'})`,
        'Package / Budget': booking.package?.name || (booking.budgetEstimate ? `ETB ${Number(booking.budgetEstimate).toLocaleString()}` : 'Custom Proposal')
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Coordinator'},</p>
        ${
          isUrgentFuneral && booking.isUrgent
            ? '<p style="margin: 0 0 12px; padding: 10px 12px; background-color: #FFFFFF; border: 1px solid rgba(15, 23, 42, 0.12); color: #0F172A;"><strong style="color: #F20047;">URGENT FUNERAL SUPPORT:</strong> This request is within 7 days of the event. Promptly verify team, vendor, and equipment availability and review capability before issuing a proposal or confirming. Urgent requests are never auto-confirmed.</p>'
            : `<p style="margin: 0 0 12px;">A new event booking request has been submitted by <strong>${customerName}</strong>. Please review preferred date availability, verify package inclusions, and initiate service proposal preparations.</p>`
        }
      `
    }),
    text: `${booking.isUrgent ? '[URGENT FUNERAL SUPPORT] ' : ''}New Booking Request ${booking.reference} by ${customerName}. Log in to review: ${config.frontendUrl}/company/bookings?reference=${booking.reference}`
  };
};

const bookingRequestReceivedCustomerEmail = ({ customerName, booking }) => ({
  subject: `Booking Request Received: ${booking.reference}`,
  html: layout({
    preheader: `Your event request for ${booking.title} has been safely received.`,
    title: 'We Have Received Your Booking Request',
    actorBadge: 'Customer Confirmation',
    ctaLabel: 'View My Booking Status',
    ctaUrl: '/portal/bookings',
    details: {
      'Booking Reference': booking.reference,
      'Event': booking.title,
      'Preferred Date': new Date(booking.preferredDate).toLocaleDateString('en-US', { dateStyle: 'full' }),
      'Expected Guests': `${booking.guestCount} Guests`,
      'Venue': `${booking.locationName} (${booking.city || 'Addis Ababa'})`,
      'Current Status': 'Under Review (Preferred Date Not Yet Confirmed)'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Thank you for choosing AZRA. Your booking request has been logged. Our Senior Event Directors will review your requested services and contact you to arrange a consultation or deliver your itemized service proposal.</p>
      <p style="margin: 0; font-size: 13px; color: ${TEXT_MUTED};"><em>Note: Preferred dates are confirmed once formal proposals are accepted and the initial deposit is verified.</em></p>
    `
  }),
  text: `Dear ${customerName},\n\nYour booking request (${booking.reference}) for ${booking.title} is received and under review.`
});

const bookingUnderReviewEmail = ({ customerName, booking, coordinatorName }) => ({
  subject: `Your Booking is Under Active Review — ${booking.reference}`,
  html: layout({
    preheader: `Your Event Director ${coordinatorName || ''} is preparing your event plan.`,
    title: 'Your Event Plan is Under Active Review',
    actorBadge: 'Coordinator Update',
    ctaLabel: 'Check Event Details',
    ctaUrl: '/portal/bookings',
    details: {
      'Booking Ref': booking.reference,
      'Assigned Director': coordinatorName || 'Senior Event Producer',
      'Event Title': booking.title,
      'Preferred Date': new Date(booking.preferredDate).toLocaleDateString('en-US', { dateStyle: 'medium' })
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Your event coordinator <strong>${coordinatorName || 'our team'}</strong> is actively reviewing vendor availability and styling designs for <strong>${booking.title}</strong>.</p>
      <p style="margin: 0;">You will receive your custom proposal shortly.</p>
    `
  }),
  text: `Dear ${customerName},\n\nYour event ${booking.reference} is now under active review by ${coordinatorName || 'our team'}.`
});

const additionalInfoRequiredEmail = ({ customerName, booking, requirements, coordinatorName }) => ({
  subject: `Action Required: Additional Details Needed for ${booking.reference}`,
  html: layout({
    preheader: 'Please provide additional event specifications to finalize your service proposal.',
    title: 'Additional Information Required',
    actorBadge: 'Action Required',
    ctaLabel: 'Submit Additional Details',
    ctaUrl: '/portal/bookings',
    details: {
      'Booking Reference': booking.reference,
      'Event': booking.title,
      'Coordinator': coordinatorName || 'Event Coordinator'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">To ensure your service proposal is accurate and completely tailored to your expectations, our coordinator needs the following clarification:</p>
      <div style="background-color: ${BG_COLOR}; border: 1px solid ${BORDER_COLOR}; padding: 14px 18px; margin: 16px 0; border-radius: 8px; font-size: 13.5px; color: ${TEXT_DARK};">
        ${requirements || 'Please provide updated guest breakdown and specific dietary requirements.'}
      </div>
      <p style="margin: 0;">You can respond directly through your customer portal or reply to this message.</p>
    `
  }),
  text: `Dear ${customerName},\n\nAdditional details required for ${booking.reference}:\n${requirements}\n\nPlease submit updates at: ${config.frontendUrl}/portal/bookings`
});

const customerInfoSubmittedEmail = ({ coordinatorName, customerName, booking, notes }) => ({
  subject: `Customer Information Submitted: ${booking.reference} (${customerName})`,
  html: layout({
    preheader: `Customer ${customerName} has submitted additional event details.`,
    title: 'Customer Details Updated',
    actorBadge: 'Coordinator Notification',
    ctaLabel: 'View Updated Booking',
    ctaUrl: `/company/bookings/${booking.id}`,
    details: {
      'Booking Reference': booking.reference,
      'Customer': customerName,
      'Event': booking.title
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Coordinator'},</p>
      <p style="margin: 0 0 12px;"><strong>${customerName}</strong> has submitted the requested information for booking <strong>${booking.reference}</strong>:</p>
      <div style="background-color: ${BG_COLOR}; border: 1px solid ${BORDER_COLOR}; padding: 14px; border-radius: 10px; font-size: 13px; color: ${TEXT_DARK};">
        ${notes || 'Updated details logged in portal.'}
      </div>
    `
  }),
  text: `Customer ${customerName} updated details for ${booking.reference}: ${notes}`
});

const bookingApprovedEmail = ({ customerName, booking }) => ({
  subject: `Booking Approved: ${booking.reference} — Date Secured`,
  html: layout({
    preheader: `Congratulations! Your event ${booking.title} has been approved.`,
    title: 'Booking Approved & Date Reserved',
    actorBadge: 'Booking Milestone',
    ctaLabel: 'Proceed to Service Proposal & Contract',
    ctaUrl: '/portal/quotations',
    details: {
      'Booking Reference': booking.reference,
      'Event Title': booking.title,
      'Confirmed Date': new Date(booking.preferredDate).toLocaleDateString('en-US', { dateStyle: 'full' }),
      'Venue': booking.locationName
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">We are pleased to inform you that your booking for <strong>${booking.title}</strong> has been officially approved! The requested date has been reserved on our master event calendar.</p>
      <p style="margin: 0;">Please review your formal service proposal and contract to complete the reservation.</p>
    `
  }),
  text: `Dear ${customerName},\n\nYour booking ${booking.reference} (${booking.title}) has been approved! Log in to view your service proposal: ${config.frontendUrl}/portal/quotations`
});

const bookingRejectedEmail = ({ customerName, booking, reason }) => ({
  subject: `Update Concerning Booking Request: ${booking.reference}`,
  html: layout({
    preheader: 'An update regarding your recent booking request.',
    title: 'Booking Request Status',
    actorBadge: 'Booking Notice',
    ctaLabel: 'Explore Alternate Dates',
    ctaUrl: '/portal/bookings',
    details: {
      'Booking Ref': booking.reference,
      'Event': booking.title,
      'Requested Date': new Date(booking.preferredDate).toLocaleDateString('en-US', { dateStyle: 'medium' })
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Thank you for considering AZRA. Due to resource capacity and date availability, we are unable to accept your request for the specified date.</p>
      <div style="background-color: ${BG_COLOR}; border: 1px solid ${BORDER_COLOR}; padding: 12px 16px; border-radius: 8px; font-size: 13px; color: ${TEXT_DARK}; margin-bottom: 14px;">
        <strong>Reason / Note:</strong> ${reason || 'Date fully committed for full-service production.'}
      </div>
      <p style="margin: 0;">Our directors would love to host your event on an adjacent date. Please contact your coordinator to reschedule.</p>
    `
  }),
  text: `Dear ${customerName},\n\nUpdate regarding ${booking.reference}: ${reason || 'Date unavailable'}. Contact us to explore alternate dates.`
});

const bookingCancelledEmail = ({ recipientName, booking, cancelledBy, reason, isCoordinator = false }) => ({
  subject: `Booking Cancelled: ${booking.reference} (${booking.title})`,
  html: layout({
    preheader: `Booking ${booking.reference} has been cancelled by ${cancelledBy}.`,
    title: 'Booking Cancellation Notice',
    actorBadge: isCoordinator ? 'Coordinator Alert' : 'Customer Confirmation',
    ctaLabel: isCoordinator ? 'Open Company Portal' : 'View My Bookings',
    ctaUrl: isCoordinator ? `/company/bookings/${booking.id}` : '/portal/bookings',
    details: {
      'Booking Reference': booking.reference,
      'Event': booking.title,
      'Cancelled By': cancelledBy || 'Client',
      'Reason': reason || 'Not specified'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
      <p style="margin: 0 0 12px;">Booking <strong>${booking.reference}</strong> (${booking.title}) has been marked as cancelled in the system.</p>
      <p style="margin: 0;">Any tentative resource locks and coordinator schedules have been released.</p>
    `
  }),
  text: `Booking ${booking.reference} has been cancelled by ${cancelledBy}. Reason: ${reason || 'N/A'}`
});

const bookingRescheduledEmail = ({ customerName, booking, oldDate, newDate }) => ({
  subject: `Booking Rescheduled: ${booking.reference} — New Date Confirmed`,
  html: layout({
    preheader: `Your event date has been updated to ${new Date(newDate).toLocaleDateString('en-US', { dateStyle: 'medium' })}.`,
    title: 'Event Date Rescheduled',
    actorBadge: 'Schedule Update',
    ctaLabel: 'Review Updated Schedule',
    ctaUrl: '/portal/bookings',
    details: {
      'Booking Reference': booking.reference,
      'Event': booking.title,
      'Previous Date': new Date(oldDate).toLocaleDateString('en-US', { dateStyle: 'medium' }),
      'New Confirmed Date': new Date(newDate).toLocaleDateString('en-US', { dateStyle: 'full' })
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Your event <strong>${booking.title}</strong> has been successfully rescheduled on our master calendar.</p>
    `
  }),
  text: `Dear ${customerName},\n\nYour event ${booking.reference} has been rescheduled to ${new Date(newDate).toLocaleDateString()}.`
});

const bookingExpiredEmail = ({ recipientName, booking, reason, isCoordinator = false }) => {
  const eventDateText = booking?.preferredDate
    ? new Date(booking.preferredDate).toLocaleDateString('en-US', {
        timeZone: 'Africa/Addis_Ababa',
        dateStyle: 'medium'
      })
    : 'N/A';

  return {
    subject: `Booking Request Expired: ${booking.reference} (${booking.title})`,
    html: layout({
      preheader: `Booking request ${booking.reference} has expired because the requested event date (${eventDateText}) passed without confirmation.`,
      title: isCoordinator ? 'Unconfirmed Booking Request Expired' : 'Your Event Request Has Expired',
      actorBadge: isCoordinator ? 'Automated Lifecycle Notice' : 'Request Expired',
      ctaLabel: isCoordinator ? 'Review Expired Booking' : 'Submit New Booking Request',
      ctaUrl: isCoordinator ? `/company/bookings?bookingId=${booking.id}` : '/portal/bookings',
      details: {
        'Booking Reference': booking.reference,
        'Event': booking.title,
        'Requested Event Date': `${eventDateText} (EAT)`,
        'Status': 'EXPIRED',
        'Reason': reason || 'The requested event date passed without consultation completion and booking confirmation.'
      },
      bodyHtml: isCoordinator
        ? `
          <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
          <p style="margin: 0 0 12px;">Booking request <strong>${booking.reference}</strong> (${booking.title}) was automatically marked as <strong>EXPIRED</strong> because the requested event date (${eventDateText}) passed without booking confirmation.</p>
          <p style="margin: 0;">Any open consultations and tentative holds have been closed, and the customer has been notified by email.</p>
        `
        : `
          <p style="margin: 0 0 12px;">Dear ${recipientName},</p>
          <p style="margin: 0 0 12px;">Your booking request <strong>${booking.reference}</strong> (${booking.title}) for <strong>${eventDateText}</strong> has expired because the requested event date passed without completing the consultation and confirmation steps.</p>
          <p style="margin: 0;">No contract or payment obligation was activated. If you would still like to celebrate your event on a future date, please submit a new request or contact our coordination team.</p>
        `
    }),
    text: isCoordinator
      ? `Hello ${recipientName},\n\nBooking request ${booking.reference} (${booking.title}) for ${eventDateText} has expired and any open consultations/holds were closed.\nReason: ${reason || 'Requested event date passed without confirmation.'}`
      : `Dear ${recipientName},\n\nYour booking request ${booking.reference} (${booking.title}) for ${eventDateText} has expired because the requested event date passed without consultation completion and confirmation.\n      Reason: ${reason || 'Requested event date passed without confirmation.'}\n\nIf you wish to postpone to a new future date, please submit a new booking request or contact AZRA Event Coordination.`
  };
};

// =========================================================================
// 3. CONSULTATION NOTIFICATIONS
// =========================================================================

const formatConsultationDateEAT = (consultation, style = 'full') => {
  const rawDate = consultation?.scheduledStartTime || consultation?.scheduledAt;
  if (!rawDate) return 'Pending Schedule';
  const d = new Date(rawDate);
  if (isNaN(d.getTime())) return 'Pending Schedule';
  if (style === 'date') {
    return d.toLocaleDateString('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      dateStyle: 'medium'
    });
  }
  return `${d.toLocaleString('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    dateStyle: style,
    timeStyle: 'short'
  })} (EAT)`;
};

const normalizeConsultationMethod = (method) => ({
  OFFICE_MEETING: 'IN_PERSON',
  VENUE_VISIT: 'IN_PERSON',
  PHONE_CALL: 'AZRA_VOICE_CALL',
  VIDEO_CALL: 'AZRA_VIDEO_CALL'
}[method] || method || 'IN_PERSON');

const consultationMethodLabel = (method) => ({
  IN_PERSON: 'In-Person Consultation',
  AZRA_VOICE_CALL: 'AZRA Voice Call',
  AZRA_VIDEO_CALL: 'AZRA Video Call',
  AZRA_CHAT: 'AZRA Chat'
}[normalizeConsultationMethod(method)] || 'Consultation');

const resolveConsultationVenueOrLink = (consultation, fallback = 'AZRA Office, Bole, Addis Ababa') => {
  const method = normalizeConsultationMethod(consultation?.method);
  if (method !== 'IN_PERSON') {
    const action = {
      AZRA_VOICE_CALL: 'Open your AZRA booking conversation to start the voice call.',
      AZRA_VIDEO_CALL: 'Open your AZRA booking conversation to start the video call.',
      AZRA_CHAT: 'Continue in your AZRA booking conversation.'
    }[method];
    return action || 'Open consultation details in your AZRA portal.';
  }

  const location = consultation?.locationOrLink || consultation?.location;
  if (typeof location === 'string' && !/^https:\/\/meet\.google\.com\//i.test(location.trim())) {
    return location;
  }
  return fallback;
};

const consultationScheduledEmail = ({ customerName, consultation, coordinatorName }) => ({
  subject: `Consultation Confirmed: ${formatConsultationDateEAT(consultation, 'date')} with AZRA`,
  html: layout({
    preheader: `Your consultation for ${consultation?.booking?.reference || 'your event'} is scheduled with Senior Coordinator ${coordinatorName}.`,
    title: 'Your Event Consultation is Scheduled',
    actorBadge: 'Consultation Appointment',
    ctaLabel: 'View Consultation in Portal',
    ctaUrl: '/portal/consultations',
    details: {
      'Booking Reference': consultation?.booking?.reference || 'N/A',
      'Date & Time': formatConsultationDateEAT(consultation, 'full'),
      'Consultation Method': consultationMethodLabel(consultation?.method),
      'Assigned Coordinator': coordinatorName || 'AZRA Event Director',
      'Location / Communication': resolveConsultationVenueOrLink(consultation)
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Your consultation has been confirmed. During this session, we will discuss your event vision, theme styling, banquet menu, and custom deliverables.</p>
    `
  }),
  text: `Dear ${customerName},\n\nConsultation confirmed (${consultation?.booking?.reference || 'N/A'}) for ${formatConsultationDateEAT(consultation, 'full')} with ${coordinatorName}.\nLocation / Communication: ${resolveConsultationVenueOrLink(consultation)}`
});

const consultationUpdatedEmail = ({ customerName, consultation, coordinatorName, changes }) => ({
  subject: `Consultation Updated: ${formatConsultationDateEAT(consultation, 'date')}`,
  html: layout({
    preheader: 'Your consultation appointment details have been updated.',
    title: 'Consultation Schedule Updated',
    actorBadge: 'Schedule Change',
    ctaLabel: 'Review Updated Appointment',
    ctaUrl: '/portal/consultations',
    details: {
      'Booking Reference': consultation?.booking?.reference || 'N/A',
      'Date & Time': formatConsultationDateEAT(consultation, 'full'),
      'Consultation Method': consultationMethodLabel(consultation?.method),
      'Location / Communication': resolveConsultationVenueOrLink(consultation),
      'Coordinator': coordinatorName || 'AZRA Coordinator',
      'Summary of Change': changes || 'Time or format updated'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Please note that your upcoming event consultation appointment has been updated.</p>
    `
  }),
  text: `Dear ${customerName},\n\nYour consultation (${consultation?.booking?.reference || 'N/A'}) has been updated (${changes || 'schedule update'}) for ${formatConsultationDateEAT(consultation, 'full')}.\nLocation / Communication: ${resolveConsultationVenueOrLink(consultation)}`
});

const consultationCancelledEmail = ({ recipientName, consultation, cancelledBy, reason, isCoordinator = false }) => ({
  subject: `Consultation Cancelled: ${formatConsultationDateEAT(consultation, 'date')}`,
  html: layout({
    preheader: `The consultation for ${consultation?.booking?.reference || 'your booking'} has been cancelled by ${cancelledBy}.`,
    title: 'Consultation Cancelled',
    actorBadge: isCoordinator ? 'Coordinator Notice' : 'Customer Confirmation',
    ctaLabel: isCoordinator ? 'Open Consultations Desk' : 'Reschedule Consultation',
    ctaUrl: isCoordinator ? '/company/consultations' : '/portal/consultations',
    details: {
      'Booking Reference': consultation?.booking?.reference || 'N/A',
      'Scheduled Time': formatConsultationDateEAT(consultation, 'medium'),
      'Cancelled By': cancelledBy || 'Client',
      'Reason': reason || 'Rescheduling requested'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
      <p style="margin: 0 0 12px;">The consultation appointment previously scheduled has been cancelled.</p>
    `
  }),
  text: `Consultation (${consultation?.booking?.reference || 'N/A'}) on ${formatConsultationDateEAT(consultation, 'medium')} cancelled by ${cancelledBy}. Reason: ${reason || 'N/A'}`
});

const consultationReminderEmail = ({ recipientName, consultation, otherPartyName, isCoordinator = false, reminderWindow = null }) => {
  const windowLabel =
    reminderWindow === '30M'
      ? 'Starting in 30 Minutes'
      : reminderWindow === '24H'
        ? 'In 24 Hours'
        : 'Upcoming';
  const subjectPrefix =
    reminderWindow === '30M'
      ? 'Reminder (In 30 Minutes): Consultation Starting Soon on '
      : reminderWindow === '24H'
        ? 'Reminder (24 Hours): Consultation Upcoming on '
        : 'Reminder: Consultation Upcoming on ';
  const venueOrLink = resolveConsultationVenueOrLink(consultation);

  return {
    subject: `${subjectPrefix}${formatConsultationDateEAT(consultation, 'date')}`,
    html: layout({
      preheader: `${windowLabel}: Event consultation appointment reminder (${consultation?.booking?.reference || 'AZRA'}).`,
      title: reminderWindow === '30M' ? 'Starting Soon: Consultation Reminder' : 'Upcoming Consultation Reminder',
      actorBadge: reminderWindow === '30M' ? '30-Minute Reminder' : reminderWindow === '24H' ? '24-Hour Reminder' : 'Appointment Reminder',
      ctaLabel: 'Open Consultation Details',
      ctaUrl: isCoordinator ? '/company/consultations' : '/portal/consultations',
      details: {
        'Booking Reference': consultation?.booking?.reference || 'N/A',
        'Reminder Window': windowLabel,
        'Date & Time': formatConsultationDateEAT(consultation, 'full'),
        'With': otherPartyName,
        'Location / Communication': venueOrLink
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
        <p style="margin: 0 0 12px;">This is a friendly reminder of your upcoming consultation session with <strong>${otherPartyName}</strong>.</p>
      `
    }),
    text: `Reminder (${windowLabel}): Consultation (${consultation?.booking?.reference || 'N/A'}) scheduled for ${formatConsultationDateEAT(consultation, 'full')} with ${otherPartyName}. Location / Communication: ${venueOrLink}`
  };
};

const newConsultationRequestEmail = ({ coordinatorName, customerName, consultation }) => ({
  subject: `New Consultation Request from ${customerName}`,
  html: layout({
    preheader: `Customer ${customerName} has requested a new consultation.`,
    title: 'New Consultation Request',
    actorBadge: 'Coordinator Action Required',
    ctaLabel: 'Review Consultation Request',
    ctaUrl: '/company/consultations',
    details: {
      'Customer': customerName,
      'Requested Slot': formatConsultationDateEAT(consultation, 'full'),
      'Preferred Method': consultationMethodLabel(consultation?.method)
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Coordinator'},</p>
      <p style="margin: 0 0 12px;">Customer <strong>${customerName}</strong> has submitted a new consultation request. Please confirm availability or suggest alternate times.</p>
    `
  }),
  text: `New consultation request from ${customerName} for ${formatConsultationDateEAT(consultation, 'full')}.`
});

// =========================================================================
// 4. QUOTATION NOTIFICATIONS
// =========================================================================

const resolveQuoteRef = (quotation, booking) =>
  quotation?.reference || `QT-${booking?.reference || 'PROPOSAL'}-v${quotation?.version || 1}`;

const formatQuoteDate = (d, fallback = '14 Days from issuance') => {
  if (!d) return fallback;
  const parsed = new Date(d);
  if (isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleDateString('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
};

const quotationCreatedAndSentEmail = ({ customerName, quotation, booking }) => {
  const quoteRef = resolveQuoteRef(quotation, booking);
  const totalNum = Number(quotation.totalAmount || 0);
  const initialNum = Number(quotation.initialPaymentRequired || totalNum * 0.5);
  const finalNum = Number(quotation.finalPaymentDue || totalNum - initialNum);
  const issueStr = formatQuoteDate(quotation.issuedAt || quotation.createdAt, 'Today');
  const expiryStr = formatQuoteDate(quotation.expiresAt);

  return {
    subject: `Official Service Proposal Ready: ${quoteRef} — ${booking.title}`,
    html: layout({
      preheader: `Your itemized service proposal (${quoteRef}) of ETB ${totalNum.toLocaleString()} is ready for review.`,
      title: 'Your Official Service Proposal',
      actorBadge: 'Service Proposal',
      ctaLabel: 'Review & Respond to Service Proposal',
      ctaUrl: `/portal/quotations`,
      details: {
        'Proposal Ref': `${quoteRef} (v${quotation.version || 1})`,
        'Event': booking.title,
        'Issue / Expiry': `${issueStr} · Valid until ${expiryStr}`,
        'Total Investment': `ETB ${totalNum.toLocaleString()}`,
        'Initial 50% Deposit': `ETB ${initialNum.toLocaleString()} (due after signing, ≥7 days pre-event)`,
        'Final 50% Balance': `ETB ${finalNum.toLocaleString()} (after event completion)`
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${customerName},</p>
        <p style="margin: 0 0 12px;">We have prepared your official Service Proposal (<strong>${quoteRef}</strong>) for <strong>${booking.title}</strong>, detailing all agreed services, inclusions, exclusions, and schedule terms.</p>
        <p style="margin: 0;">Please review it in your customer portal to <strong>Accept</strong>, <strong>Request Changes</strong>, or <strong>Decline</strong> before ${expiryStr}. Accepting a proposal starts contract preparation; booking confirmation happens once the physical contract is signed and the 50% deposit is verified.</p>
      `
    }),
    text: `Dear ${customerName},\n\nYour Service Proposal ${quoteRef} for ${booking.title} is ready.\nTotal: ETB ${totalNum.toLocaleString()} (50% Initial: ETB ${initialNum.toLocaleString()}).\nValid until: ${expiryStr}.\nReview: ${config.frontendUrl}/portal/quotations`
  };
};

const quotationUpdatedEmail = ({ customerName, quotation, booking }) => {
  const quoteRef = resolveQuoteRef(quotation, booking);
  const totalNum = Number(quotation.totalAmount || 0);
  const expiryStr = formatQuoteDate(quotation.expiresAt);
  return {
    subject: `Revised Service Proposal Issued: ${quoteRef}`,
    html: layout({
      preheader: `Your revised Service Proposal (${quoteRef}) for ${booking.title} has been updated.`,
      title: 'Your Service Proposal Has Been Revised',
      actorBadge: `Version ${quotation.version || 1}`,
      ctaLabel: 'View Revised Service Proposal',
      ctaUrl: '/portal/quotations',
      details: {
        'Proposal Ref': quoteRef,
        'Revised Total': `ETB ${totalNum.toLocaleString()}`,
        'Valid Until': expiryStr,
        'Status': 'Ready for Customer Approval'
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${customerName},</p>
        <p style="margin: 0 0 12px;">We have issued a revised Service Proposal (<strong>${quoteRef}</strong>) for <strong>${booking.title}</strong>.${quotation.revisionReason ? ` Revision summary: <em>${quotation.revisionReason}</em>.` : ''}</p>
      `
    }),
    text: `Dear ${customerName},\n\nYour revised Service Proposal ${quoteRef} is ready: ETB ${totalNum.toLocaleString()} (Valid until ${expiryStr}).`
  };
};

const quotationAcceptedEmail = ({ coordinatorName, customerName, quotation, booking }) => {
  const quoteRef = resolveQuoteRef(quotation, booking);
  return {
    subject: `Service Proposal Accepted: ${quoteRef} by ${customerName}`,
    html: layout({
      preheader: `Customer ${customerName} has accepted Service Proposal ${quoteRef}.`,
      title: 'Service Proposal Accepted by Customer',
      actorBadge: 'Proposal Milestone',
      ctaLabel: 'Prepare Physical Contract',
      ctaUrl: `/company/contracts?quotationId=${quotation.id}&bookingId=${booking.id}`,
      details: {
        'Proposal Ref': quoteRef,
        'Customer': customerName,
        'Event': booking.title,
        'Total Amount': `ETB ${Number(quotation.totalAmount || 0).toLocaleString()}`
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Coordinator'},</p>
        <p style="margin: 0 0 12px;">Great news! <strong>${customerName}</strong> accepted Service Proposal <strong>${quoteRef}</strong>. Please generate the physical contract directly from this accepted proposal version.</p>
      `
    }),
    text: `Service Proposal ${quoteRef} accepted by ${customerName}. Prepare contract: ${config.frontendUrl}/company/contracts?quotationId=${quotation.id}&bookingId=${booking.id}`
  };
};

const quotationRejectedEmail = ({ coordinatorName, customerName, quotation, booking, feedback, requestChanges = true }) => {
  const quoteRef = resolveQuoteRef(quotation, booking);
  const actionTitle = requestChanges ? 'Service Proposal Changes Requested' : 'Service Proposal Declined by Customer';
  const actionVerb = requestChanges ? 'requested changes on' : 'declined';
  const targetUrl = `/company/quotations?selectedId=${quotation.id}`;
  return {
    subject: `${requestChanges ? 'Changes Requested' : 'Proposal Declined'}: ${quoteRef} (${customerName})`,
    html: layout({
      preheader: `Customer ${customerName} ${actionVerb} Service Proposal ${quoteRef}.`,
      title: actionTitle,
      actorBadge: requestChanges ? 'Revision Requested' : 'Proposal Declined',
      ctaLabel: requestChanges ? 'Review Requested Changes' : 'Inspect Declined Proposal',
      ctaUrl: targetUrl,
      details: {
        'Proposal Ref': quoteRef,
        'Version': `v${quotation.version || 1}`,
        'Customer': customerName,
        'Decision': requestChanges ? 'Changes Requested' : 'Declined / Rejected',
        'Feedback / Notes': feedback || 'No written reason provided'
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Coordinator'},</p>
        <p style="margin: 0 0 12px;">Customer <strong>${customerName}</strong> ${actionVerb} Service Proposal <strong>${quoteRef}</strong> for <strong>${booking?.title || 'Event'}</strong>. Please review their response in the Service Proposals workspace and issue a revised version if appropriate.</p>
      `
    }),
    text: `Service Proposal ${quoteRef} ${actionVerb} by ${customerName}. Feedback: ${feedback || 'No written reason provided'}. Review: ${config.frontendUrl}${targetUrl}`
  };
};

const quotationAcceptanceConfirmationEmail = ({ customerName, quotation, booking }) => {
  const quoteRef = resolveQuoteRef(quotation, booking);
  return {
    subject: `Service Proposal Acceptance Confirmed: ${quoteRef}`,
    html: layout({
      preheader: `Thank you for accepting Service Proposal ${quoteRef}. Next step: Physical Contract Preparation.`,
      title: 'Service Proposal Acceptance Confirmed',
      actorBadge: 'System Confirmation',
      ctaLabel: 'View Contract Status',
      ctaUrl: '/portal/contracts',
      details: {
        'Proposal Ref': quoteRef,
        'Event': booking.title,
        'Agreed Amount': `ETB ${Number(quotation.totalAmount || 0).toLocaleString()}`,
        'Next Step': 'Physical Contract Preparation & Dual Signing'
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${customerName},</p>
        <p style="margin: 0 0 12px;">Your acceptance of Service Proposal <strong>${quoteRef}</strong> is recorded. Your coordinator will now generate the binding service contract for physical signing. Booking confirmation will follow after both parties sign the contract and your initial 50% payment is verified.</p>
      `
    }),
    text: `Dear ${customerName},\n\nYour acceptance of Service Proposal ${quoteRef} is confirmed. Contract preparation is underway.`
  };
};

// =========================================================================
// 5. CONTRACT NOTIFICATIONS
// =========================================================================

const contractReadyForSigningEmail = ({ customerName, contract = {}, booking = {} }) => {
  const contractReference = resolveContractReference(contract, booking);
  const developmentTestContract = isDevelopmentOrTest() && contract.companySigningMode === 'DEVELOPMENT';
  const eventName = booking.title || 'Event Agreement';
  return {
  subject: `${developmentTestContract ? 'Development Test Contract' : 'Company-Signed Contract'} Ready: ${contractReference} — ${eventName}`,
  html: layout({
    preheader: `Your company-signed service agreement for ${eventName} is available for physical signing.`,
    title: developmentTestContract
      ? 'Development Test Contract — Not for Production Use'
      : 'Company-Signed Agreement Ready for Your Handwritten Signature',
    actorBadge: 'Physical Execution (Step 3 of 5)',
    ctaLabel: 'Download & Upload Signed Contract',
    ctaUrl: '/portal/contracts',
    details: {
      'Contract Ref': escapeHtml(contractReference),
      'Customer': escapeHtml(customerName || 'Valued Client'),
      'Event': escapeHtml(eventName),
      'Contract Status': escapeHtml(contract.status || 'AWAITING_CUSTOMER_SIGNATURE'),
      'AZRA Signatory': escapeHtml(contract.companySignerName || 'Authorized AZRA Representative'),
      'Total Value': `ETB ${Number(contract.totalAmount || booking.budgetEstimate || 0).toLocaleString()}`,
      ...(developmentTestContract ? { 'Test Notice': 'Development Test Contract — Not for Production Use' } : {}),
      'Status': developmentTestContract
        ? 'Development test copy — not a production legal authorization'
        : 'Awaiting Customer Handwritten Signature'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName || 'Valued Client')},</p>
      <p style="margin: 0 0 12px;">${
        developmentTestContract
          ? `This development test copy for <strong>${escapeHtml(eventName)}</strong> has the configured company signature and stamp assets embedded. It is not a production legal authorization.`
          : contract.companySignAppliedMethod === 'AUTOMATIC_APPROVED_SIGNATURE' ||
            String(contract.companySignAppliedMethod || '').startsWith('AUTOMATIC_COMPANY_ASSETS_')
            ? `Your Master Event Service Agreement for <strong>${escapeHtml(eventName)}</strong> has the company signature and stamp assets of <strong>${escapeHtml(contract.companySignerName || 'the configured representative')}</strong> embedded.`
            : `The company-signed Master Event Service Agreement for <strong>${escapeHtml(eventName)}</strong> is attached.`
      }</p>
      <p style="margin: 0 0 12px;">Please open your AZRA Customer Portal to download the company-signed PDF, print all pages, affix your handwritten ink signature, and upload the completed scan for final verification.</p>
    `
  }),
  text: `Dear ${customerName || 'Valued Client'},\n\n${developmentTestContract ? 'Development Test Contract — Not for Production Use. ' : ''}Your company-signed contract ${contractReference} for ${eventName} is available. Download the PDF, print it, sign by hand, and upload the completed copy: ${config.frontendUrl}/portal/contracts`
  };
};

const contractSignedByCustomerEmail = ({ coordinatorName, customerName, contract = {}, booking = {} }) => {
  const contractReference = resolveContractReference(contract, booking);
  const eventName = booking.title || 'Event Agreement';
  return {
  subject: `Contract Signed by Customer: ${contractReference} (${customerName || 'Customer'})`,
  html: layout({
    preheader: `Customer ${customerName || 'Customer'} has signed contract ${contractReference}.`,
    title: 'Customer Signature Received',
    actorBadge: 'Contract Milestone',
    ctaLabel: 'Countersign Contract',
    ctaUrl: `/company/contracts/${contract.id}`,
    details: {
      'Contract Ref': escapeHtml(contractReference),
      'Customer': escapeHtml(customerName || 'Customer'),
      'Event': escapeHtml(eventName),
      'Contract Status': escapeHtml(contract.status || 'PENDING_SIGNATURES'),
      'Signed At': new Date().toLocaleString()
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${escapeHtml(coordinatorName || 'Coordinator')},</p>
      <p style="margin: 0 0 12px;"><strong>${escapeHtml(customerName || 'Customer')}</strong> has signed the contract for <strong>${escapeHtml(eventName)}</strong> (<strong>${escapeHtml(contractReference)}</strong>). It is now pending countersignature by an authorized AZRA representative.</p>
    `
  }),
  text: `Customer ${customerName || 'Customer'} signed contract ${contractReference} for ${eventName}. Countersign: ${config.frontendUrl}/company/contracts/${contract.id}`
  };
};

const contractSignedByRepresentativeEmail = ({ customerName, contract = {}, booking = {}, representativeName }) => {
  const contractReference = resolveContractReference(contract, booking);
  const eventName = booking.title || 'Event Agreement';
  return {
  subject: `Contract Signed by AZRA Representative: ${contractReference}`,
  html: layout({
    preheader: `Authorized AZRA representative ${representativeName || 'Representative'} has signed your contract.`,
    title: 'Contract Signed by AZRA',
    actorBadge: 'Contract Milestone',
    ctaLabel: 'Download Company-Signed Contract',
    ctaUrl: '/portal/contracts',
    details: {
      'Contract Ref': escapeHtml(contractReference),
      'Customer': escapeHtml(customerName || 'Valued Client'),
      'Event': escapeHtml(eventName),
      'Authorized Signatory': escapeHtml(representativeName || 'Authorized AZRA Representative'),
      'Contract Status': escapeHtml(contract.status || 'AWAITING_CUSTOMER_SIGNATURE')
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName || 'Valued Client')},</p>
      <p style="margin: 0 0 12px;">Your Master Event Service Agreement for <strong>${escapeHtml(eventName)}</strong> (${escapeHtml(contractReference)}) has been physically signed by AZRA. Download and print it from your Customer Portal, sign by hand, and upload the completed copy.</p>
    `
  }),
  text: `Dear ${customerName || 'Valued Client'},\n\nYour contract ${contractReference} for ${eventName} has been signed by AZRA. Download & sign: ${config.frontendUrl}/portal/contracts`
  };
};

const contractFullySignedEmail = ({ recipientName, customerName = recipientName, contract = {}, booking = {}, isCoordinator = false }) => {
  const contractReference = resolveContractReference(contract, booking);
  const eventName = booking.title || 'Event Agreement';
  return {
  subject: `Contract Verified & Signed: ${contractReference} — Ready for 50% Deposit`,
  html: layout({
    preheader: `Both handwritten signatures verified for ${contractReference}.`,
    title: 'Physical Contract Verified & Executed',
    actorBadge: isCoordinator ? 'Coordinator Milestone' : 'Customer Agreement',
    ctaLabel: isCoordinator ? 'View Signed Contract' : 'Proceed to 50% Deposit',
    ctaUrl: isCoordinator
      ? `/company/contracts/${contract.id}`
      : `/portal/payments${booking.id ? `?bookingId=${encodeURIComponent(booking.id)}` : ''}`,
    details: {
      'Contract Ref': escapeHtml(contractReference),
      'Customer': escapeHtml(customerName || 'Valued Client'),
      'Event': escapeHtml(eventName),
      'Contract Status': escapeHtml(contract.status || 'SIGNED'),
      'Execution Status': 'Both handwritten signatures and contract contents verified'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${escapeHtml(recipientName || 'Valued Client')},</p>
      <p style="margin: 0 0 12px;">Both handwritten signatures and contract contents have been verified for <strong>${escapeHtml(eventName)}</strong>, contract <strong>${escapeHtml(contractReference)}</strong>. The contract is now marked <strong>SIGNED</strong>, and the 50% initial deposit schedule is unlocked.</p>
    `
  }),
  text: `Contract ${contractReference} for ${eventName} is verified and SIGNED. Proceed to 50% deposit: ${config.frontendUrl}/portal/payments${booking.id ? `?bookingId=${encodeURIComponent(booking.id)}` : ''}`
  };
};

const contractUpdatedEmail = ({ customerName, contract = {}, booking = {}, amendmentSummary }) => {
  const contractReference = resolveContractReference(contract, booking);
  const eventName = booking.title || 'Event Agreement';
  return {
  subject: `Contract Amendment Issued: ${contractReference}`,
  html: layout({
    preheader: 'Your event management agreement has been amended.',
    title: 'Contract Amendment / Update',
    actorBadge: 'Legal Update',
    ctaLabel: 'Review Amended Contract',
    ctaUrl: '/portal/contracts',
    details: {
      'Contract Ref': escapeHtml(contractReference),
      'Customer': escapeHtml(customerName || 'Valued Client'),
      'Event': escapeHtml(eventName),
      'Contract Status': escapeHtml(contract.status || 'UPDATED'),
      'Amendment Summary': escapeHtml(amendmentSummary || 'Updated scope of deliverables')
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName || 'Valued Client')},</p>
      <p style="margin: 0 0 12px;">An amendment for <strong>${escapeHtml(eventName)}</strong> has been added to contract <strong>${escapeHtml(contractReference)}</strong>.</p>
    `
  }),
  text: `Dear ${customerName || 'Valued Client'},\n\nAmendment issued for ${eventName}, contract ${contractReference}: ${amendmentSummary || 'Updated scope of deliverables'}`
  };
};

const contractSigningReminderEmail = ({ customerName, contract = {}, booking = {} }) => {
  const contractReference = resolveContractReference(contract, booking);
  const eventName = booking.title || 'Event Agreement';
  return {
  subject: `Reminder: Action Required to Sign Contract ${contractReference}`,
  html: layout({
    preheader: 'Please sign your event agreement to guarantee date and resources.',
    title: 'Reminder: Contract Pending Signature',
    actorBadge: 'Signature Reminder',
    ctaLabel: 'Review & Sign Now',
    ctaUrl: '/portal/contracts',
    details: {
      'Contract Ref': escapeHtml(contractReference),
      'Customer': escapeHtml(customerName || 'Valued Client'),
      'Event': escapeHtml(eventName),
      'Contract Status': escapeHtml(contract.status || 'AWAITING_CUSTOMER_SIGNATURE')
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName || 'Valued Client')},</p>
      <p style="margin: 0 0 12px;">This is a reminder that your contract for <strong>${escapeHtml(eventName)}</strong> (<strong>${escapeHtml(contractReference)}</strong>) is awaiting signature. Please sign to allow our team to release vendor deposits.</p>
    `
  }),
  text: `Reminder: Contract ${contractReference} for ${eventName} is waiting for your signature: ${config.frontendUrl}/portal/contracts`
  };
};

// =========================================================================
// 6. PAYMENT AND FINANCIAL NOTIFICATIONS
// =========================================================================

const formatPaymentInstallmentStage = (paymentType) => {
  const norm = String(paymentType || '').trim().toUpperCase();
  if (norm === 'FINAL_50_PERCENT' || norm === 'FINAL_BALANCE') return 'Final Balance (50%)';
  if (norm === 'INITIAL_50_PERCENT' || norm === 'DEPOSIT') return 'Initial Deposit (50%)';
  return paymentType ? String(paymentType).replace(/_/g, ' ') : 'Contract Installment';
};

const formatPaymentMoneyETB = (value) => {
  const num = Number(value);
  return Number.isFinite(num)
    ? `ETB ${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
    : 'ETB 0';
};

const resolvePaymentTxReference = (payment = null, transaction = null) =>
  transaction?.txRef ||
  payment?.externalReference ||
  payment?.transactionReference ||
  payment?.chapaTransaction?.txRef ||
  payment?.reference ||
  payment?.id ||
  'N/A';

const resolveDisplayReceiptNumber = (receipt = null, payment = null) => {
  const raw = receipt?.receiptNumber || payment?.receipt?.receiptNumber || payment?.reference || '';
  if (!raw) return 'Pending Assignment';
  const trimmed = String(raw).trim();
  if (trimmed.startsWith('AZRA-REC-')) return trimmed;
  if (/^TEST-REC(?=-|$)/i.test(trimmed)) return trimmed.replace(/^TEST-REC(?=-|$)/i, 'AZRA-REC');
  if (trimmed.startsWith('REC-')) return `AZRA-${trimmed}`;
  return trimmed;
};

const paymentInstructionsEmail = ({ customerName, booking, amount, paymentType }) => ({
  subject: `Official Payment Instructions: ${booking.reference} — ${formatPaymentMoneyETB(amount)}`,
  html: layout({
    preheader: `Payment instructions for ${escapeHtml(booking.title)} (${escapeHtml(paymentType)}).`,
    title: 'Official Payment Instructions',
    actorBadge: 'Finance Instructions',
    ctaLabel: 'Submit Proof of Payment',
    ctaUrl: '/portal/payments',
    details: {
      'Booking Ref': escapeHtml(booking.reference),
      'Amount Due': formatPaymentMoneyETB(amount),
      'Payment Type': escapeHtml(paymentType || '50% Advance Booking Deposit'),
      'Bank Transfer (CBE)': '1000123456789 (AZRA Events & Celebrations)',
      'Telebirr Merchant Code': '887766 (AZRA Events)',
      'Reference to Include': escapeHtml(booking.reference)
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName)},</p>
      <p style="margin: 0 0 12px;">Please find your official payment instructions below for <strong>${escapeHtml(booking.title)}</strong>. Once payment is transferred, upload your receipt or complete online checkout in your AZRA portal for verification by our Finance team.</p>
    `
  }),
  text: `Dear ${customerName},\n\nPayment instructions for ${booking.reference}: ${formatPaymentMoneyETB(amount)}.\nOpen payments: ${config.frontendUrl}/portal/payments`
});

const paymentGatewayConfirmedCustomerEmail = ({ customerName, booking, payment = null, transaction = null }) => {
  const txRef = resolvePaymentTxReference(payment, transaction);
  const amountText = formatPaymentMoneyETB(payment?.amount ?? transaction?.amount);
  const installment = formatPaymentInstallmentStage(payment?.paymentType ?? transaction?.paymentType);
  const chapaRef = transaction?.chapaReference || payment?.chapaTransaction?.chapaReference || null;

  return {
    subject: `Payment Successful (Pending Finance Verification): ${booking?.reference || txRef}`,
    html: layout({
      preheader: `Chapa confirmed your payment of ${amountText}. Finance verification is pending.`,
      title: 'Payment Successful — Pending Finance Verification',
      actorBadge: 'Customer Payment Update',
      ctaLabel: 'Track Payment Verification',
      ctaUrl: '/portal/payments',
      details: {
        'Booking Ref': escapeHtml(booking?.reference || 'N/A'),
        'Event': escapeHtml(booking?.title || 'Event Booking'),
        'Installment': escapeHtml(installment),
        'Amount Paid': amountText,
        'Transaction Ref': escapeHtml(txRef),
        ...(chapaRef ? { 'Chapa Reference': escapeHtml(chapaRef) } : {}),
        'Verification Status': 'Pending Finance Verification'
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName || 'Valued Client')},</p>
        <p style="margin: 0 0 12px;">Chapa has confirmed your ${escapeHtml(installment.toLowerCase())} payment of <strong>${amountText}</strong> for <strong>${escapeHtml(booking?.title || booking?.reference)}</strong>.</p>
        <p style="margin: 0 0 12px;">Your payment claim is now <strong>pending Finance verification</strong>. Once a Finance Officer approves it, your official AZRA receipt will be issued by email and your contract balance will be updated automatically.</p>
      `
    }),
    text: `Dear ${customerName || 'Valued Client'},\n\nChapa confirmed your payment (${amountText}, Ref: ${txRef}) for ${booking?.reference || 'your booking'}. Finance verification is currently pending before your receipt and balance update are finalized.\nTrack status: ${config.frontendUrl}/portal/payments`
  };
};

const paymentSubmittedEmail = ({
  financeOfficerName,
  customerName,
  payment,
  booking,
  transaction = null,
  amountReview = null,
  recipientRole = 'FINANCE'
}) => {
  const txRef = resolvePaymentTxReference(payment, transaction);
  const installment = formatPaymentInstallmentStage(payment?.paymentType);
  const branchLabel = booking?.branch?.name || booking?.city || 'Assigned Branch';
  const amountText = formatPaymentMoneyETB(payment?.amount);
  const isDirectorAlert = recipientRole === 'EXECUTIVE_ADMIN' || recipientRole === 'ADMIN_DIRECTOR';
  const reviewReason = amountReview?.reasonText ||
    (amountReview?.required ? 'Submitted payment amount differs from the scheduled installment balance.' : '');
  const targetUrl = booking?.id ? `/company/finance/payments/${booking.id}` : `/company/finance/payments/${payment?.id || ''}`;

  return {
    subject: `${isDirectorAlert ? 'Centralized Finance Alert' : 'Payment Submitted — Verification Required'}: ${booking?.reference || txRef} (${amountText})`,
    html: layout({
      preheader: `Customer ${escapeHtml(customerName)} submitted payment (${txRef}) for verification.`,
      title: isDirectorAlert
        ? 'Centralized Financial Alert — Payment Submitted'
        : 'New Payment Submitted for Verification',
      actorBadge: isDirectorAlert ? 'Centralized Financial Alert' : 'Finance Officer Action Required',
      ctaLabel: 'Review Payment in Finance Portal',
      ctaUrl: targetUrl,
      details: {
        'Booking Ref': escapeHtml(booking?.reference || 'N/A'),
        'Branch': escapeHtml(branchLabel),
        'Customer': escapeHtml(customerName || 'Customer'),
        'Event': escapeHtml(booking?.title || 'Event Booking'),
        'Installment': escapeHtml(installment),
        'Amount': amountText,
        'Payment Method': escapeHtml(payment?.paymentMethod || 'Online Checkout'),
        'Transaction Ref': escapeHtml(txRef),
        'Status': 'Pending Finance Verification'
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${escapeHtml(financeOfficerName || (isDirectorAlert ? 'Admin Director' : 'Finance Officer'))},</p>
        <p style="margin: 0 0 12px;">Customer <strong>${escapeHtml(customerName || 'Customer')}</strong> submitted a payment for <strong>${escapeHtml(booking?.title || booking?.reference)}</strong> (${escapeHtml(branchLabel)}). Please review and verify this submission in the Finance Portal.</p>
        ${reviewReason ? `<p style="margin: 0 0 12px; padding: 10px 14px; border-left: 3px solid #F20047; background-color: #FFF5F7; color: #0F172A;"><strong>Amount Review Flag:</strong> ${escapeHtml(reviewReason)}</p>` : ''}
      `
    }),
    text: `Hello ${financeOfficerName || 'Finance Officer'},\n\nPayment submitted for ${booking?.reference || 'booking'} (${branchLabel}): ${amountText} by ${customerName || 'Customer'} (Ref: ${txRef}).${reviewReason ? `\nAlert: ${reviewReason}` : ''}\nReview: ${config.frontendUrl}${targetUrl}`
  };
};

const paymentGatewayVerifiedFinanceEmail = ({
  financeOfficerName,
  customerName,
  payment = null,
  booking = null,
  transaction = null,
  amountReview = null,
  recipientRole = 'FINANCE'
}) => {
  const txRef = resolvePaymentTxReference(payment, transaction);
  const chapaRef = transaction?.chapaReference || payment?.chapaTransaction?.chapaReference || null;
  const installment = formatPaymentInstallmentStage(payment?.paymentType ?? transaction?.paymentType);
  const amountText = formatPaymentMoneyETB(payment?.amount ?? transaction?.amount);
  const branchLabel = booking?.branch?.name || booking?.city || 'Assigned Branch';
  const isDirectorAlert = recipientRole === 'EXECUTIVE_ADMIN' || recipientRole === 'ADMIN_DIRECTOR';
  const reviewAlert = amountReview?.required
    ? amountReview.overpayment
      ? `Chapa verified ${formatPaymentMoneyETB(amountReview.verifiedAmount)} which differs from remaining installment balance (${formatPaymentMoneyETB(amountReview.outstandingAtVerification)}). Explicit Finance/Director review is required.`
      : `Chapa verified amount (${formatPaymentMoneyETB(amountReview.verifiedAmount)}) differs from checkout amount (${formatPaymentMoneyETB(amountReview.expectedAtCheckout)}).`
    : '';
  const targetUrl = booking?.id ? `/company/finance/payments/${booking.id}` : `/company/finance/payments/${payment?.id || ''}`;

  return {
    subject: `${isDirectorAlert ? 'Centralized Finance Alert — ' : ''}Payment Gateway Verified: ${booking?.reference || txRef} — Ready for Approval`,
    html: layout({
      preheader: `Chapa verified ${amountText} for ${escapeHtml(booking?.reference || txRef)}. Ready for Finance approval.`,
      title: isDirectorAlert
        ? 'Centralized Alert: Chapa Payment Ready for Approval'
        : 'Payment Gateway Verified — Ready for Finance Approval',
      actorBadge: isDirectorAlert ? 'Centralized Financial Alert' : 'Finance Approval Required',
      ctaLabel: 'Approve or Reject in Finance Portal',
      ctaUrl: targetUrl,
      details: {
        'Booking Ref': escapeHtml(booking?.reference || 'N/A'),
        'Branch': escapeHtml(branchLabel),
        'Customer': escapeHtml(customerName || booking?.customer?.fullName || 'Customer'),
        'Event': escapeHtml(booking?.title || 'Event Booking'),
        'Installment': escapeHtml(installment),
        'Amount Verified': amountText,
        'Gateway Status': 'Chapa Verified (Ready for Approval)',
        'Transaction Ref': escapeHtml(txRef),
        ...(chapaRef ? { 'Chapa Reference': escapeHtml(chapaRef) } : {})
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${escapeHtml(financeOfficerName || (isDirectorAlert ? 'Admin Director' : 'Finance Officer'))},</p>
        <p style="margin: 0 0 12px;">Chapa confirmed payment of <strong>${amountText}</strong> by <strong>${escapeHtml(customerName || booking?.customer?.fullName || 'Customer')}</strong> for <strong>${escapeHtml(booking?.title || booking?.reference)}</strong> (${escapeHtml(branchLabel)}).</p>
        <p style="margin: 0 0 12px;">This transaction is now <strong>ready for Finance approval</strong> before updating the booking balance or issuing an AZRA receipt.</p>
        ${reviewAlert ? `<p style="margin: 0 0 12px; padding: 10px 14px; border-left: 3px solid #F20047; background-color: #FFF5F7; color: #0F172A;"><strong>Amount Variance Alert:</strong> ${escapeHtml(reviewAlert)}</p>` : ''}
      `
    }),
    text: `Hello ${financeOfficerName || 'Finance Officer'},\n\nChapa confirmed payment of ${amountText} for ${booking?.reference || 'booking'} (${branchLabel}). Ref: ${txRef}${chapaRef ? ` | Chapa Ref: ${chapaRef}` : ''}.${reviewAlert ? `\nAlert: ${reviewAlert}` : ''}\nApprove in Finance Portal: ${config.frontendUrl}${targetUrl}`
  };
};

const paymentVerifiedEmail = ({
  customerName,
  payment,
  booking,
  receipt = null,
  receiptSummary = null,
  transaction = null
}) => {
  const receiptNumber = resolveDisplayReceiptNumber(receipt, payment);
  const txRef = resolvePaymentTxReference(payment, transaction);
  const installment = formatPaymentInstallmentStage(payment?.paymentType);
  const amountText = formatPaymentMoneyETB(payment?.amount);
  const isDeposit = String(payment?.paymentType || '').toUpperCase().includes('INITIAL') ||
    String(payment?.paymentType || '').toUpperCase() === 'DEPOSIT';

  const details = {
    'Receipt Number': escapeHtml(receiptNumber),
    'Booking Ref': escapeHtml(booking?.reference || 'N/A'),
    'Event': escapeHtml(booking?.title || 'Event Booking'),
    'Installment': escapeHtml(installment),
    'Amount Approved': amountText,
    ...(receiptSummary?.contractAmount != null ? { 'Contract Amount': formatPaymentMoneyETB(receiptSummary.contractAmount) } : {}),
    ...(receiptSummary?.totalReceived != null ? { 'Total Received': formatPaymentMoneyETB(receiptSummary.totalReceived) } : {}),
    ...(receiptSummary?.remainingBalance != null ? { 'Remaining Balance': formatPaymentMoneyETB(receiptSummary.remainingBalance) } : {}),
    'Method': escapeHtml(payment?.paymentMethod || 'CHAPA'),
    'Transaction Ref': escapeHtml(txRef),
    'Verification Status': 'Approved by Finance'
  };

  return {
    subject: `Payment Approved & Receipt ${receiptNumber}: ${booking?.reference || txRef}`,
    html: layout({
      preheader: `Finance approved your payment (${amountText}). Receipt ${receiptNumber} is ready.`,
      title: 'Payment Approved & Official Receipt',
      actorBadge: 'Finance Approved Receipt',
      ctaLabel: 'View & Download Official Receipt',
      ctaUrl: '/portal/payments',
      details,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName || 'Valued Client')},</p>
        <p style="margin: 0 0 12px;">Your ${escapeHtml(installment.toLowerCase())} payment of <strong>${amountText}</strong> for <strong>${escapeHtml(booking?.title || booking?.reference)}</strong> has been verified and approved by AZRA Finance.</p>
        <p style="margin: 0 0 12px;">Your official receipt summary (<strong>${escapeHtml(receiptNumber)}</strong>) is included above${isDeposit ? ', and your assigned branch coordinator has been notified to proceed with your event preparations' : ''}.</p>
      `
    }),
    text: `Dear ${customerName || 'Valued Client'},\n\nYour ${installment} payment of ${amountText} for ${booking?.reference} has been approved by Finance.\nReceipt Number: ${receiptNumber}\nTransaction Ref: ${txRef}${receiptSummary?.remainingBalance != null ? `\nRemaining Balance: ${formatPaymentMoneyETB(receiptSummary.remainingBalance)}` : ''}\nView & download receipt: ${config.frontendUrl}/portal/payments`
  };
};

const paymentFailedCustomerEmail = ({ customerName, booking, transaction = null, payment = null, reason = '' }) => {
  const txRef = resolvePaymentTxReference(payment, transaction);
  const amountText = formatPaymentMoneyETB(transaction?.amount ?? payment?.amount);
  const installment = formatPaymentInstallmentStage(transaction?.paymentType ?? payment?.paymentType);
  const rawStatus = String(transaction?.status || 'FAILED').toUpperCase();
  const statusDisplay = rawStatus === 'EXPIRED' ? 'Expired' : rawStatus === 'CANCELLED' ? 'Cancelled' : 'Failed';
  const safeReason = escapeHtml(
    reason || transaction?.failureReason || 'The payment attempt did not settle at the Chapa gateway.'
  );

  return {
    subject: `Payment ${statusDisplay}: ${booking?.reference || txRef} — Retry Payment`,
    html: layout({
      preheader: `Your payment of ${amountText} was not completed. Retry safely in your AZRA portal.`,
      title: `Payment Not Completed (${statusDisplay})`,
      actorBadge: 'Payment Retry Available',
      ctaLabel: 'Retry Payment Now',
      ctaUrl: '/portal/payments',
      details: {
        'Booking Ref': escapeHtml(booking?.reference || 'N/A'),
        'Event': escapeHtml(booking?.title || 'Event Booking'),
        'Installment': escapeHtml(installment),
        'Attempted Amount': amountText,
        'Transaction Ref': escapeHtml(txRef),
        'Gateway Status': statusDisplay,
        'Reason': safeReason
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName || 'Valued Client')},</p>
        <p style="margin: 0 0 12px;">Your recent ${escapeHtml(installment.toLowerCase())} attempt of <strong>${amountText}</strong> via Chapa did not complete (${statusDisplay}). No funds have been applied to your contract balance.</p>
        <p style="margin: 0 0 12px;"><strong>Next Step:</strong> Use the button below to open your AZRA Payments page and start a new payment attempt, or reach out to your branch coordinator for assistance.</p>
      `
    }),
    text: `Dear ${customerName || 'Valued Client'},\n\nYour ${installment} payment attempt of ${amountText} for ${booking?.reference || 'your booking'} did not complete (${statusDisplay}).\nReason: ${reason || transaction?.failureReason || 'Gateway did not confirm payment.'}\nRetry payment: ${config.frontendUrl}/portal/payments`
  };
};

const paymentRejectedEmail = ({ customerName, payment, booking, reason, transaction = null }) => {
  const txRef = resolvePaymentTxReference(payment, transaction);
  const amountText = formatPaymentMoneyETB(payment?.amount);
  const installment = formatPaymentInstallmentStage(payment?.paymentType);
  const cleanReason = String(reason || 'Payment details did not pass Finance verification.').trim();

  return {
    subject: `Payment Rejected: ${booking?.reference || txRef} — Action Required`,
    html: layout({
      preheader: `Your payment submission for ${escapeHtml(booking?.reference)} was rejected by Finance.`,
      title: 'Payment Verification Rejected',
      actorBadge: 'Finance Review Update',
      ctaLabel: 'Retry Payment in Portal',
      ctaUrl: '/portal/payments',
      details: {
        'Booking Ref': escapeHtml(booking?.reference || 'N/A'),
        'Event': escapeHtml(booking?.title || 'Event Booking'),
        'Installment': escapeHtml(installment),
        'Amount Submitted': amountText,
        'Transaction / Payment Ref': escapeHtml(txRef),
        'Rejection Reason': escapeHtml(cleanReason),
        'Status': 'Rejected by Finance'
      },
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(customerName || 'Valued Client')},</p>
        <p style="margin: 0 0 12px;">Our Finance Department could not approve your recent payment submission for <strong>${escapeHtml(booking?.title || booking?.reference)}</strong> due to the following reason:</p>
        <p style="margin: 0 0 12px; padding: 12px 14px; border-left: 3px solid #F20047; background-color: #FFF5F7; color: #0F172A;"><strong>${escapeHtml(cleanReason)}</strong></p>
        <p style="margin: 0 0 12px;"><strong>Next Steps:</strong> Your contract balance remains unchanged. Please review the rejection reason above, start a new verified payment in your AZRA portal, or contact your assigned branch coordinator for assistance.</p>
      `
    }),
    text: `Dear ${customerName || 'Valued Client'},\n\nFinance rejected your ${installment} payment (${amountText}, Ref: ${txRef}) for ${booking?.reference}.\nRejection Reason: ${cleanReason}\nNext Steps: Please review the reason and retry your payment in the portal: ${config.frontendUrl}/portal/payments`
  };
};

const COORDINATOR_PAYMENT_COPY = {
  PAYMENT_SUBMITTED: {
    subjectPrefix: 'Payment Submitted',
    subjectSuffix: 'Finance Verification Pending',
    title: 'Customer Payment Submitted — Finance Review Pending',
    badge: 'Coordinator Payment Notice',
    ctaLabel: 'View Booking in Portal',
    leadText: 'completed a payment submission. Finance verification is currently pending before funds apply or booking confirmation advances.'
  },
  PAYMENT_APPROVED: {
    subjectPrefix: 'Payment Approved',
    subjectSuffix: 'Proceed with Booking Workflow',
    title: 'Payment Approved by Finance — Proceed with Booking Workflow',
    badge: 'Coordinator Action Ready',
    ctaLabel: 'Proceed in Coordinator Portal',
    leadText: 'had their payment approved by Finance with an official receipt issued. You may now proceed with the booking workflow and arrangement verification.'
  },
  PAYMENT_FAILED: {
    subjectPrefix: 'Payment Failed',
    subjectSuffix: 'Customer Follow-Up Needed',
    title: 'Customer Payment Attempt Failed — Follow-Up Required',
    badge: 'Coordinator Follow-Up',
    ctaLabel: 'Open Booking for Follow-Up',
    leadText: 'experienced a failed or uncompleted online payment attempt. Please follow up with the customer and assist them with retrying in the AZRA portal.'
  },
  PAYMENT_REJECTED: {
    subjectPrefix: 'Payment Rejected',
    subjectSuffix: 'Contact Customer Required',
    title: 'Payment Rejected by Finance — Contact Customer',
    badge: 'Coordinator Action Required',
    ctaLabel: 'View Booking & Contact Customer',
    leadText: 'had a payment submission rejected by Finance. Please contact the customer with the rejection reason below to guide a corrected payment.'
  }
};

const coordinatorPaymentNotificationEmail = ({
  coordinatorName,
  eventType,
  booking,
  customer = null,
  payment = null,
  transaction = null,
  receipt = null,
  receiptSummary = null,
  reason = '',
  financeOfficer = null
}) => {
  const copy = COORDINATOR_PAYMENT_COPY[eventType] || COORDINATOR_PAYMENT_COPY.PAYMENT_SUBMITTED;
  const txRef = resolvePaymentTxReference(payment, transaction);
  const amountText = formatPaymentMoneyETB(payment?.amount ?? transaction?.amount);
  const installment = formatPaymentInstallmentStage(payment?.paymentType ?? transaction?.paymentType);
  const custName = customer?.fullName || booking?.customer?.fullName || 'Customer';
  const custContact = [customer?.phone || booking?.customer?.phone, customer?.email || booking?.customer?.email]
    .filter(Boolean)
    .join(' · ') || 'See booking profile';
  const branchLabel = booking?.branch?.name || booking?.city || 'Assigned Branch';
  const receiptNumber = receipt ? resolveDisplayReceiptNumber(receipt, payment) : null;
  const details = {
    'Booking Ref': escapeHtml(booking?.reference || 'N/A'),
    'Event': escapeHtml(booking?.title || 'Event Booking'),
    'Branch': escapeHtml(branchLabel),
    'Customer': escapeHtml(custName),
    'Customer Contact': escapeHtml(custContact),
    'Installment': escapeHtml(installment),
    'Amount': amountText,
    'Method': escapeHtml(payment?.paymentMethod || 'CHAPA'),
    'Transaction Ref': escapeHtml(txRef),
    ...(receiptNumber ? { 'Receipt Number': escapeHtml(receiptNumber) } : {}),
    ...(receiptSummary?.remainingBalance != null ? { 'Remaining Balance': formatPaymentMoneyETB(receiptSummary.remainingBalance) } : {}),
    ...(eventType === 'PAYMENT_FAILED' ? { 'Gateway Status': escapeHtml(String(transaction?.status || 'FAILED')) } : {}),
    ...(reason ? { [eventType === 'PAYMENT_REJECTED' ? 'Rejection Reason' : 'Failure Reason']: escapeHtml(reason) } : {}),
    ...(financeOfficer?.fullName ? { 'Reviewed By': escapeHtml(financeOfficer.fullName) } : {})
  };

  return {
    subject: `${copy.subjectPrefix}: ${booking?.reference || txRef} — ${copy.subjectSuffix}`,
    html: layout({
      preheader: `${escapeHtml(custName)} (${escapeHtml(booking?.reference)}) — ${copy.subjectPrefix}.`,
      title: copy.title,
      actorBadge: copy.badge,
      ctaLabel: copy.ctaLabel,
      ctaUrl: `/company/bookings?bookingId=${encodeURIComponent(booking?.id || '')}`,
      details,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${escapeHtml(coordinatorName || 'Coordinator')},</p>
        <p style="margin: 0 0 12px;">Customer <strong>${escapeHtml(custName)}</strong> for booking <strong>${escapeHtml(booking?.title || booking?.reference)}</strong> ${copy.leadText}</p>
        ${reason && ['PAYMENT_REJECTED', 'PAYMENT_FAILED'].includes(eventType)
          ? `<p style="margin: 0 0 12px; padding: 10px 14px; border-left: 3px solid #F20047; background-color: #FFF5F7; color: #0F172A;"><strong>${eventType === 'PAYMENT_REJECTED' ? 'Finance Rejection Reason' : 'Gateway Details'}:</strong> ${escapeHtml(reason)}</p>`
          : ''}
      `
    }),
    text: `Hello ${coordinatorName || 'Coordinator'},\n\n${copy.title}\nBooking: ${booking?.reference || 'N/A'} (${booking?.title || 'Event'})\nCustomer: ${custName} (${custContact})\nInstallment: ${installment} | Amount: ${amountText} | Ref: ${txRef}${receiptNumber ? `\nReceipt: ${receiptNumber}` : ''}${reason ? `\nReason: ${reason}` : ''}\nOpen booking: ${config.frontendUrl}/company/bookings`
  };
};

const depositPaymentConfirmationEmail = ({ recipientName, payment, booking, isCoordinator = false }) => ({
  subject: `Deposit Confirmed: ${booking.reference} — Production Stage Unlocked`,
  html: layout({
    preheader: `Deposit confirmed for ${escapeHtml(booking.title)}. Preparation begins.`,
    title: '50% Advance Booking Deposit Confirmed',
    actorBadge: isCoordinator ? 'Coordinator Milestone' : 'Customer Receipt',
    ctaLabel: isCoordinator ? 'Open Operations Prep' : 'View Event Timeline',
    ctaUrl: isCoordinator ? `/company/events/${booking.id}` : '/portal/bookings',
    details: {
      'Booking Ref': escapeHtml(booking.reference),
      'Deposit Amount': formatPaymentMoneyETB(payment.amount),
      'Event': escapeHtml(booking.title),
      'Status': 'Confirmed — Active Preparation'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${escapeHtml(recipientName)},</p>
      <p style="margin: 0 0 12px;">The 50% advance booking deposit has been verified. Production, vendor reservation, and event staging can now proceed.</p>
    `
  }),
  text: `Deposit confirmed for ${booking.reference}: ${formatPaymentMoneyETB(payment.amount)}.`
});

const outstandingBalanceReminderEmail = ({ customerName, booking, balanceAmount, dueDate }) => ({
  subject: `Payment Reminder: Outstanding Balance Due for ${booking.title}`,
  html: layout({
    preheader: `Final settlement balance of ETB ${Number(balanceAmount).toLocaleString()} is due.`,
    title: booking.status === 'COMPLETED' ? 'Event Complete — Balance Due' : 'Final Settlement Balance Reminder',
    actorBadge: booking.status === 'COMPLETED' ? 'Event Completion' : 'Finance Reminder',
    ctaLabel: 'View Payment Balance',
    ctaUrl: '/portal/payments',
    details: {
      'Booking Ref': booking.reference,
      'Outstanding Balance': `ETB ${Number(balanceAmount).toLocaleString()}`,
      'Due Date': dueDate
        ? new Date(dueDate).toLocaleDateString('en-US', { dateStyle: 'medium' })
        : booking.status === 'COMPLETED' ? 'Now due' : 'Prior to Event Day'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">${booking.status === 'COMPLETED'
        ? `Your event <strong>${booking.title}</strong> is complete. The remaining contract balance is now due.`
        : `This is a friendly reminder that the remaining balance for <strong>${booking.title}</strong> is due prior to final event staging.`}</p>
    `
  }),
  text: booking.status === 'COMPLETED'
    ? `Dear ${customerName},\n\nYour event ${booking.reference} is complete. Outstanding balance: ETB ${Number(balanceAmount).toLocaleString()}. Pay in your AZRA portal.`
    : `Dear ${customerName},\n\nOutstanding balance for ${booking.reference}: ETB ${Number(balanceAmount).toLocaleString()} is due.`
});

const finalPaymentVerifiedEmail = ({ customerName, payment, booking }) => ({
  subject: `Final Payment Cleared: ${booking.reference} — Fully Paid`,
  html: layout({
    preheader: `Your celebration ${booking.title} is 100% paid in full.`,
    title: 'Final Settlement Cleared — 100% Paid in Full',
    actorBadge: 'Finance Milestone',
    ctaLabel: 'View Final Statement',
    ctaUrl: '/portal/payments',
    details: {
      'Booking Ref': booking.reference,
      'Final Payment': `ETB ${Number(payment.amount).toLocaleString()}`,
      'Account Position': 'PAID IN FULL (Zero Balance Outstanding)'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Congratulations! Your event account for <strong>${booking.title}</strong> is completely settled. Our operations team is ready to deliver an extraordinary celebration.</p>
    `
  }),
  text: `Dear ${customerName},\n\nFinal payment cleared for ${booking.reference}. Your event is 100% paid in full.`
});

const refundRequestedEmail = ({ financeOfficerName, customerName, payment, booking, reason }) => ({
  subject: `Refund Request Submitted: ${booking.reference} (${customerName})`,
  html: layout({
    preheader: `Refund requested for ${booking.reference}.`,
    title: 'Customer Refund Request',
    actorBadge: 'Finance Action Required',
    ctaLabel: 'Review Refund Request',
    ctaUrl: `/company/finance/refunds`,
    details: {
      'Booking Ref': booking.reference,
      'Customer': customerName,
      'Original Amount': `ETB ${Number(payment.amount).toLocaleString()}`,
      'Reason': reason || 'Cancellation per policy terms'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${financeOfficerName || 'Finance Officer'},</p>
      <p style="margin: 0 0 12px;">A formal refund request has been logged by <strong>${customerName}</strong>. Please review contract cancellation clauses and process accordingly.</p>
    `
  }),
  text: `Refund request submitted for ${booking.reference} by ${customerName}. Reason: ${reason}`
});

const refundDecisionEmail = ({ customerName, booking, approved, reason }) => ({
  subject: `Update on Refund Request: ${booking.reference}`,
  html: layout({
    preheader: `Your refund request has been ${approved ? 'approved' : 'reviewed'}.`,
    title: approved ? 'Refund Request Approved' : 'Refund Request Decision',
    actorBadge: 'Finance Notification',
    ctaLabel: 'View Financial Statement',
    ctaUrl: '/portal/payments',
    details: {
      'Booking Ref': booking.reference,
      'Decision': approved ? 'Approved' : 'Declined per contract terms',
      'Details': reason || 'Processed per agreement clause'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Your refund request has been processed by our Finance Director.</p>
    `
  }),
  text: `Dear ${customerName},\n\nRefund decision for ${booking.reference}: ${approved ? 'Approved' : 'Declined'}. Details: ${reason}`
});

const refundProcessedEmail = ({ customerName, booking, amount, method }) => ({
  subject: `Refund Processed: ETB ${Number(amount).toLocaleString()} for ${booking.reference}`,
  html: layout({
    preheader: `Your refund has been disbursed via ${method || 'Bank Transfer'}.`,
    title: 'Refund Successfully Disbursed',
    actorBadge: 'Finance Disbursement',
    ctaLabel: 'Download Refund Receipt',
    ctaUrl: '/portal/payments',
    details: {
      'Booking Ref': booking.reference,
      'Disbursed Amount': `ETB ${Number(amount).toLocaleString()}`,
      'Method': method || 'Bank Transfer'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Your refund has been executed. Please allow standard bank processing time for funds to reflect in your account.</p>
    `
  }),
  text: `Dear ${customerName},\n\nRefund of ETB ${Number(amount).toLocaleString()} has been processed for ${booking.reference}.`
});

// =========================================================================
// 7. EVENT EXECUTION NOTIFICATIONS
// =========================================================================

const eventConfirmedEmail = ({ recipientName, event, booking, isStaff = false }) => ({
  subject: `Event Production Confirmed: ${booking.title} on ${new Date(event.eventDate || booking.preferredDate).toLocaleDateString('en-US', { dateStyle: 'medium' })}`,
  html: layout({
    preheader: `Event ${booking.title} is locked for execution.`,
    title: 'Event Confirmed for Live Execution',
    actorBadge: isStaff ? 'Operations Staff Briefing' : 'Customer Confirmation',
    ctaLabel: isStaff ? 'View Operations Run-Sheet' : 'View Event Timeline',
    ctaUrl: isStaff ? `/company/operations/events/${event.id}` : '/portal/bookings',
    details: {
      'Event': booking.title,
      'Event Date': new Date(event.eventDate || booking.preferredDate).toLocaleDateString('en-US', { dateStyle: 'full' }),
      'Venue': `${booking.locationName} (${booking.city})`,
      'Staff Assigned': isStaff ? 'You are part of the execution team' : 'Senior Production Director & Field Crew'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
      <p style="margin: 0 0 12px;">All logistical preparations, partner reservations, and equipment checks are locked for <strong>${booking.title}</strong>.</p>
    `
  }),
  text: `Event confirmed: ${booking.title} on ${new Date(event.eventDate || booking.preferredDate).toLocaleDateString()}.`
});

const eventPreparationStartedEmail = ({ coordinatorName, operationsStaffName, event, booking }) => ({
  subject: `Staging Started: ${booking.title} (${operationsStaffName})`,
  html: layout({
    preheader: `Operations crew has commenced on-site staging for ${booking.title}.`,
    title: 'Event Preparation Commenced',
    actorBadge: 'Operations Status',
    ctaLabel: 'Open Operations Board',
    ctaUrl: `/company/operations/events/${event.id}`,
    details: {
      'Event': booking.title,
      'Field Lead': operationsStaffName,
      'Venue': booking.locationName
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Coordinator'},</p>
      <p style="margin: 0 0 12px;">Operations crew led by <strong>${operationsStaffName}</strong> has arrived on-site and commenced floral, audio-visual, and dais staging for <strong>${booking.title}</strong>.</p>
    `
  }),
  text: `Staging commenced for ${booking.title} by ${operationsStaffName} at ${booking.locationName}.`
});

const eventProgressUpdatedEmail = ({ recipientName, event, booking, progressNote, isCustomer = false }) => ({
  subject: `Live Progress Update: ${booking.title}`,
  html: layout({
    preheader: `Milestone update for ${booking.title}.`,
    title: 'Event Staging Progress Update',
    actorBadge: isCustomer ? 'Live Milestone' : 'Operations Report',
    ctaLabel: isCustomer ? 'View My Event' : 'Open Operations Console',
    ctaUrl: isCustomer ? '/portal/bookings' : `/company/operations/events/${event.id}`,
    details: {
      'Event': booking.title,
      'Update Status': progressNote || 'Stage floral arrangement and acoustic setup complete.'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
      <p style="margin: 0 0 12px;">Here is the latest live progress update for <strong>${booking.title}</strong>:</p>
      <div style="background-color: ${BG_COLOR}; border: 1px solid ${BORDER_COLOR}; padding: 14px; border-radius: 10px; font-size: 13px;">
        ${progressNote || 'All items progressing on schedule.'}
      </div>
    `
  }),
  text: `Progress update for ${booking.title}: ${progressNote}`
});

const eventTaskAssignedEmail = ({ staffName, task, event, coordinatorName }) => ({
  subject: `New Task Assigned: "${task.title}" for ${event.title || 'Event'}`,
  html: layout({
    preheader: `You have been assigned a task by ${coordinatorName}.`,
    title: 'New Event Task Assigned',
    actorBadge: 'Operations Staff Assignment',
    ctaLabel: 'View Task in Operations Portal',
    ctaUrl: '/company/tasks',
    details: {
      'Task Title': task.title,
      'Priority': task.priority || 'MEDIUM',
      'Deadline': task.dueDate ? new Date(task.dueDate).toLocaleString() : 'Event Day',
      'Assigned By': coordinatorName || 'Senior Coordinator'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${staffName},</p>
      <p style="margin: 0 0 12px;">You have been assigned an operational task for <strong>${event.title || 'Event'}</strong>. Please review requirements and mark progress as you complete each phase.</p>
    `
  }),
  text: `Hello ${staffName},\n\nYou have been assigned task: "${task.title}". View your tasks: ${config.frontendUrl}/company/tasks`
});

const taskDeadlineReminderEmail = ({ staffName, task, event }) => ({
  subject: `Urgent: Task Deadline Approaching — "${task.title}"`,
  html: layout({
    preheader: `Task "${task.title}" is due soon.`,
    title: 'Task Deadline Reminder',
    actorBadge: 'Deadline Reminder',
    ctaLabel: 'Open Task',
    ctaUrl: `/company/operations/tasks/${task.id}`,
    details: {
      'Task': task.title,
      'Deadline': task.dueDate ? new Date(task.dueDate).toLocaleString() : 'Urgent',
      'Event': event.title || 'Event'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${staffName},</p>
      <p style="margin: 0 0 12px;">This is an automated reminder that task <strong>"${task.title}"</strong> is approaching its scheduled deadline.</p>
    `
  }),
  text: `Task deadline reminder: "${task.title}" is due soon.`
});

const taskCompletedEmail = ({ coordinatorName, operationsStaffName, task, event }) => ({
  subject: `Task Completed: "${task.title}" (${operationsStaffName})`,
  html: layout({
    preheader: `Operations staff ${operationsStaffName} has completed task "${task.title}".`,
    title: 'Event Task Marked Complete',
    actorBadge: 'Operations Milestone',
    ctaLabel: 'Review Task Completion',
    ctaUrl: `/company/operations/tasks/${task.id}`,
    details: {
      'Task Title': task.title,
      'Completed By': operationsStaffName,
      'Event': event.title || 'Event'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Coordinator'},</p>
      <p style="margin: 0 0 12px;"><strong>${operationsStaffName}</strong> has completed operational task <strong>"${task.title}"</strong>.</p>
    `
  }),
  text: `Task "${task.title}" completed by ${operationsStaffName}.`
});

const eventScheduleUpdatedEmail = ({ recipientName, event, booking, updateDetails, isStaff = false }) => ({
  subject: `Schedule Update: ${booking.title}`,
  html: layout({
    preheader: `Run-of-show schedule updated for ${booking.title}.`,
    title: 'Event Schedule Updated',
    actorBadge: isStaff ? 'Crew Schedule Update' : 'Customer Schedule Update',
    ctaLabel: isStaff ? 'View Operations Run-Sheet' : 'View Updated Timeline',
    ctaUrl: isStaff ? `/company/operations/events/${event.id}` : '/portal/bookings',
    details: {
      'Event': booking.title,
      'Schedule Revision': updateDetails || 'Timeline adjusted'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
      <p style="margin: 0 0 12px;">Please take note of schedule revisions made to the run-of-show for <strong>${booking.title}</strong>.</p>
    `
  }),
  text: `Schedule updated for ${booking.title}: ${updateDetails}`
});

const eventReminderEmail = ({ customerName, event, booking }) => ({
  subject: `Tomorrow is the Day! ${booking.title} with AZRA`,
  html: layout({
    preheader: `Your celebration is tomorrow! Our team is ready.`,
    title: 'Your Celebration is Tomorrow!',
    actorBadge: 'Event Eve Reminder',
    ctaLabel: 'View On-Day Coordinator Contacts',
    ctaUrl: '/portal/bookings',
    details: {
      'Event Title': booking.title,
      'Date': new Date(event.eventDate || booking.preferredDate).toLocaleDateString('en-US', { dateStyle: 'full' }),
      'Venue Location': booking.locationName,
      'On-Day Senior Director': booking.assignedCoordinator?.fullName || 'Senior Director'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">The moment has arrived! Our master coordinators, banquet chefs, and production crew are all prepared to make your celebration truly unforgettable tomorrow.</p>
      <p style="margin: 0;">Relax and enjoy your special day — we will handle every detail.</p>
    `
  }),
  text: `Dear ${customerName},\n\nYour celebration ${booking.title} is tomorrow! Relax and enjoy your day.`
});

const eventCompletedEmail = ({ customerName, booking, coordinatorName }) => ({
  subject: `Congratulations on a Spectacular Celebration! — ${booking.title}`,
  html: layout({
    preheader: `Thank you for celebrating with AZRA.`,
    title: 'Celebration Completed Successfully!',
    actorBadge: 'Celebration Milestone',
    ctaLabel: 'Leave a Review',
    ctaUrl: '/portal/reviews',
    details: {
      'Event': booking.title,
      'Produced By': coordinatorName || 'AZRA Executive Team'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">It was our immense honor to host and manage <strong>${booking.title}</strong>. We hope you and your guests made cherished memories that last a lifetime.</p>
      <p style="margin: 0;">We would be deeply grateful if you could share your feedback with us.</p>
    `
  }),
  text: `Dear ${customerName},\n\nThank you for celebrating with AZRA! Leave a review: ${config.frontendUrl}/portal/reviews`
});

const eventCancelledEmail = ({ recipientName, booking, reason, isStaff = false }) => ({
  subject: `Notice: Event Production Cancelled — ${booking.title}`,
  html: layout({
    preheader: `Event ${booking.title} has been cancelled.`,
    title: 'Event Execution Cancelled',
    actorBadge: isStaff ? 'Operations Cancellation' : 'Customer Notice',
    ctaLabel: isStaff ? 'Open Operations Roster' : 'View Account Status',
    ctaUrl: isStaff ? '/company/operations' : '/portal/bookings',
    details: {
      'Event Title': booking.title,
      'Reason': reason || 'Administrative cancellation'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
      <p style="margin: 0 0 12px;">This notice confirms that execution for <strong>${booking.title}</strong> has been cancelled.</p>
    `
  }),
  text: `Event ${booking.title} has been cancelled: ${reason}`
});

// =========================================================================
// 8. MANAGEMENT AND INTERNAL NOTIFICATIONS
// =========================================================================

const newBookingAlertEmail = ({ coordinatorName, booking }) => ({
  subject: `Internal Alert: New Booking Needs Coordinator Assignment (${booking.reference})`,
  html: layout({
    preheader: `Unassigned booking ${booking.reference} requires coordinator assignment.`,
    title: 'New Booking Alert',
    actorBadge: 'Executive & Coordinator Alert',
    ctaLabel: 'Assign Coordinator',
    ctaUrl: `/company/bookings/${booking.id}`,
    details: {
      'Booking Ref': booking.reference,
      'Event': booking.title,
      'Guest Count': `${booking.guestCount} Guests`,
      'Estimated Value': booking.budgetEstimate ? `ETB ${Number(booking.budgetEstimate).toLocaleString()}` : 'Custom Proposal'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Operations Director'},</p>
      <p style="margin: 0 0 12px;">A new booking has entered the system and requires assignment to a Lead Coordinator.</p>
    `
  }),
  text: `New Booking Alert: ${booking.reference} needs coordinator assignment.`
});

const paymentVerificationRequiredEmail = ({ financeOfficerName, payment, booking }) => ({
  subject: `Urgent Finance Alert: Bank Transfer Awaiting Verification (${payment.reference || 'PAY-REF'})`,
  html: layout({
    preheader: `Payment of ETB ${Number(payment.amount).toLocaleString()} requires verification.`,
    title: 'Payment Verification Required',
    actorBadge: 'Finance Department Action',
    ctaLabel: 'Verify Payment',
    ctaUrl: `/company/finance/payments/${payment.id}`,
    details: {
      'Payment Ref': payment.reference || 'PAY-REF',
      'Amount': `ETB ${Number(payment.amount).toLocaleString()}`,
      'Customer': booking.customer?.fullName || 'Customer'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${financeOfficerName || 'Finance Officer'},</p>
      <p style="margin: 0 0 12px;">Customer payment proof is queued and requires bank statement verification.</p>
    `
  }),
  text: `Payment verification required: ${payment.amount} ETB for ${booking.reference}.`
});

const managementApprovalRequiredEmail = ({ executiveName, coordinatorName, approvalType, details }) => ({
  subject: `Management Approval Required: ${approvalType}`,
  html: layout({
    preheader: `Coordinator ${coordinatorName} requested executive approval.`,
    title: 'Executive Approval Required',
    actorBadge: 'Executive Administration',
    ctaLabel: 'Review & Approve Request',
    ctaUrl: '/company/admin/approvals',
    details: {
      'Approval Request': approvalType,
      'Requested By': coordinatorName,
      'Details': details || 'Discount or custom vendor authorization'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${executiveName || 'Executive Director'},</p>
      <p style="margin: 0 0 12px;">Coordinator <strong>${coordinatorName}</strong> has submitted an item requiring executive administration sign-off.</p>
    `
  }),
  text: `Management approval required for ${approvalType} by ${coordinatorName}.`
});

const approvalDecisionEmail = ({ coordinatorName, approvalType, decision, notes }) => ({
  subject: `Executive Decision: ${approvalType} — ${decision}`,
  html: layout({
    preheader: `Executive administration has rendered a decision on your request.`,
    title: `Approval Request ${decision}`,
    actorBadge: 'Executive Administration Decision',
    ctaLabel: 'View Approval History',
    ctaUrl: '/company/admin/approvals',
    details: {
      'Request': approvalType,
      'Decision': decision,
      'Notes': notes || 'Approved per standard executive delegation'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${coordinatorName},</p>
      <p style="margin: 0 0 12px;">Your request for <strong>${approvalType}</strong> has been <strong>${decision}</strong> by Executive Administration.</p>
    `
  }),
  text: `Approval request ${approvalType} has been ${decision}. Notes: ${notes}`
});

const importantEventIssueReportedEmail = ({ coordinatorName, operationsStaffName, event, issueDescription }) => ({
  subject: `⚠️ Operational Issue Reported: ${event.title || 'Event'}`,
  html: layout({
    preheader: `Field issue reported by ${operationsStaffName}.`,
    title: 'On-Site Issue Reported',
    actorBadge: 'Critical Coordinator Alert',
    ctaLabel: 'View Operations Console',
    ctaUrl: `/company/operations/events/${event.id}`,
    details: {
      'Event': event.title || 'Event',
      'Reported By': operationsStaffName,
      'Urgency': 'Immediate Attention'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${coordinatorName || 'Lead Coordinator'},</p>
      <div style="background-color: ${BG_COLOR}; border: 1px solid ${BORDER_COLOR}; padding: 14px; border-radius: 8px; color: ${TEXT_DARK}; margin-bottom: 14px;">
        <strong>Issue:</strong> ${issueDescription}
      </div>
      <p style="margin: 0;">Please contact field operations staff immediately to resolve.</p>
    `
  }),
  text: `Operational issue reported for ${event.title} by ${operationsStaffName}: ${issueDescription}`
});

const criticalOperationalAlertEmail = ({ executiveName, alertTitle, alertDetails }) => ({
  subject: `🚨 CRITICAL ALERT: ${alertTitle}`,
  html: layout({
    preheader: 'Urgent notification requiring executive management oversight.',
    title: 'Critical Operational Alert',
    actorBadge: 'Executive Emergency Protocol',
    ctaLabel: 'Open Executive Dashboard',
    ctaUrl: '/company/dashboard',
    details: {
      'Alert': alertTitle,
      'Timestamp': new Date().toUTCString(),
      'Level': 'CRITICAL'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${executiveName || 'Executive Administration'},</p>
      <div style="background-color: ${BG_COLOR}; border: 1px solid ${BORDER_COLOR}; padding: 14px; margin-bottom: 14px; color: ${TEXT_DARK}; font-size: 13.5px; border-radius: 8px;">
        ${alertDetails}
      </div>
    `
  }),
  text: `CRITICAL ALERT: ${alertTitle} - ${alertDetails}`
});

const financialReportReadyEmail = ({ executiveName, periodName, summaryMetrics }) => ({
  subject: `Monthly Financial & Operational Report Ready: ${periodName || 'Current Month'}`,
  html: layout({
    preheader: 'Executive financial summary is ready for review.',
    title: 'Financial Report Ready for Executive Review',
    actorBadge: 'Executive Financial Summary',
    ctaLabel: 'Open Financial Reports',
    ctaUrl: '/company/finance',
    details: summaryMetrics || {
      'Period': periodName || 'Current Month',
      'Status': 'Reconciled & Ready'
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${executiveName || 'Executive Administration'},</p>
      <p style="margin: 0 0 12px;">The financial statement and event revenue performance metrics for <strong>${periodName || 'this period'}</strong> are prepared.</p>
    `
  }),
  text: `Financial report ready for ${periodName}. Review in portal: ${config.frontendUrl}/company/finance`
});

// =========================================================================
// 9. REVIEW AND FEEDBACK NOTIFICATIONS
// =========================================================================

const reviewRequestEmail = ({ customerName, booking }) => ({
  subject: `How Was Your Experience With AZRA? — ${booking.title}`,
  html: layout({
    preheader: 'Share your feedback and review your celebration experience.',
    title: 'We Value Your Feedback',
    actorBadge: 'Customer Review',
    ctaLabel: 'Submit Your Review',
    ctaUrl: `/portal/reviews?bookingId=${booking.id}`,
    details: {
      'Event': booking.title,
      'Celebrated On': new Date(booking.preferredDate).toLocaleDateString('en-US', { dateStyle: 'full' })
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">We hope your celebration for <strong>${booking.title}</strong> was truly magical! We are constantly refining our service and would love to hear your thoughts.</p>
      <p style="margin: 0;">Taking 2 minutes to leave a review helps our team continue delivering world-class hospitality.</p>
    `
  }),
  text: `Dear ${customerName},\n\nPlease leave a review for ${booking.title}: ${config.frontendUrl}/portal/reviews?bookingId=${booking.id}`
});

const reviewSubmittedEmail = ({ recipientName, customerName, booking, rating, reviewText, isExecutive = false }) => ({
  subject: `New Customer Review Received (${rating} Stars) — ${customerName}`,
  html: layout({
    preheader: `New review submitted by ${customerName}.`,
    title: `New Customer Review: ${'★'.repeat(rating || 5)} (${rating || 5}/5)`,
    actorBadge: isExecutive ? 'Executive Review Board' : 'Coordinator Review Notice',
    ctaLabel: 'View in Reviews Manager',
    ctaUrl: isExecutive ? '/company/admin/reviews' : '/company/reviews',
    details: {
      'Customer': customerName,
      'Event': booking.title,
      'Rating': `${rating || 5} out of 5 Stars`
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${recipientName},</p>
      <p style="margin: 0 0 12px;"><strong>${customerName}</strong> has submitted a customer review:</p>
      <div style="background-color: ${BG_COLOR}; border: 1px solid ${BORDER_COLOR}; padding: 14px; border-radius: 10px; font-style: italic; color: ${TEXT_DARK}; font-size: 13.5px;">
        &ldquo;${reviewText || 'Exceptional event management service.'}&rdquo;
      </div>
    `
  }),
  text: `New review by ${customerName}: ${rating} Stars. "${reviewText}"`
});

const feedbackReceivedConfirmationEmail = ({ customerName, booking }) => ({
  subject: `Thank You: Your Feedback for ${booking.title} Has Been Received`,
  html: layout({
    preheader: 'Your feedback has been received and shared with our executive team.',
    title: 'Thank You for Your Valued Feedback',
    actorBadge: 'Customer Feedback',
    ctaLabel: 'View My Reviews',
    ctaUrl: '/portal/reviews',
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">Thank you for taking the time to share your review for <strong>${booking.title}</strong>. Your feedback has been shared directly with your Event Director and our Executive Board.</p>
    `
  }),
  text: `Dear ${customerName},\n\nThank you for your review of ${booking.title}. It has been received.`
});

const thankYouForReviewEmail = ({ customerName }) => ({
  subject: 'A Sincere Thank You From the AZRA Executive Team',
  html: layout({
    preheader: 'A token of our gratitude for your wonderful review.',
    title: 'Thank You From the AZRA Team',
    actorBadge: 'Client Appreciation',
    ctaLabel: 'Explore Future Celebrations',
    ctaUrl: '/portal/dashboard',
    bodyHtml: `
      <p style="margin: 0 0 12px;">Dear ${customerName},</p>
      <p style="margin: 0 0 12px;">We want to personally express our heartfelt gratitude for choosing AZRA and sharing your review. We look forward to planning your future family and milestone celebrations.</p>
    `
  }),
  text: `Dear ${customerName},\n\nThank you for your wonderful review! We look forward to hosting your future celebrations.`
});

const contractDeadlineDueTodayEmail = ({ recipientName, customerName, contract = {}, booking = {}, deadlineDayEAT, isCoordinator = false }) => {
  const contractReference = resolveContractReference(contract, booking);
  const eventName = booking?.title || booking?.reference || 'Event Agreement';
  return {
  subject: `Action Required Today: Contract Signing Deadline (${contractReference})`,
  html: layout({
    preheader: `Physical contract signing deadline is today (${deadlineDayEAT} EAT).`,
    title: isCoordinator ? 'Contract Signing Deadline Is Today' : 'Contract Signing Due Today (7 Days Before Event)',
    actorBadge: isCoordinator ? 'Coordinator Deadline Alert' : 'Customer Action Required Today',
    ctaLabel: isCoordinator ? 'Open Contract in Company Portal' : 'Open Contract Portal',
    ctaUrl: isCoordinator
      ? `/company/contracts${booking?.id ? `?bookingId=${encodeURIComponent(booking.id)}` : ''}`
      : '/portal/contracts',
    details: {
      'Contract Reference': escapeHtml(contractReference),
      'Customer': escapeHtml(customerName || (isCoordinator ? 'Customer' : recipientName) || 'Customer'),
      'Event': escapeHtml(eventName),
      'Contract Status': escapeHtml(contract.status || 'AWAITING_CUSTOMER_SIGNATURE'),
      'Event Date': booking?.preferredDate ? new Date(booking.preferredDate).toLocaleDateString('en-US', { timeZone: 'Africa/Addis_Ababa', dateStyle: 'medium' }) : 'TBD',
      'Signing Deadline': `${deadlineDayEAT} (23:59 EAT)`
    },
    bodyHtml: `
      <p style="margin: 0 0 12px;">Hello ${escapeHtml(recipientName || 'Client')},</p>
      <p style="margin: 0 0 12px;">Because your event is 7 calendar days away, both parties must complete physical handwritten signing and upload the signed scan <strong>today (${deadlineDayEAT} EAT)</strong>.</p>
    `
  }),
  text: `Contract ${contractReference} signing for ${eventName} is due today (${deadlineDayEAT} EAT). Open: ${config.frontendUrl}${isCoordinator ? `/company/contracts${booking?.id ? `?bookingId=${encodeURIComponent(booking.id)}` : ''}` : '/portal/contracts'}`
  };
};

const contractDeadlineOverdueEmail = ({ recipientName, customerName, contract = {}, booking = {}, deadlineDayEAT, isCoordinator = false }) => {
  const contractReference = resolveContractReference(contract, booking);
  const eventName = booking?.title || booking?.reference || 'Event Agreement';
  return {
  subject: `OVERDUE: Physical Contract Signing Missed Deadline (${contractReference})`,
  html: layout({
    preheader: `Contract signing deadline (${deadlineDayEAT} EAT) passed without completed dual-signed upload.`,
    title: isCoordinator ? 'Overdue Physical Contract Alert' : 'Contract Signing Deadline Passed (OVERDUE)',
    actorBadge: 'OVERDUE Contract Deadline',
    ctaLabel: isCoordinator ? 'Follow Up on Overdue Contract' : 'View Contract Status',
    ctaUrl: isCoordinator
      ? `/company/contracts${booking?.id ? `?bookingId=${encodeURIComponent(booking.id)}` : ''}`
      : '/portal/contracts',
    details: {
      'Contract Reference': escapeHtml(contractReference),
      'Customer': escapeHtml(customerName || (isCoordinator ? 'Customer' : recipientName) || 'Customer'),
      'Event': escapeHtml(eventName),
      'Contract Status': escapeHtml(contract.status || 'OVERDUE'),
      'Deadline Missed': `${deadlineDayEAT} (7 days before event)`,
      'Booking Status': 'Unconfirmed (Not Automatically Cancelled)'
    },
    bodyHtml: isCoordinator
      ? `<p style="margin: 0 0 12px;">Hello ${escapeHtml(recipientName || 'Coordinator')},</p><p style="margin: 0 0 12px;">Contract <strong>${escapeHtml(contractReference)}</strong> for ${escapeHtml(eventName)} and customer ${escapeHtml(customerName || 'Customer')} reached its 7-day signing deadline (${deadlineDayEAT}) without a completed physical upload and is now marked <strong>OVERDUE</strong>. Follow up with the customer or escalate to Executive Administration for a late-signing exception. Do not proceed to event execution until resolved.</p>`
      : `<p style="margin: 0 0 12px;">Dear ${escapeHtml(recipientName || 'Client')},</p><p style="margin: 0 0 12px;">The 7-day contract signing deadline (${deadlineDayEAT} EAT) for <strong>${escapeHtml(eventName)}</strong> (<strong>${escapeHtml(contractReference)}</strong>) has passed without a completed signed physical contract scan. Your booking remains unconfirmed and requires Executive Administration late-signing approval (or a new future event date) before confirmation can proceed.</p>`
  }),
  text: `Contract signing deadline (${deadlineDayEAT}) for ${eventName}, contract ${contractReference}, is OVERDUE. Review: ${config.frontendUrl}${isCoordinator ? `/company/contracts${booking?.id ? `?bookingId=${encodeURIComponent(booking.id)}` : ''}` : '/portal/contracts'}`
  };
};

// Support Management
const supportTicketEventEmail = ({
  recipientName,
  headline,
  message = '',
  ticket,
  actorBadge = 'AZRA Support',
  ctaLabel = 'View Support Request',
  ctaPath = ''
}) => {
  const safeTicket = ticket || {};
  const formatLabel = (value) =>
    String(value || '')
      .toLowerCase()
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  const details = {};
  if (safeTicket.ticketNumber) details['Ticket Number'] = escapeHtml(safeTicket.ticketNumber);
  if (safeTicket.subject) details['Subject'] = escapeHtml(safeTicket.subject);
  if (safeTicket.category) details['Category'] = escapeHtml(formatLabel(safeTicket.category));
  if (safeTicket.status) details['Status'] = escapeHtml(formatLabel(safeTicket.status));

  return {
    subject: safeTicket.ticketNumber
      ? `[${safeTicket.ticketNumber}] ${headline || 'Support Ticket Update'}`
      : headline || 'Support Ticket Update',
    html: layout({
      preheader: `${headline || 'Support ticket update'}${safeTicket.ticketNumber ? ` - ${safeTicket.ticketNumber}` : ''}`,
      title: escapeHtml(headline || 'Support Ticket Update'),
      actorBadge,
      details,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(recipientName || 'AZRA User')},</p>
        <p style="margin: 0 0 12px;">${escapeHtml(message)}</p>
        <p style="margin: 0;">You can review the full conversation and history securely in your AZRA portal.</p>
      `,
      ctaLabel,
      ctaUrl: ctaPath || '/portal/support'
    }),
    text: [
      `Dear ${recipientName || 'AZRA User'},`,
      '',
      message,
      '',
      safeTicket.ticketNumber ? `Ticket: ${safeTicket.ticketNumber}` : null,
      safeTicket.subject ? `Subject: ${safeTicket.subject}` : null,
      ctaPath ? `View: ${(config.frontendUrl || '').replace(/\/$/, '')}${ctaPath}` : null
    ]
      .filter(Boolean)
      .join('\n')
  };
};

module.exports = {
  // Support
  supportTicketEventEmail,
  // Account
  welcomeEmail,
  verificationEmail,
  verificationReminderEmail,
  passwordResetEmail,
  recoveryEmailVerificationEmail,
  passwordChangedEmail,
  accountSecurityAlertEmail,
  employeeBranchAssignmentEmail,
  // Booking
  newBookingRequestCoordinatorEmail,
  bookingRequestReceivedCustomerEmail,
  bookingUnderReviewEmail,
  additionalInfoRequiredEmail,
  customerInfoSubmittedEmail,
  bookingApprovedEmail,
  bookingRejectedEmail,
  bookingCancelledEmail,
  bookingRescheduledEmail,
  bookingExpiredEmail,
  // Consultation
  consultationScheduledEmail,
  consultationUpdatedEmail,
  consultationCancelledEmail,
  consultationReminderEmail,
  newConsultationRequestEmail,
  // Quotation
  quotationCreatedAndSentEmail,
  quotationUpdatedEmail,
  quotationAcceptedEmail,
  quotationRejectedEmail,
  quotationAcceptanceConfirmationEmail,
  // Contract
  contractReadyForSigningEmail,
  contractSignedByCustomerEmail,
  contractSignedByRepresentativeEmail,
  contractFullySignedEmail,
  contractUpdatedEmail,
  contractSigningReminderEmail,
  contractDeadlineDueTodayEmail,
  contractDeadlineOverdueEmail,
  // Payment
  paymentInstructionsEmail,
  paymentGatewayConfirmedCustomerEmail,
  paymentSubmittedEmail,
  paymentGatewayVerifiedFinanceEmail,
  paymentVerifiedEmail,
  paymentFailedCustomerEmail,
  paymentRejectedEmail,
  coordinatorPaymentNotificationEmail,
  depositPaymentConfirmationEmail,
  outstandingBalanceReminderEmail,
  finalPaymentVerifiedEmail,
  refundRequestedEmail,
  refundDecisionEmail,
  refundProcessedEmail,
  // Event Execution
  eventConfirmedEmail,
  eventPreparationStartedEmail,
  eventProgressUpdatedEmail,
  eventTaskAssignedEmail,
  taskDeadlineReminderEmail,
  taskCompletedEmail,
  eventScheduleUpdatedEmail,
  eventReminderEmail,
  eventCompletedEmail,
  eventCancelledEmail,
  // Management & Internal
  newBookingAlertEmail,
  paymentVerificationRequiredEmail,
  managementApprovalRequiredEmail,
  approvalDecisionEmail,
  importantEventIssueReportedEmail,
  criticalOperationalAlertEmail,
  financialReportReadyEmail,
  // Review & Feedback
  reviewRequestEmail,
  reviewSubmittedEmail,
  feedbackReceivedConfirmationEmail,
  thankYouForReviewEmail
};

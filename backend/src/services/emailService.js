const emailNotificationService = require('./emailNotificationService');
const { sendRawMail } = require('../config/mailer');
const { verificationEmail, welcomeEmail } = require('./emailTemplates');
const logger = require('../utils/logger');

const sentEmails = [];

const recordEmail = (entry) => {
  sentEmails.push(entry);
  if (sentEmails.length > 100) {
    sentEmails.shift();
  }
};

const sendVerificationEmail = async ({ to, fullName, verifyUrl }) => {
  try {
    const res = await emailNotificationService.sendVerification({ email: to, fullName }, verifyUrl);
    recordEmail({ type: 'verification', to, subject: 'Verify Your Email Address - Azera Events', verifyUrl });
    return res;
  } catch (err) {
    logger.error(`Error in sendVerificationEmail: ${err.message}`);
    const template = verificationEmail({ fullName, verifyUrl });
    const result = await sendRawMail({ to, ...template });
    recordEmail({ type: 'verification', to, subject: template.subject, html: template.html, text: template.text, verifyUrl });
    return result;
  }
};

const sendWelcomeEmail = async ({ to, fullName }) => {
  try {
    const res = await emailNotificationService.sendWelcome({ email: to, fullName });
    recordEmail({ type: 'welcome', to, subject: 'Welcome to Azera Events & Celebrations' });
    return res;
  } catch (err) {
    logger.error(`Error in sendWelcomeEmail: ${err.message}`);
    const template = welcomeEmail({ fullName });
    const result = await sendRawMail({ to, ...template });
    recordEmail({ type: 'welcome', to, subject: template.subject, html: template.html, text: template.text });
    return result;
  }
};

const sendPasswordReset = async (customer, resetUrl) => {
  const result = await emailNotificationService.sendPasswordReset(customer, resetUrl);
  recordEmail({ type: 'customer-password-reset', to: customer.email, resetUrl });
  return result;
};

const sendPasswordChanged = async (customer) => {
  const result = await emailNotificationService.sendPasswordChanged(customer);
  recordEmail({ type: 'customer-password-reset-confirmation', to: customer.email });
  return result;
};

const sendEmployeePasswordReset = async (employee, resetUrl) => {
  const result = await emailNotificationService.sendEmployeePasswordReset(employee, resetUrl);
  recordEmail({ type: 'employee-password-reset', to: employee.email, resetUrl });
  return result;
};

const sendRecoveryEmailVerification = async (employee, verifyUrl, actor) => {
  const result = await emailNotificationService.sendRecoveryEmailVerification(employee, verifyUrl, actor);
  recordEmail({ type: 'recovery-email-verification', to: employee.email, verifyUrl });
  return result;
};

const sendEmployeePasswordChanged = async (employee) => {
  const result = await emailNotificationService.sendEmployeePasswordChanged(employee);
  recordEmail({ type: 'employee-password-reset-confirmation', to: employee.email });
  return result;
};

const getSentEmails = () => sentEmails.slice();
const clearSentEmails = () => {
  sentEmails.length = 0;
};

module.exports = {
  emailNotificationService,
  sendVerificationEmail,
  sendWelcomeEmail,
  getSentEmails,
  clearSentEmails,
  // Direct access to all 9 category methods
  sendWelcome: (...args) => emailNotificationService.sendWelcome(...args),
  sendVerification: (...args) => emailNotificationService.sendVerification(...args),
  sendVerificationReminder: (...args) => emailNotificationService.sendVerificationReminder(...args),
  sendPasswordReset,
  sendEmployeePasswordReset,
  sendRecoveryEmailVerification,
  sendPasswordChanged,
  sendEmployeePasswordChanged,
  sendSecurityAlert: (...args) => emailNotificationService.sendSecurityAlert(...args),
  sendNewBookingRequest: (...args) => emailNotificationService.sendNewBookingRequest(...args),
  sendBookingUnderReview: (...args) => emailNotificationService.sendBookingUnderReview(...args),
  sendAdditionalInfoRequired: (...args) => emailNotificationService.sendAdditionalInfoRequired(...args),
  sendCustomerInfoSubmitted: (...args) => emailNotificationService.sendCustomerInfoSubmitted(...args),
  sendBookingApproved: (...args) => emailNotificationService.sendBookingApproved(...args),
  sendBookingRejected: (...args) => emailNotificationService.sendBookingRejected(...args),
  sendBookingCancelled: (...args) => emailNotificationService.sendBookingCancelled(...args),
  sendBookingRescheduled: (...args) => emailNotificationService.sendBookingRescheduled(...args),
  sendConsultationScheduled: (...args) => emailNotificationService.sendConsultationScheduled(...args),
  sendConsultationUpdated: (...args) => emailNotificationService.sendConsultationUpdated(...args),
  sendConsultationCancelled: (...args) => emailNotificationService.sendConsultationCancelled(...args),
  sendConsultationReminder: (...args) => emailNotificationService.sendConsultationReminder(...args),
  sendNewConsultationRequest: (...args) => emailNotificationService.sendNewConsultationRequest(...args),
  sendQuotationCreatedAndSent: (...args) => emailNotificationService.sendQuotationCreatedAndSent(...args),
  sendQuotationUpdated: (...args) => emailNotificationService.sendQuotationUpdated(...args),
  sendQuotationAccepted: (...args) => emailNotificationService.sendQuotationAccepted(...args),
  sendQuotationRejected: (...args) => emailNotificationService.sendQuotationRejected(...args),
  sendQuotationAcceptanceConfirmation: (...args) => emailNotificationService.sendQuotationAcceptanceConfirmation(...args),
  sendContractReadyForSigning: (...args) => emailNotificationService.sendContractReadyForSigning(...args),
  sendContractSignedByCustomer: (...args) => emailNotificationService.sendContractSignedByCustomer(...args),
  sendContractSignedByRepresentative: (...args) => emailNotificationService.sendContractSignedByRepresentative(...args),
  sendContractFullySigned: (...args) => emailNotificationService.sendContractFullySigned(...args),
  sendContractUpdated: (...args) => emailNotificationService.sendContractUpdated(...args),
  sendContractSigningReminder: (...args) => emailNotificationService.sendContractSigningReminder(...args),
  sendPaymentInstructions: (...args) => emailNotificationService.sendPaymentInstructions(...args),
  sendChapaPaymentConfirmedPendingFinance: (...args) => emailNotificationService.sendChapaPaymentConfirmedPendingFinance(...args),
  sendPaymentSubmitted: (...args) => emailNotificationService.sendPaymentSubmitted(...args),
  sendPaymentVerified: (...args) => emailNotificationService.sendPaymentVerified(...args),
  sendPaymentFailedNotification: (...args) => emailNotificationService.sendPaymentFailedNotification(...args),
  sendPaymentRejected: (...args) => emailNotificationService.sendPaymentRejected(...args),
  sendCoordinatorPaymentUpdate: (...args) => emailNotificationService.sendCoordinatorPaymentUpdate(...args),
  sendDepositConfirmation: (...args) => emailNotificationService.sendDepositConfirmation(...args),
  sendOutstandingBalanceReminder: (...args) => emailNotificationService.sendOutstandingBalanceReminder(...args),
  sendFinalPaymentVerified: (...args) => emailNotificationService.sendFinalPaymentVerified(...args),
  sendRefundRequested: (...args) => emailNotificationService.sendRefundRequested(...args),
  sendRefundDecision: (...args) => emailNotificationService.sendRefundDecision(...args),
  sendRefundProcessed: (...args) => emailNotificationService.sendRefundProcessed(...args),
  sendEventConfirmed: (...args) => emailNotificationService.sendEventConfirmed(...args),
  sendEventPrepStarted: (...args) => emailNotificationService.sendEventPrepStarted(...args),
  sendEventProgressUpdated: (...args) => emailNotificationService.sendEventProgressUpdated(...args),
  sendEventTaskAssigned: (...args) => emailNotificationService.sendEventTaskAssigned(...args),
  sendTaskDeadlineReminder: (...args) => emailNotificationService.sendTaskDeadlineReminder(...args),
  sendTaskCompleted: (...args) => emailNotificationService.sendTaskCompleted(...args),
  sendEventScheduleUpdated: (...args) => emailNotificationService.sendEventScheduleUpdated(...args),
  sendEventReminder: (...args) => emailNotificationService.sendEventReminder(...args),
  sendEventCompleted: (...args) => emailNotificationService.sendEventCompleted(...args),
  sendEventCancelled: (...args) => emailNotificationService.sendEventCancelled(...args),
  sendManagementApprovalRequired: (...args) => emailNotificationService.sendManagementApprovalRequired(...args),
  sendApprovalRejectionResult: (...args) => emailNotificationService.sendApprovalRejectionResult(...args),
  sendImportantEventIssueReported: (...args) => emailNotificationService.sendImportantEventIssueReported(...args),
  sendCriticalOperationalAlert: (...args) => emailNotificationService.sendCriticalOperationalAlert(...args),
  sendFinancialReportReady: (...args) => emailNotificationService.sendFinancialReportReady(...args),
  sendReviewRequest: (...args) => emailNotificationService.sendReviewRequest(...args),
  sendReviewSubmitted: (...args) => emailNotificationService.sendReviewSubmitted(...args)
};

export const UNVERIFIED_ACTION_MESSAGE =
  'Please verify your email address before performing this action.';

export function isCustomerEmailUnverified(user) {
  return Boolean(user && user.role === 'CUSTOMER' && user.emailStatus !== 'VERIFIED');
}

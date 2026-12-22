const { OAuth2Client } = require('google-auth-library');
const config = require('../config/env');
const { AppError } = require('../utils/response');

const VALID_GOOGLE_ISSUERS = new Set([
  'https://accounts.google.com',
  'accounts.google.com'
]);

let cachedClient = null;
let cachedClientId = null;

const getOAuthClient = (clientId) => {
  if (!cachedClient || cachedClientId !== clientId) {
    cachedClient = new OAuth2Client(clientId);
    cachedClientId = clientId;
  }
  return cachedClient;
};

/**
 * Verifies a Google Identity Services ID token strictly on the backend.
 * Validates cryptographic signature, audience, issuer, expiry, and email verification.
 * Returns only verified Google claims; frontend-supplied user identity fields are never trusted.
 */
const verifyGoogleIdToken = async (idToken) => {
  if (!idToken || typeof idToken !== 'string' || !idToken.trim()) {
    throw new AppError(
      'Google credential token is required.',
      400,
      null,
      'MISSING_GOOGLE_CREDENTIAL'
    );
  }

  const clientId = String(config.google?.clientId || process.env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) {
    throw new AppError(
      'Google sign-in is not configured on the server.',
      503,
      null,
      'GOOGLE_AUTH_NOT_CONFIGURED'
    );
  }

  let payload;
  try {
    const client = getOAuthClient(clientId);
    const ticket = await client.verifyIdToken({
      idToken: idToken.trim(),
      audience: clientId
    });
    payload = ticket.getPayload();
  } catch (err) {
    const message = String(err?.message || '');
    if (/too late|expired/i.test(message)) {
      throw new AppError(
        'Your Google sign-in session has expired. Please try again.',
        401,
        null,
        'GOOGLE_TOKEN_EXPIRED'
      );
    }
    throw new AppError(
      'Invalid Google sign-in credential. Please try again.',
      401,
      null,
      'INVALID_GOOGLE_TOKEN'
    );
  }

  if (!payload || typeof payload !== 'object') {
    throw new AppError('Invalid Google token payload.', 401, null, 'INVALID_GOOGLE_TOKEN');
  }

  // Defense-in-depth validation of required OIDC claims
  if (!payload.sub || typeof payload.sub !== 'string' || !payload.sub.trim()) {
    throw new AppError('Google token is missing a valid account identifier.', 401, null, 'INVALID_GOOGLE_TOKEN');
  }

  if (payload.aud !== clientId) {
    throw new AppError('Google token audience mismatch.', 401, null, 'INVALID_GOOGLE_TOKEN');
  }

  if (!VALID_GOOGLE_ISSUERS.has(payload.iss)) {
    throw new AppError('Google token issuer is not trusted.', 401, null, 'INVALID_GOOGLE_TOKEN');
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    throw new AppError(
      'Your Google sign-in session has expired. Please try again.',
      401,
      null,
      'GOOGLE_TOKEN_EXPIRED'
    );
  }

  if (!payload.email || typeof payload.email !== 'string') {
    throw new AppError('Google account did not provide an email address.', 401, null, 'INVALID_GOOGLE_TOKEN');
  }

  if (payload.email_verified !== true) {
    throw new AppError(
      'Your Google email address must be verified before signing in to AZRA.',
      403,
      null,
      'GOOGLE_EMAIL_NOT_VERIFIED'
    );
  }

  const normalizedEmail = payload.email.toLowerCase().trim();
  const fallbackName = normalizedEmail.split('@')[0] || 'AZRA Customer';
  const fullName = String(payload.name || payload.given_name || fallbackName)
    .trim()
    .slice(0, 100);
  const picture =
    typeof payload.picture === 'string' && /^https:\/\//i.test(payload.picture.trim())
      ? payload.picture.trim()
      : null;

  return {
    googleSub: payload.sub.trim(),
    email: normalizedEmail,
    fullName,
    picture
  };
};

module.exports = {
  verifyGoogleIdToken
};

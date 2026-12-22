const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');
const logger = require('../utils/logger');
const { encryptToken, decryptTokenWithMetadata } = require('../utils/tokenCrypto');

const PROVIDER_KEY = 'google_calendar_primary';
const AUTHORIZED_OAUTH_ROLES = ['COORDINATOR', 'ADMIN_DIRECTOR', 'STAFF'];

/**
 * Google Meet and Google Calendar Integration Service
 * 
 * Provides:
 * 1. Automatic Google Calendar event & Google Meet conference creation (via Google Calendar API v3 with conferenceDataVersion=1)
 * 2. Encrypted persistent Google OAuth token storage in MariaDB/MySQL via Prisma
 * 3. Startup token loading, automatic access token refresh, and revoked/expired detection
 * 4. Real-time conference updating, rescheduling, and cancellation
 * 5. Manual "Add to Calendar" Web Intent generation (clearly labeled as manual helper)
 * 6. Strict validation rejecting invented/synthetic placeholder URLs
 */
class GoogleMeetService {
  static _runtimeTokens = {
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    status: 'DISCONNECTED',
    connectedEmail: null,
    lastError: null,
    hydrated: false
  };

  static _dbLoadAttempted = false;

  /**
   * Stores Google OAuth tokens strictly in backend memory (never exposed to browser clients).
   */
  static setRuntimeTokens({
    accessToken = null,
    refreshToken = null,
    expiresIn = null,
    expiresAt = null,
    status = 'CONNECTED',
    connectedEmail = undefined,
    lastError = null,
    hydrated = true
  } = {}) {
    if (accessToken !== undefined) this._runtimeTokens.accessToken = accessToken;
    if (refreshToken !== undefined && refreshToken !== null) {
      this._runtimeTokens.refreshToken = refreshToken;
    }
    if (expiresAt) {
      this._runtimeTokens.expiresAt = new Date(expiresAt).getTime();
    } else if (expiresIn) {
      this._runtimeTokens.expiresAt = Date.now() + Number(expiresIn) * 1000;
    }
    if (status) this._runtimeTokens.status = status;
    if (connectedEmail !== undefined) this._runtimeTokens.connectedEmail = connectedEmail;
    this._runtimeTokens.lastError = lastError;
    this._runtimeTokens.hydrated = hydrated;
  }

  static clearRuntimeTokens() {
    this._runtimeTokens = {
      accessToken: null,
      refreshToken: null,
      expiresAt: null,
      status: 'DISCONNECTED',
      connectedEmail: null,
      lastError: null,
      hydrated: false
    };
    this._dbLoadAttempted = false;
  }

  static createOAuthStateToken({ userId, role }) {
    if (!userId || !AUTHORIZED_OAUTH_ROLES.includes(role)) {
      throw new AppError(
        'Only authorized Eventora coordinators, staff, or administrators can connect Google Calendar.',
        403,
        null,
        'GOOGLE_OAUTH_FORBIDDEN'
      );
    }
    return jwt.sign(
      {
        purpose: 'google_calendar_oauth',
        userId,
        role,
        nonce: crypto.randomBytes(12).toString('hex')
      },
      config.jwtSecret,
      { expiresIn: '15m' }
    );
  }

  static verifyOAuthStateToken(stateToken) {
    if (!stateToken || typeof stateToken !== 'string') {
      throw new AppError(
        'Missing OAuth authorization state. Please initiate Google Calendar connection from the Consultations page.',
        400,
        null,
        'INVALID_OAUTH_STATE'
      );
    }
    try {
      const decoded = jwt.verify(stateToken, config.jwtSecret);
      if (
        !decoded ||
        decoded.purpose !== 'google_calendar_oauth' ||
        !decoded.userId ||
        !AUTHORIZED_OAUTH_ROLES.includes(decoded.role)
      ) {
        throw new Error('Unauthorized OAuth state payload');
      }
      return decoded;
    } catch {
      throw new AppError(
        'Invalid or expired Google authorization state. Please click Connect Google Calendar again.',
        400,
        null,
        'INVALID_OAUTH_STATE'
      );
    }
  }

  /**
   * Formats a Date object or ISO string to Google Calendar format (YYYYMMDDTHHmmssZ)
   */
  static formatGoogleCalendarDate(date) {
    const dt = new Date(date);
    return isNaN(dt.getTime()) ? '' : dt.toISOString().replace(/-|:|\.\d\d\d/g, '');
  }

  /**
   * Validates whether a URL is a genuine Google Meet URL
   * Accepts authentic Google Meet conference links: https://meet.google.com/xxx-yyyy-zzz (3-4-3)
   */
  static isValidGoogleMeetUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    const official343Regex = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;
    const googleWorkspaceAliasRegex = /^https:\/\/meet\.google\.com\/_meet\/[a-z0-9_-]+$/i;

    return official343Regex.test(trimmed) || googleWorkspaceAliasRegex.test(trimmed);
  }

  /**
   * Validates, trims, lowercases, and deduplicates attendee email addresses.
   */
  static normalizeAttendees(attendees = []) {
    if (!Array.isArray(attendees)) return [];
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const seen = new Set();
    const result = [];
    for (const entry of attendees) {
      const raw = typeof entry === 'string' ? entry : entry?.email;
      if (!raw || typeof raw !== 'string') continue;
      const normalized = raw.trim().toLowerCase();
      if (!emailRegex.test(normalized) || seen.has(normalized)) continue;
      seen.add(normalized);
      result.push({ email: normalized });
    }
    return result;
  }

  /**
   * Extracts authentic Google Meet URL and Google conference request status from Calendar API event payload.
   */
  static extractConferenceDetails(eventData) {
    if (!eventData || typeof eventData !== 'object') {
      return { googleMeetLink: null, createRequestStatus: null };
    }
    const videoEntryPoint = eventData.conferenceData?.entryPoints?.find(
      (ep) => ep.entryPointType === 'video'
    );
    const candidateUrl = videoEntryPoint?.uri || eventData.hangoutLink || null;
    const googleMeetLink = candidateUrl && this.isValidGoogleMeetUrl(candidateUrl)
      ? candidateUrl.trim()
      : null;
    const createRequestStatus = eventData.conferenceData?.createRequest?.status?.statusCode || null;
    return { googleMeetLink, createRequestStatus };
  }

  /**
   * Persists encrypted OAuth tokens to MariaDB via Prisma without ever logging secrets.
   */
  static async persistTokens({
    accessToken = null,
    refreshToken = null,
    expiresIn = null,
    expiresAt = null,
    scope = null,
    connectedEmail = undefined,
    connectedById = undefined,
    status = 'CONNECTED',
    lastError = null,
    isRefresh = false
  } = {}) {
    if (typeof prisma.googleCalendarIntegration?.findUnique !== 'function') {
      return null;
    }

    const existing = await prisma.googleCalendarIntegration.findUnique({
      where: { providerKey: PROVIDER_KEY }
    }).catch(() => null);

    const resolvedExpiresAt = expiresAt
      ? new Date(expiresAt)
      : expiresIn
        ? new Date(Date.now() + Number(expiresIn) * 1000)
        : existing?.tokenExpiresAt || null;

    const encryptedAccessToken = accessToken ? encryptToken(accessToken) : existing?.encryptedAccessToken || null;
    const encryptedRefreshToken = refreshToken ? encryptToken(refreshToken) : existing?.encryptedRefreshToken || null;

    const data = {
      encryptedAccessToken,
      encryptedRefreshToken,
      tokenExpiresAt: resolvedExpiresAt,
      status,
      lastError
    };
    if (scope !== null) data.scope = scope;
    if (connectedEmail !== undefined) data.connectedEmail = connectedEmail;
    if (connectedById !== undefined) data.connectedById = connectedById;
    if (isRefresh) {
      data.lastRefreshedAt = new Date();
    } else if (!existing || existing.status !== 'CONNECTED') {
      data.connectedAt = new Date();
    }

    return prisma.googleCalendarIntegration.upsert({
      where: { providerKey: PROVIDER_KEY },
      create: {
        providerKey: PROVIDER_KEY,
        ...data,
        connectedAt: new Date()
      },
      update: data
    });
  }

  static async markAuthorizationError({ status = 'REVOKED', message }) {
    const safeMessage =
      message || 'Google Calendar authorization expired or was revoked. A coordinator must reconnect Google Calendar.';
    this._runtimeTokens.accessToken = null;
    if (status === 'REVOKED' || status === 'DISCONNECTED') {
      this._runtimeTokens.refreshToken = null;
    }
    this._runtimeTokens.status = status;
    this._runtimeTokens.lastError = safeMessage;

    if (typeof prisma.googleCalendarIntegration?.updateMany === 'function') {
      await prisma.googleCalendarIntegration.updateMany({
        where: { providerKey: PROVIDER_KEY },
        data: {
          status,
          lastError: safeMessage,
          encryptedAccessToken: null,
          ...(status === 'REVOKED' || status === 'DISCONNECTED' ? { encryptedRefreshToken: null } : {})
        }
      }).catch(() => {});
    }
  }

  /**
   * Loads encrypted Google OAuth tokens from MariaDB into backend runtime memory.
   */
  static async loadStoredTokensFromDb({ forceReload = false } = {}) {
    if (!forceReload && this._runtimeTokens.hydrated) {
      return {
        status: this._runtimeTokens.status,
        connectedEmail: this._runtimeTokens.connectedEmail,
        lastError: this._runtimeTokens.lastError
      };
    }
    if (typeof prisma.googleCalendarIntegration?.findUnique !== 'function') {
      return null;
    }

    this._dbLoadAttempted = true;
    const record = await prisma.googleCalendarIntegration.findUnique({
      where: { providerKey: PROVIDER_KEY }
    });

    if (!record) {
      this._runtimeTokens = {
        ...this._runtimeTokens,
        accessToken: null,
        refreshToken: null,
        expiresAt: null,
        status: 'DISCONNECTED',
        connectedEmail: null,
        lastError: null,
        hydrated: true
      };
      return { status: 'DISCONNECTED', connectedEmail: null, lastError: null, record: null };
    }

    if (['DISCONNECTED', 'REVOKED'].includes(record.status) || !record.encryptedRefreshToken) {
      this._runtimeTokens = {
        ...this._runtimeTokens,
        accessToken: null,
        refreshToken: null,
        expiresAt: null,
        status: record.status || 'DISCONNECTED',
        connectedEmail: record.connectedEmail || null,
        lastError: record.lastError || null,
        hydrated: true
      };
      return {
        status: record.status,
        connectedEmail: record.connectedEmail || null,
        lastError: record.lastError || null,
        record
      };
    }

    try {
      const refreshMeta = decryptTokenWithMetadata(record.encryptedRefreshToken);
      const accessMeta = record.encryptedAccessToken
        ? decryptTokenWithMetadata(record.encryptedAccessToken)
        : { plaintext: null, usedLegacyFallbackKey: false };
      const refreshToken = refreshMeta.plaintext;
      const accessToken = accessMeta.plaintext;

      // Seamless zero-downtime migration from legacy fallback secret to dedicated GOOGLE_TOKEN_ENCRYPTION_KEY
      if (refreshMeta.usedLegacyFallbackKey || accessMeta.usedLegacyFallbackKey) {
        const reencryptedRefresh = encryptToken(refreshToken);
        const reencryptedAccess = accessToken ? encryptToken(accessToken) : null;
        const migrationData = {
          encryptedRefreshToken: reencryptedRefresh,
          ...(reencryptedAccess ? { encryptedAccessToken: reencryptedAccess } : {})
        };
        if (typeof prisma.googleCalendarIntegration?.update === 'function') {
          await prisma.googleCalendarIntegration.update({
            where: { providerKey: PROVIDER_KEY },
            data: migrationData
          }).catch(() => {});
        } else if (typeof prisma.googleCalendarIntegration?.updateMany === 'function') {
          await prisma.googleCalendarIntegration.updateMany({
            where: { providerKey: PROVIDER_KEY },
            data: migrationData
          }).catch(() => {});
        }
      }

      this.setRuntimeTokens({
        accessToken,
        refreshToken,
        expiresAt: record.tokenExpiresAt,
        status: record.status || 'CONNECTED',
        connectedEmail: record.connectedEmail || null,
        lastError: record.lastError || null,
        hydrated: true
      });
      return {
        status: record.status || 'CONNECTED',
        connectedEmail: record.connectedEmail || null,
        lastError: record.lastError || null,
        record
      };
    } catch (decryptErr) {
      const msg = 'Stored Google Calendar authorization could not be decrypted. Please reconnect Google Calendar.';
      logger.warn('[GoogleMeetService] Failed to decrypt stored Google OAuth tokens', { error: decryptErr.message });
      await this.markAuthorizationError({ status: 'EXPIRED', message: msg });
      return { status: 'EXPIRED', connectedEmail: record.connectedEmail || null, lastError: msg, record };
    }
  }

  /**
   * Called when backend starts: restores Google Calendar OAuth tokens from MariaDB
   * and refreshes the access token proactively if needed.
   */
  static async initializeFromDatabase() {
    try {
      const loaded = await this.loadStoredTokensFromDb({ forceReload: true });
      if (!loaded || !this._runtimeTokens.refreshToken) {
        logger.info(`[GoogleMeetService] Startup Google Calendar status: ${loaded?.status || 'DISCONNECTED'}`);
        return loaded;
      }

      const isExpiredOrSoon =
        !this._runtimeTokens.accessToken ||
        (this._runtimeTokens.expiresAt && Date.now() >= this._runtimeTokens.expiresAt - 120000);

      if (isExpiredOrSoon) {
        await this.refreshAccessToken({ refreshToken: this._runtimeTokens.refreshToken });
      }
      logger.info(`[GoogleMeetService] Restored persistent Google Calendar authorization (${this._runtimeTokens.connectedEmail || 'connected'})`);
      return { status: 'CONNECTED', connectedEmail: this._runtimeTokens.connectedEmail };
    } catch (err) {
      logger.warn('[GoogleMeetService] Startup Google Calendar restoration status', { error: err.message });
      return { status: this._runtimeTokens.status, error: err.message };
    }
  }

  /**
   * Returns sanitized integration metadata ONLY (never returns tokens).
   */
  static async getIntegrationStatus() {
    const dbState = await this.loadStoredTokensFromDb({ forceReload: true }).catch(() => null);
    const hasEnvFallback = Boolean(process.env.GOOGLE_OAUTH_ACCESS_TOKEN || process.env.GOOGLE_OAUTH_REFRESH_TOKEN);
    const hasRuntime = Boolean(this._runtimeTokens.refreshToken || this._runtimeTokens.accessToken);
    const effectiveStatus =
      dbState?.status && dbState.status !== 'DISCONNECTED'
        ? dbState.status
        : hasRuntime || hasEnvFallback
          ? 'CONNECTED'
          : 'DISCONNECTED';
    const connected = effectiveStatus === 'CONNECTED' && (hasRuntime || hasEnvFallback);

    let statusMessage = 'Google Calendar is connected and ready for automatic Google Meet links.';
    if (effectiveStatus === 'REVOKED') {
      statusMessage = dbState?.lastError || 'Google Calendar authorization was revoked or expired. Please reconnect Google Calendar.';
    } else if (effectiveStatus === 'EXPIRED') {
      statusMessage = dbState?.lastError || 'Google Calendar authorization expired. Please reconnect Google Calendar.';
    } else if (!connected) {
      statusMessage = 'Google Calendar is not connected. A coordinator must authorize Google Calendar once.';
    }

    return {
      connected,
      status: effectiveStatus,
      connectedEmail: dbState?.connectedEmail || this._runtimeTokens.connectedEmail || null,
      connectedAt: dbState?.record?.connectedAt || null,
      lastRefreshedAt: dbState?.record?.lastRefreshedAt || null,
      lastError: dbState?.lastError || this._runtimeTokens.lastError || null,
      statusMessage
    };
  }

  static async disconnectIntegration({ actorId = null } = {}) {
    await this.loadStoredTokensFromDb({ forceReload: true }).catch(() => null);
    const tokenToRevoke = this._runtimeTokens.refreshToken || this._runtimeTokens.accessToken;
    if (tokenToRevoke) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      }).catch(() => {});
    }

    this.clearRuntimeTokens();

    if (typeof prisma.googleCalendarIntegration?.upsert === 'function') {
      await prisma.googleCalendarIntegration.upsert({
        where: { providerKey: PROVIDER_KEY },
        create: {
          providerKey: PROVIDER_KEY,
          encryptedAccessToken: null,
          encryptedRefreshToken: null,
          tokenExpiresAt: null,
          status: 'DISCONNECTED',
          lastError: null
        },
        update: {
          encryptedAccessToken: null,
          encryptedRefreshToken: null,
          tokenExpiresAt: null,
          connectedEmail: null,
          status: 'DISCONNECTED',
          lastError: null
        }
      });
    }

    if (actorId && typeof prisma.auditLog?.create === 'function') {
      await prisma.auditLog.create({
        data: {
          actorId,
          action: 'GOOGLE_CALENDAR_DISCONNECTED',
          entity: 'GoogleCalendarIntegration',
          entityId: PROVIDER_KEY,
          reason: 'Authorized company user disconnected Google Calendar integration.'
        }
      }).catch(() => {});
    }

    return { disconnected: true, status: 'DISCONNECTED' };
  }

  /**
   * Exchanges an OAuth 2.0 authorization code for backend-managed encrypted tokens.
   */
  static async exchangeCodeForTokens({ code, redirectUri = null, connectedById = null }) {
    const clientId = config.google?.clientId || process.env.GOOGLE_CLIENT_ID;
    const clientSecret = config.google?.clientSecret || process.env.GOOGLE_CLIENT_SECRET;
    const resolvedRedirect = redirectUri || config.google?.redirectUri || process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/api/auth/google/callback';

    if (!code || !clientId || !clientSecret) {
      throw new AppError('Missing OAuth authorization code or Google OAuth client configuration.', 400);
    }

    const params = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: resolvedRedirect,
      grant_type: 'authorization_code'
    });

    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });

    const data = await response.json();
    if (!response.ok) {
      const reason = data.error_description || data.error || response.statusText;
      throw new AppError(`Google OAuth authorization exchange failed: ${reason}`, 400, null, 'GOOGLE_OAUTH_EXCHANGE_FAILED');
    }

    // Fetch safe user email metadata (non-blocking)
    let connectedEmail = null;
    if (data.access_token) {
      try {
        const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${data.access_token}` }
        });
        if (userInfoRes.ok) {
          const info = await userInfoRes.json();
          connectedEmail = info?.email || null;
        }
      } catch {
        connectedEmail = null;
      }
    }

    this.setRuntimeTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token || null,
      expiresIn: data.expires_in,
      status: 'CONNECTED',
      connectedEmail,
      lastError: null,
      hydrated: true
    });

    await this.persistTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token || null,
      expiresIn: data.expires_in,
      scope: data.scope || null,
      connectedEmail,
      connectedById,
      status: 'CONNECTED',
      lastError: null,
      isRefresh: false
    });

    if (connectedById && typeof prisma.auditLog?.create === 'function') {
      await prisma.auditLog.create({
        data: {
          actorId: connectedById,
          action: 'GOOGLE_CALENDAR_CONNECTED',
          entity: 'GoogleCalendarIntegration',
          entityId: PROVIDER_KEY,
          newState: { connectedEmail, status: 'CONNECTED' },
          reason: 'Authorized company user connected persistent Google Calendar integration.'
        }
      }).catch(() => {});
    }

    return {
      connected: true,
      connectedEmail
    };
  }

  /**
   * Refreshes an expired Google OAuth access token using the saved refresh token
   * and persists the rotated access token cleanly.
   */
  static async refreshAccessToken({ refreshToken, clientId, clientSecret } = {}) {
    const resolvedRefresh = refreshToken || this._runtimeTokens.refreshToken || process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
    const resolvedClientId = clientId || config.google?.clientId || process.env.GOOGLE_CLIENT_ID;
    const resolvedClientSecret = clientSecret || config.google?.clientSecret || process.env.GOOGLE_CLIENT_SECRET;

    if (!resolvedRefresh || !resolvedClientId || !resolvedClientSecret) {
      throw new AppError(
        'Google Calendar authorization is missing or not configured. A coordinator must connect Google Calendar.',
        400,
        null,
        'GOOGLE_AUTH_MISSING'
      );
    }

    const tokenEndpoint = 'https://oauth2.googleapis.com/token';
    const params = new URLSearchParams({
      client_id: resolvedClientId,
      client_secret: resolvedClientSecret,
      refresh_token: resolvedRefresh,
      grant_type: 'refresh_token'
    });

    const response = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });

    const data = await response.json();
    if (!response.ok) {
      const errorCode = data.error || '';
      const errorDesc = data.error_description || response.statusText || 'Token refresh failed';
      const isRevoked =
        errorCode === 'invalid_grant' ||
        errorCode === 'unauthorized_client' ||
        /revoked|expired/i.test(errorDesc);

      if (isRevoked) {
        const msg = 'Google Calendar authorization expired or was revoked. A coordinator must reconnect Google Calendar.';
        await this.markAuthorizationError({ status: 'REVOKED', message: msg });
        throw new AppError(msg, 401, null, 'GOOGLE_AUTH_REVOKED');
      }

      throw new AppError(`Google OAuth token refresh failed: ${errorDesc}`, 502, null, 'GOOGLE_TOKEN_REFRESH_FAILED');
    }

    this.setRuntimeTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token || resolvedRefresh,
      expiresIn: data.expires_in,
      status: 'CONNECTED',
      lastError: null,
      hydrated: true
    });

    await this.persistTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token || null,
      expiresIn: data.expires_in,
      status: 'CONNECTED',
      lastError: null,
      isRefresh: true
    }).catch(() => {});

    return {
      accessToken: data.access_token,
      expiresIn: data.expires_in,
      tokenType: data.token_type || 'Bearer'
    };
  }

  /**
   * Resolves a valid backend Google OAuth access token (hydrates from MariaDB if needed).
   */
  static async resolveAccessToken({ accessToken = null, refreshToken = null } = {}) {
    let token = accessToken || process.env.GOOGLE_OAUTH_ACCESS_TOKEN;

    if (!token && !refreshToken && !this._runtimeTokens.hydrated && !this._dbLoadAttempted) {
      await this.loadStoredTokensFromDb().catch(() => null);
    }

    if (!token && this._runtimeTokens.accessToken) {
      const expired = this._runtimeTokens.expiresAt && Date.now() >= this._runtimeTokens.expiresAt - 60000;
      if (!expired) {
        token = this._runtimeTokens.accessToken;
      }
    }

    const resolvedRefresh = refreshToken || process.env.GOOGLE_OAUTH_REFRESH_TOKEN || this._runtimeTokens.refreshToken;

    if (!token && resolvedRefresh) {
      const refreshed = await this.refreshAccessToken({ refreshToken: resolvedRefresh });
      token = refreshed.accessToken;
    }

    return {
      token: token || null,
      refreshToken: resolvedRefresh || null,
      status: this._runtimeTokens.status,
      lastError: this._runtimeTokens.lastError
    };
  }

  /**
   * Performs a Google Calendar API request with automatic single retry after refreshing an expired 401 token.
   */
  static async _authorizedFetch(url, options = {}, { accessToken = null, refreshToken = null } = {}) {
    const resolved = await this.resolveAccessToken({ accessToken, refreshToken });
    if (!resolved.token) {
      return {
        missingToken: true,
        authStatus: resolved.status,
        authError: resolved.lastError,
        response: null
      };
    }

    const doFetch = (bearerToken) =>
      fetch(url, {
        ...options,
        headers: {
          ...(options.headers || {}),
          Authorization: `Bearer ${bearerToken}`
        }
      });

    let response = await doFetch(resolved.token);
    if (response && response.status === 401) {
      if (resolved.refreshToken) {
        const refreshed = await this.refreshAccessToken({ refreshToken: resolved.refreshToken });
        response = await doFetch(refreshed.accessToken);
      } else {
        await this.markAuthorizationError({
          status: 'EXPIRED',
          message: 'Google Calendar access token expired and no refresh token is stored. Please reconnect Google Calendar.'
        });
      }
    }

    return { missingToken: false, response };
  }

  /**
   * Fetches an existing Google Calendar event to inspect asynchronous Google Meet allocation.
   */
  static async getConferenceEvent({ eventId, accessToken = null, refreshToken = null }) {
    if (!eventId) {
      return {
        success: false,
        conferenceStatus: 'FAILED',
        conferenceError: 'Missing eventId',
        googleEventId: null,
        googleMeetLink: null
      };
    }

    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`;
    try {
      const { missingToken, response } = await this._authorizedFetch(endpoint, { method: 'GET' }, { accessToken, refreshToken });
      if (missingToken) {
        return {
          success: false,
          conferenceStatus: 'PENDING',
          conferenceError: 'Google Calendar API token not configured. Waiting for coordinator authorization.',
          googleEventId: eventId,
          googleMeetLink: null
        };
      }
      if (!response) {
        return {
          success: false,
          conferenceStatus: 'PENDING',
          conferenceError: 'No response from Google Calendar API.',
          googleEventId: eventId,
          googleMeetLink: null
        };
      }

      const data = await response.json();
      if (!response.ok) {
        return {
          success: false,
          conferenceStatus: 'FAILED',
          conferenceError: `Google Calendar API error (${response.status}): ${data.error?.message || response.statusText}`,
          googleEventId: eventId,
          googleMeetLink: null
        };
      }

      const { googleMeetLink, createRequestStatus } = this.extractConferenceDetails(data);
      const isConfirmed = Boolean(googleMeetLink);
      const conferenceStatus = isConfirmed
        ? 'CONFIRMED'
        : createRequestStatus === 'failure'
          ? 'FAILED'
          : 'PENDING';

      return {
        success: isConfirmed,
        conferenceStatus,
        conferenceError: isConfirmed
          ? null
          : conferenceStatus === 'FAILED'
            ? 'Google Calendar rejected Meet conference creation.'
            : 'Conference request pending Google allocation',
        googleEventId: data.id || eventId,
        googleMeetLink,
        rawConferenceData: data.conferenceData || null
      };
    } catch (err) {
      return {
        success: false,
        conferenceStatus: 'FAILED',
        conferenceError: `Error polling Google Calendar event: ${err.message}`,
        googleEventId: eventId,
        googleMeetLink: null
      };
    }
  }

  /**
   * Automatically creates a Google Calendar Event with conferenceData.createRequest
   * Sends conferenceDataVersion: 1 to instruct Google to allocate an actual Google Meet room,
   * and polls briefly if Google reports asynchronous pending conference creation.
   *
   * Idempotency: Uses deterministic requestId based on appointmentId to prevent duplicates.
   */
  static async createConferenceEvent({
    title,
    description = '',
    startTime,
    endTime,
    attendees = [],
    appointmentId,
    sendUpdates = null,
    accessToken = null,
    refreshToken = null,
    pollAttempts = 4,
    pollDelayMs = 350
  }) {
    let tokenCheck;
    try {
      tokenCheck = await this.resolveAccessToken({ accessToken, refreshToken });
    } catch (refreshErr) {
      return {
        success: false,
        conferenceStatus: 'FAILED',
        conferenceError: `Token refresh failed: ${refreshErr.message}`,
        googleEventId: null,
        googleMeetLink: null
      };
    }

    if (!tokenCheck.token) {
      const clearMsg =
        tokenCheck.status === 'REVOKED' || tokenCheck.status === 'EXPIRED'
          ? tokenCheck.lastError || 'Google Calendar authorization expired or was revoked. A coordinator must reconnect Google Calendar.'
          : 'Google Calendar is not connected. A coordinator must click Connect Google Calendar once to authorize automatic Meet creation.';
      return {
        success: false,
        conferenceStatus: 'PENDING',
        conferenceError: clearMsg,
        googleEventId: null,
        googleMeetLink: null
      };
    }

    const queryParts = ['conferenceDataVersion=1'];
    if (sendUpdates === 'all' || sendUpdates === 'externalOnly' || sendUpdates === 'none') {
      queryParts.push(`sendUpdates=${encodeURIComponent(sendUpdates)}`);
    }
    const calendarEndpoint = `https://www.googleapis.com/calendar/v3/calendars/primary/events?${queryParts.join('&')}`;
    const startIso = new Date(startTime).toISOString();
    const endIso = new Date(endTime).toISOString();

    const attendeeList = this.normalizeAttendees(attendees);

    const payload = {
      summary: title || `Eventora Client Consultation (${appointmentId})`,
      description: description || 'Eventora Event Planning Consultation',
      start: { dateTime: startIso, timeZone: config.timezone || 'Africa/Addis_Ababa' },
      end: { dateTime: endIso, timeZone: config.timezone || 'Africa/Addis_Ababa' },
      attendees: attendeeList,
      conferenceData: {
        createRequest: {
          requestId: `eventora-consultation-${appointmentId}`,
          conferenceSolutionKey: {
            type: 'hangoutsMeet'
          }
        }
      }
    };

    try {
      const { response } = await this._authorizedFetch(
        calendarEndpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        },
        { accessToken: tokenCheck.token, refreshToken: tokenCheck.refreshToken }
      );

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          conferenceStatus: 'FAILED',
          conferenceError: `Google Calendar API error (${response.status}): ${data.error?.message || response.statusText}`,
          googleEventId: null,
          googleMeetLink: null
        };
      }

      const { googleMeetLink, createRequestStatus } = this.extractConferenceDetails(data);
      if (googleMeetLink) {
        return {
          success: true,
          conferenceStatus: 'CONFIRMED',
          conferenceError: null,
          googleEventId: data.id,
          googleMeetLink,
          rawConferenceData: data.conferenceData || null
        };
      }

      // Google creates Meet rooms asynchronously when createRequest.status.statusCode === 'pending'
      if (createRequestStatus === 'failure') {
        return {
          success: false,
          conferenceStatus: 'FAILED',
          conferenceError: 'Google Calendar failed to allocate a Google Meet room.',
          googleEventId: data.id || null,
          googleMeetLink: null,
          rawConferenceData: data.conferenceData || null
        };
      }

      let latestStatus = 'PENDING';
      let latestError = 'Conference request pending Google allocation';
      let latestRaw = data.conferenceData || null;

      if (data.id && pollAttempts > 0) {
        for (let attempt = 0; attempt < pollAttempts; attempt += 1) {
          if (pollDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, pollDelayMs));
          }
          const polled = await this.getConferenceEvent({
            eventId: data.id,
            accessToken: tokenCheck.token,
            refreshToken: tokenCheck.refreshToken
          });
          if (polled.success && polled.googleMeetLink) {
            return {
              success: true,
              conferenceStatus: 'CONFIRMED',
              conferenceError: null,
              googleEventId: polled.googleEventId || data.id,
              googleMeetLink: polled.googleMeetLink,
              rawConferenceData: polled.rawConferenceData || latestRaw
            };
          }
          if (polled.conferenceStatus === 'FAILED' && polled.conferenceError && !polled.conferenceError.includes('Cannot read')) {
            latestStatus = 'FAILED';
            latestError = polled.conferenceError;
            break;
          }
        }
      }

      return {
        success: false,
        conferenceStatus: latestStatus,
        conferenceError: latestError,
        googleEventId: data.id || null,
        googleMeetLink: null,
        rawConferenceData: latestRaw
      };
    } catch (netErr) {
      return {
        success: false,
        conferenceStatus: 'FAILED',
        conferenceError: `Network error reaching Google Calendar API: ${netErr.message}`,
        googleEventId: null,
        googleMeetLink: null
      };
    }
  }

  /**
   * Reschedules or updates an existing Google Calendar event while preserving its Meet conference.
   */
  static async updateConferenceEvent({
    eventId,
    title,
    description,
    startTime,
    endTime,
    attendees,
    sendUpdates = 'all',
    accessToken = null,
    refreshToken = null
  }) {
    if (!eventId) {
      return { success: false, error: 'Missing eventId' };
    }

    const queryParts = ['conferenceDataVersion=1'];
    if (sendUpdates === 'all' || sendUpdates === 'externalOnly' || sendUpdates === 'none') {
      queryParts.push(`sendUpdates=${encodeURIComponent(sendUpdates)}`);
    }
    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}?${queryParts.join('&')}`;
    const payload = {};
    if (title) payload.summary = title;
    if (description !== undefined) payload.description = description;
    if (startTime) payload.start = { dateTime: new Date(startTime).toISOString(), timeZone: config.timezone || 'Africa/Addis_Ababa' };
    if (endTime) payload.end = { dateTime: new Date(endTime).toISOString(), timeZone: config.timezone || 'Africa/Addis_Ababa' };
    if (attendees !== undefined) payload.attendees = this.normalizeAttendees(attendees);

    try {
      const { missingToken, response } = await this._authorizedFetch(
        endpoint,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        },
        { accessToken, refreshToken }
      );

      if (missingToken) {
        return { success: false, error: 'Missing access token or eventId' };
      }

      const data = await response.json();
      if (!response.ok) {
        return { success: false, error: data.error?.message || response.statusText };
      }

      const { googleMeetLink } = this.extractConferenceDetails(data);
      return {
        success: true,
        event: data,
        googleEventId: data.id || eventId,
        googleMeetLink
      };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Cancels/deletes an existing Google Calendar event and releases conference space
   */
  static async cancelConferenceEvent({ eventId, sendUpdates = 'all', accessToken = null, refreshToken = null }) {
    if (!eventId) {
      return { success: false, error: 'Missing access token or eventId' };
    }

    const queryParts = [];
    if (sendUpdates === 'all' || sendUpdates === 'externalOnly' || sendUpdates === 'none') {
      queryParts.push(`sendUpdates=${encodeURIComponent(sendUpdates)}`);
    }
    const qs = queryParts.length ? `?${queryParts.join('&')}` : '';
    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}${qs}`;

    try {
      const { missingToken, response } = await this._authorizedFetch(
        endpoint,
        { method: 'DELETE' },
        { accessToken, refreshToken }
      );

      if (missingToken) {
        return { success: false, error: 'Missing access token or eventId' };
      }

      if (!response.ok && response.status !== 404 && response.status !== 410) {
        const data = await response.json().catch(() => ({}));
        return { success: false, error: data.error?.message || response.statusText };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * MANUAL CALENDAR-ADD HELPER (Web Intent)
   * 
   * NOTE: This is strictly a manual "Add to Calendar" browser shortcut.
   * It does NOT automatically create Google conferences on the backend.
   */
  static generateManualCalendarAddUrl({
    title,
    startTime,
    endTime,
    bookingReference,
    customerName,
    meetUrl,
    notes = '',
    attendees = []
  }) {
    const formatGoogleDate = (d) => {
      const dt = new Date(d);
      return isNaN(dt.getTime()) ? '' : dt.toISOString().replace(/-|:|\.\d\d\d/g, '');
    };

    const startFormatted = formatGoogleDate(startTime);
    const endFormatted = formatGoogleDate(endTime);

    const eventTitle = title || `Eventora Consultation (${bookingReference || 'Event'})`;
    
    let description = `Eventora Client Planning Consultation\n`;
    if (bookingReference) description += `Booking Reference: ${bookingReference}\n`;
    if (customerName) description += `Client: ${customerName}\n`;
    if (meetUrl) description += `Google Meet Link: ${meetUrl}\n\n`;
    if (notes) description += `Agenda / Preparation Notes:\n${notes}\n\n`;
    description += `Organized via Eventora Platform.`;

    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: eventTitle,
      dates: `${startFormatted}/${endFormatted}`,
      details: description,
      location: meetUrl || 'Google Meet'
    });

    if (Array.isArray(attendees) && attendees.length > 0) {
      params.append('add', attendees.filter(Boolean).join(','));
    }

    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  /**
   * Backward-compatible alias for the manual calendar helper
   */
  static generateGoogleCalendarUrl(params) {
    return this.generateManualCalendarAddUrl(params);
  }

  /**
   * Generates Google OAuth 2.0 Consent URL for Google Calendar & Meet
   */
  static getOAuthAuthUrl({ userId = null, role = null, state = '', redirectUri = null } = {}) {
    const clientId = config.google?.clientId || process.env.GOOGLE_CLIENT_ID;
    const resolvedRedirect = redirectUri || config.google?.redirectUri || process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/api/auth/google/callback';

    if (!clientId) return null;

    let resolvedState = state;
    if (!resolvedState && userId && role) {
      resolvedState = this.createOAuthStateToken({ userId, role });
    }

    const scopes = [
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile'
    ];

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: resolvedRedirect,
      response_type: 'code',
      scope: scopes.join(' '),
      access_type: 'offline',
      prompt: 'consent'
    });

    if (resolvedState) params.append('state', resolvedState);

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }
}

module.exports = GoogleMeetService;

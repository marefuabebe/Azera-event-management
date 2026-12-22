const crypto = require('crypto');
const { ROLES } = require('../config/roles');
const logger = require('../utils/logger');

/**
 * In-process Server-Sent Events (SSE) real-time messaging hub.
 * Tracks authenticated user connections across browser tabs and pushes scoped
 * chat events while preventing internal company notes from reaching customers.
 */
class RealtimeMessageService {
  constructor() {
    /** @type {Map<string, Set<{ id: string, userId: string, role: string, branchId: string | null, res: object, heartbeat: NodeJS.Timeout }>>} */
    this.connectionsByUser = new Map();
  }

  /**
   * Registers an SSE HTTP response stream for an authenticated user.
   */
  addClient(user, res) {
    if (!user?.id || !res) return null;

    const clientId = crypto.randomUUID();
    const client = {
      id: clientId,
      userId: user.id,
      role: user.role,
      branchId: user.branchId || null,
      res,
      heartbeat: null
    };

    if (!this.connectionsByUser.has(user.id)) {
      this.connectionsByUser.set(user.id, new Set());
    }
    const userSet = this.connectionsByUser.get(user.id);
    const wasOffline = userSet.size === 0;
    userSet.add(client);

    client.heartbeat = setInterval(() => {
      try {
        if (!res.writableEnded && !res.destroyed) {
          res.write(': heartbeat\n\n');
        }
      } catch {
        this.removeClient(client);
      }
    }, 20000);
    if (typeof client.heartbeat.unref === 'function') {
      client.heartbeat.unref();
    }

    if (wasOffline) {
      this.broadcastPresence(user.id, true, user.branchId || null, user.role);
    }

    return client;
  }

  removeClient(client) {
    if (!client) return;
    if (client.heartbeat) {
      clearInterval(client.heartbeat);
      client.heartbeat = null;
    }

    const userSet = this.connectionsByUser.get(client.userId);
    if (!userSet) return;
    userSet.delete(client);
    if (userSet.size === 0) {
      this.connectionsByUser.delete(client.userId);
      this.broadcastPresence(client.userId, false, client.branchId, client.role);
    }
  }

  isUserOnline(userId) {
    if (!userId) return false;
    const userSet = this.connectionsByUser.get(userId);
    return Boolean(userSet && userSet.size > 0);
  }

  getOnlineUserIds(candidateIds = null) {
    if (!Array.isArray(candidateIds)) {
      return Array.from(this.connectionsByUser.keys());
    }
    return candidateIds.filter((id) => this.isUserOnline(id));
  }

  writeEvent(client, eventName, payload) {
    try {
      const { res } = client;
      if (!res || res.writableEnded || res.destroyed) {
        this.removeClient(client);
        return false;
      }
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      if (typeof res.flush === 'function') {
        res.flush();
      }
      return true;
    } catch (err) {
      logger.warn('SSE write error, removing client', { userId: client.userId, err: err.message });
      this.removeClient(client);
      return false;
    }
  }

  /**
   * Emits an event to a specific list of recipient user IDs.
   * Respects `internalOnly` isolation: CUSTOMER users never receive internal staff notes.
   */
  emitToUsers(userIds = [], eventName, payload, { internalOnly = false } = {}) {
    if (!Array.isArray(userIds) || userIds.length === 0) return 0;

    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    let deliveredCount = 0;

    for (const userId of uniqueIds) {
      const clients = this.connectionsByUser.get(userId);
      if (!clients || clients.size === 0) continue;

      for (const client of Array.from(clients)) {
        if (internalOnly && client.role === ROLES.CUSTOMER) {
          continue;
        }
        if (this.writeEvent(client, eventName, payload)) {
          deliveredCount += 1;
        }
      }
    }
    return deliveredCount;
  }

  /**
   * Emits to explicitly targeted participants plus connected branch coordinators / admin directors
   * for company-side live dashboards (strictly respecting branch boundaries and internal-note privacy).
   */
  emitToConversationParticipants({
    participantUserIds = [],
    branchId = null,
    eventName,
    payload,
    internalOnly = false,
    excludeUserIds = []
  }) {
    const excluded = new Set((excludeUserIds || []).filter(Boolean));
    const targetedIds = new Set((participantUserIds || []).filter((id) => id && !excluded.has(id)));

    // Also notify active coordinators/directors connected in the same branch so unassigned or team threads update live
    if (branchId) {
      for (const [userId, clients] of this.connectionsByUser.entries()) {
        if (excluded.has(userId)) continue;
        for (const client of clients) {
          if (client.role === ROLES.ADMIN_DIRECTOR) {
            targetedIds.add(userId);
          } else if (
            [ROLES.COORDINATOR, ROLES.STAFF, ROLES.FINANCE].includes(client.role) &&
            client.branchId === branchId &&
            client.role === ROLES.COORDINATOR
          ) {
            targetedIds.add(userId);
          }
        }
      }
    }

    return this.emitToUsers(Array.from(targetedIds), eventName, payload, { internalOnly });
  }

  broadcastPresence(userId, isOnline, branchId = null, role = null) {
    const payload = { userId, isOnline, branchId, role, at: new Date().toISOString() };
    for (const [connectedId, clients] of this.connectionsByUser.entries()) {
      if (connectedId === userId) continue;
      for (const client of clients) {
        // Customers only need staff/coordinator presence; staff only see same-branch or directors
        if (client.role === ROLES.CUSTOMER && role === ROLES.CUSTOMER) continue;
        if (
          branchId &&
          client.branchId &&
          client.role !== ROLES.ADMIN_DIRECTOR &&
          client.role !== ROLES.CUSTOMER &&
          client.branchId !== branchId
        ) {
          continue;
        }
        this.writeEvent(client, 'presence:update', payload);
      }
    }
  }

  resetForTests() {
    for (const clients of this.connectionsByUser.values()) {
      for (const client of clients) {
        if (client.heartbeat) clearInterval(client.heartbeat);
      }
    }
    this.connectionsByUser.clear();
  }
}

module.exports = new RealtimeMessageService();

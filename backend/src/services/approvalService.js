const fs = require('fs');
const path = require('path');
const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');

const DATA_DIR = path.join(__dirname, '../data');
const APPROVALS_FILE = path.join(DATA_DIR, 'approvals.json');

// Ensure directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

class ApprovalService {
  static getStorage() {
    try {
      if (!fs.existsSync(APPROVALS_FILE)) {
        const initial = ApprovalService.getSeedApprovals();
        fs.writeFileSync(APPROVALS_FILE, JSON.stringify(initial, null, 2), 'utf-8');
        return initial;
      }
      const data = fs.readFileSync(APPROVALS_FILE, 'utf-8');
      return JSON.parse(data || '[]');
    } catch (err) {
      console.error('Error reading approvals storage:', err);
      return [];
    }
  }

  static saveStorage(items) {
    try {
      fs.writeFileSync(APPROVALS_FILE, JSON.stringify(items, null, 2), 'utf-8');
    } catch (err) {
      console.error('Error saving approvals storage:', err);
      throw new AppError('Failed to persist approval request data', 500);
    }
  }

  static getSeedApprovals() {
    return [];
  }

  static async listApprovals(params = {}) {
    const all = ApprovalService.getStorage();
    const counts = {
      total: all.length,
      pending: all.filter((r) => r.status === 'PENDING').length,
      approved: all.filter((r) => r.status === 'APPROVED').length,
      rejected: all.filter((r) => r.status === 'REJECTED').length,
      infoRequested: all.filter((r) => r.status === 'MORE_INFO_REQUESTED' || r.status === 'INFO_REQUESTED').length
    };

    let filtered = await ApprovalService.list(params);

    if (params.limit) {
      filtered = filtered.slice(0, Number(params.limit));
    }

    return {
      approvals: filtered,
      counts
    };
  }

  static async getApprovalById(id) {
    return ApprovalService.getById(id);
  }

  static async createApproval(data) {
    return ApprovalService.create({
      type: data.type,
      title: data.title || data.description?.slice(0, 50) || 'Management Approval Request',
      description: data.description,
      reason: data.reason,
      requestedAmount: data.amount || data.requestedAmount || 0,
      currency: data.currency || 'ETB',
      bookingId: data.bookingId,
      supportingDocuments: data.supportingDocs || data.supportingDocuments || [],
      user: data.requestedBy || data.user
    });
  }

  static async decideApproval(id, { decision, comment = '', decidedBy, reviewerUser }) {
    const revUser = reviewerUser || decidedBy;
    const mappedDecision = decision === 'INFO_REQUESTED' ? 'MORE_INFO_REQUESTED' : decision;
    return ApprovalService.decide(id, {
      decision: mappedDecision,
      comments: comment,
      reviewerUser: revUser
    });
  }

  static async list({ status, type, search, requesterId, bookingId }) {
    let list = ApprovalService.getStorage();

    if (status && status !== 'ALL') {
      list = list.filter((item) => item.status === status);
    }

    if (type && type !== 'ALL') {
      list = list.filter((item) => item.type === type);
    }

    if (requesterId) {
      list = list.filter((item) => item.requesterId === requesterId);
    }

    if (bookingId) {
      list = list.filter((item) => item.bookingId === bookingId);
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((item) =>
        (item.reference || '').toLowerCase().includes(q) ||
        (item.title || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        (item.requesterName || '').toLowerCase().includes(q) ||
        (item.bookingReference || '').toLowerCase().includes(q)
      );
    }

    // Sort by latest createdAt first
    list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return list;
  }

  static async getById(id) {
    const list = ApprovalService.getStorage();
    const item = list.find((r) => r.id === id);
    if (!item) {
      throw new AppError('Approval request not found', 404);
    }
    return item;
  }

  static async create({
    type,
    title,
    description,
    reason,
    requestedAmount = 0,
    currency = 'ETB',
    bookingId = null,
    supportingDocuments = [],
    user
  }) {
    if (!type || !title || !description || !reason) {
      throw new AppError('Type, title, description, and reason are required for approval requests.', 400);
    }

    const list = ApprovalService.getStorage();
    const count = list.length + 1;
    const year = new Date().getFullYear();
    const reference = `APR-${year}-${String(count).padStart(4, '0')}`;

    let bookingRef = null;
    if (bookingId) {
      try {
        const b = await prisma.booking.findUnique({
          where: { id: bookingId },
          select: { reference: true }
        });
        if (b) bookingRef = b.reference;
      } catch (e) {
        // fallback
      }
    }

    const newRequest = {
      id: `apr-${Date.now()}`,
      reference,
      type,
      title: title.trim(),
      bookingId: bookingId || null,
      bookingReference: bookingRef,
      requestedAmount: parseFloat(requestedAmount) || 0,
      currency,
      requesterId: user.id,
      requesterName: user.fullName,
      requesterRole: user.role,
      description: description.trim(),
      reason: reason.trim(),
      supportingDocuments: Array.isArray(supportingDocuments) ? supportingDocuments : [],
      status: 'PENDING',
      managementComments: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    list.unshift(newRequest);
    ApprovalService.saveStorage(list);

    // Create Audit Log
    try {
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: 'APPROVAL_REQUEST_SUBMITTED',
          entity: 'ApprovalRequest',
          entityId: newRequest.id,
          reason: newRequest.reason,
          newState: {
            reference: newRequest.reference,
            type: newRequest.type,
            requestedAmount: newRequest.requestedAmount,
            title: newRequest.title
          }
        }
      });
    } catch (e) {
      console.warn('Failed to write audit log for approval submission:', e.message);
    }

    // Notify Executive Administration users
    try {
      const admins = await prisma.user.findMany({
        where: { role: 'ADMIN_DIRECTOR', status: 'ACTIVE' },
        select: { id: true }
      });

      for (const admin of admins) {
        await prisma.notification.create({
          data: {
            recipientId: admin.id,
            title: 'New Management Approval Request',
            message: `${user.fullName} (${user.role}) submitted approval request ${reference}: "${title}".`,
            type: 'SYSTEM',
            link: `/company/admin/approvals?id=${newRequest.id}`
          }
        });
      }
    } catch (e) {
      console.warn('Failed to notify admins of approval request:', e.message);
    }

    return newRequest;
  }

  static async decide(id, { decision, comments = '', reviewerUser }) {
    if (!['APPROVED', 'REJECTED', 'MORE_INFO_REQUESTED', 'INFO_REQUESTED'].includes(decision)) {
      throw new AppError('Invalid decision. Must be APPROVED, REJECTED, or MORE_INFO_REQUESTED.', 400);
    }

    const list = ApprovalService.getStorage();
    const index = list.findIndex((r) => r.id === id);
    if (index === -1) {
      throw new AppError('Approval request not found', 404);
    }

    const request = list[index];

    // Rule: Cannot approve your own request
    if (request.requesterId === reviewerUser.id) {
      throw new AppError('Conflict of Interest: You cannot review or approve your own submitted request.', 403);
    }

    // Executive Administration only
    if (reviewerUser.role !== 'ADMIN_DIRECTOR') {
      throw new AppError('Access Denied: Only Executive Administration can decide management approval requests.', 403);
    }

    const priorState = { status: request.status, comments: request.managementComments };

    request.status = decision;
    request.reviewerId = reviewerUser.id;
    request.reviewerName = reviewerUser.fullName;
    request.decisionDate = new Date().toISOString();
    request.updatedAt = new Date().toISOString();

    if (comments && comments.trim()) {
      request.managementComments.push({
        authorName: reviewerUser.fullName,
        authorRole: 'Executive Administration',
        comment: comments.trim(),
        createdAt: new Date().toISOString()
      });
    }

    list[index] = request;
    ApprovalService.saveStorage(list);

    // Create Audit Log
    try {
      await prisma.auditLog.create({
        data: {
          actorId: reviewerUser.id,
          action: `APPROVAL_REQUEST_${decision}`,
          entity: 'ApprovalRequest',
          entityId: request.id,
          reason: comments.trim() || `Executive decision: ${decision}`,
          priorState,
          newState: {
            status: request.status,
            decisionDate: request.decisionDate,
            reviewerId: reviewerUser.id
          }
        }
      });
    } catch (e) {
      console.warn('Failed to record audit log for approval decision:', e.message);
    }

    // Notify the Requester
    try {
      if (request.requesterId) {
        const decisionText =
          decision === 'APPROVED'
            ? 'Approved'
            : decision === 'REJECTED'
            ? 'Declined'
            : 'Information Requested';

        await prisma.notification.create({
          data: {
            recipientId: request.requesterId,
            title: `Approval Request ${decisionText}`,
            message: `Your approval request ${request.reference} was marked as ${decisionText} by Executive Administration. ${comments ? `Comment: "${comments}"` : ''}`,
            type: 'SYSTEM',
            link: `/company/admin/approvals?id=${request.id}`
          }
        });
      }
    } catch (e) {
      console.warn('Failed to notify requester of approval decision:', e.message);
    }

    return request;
  }

  static async addComment(id, { comment, user }) {
    if (!comment || !comment.trim()) {
      throw new AppError('Comment text cannot be empty', 400);
    }

    const list = ApprovalService.getStorage();
    const index = list.findIndex((r) => r.id === id);
    if (index === -1) {
      throw new AppError('Approval request not found', 404);
    }

    const request = list[index];
    const newComment = {
      authorName: user.fullName,
      authorRole: user.role === 'ADMIN_DIRECTOR' ? 'Executive Administration' : user.role,
      comment: comment.trim(),
      createdAt: new Date().toISOString()
    };

    request.managementComments.push(newComment);
    request.updatedAt = new Date().toISOString();
    list[index] = request;
    ApprovalService.saveStorage(list);

    // Audit log
    try {
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: 'APPROVAL_COMMENT_ADDED',
          entity: 'ApprovalRequest',
          entityId: request.id,
          reason: comment.trim()
        }
      });
    } catch (e) {
      console.warn('Failed to record audit log for comment:', e.message);
    }

    return request;
  }
}

module.exports = ApprovalService;
module.exports.ApprovalService = ApprovalService;
module.exports.listApprovals = ApprovalService.listApprovals ? ApprovalService.listApprovals.bind(ApprovalService) : undefined;
module.exports.list = ApprovalService.list ? ApprovalService.list.bind(ApprovalService) : undefined;
module.exports.getApprovalById = ApprovalService.getApprovalById ? ApprovalService.getApprovalById.bind(ApprovalService) : undefined;
module.exports.getById = ApprovalService.getById ? ApprovalService.getById.bind(ApprovalService) : undefined;
module.exports.createApproval = ApprovalService.createApproval ? ApprovalService.createApproval.bind(ApprovalService) : undefined;
module.exports.decideApproval = ApprovalService.decideApproval ? ApprovalService.decideApproval.bind(ApprovalService) : undefined;
module.exports.addComment = ApprovalService.addComment ? ApprovalService.addComment.bind(ApprovalService) : undefined;


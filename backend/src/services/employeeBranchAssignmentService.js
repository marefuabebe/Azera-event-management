const { AppError } = require('../utils/response');
const { ROLES } = require('../config/roles');
const emailNotificationService = require('./emailNotificationService');
const logger = require('../utils/logger');

const ASSIGNABLE_ROLES = [ROLES.COORDINATOR, ROLES.FINANCE, ROLES.STAFF];

const updateEmployeeBranch = async (tx, { userId, branchId, actor, reason }) => {
  const employee = await tx.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      status: true,
      branchId: true,
      branch: { select: { name: true } }
    }
  });
  if (!employee || !ASSIGNABLE_ROLES.includes(employee.role)) {
    throw new AppError('Only Coordinator, Finance Officer, and Operations Staff accounts can be assigned.', 400);
  }
  if (employee.status !== 'ACTIVE') {
    throw new AppError('Only active employees can be assigned to a branch.', 400);
  }

  const branch = await tx.branch.findUnique({
    where: { id: branchId },
    select: { id: true, name: true, isActive: true }
  });
  if (!branch || !branch.isActive) {
    throw new AppError('Active branch not found.', 404);
  }
  if (employee.branchId === branchId) return null;

  const assignmentReason = reason?.trim() ||
    (employee.branchId ? 'Branch transfer' : 'Initial branch assignment');

  await tx.employeeBranchAssignment.updateMany({
    where: { userId, isCurrent: true },
    data: { isCurrent: false, endedAt: new Date() }
  });
  await tx.user.update({ where: { id: userId }, data: { branchId } });
  await tx.employeeBranchAssignment.create({
    data: {
      userId,
      branchId,
      assignedById: actor.id,
      reason: assignmentReason
    }
  });

  const previousBranchName = employee.branch?.name || 'Unassigned';
  const message = `Your branch assignment changed from ${previousBranchName} to ${branch.name}. Reason: ${assignmentReason}`;
  await tx.notification.create({
    data: {
      recipientId: employee.id,
      title: 'Branch assignment updated',
      message,
      type: 'BRANCH',
      link: '/company/notifications'
    }
  });

  return {
    employee,
    previousBranchName,
    newBranchName: branch.name,
    reason: assignmentReason,
    changedBy: actor.fullName || 'Admin Director'
  };
};

const sendBranchAssignmentEmail = async (change) => {
  try {
    const result = await emailNotificationService.sendEmployeeBranchAssignment(change);
    return Boolean(result && !result.failed && !result.skipped);
  } catch (error) {
    logger.error(`Branch assignment email failed for employee ${change.employee.id}: ${error.message}`);
    return false;
  }
};

module.exports = { updateEmployeeBranch, sendBranchAssignmentEmail };

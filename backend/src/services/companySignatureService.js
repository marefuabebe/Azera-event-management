'use strict';
/**
 * Company Signature Service
 * Manages authorized AZRA representative signature images for automatic contract signing.
 *
 * Security model:
 *  - Only ADMIN_DIRECTOR can upload, replace, approve, activate, withdraw, or view company assets.
 *  - Eligible contracts use the active Admin-approved pair without per-staff grants.
 *  - Private image bytes are NEVER returned in public JSON — only via authenticated stream endpoint.
 *  - Feature flag ENABLE_AUTOMATIC_COMPANY_SIGNATURE=false by default; never apply without legal approval.
 */

const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');
const {
  detectAndValidateFileContent,
  scanBufferForMalware,
  computeSha256Hex,
  storePrivateSignatureAsset,
  readPrivateSignatureFile
} = require('../utils/secureDocumentStorage');
const env = require('../config/env');
const cloudinaryService = require('./cloudinaryService');

const ADMIN_DIRECTOR = 'ADMIN_DIRECTOR';

const assertAdminDirector = (actor, action = 'perform this action') => {
  if (!actor || actor.role !== ADMIN_DIRECTOR) {
    throw new AppError(`Only ADMIN_DIRECTOR may ${action}.`, 403, null, 'INSUFFICIENT_ROLE');
  }
};

const safeCreateAuditLog = async ({ actorId, action, entity, entityId, priorState = null, newState = null, reason = null }) => {
  if (!prisma.auditLog?.create) {
    throw new AppError('Audit logging is unavailable; the change was not recorded.', 500, null, 'AUDIT_LOG_UNAVAILABLE');
  }
  await prisma.auditLog.create({
    data: {
      actorId: actorId || null,
      action,
      entity,
      entityId: String(entityId),
      priorState,
      newState,
      reason: reason || null
    }
  });
};

const getAutomationConfigStatus = () => ({
  enableAutomaticCompanySignature: env.isAutomaticCompanySignatureEnabled(),
  legalApprovalReference: env.contractAutomation?.legalApprovalReference || '',
  executionMode: env.nodeEnv === 'production' ? 'PRODUCTION' : env.nodeEnv.toUpperCase(),
  productionAuthorizationConfigured: Boolean(env.contractAutomation?.legalApprovalReference)
});

const inspectCompanyImage = (file, label) => {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new AppError(`${label} image (PNG or JPG) is required.`, 400, null, 'COMPANY_ASSET_REQUIRED');
  }
  const fileInfo = detectAndValidateFileContent(file.buffer, file.mimeType, file.originalName);
  if (!['png', 'jpg'].includes(fileInfo.typeKey)) {
    throw new AppError(`${label} image must be PNG or JPG.`, 400, null, 'INVALID_COMPANY_ASSET_FORMAT');
  }
  scanBufferForMalware(file.buffer, fileInfo.typeKey);
  return {
    sha256: computeSha256Hex(file.buffer)
  };
};

/**
 * Registers the central company signature and stamp as one pending immutable asset version.
 */
const registerOrReplaceCompanyAssets = async (
  actorId,
  { representativeId, representativeTitle, signatureFile, stampFile, uploadNotes }
) => {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  assertAdminDirector(actor, 'replace company signature and stamp assets');

  if (!representativeId) {
    throw new AppError('Select the existing representative account for the supplied signature.', 400);
  }
  const representative = await prisma.user.findUnique({ where: { id: representativeId } });
  if (!representative || representative.status !== 'ACTIVE' || representative.role === 'CUSTOMER') {
    throw new AppError('The selected representative must be an active company staff account.', 400);
  }
  const title = String(representativeTitle || '').trim();
  if (!title) {
    throw new AppError('The representative’s official title is required; do not use an assumed designation.', 400);
  }

  const signatureInfo = inspectCompanyImage(signatureFile, 'Representative signature');
  const stampInfo = inspectCompanyImage(stampFile, 'Official company stamp');
  const latest = await prisma.authorizedCompanySignature.findFirst({
    where: { stampFileSha256: { not: null } },
    orderBy: { signatureVersion: 'desc' }
  });

  const unchanged =
    latest &&
    latest.status !== 'WITHDRAWN' &&
    latest.signatureCloudinaryPublicId &&
    latest.stampCloudinaryPublicId &&
    latest.representativeName === representative.fullName &&
    latest.representativeTitle === title &&
    latest.signatureFileSha256 === signatureInfo.sha256 &&
    latest.stampFileSha256 === stampInfo.sha256;
  if (unchanged) {
    const { signatureFileKey, stampFileKey, signatureCloudinaryPublicId, stampCloudinaryPublicId, ...publicRecord } = latest;
    return publicRecord;
  }

  const nextVersion = latest ? latest.signatureVersion + 1 : 1;
  const uploadedAssets = [];
  try {
    const signatureAsset = await cloudinaryService.uploadPrivateAsset(signatureFile.buffer, { assetType: 'signature' });
    uploadedAssets.push(signatureAsset);
    const stampAsset = await cloudinaryService.uploadPrivateAsset(stampFile.buffer, { assetType: 'stamp' });
    uploadedAssets.push(stampAsset);

    return await prisma.$transaction(async (tx) => {
      if (representative.signatoryTitle !== title) {
        await tx.user.update({
          where: { id: representativeId },
          data: { signatoryTitle: title }
        });
      }

      const record = await tx.authorizedCompanySignature.create({
        data: {
          representativeId,
          representativeName: representative.fullName,
          representativeTitle: title,
          status: 'PENDING_AUTHORIZATION',
          signatureFileKey: null,
          signatureFileSha256: signatureInfo.sha256,
          stampFileKey: null,
          stampFileSha256: stampInfo.sha256,
          signatureCloudinaryAssetId: signatureAsset.assetId,
          signatureCloudinaryPublicId: signatureAsset.publicId,
          signatureCloudinaryVersion: signatureAsset.version,
          signatureCloudinaryFormat: signatureAsset.format,
          stampCloudinaryAssetId: stampAsset.assetId,
          stampCloudinaryPublicId: stampAsset.publicId,
          stampCloudinaryVersion: stampAsset.version,
          stampCloudinaryFormat: stampAsset.format,
          signatureVersion: nextVersion,
          isActiveForAutoSign: false,
          uploadNotes: uploadNotes || null,
          replacedById: latest?.id || null
        },
        select: {
          id: true,
          representativeId: true,
          representativeName: true,
          representativeTitle: true,
          status: true,
          signatureVersion: true,
          signatureFileSha256: true,
          stampFileSha256: true,
          signatureCloudinaryAssetId: true,
          signatureCloudinaryVersion: true,
          signatureCloudinaryFormat: true,
          stampCloudinaryAssetId: true,
          stampCloudinaryVersion: true,
          stampCloudinaryFormat: true,
          signatureCloudinaryAssetId: true,
          stampCloudinaryAssetId: true,
          signatureCloudinaryVersion: true,
          stampCloudinaryVersion: true,
          isActiveForAutoSign: true,
          writtenAuthorizationRef: true,
          createdAt: true
        }
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'COMPANY_SIGNING_ASSETS_REPLACED',
          entity: 'AuthorizedCompanySignature',
          entityId: record.id,
          priorState: latest
            ? {
                representativeId: latest.representativeId,
                representativeName: latest.representativeName,
                representativeTitle: latest.representativeTitle,
                signatureVersion: latest.signatureVersion,
                signatureFileSha256: latest.signatureFileSha256,
                stampFileSha256: latest.stampFileSha256,
                status: latest.status
              }
            : null,
          newState: {
            representativeId,
            representativeName: record.representativeName,
            representativeTitle: record.representativeTitle,
            signatureVersion: record.signatureVersion,
            signatureFileSha256: record.signatureFileSha256,
            stampFileSha256: record.stampFileSha256,
            signatureCloudinaryAssetId: record.signatureCloudinaryAssetId,
            stampCloudinaryAssetId: record.stampCloudinaryAssetId,
            status: record.status,
            isActiveForAutoSign: record.isActiveForAutoSign,
            signingMode: env.nodeEnv === 'production'
              ? 'PRODUCTION_AUTHORIZATION_REQUIRED'
              : 'DEVELOPMENT_APPROVAL_REQUIRED'
          },
          reason: uploadNotes || `Company signature and stamp assets registered as version ${record.signatureVersion}.`
        }
      });

      return record;
    });
  } catch (error) {
    const cleanupResults = await Promise.allSettled(
      uploadedAssets.map((asset) => cloudinaryService.deletePrivateAsset(asset.publicId))
    );
    if (cleanupResults.some((result) => result.status === 'rejected')) {
      console.error('[CompanySignature] Could not clean up an uncommitted Cloudinary image.');
    }
    throw error;
  }
};

/**
 * ADMIN_DIRECTOR approves a pending signature record after documented written authorization.
 */
const approveSignature = async (actorId, signatureId, {
  officialAuthorizationRef,
  authorizationDocFile,
  legalJurisdictionApproval,
  activateImmediately = false,
  expiresAt
}) => {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  assertAdminDirector(actor, 'approve a signature record');

  const record = await prisma.authorizedCompanySignature.findUnique({
    where: { id: signatureId },
    include: { representative: { select: { id: true, status: true, role: true } } }
  });
  if (!record) throw new AppError('Signature record not found.', 404);
  if (
    (!record.signatureFileKey && !record.signatureCloudinaryPublicId) ||
    !record.signatureFileSha256 ||
    (!record.stampFileKey && !record.stampCloudinaryPublicId) ||
    !record.stampFileSha256
  ) {
    throw new AppError(
      'Only a complete central company signature-and-stamp pair can be approved.',
      400,
      null,
      'COMPANY_ASSET_PAIR_REQUIRED'
    );
  }
  if (record.status !== 'PENDING_AUTHORIZATION') {
    throw new AppError(`Cannot approve a signature that is currently ${record.status}.`, 400);
  }
  let authDocKey = null;
  if (authorizationDocFile && authorizationDocFile.buffer) {
    const docInfo = detectAndValidateFileContent(
      authorizationDocFile.buffer,
      authorizationDocFile.mimeType,
      authorizationDocFile.originalName
    );
    if (!['png', 'jpg', 'pdf'].includes(docInfo.typeKey)) {
      throw new AppError('Authorization document must be PNG, JPG, or PDF.', 400);
    }
    scanBufferForMalware(authorizationDocFile.buffer, docInfo.typeKey);
    const docExt = `.${docInfo.extension}`;
    const stored = await storePrivateSignatureAsset(authorizationDocFile.buffer, record.representativeId, 'authorization', docExt);
    authDocKey = stored.fileKey;
  }

  const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
  if (parsedExpiry && (Number.isNaN(parsedExpiry.getTime()) || parsedExpiry <= new Date())) {
    throw new AppError('Signature expiration date must be a valid future date.', 400);
  }

  const approvedAt = new Date();
  const authorizationYear = approvedAt.getFullYear();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT IGNORE INTO company_authorization_sequences (\`year\`, \`lastNumber\`, \`updatedAt\`)
      VALUES (${authorizationYear}, 0, ${approvedAt})
    `;
    const [sequence] = await tx.$queryRaw`
      SELECT \`lastNumber\`
      FROM company_authorization_sequences
      WHERE \`year\` = ${authorizationYear}
      FOR UPDATE
    `;
    if (!sequence) {
      throw new AppError('Authorization number sequence could not be locked.', 500, null, 'AUTHORIZATION_SEQUENCE_UNAVAILABLE');
    }
    const nextNumber = Number(sequence.lastNumber) + 1;
    await tx.companyAuthorizationSequence.update({
      where: { year: authorizationYear },
      data: { lastNumber: nextNumber }
    });
    const authorizationRecordNumber =
      `AZRA-AUTH-${authorizationYear}-${String(nextNumber).padStart(4, '0')}`;

    if (activateImmediately) {
      await tx.authorizedCompanySignature.updateMany({
        where: { isActiveForAutoSign: true, id: { not: signatureId } },
        data: { isActiveForAutoSign: false }
      });
    }
    const result = await tx.authorizedCompanySignature.updateMany({
      where: { id: signatureId, status: 'PENDING_AUTHORIZATION' },
      data: {
        status: 'APPROVED',
        authorizationRecordNumber,
        officialAuthorizationRef: officialAuthorizationRef ? String(officialAuthorizationRef).trim() : null,
        writtenAuthorizationRef: authorizationRecordNumber,
        writtenAuthorizationDocKey: authDocKey,
        legalJurisdictionApproval: legalJurisdictionApproval || null,
        approvedById: actorId,
        approvedAt,
        expiresAt: parsedExpiry,
        ...(activateImmediately ? { isActiveForAutoSign: true } : {})
      }
    });
    if (result.count !== 1) {
      throw new AppError('This asset version was already authorized or is no longer pending.', 409, null, 'SIGNATURE_NOT_PENDING');
    }

    return tx.authorizedCompanySignature.findUnique({
      where: { id: signatureId },
      select: {
        id: true,
        representativeId: true,
        representativeName: true,
        representativeTitle: true,
        status: true,
        signatureVersion: true,
        signatureFileSha256: true,
        stampFileSha256: true,
        isActiveForAutoSign: true,
        authorizationRecordNumber: true,
        officialAuthorizationRef: true,
        writtenAuthorizationRef: true,
        legalJurisdictionApproval: true,
        approvedById: true,
        approvedAt: true,
        expiresAt: true,
        createdAt: true
      }
    });
  });

  await safeCreateAuditLog({
    actorId,
    action: 'SIGNATURE_APPROVED',
    entity: 'AuthorizedCompanySignature',
    entityId: signatureId,
    priorState: { status: record.status, isActiveForAutoSign: record.isActiveForAutoSign },
    newState: {
      status: 'APPROVED',
      authorizationRecordNumber: updated.authorizationRecordNumber,
      officialAuthorizationRef: updated.officialAuthorizationRef,
      writtenAuthorizationRef: updated.writtenAuthorizationRef,
      activateImmediately: Boolean(activateImmediately),
      legalJurisdictionApproval: updated.legalJurisdictionApproval
    },
    reason: `Approved under authorization record ${updated.authorizationRecordNumber}.`
  });

  return updated;
};

/**
 * ADMIN_DIRECTOR selects which approved, non-expired signature record is active for automatic signing.
 */
const activateSignature = async (actorId, signatureId) => {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  assertAdminDirector(actor, 'activate a signature');

  const record = await prisma.authorizedCompanySignature.findUnique({
    where: { id: signatureId },
    include: { representative: { select: { status: true, role: true } } }
  });
  if (!record) throw new AppError('Signature record not found.', 404);
  if (
    (!record.signatureFileKey && !record.signatureCloudinaryPublicId) ||
    !record.signatureFileSha256 ||
    (!record.stampFileKey && !record.stampCloudinaryPublicId) ||
    !record.stampFileSha256
  ) {
    throw new AppError('A signature and stamp pair is required for automatic company contract signing.', 400, null, 'COMPANY_ASSET_PAIR_REQUIRED');
  }
  if (record.status !== 'APPROVED') {
    throw new AppError('Only an approved company signature-and-stamp pair can be activated.', 400);
  }
  if (!record.authorizationRecordNumber && !record.writtenAuthorizationRef) {
    throw new AppError('A recorded authorization is required before activation.', 400);
  }
  if (record.expiresAt && new Date(record.expiresAt) <= new Date()) {
    throw new AppError('This signature record has expired and cannot be activated.', 400);
  }
  if (record.representative && record.representative.status !== 'ACTIVE') {
    throw new AppError('The company representative account is not active.', 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.authorizedCompanySignature.updateMany({
      where: { isActiveForAutoSign: true, id: { not: signatureId } },
      data: { isActiveForAutoSign: false }
    });
    return tx.authorizedCompanySignature.update({
      where: { id: signatureId },
      data: { isActiveForAutoSign: true },
      select: {
        id: true,
        representativeId: true,
        representativeName: true,
        representativeTitle: true,
        status: true,
        signatureVersion: true,
        signatureFileSha256: true,
        stampFileSha256: true,
        isActiveForAutoSign: true,
        authorizationRecordNumber: true,
        officialAuthorizationRef: true,
        writtenAuthorizationRef: true
      }
    });
  });

  await safeCreateAuditLog({
    actorId,
    action: 'SIGNATURE_ACTIVATED',
    entity: 'AuthorizedCompanySignature',
    entityId: signatureId,
    priorState: { isActiveForAutoSign: record.isActiveForAutoSign },
    newState: { isActiveForAutoSign: true, representativeId: record.representativeId },
    reason: `Activated signature v${record.signatureVersion} for ${record.representativeName}`
  });

  return updated;
};

/**
 * ADMIN_DIRECTOR withdraws a company asset version.
 * Records are preserved for audit; never deleted.
 */
const withdrawSignature = async (actorId, signatureId, { reason }) => {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  assertAdminDirector(actor, 'withdraw a company asset version');

  const record = await prisma.authorizedCompanySignature.findUnique({ where: { id: signatureId } });
  if (!record) throw new AppError('Signature record not found.', 404);

  if (record.status === 'WITHDRAWN') throw new AppError('Signature is already withdrawn.', 400);
  if (!reason || String(reason).trim().length < 5) {
    throw new AppError('A withdrawal reason (at least 5 characters) is required.', 400);
  }

  const trimmedReason = String(reason).trim();
  const updated = await prisma.authorizedCompanySignature.update({
    where: { id: signatureId },
    data: {
      status: 'WITHDRAWN',
      isActiveForAutoSign: false,
      withdrawnById: actorId,
      withdrawnAt: new Date(),
      withdrawalReason: trimmedReason
    },
    select: {
      id: true,
      representativeId: true,
      representativeName: true,
      status: true,
      isActiveForAutoSign: true,
      withdrawnAt: true,
      withdrawalReason: true
    }
  });

  await safeCreateAuditLog({
    actorId,
    action: 'SIGNATURE_WITHDRAWN',
    entity: 'AuthorizedCompanySignature',
    entityId: signatureId,
    priorState: { status: record.status, isActiveForAutoSign: record.isActiveForAutoSign },
    newState: { status: 'WITHDRAWN', isActiveForAutoSign: false },
    reason: trimmedReason
  });

  return updated;
};

/**
 * ADMIN_DIRECTOR sees company asset versions and audit history. Never exposes private keys.
 */
const listSignatures = async (actorId, { representativeId, status, page = 1, pageSize = 20 } = {}) => {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  assertAdminDirector(actor, 'view company signature and stamp records');

  const where = {};
  if (representativeId) where.representativeId = representativeId;
  if (status) where.status = status;

  const skip = (Math.max(1, Number(page)) - 1) * Number(pageSize);
  const [rawRecords, total] = await Promise.all([
    prisma.authorizedCompanySignature.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: Number(pageSize),
      select: {
        id: true,
        representativeId: true,
        representativeName: true,
        representativeTitle: true,
        status: true,
        signatureVersion: true,
        signatureFileSha256: true,
        stampFileSha256: true,
        isActiveForAutoSign: true,
        authorizationRecordNumber: true,
        officialAuthorizationRef: true,
        writtenAuthorizationRef: true,
        writtenAuthorizationDocKey: true,
        legalJurisdictionApproval: true,
        approvedById: true,
        approvedAt: true,
        expiresAt: true,
        withdrawnAt: true,
        withdrawalReason: true,
        replacedById: true,
        uploadNotes: true,
        createdAt: true,
        updatedAt: true
      }
    }),
    prisma.authorizedCompanySignature.count({ where })
  ]);

  const sigIds = rawRecords.map((r) => r.id).filter(Boolean);
  const usageMap = new Map();
  let totalAutoSignedContracts = 0;
  if (sigIds.length > 0 && typeof prisma.contract?.findMany === 'function') {
    const usedContracts = await prisma.contract.findMany({
      where: { authorizedSignatureId: { in: sigIds } },
      select: { id: true, authorizedSignatureId: true, companySignedAt: true, createdAt: true }
    }).catch(() => []);
    for (const c of usedContracts || []) {
      totalAutoSignedContracts += 1;
      const cur = usageMap.get(c.authorizedSignatureId) || { count: 0, lastUsedAt: null };
      cur.count += 1;
      const ts = c.companySignedAt || c.createdAt;
      if (ts && (!cur.lastUsedAt || new Date(ts) > new Date(cur.lastUsedAt))) {
        cur.lastUsedAt = ts;
      }
      usageMap.set(c.authorizedSignatureId, cur);
    }
  }

  let auditHistory = [];
  if (typeof prisma.auditLog?.findMany === 'function') {
    auditHistory = await prisma.auditLog.findMany({
      where: {
        OR: [
          { entity: 'AuthorizedCompanySignature' },
          { action: { in: ['SIGNATORY_PERMISSION_GRANTED', 'SIGNATORY_PERMISSION_REVOKED'] } }
        ]
      },
      include: { actor: { select: { id: true, fullName: true, role: true } } },
      orderBy: { timestamp: 'desc' },
      take: 25
    });
  }

  const records = rawRecords.map(({ writtenAuthorizationDocKey, ...rest }) => {
    const usage = usageMap.get(rest.id) || { count: 0, lastUsedAt: null };
    return {
      ...rest,
      hasAuthorizationDoc: Boolean(writtenAuthorizationDocKey),
      usageCount: usage.count,
      lastUsedAt: usage.lastUsedAt
    };
  });

  return {
    records,
    total,
    page: Number(page),
    pageSize: Number(pageSize),
    totalAutoSignedContracts,
    auditHistory,
    config: getAutomationConfigStatus()
  };
};

/**
 * Returns the raw buffer of a private written authorization mandate document for ADMIN_DIRECTOR.
 */
const getPrivateAuthorizationDocument = async (actorId, signatureId) => {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  assertAdminDirector(actor, 'view the private authorization document');

  const record = await prisma.authorizedCompanySignature.findUnique({
    where: { id: signatureId },
    select: { id: true, writtenAuthorizationDocKey: true }
  });
  if (!record || !record.writtenAuthorizationDocKey) {
    throw new AppError('Written authorization document not found for this signature record.', 404);
  }

  const buffer = await readPrivateSignatureFile(record.writtenAuthorizationDocKey);
  const lower = record.writtenAuthorizationDocKey.toLowerCase();
  const mimeType = lower.endsWith('.pdf')
    ? 'application/pdf'
    : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
    ? 'image/jpeg'
    : 'image/png';
  const ext = mimeType === 'application/pdf' ? 'pdf' : mimeType === 'image/jpeg' ? 'jpg' : 'png';

  return { buffer, mimeType, ext, signatureId };
};

const loadCompanyImage = async (record, kind) => {
  const isStamp = kind === 'stamp';
  const prefix = isStamp ? 'stamp' : 'signature';
  const fileKey = record[`${prefix}FileKey`];
  const publicId = record[`${prefix}CloudinaryPublicId`];
  const format = record[`${prefix}CloudinaryFormat`];
  const expectedSha256 = record[`${prefix}FileSha256`];
  const errorCode = isStamp ? 'STAMP_INTEGRITY_FAILED' : 'SIGNATURE_INTEGRITY_FAILED';
  if (!expectedSha256) {
    throw new AppError(`Company ${kind} integrity metadata is missing.`, 500, null, errorCode);
  }

  let buffer;
  let mimeType;
  if (publicId || record[`${prefix}CloudinaryAssetId`]) {
    buffer = await cloudinaryService.downloadPrivateAsset({ publicId, format });
    mimeType = ['jpg', 'jpeg'].includes(String(format).toLowerCase()) ? 'image/jpeg' : 'image/png';
  } else if (fileKey) {
    buffer = await readPrivateSignatureFile(fileKey);
    mimeType = /\.(jpe?g)$/i.test(fileKey) ? 'image/jpeg' : 'image/png';
  } else {
    throw new AppError(`Company ${kind} image is missing.`, 404, null, isStamp ? 'STAMP_ASSET_MISSING' : 'SIGNATURE_ASSET_MISSING');
  }

  if (computeSha256Hex(buffer) !== expectedSha256) {
    throw new AppError(`Company ${kind} integrity check failed.`, 500, null, errorCode);
  }
  return { buffer, mimeType, sha256: expectedSha256 };
};

/**
 * Returns the raw buffer of a private company signature image for ADMIN_DIRECTOR.
 */
const getPrivateSignatureAsset = async (actorId, signatureId) => {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  assertAdminDirector(actor, 'view the private company signature asset');

  const record = await prisma.authorizedCompanySignature.findUnique({
    where: { id: signatureId }
  });
  if (!record) throw new AppError('Signature record not found.', 404);

  return { ...await loadCompanyImage(record, 'signature'), signatureId };
};

const getPrivateCompanyStampAsset = async (actorId, signatureId) => {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  assertAdminDirector(actor, 'view the private company stamp asset');

  const record = await prisma.authorizedCompanySignature.findUnique({
    where: { id: signatureId }
  });
  if (!record) {
    throw new AppError('Company stamp image not found for this asset version.', 404);
  }

  return { ...await loadCompanyImage(record, 'stamp'), signatureId };
};

const getCompanySignaturePairBuffers = async (signatureId, { includeStamp = true } = {}) => {
  const record = await prisma.authorizedCompanySignature.findUnique({ where: { id: signatureId } });
  if (!record) throw new AppError('Company signature asset version not found.', 404);
  const signature = await loadCompanyImage(record, 'signature');
  const stamp = includeStamp ? await loadCompanyImage(record, 'stamp') : null;
  return { signatureBuffer: signature.buffer, stampBuffer: stamp?.buffer || null };
};

/**
 * Returns an intact signature-and-stamp pair eligible for the current execution environment.
 */
const getEligibleActiveSignature = async () => {
  if (!env.isAutomaticCompanySignatureEnabled()) return null;
  if (!prisma.authorizedCompanySignature?.findFirst) return null;
  const productionMode = env.nodeEnv === 'production';
  if (productionMode && !env.contractAutomation.legalApprovalReference) return null;

  const record = await prisma.authorizedCompanySignature.findFirst({
    where: {
      isActiveForAutoSign: true,
      status: 'APPROVED',
      writtenAuthorizationRef: { not: null },
      stampFileSha256: { not: null },
      AND: [
        { OR: [{ signatureFileKey: { not: null } }, { signatureCloudinaryPublicId: { not: null } }] },
        { OR: [{ stampFileKey: { not: null } }, { stampCloudinaryPublicId: { not: null } }] },
        { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }
      ],
      representative: {
        status: 'ACTIVE'
      }
    },
    include: {
      representative: {
        select: { id: true, fullName: true, role: true, signatoryTitle: true, status: true }
      }
    },
    orderBy: { approvedAt: 'desc' }
  });

  if (!record) return null;
  if (record.representativeName !== record.representative?.fullName) {
    throw new AppError(
      'The authorized representative account has changed. Re-register and authorize the company signature assets.',
      409,
      null,
      'REPRESENTATIVE_CHANGED'
    );
  }
  if (
    record.representative?.signatoryTitle &&
    record.representativeTitle !== record.representative.signatoryTitle
  ) {
    throw new AppError(
      'The representative’s signing authority title has changed. Re-authorize the company signature assets.',
      409,
      null,
      'SIGNING_AUTHORITY_CHANGED'
    );
  }

  const [signature, stamp] = await Promise.all([
    loadCompanyImage(record, 'signature'),
    loadCompanyImage(record, 'stamp')
  ]);

  return {
    id: record.id,
    representativeId: record.representativeId,
    representativeName: record.representativeName,
    representativeTitle: record.representativeTitle,
    signatureVersion: record.signatureVersion,
    sha256: record.signatureFileSha256,
    stampSha256: record.stampFileSha256,
    writtenAuthorizationRef: record.authorizationRecordNumber || record.writtenAuthorizationRef,
    authorizationRecordNumber: record.authorizationRecordNumber || record.writtenAuthorizationRef,
    officialAuthorizationRef: record.officialAuthorizationRef,
    authorizationMode: productionMode ? 'PRODUCTION_AUTHORIZED' : 'DEVELOPMENT_ONLY',
    buffer: signature.buffer,
    stampBuffer: stamp.buffer
  };
};

module.exports = {
  getAutomationConfigStatus,
  registerOrReplaceCompanyAssets,
  approveSignature,
  activateSignature,
  withdrawSignature,
  listSignatures,
  getPrivateSignatureAsset,
  getPrivateCompanyStampAsset,
  getPrivateAuthorizationDocument,
  getEligibleActiveSignature,
  getCompanySignaturePairBuffers
};

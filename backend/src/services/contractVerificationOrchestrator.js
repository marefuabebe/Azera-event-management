const crypto = require('crypto');
const { prisma } = require('../config/prisma');
const { AppError } = require('../utils/response');
const ContractPdfService = require('./contractPdfService');
const {
  buildImmutableContractSnapshot,
  storeOriginalContractPdf,
  readOriginalContractPdf,
  extractPdfPageTexts
} = require('./contractSnapshotService');
const { validateUploadedPageQrs } = require('./contractQrService');
const { inspectUploadedDocumentPages } = require('./contractOcrService');
const logger = require('../utils/logger');
const {
  compareExtractedContractToSnapshot,
  enrichComparisonWithPageDiffs
} = require('./contractComparisonService');
const { computeSha256Hex, readPrivateContractFile } = require('../utils/secureDocumentStorage');

const formatContractCode = (contract) => {
  if (!contract) return 'CTR-UNKNOWN';
  const ver = contract.version || 1;
  if (contract.contractCode) return contract.contractCode;
  if (contract.booking?.reference) return `CTR-${contract.booking.reference}-v${ver}`;
  return `CTR-${String(contract.id || '').slice(0, 8)}-v${ver}`;
};

const loadFullContractForVerification = async (contractId, db = prisma) => {
  return await db.contract.findUnique({
    where: { id: contractId },
    include: {
      signatures: true,
      serviceSnapshots: true,
      amendments: { orderBy: { amendmentNumber: 'asc' } },
      template: true,
      booking: {
        include: {
          customer: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              customerProfile: { select: { address: true, city: true } }
            }
          },
          assignedCoordinator: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      },
      quotation: {
        include: {
          lineItems: true,
          createdBy: { select: { id: true, fullName: true, email: true, phone: true } }
        }
      },
      ...(db.contractPageRecord ? { pageRecords: { orderBy: { pageNumber: 'asc' } } } : {})
    }
  });
};

/**
 * Ensures the issued contract's immutable JSON snapshot, write-once original PDF,
 * SHA-256 checksum, and per-page QR token records exist without ever overwriting prior originals.
 */
const ensureOriginalContractArtifacts = async (contractInput, options = {}) => {
  const contract =
    typeof contractInput === 'string'
      ? await loadFullContractForVerification(contractInput)
      : contractInput;

  if (!contract) {
    throw new AppError('Contract not found.', 404);
  }

  let companySettings = null;
  if (prisma.companySettings?.findFirst) {
    companySettings = await prisma.companySettings.findFirst();
  }

  const contractCode = formatContractCode(contract);
  const contractVersion = Number(contract.version || 1);
  const currentVersionPageRecords = Array.isArray(contract.pageRecords)
    ? contract.pageRecords.filter((record) => Number(record.contractVersion || contractVersion) === contractVersion)
    : [];

  // If original issued PDF + snapshot already exist, preserve them untouched unless explicitly generating auto-signed initial copy
  if (
    !options?.forceOriginalRegenerate &&
    contract.originalPdfFileKey &&
    contract.originalPdfSha256 &&
    contract.immutableSnapshot &&
    Number(contract.originalPageCount || 0) > 0 &&
    currentVersionPageRecords.length >= contract.originalPageCount
  ) {
    const pdfBuffer = await readOriginalContractPdf(contract.originalPdfFileKey);
    if (computeSha256Hex(pdfBuffer) !== contract.originalPdfSha256) {
      throw new AppError('Preserved original contract PDF integrity check failed.', 500, null, 'ORIGINAL_PDF_INTEGRITY_FAILED');
    }
    return {
      contract,
      snapshot: contract.immutableSnapshot,
      pageRecords: currentVersionPageRecords,
      originalPdfSha256: contract.originalPdfSha256,
      originalPdfFileKey: contract.originalPdfFileKey,
      originalPageCount: contract.originalPageCount,
      pdfBuffer
    };
  }

  // Generate QR-stamped issued contract PDF + structured snapshot + per-page QR records
  const generated = await ContractPdfService.generateContractPdfWithMeta(
    {
      ...contract,
      contractReference: contractCode,
      contractCode,
      companySettings
    },
    options
  );

  // Extract normalized per-page text summary from our own issued PDF
  const extracted = await extractPdfPageTexts(generated.pdfBuffer);

  const storedOrig = await storeOriginalContractPdf(
    contract.id,
    contract.version || 1,
    generated.pdfBuffer
  );

  const enrichedPageRecords = generated.pageRecords.map((pr, idx) => {
    const pageText = extracted.pageTexts[idx] || '';
    const pageTextSha256 = pageText ? computeSha256Hex(Buffer.from(pageText, 'utf8')) : null;
    return {
      contractId: contract.id,
      contractVersion: Number(contract.version || 1),
      pageNumber: pr.pageNumber,
      totalPages: pr.totalPages,
      verificationTokenHash: pr.verificationTokenHash,
      qrPayload: pr.qrPayload,
      expectedTextSummary: pageText ? pageText.slice(0, 1200) : null,
      pageTextSha256
    };
  });

  const forceRegen = Boolean(options?.forceOriginalRegenerate);
  const finalSnapshot = forceRegen ? generated.snapshot : (contract.immutableSnapshot || generated.snapshot);
  const finalPdfKey = forceRegen ? storedOrig.fileKey : (contract.originalPdfFileKey || storedOrig.fileKey);
  const finalPdfSha = forceRegen ? storedOrig.sha256Hash : (contract.originalPdfSha256 || storedOrig.sha256Hash);
  const finalPageCount = forceRegen ? generated.pageRecords.length : (contract.originalPageCount || generated.pageRecords.length);

  if (options?.deferPersistence) {
    if (!forceRegen) {
      throw new AppError('Deferred artifact persistence is only valid for an explicit contract version reissue.', 400);
    }
    if (storedOrig.alreadyPreserved && finalPdfSha !== computeSha256Hex(generated.pdfBuffer)) {
      throw new AppError(
        'A different immutable PDF is already preserved for this contract version; no existing PDF was replaced.',
        409,
        null,
        'CONTRACT_VERSION_PDF_ALREADY_PRESERVED'
      );
    }
    return {
      contract: {
        ...contract,
        contractCode,
        originalPdfFileKey: finalPdfKey,
        originalPdfSha256: finalPdfSha,
        originalPageCount: finalPageCount,
        immutableSnapshot: finalSnapshot,
        pageRecords: enrichedPageRecords
      },
      snapshot: finalSnapshot,
      pageRecords: enrichedPageRecords,
      originalPdfSha256: finalPdfSha,
      originalPdfFileKey: finalPdfKey,
      originalPageCount: finalPageCount,
      pdfBuffer: generated.pdfBuffer
    };
  }

  if (!prisma.contract?.update) {
    throw new AppError('Contract persistence is unavailable; immutable PDF metadata was not saved.', 500);
  }
  await prisma.contract.update({
    where: { id: contract.id },
    data: {
      contractCode: contract.contractCode || contractCode,
      originalPdfFileKey: finalPdfKey,
      originalPdfSha256: finalPdfSha,
      originalPageCount: finalPageCount,
      immutableSnapshot: finalSnapshot
    }
  });

  let savedPageRecords = currentVersionPageRecords;
  if ((forceRegen || savedPageRecords.length === 0) && !prisma.contractPageRecord?.upsert) {
    throw new AppError('Contract page verification records could not be persisted.', 500);
  }
  if ((forceRegen || savedPageRecords.length === 0) && prisma.contractPageRecord?.upsert) {
    savedPageRecords = [];
    for (const pr of enrichedPageRecords) {
      const created = await prisma.contractPageRecord.upsert({
        where: {
          contractId_contractVersion_pageNumber: {
            contractId: pr.contractId,
            contractVersion: pr.contractVersion,
            pageNumber: pr.pageNumber
          }
        },
        update: forceRegen
          ? {
              totalPages: pr.totalPages,
              verificationTokenHash: pr.verificationTokenHash,
              qrPayload: pr.qrPayload,
              expectedTextSummary: pr.expectedTextSummary,
              pageTextSha256: pr.pageTextSha256
            }
          : {},
        create: pr
      });
      savedPageRecords.push(created);
    }
  } else if (savedPageRecords.length === 0) {
    savedPageRecords = enrichedPageRecords;
  }

  return {
    contract: {
      ...contract,
      contractCode,
      originalPdfFileKey: finalPdfKey,
      originalPdfSha256: finalPdfSha,
      originalPageCount: finalPageCount,
      immutableSnapshot: finalSnapshot,
      pageRecords: savedPageRecords
    },
    snapshot: finalSnapshot,
    pageRecords: savedPageRecords,
    originalPdfSha256: finalPdfSha,
    originalPdfFileKey: finalPdfKey,
    originalPageCount: finalPageCount,
    pdfBuffer: generated.pdfBuffer
  };
};

/**
 * Runs local verification on an uploaded physical contract scan:
 * - Preserves immutable original artifacts
 * - Scans QR codes on every uploaded page
 * - Runs free Tesseract OCR + PDF text extraction
 * - Performs deterministic field/price/clause/page comparison against immutableSnapshot
 * - Persists a ContractVerificationReport without logging raw sensitive text
 * - NEVER auto-approves or marks SIGNED
 */
const runPhysicalContractVerificationAnalysis = async ({
  contractId,
  documentId = null,
  reportId = null,
  fileBuffer = null,
  mimeType = null,
  uploadedById = null,
  actorId = null,
  ocrRunner
}) => {
  const fullContract = await loadFullContractForVerification(contractId);
  if (!fullContract) {
    throw new AppError('Contract not found.', 404);
  }

  const artifacts = await ensureOriginalContractArtifacts(fullContract);
  const { contract, snapshot, pageRecords, originalPdfSha256 } = artifacts;

  let activeDocId = documentId;
  let activeBuffer = fileBuffer;
  let activeMime = mimeType;
  let docUploadedById = uploadedById;

  if (!activeBuffer) {
    let docMeta = null;
    if (activeDocId && prisma.documentMetadata?.findUnique) {
      docMeta = await prisma.documentMetadata.findUnique({ where: { id: activeDocId } });
    } else if (prisma.documentMetadata?.findFirst) {
      docMeta = await prisma.documentMetadata.findFirst({
        where: { entity: 'ContractPhysicalScan', entityId: contract.id, isPublic: false },
        orderBy: { createdAt: 'desc' }
      });
    }
    if (!docMeta) {
      throw new AppError('No uploaded physical contract scan found to analyze.', 400, null, 'DOCUMENT_REQUIRED');
    }
    activeDocId = docMeta.id;
    activeMime = docMeta.mimeType;
    docUploadedById = docMeta.uploadedById || uploadedById;
    activeBuffer = await readPrivateContractFile(docMeta.fileKey);
  }

  const uploadedSha256 = computeSha256Hex(activeBuffer);

  // 1. Per-page QR decode + OCR extraction
  const ocrResult = await inspectUploadedDocumentPages({
    buffer: activeBuffer,
    mimeType: activeMime,
    ...(ocrRunner ? { ocrRunner } : {})
  });

  // 2. QR validation (ID, version, token, missing/duplicate/reordered pages)
  const qrValidation = validateUploadedPageQrs({
    scannedPages: ocrResult.pages,
    contract,
    pageRecords
  });

  // 3. Deterministic content comparison against immutableSnapshot + preserved original PDF page texts
  let originalPageTexts = [];
  const originalPdfErrors = [];
  if (contract?.originalPdfFileKey) {
    try {
      const originalPdfBuffer = await readOriginalContractPdf(contract.originalPdfFileKey);
      const extractedOriginal = await extractPdfPageTexts(originalPdfBuffer);
      if (Array.isArray(extractedOriginal?.pageTexts)) {
        originalPageTexts = extractedOriginal.pageTexts;
      }
    } catch (err) {
      originalPdfErrors.push(`Original issued PDF text could not be read: ${err.message || 'PDF extraction failed.'}`);
    }
  }

  const rawComparison = compareExtractedContractToSnapshot({
    contract,
    snapshot,
    qrValidation,
    ocrResult
  });
  const comparisonResult = enrichComparisonWithPageDiffs({
    comparison: rawComparison,
    snapshot,
    contract,
    ocrResult,
    qrValidation,
    originalPageTexts
  });

  const reportData = {
    contractId: contract.id,
    documentId: activeDocId || null,
    uploadedById: docUploadedById || null,
    processedById: actorId || null,
    uploadedSha256,
    originalPdfSha256,
    detectedPageCount: ocrResult.totalUploadedPages || 0,
    expectedPageCount: Number(contract.originalPageCount || pageRecords.length || 0),
    qrStatus: qrValidation.qrStatus,
    qrResults: qrValidation,
    ocrStatus: ocrResult.ocrStatus,
    ocrConfidence: ocrResult.ocrConfidence,
    ocrMethod: ocrResult.ocrMethod,
    ocrTextDigest: ocrResult.ocrTextDigest,
    comparisonStatus: comparisonResult.comparisonStatus,
    overallRiskLevel: comparisonResult.overallRiskLevel,
    comparisonFindings: {
      counts: comparisonResult.counts,
      checks: comparisonResult.checks,
      discrepancies: comparisonResult.discrepancies,
      pageComparisons: comparisonResult.pageComparisons || [],
      ocrExtractedPages: (ocrResult.pages || []).map((page) => {
        const extractedText = String(page.effectiveText || '');
        return {
          uploadedPageIndex: page.uploadedPageIndex,
          confidence: page.confidence ?? null,
          text: extractedText.slice(0, 10000),
          truncated: extractedText.length > 10000,
          ocrError: page.pageOcrError || null
        };
      }),
      addedTextCount: comparisonResult.addedTextCount || 0,
      missingContentPages: comparisonResult.missingContentPages || [],
      uncertainOcrPages: comparisonResult.uncertainOcrPages || [],
      ocrConfidence: ocrResult.ocrConfidence ?? null,
      hasUncertainOcr: Boolean(ocrResult.hasUncertainOcr),
      ocrErrors: ocrResult.errors || [],
      warnings: [
        ...originalPdfErrors,
        ...(ocrResult.pages || [])
          .filter((page) => String(page.effectiveText || '').length > 10000)
          .map((page) => `Page ${page.uploadedPageIndex} OCR text was truncated to 10,000 characters.`)
      ],
      errors: originalPdfErrors
    },
    aiStatus: 'DISABLED',
    aiModel: null,
    aiRiskLevel: null,
    aiSummary: null,
    aiFindings: [],
    aiPrivacyNotice: null,
    humanDecisionStatus: 'PENDING_HUMAN_REVIEW',
    analysisStatus: 'COMPLETED',
    analysisError: null,
    verifiedAt: new Date()
  };

  let persistedReport = reportData;
  const reportUpdateData = { ...reportData };
  delete reportUpdateData.humanDecisionStatus;
  if (!actorId) delete reportUpdateData.processedById;
  if (reportId && prisma.contractVerificationReport?.update) {
    persistedReport = await prisma.contractVerificationReport.update({
      where: { id: reportId },
      data: reportUpdateData,
      include: {
        uploadedBy: { select: { id: true, fullName: true, role: true } },
        processedBy: { select: { id: true, fullName: true, role: true } },
        reviewedBy: { select: { id: true, fullName: true, role: true } }
      }
    });
  } else if (activeDocId && prisma.contractVerificationReport?.upsert) {
    persistedReport = await prisma.contractVerificationReport.upsert({
      where: {
        contractId_documentId: {
          contractId: contract.id,
          documentId: activeDocId
        }
      },
      create: reportData,
      update: reportUpdateData,
      include: {
        uploadedBy: { select: { id: true, fullName: true, role: true } },
        processedBy: { select: { id: true, fullName: true, role: true } },
        reviewedBy: { select: { id: true, fullName: true, role: true } }
      }
    });
  } else if (prisma.contractVerificationReport?.create) {
    persistedReport = await prisma.contractVerificationReport.create({
      data: reportData,
      include: {
        uploadedBy: { select: { id: true, fullName: true, role: true } },
        processedBy: { select: { id: true, fullName: true, role: true } },
        reviewedBy: { select: { id: true, fullName: true, role: true } }
      }
    });
  }

  // Record audit metadata WITHOUT storing sensitive raw contract text in logs
  const safeAuditMeta = {
    reportId: persistedReport.id || null,
    documentId: activeDocId || null,
    uploadedSha256,
    originalPdfSha256,
    qrStatus: qrValidation.qrStatus,
    ocrStatus: ocrResult.ocrStatus,
    comparisonStatus: comparisonResult.comparisonStatus,
    overallRiskLevel: comparisonResult.overallRiskLevel,
    discrepancyCount: comparisonResult.discrepancies.length,
    humanDecisionStatus: persistedReport.humanDecisionStatus || 'PENDING_HUMAN_REVIEW',
    autoApproved: false
  };

  if (actorId && prisma.contractAuditLog?.create) {
    await prisma.contractAuditLog.create({
      data: {
        contractId: contract.id,
        previousStatus: contract.status,
        newStatus: contract.status,
        actorId,
        action: 'CONTRACT_VERIFICATION_ANALYZED',
        notes: JSON.stringify(safeAuditMeta)
      }
    }).catch(() => {});
  }

  if (prisma.auditLog?.create) {
    await prisma.auditLog.create({
      data: {
        actorId: actorId || null,
        action: 'CONTRACT_VERIFICATION_REPORT_CREATED',
        entity: 'Contract',
        entityId: contract.id,
        newState: safeAuditMeta,
        reason: `QR=${qrValidation.qrStatus}, OCR=${ocrResult.ocrStatus}, Diff=${comparisonResult.comparisonStatus}, Risk=${comparisonResult.overallRiskLevel}`
      }
    }).catch(() => {});
  }

  return persistedReport;
};

const activeVerificationJobs = new Map();

const buildPendingReportData = ({ contract, document, uploadedSha256, actorId }) => ({
  contractId: contract.id,
  documentId: document.id,
  uploadedById: document.uploadedById || null,
  processedById: actorId || null,
  uploadedSha256,
  originalPdfSha256: contract.originalPdfSha256 || null,
  detectedPageCount: 0,
  expectedPageCount: Number(contract.originalPageCount || 0),
  qrStatus: 'PENDING',
  qrResults: {
    qrStatus: 'PENDING',
    issues: [],
    missingPages: [],
    duplicatePages: [],
    message: 'QR verification is queued; no successful result has been assumed.'
  },
  ocrStatus: 'PENDING',
  ocrConfidence: null,
  ocrMethod: null,
  ocrTextDigest: null,
  comparisonStatus: 'PENDING',
  overallRiskLevel: 'NEEDS_MANUAL_REVIEW',
  comparisonFindings: {
    checks: [],
    discrepancies: [],
    pageComparisons: [],
    ocrExtractedPages: [],
    warnings: [],
    errors: [],
    ocrErrors: []
  },
  aiStatus: 'DISABLED',
  aiModel: null,
  aiRiskLevel: null,
  aiSummary: null,
  aiFindings: [],
  aiPrivacyNotice: null,
  humanDecisionStatus: 'PENDING_HUMAN_REVIEW',
  analysisStatus: 'PENDING',
  analysisError: null,
  verifiedAt: null
});

const buildFailedReportUpdate = ({ error, report }) => {
  const reason = String(error?.message || error || 'Verification analysis failed.').slice(0, 1000);
  return {
    uploadedSha256: report.uploadedSha256 || null,
    originalPdfSha256: report.originalPdfSha256 || null,
    detectedPageCount: 0,
    expectedPageCount: Number(report.expectedPageCount || 0),
    qrStatus: 'UNAVAILABLE',
    qrResults: {
      qrStatus: 'UNAVAILABLE',
      issues: [{ code: 'ANALYSIS_FAILED', severity: 'HIGH_RISK', message: reason }],
      missingPages: [],
      duplicatePages: [],
      message: 'QR verification could not run; no successful result has been assumed.'
    },
    ocrStatus: 'UNAVAILABLE',
    ocrConfidence: null,
    ocrMethod: 'UNAVAILABLE',
    ocrTextDigest: null,
    comparisonStatus: 'UNAVAILABLE',
    overallRiskLevel: 'NEEDS_MANUAL_REVIEW',
    comparisonFindings: {
      checks: [
        {
          key: 'QR_ANALYSIS',
          label: 'QR verification',
          status: 'UNAVAILABLE',
          reason
        },
        {
          key: 'OCR_ANALYSIS',
          label: 'OCR extraction',
          status: 'UNAVAILABLE',
          reason
        },
        {
          key: 'CONTRACT_COMPARISON',
          label: 'Contract comparison',
          status: 'UNAVAILABLE',
          reason
        }
      ],
      discrepancies: [],
      pageComparisons: [],
      ocrExtractedPages: [],
      warnings: [],
      errors: [reason],
      ocrErrors: [reason]
    },
    aiStatus: 'DISABLED',
    aiModel: null,
    aiRiskLevel: null,
    aiSummary: null,
    aiFindings: [],
    aiPrivacyNotice: null,
    analysisStatus: 'FAILED',
    analysisError: reason,
    verifiedAt: new Date()
  };
};

/**
 * Persists one pending report per uploaded document and completes it outside the HTTP request.
 */
const queuePhysicalContractVerificationAnalysis = async ({
  contractId,
  documentId = null,
  actorId = null,
  ocrRunner
}) => {
  if (!prisma.contractVerificationReport?.upsert) {
    throw new AppError('Verification report persistence is unavailable.', 503, null, 'REPORT_STORAGE_UNAVAILABLE');
  }

  const contract = await loadFullContractForVerification(contractId);
  if (!contract) throw new AppError('Contract not found.', 404);

  let document = null;
  if (documentId && prisma.documentMetadata?.findUnique) {
    document = await prisma.documentMetadata.findUnique({ where: { id: documentId } });
  } else if (prisma.documentMetadata?.findFirst) {
    document = await prisma.documentMetadata.findFirst({
      where: { entity: 'ContractPhysicalScan', entityId: contract.id, isPublic: false },
      orderBy: { createdAt: 'desc' }
    });
  }
  if (
    !document ||
    document.entity !== 'ContractPhysicalScan' ||
    document.entityId !== contract.id ||
    document.isPublic
  ) {
    throw new AppError('No private uploaded physical contract scan was found for this contract.', 404, null, 'DOCUMENT_REQUIRED');
  }

  const existing = await prisma.contractVerificationReport.findUnique({
    where: {
      contractId_documentId: {
        contractId: contract.id,
        documentId: document.id
      }
    }
  });
  if (existing?.analysisStatus === 'PENDING' && activeVerificationJobs.has(existing.id)) {
    return existing;
  }
  if (existing && existing.humanDecisionStatus !== 'PENDING_HUMAN_REVIEW') {
    return existing;
  }

  let uploadedSha256 = null;
  try {
    uploadedSha256 = computeSha256Hex(await readPrivateContractFile(document.fileKey));
  } catch (err) {
    logger.warn('Unable to read uploaded contract scan before queuing verification.', {
      contractId: contract.id,
      documentId: document.id,
      error: err.message
    });
  }

  const pendingData = buildPendingReportData({
    contract,
    document,
    uploadedSha256,
    actorId
  });
  const pendingUpdateData = { ...pendingData };
  delete pendingUpdateData.humanDecisionStatus;
  if (!actorId) delete pendingUpdateData.processedById;
  const pendingReport = await prisma.contractVerificationReport.upsert({
    where: {
      contractId_documentId: {
        contractId: contract.id,
        documentId: document.id
      }
    },
    create: pendingData,
    update: pendingUpdateData,
    include: {
      uploadedBy: { select: { id: true, fullName: true, role: true } },
      processedBy: { select: { id: true, fullName: true, role: true } },
      reviewedBy: { select: { id: true, fullName: true, role: true } }
    }
  });

  if (activeVerificationJobs.has(pendingReport.id)) return pendingReport;

  const job = new Promise((resolve) => setImmediate(resolve))
    .then(() =>
      runPhysicalContractVerificationAnalysis({
        contractId: contract.id,
        documentId: document.id,
        reportId: pendingReport.id,
        uploadedById: document.uploadedById || null,
        actorId,
        ...(ocrRunner ? { ocrRunner } : {})
      })
    )
    .catch(async (err) => {
      logger.error('Physical contract verification analysis failed.', {
        contractId: contract.id,
        documentId: document.id,
        reportId: pendingReport.id,
        error: err.message
      });
      try {
        return await prisma.contractVerificationReport.update({
          where: { id: pendingReport.id },
          data: buildFailedReportUpdate({ error: err, report: pendingReport })
        });
      } catch (persistError) {
        logger.error('Failed to persist physical contract verification failure report.', {
          contractId: contract.id,
          documentId: document.id,
          reportId: pendingReport.id,
          error: persistError.message
        });
        return null;
      }
    })
    .finally(() => activeVerificationJobs.delete(pendingReport.id));

  activeVerificationJobs.set(pendingReport.id, job);
  return pendingReport;
};

const getPhysicalContractVerificationReport = async ({ contractId, documentId = null }) => {
  if (documentId && prisma.contractVerificationReport?.findUnique) {
    return prisma.contractVerificationReport.findUnique({
      where: {
        contractId_documentId: {
          contractId,
          documentId
        }
      },
      include: {
        uploadedBy: { select: { id: true, fullName: true, role: true } },
        processedBy: { select: { id: true, fullName: true, role: true } },
        reviewedBy: { select: { id: true, fullName: true, role: true } }
      }
    });
  }
  if (prisma.contractVerificationReport?.findFirst) {
    return prisma.contractVerificationReport.findFirst({
      where: { contractId },
      include: {
        uploadedBy: { select: { id: true, fullName: true, role: true } },
        processedBy: { select: { id: true, fullName: true, role: true } },
        reviewedBy: { select: { id: true, fullName: true, role: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
  }
  return null;
};

/**
 * Serves the exact immutable issued PDF (originalPdfFileKey) if preserved,
 * ensuring historical printed originals are never altered or overwritten.
 */
const getPreservedOriginalContractPdfBuffer = async (contractId, requestingUser) => {
  const contract = await loadFullContractForVerification(contractId);
  if (!contract) {
    throw new AppError('Contract not found.', 404);
  }
  if (requestingUser?.role === 'CUSTOMER' && contract.booking?.customerId !== requestingUser.id) {
    throw new AppError('Access denied: You do not have permission to download this contract.', 403);
  }
  if (
    requestingUser?.role === 'CUSTOMER' &&
    !contract.sentAt &&
    ['DRAFT', 'PREPARED', 'AWAITING_AZRA_SIGNATURE', 'COMPANY_SIGNED'].includes(contract.status)
  ) {
    throw new AppError(
      'This contract is awaiting AZRA representative handwritten signature and coordinator dispatch.',
      403,
      null,
      'CONTRACT_NOT_YET_SENT'
    );
  }

  const artifacts = await ensureOriginalContractArtifacts(contract);
  try {
    return await readOriginalContractPdf(artifacts.originalPdfFileKey);
  } catch {
    // Regenerate identically from immutable snapshot only if file missing from disk
    const regen = await ContractPdfService.generateContractPdfWithMeta({
      ...artifacts.contract,
      contractReference: formatContractCode(artifacts.contract)
    });
    return regen.pdfBuffer;
  }
};

module.exports = {
  formatContractCode,
  loadFullContractForVerification,
  ensureOriginalContractArtifacts,
  runPhysicalContractVerificationAnalysis,
  queuePhysicalContractVerificationAnalysis,
  getPhysicalContractVerificationReport,
  getPreservedOriginalContractPdfBuffer
};

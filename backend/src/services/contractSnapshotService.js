const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { createRequire } = require('module');
const { AppError } = require('../utils/response');
const { getPrivateStorageRoot, computeSha256Hex } = require('../utils/secureDocumentStorage');

let _pdfjsPromise = null;
const nativeRequire = createRequire(__filename);
const loadEsmSafe = async (specifier, fileUrlFallback = null) => {
  try {
    return nativeRequire(specifier);
  } catch {
    return await import(fileUrlFallback || specifier);
  }
};

const getPdfJs = async () => {
  if (!_pdfjsPromise) {
    _pdfjsPromise = (async () => {
      const workerPath = path.resolve(
        __dirname,
        '../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'
      );
      const workerUrl = pathToFileURL(workerPath).href;
      const pdfMainPath = path.resolve(
        __dirname,
        '../../node_modules/pdfjs-dist/legacy/build/pdf.mjs'
      );
      const pdfMainUrl = pathToFileURL(pdfMainPath).href;

      const mod = await loadEsmSafe('pdfjs-dist/legacy/build/pdf.mjs', pdfMainUrl);
      try {
        if (!globalThis.pdfjsWorker) {
          const workerMod = await loadEsmSafe('pdfjs-dist/legacy/build/pdf.worker.mjs', workerUrl).catch(() => null);
          if (workerMod?.WorkerMessageHandler) {
            globalThis.pdfjsWorker = workerMod;
          }
        }
        if (mod.GlobalWorkerOptions) {
          mod.GlobalWorkerOptions.workerSrc = workerUrl;
        }
      } catch {
        // Ignore if read-only in test mocks
      }
      return mod;
    })();
  }
  return _pdfjsPromise;
};

const assertSafeContractId = (contractId) => {
  const clean = String(contractId || '').trim();
  if (!clean || !/^[a-zA-Z0-9_-]{4,120}$/.test(clean)) {
    throw new AppError('Invalid contract ID for original PDF storage.', 400);
  }
  return clean;
};

/**
 * Extracts text content per page from any PDF buffer using pdfjs-dist.
 */
const extractPdfPageTexts = async (pdfBuffer) => {
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
    return { numPages: 0, pageTexts: [] };
  }
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(pdfBuffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    verbosity: 0
  });
  const pdfDoc = await loadingTask.promise;
  const numPages = pdfDoc.numPages || 0;
  const pageTexts = [];

  for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
    const page = await pdfDoc.getPage(pageNum);
    const content = await page.getTextContent();
    const strings = (content.items || []).map((item) => item.str || '').filter(Boolean);
    pageTexts.push(strings.join(' ').replace(/\s+/g, ' ').trim());
  }

  return { numPages, pageTexts };
};

/**
 * Builds an immutable structured snapshot of the issued contract terms, pricing,
 * parties, event details, and clauses for deterministic OCR comparison.
 */
const buildImmutableContractSnapshot = ({
  contract,
  company,
  contractReference,
  clauses = [],
  cancellationTiers = [],
  reschedulingTerms = '',
  disputeResolution = '',
  initialDeadlineLabel = ''
}) => {
  const booking = contract.booking || {};
  const customer = booking.customer || {};

  const services = (Array.isArray(contract.serviceSnapshots) && contract.serviceSnapshots.length > 0
    ? contract.serviceSnapshots
    : contract.quotation?.lineItems || []
  ).map((item) => ({
    serviceTitle: String(item.serviceTitle || '').trim(),
    category: item.category || 'OTHER',
    description: item.description ? String(item.description).trim() : '',
    deliverables: item.deliverables ? String(item.deliverables).trim() : '',
    quantity: Number(item.quantity || 1),
    unitPrice: Number(item.unitPrice || 0),
    lineTotal: Number(item.lineTotal || 0),
    exclusions: item.exclusions ? String(item.exclusions).trim() : '',
    specialConditions: item.specialConditions ? String(item.specialConditions).trim() : ''
  }));

  const payload = {
    schemaVersion: 1,
    contractId: contract.id,
    contractReference: contractReference || contract.contractCode || contract.contractReference,
    version: Number(contract.version || 1),
    quotationId: contract.quotationId || null,
    quotationVersion: Number(contract.quotationVersion || 1),
    quotationReference: contract.quotation?.reference || null,
    policyVersion: contract.policyVersion || 'v1.2',
    isTestContract: Boolean(booking.isTestBooking),
    capturedAt: new Date().toISOString(),
    company: {
      brandName: company?.brandName || 'AZRA',
      registeredLegalEntity: company?.registeredLegalEntity || '',
      legalEntityDisplay: company?.legalEntityDisplay || '',
      tinNumber: company?.tinNumber || '',
      registrationNumber: company?.registrationNumber || '',
      businessLicenseNumber: company?.businessLicenseNumber || '',
      email: company?.email || '',
      phonePrimary: company?.phonePrimary || '',
      signingMode: contract.companySigningMode || '',
      coordinator: company?.coordinator || null
    },
    customer: {
      fullName: String(customer.fullName || '').trim(),
      phone: String(customer.phone || '').trim(),
      email: String(customer.email || '').trim(),
      address: [customer.customerProfile?.address, customer.customerProfile?.city].filter(Boolean).join(', ')
    },
    event: {
      bookingReference: booking.reference || '',
      title: String(booking.title || '').trim(),
      eventType: booking.eventType || '',
      preferredDateIso: booking.preferredDate ? new Date(booking.preferredDate).toISOString() : null,
      startTimeIso: booking.startTime ? new Date(booking.startTime).toISOString() : null,
      endTimeIso: booking.endTime ? new Date(booking.endTime).toISOString() : null,
      setupStartTimeIso: booking.setupStartTime ? new Date(booking.setupStartTime).toISOString() : null,
      teardownEndTimeIso: booking.teardownEndTime ? new Date(booking.teardownEndTime).toISOString() : null,
      locationName: String(booking.locationName || '').trim(),
      locationAddress: String(booking.locationAddress || '').trim(),
      city: String(booking.city || '').trim(),
      guestCount: booking.guestCount !== undefined && booking.guestCount !== null ? Number(booking.guestCount) : null
    },
    acceptedQuotationTerms: {
      customerRequirements: String(contract.quotation?.customerRequirements || '').trim(),
      specialConditions: String(contract.quotation?.specialConditions || '').trim(),
      inclusionsSummary: String(contract.quotation?.inclusionsSummary || '').trim(),
      exclusionsSummary: String(contract.quotation?.exclusionsSummary || '').trim()
    },
    financials: {
      currency: contract.currency || 'ETB',
      subtotal: Number(contract.subtotal || 0),
      discount: Number(contract.discount || 0),
      taxAndFees: Number(contract.taxAndFees || 0),
      totalAmount: Number(contract.totalAmount || 0),
      initialPaymentAmount: Number(contract.initialPaymentAmount || 0),
      finalPaymentAmount: Number(contract.finalPaymentAmount || 0),
      initialDeadlineLabel: initialDeadlineLabel || ''
    },
    services,
    clauses: {
      responsibilities: clauses.map((c) => ({ heading: c.heading, body: c.body })),
      cancellationTiers: cancellationTiers.map((t) => ({
        daysRange: t.daysRange,
        refundPercentage: Number(t.refundPercentage),
        description: t.description
      })),
      reschedulingTerms: String(reschedulingTerms || '').trim(),
      disputeResolution: String(disputeResolution || '').trim()
    }
  };

  const snapshotSha256 = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return {
    ...payload,
    snapshotSha256
  };
};

/**
 * Preserves the exact PDF issued by AZRA in private storage (write-once; never overwrites existing).
 */
const storeOriginalContractPdf = async (contractId, version, pdfBuffer) => {
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
    throw new AppError('Generated original contract PDF buffer is empty.', 500);
  }
  const safeId = assertSafeContractId(contractId);
  const ver = Math.max(1, parseInt(version || 1, 10));
  const rootDir = getPrivateStorageRoot();
  const targetDir = path.resolve(rootDir, 'contracts', safeId);

  if (!targetDir.startsWith(rootDir + path.sep)) {
    throw new AppError('Unsafe private storage path rejected.', 400);
  }

  await fs.promises.mkdir(targetDir, { recursive: true });
  const fileKey = `contracts/${safeId}/original_v${ver}.pdf`;
  const absPath = path.resolve(rootDir, fileKey);

  if (!absPath.startsWith(targetDir + path.sep)) {
    throw new AppError('Path traversal detected for original PDF.', 400);
  }

  // Never overwrite an already preserved issued contract PDF
  if (fs.existsSync(absPath)) {
    const existingBytes = await fs.promises.readFile(absPath);
    return {
      fileKey,
      sha256Hash: computeSha256Hex(existingBytes),
      sizeBytes: existingBytes.length,
      alreadyPreserved: true
    };
  }

  await fs.promises.writeFile(absPath, pdfBuffer, { mode: 0o600 });
  return {
    fileKey,
    sha256Hash: computeSha256Hex(pdfBuffer),
    sizeBytes: pdfBuffer.length,
    alreadyPreserved: false
  };
};

const readOriginalContractPdf = async (fileKey) => {
  if (!fileKey || typeof fileKey !== 'string') {
    throw new AppError('Original contract PDF key is missing.', 404);
  }
  const cleanKey = fileKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!/^contracts\/[a-zA-Z0-9_-]{4,120}\/original_v\d+\.pdf$/i.test(cleanKey)) {
    throw new AppError('Invalid original contract PDF storage key.', 400);
  }
  const rootDir = getPrivateStorageRoot();
  const absPath = path.resolve(rootDir, cleanKey);
  if (!absPath.startsWith(rootDir + path.sep)) {
    throw new AppError('Unauthorized original PDF path access blocked.', 403);
  }
  try {
    return await fs.promises.readFile(absPath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new AppError('Preserved original contract PDF not found in private storage.', 404);
    }
    throw err;
  }
};

module.exports = {
  getPdfJs,
  buildImmutableContractSnapshot,
  storeOriginalContractPdf,
  readOriginalContractPdf,
  extractPdfPageTexts
};

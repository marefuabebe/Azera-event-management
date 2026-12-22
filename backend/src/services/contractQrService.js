const crypto = require('crypto');
const QRCode = require('qrcode');
const jsQR = require('jsqr');
const config = require('../config/env');

const resolveQrSecret = () =>
  config.contractVerification?.qrSecret ||
  config.jwtSecret ||
  'azra_contract_qr_hmac_fallback';

/**
 * Generates an HMAC-SHA256 verification token uniquely bound to contract ID, version,
 * page number, total page count, and immutable snapshot checksum.
 */
const computePageVerificationToken = ({
  contractId,
  contractVersion = 1,
  pageNumber,
  totalPages,
  snapshotSha256 = ''
}) => {
  const message = `${contractId}|v${contractVersion}|pg:${pageNumber}|tot:${totalPages}|snap:${snapshotSha256 || 'default'}`;
  const hmacHex = crypto
    .createHmac('sha256', resolveQrSecret())
    .update(message)
    .digest('hex');

  const token = hmacHex.slice(0, 24);
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  return { token, tokenHash };
};

const buildPageQrPayload = ({
  contractId,
  contractReference = '',
  contractVersion = 1,
  pageNumber,
  totalPages,
  snapshotSha256 = ''
}) => {
  const { token, tokenHash } = computePageVerificationToken({
    contractId,
    contractVersion,
    pageNumber,
    totalPages,
    snapshotSha256
  });

  const payload = {
    v: 1,
    cid: contractId,
    cref: contractReference,
    ver: Number(contractVersion || 1),
    pg: Number(pageNumber),
    tot: Number(totalPages),
    tok: token
  };

  return {
    payload,
    payloadJson: JSON.stringify(payload),
    token,
    tokenHash
  };
};

const createQrMatrix = (payloadJson) =>
  QRCode.create(payloadJson, { errorCorrectionLevel: 'M' });

const generateQrPngBuffer = async (payloadJson, width = 128) => {
  return await QRCode.toBuffer(payloadJson, {
    type: 'png',
    width,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#122647',
      light: '#FFFFFF'
    }
  });
};

const cropRgba = (rgba, imgW, imgH, x, y, w, h) => {
  const sx = Math.max(0, Math.floor(x));
  const sy = Math.max(0, Math.floor(y));
  const cw = Math.min(imgW - sx, Math.floor(w));
  const ch = Math.min(imgH - sy, Math.floor(h));
  if (cw <= 0 || ch <= 0) return null;

  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let row = 0; row < ch; row += 1) {
    const srcOffset = ((sy + row) * imgW + sx) * 4;
    const dstOffset = row * cw * 4;
    out.set(rgba.subarray(srcOffset, srcOffset + cw * 4), dstOffset);
  }
  return { data: out, width: cw, height: ch };
};

const enhanceContrastRgba = (rgba) => {
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    const v = lum < 150 ? 0 : 255;
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
};

const tryDecodeRegion = (rgba, width, height) => {
  const res = jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' });
  if (res?.data) return res.data;
  const bin = enhanceContrastRgba(rgba);
  const resBin = jsQR(bin, width, height, { inversionAttempts: 'dontInvert' });
  return resBin?.data || null;
};

/**
 * Decodes QR code from an RGBA bitmap (scanning bottom-right stamp region first,
 * then corners, then full page image for scanned rotations).
 */
const scanQrFromBitmap = (rgba, width, height) => {
  if (!rgba || !width || !height) return { found: false, rawText: null, parsed: null };

  const regions = [
    // Primary location: bottom-right QR footer stamp (with generous scan margin)
    cropRgba(rgba, width, height, width * 0.62, height * 0.72, width * 0.38, height * 0.28),
    // Bottom strip (in case rotated 180 or cropped differently)
    cropRgba(rgba, width, height, 0, height * 0.68, width, height * 0.32),
    // Top-right & top-left (in case scanned upside down)
    cropRgba(rgba, width, height, 0, 0, width * 0.4, height * 0.3),
    cropRgba(rgba, width, height, width * 0.6, 0, width * 0.4, height * 0.3),
    // Full frame fallback
    { data: new Uint8ClampedArray(rgba), width, height }
  ].filter(Boolean);

  for (const reg of regions) {
    const rawText = tryDecodeRegion(reg.data, reg.width, reg.height);
    if (rawText) {
      let parsed = null;
      try {
        const obj = JSON.parse(rawText);
        if (obj && typeof obj === 'object') parsed = obj;
      } catch {
        parsed = null;
      }
      return { found: true, rawText, parsed };
    }
  }

  return { found: false, rawText: null, parsed: null };
};

/**
 * Validates decoded QR data from uploaded document pages against stored ContractPageRecords.
 * IMPORTANT: Valid QR codes confirm page identity and sequence ONLY; they never guarantee text authenticity.
 */
const validateUploadedPageQrs = ({ scannedPages = [], contract, pageRecords = [] }) => {
  const safePageRecords = Array.isArray(pageRecords) ? pageRecords.filter((record) => record && typeof record === 'object') : [];
  const expectedTotal =
    Number(contract?.originalPageCount || 0) ||
    safePageRecords.length;

  const issues = [];
  const pageValidations = [];
  const seenPageNumbers = new Map();
  let anyQrFound = false;
  const currentVersionRecords = safePageRecords.filter(
    (record) => Number(record.contractVersion || contract?.version || 1) === Number(contract?.version || 1)
  );
  const recordsForCurrentVersion = currentVersionRecords.length > 0
    ? currentVersionRecords
    : safePageRecords;

  const recordByPage = new Map(
    recordsForCurrentVersion.map((r) => [Number(r.pageNumber), r])
  );

  for (const page of scannedPages) {
    const uploadedIdx = Number(page.uploadedPageIndex || 1);
    const qr = page.qr || { found: false, rawText: null, parsed: null };
    const decoded = qr.parsed;

    if (!qr.found) {
      issues.push({
        code: 'MISSING_QR_CODE',
        severity: 'HIGH_RISK',
        uploadedPageIndex: uploadedIdx,
        message: `Uploaded page ${uploadedIdx} is missing the AZRA verification QR code.`
      });
      pageValidations.push({
        uploadedPageIndex: uploadedIdx,
        status: 'MISSING_QR',
        detectedPageNumber: null
      });
      continue;
    }

    anyQrFound = true;

    if (!decoded || typeof decoded !== 'object' || !decoded.cid || !decoded.tok || decoded.pg === undefined) {
      issues.push({
        code: 'INVALID_QR_FORMAT',
        severity: 'HIGH_RISK',
        uploadedPageIndex: uploadedIdx,
        message: `Uploaded page ${uploadedIdx} contains a QR code that is not a valid AZRA verification token.`
      });
      pageValidations.push({
        uploadedPageIndex: uploadedIdx,
        status: 'INVALID_FORMAT',
        detectedPageNumber: null
      });
      continue;
    }

    const qrContractId = String(decoded.cid);
    const qrVersion = Number(decoded.ver || 0);
    const qrPageNum = Number(decoded.pg);
    const qrTotalPages = Number(decoded.tot || 0);
    const qrToken = String(decoded.tok);
    const qrTokenHash = crypto.createHash('sha256').update(qrToken).digest('hex');

    const pageIssues = [];

    if (qrContractId !== String(contract.id)) {
      pageIssues.push(`Contract ID mismatch (QR belongs to contract ${decoded.cref || qrContractId})`);
      issues.push({
        code: 'CONTRACT_ID_MISMATCH',
        severity: 'HIGH_RISK',
        uploadedPageIndex: uploadedIdx,
        message: `Uploaded page ${uploadedIdx} QR belongs to another contract (${decoded.cref || qrContractId}).`
      });
    }

    const expectedContractRef = contract?.contractCode || contract?.contractReference || null;
    if (decoded.cref && expectedContractRef && String(decoded.cref).trim() !== String(expectedContractRef).trim()) {
      pageIssues.push(`Contract reference mismatch (QR shows ${decoded.cref}, expected ${expectedContractRef})`);
      issues.push({
        code: 'CONTRACT_REF_MISMATCH',
        severity: 'HIGH_RISK',
        uploadedPageIndex: uploadedIdx,
        message: `Uploaded page ${uploadedIdx} QR contract reference '${decoded.cref}' does not match '${expectedContractRef}'.`
      });
    }

    if (qrVersion !== Number(contract.version || 1)) {
      pageIssues.push(`Version mismatch (QR is v${qrVersion}, expected v${contract.version || 1})`);
      issues.push({
        code: 'VERSION_MISMATCH',
        severity: 'HIGH_RISK',
        uploadedPageIndex: uploadedIdx,
        message: `Uploaded page ${uploadedIdx} QR is for version v${qrVersion}, but current contract is v${contract.version || 1}.`
      });
    }

    const storedRec = recordByPage.get(qrPageNum);
    let tokenValid = false;
    if (storedRec) {
      tokenValid = storedRec.verificationTokenHash === qrTokenHash;
    } else if (contract.immutableSnapshot?.snapshotSha256 && expectedTotal > 0) {
      const recomputed = computePageVerificationToken({
        contractId: contract.id,
        contractVersion: contract.version || 1,
        pageNumber: qrPageNum,
        totalPages: expectedTotal,
        snapshotSha256: contract.immutableSnapshot.snapshotSha256
      });
      tokenValid = recomputed.tokenHash === qrTokenHash;
    }

    if (!tokenValid) {
      pageIssues.push('Cryptographic page verification token invalid or tampered');
      issues.push({
        code: 'INVALID_QR_TOKEN',
        severity: 'HIGH_RISK',
        uploadedPageIndex: uploadedIdx,
        detectedPageNumber: qrPageNum,
        message: `Uploaded page ${uploadedIdx} (claims page ${qrPageNum}) failed QR cryptographic token validation.`
      });
    }

    if (expectedTotal > 0 && (qrPageNum < 1 || qrPageNum > expectedTotal || (qrTotalPages && qrTotalPages !== expectedTotal))) {
      pageIssues.push(`Unexpected page index ${qrPageNum}/${qrTotalPages || expectedTotal}`);
      issues.push({
        code: 'UNEXPECTED_PAGE_NUMBER',
        severity: 'HIGH_RISK',
        uploadedPageIndex: uploadedIdx,
        detectedPageNumber: qrPageNum,
        message: `Uploaded page ${uploadedIdx} references invalid page ${qrPageNum} of ${qrTotalPages || expectedTotal}.`
      });
    }

    if (!seenPageNumbers.has(qrPageNum)) {
      seenPageNumbers.set(qrPageNum, []);
    }
    seenPageNumbers.get(qrPageNum).push(uploadedIdx);

    pageValidations.push({
      uploadedPageIndex: uploadedIdx,
      detectedPageNumber: qrPageNum,
      detectedTotalPages: qrTotalPages || null,
      contractReference: decoded.cref || null,
      version: qrVersion,
      tokenValid,
      status: pageIssues.length === 0 ? 'VALID' : 'INVALID',
      issues: pageIssues
    });
  }

  // Check duplicate pages
  for (const [pgNum, uploadedIndices] of seenPageNumbers.entries()) {
    if (uploadedIndices.length > 1) {
      issues.push({
        code: 'DUPLICATE_PAGES',
        severity: 'HIGH_RISK',
        pageNumber: pgNum,
        uploadedPageIndices: uploadedIndices,
        message: `Contract page ${pgNum} appears ${uploadedIndices.length} times (uploaded pages: ${uploadedIndices.join(', ')}).`
      });
    }
  }

  // Check missing pages against original issued page count
  const missingPages = [];
  if (expectedTotal > 0) {
    for (let expectedPg = 1; expectedPg <= expectedTotal; expectedPg += 1) {
      if (!seenPageNumbers.has(expectedPg)) {
        missingPages.push(expectedPg);
      }
    }
  }
  if (missingPages.length > 0) {
    issues.push({
      code: 'MISSING_PAGES',
      severity: 'HIGH_RISK',
      missingPages,
      message: `Missing required contract page(s): ${missingPages.join(', ')} of ${expectedTotal}.`
    });
  }

  // Check page order mismatch (e.g. [1, 3, 2, 4])
  const validSequence = pageValidations
    .filter((p) => Number.isInteger(p.detectedPageNumber))
    .map((p) => p.detectedPageNumber);
  let reordered = false;
  for (let i = 0; i < validSequence.length; i += 1) {
    if (i > 0 && validSequence[i] < validSequence[i - 1]) {
      reordered = true;
      break;
    }
    if (expectedTotal > 0 && validSequence[i] !== i + 1 && seenPageNumbers.size === expectedTotal) {
      reordered = true;
    }
  }
  if (reordered) {
    issues.push({
      code: 'REORDERED_PAGES',
      severity: 'MEDIUM_RISK',
      detectedOrder: validSequence,
      message: `Pages appear out of sequence: detected order [${validSequence.join(', ')}].`
    });
  }

  let qrStatus = 'VERIFIED_ALL_PAGES';
  if (!anyQrFound && scannedPages.length > 0) {
    qrStatus = 'NO_QR_FOUND';
  } else if (issues.length > 0) {
    qrStatus = 'ISSUES_DETECTED';
  }

  return {
    qrStatus,
    expectedTotalPages: expectedTotal,
    uploadedPageCount: scannedPages.length,
    missingPages,
    duplicatePages: [...seenPageNumbers.entries()].filter(([, idxs]) => idxs.length > 1).map(([pg]) => pg),
    detectedPageOrder: validSequence,
    isReordered: reordered,
    issues,
    pageValidations,
    contentAuthenticityNote:
      'Valid QR codes confirm page identity and sequence only; they never guarantee body text, amounts, or handwritten signatures are authentic.'
  };
};

module.exports = {
  computePageVerificationToken,
  buildPageQrPayload,
  createQrMatrix,
  generateQrPngBuffer,
  scanQrFromBitmap,
  validateUploadedPageQrs
};

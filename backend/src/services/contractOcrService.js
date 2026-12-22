const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PNG } = require('pngjs');
const jpeg = require('jpeg-js');
const { scanQrFromBitmap } = require('./contractQrService');
const { extractPdfPageTexts, getPdfJs } = require('./contractSnapshotService');

const MAX_ANALYZED_PDF_PAGES = 25;
const DEFAULT_OCR_TIMEOUT_MS = 20000;

let _canvasMod = null;
const getCanvasModule = () => {
  if (!_canvasMod) {
    _canvasMod = require('@napi-rs/canvas');
  }
  return _canvasMod;
};

/**
 * Default free open-source OCR implementation powered by Tesseract.js.
 * Respects optional offline TESSERACT_LANG_PATH directory if configured.
 */
const createTesseractWorker = async (lang = 'eng') => {
  const { createWorker } = require('tesseract.js');
  const localTessDir =
    process.env.TESSERACT_LANG_PATH ||
    path.resolve(__dirname, '../../private_storage/tessdata');

  const workerOptions = {
    logger: () => {},
    errorHandler: () => {}
  };
  if (fs.existsSync(path.join(localTessDir, `${lang}.traineddata`))) {
    workerOptions.langPath = localTessDir;
  }

  return createWorker(lang, 1, workerOptions);
};

const recognizeWithTesseract = async (worker, imageBuffer, timeoutMs = DEFAULT_OCR_TIMEOUT_MS) => {
  let timer = null;
  const workPromise = worker.recognize(imageBuffer).then((result) => ({
    text: String(result?.data?.text || '').trim(),
    confidence:
      typeof result?.data?.confidence === 'number'
        ? Number(result.data.confidence.toFixed(2))
        : null
  }));
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('Tesseract OCR timed out while processing page scan.');
      err.code = 'OCR_TIMEOUT';
      reject(err);
    }, timeoutMs);
  });

  try {
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const defaultTesseractOcr = async (imageBuffer, { lang = 'eng', timeoutMs = DEFAULT_OCR_TIMEOUT_MS } = {}) => {
  const worker = await createTesseractWorker(lang);
  try {
    return await recognizeWithTesseract(worker, imageBuffer, timeoutMs);
  } finally {
    await worker.terminate().catch(() => {});
  }
};

/**
 * Decodes PNG or JPEG buffer into RGBA pixels + dimensions for QR scanning.
 */
const decodeImageToBitmap = (buffer, mimeType = '') => {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('png') || (buffer[0] === 0x89 && buffer[1] === 0x50)) {
    const decoded = PNG.sync.read(buffer);
    return {
      width: decoded.width,
      height: decoded.height,
      rgba: new Uint8ClampedArray(decoded.data)
    };
  }
  const decoded = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: true });
  return {
    width: decoded.width,
    height: decoded.height,
    rgba: new Uint8ClampedArray(decoded.data)
  };
};

/**
 * Renders every PDF page to an RGBA bitmap + PNG buffer using pdfjs-dist and @napi-rs/canvas,
 * while also extracting native embedded PDF text if present.
 */
const extractPagesFromPdf = async (pdfBuffer, maxPages = MAX_ANALYZED_PDF_PAGES) => {
  const pdfjs = await getPdfJs();
  const { createCanvas } = getCanvasModule();

  // Extract digital PDF text layer in parallel
  const textLayer = await extractPdfPageTexts(pdfBuffer).catch(() => ({ numPages: 0, pageTexts: [] }));

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(pdfBuffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    verbosity: 0
  });
  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages || textLayer.numPages || 0;
  const limit = Math.min(totalPages, maxPages);

  const pages = [];
  for (let pageNum = 1; pageNum <= limit; pageNum += 1) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 2.0 });
    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    const imageData = ctx.getImageData(0, 0, width, height);
    const pngBuffer = canvas.toBuffer('image/png');
    const embeddedText = textLayer.pageTexts[pageNum - 1] || '';
    const rgba2x = new Uint8ClampedArray(imageData.data);

    let preScannedQr = scanQrFromBitmap(rgba2x, width, height);
    if (!preScannedQr.found) {
      const vpHi = page.getViewport({ scale: 3.0 });
      const hiW = Math.max(1, Math.round(vpHi.width));
      const hiH = Math.max(1, Math.round(vpHi.height));
      const hiCanvas = createCanvas(hiW, hiH);
      const hiCtx = hiCanvas.getContext('2d');
      hiCtx.fillStyle = '#FFFFFF';
      hiCtx.fillRect(0, 0, hiW, hiH);
      await page.render({ canvasContext: hiCtx, viewport: vpHi }).promise;
      const hiData = hiCtx.getImageData(0, 0, hiW, hiH);
      preScannedQr = scanQrFromBitmap(new Uint8ClampedArray(hiData.data), hiW, hiH);
    }

    pages.push({
      uploadedPageIndex: pageNum,
      width,
      height,
      rgba: rgba2x,
      imageBuffer: pngBuffer,
      embeddedText,
      preScannedQr
    });
  }

  return { totalPages, pages };
};

/**
 * Extracts per-page QR scan results and OCR / PDF text from an uploaded PDF, PNG, or JPEG file.
 * Supports dependency injection of `ocrRunner` for deterministic tests.
 */
const inspectUploadedDocumentPages = async ({
  buffer,
  mimeType = 'application/pdf',
  ocrRunner = defaultTesseractOcr
} = {}) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return {
      totalUploadedPages: 0,
      pages: [],
      ocrStatus: 'FAILED',
      ocrConfidence: null,
      ocrMethod: 'FAILED',
      combinedText: '',
      ocrTextDigest: null,
      errors: ['Empty uploaded document buffer.']
    };
  }

  const lowerMime = String(mimeType || '').toLowerCase();
  const isPdf = lowerMime.includes('pdf') || buffer.subarray(0, 5).toString('latin1') === '%PDF-';

  let rawPages = [];
  let reportedPageCount = 0;
  const errors = [];

  try {
    if (isPdf) {
      const pdfExtracted = await extractPagesFromPdf(buffer);
      rawPages = pdfExtracted.pages;
      reportedPageCount = pdfExtracted.totalPages;
    } else {
      const bmp = decodeImageToBitmap(buffer, lowerMime);
      rawPages = [
        {
          uploadedPageIndex: 1,
          width: bmp.width,
          height: bmp.height,
          rgba: bmp.rgba,
          imageBuffer: buffer,
          embeddedText: ''
        }
      ];
      reportedPageCount = 1;
    }
  } catch (err) {
    errors.push(`Failed decoding uploaded document structure: ${err.message}`);
    return {
      totalUploadedPages: 0,
      pages: [],
      ocrStatus: 'FAILED',
      ocrConfidence: null,
      ocrMethod: 'FAILED',
      combinedText: '',
      ocrTextDigest: null,
      errors
    };
  }

  const inspectedPages = [];
  let ocrSucceededPages = 0;
  let ocrFailedPages = 0;
  let embeddedTextPages = 0;
  const confidences = [];
  const usesDefaultOcr = ocrRunner === defaultTesseractOcr;
  const pagesNeedingOcr = rawPages.filter(
    (page) => !usesDefaultOcr || String(page.embeddedText || '').trim().length < 30
  );
  let sharedOcrWorker = null;
  let sharedOcrError = null;

  if (usesDefaultOcr && pagesNeedingOcr.length > 0) {
    try {
      sharedOcrWorker = await createTesseractWorker();
    } catch (err) {
      sharedOcrError = err;
    }
  }

  try {
    for (const rawPage of rawPages) {
      const qr = rawPage.preScannedQr || scanQrFromBitmap(rawPage.rgba, rawPage.width, rawPage.height);
      let ocrText = '';
      let confidence = null;
      let pageOcrError = null;
      const embedded = String(rawPage.embeddedText || '').trim();
      const useEmbeddedTextOnly =
        usesDefaultOcr && isPdf && embedded.length >= 30;

      if (!useEmbeddedTextOnly) {
        try {
          if (usesDefaultOcr) {
            if (sharedOcrError) throw sharedOcrError;
            if (!sharedOcrWorker) {
              throw new Error('Tesseract OCR worker is unavailable after a previous page timeout.');
            }
          }
          const ocrRes = usesDefaultOcr
            ? await recognizeWithTesseract(sharedOcrWorker, rawPage.imageBuffer)
            : await ocrRunner(rawPage.imageBuffer, { pageNumber: rawPage.uploadedPageIndex });
          ocrText = String(ocrRes?.text || '').trim();
          if (typeof ocrRes?.confidence === 'number') {
            confidence = ocrRes.confidence;
            confidences.push(ocrRes.confidence);
          }
          if (ocrText.length > 0) ocrSucceededPages += 1;
        } catch (err) {
          ocrFailedPages += 1;
          pageOcrError = err.message || 'OCR engine error';
          errors.push(`Page ${rawPage.uploadedPageIndex} OCR warning: ${pageOcrError}`);
          if (usesDefaultOcr && sharedOcrWorker) {
            await sharedOcrWorker.terminate().catch(() => {});
            sharedOcrWorker = null;
          }
        }
      }

      if (embedded.length >= 30) embeddedTextPages += 1;

      // Combine OCR text + PDF embedded text so both visual scans and digital edits are captured
      let effectiveText = ocrText;
      if (embedded && ocrText) {
        effectiveText = ocrText.length >= embedded.length * 0.6 ? ocrText : `${ocrText}\n${embedded}`;
      } else if (!ocrText && embedded) {
        effectiveText = embedded;
      }

      inspectedPages.push({
        uploadedPageIndex: rawPage.uploadedPageIndex,
        width: rawPage.width,
        height: rawPage.height,
        qr,
        ocrText,
        embeddedText: embedded,
        effectiveText,
        confidence,
        pageOcrError
      });
    }
  } finally {
    if (sharedOcrWorker) {
      await sharedOcrWorker.terminate().catch(() => {});
    }
  }

  const combinedText = inspectedPages
    .map((p) => `[PAGE ${p.uploadedPageIndex}]\n${p.effectiveText}`)
    .join('\n\n')
    .trim();

  const readableChars = inspectedPages.reduce((sum, p) => sum + p.effectiveText.replace(/\s+/g, '').length, 0);
  const avgConfidence =
    confidences.length > 0
      ? Number((confidences.reduce((a, b) => a + b, 0) / confidences.length).toFixed(2))
      : null;

  let ocrStatus = 'COMPLETED';
  let ocrMethod = 'TESSERACT_OCR';

  if (isPdf && embeddedTextPages > 0 && ocrSucceededPages > 0) {
    ocrMethod = 'PDF_TEXT_AND_TESSERACT';
  } else if (isPdf && embeddedTextPages > 0 && ocrSucceededPages === 0) {
    ocrMethod = 'PDF_TEXT_FALLBACK';
  } else if (ocrFailedPages === inspectedPages.length && embeddedTextPages === 0) {
    ocrMethod = 'FAILED';
  }

  if (inspectedPages.length === 0 || (readableChars < 40 && ocrFailedPages > 0)) {
    ocrStatus = 'FAILED';
  } else if (readableChars < Math.max(40, inspectedPages.length * 35) || (avgConfidence !== null && avgConfidence < 40)) {
    ocrStatus = 'UNREADABLE';
  } else if (ocrFailedPages > 0) {
    ocrStatus = 'PARTIAL';
  }

  const uncertainPages = inspectedPages
    .map((p) => {
      const pageChars = String(p.effectiveText || '').replace(/\s+/g, '').length;
      const lowConfidence = typeof p.confidence === 'number' && p.confidence < 65;
      const sparseText = pageChars < 35;
      if (!p.pageOcrError && !lowConfidence && !sparseText) return null;
      const reasons = [];
      if (p.pageOcrError) reasons.push(`OCR error: ${p.pageOcrError}`);
      if (lowConfidence) reasons.push(`Low OCR confidence (${p.confidence}%)`);
      if (sparseText) reasons.push(`Very little readable text (${pageChars} chars)`);
      return {
        uploadedPageIndex: p.uploadedPageIndex,
        confidence: p.confidence,
        readableChars: pageChars,
        reason: reasons.join('; ')
      };
    })
    .filter(Boolean);

  const hasUncertainOcr =
    uncertainPages.length > 0 ||
    ['FAILED', 'UNREADABLE', 'PARTIAL'].includes(ocrStatus) ||
    (avgConfidence !== null && avgConfidence < 65);

  const ocrTextDigest = combinedText
    ? crypto.createHash('sha256').update(combinedText).digest('hex')
    : null;

  return {
    totalUploadedPages: reportedPageCount || inspectedPages.length,
    pages: inspectedPages,
    ocrStatus,
    ocrConfidence: avgConfidence,
    ocrMethod,
    combinedText,
    ocrTextDigest,
    readableChars,
    uncertainPages,
    hasUncertainOcr,
    errors
  };
};

module.exports = {
  MAX_ANALYZED_PDF_PAGES,
  defaultTesseractOcr,
  decodeImageToBitmap,
  extractPagesFromPdf,
  inspectUploadedDocumentPages
};

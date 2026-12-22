const fs = require('fs');
const PDFDocument = require('pdfkit');
const { buildPageQrPayload, createQrMatrix } = require('./contractQrService');
const { buildImmutableContractSnapshot } = require('./contractSnapshotService');
const config = require('../config/env');
const {
  A4_W,
  A4_H,
  STITCH_PALETTE,
  formatETB,
  formatNumberETB,
  resolveCompanyIdentity,
  sanitizeBrandText,
  buildMasterContractTemplateData
} = require('./masterContractTemplate');

// ============================================================================
// LAYOUT METRICS (Scaled faithfully from 794x1123 Stitch canvas to 595.28x841.89 A4)
// ============================================================================
const MARGIN_X = 30;
const CONTENT_W = A4_W - MARGIN_X * 2; // 535.28 pt
const TOP_P1 = 24;
const TOP_CONT = 22;
const FOOTER_Y = A4_H - 48; // Top border of fixed 48pt footer bar (matches Stitch proportions + crisp QR margin)
const BOTTOM_LIMIT = A4_H - 56; // Keeps crisp gap above footer border & QR box

const PALETTE = STITCH_PALETTE;
const isDevelopmentOrTest = () =>
  ['development', 'test'].includes(String(process.env.NODE_ENV || config.nodeEnv).toLowerCase());

const FONT_CANDIDATES = {
  regular: [
    'C:/Windows/Fonts/segoeui.ttf',
    'C:/Windows/Fonts/arial.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
  ],
  bold: [
    'C:/Windows/Fonts/segoeuib.ttf',
    'C:/Windows/Fonts/arialbd.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
  ],
  italic: [
    'C:/Windows/Fonts/segoeuii.ttf',
    'C:/Windows/Fonts/ariali.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Italic.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf'
  ],
  boldItalic: [
    'C:/Windows/Fonts/segoeuiz.ttf',
    'C:/Windows/Fonts/arialbi.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf'
  ],
  mono: [
    'C:/Windows/Fonts/consola.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'
  ]
};

const firstExistingFile = (paths = []) =>
  paths.find((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });

const configureFonts = (doc) => {
  const regPath = firstExistingFile(FONT_CANDIDATES.regular);
  const boldPath = firstExistingFile(FONT_CANDIDATES.bold);
  const italicPath = firstExistingFile(FONT_CANDIDATES.italic);
  const boldItalicPath = firstExistingFile(FONT_CANDIDATES.boldItalic);
  const monoPath = firstExistingFile(FONT_CANDIDATES.mono);

  const fontMap = {
    regular: 'Helvetica',
    bold: 'Helvetica-Bold',
    italic: 'Helvetica-Oblique',
    boldItalic: 'Helvetica-BoldOblique',
    mono: 'Courier'
  };

  if (regPath && boldPath && italicPath && boldItalicPath) {
    try {
      doc.registerFont('AzraRegular', regPath);
      doc.registerFont('AzraBold', boldPath);
      doc.registerFont('AzraItalic', italicPath);
      doc.registerFont('AzraBoldItalic', boldItalicPath);
      fontMap.regular = 'AzraRegular';
      fontMap.bold = 'AzraBold';
      fontMap.italic = 'AzraItalic';
      fontMap.boldItalic = 'AzraBoldItalic';
    } catch {
      // Keep Helvetica defaults if font file registration fails
    }
  }

  if (monoPath) {
    try {
      doc.registerFont('AzraMono', monoPath);
      fontMap.mono = 'AzraMono';
    } catch {
      // Keep Courier default
    }
  }

  return fontMap;
};

// ============================================================================
// REUSABLE STITCH VECTOR PRIMITIVES & COMPONENTS
// ============================================================================
const drawStarPath = (doc, cx, cy, outerR, innerR, color) => {
  doc.save();
  doc.fillColor(color);
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = cx + r * Math.cos(angle);
    const py = cy + r * Math.sin(angle);
    if (i === 0) doc.moveTo(px, py);
    else doc.lineTo(px, py);
  }
  doc.closePath().fill();
  doc.restore();
};

const drawAzraBrandLockup = (doc, fonts, x, y, taglineText) => {
  // Teal 5-point star + arc matching Stitch SVG (142x52px -> scaled ~106x39pt)
  drawStarPath(doc, x + 13.5, y + 11.5, 5.2, 2.2, PALETTE.teal);
  doc.save();
  doc.moveTo(x + 4, y + 25.5)
    .bezierCurveTo(x + 11, y + 17, x + 20, y + 12.5, x + 32, y + 11)
    .lineWidth(1.6)
    .lineCap('round')
    .strokeColor(PALETTE.teal)
    .stroke();
  doc.restore();

  doc.font(fonts.bold).fontSize(20).fillColor(PALETTE.navy)
    .text('AZRA', x + 9, y + 11, { characterSpacing: 1.1, lineBreak: false });
  doc.font(fonts.bold).fontSize(5.7).fillColor(PALETTE.navy)
    .text('EVENTS & CELEBRATIONS', x + 9.5, y + 33.5, { characterSpacing: 1.2, lineBreak: false });

  // Vertical divider + tagline
  const divX = x + 106;
  doc.moveTo(divX, y + 4).lineTo(divX, y + 37).lineWidth(1.1).strokeColor(PALETTE.border).stroke();
  doc.font(fonts.italic).fontSize(8.3).fillColor(PALETTE.navy)
    .text(taglineText, divX + 10, y + 10, { width: 122, lineGap: 1.5 });
};

const drawRunningHeader = (doc, fonts, leftTitle, rightPairs = []) => {
  const yTop = TOP_CONT;
  drawStarPath(doc, MARGIN_X + 7, yTop + 6, 3.3, 1.4, PALETTE.teal);
  doc.font(fonts.bold).fontSize(11).fillColor(PALETTE.navy)
    .text('AZRA', MARGIN_X + 13, yTop + 0.5, { characterSpacing: 0.7, lineBreak: false });
  doc.font(fonts.bold).fontSize(7.4).fillColor(PALETTE.navy)
    .text(leftTitle.toUpperCase(), MARGIN_X + 51, yTop + 3.4, { width: 222, lineBreak: false });

  const rightStr = rightPairs.map(([lbl, val]) => `${lbl}: ${val}`).join('   |   ');
  doc.font(fonts.regular).fontSize(6.5).fillColor(PALETTE.slate)
    .text(rightStr, MARGIN_X + 255, yTop + 4, {
      width: CONTENT_W - 255,
      align: 'right',
      lineBreak: false
    });

  const ruleY = yTop + 17.5;
  doc.moveTo(MARGIN_X, ruleY).lineTo(MARGIN_X + CONTENT_W, ruleY)
    .lineWidth(1.5).strokeColor(PALETTE.navy).stroke();
  return ruleY + 9;
};

const drawRoundedSectionFrame = (doc, x, y, w, h, headerH, leftTitle, rightTag, fonts) => {
  doc.roundedRect(x, y, w, h, 3).fill(PALETTE.white);
  if (headerH > 0) {
    doc.save();
    doc.roundedRect(x, y, w, h, 3).clip();
    doc.rect(x, y, w, headerH).fill(PALETTE.navy);
    doc.restore();
    const titleW = rightTag ? Math.max(80, w - 185) : w - 18;
    doc.font(fonts.bold).fontSize(7.6).fillColor(PALETTE.white)
      .text(leftTitle.toUpperCase(), x + 9, y + 5.2, { width: titleW, lineBreak: false });
    if (rightTag) {
      doc.font(fonts.regular).fontSize(6.6).fillColor(PALETTE.border)
        .text(rightTag, x + w - 195, y + 5.8, { width: 186, align: 'right', lineBreak: false });
    }
  }
  doc.roundedRect(x, y, w, h, 3).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
};

const drawPenIcon = (doc, cx, cy, r) => {
  doc.save();
  doc.circle(cx, cy, r).fill(PALETTE.teal);
  doc.moveTo(cx - 3, cy + 3).lineTo(cx + 3, cy - 3).lineWidth(1.2).strokeColor(PALETTE.white).stroke();
  doc.moveTo(cx + 1.2, cy - 3).lineTo(cx + 3, cy - 1.2).lineWidth(1.2).strokeColor(PALETTE.white).stroke();
  doc.restore();
};

const drawCheckBadge = (doc, cx, cy, r, bg) => {
  doc.save();
  doc.circle(cx, cy, r).fill(bg);
  doc.moveTo(cx - 2.6, cy + 0.2)
    .lineTo(cx - 0.6, cy + 2.2)
    .lineTo(cx + 2.8, cy - 2)
    .lineWidth(1.3)
    .strokeColor(PALETTE.white)
    .stroke();
  doc.restore();
};

const drawCrossBadge = (doc, cx, cy, r, bg) => {
  doc.save();
  doc.circle(cx, cy, r).fill(bg);
  doc.moveTo(cx - 2.2, cy - 2.2).lineTo(cx + 2.2, cy + 2.2).lineWidth(1.2).strokeColor(PALETTE.white).stroke();
  doc.moveTo(cx + 2.2, cy - 2.2).lineTo(cx - 2.2, cy + 2.2).lineWidth(1.2).strokeColor(PALETTE.white).stroke();
  doc.restore();
};

const drawStitchFooterAndQr = (doc, fonts, sp, data) => {
  const fY = FOOTER_Y;
  // White band fill & top rule
  doc.rect(0, fY, A4_W, A4_H - fY).fill(PALETTE.white);
  doc.moveTo(0, fY).lineTo(A4_W, fY).lineWidth(0.75).strokeColor(PALETTE.border).stroke();

  // Diagonal Stitch accent ribbon at extreme bottom-right corner
  doc.save();
  doc.moveTo(A4_W - 60, A4_H)
    .lineTo(A4_W, A4_H - 25)
    .lineTo(A4_W, A4_H)
    .closePath()
    .fill(PALETTE.navy);
  doc.moveTo(A4_W - 68, A4_H)
    .lineTo(A4_W, A4_H - 30)
    .lineTo(A4_W, A4_H - 25)
    .lineTo(A4_W - 60, A4_H)
    .closePath()
    .fill(PALETTE.teal);
  doc.restore();

  if (isDevelopmentOrTest() && data.execution.companySigningMode === 'DEVELOPMENT') {
    doc.font(fonts.bold).fontSize(6.5).fillColor('#B42318')
      .text('DEVELOPMENT TEST COPY — NOT A PRODUCTION LEGAL AUTHORIZATION', MARGIN_X, fY + 4, {
        width: 344,
        lineBreak: false
      });
  }

  // Left footer metadata (Address · Phone · Email)
  const footerInfo = [data.company.address, data.company.phonePrimary, data.company.email].filter(Boolean).join('   ·   ');
  doc.font(fonts.regular).fontSize(6.5).fillColor(PALETTE.slate)
    .text(footerInfo, MARGIN_X, fY + 18.5, {
      width: 344,
      ellipsis: true,
      lineBreak: false
    });

  // Page X of Y + QR label cleanly left of the QR code
  doc.font(fonts.bold).fontSize(7.1).fillColor(PALETTE.navy)
    .text(`Page ${sp.pageNumber} of ${sp.totalPages}`, MARGIN_X + 346, fY + 14.5, {
      width: 100,
      align: 'right',
      lineBreak: false
    });
  doc.font(fonts.regular).fontSize(5.8).fillColor(PALETTE.muted)
    .text(`${data.contractRef} · Scan QR`, MARGIN_X + 346, fY + 25, {
      width: 100,
      align: 'right',
      lineBreak: false
    });

  // Crisp Vector Per-Page QR Stamp inside unoccluded zone (x=481..523, clear of diagonal corner accent)
  const qrBoxSize = 42;
  const qrX = A4_W - 114;
  const qrY = fY + 3;
  doc.roundedRect(qrX, qrY, qrBoxSize, qrBoxSize, 2).fillAndStroke(PALETTE.white, PALETTE.border);
  const matrix = sp.qrMatrix;
  if (matrix && matrix.modules && matrix.modules.size > 0) {
    const dim = matrix.modules.size;
    const modData = matrix.modules.data;
    const quiet = 2.8;
    const drawDim = qrBoxSize - quiet * 2;
    const modSize = drawDim / dim;
    const originX = qrX + quiet;
    const originY = qrY + quiet;
    doc.save();
    doc.fillColor('#0F172A');
    for (let r = 0; r < dim; r += 1) {
      let runStart = -1;
      for (let c = 0; c <= dim; c += 1) {
        const isDark = c < dim && Boolean(modData[r * dim + c]);
        if (isDark && runStart === -1) {
          runStart = c;
        } else if (!isDark && runStart !== -1) {
          doc.rect(
            originX + runStart * modSize,
            originY + r * modSize,
            (c - runStart) * modSize + 0.04,
            modSize + 0.04
          );
          runStart = -1;
        }
      }
    }
    doc.fill();
    doc.restore();
  }
};

// ============================================================================
// MAIN MASTER CONTRACT PDF GENERATOR
// ============================================================================
class ContractPdfService {
  static async generateA4ContractPdf(contract) {
    return this.generateContractPdf(contract);
  }

  static async generateAmendmentPdf(amendment) {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: 'A4',
          margins: { top: 36, bottom: 40, left: MARGIN_X, right: MARGIN_X },
          info: {
            Title: `AZRA Contract Amendment #${amendment.amendmentNumber}`,
            Author: 'AZRA Events & Celebrations',
            Subject: `Physical contract amendment for ${amendment.contract?.booking?.reference || amendment.contractId}`
          }
        });
        const chunks = [];
        const fonts = configureFonts(doc);
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        drawAzraBrandLockup(doc, fonts, MARGIN_X, 26, 'Formal Contract Amendment');
        doc.font(fonts.bold).fontSize(18).fillColor(PALETTE.navy)
          .text(`CONTRACT AMENDMENT #${amendment.amendmentNumber}`, MARGIN_X, 92);
        doc.font(fonts.regular).fontSize(9).fillColor(PALETTE.slate)
          .text(`Contract reference: ${amendment.contract?.booking?.reference || amendment.contractId}`, MARGIN_X, 119);
        doc.text(`Customer: ${amendment.contract?.booking?.customer?.fullName || 'Contract customer'}`, MARGIN_X, 134);
        doc.text(`Event: ${amendment.contract?.booking?.title || 'Contract event'}`, MARGIN_X, 149);
        const eventDate = amendment.contract?.booking?.preferredDate;
        doc.text(`Event date: ${eventDate ? new Date(eventDate).toISOString().slice(0, 10) : 'Not specified'}`, MARGIN_X, 164);
        doc.text(`Drafted: ${new Date(amendment.createdAt || Date.now()).toISOString().slice(0, 10)}`, MARGIN_X, 179);

        let y = 208;
        doc.roundedRect(MARGIN_X, y, CONTENT_W, 24, 4).fill(PALETTE.navy);
        doc.font(fonts.bold).fontSize(9).fillColor(PALETTE.white)
          .text('AMENDMENT TERMS', MARGIN_X + 12, y + 7);
        y += 38;
        doc.font(fonts.bold).fontSize(10).fillColor(PALETTE.navy).text('Description', MARGIN_X, y);
        y += 16;
        doc.font(fonts.regular).fontSize(10).fillColor(PALETTE.slate)
          .text(String(amendment.description || ''), MARGIN_X, y, { width: CONTENT_W, lineGap: 3 });
        y = doc.y + 20;
        doc.font(fonts.bold).fontSize(10).fillColor(PALETTE.navy).text('Affected services or terms', MARGIN_X, y);
        y += 16;
        const affectedServices = amendment.affectedServices == null
          ? 'No additional scope details specified.'
          : typeof amendment.affectedServices === 'string'
            ? amendment.affectedServices
            : JSON.stringify(amendment.affectedServices);
        doc.font(fonts.regular).fontSize(10).fillColor(PALETTE.slate)
          .text(affectedServices, MARGIN_X, y, { width: CONTENT_W, lineGap: 3 });
        y = doc.y + 20;

        if (y > A4_H - 220) {
          doc.addPage();
          y = 70;
        }
        doc.roundedRect(MARGIN_X, y, CONTENT_W, 82, 4).fillAndStroke(PALETTE.surface, PALETTE.border);
        doc.font(fonts.regular).fontSize(9).fillColor(PALETTE.slate)
          .text('Previous contract total', MARGIN_X + 14, y + 15);
        doc.text('Adjustment', MARGIN_X + 14, y + 37);
        doc.font(fonts.bold).fillColor(PALETTE.navy)
          .text('Proposed amended total', MARGIN_X + 14, y + 59);
        doc.font(fonts.regular).fontSize(9).fillColor(PALETTE.slate)
          .text(formatETB(amendment.previousTotal), MARGIN_X + CONTENT_W - 170, y + 15, { width: 155, align: 'right' });
        doc.text(formatETB(amendment.costAdjustment), MARGIN_X + CONTENT_W - 170, y + 37, { width: 155, align: 'right' });
        doc.font(fonts.bold).fontSize(10).fillColor(PALETTE.navy)
          .text(formatETB(amendment.newTotal), MARGIN_X + CONTENT_W - 170, y + 59, { width: 155, align: 'right' });
        y += 108;

        doc.font(fonts.regular).fontSize(9).fillColor(PALETTE.slate)
          .text('Both parties must print this amendment and sign it by hand. Typed names, electronic signatures, and click-to-sign are not accepted. The amendment changes the active contract only after AZRA completes its authorized review and approval.', MARGIN_X, y, { width: CONTENT_W, lineGap: 3 });
        y = doc.y + 40;
        if (y > A4_H - 125) {
          doc.addPage();
          y = 70;
        }
        const signatureWidth = (CONTENT_W - 36) / 2;
        [
          ['CUSTOMER — HANDWRITTEN SIGNATURE', MARGIN_X],
          ['AZRA AUTHORIZED REPRESENTATIVE — HANDWRITTEN SIGNATURE', MARGIN_X + signatureWidth + 36]
        ].forEach(([label, x]) => {
          doc.moveTo(x, y + 42).lineTo(x + signatureWidth, y + 42).lineWidth(0.8).strokeColor(PALETTE.border).stroke();
          doc.font(fonts.bold).fontSize(7).fillColor(PALETTE.navy).text(label, x, y + 48, { width: signatureWidth });
          doc.font(fonts.regular).fontSize(8).fillColor(PALETTE.slate).text('Printed name: ____________________', x, y + 68, { width: signatureWidth });
          doc.text('Date: ___________________________', x, y + 84, { width: signatureWidth });
        });

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }

  static async generateContractPdf(contract = {}, options = {}) {
    const { pdfBuffer } = await this.generateContractPdfWithMeta(contract, options);
    return pdfBuffer;
  }

  static async generateContractPdfWithMeta(contract = {}, options = {}) {
    return new Promise((resolve, reject) => {
      try {
        // Extract auto-sign options (transient only — never stored in JSON/snapshot)
        const companySignatureImageBuffer = (options && options.companySignatureImageBuffer instanceof Buffer)
          ? options.companySignatureImageBuffer : null;
        const companyStampImageBuffer = (options && options.companyStampImageBuffer instanceof Buffer)
          ? options.companyStampImageBuffer : null;
        const autoCompanySignerName = (options && options.companySignerName) || null;
        const autoCompanySignerTitle = (options && options.companySignerTitle) || null;
        const autoCompanySignedAt = (options && options.companySignedAt) || null;
        const companySigningMode = options?.companySigningMode || contract.companySigningMode || null;
        const hasEmbeddedCompanyAssets = Boolean(companySignatureImageBuffer && companyStampImageBuffer);

        const data = buildMasterContractTemplateData(contract);
        data.execution.companySigningMode = companySigningMode;
        const docTitle = `AZRA Master Event Service Agreement - ${data.contractRef}`;

        const doc = new PDFDocument({
          size: 'A4',
          margins: { top: TOP_CONT, bottom: 20, left: MARGIN_X, right: MARGIN_X },
          bufferPages: true,
          info: {
            Title: docTitle,
            Author: `${data.company.brandName} — Events & Celebrations`,
            Subject: `Physical Execution Contract Agreement (${data.contractRef})`,
            Keywords: 'AZRA, Physical Contract, Event Management Agreement, Addis Ababa, Ethiopia'
          }
        });

        const fonts = configureFonts(doc);
        const chunks = [];
        let builtSnapshot = null;
        let builtPageRecords = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () =>
          resolve({
            pdfBuffer: Buffer.concat(chunks),
            snapshot: builtSnapshot,
            pageRecords: builtPageRecords
          })
        );
        doc.on('error', reject);

        const paintWhite = () => {
          doc.save();
          doc.rect(0, 0, A4_W, A4_H).fill(PALETTE.white);
          doc.restore();
        };
        paintWhite();
        doc.on('pageAdded', paintWhite);

        const measure = (text, fontKey, size, width, lineGap = 1.6) => {
          doc.font(fonts[fontKey]).fontSize(size);
          return doc.heightOfString(String(text || ''), { width, lineGap });
        };

        // Track actual start pages for dynamic Page 1 TOC accuracy
        const pageBookmarks = { page1: 1, page2: 2, page3: 3, page4: 4, page5: 5 };
        let tocOriginY = 0;

        // ====================================================================
        // PAGE 1 — CONTRACT OVERVIEW (Exact Stitch Page 1 Layout)
        // ====================================================================
        let y = TOP_P1;

        // 1A. Top Header: Brand Lockup & 5-Row Reference Meta Block
        drawAzraBrandLockup(doc, fonts, MARGIN_X, y, data.company.taglineQuote);

        const metaRows = [
          ['Contract Ref:', data.contractRef],
          ['Quotation Ref:', data.quoteRef],
          ['Booking Ref:', data.bookingRef],
          ['Issued Date:', data.issueDate],
          ['Document Status:', data.statusLabel]
        ];
        const metaRightW = 246;
        const metaRightX = MARGIN_X + CONTENT_W - metaRightW;
        let my = y;
        metaRows.forEach(([lbl, val]) => {
          doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.navy)
            .text(lbl, metaRightX, my, { width: 88, align: 'right', lineBreak: false });
          doc.font(fonts.mono).fontSize(6.9).fillColor(PALETTE.navy)
            .text(val, metaRightX + 93, my + 0.3, { width: metaRightW - 93, align: 'right', lineBreak: false });
          my += 10.6;
        });
        y += 56;

        // 1B. Deep Navy Title Banner + Teal Status Pill
        const bannerH = 26;
        doc.roundedRect(MARGIN_X, y, CONTENT_W, bannerH, 3).fill(PALETTE.navy);
        doc.font(fonts.bold).fontSize(10.8).fillColor(PALETTE.white)
          .text('MASTER EVENT MANAGEMENT & SERVICE AGREEMENT', MARGIN_X + 12, y + 7.2, {
            width: 390,
            characterSpacing: 0.5,
            lineBreak: false
          });
        const badgeW = 118;
        const badgeX = MARGIN_X + CONTENT_W - badgeW - 10;
        doc.roundedRect(badgeX, y + 5.5, badgeW, 15, 2.5).fill(PALETTE.teal);
        doc.font(fonts.bold).fontSize(6.5).fillColor(PALETTE.white)
          .text('PHYSICAL INK EXECUTION', badgeX, y + 9.2, { width: badgeW, align: 'center', lineBreak: false });
        y += bannerH + 9;

        // 1C. Physical Handwritten Ink Signing Notice Strip
        const noticeH = 38;
        doc.roundedRect(MARGIN_X, y, CONTENT_W, noticeH, 3).fillAndStroke(PALETTE.surface, PALETTE.border);
        doc.rect(MARGIN_X, y, 3.2, noticeH).fill(PALETTE.teal);
        drawPenIcon(doc, MARGIN_X + 16, y + noticeH / 2, 8);
        doc.font(fonts.bold).fontSize(7.6).fillColor(PALETTE.navy)
          .text('Physical Handwritten Ink Signing Notice', MARGIN_X + 31, y + 6.5, { width: 350, lineBreak: false });
        doc.font(fonts.regular).fontSize(6.9).fillColor(PALETTE.slate)
          .text(
            hasEmbeddedCompanyAssets
              ? 'The AZRA authorized signature and official stamp are embedded. The Customer must hand-sign the final page in ink; typed or electronic customer signatures are not valid.'
              : 'This Agreement requires wet-ink handwritten signatures from both parties on the final page. Electronic or typed signatures are not valid.',
            MARGIN_X + 31,
            y + 17,
            { width: 375, lineGap: 1.25 }
          );
        doc.font(fonts.bold).fontSize(6.4).fillColor(PALETTE.teal)
          .text('SIGNING DEADLINE', MARGIN_X + 412, y + 7.5, { width: 114, align: 'right', lineBreak: false });
        doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.navy)
          .text(data.signingDeadlineDisplay, MARGIN_X + 392, y + 18.5, { width: 134, align: 'right', lineBreak: false });
        y += noticeH + 9;

        // 1D. Section 1: Contracting Parties (2 Columns with Sub-Bars)
        const colHalfW = CONTENT_W / 2;
        const kvLabelW = 86;
        const kvValW = colHalfW - 18 - kvLabelW;
        const partyARows = [
          ['Brand / Trade Name:', data.company.tradeName, true],
          ['Legal Entity:', data.company.legalEntityDisplay, false],
          ['TIN Number:', data.company.tinNumber, false],
          ['Reg. & License:', [data.company.registrationNumber, data.company.businessLicenseNumber].filter(Boolean).join(' · '), false],
          ['Principal Address:', data.company.address, false],
          ['Official Contact:', [data.company.phonePrimary, data.company.email].filter(Boolean).join(' · '), false]
        ].filter(([, value]) => String(value || '').trim());
        const partyBRows = [
          ['Customer Full Name:', data.customer.fullName, true],
          ['Phone Number:', data.customer.phone, false],
          ['Email Address:', data.customer.email, false],
          ['Residential / Office:', data.customer.address, false],
          ['ID / Kebele / TIN:', data.customer.idOrTin, false],
          ['Verification Note:', 'Original ID verified upon physical ink execution.', false]
        ];
        const measureKvRows = (rows) =>
          rows.reduce((sum, [, val, bold]) => sum + Math.max(12, measure(val, bold ? 'bold' : 'regular', 7.3, kvValW, 1.4)) + 3.5, 0);

        const sec1BodyH = Math.max(measureKvRows(partyARows), measureKvRows(partyBRows)) + 12;
        const sec1H = 20 + 17 + sec1BodyH;
        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, sec1H, 20, '1. Contracting Parties', 'Company Profile & Booking Customer Record', fonts);

        // Sub-bars
        const subY = y + 20;
        doc.rect(MARGIN_X + 0.5, subY, CONTENT_W - 1, 17).fill(PALETTE.surface);
        doc.moveTo(MARGIN_X, subY + 17).lineTo(MARGIN_X + CONTENT_W, subY + 17).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        doc.moveTo(MARGIN_X + colHalfW, y + 20).lineTo(MARGIN_X + colHalfW, y + sec1H).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        doc.font(fonts.bold).fontSize(7).fillColor(PALETTE.navy)
          .text('PARTY A — SERVICE PROVIDER (AZRA)', MARGIN_X + 9, subY + 4.8, { width: colHalfW - 18 });
        doc.text('PARTY B — CUSTOMER (CONTRACTING COUNTERPARTY)', MARGIN_X + colHalfW + 9, subY + 4.8, { width: colHalfW - 18 });

        const renderKvList = (startX, startY, rows) => {
          let ry = startY;
          rows.forEach(([lbl, val, bold]) => {
            doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.navy).text(lbl, startX, ry, { width: kvLabelW - 4 });
            doc.font(fonts[bold ? 'bold' : 'regular']).fontSize(7.3).fillColor(PALETTE.slate)
              .text(val, startX + kvLabelW, ry, { width: kvValW, lineGap: 1.4 });
            const h = Math.max(12, measure(val, bold ? 'bold' : 'regular', 7.3, kvValW, 1.4));
            ry += h + 3.5;
          });
        };
        renderKvList(MARGIN_X + 9, subY + 23, partyARows);
        renderKvList(MARGIN_X + colHalfW + 9, subY + 23, partyBRows);
        y += sec1H + 9;

        // 1E. Section 2: Assigned AZRA Event Coordinator & Production Contact
        const sec2Left = [
          ['Coordinator Name:', data.coordinator.name, true],
          ['Direct Phone:', data.coordinator.phone, false]
        ];
        const sec2Right = [
          ['Role / Designation:', data.coordinator.role, false],
          ['Contact Email:', data.coordinator.email, false]
        ];
        const sec2BodyH = Math.max(measureKvRows(sec2Left), measureKvRows(sec2Right)) + 10;
        const sec2H = 20 + sec2BodyH;
        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, sec2H, 20, '2. Assigned AZRA Event Coordinator & Production Contact', 'Primary Point of Contact', fonts);
        doc.moveTo(MARGIN_X + colHalfW, y + 20).lineTo(MARGIN_X + colHalfW, y + sec2H).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        renderKvList(MARGIN_X + 9, y + 26, sec2Left);
        renderKvList(MARGIN_X + colHalfW + 9, y + 26, sec2Right);
        y += sec2H + 9;

        // 1F. Section 3: Event Information & Production Schedule + Key Milestones Strip
        const sec3Left = [
          ['Event Title / Occasion:', data.event.title, true],
          ['Event Category:', data.event.category, false],
          ['Scheduled Event Date:', data.event.date, false],
          ['Expected Guest Count:', data.event.guestCount, false]
        ];
        const sec3Right = [
          ['Event Hours (EAT):', data.event.time, false],
          ['Setup & Teardown:', data.event.setupWindow, false],
          ['Venue & Full Address:', data.event.venue, false],
          ['Booking Created Date:', data.createdDate, false]
        ];
        const sec3TopH = Math.max(measureKvRows(sec3Left), measureKvRows(sec3Right)) + 10;
        const milestoneStripH = 54;
        const sec3H = 20 + sec3TopH + milestoneStripH;
        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, sec3H, 20, '3. Event Information & Production Schedule', 'Retrieved from Booking Record', fonts);
        doc.moveTo(MARGIN_X + colHalfW, y + 20).lineTo(MARGIN_X + colHalfW, y + 20 + sec3TopH).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        renderKvList(MARGIN_X + 9, y + 26, sec3Left);
        renderKvList(MARGIN_X + colHalfW + 9, y + 26, sec3Right);

        // Key Milestones Strip (3 cards)
        const stripY = y + 20 + sec3TopH;
        doc.rect(MARGIN_X + 0.5, stripY, CONTENT_W - 1, milestoneStripH - 0.5).fill(PALETTE.surface);
        doc.moveTo(MARGIN_X, stripY).lineTo(MARGIN_X + CONTENT_W, stripY).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        const pillGap = 8;
        const pillW = (CONTENT_W - 18 - pillGap * 2) / 3;
        const milestones = [
          ['BOOKING DATE', data.createdDate, 'Quotation accepted & locked', PALETTE.border],
          ['CONTRACT SIGNING DEADLINE', data.signingDeadlineDisplay, data.deadlineRuleLabel, PALETTE.teal],
          ['SCHEDULED EVENT DATE', data.event.date, 'Final balance due per Section 5', PALETTE.border]
        ];
        milestones.forEach(([lbl, val, note, borderCol], idx) => {
          const px = MARGIN_X + 9 + idx * (pillW + pillGap);
          const py = stripY + 7;
          doc.roundedRect(px, py, pillW, 40, 3).fillAndStroke(PALETTE.white, borderCol);
          doc.font(fonts.bold).fontSize(6.2).fillColor(PALETTE.teal).text(lbl, px + 8, py + 5.5, { width: pillW - 16, lineBreak: false });
          doc.font(fonts.bold).fontSize(7.6).fillColor(PALETTE.navy).text(val, px + 8, py + 15.5, { width: pillW - 16, lineBreak: false });
          doc.font(fonts.regular).fontSize(6.1).fillColor(PALETTE.muted).text(note, px + 8, py + 27, { width: pillW - 16, ellipsis: true, lineBreak: false });
        });
        y += sec3H + 9;

        // 1G. Agreement Structure & Document Navigation TOC
        const overviewH = 78;
        doc.roundedRect(MARGIN_X, y, CONTENT_W, overviewH, 3).fillAndStroke(PALETTE.surface, PALETTE.border);
        const ovHalf = (CONTENT_W - 28) / 2;
        doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.navy)
          .text('AGREEMENT STRUCTURE & PRECEDENCE', MARGIN_X + 10, y + 8, { width: ovHalf });
        doc.font(fonts.regular).fontSize(7).fillColor(PALETTE.slate)
          .text(
            `This Master Event Management & Service Agreement ("Agreement") is entered into as of ${data.issueDate} between Party A and Party B. Only services, deliverables, and pricing explicitly itemized in the accepted quotation (${data.quoteRef}) are bound by this contract.`,
            MARGIN_X + 10,
            y + 20,
            { width: ovHalf, lineGap: 1.8 }
          );

        const tocX = MARGIN_X + ovHalf + 18;
        doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.navy)
          .text('DOCUMENT NAVIGATION', tocX, y + 8, { width: ovHalf });
        tocOriginY = y + 20; // Populated accurately right before doc.end() after Schedule A page count is known!

        // ====================================================================
        // PAGE 2 (+ OVERFLOW) — AGREED SERVICES & FINANCIAL SUMMARY
        // ====================================================================
        doc.addPage();
        pageBookmarks.page2 = doc.bufferedPageRange().count;
        y = drawRunningHeader(doc, fonts, 'Master Event Management & Service Agreement', [
          ['Contract', data.contractRef],
          ['Quote', data.quoteRef]
        ]);

        // 2A. Section 4: Schedule A 6-Column Services Table
        const colWidths = [24, 272.28, 66, 33, 68, 72];
        const drawScheduleATableHeader = (isCont = false) => {
          doc.roundedRect(MARGIN_X, y, CONTENT_W, 20, 3).fill(PALETTE.navy);
          doc.rect(MARGIN_X, y + 14, CONTENT_W, 6).fill(PALETTE.navy);
          doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.white)
            .text(
              isCont
                ? '4. AGREED SERVICES, DELIVERABLES & EXCLUSIONS (SCHEDULE A — CONTINUED)'
                : '4. AGREED SERVICES, DELIVERABLES & EXCLUSIONS (SCHEDULE A)',
              MARGIN_X + 9,
              y + 5.5,
              { width: 375, lineBreak: false }
            );
          doc.font(fonts.regular).fontSize(6.5).fillColor(PALETTE.border)
            .text('Selected Services Only from Accepted Quotation', MARGIN_X + 355, y + 6, {
              width: 171,
              align: 'right',
              lineBreak: false
            });
          y += 20;

          const thY = y;
          doc.rect(MARGIN_X, thY, CONTENT_W, 19).fill(PALETTE.surface);
          doc.moveTo(MARGIN_X, thY + 19).lineTo(MARGIN_X + CONTENT_W, thY + 19).lineWidth(1.1).strokeColor(PALETTE.navy).stroke();
          doc.moveTo(MARGIN_X, thY).lineTo(MARGIN_X, thY + 19).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
          doc.moveTo(MARGIN_X + CONTENT_W, thY).lineTo(MARGIN_X + CONTENT_W, thY + 19).lineWidth(0.75).strokeColor(PALETTE.border).stroke();

          const headers = [
            ['#', 'center'],
            ['Service, Deliverables & Exclusions', 'left'],
            ['Category', 'left'],
            ['Qty', 'center'],
            ['Unit (ETB)', 'right'],
            ['Total (ETB)', 'right']
          ];
          let cx = MARGIN_X;
          headers.forEach(([hTitle, align], i) => {
            doc.font(fonts.bold).fontSize(6.8).fillColor(PALETTE.navy)
              .text(hTitle.toUpperCase(), cx + 5, thY + 6, {
                width: colWidths[i] - 10,
                align,
                lineBreak: false
              });
            cx += colWidths[i];
          });
          y += 19;
        };

        drawScheduleATableHeader(false);

        const servicesToRender = data.services;
        if (servicesToRender.length === 0) {
          const emptyH = 34;
          doc.rect(MARGIN_X, y, CONTENT_W, emptyH).fillAndStroke(PALETTE.surfaceAlt, PALETTE.border);
          doc.font(fonts.italic).fontSize(7.4).fillColor(PALETTE.muted)
            .text('No itemized services listed in this contract draft.', MARGIN_X + 12, y + 12, { width: CONTENT_W - 24 });
          y += emptyH;
        } else {
          servicesToRender.forEach((srv, idx) => {
            const detailW = colWidths[1] - 12;
            const lines = [];
            const titleH = measure(srv.title, 'bold', 7.8, detailW, 1.3);
            let detailH = titleH + 3;
            if (srv.description) {
              const dh = measure(srv.description, 'regular', 7.1, detailW, 1.35);
              lines.push({ text: srv.description, lead: null, h: dh });
              detailH += dh + 3;
            }
            if (srv.deliverables) {
              const txt = `Deliverables: ${srv.deliverables}`;
              const lh = measure(txt, 'bold', 6.9, detailW, 1.35);
              lines.push({ text: srv.deliverables, lead: 'Deliverables:', h: lh });
              detailH += lh + 2.5;
            }
            if (srv.inclusions) {
              const txt = `Inclusions: ${srv.inclusions}`;
              const lh = measure(txt, 'bold', 6.9, detailW, 1.35);
              lines.push({ text: srv.inclusions, lead: 'Inclusions:', h: lh });
              detailH += lh + 2.5;
            }
            if (srv.exclusions) {
              const txt = `Exclusions: ${srv.exclusions}`;
              const lh = measure(txt, 'bold', 6.9, detailW, 1.35);
              lines.push({ text: srv.exclusions, lead: 'Exclusions:', h: lh });
              detailH += lh + 2.5;
            }
            if (srv.specialConditions) {
              const txt = `Conditions: ${srv.specialConditions}`;
              const lh = measure(txt, 'bold', 6.9, detailW, 1.35);
              lines.push({ text: srv.specialConditions, lead: 'Conditions:', h: lh });
              detailH += lh + 2.5;
            }

            const rowH = Math.max(26, detailH + 10);
            if (y + rowH > BOTTOM_LIMIT) {
              doc.addPage();
              y = drawRunningHeader(doc, fonts, 'Master Event Management & Service Agreement', [
                ['Contract', data.contractRef],
                ['Quote', data.quoteRef]
              ]);
              drawScheduleATableHeader(true);
            }

            const rowBg = idx % 2 === 1 ? PALETTE.surfaceAlt : PALETTE.white;
            doc.rect(MARGIN_X, y, CONTENT_W, rowH).fill(rowBg);
            doc.moveTo(MARGIN_X, y + rowH).lineTo(MARGIN_X + CONTENT_W, y + rowH).lineWidth(0.6).strokeColor(PALETTE.borderLight).stroke();
            doc.moveTo(MARGIN_X, y).lineTo(MARGIN_X, y + rowH).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
            doc.moveTo(MARGIN_X + CONTENT_W, y).lineTo(MARGIN_X + CONTENT_W, y + rowH).lineWidth(0.75).strokeColor(PALETTE.border).stroke();

            let xCol = MARGIN_X;
            // Index #
            doc.font(fonts.bold).fontSize(7.6).fillColor(PALETTE.navy)
              .text(String(srv.index), xCol + 4, y + 6, { width: colWidths[0] - 8, align: 'center' });
            xCol += colWidths[0];

            // Service Details
            let dy = y + 5.5;
            doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.navy)
              .text(srv.title, xCol + 6, dy, { width: detailW, lineGap: 1.3 });
            dy += titleH + 3;

            lines.forEach((ln) => {
              if (ln.lead) {
                doc.font(fonts.bold).fontSize(6.9).fillColor(PALETTE.navy)
                  .text(`${ln.lead} `, xCol + 6, dy, { continued: true, width: detailW, lineGap: 1.35 });
                doc.font(fonts.regular).fontSize(6.9).fillColor(PALETTE.slateLight)
                  .text(ln.text, { width: detailW, lineGap: 1.35 });
              } else {
                doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate)
                  .text(ln.text, xCol + 6, dy, { width: detailW, lineGap: 1.35 });
              }
              dy = Math.max(dy + ln.h + 2.5, doc.y + 2);
            });
            xCol += colWidths[1];

            // Category, Qty, Unit, Line Total
            doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate)
              .text(srv.category, xCol + 5, y + 6, { width: colWidths[2] - 10 });
            xCol += colWidths[2];

            doc.font(fonts.regular).fontSize(7.2).fillColor(PALETTE.slate)
              .text(String(srv.quantity), xCol + 4, y + 6, { width: colWidths[3] - 8, align: 'center' });
            xCol += colWidths[3];

            doc.font(fonts.regular).fontSize(7.2).fillColor(PALETTE.slate)
              .text(formatNumberETB(srv.unitPrice), xCol + 4, y + 6, { width: colWidths[4] - 8, align: 'right' });
            xCol += colWidths[4];

            doc.font(fonts.bold).fontSize(7.3).fillColor(PALETTE.navy)
              .text(formatNumberETB(srv.lineTotal), xCol + 4, y + 6, { width: colWidths[5] - 10, align: 'right' });

            y += rowH;
          });
        }
        // Bottom border of Schedule A
        doc.moveTo(MARGIN_X, y).lineTo(MARGIN_X + CONTENT_W, y).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        y += 10;

        // Helper for pagination continuation on remaining Page 2 blocks
        const ensurePage2Space = (neededH) => {
          if (y + neededH > BOTTOM_LIMIT) {
            doc.addPage();
            y = drawRunningHeader(doc, fonts, 'Master Event Management & Service Agreement', [
              ['Contract', data.contractRef],
              ['Quote', data.quoteRef]
            ]);
          }
        };

        // 2B. Overall Inclusions & General Exclusions Summary Cards
        const sumCardGap = 10;
        const sumCardW = (CONTENT_W - sumCardGap) / 2;
        const incH = measure(data.overallInclusions, 'regular', 7.1, sumCardW - 18, 1.4) + 28;
        const excH = measure(data.generalExclusions, 'regular', 7.1, sumCardW - 18, 1.4) + 28;
        const sumCardsH = Math.max(54, incH, excH);
        ensurePage2Space(sumCardsH + 10);

        [
          ['Overall Inclusions Summary', data.overallInclusions, true, MARGIN_X],
          ['General Exclusions Summary', data.generalExclusions, false, MARGIN_X + sumCardW + sumCardGap]
        ].forEach(([head, copy, isInc, cx]) => {
          doc.roundedRect(cx, y, sumCardW, sumCardsH, 3).fillAndStroke(PALETTE.surface, PALETTE.border);
          if (isInc) drawCheckBadge(doc, cx + 15, y + 13, 6, PALETTE.teal);
          else drawCrossBadge(doc, cx + 15, y + 13, 6, PALETTE.navy);
          doc.font(fonts.bold).fontSize(7.3).fillColor(PALETTE.navy).text(head, cx + 25, y + 9.5, { width: sumCardW - 33 });
          doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate).text(copy, cx + 10, y + 23, { width: sumCardW - 20, lineGap: 1.4 });
        });
        y += sumCardsH + 10;

        // 2C. Client Requirements & Special Conditions
        const reqInnerW = (CONTENT_W - 28) / 2;
        const crH = measure(data.clientRequirements, 'regular', 7.1, reqInnerW, 1.4);
        const scH = measure(data.specialConditions, 'regular', 7.1, reqInnerW, 1.4);
        const reqBoxH = 20 + 18 + Math.max(24, crH, scH) + 10;
        ensurePage2Space(reqBoxH + 10);

        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, reqBoxH, 20, 'Client Requirements & Special Conditions', 'Captured at Booking & Quotation Approval', fonts);
        doc.font(fonts.bold).fontSize(6.7).fillColor(PALETTE.navy).text('CLIENT-SPECIFIED REQUIREMENTS', MARGIN_X + 10, y + 26, { width: reqInnerW });
        doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate).text(data.clientRequirements, MARGIN_X + 10, y + 37, { width: reqInnerW, lineGap: 1.4 });
        const reqRightX = MARGIN_X + 18 + reqInnerW;
        doc.font(fonts.bold).fontSize(6.7).fillColor(PALETTE.navy).text('QUOTATION SPECIAL CONDITIONS', reqRightX, y + 26, { width: reqInnerW });
        doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate).text(data.specialConditions, reqRightX, y + 37, { width: reqInnerW, lineGap: 1.4 });
        y += reqBoxH + 10;

        // 2D. Section 5: Financial Summary & Payment Schedule (ETB)
        const finBoxH = 20 + 104;
        ensurePage2Space(finBoxH + 8);
        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, finBoxH, 20, '5. Financial Summary & Payment Schedule (ETB)', 'Currency: Ethiopian Birr (ETB)', fonts);

        const finLeftW = CONTENT_W * 0.52;
        const finRightW = CONTENT_W - finLeftW;
        const finBodyY = y + 20;
        doc.rect(MARGIN_X + finLeftW, finBodyY, finRightW - 0.5, finBoxH - 20.5).fill(PALETTE.surface);
        doc.moveTo(MARGIN_X + finLeftW, finBodyY).lineTo(MARGIN_X + finLeftW, y + finBoxH).lineWidth(0.75).strokeColor(PALETTE.border).stroke();

        // Left: Financial Reconciliation
        let fy = finBodyY + 11;
        const finLines = [
          ['Services Subtotal (Schedule A):', formatETB(data.financials.subtotal), PALETTE.navy, false],
          ['Approved Discount / Adjustment:', `- ${formatETB(data.financials.discount)}`, PALETTE.teal, true],
          ['Applicable Taxes (VAT / Withholding):', formatETB(data.financials.taxAndFees), PALETTE.navy, false]
        ];
        finLines.forEach(([lbl, val, valCol, isTeal]) => {
          doc.font(fonts.bold).fontSize(7.2).fillColor(isTeal ? PALETTE.teal : PALETTE.navy)
            .text(lbl, MARGIN_X + 11, fy, { width: finLeftW - 108 });
          doc.font(fonts.regular).fontSize(7.3).fillColor(valCol)
            .text(val, MARGIN_X + finLeftW - 96, fy, { width: 85, align: 'right', lineBreak: false });
          fy += 17;
        });
        doc.moveTo(MARGIN_X + 11, fy + 1).lineTo(MARGIN_X + finLeftW - 11, fy + 1).lineWidth(1.1).strokeColor(PALETTE.navy).stroke();
        fy += 8;
        doc.font(fonts.bold).fontSize(8.4).fillColor(PALETTE.navy)
          .text('Total Contract Amount:', MARGIN_X + 11, fy, { width: finLeftW - 115 });
        doc.font(fonts.bold).fontSize(8.8).fillColor(PALETTE.navy)
          .text(formatETB(data.financials.total), MARGIN_X + finLeftW - 110, fy, { width: 99, align: 'right', lineBreak: false });

        // Right: 50% / 50% Standard Payment Split Cards
        const frX = MARGIN_X + finLeftW + 10;
        const frCardW = finRightW - 20;
        doc.font(fonts.bold).fontSize(7).fillColor(PALETTE.navy)
          .text('50% / 50% STANDARD PAYMENT SPLIT', frX, finBodyY + 8, { width: frCardW });

        [
          ['Initial 50% Payment', `Due: ${data.financials.initialPaymentDueDate}`, formatETB(data.financials.initialPayment), PALETTE.teal, finBodyY + 22],
          ['Final 50% Balance', `Due: ${data.financials.finalBalanceDueDate}`, formatETB(data.financials.finalBalance), PALETTE.navy, finBodyY + 60]
        ].forEach(([title, sub, amt, stripeCol, cyCard]) => {
          doc.roundedRect(frX, cyCard, frCardW, 33, 2.5).fillAndStroke(PALETTE.white, PALETTE.border);
          doc.rect(frX, cyCard, 2.6, 33).fill(stripeCol);
          doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.navy).text(title, frX + 8, cyCard + 5, { width: frCardW - 88 });
          doc.font(fonts.regular).fontSize(6.2).fillColor(PALETTE.muted).text(sub, frX + 8, cyCard + 15.5, { width: frCardW - 88, ellipsis: true, lineBreak: false });
          doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.navy).text(amt, frX + frCardW - 82, cyCard + 10.5, { width: 74, align: 'right', lineBreak: false });
        });
        y += finBoxH + 10;

        // Optional Formal Amendments Section if present (keeps Page 2 clean & Page 3 intact)
        if (data.amendments.length > 0) {
          ensurePage2Space(52);
          doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.teal)
            .text('FORMAL BILATERAL AMENDMENTS LOG', MARGIN_X, y, { width: CONTENT_W });
          y += 12;
          data.amendments.forEach((am, idx) => {
            const desc = `Amendment #${am.amendmentNumber || idx + 1} (${am.status}): ${am.description} · Adjustment: ${formatETB(am.costAdjustment)} · New Total: ${formatETB(am.newTotal)}`;
            const ah = measure(desc, 'regular', 7.1, CONTENT_W - 18, 1.4) + 10;
            ensurePage2Space(ah + 6);
            doc.roundedRect(MARGIN_X, y, CONTENT_W, ah, 3).fillAndStroke(PALETTE.surface, PALETTE.border);
            doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate).text(desc, MARGIN_X + 9, y + 5, { width: CONTENT_W - 18, lineGap: 1.4 });
            y += ah + 6;
          });
        }

        // ====================================================================
        // PAGE 3 — RESPONSIBILITIES & COMMERCIAL TERMS (Exact Stitch Page 3)
        // ====================================================================
        doc.addPage();
        pageBookmarks.page3 = doc.bufferedPageRange().count;
        y = drawRunningHeader(doc, fonts, 'Master Event Management & Service Agreement', [
          ['Contract', data.contractRef],
          ['Issue Date', data.issueDate]
        ]);

        // 3A. Sections 6 & 7: Party Responsibilities (2-Column Bullet Card)
        const respInnerW = colHalfW - 28;
        const measureBullets = (list) =>
          list.reduce((sum, item) => sum + measure(`${item.lead} ${item.body}`, 'bold', 7.1, respInnerW, 1.4) + 4.5, 0);
        const respBodyH = Math.max(measureBullets(data.azraResponsibilities), measureBullets(data.customerResponsibilities)) + 16;
        const respBoxH = 20 + 16 + respBodyH;

        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, respBoxH, 20, '6 & 7. Party Responsibilities', 'Mutual Obligations for Successful Delivery', fonts);
        doc.rect(MARGIN_X + 0.5, y + 20, CONTENT_W - 1, 16).fill(PALETTE.surface);
        doc.moveTo(MARGIN_X, y + 36).lineTo(MARGIN_X + CONTENT_W, y + 36).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        doc.moveTo(MARGIN_X + colHalfW, y + 20).lineTo(MARGIN_X + colHalfW, y + respBoxH).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        doc.font(fonts.bold).fontSize(6.9).fillColor(PALETTE.navy).text('6. AZRA RESPONSIBILITIES (SERVICE PROVIDER)', MARGIN_X + 9, y + 24.5, { width: colHalfW - 18 });
        doc.text('7. CUSTOMER RESPONSIBILITIES (COUNTERPARTY)', MARGIN_X + colHalfW + 9, y + 24.5, { width: colHalfW - 18 });

        const renderBulletList = (startX, startY, list) => {
          let by = startY;
          list.forEach((item) => {
            doc.font(fonts.bold).fontSize(8).fillColor(PALETTE.teal).text('•', startX, by - 0.5, { lineBreak: false });
            doc.font(fonts.bold).fontSize(7.1).fillColor(PALETTE.navy)
              .text(`${item.lead} `, startX + 9, by, { continued: true, width: respInnerW, lineGap: 1.4 });
            doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate)
              .text(item.body, { width: respInnerW, lineGap: 1.4 });
            by = Math.max(by + measure(`${item.lead} ${item.body}`, 'bold', 7.1, respInnerW, 1.4) + 4, doc.y + 3.5);
          });
        };
        renderBulletList(MARGIN_X + 9, y + 43, data.azraResponsibilities);
        renderBulletList(MARGIN_X + colHalfW + 9, y + 43, data.customerResponsibilities);
        y += respBoxH + 9;

        // 3B. Sections 8 to 13 (2-Column Card Grid with Teal Number Pills)
        const cardGap = 8;
        const gridCardW = (CONTENT_W - cardGap) / 2;
        const gridInnerW = gridCardW - 18;
        for (let i = 0; i < data.commercialTermCards.length; i += 2) {
          const leftCard = data.commercialTermCards[i];
          const rightCard = data.commercialTermCards[i + 1];
          const lh = measure(leftCard.body, 'regular', 7.1, gridInnerW, 1.4) + 27;
          const rh = rightCard ? measure(rightCard.body, 'regular', 7.1, gridInnerW, 1.4) + 27 : 0;
          const rowCardH = Math.max(lh, rh);

          [
            [leftCard, MARGIN_X],
            rightCard ? [rightCard, MARGIN_X + gridCardW + cardGap] : null
          ]
            .filter(Boolean)
            .forEach(([card, cx]) => {
              doc.roundedRect(cx, y, gridCardW, rowCardH, 3).fillAndStroke(card.light ? PALETTE.surface : PALETTE.white, PALETTE.border);
              const pillWNum = card.num.length > 1 ? 15 : 12;
              doc.roundedRect(cx + 9, y + 7, pillWNum, 11, 2).fill(PALETTE.teal);
              doc.font(fonts.bold).fontSize(6.5).fillColor(PALETTE.white)
                .text(card.num, cx + 9, y + 9, { width: pillWNum, align: 'center', lineBreak: false });
              doc.font(fonts.bold).fontSize(7.3).fillColor(PALETTE.navy)
                .text(card.title, cx + 14 + pillWNum, y + 8, { width: gridInnerW - pillWNum - 5 });
              doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate)
                .text(card.body, cx + 9, y + 22, { width: gridInnerW, lineGap: 1.4 });
            });
          y += rowCardH + 8;
        }

        // 3C. Section 14: Privacy, Data Protection & Confidentiality
        const privBodyH = measure(data.privacyClause.body, 'regular', 7.1, CONTENT_W - 18, 1.4) + 12;
        const privBoxH = 20 + privBodyH;
        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, privBoxH, 20, data.privacyClause.title, data.privacyClause.tag, fonts);
        doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate)
          .text(data.privacyClause.body, MARGIN_X + 9, y + 26, { width: CONTENT_W - 18, lineGap: 1.4 });

        // ====================================================================
        // PAGE 4 — POLICIES & SPECIAL CONDITIONS (Exact Stitch Page 4)
        // ====================================================================
        doc.addPage();
        pageBookmarks.page4 = doc.bufferedPageRange().count;
        y = drawRunningHeader(doc, fonts, 'Master Event Management & Service Agreement', [
          ['Contract', data.contractRef],
          ['Event Category', data.event.category]
        ]);

        // 4A. Sections 15–18: Standard Legal Policies (2x2 Grid, Dark Navy Number Pills)
        for (let i = 0; i < data.policyCards.length; i += 2) {
          const leftCard = data.policyCards[i];
          const rightCard = data.policyCards[i + 1];
          const lh = measure(leftCard.body, 'regular', 7.05, gridInnerW, 1.4) + 27;
          const rh = rightCard ? measure(rightCard.body, 'regular', 7.05, gridInnerW, 1.4) + 27 : 0;
          const rowCardH = Math.max(lh, rh);

          [
            [leftCard, MARGIN_X],
            rightCard ? [rightCard, MARGIN_X + gridCardW + cardGap] : null
          ]
            .filter(Boolean)
            .forEach(([card, cx]) => {
              doc.roundedRect(cx, y, gridCardW, rowCardH, 3).fillAndStroke(card.light ? PALETTE.surface : PALETTE.white, PALETTE.border);
              doc.roundedRect(cx + 9, y + 7, 15, 11, 2).fill(PALETTE.navy);
              doc.font(fonts.bold).fontSize(6.5).fillColor(PALETTE.white)
                .text(card.num, cx + 9, y + 9, { width: 15, align: 'center', lineBreak: false });
              doc.font(fonts.bold).fontSize(7.3).fillColor(PALETTE.navy)
                .text(card.title, cx + 29, y + 8, { width: gridInnerW - 20 });
              doc.font(fonts.regular).fontSize(7.05).fillColor(PALETTE.slate)
                .text(card.body, cx + 9, y + 22, { width: gridInnerW, lineGap: 1.4 });
            });
          y += rowCardH + 9;
        }

        // 4B. Section 19: Event-Specific Policies & Approved Exceptions
        const condInnerW = CONTENT_W - 38;
        const blocksToDraw = [];

        if (!data.event.isFuneralSupport) {
          const stdCopy = hasEmbeddedCompanyAssets
            ? `Normal event categories require a minimum notice of seven (7) calendar days prior to the scheduled event date (${data.event.date}). The Customer must physically sign this Agreement in handwritten ink on or before the signing deadline, automatically calculated as Event Date minus 7 calendar days: ${data.signingDeadlineDisplay}. The AZRA authorized signature and stamp are embedded in this issued copy.`
            : `Normal event categories require a minimum notice of seven (7) calendar days prior to the scheduled event date (${data.event.date}). The binding contract signing deadline is automatically calculated as Event Date minus 7 calendar days: ${data.signingDeadlineDisplay}. Both AZRA and the Customer must physically sign this Agreement in handwritten ink on or before the deadline.`;
          blocksToDraw.push({
            theme: 'navy',
            badge: 'STANDARD 7-DAY POLICY',
            title: '19.1 Standard 7-Day Booking & Physical Signing Policy',
            body: stdCopy,
            metaGrid: null
          });
        } else {
          const funCopy = hasEmbeddedCompanyAssets
            ? 'Due to the urgent nature of Funeral Support bookings, management has granted an approved exception to the standard 7-day minimum booking and signing deadline. The Customer must complete physical handwritten signing and manual verification before service delivery; the AZRA authorized signature and stamp are embedded.'
            : 'Due to the urgent nature of Funeral Support bookings, management has granted an approved exception to the standard 7-day minimum booking and signing deadline. Service delivery may proceed only after both parties complete physical handwritten signatures and manual verification is logged.';
          blocksToDraw.push({
            theme: 'teal',
            badge: 'FUNERAL SUPPORT EXCEPTION',
            title: '19.2 Funeral Support Urgent Booking Exception & Manual Verification',
            body: funCopy,
            metaGrid: [
              ['Urgent Notice Status:', data.exceptions.urgentNoticeLabel],
              ['Approving Officer:', data.exceptions.approvingOfficer],
              ['Approved Signing Arrangement:', data.exceptions.signingArrangement],
              ['Manual Verification Gate:', data.exceptions.verificationRequired]
            ]
          });
        }

        if (data.exceptions.hasManagementExceptions) {
          blocksToDraw.push({
            theme: 'navy',
            badge: 'MANAGEMENT EXCEPTION',
            title: '19.3 Approved Management Exceptions & Custom Terms',
            body: `${data.exceptions.notes} — Any deviation from standard payment cutoffs, notice periods, or operational terms is valid only when documented here and endorsed by an authorized AZRA officer on Page 5.`,
            metaGrid: null
          });
        }

        const measuredBlocks = blocksToDraw.map((blk) => {
          const bodyH = measure(blk.body, 'regular', 7.1, condInnerW, 1.45);
          let metaH = 0;
          let row1H = 0;
          if (blk.metaGrid) {
            const mColW = (condInnerW - 12) / 2;
            row1H = Math.max(
              measure(`${blk.metaGrid[0][0]} ${blk.metaGrid[0][1]}`, 'regular', 6.8, mColW, 1.3),
              measure(`${blk.metaGrid[1][0]} ${blk.metaGrid[1][1]}`, 'regular', 6.8, mColW, 1.3)
            );
            const row2H = Math.max(
              measure(`${blk.metaGrid[2][0]} ${blk.metaGrid[2][1]}`, 'regular', 6.8, mColW, 1.3),
              measure(`${blk.metaGrid[3][0]} ${blk.metaGrid[3][1]}`, 'regular', 6.8, mColW, 1.3)
            );
            metaH = 10 + row1H + 5 + row2H + 4;
          }
          return { ...blk, row1H, blockH: 26 + bodyH + metaH + 9 };
        });

        const sec19H = 20 + 18 + measuredBlocks.reduce((s, b) => s + b.blockH + 8, 0);
        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, sec19H, 20, '19. Event-Specific Policies & Approved Exceptions', 'Conditional Rendering by Event Category', fonts);

        let by19 = y + 29;
        measuredBlocks.forEach((blk) => {
          const bx = MARGIN_X + 10;
          const bw = CONTENT_W - 20;
          const isTeal = blk.theme === 'teal';
          const bgCol = isTeal ? PALETTE.tealMintBg : PALETTE.surface;
          const stripeCol = isTeal ? PALETTE.teal : PALETTE.navy;

          doc.roundedRect(bx, by19, bw, blk.blockH, 3).fillAndStroke(bgCol, PALETTE.border);
          doc.rect(bx, by19, 3.2, blk.blockH).fill(stripeCol);

          const badgeWBlk = 118;
          doc.roundedRect(bx + bw - badgeWBlk - 8, by19 + 6, badgeWBlk, 11.5, 2).fill(stripeCol);
          doc.font(fonts.bold).fontSize(5.8).fillColor(PALETTE.white)
            .text(blk.badge, bx + bw - badgeWBlk - 8, by19 + 8.5, { width: badgeWBlk, align: 'center', lineBreak: false });

          doc.font(fonts.bold).fontSize(7.4).fillColor(PALETTE.navy)
            .text(blk.title, bx + 10, by19 + 7, { width: bw - badgeWBlk - 24 });
          const bodyY = by19 + 21;
          const bodyH = measure(blk.body, 'regular', 7.1, condInnerW, 1.45);
          doc.font(fonts.regular).fontSize(7.1).fillColor(PALETTE.slate)
            .text(blk.body, bx + 10, bodyY, { width: condInnerW, lineGap: 1.45 });

          if (blk.metaGrid) {
            const mgY = bodyY + bodyH + 6;
            doc.moveTo(bx + 10, mgY).lineTo(bx + bw - 10, mgY).lineWidth(0.7).strokeColor(PALETTE.border).stroke();
            const mColW = (condInnerW - 12) / 2;
            const r1Y = mgY + 5;
            const r2Y = r1Y + blk.row1H + 5;
            const pairPositions = [
              [bx + 10, r1Y, blk.metaGrid[0]],
              [bx + 22 + mColW, r1Y, blk.metaGrid[1]],
              [bx + 10, r2Y, blk.metaGrid[2]],
              [bx + 22 + mColW, r2Y, blk.metaGrid[3]]
            ];
            pairPositions.forEach(([px, py, [mlbl, mval]]) => {
              doc.font(fonts.bold).fontSize(6.8).fillColor(PALETTE.navy).text(`${mlbl} `, px, py, { continued: true, width: mColW });
              doc.font(fonts.regular).fontSize(6.8).fillColor(PALETTE.slate).text(mval, { width: mColW });
            });
          }

          by19 += blk.blockH + 8;
        });

        // ====================================================================
        // PAGE 5 — PHYSICAL CONTRACT EXECUTION (Exact Stitch Page 5)
        // ====================================================================
        doc.addPage();
        pageBookmarks.page5 = doc.bufferedPageRange().count;
        y = drawRunningHeader(doc, fonts, 'Master Event Management & Service Agreement', [
          ['Contract', data.contractRef],
          ['Signing Deadline', data.signingDeadlineDisplay]
        ]);

        // 5A. Section 20: Physical Handwritten Signing Instructions (4 Step Cards)
        const instH = 20 + 58;
        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, instH, 20, '20. Physical Handwritten Signing Instructions', 'Required for Contract Validity', fonts);
        doc.rect(MARGIN_X + 0.5, y + 20, CONTENT_W - 1, 57.5).fill(PALETTE.surface);
        const stepGap = 7.5;
        const stepW = (CONTENT_W - 18 - stepGap * 3) / 4;
        const stepsCopy = [
          ['STEP 1 · PRINT', 'Print all pages of this Agreement cleanly on A4 portrait paper.'],
          ['STEP 2 · VERIFY ID', 'Verify Customer Government / Kebele ID / Business TIN against Party B details.'],
          [
            'STEP 3 · WET INK',
            hasEmbeddedCompanyAssets
              ? 'The Customer signs in blue or black handwritten ink below and initials Schedule A. AZRA assets are embedded.'
              : 'Both parties sign in blue or black handwritten ink below and initial Schedule A.'
          ],
          [
            hasEmbeddedCompanyAssets ? 'STEP 4 · UPLOAD & LOG' : 'STEP 4 · STAMP & LOG',
            hasEmbeddedCompanyAssets
              ? 'Upload the completed physical contract scan for verification; retain the signed original.'
              : 'Affix official AZRA company stamp and scan signed copy for verification.'
          ]
        ];
        stepsCopy.forEach(([sTitle, sBody], idx) => {
          const sx = MARGIN_X + 9 + idx * (stepW + stepGap);
          const sy = y + 27;
          doc.roundedRect(sx, sy, stepW, 44, 3).fillAndStroke(PALETTE.white, PALETTE.border);
          doc.font(fonts.bold).fontSize(6.6).fillColor(PALETTE.teal).text(sTitle, sx + 7, sy + 5.5, { width: stepW - 14 });
          doc.font(fonts.regular).fontSize(6.5).fillColor(PALETTE.slate).text(sBody, sx + 7, sy + 16, { width: stepW - 14, lineGap: 1.3 });
        });
        y += instH + 10;

        // 5B. Section 21: Authorized Signatures (2 Side-by-Side Cards with Wet-Ink Box + 4 Lines)
        const sigGap = 11;
        const sigCardW = (CONTENT_W - sigGap) / 2;
        const sigCardH = 262;

        const drawSignatureCard = (cx, headerTitle, subtitleLead, subtitleVal, inkCaption, isVerifiedSigned, badgeCopy, fields, signatureImageBuffer, stampImageBuffer = null) => {
          drawRoundedSectionFrame(doc, cx, y, sigCardW, sigCardH, 20, headerTitle, null, fonts);
          doc.font(fonts.regular).fontSize(6.8).fillColor(PALETTE.slate)
            .text(`${subtitleLead} `, cx + 9, y + 27, { continued: true, width: sigCardW - 18 });
          doc.font(fonts.bold).fontSize(6.8).fillColor(PALETTE.navy).text(subtitleVal, { width: sigCardW - 18 });

          // Keep the full signature artwork, including its printed name and title, legible.
          const inkY = y + 40;
          const inkH = 118;
          doc.save();
          doc.roundedRect(cx + 9, inkY, sigCardW - 18, inkH, 3).fill(PALETTE.surfaceAlt);
          doc.roundedRect(cx + 9, inkY, sigCardW - 18, inkH, 3).dash(3, { space: 2.5 }).lineWidth(1).strokeColor(PALETTE.lineRule).stroke();
          doc.restore();

          // Render authorized signature image inside the ink box (AZRA side only)
          if (signatureImageBuffer && Buffer.isBuffer(signatureImageBuffer) && signatureImageBuffer.length > 100) {
            doc.save();
            const hasPairedStamp = stampImageBuffer && Buffer.isBuffer(stampImageBuffer) && stampImageBuffer.length > 100;
            doc.image(signatureImageBuffer, hasPairedStamp ? cx + 11 : cx + 18, inkY + 3, {
              fit: [hasPairedStamp ? sigCardW - 110 : sigCardW - 36, inkH - 18],
              align: 'center',
              valign: 'center'
            });
            if (hasPairedStamp) {
              const stampX = cx + sigCardW - 86;
              doc.image(stampImageBuffer, stampX, inkY + 14, {
                fit: [74, 74],
                align: 'center',
                valign: 'center'
              });
              doc.font(fonts.bold).fontSize(5.2).fillColor(PALETTE.navy)
                .text('OFFICIAL AZRA STAMP', stampX - 4, inkY + 91, { width: 82, align: 'center', lineBreak: false });
            }
            doc.restore();
          } else if (isVerifiedSigned) {
            doc.roundedRect(cx + 18, inkY + 15, sigCardW - 36, 22, 3).fillAndStroke(PALETTE.tealTint, PALETTE.tealBorder);
            doc.font(fonts.bold).fontSize(6.9).fillColor(PALETTE.teal)
              .text(badgeCopy, cx + 18, inkY + 22.5, { width: sigCardW - 36, align: 'center', lineBreak: false });
          }

          doc.font(fonts.regular).fontSize(6.1).fillColor(PALETTE.muted)
            .text(inkCaption.toUpperCase(), cx + 15, inkY + inkH - 12, { width: sigCardW - 100, lineBreak: false });
          doc.font(fonts.regular).fontSize(6.1).fillColor(PALETTE.muted)
            .text(signatureImageBuffer ? 'EMBEDDED' : 'SIGN ABOVE', cx + sigCardW - 76, inkY + inkH - 12, {
              width: 60,
              align: 'right',
              lineBreak: false
            });

          // 4 underlined signature fields
          let fyLine = inkY + inkH + 11;
          fields.forEach(([fLbl, fVal]) => {
            doc.font(fonts.bold).fontSize(6.8).fillColor(PALETTE.navy)
              .text(fLbl, cx + 9, fyLine, { width: 80, lineBreak: false });
            const lineX = cx + 88;
            const lineEndX = cx + sigCardW - 9;
            if (fVal) {
              doc.font(fonts.regular).fontSize(6.5).fillColor(PALETTE.slate)
                .text(fVal, lineX, fyLine + 0.3, { width: lineEndX - lineX, height: 10, ellipsis: true, lineBreak: false });
            }
            doc.moveTo(lineX, fyLine + 10.5).lineTo(lineEndX, fyLine + 10.5).lineWidth(0.75).strokeColor(PALETTE.lineRule).stroke();
            fyLine += 21.5;
          });
        };

        drawSignatureCard(
          MARGIN_X,
          'For AZRA (Service Provider)',
          'Legal Entity:',
          data.company.legalEntityDisplay,
          isDevelopmentOrTest() && companySigningMode === 'DEVELOPMENT'
            ? 'Development test only'
            : 'Authorized Company Signature',
          data.execution.isCompSigned || Boolean(companySignatureImageBuffer),
          'AZRA AUTHORIZED SIGNATURE APPLIED',
          [
            ['Full Name:', autoCompanySignerName || data.execution.azraSignatoryName],
            ['Official Designation:', autoCompanySignerTitle || data.execution.azraSignatoryTitle],
            ['Signature Date:', autoCompanySignedAt ? autoCompanySignedAt.toLocaleDateString('en-ET', { timeZone: 'Africa/Addis_Ababa', day: '2-digit', month: 'short', year: 'numeric' }) : data.execution.azraSignedDate],
            ['Signing Location:', data.execution.signingLocation]
          ],
          companySignatureImageBuffer,
          hasEmbeddedCompanyAssets ? companyStampImageBuffer : null
        );

        drawSignatureCard(
          MARGIN_X + sigCardW + sigGap,
          'For Customer (Contracting Counterparty)',
          'Counterparty:',
          data.customer.fullName,
          'Customer Handwritten Ink Signature',
          data.execution.isCustSigned,
          'CUSTOMER WET-INK SIGNATURE VERIFIED',
          [
            ['Full Name:', data.execution.customerSignatoryName],
            ['Designation / Capacity:', data.execution.customerDesignation],
            ['Signature Date:', data.execution.customerSignedDate],
            ['Signing Location:', data.execution.signingLocation]
          ],
          null, // Customer signature area is ALWAYS blank — physical wet-ink only
          null
        );
        y += sigCardH + 10;

        // 5C. Section 22: Witness Details Table (2 Blank Physical Rows)
        const witH = 20 + 17 + 58;
        drawRoundedSectionFrame(doc, MARGIN_X, y, CONTENT_W, witH, 20, '22. Witness Details (Where Applicable)', 'Optional / As Required by Law or Party Request', fonts);
        const wCols = [56, 138, 108, 154, 79.28];
        const wHeaders = ['WITNESS', 'FULL NAME', 'ID / PHONE NUMBER', 'HANDWRITTEN SIGNATURE', 'DATE'];
        doc.rect(MARGIN_X + 0.5, y + 20, CONTENT_W - 1, 17).fill(PALETTE.surface);
        doc.moveTo(MARGIN_X, y + 37).lineTo(MARGIN_X + CONTENT_W, y + 37).lineWidth(0.75).strokeColor(PALETTE.border).stroke();
        let wcx = MARGIN_X;
        wHeaders.forEach((wh, idx) => {
          doc.font(fonts.bold).fontSize(6.5).fillColor(PALETTE.navy).text(wh, wcx + 7, y + 25, { width: wCols[idx] - 14, lineBreak: false });
          wcx += wCols[idx];
        });

        ['Witness 1', 'Witness 2'].forEach((wLabel, rIdx) => {
          const wy = y + 37 + rIdx * 29;
          if (rIdx === 0) {
            doc.moveTo(MARGIN_X, wy + 29).lineTo(MARGIN_X + CONTENT_W, wy + 29).lineWidth(0.6).strokeColor(PALETTE.borderLight).stroke();
          }
          doc.font(fonts.bold).fontSize(6.9).fillColor(PALETTE.navy).text(wLabel, MARGIN_X + 7, wy + 13, { width: wCols[0] - 14 });
          let lineXStart = MARGIN_X + wCols[0];
          for (let c = 1; c < wCols.length; c++) {
            doc.moveTo(lineXStart + 7, wy + 22).lineTo(lineXStart + wCols[c] - 7, wy + 22).lineWidth(0.75).strokeColor(PALETTE.lineRule).stroke();
            lineXStart += wCols[c];
          }
        });
        y += witH + 10;

        // 5D. Section 23: Document Verification Summary; unsigned legacy PDFs retain a stamp placeholder.
        const stampW = hasEmbeddedCompanyAssets ? 0 : 172;
        const verifyX = hasEmbeddedCompanyAssets ? MARGIN_X : MARGIN_X + stampW + 10;
        const verifyW = hasEmbeddedCompanyAssets ? CONTENT_W : CONTENT_W - stampW - 10;
        const sec23H = 104;

        if (!hasEmbeddedCompanyAssets) {
          doc.save();
          doc.roundedRect(MARGIN_X, y, stampW, sec23H, 3).fill(PALETTE.surface);
          doc.roundedRect(MARGIN_X, y, stampW, sec23H, 3).dash(3, { space: 2.5 }).lineWidth(1.1).strokeColor(PALETTE.teal).stroke();
          doc.restore();
          doc.font(fonts.bold).fontSize(6.9).fillColor(PALETTE.navy)
            .text('OFFICIAL AZRA COMPANY STAMP', MARGIN_X + 8, y + 9, { width: stampW - 16, align: 'center' });
          doc.font(fonts.bold).fontSize(6.5).fillColor(PALETTE.teal)
            .text('[ Affix Ink Stamp Here ]', MARGIN_X + 8, y + 48, { width: stampW - 16, align: 'center' });
          doc.font(fonts.regular).fontSize(6.1).fillColor(PALETTE.muted)
            .text('Required for executed original & scanned verification', MARGIN_X + 8, y + sec23H - 22, {
              width: stampW - 16,
              align: 'center',
              lineGap: 1.2
            });
        }

        // Verification & Archival Summary Card
        doc.roundedRect(verifyX, y, verifyW, sec23H, 3).fillAndStroke(PALETTE.white, PALETTE.border);
        doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.navy)
          .text('DOCUMENT VERIFICATION & ARCHIVAL SUMMARY', verifyX + 10, y + 8, { width: verifyW - 20 });
        doc.moveTo(verifyX + 10, y + 20).lineTo(verifyX + verifyW - 10, y + 20).lineWidth(0.6).strokeColor(PALETTE.borderLight).stroke();

        const vColW = (verifyW - 30) / 2;
        const vFields = [
          ['Contract Ref:', data.contractRef],
          ['Booking Ref:', data.bookingRef],
          ['Quotation Ref:', data.quoteRef],
          ['Total Contract:', formatETB(data.financials.total)],
          ['Event Date:', data.event.date],
          ['Verification Status:', data.execution.verificationStatusLabel]
        ];
        vFields.forEach(([vl, vv], idx) => {
          const vx = verifyX + 10 + (idx % 2) * (vColW + 10);
          const vy = y + 27 + Math.floor(idx / 2) * 16;
          doc.font(fonts.bold).fontSize(6.7).fillColor(PALETTE.navy).text(`${vl} `, vx, vy, { continued: true, width: vColW });
          doc.font(fonts.regular).fontSize(6.7).fillColor(PALETTE.slate).text(vv, { width: vColW, ellipsis: true, lineBreak: false });
        });
        if (hasEmbeddedCompanyAssets) {
          doc.font(fonts.regular).fontSize(6.1).fillColor(PALETTE.muted)
            .text('Official stamp embedded in this issued contract', verifyX + 10, y + sec23H - 16, { width: verifyW - 20 });
        }
        const confirmNoteY = y + sec23H - 21;

        // ====================================================================
        // IMMUTABLE SNAPSHOT, DYNAMIC TOC, PAGE 5 TOTAL & PER-PAGE QR STAMPS
        // ====================================================================
        const range = doc.bufferedPageRange();
        const totalPages = range.count;

        // Populate Page 1 TOC dynamic numbers & Page 5 confirmation page count now that totalPages is exact!
        doc.switchToPage(range.start);
        const prevTop0 = doc.page.margins.top;
        const prevBottom0 = doc.page.margins.bottom;
        doc.page.margins.top = 0;
        doc.page.margins.bottom = 0;
        const page2Span = pageBookmarks.page3 - pageBookmarks.page2 > 1
          ? `p. ${pageBookmarks.page2}–${pageBookmarks.page3 - 1}`
          : `p. ${pageBookmarks.page2}`;
        const tocEntries = [
          ['Page 1', 'Contract Overview, Parties & Schedule', `p. ${pageBookmarks.page1}`],
          ['Page 2', 'Agreed Services (Schedule A) & Financials', page2Span],
          ['Page 3', 'Responsibilities & Commercial Terms', `p. ${pageBookmarks.page3}`],
          ['Page 4', 'Policies, Exceptions & Governing Law', `p. ${pageBookmarks.page4}`],
          ['Page 5', 'Physical Contract Execution & Stamp', `p. ${pageBookmarks.page5}`]
        ];
        let tyToc = tocOriginY;
        tocEntries.forEach(([pLbl, pDesc, pNum]) => {
          doc.font(fonts.bold).fontSize(6.8).fillColor(PALETTE.navy).text(`${pLbl} `, tocX, tyToc, { continued: true, width: ovHalf - 28 });
          doc.font(fonts.regular).fontSize(6.8).fillColor(PALETTE.slate).text(`— ${pDesc}`, { width: ovHalf - 28 });
          doc.font(fonts.regular).fontSize(6.8).fillColor(PALETTE.slate).text(pNum, tocX + ovHalf - 28, tyToc, { width: 28, align: 'right', lineBreak: false });
          tyToc += 10.2;
        });
        doc.page.margins.top = prevTop0;
        doc.page.margins.bottom = prevBottom0;

        // Populate exact totalPages in Page 5 verification confirmation sentence
        doc.switchToPage(range.start + totalPages - 1);
        doc.page.margins.top = 0;
        doc.page.margins.bottom = 0;
        doc.font(fonts.regular).fontSize(6.3).fillColor(PALETTE.muted)
          .text(
            `By signing above, both parties confirm they have read, understood, and agreed to Pages 1 through ${totalPages} of this Agreement.`,
            verifyX + 10,
            confirmNoteY,
            { width: verifyW - 20, lineGap: 1.2 }
          );

        builtSnapshot = buildImmutableContractSnapshot({
          contract,
          company: data.company,
          contractReference: data.contractRef,
          clauses: data.snapshotClauses,
          cancellationTiers: data.cancelTiers,
          reschedulingTerms: data.reschedulingText,
          disputeResolution: data.disputeText,
          initialDeadlineLabel: data.signingDeadlineDisplay
        });

        const stampedPages = Array.from({ length: totalPages }, (_, offset) => {
          const pageNum = offset + 1;
          const qrInfo = buildPageQrPayload({
            contractId: contract.id || data.contractRef,
            contractReference: data.contractRef,
            contractVersion: Number(contract.version || 1),
            pageNumber: pageNum,
            totalPages,
            snapshotSha256: builtSnapshot.snapshotSha256
          });
          return {
            pageIndex: range.start + offset,
            pageNumber: pageNum,
            totalPages,
            verificationTokenHash: qrInfo.tokenHash,
            qrPayload: qrInfo.payload,
            qrMatrix: createQrMatrix(qrInfo.payloadJson)
          };
        });

        builtPageRecords = stampedPages.map((sp) => ({
          pageNumber: sp.pageNumber,
          totalPages: sp.totalPages,
          verificationTokenHash: sp.verificationTokenHash,
          qrPayload: sp.qrPayload
        }));

        stampedPages.forEach((sp) => {
          doc.switchToPage(sp.pageIndex);
          const prevBottom = doc.page.margins.bottom;
          const prevTop = doc.page.margins.top;
          doc.page.margins.bottom = 0;
          doc.page.margins.top = 0;

          drawStitchFooterAndQr(doc, fonts, sp, data);

          doc.page.margins.bottom = prevBottom;
          doc.page.margins.top = prevTop;
        });

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}

ContractPdfService.PALETTE = PALETTE;
ContractPdfService.resolveCompanyIdentity = resolveCompanyIdentity;
ContractPdfService.sanitizeBrandText = sanitizeBrandText;
ContractPdfService.buildMasterContractTemplateData = buildMasterContractTemplateData;

module.exports = ContractPdfService;

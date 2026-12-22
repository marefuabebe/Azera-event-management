const fs = require('fs');
const PDFDocument = require('pdfkit');
const BookingWorkflowService = require('./bookingWorkflowService');
const { formatEventCategory } = require('../utils/eventCategoryLabels');

// ============================================================================
// EXECUTIVE DESIGN PALETTE (Deep Navy, Soft Teal, White & Light Gray — Zero Red)
// ============================================================================
const PAGE_W = 595.28; // A4 width (pt)
const PAGE_H = 841.89; // A4 height (pt)
const MARGIN_X = 46;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 503.28 pt
const TOP_FIRST = 38;
const TOP_CONT = 56;
const FOOTER_Y = PAGE_H - 34;
const BOTTOM_LIMIT = PAGE_H - 54;

const PALETTE = {
  navy: '#122647',
  navyMid: '#1E3A63',
  teal: '#2A7B88',
  tealDark: '#195E6A',
  tealTint: '#EDF6F7',
  tealBorder: '#9ECFD6',
  ink: '#0F172A',
  slate: '#334155',
  muted: '#5A6B82',
  surface: '#F8FAFC',
  surfaceAlt: '#F1F5F9',
  border: '#CBD5E1',
  lineRule: '#94A3B8',
  white: '#FFFFFF'
};

const ARIAL_FONT_CANDIDATES = {
  regular: [
    'C:/Windows/Fonts/arial.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
  ],
  bold: [
    'C:/Windows/Fonts/arialbd.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
  ],
  italic: [
    'C:/Windows/Fonts/ariali.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Italic.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf'
  ],
  boldItalic: [
    'C:/Windows/Fonts/arialbi.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf'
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
  const regPath = firstExistingFile(ARIAL_FONT_CANDIDATES.regular);
  const boldPath = firstExistingFile(ARIAL_FONT_CANDIDATES.bold);
  const italicPath = firstExistingFile(ARIAL_FONT_CANDIDATES.italic);
  const boldItalicPath = firstExistingFile(ARIAL_FONT_CANDIDATES.boldItalic);

  if (regPath && boldPath && italicPath && boldItalicPath) {
    try {
      doc.registerFont('AzraRegular', regPath);
      doc.registerFont('AzraBold', boldPath);
      doc.registerFont('AzraItalic', italicPath);
      doc.registerFont('AzraBoldItalic', boldItalicPath);
      return {
        regular: 'AzraRegular',
        bold: 'AzraBold',
        italic: 'AzraItalic',
        boldItalic: 'AzraBoldItalic'
      };
    } catch {
      // Fallback cleanly to Helvetica built-ins
    }
  }

  return {
    regular: 'Helvetica',
    bold: 'Helvetica-Bold',
    italic: 'Helvetica-Oblique',
    boldItalic: 'Helvetica-BoldOblique'
  };
};

// ============================================================================
// FORMATTING & SCOPE DECODERS
// ============================================================================
const formatCategory = (cat) => {
  if (!cat) return 'Selected Service';
  const clean = String(cat).toUpperCase();
  const map = {
    PLANNING_COORDINATION: 'Planning & Coordination',
    PLANNING: 'Planning & Coordination',
    COORDINATION: 'Coordination',
    DECORATION: 'Decoration & Floral',
    CATERING: 'Catering & Banquet',
    PHOTOGRAPHY: 'Photography & Video',
    VIDEOGRAPHY: 'Videography',
    SOUND_LIGHTING: 'Sound & Lighting',
    AUDIO_VISUAL: 'Audio & Visual',
    ENTERTAINMENT: 'Entertainment & Hosting',
    VENUE: 'Venue & Hall',
    TRANSPORTATION: 'Transport & Logistics',
    LOGISTICS: 'Transport & Logistics',
    CLOTHING_RENTAL: 'Attire & Rentals',
    OTHER: 'Custom Service'
  };
  return (
    map[clean] ||
    clean
      .split('_')
      .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
      .join(' ')
  );
};

const formatEventType = (eventType) => {
  return formatEventCategory(eventType);
};

const formatStatusLabel = (quotation) => {
  if (!quotation) return 'Prepared';
  const expired =
    quotation.status === 'EXPIRED' ||
    (quotation.status === 'SENT' && quotation.expiresAt && new Date(quotation.expiresAt) < new Date());
  if (expired) return 'Expired';
  const labels = {
    DRAFT: 'Draft Preview',
    SENT: 'Awaiting Client Response',
    CHANGE_REQUESTED: 'Revision Requested',
    ACCEPTED: 'Accepted & Locked',
    REJECTED: 'Declined',
    SUPERSEDED: 'Archived (Superseded)',
    EXPIRED: 'Expired'
  };
  return labels[quotation.status] || String(quotation.status || 'Prepared');
};

const formatDateEAT = (val, fallback = '14 Calendar Days') => {
  if (!val) return fallback;
  const d = new Date(val);
  if (isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
};

const formatTimeEAT = (val) => {
  if (!val) return null;
  const d = new Date(val);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
};

const formatETB = (val, decimals = 2) =>
  `${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })} ETB`;

const decodeLineItemDeliveryNote = (rawNotes = '') => {
  const str = String(rawNotes || '').trim();
  if (!str) return { deliveryMethod: '', extraNotes: '' };
  const match = str.match(/^\[Delivery:\s*([^\]]+)\]\s*([\s\S]*)$/i);
  if (match) {
    return {
      deliveryMethod: match[1].trim(),
      extraNotes: (match[2] || '').trim()
    };
  }
  return { deliveryMethod: '', extraNotes: str };
};

const decodeLineItemScope = (rawDeliverables = '') => {
  const str = String(rawDeliverables || '').trim();
  if (!str) return { inclusions: '', deliverables: '' };
  const incMatch = str.match(/^Inclusions:\s*(.+?)(?:\nDeliverables:\s*([\s\S]*))?$/i);
  if (incMatch) {
    return {
      inclusions: (incMatch[1] || '').trim(),
      deliverables: (incMatch[2] || '').trim()
    };
  }
  return { inclusions: '', deliverables: str };
};

const buildServiceDeliveryExplanation = (item, coordinatorName) => {
  const decodedNote = decodeLineItemDeliveryNote(item.notes);
  const method = item.deliveryMethod || decodedNote.deliveryMethod;
  const isPkg = item.itemType === 'PACKAGE' || Boolean(item.packageId);

  if (item.description && method) {
    return `${item.description.trim()} (Delivery approach: ${method}).`;
  }
  if (item.description) {
    return item.description.trim();
  }
  if (method) {
    return isPkg
      ? `Delivered as a curated turnkey package via ${method}, coordinated by ${coordinatorName} with aligned schedules and quality supervision.`
      : `Delivered via ${method} under the supervision of ${coordinatorName}, following your approved event timeline.`;
  }
  return isPkg
    ? `Managed end-to-end as an integrated package by ${coordinatorName}, ensuring every included element works seamlessly together on your event day.`
    : `Scheduled, prepared, and overseen directly by ${coordinatorName} and AZRA's vetted production specialists on your event date.`;
};

// ============================================================================
// SERVICE PROPOSAL PDF GENERATOR
// ============================================================================
class QuotationPdfService {
  /**
   * Generates a bespoke, customer-friendly A4 Service Proposal PDF using PDFKit.
   */
  static async generateQuotationPdf(quotation) {
    return new Promise((resolve, reject) => {
      try {
        const booking = quotation.booking || {};
        const customer = booking.customer || {};
        const coord = booking.assignedCoordinator || quotation.createdBy || {};
        const coordName = coord.fullName || 'Your Assigned AZRA Coordinator';
        const coordEmail = coord.email && !/eventora|azera\.et/i.test(coord.email) ? coord.email : 'contact@azra.et';
        const coordPhone = coord.phone || '+251 911 234 567';
        const quoteRef = quotation.reference || `QT-${booking.reference || 'PROPOSAL'}-v${quotation.version || 1}`;
        const clientFullName = customer.fullName || 'Valued Guest';
        const clientFirstName = String(clientFullName).trim().split(/\s+/)[0] || 'Client';
        const items = Array.isArray(quotation.lineItems) ? quotation.lineItems : [];

        const doc = new PDFDocument({
          size: 'A4',
          margin: MARGIN_X,
          bufferPages: true,
          info: {
            Title: `AZRA Service Proposal - ${quoteRef}`,
            Author: 'AZRA — Events & Celebrations',
            Subject: `Personalized Event Service Proposal for ${booking.title || clientFullName}`,
            Keywords: 'AZRA, Service Proposal, Event Planning, Ethiopia, ETB'
          }
        });

        const fonts = configureFonts(doc);
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        let y = TOP_FIRST;

        const measure = (text, fontKey, fontSize, width, lineGap = 2) => {
          doc.font(fonts[fontKey]).fontSize(fontSize);
          return doc.heightOfString(String(text || ''), { width, lineGap });
        };

        const addContinuationPage = () => {
          doc.addPage({ size: 'A4', margin: MARGIN_X });
          y = TOP_CONT;
        };

        const ensureSpace = (neededHeight) => {
          if (y + neededHeight > BOTTOM_LIMIT) {
            addContinuationPage();
            return true;
          }
          return false;
        };

        const drawCardFrame = (x, cardY, w, h, headerH, headerBg, borderCol = PALETTE.border, fillBg = PALETTE.white) => {
          doc.roundedRect(x, cardY, w, h, 5).fill(fillBg);
          if (headerH > 0) {
            doc.save();
            doc.roundedRect(x, cardY, w, h, 5).clip();
            doc.rect(x, cardY, w, headerH).fill(headerBg);
            doc.restore();
          }
          doc.roundedRect(x, cardY, w, h, 5).lineWidth(0.8).strokeColor(borderCol).stroke();
        };

        const drawSectionHeading = (numLabel, title, subtitle = '', minFollowerHeight = 40) => {
          const subH = subtitle ? measure(subtitle, 'regular', 8.5, CONTENT_W - 12, 1.5) + 4 : 0;
          ensureSpace(26 + subH + minFollowerHeight);
          doc.rect(MARGIN_X, y + 1, 3.5, 14).fill(PALETTE.teal);
          doc.font(fonts.bold).fontSize(11).fillColor(PALETTE.navy)
            .text(`${numLabel}  ${title}`, MARGIN_X + 10, y, { width: CONTENT_W - 12 });
          y += 17;
          if (subtitle) {
            doc.font(fonts.regular).fontSize(8.5).fillColor(PALETTE.muted)
              .text(subtitle, MARGIN_X + 10, y, { width: CONTENT_W - 12, lineGap: 1.5 });
            y += subH;
          }
          doc.moveTo(MARGIN_X, y + 2).lineTo(MARGIN_X + CONTENT_W, y + 2)
            .lineWidth(0.8).strokeColor(PALETTE.border).stroke();
          y += 12;
        };

        // ====================================================================
        // PAGE 1: BRANDED COVER SHEET & PERSONALIZED WELCOME
        // ====================================================================
        // 1A. Top Deep Navy Brand Header Band
        const bandH = 82;
        doc.roundedRect(MARGIN_X, y, CONTENT_W, bandH, 6).fill(PALETTE.navy);
        doc.rect(MARGIN_X, y + bandH - 3, CONTENT_W, 3).fill(PALETTE.teal);

        // Monogram Badge
        doc.roundedRect(MARGIN_X + 16, y + 18, 34, 34, 6).fill(PALETTE.navyMid);
        doc.roundedRect(MARGIN_X + 18, y + 20, 30, 30, 5).lineWidth(1).strokeColor(PALETTE.teal).stroke();
        doc.font(fonts.bold).fontSize(17).fillColor(PALETTE.white)
          .text('A', MARGIN_X + 16, y + 26, { width: 34, align: 'center', lineBreak: false });

        doc.font(fonts.bold).fontSize(20).fillColor(PALETTE.white)
          .text('AZRA', MARGIN_X + 58, y + 17, { characterSpacing: 2, lineBreak: false });
        doc.font(fonts.bold).fontSize(7.5).fillColor('#9ECFD6')
          .text('EVENTS & CELEBRATIONS · ADDIS ABABA, ETHIOPIA', MARGIN_X + 58, y + 39, { width: 245, lineBreak: false });
        doc.font(fonts.regular).fontSize(7.8).fillColor('#CBD5E1')
          .text('Bole Airport Road, Azra Plaza · +251 911 234 567 · contact@azra.et', MARGIN_X + 58, y + 52, { width: 270, lineBreak: false });

        // Right-aligned Proposal Reference Badge
        doc.font(fonts.bold).fontSize(10.5).fillColor(PALETTE.white)
          .text('SERVICE PROPOSAL', MARGIN_X + CONTENT_W - 200, y + 18, { width: 184, align: 'right', lineBreak: false });
        doc.font(fonts.bold).fontSize(9).fillColor('#9ECFD6')
          .text(`${quoteRef}`, MARGIN_X + CONTENT_W - 200, y + 34, { width: 184, align: 'right', lineBreak: false });
        doc.font(fonts.regular).fontSize(8).fillColor('#E2E8F0')
          .text(`Version ${quotation.version || 1} · ${formatStatusLabel(quotation)}`, MARGIN_X + CONTENT_W - 200, y + 48, {
            width: 184,
            align: 'right',
            lineBreak: false
          });
        doc.font(fonts.regular).fontSize(7.8).fillColor('#CBD5E1')
          .text(`Valid Until: ${formatDateEAT(quotation.expiresAt)}`, MARGIN_X + CONTENT_W - 200, y + 60, {
            width: 184,
            align: 'right',
            lineBreak: false
          });

        y += bandH + 14;

        // 1B. Branded Cover Title Hero Card
        const eventTypeName = formatEventType(booking.eventType);
        const heroTitle = booking.title || `${eventTypeName} Event Proposal`;
        const heroSub = `${eventTypeName} Service Proposal · Booking Ref ${booking.reference || 'N/A'} · Issued ${formatDateEAT(quotation.issuedAt || quotation.createdAt)}`;
        const heroTitleH = measure(heroTitle, 'bold', 16, CONTENT_W - 36, 2);
        const heroSubH = measure(heroSub, 'regular', 8.8, CONTENT_W - 36, 1.5);
        const heroH = 22 + heroTitleH + 5 + heroSubH + 14;

        doc.roundedRect(MARGIN_X, y, CONTENT_W, heroH, 6).fillAndStroke(PALETTE.tealTint, PALETTE.tealBorder);
        doc.rect(MARGIN_X, y + 8, 4, heroH - 16).fill(PALETTE.teal);
        doc.font(fonts.bold).fontSize(7.5).fillColor(PALETTE.tealDark)
          .text(`PREPARED EXCLUSIVELY FOR ${String(clientFullName).toUpperCase()}`, MARGIN_X + 18, y + 11, { width: CONTENT_W - 36 });
        doc.font(fonts.bold).fontSize(16).fillColor(PALETTE.navy)
          .text(heroTitle, MARGIN_X + 18, y + 23, { width: CONTENT_W - 36, lineGap: 2 });
        doc.font(fonts.regular).fontSize(8.8).fillColor(PALETTE.slate)
          .text(heroSub, MARGIN_X + 18, y + 23 + heroTitleH + 5, { width: CONTENT_W - 36, lineGap: 1.5 });

        y += heroH + 14;

        // 1C. Side-by-Side Customer & Event Snapshot Cards
        const colGap = 14;
        const halfW = (CONTENT_W - colGap) / 2;
        const innerHalfW = halfW - 22;

        const startTimeStr = formatTimeEAT(booking.startTime);
        const endTimeStr = formatTimeEAT(booking.endTime);
        const timeRange = startTimeStr ? (endTimeStr ? `${startTimeStr} – ${endTimeStr}` : startTimeStr) : 'To Be Scheduled';
        const locationLine = [booking.locationName, booking.locationAddress, booking.city].filter(Boolean).join(', ') || 'Addis Ababa, Ethiopia';

        const custRows = [
          ['Client Name', clientFullName, true],
          ['Phone', customer.phone || 'On file', false],
          ['Email', customer.email || 'On file', false],
          ['Booking Reference', booking.reference || 'N/A', false]
        ];
        const eventRows = [
          ['Occasion & Category', `${eventTypeName}`, true],
          ['Date & Time (EAT)', `${formatDateEAT(booking.preferredDate, 'Pending')} · ${timeRange}`, false],
          ['Venue & City', locationLine, false],
          ['Expected Attendance', `${booking.guestCount || 'TBD'} Guests`, false]
        ];

        const measurePairHeight = (rows) =>
          rows.reduce((acc, [lbl, val, big]) => {
            const lh = measure(lbl, 'bold', 7.2, innerHalfW, 1);
            const vh = measure(val, big ? 'bold' : 'regular', big ? 9 : 8.4, innerHalfW, 1.5);
            return acc + lh + vh + 5;
          }, 0);

        const pairCardH = Math.max(measurePairHeight(custRows), measurePairHeight(eventRows)) + 32;

        drawCardFrame(MARGIN_X, y, halfW, pairCardH, 20, PALETTE.navy, PALETTE.border, PALETTE.surface);
        doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.white)
          .text('PREPARED FOR (CLIENT)', MARGIN_X + 11, y + 6, { width: innerHalfW });

        drawCardFrame(MARGIN_X + halfW + colGap, y, halfW, pairCardH, 20, PALETTE.navy, PALETTE.border, PALETTE.surface);
        doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.white)
          .text('YOUR EVENT DETAILS', MARGIN_X + halfW + colGap + 11, y + 6, { width: innerHalfW });

        const renderRows = (rows, rx) => {
          let ry = y + 26;
          rows.forEach(([lbl, val, big]) => {
            doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.tealDark)
              .text(lbl, rx, ry, { width: innerHalfW });
            const lh = measure(lbl, 'bold', 7.2, innerHalfW, 1);
            ry += lh + 1.5;
            doc.font(fonts[big ? 'bold' : 'regular']).fontSize(big ? 9 : 8.4).fillColor(PALETTE.ink)
              .text(val, rx, ry, { width: innerHalfW, lineGap: 1.5 });
            const vh = measure(val, big ? 'bold' : 'regular', big ? 9 : 8.4, innerHalfW, 1.5);
            ry += vh + 4;
          });
        };

        renderRows(custRows, MARGIN_X + 11);
        renderRows(eventRows, MARGIN_X + halfW + colGap + 11);

        y += pairCardH + 14;

        // 1D. Personalized Warm Welcome Letter
        const guestPhrase = booking.guestCount ? ` for approximately ${booking.guestCount} guests` : '';
        const datePhrase = booking.preferredDate ? ` on ${formatDateEAT(booking.preferredDate)}` : '';
        const welcomeParas = [
          `Dear ${clientFirstName},`,
          `Thank you for sharing your plans for "${heroTitle}" with AZRA. It is our pleasure to prepare this personalized Service Proposal for your ${eventTypeName.toLowerCase()}${datePhrase} at ${locationLine}${guestPhrase}.`,
          `Every detail below is tailored strictly around the ${items.length === 1 ? 'service' : `${items.length} selected services and packages`} you requested — setting out clear deliverables, what is included, key exclusions, and transparent ETB pricing so you can review everything with full clarity and confidence.`,
          `From schedule alignment to event-day coordination, our team is ready to support you at every step. Please review the proposal at your pace and respond directly through your AZRA portal.`
        ];

        const welcomeTextW = CONTENT_W - 28;
        const welcomeBodyH = welcomeParas.reduce(
          (sum, p) => sum + measure(p, 'regular', 8.8, welcomeTextW, 2.2) + 7,
          0
        );
        const welcomeSignH = 18;
        const welcomeBoxH = 22 + 8 + welcomeBodyH + welcomeSignH + 10;

        ensureSpace(welcomeBoxH + 10);
        drawCardFrame(MARGIN_X, y, CONTENT_W, welcomeBoxH, 20, PALETTE.teal, PALETTE.tealBorder, PALETTE.white);
        doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.white)
          .text('A WARM WELCOME FROM YOUR AZRA COORDINATION TEAM', MARGIN_X + 14, y + 6, { width: welcomeTextW });

        let wy = y + 28;
        welcomeParas.forEach((para, idx) => {
          const fk = idx === 0 ? 'bold' : 'regular';
          doc.font(fonts[fk]).fontSize(8.8).fillColor(idx === 0 ? PALETTE.navy : PALETTE.slate)
            .text(para, MARGIN_X + 14, wy, { width: welcomeTextW, lineGap: 2.2 });
          wy += measure(para, fk, 8.8, welcomeTextW, 2.2) + 7;
        });

        doc.font(fonts.italic).fontSize(8.6).fillColor(PALETTE.tealDark)
          .text(`Warm regards,  ${coordName} · Assigned AZRA Event Coordinator`, MARGIN_X + 14, wy, { width: welcomeTextW });

        y += welcomeBoxH + 14;

        // 1E. Dedicated Coordinator 2x2 Card (Zero Clipping)
        const cColGap = 16;
        const cColW = (CONTENT_W - 22 - cColGap) / 2;
        const coordGrid = [
          [
            ['Assigned Coordinator', coordName],
            ['Designation', 'Event Coordinator & Client Liaison']
          ],
          [
            ['Direct Phone', coordPhone],
            ['Contact Email', coordEmail]
          ]
        ];
        const cRowHeights = coordGrid.map((pair) => {
          const h0 = measure(pair[0][1], 'bold', 8.5, cColW, 1.5);
          const h1 = measure(pair[1][1], 'bold', 8.5, cColW, 1.5);
          return 10 + Math.max(12, h0, h1);
        });
        const coordCardH = 18 + 8 + cRowHeights[0] + 6 + cRowHeights[1] + 8;

        ensureSpace(coordCardH + 84);
        drawCardFrame(MARGIN_X, y, CONTENT_W, coordCardH, 18, PALETTE.navyMid, PALETTE.border, PALETTE.surface);
        doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.white)
          .text('YOUR DEDICATED AZRA CONTACT PERSON', MARGIN_X + 11, y + 5, { width: CONTENT_W - 22 });

        let cy = y + 26;
        coordGrid.forEach((pair, rIdx) => {
          pair.forEach(([lbl, val], cIdx) => {
            const cx = MARGIN_X + 11 + cIdx * (cColW + cColGap);
            doc.font(fonts.bold).fontSize(7.2).fillColor(PALETTE.tealDark).text(lbl, cx, cy, { width: cColW });
            doc.font(fonts.bold).fontSize(8.5).fillColor(PALETTE.ink).text(val, cx, cy + 9.5, { width: cColW, lineGap: 1.5 });
          });
          cy += cRowHeights[rIdx] + 6;
        });

        y += coordCardH + 12;

        // 1F. Cover At-A-Glance Investment Strip
        const stripH = 54;
        ensureSpace(stripH + 10);
        doc.roundedRect(MARGIN_X, y, CONTENT_W, stripH, 6).fill(PALETTE.navy);
        doc.rect(MARGIN_X, y, CONTENT_W, 3).fill(PALETTE.teal);
        const stripCols = [
          ['SELECTED SCOPE', `${items.length} Item${items.length === 1 ? '' : 's'}`],
          ['TOTAL INVESTMENT', formatETB(quotation.totalAmount)],
          ['50% INITIAL PAYMENT', formatETB(quotation.initialPaymentRequired)],
          ['PROPOSAL VALIDITY', formatDateEAT(quotation.expiresAt)]
        ];
        const stripColW = (CONTENT_W - 24) / 4;
        stripCols.forEach(([lbl, val], idx) => {
          const sx = MARGIN_X + 12 + idx * stripColW;
          if (idx > 0) {
            doc.moveTo(sx - 4, y + 11).lineTo(sx - 4, y + stripH - 11).lineWidth(0.6).strokeColor('#334155').stroke();
          }
          doc.font(fonts.bold).fontSize(6.8).fillColor('#9ECFD6').text(lbl, sx, y + 12, { width: stripColW - 8 });
          doc.font(fonts.bold).fontSize(9.2).fillColor(PALETTE.white).text(val, sx, y + 25, { width: stripColW - 8 });
        });

        // Start Page 2 cleanly for Services, Delivery Details, Pricing & Next Steps
        addContinuationPage();

        // ====================================================================
        // SECTION 1: SELECTED SERVICES & HOW AZRA WILL DELIVER EACH ONE
        // ====================================================================
        drawSectionHeading(
          '1.',
          'YOUR SELECTED SERVICES & AZRA DELIVERY PLAN',
          'Showing only the services and curated packages selected for your event, with clear deliverables, inclusions, exclusions, and pricing.',
          65
        );

        if (items.length === 0) {
          doc.roundedRect(MARGIN_X, y, CONTENT_W, 36, 5).fillAndStroke(PALETTE.surface, PALETTE.border);
          doc.font(fonts.italic).fontSize(8.8).fillColor(PALETTE.muted)
            .text('No itemized services are currently attached to this Service Proposal.', MARGIN_X + 14, y + 12, {
              width: CONTENT_W - 28
            });
          y += 48;
        } else {
          items.forEach((item, idx) => {
            const isPkg = item.itemType === 'PACKAGE' || Boolean(item.packageId);
            const decodedNote = decodeLineItemDeliveryNote(item.notes);
            const decodedScope = decodeLineItemScope(item.deliverables);
            const deliveryApproach = buildServiceDeliveryExplanation(item, coordName);

            const detailRows = [['How AZRA Delivers This', deliveryApproach]];
            if (Array.isArray(item.includedServices) && item.includedServices.length > 0) {
              detailRows.push([
                'Included Package Services',
                item.includedServices
                  .map((s) => `• ${s.name}${s.quantity > 1 ? ` (Qty: ${s.quantity})` : ''}`)
                  .join('   ')
              ]);
            }
            const incText = item.inclusions || decodedScope.inclusions;
            const delText = item.inclusions !== undefined ? (item.deliverables || '') : decodedScope.deliverables;
            if (incText) detailRows.push(['What Is Included', incText]);
            if (delText && delText !== item.description) detailRows.push(['Key Deliverables', delText]);
            if (item.exclusions) detailRows.push(['Exclusions', item.exclusions]);
            const condParts = [item.specialConditions, decodedNote.extraNotes].filter(Boolean);
            if (condParts.length > 0) detailRows.push(['Special Conditions', condParts.join(' · ')]);

            const cardInnerW = CONTENT_W - 24;
            const titleStr = `${idx + 1}. ${item.serviceTitle || 'Selected Service'}`;
            const metaLine = `${isPkg ? 'Curated Package' : 'Selected Service'}  ·  Category: ${formatCategory(item.category)}${
              item.deliveryMethod || decodedNote.deliveryMethod ? `  ·  Method: ${item.deliveryMethod || decodedNote.deliveryMethod}` : ''
            }`;
            const priceLine = `Qty ${item.quantity || 1}  ×  ${formatETB(item.unitPrice)}  =  ${formatETB(item.lineTotal)}`;

            const headerLeftW = CONTENT_W - 210;
            const titleH = measure(titleStr, 'bold', 9.8, headerLeftW, 1.5);
            const metaH = measure(metaLine, 'regular', 7.8, headerLeftW, 1.4);
            const cardHeaderH = Math.max(36, 12 + titleH + 2 + metaH + 8);

            const labelColW = 122;
            const textColW = cardInnerW - labelColW - 10;
            const measuredRows = detailRows.map(([lbl, body]) => {
              const hLbl = measure(lbl, 'bold', 8, labelColW, 1.5);
              const hBody = measure(body, 'regular', 8.2, textColW, 2);
              return { lbl, body, rowH: Math.max(hLbl, hBody) + 8 };
            });
            const bodyTotalH = measuredRows.reduce((s, r) => s + r.rowH, 0) + 12;
            const cardH = cardHeaderH + bodyTotalH;

            ensureSpace(Math.min(cardH + 10, BOTTOM_LIMIT - TOP_CONT));

            drawCardFrame(MARGIN_X, y, CONTENT_W, cardH, cardHeaderH, PALETTE.surfaceAlt, PALETTE.border, PALETTE.white);
            doc.rect(MARGIN_X, y, 4, cardHeaderH).fill(isPkg ? PALETTE.navy : PALETTE.teal);

            // Header Left
            doc.font(fonts.bold).fontSize(9.8).fillColor(PALETTE.navy)
              .text(titleStr, MARGIN_X + 12, y + 8, { width: headerLeftW, lineGap: 1.5 });
            doc.font(fonts.regular).fontSize(7.8).fillColor(PALETTE.tealDark)
              .text(metaLine, MARGIN_X + 12, y + 10 + titleH, { width: headerLeftW, lineGap: 1.4 });

            // Header Right Pricing Summary
            doc.font(fonts.bold).fontSize(9.5).fillColor(PALETTE.navy)
              .text(formatETB(item.lineTotal), MARGIN_X + CONTENT_W - 196, y + 9, { width: 184, align: 'right', lineBreak: false });
            doc.font(fonts.regular).fontSize(7.6).fillColor(PALETTE.muted)
              .text(priceLine, MARGIN_X + CONTENT_W - 220, y + 22, { width: 208, align: 'right', lineBreak: false });

            // Detail Rows
            let rowY = y + cardHeaderH + 8;
            measuredRows.forEach((r, rIndex) => {
              if (rIndex > 0) {
                doc.moveTo(MARGIN_X + 12, rowY - 4).lineTo(MARGIN_X + CONTENT_W - 12, rowY - 4)
                  .lineWidth(0.5).strokeColor('#E2E8F0').stroke();
              }
              doc.font(fonts.bold).fontSize(8).fillColor(PALETTE.navy)
                .text(r.lbl, MARGIN_X + 12, rowY, { width: labelColW, lineGap: 1.5 });
              doc.font(fonts.regular).fontSize(8.2).fillColor(PALETTE.slate)
                .text(r.body, MARGIN_X + 12 + labelColW + 10, rowY, { width: textColW, lineGap: 2 });
              rowY += r.rowH;
            });

            y += cardH + 10;
          });
        }

        // Overall Inclusions / Exclusions Summary (if supplied on quotation)
        const summaryPairs = [
          ['Overall Scope Inclusions', quotation.inclusionsSummary],
          ['General Exclusions', quotation.exclusionsSummary],
          ['Special Conditions', quotation.specialConditions]
        ].filter(([, val]) => val && String(val).trim().length > 0);

        if (summaryPairs.length > 0) {
          const sumW = CONTENT_W - 24;
          const sumItems = summaryPairs.map(([lbl, val]) => ({
            lbl,
            val,
            h: 11 + measure(val, 'regular', 8.3, sumW, 1.8) + 6
          }));
          const sumBoxH = 22 + sumItems.reduce((s, r) => s + r.h, 0) + 6;
          ensureSpace(sumBoxH + 12);

          drawCardFrame(MARGIN_X, y, CONTENT_W, sumBoxH, 20, PALETTE.tealTint, PALETTE.tealBorder, PALETTE.white);
          doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.tealDark)
            .text('PROPOSAL-WIDE INCLUSIONS, EXCLUSIONS & SPECIAL CONDITIONS', MARGIN_X + 12, y + 6, { width: sumW });
          let sy = y + 26;
          sumItems.forEach((si) => {
            doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.navy).text(si.lbl, MARGIN_X + 12, sy, { width: sumW });
            doc.font(fonts.regular).fontSize(8.3).fillColor(PALETTE.slate).text(si.val, MARGIN_X + 12, sy + 11, { width: sumW, lineGap: 1.8 });
            sy += si.h;
          });
          y += sumBoxH + 14;
        } else {
          y += 4;
        }

        // ====================================================================
        // SECTION 2: INVESTMENT SUMMARY & 50% / 50% PAYMENT SCHEDULE
        // ====================================================================
        drawSectionHeading(
          '2.',
          'TOTAL INVESTMENT & 50% / 50% PAYMENT SCHEDULE',
          'Exact itemized ETB pricing with clear milestone timing.',
          155
        );

        const refDateForDeadline = quotation.issuedAt || quotation.createdAt || new Date();
        const isShortLead = booking.preferredDate
          ? BookingWorkflowService.isWithinInitialPaymentCutoffWindow(booking.preferredDate, refDateForDeadline)
          : false;
        const deadlineInfo = booking.preferredDate
          ? BookingWorkflowService.getInitialPaymentDeadlineEAT(booking.preferredDate)
          : null;
        const initialRuleText = isShortLead
          ? 'Short-lead event (<7 days remaining): Verified 50% initial payment is required immediately after both parties physically sign the contract and strictly before official booking confirmation and the event.'
          : `Due after both parties physically sign the master service contract; verified no later than ${
              deadlineInfo?.deadlineDayEAT ? `${formatDateEAT(deadlineInfo.deadlineDayEAT)} (7 calendar days before the event)` : '7 calendar days before the scheduled event date'
            }.`;

        const payColGap = 14;
        const schedW = 272;
        const priceW = CONTENT_W - schedW - payColGap;
        const schedInnerW = schedW - 22;

        const initRuleH = measure(initialRuleText, 'regular', 8, schedInnerW, 1.8);
        const finalRuleText = 'Payable strictly after all contracted event services have been completed and delivered.';
        const finalRuleH = measure(finalRuleText, 'regular', 8, schedInnerW, 1.8);
        const schedH = Math.max(154, 24 + 28 + initRuleH + 16 + 26 + finalRuleH + 14);

        // Left: 50/50 Payment Schedule Card
        drawCardFrame(MARGIN_X, y, schedW, schedH, 20, PALETTE.navyMid, PALETTE.border, PALETTE.surface);
        doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.white)
          .text('STAGED 50% / 50% PAYMENT SCHEDULE (ETB)', MARGIN_X + 11, y + 6, { width: schedInnerW });

        let psy = y + 28;
        doc.font(fonts.bold).fontSize(7.6).fillColor(PALETTE.tealDark)
          .text('1ST INITIAL PAYMENT (50% COMMITMENT DEPOSIT)', MARGIN_X + 11, psy, { width: schedInnerW });
        doc.font(fonts.bold).fontSize(11).fillColor(PALETTE.navy)
          .text(formatETB(quotation.initialPaymentRequired), MARGIN_X + 11, psy + 11, { width: schedInnerW });
        doc.font(fonts.regular).fontSize(8).fillColor(PALETTE.slate)
          .text(initialRuleText, MARGIN_X + 11, psy + 26, { width: schedInnerW, lineGap: 1.8 });

        psy += 26 + initRuleH + 10;
        doc.moveTo(MARGIN_X + 11, psy - 5).lineTo(MARGIN_X + schedW - 11, psy - 5).lineWidth(0.6).strokeColor(PALETTE.border).stroke();

        doc.font(fonts.bold).fontSize(7.6).fillColor(PALETTE.tealDark)
          .text('2ND FINAL BALANCE (50% UPON COMPLETION)', MARGIN_X + 11, psy, { width: schedInnerW });
        doc.font(fonts.bold).fontSize(11).fillColor(PALETTE.navy)
          .text(formatETB(quotation.finalPaymentDue), MARGIN_X + 11, psy + 11, { width: schedInnerW });
        doc.font(fonts.regular).fontSize(8).fillColor(PALETTE.slate)
          .text(finalRuleText, MARGIN_X + 11, psy + 26, { width: schedInnerW, lineGap: 1.8 });

        // Right: Pricing Summary Card
        const rightX = MARGIN_X + schedW + payColGap;
        const priceInnerW = priceW - 22;
        const taxesNum = Number(quotation.applicableTaxes || 0);
        const addChargesNum =
          Number(quotation.additionalCharges || 0) || (taxesNum === 0 ? Number(quotation.taxAndFees || 0) : 0);

        drawCardFrame(rightX, y, priceW, schedH, 20, PALETTE.navy, PALETTE.border, PALETTE.white);
        doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.white)
          .text('INVESTMENT SUMMARY (ETB)', rightX + 11, y + 6, { width: priceInnerW });

        const priceRows = [
          ['Services Subtotal', formatETB(quotation.subtotal), PALETTE.ink],
          ['Approved Discount', `-${formatETB(quotation.discount)}`, PALETTE.tealDark],
          ['Applicable Taxes', `+${formatETB(taxesNum)}`, PALETTE.slate],
          ['Additional Charges', `+${formatETB(addChargesNum)}`, PALETTE.slate]
        ];
        let pry = y + 30;
        priceRows.forEach(([lbl, val, col]) => {
          doc.font(fonts.regular).fontSize(8.4).fillColor(PALETTE.slate).text(lbl, rightX + 11, pry, { width: 96 });
          doc.font(fonts.bold).fontSize(8.5).fillColor(col).text(val, rightX + 96, pry, { width: priceInnerW - 96, align: 'right' });
          pry += 18;
        });

        // Navy Total Investment Highlight Box inside Right Card
        const totalBoxY = y + schedH - 48;
        doc.roundedRect(rightX + 10, totalBoxY, priceW - 20, 38, 5).fill(PALETTE.navy);
        doc.font(fonts.bold).fontSize(7.5).fillColor('#9ECFD6')
          .text('TOTAL INVESTMENT (ETB)', rightX + 18, totalBoxY + 7, { width: priceW - 36 });
        doc.font(fonts.bold).fontSize(12).fillColor(PALETTE.white)
          .text(formatETB(quotation.totalAmount), rightX + 18, totalBoxY + 18, { width: priceW - 36, align: 'right' });

        y += schedH + 16;

        // ====================================================================
        // SECTION 3: GENUINE AZRA VALUE — WHAT YOU CAN RELY ON
        // ====================================================================
        const benefits = [
          [
            'Dedicated Coordinator Oversight',
            `${coordName} serves as your accountable contact from proposal confirmation through setup, event-day timing, and teardown.`
          ],
          [
            'Exact Scope & Price Transparency',
            'Only your selected items appear above. Accepted line items, inclusions, exclusions, and ETB totals transfer unchanged into your contract.'
          ],
          [
            'Balanced 50/50 Milestone Protection',
            'Only the initial 50% deposit is paid to lock your event date and crew; the remaining 50% stays due after services are delivered.'
          ],
          [
            'Traceable Versions & Paper Contract Security',
            'Every revision is archived cleanly in your portal, and formal booking proceeds only upon handwritten physical signing by both parties.'
          ]
        ];

        const benColW = (CONTENT_W - 12) / 2;
        const benCardHeights = benefits.map(([t, d]) => {
          const bW = benColW - 22;
          return 12 + measure(t, 'bold', 8.8, bW, 1.4) + 4 + measure(d, 'regular', 8, bW, 1.8) + 12;
        });
        const benRow1H = Math.max(benCardHeights[0], benCardHeights[1]);
        const benRow2H = Math.max(benCardHeights[2], benCardHeights[3]);

        drawSectionHeading(
          '3.',
          'HOW AZRA SUPPORTS YOUR CELEBRATION',
          'Practical safeguards and coordination standards built into every AZRA booking.',
          benRow1H + benRow2H + 20
        );

        [
          { pair: [benefits[0], benefits[1]], h: benRow1H },
          { pair: [benefits[2], benefits[3]], h: benRow2H }
        ].forEach(({ pair, h }) => {
          pair.forEach(([title, body], idx) => {
            const bx = MARGIN_X + idx * (benColW + 12);
            doc.roundedRect(bx, y, benColW, h, 5).fillAndStroke(PALETTE.surface, PALETTE.border);
            doc.rect(bx, y + 8, 3, h - 16).fill(PALETTE.teal);
            doc.font(fonts.bold).fontSize(8.8).fillColor(PALETTE.navy).text(title, bx + 12, y + 10, { width: benColW - 22 });
            const th = measure(title, 'bold', 8.8, benColW - 22, 1.4);
            doc.font(fonts.regular).fontSize(8).fillColor(PALETTE.slate)
              .text(body, bx + 12, y + 10 + th + 4, { width: benColW - 22, lineGap: 1.8 });
          });
          y += h + 10;
        });

        y += 6;

        // ====================================================================
        // SECTION 4: PROPOSAL VALIDITY, IMPORTANT CONDITIONS & NEXT STEPS
        // ====================================================================
        const policyLines = [
          `Quotation Validity: This Service Proposal (v${quotation.version || 1}) remains valid until ${formatDateEAT(quotation.expiresAt)}. Accepting locks this exact version for contract preparation.`,
          quotation.paymentTerms ? `Payment & Lead-Time Terms: ${quotation.paymentTerms}` : null,
          quotation.cancellationTerms ? `Cancellation Policy: ${quotation.cancellationTerms}` : null,
          quotation.reschedulingTerms ? `Rescheduling Policy: ${quotation.reschedulingTerms}` : null,
          quotation.changeTerms ? `Scope Adjustments: ${quotation.changeTerms}` : null,
          quotation.customerRequirements ? `Client Requirements: ${quotation.customerRequirements}` : null,
          quotation.notes ? `Coordinator Notes: ${quotation.notes}` : null
        ].filter(Boolean);

        const condTextW = CONTENT_W - 24;
        const condBoxH =
          24 +
          policyLines.reduce((acc, line) => acc + measure(line, 'regular', 8.1, condTextW, 1.8) + 6, 0) +
          8;

        const steps = [
          ['Step 1 · Respond in Your AZRA Portal', 'Choose Accept Proposal to proceed, Request Changes to adjust services or quantities, or Reject Proposal if your plans change.'],
          ['Step 2 · Review Printed Master Contract', 'Upon acceptance, AZRA generates your binding A4 Master Service Agreement reflecting these exact services and ETB prices.'],
          ['Step 3 · Physical Handwritten Signing', 'Print and hand-sign the master contract, then upload your signed copy privately through the Contracts page (electronic click-to-sign is not used).'],
          ['Step 4 · Verify 50% Deposit & Confirm Date', `Complete your verified initial 50% payment (${formatETB(quotation.initialPaymentRequired)}) to officially lock your event date and production team.`]
        ];
        const stepBoxH =
          24 +
          steps.reduce((acc, [st, sd]) => {
            return acc + 11 + measure(sd, 'regular', 8, condTextW - 14, 1.7) + 8;
          }, 0) +
          6;

        drawSectionHeading(
          '4.',
          'VALIDITY, IMPORTANT CONDITIONS & YOUR NEXT STEPS',
          '',
          Math.min(condBoxH + 20, BOTTOM_LIMIT - TOP_CONT)
        );

        ensureSpace(condBoxH + 12);
        drawCardFrame(MARGIN_X, y, CONTENT_W, condBoxH, 20, PALETTE.surfaceAlt, PALETTE.border, PALETTE.white);
        doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.navy)
          .text('PROPOSAL VALIDITY & IMPORTANT COMMERCIAL CONDITIONS', MARGIN_X + 12, y + 6, { width: condTextW });
        let py = y + 26;
        policyLines.forEach((line) => {
          doc.font(fonts.regular).fontSize(8.1).fillColor(PALETTE.slate).text(`•  ${line}`, MARGIN_X + 12, py, { width: condTextW, lineGap: 1.8 });
          py += measure(`•  ${line}`, 'regular', 8.1, condTextW, 1.8) + 5;
        });
        y += condBoxH + 12;

        ensureSpace(stepBoxH + 72);
        drawCardFrame(MARGIN_X, y, CONTENT_W, stepBoxH, 20, PALETTE.navy, PALETTE.tealBorder, PALETTE.tealTint);
        doc.font(fonts.bold).fontSize(7.8).fillColor(PALETTE.white)
          .text('YOUR NEXT STEPS TO CONFIRM YOUR CELEBRATION', MARGIN_X + 12, y + 6, { width: condTextW });

        let nsy = y + 26;
        steps.forEach(([st, sd], sIdx) => {
          doc.circle(MARGIN_X + 17, nsy + 5, 4).fill(PALETTE.teal);
          doc.font(fonts.bold).fontSize(8.5).fillColor(PALETTE.navy).text(st, MARGIN_X + 26, nsy, { width: condTextW - 14 });
          doc.font(fonts.regular).fontSize(8).fillColor(PALETTE.slate).text(sd, MARGIN_X + 26, nsy + 11.5, { width: condTextW - 14, lineGap: 1.7 });
          nsy += 11.5 + measure(sd, 'regular', 8, condTextW - 14, 1.7) + (sIdx < steps.length - 1 ? 7 : 0);
        });
        y += stepBoxH + 16;

        // Coordinator & Client Acceptance Record Block
        ensureSpace(64);
        const recHalf = (CONTENT_W - 14) / 2;
        doc.roundedRect(MARGIN_X, y, recHalf, 54, 5).fillAndStroke(PALETTE.surface, PALETTE.border);
        doc.roundedRect(MARGIN_X + recHalf + 14, y, recHalf, 54, 5).fillAndStroke(PALETTE.surface, PALETTE.border);

        doc.font(fonts.bold).fontSize(7.4).fillColor(PALETTE.tealDark)
          .text('PREPARED & ISSUED BY AZRA', MARGIN_X + 12, y + 9, { width: recHalf - 24 });
        doc.font(fonts.bold).fontSize(9).fillColor(PALETTE.navy)
          .text(coordName, MARGIN_X + 12, y + 22, { width: recHalf - 24 });
        doc.font(fonts.regular).fontSize(7.8).fillColor(PALETTE.muted)
          .text(`${coordEmail} · Issued ${formatDateEAT(quotation.issuedAt || quotation.createdAt)}`, MARGIN_X + 12, y + 36, { width: recHalf - 24 });

        const rightRecX = MARGIN_X + recHalf + 26;
        doc.font(fonts.bold).fontSize(7.4).fillColor(PALETTE.tealDark)
          .text('CLIENT PROPOSAL STATUS', rightRecX, y + 9, { width: recHalf - 24 });
        const clientStatusHeading =
          quotation.status === 'ACCEPTED'
            ? `Accepted by ${clientFullName}`
            : quotation.status === 'REJECTED'
            ? `Declined by ${clientFullName}`
            : quotation.status === 'CHANGE_REQUESTED'
            ? 'Changes Requested by Client'
            : 'Awaiting Client Decision in Portal';
        const clientStatusSub =
          quotation.status === 'ACCEPTED'
            ? `Approved on ${formatDateEAT(quotation.respondedAt)} (Version ${quotation.version || 1})`
            : `Valid until ${formatDateEAT(quotation.expiresAt)} · Respond via My Proposals`;
        doc.font(fonts.bold).fontSize(9).fillColor(PALETTE.navy).text(clientStatusHeading, rightRecX, y + 22, { width: recHalf - 24 });
        doc.font(fonts.regular).fontSize(7.8).fillColor(PALETTE.muted).text(clientStatusSub, rightRecX, y + 36, { width: recHalf - 24 });

        // ====================================================================
        // RUNNING CONTINUATION HEADERS (PAGES 2..N) & FOOTERS (1..N)
        // ====================================================================
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
          doc.switchToPage(i);
          const prevBottom = doc.page.margins.bottom;
          const prevTop = doc.page.margins.top;
          doc.page.margins.bottom = 0;
          doc.page.margins.top = 0;

          if (i > range.start) {
            doc.font(fonts.bold).fontSize(8).fillColor(PALETTE.navy)
              .text(`AZRA SERVICE PROPOSAL — ${heroTitle}`, MARGIN_X, 20, {
                width: 315,
                ellipsis: true,
                lineBreak: false
              });
            doc.font(fonts.regular).fontSize(8).fillColor(PALETTE.muted)
              .text(`${quoteRef} (v${quotation.version || 1})`, MARGIN_X + 320, 20, {
                width: CONTENT_W - 320,
                align: 'right',
                lineBreak: false
              });
            doc.moveTo(MARGIN_X, 34).lineTo(MARGIN_X + CONTENT_W, 34).lineWidth(0.7).strokeColor(PALETTE.tealBorder).stroke();
          }

          doc.moveTo(MARGIN_X, FOOTER_Y - 8).lineTo(MARGIN_X + CONTENT_W, FOOTER_Y - 8)
            .lineWidth(0.6).strokeColor(PALETTE.border).stroke();
          doc.font(fonts.regular).fontSize(7.8).fillColor(PALETTE.muted)
            .text(
              `AZRA Events & Celebrations · Prepared Exclusively for ${clientFullName} · ${quoteRef}`,
              MARGIN_X,
              FOOTER_Y,
              { width: CONTENT_W - 85, ellipsis: true, lineBreak: false }
            );
          doc.font(fonts.bold).fontSize(8).fillColor(PALETTE.navy)
            .text(`Page ${i + 1} of ${range.count}`, MARGIN_X + CONTENT_W - 85, FOOTER_Y, {
              width: 85,
              align: 'right',
              lineBreak: false
            });

          doc.page.margins.bottom = prevBottom;
          doc.page.margins.top = prevTop;
        }

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}

QuotationPdfService.PALETTE = PALETTE;
QuotationPdfService.decodeLineItemScope = decodeLineItemScope;
QuotationPdfService.decodeLineItemDeliveryNote = decodeLineItemDeliveryNote;

module.exports = QuotationPdfService;

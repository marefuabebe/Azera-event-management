const BookingWorkflowService = require('./bookingWorkflowService');
const { formatEventCategory } = require('../utils/eventCategoryLabels');

// ============================================================================
// STITCH VISUAL SOURCE OF TRUTH — DESIGN TOKENS & A4 GEOMETRY
// Reference Canvas: 794px x 1123px (A4 Portrait) -> Scale: 595.28 / 794 pt
// ============================================================================
const A4_W = 595.28;
const A4_H = 841.89;
const PX = A4_W / 794; // 0.7497229 pt per Stitch design pixel

const STITCH_PALETTE = {
  navy: '#172B4D',
  navyMid: '#1E3A63', // Backwards-compatible alias
  teal: '#367C80',
  tealDark: '#367C80',
  tealTint: '#E8F1F2',
  tealMintBg: '#F0F7F7',
  tealBorder: '#C5DCE0',
  ink: '#172B4D',
  slate: '#334155',
  slateLight: '#475569',
  muted: '#64748B',
  surface: '#F4F6F8',
  surfaceAlt: '#FAFBFC',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  lineRule: '#94A3B8',
  white: '#FFFFFF'
};

const parseJsonSafe = (val) => {
  if (!val) return null;
  if (typeof val === 'object') return val;
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
};

const formatCategory = (cat) => {
  if (!cat) return 'Service';
  const clean = String(cat).trim().toUpperCase();
  const map = {
    PLANNING_COORDINATION: 'Planning',
    PLANNING: 'Planning',
    COORDINATION: 'Coordination',
    DECORATION: 'Decoration',
    CATERING: 'Catering',
    PHOTOGRAPHY: 'Photography',
    VIDEOGRAPHY: 'Videography',
    PHOTO_VIDEO: 'Photo & Video',
    SOUND_LIGHTING: 'Sound & Light',
    AUDIO_VISUAL: 'Audio Visual',
    ENTERTAINMENT: 'Entertainment',
    VENUE: 'Venue',
    LOGISTICS: 'Logistics',
    SECURITY: 'Security',
    OTHER: 'Other',
    EVENT_SERVICE: 'Service',
    FUNERAL_SUPPORT: 'Funeral Support',
    WEDDING: 'Wedding',
    BIRTHDAY: 'Birthday',
    CORPORATE: 'Corporate',
    SOCIAL: 'Social Event'
  };
  return (
    map[clean] ||
    clean
      .split('_')
      .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
      .join(' ')
  );
};

const formatDateEAT = (val, fallback = 'Pending Confirmation') => {
  if (!val) return fallback;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return fallback;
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
  if (Number.isNaN(d.getTime())) return null;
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

const formatNumberETB = (val, decimals = 2) =>
  Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });

const formatContractRef = (contract) => {
  if (contract.contractReference) return contract.contractReference;
  if (contract.contractCode) return contract.contractCode;
  const ver = contract.version || 1;
  if (contract.booking?.reference) return `CTR-${contract.booking.reference}-v${ver}`;
  return `CTR-${String(contract.id || 'AGREEMENT').slice(0, 8)}-v${ver}`;
};

const formatStatusLabel = (status, isFullyExecuted) => {
  if (isFullyExecuted || status === 'SIGNED') return 'Executed (Signed)';
  const labels = {
    DRAFT: 'Contract Preparation Pending',
    PREPARED: 'Contract Preparation Pending',
    AWAITING_AZRA_SIGNATURE: 'Awaiting AZRA Signature',
    COMPANY_SIGNED: 'AZRA Signed (Ready to Send)',
    AWAITING_CUSTOMER_SIGNATURE: 'Awaiting Customer Signature',
    AWAITING_VERIFICATION: 'Awaiting Signature Verification',
    SENT: 'Ready for Physical Signing',
    VIEWED: 'Ready for Physical Signing',
    PENDING_SIGNATURES: 'Ready for Physical Signing',
    PARTIALLY_SIGNED: 'Awaiting Customer Signature',
    AMENDMENT_REQUIRED: 'Amendment Pending Review',
    CANCELLED: 'Cancelled',
    VOIDED: 'Voided',
    REJECTED: 'Rejected'
  };
  return labels[status] || String(status || 'Ready for Physical Signing');
};

/**
 * Resolves official company configuration from MasterContractTemplate, stored terms snapshot,
 * and CompanySettings without inventing or modifying legal TIN/registration/license numbers.
 */
const resolveCompanyIdentity = (contract = {}, parsedTerms = null) => {
  const tplCo = (contract.template && contract.template.companyDetails) || {};
  const termsCo = (parsedTerms && parsedTerms.companyDetails) || {};
  const settings = contract.companySettings || {};

  const omitPlaceholder = (value) => {
    const text = String(value || '').trim();
    const knownPlaceholders = new Set([
      '0098451203',
      'AA/BOL/2024/0981',
      'BL/AA/BOL/2024/4419',
      'Azra Celebrations PLC',
      'Bole Airport Road, Azra Plaza, Addis Ababa, Ethiopia',
      'Bole Airport Road, Eventora Plaza, 4th Floor, Addis Ababa, Ethiopia',
      'Bole Airport Road, Azra Plaza, 4th Floor, Addis Ababa, Ethiopia',
      '+251 911 234 567',
      '+251 116 678 901',
      'contact@azra.et',
      'Dawit Kebede',
      'Senior Event Producer & Directorate Signatory'
    ]);
    return knownPlaceholders.has(text) ? '' : text;
  };
  const configuredLegalValue =
    omitPlaceholder(tplCo.legalName) ||
    omitPlaceholder(termsCo.legalName) ||
    omitPlaceholder(settings.companyName) ||
    '';
  const configuredLegal = /eventora/i.test(configuredLegalValue) ? '' : configuredLegalValue;

  const hasAzraInLegal = /\bazra\b/i.test(configuredLegal);
  const legalEntityDisplay = configuredLegal
    ? hasAzraInLegal
      ? configuredLegal
      : `${configuredLegal} (trading as AZRA)`
    : '';

  const rawAddress =
    omitPlaceholder(tplCo.address) ||
    omitPlaceholder(termsCo.address) ||
    omitPlaceholder(settings.officeAddress) ||
    '';
  const cleanAddress = String(rawAddress);

  const rawEmail =
    omitPlaceholder(tplCo.email) ||
    omitPlaceholder(termsCo.email) ||
    omitPlaceholder(settings.contactEmail) ||
    '';
  const cleanEmail =
    !rawEmail || /eventora|azera\.et/i.test(rawEmail)
      ? ''
      : rawEmail;

  const rawWebsite = tplCo.website || termsCo.website || '';
  const cleanWebsite = rawWebsite && !/eventora/i.test(rawWebsite) ? rawWebsite : '';

  const coordinatorRaw = contract.booking?.assignedCoordinator || contract.quotation?.createdBy || null;
  const coordinatorEmail =
    coordinatorRaw?.email && !/eventora|azera\.et/i.test(coordinatorRaw.email)
      ? coordinatorRaw.email
      : cleanEmail;

  const coordinator = coordinatorRaw
    ? {
        fullName: coordinatorRaw.fullName || '',
      phone: coordinatorRaw.phone || omitPlaceholder(tplCo.phonePrimary) || omitPlaceholder(settings.contactPhone) || '',
        email: coordinatorEmail,
        roleTitle: 'Assigned Event Coordinator'
      }
    : null;

  const authorizedSignatoryName =
    omitPlaceholder(tplCo.authorizedSignatoryName) ||
    omitPlaceholder(termsCo.authorizedSignatoryName) ||
    null;

  const authorizedSignatoryTitle =
    omitPlaceholder(tplCo.authorizedSignatoryTitle) ||
    omitPlaceholder(termsCo.authorizedSignatoryTitle) ||
    '';

  return {
    brandName: 'AZRA',
    tradeName: 'AZRA — Events & Celebrations',
    brandTagline: 'EVENTS & CELEBRATIONS · ADDIS ABABA, ETHIOPIA',
    taglineQuote: 'Creating Unforgettable Moments Together',
    registeredLegalEntity: configuredLegal,
    legalEntityDisplay,
    tinNumber: omitPlaceholder(tplCo.tinNumber) || omitPlaceholder(termsCo.tinNumber) || '',
    registrationNumber: omitPlaceholder(tplCo.registrationNumber) || omitPlaceholder(termsCo.registrationNumber) || '',
    businessLicenseNumber: omitPlaceholder(tplCo.businessLicenseNumber) || omitPlaceholder(termsCo.businessLicenseNumber) || '',
    address: cleanAddress,
    phonePrimary: omitPlaceholder(tplCo.phonePrimary) || omitPlaceholder(termsCo.phonePrimary) || omitPlaceholder(settings.contactPhone) || '',
    phoneSecondary: omitPlaceholder(tplCo.phoneSecondary) || omitPlaceholder(termsCo.phoneSecondary) || '',
    email: cleanEmail,
    website: cleanWebsite,
    coordinator,
    authorizedSignatoryName,
    authorizedSignatoryTitle
  };
};

const sanitizeBrandText = (rawText, company) => {
  if (!rawText) return '';
  let text = String(rawText);

  const legalEntity = String(company.registeredLegalEntity || '');
  const escapedLegal = legalEntity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (legalEntity && !/\bazra\b/i.test(legalEntity)) {
    const legalRegex = new RegExp(`(${escapedLegal})(?!\\s*\\(trading as AZRA\\))`, 'gi');
    text = text.replace(legalRegex, `${company.registeredLegalEntity} (trading as AZRA)`);
  }

  text = text
    .replace(
      /\bEventora\s+(?:Celebrations|Event\s+Management)\s+PLC\b/gi,
      company.legalEntityDisplay || 'AZRA'
    )
    .replace(/Eventora\s+Master\s+Event\s+Service\s+Agreement/gi, 'AZRA Master Event Service Agreement')
    .replace(/Eventora\s+Service\s+Agreement/gi, 'AZRA Service Agreement')
    .replace(/Eventora\s+Events\s*(?:&|and)\s*Celebrations/gi, 'AZRA Events & Celebrations')
    .replace(/Eventora\s+Policy/gi, 'AZRA Policy')
    .replace(/https?:\/\/eventora\.et/gi, 'https://azra.et')
    .replace(/\b[a-zA-Z0-9._%+-]+@eventora\.(?:com|et)\b/gi, company.email)
    .replace(/\b[a-zA-Z0-9._%+-]+@azera\.et\b/gi, company.email)
    .replace(/\bEventora\s+Plaza\b/gi, 'Azra Plaza')
    .replace(/\bEventora\b/gi, 'AZRA')
    .replace(/\bAzera\b/gi, 'AZRA');

  text = text.replace(
    /Execution of this Agreement may occur in-person via physical execution or electronically[^.]*\./gi,
    'Execution of this Agreement is valid solely through physical handwritten wet-ink signatures on printed paper by both Parties, verified and countersigned by an authorized AZRA representative.'
  );
  text = text.replace(
    /AZRA Celebrations PLC is a duly licensed Ethiopian premier event-management company operating under the Commercial Code of Ethiopia\.\s*AZRA acts as the primary service provider and sole contracting counterparty for all services enumerated in this Agreement\./gi,
    'AZRA is the company brand used for the event services identified in this Agreement. Company legal identity and contact details are included only when configured in the approved company record.'
  );

  return text.trim();
};

const DEFAULT_CANCELLATION_TIERS = [
  { daysRange: '60+ days prior to event date', refundPercentage: 85, description: '85% refund of initial deposit (15% retained for planning and design costs).' },
  { daysRange: '30 to 59 days prior to event date', refundPercentage: 70, description: '70% refund of initial deposit (30% retained for partner reservations).' },
  { daysRange: '14 to 29 days prior to event date', refundPercentage: 40, description: '40% refund of initial deposit (60% retained for committed inventory & staff locks).' },
  { daysRange: 'Less than 14 days prior to event date', refundPercentage: 0, description: 'Initial deposit non-refundable due to committed partner & production expenses.' }
];

const formatIncludedItemsText = (item) => {
  if (typeof item.inclusions === 'string' && item.inclusions.trim()) {
    return item.inclusions.trim();
  }
  if (Array.isArray(item.includedServices) && item.includedServices.length > 0) {
    return item.includedServices
      .map((s) =>
        typeof s === 'string'
          ? s
          : `${s.name || s.title || 'Module'}${s.quantity ? ` (x${s.quantity})` : ''}`
      )
      .join(', ');
  }
  return item.deliverables ? 'Included per itemized deliverables and run-of-show oversight' : '';
};

/**
 * Resolves strictly selected & contracted line items without inventing unselected catalog items.
 */
const resolveSelectedServices = (contract, parsedTerms, company) => {
  const fromSnapshots =
    Array.isArray(contract.serviceSnapshots) && contract.serviceSnapshots.length > 0
      ? contract.serviceSnapshots
      : Array.isArray(contract.quotation?.lineItems) && contract.quotation.lineItems.length > 0
      ? contract.quotation.lineItems
      : Array.isArray(parsedTerms?.approvedServicesSummary) && parsedTerms.approvedServicesSummary.length > 0
      ? parsedTerms.approvedServicesSummary
      : Array.isArray(contract.booking?.items) && contract.booking.items.length > 0
      ? contract.booking.items
      : [];

  return fromSnapshots.map((item, idx) => {
    const qty = Number(item.quantity || item.qty || 1);
    const unitPrice = Number(item.unitPrice || item.price || 0);
    const lineTotal = Number(item.lineTotal || item.totalPrice || item.total || qty * unitPrice);
    return {
      index: idx + 1,
      title: sanitizeBrandText(item.serviceTitle || item.service?.name || item.title || 'Contracted Service', company),
      category: formatCategory(item.category || item.service?.category),
      description: sanitizeBrandText(item.description || '', company),
      deliverables: sanitizeBrandText(item.deliverables || item.notes || '', company),
      inclusions: sanitizeBrandText(formatIncludedItemsText(item), company),
      exclusions: sanitizeBrandText(item.exclusions || '', company),
      specialConditions: sanitizeBrandText(item.specialConditions || '', company),
      quantity: qty,
      unitPrice,
      lineTotal
    };
  });
};

/**
 * Single Reusable Master Contract Template Builder.
 * Maps live AZRA database records onto every Stitch 5-page template placeholder and conditional block.
 */
const buildMasterContractTemplateData = (contract = {}) => {
  const booking = contract.booking || {};
  const customer = booking.customer || {};
  const quotation = contract.quotation || {};
  const parsedTerms = parseJsonSafe(contract.termsAndConditions);
  const parsedCancel = parseJsonSafe(contract.cancellationPolicy);
  const company = resolveCompanyIdentity(contract, parsedTerms);
  const contractRef = formatContractRef(contract);
  const quoteRef = quotation.reference || `QT-${booking.reference || 'PROPOSAL'}-v${contract.quotationVersion || 1}`;
  const bookingRef = booking.reference || 'Pending';

  const isFuneralSupport = BookingWorkflowService.isFuneralSupportCategory(booking.eventType);
  const refNow = contract.createdAt ? new Date(contract.createdAt) : new Date();
  const deadlineState = booking.preferredDate
    ? BookingWorkflowService.computeContractDeadlineState({ ...contract, booking }, new Date())
    : null;

  const signingDeadlineDisplay = isFuneralSupport
    ? 'Waived (Funeral Support)'
    : deadlineState?.deadlineDayEAT
    ? `${formatDateEAT(deadlineState.deadlineDayEAT)} (EAT)`
    : contract.signingDeadlineAt
    ? `${formatDateEAT(contract.signingDeadlineAt)} (EAT)`
    : 'Event Date - 7 Days';

  const deadlineRuleLabel = isFuneralSupport
    ? 'Dual wet-ink & manual check required'
    : deadlineState?.isOverdue
    ? 'OVERDUE — Executive Administration exception required'
    : deadlineState?.isExceptionApproved
    ? 'Late-signing exception approved by Executive Admin'
    : deadlineState?.isDueToday
    ? 'Due today (Event Date minus 7 calendar days EAT)'
    : 'Event Date minus 7 calendar days (EAT)';

  const coordInfo = company.coordinator || {
    fullName: company.authorizedSignatoryName || 'To Be Assigned',
    roleTitle: 'Assigned Event Coordinator',
    phone: company.phonePrimary,
    email: company.email
  };

  const custAddress = customer.customerProfile?.address
    ? `${customer.customerProfile.address}${customer.customerProfile.city ? `, ${customer.customerProfile.city}` : ''}`
    : '';

  const startStr = formatTimeEAT(booking.startTime);
  const endStr = formatTimeEAT(booking.endTime);
  const setupStr = formatTimeEAT(booking.setupStartTime);
  const teardownStr = formatTimeEAT(booking.teardownEndTime);
  const eventTime = startStr && endStr
    ? `${startStr} – ${endStr} (EAT)`
    : startStr
      ? `${startStr} (EAT)`
      : '';
  const setupWindow = setupStr
    ? `${setupStr}${teardownStr ? ` – ${teardownStr}` : ''} (EAT)`
    : '';
  const eventVenue = [booking.locationName, booking.locationAddress, booking.city].filter(Boolean).join(', ');
  const eventDate = formatDateEAT(booking.preferredDate);

  const services = resolveSelectedServices(contract, parsedTerms, company);

  const overallInclusions = sanitizeBrandText(
    quotation.inclusionsSummary ||
      'Includes strictly the itemized services listed in Schedule A above, assigned coordinator supervision, and scheduled setup/teardown oversight.',
    company
  );
  const generalExclusions = sanitizeBrandText(
    quotation.exclusionsSummary ||
      'Excludes all catalog services not listed in Schedule A, venue security/damage deposits, municipal permits, and unquoted guest increases above +10%.',
    company
  );
  const clientRequirements = sanitizeBrandText(
    quotation.customerRequirements ||
      booking.specialRequirements ||
      'Standard event logistics; no special dietary or accessibility notes specified at booking.',
    company
  );
  const specialConditions = sanitizeBrandText(
    quotation.specialConditions ||
      'All services execute within scheduled Event Hours and Setup/Teardown windows unless amended bilaterally in writing.',
    company
  );

  const subtotal = Number(contract.subtotal || contract.totalAmount || 0);
  const discount = Number(contract.discount || 0);
  const taxAndFees = Number(contract.taxAndFees || 0);
  const totalAmount = Number(contract.totalAmount || 0);
  const initialPayment = Number(contract.initialPaymentAmount || Math.floor(totalAmount * 0.5));
  const finalBalance = Number(contract.finalPaymentAmount || totalAmount - initialPayment);

  const initialPaymentDueDate = isFuneralSupport
    ? booking.expeditedPaymentApproved
      ? 'Expedited Urgent Funeral Schedule (Authorized)'
      : 'Upon signing (Authorized expedited review required)'
    : deadlineState?.deadlineDayEAT
    ? `${formatDateEAT(deadlineState.deadlineDayEAT)} (Event - 7 Days)`
    : '7 Calendar Days Prior to Event Date';
  const finalBalanceDueDate = 'Upon completion of contracted event services';

  // Page 3 Sections 6 & 7 + Cards 8-13 + Section 14
  const azraResponsibilities = [
    {
      lead: 'Dedicated Coordination:',
      body: `Assign ${coordInfo.fullName} as the primary coordinator responsible for pre-event planning and run-of-show management.`
    },
    {
      lead: 'Schedule A Execution:',
      body: 'Deliver all itemized services, equipment, and staffing specified in Schedule A with professional care and industry standards.'
    },
    {
      lead: 'Setup & Teardown Oversight:',
      body: 'Supervise timely mobilization, installation, event-hour execution, and post-event clearance within venue windows.'
    },
    {
      lead: 'Vendor Alignment:',
      body: 'Coordinate AZRA-contracted personnel and sub-vendors to maintain cohesive production quality and schedule discipline.'
    },
    {
      lead: 'Incident Escalation:',
      body: 'Promptly notify the Customer of any operational constraint or venue limitation affecting scheduled delivery.'
    }
  ];

  const customerResponsibilities = [
    {
      lead: 'Accurate Information:',
      body: `Provide complete event details, final guest count (${booking.guestCount || 'TBD'}), and special instructions at least 7 days prior (unless exempted).`
    },
    {
      lead: 'Timely Approvals:',
      body: 'Review and approve production timelines, floor plans, and creative proofs within agreed pre-event milestones.'
    },
    {
      lead: 'Venue Access & Permits:',
      body: `Ensure unobstructed venue access, loading bays, electrical power, and venue-specific permits during ${setupWindow}.`
    },
    {
      lead: 'Payment Compliance:',
      body: 'Remit the initial 50% deposit and final 50% balance strictly in accordance with Section 5 and Section 9.'
    },
    {
      lead: 'Authorized Point of Contact:',
      body: 'Designate an on-site representative authorized to make day-of decisions if the Customer is unavailable.'
    }
  ];

  const commercialTermCards = [
    {
      num: '8',
      title: 'Service Delivery Conditions & Scope',
      light: false,
      body: `This Agreement incorporates the accepted quotation (${quoteRef}) as the sole definition of contracted scope. AZRA is obligated to perform only the services listed in Schedule A. Any verbal request, catalog item, or unquoted service not itemized in Schedule A is excluded unless formalized under Section 11.`
    },
    {
      num: '9',
      title: 'Financial Obligations & Payment',
      light: true,
      body: `All fees are denominated in Ethiopian Birr (ETB). An initial 50% payment (${formatETB(initialPayment)}) is required to lock resources and begin production. The remaining 50% balance (${formatETB(finalBalance)}) is due per Section 5. AZRA reserves the right to suspend mobilization if cleared funds are not received by the due date.`
    },
    {
      num: '10',
      title: 'Venue & Event Responsibilities',
      light: true,
      body: `The Customer is responsible for securing the venue (${eventVenue}), venue rental fees, security/damage deposits, and compliance with venue noise, curfew, and safety rules. AZRA is not liable for delays caused by venue lockouts, power failures, or restricted loading access.`
    },
    {
      num: '11',
      title: 'Amendments & Scope Changes',
      light: false,
      body: 'Any addition, substitution, guest-count increase above 10%, or schedule modification must be requested in writing and confirmed via an amended quotation or written addendum signed by both parties. Price and timeline adjustments apply to all approved changes.'
    },
    {
      num: '12',
      title: 'Service Completion & Handover',
      light: false,
      body: `Services are deemed completed upon conclusion of the event hours (${eventTime}) and completion of teardown. Rental equipment, decor structures, and production gear supplied by AZRA remain AZRA property and must be returned undamaged at handover.`
    },
    {
      num: '13',
      title: 'Third-Party Service Arrangements',
      light: true,
      body: "Where third-party vendors (e.g., venue caterers, external artists, or municipal utilities) are contracted directly by the Customer, AZRA coordinates timelines on a best-effort basis but assumes no financial or performance liability for those third parties' acts or omissions."
    }
  ];

  const privacyClause = {
    title: '14. Privacy, Data Protection & Confidentiality',
    tag: 'Mutual Non-Disclosure',
    body: "Both parties agree to treat commercial pricing, personal identification records, guest lists, and private event details as confidential information, used solely for fulfilling this Agreement and legal compliance. AZRA will not publish identifiable event photography or client details for promotional purposes without the Customer's prior written consent."
  };

  // Page 4 Sections 15-18 + Cancellation Tiers + Conditional Policy 19
  const cancelTiers =
    Array.isArray(parsedCancel?.tiers) && parsedCancel.tiers.length > 0
      ? parsedCancel.tiers
      : Array.isArray(contract.template?.cancellationPolicy?.tiers) && contract.template.cancellationPolicy.tiers.length > 0
      ? contract.template.cancellationPolicy.tiers
      : DEFAULT_CANCELLATION_TIERS;

  const disputeText = sanitizeBrandText(contract.disputeResolution || '', company);

  const reschedulingText = sanitizeBrandText(
    parsedCancel?.reschedulingTerms ||
      contract.template?.cancellationPolicy?.reschedulingTerms ||
      'Requests to postpone or reschedule must be submitted in writing prior to event mobilization. Rescheduling is subject to AZRA team and equipment availability on the new date. Deposits may be transferred once within 90 days; revised vendor or seasonal pricing differences will be quoted for approval.',
    company
  );

  const policyCards = [
    {
      num: '15',
      title: 'Force Majeure',
      light: false,
      body: 'Neither party shall be liable for failure or delay in performance caused by events beyond reasonable control, including natural disasters, severe weather, civil unrest, government directives, or utility blackouts. The affected party must notify the other promptly, and both parties will cooperate in good faith to reschedule under Section 17.'
    },
    {
      num: '16',
      title: 'Cancellation & Refund Policy',
      light: true,
      body: `All cancellations must be submitted in writing. Confirmed third-party vendor commitments, custom fabrication costs, and mobilization expenses already incurred by AZRA are non-refundable. Any refundable balance will be processed within 14 business days (${cancelTiers.map((t) => `${Number(t.refundPercentage)}%`).join(' / ')} staged refund schedule).`
    },
    {
      num: '17',
      title: 'Postponement & Rescheduling',
      light: true,
      body: reschedulingText
    },
    {
      num: '18',
      title: 'Dispute Resolution & Governing Law',
      light: false,
      body: disputeText
    }
  ];

  const hasLateException = Boolean(contract.lateSigningExceptionApproved);
  const hasExpeditedPaymentException = Boolean(booking.expeditedPaymentApproved);
  const hasManagementExceptions = hasLateException || hasExpeditedPaymentException;

  const exceptionNotes = [];
  if (hasLateException) {
    exceptionNotes.push(
      `Late-Signing Exception APPROVED by ${contract.lateSigningExceptionBy?.fullName || 'Executive Administration'}: "${contract.lateSigningExceptionReason || 'Executive override authorized'}"`
    );
  }
  if (hasExpeditedPaymentException) {
    exceptionNotes.push(
      `Expedited 50% Deposit Arrangement APPROVED by ${booking.expeditedPaymentBy?.fullName || coordInfo.fullName}: "${booking.expeditedPaymentReason || 'Urgent arrangement authorized'}"`
    );
  }

  // Page 5 Signatures & Verification State
  const custSig = contract.signatures?.find((s) => s.signerType === 'CUSTOMER');
  const compSig = contract.signatures?.find(
    (s) => s.signerType === 'COMPANY_AUTHORIZED' || s.signerType === 'ADMIN_DIRECTOR'
  );
  const isCustSigned = Boolean(custSig && (contract.status === 'SIGNED' || contract.isFullyExecuted));
  const isCompSigned = Boolean(
    (compSig && (contract.status === 'SIGNED' || contract.isFullyExecuted)) ||
      contract.companySignerName ||
      contract.companySignedAt
  );

  const verificationStatusLabel = contract.isFullyExecuted || contract.status === 'SIGNED'
    ? 'Verified & Executed (SIGNED)'
    : contract.status === 'AWAITING_VERIFICATION'
    ? 'Scan Uploaded — Pending Manual Review'
    : deadlineState?.isOverdue
    ? 'OVERDUE — Pending Admin Exception'
    : isCompSigned
    ? 'AZRA Signed — Awaiting Customer Wet Ink'
    : 'Awaiting AZRA & Customer Physical Signatures';

  // Clauses serialized into immutable snapshot (matches OCR Comparison verbatim!)
  const snapshotClauses = [
    {
      heading: '6. AZRA Responsibilities (Service Provider)',
      body: azraResponsibilities.map((r) => `${r.lead} ${r.body}`).join(' ')
    },
    {
      heading: '7. Customer Responsibilities (Counterparty)',
      body: customerResponsibilities.map((r) => `${r.lead} ${r.body}`).join(' ')
    },
    ...commercialTermCards.map((c) => ({
      heading: `${c.num}. ${c.title}`,
      body: c.body
    })),
    {
      heading: privacyClause.title,
      body: privacyClause.body
    }
  ];

  return {
    A4_W,
    A4_H,
    PX,
    contractRef,
    quoteRef,
    bookingRef,
    issueDate: formatDateEAT(contract.sentAt || contract.createdAt || refNow),
    createdDate: formatDateEAT(booking.createdAt || refNow),
    statusLabel: formatStatusLabel(contract.status, contract.isFullyExecuted),
    signingDeadlineDisplay,
    deadlineRuleLabel,
    company,
    customer: {
      fullName: customer.fullName || 'To Be Completed Upon Signing',
      phone: customer.phone || 'Not Provided',
      email: customer.email || 'Not Provided',
      address: custAddress,
      idOrTin: 'Verified on physical ink execution'
    },
    coordinator: {
      name: coordInfo.fullName,
      role: coordInfo.roleTitle || 'Assigned Event Coordinator',
      phone: coordInfo.phone || company.phonePrimary,
      email: coordInfo.email || company.email
    },
    event: {
      title: booking.title || 'Private Event Celebration',
      category: formatEventCategory(booking.eventType),
      rawEventType: booking.eventType || 'OTHER',
      date: eventDate,
      guestCount: `${booking.guestCount || 'TBD'} Guests`,
      time: eventTime,
      setupWindow,
      venue: eventVenue,
      isFuneralSupport,
      isUrgent: Boolean(booking.isUrgent || isFuneralSupport)
    },
    services,
    overallInclusions,
    generalExclusions,
    clientRequirements,
    specialConditions,
    financials: {
      subtotal,
      discount,
      taxAndFees,
      total: totalAmount,
      initialPayment,
      finalBalance,
      initialPaymentDueDate,
      finalBalanceDueDate
    },
    azraResponsibilities,
    customerResponsibilities,
    commercialTermCards,
    privacyClause,
    policyCards,
    cancelTiers,
    reschedulingText,
    disputeText,
    exceptions: {
      isFuneralSupport,
      hasManagementExceptions,
      urgentNoticeLabel: booking.isUrgent ? 'URGENT (< 7 Days Notice)' : 'Funeral Support Priority',
      approvingOfficer:
        booking.expeditedPaymentBy?.fullName ||
        contract.lateSigningExceptionBy?.fullName ||
        coordInfo.fullName,
      signingArrangement: 'Company signature and stamp assets are embedded; customer wet-ink signature and manual verification are required.',
      verificationRequired: 'Mandatory manual employee verification before service delivery',
      notes: exceptionNotes.join(' | ')
    },
    execution: {
      isCustSigned,
      isCompSigned,
      azraSignatoryName: compSig?.signerName || contract.companySignerName || company.authorizedSignatoryName || '',
      azraSignatoryTitle: contract.companySignerTitle || contract.authorizedSignatureRef?.representativeTitle || company.authorizedSignatoryTitle || '',
      azraSignedDate: compSig?.signedAt ? formatDateEAT(compSig.signedAt) : contract.companySignedAt ? formatDateEAT(contract.companySignedAt) : '',
      companySignAppliedMethod: contract.companySignAppliedMethod || null,
      companySigningMode: contract.companySigningMode || null,
      authorizedSignatureVersion: contract.authorizedSignatureVersion || null,
      customerSignatoryName: custSig?.signerName || customer.fullName || '',
      customerDesignation: 'Contracting Counterparty',
      customerSignedDate: custSig?.signedAt ? formatDateEAT(custSig.signedAt) : '',
      signingLocation: booking.city || '',
      verificationStatusLabel
    },
    amendments: Array.isArray(contract.amendments) ? contract.amendments : [],
    snapshotClauses
  };
};

module.exports = {
  A4_W,
  A4_H,
  PX,
  STITCH_PALETTE,
  parseJsonSafe,
  formatCategory,
  formatDateEAT,
  formatTimeEAT,
  formatETB,
  formatNumberETB,
  formatContractRef,
  formatStatusLabel,
  resolveCompanyIdentity,
  sanitizeBrandText,
  DEFAULT_CANCELLATION_TIERS,
  buildMasterContractTemplateData
};

const { PERMISSIONS, hasPermission } = require('../config/permissions');
const { ROLES } = require('../config/roles');
const { faqs, bookingProcedure } = require('../data/assistantKnowledge');

const CATEGORIES = [
  'PHOTOGRAPHY', 'CATERING', 'DECORATION', 'CLOTHING_RENTAL', 'VENUE',
  'TRANSPORTATION', 'SOUND_LIGHTING', 'ENTERTAINMENT', 'PLANNING_COORDINATION', 'OTHER'
];
const EVENT_TYPES = ['WEDDING', 'SHIMGLINA', 'BIRTHDAY', 'CORPORATE', 'FUNERAL_SUPPORT', 'ANNIVERSARY', 'OTHER'];

const denied = () => ({ ok: false, error: 'You do not have access to that information.' });
const money = (value) => (value == null ? null : String(value));
const asText = (value, max = 180) => String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
const asEnum = (value, allowed) => {
  const next = asText(value, 40).toUpperCase();
  return allowed.includes(next) ? next : null;
};
const asLimit = (value, max = 8) => {
  const next = Number(value);
  if (!Number.isInteger(next) || next < 1) return Math.min(6, max);
  return Math.min(next, max);
};

const bookingScope = (user) => {
  if (!user) return null;
  if (user.role === ROLES.CUSTOMER) return { customerId: user.id };
  if (!hasPermission(user.role, PERMISSIONS.VIEW_ALL_BOOKINGS)) return null;
  if (user.role === ROLES.ADMIN_DIRECTOR) return {};
  return user.branchId ? { branchId: user.branchId } : null;
};

const canSeeMoney = (user) => Boolean(
  user && (
    user.role === ROLES.CUSTOMER
    || hasPermission(user.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS)
    || hasPermission(user.role, PERMISSIONS.PREPARE_QUOTATION)
    || hasPermission(user.role, PERMISSIONS.VERIFY_PAYMENTS)
  )
);

const PROFILES = {
  public: {
    audience: 'public visitor',
    welcome: 'Hello! Welcome to AZRA.',
    subtitle: 'I can help with services, packages, prices, and how booking works.',
    suggestions: [
      { id: 'services', label: 'Explore Our Services', prompt: 'What services does AZRA offer?' },
      { id: 'packages', label: 'View Packages', prompt: 'Show me AZRA packages and prices.' },
      { id: 'booking', label: 'Booking Process', prompt: 'How does AZRA booking work?' }
    ]
  },
  customer: {
    audience: 'customer',
    welcome: 'Hello. I can help with your AZRA events.',
    subtitle: 'Ask about services, your bookings, quotations, payments, or consultations.',
    suggestions: [
      { id: 'bookings', label: 'My Booking Status', prompt: 'What is the status of my bookings?' },
      { id: 'payments', label: 'My Payments', prompt: 'Show my quotations and payments.' },
      { id: 'consultations', label: 'My Consultations', prompt: 'When is my next consultation?' }
    ]
  },
  coordinator: {
    audience: 'coordinator',
    welcome: 'Hello. I can help with your branch events.',
    subtitle: 'Ask about booking requests, consultations, quotations, contracts, and event work.',
    suggestions: [
      { id: 'bookings', label: 'Booking Requests', prompt: 'Which booking requests need attention?' },
      { id: 'consultations', label: 'Consultations', prompt: 'Show upcoming consultations.' },
      { id: 'quotations', label: 'Open Quotations', prompt: 'Which quotations are still open?' }
    ]
  },
  finance: {
    audience: 'finance officer',
    welcome: 'Hello. I can help with AZRA payments.',
    subtitle: 'Ask about verification, receipts, outstanding balances, and financial summaries.',
    suggestions: [
      { id: 'verify', label: 'Payments To Verify', prompt: 'Which payments need verification?' },
      { id: 'balances', label: 'Outstanding Balances', prompt: 'What balances are still outstanding?' },
      { id: 'receipts', label: 'Recent Receipts', prompt: 'Which receipts were issued recently?' }
    ]
  },
  operations: {
    audience: 'operations staff',
    welcome: 'Hello. I can help with your assigned event work.',
    subtitle: 'Ask about your tasks, schedule, and how to prepare.',
    suggestions: [
      { id: 'tasks', label: 'My Tasks', prompt: 'What tasks are assigned to me?' },
      { id: 'schedule', label: 'My Schedule', prompt: 'What is my upcoming event schedule?' },
      { id: 'prepare', label: 'Preparation', prompt: 'How should I prepare for my next event?' }
    ]
  },
  admin: {
    audience: 'admin director',
    welcome: 'Hello. I can help with company-wide AZRA operations.',
    subtitle: 'Ask about branches, employees, bookings, and reports.',
    suggestions: [
      { id: 'branches', label: 'Company Overview', prompt: 'How are branches and bookings looking?' },
      { id: 'employees', label: 'Employees', prompt: 'How many active employees do we have?' },
      { id: 'reports', label: 'Reports', prompt: 'Summarize outstanding payments and bookings.' }
    ]
  },
  employee: {
    audience: 'employee',
    welcome: 'Hello. I can help with public AZRA information.',
    subtitle: 'Ask about services, packages, and how booking works.',
    suggestions: [
      { id: 'services', label: 'Explore Our Services', prompt: 'What services does AZRA offer?' },
      { id: 'packages', label: 'View Packages', prompt: 'Show me AZRA packages and prices.' },
      { id: 'booking', label: 'Booking Process', prompt: 'How does AZRA booking work?' }
    ]
  }
};

const actorKey = (user) => {
  if (!user) return 'public';
  if (user.role === ROLES.CUSTOMER) return 'customer';
  if (user.role === ROLES.COORDINATOR) return 'coordinator';
  if (user.role === ROLES.FINANCE) return 'finance';
  if (user.role === ROLES.STAFF) return 'operations';
  if (user.role === ROLES.ADMIN_DIRECTOR) return 'admin';
  return 'employee';
};

const buildActorProfile = (user) => {
  const key = actorKey(user);
  const profile = PROFILES[key];
  return {
    audience: profile.audience,
    role: user?.role || null,
    branch: user?.branch?.name || null,
    welcome: profile.welcome,
    subtitle: profile.subtitle,
    suggestions: profile.suggestions
  };
};

const declaration = (name, description, properties = {}) => ({
  name,
  description,
  parameters: { type: 'OBJECT', properties }
});

const toolDeclarations = (user) => {
  const tools = [
    declaration('lookup_catalog', 'Look up published AZRA services or packages and their current prices.', {
      kind: { type: 'STRING', description: 'services, packages, or both' },
      category: { type: 'STRING', description: 'Service category enum' },
      eventType: { type: 'STRING', description: 'Package event type enum' },
      detailed: { type: 'BOOLEAN', description: 'True only when the user asks for a full list' }
    }),
    declaration('get_company_info', 'Get AZRA contact details, payment policy percents, lead time, and booking steps.')
  ];
  if (bookingScope(user)) {
    tools.push(declaration('list_bookings', 'List bookings the signed-in person is allowed to see.', {
      reference: { type: 'STRING', description: 'Optional EVT reference' }
    }));
  }
  if (user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.MANAGE_CONSULTATIONS)) {
    tools.push(declaration('list_consultations', 'List consultations the signed-in person is allowed to see.'));
  }
  if (user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.PREPARE_QUOTATION) || hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS)) {
    tools.push(declaration('list_quotations', 'List quotations in the signed-in person scope.', {
      status: { type: 'STRING' }
    }));
  }
  if (user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.PREPARE_QUOTATION) || hasPermission(user?.role, PERMISSIONS.SIGN_COMPANY_CONTRACT) || hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS)) {
    tools.push(declaration('list_contracts', 'List contract status for bookings in scope. Do not use this to verify a signed scan.'));
  }
  if (user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.VERIFY_PAYMENTS) || hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS)) {
    tools.push(declaration('list_payments', 'List payments in the signed-in person scope.', {
      status: { type: 'STRING' }
    }));
  }
  if (user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.ISSUE_RECEIPTS) || hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS)) {
    tools.push(declaration('list_receipts', 'List receipts in the signed-in person scope.'));
  }
  if (hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS)) {
    tools.push(declaration('finance_summary', 'Count outstanding bookings and payments waiting for review in scope.'));
  }
  if (hasPermission(user?.role, PERMISSIONS.UPDATE_ASSIGNED_TASKS) || hasPermission(user?.role, PERMISSIONS.MANAGE_TASKS)) {
    tools.push(declaration('list_tasks', 'List event tasks the signed-in person is allowed to see.'));
    tools.push(declaration('list_schedule', 'List upcoming staff assignments or event dates in scope.'));
  }
  if (user?.role === ROLES.ADMIN_DIRECTOR) {
    tools.push(declaration('company_overview', 'Count branches, active employees, and bookings for the whole company.'));
  }
  return tools;
};

const lookupCatalog = async (db, args = {}) => {
  const kind = asText(args.kind || 'both', 20).toLowerCase();
  const detailed = args.detailed === true;
  const category = asEnum(args.category, CATEGORIES);
  const eventType = asEnum(args.eventType, EVENT_TYPES);
  const take = asLimit(args.limit, detailed ? 12 : 8);
  const result = {};
  if (kind !== 'packages') {
    const services = await db.service.findMany({
      where: { isPublished: true, ...(category ? { category } : {}) },
      select: {
        name: true,
        category: true,
        ...(detailed || category ? { description: true, startingPrice: true, currency: true } : { startingPrice: true, currency: true })
      },
      orderBy: { name: 'asc' },
      take
    });
    result.services = services.map((service) => ({
      name: asText(service.name, 100),
      category: service.category,
      ...(service.description ? { description: asText(service.description, 160) } : {}),
      startingPrice: money(service.startingPrice),
      currency: service.currency
    }));
  }
  if (kind !== 'services') {
    const packages = await db.package.findMany({
      where: { isPublished: true, ...(eventType ? { eventType } : {}) },
      select: {
        name: true,
        eventType: true,
        price: true,
        currency: true,
        ...(detailed || eventType ? { description: true, guestCapacityMin: true, guestCapacityMax: true } : {})
      },
      orderBy: { price: 'asc' },
      take
    });
    result.packages = packages.map((item) => ({
      name: asText(item.name, 100),
      eventType: item.eventType,
      price: money(item.price),
      currency: item.currency,
      ...(item.description ? { description: asText(item.description, 160) } : {}),
      ...(item.guestCapacityMin != null ? { guestCapacityMin: item.guestCapacityMin, guestCapacityMax: item.guestCapacityMax } : {})
    }));
  }
  return { ok: true, ...result };
};

const getCompanyInfo = async (db) => {
  const settings = await db.companySettings.findFirst({
    select: {
      companyName: true,
      defaultCurrency: true,
      initialPaymentPercent: true,
      finalPaymentPercent: true,
      standardLeadTimeDays: true,
      businessHours: true,
      contactEmail: true,
      contactPhone: true,
      officeAddress: true
    }
  });
  return {
    ok: true,
    company: settings,
    bookingSteps: bookingProcedure,
    faqs: faqs.slice(0, 4).map((item) => ({ question: item.question, answer: item.answer }))
  };
};

const listBookings = async (db, user, args = {}) => {
  const scope = bookingScope(user);
  if (!scope) return denied();
  const reference = asText(args.reference, 50).toUpperCase();
  const showMoney = user.role === ROLES.CUSTOMER || hasPermission(user.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS);
  const bookings = await db.booking.findMany({
    where: {
      ...scope,
      isTestBooking: false,
      ...(reference ? { reference } : {})
    },
    select: {
      reference: true,
      title: true,
      eventType: true,
      preferredDate: true,
      city: true,
      status: true,
      eventStatus: true,
      paymentPosition: true,
      guestCount: true,
      package: { select: { name: true, ...(showMoney ? { price: true, currency: true } : {}) } },
      ...(user.role === ROLES.CUSTOMER ? {} : { customer: { select: { fullName: true } } })
    },
    orderBy: { preferredDate: 'desc' },
    take: reference ? 1 : 6
  });
  return {
    ok: true,
    bookings: bookings.map((booking) => ({
      ...booking,
      package: booking.package
        ? { ...booking.package, ...(booking.package.price != null ? { price: money(booking.package.price) } : {}) }
        : null
    }))
  };
};

const bookingRelationScope = (user) => {
  const scope = bookingScope(user);
  if (!scope) return null;
  if (scope.customerId) return { booking: { customerId: scope.customerId, isTestBooking: false } };
  if (scope.branchId) return { booking: { branchId: scope.branchId, isTestBooking: false } };
  return { booking: { isTestBooking: false } };
};

const listConsultations = async (db, user) => {
  const allowed = user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.MANAGE_CONSULTATIONS);
  if (!allowed) return denied();
  const where = user.role === ROLES.CUSTOMER
    ? { customerId: user.id }
    : (user.role === ROLES.ADMIN_DIRECTOR
      ? {}
      : (user.branchId ? { booking: { branchId: user.branchId, isTestBooking: false } } : null));
  if (!where) return denied();
  const showInternal = hasPermission(user.role, PERMISSIONS.VIEW_INTERNAL_NOTES);
  const rows = await db.consultationAppointment.findMany({
    where,
    select: {
      status: true,
      method: true,
      scheduledStartTime: true,
      booking: { select: { reference: true, eventType: true } },
      ...(showInternal ? { internalNotes: true } : { customerVisibleNotes: true })
    },
    orderBy: { scheduledStartTime: 'asc' },
    take: 6
  });
  return {
    ok: true,
    consultations: rows.map((row) => ({
      ...row,
      internalNotes: row.internalNotes ? asText(row.internalNotes, 180) : undefined,
      customerVisibleNotes: row.customerVisibleNotes ? asText(row.customerVisibleNotes, 180) : undefined
    }))
  };
};

const listQuotations = async (db, user, args = {}) => {
  const where = bookingRelationScope(user);
  const allowed = user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.PREPARE_QUOTATION) || hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS);
  if (!where || !allowed) return denied();
  const status = asEnum(args.status, ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'CHANGE_REQUESTED', 'EXPIRED', 'SUPERSEDED']);
  const showMoney = canSeeMoney(user);
  const rows = await db.quotation.findMany({
    where: { ...where, ...(status ? { status } : {}) },
    select: {
      reference: true,
      version: true,
      status: true,
      currency: true,
      ...(showMoney ? { totalAmount: true, initialPaymentRequired: true, finalPaymentDue: true } : {}),
      booking: { select: { reference: true } }
    },
    orderBy: { version: 'desc' },
    take: 6
  });
  return {
    ok: true,
    quotations: rows.map((row) => ({
      ...row,
      totalAmount: money(row.totalAmount),
      initialPaymentRequired: money(row.initialPaymentRequired),
      finalPaymentDue: money(row.finalPaymentDue)
    }))
  };
};

const listContracts = async (db, user) => {
  const where = bookingRelationScope(user);
  const allowed = user?.role === ROLES.CUSTOMER
    || hasPermission(user?.role, PERMISSIONS.PREPARE_QUOTATION)
    || hasPermission(user?.role, PERMISSIONS.SIGN_COMPANY_CONTRACT)
    || hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS);
  if (!where || !allowed) return denied();
  const showMoney = canSeeMoney(user);
  const rows = await db.contract.findMany({
    where: { ...where, status: { not: 'CANCELLED' } },
    select: {
      contractCode: true,
      version: true,
      status: true,
      currency: true,
      ...(showMoney ? { totalAmount: true } : {}),
      booking: { select: { reference: true } }
    },
    orderBy: { version: 'desc' },
    take: 6
  });
  return {
    ok: true,
    contracts: rows.map((row) => ({ ...row, totalAmount: money(row.totalAmount) }))
  };
};

const listPayments = async (db, user, args = {}) => {
  const where = bookingRelationScope(user);
  const allowed = user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.VERIFY_PAYMENTS) || hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS);
  if (!where || !allowed) return denied();
  const status = asEnum(args.status, ['SUBMITTED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'VOIDED', 'PENDING', 'FAILED', 'CANCELLED']);
  const rows = await db.payment.findMany({
    where: { ...where, ...(status ? { status } : {}) },
    select: {
      amount: true,
      currency: true,
      paymentType: true,
      paymentMethod: true,
      status: true,
      paymentDate: true,
      booking: { select: { reference: true, paymentPosition: true } }
    },
    orderBy: { paymentDate: 'desc' },
    take: 8
  });
  return { ok: true, payments: rows.map((row) => ({ ...row, amount: money(row.amount) })) };
};

const listReceipts = async (db, user) => {
  const where = bookingRelationScope(user);
  const allowed = user?.role === ROLES.CUSTOMER || hasPermission(user?.role, PERMISSIONS.ISSUE_RECEIPTS) || hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS);
  if (!where || !allowed) return denied();
  const rows = await db.receipt.findMany({
    where,
    select: {
      receiptNumber: true,
      amount: true,
      currency: true,
      issuedAt: true,
      booking: { select: { reference: true } }
    },
    orderBy: { issuedAt: 'desc' },
    take: 8
  });
  return { ok: true, receipts: rows.map((row) => ({ ...row, amount: money(row.amount) })) };
};

const financeSummary = async (db, user) => {
  if (!hasPermission(user?.role, PERMISSIONS.VIEW_FINANCIAL_REPORTS)) return denied();
  const scope = bookingScope(user);
  if (!scope) return denied();
  const bookingWhere = { ...scope, isTestBooking: false };
  const [outstanding, awaitingReview] = await Promise.all([
    db.booking.count({
      where: { ...bookingWhere, paymentPosition: { in: ['UNPAID', 'PARTIALLY_PAID', 'BALANCE_OUTSTANDING'] } }
    }),
    db.payment.count({
      where: {
        status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'] },
        booking: scope.customerId
          ? { customerId: scope.customerId, isTestBooking: false }
          : (scope.branchId ? { branchId: scope.branchId, isTestBooking: false } : { isTestBooking: false })
      }
    })
  ]);
  return { ok: true, outstandingBookings: outstanding, paymentsAwaitingReview: awaitingReview };
};

const listTasks = async (db, user) => {
  if (hasPermission(user?.role, PERMISSIONS.UPDATE_ASSIGNED_TASKS) && !hasPermission(user?.role, PERMISSIONS.MANAGE_TASKS)) {
    const rows = await db.staffTask.findMany({
      where: { assignedStaffId: user.id },
      select: {
        title: true,
        status: true,
        priority: true,
        dueDate: true,
        booking: { select: { reference: true, preferredDate: true, city: true, eventType: true } }
      },
      orderBy: { dueDate: 'asc' },
      take: 8
    });
    return { ok: true, tasks: rows };
  }
  if (!hasPermission(user?.role, PERMISSIONS.MANAGE_TASKS)) return denied();
  const scope = bookingScope(user);
  if (!scope) return denied();
  const rows = await db.staffTask.findMany({
    where: { booking: { ...scope, isTestBooking: false } },
    select: {
      title: true,
      status: true,
      priority: true,
      dueDate: true,
      booking: { select: { reference: true, preferredDate: true, eventType: true } }
    },
    orderBy: { dueDate: 'asc' },
    take: 8
  });
  return { ok: true, tasks: rows };
};

const listSchedule = async (db, user) => {
  if (hasPermission(user?.role, PERMISSIONS.UPDATE_ASSIGNED_TASKS) && !hasPermission(user?.role, PERMISSIONS.MANAGE_TASKS)) {
    const rows = await db.staffAssignment.findMany({
      where: { staffId: user.id },
      select: {
        role: true,
        startTime: true,
        endTime: true,
        location: true,
        status: true,
        booking: { select: { reference: true, eventType: true, city: true } }
      },
      orderBy: { startTime: 'asc' },
      take: 8
    });
    return { ok: true, assignments: rows };
  }
  const scope = bookingScope(user);
  if (!scope || !hasPermission(user?.role, PERMISSIONS.MANAGE_TASKS)) return denied();
  const rows = await db.booking.findMany({
    where: { ...scope, isTestBooking: false, eventStatus: { not: 'CANCELLED' } },
    select: { reference: true, title: true, eventType: true, preferredDate: true, city: true, status: true, eventStatus: true },
    orderBy: { preferredDate: 'asc' },
    take: 8
  });
  return { ok: true, events: rows };
};

const companyOverview = async (db, user) => {
  if (user?.role !== ROLES.ADMIN_DIRECTOR) return denied();
  const [branches, employees, bookings] = await Promise.all([
    db.branch.findMany({ where: { isActive: true }, select: { name: true, code: true }, take: 12 }),
    db.user.groupBy({
      by: ['role'],
      where: { status: 'ACTIVE', role: { not: ROLES.CUSTOMER } },
      _count: { _all: true }
    }),
    db.booking.count({ where: { isTestBooking: false } })
  ]);
  return {
    ok: true,
    activeBranches: branches,
    activeEmployees: employees.map((row) => ({ role: row.role, count: row._count?._all || 0 })),
    bookings
  };
};

const HANDLERS = {
  lookup_catalog: (db, _user, args) => lookupCatalog(db, args),
  get_company_info: (db) => getCompanyInfo(db),
  list_bookings: (db, user, args) => listBookings(db, user, args),
  list_consultations: (db, user) => listConsultations(db, user),
  list_quotations: (db, user, args) => listQuotations(db, user, args),
  list_contracts: (db, user) => listContracts(db, user),
  list_payments: (db, user, args) => listPayments(db, user, args),
  list_receipts: (db, user) => listReceipts(db, user),
  finance_summary: (db, user) => financeSummary(db, user),
  list_tasks: (db, user) => listTasks(db, user),
  list_schedule: (db, user) => listSchedule(db, user),
  company_overview: (db, user) => companyOverview(db, user)
};

const executeAssistantTool = async (db, user, call) => {
  const name = asText(call?.name, 60);
  const handler = HANDLERS[name];
  const response = handler ? await handler(db, user, call?.args || {}) : denied();
  return { name: name || 'unknown', response };
};

const EVENT_TERMS = [
  ['WEDDING', 'wedding'],
  ['SHIMGLINA', 'shimglina'],
  ['BIRTHDAY', 'birthday'],
  ['CORPORATE', 'corporate'],
  ['FUNERAL_SUPPORT', 'funeral'],
  ['CONCERT', 'concert'],
  ['GRADUATION', 'graduation'],
  ['ENGAGEMENT', 'engagement'],
  ['ANNIVERSARY', 'anniversary'],
  ['BABY_SHOWER', 'baby shower'],
  ['HOUSEWARMING', 'housewarming'],
  ['HOLIDAY_SEASONAL', 'holiday']
];
const CATEGORY_TERMS = [
  ['PLANNING_COORDINATION', 'planning'],
  ['DECORATION', 'decor'],
  ['CATERING', 'cater'],
  ['PHOTOGRAPHY', 'photo'],
  ['VENUE', 'venue'],
  ['ENTERTAINMENT', 'entertain'],
  ['SOUND_LIGHTING', 'lighting'],
  ['TRANSPORTATION', 'transport'],
  ['CLOTHING_RENTAL', 'clothing']
];

const planToolCalls = (message, user) => {
  const allowed = new Set(toolDeclarations(user).map((tool) => tool.name));
  const text = String(message || '').toLowerCase();
  const calls = [];
  const add = (name, args = {}) => {
    if (!allowed.has(name) || calls.length >= 2) return;
    calls.push({ name, args });
  };
  const detailed = /\b(every|all|full list|list all|detailed list|complete list)\b/i.test(text);
  if (/\b(service|services|package|packages|price|prices|offer|offers)\b/.test(text)) {
    const wantsPackages = /\bpackage/.test(text);
    const wantsServices = /\bservice/.test(text);
    const eventType = EVENT_TERMS.find(([, term]) => text.includes(term))?.[0];
    const category = CATEGORY_TERMS.find(([, term]) => text.includes(term))?.[0];
    add('lookup_catalog', {
      kind: wantsPackages && !wantsServices ? 'packages' : (wantsServices && !wantsPackages ? 'services' : 'both'),
      ...(eventType ? { eventType } : {}),
      ...(category ? { category } : {}),
      ...(detailed ? { detailed: true } : {})
    });
  }
  if (/\b(booking|bookings|event status)\b/.test(text) || /\bEVT-[A-Z0-9-]+\b/i.test(message)) {
    const reference = String(message).match(/\bEVT-[A-Z0-9-]+\b/i)?.[0]?.toUpperCase();
    add('list_bookings', reference ? { reference } : {});
  }
  if (/\b(consultation|appointment)\b/.test(text)) add('list_consultations');
  if (/\b(quotation|quote)\b/.test(text)) add('list_quotations');
  if (/\bcontract\b/.test(text)) add('list_contracts');
  if (/\b(payment|payments|balance|outstanding)\b/.test(text)) {
    add(allowed.has('finance_summary') ? 'finance_summary' : 'list_payments');
  }
  if (/\breceipt/.test(text)) add('list_receipts');
  if (/\b(task|tasks|prepare)\b/.test(text)) add('list_tasks');
  if (/\b(schedule|assigned)\b/.test(text)) add('list_schedule');
  if (/\b(branch|branches|employee|employees|company-wide|overview)\b/.test(text)) add('company_overview');
  if (/\b(how (do|does|to)|booking process|contact|lead time|business hours)\b/.test(text)) add('get_company_info');
  return calls;
};

const toolCacheKey = (call) => `${call?.name || ''}:${JSON.stringify(call?.args || {})}`;

const roleInstruction = (user) => {
  const profile = buildActorProfile(user);
  return `The signed-in actor is ${profile.audience}${profile.branch ? ` at ${profile.branch}` : ''}. Use only tools offered for this actor. Public visitors get general company information only.`;
};

module.exports = {
  buildActorProfile,
  toolDeclarations,
  executeAssistantTool,
  planToolCalls,
  toolCacheKey,
  roleInstruction,
  bookingScope
};

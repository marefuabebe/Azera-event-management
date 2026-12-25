import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ChevronRight,
  Sparkles,
  Check,
  CheckSquare,
  Square,
  Sliders,
  X,
  ShieldCheck,
  Calendar,
  Layers,
  FileCheck2,
  Clock
} from 'lucide-react';
import SectionBadge from '../components/common/SectionBadge';
import BookingModal from '../components/booking/BookingModal';
import { EVENT_CATEGORIES, getCategoryById } from '../data/eventCategoriesData';
import { useAuth } from '../context/AuthContext';
import { isCustomerEmailUnverified } from '../utils/emailVerification';
import {
  savePendingBooking,
  getPendingBooking,
  hasPendingBooking
} from '../utils/pendingBookingStorage';

export default function ServicesPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeCategoryModal, setActiveCategoryModal] = useState(null);
  const [modalSelectedServiceIds, setModalSelectedServiceIds] = useState([]);
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [bookingInitialCategory, setBookingInitialCategory] = useState('WEDDING');
  const [bookingInitialServices, setBookingInitialServices] = useState([]);

  // Auto-restore booking modal if returning from auth or email verification
  useEffect(() => {
    const action = searchParams.get('action');
    const pending = getPendingBooking();
    if (action === 'booking' && pending && user && !isCustomerEmailUnverified(user)) {
      if (pending?.categoryId || pending?.eventType) {
        setBookingInitialCategory(pending.eventType || pending.categoryId);
      }
      if (Array.isArray(pending?.selectedServiceIds) && pending.selectedServiceIds.length > 0) {
        setBookingInitialServices(pending.selectedServiceIds);
      }
      setIsBookingOpen(true);
    }
  }, [searchParams, user]);

  // Open the Category Services Inspector Modal
  const handleOpenCategoryDetails = (category) => {
    setActiveCategoryModal(category);
    // Default to all services selected initially or popular ones
    setModalSelectedServiceIds(category.services.map((s) => s.id));
  };

  const handleToggleService = (serviceId) => {
    setModalSelectedServiceIds((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId]
    );
  };

  const handleSelectAllModalServices = () => {
    if (activeCategoryModal) {
      setModalSelectedServiceIds(activeCategoryModal.services.map((s) => s.id));
    }
  };

  const handleClearModalServices = () => {
    setModalSelectedServiceIds([]);
  };

  // Launch the booking modal with specific category and preselected services
  const handleProceedToBooking = (category, serviceIds = []) => {
    setBookingInitialCategory(category.eventType || category.id);
    setBookingInitialServices(serviceIds);
    setActiveCategoryModal(null);
    setIsBookingOpen(true);
  };

  // Direct quick booking button from card
  const handleQuickBookCategory = (category) => {
    const serviceIds = category.services.map((s) => s.id);
    setBookingInitialCategory(category.eventType || category.id);
    setBookingInitialServices(serviceIds);
    setIsBookingOpen(true);
  };

  // Calculate total for currently inspected modal services
  const modalSelectedTotal = activeCategoryModal
    ? activeCategoryModal.services
        .filter((s) => modalSelectedServiceIds.includes(s.id))
        .reduce((sum, s) => sum + (s.estimatedPrice || 0), 0)
    : 0;

  return (
    <main className="flex-1 bg-[#F7F2EC] text-[#211D1B]">
      {/* =========================================================================
          1. HERO SECTION: Curated Event Services for Every Milestone
          Matched to Home/Packages Hero Architecture: Full-Height Right Visual Panel
         ========================================================================= */}
      <section className="relative overflow-hidden bg-[#F7F2EC] text-[#211D1B] min-h-[85vh] lg:min-h-[580px] xl:min-h-[640px] flex items-center">
        {/* Full-height right side image panel matching Home page hero architecture */}
        <div className="hidden lg:block absolute inset-y-0 right-0 w-[48%] xl:w-[50%] z-0 p-4 lg:py-6 lg:pr-6 xl:pr-10 pointer-events-none">
          <div className="relative h-full w-full overflow-hidden rounded-tl-[180px] sm:rounded-tl-[240px] lg:rounded-tl-[280px] rounded-tr-[28px] rounded-br-[28px] rounded-bl-[28px] shadow-[0_24px_55px_rgba(33,29,27,0.13)] border border-[#E8DDD3]/90 bg-[#FFFDFC]">
            <img
              src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1600&q=85"
              alt="An artfully curated banquet and celebration venue by Azera"
              className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
              style={{ objectPosition: 'center 46%' }}
              fetchPriority="high"
            />
            {/* Subtle natural gradient to blend edges */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />

            {/* Floating modular service badge - matching Home page hero */}
            <div className="absolute bottom-6 left-6 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-2xl shadow-[0_16px_36px_rgba(33,29,27,0.12)] border border-[#E8DDD3] px-5 py-3.5 flex items-center gap-3.5">
              <div className="flex -space-x-2">
                <span className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] bg-[#FCECE8] flex items-center justify-center text-xs font-bold text-[#C85F58]">12</span>
                <span className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] bg-[#211D1B] flex items-center justify-center text-xs font-bold text-white">70+</span>
              </div>
              <div className="flex flex-col">
                <p className="text-xs font-bold text-[#211D1B]">12 Categories • 70+ Services</p>
                <p className="text-[11px] text-[#756B65]">Select 1, Several or All</p>
              </div>
            </div>
          </div>
        </div>

        {/* Content panel - left side matching Home page layout */}
        <div className="relative z-10 mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-16 w-full">
          <div className="grid lg:grid-cols-[1.08fr_0.92fr] lg:gap-0 items-center">
            <div className="max-w-[640px] lg:pr-10 text-center lg:text-left mx-auto lg:mx-0">
              <div className="mb-3.5 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#C85F58] justify-center lg:justify-start">
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
                <span>12 EVENT CATEGORIES &amp; BESPOKE SERVICES</span>
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
              </div>

              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] xl:text-[62px] font-normal leading-[1.0] text-[#211D1B] tracking-tight">
                Curated Event Services <br />
                <span className="italic font-normal text-[#C85F58]">for Every Milestone</span>
              </h1>

              <p className="mt-5 max-w-[580px] text-base leading-relaxed text-[#756B65] sm:text-lg mx-auto lg:mx-0">
                Azera provides 12 distinct event disciplines across Ethiopia with total modular freedom. Select only the services you need: catering, floral design, sound, photography, or turnkey coordination.
                <span className="mt-2 block text-[#211D1B]/80 font-medium">Your customized quotation and contract will reflect only your chosen services.</span>
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center lg:justify-start gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setBookingInitialCategory('WEDDING');
                    setBookingInitialServices([]);
                    setIsBookingOpen(true);
                  }}
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-[#C85F58] px-8 text-sm font-semibold text-white shadow-[0_12px_24px_rgba(200,95,88,0.22)] transition-all duration-200 hover:bg-[#B8524B] hover:shadow-[0_16px_32px_rgba(200,95,88,0.3)] cursor-pointer"
                >
                  <span>Plan Your Event</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>

                <a
                  href="#event-categories"
                  className="inline-flex h-12 items-center gap-1.5 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] px-6 text-sm font-semibold text-[#211D1B] transition-all duration-200 hover:border-[#C85F58]/40 hover:bg-[#F7F2EC] hover:shadow-[0_4px_12px_rgba(33,29,27,0.06)] cursor-pointer"
                >
                  <span>Browse 12 Categories</span>
                  <ChevronRight className="h-4 w-4 text-[#756B65]" />
                </a>
              </div>

              {/* Mobile Hero Image - Displayed under the hero text on mobile/tablet view */}
              <div className="relative mx-auto mt-8 h-[310px] w-full max-w-[620px] sm:h-[390px] lg:hidden">
                <div className="h-full w-full overflow-hidden rounded-tl-[140px] sm:rounded-tl-[180px] rounded-tr-[24px] rounded-b-[24px] border border-[#E8DDD3] shadow-[0_18px_42px_rgba(33,29,27,0.1)] bg-[#FFFDFC]">
                  <img
                    src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1600&q=85"
                    alt="An artfully curated banquet and celebration venue by Azera"
                    className="h-full w-full object-cover"
                    style={{ objectPosition: 'center 46%' }}
                  />
                </div>

                {/* Mobile floating modular badge */}
                <div className="absolute bottom-4 left-4 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-xl border border-[#E8DDD3] px-3.5 py-2.5 shadow-md flex items-center gap-3">
                  <div className="flex -space-x-1.5">
                    <span className="h-7 w-7 rounded-full border-2 border-white bg-[#FCECE8] flex items-center justify-center text-[10px] font-bold text-[#C85F58]">12</span>
                    <span className="h-7 w-7 rounded-full border-2 border-white bg-[#211D1B] flex items-center justify-center text-[10px] font-bold text-white">70+</span>
                  </div>
                  <div className="flex flex-col">
                    <p className="text-xs font-bold text-[#211D1B]">12 Categories • 70+ Services</p>
                    <p className="text-[10px] text-[#756B65]">Select 1, Several or All</p>
                  </div>
                </div>
              </div>

              {/* 3 Core Highlights (matches Home Page Hero) */}
              <ul className="mt-8 grid w-full max-w-[560px] gap-3 border-t border-[#E8DDD3] pt-5 sm:grid-cols-3 mx-auto lg:mx-0 text-left">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Modular Freedom
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Pick Exact Needs
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Custom Quotes
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Pay Only for Choices
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Full Coordination
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Dedicated Concierge
                    </span>
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          2. MODULAR FREEDOM ARCHITECTURAL BANNER (User requirement explainer)
         ========================================================================= */}
      <section className="border-t border-[#E8DDD3] bg-[#FFFDFC] py-8 sm:py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 rounded-2xl border border-[#E8DDD3] bg-[#F7F2EC]/70 p-6 sm:p-7">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#C85F58]/10 text-[#C85F58]">
                <Layers className="h-5 w-5" strokeWidth={2} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#211D1B]">Select 1, Several, or All</h4>
                <p className="mt-1 text-xs leading-relaxed text-[#756B65]">
                  You are never forced into fixed vendor bundles. Pick only the exact services your celebration requires.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#C85F58]/10 text-[#C85F58]">
                <FileCheck2 className="h-5 w-5" strokeWidth={2} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#211D1B]">Tailored Quotation &amp; Contract</h4>
                <p className="mt-1 text-xs leading-relaxed text-[#756B65]">
                  E.g., booking a Corporate Event? Select only Catering &amp; Venue Arrangement. Your legal contract covers only those agreed items.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#C85F58]/10 text-[#C85F58]">
                <ShieldCheck className="h-5 w-5" strokeWidth={2} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#211D1B]">50% Verified Deposit Protection</h4>
                <p className="mt-1 text-xs leading-relaxed text-[#756B65]">
                  Transparent stage payments with zero hidden fees. Your schedule is locked upon receipt of initial 50% deposit.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          3. 12 EVENT CATEGORIES SHOWCASE
         ========================================================================= */}
      <section id="event-categories" className="py-16 sm:py-20 lg:py-24" aria-labelledby="event-categories-heading">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-12 text-center">
            <SectionBadge className="mb-3">Our 12 Event Categories</SectionBadge>
            <h2 id="event-categories-heading" className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal leading-tight tracking-tight text-[#211D1B]">
              Choose Your Category &amp; <span className="italic text-[#C85F58]">Select Services</span>
            </h2>
            <p className="mt-2.5 max-w-2xl mx-auto text-sm sm:text-base leading-relaxed text-[#756B65]">
              Click any category to explore its dedicated selectable services, customize your lineup, and request an immediate tailored quotation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 gap-6 sm:gap-7">
            {EVENT_CATEGORIES.map((category, index) => {
              const Icon = category.icon;
              const serviceCount = category.services.length;

              return (
                <div
                  key={category.id}
                  className="group relative flex flex-col justify-between overflow-hidden rounded-[24px] border border-[#E8DDD3] bg-[#FFFDFC] shadow-[0_10px_28px_rgba(33,29,27,0.04)] transition-all duration-300 hover:-translate-y-1 hover:border-[#C85F58]/40 hover:shadow-[0_20px_40px_rgba(33,29,27,0.08)]"
                >
                  <div>
                    {/* Visual Photo Header */}
                    <div className="relative aspect-[16/10] overflow-hidden bg-[#E8DDD3]/40">
                      <img
                        src={category.image}
                        alt={category.title}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#211D1B]/50 via-transparent to-transparent" />

                      {/* Category Icon Badge */}
                      <span className="absolute top-4 left-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/80 bg-[#FFFDFC]/95 text-[#C85F58] shadow-xs backdrop-blur-sm">
                        <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                      </span>

                      {/* Number Index */}
                      <span className="absolute top-4 right-4 rounded-full bg-[#211D1B]/60 backdrop-blur-sm px-2.5 py-1 text-[11px] font-bold text-white font-mono">
                        {String(index + 1).padStart(2, '0')}
                      </span>

                      {/* Services Counter Pill */}
                      <div className="absolute bottom-3 left-4 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-[#C85F58] shadow-xs border border-[#E8DDD3]/80">
                        {serviceCount} Selectable Services
                      </div>
                    </div>

                    {/* Content */}
                    <div className="p-6">
                      <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#C85F58]">
                        {category.subtitle}
                      </div>
                      <h3 className="mt-1 font-serif text-2xl font-normal text-[#211D1B] group-hover:text-[#C85F58] transition-colors">
                        {category.title}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-[#756B65] line-clamp-2">
                        {category.description}
                      </p>

                      {/* Services Preview Tags */}
                      <div className="mt-4 pt-3.5 border-t border-[#E8DDD3]/60">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                          Available Services:
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {category.services.slice(0, 4).map((s) => (
                            <span
                              key={s.id}
                              className="rounded-md bg-[#F7F2EC] px-2 py-0.5 text-[10.5px] font-medium text-[#211D1B] border border-[#E8DDD3]/80"
                            >
                              {s.name}
                            </span>
                          ))}
                          {category.services.length > 4 && (
                            <span className="rounded-md bg-[#FCECE8] px-2 py-0.5 text-[10.5px] font-bold text-[#C85F58]">
                              +{category.services.length - 4} more
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="p-6 pt-0 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenCategoryDetails(category)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] py-2.5 px-4 text-xs font-semibold text-[#211D1B] transition-all hover:border-[#C85F58] hover:text-[#C85F58] hover:bg-[#FCECE8]/30 cursor-pointer"
                    >
                      <Sliders className="h-3.5 w-3.5 text-[#C85F58]" />
                      <span>Select Services</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickBookCategory(category)}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#C85F58] text-white shadow-xs transition-transform hover:scale-105 hover:bg-[#B8524B] cursor-pointer"
                      title={`Book ${category.title}`}
                      aria-label={`Book ${category.title}`}
                    >
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =========================================================================
          4. CATEGORY SERVICES INSPECTOR MODAL
         ========================================================================= */}
      {activeCategoryModal && (
        <div
          onClick={() => setActiveCategoryModal(null)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl w-full bg-[#FFFDFC] rounded-[24px] shadow-2xl border border-[#E8DDD3] overflow-hidden my-8 animate-zoom-in max-h-[90vh] flex flex-col"
          >
            {/* Modal Header */}
            <div className="bg-[#C85F58] p-6 text-white relative shrink-0">
              <button
                onClick={() => setActiveCategoryModal(null)}
                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 mb-1">
                <Sparkles className="w-4 h-4 text-[#E8B5A6]" />
                <span className="text-[11px] font-bold tracking-wider uppercase text-[#E8B5A6]">
                  Selectable Category Services
                </span>
              </div>
              <h3 className="font-serif text-2xl font-normal text-white">
                {activeCategoryModal.title} Services
              </h3>
              <p className="text-xs text-white/85 mt-1 leading-relaxed">
                Check only the services you require. You can pick 1, multiple, or all. Your official quotation will reflect this tailored selection.
              </p>
            </div>

            {/* Modal Body: Services List */}
            <div className="p-6 overflow-y-auto space-y-4">
              <div className="flex items-center justify-between border-b border-[#E8DDD3] pb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#211D1B]">
                    {modalSelectedServiceIds.length} of {activeCategoryModal.services.length} services selected
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleSelectAllModalServices}
                    className="text-xs font-semibold text-[#C85F58] hover:text-[#B8524B] underline cursor-pointer"
                  >
                    Select All
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={handleClearModalServices}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 underline cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
                {activeCategoryModal.services.map((service) => {
                  const isChecked = modalSelectedServiceIds.includes(service.id);
                  const isCoordination = service.serviceType === 'COORDINATION';
                  return (
                    <div
                      key={service.id}
                      onClick={() => handleToggleService(service.id)}
                      className={`p-3.5 rounded-2xl border text-left transition-all duration-150 cursor-pointer flex items-start gap-3 select-none ${
                        isChecked
                          ? 'bg-[#FFFDFC] border-2 border-[#C85F58] shadow-sm ring-1 ring-[#C85F58]/15'
                          : 'bg-white border-[#E8DDD3] hover:border-[#C85F58]/40 hover:bg-[#FDF9F6]'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {isChecked ? (
                          <div className="w-5 h-5 rounded-md bg-[#C85F58] text-white flex items-center justify-center shadow-xs">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        ) : (
                          <div className="w-5 h-5 rounded-md border-2 border-[#D4C8BE] bg-white hover:border-[#C85F58] transition-colors" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        {/* Meta row: Badge on left, Price on right */}
                        <div className="flex items-center justify-between gap-1.5 mb-1.5">
                          {isCoordination ? (
                            <span className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                              Coordination
                            </span>
                          ) : (
                            <span className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200/80">
                              Service
                            </span>
                          )}
                          {service.estimatedPrice && (
                            <span className="text-[11px] font-bold font-mono text-[#C85F58] bg-[#FCECE8] px-2 py-0.5 rounded-md shrink-0 border border-[#E8B5A6]/40">
                              ~{service.estimatedPrice.toLocaleString()} ETB
                            </span>
                          )}
                        </div>

                        {/* Service Title - Full text, never truncated */}
                        <h4 className={`font-bold text-xs sm:text-[13px] leading-snug ${isChecked ? 'text-[#C85F58]' : 'text-[#211D1B]'}`}>
                          {service.name}
                        </h4>

                        {/* Description - Clear, readable text */}
                        <p className="text-[11px] text-[#756B65] leading-relaxed mt-1">
                          {service.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 sm:p-6 bg-[#F7F2EC] border-t border-[#E8DDD3] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <span className="text-[11px] uppercase tracking-wider text-[#756B65] font-bold block">
                  Estimated Selection Total:
                </span>
                <span className="font-serif text-xl sm:text-2xl font-normal text-[#C85F58]">
                  {modalSelectedTotal.toLocaleString()} ETB
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveCategoryModal(null)}
                  className="px-4 py-2.5 rounded-full border border-[#E8DDD3] bg-white text-xs font-semibold text-[#211D1B] hover:bg-slate-50 transition cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={modalSelectedServiceIds.length === 0}
                  onClick={() => handleProceedToBooking(activeCategoryModal, modalSelectedServiceIds)}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#C85F58] hover:bg-[#B8524B] text-white text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <span>Book Selected Services ({modalSelectedServiceIds.length})</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          5. BOTTOM CTA BANNER
         ========================================================================= */}
      <section className="bg-[#F7F2EC] px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8 lg:pb-24">
        <div className="relative mx-auto isolate max-w-7xl overflow-hidden rounded-[20px] bg-[#C85F58] text-[#FFFDFC] shadow-[0_18px_42px_rgba(33,29,27,0.12)]">
          <div className="absolute inset-0" aria-hidden="true">
            <img
              src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1600&q=85"
              alt=""
              className="absolute inset-y-0 right-0 h-full w-full object-cover lg:w-[62%]"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#C85F58]/95 via-[#C85F58]/75 to-[#C85F58]/35 lg:bg-[linear-gradient(90deg,#C85F58_0%,#C85F58_43%,rgba(200,95,88,0.72)_54%,rgba(200,95,88,0)_73%)]" />
          </div>

          <div className="relative z-10 flex min-h-[260px] flex-col justify-center px-6 py-8 sm:px-10 sm:py-9 lg:min-h-[250px] lg:w-[66%] lg:px-12 lg:py-8 xl:px-14">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/80 sm:text-[11px]">
              Modular Planning with Azera
            </p>
            <h2 className="max-w-[720px] font-serif text-[2rem] font-normal leading-[1.08] tracking-[-0.02em] text-white sm:text-4xl lg:text-[2.7rem]">
              Ready to Create Your Custom Celebration?
            </h2>
            <p className="mt-2 max-w-[52ch] text-sm leading-6 text-white/90 sm:text-base sm:leading-7">
              Whether you need only catering, full event architecture, or traditional ceremonial protocol, our lead coordinators are at your service.
            </p>

            <div className="mt-5 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setBookingInitialCategory('WEDDING');
                  setBookingInitialServices([]);
                  setIsBookingOpen(true);
                }}
                className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#FFFDFC] px-5 py-3 text-sm font-semibold text-[#211D1B] shadow-[0_6px_18px_rgba(33,29,27,0.12)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Plan Your Event
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <Link
                to="/contact"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] border border-white/65 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors duration-200 hover:border-white hover:bg-white/10"
              >
                Contact Us
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Global Booking Modal with pre-selected category and services */}
      {isBookingOpen && (
        <BookingModal
          key={`${bookingInitialCategory}-${bookingInitialServices.length}`}
          isOpen={isBookingOpen}
          onClose={() => setIsBookingOpen(false)}
          initialCategory={bookingInitialCategory}
          initialSelectedServices={bookingInitialServices}
        />
      )}
    </main>
  );
}

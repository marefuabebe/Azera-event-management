import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  Heart,
  Cake,
  Users,
  Bird,
  UtensilsCrossed,
  Flower2,
  Camera,
  Headphones,
  Tent,
  GraduationCap,
  House,
  Music2,
  Sparkles,
  Calendar,
  MapPin,
  ArrowRight,
  Search,
  X,
  RotateCcw,
  ChevronDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Play,
  ShieldCheck,
  Clock
} from 'lucide-react';
import { Link } from 'react-router-dom';
import BookingModal from '../components/booking/BookingModal';
import { SERVICE_CATEGORIES, CURATED_PORTFOLIO } from '../data/galleryData';

// Top visible categories in the primary tab bar (rest go inside "More" dropdown)
const PRIMARY_CATEGORY_IDS = [
  'ALL',
  'WEDDING',
  'BIRTHDAY',
  'SHIMGLINA',
  'FUNERAL_SUPPORT',
  'CATERING',
  'DECORATION',
  'PHOTOGRAPHY'
];

export default function GalleryPage() {
  const items = CURATED_PORTFOLIO;
  const [selectedService, setSelectedService] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [activeLightboxIndex, setActiveLightboxIndex] = useState(null);
  const [bookingPackage, setBookingPackage] = useState(null);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [isHighlightVideoOpen, setIsHighlightVideoOpen] = useState(false);
  const moreDropdownRef = useRef(null);
  const mobileMoreDropdownRef = useRef(null);

  // Close "More" dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e) {
      const outsideDesktop = !moreDropdownRef.current || !moreDropdownRef.current.contains(e.target);
      const outsideMobile = !mobileMoreDropdownRef.current || !mobileMoreDropdownRef.current.contains(e.target);

      if (outsideDesktop && outsideMobile) {
        setIsMoreOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  // Compute live count of events per category
  const categoryCounts = useMemo(() => {
    const counts = { ALL: items.length };
    SERVICE_CATEGORIES.forEach((cat) => {
      if (cat.id !== 'ALL') {
        counts[cat.id] = items.filter(
          (it) =>
            it.serviceKey === cat.id ||
            it.eventType === cat.id ||
            it.service?.toLowerCase() === cat.label.toLowerCase() ||
            (cat.id === 'CONCERTS' && (it.serviceKey === 'CONCERTS' || it.eventType === 'CONCERTS'))
        ).length;
      }
    });
    return counts;
  }, [items]);

  // Split categories between primary and dropdown
  const primaryCategories = useMemo(
    () => SERVICE_CATEGORIES.filter((cat) => PRIMARY_CATEGORY_IDS.includes(cat.id)),
    []
  );

  const moreCategories = useMemo(
    () => SERVICE_CATEGORIES.filter((cat) => !PRIMARY_CATEGORY_IDS.includes(cat.id)),
    []
  );

  const isMoreActive = useMemo(
    () => moreCategories.some((cat) => cat.id === selectedService),
    [moreCategories, selectedService]
  );

  const activeMoreCategory = useMemo(
    () => moreCategories.find((cat) => cat.id === selectedService),
    [moreCategories, selectedService]
  );

  // Filter items based on active service category and search query
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesCategory =
        selectedService === 'ALL' ||
        item.serviceKey === selectedService ||
        item.service?.toLowerCase() === selectedService.toLowerCase() ||
        item.eventType === selectedService;

      const query = searchQuery.trim().toLowerCase();
      if (!query) return matchesCategory;

      const matchesSearch =
        item.title.toLowerCase().includes(query) ||
        item.service.toLowerCase().includes(query) ||
        item.eventType.toLowerCase().includes(query) ||
        item.venue.toLowerCase().includes(query) ||
        item.location.toLowerCase().includes(query) ||
        item.caption.toLowerCase().includes(query) ||
        item.deliveredServices.some((s) => s.toLowerCase().includes(query));

      return matchesCategory && matchesSearch;
    });
  }, [items, selectedService, searchQuery]);

  // Lightbox navigation
  const activeItem = activeLightboxIndex !== null ? filteredItems[activeLightboxIndex] : null;

  const handleNextLightbox = useCallback(() => {
    if (activeLightboxIndex === null) return;
    setActiveLightboxIndex((prev) => (prev + 1) % filteredItems.length);
  }, [activeLightboxIndex, filteredItems.length]);

  const handlePrevLightbox = useCallback(() => {
    if (activeLightboxIndex === null) return;
    setActiveLightboxIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
  }, [activeLightboxIndex, filteredItems.length]);

  const closeLightbox = useCallback(() => {
    setActiveLightboxIndex(null);
  }, []);

  // Keyboard navigation for lightbox
  useEffect(() => {
    if (activeLightboxIndex === null) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowRight') handleNextLightbox();
      if (e.key === 'ArrowLeft') handlePrevLightbox();
    };

    window.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [activeLightboxIndex, closeLightbox, handleNextLightbox, handlePrevLightbox]);

  // Trigger booking consultation pre-filled with selected event & service
  const handleOpenBookingForEvent = (eventItem) => {
    setBookingPackage({
      title: `${eventItem.title} - ${eventItem.service}`,
      eventType: eventItem.eventType || 'WEDDING',
      priceNumeric: 120000,
      description: `Inquiry for ${eventItem.service} inspired by ${eventItem.title} at ${eventItem.venue}`
    });
    closeLightbox();
    setIsBookingModalOpen(true);
  };

  // Helper to get category icon
  const getCategoryIcon = (serviceKey) => {
    const match = SERVICE_CATEGORIES.find((cat) => cat.id === serviceKey || cat.serviceName === serviceKey);
    return match ? match.icon : Sparkles;
  };

  return (
    <main className="min-h-screen bg-[#F7F2EC] text-[#211D1B]">
      {/* =========================================================================
          1. HERO SECTION: Every Event Has a Story
          Matched to Home/Packages Hero Architecture: Full-Height Right Visual Panel
         ========================================================================= */}
      <section className="relative overflow-hidden bg-[#F7F2EC] text-[#211D1B] min-h-[85vh] lg:min-h-[580px] xl:min-h-[640px] flex items-center border-b border-[#E8DDD3]">
        {/* Full-height right side image panel matching Home page hero architecture */}
        <div className="hidden lg:block absolute inset-y-0 right-0 w-[48%] xl:w-[50%] z-0 p-4 lg:py-6 lg:pr-6 xl:pr-10 pointer-events-none">
          <div className="relative h-full w-full overflow-hidden rounded-tl-[180px] sm:rounded-tl-[240px] lg:rounded-tl-[280px] rounded-tr-[28px] rounded-br-[28px] rounded-bl-[28px] shadow-[0_24px_55px_rgba(33,29,27,0.13)] border border-[#E8DDD3]/90 bg-[#FFFDFC]">
            <img
              src="https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1600&q=85"
              alt="Opulent banquet table with golden candelabras and floral centerpieces by Azera"
              className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
              style={{ objectPosition: 'center 46%' }}
              fetchPriority="high"
            />
            {/* Subtle natural gradient to blend edges */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />

            {/* Floating portfolio moments badge - matching Home page hero */}
            <div className="absolute bottom-6 left-6 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-2xl shadow-[0_16px_36px_rgba(33,29,27,0.12)] border border-[#E8DDD3] px-5 py-3.5 flex items-center gap-3.5">
              <div className="flex -space-x-2">
                <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <img src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <span className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] bg-[#FCECE8] flex items-center justify-center text-[11px] font-bold text-[#C85F58]">500+</span>
              </div>
              <div className="flex flex-col">
                <p className="text-xs font-bold text-[#211D1B]">500+ Celebrations Captured</p>
                <p className="text-[11px] text-[#756B65]">Addis Ababa &amp; Nationwide</p>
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
                <span>AZERA EVENT PORTFOLIO • REAL CELEBRATIONS</span>
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
              </div>

              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] xl:text-[62px] font-normal leading-[1.0] text-[#211D1B] tracking-tight">
                Every Event <br />
                Has a <span className="italic font-normal text-[#C85F58]">Story.</span>
              </h1>

              <p className="mt-5 max-w-[580px] text-base leading-relaxed text-[#756B65] sm:text-lg mx-auto lg:mx-0">
                From magical weddings and traditional Shimglina customs to vibrant anniversary galas, explore our bespoke event portfolio and real celebration stories across Ethiopia.
                <span className="mt-2 block text-[#211D1B]/80 font-medium">Bespoke botanical decor, authentic banquet catering, and master 4K visual documentation.</span>
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center lg:justify-start gap-3.5">
                <a
                  href="#portfolio-grid"
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-[#C85F58] px-8 text-sm font-semibold text-white shadow-[0_12px_24px_rgba(200,95,88,0.22)] transition-all duration-200 hover:bg-[#B8524B] hover:shadow-[0_16px_32px_rgba(200,95,88,0.3)] cursor-pointer"
                >
                  <span>Explore Our Events</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  onClick={() => {
                    setBookingPackage({
                      title: 'Custom Event Consultation',
                      eventType: 'WEDDING',
                      priceNumeric: 150000,
                      description: 'Inquiry for custom event planning inspired by the Azera gallery portfolio.'
                    });
                    setIsBookingModalOpen(true);
                  }}
                  className="inline-flex h-12 items-center gap-1.5 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] px-6 text-sm font-semibold text-[#211D1B] transition-all duration-200 hover:border-[#C85F58]/40 hover:bg-[#F7F2EC] hover:shadow-[0_4px_12px_rgba(33,29,27,0.06)] cursor-pointer"
                >
                  <span>Book Consultation</span>
                  <ChevronRight className="h-4 w-4 text-[#756B65]" />
                </button>
              </div>

              {/* Mobile Hero Image - Displayed under the hero text on mobile/tablet view */}
              <div className="relative mx-auto mt-8 h-[310px] w-full max-w-[620px] sm:h-[390px] lg:hidden">
                <div className="h-full w-full overflow-hidden rounded-tl-[140px] sm:rounded-tl-[180px] rounded-tr-[24px] rounded-b-[24px] border border-[#E8DDD3] shadow-[0_18px_42px_rgba(33,29,27,0.1)] bg-[#FFFDFC]">
                  <img
                    src="https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1400&q=85"
                    alt="Opulent banquet table with golden candelabras and floral centerpieces by Azera"
                    className="h-full w-full object-cover"
                    style={{ objectPosition: 'center 46%' }}
                  />
                </div>

                {/* Mobile floating credentials badge */}
                <div className="absolute bottom-4 left-4 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-xl border border-[#E8DDD3] px-3.5 py-2.5 shadow-md flex items-center gap-3">
                  <div className="flex -space-x-1.5">
                    <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=60&q=80" alt="" className="h-7 w-7 rounded-full border-2 border-white object-cover" />
                    <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=60&q=80" alt="" className="h-7 w-7 rounded-full border-2 border-white object-cover" />
                    <span className="h-7 w-7 rounded-full border-2 border-white bg-[#FCECE8] flex items-center justify-center text-[10px] font-semibold text-[#C85F58]">500+</span>
                  </div>
                  <div className="flex flex-col">
                    <p className="text-xs font-bold text-[#211D1B]">500+ Celebrations Captured</p>
                    <p className="text-[10px] text-[#756B65]">Addis Ababa &amp; Nationwide</p>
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
                      500+ Events
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Real Moments
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      12 Disciplines
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Full Portfolio
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Fine-Art Visuals
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      4K &amp; Photography
                    </span>
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Main Portfolio Section */}
      <section id="portfolio-grid" className="py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* A. Category Filter Bar (Structured 2 or 3 Column Grid on Mobile; Sleek Horizontal Bar on Desktop/Tablet) */}
          <div className="rounded-2xl border border-[#EFE5DD] bg-[#FFFDFA] p-2.5 sm:p-3 shadow-xs">
            {/* 1. Mobile Structured Grid View (2 columns on narrow phones, 3 columns on wider screens like 525px) */}
            <div className="grid grid-cols-2 min-[440px]:grid-cols-3 gap-2 md:hidden">
              {primaryCategories.map((cat, idx) => {
                const isActive = selectedService === cat.id;
                const Icon = cat.icon;
                const count = categoryCounts[cat.id] ?? 0;
                const isAll = cat.id === 'ALL';

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedService(cat.id)}
                    className={`group relative flex items-center justify-between rounded-xl px-2.5 py-2.5 text-xs font-semibold transition-all duration-200 cursor-pointer ${isAll ? 'col-span-2 min-[440px]:col-span-1' : ''
                      } ${isActive
                        ? 'bg-[#CB625D] text-white shadow-md shadow-[#CB625D]/25 ring-2 ring-[#CB625D]/30'
                        : 'bg-[#FAF5F0] border border-[#EFE5DD] text-[#2C2523] hover:bg-[#F5ECE4] hover:border-[#DFCFC3]'
                      }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-white' : 'text-[#CB625D]'}`} aria-hidden="true" />
                      <span className="truncate text-[11px] min-[400px]:text-xs">{cat.label}</span>
                    </span>
                    <span
                      className={`shrink-0 ml-1 inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${isActive ? 'bg-white/25 text-white' : 'bg-[#EFE5DD] text-[#6E635E]'
                        }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}

              {/* Mobile "More ▾" Grid Cell */}
              <div className="relative col-span-1" ref={mobileMoreDropdownRef}>
                <button
                  type="button"
                  onClick={() => setIsMoreOpen((prev) => !prev)}
                  className={`group flex w-full h-full min-h-[38px] items-center justify-between rounded-xl px-2.5 py-2.5 text-xs font-semibold transition-all duration-200 cursor-pointer border ${isMoreActive
                    ? 'bg-[#CB625D] text-white border-[#CB625D] shadow-md shadow-[#CB625D]/25 ring-2 ring-[#CB625D]/30'
                    : 'border-[#EAE0D7] bg-[#FAF5F0] text-[#2C2523] hover:bg-[#F5ECE4]'
                    }`}
                  aria-haspopup="true"
                  aria-expanded={isMoreOpen}
                >
                  <span className="flex items-center gap-1.5 min-w-0 truncate">
                    {isMoreActive && activeMoreCategory ? (
                      <>
                        {React.createElement(activeMoreCategory.icon, { className: 'h-3.5 w-3.5 shrink-0 text-white' })}
                        <span className="truncate text-[11px] min-[400px]:text-xs">{activeMoreCategory.label}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#CB625D]" />
                        <span className="truncate text-[11px] min-[400px]:text-xs">More</span>
                      </>
                    )}
                  </span>
                  <div className="flex items-center gap-1 shrink-0 ml-1">
                    {isMoreActive && activeMoreCategory ? (
                      <span className="inline-flex items-center justify-center rounded-full bg-white/25 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {categoryCounts[activeMoreCategory.id] ?? 0}
                      </span>
                    ) : (
                      <span className="inline-flex items-center justify-center rounded-full bg-[#EFE5DD] px-1.5 py-0.5 text-[10px] font-bold text-[#6E635E]">
                        {moreCategories.length}
                      </span>
                    )}
                    <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${isMoreOpen ? 'rotate-180' : ''}`} />
                  </div>
                </button>

                {/* Mobile Dropdown Menu Popover */}
                {isMoreOpen && (
                  <div className="absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-[#EFE5DD] bg-[#FFFDFA] p-2 shadow-2xl z-50 animate-fadeIn">
                    <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8A7169] border-b border-[#EFE5DD] mb-1 flex items-center justify-between">
                      <span>More Categories</span>
                      <span className="text-[10px] text-[#A39289] font-medium">{moreCategories.length} services</span>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-0.5 pr-0.5">
                      {moreCategories.map((cat) => {
                        const isActive = selectedService === cat.id;
                        const Icon = cat.icon;
                        const count = categoryCounts[cat.id] ?? 0;

                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              setSelectedService(cat.id);
                              setIsMoreOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition cursor-pointer ${isActive
                              ? 'bg-[#CB625D] text-white font-semibold shadow-xs'
                              : 'text-[#201D1C] hover:bg-[#F9ECE7]'
                              }`}
                          >
                            <span className="flex items-center gap-2">
                              <Icon className="h-3.5 w-3.5 shrink-0 text-[#CB625D]" />
                              <span>{cat.label}</span>
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${isActive ? 'bg-white/20 text-white' : 'bg-[#F2E8E1] text-[#7A6A63]'
                                }`}
                            >
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 2. Desktop & Tablet Filter Bar (Categories on Row 1 ending with Photography; Centered "More ▾" Button Underneath) */}
            <div className="hidden md:flex md:flex-col md:gap-2">
              {/* Row 1: Primary Categories in a Single Non-Wrapping Line Ending with Photography on the Right */}
              <div className="flex items-center justify-between gap-1 md:gap-1.5 lg:gap-2 w-full flex-nowrap overflow-x-auto lg:overflow-visible scrollbar-none [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                {primaryCategories.map((cat, idx) => {
                  const isActive = selectedService === cat.id;
                  const Icon = cat.icon;
                  const count = categoryCounts[cat.id] ?? 0;

                  return (
                    <React.Fragment key={cat.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedService(cat.id)}
                        className={`shrink-0 inline-flex items-center gap-1.5 md:gap-2 rounded-full px-2.5 md:px-3 lg:px-3.5 xl:px-4 py-1.5 lg:py-2 text-[11px] md:text-xs font-semibold transition-all duration-200 cursor-pointer ${isActive
                          ? 'bg-[#CB625D] text-white shadow-sm ring-2 ring-[#CB625D]/25'
                          : 'text-[#554C48] bg-[#F7F2ED]/50 hover:bg-[#F9ECE7] hover:text-[#201D1C]'
                          }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{cat.label}</span>
                        <span
                          className={`shrink-0 inline-flex items-center justify-center rounded-full px-1.5 lg:px-2 py-0.5 text-[10px] font-bold ${isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-[#F2E8E1] text-[#7A6A63]'
                            }`}
                        >
                          {count}
                        </span>
                      </button>

                      {/* Subtle divider after "All Events" matching mockup */}
                      {idx === 0 && (
                        <span className="shrink-0 inline-block h-5 w-[1px] bg-[#E8DDD4] mx-0.5 md:mx-1" aria-hidden="true" />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Row 2: "More ▾" Dropdown Button Centered in the Middle Under Categories */}
              <div className="flex items-center justify-center pt-2.5 mt-1 border-t border-[#EFE5DD]/70 w-full">
                <div className="relative" ref={moreDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setIsMoreOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-2 rounded-full px-5 py-1.5 text-xs font-semibold transition-all duration-200 cursor-pointer border ${isMoreActive
                      ? 'bg-[#CB625D] text-white border-[#CB625D] shadow-md shadow-[#CB625D]/20 ring-2 ring-[#CB625D]/25'
                      : 'border-[#EAE0D7] bg-[#FFFDFA] text-[#554C48] hover:border-[#CB625D] hover:text-[#201D1C] shadow-2xs'
                      }`}
                    aria-haspopup="true"
                    aria-expanded={isMoreOpen}
                  >
                    {isMoreActive && activeMoreCategory ? (
                      <>
                        {React.createElement(activeMoreCategory.icon, { className: 'h-3.5 w-3.5 shrink-0' })}
                        <span>{activeMoreCategory.label}</span>
                        <span className="inline-flex items-center justify-center rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold text-white">
                          {categoryCounts[activeMoreCategory.id] ?? 0}
                        </span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#CB625D]" />
                        <span>More Categories ({moreCategories.length})</span>
                      </>
                    )}
                    <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${isMoreOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {/* Centered Desktop Dropdown Menu */}
                  {isMoreOpen && (
                    <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-72 rounded-2xl border border-[#EFE5DD] bg-[#FFFDFA] p-2.5 shadow-2xl z-50 animate-fadeIn">
                      <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8A7169] border-b border-[#EFE5DD] mb-1.5 flex items-center justify-between">
                        <span>More Categories</span>
                        <span className="text-[10px] text-[#A39289] font-medium">{moreCategories.length} services</span>
                      </div>
                      <div className="max-h-64 overflow-y-auto space-y-1 pr-0.5">
                        {moreCategories.map((cat) => {
                          const isActive = selectedService === cat.id;
                          const Icon = cat.icon;
                          const count = categoryCounts[cat.id] ?? 0;

                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => {
                                setSelectedService(cat.id);
                                setIsMoreOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition cursor-pointer ${isActive
                                ? 'bg-[#CB625D] text-white font-semibold shadow-xs'
                                : 'text-[#201D1C] hover:bg-[#F9ECE7]'
                                }`}
                            >
                              <span className="flex items-center gap-2.5">
                                <Icon className="h-3.5 w-3.5 shrink-0 text-[#CB625D]" />
                                <span>{cat.label}</span>
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${isActive ? 'bg-white/20 text-white' : 'bg-[#F2E8E1] text-[#7A6A63]'
                                  }`}
                              >
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* B. Search Input & Result Summary Strip */}
          <div className="mt-4 sm:mt-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
            {/* Search Input in rounded pill */}
            <div className="relative w-full sm:max-w-md lg:max-w-lg">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E8E87]" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search celebrations, venues..."
                className="w-full rounded-full border border-[#EFE5DD] bg-white py-2.5 pl-11 pr-10 text-xs sm:text-sm font-medium text-[#201D1C] placeholder-[#9E8E87] shadow-xs focus:border-[#CB625D] focus:outline-none focus:ring-2 focus:ring-[#CB625D]/20 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#9E8E87] hover:text-[#201D1C] cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Showing count & Reset Filters badge */}
            <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-[#7C6E67] bg-[#FFFDFA] border border-[#EFE5DD] rounded-full px-4 py-2 shadow-2xs">
              <span>
                Showing <strong className="font-semibold text-[#201D1C]">{filteredItems.length}</strong> celebrations
              </span>
              <span className="text-[#D8CBC2]" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedService('ALL');
                  setSearchQuery('');
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-[#CB625D] hover:underline cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </button>
            </div>
          </div>

          {/* C. 3-Column Celebration Cards Grid */}
          <div className="mt-8 sm:mt-10">
            {filteredItems.length === 0 ? (
              /* Empty State */
              <div className="mx-auto max-w-md rounded-[20px] border border-[#EFE5DD] bg-white p-10 text-center shadow-xs">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#FCECE8] text-[#CB625D]">
                  <Search className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="mt-4 text-lg font-semibold text-[#201D1C]">No celebrations found</h3>
                <p className="mt-2 text-xs leading-5 text-[#6E635E]">
                  We couldn&rsquo;t find any events matching your search or filters. Try selecting another category above.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedService('ALL');
                    setSearchQuery('');
                  }}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#CB625D] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#B9534E]"
                >
                  Show All Celebrations
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredItems.map((item, index) => {
                  const CategoryIcon = getCategoryIcon(item.serviceKey);

                  return (
                    <article
                      key={item.id}
                      onClick={() => setActiveLightboxIndex(index)}
                      className="group flex flex-col overflow-hidden rounded-[20px] border border-[#EFE5DD] bg-white shadow-[0_4px_16px_rgba(80,48,38,0.035)] transition-all duration-300 hover:-translate-y-1 hover:border-[#E5C7BD] hover:shadow-[0_12px_28px_rgba(80,48,38,0.08)] cursor-pointer"
                    >
                      {/* Photo Container */}
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#EFE8E1]">
                        <img
                          src={item.image}
                          alt={item.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                          onError={(e) => {
                            e.currentTarget.src = '/images/service-wedding.jpg';
                          }}
                        />

                        {/* Top-Left Floating Frosted Badge */}
                        <div className="absolute top-3.5 left-3.5">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#201D1C] shadow-sm backdrop-blur-xs">
                            <CategoryIcon className="h-3.5 w-3.5 text-[#CB625D]" />
                            {item.service}
                          </span>
                        </div>
                      </div>

                      {/* Card Details Area */}
                      <div className="flex flex-1 flex-col justify-between p-5 bg-white">
                        {/* Meta Row: Date & Location */}
                        <div className="flex items-center gap-4 text-xs font-medium text-[#7C6E67]">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-[#CB625D]" />
                            {item.date || 'Jun 14, 2025'}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-[#CB625D]" />
                            {item.location || 'Addis Ababa'}
                          </span>
                        </div>

                        {/* Title & Circular Arrow Button Row */}
                        <div className="mt-3 flex items-center justify-between gap-3">
                          <h3 className="text-base font-semibold text-[#201D1C] transition-colors group-hover:text-[#CB625D] truncate">
                            {item.title}
                          </h3>
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#EBE1D8] bg-[#FFFDFA] text-[#201D1C] transition-all group-hover:bg-[#CB625D] group-hover:border-[#CB625D] group-hover:text-white">
                            <ArrowRight className="h-4 w-4" />
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* =========================================================================
          3. SECTION: EVENT HIGHLIGHTS ("Unforgettable Moments")
          3 Overlapping Polaroid Cards (Popping Out) + Center Copy & Pill CTA + Full-Bleed Video Preview
         ========================================================================= */}
      <section className="pt-10 pb-8 sm:pt-14 sm:pb-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Panoramic Highlights Banner Card */}
          <div className="relative rounded-[28px] sm:rounded-[32px] border border-[#F0DFD5] bg-[#FAF0EA] shadow-xs">
            {/* Decorative Ribbon/Line Flourish behind Polaroids on the left */}
            <div className="pointer-events-none absolute left-0 top-0 h-full w-72 overflow-hidden" aria-hidden="true">
              <svg className="w-64 h-64 text-[#ECCDC0]/70" viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth="1.2">
                <path d="M -20 180 C 40 160, 60 90, 30 50 C 0 10, 80 30, 120 10 C 160 -10, 190 20, 180 60" strokeLinecap="round" />
                <path d="M -10 140 C 30 130, 90 110, 80 70 C 70 30, 120 40, 160 20" strokeLinecap="round" strokeDasharray="3 3" />
              </svg>
            </div>

            {/* Right Side Video Banner (fills right 40-42% flush with top, bottom, and right borders on desktop) */}
            <div className="hidden lg:block absolute right-0 top-0 bottom-0 w-[40%] xl:w-[42%] rounded-r-[28px] sm:rounded-r-[32px] overflow-hidden">
              <img
                src="https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1600&q=85"
                alt="Celebration ballroom highlight video"
                className="h-full w-full object-cover"
                onError={(e) => {
                  e.currentTarget.src = '/images/moments-purple-ballroom.jpg';
                }}
              />
              {/* Soft edge gradient to blend seamlessly into the #FAF0EA card background */}
              <div className="absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[#FAF0EA] via-[#FAF0EA]/40 to-transparent pointer-events-none" />

              {/* Circular Translucent White Frosted Play Button with Thin White Ring */}
              <button
                type="button"
                onClick={() => setIsHighlightVideoOpen(true)}
                className="absolute inset-0 m-auto flex h-16 w-16 xl:h-18 xl:w-18 items-center justify-center rounded-full border-2 border-white/90 bg-white/30 backdrop-blur-md shadow-2xl transition-all duration-300 hover:scale-110 hover:bg-white/45 cursor-pointer group"
                aria-label="Play highlight video reel"
              >
                <Play className="h-7 w-7 xl:h-8 xl:w-8 fill-white text-white translate-x-0.5" />
              </button>
            </div>

            {/* Content Area: Left Polaroids + Center Typography */}
            <div className="relative z-10 flex flex-col lg:flex-row items-center py-6 sm:py-8 lg:py-7 pl-4 sm:pl-8 lg:pl-6 pr-4 sm:pr-8 lg:pr-[43%] min-h-[250px] sm:min-h-[280px]">
              {/* Left: 3 Overlapping Polaroid Cards popping out over top & left */}
              <div className="relative -mt-10 sm:-mt-14 lg:-mt-12 lg:-ml-5 flex items-center justify-center shrink-0 py-2">
                {/* Polaroid 1: Floral Arch - Tilted Left (-10deg) */}
                <div className="relative z-10 -rotate-[10deg] transform bg-white p-2 sm:p-2.5 pb-7 sm:pb-9 shadow-[0_12px_28px_rgba(40,20,15,0.18)] ring-1 ring-black/5 rounded-xs transition-all duration-300 hover:rotate-0 hover:scale-105 hover:z-30 w-32 sm:w-40 xl:w-44">
                  <div className="aspect-[4/5] w-full overflow-hidden bg-[#F0E6DE]">
                    <img
                      src="https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1000&q=85"
                      alt="Floral ceremony arch"
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = '/images/moments-arch.jpg';
                      }}
                    />
                  </div>
                </div>

                {/* Polaroid 2: Rose Centerpiece - Tilted Slight Left (-2deg) */}
                <div className="relative z-20 -rotate-[2deg] transform -ml-12 sm:-ml-16 bg-white p-2 sm:p-2.5 pb-7 sm:pb-9 shadow-[0_16px_36px_rgba(40,20,15,0.22)] ring-1 ring-black/5 rounded-xs transition-all duration-300 hover:rotate-0 hover:scale-105 hover:z-30 w-34 sm:w-42 xl:w-46">
                  <div className="aspect-[4/5] w-full overflow-hidden bg-[#F0E6DE]">
                    <img
                      src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1000&q=85"
                      alt="Rose centerpiece bouquet"
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = '/images/moments-roses.jpg';
                      }}
                    />
                  </div>
                </div>

                {/* Polaroid 3: Birthday Cake - Tilted Right (+6deg) */}
                <div className="relative z-30 rotate-[6deg] transform -ml-12 sm:-ml-16 bg-white p-2 sm:p-2.5 pb-7 sm:pb-9 shadow-[0_12px_28px_rgba(40,20,15,0.18)] ring-1 ring-black/5 rounded-xs transition-all duration-300 hover:rotate-0 hover:scale-105 hover:z-30 w-32 sm:w-40 xl:w-44">
                  <div className="aspect-[4/5] w-full overflow-hidden bg-[#F0E6DE]">
                    <img
                      src="https://images.unsplash.com/photo-1535141192574-5d4897c13136?auto=format&fit=crop&w=1000&q=85"
                      alt="Tiered celebration cake"
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = '/images/moments-cake.jpg';
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Center: Editorial Content */}
              <div className="mt-6 lg:mt-0 lg:ml-6 xl:ml-8 text-center lg:text-left flex-1 max-w-md">
                {/* Badge with line on left and gentle curved flourish on right */}
                <div className="inline-flex items-center gap-2.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-[#8C746C]">
                  <span className="h-px w-7 bg-[#DFCFC3]" aria-hidden="true" />
                  <span>EVENT HIGHLIGHTS</span>
                  <svg className="w-14 sm:w-16 h-3 text-[#DFCFC3]" viewBox="0 0 64 12" fill="none" stroke="currentColor">
                    <path d="M 0 6 L 42 6 C 54 6, 58 2, 64 1" strokeWidth="1.2" strokeLinecap="round" />
                  </svg>
                </div>

                <h2 className="mt-2 font-serif text-2xl sm:text-3xl xl:text-[36px] font-normal tracking-tight text-[#1E1917] leading-tight">
                  Unforgettable Moments
                </h2>

                <p className="mt-2 text-xs sm:text-[13px] leading-relaxed text-[#6D615B]">
                  From elegant weddings to vibrant parties, see some of our most memorable events.
                </p>

                <div className="mt-4 flex justify-center lg:justify-start">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedService('ALL');
                      const el = document.getElementById('portfolio-grid');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="inline-flex items-center gap-2 rounded-full border border-[#D97D78] bg-white/75 hover:bg-white px-5 sm:px-6 py-2.5 text-xs sm:text-[13px] font-semibold text-[#CB625D] shadow-xs transition-all hover:border-[#CB625D] hover:shadow cursor-pointer group"
                  >
                    <span>View Gallery Highlights</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </button>
                </div>
              </div>

              {/* Mobile/Tablet Fallback for Video (visible when < lg) */}
              <div className="mt-8 lg:hidden w-full max-w-md relative aspect-[16/10] overflow-hidden rounded-2xl shadow-md border-2 border-white">
                <img
                  src="https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1200&q=85"
                  alt="Celebration ballroom highlight video"
                  className="h-full w-full object-cover"
                  onError={(e) => {
                    e.currentTarget.src = '/images/moments-purple-ballroom.jpg';
                  }}
                />
                <button
                  type="button"
                  onClick={() => setIsHighlightVideoOpen(true)}
                  className="absolute inset-0 m-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/90 bg-white/30 backdrop-blur-md shadow-2xl transition-all hover:scale-110 hover:bg-white/45 cursor-pointer"
                  aria-label="Play highlight video"
                >
                  <Play className="h-6 w-6 fill-white text-white translate-x-0.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          4. SECTION: READY TO BEGIN / PLAN YOUR EVENT CTA
          Styled identically to the "How It Works" page "Ready to begin?" section
         ========================================================================= */}
      <section className="px-4 py-10 sm:px-6 sm:py-12 lg:px-8 lg:py-12">
        <div className="relative mx-auto isolate max-w-7xl overflow-hidden rounded-[20px] bg-[#CB625D] text-[#FFFCF8] shadow-[0_18px_42px_rgba(32,29,28,0.12)]">
          <div className="absolute inset-0" aria-hidden="true">
            <img
              src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1600&q=85"
              alt=""
              className="absolute inset-y-0 right-0 h-full w-full object-cover lg:w-[62%]"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#CB625D]/95 via-[#CB625D]/75 to-[#CB625D]/35 lg:bg-[linear-gradient(90deg,#CB625D_0%,#CB625D_43%,rgba(203,98,93,0.72)_54%,rgba(203,98,93,0)_73%)]" />
            <svg className="absolute inset-0 hidden h-full w-full lg:block" viewBox="0 0 1440 320" preserveAspectRatio="none" fill="none">
              <path d="M760 -12 C 690 42 850 88 770 145 S 700 258 785 332" stroke="#FFFCF8" strokeOpacity=".78" strokeWidth="2" />
            </svg>
          </div>

          <div className="relative z-10 flex min-h-[260px] flex-col justify-center px-6 py-8 sm:px-10 sm:py-9 lg:min-h-[250px] lg:w-[66%] lg:px-12 lg:py-8 xl:px-14">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/80 sm:text-[11px]">
              Ready to begin?
            </p>
            <h2 id="responsibility-heading" className="max-w-[720px] font-serif text-[2rem] font-normal leading-[1.08] tracking-[-0.02em] text-white sm:text-4xl lg:text-[2.7rem]">
              Ready to Plan Your Next Event?
            </h2>
            <p className="mt-2 max-w-[52ch] text-sm leading-6 text-white/90 sm:text-base sm:leading-7">
              Let&apos;s turn your ideas into an unforgettable celebration.
            </p>

            <div className="mt-4 flex w-full flex-col gap-3 sm:mt-5 sm:w-auto sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={() => setIsBookingModalOpen(true)}
                className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#FFFCF8] px-5 py-3 text-sm font-semibold text-[#201D1C] shadow-[0_6px_18px_rgba(32,29,28,0.12)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#CB625D]"
              >
                Plan Your Event
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <Link
                to="/services"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] border border-white/65 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors duration-200 hover:border-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#CB625D]"
              >
                Explore Our Services
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Lightbox Dossier Modal */}
      {activeItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6 backdrop-blur-md animate-fadeIn"
          onClick={closeLightbox}
        >
          <div
            className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-[20px] bg-[#FFFCF8] shadow-2xl md:flex-row"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={closeLightbox}
              className="absolute right-4 top-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/90 focus:outline-none cursor-pointer"
              aria-label="Close modal"
            >
              <X className="h-5 w-5" />
            </button>

            {/* Navigation Arrows */}
            <button
              type="button"
              onClick={handlePrevLightbox}
              className="absolute left-4 top-1/2 -translate-y-1/2 z-20 hidden md:flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[#201D1C] shadow-lg transition hover:bg-white hover:scale-105 cursor-pointer"
              aria-label="Previous image"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={handleNextLightbox}
              className="absolute right-4 top-1/2 -translate-y-1/2 z-20 hidden md:flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[#201D1C] shadow-lg transition hover:bg-white hover:scale-105 cursor-pointer"
              aria-label="Next image"
            >
              <ChevronRight className="h-6 w-6" />
            </button>

            {/* Modal Image Section */}
            <div className="relative aspect-[4/3] w-full bg-black md:aspect-auto md:w-3/5 overflow-hidden">
              <img
                src={activeItem.image}
                alt={activeItem.title}
                className="h-full w-full object-cover"
                onError={(e) => {
                  e.currentTarget.src = '/images/service-wedding.jpg';
                }}
              />
              <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-white/90 text-xs">
                <span className="rounded-full bg-black/60 px-3 py-1 backdrop-blur-xs">
                  {activeLightboxIndex + 1} of {filteredItems.length}
                </span>
                <span className="rounded-full bg-[#CB625D] px-3 py-1 font-semibold text-white shadow-xs">
                  {activeItem.service}
                </span>
              </div>
            </div>

            {/* Modal Details Section */}
            <div className="flex flex-1 flex-col overflow-y-auto p-6 sm:p-8">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#FCECE8] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#CB625D]">
                  {activeItem.service}
                </span>
                <span className="rounded-full bg-[#201D1C] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white">
                  {activeItem.eventType}
                </span>
              </div>

              <h2 className="mt-3 text-xl sm:text-2xl font-bold text-[#201D1C]">
                {activeItem.title}
              </h2>

              {/* Meta details */}
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-[12px] border border-[#E9DED3] bg-[#F7F2EC]/60 p-3.5 text-xs text-[#554C48]">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 shrink-0 text-[#CB625D]" />
                  <span>{activeItem.date || 'Jun 14, 2025'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-[#CB625D]" />
                  <span className="truncate">{activeItem.location || 'Addis Ababa'}</span>
                </div>
                <div className="col-span-2 flex items-center gap-2 border-t border-[#E9DED3]/60 pt-2 text-[#8A7169]">
                  <span className="font-semibold text-[#201D1C]">Venue:</span>
                  <span className="truncate">{activeItem.venue}</span>
                </div>
                <div className="col-span-2 flex items-center gap-2 text-[#8A7169]">
                  <span className="font-semibold text-[#201D1C]">Lead Producer:</span>
                  <span>{activeItem.leadCoordinator}</span>
                </div>
              </div>

              {/* Caption */}
              <p className="mt-4 text-xs sm:text-sm leading-6 text-[#554C48]">
                {activeItem.caption}
              </p>

              {/* Delivered Services */}
              <div className="mt-5 border-t border-[#E9DED3] pt-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#8A7169]">
                  Delivered Scope of Work
                </h4>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {activeItem.deliveredServices.map((svc) => (
                    <span
                      key={svc}
                      className="inline-flex items-center gap-1 rounded-md bg-[#F4EDE5] px-2.5 py-1 text-[11px] font-medium text-[#201D1C]"
                    >
                      <CheckCircle2 className="h-3 w-3 text-[#CB625D]" />
                      {svc}
                    </span>
                  ))}
                </div>
              </div>

              {/* Key Highlights */}
              <div className="mt-4 border-t border-[#E9DED3] pt-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#8A7169]">
                  Execution Highlights
                </h4>
                <ul className="mt-2 space-y-1.5 text-xs text-[#554C48]">
                  {activeItem.highlights.map((hl, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#CB625D]" />
                      <span>{hl}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Modal CTA Buttons */}
              <div className="mt-6 flex flex-col gap-2 pt-4 border-t border-[#E9DED3]">
                <button
                  type="button"
                  onClick={() => handleOpenBookingForEvent(activeItem)}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#CB625D] py-3 text-xs font-bold uppercase tracking-wider text-white shadow-md transition hover:bg-[#B9534E]"
                >
                  Book This Service
                  <ArrowRight className="h-4 w-4" />
                </button>
                <div className="flex justify-between items-center px-1 text-[11px] text-[#8A7169]">
                  <span>Use arrow keys to navigate</span>
                  <button
                    type="button"
                    onClick={closeLightbox}
                    className="hover:text-[#201D1C] underline cursor-pointer"
                  >
                    Close Dossier
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7. Highlight Video Reel Modal */}
      {isHighlightVideoOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 sm:p-6 backdrop-blur-md animate-fadeIn"
          onClick={() => setIsHighlightVideoOpen(false)}
        >
          <div
            className="relative flex w-full max-w-4xl flex-col overflow-hidden rounded-[24px] bg-[#1A1615] shadow-2xl border border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Bar */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#241F1D]">
              <div className="flex items-center gap-2">
                <span className="flex h-2 w-2 rounded-full bg-[#C85F58] animate-ping" />
                <h3 className="text-sm font-semibold text-white">Azera Celebrations Highlight Reel</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsHighlightVideoOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 hover:text-white transition cursor-pointer"
                aria-label="Close video"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Video Showcase Area */}
            <div className="relative aspect-video w-full bg-black overflow-hidden flex items-center justify-center">
              <img
                src="https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1600&q=85"
                alt="Azera Video Reel Showcase"
                className="h-full w-full object-cover"
                onError={(e) => {
                  e.currentTarget.src = '/images/moments-purple-ballroom.jpg';
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/30 flex flex-col justify-end p-6 sm:p-8 text-white">
                <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-[#CB625D] px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
                  Signature Showcase
                </span>
                <h2 className="mt-2 font-serif text-xl sm:text-2xl lg:text-3xl font-semibold">
                  Unforgettable Moments Brought to Life
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-white/80 max-w-lg">
                  Every celebration we curate is infused with authentic artistry, flawless coordination, and lasting memories.
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setIsHighlightVideoOpen(false);
                      setIsBookingModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-full bg-[#CB625D] px-5 py-2.5 text-xs font-semibold text-white shadow-md hover:bg-[#B9534E] transition cursor-pointer"
                  >
                    <span>Book Your Consultation</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsHighlightVideoOpen(false)}
                    className="rounded-full bg-white/15 px-4 py-2.5 text-xs font-medium text-white hover:bg-white/25 transition cursor-pointer"
                  >
                    Close Preview
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 8. Booking Consultation Modal */}
      {isBookingModalOpen && (
        <BookingModal
          isOpen={isBookingModalOpen}
          onClose={() => setIsBookingModalOpen(false)}
          preselectedPackage={bookingPackage}
        />
      )}
    </main>
  );
}

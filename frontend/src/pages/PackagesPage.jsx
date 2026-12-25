import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import BookingModal from '../components/booking/BookingModal';
import { PACKAGES } from '../data/packagesData';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { isCustomerEmailUnverified } from '../utils/emailVerification';
import {
  savePendingBooking,
  getPendingBooking,
  hasPendingBooking
} from '../utils/pendingBookingStorage';
import {
  Check,
  ArrowRight,
  Sparkles,
  Users,
  Clock,
  Eye,
  Sliders,
  X,
  AlertCircle,
  ShieldCheck,
  Calendar,
  Plus,
  Minus,
  LayoutGrid,
  Heart,
  Cake,
  HeartHandshake,
  ChevronRight
} from 'lucide-react';

// The 4 Core SRS Categories
const CATEGORY_FILTERS = [
  { id: 'ALL', label: 'All Packages', icon: LayoutGrid },
  { id: 'WEDDING', label: 'Wedding', icon: Heart },
  { id: 'BIRTHDAY', label: 'Birthday', icon: Cake },
  { id: 'SHIMGLINA', label: 'Shimglina', icon: Users },
  { id: 'FUNERAL_SUPPORT', label: 'Funeral Support', icon: HeartHandshake }
];

export default function PackagesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const [packagesList, setPackagesList] = useState(PACKAGES);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedPackageForBooking, setSelectedPackageForBooking] = useState(null);
  const [isCustomizeMode, setIsCustomizeMode] = useState(false);
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [detailModalPackage, setDetailModalPackage] = useState(null);
  const [openFaqIndex, setOpenFaqIndex] = useState(0);

  // Auto-restore booking modal if returning from auth or email verification
  useEffect(() => {
    const action = searchParams.get('action');
    const pending = getPendingBooking();
    if (action === 'booking' && pending && user && !isCustomerEmailUnverified(user)) {
      if (pending?.selectedPackage) {
        setSelectedPackageForBooking(pending.selectedPackage);
        setIsCustomizeMode(Boolean(pending.isCustomizeMode));
      }
      setIsBookingOpen(true);
    }
  }, [searchParams, user]);

  // Link database IDs if available without overriding curated inclusions or pricing
  useEffect(() => {
    if (typeof api?.getPackages === 'function') {
      api.getPackages()
        .then((res) => {
          if (res?.data?.packages && res.data.packages.length > 0) {
            const updated = PACKAGES.map((srsPkg) => {
              const dbMatch = res.data.packages.find(
                (p) => p.eventType === srsPkg.eventType
              );
              return dbMatch ? { ...srsPkg, id: dbMatch.id, dbId: dbMatch.id } : srsPkg;
            });
            setPackagesList(updated);
          }
        })
        .catch(() => {
          setPackagesList(PACKAGES);
        });
    }
  }, []);

  // Filter packages based on active category tab
  const filteredPackages = useMemo(() => {
    if (selectedCategory === 'ALL') return packagesList;
    return packagesList.filter(
      (pkg) => pkg.eventType === selectedCategory || pkg.categoryKey === selectedCategory
    );
  }, [packagesList, selectedCategory]);

  const handleOpenBooking = (pkg, customize = false) => {
    // Open the Booking Request Modal directly (guest can prepare and customize their booking)
    setSelectedPackageForBooking(pkg);
    setIsCustomizeMode(customize);
    setIsBookingOpen(true);
  };

  const handleScrollToGrid = () => {
    const el = document.getElementById('packages-grid');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const PACKAGE_FAQS = [
    {
      q: 'Can I customize any of the 4 packages?',
      a: 'Yes! Every package serves as a foundational baseline. During consultation, your event coordinator can add extra services (like luxury transportation or dress rentals) or remove services you do not need (like catering if your venue provides it), and your quotation will reflect only agreed deliverables.'
    },
    {
      q: 'Why are packages provided for Wedding, Birthday, Shimglina, and Funeral Support?',
      a: 'These 4 core ceremonies represent Ethiopia’s most essential life milestones with well-established logistical protocols. Curated packages eliminate planning stress by bundling everything needed into one transparent, guaranteed price.'
    },
    {
      q: 'Do you offer both planning and catering?',
      a: 'Yes. Our signature packages include master event planning and full Ethiopian banquet catering (Doro Wat, Siga Wat, Kitfo, Tej, and coffee ceremonies), paired with international options. You can also select catering or planning independently without the other.'
    },
    {
      q: 'How far in advance should I book?',
      a: 'For weddings and major milestone celebrations, we recommend booking 3 to 6 months in advance to secure preferred dates, premium floral arches, and partner availability. For funeral support, our logistical response is immediate (within hours).'
    },
    {
      q: 'What about Corporate Events, Concerts, or Graduations?',
      a: 'To guarantee complete flexibility and avoid rigid packages, Corporate Events, Concerts, Graduations, Housewarmings, and other celebrations are planned modularly a-la-carte. You select only the exact services your occasion requires using our Services catalog.'
    }
  ];

  return (
    <main className="bg-[#F7F2EC] text-[#211D1B] min-h-screen">
      {/* =========================================================================
          1. HERO SECTION (Matched to Home Page Hero Architecture - Full-Height Right Visual Panel)
         ========================================================================= */}
      <section className="relative overflow-hidden bg-[#F7F2EC] text-[#211D1B] pt-6 pb-8 lg:pt-10 lg:pb-12 flex items-center">
        {/* Full-height right side image panel matching Home page hero architecture */}
        <div className="hidden lg:block absolute inset-y-0 right-0 w-[48%] xl:w-[50%] z-0 p-4 lg:py-6 lg:pr-6 xl:pr-10 pointer-events-none">
          <div className="relative h-full w-full overflow-hidden rounded-tl-[180px] sm:rounded-tl-[240px] lg:rounded-tl-[280px] rounded-tr-[28px] rounded-br-[28px] rounded-bl-[28px] shadow-[0_24px_55px_rgba(33,29,27,0.13)] border border-[#E8DDD3]/90 bg-[#FFFDFC]">
            <img
              src="https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1600&q=85"
              alt="Opulent banquet table with golden candelabras and floral centerpieces by Azera"
              className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
              style={{ objectPosition: 'center 46%' }}
            />
            {/* Subtle natural gradient to blend edges */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />

            {/* Floating social proof card - bottom left of image, matching Home page hero */}
            <div className="absolute bottom-6 left-6 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-2xl shadow-[0_16px_36px_rgba(33,29,27,0.12)] border border-[#E8DDD3] px-5 py-3.5 flex items-center gap-3.5">
              <div className="flex -space-x-2">
                <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <img src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <span className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] bg-[#FCECE8] flex items-center justify-center text-[11px] font-bold text-[#C85F58]">+12</span>
              </div>
              <div className="flex flex-col">
                <p className="text-xs font-bold text-[#211D1B]">4 Signature Curated Packages</p>
                <p className="text-[11px] text-[#756B65]">Full planning, catering &amp; decor</p>
              </div>
            </div>
          </div>
        </div>

        {/* Content panel - left side matching Home page layout */}
        <div className="relative z-10 mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-10 w-full">
          <div className="grid lg:grid-cols-[1.08fr_0.92fr] lg:gap-0 items-center">
            <div className="max-w-[640px] lg:pr-10 text-center lg:text-left mx-auto lg:mx-0">
              <div className="mb-3.5 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#C85F58] justify-center lg:justify-start">
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
                <span>AZERA EVENT COLLECTIONS</span>
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
              </div>

              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] xl:text-[62px] font-normal leading-[1.05] text-[#211D1B] tracking-tight">
                The right package <br />
                for every <span className="italic font-normal text-[#C85F58]">celebration</span>
              </h1>

              <p className="mt-4 max-w-[580px] text-base leading-relaxed text-[#756B65] sm:text-lg mx-auto lg:mx-0">
                Our curated event packages can be tailored to the occasion, guest count and budget.
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center lg:justify-start gap-3.5">
                <button
                  type="button"
                  onClick={handleScrollToGrid}
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-[#C85F58] px-8 text-sm font-semibold text-white shadow-[0_12px_24px_rgba(200,95,88,0.22)] transition-all duration-200 hover:bg-[#B8524B] hover:shadow-[0_16px_32px_rgba(200,95,88,0.3)] cursor-pointer"
                >
                  <span>Explore Packages</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>

                <Link
                  to="/services"
                  className="inline-flex h-12 items-center gap-1.5 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] px-6 text-sm font-semibold text-[#211D1B] transition-all duration-200 hover:border-[#C85F58]/40 hover:bg-[#F7F2EC] hover:shadow-[0_4px_12px_rgba(33,29,27,0.06)] cursor-pointer"
                >
                  <span>Custom A-la-carte</span>
                  <ChevronRight className="h-4 w-4 text-[#756B65]" />
                </Link>
              </div>

              {/* Mobile Hero Image */}
              <div className="relative mx-auto mt-7 h-[280px] w-full max-w-[620px] sm:h-[360px] lg:hidden">
                <div className="h-full w-full overflow-hidden rounded-tl-[120px] sm:rounded-tl-[160px] rounded-tr-[24px] rounded-b-[24px] border border-[#E8DDD3] shadow-[0_18px_42px_rgba(33,29,27,0.1)] bg-[#FFFDFC]">
                  <img
                    src="https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1400&q=85"
                    alt="Opulent banquet table with golden candelabras and floral centerpieces by Azera"
                    className="h-full w-full object-cover"
                    style={{ objectPosition: 'center 46%' }}
                  />
                </div>

                <div className="absolute bottom-4 left-4 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-xl border border-[#E8DDD3] px-3.5 py-2.5 shadow-md flex items-center gap-3">
                  <div className="flex -space-x-1.5">
                    <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=60&q=80" alt="" className="h-7 w-7 rounded-full border-2 border-white object-cover" />
                    <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=60&q=80" alt="" className="h-7 w-7 rounded-full border-2 border-white object-cover" />
                    <span className="h-7 w-7 rounded-full border-2 border-white bg-[#FCECE8] flex items-center justify-center text-[10px] font-semibold text-[#C85F58]">+12</span>
                  </div>
                  <div className="flex flex-col">
                    <p className="text-xs font-bold text-[#211D1B]">4 Signature Packages</p>
                    <p className="text-[10px] text-[#756B65]">Full planning, catering &amp; decor</p>
                  </div>
                </div>
              </div>

              {/* 3 Core Highlights */}
              <ul className="mt-7 grid w-full max-w-[560px] gap-3 border-t border-[#E8DDD3] pt-4 sm:grid-cols-3 mx-auto lg:mx-0 text-left">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Fixed Pricing
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Transparent in ETB
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Curated Bundles
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Planning, Decor &amp; Food
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Zero Stress
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      On-Day Director
                    </span>
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          2. CORE 4 CATEGORY NAVIGATION (Seamless, Elegant, Centered Capsule)
         ========================================================================= */}
      <section id="packages-grid" className="pt-2 pb-6 sm:pb-8 bg-[#F7F2EC]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="w-full overflow-x-auto no-scrollbar scroll-smooth flex justify-center">
            <div className="inline-flex items-center gap-1.5 p-1.5 rounded-full bg-[#FFFDFC] border border-[#E8DDD3] shadow-[0_2px_12px_rgba(33,29,27,0.04)]">
              {CATEGORY_FILTERS.map((cat) => {
                const isActive = selectedCategory === cat.id;
                const IconComponent = cat.icon;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-[13px] font-bold whitespace-nowrap transition-all duration-200 cursor-pointer shrink-0 ${
                      isActive
                        ? 'bg-[#B95650] text-white shadow-xs'
                        : 'text-[#756B65] hover:text-[#211D1B] hover:bg-[#F7F2EC]'
                    }`}
                  >
                    <IconComponent className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-[#B95650]'}`} />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          3. 4 CORE SIGNATURE PACKAGES SHOWCASE
         ========================================================================= */}
      <section className="pb-12 sm:pb-16 bg-[#F7F2EC]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {filteredPackages.length === 1 ? (
            /* Single Category Spotlight View */
            <div className="max-w-xl mx-auto">
              {filteredPackages.map((pkg) => {
                const isPopular = pkg.popular || pkg.badgeText === 'MOST POPULAR';
                return (
                  <article
                    key={pkg.id}
                    className={`group relative bg-[#FFFDFC] rounded-[28px] border transition-all duration-300 flex flex-col justify-between shadow-[0_12px_36px_rgba(33,29,27,0.06)] hover:shadow-[0_20px_48px_rgba(33,29,27,0.11)] p-5 sm:p-6 ${
                      isPopular
                        ? 'border-2 border-[#B95650] ring-4 ring-[#B95650]/10 shadow-[0_16px_45px_rgba(185,86,80,0.14)]'
                        : 'border-[#E8DDD3] hover:border-[#B95650]/40'
                    }`}
                  >
                    <div>
                      {/* Inset Photo Card */}
                      <div className="relative aspect-[16/10] overflow-hidden rounded-[20px] bg-[#E8DDD3]/30">
                        <img
                          src={pkg.image}
                          alt={pkg.name || pkg.title}
                          className="w-full h-full object-cover transition-transform duration-600 group-hover:scale-105"
                        />
                        {isPopular && (
                          <div className="absolute top-2.5 right-2.5 z-10">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#B95650] text-white px-3 py-1 text-[11px] font-bold uppercase tracking-wider shadow-md">
                              <Sparkles className="w-3.5 h-3.5 text-white" />
                              <span>Most Popular</span>
                            </span>
                          </div>
                        )}
                        <span className="absolute bottom-2.5 left-2.5 bg-[#FFFDFC]/95 backdrop-blur-xs text-[#B95650] font-bold text-[10px] uppercase tracking-wider px-3 py-1 rounded-full border border-[#E8DDD3] shadow-xs">
                          {pkg.eventType?.replace('_', ' ')}
                        </span>
                      </div>

                      <div className="mt-5">
                        <h3 className="text-2xl sm:text-3xl font-black text-[#211D1B] group-hover:text-[#B95650] transition-colors leading-snug">
                          {pkg.name || pkg.title}
                        </h3>
                        <p className="mt-2 text-xs sm:text-sm text-[#756B65] leading-relaxed">
                          {pkg.description}
                        </p>

                        {/* Starting From Price Banner */}
                        <div className="mt-4 py-3 px-4 rounded-2xl bg-[#F7F2EC]/80 border border-[#E8DDD3] text-center">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#B95650] block">
                            Starting from
                          </span>
                          <div className="font-sans font-black text-2xl sm:text-3xl text-[#211D1B] mt-0.5 tracking-tight">
                            {pkg.startingPrice}
                          </div>
                          <span className="text-[10px] text-[#756B65] block mt-0.5 font-medium">
                            Customizable during consultation
                          </span>
                        </div>

                        <div className="mt-4 flex items-center justify-center gap-3 text-xs sm:text-sm text-[#756B65] pb-3.5 border-b border-[#E8DDD3]/60">
                          {pkg.capacityText && (
                            <span className="inline-flex items-center gap-1.5">
                              <Users className="h-4 w-4 text-[#B95650]" />
                              <span>{pkg.capacityText}</span>
                            </span>
                          )}
                          <span className="text-[#E8DDD3]">•</span>
                          {pkg.durationText && (
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="h-4 w-4 text-[#B95650]" />
                              <span>{pkg.durationText}</span>
                            </span>
                          )}
                        </div>

                        <div className="mt-5">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#B95650] mb-3">
                            Included In Package:
                          </h4>
                          <ul className="space-y-2.5">
                            {(pkg.inclusions || []).map((inc, i) => (
                              <li key={i} className="flex items-start gap-2.5 text-xs sm:text-sm text-[#211D1B] leading-snug">
                                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#FCECE8] text-[#B95650] mt-0.5">
                                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                                </span>
                                <span className="font-medium text-[#211D1B]">{inc}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 pt-4 border-t border-[#E8DDD3]/60 space-y-2.5">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setDetailModalPackage(pkg)}
                          className="flex-1 py-2.5 px-4 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] hover:border-[#B95650] hover:text-[#B95650] text-[#211D1B] font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                        >
                          <Eye className="w-4 h-4 text-[#756B65]" />
                          <span>View Details</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenBooking(pkg, true)}
                          className="flex-1 py-2.5 px-4 rounded-full border border-[#E8B5A6] bg-[#FCECE8] hover:bg-[#B95650] hover:text-white text-[#B95650] font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                        >
                          <Sliders className="w-4 h-4" />
                          <span>Customize</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleOpenBooking(pkg, false)}
                        className="w-full py-3 px-4 rounded-full bg-[#B95650] hover:bg-[#a84842] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-[0_6px_18px_rgba(185,86,80,0.22)] transition-all cursor-pointer"
                      >
                        <span>Book Package</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </article>
                );
              })}

              <div className="text-center mt-6">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  className="text-xs font-semibold text-[#756B65] hover:text-[#C85F58] inline-flex items-center gap-1.5 cursor-pointer underline"
                >
                  <span>← View all 4 core packages</span>
                </button>
              </div>
            </div>
          ) : (
            /* 4-Column Balanced Grid View for the 4 Core Packages */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-6">
              {filteredPackages.map((pkg) => {
                const isPopular = pkg.popular || pkg.badgeText === 'MOST POPULAR';
                return (
                  <article
                    key={pkg.id}
                    className={`group relative bg-[#FFFDFC] rounded-[28px] border transition-all duration-300 flex flex-col justify-between shadow-[0_12px_36px_rgba(33,29,27,0.06)] hover:shadow-[0_20px_48px_rgba(33,29,27,0.11)] p-5 ${
                      isPopular
                        ? 'border-2 border-[#B95650] ring-4 ring-[#B95650]/10 shadow-[0_16px_45px_rgba(185,86,80,0.14)]'
                        : 'border-[#E8DDD3] hover:border-[#B95650]/40'
                    }`}
                  >
                    <div>
                      {/* Inset Photo Header with clean rounded corners */}
                      <div className="relative aspect-[16/10] overflow-hidden rounded-[20px] bg-[#E8DDD3]/30">
                        <img
                          src={pkg.image}
                          alt={pkg.name || pkg.title}
                          className="w-full h-full object-cover transition-transform duration-600 group-hover:scale-105"
                        />
                        {isPopular && (
                          <div className="absolute top-2.5 right-2.5 z-10">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#B95650] text-white px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider shadow-md">
                              <Sparkles className="w-3 h-3 text-white" />
                              <span>Most Popular</span>
                            </span>
                          </div>
                        )}
                        <span className="absolute bottom-2.5 left-2.5 bg-[#FFFDFC]/95 backdrop-blur-xs text-[#B95650] font-bold text-[9.5px] uppercase tracking-wider px-2.5 py-0.5 rounded-full border border-[#E8DDD3] shadow-xs">
                          {pkg.eventType?.replace('_', ' ')}
                        </span>
                      </div>

                      {/* Card Content Body */}
                      <div className="mt-4">
                        <h3 className="text-lg sm:text-[21px] font-bold text-[#211D1B] group-hover:text-[#B95650] transition-colors leading-snug">
                          {pkg.name || pkg.title}
                        </h3>
                        <p className="mt-1.5 text-xs text-[#756B65] leading-relaxed line-clamp-2 min-h-[32px]">
                          {pkg.description}
                        </p>

                        {/* Starting From Price Banner */}
                        <div className="mt-3.5 py-2.5 px-3 rounded-2xl bg-[#F7F2EC] border border-[#E8DDD3] text-center">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#B95650] block">
                            Starting from
                          </span>
                          <div className="font-sans font-black text-xl sm:text-[22px] text-[#211D1B] mt-0.5 tracking-tight">
                            {pkg.startingPrice}
                          </div>
                          <span className="text-[10px] text-[#756B65] block mt-0.5 font-medium">
                            Customizable during consultation
                          </span>
                        </div>

                        {/* Capacity & Duration Specifications */}
                        <div className="mt-3 flex items-center justify-center gap-2.5 text-[11px] text-[#756B65] pb-3 border-b border-[#E8DDD3]/60">
                          {pkg.capacityText && (
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-3.5 w-3.5 text-[#B95650]" />
                              <span>{pkg.capacityText}</span>
                            </span>
                          )}
                          <span className="text-[#E8DDD3]">•</span>
                          {pkg.durationText && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-[#B95650]" />
                              <span>{pkg.durationText}</span>
                            </span>
                          )}
                        </div>

                        {/* Key Inclusions Checklist with Circular Terracotta Checkmarks */}
                        <div className="mt-3.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#B95650] block mb-2">
                            Included in Package:
                          </span>
                          <ul className="space-y-1.5">
                            {(pkg.inclusions || []).slice(0, 4).map((inc, i) => (
                              <li key={i} className="flex items-start gap-2 text-xs text-[#211D1B] leading-snug">
                                <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#FCECE8] text-[#B95650] mt-0.5">
                                  <Check className="h-2 w-2 stroke-[3]" />
                                </span>
                                <span className="font-medium text-[#211D1B] line-clamp-1">{inc}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>

                    {/* Action Flow - Cohesive 3-Action Layout matching brand */}
                    <div className="mt-5 pt-3.5 border-t border-[#E8DDD3]/60 space-y-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailModalPackage(pkg)}
                          className="flex-1 py-2 px-3 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] hover:border-[#B95650] hover:text-[#B95650] text-[#211D1B] font-bold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#756B65]" />
                          <span>Details</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenBooking(pkg, true)}
                          className="flex-1 py-2 px-3 rounded-full border border-[#E8B5A6] bg-[#FCECE8] hover:bg-[#B95650] hover:text-white text-[#B95650] font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>Customize</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleOpenBooking(pkg, false)}
                        className="w-full py-2.5 px-4 rounded-full bg-[#B95650] hover:bg-[#a84842] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-[0_4px_14px_rgba(185,86,80,0.22)] transition-all cursor-pointer"
                      >
                        <span>Book Package</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* =========================================================================
          4. CUSTOMIZE YOUR EVENT / BUILD A PACKAGE AROUND YOUR EVENT
             (Highlights Modular Customization for Corporate, Concerts, Graduations, etc.)
         ========================================================================= */}
      <section className="py-12 sm:py-16 bg-[#FFFDFC] border-y border-[#E8DDD3] relative overflow-hidden">
        {/* Subtle decorative botanical flourish on right */}
        <div className="pointer-events-none absolute -bottom-8 -right-8 w-44 h-44 text-[#C85F58]/20 hidden lg:block" aria-hidden="true">
          <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M 85 95 C 82 55, 52 30, 12 18" strokeLinecap="round" />
            <path d="M 68 70 C 82 64, 88 48, 78 40 C 68 46, 64 60, 68 70 Z" fill="currentColor" fillOpacity="0.3" />
            <path d="M 48 48 C 60 35, 55 20, 42 24 C 38 36, 44 44, 48 48 Z" fill="currentColor" fillOpacity="0.3" />
          </svg>
        </div>

        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-[28px] border border-[#E8DDD3] bg-[#F7F2EC]/80 p-6 sm:p-8 lg:p-12 shadow-xs">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              {/* Left Column: Heading, Subtitle & Button */}
              <div className="lg:col-span-5 text-center lg:text-left">
                <div className="inline-flex items-center gap-2 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-[#C85F58] mb-2">
                  <span className="h-px w-6 bg-[#E8B5A6]" aria-hidden="true" />
                  <span>CUSTOMIZE YOUR EVENT</span>
                  <span className="h-px w-6 bg-[#E8B5A6]" aria-hidden="true" />
                </div>

                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#211D1B] leading-tight tracking-tight">
                  Build a package around your event
                </h2>

                <p className="mt-3 text-xs sm:text-sm leading-relaxed text-[#756B65]">
                  Planning a Corporate Gala, Concert, Graduation, or Housewarming? Select only the exact services you need, and our coordinators will craft a customized quotation tailored to your guest count and budget.
                </p>

                <div className="mt-6 flex justify-center lg:justify-start">
                  <Link
                    to="/services"
                    className="inline-flex items-center gap-2 rounded-full bg-[#C85F58] px-7 py-3 text-xs sm:text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#B8524B] hover:shadow-md cursor-pointer"
                  >
                    <span>Create Custom Plan</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>

              {/* Right Column: 3-Step Horizontal Visual Process Connected with Arrows */}
              <div className="lg:col-span-7">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                  {/* Step 1 */}
                  <div className="flex-1 w-full flex flex-col items-center text-center p-5 bg-[#FFFDFC] rounded-2xl border border-[#E8DDD3] shadow-2xs">
                    <div className="w-12 h-12 rounded-full bg-[#FCECE8] flex items-center justify-center text-[#C85F58] mb-3">
                      <Calendar className="w-6 h-6" />
                    </div>
                    <h3 className="text-xs sm:text-sm font-bold text-[#211D1B]">1. Choose your event</h3>
                    <p className="mt-1 text-[11px] text-[#756B65] leading-snug">
                      Tell us what you&rsquo;re celebrating.
                    </p>
                  </div>

                  {/* Connecting Arrow 1 */}
                  <div className="hidden sm:flex text-[#E8B5A6] shrink-0">
                    <ArrowRight className="w-5 h-5" />
                  </div>

                  {/* Step 2 */}
                  <div className="flex-1 w-full flex flex-col items-center text-center p-5 bg-[#FFFDFC] rounded-2xl border border-[#E8DDD3] shadow-2xs">
                    <div className="w-12 h-12 rounded-full bg-[#FCECE8] flex items-center justify-center text-[#C85F58] mb-3">
                      <Sliders className="w-6 h-6" />
                    </div>
                    <h3 className="text-xs sm:text-sm font-bold text-[#211D1B]">2. Select the services</h3>
                    <p className="mt-1 text-[11px] text-[#756B65] leading-snug">
                      Pick the services you need.
                    </p>
                  </div>

                  {/* Connecting Arrow 2 */}
                  <div className="hidden sm:flex text-[#E8B5A6] shrink-0">
                    <ArrowRight className="w-5 h-5" />
                  </div>

                  {/* Step 3 */}
                  <div className="flex-1 w-full flex flex-col items-center text-center p-5 bg-[#FFFDFC] rounded-2xl border border-[#E8DDD3] shadow-2xs">
                    <div className="w-12 h-12 rounded-full bg-[#FCECE8] flex items-center justify-center text-[#C85F58] mb-3">
                      <ShieldCheck className="w-6 h-6" />
                    </div>
                    <h3 className="text-xs sm:text-sm font-bold text-[#211D1B]">3. Get your tailored quote</h3>
                    <p className="mt-1 text-[11px] text-[#756B65] leading-snug">
                      Receive a custom plan from our team.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          5. FREQUENTLY ASKED QUESTIONS SECTION (Balanced 2-Column Layout Matched to Mockup)
         ========================================================================= */}
      <section className="py-14 sm:py-20 bg-[#F7F2EC]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left Column: Visual Photo Card on Top + Editorial Copy Below */}
            <div className="lg:col-span-5 flex flex-col">
              {/* Photo Card */}
              <div className="aspect-[16/10] sm:aspect-[4/3] rounded-[24px] overflow-hidden border border-[#E8DDD3] shadow-[0_12px_32px_rgba(33,29,27,0.08)] bg-[#FFFDFC]">
                <img
                  src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1200&q=85"
                  alt="Floral centerpiece with candlelights by Azera"
                  className="w-full h-full object-cover transition-transform duration-700 hover:scale-105"
                />
              </div>

              {/* Editorial Copy directly under the photo */}
              <div className="mt-6 sm:mt-8">
                <div className="inline-flex items-center gap-2 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-[#B95650] mb-2">
                  <span className="h-px w-6 bg-[#E8B5A6]" aria-hidden="true" />
                  <span>FREQUENTLY ASKED QUESTIONS</span>
                </div>

                <h2 className="text-3xl sm:text-4xl font-black text-[#211D1B] leading-tight tracking-tight">
                  Have Questions?
                </h2>

                <p className="mt-2.5 text-xs sm:text-sm text-[#756B65] leading-relaxed max-w-md">
                  Find quick answers to common questions about our 4 core packages, pricing and consultation.
                </p>

                <div className="mt-5">
                  <Link
                    to="/how-it-works"
                    className="inline-flex items-center gap-2 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#211D1B] hover:border-[#B95650] hover:text-[#B95650] transition-colors shadow-xs"
                  >
                    <span>View All FAQs</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>

            {/* Right Column: Pill-Styled Accordion Questions */}
            <div className="lg:col-span-7 space-y-3.5 pt-1 lg:pt-0">
              {PACKAGE_FAQS.map((faq, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div
                    key={idx}
                    className="rounded-2xl border border-[#E8DDD3] bg-[#FFFDFC] overflow-hidden transition-all duration-200 hover:border-[#B95650]/40 shadow-[0_2px_8px_rgba(33,29,27,0.02)]"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqIndex(isOpen ? -1 : idx)}
                      className="w-full flex items-center justify-between p-4 sm:p-5 text-left cursor-pointer focus:outline-none"
                    >
                      <span className="font-bold text-[15px] sm:text-[16px] text-[#211D1B] pr-4">
                        {faq.q}
                      </span>
                      <span className="w-7 h-7 rounded-full bg-[#FCECE8] flex items-center justify-center text-[#B95650] shrink-0 text-xs font-bold transition-transform duration-200">
                        {isOpen ? <Minus className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4.5 sm:px-6 sm:pb-5 pt-0 text-xs sm:text-[13px] leading-relaxed text-[#756B65] border-t border-[#E8DDD3]/40">
                        <p className="mt-3">{faq.a}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          6. PACKAGE DETAILS MODAL
         ========================================================================= */}
      {detailModalPackage && (
        <div
          onClick={() => setDetailModalPackage(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-2xl w-full bg-[#FFFDFC] rounded-[24px] shadow-2xl border border-[#E8DDD3] overflow-hidden my-8 animate-zoom-in max-h-[90vh] flex flex-col"
          >
            {/* Modal Header */}
            <div className="relative aspect-[16/8] overflow-hidden bg-[#211D1B] shrink-0">
              <img
                src={detailModalPackage.image}
                alt={detailModalPackage.name || detailModalPackage.title}
                className="w-full h-full object-cover opacity-85"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/20" />
              <button
                onClick={() => setDetailModalPackage(null)}
                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="absolute bottom-4 left-6 right-6 text-white">
                <span className="text-[10px] font-bold uppercase tracking-wider bg-[#B95650] px-2.5 py-0.5 rounded-full inline-block mb-1.5">
                  {detailModalPackage.eventType?.replace('_', ' ')}
                </span>
                <h3 className="text-2xl sm:text-3xl font-black leading-tight text-white">
                  {detailModalPackage.name || detailModalPackage.title}
                </h3>
                <div className="flex items-center gap-4 mt-1.5 text-xs text-white/90">
                  <span>👥 {detailModalPackage.capacityText}</span>
                  <span>⏳ {detailModalPackage.durationText}</span>
                  <span className="font-bold text-[#E8B5A6]">{detailModalPackage.startingPrice}</span>
                </div>
              </div>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1 text-[#211D1B]">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#756B65] mb-1">
                  Package Overview
                </h4>
                <p className="text-xs sm:text-sm text-[#211D1B] leading-relaxed">
                  {detailModalPackage.description}
                </p>
              </div>

              {/* Inclusions */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#B95650] mb-2 flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-[#B95650]" />
                  <span>Full Included Deliverables (Baseline):</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(detailModalPackage.inclusions || []).map((inc, i) => (
                    <div
                      key={i}
                      className="p-2.5 rounded-xl bg-[#F7F2EC]/80 border border-[#E8DDD3] text-xs text-[#211D1B] flex items-start gap-2"
                    >
                      <Check className="w-3.5 h-3.5 text-[#B95650] shrink-0 mt-0.5" />
                      <span className="leading-snug">{inc}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Exclusions */}
              {(detailModalPackage.exclusions || []).length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#756B65] mb-2 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
                    <span>Clear Exclusions:</span>
                  </h4>
                  <ul className="space-y-1.5">
                    {detailModalPackage.exclusions.map((exc, i) => (
                      <li key={i} className="text-xs text-[#756B65] flex items-start gap-2">
                        <span className="text-slate-400 shrink-0 mt-0.5">•</span>
                        <span>{exc}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Consultation Guarantee Note */}
              <div className="p-3.5 rounded-xl bg-[#FCECE8]/60 border border-[#E8B5A6]/60 text-xs text-[#211D1B]">
                <div className="font-bold text-[#B95650] flex items-center gap-1.5 mb-1">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Customization &amp; Quotation Guarantee</span>
                </div>
                <p className="text-[11px] text-[#756B65] leading-relaxed">
                  Selecting this package does not auto-confirm your event. Your assigned coordinator will review your preferred date, consult with you to add extra services or remove items you don&rsquo;t need, and issue an itemized official quotation.
                </p>
              </div>
            </div>

            {/* Modal Action Footer */}
            <div className="p-4 sm:p-5 bg-[#F7F2EC] border-t border-[#E8DDD3] flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <div className="text-center sm:text-left">
                <span className="text-[10px] uppercase font-bold text-[#756B65] block">
                  Starting Baseline Investment
                </span>
                <span className="font-sans font-black text-xl text-[#B95650]">
                  {detailModalPackage.startingPrice}
                </span>
              </div>

              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    const target = detailModalPackage;
                    setDetailModalPackage(null);
                    handleOpenBooking(target, true);
                  }}
                  className="flex-1 sm:flex-none py-2.5 px-4 rounded-full border border-[#B95650] bg-[#FFFDFC] hover:bg-[#FCECE8] text-[#B95650] text-xs font-semibold transition cursor-pointer"
                >
                  Customize Package
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = detailModalPackage;
                    setDetailModalPackage(null);
                    handleOpenBooking(target, false);
                  }}
                  className="flex-1 sm:flex-none py-2.5 px-6 rounded-full bg-[#B95650] hover:bg-[#a84842] text-white text-xs font-semibold shadow-xs transition cursor-pointer"
                >
                  Book Package
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          7. INTERACTIVE DUAL-PATH BOOKING MODAL
         ========================================================================= */}
      <BookingModal
        key={`${selectedPackageForBooking?.id || 'none'}-${isCustomizeMode}`}
        isOpen={isBookingOpen}
        onClose={() => {
          setIsBookingOpen(false);
          setSelectedPackageForBooking(null);
          setIsCustomizeMode(false);
        }}
        preselectedPackage={selectedPackageForBooking}
        initialCategory={selectedPackageForBooking?.eventType || 'WEDDING'}
        initialCustomizeMode={isCustomizeMode}
      />
    </main>
  );
}

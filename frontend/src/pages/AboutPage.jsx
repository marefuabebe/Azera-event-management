import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowLeft,
  Calendar,
  Smile,
  Star,
  MapPin,
  Gem,
  Handshake,
  Lightbulb,
  Heart,
  Sparkles,
  ShieldCheck,
  Utensils,
  Clock,
  Award,
  ChevronRight
} from 'lucide-react';
import BookingModal from '../components/booking/BookingModal';

const STATS = [
  { icon: Calendar, value: '500+', label: 'Events Organized' },
  { icon: Smile, value: '98%', label: 'Happy Clients' },
  { icon: Star, value: '5.0', label: 'Client Rating' },
  { icon: MapPin, value: 'Across Ethiopia', label: 'Serving Nationwide' }
];

const PILLARS = [
  { icon: Gem, title: 'Professional', subtitle: 'Event Planning' },
  { icon: Handshake, title: 'Reliable & Trusted', subtitle: 'Service' },
  { icon: Lightbulb, title: 'Creative Solutions', subtitle: '' },
  { icon: Heart, title: 'Your Happiness', subtitle: 'Our Priority' }
];

const WHY_CHOOSE_FEATURES = [
  {
    icon: Sparkles,
    title: 'Turnkey Production',
    description: 'Complete end-to-end planning, from theme concept and floor mapping to live day-of execution.'
  },
  {
    icon: Award,
    title: 'Artisanal Decor',
    description: 'Custom botanical floral arches, lighting installations, and luxury bespoke stage styling.'
  },
  {
    icon: Utensils,
    title: 'Gourmet Catering',
    description: 'Authentic traditional Habesha banquets and modern international dining curated to perfection.'
  },
  {
    icon: Clock,
    title: 'Dedicated Concierge',
    description: 'On-site event directors and bilingual coordinators guaranteeing a calm, stress-free celebration.'
  }
];

const TEAM_MEMBERS = [
  {
    name: 'Marefu Abebe',
    role: 'Founder & CEO',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=350&h=350&q=85'
  },
  {
    name: 'Selam Tadesse',
    role: 'Event Planner',
    avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=350&h=350&q=85'
  },
  {
    name: 'Daniel Mamo',
    role: 'Creative Director',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=350&h=350&q=85'
  },
  {
    name: 'Mekdes Hailu',
    role: 'Client Relations',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=350&h=350&q=85'
  }
];

const TESTIMONIALS = [
  {
    quote: 'Azera made our wedding truly magical. Everything was perfect — from the decoration to the service!',
    author: 'Fitsum Alemu',
    role: 'Wedding Client',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&h=200&q=85',
    image: '/images/hero-wedding.jpg'
  },
  {
    quote: 'Our corporate summit was orchestrated with absolute precision. The staging, bilingual coordination, and hospitality set a new benchmark.',
    author: 'Dawit Bekele',
    role: 'Corporate Client',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&h=200&q=85',
    image: 'https://images.unsplash.com/photo-1511795409834-ef04bbd61622?auto=format&fit=crop&w=1200&q=85'
  },
  {
    quote: 'From traditional Habesha customs to contemporary ballroom grandeur, Azera made our families feel deeply honored and overjoyed.',
    author: 'Hanan Mohammed',
    role: 'Family Celebration',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&h=200&q=85',
    image: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=85'
  },
  {
    quote: 'Stress-free coordination from start to finish. Our anniversary gala ran flawlessly on schedule without a single hitch.',
    author: 'Ermias Tadesse',
    role: 'Anniversary Gala',
    avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=200&h=200&q=85',
    image: 'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1200&q=85'
  }
];

export default function AboutPage() {
  const [activeTestimonial, setActiveTestimonial] = useState(0);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);

  const nextTestimonial = () => {
    setActiveTestimonial((prev) => (prev + 1) % TESTIMONIALS.length);
  };

  const prevTestimonial = () => {
    setActiveTestimonial((prev) => (prev - 1 + TESTIMONIALS.length) % TESTIMONIALS.length);
  };

  const currentTestimonial = TESTIMONIALS[activeTestimonial];

  return (
    <main className="min-h-screen bg-[#F7F2EC] text-[#211D1B]">
      {/* =========================================================================
          1. HERO SECTION: Turning Moments into Lasting Memories
          Matched to Home/Packages Hero Architecture: Full-Height Right Visual Panel
         ========================================================================= */}
      <section className="relative overflow-hidden bg-[#F7F2EC] text-[#211D1B] min-h-[85vh] lg:min-h-[580px] xl:min-h-[640px] flex items-center">
        {/* Full-height right side image panel matching Home page hero architecture */}
        <div className="hidden lg:block absolute inset-y-0 right-0 w-[48%] xl:w-[50%] z-0 p-4 lg:py-6 lg:pr-6 xl:pr-10 pointer-events-none">
          <div className="relative h-full w-full overflow-hidden rounded-tl-[180px] sm:rounded-tl-[240px] lg:rounded-tl-[280px] rounded-tr-[28px] rounded-br-[28px] rounded-bl-[28px] shadow-[0_24px_55px_rgba(33,29,27,0.13)] border border-[#E8DDD3]/90 bg-[#FFFDFC]">
            <img
              src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1600&q=85"
              alt="Opulent floral arch ceremony and celebration hall by Azera"
              className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
              style={{ objectPosition: 'center 46%' }}
              onError={(e) => {
                e.currentTarget.src = '/images/moments-arch.jpg';
              }}
            />
            {/* Subtle natural gradient to blend edges */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />

            {/* Floating credentials badge - matching Home page hero */}
            <div className="absolute bottom-6 left-6 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-2xl shadow-[0_16px_36px_rgba(33,29,27,0.12)] border border-[#E8DDD3] px-5 py-3.5 flex items-center gap-3.5">
              <div className="flex -space-x-2">
                <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <img src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=80&q=80" alt="" className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] object-cover" />
                <span className="h-8 w-8 rounded-full border-2 border-[#FFFDFC] bg-[#FCECE8] flex items-center justify-center text-[11px] font-bold text-[#C85F58]">500+</span>
              </div>
              <div className="flex flex-col">
                <p className="text-xs font-bold text-[#211D1B]">500+ Celebrations Created</p>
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
                <span>ABOUT AZERA • ETHIOPIAN EVENT DESIGN STUDIO</span>
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
              </div>

              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] xl:text-[62px] font-normal leading-[1.0] text-[#211D1B] tracking-tight">
                Turning Moments <br />
                into Lasting <span className="italic font-normal text-[#C85F58]">Memories</span>
              </h1>

              <p className="mt-5 max-w-[580px] text-base leading-relaxed text-[#756B65] sm:text-lg mx-auto lg:mx-0">
                At Azera, we believe every celebration is more than an event — it&rsquo;s a story of joy, honor, and togetherness.
                <span className="mt-2 block text-[#211D1B]/80 font-medium">From intimate traditional Shimglina customs to grand ballroom galas across Ethiopia, we orchestrate every detail with artistry and devotion.</span>
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center lg:justify-start gap-3.5">
                <Link
                  to="/services"
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-[#C85F58] px-8 text-sm font-semibold text-white shadow-[0_12px_24px_rgba(200,95,88,0.22)] transition-all duration-200 hover:bg-[#B8524B] hover:shadow-[0_16px_32px_rgba(200,95,88,0.3)] cursor-pointer"
                >
                  <span>Explore Our Services</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>

                <button
                  type="button"
                  onClick={() => setIsBookingModalOpen(true)}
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
                    src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1600&q=85"
                    alt="Opulent floral arch ceremony and celebration hall by Azera"
                    className="h-full w-full object-cover"
                    style={{ objectPosition: 'center 46%' }}
                    onError={(e) => {
                      e.currentTarget.src = '/images/moments-arch.jpg';
                    }}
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
                    <p className="text-xs font-bold text-[#211D1B]">500+ Celebrations Created</p>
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
                      Trusted Planners
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Bespoke Design
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Floral &amp; Staging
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
                      On-Day Concierge
                    </span>
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          2. SECTION: OUR STORY / Who We Are
          Left: Overlapping Polaroids with "Azera ♡" Sticker
          Center: Editorial Narrative & Button
          Right: 4 Key Value Pillars (Professional, Reliable, Creative, Your Happiness)
         ========================================================================= */}
      <section className="pt-6 pb-12 sm:pt-8 sm:pb-16 lg:pt-8 lg:pb-18 bg-[#F7F2EC]">
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-8">
            {/* Left: 2 Tilted Overlapping Polaroids */}
            <div className="lg:col-span-5 flex items-center justify-center lg:justify-start">
              <div className="relative flex items-center justify-center py-6 sm:py-8">
                {/* Botanical flourish on bottom-left */}
                <div className="pointer-events-none absolute -bottom-8 -left-6 w-28 h-28 text-[#C85F58]/40 opacity-80 hidden sm:block" aria-hidden="true">
                  <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M 15 95 C 18 55, 48 30, 88 18" strokeLinecap="round" />
                    <path d="M 32 70 C 18 64, 12 48, 22 40 C 32 46, 36 60, 32 70 Z" fill="currentColor" fillOpacity="0.25" />
                    <path d="M 52 48 C 40 35, 45 20, 58 24 C 62 36, 56 44, 52 48 Z" fill="currentColor" fillOpacity="0.25" />
                    <path d="M 72 32 C 64 22, 70 10, 82 12 C 84 22, 78 28, 72 32 Z" fill="currentColor" fillOpacity="0.25" />
                  </svg>
                </div>

                {/* Polaroid 1 (Left - Traditional Habesha Wedding Couple) - IN FRONT */}
                <div className="relative z-20 -rotate-6 transform bg-white p-2.5 pb-9 sm:pb-11 shadow-[0_18px_38px_rgba(33,29,27,0.16)] ring-1 ring-black/5 rounded-xs transition-all duration-300 hover:rotate-0 hover:scale-105 w-44 sm:w-52">
                  <div className="aspect-[4/5] w-full overflow-hidden bg-[#F0E6DE]">
                    <img
                      src="/images/hero-wedding.jpg"
                      alt="Traditional Ethiopian Wedding Couple"
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=600&q=80';
                      }}
                    />
                  </div>
                  {/* Handwritten Sweet Sticker */}
                  <div className="absolute -bottom-2.5 -right-3 rotate-[-4deg] rounded-full border border-[#F2DDD7] bg-white px-3.5 py-1 shadow-md z-30">
                    <span className="font-serif italic text-xs sm:text-[13px] font-bold text-[#C85F58]">
                      Azera ♡
                    </span>
                  </div>
                </div>

                {/* Polaroid 2 (Right - Luxury Banquet Reception Setup) - TUCKED BEHIND */}
                <div className="relative z-10 rotate-4 transform -ml-10 sm:-ml-12 bg-white p-2.5 pb-9 sm:pb-11 shadow-[0_14px_30px_rgba(33,29,27,0.12)] ring-1 ring-black/5 rounded-xs transition-all duration-300 hover:rotate-0 hover:scale-105 w-42 sm:w-50">
                  <div className="aspect-[4/5] w-full overflow-hidden bg-[#F0E6DE]">
                    <img
                      src="https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=800&q=85"
                      alt="Elegant wedding reception tables"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Center: Narrative Copy & Button */}
            <div className="lg:col-span-4 text-center lg:text-left px-2 sm:px-4">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#C85F58]">
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
                <span>OUR STORY</span>
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
              </div>

              <h2 className="mt-3 font-serif text-3xl sm:text-4xl lg:text-[40px] font-normal leading-tight text-[#211D1B] tracking-tight">
                Who We Are
              </h2>

              <p className="mt-4 text-xs sm:text-[13.5px] leading-relaxed text-[#756B65]">
                Azera is a premier event planning and management company in Ethiopia. We specialize in creating elegant, memorable and well-organized events — from weddings and birthdays to traditional ceremonies and corporate events.
              </p>

              <p className="mt-3 text-xs sm:text-[13.5px] leading-relaxed text-[#756B65]">
                With a passion for perfection and a commitment to excellence, we turn your ideas into unforgettable celebrations.
              </p>

              <div className="mt-6 flex justify-center lg:justify-start">
                <button
                  type="button"
                  onClick={() => setIsBookingModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#C85F58] px-6 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#B8524B] hover:shadow-md cursor-pointer"
                >
                  <span>Learn More About Us</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Right: 4 Value Pillars */}
            <div className="lg:col-span-3 flex flex-col justify-center space-y-4 sm:space-y-5 border-t lg:border-t-0 lg:border-l border-[#E8DDD3] pt-6 lg:pt-0 lg:pl-6 sm:pl-8">
              {PILLARS.map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <div key={pillar.title} className="flex items-center gap-3.5 group">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFFDFC] text-[#C85F58] border border-[#E8DDD3] shadow-xs transition-all duration-200 group-hover:bg-[#C85F58] group-hover:text-white group-hover:border-[#C85F58]">
                      <Icon className="h-5 w-5" strokeWidth={1.8} />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-semibold text-[#211D1B]">
                        {pillar.title}
                      </h4>
                      {pillar.subtitle ? (
                        <p className="text-[11px] sm:text-xs text-[#756B65]">
                          {pillar.subtitle}
                        </p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          3. SECTION: KEY METRICS STRIP (Stats Bar)
          500+ Events Organized | 98% Happy Clients | 5.0 Client Rating | Across Ethiopia
         ========================================================================= */}
      <section className="py-6 sm:py-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-[22px] border border-[#E8DDD3] bg-[#FFFDFC] px-6 py-6 sm:px-8 sm:py-7 shadow-xs">
            <div className="grid grid-cols-2 gap-6 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-[#E8DDD3]">
              {STATS.map((stat) => {
                const Icon = stat.icon;
                return (
                  <div key={stat.label} className="flex items-center gap-4 px-2 lg:px-6">
                    <Icon className="h-7 w-7 text-[#C85F58] shrink-0" strokeWidth={1.6} />
                    <div>
                      <span className="block font-serif text-xl sm:text-2xl font-bold text-[#211D1B]">
                        {stat.value}
                      </span>
                      <span className="text-[11px] sm:text-xs font-medium text-[#756B65]">
                        {stat.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          4. SECTION: OUR COMMITMENT / Why Choose Azera?
          Asymmetrical Editorial Composition:
          Left: Elegant Oversized Heading, Narrative & Dual CTAs
          Right: Overlapping Event Photography + Floating Trust Badge
          Below: Four Benefit Features with Refined Separators
         ========================================================================= */}
      <section className="relative overflow-hidden bg-[#F7F2EC] py-16 sm:py-20 lg:py-24 border-y border-[#E8DDD3]">
        {/* Soft background ambient gradient glow */}
        <div className="pointer-events-none absolute -left-24 top-1/4 h-80 w-80 rounded-full bg-[#C85F58]/5 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-24 bottom-1/4 h-96 w-96 rounded-full bg-[#C85F58]/5 blur-3xl" aria-hidden="true" />

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Top Asymmetrical Editorial Layout */}
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-14 xl:gap-16">
            {/* Left Column: Heading, Story & CTA */}
            <div className="lg:col-span-5 text-left">
              <div className="inline-flex items-center gap-2.5 text-[11px] font-bold uppercase tracking-[0.2em] text-[#C85F58]">
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
                <span>OUR COMMITMENT</span>
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
              </div>

              <h2 className="mt-3.5 font-serif text-3xl sm:text-4xl lg:text-[44px] font-normal leading-[1.12] tracking-tight text-[#211D1B]">
                Why Choose <br className="hidden sm:inline" />
                <span className="italic font-normal text-[#C85F58]">Azera</span>?
              </h2>

              <p className="mt-5 text-sm sm:text-[15px] leading-relaxed text-[#756B65]">
                We go far beyond ordinary event planning. From intimate family milestones to grand matrimonial galas and high-profile corporate summits across Ethiopia, our team orchestrates every dimension with bespoke artistry and precision.
              </p>

              <p className="mt-3.5 text-sm sm:text-[15px] leading-relaxed text-[#756B65]">
                With comprehensive vendor curation, custom floral stage architecture, and calm on-site direction, we ensure you stay fully immersed in the joy of celebration while we manage every moving piece flawlessly.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  to="/services"
                  className="inline-flex items-center gap-2.5 rounded-full bg-[#C85F58] px-7 py-3.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:bg-[#B8524B] hover:shadow-md cursor-pointer"
                >
                  <span>Discover Our Services</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={() => setIsBookingModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] px-6 py-3.5 text-xs sm:text-sm font-semibold text-[#211D1B] transition-all hover:border-[#C85F58] hover:text-[#C85F58] cursor-pointer shadow-xs"
                >
                  <span>Book Consultation</span>
                </button>
              </div>
            </div>

            {/* Right Column: Creative Overlapping Photography with Floating Trust Badge */}
            <div className="lg:col-span-7">
              <div className="relative mx-auto max-w-lg lg:max-w-none pt-4 sm:pt-6 pb-8 sm:pb-10 pl-2 sm:pl-4 pr-2">
                {/* Subtle delicate circular ornament SVG */}
                <div className="pointer-events-none absolute right-4 -top-6 w-40 h-40 text-[#C85F58]/15 hidden sm:block" aria-hidden="true">
                  <svg viewBox="0 0 160 160" fill="none" stroke="currentColor" strokeWidth="1.2">
                    <circle cx="80" cy="80" r="70" strokeDasharray="4 6" />
                    <circle cx="80" cy="80" r="46" strokeOpacity="0.4" />
                  </svg>
                </div>

                <div className="relative flex items-end justify-center lg:justify-end">
                  {/* Dominant Tall Primary Photo (Grand Banquet / Wedding Hall Setup) */}
                  <div className="relative z-10 w-[72%] sm:w-[68%] overflow-hidden rounded-2xl bg-[#FFFDFC] p-2 shadow-xl ring-1 ring-[#E8DDD3]">
                    <div className="aspect-[4/5] w-full overflow-hidden rounded-xl bg-[#E8DDD3]/40">
                      <img
                        src="https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=85"
                        alt="Bespoke luxury wedding reception hall design by Azera"
                        className="h-full w-full object-cover transition-transform duration-700 ease-out hover:scale-105"
                        loading="lazy"
                      />
                    </div>
                  </div>

                  {/* Overlapping Secondary Photo (Artisanal Floral Table & Candlelight Decor) */}
                  <div className="relative z-20 -ml-16 sm:-ml-28 mb-4 sm:mb-6 w-[56%] sm:w-[54%] overflow-hidden rounded-2xl bg-[#FFFDFC] p-2 shadow-2xl ring-2 ring-white">
                    <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#E8DDD3]/40">
                      <img
                        src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=900&q=85"
                        alt="Artisanal table decor and candlelit floral centerpieces"
                        className="h-full w-full object-cover transition-transform duration-700 ease-out hover:scale-105"
                        loading="lazy"
                      />
                    </div>
                  </div>

                  {/* Floating Trust Information Badge */}
                  <div className="absolute -bottom-4 left-4 sm:left-12 z-30 max-w-[270px] sm:max-w-[290px] rounded-xl border border-[#E8DDD3] bg-[#FFFDFC]/95 p-3.5 sm:p-4 shadow-xl backdrop-blur-md transition-transform duration-300 hover:-translate-y-1">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#C85F58]/10 text-[#C85F58]">
                        <ShieldCheck className="h-6 w-6" strokeWidth={1.8} />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="flex text-amber-500">
                            {[...Array(5)].map((_, i) => (
                              <Star key={i} className="h-3 w-3 fill-amber-500 text-amber-500" />
                            ))}
                          </span>
                          <span className="text-[11px] font-bold text-[#211D1B]">5.0 Rating</span>
                        </div>
                        <p className="mt-0.5 text-xs font-semibold text-[#211D1B] leading-snug">
                          100% On-Time Execution
                        </p>
                        <p className="text-[10px] text-[#756B65]">
                          500+ Celebrations Across Ethiopia
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom: Four Refined Benefit Features with Elegant Separators */}
          <div className="mt-16 sm:mt-20 pt-10 sm:pt-14 border-t border-[#E8DDD3]">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-0 lg:divide-x lg:divide-[#E8DDD3]">
              {WHY_CHOOSE_FEATURES.map((feature, idx) => {
                const Icon = feature.icon;
                return (
                  <div
                    key={feature.title}
                    className={`flex flex-col justify-between ${
                      idx === 0 ? 'lg:pr-8' : idx === 3 ? 'lg:pl-8' : 'lg:px-8'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#C85F58]/10 text-[#C85F58]">
                          <Icon className="h-5 w-5" strokeWidth={1.8} />
                        </div>
                        <h4 className="text-sm sm:text-[15px] font-semibold text-[#211D1B]">
                          {feature.title}
                        </h4>
                      </div>
                      <p className="mt-3 text-xs sm:text-[13px] leading-relaxed text-[#756B65]">
                        {feature.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          5. SECTION: OUR TEAM / Meet Our Team
          Left Copy + 4 Circular Team Member Portraits
         ========================================================================= */}
      <section className="relative py-14 sm:py-20 overflow-hidden bg-[#F7F2EC]">
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-8">
            {/* Left Header & Button */}
            <div className="lg:col-span-4 text-center lg:text-left">
              <div className="inline-flex items-center gap-2.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-[#C85F58]">
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
                <span>OUR TEAM</span>
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
              </div>

              <h2 className="mt-2.5 font-serif text-3xl sm:text-4xl lg:text-[40px] font-normal leading-tight text-[#211D1B] tracking-tight">
                Meet Our Team
              </h2>

              <p className="mt-3.5 text-xs sm:text-[13.5px] leading-relaxed text-[#756B65] max-w-sm mx-auto lg:mx-0">
                A dedicated team of creative professionals working together to make your event special.
              </p>

              <div className="mt-6 flex justify-center lg:justify-start">
                <Link
                  to="/contact"
                  className="inline-flex items-center gap-2 rounded-full bg-[#C85F58] px-6 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#B8524B] hover:shadow cursor-pointer"
                >
                  <span>Get to Know Our Team</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* Right Team Circles */}
            <div className="lg:col-span-8">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 text-center">
                {TEAM_MEMBERS.map((member) => (
                  <div key={member.name} className="flex flex-col items-center group">
                    <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden p-1 ring-4 ring-[#E8DDD3] group-hover:ring-[#C85F58] transition-all duration-300 shadow-md bg-[#FFFDFC]">
                      <img
                        src={member.avatar}
                        alt={member.name}
                        className="h-full w-full rounded-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    </div>
                    <h3 className="mt-3.5 text-xs sm:text-sm font-semibold text-[#211D1B]">
                      {member.name}
                    </h3>
                    <p className="text-[11px] text-[#756B65]">
                      {member.role}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          6. SECTION: TESTIMONIALS / What Our Clients Say
          Interactive Client Showcase Card with Wedding Couple Photo & Carousel
         ========================================================================= */}
      <section className="py-10 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-[26px] border border-[#E8DDD3] bg-[#FFFDFC] p-6 sm:p-8 lg:p-10 shadow-xs">
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
              {/* Left Photo Showcase */}
              <div className="lg:col-span-5">
                <div className="relative aspect-[16/10] sm:aspect-[4/3] w-full overflow-hidden rounded-[20px] shadow-md border-2 border-[#FFFDFC]">
                  <img
                    src={currentTestimonial.image}
                    alt="Azera celebration showcase"
                    className="h-full w-full object-cover transition-transform duration-700 ease-out hover:scale-105"
                  />
                </div>
              </div>

              {/* Right Testimonial Text */}
              <div className="lg:col-span-7 flex flex-col justify-between">
                <div>
                  <div className="inline-flex items-center gap-2.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-[#C85F58]">
                    <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
                    <span>TESTIMONIALS</span>
                    <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
                  </div>

                  <h2 className="mt-2.5 font-serif text-2xl sm:text-3xl lg:text-[34px] font-normal leading-tight text-[#211D1B] tracking-tight">
                    What Our Clients Say
                  </h2>

                  <p className="mt-4 text-xs sm:text-[14px] leading-relaxed text-[#211D1B] italic">
                    &ldquo;{currentTestimonial.quote}&rdquo;
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#E8DDD3]">
                  <div className="flex items-center gap-3">
                    <img
                      src={currentTestimonial.avatar}
                      alt={currentTestimonial.author}
                      className="h-10 w-10 sm:h-11 sm:w-11 rounded-full object-cover border border-[#E8DDD3]"
                    />
                    <div>
                      <h4 className="text-xs sm:text-sm font-semibold text-[#211D1B]">
                        {currentTestimonial.author}
                      </h4>
                      <p className="text-[11px] text-[#756B65]">
                        {currentTestimonial.role}
                      </p>
                    </div>
                    <div className="ml-2 flex items-center gap-0.5 text-[#C85F58]" aria-label="5 out of 5 stars">
                      {[...Array(5)].map((_, i) => (
                        <Star key={i} className="h-3.5 w-3.5 fill-[#C85F58]" />
                      ))}
                    </div>
                  </div>

                  {/* Navigation Arrows */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={prevTestimonial}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E8DDD3] bg-[#FFFDFC] text-[#211D1B] hover:bg-[#C85F58] hover:border-[#C85F58] hover:text-white transition cursor-pointer shadow-xs"
                      aria-label="Previous testimonial"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={nextTestimonial}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E8DDD3] bg-[#FFFDFC] text-[#211D1B] hover:bg-[#C85F58] hover:border-[#C85F58] hover:text-white transition cursor-pointer shadow-xs"
                      aria-label="Next testimonial"
                    >
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Pagination Dots */}
                <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
                  {TESTIMONIALS.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveTestimonial(idx)}
                      className={`h-2 rounded-full transition-all cursor-pointer ${
                        activeTestimonial === idx ? 'w-5 bg-[#C85F58]' : 'w-2 bg-[#E8DDD3]'
                      }`}
                      aria-label={`Go to slide ${idx + 1}`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          7. SECTION: READY TO BEGIN / LET'S CREATE YOUR PERFECT EVENT TOGETHER
          Styled identically to the How It Works page "Ready to begin?" section
         ========================================================================= */}
      <section className="bg-[#F7F2EC] px-4 py-10 sm:px-6 sm:py-12 lg:px-8 lg:py-12">
        <div className="relative mx-auto isolate max-w-7xl overflow-hidden rounded-[20px] bg-[#C85F58] text-[#FFFDFC] shadow-[0_18px_42px_rgba(33,29,27,0.12)]">
          <div className="absolute inset-0" aria-hidden="true">
            <img
              src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1600&q=85"
              alt=""
              className="absolute inset-y-0 right-0 h-full w-full object-cover lg:w-[62%]"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#C85F58]/95 via-[#C85F58]/75 to-[#C85F58]/35 lg:bg-[linear-gradient(90deg,#C85F58_0%,#C85F58_43%,rgba(200,95,88,0.72)_54%,rgba(200,95,88,0)_73%)]" />
            <svg className="absolute inset-0 hidden h-full w-full lg:block" viewBox="0 0 1440 320" preserveAspectRatio="none" fill="none">
              <path d="M760 -12 C 690 42 850 88 770 145 S 700 258 785 332" stroke="#FFFDFC" strokeOpacity=".78" strokeWidth="2" />
            </svg>
          </div>

          <div className="relative z-10 flex min-h-[260px] flex-col justify-center px-6 py-8 sm:px-10 sm:py-9 lg:min-h-[250px] lg:w-[66%] lg:px-12 lg:py-8 xl:px-14">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/80 sm:text-[11px]">
              Ready to begin?
            </p>
            <h2 id="responsibility-heading" className="max-w-[720px] font-serif text-[2rem] font-normal leading-[1.08] tracking-[-0.02em] text-white sm:text-4xl lg:text-[2.7rem]">
              Let&rsquo;s Create Your Perfect Event Together
            </h2>
            <p className="mt-2 max-w-[52ch] text-sm leading-6 text-white/90 sm:text-base sm:leading-7">
              Contact us today and turn your ideas into reality.
            </p>

            <div className="mt-4 flex w-full flex-col gap-3 sm:mt-5 sm:w-auto sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={() => setIsBookingModalOpen(true)}
                className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#FFFDFC] px-5 py-3 text-sm font-semibold text-[#211D1B] shadow-[0_6px_18px_rgba(33,29,27,0.12)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#C85F58]"
              >
                Plan Your Event
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <Link
                to="/contact"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] border border-white/65 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors duration-200 hover:border-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#C85F58]"
              >
                Contact Us
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Booking Consultation Modal */}
      {isBookingModalOpen && (
        <BookingModal
          isOpen={isBookingModalOpen}
          onClose={() => setIsBookingModalOpen(false)}
        />
      )}
    </main>
  );
}
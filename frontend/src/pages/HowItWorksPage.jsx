import React, { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  ClipboardList,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  FileText,
  Handshake,
  Heart,
  LayoutGrid,
  MessagesSquare,
  PartyPopper,
  ShieldCheck,
  Sparkles,
  Clock
} from 'lucide-react';
import SectionBadge from '../components/common/SectionBadge';
import { FAQS } from '../data/mockData';

const steps = [
  {
    title: 'Choose a service',
    description: 'Pick a package or tell us which vendor lanes you need.',
    icon: LayoutGrid
  },
  {
    title: 'Send the brief',
    description: 'Date, venue, guest count, and vision go on one simple form.',
    icon: ClipboardList
  },
  {
    title: 'Review the quote',
    description: 'An Azera planner sends an itemized quotation with clear line items.',
    icon: MessagesSquare
  },
  {
    title: 'Confirm the booking',
    description: 'Sign the contract, secure your date, and we begin orchestrating.',
    icon: FileText
  },
  {
    title: 'Event Preparation',
    description: 'Our team coordinates vendors, schedule, custom floral staging, banquets, and timeline with total precision.',
    icon: CircleCheck
  },
  {
    title: 'Enjoy Your Event',
    description: 'Relax and savor every moment while our directors oversee smooth, stress-free execution.',
    icon: PartyPopper
  }
];

export default function HowItWorksPage() {
  const { onOpenBooking } = useOutletContext();
  const [openFaqIndex, setOpenFaqIndex] = useState(0);

  const renderFaq = (faq, index) => {
    const isOpen = openFaqIndex === index;
    const triggerId = `how-it-works-faq-trigger-${index}`;
    const answerId = `how-it-works-faq-answer-${index}`;

    return (
      <article key={faq.q} className="overflow-hidden rounded-[16px] border border-[#E8DDD3] bg-[#FFFDFC] shadow-xs transition-colors duration-200 hover:border-[#C85F58]/50">
        <button
          id={triggerId}
          type="button"
          onClick={() => setOpenFaqIndex(isOpen ? -1 : index)}
          className="flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-5 px-5 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C85F58]/50 sm:px-6"
          aria-expanded={isOpen}
          aria-controls={answerId}
        >
          <span className="text-[15px] font-semibold leading-6 text-[#211D1B] sm:text-base">{faq.q}</span>
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FCECE8] text-[#C85F58]">
            {isOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>
        <div
          id={answerId}
          role="region"
          aria-labelledby={triggerId}
          hidden={!isOpen}
          className="border-t border-[#E8DDD3] px-5 pb-5 pt-4 text-sm leading-7 text-[#756B65] sm:px-6"
        >
          {faq.a}
        </div>
      </article>
    );
  };

  return (
    <main className="bg-[#F7F2EC] text-[#211D1B]">
      {/* =========================================================================
          1. HERO SECTION: Your Event Journey, Made Effortless
          Matched to Home/Packages Hero Architecture: Full-Height Right Visual Panel
         ========================================================================= */}
      <section className="relative overflow-hidden bg-[#F7F2EC] text-[#211D1B] min-h-[85vh] lg:min-h-[580px] xl:min-h-[640px] flex items-center">
        {/* Full-height right side image panel matching Home page hero architecture */}
        <div className="hidden lg:block absolute inset-y-0 right-0 w-[48%] xl:w-[50%] z-0 p-4 lg:py-6 lg:pr-6 xl:pr-10 pointer-events-none">
          <div className="relative h-full w-full overflow-hidden rounded-tl-[180px] sm:rounded-tl-[240px] lg:rounded-tl-[280px] rounded-tr-[28px] rounded-br-[28px] rounded-bl-[28px] shadow-[0_24px_55px_rgba(33,29,27,0.13)] border border-[#E8DDD3]/90 bg-[#FFFDFC]">
            <img
              src="https://images.pexels.com/photos/7648470/pexels-photo-7648470.jpeg?auto=compress&cs=tinysrgb&w=1800"
              alt="Azera event directors reviewing banquet and celebration layouts together"
              className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
              style={{ objectPosition: 'center 46%' }}
              fetchPriority="high"
            />
            {/* Subtle natural gradient to blend edges */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />

            {/* Floating process journey badge - matching Home page hero */}
            <div className="absolute bottom-6 left-6 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-2xl shadow-[0_16px_36px_rgba(33,29,27,0.12)] border border-[#E8DDD3] px-5 py-3.5 flex flex-col gap-2">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#756B65]">
                Your Event Journey
              </p>
              <div className="flex items-center gap-2.5">
                {['1. Request Brief', '2. Tailored Plan', '3. Grand Celebration'].map((stage, index) => (
                  <React.Fragment key={stage}>
                    <span className={`text-[11px] font-semibold ${index === 2 ? 'text-[#C85F58]' : 'text-[#211D1B]'}`}>
                      {stage}
                    </span>
                    {index < 2 && <ArrowRight className="h-3 w-3 text-[#E8B5A6]" aria-hidden="true" />}
                  </React.Fragment>
                ))}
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
                <span>SEAMLESS CLIENT JOURNEY • 6 SIMPLE STEPS</span>
                <span className="h-px w-6 sm:w-8 bg-[#E8B5A6]" aria-hidden="true" />
              </div>

              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] xl:text-[62px] font-normal leading-[1.0] text-[#211D1B] tracking-tight">
                Your Event Journey, <br />
                <span className="italic font-normal text-[#C85F58]">Made Effortless</span>
              </h1>

              <p className="mt-5 max-w-[580px] text-base leading-relaxed text-[#756B65] sm:text-lg mx-auto lg:mx-0">
                From your initial vision to the final celebratory toast, our proven step-by-step methodology guarantees transparency, calm execution, and complete peace of mind.
                <span className="mt-2 block text-[#211D1B]/80 font-medium">Clear itemized deliverables, agreed contracts, and dedicated day-of event directors.</span>
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center lg:justify-start gap-3.5">
                <button
                  type="button"
                  onClick={onOpenBooking}
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-[#C85F58] px-8 text-sm font-semibold text-white shadow-[0_12px_24px_rgba(200,95,88,0.22)] transition-all duration-200 hover:bg-[#B8524B] hover:shadow-[0_16px_32px_rgba(200,95,88,0.3)] cursor-pointer"
                >
                  <span>Plan Your Event</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>

                <Link
                  to="/services"
                  className="inline-flex h-12 items-center gap-1.5 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] px-6 text-sm font-semibold text-[#211D1B] transition-all duration-200 hover:border-[#C85F58]/40 hover:bg-[#F7F2EC] hover:shadow-[0_4px_12px_rgba(33,29,27,0.06)] cursor-pointer"
                >
                  <span>Explore Services</span>
                  <ChevronRight className="h-4 w-4 text-[#756B65]" />
                </Link>
              </div>

              {/* Mobile Hero Image - Displayed under the hero text on mobile/tablet view */}
              <div className="relative mx-auto mt-8 h-[310px] w-full max-w-[620px] sm:h-[390px] lg:hidden">
                <div className="h-full w-full overflow-hidden rounded-tl-[140px] sm:rounded-tl-[180px] rounded-tr-[24px] rounded-b-[24px] border border-[#E8DDD3] shadow-[0_18px_42px_rgba(33,29,27,0.1)] bg-[#FFFDFC]">
                  <img
                    src="https://images.pexels.com/photos/7648470/pexels-photo-7648470.jpeg?auto=compress&cs=tinysrgb&w=1800"
                    alt="Azera event directors reviewing banquet and celebration layouts together"
                    className="h-full w-full object-cover"
                    style={{ objectPosition: 'center 46%' }}
                  />
                </div>

                {/* Mobile floating journey badge */}
                <div className="absolute bottom-4 left-4 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-xl border border-[#E8DDD3] px-3.5 py-2.5 shadow-md flex items-center gap-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#211D1B]">
                    <span>Brief</span>
                    <ArrowRight className="h-2.5 w-2.5 text-[#E8B5A6]" />
                    <span>Plan</span>
                    <ArrowRight className="h-2.5 w-2.5 text-[#E8B5A6]" />
                    <span className="text-[#C85F58]">Celebrate</span>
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
                      Transparent
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Itemized Line Items
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                      Signed Contract
                    </span>
                    <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                      Guaranteed Scope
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
                      On-Day Directing
                    </span>
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Process Steps */}
      <section className="border-y border-[#E8DDD3] bg-[#FFFDFC] py-16 sm:py-20 lg:py-24" aria-labelledby="process-heading">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto mb-12 max-w-2xl text-center sm:mb-16">
            <SectionBadge className="mb-3">Clear Process</SectionBadge>
            <h2
              id="process-heading"
              className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal leading-[1.08] tracking-tight text-[#211D1B]"
            >
              How It <span className="italic text-[#C85F58]">Works</span>
            </h2>
            <p className="mt-3 text-[15px] sm:text-base leading-relaxed text-[#756B65]">
              Six straightforward steps to design and deliver your perfect celebration.
            </p>
          </div>

          <div className="relative mx-auto max-w-6xl">
            <svg
              className="pointer-events-none absolute inset-0 z-0 hidden h-full w-full lg:block"
              viewBox="0 0 1000 430"
              preserveAspectRatio="none"
              fill="none"
              aria-hidden="true"
            >
              <path d="M165 100 C245 45 420 45 500 100 S755 155 835 100" stroke="#C85F58" strokeOpacity=".35" strokeWidth="2" strokeDasharray="4 6" />
              <path d="M835 100 C980 100 980 320 835 320 C755 375 580 375 500 320 S245 265 165 320" stroke="#C85F58" strokeOpacity=".35" strokeWidth="2" strokeDasharray="4 6" />
            </svg>

            <ol className="relative grid gap-4 before:absolute before:bottom-6 before:left-[15px] before:top-6 before:w-px before:bg-[#E8B5A6] sm:grid-cols-2 sm:before:hidden lg:grid-cols-3 lg:gap-x-7 lg:gap-y-6">
              {steps.map((step, index) => {
                const Icon = step.icon;

                return (
                  <li key={step.title} className="relative z-10 min-w-0 pl-9 sm:pl-0">
                    <article className="h-full min-h-[154px] rounded-[20px] border border-[#E8DDD3] bg-[#FFFDFC] p-5 shadow-[0_8px_20px_rgba(33,29,27,0.03)] transition-all duration-300 hover:-translate-y-1 hover:border-[#C85F58]/50 hover:shadow-[0_16px_32px_rgba(33,29,27,0.08)]">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FCECE8] text-xs font-bold tabular-nums text-[#C85F58]">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <h3 className="text-[15px] font-semibold leading-snug text-[#211D1B] sm:text-base">{step.title}</h3>
                        </div>
                        <Icon className="mt-1 h-5 w-5 shrink-0 text-[#C85F58]" strokeWidth={1.8} aria-hidden="true" />
                      </div>
                      <p className="mt-3 pl-11 text-xs sm:text-[13.5px] leading-relaxed text-[#756B65]">{step.description}</p>
                    </article>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </section>

      {/* 3. Why Choose Azera? */}
      <section className="bg-[#F7F2EC] py-16 sm:py-20 lg:py-24" aria-labelledby="why-azera-heading">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[0.95fr_1.05fr] lg:gap-14 lg:px-8">
          <figure className="relative mx-auto w-full max-w-[620px] overflow-hidden rounded-[22px] border border-[#E8DDD3] bg-[#E8DDD3] shadow-[0_18px_40px_rgba(33,29,27,0.09)] lg:mx-0">
            <img
              src="https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1200&q=85"
              alt="An Azera reception with floral table arrangements"
              className="h-[300px] w-full object-cover sm:h-[360px] lg:h-[400px]"
              loading="lazy"
            />
          </figure>

          <div className="py-1">
            <SectionBadge className="mb-3">Our Standards</SectionBadge>
            <h2 id="why-azera-heading" className="font-serif text-3xl sm:text-4xl font-normal leading-tight tracking-tight text-[#211D1B]">
              Why Choose <span className="italic text-[#C85F58]">Azera</span>?
            </h2>
            <p className="mt-3 max-w-xl text-sm sm:text-base leading-relaxed text-[#756B65]">
              We go far beyond simple planning — we orchestrate memorable, heartfelt celebrations with authentic Ethiopian hospitality and modern luxury flair.
            </p>

            <ul className="mt-8 grid gap-6 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-[#E8DDD3] lg:mt-10" role="list">
              <li className="flex items-start gap-3 sm:flex-col sm:items-center sm:px-4 sm:text-center lg:px-5">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FCECE8] text-[#C85F58] border border-[#E8B5A6]/40">
                  <Handshake className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="pt-2 text-xs sm:text-sm font-semibold leading-snug text-[#211D1B]">Professional Coordination</span>
              </li>
              <li className="flex items-start gap-3 sm:flex-col sm:items-center sm:px-4 sm:text-center lg:px-5">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FCECE8] text-[#C85F58] border border-[#E8B5A6]/40">
                  <BadgeCheck className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="pt-2 text-xs sm:text-sm font-semibold leading-snug text-[#211D1B]">Trusted &amp; Reliable Service</span>
              </li>
              <li className="flex items-start gap-3 sm:flex-col sm:items-center sm:px-4 sm:text-center lg:px-5">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FCECE8] text-[#C85F58] border border-[#E8B5A6]/40">
                  <Heart className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="pt-2 text-xs sm:text-sm font-semibold leading-snug text-[#211D1B]">Your Happiness Our Priority</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 4. Frequently Asked Questions */}
      <section className="border-y border-[#E8DDD3] bg-[#FFFDFC] px-4 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24" aria-labelledby="faq-heading">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto mb-10 max-w-2xl text-center sm:mb-14">
            <SectionBadge className="mb-3">Answers</SectionBadge>
            <h2
              id="faq-heading"
              className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal leading-tight tracking-tight text-[#211D1B]"
            >
              Frequently Asked <span className="italic text-[#C85F58]">Questions</span>
            </h2>
            <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#756B65]">
              Everything you need to know about planning, booking, and celebrating with Azera.
            </p>
          </div>

          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-2">
            {FAQS.map(renderFaq)}
          </div>
        </div>
      </section>

      {/* 5. Bottom CTA Banner */}
      <section className="bg-[#F7F2EC] px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-16">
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
              Your Event, Our Responsibility
            </h2>
            <p className="mt-2 max-w-[52ch] text-sm leading-6 text-white/90 sm:text-base sm:leading-7">
              Let&apos;s turn your ideas into an unforgettable celebration.
            </p>

            <div className="mt-5 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={onOpenBooking}
                className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#FFFDFC] px-5 py-3 text-sm font-semibold text-[#211D1B] shadow-[0_6px_18px_rgba(33,29,27,0.12)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#C85F58]"
              >
                Plan Your Event
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <Link
                to="/services"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] border border-white/65 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors duration-200 hover:border-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#C85F58]"
              >
                Explore Our Services
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

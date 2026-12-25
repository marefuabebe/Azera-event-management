import React from 'react';
import { ShieldCheck, Palette, Clock, ArrowRight, ChevronRight } from 'lucide-react';

export default function HeroSection({ onOpenBooking, onExploreServices }) {
  const heroImage = '/images/hero-wedding-blend.png';

  const highlights = [
    { icon: ShieldCheck, label: 'Licensed planners in Addis Ababa', detail: 'Trusted local team' },
    { icon: Palette, label: 'Design, catering, and production', detail: 'Creative production' },
    { icon: Clock, label: 'Clear timelines, on-day staff', detail: 'On-day coordination' }
  ];

  return (
    <section className="relative overflow-hidden bg-[#F7F2EC] text-[#211D1B] min-h-[90vh] lg:min-h-screen">
      {/* Full-height right side image panel */}
      <div className="hidden lg:block absolute inset-y-0 right-0 w-1/2 z-0 pointer-events-none">
        <div className="absolute inset-0 h-full">
          <img
            src={heroImage}
            alt="Ethiopian couple during a traditional event celebration"
            className="h-full w-full object-cover"
            style={{ objectPosition: 'center 20%' }}
          />
          {/* Subtle gradient overlays for a softer blend without flattening the image */}
          <div className="absolute inset-0 bg-gradient-to-l from-[#F7F2EC]/80 via-[#F7F2EC]/20 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#F7F2EC]/40 via-[#F7F2EC]/5 to-transparent" />
        </div>

        {/* Floating social proof card - bottom left of image */}
        <div className="absolute bottom-8 left-8 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-2xl shadow-[0_20px_40px_rgba(33,29,27,0.1)] border border-[#E8DDD3] px-5 py-4 flex items-center gap-4 animate-fade-in-up" style={{ animationDelay: '300ms' }}>
          <div className="flex -space-x-2">
            <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=80&q=80" alt="" className="h-9 w-9 rounded-full border-2 border-[#FFFDFC] object-cover" />
            <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=80&q=80" alt="" className="h-9 w-9 rounded-full border-2 border-[#FFFDFC] object-cover" />
            <img src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=80&q=80" alt="" className="h-9 w-9 rounded-full border-2 border-[#FFFDFC] object-cover" />
            <span className="h-9 w-9 rounded-full border-2 border-[#FFFDFC] bg-[#FCECE8] flex items-center justify-center text-xs font-semibold text-[#C85F58]">+12</span>
          </div>
          <div className="flex flex-col ml-2">
            <p className="text-sm font-semibold text-[#211D1B]">500+ celebrations created</p>
            <p className="text-xs text-[#756B65]">Weddings, galas & milestones</p>
          </div>
        </div>
      </div>

      {/* Content panel - left side */}
      <div className="relative z-10 mx-auto max-w-7xl px-4 pb-6 pt-4 sm:px-6 lg:px-8 lg:pb-10 lg:pt-6">
        <div className="grid lg:grid-cols-[1.08fr_0.92fr] lg:gap-0">
          <div className="max-w-[680px] lg:pr-12 lg:pl-0 lg:py-16">
            <div className="mb-3 inline-flex items-center rounded-full border border-[#E8DDD3] bg-[#FFFDFC] px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#C85F58] animate-fade-in-up">
              Ethiopian event design studio
            </div>

            <h1 className="font-serif text-[3.2rem] font-normal leading-[0.96] tracking-tight text-[#211D1B] sm:text-[4.4rem] lg:text-[5.8rem] lg:leading-[0.92] animate-fade-in-up" style={{ animationDelay: '100ms' }}>
              Plan the day.
              <span className="mt-2 block italic text-[#C85F58]">We&apos;ll run the event.</span>
            </h1>

            <p className="mt-5 max-w-[610px] text-base leading-relaxed text-[#756B65] sm:text-lg animate-fade-in-up" style={{ animationDelay: '200ms' }}>
              Weddings, Shimglina, milestone birthdays, and corporate galas in Addis Ababa — orchestrated from your first inspiration to the final farewell.
              <span className="mt-2 block text-[#211D1B]/80 font-medium">Bespoke design, gourmet hospitality, and seamless on-site management tailored to your story.</span>
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3.5 animate-fade-in-up" style={{ animationDelay: '300ms' }}>
              <button
                type="button"
                onClick={onOpenBooking}
                className="inline-flex h-12 items-center gap-2 rounded-md bg-[#C85F58] px-6 text-sm font-semibold text-white shadow-[0_12px_24px_rgba(200,95,88,0.22)] transition-all duration-200 hover:bg-[#B8524B] hover:shadow-[0_16px_32px_rgba(200,95,88,0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C85F58]/40 cursor-pointer"
              >
                Plan your event
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onExploreServices}
                className="inline-flex h-12 items-center gap-1.5 rounded-md border border-[#E8DDD3] bg-[#FFFDFC] px-6 text-sm font-semibold text-[#211D1B] transition-all duration-200 hover:border-[#C85F58]/40 hover:bg-[#F7F2EC] hover:shadow-[0_4px_12px_rgba(33,29,27,0.06)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C85F58]/20 cursor-pointer"
              >
                View services
                <ChevronRight className="h-4 w-4 text-[#756B65]" aria-hidden="true" />
              </button>
            </div>

            {/* Mobile Hero Image - Displayed under the hero text in mobile view */}
            <figure className="relative mx-auto mt-7 sm:mt-8 h-[310px] w-full max-w-[660px] sm:h-[390px] lg:hidden animate-fade-in-up" style={{ animationDelay: '350ms' }}>
              <div className="absolute inset-0 overflow-hidden rounded-[16px] bg-[#E8DDD3] border border-[#E8DDD3] shadow-[0_18px_42px_rgba(33,29,27,0.1)]">
                <img
                  src={heroImage}
                  alt="Ethiopian couple during a traditional event celebration"
                  className="h-full w-full object-cover"
                  style={{ objectPosition: 'center 20%' }}
                />
                <div className="pointer-events-none absolute inset-y-0 left-0 w-[35%] bg-gradient-to-r from-[#F7F2EC]/70 via-[#F7F2EC]/20 to-transparent" aria-hidden="true" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#211D1B]/40 via-[#211D1B]/10 to-transparent" aria-hidden="true" />
              </div>

              {/* Floating Social Proof Card on Mobile Image */}
              <div className="absolute bottom-4 left-4 z-10 bg-[#FFFDFC]/95 backdrop-blur-md rounded-xl border border-[#E8DDD3] px-3.5 py-2.5 shadow-md flex items-center gap-3">
                <div className="flex -space-x-1.5">
                  <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=60&q=80" alt="" className="h-7 w-7 rounded-full border-2 border-white object-cover" />
                  <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=60&q=80" alt="" className="h-7 w-7 rounded-full border-2 border-white object-cover" />
                  <img src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=60&q=80" alt="" className="h-7 w-7 rounded-full border-2 border-white object-cover" />
                  <span className="h-7 w-7 rounded-full border-2 border-white bg-[#FCECE8] flex items-center justify-center text-[10px] font-semibold text-[#C85F58]">+12</span>
                </div>
                <div className="flex flex-col ml-1">
                  <p className="text-xs font-bold text-[#211D1B]">500+ celebrations created</p>
                  <p className="text-[10px] text-[#756B65]">Weddings, galas & milestones</p>
                </div>
              </div>
            </figure>

            {/* Highlights List */}
            <ul className="mt-7 grid w-full max-w-[560px] gap-3 border-t border-[#E8DDD3] pt-5 sm:grid-cols-3">
              {highlights.map((item, i) => {
                const Icon = item.icon;
                return (
                  <li
                    key={item.label}
                    className="flex items-start gap-2.5 animate-fade-in-up"
                    style={{ animationDelay: `${400 + i * 100}ms` }}
                  >
                    <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E8DDD3] bg-[#FFFDFC] text-[#C85F58] transition-all duration-200 hover:bg-[#FCECE8] hover:border-[#C85F58]/40">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[12px] font-medium leading-[1.2] text-[#211D1B] sm:text-sm">
                        {item.label}
                      </span>
                      <span className="mt-[2px] text-[9px] uppercase tracking-[0.12em] text-[#756B65]">
                        {item.detail}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-in-up {
          animation: fadeInUp 0.7s cubic-bezier(0.16, 1, 0.3, 1) forwards;
          opacity: 0;
        }
      `}</style>
    </section>
  );
}
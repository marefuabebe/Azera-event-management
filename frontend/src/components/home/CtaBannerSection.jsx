import React from 'react';
import { ArrowRight, Calendar, Users, MapPin } from 'lucide-react';

export default function CtaBannerSection({ onOpenBooking }) {
  const stats = [
    { label: 'Events delivered', value: '500+' },
    { label: 'Happy clients', value: '450+' },
    { label: 'Vendor partners', value: '80+' }
  ];

  return (
    <section className="bg-[#F7F2EC] py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-[28px] border border-[#2D2724] bg-[#1C1816] shadow-xl">
          <div className="absolute inset-0 bg-[url('/images/hero-wedding-blend.png')] bg-cover bg-center bg-no-repeat opacity-15" aria-hidden="true" />
          <div className="relative z-10 grid grid-cols-1 gap-8 px-8 py-10 sm:px-12 sm:py-12 lg:grid-cols-12 lg:px-14 lg:py-16">
            <div className="space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-[#E8B5A6]">
                <span className="h-2 w-2 rounded-full bg-[#C85F58] animate-pulse" aria-hidden="true" />
                Plan Your Celebration
              </div>
              <h2 className="max-w-2xl font-serif text-3xl font-normal leading-tight tracking-tight text-white sm:text-4xl lg:text-[46px]">
                Tell us the date. <br />
                <span className="italic text-[#E8B5A6]">We&apos;ll orchestrate the rest.</span>
              </h2>
              <p className="max-w-xl text-[15px] sm:text-base leading-relaxed text-white/75">
                Share your event type, guest count, and preferred date. An Azera event director replies with a bespoke quotation and planning outline within 24 hours.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={onOpenBooking}
                  className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-[#C85F58] px-7 text-sm font-semibold text-white shadow-md transition-all duration-200 hover:bg-[#B8524B] hover:shadow-lg"
                >
                  Request a Consultation
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <a
                  href="tel:+251911123456"
                  className="inline-flex h-12 items-center gap-2 rounded-full border border-white/30 bg-white/5 px-6 text-sm font-semibold text-white transition-colors duration-200 hover:bg-white/15"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  Call Our Office
                </a>
              </div>
            </div>
            <div className="space-y-6 lg:col-span-5">
              <div className="grid grid-cols-3 gap-3 sm:gap-4">
                {stats.map((stat, idx) => (
                  <div key={idx} className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5 text-center backdrop-blur-sm">
                    <p className="font-serif text-2xl font-normal leading-tight text-white sm:text-3xl">{stat.value}</p>
                    <p className="mt-1 text-xs text-white/70">{stat.label}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm">
                <h3 className="mb-4 flex items-center gap-2 font-serif text-lg font-normal text-white">
                  <Calendar className="h-5 w-5 text-[#C85F58]" aria-hidden="true" />
                  What Happens Next
                </h3>
                <ul className="space-y-3.5 text-xs sm:text-sm text-white/75" role="list">
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#C85F58]/30 text-xs font-bold text-[#E8B5A6]">1</span>
                    <span>We confirm your date availability and assign your planner</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#C85F58]/30 text-xs font-bold text-[#E8B5A6]">2</span>
                    <span>You receive an itemized proposal within 24 hours</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#C85F58]/30 text-xs font-bold text-[#E8B5A6]">3</span>
                    <span>Tailor décor, menu &amp; schedule with peace of mind</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
import React from 'react';
import { Link } from 'react-router-dom';
import { Search, ClipboardList, FileText, Handshake, ArrowRight } from 'lucide-react';
import SectionBadge from '../common/SectionBadge';

export default function HowItWorksSection() {
  const steps = [
    {
      step: '01',
      title: 'Choose a service',
      description: 'Pick a package or tell us which vendors you need.',
      icon: Search
    },
    {
      step: '02',
      title: 'Send the brief',
      description: 'Date, venue, guest count, and budget go on one form.',
      icon: ClipboardList
    },
    {
      step: '03',
      title: 'Review the quote',
      description: 'A coordinator sends a written quotation with line items.',
      icon: FileText
    },
    {
      step: '04',
      title: 'Confirm the booking',
      description: 'Sign the contract, pay the deposit, and we staff the day.',
      icon: Handshake
    }
  ];

  return (
    <section className="bg-[#F7F2EC] py-16 lg:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <SectionBadge className="mb-3">Process</SectionBadge>
            <h2 className="font-editorial text-3xl font-normal tracking-[-0.02em] text-[#1d1a1a] sm:text-[34px]">
              How booking works
            </h2>
            <p className="mt-2 text-[15px] text-[#5d504a]">Four steps from enquiry to event day.</p>
          </div>
          <Link
            to="/about"
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[#C85F58] transition-colors hover:text-[#B8524B] group"
          >
            About Azera
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
        </div>

        <ol className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s) => {
            const Icon = s.icon;
            return (
              <li key={s.step} className="rounded-[20px] border border-[#E8DDD3] bg-[#FFFDFC] p-6 shadow-[0_10px_24px_rgba(33,29,27,0.04)]">
                <div className="mb-4 flex items-center justify-between">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E8DDD3] bg-[#F7F2EC] text-[#C85F58]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="text-xs font-semibold tracking-[0.14em] text-[#8a7d79]">{s.step}</span>
                </div>
                <h3 className="text-base font-semibold text-[#1d1a1a]">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5d504a]">{s.description}</p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
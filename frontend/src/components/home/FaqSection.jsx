import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import SectionBadge from '../common/SectionBadge';
import { FAQS } from '../../data/mockData';

export default function FaqSection() {
  const [openIndex, setOpenIndex] = useState(0);

  const renderItem = (faq, index) => {
    const isOpen = openIndex === index;
    return (
      <div
        key={index}
        className="group overflow-hidden rounded-[18px] border border-[#E8DDD3] bg-[#FFFDFC] shadow-[0_4px_16px_rgba(33,29,27,0.03)] transition-all duration-300"
      >
        <button
          type="button"
          onClick={() => setOpenIndex(isOpen ? -1 : index)}
          className="flex w-full min-h-[56px] cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C85F58]/30"
          aria-expanded={isOpen}
        >
          <span className="pr-4 text-sm font-semibold leading-relaxed text-[#211D1B] sm:text-base group-hover:text-[#C85F58] transition-colors">{faq.q}</span>
          <div className="flex shrink-0 items-center justify-center">
            {isOpen ? (
              <ChevronUp className="h-5 w-5 text-[#C85F58] transition-transform duration-200" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-5 w-5 text-[#756B65] transition-transform duration-200 group-hover:text-[#C85F58]" aria-hidden="true" />
            )}
          </div>
        </button>
        <div
          className={`${isOpen ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'} overflow-hidden transition-all duration-300 ease-out`}
          style={{ paddingTop: isOpen ? '0' : '0' }}
        >
          {isOpen && (
            <div className="border-t border-[#E8DDD3] px-5 pb-5 pt-3.5 text-sm leading-relaxed text-[#756B65]">
              {faq.a}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <section id="faqs" className="bg-[#F7F2EC] py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12 flex flex-col gap-4 md:flex-row md:items-end md:justify-between lg:mb-16">
          <div className="max-w-2xl">
            <SectionBadge className="mb-4">Common Questions</SectionBadge>
            <h2 className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal leading-tight tracking-tight text-[#211D1B]">
              Frequently Asked <span className="italic text-[#C85F58]">Questions</span>
            </h2>
            <p className="mt-3 text-[15px] sm:text-[16px] leading-relaxed text-[#756B65]">
              Clear information on planning scopes, deposits, vendor curation, and timelines.
            </p>
          </div>
          <Link
            to="/contact"
            className="mt-6 inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[#C85F58] transition-colors hover:text-[#B8524B] group md:mt-0"
          >
            Speak with a planner
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            {FAQS.slice(0, 4).map((faq, i) => renderItem(faq, i))}
          </div>
          <div className="space-y-4">
            {FAQS.slice(4, 8).map((faq, i) => renderItem(faq, i + 4))}
          </div>
        </div>
      </div>
    </section>
  );
}
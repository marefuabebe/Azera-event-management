import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import SectionBadge from '../common/SectionBadge';
import { PACKAGES } from '../../data/mockData';

export default function PackagesSection({ onSelectPackage }) {
  return (
    <section id="packages" className="bg-[#F7F2EC] py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 md:mb-12 gap-4">
          <div>
            <SectionBadge className="mb-3">Event Packages</SectionBadge>
            <h2 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-[#211D1B]">
              Curated Celebration <span className="italic text-[#C85F58]">Packages</span>
            </h2>
            <p className="text-[15px] text-[#756B65] mt-2.5 max-w-lg leading-relaxed">
              Thoughtfully bundled scopes you can book as-is, or customize with our planners around your guest count.
            </p>
          </div>
          <Link
            to="/packages"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#C85F58] hover:text-[#B8524B] group shrink-0"
          >
            Explore all packages
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {PACKAGES.slice(0, 4).map((pkg) => (
            <article
              key={pkg.id}
              className="group flex flex-col overflow-hidden rounded-[22px] border border-[#E8DDD3] bg-[#FFFDFC] shadow-[0_10px_25px_rgba(33,29,27,0.04)] transition-all duration-300 hover:-translate-y-1 hover:border-[#C85F58]/50 hover:shadow-[0_18px_34px_rgba(33,29,27,0.09)]"
            >
              <div className="relative aspect-[16/10] overflow-hidden bg-[#E8DDD3]/40">
                <img src={pkg.image} alt="" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
              </div>
              <div className="flex flex-1 flex-col p-5">
                <h3 className="text-base font-semibold tracking-tight text-[#211D1B] group-hover:text-[#C85F58] transition-colors">{pkg.title}</h3>
                <p className="mt-2 flex-1 text-xs sm:text-[13px] leading-relaxed text-[#756B65]">{pkg.description}</p>
                <div className="mt-4 border-t border-[#E8DDD3] pt-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#756B65]">Starting From</p>
                  <p className="font-serif text-xl font-bold text-[#C85F58] mt-0.5">{pkg.startingPrice}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectPackage && onSelectPackage(pkg)}
                  className="mt-4 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E8DDD3] bg-[#FFFDFC] text-xs sm:text-sm font-semibold text-[#211D1B] transition-all hover:border-[#C85F58] hover:text-[#C85F58] hover:bg-white"
                >
                  View Details
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
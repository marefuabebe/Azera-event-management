import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sliders, CheckSquare } from 'lucide-react';
import SectionBadge from '../common/SectionBadge';
import { EVENT_CATEGORIES } from '../../data/eventCategoriesData';

export default function ServicesSection({ onSelectCategory }) {
  return (
    <section id="services" className="bg-[#F7F2EC] py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col gap-4 md:mb-12 md:flex-row md:items-end md:justify-between">
          <div>
            <SectionBadge className="mb-3">12 Main Event Categories</SectionBadge>
            <h2 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-[#211D1B]">
              What We Plan &amp; <span className="italic text-[#C85F58]">Produce</span>
            </h2>
            <p className="mt-2.5 max-w-xl text-[15px] leading-relaxed text-[#756B65]">
              Each category features modular, selectable services. Select one service, several services, or all services needed — your quotation covers only what you agree to.
            </p>
          </div>
          <Link
            to="/services"
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[#C85F58] transition-colors hover:text-[#B8524B] group"
          >
            Explore all 12 categories
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>

        {/* 12 Categories Grid (Responsive: 1 col on mobile, 2 on sm, 3 on md, 4 on xl) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 lg:gap-5">
          {EVENT_CATEGORIES.map((cat, idx) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory && onSelectCategory(cat)}
                className="group cursor-pointer overflow-hidden rounded-[22px] border border-[#E8DDD3] bg-[#FFFDFC] shadow-[0_10px_25px_rgba(33,29,27,0.03)] transition-all duration-300 hover:-translate-y-1 hover:border-[#C85F58]/50 hover:shadow-[0_16px_32px_rgba(33,29,27,0.08)] flex flex-col justify-between text-left"
              >
                <div>
                  <div className="relative aspect-[16/11] overflow-hidden bg-[#E8DDD3]/40">
                    <img
                      src={cat.image}
                      alt={cat.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.05]"
                      onError={(e) => {
                        e.target.src = 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=400&q=80';
                      }}
                    />
                    <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#211D1B]/40 to-transparent" />
                    <span className="absolute top-3 left-3 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/80 bg-[#FFFDFC]/95 text-[#C85F58] shadow-xs backdrop-blur-sm">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="absolute bottom-2.5 right-3 text-[10px] font-bold text-white bg-black/40 px-2 py-0.5 rounded-full backdrop-blur-xs">
                      {cat.services.length} services
                    </span>
                  </div>

                  <div className="p-4 space-y-1">
                    <h3 className="text-[15px] font-semibold tracking-tight text-[#211D1B] group-hover:text-[#C85F58] transition-colors line-clamp-1">
                      {cat.title}
                    </h3>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C85F58]">
                      {cat.subtitle}
                    </p>
                    <p className="text-[11.5px] leading-relaxed text-[#756B65] line-clamp-2 pt-1">
                      {cat.description}
                    </p>
                  </div>
                </div>

                <div className="p-4 pt-0">
                  <div className="flex items-center justify-between pt-2.5 border-t border-[#E8DDD3]/60 text-xs font-semibold text-[#C85F58]">
                    <span>Select Services</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

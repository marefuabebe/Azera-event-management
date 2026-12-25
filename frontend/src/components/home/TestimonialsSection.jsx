import React, { useState, useCallback, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Star, ChevronLeft, ChevronRight, Quote } from 'lucide-react';
import SectionBadge from '../common/SectionBadge';
import { TESTIMONIALS } from '../../data/mockData';

export default function TestimonialsSection() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);
  const [itemsPerView, setItemsPerView] = useState(1);

  useEffect(() => {
    const updateItemsPerView = () => {
      setItemsPerView(window.innerWidth >= 1024 ? 3 : 1);
    };
    updateItemsPerView();
    window.addEventListener('resize', updateItemsPerView);
    return () => window.removeEventListener('resize', updateItemsPerView);
  }, []);

  const maxIndex = Math.max(0, TESTIMONIALS.length - itemsPerView);

  const handlePrev = useCallback(() => {
    setCurrentIndex((prev) => Math.max(0, prev - 1));
    setIsAutoPlaying(false);
    setTimeout(() => setIsAutoPlaying(true), 10000);
  }, []);

  const handleNext = useCallback(() => {
    setCurrentIndex((prev) => Math.min(maxIndex, prev + 1));
    setIsAutoPlaying(false);
    setTimeout(() => setIsAutoPlaying(true), 10000);
  }, [maxIndex]);

  useEffect(() => {
    if (!isAutoPlaying) return;
    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev >= maxIndex ? 0 : prev + 1));
    }, 7000);
    return () => clearInterval(interval);
  }, [isAutoPlaying, maxIndex]);

  const visible = TESTIMONIALS.slice(currentIndex, currentIndex + itemsPerView);

  return (
    <section className="bg-[#F7F2EC] py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12 flex flex-col gap-4 md:flex-row md:items-end md:justify-between lg:mb-16">
          <div className="max-w-2xl">
            <SectionBadge className="mb-4">Client Reviews</SectionBadge>
            <h2 className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal leading-tight tracking-tight text-[#211D1B]">
              Loved by Families &amp; Teams <br />
              <span className="italic text-[#C85F58]">Across Ethiopia</span>
            </h2>
            <p className="mt-3 text-[15px] sm:text-[16px] leading-relaxed text-[#756B65]">
              Real impressions from recent weddings, traditional Shimglina, and grand corporate banquets.
            </p>
          </div>
          <div className="mt-6 flex items-center gap-4 md:mt-0">
            <div className="hidden items-center gap-2 lg:flex">
              <button
                type="button"
                onClick={handlePrev}
                disabled={currentIndex === 0}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E8DDD3] bg-[#FFFDFC] text-[#211D1B] transition-all duration-200 hover:border-[#C85F58] hover:text-[#C85F58] hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer shadow-xs"
                aria-label="Previous reviews"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                disabled={currentIndex >= maxIndex}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E8DDD3] bg-[#FFFDFC] text-[#211D1B] transition-all duration-200 hover:border-[#C85F58] hover:text-[#C85F58] hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer shadow-xs"
                aria-label="Next reviews"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
            <Link
              to="/about"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#C85F58] transition-colors hover:text-[#B8524B] group"
            >
              Explore our story
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-8" role="list" aria-label="Testimonials">
          {visible.map((t) => (
            <figure key={t.id} className="relative flex h-full flex-col rounded-[22px] border border-[#E8DDD3] bg-[#FFFDFC] p-6 sm:p-8 shadow-[0_10px_25px_rgba(33,29,27,0.04)] transition-all duration-300 hover:shadow-[0_16px_32px_rgba(33,29,27,0.08)]" role="listitem">
              <Quote className="mb-2 h-7 w-7 text-[#C85F58]/35" aria-hidden="true" />
              <blockquote className="relative z-10 flex-1 text-[15px] sm:text-[16px] leading-relaxed text-[#211D1B] italic">
                &ldquo;{t.quote}&rdquo;
              </blockquote>
              <footer className="mt-6 flex flex-col gap-4 border-t border-[#E8DDD3] pt-5">
                <div className="flex items-center gap-1 text-[#C85F58]" aria-label={`${t.rating || 5} out of 5 stars`}>
                  {[...Array(5)].map((_, i) => (
                    <Star
                      key={i}
                      className={`h-4 w-4 ${i < (t.rating || 5) ? 'fill-[#C85F58] text-[#C85F58]' : 'text-[#E8DDD3]'}`}
                      aria-hidden="true"
                    />
                  ))}
                </div>
                <div className="flex items-center gap-4">
                  <img
                    src={t.avatar}
                    alt=""
                    className="h-11 w-11 rounded-full border border-[#E8DDD3] object-cover"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#211D1B]">{t.name}</p>
                    <p className="text-xs text-[#756B65]">{t.role}</p>
                  </div>
                </div>
              </footer>
            </figure>
          ))}
        </div>

        <div className="mt-8 flex items-center justify-center gap-2 lg:hidden" role="tablist" aria-label="Testimonial navigation">
          {TESTIMONIALS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setCurrentIndex(idx);
                setIsAutoPlaying(false);
                setTimeout(() => setIsAutoPlaying(true), 10000);
              }}
              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                currentIndex === idx ? 'w-8 bg-[#C85F58]' : 'w-8 bg-[#E8DDD3] hover:bg-[#E8B5A6]'
              }`}
              aria-label={`Go to review ${idx + 1}`}
              aria-selected={currentIndex === idx}
              role="tab"
            />
          ))}
        </div>
      </div>
    </section>
  );
}
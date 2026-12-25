import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, X, Expand } from 'lucide-react';
import SectionBadge from '../common/SectionBadge';
import { GALLERY_ITEMS } from '../../data/mockData';

export default function GallerySection() {
  const [selectedImage, setSelectedImage] = useState(null);

  return (
    <section id="gallery" className="bg-[#F7F2EC] py-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-10 flex flex-col gap-4 md:mb-12 md:flex-row md:items-end md:justify-between">
          <div>
            <SectionBadge className="mb-3">Our Portfolio</SectionBadge>
            <h2 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-[#211D1B]">
              Moments from Recent <span className="italic text-[#C85F58]">Celebrations</span>
            </h2>
            <p className="mt-2.5 text-[15px] text-[#756B65]">Refined craftsmanship from weddings, Shimglina, and private dining galas.</p>
          </div>
          <Link
            to="/gallery"
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[#C85F58] transition-colors hover:text-[#B8524B] group"
          >
            View full gallery
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-5">
          {GALLERY_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedImage(item)}
              className="group relative aspect-[4/3] cursor-pointer overflow-hidden rounded-[22px] border border-[#E8DDD3] bg-[#FFFDFC] shadow-[0_10px_25px_rgba(33,29,27,0.04)] transition-all duration-300 hover:-translate-y-1 hover:border-[#C85F58]/50 hover:shadow-[0_18px_34px_rgba(33,29,27,0.09)]"
            >
              <img
                src={item.image}
                alt={item.title}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 flex items-end bg-gradient-to-t from-[#211D1B]/80 via-[#211D1B]/25 to-transparent p-4 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                <div className="w-full text-left">
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#E8B5A6]">{item.category}</p>
                  <h4 className="text-base font-semibold text-white">{item.title}</h4>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {selectedImage && (
        <div
          onClick={() => setSelectedImage(null)}
          className="fixed inset-0 z-50 bg-[#211D1B]/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedImage.title}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl w-full bg-[#FFFDFC] rounded-2xl overflow-hidden shadow-2xl border border-[#E8DDD3]"
          >
            <button
              type="button"
              onClick={() => setSelectedImage(null)}
              className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-[#FFFDFC]/90 text-[#211D1B] flex items-center justify-center hover:bg-white shadow-lg cursor-pointer border border-[#E8DDD3]"
              aria-label="Close photo"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={selectedImage.image} alt={selectedImage.title} className="w-full max-h-[80vh] object-contain" />
            <div className="border-t border-[#E8DDD3] bg-[#FFFDFC] p-5">
              <p className="mb-1 text-xs font-bold uppercase tracking-[0.14em] text-[#C85F58]">{selectedImage.category}</p>
              <h3 className="font-serif text-xl font-normal text-[#211D1B]">{selectedImage.title}</h3>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
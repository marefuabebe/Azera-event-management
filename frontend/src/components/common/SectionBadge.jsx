import React from 'react';

export default function SectionBadge({ children, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#FCECE8] text-[#C85F58] text-[11px] font-bold uppercase tracking-[0.16em] ${className}`}>
      <span className="w-4 h-px bg-[#E8B5A6]" aria-hidden="true" />
      <span>{children}</span>
      <span className="w-4 h-px bg-[#E8B5A6]" aria-hidden="true" />
    </span>
  );
}
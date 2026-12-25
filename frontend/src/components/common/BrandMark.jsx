import React from 'react';

export default function BrandMark({ size = 'md', className = '' }) {
  const sizes = {
    sm: { box: 'w-7 h-7', icon: 'w-4 h-4' },
    md: { box: 'w-8 h-8', icon: 'w-5 h-5' },
    lg: { box: 'w-10 h-10', icon: 'w-6 h-6' }
  };
  const s = sizes[size] || sizes.md;

  return (
    <span
      className={`${s.box} rounded-[9px] bg-gradient-to-br from-[#C85F58] to-[#B8524B] text-[#FFFDFC] inline-flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(200,95,88,0.24)] ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={s.icon}
      >
        {/* Interlocking celebration rings forming an arch & union */}
        <circle
          cx="13"
          cy="16"
          r="7"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle
          cx="19"
          cy="16"
          r="7"
          stroke="#E8B5A6"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* Central celebration star emblem */}
        <circle cx="16" cy="16" r="1.5" fill="#FFFDFC" />
      </svg>
    </span>
  );
}
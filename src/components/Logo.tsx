import React from 'react';

/**
 * SafeMask 2.0 (2027 Edition) Brand Emblem:
 * Brushed Midnight Luminous-Blue Titanium Shield + Bio-Emerald Jade to Electric Cyan Lock Core.
 */
export const SafeMaskLogo: React.FC<{ size?: number; className?: string }> = ({
  size = 36,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 512 512"
    fill="none"
    className={className}
    aria-label="SafeMask Logo"
  >
    <defs>
      <linearGradient id="smBg27" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#101D38" />
        <stop offset="55%" stopColor="#080F1E" />
        <stop offset="100%" stopColor="#040710" />
      </linearGradient>
      <linearGradient id="smRim27" x1="108" y1="62" x2="404" y2="450" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#93C5FD" />
        <stop offset="48%" stopColor="#2AF5B5" />
        <stop offset="100%" stopColor="#2563EB" />
      </linearGradient>
      <linearGradient id="smInner27" x1="256" y1="88" x2="256" y2="422" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#14223D" />
        <stop offset="100%" stopColor="#070D1A" />
      </linearGradient>
      <linearGradient id="smLock27" x1="188" y1="168" x2="324" y2="344" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#00E599" />
        <stop offset="55%" stopColor="#14E0B8" />
        <stop offset="100%" stopColor="#38BDF8" />
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="118" fill="url(#smBg27)" stroke="rgba(147,197,253,0.18)" strokeWidth="8" />
    <path
      d="M256 62L406 118V248C406 344 341 417 256 450C171 417 106 344 106 248V118L256 62Z"
      fill="url(#smRim27)"
    />
    <path
      d="M256 86L382 134V246C382 328 327 391 256 422C185 391 130 328 130 246V134L256 86Z"
      fill="url(#smInner27)"
    />
    <path
      d="M256 86V422C185 391 130 328 130 246V134L256 86Z"
      fill="#FFFFFF"
      fillOpacity="0.04"
    />
    <path
      d="M214 236V206C214 182.8 232.8 164 256 164C279.2 164 298 182.8 298 206V236"
      stroke="url(#smLock27)"
      strokeWidth="22"
      strokeLinecap="round"
    />
    <rect x="188" y="232" width="136" height="104" rx="26" fill="url(#smLock27)" />
    <circle cx="256" cy="274" r="14" fill="#060B16" />
    <rect x="249" y="280" width="14" height="28" rx="7" fill="#060B16" />
  </svg>
);

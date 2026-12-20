import React from 'react';

interface LogoProps {
  size?: number;
  className?: string;
}

/**
 * SafeMask 2.0 Flagship Brand Mark (Option A: Brushed Titanium Shield + Bio-Emerald Pixel-Visor).
 */
export const Logo: React.FC<LogoProps> = ({ size = 36, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="SafeMask Logo"
    >
      <defs>
        <linearGradient id="sm-bg-a" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0B1E46" />
          <stop offset="100%" stopColor="#050A18" />
        </linearGradient>
        <linearGradient id="sm-ti-a" x1="16" y1="8" x2="48" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="48%" stopColor="#94A3B8" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>
        <linearGradient id="sm-visor-a" x1="11" y1="26" x2="54" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00E599" />
          <stop offset="62%" stopColor="#2AF5B5" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>

      <rect width="64" height="64" rx="16" fill="url(#sm-bg-a)" stroke="#1E3A8A" strokeOpacity="0.65" strokeWidth="1.4" />

      {/* Brushed Silver-Titanium Shield */}
      <path
        d="M32 9L14 16.5V30.5C14 42.6 21.7 52.8 32 56C42.3 52.8 50 42.6 50 30.5V16.5L32 9Z"
        fill="url(#sm-ti-a)"
        stroke="#E2E8F0"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M32 13L18 19V30.2C18 39.9 24 48.2 32 51.2C40 48.2 46 39.9 46 30.2V19L32 13Z"
        fill="#0F172A"
        fillOpacity="0.28"
      />

      {/* Luminous Bio-Emerald-to-Cyan Frosted Redaction Visor + Dissolving Pixels */}
      <rect x="11" y="22" width="33" height="9" rx="2.8" fill="url(#sm-visor-a)" fillOpacity="0.94" />
      <rect x="45.8" y="22" width="4" height="4" rx="0.8" fill="#38BDF8" />
      <rect x="51.2" y="21" width="3.2" height="3.2" rx="0.6" fill="#38BDF8" fillOpacity="0.85" />
      <rect x="45.8" y="27.2" width="3.8" height="3.8" rx="0.8" fill="#2AF5B5" />
      <rect x="51.2" y="26.5" width="3.4" height="3.4" rx="0.6" fill="#38BDF8" fillOpacity="0.7" />

      {/* Glowing Emerald Keyhole */}
      <circle cx="32" cy="38.2" r="3.4" fill="#050A18" stroke="#00E599" strokeWidth="1.6" />
      <path
        d="M30.5 40.6L29.7 46.2H34.3L33.5 40.6"
        fill="#050A18"
        stroke="#00E599"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const SafeMaskLogo = Logo;

import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';

interface LaunchSplashProps {
  onDone: () => void;
  durationMs?: number;
}

/**
 * SafeMask 2.2 Signature Animated Launch Screen (Midnight Luminous-Titanium).
 * Displays smoothly for < 1s on cold launch with zero blocking network calls,
 * matching the approved 2027 Titanium Pixel-Visor visual identity across Web/PWA & Native Shell.
 */
export const LaunchSplash: React.FC<LaunchSplashProps> = ({
  onDone,
  durationMs = 850,
}) => {
  const { t } = useI18n();
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFading(true), Math.max(250, durationMs - 260));
    const doneTimer = setTimeout(onDone, durationMs);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, [durationMs, onDone]);

  return (
    <div
      className={`fixed inset-0 z-[100] bg-[#050811] flex flex-col items-center justify-between px-6 py-12 safe-top safe-bottom transition-opacity duration-300 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Dual-spectrum midnight ambient aura */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[28%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] h-[360px] rounded-full bg-emeraldbrand/20 blur-[90px]" />
        <div className="absolute top-[36%] left-[58%] -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] rounded-full bg-luminous/22 blur-[100px]" />
      </div>

      <div className="h-4" />

      {/* Center 3D Titanium Pixel-Visor Hero */}
      <div className="relative flex flex-col items-center text-center gap-6">
        <div className="relative w-36 h-36 flex items-center justify-center">
          <div className="absolute -inset-4 rounded-full border border-dashed border-luminous-bright/45 orbit-ring" />
          <div className="absolute -inset-1 rounded-[36px] bg-gradient-to-br from-emeraldbrand/35 via-transparent to-luminous-bright/35 blur-md" />
          <img
            src="/icons/icon-512.png"
            alt="SafeMask"
            className="relative w-32 h-32 rounded-[30px] object-cover border border-luminous-bright/40 shadow-[0_18px_48px_rgba(0,0,0,0.75)]"
          />
        </div>

        <div className="space-y-2">
          <h1 className="text-4xl font-black tracking-tight text-white">
            {t('app.name')}
          </h1>
          <p className="text-sm font-semibold tracking-wide text-cyan-200/85">
            {t('app.slogan')}
          </p>
        </div>
      </div>

      {/* Bottom Shimmer Progress Bar + On-Device Trust Pill */}
      <div className="relative w-full max-w-[260px] flex flex-col items-center gap-4">
        <div className="w-full h-1 rounded-full bg-surface/90 overflow-hidden">
          <div className="h-full w-full shimmer-progress rounded-full" />
        </div>
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface/80 border border-emeraldbrand/35 text-[11px] font-bold text-slate-200">
          <Lock className="w-3 h-3 text-emeraldbrand-bright shrink-0" />
          <span>{t('splash.onDeviceBadge')}</span>
        </div>
      </div>
    </div>
  );
};

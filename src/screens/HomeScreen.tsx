import React from 'react';
import { ArrowRight, CheckSquare, ShieldCheck, Stamp } from 'lucide-react';
import type { ToolRoute } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { triggerLightHaptic } from '../services/haptics';

interface HomeScreenProps {
  onOpenTool: (route: ToolRoute) => void;
  favorites?: ToolRoute[];
  onToggleFavorite?: (tool: ToolRoute) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({ onOpenTool }) => {
  const { t } = useI18n();

  const cards: Array<{
    route: ToolRoute;
    titleKey: string;
    art: string;
  }> = [
    { route: 'image-shield', titleKey: 'tool.imageShield.title', art: '/art/card-image.webp' },
    { route: 'text-sanitizer', titleKey: 'tool.textSanitizer.title', art: '/art/card-ai.webp' },
    { route: 'pdf-shield', titleKey: 'tool.pdfShield.title', art: '/art/card-pdf.webp' },
    { route: 'smart-ocr', titleKey: 'tool.smartOcr.title', art: '/art/card-ocr.webp' },
    { route: 'metadata-cleaner', titleKey: 'tool.metadataCleaner.title', art: '/art/card-meta.webp' },
    { route: 'batch-shield', titleKey: 'tool.batchShield.title', art: '/art/card-batch.webp' },
  ];

  const handleOpen = (r: ToolRoute) => {
    triggerLightHaptic();
    onOpenTool(r);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
      {/* 2027 Titanium Stealth Hero Card — Holographic Orbit + Dual-Spectrum CTA */}
      <button
        type="button"
        onClick={() => handleOpen('privacy-score')}
        className="w-full text-start relative overflow-hidden rounded-3xl glass-panel flex-[1.05] min-h-[118px] flex flex-col justify-between p-4 emerald-glow active:scale-[0.99] transition group"
      >
        <img
          src="/art/hero-score.webp"
          alt="SafeMask Privacy Score"
          className="absolute inset-0 w-full h-full object-cover object-right rtl:-scale-x-100 group-hover:scale-[1.03] transition-transform duration-500"
        />
        <div className="absolute -right-8 rtl:right-auto rtl:-left-8 -top-10 w-36 h-36 rounded-full border border-dashed border-luminous-bright/35 orbit-ring pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-r rtl:bg-gradient-to-l from-obsidian/95 via-obsidian/70 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-obsidian/80 via-transparent to-transparent" />

        <div
          dir="ltr"
          className="relative z-10 inline-flex items-center gap-1.5 self-start px-2.5 py-0.5 rounded-full bg-obsidian/80 backdrop-blur-md border border-luminous-bright/40 text-[10px] font-extrabold tracking-wider text-emeraldbrand-bright"
        >
          <ShieldCheck className="w-3 h-3 text-luminous-bright shrink-0" />
          <span className="truncate">0–100 RADAR SCORE</span>
        </div>

        <div className="relative z-10 space-y-1.5 max-w-[70%]">
          <h1 className="text-base sm:text-lg font-extrabold text-white leading-tight tracking-tight drop-shadow truncate">
            {t('tool.privacyScore.title')}
          </h1>
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl btn-primary-2027 font-extrabold text-[11px] max-w-full">
            <span className="truncate">{t('score.pickBtn')}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
          </div>
        </div>
      </button>

      {/* Compact Quick Action Titanium Pills */}
      <div className="shrink-0 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => handleOpen('watermark')}
          className="flex items-center justify-center gap-2 py-2 px-3 rounded-2xl titanium-card hover:border-luminous-bright/50 text-xs font-bold text-slate-100 active:scale-[0.98] transition"
        >
          <Stamp className="w-3.5 h-3.5 text-emeraldbrand-bright shrink-0" />
          <span className="truncate">{t('tool.watermark.title')}</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpen('privacy-check')}
          className="flex items-center justify-center gap-2 py-2 px-3 rounded-2xl titanium-card hover:border-luminous-bright/50 text-xs font-bold text-slate-100 active:scale-[0.98] transition"
        >
          <CheckSquare className="w-3.5 h-3.5 text-luminous-bright shrink-0" />
          <span className="truncate">{t('tool.privacyCheck.title')}</span>
        </button>
      </div>

      {/* 6 Full-Bleed 2027 3D Glass Tool Cards — Auto-fits exact viewport height (3 rows × 2 cols) */}
      <div className="flex-[2.55] min-h-0 grid grid-cols-2 grid-rows-3 gap-2.5">
        {cards.map((card) => (
          <button
            key={card.route}
            type="button"
            onClick={() => handleOpen(card.route)}
            className="group relative w-full h-full min-h-0 rounded-2xl overflow-hidden titanium-card hover:border-luminous-bright/60 active:scale-[0.97] transition-all text-start"
          >
            <img
              src={card.art}
              alt={t(card.titleKey)}
              className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-obsidian/95 via-obsidian/20 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 px-3 py-2.5 flex items-center justify-between gap-1.5">
              <span className="text-[12.5px] font-extrabold text-white tracking-tight leading-tight drop-shadow truncate">
                {t(card.titleKey)}
              </span>
              <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-emeraldbrand-bright/70 group-hover:bg-luminous-bright transition-colors" />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

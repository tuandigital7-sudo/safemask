import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckSquare,
  ScanLine,
  ShieldCheck,
  Stamp,
  Upload,
} from 'lucide-react';
import type { ToolRoute } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { triggerLightHaptic } from '../services/haptics';
import { pickPhotoNativeOneTap } from '../services/nativeMedia';

interface HomeScreenProps {
  onOpenTool: (route: ToolRoute) => void;
  onOneTapPickFile?: (route: ToolRoute, file: File) => void;
  favorites?: ToolRoute[];
  onToggleFavorite?: (tool: ToolRoute) => void;
}

const ONE_TAP_IMAGE_ROUTES = new Set<ToolRoute>([
  'privacy-score',
  'image-shield',
  'smart-ocr',
  'metadata-cleaner',
]);

export const HomeScreen: React.FC<HomeScreenProps> = ({ onOpenTool, onOneTapPickFile }) => {
  const { t } = useI18n();
  const quickPickRef = useRef<HTMLInputElement>(null);
  const quickCameraRef = useRef<HTMLInputElement>(null);
  const pendingRouteRef = useRef<ToolRoute>('privacy-score');
  const [isDragOver, setIsDragOver] = useState(false);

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

  const handleOpen = async (r: ToolRoute) => {
    triggerLightHaptic();
    if (onOneTapPickFile && ONE_TAP_IMAGE_ROUTES.has(r)) {
      const nativeFile = await pickPhotoNativeOneTap('photos');
      if (nativeFile instanceof File) {
        onOneTapPickFile(r, nativeFile);
        return;
      }
      if (nativeFile === null) return; // User cancelled native picker cleanly
      if (quickPickRef.current) {
        pendingRouteRef.current = r;
        quickPickRef.current.value = '';
        quickPickRef.current.click();
        return;
      }
    }
    onOpenTool(r);
  };

  const handleCameraScore = async (e: React.MouseEvent) => {
    e.stopPropagation();
    triggerLightHaptic();
    if (onOneTapPickFile) {
      const nativeFile = await pickPhotoNativeOneTap('camera');
      if (nativeFile instanceof File) {
        onOneTapPickFile('privacy-score', nativeFile);
        return;
      }
      if (nativeFile === null) return;
      if (quickCameraRef.current) {
        pendingRouteRef.current = 'privacy-score';
        quickCameraRef.current.value = '';
        quickCameraRef.current.click();
        return;
      }
    }
    onOpenTool('privacy-score');
  };

  const handleFileChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (onOneTapPickFile) {
      onOneTapPickFile(pendingRouteRef.current, file);
    } else {
      onOpenTool(pendingRouteRef.current);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped && dropped.type.startsWith('image/') && onOneTapPickFile) {
      triggerLightHaptic();
      onOneTapPickFile('privacy-score', dropped);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
      {/* Hidden 1-Tap Direct Photo Pickers (zero double-tap!) */}
      <input
        ref={quickPickRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChosen}
      />
      <input
        ref={quickCameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFileChosen}
      />

      {/* SafeMask 2.1 Concept — Glowing Dashed 1-Tap Drop Zone Hero */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => handleOpen('privacy-score')}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpen('privacy-score');
          }
        }}
        className={`w-full text-start relative overflow-hidden rounded-3xl flex-[1.08] min-h-[138px] flex flex-col justify-between p-3.5 transition-all cursor-pointer group ${
          isDragOver
            ? 'glass-panel border-2 border-dashed border-emeraldbrand-bright shadow-[0_0_32px_rgba(0,229,153,0.45)] scale-[1.01]'
            : 'glass-panel border-[1.5px] border-dashed border-luminous-bright/50 emerald-glow active:scale-[0.99]'
        }`}
      >
        {/* Subtle 3D shield artwork glow on background */}
        <img
          src="/art/hero-score.webp"
          alt="SafeMask Privacy Score"
          className="absolute inset-0 w-full h-full object-cover object-right rtl:-scale-x-100 opacity-55 group-hover:scale-[1.04] transition-transform duration-500"
        />
        <div className="absolute -right-8 rtl:right-auto rtl:-left-8 -top-10 w-36 h-36 rounded-full border border-dashed border-luminous-bright/35 orbit-ring pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-r rtl:bg-gradient-to-l from-obsidian/92 via-obsidian/70 to-obsidian/35" />
        <div className="absolute inset-0 bg-gradient-to-t from-obsidian/88 via-transparent to-transparent" />

        {/* Top Row: Radar Badge (let 3D shield breathe on the right!) */}
        <div className="relative z-10 flex items-center justify-between gap-2 w-full">
          <div
            dir="ltr"
            className="inline-flex items-center gap-1.5 self-start px-2.5 py-0.5 rounded-full bg-obsidian/85 backdrop-blur-md border border-luminous-bright/45 text-[10px] font-extrabold tracking-wider text-emeraldbrand-bright"
          >
            <ShieldCheck className="w-3 h-3 text-luminous-bright shrink-0" />
            <span className="truncate">0–100 RADAR</span>
          </div>
          {isDragOver && (
            <span className="px-2 py-0.5 rounded-full bg-emeraldbrand/25 border border-emeraldbrand-bright text-[10px] font-extrabold text-emeraldbrand-bright">
              {t('home.dropHint')}
            </span>
          )}
        </div>

        {/* Center Drop-Zone Visual Cue */}
        <div className="relative z-10 flex items-center gap-3 my-0.5">
          <div className="w-11 h-11 rounded-2xl bg-obsidian/80 border border-luminous-bright/45 flex items-center justify-center shrink-0 shadow-[0_0_18px_rgba(56,189,248,0.22)]">
            {isDragOver ? (
              <Upload className="w-5 h-5 text-emeraldbrand-bright animate-bounce" />
            ) : (
              <ScanLine className="w-5 h-5 text-emeraldbrand-bright" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-[15px] sm:text-base font-extrabold text-white leading-tight tracking-tight drop-shadow truncate">
              {isDragOver ? t('home.dropHint') : t('tool.privacyScore.title')}
            </h1>
            <p className="text-[10.5px] text-slate-300/80 truncate">
              {t('app.localBadge')}
            </p>
          </div>
        </div>

        {/* Bottom 1-Tap Action Row: Full Pill CTA + Circular Camera Button */}
        <div className="relative z-10 flex items-center gap-2 w-full">
          <div className="flex-1 min-w-0 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl btn-primary-2027 font-extrabold text-[12.5px] shadow-[0_8px_22px_rgba(0,229,153,0.3)]">
            <ScanLine className="w-4 h-4 shrink-0" />
            <span className="truncate">{t('home.tapToPick')}</span>
          </div>

          <button
            type="button"
            aria-label={t('common.takePhoto')}
            onClick={handleCameraScore}
            className="w-10 h-10 rounded-full bg-obsidian/88 backdrop-blur-md border border-luminous-bright/50 text-emeraldbrand-bright flex items-center justify-center hover:bg-emeraldbrand/20 active:scale-95 transition shrink-0 shadow-lg"
          >
            <Camera className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>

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
      <div className="flex-[2.45] min-h-0 grid grid-cols-2 grid-rows-3 gap-2.5">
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

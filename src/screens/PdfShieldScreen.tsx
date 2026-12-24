import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brush,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Lock,
  Redo2,
  Share2,
  ShieldCheck,
  Square,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { RedactionBox, RedactionMode, RedactionStroke } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { RedactionCanvas } from '../components/RedactionCanvas';
import { StickyActionBar } from '../components/StickyActionBar';
import {
  exportRasterizedRedactedPdf,
  loadPdfFromFile,
  renderPdfPageToCanvas,
  type LoadedPdf,
} from '../engines/pdfEngine';
import { saveFileToDevice, shareOrDownloadFile } from '../engines/redactionEngine';
import { ENABLE_STORE_PAYWALL, PRICING_CONFIG } from '../config/pricing';
import { trackEvent } from '../services/analytics';
import { addHistoryEntry } from '../services/history';
import { triggerLightHaptic, triggerSuccessHaptic } from '../services/haptics';

interface PdfShieldScreenProps {
  isPro: boolean;
  onOpenPaywall: () => void;
}

interface PageSnapshot {
  boxes: RedactionBox[];
  strokes: RedactionStroke[];
}

export const PdfShieldScreen: React.FC<PdfShieldScreenProps> = ({ isPro, onOpenPaywall }) => {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [loadedPdf, setLoadedPdf] = useState<LoadedPdf | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageCanvas, setPageCanvas] = useState<HTMLCanvasElement | null>(null);
  const [pageBoxes, setPageBoxes] = useState<Record<number, RedactionBox[]>>({});
  const [pageStrokes, setPageStrokes] = useState<Record<number, RedactionStroke[]>>({});
  const [undoMap, setUndoMap] = useState<Record<number, PageSnapshot[]>>({});
  const [redoMap, setRedoMap] = useState<Record<number, PageSnapshot[]>>({});
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);

  const [mode, setMode] = useState<RedactionMode>('blackout');
  const [interactionMode, setInteractionMode] = useState<'draw' | 'brush'>('draw');
  const [zoom, setZoom] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const maxExportPages = isPro
    ? PRICING_CONFIG.proLimits.pdfMaxPages
    : PRICING_CONFIG.freeLimits.pdfMaxPagesFree;

  const handleImport = async (f?: File | null) => {
    if (!f) return;
    if (loadedPdf) {
      loadedPdf.doc.destroy().catch(() => {});
    }
    const pdf = await loadPdfFromFile(f);
    setFile(f);
    setLoadedPdf(pdf);
    setCurrentPage(1);
    setPageBoxes({});
    setPageStrokes({});
    setUndoMap({});
    setRedoMap({});
    setZoom(1);
    setStatusMsg(null);
    trackEvent('pdf_import', { tool: 'pdf-shield', count: pdf.numPages });
  };

  useEffect(() => {
    return () => {
      if (loadedPdf) {
        loadedPdf.doc.destroy().catch(() => {});
      }
    };
  }, [loadedPdf]);

  useEffect(() => {
    if (!loadedPdf) return;
    let active = true;
    renderPdfPageToCanvas(loadedPdf.doc, currentPage, 1.5).then((canvas) => {
      if (active) {
        setPageCanvas((prev) => {
          if (prev && prev !== canvas) {
            prev.width = 0;
            prev.height = 0;
          }
          return canvas;
        });
      } else {
        canvas.width = 0;
        canvas.height = 0;
      }
    });
    return () => {
      active = false;
    };
  }, [loadedPdf, currentPage]);

  const currentBoxes = pageBoxes[currentPage] || [];
  const currentStrokes = pageStrokes[currentPage] || [];

  const updateCurrentBoxes = (next: RedactionBox[]) => {
    setUndoMap((prev) => ({
      ...prev,
      [currentPage]: [
        ...(prev[currentPage] || []).slice(-15),
        { boxes: currentBoxes, strokes: currentStrokes },
      ],
    }));
    setRedoMap((prev) => ({ ...prev, [currentPage]: [] }));
    setPageBoxes((prev) => ({ ...prev, [currentPage]: next }));
  };

  const updateCurrentStrokes = (next: RedactionStroke[]) => {
    setUndoMap((prev) => ({
      ...prev,
      [currentPage]: [
        ...(prev[currentPage] || []).slice(-15),
        { boxes: currentBoxes, strokes: currentStrokes },
      ],
    }));
    setRedoMap((prev) => ({ ...prev, [currentPage]: [] }));
    setPageStrokes((prev) => ({ ...prev, [currentPage]: next }));
  };

  const handleUndo = () => {
    const stack = undoMap[currentPage] || [];
    if (stack.length === 0) return;
    triggerLightHaptic();
    const prev = stack[stack.length - 1];
    setRedoMap((r) => ({
      ...r,
      [currentPage]: [...(r[currentPage] || []), { boxes: currentBoxes, strokes: currentStrokes }],
    }));
    setUndoMap((u) => ({ ...u, [currentPage]: stack.slice(0, -1) }));
    setPageBoxes((p) => ({ ...p, [currentPage]: prev.boxes }));
    setPageStrokes((s) => ({ ...s, [currentPage]: prev.strokes }));
  };

  const handleRedo = () => {
    const stack = redoMap[currentPage] || [];
    if (stack.length === 0) return;
    triggerLightHaptic();
    const next = stack[stack.length - 1];
    setUndoMap((u) => ({
      ...u,
      [currentPage]: [...(u[currentPage] || []), { boxes: currentBoxes, strokes: currentStrokes }],
    }));
    setRedoMap((r) => ({ ...r, [currentPage]: stack.slice(0, -1) }));
    setPageBoxes((p) => ({ ...p, [currentPage]: next.boxes }));
    setPageStrokes((s) => ({ ...s, [currentPage]: next.strokes }));
  };

  const handleExport = async (share: boolean) => {
    if (!loadedPdf || !file) return;
    setIsExporting(true);
    setStatusMsg(null);
    try {
      const blob = await exportRasterizedRedactedPdf(
        loadedPdf.doc,
        pageBoxes,
        maxExportPages,
        (cur, tot) => setExportProgress(`${cur}/${tot}`),
        pageStrokes
      );
      const outName = `${file.name.replace(/\.pdf$/i, '')}-redacted.pdf`;
      if (share) {
        await shareOrDownloadFile(blob, outName, 'SafeMask Redacted PDF');
        trackEvent('share', { tool: 'pdf-shield' });
      } else {
        await saveFileToDevice(blob, outName, 'Save Redacted PDF');
      }

      triggerSuccessHaptic();
      const totalRegions =
        Object.values(pageBoxes).reduce((sum, arr) => sum + arr.length, 0) +
        Object.values(pageStrokes).reduce((sum, arr) => sum + arr.length, 0);
      trackEvent('pdf_export', { tool: 'pdf-shield', count: totalRegions });
      addHistoryEntry({
        tool: 'pdf-shield',
        itemCount: Math.min(loadedPdf.numPages, maxExportPages),
        regionsRedacted: totalRegions,
      });
      setStatusMsg(t('pdf.exportedSuccess'));
    } finally {
      setIsExporting(false);
      setExportProgress('');
    }
  };

  return (
    <div className="space-y-3.5">
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          handleImport(f);
        }}
      />

      {!loadedPdf ? (
        <div className="glass-panel rounded-3xl p-8 text-center space-y-5 mt-4 relative overflow-hidden">
          <div className="absolute -top-14 left-1/2 -translate-x-1/2 w-52 h-52 rounded-full bg-luminous/15 blur-3xl pointer-events-none" />
          <div className="w-16 h-16 mx-auto rounded-2xl bg-emeraldbrand/15 border border-luminous-bright/40 flex items-center justify-center emerald-glow relative">
            <FileText className="w-8 h-8 text-emeraldbrand-bright" />
          </div>
          <div className="space-y-1.5 relative">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-luminous/15 border border-luminous-bright/35 text-[10px] font-extrabold text-luminous-bright">
              <ShieldCheck className="w-3 h-3" />
              <span>0% RECOVERABLE TEXT • RASTERIZED VAULT</span>
            </div>
            <h2 className="text-lg font-extrabold text-white pt-1">{t('pdf.emptyTitle')}</h2>
            <p className="text-xs text-slate-300/85 max-w-xs mx-auto leading-relaxed">
              {t('pdf.emptyDesc')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="px-6 py-3 rounded-2xl btn-primary-2027 font-extrabold text-sm inline-flex items-center gap-2 transition relative"
          >
            <FileText className="w-4 h-4" />
            {t('common.importPdf')}
          </button>
        </div>
      ) : (
        <>
          {/* Page Navigation & Undo/Zoom */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="p-2 rounded-xl titanium-card text-slate-200 disabled:opacity-35"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-bold text-white px-2">
                {t('pdf.pageOf')} {currentPage} / {loadedPdf.numPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= loadedPdf.numPages}
                onClick={() => setCurrentPage((p) => Math.min(loadedPdf.numPages, p + 1))}
                className="p-2 rounded-xl titanium-card text-slate-200 disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={(undoMap[currentPage] || []).length === 0}
                className="p-2 rounded-xl titanium-card text-slate-200 disabled:opacity-35"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={(redoMap[currentPage] || []).length === 0}
                className="p-2 rounded-xl titanium-card text-slate-200 disabled:opacity-35"
              >
                <Redo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, z - 0.25))}
                className="p-2 rounded-xl titanium-card text-slate-300"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                className="p-2 rounded-xl titanium-card text-slate-300"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Page Filmstrip Quick-Jump Pills */}
          {loadedPdf.numPages > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {Array.from({ length: Math.min(loadedPdf.numPages, maxExportPages) }, (_, idx) => {
                const p = idx + 1;
                const count = (pageBoxes[p]?.length || 0) + (pageStrokes[p]?.length || 0);
                const active = p === currentPage;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      triggerLightHaptic();
                      setCurrentPage(p);
                    }}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold border shrink-0 transition ${
                      active
                        ? 'bg-emeraldbrand/20 border-emeraldbrand text-emeraldbrand-bright'
                        : 'bg-graphite border-borderdark text-slate-400'
                    }`}
                  >
                    P{p}
                    {count > 0 ? ` • ${count}` : ''}
                  </button>
                );
              })}
            </div>
          )}

          {!isPro && ENABLE_STORE_PAYWALL && loadedPdf.numPages > maxExportPages && (
            <div className="flex items-center justify-between gap-3 bg-emeraldbrand/10 border border-emeraldbrand/40 rounded-2xl px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-emeraldbrand-soft">
                <Lock className="w-4 h-4 shrink-0" />
                <span>{t('pdf.freeLimitNotice')}</span>
              </div>
              <button
                type="button"
                onClick={onOpenPaywall}
                className="px-3 py-1 rounded-lg btn-primary-2027 font-bold shrink-0"
              >
                {t('nav.pro')}
              </button>
            </div>
          )}

          {pageCanvas && (
            <RedactionCanvas
              source={pageCanvas}
              boxes={currentBoxes}
              onChangeBoxes={updateCurrentBoxes}
              strokes={currentStrokes}
              onChangeStrokes={updateCurrentStrokes}
              activeMode={mode}
              interactionMode={interactionMode}
              zoom={zoom}
              onChangeZoom={setZoom}
              selectedBoxId={selectedBoxId}
              onSelectBox={setSelectedBoxId}
            />
          )}

          {/* Mode + Box/Brush Selector */}
          <div className="titanium-card rounded-2xl p-2.5 space-y-2">
            <div className="grid grid-cols-3 gap-2">
              {(['blackout', 'blur', 'pixelate'] as RedactionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`py-2 rounded-xl text-xs font-bold border transition ${
                    mode === m
                      ? 'btn-primary-2027 border-transparent'
                      : 'bg-graphite text-slate-300 border-borderdark'
                  }`}
                >
                  {t(`image.mode.${m}`)}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-borderdark/70">
              <button
                type="button"
                onClick={() => setInteractionMode('draw')}
                className={`py-1.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                  interactionMode === 'draw'
                    ? 'bg-emeraldbrand/20 border-emeraldbrand text-emeraldbrand-bright'
                    : 'bg-graphite border-borderdark text-slate-300'
                }`}
              >
                <Square className="w-3.5 h-3.5" />
                {t('image.draw')}
              </button>
              <button
                type="button"
                onClick={() => setInteractionMode('brush')}
                className={`py-1.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                  interactionMode === 'brush'
                    ? 'bg-luminous/25 border-luminous-bright text-luminous-bright'
                    : 'bg-graphite border-borderdark text-slate-300'
                }`}
              >
                <Brush className="w-3.5 h-3.5" />
                {t('image.brush')}
              </button>
            </div>
          </div>

          {/* Mandatory Rasterized PDF Security Disclosure */}
          <div className="flex items-start gap-2.5 text-[11px] text-slate-300 titanium-card rounded-2xl p-3.5 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-solar-bright shrink-0 mt-0.5" />
            <span>{t('pdf.rasterNotice')}</span>
          </div>

          {statusMsg && (
            <div className="flex items-center gap-2 text-xs text-emeraldbrand-bright glass-panel border-emeraldbrand/45 rounded-xl px-3.5 py-2.5 font-semibold">
              <Check className="w-4 h-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          <StickyActionBar>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport(false)}
                className="py-3.5 rounded-2xl titanium-card text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {isExporting ? `${t('pdf.exporting')} ${exportProgress}` : t('pdf.exportBtn')}
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport(true)}
                className="py-3.5 rounded-2xl btn-primary-2027 font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Share2 className="w-4 h-4" />
                {t('common.share')}
              </button>
            </div>
          </StickyActionBar>
        </>
      )}
    </div>
  );
};

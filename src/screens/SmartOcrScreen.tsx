import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  Download,
  QrCode,
  ScanText,
  Share2,
  Square,
  Undo2,
} from 'lucide-react';
import type { RedactionBox } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { RedactionCanvas } from '../components/RedactionCanvas';
import { StickyActionBar } from '../components/StickyActionBar';
import {
  loadImageFromFile,
  renderProtectedImage,
  saveFileToDevice,
  shareOrDownloadFile,
} from '../engines/redactionEngine';
import { runLocalOcrScan } from '../engines/ocrEngine';
import { dedupeRedactionBoxes, detectVisualCodesAndFaces } from '../engines/visionDetectEngine';
import { trackEvent } from '../services/analytics';
import { addHistoryEntry } from '../services/history';
import { triggerLightHaptic, triggerSuccessHaptic } from '../services/haptics';

export const SmartOcrScreen: React.FC<{
  isPro?: boolean;
  incomingToken?: number;
  incomingFile?: File;
}> = ({ isPro = false, incomingToken, incomingFile }) => {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const lastTokenRef = useRef<number | undefined>(undefined);

  const [file, setFile] = useState<File | null>(null);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [suggestions, setSuggestions] = useState<RedactionBox[]>([]);
  const [appliedBoxes, setAppliedBoxes] = useState<RedactionBox[]>([]);
  const [undoSnapshot, setUndoSnapshot] = useState<RedactionBox[] | null>(null);
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hasScanned, setHasScanned] = useState(false);
  const [burnPulse, setBurnPulse] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleFile = async (f?: File | null) => {
    if (!f) return;
    try {
      const loaded = await loadImageFromFile(f);
      setFile(f);
      setImgEl(loaded);
      setSuggestions([]);
      setAppliedBoxes([]);
      setUndoSnapshot(null);
      setHasScanned(false);
      setStatusMsg(null);
      trackEvent('image_import', { tool: 'smart-ocr' });
    } catch {
      setStatusMsg(t('score.importError'));
    }
  };

  useEffect(() => {
    if (!incomingFile || incomingToken === undefined) return;
    if (lastTokenRef.current === incomingToken) return;
    lastTokenRef.current = incomingToken;
    handleFile(incomingFile);
  }, [incomingToken, incomingFile]);

  const handleScan = async () => {
    if (!file || !imgEl) return;
    setIsScanning(true);
    setProgress(8);
    setStatusMsg(null);
    trackEvent('ocr_start', { tool: 'smart-ocr' });
    try {
      const visionBoxes = await detectVisualCodesAndFaces(imgEl);
      const ocrResult = await runLocalOcrScan(
        imgEl,
        imgEl.naturalWidth,
        imgEl.naturalHeight,
        (pct) => setProgress(Math.max(15, pct)),
        undefined,
        visionBoxes
      );
      const combined = dedupeRedactionBoxes([...visionBoxes, ...ocrResult.boxes]);
      setSuggestions(combined);
      setHasScanned(true);
      triggerLightHaptic();
      trackEvent('ocr_complete', { tool: 'smart-ocr', count: combined.length });
    } catch {
      setHasScanned(true);
      setSuggestions([]);
    } finally {
      setIsScanning(false);
      setProgress(100);
    }
  };

  const toggleSuggestion = (id: string) => {
    setSuggestions((prev) =>
      prev.map((b) => (b.id === id ? { ...b, selected: !b.selected } : b))
    );
  };

  const selectAll = () =>
    setSuggestions((prev) => prev.map((b) => ({ ...b, selected: true })));
  const deselectAll = () =>
    setSuggestions((prev) => prev.map((b) => ({ ...b, selected: false })));

  const applySelected = () => {
    const chosen = suggestions.filter((s) => s.selected);
    if (chosen.length === 0) return;
    setUndoSnapshot(appliedBoxes);
    setAppliedBoxes([...appliedBoxes, ...chosen]);
    setSuggestions((prev) => prev.filter((s) => !s.selected));
    setBurnPulse(true);
    setTimeout(() => setBurnPulse(false), 750);
    triggerSuccessHaptic();
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    triggerLightHaptic();
    setAppliedBoxes(undoSnapshot);
    setUndoSnapshot(null);
  };

  const handleExport = async (share: boolean) => {
    if (!imgEl) return;
    const pendingSelected = suggestions.filter((s) => s.selected);
    const finalBoxes =
      pendingSelected.length > 0 ? [...appliedBoxes, ...pendingSelected] : appliedBoxes;

    if (pendingSelected.length > 0) {
      setUndoSnapshot(appliedBoxes);
      setAppliedBoxes(finalBoxes);
      setSuggestions((prev) => prev.filter((s) => !s.selected));
    }

    const isPng = file?.type === 'image/png';
    const mimeType = isPng ? 'image/png' : 'image/jpeg';
    const ext = isPng ? 'png' : 'jpg';

    const blob = await renderProtectedImage(
      imgEl,
      {
        boxes: finalBoxes,
        includeSafeMaskTag: !isPro,
      },
      mimeType
    );
    const name = `${(file?.name || 'ocr').replace(/\.[^.]+$/, '')}-redacted.${ext}`;
    if (share) {
      await shareOrDownloadFile(blob, name, 'SafeMask OCR Protected');
      trackEvent('share', { tool: 'smart-ocr' });
    } else {
      await saveFileToDevice(blob, name, 'Save Protected Photo');
    }
    triggerSuccessHaptic();
    trackEvent('export_complete', { tool: 'smart-ocr', count: finalBoxes.length });
    addHistoryEntry({
      tool: 'smart-ocr',
      itemCount: 1,
      regionsRedacted: finalBoxes.length,
    });
    setStatusMsg(t('image.exportedSuccess'));
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          handleFile(f);
        }}
      />

      {!imgEl ? (
        <div className="glass-panel rounded-3xl p-8 text-center space-y-5 mt-4 relative overflow-hidden">
          <div className="absolute -top-14 left-1/2 -translate-x-1/2 w-52 h-52 rounded-full bg-luminous/15 blur-3xl pointer-events-none" />
          <div className="w-16 h-16 mx-auto rounded-2xl bg-emeraldbrand/15 border border-luminous-bright/40 flex items-center justify-center emerald-glow relative">
            <ScanText className="w-8 h-8 text-emeraldbrand-bright" />
          </div>
          <div className="space-y-1.5 relative">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-luminous/15 border border-luminous-bright/35 text-[10px] font-extrabold text-luminous-bright">
              <QrCode className="w-3 h-3" />
              <span>AUTO OCR • QR • BARCODE • FACE</span>
            </div>
            <h2 className="text-lg font-extrabold text-white pt-1">{t('ocr.emptyTitle')}</h2>
            <p className="text-xs text-slate-300/85 max-w-xs mx-auto leading-relaxed">
              {t('ocr.emptyDesc')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="px-6 py-3 rounded-2xl btn-primary-2027 font-extrabold text-sm inline-flex items-center gap-2 transition relative"
          >
            <ScanText className="w-4 h-4" />
            {t('common.importImage')}
          </button>
          <p className="text-[11px] text-slate-400 max-w-xs mx-auto relative">{t('ocr.networkNote')}</p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={isScanning}
              onClick={handleScan}
              className="flex-1 py-2.5 px-4 rounded-xl btn-primary-2027 font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50 transition"
            >
              <ScanText className="w-4 h-4" />
              {isScanning ? `${t('ocr.scanning')} ${progress}%` : t('ocr.scanBtn')}
            </button>
            {undoSnapshot && (
              <button
                type="button"
                onClick={handleUndo}
                className="p-2.5 rounded-xl titanium-card text-slate-200"
                aria-label={t('common.undo')}
              >
                <Undo2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {isScanning && (
            <div className="w-full h-1.5 bg-surface rounded-full overflow-hidden">
              <div
                className="h-full shimmer-progress transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          {/* Canvas with live Radar Sweep when scanning + Pixel-Burn glow pulse when applied */}
          <div
            className={`relative rounded-2xl transition-shadow duration-500 ${
              burnPulse ? 'ring-2 ring-emeraldbrand-bright shadow-[0_0_28px_rgba(0,229,153,0.5)]' : ''
            }`}
          >
            <RedactionCanvas
              source={imgEl}
              boxes={appliedBoxes}
              onChangeBoxes={setAppliedBoxes}
              suggestedBoxes={suggestions}
              onToggleSuggestedBox={toggleSuggestion}
              includeSafeMaskTag={!isPro}
              activeMode="blackout"
              selectedBoxId={selectedBoxId}
              onSelectBox={setSelectedBoxId}
            />
            {isScanning && (
              <div className="absolute inset-0 overflow-hidden rounded-2xl pointer-events-none z-20">
                <div className="w-full radar-scanline" />
              </div>
            )}
          </div>

          {/* Suggested OCR + QR/Barcode/Face Regions */}
          {hasScanned && (
            <div className="titanium-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">
                  {t('ocr.foundCount')}: {suggestions.length}
                </span>
                {suggestions.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={selectAll}
                      className="text-xs font-semibold text-emeraldbrand-bright hover:underline"
                    >
                      {t('ocr.selectAll')}
                    </button>
                    <button
                      type="button"
                      onClick={deselectAll}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      {t('ocr.deselectAll')}
                    </button>
                  </div>
                )}
              </div>

              {suggestions.length === 0 ? (
                <p className="text-xs text-slate-400">{t('ocr.noneFound')}</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {suggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleSuggestion(s.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                          s.selected
                            ? s.source === 'vision'
                              ? 'bg-luminous/20 border-luminous-bright text-luminous-bright'
                              : 'bg-emeraldbrand/20 border-emeraldbrand text-emeraldbrand-bright'
                            : 'bg-graphite border-borderdark text-slate-400'
                        }`}
                      >
                        {s.selected ? (
                          <CheckSquare className="w-3.5 h-3.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                        {s.label || 'SENSITIVE'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={applySelected}
                    className="w-full py-2.5 rounded-xl btn-primary-2027 font-extrabold text-xs transition"
                  >
                    {t('ocr.apply')}
                  </button>
                </>
              )}
            </div>
          )}

          <div className="flex items-start gap-2 text-[11px] text-slate-300/80 titanium-card rounded-xl p-3">
            <AlertTriangle className="w-4 h-4 text-solar-bright shrink-0 mt-0.5" />
            <span>{t('ocr.disclaimer')}</span>
          </div>

          {statusMsg && (
            <div className="flex items-center gap-2 text-xs text-emeraldbrand-bright bg-emeraldbrand/15 border border-luminous-bright/35 rounded-xl px-3.5 py-2.5">
              <Check className="w-4 h-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          <StickyActionBar>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleExport(false)}
                className="py-3.5 rounded-2xl titanium-card text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                {t('common.save')}
              </button>
              <button
                type="button"
                onClick={() => handleExport(true)}
                className="py-3.5 rounded-2xl btn-primary-2027 font-extrabold text-sm flex items-center justify-center gap-2"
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

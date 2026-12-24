import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brush,
  Camera,
  Check,
  Crop,
  Crown,
  Download,
  Eye,
  Hand,
  ImagePlus,
  Redo2,
  RotateCcw,
  Share2,
  Square,
  Stamp,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { RedactionBox, RedactionMode, RedactionStroke, WatermarkConfig } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { RedactionCanvas } from '../components/RedactionCanvas';
import { WatermarkControls } from '../components/WatermarkControls';
import { StickyActionBar } from '../components/StickyActionBar';
import { SaveConfirmSheet } from '../components/SaveConfirmSheet';
import {
  cropImageElement,
  loadImageFromFile,
  renderProtectedImage,
  saveFileToDevice,
  shareOrDownloadFile,
  type CropRect,
} from '../engines/redactionEngine';
import { trackEvent } from '../services/analytics';
import { addHistoryEntry } from '../services/history';
import { ENABLE_STORE_PAYWALL } from '../config/pricing';
import { triggerLightHaptic, triggerSuccessHaptic } from '../services/haptics';

interface ImageShieldScreenProps {
  initialWatermarkOpen?: boolean;
  isPro?: boolean;
  onOpenPaywall?: () => void;
  incomingToken?: number;
  incomingFile?: File;
  incomingImgEl?: HTMLImageElement;
  incomingBoxes?: RedactionBox[];
}

interface CanvasSnapshot {
  boxes: RedactionBox[];
  strokes: RedactionStroke[];
}

const DEFAULT_WATERMARK: WatermarkConfig = {
  enabled: false,
  text: 'FOR VERIFICATION ONLY',
  position: 'tiled',
  fontSize: 28,
  opacity: 0.28,
  color: '#00E599',
  rotation: -28,
  fontFamily: 'sans-serif',
  includeTimestamp: false,
};

export const ImageShieldScreen: React.FC<ImageShieldScreenProps> = ({
  initialWatermarkOpen = false,
  isPro = false,
  onOpenPaywall,
  incomingToken,
  incomingFile,
  incomingImgEl,
  incomingBoxes,
}) => {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const lastTokenRef = useRef<number | undefined>(undefined);

  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [originalImgEl, setOriginalImgEl] = useState<HTMLImageElement | null>(null);
  const [sourceMime, setSourceMime] = useState<'image/jpeg' | 'image/png'>('image/jpeg');
  const [fileName, setFileName] = useState('protected.jpg');
  const [boxes, setBoxes] = useState<RedactionBox[]>([]);
  const [strokes, setStrokes] = useState<RedactionStroke[]>([]);
  const [undoStack, setUndoStack] = useState<CanvasSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<CanvasSnapshot[]>([]);
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);

  const [mode, setMode] = useState<RedactionMode>('blackout');
  const [customColor, setCustomColor] = useState('#00E599');
  const [interactionMode, setInteractionMode] = useState<'draw' | 'brush' | 'pan' | 'crop'>('draw');
  const [brushSize, setBrushSize] = useState<number>(0.045);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [zoom, setZoom] = useState(1);

  const [showWatermarkPanel, setShowWatermarkPanel] = useState(initialWatermarkOpen);
  const [watermark, setWatermark] = useState<WatermarkConfig>({
    ...DEFAULT_WATERMARK,
    enabled: initialWatermarkOpen,
  });
  const [showBeforeAfter, setShowBeforeAfter] = useState(false);
  const [includeSafeMaskTag, setIncludeSafeMaskTag] = useState(!isPro);
  const [isExporting, setIsExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [lastSavedBlob, setLastSavedBlob] = useState<Blob | null>(null);
  const [showSaveSheet, setShowSaveSheet] = useState(false);

  const totalEditsCount = boxes.length + strokes.length;

  const pushBoxes = (nextBoxes: RedactionBox[]) => {
    setUndoStack((prev) => [...prev.slice(-24), { boxes, strokes }]);
    setRedoStack([]);
    setBoxes(nextBoxes);
  };

  const pushStrokes = (nextStrokes: RedactionStroke[]) => {
    setUndoStack((prev) => [...prev.slice(-24), { boxes, strokes }]);
    setRedoStack([]);
    setStrokes(nextStrokes);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    triggerLightHaptic();
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, { boxes, strokes }]);
    setUndoStack((u) => u.slice(0, -1));
    setBoxes(prev.boxes);
    setStrokes(prev.strokes);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    triggerLightHaptic();
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, { boxes, strokes }]);
    setRedoStack((r) => r.slice(0, -1));
    setBoxes(next.boxes);
    setStrokes(next.strokes);
  };

  const handleReset = () => {
    triggerLightHaptic();
    setUndoStack((prev) => [...prev.slice(-24), { boxes, strokes }]);
    setRedoStack([]);
    setBoxes([]);
    setStrokes([]);
    if (originalImgEl) setImgEl(originalImgEl);
    setCropRect(null);
    setZoom(1);
    setInteractionMode('draw');
    setSelectedBoxId(null);
    setStatusMsg(null);
  };

  const handleApplyCrop = async () => {
    if (!imgEl || !cropRect) return;
    try {
      const cropped = await cropImageElement(imgEl, cropRect, sourceMime);
      const remappedBoxes: RedactionBox[] = boxes
        .map((b) => {
          const x1 = Math.max(0, (b.x - cropRect.x) / cropRect.width);
          const y1 = Math.max(0, (b.y - cropRect.y) / cropRect.height);
          const x2 = Math.min(1, (b.x + b.width - cropRect.x) / cropRect.width);
          const y2 = Math.min(1, (b.y + b.height - cropRect.y) / cropRect.height);
          return { ...b, x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
        })
        .filter((b) => b.width > 0.01 && b.height > 0.01);

      const remappedStrokes: RedactionStroke[] = strokes
        .map((s) => ({
          ...s,
          points: s.points
            .map((pt) => ({
              x: (pt.x - cropRect.x) / cropRect.width,
              y: (pt.y - cropRect.y) / cropRect.height,
            }))
            .filter((pt) => pt.x >= -0.05 && pt.x <= 1.05 && pt.y >= -0.05 && pt.y <= 1.05),
        }))
        .filter((s) => s.points.length > 0);

      setImgEl(cropped);
      setBoxes(remappedBoxes);
      setStrokes(remappedStrokes);
      setUndoStack([]);
      setRedoStack([]);
      setCropRect(null);
      setInteractionMode('draw');
      setZoom(1);
      triggerSuccessHaptic();
    } catch {
      // ignore crop error
    }
  };

  const handleImport = async (file?: File | null) => {
    if (!file) return;
    setImportError(null);
    setStatusMsg(null);
    try {
      const loaded = await loadImageFromFile(file);
      const isPng = file.type === 'image/png';
      setImgEl(loaded);
      setOriginalImgEl(loaded);
      setSourceMime(isPng ? 'image/png' : 'image/jpeg');
      const base = file.name.replace(/\.[^.]+$/, '');
      setFileName(`${base}-safemask.${isPng ? 'png' : 'jpg'}`);
      setBoxes([]);
      setStrokes([]);
      setUndoStack([]);
      setRedoStack([]);
      setCropRect(null);
      setZoom(1);
      setLastSavedBlob(null);
      trackEvent('image_import', { tool: initialWatermarkOpen ? 'watermark' : 'image-shield' });
    } catch {
      setImportError(t('score.importError'));
    }
  };

  useEffect(() => {
    if (incomingToken === undefined || lastTokenRef.current === incomingToken) return;
    lastTokenRef.current = incomingToken;
    if (incomingImgEl) {
      const isPng = incomingFile?.type === 'image/png';
      const base = (incomingFile?.name || 'protected').replace(/\.[^.]+$/, '');
      setImgEl(incomingImgEl);
      setOriginalImgEl(incomingImgEl);
      setSourceMime(isPng ? 'image/png' : 'image/jpeg');
      setFileName(`${base}-safemask.${isPng ? 'png' : 'jpg'}`);
      setBoxes(incomingBoxes || []);
      setStrokes([]);
      setUndoStack([]);
      setRedoStack([]);
      setCropRect(null);
      setZoom(1);
      setStatusMsg(null);
      setImportError(null);
      setLastSavedBlob(null);
    } else if (incomingFile) {
      handleImport(incomingFile);
    }
  }, [incomingToken, incomingFile, incomingImgEl, incomingBoxes]);

  const handleExport = async (share: boolean) => {
    if (!imgEl) return;
    setIsExporting(true);
    setStatusMsg(null);
    trackEvent('redaction_start', { tool: 'image-shield', count: totalEditsCount });
    try {
      const blob = await renderProtectedImage(
        imgEl,
        {
          boxes,
          strokes,
          watermark,
          crop: cropRect,
          includeSafeMaskTag,
        },
        sourceMime
      );
      setLastSavedBlob(blob);

      const status = share
        ? await shareOrDownloadFile(blob, fileName, 'SafeMask Protected Photo')
        : await saveFileToDevice(blob, fileName, 'Save Protected Photo');

      if (share) trackEvent('share', { tool: 'image-shield' });

      if (status === 'downloaded' || status === 'saved' || status === 'shared') {
        triggerSuccessHaptic();
        setStatusMsg(t('image.exportedSuccess'));
      } else if (status === 'failed') {
        setStatusMsg(t('common.saveFailed'));
        setShowSaveSheet(true);
      }

      if (status !== 'cancelled' && status !== 'failed') {
        trackEvent('redaction_complete', {
          tool: 'image-shield',
          count: totalEditsCount,
          hasWatermark: watermark.enabled,
        });
        trackEvent('export_complete', {
          tool: 'image-shield',
          format: sourceMime === 'image/png' ? 'png' : 'jpeg',
        });
        addHistoryEntry({
          tool: initialWatermarkOpen ? 'watermark' : 'image-shield',
          itemCount: 1,
          regionsRedacted: totalEditsCount,
        });
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-3.5">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          handleImport(f);
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          handleImport(f);
        }}
      />
      {importError && (
        <div className="flex items-center gap-2 text-xs text-red-200 bg-red-500/15 border border-red-500/45 rounded-2xl px-3.5 py-2.5">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{importError}</span>
        </div>
      )}

      {!imgEl ? (
        <div className="glass-panel rounded-3xl p-8 text-center space-y-5 mt-4 relative overflow-hidden">
          <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-52 h-52 rounded-full bg-luminous/15 blur-3xl pointer-events-none" />
          <div className="relative w-16 h-16 mx-auto rounded-2xl bg-emeraldbrand/15 border border-luminous-bright/40 flex items-center justify-center emerald-glow">
            <ImagePlus className="w-8 h-8 text-emeraldbrand-bright" />
          </div>
          <div className="space-y-1.5 relative">
            <h2 className="text-lg font-extrabold text-white">{t('image.emptyTitle')}</h2>
            <p className="text-xs text-slate-300/85 max-w-xs mx-auto leading-relaxed">
              {t('image.emptyDesc')}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-1 relative">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-5 py-3 rounded-2xl btn-primary-2027 font-extrabold text-sm flex items-center gap-2 transition"
            >
              <ImagePlus className="w-4 h-4" />
              {t('common.importImage')}
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="px-4 py-3 rounded-2xl titanium-card text-slate-200 font-semibold text-sm flex items-center gap-2 hover:border-luminous-bright/50 transition"
            >
              <Camera className="w-4 h-4" />
              {t('common.takePhoto')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Top Action Bar */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                aria-label={t('common.undo')}
                className="p-2 rounded-xl titanium-card text-slate-200 disabled:opacity-35"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                aria-label={t('common.redo')}
                className="p-2 rounded-xl titanium-card text-slate-200 disabled:opacity-35"
              >
                <Redo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label={t('common.reset')}
                className="p-2 rounded-xl titanium-card text-slate-200"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-slate-400 pl-1">
                {totalEditsCount} {t('image.regionsCount')}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                aria-label={t('image.zoomOut')}
                className="p-2 rounded-xl titanium-card text-slate-300"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono text-slate-300 w-10 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))}
                aria-label={t('image.zoomIn')}
                className="p-2 rounded-xl titanium-card text-slate-300"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowBeforeAfter((v) => !v)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1 transition ${
                  showBeforeAfter
                    ? 'bg-emeraldbrand/20 border-emeraldbrand text-emeraldbrand-bright'
                    : 'titanium-card text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                {t('common.beforeAfter')}
              </button>
            </div>
          </div>

          {showBeforeAfter && (
            <div className="text-[11px] text-solar-bright bg-solar/10 border border-solar/35 rounded-xl px-3 py-2">
              {t('common.beforeAfterWarn')}
            </div>
          )}

          {/* Interactive Canvas with 2.5x Magnifier Loupe, Magic Brush & Pinch-to-Zoom */}
          <RedactionCanvas
            source={imgEl}
            boxes={boxes}
            onChangeBoxes={pushBoxes}
            strokes={strokes}
            onChangeStrokes={pushStrokes}
            brushSize={brushSize}
            activeMode={mode}
            activeColor={customColor}
            watermark={watermark}
            includeSafeMaskTag={includeSafeMaskTag}
            zoom={zoom}
            onChangeZoom={setZoom}
            interactionMode={interactionMode}
            cropRect={cropRect}
            onChangeCropRect={setCropRect}
            showBeforeAfter={showBeforeAfter}
            selectedBoxId={selectedBoxId}
            onSelectBox={setSelectedBoxId}
          />

          {/* Instant Apply / Cancel Crop bar */}
          {interactionMode === 'crop' && (
            <div className="flex items-center justify-between gap-2 bg-solar/15 border border-solar/50 rounded-2xl px-3.5 py-2.5">
              <span className="text-xs font-semibold text-solar-bright">
                {cropRect ? t('image.applyCrop') : t('image.cropDragHint')}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setCropRect(null);
                    setInteractionMode('draw');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-graphite border border-borderdark text-xs font-bold text-slate-300"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={!cropRect}
                  onClick={handleApplyCrop}
                  className="px-3.5 py-1.5 rounded-xl btn-primary-2027 text-xs font-extrabold disabled:opacity-40 flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  {t('image.applyCrop')}
                </button>
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-400 text-center">
            {interactionMode === 'brush' ? t('image.brushHint') : t('image.dragHint')}
          </p>

          {/* 2027 Titanium Studio Toolbar */}
          <div className="titanium-card rounded-2xl p-3 space-y-3">
            {/* Effect Style Selector */}
            <div className="grid grid-cols-4 gap-1.5">
              {(['blackout', 'blur', 'pixelate', 'color'] as RedactionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    triggerLightHaptic();
                    setMode(m);
                    if (interactionMode === 'pan' || interactionMode === 'crop') {
                      setInteractionMode('draw');
                    }
                  }}
                  className={`py-2 rounded-xl text-xs font-bold border transition ${
                    mode === m && (interactionMode === 'draw' || interactionMode === 'brush')
                      ? 'btn-primary-2027 border-transparent'
                      : 'bg-graphite text-slate-300 border-borderdark hover:border-luminous-bright/40'
                  }`}
                >
                  {t(`image.mode.${m}`)}
                </button>
              ))}
            </div>

            {mode === 'color' && (
              <div className="flex items-center gap-2 pt-0.5">
                {['#00E599', '#38BDF8', '#050811', '#FFFFFF', '#EF4444', '#F59E0B'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCustomColor(c)}
                    className={`w-6 h-6 rounded-full border-2 ${
                      customColor === c ? 'border-emeraldbrand-bright scale-110' : 'border-borderdark'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            )}

            {/* Brush Size Picker when Magic Brush is active */}
            {interactionMode === 'brush' && (
              <div className="flex items-center justify-between gap-2 bg-obsidian/65 rounded-xl px-3 py-1.5 border border-borderdark">
                <span className="text-[11px] font-bold text-emeraldbrand-bright">
                  {t('image.brushSize')}
                </span>
                <div className="flex items-center gap-1.5">
                  {[
                    { label: 'S', val: 0.028 },
                    { label: 'M', val: 0.048 },
                    { label: 'L', val: 0.075 },
                  ].map((b) => (
                    <button
                      key={b.label}
                      type="button"
                      onClick={() => setBrushSize(b.val)}
                      className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold border ${
                        brushSize === b.val
                          ? 'bg-emeraldbrand/25 border-emeraldbrand text-emeraldbrand-bright'
                          : 'bg-graphite border-borderdark text-slate-400'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Interaction tools: Box / Magic Brush / Pan / Crop / Watermark / Change Photo */}
            <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-borderdark/80 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    triggerLightHaptic();
                    setInteractionMode('draw');
                  }}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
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
                  onClick={() => {
                    triggerLightHaptic();
                    setInteractionMode('brush');
                  }}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                    interactionMode === 'brush'
                      ? 'bg-luminous/25 border-luminous-bright text-luminous-bright shadow-[0_0_12px_rgba(56,189,248,0.28)]'
                      : 'bg-graphite border-borderdark text-slate-300'
                  }`}
                >
                  <Brush className="w-3.5 h-3.5" />
                  {t('image.brush')}
                </button>
                <button
                  type="button"
                  onClick={() => setInteractionMode('pan')}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                    interactionMode === 'pan'
                      ? 'bg-emeraldbrand/20 border-emeraldbrand text-emeraldbrand-bright'
                      : 'bg-graphite border-borderdark text-slate-300'
                  }`}
                >
                  <Hand className="w-3.5 h-3.5" />
                  {t('image.pan')}
                </button>
                <button
                  type="button"
                  onClick={() => setInteractionMode(interactionMode === 'crop' ? 'draw' : 'crop')}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                    interactionMode === 'crop'
                      ? 'bg-solar/20 border-solar-bright text-solar-bright'
                      : 'bg-graphite border-borderdark text-slate-300'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  {t('image.crop')}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowWatermarkPanel((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                    showWatermarkPanel || watermark.enabled
                      ? 'bg-emeraldbrand/20 border-emeraldbrand text-emeraldbrand-bright'
                      : 'bg-graphite border-borderdark text-slate-300'
                  }`}
                >
                  <Stamp className="w-3.5 h-3.5" />
                  {t('image.watermarkTab')}
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={t('common.importImage')}
                  className="px-2.5 py-1.5 rounded-xl text-xs bg-graphite border border-borderdark text-slate-300"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {showWatermarkPanel && (
            <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end justify-center">
              <div className="w-full max-w-lg max-h-[78dvh] overflow-y-auto glass-panel rounded-t-3xl p-4 safe-bottom space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold text-white">{t('watermark.title')}</span>
                  <button
                    type="button"
                    onClick={() => setShowWatermarkPanel(false)}
                    className="p-1.5 rounded-full bg-surface text-slate-300"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <WatermarkControls config={watermark} onChange={setWatermark} />
                <button
                  type="button"
                  onClick={() => setShowWatermarkPanel(false)}
                  className="w-full py-3 rounded-2xl btn-primary-2027 font-extrabold text-sm"
                >
                  {t('common.done')}
                </button>
              </div>
            </div>
          )}

          {/* Balanced Free/Pro SafeMask Badge Control */}
          <div className="flex items-center justify-between titanium-card rounded-2xl px-4 py-2.5 text-xs text-slate-300">
            <span className="truncate pr-2">
              {isPro || !ENABLE_STORE_PAYWALL ? t('image.safeMaskBadge') : t('common.removeBadgePro')}
            </span>
            {isPro || !ENABLE_STORE_PAYWALL ? (
              <input
                type="checkbox"
                checked={includeSafeMaskTag}
                onChange={(e) => setIncludeSafeMaskTag(e.target.checked)}
                className="accent-emerald-400 w-4 h-4 shrink-0"
              />
            ) : (
              <button
                type="button"
                onClick={onOpenPaywall}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emeraldbrand/15 border border-emeraldbrand/50 text-[11px] font-extrabold text-emeraldbrand-bright shrink-0"
              >
                <Crown className="w-3 h-3" />
                <span>PRO</span>
              </button>
            )}
          </div>

          {statusMsg && (
            <div className="flex items-center justify-between gap-2 text-xs text-emeraldbrand-bright bg-emeraldbrand/15 border border-luminous-bright/35 rounded-xl px-3.5 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Check className="w-4 h-4 shrink-0" />
                <span className="truncate">{statusMsg}</span>
              </div>
              {lastSavedBlob && (
                <button
                  type="button"
                  onClick={() => setShowSaveSheet(true)}
                  className="underline font-bold text-[11px] shrink-0"
                >
                  {t('score.saveFallbackBtn')}
                </button>
              )}
            </div>
          )}

          {/* Export / Share Safe CTA */}
          <StickyActionBar>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport(false)}
                className="py-3.5 rounded-2xl titanium-card hover:border-luminous-bright/60 text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {t('common.save')}
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport(true)}
                className="py-3.5 rounded-2xl btn-primary-2027 font-extrabold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                <Share2 className="w-4 h-4" />
                {t('common.share')}
              </button>
            </div>
          </StickyActionBar>
        </>
      )}

      {showSaveSheet && lastSavedBlob && (
        <SaveConfirmSheet
          blob={lastSavedBlob}
          filename={fileName}
          onClose={() => setShowSaveSheet(false)}
        />
      )}
    </div>
  );
};

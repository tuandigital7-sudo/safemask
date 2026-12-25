import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Crown,
  Download,
  Gauge,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import type { RedactionBox, RedactionMode, WatermarkConfig } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { getLanguageMeta } from '../i18n/languages';
import { RedactionCanvas } from '../components/RedactionCanvas';
import { StickyActionBar } from '../components/StickyActionBar';
import { SaveConfirmSheet } from '../components/SaveConfirmSheet';
import {
  applyOneTapShieldFix,
  auditPhotoPrivacy,
  computePostFixScore,
  loadImageFromFile,
  type PhotoPrivacyAudit,
  type ScoreIssue,
} from '../engines/privacyScoreEngine';
import {
  renderViralScoreCard,
  saveFileToDevice,
  shareOrDownloadFile,
} from '../engines/redactionEngine';
import { trackEvent } from '../services/analytics';
import { addHistoryEntry } from '../services/history';
import { ENABLE_STORE_PAYWALL } from '../config/pricing';
import { triggerLightHaptic, triggerSuccessHaptic } from '../services/haptics';
import { pickPhotoNativeOneTap } from '../services/nativeMedia';

interface PrivacyScoreScreenProps {
  isPro: boolean;
  onOpenPaywall: () => void;
  incomingToken?: number;
  incomingFile?: File;
  onEditInImageShield?: (
    file: File | null,
    imgEl: HTMLImageElement,
    boxes: RedactionBox[]
  ) => void;
}

const BASE_VERIFY_WATERMARK: Omit<WatermarkConfig, 'text'> = {
  enabled: true,
  position: 'tiled',
  fontSize: 26,
  opacity: 0.24,
  color: '#00E599',
  rotation: -28,
  fontFamily: 'sans-serif',
  includeTimestamp: true,
};

export const PrivacyScoreScreen: React.FC<PrivacyScoreScreenProps> = ({
  isPro,
  onOpenPaywall,
  incomingToken,
  incomingFile,
  onEditInImageShield,
}) => {
  const { t, lang } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const lastHandledTokenRef = useRef<number | undefined>(undefined);
  const animatedScoreRef = useRef<number>(0);

  const [file, setFile] = useState<File | null>(null);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanPhase, setScanPhase] = useState<'exif' | 'vision' | 'loading-ocr' | 'scanning-ocr'>('exif');
  const [scanProgress, setScanProgress] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);
  const [audit, setAudit] = useState<PhotoPrivacyAudit | null>(null);
  const [boxes, setBoxes] = useState<RedactionBox[]>([]);
  const [boxMode, setBoxMode] = useState<RedactionMode>('blackout');
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  const [addVerifyWatermark, setAddVerifyWatermark] = useState(false);

  const [fixedResult, setFixedResult] = useState<{
    blob: Blob;
    beforeScore: number;
    afterScore: number;
    exifRemaining: number;
    filename: string;
  } | null>(null);
  const [saveToast, setSaveToast] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const [showSaveSheet, setShowSaveSheet] = useState(false);
  const [showAllRisks, setShowAllRisks] = useState(false);
  const [animatedScore, setAnimatedScore] = useState<number>(0);
  const [showShockwave, setShowShockwave] = useState(false);
  const [isFixing, setIsFixing] = useState(false);
  const [freeScansUsed, setFreeScansUsed] = useState(0);

  const canRunDeepPro = isPro || freeScansUsed < 1;

  // Clean up object URL for Radar preview
  useEffect(() => {
    return () => {
      if (previewSrc) URL.revokeObjectURL(previewSrc);
    };
  }, [previewSrc]);

  // Smooth spring animation for radial gauge score (ref-backed, no stale closure)
  const targetScore = fixedResult ? fixedResult.afterScore : (audit?.score ?? 0);
  useEffect(() => {
    let raf = 0;
    let current = animatedScoreRef.current;
    const step = () => {
      const diff = targetScore - current;
      if (Math.abs(diff) < 0.8) {
        animatedScoreRef.current = targetScore;
        setAnimatedScore(targetScore);
        return;
      }
      current += diff * 0.24;
      const rounded = Math.round(current);
      animatedScoreRef.current = rounded;
      setAnimatedScore(rounded);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [targetScore]);

  const runAuditOnLoaded = async (f: File, loaded: HTMLImageElement, forceDeep = false) => {
    setIsScanning(true);
    setScanPhase('exif');
    setScanProgress(10);
    setImportError(null);
    setSaveToast(null);
    setFixedResult(null);
    try {
      const result = await auditPhotoPrivacy(
        f,
        loaded,
        forceDeep || canRunDeepPro,
        (pct) => setScanProgress(pct),
        (phase) => setScanPhase(phase)
      );
      setAudit(result);
      animatedScoreRef.current = result.score;
      setAnimatedScore(result.score);
      setBoxes(result.suggestedBoxes.map((b) => ({ ...b, mode: b.source === 'vision' && b.label === 'FACE' ? 'blur' : boxMode })));
      if (!isPro && canRunDeepPro) {
        setFreeScansUsed((n) => n + 1);
      }
      trackEvent('feature_usage', { tool: 'privacy-score', count: result.score });
    } catch {
      setImportError(t('score.importError'));
    } finally {
      setIsScanning(false);
    }
  };

  const handleImport = async (f?: File | null) => {
    if (!f) return;
    setImportError(null);
    setSaveToast(null);
    setIsScanning(true);
    setScanProgress(5);
    setScanPhase('exif');
    try {
      const loaded = await loadImageFromFile(f);
      if (previewSrc) URL.revokeObjectURL(previewSrc);
      const objUrl = URL.createObjectURL(f);
      setPreviewSrc(objUrl);
      setFile(f);
      setImgEl(loaded);
      setAudit(null);
      setBoxes([]);
      setSelectedBoxId(null);
      setFixedResult(null);
      animatedScoreRef.current = 0;
      setAnimatedScore(0);
      trackEvent('image_import', { tool: 'privacy-score' });
      await runAuditOnLoaded(f, loaded);
    } catch {
      setIsScanning(false);
      setImportError(t('score.importError'));
    }
  };

  // Auto-start scan immediately when arriving via 1-Tap Home pick
  useEffect(() => {
    if (!incomingFile || incomingToken === undefined) return;
    if (lastHandledTokenRef.current === incomingToken) return;
    lastHandledTokenRef.current = incomingToken;
    handleImport(incomingFile);
  }, [incomingToken, incomingFile]);

  const verifyWatermarkConfig: WatermarkConfig = {
    ...BASE_VERIFY_WATERMARK,
    text: getLanguageMeta(lang).defaultWatermark,
  };

  const handleBoxesChange = (nextBoxes: RedactionBox[]) => {
    setBoxes(nextBoxes);
    if (fixedResult) {
      setFixedResult(null);
      setSaveToast(null);
    }
  };

  const handleApplyStyleToAll = (nextMode: RedactionMode) => {
    triggerLightHaptic();
    setBoxMode(nextMode);
    setBoxes((prev) => prev.map((b) => ({ ...b, mode: nextMode })));
    if (fixedResult) {
      setFixedResult(null);
      setSaveToast(null);
    }
  };

  const handleRestoreAutoBoxes = () => {
    if (!audit) return;
    triggerLightHaptic();
    setBoxes(
      audit.suggestedBoxes.map((b) => ({
        ...b,
        mode: b.source === 'vision' && b.label === 'FACE' ? 'blur' : boxMode,
      }))
    );
    setFixedResult(null);
    setSaveToast(null);
  };

  const getLocalizedIssueTitle = (issue: ScoreIssue): string => {
    const suffix = issue.count && issue.count > 1 ? ` (${issue.count})` : '';
    switch (issue.id) {
      case 'gps':
        return t('score.issue.gps');
      case 'device':
        return t('score.issue.device');
      case 'timestamp':
        return t('score.issue.timestamp');
      case 'exif-other':
        return t('score.issue.exifOther');
      default:
        if (issue.category === 'OCR_ID') {
          const isQr = issue.rawLabel?.includes('QR') || issue.rawLabel?.includes('BARCODE');
          return `${t(isQr ? 'score.issue.qr' : 'score.issue.id')}${suffix}`;
        }
        if (issue.category === 'OCR_BANK') return `${t('score.issue.bank')}${suffix}`;
        if (issue.category === 'OCR_PHONE') return `${t('score.issue.phone')}${suffix}`;
        if (issue.category === 'OCR_EMAIL') return `${t('score.issue.email')}${suffix}`;
        if (issue.rawLabel?.includes('FACE')) return `${t('score.issue.face')}${suffix}`;
        return `${t('score.issue.other')}${issue.rawLabel ? ` (${issue.rawLabel})` : ''}${suffix}`;
    }
  };

  const handleOneTapFix = async () => {
    if (!imgEl || !audit) return;
    setIsFixing(true);
    setSaveToast(null);
    try {
      const isPng = file?.type === 'image/png';
      const ext = isPng ? 'png' : 'jpg';
      const base = (file?.name || 'safemask').replace(/\.[^.]+$/, '');
      const res = await applyOneTapShieldFix(
        imgEl,
        boxes,
        addVerifyWatermark ? verifyWatermarkConfig : undefined,
        !isPro,
        isPng ? 'image/png' : 'image/jpeg',
        audit.suggestedBoxes,
        audit.ocrRan
      );
      setFixedResult({
        blob: res.protectedBlob,
        beforeScore: audit.score,
        afterScore: res.newScore,
        exifRemaining: res.verifiedExifRemaining,
        filename: `${base}-safe${res.newScore}.${ext}`,
      });
      setShowShockwave(true);
      setTimeout(() => setShowShockwave(false), 950);
      triggerSuccessHaptic();
      trackEvent('redaction_complete', {
        tool: 'privacy-score',
        count: res.appliedCount,
        hasWatermark: addVerifyWatermark,
      });
      addHistoryEntry({
        tool: 'privacy-score',
        itemCount: 1,
        regionsRedacted: res.appliedCount,
      });
    } finally {
      setIsFixing(false);
    }
  };

  const handleShareScoreCard = async () => {
    if (!imgEl || !fixedResult || !audit) return;
    triggerLightHaptic();
    const cardBlob = await renderViralScoreCard(
      imgEl,
      fixedResult.beforeScore,
      fixedResult.afterScore,
      Math.max(1, audit.issues.length)
    );
    const res = await shareOrDownloadFile(
      cardBlob,
      'safemask-score-card.jpg',
      'SafeMask Privacy Score Card'
    );
    if (res === 'downloaded' || res === 'shared') {
      setSaveToast({ kind: 'ok', text: t('score.savedSuccess') });
    }
    trackEvent('share', { tool: 'privacy-score', format: 'score-card' });
  };

  const getShortChipLabel = (issue: ScoreIssue): string => {
    switch (issue.id) {
      case 'gps':
        return t('score.chip.gps');
      case 'device':
        return t('score.chip.device');
      case 'timestamp':
        return t('score.chip.time');
      case 'exif-other':
        return t('score.chip.device');
      default:
        if (issue.category === 'OCR_ID') {
          const isQr = issue.rawLabel?.includes('QR') || issue.rawLabel?.includes('BARCODE');
          return t(isQr ? 'score.chip.qr' : 'score.chip.id');
        }
        if (issue.category === 'OCR_BANK') return t('score.chip.bank');
        if (issue.category === 'OCR_PHONE') return t('score.chip.phone');
        if (issue.category === 'OCR_EMAIL') return t('score.chip.email');
        if (issue.rawLabel?.includes('FACE')) return t('score.chip.face');
        return issue.rawLabel && issue.rawLabel.length <= 6
          ? issue.rawLabel
          : t('score.chip.other');
    }
  };

  const openPickerOneTap = async (source: 'photos' | 'camera' = 'photos') => {
    const nativeFile = await pickPhotoNativeOneTap(source);
    if (nativeFile instanceof File) {
      await handleImport(nativeFile);
      return;
    }
    if (nativeFile === null) return;
    if (source === 'camera') cameraRef.current?.click();
    else fileRef.current?.click();
  };

  const handleExport = async (share: boolean) => {
    if (!fixedResult) return;
    setSaveToast(null);
    const status = share
      ? await shareOrDownloadFile(
          fixedResult.blob,
          fixedResult.filename,
          'SafeMask Protected Photo'
        )
      : await saveFileToDevice(fixedResult.blob, fixedResult.filename, 'Save Protected Photo');

    if (share) trackEvent('share', { tool: 'privacy-score' });

    if (status === 'downloaded' || status === 'saved' || status === 'shared') {
      triggerSuccessHaptic();
      setSaveToast({
        kind: 'ok',
        text: status === 'saved' ? t('score.savedToPhotos') : t('score.savedSuccess'),
      });
      // On Web/PWA (where `<a download>` may hide in Files), auto-open Preview Sheet.
      // On Native iOS/Android where Media.savePhoto() saved directly in 1 tap, show clean floating toast only!
      if (!share && status !== 'saved') {
        setShowSaveSheet(true);
      }
    } else if (status === 'failed') {
      setSaveToast({ kind: 'warn', text: t('common.saveFailed') });
      setShowSaveSheet(true);
    }
  };

  const projectedPostFixScore = audit
    ? computePostFixScore(audit.suggestedBoxes, boxes, 0, audit.ocrRan)
    : 100;

  const displayScore = animatedScore;
  const ringRadius = 36;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (displayScore / 100) * ringCirc;
  const ringColor =
    targetScore >= 85 ? '#00E599' : targetScore >= 55 ? '#F59E0B' : '#EF4444';

  const statusText =
    targetScore >= 85
      ? t('score.statusSafe')
      : targetScore >= 55
      ? t('score.statusCaution')
      : t('score.statusDanger');

  const scanLabel =
    scanPhase === 'loading-ocr' ? t('score.loadingEngine') : t('score.scanningTitle');

  return (
    <div className="space-y-4 pb-6">
      <input
        ref={fileRef}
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
        ref={cameraRef}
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

      {!imgEl && !isScanning ? (
        <div className="glass-panel rounded-3xl p-7 text-center space-y-5 mt-2 relative overflow-hidden">
          <div className="absolute -top-14 left-1/2 -translate-x-1/2 w-56 h-56 rounded-full bg-luminous/20 blur-3xl pointer-events-none" />
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-luminous/15 border border-luminous-bright/40 text-emeraldbrand-bright text-[11px] font-extrabold">
            <Crown className="w-3.5 h-3.5 text-luminous-bright" />
            <span>{t('score.proBadge')}</span>
          </div>

          <div className="relative w-24 h-24 mx-auto">
            <div className="absolute -inset-2 rounded-full border border-dashed border-luminous-bright/40 orbit-ring pointer-events-none" />
            <div className="w-24 h-24 rounded-full bg-obsidian border-2 border-emeraldbrand/60 flex flex-col items-center justify-center emerald-glow">
              <Gauge className="w-9 h-9 text-emeraldbrand-bright" />
              <span className="text-[11px] font-extrabold text-luminous-bright mt-0.5">
                0–100
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-xl font-extrabold text-white">{t('score.emptyTitle')}</h2>
            <p className="text-xs text-slate-300/85 max-w-xs mx-auto leading-relaxed">
              {t('score.emptyDesc')}
            </p>
          </div>

          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => openPickerOneTap('photos')}
              className="px-5 py-3.5 rounded-2xl btn-primary-2027 font-extrabold text-sm flex items-center gap-2 transition"
            >
              <ImagePlus className="w-4 h-4" />
              {t('score.pickBtn')}
            </button>
            <button
              type="button"
              onClick={() => openPickerOneTap('camera')}
              className="px-4 py-3.5 rounded-2xl titanium-card text-slate-200 font-semibold text-sm flex items-center gap-2"
            >
              <Camera className="w-4 h-4" />
              {t('common.takePhoto')}
            </button>
          </div>
        </div>
      ) : isScanning ? (
        /* 2027 Biometric Radar Laser Scanline Stage */
        <div className="glass-panel rounded-3xl p-5 text-center space-y-4">
          <div className="relative mx-auto max-h-56 overflow-hidden rounded-2xl border border-luminous-bright/40 bg-obsidian">
            {previewSrc && (
              <img
                src={previewSrc}
                alt="Scanning preview"
                className="w-full max-h-56 object-contain opacity-80"
              />
            )}
            <div className="absolute inset-x-0 top-0 radar-scanline pointer-events-none" />
            <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-obsidian/85 border border-luminous-bright/50 text-[10px] font-mono font-extrabold text-emeraldbrand-bright">
              RADAR {scanProgress}%
            </div>
          </div>
          <div className="text-base font-extrabold text-white">{scanLabel}</div>
          <p className="text-xs text-slate-300/80">{t('score.scanningDesc')}</p>
          <div className="w-full max-w-xs mx-auto h-2 bg-graphite rounded-full overflow-hidden">
            <div
              className="h-full shimmer-progress transition-all duration-200"
              style={{ width: `${scanProgress}%` }}
            />
          </div>
        </div>
      ) : (
        audit && imgEl && (
          <>
            {/* SafeMask 2.1 Compact Score Hero Card + Single-Row Risk Chips (100% ABOVE THE FOLD!) */}
            <div className="glass-panel rounded-3xl px-4 py-3.5 relative overflow-hidden space-y-2.5">
              {showShockwave && (
                <div className="absolute left-12 top-12 w-16 h-16 rounded-full border-4 border-emeraldbrand-bright pointer-events-none shockwave-ring" />
              )}
              <div className="flex items-center gap-3.5">
                <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
                  <svg className="w-20 h-20 -rotate-90" viewBox="0 0 88 88">
                    <circle
                      cx="44"
                      cy="44"
                      r={ringRadius}
                      fill="none"
                      stroke="#17233D"
                      strokeWidth="7.5"
                    />
                    <circle
                      cx="44"
                      cy="44"
                      r={ringRadius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="7.5"
                      strokeLinecap="round"
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringOffset}
                      className="transition-all duration-300 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-black text-white leading-none tabular-nums">
                      {displayScore}
                    </span>
                    <span className="text-[9px] font-bold text-slate-400 mt-0.5">/ 100</span>
                  </div>
                </div>

                {/* Score Verdict */}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className="px-2 py-0.5 rounded-full text-[10px] font-black"
                      style={{
                        backgroundColor: `${ringColor}22`,
                        color: ringColor,
                        border: `1px solid ${ringColor}66`,
                      }}
                    >
                      {fixedResult
                        ? fixedResult.afterScore >= 95
                          ? 'A+'
                          : fixedResult.afterScore >= 85
                          ? 'A'
                          : 'B'
                        : audit.grade}
                    </span>
                    <span className="text-xs font-extrabold text-white truncate">{statusText}</span>
                  </div>

                  {fixedResult ? (
                    <div className="text-[11px] font-extrabold text-emeraldbrand-bright">
                      {fixedResult.beforeScore}/100 → {fixedResult.afterScore}/100 •{' '}
                      <span className="text-slate-300 font-medium">
                        {fixedResult.exifRemaining} EXIF
                      </span>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-300/85 leading-snug">
                      {audit.issues.length === 0
                        ? audit.ocrRan
                          ? t('score.noIssues')
                          : t('score.ocrIncomplete')
                        : `${audit.issues.length} ${t('score.issuesFound')}`}
                    </p>
                  )}
                </div>

                {/* Quick Rescan Icon Link */}
                <button
                  type="button"
                  aria-label={t('score.scanAnother')}
                  title={t('score.scanAnother')}
                  onClick={() => openPickerOneTap('photos')}
                  className="p-2 rounded-xl titanium-card text-luminous-bright hover:border-luminous-bright/60 shrink-0 self-start"
                >
                  <ImagePlus className="w-4 h-4" />
                </button>
              </div>

              {/* Full-Width Compact Risk Chip Strip (zero right-edge clipping across all 10 languages!) */}
              {!fixedResult && audit.issues.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-borderdark/60">
                  {audit.issues.slice(0, 4).map((issue) => (
                    <button
                      key={issue.id}
                      type="button"
                      onClick={() => setShowAllRisks((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-obsidian/85 border border-borderdark text-[10.5px] font-bold text-slate-100 whitespace-nowrap"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          issue.severity === 'high'
                            ? 'bg-red-400'
                            : issue.severity === 'medium'
                            ? 'bg-solar-bright'
                            : 'bg-luminous-bright'
                        }`}
                      />
                      <span>{getShortChipLabel(issue)}</span>
                    </button>
                  ))}
                  {audit.issues.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllRisks((v) => !v)}
                      className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-luminous/15 border border-luminous-bright/45 text-[10.5px] font-extrabold text-luminous-bright whitespace-nowrap"
                    >
                      {showAllRisks ? '−' : `+${audit.issues.length - 4}`}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Expandable Full Risk Breakdown (hidden by default so FULL photo fits above the fold!) */}
            {!fixedResult && showAllRisks && audit.issues.length > 0 && (
              <div className="titanium-card rounded-2xl p-3 space-y-1.5">
                <div className="text-[11px] font-bold text-white flex items-center justify-between gap-2 pb-0.5">
                  <span>{t('score.breakdownTitle')} ({audit.issues.length})</span>
                  <button
                    type="button"
                    onClick={() => setShowAllRisks(false)}
                    className="text-[11px] font-semibold text-luminous-bright hover:underline"
                  >
                    ▲
                  </button>
                </div>
                {audit.issues.map((issue) => (
                  <div
                    key={issue.id}
                    className="flex items-start justify-between gap-2 bg-obsidian/70 rounded-xl px-3 py-2 border border-borderdark/80"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                          issue.severity === 'high'
                            ? 'text-red-400'
                            : issue.severity === 'medium'
                            ? 'text-solar-bright'
                            : 'text-luminous-bright'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-white leading-tight">
                          {getLocalizedIssueTitle(issue)}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">{issue.detail}</div>
                      </div>
                    </div>
                    <span className="text-[11px] font-extrabold text-red-400 shrink-0">
                      -{issue.deduction}
                    </span>
                  </div>
                ))}
                {ENABLE_STORE_PAYWALL && !audit.ocrRan && (
                  <button
                    type="button"
                    onClick={onOpenPaywall}
                    className="w-full pt-1 text-[11px] text-emeraldbrand-bright inline-flex items-center justify-center gap-1"
                  >
                    <Crown className="w-3 h-3" />
                    {t('score.unlockOcr')}
                  </button>
                )}
              </div>
            )}

            {/* Honest OCR Incomplete Warning + 1-Tap Retry */}
            {!audit.ocrRan && file && (
              <div className="flex items-center justify-between gap-2 bg-solar/15 border border-solar/45 rounded-2xl px-3.5 py-2.5 text-xs text-solar-bright">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-snug">{t('score.ocrIncomplete')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => runAuditOnLoaded(file, imgEl, true)}
                  className="px-2.5 py-1.5 rounded-xl bg-solar/20 border border-solar-bright/50 text-[11px] font-extrabold shrink-0 inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  {t('score.retryOcr')}
                </button>
              </div>
            )}

            {/* Auto-Shield Quick Style & Fine-Tune Bar */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                {(['blackout', 'blur', 'pixelate'] as RedactionMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleApplyStyleToAll(m)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                      boxMode === m
                        ? 'bg-emeraldbrand/20 border-emeraldbrand text-emeraldbrand-bright'
                        : 'titanium-card text-slate-300'
                    }`}
                  >
                    {t(`image.mode.${m}`)}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {audit.suggestedBoxes.length > 0 && boxes.length < audit.suggestedBoxes.length && (
                  <button
                    type="button"
                    onClick={handleRestoreAutoBoxes}
                    className="px-2.5 py-1.5 rounded-xl titanium-card text-[11px] font-bold text-luminous-bright inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {t('score.restoreBoxes')}
                  </button>
                )}
                {onEditInImageShield && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerLightHaptic();
                      onEditInImageShield(file, imgEl, boxes);
                    }}
                    className="px-2.5 py-1.5 rounded-xl titanium-card text-[11px] font-bold text-emeraldbrand-bright inline-flex items-center gap-1"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    {t('score.editManual')}
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Photo Preview (with 2.5x Loupe & drag/resize/delete) */}
            <RedactionCanvas
              source={imgEl}
              boxes={boxes}
              onChangeBoxes={handleBoxesChange}
              activeMode={boxMode}
              watermark={addVerifyWatermark ? verifyWatermarkConfig : undefined}
              includeSafeMaskTag={!isPro}
              safeMaskTagText="100/100 Clean • SafeMask"
              selectedBoxId={selectedBoxId}
              onSelectBox={setSelectedBoxId}
            />

            <div className="flex items-center justify-between gap-3 text-[11px] text-slate-400 px-1">
              <span className="px-2 py-0.5 rounded-full bg-surface border border-borderdark text-emeraldbrand-bright font-bold whitespace-nowrap shrink-0">
                {boxes.length} {t('score.boxesActive')}
              </span>
              <span className="text-end leading-snug">{t('image.dragHint')}</span>
            </div>

            {saveToast && (
              <div
                className={`flex items-center justify-between gap-2 text-xs rounded-xl px-3.5 py-2.5 border ${
                  saveToast.kind === 'ok'
                    ? 'text-emeraldbrand-bright bg-emeraldbrand/15 border-luminous-bright/35'
                    : 'text-solar-bright bg-solar/15 border-solar/40'
                }`}
              >
                <div className="flex items-center gap-2">
                  {saveToast.kind === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{saveToast.text}</span>
                </div>
                {fixedResult && (
                  <button
                    type="button"
                    onClick={() => setShowSaveSheet(true)}
                    className="underline font-bold shrink-0 text-[11px]"
                  >
                    {t('score.saveFallbackBtn')}
                  </button>
                )}
              </div>
            )}

            {!fixedResult ? (
              <>
                <label className="flex items-center justify-between titanium-card rounded-2xl px-4 py-3 text-xs text-slate-200 cursor-pointer">
                  <span>{t('score.addVerifyWatermark')}</span>
                  <input
                    type="checkbox"
                    checked={addVerifyWatermark}
                    onChange={(e) => setAddVerifyWatermark(e.target.checked)}
                    className="accent-emerald-400 w-4 h-4"
                  />
                </label>

                <StickyActionBar>
                  <button
                    type="button"
                    disabled={isFixing}
                    onClick={handleOneTapFix}
                    className="w-full py-3.5 rounded-2xl btn-primary-2027 font-extrabold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
                  >
                    <Zap className="w-4 h-4" />
                    {isFixing
                      ? t('common.loading')
                      : projectedPostFixScore === 100
                      ? t('score.fixTo100Btn')
                      : `${t('common.protect')} → ${projectedPostFixScore}/100`}
                  </button>
                </StickyActionBar>
              </>
            ) : (
              <>
                <div className="glass-panel rounded-2xl p-3.5 space-y-2.5 border-emeraldbrand/40">
                  <div className="flex items-center justify-between gap-2 text-xs text-emeraldbrand-bright font-bold flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        {t('score.verifiedCleanBanner')} ({fixedResult.exifRemaining} EXIF)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSaveSheet(true)}
                      className="text-[11px] font-bold text-luminous-bright hover:underline shrink-0"
                    >
                      {t('score.saveFallbackBtn')}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleShareScoreCard}
                    className="w-full py-2 rounded-xl bg-obsidian/85 hover:bg-obsidian border border-luminous-bright/50 text-xs font-extrabold text-emeraldbrand-bright transition"
                  >
                    {t('score.shareScoreCard')}
                  </button>
                </div>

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

            <div className="flex items-center gap-2 text-[11px] text-slate-400 justify-center pt-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emeraldbrand-bright" />
              <span>{t('ocr.disclaimer')}</span>
            </div>
          </>
        )
      )}

      {showSaveSheet && fixedResult && (
        <SaveConfirmSheet
          blob={fixedResult.blob}
          filename={fixedResult.filename}
          exifRemaining={fixedResult.exifRemaining}
          onShareScoreCard={handleShareScoreCard}
          onClose={() => setShowSaveSheet(false)}
        />
      )}
    </div>
  );
};

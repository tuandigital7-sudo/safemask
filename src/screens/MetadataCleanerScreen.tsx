import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ImagePlus,
  MapPinOff,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { StickyActionBar } from '../components/StickyActionBar';
import {
  inspectImageMetadata,
  stripAndVerifyMetadata,
  type MetadataCleanResult,
  type MetadataInspection,
} from '../engines/metadataEngine';
import { saveFileToDevice, shareOrDownloadFile } from '../engines/redactionEngine';
import { trackEvent } from '../services/analytics';
import { addHistoryEntry } from '../services/history';
import { triggerSuccessHaptic } from '../services/haptics';

export const MetadataCleanerScreen: React.FC<{
  incomingToken?: number;
  incomingFile?: File;
}> = ({ incomingToken, incomingFile }) => {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement>(null);
  const lastTokenRef = useRef<number | undefined>(undefined);

  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<MetadataInspection | null>(null);
  const [cleanResult, setCleanResult] = useState<MetadataCleanResult | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [shatterActive, setShatterActive] = useState(false);

  const handleImport = async (f?: File | null) => {
    if (!f) return;
    setFile(f);
    setCleanResult(null);
    setShatterActive(false);
    setIsProcessing(true);
    try {
      const info = await inspectImageMetadata(f);
      setInspection(info);
      trackEvent('image_import', { tool: 'metadata-cleaner', count: info.rawCount });
    } finally {
      setIsProcessing(false);
    }
  };

  useEffect(() => {
    if (!incomingFile || incomingToken === undefined) return;
    if (lastTokenRef.current === incomingToken) return;
    lastTokenRef.current = incomingToken;
    handleImport(incomingFile);
  }, [incomingToken, incomingFile]);

  // GPS Pin Shatter Particle Burst Effect on Clean
  useEffect(() => {
    if (!shatterActive || !particleCanvasRef.current) return;
    const canvas = particleCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = (canvas.width = 340);
    const H = (canvas.height = 110);
    const particles = Array.from({ length: 42 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * 60,
      y: H / 2 + (Math.random() - 0.5) * 24,
      vx: (Math.random() - 0.5) * 5.4,
      vy: (Math.random() - 0.65) * 4.2,
      r: 2 + Math.random() * 3,
      life: 1,
      color: Math.random() > 0.35 ? '#00E599' : '#38BDF8',
    }));

    let raf = 0;
    const animate = () => {
      ctx.clearRect(0, 0, W, H);
      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.028;
        if (p.life > 0) {
          alive = true;
          ctx.globalAlpha = p.life;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      if (alive) {
        raf = requestAnimationFrame(animate);
      } else {
        setShatterActive(false);
      }
    };
    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [shatterActive]);

  const handleClean = async () => {
    if (!file) return;
    setIsProcessing(true);
    try {
      const res = await stripAndVerifyMetadata(file);
      setCleanResult(res);
      setShatterActive(true);
      triggerSuccessHaptic();
      trackEvent('export_complete', {
        tool: 'metadata-cleaner',
        count: res.removedFields.length,
        success: res.verifiedClean,
      });
      addHistoryEntry({
        tool: 'metadata-cleaner',
        itemCount: 1,
        regionsRedacted: res.removedFields.length,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExport = async (share: boolean) => {
    if (!cleanResult || !file) return;
    const ext = cleanResult.cleanedBlob.type === 'image/png' ? 'png' : 'jpg';
    const outName = `${file.name.replace(/\.[^.]+$/, '')}-clean.${ext}`;
    if (share) {
      await shareOrDownloadFile(cleanResult.cleanedBlob, outName, 'SafeMask Clean Photo');
      trackEvent('share', { tool: 'metadata-cleaner' });
    } else {
      await saveFileToDevice(cleanResult.cleanedBlob, outName, 'Save Clean Photo');
    }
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
          handleImport(f);
        }}
      />

      {!file ? (
        <div className="glass-panel rounded-3xl p-8 text-center space-y-5 mt-4 relative overflow-hidden">
          <div className="absolute -top-14 left-1/2 -translate-x-1/2 w-52 h-52 rounded-full bg-luminous/15 blur-3xl pointer-events-none" />
          <div className="w-16 h-16 mx-auto rounded-2xl bg-emeraldbrand/15 border border-luminous-bright/40 flex items-center justify-center emerald-glow relative">
            <MapPinOff className="w-8 h-8 text-emeraldbrand-bright" />
          </div>
          <div className="space-y-1.5 relative">
            <h2 className="text-lg font-extrabold text-white">{t('meta.emptyTitle')}</h2>
            <p className="text-xs text-slate-300/85 max-w-xs mx-auto leading-relaxed">
              {t('meta.emptyDesc')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="px-6 py-3 rounded-2xl btn-primary-2027 font-extrabold text-sm inline-flex items-center gap-2 transition relative"
          >
            <ImagePlus className="w-4 h-4" />
            {t('common.importImage')}
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between titanium-card rounded-2xl px-4 py-3">
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">{file.name}</div>
              <div className="text-xs text-slate-400">{(file.size / 1024).toFixed(1)} KB</div>
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="text-xs font-bold text-luminous-bright hover:underline shrink-0 ml-3"
            >
              {t('common.importImage')}
            </button>
          </div>

          {inspection?.hasGps && !cleanResult && (
            <div className="flex items-center gap-2.5 bg-red-500/12 border border-red-500/45 rounded-2xl p-3.5 text-xs text-red-200">
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
              <div>
                <div className="font-bold">{t('meta.gpsWarning')}</div>
                <div className="font-mono text-[11px] opacity-90">{inspection.gpsSummary}</div>
              </div>
            </div>
          )}

          {/* Detected Metadata Table */}
          {inspection && (
            <div className="titanium-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">
                  {t('meta.detected')} ({inspection.rawCount})
                </span>
                {inspection.deviceSummary && (
                  <span className="text-[11px] text-luminous-soft">{inspection.deviceSummary}</span>
                )}
              </div>

              {inspection.fields.length === 0 ? (
                <p className="text-xs text-emeraldbrand-bright font-semibold">
                  {t('meta.noneDetected')}
                </p>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-borderdark/60 text-xs">
                  {inspection.fields.map((f) => (
                    <div key={f.key} className="py-2 flex items-center justify-between gap-3">
                      <span
                        className={`font-mono ${
                          cleanResult
                            ? 'line-through text-slate-500'
                            : f.sensitive
                            ? 'text-solar-bright font-semibold'
                            : 'text-slate-400'
                        }`}
                      >
                        {f.key}
                      </span>
                      <span
                        className={`truncate max-w-[58%] text-right ${
                          cleanResult ? 'text-emeraldbrand-bright font-bold' : 'text-slate-200'
                        }`}
                      >
                        {cleanResult ? 'STRIPPED' : f.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {!cleanResult ? (
            <StickyActionBar>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleClean}
                className="w-full py-3.5 rounded-2xl btn-primary-2027 font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                {isProcessing ? t('common.loading') : t('meta.cleanBtn')}
              </button>
            </StickyActionBar>
          ) : (
            <div className="space-y-3">
              <div
                className={`relative overflow-hidden rounded-2xl p-4 border space-y-1.5 ${
                  cleanResult.verifiedClean
                    ? 'glass-panel border-emeraldbrand/50'
                    : 'bg-solar/10 border-solar/40'
                }`}
              >
                {shatterActive && (
                  <canvas
                    ref={particleCanvasRef}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  />
                )}
                <div className="relative flex items-center gap-2 text-sm font-extrabold text-emeraldbrand-bright">
                  <CheckCircle2 className="w-4 h-4" />
                  {cleanResult.verifiedClean ? t('meta.verifiedClean') : t('meta.remainingWarn')}
                </div>
                <p className="relative text-xs text-slate-200">{t('meta.verifiedDesc')}</p>
                <p className="relative text-[11px] text-slate-400">
                  {t('meta.removedList')}: {cleanResult.removedFields.length} •{' '}
                  {(cleanResult.cleanedSize / 1024).toFixed(1)} KB
                </p>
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
            </div>
          )}
        </>
      )}
    </div>
  );
};

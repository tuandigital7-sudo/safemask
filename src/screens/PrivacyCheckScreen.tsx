import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileSearch,
  ShieldCheck,
} from 'lucide-react';
import type { ToolRoute } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { inspectImageMetadata } from '../engines/metadataEngine';
import { extractPdfTextLocal } from '../engines/pdfEngine';
import { scanSensitiveText } from '../engines/textSanitizerEngine';
import { loadImageFromFile } from '../engines/redactionEngine';
import { detectVisualCodesAndFaces } from '../engines/visionDetectEngine';
import { runLocalOcrScan } from '../engines/ocrEngine';

interface PrivacyCheckScreenProps {
  onNavigate: (route: ToolRoute) => void;
}

interface Finding {
  severity: 'risk' | 'safe';
  label: string;
  targetTool?: ToolRoute;
}

export const PrivacyCheckScreen: React.FC<PrivacyCheckScreenProps> = ({ onNavigate }) => {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);

  const [textInput, setTextInput] = useState('');
  const [findings, setFindings] = useState<Finding[]>([]);
  const [isChecking, setIsChecking] = useState(false);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});

  const handleFileCheck = async (f?: File | null) => {
    if (!f) return;
    setIsChecking(true);
    const next: Finding[] = [];
    try {
      if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
        try {
          const pdfScan = await extractPdfTextLocal(f);
          if (!pdfScan.text.trim()) {
            next.push({
              severity: 'safe',
              label: `${f.name}: ${t('check.pdfNoSelectableText')}`,
            });
          } else {
            const ents = scanSensitiveText(pdfScan.text);
            if (ents.length > 0) {
              const types = Array.from(new Set(ents.map((e) => e.type))).join(', ');
              next.push({
                severity: 'risk',
                label: `${f.name}: ${ents.length} ${t('check.sensitiveItemsFound')} (${types})`,
                targetTool: 'pdf-shield',
              });
            } else {
              next.push({
                severity: 'risk',
                label: `${f.name}: ${t('check.pdfSelectableWarn')}`,
                targetTool: 'pdf-shield',
              });
            }
          }
        } catch {
          next.push({
            severity: 'risk',
            label: `${f.name}: ${t('check.pdfSelectableWarn')}`,
            targetTool: 'pdf-shield',
          });
        }
      } else if (f.type.startsWith('image/')) {
        const meta = await inspectImageMetadata(f);
        if (meta.hasGps) {
          next.push({
            severity: 'risk',
            label: `${t('check.gpsEmbedded')} (${meta.gpsSummary})`,
            targetTool: 'metadata-cleaner',
          });
        }
        if (meta.rawCount > 0) {
          next.push({
            severity: 'risk',
            label: `${meta.rawCount} ${t('check.exifFieldsFound')}`,
            targetTool: 'metadata-cleaner',
          });
        } else {
          next.push({
            severity: 'safe',
            label: t('check.exifZeroSafe'),
          });
        }

        // Run real-time Vision (QR/Barcode/Face) + Local OCR verification on the image!
        try {
          const img = await loadImageFromFile(f);
          const [visionBoxes, ocrRes] = await Promise.all([
            detectVisualCodesAndFaces(img).catch(() => []),
            runLocalOcrScan(f, img.naturalWidth, img.naturalHeight).catch(() => ({
              boxes: [],
              totalWordsScanned: 0,
            })),
          ]);

          if (visionBoxes.length > 0) {
            const codeLabels = Array.from(new Set(visionBoxes.map((b) => b.label || 'CODE'))).join(', ');
            next.push({
              severity: 'risk',
              label: `${visionBoxes.length} ${t('check.codesFound')} (${codeLabels})`,
              targetTool: 'privacy-score',
            });
          } else {
            next.push({
              severity: 'safe',
              label: t('check.visionSafe'),
            });
          }

          if (ocrRes.boxes.length > 0) {
            const ocrLabels = Array.from(new Set(ocrRes.boxes.map((b) => b.label || 'PII'))).join(', ');
            next.push({
              severity: 'risk',
              label: `${ocrRes.boxes.length} ${t('check.sensitiveItemsFound')} (${ocrLabels})`,
              targetTool: 'privacy-score',
            });
          } else {
            next.push({
              severity: 'safe',
              label: t('check.ocrSafe'),
            });
          }
        } catch {
          next.push({
            severity: 'risk',
            label: t('check.visualAuditHint'),
            targetTool: 'privacy-score',
          });
        }
      }
      setFindings(next);
    } finally {
      setIsChecking(false);
    }
  };

  const handleTextCheck = () => {
    if (!textInput.trim()) return;
    const ents = scanSensitiveText(textInput);
    if (ents.length === 0) {
      setFindings([{ severity: 'safe', label: t('check.textCleanSafe') }]);
    } else {
      const types = Array.from(new Set(ents.map((e) => e.type))).join(', ');
      setFindings([
        {
          severity: 'risk',
          label: `${ents.length} ${t('check.sensitiveItemsFound')}: ${types}`,
          targetTool: 'text-sanitizer',
        },
      ]);
    }
  };

  const checklistKeys = [
    'check.item1',
    'check.item2',
    'check.item3',
    'check.item4',
    'check.item5',
  ];

  const hasRisks = findings.some((f) => f.severity === 'risk');
  const checkedCount = Object.values(checkedItems).filter(Boolean).length;
  const readyPct = Math.round((checkedCount / checklistKeys.length) * 100);
  const gateCirc = 2 * Math.PI * 22;
  const gateOffset = gateCirc - (readyPct / 100) * gateCirc;

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-400">{t('check.subtitle')}</p>

      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          handleFileCheck(f);
        }}
      />

      {/* Quick File & Text Scanner */}
      <div className="bg-surface border border-borderdark rounded-2xl p-4 space-y-3">
        <button
          type="button"
          disabled={isChecking}
          onClick={() => fileRef.current?.click()}
          className="w-full py-3 rounded-xl bg-graphite border border-dashed border-emeraldbrand/50 hover:border-emeraldbrand text-sm font-semibold text-emeraldbrand-bright flex items-center justify-center gap-2 transition disabled:opacity-50"
        >
          <FileSearch className="w-4 h-4" />
          {isChecking ? t('common.loading') : t('check.dropFile')}
        </button>

        <div className="text-[11px] text-center text-slate-500">{t('check.orText')}</div>

        <textarea
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          rows={3}
          placeholder={t('text.placeholder')}
          className="w-full rounded-xl bg-graphite border border-borderdark p-3 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emeraldbrand"
        />
        <button
          type="button"
          disabled={!textInput.trim()}
          onClick={handleTextCheck}
          className="w-full py-2.5 rounded-xl bg-emeraldbrand text-obsidian font-bold text-xs disabled:opacity-40"
        >
          {t('check.runCheck')}
        </button>
      </div>

      {/* Findings */}
      {findings.length > 0 && (
        <div
          className={`rounded-2xl p-4 border space-y-2.5 ${
            hasRisks
              ? 'bg-amber-500/10 border-amber-500/40'
              : 'bg-emeraldbrand/10 border-emeraldbrand/40'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            {hasRisks ? (
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-emeraldbrand-bright" />
            )}
            <span>{hasRisks ? t('check.scoreRisk') : t('check.scoreSafe')}</span>
          </div>
          <div className="space-y-2">
            {findings.map((f, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-2 bg-obsidian/60 rounded-xl px-3 py-2 text-xs"
              >
                <span className={f.severity === 'risk' ? 'text-amber-200' : 'text-emeraldbrand-soft'}>
                  {f.label}
                </span>
                {f.targetTool && (
                  <button
                    type="button"
                    onClick={() => onNavigate(f.targetTool!)}
                    className="inline-flex items-center gap-1 text-emeraldbrand-bright font-bold shrink-0"
                  >
                    {t('check.fixWith')}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Pre-Share Checklist with 2027 Ready Gate Ring */}
      <div className="titanium-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-extrabold text-white">{t('check.checklistTitle')}</h3>
            <p className="text-[11px] text-slate-400">{readyPct}% Ready</p>
          </div>
          <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
            <svg className="w-12 h-12 -rotate-90" viewBox="0 0 56 56">
              <circle cx="28" cy="28" r="22" fill="none" stroke="#17233D" strokeWidth="5" />
              <circle
                cx="28"
                cy="28"
                r="22"
                fill="none"
                stroke="#00E599"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={gateCirc}
                strokeDashoffset={gateOffset}
                className="transition-all duration-300"
              />
            </svg>
            <span className="absolute text-[10px] font-black text-emeraldbrand-bright">
              {readyPct}%
            </span>
          </div>
        </div>
        {checklistKeys.map((key, idx) => {
          const checked = !!checkedItems[idx];
          return (
            <button
              key={key}
              type="button"
              onClick={() => setCheckedItems((p) => ({ ...p, [idx]: !p[idx] }))}
              className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-left text-xs transition ${
                checked
                  ? 'bg-emeraldbrand/15 border-emeraldbrand/50 text-emeraldbrand-soft'
                  : 'bg-graphite border-borderdark text-slate-300'
              }`}
            >
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  checked ? 'text-emeraldbrand-bright' : 'text-slate-600'
                }`}
              />
              <span>{t(key)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

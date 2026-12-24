import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Share2, Smartphone, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { downloadBlob, shareOrDownloadFile } from '../engines/redactionEngine';
import { triggerLightHaptic } from '../services/haptics';

interface SaveConfirmSheetProps {
  blob: Blob | null;
  filename: string;
  title?: string;
  exifRemaining?: number;
  onShareScoreCard?: () => void;
  onClose: () => void;
}

/**
 * SafeMask 2.1 Verified Save Confirmation Sheet.
 * Displays a crisp preview of the permanently flattened protected image with a
 * verified `0 EXIF` badge so users on ANY mobile browser or WebView can always
 * long-press to Save to Photos, download again, share safely, or export the 9:16 viral card.
 */
export const SaveConfirmSheet: React.FC<SaveConfirmSheetProps> = ({
  blob,
  filename,
  title = 'SafeMask Protected Photo',
  exifRemaining,
  onShareScoreCard,
  onClose,
}) => {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(blob);
    setUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [blob]);

  if (!blob || !url) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg glass-panel rounded-t-3xl sm:rounded-3xl p-4 safe-bottom space-y-3 border-t border-luminous-bright/30"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Grab Handle */}
        <div className="w-10 h-1 rounded-full bg-slate-600/80 mx-auto -mt-1" />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-emeraldbrand-bright shrink-0" />
            <span className="text-sm font-extrabold text-white truncate">
              {t('score.savedSuccess')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {typeof exifRemaining === 'number' && (
              <span
                dir="ltr"
                className="px-2 py-0.5 rounded-full bg-luminous/15 border border-luminous-bright/45 text-[10px] font-black text-luminous-bright"
              >
                {exifRemaining} EXIF
              </span>
            )}
            <button
              type="button"
              aria-label={t('common.done')}
              onClick={onClose}
              className="p-1.5 rounded-full bg-surface text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="rounded-2xl overflow-hidden border border-luminous-bright/30 bg-obsidian flex items-center justify-center max-h-[46vh]">
          <img
            src={url}
            alt={filename}
            className="max-h-[46vh] w-auto object-contain select-auto"
          />
        </div>

        <p className="text-[11px] text-center text-slate-300/85 leading-snug">
          {t('common.longPressHint')}
        </p>

        {/* 3-Button Viral Action Bar (when 9:16 card callback provided) or clean 2-Button bar */}
        <div
          className={`grid gap-2 pt-0.5 ${
            onShareScoreCard ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              triggerLightHaptic();
              downloadBlob(blob, filename);
            }}
            className="py-2.5 px-2 rounded-2xl titanium-card text-white font-bold text-[11px] flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t('common.save')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerLightHaptic();
              shareOrDownloadFile(blob, filename, title);
            }}
            className={`py-2.5 px-2 rounded-2xl font-extrabold text-[11px] flex items-center justify-center gap-1.5 ${
              onShareScoreCard ? 'titanium-card text-white' : 'btn-primary-2027'
            }`}
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t('common.share')}</span>
          </button>
          {onShareScoreCard && (
            <button
              type="button"
              onClick={() => {
                triggerLightHaptic();
                onShareScoreCard();
              }}
              className="py-2.5 px-2 rounded-2xl btn-primary-2027 font-extrabold text-[11px] flex items-center justify-center gap-1.5"
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('score.cardShort')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

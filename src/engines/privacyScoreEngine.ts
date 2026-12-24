import type { RedactionBox, WatermarkConfig } from '../types';
import { inspectImageMetadata, type MetadataInspection } from './metadataEngine';
import { runLocalOcrScan } from './ocrEngine';
import { dedupeRedactionBoxes, detectVisualCodesAndFaces } from './visionDetectEngine';
import { loadImageFromFile, renderProtectedImage } from './redactionEngine';

export type ScoreGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
export type RiskLevel = 'safe' | 'caution' | 'danger';

export interface ScoreIssue {
  id: string;
  category: 'GPS' | 'DEVICE_EXIF' | 'TIMESTAMP' | 'OCR_ID' | 'OCR_PHONE' | 'OCR_EMAIL' | 'OCR_BANK' | 'OCR_OTHER';
  titleEn: string;
  titleVi: string;
  count?: number;
  rawLabel?: string;
  detail: string;
  deduction: number;
  severity: 'high' | 'medium' | 'low';
}

export interface PhotoPrivacyAudit {
  score: number;
  grade: ScoreGrade;
  riskLevel: RiskLevel;
  issues: ScoreIssue[];
  metadata: MetadataInspection;
  suggestedBoxes: RedactionBox[];
  ocrRan: boolean;
  ocrError?: 'timeout' | 'failed' | null;
  totalWordsScanned: number;
}

export function computeScoreFromFindings(
  metadata: MetadataInspection,
  ocrBoxes: RedactionBox[]
): { score: number; grade: ScoreGrade; riskLevel: RiskLevel; issues: ScoreIssue[] } {
  let score = 100;
  const issues: ScoreIssue[] = [];

  // 1. Metadata & GPS Risks
  if (metadata.hasGps) {
    score -= 35;
    issues.push({
      id: 'gps',
      category: 'GPS',
      titleEn: 'Exact GPS Location Exposed',
      titleVi: 'Lộ tọa độ vị trí GPS chính xác',
      detail: metadata.gpsSummary || 'GPS coordinates embedded',
      deduction: 35,
      severity: 'high',
    });
  }

  if (metadata.deviceSummary) {
    score -= 10;
    issues.push({
      id: 'device',
      category: 'DEVICE_EXIF',
      titleEn: 'Camera / Device Model Exposed',
      titleVi: 'Lộ tên thiết bị / dòng máy chụp',
      detail: metadata.deviceSummary,
      deduction: 10,
      severity: 'medium',
    });
  }

  const dateField = metadata.fields.find(
    (f) => f.key === 'DateTimeOriginal' || f.key === 'CreateDate'
  );
  if (dateField) {
    score -= 8;
    issues.push({
      id: 'timestamp',
      category: 'TIMESTAMP',
      titleEn: 'Original Capture Timestamp',
      titleVi: 'Lộ ngày giờ chụp gốc trong EXIF',
      detail: dateField.value,
      deduction: 8,
      severity: 'low',
    });
  }

  if (metadata.rawCount > 0 && !metadata.hasGps && !metadata.deviceSummary && !dateField) {
    score -= 7;
    issues.push({
      id: 'exif-other',
      category: 'DEVICE_EXIF',
      titleEn: 'Hidden EXIF Metadata Tags',
      titleVi: 'Chứa thẻ dữ liệu ẩn EXIF',
      detail: `${metadata.rawCount} metadata tags`,
      deduction: 7,
      severity: 'low',
    });
  }

  // 2. OCR Visual Sensitive Data Risks
  const seenLabels = new Map<string, number>();
  for (const box of ocrBoxes) {
    const lbl = box.label || 'SENSITIVE';
    seenLabels.set(lbl, (seenLabels.get(lbl) || 0) + 1);
  }

  for (const [lbl, count] of seenLabels.entries()) {
    if (lbl.includes('ID') || lbl.includes('PASSPORT') || lbl.includes('SSN')) {
      const ded = 28;
      score -= ded;
      issues.push({
        id: `ocr-${lbl}`,
        category: 'OCR_ID',
        titleEn: `National ID / Passport Detected (${count})`,
        titleVi: `Phát hiện số CCCD / Hộ chiếu (${count})`,
        count,
        rawLabel: lbl,
        detail: `${count} region(s) detected via local OCR`,
        deduction: ded,
        severity: 'high',
      });
    } else if (lbl.includes('QR') || lbl.includes('BARCODE')) {
      const ded = 26;
      score -= ded;
      issues.push({
        id: `ocr-${lbl}`,
        category: 'OCR_ID',
        titleEn: `${lbl === 'QR CODE' ? 'QR Code' : 'Barcode'} Exposed (${count})`,
        titleVi: `Lộ ${lbl === 'QR CODE' ? 'mã QR' : 'mã vạch'} trong ảnh (${count})`,
        count,
        rawLabel: lbl,
        detail: `${count} scannable code(s) detected locally`,
        deduction: ded,
        severity: 'high',
      });
    } else if (lbl.includes('FACE')) {
      const ded = 15;
      score -= ded;
      issues.push({
        id: `ocr-${lbl}`,
        category: 'OCR_OTHER',
        titleEn: `Face Visible (${count})`,
        titleVi: `Khuôn mặt hiển thị trong ảnh (${count})`,
        count,
        rawLabel: lbl,
        detail: `${count} face region(s) detected locally`,
        deduction: ded,
        severity: 'medium',
      });
    } else if (lbl.includes('CARD') || lbl.includes('ACCT')) {
      const ded = 25;
      score -= ded;
      issues.push({
        id: `ocr-${lbl}`,
        category: 'OCR_BANK',
        titleEn: `Bank Account / Card Number (${count})`,
        titleVi: `Phát hiện số tài khoản / thẻ (${count})`,
        count,
        rawLabel: lbl,
        detail: `${count} region(s) detected via local OCR`,
        deduction: ded,
        severity: 'high',
      });
    } else if (lbl.includes('PHONE')) {
      const ded = 18;
      score -= ded;
      issues.push({
        id: `ocr-${lbl}`,
        category: 'OCR_PHONE',
        titleEn: `Phone Number Visible (${count})`,
        titleVi: `Lộ số điện thoại trong ảnh (${count})`,
        count,
        rawLabel: lbl,
        detail: `${count} region(s) detected via local OCR`,
        deduction: ded,
        severity: 'high',
      });
    } else if (lbl.includes('EMAIL')) {
      const ded = 14;
      score -= ded;
      issues.push({
        id: `ocr-${lbl}`,
        category: 'OCR_EMAIL',
        titleEn: `Email Address Visible (${count})`,
        titleVi: `Lộ địa chỉ Email trong ảnh (${count})`,
        count,
        rawLabel: lbl,
        detail: `${count} region(s) detected via local OCR`,
        deduction: ded,
        severity: 'medium',
      });
    } else {
      const ded = 10;
      score -= ded;
      issues.push({
        id: `ocr-${lbl}`,
        category: 'OCR_OTHER',
        titleEn: `Sensitive Detail (${lbl})`,
        titleVi: `Thông tin nhạy cảm (${lbl})`,
        count,
        rawLabel: lbl,
        detail: `${count} region(s) detected`,
        deduction: ded,
        severity: 'medium',
      });
    }
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade: ScoreGrade =
    finalScore >= 95
      ? 'A+'
      : finalScore >= 85
      ? 'A'
      : finalScore >= 70
      ? 'B'
      : finalScore >= 50
      ? 'C'
      : finalScore >= 30
      ? 'D'
      : 'F';

  const riskLevel: RiskLevel =
    finalScore >= 85 ? 'safe' : finalScore >= 55 ? 'caution' : 'danger';

  return { score: finalScore, grade, riskLevel, issues };
}

/**
 * Runs a full local multi-layer privacy audit on a photo:
 * 1) EXIF/GPS inspection via `exifr`
 * 2) Optional deep local OCR scan via `tesseract.js`
 */
export async function auditPhotoPrivacy(
  file: File,
  imgEl: HTMLImageElement,
  runDeepOcr: boolean,
  onProgress?: (pct: number) => void,
  onPhase?: (phase: 'exif' | 'vision' | 'loading-ocr' | 'scanning-ocr') => void
): Promise<PhotoPrivacyAudit> {
  onPhase?.('exif');
  onProgress?.(12);
  const metadata = await inspectImageMetadata(file);
  onProgress?.(30);

  // Fast local QR/Barcode/Face vision detection (with L-shape right-triangle QR filter)
  onPhase?.('vision');
  const visionBoxes = await detectVisualCodesAndFaces(imgEl);
  onProgress?.(42);

  let ocrBoxes: RedactionBox[] = [];
  let totalWordsScanned = 0;
  let ocrRan = false;
  let ocrError: 'timeout' | 'failed' | null = null;

  if (runDeepOcr) {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const ocrPromise = runLocalOcrScan(
        imgEl,
        imgEl.naturalWidth,
        imgEl.naturalHeight,
        (pct) => onProgress?.(45 + Math.round(pct * 0.52)),
        (phase, pct) => {
          onPhase?.(phase === 'loading' ? 'loading-ocr' : 'scanning-ocr');
          if (phase === 'loading') {
            onProgress?.(42 + Math.round(pct * 0.12));
          } else {
            onProgress?.(54 + Math.round(pct * 0.43));
          }
        },
        visionBoxes
      );
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('OCR_TIMEOUT')), 35000);
      });
      const ocr = await Promise.race([ocrPromise, timeoutPromise]);
      ocrBoxes = ocr.boxes;
      totalWordsScanned = ocr.totalWordsScanned;
      ocrRan = true;
    } catch (err) {
      ocrRan = false;
      ocrError =
        err instanceof Error && err.message === 'OCR_TIMEOUT' ? 'timeout' : 'failed';
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  const suggestedBoxes = dedupeRedactionBoxes([...visionBoxes, ...ocrBoxes]);
  onProgress?.(100);
  const { score, grade, riskLevel, issues } = computeScoreFromFindings(metadata, suggestedBoxes);

  return {
    score,
    grade,
    riskLevel,
    issues,
    metadata,
    suggestedBoxes,
    ocrRan,
    ocrError,
    totalWordsScanned,
  };
}

/**
 * Computes an honest post-fix score based on remaining unredacted detected regions,
 * verified EXIF count after re-encoding, and whether OCR completed.
 */
export function computePostFixScore(
  originalSuggestedBoxes: RedactionBox[],
  appliedBoxes: RedactionBox[],
  verifiedExifRemaining: number,
  ocrRan: boolean
): number {
  const activeBoxes = appliedBoxes.filter((b) => b.selected !== false);
  const coveredIds = new Set(activeBoxes.map((b) => b.id));
  const missingOriginal = originalSuggestedBoxes.filter(
    (orig) => !coveredIds.has(orig.id) && !activeBoxes.some((a) => {
      const ix0 = Math.max(orig.x, a.x);
      const iy0 = Math.max(orig.y, a.y);
      const ix1 = Math.min(orig.x + orig.width, a.x + a.width);
      const iy1 = Math.min(orig.y + orig.height, a.y + a.height);
      if (ix1 <= ix0 || iy1 <= iy0) return false;
      return ((ix1 - ix0) * (iy1 - iy0)) / Math.max(0.0001, orig.width * orig.height) >= 0.65;
    })
  );

  let score = 100;
  if (verifiedExifRemaining > 0) score -= 8;
  for (const miss of missingOriginal) {
    const lbl = miss.label || '';
    if (lbl.includes('ID') || lbl.includes('PASSPORT') || lbl.includes('SSN') || lbl.includes('QR') || lbl.includes('BARCODE')) {
      score -= 22;
    } else if (lbl.includes('CARD') || lbl.includes('ACCT')) {
      score -= 20;
    } else if (lbl.includes('PHONE')) {
      score -= 15;
    } else {
      score -= 10;
    }
  }
  if (!ocrRan) {
    score = Math.min(score, 85);
  }
  return Math.max(0, Math.min(100, score));
}

/**
 * 1-Tap Auto-Shield: permanently burns all selected redactions,
 * strips all EXIF/GPS metadata, optionally adds verification watermark,
 * and re-verifies the output blob with exifr.
 */
export async function applyOneTapShieldFix(
  imgEl: HTMLImageElement,
  boxesToApply: RedactionBox[],
  watermark?: WatermarkConfig,
  includeSafeMaskTag = false,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  originalSuggestedBoxes: RedactionBox[] = [],
  ocrRan = true
): Promise<{
  protectedBlob: Blob;
  verifiedExifRemaining: number;
  newScore: number;
  appliedCount: number;
}> {
  const activeBoxes = boxesToApply.filter((b) => b.selected !== false);
  const protectedBlob = await renderProtectedImage(
    imgEl,
    {
      boxes: activeBoxes,
      watermark,
      includeSafeMaskTag,
      safeMaskTagText: '100/100 Clean • SafeMask',
    },
    mimeType
  );

  const recheck = await inspectImageMetadata(protectedBlob);
  const newScore = computePostFixScore(
    originalSuggestedBoxes,
    activeBoxes,
    recheck.rawCount,
    ocrRan
  );

  return {
    protectedBlob,
    verifiedExifRemaining: recheck.rawCount,
    newScore,
    appliedCount: activeBoxes.length,
  };
}

export { loadImageFromFile };

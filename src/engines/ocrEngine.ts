import { createWorker, type Word } from 'tesseract.js';
import type { RedactionBox } from '../types';
import { loadImageFromFile } from './redactionEngine';

export interface OcrScanResult {
  boxes: RedactionBox[];
  totalWordsScanned: number;
}

export interface OcrWordLike {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

const SENSITIVE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'EMAIL', regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/i },
  {
    label: 'SECRET',
    regex: /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{16,})\b/,
  },
  {
    label: 'SSN / ID',
    regex: /(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)|(?<!\d)\d{6}-[1-4]\d{6}(?!\d)|(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)|(?<!\d)784-\d{4}-\d{7}-\d(?!\d)|\b[A-Z][12]\d{8}\b|\b\d{8}[A-Z]\b|\b[XYZ]\d{7}[A-Z]\b/,
  },
  {
    label: 'CARD / ACCT',
    regex: /(?<!\d)\d{4}[\s-]\d{4}[\s-]\d{4}(?:[\s-]\d{4})?(?!\d)|(?<!\d)\d{13,19}(?!\d)|\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/,
  },
  { label: 'ID / CCCD', regex: /(?<!\d)0\d{11}(?!\d)/ },
  {
    label: 'PHONE',
    regex: /(?<!\d)(?:\+1[\s.-]?)?(?:\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\d{3}[\s.-]\d{3}[\s.-]?\d{4})(?!\d)|(?<!\d)(?:\+84|84|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?!\d)|(?<!\d)0[789]0-\d{4}-\d{4}(?!\d)|(?<!\d)010-\d{4}-\d{4}(?!\d)|(?<!\d)09\d{2}-\d{3}-\d{3}(?!\d)/,
  },
  { label: 'PLATE', regex: /\b\d{2}[A-Z]{1,2}\d?[-.\s]\d{3}[.\s]?\d{2}\b/ },
  { label: 'ID / CCCD', regex: /(?<!\d)\d{9,12}(?!\d)/ },
  { label: 'DOB', regex: /(?<!\d)\d{1,2}[\/.-]\d{1,2}[\/.-](?:19|20)\d{2}(?!\d)/ },
  { label: 'PASSPORT', regex: /\b[A-Z]\d{7,8}\b/ },
];

export function detectSensitiveLabel(text: string): string | null {
  const cleaned = text.trim();
  if (cleaned.length < 6) return null;
  for (const p of SENSITIVE_PATTERNS) {
    if (p.regex.test(cleaned)) return p.label;
  }
  return null;
}

function makeNormalizedBox(
  id: string,
  bbox: { x0: number; y0: number; x1: number; y1: number },
  imgWidth: number,
  imgHeight: number,
  label: string
): RedactionBox | null {
  if (imgWidth <= 0 || imgHeight <= 0) return null;
  const rawW = bbox.x1 - bbox.x0;
  const rawH = bbox.y1 - bbox.y0;
  if (rawW <= 1 || rawH <= 1) return null;

  const padX = Math.max(4, rawW * 0.06);
  const padY = Math.max(4, rawH * 0.16);
  const x = Math.max(0, (bbox.x0 - padX) / imgWidth);
  const y = Math.max(0, (bbox.y0 - padY) / imgHeight);
  const width = Math.min(1 - x, (rawW + padX * 2) / imgWidth);
  const height = Math.min(1 - y, (rawH + padY * 2) / imgHeight);

  if (width <= 0.01 || height <= 0.008) return null;
  return {
    id,
    x,
    y,
    width,
    height,
    mode: 'blackout',
    label,
    source: 'ocr',
    selected: true,
  };
}

function boxesOverlapSignificantly(a: RedactionBox, b: RedactionBox): boolean {
  const ix0 = Math.max(a.x, b.x);
  const iy0 = Math.max(a.y, b.y);
  const ix1 = Math.min(a.x + a.width, b.x + b.width);
  const iy1 = Math.min(a.y + a.height, b.y + b.height);
  if (ix1 <= ix0 || iy1 <= iy0) return false;
  const inter = (ix1 - ix0) * (iy1 - iy0);
  const minArea = Math.min(a.width * a.height, b.width * b.height);
  return minArea > 0 && inter / minArea > 0.55;
}

/**
 * Extracts normalized sensitive redaction boxes from OCR words, supporting BOTH
 * single-token items (emails, continuous IDs) and multi-word spaced sequences
 * on the same visual line (e.g. "(415) 555-0198", "0984 683 999", "4532 1234 5678 9012").
 */
export function extractSensitiveBoxesFromWords(
  words: OcrWordLike[],
  imgWidth: number,
  imgHeight: number
): RedactionBox[] {
  const validWords = words.filter(
    (w) => w && typeof w.text === 'string' && w.text.trim().length > 0 && w.bbox
  );
  if (validWords.length === 0) return [];

  // Group words into horizontal reading lines using vertical overlap
  const sorted = [...validWords].sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
  const lines: OcrWordLike[][] = [];

  for (const w of sorted) {
    const midY = (w.bbox.y0 + w.bbox.y1) / 2;
    const h = Math.max(4, w.bbox.y1 - w.bbox.y0);
    const targetLine = lines.find((line) => {
      const ref = line[line.length - 1];
      const refMidY = (ref.bbox.y0 + ref.bbox.y1) / 2;
      const refH = Math.max(4, ref.bbox.y1 - ref.bbox.y0);
      return Math.abs(midY - refMidY) <= Math.max(h, refH) * 0.65;
    });
    if (targetLine) {
      targetLine.push(w);
    } else {
      lines.push([w]);
    }
  }

  for (const line of lines) {
    line.sort((a, b) => a.bbox.x0 - b.bbox.x0);
  }

  const boxes: RedactionBox[] = [];
  let seq = 0;

  const tryPushBox = (candidate: RedactionBox | null) => {
    if (!candidate) return false;
    if (boxes.some((existing) => boxesOverlapSignificantly(existing, candidate))) {
      return false;
    }
    boxes.push(candidate);
    return true;
  };

  // Pass 1: Multi-word sliding windows (4 -> 2 words) on the same line to capture spaced phones/cards
  for (const line of lines) {
    const consumedIndices = new Set<number>();
    for (let winSize = Math.min(4, line.length); winSize >= 2; winSize--) {
      for (let start = 0; start <= line.length - winSize; start++) {
        let alreadyUsed = false;
        for (let k = start; k < start + winSize; k++) {
          if (consumedIndices.has(k)) {
            alreadyUsed = true;
            break;
          }
        }
        if (alreadyUsed) continue;

        const slice = line.slice(start, start + winSize);
        // Ensure words are horizontally adjacent (not across two distant columns)
        let adjacent = true;
        for (let k = 1; k < slice.length; k++) {
          const prev = slice[k - 1].bbox;
          const curr = slice[k].bbox;
          const avgH = (prev.y1 - prev.y0 + (curr.y1 - curr.y0)) / 2;
          if (curr.x0 - prev.x1 > avgH * 3.2) {
            adjacent = false;
            break;
          }
        }
        if (!adjacent) continue;

        const joined = slice.map((s) => s.text.trim()).join(' ');
        // Only accept multi-word window if the WHOLE window is a sensitive pattern
        // (prevents swallowing non-sensitive prefix words like "Phone: 0987654321")
        const trimmedJoined = joined.replace(/^[,.;:[\]]+|[,.;:[\]]+$/g, '');
        const singleAlreadyMatches = slice.some((s) => detectSensitiveLabel(s.text) !== null);
        if (singleAlreadyMatches) continue;

        const fullMatchPattern = SENSITIVE_PATTERNS.find((p) => {
          const m = trimmedJoined.match(p.regex);
          return m && m[0].length >= trimmedJoined.length * 0.8;
        });

        if (fullMatchPattern) {
          const mergedBbox = {
            x0: Math.min(...slice.map((s) => s.bbox.x0)),
            y0: Math.min(...slice.map((s) => s.bbox.y0)),
            x1: Math.max(...slice.map((s) => s.bbox.x1)),
            y1: Math.max(...slice.map((s) => s.bbox.y1)),
          };
          const box = makeNormalizedBox(
            `ocr-${Date.now()}-${seq++}`,
            mergedBbox,
            imgWidth,
            imgHeight,
            fullMatchPattern.label
          );
          if (tryPushBox(box)) {
            for (let k = start; k < start + winSize; k++) consumedIndices.add(k);
          }
        }
      }
    }

    // Pass 2: Individual words on the line
    for (let idx = 0; idx < line.length; idx++) {
      if (consumedIndices.has(idx)) continue;
      const w = line[idx];
      const label = detectSensitiveLabel(w.text);
      if (label) {
        const box = makeNormalizedBox(
          `ocr-${Date.now()}-${seq++}`,
          w.bbox,
          imgWidth,
          imgHeight,
          label
        );
        tryPushBox(box);
      }
    }
  }

  return boxes;
}

/**
 * Downscales ultra-high-res photos to <= 1800px on an offscreen canvas before OCR
 * to cut RAM consumption and speed up WASM recognition by 3–5x while keeping crisp text.
 */
async function prepareOcrCanvas(
  imageFile: File | Blob,
  fallbackW: number,
  fallbackH: number
): Promise<{ source: HTMLCanvasElement | File | Blob; width: number; height: number; cleanup: () => void }> {
  try {
    const img = await loadImageFromFile(imageFile);
    const srcW = img.naturalWidth || fallbackW;
    const srcH = img.naturalHeight || fallbackH;
    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { source: imageFile, width: srcW, height: srcH, cleanup: () => {} };
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    // Dark-mode screenshot auto-inversion & contrast boost for Tesseract WASM accuracy
    try {
      const imgData = ctx.getImageData(0, 0, w, h);
      const px = imgData.data;
      let lumaSum = 0;
      const stride = Math.max(4, Math.floor(px.length / (4 * 4000)) * 4);
      let samples = 0;
      for (let i = 0; i < px.length; i += stride) {
        lumaSum += (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
        samples++;
      }
      const meanLuma = samples > 0 ? lumaSum / samples : 180;
      if (meanLuma < 98) {
        for (let i = 0; i < px.length; i += 4) {
          const luma = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
          const inv = 255 - luma;
          const boosted = Math.max(0, Math.min(255, Math.round((inv - 128) * 1.35 + 128)));
          px[i] = boosted;
          px[i + 1] = boosted;
          px[i + 2] = boosted;
        }
        ctx.putImageData(imgData, 0, 0);
      }
    } catch {
      // keep raw canvas if pixel read is unavailable
    }

    return {
      source: canvas,
      width: w,
      height: h,
      cleanup: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  } catch {
    return { source: imageFile, width: fallbackW, height: fallbackH, cleanup: () => {} };
  }
}

let warmWorkerPromise: ReturnType<typeof createWorker> | null = null;
let progressCallbackRef: ((pct: number) => void) | null = null;

async function getReusableOcrWorker() {
  if (!warmWorkerPromise) {
    warmWorkerPromise = createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          progressCallbackRef?.(Math.round(m.progress * 100));
        }
      },
    }).catch((err) => {
      warmWorkerPromise = null;
      throw err;
    });
  }
  return warmWorkerPromise;
}

export async function releaseOcrWorker(): Promise<void> {
  if (!warmWorkerPromise) return;
  try {
    const w = await warmWorkerPromise;
    await w.terminate();
  } catch {
    // ignore
  } finally {
    warmWorkerPromise = null;
  }
}

/**
 * Runs local on-device OCR via reusable Tesseract.js WebAssembly worker pool.
 * Suggests bounding boxes for potentially sensitive data without auto-applying.
 */
export async function runLocalOcrScan(
  imageFile: File | Blob,
  imgWidth: number,
  imgHeight: number,
  onProgress?: (pct: number) => void
): Promise<OcrScanResult> {
  const prepared = await prepareOcrCanvas(imageFile, imgWidth, imgHeight);
  progressCallbackRef = onProgress || null;

  try {
    const worker = await getReusableOcrWorker();
    const { data } = await worker.recognize(prepared.source);
    const words = (data.words || []) as Word[];
    const boxes = extractSensitiveBoxesFromWords(words, prepared.width, prepared.height);

    return {
      boxes,
      totalWordsScanned: words.length,
    };
  } finally {
    progressCallbackRef = null;
    prepared.cleanup();
  }
}

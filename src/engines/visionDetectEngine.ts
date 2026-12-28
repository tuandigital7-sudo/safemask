import type { RedactionBox } from '../types';

interface NativeDetectedBarcode {
  boundingBox?: DOMRectReadOnly;
  format?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeDetectedBarcode[]>;
}

interface NativeDetectedFace {
  boundingBox?: DOMRectReadOnly;
}

interface NativeFaceDetector {
  detect(source: ImageBitmapSource): Promise<NativeDetectedFace[]>;
}

/**
 * Pure TypeScript 1:1:3:1:1 QR Finder-Pattern detector on downsampled grayscale pixels.
 * Provides zero-dependency offline QR code detection even in browsers/WebViews where
 * the native `BarcodeDetector` API is unavailable.
 */
function scanSinglePolarityQr(
  gray: Uint8Array,
  width: number,
  height: number
): Array<{ x: number; y: number; width: number; height: number }> {
  if (width < 32 || height < 32) return [];

  let sum = 0;
  for (let i = 0; i < gray.length; i++) sum += gray[i];
  const threshold = Math.max(60, Math.min(195, Math.round(sum / gray.length) - 12));

  const centers: Array<{ cx: number; cy: number; modSize: number }> = [];

  const checkRatio = (counts: number[]): number | null => {
    const total = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
    if (total < 7) return null;
    const unit = total / 7;
    const maxVar = unit * 0.62;
    if (
      Math.abs(unit - counts[0]) < maxVar &&
      Math.abs(unit - counts[1]) < maxVar &&
      Math.abs(3 * unit - counts[2]) < 3 * maxVar &&
      Math.abs(unit - counts[3]) < maxVar &&
      Math.abs(unit - counts[4]) < maxVar
    ) {
      return unit;
    }
    return null;
  };

  const verifyVertical = (
    startY: number,
    centerX: number,
    maxCount: number
  ): { cy: number; unit: number } | null => {
    const state = [0, 0, 0, 0, 0];
    let y = startY;
    while (y >= 0 && gray[y * width + centerX] < threshold) {
      state[2]++;
      y--;
    }
    if (y < 0) return null;
    while (y >= 0 && gray[y * width + centerX] >= threshold && state[1] <= maxCount) {
      state[1]++;
      y--;
    }
    if (y < 0 || state[1] > maxCount) return null;
    while (y >= 0 && gray[y * width + centerX] < threshold && state[0] <= maxCount) {
      state[0]++;
      y--;
    }
    if (state[0] > maxCount) return null;

    y = startY + 1;
    while (y < height && gray[y * width + centerX] < threshold) {
      state[2]++;
      y++;
    }
    if (y >= height) return null;
    while (y < height && gray[y * width + centerX] >= threshold && state[3] <= maxCount) {
      state[3]++;
      y++;
    }
    if (y >= height || state[3] > maxCount) return null;
    while (y < height && gray[y * width + centerX] < threshold && state[4] <= maxCount) {
      state[4]++;
      y++;
    }
    if (state[4] > maxCount) return null;

    const unit = checkRatio(state);
    if (!unit) return null;
    const total = state[0] + state[1] + state[2] + state[3] + state[4];
    return { cy: y - total / 2, unit };
  };

  // Verify BOTH diagonals of a candidate finder center follow 1:1:3:1:1 with real contrast!
  // Eliminates bank-receipt circular watermarks, text rows, icons, and table lines.
  const verifyDiagonal = (cx: number, cy: number, dx: number, dy: number, maxCount: number): boolean => {
    const state = [0, 0, 0, 0, 0];
    let step = 0;
    const sample = (s: number) => {
      const px = Math.round(cx + dx * s);
      const py = Math.round(cy + dy * s);
      if (px < 0 || py < 0 || px >= width || py >= height) return -1;
      return gray[py * width + px];
    };
    let darkSum = 0, darkN = 0, lightSum = 0, lightN = 0;

    // Center dark
    while (step <= maxCount) {
      const v = sample(step);
      if (v < 0 || v >= threshold) break;
      state[2]++; darkSum += v; darkN++; step++;
    }
    let bstep = 1;
    while (bstep <= maxCount) {
      const v = sample(-bstep);
      if (v < 0 || v >= threshold) break;
      state[2]++; darkSum += v; darkN++; bstep++;
    }
    if (state[2] < 2) return false;

    // Forward light + dark
    let f = step;
    while (f <= maxCount * 2) {
      const v = sample(f);
      if (v < 0 || v < threshold) break;
      state[3]++; lightSum += v; lightN++; f++;
    }
    while (f <= maxCount * 3) {
      const v = sample(f);
      if (v < 0 || v >= threshold) break;
      state[4]++; darkSum += v; darkN++; f++;
    }

    // Backward light + dark
    let b = bstep;
    while (b <= maxCount * 2) {
      const v = sample(-b);
      if (v < 0 || v < threshold) break;
      state[1]++; lightSum += v; lightN++; b++;
    }
    while (b <= maxCount * 3) {
      const v = sample(-b);
      if (v < 0 || v >= threshold) break;
      state[0]++; darkSum += v; darkN++; b++;
    }

    if (!checkRatio(state)) return false;
    // Strong real finder contrast required (rejects faint bank-receipt watermarks!)
    if (darkN === 0 || lightN === 0) return false;
    const contrast = lightSum / lightN - darkSum / darkN;
    return contrast >= 60;
  };

  for (let row = 2; row < height - 2; row += 2) {
    const counts = [0, 0, 0, 0, 0];
    let curState = 0;
    for (let col = 0; col < width; col++) {
      const isDark = gray[row * width + col] < threshold;
      if (isDark) {
        if ((curState & 1) === 1) curState++;
        counts[curState]++;
      } else {
        if ((curState & 1) === 1) {
          counts[curState]++;
        } else {
          if (curState === 4) {
            const unit = checkRatio(counts);
            if (unit) {
              const total = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
              const cx = Math.round(col - total / 2);
              const clampedCx = Math.max(0, Math.min(width - 1, cx));
              const vert = verifyVertical(row, clampedCx, Math.ceil(counts[2] * 1.5));
              if (vert) {
                const cyRounded = Math.round(vert.cy);
                const maxD = Math.ceil(Math.max(counts[2], unit * 3) * 1.6);
                if (
                  verifyDiagonal(clampedCx, cyRounded, 1, 1, maxD) &&
                  verifyDiagonal(clampedCx, cyRounded, 1, -1, maxD)
                ) {
                  const modSize = (unit + vert.unit) / 2;
                  const dup = centers.find(
                    (c) => Math.hypot(c.cx - cx, c.cy - vert.cy) < modSize * 5
                  );
                  if (!dup) {
                    centers.push({ cx, cy: vert.cy, modSize });
                  }
                }
              }
            }
            counts[0] = counts[2];
            counts[1] = counts[3];
            counts[2] = counts[4];
            counts[3] = 1;
            counts[4] = 0;
            curState = 3;
          } else {
            curState++;
            counts[curState]++;
          }
        }
      }
    }
  }

  if (centers.length < 3) return [];
  const results: Array<{ x: number; y: number; width: number; height: number }> = [];
  const used = new Set<number>();

  // Helper: verify 3 finder centers form an approximate right triangle (L-shape of a true QR code)
  // This eliminates false positives on receipts, tables, barcodes, and striped UI screenshots.
  const isRightTriangleLShape = (
    a: { cx: number; cy: number; modSize: number },
    b: { cx: number; cy: number; modSize: number },
    c: { cx: number; cy: number; modSize: number }
  ): boolean => {
    const d0 = Math.hypot(a.cx - b.cx, a.cy - b.cy);
    const d1 = Math.hypot(b.cx - c.cx, b.cy - c.cy);
    const d2 = Math.hypot(a.cx - c.cx, a.cy - c.cy);
    const sides = [d0, d1, d2].sort((u, v) => u - v);
    const [leg1, leg2, hyp] = sides;
    const avgMod = (a.modSize + b.modSize + c.modSize) / 3;
    // Finder centers must be separated by at least 10 modules (minimum QR Version 1 is 21×21)
    if (leg1 < avgMod * 10 || hyp < avgMod * 14) return false;
    // Two legs must be roughly equal length (square QR code)
    if (Math.abs(leg2 - leg1) / Math.max(1, leg2) > 0.36) return false;
    // Hypotenuse must satisfy Pythagoras within tolerance (angle ~70°..110°)
    const expectedHyp = Math.hypot(leg1, leg2);
    if (Math.abs(hyp - expectedHyp) / expectedHyp > 0.24) return false;
    return true;
  };

  for (let i = 0; i < centers.length; i++) {
    if (used.has(i)) continue;
    for (let j = i + 1; j < centers.length; j++) {
      if (used.has(j)) continue;
      for (let k = j + 1; k < centers.length; k++) {
        if (used.has(k)) continue;
        const trio = [centers[i], centers[j], centers[k]];
        const avgMod = (trio[0].modSize + trio[1].modSize + trio[2].modSize) / 3;
        if (
          Math.abs(trio[0].modSize - avgMod) > avgMod * 0.42 ||
          Math.abs(trio[1].modSize - avgMod) > avgMod * 0.42 ||
          Math.abs(trio[2].modSize - avgMod) > avgMod * 0.42
        ) {
          continue;
        }
        if (!isRightTriangleLShape(trio[0], trio[1], trio[2])) {
          continue;
        }
        const pad = avgMod * 4.6;
        const minX = Math.max(0, Math.min(trio[0].cx, trio[1].cx, trio[2].cx) - pad);
        const minY = Math.max(0, Math.min(trio[0].cy, trio[1].cy, trio[2].cy) - pad);
        const maxX = Math.min(width, Math.max(trio[0].cx, trio[1].cx, trio[2].cx) + pad);
        const maxY = Math.min(height, Math.max(trio[0].cy, trio[1].cy, trio[2].cy) + pad);
        const bw = maxX - minX;
        const bh = maxY - minY;
        const aspect = bw / Math.max(1, bh);
        const areaRatio = (bw * bh) / Math.max(1, width * height);
        // Reject oversized false positives & sparse bank-receipt text areas
        if (aspect > 0.72 && aspect < 1.38 && bw > avgMod * 14 && areaRatio <= 0.45) {
          // Check interior dark-pixel density (real QR codes are dense checkerboards: ~18%-78% dark)
          let darkPx = 0;
          let totPx = 0;
          const xStart = Math.max(0, Math.floor(minX));
          const yStart = Math.max(0, Math.floor(minY));
          const xEnd = Math.min(width, Math.ceil(maxX));
          const yEnd = Math.min(height, Math.ceil(maxY));
          const stride = Math.max(1, Math.floor(Math.min(bw, bh) / 48));
          for (let yy = yStart; yy < yEnd; yy += stride) {
            for (let xx = xStart; xx < xEnd; xx += stride) {
              if (gray[yy * width + xx] < threshold) darkPx++;
              totPx++;
            }
          }
          const density = totPx > 0 ? darkPx / totPx : 0;
          if (density < 0.16 || density > 0.80) {
            continue;
          }
          used.add(i);
          used.add(j);
          used.add(k);
          results.push({
            x: minX / width,
            y: minY / height,
            width: Math.min(1 - minX / width, bw / width),
            height: Math.min(1 - minY / height, bh / height),
          });
        }
      }
    }
  }

  return results;
}

function rectsOverlapSignificantly(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  threshold = 0.5
): boolean {
  const ix0 = Math.max(a.x, b.x);
  const iy0 = Math.max(a.y, b.y);
  const ix1 = Math.min(a.x + a.width, b.x + b.width);
  const iy1 = Math.min(a.y + a.height, b.y + b.height);
  if (ix1 <= ix0 || iy1 <= iy0) return false;
  const inter = (ix1 - ix0) * (iy1 - iy0);
  const minArea = Math.min(a.width * a.height, b.width * b.height);
  return minArea > 0 && inter / minArea >= threshold;
}

/**
 * Shared deduplicator for combined Vision + OCR redaction boxes.
 * Prioritizes `vision` (QR/Barcode/Face) boxes over overlapping OCR boxes.
 */
export function dedupeRedactionBoxes(boxes: RedactionBox[], threshold = 0.55): RedactionBox[] {
  const prioritized = [...boxes].sort((a, b) => {
    const scoreA = a.source === 'vision' ? 2 : a.source === 'manual' ? 3 : 1;
    const scoreB = b.source === 'vision' ? 2 : b.source === 'manual' ? 3 : 1;
    return scoreB - scoreA || b.width * b.height - a.width * a.height;
  });
  const kept: RedactionBox[] = [];
  for (const box of prioritized) {
    if (!kept.some((existing) => rectsOverlapSignificantly(existing, box, threshold))) {
      kept.push(box);
    }
  }
  return kept;
}

/**
 * Dual-polarity QR Finder-Pattern detector: detects both standard dark-on-light QR codes
 * AND inverted light-on-dark QR codes (common in dark-mode banking apps, wallets & passes).
 */
export function scanQrFinderBoxesFromGrayscale(
  gray: Uint8Array,
  width: number,
  height: number
): Array<{ x: number; y: number; width: number; height: number }> {
  const normal = scanSinglePolarityQr(gray, width, height);
  const inverted = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    inverted[i] = 255 - gray[i];
  }
  const darkMode = scanSinglePolarityQr(inverted, width, height);

  const combined = [...normal];
  for (const r of darkMode) {
    if (!combined.some((existing) => rectsOverlapSignificantly(existing, r, 0.45))) {
      combined.push(r);
    }
  }
  return combined;
}

/**
 * Runs fast (< 120ms), 100% local on-device detection for:
 * - QR Codes & 1D/2D Barcodes (via native `BarcodeDetector` + pure-JS QR finder fallback)
 * - Faces (via native `FaceDetector` where available)
 */
export async function detectVisualCodesAndFaces(
  imgEl: HTMLImageElement | HTMLCanvasElement
): Promise<RedactionBox[]> {
  const srcW = imgEl instanceof HTMLImageElement ? imgEl.naturalWidth : imgEl.width;
  const srcH = imgEl instanceof HTMLImageElement ? imgEl.naturalHeight : imgEl.height;
  if (srcW <= 0 || srcH <= 0) return [];

  const boxes: RedactionBox[] = [];
  let seq = 0;

  const BarcodeDetectorCtor = (
    globalThis as unknown as {
      BarcodeDetector?: new (opts?: { formats?: string[] }) => NativeBarcodeDetector;
    }
  ).BarcodeDetector;

  let foundQrNative = false;
  if (typeof BarcodeDetectorCtor === 'function') {
    try {
      const detector = new BarcodeDetectorCtor({
        formats: ['qr_code', 'pdf417', 'aztec', 'data_matrix', 'code_128', 'code_39', 'ean_13'],
      });
      const codes = await detector.detect(imgEl);
      for (const c of codes) {
        if (!c.boundingBox || c.boundingBox.width <= 2 || c.boundingBox.height <= 2) continue;
        const padX = Math.max(4, c.boundingBox.width * 0.08);
        const padY = Math.max(4, c.boundingBox.height * 0.08);
        const x = Math.max(0, (c.boundingBox.x - padX) / srcW);
        const y = Math.max(0, (c.boundingBox.y - padY) / srcH);
        const width = Math.min(1 - x, (c.boundingBox.width + padX * 2) / srcW);
        const height = Math.min(1 - y, (c.boundingBox.height + padY * 2) / srcH);
        const isQr = (c.format || '').toLowerCase().includes('qr');
        if (isQr) foundQrNative = true;
        boxes.push({
          id: `vis-code-${Date.now()}-${seq++}`,
          x,
          y,
          width,
          height,
          mode: 'blackout',
          label: isQr ? 'QR CODE' : 'BARCODE',
          source: 'vision',
          selected: true,
        });
      }
    } catch {
      // Fallback below
    }
  }

  if (!foundQrNative && typeof document !== 'undefined') {
    try {
      const scale = Math.min(1, 720 / Math.max(srcW, srcH));
      const w = Math.max(32, Math.round(srcW * scale));
      const h = Math.max(32, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(imgEl, 0, 0, w, h);
        const rgba = ctx.getImageData(0, 0, w, h).data;
        const gray = new Uint8Array(w * h);
        for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
          gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
        }
        const qrRects = scanQrFinderBoxesFromGrayscale(gray, w, h);
        for (const r of qrRects) {
          boxes.push({
            id: `vis-qr-${Date.now()}-${seq++}`,
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            mode: 'blackout',
            label: 'QR CODE',
            source: 'vision',
            selected: true,
          });
        }
      }
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      // ignore
    }
  }

  const FaceDetectorCtor = (
    globalThis as unknown as {
      FaceDetector?: new (opts?: { fastMode?: boolean }) => NativeFaceDetector;
    }
  ).FaceDetector;

  if (typeof FaceDetectorCtor === 'function') {
    try {
      const fdet = new FaceDetectorCtor({ fastMode: true });
      const faces = await fdet.detect(imgEl);
      for (const f of faces) {
        if (!f.boundingBox || f.boundingBox.width <= 8) continue;
        const pad = f.boundingBox.width * 0.1;
        const x = Math.max(0, (f.boundingBox.x - pad) / srcW);
        const y = Math.max(0, (f.boundingBox.y - pad) / srcH);
        const width = Math.min(1 - x, (f.boundingBox.width + pad * 2) / srcW);
        const height = Math.min(1 - y, (f.boundingBox.height + pad * 2) / srcH);
        boxes.push({
          id: `vis-face-${Date.now()}-${seq++}`,
          x,
          y,
          width,
          height,
          mode: 'blur',
          label: 'FACE',
          source: 'vision',
          selected: true,
        });
      }
    } catch {
      // ignore
    }
  }

  return boxes;
}

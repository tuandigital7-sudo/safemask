import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { saveImageDirectlyToPhotosNative } from '../services/nativeMedia';
import type { RedactionBox, RedactionStroke, WatermarkConfig } from '../types';

export interface CropRect {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
}

export interface RenderOptions {
  boxes: RedactionBox[];
  strokes?: RedactionStroke[];
  watermark?: WatermarkConfig;
  crop?: CropRect | null;
  includeSafeMaskTag?: boolean;
  safeMaskTagText?: string;
  maxDimension?: number;
}

const DEFAULT_MAX_DIM = 2400;

export function loadImageFromFile(file: File | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

/**
 * Physically crops an HTMLImageElement into a new cropped HTMLImageElement
 * so the user immediately sees the cropped result on screen.
 */
export async function cropImageElement(
  source: HTMLImageElement,
  crop: CropRect,
  mimeType: 'image/jpeg' | 'image/png' = 'image/png'
): Promise<HTMLImageElement> {
  const sx = Math.max(0, Math.round(crop.x * source.naturalWidth));
  const sy = Math.max(0, Math.round(crop.y * source.naturalHeight));
  const sw = Math.max(2, Math.min(source.naturalWidth - sx, Math.round(crop.width * source.naturalWidth)));
  const sh = Math.max(2, Math.min(source.naturalHeight - sy, Math.round(crop.height * source.naturalHeight)));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, sw, sh);
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to crop image'))),
      mimeType,
      mimeType === 'image/jpeg' ? 0.95 : undefined
    );
  });
  canvas.width = 0;
  canvas.height = 0;
  return loadImageFromFile(blob);
}

/**
 * Pure pixel-buffer 3-pass separable box blur (Gaussian approximation) in O(W*H).
 * Guarantees irreversible, silky-smooth blur even on iOS Safari / WKWebView builds
 * where CanvasRenderingContext2D.filter ('blur(...)') is unsupported or ignored.
 */
function boxBlurImageData(imgData: ImageData, radius: number): void {
  const w = imgData.width;
  const h = imgData.height;
  if (w < 2 || h < 2 || radius < 1) return;
  const r = Math.min(Math.max(1, Math.round(radius)), Math.max(1, Math.min(w, h) - 1));
  const data = imgData.data;
  const tmp = new Uint8ClampedArray(data.length);

  for (let pass = 0; pass < 3; pass++) {
    // Horizontal pass
    for (let y = 0; y < h; y++) {
      const rowOffset = y * w * 4;
      for (let x = 0; x < w; x++) {
        let rSum = 0, gSum = 0, bSum = 0, aSum = 0, count = 0;
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(w - 1, x + r);
        for (let ix = x0; ix <= x1; ix++) {
          const idx = rowOffset + ix * 4;
          rSum += data[idx];
          gSum += data[idx + 1];
          bSum += data[idx + 2];
          aSum += data[idx + 3];
          count++;
        }
        const outIdx = rowOffset + x * 4;
        tmp[outIdx] = rSum / count;
        tmp[outIdx + 1] = gSum / count;
        tmp[outIdx + 2] = bSum / count;
        tmp[outIdx + 3] = aSum / count;
      }
    }
    // Vertical pass
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        let rSum = 0, gSum = 0, bSum = 0, aSum = 0, count = 0;
        const y0 = Math.max(0, y - r);
        const y1 = Math.min(h - 1, y + r);
        for (let iy = y0; iy <= y1; iy++) {
          const idx = (iy * w + x) * 4;
          rSum += tmp[idx];
          gSum += tmp[idx + 1];
          bSum += tmp[idx + 2];
          aSum += tmp[idx + 3];
          count++;
        }
        const outIdx = (y * w + x) * 4;
        data[outIdx] = rSum / count;
        data[outIdx + 1] = gSum / count;
        data[outIdx + 2] = bSum / count;
        data[outIdx + 3] = aSum / count;
      }
    }
  }
}

/**
 * Permanently burns Magic Redact Brush freehand strokes into canvas pixel data.
 * Supports destructive Blackout, Color, coarse Mosaic Pixelate, and multi-pass Blur.
 */
export function applyRedactionStrokesToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes?: RedactionStroke[]
): void {
  if (!strokes || strokes.length === 0) return;

  const traceStrokePath = (targetCtx: CanvasRenderingContext2D, stroke: RedactionStroke) => {
    const pts = stroke.points;
    if (pts.length === 0) return;
    const pxWidth = Math.max(8, Math.round(stroke.size * Math.min(width, height)));
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';
    targetCtx.lineWidth = pxWidth;
    targetCtx.beginPath();
    const x0 = pts[0].x * width;
    const y0 = pts[0].y * height;
    targetCtx.moveTo(x0, y0);
    if (pts.length === 1) {
      targetCtx.lineTo(x0 + 0.5, y0 + 0.5);
    } else {
      for (let i = 1; i < pts.length; i++) {
        targetCtx.lineTo(pts[i].x * width, pts[i].y * height);
      }
    }
    targetCtx.stroke();
  };

  for (const stroke of strokes) {
    if (!stroke.points || stroke.points.length === 0) continue;

    if (stroke.mode === 'blackout' || stroke.mode === 'color') {
      ctx.save();
      ctx.strokeStyle = stroke.mode === 'color' ? stroke.color || '#00E599' : '#040710';
      traceStrokePath(ctx, stroke);
      ctx.restore();
    } else if (stroke.mode === 'pixelate' || stroke.mode === 'blur') {
      const effectCanvas = document.createElement('canvas');
      effectCanvas.width = width;
      effectCanvas.height = height;
      const ectx = effectCanvas.getContext('2d');
      if (ectx) {
        if (stroke.mode === 'pixelate') {
          const blockSize = Math.max(12, Math.round(Math.min(width, height) * 0.025));
          const sw = Math.max(4, Math.ceil(width / blockSize));
          const sh = Math.max(4, Math.ceil(height / blockSize));
          const ds = document.createElement('canvas');
          ds.width = sw;
          ds.height = sh;
          const dctx = ds.getContext('2d');
          if (dctx) {
            dctx.drawImage(ctx.canvas, 0, 0, sw, sh);
            ectx.imageSmoothingEnabled = false;
            ectx.drawImage(ds, 0, 0, sw, sh, 0, 0, width, height);
          }
          ds.width = 0;
          ds.height = 0;
        } else {
          const blurRadius = Math.max(14, Math.round(Math.min(width, height) * 0.028));
          const ds = document.createElement('canvas');
          ds.width = Math.max(8, Math.round(width / 16));
          ds.height = Math.max(8, Math.round(height / 16));
          const dctx = ds.getContext('2d', { willReadFrequently: true });
          if (dctx) {
            dctx.drawImage(ctx.canvas, 0, 0, ds.width, ds.height);
            const dsPixels = dctx.getImageData(0, 0, ds.width, ds.height);
            boxBlurImageData(dsPixels, 2);
            dctx.putImageData(dsPixels, 0, 0);
            ectx.imageSmoothingEnabled = true;
            ectx.filter = `blur(${blurRadius}px)`;
            ectx.drawImage(ds, 0, 0, ds.width, ds.height, 0, 0, width, height);
            ectx.filter = 'none';
          }
          ds.width = 0;
          ds.height = 0;
        }

        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = width;
        maskCanvas.height = height;
        const mctx = maskCanvas.getContext('2d');
        if (mctx) {
          mctx.strokeStyle = '#FFFFFF';
          traceStrokePath(mctx, stroke);
          ectx.globalCompositeOperation = 'destination-in';
          ectx.drawImage(maskCanvas, 0, 0);
          ctx.drawImage(effectCanvas, 0, 0);
        }
        maskCanvas.width = 0;
        maskCanvas.height = 0;
      }
      effectCanvas.width = 0;
      effectCanvas.height = 0;
    }
  }
}

/**
 * Permanently renders redaction boxes into canvas pixel data.
 * Original pixels under redacted regions are completely overwritten.
 */
export function applyRedactionBoxesToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  boxes: RedactionBox[]
): void {
  for (const box of boxes) {
    const rx = Math.max(0, Math.round(box.x * width));
    const ry = Math.max(0, Math.round(box.y * height));
    const rw = Math.max(2, Math.min(width - rx, Math.round(box.width * width)));
    const rh = Math.max(2, Math.min(height - ry, Math.round(box.height * height)));

    if (rw <= 0 || rh <= 0) continue;

    if (box.mode === 'blackout') {
      ctx.fillStyle = '#050608';
      ctx.fillRect(rx, ry, rw, rh);
    } else if (box.mode === 'color') {
      ctx.fillStyle = box.color || '#10B981';
      ctx.fillRect(rx, ry, rw, rh);
    } else if (box.mode === 'pixelate') {
      // True destructive anti-Depix pixelation: guarantees <= 3.2 blocks across narrow lines
      const blockSize = Math.max(
        12,
        Math.round(Math.min(width, height) * 0.025),
        Math.round(Math.min(rw, rh) / 3.2)
      );
      const smallW = Math.max(2, Math.ceil(rw / blockSize));
      const smallH = Math.max(2, Math.ceil(rh / blockSize));

      const tmp = document.createElement('canvas');
      tmp.width = smallW;
      tmp.height = smallH;
      const tctx = tmp.getContext('2d');
      if (tctx) {
        tctx.imageSmoothingEnabled = true;
        tctx.drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, smallW, smallH);
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 0, 0, smallW, smallH, rx, ry, rw, rh);
        ctx.imageSmoothingEnabled = prevSmooth;
      }
      tmp.width = 0;
      tmp.height = 0;
    } else if (box.mode === 'blur') {
      // WebKit-safe irreversible blur: heavy downsample + pure-JS 3-pass Gaussian box blur + smooth upsample
      const blurRadius = Math.max(14, Math.round(Math.min(width, height) * 0.026));
      const tmp = document.createElement('canvas');
      tmp.width = rw;
      tmp.height = rh;
      const tctx = tmp.getContext('2d');
      if (tctx) {
        const ds = document.createElement('canvas');
        ds.width = Math.max(3, Math.min(28, Math.round(rw / 15)));
        ds.height = Math.max(2, Math.min(18, Math.round(rh / 15)));
        const dctx = ds.getContext('2d', { willReadFrequently: true });
        if (dctx) {
          dctx.drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, ds.width, ds.height);
          const dsData = dctx.getImageData(0, 0, ds.width, ds.height);
          boxBlurImageData(dsData, 2);
          dctx.putImageData(dsData, 0, 0);
          tctx.imageSmoothingEnabled = true;
          tctx.filter = `blur(${blurRadius}px)`;
          tctx.drawImage(ds, 0, 0, ds.width, ds.height, 0, 0, rw, rh);
          tctx.filter = 'none';
        }
        ds.width = 0;
        ds.height = 0;
        ctx.drawImage(tmp, rx, ry, rw, rh);
      }
      tmp.width = 0;
      tmp.height = 0;
    }
  }
}

export function applyWatermarkToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  watermark?: WatermarkConfig
): void {
  if (!watermark || !watermark.enabled || !watermark.text.trim()) return;

  const baseText = watermark.text.trim();
  const stamp = watermark.includeTimestamp
    ? ` • ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`
    : '';
  const fullText = `${baseText}${stamp}`;

  const scaleFactor = Math.min(width, height) / 720;
  const pxSize = Math.max(14, Math.round(watermark.fontSize * scaleFactor));

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(0.9, watermark.opacity));
  ctx.fillStyle = watermark.color || '#FFFFFF';
  ctx.font = `700 ${pxSize}px ${watermark.fontFamily || 'sans-serif'}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const rad = (watermark.rotation * Math.PI) / 180;

  if (watermark.position === 'tiled') {
    const textMetrics = ctx.measureText(fullText);
    const stepX = Math.max(textMetrics.width + pxSize * 3, width * 0.38);
    const stepY = Math.max(pxSize * 4.2, height * 0.2);

    ctx.translate(width / 2, height / 2);
    ctx.rotate(rad);

    const diag = Math.hypot(width, height);
    for (let y = -diag / 2; y <= diag / 2; y += stepY) {
      for (let x = -diag / 2; x <= diag / 2; x += stepX) {
        ctx.fillText(fullText, x, y);
      }
    }
  } else if (watermark.position === 'diagonal' || watermark.position === 'center') {
    ctx.translate(width / 2, height / 2);
    if (watermark.position === 'diagonal') {
      ctx.rotate(rad);
    }
    ctx.fillText(fullText, 0, 0);
  } else if (watermark.position === 'bottom-right') {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(fullText, width - pxSize, height - pxSize);
  } else if (watermark.position === 'top-left') {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(fullText, pxSize, pxSize);
  }

  ctx.restore();
}

export function applySubtleSafeMaskTag(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  customLabel = 'Protected by SafeMask'
): void {
  const pad = Math.max(14, Math.round(Math.min(width, height) * 0.02));
  const fontSize = Math.max(12, Math.round(Math.min(width, height) * 0.018));
  const label = customLabel;

  ctx.save();
  ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  const tw = ctx.measureText(label).width;
  const bw = tw + pad * 1.5;
  const bh = fontSize + pad * 0.85;
  const bx = width - bw - pad;
  const by = height - bh - pad;

  ctx.fillStyle = 'rgba(8, 10, 13, 0.78)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(bx, by, bw, bh, bh / 2);
  } else {
    ctx.rect(bx, by, bw, bh);
  }
  ctx.fill();

  ctx.strokeStyle = 'rgba(16, 185, 129, 0.72)';
  ctx.lineWidth = Math.max(1, fontSize * 0.09);
  ctx.stroke();

  ctx.fillStyle = '#34D399';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, bx + bw / 2, by + bh / 2);
  ctx.restore();
}

/**
 * Generates a 9:16 (1080x1920) Viral Shareable Score Card for TikTok / IG Stories.
 * The background photo is heavily blurred so ZERO sensitive details are ever visible.
 */
export async function renderViralScoreCard(
  source: HTMLImageElement,
  beforeScore: number,
  afterScore: number,
  fixedItemsCount: number
): Promise<Blob> {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  // 1. 2027 Midnight Luminous-Blue Background + Heavily Blurred Safe Photo Backdrop
  ctx.fillStyle = '#050811';
  ctx.fillRect(0, 0, W, H);

  const ds = document.createElement('canvas');
  ds.width = 24;
  ds.height = 42;
  const dctx = ds.getContext('2d', { willReadFrequently: true });
  if (dctx) {
    dctx.drawImage(source, 0, 0, ds.width, ds.height);
    const dsPixels = dctx.getImageData(0, 0, ds.width, ds.height);
    boxBlurImageData(dsPixels, 3);
    dctx.putImageData(dsPixels, 0, 0);
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(ds, 0, 0, W, H);
    ctx.restore();
  }
  ds.width = 0;
  ds.height = 0;

  // Dual-spectrum radial aura (Luminous Blue + Bio-Emerald Jade)
  const gradTop = ctx.createRadialGradient(W / 2, H * 0.22, 40, W / 2, H * 0.22, 560);
  gradTop.addColorStop(0, 'rgba(37, 99, 235, 0.28)');
  gradTop.addColorStop(1, 'rgba(5, 8, 17, 0)');
  ctx.fillStyle = gradTop;
  ctx.fillRect(0, 0, W, H);

  const grad = ctx.createRadialGradient(W / 2, H * 0.52, 60, W / 2, H * 0.52, 540);
  grad.addColorStop(0, 'rgba(0, 229, 153, 0.24)');
  grad.addColorStop(1, 'rgba(5, 8, 17, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Header badge
  ctx.fillStyle = 'rgba(16, 25, 45, 0.88)';
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(W / 2 - 250, 220, 500, 74, 37);
  else ctx.rect(W / 2 - 250, 220, 500, 74);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#2AF5B5';
  ctx.font = '800 30px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SAFEMASK 2.0 • RADAR AUDIT', W / 2, 257);

  // Big Score Transformation Card
  ctx.fillStyle = 'rgba(11, 17, 32, 0.94)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(96, 420, W - 192, 920, 56);
  else ctx.rect(96, 420, W - 192, 920);
  ctx.fill();
  ctx.stroke();

  // Before Score
  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 34px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('BEFORE', W / 2, 530);

  ctx.fillStyle = beforeScore < 55 ? '#EF4444' : beforeScore < 85 ? '#F59E0B' : '#34D399';
  ctx.font = '900 132px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(`${beforeScore}/100`, W / 2, 650);

  // Arrow
  ctx.fillStyle = '#10B981';
  ctx.font = '800 64px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('↓', W / 2, 785);

  // After Score
  ctx.fillStyle = '#34D399';
  ctx.font = '700 34px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('AFTER 1-TAP SHIELD', W / 2, 900);

  ctx.fillStyle = '#00E676';
  ctx.font = '900 164px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(`${afterScore}/100`, W / 2, 1045);

  // Summary Pill
  ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(170, 1170, W - 340, 86, 43);
  else ctx.rect(170, 1170, W - 340, 86);
  ctx.fill();

  ctx.fillStyle = '#F1F5F9';
  ctx.font = '700 32px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    `GPS & EXIF Stripped • ${fixedItemsCount} Risk(s) Fixed`,
    W / 2,
    1213
  );

  // Footer
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 44px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('SafeMask – Privacy Toolkit', W / 2, 1580);
  ctx.fillStyle = '#10B981';
  ctx.font = '600 34px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('Hide it. Share it. Stay safe.', W / 2, 1645);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Score card failed'))), 'image/jpeg', 0.92);
  });
  canvas.width = 0;
  canvas.height = 0;
  return blob;
}

/**
 * Renders full protected output into a clean Canvas and returns a Blob (EXIF stripped).
 */
export async function renderProtectedImage(
  source: HTMLImageElement | HTMLCanvasElement,
  options: RenderOptions,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  quality = 0.92
): Promise<Blob> {
  const maxDim = options.maxDimension ?? DEFAULT_MAX_DIM;
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;

  // Step 1: Draw full source (scaled down if exceeding maxDim) and apply redactions in original coordinate space
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const fullW = Math.max(1, Math.round(srcW * scale));
  const fullH = Math.max(1, Math.round(srcH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = fullW;
  workCanvas.height = fullH;
  const wctx = workCanvas.getContext('2d');
  if (!wctx) throw new Error('Canvas 2D context unavailable');

  if (mimeType === 'image/jpeg') {
    wctx.fillStyle = '#FFFFFF';
    wctx.fillRect(0, 0, fullW, fullH);
  }
  wctx.drawImage(source, 0, 0, fullW, fullH);
  applyRedactionBoxesToCanvas(wctx, fullW, fullH, options.boxes);
  applyRedactionStrokesToCanvas(wctx, fullW, fullH, options.strokes);

  // Step 2: Optional crop
  let outCanvas = workCanvas;
  if (options.crop && options.crop.width > 0.02 && options.crop.height > 0.02) {
    const cx = Math.round(options.crop.x * fullW);
    const cy = Math.round(options.crop.y * fullH);
    const cw = Math.max(2, Math.round(options.crop.width * fullW));
    const ch = Math.max(2, Math.round(options.crop.height * fullH));
    const cropped = document.createElement('canvas');
    cropped.width = cw;
    cropped.height = ch;
    const cctx = cropped.getContext('2d');
    if (cctx) {
      cctx.drawImage(workCanvas, cx, cy, cw, ch, 0, 0, cw, ch);
    }
    workCanvas.width = 0;
    workCanvas.height = 0;
    outCanvas = cropped;
  }

  const octx = outCanvas.getContext('2d');
  if (octx) {
    applyWatermarkToCanvas(octx, outCanvas.width, outCanvas.height, options.watermark);
    if (options.includeSafeMaskTag) {
      applySubtleSafeMaskTag(octx, outCanvas.width, outCanvas.height, options.safeMaskTagText);
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to export canvas blob'));
      },
      mimeType,
      mimeType === 'image/jpeg' ? quality : undefined
    );
  });

  // Release canvas memory promptly
  outCanvas.width = 0;
  outCanvas.height = 0;
  return blob;
}

export type SaveResultStatus = 'saved' | 'shared' | 'downloaded' | 'cancelled' | 'failed';

export function isIosWebBrowser(): boolean {
  if (typeof navigator === 'undefined' || Capacitor.isNativePlatform()) return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function downloadBlob(blob: Blob, filename: string): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 500);
    // Keep object URL alive generously so slow mobile browsers finish writing the file
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  } catch {
    return false;
  }
}

function isUserAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name || '';
  const msg = String((err as { message?: string }).message || '').toLowerCase();
  return name === 'AbortError' || msg.includes('cancel') || msg.includes('abort');
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.split(',')[1] || '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function shareOrDownloadFile(
  blob: Blob,
  filename: string,
  title = 'SafeMask Protected File'
): Promise<SaveResultStatus> {
  // 1. Native Capacitor Share Sheet on iOS / Android (Save Image, Save to Files, AirDrop, etc.)
  if (Capacitor.isNativePlatform()) {
    try {
      const safeName = `${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const base64Data = await blobToBase64(blob);
      const saved = await Filesystem.writeFile({
        path: safeName,
        data: base64Data,
        directory: Directory.Cache,
      });
      await Share.share({
        title,
        files: [saved.uri],
        dialogTitle: title,
      });
      return 'shared';
    } catch (err) {
      if (isUserAbortError(err)) return 'cancelled';
      return 'failed';
    }
  }

  // 2. Web Share API (iOS Safari / Android Chrome)
  const file = new File([blob], filename, { type: blob.type || 'image/jpeg' });
  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        title,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (isUserAbortError(err)) return 'cancelled';
      // Fall through to standard download only if sharing is genuinely unsupported
    }
  }

  // 3. Standard Download (Desktop / fallback browsers)
  return downloadBlob(blob, filename) ? 'downloaded' : 'failed';
}

/**
 * Unified 1-tap Save helper that works across:
 * - iOS/Android Capacitor WKWebView (Share Sheet -> Save Image / Files; never dead `<a download>`)
 * - iOS Safari mobile web (prefers Web Share Sheet so user gets native "Save Image" to Photos)
 * - Desktop & Android Chrome browsers (direct `<a download>` with generous blob lifetime)
 */
export async function saveFileToDevice(
  blob: Blob,
  filename: string,
  title = 'Save Protected File'
): Promise<SaveResultStatus> {
  if (Capacitor.isNativePlatform()) {
    // True 1-Tap Save directly into iPhone Camera Roll / Android Gallery (NO Share Sheet!)
    if (blob.type.startsWith('image/')) {
      const savedDirect = await saveImageDirectlyToPhotosNative(blob, filename);
      if (savedDirect) return 'saved';
    }
    const res = await shareOrDownloadFile(blob, filename, title);
    return res === 'shared' ? 'saved' : res;
  }

  // On iOS Safari web/PWA, `<a download>` saves to Files (often silently) instead of Photos;
  // Web Share Sheet offers 1-tap "Save Image" directly into Camera Roll if available.
  if (isIosWebBrowser() && blob.type.startsWith('image/')) {
    const file = new File([blob], filename, { type: blob.type });
    if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ title, files: [file] });
        return 'saved';
      } catch (err) {
        if (isUserAbortError(err)) return 'cancelled';
      }
    }
  }

  return downloadBlob(blob, filename) ? 'downloaded' : 'failed';
}

import React, { useEffect, useRef, useState } from 'react';
import { MoveHorizontal, Trash2 } from 'lucide-react';
import type { RedactionBox, RedactionMode, RedactionStroke, WatermarkConfig } from '../types';
import { useI18n } from '../i18n/I18nContext';
import {
  applyRedactionBoxesToCanvas,
  applyRedactionStrokesToCanvas,
  applySubtleSafeMaskTag,
  applyWatermarkToCanvas,
  type CropRect,
} from '../engines/redactionEngine';
import { triggerLightHaptic } from '../services/haptics';

interface RedactionCanvasProps {
  source: HTMLImageElement | HTMLCanvasElement;
  boxes: RedactionBox[];
  onChangeBoxes: (next: RedactionBox[]) => void;
  strokes?: RedactionStroke[];
  onChangeStrokes?: (next: RedactionStroke[]) => void;
  brushSize?: number; // normalized 0.025..0.09
  suggestedBoxes?: RedactionBox[];
  onToggleSuggestedBox?: (id: string) => void;
  activeMode: RedactionMode;
  activeColor?: string;
  watermark?: WatermarkConfig;
  includeSafeMaskTag?: boolean;
  safeMaskTagText?: string;
  zoom?: number;
  onChangeZoom?: (nextZoom: number) => void;
  interactionMode?: 'draw' | 'brush' | 'pan' | 'crop';
  cropRect?: CropRect | null;
  onChangeCropRect?: (next: CropRect | null) => void;
  showBeforeAfter?: boolean;
  enableMagnifier?: boolean;
  onSelectBox?: (id: string | null) => void;
  selectedBoxId?: string | null;
}

export const RedactionCanvas: React.FC<RedactionCanvasProps> = ({
  source,
  boxes,
  onChangeBoxes,
  strokes = [],
  onChangeStrokes,
  brushSize = 0.045,
  suggestedBoxes = [],
  onToggleSuggestedBox,
  activeMode,
  activeColor = '#00E599',
  watermark,
  includeSafeMaskTag = false,
  safeMaskTagText,
  zoom = 1,
  onChangeZoom,
  interactionMode = 'draw',
  cropRect,
  onChangeCropRect,
  showBeforeAfter = false,
  enableMagnifier = true,
  onSelectBox,
  selectedBoxId,
}) => {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const protectedCanvasRef = useRef<HTMLCanvasElement>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);

  const [splitPos, setSplitPos] = useState(50);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [draftStroke, setDraftStroke] = useState<RedactionStroke | null>(null);
  const [loupeState, setLoupeState] = useState<{
    nx: number;
    ny: number;
    containerX: number;
    containerY: number;
  } | null>(null);

  // Active pointers map for smooth two-finger pinch-to-zoom & pan
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    midX: number;
    midY: number;
    panX: number;
    panY: number;
  } | null>(null);

  const [dragState, setDragState] = useState<
    | null
    | {
        type: 'create' | 'move' | 'resize' | 'pan' | 'crop' | 'brush';
        startX: number;
        startY: number;
        boxId?: string;
        origBox?: RedactionBox;
        origPan?: { x: number; y: number };
      }
  >(null);
  const [draftRect, setDraftRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;

  // Reset pan offset whenever source changes or zoom returns to 100%
  useEffect(() => {
    if (zoom <= 1) {
      setPanOffset({ x: 0, y: 0 });
    }
  }, [zoom, source]);

  useEffect(() => {
    setPanOffset({ x: 0, y: 0 });
  }, [source]);

  // Render live preview canvas (burned boxes + brush strokes + watermark + optional tag = 100% WYSIWYG)
  useEffect(() => {
    const canvas = protectedCanvasRef.current;
    if (!canvas || srcW <= 0 || srcH <= 0) return;

    const scale = Math.min(1, 1400 / Math.max(srcW, srcH));
    const pw = Math.max(1, Math.round(srcW * scale));
    const ph = Math.max(1, Math.round(srcH * scale));

    canvas.width = pw;
    canvas.height = ph;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(source, 0, 0, pw, ph);
    applyRedactionBoxesToCanvas(ctx, pw, ph, boxes);
    const activeStrokes = draftStroke ? [...strokes, draftStroke] : strokes;
    applyRedactionStrokesToCanvas(ctx, pw, ph, activeStrokes);
    applyWatermarkToCanvas(ctx, pw, ph, watermark);
    if (includeSafeMaskTag) {
      applySubtleSafeMaskTag(ctx, pw, ph, safeMaskTagText);
    }

    if (showBeforeAfter && originalCanvasRef.current) {
      const oCanvas = originalCanvasRef.current;
      oCanvas.width = pw;
      oCanvas.height = ph;
      const octx = oCanvas.getContext('2d');
      if (octx) {
        octx.clearRect(0, 0, pw, ph);
        octx.drawImage(source, 0, 0, pw, ph);
      }
    }
  }, [
    source,
    boxes,
    strokes,
    draftStroke,
    watermark,
    includeSafeMaskTag,
    safeMaskTagText,
    showBeforeAfter,
    srcW,
    srcH,
  ]);

  // Render 2.5x Precision Magnifier Loupe whenever loupeState updates
  useEffect(() => {
    if (!loupeState || !loupeCanvasRef.current || !protectedCanvasRef.current) return;
    const lCanvas = loupeCanvasRef.current;
    const pCanvas = protectedCanvasRef.current;
    const lctx = lCanvas.getContext('2d');
    if (!lctx || pCanvas.width <= 0 || pCanvas.height <= 0) return;

    const size = 96;
    lCanvas.width = size;
    lCanvas.height = size;
    lctx.fillStyle = '#050811';
    lctx.fillRect(0, 0, size, size);

    const mag = 2.5;
    const sampleW = size / mag;
    const sampleH = size / mag;
    const cx = loupeState.nx * pCanvas.width;
    const cy = loupeState.ny * pCanvas.height;

    lctx.drawImage(
      pCanvas,
      cx - sampleW / 2,
      cy - sampleH / 2,
      sampleW,
      sampleH,
      0,
      0,
      size,
      size
    );
  }, [loupeState, boxes, strokes, draftStroke, draftRect]);

  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const el = protectedCanvasRef.current;
    if (!el) return { nx: 0, ny: 0 };
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { nx, ny };
  };

  const updateLoupe = (clientX: number, clientY: number, nx: number, ny: number) => {
    if (!enableMagnifier || !containerRef.current) return;
    const cRect = containerRef.current.getBoundingClientRect();
    const containerX = Math.max(48, Math.min(cRect.width - 48, clientX - cRect.left));
    const rawY = clientY - cRect.top - 66;
    const containerY = rawY < -20 ? clientY - cRect.top + 66 : rawY;
    setLoupeState({ nx, ny, containerX, containerY });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (showBeforeAfter) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch-to-zoom & pan gesture!
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      pinchStartRef.current = {
        dist: Math.max(20, dist),
        zoom,
        midX,
        midY,
        panX: panOffset.x,
        panY: panOffset.y,
      };
      setDragState(null);
      setDraftRect(null);
      setDraftStroke(null);
      setLoupeState(null);
      return;
    }

    if (interactionMode === 'pan') {
      setDragState({
        type: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origPan: { ...panOffset },
      });
      return;
    }

    const { nx, ny } = getNormalizedPoint(e.clientX, e.clientY);

    if (interactionMode === 'crop') {
      setDragState({ type: 'crop', startX: nx, startY: ny });
      setDraftRect({ x: nx, y: ny, width: 0, height: 0 });
      updateLoupe(e.clientX, e.clientY, nx, ny);
      return;
    }

    if (interactionMode === 'brush') {
      onSelectBox?.(null);
      const stroke: RedactionStroke = {
        id: `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        points: [{ x: nx, y: ny }],
        size: brushSize,
        mode: activeMode,
        color: activeColor,
      };
      setDragState({ type: 'brush', startX: nx, startY: ny });
      setDraftStroke(stroke);
      updateLoupe(e.clientX, e.clientY, nx, ny);
      return;
    }

    onSelectBox?.(null);
    setDragState({ type: 'create', startX: nx, startY: ny });
    setDraftRect({ x: nx, y: ny, width: 0, height: 0 });
    updateLoupe(e.clientX, e.clientY, nx, ny);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Handle active two-finger pinch-to-zoom & pan
    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const nextZoom = Math.max(
        1,
        Math.min(3.5, Number(((dist / pinchStartRef.current.dist) * pinchStartRef.current.zoom).toFixed(2)))
      );
      onChangeZoom?.(nextZoom);
      if (nextZoom > 1) {
        setPanOffset({
          x: pinchStartRef.current.panX + (midX - pinchStartRef.current.midX),
          y: pinchStartRef.current.panY + (midY - pinchStartRef.current.midY),
        });
      }
      return;
    }

    if (!dragState) return;

    if (dragState.type === 'pan' && dragState.origPan) {
      setPanOffset({
        x: dragState.origPan.x + (e.clientX - dragState.startX),
        y: dragState.origPan.y + (e.clientY - dragState.startY),
      });
      return;
    }

    const { nx, ny } = getNormalizedPoint(e.clientX, e.clientY);
    updateLoupe(e.clientX, e.clientY, nx, ny);

    if (dragState.type === 'brush') {
      setDraftStroke((prev) => {
        if (!prev) return prev;
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(nx - last.x, ny - last.y) < 0.004) return prev;
        return { ...prev, points: [...prev.points, { x: nx, y: ny }] };
      });
      return;
    }

    if (dragState.type === 'create' || dragState.type === 'crop') {
      const x = Math.min(dragState.startX, nx);
      const y = Math.min(dragState.startY, ny);
      const width = Math.abs(nx - dragState.startX);
      const height = Math.abs(ny - dragState.startY);
      setDraftRect({ x, y, width, height });
    } else if (dragState.type === 'move' && dragState.origBox && dragState.boxId) {
      const dx = nx - dragState.startX;
      const dy = ny - dragState.startY;
      const newX = Math.max(0, Math.min(1 - dragState.origBox.width, dragState.origBox.x + dx));
      const newY = Math.max(0, Math.min(1 - dragState.origBox.height, dragState.origBox.y + dy));
      onChangeBoxes(
        boxes.map((b) => (b.id === dragState.boxId ? { ...b, x: newX, y: newY } : b))
      );
    } else if (dragState.type === 'resize' && dragState.origBox && dragState.boxId) {
      const newW = Math.max(0.03, Math.min(1 - dragState.origBox.x, nx - dragState.origBox.x));
      const newH = Math.max(0.03, Math.min(1 - dragState.origBox.y, ny - dragState.origBox.y));
      onChangeBoxes(
        boxes.map((b) =>
          b.id === dragState.boxId ? { ...b, width: newW, height: newH } : b
        )
      );
    }
  };

  const handlePointerUp = (e?: React.PointerEvent) => {
    if (e) {
      pointersRef.current.delete(e.pointerId);
    }
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    setLoupeState(null);

    if (!dragState) return;
    if (dragState.type === 'brush' && draftStroke && draftStroke.points.length >= 1) {
      triggerLightHaptic();
      onChangeStrokes?.([...strokes, draftStroke]);
    } else if (
      dragState.type === 'create' &&
      draftRect &&
      draftRect.width > 0.015 &&
      draftRect.height > 0.015
    ) {
      triggerLightHaptic();
      const newBox: RedactionBox = {
        id: `box-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: draftRect.x,
        y: draftRect.y,
        width: draftRect.width,
        height: draftRect.height,
        mode: activeMode,
        color: activeColor,
        source: 'manual',
      };
      onChangeBoxes([...boxes, newBox]);
      onSelectBox?.(newBox.id);
    } else if (
      dragState.type === 'crop' &&
      draftRect &&
      draftRect.width > 0.05 &&
      draftRect.height > 0.05
    ) {
      triggerLightHaptic();
      onChangeCropRect?.(draftRect);
    }
    setDragState(null);
    setDraftRect(null);
    setDraftStroke(null);
  };

  return (
    <div className="relative w-full">
      <div
        ref={containerRef}
        className="relative w-full overflow-hidden rounded-2xl titanium-card flex items-center justify-center min-h-[220px] max-h-[44vh] select-none touch-none"
      >
      <div
        className="relative inline-block transition-transform duration-75"
        style={{
          transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom})`,
          transformOrigin: 'center center',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <canvas
          ref={protectedCanvasRef}
          className="block max-w-full max-h-[42vh] w-auto h-auto rounded-lg"
        />

        {/* Before / After Luminous Split Beam */}
        {showBeforeAfter && (
          <>
            <div
              className="absolute inset-0 overflow-hidden rounded-lg pointer-events-none"
              style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
            >
              <canvas
                ref={originalCanvasRef}
                className="block w-full h-full object-contain"
              />
            </div>
            <div className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-obsidian/90 border border-solar/60 text-[10px] font-bold text-solar-bright pointer-events-none z-20">
              {t('common.original')}
            </div>
            <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-obsidian/90 border border-emeraldbrand/60 text-[10px] font-bold text-emeraldbrand-bright pointer-events-none z-20">
              {t('common.protected')}
            </div>
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-gradient-to-b from-luminous-bright via-emeraldbrand-bright to-luminous-bright pointer-events-none z-20 shadow-[0_0_14px_rgba(42,245,181,0.9)]"
              style={{ left: `${splitPos}%` }}
            >
              <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full btn-primary-2027 flex items-center justify-center shadow-lg">
                <MoveHorizontal className="w-4 h-4" />
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={splitPos}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (Math.abs(next - 50) <= 1 && splitPos !== 50) triggerLightHaptic();
                setSplitPos(next);
              }}
              aria-label="Before and After comparison slider"
              className="absolute inset-x-4 bottom-3 z-30 accent-emerald-400 cursor-ew-resize"
              onPointerDown={(e) => e.stopPropagation()}
            />
          </>
        )}

        {/* Suggested OCR / QR / Face HUD Corner Brackets Overlay */}
        {!showBeforeAfter &&
          suggestedBoxes.map((s, idx) => {
            const isVision = s.source === 'vision';
            const alignRight = isVision || idx % 2 === 1;
            return (
              <button
                key={s.id}
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  triggerLightHaptic();
                  onToggleSuggestedBox?.(s.id);
                }}
                style={{
                  left: `${s.x * 100}%`,
                  top: `${s.y * 100}%`,
                  width: `${s.width * 100}%`,
                  height: `${s.height * 100}%`,
                }}
                className={`absolute rounded-sm border-[1.5px] border-dashed transition-all z-10 ${
                  s.selected
                    ? isVision
                      ? 'border-luminous-bright bg-luminous/20 shadow-[0_0_12px_rgba(56,189,248,0.4)]'
                      : 'border-solar-bright bg-solar/15 shadow-[0_0_10px_rgba(251,191,36,0.3)]'
                    : 'border-slate-400/60 bg-slate-900/20 opacity-60'
                }`}
                aria-label={`Suggested region ${s.label || 'sensitive'}`}
              >
                {s.label && (
                  <span
                    className={`absolute -top-3.5 ${alignRight ? 'right-0' : 'left-0'} text-[8px] leading-none font-extrabold px-1 py-0.5 rounded whitespace-nowrap pointer-events-none border backdrop-blur-sm ${
                      s.selected
                        ? isVision
                          ? 'bg-obsidian/92 text-luminous-bright border-luminous-bright/70'
                          : 'bg-obsidian/92 text-solar-bright border-solar-bright/70'
                        : 'bg-obsidian/85 text-slate-300 border-borderdark'
                    }`}
                  >
                    {s.selected ? `✓ ${s.label}` : s.label}
                  </span>
                )}
              </button>
            );
          })}

        {/* Interactive Handles for Existing Boxes */}
        {!showBeforeAfter &&
          interactionMode === 'draw' &&
          boxes.map((box) => {
            const isSelected = selectedBoxId === box.id;
            return (
              <div
                key={box.id}
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.width * 100}%`,
                  height: `${box.height * 100}%`,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  onSelectBox?.(box.id);
                  const { nx, ny } = getNormalizedPoint(e.clientX, e.clientY);
                  setDragState({
                    type: 'move',
                    startX: nx,
                    startY: ny,
                    boxId: box.id,
                    origBox: { ...box },
                  });
                  updateLoupe(e.clientX, e.clientY, nx, ny);
                }}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                className={`absolute cursor-move rounded-sm transition-colors ${
                  isSelected
                    ? 'ring-2 ring-emeraldbrand-bright bg-emeraldbrand/10'
                    : 'ring-1 ring-luminous-bright/40 hover:ring-emeraldbrand'
                }`}
              >
                {isSelected && box.label && (
                  <span className="absolute -top-5 left-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-obsidian/90 text-emeraldbrand-bright border border-emeraldbrand/40 whitespace-nowrap pointer-events-none">
                    {box.label}
                  </span>
                )}
                {isSelected && (
                  <>
                    <button
                      type="button"
                      aria-label="Delete redaction box"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        triggerLightHaptic();
                        onChangeBoxes(boxes.filter((b) => b.id !== box.id));
                        onSelectBox?.(null);
                      }}
                      className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-red-500 text-white flex items-center justify-center shadow-md z-20"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        const { nx, ny } = getNormalizedPoint(e.clientX, e.clientY);
                        setDragState({
                          type: 'resize',
                          startX: nx,
                          startY: ny,
                          boxId: box.id,
                          origBox: { ...box },
                        });
                        updateLoupe(e.clientX, e.clientY, nx, ny);
                      }}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      className="absolute -bottom-2 -right-2 w-5 h-5 rounded-full bg-emeraldbrand-bright border-2 border-obsidian cursor-nwse-resize z-20"
                    />
                  </>
                )}
              </div>
            );
          })}

        {/* Draft Drawing Box */}
        {draftRect && (
          <div
            style={{
              left: `${draftRect.x * 100}%`,
              top: `${draftRect.y * 100}%`,
              width: `${draftRect.width * 100}%`,
              height: `${draftRect.height * 100}%`,
            }}
            className={`absolute pointer-events-none border-2 ${
              interactionMode === 'crop'
                ? 'border-solar-bright bg-solar/15'
                : 'border-emeraldbrand-bright bg-emeraldbrand/20 shadow-[0_0_12px_rgba(0,229,153,0.35)]'
            }`}
          />
        )}

        {/* Active Crop Selection */}
        {interactionMode === 'crop' && cropRect && !draftRect && (
          <div
            style={{
              left: `${cropRect.x * 100}%`,
              top: `${cropRect.y * 100}%`,
              width: `${cropRect.width * 100}%`,
              height: `${cropRect.height * 100}%`,
            }}
            className="absolute pointer-events-none border-2 border-dashed border-solar-bright bg-solar/10"
          />
        )}
      </div>
      </div>

      {/* 2.5x Precision Magnifier Loupe Floating Glass Ring */}
      {loupeState && !showBeforeAfter && (
        <div
          style={{
            left: `${loupeState.containerX - 48}px`,
            top: `${loupeState.containerY - 48}px`,
          }}
          className="absolute z-40 w-24 h-24 rounded-full pointer-events-none overflow-hidden border-2 border-emeraldbrand-bright shadow-[0_0_0_3px_rgba(56,189,248,0.32),0_16px_32px_rgba(0,0,0,0.82)]"
        >
          <canvas ref={loupeCanvasRef} className="w-full h-full block" />
          {/* Precision Crosshair */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-4 h-[1.5px] bg-emeraldbrand-bright/90" />
            <div className="absolute h-4 w-[1.5px] bg-emeraldbrand-bright/90" />
          </div>
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.2 rounded-full bg-obsidian/90 text-[8px] font-black text-luminous-bright border border-luminous-bright/40">
            2.5×
          </span>
        </div>
      )}
    </div>
  );
};

import {
  AnnotationItem,
  AspectRatioPreset,
  Camera3DStyle,
  CaptionItem,
  EditProject,
  ShadowStyle,
  WindowChromeStyle,
  ZoomSegment,
} from '../shared/edit-project';
import {
  CameraState,
  CursorSample,
  InteractionEvent,
} from '../shared/types';
import {
  brandAssetCacheKey,
  getCachedImage,
  wallpaperCacheKey,
} from './asset-cache';
import {
  clampCameraCenter,
  computeSourceCrop,
} from './camera-engine';
import { drawCanvasBackground } from './card-renderer';
import {
  EvaluatedCinematicPose,
  evaluateCinematicCamera,
} from './cinematic-choreographer';
import {
  Quad,
  projectQuadUv,
  unprojectQuadPoint,
} from './perspective';
import { renderCinematicPlane } from './webgl-3d-renderer';

export type FrameSource = HTMLVideoElement | HTMLCanvasElement | ImageBitmap;

const CURSOR_TRAIL_TTL_MS = 260;
const RIPPLE_DURATION_MS = 500;

let cachedPageCanvas: HTMLCanvasElement | null = null;
let static2dCacheKey = '';
let static2dCanvas: HTMLCanvasElement | null = null;

function getPageCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!cachedPageCanvas) {
    cachedPageCanvas = document.createElement('canvas');
  }
  if (cachedPageCanvas.width !== width || cachedPageCanvas.height !== height) {
    cachedPageCanvas.width = width;
    cachedPageCanvas.height = height;
  }
  return cachedPageCanvas;
}

function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function extractDisplayUrl(urlText?: string, sessionUrl?: string): string {
  if (urlText && urlText.trim()) return urlText.trim();
  if (sessionUrl && sessionUrl.trim()) {
    try {
      const parsed = new URL(sessionUrl);
      const path = parsed.pathname === '/' ? '' : parsed.pathname;
      return `${parsed.host}${path}`;
    } catch {
      return sessionUrl.trim();
    }
  }
  return 'app.wosix.studio';
}

function computeChromeBarHeight(refHeight: number, chrome?: WindowChromeStyle): number {
  if (!chrome?.enabled) return 0;
  return Math.max(24, Math.min(44, Math.round(refHeight * 0.056)));
}

function drawWindowChromeBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  barH: number,
  chrome: WindowChromeStyle,
  displayUrl: string
): void {
  const isLight = chrome.theme === 'light';
  ctx.save();

  // Frosted titlebar background
  ctx.fillStyle = isLight ? 'rgba(241, 245, 249, 0.96)' : 'rgba(24, 27, 36, 0.96)';
  ctx.fillRect(x, y, w, barH);

  // Subtle bottom divider
  ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.1)' : 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(x, y + barH - 1, w, 1);

  const midY = y + barH / 2;

  // macOS traffic lights
  if (chrome.showTrafficLights) {
    const dotR = Math.max(4, Math.min(6.5, barH * 0.165));
    const dotGap = dotR * 3.1;
    const startX = x + Math.max(14, barH * 0.48);
    const colors = ['#ff5f57', '#febc2e', '#28c840'];
    colors.forEach((color, idx) => {
      ctx.beginPath();
      ctx.arc(startX + idx * dotGap, midY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    });
  }

  // Simulated glass URL address bar
  if (chrome.showAddressBar) {
    const pillW = Math.min(w * 0.48, Math.max(150, w * 0.36));
    const pillH = Math.max(16, Math.round(barH * 0.62));
    const pillX = x + (w - pillW) / 2;
    const pillY = midY - pillH / 2;

    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.88)' : 'rgba(255, 255, 255, 0.08)';
    ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const fontSize = Math.max(10, Math.round(pillH * 0.52));
    ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillStyle = isLight ? '#475569' : '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(displayUrl, pillX + pillW / 2, midY + 0.5, pillW - 22);
  }

  ctx.restore();
}

function drawWindowShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cornerRadius: number,
  padding: number,
  shadow?: ShadowStyle
): void {
  if (shadow) {
    if (!shadow.enabled || shadow.opacity <= 0.001) return;
    const spread = Math.max(0, shadow.spread || 0);
    ctx.save();
    ctx.shadowColor = `rgba(2, 6, 23, ${Math.min(0.85, Math.max(0, shadow.opacity)).toFixed(3)})`;
    ctx.shadowBlur = Math.max(0, shadow.blur);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(0, shadow.offsetY);
    ctx.fillStyle = '#090d16';
    drawRoundedRectPath(
      ctx,
      x - spread,
      y - spread,
      w + spread * 2,
      h + spread * 2,
      cornerRadius + spread * 0.5
    );
    ctx.fill();
    ctx.restore();
    return;
  }

  // Legacy default shadow when shadow config is absent
  if (padding > 0) {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
    ctx.shadowBlur = Math.round(padding * 1.1);
    ctx.shadowOffsetY = Math.round(padding * 0.35);
    ctx.fillStyle = '#090d16';
    drawRoundedRectPath(ctx, x, y, w, h, cornerRadius);
    ctx.fill();
    ctx.restore();
  }
}

export function resolveCanvasDimensions(
  aspectRatio: AspectRatioPreset,
  baseWidth: number,
  baseHeight: number,
  maxWidth = 1920
): { width: number; height: number } {
  const safeW = Math.max(320, baseWidth || 1280);
  const safeH = Math.max(240, baseHeight || 720);
  let targetW = Math.min(maxWidth, safeW);
  let targetH = Math.round(targetW * (safeH / safeW));

  if (aspectRatio === '16:9') {
    targetW = Math.min(maxWidth, 1920);
    targetH = Math.round((targetW * 9) / 16);
  } else if (aspectRatio === '4:3') {
    targetW = Math.min(maxWidth, 1440);
    targetH = Math.round((targetW * 3) / 4);
  } else if (aspectRatio === '1:1') {
    targetW = Math.min(maxWidth, 1080);
    targetH = targetW;
  } else if (aspectRatio === '9:16') {
    targetH = Math.min(maxWidth, 1920);
    targetW = Math.round((targetH * 9) / 16);
  }

  return {
    width: Math.max(2, targetW - (targetW % 2)),
    height: Math.max(2, targetH - (targetH % 2)),
  };
}

/**
 * Deterministic camera evaluation at any sourceMs from declarative ZoomSegments.
 */
export function evaluateCameraAtSourceTime(
  zooms: ZoomSegment[],
  sourceMs: number
): CameraState {
  let bestWeight = 0;
  let activeSeg: ZoomSegment | null = null;

  for (const seg of zooms) {
    const rampMs =
      seg.springPreset === 'snappy' ? 220 : seg.springPreset === 'slow' ? 480 : 340;
    const enterStart = seg.startMs - rampMs;
    const exitEnd = seg.endMs + rampMs;
    if (sourceMs < enterStart || sourceMs > exitEnd) continue;

    let weight = 1;
    if (sourceMs < seg.startMs) {
      weight = smoothstep((sourceMs - enterStart) / rampMs);
    } else if (sourceMs > seg.endMs) {
      weight = 1 - smoothstep((sourceMs - seg.endMs) / rampMs);
    }

    if (weight > bestWeight) {
      bestWeight = weight;
      activeSeg = seg;
    }
  }

  if (!activeSeg || bestWeight <= 0.001) {
    return { x: 0.5, y: 0.5, scale: 1.0, targetX: 0.5, targetY: 0.5, targetScale: 1.0 };
  }

  const scale = 1.0 + (activeSeg.scale - 1.0) * bestWeight;
  const clampedTarget = clampCameraCenter(activeSeg.normX, activeSeg.normY, activeSeg.scale);
  const x = 0.5 + (clampedTarget.x - 0.5) * bestWeight;
  const y = 0.5 + (clampedTarget.y - 0.5) * bestWeight;
  const clamped = clampCameraCenter(x, y, scale);

  return {
    x: clamped.x,
    y: clamped.y,
    scale,
    targetX: clampedTarget.x,
    targetY: clampedTarget.y,
    targetScale: activeSeg.scale,
  };
}

function drawVectorCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pressed: boolean,
  scaleFactor: number
): void {
  const s = scaleFactor * (pressed ? 0.86 : 1.0);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.shadowColor = 'rgba(2, 6, 23, 0.48)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 1.5;
  ctx.shadowOffsetY = 2.5;

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 21);
  ctx.lineTo(5.6, 16.4);
  ctx.lineTo(9.4, 24.2);
  ctx.lineTo(12.6, 22.6);
  ctx.lineTo(8.8, 14.9);
  ctx.lineTo(15.6, 14.9);
  ctx.closePath();

  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2.1;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();
}

function drawPrivacyBlur(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  blurPx: number
): void {
  const rw = Math.max(8, Math.round(w));
  const rh = Math.max(8, Math.round(h));
  const rx = Math.round(x);
  const ry = Math.round(y);
  const blockSize = Math.max(6, Math.round(blurPx * 0.75));
  const smallW = Math.max(2, Math.ceil(rw / blockSize));
  const smallH = Math.max(2, Math.ceil(rh / blockSize));

  try {
    const tmp = document.createElement('canvas');
    tmp.width = smallW;
    tmp.height = smallH;
    const tctx = tmp.getContext('2d');
    if (tctx) {
      tctx.imageSmoothingEnabled = true;
      tctx.drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, smallW, smallH);
      ctx.save();
      drawRoundedRectPath(ctx, rx, ry, rw, rh, 6);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, smallW, smallH, rx, ry, rw, rh);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.restore();
      return;
    }
  } catch {
    // fallback frosted mask
  }

  ctx.save();
  drawRoundedRectPath(ctx, rx, ry, rw, rh, 6);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fill();
  ctx.restore();
}

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: AnnotationItem,
  mapPoint: (nx: number, ny: number) => { x: number; y: number }
): void {
  const tl = mapPoint(ann.normRect.x, ann.normRect.y);
  const br = mapPoint(
    ann.normRect.x + ann.normRect.width,
    ann.normRect.y + ann.normRect.height
  );
  const w = Math.max(12, br.x - tl.x);
  const h = Math.max(12, br.y - tl.y);
  const color = ann.color || '#f43f5e';

  if (ann.type === 'blur') {
    drawPrivacyBlur(ctx, tl.x, tl.y, w, h, ann.blurPx ?? 16);
    return;
  }

  if (ann.type === 'box') {
    ctx.save();
    drawRoundedRectPath(ctx, tl.x, tl.y, w, h, 8);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.stroke();
    if (ann.label) {
      ctx.shadowBlur = 0;
      ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(ann.label).width + 14;
      drawRoundedRectPath(ctx, tl.x, Math.max(4, tl.y - 24), tw, 20, 6);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.label, tl.x + 7, Math.max(14, tl.y - 14));
    }
    ctx.restore();
    return;
  }

  if (ann.type === 'arrow') {
    const startX = tl.x;
    const startY = tl.y;
    const endX = br.x;
    const endY = br.y;
    const angle = Math.atan2(endY - startY, endX - startX);
    const headLen = 14;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(endX, endY);
    ctx.lineTo(endX - headLen * Math.cos(angle - Math.PI / 6), endY - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(endX - headLen * Math.cos(angle + Math.PI / 6), endY - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  if (ann.type === 'badge') {
    const text = ann.label || 'Note';
    ctx.save();
    ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const tw = ctx.measureText(text).width + 18;
    drawRoundedRectPath(ctx, tl.x, tl.y, tw, 26, 13);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, tl.x + tw / 2, tl.y + 13);
    ctx.restore();
  }
}

function drawCaptionBar(
  ctx: CanvasRenderingContext2D,
  caption: CaptionItem,
  outWidth: number,
  outHeight: number
): void {
  const fontSize = caption.fontSize ?? Math.max(16, Math.round(outHeight * 0.026));
  ctx.save();
  ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif`;
  const metrics = ctx.measureText(caption.text);
  const padX = Math.round(fontSize * 1.15);
  const padY = Math.round(fontSize * 0.55);
  const boxW = Math.min(outWidth - 48, Math.ceil(metrics.width) + padX * 2);
  const boxH = fontSize + padY * 2;
  const boxX = (outWidth - boxW) / 2;
  const margin = Math.max(20, Math.round(outHeight * 0.04));
  const boxY = caption.position === 'top' ? margin : outHeight - boxH - margin;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = 16;
  drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, boxH / 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(caption.text, outWidth / 2, boxY + boxH / 2 + 1, boxW - padX * 1.5);
  ctx.restore();
}

interface OverlayDrawContext {
  mapPoint: (nx: number, ny: number) => { x: number; y: number };
  refWidth: number;
  refHeight: number;
}

function drawPageAnnotations(
  ctx: CanvasRenderingContext2D,
  project: EditProject,
  sourceMs: number,
  overlays: OverlayDrawContext
): void {
  const activeAnns = project.annotations.filter(
    (a) => sourceMs >= a.startMs && sourceMs <= a.endMs
  );
  for (const ann of activeAnns.filter((a) => a.type === 'blur')) {
    drawAnnotation(ctx, ann, overlays.mapPoint);
  }
  for (const ann of activeAnns.filter((a) => a.type !== 'blur')) {
    drawAnnotation(ctx, ann, overlays.mapPoint);
  }
}

function drawRipplesAndCursor(
  ctx: CanvasRenderingContext2D,
  project: EditProject,
  sessionEvents: InteractionEvent[],
  cursorTrack: CursorSample[],
  sourceMs: number,
  overlays: OverlayDrawContext
): void {
  const { style } = project;
  const { mapPoint, refWidth, refHeight } = overlays;

  // Click Ripples
  if (style.showRipple) {
    for (const ev of sessionEvents) {
      if (ev.type !== 'click') continue;
      const age = sourceMs - ev.timestampMs;
      if (age < 0 || age > RIPPLE_DURATION_MS) continue;
      const progress = age / RIPPLE_DURATION_MS;
      const eased = 1 - Math.pow(1 - progress, 3);
      const alpha = 1 - progress;
      const pt = mapPoint(ev.normX, ev.normY);
      const r = 6 + eased * Math.max(22, Math.min(refWidth, refHeight) * 0.045);

      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(244, 63, 94, ${(alpha * 0.92).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, 4 * (1 - progress * 0.5));
      ctx.stroke();
      ctx.restore();
    }
  }

  // Cursor Trail & Vector Cursor from cursorTrack (binary search O(log N))
  if (cursorTrack.length > 0 && (style.showCursor || style.showCursorTrail)) {
    let lo = 0;
    let hi = cursorTrack.length - 1;
    let endIdx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (cursorTrack[mid].timestampMs <= sourceMs) {
        endIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (endIdx >= 0) {
      if (style.showCursorTrail) {
        let startIdx = endIdx;
        while (
          startIdx > 0 &&
          sourceMs - cursorTrack[startIdx - 1].timestampMs <= CURSOR_TRAIL_TTL_MS
        ) {
          startIdx--;
        }
        if (endIdx - startIdx >= 1) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (let i = startIdx + 1; i <= endIdx; i++) {
            const prev = cursorTrack[i - 1];
            const curr = cursorTrack[i];
            const ageRatio = 1 - (sourceMs - curr.timestampMs) / CURSOR_TRAIL_TTL_MS;
            const p1 = mapPoint(prev.normX, prev.normY);
            const p2 = mapPoint(curr.normX, curr.normY);
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = `rgba(129, 140, 248, ${(ageRatio * 0.58).toFixed(3)})`;
            ctx.lineWidth = Math.max(1.5, ageRatio * 7.5);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      if (style.showCursor) {
        const latest = cursorTrack[endIdx];
        const pt = mapPoint(latest.normX, latest.normY);
        const baseScale = Math.max(0.85, Math.min(1.5, refHeight / 900)) * (style.cursorScale || 1);
        drawVectorCursor(ctx, pt.x, pt.y, Boolean(latest.pressed), baseScale);
      }
    }
  }
}

function drawCaptionsAndWatermark(
  ctx: CanvasRenderingContext2D,
  project: EditProject,
  sourceMs: number,
  outWidth: number,
  outHeight: number
): void {
  const { style } = project;

  // Active Captions: at most 1 winning caption per position (manual priority > most recent startMs)
  const activeCaptions = project.captions.filter(
    (c) => sourceMs >= c.startMs && sourceMs <= c.endMs && c.text.trim().length > 0
  );
  const winners = new Map<'bottom' | 'top', CaptionItem>();
  for (const cap of activeCaptions) {
    const pos: 'bottom' | 'top' = cap.position === 'top' ? 'top' : 'bottom';
    const existing = winners.get(pos);
    if (!existing) {
      winners.set(pos, cap);
      continue;
    }
    const capManual = cap.aiGenerated !== true;
    const existingManual = existing.aiGenerated !== true;
    if (capManual && !existingManual) {
      winners.set(pos, cap);
    } else if (capManual === existingManual && cap.startMs >= existing.startMs) {
      winners.set(pos, cap);
    }
  }
  for (const cap of winners.values()) {
    drawCaptionBar(ctx, cap, outWidth, outHeight);
  }

  // Optional Brand Watermark
  if (style.watermarkText && style.watermarkText.trim()) {
    ctx.save();
    const wmSize = Math.max(12, Math.round(outHeight * 0.018));
    ctx.font = `600 ${wmSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillStyle = 'rgba(248, 250, 252, 0.42)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(style.watermarkText.trim(), outWidth - 18, outHeight - 12);
    ctx.restore();
  }
}

export interface ProjectRenderMeta {
  destX: number;
  destY: number;
  destW: number;
  destH: number;
  contentRect: { x: number; y: number; width: number; height: number };
  crop: { sx: number; sy: number; sw: number; sh: number };
  is3d?: boolean;
  quad?: Quad;
  uvRect?: { u0: number; v0: number; u1: number; v1: number };
  /** Fraction of 3D plane height occupied by top window chrome bar (0 when disabled) */
  chromeTopRatio?: number;
}

export function unprojectCanvasToNorm(
  meta: ProjectRenderMeta,
  x: number,
  y: number
): { nx: number; ny: number } | null {
  if (!meta.is3d || !meta.quad || !meta.uvRect) return null;
  const uv = unprojectQuadPoint(meta.quad, x, y);
  if (!uv) return null;
  const nx = meta.uvRect.u0 + uv.u * (meta.uvRect.u1 - meta.uvRect.u0);
  const texV = meta.uvRect.v0 + uv.v * (meta.uvRect.v1 - meta.uvRect.v0);
  const topRatio = meta.chromeTopRatio ?? 0;
  const ny = topRatio > 0 ? (texV - topRatio) / Math.max(1e-6, 1 - topRatio) : texV;
  return {
    nx: Math.min(1, Math.max(0, nx)),
    ny: Math.min(1, Math.max(0, ny)),
  };
}

export function projectNormToCanvas(
  meta: ProjectRenderMeta,
  nx: number,
  ny: number
): { x: number; y: number } | null {
  if (!meta.is3d || !meta.quad || !meta.uvRect) return null;
  const du = meta.uvRect.u1 - meta.uvRect.u0;
  const dv = meta.uvRect.v1 - meta.uvRect.v0;
  if (Math.abs(du) < 1e-9 || Math.abs(dv) < 1e-9) return null;
  const clampedNx = Math.min(1, Math.max(0, nx));
  const clampedNy = Math.min(1, Math.max(0, ny));
  const topRatio = meta.chromeTopRatio ?? 0;
  const texV = topRatio + clampedNy * (1 - topRatio);
  const u = (clampedNx - meta.uvRect.u0) / du;
  const v = (texV - meta.uvRect.v0) / dv;
  return projectQuadUv(meta.quad, u, v);
}

function renderCinematicFrame(
  ctx: CanvasRenderingContext2D,
  source: FrameSource,
  project: EditProject,
  sourceMs: number,
  events: InteractionEvent[],
  cursorTrack: CursorSample[],
  contentRect: { x: number; y: number; width: number; height: number },
  camera: CameraState,
  camera3d: Camera3DStyle,
  evaluatedPose: EvaluatedCinematicPose,
  sessionUrl?: string
): ProjectRenderMeta | null {
  const outWidth = ctx.canvas.width;
  const outHeight = ctx.canvas.height;
  if (contentRect.width <= 0 || contentRect.height <= 0) return null;

  const chrome = project.style.windowChrome;
  const showChromeIn3d = Boolean(chrome?.enabled && !camera3d.fullBleed);

  const videoPlaneW = Math.min(2560, Math.max(2, Math.round(contentRect.width)));
  const videoPlaneH = Math.max(2, Math.round((videoPlaneW * contentRect.height) / contentRect.width));
  const chromeBarH = showChromeIn3d ? computeChromeBarHeight(videoPlaneH, chrome) : 0;
  const planeW = videoPlaneW;
  const planeH = videoPlaneH + chromeBarH;

  const pageCanvas = getPageCanvas(planeW, planeH);
  if (!pageCanvas) return null;

  const pageCtx = pageCanvas.getContext('2d');
  if (!pageCtx) return null;

  pageCtx.clearRect(0, 0, planeW, planeH);
  pageCtx.imageSmoothingEnabled = true;
  pageCtx.imageSmoothingQuality = 'high';

  if (showChromeIn3d && chrome && chromeBarH > 0) {
    drawWindowChromeBar(
      pageCtx,
      0,
      0,
      planeW,
      chromeBarH,
      chrome,
      extractDisplayUrl(chrome.urlText, sessionUrl)
    );
  }

  pageCtx.drawImage(
    source,
    contentRect.x,
    contentRect.y,
    contentRect.width,
    contentRect.height,
    0,
    chromeBarH,
    videoPlaneW,
    videoPlaneH
  );

  drawPageAnnotations(pageCtx, project, sourceMs, {
    mapPoint: (nx, ny) => ({ x: nx * videoPlaneW, y: chromeBarH + ny * videoPlaneH }),
    refWidth: videoPlaneW,
    refHeight: videoPlaneH,
  });

  const chromeTopRatio = chromeBarH / Math.max(1, planeH);
  const adjustedCamera: CameraState =
    chromeTopRatio > 0
      ? {
          ...camera,
          y: chromeTopRatio + camera.y * (1 - chromeTopRatio),
        }
      : camera;
  const adjustedPose =
    chromeTopRatio > 0
      ? {
          ...evaluatedPose,
          focusNormY: chromeTopRatio + evaluatedPose.focusNormY * (1 - chromeTopRatio),
        }
      : evaluatedPose;

  const result = renderCinematicPlane(
    ctx,
    pageCanvas,
    adjustedCamera,
    camera3d,
    project.style.padding,
    adjustedPose
  );
  if (!result) return null;

  const { quad, uvRect } = result;
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const crop = {
    sx: contentRect.x + uvRect.u0 * contentRect.width,
    sy: contentRect.y + uvRect.v0 * contentRect.height,
    sw: Math.max(1, (uvRect.u1 - uvRect.u0) * contentRect.width),
    sh: Math.max(1, (uvRect.v1 - uvRect.v0) * contentRect.height),
  };

  const meta: ProjectRenderMeta = {
    destX: minX,
    destY: minY,
    destW: maxX - minX,
    destH: maxY - minY,
    contentRect,
    crop,
    is3d: true,
    quad,
    uvRect,
    chromeTopRatio,
  };

  // 光标与点击波纹在屏幕空间清晰绘制，并裁剪在 3D 四边形内
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(quad[0].x, quad[0].y);
  ctx.lineTo(quad[1].x, quad[1].y);
  ctx.lineTo(quad[2].x, quad[2].y);
  ctx.lineTo(quad[3].x, quad[3].y);
  ctx.closePath();
  ctx.clip();

  drawRipplesAndCursor(ctx, project, events, cursorTrack, sourceMs, {
    mapPoint: (nx, ny) => projectNormToCanvas(meta, nx, ny) ?? { x: -9999, y: -9999 },
    refWidth: outWidth,
    refHeight: outHeight,
  });
  ctx.restore();

  return meta;
}

export function renderProjectFrame(
  ctx: CanvasRenderingContext2D,
  source: FrameSource,
  srcWidth: number,
  srcHeight: number,
  project: EditProject,
  sourceMs: number,
  events: InteractionEvent[],
  cursorTrack: CursorSample[],
  sessionUrl?: string
): ProjectRenderMeta | null {
  const outWidth = ctx.canvas.width;
  const outHeight = ctx.canvas.height;
  if (srcWidth <= 0 || srcHeight <= 0 || outWidth <= 0 || outHeight <= 0) {
    return null;
  }

  const style = project.style;
  const contentRect = { x: 0, y: 0, width: srcWidth, height: srcHeight };
  const camera = evaluateCameraAtSourceTime(project.zooms, sourceMs);
  const crop = computeSourceCrop(srcWidth, srcHeight, camera, contentRect);

  const padding = Math.max(0, Math.min(style.padding, Math.floor(Math.min(outWidth, outHeight) * 0.14)));

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const camera3d = style.camera3d;
  if (camera3d?.enabled) {
    const evaluatedPose = evaluateCinematicCamera({
      style: camera3d,
      zooms: project.zooms,
      cursorTrack,
      sourceMs,
      sourceDurationMs: project.sourceDurationMs,
    });
    // 当处于平面状态（blend <= 0.002）时直接跳过 WebGL，走高速高清 2D 管线
    if (!evaluatedPose.isFlat) {
      drawCanvasBackground(ctx, style, outWidth, outHeight);
      const meta3d = renderCinematicFrame(
        ctx,
        source,
        project,
        sourceMs,
        events,
        cursorTrack,
        contentRect,
        camera,
        camera3d,
        evaluatedPose,
        sessionUrl
      );
      if (meta3d) {
        drawCaptionsAndWatermark(ctx, project, sourceMs, outWidth, outHeight);
        ctx.restore();
        return meta3d;
      }
      // Fall back silently to 2D pipeline if WebGL2 unavailable
    }
  }

  const maxW = Math.max(10, outWidth - padding * 2);
  const maxH = Math.max(10, outHeight - padding * 2);
  const chrome = style.windowChrome;
  const chromeEnabled = Boolean(chrome?.enabled);
  const chromeBarH = chromeEnabled ? computeChromeBarHeight(maxH, chrome) : 0;

  const availVideoH = Math.max(10, maxH - chromeBarH);
  const contentAspect = contentRect.width / contentRect.height;
  let destW = maxW;
  let destH = availVideoH;
  if (maxW / availVideoH > contentAspect) {
    destH = availVideoH;
    destW = availVideoH * contentAspect;
  } else {
    destW = maxW;
    destH = maxW / contentAspect;
  }

  const winW = destW;
  const winH = destH + chromeBarH;
  const winX = (outWidth - winW) / 2;
  const winY = (outHeight - winH) / 2;
  const destX = winX;
  const destY = winY + chromeBarH;
  const cornerRadius = padding > 0 || chromeEnabled ? Math.max(0, style.borderRadius) : 0;

  // 1-slot offscreen cache for static 2D backdrop + shadow + macOS chrome bar (avoids per-frame shadowBlur)
  const displayUrl = chromeEnabled && chrome ? extractDisplayUrl(chrome.urlText, sessionUrl) : '';
  const bg = style.background;
  const bgImgLoaded =
    bg?.type === 'wallpaper' && bg.wallpaperId
      ? Boolean(getCachedImage(wallpaperCacheKey(bg.wallpaperId)))
      : bg?.type === 'custom-image' && bg.customImageKey
        ? Boolean(getCachedImage(brandAssetCacheKey(bg.customImageKey)))
        : true;
  const nextStaticKey = [
    outWidth,
    outHeight,
    style.backgroundGradient.join(','),
    bg?.type ?? 'gradient',
    bg?.wallpaperId ?? '',
    bg?.customImageKey ?? '',
    bg?.blurPx ?? 0,
    bg?.dimOpacity ?? 0,
    bgImgLoaded ? '1' : '0',
    padding,
    cornerRadius,
    Math.round(winX),
    Math.round(winY),
    Math.round(winW),
    Math.round(winH),
    chromeEnabled
      ? `${chrome?.theme}|${chrome?.showTrafficLights}|${chrome?.showAddressBar}|${displayUrl}|${chrome?.borderOpacity ?? 0.25}`
      : 'nochrome',
    style.shadow
      ? `${style.shadow.enabled}|${style.shadow.blur}|${style.shadow.offsetY}|${style.shadow.opacity}|${style.shadow.spread}`
      : 'defshadow',
  ].join('#');

  let drewFromStaticCache = false;
  if (typeof document !== 'undefined') {
    if (!static2dCanvas) {
      static2dCanvas = document.createElement('canvas');
    }
    if (static2dCanvas.width !== outWidth || static2dCanvas.height !== outHeight) {
      static2dCanvas.width = outWidth;
      static2dCanvas.height = outHeight;
      static2dCacheKey = '';
    }
    if (static2dCacheKey !== nextStaticKey) {
      const sctx = static2dCanvas.getContext('2d');
      if (sctx) {
        sctx.clearRect(0, 0, outWidth, outHeight);
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        drawCanvasBackground(sctx, style, outWidth, outHeight);
        drawWindowShadow(sctx, winX, winY, winW, winH, cornerRadius, padding, style.shadow);
        if (chromeEnabled && chrome && chromeBarH > 0) {
          sctx.save();
          if (cornerRadius > 0) {
            drawRoundedRectPath(sctx, winX, winY, winW, winH, cornerRadius);
            sctx.clip();
          }
          drawWindowChromeBar(sctx, winX, winY, winW, chromeBarH, chrome, displayUrl);
          sctx.restore();
        }
        static2dCacheKey = nextStaticKey;
      }
    }
    if (static2dCacheKey === nextStaticKey) {
      ctx.drawImage(static2dCanvas, 0, 0);
      drewFromStaticCache = true;
    }
  }

  if (!drewFromStaticCache) {
    drawCanvasBackground(ctx, style, outWidth, outHeight);
    drawWindowShadow(ctx, winX, winY, winW, winH, cornerRadius, padding, style.shadow);
  }

  // Clip entire window (chrome bar + video viewport) to rounded rect
  ctx.save();
  if (cornerRadius > 0) {
    drawRoundedRectPath(ctx, winX, winY, winW, winH, cornerRadius);
    ctx.clip();
  }

  if (!drewFromStaticCache && chromeEnabled && chrome && chromeBarH > 0) {
    drawWindowChromeBar(ctx, winX, winY, winW, chromeBarH, chrome, displayUrl);
  }

  // Draw cropped & zoomed video inside viewport (below chrome bar)
  ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, destX, destY, destW, destH);

  const mapPoint = (nx: number, ny: number): { x: number; y: number } => {
    const px = contentRect.x + nx * contentRect.width;
    const py = contentRect.y + ny * contentRect.height;
    const rx = (px - crop.sx) / crop.sw;
    const ry = (py - crop.sy) / crop.sh;
    return {
      x: destX + rx * destW,
      y: destY + ry * destH,
    };
  };

  const overlays: OverlayDrawContext = {
    mapPoint,
    refWidth: destW,
    refHeight: destH,
  };

  // 1. Annotations (blur masks first so boxes/arrows/cursor sit cleanly on top)
  drawPageAnnotations(ctx, project, sourceMs, overlays);

  // 2 & 3. Click Ripples, Cursor Trail & Vector Cursor
  drawRipplesAndCursor(ctx, project, events, cursorTrack, sourceMs, {
    mapPoint,
    refWidth: destW,
    refHeight: outHeight,
  });

  ctx.restore();

  // 1px highlight border around the window frame
  if (cornerRadius > 0 && (padding > 0 || chromeEnabled)) {
    const borderAlpha = chromeEnabled
      ? Math.min(0.6, Math.max(0, chrome?.borderOpacity ?? 0.25))
      : 0.25;
    if (borderAlpha > 0.005) {
      ctx.save();
      drawRoundedRectPath(ctx, winX, winY, winW, winH, cornerRadius);
      ctx.strokeStyle =
        chromeEnabled && chrome?.theme === 'light'
          ? `rgba(15, 23, 42, ${(borderAlpha * 0.45).toFixed(3)})`
          : `rgba(255, 255, 255, ${borderAlpha.toFixed(3)})`;
      ctx.lineWidth = chromeEnabled ? 1 : 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4 & 5. Active Captions & Optional Brand Watermark
  drawCaptionsAndWatermark(ctx, project, sourceMs, outWidth, outHeight);

  ctx.restore();

  return { destX, destY, destW, destH, contentRect, crop };
}

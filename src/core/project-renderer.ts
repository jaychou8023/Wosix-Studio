import {
  AnnotationItem,
  AspectRatioPreset,
  CaptionItem,
  EditProject,
  ZoomSegment,
} from '../shared/edit-project';
import {
  CameraState,
  CursorSample,
  InteractionEvent,
} from '../shared/types';
import {
  clampCameraCenter,
  computeContentRect,
  computeSourceCrop,
} from './camera-engine';

export type FrameSource = HTMLVideoElement | HTMLCanvasElement | ImageBitmap;

const CURSOR_TRAIL_TTL_MS = 260;
const RIPPLE_DURATION_MS = 500;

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

export interface ProjectRenderMeta {
  destX: number;
  destY: number;
  destW: number;
  destH: number;
  contentRect: { x: number; y: number; width: number; height: number };
  crop: { sx: number; sy: number; sw: number; sh: number };
}

export function renderProjectFrame(
  ctx: CanvasRenderingContext2D,
  source: FrameSource,
  srcWidth: number,
  srcHeight: number,
  project: EditProject,
  sourceMs: number,
  events: InteractionEvent[],
  cursorTrack: CursorSample[]
): ProjectRenderMeta | null {
  const outWidth = ctx.canvas.width;
  const outHeight = ctx.canvas.height;
  if (srcWidth <= 0 || srcHeight <= 0 || outWidth <= 0 || outHeight <= 0) {
    return null;
  }

  const style = project.style;
  const contentRect = computeContentRect(
    srcWidth,
    srcHeight,
    project.viewportWidth,
    project.viewportHeight
  );
  const camera = evaluateCameraAtSourceTime(project.zooms, sourceMs);
  const crop = computeSourceCrop(srcWidth, srcHeight, camera, contentRect);

  const padding = Math.max(0, Math.min(style.padding, Math.floor(Math.min(outWidth, outHeight) * 0.14)));

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const [c1, c2] = style.backgroundGradient;
  const grad = ctx.createLinearGradient(0, 0, outWidth, outHeight);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, outWidth, outHeight);

  const maxW = Math.max(10, outWidth - padding * 2);
  const maxH = Math.max(10, outHeight - padding * 2);
  const contentAspect = contentRect.width / contentRect.height;
  let destW = maxW;
  let destH = maxH;
  if (maxW / maxH > contentAspect) {
    destH = maxH;
    destW = maxH * contentAspect;
  } else {
    destW = maxW;
    destH = maxW / contentAspect;
  }
  const destX = (outWidth - destW) / 2;
  const destY = (outHeight - destH) / 2;
  const cornerRadius = padding > 0 ? Math.max(0, style.borderRadius) : 0;

  if (padding > 0) {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
    ctx.shadowBlur = Math.round(padding * 1.1);
    ctx.shadowOffsetY = Math.round(padding * 0.35);
    ctx.fillStyle = '#090d16';
    drawRoundedRectPath(ctx, destX, destY, destW, destH, cornerRadius);
    ctx.fill();
    ctx.restore();
  }

  // Draw cropped & zoomed video inside rounded viewport
  ctx.save();
  if (cornerRadius > 0) {
    drawRoundedRectPath(ctx, destX, destY, destW, destH, cornerRadius);
    ctx.clip();
  }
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

  // 1. Annotations (blur masks first so boxes/arrows/cursor sit cleanly on top)
  const activeAnns = project.annotations.filter(
    (a) => sourceMs >= a.startMs && sourceMs <= a.endMs
  );
  for (const ann of activeAnns.filter((a) => a.type === 'blur')) {
    drawAnnotation(ctx, ann, mapPoint);
  }
  for (const ann of activeAnns.filter((a) => a.type !== 'blur')) {
    drawAnnotation(ctx, ann, mapPoint);
  }

  // 2. Click Ripples
  if (style.showRipple) {
    for (const ev of events) {
      if (ev.type !== 'click') continue;
      const age = sourceMs - ev.timestampMs;
      if (age < 0 || age > RIPPLE_DURATION_MS) continue;
      const progress = age / RIPPLE_DURATION_MS;
      const eased = 1 - Math.pow(1 - progress, 3);
      const alpha = 1 - progress;
      const pt = mapPoint(ev.normX, ev.normY);
      const r = 6 + eased * Math.max(22, Math.min(destW, destH) * 0.045);

      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(244, 63, 94, ${(alpha * 0.92).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, 4 * (1 - progress * 0.5));
      ctx.stroke();
      ctx.restore();
    }
  }

  // 3. Cursor Trail & Vector Cursor from cursorTrack (binary search O(log N))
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
        const baseScale = Math.max(0.85, Math.min(1.5, outHeight / 900)) * (style.cursorScale || 1);
        drawVectorCursor(ctx, pt.x, pt.y, Boolean(latest.pressed), baseScale);
      }
    }
  }

  ctx.restore();

  if (padding > 0 && cornerRadius > 0) {
    ctx.save();
    drawRoundedRectPath(ctx, destX, destY, destW, destH, cornerRadius);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // 4. Active Captions
  const activeCaptions = project.captions.filter(
    (c) => sourceMs >= c.startMs && sourceMs <= c.endMs && c.text.trim().length > 0
  );
  for (const cap of activeCaptions) {
    drawCaptionBar(ctx, cap, outWidth, outHeight);
  }

  // 5. Optional Brand Watermark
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

  ctx.restore();

  return { destX, destY, destW, destH, contentRect, crop };
}

import { CameraState, CompositorOverlays, RecordingConfig } from '../shared/types';
import { computeContentRect, computeSourceCrop } from './camera-engine';

export { computeContentRect };
export type VideoFrameSource = HTMLVideoElement | HTMLCanvasElement | ImageBitmap;

const CURSOR_TRAIL_TTL_MS = 380;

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

export function renderCompositedFrame(
  ctx: CanvasRenderingContext2D,
  source: VideoFrameSource,
  srcWidth: number,
  srcHeight: number,
  outWidth: number,
  outHeight: number,
  camera: CameraState,
  overlays: CompositorOverlays,
  config: RecordingConfig
): void {
  if (srcWidth <= 0 || srcHeight <= 0 || outWidth <= 0 || outHeight <= 0) {
    return;
  }

  const contentRect = computeContentRect(
    srcWidth,
    srcHeight,
    overlays.viewportWidth,
    overlays.viewportHeight
  );
  const padding = Math.max(0, Math.min(config.framePadding, Math.floor(outHeight * 0.12)));
  const crop = computeSourceCrop(srcWidth, srcHeight, camera, contentRect);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let destX = 0;
  let destY = 0;
  let destW = outWidth;
  let destH = outHeight;

  if (padding > 0) {
    const [c1, c2] = config.backgroundGradient;
    const grad = ctx.createLinearGradient(0, 0, outWidth, outHeight);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outWidth, outHeight);

    const maxW = outWidth - padding * 2;
    const maxH = outHeight - padding * 2;
    const contentAspect = contentRect.width / contentRect.height;
    if (maxW / maxH > contentAspect) {
      destH = maxH;
      destW = maxH * contentAspect;
    } else {
      destW = maxW;
      destH = maxW / contentAspect;
    }
    destX = (outWidth - destW) / 2;
    destY = (outHeight - destH) / 2;

    const cornerRadius = Math.max(10, Math.round(padding * 0.55));

    // Soft window drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
    ctx.shadowBlur = Math.round(padding * 1.1);
    ctx.shadowOffsetY = Math.round(padding * 0.35);
    ctx.fillStyle = '#090d16';
    drawRoundedRectPath(ctx, destX, destY, destW, destH, cornerRadius);
    ctx.fill();
    ctx.restore();

    // Clip video to rounded frame
    ctx.save();
    drawRoundedRectPath(ctx, destX, destY, destW, destH, cornerRadius);
    ctx.clip();
    ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, destX, destY, destW, destH);
    ctx.restore();

    // Crisp subtle glass border
    ctx.save();
    drawRoundedRectPath(ctx, destX, destY, destW, destH, cornerRadius);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outWidth, outHeight);
  }

  // Pixel-accurate mapping from webpage normalized coords [0..1] -> destination canvas coords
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

  // Clip overlays inside video viewport
  ctx.save();
  if (padding > 0) {
    drawRoundedRectPath(ctx, destX, destY, destW, destH, Math.max(10, Math.round(padding * 0.55)));
    ctx.clip();
  }

  // 1. Focus Ring
  if (overlays.focusRing) {
    const { normRect, kind } = overlays.focusRing;
    const tl = mapPoint(normRect.x, normRect.y);
    const br = mapPoint(normRect.x + normRect.width, normRect.y + normRect.height);
    const rw = Math.max(12, br.x - tl.x);
    const rh = Math.max(12, br.y - tl.y);
    const pad = 4;
    const pulse = 0.75 + 0.25 * Math.sin(overlays.nowMs / 180);

    const strokeColor =
      kind === 'ai_focus'
        ? `rgba(129, 140, 248, ${pulse.toFixed(2)})`
        : kind === 'select'
          ? `rgba(56, 189, 248, ${pulse.toFixed(2)})`
          : `rgba(52, 211, 153, ${pulse.toFixed(2)})`;

    ctx.save();
    drawRoundedRectPath(ctx, tl.x - pad, tl.y - pad, rw + pad * 2, rh + pad * 2, 8);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 3;
    ctx.shadowColor = strokeColor;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();
  }

  // 2. Click Ripples
  for (const ripple of overlays.ripples) {
    const progress = Math.min(1, Math.max(0, (overlays.nowMs - ripple.startMs) / ripple.durationMs));
    const eased = 1 - Math.pow(1 - progress, 3);
    const alpha = Math.max(0, 1 - progress);
    const pt = mapPoint(ripple.normX, ripple.normY);
    const maxRadius = Math.max(24, Math.min(destW, destH) * 0.045);
    const r = 6 + eased * maxRadius;

    ctx.save();
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(244, 63, 94, ${(alpha * 0.92).toFixed(3)})`;
    ctx.lineWidth = Math.max(2, 4 * (1 - progress * 0.5));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(4, r * 0.45), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(251, 113, 133, ${(alpha * 0.35).toFixed(3)})`;
    ctx.fill();
    ctx.restore();
  }

  // 3. Cursor Movement Trail
  if (overlays.cursorTrail.length >= 2) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < overlays.cursorTrail.length; i++) {
      const prev = overlays.cursorTrail[i - 1];
      const curr = overlays.cursorTrail[i];
      const ageRatio = 1 - Math.min(1, Math.max(0, (overlays.nowMs - curr.timestampMs) / CURSOR_TRAIL_TTL_MS));
      if (ageRatio <= 0.02) continue;

      const p1 = mapPoint(prev.normX, prev.normY);
      const p2 = mapPoint(curr.normX, curr.normY);

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = `rgba(99, 102, 241, ${(ageRatio * 0.72).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, ageRatio * 9.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. HD Vector Mouse Cursor
  if (overlays.cursor && overlays.cursor.visible) {
    const pt = mapPoint(overlays.cursor.normX, overlays.cursor.normY);
    const cursorScale = Math.max(1.05, Math.min(1.85, outHeight / 760));
    drawVectorCursor(ctx, pt.x, pt.y, overlays.cursor.pressed, cursorScale);
  }

  ctx.restore();

  // 5. Bottom AI Step Caption Bar
  if (overlays.caption && overlays.caption.text) {
    const text = overlays.caption.text;
    const fontSize = Math.max(16, Math.round(outHeight * 0.026));
    ctx.save();
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif`;
    const metrics = ctx.measureText(text);
    const padX = Math.round(fontSize * 1.15);
    const padY = Math.round(fontSize * 0.55);
    const boxW = Math.min(outWidth - 48, Math.ceil(metrics.width) + padX * 2);
    const boxH = fontSize + padY * 2;
    const boxX = (outWidth - boxW) / 2;
    const boxY = outHeight - boxH - Math.max(22, Math.round(outHeight * 0.04));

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
    ctx.fillText(text, outWidth / 2, boxY + boxH / 2 + 1, boxW - padX * 1.5);
    ctx.restore();
  }

  ctx.restore();
}

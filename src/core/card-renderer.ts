import qrcode from 'qrcode-generator';
import { CanvasStyle, EditProject } from '../shared/edit-project';
import {
  brandAssetCacheKey,
  getCachedImage,
  getPreparedBackgroundCanvas,
  wallpaperCacheKey,
} from './asset-cache';

const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif';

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

function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}

function computeCardFadeAlpha(localMs: number, durationMs: number): number {
  const safeDur = Math.max(400, durationMs);
  const fadeMs = Math.min(420, safeDur * 0.22);
  if (localMs < fadeMs) {
    return easeOutCubic(localMs / fadeMs);
  }
  if (localMs > safeDur - fadeMs) {
    return easeOutCubic((safeDur - localMs) / fadeMs);
  }
  return 1;
}

/**
 * Shared canvas background renderer supporting:
 * - classic 2-stop gradient (default)
 * - built-in wallpaper WebP with object-fit: cover & cached Gaussian blur
 * - custom uploaded image from IndexedDB with object-fit: cover & cached Gaussian blur
 * - optional dim overlay for foreground legibility
 */
export function drawCanvasBackground(
  ctx: CanvasRenderingContext2D,
  style: CanvasStyle,
  outWidth: number,
  outHeight: number
): void {
  const bg = style.background;
  let drewImage = false;

  if (bg && (bg.type === 'wallpaper' || bg.type === 'custom-image')) {
    const key =
      bg.type === 'wallpaper' && bg.wallpaperId
        ? wallpaperCacheKey(bg.wallpaperId)
        : bg.type === 'custom-image' && bg.customImageKey
          ? brandAssetCacheKey(bg.customImageKey)
          : null;

    if (key) {
      const img = getCachedImage(key);
      if (img) {
        const prepared = getPreparedBackgroundCanvas(
          key,
          img,
          bg.blurPx ?? 0,
          outWidth,
          outHeight
        );
        if (prepared) {
          ctx.drawImage(prepared, 0, 0, outWidth, outHeight);
          drewImage = true;
        }
      }
    }
  }

  if (!drewImage) {
    const [c1, c2] = style.backgroundGradient;
    const grad = ctx.createLinearGradient(0, 0, outWidth, outHeight);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outWidth, outHeight);
  }

  const dim = Math.min(0.65, Math.max(0, bg?.dimOpacity ?? 0));
  if (dim > 0.001) {
    ctx.fillStyle = `rgba(2, 6, 23, ${dim.toFixed(3)})`;
    ctx.fillRect(0, 0, outWidth, outHeight);
  }
}

/**
 * Draws either a user-uploaded custom logo or the built-in crisp Wosix vector emblem.
 */
function drawBrandLogo(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  size: number,
  customLogoKey?: string
): void {
  const customImg = customLogoKey ? getCachedImage(brandAssetCacheKey(customLogoKey)) : null;
  if (customImg) {
    const aspect = customImg.naturalWidth / Math.max(1, customImg.naturalHeight);
    const drawH = size;
    const drawW = Math.min(size * 3.2, drawH * aspect);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(customImg, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
    ctx.restore();
    return;
  }

  // Built-in Wosix geometric emblem + wordmark
  ctx.save();
  const iconR = size * 0.44;
  const wordSize = Math.round(size * 0.56);
  ctx.font = `700 ${wordSize}px ${FONT_FAMILY}`;
  const label = 'WOSIX STUDIO';
  const textW = ctx.measureText(label).width;
  const gap = Math.round(size * 0.28);
  const totalW = iconR * 2 + gap + textW;
  const startX = centerX - totalW / 2;
  const iconCx = startX + iconR;

  // Outer glowing badge
  const grad = ctx.createLinearGradient(
    iconCx - iconR,
    centerY - iconR,
    iconCx + iconR,
    centerY + iconR
  );
  grad.addColorStop(0, '#38bdf8');
  grad.addColorStop(0.55, '#818cf8');
  grad.addColorStop(1, '#c084fc');

  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(2, size * 0.065);
  ctx.beginPath();
  ctx.arc(iconCx, centerY, iconR * 0.9, 0, Math.PI * 2);
  ctx.stroke();

  // Inner aperture petals
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const px = iconCx + Math.cos(angle) * iconR * 0.34;
    const py = centerY + Math.sin(angle) * iconR * 0.34;
    ctx.beginPath();
    ctx.arc(px, py, iconR * 0.24, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.lineWidth = Math.max(1.2, size * 0.035);
    ctx.stroke();
  }

  // Wordmark
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, startX + iconR * 2 + gap, centerY + 1);
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];

  const lines: string[] = [];
  let current = '';
  for (const ch of clean) {
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines - 1) {
        break;
      }
    } else {
      current = next;
    }
  }
  const restStart = lines.join('').length;
  const remainder = clean.slice(restStart);
  if (remainder) {
    lines.push(remainder);
  }
  return lines.slice(0, maxLines);
}

/**
 * Renders the Intro Title Card (Keynote / Apple Launch style).
 */
export function renderIntroCard(
  ctx: CanvasRenderingContext2D,
  outWidth: number,
  outHeight: number,
  project: EditProject,
  cardLocalMs: number
): void {
  const style = project.style;
  const intro = style.introCard;
  if (!intro) return;

  const durationMs = Math.max(1200, intro.durationMs || 2200);
  const alpha = computeCardFadeAlpha(cardLocalMs, durationMs);
  const enterProgress = easeOutCubic(Math.min(1, cardLocalMs / 550));
  const slideOffset = (1 - enterProgress) * Math.round(outHeight * 0.025);

  ctx.save();
  const coverBackdrop = style.cover;
  let drewCoverBackdrop = false;
  if (
    coverBackdrop?.enabled &&
    coverBackdrop.mode === 'intro-backdrop' &&
    coverBackdrop.imageAssetKey
  ) {
    const key = brandAssetCacheKey(coverBackdrop.imageAssetKey);
    const img = getCachedImage(key);
    if (img) {
      const prepared = getPreparedBackgroundCanvas(key, img, 18, outWidth, outHeight);
      if (prepared) {
        ctx.drawImage(prepared, 0, 0, outWidth, outHeight);
        drewCoverBackdrop = true;
      }
    }
  }
  if (!drewCoverBackdrop) {
    drawCanvasBackground(ctx, style, outWidth, outHeight);
  }

  // Subtle dark gradient veil + centered radial spotlight so typography always pops
  const veil = ctx.createRadialGradient(
    outWidth * 0.5,
    outHeight * 0.45,
    outHeight * 0.08,
    outWidth * 0.5,
    outHeight * 0.5,
    Math.max(outWidth, outHeight) * 0.72
  );
  veil.addColorStop(0, 'rgba(15, 23, 42, 0.24)');
  veil.addColorStop(1, 'rgba(2, 6, 23, 0.62)');
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, outWidth, outHeight);

  ctx.globalAlpha = alpha;
  ctx.translate(0, slideOffset);

  const cx = outWidth / 2;

  // 1. Top frosted glass badge pill
  if (intro.badgeText && intro.badgeText.trim()) {
    const badgeFontSize = Math.max(11, Math.round(outHeight * 0.02));
    ctx.font = `600 ${badgeFontSize}px ${FONT_FAMILY}`;
    const badgeLabel = intro.badgeText.trim().toUpperCase();
    const tw = ctx.measureText(badgeLabel).width;
    const dotSize = Math.max(5, Math.round(badgeFontSize * 0.36));
    const pillPadX = Math.round(badgeFontSize * 1.1);
    const pillH = Math.round(badgeFontSize * 2.05);
    const pillW = tw + pillPadX * 2 + dotSize + 8;
    const pillX = cx - pillW / 2;
    const pillY = outHeight * 0.14;

    ctx.save();
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Accent dot
    ctx.beginPath();
    ctx.arc(pillX + pillPadX + dotSize / 2, pillY + pillH / 2, dotSize / 2, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeLabel, pillX + pillPadX + dotSize + 8, pillY + pillH / 2 + 0.5);
    ctx.restore();
  }

  // 2. Centered Logo
  if (intro.showLogo) {
    const logoSize = Math.max(26, Math.round(outHeight * 0.056));
    drawBrandLogo(ctx, cx, outHeight * 0.34, logoSize, intro.customLogoKey);
  }

  // 3. Main Title
  const titleText = (intro.title || 'Wosix Studio 产品演示').trim();
  const titleSize = Math.max(28, Math.round(outHeight * 0.072));
  ctx.save();
  ctx.font = `700 ${titleSize}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(2, 6, 23, 0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;

  const titleLines = wrapTextLines(ctx, titleText, outWidth * 0.8, 2);
  const lineH = titleSize * 1.2;
  const titleBaseY = intro.showLogo ? outHeight * 0.5 : outHeight * 0.44;
  const startY = titleBaseY - ((titleLines.length - 1) * lineH) / 2;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, cx, startY + idx * lineH, outWidth * 0.84);
  });
  ctx.restore();

  // 4. Subtitle
  if (intro.subtitle && intro.subtitle.trim()) {
    const subSize = Math.max(14, Math.round(outHeight * 0.028));
    ctx.save();
    ctx.font = `400 ${subSize}px ${FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.84)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const subY = startY + titleLines.length * lineH + Math.round(outHeight * 0.03);
    const subLines = wrapTextLines(ctx, intro.subtitle.trim(), outWidth * 0.72, 2);
    subLines.forEach((line, idx) => {
      ctx.fillText(line, cx, subY + idx * (subSize * 1.45), outWidth * 0.76);
    });
    ctx.restore();
  }

  // 5. Bottom minimal progress bar & chapter label
  const barW = Math.round(outWidth * 0.22);
  const barH = Math.max(2, Math.round(outHeight * 0.004));
  const barX = cx - barW / 2;
  const barY = outHeight * 0.84;
  const progress = Math.min(1, Math.max(0, cardLocalMs / durationMs));

  ctx.save();
  drawRoundedRectPath(ctx, barX, barY, barW, barH, barH / 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fill();

  drawRoundedRectPath(ctx, barX, barY, Math.max(barH, barW * progress), barH, barH / 2);
  ctx.fillStyle = '#38bdf8';
  ctx.fill();

  if (intro.chapterLabel && intro.chapterLabel.trim()) {
    const chSize = Math.max(10, Math.round(outHeight * 0.017));
    ctx.font = `500 ${chSize}px ${FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(intro.chapterLabel.trim().toUpperCase(), cx, barY + barH + 10);
  }
  ctx.restore();

  ctx.restore();
}

function normalizeQrUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'https://github.com/jaychou8023/Wosix-Studio';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function drawQrVector(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  size: number
): void {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(normalizeQrUrl(url));
    qr.make();
    const count = qr.getModuleCount();
    const cell = size / count;
    ctx.save();
    ctx.fillStyle = '#0f172a';
    for (let row = 0; row < count; row++) {
      const y0 = Math.floor(y + row * cell);
      const y1 = Math.floor(y + (row + 1) * cell);
      const h = Math.max(1, y1 - y0);
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) {
          const x0 = Math.floor(x + col * cell);
          const x1 = Math.floor(x + (col + 1) * cell);
          ctx.fillRect(x0, y0, Math.max(1, x1 - x0), h);
        }
      }
    }
    ctx.restore();
  } catch {
    // fallback placeholder square
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, size, size);
    ctx.restore();
  }
}

/**
 * Renders the Outro CTA Card (Logo + Headline + White QR Card + Frosted URL Pill).
 */
export function renderOutroCard(
  ctx: CanvasRenderingContext2D,
  outWidth: number,
  outHeight: number,
  project: EditProject,
  cardLocalMs: number
): void {
  const style = project.style;
  const outro = style.outroCard;
  if (!outro) return;

  const durationMs = Math.max(1500, outro.durationMs || 2800);
  const alpha = computeCardFadeAlpha(cardLocalMs, durationMs);
  const enterProgress = easeOutCubic(Math.min(1, cardLocalMs / 550));
  const slideOffset = (1 - enterProgress) * Math.round(outHeight * 0.02);

  ctx.save();
  drawCanvasBackground(ctx, style, outWidth, outHeight);

  // Deeper editorial backdrop for high-contrast QR & CTA
  ctx.fillStyle = 'rgba(5, 8, 18, 0.56)';
  ctx.fillRect(0, 0, outWidth, outHeight);

  ctx.globalAlpha = alpha;
  ctx.translate(0, slideOffset);

  const cx = outWidth / 2;

  // 1. Centered Logo
  if (outro.showLogo) {
    const logoSize = Math.max(24, Math.round(outHeight * 0.052));
    drawBrandLogo(ctx, cx, outHeight * 0.16, logoSize, outro.customLogoKey);
  }

  // 2. Call-to-action Headline
  const titleSize = Math.max(24, Math.round(outHeight * 0.062));
  ctx.save();
  ctx.font = `700 ${titleSize}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(2, 6, 23, 0.45)';
  ctx.shadowBlur = 20;
  ctx.fillText(
    (outro.title || '立即体验 Wosix Studio').trim(),
    cx,
    outro.showLogo ? outHeight * 0.31 : outHeight * 0.25,
    outWidth * 0.84
  );
  ctx.restore();

  // 3. Center Action Block: QR Card (left) + Frosted URL Capsule (right)
  const hasQr = outro.qrMode !== 'none';
  const hasUrl = Boolean(outro.ctaUrl && outro.ctaUrl.trim());
  const blockCenterY = outHeight * 0.58;

  const qrCardSize = Math.max(110, Math.round(outHeight * 0.27));
  const qrCaptionH = Math.round(qrCardSize * 0.18);
  const qrCardTotalH = qrCardSize + qrCaptionH;

  const urlFontSize = Math.max(13, Math.round(outHeight * 0.026));
  const urlDisplay = (outro.ctaUrl || '').trim();
  ctx.font = `600 ${urlFontSize}px ${FONT_FAMILY}`;
  const pillLabel = urlDisplay ? `${urlDisplay}  →` : '';
  const pillTextW = pillLabel ? ctx.measureText(pillLabel).width : 0;
  const pillW = hasUrl ? Math.min(outWidth * 0.46, Math.max(160, pillTextW + urlFontSize * 2.6)) : 0;
  const pillH = Math.max(38, Math.round(outHeight * 0.075));

  const gap = hasQr && hasUrl ? Math.round(outWidth * 0.045) : 0;
  const totalBlockW = (hasQr ? qrCardSize : 0) + gap + (hasUrl ? pillW : 0);
  const startX = cx - totalBlockW / 2;

  if (hasQr) {
    const cardX = startX;
    const cardY = blockCenterY - qrCardTotalH / 2;
    const cardRadius = Math.max(10, Math.round(qrCardSize * 0.09));
    const quietPad = Math.round(qrCardSize * 0.1);
    const qrInnerSize = qrCardSize - quietPad * 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    drawRoundedRectPath(ctx, cardX, cardY, qrCardSize, qrCardTotalH, cardRadius);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    const customQrImg =
      outro.qrMode === 'custom-image' && outro.customQrKey
        ? getCachedImage(brandAssetCacheKey(outro.customQrKey))
        : null;

    if (customQrImg) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        customQrImg,
        cardX + quietPad,
        cardY + quietPad,
        qrInnerSize,
        qrInnerSize
      );
      ctx.restore();
    } else {
      drawQrVector(
        ctx,
        urlDisplay || 'https://github.com/jaychou8023/Wosix-Studio',
        cardX + quietPad,
        cardY + quietPad,
        qrInnerSize
      );
    }

    // Small dark caption under QR
    const capSize = Math.max(10, Math.round(outHeight * 0.017));
    ctx.save();
    ctx.font = `600 ${capSize}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      (outro.ctaLabel || '扫码了解更多').trim(),
      cardX + qrCardSize / 2,
      cardY + qrCardSize + qrCaptionH * 0.36,
      qrCardSize - 12
    );
    ctx.restore();
  }

  if (hasUrl) {
    const pillX = hasQr ? startX + qrCardSize + gap : cx - pillW / 2;
    const pillY = blockCenterY - pillH / 2;

    ctx.save();
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.font = `600 ${urlFontSize}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillLabel, pillX + pillW / 2, pillY + pillH / 2 + 0.5, pillW - 24);
    ctx.restore();
  }

  // 4. Footer subtitle
  if (outro.subtitle && outro.subtitle.trim()) {
    const footSize = Math.max(11, Math.round(outHeight * 0.02));
    ctx.save();
    ctx.font = `400 ${footSize}px ${FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(outro.subtitle.trim(), cx, outHeight * 0.88, outWidth * 0.8);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Renders the Video Cover / Poster Frame (Phase 0 at t=0).
 * Keeps frame 0 at full brightness/sharpness so video players and social feeds pick it up cleanly.
 */
export function renderCoverCard(
  ctx: CanvasRenderingContext2D,
  outWidth: number,
  outHeight: number,
  project: EditProject,
  _cardLocalMs: number
): void {
  const style = project.style;
  const cover = style.cover;
  if (!cover) return;

  ctx.save();
  let drewImage = false;
  if (cover.imageAssetKey) {
    const key = brandAssetCacheKey(cover.imageAssetKey);
    const img = getCachedImage(key);
    if (img) {
      const prepared = getPreparedBackgroundCanvas(key, img, 0, outWidth, outHeight);
      if (prepared) {
        ctx.drawImage(prepared, 0, 0, outWidth, outHeight);
        drewImage = true;
      }
    }
  }
  if (!drewImage) {
    drawCanvasBackground(ctx, style, outWidth, outHeight);
  }

  const hasTitle = Boolean(cover.title && cover.title.trim());
  const hasSubtitle = Boolean(cover.subtitle && cover.subtitle.trim());
  const hasBadge = Boolean(cover.badgeText && cover.badgeText.trim());

  if (cover.showTitleOverlay && (hasTitle || hasSubtitle || hasBadge)) {
    const scrimH = Math.round(outHeight * 0.44);
    const scrimY = outHeight - scrimH;
    const scrim = ctx.createLinearGradient(0, scrimY, 0, outHeight);
    scrim.addColorStop(0, 'rgba(2, 6, 23, 0)');
    scrim.addColorStop(0.5, 'rgba(2, 6, 23, 0.48)');
    scrim.addColorStop(1, 'rgba(2, 6, 23, 0.84)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, scrimY, outWidth, scrimH);

    const padX = Math.max(28, Math.round(outWidth * 0.055));
    const bottomPad = Math.max(24, Math.round(outHeight * 0.065));
    let cursorY = outHeight - bottomPad;

    if (hasSubtitle) {
      const subSize = Math.max(14, Math.round(outHeight * 0.028));
      ctx.font = `500 ${subSize}px ${FONT_FAMILY}`;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(cover.subtitle!.trim(), padX, cursorY, outWidth - padX * 2);
      cursorY -= Math.round(subSize * 1.45);
    }

    if (hasTitle) {
      const titleSize = Math.max(26, Math.round(outHeight * 0.064));
      ctx.save();
      ctx.font = `700 ${titleSize}px ${FONT_FAMILY}`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 4;
      const lines = wrapTextLines(ctx, cover.title!.trim(), outWidth - padX * 2, 2);
      const lineH = Math.round(titleSize * 1.18);
      for (let i = lines.length - 1; i >= 0; i--) {
        ctx.fillText(lines[i], padX, cursorY, outWidth - padX * 2);
        cursorY -= lineH;
      }
      ctx.restore();
      cursorY -= Math.round(outHeight * 0.012);
    }

    if (hasBadge) {
      const badgeSize = Math.max(11, Math.round(outHeight * 0.02));
      ctx.font = `700 ${badgeSize}px ${FONT_FAMILY}`;
      const label = cover.badgeText!.trim().toUpperCase();
      const tw = ctx.measureText(label).width;
      const pillH = Math.round(badgeSize * 1.9);
      const pillPadX = Math.round(badgeSize * 0.95);
      const pillW = tw + pillPadX * 2;
      const pillY = cursorY - pillH;
      ctx.save();
      drawRoundedRectPath(ctx, padX, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, padX + pillPadX, pillY + pillH / 2 + 0.5);
      ctx.restore();
    }
  }

  ctx.restore();
}

import { resolveWallpaperUrl } from '../shared/brand-presets';
import { EditProject } from '../shared/edit-project';
import { getBrandAsset } from './storage';

const imageCache = new Map<string, HTMLImageElement>();
const inflightLoads = new Map<string, Promise<HTMLImageElement | null>>();
const objectUrls = new Map<string, string>();

// Offscreen cache for pre-blurred background images to keep 60fps rendering smooth
const MAX_BLUR_CACHE = 8;
const blurCache = new Map<string, HTMLCanvasElement>();

export function wallpaperCacheKey(wallpaperId: string): string {
  return `wallpaper:${wallpaperId}`;
}

export function brandAssetCacheKey(assetKey: string): string {
  return `asset:${assetKey}`;
}

function loadImageFromUrl(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Synchronous image lookup for the 60fps Canvas render loop.
 * Returns null if the image is not yet loaded (renderer should gracefully fall back).
 */
export function getCachedImage(key: string): HTMLImageElement | null {
  const img = imageCache.get(key);
  if (img && img.complete && img.naturalWidth > 0) {
    return img;
  }
  return null;
}

export async function preloadWallpaper(wallpaperId: string): Promise<HTMLImageElement | null> {
  const key = wallpaperCacheKey(wallpaperId);
  const existing = getCachedImage(key);
  if (existing) return existing;

  const inflight = inflightLoads.get(key);
  if (inflight) return inflight;

  const url = resolveWallpaperUrl(wallpaperId);
  if (!url) return null;

  const promise = loadImageFromUrl(url).then((img) => {
    inflightLoads.delete(key);
    if (img) imageCache.set(key, img);
    return img;
  });
  inflightLoads.set(key, promise);
  return promise;
}

export async function preloadBrandAsset(assetKey: string): Promise<HTMLImageElement | null> {
  const key = brandAssetCacheKey(assetKey);
  const existing = getCachedImage(key);
  if (existing) return existing;

  const inflight = inflightLoads.get(key);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const blob = await getBrandAsset(assetKey);
      if (!blob) return null;
      const oldUrl = objectUrls.get(key);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      const url = URL.createObjectURL(blob);
      objectUrls.set(key, url);
      const img = await loadImageFromUrl(url);
      if (img) imageCache.set(key, img);
      return img;
    } catch {
      return null;
    } finally {
      inflightLoads.delete(key);
    }
  })();

  inflightLoads.set(key, promise);
  return promise;
}

export function invalidateBrandAsset(assetKey: string): void {
  const key = brandAssetCacheKey(assetKey);
  imageCache.delete(key);
  inflightLoads.delete(key);
  const url = objectUrls.get(key);
  if (url) {
    URL.revokeObjectURL(url);
    objectUrls.delete(key);
  }
  for (const bk of Array.from(blurCache.keys())) {
    if (bk.startsWith(`${key}|`)) {
      blurCache.delete(bk);
    }
  }
}

/**
 * Ensures all external/IndexedDB visual assets referenced by a project are loaded into memory.
 * Call before exporting or when switching sessions/wallpapers to avoid blank first frames.
 */
export async function ensureProjectAssetsLoaded(project: EditProject | null | undefined): Promise<void> {
  if (!project) return;
  const tasks: Array<Promise<unknown>> = [];
  const style = project.style;

  if (style.background?.type === 'wallpaper' && style.background.wallpaperId) {
    tasks.push(preloadWallpaper(style.background.wallpaperId));
  } else if (style.background?.type === 'custom-image' && style.background.customImageKey) {
    tasks.push(preloadBrandAsset(style.background.customImageKey));
  }

  if (style.cover?.enabled && style.cover.imageAssetKey) {
    tasks.push(preloadBrandAsset(style.cover.imageAssetKey));
  }
  if (style.introCard?.enabled && style.introCard.customLogoKey) {
    tasks.push(preloadBrandAsset(style.introCard.customLogoKey));
  }
  if (style.outroCard?.enabled && style.outroCard.customLogoKey) {
    tasks.push(preloadBrandAsset(style.outroCard.customLogoKey));
  }
  if (
    style.outroCard?.enabled &&
    style.outroCard.qrMode === 'custom-image' &&
    style.outroCard.customQrKey
  ) {
    tasks.push(preloadBrandAsset(style.outroCard.customQrKey));
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

/**
 * Renders an image with object-fit: cover and optional Gaussian blur into an offscreen cached canvas.
 */
export function getPreparedBackgroundCanvas(
  cacheKey: string,
  img: HTMLImageElement,
  blurPx: number,
  width: number,
  height: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || width <= 0 || height <= 0) return null;
  const roundedBlur = Math.max(0, Math.round(blurPx));
  const fullKey = `${cacheKey}|${roundedBlur}|${width}x${height}`;
  const cached = blurCache.get(fullKey);
  if (cached) return cached;

  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const octx = offscreen.getContext('2d');
  if (!octx) return null;

  // Compute object-fit: cover rect with bleed padding when blurred so edges don't go transparent
  const bleed = roundedBlur > 0 ? Math.ceil(roundedBlur * 2.2) : 0;
  const drawW = width + bleed * 2;
  const drawH = height + bleed * 2;
  const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const targetAspect = drawW / drawH;

  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgAspect > targetAspect) {
    sw = img.naturalHeight * targetAspect;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / targetAspect;
    sy = (img.naturalHeight - sh) / 2;
  }

  octx.save();
  if (roundedBlur > 0) {
    octx.filter = `blur(${roundedBlur}px)`;
  }
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(img, sx, sy, sw, sh, -bleed, -bleed, drawW, drawH);
  octx.restore();

  if (blurCache.size >= MAX_BLUR_CACHE) {
    const oldestKey = blurCache.keys().next().value;
    if (oldestKey) blurCache.delete(oldestKey);
  }
  blurCache.set(fullKey, offscreen);
  return offscreen;
}

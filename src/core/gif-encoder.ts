import { GIFEncoder, quantize, applyPalette } from 'gifenc';

export interface GifFrameInput {
  rgba: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
  delayMs: number;
}

export interface GifEncodeParams {
  frames: GifFrameInput[];
  maxColors?: number;
  dither?: boolean;
  loop?: number;
  onProgress?: (percent: number) => void;
}

/**
 * Lightweight Floyd-Steinberg dithering against a quantized RGB palette.
 */
function applyPaletteDithered(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  palette: number[][]
): Uint8Array {
  const buf = new Float32Array(width * height * 3);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    buf[i * 3] = rgba[p];
    buf[i * 3 + 1] = rgba[p + 1];
    buf[i * 3 + 2] = rgba[p + 2];
  }

  const out = new Uint8Array(width * height);
  const pLen = palette.length;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const r = Math.min(255, Math.max(0, buf[idx * 3]));
      const g = Math.min(255, Math.max(0, buf[idx * 3 + 1]));
      const b = Math.min(255, Math.max(0, buf[idx * 3 + 2]));

      let best = 0;
      let bestDist = Infinity;
      for (let k = 0; k < pLen; k++) {
        const pr = palette[k][0];
        const pg = palette[k][1];
        const pb = palette[k][2];
        const dr = r - pr;
        const dg = g - pg;
        const db = b - pb;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestDist) {
          bestDist = dist;
          best = k;
          if (dist === 0) break;
        }
      }

      out[idx] = best;

      const errR = r - palette[best][0];
      const errG = g - palette[best][1];
      const errB = b - palette[best][2];

      const distribute = (nx: number, ny: number, weight: number) => {
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
        const nIdx = (ny * width + nx) * 3;
        buf[nIdx] += errR * weight;
        buf[nIdx + 1] += errG * weight;
        buf[nIdx + 2] += errB * weight;
      };

      distribute(x + 1, y, 7 / 16);
      distribute(x - 1, y + 1, 3 / 16);
      distribute(x, y + 1, 5 / 16);
      distribute(x + 1, y + 1, 1 / 16);
    }
  }

  return out;
}

export function encodeFramesToGif(params: GifEncodeParams): Uint8Array {
  const { frames, maxColors = 256, dither = false, loop = 0, onProgress } = params;
  if (!frames.length) {
    throw new Error('At least one frame is required to encode GIF');
  }

  const clampedColors = Math.max(2, Math.min(256, Math.round(maxColors)));
  const gif = GIFEncoder();

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const palette = quantize(frame.rgba, clampedColors);
    const index = dither
      ? applyPaletteDithered(frame.rgba, frame.width, frame.height, palette)
      : applyPalette(frame.rgba, palette);

    const delay = Math.max(20, Math.round(frame.delayMs));
    gif.writeFrame(index, frame.width, frame.height, {
      palette,
      delay,
      repeat: i === 0 ? loop : undefined,
    });

    if (onProgress) {
      onProgress(Math.round(((i + 1) / frames.length) * 100));
    }
  }

  gif.finish();
  return gif.bytes();
}

import { describe, it, expect } from 'vitest';
import { encodeFramesToGif } from '../src/core/gif-encoder';

function makeSolidFrame(width: number, height: number, r: number, g: number, b: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return data;
}

describe('Pure-TS GIF Encoder (gifenc)', () => {
  it('encodes multi-frame RGBA inputs into a valid GIF89a byte stream', () => {
    const progressSteps: number[] = [];
    const bytes = encodeFramesToGif({
      frames: [
        { rgba: makeSolidFrame(32, 24, 99, 102, 241), width: 32, height: 24, delayMs: 200 },
        { rgba: makeSolidFrame(32, 24, 244, 63, 94), width: 32, height: 24, delayMs: 200 },
        { rgba: makeSolidFrame(32, 24, 16, 185, 129), width: 32, height: 24, delayMs: 300 },
      ],
      maxColors: 64,
      dither: false,
      loop: 0,
      onProgress: (p) => progressSteps.push(p),
    });

    // GIF89a magic header: "GIF89a"
    const header = String.fromCharCode(...bytes.slice(0, 6));
    expect(header).toBe('GIF89a');
    // GIF trailer byte: 0x3B (';')
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    expect(bytes.length).toBeGreaterThan(100);
    expect(progressSteps).toEqual([33, 67, 100]);
  });

  it('supports Floyd-Steinberg dithering mode', () => {
    const bytes = encodeFramesToGif({
      frames: [
        { rgba: makeSolidFrame(16, 16, 120, 80, 210), width: 16, height: 16, delayMs: 120 },
        { rgba: makeSolidFrame(16, 16, 40, 200, 140), width: 16, height: 16, delayMs: 120 },
      ],
      maxColors: 16,
      dither: true,
    });
    expect(String.fromCharCode(...bytes.slice(0, 6))).toBe('GIF89a');
    expect(bytes[bytes.length - 1]).toBe(0x3b);
  });
});

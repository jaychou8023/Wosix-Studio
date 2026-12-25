import { describe, it, expect, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {
  connectRecorder,
  demoClick,
  demoFill,
  demoSelect,
} from '../ai-bridge/ego-recorder-helper.mjs';

function makePngBase64(width, height, r, g, b) {
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  }
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const idx = row + 1 + x * 4;
      raw[idx] = (r + x) & 255;
      raw[idx + 1] = (g + y) & 255;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return png.toString('base64');
}

const tempOutDir = path.resolve(process.cwd(), 'demo-output-test');

afterAll(() => {
  fs.rmSync(tempOutDir, { recursive: true, force: true });
});

describe('AI Bridge (ego-recorder-helper.mjs) E2E Fallback Pipeline', () => {
  it('refuses silent CDP fallback by default when extension is unavailable or not armed', async () => {
    const unavailablePage = {
      async evaluate() {
        return { available: false, armed: false, state: 'unavailable' };
      },
    };
    await expect(connectRecorder(unavailablePage)).rejects.toThrow(/window\.__EGO_RECORDER__/);

    const unarmedPage = {
      async evaluate() {
        return { available: true, armed: false, state: 'idle' };
      },
    };
    await expect(connectRecorder(unarmedPage)).rejects.toThrow(/尚未开启 AI 待命/);
  });

  it('runs full unattended CDP fallback demo flow when allowFallback is explicitly true', async () => {
    let frameIdx = 0;
    const actions = [];

    const mockPage = {
      async evaluate(_fn, arg) {
        if (typeof arg === 'string') {
          return {
            normX: 0.4,
            normY: 0.5,
            normRect: { x: 0.3, y: 0.45, width: 0.2, height: 0.1 },
            label: arg,
          };
        }
        return { available: false, armed: false, state: 'unavailable' };
      },
      async cdp(method) {
        if (method === 'Page.captureScreenshot') {
          frameIdx++;
          return { data: makePngBase64(160, 90, 30 * frameIdx, 60, 180) };
        }
        return {};
      },
      async click(sel) {
        actions.push(`click:${sel}`);
      },
      async fill(sel, text) {
        actions.push(`fill:${sel}=${text}`);
      },
      async selectOption(sel, val) {
        actions.push(`select:${sel}=${val}`);
      },
    };

    const rec = await connectRecorder(mockPage, {
      fps: 10,
      outputDir: tempOutDir,
      allowFallback: true,
    });

    expect(rec.mode).toBe('cdp-fallback');
    await rec.start();
    await demoClick(rec, '#nav-tickets', { caption: '打开工单', preDelayMs: 20, postDelayMs: 40 });
    await demoFill(rec, '#ticket-title', '测试工单', { caption: '填写标题', preDelayMs: 20, postDelayMs: 40 });
    await demoSelect(rec, '#ticket-priority', 'high', { caption: '选择优先级', preDelayMs: 20, postDelayMs: 40 });
    await rec.mark('完成');
    await rec.resetZoom();

    const result = await rec.stop();
    expect(result.ok).toBe(true);
    expect(result.frameCount).toBeGreaterThanOrEqual(4);
    expect(result.eventCount).toBeGreaterThanOrEqual(4);
    expect(actions).toEqual([
      'click:#nav-tickets',
      'fill:#ticket-title=测试工单',
      'select:#ticket-priority=high',
    ]);

    expect(fs.existsSync(result.timelinePath)).toBe(true);
    expect(result.mp4Path && fs.existsSync(result.mp4Path)).toBe(true);
    expect(result.gifPath && fs.existsSync(result.gifPath)).toBe(true);

    const gifHeader = fs.readFileSync(result.gifPath).subarray(0, 6).toString('ascii');
    expect(gifHeader).toBe('GIF89a');
  });
});

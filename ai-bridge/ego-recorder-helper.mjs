import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import gifencPkg from 'gifenc';
const { GIFEncoder, quantize, applyPalette } = gifencPkg;

const SPRING_PRESETS = {
  slow: { stiffness: 90, damping: 19 },
  smooth: { stiffness: 180, damping: 26.8 },
  snappy: { stiffness: 320, damping: 35.8 },
};

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function clampCenter(x, y, scale) {
  const s = Math.max(1, scale);
  const half = 0.5 / s;
  return {
    x: clamp(x, half, 1 - half),
    y: clamp(y, half, 1 - half),
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, Math.max(0, Math.round(ms))));
}

/**
 * Portable Spring Camera mirroring src/core/camera-engine.ts for unattended CDP fallback.
 */
export class SpringCamera {
  constructor(config = {}) {
    this.config = {
      autoZoomEnabled: true,
      clickZoom: 1.8,
      inputZoom: 2.0,
      selectZoom: 1.75,
      springPreset: 'smooth',
      holdMs: 1100,
      typingIdleMs: 1800,
      ...config,
    };
    this.x = 0.5;
    this.y = 0.5;
    this.scale = 1.0;
    this.vx = 0;
    this.vy = 0;
    this.vScale = 0;
    this.targetX = 0.5;
    this.targetY = 0.5;
    this.targetScale = 1.0;
    this.lockUntil = 0;
    this.lastMs = null;
  }

  focus(normX, normY, zoom, durationMs, nowMs) {
    if (this.config.autoZoomEnabled === false) return;
    const z = clamp(zoom ?? this.config.clickZoom, 1, 4);
    const c = clampCenter(normX, normY, z);
    this.targetX = c.x;
    this.targetY = c.y;
    this.targetScale = z;
    this.lockUntil = nowMs + Math.max(250, durationMs ?? this.config.holdMs);
  }

  resetZoom() {
    this.lockUntil = 0;
    this.targetX = 0.5;
    this.targetY = 0.5;
    this.targetScale = 1.0;
  }

  step(nowMs) {
    if (this.lastMs === null) this.lastMs = nowMs;
    let remaining = clamp((nowMs - this.lastMs) / 1000, 0, 0.25);
    this.lastMs = nowMs;

    if (this.config.autoZoomEnabled === false) {
      this.x = 0.5;
      this.y = 0.5;
      this.scale = 1.0;
      return { x: 0.5, y: 0.5, scale: 1.0 };
    }

    if (this.lockUntil > 0 && nowMs >= this.lockUntil) {
      this.resetZoom();
    }

    const { stiffness, damping } = SPRING_PRESETS[this.config.springPreset] || SPRING_PRESETS.smooth;
    while (remaining > 1e-6) {
      const h = Math.min(remaining, 1 / 120);
      const ax = stiffness * (this.targetX - this.x) - damping * this.vx;
      const ay = stiffness * (this.targetY - this.y) - damping * this.vy;
      const as = stiffness * (this.targetScale - this.scale) - damping * this.vScale;
      this.vx += ax * h;
      this.vy += ay * h;
      this.vScale += as * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.scale = Math.max(1, this.scale + this.vScale * h);
      const c = clampCenter(this.x, this.y, this.scale);
      this.x = c.x;
      this.y = c.y;
      remaining -= h;
    }

    return { x: this.x, y: this.y, scale: this.scale };
  }
}

async function getElementBounds(page, selector) {
  return await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const vw = Math.max(1, document.documentElement.clientWidth || window.innerWidth);
    const vh = Math.max(1, document.documentElement.clientHeight || window.innerHeight);
    return {
      cx: rect.left + rect.width / 2,
      cy: rect.top + rect.height / 2,
      normX: Math.min(1, Math.max(0, (rect.left + rect.width / 2) / vw)),
      normY: Math.min(1, Math.max(0, (rect.top + rect.height / 2) / vh)),
      normRect: {
        x: Math.min(1, Math.max(0, rect.left / vw)),
        y: Math.min(1, Math.max(0, rect.top / vh)),
        width: Math.min(1, Math.max(0, rect.width / vw)),
        height: Math.min(1, Math.max(0, rect.height / vh)),
      },
      viewportWidth: vw,
      viewportHeight: vh,
      label: (el.getAttribute('aria-label') || el.textContent || sel).trim().slice(0, 60),
    };
  }, selector);
}

/**
 * Smooth quadratic Bézier cursor movement (14-22 steps) leaving natural trails.
 */
export async function humanMoveTo(page, targetX, targetY, speed = 1.0, state = null) {
  if (!page?.mouse?.move) {
    if (state) {
      state.cursorPx = { x: targetX, y: targetY };
    }
    return;
  }

  const safeSpeed = clamp(Number(speed) || 1.0, 0.3, 3.0);
  const startX = state?.cursorPx?.x ?? targetX * 0.5;
  const startY = state?.cursorPx?.y ?? targetY * 0.5;
  const dist = Math.hypot(targetX - startX, targetY - startY);

  // Control point offset perpendicular to path for subtle organic curve
  const midX = (startX + targetX) / 2;
  const midY = (startY + targetY) / 2;
  const bend = Math.min(70, Math.max(12, dist * 0.14));
  const ctrlX = midX + (targetY >= startY ? bend * 0.4 : -bend * 0.4);
  const ctrlY = midY - bend * 0.5;

  const steps = Math.round(clamp(14 + dist / 95, 14, 22));
  const totalMs = clamp(dist * 0.65 + 220, 260, 760) / safeSpeed;
  const stepMs = totalMs / steps;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    // Ease in-out cubic
    const u = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const inv = 1 - u;
    const x = inv * inv * startX + 2 * inv * u * ctrlX + u * u * targetX;
    const y = inv * inv * startY + 2 * inv * u * ctrlY + u * u * targetY;
    await page.mouse.move(x, y);
    await sleep(stepMs);
  }

  if (state) {
    state.cursorPx = { x: targetX, y: targetY };
  }
}

async function syncPanelConfig(recorder) {
  if (recorder.mode !== 'extension') {
    return recorder.session.config;
  }
  try {
    const status = await recorder.session.page.evaluate(() => window.__EGO_RECORDER__.getStatus());
    if (status?.config) {
      Object.assign(recorder.session.config, {
        aiSpeed: status.config.aiSpeed ?? recorder.session.config.aiSpeed,
        holdMs: status.config.holdMs ?? recorder.session.config.holdMs,
        autoZoomEnabled: status.config.autoZoomEnabled ?? recorder.session.config.autoZoomEnabled,
      });
    }
  } catch {
    // ignore sync errors
  }
  return recorder.session.config;
}

/**
 * Connect to Ego Video Recorder extension on `page`.
 */
export async function connectRecorder(page, config = {}) {
  const status = await page.evaluate(async () => {
    if (!window.__EGO_RECORDER__) {
      return { available: false, armed: false, state: 'unavailable' };
    }
    try {
      const s = await window.__EGO_RECORDER__.getStatus();
      return { available: true, ...s };
    } catch (err) {
      return { available: true, armed: false, state: 'error', error: String(err) };
    }
  });

  const isExtensionReady = Boolean(status?.available && status?.armed);
  if (!isExtensionReady && !config.allowFallback) {
    if (!status?.available) {
      throw new Error(
        '[Wosix Studio] 未检测到浏览器扩展注入的 window.__EGO_RECORDER__。' +
          '请确认已加载 Wosix Studio 扩展并刷新目标标签页，然后点击右上角扩展图标「开启 AI 待命」（或按 Alt+Shift+R）。' +
          '严禁静默降级到 CDP/ffmpeg（降级产物不会写入 Studio「项目媒体」）。' +
          '仅在用户明确同意不入库时，才可显式传入 { allowFallback: true }。'
      );
    }
    throw new Error(
      `[Wosix Studio] 检测到扩展，但当前尚未开启 AI 待命（state=${status?.state || 'unknown'}, armed=false）。` +
        '请先停止操作，提示用户在目标标签页点击扩展图标「开启 AI 待命」（或按 Alt+Shift+R），确认后再继续录制！' +
        '严禁静默降级到 CDP/ffmpeg（降级产物不会写入 Studio「项目媒体」）。' +
        '仅在用户明确同意不入库时，才可显式传入 { allowFallback: true }。'
    );
  }

  const mode = isExtensionReady ? 'extension' : 'cdp-fallback';
  const session = {
    page,
    mode,
    extensionAvailable: Boolean(status?.available),
    cursorPx: { x: 640, y: 360 },
    config: {
      fps: 15,
      width: 1280,
      height: 720,
      autoZoomEnabled: status?.config?.autoZoomEnabled ?? true,
      clickZoom: 1.8,
      inputZoom: 2.0,
      selectZoom: 1.75,
      springPreset: 'smooth',
      holdMs: status?.config?.holdMs ?? 1100,
      aiSpeed: status?.config?.aiSpeed ?? 1.0,
      outputDir: path.resolve(process.cwd(), 'demo-output'),
      ...config,
    },
    camera: new SpringCamera(config),
    startedAt: 0,
    timeline: [],
    frames: [],
    activeCaption: null,
    _captureTimer: null,
    _capturing: false,
  };

  async function captureFallbackFrame(force = false) {
    if (session.mode !== 'cdp-fallback' || (!session._capturing && !force)) return;
    const nowMs = Date.now() - session.startedAt;
    const cam = session.camera.step(nowMs);
    let pngBase64 = null;

    try {
      if (typeof page.cdp === 'function') {
        const res = await page.cdp('Page.captureScreenshot', { format: 'png' });
        pngBase64 = res?.data;
      } else if (typeof page.screenshot === 'function') {
        const buf = await page.screenshot({ type: 'png' });
        pngBase64 = Buffer.isBuffer(buf) ? buf.toString('base64') : buf;
      }
    } catch {
      return;
    }

    if (pngBase64) {
      session.frames.push({
        timestampMs: nowMs,
        camera: cam,
        caption:
          session.activeCaption && nowMs < session.activeCaption.expiresAtMs
            ? session.activeCaption.text
            : '',
        pngBase64,
      });
    }
  }

  return {
    mode: session.mode,
    extensionAvailable: session.extensionAvailable,
    session,

    async start(overrideConfig = {}) {
      Object.assign(session.config, overrideConfig);
      session.startedAt = Date.now();
      session.timeline = [];
      session.frames = [];

      if (session.mode === 'extension') {
        const cleanOverride = overrideConfig && Object.keys(overrideConfig).length > 0 ? overrideConfig : {};
        return await page.evaluate((cfg) => window.__EGO_RECORDER__.start(cfg), cleanOverride);
      }

      session._capturing = true;
      await captureFallbackFrame(true);
      const intervalMs = Math.max(80, Math.round(1000 / Math.min(12, session.config.fps || 10)));
      session._captureTimer = setInterval(() => {
        captureFallbackFrame().catch(() => {});
      }, intervalMs);
      return { ok: true, mode: 'cdp-fallback', state: 'recording' };
    },

    async focus(target, opts = {}) {
      const nowMs = Date.now() - session.startedAt;
      if (session.mode === 'extension') {
        return await page.evaluate(
          ({ t, o }) => window.__EGO_RECORDER__.focus(t, o),
          { t: target, o: opts }
        );
      }
      const pt =
        typeof target === 'string'
          ? await getElementBounds(page, target)
          : { normX: target.x, normY: target.y, label: opts.label || 'focus' };
      if (pt) {
        session.camera.focus(pt.normX, pt.normY, opts.zoom, opts.durationMs, nowMs);
        session.timeline.push({
          id: `ev_${Date.now()}_${session.timeline.length}`,
          type: 'ai_focus',
          timestampMs: nowMs,
          normX: pt.normX,
          normY: pt.normY,
          normRect: pt.normRect,
          label: opts.label || pt.label,
          zoom: opts.zoom,
        });
      }
      await captureFallbackFrame(true);
      return { ok: true, mode: 'cdp-fallback' };
    },

    async caption(text, durationMs = 2400) {
      const nowMs = Date.now() - session.startedAt;
      if (session.mode === 'extension') {
        return await page.evaluate(
          ({ t, d }) => window.__EGO_RECORDER__.caption(t, d),
          { t: text, d: durationMs }
        );
      }
      session.activeCaption = { text, expiresAtMs: nowMs + durationMs };
      session.timeline.push({
        id: `cap_${Date.now()}_${session.timeline.length}`,
        type: 'caption',
        timestampMs: nowMs,
        normX: 0.5,
        normY: 0.9,
        label: text,
        durationMs,
      });
      return { ok: true, mode: 'cdp-fallback' };
    },

    async mark(label) {
      const nowMs = Date.now() - session.startedAt;
      if (session.mode === 'extension') {
        return await page.evaluate((l) => window.__EGO_RECORDER__.mark(l), label);
      }
      session.timeline.push({
        id: `mk_${Date.now()}_${session.timeline.length}`,
        type: 'marker',
        timestampMs: nowMs,
        normX: 0.5,
        normY: 0.5,
        label,
      });
      await captureFallbackFrame(true);
      return { ok: true, mode: 'cdp-fallback' };
    },

    async resetZoom() {
      if (session.mode === 'extension') {
        return await page.evaluate(() => window.__EGO_RECORDER__.resetZoom());
      }
      session.camera.resetZoom();
      await captureFallbackFrame(true);
      return { ok: true, mode: 'cdp-fallback' };
    },

    async stop(options = {}) {
      if (session.mode === 'extension') {
        return await page.evaluate((o) => window.__EGO_RECORDER__.stop(o), options);
      }

      session._capturing = false;
      if (session._captureTimer) {
        clearInterval(session._captureTimer);
        session._captureTimer = null;
      }
      await captureFallbackFrame(true);

      const outDir = session.config.outputDir;
      fs.mkdirSync(outDir, { recursive: true });
      const framesDir = path.join(outDir, 'frames');
      fs.mkdirSync(framesDir, { recursive: true });

      const writtenFiles = [];
      for (let i = 0; i < session.frames.length; i++) {
        const frame = session.frames[i];
        const filePath = path.join(framesDir, `frame_${String(i).padStart(4, '0')}.png`);
        fs.writeFileSync(filePath, Buffer.from(frame.pngBase64, 'base64'));
        writtenFiles.push(filePath);
      }

      const timelinePath = path.join(outDir, 'timeline.json');
      fs.writeFileSync(
        timelinePath,
        JSON.stringify(
          {
            mode: 'cdp-fallback',
            frameCount: session.frames.length,
            durationMs: Date.now() - session.startedAt,
            timeline: session.timeline,
            cameraTrack: session.frames.map((f) => ({
              timestampMs: f.timestampMs,
              camera: f.camera,
              caption: f.caption,
            })),
          },
          null,
          2
        )
      );

      const mp4Path = path.join(outDir, 'ego-demo.mp4');
      const gifPath = path.join(outDir, 'ego-demo.gif');
      let mp4Generated = false;
      let gifGenerated = false;

      if (writtenFiles.length > 0) {
        const fps = Math.max(
          4,
          Math.min(15, Math.round(writtenFiles.length / Math.max(1, (Date.now() - session.startedAt) / 1000)))
        );
        const ffMp4 = spawnSync(
          'ffmpeg',
          [
            '-y',
            '-framerate',
            String(fps),
            '-i',
            path.join(framesDir, 'frame_%04d.png'),
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-movflags',
            '+faststart',
            mp4Path,
          ],
          { encoding: 'utf8' }
        );
        mp4Generated = ffMp4.status === 0 && fs.existsSync(mp4Path);

        const ffGif = spawnSync(
          'ffmpeg',
          [
            '-y',
            '-framerate',
            String(fps),
            '-i',
            path.join(framesDir, 'frame_%04d.png'),
            '-vf',
            'fps=8,scale=800:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=256[p];[s1][p]paletteuse=dither=floyd_steinberg',
            gifPath,
          ],
          { encoding: 'utf8' }
        );
        gifGenerated = ffGif.status === 0 && fs.existsSync(gifPath);
      }

      return {
        ok: true,
        mode: 'cdp-fallback',
        frameCount: writtenFiles.length,
        eventCount: session.timeline.length,
        timelinePath,
        mp4Path: mp4Generated ? mp4Path : null,
        gifPath: gifGenerated ? gifPath : null,
      };
    },
  };
}

/**
 * Human-paced pause scaled by panel aiSpeed.
 */
export async function demoPause(recorder, baseMs = 1200) {
  const cfg = await syncPanelConfig(recorder);
  const speed = clamp(cfg.aiSpeed || 1.0, 0.3, 3.0);
  await sleep(baseMs / speed);
}

/**
 * Navigate to a new page/route and pause 1.2s / aiSpeed so viewers can orient.
 */
export async function demoGoto(recorder, url, opts = {}) {
  const cfg = await syncPanelConfig(recorder);
  const speed = clamp(cfg.aiSpeed || 1.0, 0.3, 3.0);
  await recorder.session.page.goto(url, { waitUntil: opts.waitUntil ?? 'networkidle' });
  if (opts.caption) {
    await recorder.caption(opts.caption, (opts.captionDurationMs ?? 2400) / speed);
  }
  await sleep((opts.settleMs ?? 1200) / speed);
}

/**
 * Human-paced click: Bézier move -> hover pause (220ms) -> click -> holdMs observation.
 */
export async function demoClick(recorder, selector, opts = {}) {
  const cfg = await syncPanelConfig(recorder);
  const speed = clamp(opts.speed ?? cfg.aiSpeed ?? 1.0, 0.3, 3.0);
  const holdMs = opts.holdMs ?? cfg.holdMs ?? 1100;

  if (opts.caption) {
    await recorder.caption(opts.caption, (opts.captionDurationMs ?? 2400) / speed);
  }

  const bounds = await getElementBounds(recorder.session.page, selector);
  if (bounds && typeof bounds.cx === 'number' && typeof bounds.cy === 'number') {
    await humanMoveTo(recorder.session.page, bounds.cx, bounds.cy, speed, recorder.session);
  }

  await recorder.focus(selector, {
    zoom: opts.zoom ?? cfg.clickZoom ?? 1.8,
    durationMs: holdMs,
    label: opts.label,
  });

  await sleep((opts.preDelayMs ?? 220) / speed);
  await recorder.session.page.click(selector);
  await sleep(opts.postDelayMs ?? Math.round((holdMs * 0.65) / speed));
}

/**
 * Human-paced fill: Bézier move -> click focus -> character-by-character typing (85-140ms / aiSpeed) -> reading pause.
 */
export async function demoFill(recorder, selector, text, opts = {}) {
  const cfg = await syncPanelConfig(recorder);
  const speed = clamp(opts.speed ?? cfg.aiSpeed ?? 1.0, 0.3, 3.0);
  const holdMs = opts.holdMs ?? cfg.holdMs ?? 1400;

  if (opts.caption) {
    await recorder.caption(opts.caption, (opts.captionDurationMs ?? 2600) / speed);
  }

  const bounds = await getElementBounds(recorder.session.page, selector);
  if (bounds && typeof bounds.cx === 'number' && typeof bounds.cy === 'number') {
    await humanMoveTo(recorder.session.page, bounds.cx, bounds.cy, speed, recorder.session);
  }

  await recorder.focus(selector, {
    zoom: opts.zoom ?? cfg.inputZoom ?? 2.0,
    durationMs: Math.max(holdMs, text.length * 120 + 600),
    label: opts.label,
  });

  await sleep((opts.preDelayMs ?? 220) / speed);
  const page = recorder.session.page;

  if (typeof page.click === 'function' && typeof page.keyboard?.type === 'function') {
    await page.click(selector);
    if (opts.clear !== false && typeof page.fill === 'function') {
      await page.fill(selector, '');
    }
    for (const ch of String(text)) {
      const charDelay = (85 + Math.random() * 55) / speed;
      await page.keyboard.type(ch);
      await sleep(charDelay);
    }
  } else {
    await page.fill(selector, text);
  }

  await sleep(opts.postDelayMs ?? Math.round((holdMs * 0.6) / speed));
}

/**
 * Human-paced select: Bézier move -> hover pause -> selectOption -> reading pause.
 */
export async function demoSelect(recorder, selector, value, opts = {}) {
  const cfg = await syncPanelConfig(recorder);
  const speed = clamp(opts.speed ?? cfg.aiSpeed ?? 1.0, 0.3, 3.0);
  const holdMs = opts.holdMs ?? cfg.holdMs ?? 1200;

  if (opts.caption) {
    await recorder.caption(opts.caption, (opts.captionDurationMs ?? 2400) / speed);
  }

  const bounds = await getElementBounds(recorder.session.page, selector);
  if (bounds && typeof bounds.cx === 'number' && typeof bounds.cy === 'number') {
    await humanMoveTo(recorder.session.page, bounds.cx, bounds.cy, speed, recorder.session);
  }

  await recorder.focus(selector, {
    zoom: opts.zoom ?? cfg.selectZoom ?? 1.75,
    durationMs: holdMs,
    label: opts.label,
  });

  await sleep((opts.preDelayMs ?? 220) / speed);
  await recorder.session.page.selectOption(selector, value);
  await sleep(opts.postDelayMs ?? Math.round((holdMs * 0.65) / speed));
}

export { GIFEncoder, quantize, applyPalette };

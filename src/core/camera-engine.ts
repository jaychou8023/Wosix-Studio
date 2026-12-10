import {
  ActiveCaption,
  ActiveFocusRing,
  ActiveRipple,
  CameraState,
  CompositorOverlays,
  ContentRect,
  CursorTrailPoint,
  DEFAULT_RECORDING_CONFIG,
  InteractionEvent,
  NormRect,
  RecordingConfig,
  SourceCrop,
  SpringPreset,
} from '../shared/types';

interface SpringConstants {
  stiffness: number;
  damping: number;
}

const SPRING_PRESETS: Record<SpringPreset, SpringConstants> = {
  slow: { stiffness: 18, damping: 8.6 },
  smooth: { stiffness: 36, damping: 12.2 },
  snappy: { stiffness: 78, damping: 17.8 },
};

const CURSOR_SPRING: SpringConstants = { stiffness: 320, damping: 34 };
const MAX_SUBSTEP_SEC = 1 / 120;
const RIPPLE_DURATION_MS = 560;
const CURSOR_TRAIL_TTL_MS = 380;
const CURSOR_PRESS_MS = 200;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function clampCameraCenter(
  x: number,
  y: number,
  scale: number
): { x: number; y: number } {
  const safeScale = Math.max(1, scale);
  const half = 0.5 / safeScale;
  return {
    x: clamp(x, half, 1 - half),
    y: clamp(y, half, 1 - half),
  };
}

/**
 * Computes the active webpage content rectangle inside a tabCapture video frame,
 * stripping letterbox (top/bottom) or pillarbox (left/right) black bars.
 */
export function computeContentRect(
  srcWidth: number,
  srcHeight: number,
  viewportWidth?: number,
  viewportHeight?: number
): ContentRect {
  if (
    !viewportWidth ||
    !viewportHeight ||
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    srcWidth <= 0 ||
    srcHeight <= 0
  ) {
    return { x: 0, y: 0, width: srcWidth, height: srcHeight };
  }

  const srcAspect = srcWidth / srcHeight;
  const vpAspect = viewportWidth / viewportHeight;

  if (Math.abs(srcAspect - vpAspect) < 0.005) {
    return { x: 0, y: 0, width: srcWidth, height: srcHeight };
  }

  if (srcAspect > vpAspect) {
    // Pillarbox: black bars on left and right
    const contentHeight = srcHeight;
    const contentWidth = srcHeight * vpAspect;
    return {
      x: (srcWidth - contentWidth) / 2,
      y: 0,
      width: contentWidth,
      height: contentHeight,
    };
  }

  // Letterbox: black bars on top and bottom
  const contentWidth = srcWidth;
  const contentHeight = srcWidth / vpAspect;
  return {
    x: 0,
    y: (srcHeight - contentHeight) / 2,
    width: contentWidth,
    height: contentHeight,
  };
}

export function computeSourceCrop(
  srcWidth: number,
  srcHeight: number,
  state: Pick<CameraState, 'x' | 'y' | 'scale'>,
  contentRect?: ContentRect
): SourceCrop {
  const rect = contentRect ?? { x: 0, y: 0, width: srcWidth, height: srcHeight };
  const safeScale = Math.max(1, state.scale);
  const clamped = clampCameraCenter(state.x, state.y, safeScale);
  const sw = rect.width / safeScale;
  const sh = rect.height / safeScale;
  const relSx = clamp(clamped.x * rect.width - sw / 2, 0, Math.max(0, rect.width - sw));
  const relSy = clamp(clamped.y * rect.height - sh / 2, 0, Math.max(0, rect.height - sh));
  return {
    sx: rect.x + relSx,
    sy: rect.y + relSy,
    sw,
    sh,
  };
}

export function computeSelectZoom(rect: NormRect | undefined, maxSelectZoom: number): number {
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    return maxSelectZoom;
  }
  const largestAxis = Math.max(rect.width, rect.height);
  const fitZoom = 0.72 / largestAxis;
  return clamp(fitZoom, 1.15, Math.max(1.15, maxSelectZoom));
}

interface FocusLock {
  priority: number; // ai_focus: 3, input: 2, select: 2, click: 1
  kind: 'click' | 'input' | 'select' | 'ai_focus';
  targetX: number;
  targetY: number;
  targetScale: number;
  expiresAtMs: number;
}

export class CameraEngine {
  private config: RecordingConfig;
  private x = 0.5;
  private y = 0.5;
  private scale = 1.0;
  private vx = 0;
  private vy = 0;
  private vScale = 0;

  private targetX = 0.5;
  private targetY = 0.5;
  private targetScale = 1.0;

  // Virtual cursor & trail state
  private cursorX = 0.5;
  private cursorY = 0.5;
  private cursorVx = 0;
  private cursorVy = 0;
  private cursorTargetX = 0.5;
  private cursorTargetY = 0.5;
  private cursorVisible = false;
  private cursorPressedUntilMs = 0;
  private cursorTrail: CursorTrailPoint[] = [];

  private viewportWidth?: number;
  private viewportHeight?: number;

  private focusLock: FocusLock | null = null;
  private ripples: ActiveRipple[] = [];
  private focusRing: ActiveFocusRing | null = null;
  private caption: ActiveCaption | null = null;
  private lastTickMs: number | null = null;

  constructor(config?: Partial<RecordingConfig>) {
    this.config = { ...DEFAULT_RECORDING_CONFIG, ...config };
  }

  updateConfig(partial: Partial<RecordingConfig>): void {
    this.config = { ...this.config, ...partial };
    if (!this.config.autoZoomEnabled) {
      this.focusLock = null;
      this.targetX = 0.5;
      this.targetY = 0.5;
      this.targetScale = 1.0;
    }
  }

  getConfig(): RecordingConfig {
    return { ...this.config };
  }

  setViewportSize(width?: number, height?: number): void {
    if (width && height && width > 0 && height > 0) {
      this.viewportWidth = width;
      this.viewportHeight = height;
    }
  }

  reset(): void {
    this.x = 0.5;
    this.y = 0.5;
    this.scale = 1.0;
    this.vx = 0;
    this.vy = 0;
    this.vScale = 0;
    this.targetX = 0.5;
    this.targetY = 0.5;
    this.targetScale = 1.0;
    this.cursorX = 0.5;
    this.cursorY = 0.5;
    this.cursorVx = 0;
    this.cursorVy = 0;
    this.cursorTargetX = 0.5;
    this.cursorTargetY = 0.5;
    this.cursorVisible = false;
    this.cursorPressedUntilMs = 0;
    this.cursorTrail = [];
    this.viewportWidth = undefined;
    this.viewportHeight = undefined;
    this.focusLock = null;
    this.ripples = [];
    this.focusRing = null;
    this.caption = null;
    this.lastTickMs = null;
  }

  resetZoom(): void {
    this.focusLock = null;
    this.focusRing = null;
    this.targetX = 0.5;
    this.targetY = 0.5;
    this.targetScale = 1.0;
  }

  private updateCursorTarget(normX: number, normY: number, nowMs: number, recordTrail: boolean): void {
    const nx = clamp(normX, 0, 1);
    const ny = clamp(normY, 0, 1);
    if (!this.cursorVisible) {
      this.cursorX = nx;
      this.cursorY = ny;
      this.cursorVisible = true;
    }
    this.cursorTargetX = nx;
    this.cursorTargetY = ny;
    if (recordTrail) {
      this.cursorTrail.push({ normX: nx, normY: ny, timestampMs: nowMs });
      if (this.cursorTrail.length > 60) {
        this.cursorTrail.shift();
      }
    }
  }

  applyEvent(event: InteractionEvent): void {
    const nowMs = event.timestampMs;

    if (event.viewportWidth && event.viewportHeight && event.viewportWidth > 0 && event.viewportHeight > 0) {
      this.viewportWidth = event.viewportWidth;
      this.viewportHeight = event.viewportHeight;
    }

    if (event.type === 'move') {
      this.updateCursorTarget(event.normX, event.normY, nowMs, true);
      return;
    }

    if (event.type === 'caption') {
      const durationMs = event.durationMs ?? 2400;
      const text = (event.label ?? '').trim();
      if (text) {
        this.caption = {
          text,
          startMs: nowMs,
          expiresAtMs: nowMs + Math.max(300, durationMs),
        };
      } else {
        this.caption = null;
      }
      return;
    }

    if (event.type === 'marker') {
      return;
    }

    if (event.type === 'click') {
      this.updateCursorTarget(event.normX, event.normY, nowMs, true);
      this.cursorPressedUntilMs = nowMs + CURSOR_PRESS_MS;
      this.ripples.push({
        id: event.id,
        normX: clamp(event.normX, 0, 1),
        normY: clamp(event.normY, 0, 1),
        startMs: nowMs,
        durationMs: RIPPLE_DURATION_MS,
      });
    } else if (event.type === 'input' || event.type === 'ai_focus') {
      const cx = event.normRect ? event.normRect.x + event.normRect.width / 2 : event.normX;
      const cy = event.normRect ? event.normRect.y + event.normRect.height / 2 : event.normY;
      this.updateCursorTarget(cx, cy, nowMs, true);
    }

    // Update focusRing independently of autoZoomEnabled so visual highlights still work when zoom is disabled
    if (event.type === 'ai_focus' && event.normRect) {
      const durationMs = Math.max(200, event.durationMs ?? this.config.holdMs);
      this.focusRing = {
        normRect: event.normRect,
        label: event.label,
        expiresAtMs: nowMs + durationMs,
        kind: 'ai_focus',
      };
    } else if (event.type === 'input' && event.normRect) {
      const durationMs = Math.max(400, event.durationMs ?? this.config.typingIdleMs);
      this.focusRing = {
        normRect: event.normRect,
        label: event.label,
        expiresAtMs: nowMs + durationMs,
        kind: 'input',
      };
    } else if (event.type === 'select' && event.normRect) {
      const durationMs = Math.max(400, event.durationMs ?? this.config.holdMs);
      this.focusRing = {
        normRect: event.normRect,
        label: event.label,
        expiresAtMs: nowMs + durationMs,
        kind: 'select',
      };
    }

    // Strictly obey autoZoomEnabled: when disabled, camera remains locked at 1.0x
    if (!this.config.autoZoomEnabled) {
      this.focusLock = null;
      this.targetX = 0.5;
      this.targetY = 0.5;
      this.targetScale = 1.0;
      return;
    }

    const activeLock =
      this.focusLock && this.focusLock.expiresAtMs > nowMs ? this.focusLock : null;

    if (event.type === 'ai_focus') {
      const zoom = clamp(event.zoom ?? this.config.clickZoom, 1.0, 4.0);
      const durationMs = Math.max(200, event.durationMs ?? this.config.holdMs);
      const clamped = clampCameraCenter(event.normX, event.normY, zoom);
      this.focusLock = {
        priority: 3,
        kind: 'ai_focus',
        targetX: clamped.x,
        targetY: clamped.y,
        targetScale: zoom,
        expiresAtMs: nowMs + durationMs,
      };
      this.targetX = clamped.x;
      this.targetY = clamped.y;
      this.targetScale = zoom;
      return;
    }

    if (activeLock && activeLock.priority > 2) {
      return;
    }

    if (event.type === 'input') {
      const zoom = clamp(event.zoom ?? this.config.inputZoom, 1.0, 4.0);
      const durationMs = Math.max(400, event.durationMs ?? this.config.typingIdleMs);
      const centerX = event.normRect
        ? event.normRect.x + event.normRect.width / 2
        : event.normX;
      const centerY = event.normRect
        ? event.normRect.y + event.normRect.height / 2
        : event.normY;
      const clamped = clampCameraCenter(centerX, centerY, zoom);
      this.focusLock = {
        priority: 2,
        kind: 'input',
        targetX: clamped.x,
        targetY: clamped.y,
        targetScale: zoom,
        expiresAtMs: nowMs + durationMs,
      };
      this.targetX = clamped.x;
      this.targetY = clamped.y;
      this.targetScale = zoom;
      return;
    }

    if (event.type === 'select') {
      const zoom = event.zoom
        ? clamp(event.zoom, 1.0, 4.0)
        : computeSelectZoom(event.normRect, this.config.selectZoom);
      const durationMs = Math.max(400, event.durationMs ?? this.config.holdMs);
      const centerX = event.normRect
        ? event.normRect.x + event.normRect.width / 2
        : event.normX;
      const centerY = event.normRect
        ? event.normRect.y + event.normRect.height / 2
        : event.normY;
      const clamped = clampCameraCenter(centerX, centerY, zoom);
      this.focusLock = {
        priority: 2,
        kind: 'select',
        targetX: clamped.x,
        targetY: clamped.y,
        targetScale: zoom,
        expiresAtMs: nowMs + durationMs,
      };
      this.targetX = clamped.x;
      this.targetY = clamped.y;
      this.targetScale = zoom;
      return;
    }

    if (event.type === 'click') {
      if (activeLock && activeLock.priority > 1) {
        return;
      }
      const zoom = clamp(event.zoom ?? this.config.clickZoom, 1.0, 4.0);
      const durationMs = Math.max(300, event.durationMs ?? this.config.holdMs);
      const clamped = clampCameraCenter(event.normX, event.normY, zoom);
      this.focusLock = {
        priority: 1,
        kind: 'click',
        targetX: clamped.x,
        targetY: clamped.y,
        targetScale: zoom,
        expiresAtMs: nowMs + durationMs,
      };
      this.targetX = clamped.x;
      this.targetY = clamped.y;
      this.targetScale = zoom;
    }
  }

  step(nowMs: number): CameraState {
    if (this.lastTickMs === null) {
      this.lastTickMs = nowMs;
    }
    const dtSec = clamp((nowMs - this.lastTickMs) / 1000, 0, 0.25);
    this.lastTickMs = nowMs;

    if (!this.config.autoZoomEnabled) {
      this.focusLock = null;
      this.targetX = 0.5;
      this.targetY = 0.5;
      this.targetScale = 1.0;
    } else if (this.focusLock && nowMs >= this.focusLock.expiresAtMs) {
      this.focusLock = null;
      this.targetX = 0.5;
      this.targetY = 0.5;
      this.targetScale = 1.0;
    }

    if (this.focusRing && nowMs >= this.focusRing.expiresAtMs) {
      this.focusRing = null;
    }

    if (this.caption && nowMs >= this.caption.expiresAtMs) {
      this.caption = null;
    }

    this.ripples = this.ripples.filter((r) => nowMs - r.startMs <= r.durationMs);
    this.cursorTrail = this.cursorTrail.filter((p) => nowMs - p.timestampMs <= CURSOR_TRAIL_TTL_MS);

    const { stiffness, damping } = SPRING_PRESETS[this.config.springPreset] ?? SPRING_PRESETS.smooth;

    let remaining = dtSec;
    while (remaining > 1e-6) {
      const h = Math.min(remaining, MAX_SUBSTEP_SEC);

      if (this.config.autoZoomEnabled) {
        const ax = stiffness * (this.targetX - this.x) - damping * this.vx;
        const ay = stiffness * (this.targetY - this.y) - damping * this.vy;
        const aScale = stiffness * (this.targetScale - this.scale) - damping * this.vScale;

        this.vx += ax * h;
        this.vy += ay * h;
        this.vScale += aScale * h;

        this.x += this.vx * h;
        this.y += this.vy * h;
        this.scale = Math.max(1.0, this.scale + this.vScale * h);

        const clamped = clampCameraCenter(this.x, this.y, this.scale);
        this.x = clamped.x;
        this.y = clamped.y;
      } else {
        this.x = 0.5;
        this.y = 0.5;
        this.scale = 1.0;
        this.vx = 0;
        this.vy = 0;
        this.vScale = 0;
      }

      if (this.cursorVisible) {
        const cax = CURSOR_SPRING.stiffness * (this.cursorTargetX - this.cursorX) - CURSOR_SPRING.damping * this.cursorVx;
        const cay = CURSOR_SPRING.stiffness * (this.cursorTargetY - this.cursorY) - CURSOR_SPRING.damping * this.cursorVy;
        this.cursorVx += cax * h;
        this.cursorVy += cay * h;
        this.cursorX = clamp(this.cursorX + this.cursorVx * h, 0, 1);
        this.cursorY = clamp(this.cursorY + this.cursorVy * h, 0, 1);
      }

      remaining -= h;
    }

    return this.getState();
  }

  getState(): CameraState {
    return {
      x: this.x,
      y: this.y,
      scale: this.scale,
      targetX: this.targetX,
      targetY: this.targetY,
      targetScale: this.targetScale,
    };
  }

  getOverlays(nowMs: number): CompositorOverlays {
    const activeTrail = this.cursorTrail.filter((p) => nowMs - p.timestampMs <= CURSOR_TRAIL_TTL_MS);
    return {
      ripples: this.config.showRipple
        ? this.ripples.filter((r) => nowMs - r.startMs <= r.durationMs)
        : [],
      focusRing:
        this.config.showFocusRing && this.focusRing && nowMs < this.focusRing.expiresAtMs
          ? this.focusRing
          : null,
      caption:
        this.config.showCaptions && this.caption && nowMs < this.caption.expiresAtMs
          ? this.caption
          : null,
      cursor:
        this.config.showCursor && this.cursorVisible
          ? {
              normX: this.cursorX,
              normY: this.cursorY,
              pressed: nowMs < this.cursorPressedUntilMs,
              visible: true,
            }
          : null,
      cursorTrail: this.config.showCursorTrail ? activeTrail : [],
      viewportWidth: this.viewportWidth,
      viewportHeight: this.viewportHeight,
      nowMs,
    };
  }
}

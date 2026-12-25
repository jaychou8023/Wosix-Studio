import type {
  InteractionEvent,
  NormRect,
  RecordingConfig,
  SpringPreset,
} from './types';

export type AspectRatioPreset = 'auto' | '16:9' | '4:3' | '1:1' | '9:16';

export type Camera3DPreset = 'off' | 'tilt-left' | 'tilt-right' | 'cinematic-follow';

export type CinematicShotId =
  | 'auto'
  | 'orbit-left'
  | 'orbit-right'
  | 'hero-low-angle'
  | 'top-down-desk'
  | 'dolly-sweep'
  | 'focus-push';

export type Camera3DTransitionMode = 'zoom-triggered' | 'always-3d';
export type Camera3DFocusMode = 'auto-cursor' | 'zoom-only' | 'center';

export interface Camera3DStyle {
  enabled: boolean;
  preset: Camera3DPreset;
  rotateX: number;        // 俯仰角，单位度，-20 ~ 20
  rotateY: number;        // 偏航角，单位度，-25 ~ 25
  rotateZ: number;        // 滚转角，单位度，-12 ~ 12
  perspective: number;    // 垂直 FOV，单位度，30 ~ 65（越小透视越强）
  dofStrength: number;    // 景深虚化强度 0 ~ 1
  vignette: number;       // 暗角强度 0 ~ 1
  dynamicFollow: boolean; // 是否随缩放镜头焦点动态微调角度（视差）
  fullBleed: boolean;     // true=倾斜画面铺满画布；false=3D 悬浮卡片
  /** 平面↔3D 过渡模式，默认 'zoom-triggered'（非聚焦完全平面高清，聚焦丝滑推入 3D） */
  transitionMode?: Camera3DTransitionMode;
  /** 平面↔3D 过渡时长（ms），250 ~ 1200，默认 520 */
  transitionMs?: number;
  /** 景深焦点追踪模式，默认 'auto-cursor'（聚焦锁定目标，平时跟随鼠标） */
  focusMode?: Camera3DFocusMode;
  /** 开启电影跟拍多机位随机切换（每段聚焦自动切换不同角度），cinematic-follow 默认 true */
  motionVariety?: boolean;
  /** 确定性随机种子（保证实时预览与导出完全一致，支持“换一批角度”） */
  motionSeed?: number;
}

export const CAMERA_3D_PRESET_VALUES: Record<
  Exclude<Camera3DPreset, 'off'>,
  Pick<
    Camera3DStyle,
    | 'rotateX'
    | 'rotateY'
    | 'rotateZ'
    | 'perspective'
    | 'dofStrength'
    | 'vignette'
    | 'dynamicFollow'
    | 'fullBleed'
    | 'transitionMode'
    | 'transitionMs'
    | 'focusMode'
    | 'motionVariety'
  >
> = {
  'tilt-left': {
    rotateX: 7,
    rotateY: -17,
    rotateZ: -3,
    perspective: 42,
    dofStrength: 0.45,
    vignette: 0.35,
    dynamicFollow: true,
    fullBleed: true,
    transitionMode: 'zoom-triggered',
    transitionMs: 520,
    focusMode: 'auto-cursor',
    motionVariety: false,
  },
  'tilt-right': {
    rotateX: 7,
    rotateY: 17,
    rotateZ: 3,
    perspective: 42,
    dofStrength: 0.45,
    vignette: 0.35,
    dynamicFollow: true,
    fullBleed: true,
    transitionMode: 'zoom-triggered',
    transitionMs: 520,
    focusMode: 'auto-cursor',
    motionVariety: false,
  },
  'cinematic-follow': {
    rotateX: 9,
    rotateY: -12,
    rotateZ: -2,
    perspective: 38,
    dofStrength: 0.55,
    vignette: 0.45,
    dynamicFollow: true,
    fullBleed: true,
    transitionMode: 'zoom-triggered',
    transitionMs: 520,
    focusMode: 'auto-cursor',
    motionVariety: true,
  },
};

export function createDefaultCamera3DStyle(): Camera3DStyle {
  return {
    enabled: false,
    preset: 'off',
    rotateX: 7,
    rotateY: -17,
    rotateZ: -3,
    perspective: 42,
    dofStrength: 0.45,
    vignette: 0.35,
    dynamicFollow: true,
    fullBleed: true,
    transitionMode: 'zoom-triggered',
    transitionMs: 520,
    focusMode: 'auto-cursor',
    motionVariety: false,
    motionSeed: 42,
  };
}

/** 应用预设；preset='off' 时关闭但保留当前参数。 */
export function applyCamera3DPreset(
  preset: Camera3DPreset,
  current?: Camera3DStyle
): Camera3DStyle {
  const base = current ? { ...current } : createDefaultCamera3DStyle();
  if (preset === 'off') {
    return { ...base, enabled: false, preset: 'off' };
  }
  return {
    ...base,
    ...CAMERA_3D_PRESET_VALUES[preset],
    enabled: true,
    preset,
  };
}

export interface VideoClip {
  id: string;
  sourceStartMs: number;
  sourceEndMs: number;
  speed: number; // 0.5 ~ 4.0
  /** Optional freeze-frame extension at clip end (output ms) for voiceover auto-pacing */
  holdEndMs?: number;
}

export interface ZoomSegment {
  id: string;
  startMs: number; // source timeline ms
  endMs: number;   // source timeline ms
  normX: number;
  normY: number;
  scale: number;
  springPreset: SpringPreset;
  sourceEventId?: string;
  aiGenerated?: boolean;
  /** 可选：单独覆盖该缩放段的 3D 运镜机位（默认 'auto' 自动分配） */
  shotId?: CinematicShotId;
}

export interface CaptionItem {
  id: string;
  startMs: number; // source timeline ms
  endMs: number;   // source timeline ms
  text: string;
  position: 'bottom' | 'top';
  fontSize?: number;
  aiGenerated?: boolean;
}

export type AnnotationType = 'blur' | 'box' | 'arrow' | 'badge';

export interface AnnotationItem {
  id: string;
  type: AnnotationType;
  startMs: number; // source timeline ms
  endMs: number;   // source timeline ms
  normRect: NormRect;
  color?: string;
  blurPx?: number;
  label?: string;
}

export type TtsProvider = 'openai' | 'edge' | 'browser' | 'indextts2';
export type TtsResponseFormat = 'mp3' | 'wav' | 'opus';

export interface TtsProviderProfile {
  baseUrl: string;
  apiKey: string;
  model: string;
  defaultVoice: string;
  speed?: number;
  responseFormat?: TtsResponseFormat;
}

export interface AudioClip {
  id: string;
  startMs: number; // output timeline ms
  durationMs: number;
  text: string;
  voice: string;
  audioBlobKey: string;
  volume: number; // 0 ~ 1.5
  peaks?: number[]; // normalized waveform bars (0 ~ 1)
  linkedCaptionId?: string;
  aiGenerated?: boolean;
  provider?: TtsProvider;
  /** True for Web Speech API clips that preview live but are not muxed into exported video files */
  browserPreview?: boolean;
}

export interface TtsConfig {
  provider?: TtsProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  defaultVoice: string;
  speed?: number;
  responseFormat?: TtsResponseFormat;
  profiles?: Partial<Record<TtsProvider, TtsProviderProfile>>;
}

export const DEFAULT_TTS_CONFIG: TtsConfig = {
  provider: 'indextts2',
  baseUrl: 'http://192.168.31.240:9000',
  apiKey: '',
  model: 'indextts2',
  defaultVoice: 'voice_01',
  speed: 1.0,
  responseFormat: 'wav',
};

export type BackgroundType = 'gradient' | 'wallpaper' | 'custom-image';

export interface BackgroundStyle {
  type: BackgroundType;
  wallpaperId?: string;        // 'obsidian-silk' | 'aurora-glass' | ...
  customImageKey?: string;     // IndexedDB brandAssets key
  blurPx: number;              // 0 ~ 32
  dimOpacity: number;          // 0 ~ 0.65
}

export interface WindowChromeStyle {
  enabled: boolean;
  theme: 'dark' | 'light';
  showTrafficLights: boolean;
  showAddressBar: boolean;
  urlText?: string;            // empty falls back to recording session domain
  borderOpacity: number;       // 0 ~ 0.6
}

export interface ShadowStyle {
  enabled: boolean;
  blur: number;                // 0 ~ 120
  offsetY: number;             // 0 ~ 64
  opacity: number;             // 0 ~ 0.85
  spread: number;              // 0 ~ 24
}

export interface IntroCardStyle {
  enabled: boolean;
  durationMs: number;          // 1200 ~ 5000, default 2200
  badgeText?: string;          // e.g. "PRODUCT DEMO"
  title: string;
  subtitle?: string;
  showLogo: boolean;
  customLogoKey?: string;      // IndexedDB key, empty uses built-in Wosix vector mark
  chapterLabel?: string;       // e.g. "CHAPTER 01 · OVERVIEW"
}

export interface OutroCardStyle {
  enabled: boolean;
  durationMs: number;          // 1500 ~ 6000, default 2800
  title: string;
  subtitle?: string;
  showLogo: boolean;
  customLogoKey?: string;
  ctaUrl?: string;             // e.g. "wosix.studio"
  ctaLabel?: string;           // e.g. "扫码了解更多"
  qrMode: 'none' | 'auto-url' | 'custom-image';
  customQrKey?: string;        // IndexedDB key
}

export function createDefaultBackgroundStyle(): BackgroundStyle {
  return {
    type: 'gradient',
    wallpaperId: 'obsidian-silk',
    blurPx: 0,
    dimOpacity: 0,
  };
}

export function createDefaultWindowChromeStyle(): WindowChromeStyle {
  return {
    enabled: false,
    theme: 'dark',
    showTrafficLights: true,
    showAddressBar: true,
    urlText: '',
    borderOpacity: 0.25,
  };
}

export function createDefaultShadowStyle(): ShadowStyle {
  return {
    enabled: true,
    blur: 40,
    offsetY: 16,
    opacity: 0.55,
    spread: 0,
  };
}

export function createDefaultIntroCardStyle(): IntroCardStyle {
  return {
    enabled: false,
    durationMs: 2200,
    badgeText: 'PRODUCT DEMO',
    title: 'Wosix Studio 产品演示',
    subtitle: '高清丝滑聚焦 · 一键成片包装',
    showLogo: true,
    chapterLabel: 'CHAPTER 01 · OVERVIEW',
  };
}

export function createDefaultOutroCardStyle(): OutroCardStyle {
  return {
    enabled: false,
    durationMs: 2800,
    title: '立即体验 Wosix Studio',
    subtitle: '感谢观看 · 欢迎扫码或访问官网了解更多',
    showLogo: true,
    ctaUrl: 'github.com/jaychou8023/Wosix-Studio',
    ctaLabel: '扫码了解更多',
    qrMode: 'auto-url',
  };
}

export interface CoverPageStyle {
  enabled: boolean;
  /** 'poster-frame' prepends a short cover poster at t=0; 'intro-backdrop' uses cover image as blurred intro card backdrop */
  mode: 'poster-frame' | 'intro-backdrop';
  /** IndexedDB brandAssets key storing the captured or uploaded cover image */
  imageAssetKey?: string;
  /** Source timestamp (ms) when captured from a video frame */
  sourceMs?: number;
  /** Poster-frame duration in ms (150..3000, default 300ms for instant social/player thumbnail) */
  durationMs: number;
  showTitleOverlay: boolean;
  title?: string;
  subtitle?: string;
  badgeText?: string;
}

export function createDefaultCoverPageStyle(): CoverPageStyle {
  return {
    enabled: false,
    mode: 'poster-frame',
    durationMs: 300,
    showTitleOverlay: false,
    title: '',
    subtitle: '',
    badgeText: 'FEATURED',
  };
}

export interface ProjectTiming {
  coverMs: number;
  introMs: number;
  mainMs: number;
  outroMs: number;
  totalMs: number;
}

export function getProjectTiming(project: EditProject | null | undefined): ProjectTiming {
  if (!project) {
    return { coverMs: 0, introMs: 0, mainMs: 0, outroMs: 0, totalMs: 0 };
  }
  const mapper = new TimelineMapper(project.clips);
  const mainMs = mapper.getTotalOutputDurationMs();
  const cover = project.style.cover;
  const intro = project.style.introCard;
  const outro = project.style.outroCard;
  const coverMs =
    cover?.enabled && cover.mode === 'poster-frame'
      ? Math.min(3000, Math.max(150, Math.round(cover.durationMs || 300)))
      : 0;
  const introMs = intro?.enabled
    ? Math.min(5000, Math.max(1200, Math.round(intro.durationMs || 2200)))
    : 0;
  const outroMs = outro?.enabled
    ? Math.min(6000, Math.max(1500, Math.round(outro.durationMs || 2800)))
    : 0;
  return {
    coverMs,
    introMs,
    mainMs,
    outroMs,
    totalMs: coverMs + introMs + mainMs + outroMs,
  };
}

export interface CanvasStyle {
  aspectRatio: AspectRatioPreset;
  padding: number;
  borderRadius: number;
  backgroundGradient: [string, string];
  showCursor: boolean;
  cursorScale: number;
  showCursorTrail: boolean;
  showRipple: boolean;
  showFocusRing: boolean;
  watermarkText?: string;
  camera3d?: Camera3DStyle;
  background?: BackgroundStyle;
  windowChrome?: WindowChromeStyle;
  shadow?: ShadowStyle;
  cover?: CoverPageStyle;
  introCard?: IntroCardStyle;
  outroCard?: OutroCardStyle;
  activePresetId?: string;
}

export interface EditProject {
  version: '2.0';
  sessionId: string;
  sourceDurationMs: number;
  viewportWidth?: number;
  viewportHeight?: number;
  clips: VideoClip[];
  zooms: ZoomSegment[];
  captions: CaptionItem[];
  annotations: AnnotationItem[];
  audioClips?: AudioClip[];
  style: CanvasStyle;
}

export interface MappedOutputPoint {
  clipIndex: number;
  clip: VideoClip;
  sourceMs: number;
  clipOutputStartMs: number;
  clipOutputEndMs: number;
  isHolding?: boolean;
}

export class TimelineMapper {
  private readonly clips: VideoClip[];
  private readonly ranges: Array<{
    clip: VideoClip;
    clipIndex: number;
    outStart: number;
    playEnd: number;
    outEnd: number;
    holdMs: number;
  }>;
  private readonly totalOutputMs: number;

  constructor(clips: VideoClip[]) {
    this.clips = clips.filter((c) => c.sourceEndMs > c.sourceStartMs && c.speed > 0);
    this.ranges = [];
    let cursor = 0;
    for (let i = 0; i < this.clips.length; i++) {
      const clip = this.clips[i];
      const playDur = (clip.sourceEndMs - clip.sourceStartMs) / clip.speed;
      const holdMs = Math.max(0, clip.holdEndMs ?? 0);
      const playEnd = cursor + playDur;
      const outEnd = playEnd + holdMs;
      this.ranges.push({
        clip,
        clipIndex: i,
        outStart: cursor,
        playEnd,
        outEnd,
        holdMs,
      });
      cursor = outEnd;
    }
    this.totalOutputMs = cursor;
  }

  getTotalOutputDurationMs(): number {
    return this.totalOutputMs;
  }

  getClipRanges() {
    return this.ranges;
  }

  outputToSource(outputMs: number): MappedOutputPoint | null {
    if (this.ranges.length === 0) return null;
    const clamped = Math.min(this.totalOutputMs, Math.max(0, outputMs));
    for (let i = 0; i < this.ranges.length; i++) {
      const r = this.ranges[i];
      const isLast = i === this.ranges.length - 1;
      if (clamped < r.outEnd || (isLast && clamped <= r.outEnd)) {
        if (r.holdMs > 0 && clamped >= r.playEnd) {
          return {
            clipIndex: r.clipIndex,
            clip: r.clip,
            sourceMs: r.clip.sourceEndMs,
            clipOutputStartMs: r.outStart,
            clipOutputEndMs: r.outEnd,
            isHolding: true,
          };
        }
        const localOut = Math.max(0, clamped - r.outStart);
        const sourceMs = Math.min(
          r.clip.sourceEndMs,
          r.clip.sourceStartMs + localOut * r.clip.speed
        );
        return {
          clipIndex: r.clipIndex,
          clip: r.clip,
          sourceMs,
          clipOutputStartMs: r.outStart,
          clipOutputEndMs: r.outEnd,
          isHolding: false,
        };
      }
    }
    const last = this.ranges[this.ranges.length - 1];
    return {
      clipIndex: last.clipIndex,
      clip: last.clip,
      sourceMs: last.clip.sourceEndMs,
      clipOutputStartMs: last.outStart,
      clipOutputEndMs: last.outEnd,
      isHolding: last.holdMs > 0,
    };
  }

  sourceToOutput(sourceMs: number): number | null {
    let fallback: number | null = null;
    for (const r of this.ranges) {
      if (sourceMs >= r.clip.sourceStartMs && sourceMs < r.clip.sourceEndMs) {
        return r.outStart + (sourceMs - r.clip.sourceStartMs) / r.clip.speed;
      }
      if (sourceMs === r.clip.sourceEndMs) {
        fallback = r.outStart + (sourceMs - r.clip.sourceStartMs) / r.clip.speed;
      }
    }
    return fallback;
  }

  /**
   * Maps a source interval [startMs, endMs] to visible output intervals (clamped to kept clips).
   */
  sourceIntervalToOutputRanges(
    startMs: number,
    endMs: number
  ): Array<{ outStart: number; outEnd: number }> {
    const out: Array<{ outStart: number; outEnd: number }> = [];
    for (const r of this.ranges) {
      const overlapStart = Math.max(startMs, r.clip.sourceStartMs);
      const overlapEnd = Math.min(endMs, r.clip.sourceEndMs);
      if (overlapEnd > overlapStart) {
        const baseEnd = r.outStart + (overlapEnd - r.clip.sourceStartMs) / r.clip.speed;
        const extendHold = r.holdMs > 0 && endMs >= r.clip.sourceEndMs ? r.holdMs : 0;
        out.push({
          outStart: r.outStart + (overlapStart - r.clip.sourceStartMs) / r.clip.speed,
          outEnd: baseEnd + extendHold,
        });
      }
    }
    return out;
  }
}

export function splitClipAtOutputTime(
  clips: VideoClip[],
  outputMs: number,
  minClipMs = 150
): VideoClip[] {
  const mapper = new TimelineMapper(clips);
  const mapped = mapper.outputToSource(outputMs);
  if (!mapped || mapped.isHolding) return clips;

  const { clip, clipIndex, sourceMs } = mapped;
  if (
    sourceMs - clip.sourceStartMs < minClipMs ||
    clip.sourceEndMs - sourceMs < minClipMs
  ) {
    return clips;
  }

  const left: VideoClip = {
    ...clip,
    id: `${clip.id}_a_${Date.now().toString(36).slice(-3)}`,
    sourceEndMs: Math.round(sourceMs),
    holdEndMs: undefined,
  };
  const right: VideoClip = {
    ...clip,
    id: `${clip.id}_b_${Date.now().toString(36).slice(-3)}`,
    sourceStartMs: Math.round(sourceMs),
    holdEndMs: clip.holdEndMs,
  };

  return [...clips.slice(0, clipIndex), left, right, ...clips.slice(clipIndex + 1)];
}

export function createDefaultCanvasStyle(config?: Partial<RecordingConfig>): CanvasStyle {
  return {
    aspectRatio: '16:9',
    padding: config?.framePadding ?? 28,
    borderRadius: 14,
    backgroundGradient: config?.backgroundGradient ?? ['#0f172a', '#1e1b4b'],
    showCursor: config?.showCursor ?? true,
    cursorScale: 1.0,
    showCursorTrail: config?.showCursorTrail ?? true,
    showRipple: config?.showRipple ?? true,
    showFocusRing: config?.showFocusRing ?? true,
    watermarkText: '',
  };
}

export function createInitialEditProject(params: {
  sessionId: string;
  durationMs: number;
  events: InteractionEvent[];
  config?: Partial<RecordingConfig>;
  viewportWidth?: number;
  viewportHeight?: number;
  isRawCapture?: boolean;
}): EditProject {
  const safeDuration = Math.max(200, Math.round(params.durationMs));
  const cfg = params.config;
  const holdMs = cfg?.holdMs ?? 1100;
  const typingIdleMs = cfg?.typingIdleMs ?? 1800;
  const springPreset: SpringPreset = cfg?.springPreset ?? 'smooth';

  const clips: VideoClip[] = [
    {
      id: 'clip_0',
      sourceStartMs: 0,
      sourceEndMs: safeDuration,
      speed: 1.0,
    },
  ];

  // For legacy baked-in recordings (isRawCapture === false), avoid double-zooming by leaving zooms empty
  const zooms: ZoomSegment[] = [];
  const captions: CaptionItem[] = [];

  if (params.isRawCapture !== false && cfg?.autoZoomEnabled !== false) {
    const zoomEvents = params.events
      .filter((e) => e.type === 'click' || e.type === 'input' || e.type === 'select' || e.type === 'ai_focus')
      .sort((a, b) => a.timestampMs - b.timestampMs);

    for (const ev of zoomEvents) {
      const startMs = Math.max(0, Math.round(ev.timestampMs - 120));
      const dur =
        ev.durationMs ?? (ev.type === 'input' ? typingIdleMs : holdMs);
      const endMs = Math.min(safeDuration, Math.round(ev.timestampMs + dur));
      const scale =
        ev.zoom ??
        (ev.type === 'input'
          ? cfg?.inputZoom ?? 2.0
          : ev.type === 'select'
            ? cfg?.selectZoom ?? 1.75
            : cfg?.clickZoom ?? 1.8);
      const normX = ev.normRect ? ev.normRect.x + ev.normRect.width / 2 : ev.normX;
      const normY = ev.normRect ? ev.normRect.y + ev.normRect.height / 2 : ev.normY;

      const prev = zooms[zooms.length - 1];
      // Merge jittery nearby zooms (< 450ms gap and close in screen space)
      if (
        prev &&
        startMs - prev.endMs < 450 &&
        Math.hypot(prev.normX - normX, prev.normY - normY) < 0.22
      ) {
        prev.endMs = Math.max(prev.endMs, endMs);
        prev.normX = (prev.normX + normX) / 2;
        prev.normY = (prev.normY + normY) / 2;
        prev.scale = Math.max(prev.scale, scale);
      } else {
        zooms.push({
          id: `zoom_${zooms.length + 1}`,
          startMs,
          endMs: Math.max(startMs + 300, endMs),
          normX,
          normY,
          scale,
          springPreset,
          sourceEventId: ev.id,
        });
      }
    }
  }

  if (params.isRawCapture !== false) {
    const captionEvents = params.events
      .filter((e) => e.type === 'caption' && e.label?.trim())
      .sort((a, b) => a.timestampMs - b.timestampMs);

    for (const ev of captionEvents) {
      const startMs = Math.max(0, Math.round(ev.timestampMs));
      const endMs = Math.min(safeDuration, Math.round(startMs + (ev.durationMs ?? 2400)));
      captions.push({
        id: `cap_${captions.length + 1}`,
        startMs,
        endMs: Math.max(startMs + 400, endMs),
        text: ev.label!.trim(),
        position: 'bottom',
        aiGenerated: false,
      });
    }

    // If no explicit caption events were emitted during recording, pre-populate natural captions
    // from meaningful clicks/inputs/selects (excluding markers & sensitive inputs).
    if (captions.length === 0 && cfg?.showCaptions !== false) {
      const meaningful = params.events
        .filter((e) => {
          if (e.sensitive) return false;
          if (e.type !== 'click' && e.type !== 'input' && e.type !== 'select') return false;
          const label = (e.label ?? '').trim();
          if (label.length < 2 || /^[\d\s\p{P}\p{S}]+$/u.test(label)) return false;
          return true;
        })
        .sort((a, b) => a.timestampMs - b.timestampMs);

      let step = 0;
      for (const ev of meaningful) {
        const startMs = Math.max(0, Math.round(ev.timestampMs));
        const prev = captions[captions.length - 1];
        if (prev && startMs - prev.startMs < 700) continue;
        step += 1;
        const prefix =
          ev.type === 'click' ? '点击' : ev.type === 'input' ? '输入' : '选择';
        const cleanLabel = ev.label!.trim().slice(0, 32);
        const endMs = Math.min(safeDuration, startMs + 2200);
        if (prev && prev.endMs > startMs) {
          prev.endMs = Math.max(prev.startMs + 400, startMs - 50);
        }
        captions.push({
          id: `cap_auto_${step}`,
          startMs,
          endMs: Math.max(startMs + 400, endMs),
          text: `${prefix}${cleanLabel}`,
          position: 'bottom',
          aiGenerated: true,
        });
      }
    }
  }

  // Auto-generate privacy blur masks for sensitive fields detected during capture (P0-2)
  const annotations: AnnotationItem[] = [];
  if (params.isRawCapture !== false) {
    const sensitiveEvents = params.events.filter((e) => e.sensitive && e.normRect);
    for (const ev of sensitiveEvents) {
      const rect = ev.normRect!;
      const alreadyCovered = annotations.some(
        (a) =>
          a.type === 'blur' &&
          Math.abs(a.normRect.x - rect.x) < 0.04 &&
          Math.abs(a.normRect.y - rect.y) < 0.04
      );
      if (!alreadyCovered) {
        annotations.push({
          id: `blur_auto_${annotations.length + 1}`,
          type: 'blur',
          startMs: 0,
          endMs: safeDuration,
          normRect: rect,
          blurPx: 18,
          label: '自动隐私打码（敏感输入）',
        });
      }
    }
  }

  return {
    version: '2.0',
    sessionId: params.sessionId,
    sourceDurationMs: safeDuration,
    viewportWidth: params.viewportWidth,
    viewportHeight: params.viewportHeight,
    clips,
    zooms,
    captions,
    annotations,
    audioClips: [],
    style: createDefaultCanvasStyle(cfg),
  };
}

export class HistoryStack<T> {
  private past: T[] = [];
  private present: T;
  private future: T[] = [];
  private readonly maxDepth: number;

  constructor(initial: T, maxDepth = 60) {
    this.present = initial;
    this.maxDepth = maxDepth;
  }

  get current(): T {
    return this.present;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  push(next: T): T {
    this.past.push(this.present);
    if (this.past.length > this.maxDepth) {
      this.past.shift();
    }
    this.present = next;
    this.future = [];
    return this.present;
  }

  undo(): T {
    if (!this.past.length) return this.present;
    this.future.push(this.present);
    this.present = this.past.pop()!;
    return this.present;
  }

  redo(): T {
    if (!this.future.length) return this.present;
    this.past.push(this.present);
    this.present = this.future.pop()!;
    return this.present;
  }
}

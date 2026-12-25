export type ResolutionPreset = '720p' | '1080p' | '2k' | 'native';
export type FpsOption = 24 | 30 | 60;
export type VideoFormatOption = 'auto' | 'mp4' | 'webm';
export type SpringPreset = 'slow' | 'smooth' | 'snappy';

export interface RecordingConfig {
  resolution: ResolutionPreset;
  fps: FpsOption;
  bitrateMbps: number;
  format: VideoFormatOption;
  captureAudio: boolean;
  autoZoomEnabled: boolean;
  clickZoom: number;
  inputZoom: number;
  selectZoom: number;
  springPreset: SpringPreset;
  holdMs: number;
  typingIdleMs: number;
  showRipple: boolean;
  showFocusRing: boolean;
  showCaptions: boolean;
  showCursor: boolean;
  showCursorTrail: boolean;
  aiSpeed: number;
  framePadding: number;
  backgroundGradient: [string, string];
  /** Explicit opt-in for MAIN-world page API automation (defaults to false for security) */
  enablePageApi?: boolean;
}

export interface NormRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type InteractionEventType =
  | 'click'
  | 'input'
  | 'select'
  | 'ai_focus'
  | 'marker'
  | 'caption'
  | 'move';

export interface InteractionEvent {
  id: string;
  type: InteractionEventType;
  timestampMs: number;
  normX: number;
  normY: number;
  normRect?: NormRect;
  label?: string;
  zoom?: number;
  durationMs?: number;
  selector?: string;
  viewportWidth?: number;
  viewportHeight?: number;
  /** Marks password/token/private inputs so labels are redacted and Studio auto-suggests blur */
  sensitive?: boolean;
}

export type RecorderState = 'idle' | 'armed' | 'recording' | 'paused' | 'processing';

export type RecordingWarning =
  | 'STATIC_VIDEO_FRAMES'
  | 'NO_INTERACTIONS_CAPTURED'
  | 'NO_CURSOR_SAMPLES'
  | 'TAB_BACKGROUND_DURING_REC'
  | 'SINGLE_URL_ENTIRE_SESSION'
  | 'CHUNK_WRITE_ERROR';

export interface RecordingHealth {
  sampledFrames: number;
  changedFrameSamples: number;
  motionRatio: number;
  eventCount: number;
  cursorSampleCount: number;
  initialUrl: string;
  finalUrl: string;
  visitedUrls: string[];
  wasBackgrounded: boolean;
  chunkWriteErrors: number;
  warnings: RecordingWarning[];
}

export interface RecorderStatus {
  ok: boolean;
  version: string;
  state: RecorderState;
  armed: boolean;
  tabId: number | null;
  sessionId: string | null;
  elapsedMs: number;
  eventCount: number;
  config: RecordingConfig;
  lastSessionId: string | null;
  armedOrigin?: string | null;
  armedTabUrl?: string | null;
  isArmedTabActive?: boolean;
  activeTabMatchesArmed?: boolean;
  visitedUrls?: string[];
  hint?: string;
}

export interface ActionResult {
  ok: boolean;
  state: RecorderState;
  message?: string;
  error?: string;
  hint?: string;
  sessionId?: string;
}

export interface StopResult extends ActionResult {
  sessionId?: string;
  durationMs?: number;
  mimeType?: string;
  sizeBytes?: number;
  eventCount?: number;
  health?: RecordingHealth;
}

export interface ExportResult {
  ok: boolean;
  filename?: string;
  mimeType?: string;
  sizeBytes?: number;
  downloadId?: number;
  error?: string;
  hint?: string;
}

export interface FocusOptions {
  zoom?: number;
  durationMs?: number;
  label?: string;
  showRing?: boolean;
}

export interface GifExportOptions {
  mode: 'range' | 'frames';
  startMs?: number;
  endMs?: number;
  frameTimestampsMs?: number[];
  frameDelayMs?: number;
  frameDelaysMs?: number[];
  fps: number;
  width: number;
  maxColors: number;
  dither: boolean;
  speed: number;
  loop: number;
  filename?: string;
}

export interface CursorSample {
  timestampMs: number;
  normX: number;
  normY: number;
  pressed?: boolean;
}

export interface RecordingSessionMeta {
  id: string;
  title: string;
  url: string;
  createdAt: number;
  durationMs: number;
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
  config: RecordingConfig;
  events: InteractionEvent[];
  isRawCapture?: boolean;
  cursorTrack?: CursorSample[];
  viewportWidth?: number;
  viewportHeight?: number;
  editProject?: import('./edit-project').EditProject;
  health?: RecordingHealth;
  /** Compact JPEG data URL thumbnail captured from cover frame or first frame */
  thumbnailDataUrl?: string;
}

export interface RecordingSessionRecord extends RecordingSessionMeta {
  videoBlob: Blob;
}

export interface DraftSessionMeta {
  id: string;
  title: string;
  url: string;
  createdAt: number;
  updatedAt: number;
  durationMs: number;
  width: number;
  height: number;
  mimeType: string;
  chunkCount: number;
  sizeBytes: number;
  config: RecordingConfig;
  events: InteractionEvent[];
  cursorTrack?: CursorSample[];
  viewportWidth?: number;
  viewportHeight?: number;
}

export interface CameraState {
  x: number;
  y: number;
  scale: number;
  targetX: number;
  targetY: number;
  targetScale: number;
}

export interface ContentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SourceCrop {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface ActiveRipple {
  id: string;
  normX: number;
  normY: number;
  startMs: number;
  durationMs: number;
}

export interface ActiveFocusRing {
  normRect: NormRect;
  label?: string;
  expiresAtMs: number;
  kind: 'input' | 'select' | 'ai_focus';
}

export interface ActiveCaption {
  text: string;
  startMs: number;
  expiresAtMs: number;
}

export interface CursorOverlay {
  normX: number;
  normY: number;
  pressed: boolean;
  visible: boolean;
}

export interface CursorTrailPoint {
  normX: number;
  normY: number;
  timestampMs: number;
}

export interface CompositorOverlays {
  ripples: ActiveRipple[];
  focusRing: ActiveFocusRing | null;
  caption: ActiveCaption | null;
  cursor: CursorOverlay | null;
  cursorTrail: CursorTrailPoint[];
  viewportWidth?: number;
  viewportHeight?: number;
  nowMs: number;
}

export interface RecorderHelpSchema {
  name: string;
  version: string;
  description: string;
  methods: Record<string, string>;
  hints: Record<string, string>;
}

export const DEFAULT_RECORDING_CONFIG: RecordingConfig = {
  resolution: '1080p',
  fps: 60,
  bitrateMbps: 14,
  format: 'auto',
  captureAudio: false,
  autoZoomEnabled: true,
  clickZoom: 1.8,
  inputZoom: 2.0,
  selectZoom: 1.75,
  springPreset: 'smooth',
  holdMs: 1100,
  typingIdleMs: 1800,
  showRipple: true,
  showFocusRing: true,
  showCaptions: true,
  showCursor: true,
  showCursorTrail: true,
  aiSpeed: 1.0,
  framePadding: 28,
  backgroundGradient: ['#0f172a', '#1e1b4b'],
  enablePageApi: false,
};

export const DEFAULT_GIF_OPTIONS: GifExportOptions = {
  mode: 'range',
  fps: 12,
  width: 800,
  maxColors: 256,
  dither: true,
  speed: 1,
  loop: 0,
};

export function resolveDimensions(
  preset: ResolutionPreset,
  nativeWidth: number,
  nativeHeight: number
): { width: number; height: number } {
  const safeW = Math.max(320, Math.round(nativeWidth || 1920));
  const safeH = Math.max(240, Math.round(nativeHeight || 1080));
  const aspect = safeW / safeH;

  if (preset === 'native') {
    return { width: safeW - (safeW % 2), height: safeH - (safeH % 2) };
  }

  const targetHeight = preset === '720p' ? 720 : preset === '2k' ? 1440 : 1080;
  const width = Math.round(targetHeight * aspect);
  return {
    width: width - (width % 2),
    height: targetHeight - (targetHeight % 2),
  };
}

import type {
  ActionResult,
  ExportResult,
  FocusOptions,
  GifExportOptions,
  InteractionEvent,
  RecorderHelpSchema,
  RecorderStatus,
  RecordingConfig,
  StopResult,
} from '../shared/types';

const PROTOCOL_VERSION = '2.2.2';
const SOURCE_MAIN = 'EGO_RECORDER_MAIN';
const SOURCE_BRIDGE = 'EGO_RECORDER_BRIDGE';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timer: number;
}

const pending = new Map<string, PendingCall>();
let seq = 0;

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window || !event.data || event.data.source !== SOURCE_BRIDGE) {
    return;
  }
  const { requestId, response, error } = event.data as {
    requestId: string;
    response?: unknown;
    error?: string;
  };
  const entry = pending.get(requestId);
  if (!entry) return;
  pending.delete(requestId);
  window.clearTimeout(entry.timer);
  if (error) {
    entry.reject(new Error(error));
  } else {
    entry.resolve(response);
  }
});

function callBridge<T>(action: string, payload?: unknown, timeoutMs = 30000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const requestId = `ego_req_${Date.now()}_${++seq}`;
    const timer = window.setTimeout(() => {
      pending.delete(requestId);
      resolve({
        ok: false,
        state: 'idle',
        error: `Bridge timeout after ${timeoutMs}ms for action "${action}"`,
        hint: 'ENSURE_EXTENSION_LOADED_AND_RELOAD_PAGE',
      } as unknown as T);
    }, timeoutMs);

    pending.set(requestId, {
      resolve: resolve as (v: unknown) => void,
      reject,
      timer,
    });

    window.postMessage(
      {
        source: SOURCE_MAIN,
        requestId,
        action,
        payload,
      },
      '*'
    );
  });
}

const HELP_SCHEMA: RecorderHelpSchema = {
  name: 'Wosix Studio 2.2.2',
  version: PROTOCOL_VERSION,
  description:
    'AI-friendly Web demo recorder with Screen Studio spring zoom, auto interaction tracking, health diagnostics, and headless video/GIF export.',
  methods: {
    'help()': 'Return self-describing protocol schema and hints.',
    'getStatus()': 'Return recorder state (idle | armed | recording | paused | processing), armedTabUrl, isArmedTabActive, visitedUrls, config, and sessionId.',
    'configure(partial)': 'Update recording resolution, fps, bitrateMbps, zoom factors, springPreset, captions, etc.',
    'start(options?)': 'Start recording the current armed tab (auto-focuses armed tab). Requires armed === true.',
    'pause()': 'Pause active recording.',
    'resume()': 'Resume paused recording.',
    'stop({ openStudio? })': 'Stop recording, persist video + timeline + health diagnostics to IndexedDB, and optionally open Studio.',
    'focus(selectorOrPoint, opts?)': 'Smoothly spring-zoom to a CSS selector or {x, y} viewport coordinates.',
    'resetZoom()': 'Smoothly return camera to 1.0x full viewport.',
    'caption(text, durationMs?)': 'Show a bottom step caption overlay in the recorded video.',
    'mark(label)': 'Insert a named keyframe marker in the timeline (auto-selected in Studio GIF Cherry-Pick).',
    'getTimeline()': 'Return all captured interaction events and markers for the active/last session.',
    'exportVideo(filename?)': 'Download the recorded MP4/WebM video.',
    'exportGif(options?)': 'Encode and download a palette-optimized GIF (range or cherry-picked frames) in background Worker.',
    'openStudio(sessionId?)': 'Open the visual Studio editor for trimming, packaging, voiceover, and export.',
  },
  hints: {
    ARM_REQUIRED_OR_USE_CDP_FALLBACK:
      'Chrome MV3 requires one user gesture (click extension icon "开启 AI 待命" / Alt+Shift+R) on the target tab to arm tabCapture.',
  },
};

export interface EgoRecorderGlobalAPI {
  version: string;
  help(): RecorderHelpSchema;
  getStatus(): Promise<RecorderStatus>;
  configure(partial: Partial<RecordingConfig>): Promise<RecordingConfig>;
  start(options?: Partial<RecordingConfig>): Promise<ActionResult>;
  pause(): Promise<ActionResult>;
  resume(): Promise<ActionResult>;
  stop(options?: { openStudio?: boolean }): Promise<StopResult>;
  focus(target: string | { x: number; y: number }, opts?: FocusOptions): Promise<ActionResult>;
  resetZoom(): Promise<ActionResult>;
  caption(text: string, durationMs?: number): Promise<ActionResult>;
  mark(label: string): Promise<ActionResult>;
  getTimeline(): Promise<InteractionEvent[]>;
  exportVideo(filename?: string): Promise<ExportResult>;
  exportGif(options?: Partial<GifExportOptions>): Promise<ExportResult>;
  openStudio(sessionId?: string): Promise<ActionResult>;
}

const api: EgoRecorderGlobalAPI = {
  version: PROTOCOL_VERSION,
  help: () => HELP_SCHEMA,
  getStatus: () => callBridge<RecorderStatus>('getStatus'),
  configure: (partial) => callBridge<RecordingConfig>('configure', partial),
  start: (options) => callBridge<ActionResult>('start', options),
  pause: () => callBridge<ActionResult>('pause'),
  resume: () => callBridge<ActionResult>('resume'),
  stop: (options) => callBridge<StopResult>('stop', options),
  focus: (target, opts) => callBridge<ActionResult>('focus', { target, opts }),
  resetZoom: () => callBridge<ActionResult>('resetZoom'),
  caption: (text, durationMs) => callBridge<ActionResult>('caption', { text, durationMs }),
  mark: (label) => callBridge<ActionResult>('mark', { label }),
  getTimeline: () => callBridge<InteractionEvent[]>('getTimeline'),
  exportVideo: (filename) => callBridge<ExportResult>('exportVideo', { filename }),
  exportGif: (options) => callBridge<ExportResult>('exportGif', options, 120000),
  openStudio: (sessionId) => callBridge<ActionResult>('openStudio', { sessionId }),
};

Object.defineProperty(window, '__EGO_RECORDER__', {
  value: api,
  writable: false,
  configurable: true,
});

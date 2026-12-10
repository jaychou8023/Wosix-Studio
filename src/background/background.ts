import {
  ActionResult,
  DEFAULT_RECORDING_CONFIG,
  ExportResult,
  GifExportOptions,
  InteractionEvent,
  RecorderState,
  RecorderStatus,
  RecordingConfig,
  StopResult,
} from '../shared/types';
import { loadRecordingConfig, saveRecordingConfig } from '../core/storage';

const VERSION = '1.1.0';
const OFFSCREEN_PATH = 'offscreen.html';

interface BackgroundState {
  state: RecorderState;
  armedTabId: number | null;
  sessionId: string | null;
  lastSessionId: string | null;
  startedAtMs: number;
  pausedAtMs: number | null;
  pausedTotalMs: number;
  events: InteractionEvent[];
  lastTimeline: InteractionEvent[];
  config: RecordingConfig;
}

const bg: BackgroundState = {
  state: 'idle',
  armedTabId: null,
  sessionId: null,
  lastSessionId: null,
  startedAtMs: 0,
  pausedAtMs: null,
  pausedTotalMs: 0,
  events: [],
  lastTimeline: [],
  config: { ...DEFAULT_RECORDING_CONFIG },
};

loadRecordingConfig().then((cfg) => {
  bg.config = cfg;
});

function getElapsedMs(): number {
  if (bg.state === 'recording') {
    return Math.max(0, Date.now() - bg.startedAtMs - bg.pausedTotalMs);
  }
  if (bg.state === 'paused' && bg.pausedAtMs !== null) {
    return Math.max(0, bg.pausedAtMs - bg.startedAtMs - bg.pausedTotalMs);
  }
  return 0;
}

function buildStatus(senderTabId?: number): RecorderStatus {
  const isDifferentTab =
    senderTabId !== undefined && bg.armedTabId !== null && bg.armedTabId !== senderTabId;
  return {
    ok: true,
    version: VERSION,
    state: bg.state,
    armed: bg.armedTabId !== null && bg.state !== 'idle' && !isDifferentTab,
    tabId: bg.armedTabId,
    sessionId: bg.sessionId,
    elapsedMs: getElapsedMs(),
    eventCount: bg.events.length,
    config: bg.config,
    lastSessionId: bg.lastSessionId,
    hint: isDifferentTab
      ? 'ARMED_ON_OTHER_TAB'
      : bg.armedTabId === null
        ? 'ARM_REQUIRED_OR_USE_CDP_FALLBACK'
        : undefined,
  };
}

function broadcastState(): void {
  chrome.runtime
    .sendMessage({
      type: 'STATE_BROADCAST',
      status: buildStatus(),
      recentEvents: bg.events.slice(-40),
    })
    .catch(() => {
      // No UI listeners open
    });
}

async function ensureOffscreenDocument(): Promise<void> {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [offscreenUrl],
  });
  if (existing.length > 0) return;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.BLOBS],
    justification: 'Capture tab video stream, composite spring zoom canvas, and encode video/GIF.',
  });
}

async function sendToOffscreen<T = Record<string, unknown>>(
  type: string,
  payload?: Record<string, unknown>
): Promise<T> {
  await ensureOffscreenDocument();
  return (await chrome.runtime.sendMessage({
    target: 'offscreen',
    type,
    payload,
  })) as T;
}

async function armTab(tabId: number, autoStart = false): Promise<ActionResult> {
  try {
    const streamId = await new Promise<string>((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
        if (chrome.runtime.lastError || !id) {
          reject(new Error(chrome.runtime.lastError?.message || 'Failed to acquire tabCapture streamId'));
        } else {
          resolve(id);
        }
      });
    });

    const res = await sendToOffscreen<{ ok: boolean; error?: string }>('OFFSCREEN_INIT_STREAM', {
      streamId,
      tabId,
      captureAudio: bg.config.captureAudio,
    });

    if (!res?.ok) {
      return {
        ok: false,
        state: bg.state,
        error: res?.error || 'Offscreen stream initialization failed',
      };
    }

    bg.armedTabId = tabId;
    bg.state = 'armed';
    broadcastState();

    if (autoStart) {
      return await startRecording();
    }

    return {
      ok: true,
      state: bg.state,
      message: 'Tab armed for AI & manual recording (persists across navigations).',
    };
  } catch (err) {
    return {
      ok: false,
      state: bg.state,
      error: err instanceof Error ? err.message : String(err),
      hint: 'ARM_REQUIRED_OR_USE_CDP_FALLBACK',
    };
  }
}

async function startRecording(options?: Partial<RecordingConfig>): Promise<ActionResult> {
  if (options && Object.keys(options).length > 0) {
    bg.config = await saveRecordingConfig(options);
  }

  if (bg.state === 'recording') {
    return { ok: true, state: 'recording', sessionId: bg.sessionId ?? undefined, message: 'Already recording' };
  }

  if (bg.armedTabId === null) {
    return {
      ok: false,
      state: 'idle',
      error: 'Tab capture stream is not armed yet.',
      hint: 'ARM_REQUIRED_OR_USE_CDP_FALLBACK',
    };
  }

  let tabTitle = 'Ego Demo Recording';
  let tabUrl = '';
  let viewportWidth: number | undefined;
  let viewportHeight: number | undefined;
  try {
    const tab = await chrome.tabs.get(bg.armedTabId);
    tabTitle = tab.title || tabTitle;
    tabUrl = tab.url || tabUrl;
    if (tab.width && tab.height && tab.width > 0 && tab.height > 0) {
      viewportWidth = tab.width;
      viewportHeight = tab.height;
    }
  } catch {
    // ignore
  }

  const sessionId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  bg.sessionId = sessionId;
  bg.startedAtMs = Date.now();
  bg.pausedAtMs = null;
  bg.pausedTotalMs = 0;
  bg.events = [];

  const res = await sendToOffscreen<{ ok: boolean; error?: string }>('OFFSCREEN_START_RECORDING', {
    sessionId,
    title: tabTitle,
    url: tabUrl,
    viewportWidth,
    viewportHeight,
    config: bg.config,
  });

  if (!res?.ok) {
    bg.sessionId = null;
    return {
      ok: false,
      state: bg.state,
      error: res?.error || 'Failed to start MediaRecorder in offscreen document',
    };
  }

  bg.state = 'recording';
  broadcastState();
  return { ok: true, state: 'recording', sessionId, message: 'Recording started' };
}

async function pauseRecording(): Promise<ActionResult> {
  if (bg.state !== 'recording') {
    return { ok: false, state: bg.state, error: 'Not currently recording' };
  }
  await sendToOffscreen('OFFSCREEN_PAUSE_RECORDING');
  bg.state = 'paused';
  bg.pausedAtMs = Date.now();
  broadcastState();
  return { ok: true, state: 'paused', sessionId: bg.sessionId ?? undefined };
}

async function resumeRecording(): Promise<ActionResult> {
  if (bg.state !== 'paused') {
    return { ok: false, state: bg.state, error: 'Recorder is not paused' };
  }
  await sendToOffscreen('OFFSCREEN_RESUME_RECORDING');
  if (bg.pausedAtMs !== null) {
    bg.pausedTotalMs += Date.now() - bg.pausedAtMs;
  }
  bg.pausedAtMs = null;
  bg.state = 'recording';
  broadcastState();
  return { ok: true, state: 'recording', sessionId: bg.sessionId ?? undefined };
}

async function stopRecording(openStudio = false): Promise<StopResult> {
  if (bg.state !== 'recording' && bg.state !== 'paused') {
    return { ok: false, state: bg.state, error: 'No active recording to stop' };
  }

  bg.state = 'processing';
  broadcastState();

  const res = await sendToOffscreen<{
    ok: boolean;
    sessionId?: string;
    durationMs?: number;
    mimeType?: string;
    sizeBytes?: number;
    error?: string;
  }>('OFFSCREEN_STOP_RECORDING', {
    events: bg.events,
  });

  bg.lastTimeline = [...bg.events];
  if (res?.sessionId) {
    bg.lastSessionId = res.sessionId;
  }
  bg.sessionId = null;
  bg.state = bg.armedTabId !== null ? 'armed' : 'idle';
  broadcastState();

  if (openStudio && bg.lastSessionId) {
    await openStudioTab(bg.lastSessionId);
  }

  return {
    ok: Boolean(res?.ok),
    state: bg.state,
    sessionId: res?.sessionId,
    durationMs: res?.durationMs,
    mimeType: res?.mimeType,
    sizeBytes: res?.sizeBytes,
    eventCount: bg.lastTimeline.length,
    error: res?.error,
  };
}

async function openStudioTab(sessionId?: string): Promise<ActionResult> {
  const id = sessionId || bg.lastSessionId || '';
  const url = chrome.runtime.getURL(`studio.html${id ? `?session=${encodeURIComponent(id)}` : ''}`);
  await chrome.tabs.create({ url });
  return { ok: true, state: bg.state, sessionId: id || undefined };
}

async function triggerDownload(url: string, filename: string): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    chrome.downloads.download({ url, filename, saveAs: false }, (downloadId) => {
      if (chrome.runtime.lastError || typeof downloadId !== 'number') {
        reject(new Error(chrome.runtime.lastError?.message || 'Download failed'));
      } else {
        resolve(downloadId);
      }
    });
  });
}

async function handleExportVideo(filename?: string, sessionId?: string): Promise<ExportResult> {
  const targetId = sessionId || bg.lastSessionId;
  if (!targetId) {
    return { ok: false, error: 'No recorded session available to export' };
  }
  const res = await sendToOffscreen<{
    ok: boolean;
    url?: string;
    mimeType?: string;
    sizeBytes?: number;
    error?: string;
  }>('OFFSCREEN_PREPARE_VIDEO_DOWNLOAD', { sessionId: targetId });

  if (!res?.ok || !res.url) {
    return { ok: false, error: res?.error || 'Failed to prepare video download' };
  }
  const ext = res.mimeType?.includes('mp4') ? 'mp4' : 'webm';
  const finalName = filename || `ego-demo-${targetId}.${ext}`;
  const downloadId = await triggerDownload(res.url, finalName);
  return {
    ok: true,
    filename: finalName,
    mimeType: res.mimeType,
    sizeBytes: res.sizeBytes,
    downloadId,
  };
}

async function handleExportGif(
  options?: Partial<GifExportOptions>,
  sessionId?: string
): Promise<ExportResult> {
  const targetId = sessionId || bg.lastSessionId;
  if (!targetId) {
    return { ok: false, error: 'No recorded session available to export as GIF' };
  }
  const res = await sendToOffscreen<{
    ok: boolean;
    url?: string;
    sizeBytes?: number;
    error?: string;
  }>('OFFSCREEN_EXPORT_GIF', { sessionId: targetId, options });

  if (!res?.ok || !res.url) {
    return { ok: false, error: res?.error || 'Failed to encode GIF in offscreen worker' };
  }
  const finalName = options?.filename || `ego-demo-${targetId}.gif`;
  const downloadId = await triggerDownload(res.url, finalName);
  return {
    ok: true,
    filename: finalName,
    mimeType: 'image/gif',
    sizeBytes: res.sizeBytes,
    downloadId,
  };
}

function recordAndForwardEvent(rawEvent: InteractionEvent): void {
  const relativeMs = bg.state === 'recording' ? getElapsedMs() : 0;
  const event: InteractionEvent = {
    ...rawEvent,
    timestampMs: relativeMs,
  };
  if (event.type === 'move') {
    if (bg.armedTabId !== null) {
      sendToOffscreen('OFFSCREEN_CAMERA_EVENT', { event }).catch(() => {});
    }
    return;
  }
  if (bg.state === 'recording') {
    bg.events.push(event);
  }
  if (bg.armedTabId !== null) {
    sendToOffscreen('OFFSCREEN_CAMERA_EVENT', { event }).catch(() => {});
  }
  broadcastState();
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === bg.armedTabId) {
    bg.armedTabId = null;
    bg.state = 'idle';
    sendToOffscreen('OFFSCREEN_RELEASE_STREAM').catch(() => {});
    broadcastState();
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-recording') return;
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!activeTab?.id) return;

  if (bg.state === 'recording' || bg.state === 'paused') {
    await stopRecording(true);
  } else if (bg.state === 'armed') {
    await startRecording();
  } else {
    await armTab(activeTab.id, true);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === 'offscreen') return false;

  (async () => {
    switch (message?.type) {
      case 'INTERACTION_EVENT': {
        if (bg.armedTabId !== null && sender.tab?.id && sender.tab.id !== bg.armedTabId) {
          sendResponse({ ok: true, ignored: true });
          return;
        }
        recordAndForwardEvent(message.event as InteractionEvent);
        sendResponse({ ok: true });
        return;
      }

      case 'UI_GET_STATUS': {
        sendResponse({ status: buildStatus(), recentEvents: bg.events.slice(-40) });
        return;
      }

      case 'UI_UPDATE_CONFIG': {
        bg.config = await saveRecordingConfig(message.config as Partial<RecordingConfig>);
        if (bg.armedTabId !== null) {
          await sendToOffscreen('OFFSCREEN_UPDATE_CONFIG', { config: bg.config }).catch(() => {});
        }
        broadcastState();
        sendResponse({ ok: true, config: bg.config });
        return;
      }

      case 'UI_ARM_TAB': {
        const tabId = message.tabId as number;
        const autoStart = Boolean(message.autoStart);
        sendResponse(await armTab(tabId, autoStart));
        return;
      }

      case 'UI_START_RECORDING': {
        sendResponse(await startRecording(message.config as Partial<RecordingConfig> | undefined));
        return;
      }

      case 'UI_PAUSE_RECORDING': {
        sendResponse(await pauseRecording());
        return;
      }

      case 'UI_RESUME_RECORDING': {
        sendResponse(await resumeRecording());
        return;
      }

      case 'UI_STOP_RECORDING': {
        sendResponse(await stopRecording(Boolean(message.openStudio)));
        return;
      }

      case 'UI_DISARM': {
        bg.armedTabId = null;
        bg.state = 'idle';
        await sendToOffscreen('OFFSCREEN_RELEASE_STREAM').catch(() => {});
        broadcastState();
        sendResponse({ ok: true, state: 'idle' });
        return;
      }

      case 'UI_OPEN_STUDIO': {
        sendResponse(await openStudioTab(message.sessionId as string | undefined));
        return;
      }

      case 'UI_ADD_MARKER': {
        recordAndForwardEvent({
          id: `mk_${Date.now()}`,
          type: 'marker',
          timestampMs: getElapsedMs(),
          normX: 0.5,
          normY: 0.5,
          label: String(message.label || 'Marker'),
        });
        sendResponse({ ok: true });
        return;
      }

      case 'UI_ADD_CAPTION': {
        recordAndForwardEvent({
          id: `cap_${Date.now()}`,
          type: 'caption',
          timestampMs: getElapsedMs(),
          normX: 0.5,
          normY: 0.9,
          label: String(message.text || ''),
          durationMs: Number(message.durationMs) || 2600,
        });
        sendResponse({ ok: true });
        return;
      }

      case 'AI_CONTROL': {
        const action = message.action as string;
        const payload = (message.payload ?? {}) as Record<string, unknown>;
        const senderTabId = sender.tab?.id;
        const isWrongTab =
          senderTabId !== undefined && bg.armedTabId !== null && senderTabId !== bg.armedTabId;

        if (action === 'getStatus') {
          sendResponse(buildStatus(senderTabId));
          return;
        }
        if (action === 'configure') {
          bg.config = await saveRecordingConfig(payload as Partial<RecordingConfig>);
          if (bg.armedTabId !== null) {
            await sendToOffscreen('OFFSCREEN_UPDATE_CONFIG', { config: bg.config }).catch(() => {});
          }
          broadcastState();
          sendResponse(bg.config);
          return;
        }
        if (action === 'start') {
          if (isWrongTab) {
            sendResponse({
              ok: false,
              state: bg.state,
              error: `Recorder is armed on tab ${bg.armedTabId}, not current tab ${senderTabId}. Please re-arm on this tab.`,
              hint: 'ARMED_ON_OTHER_TAB',
            });
            return;
          }
          sendResponse(await startRecording(payload as Partial<RecordingConfig>));
          return;
        }
        if (action === 'pause') {
          sendResponse(await pauseRecording());
          return;
        }
        if (action === 'resume') {
          sendResponse(await resumeRecording());
          return;
        }
        if (action === 'stop') {
          sendResponse(await stopRecording(Boolean(payload.openStudio)));
          return;
        }
        if (action === 'focus') {
          if (isWrongTab) {
            sendResponse({ ok: false, state: bg.state, hint: 'ARMED_ON_OTHER_TAB' });
            return;
          }
          recordAndForwardEvent({
            id: `ai_${Date.now()}`,
            timestampMs: getElapsedMs(),
            ...(payload as Omit<InteractionEvent, 'id' | 'timestampMs'>),
          });
          sendResponse({ ok: true, state: bg.state });
          return;
        }
        if (action === 'resetZoom') {
          if (bg.armedTabId !== null && !isWrongTab) {
            await sendToOffscreen('OFFSCREEN_RESET_ZOOM').catch(() => {});
          }
          sendResponse({ ok: true, state: bg.state });
          return;
        }
        if (action === 'caption') {
          if (isWrongTab) {
            sendResponse({ ok: false, state: bg.state, hint: 'ARMED_ON_OTHER_TAB' });
            return;
          }
          recordAndForwardEvent({
            id: `cap_${Date.now()}`,
            type: 'caption',
            timestampMs: getElapsedMs(),
            normX: 0.5,
            normY: 0.9,
            label: String(payload.text || ''),
            durationMs: typeof payload.durationMs === 'number' ? payload.durationMs : 2500,
          });
          sendResponse({ ok: true, state: bg.state });
          return;
        }
        if (action === 'mark') {
          if (isWrongTab) {
            sendResponse({ ok: false, state: bg.state, hint: 'ARMED_ON_OTHER_TAB' });
            return;
          }
          recordAndForwardEvent({
            id: `mk_${Date.now()}`,
            type: 'marker',
            timestampMs: getElapsedMs(),
            normX: 0.5,
            normY: 0.5,
            label: String(payload.label || 'AI Marker'),
          });
          sendResponse({ ok: true, state: bg.state });
          return;
        }
        if (action === 'getTimeline') {
          sendResponse(bg.state === 'recording' ? bg.events : bg.lastTimeline);
          return;
        }
        if (action === 'exportVideo') {
          sendResponse(await handleExportVideo(payload.filename as string | undefined));
          return;
        }
        if (action === 'exportGif') {
          sendResponse(await handleExportGif(payload as Partial<GifExportOptions>));
          return;
        }
        if (action === 'openStudio') {
          sendResponse(await openStudioTab(payload.sessionId as string | undefined));
          return;
        }

        sendResponse({ ok: false, state: bg.state, error: `Unknown AI action: ${action}` });
        return;
      }

      default:
        sendResponse({ ok: false, error: 'Unhandled message type' });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  });

  return true;
});

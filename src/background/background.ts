import {
  ActionResult,
  DEFAULT_RECORDING_CONFIG,
  ExportResult,
  GifExportOptions,
  InteractionEvent,
  RecorderState,
  RecorderStatus,
  RecordingConfig,
  RecordingHealth,
  StopResult,
} from '../shared/types';
import { loadRecordingConfig, saveRecordingConfig } from '../core/storage';

const VERSION = '2.2.2';
const OFFSCREEN_PATH = 'offscreen.html';
const SW_SESSION_STATE_KEY = 'wosix_sw_state_v1';

interface BackgroundState {
  state: RecorderState;
  armedTabId: number | null;
  armedWindowId: number | null;
  armedOrigin: string | null;
  armedTabUrl: string | null;
  activeTabId: number | null;
  initialUrl: string;
  visitedUrls: string[];
  wasBackgrounded: boolean;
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
  armedWindowId: null,
  armedOrigin: null,
  armedTabUrl: null,
  activeTabId: null,
  initialUrl: '',
  visitedUrls: [],
  wasBackgrounded: false,
  sessionId: null,
  lastSessionId: null,
  startedAtMs: 0,
  pausedAtMs: null,
  pausedTotalMs: 0,
  events: [],
  lastTimeline: [],
  config: { ...DEFAULT_RECORDING_CONFIG },
};

function trackVisitedUrl(url?: string | null): void {
  const clean = (url || '').trim();
  if (!clean) return;
  bg.armedTabUrl = clean;
  if (bg.state === 'recording' || bg.state === 'paused') {
    if (!bg.visitedUrls.includes(clean) && bg.visitedUrls.length < 50) {
      bg.visitedUrls.push(clean);
    }
  }
}

function safeOrigin(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function persistSessionState(): void {
  try {
    chrome.storage.session
      ?.set({
        [SW_SESSION_STATE_KEY]: {
          state: bg.state,
          armedTabId: bg.armedTabId,
          armedWindowId: bg.armedWindowId,
          armedOrigin: bg.armedOrigin,
          armedTabUrl: bg.armedTabUrl,
          initialUrl: bg.initialUrl,
          visitedUrls: bg.visitedUrls.slice(-50),
          wasBackgrounded: bg.wasBackgrounded,
          sessionId: bg.sessionId,
          lastSessionId: bg.lastSessionId,
          startedAtMs: bg.startedAtMs,
          pausedAtMs: bg.pausedAtMs,
          pausedTotalMs: bg.pausedTotalMs,
          events: bg.events.slice(-400),
          lastTimeline: bg.lastTimeline.slice(-400),
        },
      })
      .catch(() => {});
  } catch {
    // ignore in environments without storage.session
  }
}

function updateExtensionBadge(): void {
  try {
    if (bg.state === 'recording') {
      const onOtherTab =
        bg.activeTabId !== null && bg.armedTabId !== null && bg.activeTabId !== bg.armedTabId;
      chrome.action.setBadgeText({ text: onOtherTab ? 'BG' : 'REC' });
      chrome.action.setBadgeBackgroundColor({ color: onOtherTab ? '#f59e0b' : '#ef4444' });
    } else if (bg.state === 'paused') {
      chrome.action.setBadgeText({ text: 'II' });
      chrome.action.setBadgeBackgroundColor({ color: '#eab308' });
    } else if (bg.state === 'armed') {
      chrome.action.setBadgeText({ text: 'ON' });
      chrome.action.setBadgeBackgroundColor({ color: '#0ea5e9' });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  } catch {
    // ignore
  }
}

async function hasExistingOffscreen(): Promise<boolean> {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [offscreenUrl],
  });
  return existing.length > 0;
}

/**
 * Rehydrates Service Worker state from chrome.storage.session and reconciles with live Offscreen document (P0-3).
 */
const readyPromise: Promise<void> = (async () => {
  bg.config = await loadRecordingConfig();
  try {
    const stored = await chrome.storage.session?.get(SW_SESSION_STATE_KEY);
    const saved = stored?.[SW_SESSION_STATE_KEY] as Partial<BackgroundState> | undefined;
    if (saved) {
      bg.state = saved.state ?? 'idle';
      bg.armedTabId = saved.armedTabId ?? null;
      bg.armedWindowId = saved.armedWindowId ?? null;
      bg.armedOrigin = saved.armedOrigin ?? null;
      bg.armedTabUrl = saved.armedTabUrl ?? null;
      bg.initialUrl = saved.initialUrl ?? '';
      bg.visitedUrls = Array.isArray(saved.visitedUrls) ? saved.visitedUrls : [];
      bg.wasBackgrounded = Boolean(saved.wasBackgrounded);
      bg.sessionId = saved.sessionId ?? null;
      bg.lastSessionId = saved.lastSessionId ?? null;
      bg.startedAtMs = saved.startedAtMs ?? 0;
      bg.pausedAtMs = saved.pausedAtMs ?? null;
      bg.pausedTotalMs = saved.pausedTotalMs ?? 0;
      bg.events = Array.isArray(saved.events) ? saved.events : [];
      bg.lastTimeline = Array.isArray(saved.lastTimeline) ? saved.lastTimeline : [];
    }

    // Reconcile with live offscreen document if SW woke up from sleep
    if (bg.state !== 'idle') {
      const offscreenAlive = await hasExistingOffscreen();
      if (!offscreenAlive) {
        bg.state = 'idle';
        bg.armedTabId = null;
        bg.armedOrigin = null;
        bg.sessionId = null;
        persistSessionState();
      } else {
        const ping = await chrome.runtime
          .sendMessage({ target: 'offscreen', type: 'OFFSCREEN_PING_STATE' })
          .catch(() => null) as {
          ok?: boolean;
          hasStream?: boolean;
          isRecording?: boolean;
          isPaused?: boolean;
          sessionId?: string | null;
        } | null;

        if (!ping?.hasStream) {
          bg.state = 'idle';
          bg.armedTabId = null;
          bg.armedOrigin = null;
          bg.sessionId = null;
        } else if (ping.isRecording) {
          bg.state = ping.isPaused ? 'paused' : 'recording';
          if (ping.sessionId) bg.sessionId = ping.sessionId;
        } else {
          bg.state = 'armed';
          bg.sessionId = null;
        }
        persistSessionState();
      }
    }
  } catch {
    // ignore hydration errors
  }
  updateExtensionBadge();
})();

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
  const isArmedTabActive =
    bg.armedTabId === null || bg.activeTabId === null || bg.activeTabId === bg.armedTabId;
  return {
    ok: true,
    version: VERSION,
    state: bg.state,
    armed: bg.armedTabId !== null && bg.state !== 'idle' && !isDifferentTab,
    tabId: bg.armedTabId,
    armedOrigin: bg.armedOrigin,
    armedTabUrl: bg.armedTabUrl,
    isArmedTabActive,
    activeTabMatchesArmed: isArmedTabActive,
    visitedUrls: bg.visitedUrls.slice(-20),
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
  persistSessionState();
  updateExtensionBadge();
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
  if (await hasExistingOffscreen()) return;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.BLOBS],
    justification: 'Capture tab video stream, persist chunked drafts, and encode video/GIF.',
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
    let tabOrigin: string | null = null;
    let tabUrl: string | null = null;
    let tabWindowId: number | null = null;
    try {
      const tab = await chrome.tabs.get(tabId);
      tabOrigin = safeOrigin(tab.url);
      tabUrl = tab.url || null;
      tabWindowId = typeof tab.windowId === 'number' ? tab.windowId : null;
    } catch {
      // ignore
    }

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
    bg.armedWindowId = tabWindowId;
    bg.armedOrigin = tabOrigin;
    bg.armedTabUrl = tabUrl;
    bg.activeTabId = tabId;
    bg.state = 'armed';
    broadcastState();

    if (autoStart) {
      return await startRecording();
    }

    return {
      ok: true,
      state: bg.state,
      message: 'Tab armed for AI & manual recording (scoped to authorized tab & origin).',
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

  let tabTitle = 'Wosix Demo Recording';
  let tabUrl = '';
  let viewportWidth: number | undefined;
  let viewportHeight: number | undefined;
  try {
    // Ensure the armed tab is active in the foreground so tabCapture compositor keeps streaming frames
    await chrome.tabs.update(bg.armedTabId, { active: true }).catch(() => {});
    const tab = await chrome.tabs.get(bg.armedTabId);
    tabTitle = tab.title || tabTitle;
    tabUrl = tab.url || tabUrl;
    bg.armedOrigin = safeOrigin(tab.url) ?? bg.armedOrigin;
    bg.armedTabUrl = tabUrl || bg.armedTabUrl;
    bg.activeTabId = bg.armedTabId;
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
  bg.initialUrl = tabUrl;
  bg.visitedUrls = tabUrl ? [tabUrl] : [];
  bg.wasBackgrounded = false;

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

  let finalUrl = bg.armedTabUrl || bg.initialUrl;
  if (bg.armedTabId !== null) {
    try {
      const tab = await chrome.tabs.get(bg.armedTabId);
      if (tab.url) {
        finalUrl = tab.url;
        trackVisitedUrl(tab.url);
      }
    } catch {
      // ignore
    }
  }

  const res = await sendToOffscreen<{
    ok: boolean;
    sessionId?: string;
    durationMs?: number;
    mimeType?: string;
    sizeBytes?: number;
    health?: RecordingHealth;
    error?: string;
  }>('OFFSCREEN_STOP_RECORDING', {
    events: bg.events,
    metaExtras: {
      initialUrl: bg.initialUrl,
      finalUrl,
      visitedUrls: bg.visitedUrls,
      wasBackgrounded: bg.wasBackgrounded,
    },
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
    health: res?.health,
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
  const finalName = filename || `wosix-demo-${targetId}.${ext}`;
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
  const finalName = options?.filename || `wosix-demo-${targetId}.gif`;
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

/**
 * Verifies whether a MAIN-world page API call comes from the authorized armed Tab.
 * Option 1A: scope strictly to the user-authorized tabId, allowing same-tab navigations
 * (including SSO / cross-origin redirects after login) while updating armedOrigin & visitedUrls.
 */
function verifyPageApiSender(sender: chrome.runtime.MessageSender): {
  authorized: boolean;
  reason?: string;
} {
  const senderTabId = sender.tab?.id;
  if (senderTabId === undefined || bg.armedTabId === null || senderTabId !== bg.armedTabId) {
    return { authorized: false, reason: 'PAGE_API_UNAUTHORIZED_TAB' };
  }
  const senderUrl = sender.url || sender.tab?.url;
  if (senderUrl) {
    trackVisitedUrl(senderUrl);
    const nextOrigin = safeOrigin(senderUrl);
    if (nextOrigin && nextOrigin !== bg.armedOrigin) {
      bg.armedOrigin = nextOrigin;
      persistSessionState();
    }
  }
  return { authorized: true };
}

// Multi-tab guard (P1-5): track same-window active tab changes, URL navigations, and rescue recording if armed tab closes
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  await readyPromise;
  // Ignore tab switches in other Chrome windows so multi-window / multi-Space workflows don't false-positive
  if (bg.armedWindowId !== null && windowId !== bg.armedWindowId) {
    return;
  }
  bg.activeTabId = tabId;
  if (bg.state === 'recording' || bg.state === 'paused') {
    if (bg.armedTabId !== null && tabId !== bg.armedTabId) {
      bg.wasBackgrounded = true;
    }
    broadcastState();
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  await readyPromise;
  if (bg.armedTabId === null || tabId !== bg.armedTabId) return;
  const nextUrl = changeInfo.url || tab.url;
  if (nextUrl && nextUrl !== bg.armedTabUrl) {
    trackVisitedUrl(nextUrl);
    const nextOrigin = safeOrigin(nextUrl);
    if (nextOrigin) bg.armedOrigin = nextOrigin;
    persistSessionState();
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await readyPromise;
  if (tabId === bg.armedTabId) {
    // Rescue active recording before releasing stream so footage is never lost (P1-5)
    if (bg.state === 'recording' || bg.state === 'paused') {
      await stopRecording(false).catch(() => {});
    }
    bg.armedTabId = null;
    bg.armedOrigin = null;
    bg.state = 'idle';
    await sendToOffscreen('OFFSCREEN_RELEASE_STREAM').catch(() => {});
    broadcastState();
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  await readyPromise;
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
    await readyPromise;

    switch (message?.type) {
      case 'INTERACTION_EVENT': {
        if (bg.armedTabId === null || sender.tab?.id !== bg.armedTabId) {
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

      case 'UI_FOCUS_ARMED_TAB': {
        if (bg.armedTabId !== null) {
          await chrome.tabs.update(bg.armedTabId, { active: true }).catch(() => {});
        }
        sendResponse({ ok: true });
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
        bg.armedOrigin = null;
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
        const auth = verifyPageApiSender(sender);

        // Unauthorized web pages get minimal redacted status and zero write/read privileges (P0-1)
        if (action === 'getStatus') {
          if (!auth.authorized) {
            sendResponse({
              ok: true,
              version: VERSION,
              state: 'idle',
              armed: false,
              tabId: null,
              sessionId: null,
              elapsedMs: 0,
              eventCount: 0,
              config: DEFAULT_RECORDING_CONFIG,
              lastSessionId: null,
              hint: auth.reason || 'ARM_REQUIRED_OR_USE_CDP_FALLBACK',
            });
            return;
          }
          sendResponse(buildStatus(sender.tab?.id));
          return;
        }

        if (!auth.authorized) {
          sendResponse({
            ok: false,
            state: 'idle',
            error: 'Page API call rejected: this tab/origin is not authorized.',
            hint: auth.reason || 'PAGE_API_UNAUTHORIZED',
          });
          return;
        }

        // High-privilege exfiltration/download actions require explicit enablePageApi opt-in
        const highPrivActions = new Set(['getTimeline', 'exportVideo', 'exportGif']);
        if (highPrivActions.has(action) && !bg.config.enablePageApi) {
          sendResponse({
            ok: false,
            state: bg.state,
            error: 'Page API export/timeline access is disabled by default for security.',
            hint: 'ENABLE_PAGE_API_IN_EXTENSION_SETTINGS',
          });
          return;
        }

        if (action === 'configure') {
          const safePartial = { ...(payload as Partial<RecordingConfig>) };
          // Prevent page scripts from self-escalating enablePageApi
          delete safePartial.enablePageApi;
          bg.config = await saveRecordingConfig(safePartial);
          if (bg.armedTabId !== null) {
            await sendToOffscreen('OFFSCREEN_UPDATE_CONFIG', { config: bg.config }).catch(() => {});
          }
          broadcastState();
          sendResponse(bg.config);
          return;
        }
        if (action === 'start') {
          const safeOpts = { ...(payload as Partial<RecordingConfig>) };
          delete safeOpts.enablePageApi;
          sendResponse(await startRecording(safeOpts));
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
          recordAndForwardEvent({
            id: `ai_${Date.now()}`,
            timestampMs: getElapsedMs(),
            ...(payload as Omit<InteractionEvent, 'id' | 'timestampMs'>),
          });
          sendResponse({ ok: true, state: bg.state });
          return;
        }
        if (action === 'resetZoom') {
          await sendToOffscreen('OFFSCREEN_RESET_ZOOM').catch(() => {});
          sendResponse({ ok: true, state: bg.state });
          return;
        }
        if (action === 'caption') {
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

import { computeContentRect } from '../core/camera-engine';
import {
  evaluateRecordingHealth,
  FRAME_SAMPLE_H,
  FRAME_SAMPLE_W,
  isFrameChanged,
  rgbaToLumaSamples,
} from '../core/recording-health';
import {
  appendRecordingChunk,
  deleteDraftSession,
  getRecordingSession,
  readRecordingChunks,
  saveDraftSessionMeta,
  saveRecordingSession,
} from '../core/storage';
import { createInitialEditProject } from '../shared/edit-project';
import {
  CursorSample,
  DEFAULT_GIF_OPTIONS,
  DEFAULT_RECORDING_CONFIG,
  GifExportOptions,
  InteractionEvent,
  RecordingConfig,
  RecordingHealth,
  resolveDimensions,
} from '../shared/types';

const MAX_CURSOR_SAMPLES = 18000;

let tabStream: MediaStream | null = null;
let mediaRecorder: MediaRecorder | null = null;
let renderTimer: number | null = null;
let currentConfig: RecordingConfig = { ...DEFAULT_RECORDING_CONFIG };
let cursorTrack: CursorSample[] = [];
let draftEvents: InteractionEvent[] = [];
let latestViewportWidth: number | undefined;
let latestViewportHeight: number | undefined;
let chunkSeq = 0;
let totalChunkBytes = 0;
let chunkWriteErrors = 0;
let pendingChunkWrites: Promise<void> = Promise.resolve();

// Lightweight 16x9 luma sampler for motion / frozen-frame detection
const sampleCanvas = document.createElement('canvas');
sampleCanvas.width = FRAME_SAMPLE_W;
sampleCanvas.height = FRAME_SAMPLE_H;
const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
let prevFrameSample: Uint8Array | null = null;
let sampledFrames = 0;
let changedFrameSamples = 0;
let lastFrameSampleAt = 0;

let activeMeta: {
  sessionId: string;
  title: string;
  url: string;
  createdAt: number;
  startedAt: number;
  width: number;
  height: number;
  mimeType: string;
} | null = null;

const videoEl = document.getElementById('source-video') as HTMLVideoElement;
const canvasEl = document.getElementById('compositor-canvas') as HTMLCanvasElement;
const ctx = canvasEl.getContext('2d', { alpha: false })!;

function pickBestMimeType(format: RecordingConfig['format']): string {
  const mp4Candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/mp4',
  ];
  const webmCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const list =
    format === 'mp4'
      ? [...mp4Candidates, ...webmCandidates]
      : format === 'webm'
        ? [...webmCandidates, ...mp4Candidates]
        : [...mp4Candidates, ...webmCandidates];

  for (const mime of list) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

async function waitForVideoFrameReady(video: HTMLVideoElement, timeoutMs = 3000): Promise<boolean> {
  if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
    return true;
  }
  return await new Promise<boolean>((resolve) => {
    const start = performance.now();
    const timer = window.setInterval(() => {
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        window.clearInterval(timer);
        resolve(true);
      } else if (performance.now() - start >= timeoutMs) {
        window.clearInterval(timer);
        resolve(false);
      }
    }, 60);
  });
}

function sampleFrameMotion(): void {
  if (!sampleCtx || !activeMeta) return;
  const now = performance.now();
  if (now - lastFrameSampleAt < 950) return;
  lastFrameSampleAt = now;
  try {
    sampleCtx.drawImage(canvasEl, 0, 0, FRAME_SAMPLE_W, FRAME_SAMPLE_H);
    const img = sampleCtx.getImageData(0, 0, FRAME_SAMPLE_W, FRAME_SAMPLE_H);
    const luma = rgbaToLumaSamples(img.data);
    sampledFrames += 1;
    if (prevFrameSample) {
      if (isFrameChanged(prevFrameSample, luma, FRAME_SAMPLE_W, FRAME_SAMPLE_H)) {
        changedFrameSamples += 1;
      }
    }
    prevFrameSample = luma;
  } catch {
    // ignore transient canvas read errors
  }
}

async function initStream(streamId: string, captureAudio: boolean): Promise<{ ok: boolean; error?: string }> {
  try {
    if (tabStream) {
      tabStream.getTracks().forEach((t) => t.stop());
      tabStream = null;
    }

    const constraints: MediaStreamConstraints = {
      video: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
          maxWidth: 3840,
          maxHeight: 2160,
          maxFrameRate: 60,
        },
      } as unknown as MediaTrackConstraints,
      audio: captureAudio
        ? ({
            mandatory: {
              chromeMediaSource: 'tab',
              chromeMediaSourceId: streamId,
            },
          } as unknown as MediaTrackConstraints)
        : false,
    };

    tabStream = await navigator.mediaDevices.getUserMedia(constraints);
    videoEl.srcObject = tabStream;
    await videoEl.play();
    await waitForVideoFrameReady(videoEl, 2500);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function stopRenderLoop(): void {
  if (renderTimer !== null) {
    window.clearInterval(renderTimer);
    renderTimer = null;
  }
}

async function startRecording(payload: {
  sessionId: string;
  title: string;
  url: string;
  viewportWidth?: number;
  viewportHeight?: number;
  config: RecordingConfig;
}): Promise<{ ok: boolean; error?: string }> {
  if (!tabStream) {
    return { ok: false, error: 'Tab stream is not initialized' };
  }

  currentConfig = { ...DEFAULT_RECORDING_CONFIG, ...payload.config };
  cursorTrack = [];
  draftEvents = [];
  latestViewportWidth = payload.viewportWidth;
  latestViewportHeight = payload.viewportHeight;
  chunkSeq = 0;
  totalChunkBytes = 0;
  chunkWriteErrors = 0;
  prevFrameSample = null;
  sampledFrames = 0;
  changedFrameSamples = 0;
  lastFrameSampleAt = 0;
  pendingChunkWrites = Promise.resolve();

  await waitForVideoFrameReady(videoEl, 2000);
  const srcW = videoEl.videoWidth || 1920;
  const srcH = videoEl.videoHeight || 1080;
  const initialContent = computeContentRect(srcW, srcH, latestViewportWidth, latestViewportHeight);
  const dims = resolveDimensions(currentConfig.resolution, initialContent.width, initialContent.height);

  canvasEl.width = dims.width;
  canvasEl.height = dims.height;

  const mimeType = pickBestMimeType(currentConfig.format);
  const canvasStream = canvasEl.captureStream(currentConfig.fps);
  if (currentConfig.captureAudio) {
    tabStream.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
  }

  const now = Date.now();
  const startedAt = performance.now();
  activeMeta = {
    sessionId: payload.sessionId,
    title: payload.title,
    url: payload.url,
    createdAt: now,
    startedAt,
    width: dims.width,
    height: dims.height,
    mimeType,
  };

  // Persist initial crash-recovery draft metadata immediately (P0-3)
  await saveDraftSessionMeta({
    id: payload.sessionId,
    title: payload.title,
    url: payload.url,
    createdAt: now,
    updatedAt: now,
    durationMs: 0,
    width: dims.width,
    height: dims.height,
    mimeType,
    chunkCount: 0,
    sizeBytes: 0,
    config: currentConfig,
    events: [],
    cursorTrack: [],
    viewportWidth: latestViewportWidth,
    viewportHeight: latestViewportHeight,
  }).catch(() => {});

  const renderRawTick = () => {
    const vW = videoEl.videoWidth || srcW;
    const vH = videoEl.videoHeight || srcH;
    const contentRect = computeContentRect(vW, vH, latestViewportWidth, latestViewportHeight);
    const cw = canvasEl.width;
    const ch = canvasEl.height;
    const isOneToOne =
      Math.round(contentRect.width) === cw && Math.round(contentRect.height) === ch;

    ctx.fillStyle = '#0b0d13';
    ctx.fillRect(0, 0, cw, ch);
    if (isOneToOne) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        videoEl,
        Math.round(contentRect.x),
        Math.round(contentRect.y),
        cw,
        ch,
        0,
        0,
        cw,
        ch
      );
    } else {
      const scale = Math.min(
        cw / Math.max(1, contentRect.width),
        ch / Math.max(1, contentRect.height)
      );
      const drawW = Math.max(1, Math.round(contentRect.width * scale));
      const drawH = Math.max(1, Math.round(contentRect.height * scale));
      const drawX = Math.floor((cw - drawW) / 2);
      const drawY = Math.floor((ch - drawH) / 2);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        videoEl,
        contentRect.x,
        contentRect.y,
        contentRect.width,
        contentRect.height,
        drawX,
        drawY,
        drawW,
        drawH
      );
    }
    sampleFrameMotion();
  };

  renderRawTick();
  stopRenderLoop();
  renderTimer = window.setInterval(renderRawTick, Math.max(8, Math.round(1000 / currentConfig.fps)));

  const bitrateFloorMbps =
    currentConfig.resolution === '2k' || currentConfig.resolution === 'native'
      ? 20
      : currentConfig.resolution === '720p'
        ? 8
        : 14;
  const effectiveBitrateMbps = Math.max(currentConfig.bitrateMbps || 0, bitrateFloorMbps);

  mediaRecorder = new MediaRecorder(canvasStream, {
    mimeType,
    videoBitsPerSecond: Math.round(effectiveBitrateMbps * 1_000_000),
  });

  // Stream chunks directly to IndexedDB every 2s to cap RAM usage and survive crashes (P0-3 & P1-4)
  mediaRecorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0 && activeMeta) {
      const seq = chunkSeq++;
      const chunkBlob = ev.data;
      const metaSnapshot = activeMeta;
      totalChunkBytes += chunkBlob.size;

      pendingChunkWrites = pendingChunkWrites
        .then(async () => {
          await appendRecordingChunk(metaSnapshot.sessionId, seq, chunkBlob);
          await saveDraftSessionMeta({
            id: metaSnapshot.sessionId,
            title: metaSnapshot.title,
            url: metaSnapshot.url,
            createdAt: metaSnapshot.createdAt,
            updatedAt: Date.now(),
            durationMs: Math.max(200, Math.round(performance.now() - metaSnapshot.startedAt)),
            width: metaSnapshot.width,
            height: metaSnapshot.height,
            mimeType: metaSnapshot.mimeType,
            chunkCount: seq + 1,
            sizeBytes: totalChunkBytes,
            config: currentConfig,
            events: draftEvents.slice(-500),
            cursorTrack: cursorTrack.slice(-MAX_CURSOR_SAMPLES),
            viewportWidth: latestViewportWidth,
            viewportHeight: latestViewportHeight,
          });
        })
        .catch(() => {
          chunkWriteErrors += 1;
        });
    }
  };

  mediaRecorder.start(2000);
  return { ok: true };
}

async function stopRecording(
  events: InteractionEvent[],
  metaExtras?: {
    initialUrl?: string;
    finalUrl?: string;
    visitedUrls?: string[];
    wasBackgrounded?: boolean;
  }
): Promise<{
  ok: boolean;
  sessionId?: string;
  durationMs?: number;
  mimeType?: string;
  sizeBytes?: number;
  health?: RecordingHealth;
  error?: string;
}> {
  if (!mediaRecorder || !activeMeta) {
    return { ok: false, error: 'MediaRecorder is not active' };
  }

  const meta = activeMeta;
  const recorder = mediaRecorder;

  // Capture one final frame motion sample before stopping
  sampleFrameMotion();

  await new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
    if (recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      resolve();
    }
  });

  stopRenderLoop();
  mediaRecorder = null;
  activeMeta = null;

  // Wait for final chunk IndexedDB writes to finish, then assemble Blob from IDB
  await pendingChunkWrites;
  const persistedChunks = await readRecordingChunks(meta.sessionId);
  const blob = new Blob(persistedChunks, { type: meta.mimeType });

  const durationMs = Math.max(200, Math.round(performance.now() - meta.startedAt));
  const mergedEvents = events.length > 0 ? events : draftEvents;
  const health = evaluateRecordingHealth({
    durationMs,
    sampledFrames,
    changedFrameSamples,
    eventCount: mergedEvents.length,
    cursorSampleCount: cursorTrack.length,
    initialUrl: metaExtras?.initialUrl || meta.url,
    finalUrl: metaExtras?.finalUrl || meta.url,
    visitedUrls: metaExtras?.visitedUrls ?? [meta.url],
    wasBackgrounded: Boolean(metaExtras?.wasBackgrounded),
    chunkWriteErrors,
  });

  const editProject = createInitialEditProject({
    sessionId: meta.sessionId,
    durationMs,
    events: mergedEvents,
    config: currentConfig,
    viewportWidth: latestViewportWidth,
    viewportHeight: latestViewportHeight,
    isRawCapture: true,
  });

  await saveRecordingSession({
    id: meta.sessionId,
    title: meta.title,
    url: metaExtras?.finalUrl || meta.url,
    createdAt: meta.createdAt,
    durationMs,
    width: meta.width,
    height: meta.height,
    mimeType: meta.mimeType,
    sizeBytes: blob.size,
    config: currentConfig,
    events: mergedEvents,
    isRawCapture: true,
    cursorTrack: [...cursorTrack],
    viewportWidth: latestViewportWidth,
    viewportHeight: latestViewportHeight,
    editProject,
    health,
    videoBlob: blob,
  });

  // Clean up temporary draft chunks now that final session is persisted
  await deleteDraftSession(meta.sessionId).catch(() => {});

  return {
    ok: true,
    sessionId: meta.sessionId,
    durationMs,
    mimeType: meta.mimeType,
    sizeBytes: blob.size,
    health,
  };
}

async function encodeSessionGifHeadless(
  sessionId: string,
  partialOpts?: Partial<GifExportOptions>
): Promise<{ ok: boolean; url?: string; sizeBytes?: number; error?: string }> {
  const session = await getRecordingSession(sessionId);
  if (!session) {
    return { ok: false, error: `Session not found: ${sessionId}` };
  }

  const opts: GifExportOptions = { ...DEFAULT_GIF_OPTIONS, ...partialOpts };
  const tempVideo = document.createElement('video');
  tempVideo.muted = true;
  tempVideo.playsInline = true;
  const srcUrl = URL.createObjectURL(session.videoBlob);
  tempVideo.src = srcUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      tempVideo.onloadedmetadata = () => resolve();
      tempVideo.onerror = () => reject(new Error('Failed to load recorded video for GIF export'));
    });

    const durationMs =
      Number.isFinite(tempVideo.duration) && tempVideo.duration > 0
        ? tempVideo.duration * 1000
        : session.durationMs;

    const timestamps: number[] = [];
    const delays: number[] = [];

    if (opts.mode === 'frames' && opts.frameTimestampsMs?.length) {
      for (let i = 0; i < opts.frameTimestampsMs.length; i++) {
        timestamps.push(Math.min(durationMs, Math.max(0, opts.frameTimestampsMs[i])));
        delays.push(opts.frameDelaysMs?.[i] ?? opts.frameDelayMs ?? Math.round(1000 / opts.fps));
      }
    } else {
      const startMs = Math.max(0, opts.startMs ?? 0);
      const endMs = Math.min(durationMs, opts.endMs ?? durationMs);
      const stepMs = (1000 / Math.max(1, opts.fps)) * Math.max(0.25, opts.speed);
      const frameDelay = Math.max(20, Math.round(1000 / Math.max(1, opts.fps)));
      for (let t = startMs; t <= endMs; t += stepMs) {
        timestamps.push(t);
        delays.push(frameDelay);
        if (timestamps.length >= 240) break;
      }
    }

    const outW = Math.max(160, Math.min(1280, Math.round(opts.width)));
    const aspect =
      (tempVideo.videoWidth || session.width || 16) / (tempVideo.videoHeight || session.height || 9);
    const outH = Math.max(90, Math.round(outW / aspect));

    const scratch = document.createElement('canvas');
    scratch.width = outW;
    scratch.height = outH;
    const sctx = scratch.getContext('2d', { willReadFrequently: true })!;

    const frames: Array<{ rgba: Uint8ClampedArray; width: number; height: number; delayMs: number }> = [];

    for (let i = 0; i < timestamps.length; i++) {
      tempVideo.currentTime = timestamps[i] / 1000;
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          tempVideo.removeEventListener('seeked', onSeeked);
          resolve();
        };
        tempVideo.addEventListener('seeked', onSeeked, { once: true });
      });
      sctx.drawImage(tempVideo, 0, 0, outW, outH);
      const img = sctx.getImageData(0, 0, outW, outH);
      frames.push({
        rgba: img.data,
        width: outW,
        height: outH,
        delayMs: delays[i],
      });
    }

    const gifBytes = await new Promise<Uint8Array>((resolve, reject) => {
      const worker = new Worker(chrome.runtime.getURL('gif-worker.js'));
      worker.onmessage = (ev) => {
        const data = ev.data as { type: string; bytes?: Uint8Array; error?: string };
        if (data.type === 'done' && data.bytes) {
          worker.terminate();
          resolve(data.bytes);
        } else if (data.type === 'error') {
          worker.terminate();
          reject(new Error(data.error || 'GIF worker failed'));
        }
      };
      worker.onerror = (err) => {
        worker.terminate();
        reject(new Error(err.message || 'GIF worker crashed'));
      };
      worker.postMessage({
        frames,
        maxColors: opts.maxColors,
        dither: opts.dither,
        loop: opts.loop,
      });
    });

    const gifBlob = new Blob([gifBytes.slice()], { type: 'image/gif' });
    const gifUrl = URL.createObjectURL(gifBlob);
    // Auto-revoke download ObjectURL after 60s to prevent memory leaks (P1-4)
    window.setTimeout(() => URL.revokeObjectURL(gifUrl), 60000);
    return { ok: true, url: gifUrl, sizeBytes: gifBlob.size };
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== 'offscreen') return false;

  (async () => {
    const payload = (message.payload ?? {}) as Record<string, unknown>;
    switch (message.type) {
      case 'OFFSCREEN_PING_STATE':
        sendResponse({
          ok: true,
          hasStream: Boolean(tabStream && tabStream.active),
          isRecording: Boolean(mediaRecorder && mediaRecorder.state !== 'inactive'),
          isPaused: Boolean(mediaRecorder && mediaRecorder.state === 'paused'),
          sessionId: activeMeta?.sessionId ?? null,
        });
        return;

      case 'OFFSCREEN_INIT_STREAM':
        sendResponse(await initStream(String(payload.streamId), Boolean(payload.captureAudio)));
        return;

      case 'OFFSCREEN_RELEASE_STREAM':
        stopRenderLoop();
        if (tabStream) {
          tabStream.getTracks().forEach((t) => t.stop());
          tabStream = null;
        }
        sendResponse({ ok: true });
        return;

      case 'OFFSCREEN_START_RECORDING':
        sendResponse(
          await startRecording(
            payload as {
              sessionId: string;
              title: string;
              url: string;
              viewportWidth?: number;
              viewportHeight?: number;
              config: RecordingConfig;
            }
          )
        );
        return;

      case 'OFFSCREEN_PAUSE_RECORDING':
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          mediaRecorder.pause();
        }
        sendResponse({ ok: true });
        return;

      case 'OFFSCREEN_RESUME_RECORDING':
        if (mediaRecorder && mediaRecorder.state === 'paused') {
          mediaRecorder.resume();
        }
        sendResponse({ ok: true });
        return;

      case 'OFFSCREEN_STOP_RECORDING':
        sendResponse(
          await stopRecording(
            (payload.events as InteractionEvent[]) ?? [],
            payload.metaExtras as
              | {
                  initialUrl?: string;
                  finalUrl?: string;
                  visitedUrls?: string[];
                  wasBackgrounded?: boolean;
                }
              | undefined
          )
        );
        return;

      case 'OFFSCREEN_CAMERA_EVENT': {
        const ev = payload.event as InteractionEvent;
        if (ev.viewportWidth && ev.viewportHeight) {
          latestViewportWidth = ev.viewportWidth;
          latestViewportHeight = ev.viewportHeight;
        }
        if (activeMeta) {
          const ts = Math.max(0, Math.round(performance.now() - activeMeta.startedAt));
          if (ev.type !== 'move') {
            draftEvents.push({ ...ev, timestampMs: ts });
          }
          if (ev.type === 'move' || ev.type === 'click' || ev.type === 'input' || ev.type === 'ai_focus') {
            const nx = ev.normRect ? ev.normRect.x + ev.normRect.width / 2 : ev.normX;
            const ny = ev.normRect ? ev.normRect.y + ev.normRect.height / 2 : ev.normY;
            const last = cursorTrack[cursorTrack.length - 1];
            const movedDist = last ? Math.hypot(nx - last.normX, ny - last.normY) : 1;
            const dt = last ? ts - last.timestampMs : 999;
            // Spatial-temporal decimation + hard cap to control long-recording memory (P1-4)
            if (
              cursorTrack.length < MAX_CURSOR_SAMPLES &&
              (ev.type === 'click' || movedDist >= 0.0015 || dt >= 120)
            ) {
              cursorTrack.push({
                timestampMs: ts,
                normX: nx,
                normY: ny,
                pressed: ev.type === 'click',
              });
            }
          }
        }
        sendResponse({ ok: true });
        return;
      }

      case 'OFFSCREEN_RESET_ZOOM':
        sendResponse({ ok: true });
        return;

      case 'OFFSCREEN_UPDATE_CONFIG':
        currentConfig = { ...currentConfig, ...(payload.config as Partial<RecordingConfig>) };
        sendResponse({ ok: true });
        return;

      case 'OFFSCREEN_PREPARE_VIDEO_DOWNLOAD': {
        const session = await getRecordingSession(String(payload.sessionId));
        if (!session) {
          sendResponse({ ok: false, error: 'Session not found' });
          return;
        }
        const url = URL.createObjectURL(session.videoBlob);
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        sendResponse({
          ok: true,
          url,
          mimeType: session.mimeType,
          sizeBytes: session.videoBlob.size,
        });
        return;
      }

      case 'OFFSCREEN_EXPORT_GIF':
        sendResponse(
          await encodeSessionGifHeadless(
            String(payload.sessionId),
            payload.options as Partial<GifExportOptions> | undefined
          )
        );
        return;

      default:
        sendResponse({ ok: false, error: `Unknown offscreen message: ${message.type}` });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  });

  return true;
});

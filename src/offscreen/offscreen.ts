import { computeContentRect } from '../core/camera-engine';
import { getRecordingSession, saveRecordingSession } from '../core/storage';
import { createInitialEditProject } from '../shared/edit-project';
import {
  CursorSample,
  DEFAULT_GIF_OPTIONS,
  DEFAULT_RECORDING_CONFIG,
  GifExportOptions,
  InteractionEvent,
  RecordingConfig,
  resolveDimensions,
} from '../shared/types';

let tabStream: MediaStream | null = null;
let mediaRecorder: MediaRecorder | null = null;
let recordedChunks: Blob[] = [];
let renderTimer: number | null = null;
let currentConfig: RecordingConfig = { ...DEFAULT_RECORDING_CONFIG };
let cursorTrack: CursorSample[] = [];
let latestViewportWidth: number | undefined;
let latestViewportHeight: number | undefined;
let activeMeta: {
  sessionId: string;
  title: string;
  url: string;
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
  config: RecordingConfig;
}): Promise<{ ok: boolean; error?: string }> {
  if (!tabStream) {
    return { ok: false, error: 'Tab stream is not initialized' };
  }

  currentConfig = { ...DEFAULT_RECORDING_CONFIG, ...payload.config };
  cursorTrack = [];
  latestViewportWidth = undefined;
  latestViewportHeight = undefined;

  const srcW = videoEl.videoWidth || 1920;
  const srcH = videoEl.videoHeight || 1080;
  const dims = resolveDimensions(currentConfig.resolution, srcW, srcH);

  canvasEl.width = dims.width;
  canvasEl.height = dims.height;

  const mimeType = pickBestMimeType(currentConfig.format);
  recordedChunks = [];

  const canvasStream = canvasEl.captureStream(currentConfig.fps);
  if (currentConfig.captureAudio) {
    tabStream.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
  }

  const startedAt = performance.now();
  activeMeta = {
    sessionId: payload.sessionId,
    title: payload.title,
    url: payload.url,
    startedAt,
    width: dims.width,
    height: dims.height,
    mimeType,
  };

  // Studio 2.0 Non-Destructive Capture: record clean full-bleed raw frames (black bars stripped)
  const renderRawTick = () => {
    const vW = videoEl.videoWidth || srcW;
    const vH = videoEl.videoHeight || srcH;
    const contentRect = computeContentRect(vW, vH, latestViewportWidth, latestViewportHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      videoEl,
      contentRect.x,
      contentRect.y,
      contentRect.width,
      contentRect.height,
      0,
      0,
      canvasEl.width,
      canvasEl.height
    );
  };

  renderRawTick();
  stopRenderLoop();
  renderTimer = window.setInterval(renderRawTick, Math.max(8, Math.round(1000 / currentConfig.fps)));

  mediaRecorder = new MediaRecorder(canvasStream, {
    mimeType,
    videoBitsPerSecond: Math.round(currentConfig.bitrateMbps * 1_000_000),
  });

  mediaRecorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      recordedChunks.push(ev.data);
    }
  };

  mediaRecorder.start(250);
  return { ok: true };
}

async function stopRecording(events: InteractionEvent[]): Promise<{
  ok: boolean;
  sessionId?: string;
  durationMs?: number;
  mimeType?: string;
  sizeBytes?: number;
  error?: string;
}> {
  if (!mediaRecorder || !activeMeta) {
    return { ok: false, error: 'MediaRecorder is not active' };
  }

  const meta = activeMeta;
  const recorder = mediaRecorder;

  const blob = await new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(recordedChunks, { type: meta.mimeType }));
    };
    if (recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      resolve(new Blob(recordedChunks, { type: meta.mimeType }));
    }
  });

  stopRenderLoop();
  mediaRecorder = null;
  activeMeta = null;

  const durationMs = Math.max(200, Math.round(performance.now() - meta.startedAt));
  const editProject = createInitialEditProject({
    sessionId: meta.sessionId,
    durationMs,
    events,
    config: currentConfig,
    viewportWidth: latestViewportWidth,
    viewportHeight: latestViewportHeight,
    isRawCapture: true,
  });

  await saveRecordingSession({
    id: meta.sessionId,
    title: meta.title,
    url: meta.url,
    createdAt: Date.now(),
    durationMs,
    width: meta.width,
    height: meta.height,
    mimeType: meta.mimeType,
    sizeBytes: blob.size,
    config: currentConfig,
    events,
    isRawCapture: true,
    cursorTrack: [...cursorTrack],
    viewportWidth: latestViewportWidth,
    viewportHeight: latestViewportHeight,
    editProject,
    videoBlob: blob,
  });

  return {
    ok: true,
    sessionId: meta.sessionId,
    durationMs,
    mimeType: meta.mimeType,
    sizeBytes: blob.size,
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

  URL.revokeObjectURL(srcUrl);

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
  return { ok: true, url: gifUrl, sizeBytes: gifBlob.size };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== 'offscreen') return false;

  (async () => {
    const payload = (message.payload ?? {}) as Record<string, unknown>;
    switch (message.type) {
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
        sendResponse(await stopRecording((payload.events as InteractionEvent[]) ?? []));
        return;

      case 'OFFSCREEN_CAMERA_EVENT': {
        const ev = payload.event as InteractionEvent;
        if (ev.viewportWidth && ev.viewportHeight) {
          latestViewportWidth = ev.viewportWidth;
          latestViewportHeight = ev.viewportHeight;
        }
        if (activeMeta) {
          const ts = Math.max(0, Math.round(performance.now() - activeMeta.startedAt));
          if (ev.type === 'move' || ev.type === 'click' || ev.type === 'input' || ev.type === 'ai_focus') {
            const nx = ev.normRect ? ev.normRect.x + ev.normRect.width / 2 : ev.normX;
            const ny = ev.normRect ? ev.normRect.y + ev.normRect.height / 2 : ev.normY;
            cursorTrack.push({
              timestampMs: ts,
              normX: nx,
              normY: ny,
              pressed: ev.type === 'click',
            });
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

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  EditProject,
  getProjectTiming,
  TimelineMapper,
  VideoClip,
} from '../shared/edit-project';
import { GifExportOptions, RecordingSessionRecord } from '../shared/types';
import { ensureProjectAssetsLoaded } from './asset-cache';
import { createExportAudioTrack } from './audio-mixer';
import { renderCoverCard, renderIntroCard, renderOutroCard } from './card-renderer';
import { renderProjectFrame, resolveCanvasDimensions } from './project-renderer';
import { getAudioBlob } from './storage';

export interface ExportProgressInfo {
  percent: number;
  phase: 'cover' | 'intro' | 'main' | 'outro' | 'audio' | 'mux';
  etaSec?: number;
  currentFrame?: number;
  totalFrames?: number;
}

/**
 * Dynamically selects ordered H.264 (AVC) codec profile/level strings based on target resolution.
 * Prevents WebCodecs VideoEncoder failures on 2K/4K canvases where Level 4.0 (avc1.640028) is insufficient.
 */
export function pickH264CodecProfiles(width: number, height: number): string[] {
  const pixels = width * height;
  if (pixels > 2560 * 1440) {
    // 4K / UHD -> Level 5.1 (0x33) then 5.0 (0x32)
    return [
      'avc1.640033',
      'avc1.4d0033',
      'avc1.420033',
      'avc1.640032',
      'avc1.4d0032',
    ];
  }
  if (pixels > 1920 * 1080) {
    // 2K / QHD -> Level 5.0 (0x32) then 4.2 (0x2a) / 4.0 (0x28)
    return [
      'avc1.640032',
      'avc1.4d0032',
      'avc1.420032',
      'avc1.64002a',
      'avc1.640028',
    ];
  }
  // 1080p and below -> Level 4.0 (0x28) down to Baseline 3.0
  return [
    'avc1.640028',
    'avc1.4d0028',
    'avc1.420028',
    'avc1.42E01E',
  ];
}

function makeEven(n: number): number {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

function pickExportMimeType(preferred: 'auto' | 'mp4' | 'webm' = 'auto', withAudio = false): string {
  const mp4 = withAudio
    ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4']
    : ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'];
  const webm = withAudio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const list = preferred === 'webm' ? [...webm, ...mp4] : [...mp4, ...webm];
  for (const m of list) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) {
      return m;
    }
  }
  return 'video/webm';
}

async function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  const maxSec =
    Number.isFinite(video.duration) && video.duration > 0
      ? Math.max(0, video.duration - 0.005)
      : Number.POSITIVE_INFINITY;
  const target = Math.min(Math.max(0, timeSec), maxSec);
  if (Math.abs(video.currentTime - target) < 0.015) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, 1500);
    video.addEventListener('seeked', done, { once: true });
    video.currentTime = target;
  });
}

/**
 * Creates a detached, offscreen-visible <video> element from session.videoBlob so export
 * never fights the Studio preview player or gets throttled by Chromium's display:none decoder.
 */
async function createDetachedExportVideo(
  fallbackVideo: HTMLVideoElement,
  videoBlob?: Blob
): Promise<{ video: HTMLVideoElement; cleanup: () => void }> {
  if (typeof document === 'undefined' || !videoBlob || videoBlob.size === 0) {
    return { video: fallbackVideo, cleanup: () => {} };
  }

  const url = URL.createObjectURL(videoBlob);
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.preload = 'auto';
  el.style.position = 'fixed';
  el.style.left = '-9999px';
  el.style.top = '-9999px';
  el.style.width = '2px';
  el.style.height = '2px';
  el.style.opacity = '0.001';
  el.style.pointerEvents = 'none';
  el.src = url;
  document.body.appendChild(el);

  const cleanup = () => {
    try {
      el.pause();
      el.removeAttribute('src');
      el.load();
      el.remove();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(url);
  };

  const loaded = await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      el.removeEventListener('loadeddata', onReady);
      el.removeEventListener('error', onErr);
      window.clearTimeout(timer);
      resolve(ok);
    };
    const onReady = () => finish(true);
    const onErr = () => finish(false);
    const timer = window.setTimeout(() => finish(el.readyState >= 2), 4000);
    el.addEventListener('loadeddata', onReady, { once: true });
    el.addEventListener('error', onErr, { once: true });
  });

  if (!loaded) {
    cleanup();
    return { video: fallbackVideo, cleanup: () => {} };
  }
  return { video: el, cleanup };
}

async function resolveSupportedAvcConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const codecs = pickH264CodecProfiles(width, height);
  // Try hardware first, then explicit software fallback, then browser default
  const hwModes: HardwareAcceleration[] = ['prefer-hardware', 'prefer-software', 'no-preference'];

  for (const hardwareAcceleration of hwModes) {
    for (const codec of codecs) {
      const cfg: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration,
        latencyMode: 'quality',
        bitrateMode: 'variable',
      };
      try {
        const support = await VideoEncoder.isConfigSupported(cfg);
        if (support.supported) {
          return cfg;
        }
      } catch {
        // retry without bitrateMode in case browser rejects it
        try {
          const fallbackCfg: VideoEncoderConfig = {
            codec,
            width,
            height,
            bitrate,
            framerate: fps,
            hardwareAcceleration,
            latencyMode: 'quality',
          };
          const support = await VideoEncoder.isConfigSupported(fallbackCfg);
          if (support.supported) {
            return fallbackCfg;
          }
        } catch {
          // try next codec profile
        }
      }
    }
  }
  return null;
}

async function resolveSupportedAacConfig(
  sampleRate: number,
  numberOfChannels: number
): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }
  const cfg: AudioEncoderConfig = {
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels,
    bitrate: 128_000,
  };
  try {
    const support = await AudioEncoder.isConfigSupported(cfg);
    return support.supported ? cfg : null;
  } catch {
    return null;
  }
}

/**
 * Renders a deterministic, frame-accurate stereo AudioBuffer combining:
 * 1) Source video audio (if present), sliced & rate-adjusted according to project.clips, offset by introMs
 * 2) TTS / Voiceover audioClips positioned at introMs + clip.startMs
 */
async function renderSyncedAudioBuffer(
  session: RecordingSessionRecord,
  project: EditProject,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === 'undefined') return null;

  const timing = getProjectTiming(project);
  const totalOutSec = timing.totalMs / 1000;
  const introSec = (timing.coverMs + timing.introMs) / 1000;
  if (totalOutSec <= 0.02) return null;

  const decodeCtx = new OfflineAudioContext(2, 1, sampleRate);

  // 1) Attempt to decode source video audio (many screen recordings are silent; ignore decode errors)
  let sourceAudio: AudioBuffer | null = null;
  try {
    if (session.videoBlob && session.videoBlob.size > 0 && session.videoBlob.size < 400 * 1024 * 1024) {
      const buf = await session.videoBlob.arrayBuffer();
      sourceAudio = await decodeCtx.decodeAudioData(buf.slice(0));
    }
  } catch {
    sourceAudio = null;
  }

  // 2) Decode all TTS / voiceover clips
  const decodedClips: Array<{
    buffer: AudioBuffer;
    startSec: number;
    volume: number;
  }> = [];

  for (const clip of project.audioClips ?? []) {
    if (clip.browserPreview || !clip.audioBlobKey) continue;
    try {
      const blob = await getAudioBlob(clip.audioBlobKey);
      if (!blob) continue;
      const arr = await blob.arrayBuffer();
      const decoded = await decodeCtx.decodeAudioData(arr);
      decodedClips.push({
        buffer: decoded,
        startSec: introSec + Math.max(0, clip.startMs / 1000),
        volume: Math.min(2, Math.max(0, clip.volume ?? 1)),
      });
    } catch {
      // skip corrupt or missing clip
    }
  }

  if (!sourceAudio && decodedClips.length === 0) {
    return null;
  }

  const totalFrames = Math.max(1, Math.ceil(totalOutSec * sampleRate));
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

  // Schedule source audio segments aligned 1:1 with cut/speed-adjusted video clips after intro card
  if (sourceAudio) {
    let outCursorSec = introSec;
    for (const clip of project.clips) {
      const srcStartSec = Math.max(0, clip.sourceStartMs / 1000);
      const srcEndSec = Math.min(sourceAudio.duration, clip.sourceEndMs / 1000);
      const srcDur = srcEndSec - srcStartSec;
      const outDur = (clip.sourceEndMs - clip.sourceStartMs) / 1000 / clip.speed;
      if (srcDur > 0.01 && outDur > 0.01) {
        const srcNode = offline.createBufferSource();
        srcNode.buffer = sourceAudio;
        srcNode.playbackRate.value = clip.speed;
        const gain = offline.createGain();
        gain.gain.value = decodedClips.length > 0 ? 0.35 : 1.0;
        srcNode.connect(gain);
        gain.connect(offline.destination);
        srcNode.start(outCursorSec, srcStartSec, srcDur);
      }
      outCursorSec += Math.max(0, outDur) + Math.max(0, (clip.holdEndMs ?? 0) / 1000);
    }
  }

  // Schedule voiceover clips at exact output timestamps (offset by introSec)
  for (const item of decodedClips) {
    if (item.startSec >= totalOutSec) continue;
    const srcNode = offline.createBufferSource();
    srcNode.buffer = item.buffer;
    const gain = offline.createGain();
    gain.gain.value = item.volume;
    srcNode.connect(gain);
    gain.connect(offline.destination);
    const maxPlayDur = Math.max(0.01, totalOutSec - item.startSec);
    srcNode.start(item.startSec, 0, Math.min(item.buffer.duration, maxPlayDur));
  }

  return await offline.startRendering();
}

/**
 * Encodes a rendered AudioBuffer into AAC frames and writes them into mp4-muxer.
 */
async function encodeAudioBufferToMuxer(
  audioBuffer: AudioBuffer,
  audioConfig: AudioEncoderConfig,
  muxer: Muxer<ArrayBufferTarget>
): Promise<void> {
  let audioError: Error | null = null;
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      muxer.addAudioChunk(chunk, meta);
    },
    error: (err) => {
      audioError = err instanceof Error ? err : new Error(String(err));
    },
  });
  audioEncoder.configure(audioConfig);

  const channels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const totalSamples = audioBuffer.length;
  const chunkSize = 1024;

  const chData: Float32Array[] = [];
  for (let c = 0; c < channels; c++) {
    chData.push(audioBuffer.getChannelData(c));
  }

  for (let offset = 0; offset < totalSamples; offset += chunkSize) {
    if (audioError) throw audioError;
    const frameCount = Math.min(chunkSize, totalSamples - offset);
    const planar = new Float32Array(frameCount * channels);
    for (let c = 0; c < channels; c++) {
      planar.set(chData[c].subarray(offset, offset + frameCount), c * frameCount);
    }

    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: frameCount,
      numberOfChannels: channels,
      timestamp: Math.round((offset / sampleRate) * 1_000_000),
      data: planar,
    });
    audioEncoder.encode(audioData);
    audioData.close();

    if (audioEncoder.encodeQueueSize > 16) {
      await new Promise<void>((resolve) => {
        const check = () => {
          if (audioEncoder.encodeQueueSize <= 8 || audioError) resolve();
          else setTimeout(check, 4);
        };
        check();
      });
    }
  }

  await audioEncoder.flush();
  audioEncoder.close();
  if (audioError) throw audioError;
}

function waitNextVideoFrame(video: HTMLVideoElement): Promise<number> {
  const v = video as HTMLVideoElement & {
    requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
  };
  if (typeof v.requestVideoFrameCallback === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      const done = (sec: number) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(sec);
      };
      const timer = window.setTimeout(() => done(video.currentTime), 180);
      v.requestVideoFrameCallback!((_now, meta) => done(meta.mediaTime));
    });
  }
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve(video.currentTime));
  });
}

/**
 * High-speed WebCodecs hardware-accelerated MP4 exporter with Intro Card + Main + Outro Card & deterministic A/V sync.
 */
async function exportWithWebCodecs(params: {
  video: HTMLVideoElement;
  session: RecordingSessionRecord;
  project: EditProject;
  fps: number;
  width: number;
  height: number;
  bitrate: number;
  encoderConfig: VideoEncoderConfig;
  audioBuffer: AudioBuffer | null;
  audioConfig: AudioEncoderConfig | null;
  onProgress?: (percent: number) => void;
  onDetailProgress?: (info: ExportProgressInfo) => void;
}): Promise<{ blob: Blob; mimeType: string; engine: 'webcodecs'; hasAudio: boolean }> {
  const {
    video,
    session,
    project,
    fps,
    width,
    height,
    encoderConfig,
    audioBuffer,
    audioConfig,
    onProgress,
    onDetailProgress,
  } = params;
  const timing = getProjectTiming(project);
  const totalOutMs = Math.max(1, timing.totalMs);
  const srcW = video.videoWidth || session.width || 1280;
  const srcH = video.videoHeight || session.height || 720;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  const includeAudio = Boolean(audioBuffer && audioConfig);
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    audio: includeAudio
      ? {
          codec: 'aac',
          numberOfChannels: audioBuffer!.numberOfChannels,
          sampleRate: audioBuffer!.sampleRate,
        }
      : undefined,
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  let dequeueResolver: (() => void) | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
      if (dequeueResolver) {
        const fn = dequeueResolver;
        dequeueResolver = null;
        fn();
      }
    },
  });
  encoder.ondequeue = () => {
    if (dequeueResolver && encoder.encodeQueueSize <= 6) {
      const fn = dequeueResolver;
      dequeueResolver = null;
      fn();
    }
  };
  encoder.configure(encoderConfig);

  const frameStepOutMs = 1000 / fps;
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = Math.max(15, fps * 2);
  const estimatedTotalFrames = Math.max(1, Math.ceil(totalOutMs / frameStepOutMs));
  const exportStartedAt = performance.now();
  let frameIndex = 0;
  let emittedOutMs = 0;
  const videoProgressCap = includeAudio ? 88 : 96;

  const emitProgress = (phase: ExportProgressInfo['phase'], overridePct?: number) => {
    const pct =
      overridePct !== undefined
        ? overridePct
        : Math.min(videoProgressCap, Math.round((emittedOutMs / totalOutMs) * videoProgressCap));
    if (onProgress) onProgress(pct);
    if (onDetailProgress) {
      let etaSec: number | undefined;
      if (pct >= 2 && pct < 100) {
        const elapsedSec = (performance.now() - exportStartedAt) / 1000;
        const frac = pct / 100;
        etaSec = Math.max(0, Math.round((elapsedSec / frac) * (1 - frac)));
      } else if (pct >= 100) {
        etaSec = 0;
      }
      onDetailProgress({
        percent: pct,
        phase,
        etaSec,
        currentFrame: frameIndex,
        totalFrames: estimatedTotalFrames,
      });
    }
  };

  const pushCanvasFrame = async () => {
    if (encodeError) throw encodeError;
    const frame = new VideoFrame(canvas, {
      timestamp: frameIndex * frameDurationUs,
      duration: frameDurationUs,
    });
    const isKey = frameIndex % keyFrameInterval === 0;
    encoder.encode(frame, { keyFrame: isKey });
    frame.close();

    frameIndex += 1;
    emittedOutMs = frameIndex * frameStepOutMs;

    if (encoder.encodeQueueSize > 12) {
      await new Promise<void>((resolve) => {
        if (encoder.encodeQueueSize <= 6 || encodeError) {
          resolve();
          return;
        }
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(fallbackTimer);
          if (dequeueResolver === finish) dequeueResolver = null;
          resolve();
        };
        dequeueResolver = finish;
        const fallbackTimer = window.setTimeout(finish, 50);
      });
    }
  };

  const encodeCurrentVideoFrame = async (sourceMs: number) => {
    if (encodeError) throw encodeError;
    renderProjectFrame(
      ctx,
      video,
      srcW,
      srcH,
      project,
      sourceMs,
      session.events,
      session.cursorTrack ?? [],
      session.url
    );
    await pushCanvasFrame();
  };

  // Phase 0: Cover / Poster Frame (static frame rendered ONCE, reused for all cover frames)
  if (timing.coverMs > 0) {
    renderCoverCard(ctx, width, height, project, 0);
    for (let t = 0; t < timing.coverMs; t += frameStepOutMs) {
      await pushCanvasFrame();
      emitProgress('cover');
    }
  }

  // Phase 1: Intro Title Card
  if (timing.introMs > 0) {
    for (let t = 0; t < timing.introMs; t += frameStepOutMs) {
      renderIntroCard(ctx, width, height, project, t);
      await pushCanvasFrame();
      emitProgress('intro');
    }
  }

  const ensureVideoSynced = async (targetSrcMs: number) => {
    const driftMs = Math.abs(video.currentTime * 1000 - targetSrcMs);
    if (driftMs > frameStepOutMs * 1.5 || video.readyState < 2) {
      video.pause();
      await seekVideo(video, targetSrcMs / 1000);
    }
  };

  // Phase 2: Main Video Clips (safe 2.5x–4.0x accelerated decode with adaptive slowdown + single-seek resync)
  for (const clip of project.clips) {
    const clipSrcDuration = Math.max(0, clip.sourceEndMs - clip.sourceStartMs);
    if (clipSrcDuration < 20) continue;

    const srcStepMs = frameStepOutMs * clip.speed;
    let nextTargetSrcMs = clip.sourceStartMs;

    video.pause();
    await seekVideo(video, clip.sourceStartMs / 1000);

    await encodeCurrentVideoFrame(nextTargetSrcMs);
    nextTargetSrcMs += srcStepMs;

    let decodeRate = Math.min(4.0, Math.max(2.5, clip.speed * 2.5));
    video.muted = true;
    video.playbackRate = decodeRate;

    let startedPlayback = false;
    try {
      await video.play();
      startedPlayback = true;
    } catch {
      startedPlayback = false;
    }

    if (startedPlayback) {
      let stalledCount = 0;
      let overshootCount = 0;
      let lastMediaMs = clip.sourceStartMs;

      while (nextTargetSrcMs < clip.sourceEndMs) {
        if (encodeError) throw encodeError;
        const mediaSec = await waitNextVideoFrame(video);
        const mediaMs = mediaSec * 1000;

        if (Math.abs(mediaMs - lastMediaMs) < 1) {
          stalledCount += 1;
        } else {
          stalledCount = 0;
          lastMediaMs = mediaMs;
        }

        // Adaptive slowdown + single-seek resync on overshoot before falling back to deterministic seek
        if (mediaMs - nextTargetSrcMs > srcStepMs * 3) {
          overshootCount += 1;
          if (overshootCount >= 3) {
            break;
          }
          decodeRate = Math.max(1.5, Number((decodeRate * 0.7).toFixed(2)));
          video.pause();
          await seekVideo(video, nextTargetSrcMs / 1000);
          video.playbackRate = decodeRate;
          await video.play().catch(() => {});
          lastMediaMs = nextTargetSrcMs;
          continue;
        }

        while (nextTargetSrcMs < clip.sourceEndMs && mediaMs + srcStepMs * 0.35 >= nextTargetSrcMs) {
          await encodeCurrentVideoFrame(nextTargetSrcMs);
          nextTargetSrcMs += srcStepMs;
        }

        emitProgress('main');

        if (video.ended || mediaMs >= clip.sourceEndMs || stalledCount >= 6) {
          break;
        }
      }
      video.pause();
    }

    // Deterministic seek fallback for any remaining tail or overshot frames
    while (nextTargetSrcMs < clip.sourceEndMs) {
      await ensureVideoSynced(nextTargetSrcMs);
      await encodeCurrentVideoFrame(nextTargetSrcMs);
      nextTargetSrcMs += srcStepMs;
      emitProgress('main');
    }

    // Render freeze-frame holdEndMs ONCE and reuse canvas for all remaining hold frames
    const holdMs = Math.max(0, clip.holdEndMs ?? 0);
    if (holdMs >= frameStepOutMs * 0.5) {
      const holdSourceMs = Math.max(clip.sourceStartMs, clip.sourceEndMs - 1);
      video.pause();
      await seekVideo(video, holdSourceMs / 1000);
      renderProjectFrame(
        ctx,
        video,
        srcW,
        srcH,
        project,
        holdSourceMs,
        session.events,
        session.cursorTrack ?? [],
        session.url
      );
      for (let h = 0; h < holdMs; h += frameStepOutMs) {
        await pushCanvasFrame();
        emitProgress('main');
      }
    }
  }

  // Phase 3: Outro CTA Card
  if (timing.outroMs > 0) {
    for (let t = 0; t < timing.outroMs; t += frameStepOutMs) {
      renderOutroCard(ctx, width, height, project, t);
      await pushCanvasFrame();
      emitProgress('outro');
    }
  }

  await encoder.flush();
  encoder.close();
  if (encodeError) throw encodeError;

  // Encode synchronized AAC audio track when present
  if (includeAudio && audioBuffer && audioConfig) {
    emitProgress('audio', 92);
    await encodeAudioBufferToMuxer(audioBuffer, audioConfig, muxer);
  }

  emitProgress('mux', 98);
  muxer.finalize();
  emitProgress('mux', 100);

  return {
    blob: new Blob([target.buffer], { type: 'video/mp4' }),
    mimeType: 'video/mp4',
    engine: 'webcodecs',
    hasAudio: includeAudio,
  };
}

/**
 * Fallback MediaRecorder exporter using continuous clip playback (Intro -> Main -> Outro).
 */
async function exportWithMediaRecorder(params: {
  video: HTMLVideoElement;
  session: RecordingSessionRecord;
  project: EditProject;
  fps: number;
  width: number;
  height: number;
  bitrate: number;
  format: 'auto' | 'mp4' | 'webm';
  onProgress?: (percent: number) => void;
}): Promise<{ blob: Blob; mimeType: string; engine: 'mediarecorder'; hasAudio: boolean }> {
  const { video, session, project, fps, width, height, bitrate, format, onProgress } = params;
  const timing = getProjectTiming(project);
  const totalOutMs = Math.max(1, timing.totalMs);
  const srcW = video.videoWidth || session.width || 1280;
  const srcH = video.videoHeight || session.height || 720;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  const audioSetup = await createExportAudioTrack(project.audioClips ?? [], timing.coverMs + timing.introMs);
  const hasAudio = Boolean(audioSetup.audioTrack);
  const mimeType = pickExportMimeType(format, hasAudio);
  const stream = canvas.captureStream(fps);
  if (audioSetup.audioTrack) {
    stream.addTrack(audioSetup.audioTrack);
  }
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: bitrate,
  });
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });

  recorder.start(250);
  audioSetup.start();

  try {
    let accumulatedOutMs = 0;

    // Phase 0: Cover / Poster Frame
    if (timing.coverMs > 0) {
      renderCoverCard(ctx, width, height, project, 0);
      const startPerf = performance.now();
      await new Promise<void>((resolve) => {
        const step = () => {
          const elapsed = performance.now() - startPerf;
          if (onProgress) {
            onProgress(Math.min(99, Math.round(((accumulatedOutMs + elapsed) / totalOutMs) * 99)));
          }
          if (elapsed >= timing.coverMs) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      accumulatedOutMs += timing.coverMs;
    }

    // Phase 1: Intro Card
    if (timing.introMs > 0) {
      const startPerf = performance.now();
      await new Promise<void>((resolve) => {
        const step = () => {
          const elapsed = performance.now() - startPerf;
          renderIntroCard(ctx, width, height, project, Math.min(timing.introMs, elapsed));
          if (onProgress) {
            onProgress(Math.min(99, Math.round(((accumulatedOutMs + elapsed) / totalOutMs) * 99)));
          }
          if (elapsed >= timing.introMs) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      accumulatedOutMs += timing.introMs;
    }

    // Phase 2: Main Video Clips
    for (const clip of project.clips as VideoClip[]) {
      const clipOutMs = (clip.sourceEndMs - clip.sourceStartMs) / clip.speed;
      if (clipOutMs < 20) continue;

      video.pause();
      await seekVideo(video, clip.sourceStartMs / 1000);
      video.muted = true;
      video.playbackRate = clip.speed;
      await video.play().catch(() => {});

      const startPerf = performance.now();
      await new Promise<void>((resolve) => {
        const step = () => {
          const elapsed = performance.now() - startPerf;
          const srcMs = Math.min(clip.sourceEndMs, clip.sourceStartMs + elapsed * clip.speed);
          renderProjectFrame(
            ctx,
            video,
            srcW,
            srcH,
            project,
            srcMs,
            session.events,
            session.cursorTrack ?? [],
            session.url
          );
          if (onProgress) {
            onProgress(
              Math.min(99, Math.round(((accumulatedOutMs + elapsed) / totalOutMs) * 99))
            );
          }
          if (elapsed >= clipOutMs || video.ended) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      video.pause();
      accumulatedOutMs += clipOutMs;

      const holdMs = Math.max(0, clip.holdEndMs ?? 0);
      if (holdMs >= 20) {
        const holdSourceMs = Math.max(clip.sourceStartMs, clip.sourceEndMs - 1);
        await seekVideo(video, holdSourceMs / 1000);
        const holdStart = performance.now();
        await new Promise<void>((resolve) => {
          const step = () => {
            const elapsed = performance.now() - holdStart;
            renderProjectFrame(
              ctx,
              video,
              srcW,
              srcH,
              project,
              holdSourceMs,
              session.events,
              session.cursorTrack ?? [],
              session.url
            );
            if (onProgress) {
              onProgress(
                Math.min(99, Math.round(((accumulatedOutMs + elapsed) / totalOutMs) * 99))
              );
            }
            if (elapsed >= holdMs) {
              resolve();
              return;
            }
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
        accumulatedOutMs += holdMs;
      }
    }

    // Phase 3: Outro Card
    if (timing.outroMs > 0) {
      const startPerf = performance.now();
      await new Promise<void>((resolve) => {
        const step = () => {
          const elapsed = performance.now() - startPerf;
          renderOutroCard(ctx, width, height, project, Math.min(timing.outroMs, elapsed));
          if (onProgress) {
            onProgress(Math.min(99, Math.round(((accumulatedOutMs + elapsed) / totalOutMs) * 99)));
          }
          if (elapsed >= timing.outroMs) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    }

    recorder.stop();
    const blob = await stopPromise;
    if (onProgress) onProgress(100);
    return { blob, mimeType, engine: 'mediarecorder', hasAudio };
  } finally {
    audioSetup.cleanup();
  }
}

/**
 * Deterministic high-speed video export of an EditProject (intro, clips, speed, zooms, blur masks, captions, audio, outro, style).
 */
export async function exportProjectToVideo(params: {
  video: HTMLVideoElement;
  session: RecordingSessionRecord;
  project: EditProject;
  fps?: number;
  maxWidth?: number;
  format?: 'auto' | 'mp4' | 'webm';
  onProgress?: (percent: number) => void;
  onDetailProgress?: (info: ExportProgressInfo) => void;
}): Promise<{ blob: Blob; mimeType: string; engine: 'webcodecs' | 'mediarecorder'; hasAudio: boolean }> {
  const {
    video,
    session,
    project,
    fps = 30,
    maxWidth = 1920,
    format = 'auto',
    onProgress,
    onDetailProgress,
  } = params;
  const timing = getProjectTiming(project);
  if (timing.totalMs <= 0) {
    throw new Error('No clips available to export');
  }

  // Ensure wallpapers, custom background, cover image, logo, and custom QR are decoded before first frame
  await ensureProjectAssetsLoaded(project);

  const detached = await createDetachedExportVideo(video, session.videoBlob);
  const exportVideo = detached.video;
  const usingFallback = exportVideo === video;

  const rawDims = resolveCanvasDimensions(
    project.style.aspectRatio,
    exportVideo.videoWidth || video.videoWidth || session.width || 1280,
    exportVideo.videoHeight || video.videoHeight || session.height || 720,
    maxWidth
  );
  const width = makeEven(rawDims.width);
  const height = makeEven(rawDims.height);
  const bitrateFloor =
    width > 1920 || height > 1080
      ? 22_000_000
      : width > 1280 || height > 720
        ? 14_000_000
        : 8_000_000;
  const bitrate = Math.max(Math.round((session.config.bitrateMbps || 14) * 1_000_000), bitrateFloor);

  const prevPaused = video.paused;
  const prevRate = video.playbackRate;
  const prevMuted = video.muted;
  const prevTime = video.currentTime;

  try {
    if (format !== 'webm') {
      const avcConfig = await resolveSupportedAvcConfig(width, height, fps, bitrate);
      if (avcConfig) {
        let audioBuffer: AudioBuffer | null = null;
        let audioConfig: AudioEncoderConfig | null = null;
        try {
          audioBuffer = await renderSyncedAudioBuffer(session, project, 48000);
          if (audioBuffer) {
            audioConfig = await resolveSupportedAacConfig(
              audioBuffer.sampleRate,
              audioBuffer.numberOfChannels
            );
          }
        } catch (audioErr) {
          console.warn('[Wosix Studio] Offline audio mix failed:', audioErr);
          audioBuffer = null;
        }

        const needsAudioButNoAac = Boolean(audioBuffer && !audioConfig);
        if (!needsAudioButNoAac) {
          try {
            return await exportWithWebCodecs({
              video: exportVideo,
              session,
              project,
              fps,
              width,
              height,
              bitrate,
              encoderConfig: avcConfig,
              audioBuffer,
              audioConfig,
              onProgress,
              onDetailProgress,
            });
          } catch (err) {
            console.warn('[Wosix Studio] WebCodecs export failed, falling back to MediaRecorder:', err);
          }
        }
      }
    }

    return await exportWithMediaRecorder({
      video: exportVideo,
      session,
      project,
      fps,
      width,
      height,
      bitrate,
      format,
      onProgress,
    });
  } finally {
    detached.cleanup();
    if (usingFallback) {
      video.pause();
      video.playbackRate = prevRate || 1;
      video.muted = prevMuted;
      video.currentTime = prevTime;
      if (!prevPaused) video.play().catch(() => {});
    }
  }
}

/**
 * Exports the edited EditProject (including intro/outro, trims, zooms, blur masks, captions) as a palette-optimized GIF.
 */
export async function exportProjectToGif(params: {
  video: HTMLVideoElement;
  session: RecordingSessionRecord;
  project: EditProject;
  options: GifExportOptions;
  onProgress?: (percent: number) => void;
}): Promise<Blob> {
  const { video, session, project, options, onProgress } = params;
  const mapper = new TimelineMapper(project.clips);
  const timing = getProjectTiming(project);
  const totalOutMs = timing.totalMs;
  if (totalOutMs <= 0) {
    throw new Error('No clips available for GIF export');
  }

  await ensureProjectAssetsLoaded(project);

  const timestampsOut: number[] = [];
  const delays: number[] = [];

  if (options.mode === 'frames' && options.frameTimestampsMs?.length) {
    for (let i = 0; i < options.frameTimestampsMs.length; i++) {
      timestampsOut.push(Math.min(totalOutMs, Math.max(0, options.frameTimestampsMs[i])));
      delays.push(options.frameDelaysMs?.[i] ?? options.frameDelayMs ?? Math.round(1000 / options.fps));
    }
  } else {
    const s = Math.max(0, options.startMs ?? 0);
    const e = Math.min(totalOutMs, options.endMs ?? totalOutMs);
    const stepMs = (1000 / Math.max(1, options.fps)) * Math.max(0.25, options.speed);
    const delayMs = Math.max(20, Math.round(1000 / Math.max(1, options.fps)));
    for (let t = s; t <= e; t += stepMs) {
      timestampsOut.push(t);
      delays.push(delayMs);
      if (timestampsOut.length >= 240) break;
    }
  }

  const srcW = video.videoWidth || session.width || 1280;
  const srcH = video.videoHeight || session.height || 720;
  const fullDims = resolveCanvasDimensions(project.style.aspectRatio, srcW, srcH, options.width);

  const canvas = document.createElement('canvas');
  canvas.width = fullDims.width;
  canvas.height = fullDims.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const rawFrames: Array<{
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
    delayMs: number;
  }> = [];

  const leadInMs = timing.coverMs + timing.introMs;
  video.pause();
  for (let i = 0; i < timestampsOut.length; i++) {
    const outT = timestampsOut[i];
    if (timing.coverMs > 0 && outT < timing.coverMs) {
      renderCoverCard(ctx, canvas.width, canvas.height, project, outT);
    } else if (timing.introMs > 0 && outT < leadInMs) {
      renderIntroCard(ctx, canvas.width, canvas.height, project, outT - timing.coverMs);
    } else if (timing.outroMs > 0 && outT >= leadInMs + timing.mainMs) {
      renderOutroCard(ctx, canvas.width, canvas.height, project, outT - leadInMs - timing.mainMs);
    } else {
      const mapped = mapper.outputToSource(Math.max(0, outT - leadInMs));
      if (!mapped) continue;
      const effectiveSourceMs = mapped.isHolding
        ? Math.max(mapped.clip.sourceStartMs, mapped.clip.sourceEndMs - 1)
        : mapped.sourceMs;
      await seekVideo(video, effectiveSourceMs / 1000);
      renderProjectFrame(
        ctx,
        video,
        srcW,
        srcH,
        project,
        effectiveSourceMs,
        session.events,
        session.cursorTrack ?? [],
        session.url
      );
    }

    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    rawFrames.push({
      rgba: img.data,
      width: canvas.width,
      height: canvas.height,
      delayMs: delays[i],
    });
    if (onProgress) {
      onProgress(Math.round(((i + 1) / timestampsOut.length) * 50));
    }
  }

  const workerUrl =
    typeof chrome !== 'undefined' && chrome.runtime?.getURL
      ? chrome.runtime.getURL('gif-worker.js')
      : '/gif-worker.js';

  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    const worker = new Worker(workerUrl);
    worker.onmessage = (ev) => {
      const d = ev.data as { type: string; percent?: number; bytes?: Uint8Array; error?: string };
      if (d.type === 'progress' && typeof d.percent === 'number' && onProgress) {
        onProgress(50 + Math.round(d.percent * 0.5));
      } else if (d.type === 'done' && d.bytes) {
        worker.terminate();
        resolve(d.bytes);
      } else if (d.type === 'error') {
        worker.terminate();
        reject(new Error(d.error || 'GIF worker error'));
      }
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'GIF worker crashed'));
    };
    worker.postMessage({
      frames: rawFrames,
      maxColors: options.maxColors,
      dither: options.dither,
      loop: options.loop,
    });
  });

  return new Blob([bytes.slice()], { type: 'image/gif' });
}

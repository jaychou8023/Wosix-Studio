import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { EditProject, TimelineMapper, VideoClip } from '../shared/edit-project';
import { GifExportOptions, RecordingSessionRecord } from '../shared/types';
import { createExportAudioTrack } from './audio-mixer';
import { renderProjectFrame, resolveCanvasDimensions } from './project-renderer';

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
  const target = Math.max(0, timeSec);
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
    // Safety timeout in case a WebM lacks cue points near EOF
    const timer = window.setTimeout(done, 1500);
    video.addEventListener('seeked', done, { once: true });
    video.currentTime = target;
  });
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
  const codecs = [
    'avc1.640028', // High Profile Level 4.0 (1080p)
    'avc1.4d0028', // Main Profile Level 4.0
    'avc1.420028', // Baseline Level 4.0
    'avc1.42E01E', // Baseline Level 3.0
  ];
  const hwModes: HardwareAcceleration[] = ['prefer-hardware', 'no-preference'];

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
      };
      try {
        const support = await VideoEncoder.isConfigSupported(cfg);
        if (support.supported) {
          return cfg;
        }
      } catch {
        // try next codec profile
      }
    }
  }
  return null;
}

/**
 * Waits for the next decoded frame using requestVideoFrameCallback when available,
 * falling back to requestAnimationFrame.
 */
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
      // Guard against stalled playback near video EOF
      const timer = window.setTimeout(() => done(video.currentTime), 180);
      v.requestVideoFrameCallback!((_now, meta) => done(meta.mediaTime));
    });
  }
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve(video.currentTime));
  });
}

/**
 * High-speed WebCodecs hardware-accelerated MP4 exporter.
 * Eliminates per-frame seeking by playing each clip continuously at accelerated speed
 * and encoding frames directly with VideoEncoder + mp4-muxer.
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
  onProgress?: (percent: number) => void;
}): Promise<{ blob: Blob; mimeType: string; engine: 'webcodecs' }> {
  const { video, session, project, fps, width, height, encoderConfig, onProgress } = params;
  const mapper = new TimelineMapper(project.clips);
  const totalOutMs = mapper.getTotalOutputDurationMs();
  const srcW = video.videoWidth || session.width || 1280;
  const srcH = video.videoHeight || session.height || 720;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });
  encoder.configure(encoderConfig);

  const frameStepOutMs = 1000 / fps;
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = Math.max(15, fps * 2);
  let frameIndex = 0;
  let emittedOutMs = 0;

  const encodeCurrentCanvasFrame = async (sourceMs: number) => {
    if (encodeError) throw encodeError;
    renderProjectFrame(
      ctx,
      video,
      srcW,
      srcH,
      project,
      sourceMs,
      session.events,
      session.cursorTrack ?? []
    );

    const frame = new VideoFrame(canvas, {
      timestamp: frameIndex * frameDurationUs,
      duration: frameDurationUs,
    });
    const isKey = frameIndex % keyFrameInterval === 0;
    encoder.encode(frame, { keyFrame: isKey });
    frame.close();

    frameIndex += 1;
    emittedOutMs = frameIndex * frameStepOutMs;

    // Backpressure guard so hardware encoder queue never overflows RAM/VRAM
    if (encoder.encodeQueueSize > 8) {
      await new Promise<void>((resolve) => {
        const check = () => {
          if (encoder.encodeQueueSize <= 4 || encodeError) resolve();
          else setTimeout(check, 6);
        };
        check();
      });
    }
  };

  // Stream-decode each clip sequentially (1 seek per clip instead of 30 seeks/sec!)
  for (const clip of project.clips) {
    const clipSrcDuration = Math.max(0, clip.sourceEndMs - clip.sourceStartMs);
    if (clipSrcDuration < 20) continue;

    const srcStepMs = frameStepOutMs * clip.speed;
    let nextTargetSrcMs = clip.sourceStartMs;

    // Seek once to clip start
    video.pause();
    await seekVideo(video, clip.sourceStartMs / 1000);

    // Emit initial frame of clip
    await encodeCurrentCanvasFrame(nextTargetSrcMs);
    nextTargetSrcMs += srcStepMs;

    // Play continuously at accelerated decode speed (up to 4x) to avoid expensive repeated seeks
    const decodeRate = Math.min(4.0, Math.max(2.0, clip.speed * 2.5));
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

        // Emit all output frames covered up to current decoded mediaMs
        while (nextTargetSrcMs < clip.sourceEndMs && mediaMs + srcStepMs * 0.35 >= nextTargetSrcMs) {
          await encodeCurrentCanvasFrame(nextTargetSrcMs);
          nextTargetSrcMs += srcStepMs;
        }

        if (onProgress) {
          onProgress(Math.min(96, Math.round((emittedOutMs / Math.max(1, totalOutMs)) * 96)));
        }

        if (video.ended || mediaMs >= clip.sourceEndMs || stalledCount >= 6) {
          break;
        }
      }
      video.pause();
    }

    // Finish any remaining tail frames if video ended slightly early
    while (nextTargetSrcMs < clip.sourceEndMs) {
      await encodeCurrentCanvasFrame(nextTargetSrcMs);
      nextTargetSrcMs += srcStepMs;
    }
  }

  await encoder.flush();
  encoder.close();
  if (encodeError) throw encodeError;

  muxer.finalize();
  if (onProgress) onProgress(100);

  return {
    blob: new Blob([target.buffer], { type: 'video/mp4' }),
    mimeType: 'video/mp4',
    engine: 'webcodecs',
  };
}

/**
 * Fallback MediaRecorder exporter using continuous clip playback (1 seek per clip)
 * instead of slow per-frame seeking.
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
}): Promise<{ blob: Blob; mimeType: string; engine: 'mediarecorder' }> {
  const { video, session, project, fps, width, height, bitrate, format, onProgress } = params;
  const mapper = new TimelineMapper(project.clips);
  const totalOutMs = mapper.getTotalOutputDurationMs();
  const srcW = video.videoWidth || session.width || 1280;
  const srcH = video.videoHeight || session.height || 720;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  const audioSetup = await createExportAudioTrack(project.audioClips ?? []);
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
            session.cursorTrack ?? []
          );
          if (onProgress) {
            onProgress(
              Math.min(99, Math.round(((accumulatedOutMs + elapsed) / Math.max(1, totalOutMs)) * 99))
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
    }

    recorder.stop();
    const blob = await stopPromise;
    if (onProgress) onProgress(100);
    return { blob, mimeType, engine: 'mediarecorder' };
  } finally {
    audioSetup.cleanup();
  }
}

/**
 * Deterministic high-speed video export of an EditProject (clips, speed, zooms, blur masks, captions, style).
 * Automatically uses WebCodecs hardware H.264 + mp4-muxer (5-15x faster than per-frame seek),
 * with seamless fallback to continuous-playback MediaRecorder.
 */
export async function exportProjectToVideo(params: {
  video: HTMLVideoElement;
  session: RecordingSessionRecord;
  project: EditProject;
  fps?: number;
  format?: 'auto' | 'mp4' | 'webm';
  onProgress?: (percent: number) => void;
}): Promise<{ blob: Blob; mimeType: string; engine: 'webcodecs' | 'mediarecorder' }> {
  const { video, session, project, fps = 30, format = 'auto', onProgress } = params;
  const mapper = new TimelineMapper(project.clips);
  const totalOutMs = mapper.getTotalOutputDurationMs();
  if (totalOutMs <= 0) {
    throw new Error('No clips available to export');
  }

  const dims = resolveCanvasDimensions(
    project.style.aspectRatio,
    video.videoWidth || session.width || 1280,
    video.videoHeight || session.height || 720,
    1920
  );
  const bitrate = Math.round((session.config.bitrateMbps || 8) * 1_000_000);

  const prevPaused = video.paused;
  const prevRate = video.playbackRate;
  const prevMuted = video.muted;
  const prevTime = video.currentTime;

  const hasAudioClips = (project.audioClips?.length ?? 0) > 0;

  try {
    if (format !== 'webm' && !hasAudioClips) {
      const avcConfig = await resolveSupportedAvcConfig(dims.width, dims.height, fps, bitrate);
      if (avcConfig) {
        try {
          return await exportWithWebCodecs({
            video,
            session,
            project,
            fps,
            width: dims.width,
            height: dims.height,
            bitrate,
            encoderConfig: avcConfig,
            onProgress,
          });
        } catch (err) {
          console.warn('[Wosix Studio] WebCodecs export failed, falling back to MediaRecorder:', err);
        }
      }
    }

    return await exportWithMediaRecorder({
      video,
      session,
      project,
      fps,
      width: dims.width,
      height: dims.height,
      bitrate,
      format,
      onProgress,
    });
  } finally {
    video.pause();
    video.playbackRate = prevRate || 1;
    video.muted = prevMuted;
    video.currentTime = prevTime;
    if (!prevPaused) video.play().catch(() => {});
  }
}

/**
 * Exports the edited EditProject (including trims, zooms, blur masks, captions) as a palette-optimized GIF.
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
  const totalOutMs = mapper.getTotalOutputDurationMs();
  if (totalOutMs <= 0) {
    throw new Error('No clips available for GIF export');
  }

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

  video.pause();
  for (let i = 0; i < timestampsOut.length; i++) {
    const mapped = mapper.outputToSource(timestampsOut[i]);
    if (!mapped) continue;
    await seekVideo(video, mapped.sourceMs / 1000);
    renderProjectFrame(
      ctx,
      video,
      srcW,
      srcH,
      project,
      mapped.sourceMs,
      session.events,
      session.cursorTrack ?? []
    );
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

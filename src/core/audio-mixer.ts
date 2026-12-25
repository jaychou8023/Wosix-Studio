import { AudioClip } from '../shared/edit-project';
import { getAudioBlob } from './storage';
import { speakBrowserText, stopBrowserSpeech } from './tts-client';

/**
 * Web Audio playback & export mixer for Studio 2.0 voiceover clips.
 */
export class AudioTrackMixer {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private activeSources: AudioBufferSourceNode[] = [];
  private speechTimers: number[] = [];
  private muted = false;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopAll();
  }

  async loadBuffer(audioBlobKey: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(audioBlobKey);
    if (cached) return cached;
    const blob = await getAudioBlob(audioBlobKey);
    if (!blob) return null;
    const ctx = this.ensureContext();
    const arr = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    this.bufferCache.set(audioBlobKey, decoded);
    return decoded;
  }

  stopAll(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources = [];
    for (const timer of this.speechTimers) {
      window.clearTimeout(timer);
    }
    this.speechTimers = [];
    stopBrowserSpeech();
  }

  /**
   * Schedule all audio clips relative to the current timeline playhead `fromOutputMs`.
   */
  async startPlayback(clips: AudioClip[], fromOutputMs: number): Promise<void> {
    this.stopAll();
    if (this.muted || !clips.length) return;

    const audioClips = clips.filter((c) => !c.browserPreview && Boolean(c.audioBlobKey));
    const browserClips = clips.filter((c) => c.browserPreview || !c.audioBlobKey);

    // Schedule live preview utterances for browser-native TTS clips
    for (const clip of browserClips) {
      if (clip.startMs + clip.durationMs <= fromOutputMs) continue;
      if (clip.startMs >= fromOutputMs) {
        const delayMs = Math.max(0, clip.startMs - fromOutputMs);
        const timer = window.setTimeout(() => {
          if (!this.muted) {
            speakBrowserText(clip.text, clip.voice, 1.0, Math.min(1, clip.volume ?? 1));
          }
        }, delayMs);
        this.speechTimers.push(timer);
      }
    }

    if (!audioClips.length) return;

    const ctx = this.ensureContext();
    const baseCtxTime = ctx.currentTime + 0.02;

    for (const clip of audioClips) {
      const clipEndMs = clip.startMs + clip.durationMs;
      if (clipEndMs <= fromOutputMs) continue;

      const buf = await this.loadBuffer(clip.audioBlobKey).catch(() => null);
      if (!buf) continue;

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(2, clip.volume ?? 1));
      src.connect(gain);
      gain.connect(ctx.destination);

      if (clip.startMs >= fromOutputMs) {
        const delaySec = (clip.startMs - fromOutputMs) / 1000;
        src.start(baseCtxTime + delaySec, 0);
      } else {
        const offsetSec = (fromOutputMs - clip.startMs) / 1000;
        if (offsetSec < buf.duration) {
          src.start(baseCtxTime, offsetSec);
        }
      }
      this.activeSources.push(src);
    }
  }

  dispose(): void {
    this.stopAll();
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.bufferCache.clear();
  }
}

/**
 * Creates a live MediaStreamAudioDestinationNode with all AudioClips scheduled
 * for real-time MediaRecorder video+audio muxing.
 */
export async function createExportAudioTrack(
  clips: AudioClip[],
  offsetMs = 0
): Promise<{
  audioTrack: MediaStreamTrack | null;
  start: () => void;
  cleanup: () => void;
}> {
  if (!clips.length || typeof AudioContext === 'undefined') {
    return { audioTrack: null, start: () => {}, cleanup: () => {} };
  }

  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  const loaded: Array<{ clip: AudioClip; buffer: AudioBuffer }> = [];

  for (const clip of clips) {
    if (clip.browserPreview || !clip.audioBlobKey) continue;
    const blob = await getAudioBlob(clip.audioBlobKey).catch(() => null);
    if (!blob) continue;
    try {
      const arr = await blob.arrayBuffer();
      const buffer = await ctx.decodeAudioData(arr.slice(0));
      loaded.push({ clip, buffer });
    } catch {
      // skip corrupted clip
    }
  }

  if (!loaded.length) {
    ctx.close().catch(() => {});
    return { audioTrack: null, start: () => {}, cleanup: () => {} };
  }

  const sources: AudioBufferSourceNode[] = [];
  const start = () => {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const baseTime = ctx.currentTime + 0.03;
    const safeOffsetSec = Math.max(0, offsetMs) / 1000;
    for (const { clip, buffer } of loaded) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(2, clip.volume ?? 1));
      src.connect(gain);
      gain.connect(dest);
      src.start(baseTime + safeOffsetSec + Math.max(0, clip.startMs) / 1000, 0);
      sources.push(src);
    }
  };

  const cleanup = () => {
    for (const s of sources) {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // ignore
      }
    }
    ctx.close().catch(() => {});
  };

  const audioTrack = dest.stream.getAudioTracks()[0] ?? null;
  return { audioTrack, start, cleanup };
}

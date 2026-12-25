import { RecordingHealth, RecordingWarning } from '../shared/types';

export const FRAME_SAMPLE_W = 32;
export const FRAME_SAMPLE_H = 18;
export const FRAME_DIFF_THRESHOLD = 2.5;
export const FRAME_BLOCK_DIFF_THRESHOLD = 12;
export const STATIC_MOTION_RATIO_THRESHOLD = 0.04;

/**
 * Computes mean absolute difference (0..255) between two equally sized grayscale sample arrays.
 */
export function computeFrameMeanAbsDiff(prev: Uint8Array, next: Uint8Array): number {
  const len = Math.min(prev.length, next.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(next[i] - prev[i]);
  }
  return sum / len;
}

/**
 * Computes the peak mean absolute difference across local blocks (default 4x4)
 * so localized UI edits (typing, dropdowns, modals, cursor clicks) are detected
 * even when 90% of the screen stays static.
 */
export function computeFrameLocalPeakDiff(
  prev: Uint8Array,
  next: Uint8Array,
  width = FRAME_SAMPLE_W,
  height = FRAME_SAMPLE_H,
  blockSize = 4
): number {
  const len = Math.min(prev.length, next.length);
  if (len === 0 || width <= 0 || height <= 0) return 0;
  let maxBlockDiff = 0;
  for (let by = 0; by < height; by += blockSize) {
    for (let bx = 0; bx < width; bx += blockSize) {
      let sum = 0;
      let count = 0;
      for (let dy = 0; dy < blockSize && by + dy < height; dy++) {
        const rowOffset = (by + dy) * width;
        for (let dx = 0; dx < blockSize && bx + dx < width; dx++) {
          const idx = rowOffset + bx + dx;
          if (idx < len) {
            sum += Math.abs(next[idx] - prev[idx]);
            count++;
          }
        }
      }
      if (count > 0) {
        const mean = sum / count;
        if (mean > maxBlockDiff) maxBlockDiff = mean;
      }
    }
  }
  return maxBlockDiff;
}

/**
 * Returns true if either global mean diff or local block peak diff exceeds threshold.
 */
export function isFrameChanged(
  prev: Uint8Array,
  next: Uint8Array,
  width = FRAME_SAMPLE_W,
  height = FRAME_SAMPLE_H
): boolean {
  if (computeFrameMeanAbsDiff(prev, next) > FRAME_DIFF_THRESHOLD) {
    return true;
  }
  return computeFrameLocalPeakDiff(prev, next, width, height) > FRAME_BLOCK_DIFF_THRESHOLD;
}

/**
 * Converts RGBA pixel data into compact grayscale luminance samples for fast motion detection.
 */
export function rgbaToLumaSamples(rgba: Uint8ClampedArray): Uint8Array {
  const count = Math.floor(rgba.length / 4);
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const idx = i * 4;
    out[i] = Math.round(rgba[idx] * 0.299 + rgba[idx + 1] * 0.587 + rgba[idx + 2] * 0.114);
  }
  return out;
}

export interface EvaluateHealthInput {
  durationMs: number;
  sampledFrames: number;
  changedFrameSamples: number;
  eventCount: number;
  cursorSampleCount: number;
  initialUrl: string;
  finalUrl: string;
  visitedUrls: string[];
  wasBackgrounded: boolean;
  chunkWriteErrors: number;
}

/**
 * Produces structured RecordingHealth diagnostics and actionable warnings so neither users
 * nor AI Agents mistake a frozen/wrong-tab capture for a successful demo recording.
 */
export function evaluateRecordingHealth(input: EvaluateHealthInput): RecordingHealth {
  const sampledFrames = Math.max(0, Math.round(input.sampledFrames));
  const changedFrameSamples = Math.max(0, Math.min(sampledFrames, Math.round(input.changedFrameSamples)));
  const comparisons = Math.max(1, sampledFrames - 1);
  const motionRatio =
    sampledFrames <= 1 ? 0 : Number(Math.min(1, changedFrameSamples / comparisons).toFixed(3));

  const dedupUrls = Array.from(
    new Set(
      [input.initialUrl, ...(input.visitedUrls ?? []), input.finalUrl]
        .map((u) => (u || '').trim())
        .filter(Boolean)
    )
  ).slice(0, 50);

  const warnings: RecordingWarning[] = [];

  if (input.durationMs >= 4000 && sampledFrames >= 4) {
    const confirmedActiveSession =
      changedFrameSamples >= 3 && (input.eventCount >= 3 || dedupUrls.length >= 2);
    if (
      changedFrameSamples === 0 ||
      (motionRatio < STATIC_MOTION_RATIO_THRESHOLD && !confirmedActiveSession)
    ) {
      warnings.push('STATIC_VIDEO_FRAMES');
    }
  }
  if (input.eventCount === 0) {
    warnings.push('NO_INTERACTIONS_CAPTURED');
  }
  if (input.durationMs >= 4000 && input.cursorSampleCount === 0) {
    warnings.push('NO_CURSOR_SAMPLES');
  }
  if (input.wasBackgrounded) {
    warnings.push('TAB_BACKGROUND_DURING_REC');
  }
  if (input.durationMs >= 15000 && dedupUrls.length <= 1) {
    warnings.push('SINGLE_URL_ENTIRE_SESSION');
  }
  if (input.chunkWriteErrors > 0) {
    warnings.push('CHUNK_WRITE_ERROR');
  }

  return {
    sampledFrames,
    changedFrameSamples,
    motionRatio,
    eventCount: input.eventCount,
    cursorSampleCount: input.cursorSampleCount,
    initialUrl: input.initialUrl || dedupUrls[0] || '',
    finalUrl: input.finalUrl || dedupUrls[dedupUrls.length - 1] || '',
    visitedUrls: dedupUrls,
    wasBackgrounded: Boolean(input.wasBackgrounded),
    chunkWriteErrors: Math.max(0, Math.round(input.chunkWriteErrors)),
    warnings,
  };
}

export function formatRecordingWarningText(warning: RecordingWarning): string {
  switch (warning) {
    case 'STATIC_VIDEO_FRAMES':
      return '录制画面几乎无变化（可能停留在登录页或捕获流被冻结）';
    case 'NO_INTERACTIONS_CAPTURED':
      return '未采集到任何点击/输入交互事件（可能操作发生在其他标签页）';
    case 'NO_CURSOR_SAMPLES':
      return '未采集到鼠标移动轨迹';
    case 'TAB_BACKGROUND_DURING_REC':
      return '录制期间目标标签页曾切到后台';
    case 'SINGLE_URL_ENTIRE_SESSION':
      return '全程仅停留在同一个页面 URL';
    case 'CHUNK_WRITE_ERROR':
      return '部分录制分片写入 IndexedDB 时出错';
    default:
      return warning;
  }
}

export function hasCriticalRecordingWarning(health?: RecordingHealth): boolean {
  if (!health?.warnings?.length) return false;
  return health.warnings.some(
    (w) =>
      w === 'STATIC_VIDEO_FRAMES' ||
      w === 'NO_INTERACTIONS_CAPTURED' ||
      w === 'CHUNK_WRITE_ERROR'
  );
}

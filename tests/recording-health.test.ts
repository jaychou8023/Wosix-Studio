import { describe, expect, it } from 'vitest';
import {
  computeFrameLocalPeakDiff,
  computeFrameMeanAbsDiff,
  evaluateRecordingHealth,
  formatRecordingWarningText,
  FRAME_SAMPLE_H,
  FRAME_SAMPLE_W,
  hasCriticalRecordingWarning,
  isFrameChanged,
  rgbaToLumaSamples,
} from '../src/core/recording-health';

describe('Recording Health & Frozen-Frame Diagnostics', () => {
  it('detects zero difference on identical frames and significant diff on changed frames', () => {
    const frameA = new Uint8Array([10, 20, 30, 40, 50]);
    const frameB = new Uint8Array([10, 20, 30, 40, 50]);
    const frameC = new Uint8Array([110, 120, 130, 140, 150]);

    expect(computeFrameMeanAbsDiff(frameA, frameB)).toBe(0);
    expect(computeFrameMeanAbsDiff(frameA, frameC)).toBe(100);

    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
    const luma = rgbaToLumaSamples(rgba);
    expect(Array.from(luma)).toEqual([255, 0]);
  });

  it('detects localized UI changes (e.g. typing/dropdown) via 32x18 block peak diff', () => {
    expect(FRAME_SAMPLE_W).toBe(32);
    expect(FRAME_SAMPLE_H).toBe(18);
    const total = FRAME_SAMPLE_W * FRAME_SAMPLE_H;
    const prev = new Uint8Array(total).fill(30);
    const next = new Uint8Array(total).fill(30);

    // Change only a small 4x4 block (less than 3% of full frame, mean diff < 1.5)
    for (let y = 4; y < 8; y++) {
      for (let x = 8; x < 12; x++) {
        next[y * FRAME_SAMPLE_W + x] = 90;
      }
    }

    const globalDiff = computeFrameMeanAbsDiff(prev, next);
    const localPeak = computeFrameLocalPeakDiff(prev, next);
    expect(globalDiff).toBeLessThan(2.5);
    expect(localPeak).toBeGreaterThan(50);
    expect(isFrameChanged(prev, next)).toBe(true);
  });

  it('flags static login-page recording with zero interactions and zero cursor samples', () => {
    const health = evaluateRecordingHealth({
      durationMs: 84_142,
      sampledFrames: 84,
      changedFrameSamples: 0,
      eventCount: 0,
      cursorSampleCount: 0,
      initialUrl: 'http://10.169.10.5/#/dashboard',
      finalUrl: 'http://10.169.10.5/#/dashboard',
      visitedUrls: ['http://10.169.10.5/#/dashboard'],
      wasBackgrounded: false,
      chunkWriteErrors: 0,
    });

    expect(health.motionRatio).toBe(0);
    expect(health.warnings).toContain('STATIC_VIDEO_FRAMES');
    expect(health.warnings).toContain('NO_INTERACTIONS_CAPTURED');
    expect(health.warnings).toContain('NO_CURSOR_SAMPLES');
    expect(health.warnings).toContain('SINGLE_URL_ENTIRE_SESSION');
    expect(hasCriticalRecordingWarning(health)).toBe(true);
    expect(formatRecordingWarningText('STATIC_VIDEO_FRAMES')).toContain('几乎无变化');
  });

  it('does not false-positive STATIC_VIDEO_FRAMES on active single-page dashboard with subtle UI changes', () => {
    const health = evaluateRecordingHealth({
      durationMs: 25_000,
      sampledFrames: 50,
      changedFrameSamples: 2, // 4% motion ratio, but real user clicks + cursor movement
      eventCount: 12,
      cursorSampleCount: 160,
      initialUrl: 'http://10.169.10.5/#/dashboard',
      finalUrl: 'http://10.169.10.5/#/dashboard',
      visitedUrls: ['http://10.169.10.5/#/dashboard'],
      wasBackgrounded: false,
      chunkWriteErrors: 0,
    });

    expect(health.warnings).not.toContain('STATIC_VIDEO_FRAMES');
    expect(hasCriticalRecordingWarning(health)).toBe(false);
  });

  it('passes healthy multi-page interactive recording with zero critical warnings', () => {
    const health = evaluateRecordingHealth({
      durationMs: 32_000,
      sampledFrames: 32,
      changedFrameSamples: 18,
      eventCount: 14,
      cursorSampleCount: 240,
      initialUrl: 'http://10.169.10.5/#/dashboard',
      finalUrl: 'http://10.169.10.5/#/alerts',
      visitedUrls: [
        'http://10.169.10.5/#/dashboard',
        'http://10.169.10.5/#/logs',
        'http://10.169.10.5/#/alerts',
      ],
      wasBackgrounded: false,
      chunkWriteErrors: 0,
    });

    expect(health.motionRatio).toBeGreaterThan(0.5);
    expect(health.warnings).toEqual([]);
    expect(hasCriticalRecordingWarning(health)).toBe(false);
    expect(health.visitedUrls).toHaveLength(3);
  });
});

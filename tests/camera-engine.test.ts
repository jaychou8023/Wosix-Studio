import { describe, it, expect } from 'vitest';
import {
  CameraEngine,
  clampCameraCenter,
  computeContentRect,
  computeSelectZoom,
  computeSourceCrop,
} from '../src/core/camera-engine';

describe('CameraEngine (Spring Physics, ContentRect Alignment & Cursor Trail)', () => {
  it('converges smoothly toward target scale and position on click and auto-resets after holdMs', () => {
    const engine = new CameraEngine({
      clickZoom: 1.8,
      holdMs: 600,
      springPreset: 'snappy',
    });

    engine.step(0);
    engine.applyEvent({
      id: 'c1',
      type: 'click',
      timestampMs: 0,
      normX: 0.45,
      normY: 0.55,
    });

    for (let t = 16; t <= 450; t += 16) {
      engine.step(t);
    }
    const zoomed = engine.getState();
    expect(zoomed.scale).toBeGreaterThan(1.7);
    expect(zoomed.scale).toBeLessThanOrEqual(1.85);
    expect(zoomed.x).toBeCloseTo(0.45, 1);
    expect(zoomed.y).toBeCloseTo(0.55, 1);

    for (let t = 466; t <= 1800; t += 16) {
      engine.step(t);
    }
    const reset = engine.getState();
    expect(reset.scale).toBeCloseTo(1.0, 2);
    expect(reset.x).toBeCloseTo(0.5, 2);
    expect(reset.y).toBeCloseTo(0.5, 2);
  });

  it('clamps corner clicks strictly within [0, width] x [0, height] without black borders', () => {
    const clamped = clampCameraCenter(0.02, 0.98, 2.0);
    expect(clamped.x).toBeGreaterThanOrEqual(0.25);
    expect(clamped.y).toBeLessThanOrEqual(0.75);

    const crop = computeSourceCrop(1920, 1080, { x: 0.0, y: 1.0, scale: 2.0 });
    expect(crop.sx).toBeGreaterThanOrEqual(0);
    expect(crop.sy).toBeGreaterThanOrEqual(0);
    expect(crop.sx + crop.sw).toBeLessThanOrEqual(1920.001);
    expect(crop.sy + crop.sh).toBeLessThanOrEqual(1080.001);
    expect(crop.sw).toBeCloseTo(960, 1);
    expect(crop.sh).toBeCloseTo(540, 1);
  });

  it('strips pillarbox and letterbox black bars accurately via computeContentRect', () => {
    // 16:9 stream (1920x1080) capturing a 1280x900 (64:45) webpage -> pillarbox on left & right
    const pillar = computeContentRect(1920, 1080, 1280, 900);
    expect(pillar.y).toBe(0);
    expect(pillar.height).toBe(1080);
    expect(pillar.width).toBeCloseTo(1536, 1);
    expect(pillar.x).toBeCloseTo(192, 1);

    // Crop at scale=1.0 should match contentRect exactly (zero black bars)
    const fullCrop = computeSourceCrop(1920, 1080, { x: 0.5, y: 0.5, scale: 1.0 }, pillar);
    expect(fullCrop.sx).toBeCloseTo(192, 1);
    expect(fullCrop.sy).toBeCloseTo(0, 1);
    expect(fullCrop.sw).toBeCloseTo(1536, 1);
    expect(fullCrop.sh).toBeCloseTo(1080, 1);

    // 4:3 stream (1200x900) capturing a 16:9 (1600x900) webpage -> letterbox on top & bottom
    const letter = computeContentRect(1200, 900, 1600, 900);
    expect(letter.x).toBe(0);
    expect(letter.width).toBe(1200);
    expect(letter.height).toBeCloseTo(675, 1);
    expect(letter.y).toBeCloseTo(112.5, 1);
  });

  it('locks camera strictly at 1.0x when autoZoomEnabled is false while keeping overlays active', () => {
    const engine = new CameraEngine({
      autoZoomEnabled: false,
      clickZoom: 2.0,
      showRipple: true,
      showFocusRing: true,
      showCursor: true,
      showCursorTrail: true,
    });

    engine.step(0);
    engine.applyEvent({
      id: 'in1',
      type: 'input',
      timestampMs: 50,
      normX: 0.3,
      normY: 0.25,
      normRect: { x: 0.2, y: 0.22, width: 0.2, height: 0.06 },
      viewportWidth: 1280,
      viewportHeight: 900,
    });
    engine.applyEvent({
      id: 'clk1',
      type: 'click',
      timestampMs: 80,
      normX: 0.3,
      normY: 0.25,
    });

    for (let t = 100; t <= 400; t += 16) {
      engine.step(t);
    }

    const state = engine.getState();
    expect(state.scale).toBe(1.0);
    expect(state.x).toBe(0.5);
    expect(state.y).toBe(0.5);

    const overlays = engine.getOverlays(200);
    expect(overlays.focusRing).not.toBeNull();
    expect(overlays.ripples.length).toBe(1);
    expect(overlays.cursor?.visible).toBe(true);
    expect(overlays.viewportWidth).toBe(1280);
    expect(overlays.viewportHeight).toBe(900);
  });

  it('tracks smooth virtual cursor and expires cursorTrail points older than 380ms', () => {
    const engine = new CameraEngine({ showCursor: true, showCursorTrail: true });
    engine.step(0);

    engine.applyEvent({ id: 'm1', type: 'move', timestampMs: 100, normX: 0.2, normY: 0.2 });
    engine.applyEvent({ id: 'm2', type: 'move', timestampMs: 150, normX: 0.4, normY: 0.4 });
    engine.applyEvent({ id: 'm3', type: 'move', timestampMs: 200, normX: 0.6, normY: 0.5 });

    engine.step(220);
    expect(engine.getOverlays(220).cursorTrail.length).toBe(3);

    // At 500ms, m1 (age 400ms > 380ms) expires, m2 (350ms) and m3 (300ms) remain
    engine.step(500);
    expect(engine.getOverlays(500).cursorTrail.length).toBe(2);

    // At 700ms, all points expired (>380ms old)
    engine.step(700);
    expect(engine.getOverlays(700).cursorTrail.length).toBe(0);
  });

  it('gives ai_focus higher priority than passive click/input events until expiration', () => {
    const engine = new CameraEngine({ clickZoom: 1.5, inputZoom: 2.0 });
    engine.step(0);

    engine.applyEvent({
      id: 'ai1',
      type: 'ai_focus',
      timestampMs: 0,
      normX: 0.7,
      normY: 0.3,
      zoom: 2.2,
      durationMs: 1000,
    });

    engine.applyEvent({
      id: 'c2',
      type: 'click',
      timestampMs: 200,
      normX: 0.2,
      normY: 0.8,
    });

    const state = engine.getState();
    expect(state.targetScale).toBeCloseTo(2.2, 2);
    expect(state.targetX).toBeCloseTo(0.7, 2);
  });

  it('computes adaptive select zoom so large text selections are not cropped', () => {
    const largeRectZoom = computeSelectZoom({ x: 0.1, y: 0.2, width: 0.6, height: 0.2 }, 2.0);
    expect(largeRectZoom).toBeCloseTo(1.2, 2);

    const smallRectZoom = computeSelectZoom({ x: 0.4, y: 0.4, width: 0.1, height: 0.05 }, 1.8);
    expect(smallRectZoom).toBeCloseTo(1.8, 2);
  });
});

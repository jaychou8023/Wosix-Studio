import { describe, expect, it } from 'vitest';
import {
  CAMERA_3D_PRESET_VALUES,
  ZoomSegment,
  applyCamera3DPreset,
  createDefaultCamera3DStyle,
  createInitialEditProject,
} from '../src/shared/edit-project';
import { parseNaturalLanguageCommand } from '../src/core/ai-editor-ops';
import {
  assignShotsForZooms,
  evaluateCinematicCamera,
  resolveDynamicFocusPoint,
} from '../src/core/cinematic-choreographer';
import {
  ProjectRenderMeta,
  projectNormToCanvas,
  unprojectCanvasToNorm,
} from '../src/core/project-renderer';
import {
  disposeCinematicRenderer,
  isCinematic3DAvailable,
} from '../src/core/webgl-3d-renderer';
import type { CursorSample } from '../src/shared/types';

function makeZoom(
  id: string,
  startMs: number,
  endMs: number,
  normX = 0.5,
  normY = 0.5,
  shotId?: ZoomSegment['shotId']
): ZoomSegment {
  return {
    id,
    startMs,
    endMs,
    normX,
    normY,
    scale: 1.8,
    springPreset: 'smooth',
    shotId,
  };
}

describe('cinematic 3D camera', () => {
  it('createDefaultCamera3DStyle returns disabled full-bleed defaults with zoom-triggered transition', () => {
    const style = createDefaultCamera3DStyle();
    expect(style.enabled).toBe(false);
    expect(style.preset).toBe('off');
    expect(style.fullBleed).toBe(true);
    expect(style.dynamicFollow).toBe(true);
    expect(style.transitionMode).toBe('zoom-triggered');
    expect(style.transitionMs).toBe(520);
    expect(style.focusMode).toBe('auto-cursor');
    expect(style.motionVariety).toBe(false);
  });

  it('applyCamera3DPreset applies preset values and enables motionVariety for cinematic-follow', () => {
    const applied = applyCamera3DPreset('cinematic-follow');
    expect(applied.enabled).toBe(true);
    expect(applied.preset).toBe('cinematic-follow');
    expect(applied.rotateX).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].rotateX);
    expect(applied.rotateY).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].rotateY);
    expect(applied.rotateZ).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].rotateZ);
    expect(applied.perspective).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].perspective);
    expect(applied.dofStrength).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].dofStrength);
    expect(applied.vignette).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].vignette);
    expect(applied.transitionMode).toBe('zoom-triggered');
    expect(applied.focusMode).toBe('auto-cursor');
    expect(applied.motionVariety).toBe(true);
  });

  it('applyCamera3DPreset("off", style) disables 3D while preserving angles', () => {
    const custom = {
      ...applyCamera3DPreset('tilt-right'),
      rotateX: 12,
      rotateY: 20,
      rotateZ: 5,
    };
    const turnedOff = applyCamera3DPreset('off', custom);
    expect(turnedOff.enabled).toBe(false);
    expect(turnedOff.preset).toBe('off');
    expect(turnedOff.rotateX).toBe(12);
    expect(turnedOff.rotateY).toBe(20);
    expect(turnedOff.rotateZ).toBe(5);
  });

  it('parseNaturalLanguageCommand toggles 3D camera, random variety, seed shuffle, and focus modes', () => {
    const project = createInitialEditProject({
      sessionId: 'sess_3d_test',
      durationMs: 5000,
      events: [],
    });
    expect(project.style.camera3d).toBeUndefined();

    const enabledRes = parseNaturalLanguageCommand('开启3D电影镜头', project, []);
    expect(enabledRes).not.toBeNull();
    expect(enabledRes!.project.style.camera3d?.enabled).toBe(true);
    expect(enabledRes!.project.style.camera3d?.preset).toBe('cinematic-follow');
    expect(enabledRes!.project.style.camera3d?.motionVariety).toBe(true);

    const shuffleRes = parseNaturalLanguageCommand('3D镜头换个角度', enabledRes!.project, []);
    expect(shuffleRes).not.toBeNull();
    expect(shuffleRes!.project.style.camera3d?.motionSeed).not.toBe(
      enabledRes!.project.style.camera3d?.motionSeed
    );

    const leftRes = parseNaturalLanguageCommand('切换左侧3D斜拍透视', enabledRes!.project, []);
    expect(leftRes).not.toBeNull();
    expect(leftRes!.project.style.camera3d?.preset).toBe('tilt-left');

    const focusRes = parseNaturalLanguageCommand('开启鼠标追焦景深与聚焦自动切3D', leftRes!.project, []);
    expect(focusRes).not.toBeNull();
    expect(focusRes!.project.style.camera3d?.focusMode).toBe('auto-cursor');
    expect(focusRes!.project.style.camera3d?.transitionMode).toBe('zoom-triggered');

    const disabledRes = parseNaturalLanguageCommand('关闭3D电影镜头', enabledRes!.project, []);
    expect(disabledRes).not.toBeNull();
    expect(disabledRes!.project.style.camera3d?.enabled).toBe(false);
    expect(disabledRes!.project.style.camera3d?.preset).toBe('off');
  });

  it('zoom-triggered mode stays flat when idle, eases in smoothly, hits full 3D in zoom, and returns to flat', () => {
    const style = applyCamera3DPreset('cinematic-follow');
    const zooms = [makeZoom('z1', 2000, 4000, 0.3, 0.4)];

    const idleBefore = evaluateCinematicCamera({
      style,
      zooms,
      cursorTrack: [],
      sourceMs: 500,
    });
    expect(idleBefore.isFlat).toBe(true);
    expect(idleBefore.blend).toBe(0);

    const rampMid = evaluateCinematicCamera({
      style,
      zooms,
      cursorTrack: [],
      sourceMs: 2000 - 260, // midpoint of 520ms transitionMs
    });
    expect(rampMid.isFlat).toBe(false);
    expect(rampMid.blend).toBeGreaterThan(0.4);
    expect(rampMid.blend).toBeLessThan(0.6);

    const insideZoom = evaluateCinematicCamera({
      style,
      zooms,
      cursorTrack: [],
      sourceMs: 3000,
    });
    expect(insideZoom.isFlat).toBe(false);
    expect(insideZoom.blend).toBeCloseTo(1, 3);
    expect(insideZoom.activeShotId).not.toBeNull();

    const idleAfter = evaluateCinematicCamera({
      style,
      zooms,
      cursorTrack: [],
      sourceMs: 5200,
    });
    expect(idleAfter.isFlat).toBe(true);
    expect(idleAfter.blend).toBe(0);
  });

  it('always-3d mode eases from flat at t=0 into full 3D by 700ms', () => {
    const style = {
      ...applyCamera3DPreset('tilt-left'),
      transitionMode: 'always-3d' as const,
    };

    const atZero = evaluateCinematicCamera({
      style,
      zooms: [],
      cursorTrack: [],
      sourceMs: 0,
    });
    expect(atZero.isFlat).toBe(true);
    expect(atZero.blend).toBe(0);

    const atHalf = evaluateCinematicCamera({
      style,
      zooms: [],
      cursorTrack: [],
      sourceMs: 350,
    });
    expect(atHalf.isFlat).toBe(false);
    expect(atHalf.blend).toBeGreaterThan(0.4);
    expect(atHalf.blend).toBeLessThan(0.6);

    const atSteady = evaluateCinematicCamera({
      style,
      zooms: [],
      cursorTrack: [],
      sourceMs: 1200,
    });
    expect(atSteady.isFlat).toBe(false);
    expect(atSteady.blend).toBeCloseTo(1, 3);
    expect(Math.abs(atSteady.ry)).toBeGreaterThan(10);
  });

  it('assignShotsForZooms is deterministic, avoids consecutive repeats, changes on new seed, and respects manual shotId', () => {
    const zooms = [
      makeZoom('z1', 1000, 2000, 0.25, 0.5),
      makeZoom('z2', 3000, 4000, 0.75, 0.5),
      makeZoom('z3', 5000, 6000, 0.5, 0.2),
      makeZoom('z4', 7000, 8000, 0.5, 0.8),
      makeZoom('z5', 9000, 10000, 0.3, 0.3),
    ];

    const runA = assignShotsForZooms(zooms, 42);
    const runB = assignShotsForZooms(zooms, 42);
    expect([...runA.entries()]).toEqual([...runB.entries()]);

    // No consecutive duplicate shots
    const seq = zooms.map((z) => runA.get(z.id)!);
    for (let i = 1; i < seq.length; i++) {
      expect(seq[i]).not.toBe(seq[i - 1]);
    }

    // Different seed produces a different sequence
    const runDiffSeed = assignShotsForZooms(zooms, 9999);
    const seqDiff = zooms.map((z) => runDiffSeed.get(z.id)!);
    expect(seqDiff).not.toEqual(seq);

    // Manual shotId override is respected
    const withManual = [
      makeZoom('z1', 1000, 2000, 0.25, 0.5, 'hero-low-angle'),
      makeZoom('z2', 3000, 4000, 0.75, 0.5),
    ];
    const manualMap = assignShotsForZooms(withManual, 42);
    expect(manualMap.get('z1')).toBe('hero-low-angle');
    expect(manualMap.get('z2')).not.toBe('hero-low-angle');
  });

  it('resolveDynamicFocusPoint tracks smoothed cursor when idle and locks to zoom target during zoom', () => {
    const cursorTrack: CursorSample[] = [
      { timestampMs: 100, normX: 0.15, normY: 0.2 },
      { timestampMs: 200, normX: 0.2, normY: 0.25 },
      { timestampMs: 1000, normX: 0.82, normY: 0.76 },
      { timestampMs: 1050, normX: 0.84, normY: 0.78 },
    ];

    const idleFocus = resolveDynamicFocusPoint({
      focusMode: 'auto-cursor',
      cursorTrack,
      sourceMs: 1060,
      zoomTarget: null,
    });
    expect(idleFocus.x).toBeGreaterThan(0.8);
    expect(idleFocus.y).toBeGreaterThan(0.75);

    const zoomedFocus = resolveDynamicFocusPoint({
      focusMode: 'auto-cursor',
      cursorTrack,
      sourceMs: 1060,
      zoomTarget: { x: 0.25, y: 0.3, weight: 1 },
    });
    expect(zoomedFocus.x).toBeCloseTo(0.25, 2);
    expect(zoomedFocus.y).toBeCloseTo(0.3, 2);

    const centerFocus = resolveDynamicFocusPoint({
      focusMode: 'center',
      cursorTrack,
      sourceMs: 1060,
      zoomTarget: { x: 0.25, y: 0.3, weight: 1 },
    });
    expect(centerFocus.x).toBe(0.5);
    expect(centerFocus.y).toBe(0.5);
  });

  it('handles legacy Camera3DStyle without new optional fields gracefully', () => {
    const legacyStyle = {
      enabled: true,
      preset: 'tilt-left' as const,
      rotateX: 7,
      rotateY: -17,
      rotateZ: -3,
      perspective: 42,
      dofStrength: 0.45,
      vignette: 0.35,
      dynamicFollow: true,
      fullBleed: true,
    };
    const zooms = [makeZoom('z1', 1000, 2000, 0.5, 0.5)];
    const idlePose = evaluateCinematicCamera({
      style: legacyStyle,
      zooms,
      cursorTrack: [],
      sourceMs: 100,
    });
    expect(idlePose.isFlat).toBe(true);

    const zoomPose = evaluateCinematicCamera({
      style: legacyStyle,
      zooms,
      cursorTrack: [],
      sourceMs: 1500,
    });
    expect(zoomPose.isFlat).toBe(false);
    expect(zoomPose.blend).toBeCloseTo(1, 3);
    expect(zoomPose.ry).toBeCloseTo(-17, 1);
  });

  it('isCinematic3DAvailable safely returns false under jsdom without throwing', () => {
    disposeCinematicRenderer();
    expect(() => isCinematic3DAvailable()).not.toThrow();
    expect(isCinematic3DAvailable()).toBe(false);
  });

  it('unprojectCanvasToNorm and projectNormToCanvas round-trip consistently on 3D meta', () => {
    const meta3d: ProjectRenderMeta = {
      destX: 40,
      destY: 20,
      destW: 880,
      destH: 500,
      contentRect: { x: 0, y: 0, width: 1280, height: 720 },
      crop: { sx: 320, sy: 180, sw: 640, sh: 360 },
      is3d: true,
      quad: [
        { x: 60, y: 40 },
        { x: 920, y: 20 },
        { x: 890, y: 520 },
        { x: 40, y: 490 },
      ],
      uvRect: { u0: 0.25, v0: 0.25, u1: 0.75, v1: 0.75 },
    };

    const samples = [
      { nx: 0.25, ny: 0.25 },
      { nx: 0.5, ny: 0.5 },
      { nx: 0.75, ny: 0.75 },
      { nx: 0.35, ny: 0.62 },
    ];

    for (const s of samples) {
      const projected = projectNormToCanvas(meta3d, s.nx, s.ny);
      expect(projected).not.toBeNull();
      const unprojected = unprojectCanvasToNorm(meta3d, projected!.x, projected!.y);
      expect(unprojected).not.toBeNull();
      expect(Math.abs(unprojected!.nx - s.nx)).toBeLessThan(1e-3);
      expect(Math.abs(unprojected!.ny - s.ny)).toBeLessThan(1e-3);
    }

    const meta2d: ProjectRenderMeta = {
      destX: 0,
      destY: 0,
      destW: 960,
      destH: 540,
      contentRect: { x: 0, y: 0, width: 1280, height: 720 },
      crop: { sx: 0, sy: 0, sw: 1280, sh: 720 },
    };
    expect(projectNormToCanvas(meta2d, 0.5, 0.5)).toBeNull();
    expect(unprojectCanvasToNorm(meta2d, 480, 270)).toBeNull();
  });
});

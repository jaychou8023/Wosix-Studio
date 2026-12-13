import { describe, expect, it } from 'vitest';
import {
  CAMERA_3D_PRESET_VALUES,
  applyCamera3DPreset,
  createDefaultCamera3DStyle,
  createInitialEditProject,
} from '../src/shared/edit-project';
import { parseNaturalLanguageCommand } from '../src/core/ai-editor-ops';
import {
  ProjectRenderMeta,
  projectNormToCanvas,
  unprojectCanvasToNorm,
} from '../src/core/project-renderer';
import {
  disposeCinematicRenderer,
  isCinematic3DAvailable,
} from '../src/core/webgl-3d-renderer';

describe('cinematic 3D camera', () => {
  it('createDefaultCamera3DStyle returns disabled full-bleed defaults', () => {
    const style = createDefaultCamera3DStyle();
    expect(style.enabled).toBe(false);
    expect(style.preset).toBe('off');
    expect(style.fullBleed).toBe(true);
    expect(style.dynamicFollow).toBe(true);
  });

  it('applyCamera3DPreset applies preset values and enables 3D', () => {
    const applied = applyCamera3DPreset('cinematic-follow');
    expect(applied.enabled).toBe(true);
    expect(applied.preset).toBe('cinematic-follow');
    expect(applied.rotateX).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].rotateX);
    expect(applied.rotateY).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].rotateY);
    expect(applied.rotateZ).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].rotateZ);
    expect(applied.perspective).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].perspective);
    expect(applied.dofStrength).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].dofStrength);
    expect(applied.vignette).toBe(CAMERA_3D_PRESET_VALUES['cinematic-follow'].vignette);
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

  it('parseNaturalLanguageCommand toggles 3D cinematic camera on and off', () => {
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
    expect(enabledRes!.summary.length).toBeGreaterThan(0);

    const leftRes = parseNaturalLanguageCommand('切换左侧3D斜拍透视', enabledRes!.project, []);
    expect(leftRes).not.toBeNull();
    expect(leftRes!.project.style.camera3d?.preset).toBe('tilt-left');

    const disabledRes = parseNaturalLanguageCommand('关闭3D电影镜头', enabledRes!.project, []);
    expect(disabledRes).not.toBeNull();
    expect(disabledRes!.project.style.camera3d?.enabled).toBe(false);
    expect(disabledRes!.project.style.camera3d?.preset).toBe('off');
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

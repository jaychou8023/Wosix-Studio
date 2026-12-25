import { describe, expect, it } from 'vitest';
import {
  applyBrandPreset,
  BUILTIN_BRAND_PRESETS,
  BUILTIN_WALLPAPERS,
  createCustomBrandPreset,
  resolveWallpaperUrl,
} from '../src/shared/brand-presets';
import {
  createDefaultCanvasStyle,
  createInitialEditProject,
  getProjectTiming,
} from '../src/shared/edit-project';

describe('Brand Presets & Packaging Style', () => {
  it('keeps default CanvasStyle backward-compatible with minimal gradient', () => {
    const style = createDefaultCanvasStyle();
    expect(style.aspectRatio).toBe('16:9');
    expect(style.backgroundGradient).toEqual(['#0f172a', '#1e1b4b']);
    expect(style.background).toBeUndefined();
    expect(style.windowChrome).toBeUndefined();
    expect(style.shadow).toBeUndefined();
    expect(style.introCard).toBeUndefined();
    expect(style.outroCard).toBeUndefined();
    expect(style.activePresetId).toBeUndefined();
  });

  it('provides all 6 built-in wallpapers with resolvable URLs', () => {
    expect(BUILTIN_WALLPAPERS).toHaveLength(6);
    const ids = BUILTIN_WALLPAPERS.map((w) => w.id);
    expect(ids).toEqual([
      'obsidian-silk',
      'aurora-glass',
      'warm-dune',
      'alpine-mist',
      'emerald-mesh',
      'titanium-studio',
    ]);
    for (const id of ids) {
      const url = resolveWallpaperUrl(id);
      expect(url).toBeTruthy();
      expect(url).toContain(`wp-${id}.webp`);
    }
  });

  it('applies all 4 built-in brand presets with complete packaging fields', () => {
    expect(BUILTIN_BRAND_PRESETS).toHaveLength(4);
    const base = createDefaultCanvasStyle();

    for (const preset of BUILTIN_BRAND_PRESETS) {
      const next = applyBrandPreset(base, preset);
      expect(next.activePresetId).toBe(preset.id);
      expect(next.aspectRatio).toBe('16:9');
      expect(next.background?.type).toBe('wallpaper');
      expect(next.background?.wallpaperId).toBe(preset.stylePatch.background.wallpaperId);
      expect(next.windowChrome?.enabled).toBe(true);
      expect(next.shadow?.enabled).toBe(true);
      expect(next.introCard).toBeDefined();
      expect(next.outroCard).toBeDefined();
    }

    const aurora = applyBrandPreset(
      base,
      BUILTIN_BRAND_PRESETS.find((p) => p.id === 'aurora-keynote')!
    );
    expect(aurora.camera3d?.enabled).toBe(true);
    expect(aurora.camera3d?.fullBleed).toBe(false);
    expect(aurora.introCard?.enabled).toBe(true);
    expect(aurora.outroCard?.enabled).toBe(true);

    const cleanLight = applyBrandPreset(
      base,
      BUILTIN_BRAND_PRESETS.find((p) => p.id === 'clean-light')!
    );
    expect(cleanLight.windowChrome?.theme).toBe('light');
    expect(cleanLight.windowChrome?.showAddressBar).toBe(true);
    expect(cleanLight.introCard?.enabled).toBe(false);
    expect(cleanLight.outroCard?.enabled).toBe(false);
  });

  it('creates custom brand preset from current CanvasStyle and re-applies cleanly', () => {
    const styled = applyBrandPreset(createDefaultCanvasStyle(), BUILTIN_BRAND_PRESETS[0]);
    const custom = createCustomBrandPreset('我的发布会风格', {
      ...styled,
      padding: 48,
      watermarkText: 'MyBrand Demo',
      introCard: {
        enabled: true,
        durationMs: 2200,
        title: '自定义片头标题',
        showLogo: true,
      },
      outroCard: {
        enabled: true,
        durationMs: 2800,
        title: '自定义片尾 CTA',
        showLogo: true,
        qrMode: 'auto-url',
      },
    });
    expect(custom.builtIn).toBe(false);
    expect(custom.name).toBe('我的发布会风格');

    // Re-applying a custom preset should override default intro/outro titles
    const applied = applyBrandPreset(styled, custom);
    expect(applied.padding).toBe(48);
    expect(applied.watermarkText).toBe('MyBrand Demo');
    expect(applied.introCard?.title).toBe('自定义片头标题');
    expect(applied.outroCard?.title).toBe('自定义片尾 CTA');
    expect(applied.activePresetId).toBe(custom.id);
  });

  it('computes getProjectTiming accurately across cover/intro/outro combinations', () => {
    const project = createInitialEditProject({
      sessionId: 'sess_test',
      durationMs: 10_000,
      events: [],
    });

    // Neither cover, intro, nor outro enabled
    expect(getProjectTiming(project)).toEqual({
      coverMs: 0,
      introMs: 0,
      mainMs: 10_000,
      outroMs: 0,
      totalMs: 10_000,
    });

    // Only intro enabled
    const withIntro = {
      ...project,
      style: {
        ...project.style,
        introCard: {
          enabled: true,
          durationMs: 2200,
          title: 'Intro',
          showLogo: true,
        },
      },
    };
    expect(getProjectTiming(withIntro)).toEqual({
      coverMs: 0,
      introMs: 2200,
      mainMs: 10_000,
      outroMs: 0,
      totalMs: 12_200,
    });

    // Poster-frame cover enabled (300ms) + intro + outro + 2x speed clip
    const withAll = {
      ...withIntro,
      clips: [{ id: 'c0', sourceStartMs: 0, sourceEndMs: 10_000, speed: 2 }],
      style: {
        ...withIntro.style,
        cover: {
          enabled: true,
          mode: 'poster-frame' as const,
          durationMs: 300,
          imageAssetKey: 'cover_test',
          showTitleOverlay: false,
        },
        outroCard: {
          enabled: true,
          durationMs: 2800,
          title: 'Outro',
          showLogo: true,
          qrMode: 'auto-url' as const,
        },
      },
    };
    expect(getProjectTiming(withAll)).toEqual({
      coverMs: 300,
      introMs: 2200,
      mainMs: 5_000,
      outroMs: 2800,
      totalMs: 10_300,
    });

    // Intro-backdrop cover does not add coverMs
    const withBackdropCover = {
      ...withAll,
      style: {
        ...withAll.style,
        cover: {
          enabled: true,
          mode: 'intro-backdrop' as const,
          durationMs: 300,
          imageAssetKey: 'cover_test',
          showTitleOverlay: false,
        },
      },
    };
    expect(getProjectTiming(withBackdropCover).coverMs).toBe(0);
    expect(getProjectTiming(withBackdropCover).totalMs).toBe(10_000);
  });
});

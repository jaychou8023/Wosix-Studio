import {
  AspectRatioPreset,
  BackgroundStyle,
  Camera3DStyle,
  CanvasStyle,
  IntroCardStyle,
  OutroCardStyle,
  ShadowStyle,
  WindowChromeStyle,
  applyCamera3DPreset,
  createDefaultIntroCardStyle,
  createDefaultOutroCardStyle,
} from './edit-project';

export interface BuiltinWallpaper {
  id: string;
  name: string;
  file: string;
  fallbackGradient: [string, string];
  sceneHint: string;
}

export const BUILTIN_WALLPAPERS: BuiltinWallpaper[] = [
  {
    id: 'obsidian-silk',
    name: '曜石丝绸',
    file: 'wallpapers/wp-obsidian-silk.webp',
    fallbackGradient: ['#0b0f19', '#1e2436'],
    sceneHint: 'SaaS 发布会 / 暗色控制台',
  },
  {
    id: 'aurora-glass',
    name: '极光棱镜',
    file: 'wallpapers/wp-aurora-glass.webp',
    fallbackGradient: ['#0f172a', '#4c1d95'],
    sceneHint: '产品发布片头 / 创意 AI 工具',
  },
  {
    id: 'warm-dune',
    name: '暖砂暮光',
    file: 'wallpapers/wp-warm-dune.webp',
    fallbackGradient: ['#2d1b1e', '#9a5a3a'],
    sceneHint: '消费级应用 / 设计类工具',
  },
  {
    id: 'alpine-mist',
    name: '雪峰云雾',
    file: 'wallpapers/wp-alpine-mist.webp',
    fallbackGradient: ['#cbd5e1', '#e2e8f0'],
    sceneHint: '白底 SaaS / 文档教程',
  },
  {
    id: 'emerald-mesh',
    name: '翡翠暗幕',
    file: 'wallpapers/wp-emerald-mesh.webp',
    fallbackGradient: ['#052e2b', '#0f3d3e'],
    sceneHint: '政企汇报 / 能源安全控制台',
  },
  {
    id: 'titanium-studio',
    name: '钛金光影',
    file: 'wallpapers/wp-titanium-studio.webp',
    fallbackGradient: ['#18181b', '#3f3f46'],
    sceneHint: '硬件工具 / 极简高级演示',
  },
];

export function resolveWallpaperUrl(wallpaperId: string): string | null {
  const wp = BUILTIN_WALLPAPERS.find((w) => w.id === wallpaperId);
  if (!wp) return null;
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
      return chrome.runtime.getURL(wp.file);
    }
  } catch {
    // non-extension context
  }
  return `./${wp.file}`;
}

export type ShadowPresetId = 'none' | 'soft' | 'elevated' | 'keynote';

export const SHADOW_PRESETS: Record<ShadowPresetId, { label: string; style: ShadowStyle }> = {
  none: {
    label: '无',
    style: { enabled: false, blur: 0, offsetY: 0, opacity: 0, spread: 0 },
  },
  soft: {
    label: '柔和',
    style: { enabled: true, blur: 36, offsetY: 16, opacity: 0.32, spread: 0 },
  },
  elevated: {
    label: '立体',
    style: { enabled: true, blur: 64, offsetY: 28, opacity: 0.52, spread: 4 },
  },
  keynote: {
    label: '发布会',
    style: { enabled: true, blur: 92, offsetY: 38, opacity: 0.68, spread: 10 },
  },
};

export interface BrandPreset {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  previewGradient: [string, string];
  previewWallpaperId?: string;
  stylePatch: {
    aspectRatio: AspectRatioPreset;
    padding: number;
    borderRadius: number;
    backgroundGradient: [string, string];
    background: BackgroundStyle;
    windowChrome: WindowChromeStyle;
    shadow: ShadowStyle;
    camera3d?: Camera3DStyle;
    watermarkText?: string;
    introCard?: Partial<IntroCardStyle>;
    outroCard?: Partial<OutroCardStyle>;
  };
}

export const BUILTIN_BRAND_PRESETS: BrandPreset[] = [
  {
    id: 'saas-dark',
    name: 'SaaS 暗黑发布',
    description: '曜石丝绸 · 深色浏览器外壳 · 立体大投影 · 片头片尾',
    builtIn: true,
    previewGradient: ['#0b0f19', '#1e2436'],
    previewWallpaperId: 'obsidian-silk',
    stylePatch: {
      aspectRatio: '16:9',
      padding: 40,
      borderRadius: 16,
      backgroundGradient: ['#0b0f19', '#1e2436'],
      background: {
        type: 'wallpaper',
        wallpaperId: 'obsidian-silk',
        blurPx: 0,
        dimOpacity: 0.12,
      },
      windowChrome: {
        enabled: true,
        theme: 'dark',
        showTrafficLights: true,
        showAddressBar: true,
        borderOpacity: 0.24,
      },
      shadow: { ...SHADOW_PRESETS.keynote.style },
      camera3d: applyCamera3DPreset('off'),
      introCard: {
        enabled: true,
        durationMs: 2200,
        badgeText: 'PRODUCT DEMO',
        showLogo: true,
      },
      outroCard: {
        enabled: true,
        durationMs: 2800,
        showLogo: true,
        qrMode: 'auto-url',
      },
    },
  },
  {
    id: 'aurora-keynote',
    name: '极光发布会',
    description: '极光棱镜 · 3D 电影跟拍悬浮卡片 · 柔光投影 · 片头片尾',
    builtIn: true,
    previewGradient: ['#0f172a', '#4c1d95'],
    previewWallpaperId: 'aurora-glass',
    stylePatch: {
      aspectRatio: '16:9',
      padding: 36,
      borderRadius: 16,
      backgroundGradient: ['#0f172a', '#4c1d95'],
      background: {
        type: 'wallpaper',
        wallpaperId: 'aurora-glass',
        blurPx: 2,
        dimOpacity: 0.14,
      },
      windowChrome: {
        enabled: true,
        theme: 'dark',
        showTrafficLights: true,
        showAddressBar: false,
        borderOpacity: 0.28,
      },
      shadow: { ...SHADOW_PRESETS.elevated.style },
      camera3d: {
        ...applyCamera3DPreset('cinematic-follow'),
        fullBleed: false,
      },
      introCard: {
        enabled: true,
        durationMs: 2400,
        badgeText: 'KEYNOTE LAUNCH',
        showLogo: true,
      },
      outroCard: {
        enabled: true,
        durationMs: 3000,
        showLogo: true,
        qrMode: 'auto-url',
      },
    },
  },
  {
    id: 'executive-green',
    name: '政企稳重汇报',
    description: '翡翠暗幕 · 轻模糊 · 无地址栏深色外壳 · 品牌水印',
    builtIn: true,
    previewGradient: ['#052e2b', '#0f3d3e'],
    previewWallpaperId: 'emerald-mesh',
    stylePatch: {
      aspectRatio: '16:9',
      padding: 36,
      borderRadius: 14,
      backgroundGradient: ['#052e2b', '#0f3d3e'],
      background: {
        type: 'wallpaper',
        wallpaperId: 'emerald-mesh',
        blurPx: 6,
        dimOpacity: 0.18,
      },
      windowChrome: {
        enabled: true,
        theme: 'dark',
        showTrafficLights: true,
        showAddressBar: false,
        borderOpacity: 0.2,
      },
      shadow: { ...SHADOW_PRESETS.soft.style },
      camera3d: applyCamera3DPreset('off'),
      watermarkText: 'Wosix Studio · 产品汇报',
      introCard: {
        enabled: false,
      },
      outroCard: {
        enabled: false,
      },
    },
  },
  {
    id: 'clean-light',
    name: '极简白底教程',
    description: '雪峰云雾 · macOS 浅色外壳含地址栏 · 浅柔投影',
    builtIn: true,
    previewGradient: ['#cbd5e1', '#e2e8f0'],
    previewWallpaperId: 'alpine-mist',
    stylePatch: {
      aspectRatio: '16:9',
      padding: 36,
      borderRadius: 14,
      backgroundGradient: ['#cbd5e1', '#e2e8f0'],
      background: {
        type: 'wallpaper',
        wallpaperId: 'alpine-mist',
        blurPx: 0,
        dimOpacity: 0,
      },
      windowChrome: {
        enabled: true,
        theme: 'light',
        showTrafficLights: true,
        showAddressBar: true,
        borderOpacity: 0.35,
      },
      shadow: { ...SHADOW_PRESETS.soft.style },
      camera3d: applyCamera3DPreset('off'),
      introCard: {
        enabled: false,
      },
      outroCard: {
        enabled: false,
      },
    },
  },
];

/**
 * Pure function that applies a BrandPreset to an existing CanvasStyle,
 * preserving user-authored copy (intro/outro titles, CTA URL, custom logo/QR keys, URL text)
 * while updating visual layout, background, window chrome, shadow, and 3D camera settings.
 */
export function applyBrandPreset(
  currentStyle: CanvasStyle,
  preset: BrandPreset
): CanvasStyle {
  const patch = preset.stylePatch;
  const baseIntro = currentStyle.introCard ?? createDefaultIntroCardStyle();
  const baseOutro = currentStyle.outroCard ?? createDefaultOutroCardStyle();

  const nextIntro: IntroCardStyle = patch.introCard
    ? {
        ...baseIntro,
        ...patch.introCard,
        title: preset.builtIn
          ? baseIntro.title || patch.introCard.title || 'Wosix Studio 产品演示'
          : patch.introCard.title || baseIntro.title || 'Wosix Studio 产品演示',
      }
    : baseIntro;

  const nextOutro: OutroCardStyle = patch.outroCard
    ? {
        ...baseOutro,
        ...patch.outroCard,
        title: preset.builtIn
          ? baseOutro.title || patch.outroCard.title || '立即体验 Wosix Studio'
          : patch.outroCard.title || baseOutro.title || '立即体验 Wosix Studio',
      }
    : baseOutro;

  return {
    ...currentStyle,
    aspectRatio: patch.aspectRatio,
    padding: patch.padding,
    borderRadius: patch.borderRadius,
    backgroundGradient: [...patch.backgroundGradient] as [string, string],
    background: {
      ...patch.background,
      customImageKey:
        patch.background.type === 'custom-image'
          ? patch.background.customImageKey ?? currentStyle.background?.customImageKey
          : currentStyle.background?.customImageKey,
    },
    windowChrome: {
      ...patch.windowChrome,
      urlText: currentStyle.windowChrome?.urlText ?? patch.windowChrome.urlText ?? '',
    },
    shadow: { ...patch.shadow },
    camera3d: patch.camera3d ? { ...patch.camera3d } : currentStyle.camera3d,
    watermarkText:
      patch.watermarkText !== undefined ? patch.watermarkText : currentStyle.watermarkText,
    introCard: nextIntro,
    outroCard: nextOutro,
    activePresetId: preset.id,
  };
}

export function createCustomBrandPreset(name: string, style: CanvasStyle): BrandPreset {
  const id = `custom_${Date.now().toString(36)}`;
  const bg = style.background ?? {
    type: 'gradient' as const,
    blurPx: 0,
    dimOpacity: 0,
  };
  return {
    id,
    name: name.trim() || '自定义品牌模板',
    description: `${style.aspectRatio === 'auto' ? '原比' : style.aspectRatio} · ${
      bg.type === 'wallpaper'
        ? BUILTIN_WALLPAPERS.find((w) => w.id === bg.wallpaperId)?.name ?? '壁纸'
        : bg.type === 'custom-image'
          ? '自定义图'
          : '渐变'
    }`,
    builtIn: false,
    previewGradient: [...style.backgroundGradient] as [string, string],
    previewWallpaperId: bg.type === 'wallpaper' ? bg.wallpaperId : undefined,
    stylePatch: {
      aspectRatio: style.aspectRatio,
      padding: style.padding,
      borderRadius: style.borderRadius,
      backgroundGradient: [...style.backgroundGradient] as [string, string],
      background: { ...bg },
      windowChrome: style.windowChrome
        ? { ...style.windowChrome }
        : {
            enabled: false,
            theme: 'dark',
            showTrafficLights: true,
            showAddressBar: true,
            borderOpacity: 0.25,
          },
      shadow: style.shadow
        ? { ...style.shadow }
        : { ...SHADOW_PRESETS.soft.style },
      camera3d: style.camera3d ? { ...style.camera3d } : undefined,
      watermarkText: style.watermarkText,
      introCard: style.introCard ? { ...style.introCard } : undefined,
      outroCard: style.outroCard ? { ...style.outroCard } : undefined,
    },
  };
}

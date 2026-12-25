import type {
  Camera3DFocusMode,
  Camera3DStyle,
  Camera3DTransitionMode,
  CinematicShotId,
  ZoomSegment,
} from '../shared/edit-project';
import type { CursorSample } from '../shared/types';

export type ConcreteCinematicShotId = Exclude<CinematicShotId, 'auto'>;

export const CINEMATIC_SHOT_LABELS: Record<CinematicShotId, string> = {
  auto: '自动分配（多机位）',
  'orbit-left': '左斜环绕',
  'orbit-right': '右斜环绕',
  'hero-low-angle': '英雄仰拍',
  'top-down-desk': '俯视桌面',
  'dolly-sweep': '横移推镜',
  'focus-push': '微倾推近',
};

interface ShotPrototype {
  rx: number;
  ry: number;
  rz: number;
  fovDelta: number;
  /** 聚焦期间缓慢漂移增量（度） */
  driftRx: number;
  driftRy: number;
  driftRz: number;
}

const SHOT_PROTOTYPES: Record<ConcreteCinematicShotId, ShotPrototype> = {
  'orbit-left': {
    rx: 8,
    ry: -15,
    rz: -2.2,
    fovDelta: -2,
    driftRx: 1.4,
    driftRy: 5.5,
    driftRz: 0.7,
  },
  'orbit-right': {
    rx: 8,
    ry: 15,
    rz: 2.2,
    fovDelta: -2,
    driftRx: 1.4,
    driftRy: -5.5,
    driftRz: -0.7,
  },
  'hero-low-angle': {
    rx: -10,
    ry: -8,
    rz: -1.5,
    fovDelta: -4,
    driftRx: 2.2,
    driftRy: 3.5,
    driftRz: 0.5,
  },
  'top-down-desk': {
    rx: 14,
    ry: -5,
    rz: -1.0,
    fovDelta: 0,
    driftRx: -2.0,
    driftRy: 4.0,
    driftRz: 0.4,
  },
  'dolly-sweep': {
    rx: 6,
    ry: -11,
    rz: -1.8,
    fovDelta: -3,
    driftRx: 0.8,
    driftRy: 14.0,
    driftRz: 1.8,
  },
  'focus-push': {
    rx: 4,
    ry: 5,
    rz: 0.8,
    fovDelta: -6,
    driftRx: 1.0,
    driftRy: -2.5,
    driftRz: -0.4,
  },
};

const ALL_CONCRETE_SHOTS: ConcreteCinematicShotId[] = [
  'orbit-left',
  'orbit-right',
  'hero-low-angle',
  'top-down-desk',
  'dolly-sweep',
  'focus-push',
];

export interface EvaluatedCinematicPose {
  /** 0 = 完全平面 2D，1 = 完全进入目标 3D 姿态 */
  blend: number;
  /** true 时完全处于平面状态，可直接走 2D 高速清晰渲染管线 */
  isFlat: boolean;
  rx: number;
  ry: number;
  rz: number;
  fovY: number;
  dofStrength: number;
  vignette: number;
  focusNormX: number;
  focusNormY: number;
  /** 清晰焦点半径（归一化，0.14 ~ 0.34） */
  focusRadius: number;
  /** 当前生效的机位 ID（便于调试与测试） */
  activeShotId: ConcreteCinematicShotId | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Quintic smootherstep：电影级丝滑缓入缓出（零起止加速度冲击） */
function easeInOutQuint(t: number): number {
  const c = clamp01(t);
  return c * c * c * (c * (c * 6 - 15) + 10);
}

/** FNV-1a 32-bit 哈希 */
function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 确定性伪随机数生成器 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 为项目中的每段 ZoomSegment 确定性分配 3D 运镜机位：
 * - 同一 seed + 同一 zooms 永远产出相同机位序列（保证预览与导出逐帧一致）
 * - 相邻两段绝不重复同一机位
 * - 结合焦点的空间构图偏置（靠左偏右斜拍、靠右偏左斜拍、靠上偏俯视、靠下偏仰拍）
 * - 若 ZoomSegment.shotId 已手动指定（非 'auto'），优先尊重手动设置
 */
export function assignShotsForZooms(
  zooms: ZoomSegment[],
  seed = 42
): Map<string, ConcreteCinematicShotId> {
  const result = new Map<string, ConcreteCinematicShotId>();
  if (zooms.length === 0) return result;

  const sorted = [...zooms].sort((a, b) => a.startMs - b.startMs);
  let prevShot: ConcreteCinematicShotId | null = null;

  for (let i = 0; i < sorted.length; i++) {
    const seg = sorted[i];
    if (seg.shotId && seg.shotId !== 'auto' && seg.shotId in SHOT_PROTOTYPES) {
      result.set(seg.id, seg.shotId);
      prevShot = seg.shotId;
      continue;
    }

    const segSeed = (hashString(`${seg.id}:${seg.startMs}:${i}`) ^ Math.imul(seed | 0, 2654435761)) >>> 0;
    const rng = mulberry32(segSeed);

    const candidates = ALL_CONCRETE_SHOTS.filter((s) => s !== prevShot);
    const weights = candidates.map((shot) => {
      let w = 1.0;
      if (seg.normX < 0.42 && (shot === 'orbit-right' || shot === 'dolly-sweep')) w += 1.25;
      if (seg.normX > 0.58 && (shot === 'orbit-left' || shot === 'dolly-sweep')) w += 1.25;
      if (seg.normY < 0.36 && (shot === 'top-down-desk' || shot === 'focus-push')) w += 1.1;
      if (seg.normY > 0.64 && (shot === 'hero-low-angle' || shot === 'orbit-left' || shot === 'orbit-right')) {
        w += 1.1;
      }
      return w;
    });

    const totalW = weights.reduce((acc, w) => acc + w, 0);
    let pick = rng() * totalW;
    let chosen: ConcreteCinematicShotId = candidates[0];
    for (let j = 0; j < candidates.length; j++) {
      pick -= weights[j];
      if (pick <= 0) {
        chosen = candidates[j];
        break;
      }
    }

    result.set(seg.id, chosen);
    prevShot = chosen;
  }

  return result;
}

/**
 * 从 cursorTrack 中提取 sourceMs 附近的指数加权低通平滑光标坐标（140ms 窗口），避免高速甩鼠标导致景深焦点抖动。
 */
function sampleSmoothedCursor(
  cursorTrack: CursorSample[],
  sourceMs: number,
  windowMs = 140
): { x: number; y: number } | null {
  if (!cursorTrack || cursorTrack.length === 0) return null;

  let lo = 0;
  let hi = cursorTrack.length - 1;
  let endIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (cursorTrack[mid].timestampMs <= sourceMs) {
      endIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (endIdx < 0) {
    const first = cursorTrack[0];
    return { x: clamp01(first.normX), y: clamp01(first.normY) };
  }

  let sumX = 0;
  let sumY = 0;
  let sumW = 0;
  const maxSamples = 10;
  for (let i = endIdx; i >= 0 && endIdx - i < maxSamples; i--) {
    const s = cursorTrack[i];
    const age = sourceMs - s.timestampMs;
    if (age > windowMs && i < endIdx) break;
    const w = Math.exp(-Math.max(0, age) / 55);
    sumX += clamp01(s.normX) * w;
    sumY += clamp01(s.normY) * w;
    sumW += w;
  }

  if (sumW <= 0) return null;
  return { x: clamp01(sumX / sumW), y: clamp01(sumY / sumW) };
}

/**
 * 解析当前帧的景深焦点坐标与清晰半径。
 */
export function resolveDynamicFocusPoint(params: {
  focusMode: Camera3DFocusMode;
  cursorTrack: CursorSample[];
  sourceMs: number;
  zoomTarget?: { x: number; y: number; weight: number } | null;
}): { x: number; y: number; radius: number } {
  const { focusMode, cursorTrack, sourceMs, zoomTarget } = params;

  if (focusMode === 'center') {
    return { x: 0.5, y: 0.5, radius: 0.28 };
  }

  const zWeight = zoomTarget ? clamp01(zoomTarget.weight) : 0;

  if (focusMode === 'zoom-only') {
    if (zoomTarget && zWeight > 0.001) {
      const t = easeInOutQuint(zWeight);
      return {
        x: lerp(0.5, clamp01(zoomTarget.x), t),
        y: lerp(0.5, clamp01(zoomTarget.y), t),
        radius: lerp(0.25, 0.18, t),
      };
    }
    return { x: 0.5, y: 0.5, radius: 0.25 };
  }

  // 'auto-cursor': 非聚焦时跟随平滑光标，聚焦时丝滑锁定缩放目标点
  const cursor = sampleSmoothedCursor(cursorTrack, sourceMs) ?? { x: 0.5, y: 0.5 };
  if (zoomTarget && zWeight > 0.001) {
    const t = easeInOutQuint(zWeight);
    return {
      x: lerp(cursor.x, clamp01(zoomTarget.x), t),
      y: lerp(cursor.y, clamp01(zoomTarget.y), t),
      radius: lerp(0.22, 0.17, t),
    };
  }

  return { x: cursor.x, y: cursor.y, radius: 0.22 };
}

/**
 * 电影级 3D 运镜导演核心计算函数（纯函数，无副作用，预览与导出共用）。
 */
export function evaluateCinematicCamera(params: {
  style: Camera3DStyle;
  zooms: ZoomSegment[];
  cursorTrack: CursorSample[];
  sourceMs: number;
  sourceDurationMs?: number;
}): EvaluatedCinematicPose {
  const { style, zooms, cursorTrack, sourceMs } = params;

  const baseFov = clamp(style.perspective || 42, 30, 65);
  if (!style.enabled) {
    return {
      blend: 0,
      isFlat: true,
      rx: 0,
      ry: 0,
      rz: 0,
      fovY: baseFov,
      dofStrength: 0,
      vignette: 0,
      focusNormX: 0.5,
      focusNormY: 0.5,
      focusRadius: 0.26,
      activeShotId: null,
    };
  }

  const transitionMode: Camera3DTransitionMode = style.transitionMode ?? 'zoom-triggered';
  const transitionMs = clamp(style.transitionMs ?? 520, 250, 1200);
  const focusMode: Camera3DFocusMode = style.focusMode ?? 'auto-cursor';
  const motionVariety = style.motionVariety ?? (style.preset === 'cinematic-follow');
  const motionSeed = style.motionSeed ?? 42;

  const shotMap = assignShotsForZooms(zooms, motionSeed);

  // 收集当前 sourceMs 命中的所有缩放段权重（支持相邻段直接 cross-fade 切换机位）
  const activeEntries: Array<{
    seg: ZoomSegment;
    weight: number;
    progress: number;
    shotId: ConcreteCinematicShotId | null;
    rx: number;
    ry: number;
    rz: number;
    fovY: number;
  }> = [];

  for (const seg of zooms) {
    const enterStart = seg.startMs - transitionMs;
    const exitEnd = seg.endMs + transitionMs;
    if (sourceMs < enterStart || sourceMs > exitEnd) continue;

    let weight = 1;
    if (sourceMs < seg.startMs) {
      weight = easeInOutQuint((sourceMs - enterStart) / transitionMs);
    } else if (sourceMs > seg.endMs) {
      weight = 1 - easeInOutQuint((sourceMs - seg.endMs) / transitionMs);
    }

    if (weight <= 0.0005) continue;

    const progress = clamp01((sourceMs - seg.startMs) / Math.max(1, seg.endMs - seg.startMs));
    const useShot = motionVariety || Boolean(seg.shotId && seg.shotId !== 'auto');
    const assignedShot = useShot ? (shotMap.get(seg.id) ?? 'orbit-left') : null;

    let rx: number;
    let ry: number;
    let rz: number;
    let fovY: number;

    if (assignedShot) {
      const proto = SHOT_PROTOTYPES[assignedShot];
      const drift = progress - 0.5;
      rx = proto.rx + proto.driftRx * drift;
      ry = proto.ry + proto.driftRy * drift;
      rz = proto.rz + proto.driftRz * drift;
      fovY = clamp(baseFov + proto.fovDelta, 30, 65);
    } else {
      rx = clamp(style.rotateX, -20, 20);
      ry = clamp(style.rotateY, -25, 25);
      rz = clamp(style.rotateZ, -12, 12);
      fovY = baseFov;
    }

    activeEntries.push({ seg, weight, progress, shotId: assignedShot, rx, ry, rz, fovY });
  }

  // 合并所有命中的缩放段姿态与焦点
  let sumWeight = 0;
  let zoomRx = 0;
  let zoomRy = 0;
  let zoomRz = 0;
  let zoomFov = 0;
  let zoomFocusX = 0;
  let zoomFocusY = 0;
  let dominantShotId: ConcreteCinematicShotId | null = null;
  let dominantWeight = -1;

  for (const e of activeEntries) {
    sumWeight += e.weight;
    zoomRx += e.rx * e.weight;
    zoomRy += e.ry * e.weight;
    zoomRz += e.rz * e.weight;
    zoomFov += e.fovY * e.weight;
    zoomFocusX += clamp01(e.seg.normX) * e.weight;
    zoomFocusY += clamp01(e.seg.normY) * e.weight;
    if (e.weight > dominantWeight) {
      dominantWeight = e.weight;
      dominantShotId = e.shotId;
    }
  }

  const hasZoom = sumWeight > 0.0005;
  const zoomBlend = clamp01(sumWeight);
  if (hasZoom) {
    zoomRx /= sumWeight;
    zoomRy /= sumWeight;
    zoomRz /= sumWeight;
    zoomFov /= sumWeight;
    zoomFocusX /= sumWeight;
    zoomFocusY /= sumWeight;
  }

  const focus = resolveDynamicFocusPoint({
    focusMode,
    cursorTrack,
    sourceMs,
    zoomTarget: hasZoom ? { x: zoomFocusX, y: zoomFocusY, weight: zoomBlend } : null,
  });

  // 根据过渡模式计算最终 blend 与基础姿态
  let blend: number;
  let targetRx: number;
  let targetRy: number;
  let targetRz: number;
  let targetFov: number;

  if (transitionMode === 'zoom-triggered') {
    blend = zoomBlend;
    if (blend <= 0.002) {
      return {
        blend: 0,
        isFlat: true,
        rx: 0,
        ry: 0,
        rz: 0,
        fovY: baseFov,
        dofStrength: 0,
        vignette: 0,
        focusNormX: focus.x,
        focusNormY: focus.y,
        focusRadius: focus.radius,
        activeShotId: null,
      };
    }
    targetRx = zoomRx;
    targetRy = zoomRy;
    targetRz = zoomRz;
    targetFov = zoomFov;
  } else {
    // 'always-3d'：开场前 700ms 平面→3D 丝滑入画，平时带轻微呼吸感，聚焦时平滑切入机位角度
    const introBlend = easeInOutQuint(sourceMs / 700);
    blend = introBlend;
    if (blend <= 0.002) {
      return {
        blend: 0,
        isFlat: true,
        rx: 0,
        ry: 0,
        rz: 0,
        fovY: baseFov,
        dofStrength: 0,
        vignette: 0,
        focusNormX: focus.x,
        focusNormY: focus.y,
        focusRadius: focus.radius,
        activeShotId: null,
      };
    }

    const idleRx = clamp(style.rotateX, -20, 20) + Math.cos(sourceMs / 2800) * 0.6;
    const idleRy = clamp(style.rotateY, -25, 25) + Math.sin(sourceMs / 2200) * 1.2;
    const idleRz = clamp(style.rotateZ, -12, 12);

    if (hasZoom) {
      targetRx = lerp(idleRx, zoomRx, zoomBlend);
      targetRy = lerp(idleRy, zoomRy, zoomBlend);
      targetRz = lerp(idleRz, zoomRz, zoomBlend);
      targetFov = lerp(baseFov, zoomFov, zoomBlend);
    } else {
      targetRx = idleRx;
      targetRy = idleRy;
      targetRz = idleRz;
      targetFov = baseFov;
    }
  }

  // 动态视差微调（随焦点/鼠标轻度联动，按 blend 缩放避免平面状态跳变）
  const parallaxRx = style.dynamicFollow ? (focus.y - 0.5) * 6 : 0;
  const parallaxRy = style.dynamicFollow ? (focus.x - 0.5) * 10 : 0;

  const finalRx = clamp((targetRx + parallaxRx) * blend, -30, 30);
  const finalRy = clamp((targetRy + parallaxRy) * blend, -35, 35);
  const finalRz = clamp(targetRz * blend, -20, 20);
  const finalFov = clamp(lerp(50, targetFov, blend), 30, 65);
  const finalDof = clamp((style.dofStrength ?? 0.45) * blend, 0, 1);
  const finalVignette = clamp((style.vignette ?? 0.35) * blend, 0, 1);

  return {
    blend,
    isFlat: false,
    rx: finalRx,
    ry: finalRy,
    rz: finalRz,
    fovY: finalFov,
    dofStrength: finalDof,
    vignette: finalVignette,
    focusNormX: focus.x,
    focusNormY: focus.y,
    focusRadius: focus.radius,
    activeShotId: dominantShotId,
  };
}

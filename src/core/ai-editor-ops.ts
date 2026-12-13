import {
  AnnotationItem,
  AspectRatioPreset,
  Camera3DPreset,
  CaptionItem,
  CanvasStyle,
  EditProject,
  VideoClip,
  ZoomSegment,
  applyCamera3DPreset,
  createDefaultCamera3DStyle,
} from '../shared/edit-project';
import { InteractionEvent, NormRect, SpringPreset } from '../shared/types';

export interface AutoTrimIdleOptions {
  minIdleMs?: number;
  keepPaddingMs?: number;
  mode?: 'cut' | 'speedup';
  idleSpeed?: number;
}

export interface DetectedIdleSpan {
  id: string;
  sourceStartMs: number;
  sourceEndMs: number;
  durationMs: number;
}

export interface AutoPolishZoomsOptions {
  maxScale?: number;
  minGapMs?: number;
  springPreset?: SpringPreset;
}

export interface PrivacyBlurOptions {
  startMs?: number;
  endMs?: number;
  blurPx?: number;
  label?: string;
}

export interface ProjectPatch {
  clips?: VideoClip[];
  zooms?: ZoomSegment[];
  captions?: CaptionItem[];
  annotations?: AnnotationItem[];
  style?: Partial<CanvasStyle>;
}

/**
 * Detects long idle spans (no interactions) for non-destructive "Preview First, Accept/Ignore" UX.
 */
export function detectIdleSpans(
  project: EditProject,
  events: InteractionEvent[],
  options: Pick<AutoTrimIdleOptions, 'minIdleMs' | 'keepPaddingMs'> = {}
): DetectedIdleSpan[] {
  const minIdleMs = Math.max(800, options.minIdleMs ?? 2000);
  const keepPaddingMs = Math.max(150, options.keepPaddingMs ?? 500);

  const activeTimes = events
    .filter((e) => e.type !== 'move')
    .map((e) => e.timestampMs)
    .filter((t) => t >= 0 && t <= project.sourceDurationMs)
    .sort((a, b) => a - b);

  if (activeTimes.length === 0) {
    return [];
  }

  const busy: Array<[number, number]> = [];
  for (const t of activeTimes) {
    const s = Math.max(0, t - keepPaddingMs);
    const e = Math.min(project.sourceDurationMs, t + keepPaddingMs);
    const prev = busy[busy.length - 1];
    if (prev && s <= prev[1]) {
      prev[1] = Math.max(prev[1], e);
    } else {
      busy.push([s, e]);
    }
  }

  const spans: DetectedIdleSpan[] = [];
  let cursor = 0;
  for (const [bStart, bEnd] of busy) {
    const gap = bStart - cursor;
    if (gap >= minIdleMs) {
      spans.push({
        id: `idle_${spans.length + 1}_${Math.round(cursor)}`,
        sourceStartMs: Math.round(cursor),
        sourceEndMs: Math.round(bStart),
        durationMs: Math.round(gap),
      });
    }
    cursor = bEnd;
  }

  const trailing = project.sourceDurationMs - cursor;
  if (trailing >= minIdleMs) {
    spans.push({
      id: `idle_${spans.length + 1}_${Math.round(cursor)}`,
      sourceStartMs: Math.round(cursor),
      sourceEndMs: Math.round(project.sourceDurationMs),
      durationMs: Math.round(trailing),
    });
  }

  return spans;
}

/**
 * Applies a single accepted idle span decision (cut out or speedup) to current project clips.
 */
export function applyIdleSpanDecision(
  project: EditProject,
  span: DetectedIdleSpan,
  mode: 'cut' | 'speedup' = 'cut',
  idleSpeed = 3.0
): EditProject {
  const nextClips: VideoClip[] = [];
  for (const clip of project.clips) {
    if (clip.sourceEndMs <= span.sourceStartMs || clip.sourceStartMs >= span.sourceEndMs) {
      nextClips.push(clip);
      continue;
    }
    if (clip.sourceStartMs < span.sourceStartMs) {
      nextClips.push({
        ...clip,
        id: `${clip.id}_L`,
        sourceEndMs: span.sourceStartMs,
      });
    }
    if (mode === 'speedup') {
      const s = Math.max(clip.sourceStartMs, span.sourceStartMs);
      const e = Math.min(clip.sourceEndMs, span.sourceEndMs);
      if (e > s) {
        nextClips.push({
          ...clip,
          id: `${clip.id}_S`,
          sourceStartMs: s,
          sourceEndMs: e,
          speed: idleSpeed,
        });
      }
    }
    if (clip.sourceEndMs > span.sourceEndMs) {
      nextClips.push({
        ...clip,
        id: `${clip.id}_R`,
        sourceStartMs: span.sourceEndMs,
      });
    }
  }

  if (nextClips.length === 0) return project;
  return { ...project, clips: nextClips };
}

/**
 * Automatically trims or speeds up long idle spans (e.g. loading spinners) where no interactions occur.
 */
export function autoTrimIdle(
  project: EditProject,
  events: InteractionEvent[],
  options: AutoTrimIdleOptions = {}
): EditProject {
  const minIdleMs = Math.max(800, options.minIdleMs ?? 2400);
  const keepPaddingMs = Math.max(150, options.keepPaddingMs ?? 550);
  const mode = options.mode ?? 'cut';
  const idleSpeed = Math.max(1.5, Math.min(4.0, options.idleSpeed ?? 3.0));

  const spans = detectIdleSpans(project, events, { minIdleMs, keepPaddingMs });
  if (spans.length === 0) return project;

  let next = project;
  for (const span of spans) {
    next = applyIdleSpanDecision(next, span, mode, idleSpeed);
  }
  return next;
}

/**
 * Merges nearby jittery zoom segments, clamps max scale, and unifies spring preset.
 * Preserves human-edited segments (aiGenerated === false) untouched.
 */
export function autoPolishZooms(
  project: EditProject,
  options: AutoPolishZoomsOptions = {}
): EditProject {
  const maxScale = Math.max(1.1, Math.min(3.5, options.maxScale ?? 2.0));
  const minGapMs = Math.max(100, options.minGapMs ?? 700);
  const springPreset = options.springPreset ?? 'smooth';

  const sorted = [...project.zooms].sort((a, b) => a.startMs - b.startMs);
  const merged: ZoomSegment[] = [];

  for (const z of sorted) {
    const clampedScale = Math.min(maxScale, Math.max(1.05, z.scale));
    const prev = merged[merged.length - 1];
    const canMerge =
      prev &&
      z.startMs - prev.endMs <= minGapMs &&
      prev.aiGenerated !== false &&
      z.aiGenerated !== false;

    if (canMerge) {
      prev.endMs = Math.max(prev.endMs, z.endMs);
      prev.normX = (prev.normX + z.normX) / 2;
      prev.normY = (prev.normY + z.normY) / 2;
      prev.scale = Math.min(maxScale, Math.max(prev.scale, clampedScale));
      prev.springPreset = springPreset;
      prev.aiGenerated = true;
    } else {
      merged.push({
        ...z,
        id: `zoom_${merged.length + 1}`,
        scale: z.aiGenerated === false ? z.scale : clampedScale,
        springPreset: z.aiGenerated === false ? z.springPreset : springPreset,
        aiGenerated: z.aiGenerated ?? true,
      });
    }
  }

  return {
    ...project,
    zooms: merged,
  };
}

/**
 * Generates clean step captions from semantic interaction events.
 * Preserves manually edited human captions (aiGenerated === false).
 */
export function autoGenerateCaptions(
  project: EditProject,
  events: InteractionEvent[]
): EditProject {
  const meaningful = events
    .filter(
      (e) =>
        (e.type === 'click' || e.type === 'input' || e.type === 'select' || e.type === 'marker') &&
        e.label &&
        e.label.trim().length > 0
    )
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const manualCaptions = project.captions.filter((c) => c.aiGenerated === false);
  const generated: CaptionItem[] = [];
  let step = 0;

  for (const ev of meaningful) {
    const startMs = Math.max(0, Math.round(ev.timestampMs));
    const prev = generated[generated.length - 1];
    if (prev && startMs - prev.startMs < 700) {
      continue;
    }
    step += 1;
    const prefix =
      ev.type === 'click'
        ? '点击'
        : ev.type === 'input'
          ? '输入'
          : ev.type === 'select'
            ? '选择'
            : '标记';
    const text = `步骤 ${step}：${prefix}「${ev.label!.trim().slice(0, 32)}」`;
    const endMs = Math.min(project.sourceDurationMs, startMs + 2200);
    if (prev && prev.endMs > startMs) {
      prev.endMs = Math.max(prev.startMs + 400, startMs - 50);
    }
    generated.push({
      id: `cap_ai_${step}`,
      startMs,
      endMs: Math.max(startMs + 400, endMs),
      text,
      position: 'bottom',
      aiGenerated: true,
    });
  }

  const combined = [...manualCaptions, ...generated].sort((a, b) => a.startMs - b.startMs);
  return {
    ...project,
    captions: combined.length > 0 ? combined : project.captions,
  };
}

/**
 * Adds a privacy blur/mosaic mask over sensitive areas (passwords, internal IPs, tokens).
 */
export function addPrivacyBlur(
  project: EditProject,
  normRect: NormRect,
  options: PrivacyBlurOptions = {}
): EditProject {
  const startMs = Math.max(0, Math.round(options.startMs ?? 0));
  const endMs = Math.min(
    project.sourceDurationMs,
    Math.round(options.endMs ?? project.sourceDurationMs)
  );
  const item: AnnotationItem = {
    id: `blur_${Date.now().toString(36)}_${project.annotations.length + 1}`,
    type: 'blur',
    startMs,
    endMs: Math.max(startMs + 300, endMs),
    normRect,
    blurPx: options.blurPx ?? 16,
    label: options.label ?? '敏感信息打码',
  };

  return {
    ...project,
    annotations: [...project.annotations, item],
  };
}

export function applyProjectPatch(project: EditProject, patch: ProjectPatch): EditProject {
  return {
    ...project,
    clips: patch.clips ?? project.clips,
    zooms: patch.zooms ?? project.zooms,
    captions: patch.captions ?? project.captions,
    annotations: patch.annotations ?? project.annotations,
    style: patch.style ? { ...project.style, ...patch.style } : project.style,
  };
}

/**
 * Natural language instruction parser for the Jimeng-style AI Copilot prompt bar.
 */
export function parseNaturalLanguageCommand(
  rawInput: string,
  project: EditProject,
  events: InteractionEvent[]
): { project: EditProject; summary: string } | null {
  const text = rawInput.trim();
  if (!text) return null;

  let next = project;
  const summaries: string[] = [];

  // 1. Trim first N seconds: "把前5秒剪掉" / "trim first 5s"
  const cutFirstMatch = text.match(/(?:前|开头)\s*(\d+(?:\.\d+)?)\s*(?:秒|s).*?(?:剪|删|切|去)/i);
  if (cutFirstMatch) {
    const cutMs = Math.round(parseFloat(cutFirstMatch[1]) * 1000);
    next = applyIdleSpanDecision(
      next,
      { id: 'nl_head', sourceStartMs: 0, sourceEndMs: cutMs, durationMs: cutMs },
      'cut'
    );
    summaries.push(`剪掉前 ${cutFirstMatch[1]}s`);
  }

  // 2. Speed up: "2倍速" / "加速到 1.5 倍"
  const speedMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:倍|x)/i);
  if (speedMatch && /加速|倍速|speed/i.test(text)) {
    const spd = Math.max(0.5, Math.min(4, parseFloat(speedMatch[1])));
    next = {
      ...next,
      clips: next.clips.map((c) => ({ ...c, speed: spd })),
    };
    summaries.push(`整体调速为 ${spd}x`);
  }

  // 3. Auto trim idle: "删空镜" / "去等待"
  if (/空镜|等待|卡顿|停顿|idle/i.test(text)) {
    next = autoTrimIdle(next, events, { mode: /加速/.test(text) ? 'speedup' : 'cut' });
    summaries.push(/加速/.test(text) ? '空镜 3x 加速' : '删除空镜等待');
  }

  // 4. Polish zooms: "平滑" / "合并缩放" / "镜头"
  if (/平滑|合并缩放|防抖|polish/i.test(text)) {
    next = autoPolishZooms(next);
    summaries.push('平滑合并缩放镜头');
  }

  // 5. Auto generate captions: "字幕"
  if (/字幕|caption/i.test(text)) {
    next = autoGenerateCaptions(next, events);
    summaries.push('自动生成步骤字幕');
  }

  // 6. Aspect ratio: "16:9" / "9:16" / "1:1" / "4:3" / "竖屏"
  const ratioMap: Array<[RegExp, AspectRatioPreset]> = [
    [/9\s*[:：]\s*16|竖屏/, '9:16'],
    [/16\s*[:：]\s*9|横屏/, '16:9'],
    [/1\s*[:：]\s*1|方形/, '1:1'],
    [/4\s*[:：]\s*3/, '4:3'],
  ];
  for (const [re, ar] of ratioMap) {
    if (re.test(text)) {
      next = { ...next, style: { ...next.style, aspectRatio: ar } };
      summaries.push(`切换画布比例 ${ar}`);
      break;
    }
  }

  // 7. Watermark: "水印 xxx"
  const wmMatch = text.match(/水印\s*[：:为]?\s*([^\s,，。]+)/);
  if (wmMatch) {
    next = { ...next, style: { ...next.style, watermarkText: wmMatch[1] } };
    summaries.push(`设置水印「${wmMatch[1]}」`);
  }

  // 8. 3D 电影镜头：开启 / 关闭 / 左斜拍 / 右斜拍 / 电影跟拍
  if (/3d|3D|电影镜头|透视|倾斜|运镜|景深/.test(text)) {
    const current = next.style.camera3d ?? createDefaultCamera3DStyle();
    const off = /关闭|关掉|取消|不要|去掉/.test(text);
    if (off) {
      next = {
        ...next,
        style: {
          ...next.style,
          camera3d: { ...current, enabled: false, preset: 'off' },
        },
      };
      summaries.push('关闭 3D 电影镜头');
    } else {
      const preset: Camera3DPreset = /左/.test(text)
        ? 'tilt-left'
        : /右/.test(text)
          ? 'tilt-right'
          : 'cinematic-follow';
      next = {
        ...next,
        style: {
          ...next.style,
          camera3d: applyCamera3DPreset(preset, current),
        },
      };
      summaries.push(
        `开启 3D 电影镜头（${preset === 'tilt-left' ? '左侧斜拍' : preset === 'tilt-right' ? '右侧斜拍' : '电影跟拍'}）`
      );
    }
  }

  if (summaries.length === 0) return null;
  return { project: next, summary: summaries.join(' + ') };
}

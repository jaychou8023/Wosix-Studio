import {
  AnnotationItem,
  AspectRatioPreset,
  Camera3DPreset,
  CaptionItem,
  CanvasStyle,
  EditProject,
  TimelineMapper,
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
  /** Protect caption, voiceover audio, and zoom intervals from being cut as idle (default true) */
  respectCaptionsAndAudio?: boolean;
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
 * Detects long idle spans (no interactions, and optionally no captions/voiceover/zooms)
 * within currently surviving clips for non-destructive "Preview First, Accept/Ignore" UX.
 */
export function detectIdleSpans(
  project: EditProject,
  events: InteractionEvent[],
  options: Pick<AutoTrimIdleOptions, 'minIdleMs' | 'keepPaddingMs' | 'respectCaptionsAndAudio'> = {}
): DetectedIdleSpan[] {
  const minIdleMs = Math.max(800, options.minIdleMs ?? 3000);
  const keepPaddingMs = Math.max(150, options.keepPaddingMs ?? 650);
  const respectProtected = options.respectCaptionsAndAudio ?? true;

  const rawBusy: Array<[number, number]> = [];

  for (const e of events) {
    if (e.type === 'move') continue;
    const t = e.timestampMs;
    if (t < 0 || t > project.sourceDurationMs) continue;
    rawBusy.push([
      Math.max(0, t - keepPaddingMs),
      Math.min(project.sourceDurationMs, t + keepPaddingMs),
    ]);
  }

  if (respectProtected) {
    // Protect active captions (±250ms)
    for (const cap of project.captions ?? []) {
      if (cap.endMs > cap.startMs) {
        rawBusy.push([
          Math.max(0, cap.startMs - 250),
          Math.min(project.sourceDurationMs, cap.endMs + 250),
        ]);
      }
    }

    // Protect active zoom segments (±200ms)
    for (const z of project.zooms ?? []) {
      if (z.endMs > z.startMs) {
        rawBusy.push([
          Math.max(0, z.startMs - 200),
          Math.min(project.sourceDurationMs, z.endMs + 200),
        ]);
      }
    }

    // Protect voiceover audio clips mapped back from output timeline to source intervals (±250ms)
    const audioClips = project.audioClips ?? [];
    if (audioClips.length > 0 && project.clips.length > 0) {
      const mapper = new TimelineMapper(project.clips);
      const ranges = mapper.getClipRanges();
      for (const ac of audioClips) {
        const acStart = Math.max(0, ac.startMs);
        const acEnd = acStart + Math.max(0, ac.durationMs);
        if (acEnd <= acStart) continue;

        for (const r of ranges) {
          const ovStart = Math.max(acStart, r.outStart);
          const ovEnd = Math.min(acEnd, r.outEnd);
          if (ovEnd <= ovStart) continue;

          const playOvEnd = Math.min(ovEnd, r.playEnd);
          let srcStart = r.clip.sourceStartMs;
          let srcEnd = r.clip.sourceEndMs;
          if (playOvEnd > ovStart) {
            srcStart = r.clip.sourceStartMs + (ovStart - r.outStart) * r.clip.speed;
            srcEnd = r.clip.sourceStartMs + (playOvEnd - r.outStart) * r.clip.speed;
          } else {
            srcStart = Math.max(r.clip.sourceStartMs, r.clip.sourceEndMs - 250);
            srcEnd = r.clip.sourceEndMs;
          }
          if (ovEnd > r.playEnd) {
            srcEnd = r.clip.sourceEndMs;
          }
          rawBusy.push([
            Math.max(0, srcStart - 250),
            Math.min(project.sourceDurationMs, srcEnd + 250),
          ]);
        }
      }
    }
  }

  if (rawBusy.length === 0) {
    return [];
  }

  rawBusy.sort((a, b) => a[0] - b[0]);
  const busy: Array<[number, number]> = [];
  for (const [s, e] of rawBusy) {
    const prev = busy[busy.length - 1];
    if (prev && s <= prev[1]) {
      prev[1] = Math.max(prev[1], e);
    } else {
      busy.push([s, e]);
    }
  }

  // Only detect idle spans inside currently surviving clips
  const spans: DetectedIdleSpan[] = [];
  const survivingClips = [...project.clips]
    .filter((c) => c.sourceEndMs > c.sourceStartMs)
    .sort((a, b) => a.sourceStartMs - b.sourceStartMs);

  for (const clip of survivingClips) {
    let cursor = clip.sourceStartMs;
    for (const [bStart, bEnd] of busy) {
      if (bEnd <= cursor) continue;
      if (bStart >= clip.sourceEndMs) break;
      const gap = bStart - cursor;
      if (gap >= minIdleMs) {
        spans.push({
          id: `idle_${spans.length + 1}_${Math.round(cursor)}`,
          sourceStartMs: Math.round(cursor),
          sourceEndMs: Math.round(bStart),
          durationMs: Math.round(gap),
        });
      }
      cursor = Math.max(cursor, Math.min(clip.sourceEndMs, bEnd));
    }
    const trailing = clip.sourceEndMs - cursor;
    if (trailing >= minIdleMs) {
      spans.push({
        id: `idle_${spans.length + 1}_${Math.round(cursor)}`,
        sourceStartMs: Math.round(cursor),
        sourceEndMs: Math.round(clip.sourceEndMs),
        durationMs: Math.round(trailing),
      });
    }
  }

  return spans;
}

/**
 * Applies a single accepted idle span decision (cut out or speedup) to current project clips.
 * Preserves clip.holdEndMs on the rightmost surviving segment of a split clip.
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
    const hasRight = clip.sourceEndMs > span.sourceEndMs;
    if (clip.sourceStartMs < span.sourceStartMs) {
      nextClips.push({
        ...clip,
        id: `${clip.id}_L`,
        sourceEndMs: span.sourceStartMs,
        holdEndMs: undefined,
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
          holdEndMs: hasRight ? undefined : clip.holdEndMs,
        });
      }
    }
    if (hasRight) {
      nextClips.push({
        ...clip,
        id: `${clip.id}_R`,
        sourceStartMs: span.sourceEndMs,
        holdEndMs: clip.holdEndMs,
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
  const minIdleMs = Math.max(800, options.minIdleMs ?? 3000);
  const keepPaddingMs = Math.max(150, options.keepPaddingMs ?? 650);
  const mode = options.mode ?? 'cut';
  const idleSpeed = Math.max(1.5, Math.min(4.0, options.idleSpeed ?? 3.0));

  const spans = detectIdleSpans(project, events, {
    minIdleMs,
    keepPaddingMs,
    respectCaptionsAndAudio: options.respectCaptionsAndAudio,
  });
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
 * Generates clean, natural captions from semantic interaction events.
 * - If manual/recording-time captions already exist and `options.force` is not true, preserves them untouched.
 * - Filters out `marker` events, sensitive inputs, single-char noise, and intervals already covered by manual captions.
 * - Drops mechanical "步骤 N：" prefixes.
 */
export function autoGenerateCaptions(
  project: EditProject,
  events: InteractionEvent[],
  options: { force?: boolean } = {}
): EditProject {
  const manualCaptions = project.captions.filter((c) => c.aiGenerated !== true);
  if (manualCaptions.length > 0 && !options.force) {
    return {
      ...project,
      captions: manualCaptions,
    };
  }

  const meaningful = events
    .filter((e) => {
      if (e.sensitive) return false;
      if (e.type !== 'click' && e.type !== 'input' && e.type !== 'select') return false;
      const label = (e.label ?? '').trim();
      if (label.length < 2 || /^[\d\s\p{P}\p{S}]+$/u.test(label)) return false;
      return true;
    })
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const generated: CaptionItem[] = [];
  let step = 0;

  for (const ev of meaningful) {
    const startMs = Math.max(0, Math.round(ev.timestampMs));
    const coveredByManual = manualCaptions.some(
      (m) => startMs >= m.startMs - 800 && startMs <= m.endMs + 800
    );
    if (coveredByManual) continue;

    const prev = generated[generated.length - 1];
    if (prev && startMs - prev.startMs < 700) {
      continue;
    }
    step += 1;
    const prefix =
      ev.type === 'click' ? '点击' : ev.type === 'input' ? '输入' : '选择';
    const text = `${prefix}${ev.label!.trim().slice(0, 32)}`;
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

  // 8. 3D 电影镜头：开启 / 关闭 / 左斜拍 / 右斜拍 / 电影跟拍 / 随机机位 / 换角度 / 鼠标追焦 / 聚焦切3D
  if (/3d|3D|电影镜头|透视|倾斜|运镜|景深|跟拍|追焦/.test(text)) {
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
    } else if (/换.*?(?:角度|机位|一批)/.test(text)) {
      const nextSeed = ((current.motionSeed ?? 42) * 1664525 + 1013904223) >>> 0;
      const base = current.enabled ? current : applyCamera3DPreset('cinematic-follow', current);
      next = {
        ...next,
        style: {
          ...next.style,
          camera3d: {
            ...base,
            enabled: true,
            motionVariety: true,
            motionSeed: (nextSeed % 99991) + 1,
          },
        },
      };
      summaries.push('已更换 3D 多机位角度组合');
    } else {
      const preset: Camera3DPreset = /左/.test(text)
        ? 'tilt-left'
        : /右/.test(text)
          ? 'tilt-right'
          : 'cinematic-follow';
      const applied = applyCamera3DPreset(preset, current);
      if (/随机|多机位|多角度/.test(text)) {
        applied.motionVariety = true;
      }
      if (/全程/.test(text)) {
        applied.transitionMode = 'always-3d';
      } else if (/聚焦|缩放|自动切/.test(text)) {
        applied.transitionMode = 'zoom-triggered';
      }
      if (/鼠标|光标|追焦/.test(text)) {
        applied.focusMode = 'auto-cursor';
      }
      next = {
        ...next,
        style: {
          ...next.style,
          camera3d: applied,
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

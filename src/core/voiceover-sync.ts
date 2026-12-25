import {
  AudioClip,
  EditProject,
  splitClipAtOutputTime,
  TimelineMapper,
  TtsProvider,
  VideoClip,
} from '../shared/edit-project';

export interface VoiceoverQueueItem {
  sourceMs?: number;
  outputStartMs: number;
  text: string;
  captionId?: string;
}

export interface SynthesizedVoiceoverInput {
  id: string;
  sourceMs?: number;
  targetOutputMs: number;
  durationMs: number;
  text: string;
  voice: string;
  audioBlobKey: string;
  volume: number;
  peaks?: number[];
  linkedCaptionId?: string;
  aiGenerated?: boolean;
  provider?: TtsProvider;
  browserPreview?: boolean;
}

export interface VoiceoverAlignmentResult {
  clips: VideoClip[];
  audioClips: AudioClip[];
  totalHoldAddedMs: number;
}

const LEGACY_MARKER_RE = /^(?:步骤\s*\d+\s*[：:.、]\s*)?标记\s*[「"']/i;

/**
 * Cleans narration text so TTS sounds natural instead of reading mechanical step prefixes or brackets.
 */
export function sanitizeSpeechText(raw: string): string {
  let text = (raw ?? '').trim();
  if (!text) return '';

  // Strip legacy "步骤 1：" / "步骤 2:" prefix
  text = text.replace(/^步骤\s*\d+\s*[：:.、]\s*/i, '');
  // Strip legacy "标记「...」" wrapper
  text = text.replace(/^标记\s*[「"']?([^」"']+)[」"']?$/i, '$1');
  // Remove clunky corner brackets around UI labels like 点击「操作审计」 -> 点击操作审计
  text = text.replace(/(点击|输入|选择)\s*[「"']([^」"']+)[」"']/g, '$1$2');
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

/**
 * Builds a clean, deduplicated voiceover synthesis queue from either explicit items
 * or the project's visible captions:
 * - Drops captions outside kept video clips (trimmed away by autoTrimIdle)
 * - Drops legacy mechanical marker captions ("步骤 N：标记「...」")
 * - When manual captions exist, skips AI-generated mechanical captions by default
 * - Applies sanitizeSpeechText() to every item
 */
export function prepareVoiceoverQueue(
  project: EditProject,
  opts?: {
    items?: Array<{ startMs: number; text: string }>;
    includeAiCaptions?: boolean;
  }
): VoiceoverQueueItem[] {
  if (opts?.items && opts.items.length > 0) {
    const explicit: VoiceoverQueueItem[] = [];
    for (const it of opts.items) {
      const text = sanitizeSpeechText(it.text);
      if (!text) continue;
      explicit.push({
        outputStartMs: Math.max(0, Math.round(it.startMs)),
        text,
      });
    }
    return explicit.sort((a, b) => a.outputStartMs - b.outputStartMs);
  }

  const mapper = new TimelineMapper(project.clips);
  const visible = project.captions
    .map((cap) => {
      const ranges = mapper.sourceIntervalToOutputRanges(cap.startMs, cap.endMs);
      if (ranges.length === 0) return null;
      return { cap, outputStartMs: ranges[0].outStart };
    })
    .filter((entry): entry is { cap: (typeof project.captions)[number]; outputStartMs: number } =>
      entry !== null
    );

  const hasManualVisible = visible.some((entry) => entry.cap.aiGenerated !== true);
  const queue: VoiceoverQueueItem[] = [];

  for (const { cap, outputStartMs } of visible) {
    if (hasManualVisible && !opts?.includeAiCaptions && cap.aiGenerated === true) {
      continue;
    }
    if (LEGACY_MARKER_RE.test(cap.text.trim())) {
      continue;
    }
    const text = sanitizeSpeechText(cap.text);
    if (!text) continue;
    queue.push({
      sourceMs: cap.startMs,
      outputStartMs: Math.max(0, Math.round(outputStartMs)),
      text,
      captionId: cap.id,
    });
  }

  return queue.sort((a, b) => a.outputStartMs - b.outputStartMs);
}

/**
 * Aligns VideoClips (via `holdEndMs` freeze-frame extension) and AudioClips so that:
 * - Each narration clip starts when its corresponding scene is on screen
 * - When narration runs longer than available video before the next scene (or end),
 *   the current scene smoothly freezes (`holdEndMs`) until narration finishes
 * - Zero audio clips overflow past the video end or get silently truncated on export
 */
export function alignClipsAndAudioForVoiceover(
  project: EditProject,
  synthesizedItems: SynthesizedVoiceoverInput[],
  autoFitVideo = true
): VoiceoverAlignmentResult {
  const GAP_MS = 180;
  const TAIL_PAD_MS = 200;

  if (synthesizedItems.length === 0) {
    return {
      clips: project.clips,
      audioClips: [],
      totalHoldAddedMs: 0,
    };
  }

  const sorted = [...synthesizedItems].sort((a, b) => {
    const ka = a.sourceMs ?? a.targetOutputMs;
    const kb = b.sourceMs ?? b.targetOutputMs;
    return ka - kb;
  });

  if (!autoFitVideo) {
    const mapper = new TimelineMapper(project.clips);
    const audioClips: AudioClip[] = [];
    let prevEndMs = 0;

    for (const item of sorted) {
      const anchorOut =
        typeof item.sourceMs === 'number'
          ? mapper.sourceToOutput(item.sourceMs) ?? item.targetOutputMs
          : item.targetOutputMs;
      const startMs = Math.max(prevEndMs > 0 ? prevEndMs + GAP_MS : 0, Math.round(anchorOut));
      const durationMs = Math.max(100, Math.round(item.durationMs));
      prevEndMs = startMs + durationMs;
      audioClips.push({
        id: item.id,
        startMs,
        durationMs,
        text: item.text,
        voice: item.voice,
        audioBlobKey: item.audioBlobKey,
        volume: item.volume,
        peaks: item.peaks,
        linkedCaptionId: item.linkedCaptionId,
        aiGenerated: item.aiGenerated,
        provider: item.provider,
        browserPreview: item.browserPreview,
      });
    }

    return {
      clips: project.clips,
      audioClips,
      totalHoldAddedMs: 0,
    };
  }

  // Start from clean clip holds so repeated voiceover runs don't compound prior holds
  let clips: VideoClip[] = project.clips.map((c) => ({
    ...c,
    holdEndMs: undefined,
  }));

  const audioClips: AudioClip[] = [];
  let prevAudioEndMs = 0;
  let totalHoldAddedMs = 0;

  const resolveAnchorOut = (mapper: TimelineMapper, item: SynthesizedVoiceoverInput): number => {
    if (typeof item.sourceMs === 'number') {
      const mapped = mapper.sourceToOutput(item.sourceMs);
      if (mapped !== null) return mapped;
    }
    return Math.max(0, item.targetOutputMs + totalHoldAddedMs);
  };

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const mapper = new TimelineMapper(clips);
    const anchorOut = resolveAnchorOut(mapper, item);

    const startMs = Math.max(
      prevAudioEndMs > 0 ? prevAudioEndMs + GAP_MS : 0,
      Math.round(anchorOut)
    );
    const durationMs = Math.max(100, Math.round(item.durationMs));
    const endMs = startMs + durationMs;

    audioClips.push({
      id: item.id,
      startMs,
      durationMs,
      text: item.text,
      voice: item.voice,
      audioBlobKey: item.audioBlobKey,
      volume: item.volume,
      peaks: item.peaks,
      linkedCaptionId: item.linkedCaptionId,
      aiGenerated: item.aiGenerated,
      provider: item.provider,
      browserPreview: item.browserPreview,
    });

    if (clips.length > 0) {
      if (i < sorted.length - 1) {
        const nextItem = sorted[i + 1];
        const nextAnchorOut = resolveAnchorOut(mapper, nextItem);
        const neededNextStartMs = endMs + GAP_MS;

        if (neededNextStartMs > nextAnchorOut) {
          const extraHoldMs = Math.ceil(neededNextStartMs - nextAnchorOut);
          const beforeLen = clips.length;

          // Split right before the next scene begins so the current scene freezes cleanly
          if (nextAnchorOut > 150) {
            const splitAttempt = splitClipAtOutputTime(clips, nextAnchorOut, 150);
            if (splitAttempt.length > beforeLen) {
              clips = splitAttempt;
            }
          }

          const updatedMapper = new TimelineMapper(clips);
          const targetOutForHold = Math.max(0, nextAnchorOut - 1);
          const holdPoint = updatedMapper.outputToSource(targetOutForHold);
          const holdClipIdx = holdPoint ? holdPoint.clipIndex : clips.length - 1;
          clips[holdClipIdx] = {
            ...clips[holdClipIdx],
            holdEndMs: (clips[holdClipIdx].holdEndMs ?? 0) + extraHoldMs,
          };
          totalHoldAddedMs += extraHoldMs;
        }
      } else {
        const totalOutMs = mapper.getTotalOutputDurationMs();
        if (endMs + TAIL_PAD_MS > totalOutMs) {
          const extraHoldMs = Math.ceil(endMs + TAIL_PAD_MS - totalOutMs);
          const lastIdx = clips.length - 1;
          clips[lastIdx] = {
            ...clips[lastIdx],
            holdEndMs: (clips[lastIdx].holdEndMs ?? 0) + extraHoldMs,
          };
          totalHoldAddedMs += extraHoldMs;
        }
      }
    }

    prevAudioEndMs = endMs;
  }

  return {
    clips,
    audioClips,
    totalHoldAddedMs,
  };
}

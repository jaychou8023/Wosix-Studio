import { describe, expect, it } from 'vitest';
import {
  alignClipsAndAudioForVoiceover,
  prepareVoiceoverQueue,
  sanitizeSpeechText,
  SynthesizedVoiceoverInput,
} from '../src/core/voiceover-sync';
import {
  createInitialEditProject,
  splitClipAtOutputTime,
  TimelineMapper,
} from '../src/shared/edit-project';

describe('Voiceover Sync & Timeline Hold-Frame Pacing (v2.2.1)', () => {
  it('sanitizes mechanical step prefixes, marker wrappers, and corner brackets', () => {
    expect(sanitizeSpeechText('步骤 1：点击「操作审计」')).toBe('点击操作审计');
    expect(sanitizeSpeechText('步骤 2: 标记「第1页」')).toBe('第1页');
    expect(sanitizeSpeechText('  输入「SQL 查询」  ')).toBe('输入SQL 查询');
    expect(sanitizeSpeechText('欢迎使用 Wosix Studio')).toBe('欢迎使用 Wosix Studio');
  });

  it('prepareVoiceoverQueue filters trimmed captions, markers, and skips AI captions when manual captions exist', () => {
    const project = createInitialEditProject({
      sessionId: 'sess_vo_1',
      durationMs: 20_000,
      events: [],
    });
    // Keep only [0, 10000]
    project.clips = [{ id: 'c0', sourceStartMs: 0, sourceEndMs: 10_000, speed: 1 }];
    project.captions = [
      { id: 'm1', startMs: 1000, endMs: 4000, text: '打开审计大屏查看核心指标', position: 'bottom', aiGenerated: false },
      { id: 'ai1', startMs: 1500, endMs: 3000, text: '步骤 1：点击「审计」', position: 'bottom', aiGenerated: true },
      { id: 'mk1', startMs: 5000, endMs: 6500, text: '步骤 2：标记「第2步」', position: 'bottom', aiGenerated: false },
      { id: 'out1', startMs: 15_000, endMs: 18_000, text: '已被裁掉的尾部字幕', position: 'bottom', aiGenerated: false },
    ];

    const queue = prepareVoiceoverQueue(project);
    expect(queue).toHaveLength(1);
    expect(queue[0].captionId).toBe('m1');
    expect(queue[0].text).toBe('打开审计大屏查看核心指标');
  });

  it('alignClipsAndAudioForVoiceover extends video via holdEndMs so 48s voiceover fits 24s video with zero truncation', () => {
    const project = createInitialEditProject({
      sessionId: 'sess_vo_2',
      durationMs: 24_000,
      events: [],
    });

    const items: SynthesizedVoiceoverInput[] = [
      { id: 'a1', sourceMs: 0, targetOutputMs: 0, durationMs: 12_000, text: '第一段讲解', voice: 'v1', audioBlobKey: 'k1', volume: 1 },
      { id: 'a2', sourceMs: 6_000, targetOutputMs: 6_000, durationMs: 12_000, text: '第二段讲解', voice: 'v1', audioBlobKey: 'k2', volume: 1 },
      { id: 'a3', sourceMs: 12_000, targetOutputMs: 12_000, durationMs: 12_000, text: '第三段讲解', voice: 'v1', audioBlobKey: 'k3', volume: 1 },
      { id: 'a4', sourceMs: 18_000, targetOutputMs: 18_000, durationMs: 12_000, text: '第四段讲解', voice: 'v1', audioBlobKey: 'k4', volume: 1 },
    ];

    const aligned = alignClipsAndAudioForVoiceover(project, items, true);
    const mapper = new TimelineMapper(aligned.clips);
    const totalVideoOutMs = mapper.getTotalOutputDurationMs();
    const lastAudio = aligned.audioClips[aligned.audioClips.length - 1];
    const lastAudioEndMs = lastAudio.startMs + lastAudio.durationMs;

    expect(aligned.totalHoldAddedMs).toBeGreaterThan(20_000);
    expect(totalVideoOutMs).toBeGreaterThanOrEqual(lastAudioEndMs);

    // Every audio clip starts at or after its corresponding scene's output timestamp
    for (let i = 0; i < items.length; i++) {
      const sceneOut = mapper.sourceToOutput(items[i].sourceMs!)!;
      expect(Math.abs(aligned.audioClips[i].startMs - sceneOut)).toBeLessThanOrEqual(5);
    }
  });

  it('TimelineMapper maps holdEndMs ranges with isHolding=true and keeps split seams accurate', () => {
    const clips = [
      { id: 'c1', sourceStartMs: 0, sourceEndMs: 3000, speed: 1, holdEndMs: 2000 }, // out [0, 5000], hold [3000, 5000]
      { id: 'c2', sourceStartMs: 3000, sourceEndMs: 6000, speed: 1 }, // out [5000, 8000]
    ];
    const mapper = new TimelineMapper(clips);

    expect(mapper.getTotalOutputDurationMs()).toBe(8000);

    // During playback of clip 1
    const mid1 = mapper.outputToSource(1500);
    expect(mid1?.sourceMs).toBeCloseTo(1500, 1);
    expect(mid1?.isHolding).toBe(false);

    // During hold freeze of clip 1
    const hold1 = mapper.outputToSource(4000);
    expect(hold1?.sourceMs).toBe(3000);
    expect(hold1?.isHolding).toBe(true);
    expect(hold1?.clipIndex).toBe(0);

    // Source 3000ms is the start of clip 2, so sourceToOutput should map to clip 2 start (5000ms)
    expect(mapper.sourceToOutput(3000)).toBeCloseTo(5000, 1);

    // Splitting inside the hold region does not split; splitting inside playable region preserves holdEndMs on right half
    expect(splitClipAtOutputTime(clips, 4000)).toHaveLength(2);
    const split = splitClipAtOutputTime(clips, 1500);
    expect(split).toHaveLength(3);
    expect(split[0].holdEndMs).toBeUndefined();
    expect(split[1].holdEndMs).toBe(2000);
  });
});

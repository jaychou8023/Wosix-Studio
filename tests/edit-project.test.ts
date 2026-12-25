import { describe, it, expect } from 'vitest';
import {
  createInitialEditProject,
  HistoryStack,
  splitClipAtOutputTime,
  TimelineMapper,
} from '../src/shared/edit-project';
import {
  addPrivacyBlur,
  applyIdleSpanDecision,
  autoGenerateCaptions,
  autoPolishZooms,
  autoTrimIdle,
  detectIdleSpans,
  parseNaturalLanguageCommand,
} from '../src/core/ai-editor-ops';
import { evaluateCameraAtSourceTime } from '../src/core/project-renderer';
import { InteractionEvent } from '../src/shared/types';

describe('Studio 2.0 EditProject (EDL), TimelineMapper & AI Ops', () => {
  it('maps outputTimeMs <-> sourceTimeMs accurately across deleted segments and 2x speed clips', () => {
    const clips = [
      { id: 'c1', sourceStartMs: 0, sourceEndMs: 2000, speed: 1.0 },      // out: [0, 2000]
      { id: 'c2', sourceStartMs: 5000, sourceEndMs: 9000, speed: 2.0 },   // out: [2000, 4000] (4s @ 2x = 2s)
    ];
    const mapper = new TimelineMapper(clips);

    expect(mapper.getTotalOutputDurationMs()).toBe(4000);

    // Output 1000ms -> source 1000ms
    expect(mapper.outputToSource(1000)?.sourceMs).toBeCloseTo(1000, 1);

    // Output 3000ms -> 1000ms into clip 2 at 2x speed -> source 5000 + 2000 = 7000ms
    expect(mapper.outputToSource(3000)?.sourceMs).toBeCloseTo(7000, 1);

    // Source 3500ms was cut out -> null
    expect(mapper.sourceToOutput(3500)).toBeNull();

    // Source 7000ms -> output 3000ms
    expect(mapper.sourceToOutput(7000)).toBeCloseTo(3000, 1);
  });

  it('splits a clip cleanly at output playhead time', () => {
    const clips = [{ id: 'c0', sourceStartMs: 0, sourceEndMs: 4000, speed: 2.0 }]; // total out 2000ms
    const split = splitClipAtOutputTime(clips, 1000);
    expect(split.length).toBe(2);
    expect(split[0].sourceStartMs).toBe(0);
    expect(split[0].sourceEndMs).toBe(2000);
    expect(split[1].sourceStartMs).toBe(2000);
    expect(split[1].sourceEndMs).toBe(4000);
  });

  it('maintains Undo/Redo stack consistency via HistoryStack', () => {
    const history = new HistoryStack({ step: 0 });
    expect(history.canUndo).toBe(false);
    history.push({ step: 1 });
    history.push({ step: 2 });
    expect(history.current.step).toBe(2);
    expect(history.canUndo).toBe(true);

    expect(history.undo().step).toBe(1);
    expect(history.undo().step).toBe(0);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);

    expect(history.redo().step).toBe(1);
    history.push({ step: 99 });
    expect(history.canRedo).toBe(false);
    expect(history.current.step).toBe(99);
  });

  it('autoTrimIdle cuts or speeds up long idle spans without interactions', () => {
    const events: InteractionEvent[] = [
      { id: 'e1', type: 'click', timestampMs: 500, normX: 0.3, normY: 0.3, label: '搜索' },
      // Long 5.5s idle gap from 500ms to 6000ms
      { id: 'e2', type: 'input', timestampMs: 6000, normX: 0.5, normY: 0.4, label: 'SQL' },
    ];
    const base = createInitialEditProject({
      sessionId: 's1',
      durationMs: 7000,
      events,
      isRawCapture: true,
    });

    const cutProj = autoTrimIdle(base, events, {
      minIdleMs: 2000,
      keepPaddingMs: 500,
      mode: 'cut',
      respectCaptionsAndAudio: false,
    });
    const cutMapper = new TimelineMapper(cutProj.clips);
    expect(cutMapper.getTotalOutputDurationMs()).toBeLessThan(3500);

    const speedProj = autoTrimIdle(base, events, {
      minIdleMs: 2000,
      keepPaddingMs: 500,
      mode: 'speedup',
      idleSpeed: 3.0,
      respectCaptionsAndAudio: false,
    });
    expect(speedProj.clips.some((c) => c.speed === 3.0)).toBe(true);
  });

  it('autoPolishZooms merges nearby jittery zoom segments and clamps scale', () => {
    const base = createInitialEditProject({
      sessionId: 's2',
      durationMs: 6000,
      events: [],
      isRawCapture: true,
    });
    base.zooms = [
      { id: 'z1', startMs: 500, endMs: 1200, normX: 0.4, normY: 0.4, scale: 2.6, springPreset: 'snappy' },
      { id: 'z2', startMs: 1500, endMs: 2300, normX: 0.45, normY: 0.45, scale: 1.9, springPreset: 'snappy' },
      { id: 'z3', startMs: 4200, endMs: 5000, normX: 0.8, normY: 0.8, scale: 1.6, springPreset: 'slow' },
    ];

    const polished = autoPolishZooms(base, { maxScale: 2.0, minGapMs: 600, springPreset: 'smooth' });
    expect(polished.zooms.length).toBe(2);
    expect(polished.zooms[0].endMs).toBe(2300);
    expect(polished.zooms[0].scale).toBeLessThanOrEqual(2.0);
    expect(polished.zooms[0].springPreset).toBe('smooth');
  });

  it('autoGenerateCaptions and addPrivacyBlur produce valid structured items', () => {
    const events: InteractionEvent[] = [
      { id: 'e1', type: 'click', timestampMs: 300, normX: 0.2, normY: 0.2, label: '新建工单' },
      { id: 'e2', type: 'input', timestampMs: 1800, normX: 0.5, normY: 0.5, label: '工单标题' },
    ];
    let proj = createInitialEditProject({
      sessionId: 's3',
      durationMs: 5000,
      events,
      isRawCapture: true,
    });

    proj = autoGenerateCaptions(proj, events);
    expect(proj.captions.length).toBe(2);
    expect(proj.captions[0].text).toContain('新建工单');
    expect(proj.captions[1].text).toContain('工单标题');

    proj = addPrivacyBlur(proj, { x: 0.1, y: 0.1, width: 0.2, height: 0.05 }, { startMs: 0, endMs: 5000 });
    expect(proj.annotations.length).toBe(1);
    expect(proj.annotations[0].type).toBe('blur');
  });

  it('evaluates camera deterministically with smooth ramp-in and ramp-out around ZoomSegments', () => {
    const zooms = [
      { id: 'z1', startMs: 1000, endMs: 2000, normX: 0.5, normY: 0.5, scale: 2.0, springPreset: 'smooth' as const },
    ];
    expect(evaluateCameraAtSourceTime(zooms, 200).scale).toBe(1.0);
    const midEnter = evaluateCameraAtSourceTime(zooms, 830);
    expect(midEnter.scale).toBeGreaterThan(1.1);
    expect(midEnter.scale).toBeLessThan(1.9);
    expect(evaluateCameraAtSourceTime(zooms, 1500).scale).toBeCloseTo(2.0, 2);
    expect(evaluateCameraAtSourceTime(zooms, 2600).scale).toBe(1.0);
  });

  it('detectIdleSpans & applyIdleSpanDecision support preview-first accept workflow', () => {
    const events: InteractionEvent[] = [
      { id: 'e1', type: 'click', timestampMs: 400, normX: 0.2, normY: 0.2, label: '开始' },
      { id: 'e2', type: 'click', timestampMs: 5200, normX: 0.6, normY: 0.5, label: '完成' },
    ];
    const proj = createInitialEditProject({
      sessionId: 's4',
      durationMs: 6000,
      events,
      isRawCapture: true,
    });
    const spans = detectIdleSpans(proj, events, {
      minIdleMs: 1800,
      keepPaddingMs: 400,
      respectCaptionsAndAudio: false,
    });
    expect(spans.length).toBe(1);
    expect(spans[0].durationMs).toBeGreaterThan(3500);

    const cut = applyIdleSpanDecision(proj, spans[0], 'cut');
    expect(new TimelineMapper(cut.clips).getTotalOutputDurationMs()).toBeLessThan(2500);
  });

  it('autoPolishZooms preserves manually edited zoom segments (aiGenerated: false)', () => {
    const proj = createInitialEditProject({
      sessionId: 's5',
      durationMs: 5000,
      events: [],
      isRawCapture: true,
    });
    proj.zooms = [
      {
        id: 'manual_1',
        startMs: 500,
        endMs: 1200,
        normX: 0.3,
        normY: 0.3,
        scale: 2.8,
        springPreset: 'snappy',
        aiGenerated: false,
      },
      {
        id: 'ai_1',
        startMs: 1400,
        endMs: 2100,
        normX: 0.35,
        normY: 0.35,
        scale: 2.5,
        springPreset: 'snappy',
        aiGenerated: true,
      },
    ];
    const polished = autoPolishZooms(proj, { maxScale: 2.0, minGapMs: 600, springPreset: 'smooth' });
    expect(polished.zooms.length).toBe(2);
    expect(polished.zooms[0].scale).toBe(2.8);
    expect(polished.zooms[0].springPreset).toBe('snappy');
    expect(polished.zooms[1].scale).toBe(2.0);
    expect(polished.zooms[1].springPreset).toBe('smooth');
  });

  it('parseNaturalLanguageCommand parses composite Chinese editing prompts', () => {
    const proj = createInitialEditProject({
      sessionId: 's6',
      durationMs: 10000,
      events: [],
      isRawCapture: true,
    });
    const res = parseNaturalLanguageCommand('把前3秒剪掉并2倍速加速，切9:16，水印 EgoDemo', proj, []);
    expect(res).not.toBeNull();
    expect(res!.project.style.aspectRatio).toBe('9:16');
    expect(res!.project.style.watermarkText).toBe('EgoDemo');
    expect(res!.project.clips[0].speed).toBe(2);
    expect(res!.project.clips[0].sourceStartMs).toBe(3000);
  });

  it('automatically creates privacy blur annotations for sensitive input events (P0-2)', () => {
    const events: InteractionEvent[] = [
      {
        id: 'sec_1',
        type: 'input',
        timestampMs: 1200,
        normX: 0.4,
        normY: 0.3,
        normRect: { x: 0.3, y: 0.25, width: 0.2, height: 0.06 },
        label: '[敏感输入]',
        sensitive: true,
      },
    ];
    const proj = createInitialEditProject({
      sessionId: 's_privacy',
      durationMs: 6000,
      events,
      isRawCapture: true,
    });
    expect(proj.annotations.length).toBe(1);
    expect(proj.annotations[0].type).toBe('blur');
    expect(proj.annotations[0].blurPx).toBeGreaterThanOrEqual(16);
    expect(proj.annotations[0].normRect).toEqual({ x: 0.3, y: 0.25, width: 0.2, height: 0.06 });
  });

  it('picks resolution-appropriate H.264 codec levels for 1080p, 2K, and 4K (P1-7)', async () => {
    const { pickH264CodecProfiles } = await import('../src/core/video-exporter');
    expect(pickH264CodecProfiles(1920, 1080)[0]).toBe('avc1.640028');
    expect(pickH264CodecProfiles(2560, 1440)[0]).toBe('avc1.640032');
    expect(pickH264CodecProfiles(3840, 2160)[0]).toBe('avc1.640033');
  });

  it('autoGenerateCaptions excludes markers, removes mechanical step prefixes, and preserves manual captions (v2.2.1)', () => {
    const events: InteractionEvent[] = [
      { id: 'e1', type: 'marker', timestampMs: 200, normX: 0.5, normY: 0.5, label: '第1步' },
      { id: 'e2', type: 'click', timestampMs: 1000, normX: 0.2, normY: 0.2, label: '新建工单' },
      { id: 'e3', type: 'click', timestampMs: 4000, normX: 0.6, normY: 0.4, label: '导出报告' },
    ];
    const proj = createInitialEditProject({
      sessionId: 's_cap_clean',
      durationMs: 6000,
      events,
      isRawCapture: true,
    });
    expect(proj.captions.some((c) => c.text.includes('标记'))).toBe(false);
    expect(proj.captions.some((c) => /^步骤\s*\d+/.test(c.text))).toBe(false);

    const withManual = {
      ...proj,
      captions: [
        {
          id: 'manual_1',
          startMs: 800,
          endMs: 2600,
          text: '人工编写的高质量字幕',
          position: 'bottom' as const,
          aiGenerated: false,
        },
      ],
    };

    const preserved = autoGenerateCaptions(withManual, events);
    expect(preserved.captions).toHaveLength(1);
    expect(preserved.captions[0].id).toBe('manual_1');

    const forced = autoGenerateCaptions(withManual, events, { force: true });
    expect(forced.captions.some((c) => c.id === 'manual_1')).toBe(true);
    expect(forced.captions.some((c) => c.text.includes('导出报告'))).toBe(true);
    expect(forced.captions.some((c) => c.text.includes('新建工单'))).toBe(false);
  });

  it('detectIdleSpans protects caption, voiceover audio, and zoom intervals and preserves holdEndMs (v2.2.2)', () => {
    const events: InteractionEvent[] = [
      { id: 'e1', type: 'click', timestampMs: 500, normX: 0.2, normY: 0.2, label: '开始' },
      { id: 'e2', type: 'click', timestampMs: 14500, normX: 0.7, normY: 0.5, label: '结束' },
    ];
    const base = createInitialEditProject({
      sessionId: 's_idle_protect',
      durationMs: 16000,
      events,
      isRawCapture: true,
    });
    const proj = {
      ...base,
      clips: [{ id: 'c0', sourceStartMs: 0, sourceEndMs: 16000, speed: 1, holdEndMs: 800 }],
      captions: [
        {
          id: 'cap_narrate',
          startMs: 1500,
          endMs: 6500,
          text: '正在讲解系统架构与关键指标',
          position: 'bottom' as const,
          aiGenerated: false,
        },
      ],
      audioClips: [
        {
          id: 'aud_1',
          startMs: 7000,
          durationMs: 4000,
          text: '配音解说段落',
          voice: 'zh-CN',
          audioBlobKey: 'blob_1',
          volume: 1,
        },
      ],
    };

    // With protection enabled, [1500..6500] (caption) and [7000..11000] (audio) must not be cut
    const protectedSpans = detectIdleSpans(proj, events, {
      minIdleMs: 2500,
      keepPaddingMs: 500,
      respectCaptionsAndAudio: true,
    });
    for (const s of protectedSpans) {
      expect(s.sourceEndMs <= 1500 || s.sourceStartMs >= 6500).toBe(true);
      expect(s.sourceEndMs <= 7000 || s.sourceStartMs >= 11000).toBe(true);
    }

    // With protection disabled, the whole middle gap is detected and cutting preserves holdEndMs on right half
    const unprotected = detectIdleSpans(proj, events, {
      minIdleMs: 3000,
      keepPaddingMs: 650,
      respectCaptionsAndAudio: false,
    });
    expect(unprotected.length).toBe(1);
    const cut = applyIdleSpanDecision(proj, unprotected[0], 'cut');
    expect(cut.clips.length).toBe(2);
    expect(cut.clips[0].holdEndMs).toBeUndefined();
    expect(cut.clips[1].holdEndMs).toBe(800);
  });
});

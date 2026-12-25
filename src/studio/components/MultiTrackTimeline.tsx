import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  EyeOff,
  Film,
  Focus,
  Magnet,
  Scissors,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { DetectedIdleSpan } from '../../core/ai-editor-ops';
import { EditProject, getProjectTiming, TimelineMapper } from '../../shared/edit-project';
import { InteractionEvent } from '../../shared/types';

export type StudioSelection =
  | { kind: 'clip'; id: string }
  | { kind: 'zoom'; id: string }
  | { kind: 'caption'; id: string }
  | { kind: 'annotation'; id: string }
  | null;

type DraggableTrackKind = 'zoom' | 'caption' | 'annotation';
type BlockDragMode = 'move' | 'resize-left' | 'resize-right';

interface BlockDragState {
  kind: DraggableTrackKind;
  id: string;
  mode: BlockDragMode;
  previewOutStart: number;
  previewOutEnd: number;
}

interface MultiTrackTimelineProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  sessionId: string;
  events: InteractionEvent[];
  project: EditProject;
  outputTimeMs: number;
  selection: StudioSelection;
  pendingIdleSpans: DetectedIdleSpan[];
  onSelect: (sel: StudioSelection) => void;
  onSeekOutput: (outputMs: number) => void;
  onScrubStart?: () => void;
  onUpdateBlockTiming: (
    kind: DraggableTrackKind,
    id: string,
    sourceStartMs: number,
    sourceEndMs: number
  ) => void;
  onSplitAtPlayhead: () => void;
  onDeleteSelected: () => void;
  onAcceptIdleSpan: (span: DetectedIdleSpan) => void;
  onIgnoreIdleSpan: (spanId: string) => void;
  onFocusPackaging?: () => void;
}

function formatRulerTime(ms: number): string {
  const totalSec = Math.floor(Math.max(0, ms) / 1000);
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

const FilmstripStrip: React.FC<{ urls: string[] }> = React.memo(({ urls }) => {
  if (urls.length === 0) return null;
  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', opacity: 0.78, pointerEvents: 'none' }}>
      {urls.map((src, idx) => (
        <img
          key={idx}
          src={src}
          alt=""
          draggable={false}
          style={{ flex: 1, height: '100%', objectFit: 'cover', minWidth: 0 }}
        />
      ))}
    </div>
  );
});

export const MultiTrackTimeline: React.FC<MultiTrackTimelineProps> = ({
  videoRef,
  sessionId,
  events,
  project,
  outputTimeMs,
  selection,
  pendingIdleSpans,
  onSelect,
  onSeekOutput,
  onScrubStart,
  onUpdateBlockTiming,
  onSplitAtPlayhead,
  onDeleteSelected,
  onAcceptIdleSpan,
  onIgnoreIdleSpan,
  onFocusPackaging,
}) => {
  const [zoomScale, setZoomScale] = useState(1);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [filmstrip, setFilmstrip] = useState<string[]>([]);
  const [blockDrag, setBlockDrag] = useState<BlockDragState | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const lanesContainerRef = useRef<HTMLDivElement | null>(null);

  const mapper = useMemo(() => new TimelineMapper(project.clips), [project.clips]);
  const timing = useMemo(() => getProjectTiming(project), [project]);
  const coverMs = timing.coverMs;
  const introMs = timing.introMs;
  const leadInMs = coverMs + introMs;
  const mainMs = timing.mainMs;
  const outroMs = timing.outroMs;
  const totalOutMs = Math.max(200, timing.totalMs);
  const clipRanges = useMemo(() => mapper.getClipRanges(), [mapper]);

  // Extract filmstrip thumbnails once per session
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !sessionId) return;
    let cancelled = false;

    const buildFilmstrip = async () => {
      if (video.readyState < 2) return;
      const count = 12;
      const dur = Math.max(0.2, video.duration || project.sourceDurationMs / 1000);
      const prevTime = video.currentTime;
      const wasPaused = video.paused;
      video.pause();

      const canvas = document.createElement('canvas');
      canvas.width = 96;
      canvas.height = 54;
      const ctx = canvas.getContext('2d')!;
      const urls: string[] = [];

      for (let i = 0; i < count; i++) {
        if (cancelled) return;
        video.currentTime = (dur * (i + 0.5)) / count;
        await new Promise<void>((resolve) => {
          video.addEventListener('seeked', () => resolve(), { once: true });
        });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        urls.push(canvas.toDataURL('image/jpeg', 0.65));
      }

      if (!cancelled) {
        setFilmstrip(urls);
        video.currentTime = prevTime;
        if (!wasPaused) video.play().catch(() => {});
      }
    };

    const timer = window.setTimeout(buildFilmstrip, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sessionId]);

  // Magnetic snap points: clip edges, cover/intro/outro boundaries, playhead, interaction keyframes
  const snapPointsMs = useMemo(() => {
    const pts: number[] = [0, totalOutMs];
    if (coverMs > 0) pts.push(coverMs);
    if (leadInMs > 0) pts.push(leadInMs);
    if (outroMs > 0) pts.push(leadInMs + mainMs);
    for (const r of clipRanges) {
      pts.push(r.outStart + leadInMs, r.outEnd + leadInMs);
    }
    for (const ev of events) {
      if (ev.type === 'move') continue;
      const outT = mapper.sourceToOutput(ev.timestampMs);
      if (outT !== null) pts.push(outT + leadInMs);
    }
    return pts;
  }, [clipRanges, coverMs, events, leadInMs, mainMs, mapper, outroMs, totalOutMs]);

  const snapTime = useCallback(
    (rawMs: number, extraSnapMs?: number) => {
      let target = Math.min(totalOutMs, Math.max(0, rawMs));
      if (!snapEnabled) return Math.round(target);

      const threshold = Math.max(40, Math.min(120, totalOutMs * 0.012));
      let bestDist = threshold + 1;
      let snapped = target;

      if (typeof extraSnapMs === 'number') {
        const d = Math.abs(extraSnapMs - target);
        if (d < bestDist) {
          bestDist = d;
          snapped = extraSnapMs;
        }
      }
      for (const p of snapPointsMs) {
        const d = Math.abs(p - target);
        if (d < bestDist) {
          bestDist = d;
          snapped = p;
        }
      }
      return Math.round(snapped);
    },
    [snapEnabled, snapPointsMs, totalOutMs]
  );

  // Smooth 60fps pointer scrubbing on ruler, playhead handle, or empty lane background
  const startScrub = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const lanesEl = lanesContainerRef.current;
      if (!lanesEl) return;

      e.preventDefault();
      onScrubStart?.();
      setIsScrubbing(true);

      const rect = lanesEl.getBoundingClientRect();
      const clientXToOutMs = (clientX: number) => {
        const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
        return snapTime(ratio * totalOutMs);
      };

      onSeekOutput(clientXToOutMs(e.clientX));

      let rafId = 0;
      let pendingClientX: number | null = null;

      const onMove = (ev: PointerEvent) => {
        pendingClientX = ev.clientX;
        if (rafId) return;
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (pendingClientX !== null) {
            onSeekOutput(clientXToOutMs(pendingClientX));
            pendingClientX = null;
          }
        });
      };

      const onUp = (ev: PointerEvent) => {
        if (rafId) cancelAnimationFrame(rafId);
        onSeekOutput(clientXToOutMs(ev.clientX));
        setIsScrubbing(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [onScrubStart, onSeekOutput, snapTime, totalOutMs]
  );

  // Smooth 60fps drag-to-move and edge-resize for Zoom / Caption / Annotation blocks
  const startBlockDrag = useCallback(
    (
      e: React.PointerEvent,
      kind: DraggableTrackKind,
      id: string,
      mode: BlockDragMode,
      initOutStart: number,
      initOutEnd: number
    ) => {
      if (e.button !== 0) return;
      const lanesEl = lanesContainerRef.current;
      if (!lanesEl) return;

      e.stopPropagation();
      e.preventDefault();
      onSelect({ kind, id });

      const laneWidth = Math.max(1, lanesEl.getBoundingClientRect().width);
      const startX = e.clientX;
      const minDurMs = 250;
      const initDur = Math.max(minDurMs, initOutEnd - initOutStart);

      let latestStart = initOutStart;
      let latestEnd = initOutEnd;
      let moved = false;

      setBlockDrag({
        kind,
        id,
        mode,
        previewOutStart: initOutStart,
        previewOutEnd: initOutEnd,
      });

      const minBound = leadInMs;
      const maxBound = Math.max(leadInMs + minDurMs, leadInMs + mainMs);

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        if (Math.abs(dx) > 2) moved = true;
        const deltaMs = (dx / laneWidth) * totalOutMs;

        let nextStart = initOutStart;
        let nextEnd = initOutEnd;

        if (mode === 'move') {
          const rawStart = Math.min(maxBound - initDur, Math.max(minBound, initOutStart + deltaMs));
          nextStart = snapTime(rawStart, outputTimeMs);
          nextStart = Math.min(maxBound - initDur, Math.max(minBound, nextStart));
          nextEnd = nextStart + initDur;
        } else if (mode === 'resize-left') {
          const rawStart = Math.min(initOutEnd - minDurMs, Math.max(minBound, initOutStart + deltaMs));
          nextStart = Math.max(minBound, Math.min(initOutEnd - minDurMs, snapTime(rawStart, outputTimeMs)));
        } else if (mode === 'resize-right') {
          const rawEnd = Math.max(initOutStart + minDurMs, Math.min(maxBound, initOutEnd + deltaMs));
          nextEnd = Math.min(maxBound, Math.max(initOutStart + minDurMs, snapTime(rawEnd, outputTimeMs)));
        }

        latestStart = nextStart;
        latestEnd = nextEnd;
        setBlockDrag({
          kind,
          id,
          mode,
          previewOutStart: nextStart,
          previewOutEnd: nextEnd,
        });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setBlockDrag(null);

        if (moved) {
          const mainStart = Math.max(0, latestStart - leadInMs);
          const mainEnd = Math.max(mainStart + minDurMs, latestEnd - leadInMs);
          const mappedStart = mapper.outputToSource(mainStart)?.sourceMs ?? 0;
          const mappedEnd =
            mapper.outputToSource(mainEnd)?.sourceMs ?? project.sourceDurationMs;
          const s = Math.max(0, Math.round(mappedStart));
          const eMs = Math.min(project.sourceDurationMs, Math.max(s + 200, Math.round(mappedEnd)));
          onUpdateBlockTiming(kind, id, s, eMs);
        } else {
          // Pure click: jump playhead to block start for immediate preview
          onSeekOutput(Math.round(initOutStart + 40));
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [leadInMs, mainMs, mapper, onSeekOutput, onSelect, onUpdateBlockTiming, outputTimeMs, project.sourceDurationMs, snapTime, totalOutMs]
  );

  const toPct = (ms: number) => `${Math.min(100, Math.max(0, (ms / totalOutMs) * 100))}%`;

  const rulerTicks = useMemo(() => {
    const stepMs = totalOutMs > 30000 ? 5000 : totalOutMs > 10000 ? 2000 : 1000;
    const ticks: number[] = [];
    for (let t = 0; t <= totalOutMs; t += stepMs) {
      ticks.push(t);
    }
    return ticks;
  }, [totalOutMs]);

  const renderResizeHandles = (
    kind: DraggableTrackKind,
    id: string,
    outStart: number,
    outEnd: number,
    accentColor: string
  ) => (
    <>
      <div
        onPointerDown={(e) => startBlockDrag(e, kind, id, 'resize-left', outStart, outEnd)}
        title="拖动左边缘调整起始时间"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: 7,
          cursor: 'ew-resize',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 5,
        }}
      >
        <span
          style={{
            width: 2,
            height: 10,
            borderRadius: 2,
            background: accentColor,
            opacity: 0.7,
          }}
        />
      </div>
      <div
        onPointerDown={(e) => startBlockDrag(e, kind, id, 'resize-right', outStart, outEnd)}
        title="拖动右边缘调整结束时间"
        style={{
          position: 'absolute',
          right: 0,
          top: 0,
          bottom: 0,
          width: 7,
          cursor: 'ew-resize',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 5,
        }}
      >
        <span
          style={{
            width: 2,
            height: 10,
            borderRadius: 2,
            background: accentColor,
            opacity: 0.7,
          }}
        />
      </div>
    </>
  );

  return (
    <section
      className="studio-timeline"
      style={{ userSelect: isScrubbing || blockDrag ? 'none' : undefined }}
    >
      {/* Timeline Top Action Bar */}
      <div
        className="between"
        style={{
          height: 36,
          padding: '0 14px',
          borderBottom: '1px solid var(--border-hairline)',
        }}
      >
        <div className="row" style={{ gap: 6 }}>
          <button
            className="studio-icon-btn"
            onClick={onSplitAtPlayhead}
            title="在播放头切断视频片段 (S)"
          >
            <Scissors size={14} /> 切断
          </button>
          <button
            className={`studio-icon-btn ${snapEnabled ? 'active' : ''}`}
            onClick={() => setSnapEnabled((s) => !s)}
            title="磁吸对齐（吸附播放头、片段边界与关键帧）"
          >
            <Magnet size={14} />
          </button>
          <button
            className="studio-icon-btn"
            disabled={!selection}
            style={{ color: selection ? '#fb7185' : undefined }}
            onClick={onDeleteSelected}
            title="删除选中块 (Delete)"
          >
            <Trash2 size={14} />
          </button>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8 }}>
            提示：拖动色块主体可移动位置，拖动左右边缘可拉长/缩短时长
          </span>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <ZoomOut size={13} color="var(--text-muted)" />
          <input
            type="range"
            className="studio-range"
            style={{ width: 96 }}
            min={1}
            max={4}
            step={0.25}
            value={zoomScale}
            onChange={(e) => setZoomScale(Number(e.target.value))}
          />
          <ZoomIn size={13} color="var(--text-muted)" />
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div style={{ flex: 1, overflowX: 'auto', overflowY: 'auto', padding: '6px 14px 10px' }}>
        <div
          style={{
            position: 'relative',
            minWidth: `${zoomScale * 100}%`,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {/* Ruler Row */}
          <div style={{ display: 'grid', gridTemplateColumns: '88px 1fr', gap: 10 }}>
            <div />
            <div
              onPointerDown={startScrub}
              style={{
                position: 'relative',
                height: 20,
                cursor: isScrubbing ? 'grabbing' : 'ew-resize',
                borderBottom: '1px solid var(--border-hairline)',
              }}
            >
              {rulerTicks.map((t) => (
                <span
                  key={t}
                  style={{
                    position: 'absolute',
                    left: toPct(t),
                    top: 2,
                    fontSize: 10,
                    fontFamily: 'monospace',
                    color: 'var(--text-muted)',
                    transform: 'translateX(-50%)',
                    pointerEvents: 'none',
                  }}
                >
                  {formatRulerTime(t)}
                </span>
              ))}
            </div>
          </div>

          {/* Tracks Container with Magnetic Playhead */}
          <div style={{ display: 'grid', gridTemplateColumns: '88px 1fr', gap: 10, position: 'relative' }}>
            {/* Left Track Labels */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="row" style={{ height: 42, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <Film size={13} color="var(--text-muted)" /> 视频
              </div>
              <div className="row" style={{ height: 26, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <Focus size={13} color="#a78bfa" /> 镜头
                {project.zooms.length > 0 && (
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>({project.zooms.length})</span>
                )}
              </div>
              <div className="row" style={{ height: 26, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <Type size={13} color="#fbbf24" /> 字幕
                {project.captions.length > 0 && (
                  <span style={{ fontSize: 10, color: '#fbbf24' }}>({project.captions.length})</span>
                )}
              </div>
              <div className="row" style={{ height: 26, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <EyeOff size={13} color="#22d3ee" /> 打码
                {project.annotations.length > 0 && (
                  <span style={{ fontSize: 10, color: '#22d3ee' }}>({project.annotations.length})</span>
                )}
              </div>
              <div className="row" style={{ height: 26, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <span style={{ color: '#34d399', fontSize: 12, lineHeight: 1 }}>♪</span> 配音
                {(project.audioClips?.length ?? 0) > 0 && (
                  <span style={{ fontSize: 10, color: '#34d399' }}>({project.audioClips!.length})</span>
                )}
              </div>
            </div>

            {/* Right Track Lanes */}
            <div
              ref={lanesContainerRef}
              style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 6 }}
            >
              {/* Magnetic Playhead Line + Draggable Diamond Handle */}
              <div
                style={{
                  position: 'absolute',
                  left: toPct(outputTimeMs),
                  top: -16,
                  bottom: 0,
                  width: 1.5,
                  background: '#ffffff',
                  boxShadow: '0 0 8px rgba(0, 210, 255, 0.85)',
                  zIndex: 35,
                  pointerEvents: 'none',
                  willChange: 'left',
                }}
              >
                <div
                  onPointerDown={startScrub}
                  title="按住拖动进度针"
                  style={{
                    position: 'absolute',
                    top: -2,
                    left: '50%',
                    transform: 'translateX(-50%) rotate(45deg)',
                    width: 11,
                    height: 11,
                    borderRadius: 2,
                    background: '#ffffff',
                    boxShadow: '0 0 10px rgba(0, 210, 255, 0.95)',
                    pointerEvents: 'auto',
                    cursor: isScrubbing ? 'grabbing' : 'grab',
                  }}
                />
              </div>

              {/* Track 1: Video Filmstrip + Pending AI Idle Overlays */}
              <div
                onPointerDown={startScrub}
                style={{
                  position: 'relative',
                  height: 42,
                  background: 'var(--bg-base)',
                  borderRadius: 7,
                  border: '1px solid var(--border-hairline)',
                  cursor: isScrubbing ? 'grabbing' : 'pointer',
                  overflow: 'visible',
                }}
              >
                {/* Poster Cover Block */}
                {coverMs > 0 && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeekOutput(Math.round(coverMs * 0.5));
                      onFocusPackaging?.();
                    }}
                    title={`视频封面页 (${(coverMs / 1000).toFixed(2)}s) — 点击预览与编辑`}
                    style={{
                      position: 'absolute',
                      left: toPct(0),
                      width: `${Math.max(1.8, (coverMs / totalOutMs) * 100)}%`,
                      top: 2,
                      bottom: 2,
                      borderRadius: 6,
                      background: 'linear-gradient(135deg, rgba(244, 63, 94, 0.52), rgba(245, 158, 11, 0.42))',
                      border: '1px solid rgba(251, 191, 36, 0.78)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 4px',
                      fontSize: 10,
                      fontWeight: 600,
                      color: '#fef3c7',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                      zIndex: 5,
                    }}
                  >
                    封面
                  </div>
                )}

                {/* Intro Card Block */}
                {introMs > 0 && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeekOutput(Math.round(coverMs + introMs * 0.45));
                      onFocusPackaging?.();
                    }}
                    title={`片头卡片 (${(introMs / 1000).toFixed(1)}s) — 点击预览与编辑`}
                    style={{
                      position: 'absolute',
                      left: toPct(coverMs),
                      width: `${Math.max(2, (introMs / totalOutMs) * 100)}%`,
                      top: 2,
                      bottom: 2,
                      borderRadius: 6,
                      background: 'linear-gradient(135deg, rgba(124, 92, 255, 0.48), rgba(79, 70, 229, 0.36))',
                      border: '1px solid rgba(167, 139, 250, 0.72)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 6px',
                      fontSize: 10.5,
                      fontWeight: 600,
                      color: '#ede9fe',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                      zIndex: 4,
                    }}
                  >
                    片头 {(introMs / 1000).toFixed(1)}s
                  </div>
                )}

                {clipRanges.map((r, idx) => {
                  const isSelected = selection?.kind === 'clip' && selection.id === r.clip.id;
                  const widthPct = ((r.outEnd - r.outStart) / totalOutMs) * 100;
                  return (
                    <div
                      key={r.clip.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect({ kind: 'clip', id: r.clip.id });
                      }}
                      style={{
                        position: 'absolute',
                        left: toPct(r.outStart + leadInMs),
                        width: `${Math.max(1.5, widthPct)}%`,
                        top: 2,
                        bottom: 2,
                        borderRadius: 6,
                        overflow: 'hidden',
                        border: isSelected
                          ? '1.5px solid #00d2ff'
                          : '1px solid rgba(255, 255, 255, 0.14)',
                        background: 'var(--track-video)',
                        display: 'flex',
                      }}
                    >
                      <FilmstripStrip urls={filmstrip} />
                      <span
                        style={{
                          position: 'absolute',
                          left: 6,
                          bottom: 3,
                          fontSize: 10,
                          background: 'rgba(7, 8, 12, 0.72)',
                          padding: '1px 5px',
                          borderRadius: 4,
                          color: '#e2e8f0',
                          pointerEvents: 'none',
                        }}
                      >
                        片段 {idx + 1}
                        {r.clip.speed !== 1 ? ` · ${r.clip.speed}x` : ''}
                      </span>
                    </div>
                  );
                })}

                {/* Outro CTA Card Block */}
                {outroMs > 0 && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeekOutput(Math.round(leadInMs + mainMs + outroMs * 0.45));
                      onFocusPackaging?.();
                    }}
                    title={`片尾 CTA 卡 (${(outroMs / 1000).toFixed(1)}s) — 点击预览与编辑`}
                    style={{
                      position: 'absolute',
                      left: toPct(leadInMs + mainMs),
                      width: `${Math.max(2, (outroMs / totalOutMs) * 100)}%`,
                      top: 2,
                      bottom: 2,
                      borderRadius: 6,
                      background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.44), rgba(16, 185, 129, 0.34))',
                      border: '1px solid rgba(34, 211, 238, 0.72)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 6px',
                      fontSize: 10.5,
                      fontWeight: 600,
                      color: '#cffafe',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                      zIndex: 4,
                    }}
                  >
                    片尾 {(outroMs / 1000).toFixed(1)}s
                  </div>
                )}

                {/* Pending AI Idle Spans with Accept / Ignore Micro-Pills */}
                {pendingIdleSpans.map((span) => {
                  const ranges = mapper.sourceIntervalToOutputRanges(
                    span.sourceStartMs,
                    span.sourceEndMs
                  );
                  return ranges.map((rg, i) => (
                    <div
                      key={`${span.id}_${i}`}
                      className="idle-stripe-overlay"
                      style={{
                        position: 'absolute',
                        left: toPct(rg.outStart + leadInMs),
                        width: `${Math.max(2.5, ((rg.outEnd - rg.outStart) / totalOutMs) * 100)}%`,
                        top: 2,
                        bottom: 2,
                        borderRadius: 6,
                        zIndex: 25,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          color: '#ffe4e6',
                          textShadow: '0 1px 4px #000',
                        }}
                      >
                        待删 {(span.durationMs / 1000).toFixed(1)}s
                      </span>
                      <div
                        style={{
                          position: 'absolute',
                          bottom: 'calc(100% + 4px)',
                          left: '50%',
                          transform: 'translateX(-50%)',
                          display: 'flex',
                          gap: 3,
                          background: 'rgba(17, 20, 29, 0.96)',
                          border: '1px solid rgba(244, 63, 94, 0.5)',
                          borderRadius: 999,
                          padding: '2px 5px',
                          whiteSpace: 'nowrap',
                          boxShadow: '0 6px 16px rgba(0,0,0,0.5)',
                        }}
                      >
                        <button
                          className="studio-icon-btn"
                          style={{ padding: '1px 5px', fontSize: 10, color: '#4ade80' }}
                          onClick={() => onAcceptIdleSpan(span)}
                        >
                          <Check size={10} /> 采纳
                        </button>
                        <button
                          className="studio-icon-btn"
                          style={{ padding: '1px 5px', fontSize: 10, color: '#fda4af' }}
                          onClick={() => onIgnoreIdleSpan(span.id)}
                        >
                          <X size={10} /> 忽略
                        </button>
                      </div>
                    </div>
                  ));
                })}
              </div>

              {/* Track 2: Smart Zoom (#7c5cff Purple) - Draggable & Resizable */}
              <div
                onPointerDown={startScrub}
                style={{
                  position: 'relative',
                  height: 26,
                  background: 'var(--bg-base)',
                  borderRadius: 6,
                  border: '1px solid var(--border-hairline)',
                  cursor: 'pointer',
                }}
              >
                {project.zooms.map((z) => {
                  const ranges = mapper.sourceIntervalToOutputRanges(z.startMs, z.endMs);
                  const isSelected = selection?.kind === 'zoom' && selection.id === z.id;
                  const isDragging = blockDrag?.kind === 'zoom' && blockDrag.id === z.id;
                  return ranges.map((rg, i) => {
                    const outStart = isDragging && i === 0 ? blockDrag.previewOutStart : rg.outStart + leadInMs;
                    const outEnd = isDragging && i === 0 ? blockDrag.previewOutEnd : rg.outEnd + leadInMs;
                    return (
                      <div
                        key={`${z.id}_${i}`}
                        onPointerDown={(e) => startBlockDrag(e, 'zoom', z.id, 'move', outStart, outEnd)}
                        title="拖拽移动镜头时间，拖动左右边缘调整时长"
                        style={{
                          position: 'absolute',
                          left: toPct(outStart),
                          width: `${Math.max(2, ((outEnd - outStart) / totalOutMs) * 100)}%`,
                          top: 2,
                          bottom: 2,
                          borderRadius: 5,
                          background: isSelected || isDragging
                            ? 'rgba(124, 92, 255, 0.85)'
                            : 'rgba(124, 92, 255, 0.34)',
                          border: isSelected || isDragging
                            ? '1.5px solid #e9d5ff'
                            : '1px solid rgba(124, 92, 255, 0.65)',
                          padding: '0 9px',
                          fontSize: 10.5,
                          color: '#f5f3ff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          overflow: 'hidden',
                          whiteSpace: 'nowrap',
                          cursor: isDragging ? 'grabbing' : 'grab',
                          zIndex: isDragging ? 20 : isSelected ? 10 : 2,
                        }}
                      >
                        {renderResizeHandles('zoom', z.id, outStart, outEnd, '#e9d5ff')}
                        <span style={{ pointerEvents: 'none' }}>聚焦 {z.scale.toFixed(1)}x</span>
                        {z.aiGenerated !== false && (
                          <span style={{ opacity: 0.8, pointerEvents: 'none' }}>✦</span>
                        )}
                      </div>
                    );
                  });
                })}
              </div>

              {/* Track 3: AI Captions (#f59e0b Amber) - Draggable & Resizable */}
              <div
                onPointerDown={startScrub}
                style={{
                  position: 'relative',
                  height: 26,
                  background: 'var(--bg-base)',
                  borderRadius: 6,
                  border: '1px solid var(--border-hairline)',
                  cursor: 'pointer',
                }}
              >
                {project.captions.map((c) => {
                  const ranges = mapper.sourceIntervalToOutputRanges(c.startMs, c.endMs);
                  const isSelected = selection?.kind === 'caption' && selection.id === c.id;
                  const isDragging = blockDrag?.kind === 'caption' && blockDrag.id === c.id;
                  return ranges.map((rg, i) => {
                    const outStart = isDragging && i === 0 ? blockDrag.previewOutStart : rg.outStart + leadInMs;
                    const outEnd = isDragging && i === 0 ? blockDrag.previewOutEnd : rg.outEnd + leadInMs;
                    return (
                      <div
                        key={`${c.id}_${i}`}
                        onPointerDown={(e) => startBlockDrag(e, 'caption', c.id, 'move', outStart, outEnd)}
                        title={`${c.text}（拖拽移动位置，拖动左右边缘调整时长）`}
                        style={{
                          position: 'absolute',
                          left: toPct(outStart),
                          width: `${Math.max(2, ((outEnd - outStart) / totalOutMs) * 100)}%`,
                          top: 2,
                          bottom: 2,
                          borderRadius: 5,
                          background: isSelected || isDragging
                            ? 'rgba(245, 158, 11, 0.85)'
                            : 'rgba(245, 158, 11, 0.34)',
                          border: isSelected || isDragging
                            ? '1.5px solid #fef3c7'
                            : '1px solid rgba(245, 158, 11, 0.65)',
                          padding: '0 9px',
                          fontSize: 10.5,
                          color: '#fffbeb',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          overflow: 'hidden',
                          whiteSpace: 'nowrap',
                          cursor: isDragging ? 'grabbing' : 'grab',
                          zIndex: isDragging ? 20 : isSelected ? 10 : 2,
                        }}
                      >
                        {renderResizeHandles('caption', c.id, outStart, outEnd, '#fef3c7')}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none' }}>
                          {c.text}
                        </span>
                        {c.aiGenerated && (
                          <span style={{ opacity: 0.85, marginLeft: 4, pointerEvents: 'none' }}>✦</span>
                        )}
                      </div>
                    );
                  });
                })}
              </div>

              {/* Track 4: Privacy Blur / Annotations (#06b6d4 Cyan) - Draggable & Resizable */}
              <div
                onPointerDown={startScrub}
                style={{
                  position: 'relative',
                  height: 26,
                  background: 'var(--bg-base)',
                  borderRadius: 6,
                  border: '1px solid var(--border-hairline)',
                  cursor: 'pointer',
                }}
              >
                {project.annotations.map((a) => {
                  const ranges = mapper.sourceIntervalToOutputRanges(a.startMs, a.endMs);
                  const isSelected = selection?.kind === 'annotation' && selection.id === a.id;
                  const isDragging = blockDrag?.kind === 'annotation' && blockDrag.id === a.id;
                  return ranges.map((rg, i) => {
                    const outStart = isDragging && i === 0 ? blockDrag.previewOutStart : rg.outStart + leadInMs;
                    const outEnd = isDragging && i === 0 ? blockDrag.previewOutEnd : rg.outEnd + leadInMs;
                    return (
                      <div
                        key={`${a.id}_${i}`}
                        onPointerDown={(e) => startBlockDrag(e, 'annotation', a.id, 'move', outStart, outEnd)}
                        title="拖拽移动打码/标注时间，拖动左右边缘调整时长"
                        style={{
                          position: 'absolute',
                          left: toPct(outStart),
                          width: `${Math.max(2, ((outEnd - outStart) / totalOutMs) * 100)}%`,
                          top: 2,
                          bottom: 2,
                          borderRadius: 5,
                          background: isSelected || isDragging
                            ? 'rgba(6, 182, 212, 0.85)'
                            : 'rgba(6, 182, 212, 0.34)',
                          border: isSelected || isDragging
                            ? '1.5px solid #cffafe'
                            : '1px solid rgba(6, 182, 212, 0.68)',
                          padding: '0 9px',
                          fontSize: 10.5,
                          color: '#ecfeff',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          overflow: 'hidden',
                          whiteSpace: 'nowrap',
                          cursor: isDragging ? 'grabbing' : 'grab',
                          zIndex: isDragging ? 20 : isSelected ? 10 : 2,
                        }}
                      >
                        {renderResizeHandles('annotation', a.id, outStart, outEnd, '#cffafe')}
                        {a.type === 'blur' && <EyeOff size={10} style={{ pointerEvents: 'none', flexShrink: 0 }} />}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none' }}>
                          {a.label || a.type.toUpperCase()}
                        </span>
                      </div>
                    );
                  });
                })}
              </div>
              {/* Track 5: AI Voiceover Audio Track (#10b981 Emerald) with Waveform Bars */}
              <div
                onPointerDown={startScrub}
                style={{
                  position: 'relative',
                  height: 26,
                  background: 'var(--bg-base)',
                  borderRadius: 6,
                  border: '1px solid var(--border-hairline)',
                  cursor: 'pointer',
                }}
              >
                {(project.audioClips ?? []).map((ac) => {
                  const outStart = ac.startMs + leadInMs;
                  const outEnd = ac.startMs + ac.durationMs + leadInMs;
                  return (
                    <div
                      key={ac.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSeekOutput(outStart);
                      }}
                      title={`${ac.text} (${ac.voice} · ${(ac.durationMs / 1000).toFixed(1)}s${ac.browserPreview ? ' · 仅预览朗读' : ''})`}
                      style={{
                        position: 'absolute',
                        left: toPct(outStart),
                        width: `${Math.max(2, ((outEnd - outStart) / totalOutMs) * 100)}%`,
                        top: 2,
                        bottom: 2,
                        borderRadius: 5,
                        background: ac.browserPreview
                          ? 'rgba(251, 191, 36, 0.24)'
                          : 'rgba(16, 185, 129, 0.34)',
                        border: ac.browserPreview
                          ? '1px dashed rgba(251, 191, 36, 0.8)'
                          : '1px solid rgba(52, 211, 153, 0.7)',
                        padding: '0 6px',
                        fontSize: 10,
                        color: ac.browserPreview ? '#fef3c7' : '#ecfdf5',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        overflow: 'hidden',
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        zIndex: 2,
                      }}
                    >
                      {ac.peaks && ac.peaks.length > 0 && (
                        <div
                          style={{
                            position: 'absolute',
                            inset: '2px 4px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1,
                            opacity: 0.38,
                            pointerEvents: 'none',
                          }}
                        >
                          {ac.peaks.slice(0, 28).map((p, idx) => (
                            <div
                              key={idx}
                              style={{
                                flex: 1,
                                height: `${Math.max(18, Math.round(p * 100))}%`,
                                background: '#6ee7b7',
                                borderRadius: 1,
                              }}
                            />
                          ))}
                        </div>
                      )}
                      <span
                        style={{
                          position: 'relative',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          pointerEvents: 'none',
                        }}
                      >
                        {ac.text}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

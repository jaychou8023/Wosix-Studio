import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Camera,
  Clock,
  Crosshair,
  EyeOff,
  Image as ImageIcon,
  MousePointer,
  Pause,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import { ensureProjectAssetsLoaded } from '../../core/asset-cache';
import { renderCoverCard, renderIntroCard, renderOutroCard } from '../../core/card-renderer';
import {
  ProjectRenderMeta,
  projectNormToCanvas,
  renderProjectFrame,
  resolveCanvasDimensions,
  unprojectCanvasToNorm,
} from '../../core/project-renderer';
import {
  AnnotationItem,
  EditProject,
  getProjectTiming,
  TimelineMapper,
  ZoomSegment,
} from '../../shared/edit-project';
import { NormRect, RecordingSessionRecord } from '../../shared/types';
import { StudioSelection } from './MultiTrackTimeline';

export type StageToolMode = 'select' | 'refocus' | 'blur' | 'box' | 'arrow';

type ResizeHandle = 'move' | 'nw' | 'n' | 'ne' | 'w' | 'e' | 'sw' | 's' | 'se';

interface StageCanvasProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  session: RecordingSessionRecord;
  project: EditProject;
  selection: StudioSelection;
  outputTimeMs: number;
  totalOutputMs: number;
  isPlaying: boolean;
  toolMode: StageToolMode;
  onToolModeChange: (mode: StageToolMode) => void;
  onTogglePlay: () => void;
  onRefocusPoint: (normX: number, normY: number) => void;
  onAdjustZoomScale: (delta: number) => void;
  onCreateAnnotationRect: (type: 'blur' | 'box' | 'arrow', rect: NormRect) => void;
  onUpdateAnnotation: (id: string, patch: Partial<AnnotationItem>) => void;
  onDeleteAnnotation: (id: string) => void;
  onExportPng: (dataUrl: string) => void;
  onSetAsCover?: (canvas: HTMLCanvasElement, sourceMs: number) => void;
}

function formatTimecode(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export const StageCanvas: React.FC<StageCanvasProps> = ({
  videoRef,
  session,
  project,
  selection,
  outputTimeMs,
  totalOutputMs,
  isPlaying,
  toolMode,
  onToolModeChange,
  onTogglePlay,
  onRefocusPoint,
  onAdjustZoomScale,
  onCreateAnnotationRect,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onExportPng,
  onSetAsCover,
}) => {
  const stageRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderMetaRef = useRef<ProjectRenderMeta | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurr, setDragCurr] = useState<{ x: number; y: number } | null>(null);
  const [metaTick, setMetaTick] = useState(0);
  const [assetTick, setAssetTick] = useState(0);
  const [stageCssWidth, setStageCssWidth] = useState(960);

  // Live preview rect while dragging/resizing an annotation directly on stage
  const [liveAnnRect, setLiveAnnRect] = useState<{ id: string; rect: NormRect } | null>(null);

  const mapper = useMemo(() => new TimelineMapper(project.clips), [project.clips]);
  const timing = useMemo(() => getProjectTiming(project), [project]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        if (w > 200) setStageCssWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    ensureProjectAssetsLoaded(project).then(() => {
      if (active) setAssetTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, [
    project.style.background?.type,
    project.style.background?.wallpaperId,
    project.style.background?.customImageKey,
    project.style.cover?.enabled,
    project.style.cover?.mode,
    project.style.cover?.imageAssetKey,
    project.style.introCard?.enabled,
    project.style.introCard?.customLogoKey,
    project.style.outroCard?.enabled,
    project.style.outroCard?.customLogoKey,
    project.style.outroCard?.qrMode,
    project.style.outroCard?.customQrKey,
  ]);

  // Inject live dragging rect into project view so Canvas renders it at 60fps without spamming Undo history
  const effectiveProject = useMemo(() => {
    if (!liveAnnRect) return project;
    return {
      ...project,
      annotations: project.annotations.map((a) =>
        a.id === liveAnnRect.id ? { ...a, normRect: liveAnnRect.rect } : a
      ),
    };
  }, [project, liveAnnRect]);

  const selectedAnnotation: AnnotationItem | null =
    selection?.kind === 'annotation'
      ? effectiveProject.annotations.find((a) => a.id === selection.id) ?? null
      : null;

  const selectedZoom: ZoomSegment | null =
    selection?.kind === 'zoom'
      ? effectiveProject.zooms.find((z) => z.id === selection.id) ?? null
      : null;

  const drawSingleFrame = useCallback(() => {
    void assetTick;
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas) return;

    const srcW = (video && video.videoWidth) || session.width || 1280;
    const srcH = (video && video.videoHeight) || session.height || 720;
    // Retina-adaptive preview width: up to 1920px when paused for razor-sharp text, 1440px when playing/dragging
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const dynamicCap = isPlaying || Boolean(dragStart) || Boolean(liveAnnRect) ? 1440 : 1920;
    const adaptiveMaxW = Math.min(dynamicCap, Math.max(960, Math.round(stageCssWidth * dpr)));
    const dims = resolveCanvasDimensions(effectiveProject.style.aspectRatio, srcW, srcH, adaptiveMaxW);
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const leadInMs = timing.coverMs + timing.introMs;

    if (timing.coverMs > 0 && outputTimeMs < timing.coverMs) {
      renderCoverCard(ctx, canvas.width, canvas.height, effectiveProject, outputTimeMs);
      renderMetaRef.current = null;
      return;
    }

    if (timing.introMs > 0 && outputTimeMs < leadInMs) {
      renderIntroCard(ctx, canvas.width, canvas.height, effectiveProject, outputTimeMs - timing.coverMs);
      renderMetaRef.current = null;
      return;
    }

    if (timing.outroMs > 0 && outputTimeMs >= leadInMs + timing.mainMs) {
      renderOutroCard(
        ctx,
        canvas.width,
        canvas.height,
        effectiveProject,
        outputTimeMs - leadInMs - timing.mainMs
      );
      renderMetaRef.current = null;
      return;
    }

    if (!video || video.readyState < 2) return;

    const mainOutMs = Math.max(0, outputTimeMs - leadInMs);
    const mapped = mapper.outputToSource(mainOutMs);
    const sourceMs = mapped
      ? mapped.isHolding
        ? Math.max(mapped.clip.sourceStartMs, mapped.clip.sourceEndMs - 1)
        : mapped.sourceMs
      : video.currentTime * 1000;

    const meta = renderProjectFrame(
      ctx,
      video,
      srcW,
      srcH,
      effectiveProject,
      sourceMs,
      session.events,
      session.cursorTrack ?? [],
      session.url
    );
    const prevMeta = renderMetaRef.current;
    renderMetaRef.current = meta;
    if ((!prevMeta && meta) || Boolean(prevMeta?.is3d) !== Boolean(meta?.is3d)) {
      setMetaTick((t) => t + 1);
    }

    if (dragStart && dragCurr && (toolMode === 'blur' || toolMode === 'box' || toolMode === 'arrow')) {
      const x = Math.min(dragStart.x, dragCurr.x);
      const y = Math.min(dragStart.y, dragCurr.y);
      const w = Math.abs(dragCurr.x - dragStart.x);
      const h = Math.abs(dragCurr.y - dragStart.y);
      ctx.save();
      ctx.strokeStyle = toolMode === 'blur' ? '#00d2ff' : '#f43f5e';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = toolMode === 'blur' ? 'rgba(0, 210, 255, 0.16)' : 'rgba(244, 63, 94, 0.14)';
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }
  }, [
    videoRef,
    session,
    effectiveProject,
    mapper,
    timing,
    outputTimeMs,
    dragStart,
    dragCurr,
    liveAnnRect,
    isPlaying,
    stageCssWidth,
    toolMode,
    assetTick,
  ]);

  // Draw on state changes & during playback
  useEffect(() => {
    let rafId = 0;
    if (isPlaying) {
      const loop = () => {
        drawSingleFrame();
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    } else {
      drawSingleFrame();
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isPlaying, drawSingleFrame]);

  // Redraw immediately whenever video finishes decoding a seeked frame
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onFrameReady = () => drawSingleFrame();
    video.addEventListener('seeked', onFrameReady);
    video.addEventListener('loadeddata', onFrameReady);
    return () => {
      video.removeEventListener('seeked', onFrameReady);
      video.removeEventListener('loadeddata', onFrameReady);
    };
  }, [videoRef, drawSingleFrame]);

  const clientToCanvas = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const canvasToNorm = (cx: number, cy: number): { nx: number; ny: number } | null => {
    const meta = renderMetaRef.current;
    if (!meta) return null;
    if (meta.is3d && meta.quad && meta.uvRect) {
      return unprojectCanvasToNorm(meta, cx, cy);
    }
    if (meta.destW <= 0 || meta.destH <= 0) return null;
    const rx = (cx - meta.destX) / meta.destW;
    const ry = (cy - meta.destY) / meta.destH;
    const srcX = meta.crop.sx + rx * meta.crop.sw;
    const srcY = meta.crop.sy + ry * meta.crop.sh;
    const nx = (srcX - meta.contentRect.x) / meta.contentRect.width;
    const ny = (srcY - meta.contentRect.y) / meta.contentRect.height;
    return {
      nx: Math.min(1, Math.max(0, nx)),
      ny: Math.min(1, Math.max(0, ny)),
    };
  };

  const normToCanvasPct = (nx: number, ny: number): { leftPct: number; topPct: number } | null => {
    const canvas = canvasRef.current;
    const meta = renderMetaRef.current;
    if (!canvas || !meta || canvas.width <= 0 || canvas.height <= 0) return null;
    if (meta.is3d && meta.quad && meta.uvRect) {
      const pt = projectNormToCanvas(meta, nx, ny);
      if (!pt) return null;
      return {
        leftPct: (pt.x / canvas.width) * 100,
        topPct: (pt.y / canvas.height) * 100,
      };
    }
    const px = meta.contentRect.x + nx * meta.contentRect.width;
    const py = meta.contentRect.y + ny * meta.contentRect.height;
    const rx = (px - meta.crop.sx) / meta.crop.sw;
    const ry = (py - meta.crop.sy) / meta.crop.sh;
    const cx = meta.destX + rx * meta.destW;
    const cy = meta.destY + ry * meta.destH;
    return {
      leftPct: (cx / canvas.width) * 100,
      topPct: (cy / canvas.height) * 100,
    };
  };

  // Direct-manipulation drag / resize for selected annotation on Canvas
  const startAnnManipulation = (
    e: React.PointerEvent,
    ann: AnnotationItem,
    handle: ResizeHandle
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const startPt = clientToCanvas(e.clientX, e.clientY);
    if (!startPt) return;
    const startNorm = canvasToNorm(startPt.x, startPt.y);
    if (!startNorm) return;

    const orig = { ...ann.normRect };
    let latestRect = orig;

    const onMove = (ev: PointerEvent) => {
      const pt = clientToCanvas(ev.clientX, ev.clientY);
      if (!pt) return;
      const cur = canvasToNorm(pt.x, pt.y);
      if (!cur) return;
      const dx = cur.nx - startNorm.nx;
      const dy = cur.ny - startNorm.ny;

      let { x, y, width, height } = orig;
      const minSize = 0.03;

      if (handle === 'move') {
        x = Math.min(1 - width, Math.max(0, orig.x + dx));
        y = Math.min(1 - height, Math.max(0, orig.y + dy));
      } else {
        if (handle.includes('w')) {
          const nextX = Math.min(orig.x + orig.width - minSize, Math.max(0, orig.x + dx));
          width = orig.width + (orig.x - nextX);
          x = nextX;
        }
        if (handle.includes('e')) {
          width = Math.min(1 - orig.x, Math.max(minSize, orig.width + dx));
        }
        if (handle.includes('n')) {
          const nextY = Math.min(orig.y + orig.height - minSize, Math.max(0, orig.y + dy));
          height = orig.height + (orig.y - nextY);
          y = nextY;
        }
        if (handle.includes('s')) {
          height = Math.min(1 - orig.y, Math.max(minSize, orig.height + dy));
        }
      }

      latestRect = { x, y, width, height };
      setLiveAnnRect({ id: ann.id, rect: latestRect });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLiveAnnRect(null);
      onUpdateAnnotation(ann.id, { normRect: latestRect });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToCanvas(e.clientX, e.clientY);
    if (!pt) return;

    if (toolMode === 'refocus') {
      const norm = canvasToNorm(pt.x, pt.y);
      if (norm) onRefocusPoint(norm.nx, norm.ny);
      return;
    }

    if (toolMode === 'blur' || toolMode === 'box' || toolMode === 'arrow') {
      setDragStart(pt);
      setDragCurr(pt);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStart) return;
    const pt = clientToCanvas(e.clientX, e.clientY);
    if (pt) setDragCurr(pt);
  };

  const handlePointerUp = () => {
    if (!dragStart || !dragCurr) return;
    if (toolMode === 'blur' || toolMode === 'box' || toolMode === 'arrow') {
      const p1 = canvasToNorm(Math.min(dragStart.x, dragCurr.x), Math.min(dragStart.y, dragCurr.y));
      const p2 = canvasToNorm(Math.max(dragStart.x, dragCurr.x), Math.max(dragStart.y, dragCurr.y));
      if (p1 && p2) {
        const width = Math.max(0.03, p2.nx - p1.nx);
        const height = Math.max(0.03, p2.ny - p1.ny);
        onCreateAnnotationRect(toolMode, { x: p1.nx, y: p1.ny, width, height });
      }
    }
    setDragStart(null);
    setDragCurr(null);
  };

  const annBoxOverlay = (() => {
    void metaTick;
    if (!selectedAnnotation) return null;
    const meta = renderMetaRef.current;
    const { x, y, width: nw, height: nh } = selectedAnnotation.normRect;
    if (meta?.is3d && meta.quad && meta.uvRect) {
      const tl = normToCanvasPct(x, y);
      const tr = normToCanvasPct(x + nw, y);
      const br = normToCanvasPct(x + nw, y + nh);
      const bl = normToCanvasPct(x, y + nh);
      if (!tl || !tr || !br || !bl) return null;
      const corners = [tl, tr, br, bl];
      const minLeft = Math.min(...corners.map((p) => p.leftPct));
      const maxLeft = Math.max(...corners.map((p) => p.leftPct));
      const minTop = Math.min(...corners.map((p) => p.topPct));
      const maxTop = Math.max(...corners.map((p) => p.topPct));
      const boxW = Math.max(2, maxLeft - minLeft);
      const boxH = Math.max(2, maxTop - minTop);
      const quadPointsPct = corners.map((p) => ({
        leftPct: ((p.leftPct - minLeft) / boxW) * 100,
        topPct: ((p.topPct - minTop) / boxH) * 100,
      }));
      const handleNormCoords: Record<Exclude<ResizeHandle, 'move'>, [number, number]> = {
        nw: [x, y],
        n: [x + nw / 2, y],
        ne: [x + nw, y],
        w: [x, y + nh / 2],
        e: [x + nw, y + nh / 2],
        sw: [x, y + nh],
        s: [x + nw / 2, y + nh],
        se: [x + nw, y + nh],
      };
      const handlePositions: Partial<Record<Exclude<ResizeHandle, 'move'>, { leftPct: number; topPct: number }>> = {};
      for (const [k, [hx, hy]] of Object.entries(handleNormCoords) as Array<[
        Exclude<ResizeHandle, 'move'>,
        [number, number]
      ]>) {
        const hp = normToCanvasPct(hx, hy);
        if (hp) {
          handlePositions[k] = {
            leftPct: ((hp.leftPct - minLeft) / boxW) * 100,
            topPct: ((hp.topPct - minTop) / boxH) * 100,
          };
        }
      }
      return {
        is3d: true,
        left: minLeft,
        top: minTop,
        width: boxW,
        height: boxH,
        quadPointsPct,
        handlePositions,
      };
    }
    const tl = normToCanvasPct(x, y);
    const br = normToCanvasPct(x + nw, y + nh);
    if (!tl || !br) return null;
    return {
      is3d: false,
      left: tl.leftPct,
      top: tl.topPct,
      width: Math.max(2, br.leftPct - tl.leftPct),
      height: Math.max(2, br.topPct - tl.topPct),
      quadPointsPct: null,
      handlePositions: null,
    };
  })();

  const zoomReticle = (() => {
    void metaTick;
    if (toolMode !== 'refocus' && !selectedZoom) return null;
    const z = selectedZoom;
    if (!z) return null;
    return {
      pos: normToCanvasPct(z.normX, z.normY),
      scale: z.scale,
    };
  })();

  const resizeHandles: Array<{
    key: ResizeHandle;
    cursor: string;
    style: React.CSSProperties;
  }> = [
    { key: 'nw', cursor: 'nwse-resize', style: { left: -5, top: -5 } },
    { key: 'n', cursor: 'ns-resize', style: { left: '50%', top: -5, transform: 'translateX(-50%)' } },
    { key: 'ne', cursor: 'nesw-resize', style: { right: -5, top: -5 } },
    { key: 'w', cursor: 'ew-resize', style: { left: -5, top: '50%', transform: 'translateY(-50%)' } },
    { key: 'e', cursor: 'ew-resize', style: { right: -5, top: '50%', transform: 'translateY(-50%)' } },
    { key: 'sw', cursor: 'nesw-resize', style: { left: -5, bottom: -5 } },
    { key: 's', cursor: 'ns-resize', style: { left: '50%', bottom: -5, transform: 'translateX(-50%)' } },
    { key: 'se', cursor: 'nwse-resize', style: { right: -5, bottom: -5 } },
  ];

  return (
    <section ref={stageRef} className="studio-stage">
      {/* Centered Canvas Wrapper with Direct-Manipulation Overlays */}
      <div
        style={{
          position: 'relative',
          maxWidth: '100%',
          maxHeight: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        onWheel={(e) => {
          if (toolMode === 'refocus' && selectedZoom) {
            e.preventDefault();
            onAdjustZoomScale(e.deltaY < 0 ? 0.1 : -0.1);
          }
        }}
      >
        <canvas
          ref={canvasRef}
          style={{
            maxWidth: '100%',
            maxHeight: 'calc(100vh - 355px)',
            borderRadius: 12,
            cursor: toolMode === 'select' ? 'default' : 'crosshair',
            boxShadow: '0 20px 60px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255,255,255,0.08)',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        />

        {/* Selected Annotation Box: Draggable Body + 8 Interactive Resize Handles + Floating Toolbar */}
        {annBoxOverlay && selectedAnnotation && toolMode === 'select' && (
          <div
            onPointerDown={(e) => startAnnManipulation(e, selectedAnnotation, 'move')}
            title="拖拽移动位置，拖动四角或边缘控点缩放"
            style={{
              position: 'absolute',
              left: `${annBoxOverlay.left}%`,
              top: `${annBoxOverlay.top}%`,
              width: `${annBoxOverlay.width}%`,
              height: `${annBoxOverlay.height}%`,
              border: annBoxOverlay.is3d ? 'none' : '1.5px solid #00d2ff',
              borderRadius: annBoxOverlay.is3d ? 0 : 6,
              cursor: 'move',
              zIndex: 24,
            }}
          >
            {annBoxOverlay.is3d && annBoxOverlay.quadPointsPct && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                style={{
                  position: 'absolute',
                  inset: 0,
                  overflow: 'visible',
                  pointerEvents: 'none',
                }}
              >
                <polygon
                  points={annBoxOverlay.quadPointsPct
                    .map((p) => `${p.leftPct},${p.topPct}`)
                    .join(' ')}
                  fill="none"
                  stroke="#00d2ff"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            {resizeHandles.map((h) => {
              const pos3d =
                annBoxOverlay.is3d && annBoxOverlay.handlePositions && h.key !== 'move'
                  ? annBoxOverlay.handlePositions[h.key]
                  : null;
              const handleStyle: React.CSSProperties = pos3d
                ? {
                    left: `${pos3d.leftPct}%`,
                    top: `${pos3d.topPct}%`,
                    transform: 'translate(-50%, -50%)',
                  }
                : h.style;
              return (
                <span
                  key={h.key}
                  onPointerDown={(e) => startAnnManipulation(e, selectedAnnotation, h.key)}
                  style={{
                    position: 'absolute',
                    width: 10,
                    height: 10,
                    borderRadius: 2,
                    background: '#ffffff',
                    border: '1.5px solid #0284c7',
                    cursor: h.cursor,
                    ...handleStyle,
                  }}
                />
              );
            })}

            {/* Floating Micro Toolbar Above Box */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 10px)',
                left: '50%',
                transform: 'translateX(-50%)',
                background: 'rgba(17, 20, 29, 0.92)',
                backdropFilter: 'blur(16px)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: 10,
                padding: '5px 9px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                whiteSpace: 'nowrap',
                pointerEvents: 'auto',
                boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
                zIndex: 30,
              }}
            >
              {selectedAnnotation.type === 'blur' && (
                <>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>模糊</span>
                  <input
                    type="range"
                    className="studio-range"
                    style={{ width: 72 }}
                    min={8}
                    max={32}
                    step={2}
                    value={selectedAnnotation.blurPx ?? 16}
                    onChange={(e) =>
                      onUpdateAnnotation(selectedAnnotation.id, {
                        blurPx: Number(e.target.value),
                      })
                    }
                  />
                </>
              )}
              <button
                className="studio-icon-btn"
                style={{ padding: '3px 6px', fontSize: 11 }}
                title="锁定为全程显示"
                onClick={() =>
                  onUpdateAnnotation(selectedAnnotation.id, {
                    startMs: 0,
                    endMs: project.sourceDurationMs,
                  })
                }
              >
                <Clock size={12} /> 全程
              </button>
              <button
                className="studio-icon-btn"
                style={{ padding: '3px 6px', fontSize: 11, color: '#fb7185' }}
                onClick={() => onDeleteAnnotation(selectedAnnotation.id)}
              >
                <Trash2 size={12} /> 删除
              </button>
            </div>
          </div>
        )}

        {/* Glowing Cyan Focus Reticle */}
        {zoomReticle?.pos && (
          <div
            style={{
              position: 'absolute',
              left: `${zoomReticle.pos.leftPct}%`,
              top: `${zoomReticle.pos.topPct}%`,
              transform: 'translate(-50%, -50%)',
              pointerEvents: 'none',
              zIndex: 22,
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                border: '2px solid #00d2ff',
                boxShadow: '0 0 18px rgba(0, 210, 255, 0.7)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: '#00d2ff',
                }}
              />
            </div>
            <span
              style={{
                position: 'absolute',
                left: 50,
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'rgba(17, 20, 29, 0.9)',
                border: '1px solid rgba(0, 210, 255, 0.45)',
                color: '#e0f2fe',
                padding: '2px 7px',
                borderRadius: 6,
                fontSize: 11,
                whiteSpace: 'nowrap',
              }}
            >
              {zoomReticle.scale.toFixed(1)}x 聚焦中心
            </span>
          </div>
        )}
      </div>

      {/* Bottom Floating Frosted-Glass Control Capsule */}
      <div className="studio-floating-capsule">
        <button
          className="studio-icon-btn"
          style={{ padding: '5px 8px', color: '#fff' }}
          onClick={onTogglePlay}
          title="播放 / 暂停 (Space)"
        >
          {isPlaying ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
        </button>

        <span className="studio-timecode">
          {formatTimecode(outputTimeMs)}{' '}
          <span style={{ color: 'var(--text-muted)' }}>/ {formatTimecode(totalOutputMs)}</span>
        </span>

        <span style={{ width: 1, height: 16, background: 'var(--border-hover)' }} />

        <button
          className={`studio-icon-btn ${toolMode === 'select' ? 'active' : ''}`}
          onClick={() => onToolModeChange('select')}
        >
          <MousePointer size={13} /> 预览
        </button>
        <button
          className={`studio-icon-btn ${toolMode === 'refocus' ? 'active' : ''}`}
          onClick={() => onToolModeChange('refocus')}
          title="点击画面设置聚焦中心，滚轮调倍率"
        >
          <Crosshair size={13} /> 点选重定焦
        </button>
        <button
          className={`studio-icon-btn ${toolMode === 'blur' ? 'active' : ''}`}
          onClick={() => onToolModeChange('blur')}
          title="框选敏感信息添加脱敏打码"
        >
          <EyeOff size={13} /> 框选打码
        </button>
        <button
          className={`studio-icon-btn ${toolMode === 'box' ? 'active' : ''}`}
          onClick={() => onToolModeChange('box')}
        >
          <Square size={13} /> 红框
        </button>
        <button
          className={`studio-icon-btn ${toolMode === 'arrow' ? 'active' : ''}`}
          onClick={() => onToolModeChange('arrow')}
        >
          <ArrowUpRight size={13} /> 箭头
        </button>

        <span style={{ width: 1, height: 16, background: 'var(--border-hover)' }} />

        <button
          className="studio-icon-btn"
          title="导出当前帧为带标注 PNG"
          onClick={() => {
            if (canvasRef.current) onExportPng(canvasRef.current.toDataURL('image/png'));
          }}
        >
          <Camera size={14} />
        </button>
        {onSetAsCover && (
          <button
            className="studio-icon-btn"
            title="将当前画面设为视频封面页与项目缩略图"
            onClick={() => {
              if (!canvasRef.current) return;
              const mainOutMs = Math.max(0, outputTimeMs - (timing.coverMs + timing.introMs));
              const mapped = mapper.outputToSource(mainOutMs);
              const srcMs = mapped
                ? Math.round(mapped.sourceMs)
                : Math.round((videoRef.current?.currentTime ?? 0) * 1000);
              onSetAsCover(canvasRef.current, srcMs);
            }}
          >
            <ImageIcon size={13} /> 设为封面
          </button>
        )}
      </div>
    </section>
  );
};

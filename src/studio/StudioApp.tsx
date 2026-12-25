import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  FileCode2,
  Film,
  Grid,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Video,
} from 'lucide-react';
import {
  applyIdleSpanDecision,
  autoGenerateCaptions,
  autoPolishZooms,
  DetectedIdleSpan,
  detectIdleSpans,
  parseNaturalLanguageCommand,
} from '../core/ai-editor-ops';
import { invalidateBrandAsset, preloadBrandAsset } from '../core/asset-cache';
import {
  formatRecordingWarningText,
  hasCriticalRecordingWarning,
} from '../core/recording-health';
import {
  clearAllRecordings,
  deleteDraftSession,
  deleteRecordingSession,
  getBrandAsset,
  getRecordingSession,
  getStorageQuotaInfo,
  listDraftSessions,
  listRecordingSessions,
  recoverDraftSession,
  saveBrandAsset,
  updateRecordingSessionThumbnail,
  updateRecordingSessionTitle,
} from '../core/storage';
import {
  AnnotationItem,
  createDefaultCoverPageStyle,
  createInitialEditProject,
  splitClipAtOutputTime,
  TimelineMapper,
} from '../shared/edit-project';
import {
  DraftSessionMeta,
  RecordingSessionMeta,
  RecordingSessionRecord,
} from '../shared/types';
import { GifCherryPickModal } from './components/GifCherryPickModal';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftRailDrawer, RailTab } from './components/LeftRailDrawer';
import { MultiTrackTimeline, StudioSelection } from './components/MultiTrackTimeline';
import { StageCanvas, StageToolMode } from './components/StageCanvas';
import { SetCoverBridgeOptions, useAiStudioBridge } from './hooks/useAiStudioBridge';
import {
  ExportFps,
  ExportMaxWidth,
  formatBytes,
  triggerBrowserDownload,
  useExportController,
} from './hooks/useExportController';
import { useProjectHistory } from './hooks/useProjectHistory';
import { useTimelinePlayback } from './hooks/useTimelinePlayback';

export const StudioApp: React.FC = () => {
  const [sessions, setSessions] = useState<RecordingSessionMeta[]>([]);
  const [drafts, setDrafts] = useState<DraftSessionMeta[]>([]);
  const [storageSummary, setStorageSummary] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<RecordingSessionRecord | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const [railTab, setRailTab] = useState<RailTab | null>('ai');
  const [selection, setSelection] = useState<StudioSelection>(null);
  const [toolMode, setToolMode] = useState<StageToolMode>('select');
  const [pendingIdleSpans, setPendingIdleSpans] = useState<DetectedIdleSpan[]>([]);
  const [protectCaptionsAndAudio, setProtectCaptionsAndAudio] = useState(true);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [showExportPopover, setShowExportPopover] = useState(false);
  const [showCherryPickModal, setShowCherryPickModal] = useState(false);
  const [dismissedHealthId, setDismissedHealthId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const toastTimerRef = useRef<number>(0);

  const flashStatus = useCallback((msg: string, durationMs = 3600) => {
    setStatusMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    if (durationMs > 0) {
      toastTimerRef.current = window.setTimeout(() => setStatusMessage(null), durationMs);
    }
  }, []);

  // Cleanup video ObjectURL on unmount to prevent memory leaks on long sessions
  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const {
    project,
    canUndo,
    canRedo,
    lastUndoLabel,
    lastRedoLabel,
    resetProject,
    commitProject,
    handleUndo,
    handleRedo,
  } = useProjectHistory(activeSession?.id ?? null, flashStatus);

  const {
    outputTimeMs,
    setOutputTimeMs,
    isPlaying,
    setIsPlaying,
    totalOutputMs,
    timing,
    seekOutput,
    flushPendingSeek,
    resetPlayback,
  } = useTimelinePlayback(videoRef, project);
  const leadInMs = timing.coverMs + timing.introMs;

  const refreshStorageStats = useCallback(async () => {
    const info = await getStorageQuotaInfo();
    if (info) {
      const pct = info.quotaBytes > 0 ? Math.round((info.usageBytes / info.quotaBytes) * 100) : 0;
      setStorageSummary(`${formatBytes(info.usageBytes)} (${pct}%)`);
    }
  }, []);

  const loadSessionRef = useRef<(id: string) => Promise<void>>(async () => {});

  const refreshSessions = useCallback(
    async (preferredId?: string) => {
      const [list, draftList] = await Promise.all([
        listRecordingSessions(),
        listDraftSessions().catch(() => [] as DraftSessionMeta[]),
      ]);
      setSessions(list);
      setDrafts(draftList);
      refreshStorageStats().catch(() => {});

      const targetId = preferredId || list[0]?.id;
      if (targetId) {
        await loadSessionRef.current(targetId);
      } else {
        setActiveSession(null);
        resetProject(null);
        setVideoUrl(null);
      }
    },
    [refreshStorageStats, resetProject]
  );

  const {
    exporting,
    exportProgress,
    exportDetail,
    exportMaxWidth,
    setExportMaxWidth,
    exportFps,
    setExportFps,
    autoWipeRawAfterExport,
    setAutoWipeRawAfterExport,
    gifPreviewUrl,
    gifSizeBytes,
    clearGifPreview,
    handleExportVideo,
    handleExportGif,
  } = useExportController({
    videoRef,
    activeSession,
    project,
    flashStatus,
    onSessionWiped: async () => {
      setShowExportPopover(false);
      await refreshSessions();
    },
  });

  const loadSession = useCallback(
    async (id: string) => {
      const rec = await getRecordingSession(id);
      if (!rec) return;
      clearGifPreview();

      const url = URL.createObjectURL(rec.videoBlob);
      const initialProject =
        rec.editProject ??
        createInitialEditProject({
          sessionId: rec.id,
          durationMs: rec.durationMs,
          events: rec.events,
          config: rec.config,
          viewportWidth: rec.viewportWidth,
          viewportHeight: rec.viewportHeight,
          isRawCapture: rec.isRawCapture ?? false,
        });

      resetProject(initialProject);
      resetPlayback();
      setActiveSession(rec);
      setTitleDraft(rec.title || rec.id);
      setEditingTitle(false);
      setVideoUrl(url);
      setSelection(null);
      setPendingIdleSpans([]);
      setShowCherryPickModal(false);
      setShowExportPopover(false);
      setStatusMessage(null);
    },
    [clearGifPreview, resetProject, resetPlayback]
  );

  loadSessionRef.current = loadSession;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    refreshSessions(params.get('session') || undefined);
  }, []);

  const makeThumbnailDataUrl = (source: HTMLCanvasElement | HTMLImageElement): string => {
    const srcW = source instanceof HTMLCanvasElement ? source.width : source.naturalWidth || source.width;
    const srcH = source instanceof HTMLCanvasElement ? source.height : source.naturalHeight || source.height;
    const maxW = 480;
    const scale = srcW > maxW ? maxW / srcW : 1;
    const w = Math.max(16, Math.round(srcW * scale));
    const h = Math.max(16, Math.round(srcH * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (ctx) ctx.drawImage(source, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  };

  const handleSetAsCover = useCallback(
    async (
      canvas: HTMLCanvasElement,
      sourceMs: number,
      opts?: SetCoverBridgeOptions
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!activeSession || !project) return { ok: false, error: 'No active session' };
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) return { ok: false, error: 'Failed to encode cover PNG' };
      const assetKey = `cover_${activeSession.id}_${Date.now().toString(36)}`;
      await saveBrandAsset(assetKey, blob);
      invalidateBrandAsset(assetKey);
      await preloadBrandAsset(assetKey);

      const thumbDataUrl = makeThumbnailDataUrl(canvas);
      await updateRecordingSessionThumbnail(activeSession.id, thumbDataUrl).catch(() => {});
      setActiveSession((prev) => (prev ? { ...prev, thumbnailDataUrl: thumbDataUrl } : prev));
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSession.id ? { ...s, thumbnailDataUrl: thumbDataUrl } : s))
      );

      commitProject(
        (prev) => {
          const base = prev.style.cover ?? createDefaultCoverPageStyle();
          return {
            ...prev,
            style: {
              ...prev.style,
              cover: {
                ...base,
                enabled: opts?.enabled ?? true,
                mode: opts?.mode ?? base.mode,
                durationMs: opts?.durationMs ?? base.durationMs,
                imageAssetKey: assetKey,
                sourceMs,
                ...(opts?.title !== undefined ? { title: opts.title } : {}),
                ...(opts?.subtitle !== undefined ? { subtitle: opts.subtitle } : {}),
                ...(opts?.badgeText !== undefined ? { badgeText: opts.badgeText } : {}),
                ...(opts?.showTitleOverlay !== undefined
                  ? { showTitleOverlay: opts.showTitleOverlay }
                  : opts?.title || opts?.subtitle
                    ? { showTitleOverlay: true }
                    : {}),
              },
            },
          };
        },
        '设为视频封面页'
      );
      flashStatus('已将当前画面设为视频封面页与项目缩略图');
      return { ok: true };
    },
    [activeSession, project, commitProject, flashStatus]
  );

  const handleCaptureCurrentCover = useCallback(
    async (opts?: SetCoverBridgeOptions): Promise<{ ok: boolean; error?: string }> => {
      if (!project) return { ok: false, error: 'No active project' };
      if (outputTimeMs < leadInMs || outputTimeMs >= leadInMs + timing.mainMs) {
        flashStatus('请将播放头移至主视频画面后再截取设为封面');
        return { ok: false, error: 'Playhead is outside main video range' };
      }
      const canvas = document.querySelector('.studio-stage canvas') as HTMLCanvasElement | null;
      if (!canvas || canvas.width === 0 || canvas.height === 0) {
        flashStatus('当前预览画面尚未就绪，请稍后再试');
        return { ok: false, error: 'Stage canvas not ready' };
      }
      const mapper = new TimelineMapper(project.clips);
      const mainOutMs = Math.max(0, outputTimeMs - leadInMs);
      const mapped = mapper.outputToSource(mainOutMs);
      const srcMs = mapped
        ? Math.round(mapped.sourceMs)
        : Math.round((videoRef.current?.currentTime ?? 0) * 1000);
      return await handleSetAsCover(canvas, srcMs, opts);
    },
    [project, outputTimeMs, leadInMs, timing.mainMs, handleSetAsCover, flashStatus]
  );

  const handleUploadCoverFile = useCallback(
    async (file: File) => {
      if (!activeSession || !project) return;
      const assetKey = `cover_${activeSession.id}_${Date.now().toString(36)}`;
      await saveBrandAsset(assetKey, file);
      invalidateBrandAsset(assetKey);
      await preloadBrandAsset(assetKey);

      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Invalid image'));
          el.src = url;
        });
        const thumbDataUrl = makeThumbnailDataUrl(img);
        await updateRecordingSessionThumbnail(activeSession.id, thumbDataUrl).catch(() => {});
        setActiveSession((prev) => (prev ? { ...prev, thumbnailDataUrl: thumbDataUrl } : prev));
        setSessions((prev) =>
          prev.map((s) =>
            s.id === activeSession.id ? { ...s, thumbnailDataUrl: thumbDataUrl } : s
          )
        );
      } catch {
        // Non-blocking thumbnail generation
      } finally {
        URL.revokeObjectURL(url);
      }

      commitProject(
        (prev) => {
          const base = prev.style.cover ?? createDefaultCoverPageStyle();
          return {
            ...prev,
            style: {
              ...prev.style,
              cover: {
                ...base,
                enabled: true,
                imageAssetKey: assetKey,
              },
            },
          };
        },
        '上传自定义视频封面'
      );
      flashStatus(`已上传封面图：${file.name}`);
    },
    [activeSession, project, commitProject, flashStatus]
  );

  const handleDownloadCoverPng = useCallback(async () => {
    if (!activeSession) return;
    const assetKey = project?.style.cover?.imageAssetKey;
    if (assetKey) {
      const blob = await getBrandAsset(assetKey).catch(() => null);
      if (blob) {
        const url = URL.createObjectURL(blob);
        triggerBrowserDownload(url, `${activeSession.id}-cover.png`);
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        flashStatus('已下载高清封面图 PNG');
        return;
      }
    }
    if (activeSession.thumbnailDataUrl) {
      triggerBrowserDownload(activeSession.thumbnailDataUrl, `${activeSession.id}-cover.jpg`);
      flashStatus('已下载项目封面缩略图');
    }
  }, [activeSession, project?.style.cover?.imageAssetKey, flashStatus]);

  useAiStudioBridge({
    project,
    activeSession,
    commitProject,
    handleUndo,
    handleRedo,
    handleExportVideo,
    handleExportGif,
    onCaptureCover: handleCaptureCurrentCover,
  });

  const handleSaveTitle = async () => {
    setEditingTitle(false);
    if (!activeSession) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === activeSession.title) {
      setTitleDraft(activeSession.title);
      return;
    }
    setActiveSession({ ...activeSession, title: trimmed });
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSession.id ? { ...s, title: trimmed } : s))
    );
    await updateRecordingSessionTitle(activeSession.id, trimmed).catch(() => {});
    flashStatus(`项目已重命名为「${trimmed}」`, 2200);
  };

  const handleRecoverDraft = useCallback(
    async (draftId: string) => {
      flashStatus('正在合并草稿分片并恢复录制...', 0);
      const recovered = await recoverDraftSession(draftId);
      if (!recovered) {
        flashStatus('草稿分片为空，已自动清理', 3000);
        await refreshSessions(activeSession?.id);
        return;
      }
      flashStatus(`已成功恢复异常中断录制「${recovered.title}」`, 4000);
      await refreshSessions(recovered.id);
    },
    [activeSession?.id, flashStatus, refreshSessions]
  );

  const handleDiscardDraft = useCallback(
    async (draftId: string) => {
      await deleteDraftSession(draftId);
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
      refreshStorageStats().catch(() => {});
      flashStatus('已清理未完成录制草稿', 2500);
    },
    [flashStatus, refreshStorageStats]
  );

  const handleClearAllSessions = useCallback(async () => {
    await clearAllRecordings();
    clearGifPreview();
    setActiveSession(null);
    resetProject(null);
    setVideoUrl(null);
    setSessions([]);
    setDrafts([]);
    refreshStorageStats().catch(() => {});
    flashStatus('已清空全部本地未打码原片、草稿与配音缓存', 4000);
  }, [clearGifPreview, resetProject, refreshStorageStats, flashStatus]);

  const handleUpdateBlockTiming = useCallback(
    (
      kind: 'zoom' | 'caption' | 'annotation',
      id: string,
      sourceStartMs: number,
      sourceEndMs: number
    ) => {
      commitProject(
        (prev) => {
          if (kind === 'zoom') {
            return {
              ...prev,
              zooms: prev.zooms.map((z) =>
                z.id === id
                  ? { ...z, startMs: sourceStartMs, endMs: sourceEndMs, aiGenerated: false }
                  : z
              ),
            };
          }
          if (kind === 'caption') {
            return {
              ...prev,
              captions: prev.captions.map((c) =>
                c.id === id
                  ? { ...c, startMs: sourceStartMs, endMs: sourceEndMs, aiGenerated: false }
                  : c
              ),
            };
          }
          return {
            ...prev,
            annotations: prev.annotations.map((a) =>
              a.id === id ? { ...a, startMs: sourceStartMs, endMs: sourceEndMs } : a
            ),
          };
        },
        kind === 'caption' ? '调整字幕时间' : kind === 'annotation' ? '调整打码时间' : '调整镜头时间'
      );
    },
    [commitProject]
  );

  const handleSplitAtPlayhead = useCallback(() => {
    if (!project) return;
    const mainOutputMs = outputTimeMs - leadInMs;
    if (mainOutputMs <= 0 || mainOutputMs >= timing.mainMs) {
      flashStatus('请将播放头移至主视频片段内再切断');
      return;
    }
    commitProject(
      (prev) => ({
        ...prev,
        clips: splitClipAtOutputTime(prev.clips, mainOutputMs),
      }),
      '在播放头切断片段'
    );
  }, [project, outputTimeMs, leadInMs, timing.mainMs, commitProject, flashStatus]);

  const handleDeleteSelected = useCallback(() => {
    if (!selection || !project) return;
    commitProject((prev) => {
      if (selection.kind === 'clip') {
        if (prev.clips.length <= 1) return prev;
        return { ...prev, clips: prev.clips.filter((c) => c.id !== selection.id) };
      }
      if (selection.kind === 'zoom') {
        return { ...prev, zooms: prev.zooms.filter((z) => z.id !== selection.id) };
      }
      if (selection.kind === 'caption') {
        return { ...prev, captions: prev.captions.filter((c) => c.id !== selection.id) };
      }
      if (selection.kind === 'annotation') {
        return { ...prev, annotations: prev.annotations.filter((a) => a.id !== selection.id) };
      }
      return prev;
    }, '删除选中轨道块');
    setSelection(null);
  }, [selection, project, commitProject]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        setShowExportPopover(false);
        setShowCherryPickModal(false);
        setToolMode('select');
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
        return;
      }
      if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, handleSplitAtPlayhead, handleDeleteSelected, setIsPlaying]);

  const handleDetectIdleSpans = useCallback(() => {
    if (!project || !activeSession) return;
    const spans = detectIdleSpans(project, activeSession.events, {
      minIdleMs: 3000,
      keepPaddingMs: 650,
      respectCaptionsAndAudio: protectCaptionsAndAudio,
    });
    setPendingIdleSpans(spans);
    if (spans.length === 0) {
      flashStatus(
        protectCaptionsAndAudio
          ? '当前视频节奏紧凑，未检测到可删空镜（已自动保护字幕与配音时段）'
          : '当前视频节奏紧凑，未检测到明显等待空镜'
      );
    } else {
      const sec = (spans.reduce((acc, s) => acc + s.durationMs, 0) / 1000).toFixed(1);
      flashStatus(`检测到 ${spans.length} 处空镜（共 ${sec}s），请在时间轴采纳或忽略`);
    }
  }, [project, activeSession, protectCaptionsAndAudio, flashStatus]);

  const handleAcceptIdleSpan = useCallback(
    (span: DetectedIdleSpan) => {
      commitProject(
        (prev) => applyIdleSpanDecision(prev, span, 'cut'),
        `删空镜 ${(span.durationMs / 1000).toFixed(1)}s`
      );
      setPendingIdleSpans((prev) => prev.filter((s) => s.id !== span.id));
    },
    [commitProject]
  );

  const handleAcceptAllIdle = useCallback(
    (mode: 'cut' | 'speedup') => {
      if (pendingIdleSpans.length === 0) return;
      commitProject(
        (prev) => {
          let next = prev;
          for (const span of pendingIdleSpans) {
            next = applyIdleSpanDecision(next, span, mode, 3.0);
          }
          return next;
        },
        mode === 'cut' ? '一键删除全部空镜' : '全部空镜 3x 加速'
      );
      setPendingIdleSpans([]);
      flashStatus(mode === 'cut' ? '已删除全部待删空镜' : '已将全部空镜设为 3x 加速');
    },
    [pendingIdleSpans, commitProject, flashStatus]
  );

  const handleRunNaturalLanguage = useCallback(
    (prompt: string) => {
      if (!project || !activeSession) return;
      const result = parseNaturalLanguageCommand(prompt, project, activeSession.events);
      if (!result) {
        flashStatus('暂未识别该指令，可尝试：剪掉前5秒、2倍速、删空镜、平滑镜头、生成字幕、9:16');
        return;
      }
      commitProject(() => result.project, `AI：${result.summary}`);
      flashStatus(`AI 已执行：${result.summary}`);
    },
    [project, activeSession, commitProject, flashStatus]
  );

  const addZoomAtPlayhead = useCallback(() => {
    if (!project) return;
    const mapper = new TimelineMapper(project.clips);
    const mainMs = Math.max(0, Math.min(timing.mainMs, outputTimeMs - leadInMs));
    const srcMs = mapper.outputToSource(mainMs)?.sourceMs ?? 0;
    const id = `zoom_${Date.now().toString(36)}`;
    commitProject(
      (prev) => ({
        ...prev,
        zooms: [
          ...prev.zooms,
          {
            id,
            startMs: Math.round(srcMs),
            endMs: Math.min(prev.sourceDurationMs, Math.round(srcMs + 1200)),
            normX: 0.5,
            normY: 0.5,
            scale: 1.8,
            springPreset: 'smooth',
            aiGenerated: false,
          },
        ],
      }),
      '添加镜头聚焦'
    );
    setSelection({ kind: 'zoom', id });
  }, [project, outputTimeMs, leadInMs, timing.mainMs, commitProject]);

  const addCaptionAtPlayhead = useCallback(() => {
    if (!project) return;
    const mapper = new TimelineMapper(project.clips);
    const mainMs = Math.max(0, Math.min(timing.mainMs, outputTimeMs - leadInMs));
    const srcMs = mapper.outputToSource(mainMs)?.sourceMs ?? 0;
    const id = `cap_${Date.now().toString(36)}`;
    commitProject(
      (prev) => ({
        ...prev,
        captions: [
          ...prev.captions,
          {
            id,
            startMs: Math.round(srcMs),
            endMs: Math.min(prev.sourceDurationMs, Math.round(srcMs + 2400)),
            text: '新步骤说明字幕',
            position: 'bottom',
            aiGenerated: false,
          },
        ],
      }),
      '添加步骤字幕'
    );
    setSelection({ kind: 'caption', id });
  }, [project, outputTimeMs, leadInMs, timing.mainMs, commitProject]);

  return (
    <div className="studio-root">
      {videoUrl && (
        <video
          ref={videoRef}
          src={videoUrl}
          muted
          playsInline
          preload="auto"
          style={{
            position: 'fixed',
            left: -9999,
            top: -9999,
            width: 2,
            height: 2,
            opacity: 0.001,
            pointerEvents: 'none',
          }}
          onLoadedData={() => setOutputTimeMs((t) => t)}
          onSeeked={flushPendingSeek}
        />
      )}

      {/* 44px Minimal Header Bar */}
      <header className="studio-header">
        <div className="row" style={{ gap: 8 }}>
          <div
            style={{
              width: 24,
              height: 24,
              borderRadius: 7,
              background: 'var(--accent-gradient)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 0 14px rgba(0, 210, 255, 0.35)',
            }}
          >
            <Sparkles size={14} color="#fff" />
          </div>
          <strong style={{ fontSize: 13.5, letterSpacing: '-0.01em' }}>Wosix Studio</strong>
          <span
            style={{
              fontSize: 10,
              padding: '1px 6px',
              borderRadius: 999,
              background: 'rgba(124, 92, 255, 0.16)',
              border: '1px solid rgba(124, 92, 255, 0.35)',
              color: '#c4b5fd',
              fontWeight: 600,
            }}
          >
            v2.2.2
          </span>
          <a
            href="https://github.com/jaychou8023/Wosix-Studio"
            target="_blank"
            rel="noopener noreferrer"
            title="觉得好用？去 GitHub 给 jaychou8023 点个 Star 支持一下！"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              marginLeft: 4,
              padding: '2px 8px',
              borderRadius: 999,
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#e2e8f0',
              fontSize: 11,
              fontWeight: 500,
              textDecoration: 'none',
              transition: 'background 0.15s ease, border-color 0.15s ease',
            }}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
            </svg>
            <span>jaychou8023</span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 2,
                padding: '0 5px',
                borderRadius: 999,
                background: 'rgba(250, 204, 21, 0.14)',
                border: '1px solid rgba(250, 204, 21, 0.35)',
                color: '#fde047',
                fontSize: 10,
                fontWeight: 600,
              }}
            >
              ★ Star
            </span>
          </a>
        </div>

        <div className="row" style={{ gap: 10, minWidth: 0 }}>
          {drafts.length > 0 && (
            <button
              className="studio-icon-btn"
              style={{
                padding: '3px 9px',
                fontSize: 11,
                background: 'rgba(245, 158, 11, 0.14)',
                borderColor: 'rgba(245, 158, 11, 0.45)',
                color: '#fbbf24',
              }}
              onClick={() => handleRecoverDraft(drafts[0].id)}
              title="检测到浏览器异常退出留下的录制分片，点击立即合并恢复"
            >
              <RotateCcw size={12} /> 恢复异常中断录制 ({drafts.length})
            </button>
          )}

          {activeSession && (
            <>
              {editingTitle ? (
                <input
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={handleSaveTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveTitle();
                    if (e.key === 'Escape') {
                      setTitleDraft(activeSession.title);
                      setEditingTitle(false);
                    }
                  }}
                  style={{
                    width: 240,
                    padding: '3px 8px',
                    fontSize: 12.5,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-active)',
                  }}
                />
              ) : (
                <span
                  onDoubleClick={() => {
                    setTitleDraft(activeSession.title || activeSession.id);
                    setEditingTitle(true);
                  }}
                  title="双击重命名项目"
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    cursor: 'text',
                    maxWidth: 260,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {activeSession.title || activeSession.id}
                </span>
              )}
              <span
                style={{
                  fontSize: 10.5,
                  fontFamily: 'monospace',
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                {activeSession.width}×{activeSession.height} · {activeSession.config?.fps ?? 30}fps
              </span>
            </>
          )}

          {statusMessage && (
            <span
              style={{
                fontSize: 11.5,
                padding: '3px 10px',
                borderRadius: 999,
                background: 'rgba(0, 210, 255, 0.14)',
                border: '1px solid rgba(0, 210, 255, 0.35)',
                color: '#7dd3fc',
                maxWidth: 340,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {statusMessage}
            </span>
          )}
        </div>

        <div className="row" style={{ gap: 6, position: 'relative' }}>
          <button
            className="studio-icon-btn"
            disabled={!canUndo}
            onClick={handleUndo}
            title={lastUndoLabel ? `撤销：${lastUndoLabel} (Cmd+Z)` : '撤销 (Cmd+Z)'}
          >
            <Undo2 size={15} />
          </button>
          <button
            className="studio-icon-btn"
            disabled={!canRedo}
            onClick={handleRedo}
            title={lastRedoLabel ? `重做：${lastRedoLabel} (Cmd+Shift+Z)` : '重做 (Cmd+Shift+Z)'}
          >
            <Redo2 size={15} />
          </button>

          <button
            className="studio-cta-btn"
            disabled={!activeSession || !project}
            onClick={() => setShowExportPopover((v) => !v)}
          >
            <Download size={14} />
            {exporting ? `导出中 ${exportProgress}%` : '导出成片'}
          </button>

          {showExportPopover && activeSession && project && (
            <div className="studio-export-popover">
              <div className="between" style={{ marginBottom: 10 }}>
                <strong style={{ fontSize: 13 }}>导出成片</strong>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  输出时长 {(totalOutputMs / 1000).toFixed(1)}s
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {/* Export Quality Selector (P1-7 Encoder Compatibility) */}
                <div className="between" style={{ fontSize: 11.5 }}>
                  <span style={{ color: 'var(--text-muted)' }}>导出清晰度</span>
                  <div className="row" style={{ gap: 4 }}>
                    {([2560, 1920, 1280] as ExportMaxWidth[]).map((w) => (
                      <button
                        key={w}
                        className={`studio-icon-btn ${exportMaxWidth === w ? 'active' : ''}`}
                        style={{ padding: '2px 7px', fontSize: 11 }}
                        onClick={() => setExportMaxWidth(w)}
                      >
                        {w === 2560 ? '2K' : w === 1920 ? '1080p' : '720p'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Export FPS Selector */}
                <div className="between" style={{ fontSize: 11.5 }}>
                  <span style={{ color: 'var(--text-muted)' }}>导出帧率</span>
                  <div className="row" style={{ gap: 4 }}>
                    {([24, 30, 60] as ExportFps[]).map((f) => (
                      <button
                        key={f}
                        className={`studio-icon-btn ${exportFps === f ? 'active' : ''}`}
                        style={{ padding: '2px 7px', fontSize: 11 }}
                        onClick={() => setExportFps(f)}
                      >
                        {f}fps
                      </button>
                    ))}
                  </div>
                </div>

                {/* Privacy Auto-Wipe Toggle (P0-2) */}
                <label
                  className="row"
                  style={{
                    gap: 6,
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    padding: '4px 6px',
                    borderRadius: 7,
                    background: 'var(--bg-elevated)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={autoWipeRawAfterExport}
                    onChange={(e) => setAutoWipeRawAfterExport(e.target.checked)}
                  />
                  导出成片后自动擦除未打码原片
                </label>

                <button
                  className="studio-cta-btn"
                  style={{ width: '100%', justifyContent: 'center', padding: '9px 12px' }}
                  disabled={exporting}
                  onClick={handleExportVideo}
                >
                  <Video size={14} /> 导出 MP4 / WebM 成片视频
                </button>

                <div className="grid-2">
                  <button
                    disabled={exporting}
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-hover)',
                      padding: '8px 10px',
                    }}
                    onClick={() => handleExportGif()}
                  >
                    <Download size={13} /> 快速 GIF
                  </button>
                  <button
                    disabled={exporting}
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-hover)',
                      padding: '8px 10px',
                    }}
                    onClick={() => {
                      setShowExportPopover(false);
                      setShowCherryPickModal(true);
                    }}
                  >
                    <Grid size={13} /> GIF 帧精选
                  </button>
                </div>

                <button
                  className="studio-icon-btn"
                  style={{ width: '100%', justifyContent: 'center', padding: '7px 10px' }}
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(project, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    triggerBrowserDownload(url, `${activeSession.id}-project.edl.json`);
                    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
                    flashStatus('已导出非破坏性 EDL 工程 JSON');
                  }}
                >
                  <FileCode2 size={13} /> 导出 EDL 工程文件 (.json)
                </button>
              </div>

              {exporting && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div className="between" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    <span>
                      {exportDetail?.phase === 'cover'
                        ? '正在生成封面帧...'
                        : exportDetail?.phase === 'intro'
                          ? '正在渲染片头...'
                          : exportDetail?.phase === 'outro'
                            ? '正在渲染片尾...'
                            : exportDetail?.phase === 'audio'
                              ? '正在混音编码...'
                              : exportDetail?.phase === 'mux'
                                ? '正在封装 MP4...'
                                : '正在渲染编码...'}
                    </span>
                    <span>
                      {exportProgress}%
                      {typeof exportDetail?.etaSec === 'number' && exportDetail.etaSec > 0
                        ? ` · 约 ${exportDetail.etaSec}s`
                        : ''}
                    </span>
                  </div>
                  <div
                    style={{
                      height: 4,
                      borderRadius: 999,
                      background: 'var(--bg-base)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${exportProgress}%`,
                        height: '100%',
                        background: 'var(--accent-gradient)',
                        transition: 'width 0.15s ease',
                      }}
                    />
                  </div>
                </div>
              )}

              {gifPreviewUrl && (
                <div
                  style={{
                    marginTop: 10,
                    paddingTop: 10,
                    borderTop: '1px solid var(--border-hairline)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <img
                    src={gifPreviewUrl}
                    alt="GIF"
                    style={{ width: 68, height: 42, objectFit: 'cover', borderRadius: 6 }}
                  />
                  <div style={{ flex: 1, fontSize: 11.5 }}>
                    <div>GIF 已就绪</div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                      {formatBytes(gifSizeBytes)}
                    </div>
                  </div>
                  <button
                    className="studio-icon-btn active"
                    onClick={() =>
                      triggerBrowserDownload(gifPreviewUrl, `${activeSession.id}-edited.gif`)
                    }
                  >
                    下载
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Middle 3-Column Workspace */}
      <div className="studio-middle">
        <LeftRailDrawer
          activeTab={railTab}
          onSelectTab={(tab) => setRailTab((prev) => (prev === tab ? null : tab))}
          sessions={sessions}
          drafts={drafts}
          storageSummary={storageSummary}
          activeSessionId={activeSession?.id ?? null}
          project={project}
          pendingIdleSpans={pendingIdleSpans}
          onLoadSession={loadSession}
          onDeleteSession={async (id) => {
            await deleteRecordingSession(id);
            await refreshSessions(activeSession?.id === id ? undefined : activeSession?.id);
          }}
          onClearAllSessions={handleClearAllSessions}
          onRecoverDraft={handleRecoverDraft}
          onDiscardDraft={handleDiscardDraft}
          protectCaptionsAndAudio={protectCaptionsAndAudio}
          onToggleProtectCaptionsAndAudio={setProtectCaptionsAndAudio}
          onDetectIdleSpans={handleDetectIdleSpans}
          onAcceptAllIdle={handleAcceptAllIdle}
          onClearIdleSpans={() => setPendingIdleSpans([])}
          onAutoPolishZooms={() => {
            commitProject((prev) => autoPolishZooms(prev), 'AI 平滑镜头节奏');
            flashStatus('已平滑合并抖动缩放镜头（人工精修段已保留）');
          }}
          onAutoGenerateCaptions={() => {
            if (!activeSession) return;
            commitProject(
              (prev) => autoGenerateCaptions(prev, activeSession.events),
              'AI 生成步骤字幕'
            );
            flashStatus('已根据交互轨迹生成步骤说明字幕');
          }}
          onStartBlurDraw={() => {
            setToolMode('blur');
            flashStatus('请在中间预览画布上拖拽框选敏感信息区域');
          }}
          onRunNaturalLanguage={handleRunNaturalLanguage}
          onAddZoom={addZoomAtPlayhead}
          onAddCaption={addCaptionAtPlayhead}
          onSelectBlock={(sel, sourceMs) => {
            setSelection(sel);
            if (typeof sourceMs === 'number' && project) {
              const out = new TimelineMapper(project.clips).sourceToOutput(sourceMs);
              if (out !== null) seekOutput(leadInMs + out);
            }
          }}
          currentOutputMs={Math.max(0, outputTimeMs - leadInMs)}
          onUpdateAudioClips={(nextClips, label) => {
            commitProject((prev) => ({ ...prev, audioClips: nextClips }), label);
          }}
          onSeekOutput={(ms) => seekOutput(leadInMs + ms)}
          onUpdateProject={commitProject}
          onClearSelection={() => setSelection(null)}
          coverPreviewDataUrl={activeSession?.thumbnailDataUrl ?? null}
          onCaptureCurrentCover={() => { void handleCaptureCurrentCover(); }}
          onUploadCoverFile={(file) => { void handleUploadCoverFile(file); }}
          onDownloadCoverPng={() => { void handleDownloadCoverPng(); }}
          onNotify={flashStatus}
        />

        {activeSession && project ? (
          <div style={{ position: 'relative', flex: 1, display: 'flex', minWidth: 0, minHeight: 0 }}>
            {(() => {
              const showHealthBanner =
                dismissedHealthId !== activeSession.id &&
                (hasCriticalRecordingWarning(activeSession.health) ||
                  (!activeSession.health &&
                    activeSession.durationMs >= 4000 &&
                    activeSession.events.length === 0 &&
                    (activeSession.cursorTrack?.length ?? 0) === 0));
              if (!showHealthBanner) return null;
              const warnSummary = activeSession.health?.warnings?.length
                ? activeSession.health.warnings.map(formatRecordingWarningText).join('；')
                : '本次录制未捕获任何交互事件与鼠标轨迹，请检查是否录错标签页或停留在登录页。';
              const motionNote = activeSession.health
                ? `（画面动态率 ${Math.round(activeSession.health.motionRatio * 100)}% · 交互 ${activeSession.health.eventCount} · 轨迹 ${activeSession.health.cursorSampleCount}）`
                : '';
              return (
                <div
                  style={{
                    position: 'absolute',
                    top: 10,
                    left: 16,
                    right: 316,
                    zIndex: 40,
                    padding: '8px 12px',
                    borderRadius: 9,
                    background: 'rgba(120, 53, 15, 0.92)',
                    border: '1px solid rgba(251, 191, 36, 0.65)',
                    color: '#fef3c7',
                    fontSize: 11.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                  }}
                >
                  <span>
                    <strong>录制异常提醒：</strong>
                    {warnSummary}
                    {motionNote}
                  </span>
                  <button
                    className="studio-icon-btn"
                    style={{ fontSize: 11, padding: '2px 8px', color: '#fde68a', flexShrink: 0 }}
                    onClick={() => setDismissedHealthId(activeSession.id)}
                  >
                    知道了
                  </button>
                </div>
              );
            })()}
            <StageCanvas
              videoRef={videoRef}
              session={activeSession}
              project={project}
              selection={selection}
              outputTimeMs={outputTimeMs}
              totalOutputMs={totalOutputMs}
              isPlaying={isPlaying}
              toolMode={toolMode}
              onToolModeChange={setToolMode}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onRefocusPoint={(nx, ny) => {
                const mapper = new TimelineMapper(project.clips);
                const mainMs = Math.max(0, Math.min(timing.mainMs, outputTimeMs - leadInMs));
                const srcMs = mapper.outputToSource(mainMs)?.sourceMs ?? 0;
                if (selection?.kind === 'zoom') {
                  commitProject(
                    (prev) => ({
                      ...prev,
                      zooms: prev.zooms.map((z) =>
                        z.id === selection.id
                          ? { ...z, normX: nx, normY: ny, aiGenerated: false }
                          : z
                      ),
                    }),
                    '重定聚焦中心'
                  );
                } else {
                  const id = `zoom_${Date.now().toString(36)}`;
                  commitProject(
                    (prev) => ({
                      ...prev,
                      zooms: [
                        ...prev.zooms,
                        {
                          id,
                          startMs: Math.round(srcMs),
                          endMs: Math.min(prev.sourceDurationMs, Math.round(srcMs + 1200)),
                          normX: nx,
                          normY: ny,
                          scale: 1.8,
                          springPreset: 'smooth',
                          aiGenerated: false,
                        },
                      ],
                    }),
                    '新增点选聚焦'
                  );
                  setSelection({ kind: 'zoom', id });
                }
                flashStatus('已更新聚焦中心，滚动鼠标滚轮可微调倍率');
              }}
              onAdjustZoomScale={(delta) => {
                if (selection?.kind !== 'zoom') return;
                commitProject(
                  (prev) => ({
                    ...prev,
                    zooms: prev.zooms.map((z) =>
                      z.id === selection.id
                        ? {
                            ...z,
                            scale: Math.min(3.0, Math.max(1.1, Number((z.scale + delta).toFixed(2)))),
                            aiGenerated: false,
                          }
                        : z
                    ),
                  }),
                  '滚轮调节聚焦倍率'
                );
              }}
              onCreateAnnotationRect={(type, rect) => {
                const mapper = new TimelineMapper(project.clips);
                const mainMs = Math.max(0, Math.min(timing.mainMs, outputTimeMs - leadInMs));
                const srcMs = mapper.outputToSource(mainMs)?.sourceMs ?? 0;
                const id = `ann_${Date.now().toString(36)}`;
                commitProject(
                  (prev) => ({
                    ...prev,
                    annotations: [
                      ...prev.annotations,
                      {
                        id,
                        type,
                        startMs: Math.round(srcMs),
                        endMs: Math.min(
                          prev.sourceDurationMs,
                          Math.round(srcMs + (type === 'blur' ? 4000 : 2200))
                        ),
                        normRect: rect,
                        blurPx: type === 'blur' ? 16 : undefined,
                        color: '#f43f5e',
                        label: type === 'blur' ? '脱敏打码' : type === 'box' ? '重点标注' : '',
                      },
                    ],
                  }),
                  type === 'blur' ? '添加脱敏打码' : '添加画面标注'
                );
                setSelection({ kind: 'annotation', id });
                setToolMode('select');
              }}
              onUpdateAnnotation={(id: string, patch: Partial<AnnotationItem>) => {
                commitProject(
                  (prev) => ({
                    ...prev,
                    annotations: prev.annotations.map((a) =>
                      a.id === id ? { ...a, ...patch } : a
                    ),
                  }),
                  '调整标注属性'
                );
              }}
              onDeleteAnnotation={(id: string) => {
                commitProject(
                  (prev) => ({
                    ...prev,
                    annotations: prev.annotations.filter((a) => a.id !== id),
                  }),
                  '删除标注'
                );
                if (selection?.kind === 'annotation' && selection.id === id) {
                  setSelection(null);
                }
              }}
              onExportPng={(dataUrl) => {
                triggerBrowserDownload(dataUrl, `${activeSession.id}-frame.png`);
                flashStatus('已导出当前帧高清 PNG');
              }}
              onSetAsCover={(canvas, srcMs) => {
                void handleSetAsCover(canvas, srcMs);
              }}
            />

            <InspectorPanel
              project={project}
              selection={selection}
              onClearSelection={() => setSelection(null)}
              onUpdateProject={commitProject}
            />
          </div>
        ) : (
          <div
            className="studio-stage"
            style={{ flex: 1, flexDirection: 'column', gap: 12, color: 'var(--text-muted)' }}
          >
            <Film size={44} style={{ opacity: 0.35 }} />
            <div style={{ fontSize: 13.5 }}>暂无选中的演示录制</div>
            <div style={{ fontSize: 11.5 }}>在左侧「媒体」中选择历史录制，或通过扩展弹窗发起新录制</div>
          </div>
        )}
      </div>

      {/* Bottom Full-Width NLE Multi-Track Timeline */}
      {activeSession && project && (
        <MultiTrackTimeline
          videoRef={videoRef}
          sessionId={activeSession.id}
          events={activeSession.events}
          project={project}
          outputTimeMs={outputTimeMs}
          selection={selection}
          pendingIdleSpans={pendingIdleSpans}
          onSelect={setSelection}
          onSeekOutput={seekOutput}
          onScrubStart={() => setIsPlaying(false)}
          onUpdateBlockTiming={handleUpdateBlockTiming}
          onSplitAtPlayhead={handleSplitAtPlayhead}
          onDeleteSelected={handleDeleteSelected}
          onAcceptIdleSpan={handleAcceptIdleSpan}
          onIgnoreIdleSpan={(id) =>
            setPendingIdleSpans((prev) => prev.filter((s) => s.id !== id))
          }
          onFocusPackaging={() => {
            setSelection(null);
            setRailTab('style');
          }}
        />
      )}

      {/* Independent Frosted-Glass GIF Cherry-Pick Modal */}
      {activeSession && project && (
        <GifCherryPickModal
          open={showCherryPickModal}
          videoRef={videoRef}
          session={activeSession}
          project={project}
          exporting={exporting}
          exportProgress={exportProgress}
          gifPreviewUrl={gifPreviewUrl}
          gifSizeBytes={gifSizeBytes}
          onClose={() => setShowCherryPickModal(false)}
          onExportFrames={(opts) => handleExportGif(opts)}
          onDownloadGif={() => {
            if (gifPreviewUrl) {
              triggerBrowserDownload(gifPreviewUrl, `${activeSession.id}-cherry-pick.gif`);
            }
          }}
        />
      )}
    </div>
  );
};

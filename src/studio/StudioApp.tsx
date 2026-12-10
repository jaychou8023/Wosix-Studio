import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileCode2,
  Film,
  Grid,
  Redo2,
  Sparkles,
  Undo2,
  Video,
} from 'lucide-react';
import {
  addPrivacyBlur,
  applyIdleSpanDecision,
  applyProjectPatch,
  autoGenerateCaptions,
  autoPolishZooms,
  autoTrimIdle,
  DetectedIdleSpan,
  detectIdleSpans,
  parseNaturalLanguageCommand,
  ProjectPatch,
} from '../core/ai-editor-ops';
import {
  deleteRecordingSession,
  getRecordingSession,
  listRecordingSessions,
  loadTtsConfig,
  saveAudioBlob,
  saveRecordingSession,
  saveTtsConfig,
  updateRecordingSessionProject,
} from '../core/storage';
import { AudioTrackMixer } from '../core/audio-mixer';
import { listVoices, synthesizeSpeech } from '../core/tts-client';
import { exportProjectToGif, exportProjectToVideo } from '../core/video-exporter';
import {
  AnnotationItem,
  AudioClip,
  createInitialEditProject,
  EditProject,
  HistoryStack,
  splitClipAtOutputTime,
  TimelineMapper,
  TtsConfig,
} from '../shared/edit-project';
import {
  DEFAULT_GIF_OPTIONS,
  GifExportOptions,
  NormRect,
  RecordingSessionMeta,
  RecordingSessionRecord,
} from '../shared/types';
import { GifCherryPickModal } from './components/GifCherryPickModal';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftRailDrawer, RailTab } from './components/LeftRailDrawer';
import { MultiTrackTimeline, StudioSelection } from './components/MultiTrackTimeline';
import { StageCanvas, StageToolMode } from './components/StageCanvas';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const StudioApp: React.FC = () => {
  const [sessions, setSessions] = useState<RecordingSessionMeta[]>([]);
  const [activeSession, setActiveSession] = useState<RecordingSessionRecord | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [project, setProject] = useState<EditProject | null>(null);

  const [railTab, setRailTab] = useState<RailTab | null>('ai');
  const [selection, setSelection] = useState<StudioSelection>(null);
  const [toolMode, setToolMode] = useState<StageToolMode>('select');
  const [outputTimeMs, setOutputTimeMs] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const [pendingIdleSpans, setPendingIdleSpans] = useState<DetectedIdleSpan[]>([]);
  const [undoLabels, setUndoLabels] = useState<string[]>([]);
  const [redoLabels, setRedoLabels] = useState<string[]>([]);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const [showExportPopover, setShowExportPopover] = useState(false);
  const [showCherryPickModal, setShowCherryPickModal] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [gifPreviewUrl, setGifPreviewUrl] = useState<string | null>(null);
  const [gifSizeBytes, setGifSizeBytes] = useState<number>(0);

  const historyRef = useRef<HistoryStack<EditProject> | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioMixerRef = useRef<AudioTrackMixer | null>(null);
  const playLoopRef = useRef<number>(0);
  const toastTimerRef = useRef<number>(0);

  useEffect(() => {
    const mixer = new AudioTrackMixer();
    audioMixerRef.current = mixer;
    return () => {
      mixer.dispose();
      audioMixerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const mixer = audioMixerRef.current;
    if (!mixer) return;
    if (isPlaying && project?.audioClips?.length) {
      mixer.startPlayback(project.audioClips, outputTimeMs).catch(() => {});
    } else {
      mixer.stopAll();
    }
  }, [isPlaying, project?.audioClips]);

  const flashStatus = useCallback((msg: string, durationMs = 3600) => {
    setStatusMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    if (durationMs > 0) {
      toastTimerRef.current = window.setTimeout(() => setStatusMessage(null), durationMs);
    }
  }, []);

  const totalOutputMs = useMemo(() => {
    if (!project) return 0;
    return new TimelineMapper(project.clips).getTotalOutputDurationMs();
  }, [project]);

  const commitProject = useCallback(
    (updater: (prev: EditProject) => EditProject, actionLabel = '编辑工程') => {
      setProject((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        if (historyRef.current) {
          historyRef.current.push(next);
        } else {
          historyRef.current = new HistoryStack(next);
        }
        if (activeSession) {
          updateRecordingSessionProject(activeSession.id, next).catch(() => {});
        }
        return next;
      });
      setUndoLabels((prev) => [...prev.slice(-39), actionLabel]);
      setRedoLabels([]);
    },
    [activeSession]
  );

  const handleUndo = useCallback(() => {
    if (!historyRef.current?.canUndo) return;
    const prev = historyRef.current.undo();
    setProject(prev);
    setUndoLabels((labels) => {
      const last = labels[labels.length - 1];
      if (last) {
        setRedoLabels((r) => [...r, last]);
        flashStatus(`已撤销：${last}`, 2000);
      }
      return labels.slice(0, -1);
    });
    if (activeSession) {
      updateRecordingSessionProject(activeSession.id, prev).catch(() => {});
    }
  }, [activeSession, flashStatus]);

  const handleRedo = useCallback(() => {
    if (!historyRef.current?.canRedo) return;
    const next = historyRef.current.redo();
    setProject(next);
    setRedoLabels((labels) => {
      const last = labels[labels.length - 1];
      if (last) {
        setUndoLabels((u) => [...u, last]);
        flashStatus(`已重做：${last}`, 2000);
      }
      return labels.slice(0, -1);
    });
    if (activeSession) {
      updateRecordingSessionProject(activeSession.id, next).catch(() => {});
    }
  }, [activeSession, flashStatus]);

  const loadSession = async (id: string) => {
    const rec = await getRecordingSession(id);
    if (!rec) return;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (gifPreviewUrl) URL.revokeObjectURL(gifPreviewUrl);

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

    historyRef.current = new HistoryStack(initialProject);
    setActiveSession(rec);
    setTitleDraft(rec.title || rec.id);
    setEditingTitle(false);
    setVideoUrl(url);
    setProject(initialProject);
    setSelection(null);
    setPendingIdleSpans([]);
    setUndoLabels([]);
    setRedoLabels([]);
    setOutputTimeMs(0);
    setIsPlaying(false);
    setShowCherryPickModal(false);
    setShowExportPopover(false);
    setGifPreviewUrl(null);
    setGifSizeBytes(0);
    setStatusMessage(null);
  };

  const refreshSessions = async (preferredId?: string) => {
    const list = await listRecordingSessions();
    setSessions(list);
    const targetId = preferredId || activeSession?.id || list[0]?.id;
    if (targetId) {
      await loadSession(targetId);
    } else {
      setActiveSession(null);
      setProject(null);
      setVideoUrl(null);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    refreshSessions(params.get('session') || undefined);
  }, []);

  const handleSaveTitle = async () => {
    setEditingTitle(false);
    if (!activeSession) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === activeSession.title) {
      setTitleDraft(activeSession.title);
      return;
    }
    const updated: RecordingSessionRecord = { ...activeSession, title: trimmed };
    setActiveSession(updated);
    setSessions((prev) =>
      prev.map((s) => (s.id === updated.id ? { ...s, title: trimmed } : s))
    );
    await saveRecordingSession(updated).catch(() => {});
    flashStatus(`项目已重命名为「${trimmed}」`, 2200);
  };

  const timelineMapper = useMemo(
    () => (project ? new TimelineMapper(project.clips) : null),
    [project]
  );
  const pendingSeekSecRef = useRef<number | null>(null);

  // Serialized non-blocking seek scheduler: never interrupts an in-flight decode
  const scheduleVideoSeek = useCallback((targetSec: number) => {
    const video = videoRef.current;
    if (!video || video.readyState < 1) return;
    if (video.seeking) {
      pendingSeekSecRef.current = targetSec;
      return;
    }
    if (Math.abs(video.currentTime - targetSec) > 0.012) {
      video.currentTime = targetSec;
    }
  }, []);

  const flushPendingSeek = useCallback(() => {
    const video = videoRef.current;
    const nextSec = pendingSeekSecRef.current;
    pendingSeekSecRef.current = null;
    if (!video || nextSec === null) return;
    if (Math.abs(video.currentTime - nextSec) > 0.012) {
      video.currentTime = nextSec;
    }
  }, []);

  const seekOutput = useCallback(
    (outMs: number) => {
      if (!timelineMapper) return;
      const total = timelineMapper.getTotalOutputDurationMs();
      const clamped = Math.min(total, Math.max(0, outMs));
      setOutputTimeMs(clamped);
      const mapped = timelineMapper.outputToSource(clamped);
      if (mapped) {
        scheduleVideoSeek(mapped.sourceMs / 1000);
      }
    },
    [timelineMapper, scheduleVideoSeek]
  );

  const handleUpdateBlockTiming = useCallback(
    (
      kind: 'zoom' | 'caption' | 'annotation',
      id: string,
      sourceStartMs: number,
      sourceEndMs: number
    ) => {
      commitProject((prev) => {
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
      }, kind === 'caption' ? '调整字幕时间' : kind === 'annotation' ? '调整打码时间' : '调整镜头时间');
    },
    [commitProject]
  );

  // Playback loop synchronized with TimelineMapper
  useEffect(() => {
    if (!isPlaying || !project || !videoRef.current) return;
    const video = videoRef.current;
    const mapper = new TimelineMapper(project.clips);
    const totalOut = mapper.getTotalOutputDurationMs();
    let lastPerf = performance.now();
    let currentOut = outputTimeMs;

    const mappedInit = mapper.outputToSource(currentOut);
    if (mappedInit) {
      video.playbackRate = mappedInit.clip.speed;
      video.currentTime = mappedInit.sourceMs / 1000;
    }
    video.play().catch(() => {});

    const tick = (now: number) => {
      const dt = Math.min(100, now - lastPerf);
      lastPerf = now;
      currentOut += dt;

      if (currentOut >= totalOut) {
        setOutputTimeMs(0);
        setIsPlaying(false);
        video.pause();
        return;
      }

      const mapped = mapper.outputToSource(currentOut);
      if (mapped) {
        if (Math.abs(video.playbackRate - mapped.clip.speed) > 0.05) {
          video.playbackRate = mapped.clip.speed;
        }
        const expectedSec = mapped.sourceMs / 1000;
        if (Math.abs(video.currentTime - expectedSec) > 0.14) {
          video.currentTime = expectedSec;
        }
      }

      setOutputTimeMs(currentOut);
      playLoopRef.current = requestAnimationFrame(tick);
    };

    playLoopRef.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(playLoopRef.current);
      video.pause();
    };
  }, [isPlaying, project]);

  const handleSplitAtPlayhead = useCallback(() => {
    if (!project) return;
    commitProject(
      (prev) => ({
        ...prev,
        clips: splitClipAtOutputTime(prev.clips, outputTimeMs),
      }),
      '在播放头切断片段'
    );
  }, [project, outputTimeMs, commitProject]);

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
  }, [handleUndo, handleRedo, handleSplitAtPlayhead, handleDeleteSelected]);

  const downloadUrl = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleExportVideo = useCallback(async () => {
    if (!videoRef.current || !activeSession || !project) return;
    setExporting(true);
    setExportProgress(0);
    const t0 = performance.now();
    flashStatus('正在使用硬件加速渲染成片视频...', 0);
    try {
      const { blob, mimeType, engine } = await exportProjectToVideo({
        video: videoRef.current,
        session: activeSession,
        project,
        fps: 30,
        format: 'auto',
        onProgress: setExportProgress,
      });
      const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const url = URL.createObjectURL(blob);
      downloadUrl(url, `${activeSession.id}-edited.${ext}`);
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      const engineTag = engine === 'webcodecs' ? 'WebCodecs 硬编' : '顺播模式';
      flashStatus(`成片已导出（${engineTag} · ${elapsedSec}s · ${formatBytes(blob.size)}）`, 5000);
    } catch (err) {
      flashStatus(`视频导出失败：${err instanceof Error ? err.message : String(err)}`, 5000);
    } finally {
      setExporting(false);
    }
  }, [activeSession, project, flashStatus]);

  const handleExportGif = useCallback(
    async (customOpts?: Partial<GifExportOptions>) => {
      if (!videoRef.current || !activeSession || !project) return;
      setExporting(true);
      setExportProgress(0);
      flashStatus('正在渲染并编码高清 256 色 GIF...', 0);
      try {
        const blob = await exportProjectToGif({
          video: videoRef.current,
          session: activeSession,
          project,
          options: {
            ...DEFAULT_GIF_OPTIONS,
            mode: 'range',
            fps: 10,
            width: 800,
            ...customOpts,
          },
          onProgress: setExportProgress,
        });
        if (gifPreviewUrl) URL.revokeObjectURL(gifPreviewUrl);
        const url = URL.createObjectURL(blob);
        setGifPreviewUrl(url);
        setGifSizeBytes(blob.size);
        flashStatus(`高清 GIF 合成完成（${formatBytes(blob.size)}）`, 4500);
      } catch (err) {
        flashStatus(`GIF 导出失败：${err instanceof Error ? err.message : String(err)}`, 5000);
      } finally {
        setExporting(false);
      }
    },
    [activeSession, project, gifPreviewUrl, flashStatus]
  );

  // AI Copilot "Preview First, Accept/Ignore" Idle Detection
  const handleDetectIdleSpans = useCallback(() => {
    if (!project || !activeSession) return;
    const spans = detectIdleSpans(project, activeSession.events, {
      minIdleMs: 1800,
      keepPaddingMs: 450,
    });
    setPendingIdleSpans(spans);
    if (spans.length === 0) {
      flashStatus('当前视频节奏紧凑，未检测到明显等待空镜');
    } else {
      const sec = (spans.reduce((acc, s) => acc + s.durationMs, 0) / 1000).toFixed(1);
      flashStatus(`检测到 ${spans.length} 处空镜（共 ${sec}s），请在时间轴采纳或忽略`);
    }
  }, [project, activeSession, flashStatus]);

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
      commitProject((prev) => {
        let next = prev;
        for (const span of pendingIdleSpans) {
          next = applyIdleSpanDecision(next, span, mode, 3.0);
        }
        return next;
      }, mode === 'cut' ? '一键删除全部空镜' : '全部空镜 3x 加速');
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

  // Expose AI-Native Studio Protocol on window.__EGO_STUDIO__
  useEffect(() => {
    const studioApi = {
      version: '2.0.0',
      getProject: () => project,
      applyPatch: (patch: ProjectPatch) => {
        commitProject((prev) => applyProjectPatch(prev, patch), 'AI Patch');
        return { ok: true };
      },
      undo: () => {
        handleUndo();
        return { ok: true };
      },
      redo: () => {
        handleRedo();
        return { ok: true };
      },
      autoTrimIdle: (opts?: Parameters<typeof autoTrimIdle>[2]) => {
        if (!activeSession) return { ok: false, error: 'No active session' };
        commitProject((prev) => autoTrimIdle(prev, activeSession.events, opts), 'AI 删空镜');
        return { ok: true };
      },
      autoPolishZooms: (opts?: Parameters<typeof autoPolishZooms>[1]) => {
        commitProject((prev) => autoPolishZooms(prev, opts), 'AI 平滑镜头');
        return { ok: true };
      },
      autoGenerateCaptions: () => {
        if (!activeSession) return { ok: false, error: 'No active session' };
        commitProject((prev) => autoGenerateCaptions(prev, activeSession.events), 'AI 生成字幕');
        return { ok: true };
      },
      addPrivacyBlur: (normRect: NormRect, opts?: Parameters<typeof addPrivacyBlur>[2]) => {
        commitProject((prev) => addPrivacyBlur(prev, normRect, opts), 'AI 脱敏打码');
        return { ok: true };
      },
      exportProject: async (opts?: { format?: 'mp4' | 'webm' | 'gif' }) => {
        if (opts?.format === 'gif') {
          await handleExportGif();
        } else {
          await handleExportVideo();
        }
        return { ok: true };
      },
      configureTts: async (partial: Partial<TtsConfig>) => {
        const next = await saveTtsConfig(partial);
        return { ok: true, config: { ...next, apiKey: next.apiKey ? '***' : '' } };
      },
      listVoices: async () => {
        const cfg = await loadTtsConfig();
        return await listVoices(cfg);
      },
      generateVoiceover: async (opts?: {
        voice?: string;
        fromCaptions?: boolean;
        items?: Array<{ startMs: number; text: string }>;
      }) => {
        if (!project) return { ok: false, error: 'No active project' };
        const cfg = await loadTtsConfig();
        const voice = opts?.voice || cfg.defaultVoice || 'voice_01';
        const mapper = new TimelineMapper(project.clips);

        const queue: Array<{ startMs: number; text: string; captionId?: string }> =
          opts?.items && opts.items.length > 0
            ? opts.items.map((it) => ({ startMs: it.startMs, text: it.text }))
            : project.captions.map((c) => ({
                startMs: mapper.sourceToOutput(c.startMs) ?? 0,
                text: c.text,
                captionId: c.id,
              }));

        if (!queue.length) {
          return { ok: false, error: 'No captions or items provided for voiceover' };
        }

        const generated: AudioClip[] = [];
        let prevEndMs = 0;
        for (let i = 0; i < queue.length; i++) {
          const item = queue[i];
          const res = await synthesizeSpeech(cfg, { input: item.text, voice });
          const id = `aud_ai_${Date.now().toString(36)}_${i}`;
          const blobKey = `audio_${project.sessionId}_${id}`;
          await saveAudioBlob(blobKey, res.blob);
          const startMs = Math.max(prevEndMs + 120, Math.round(item.startMs));
          prevEndMs = startMs + res.durationMs;
          generated.push({
            id,
            startMs,
            durationMs: res.durationMs,
            text: item.text,
            voice,
            audioBlobKey: blobKey,
            volume: 1.0,
            peaks: res.peaks,
            linkedCaptionId: item.captionId,
            aiGenerated: true,
          });
        }

        commitProject((prev) => ({ ...prev, audioClips: generated }), `AI 自动配音 (${generated.length}条)`);
        return { ok: true, count: generated.length, clips: generated };
      },
    };
    (window as unknown as Record<string, unknown>).__EGO_STUDIO__ = studioApi;
  }, [project, activeSession, commitProject, handleUndo, handleRedo, handleExportVideo, handleExportGif]);

  const addZoomAtPlayhead = useCallback(() => {
    if (!project) return;
    const mapper = new TimelineMapper(project.clips);
    const srcMs = mapper.outputToSource(outputTimeMs)?.sourceMs ?? 0;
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
  }, [project, outputTimeMs, commitProject]);

  const addCaptionAtPlayhead = useCallback(() => {
    if (!project) return;
    const mapper = new TimelineMapper(project.clips);
    const srcMs = mapper.outputToSource(outputTimeMs)?.sourceMs ?? 0;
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
  }, [project, outputTimeMs, commitProject]);

  const lastUndoLabel = undoLabels[undoLabels.length - 1];
  const lastRedoLabel = redoLabels[redoLabels.length - 1];

  return (
    <div className="studio-root">
      {/* Hidden video element driving deterministic Canvas rendering */}
      {videoUrl && (
        <video
          ref={videoRef}
          src={videoUrl}
          muted
          playsInline
          preload="auto"
          style={{ display: 'none' }}
          onLoadedData={() => setOutputTimeMs((t) => t)}
          onSeeked={flushPendingSeek}
        />
      )}

      {/* 44px Minimal Header Bar */}
      <header className="studio-header">
        {/* Left: Brand Logo */}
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
            2.0
          </span>
        </div>

        {/* Center: Double-Click Editable Title + Spec Micro-Badge + Toast */}
        <div className="row" style={{ gap: 10, minWidth: 0 }}>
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
                    maxWidth: 280,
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
                maxWidth: 320,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {statusMessage}
            </span>
          )}
        </div>

        {/* Right: Undo/Redo + Single Gradient CTA "导出成片" */}
        <div className="row" style={{ gap: 6, position: 'relative' }}>
          <button
            className="studio-icon-btn"
            disabled={!historyRef.current?.canUndo}
            onClick={handleUndo}
            title={lastUndoLabel ? `撤销：${lastUndoLabel} (Cmd+Z)` : '撤销 (Cmd+Z)'}
          >
            <Undo2 size={15} />
          </button>
          <button
            className="studio-icon-btn"
            disabled={!historyRef.current?.canRedo}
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

          {/* Export Popover */}
          {showExportPopover && activeSession && project && (
            <div className="studio-export-popover">
              <div className="between" style={{ marginBottom: 10 }}>
                <strong style={{ fontSize: 13 }}>导出成片</strong>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  输出时长 {(totalOutputMs / 1000).toFixed(1)}s
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
                    downloadUrl(url, `${activeSession.id}-project.edl.json`);
                    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
                    flashStatus('已导出非破坏性 EDL 工程 JSON');
                  }}
                >
                  <FileCode2 size={13} /> 导出 EDL 工程文件 (.json)
                </button>
              </div>

              {exporting && (
                <div style={{ marginTop: 10 }}>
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
                    onClick={() => downloadUrl(gifPreviewUrl, `${activeSession.id}-edited.gif`)}
                  >
                    下载
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Middle 3-Column Workspace: Left Rail+Drawer | Cinema Stage | Right Inspector */}
      <div className="studio-middle">
        <LeftRailDrawer
          activeTab={railTab}
          onSelectTab={(tab) => setRailTab((prev) => (prev === tab ? null : tab))}
          sessions={sessions}
          activeSessionId={activeSession?.id ?? null}
          project={project}
          pendingIdleSpans={pendingIdleSpans}
          onLoadSession={loadSession}
          onDeleteSession={async (id) => {
            await deleteRecordingSession(id);
            await refreshSessions(activeSession?.id === id ? undefined : activeSession?.id);
          }}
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
              if (out !== null) seekOutput(out);
            }
          }}
          currentOutputMs={outputTimeMs}
          onUpdateAudioClips={(nextClips, label) => {
            commitProject((prev) => ({ ...prev, audioClips: nextClips }), label);
          }}
          onSeekOutput={seekOutput}
          onNotify={flashStatus}
        />

        {activeSession && project ? (
          <>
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
                const srcMs = mapper.outputToSource(outputTimeMs)?.sourceMs ?? 0;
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
                const srcMs = mapper.outputToSource(outputTimeMs)?.sourceMs ?? 0;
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
                downloadUrl(dataUrl, `${activeSession.id}-frame.png`);
                flashStatus('已导出当前帧高清 PNG');
              }}
            />

            <InspectorPanel
              project={project}
              selection={selection}
              onClearSelection={() => setSelection(null)}
              onUpdateProject={commitProject}
            />
          </>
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
            if (gifPreviewUrl) downloadUrl(gifPreviewUrl, `${activeSession.id}-cherry-pick.gif`);
          }}
        />
      )}
    </div>
  );
};

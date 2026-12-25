import { useEffect, useRef } from 'react';
import {
  addPrivacyBlur,
  applyProjectPatch,
  autoGenerateCaptions,
  autoPolishZooms,
  autoTrimIdle,
  ProjectPatch,
} from '../../core/ai-editor-ops';
import { loadTtsConfig, saveAudioBlob, saveTtsConfig } from '../../core/storage';
import {
  createSpeechClipData,
  listVoices,
  switchTtsProvider,
  updateTtsProviderField,
} from '../../core/tts-client';
import {
  alignClipsAndAudioForVoiceover,
  prepareVoiceoverQueue,
  SynthesizedVoiceoverInput,
} from '../../core/voiceover-sync';
import {
  AudioClip,
  CoverPageStyle,
  createDefaultCoverPageStyle,
  EditProject,
  TtsConfig,
  TtsProvider,
} from '../../shared/edit-project';
import { NormRect, RecordingSessionRecord } from '../../shared/types';

export interface VoiceoverJobOptions {
  provider?: TtsProvider;
  voice?: string;
  speed?: number;
  fromCaptions?: boolean;
  autoFitVideo?: boolean;
  items?: Array<{ startMs: number; text: string }>;
}

export interface VoiceoverJobStatus {
  jobId: string | null;
  status: 'idle' | 'running' | 'done' | 'error';
  completed: number;
  total: number;
  currentText: string;
  clips: AudioClip[];
  error?: string;
}

export interface SetCoverBridgeOptions {
  enabled?: boolean;
  mode?: CoverPageStyle['mode'];
  durationMs?: number;
  title?: string;
  subtitle?: string;
  badgeText?: string;
  showTitleOverlay?: boolean;
  captureCurrent?: boolean;
}

export function useAiStudioBridge(params: {
  project: EditProject | null;
  activeSession: RecordingSessionRecord | null;
  commitProject: (updater: (prev: EditProject) => EditProject, actionLabel?: string) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleExportVideo: () => Promise<void>;
  handleExportGif: () => Promise<void>;
  onCaptureCover?: (opts?: SetCoverBridgeOptions) => Promise<{ ok: boolean; error?: string }>;
}) {
  const {
    project,
    activeSession,
    commitProject,
    handleUndo,
    handleRedo,
    handleExportVideo,
    handleExportGif,
    onCaptureCover,
  } = params;

  const projectRef = useRef<EditProject | null>(project);
  const sessionRef = useRef<RecordingSessionRecord | null>(activeSession);
  const jobRef = useRef<VoiceoverJobStatus>({
    jobId: null,
    status: 'idle',
    completed: 0,
    total: 0,
    currentText: '',
    clips: [],
  });

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  useEffect(() => {
    sessionRef.current = activeSession;
  }, [activeSession]);

  useEffect(() => {
    const commitAndSync = (
      updater: (prev: EditProject) => EditProject,
      actionLabel?: string
    ) => {
      if (projectRef.current) {
        projectRef.current = updater(projectRef.current);
      }
      commitProject(updater, actionLabel);
    };

    const runVoiceoverPipeline = async (
      jobId: string,
      opts?: VoiceoverJobOptions
    ): Promise<VoiceoverJobStatus> => {
      const currentProject = projectRef.current;
      if (!currentProject) {
        const failed: VoiceoverJobStatus = {
          jobId,
          status: 'error',
          completed: 0,
          total: 0,
          currentText: '',
          clips: [],
          error: 'No active project',
        };
        jobRef.current = failed;
        return failed;
      }

      let cfg = await loadTtsConfig();
      if (opts?.provider) {
        cfg = switchTtsProvider(cfg, opts.provider);
      }
      const voice = opts?.voice || cfg.defaultVoice || 'voice_01';
      const autoFitVideo = opts?.autoFitVideo !== false;
      const baseProject: EditProject = {
        ...currentProject,
        clips: currentProject.clips.map((c) => ({ ...c, holdEndMs: undefined })),
      };
      const queue = prepareVoiceoverQueue(baseProject, { items: opts?.items });

      if (!queue.length) {
        const failed: VoiceoverJobStatus = {
          jobId,
          status: 'error',
          completed: 0,
          total: 0,
          currentText: '',
          clips: [],
          error: 'No captions or items provided for voiceover',
        };
        jobRef.current = failed;
        return failed;
      }

      const synthesized: SynthesizedVoiceoverInput[] = [];
      let latestClips: AudioClip[] = [];

      jobRef.current = {
        jobId,
        status: 'running',
        completed: 0,
        total: queue.length,
        currentText: queue[0].text,
        clips: [],
      };

      try {
        for (let i = 0; i < queue.length; i++) {
          const item = queue[i];
          jobRef.current = {
            ...jobRef.current,
            completed: i,
            currentText: item.text,
          };

          const res = await createSpeechClipData(cfg, {
            input: item.text,
            voice,
            speed: opts?.speed ?? cfg.speed,
          });
          const id = `aud_ai_${Date.now().toString(36)}_${i}`;
          let blobKey = '';
          if (res.mode === 'audio') {
            blobKey = `audio_${currentProject.sessionId}_${id}`;
            await saveAudioBlob(blobKey, res.blob);
          }
          synthesized.push({
            id,
            sourceMs: item.sourceMs,
            targetOutputMs: item.outputStartMs,
            durationMs: res.durationMs,
            text: item.text,
            voice: res.voice,
            audioBlobKey: blobKey,
            volume: 1.0,
            peaks: res.peaks,
            linkedCaptionId: item.captionId,
            aiGenerated: true,
            provider: res.provider,
            browserPreview: res.mode === 'browser-preview' ? true : undefined,
          });

          const aligned = alignClipsAndAudioForVoiceover(baseProject, synthesized, autoFitVideo);
          latestClips = aligned.audioClips;

          // Incrementally persist after every clip so timeouts/refreshes never lose progress
          commitAndSync(
            (prev) => ({
              ...prev,
              clips: autoFitVideo ? aligned.clips : prev.clips,
              audioClips: aligned.audioClips,
            }),
            `AI 自动配音 (${aligned.audioClips.length}/${queue.length})`
          );
          jobRef.current = {
            jobId,
            status: 'running',
            completed: i + 1,
            total: queue.length,
            currentText: item.text,
            clips: [...latestClips],
          };
        }

        const done: VoiceoverJobStatus = {
          jobId,
          status: 'done',
          completed: latestClips.length,
          total: queue.length,
          currentText: '',
          clips: [...latestClips],
        };
        jobRef.current = done;
        return done;
      } catch (err) {
        const failed: VoiceoverJobStatus = {
          jobId,
          status: 'error',
          completed: latestClips.length,
          total: queue.length,
          currentText: '',
          clips: [...latestClips],
          error: err instanceof Error ? err.message : String(err),
        };
        jobRef.current = failed;
        return failed;
      }
    };

    const studioApi = {
      version: '2.2.2',
      help: () => ({
        name: 'Wosix Studio 2.2.2 Editor API',
        version: '2.2.2',
        methods: {
          'help()': 'Return this self-describing API schema.',
          'getProject()': 'Return current declarative EditProject (clips, zooms, captions, annotations, audioClips, style).',
          'getSessionHealth()': 'Return RecordingHealth diagnostics (motionRatio, eventCount, cursorSampleCount, visitedUrls, warnings).',
          'applyPatch(patch)': 'Patch clips/zooms(shotId)/captions/annotations/style (aspectRatio, background wallpaperId/blurPx/dimOpacity, cover, windowChrome, shadow, introCard, outroCard, camera3d { enabled, preset, transitionMode, transitionMs, focusMode, motionVariety, motionSeed, rotateX/Y/Z, perspective, dofStrength, vignette, fullBleed, dynamicFollow }, watermarkText).',
          'setCover(opts?)': 'Capture current frame as video cover page or configure cover ({ enabled, mode: "poster-frame" | "intro-backdrop", durationMs, title, subtitle, showBadge, captureCurrent }).',
          'autoTrimIdle(opts?)': 'Cut or speed up long idle spans ({ minIdleMs, keepPaddingMs, respectCaptionsAndAudio, mode: "cut" | "speedup", idleSpeed }).',
          'autoPolishZooms(opts?)': 'Smooth and merge jittery zoom segments ({ maxScale, minGapMs, springPreset }).',
          'autoGenerateCaptions()': 'Generate step captions from captured interaction events.',
          'addPrivacyBlur(normRect, opts?)': 'Add privacy blur annotation ({ x, y, width, height }, { startMs, endMs, blurPx }).',
          'configureTts(partial)': 'Configure TTS provider ("openai" | "edge" | "browser" | "indextts2"), baseUrl, apiKey, model, defaultVoice, speed, responseFormat.',
          'listVoices()': 'List available voices for the active TTS provider.',
          'startVoiceoverJob(opts?)': 'Start non-blocking incremental voiceover job; returns { ok, jobId, total, status }.',
          'getVoiceoverJobStatus(jobId?)': 'Poll async voiceover job progress ({ status, completed, total, currentText, clips, error? }).',
          'generateVoiceover(opts?)': 'Synchronous wrapper over the incremental voiceover pipeline (for short 1-2 item queues).',
          'undo() / redo()': 'Undo or redo the latest EditProject mutation.',
          'exportProject(opts?)': 'Export final composition ({ format: "mp4" | "webm" | "gif" }).',
        },
        wallpapers: [
          'obsidian-silk',
          'aurora-glass',
          'warm-dune',
          'alpine-mist',
          'emerald-mesh',
          'titanium-studio',
        ],
        ttsProviders: ['openai', 'edge', 'browser', 'indextts2'],
      }),
      getProject: () => projectRef.current,
      getSessionHealth: () => sessionRef.current?.health ?? null,
      applyPatch: (patch: ProjectPatch) => {
        commitAndSync((prev) => applyProjectPatch(prev, patch), 'AI Patch');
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
        const sess = sessionRef.current;
        if (!sess) return { ok: false, error: 'No active session' };
        commitAndSync((prev) => autoTrimIdle(prev, sess.events, opts), 'AI 删空镜');
        return { ok: true };
      },
      autoPolishZooms: (opts?: Parameters<typeof autoPolishZooms>[1]) => {
        commitAndSync((prev) => autoPolishZooms(prev, opts), 'AI 平滑镜头');
        return { ok: true };
      },
      autoGenerateCaptions: () => {
        const sess = sessionRef.current;
        if (!sess) return { ok: false, error: 'No active session' };
        commitAndSync((prev) => autoGenerateCaptions(prev, sess.events), 'AI 生成字幕');
        return { ok: true };
      },
      addPrivacyBlur: (normRect: NormRect, opts?: Parameters<typeof addPrivacyBlur>[2]) => {
        commitAndSync((prev) => addPrivacyBlur(prev, normRect, opts), 'AI 脱敏打码');
        return { ok: true };
      },
      setCover: async (opts?: SetCoverBridgeOptions) => {
        if (!projectRef.current) return { ok: false, error: 'No active project' };
        if (opts?.enabled === false) {
          commitAndSync((prev) => ({
            ...prev,
            style: {
              ...prev.style,
              cover: {
                ...(prev.style.cover ?? createDefaultCoverPageStyle()),
                enabled: false,
              },
            },
          }), '关闭视频封面页');
          return { ok: true };
        }
        const shouldCapture =
          opts?.captureCurrent === true ||
          (opts?.captureCurrent !== false && !projectRef.current.style.cover?.imageAssetKey);
        if (shouldCapture && onCaptureCover) {
          return await onCaptureCover(opts);
        }
        commitAndSync((prev) => {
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
        }, '更新视频封面页');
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
        let cfg = await loadTtsConfig();
        if (partial.provider) {
          cfg = switchTtsProvider(cfg, partial.provider);
        }
        const { provider: _ignoredProvider, profiles: _ignoredProfiles, ...fieldPatch } = partial;
        const merged = updateTtsProviderField(cfg, fieldPatch);
        const next = await saveTtsConfig(merged);
        return { ok: true, config: { ...next, apiKey: next.apiKey ? '***' : '' } };
      },
      listVoices: async () => {
        const cfg = await loadTtsConfig();
        return await listVoices(cfg);
      },
      /**
       * Non-blocking async voiceover job starter (safe under ego-browser 15s evaluate limit).
       * Poll getVoiceoverJobStatus() until status === 'done' or 'error'.
       */
      startVoiceoverJob: (opts?: VoiceoverJobOptions) => {
        if (!projectRef.current) return { ok: false, error: 'No active project' };
        if (jobRef.current.status === 'running') {
          return { ok: false, error: 'Voiceover job already running', job: jobRef.current };
        }
        const total = prepareVoiceoverQueue(projectRef.current, { items: opts?.items }).length;
        if (total === 0) {
          return { ok: false, error: 'No captions or items provided for voiceover' };
        }
        const jobId = `vo_job_${Date.now().toString(36)}`;
        void runVoiceoverPipeline(jobId, opts);
        return { ok: true, jobId, total, status: 'running' as const };
      },
      getVoiceoverJobStatus: (jobId?: string) => {
        if (jobId && jobRef.current.jobId && jobRef.current.jobId !== jobId) {
          return { ok: false, error: `Unknown jobId: ${jobId}`, currentJobId: jobRef.current.jobId };
        }
        return { ok: true, ...jobRef.current };
      },
      generateVoiceover: async (opts?: VoiceoverJobOptions) => {
        const jobId = `vo_sync_${Date.now().toString(36)}`;
        const result = await runVoiceoverPipeline(jobId, opts);
        if (result.status === 'error') {
          return { ok: false, error: result.error, count: result.completed, clips: result.clips };
        }
        return { ok: true, count: result.completed, clips: result.clips };
      },
    };
    (window as unknown as Record<string, unknown>).__EGO_STUDIO__ = studioApi;
  }, [
    commitProject,
    handleUndo,
    handleRedo,
    handleExportVideo,
    handleExportGif,
    onCaptureCover,
  ]);
}

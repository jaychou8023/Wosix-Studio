import { useEffect } from 'react';
import {
  addPrivacyBlur,
  applyProjectPatch,
  autoGenerateCaptions,
  autoPolishZooms,
  autoTrimIdle,
  ProjectPatch,
} from '../../core/ai-editor-ops';
import { loadTtsConfig, saveAudioBlob, saveTtsConfig } from '../../core/storage';
import { createSpeechClipData, listVoices, switchTtsProvider } from '../../core/tts-client';
import {
  AudioClip,
  EditProject,
  TimelineMapper,
  TtsConfig,
  TtsProvider,
} from '../../shared/edit-project';
import { NormRect, RecordingSessionRecord } from '../../shared/types';

export function useAiStudioBridge(params: {
  project: EditProject | null;
  activeSession: RecordingSessionRecord | null;
  commitProject: (updater: (prev: EditProject) => EditProject, actionLabel?: string) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleExportVideo: () => Promise<void>;
  handleExportGif: () => Promise<void>;
}) {
  const {
    project,
    activeSession,
    commitProject,
    handleUndo,
    handleRedo,
    handleExportVideo,
    handleExportGif,
  } = params;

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
        provider?: TtsProvider;
        voice?: string;
        speed?: number;
        fromCaptions?: boolean;
        items?: Array<{ startMs: number; text: string }>;
      }) => {
        if (!project) return { ok: false, error: 'No active project' };
        let cfg = await loadTtsConfig();
        if (opts?.provider) {
          cfg = switchTtsProvider(cfg, opts.provider);
        }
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
          const res = await createSpeechClipData(cfg, {
            input: item.text,
            voice,
            speed: opts?.speed ?? cfg.speed,
          });
          const id = `aud_ai_${Date.now().toString(36)}_${i}`;
          let blobKey = '';
          if (res.mode === 'audio') {
            blobKey = `audio_${project.sessionId}_${id}`;
            await saveAudioBlob(blobKey, res.blob);
          }
          const startMs = Math.max(prevEndMs + 120, Math.round(item.startMs));
          prevEndMs = startMs + res.durationMs;
          generated.push({
            id,
            startMs,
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
        }

        commitProject(
          (prev) => ({ ...prev, audioClips: generated }),
          `AI 自动配音 (${generated.length}条)`
        );
        return { ok: true, count: generated.length, clips: generated };
      },
    };
    (window as unknown as Record<string, unknown>).__EGO_STUDIO__ = studioApi;
  }, [
    project,
    activeSession,
    commitProject,
    handleUndo,
    handleRedo,
    handleExportVideo,
    handleExportGif,
  ]);
}

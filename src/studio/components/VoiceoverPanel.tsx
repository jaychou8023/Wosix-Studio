import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  createSpeechClipData,
  deleteClonedVoice,
  encodePcmToWav,
  fetchVoiceSampleBlob,
  isBrowserTtsAvailable,
  listBrowserVoices,
  listVoices,
  resolveTtsProvider,
  speakBrowserText,
  stopBrowserSpeech,
  switchTtsProvider,
  TTS_PROVIDER_META,
  TTS_PROVIDER_ORDER,
  updateTtsProviderField,
  uploadClonedVoice,
} from '../../core/tts-client';
import {
  deleteAudioBlob,
  getAudioBlob,
  loadTtsConfig,
  saveAudioBlob,
  saveTtsConfig,
} from '../../core/storage';
import {
  alignClipsAndAudioForVoiceover,
  prepareVoiceoverQueue,
  SynthesizedVoiceoverInput,
} from '../../core/voiceover-sync';
import {
  AudioClip,
  DEFAULT_TTS_CONFIG,
  EditProject,
  TimelineMapper,
  TtsConfig,
  TtsProvider,
  TtsProviderProfile,
  TtsResponseFormat,
} from '../../shared/edit-project';

interface VoiceoverPanelProps {
  project: EditProject | null;
  currentOutputMs: number;
  onUpdateAudioClips: (nextClips: AudioClip[], undoLabel: string) => void;
  onUpdateProject?: (updater: (prev: EditProject) => EditProject, label?: string) => void;
  onSeekOutput: (outputMs: number) => void;
  onNotify: (msg: string) => void;
}

const SAMPLE_PREVIEW_TEXT = '你好，这是 Wosix Studio 语音预览示例。';

export const VoiceoverPanel: React.FC<VoiceoverPanelProps> = ({
  project,
  currentOutputMs,
  onUpdateAudioClips,
  onUpdateProject,
  onSeekOutput,
  onNotify,
}) => {
  const [ttsConfig, setTtsConfig] = useState<TtsConfig>(DEFAULT_TTS_CONFIG);
  const [voices, setVoices] = useState<string[]>(['voice_01']);
  const [builtinVoices, setBuiltinVoices] = useState<string[]>(['voice_01']);
  const [browserVoiceLabels, setBrowserVoiceLabels] = useState<Map<string, string>>(new Map());
  const [loadingVoices, setLoadingVoices] = useState(false);

  // Voice cloning state (IndexTTS2 only)
  const [showCloneBox, setShowCloneBox] = useState(false);
  const [cloneName, setCloneName] = useState('');
  const [cloning, setCloning] = useState(false);
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [micSeconds, setMicSeconds] = useState(0);

  // Synthesis state
  const [singleText, setSingleText] = useState('');
  const [synthesizing, setSynthesizing] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [autoFitVideo, setAutoFitVideo] = useState(true);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const micStateRef = useRef<{
    stream: MediaStream;
    ctx: AudioContext;
    processor: ScriptProcessorNode;
    chunks: Float32Array[];
    timer: number;
  } | null>(null);

  const activeProvider: TtsProvider = resolveTtsProvider(ttsConfig);
  const providerMeta = TTS_PROVIDER_META[activeProvider];
  const presetLabelMap = new Map<string, string>(
    providerMeta.presetVoices.map((item) => [item.id, item.label])
  );

  const syncVoicesForConfig = async (cfg: TtsConfig, notifyResult = false) => {
    const provider = resolveTtsProvider(cfg);
    if (provider === 'browser') {
      const list = listBrowserVoices();
      const ids = list.map((v) => v.id);
      const labels = new Map<string, string>();
      for (const v of list) labels.set(v.id, v.label);
      setBrowserVoiceLabels(labels);
      setVoices(ids);
      setBuiltinVoices(ids);
      if (notifyResult) {
        onNotify(
          ids.length > 0
            ? `已加载 ${ids.length} 个本机系统语音`
            : '当前环境未检测到可用系统语音，将使用浏览器默认音色'
        );
      }
      return;
    }

    const res = await listVoices(cfg);
    setVoices(res.voices);
    setBuiltinVoices(res.builtin);
    if (notifyResult) {
      if (res.fallback) {
        onNotify(
          `未连上远端 /v1/voices，已加载 ${TTS_PROVIDER_META[provider].label} 内置预设音色 (${res.voices.length})`
        );
      } else {
        onNotify(`已连接 ${TTS_PROVIDER_META[provider].label}，获取到 ${res.voices.length} 个可用音色`);
      }
    }
  };

  useEffect(() => {
    loadTtsConfig().then((cfg) => {
      setTtsConfig(cfg);
      const provider = resolveTtsProvider(cfg);
      if (provider === 'browser') {
        syncVoicesForConfig(cfg).catch(() => {});
      } else if (provider === 'openai' || provider === 'edge') {
        const presets = TTS_PROVIDER_META[provider].presetVoices.map((v) => v.id);
        setVoices(presets);
        setBuiltinVoices(presets);
      } else if (cfg.baseUrl && cfg.apiKey) {
        syncVoicesForConfig(cfg).catch(() => {});
      }
    });

    if (isBrowserTtsAvailable()) {
      const handleVoicesChanged = () => {
        setTtsConfig((current) => {
          if (resolveTtsProvider(current) === 'browser') {
            const list = listBrowserVoices();
            const labels = new Map<string, string>();
            for (const v of list) labels.set(v.id, v.label);
            setBrowserVoiceLabels(labels);
            setVoices(list.map((v) => v.id));
            setBuiltinVoices(list.map((v) => v.id));
          }
          return current;
        });
      };
      window.speechSynthesis.addEventListener?.('voiceschanged', handleVoicesChanged);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', handleVoicesChanged);
        stopBrowserSpeech();
      };
    }
    return undefined;
  }, []);

  const persistConfig = async (next: TtsConfig) => {
    setTtsConfig(next);
    await saveTtsConfig(next);
  };

  const updateField = async (partial: Partial<TtsProviderProfile>) => {
    const next = updateTtsProviderField(ttsConfig, partial);
    await persistConfig(next);
  };

  const handleSwitchProvider = async (nextProvider: TtsProvider) => {
    stopBrowserSpeech();
    setShowCloneBox(false);
    const next = switchTtsProvider(ttsConfig, nextProvider);
    await persistConfig(next);

    if (nextProvider === 'browser') {
      syncVoicesForConfig(next).catch(() => {});
    } else if (nextProvider === 'openai' || nextProvider === 'edge') {
      const presets = TTS_PROVIDER_META[nextProvider].presetVoices.map((v) => v.id);
      setVoices(presets);
      setBuiltinVoices(presets);
    } else {
      setVoices(['voice_01']);
      setBuiltinVoices(['voice_01']);
      if (next.baseUrl && next.apiKey) {
        syncVoicesForConfig(next).catch(() => {});
      }
    }
  };

  const handleRefreshVoices = async () => {
    setLoadingVoices(true);
    try {
      await syncVoicesForConfig(ttsConfig, true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '连接 TTS 服务失败');
    } finally {
      setLoadingVoices(false);
    }
  };

  const playBlobPreview = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    audio.play().catch(() => {});
  };

  const handlePreviewVoice = async (voiceName: string) => {
    if (activeProvider === 'browser') {
      const utter = speakBrowserText(SAMPLE_PREVIEW_TEXT, voiceName, ttsConfig.speed ?? 1.0);
      if (!utter) onNotify('当前浏览器不支持 speechSynthesis 朗读');
      return;
    }

    if (activeProvider === 'indextts2') {
      try {
        const blob = await fetchVoiceSampleBlob(ttsConfig, voiceName);
        playBlobPreview(blob);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '试听音色失败');
      }
      return;
    }

    setSynthesizing(true);
    try {
      const res = await createSpeechClipData(ttsConfig, {
        input: SAMPLE_PREVIEW_TEXT,
        voice: voiceName,
        speed: ttsConfig.speed ?? 1.0,
      });
      if (res.mode === 'audio') {
        playBlobPreview(res.blob);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '试听音色失败');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleDeleteVoice = async (voiceName: string) => {
    try {
      await deleteClonedVoice(ttsConfig, voiceName);
      onNotify(`已删除自定义音色「${voiceName}」`);
      await handleRefreshVoices();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除音色失败');
    }
  };

  const handleUploadCloneFile = async (file: Blob, filename: string) => {
    const targetName = cloneName.trim() || `voice_${Date.now().toString(36).slice(-4)}`;
    setCloning(true);
    try {
      const res = await uploadClonedVoice(ttsConfig, {
        name: targetName,
        file,
        filename,
      });
      await updateField({ defaultVoice: res.name });
      setCloneName('');
      setShowCloneBox(false);
      onNotify(`声音克隆成功！新音色「${res.name}」已就绪`);
      await handleRefreshVoices();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '声音克隆失败');
    } finally {
      setCloning(false);
    }
  };

  const startMicRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];

      processor.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(ctx.destination);

      const started = Date.now();
      const timer = window.setInterval(() => {
        setMicSeconds(Math.floor((Date.now() - started) / 1000));
      }, 250);

      micStateRef.current = { stream, ctx, processor, chunks, timer };
      setMicSeconds(0);
      setIsRecordingMic(true);
    } catch (err) {
      onNotify(`无法打开麦克风：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const stopMicAndClone = async () => {
    const state = micStateRef.current;
    if (!state) return;
    micStateRef.current = null;
    window.clearInterval(state.timer);
    state.processor.disconnect();
    state.stream.getTracks().forEach((t) => t.stop());
    const sampleRate = state.ctx.sampleRate;
    await state.ctx.close().catch(() => {});
    setIsRecordingMic(false);

    const totalLen = state.chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of state.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const wavBlob = encodePcmToWav(merged, sampleRate);
    await handleUploadCloneFile(wavBlob, `${cloneName.trim() || 'mic_clone'}.wav`);
  };

  const handleSynthesizeSingle = async () => {
    if (!project || !singleText.trim()) return;
    const text = singleText.trim();
    setSynthesizing(true);
    try {
      const res = await createSpeechClipData(ttsConfig, {
        input: text,
        voice: ttsConfig.defaultVoice,
        speed: ttsConfig.speed ?? 1.0,
      });
      const id = `aud_${Date.now().toString(36)}`;
      let blobKey = '';

      if (res.mode === 'audio') {
        blobKey = `audio_${project.sessionId}_${id}`;
        await saveAudioBlob(blobKey, res.blob);
      }

      const newClip: AudioClip = {
        id,
        startMs: Math.round(currentOutputMs),
        durationMs: res.durationMs,
        text,
        voice: res.voice,
        audioBlobKey: blobKey,
        volume: 1.0,
        peaks: res.peaks,
        provider: res.provider,
        browserPreview: res.mode === 'browser-preview' ? true : undefined,
      };
      const nextClips = [...(project.audioClips ?? []), newClip].sort(
        (a, b) => a.startMs - b.startMs
      );
      onUpdateAudioClips(nextClips, '插入单条 AI 配音');
      setSingleText('');

      if (res.mode === 'audio') {
        playBlobPreview(res.blob);
        onNotify(`配音已生成 (${(res.durationMs / 1000).toFixed(1)}s) 并插入配音轨`);
      } else {
        speakBrowserText(text, res.voice, ttsConfig.speed ?? 1.0);
        onNotify(
          `已插入浏览器原生预览片段 (约 ${(res.durationMs / 1000).toFixed(1)}s)，仅实时预览不混入导出`
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '语音合成失败');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleBatchFromCaptions = async () => {
    if (!project) return;
    const baseProject: EditProject = {
      ...project,
      clips: project.clips.map((c) => ({ ...c, holdEndMs: undefined })),
    };
    const queue = prepareVoiceoverQueue(baseProject);
    if (!queue.length) {
      onNotify('当前没有可配音的有效字幕，请先在「字幕」或「AI精剪」中生成');
      return;
    }
    setSynthesizing(true);
    try {
      const synthesized: SynthesizedVoiceoverInput[] = [];

      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        setBatchProgress(`正在生成 ${i + 1} / ${queue.length} ...`);
        const res = await createSpeechClipData(ttsConfig, {
          input: item.text,
          voice: ttsConfig.defaultVoice,
          speed: ttsConfig.speed ?? 1.0,
        });
        const id = `aud_cap_${Date.now().toString(36)}_${i}`;
        let blobKey = '';

        if (res.mode === 'audio') {
          blobKey = `audio_${project.sessionId}_${id}`;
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
      }

      const aligned = alignClipsAndAudioForVoiceover(baseProject, synthesized, autoFitVideo);
      if (autoFitVideo && onUpdateProject) {
        onUpdateProject(
          (prev) => ({
            ...prev,
            clips: aligned.clips,
            audioClips: aligned.audioClips,
          }),
          `按字幕批量生成 ${aligned.audioClips.length} 条配音（自动画面定格对齐）`
        );
      } else {
        onUpdateAudioClips(aligned.audioClips, `按字幕批量生成 ${aligned.audioClips.length} 条配音`);
      }

      const holdSuffix =
        autoFitVideo && aligned.totalHoldAddedMs > 0
          ? `，已自动定格延展画面 +${(aligned.totalHoldAddedMs / 1000).toFixed(1)}s`
          : '';
      if (activeProvider === 'browser') {
        onNotify(
          `已生成 ${aligned.audioClips.length} 条浏览器原生预览朗读${holdSuffix}（仅预览，导出 MP4 不混入）`
        );
      } else {
        onNotify(`已完成 ${aligned.audioClips.length} 条字幕语音合成${holdSuffix}`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '批量配音失败');
    } finally {
      setSynthesizing(false);
      setBatchProgress(null);
    }
  };

  const handlePlayClip = async (clip: AudioClip) => {
    if (clip.browserPreview || !clip.audioBlobKey) {
      speakBrowserText(clip.text, clip.voice, ttsConfig.speed ?? 1.0);
    } else {
      const blob = await getAudioBlob(clip.audioBlobKey);
      if (blob) playBlobPreview(blob);
    }
    onSeekOutput(clip.startMs);
  };

  const handleRemoveClip = async (clip: AudioClip) => {
    if (!project) return;
    if (clip.audioBlobKey) {
      await deleteAudioBlob(clip.audioBlobKey).catch(() => {});
    }
    const next = (project.audioClips ?? []).filter((c) => c.id !== clip.id);
    onUpdateAudioClips(next, '删除配音片段');
  };

  const audioClips = project?.audioClips ?? [];
  const hasBrowserPreviewClips = audioClips.some((c) => c.browserPreview);
  const currentSpeed = ttsConfig.speed ?? 1.0;
  const cleanQueueCount = project ? prepareVoiceoverQueue(project).length : 0;
  const totalVideoMs = project ? new TimelineMapper(project.clips).getTotalOutputDurationMs() : 0;
  const voiceEndMs = audioClips.reduce((m, c) => Math.max(m, c.startMs + c.durationMs), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Engine Switcher */}
      <div className="ego-card" style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 10 }}>
        <div className="between">
          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#e2e8f0' }}>TTS 语音引擎</span>
          <span
            style={{
              fontSize: 9.5,
              padding: '1px 5px',
              borderRadius: 999,
              background:
                activeProvider === 'browser'
                  ? 'rgba(251, 191, 36, 0.16)'
                  : 'rgba(16, 185, 129, 0.16)',
              color: activeProvider === 'browser' ? '#fbbf24' : '#34d399',
            }}
          >
            {providerMeta.badge}
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 5 }}>
          {TTS_PROVIDER_ORDER.map((id) => {
            const meta = TTS_PROVIDER_META[id];
            const active = activeProvider === id;
            return (
              <button
                key={id}
                onClick={() => handleSwitchProvider(id)}
                style={{
                  fontSize: 11,
                  padding: '6px 6px',
                  borderRadius: 6,
                  background: active ? 'rgba(16, 185, 129, 0.18)' : 'rgba(255,255,255,0.03)',
                  border: active
                    ? '1px solid rgba(16, 185, 129, 0.55)'
                    : '1px solid rgba(255,255,255,0.08)',
                  color: active ? '#ecfdf5' : '#cbd5e1',
                  fontWeight: active ? 600 : 400,
                }}
              >
                {meta.label}
              </button>
            );
          })}
        </div>
        <div className="muted" style={{ fontSize: 10.5, lineHeight: 1.4 }}>
          {providerMeta.description}
        </div>
      </div>

      {/* Service Connection (Hidden for Browser SpeechSynthesis) */}
      {providerMeta.requiresBaseUrl ? (
        <div className="ego-card" style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 10 }}>
          <div className="between">
            <span style={{ fontSize: 11.5, fontWeight: 600, color: '#e2e8f0' }}>
              {providerMeta.label} 服务
            </span>
            <button
              className="ghost"
              style={{ padding: '2px 6px', fontSize: 11 }}
              disabled={loadingVoices}
              onClick={handleRefreshVoices}
            >
              <RefreshCw size={11} className={loadingVoices ? 'spin' : ''} /> 刷新音色
            </button>
          </div>

          {activeProvider === 'openai' && providerMeta.gatewayPresets && (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {providerMeta.gatewayPresets.map((preset) => (
                <button
                  key={preset.label}
                  className="ghost"
                  style={{
                    fontSize: 10,
                    padding: '2px 6px',
                    borderRadius: 5,
                    background: 'rgba(255,255,255,0.05)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                  onClick={() =>
                    updateField({
                      baseUrl: preset.baseUrl,
                      model: preset.model,
                      defaultVoice: preset.voice ?? ttsConfig.defaultVoice,
                      responseFormat: preset.responseFormat ?? ttsConfig.responseFormat,
                    })
                  }
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          <input
            type="text"
            value={ttsConfig.baseUrl}
            placeholder={providerMeta.defaultProfile.baseUrl}
            onChange={(e) => updateField({ baseUrl: e.target.value })}
            style={{ fontSize: 11.5, padding: '5px 8px' }}
          />
          <input
            type="password"
            value={ttsConfig.apiKey}
            placeholder={
              activeProvider === 'indextts2'
                ? 'API Key (sk-xmos-...)'
                : 'API Key（本地无鉴权服务可留空）'
            }
            onChange={(e) => updateField({ apiKey: e.target.value })}
            style={{ fontSize: 11.5, padding: '5px 8px' }}
          />

          {activeProvider !== 'indextts2' && (
            <div className="grid-2" style={{ gap: 6 }}>
              <input
                type="text"
                value={ttsConfig.model}
                placeholder="Model (tts-1)"
                onChange={(e) => updateField({ model: e.target.value })}
                style={{ fontSize: 11, padding: '4px 7px' }}
              />
              <select
                value={ttsConfig.responseFormat ?? providerMeta.defaultProfile.responseFormat ?? 'mp3'}
                onChange={(e) =>
                  updateField({ responseFormat: e.target.value as TtsResponseFormat })
                }
                style={{ fontSize: 11, padding: '4px 6px' }}
              >
                <option value="mp3">MP3</option>
                <option value="wav">WAV</option>
                <option value="opus">Opus</option>
              </select>
            </div>
          )}

          {activeProvider === 'edge' && (
            <div className="muted" style={{ fontSize: 10, lineHeight: 1.4 }}>
              支持自建 <code>openai-edge-tts</code> 等兼容 <code>/v1/audio/speech</code> 的代理（默认{' '}
              <code>http://localhost:5050</code>），免 API Key 直连。
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            background: 'rgba(251, 191, 36, 0.08)',
            border: '1px solid rgba(251, 191, 36, 0.28)',
            display: 'flex',
            gap: 6,
            fontSize: 10.5,
            lineHeight: 1.45,
            color: '#fde68a',
          }}
        >
          <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            浏览器原生语音<strong>零配置离线可用</strong>，支持在时间轴播放时同步朗读；但因浏览器 API 限制，
            <strong>不会混入导出的 MP4/WebM 音轨</strong>。导出有声视频请切换至 OpenAI / Edge / IndexTTS2。
          </div>
        </div>
      )}

      {/* Speed control for OpenAI / Edge / Browser */}
      {activeProvider !== 'indextts2' && (
        <div className="ego-card" style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: 10 }}>
          <div className="between" style={{ fontSize: 11.5 }}>
            <span style={{ color: '#e2e8f0', fontWeight: 500 }}>朗读语速</span>
            <span style={{ color: '#34d399', fontVariantNumeric: 'tabular-nums' }}>
              {currentSpeed.toFixed(2)}x
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={currentSpeed}
            onChange={(e) => updateField({ speed: Number(e.target.value) })}
          />
        </div>
      )}

      {/* Voice Selector & Cloning */}
      <div className="ego-card" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10 }}>
        <div className="between">
          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#e2e8f0' }}>
            {providerMeta.supportsClone ? '音色与声音克隆' : '音色选择'}
          </span>
          {providerMeta.supportsClone ? (
            <button
              className="ghost"
              style={{ padding: '2px 6px', fontSize: 11, color: '#34d399' }}
              onClick={() => setShowCloneBox((v) => !v)}
            >
              <Plus size={11} /> 克隆新音色
            </button>
          ) : (
            activeProvider === 'browser' && (
              <button
                className="ghost"
                style={{ padding: '2px 6px', fontSize: 11 }}
                onClick={handleRefreshVoices}
              >
                <RefreshCw size={11} /> 刷新本机语音
              </button>
            )
          )}
        </div>

        {/* Allow custom voice ID input for OpenAI compatible & Edge TTS */}
        {(activeProvider === 'openai' || activeProvider === 'edge') && (
          <input
            type="text"
            value={ttsConfig.defaultVoice}
            placeholder="输入自定义音色 ID 或下方点选"
            onChange={(e) => updateField({ defaultVoice: e.target.value })}
            style={{ fontSize: 11, padding: '4px 7px' }}
          />
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 190, overflowY: 'auto' }}>
          {voices.map((v) => {
            const isBuiltin = builtinVoices.includes(v);
            const active = ttsConfig.defaultVoice === v;
            const displayLabel =
              activeProvider === 'browser'
                ? browserVoiceLabels.get(v) ?? v
                : presetLabelMap.get(v) ?? v;
            return (
              <div
                key={v}
                onClick={() => updateField({ defaultVoice: v })}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '5px 8px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  fontSize: 11.5,
                  background: active ? 'rgba(16, 185, 129, 0.16)' : 'rgba(255,255,255,0.03)',
                  border: active
                    ? '1px solid rgba(16, 185, 129, 0.5)'
                    : '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <div className="row" style={{ gap: 6, minWidth: 0 }}>
                  <Volume2 size={12} color={active ? '#34d399' : '#94a3b8'} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {displayLabel}
                  </span>
                  {activeProvider === 'indextts2' && isBuiltin && (
                    <span
                      style={{
                        fontSize: 9.5,
                        padding: '1px 4px',
                        borderRadius: 4,
                        background: 'rgba(148,163,184,0.16)',
                        color: '#94a3b8',
                      }}
                    >
                      内置
                    </span>
                  )}
                </div>
                <div className="row" style={{ gap: 2 }}>
                  <button
                    className="ghost"
                    style={{ padding: 3 }}
                    title={activeProvider === 'indextts2' ? '试听音色样本' : '试听示例'}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePreviewVoice(v);
                    }}
                  >
                    <Play size={11} />
                  </button>
                  {activeProvider === 'indextts2' && !isBuiltin && (
                    <button
                      className="ghost"
                      style={{ padding: 3, color: '#fb7185' }}
                      title="删除自定义音色"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteVoice(v);
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {activeProvider === 'browser' && voices.length === 0 && (
            <div className="muted" style={{ fontSize: 11, padding: '4px 2px' }}>
              暂未枚举到具体语音，仍可直接生成并由浏览器默认语音朗读。
            </div>
          )}
        </div>

        {providerMeta.supportsClone && showCloneBox && (
          <div
            style={{
              padding: 8,
              borderRadius: 8,
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.28)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <input
              type="text"
              value={cloneName}
              placeholder="新音色名称（如 boss_cn）"
              onChange={(e) => setCloneName(e.target.value)}
              style={{ fontSize: 11.5, padding: '5px 8px' }}
            />
            <div className="grid-2" style={{ gap: 6 }}>
              <button
                disabled={cloning || isRecordingMic}
                style={{ fontSize: 11, padding: '5px 6px' }}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={12} /> 上传音频
              </button>
              {!isRecordingMic ? (
                <button
                  disabled={cloning}
                  style={{ fontSize: 11, padding: '5px 6px' }}
                  onClick={startMicRecording}
                >
                  <Mic size={12} /> 麦克风录制
                </button>
              ) : (
                <button
                  className="danger"
                  style={{ fontSize: 11, padding: '5px 6px' }}
                  onClick={stopMicAndClone}
                >
                  <Square size={11} /> 停止 ({micSeconds}s)
                </button>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadCloneFile(f, f.name);
                e.target.value = '';
              }}
            />
            <div className="muted" style={{ fontSize: 10.5 }}>
              建议提供 5–15 秒清晰人声（WAV/MP3），上传后自动注册到服务端。
            </div>
          </div>
        )}
      </div>

      {/* One-Click Batch & Single Synthesis */}
      <div className="ego-card" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10 }}>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11,
            color: '#cbd5e1',
            cursor: 'pointer',
            userSelect: 'none',
          }}
          title="当配音长于当前画面间隔时，在切场前自动插入定格延展，确保声音与画面严格同步且不被截断"
        >
          <input
            type="checkbox"
            checked={autoFitVideo}
            onChange={(e) => setAutoFitVideo(e.target.checked)}
            style={{ width: 13, height: 13, margin: 0 }}
          />
          <span>画面自动定格匹配配音时长</span>
        </label>

        <button
          className="primary"
          disabled={!project || synthesizing}
          style={{ width: '100%', fontSize: 12, padding: '8px 10px' }}
          onClick={handleBatchFromCaptions}
        >
          <Wand2 size={13} />
          {batchProgress ||
            (activeProvider === 'browser'
              ? `按字幕轨生成预览朗读 (${cleanQueueCount}条)`
              : `按字幕轨一键生成全程配音 (${cleanQueueCount}条)`)}
        </button>

        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="text"
            value={singleText}
            placeholder="输入单条讲解词插入播放头..."
            onChange={(e) => setSingleText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSynthesizeSingle();
            }}
            style={{ flex: 1, fontSize: 11.5, padding: '5px 8px' }}
          />
          <button
            disabled={!project || synthesizing || !singleText.trim()}
            style={{ padding: '5px 8px', fontSize: 11.5 }}
            onClick={handleSynthesizeSingle}
          >
            <AudioLines size={13} />
          </button>
        </div>
      </div>

      {/* Generated Audio Clips List */}
      {audioClips.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div className="between">
            <span className="muted" style={{ fontSize: 11 }}>
              已生成配音 ({audioClips.length}) · {(voiceEndMs / 1000).toFixed(1)}s / 视频 {(totalVideoMs / 1000).toFixed(1)}s
            </span>
            {hasBrowserPreviewClips && (
              <span style={{ fontSize: 10, color: '#fbbf24' }}>含仅预览片段</span>
            )}
          </div>
          {audioClips.map((clip) => (
            <div
              key={clip.id}
              onClick={() => handlePlayClip(clip)}
              style={{
                padding: '6px 8px',
                borderRadius: 6,
                cursor: 'pointer',
                background: clip.browserPreview
                  ? 'rgba(251, 191, 36, 0.08)'
                  : 'rgba(16, 185, 129, 0.08)',
                border: clip.browserPreview
                  ? '1px dashed rgba(251, 191, 36, 0.45)'
                  : '1px solid rgba(16, 185, 129, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 11.5,
                    color: '#e2e8f0',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {clip.text}
                </div>
                <div className="muted" style={{ fontSize: 10 }}>
                  {(clip.startMs / 1000).toFixed(1)}s · {(clip.durationMs / 1000).toFixed(1)}s ·{' '}
                  {clip.voice}
                  {clip.browserPreview ? ' · 仅预览' : ''}
                </div>
              </div>
              <button
                className="ghost"
                style={{ padding: 3, color: '#fb7185' }}
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemoveClip(clip);
                }}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

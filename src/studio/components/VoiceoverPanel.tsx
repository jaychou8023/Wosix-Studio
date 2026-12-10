import React, { useEffect, useRef, useState } from 'react';
import {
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
  deleteClonedVoice,
  encodePcmToWav,
  fetchVoiceSampleBlob,
  listVoices,
  synthesizeSpeech,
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
  AudioClip,
  DEFAULT_TTS_CONFIG,
  EditProject,
  TimelineMapper,
  TtsConfig,
} from '../../shared/edit-project';

interface VoiceoverPanelProps {
  project: EditProject | null;
  currentOutputMs: number;
  onUpdateAudioClips: (nextClips: AudioClip[], undoLabel: string) => void;
  onSeekOutput: (outputMs: number) => void;
  onNotify: (msg: string) => void;
}

export const VoiceoverPanel: React.FC<VoiceoverPanelProps> = ({
  project,
  currentOutputMs,
  onUpdateAudioClips,
  onSeekOutput,
  onNotify,
}) => {
  const [ttsConfig, setTtsConfig] = useState<TtsConfig>(DEFAULT_TTS_CONFIG);
  const [voices, setVoices] = useState<string[]>(['voice_01']);
  const [builtinVoices, setBuiltinVoices] = useState<string[]>(['voice_01']);
  const [loadingVoices, setLoadingVoices] = useState(false);

  // Voice cloning state
  const [showCloneBox, setShowCloneBox] = useState(false);
  const [cloneName, setCloneName] = useState('');
  const [cloning, setCloning] = useState(false);
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [micSeconds, setMicSeconds] = useState(0);

  // Synthesis state
  const [singleText, setSingleText] = useState('');
  const [synthesizing, setSynthesizing] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const micStateRef = useRef<{
    stream: MediaStream;
    ctx: AudioContext;
    processor: ScriptProcessorNode;
    chunks: Float32Array[];
    timer: number;
  } | null>(null);

  useEffect(() => {
    loadTtsConfig().then((cfg) => {
      setTtsConfig(cfg);
      if (cfg.baseUrl && cfg.apiKey) {
        listVoices(cfg)
          .then((res) => {
            if (res.voices.length) {
              setVoices(res.voices);
              setBuiltinVoices(res.builtin);
            }
          })
          .catch(() => {});
      }
    });
  }, []);

  const updateConfig = async (partial: Partial<TtsConfig>) => {
    const next = await saveTtsConfig(partial);
    setTtsConfig(next);
  };

  const handleRefreshVoices = async () => {
    setLoadingVoices(true);
    try {
      const res = await listVoices(ttsConfig);
      setVoices(res.voices);
      setBuiltinVoices(res.builtin);
      if (res.voices.length && !res.voices.includes(ttsConfig.defaultVoice)) {
        await updateConfig({ defaultVoice: res.voices[0] });
      }
      onNotify(`已连接 IndexTTS2，获取到 ${res.voices.length} 个可用音色`);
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
    try {
      const blob = await fetchVoiceSampleBlob(ttsConfig, voiceName);
      playBlobPreview(blob);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '试听音色失败');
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
      await updateConfig({ defaultVoice: res.name });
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
    setSynthesizing(true);
    try {
      const res = await synthesizeSpeech(ttsConfig, {
        input: singleText.trim(),
        voice: ttsConfig.defaultVoice,
      });
      const id = `aud_${Date.now().toString(36)}`;
      const blobKey = `audio_${project.sessionId}_${id}`;
      await saveAudioBlob(blobKey, res.blob);

      const newClip: AudioClip = {
        id,
        startMs: Math.round(currentOutputMs),
        durationMs: res.durationMs,
        text: singleText.trim(),
        voice: ttsConfig.defaultVoice,
        audioBlobKey: blobKey,
        volume: 1.0,
        peaks: res.peaks,
      };
      const nextClips = [...(project.audioClips ?? []), newClip].sort(
        (a, b) => a.startMs - b.startMs
      );
      onUpdateAudioClips(nextClips, '插入单条 AI 配音');
      setSingleText('');
      playBlobPreview(res.blob);
      onNotify(`配音已生成 (${(res.durationMs / 1000).toFixed(1)}s) 并插入配音轨`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '语音合成失败');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleBatchFromCaptions = async () => {
    if (!project) return;
    if (!project.captions.length) {
      onNotify('当前没有字幕轨，请先在「AI精剪」中生成步骤字幕');
      return;
    }
    setSynthesizing(true);
    try {
      const mapper = new TimelineMapper(project.clips);
      const generated: AudioClip[] = [];
      let prevEndMs = 0;

      for (let i = 0; i < project.captions.length; i++) {
        const cap = project.captions[i];
        setBatchProgress(`正在合成 ${i + 1} / ${project.captions.length} ...`);
        const res = await synthesizeSpeech(ttsConfig, {
          input: cap.text,
          voice: ttsConfig.defaultVoice,
        });
        const id = `aud_cap_${Date.now().toString(36)}_${i}`;
        const blobKey = `audio_${project.sessionId}_${id}`;
        await saveAudioBlob(blobKey, res.blob);

        const mappedStart = mapper.sourceToOutput(cap.startMs) ?? prevEndMs;
        const startMs = Math.max(prevEndMs + 120, Math.round(mappedStart));
        prevEndMs = startMs + res.durationMs;

        generated.push({
          id,
          startMs,
          durationMs: res.durationMs,
          text: cap.text,
          voice: ttsConfig.defaultVoice,
          audioBlobKey: blobKey,
          volume: 1.0,
          peaks: res.peaks,
          linkedCaptionId: cap.id,
          aiGenerated: true,
        });
      }

      onUpdateAudioClips(generated, `按字幕批量生成 ${generated.length} 条配音`);
      onNotify(`已完成 ${generated.length} 条字幕语音合成并排布到配音轨`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '批量配音失败');
    } finally {
      setSynthesizing(false);
      setBatchProgress(null);
    }
  };

  const handlePlayClip = async (clip: AudioClip) => {
    const blob = await getAudioBlob(clip.audioBlobKey);
    if (blob) playBlobPreview(blob);
    onSeekOutput(clip.startMs);
  };

  const handleRemoveClip = async (clip: AudioClip) => {
    if (!project) return;
    await deleteAudioBlob(clip.audioBlobKey).catch(() => {});
    const next = (project.audioClips ?? []).filter((c) => c.id !== clip.id);
    onUpdateAudioClips(next, '删除配音片段');
  };

  const audioClips = project?.audioClips ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Service Connection */}
      <div className="ego-card" style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 10 }}>
        <div className="between">
          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#e2e8f0' }}>IndexTTS2 服务</span>
          <button
            className="ghost"
            style={{ padding: '2px 6px', fontSize: 11 }}
            disabled={loadingVoices}
            onClick={handleRefreshVoices}
          >
            <RefreshCw size={11} className={loadingVoices ? 'spin' : ''} /> 刷新音色
          </button>
        </div>
        <input
          type="text"
          value={ttsConfig.baseUrl}
          placeholder="http://192.168.31.240:9000"
          onChange={(e) => updateConfig({ baseUrl: e.target.value })}
          style={{ fontSize: 11.5, padding: '5px 8px' }}
        />
        <input
          type="password"
          value={ttsConfig.apiKey}
          placeholder="API Key (sk-xmos-...)"
          onChange={(e) => updateConfig({ apiKey: e.target.value })}
          style={{ fontSize: 11.5, padding: '5px 8px' }}
        />
      </div>

      {/* Voice Selector & Cloning */}
      <div className="ego-card" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10 }}>
        <div className="between">
          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#e2e8f0' }}>音色与声音克隆</span>
          <button
            className="ghost"
            style={{ padding: '2px 6px', fontSize: 11, color: '#34d399' }}
            onClick={() => setShowCloneBox((v) => !v)}
          >
            <Plus size={11} /> 克隆新音色
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {voices.map((v) => {
            const isBuiltin = builtinVoices.includes(v);
            const active = ttsConfig.defaultVoice === v;
            return (
              <div
                key={v}
                onClick={() => updateConfig({ defaultVoice: v })}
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
                    {v}
                  </span>
                  {isBuiltin && (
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
                    title="试听音色样本"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePreviewVoice(v);
                    }}
                  >
                    <Play size={11} />
                  </button>
                  {!isBuiltin && (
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
        </div>

        {showCloneBox && (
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
        <button
          className="primary"
          disabled={!project || synthesizing}
          style={{ width: '100%', fontSize: 12, padding: '8px 10px' }}
          onClick={handleBatchFromCaptions}
        >
          <Wand2 size={13} />
          {batchProgress || `按字幕轨一键生成全程配音 (${project?.captions.length ?? 0}条)`}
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
          <div className="muted" style={{ fontSize: 11 }}>
            已生成配音片段 ({audioClips.length})
          </div>
          {audioClips.map((clip) => (
            <div
              key={clip.id}
              onClick={() => handlePlayClip(clip)}
              style={{
                padding: '6px 8px',
                borderRadius: 6,
                cursor: 'pointer',
                background: 'rgba(16, 185, 129, 0.08)',
                border: '1px solid rgba(16, 185, 129, 0.25)',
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
                  {(clip.startMs / 1000).toFixed(1)}s · {(clip.durationMs / 1000).toFixed(1)}s · {clip.voice}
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

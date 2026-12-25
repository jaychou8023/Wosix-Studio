import {
  DEFAULT_TTS_CONFIG,
  TtsConfig,
  TtsProvider,
  TtsProviderProfile,
  TtsResponseFormat,
} from '../shared/edit-project';

export interface VoiceListResult {
  voices: string[];
  builtin: string[];
  fallback?: boolean;
}

export interface SynthesizedSpeechResult {
  blob: Blob;
  durationMs: number;
  peaks: number[];
}

export type SpeechClipData =
  | {
      mode: 'audio';
      blob: Blob;
      durationMs: number;
      peaks: number[];
      provider: Exclude<TtsProvider, 'browser'>;
      voice: string;
    }
  | {
      mode: 'browser-preview';
      durationMs: number;
      peaks: number[];
      provider: 'browser';
      voice: string;
    };

export interface PresetVoiceOption {
  id: string;
  label: string;
}

export interface GatewayPreset {
  label: string;
  baseUrl: string;
  model: string;
  voice?: string;
  responseFormat?: TtsResponseFormat;
}

export interface TtsProviderMeta {
  id: TtsProvider;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
  supportsClone: boolean;
  supportsExport: boolean;
  requiresBaseUrl: boolean;
  defaultProfile: TtsProviderProfile;
  presetVoices: PresetVoiceOption[];
  gatewayPresets?: GatewayPreset[];
}

export const OPENAI_PRESET_VOICES: PresetVoiceOption[] = [
  { id: 'alloy', label: 'alloy · 中性平衡' },
  { id: 'nova', label: 'nova · 清亮女声' },
  { id: 'shimmer', label: 'shimmer · 柔和女声' },
  { id: 'coral', label: 'coral · 自然女声' },
  { id: 'sage', label: 'sage · 沉静女声' },
  { id: 'echo', label: 'echo · 温和男声' },
  { id: 'onyx', label: 'onyx · 浑厚男声' },
  { id: 'ash', label: 'ash · 干练男声' },
  { id: 'fable', label: 'fable · 叙事风格' },
];

export const EDGE_PRESET_VOICES: PresetVoiceOption[] = [
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温暖女声 (zh-CN)' },
  { id: 'zh-CN-YunxiNeural', label: '云希 · 阳光男声 (zh-CN)' },
  { id: 'zh-CN-YunjianNeural', label: '云健 · 沉稳男声 (zh-CN)' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊 · 活泼女声 (zh-CN)' },
  { id: 'zh-CN-YunyangNeural', label: '云扬 · 专业播音 (zh-CN)' },
  { id: 'zh-TW-HsiaoChenNeural', label: '曉臻 · 台湾女声 (zh-TW)' },
  { id: 'zh-HK-HiuMaanNeural', label: '曉曼 · 粤语女声 (zh-HK)' },
  { id: 'en-US-AriaNeural', label: 'Aria · 英文女声 (en-US)' },
  { id: 'en-US-GuyNeural', label: 'Guy · 英文男声 (en-US)' },
  { id: 'ja-JP-NanamiNeural', label: 'Nanami · 日语女声 (ja-JP)' },
  { id: 'ko-KR-SunHiNeural', label: 'SunHi · 韩语女声 (ko-KR)' },
];

export const TTS_PROVIDER_META: Record<TtsProvider, TtsProviderMeta> = {
  openai: {
    id: 'openai',
    label: 'OpenAI 兼容',
    shortLabel: 'OpenAI',
    badge: '通用 API',
    description: '兼容 OpenAI / SiliconFlow / 百炼 / 本地 Kokoro 等 /v1/audio/speech 网关',
    supportsClone: false,
    supportsExport: true,
    requiresBaseUrl: true,
    defaultProfile: {
      baseUrl: 'https://api.openai.com',
      apiKey: '',
      model: 'tts-1',
      defaultVoice: 'nova',
      speed: 1.0,
      responseFormat: 'mp3',
    },
    presetVoices: OPENAI_PRESET_VOICES,
    gatewayPresets: [
      {
        label: 'OpenAI',
        baseUrl: 'https://api.openai.com',
        model: 'tts-1',
        voice: 'nova',
        responseFormat: 'mp3',
      },
      {
        label: 'SiliconFlow',
        baseUrl: 'https://api.siliconflow.cn',
        model: 'FunAudioLLM/CosyVoice2-0.5B',
        voice: 'FunAudioLLM/CosyVoice2-0.5B:alex',
        responseFormat: 'mp3',
      },
      {
        label: '本地 Kokoro',
        baseUrl: 'http://localhost:8880',
        model: 'kokoro',
        voice: 'af_bella',
        responseFormat: 'wav',
      },
    ],
  },
  edge: {
    id: 'edge',
    label: 'Edge TTS',
    shortLabel: 'Edge',
    badge: '神经语音',
    description: '微软晓晓/云希等神经音色（通过自建 openai-edge-tts 等 HTTP 代理接入）',
    supportsClone: false,
    supportsExport: true,
    requiresBaseUrl: true,
    defaultProfile: {
      baseUrl: 'http://localhost:5050',
      apiKey: '',
      model: 'tts-1',
      defaultVoice: 'zh-CN-XiaoxiaoNeural',
      speed: 1.0,
      responseFormat: 'mp3',
    },
    presetVoices: EDGE_PRESET_VOICES,
  },
  browser: {
    id: 'browser',
    label: '浏览器原生',
    shortLabel: '原生兜底',
    badge: '零配置',
    description: '调用系统 speechSynthesis 离线朗读，仅支持时间轴实时预览，不混入导出 MP4',
    supportsClone: false,
    supportsExport: false,
    requiresBaseUrl: false,
    defaultProfile: {
      baseUrl: '',
      apiKey: '',
      model: 'speechSynthesis',
      defaultVoice: '',
      speed: 1.0,
      responseFormat: 'wav',
    },
    presetVoices: [],
  },
  indextts2: {
    id: 'indextts2',
    label: 'IndexTTS2 克隆',
    shortLabel: '克隆音色',
    badge: '高阶',
    description: '保留高阶声音克隆能力：上传或麦克风直录 5–15 秒人声注册专属音色',
    supportsClone: true,
    supportsExport: true,
    requiresBaseUrl: true,
    defaultProfile: {
      baseUrl: DEFAULT_TTS_CONFIG.baseUrl,
      apiKey: '',
      model: 'indextts2',
      defaultVoice: 'voice_01',
      speed: 1.0,
      responseFormat: 'wav',
    },
    presetVoices: [{ id: 'voice_01', label: 'voice_01' }],
  },
};

export const TTS_PROVIDER_ORDER: TtsProvider[] = ['openai', 'edge', 'browser', 'indextts2'];

export function resolveTtsProvider(config: TtsConfig): TtsProvider {
  const p = config.provider;
  if (p === 'openai' || p === 'edge' || p === 'browser' || p === 'indextts2') {
    return p;
  }
  return 'indextts2';
}

export function getProviderProfile(config: TtsConfig, provider: TtsProvider): TtsProviderProfile {
  const defaults = TTS_PROVIDER_META[provider].defaultProfile;
  const saved = config.profiles?.[provider];
  if (saved) {
    return {
      ...defaults,
      ...saved,
      speed: clampSpeed(saved.speed ?? defaults.speed ?? 1.0),
      responseFormat: saved.responseFormat ?? defaults.responseFormat ?? 'wav',
    };
  }
  if (resolveTtsProvider(config) === provider) {
    return {
      baseUrl: config.baseUrl ?? defaults.baseUrl,
      apiKey: config.apiKey ?? defaults.apiKey,
      model: config.model || defaults.model,
      defaultVoice: config.defaultVoice ?? defaults.defaultVoice,
      speed: clampSpeed(config.speed ?? defaults.speed ?? 1.0),
      responseFormat: config.responseFormat ?? defaults.responseFormat ?? 'wav',
    };
  }
  return { ...defaults };
}

export function switchTtsProvider(config: TtsConfig, nextProvider: TtsProvider): TtsConfig {
  const currentProvider = resolveTtsProvider(config);
  const currentSnapshot: TtsProviderProfile = {
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    model: config.model,
    defaultVoice: config.defaultVoice,
    speed: clampSpeed(config.speed ?? 1.0),
    responseFormat: config.responseFormat ?? TTS_PROVIDER_META[currentProvider].defaultProfile.responseFormat,
  };
  const profiles: Partial<Record<TtsProvider, TtsProviderProfile>> = {
    ...(config.profiles ?? {}),
    [currentProvider]: currentSnapshot,
  };
  const target = getProviderProfile({ ...config, profiles }, nextProvider);
  return {
    ...target,
    provider: nextProvider,
    profiles: {
      ...profiles,
      [nextProvider]: target,
    },
  };
}

export function updateTtsProviderField(
  config: TtsConfig,
  partial: Partial<TtsProviderProfile>
): TtsConfig {
  const provider = resolveTtsProvider(config);
  const current = getProviderProfile(config, provider);
  const merged: TtsProviderProfile = {
    ...current,
    ...partial,
    speed: clampSpeed(partial.speed ?? current.speed ?? 1.0),
  };
  return {
    ...merged,
    provider,
    profiles: {
      ...(config.profiles ?? {}),
      [provider]: merged,
    },
  };
}

function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1.0;
  return Number(Math.max(0.5, Math.min(2.0, speed)).toFixed(2));
}

/**
 * Strips trailing slashes and any redundant trailing `/v1` segment so users can paste
 * either `https://api.openai.com` or `https://api.openai.com/v1` safely.
 */
export function normalizeTtsBaseUrl(url: string): string {
  return (url || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1$/i, '');
}

function buildAuthHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const trimmed = (apiKey || '').trim();
  if (trimmed) {
    headers['Authorization'] = `Bearer ${trimmed}`;
  }
  return headers;
}

export function buildPlaceholderPeaks(barCount = 40, seedText = ''): number[] {
  const peaks: number[] = [];
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let i = 0; i < barCount; i++) {
    const t = i / Math.max(1, barCount - 1);
    const envelope = Math.sin(Math.PI * t) * 0.55 + 0.3;
    const ripple = (((hash >>> (i % 24)) ^ (i * 17)) & 0x0f) / 15;
    const val = Math.min(0.92, Math.max(0.14, envelope * (0.65 + ripple * 0.45)));
    peaks.push(Number(val.toFixed(3)));
  }
  return peaks;
}

/**
 * Rough duration estimate for Web Speech API utterances (no binary audio buffer exposed).
 */
export function estimateBrowserSpeechDurationMs(text: string, speed = 1.0): number {
  const clean = (text || '').trim();
  if (!clean) return 600;
  const cjkChars = (clean.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
  const nonCjk = clean
    .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .trim();
  const latinWords = nonCjk ? nonCjk.split(/\s+/).filter(Boolean).length : 0;
  const baseSec = cjkChars / 4.2 + latinWords / 2.4 + 0.35;
  const scaledMs = (baseSec / clampSpeed(speed)) * 1000;
  return Math.max(600, Math.round(scaledMs));
}

function isRiffWav(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 12) return false;
  const view = new DataView(buffer);
  const riff = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  return riff === 'RIFF';
}

function extractPeaksFromAudioBuffer(audio: AudioBuffer, barCount = 40): number[] {
  const channel = audio.getChannelData(0);
  const totalFrames = channel.length;
  if (totalFrames === 0) return buildPlaceholderPeaks(barCount);
  const samplesPerBar = Math.max(1, Math.floor(totalFrames / barCount));
  const peaks: number[] = [];
  for (let b = 0; b < barCount; b++) {
    const start = b * samplesPerBar;
    const end = Math.min(totalFrames, start + samplesPerBar);
    const step = Math.max(1, Math.floor((end - start) / 64));
    let maxAmp = 0;
    for (let i = start; i < end; i += step) {
      const val = Math.abs(channel[i]);
      if (val > maxAmp) maxAmp = val;
    }
    peaks.push(Number(Math.min(1, Math.max(0.08, maxAmp)).toFixed(3)));
  }
  return peaks;
}

/**
 * Parse PCM WAV header quickly for duration & waveform peaks without needing AudioContext
 * (works in both browser and Node/Vitest environments).
 */
export function inspectWavBuffer(buffer: ArrayBuffer, barCount = 40): {
  durationMs: number;
  peaks: number[];
} {
  const view = new DataView(buffer);
  if (buffer.byteLength < 44) {
    return { durationMs: 1000, peaks: Array(barCount).fill(0.25) };
  }
  const riff =
    String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (riff !== 'RIFF') {
    return { durationMs: 1000, peaks: Array(barCount).fill(0.3) };
  }

  let sampleRate = 22050;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataSize = buffer.byteLength - 44;

  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'fmt ' && offset + 24 <= buffer.byteLength) {
      numChannels = view.getUint16(offset + 10, true) || 1;
      sampleRate = view.getUint32(offset + 12, true) || 22050;
      bitsPerSample = view.getUint16(offset + 22, true) || 16;
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, buffer.byteLength - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const totalFrames = Math.max(1, Math.floor(dataSize / (bytesPerSample * numChannels)));
  const durationMs = Math.max(100, Math.round((totalFrames / sampleRate) * 1000));

  const peaks: number[] = [];
  if (bitsPerSample === 16 && dataOffset + dataSize <= buffer.byteLength) {
    const samplesPerBar = Math.max(1, Math.floor(totalFrames / barCount));
    for (let b = 0; b < barCount; b++) {
      const startFrame = b * samplesPerBar;
      const endFrame = Math.min(totalFrames, startFrame + samplesPerBar);
      const step = Math.max(1, Math.floor((endFrame - startFrame) / 64));
      let maxAmp = 0;
      for (let f = startFrame; f < endFrame; f += step) {
        const bytePos = dataOffset + f * numChannels * 2;
        if (bytePos + 2 <= buffer.byteLength) {
          const val = Math.abs(view.getInt16(bytePos, true)) / 32768;
          if (val > maxAmp) maxAmp = val;
        }
      }
      peaks.push(Number(Math.min(1, Math.max(0.08, maxAmp)).toFixed(3)));
    }
  } else {
    for (let b = 0; b < barCount; b++) peaks.push(0.35);
  }

  return { durationMs, peaks };
}

/**
 * Inspect WAV via zero-dependency header parser; decode MP3/Opus/OGG/WebM via AudioContext
 * when available in browser environments.
 */
export async function inspectAudioBuffer(
  buffer: ArrayBuffer,
  _mimeType = '',
  barCount = 40,
  fallbackText = ''
): Promise<{ durationMs: number; peaks: number[] }> {
  if (isRiffWav(buffer)) {
    return inspectWavBuffer(buffer, barCount);
  }

  if (typeof AudioContext !== 'undefined') {
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(buffer.slice(0));
      return {
        durationMs: Math.max(100, Math.round(decoded.duration * 1000)),
        peaks: extractPeaksFromAudioBuffer(decoded, barCount),
      };
    } catch {
      // fall through to duration estimate
    } finally {
      ctx?.close().catch(() => {});
    }
  }

  const estimatedMs = fallbackText
    ? estimateBrowserSpeechDurationMs(fallbackText, 1.0)
    : Math.max(500, Math.round((buffer.byteLength / 16000) * 1000));
  return {
    durationMs: estimatedMs,
    peaks: buildPlaceholderPeaks(barCount, fallbackText || String(buffer.byteLength)),
  };
}

/**
 * Encode Float32 mono PCM samples to a standard 16-bit RIFF WAV Blob.
 */
export function encodePcmToWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let pos = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    pos += 2;
  }

  return buffer;
}

export function encodePcmToWav(samples: Float32Array, sampleRate: number): Blob {
  return new Blob([encodePcmToWavBuffer(samples, sampleRate)], { type: 'audio/wav' });
}

// ---------- Browser SpeechSynthesis Helpers ----------

export function isBrowserTtsAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function listBrowserVoices(): Array<{ id: string; label: string; lang: string }> {
  if (!isBrowserTtsAvailable()) return [];
  const raw = window.speechSynthesis.getVoices();
  const sorted = [...raw].sort((a, b) => {
    const aZh = a.lang.toLowerCase().startsWith('zh') ? 0 : 1;
    const bZh = b.lang.toLowerCase().startsWith('zh') ? 0 : 1;
    if (aZh !== bZh) return aZh - bZh;
    return a.name.localeCompare(b.name);
  });
  return sorted.map((v) => ({
    id: v.name,
    label: `${v.name} (${v.lang})`,
    lang: v.lang,
  }));
}

export function stopBrowserSpeech(): void {
  if (!isBrowserTtsAvailable()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function speakBrowserText(
  text: string,
  voiceName?: string,
  speed = 1.0,
  volume = 1.0
): SpeechSynthesisUtterance | null {
  if (!isBrowserTtsAvailable()) return null;
  const clean = (text || '').trim();
  if (!clean) return null;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.rate = clampSpeed(speed);
    utter.volume = Math.max(0, Math.min(1, volume));
    if (voiceName) {
      const match = window.speechSynthesis.getVoices().find((v) => v.name === voiceName);
      if (match) {
        utter.voice = match;
        utter.lang = match.lang;
      }
    }
    if (!utter.lang) {
      utter.lang = /[\u4e00-\u9fff]/.test(clean) ? 'zh-CN' : 'en-US';
    }
    window.speechSynthesis.speak(utter);
    return utter;
  } catch {
    return null;
  }
}

// ---------- Multi-Provider API Operations ----------

function extractVoicesFromPayload(data: unknown): { voices: string[]; builtin: string[] } | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as {
    voices?: unknown;
    builtin?: unknown;
    data?: unknown;
  };
  if (Array.isArray(obj.voices)) {
    const voices = obj.voices
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const v = item as { id?: string; name?: string; ShortName?: string; voice_id?: string };
          return v.id || v.ShortName || v.voice_id || v.name || '';
        }
        return '';
      })
      .filter(Boolean);
    return {
      voices,
      builtin: Array.isArray(obj.builtin)
        ? obj.builtin.filter((x): x is string => typeof x === 'string')
        : [],
    };
  }
  if (Array.isArray(obj.data)) {
    const voices = obj.data
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const v = item as { id?: string; name?: string };
          return v.id || v.name || '';
        }
        return '';
      })
      .filter(Boolean);
    if (voices.length) return { voices, builtin: voices };
  }
  return null;
}

export async function listVoices(config: TtsConfig): Promise<VoiceListResult> {
  const provider = resolveTtsProvider(config);

  if (provider === 'browser') {
    const list = listBrowserVoices();
    const ids = list.map((v) => v.id);
    return { voices: ids, builtin: ids };
  }

  const presetIds = TTS_PROVIDER_META[provider].presetVoices.map((v) => v.id);
  const base = normalizeTtsBaseUrl(config.baseUrl);
  if (!base) {
    if (provider === 'openai' || provider === 'edge') {
      return { voices: presetIds, builtin: presetIds, fallback: true };
    }
    throw new Error('请先配置 TTS 服务地址');
  }

  const headers = buildAuthHeaders(config.apiKey);
  const candidates =
    provider === 'indextts2'
      ? [`${base}/v1/voices`, `${base}/m/${config.model || 'indextts2'}/v1/voices`]
      : [`${base}/v1/voices`];

  let lastErr = '无法获取音色列表';
  for (const url of candidates) {
    try {
      const res = await fetch(url, { method: 'GET', headers });
      if (res.ok) {
        const data = await res.json();
        const parsed = extractVoicesFromPayload(data);
        if (parsed && parsed.voices.length > 0) {
          return parsed;
        }
      } else {
        lastErr = `HTTP ${res.status}`;
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  if (provider === 'openai' || provider === 'edge') {
    return { voices: presetIds, builtin: presetIds, fallback: true };
  }

  throw new Error(`获取音色列表失败：${lastErr}`);
}

export async function synthesizeSpeech(
  config: TtsConfig,
  params: { input: string; voice?: string; speed?: number }
): Promise<SynthesizedSpeechResult> {
  const provider = resolveTtsProvider(config);
  if (provider === 'browser') {
    throw new Error('浏览器原生语音不支持导出为音频文件，请使用 createSpeechClipData 进行预览朗读');
  }

  const base = normalizeTtsBaseUrl(config.baseUrl);
  if (!base) {
    throw new Error(`请先配置 ${TTS_PROVIDER_META[provider].label} 服务地址`);
  }
  const text = (params.input || '').trim();
  if (!text) throw new Error('合成文本不能为空');

  const meta = TTS_PROVIDER_META[provider];
  const voice = (params.voice || config.defaultVoice || meta.defaultProfile.defaultVoice).trim();
  const model = (config.model || meta.defaultProfile.model).trim();
  const speed = clampSpeed(params.speed ?? config.speed ?? 1.0);
  const responseFormat = config.responseFormat ?? meta.defaultProfile.responseFormat ?? 'mp3';

  const body: Record<string, unknown> = {
    model,
    input: text,
    voice,
  };
  if (provider !== 'indextts2') {
    body.speed = speed;
    body.response_format = responseFormat;
  }

  let res: Response;
  try {
    res = await fetch(`${base}/v1/audio/speech`, {
      method: 'POST',
      headers: buildAuthHeaders(config.apiKey, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (provider === 'edge') {
      throw new Error(
        `无法连接 Edge TTS 代理 (${base})：请确认已启动兼容 /v1/audio/speech 的 openai-edge-tts 服务，或切换「浏览器原生」零配置预览。(${msg})`
      );
    }
    throw new Error(`${meta.label} 请求失败：${msg}`);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`${meta.label} 语音合成失败 (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const defaultMime =
    responseFormat === 'wav' ? 'audio/wav' : responseFormat === 'opus' ? 'audio/opus' : 'audio/mpeg';
  const contentType = res.headers.get('content-type') || defaultMime;
  const { durationMs, peaks } = await inspectAudioBuffer(arrayBuffer, contentType, 40, text);
  const blob = new Blob([arrayBuffer], { type: contentType });
  return { blob, durationMs, peaks };
}

/**
 * Unified entry point for all 4 TTS engines.
 * Returns binary audio Blob for OpenAI / Edge / IndexTTS2, or a lightweight preview-only
 * clip descriptor for Browser SpeechSynthesis.
 */
export async function createSpeechClipData(
  config: TtsConfig,
  params: { input: string; voice?: string; speed?: number }
): Promise<SpeechClipData> {
  const provider = resolveTtsProvider(config);
  const text = (params.input || '').trim();
  if (!text) throw new Error('合成文本不能为空');

  if (provider === 'browser') {
    const speed = clampSpeed(params.speed ?? config.speed ?? 1.0);
    const voice = params.voice || config.defaultVoice || '系统默认语音';
    return {
      mode: 'browser-preview',
      provider: 'browser',
      voice,
      durationMs: estimateBrowserSpeechDurationMs(text, speed),
      peaks: buildPlaceholderPeaks(40, text),
    };
  }

  const res = await synthesizeSpeech(config, params);
  const meta = TTS_PROVIDER_META[provider];
  return {
    mode: 'audio',
    provider,
    voice: (params.voice || config.defaultVoice || meta.defaultProfile.defaultVoice).trim(),
    blob: res.blob,
    durationMs: res.durationMs,
    peaks: res.peaks,
  };
}

// ---------- IndexTTS2 Voice Cloning Operations ----------

export async function uploadClonedVoice(
  config: TtsConfig,
  params: { name: string; file: Blob; filename?: string }
): Promise<{ name: string; raw: unknown }> {
  const base = normalizeTtsBaseUrl(config.baseUrl);
  if (!base) throw new Error('请先配置 TTS 服务地址');

  const form = new FormData();
  if (params.name.trim()) {
    form.append('name', params.name.trim());
  }
  form.append('file', params.file, params.filename || `${params.name.trim() || 'custom_voice'}.wav`);

  const res = await fetch(`${base}/v1/voices`, {
    method: 'POST',
    headers: buildAuthHeaders(config.apiKey),
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`声音克隆上传失败 (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }

  const raw = await res.json().catch(() => ({}));
  const voiceName =
    (raw as { name?: string; voice?: string }).name ||
    (raw as { voice?: string }).voice ||
    params.name.trim();
  return { name: voiceName, raw };
}

export async function fetchVoiceSampleBlob(config: TtsConfig, voiceName: string): Promise<Blob> {
  const base = normalizeTtsBaseUrl(config.baseUrl);
  const res = await fetch(`${base}/v1/voices/${encodeURIComponent(voiceName)}`, {
    method: 'GET',
    headers: buildAuthHeaders(config.apiKey),
  });
  if (!res.ok) {
    throw new Error(`获取音色样本失败 (HTTP ${res.status})`);
  }
  return await res.blob();
}

export async function deleteClonedVoice(config: TtsConfig, voiceName: string): Promise<void> {
  const base = normalizeTtsBaseUrl(config.baseUrl);
  const res = await fetch(`${base}/v1/voices/${encodeURIComponent(voiceName)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(config.apiKey),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`删除音色失败 (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }
}

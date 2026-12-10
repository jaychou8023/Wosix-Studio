import { TtsConfig } from '../shared/edit-project';

export interface VoiceListResult {
  voices: string[];
  builtin: string[];
}

export interface SynthesizedSpeechResult {
  blob: Blob;
  durationMs: number;
  peaks: number[];
}

function normalizeBaseUrl(url: string): string {
  return (url || '').trim().replace(/\/+$/, '');
}

function buildAuthHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const trimmed = (apiKey || '').trim();
  if (trimmed) {
    headers['Authorization'] = `Bearer ${trimmed}`;
  }
  return headers;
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

export async function listVoices(config: TtsConfig): Promise<VoiceListResult> {
  const base = normalizeBaseUrl(config.baseUrl);
  if (!base) throw new Error('请先配置 TTS 服务地址');

  const headers = buildAuthHeaders(config.apiKey);
  const candidates = [`${base}/v1/voices`, `${base}/m/${config.model || 'indextts2'}/v1/voices`];

  let lastErr = '无法获取音色列表';
  for (const url of candidates) {
    try {
      const res = await fetch(url, { method: 'GET', headers });
      if (res.ok) {
        const data = (await res.json()) as { voices?: string[]; builtin?: string[] };
        if (Array.isArray(data.voices)) {
          return {
            voices: data.voices,
            builtin: Array.isArray(data.builtin) ? data.builtin : [],
          };
        }
      } else {
        lastErr = `HTTP ${res.status}`;
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(`获取音色列表失败：${lastErr}`);
}

export async function synthesizeSpeech(
  config: TtsConfig,
  params: { input: string; voice?: string }
): Promise<SynthesizedSpeechResult> {
  const base = normalizeBaseUrl(config.baseUrl);
  if (!base) throw new Error('请先配置 TTS 服务地址');
  const text = (params.input || '').trim();
  if (!text) throw new Error('合成文本不能为空');

  const res = await fetch(`${base}/v1/audio/speech`, {
    method: 'POST',
    headers: buildAuthHeaders(config.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      model: config.model || 'indextts2',
      input: text,
      voice: params.voice || config.defaultVoice || 'voice_01',
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`语音合成失败 (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const { durationMs, peaks } = inspectWavBuffer(arrayBuffer, 40);
  const blob = new Blob([arrayBuffer], { type: res.headers.get('content-type') || 'audio/wav' });
  return { blob, durationMs, peaks };
}

export async function uploadClonedVoice(
  config: TtsConfig,
  params: { name: string; file: Blob; filename?: string }
): Promise<{ name: string; raw: unknown }> {
  const base = normalizeBaseUrl(config.baseUrl);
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
  const base = normalizeBaseUrl(config.baseUrl);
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
  const base = normalizeBaseUrl(config.baseUrl);
  const res = await fetch(`${base}/v1/voices/${encodeURIComponent(voiceName)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(config.apiKey),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`删除音色失败 (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }
}

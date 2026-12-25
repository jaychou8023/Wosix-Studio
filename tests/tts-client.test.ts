import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createSpeechClipData,
  EDGE_PRESET_VOICES,
  encodePcmToWav,
  encodePcmToWavBuffer,
  estimateBrowserSpeechDurationMs,
  inspectWavBuffer,
  listVoices,
  normalizeTtsBaseUrl,
  OPENAI_PRESET_VOICES,
  switchTtsProvider,
  synthesizeSpeech,
  updateTtsProviderField,
  uploadClonedVoice,
} from '../src/core/tts-client';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Multi-Provider TTS Client & WAV Utilities', () => {
  it('encodes Float32 PCM to valid 16-bit RIFF WAV and inspects duration & peaks', async () => {
    const sampleRate = 22050;
    const samples = new Float32Array(sampleRate); // exactly 1.0 second
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    }

    const buf = encodePcmToWavBuffer(samples, sampleRate);
    expect(buf.byteLength).toBe(44 + sampleRate * 2);
    const wavBlob = encodePcmToWav(samples, sampleRate);
    expect(wavBlob.type).toBe('audio/wav');

    const info = inspectWavBuffer(buf, 20);
    expect(info.durationMs).toBeGreaterThanOrEqual(990);
    expect(info.durationMs).toBeLessThanOrEqual(1010);
    expect(info.peaks.length).toBe(20);
    expect(info.peaks[5]).toBeGreaterThan(0.4);
  });

  it('lists voices and falls back to /m/{model}/v1/voices when needed for IndexTTS2', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ voices: ['voice_01', 'boss_cn'], builtin: ['voice_01'] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const res = await listVoices({
      provider: 'indextts2',
      baseUrl: 'http://192.168.31.240:9000/',
      apiKey: 'sk-test',
      model: 'indextts2',
      defaultVoice: 'voice_01',
    });

    expect(res.voices).toEqual(['voice_01', 'boss_cn']);
    expect(res.builtin).toEqual(['voice_01']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('synthesizes speech and uploads cloned voice via multipart FormData', async () => {
    const wavBuf = encodePcmToWavBuffer(new Float32Array(11025), 22050); // 0.5s
    const wavBlob = encodePcmToWav(new Float32Array(11025), 22050);

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(wavBuf, { status: 200, headers: { 'Content-Type': 'audio/wav' } })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ name: 'demo_clone' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const cfg = {
      baseUrl: 'http://192.168.31.240:9000',
      apiKey: 'sk-test',
      model: 'indextts2',
      defaultVoice: 'voice_01',
    };

    const tts = await synthesizeSpeech(cfg, { input: '测试语音合成' });
    expect(tts.durationMs).toBeGreaterThanOrEqual(490);
    expect(tts.peaks.length).toBe(40);

    const cloned = await uploadClonedVoice(cfg, { name: 'demo_clone', file: wavBlob });
    expect(cloned.name).toBe('demo_clone');
  });

  it('normalizes trailing /v1 and slashes in base URLs', () => {
    expect(normalizeTtsBaseUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com');
    expect(normalizeTtsBaseUrl('https://api.siliconflow.cn/v1')).toBe('https://api.siliconflow.cn');
    expect(normalizeTtsBaseUrl('http://localhost:5050///')).toBe('http://localhost:5050');
  });

  it('preserves independent provider profiles when switching engines', () => {
    const initial = {
      provider: 'indextts2' as const,
      baseUrl: 'http://192.168.31.240:9000',
      apiKey: 'sk-index',
      model: 'indextts2',
      defaultVoice: 'boss_cn',
    };

    let cfg = switchTtsProvider(initial, 'openai');
    cfg = updateTtsProviderField(cfg, {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-openai',
      defaultVoice: 'nova',
      speed: 1.2,
    });

    cfg = switchTtsProvider(cfg, 'edge');
    expect(cfg.provider).toBe('edge');
    expect(cfg.defaultVoice).toBe('zh-CN-XiaoxiaoNeural');

    cfg = switchTtsProvider(cfg, 'openai');
    expect(cfg.apiKey).toBe('sk-openai');
    expect(cfg.defaultVoice).toBe('nova');
    expect(cfg.speed).toBe(1.2);

    cfg = switchTtsProvider(cfg, 'indextts2');
    expect(cfg.apiKey).toBe('sk-index');
    expect(cfg.defaultVoice).toBe('boss_cn');
  });

  it('sends OpenAI-compatible payload with speed & response_format and falls back preset voices', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('not supported', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(encodePcmToWavBuffer(new Float32Array(22050), 22050), {
          status: 200,
          headers: { 'Content-Type': 'audio/wav' },
        })
      );

    const cfg = {
      provider: 'openai' as const,
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-oai',
      model: 'tts-1',
      defaultVoice: 'nova',
      speed: 1.15,
      responseFormat: 'wav' as const,
    };

    const voices = await listVoices(cfg);
    expect(voices.fallback).toBe(true);
    expect(voices.voices).toEqual(OPENAI_PRESET_VOICES.map((v) => v.id));

    const clip = await createSpeechClipData(cfg, { input: 'Hello world' });
    expect(clip.mode).toBe('audio');
    if (clip.mode === 'audio') {
      expect(clip.provider).toBe('openai');
      expect(clip.durationMs).toBeGreaterThanOrEqual(990);
    }

    const [speechUrl, speechInit] = fetchMock.mock.calls[1];
    expect(speechUrl).toBe('https://api.openai.com/v1/audio/speech');
    expect(JSON.parse(String(speechInit?.body))).toMatchObject({
      model: 'tts-1',
      input: 'Hello world',
      voice: 'nova',
      speed: 1.15,
      response_format: 'wav',
    });
  });

  it('falls back to built-in Edge neural voices and supports zero-config browser preview mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));
    const edgeVoices = await listVoices({
      provider: 'edge',
      baseUrl: 'http://localhost:5050',
      apiKey: '',
      model: 'tts-1',
      defaultVoice: 'zh-CN-XiaoxiaoNeural',
    });
    expect(edgeVoices.fallback).toBe(true);
    expect(edgeVoices.voices).toEqual(EDGE_PRESET_VOICES.map((v) => v.id));

    const preview = await createSpeechClipData(
      {
        provider: 'browser',
        baseUrl: '',
        apiKey: '',
        model: 'speechSynthesis',
        defaultVoice: 'Tingting',
        speed: 1.25,
      },
      { input: '欢迎使用 Wosix Studio 演示录制工具' }
    );
    expect(preview.mode).toBe('browser-preview');
    expect(preview.provider).toBe('browser');
    expect(preview.peaks.length).toBe(40);
    expect(preview.durationMs).toBeGreaterThanOrEqual(600);
    expect(estimateBrowserSpeechDurationMs('测试一段话', 2.0)).toBeLessThan(
      estimateBrowserSpeechDurationMs('测试一段话', 1.0)
    );
  });
});

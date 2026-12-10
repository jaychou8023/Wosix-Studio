import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  encodePcmToWav,
  encodePcmToWavBuffer,
  inspectWavBuffer,
  listVoices,
  synthesizeSpeech,
  uploadClonedVoice,
} from '../src/core/tts-client';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('IndexTTS2 Client & WAV Utilities', () => {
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

  it('lists voices and falls back to /m/{model}/v1/voices when needed', async () => {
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
});

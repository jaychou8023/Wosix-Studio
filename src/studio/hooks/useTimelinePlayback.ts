import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioTrackMixer } from '../../core/audio-mixer';
import { EditProject, TimelineMapper } from '../../shared/edit-project';

export interface UseTimelinePlaybackResult {
  outputTimeMs: number;
  setOutputTimeMs: React.Dispatch<React.SetStateAction<number>>;
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  totalOutputMs: number;
  seekOutput: (outMs: number) => void;
  flushPendingSeek: () => void;
  resetPlayback: () => void;
}

export function useTimelinePlayback(
  videoRef: RefObject<HTMLVideoElement | null>,
  project: EditProject | null
): UseTimelinePlaybackResult {
  const [outputTimeMs, setOutputTimeMs] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const audioMixerRef = useRef<AudioTrackMixer | null>(null);
  const playLoopRef = useRef<number>(0);
  const pendingSeekSecRef = useRef<number | null>(null);

  const timelineMapper = useMemo(
    () => (project ? new TimelineMapper(project.clips) : null),
    [project]
  );

  const totalOutputMs = useMemo(
    () => (timelineMapper ? timelineMapper.getTotalOutputDurationMs() : 0),
    [timelineMapper]
  );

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

  // Serialized non-blocking seek scheduler: never interrupts an in-flight decode
  const scheduleVideoSeek = useCallback(
    (targetSec: number) => {
      const video = videoRef.current;
      if (!video || video.readyState < 1) return;
      if (video.seeking) {
        pendingSeekSecRef.current = targetSec;
        return;
      }
      if (Math.abs(video.currentTime - targetSec) > 0.012) {
        video.currentTime = targetSec;
      }
    },
    [videoRef]
  );

  const flushPendingSeek = useCallback(() => {
    const video = videoRef.current;
    const nextSec = pendingSeekSecRef.current;
    pendingSeekSecRef.current = null;
    if (!video || nextSec === null) return;
    if (Math.abs(video.currentTime - nextSec) > 0.012) {
      video.currentTime = nextSec;
    }
  }, [videoRef]);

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

  const resetPlayback = useCallback(() => {
    setOutputTimeMs(0);
    setIsPlaying(false);
    pendingSeekSecRef.current = null;
  }, []);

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
  }, [isPlaying, project, videoRef]);

  return {
    outputTimeMs,
    setOutputTimeMs,
    isPlaying,
    setIsPlaying,
    totalOutputMs,
    seekOutput,
    flushPendingSeek,
    resetPlayback,
  };
}

import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioTrackMixer } from '../../core/audio-mixer';
import {
  EditProject,
  getProjectTiming,
  ProjectTiming,
  TimelineMapper,
} from '../../shared/edit-project';

export { getProjectTiming };
export type { ProjectTiming };

export interface UseTimelinePlaybackResult {
  outputTimeMs: number;
  setOutputTimeMs: React.Dispatch<React.SetStateAction<number>>;
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  totalOutputMs: number;
  timing: ProjectTiming;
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

  const timing = useMemo(() => getProjectTiming(project), [project]);
  const totalOutputMs = timing.totalMs;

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
    const leadInMs = timing.coverMs + timing.introMs;
    if (isPlaying && project?.audioClips?.length) {
      const shiftedClips =
        leadInMs > 0
          ? project.audioClips.map((c) => ({ ...c, startMs: c.startMs + leadInMs }))
          : project.audioClips;
      mixer.startPlayback(shiftedClips, outputTimeMs).catch(() => {});
    } else {
      mixer.stopAll();
    }
  }, [isPlaying, project?.audioClips, timing.coverMs, timing.introMs]);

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
      const clamped = Math.min(timing.totalMs, Math.max(0, outMs));
      const leadInMs = timing.coverMs + timing.introMs;
      setOutputTimeMs(clamped);
      if (clamped >= leadInMs && clamped < leadInMs + timing.mainMs) {
        const mapped = timelineMapper.outputToSource(clamped - leadInMs);
        if (mapped) {
          scheduleVideoSeek(mapped.sourceMs / 1000);
        }
      } else if (clamped < leadInMs) {
        const mapped = timelineMapper.outputToSource(0);
        if (mapped) {
          scheduleVideoSeek(mapped.sourceMs / 1000);
        }
      }
    },
    [timelineMapper, timing, scheduleVideoSeek]
  );

  const resetPlayback = useCallback(() => {
    setOutputTimeMs(0);
    setIsPlaying(false);
    pendingSeekSecRef.current = null;
  }, []);

  // Playback loop synchronized with Cover -> Intro -> Main (TimelineMapper) -> Outro
  useEffect(() => {
    if (!isPlaying || !project || !videoRef.current) return;
    const video = videoRef.current;
    const mapper = new TimelineMapper(project.clips);
    const { coverMs, introMs, mainMs, totalMs } = getProjectTiming(project);
    const leadInMs = coverMs + introMs;
    let lastPerf = performance.now();
    let currentOut = outputTimeMs;
    if (currentOut >= totalMs) currentOut = 0;

    const syncVideoAtMainTime = (mainOutMs: number) => {
      const mapped = mapper.outputToSource(mainOutMs);
      if (!mapped) return;
      const effectiveSourceMs = mapped.isHolding
        ? Math.max(mapped.clip.sourceStartMs, mapped.clip.sourceEndMs - 1)
        : mapped.sourceMs;
      const expectedSec = effectiveSourceMs / 1000;
      if (mapped.isHolding) {
        if (!video.paused) video.pause();
        if (Math.abs(video.currentTime - expectedSec) > 0.04) {
          video.currentTime = expectedSec;
        }
        return;
      }
      if (Math.abs(video.playbackRate - mapped.clip.speed) > 0.05) {
        video.playbackRate = mapped.clip.speed;
      }
      if (video.paused) {
        video.currentTime = expectedSec;
        video.play().catch(() => {});
      } else if (Math.abs(video.currentTime - expectedSec) > 0.14) {
        video.currentTime = expectedSec;
      }
    };

    if (currentOut < leadInMs || currentOut >= leadInMs + mainMs) {
      video.pause();
    } else {
      syncVideoAtMainTime(currentOut - leadInMs);
    }

    const tick = (now: number) => {
      const dt = Math.min(100, now - lastPerf);
      lastPerf = now;
      currentOut += dt;

      if (currentOut >= totalMs) {
        setOutputTimeMs(0);
        setIsPlaying(false);
        video.pause();
        return;
      }

      if (currentOut < leadInMs) {
        if (!video.paused) video.pause();
      } else if (currentOut < leadInMs + mainMs) {
        syncVideoAtMainTime(currentOut - leadInMs);
      } else {
        if (!video.paused) video.pause();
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
    timing,
    seekOutput,
    flushPendingSeek,
    resetPlayback,
  };
}

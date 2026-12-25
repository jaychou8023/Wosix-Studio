import { RefObject, useCallback, useEffect, useState } from 'react';
import { deleteRecordingSession } from '../../core/storage';
import {
  ExportProgressInfo,
  exportProjectToGif,
  exportProjectToVideo,
} from '../../core/video-exporter';
import { EditProject } from '../../shared/edit-project';
import {
  DEFAULT_GIF_OPTIONS,
  FpsOption,
  GifExportOptions,
  RecordingSessionRecord,
} from '../../shared/types';

export type ExportMaxWidth = 2560 | 1920 | 1280;
export type ExportFps = FpsOption;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerBrowserDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function useExportController(params: {
  videoRef: RefObject<HTMLVideoElement | null>;
  activeSession: RecordingSessionRecord | null;
  project: EditProject | null;
  flashStatus: (msg: string, durationMs?: number) => void;
  onSessionWiped: () => Promise<void>;
}) {
  const { videoRef, activeSession, project, flashStatus, onSessionWiped } = params;

  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportDetail, setExportDetail] = useState<ExportProgressInfo | null>(null);
  const [exportMaxWidth, setExportMaxWidth] = useState<ExportMaxWidth>(1920);
  const [exportFps, setExportFps] = useState<FpsOption>(30);
  const [autoWipeRawAfterExport, setAutoWipeRawAfterExport] = useState(false);
  const [gifPreviewUrl, setGifPreviewUrl] = useState<string | null>(null);
  const [gifSizeBytes, setGifSizeBytes] = useState<number>(0);

  const clearGifPreview = useCallback(() => {
    setGifPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setGifSizeBytes(0);
  }, []);

  useEffect(() => {
    return () => {
      if (gifPreviewUrl) URL.revokeObjectURL(gifPreviewUrl);
    };
  }, [gifPreviewUrl]);

  const handleExportVideo = useCallback(async () => {
    if (!videoRef.current || !activeSession || !project) return;
    setExporting(true);
    setExportProgress(0);
    setExportDetail({ percent: 0, phase: 'main' });
    const t0 = performance.now();
    flashStatus('正在使用硬件加速渲染成片视频...', 0);
    try {
      const { blob, mimeType, engine, hasAudio } = await exportProjectToVideo({
        video: videoRef.current,
        session: activeSession,
        project,
        fps: exportFps,
        maxWidth: exportMaxWidth,
        format: 'auto',
        onProgress: setExportProgress,
        onDetailProgress: setExportDetail,
      });
      const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const url = URL.createObjectURL(blob);
      triggerBrowserDownload(url, `${activeSession.id}-edited.${ext}`);
      window.setTimeout(() => URL.revokeObjectURL(url), 15_000);

      const engineTag = engine === 'webcodecs' ? 'WebCodecs 硬编' : '顺播模式';
      const audioTag = hasAudio ? ' · 含音轨' : '';
      const hasBrowserPreview = (project.audioClips ?? []).some((c) => c.browserPreview);
      const previewNote = hasBrowserPreview
        ? '（浏览器原生预览语音未混入成片）'
        : '';

      if (autoWipeRawAfterExport) {
        await deleteRecordingSession(activeSession.id);
        await onSessionWiped();
        flashStatus(
          `成片已导出（${engineTag}${audioTag} · ${exportFps}fps · ${elapsedSec}s · ${formatBytes(blob.size)}）${previewNote}，未打码原片已自动擦除`,
          5500
        );
      } else {
        flashStatus(
          `成片已导出（${engineTag}${audioTag} · ${exportFps}fps · ${elapsedSec}s · ${formatBytes(blob.size)}）${previewNote}`,
          5000
        );
      }
    } catch (err) {
      flashStatus(`视频导出失败：${err instanceof Error ? err.message : String(err)}`, 5000);
    } finally {
      setExporting(false);
      setExportDetail(null);
    }
  }, [
    videoRef,
    activeSession,
    project,
    exportFps,
    exportMaxWidth,
    autoWipeRawAfterExport,
    flashStatus,
    onSessionWiped,
  ]);

  const handleExportGif = useCallback(
    async (customOpts?: Partial<GifExportOptions>) => {
      if (!videoRef.current || !activeSession || !project) return;
      setExporting(true);
      setExportProgress(0);
      flashStatus('正在渲染并编码高清 256 色 GIF...', 0);
      try {
        const blob = await exportProjectToGif({
          video: videoRef.current,
          session: activeSession,
          project,
          options: {
            ...DEFAULT_GIF_OPTIONS,
            mode: 'range',
            fps: 10,
            width: 800,
            ...customOpts,
          },
          onProgress: setExportProgress,
        });
        if (gifPreviewUrl) URL.revokeObjectURL(gifPreviewUrl);
        const url = URL.createObjectURL(blob);
        setGifPreviewUrl(url);
        setGifSizeBytes(blob.size);
        flashStatus(`高清 GIF 合成完成（${formatBytes(blob.size)}）`, 4500);
      } catch (err) {
        flashStatus(`GIF 导出失败：${err instanceof Error ? err.message : String(err)}`, 5000);
      } finally {
        setExporting(false);
      }
    },
    [videoRef, activeSession, project, gifPreviewUrl, flashStatus]
  );

  return {
    exporting,
    exportProgress,
    exportDetail,
    exportMaxWidth,
    setExportMaxWidth,
    exportFps,
    setExportFps,
    autoWipeRawAfterExport,
    setAutoWipeRawAfterExport,
    gifPreviewUrl,
    gifSizeBytes,
    clearGifPreview,
    handleExportVideo,
    handleExportGif,
  };
}

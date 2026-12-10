import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, Sparkles, Star, X } from 'lucide-react';
import { EditProject, TimelineMapper } from '../../shared/edit-project';
import { GifExportOptions, RecordingSessionRecord } from '../../shared/types';

export interface CherryPickFrame {
  id: string;
  outputMs: number;
  dataUrl: string;
  selected: boolean;
  isKeyframe: boolean;
  delayMs: number;
}

interface GifCherryPickModalProps {
  open: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  session: RecordingSessionRecord;
  project: EditProject;
  exporting: boolean;
  exportProgress: number;
  gifPreviewUrl: string | null;
  gifSizeBytes: number;
  onClose: () => void;
  onExportFrames: (opts: GifExportOptions) => void;
  onDownloadGif: () => void;
}

function formatSec(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(2)}s`;
}

export const GifCherryPickModal: React.FC<GifCherryPickModalProps> = ({
  open,
  videoRef,
  session,
  project,
  exporting,
  exportProgress,
  gifPreviewUrl,
  gifSizeBytes,
  onClose,
  onExportFrames,
  onDownloadGif,
}) => {
  const [frames, setFrames] = useState<CherryPickFrame[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [fps, setFps] = useState(12);
  const [width, setWidth] = useState(800);
  const [dither, setDither] = useState(true);

  useEffect(() => {
    if (!open || !videoRef.current) return;
    let cancelled = false;

    const extract = async () => {
      setExtracting(true);
      try {
        const video = videoRef.current!;
        const mapper = new TimelineMapper(project.clips);
        const total = Math.max(200, mapper.getTotalOutputDurationMs());

        const sampleMap = new Map<number, boolean>();
        for (const ev of session.events) {
          if (ev.type === 'move') continue;
          const outT = mapper.sourceToOutput(ev.timestampMs);
          if (outT !== null) {
            sampleMap.set(Math.round(outT / 50) * 50, true);
          }
        }
        const uniformCount = 11;
        for (let i = 0; i <= uniformCount; i++) {
          const t = Math.round(((total * i) / uniformCount) / 50) * 50;
          if (!sampleMap.has(t)) sampleMap.set(t, false);
        }

        const sorted = [...sampleMap.keys()].sort((a, b) => a - b).slice(0, 24);
        const canvas = document.createElement('canvas');
        canvas.width = 280;
        canvas.height = 158;
        const ctx = canvas.getContext('2d')!;
        const nextFrames: CherryPickFrame[] = [];

        video.pause();
        for (let i = 0; i < sorted.length; i++) {
          if (cancelled) return;
          const outMs = sorted[i];
          const mapped = mapper.outputToSource(outMs);
          if (!mapped) continue;
          video.currentTime = mapped.sourceMs / 1000;
          await new Promise<void>((resolve) => {
            video.addEventListener('seeked', () => resolve(), { once: true });
          });
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const isKey = sampleMap.get(outMs) || false;
          nextFrames.push({
            id: `gf_${i}_${outMs}`,
            outputMs: outMs,
            dataUrl: canvas.toDataURL('image/jpeg', 0.82),
            selected: isKey || i % 2 === 0,
            isKeyframe: isKey,
            delayMs: isKey ? 450 : 280,
          });
        }
        if (!cancelled) setFrames(nextFrames);
      } finally {
        if (!cancelled) setExtracting(false);
      }
    };

    extract();
    return () => {
      cancelled = true;
    };
  }, [open, videoRef, session, project]);

  const selectedFrames = useMemo(() => frames.filter((f) => f.selected), [frames]);

  // Rough file size estimation (MB) based on width & selected frames
  const estimatedMb = useMemo(() => {
    const pxFactor = (width / 800) * (width / 800);
    const kb = selectedFrames.length * 68 * pxFactor * (dither ? 1.15 : 0.9);
    return (kb / 1024).toFixed(2);
  }, [selectedFrames.length, width, dither]);

  if (!open) return null;

  return (
    <div className="studio-modal-backdrop" onClick={onClose}>
      <div className="studio-modal" onClick={(e) => e.stopPropagation()}>
        {/* Modal Header */}
        <div
          className="between"
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <div className="row" style={{ gap: 8 }}>
            <Sparkles size={16} color="#00d2ff" />
            <strong style={{ fontSize: 14.5 }}>导出高清 GIF · 帧精选模式</strong>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              已选 {selectedFrames.length} / {frames.length} 帧
            </span>
          </div>
          <button className="studio-icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Modal Body: 3x3 Thumbnail Grid */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 18 }}>
          {extracting ? (
            <div style={{ padding: '48px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
              正在抽取交互关键帧与候选帧...
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 12,
              }}
            >
              {frames.map((frame) => (
                <div
                  key={frame.id}
                  onClick={() =>
                    setFrames((prev) =>
                      prev.map((f) =>
                        f.id === frame.id ? { ...f, selected: !f.selected } : f
                      )
                    )
                  }
                  style={{
                    position: 'relative',
                    borderRadius: 10,
                    overflow: 'hidden',
                    cursor: 'pointer',
                    background: 'var(--bg-base)',
                    border: frame.selected
                      ? '1.5px solid #10b981'
                      : '1px solid var(--border-hairline)',
                    boxShadow: frame.selected ? '0 0 18px rgba(16, 185, 129, 0.2)' : 'none',
                    opacity: frame.selected ? 1 : 0.48,
                    transition: 'all 0.14s ease',
                  }}
                >
                  <img
                    src={frame.dataUrl}
                    alt={formatSec(frame.outputMs)}
                    style={{ width: '100%', display: 'block', aspectRatio: '16/9', objectFit: 'cover' }}
                  />

                  {/* Golden Keyframe Badge */}
                  {frame.isKeyframe && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 8,
                        left: 8,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: 'rgba(180, 83, 9, 0.9)',
                        color: '#fef08a',
                        fontSize: 10.5,
                        fontWeight: 600,
                      }}
                    >
                      <Star size={10} fill="currentColor" /> 关键帧
                    </span>
                  )}

                  {/* Green Selection Checkmark */}
                  <span
                    style={{
                      position: 'absolute',
                      top: 8,
                      right: 8,
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: frame.selected ? '#10b981' : 'rgba(15,23,42,0.72)',
                      border: '1px solid rgba(255,255,255,0.25)',
                      color: '#fff',
                    }}
                  >
                    {frame.selected && <Check size={12} strokeWidth={3} />}
                  </span>

                  {/* Card Footer: Timestamp + Delay Editor */}
                  <div
                    className="between"
                    style={{
                      padding: '6px 8px',
                      background: 'rgba(11, 13, 19, 0.92)',
                      fontSize: 11,
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                      {formatSec(frame.outputMs)}
                    </span>
                    <div className="row" style={{ gap: 4 }}>
                      <input
                        type="number"
                        min={60}
                        max={3000}
                        step={50}
                        value={frame.delayMs}
                        onChange={(e) =>
                          setFrames((prev) =>
                            prev.map((f) =>
                              f.id === frame.id
                                ? { ...f, delayMs: Math.max(60, Number(e.target.value) || 250) }
                                : f
                            )
                          )
                        }
                        style={{
                          width: 58,
                          padding: '2px 5px',
                          fontSize: 11,
                          textAlign: 'right',
                          background: 'var(--bg-elevated)',
                          border: '1px solid var(--border-hairline)',
                        }}
                      />
                      <span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>ms</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {gifPreviewUrl && (
            <div
              style={{
                marginTop: 16,
                padding: 12,
                borderRadius: 10,
                background: 'var(--bg-base)',
                border: '1px solid var(--border-hairline)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 14,
              }}
            >
              <img
                src={gifPreviewUrl}
                alt="GIF Result"
                style={{ height: 76, borderRadius: 6, border: '1px solid var(--border-hairline)' }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ fontSize: 12.5 }}>高清 GIF 已合成</strong>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  实际大小：{(gifSizeBytes / (1024 * 1024)).toFixed(2)} MB
                </div>
              </div>
              <button className="studio-cta-btn" onClick={onDownloadGif}>
                <Download size={14} /> 下载 GIF
              </button>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div
          className="between"
          style={{
            padding: '12px 18px',
            borderTop: '1px solid var(--border-hairline)',
            background: 'rgba(11, 13, 19, 0.9)',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div className="row" style={{ gap: 14 }}>
            <div className="row" style={{ gap: 6 }}>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>FPS</span>
              <select value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                <option value={8}>8 FPS</option>
                <option value={12}>12 FPS</option>
                <option value={18}>18 FPS</option>
                <option value={24}>24 FPS</option>
              </select>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>宽度</span>
              <select value={width} onChange={(e) => setWidth(Number(e.target.value))}>
                <option value={640}>640px</option>
                <option value={800}>800px</option>
                <option value={1080}>1080px</option>
              </select>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className={`studio-switch ${dither ? 'on' : ''}`}
                onClick={() => setDither((d) => !d)}
              />
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>256 色抖动</span>
            </div>
          </div>

          <div className="row" style={{ gap: 12 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              预估体积 ~{estimatedMb} MB
            </span>
            <button
              className="studio-cta-btn"
              disabled={exporting || selectedFrames.length === 0}
              onClick={() =>
                onExportFrames({
                  mode: 'frames',
                  frameTimestampsMs: selectedFrames.map((f) => f.outputMs),
                  frameDelaysMs: selectedFrames.map((f) => f.delayMs),
                  fps,
                  width,
                  maxColors: 256,
                  dither,
                  speed: 1,
                  loop: 0,
                })
              }
            >
              {exporting ? `编码中 ${exportProgress}%` : '合成并导出 GIF →'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

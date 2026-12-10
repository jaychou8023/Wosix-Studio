import React, { useState } from 'react';
import {
  EyeOff,
  Film,
  Focus,
  HardDrive,
  Mic,
  Palette,
  RotateCcw,
  Scissors,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Type,
  Wand2,
} from 'lucide-react';
import { DetectedIdleSpan } from '../../core/ai-editor-ops';
import { AudioClip, EditProject } from '../../shared/edit-project';
import { DraftSessionMeta, RecordingSessionMeta } from '../../shared/types';
import { StudioSelection } from './MultiTrackTimeline';
import { VoiceoverPanel } from './VoiceoverPanel';

export type RailTab = 'media' | 'ai' | 'voice' | 'zoom' | 'caption' | 'blur' | 'style';

interface LeftRailDrawerProps {
  activeTab: RailTab | null;
  onSelectTab: (tab: RailTab) => void;
  sessions: RecordingSessionMeta[];
  drafts: DraftSessionMeta[];
  storageSummary: string | null;
  activeSessionId: string | null;
  project: EditProject | null;
  pendingIdleSpans: DetectedIdleSpan[];
  onLoadSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onClearAllSessions: () => void;
  onRecoverDraft: (draftId: string) => void;
  onDiscardDraft: (draftId: string) => void;
  onDetectIdleSpans: () => void;
  onAcceptAllIdle: (mode: 'cut' | 'speedup') => void;
  onClearIdleSpans: () => void;
  onAutoPolishZooms: () => void;
  onAutoGenerateCaptions: () => void;
  onStartBlurDraw: () => void;
  onRunNaturalLanguage: (prompt: string) => void;
  onAddZoom: () => void;
  onAddCaption: () => void;
  onSelectBlock: (sel: StudioSelection, sourceMs?: number) => void;
  currentOutputMs: number;
  onUpdateAudioClips: (nextClips: AudioClip[], undoLabel: string) => void;
  onSeekOutput: (outputMs: number) => void;
  onNotify: (msg: string) => void;
}

function formatDur(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export const LeftRailDrawer: React.FC<LeftRailDrawerProps> = React.memo(({
  activeTab,
  onSelectTab,
  sessions,
  drafts,
  storageSummary,
  activeSessionId,
  project,
  pendingIdleSpans,
  onLoadSession,
  onDeleteSession,
  onClearAllSessions,
  onRecoverDraft,
  onDiscardDraft,
  onDetectIdleSpans,
  onAcceptAllIdle,
  onClearIdleSpans,
  onAutoPolishZooms,
  onAutoGenerateCaptions,
  onStartBlurDraw,
  onRunNaturalLanguage,
  onAddZoom,
  onAddCaption,
  onSelectBlock,
  currentOutputMs,
  onUpdateAudioClips,
  onSeekOutput,
  onNotify,
}) => {
  const [prompt, setPrompt] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const railItems: Array<{ id: RailTab; label: string; icon: React.ReactNode }> = [
    { id: 'media', label: '媒体', icon: <Film size={16} /> },
    { id: 'ai', label: 'AI精剪', icon: <Sparkles size={16} /> },
    { id: 'voice', label: '配音', icon: <Mic size={16} /> },
    { id: 'zoom', label: '镜头', icon: <Focus size={16} /> },
    { id: 'caption', label: '字幕', icon: <Type size={16} /> },
    { id: 'blur', label: '打码', icon: <EyeOff size={16} /> },
    { id: 'style', label: '包装', icon: <Palette size={16} /> },
  ];

  const totalIdleSec = (
    pendingIdleSpans.reduce((acc, s) => acc + s.durationMs, 0) / 1000
  ).toFixed(1);

  const submitPrompt = () => {
    if (!prompt.trim()) return;
    onRunNaturalLanguage(prompt.trim());
    setPrompt('');
  };

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      {/* 52px Icon Rail */}
      <nav className="studio-rail">
        {railItems.map((item) => (
          <button
            key={item.id}
            className={`studio-rail-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => onSelectTab(item.id)}
            title={`${item.label}（再次点击收起抽屉）`}
            style={{ position: 'relative' }}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.id === 'media' && drafts.length > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: 6,
                  right: 8,
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: '#f59e0b',
                }}
              />
            )}
          </button>
        ))}
      </nav>

      {/* Collapsible 240px Drawer */}
      {activeTab && (
        <aside className="studio-drawer">
          {activeTab === 'media' && (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, height: '100%' }}>
              <div className="between">
                <strong style={{ fontSize: 12.5 }}>项目媒体 ({sessions.length})</strong>
                {storageSummary && (
                  <span
                    style={{
                      fontSize: 10,
                      color: 'var(--text-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                    title="本地 IndexedDB 存储占用"
                  >
                    <HardDrive size={11} /> {storageSummary}
                  </span>
                )}
              </div>

              {/* Unfinished / Crash-Recovered Drafts */}
              {drafts.length > 0 && (
                <div
                  style={{
                    padding: 9,
                    borderRadius: 9,
                    background: 'rgba(245, 158, 11, 0.1)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div className="row" style={{ gap: 5, fontSize: 11.5, color: '#fbbf24' }}>
                    <RotateCcw size={12} />
                    <strong>发现 {drafts.length} 条异常中断草稿</strong>
                  </div>
                  {drafts.map((d) => (
                    <div
                      key={d.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        paddingTop: 4,
                        borderTop: '1px solid rgba(245, 158, 11, 0.2)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--text-primary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {d.title || d.id}
                      </div>
                      <div className="between" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        <span>{d.chunkCount} 分片 · {formatDur(d.durationMs)}</span>
                        <div className="row" style={{ gap: 4 }}>
                          <button
                            className="studio-icon-btn active"
                            style={{ padding: '2px 6px', fontSize: 10.5 }}
                            onClick={() => onRecoverDraft(d.id)}
                          >
                            恢复
                          </button>
                          <button
                            className="studio-icon-btn"
                            style={{ padding: '2px 5px', fontSize: 10.5 }}
                            onClick={() => onDiscardDraft(d.id)}
                          >
                            丢弃
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {sessions.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: 12, paddingTop: 24, textAlign: 'center' }}>
                    暂无录制记录
                  </div>
                ) : (
                  sessions.map((s) => {
                    const active = s.id === activeSessionId;
                    return (
                      <div
                        key={s.id}
                        onClick={() => onLoadSession(s.id)}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          cursor: 'pointer',
                          background: active ? 'rgba(124, 92, 255, 0.14)' : 'var(--bg-elevated)',
                          border: active
                            ? '1px solid var(--border-active)'
                            : '1px solid var(--border-hairline)',
                          transition: 'border-color 0.15s ease',
                        }}
                      >
                        <div className="between" style={{ gap: 6 }}>
                          <strong
                            style={{
                              fontSize: 12,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {s.title || s.id}
                          </strong>
                          <button
                            className="studio-icon-btn"
                            style={{ padding: 3 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteSession(s.id);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <div className="between" style={{ marginTop: 6, fontSize: 11, color: 'var(--text-muted)' }}>
                          <span>{formatDur(s.durationMs)}</span>
                          <span>{s.width}×{s.height}</span>
                          <span style={{ color: s.isRawCapture ? '#38bdf8' : 'var(--text-muted)' }}>
                            {s.isRawCapture ? 'EDL' : '兼容'}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Privacy Wipe All Local Recordings */}
              {sessions.length > 0 && (
                <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 8 }}>
                  {confirmClearAll ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 11, color: '#fda4af' }}>
                        确认清空全部未打码原片与配音？此操作不可撤销。
                      </div>
                      <div className="grid-2">
                        <button
                          className="danger"
                          style={{ padding: '5px 8px', fontSize: 11 }}
                          onClick={() => {
                            setConfirmClearAll(false);
                            onClearAllSessions();
                          }}
                        >
                          确认清空
                        </button>
                        <button
                          className="studio-icon-btn"
                          style={{ padding: '5px 8px', fontSize: 11, justifyContent: 'center' }}
                          onClick={() => setConfirmClearAll(false)}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      className="studio-icon-btn"
                      style={{ width: '100%', justifyContent: 'center', fontSize: 11, color: '#fca5a5' }}
                      onClick={() => setConfirmClearAll(true)}
                    >
                      <ShieldAlert size={12} /> 一键清空本地原片
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'ai' && (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, height: '100%' }}>
              <div className="row" style={{ gap: 6 }}>
                <Sparkles size={15} color="#00d2ff" />
                <strong style={{ fontSize: 13 }}>AI 智能精剪</strong>
                <span
                  style={{
                    fontSize: 10,
                    padding: '1px 6px',
                    borderRadius: 999,
                    background: 'rgba(0, 210, 255, 0.16)',
                    color: '#38bdf8',
                    fontWeight: 600,
                  }}
                >
                  Copilot v2
                </span>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 9 }}>
                {/* Primary Glowing Idle Trim Card */}
                <div className="ai-copilot-card">
                  <div className="row" style={{ gap: 7 }}>
                    <Scissors size={14} color="#f43f5e" />
                    <strong style={{ fontSize: 12 }}>
                      一键删空镜
                      {pendingIdleSpans.length > 0 && `（检测到 ${pendingIdleSpans.length} 处）`}
                    </strong>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                    {pendingIdleSpans.length > 0
                      ? `已在视频轨标红待删空段，预计缩短 ${totalIdleSec}s，可逐段采纳或一键应用。`
                      : '先在时间轴高亮标出等待/加载空段，预览无误后再采纳删除。'}
                  </div>

                  {pendingIdleSpans.length === 0 ? (
                    <button className="studio-cta-btn" style={{ width: '100%', justifyContent: 'center' }} onClick={onDetectIdleSpans}>
                      <Wand2 size={13} /> 扫描待删空镜
                    </button>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="grid-2">
                        <button
                          className="studio-cta-btn"
                          style={{ justifyContent: 'center', padding: '5px 8px', fontSize: 11.5 }}
                          onClick={() => onAcceptAllIdle('cut')}
                        >
                          全部删除
                        </button>
                        <button
                          style={{ padding: '5px 8px', fontSize: 11.5, background: 'var(--bg-elevated)' }}
                          onClick={() => onAcceptAllIdle('speedup')}
                        >
                          全部 3x 加速
                        </button>
                      </div>
                      <button
                        className="studio-icon-btn"
                        style={{ width: '100%', fontSize: 11 }}
                        onClick={onClearIdleSpans}
                      >
                        忽略全部高亮
                      </button>
                    </div>
                  )}
                </div>

                {/* Secondary AI Cards */}
                <div className="ai-sub-card" onClick={onAutoPolishZooms}>
                  <div className="row" style={{ gap: 6 }}>
                    <Focus size={14} color="#a78bfa" />
                    <strong style={{ fontSize: 12 }}>平滑镜头节奏</strong>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    合并相近抖动缩放并统一缓动，保留人工精修镜头。
                  </div>
                </div>

                <div className="ai-sub-card" onClick={onAutoGenerateCaptions}>
                  <div className="row" style={{ gap: 6 }}>
                    <Type size={14} color="#fbbf24" />
                    <strong style={{ fontSize: 12 }}>AI 生成步骤字幕</strong>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    按点击与输入语义自动生成结构化演示字幕。
                  </div>
                </div>

                <div className="ai-sub-card" onClick={onStartBlurDraw}>
                  <div className="row" style={{ gap: 6 }}>
                    <EyeOff size={14} color="#22d3ee" />
                    <strong style={{ fontSize: 12 }}>隐私脱敏打码</strong>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    在预览画面直接框选内网 IP、密码或 Token 一键模糊。
                  </div>
                </div>
              </div>

              {/* Persistent Natural Language AI Prompt Input */}
              <div
                style={{
                  borderTop: '1px solid var(--border-hairline)',
                  paddingTop: 10,
                  display: 'flex',
                  gap: 6,
                }}
              >
                <input
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submitPrompt()}
                  placeholder="输入指令：剪掉前5秒并2倍速..."
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'var(--bg-base)',
                    border: '1px solid var(--border-hover)',
                    borderRadius: 9,
                    padding: '7px 9px',
                    fontSize: 11.5,
                  }}
                />
                <button
                  className="studio-cta-btn"
                  style={{ padding: '0 10px', borderRadius: 9 }}
                  onClick={submitPrompt}
                  title="执行 AI 自然语言剪辑指令"
                >
                  <Send size={13} />
                </button>
              </div>
            </div>
          )}

          {activeTab === 'zoom' && (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, height: '100%' }}>
              <div className="between">
                <strong style={{ fontSize: 12.5 }}>智能镜头 ({project?.zooms.length ?? 0})</strong>
                <button className="studio-icon-btn active" onClick={onAddZoom}>+ 新增</button>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(project?.zooms ?? []).map((z, i) => (
                  <div
                    key={z.id}
                    className="ai-sub-card"
                    style={{ padding: 8 }}
                    onClick={() => onSelectBlock({ kind: 'zoom', id: z.id }, z.startMs)}
                  >
                    <div className="between" style={{ fontSize: 11.5 }}>
                      <strong style={{ color: '#c4b5fd' }}>
                        镜头 {i + 1} · {z.scale.toFixed(1)}x {z.aiGenerated !== false ? '✦' : ''}
                      </strong>
                      <span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                        {(z.startMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'caption' && (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, height: '100%' }}>
              <div className="between">
                <strong style={{ fontSize: 12.5 }}>步骤字幕 ({project?.captions.length ?? 0})</strong>
                <button className="studio-icon-btn active" onClick={onAddCaption}>+ 新增</button>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(project?.captions ?? []).map((c) => (
                  <div
                    key={c.id}
                    className="ai-sub-card"
                    style={{ padding: 8 }}
                    onClick={() => onSelectBlock({ kind: 'caption', id: c.id }, c.startMs)}
                  >
                    <div style={{ fontSize: 11.5, color: '#fde68a' }}>
                      {c.text} {c.aiGenerated ? '✦' : ''}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {(c.startMs / 1000).toFixed(1)}s – {(c.endMs / 1000).toFixed(1)}s
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'blur' && (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, height: '100%' }}>
              <div className="between">
                <strong style={{ fontSize: 12.5 }}>脱敏打码 ({project?.annotations.length ?? 0})</strong>
                <button className="studio-icon-btn active" onClick={onStartBlurDraw}>+ 框选</button>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(project?.annotations ?? []).map((a) => (
                  <div
                    key={a.id}
                    className="ai-sub-card"
                    style={{ padding: 8 }}
                    onClick={() => onSelectBlock({ kind: 'annotation', id: a.id }, a.startMs)}
                  >
                    <div className="between" style={{ fontSize: 11.5 }}>
                      <strong style={{ color: '#67e8f9' }}>{a.label || a.type.toUpperCase()}</strong>
                      <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        {(a.startMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'voice' && (
            <div style={{ padding: 12, height: '100%', overflowY: 'auto' }}>
              <VoiceoverPanel
                project={project}
                currentOutputMs={currentOutputMs}
                onUpdateAudioClips={onUpdateAudioClips}
                onSeekOutput={onSeekOutput}
                onNotify={onNotify}
              />
            </div>
          )}

          {activeTab === 'style' && (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: 12.5 }}>画布与品牌包装</strong>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.6 }}>
                在右侧检查器的「画布 / 动效 / 光标」分段中，可实时切换 16:9 / 9:16 / 1:1 比例、渐变背景、圆角边距与品牌水印。
              </div>
            </div>
          )}
        </aside>
      )}
    </div>
  );
});

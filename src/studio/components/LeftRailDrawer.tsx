import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  EyeOff,
  Film,
  Focus,
  HardDrive,
  Image as ImageIcon,
  ImagePlus,
  Mic,
  Palette,
  Plus,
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
import { invalidateBrandAsset, preloadBrandAsset } from '../../core/asset-cache';
import {
  loadCustomBrandPresets,
  saveBrandAsset,
  saveCustomBrandPresets,
} from '../../core/storage';
import {
  applyBrandPreset,
  BrandPreset,
  BUILTIN_BRAND_PRESETS,
  BUILTIN_WALLPAPERS,
  createCustomBrandPreset,
  resolveWallpaperUrl,
} from '../../shared/brand-presets';
import {
  AudioClip,
  CanvasStyle,
  createDefaultBackgroundStyle,
  createDefaultCoverPageStyle,
  createDefaultIntroCardStyle,
  createDefaultOutroCardStyle,
  createDefaultWindowChromeStyle,
  EditProject,
} from '../../shared/edit-project';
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
  protectCaptionsAndAudio?: boolean;
  onToggleProtectCaptionsAndAudio?: (value: boolean) => void;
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
  onUpdateProject?: (updater: (prev: EditProject) => EditProject, label?: string) => void;
  onClearSelection?: () => void;
  coverPreviewDataUrl?: string | null;
  onCaptureCurrentCover?: () => void;
  onUploadCoverFile?: (file: File) => void;
  onDownloadCoverPng?: () => void;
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
  protectCaptionsAndAudio = true,
  onToggleProtectCaptionsAndAudio,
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
  onUpdateProject,
  onClearSelection,
  coverPreviewDataUrl,
  onCaptureCurrentCover,
  onUploadCoverFile,
  onDownloadCoverPng,
}) => {
  const [prompt, setPrompt] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [customPresets, setCustomPresets] = useState<BrandPreset[]>([]);
  const [addingPreset, setAddingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const customBgInputRef = useRef<HTMLInputElement | null>(null);
  const customCoverInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    loadCustomBrandPresets()
      .then(setCustomPresets)
      .catch(() => {});
  }, []);

  const updateStyle = (partial: Partial<CanvasStyle>, label = '更新包装样式') => {
    if (!onUpdateProject) return;
    onUpdateProject(
      (prev) => ({
        ...prev,
        style: { ...prev.style, ...partial },
      }),
      label
    );
  };

  const handleApplyPreset = (preset: BrandPreset) => {
    if (!onUpdateProject) return;
    onUpdateProject(
      (prev) => ({
        ...prev,
        style: applyBrandPreset(prev.style, preset),
      }),
      `应用品牌模板：${preset.name}`
    );
    onClearSelection?.();
    onNotify(`已应用「${preset.name}」品牌模板（Cmd+Z 可撤销）`);
  };

  const handleSaveCustomPreset = async () => {
    if (!project) return;
    const name = newPresetName.trim() || `我的模板 ${customPresets.length + 1}`;
    const preset = createCustomBrandPreset(name, project.style);
    const nextList = [preset, ...customPresets];
    setCustomPresets(nextList);
    setNewPresetName('');
    setAddingPreset(false);
    await saveCustomBrandPresets(nextList);
    onNotify(`已保存自定义模板「${preset.name}」`);
  };

  const handleDeleteCustomPreset = async (id: string) => {
    const nextList = customPresets.filter((p) => p.id !== id);
    setCustomPresets(nextList);
    await saveCustomBrandPresets(nextList);
    onNotify('已删除自定义模板');
  };

  const handleUploadCustomBg = async (file: File | undefined) => {
    if (!file || !project || !onUpdateProject) return;
    const key = `bg_${Date.now().toString(36)}`;
    await saveBrandAsset(key, file);
    invalidateBrandAsset(key);
    await preloadBrandAsset(key);
    const prevBg = project.style.background ?? createDefaultBackgroundStyle();
    updateStyle(
      {
        background: {
          ...prevBg,
          type: 'custom-image',
          customImageKey: key,
        },
        activePresetId: undefined,
      },
      '上传自定义背景图'
    );
    onNotify(`已设置自定义背景：${file.name}`);
  };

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
                        {s.thumbnailDataUrl && (
                          <div
                            style={{
                              width: '100%',
                              aspectRatio: '16 / 9',
                              borderRadius: 6,
                              overflow: 'hidden',
                              marginBottom: 7,
                              background: '#0b0d14',
                              border: '1px solid rgba(255,255,255,0.08)',
                            }}
                          >
                            <img
                              src={s.thumbnailDataUrl}
                              alt={s.title || s.id}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                          </div>
                        )}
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
                      : '先在时间轴高亮标出等待/加载空段（≥3s），预览无误后再采纳删除。'}
                  </div>
                  {onToggleProtectCaptionsAndAudio && (
                    <label
                      className="row"
                      style={{
                        gap: 6,
                        fontSize: 11,
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        padding: '3px 6px',
                        borderRadius: 6,
                        background: 'rgba(255,255,255,0.04)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={protectCaptionsAndAudio}
                        onChange={(e) => onToggleProtectCaptionsAndAudio(e.target.checked)}
                      />
                      保护字幕与配音时段（不误剪讲解）
                    </label>
                  )}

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
                onUpdateProject={onUpdateProject}
                onSeekOutput={onSeekOutput}
                onNotify={onNotify}
              />
            </div>
          )}

          {activeTab === 'style' && (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12, height: '100%', overflowY: 'auto' }}>
              <div className="between">
                <strong style={{ fontSize: 12.5 }}>品牌模板库</strong>
                {project && (
                  <button
                    className="studio-icon-btn active"
                    style={{ padding: '2px 7px', fontSize: 10.5 }}
                    onClick={() => setAddingPreset((v) => !v)}
                  >
                    <Plus size={11} /> 存为模板
                  </button>
                )}
              </div>

              {addingPreset && project && (
                <div style={{ display: 'flex', gap: 5 }}>
                  <input
                    autoFocus
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSaveCustomPreset()}
                    placeholder="输入模板名称..."
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: '5px 7px',
                      fontSize: 11,
                      background: 'var(--bg-base)',
                      border: '1px solid var(--border-active)',
                      borderRadius: 7,
                    }}
                  />
                  <button
                    className="studio-cta-btn"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    onClick={handleSaveCustomPreset}
                  >
                    <Check size={12} />
                  </button>
                </div>
              )}

              {/* Built-in + Custom Brand Presets */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {[...BUILTIN_BRAND_PRESETS, ...customPresets].map((preset) => {
                  const isActive = project?.style.activePresetId === preset.id;
                  const wpUrl = preset.previewWallpaperId
                    ? resolveWallpaperUrl(preset.previewWallpaperId)
                    : null;
                  return (
                    <div
                      key={preset.id}
                      onClick={() => handleApplyPreset(preset)}
                      style={{
                        padding: 8,
                        borderRadius: 9,
                        cursor: 'pointer',
                        background: isActive ? 'rgba(124, 92, 255, 0.16)' : 'var(--bg-elevated)',
                        border: isActive
                          ? '1.5px solid #00d2ff'
                          : '1px solid var(--border-hairline)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div
                        style={{
                          width: 44,
                          height: 28,
                          borderRadius: 6,
                          flexShrink: 0,
                          overflow: 'hidden',
                          background: `linear-gradient(135deg, ${preset.previewGradient[0]}, ${preset.previewGradient[1]})`,
                          border: '1px solid rgba(255,255,255,0.14)',
                        }}
                      >
                        {wpUrl && (
                          <img
                            src={wpUrl}
                            alt={preset.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="between" style={{ gap: 4 }}>
                          <strong
                            style={{
                              fontSize: 11.5,
                              color: 'var(--text-primary)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {preset.name}
                          </strong>
                          {!preset.builtIn && (
                            <button
                              className="studio-icon-btn"
                              style={{ padding: 2 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteCustomPreset(preset.id);
                              }}
                              title="删除自定义模板"
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 10,
                            color: 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {preset.description}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 6 Built-in Wallpapers + Custom Upload + Gradient */}
              {project && (
                <>
                  <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 10 }}>
                    <div className="between" style={{ marginBottom: 7 }}>
                      <strong style={{ fontSize: 12 }}>内置高清壁纸</strong>
                      <button
                        className="studio-icon-btn"
                        style={{ padding: '2px 6px', fontSize: 10 }}
                        onClick={() => {
                          const prevBg = project.style.background ?? createDefaultBackgroundStyle();
                          updateStyle(
                            {
                              background: { ...prevBg, type: 'gradient' },
                              activePresetId: undefined,
                            },
                            '切回极简渐变背景'
                          );
                        }}
                      >
                        极简渐变
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                      {BUILTIN_WALLPAPERS.map((wp) => {
                        const active =
                          project.style.background?.type === 'wallpaper' &&
                          project.style.background.wallpaperId === wp.id;
                        const url = resolveWallpaperUrl(wp.id);
                        return (
                          <button
                            key={wp.id}
                            title={`${wp.name} · ${wp.sceneHint}`}
                            onClick={() => {
                              const prevBg = project.style.background ?? createDefaultBackgroundStyle();
                              updateStyle(
                                {
                                  backgroundGradient: wp.fallbackGradient,
                                  background: {
                                    ...prevBg,
                                    type: 'wallpaper',
                                    wallpaperId: wp.id,
                                  },
                                  activePresetId: undefined,
                                },
                                `切换壁纸：${wp.name}`
                              );
                            }}
                            style={{
                              position: 'relative',
                              height: 44,
                              padding: 0,
                              borderRadius: 7,
                              overflow: 'hidden',
                              border: active ? '2px solid #00d2ff' : '1px solid var(--border-hover)',
                              background: `linear-gradient(135deg, ${wp.fallbackGradient[0]}, ${wp.fallbackGradient[1]})`,
                            }}
                          >
                            {url && (
                              <img
                                src={url}
                                alt={wp.name}
                                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                              />
                            )}
                            <span
                              style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                bottom: 0,
                                fontSize: 9,
                                padding: '1px 3px',
                                background: 'rgba(2,6,23,0.68)',
                                color: '#f8fafc',
                                textAlign: 'center',
                              }}
                            >
                              {wp.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <input
                      ref={customBgInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        handleUploadCustomBg(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      className="studio-icon-btn"
                      style={{
                        width: '100%',
                        justifyContent: 'center',
                        marginTop: 7,
                        padding: '6px 8px',
                        fontSize: 11,
                        background: 'var(--bg-elevated)',
                      }}
                      onClick={() => customBgInputRef.current?.click()}
                    >
                      <ImagePlus size={12} /> 上传自定义背景图
                    </button>
                  </div>

                  {/* Video Cover Page Panel */}
                  <div
                    style={{
                      borderTop: '1px solid var(--border-hairline)',
                      paddingTop: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    {(() => {
                      const cover = project.style.cover ?? createDefaultCoverPageStyle();
                      return (
                        <>
                          <div className="between">
                            <strong style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              <ImageIcon size={12} color="#fbbf24" /> 视频封面页
                            </strong>
                            <button
                              type="button"
                              className={`studio-switch ${cover.enabled ? 'on' : ''}`}
                              onClick={() =>
                                updateStyle(
                                  { cover: { ...cover, enabled: !cover.enabled } },
                                  cover.enabled ? '关闭视频封面页' : '开启视频封面页'
                                )
                              }
                            />
                          </div>

                          {coverPreviewDataUrl && (
                            <div
                              style={{
                                width: '100%',
                                aspectRatio: '16 / 9',
                                borderRadius: 7,
                                overflow: 'hidden',
                                border: '1px solid rgba(251, 191, 36, 0.35)',
                                background: '#0b0d14',
                              }}
                            >
                              <img
                                src={coverPreviewDataUrl}
                                alt="视频封面预览"
                                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                              />
                            </div>
                          )}

                          <div className="grid-2">
                            <button
                              className={`studio-icon-btn ${cover.mode === 'poster-frame' ? 'active' : ''}`}
                              style={{ justifyContent: 'center', padding: '4px 6px', fontSize: 10.5 }}
                              onClick={() =>
                                updateStyle(
                                  { cover: { ...cover, enabled: true, mode: 'poster-frame' } },
                                  '封面模式：首帧定格'
                                )
                              }
                            >
                              首帧定格
                            </button>
                            <button
                              className={`studio-icon-btn ${cover.mode === 'intro-backdrop' ? 'active' : ''}`}
                              style={{ justifyContent: 'center', padding: '4px 6px', fontSize: 10.5 }}
                              onClick={() => {
                                const curIntro = project.style.introCard ?? createDefaultIntroCardStyle();
                                updateStyle(
                                  {
                                    cover: { ...cover, enabled: true, mode: 'intro-backdrop' },
                                    introCard: { ...curIntro, enabled: true },
                                  },
                                  '封面模式：片头背景'
                                );
                              }}
                            >
                              片头背景
                            </button>
                          </div>

                          {cover.mode === 'poster-frame' && (
                            <>
                              <div className="between" style={{ fontSize: 11 }}>
                                <span style={{ color: 'var(--text-muted)' }}>定格时长</span>
                                <div className="row" style={{ gap: 3 }}>
                                  {[200, 300, 500, 1000].map((ms) => (
                                    <button
                                      key={ms}
                                      className={`studio-icon-btn ${cover.durationMs === ms ? 'active' : ''}`}
                                      style={{ padding: '2px 5px', fontSize: 10 }}
                                      onClick={() =>
                                        updateStyle(
                                          { cover: { ...cover, enabled: true, durationMs: ms } },
                                          `封面时长 ${(ms / 1000).toFixed(1)}s`
                                        )
                                      }
                                    >
                                      {(ms / 1000).toFixed(1)}s
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <div className="between" style={{ fontSize: 11 }}>
                                <span style={{ color: 'var(--text-muted)' }}>叠加封面标题</span>
                                <button
                                  type="button"
                                  className={`studio-switch ${cover.showTitleOverlay ? 'on' : ''}`}
                                  onClick={() =>
                                    updateStyle(
                                      { cover: { ...cover, showTitleOverlay: !cover.showTitleOverlay } },
                                      cover.showTitleOverlay ? '关闭封面标题叠加' : '开启封面标题叠加'
                                    )
                                  }
                                />
                              </div>
                              {cover.showTitleOverlay && (
                                <input
                                  value={cover.title ?? ''}
                                  placeholder="输入封面主标题..."
                                  onChange={(e) =>
                                    updateStyle(
                                      { cover: { ...cover, enabled: true, title: e.target.value } },
                                      '编辑封面主标题'
                                    )
                                  }
                                  style={{
                                    width: '100%',
                                    padding: '4px 7px',
                                    fontSize: 11,
                                    background: 'var(--bg-base)',
                                    border: '1px solid var(--border-hairline)',
                                    borderRadius: 6,
                                  }}
                                />
                              )}
                            </>
                          )}

                          <div className="grid-2">
                            {onCaptureCurrentCover && (
                              <button
                                className="studio-icon-btn"
                                style={{ justifyContent: 'center', padding: '5px 6px', fontSize: 10.5, background: 'var(--bg-elevated)' }}
                                onClick={onCaptureCurrentCover}
                              >
                                <Camera size={11} /> 截取当前帧
                              </button>
                            )}
                            {onUploadCoverFile && (
                              <>
                                <input
                                  ref={customCoverInputRef}
                                  type="file"
                                  accept="image/*"
                                  style={{ display: 'none' }}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) onUploadCoverFile(f);
                                    e.target.value = '';
                                  }}
                                />
                                <button
                                  className="studio-icon-btn"
                                  style={{ justifyContent: 'center', padding: '5px 6px', fontSize: 10.5, background: 'var(--bg-elevated)' }}
                                  onClick={() => customCoverInputRef.current?.click()}
                                >
                                  <ImagePlus size={11} /> 上传封面
                                </button>
                              </>
                            )}
                          </div>

                          {coverPreviewDataUrl && onDownloadCoverPng && (
                            <button
                              className="studio-icon-btn"
                              style={{ width: '100%', justifyContent: 'center', padding: '5px 8px', fontSize: 10.5 }}
                              onClick={onDownloadCoverPng}
                            >
                              <Download size={11} /> 下载封面图 (PNG)
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {/* Quick Packaging Toggles */}
                  <div
                    style={{
                      borderTop: '1px solid var(--border-hairline)',
                      paddingTop: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: 12 }}>快捷开关</strong>
                    {(() => {
                      const chrome = project.style.windowChrome ?? createDefaultWindowChromeStyle();
                      const intro = project.style.introCard ?? createDefaultIntroCardStyle();
                      const outro = project.style.outroCard ?? createDefaultOutroCardStyle();
                      return (
                        <>
                          <div className="between" style={{ fontSize: 11.5 }}>
                            <span>macOS 浏览器外壳</span>
                            <button
                              type="button"
                              className={`studio-switch ${chrome.enabled ? 'on' : ''}`}
                              onClick={() =>
                                updateStyle(
                                  { windowChrome: { ...chrome, enabled: !chrome.enabled } },
                                  chrome.enabled ? '关闭浏览器外壳' : '开启浏览器外壳'
                                )
                              }
                            />
                          </div>
                          <div className="between" style={{ fontSize: 11.5 }}>
                            <span>模拟地址栏</span>
                            <button
                              type="button"
                              className={`studio-switch ${chrome.enabled && chrome.showAddressBar ? 'on' : ''}`}
                              onClick={() =>
                                updateStyle(
                                  {
                                    windowChrome: {
                                      ...chrome,
                                      enabled: true,
                                      showAddressBar: !chrome.showAddressBar,
                                    },
                                  },
                                  '切换模拟地址栏'
                                )
                              }
                            />
                          </div>
                          <div className="between" style={{ fontSize: 11.5 }}>
                            <span>片头标题卡</span>
                            <button
                              type="button"
                              className={`studio-switch ${intro.enabled ? 'on' : ''}`}
                              onClick={() =>
                                updateStyle(
                                  { introCard: { ...intro, enabled: !intro.enabled } },
                                  intro.enabled ? '关闭片头标题卡' : '开启片头标题卡'
                                )
                              }
                            />
                          </div>
                          <div className="between" style={{ fontSize: 11.5 }}>
                            <span>片尾 CTA 落版</span>
                            <button
                              type="button"
                              className={`studio-switch ${outro.enabled ? 'on' : ''}`}
                              onClick={() =>
                                updateStyle(
                                  { outroCard: { ...outro, enabled: !outro.enabled } },
                                  outro.enabled ? '关闭片尾落版' : '开启片尾落版'
                                )
                              }
                            />
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
      )}
    </div>
  );
});

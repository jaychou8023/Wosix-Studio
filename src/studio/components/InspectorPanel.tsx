import React, { useRef, useState } from 'react';
import { ArrowLeft, ImagePlus, RotateCcw } from 'lucide-react';
import { invalidateBrandAsset, preloadBrandAsset } from '../../core/asset-cache';
import { CINEMATIC_SHOT_LABELS } from '../../core/cinematic-choreographer';
import { saveBrandAsset } from '../../core/storage';
import {
  BUILTIN_WALLPAPERS,
  resolveWallpaperUrl,
  SHADOW_PRESETS,
  ShadowPresetId,
} from '../../shared/brand-presets';
import {
  AspectRatioPreset,
  BackgroundStyle,
  BackgroundType,
  Camera3DFocusMode,
  Camera3DPreset,
  Camera3DStyle,
  Camera3DTransitionMode,
  CanvasStyle,
  CinematicShotId,
  createDefaultBackgroundStyle,
  createDefaultCamera3DStyle,
  createDefaultIntroCardStyle,
  createDefaultOutroCardStyle,
  createDefaultShadowStyle,
  createDefaultWindowChromeStyle,
  EditProject,
  IntroCardStyle,
  OutroCardStyle,
  ShadowStyle,
  WindowChromeStyle,
  applyCamera3DPreset,
} from '../../shared/edit-project';
import { SpringPreset } from '../../shared/types';
import { StudioSelection } from './MultiTrackTimeline';

interface InspectorPanelProps {
  project: EditProject;
  selection: StudioSelection;
  onClearSelection: () => void;
  onUpdateProject: (updater: (prev: EditProject) => EditProject, label?: string) => void;
}

const GRADIENT_PRESETS: Array<{ name: string; value: [string, string] }> = [
  { name: '深空靛蓝', value: ['#0f172a', '#1e1b4b'] },
  { name: '极光青紫', value: ['#0ea5e9', '#6366f1'] },
  { name: '曜石暗灰', value: ['#111827', '#1f2937'] },
  { name: '暖橙暗夜', value: ['#31102f', '#9a3412'] },
];

type InspectorTab = 'canvas' | 'camera3d' | 'motion-cursor';

export const InspectorPanel: React.FC<InspectorPanelProps> = React.memo(({
  project,
  selection,
  onClearSelection,
  onUpdateProject,
}) => {
  const [tab, setTab] = useState<InspectorTab>('canvas');
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const introLogoInputRef = useRef<HTMLInputElement | null>(null);
  const outroLogoInputRef = useRef<HTMLInputElement | null>(null);
  const outroQrInputRef = useRef<HTMLInputElement | null>(null);

  const updateStyle = (partial: Partial<CanvasStyle>, label = '修改画布样式') => {
    onUpdateProject(
      (prev) => ({
        ...prev,
        style: { ...prev.style, ...partial },
      }),
      label
    );
  };

  const uploadBrandImage = async (
    file: File | undefined,
    prefix: string,
    onSaved: (key: string) => void
  ) => {
    if (!file) return;
    const key = `${prefix}_${Date.now().toString(36)}`;
    await saveBrandAsset(key, file);
    invalidateBrandAsset(key);
    await preloadBrandAsset(key);
    onSaved(key);
  };

  const selectedClip =
    selection?.kind === 'clip' ? project.clips.find((c) => c.id === selection.id) : null;
  const selectedZoom =
    selection?.kind === 'zoom' ? project.zooms.find((z) => z.id === selection.id) : null;
  const selectedCaption =
    selection?.kind === 'caption' ? project.captions.find((c) => c.id === selection.id) : null;
  const selectedAnnotation =
    selection?.kind === 'annotation'
      ? project.annotations.find((a) => a.id === selection.id)
      : null;

  const hasContextSelection = Boolean(
    selectedClip || selectedZoom || selectedCaption || selectedAnnotation
  );

  const bg: BackgroundStyle = project.style.background ?? createDefaultBackgroundStyle();
  const chrome: WindowChromeStyle = project.style.windowChrome ?? createDefaultWindowChromeStyle();
  const shadow: ShadowStyle = project.style.shadow ?? createDefaultShadowStyle();
  const intro: IntroCardStyle = project.style.introCard ?? createDefaultIntroCardStyle();
  const outro: OutroCardStyle = project.style.outroCard ?? createDefaultOutroCardStyle();

  const updateBg = (patch: Partial<BackgroundStyle>, label = '修改背景设置') =>
    updateStyle({ background: { ...bg, ...patch }, activePresetId: undefined }, label);

  const updateChrome = (patch: Partial<WindowChromeStyle>, label = '修改浏览器外壳') =>
    updateStyle({ windowChrome: { ...chrome, ...patch } }, label);

  const updateShadow = (patch: Partial<ShadowStyle>, label = '调整投影阴影') =>
    updateStyle({ shadow: { ...shadow, ...patch } }, label);

  const updateIntro = (patch: Partial<IntroCardStyle>, label = '编辑片头标题卡') =>
    updateStyle({ introCard: { ...intro, ...patch } }, label);

  const updateOutro = (patch: Partial<OutroCardStyle>, label = '编辑片尾 CTA 落版') =>
    updateStyle({ outroCard: { ...outro, ...patch } }, label);

  return (
    <aside className="studio-inspector">
      {hasContextSelection ? (
        <>
          <div
            className="between"
            style={{
              padding: '10px 14px',
              borderBottom: '1px solid var(--border-hairline)',
            }}
          >
            <strong style={{ fontSize: 12.5 }}>
              {selectedClip && '视频片段属性'}
              {selectedZoom && '镜头缩放属性'}
              {selectedCaption && '字幕块属性'}
              {selectedAnnotation &&
                (selectedAnnotation.type === 'blur' ? '脱敏打码属性' : '标注属性')}
            </strong>
            <button
              className="studio-icon-btn"
              style={{ fontSize: 11, padding: '3px 6px' }}
              onClick={onClearSelection}
            >
              <ArrowLeft size={12} /> 画布
            </button>
          </div>

          <div className="studio-inspector-body">
            {selectedClip && (
              <>
                <div className="field">
                  <label>片段播放倍速</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
                    {[1, 1.5, 2, 3].map((spd) => (
                      <button
                        key={spd}
                        className={selectedClip.speed === spd ? 'primary' : ''}
                        style={{ padding: '5px 0', fontSize: 11.5 }}
                        onClick={() =>
                          onUpdateProject(
                            (prev) => ({
                              ...prev,
                              clips: prev.clips.map((c) =>
                                c.id === selectedClip.id ? { ...c, speed: spd } : c
                              ),
                            }),
                            `片段倍速 ${spd}x`
                          )
                        }
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  源视频区间：{(selectedClip.sourceStartMs / 1000).toFixed(2)}s –{' '}
                  {(selectedClip.sourceEndMs / 1000).toFixed(2)}s
                </div>
              </>
            )}

            {selectedZoom && (
              <>
                <div className="field">
                  <label>放大倍率</label>
                  <div className="studio-slider-row">
                    <input
                      type="range"
                      className="studio-range"
                      min={1.1}
                      max={3.0}
                      step={0.05}
                      value={selectedZoom.scale}
                      onChange={(e) =>
                        onUpdateProject(
                          (prev) => ({
                            ...prev,
                            zooms: prev.zooms.map((z) =>
                              z.id === selectedZoom.id
                                ? { ...z, scale: Number(e.target.value), aiGenerated: false }
                                : z
                            ),
                          }),
                          '调整缩放倍率'
                        )
                      }
                    />
                    <span className="studio-value-pill">{selectedZoom.scale.toFixed(1)}x</span>
                  </div>
                </div>

                <div className="field">
                  <label>弹簧曲线</label>
                  <select
                    value={selectedZoom.springPreset}
                    onChange={(e) =>
                      onUpdateProject(
                        (prev) => ({
                          ...prev,
                          zooms: prev.zooms.map((z) =>
                            z.id === selectedZoom.id
                              ? {
                                  ...z,
                                  springPreset: e.target.value as SpringPreset,
                                  aiGenerated: false,
                                }
                              : z
                          ),
                        }),
                        '调整缩放手感'
                      )
                    }
                  >
                    <option value="slow">Slow 舒缓</option>
                    <option value="smooth">Smooth 丝滑</option>
                    <option value="snappy">Snappy 敏捷</option>
                  </select>
                </div>

                <div className="field">
                  <label>3D 运镜机位</label>
                  <select
                    value={selectedZoom.shotId ?? 'auto'}
                    onChange={(e) =>
                      onUpdateProject(
                        (prev) => ({
                          ...prev,
                          zooms: prev.zooms.map((z) =>
                            z.id === selectedZoom.id
                              ? {
                                  ...z,
                                  shotId: e.target.value as CinematicShotId,
                                  aiGenerated: false,
                                }
                              : z
                          ),
                        }),
                        '调整单段 3D 运镜机位'
                      )
                    }
                  >
                    {(Object.keys(CINEMATIC_SHOT_LABELS) as CinematicShotId[]).map((sid) => (
                      <option key={sid} value={sid}>
                        {CINEMATIC_SHOT_LABELS[sid]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label>起始 (ms)</label>
                    <input
                      type="number"
                      step={100}
                      value={selectedZoom.startMs}
                      onChange={(e) =>
                        onUpdateProject((prev) => ({
                          ...prev,
                          zooms: prev.zooms.map((z) =>
                            z.id === selectedZoom.id
                              ? { ...z, startMs: Math.max(0, Number(e.target.value) || 0), aiGenerated: false }
                              : z
                          ),
                        }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label>结束 (ms)</label>
                    <input
                      type="number"
                      step={100}
                      value={selectedZoom.endMs}
                      onChange={(e) =>
                        onUpdateProject((prev) => ({
                          ...prev,
                          zooms: prev.zooms.map((z) =>
                            z.id === selectedZoom.id
                              ? {
                                  ...z,
                                  endMs: Math.max(z.startMs + 200, Number(e.target.value) || 0),
                                  aiGenerated: false,
                                }
                              : z
                          ),
                        }))
                      }
                    />
                  </div>
                </div>
              </>
            )}

            {selectedCaption && (
              <>
                <div className="field">
                  <label>字幕文案</label>
                  <input
                    value={selectedCaption.text}
                    onChange={(e) =>
                      onUpdateProject(
                        (prev) => ({
                          ...prev,
                          captions: prev.captions.map((c) =>
                            c.id === selectedCaption.id
                              ? { ...c, text: e.target.value, aiGenerated: false }
                              : c
                          ),
                        }),
                        '编辑字幕文案'
                      )
                    }
                  />
                </div>
                <div className="field">
                  <label>字幕位置</label>
                  <select
                    value={selectedCaption.position}
                    onChange={(e) =>
                      onUpdateProject((prev) => ({
                        ...prev,
                        captions: prev.captions.map((c) =>
                          c.id === selectedCaption.id
                            ? { ...c, position: e.target.value as 'bottom' | 'top', aiGenerated: false }
                            : c
                        ),
                      }))
                    }
                  >
                    <option value="bottom">底部居中</option>
                    <option value="top">顶部居中</option>
                  </select>
                </div>
                <div className="field">
                  <label>停留时长</label>
                  <div className="studio-slider-row">
                    <input
                      type="range"
                      className="studio-range"
                      min={500}
                      max={8000}
                      step={100}
                      value={selectedCaption.endMs - selectedCaption.startMs}
                      onChange={(e) => {
                        const dur = Number(e.target.value);
                        onUpdateProject((prev) => ({
                          ...prev,
                          captions: prev.captions.map((c) =>
                            c.id === selectedCaption.id
                              ? { ...c, endMs: c.startMs + dur, aiGenerated: false }
                              : c
                          ),
                        }));
                      }}
                    />
                    <span className="studio-value-pill">
                      {((selectedCaption.endMs - selectedCaption.startMs) / 1000).toFixed(1)}s
                    </span>
                  </div>
                </div>
              </>
            )}

            {selectedAnnotation && (
              <>
                {selectedAnnotation.type === 'blur' ? (
                  <div className="field">
                    <label>模糊强度</label>
                    <div className="studio-slider-row">
                      <input
                        type="range"
                        className="studio-range"
                        min={8}
                        max={32}
                        step={2}
                        value={selectedAnnotation.blurPx ?? 16}
                        onChange={(e) =>
                          onUpdateProject((prev) => ({
                            ...prev,
                            annotations: prev.annotations.map((a) =>
                              a.id === selectedAnnotation.id
                                ? { ...a, blurPx: Number(e.target.value) }
                                : a
                            ),
                          }))
                        }
                      />
                      <span className="studio-value-pill">{selectedAnnotation.blurPx ?? 16}px</span>
                    </div>
                  </div>
                ) : (
                  <div className="field">
                    <label>标注文字</label>
                    <input
                      value={selectedAnnotation.label ?? ''}
                      onChange={(e) =>
                        onUpdateProject((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((a) =>
                            a.id === selectedAnnotation.id ? { ...a, label: e.target.value } : a
                          ),
                        }))
                      }
                    />
                  </div>
                )}

                <div className="grid-2">
                  <div className="field">
                    <label>起始 (ms)</label>
                    <input
                      type="number"
                      step={200}
                      value={selectedAnnotation.startMs}
                      onChange={(e) =>
                        onUpdateProject((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((a) =>
                            a.id === selectedAnnotation.id
                              ? { ...a, startMs: Math.max(0, Number(e.target.value) || 0) }
                              : a
                          ),
                        }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label>结束 (ms)</label>
                    <input
                      type="number"
                      step={200}
                      value={selectedAnnotation.endMs}
                      onChange={(e) =>
                        onUpdateProject((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((a) =>
                            a.id === selectedAnnotation.id
                              ? { ...a, endMs: Math.max(a.startMs + 200, Number(e.target.value) || 0) }
                              : a
                          ),
                        }))
                      }
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      ) : (
        <>
          {/* 3-Segment Inspector Tabs: 画布 / 3D镜头 / 动效·光标 */}
          <div className="studio-inspector-tabs">
            {(
              [
                { id: 'canvas', label: '画布' },
                { id: 'camera3d', label: '3D镜头' },
                { id: 'motion-cursor', label: '动效·光标' },
              ] as Array<{ id: InspectorTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                className={`studio-inspector-tab ${tab === t.id ? 'active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="studio-inspector-body">
            {tab === 'canvas' && (
              <>
                <div className="field">
                  <label>画布比例</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
                    {(['auto', '16:9', '9:16', '1:1'] as AspectRatioPreset[]).map((ar) => {
                      const active = project.style.aspectRatio === ar;
                      return (
                        <button
                          key={ar}
                          style={{
                            padding: '6px 0',
                            fontSize: 11.5,
                            background: active ? 'var(--accent-gradient)' : 'var(--bg-elevated)',
                            borderColor: active ? 'transparent' : 'var(--border-hairline)',
                            color: active ? '#fff' : 'var(--text-secondary)',
                          }}
                          onClick={() => updateStyle({ aspectRatio: ar }, `切换画布比例 ${ar}`)}
                        >
                          {ar === 'auto' ? '原比' : ar}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Background Mode & Wallpaper / Blur / Dim */}
                <div className="field">
                  <label>背景模式</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                    {(
                      [
                        { id: 'gradient', label: '渐变' },
                        { id: 'wallpaper', label: '壁纸' },
                        { id: 'custom-image', label: '自定义' },
                      ] as Array<{ id: BackgroundType; label: string }>
                    ).map((m) => {
                      const active = bg.type === m.id;
                      return (
                        <button
                          key={m.id}
                          style={{
                            padding: '5px 0',
                            fontSize: 11,
                            background: active ? 'var(--accent-gradient)' : 'var(--bg-elevated)',
                            borderColor: active ? 'transparent' : 'var(--border-hairline)',
                            color: active ? '#fff' : 'var(--text-secondary)',
                          }}
                          onClick={() =>
                            updateBg(
                              {
                                type: m.id,
                                wallpaperId: bg.wallpaperId || 'obsidian-silk',
                              },
                              `背景切换：${m.label}`
                            )
                          }
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {bg.type === 'gradient' && (
                  <div className="field">
                    <label>渐变预设</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                      {GRADIENT_PRESETS.map((g) => {
                        const active = project.style.backgroundGradient[0] === g.value[0];
                        return (
                          <button
                            key={g.name}
                            title={g.name}
                            style={{
                              height: 34,
                              borderRadius: 8,
                              padding: 0,
                              background: `linear-gradient(135deg, ${g.value[0]}, ${g.value[1]})`,
                              border: active ? '2px solid #00d2ff' : '1px solid var(--border-hover)',
                              boxShadow: active ? '0 0 12px rgba(0,210,255,0.4)' : 'none',
                            }}
                            onClick={() =>
                              updateStyle({ backgroundGradient: g.value }, `切换背景 ${g.name}`)
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                )}

                {bg.type === 'wallpaper' && (
                  <div className="field">
                    <label>高清壁纸</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                      {BUILTIN_WALLPAPERS.map((wp) => {
                        const active = bg.wallpaperId === wp.id;
                        const url = resolveWallpaperUrl(wp.id);
                        return (
                          <button
                            key={wp.id}
                            title={wp.name}
                            style={{
                              position: 'relative',
                              height: 38,
                              padding: 0,
                              borderRadius: 7,
                              overflow: 'hidden',
                              border: active ? '2px solid #00d2ff' : '1px solid var(--border-hover)',
                              background: `linear-gradient(135deg, ${wp.fallbackGradient[0]}, ${wp.fallbackGradient[1]})`,
                            }}
                            onClick={() =>
                              updateStyle(
                                {
                                  backgroundGradient: wp.fallbackGradient,
                                  background: { ...bg, type: 'wallpaper', wallpaperId: wp.id },
                                  activePresetId: undefined,
                                },
                                `切换壁纸：${wp.name}`
                              )
                            }
                          >
                            {url && (
                              <img
                                src={url}
                                alt={wp.name}
                                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {bg.type === 'custom-image' && (
                  <div className="field">
                    <input
                      ref={bgFileInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        uploadBrandImage(e.target.files?.[0], 'bg', (key) =>
                          updateBg({ type: 'custom-image', customImageKey: key }, '上传自定义背景')
                        );
                        e.target.value = '';
                      }}
                    />
                    <button
                      className="studio-icon-btn"
                      style={{
                        width: '100%',
                        justifyContent: 'center',
                        padding: '6px 8px',
                        fontSize: 11,
                        background: 'var(--bg-elevated)',
                      }}
                      onClick={() => bgFileInputRef.current?.click()}
                    >
                      <ImagePlus size={12} />
                      {bg.customImageKey ? '更换自定义背景图' : '选择本地图片'}
                    </button>
                  </div>
                )}

                {bg.type !== 'gradient' && (
                  <>
                    <div className="field">
                      <label>背景高斯模糊</label>
                      <div className="studio-slider-row">
                        <input
                          type="range"
                          className="studio-range"
                          min={0}
                          max={32}
                          step={1}
                          value={bg.blurPx ?? 0}
                          onChange={(e) => updateBg({ blurPx: Number(e.target.value) })}
                        />
                        <span className="studio-value-pill">{bg.blurPx ?? 0}px</span>
                      </div>
                    </div>
                    <div className="field">
                      <label>背景暗化蒙版</label>
                      <div className="studio-slider-row">
                        <input
                          type="range"
                          className="studio-range"
                          min={0}
                          max={0.65}
                          step={0.05}
                          value={bg.dimOpacity ?? 0}
                          onChange={(e) => updateBg({ dimOpacity: Number(e.target.value) })}
                        />
                        <span className="studio-value-pill">
                          {Math.round((bg.dimOpacity ?? 0) * 100)}%
                        </span>
                      </div>
                    </div>
                  </>
                )}

                <div className="field">
                  <label>边距</label>
                  <div className="studio-slider-row">
                    <input
                      type="range"
                      className="studio-range"
                      min={0}
                      max={64}
                      step={4}
                      value={project.style.padding}
                      onChange={(e) => updateStyle({ padding: Number(e.target.value) })}
                    />
                    <span className="studio-value-pill">{project.style.padding}px</span>
                  </div>
                </div>

                <div className="field">
                  <label>圆角</label>
                  <div className="studio-slider-row">
                    <input
                      type="range"
                      className="studio-range"
                      min={0}
                      max={28}
                      step={2}
                      value={project.style.borderRadius}
                      onChange={(e) => updateStyle({ borderRadius: Number(e.target.value) })}
                    />
                    <span className="studio-value-pill">{project.style.borderRadius}px</span>
                  </div>
                </div>

                <div className="field">
                  <label>品牌水印</label>
                  <input
                    placeholder="例如：Wosix Studio · Demo"
                    value={project.style.watermarkText ?? ''}
                    onChange={(e) => updateStyle({ watermarkText: e.target.value })}
                    style={{ width: '100%' }}
                  />
                </div>

                {/* Window Chrome Section */}
                <div
                  style={{
                    marginTop: 8,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 9,
                  }}
                >
                  <div className="between">
                    <strong style={{ fontSize: 12.5 }}>浏览器窗口外壳</strong>
                    <button
                      type="button"
                      className={`studio-switch ${chrome.enabled ? 'on' : ''}`}
                      onClick={() => updateChrome({ enabled: !chrome.enabled })}
                    />
                  </div>

                  {chrome.enabled && (
                    <>
                      {project.style.camera3d?.enabled && project.style.camera3d.fullBleed && (
                        <div
                          style={{
                            padding: '6px 8px',
                            borderRadius: 7,
                            fontSize: 11,
                            lineHeight: 1.45,
                            background: 'rgba(245, 158, 11, 0.12)',
                            border: '1px solid rgba(245, 158, 11, 0.3)',
                            color: '#fde68a',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 5,
                          }}
                        >
                          <span>当前为 3D 铺满画布模式，浏览器外壳已隐藏。</span>
                          <button
                            type="button"
                            className="studio-icon-btn active"
                            style={{ alignSelf: 'flex-start', padding: '2px 7px', fontSize: 10.5 }}
                            onClick={() =>
                              updateStyle(
                                { camera3d: { ...project.style.camera3d!, fullBleed: false } },
                                '切换为 3D 悬浮卡片以显示外壳'
                              )
                            }
                          >
                            切为 3D 悬浮卡片
                          </button>
                        </div>
                      )}
                      <div className="grid-2">
                        {(['dark', 'light'] as const).map((th) => (
                          <button
                            key={th}
                            style={{
                              padding: '5px 0',
                              fontSize: 11,
                              background:
                                chrome.theme === th ? 'var(--accent-gradient)' : 'var(--bg-elevated)',
                              borderColor:
                                chrome.theme === th ? 'transparent' : 'var(--border-hairline)',
                              color: chrome.theme === th ? '#fff' : 'var(--text-secondary)',
                            }}
                            onClick={() => updateChrome({ theme: th })}
                          >
                            {th === 'dark' ? '深色毛玻璃' : '浅色毛玻璃'}
                          </button>
                        ))}
                      </div>
                      <div className="between">
                        <span style={{ fontSize: 12 }}>红黄绿交通灯</span>
                        <button
                          type="button"
                          className={`studio-switch ${chrome.showTrafficLights ? 'on' : ''}`}
                          onClick={() => updateChrome({ showTrafficLights: !chrome.showTrafficLights })}
                        />
                      </div>
                      <div className="between">
                        <span style={{ fontSize: 12 }}>模拟地址栏</span>
                        <button
                          type="button"
                          className={`studio-switch ${chrome.showAddressBar ? 'on' : ''}`}
                          onClick={() => updateChrome({ showAddressBar: !chrome.showAddressBar })}
                        />
                      </div>
                      {chrome.showAddressBar && (
                        <div className="field">
                          <label>地址栏 URL</label>
                          <input
                            placeholder="留空自动使用录制页域名"
                            value={chrome.urlText ?? ''}
                            onChange={(e) => updateChrome({ urlText: e.target.value })}
                            style={{ width: '100%' }}
                          />
                        </div>
                      )}
                      <div className="field">
                        <label>高光描边</label>
                        <div className="studio-slider-row">
                          <input
                            type="range"
                            className="studio-range"
                            min={0}
                            max={0.6}
                            step={0.05}
                            value={chrome.borderOpacity}
                            onChange={(e) => updateChrome({ borderOpacity: Number(e.target.value) })}
                          />
                          <span className="studio-value-pill">
                            {Math.round(chrome.borderOpacity * 100)}%
                          </span>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Shadow & Depth Section */}
                <div
                  style={{
                    marginTop: 8,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 9,
                  }}
                >
                  <div className="between">
                    <strong style={{ fontSize: 12.5 }}>投影阴影</strong>
                    <button
                      type="button"
                      className={`studio-switch ${shadow.enabled ? 'on' : ''}`}
                      onClick={() => updateShadow({ enabled: !shadow.enabled })}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
                    {(Object.keys(SHADOW_PRESETS) as ShadowPresetId[]).map((pid) => {
                      const p = SHADOW_PRESETS[pid];
                      const active =
                        shadow.enabled === p.style.enabled &&
                        shadow.blur === p.style.blur &&
                        shadow.offsetY === p.style.offsetY;
                      return (
                        <button
                          key={pid}
                          style={{
                            padding: '4px 0',
                            fontSize: 10.5,
                            background: active ? 'var(--accent-gradient)' : 'var(--bg-elevated)',
                            borderColor: active ? 'transparent' : 'var(--border-hairline)',
                            color: active ? '#fff' : 'var(--text-secondary)',
                          }}
                          onClick={() => updateStyle({ shadow: { ...p.style } }, `投影：${p.label}`)}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                  {shadow.enabled && (
                    <>
                      <div className="field">
                        <label>模糊半径</label>
                        <div className="studio-slider-row">
                          <input
                            type="range"
                            className="studio-range"
                            min={0}
                            max={120}
                            step={4}
                            value={shadow.blur}
                            onChange={(e) => updateShadow({ blur: Number(e.target.value) })}
                          />
                          <span className="studio-value-pill">{shadow.blur}px</span>
                        </div>
                      </div>
                      <div className="field">
                        <label>垂直偏移</label>
                        <div className="studio-slider-row">
                          <input
                            type="range"
                            className="studio-range"
                            min={0}
                            max={64}
                            step={2}
                            value={shadow.offsetY}
                            onChange={(e) => updateShadow({ offsetY: Number(e.target.value) })}
                          />
                          <span className="studio-value-pill">{shadow.offsetY}px</span>
                        </div>
                      </div>
                      <div className="field">
                        <label>不透明度</label>
                        <div className="studio-slider-row">
                          <input
                            type="range"
                            className="studio-range"
                            min={0}
                            max={0.85}
                            step={0.05}
                            value={shadow.opacity}
                            onChange={(e) => updateShadow({ opacity: Number(e.target.value) })}
                          />
                          <span className="studio-value-pill">{Math.round(shadow.opacity * 100)}%</span>
                        </div>
                      </div>
                      <div className="field">
                        <label>扩散强度</label>
                        <div className="studio-slider-row">
                          <input
                            type="range"
                            className="studio-range"
                            min={0}
                            max={24}
                            step={2}
                            value={shadow.spread}
                            onChange={(e) => updateShadow({ spread: Number(e.target.value) })}
                          />
                          <span className="studio-value-pill">{shadow.spread}px</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Intro Title Card Section */}
                <div
                  style={{
                    marginTop: 8,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 9,
                  }}
                >
                  <div className="between">
                    <strong style={{ fontSize: 12.5 }}>片头标题卡</strong>
                    <button
                      type="button"
                      className={`studio-switch ${intro.enabled ? 'on' : ''}`}
                      onClick={() => updateIntro({ enabled: !intro.enabled })}
                    />
                  </div>
                  {intro.enabled && (
                    <>
                      <div className="field">
                        <label>时长</label>
                        <div className="studio-slider-row">
                          <input
                            type="range"
                            className="studio-range"
                            min={1200}
                            max={5000}
                            step={100}
                            value={intro.durationMs}
                            onChange={(e) => updateIntro({ durationMs: Number(e.target.value) })}
                          />
                          <span className="studio-value-pill">
                            {(intro.durationMs / 1000).toFixed(1)}s
                          </span>
                        </div>
                      </div>
                      <div className="field">
                        <label>顶部徽章</label>
                        <input
                          value={intro.badgeText ?? ''}
                          placeholder="PRODUCT DEMO"
                          onChange={(e) => updateIntro({ badgeText: e.target.value })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="field">
                        <label>主标题</label>
                        <input
                          value={intro.title}
                          onChange={(e) => updateIntro({ title: e.target.value })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="field">
                        <label>副标题</label>
                        <input
                          value={intro.subtitle ?? ''}
                          onChange={(e) => updateIntro({ subtitle: e.target.value })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="field">
                        <label>底部章节提示</label>
                        <input
                          value={intro.chapterLabel ?? ''}
                          placeholder="CHAPTER 01 · OVERVIEW"
                          onChange={(e) => updateIntro({ chapterLabel: e.target.value })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="between">
                        <span style={{ fontSize: 12 }}>显示品牌 Logo</span>
                        <button
                          type="button"
                          className={`studio-switch ${intro.showLogo ? 'on' : ''}`}
                          onClick={() => updateIntro({ showLogo: !intro.showLogo })}
                        />
                      </div>
                      {intro.showLogo && (
                        <div className="row" style={{ gap: 6 }}>
                          <input
                            ref={introLogoInputRef}
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={(e) => {
                              uploadBrandImage(e.target.files?.[0], 'logo', (key) =>
                                updateIntro({ customLogoKey: key }, '上传片头 Logo')
                              );
                              e.target.value = '';
                            }}
                          />
                          <button
                            className="studio-icon-btn"
                            style={{ flex: 1, justifyContent: 'center', fontSize: 11, background: 'var(--bg-elevated)' }}
                            onClick={() => introLogoInputRef.current?.click()}
                          >
                            <ImagePlus size={12} /> {intro.customLogoKey ? '更换 Logo' : '上传 Logo'}
                          </button>
                          {intro.customLogoKey && (
                            <button
                              className="studio-icon-btn"
                              style={{ fontSize: 11 }}
                              title="恢复默认 Wosix 标"
                              onClick={() => updateIntro({ customLogoKey: undefined })}
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Outro CTA Card Section */}
                <div
                  style={{
                    marginTop: 8,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 9,
                  }}
                >
                  <div className="between">
                    <strong style={{ fontSize: 12.5 }}>片尾 CTA 落版</strong>
                    <button
                      type="button"
                      className={`studio-switch ${outro.enabled ? 'on' : ''}`}
                      onClick={() => updateOutro({ enabled: !outro.enabled })}
                    />
                  </div>
                  {outro.enabled && (
                    <>
                      <div className="field">
                        <label>时长</label>
                        <div className="studio-slider-row">
                          <input
                            type="range"
                            className="studio-range"
                            min={1500}
                            max={6000}
                            step={100}
                            value={outro.durationMs}
                            onChange={(e) => updateOutro({ durationMs: Number(e.target.value) })}
                          />
                          <span className="studio-value-pill">
                            {(outro.durationMs / 1000).toFixed(1)}s
                          </span>
                        </div>
                      </div>
                      <div className="field">
                        <label>号召性标题</label>
                        <input
                          value={outro.title}
                          onChange={(e) => updateOutro({ title: e.target.value })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="field">
                        <label>官网 / 体验链接</label>
                        <input
                          value={outro.ctaUrl ?? ''}
                          placeholder="wosix.studio"
                          onChange={(e) => updateOutro({ ctaUrl: e.target.value })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="field">
                        <label>二维码模式</label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                          {(
                            [
                              { id: 'none', label: '关闭' },
                              { id: 'auto-url', label: 'URL 生成' },
                              { id: 'custom-image', label: '自定义图' },
                            ] as const
                          ).map((qm) => (
                            <button
                              key={qm.id}
                              style={{
                                padding: '5px 0',
                                fontSize: 10.5,
                                background:
                                  outro.qrMode === qm.id
                                    ? 'var(--accent-gradient)'
                                    : 'var(--bg-elevated)',
                                borderColor:
                                  outro.qrMode === qm.id
                                    ? 'transparent'
                                    : 'var(--border-hairline)',
                                color: outro.qrMode === qm.id ? '#fff' : 'var(--text-secondary)',
                              }}
                              onClick={() => updateOutro({ qrMode: qm.id })}
                            >
                              {qm.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {outro.qrMode !== 'none' && (
                        <div className="field">
                          <label>二维码提示文案</label>
                          <input
                            value={outro.ctaLabel ?? ''}
                            placeholder="扫码了解更多"
                            onChange={(e) => updateOutro({ ctaLabel: e.target.value })}
                            style={{ width: '100%' }}
                          />
                        </div>
                      )}
                      {outro.qrMode === 'custom-image' && (
                        <div>
                          <input
                            ref={outroQrInputRef}
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={(e) => {
                              uploadBrandImage(e.target.files?.[0], 'qr', (key) =>
                                updateOutro({ customQrKey: key }, '上传自定义二维码')
                              );
                              e.target.value = '';
                            }}
                          />
                          <button
                            className="studio-icon-btn"
                            style={{ width: '100%', justifyContent: 'center', fontSize: 11, background: 'var(--bg-elevated)' }}
                            onClick={() => outroQrInputRef.current?.click()}
                          >
                            <ImagePlus size={12} /> {outro.customQrKey ? '更换二维码图' : '上传二维码图片'}
                          </button>
                        </div>
                      )}
                      <div className="field">
                        <label>底部说明</label>
                        <input
                          value={outro.subtitle ?? ''}
                          onChange={(e) => updateOutro({ subtitle: e.target.value })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="between">
                        <span style={{ fontSize: 12 }}>显示品牌 Logo</span>
                        <button
                          type="button"
                          className={`studio-switch ${outro.showLogo ? 'on' : ''}`}
                          onClick={() => updateOutro({ showLogo: !outro.showLogo })}
                        />
                      </div>
                      {outro.showLogo && (
                        <div className="row" style={{ gap: 6 }}>
                          <input
                            ref={outroLogoInputRef}
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={(e) => {
                              uploadBrandImage(e.target.files?.[0], 'logo', (key) =>
                                updateOutro({ customLogoKey: key }, '上传片尾 Logo')
                              );
                              e.target.value = '';
                            }}
                          />
                          <button
                            className="studio-icon-btn"
                            style={{ flex: 1, justifyContent: 'center', fontSize: 11, background: 'var(--bg-elevated)' }}
                            onClick={() => outroLogoInputRef.current?.click()}
                          >
                            <ImagePlus size={12} /> {outro.customLogoKey ? '更换 Logo' : '上传 Logo'}
                          </button>
                          {outro.customLogoKey && (
                            <button
                              className="studio-icon-btn"
                              style={{ fontSize: 11 }}
                              title="恢复默认 Wosix 标"
                              onClick={() => updateOutro({ customLogoKey: undefined })}
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

              </>
            )}

            {tab === 'camera3d' && (() => {
              const cam3d = project.style.camera3d ?? createDefaultCamera3DStyle();
              const updateCam3d = (patch: Partial<Camera3DStyle>, label = '调整 3D 电影镜头') =>
                updateStyle({ camera3d: { ...cam3d, ...patch } }, label);
              const presets: Array<{ id: Camera3DPreset; label: string }> = [
                { id: 'off', label: '关闭' },
                { id: 'tilt-left', label: '左侧斜拍' },
                { id: 'tilt-right', label: '右侧斜拍' },
                { id: 'cinematic-follow', label: '电影跟拍（推荐）' },
              ];
              const transitionMode: Camera3DTransitionMode = cam3d.transitionMode ?? 'zoom-triggered';
              const transitionMs = cam3d.transitionMs ?? 520;
              const focusMode: Camera3DFocusMode = cam3d.focusMode ?? 'auto-cursor';
              const motionVariety = cam3d.motionVariety ?? cam3d.preset === 'cinematic-follow';
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="between">
                    <strong style={{ fontSize: 12.5 }}>3D 电影镜头</strong>
                    <button
                      type="button"
                      className={`studio-switch ${cam3d.enabled ? 'on' : ''}`}
                      onClick={() => updateCam3d({ enabled: !cam3d.enabled })}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 5 }}>
                    {presets.map((p) => {
                      const active =
                        p.id === 'off' ? !cam3d.enabled : cam3d.enabled && cam3d.preset === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          style={{
                            padding: '6px 6px',
                            fontSize: 11.5,
                            background: active ? 'var(--accent-gradient)' : 'var(--bg-elevated)',
                            borderColor: active ? 'transparent' : 'var(--border-hairline)',
                            color: active ? '#fff' : 'var(--text-secondary)',
                          }}
                          onClick={() =>
                            updateStyle(
                              { camera3d: applyCamera3DPreset(p.id, cam3d) },
                              '调整 3D 电影镜头'
                            )
                          }
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>

                  {cam3d.enabled && (
                    <>
                      <div className="field">
                        <label>3D 触发与过渡模式</label>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                          {(
                            [
                              { id: 'zoom-triggered', label: '聚焦推入 3D（推荐）' },
                              { id: 'always-3d', label: '全程 3D（含入画）' },
                            ] as Array<{ id: Camera3DTransitionMode; label: string }>
                          ).map((m) => {
                            const active = transitionMode === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                style={{
                                  padding: '5px 4px',
                                  fontSize: 11,
                                  background: active ? 'var(--accent-gradient)' : 'var(--bg-elevated)',
                                  borderColor: active ? 'transparent' : 'var(--border-hairline)',
                                  color: active ? '#fff' : 'var(--text-secondary)',
                                }}
                                onClick={() => updateCam3d({ transitionMode: m.id }, `3D 过渡：${m.label}`)}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="field">
                        <label>平面↔3D 过渡时长</label>
                        <div className="studio-slider-row">
                          <input
                            type="range"
                            className="studio-range"
                            min={250}
                            max={1200}
                            step={20}
                            value={transitionMs}
                            onChange={(e) => updateCam3d({ transitionMs: Number(e.target.value) })}
                          />
                          <span className="studio-value-pill">{transitionMs}ms</span>
                        </div>
                      </div>

                      <div className="field">
                        <label>景深焦点追踪</label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                          {(
                            [
                              { id: 'auto-cursor', label: '聚焦+鼠标' },
                              { id: 'zoom-only', label: '仅聚焦点' },
                              { id: 'center', label: '画面中心' },
                            ] as Array<{ id: Camera3DFocusMode; label: string }>
                          ).map((fm) => {
                            const active = focusMode === fm.id;
                            return (
                              <button
                                key={fm.id}
                                type="button"
                                style={{
                                  padding: '5px 2px',
                                  fontSize: 10.5,
                                  background: active ? 'var(--accent-gradient)' : 'var(--bg-elevated)',
                                  borderColor: active ? 'transparent' : 'var(--border-hairline)',
                                  color: active ? '#fff' : 'var(--text-secondary)',
                                }}
                                onClick={() => updateCam3d({ focusMode: fm.id }, `景深追焦：${fm.label}`)}
                              >
                                {fm.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="between">
                        <span style={{ fontSize: 12.5 }}>多机位随机跟拍</span>
                        <button
                          type="button"
                          className={`studio-switch ${motionVariety ? 'on' : ''}`}
                          onClick={() => updateCam3d({ motionVariety: !motionVariety }, '切换多机位随机跟拍')}
                        />
                      </div>

                      {motionVariety && (
                        <button
                          type="button"
                          className="studio-icon-btn"
                          style={{
                            width: '100%',
                            justifyContent: 'center',
                            padding: '6px 8px',
                            fontSize: 11.5,
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-hover)',
                          }}
                          onClick={() => {
                            const nextSeed = ((((cam3d.motionSeed ?? 42) * 1664525 + 1013904223) >>> 0) % 99991) + 1;
                            updateCam3d({ motionSeed: nextSeed }, '换一批 3D 机位角度');
                          }}
                        >
                          🎲 换一批机位角度
                        </button>
                      )}

                      <div
                        style={{
                          marginTop: 2,
                          paddingTop: 10,
                          borderTop: '1px solid var(--border-hairline)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 9,
                        }}
                      >
                        {motionVariety && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                            多机位模式下每段聚焦自动切换不同角度；下方角度滑块用于全程 3D 基准姿态。
                          </div>
                        )}
                        <div className="field">
                          <label>俯仰角 X</label>
                          <div className="studio-slider-row">
                            <input
                              type="range"
                              className="studio-range"
                              min={-20}
                              max={20}
                              step={1}
                              value={cam3d.rotateX}
                              onChange={(e) => updateCam3d({ rotateX: Number(e.target.value) })}
                            />
                            <span className="studio-value-pill">{cam3d.rotateX}°</span>
                          </div>
                        </div>

                        <div className="field">
                          <label>偏航角 Y</label>
                          <div className="studio-slider-row">
                            <input
                              type="range"
                              className="studio-range"
                              min={-25}
                              max={25}
                              step={1}
                              value={cam3d.rotateY}
                              onChange={(e) => updateCam3d({ rotateY: Number(e.target.value) })}
                            />
                            <span className="studio-value-pill">{cam3d.rotateY}°</span>
                          </div>
                        </div>

                        <div className="field">
                          <label>滚转角 Z</label>
                          <div className="studio-slider-row">
                            <input
                              type="range"
                              className="studio-range"
                              min={-12}
                              max={12}
                              step={1}
                              value={cam3d.rotateZ}
                              onChange={(e) => updateCam3d({ rotateZ: Number(e.target.value) })}
                            />
                            <span className="studio-value-pill">{cam3d.rotateZ}°</span>
                          </div>
                        </div>

                        <div className="field">
                          <label>透视强度</label>
                          <div className="studio-slider-row">
                            <input
                              type="range"
                              className="studio-range"
                              min={30}
                              max={65}
                              step={1}
                              value={cam3d.perspective}
                              onChange={(e) => updateCam3d({ perspective: Number(e.target.value) })}
                            />
                            <span className="studio-value-pill">{cam3d.perspective}°</span>
                          </div>
                        </div>

                        <div className="field">
                          <label>景深虚化</label>
                          <div className="studio-slider-row">
                            <input
                              type="range"
                              className="studio-range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={cam3d.dofStrength}
                              onChange={(e) => updateCam3d({ dofStrength: Number(e.target.value) })}
                            />
                            <span className="studio-value-pill">
                              {Math.round(cam3d.dofStrength * 100)}%
                            </span>
                          </div>
                        </div>

                        <div className="field">
                          <label>暗角</label>
                          <div className="studio-slider-row">
                            <input
                              type="range"
                              className="studio-range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={cam3d.vignette}
                              onChange={(e) => updateCam3d({ vignette: Number(e.target.value) })}
                            />
                            <span className="studio-value-pill">
                              {Math.round(cam3d.vignette * 100)}%
                            </span>
                          </div>
                        </div>

                        <div className="between">
                          <span style={{ fontSize: 12.5 }}>铺满画布（Full-bleed）</span>
                          <button
                            type="button"
                            className={`studio-switch ${cam3d.fullBleed ? 'on' : ''}`}
                            onClick={() => updateCam3d({ fullBleed: !cam3d.fullBleed })}
                          />
                        </div>

                        <div className="between">
                          <span style={{ fontSize: 12.5 }}>焦点动态跟随</span>
                          <button
                            type="button"
                            className={`studio-switch ${cam3d.dynamicFollow ? 'on' : ''}`}
                            onClick={() => updateCam3d({ dynamicFollow: !cam3d.dynamicFollow })}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })()}

            {tab === 'motion-cursor' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <strong style={{ fontSize: 12.5 }}>交互动效</strong>
                <div className="between">
                  <span style={{ fontSize: 12.5 }}>点击扩散波纹</span>
                  <button
                    type="button"
                    className={`studio-switch ${project.style.showRipple ? 'on' : ''}`}
                    onClick={() => updateStyle({ showRipple: !project.style.showRipple })}
                  />
                </div>
                <div className="between">
                  <span style={{ fontSize: 12.5 }}>元素聚焦光环</span>
                  <button
                    type="button"
                    className={`studio-switch ${project.style.showFocusRing ? 'on' : ''}`}
                    onClick={() => updateStyle({ showFocusRing: !project.style.showFocusRing })}
                  />
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.6 }}>
                  选中底部「智能镜头」轨道上的紫色色块，即可精细调整单段缩放倍率、弹簧曲线与 3D 运镜机位。
                </div>

                <div
                  style={{
                    marginTop: 4,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <strong style={{ fontSize: 12.5 }}>光标样式</strong>
                  <div className="between">
                    <span style={{ fontSize: 12.5 }}>高清矢量光标</span>
                    <button
                      type="button"
                      className={`studio-switch ${project.style.showCursor ? 'on' : ''}`}
                      onClick={() => updateStyle({ showCursor: !project.style.showCursor })}
                    />
                  </div>
                  <div className="between">
                    <span style={{ fontSize: 12.5 }}>平滑移动轨迹</span>
                    <button
                      type="button"
                      className={`studio-switch ${project.style.showCursorTrail ? 'on' : ''}`}
                      onClick={() => updateStyle({ showCursorTrail: !project.style.showCursorTrail })}
                    />
                  </div>
                  <div className="field">
                    <label>光标大小</label>
                    <div className="studio-slider-row">
                      <input
                        type="range"
                        className="studio-range"
                        min={0.7}
                        max={1.8}
                        step={0.1}
                        value={project.style.cursorScale || 1.0}
                        onChange={(e) => updateStyle({ cursorScale: Number(e.target.value) })}
                      />
                      <span className="studio-value-pill">
                        {(project.style.cursorScale || 1.0).toFixed(1)}x
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
});

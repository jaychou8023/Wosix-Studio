import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  AspectRatioPreset,
  Camera3DPreset,
  Camera3DStyle,
  CanvasStyle,
  EditProject,
  applyCamera3DPreset,
  createDefaultCamera3DStyle,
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

type InspectorTab = 'canvas' | 'motion' | 'cursor';

export const InspectorPanel: React.FC<InspectorPanelProps> = React.memo(({
  project,
  selection,
  onClearSelection,
  onUpdateProject,
}) => {
  const [tab, setTab] = useState<InspectorTab>('canvas');

  const updateStyle = (partial: Partial<CanvasStyle>, label = '修改画布样式') => {
    onUpdateProject(
      (prev) => ({
        ...prev,
        style: { ...prev.style, ...partial },
      }),
      label
    );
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
          {/* 3-Segment Inspector Tabs: 画布 / 动效 / 光标 */}
          <div className="studio-inspector-tabs">
            {(
              [
                { id: 'canvas', label: '画布' },
                { id: 'motion', label: '动效' },
                { id: 'cursor', label: '光标' },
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

                <div className="field">
                  <label>背景样式</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {GRADIENT_PRESETS.map((g) => {
                      const active = project.style.backgroundGradient[0] === g.value[0];
                      return (
                        <button
                          key={g.name}
                          title={g.name}
                          style={{
                            height: 36,
                            borderRadius: 9,
                            padding: 0,
                            background: `linear-gradient(135deg, ${g.value[0]}, ${g.value[1]})`,
                            border: active ? '2px solid #00d2ff' : '1px solid var(--border-hover)',
                            boxShadow: active ? '0 0 12px rgba(0,210,255,0.4)' : 'none',
                          }}
                          onClick={() => updateStyle({ backgroundGradient: g.value }, `切换背景 ${g.name}`)}
                        />
                      );
                    })}
                  </div>
                </div>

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
                    placeholder="例如：Wosix Studio 2.0 · Demo"
                    value={project.style.watermarkText ?? ''}
                    onChange={(e) => updateStyle({ watermarkText: e.target.value })}
                    style={{ width: '100%' }}
                  />
                </div>

                {(() => {
                  const cam3d = project.style.camera3d ?? createDefaultCamera3DStyle();
                  const updateCam3d = (patch: Partial<Camera3DStyle>, label = '调整 3D 电影镜头') =>
                    updateStyle({ camera3d: { ...cam3d, ...patch } }, label);
                  const presets: Array<{ id: Camera3DPreset; label: string }> = [
                    { id: 'off', label: '关闭' },
                    { id: 'tilt-left', label: '左侧斜拍' },
                    { id: 'tilt-right', label: '右侧斜拍' },
                    { id: 'cinematic-follow', label: '电影跟拍（推荐）' },
                  ];
                  return (
                    <div
                      style={{
                        marginTop: 12,
                        paddingTop: 12,
                        borderTop: '1px solid var(--border-hairline)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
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
                        </>
                      )}
                    </div>
                  );
                })()}
              </>
            )}

            {tab === 'motion' && (
              <>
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
                  选中底部「智能镜头」轨道上的紫色色块，即可精细调整单段缩放倍率与弹簧曲线。
                </div>
              </>
            )}

            {tab === 'cursor' && (
              <>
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
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
});

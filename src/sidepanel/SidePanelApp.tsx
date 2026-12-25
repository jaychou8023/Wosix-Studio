import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Circle, Film, MessageSquarePlus, Radio, Square, Terminal } from 'lucide-react';
import {
  DEFAULT_RECORDING_CONFIG,
  InteractionEvent,
  RecorderStatus,
  RecordingConfig,
} from '../shared/types';

function formatMs(ms: number): string {
  const sec = (ms / 1000).toFixed(1);
  return `${sec}s`;
}

const EVENT_COLORS: Record<InteractionEvent['type'], string> = {
  click: '#f43f5e',
  input: '#10b981',
  select: '#38bdf8',
  ai_focus: '#818cf8',
  marker: '#f59e0b',
  caption: '#c084fc',
  move: '#64748b',
};

const AI_SPEED_OPTIONS = [
  { value: 0.6, label: '0.6x 慢速' },
  { value: 1.0, label: '1.0x 人类' },
  { value: 1.5, label: '1.5x 偏快' },
];

export const SidePanelApp: React.FC = () => {
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [config, setConfig] = useState<RecordingConfig>(DEFAULT_RECORDING_CONFIG);
  const [events, setEvents] = useState<InteractionEvent[]>([]);
  const [markerText, setMarkerText] = useState('');
  const [captionText, setCaptionText] = useState('');

  const sync = async () => {
    try {
      const res = (await chrome.runtime.sendMessage({ type: 'UI_GET_STATUS' })) as {
        status: RecorderStatus;
        recentEvents: InteractionEvent[];
      };
      if (res?.status) {
        setStatus(res.status);
        setConfig(res.status.config);
      }
      if (res?.recentEvents) setEvents(res.recentEvents);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    sync();
    const listener = (msg: {
      type?: string;
      status?: RecorderStatus;
      recentEvents?: InteractionEvent[];
    }) => {
      if (msg?.type === 'STATE_BROADCAST') {
        if (msg.status) {
          setStatus(msg.status);
          setConfig(msg.status.config);
        }
        if (msg.recentEvents) setEvents(msg.recentEvents);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    const timer = window.setInterval(sync, 1000);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
      window.clearInterval(timer);
    };
  }, []);

  const updateConfig = async (partial: Partial<RecordingConfig>) => {
    setConfig((prev) => ({ ...prev, ...partial }));
    await chrome.runtime.sendMessage({ type: 'UI_UPDATE_CONFIG', config: partial });
  };

  const armCurrentTab = async (autoStart: boolean) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    await chrome.runtime.sendMessage({ type: 'UI_ARM_TAB', tabId: tab.id, autoStart });
    await sync();
  };

  const addMarker = async () => {
    if (!markerText.trim()) return;
    await chrome.runtime.sendMessage({ type: 'UI_ADD_MARKER', label: markerText.trim() });
    setMarkerText('');
    await sync();
  };

  const addCaption = async () => {
    if (!captionText.trim()) return;
    await chrome.runtime.sendMessage({
      type: 'UI_ADD_CAPTION',
      text: captionText.trim(),
      durationMs: 2800,
    });
    setCaptionText('');
    await sync();
  };

  const state = status?.state ?? 'idle';

  return (
    <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12, minHeight: '100vh' }}>
      <div className="between">
        <div className="row">
          <Terminal size={16} color="#818cf8" />
          <strong>Wosix Studio 2.2.2 · AI 监控面板</strong>
        </div>
        <span className={`badge badge-${state === 'processing' ? 'paused' : state}`}>
          {state === 'recording' && <span className="dot dot-pulse" />}
          {state.toUpperCase()}
        </span>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="between" style={{ fontSize: 12 }}>
          <span className="muted">AI 协议端点</span>
          <code style={{ color: '#a5b4fc' }}>window.__EGO_RECORDER__</code>
        </div>
        <div className="between" style={{ fontSize: 12 }}>
          <span className="muted">当前录制时长</span>
          <strong>{formatMs(status?.elapsedMs ?? 0)}</strong>
        </div>
        <div className="between" style={{ fontSize: 12 }}>
          <span className="muted">已捕获交互关键帧</span>
          <strong>{status?.eventCount ?? 0}</strong>
        </div>

        {/* Multi-Tab Recording Awareness Banner (P1-5) */}
        {status?.armed && status.activeTabMatchesArmed === false && (
          <div
            style={{
              padding: '7px 9px',
              borderRadius: 7,
              background: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              fontSize: 11.5,
              color: '#fbbf24',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span>正在后台捕获原授权标签页</span>
            <button
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => chrome.runtime.sendMessage({ type: 'UI_FOCUS_ARMED_TAB' })}
            >
              切回录制页
            </button>
          </div>
        )}

        <div className="grid-2" style={{ marginTop: 4 }}>
          {state === 'idle' && (
            <>
              <button className="primary" onClick={() => armCurrentTab(false)}>
                <Radio size={14} /> AI 待命
              </button>
              <button className="danger" onClick={() => armCurrentTab(true)}>
                <Circle size={13} fill="currentColor" /> 开始录制
              </button>
            </>
          )}
          {state === 'armed' && (
            <>
              <button
                className="danger"
                onClick={async () => {
                  await chrome.runtime.sendMessage({ type: 'UI_START_RECORDING' });
                  await sync();
                }}
              >
                <Circle size={13} fill="currentColor" /> 开始录制
              </button>
              <button onClick={() => chrome.runtime.sendMessage({ type: 'UI_OPEN_STUDIO' })}>
                <Film size={14} /> 工作室
              </button>
            </>
          )}
          {(state === 'recording' || state === 'paused') && (
            <>
              <button
                className="danger"
                onClick={async () => {
                  await chrome.runtime.sendMessage({ type: 'UI_STOP_RECORDING', openStudio: true });
                  await sync();
                }}
              >
                <Square size={13} fill="currentColor" /> 停止并剪辑
              </button>
              <button onClick={() => chrome.runtime.sendMessage({ type: 'UI_OPEN_STUDIO' })}>
                <Film size={14} /> 工作室
              </button>
            </>
          )}
        </div>
      </div>

      {/* Real-time AI Pace & Zoom Parameter Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        <strong style={{ fontSize: 12.5 }}>演示节奏与聚焦控制</strong>

        <div className="field">
          <label>AI 演示速度</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
            {AI_SPEED_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                className={Math.abs(config.aiSpeed - opt.value) < 0.05 ? 'primary' : ''}
                style={{ padding: '5px 4px', fontSize: 11 }}
                onClick={() => updateConfig({ aiSpeed: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="between" style={{ fontSize: 12 }}>
          <label className="row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.autoZoomEnabled}
              onChange={(e) => updateConfig({ autoZoomEnabled: e.target.checked })}
            />
            自动聚焦放大
          </label>
          <label className="row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.showCursorTrail}
              onChange={(e) =>
                updateConfig({ showCursorTrail: e.target.checked, showCursor: true })
              }
            />
            鼠标轨迹
          </label>
        </div>

        <div className="field" style={{ opacity: config.autoZoomEnabled ? 1 : 0.45 }}>
          <label>聚焦保持时间 ({(config.holdMs / 1000).toFixed(1)}s)</label>
          <input
            type="range"
            disabled={!config.autoZoomEnabled}
            min={500}
            max={4000}
            step={100}
            value={config.holdMs}
            onChange={(e) => updateConfig({ holdMs: Number(e.target.value) })}
          />
        </div>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ fontSize: 12.5 }}>快速插入字幕 / 关键帧标记</strong>
        <div className="row">
          <input
            style={{ flex: 1 }}
            placeholder="输入步骤字幕（显示在底部）"
            value={captionText}
            onChange={(e) => setCaptionText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addCaption()}
          />
          <button onClick={addCaption}>
            <MessageSquarePlus size={14} />
          </button>
        </div>
        <div className="row">
          <input
            style={{ flex: 1 }}
            placeholder="输入关键帧标记名"
            value={markerText}
            onChange={(e) => setMarkerText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addMarker()}
          />
          <button onClick={addMarker}>
            <BookmarkPlus size={14} />
          </button>
        </div>
      </div>

      <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="between">
          <strong style={{ fontSize: 12.5 }}>实时交互事件流</strong>
          <span className="muted" style={{ fontSize: 11 }}>{events.length} 条</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
          {events.length === 0 ? (
            <div className="muted" style={{ fontSize: 12, padding: '12px 0', textAlign: 'center' }}>
              开始录制后，页面点击、输入、选中与 AI 聚焦事件将实时显示在此
            </div>
          ) : (
            [...events].reverse().map((ev) => (
              <div
                key={ev.id}
                style={{
                  background: 'var(--bg-0)',
                  border: '1px solid var(--border)',
                  borderRadius: 7,
                  padding: '6px 8px',
                  fontSize: 12,
                }}
              >
                <div className="between">
                  <span style={{ color: EVENT_COLORS[ev.type], fontWeight: 600 }}>
                    {ev.type.toUpperCase()}
                  </span>
                  <span className="muted">{formatMs(ev.timestampMs)}</span>
                </div>
                {ev.label && (
                  <div style={{ color: 'var(--text-1)', marginTop: 2, wordBreak: 'break-all' }}>
                    {ev.label}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

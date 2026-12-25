import React, { useEffect, useState } from 'react';
import {
  Check,
  Circle,
  Copy,
  Download,
  Film,
  PanelRightOpen,
  Pause,
  Play,
  Radio,
  Sparkles,
  Square,
} from 'lucide-react';
import { buildAgentSkillInstallPrompt, EGO_VIDEO_SKILL_MD } from '../shared/agent-skill';
import {
  DEFAULT_RECORDING_CONFIG,
  FpsOption,
  RecorderStatus,
  RecordingConfig,
  ResolutionPreset,
  SpringPreset,
} from '../shared/types';

function formatTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

const AI_SPEED_OPTIONS = [
  { value: 0.6, label: '0.6x 慢速' },
  { value: 1.0, label: '1.0x 人类' },
  { value: 1.5, label: '1.5x 偏快' },
];

export const PopupApp: React.FC = () => {
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [config, setConfig] = useState<RecordingConfig>(DEFAULT_RECORDING_CONFIG);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [skillCopied, setSkillCopied] = useState(false);

  const fetchStatus = async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      setActiveTabId(tab?.id ?? null);
      const res = (await chrome.runtime.sendMessage({ type: 'UI_GET_STATUS' })) as {
        status: RecorderStatus;
      };
      if (res?.status) {
        setStatus(res.status);
        setConfig(res.status.config);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchStatus();
    const listener = (msg: { type?: string; status?: RecorderStatus }) => {
      if (msg?.type === 'STATE_BROADCAST' && msg.status) {
        setStatus(msg.status);
        setConfig(msg.status.config);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    const timer = window.setInterval(fetchStatus, 1000);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
      window.clearInterval(timer);
    };
  }, []);

  const updateConfig = async (partial: Partial<RecordingConfig>) => {
    const next = { ...config, ...partial };
    setConfig(next);
    await chrome.runtime.sendMessage({ type: 'UI_UPDATE_CONFIG', config: partial });
  };

  const getActiveTabId = async (): Promise<number | null> => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab?.id ?? null;
  };

  const handleArm = async (autoStart: boolean) => {
    setBusy(true);
    setNotice(null);
    try {
      const tabId = await getActiveTabId();
      if (!tabId) {
        setNotice('未找到可录制的活动标签页');
        return;
      }
      const res = await chrome.runtime.sendMessage({
        type: 'UI_ARM_TAB',
        tabId,
        autoStart,
      });
      if (!res?.ok) {
        setNotice(res?.error || '授权失败，请重试');
      } else {
        setNotice(autoStart ? '已开始录制' : 'AI 待命已开启，支持跨页面跳转持续捕获');
      }
      await fetchStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    setBusy(true);
    try {
      if (!status?.armed) {
        await handleArm(true);
        return;
      }
      await chrome.runtime.sendMessage({ type: 'UI_START_RECORDING', config });
      await fetchStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      await chrome.runtime.sendMessage({ type: 'UI_STOP_RECORDING', openStudio: true });
      await fetchStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSidePanel = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId && chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    }
  };

  const handleOpenStudio = async () => {
    await chrome.runtime.sendMessage({ type: 'UI_OPEN_STUDIO' });
  };

  const handleCopyAgentSkill = async () => {
    const prompt = buildAgentSkillInstallPrompt();
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = prompt;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setSkillCopied(true);
    setNotice('已复制 Agent Skill 安装指令，直接粘贴发给 AI 即可安装');
    window.setTimeout(() => setSkillCopied(false), 2600);
  };

  const handleDownloadSkill = () => {
    const blob = new Blob([EGO_VIDEO_SKILL_MD + '\n'], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SKILL.md';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const state = status?.state ?? 'idle';

  return (
    <div style={{ width: 356, padding: 14, display: 'flex', flexDirection: 'column', gap: 11 }}>
      <div className="between">
        <div className="row">
          <svg width="20" height="20" viewBox="0 0 128 128" style={{ flexShrink: 0, borderRadius: 5 }}>
            <rect width="128" height="128" rx="28" fill="#151926" />
            <path d="M 22 36 L 38 92 L 56 54 L 74 92 L 90 36" fill="none" stroke="#F8FAFC" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="101" cy="35" r="14" fill="#F43F5E" />
          </svg>
          <strong style={{ fontSize: 13.5 }}>Wosix Studio 2.2.2</strong>
          <a
            href="https://github.com/jaychou8023/Wosix-Studio"
            target="_blank"
            rel="noopener noreferrer"
            title="去 GitHub 给 jaychou8023 点个 Star 支持一下！"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 6px',
              borderRadius: 999,
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#e2e8f0',
              fontSize: 10.5,
              fontWeight: 500,
              textDecoration: 'none',
            }}
          >
            <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
            </svg>
            <span>jaychou8023</span>
            <span style={{ color: '#fde047', fontWeight: 700 }}>★</span>
          </a>
        </div>
        <span className={`badge badge-${state === 'processing' ? 'paused' : state}`}>
          {state === 'recording' && <span className="dot dot-pulse" />}
          {state === 'idle' && '未待命'}
          {state === 'armed' && 'AI 待命就绪'}
          {state === 'recording' && `录制中 ${formatTime(status?.elapsedMs ?? 0)}`}
          {state === 'paused' && `已暂停 ${formatTime(status?.elapsedMs ?? 0)}`}
          {state === 'processing' && '保存中...'}
        </span>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {state === 'idle' && (
          <div className="grid-2">
            <button className="primary" disabled={busy} onClick={() => handleArm(false)}>
              <Radio size={14} /> 开启 AI 待命
            </button>
            <button className="danger" disabled={busy} onClick={() => handleArm(true)}>
              <Circle size={13} fill="currentColor" /> 立即录制
            </button>
          </div>
        )}

        {state === 'armed' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {activeTabId !== null && status?.tabId !== null && status?.tabId !== activeTabId && (
              <button className="primary" disabled={busy} onClick={() => handleArm(false)}>
                <Radio size={14} /> 切换 AI 待命到当前标签页
              </button>
            )}
            <div className="grid-2">
              <button className="danger" disabled={busy} onClick={handleStart}>
                <Circle size={13} fill="currentColor" /> 开始录制
              </button>
              <button
                disabled={busy}
                onClick={async () => {
                  await chrome.runtime.sendMessage({ type: 'UI_DISARM' });
                  await fetchStatus();
                }}
              >
                释放待命流
              </button>
            </div>
          </div>
        )}

        {(state === 'recording' || state === 'paused') && (
          <div className="grid-2">
            {state === 'recording' ? (
              <button
                disabled={busy}
                onClick={async () => {
                  await chrome.runtime.sendMessage({ type: 'UI_PAUSE_RECORDING' });
                  await fetchStatus();
                }}
              >
                <Pause size={14} /> 暂停
              </button>
            ) : (
              <button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  await chrome.runtime.sendMessage({ type: 'UI_RESUME_RECORDING' });
                  await fetchStatus();
                }}
              >
                <Play size={14} /> 继续
              </button>
            )}
            <button className="danger" disabled={busy} onClick={handleStop}>
              <Square size={13} fill="currentColor" /> 停止并剪辑
            </button>
          </div>
        )}

        {notice && (
          <div style={{ fontSize: 11.5, color: '#a5b4fc', paddingTop: 2 }}>{notice}</div>
        )}
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="grid-2">
          <div className="field">
            <label>分辨率</label>
            <select
              value={config.resolution}
              onChange={(e) => updateConfig({ resolution: e.target.value as ResolutionPreset })}
            >
              <option value="720p">720p HD</option>
              <option value="1080p">1080p Full HD</option>
              <option value="2k">2K QHD</option>
              <option value="native">原生 Retina</option>
            </select>
          </div>
          <div className="field">
            <label>帧率 (FPS)</label>
            <select
              value={config.fps}
              onChange={(e) => updateConfig({ fps: Number(e.target.value) as FpsOption })}
            >
              <option value={24}>24 FPS</option>
              <option value={30}>30 FPS</option>
              <option value={60}>60 FPS</option>
            </select>
          </div>
        </div>

        <div className="between">
          <label className="row" style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 500 }}>
            <input
              type="checkbox"
              checked={config.autoZoomEnabled}
              onChange={(e) => updateConfig({ autoZoomEnabled: e.target.checked })}
            />
            开启自动聚焦放大
          </label>
          <select
            disabled={!config.autoZoomEnabled}
            value={config.springPreset}
            style={{ width: 120, padding: '4px 6px', fontSize: 12 }}
            onChange={(e) => updateConfig({ springPreset: e.target.value as SpringPreset })}
          >
            <option value="slow">Slow 舒缓</option>
            <option value="smooth">Smooth 丝滑</option>
            <option value="snappy">Snappy 敏捷</option>
          </select>
        </div>

        <div
          className="grid-2"
          style={{ opacity: config.autoZoomEnabled ? 1 : 0.45 }}
        >
          <div className="field">
            <label>聚焦倍率 ({config.clickZoom.toFixed(1)}x)</label>
            <input
              type="range"
              disabled={!config.autoZoomEnabled}
              min={1.1}
              max={2.8}
              step={0.1}
              value={config.clickZoom}
              onChange={(e) => updateConfig({ clickZoom: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <label>聚焦保持 ({(config.holdMs / 1000).toFixed(1)}s)</label>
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

        <div className="field">
          <label>AI 演示速度</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
            {AI_SPEED_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                className={Math.abs(config.aiSpeed - opt.value) < 0.05 ? 'primary' : ''}
                style={{ padding: '5px 6px', fontSize: 11.5 }}
                onClick={() => updateConfig({ aiSpeed: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 12 }}>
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
          <label className="row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.showRipple}
              onChange={(e) => updateConfig({ showRipple: e.target.checked })}
            />
            点击波纹
          </label>
          <label className="row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.showFocusRing}
              onChange={(e) => updateConfig({ showFocusRing: e.target.checked })}
            />
            聚焦光环
          </label>
          <label className="row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.showCaptions}
              onChange={(e) => updateConfig({ showCaptions: e.target.checked })}
            />
            步骤字幕条
          </label>
        </div>

        <label
          className="row"
          style={{
            cursor: 'pointer',
            fontSize: 11.5,
            paddingTop: 6,
            borderTop: '1px solid var(--border)',
            color: config.enablePageApi ? '#fbbf24' : 'var(--text-1)',
          }}
          title="默认关闭以防止恶意网页读取录屏或导出文件；仅在使用页面脚本自动化联调时开启"
        >
          <input
            type="checkbox"
            checked={Boolean(config.enablePageApi)}
            onChange={(e) => updateConfig({ enablePageApi: e.target.checked })}
          />
          允许授权页脚本调用高权限 API
        </label>
      </div>

      <div className="grid-2">
        <button onClick={handleOpenStudio}>
          <Film size={14} /> 打开工作室
        </button>
        <button onClick={handleOpenSidePanel}>
          <PanelRightOpen size={14} /> 实时侧边栏
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <button
          style={{
            flex: 1,
            fontSize: 12,
            borderColor: skillCopied ? 'rgba(52, 211, 153, 0.6)' : 'rgba(129, 140, 248, 0.38)',
            color: skillCopied ? '#34d399' : '#c7d2fe',
          }}
          onClick={handleCopyAgentSkill}
          title="复制包含完整 SKILL.md 的安装提示词，直接粘贴给任意 AI Agent 即可安装"
        >
          {skillCopied ? <Check size={13} /> : <Copy size={13} />}
          {skillCopied ? '已复制！直接粘贴给 Agent 安装' : '一键复制 Agent Skill'}
        </button>
        <button
          style={{ padding: '6px 10px', fontSize: 12 }}
          onClick={handleDownloadSkill}
          title="下载原始 SKILL.md 文件"
        >
          <Download size={13} />
        </button>
      </div>
    </div>
  );
};

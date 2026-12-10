---
name: ego-video-recorder
description: 使用 Ego Video Recorder v2.0 Chrome 插件与 ego-browser 自动录制 Web 系统功能演示视频（非破坏性原始流 + 人类节奏操作 + Studio 2.0 多轨 AI 自动精剪），导出高清 MP4/WebM、精选帧 GIF 与带标注 PNG。
---

# Ego Video Recorder v2.0 — AI 录制与 Studio 自动精剪 SOP

## 1. 录制阶段（双模融合 + 人类节奏）

1. **高清扩展模式（推荐，非破坏性原始流）**：用户点击插件「开启 AI 待命」（或按 `Alt+Shift+R`），Offscreen Document 持久捕获去黑边原始流 + 高频光标轨迹 + 交互事件并自动生成初始 `EditProject`（EDL）。
2. **纯无人值守 CDP 降级模式**：引入 `ai-bridge/ego-recorder-helper.mjs`，自动降级为 CDP 抓帧 + `SpringCamera` 合成。

```js
import { connectRecorder, demoClick, demoFill, demoSelect, demoPause } from './ai-bridge/ego-recorder-helper.mjs';

const rec = await connectRecorder(page, { aiSpeed: 1.0, holdMs: 1200 });
await rec.start();
await demoClick(rec, '#nav-tickets', { caption: '切换到工单管理' });
await demoFill(rec, '#ticket-title', '升级核心检索集群至 v4.2', { caption: '输入变更标题' });
await demoSelect(rec, '#ticket-priority', 'high', { caption: '设置高优先级' });
await demoPause(rec, 1000);
await rec.stop({ openStudio: true });
```

## 2. Studio 2.0 AI 自动精剪闭环（`window.__EGO_STUDIO__`）

录制结束后自动打开 `studio.html`，AI 可直接通过 `page.evaluate(() => window.__EGO_STUDIO__.*)` 对 `EditProject`（EDL）做非破坏性精剪，人类在多轨 UI 上实时可见并随时可 `Cmd+Z` 撤销或微调：

- `window.__EGO_STUDIO__.getProject()`：读取完整多轨 `EditProject` JSON
- `window.__EGO_STUDIO__.autoTrimIdle({ minIdleMs: 2400, mode: 'cut' | 'speedup', idleSpeed: 3 })`：自动切除或 3x 加速加载等待空段
- `window.__EGO_STUDIO__.autoPolishZooms({ maxScale: 2.0, minGapMs: 700, springPreset: 'smooth' })`：合并相近抖动缩放并统一缓动
- `window.__EGO_STUDIO__.autoGenerateCaptions()`：基于点击/输入语义自动生成步骤字幕
- `window.__EGO_STUDIO__.addPrivacyBlur({ x, y, width, height }, { startMs, endMs, blurPx: 16 })`：对内网 IP / 密码 / Token 区域叠加脱敏马赛克模糊
- `window.__EGO_STUDIO__.applyPatch({ clips?, zooms?, captions?, annotations?, style? })`：批量微调轨道或切换画布比例（`16:9 / 9:16 / 1:1 / 4:3`）
- `window.__EGO_STUDIO__.undo()` / `redo()`：共享 Undo/Redo 栈
- `window.__EGO_STUDIO__.exportProject({ format: 'mp4' | 'gif' })`：无头渲染导出最终成片


## Studio 2.0 自动语音讲解（IndexTTS2 声音克隆 + 配音轨）

在 Studio 2.0 页面中，AI 可通过 `window.__EGO_STUDIO__` 直接驱动 IndexTTS2 完成「去空镜 → 生成/润色字幕 → 合成配音 → 导出有声 MP4」闭环：

```js
await window.__EGO_STUDIO__.configureTts({
  baseUrl: 'http://192.168.31.240:9000',
  apiKey: '<your-api-key>',
  defaultVoice: 'voice_01',
});
await window.__EGO_STUDIO__.autoTrimIdle({ mode: 'cut' });
await window.__EGO_STUDIO__.autoPolishZooms();
await window.__EGO_STUDIO__.autoGenerateCaptions();
await window.__EGO_STUDIO__.generateVoiceover({ fromCaptions: true });
await window.__EGO_STUDIO__.exportProject({ format: 'mp4' });
```

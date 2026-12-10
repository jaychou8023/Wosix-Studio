# Ego Video Recorder — AI 友好型 Web 演示录制插件实现方案

## Goal Description

为 `ego-browser`（Chromium 158 / Chrome Extension Manifest V3 架构）开发一款 **AI 友好型 Web 系统功能操作演示录制插件（Ego Video Recorder）**，核心目标如下：

1. **聚焦放大动效（Screen Studio 风格）**：在点击、输入、文本/下拉选中以及 AI 显式指定目标时，基于弹簧物理插值（Spring Physics）实现平滑的画面聚焦放大与自动回正，同时叠加点击波纹、聚焦光环与可选步骤字幕，且**不修改目标网页 DOM 布局**（不破坏 `position: fixed`、弹窗、下拉菜单与 iframe）。
2. **高清录制与灵活参数**：纯浏览器端零依赖实现 `720p / 1080p / 2K / 原生 Retina`、`24/30/60 FPS`、多档码率、`MP4 (H.264) / WebM (VP9)` 自动协商录制。
3. **帧选取与 GIF 导出工作室**：内置可视化 Studio 页面，支持时间轴片段裁剪导出 GIF，以及**按帧挑选（Cherry-Pick Frames）+ 交互关键帧自动标记**合成高清调色板 GIF（Web Worker 异步编码，不卡顿 UI）。
4. **AI 友好型双模控制**：
   - 在页面 `MAIN` 世界暴露自描述的 `window.__EGO_RECORDER__` 协议，供 `ego-browser nodejs` 通过 `page.evaluate()` 直接驱动录制、聚焦、加字幕、打标记与无头导出；
   - 配套提供 `ego-browser` 驱动 Helper 与 Agent Skill，支持「插件一键待命 60fps 硬件录制」和「纯无人值守 CDP 降级录制」双模式，最终由 AI 全自动完成一段 Web 功能操作演示录制并产出视频与 GIF。

---

## User Review Required

> [!IMPORTANT]
> **Chrome MV3 `tabCapture` 权限边界与双模策略**
> Chrome 安全策略规定 `chrome.tabCapture.getMediaStreamId()` 必须由用户手势（如点击插件图标、弹窗按钮或快捷键 `Alt+Shift+R`）触发授权后才能捕获标签页视频流。
> 本方案通过**双模融合**彻底解决该限制：
> 1. **高清扩展模式（推荐）**：用户点一次插件「AI 待命 / 开始捕获」后，Offscreen Document 持久持有该标签页流（**支持跨 `page.goto` 跳转不中断**），此后 AI 可通过 `window.__EGO_RECORDER__` 无限次自主控制录制起停、聚焦与导出。
> 2. **纯 AI 无人值守降级模式**：若完全无人工点击，配套的 `ego-browser` Helper 脚本可自动检测未授权状态，并无缝通过 `page.cdp("Page.startScreencast")` 抓帧 + 复用同一套弹簧聚焦放大引擎完成录制与 GIF/视频合成。

> [!NOTE]
> **视频容器格式说明**
> Chromium 158 原生 `MediaRecorder` 支持 `video/mp4;codecs=avc1`（优先）与 `video/webm;codecs=vp9`（自动回退）。GIF 编码使用纯 TypeScript/JS 的 `gifenc`（中位切分 256 色调色板 + 可选抖动）运行在 Web Worker 中，全程零外部二进制依赖。

---

## System Architecture

```mermaid
flowchart TB
    subgraph AI["AI Driver (ego-browser nodejs / Agent Skill)"]
        A1["page.click / fill / selectOption"]
        A2["page.evaluate(window.__EGO_RECORDER__)"]
        A3["CDP Screencast Fallback (无人值守)"]
    end

    subgraph Page["Target Web Page"]
        M["content-main.ts (MAIN World)\n暴露 window.__EGO_RECORDER__"]
        B["content-bridge.ts (ISOLATED World)\n监听 click/input/selectionchange\n计算元素归一化坐标 & 发送事件"]
    end

    subgraph Ext["Chrome MV3 Extension"]
        SW["background.ts (Service Worker)\n状态机 / 消息路由 / tabCapture 授权"]
        OFF["offscreen.ts (Offscreen Document)\nTab MediaStream -> Canvas 2D Camera Compositor\n(弹簧缩放 + 波纹 + 字幕) -> MediaRecorder"]
        DB[("IndexedDB\n原始视频 / 合成视频 / 交互时间轴")]
        UI["Popup & SidePanel\n参数配置 / AI 待命状态 / 实时事件流"]
        ST["Studio Page (studio.html)\n时间轴回放 / 关键帧跳转 / 选帧合成 GIF / 导出"]
    end

    A1 --> B
    A2 --> M <--> B
    B <--> SW
    UI <--> SW
    SW --> OFF
    OFF --> DB
    DB --> ST
    SW --> ST
    A3 -.->|"未授权时自动降级"| DB
```

---

## Proposed Changes

项目将在 `/Users/liyc/开发项目/chrome插件/ego video` 目录下以 **TypeScript + Vite + React** 构建，最终输出可直接加载至 `ego-browser` 的 `dist/` 插件目录，以及配套的 `ai-bridge/` 与 `skill/`。

### 1. Project Scaffolding & Build Pipeline

#### [NEW] [package.json](file:///Users/liyc/开发项目/chrome插件/ego%20video/package.json)
- 依赖：`react`, `react-dom`, `gifenc`, `lucide-react`
- 开发依赖：`typescript`, `vite`, `@vitejs/plugin-react`, `@types/chrome`, `@types/react`, `@types/react-dom`, `vitest`, `jsdom`
- 脚本：`dev`、`build`（构建多入口 MV3 插件到 `dist/`）、`test`（Vitest 单元测试）、`typecheck`

#### [NEW] [vite.config.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/vite.config.ts)
- 多入口 Rollup/Vite 构建配置：
  - HTML 入口：`popup.html`、`sidepanel.html`、`offscreen.html`、`studio.html`
  - 独立脚本入口：`background.ts`、`content-bridge.ts`、`content-main.ts`、`gif-worker.ts`
- 自动拷贝 `public/manifest.json` 与图标到 `dist/`，确保内容脚本为自包含 bundle（无 ES import 路径冲突）。

#### [NEW] [public/manifest.json](file:///Users/liyc/开发项目/chrome插件/ego%20video/public/manifest.json)
- `manifest_version: 3`
- 权限：`tabCapture`, `offscreen`, `activeTab`, `scripting`, `storage`, `downloads`, `sidePanel`, `tabs`
- `host_permissions: ["<all_urls>"]`
- 注册双世界 `content_scripts`（`content-main.js` 在 `MAIN` 世界 `document_start` 注入；`content-bridge.js` 在 `ISOLATED` 世界注入）
- 快捷键命令：`Alt+Shift+R`（一键切换录制/AI 待命）

---

### 2. Core Camera Engine & Shared Protocol

#### [NEW] [src/shared/types.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/shared/types.ts)
定义全链路强类型协议：
- `RecordingConfig`：分辨率预设（`720p | 1080p | 2k | native`）、帧率（`24 | 30 | 60`）、码率（Mbps）、格式（`auto | mp4 | webm`）、是否录音频、聚焦缩放参数（`clickZoom`, `inputZoom`, `selectZoom`, `springPreset`, `holdMs`, `autoZoomEnabled`）、视觉叠加项（`showRipple`, `showFocusRing`, `showCaptions`, `framePadding`）。
- `InteractionEvent`：`{ id, type: 'click' | 'input' | 'select' | 'ai_focus' | 'marker' | 'caption', timestampMs, normX, normY, normRect?, label?, zoom?, durationMs? }`。
- `GifExportOptions`：`{ mode: 'range' | 'frames', startMs?, endMs?, frameTimestampsMs?, frameDelayMs?, fps, width, maxColors, dither, speed, loop }`。
- `RecordingSessionRecord`：持久化到 IndexedDB 的完整录制记录（视频 Blob、时长、宽高、配置、交互事件时间轴、关键帧元数据）。

#### [NEW] [src/core/camera-engine.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/core/camera-engine.ts)
纯函数/无 DOM 依赖的**相机弹簧聚焦引擎**（同时供 Offscreen 实时合成器与 Studio 预览/导出复用，并编写完整单元测试）：
- **弹簧物理模型**：临界阻尼弹簧（`Slow / Smooth / Snappy` 三档刚度与阻尼系数），对 `(centerX, centerY, scale)` 进行逐帧积分，杜绝生硬跳变。
- **视口边界钳制（Clamping）**：当点击或输入框靠近屏幕边缘时，自动约束裁剪窗口在 `[0, width] × [0, height]` 内，永不出现黑边。
- **交互状态机**：
  - `click`：放大至 `clickZoom`（默认 `1.8x`），触发 500ms 扩散点击波纹，保持 `holdMs` 后平滑回退 `1.0x`；
  - `input`：聚焦到输入框中心（默认 `2.0x`），持续输入时自动续期 `typingIdleMs`，并绘制柔和的焦点高亮框；
  - `select`：根据 `Selection` Range 或 `<select>` 元素矩形自动计算最佳缩放倍数（避免大段文本被裁切），高亮选中区；
  - `ai_focus`：优先响应 AI 显式指定坐标/元素与自定义缩放倍率/时长。

#### [NEW] [src/core/compositor.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/core/compositor.ts)
Canvas 2D 高清画面合成器：
- 输入源视频帧（`HTMLVideoElement` 或 `ImageBitmap`）+ `CameraState` + 活跃动效列表；
- 可选绘制 Screen Studio 风格的圆角窗口阴影与渐变背景（`framePadding`），或纯全屏无边框高清画面；
- 叠加点击波纹、焦点聚光环、底部半透明 AI 步骤字幕条（`caption`）。

#### [NEW] [src/core/storage.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/core/storage.ts)
- IndexedDB（`ego-video-db`）封装：保存/读取/列出/删除录制会话（支持大体积视频 Blob，不受 `chrome.storage` 10MB 限制）。
- `chrome.storage.local` 封装：读写用户与 AI 默认录制参数。

---

### 3. Content Scripts & AI Control Protocol

#### [NEW] [src/content/content-main.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/content/content-main.ts)
运行在目标网页 `MAIN` 世界，挂载全局 `window.__EGO_RECORDER__`：
```ts
window.__EGO_RECORDER__ = {
  version: '1.0.0',
  help(): RecorderHelpSchema,
  getStatus(): Promise<RecorderStatus>,
  configure(partial: Partial<RecordingConfig>): Promise<RecordingConfig>,
  start(options?: Partial<RecordingConfig>): Promise<ActionResult>,
  pause(): Promise<ActionResult>,
  resume(): Promise<ActionResult>,
  stop(options?: { openStudio?: boolean }): Promise<StopResult>,
  focus(target: string | { x: number; y: number }, opts?: FocusOptions): Promise<ActionResult>,
  resetZoom(): Promise<ActionResult>,
  caption(text: string, durationMs?: number): Promise<ActionResult>,
  mark(label: string): Promise<ActionResult>,
  getTimeline(): Promise<InteractionEvent[]>,
  exportVideo(filename?: string): Promise<ExportResult>,
  exportGif(options?: Partial<GifExportOptions>): Promise<ExportResult>,
  openStudio(sessionId?: string): Promise<ActionResult>,
};
```
- **AI 友好设计**：所有方法返回结构化 JSON（包含 `ok`, `state`, `error`, `hint`），例如未授权 `tabCapture` 时会返回明确的 `hint: "ARM_REQUIRED_OR_USE_CDP_FALLBACK"`，便于 AI 决策。

#### [NEW] [src/content/content-bridge.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/content/content-bridge.ts)
运行在 `ISOLATED` 世界：
- 桥接 `content-main.ts`（`window.postMessage`）与 `background.ts`（`chrome.runtime.sendMessage`）。
- **智能 DOM 交互探测器**：
  - `pointerdown` / `click`：采集归一化坐标与目标元素 `getBoundingClientRect()`、语义标签（`aria-label` / 按钮文本），兼容 `ego-browser` 的合成事件与真实鼠标事件；
  - `focusin` / `input`：节流上报输入框位置与输入活跃心跳；
  - `selectionchange` / `change`：捕获文本划选区域矩形或下拉框变更；
  - 支持在 `focus(selector)` 中通过 CSS 选择器实时定位元素并自动计算视口归一化坐标。

---

### 4. Background Service Worker & Offscreen Recorder

#### [NEW] [src/background/background.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/background/background.ts)
- 维护全局录制状态机：`idle` → `armed`（已获 `tabCapture` 授权、随时可录）→ `recording` → `paused` → `processing`。
- 处理 `chrome.tabCapture.getMediaStreamId({ targetTabId })`，创建/复用 Offscreen Document（`offscreen.html`）。
- 转发 Content Script 的交互事件流给 Offscreen Compositor，确保**同标签页导航跳转后**新页面的 Content Script 自动重新接管事件上报，视频流不断裂。
- 管理 `chrome.downloads.download` 与 Studio 标签页打开。

#### [NEW] [src/offscreen/offscreen.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/offscreen/offscreen.ts) & [offscreen.html](file:///Users/liyc/开发项目/chrome插件/ego%20video/offscreen.html)
- 通过 `getUserMedia` 拉取高分辨率 Tab 视频流；
- 使用 `requestAnimationFrame`（或精准帧定时器避免后台节流）驱动 `CameraEngine` + `Compositor` 渲染到离屏 `<canvas>`；
- `MediaRecorder` 录制 `canvas.captureStream(fps)`，按首选 Codec（`video/mp4;codecs=avc1` → `video/webm;codecs=vp9` → `video/webm`）收集分片；
- 停止录制后将完整视频 Blob + 交互时间轴写入 IndexedDB，并支持**无头 GIF 导出**（当 AI 直接调用 `exportGif()` 时在后台 Worker 编码并触发下载）。

---

### 5. GIF Encoder Worker & Studio Editor UI

#### [NEW] [src/workers/gif-worker.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/workers/gif-worker.ts)
- 基于 `gifenc` 的纯浏览器端 GIF89a 编码 Worker：
  - 接收帧 RGBA 数据数组 + 每帧延迟 `delayMs` + 目标调色板色数（64/128/256）+ Floyd-Steinberg 抖动开关；
  - 实时回传编码进度 `0–100%`，输出 `Blob (image/gif)`。

#### [NEW] [src/studio/StudioApp.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/studio/StudioApp.tsx) & [studio.html](file:///Users/liyc/开发项目/chrome插件/ego%20video/studio.html)
精致的暗色专业录制工作室界面：
- **视频播放器 & 交互时间轴**：在进度条上直观标注所有「点击 / 输入 / 选中 / AI 标记」事件点，一键跳转；
- **GIF 导出双模式面板**：
  1. **区间裁剪模式**：拖动起止游标（In/Out），配置 FPS、宽度、色深、倍速，一键预览大小并导出；
  2. **帧精选模式（Cherry-Pick）**：自动抽取候选帧（默认包含全部交互关键帧 + 均匀采样帧），以网格缩略图展示，支持勾选/取消单帧、删除冗余帧、调节单帧停留时长（ms），精准合成演示 GIF；
- **一键导出区**：导出高清视频（`.mp4` / `.webm`）、导出 GIF（`.gif`）、导出操作时间轴 JSON（`.json`）；
- **历史录制列表**：管理 IndexedDB 中的录制记录。

#### [NEW] [src/popup/PopupApp.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/popup/PopupApp.tsx) & [src/sidepanel/SidePanelApp.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/sidepanel/SidePanelApp.tsx)
- **Popup**：一键「开启 AI 待命 / 立即录制 / 停止录制」、分辨率/帧率/码率/缩放倍率快捷预设、打开工作室与侧边栏。
- **Side Panel**：实时显示当前 AI 控制连接状态、录制时长、实时捕获的交互聚焦事件日志、一键插入标记/字幕。

---

### 6. AI Companion Bridge & Agent Skill

#### [NEW] [ai-bridge/ego-recorder-helper.mjs](file:///Users/liyc/开发项目/chrome插件/ego%20video/ai-bridge/ego-recorder-helper.mjs)
专为 `ego-browser nodejs` 设计的轻量 ESM Helper：
- `connectRecorder(page, config)`：检测页面 `window.__EGO_RECORDER__` 是否就绪及是否已授权 `tabCapture`；
- 若已授权：直接通过 `page.evaluate()` 驱动插件 60fps 硬件录制与无头导出；
- 若未授权（纯无人值守场景）：自动启动 `page.cdp("Page.startScreencast")` 帧采集 + 在本地复用同一套 `CameraEngine` 缩放坐标轨迹，支持导出 PNG 关键帧、GIF 与 MP4（利用本机 `ffmpeg` 若存在，或交由内置编码器）；
- 提供语法糖：`demoClick(page, selector, { caption, zoom })`、`demoFill(page, selector, text, { caption })`、`demoSelect(page, selector, value, { caption })`，让 AI 写操作演示脚本极其简洁！

#### [NEW] [skill/ego-video-recorder/SKILL.md](file:///Users/liyc/开发项目/chrome插件/ego%20video/skill/ego-video-recorder/SKILL.md)
一份可直接给 AI Agent 使用的 Skill 文档，规范 AI 如何使用本插件完成“打开 Web 系统 → 聚焦演示核心流程 → 导出高清视频 & 精选帧 GIF”的完整 SOP。

---

## Verification Plan

### Automated Tests
1. **类型检查与构建验证**：
   ```bash
   npm run typecheck
   npm run build
   ```
   确认 `dist/manifest.json`、所有 HTML/JS/Worker 产物完整无报错。
2. **核心引擎单元测试（Vitest）**：
   ```bash
   npm test
   ```
   - `tests/camera-engine.test.ts`：验证弹簧缩放收敛性、边缘防黑边钳制、点击/输入/选中三类事件的优先级与自动回正、AI 显式 `focus()` 覆盖逻辑；
   - `tests/gif-encoder.test.ts`：验证纯浏览器端 `gifenc` 编码管线能够从多帧 RGBA 图像正确生成合法的 `GIF89a` 文件头与多帧动画字节流。

### End-to-End AI Demo Verification (Real `ego-browser` Run)
3. **本地演示测试页 + AI 全自动操作录制**：
   - 在项目内提供一个交互丰富的本地演示 Web 页面（`demo/index.html`，含表单输入、下拉选择、文本高亮选中、弹窗提交、列表筛选等典型业务系统交互），通过本地 HTTP 服务启动；
   - 使用 `ego-browser` 加载构建好的插件（或在 `ego-browser` 中运行 AI 演示脚本），由 AI 全自动驱动完成「点击导航 → 输入表单 → 选中下拉/文本 → 提交保存」完整演示流程；
   - 验证产出的高清视频文件与抽取关键帧导出的 GIF 文件可正常播放、聚焦放大效果流畅、无黑边与错位。

### Manual Verification
4. **手动加载到 `ego-browser` 体验**：
   - 在 `ego-browser` 地址栏打开 `chrome://extensions/` → 开启「开发者模式」→「加载已解压的扩展程序」选择 `dist/` 目录；
   - 打开任意 Web 系统，点击插件图标配置参数并点击「开始录制」或「AI 待命」；
   - 点击按钮、在输入框打字、划选文本，停止后在自动弹出的 Studio 页面回放验证聚焦放大效果，并在「帧精选」面板挑选关键帧导出 GIF。

# Wosix Studio 2.0 风险审计报告与修复任务清单

> 审计日期：2026-12-10  
> 审计范围：`public/manifest.json`、`src/content/*`、`src/background/background.ts`、`src/offscreen/offscreen.ts`、`src/core/storage.ts`、`src/core/video-exporter.ts`、`src/studio/*`

---

## 一、代码级风险审计结论总览

| 编号 | 风险项 | 优先级 | 现状判定 | 核心代码问题定位 |
|---|---|---|---|---|
| **R1** | 页面级 API 安全 | **P0** | 高危裸奔 | `content-main.ts` 全局暴露 `window.__EGO_RECORDER__`；`content-bridge.ts` 无 origin/token 校验；`background.ts` 的 `AI_CONTROL` 对 `getTimeline` / `exportVideo` / `stop` / `configure` 未校验调用方是否为授权 Tab |
| **R2** | 隐私泄露 | **P0** | 高危缺口 | `offscreen.ts` 将未打码原始 `videoBlob` 永久存入 IndexedDB；`content-bridge.ts` 对 `input[type="password"]` 等敏感控件无过滤；无导出后销毁原片/自动脱敏机制 |
| **R3** | 录制状态恢复 | **P0** | 高危缺口 | `background.ts` 状态 `bg` 仅存 SW 内存（30s 休眠即丢失）；`offscreen.ts` 的 `recordedChunks` 仅存内存数组，崩溃或误关即整段丢失 |
| **R4** | 长视频性能 | **P1** | 明显瓶颈 | `storage.ts` 的 `listRecordingSessions()` 用 `getAll()` 全量读取所有大视频 Blob；`updateRecordingSessionProject()` 每次编辑都读写整个大视频 Blob；`cursorTrack` 无采样上限 |
| **R5** | 多标签页录制 | **P1** | 体验断层 | `tabCapture` 绑定单 Tab；切标签页/OAuth 弹窗无状态提示或自动暂停；关闭录制 Tab 时直接丢弃流而不抢救已录片段 |
| **R6** | 音视频同步 | **P1** | 功能缺失 | `video-exporter.ts` 的 WebCodecs 导出与 MediaRecorder 导出均只封装了视频轨，未混入录制音轨与配音音轨，剪切/倍速后音画未对齐 |
| **R7** | 编码兼容性 | **P1** | 边缘风险 | `resolveSupportedAvcConfig()` 固定 4 组 H.264 Level 4.0 配置，未按分辨率动态选 Level，且缺少 VP9/WebM WebCodecs 回退与编码能力诊断 |
| **R8** | 剪辑功能膨胀 | **P1** | 架构预警 | `StudioApp.tsx` 单文件已超 1100 行，耦合状态/渲染/导出/AI 协议；需确立“演示录屏精剪闭环”产品边界并拆分 hooks/services |

---

## 二、分阶段修复任务清单

### 阶段一：P0 安全、隐私与崩溃恢复（阻断级，优先修复）

#### 任务 P0-1：页面级 API 安全加固（防止恶意网页调用）
- **现状问题**：
  - `manifest.json` 在 `<all_urls>` 注入 `content-main.js`（MAIN World），任何网页脚本均可直接访问 `window.__EGO_RECORDER__`。
  - `background.ts` 中 `AI_CONTROL` 的 `configure`、`pause`、`resume`、`stop`、`getTimeline`、`exportVideo`、`exportGif`、`openStudio` 均未校验 `sender.tab.id === bg.armedTabId`，且未校验调用开关与来源授权。
- **修复方案**：
  1. **默认关闭页面 API 桥接 + 显式授权开关**：在 `RecordingConfig` 新增 `enablePageApi: boolean`（默认 `false`，或在点击「AI 待命 / Arm」时仅对当前授权 `armedTabId` + 当前 `origin` 开启）。
  2. **严格 Tab + Origin 绑定校验**：`background.ts` 的 `AI_CONTROL` 所有写操作与数据读取（除 `getStatus` 返回最小脱敏状态外）必须满足 `sender.tab?.id === bg.armedTabId` 且 `new URL(sender.tab.url).origin === bg.armedOrigin`，否则返回 `PAGE_API_UNAUTHORIZED`。
  3. **会话级随机 Nonce 握手**：`content-bridge.ts` 与 `content-main.ts` 之间不再使用静态字符串 `SOURCE_MAIN`，改用单页注入时生成的随机 channel token，防止页面脚本伪造 `window.postMessage` 绕过封装。
  4. **高危动作降权**：禁止网页侧 `AI_CONTROL` 直接静默触发 `exportVideo` / `exportGif` 下载或读取历史 `getTimeline`（仅允许读取本次授权会话的实时状态，或需用户显式开启「AI 自动化模式」）。
- **验收标准**：未授权页面调用 `window.__EGO_RECORDER__.getTimeline()` / `stop()` / `configure()` 全部被拒绝并返回错误码；已授权的 AI 演示页面全流程正常。

#### 任务 P0-2：隐私脱敏与原始视频生命周期保护
- **现状问题**：
  - `content-bridge.ts` 的 `handleInputFocus`、`describeElement`、`selectionchange` 会把密码框或敏感文本框的 label/选区文本记录进 `events`。
  - `offscreen.ts` 将未打码的原始全画幅视频永久存入 IndexedDB，且 Studio 打码后原片仍保留在本地。
- **修复方案**：
  1. **采集期敏感控件自动屏蔽**（`content-bridge.ts`）：对 `input[type="password"]`、`autocomplete` 含 `cc-`/`password`/`one-time-code`、以及带 `data-ego-private` 属性的元素，屏蔽 `label`/选区文本采集，并自动记录一个 `privacy_zone` 建议框。
  2. **AI 隐私扫描建议**：进入 Studio 时自动将采集期检测到的密码框/敏感区转换为待确认的「隐私打码」高亮建议，一键全选打码。
  3. **原片安全销毁（Burn-in / Purge）**：在 Studio 导出浮层和媒体列表增加 **「导出后自动擦除未打码原片」** 选项与 **「一键清空全部本地录制」** 按钮；支持在 `storage.ts` 中对原片提供一键物理删除（含关联 `audioBlobs` 与分片）。
- **验收标准**：密码框输入不会在 `events` 留下任何明文或文本摘要；勾选「导出后擦除原片」后 IndexedDB 中对应原始 Blob 被彻底清除。

#### 任务 P0-3：Service Worker 休眠恢复与录制断点防丢
- **现状问题**：
  - `background.ts` 的 `bg` 全在内存中，SW 休眠 30s 后重启即丢状态。
  - `offscreen.ts` 的 `recordedChunks` 全在内存中，崩溃即丢失整段录制。
- **修复方案**：
  1. **SW 状态持久化到 `chrome.storage.session`**：每次状态跃迁（`arm` / `start` / `pause` / `resume` / `stop` / `events` 增量节流写入）同步写入 `chrome.storage.session`，SW 启动时自动 `hydrateState()` 并向现存 Offscreen 文档发送 `OFFSCREEN_PING_STATE` 对齐真实录制状态。
  2. **录制中分片落盘（Chunked Draft Store）**：在 IndexedDB 新增 `recordingChunks` 表（key: `[sessionId, seq]`）与 `draftSessions` 表；`offscreen.ts` 的 `mediaRecorder.ondataavailable` 每 2 秒将分片异步写入 IndexedDB，不再长期囤积在 JS 内存数组。
  3. **异常退出自动恢复**：Studio 启动或扩展重启时检测 `draftSessions` 中未正常 `stop` 的草稿，弹出「检测到未完成录制，是否恢复为可编辑项目」提示，按 `seq` 拼接分片生成可编辑会话。
- **验收标准**：录制中手动终止 Service Worker（`chrome://serviceworker-internals`），状态与事件完整恢复且可正常停止；异常关闭浏览器后重启 Studio 可一键找回断点录制。

---

### 阶段二：P1 性能、可靠性与体验升级

#### 任务 P1-4：长视频存储拆表与内存峰值控制
- **现状问题**：
  - `storage.ts` 把 `videoBlob` 和元数据放在同一条记录里，`listRecordingSessions()` 用 `getAll()` 全量加载全部视频 Blob；`updateRecordingSessionProject()` 每次编辑都重写整个大 Blob。
  - `cursorTrack` 无上限，`URL.createObjectURL` 存在未释放点。
- **修复方案**：
  1. **IndexedDB 元数据与视频二进制分表（DB v3）**：将 `sessions` 拆为轻量的 `sessionMeta`（不含 Blob，仅含元数据、事件、`editProject`）和 `sessionBlobs`（`{ id, videoBlob }`）。`listRecordingSessions()` 与 `updateRecordingSessionProject()` 永不触碰大视频 Blob！
  2. **内存配额与录制上限守护**：使用 `navigator.storage.estimate()` 监控剩余配额，录制超过阈值（如剩余空间 < 500MB 或单段 > 30 分钟）时在侧边栏预警；`cursorTrack` 采用距离/时间抽稀（移动 < 1px 不入队）控制体积。
  3. **ObjectURL 统一托管释放**：封装 `ObjectUrlRegistry`，在会话切换、下载完成或页面卸载时自动 `revokeObjectURL`。

#### 任务 P1-5：多标签页录制与弹窗/跳转守护
- **现状问题**：切到新标签页或 OAuth 登录弹窗时无提示；关闭录制 Tab 直接释放流导致当前录制丢失。
- **修复方案**：
  1. **关闭录制 Tab 自动抢救保存**：`chrome.tabs.onRemoved` 触发时，若处于 `recording`/`paused`，先调用 `stopRecording(false)` 将已录内容安全落盘，再释放流。
  2. **跨 Tab 切换感知**：监听 `chrome.tabs.onActivated`，若用户离开 `armedTabId`，通过扩展徽章（Badge `PAUSE`/`OTHER`）与 SidePanel 提示“当前正在后台录制原标签页”，并提供「切回原标签页」或「切换录制到当前页」快捷入口。

#### 任务 P1-6：音视频同步与多轨音频混音导出
- **现状问题**：`video-exporter.ts` 的 WebCodecs 和 MediaRecorder 导出路径均丢弃了音轨，且剪切/倍速/配音未做统一音频时间轴合成。
- **修复方案**：
  1. **OfflineAudioContext 确定性音频时间轴渲染**：按 `TimelineMapper` 的 `project.clips` 逐段裁剪源视频音轨（支持 `playbackRate` 变速）并按 `outputTimeMs` 混入用户配音（`audioBlobs`），离线渲染出与视频总时长严格一致的 `AudioBuffer`。
  2. **WebCodecs `AudioEncoder`（AAC）+ `mp4-muxer` 音频轨封装**：将离线混音后的 `AudioBuffer` 编码为 `mp4a.40.2` 写入同一 MP4 容器，彻底解决剪切、倍速、配音后的音画同步问题。

#### 任务 P1-7：跨平台 GPU 与 H.264 编码兼容性矩阵
- **现状问题**：`resolveSupportedAvcConfig()` 固定 Level 4.0，高分辨率（2K/4K）或老旧核显/Linux GPU 可能硬编失败。
- **修复方案**：
  1. **动态分辨率 → H.264 Level 映射**：≤1080p 用 `avc1.640028`（L4.0），≤1440p 用 `avc1.640032`（L5.0），≤4K 用 `avc1.640033`（L5.1），并依次降级 `prefer-hardware` → `prefer-software`。
  2. **WebCodecs VP9/WebM 二级回退 + 能力自检**：H.264 不可用时自动尝试 WebCodecs VP9，最后回退到顺播 `MediaRecorder`，并在导出浮层提供清晰的编码器状态与分辨率降档（1080p / 720p）选项。

#### 任务 P1-8：控制剪辑功能膨胀与 `StudioApp.tsx` 模块化拆分
- **现状问题**：`StudioApp.tsx` 单文件已超 1100 行，职责过重；继续堆叠通用剪辑特性会稀释核心优势。
- **修复方案**：
  1. **确立产品边界（Product Charter）**：Wosix Studio 2.0 聚焦 **「录屏采集 → AI 删空镜 → 智能聚焦 → 步骤字幕 → 隐私打码 → 极速导出」** 6 步演示闭环，不做多图层特效、复杂转场、蒙版动画等重型 NLE 特性。
  2. **代码瘦身拆分**：将 `StudioApp.tsx` 拆分为 `useProjectHistory.ts`、`useTimelinePlayback.ts`、`useExportController.ts`、`useAiStudioBridge.ts` 四个职责单一的自定义 Hook，把 `StudioApp.tsx` 压回 350 行以内。

---

## 三、建议执行节奏

1. **Sprint 1（P0 阻断修复）**：`P0-1 页面 API 安全` → `P0-2 隐私脱敏与原片保护` → `P0-3 SW 休眠恢复与分片防丢`
2. **Sprint 2（P1 性能与可靠性）**：`P1-4 IndexedDB 拆表与内存优化` → `P1-5 多标签页守护` → `P1-7 编码兼容性矩阵`
3. **Sprint 3（P1 音画与架构治理）**：`P1-6 音视频同步与混音导出` → `P1-8 StudioApp 模块化拆分`

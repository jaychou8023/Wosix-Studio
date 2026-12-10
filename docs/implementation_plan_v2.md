# Ego Video Recorder v1.1 优化方案：精准对齐、鼠标轨迹与人类节奏控制

## Goal Description

针对首次真实录制（`http://192.168.31.186:8822/`）暴露的 4 个核心体验问题进行系统性修复与升级：

1. **修复输入框/元素标注错位**：解决 `chrome.tabCapture` 画面黑边（Letterbox / Pillarbox）导致的坐标偏移，让聚焦光环、点击波纹与鼠标光标实现 **100% 像素级精准对齐**。
2. **新增平滑鼠标光标与轨迹**：在录制画面中渲染高清矢量鼠标指针与渐隐移动轨迹，清晰展现 AI 或人工的操作路径。
3. **人类速度模拟（Human-Paced AI）**：升级 `ai-bridge/ego-recorder-helper.mjs`，支持贝塞尔曲线平滑移动鼠标、逐字拟真打字、页面阅读停顿，彻底告别“瞬移式”过快操作。
4. **面板参数增强**：在 Popup 与 SidePanel 面板中开放 **AI 演示速度**、**聚焦保持时间（`holdMs`）**、**是否开启自动聚焦（`autoZoomEnabled`）** 与 **鼠标轨迹开关**，并实时同步给 AI 驱动脚本。

---

## Root Cause Analysis（输入框错位根因）

```mermaid
flowchart LR
    A["网页视口 (viewportW × viewportH)\n例如 1280 × 900"] --> B["chrome.tabCapture 视频流\n固定 16:9 (1920 × 1080)\n左右自动填充黑边"]
    B --> C["旧版 compositor.ts\n直接用 nx * srcWidth 映射\n未扣除左右黑边 offsetX"]
    C --> D["结果：绿框向左偏移\n正好偏出黑边宽度"]
```

- `content-bridge.ts` 上报的 `normRect` 是基于网页视口 `window.innerWidth × window.innerHeight` 归一化的 `[0..1]` 坐标；
- `chrome.tabCapture` 输出的视频帧若宽高比与网页视口不同（例如侧边栏打开或窗口偏方），会在视频流左右或上下填充黑边；
- 旧版 `compositor.ts` 直接以整个 `srcWidth × srcHeight` 作为映射基准，导致标注框偏移且画面带有黑边。
- **修复方式**：事件与状态同步携带 `viewportWidth / viewportHeight`；`compositor.ts` 计算有效内容矩形 `contentRect = { x, y, w, h }`，裁剪与叠加层映射均严格基于 `contentRect`，一举消除黑边与坐标错位。

---

## Proposed Changes

### 1. Shared Types & Config Protocol

#### [MODIFY] [src/shared/types.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/shared/types.ts)
- 在 `RecordingConfig` 中新增：
  - `showCursor: boolean`（默认 `true`）
  - `showCursorTrail: boolean`（默认 `true`）
  - `aiSpeed: number`（AI 演示速度倍率：`0.5` 慢速教学 / `1.0` 人类标准 / `1.5` 偏快，默认 `1.0`）
- 在 `InteractionEvent` 中新增：
  - `type` 扩展 `'move'`（用于鼠标轨迹采样）
  - 可选字段 `viewportWidth?: number`、`viewportHeight?: number`
- 在 `CompositorOverlays` 中新增：
  - `cursor: { normX: number; normY: number; pressed: boolean; visible: boolean } | null`
  - `cursorTrail: Array<{ normX: number; normY: number; timestampMs: number }>`

---

### 2. Content Script: Viewport Info & Mouse Move Sampling

#### [MODIFY] [src/content/content-bridge.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/content/content-bridge.ts)
- 所有上报事件自动附带精确的 `viewportWidth: document.documentElement.clientWidth` 与 `viewportHeight: document.documentElement.clientHeight`（避免滚动条宽度引起细微偏移）。
- 新增节流 `pointermove` / `mousemove` 监听器（~25ms 间隔，仅在录制/待命时轻量上报 `{ type: 'move', normX, normY, viewportWidth, viewportHeight }`）。
- 对 `<input>` / `<textarea>` 聚焦时，若父级是带搜索图标/清除按钮的紧凑输入框容器（高度差 ≤ 10px），可选贴合真实可见输入框边界，避免边框偏小或偏移。

---

### 3. Camera Engine & Compositor: Pixel-Accurate Mapping + Cursor Trail

#### [MODIFY] [src/core/camera-engine.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/core/camera-engine.ts)
- 维护平滑虚拟光标状态（弹簧追踪 `cursorX / cursorY`）与最近 `260ms` 内的轨迹点队列 `cursorTrail`。
- 在 `click` / `input` / `ai_focus` 时同步更新光标目标位置并触发短暂按压态（`pressed`）。
- 严格遵循 `config.autoZoomEnabled`：关闭时相机始终锁定 `scale = 1.0, (0.5, 0.5)`，但点击波纹、聚焦框、鼠标轨迹与字幕仍可独立开关。
- 严格遵循 `config.holdMs` 与 `config.typingIdleMs`。

#### [MODIFY] [src/core/compositor.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/core/compositor.ts)
- 新增 `computeContentRect(srcWidth, srcHeight, viewportWidth?, viewportHeight?)`：自动剔除 `tabCapture` 的左右/上下黑边。
- `computeSourceCrop` 与 `mapPoint` 均基于 `contentRect` 计算，确保缩放画面与 `focusRing`、`ripples`、`cursor`、`cursorTrail` 像素级严丝合缝。
- 新增 **鼠标轨迹与高清矢量光标绘制**：
  - 轨迹：渐变透明度 + 渐细宽度的柔和光带；
  - 光标：带白色描边与柔和投影的矢量指针（点击时微缩反馈）。

---

### 4. Popup & SidePanel UI Controls

#### [MODIFY] [src/popup/PopupApp.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/popup/PopupApp.tsx)
#### [MODIFY] [src/sidepanel/SidePanelApp.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/sidepanel/SidePanelApp.tsx)
在参数配置卡片中新增并实时持久化以下控制项：
- **是否开启自动聚焦**（`autoZoomEnabled` 开关，关闭时灰显聚焦倍率与保持时间）
- **聚焦保持时间**（`holdMs` 滑块：`0.5s – 4.0s`，步进 `0.1s`）
- **AI 演示速度**（`aiSpeed` 三档快捷切换：`0.6x 慢速` / `1.0x 人类` / `1.5x 偏快`）
- **鼠标轨迹**（`showCursorTrail` 勾选框，与点击波纹、字幕条并列）

---

### 5. Human-Paced AI Bridge

#### [MODIFY] [ai-bridge/ego-recorder-helper.mjs](file:///Users/liyc/开发项目/chrome插件/ego%20video/ai-bridge/ego-recorder-helper.mjs)
- 新增 `humanMoveTo(page, targetX, targetY, speed)`：通过二次贝塞尔曲线分 14–22 步平滑调用 `page.mouse.move()`，在录制画面中留下自然流畅的鼠标移动轨迹。
- 升级 `demoClick` / `demoFill` / `demoSelect` / `demoPause`：
  - 自动从 `window.__EGO_RECORDER__.getStatus()` 读取用户在面板设置的 `aiSpeed`、`holdMs`、`autoZoomEnabled`；
  - `demoClick`：先平滑移鼠到目标按钮 → 停顿 `220ms`（让观众看清悬停）→ 点击 → 按 `holdMs` 停留观察结果；
  - `demoFill`：先平滑移鼠到输入框 → 点击聚焦 → 逐字输入（每字 `85–140ms / aiSpeed`）→ 停顿让观众看清输入结果；
  - 页面切换后自动停顿 `1.2s / aiSpeed` 供人类视线适应新页面。

---

## Verification Plan

### Automated Tests
1. 运行类型检查、单元测试与构建：
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```
   - 在 `tests/camera-engine.test.ts` 中新增用例：验证 `computeContentRect` 在 16:9 视频流内嵌 4:3/窄屏视口时的黑边扣除与坐标精确映射、验证 `autoZoomEnabled: false` 锁定 1.0x、验证鼠标轨迹点队列过期清理。

### End-to-End Real Recording Verification
2. 重新加载更新后的 `dist/` 插件并在 `ego-browser` 中以人类节奏重新录制 `http://192.168.31.186:8822/`：
   - 验证输入框绿色聚焦框与搜索框边缘像素级对齐；
   - 验证画面中可见清晰平滑的鼠标指针与移动轨迹；
   - 验证操作节奏舒缓自然（平滑移鼠、逐字输入 `SQL`、模块切换有阅读停顿），并受面板速度与保持时间参数控制。

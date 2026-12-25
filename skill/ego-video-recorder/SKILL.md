---
name: ego-video-recorder
description: 使用 Wosix Studio Chrome MV3 扩展录制 Web 产品演示视频，并在内置 Studio 中完成非破坏性多轨精剪、品牌包装、AI 配音与高清 MP4/GIF 导出。兼容 ego-browser、Playwright、Puppeteer 及 Chrome MCP 等任意可执行页面 JS 的浏览器驱动工具。
---

# Wosix Studio — Web 演示录制与自动精剪通用指南

Wosix Studio 是纯浏览器端 Chrome MV3 扩展，通过注入到页面的两个标准全局协议向任意 AI Agent 开放全链路能力（无需外部本地脚本依赖）：

- **录制协议**：`window.__EGO_RECORDER__`（注入在目标业务页面）
- **剪辑协议**：`window.__EGO_STUDIO__`（注入在 `studio.html` 多轨工作台）

随时可调用两者的 `.help()` 获取最新完整方法签名与参数说明。

---

## 标准 4 步闭环

### 1. 准备与握手（Pre-flight）

在目标业务标签页执行状态检查：

```js
const status = await page.evaluate(() => window.__EGO_RECORDER__?.getStatus?.());
```

- **就绪条件**：`status?.ok && status.armed && status.isArmedTabActive`
- **未就绪处理**：
  - 若 `window.__EGO_RECORDER__` 不存在，提示用户确认已加载 Wosix Studio 扩展并刷新当前页面；
  - 若 `armed !== true`，停止推进并提示用户在当前目标标签页点击扩展图标 **「开启 AI 待命」**（或按 `Alt+Shift+R`），待用户确认后再继续；
  - 默认始终走扩展录制管线（确保原始流写入扩展 IndexedDB 并进入 Studio「项目媒体」）；仅当用户明确要求不入库时，才考虑其他离线抓帧方式。

### 2. 同标签页人类节奏录制（Record）

所有演示操作（包括按用户提供的凭据执行登录、跨页/跨域跳转、菜单切换与表单填写）均在**同一个已待命标签页**内完成，避免新开 Tab 脱离捕获流：

```js
await page.evaluate(() => window.__EGO_RECORDER__.start());

// 操作节奏建议：模拟人类浏览，每次关键交互前后留 0.5–1.5s 视觉停顿；字幕使用自然解说口语，不要加「步骤 1：」前缀
await page.evaluate(() => window.__EGO_RECORDER__.caption('进入核心控制台，查看系统实时运行状态', 2600));
await page.evaluate(() => window.__EGO_RECORDER__.mark('核心控制台'));
// ... 使用当前浏览器驱动工具执行真实点击 / 滚动 / 逐字输入 ...

const result = await page.evaluate(() => window.__EGO_RECORDER__.stop({ openStudio: true }));
```

- 如需突出某个界面元素，可调用 `window.__EGO_RECORDER__.focus(selectorOrPoint, { zoom, durationMs, label })` 与 `resetZoom()`。

### 3. 录后客观验真（Verify）

不要仅凭 `result.ok` 或文件体积判断成功，必须核对 `result.health`：

- `motionRatio`：画面动态变化率（结合 32×18 网格与局部区块峰值变化检测，静止画面会触发 `STATIC_VIDEO_FRAMES`）
- `eventCount` / `cursorSampleCount`：采集到的真实交互与光标轨迹数
- `visitedUrls`：录制期间实际访问过的页面列表
- `warnings`：区分**阻断性告警**与**提示性告警**：
  - **阻断性告警（必须重新录制）**：`STATIC_VIDEO_FRAMES`、`NO_INTERACTIONS_CAPTURED`、`CHUNK_WRITE_ERROR`、`EMPTY_VIDEO`、`ZERO_DURATION` — 说明录制存在实质异常（如卡在登录页、操作落到其他标签页或写盘失败），应向用户如实报告异常详情并重新录制，不要继续后期包装。
  - **提示性告警（不阻断流程）**：`SHORT_RECORDING`、`LOW_FPS`、`TAB_SWITCHED_DURING_RECORDING` — 仅作信息提示；若 `motionRatio` 与交互数正常，可继续精剪交付。

### 4. Studio 非破坏性精剪与交付（Edit & Export）

`stop({ openStudio: true })` 会自动打开 `studio.html` 并将录制落入「项目媒体」。切换到该 Studio 标签页后，通过 `window.__EGO_STUDIO__` 按需编排：

```js
// 1) 自动精剪（非破坏性，全部支持撤销重做；删空镜默认保护字幕与配音时段）
await studioPage.evaluate(() => {
  window.__EGO_STUDIO__.autoTrimIdle({ minIdleMs: 3000, mode: 'cut', respectCaptionsAndAudio: true });
  window.__EGO_STUDIO__.autoPolishZooms({ maxScale: 2.0, springPreset: 'smooth' });
  window.__EGO_STUDIO__.autoGenerateCaptions();
});

// 2) 可选：设置视频封面页 / 隐私打码 / 画布包装（壁纸、macOS 外壳、投影、片头片尾卡、3D 镜头）
//    完整字段可通过 window.__EGO_STUDIO__.help() 或 getProject() 自检
await studioPage.evaluate(() => {
  window.__EGO_STUDIO__.setCover({ mode: 'poster-frame', durationMs: 300 });
  window.__EGO_STUDIO__.applyPatch({
    style: { aspectRatio: '16:9', padding: 40, borderRadius: 16 },
  });
});
```

#### 多引擎配音（异步轮询模式，适配任意超时限制）

支持 4 种引擎：`openai`（OpenAI 兼容网关）、`edge`（Edge TTS HTTP 代理）、`browser`（浏览器原生离线预览，不混入导出）、`indextts2`（高阶声音克隆）。

长耗时批量配音统一使用**异步启动 + 状态轮询**（每完成一条自动增量落盘，不依赖单次 `evaluate` 超时时间）：

```js
// 按需配置（若用户已在 Studio 配音面板填好，可跳过 configureTts）
await studioPage.evaluate(() =>
  window.__EGO_STUDIO__.configureTts({
    provider: 'openai', // 'openai' | 'edge' | 'browser' | 'indextts2'
    baseUrl: '<tts-base-url>',
    apiKey: '<api-key>',
    defaultVoice: '<voice-id>',
  })
);

const { jobId } = await studioPage.evaluate(() =>
  window.__EGO_STUDIO__.startVoiceoverJob({ fromCaptions: true })
);

let job;
do {
  await new Promise((r) => setTimeout(r, 2000));
  job = await studioPage.evaluate((id) => window.__EGO_STUDIO__.getVoiceoverJobStatus(id), jobId);
} while (job.status === 'running');
```

#### 导出或移交精修

- 需要直接出片：调用 `await studioPage.evaluate(() => window.__EGO_STUDIO__.exportProject({ format: 'mp4' }))`（支持 `'mp4' | 'webm' | 'gif'`）；
- 需要用户微调：保留已打开的 `studio.html` 标签页，汇报会话 ID、健康指标与已完成的轨道改动。

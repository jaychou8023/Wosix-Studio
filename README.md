<div align="center">

![Wosix Studio 2.2.2 Hero Banner](./assets/wosix-promo-hero.png)

# Wosix Studio 2.2.2

**简体中文** | [English](./README.en.md) | [日本語](./README.ja.md) | [한국어](./README.ko.md)

**AI 友好型 Web 演示录制、品牌包装与非破坏性多轨剪辑浏览器插件（优先推荐 Ego 浏览器，兼容 Chrome）**

[![Ego Browser](https://img.shields.io/badge/Recommended-Ego%20Browser-7C5CFF?style=flat-square)](https://github.com)
[![Manifest V3](https://img.shields.io/badge/Compatible-Chrome%20MV3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![WebCodecs](https://img.shields.io/badge/Export-WebCodecs%20MP4%20%2F%20GIF-7C5CFF?style=flat-square)](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API)
[![IndexTTS2](https://img.shields.io/badge/Voiceover-IndexTTS2%20Voice%20Clone-10B981?style=flat-square)](#%EF%B8%8F-声音克隆与-ai-自动语音讲解)
[![License: Non-Commercial](https://img.shields.io/badge/License-Non--Commercial%20%7C%20%E7%A6%81%E6%AD%A2%E5%95%86%E7%94%A8-EF4444?style=flat-square)](LICENSE)

**让 AI 自己操作浏览器、自己聚焦放大、自己去空镜打码、自己克隆音色配音，一键产出 2K 60fps 产品演示视频与高清 GIF！**

[快速开始](#-快速开始) · [核心特性](#-核心特性) · [AI Agent 接入](#-ai-agent-全自动驱动) · [声音克隆配音](#%EF%B8%8F-声音克隆与-ai-自动语音讲解) · [架构设计](#-架构概览)

</div>

---

## 为什么做这个项目？

给 Web 系统录功能演示视频，一直有三个痛点：
1. **传统录屏太死板**：没有聚焦放大、没有鼠标轨迹、没有字幕，录完像“监控录像”；
2. **商业工具太贵且封闭**：Screen Studio / FocuSee 不支持开源自托管，更**没有给 AI Agent 开放自动化协议**；
3. **AI 自动化操作太像机器人**：AI 瞬移点击、瞬间填表单，人类观众根本看不清，录完也无法二次精剪、打码和配音。

**Wosix Studio 2.2.2** 专为 **人类 + AI Agent 协同** 而生：
- 纯浏览器端零外部依赖（**优先推荐 Ego 浏览器**，同时兼容 Chrome，加载即用）；
- 既支持**人类像剪映/即梦一样多轨可视化精修**，又通过 `window.__EGO_RECORDER__` 与 `window.__EGO_STUDIO__` **向任意 AI Agent 开放全链路录制与剪辑能力**！

---

## 真实界面预览（Wosix Studio 2.2.2）

![Wosix Studio 2.2.2 真实界面截图](./assets/wosix-studio-real-ui.jpg)

> 上图为 **Wosix Studio 2.2.2** 实际运行截图：极简 44px 顶栏 + 左侧 AI 精剪/配音/镜头/字幕/打码/包装抽屉 + 中心电影感悬浮舞台（含矢量鼠标轨迹与步骤字幕）+ 底部胶片缩略图多轨时间轴 + 右侧画布/动效/光标检查器。

---

## 核心特性

![Wosix Studio 2.2.2 核心特性一览](./assets/wosix-promo-features.png)

| 能力模块 | 亮点说明 |
| --- | --- |
| **01 · 电影级 3D 镜头、弹簧聚焦与鼠标轨迹** | 临界阻尼弹簧物理插值（`Slow / Smooth / Snappy`）+ 零依赖 **WebGL2 3D 渲染管线**（`Pitch / Yaw / Roll` 透视倾斜、12-tap Poisson Disk 真实深度 **DoF 浅景深虚化**、焦点跟拍、悬浮卡片双模式与 3D 反投影交互），自带高清矢量光标、渐隐轨迹与点击波纹。 |
| **02 · 品牌包装、模板（Preset）与片头片尾卡 `v2.2`** | 内置 **6 套 1600×900 高质感离线壁纸** + 自定义图片上传（支持背景模糊/压暗）、**macOS 拟态浏览器窗框**（深/浅色、红绿灯与玻璃地址栏）、4 档深度阴影预设、**品牌片头封面与片尾 CTA 转化卡**（内置零网络矢量二维码生成 & 自定义二维码/Logo），支持 4 套内置品牌模板与一键保存自定义 Preset。 |
| **03 · 非破坏性多轨剪辑工作台（EDL）** | 录制原始干净画面 + 声明式 `EditProject` JSON，支持视频轨切断/删段/局部变速、片头片尾时间块、独立缩放镜头轨、AI 字幕轨、自动隐私脱敏打码轨、画布比例（`16:9 / 9:16 / 1:1 / 4:3`）与 `Cmd+Z` 全链路撤销重做。 |
| **04 · 多引擎 AI 语音讲解与声音克隆 `v2.2`** | 兼容 **OpenAI-compatible TTS / Edge TTS 免费神经语音 / 浏览器原生朗读 / IndexTTS2 声音克隆**（支持 5–15 秒麦克风直录或上传音频克隆音色），按字幕轨一键批量合成配音并绘制波形轨，离线混流导出有声 MP4/WebM。 |
| **05 · AI-Native 协议 + 双环境适配** | **优先推荐 Ego 浏览器**（零摩擦 AI 驱动），同时完全兼容标准 Chrome MV3；暴露 `window.__EGO_RECORDER__` 与 `window.__EGO_STUDIO__` 全链路协议，弹窗内置「一键复制 Agent Skill」，直接接入 Antigravity / Claude Code / Cursor / Codex。 |
| **06 · 硬件加速 MP4 & 帧精选高清 GIF 导出** | 视频导出优先启用 **WebCodecs 硬件 H.264 + AAC + `mp4-muxer`**（支持 `2K / 1080p / 720p` 三档与动态 Level 适配）；GIF 导出内置 Web Worker 256 色调色板与抖动算法，支持区间裁剪与交互关键帧 Cherry-Pick 自由选帧，片头/正片/片尾无缝合成。 |

---

## 快速开始

### 1. 本地构建插件

```bash
git clone https://github.com/jaychou8023/Wosix-Studio.git
cd Wosix-Studio
npm install
npm run build
```

### 2. 加载到 Ego 浏览器（推荐）或 Chrome

> **强烈推荐使用 Ego 浏览器**：天然支持 `ego-browser` AI 驱动协议与用户已登录上下文，配合本插件的「AI 待命」可实现零摩擦全自动操作录制；同时完全兼容标准 Chrome 浏览器。

1. 地址栏打开 `chrome://extensions/`
2. 开启右上角 **开发者模式（Developer mode）**
3. 点击 **加载已解压的扩展程序（Load unpacked）**，选择项目下的 `dist/` 目录
4. 点击右上角 **Wosix Studio** 插件图标：
   - **手动录制**：点「立即录制」，停止后自动进入 **Wosix Studio 2.2.2** 剪辑与导出；
   - **AI 驱动录制**：点一次「开启 AI 待命」，然后让 AI 接管浏览器自动演示！

---

## AI Agent 全自动驱动

点击插件弹窗底部的 **「一键复制 Agent Skill」**，直接粘贴给你的 AI Agent 即可完成安装。AI 驱动录制与自动精剪只需几行代码：

```js
// 1. 录制阶段：通过 window.__EGO_RECORDER__ 控制（支持 ego-browser / Playwright）
await page.evaluate(() => window.__EGO_RECORDER__.start({}));
await page.evaluate(() => window.__EGO_RECORDER__.caption('进入系统控制台，查看实时运行指标', 2600));
await page.evaluate(() => window.__EGO_RECORDER__.mark('登录页'));
// ... AI 以人类节奏执行点击、逐字输入、页面巡检 ...
await page.evaluate(() => window.__EGO_RECORDER__.stop({ openStudio: true }));

// 2. 后期阶段：在 Studio 2.2.2 通过 window.__EGO_STUDIO__ 全自动精剪与配音
await studioPage.evaluate(async () => {
  await window.__EGO_STUDIO__.autoTrimIdle({ mode: 'cut' });       // 自动切除加载等待空镜
  await window.__EGO_STUDIO__.autoPolishZooms();                   // 平滑合并抖动缩放镜头
  await window.__EGO_STUDIO__.autoGenerateCaptions();              // 自动生成步骤说明字幕
  await window.__EGO_STUDIO__.generateVoiceover({ fromCaptions: true }); // 按字幕合成 AI 配音
  await window.__EGO_STUDIO__.exportProject({ format: 'mp4' });    // 导出有声高清 MP4
});
```

---

## 声音克隆与 AI 自动语音讲解

Wosix Studio 2.2.2 左侧栏点击 **「配音」** 图标，兼容 OpenAI 风格的 **IndexTTS2** 语音网关：
- `GET /v1/voices`：拉取内置与自定义克隆音色
- `POST /v1/voices`（`multipart/form-data`: `name` + `file`）：上传 5–15 秒音频或麦克风直录一键克隆新音色
- `POST /v1/audio/speech`：高速合成 16-bit PCM WAV 语音并自动绘制时间轴波形

> 安全提示：API Key 仅保存在浏览器本地 `chrome.storage.local`，不会写入代码仓库。

---

## 架构概览

```mermaid
flowchart LR
    AI["AI Agent (ego-browser / Skill)"] -->|"window.__EGO_RECORDER__"| CS["Content Scripts\n(MAIN + ISOLATED)"]
    CS --> BG["Service Worker\n(同标签页校验 / 状态机)"]
    BG --> OFF["Offscreen Document\n(tabCapture + 高清流)"]
    OFF --> IDB[("IndexedDB v2\n原始视频 + 轨迹 + 音频 Blob")]
    IDB --> ST["Wosix Studio 2.2.2 多轨工作台\n(EditProject EDL + WebCodecs + AudioMixer)"]
    TTS["IndexTTS2 声音克隆网关"] <--> ST
```

### 目录结构

```text
├── public/manifest.json          # Chrome MV3 清单
├── src/
│   ├── background/               # Service Worker 状态机与同标签页保护
│   ├── content/                  # MAIN 世界 AI 协议 & ISOLATED DOM 交互采集
│   ├── offscreen/                # tabCapture 流捕获与无头导出
│   ├── core/                     # 弹簧相机、非破坏性渲染器、WebCodecs 导出、IndexTTS2 & 混音器
│   ├── studio/                   # Studio 2.2.2 多轨时间轴、画布打码/重定焦、配音面板、GIF 帧精选
│   ├── popup/ & sidepanel/       # 快捷参数面板（含一键复制 Agent Skill）与实时事件侧边栏
│   └── workers/                  # 纯浏览器端 gifenc 调色板 GIF 编码 Worker
├── ai-bridge/                    # ego-browser 人类节奏驱动 Helper（贝塞尔移鼠 + 逐字输入）
├── skill/ego-video-recorder/     # 开箱即用的 Agent Skill (SKILL.md)
└── tests/                        # Vitest 单元测试（61/61 通过）
```

---

## 测试与开发

```bash
npm run typecheck   # TypeScript 严格类型检查
npm test            # 运行全部 Vitest 单元测试（相机物理 / EDL / GIF / IndexTTS2）
npm run build       # 构建生产级 Chrome MV3 插件到 dist/
```

---

## 版本迭代记录

### v2.2.2（2026-12-25）
- **智能删空镜保护字幕与配音**：`detectIdleSpans` 自动保护活跃字幕、AI 配音（含 `holdEndMs` 反映射）与缩放镜头区间，仅在当前存活片段内扫描超过 `3.0s` 的纯空白等待段，彻底消除长讲解视频整条时间轴全标红的问题。
- **全链路清晰度提升**：StageCanvas 预览画布解除 `960px` 硬上限（Retina 屏最高 `1920px` 精修、`1440px` 流畅播放）；WebGL2 3D 纹理启用 `Mipmap + EXT_texture_filter_anisotropic` 与 DoF 焦点清晰死区；录制与导出按分辨率自动保底高码率（`1080p >= 14 Mbps`、`2K >= 22 Mbps`）。
- **录制健康验真防误报**：`background` 增加同窗口 `armedWindowId` 保护，彻底解决多窗口/多 Space 误报 `TAB_BACKGROUND_DURING_REC`；画面活性采样升级至 `32×18` + 局部块峰值差，并结合交互数与多页路由综合判定，不再误杀慢节奏深度解说。
- **新增「设为封面页」完整闭环**：支持从当前播放头一键截取封面或上传自定义封面图，支持「首帧定格（默认 `0.3s`）」与「片头背景」双模式、可选标题叠加、实时同步媒体库缩略图与一键下载高清 PNG，同步开放 `window.__EGO_STUDIO__.setCover()`。
- **WebCodecs 导出 3–5 倍提速**：恢复安全 `2.5x–4.0x` 自适应倍速解码、定格帧（`holdEndMs`）静态零重绘复用、2D 静态底图（背景+阴影+窗框）离屏缓存与 `encoder.ondequeue` 事件驱动背压；导出弹窗新增 `24 / 30 / 60 fps` 帧率选择与实时 ETA 预计剩余时间。
- **3D 电影镜头动效升级与检查器重构**：新增确定性导演编排引擎（`cinematic-choreographer`），默认 `zoom-triggered` 平面↔3D 丝滑推入/回正过渡（无缝匹配 2D 边距零跳变）、6 套电影机位确定性随机跟拍（相邻防重复 + 构图偏置 + 「🎲 换一批机位角度」+ 单镜锁定 `shotId`）以及 WebGL2 混合深度+径向鼠标景深追焦（`auto-cursor`）；右侧检查器 3-Tab 重构为 `画布 | 3D镜头 | 动效·光标`。

### v2.2.1（2026-12-25）
- **杜绝画幅压扁与默认 `16:9` 画布**：`offscreen` 录制改为严格等比 `contain` 绘制，彻底消除中途调整窗口宽度导致的画面横向拉伸；新建工程默认画布比例改为标准 `16:9`（导出 `1920×1080`）。
- **根治导出错帧与音画失步（Auto-Pacing）**：Studio 预览 `<video>` 改用屏幕外可见占位（消除 `display: none` 节流），导出时创建独立临时 `<video>` 与确定性逐帧 seek 兜底；新增 `VideoClip.holdEndMs` 画面自动定格延展机制与 `voiceover-sync` 对齐引擎，确保每句配音与当前操作 100% 同步且零尾部截断。
- **自然字幕清洗与单字幕防重叠**：`autoGenerateCaptions` 不再覆盖已有手工解说字幕、自动过滤 `marker` 事件并移除机械的「步骤 N：」前缀；渲染层同一时刻每位置仅绘制最高优先级单条字幕，杜绝字叠字。
- **录制健康验真、异步配音与稳定性修复**：新增录制帧活性采样与 `RecordingHealth` 异常告警横幅、同标签页跨域跟录、非阻塞 `startVoiceoverJob / getVoiceoverJobStatus` 异步配音轮询、时间轴多轨滚动防裁切，以及 `Map` 音色表修复（避免 `"__proto__"` 等特殊音色名引发白屏）与 `StudioErrorBoundary`。

### v2.2.0（2026-12-25）
- **品牌包装与模板体系（Brand Presets）**：新增 4 套开箱即用的内置品牌模板（`SaaS 暗黑演示` / `极光发布会` / `商务墨绿` / `极简白底`），并支持将当前整套包装（壁纸、窗框、阴影、Logo、片头/片尾文案）一键保存为自定义模板，跨会话复用。
- **内置 6 套离线壁纸与自定义背景**：打包 6 张 1600×900 WebP 高质感壁纸（`黑曜石丝绸 / 极光玻璃 / 暖沙丘 / 雪山云雾 / 翡翠流光 / 钛金属暗调`）至 `public/wallpapers/`，支持上传自定义背景图、背景高斯模糊与压暗调节；新增 IndexedDB v4 `brandAssets` 独立表与 60fps 同步离屏缓存。
- **macOS 拟态浏览器窗框与分层阴影**：新增深/浅色 macOS 窗框（红绿灯按钮、默认取自录制域名的居中玻璃地址栏、1px 高光描边），并与 WebGL2 3D 悬浮卡片深度集成、自动对齐反投影坐标；新增 4 档深度阴影预设与精细参数滑块。
- **品牌片头封面与片尾 CTA 转化卡**：支持非破坏性拼接片头封面（徽章/Logo/大标题/副标题/章节进度条）与片尾 CTA 转化卡（内置离线矢量二维码生成与自定义二维码图片、网址胶囊、底部说明），完整打通实时预览、多轨时间轴偏移与 WebCodecs MP4 / MediaRecorder / GIF 双引擎导出。
- **多引擎 AI 配音与文档重整**：配音能力覆盖 OpenAI-compatible、Edge TTS、浏览器原生与 IndexTTS2 声音克隆；同步重整中英文 README 核心特性矩阵。

### v2.1.0（2026-12-13）
- **3D 电影镜头与浅景深虚化（WebGL2）**：新增零依赖 WebGL2 3D 渲染管线，支持 3D 透视倾斜（`Pitch / Yaw / Roll` + FOV）、12-tap Poisson Disk 真实深度景深虚化（DoF）、暗角、动态焦点跟拍、铺满画布 / 3D 悬浮卡片（联动内边距 Padding 自由调节留白）双模式，预览与 MP4/WebM/GIF 导出 1:1 一致。
- **3D 交互反投影与 AI 导演联动**：新增单应矩阵正/反投影，开启 3D 透视后依然支持在舞台画布上精准点选与拖拽标注；支持通过 AI 自然语言指令一键开启/切换 3D 镜头预设。
- **录制边缘二次裁切修复**：修复 `offscreen` 录制画布按真实内容比例计算分辨率，并移除 Studio 渲染阶段对已去黑边源视频的重复裁切，彻底还原完整网页边缘。

### v2.0.1（2026-12-10）
- **安全与权限加固（P0）**：`content-bridge` 增加命令白名单与同源 `replyOrigin` 校验；`background` 锁定 `armedOrigin` 与标签页 ID 双重验证，高权限页面 API（`getTimeline / exportVideo / exportGif`）默认关闭，需在弹窗显式开启。
- **隐私脱敏与原片擦除（P0）**：自动识别 `password / secret / token / apikey / cvv / one-time-code` 及 `[data-wosix-private]` 区域，自动脱敏并生成高斯模糊遮罩；支持「导出成片后自动擦除未打码原片」与「一键清空本地原片」。
- **断点续录与崩溃恢复（P0）**：Service Worker 状态持久化至 `chrome.storage.session`，Offscreen 每 2 秒流式落盘分片至 IndexedDB，异常重启后 Studio 自动提示一键合并恢复。
- **性能与长视频优化（P1）**：IndexedDB 升级至 v3，大体积 `videoBlob` 拆离独立存储表（支持 v1/v2 自动迁移）；`cursorTrack` 时空抽稀限流、ObjectURL 自动回收、显示本地存储占用。
- **多标签页保护与音画同步（P1）**：关闭录制页自动抢救已录内容，切换标签页显示 `BG` 角标与快速切回横幅；引入 `OfflineAudioContext` 离线混音 + WebCodecs `AudioEncoder (AAC)`，带配音/倍速也可走硬件加速 MP4 导出；新增 H.264 动态 Level 适配与 `2K / 1080p / 720p` 三档清晰度切换；Studio 架构解耦为 4 个独立 Hook。

### v2.0.0（2026-12-10）
- 首个开源版本发布：支持电影级弹簧聚焦放大、矢量鼠标轨迹、AI-Native 录制协议与一键复制 Agent Skill、非破坏性多轨剪辑（EDL）、帧精选 256 色 GIF 导出、IndexTTS2 声音克隆与自动语音讲解。

## 产品交流与需求反馈

欢迎提交 Issue、Pull Request，或扫码加入产品交流（备注 **Wosix** 即可）：

<div align="center">
  <img src="./assets/community-qr.png" width="200" alt="Wosix Studio 产品交流二维码" />
  <p>微信扫码 · 产品使用交流 / 新功能需求提交（请备注 <b>Wosix</b>）</p>
</div>

## 开源协议（禁止商用）

本项目采用 **[Wosix Studio 2.0 Non-Commercial License](LICENSE)**：

- **允许**：个人学习、技术研究、开源交流与非营利场景下的免费使用、修改与分发（需保留原版权声明）。
- **禁止**：禁止将本项目或其衍生代码用于任何商业用途（包括但不限于付费售卖、商业 SaaS 托管、打包集成进商业产品或对外收费交付）。

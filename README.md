<div align="center">

![Wosix Studio 2.0 Hero Banner](./assets/wosix-promo-hero.png)

# Wosix Studio 2.0

**简体中文** | [English](./README.en.md) | [日本語](./README.ja.md) | [한국어](./README.ko.md)

**AI 友好型 Web 演示录制与非破坏性多轨剪辑浏览器插件（优先推荐 Ego 浏览器，兼容 Chrome）**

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

**Wosix Studio 2.0** 专为 **人类 + AI Agent 协同** 而生：
- 纯浏览器端零外部依赖（**优先推荐 Ego 浏览器**，同时兼容 Chrome，加载即用）；
- 既支持**人类像剪映/即梦一样多轨可视化精修**，又通过 `window.__EGO_RECORDER__` 与 `window.__EGO_STUDIO__` **向任意 AI Agent 开放全链路录制与剪辑能力**！

---

## 真实界面预览（Wosix Studio 2.0）

![Wosix Studio 2.0 真实界面截图](./assets/wosix-studio-real-ui.jpg)

> 上图为 **Wosix Studio 2.0** 实际运行截图：极简 44px 顶栏 + 左侧 AI 精剪/配音/镜头/字幕/打码/包装抽屉 + 中心电影感悬浮舞台（含矢量鼠标轨迹与步骤字幕）+ 底部胶片缩略图多轨时间轴 + 右侧画布/动效/光标检查器。

---

## 核心特性

![Wosix Studio 2.0 核心特性一览](./assets/wosix-promo-features.png)

| 能力模块 | 亮点说明 |
| --- | --- |
| **01 · 电影级聚焦放大与鼠标轨迹** | 临界阻尼弹簧物理插值（`Slow / Smooth / Snappy` 三档护眼曲线），点击/输入/划选自动聚焦，自带**高清矢量光标、渐隐轨迹、点击波纹、聚焦光环**，自动扣除 `tabCapture` 黑边实现像素级对齐。 |
| **02 · AI-Native 协议 + 一键复制 Skill** | 页面 `MAIN` 世界暴露自描述 `window.__EGO_RECORDER__`，支持贝塞尔曲线拟人移鼠与逐字打字；插件弹窗内置 **「一键复制 Agent Skill」**，直接粘贴给 Antigravity / Claude Code / Cursor / Codex 即可自动安装使用。 |
| **03 · Wosix Studio 2.0 非破坏性多轨剪辑** | 录制原始干净画面 + 声明式 `EditProject` JSON（EDL），支持**视频轨切断/删段/局部变速、独立缩放镜头轨、AI 字幕轨、隐私模糊打码轨、画布比例（16:9 / 9:16 / 1:1 / 4:3）与品牌水印**，全程支持 `Cmd+Z` 撤销重做。 |
| **04 · 声音克隆 + 自动语音讲解** | 原生接入 **IndexTTS2**，支持**麦克风现场录 5–15 秒或上传音频一键克隆音色**、按字幕轨一键批量合成 WAV 讲解并渲染翠绿波形配音轨，Web Audio 实时同步预览并混流导出**有声 MP4/WebM**。 |
| **05 · 帧精选高清 GIF & 极速 MP4 导出** | 视频导出优先启用 **WebCodecs 硬件 H.264 + `mp4-muxer`**；GIF 导出内置 Web Worker 256 色调色板与抖动算法，支持「区间裁剪」与「交互关键帧 Cherry-Pick 自由选帧」双模式。 |
| **06 · 3D 电影镜头与浅景深虚化** | 零依赖 **WebGL2** 渲染管线，支持 3D 透视倾斜（`Pitch / Yaw / Roll`）、基于真实深度的 12-tap Poisson Disk **浅景深虚化（DoF）**、暗角、焦点动态跟拍、铺满画布 / 3D 悬浮卡片（联动内边距留白）双模式，且支持 3D 视角下的画布交互标注与自然语言 AI 导演指令一键开关。 |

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
   - **手动录制**：点「立即录制」，停止后自动进入 **Wosix Studio 2.0** 剪辑与导出；
   - **AI 驱动录制**：点一次「开启 AI 待命」，然后让 AI 接管浏览器自动演示！

---

## AI Agent 全自动驱动

点击插件弹窗底部的 **「一键复制 Agent Skill」**，直接粘贴给你的 AI Agent 即可完成安装。AI 驱动录制与自动精剪只需几行代码：

```js
// 1. 录制阶段：通过 window.__EGO_RECORDER__ 控制（支持 ego-browser / Playwright）
await page.evaluate(() => window.__EGO_RECORDER__.start({}));
await page.evaluate(() => window.__EGO_RECORDER__.caption('步骤 1：登录系统控制台', 2600));
await page.evaluate(() => window.__EGO_RECORDER__.mark('登录页'));
// ... AI 以人类节奏执行点击、逐字输入、页面巡检 ...
await page.evaluate(() => window.__EGO_RECORDER__.stop({ openStudio: true }));

// 2. 后期阶段：在 Studio 2.0 通过 window.__EGO_STUDIO__ 全自动精剪与配音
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

Wosix Studio 2.0 左侧栏点击 **「配音」** 图标，兼容 OpenAI 风格的 **IndexTTS2** 语音网关：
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
    IDB --> ST["Wosix Studio 2.0 多轨工作台\n(EditProject EDL + WebCodecs + AudioMixer)"]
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
│   ├── studio/                   # Studio 2.0 多轨时间轴、画布打码/重定焦、配音面板、GIF 帧精选
│   ├── popup/ & sidepanel/       # 快捷参数面板（含一键复制 Agent Skill）与实时事件侧边栏
│   └── workers/                  # 纯浏览器端 gifenc 调色板 GIF 编码 Worker
├── ai-bridge/                    # ego-browser 人类节奏驱动 Helper（贝塞尔移鼠 + 逐字输入）
├── skill/ego-video-recorder/     # 开箱即用的 Agent Skill (SKILL.md)
└── tests/                        # Vitest 单元测试（23/23 通过）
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

### v2.1.0（2026-12-13）
- **3D 电影镜头与浅景深虚化（WebGL2）**：新增零依赖 WebGL2 3D 渲染管线，支持 3D 透视倾斜（`Pitch / Yaw / Roll` + FOV）、12-tap Poisson Disk 真实深度景深虚化（DoF）、暗角、动态焦点跟拍、铺满画布 / 3D 悬浮卡片（联动内边距 Padding 自由调节留白）双模式，预览与 MP4/WebM/GIF 导出 1:1 一致。
- **3D 交互反投影与 AI 导演联动**：新增单应矩阵正/反投影，开启 3D 透视后依然支持在舞台画布上精准点选与拖拽标注；支持通过 AI 自然语言指令一键开启/切换 3D 镜头预设。
- **录制边缘二次裁切修复**：修复 `offscreen` 录制画布按真实内容比例计算分辨率，并移除 Studio 渲染阶段对已去黑边源视频的重复裁切，彻底还原完整网页边缘。
- **品牌标识与开源入口**：Studio 顶栏与 Popup 顶栏升级版本标识至 `v2.1.0`，新增 GitHub（`jaychou8023`）与求 Star 快捷徽章。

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

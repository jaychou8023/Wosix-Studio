# Ego Video Studio 2.0 — 非破坏性多轨剪辑与 AI 协同优化方案

## Goal Description

当前 `StudioApp.tsx` 本质上是「**只读播放器 + GIF 导出器**」，核心瓶颈在于：录制时直接把缩放、光环、字幕、鼠标“焊死”在视频像素里，导致录完后**无法删减卡顿片段、无法微调放大倍率或错位、无法修改字幕、无法给敏感信息打码**，也无法让 AI 对成片做二次精剪。

对标行业标杆（**Screen Studio / FocuSee / Arcade / 剪映**），同时面向「**未来开放给 AI 自动精剪 + 人类随时上去精修**」的双重场景，本方案将 Studio 升级为 **非破坏性、声明式 JSON（EDL）驱动的多轨剪辑工作台**。

---

## 行业对标与核心差距分析

| 能力维度 | 行业标杆（Screen Studio / FocuSee / 剪映） | 当前 Studio v1.1 | Studio 2.0 规划 |
| --- | --- | --- | --- |
| **底层架构** | 录制原始干净画面 + 元数据轨迹，后期实时非破坏性渲染 | 录制时像素焊死，不可逆 | **原始画面 + 声明式 `EditProject` JSON（EDL）** |
| **片段剪辑** | 首尾裁剪、中间切断删段（去加载等待）、局部加速（2x–4x） | ❌ 不支持（仅 GIF 区间） | ✅ **视频轨分割/删段/变速 + 一键删空镜** |
| **聚焦缩放轨** | 独立缩放轨，可拖拽起止时间、改倍率、改聚焦点、删误触缩放 | ❌ 录完不可改 | ✅ **独立 Zoom 轨道（增/删/拖时长/点画面重定焦）** |
| **字幕与标注** | 独立字幕轨、文字编辑、箭头/红框标注、**敏感信息马赛克/模糊** | ❌ 字幕焊死、无打码 | ✅ **字幕轨 + 标注/脱敏模糊轨（政企刚需）** |
| **画布与包装** | 后期自由切换 16:9 / 9:16 / 1:1、背景渐变、圆角、阴影、水印 | ❌ 录前定死 | ✅ **画布样式实时切换 + 品牌水印** |
| **鼠标与动效** | 后期开关鼠标、调光标大小、平滑度、点击音效/波纹 | ❌ 录前定死 | ✅ **后期实时开关与调参** |
| **音频与旁白** | 背景音乐、TTS AI 配音、音量包络 | ❌ 仅静默/原声 | ✅ **P2 扩展：音频轨 / AI 配音接入点** |
| **AI 协同优化** | 结构化时间轴 API，AI 自动去停顿/润色字幕/脱敏打码 | ❌ 无剪辑 API | ✅ **统一 `EditProject` 协议 + `window.__EGO_STUDIO__` + Undo/Redo** |

---

## 核心架构：为什么必须做「非破坏性 `EditProject` JSON」？

```mermaid
flowchart TB
    subgraph Record["录制阶段（轻量、无损）"]
        R1["原始干净 Tab 视频流\n(rawVideoBlob, 无缩放/无叠加层)"]
        R2["高精度交互与鼠标轨迹\n(events[], cursorTrack[], viewportSize)"]
    end

    subgraph Project["统一剪辑真相源（EditProject JSON / EDL）"]
        P1["clips[]: 片段裁剪 / 删段 / 局部变速"]
        P2["zooms[]: 可编辑缩放块 (start, end, x, y, scale, spring)"]
        P3["captions[]: 可编辑字幕块 (start, end, text, style)"]
        P4["annotations[]: 脱敏模糊马赛克 / 红框 / 箭头 / 徽章"]
        P5["style: 画布比例 / 背景 / 圆角 / 光标 / 水印"]
    end

    subgraph Editors["双端协同编辑（共享 Undo/Redo 栈）"]
        H["人类可视化多轨时间轴\n(拖拽 / 切断 / 画面点选重定焦 / 框选打码)"]
        AI["AI 自动化优化接口\n(去加载等待 / 润色字幕 / 合并抖动缩放 / 自动脱敏)"]
    end

    subgraph Render["统一渲染与导出引擎"]
        PRE["Studio 实时 60fps Canvas 预览"]
        EXP["离线确定性导出\nMP4 (H.264) / WebM / 高清 GIF / 静态标注图"]
    end

    R1 & R2 -->|"自动生成初始 EDL"| Project
    H <--> Project
    AI <--> Project
    Project --> PRE
    Project --> EXP
```

> [!IMPORTANT]
> **对 AI 极其友好的核心价值**
> 当所有剪辑动作都收敛到同一份强类型 `EditProject` JSON 时：
> - **AI 不需要重录、不需要写复杂 ffmpeg 命令**，只需调用结构化 API（如 `cutRange`、`setZooms`、`autoTrimIdle`、`addBlurMask`、`updateCaptions`）即可完成专业级精剪；
> - **人类打开 Studio 立刻能看到 AI 剪出来的每一条轨道色块**，不满意某处直接鼠标拖拽微调或 `Cmd+Z` 撤销，真正实现 **AI 粗剪 80% + 人类精修 20%**。

---

## User Review Required

> [!IMPORTANT]
> **录制产物存储策略（需确认）**
> 改为非破坏性架构后，录制结束时 IndexedDB 保存的是**原始干净视频（`rawVideoBlob`）+ 完整轨迹 + 自动生成的初始 `EditProject`**：
> - **优点**：Studio 里可以 100% 自由修改任何缩放、鼠标、字幕、背景、裁剪、打码，且录制阶段 CPU 占用更低、更稳（不用在录屏时实时做高开销 2K Canvas 合成）；
> - **代价**：导出成片 MP4/WebM 时需要在 Studio 中做一次「渲染导出」（10–30 秒视频约需数秒至十几秒，支持进度条），同时仍可保留「快速直出（跳过剪辑）」选项。
>
> 请确认是否接受「录原始流 + Studio 实时预览与按需渲染导出」这一行业标准架构（Screen Studio / FocuSee 同款）。

---

## Proposed Changes（分阶段实施路线图）

为保证每个阶段都能独立交付、立即见到效果，建议按 **P0 → P1 → P2** 三个里程碑推进：

### Phase 1（P0 — 核心骨架与最高频刚需，优先落地）

#### 1. 声明式剪辑项目模型与状态管理
##### [NEW] [src/shared/edit-project.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/shared/edit-project.ts)
定义完整强类型 `EditProject`（EDL）数据结构与纯函数编译器：
- `VideoClip`: `{ id, sourceStartMs, sourceEndMs, speed: number }`（支持首尾裁剪、中间切断删段、局部 `0.5x–4x` 加速，如把表单输入或加载等待一键 2x 加速）
- `ZoomSegment`: `{ id, startMs, endMs, normX, normY, scale, springPreset, sourceEventId? }`（自动从录制的 `click/input/ai_focus` 合并生成，自动过滤间隔过近的抖动缩放）
- `CaptionItem`: `{ id, startMs, endMs, text, position: 'bottom' | 'top', style }`
- `AnnotationItem`: `{ id, type: 'blur' | 'box' | 'arrow' | 'badge', startMs, endMs, normRect, color?, blurPx?, label? }`（支持**敏感信息高斯模糊/马赛克打码**、高亮红框、指示箭头）
- `CanvasStyle`: `{ aspectRatio: 'auto' | '16:9' | '4:3' | '1:1' | '9:16', padding, borderRadius, backgroundGradient, showCursor, cursorScale, showCursorTrail, showRipple, showFocusRing, watermarkText? }`
- `TimelineMapper`: 实现 `outputTimeMs <-> sourceTimeMs` 双向精确映射（裁剪删段与变速后，所有缩放/字幕/标注仍严丝合缝）。

#### 2. 非破坏性录制与历史兼容
##### [MODIFY] [src/offscreen/offscreen.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/offscreen/offscreen.ts)
##### [MODIFY] [src/shared/types.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/shared/types.ts)
- 录制时支持保存纯净原始流（已自动扣除黑边的满屏画面）+ 完整高频 `cursorTrack` + `events` + 自动生成的默认 `editProject`；
- 完全向下兼容旧版已保存的历史会话（旧会话自动包装为只读视频轨 + 可叠字/裁剪/打码）。

#### 3. 统一实时预览与确定性导出引擎
##### [NEW] [src/core/project-renderer.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/core/project-renderer.ts)
- 复用于 **Studio 60fps 实时 Canvas 预览** 与 **离线视频/GIF 渲染导出**；
- 在任意 `outputTimeMs` 上确定性计算当前画面：应用 `VideoClip` 映射 → `CameraEngine` 缩放裁切 → `AnnotationItem`（模糊马赛克/红框/箭头）→ 矢量光标与轨迹 → 点击波纹 → 字幕条 → 圆角背景与水印。
##### [NEW] [src/core/video-exporter.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/core/video-exporter.ts)
- 基于 `Canvas + MediaRecorder`（及后续可扩展 WebCodecs）把剪辑后的 `EditProject` 渲染导出为高清 MP4 / WebM，并升级 GIF 导出直接渲染剪辑后的成片（带字幕、打码与裁剪）。

#### 4. Studio 2.0 多轨时间轴与交互画布
##### [NEW] [src/studio/components/MultiTrackTimeline.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/studio/components/MultiTrackTimeline.tsx)
##### [NEW] [src/studio/components/StageCanvas.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/studio/components/StageCanvas.tsx)
##### [NEW] [src/studio/components/InspectorPanel.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/studio/components/InspectorPanel.tsx)
##### [MODIFY] [src/studio/StudioApp.tsx](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/studio/StudioApp.tsx)
- **多轨可视化时间轴**（支持时间轴缩放 `+/-`、吸附对齐、`Space` 播放暂停、`S` 切断片段、`Delete` 删除选中块、`Cmd+Z / Cmd+Shift+Z` 撤销重做）：
  1. **视频片段轨**：拖拽首尾裁剪、播放头一键切断（Split）、删掉多余空段、单段变速（`1x / 1.5x / 2x / 3x`）；
  2. **聚焦缩放轨**：每个缩放段可视化为色块，可拖动起止时间、在右侧 Inspector 改倍率/手感、或在**预览画面上直接点击重设聚焦中心点**；
  3. **字幕轨**：增/删/拖时长、直接改文案与位置；
  4. **标注与打码轨**：在预览画面上直接**鼠标框选区域一键打马赛克/高亮框**（特别适合给内网 IP、Token、账号密码脱敏）。
- **右侧属性与样式面板**：实时切换画布比例（`16:9 / 4:3 / 1:1 / 9:16`）、背景渐变预设、圆角/边距、光标/轨迹/波纹开关、一键导出 MP4 / GIF / 精选帧 GIF / 项目 JSON。

---

### Phase 2（P1 — AI 开放剪辑协议与一键智能优化）

#### 5. AI-Native 剪辑控制协议（开放给任意 AI Agent）
##### [NEW] [src/core/ai-editor-ops.ts](file:///Users/liyc/开发项目/chrome插件/ego%20video/src/core/ai-editor-ops.ts)
暴露标准化的结构化剪辑原语（同时挂载到 Studio 页面 `window.__EGO_STUDIO__` 与插件消息总线，供 `ego-browser` / Agent Skill 直接调用）：
- `getProject()` / `applyPatch(ops)` / `undo()` / `redo()`
- **内置一键智能优化算子（人类可在 UI 一键点，AI 也可直接调）**：
  - `autoTrimIdle({ minIdleMs, keepPaddingMs })`：自动识别并切除/加速无操作等待空段（如「加载中…」）；
  - `autoPolishZooms({ maxScale, minGapMs, springPreset })`：自动合并相近缩放段、消除频繁进出抖动、平滑节奏；
  - `autoGenerateCaptions(template)`：基于交互事件语义标签（点击按钮名、输入字段名）自动生成结构化步骤字幕草稿，AI 可进一步润色；
  - `addPrivacyBlur(rectOrEventId, { startMs, endMs })`：AI 识别敏感字段后自动叠加脱敏模糊块；
  - `exportProject({ format: 'mp4' | 'webm' | 'gif', preset })`：无头触发成片导出。
- 同步更新 `skill/ego-video-recorder/SKILL.md`，让 AI 具备「**录制 → 自动精剪优化 → 交由人类微调导出**」的完整闭环能力。

---

### Phase 3（P2 — 进阶包装与音视频扩展，按需迭代）

- **音频与 AI 旁白轨**：导入本地 BGM、或按字幕轨接入 TTS 语音合成（如 Gemini TTS）自动生成同步解说配音 + 音量淡入淡出。
- **片头/片尾卡片与章节目录**：一键生成带产品标题/Logo 的 2 秒片头与总结片尾，导出 Markdown 图文步骤手册（关键帧截图 + 字幕自动配对）。
- **静态标注图导出**：任意帧一键导出带红框/箭头/打码的高清 PNG，直接贴入产品文档或 PPT。

---

## Open Questions

> [!NOTE]
> 在开始编码前，想先确认 2 个优先级偏好：
> 1. **首期实施范围**：建议先一次做完 **Phase 1（P0 非破坏性多轨剪辑 + 打码/字幕/缩放精修 + 导出）+ Phase 2（P1 AI 剪辑协议与一键去空镜/平滑缩放）**，还是先只做 P0？
> 2. **打码/标注重点**：对于你的政企/安全产品演示场景（如 SecBase、漠小测），**敏感信息模糊打码**和**16:9 / 竖屏画布切换**是否都列为 P0 必做项？

---

## Verification Plan

### Automated Tests
```bash
npm run typecheck
npm test
npm run build
```
- `tests/edit-project.test.ts`：验证 `TimelineMapper` 在多段删减 + 局部 2x 变速下的时间轴双向映射精度、Undo/Redo 栈一致性、`autoTrimIdle` 与 `autoPolishZooms` 算子正确性。
- `tests/camera-engine.test.ts` & `tests/gif-encoder.test.ts`：确保原有核心引擎与 GIF 编码回归全部通过。

### End-to-End & Manual Verification
1. 用 `ego-browser` 录制一段含等待空段、密码输入、多页面切换的演示视频，自动进入 **Studio 2.0**；
2. 测试**人类可视化编辑**：切断删掉一段加载等待 → 拖拽修改缩放段倍率并点击画面重设聚焦点 → 框选密码/IP 区域添加脱敏模糊 → 修改字幕文案 → 切换 16:9 渐变背景 → 导出高清 MP4 与 GIF；
3. 测试**AI 自动精剪**：通过 `window.__EGO_STUDIO__` 调用 `autoTrimIdle()` + `autoPolishZooms()` + 批量润色字幕，确认多轨 UI 实时同步更新且人类可随时 `Cmd+Z` 撤销或微调。

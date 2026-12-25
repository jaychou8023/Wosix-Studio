<div align="center">

![Wosix Studio 2.2.2 Hero Banner](./assets/wosix-promo-hero.png)

# Wosix Studio 2.2.2

[简体中文](./README.md) | **English** | [日本語](./README.ja.md) | [한국어](./README.ko.md)

**AI-Native Web Demo Recorder, Brand Packaging & Non-Destructive Multi-Track Video Studio (Recommended for Ego Browser, Compatible with Chrome)**

[![Ego Browser](https://img.shields.io/badge/Recommended-Ego%20Browser-7C5CFF?style=flat-square)](https://github.com)
[![Manifest V3](https://img.shields.io/badge/Compatible-Chrome%20MV3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![WebCodecs](https://img.shields.io/badge/Export-WebCodecs%20MP4%20%2F%20GIF-7C5CFF?style=flat-square)](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API)
[![IndexTTS2](https://img.shields.io/badge/Voiceover-IndexTTS2%20Voice%20Clone-10B981?style=flat-square)](#voice-cloning--ai-auto-narration)
[![License: Non-Commercial](https://img.shields.io/badge/License-Non--Commercial-EF4444?style=flat-square)](LICENSE)

**Let AI operate the browser, zoom smoothly, blur sensitive fields, clone voices for narration, and export 2K 60fps MP4 & palette GIFs in one click.**

</div>

---

## Why Wosix Studio 2.2.2?

Recording polished web product demos usually suffers from three major pain points:
1. **Plain screen recordings feel flat**: No dynamic focus zoom, no cursor trail, no captions—just raw footage.
2. **Commercial tools are closed**: Screen Studio / FocuSee are paid, closed-source, and lack native AI Agent control protocols.
3. **AI browser actions are too fast for humans**: Instant clicks and form fills are hard to follow, with no post-production editing, privacy masking, or narration.

**Wosix Studio 2.2.2** is built for **Human + AI Agent collaboration**:
- Zero external runtime dependencies (**recommended on Ego Browser**, fully compatible with Chrome).
- Combines **CapCut/Screen-Studio-grade non-destructive multi-track editing** with full programmatic APIs (`window.__EGO_RECORDER__` & `window.__EGO_STUDIO__`).

---

## Live UI Preview

![Wosix Studio 2.2.2 Live UI](./assets/wosix-studio-real-ui.jpg)

---

## Core Features

![Wosix Studio 2.2.2 Core Features](./assets/wosix-promo-features.png)

| Module | Highlights |
| --- | --- |
| **01 · Cinematic 3D Camera, Spring Zoom & Cursor Trail** | Critically damped spring curves (`Slow / Smooth / Snappy`) + zero-dependency **WebGL2 3D pipeline** (`Pitch / Yaw / Roll` perspective, 12-tap Poisson Disk true-depth **DoF**, focus-follow, floating 3D card, and homography hit-testing), paired with HD vector cursor & click ripples. |
| **02 · Brand Packaging, Presets & Intro/Outro Cards `v2.2`** | **6 bundled 1600×900 offline wallpapers** + custom image upload (with blur/dim), **macOS frosted window chrome** (dark/light, traffic lights, glass URL bar), 4 depth shadow presets, **Intro cover & Outro CTA cards** (offline vector QR code & custom QR/logo), plus 4 built-in Brand Presets and 1-click custom preset saving. |
| **03 · Non-Destructive Multi-Track Studio (EDL)** | Clean raw capture + declarative `EditProject` JSON: clip split/trim/speed-ramp, clickable Intro/Outro timeline blocks, zoom/caption/privacy-blur tracks, aspect ratios (`16:9 / 9:16 / 1:1 / 4:3`), and full Undo/Redo. |
| **04 · Multi-Engine AI Voiceover & Voice Cloning `v2.2`** | Supports **OpenAI-compatible TTS, Edge TTS, Browser native speech, and IndexTTS2 voice cloning** (5–15s mic recording or audio upload), 1-click batch caption narration with waveform visualization, and offline AAC muxing. |
| **05 · AI-Native Dual-Environment Support** | **Recommended on Ego Browser** for zero-friction AI automation, fully compatible with standard Chrome MV3; exposes `window.__EGO_RECORDER__` & `window.__EGO_STUDIO__` plus a 1-click **Copy Agent Skill** button for Antigravity, Claude Code, Cursor, or Codex. |
| **06 · Hardware MP4 & Cherry-Pick GIF Export** | WebCodecs H.264 + AAC + `mp4-muxer` (`2K / 1080p / 720p` dynamic Level selection) and Web Worker 256-color dithered GIF encoder with range trim and keyframe cherry-picking—seamlessly rendering Intro + Main + Outro. |

---

## Quick Start

```bash
git clone https://github.com/jaychou8023/Wosix-Studio.git
cd Wosix-Studio
npm install
npm run build
```

1. Open `chrome://extensions/` in **Ego Browser (recommended)** or Chrome.
2. Enable **Developer mode** and click **Load unpacked**, selecting the `dist/` directory.
3. Click the **Wosix Studio** toolbar icon to start recording or arm **AI Ready** mode.

---

## Changelog

### v2.2.2 (2026-12-25)
- **Caption & Voiceover-Aware Idle Detection**: `detectIdleSpans` now protects active captions, mapped voiceover audio spans (including `holdEndMs`), and zoom segments within surviving clips (`3.0s` default threshold), eliminating false full-timeline red highlights on narrated demos.
- **End-to-End Visual Sharpness**: StageCanvas preview dynamically scales up to `1920px` on Retina displays (paused) / `1440px` during playback; WebGL2 3D enables `Mipmap + EXT_texture_filter_anisotropic` and a sharper DoF focus deadzone; recording and export enforce resolution-aware bitrate floors (`1080p >= 14 Mbps`, `2K >= 22 Mbps`).
- **False-Positive-Free Recording Health**: Added `armedWindowId` same-window isolation for `TAB_BACKGROUND_DURING_REC`, upgraded frame sampling to `32×18` with local block peak diff, and combined multi-page/interaction signals so slow-paced narrated demos pass cleanly.
- **Set as Cover Page**: Capture the current frame or upload a custom cover (`poster-frame` 300ms default or `intro-backdrop` mode, optional title overlay, instant media library thumbnail update, standalone PNG download, and `window.__EGO_STUDIO__.setCover()`).
- **3–5x Faster WebCodecs Export**: Safe `2.5x–4.0x` adaptive decode rate with single-seek resync, zero-redraw freeze-frame (`holdEndMs` / cover) reuse, 1-slot static 2D backdrop/shadow/chrome cache, `encoder.ondequeue` backpressure, plus `24 / 30 / 60 fps` selector and live ETA display.
- **Dynamic 3D Cinematic Camera & Inspector 3-Tab Overhaul**: Added deterministic `cinematic-choreographer` engine with smooth 2D↔3D `zoom-triggered` transitions (seamless framing bridge with zero size pop), 6-shot seeded random variety (anti-repeat + composition bias + shuffle button + per-zoom `shotId`), hybrid depth + radial cursor-tracking DoF shader (`auto-cursor`), and reorganized the right Inspector into `Canvas | 3D Camera | Motion & Cursor`.

### v2.2.1 (2026-12-25)
- **Zero Aspect Distortion & Default `16:9` Canvas**: Switched `offscreen` capture to strict aspect-preserving `contain` rendering so mid-recording window resizes never squash frames; updated default project canvas aspect ratio to `16:9` (`1920×1080`).
- **Frame-Accurate Export & Voiceover Auto-Pacing**: Replaced hidden `display: none` preview `<video>` with an offscreen visible element and isolated export decoding on a detached temporary `<video>` with deterministic seek recovery; added `VideoClip.holdEndMs` freeze-frame extension and `voiceover-sync` pacing so narration stays 100% synced with zero audio truncation.
- **Clean Natural Captions & Overlap Prevention**: `autoGenerateCaptions` now preserves manual narration captions, excludes `marker` events, and removes mechanical `"步骤 N："` prefixes; renderer draws at most one priority caption per slot (`top` / `bottom`).
- **Recording Health Diagnostics, Async TTS & Stability**: Added frame motion sampling & Studio health warning banner, same-tab cross-origin tracking, non-blocking `startVoiceoverJob / getVoiceoverJobStatus`, scrollable 5-track timeline, `Map`-based voice lookup fix, and `StudioErrorBoundary`.

### v2.2.0 (2026-12-25)
- **Brand Packaging & Presets**: Added 4 built-in Brand Presets (`SaaS Dark`, `Aurora Keynote`, `Executive Green`, `Clean Light`) plus 1-click custom preset saving/reuse across sessions.
- **6 Offline Wallpapers & Custom Backgrounds**: Bundled six 1600×900 WebP wallpapers in `public/wallpapers/` with custom image upload, Gaussian blur, and dim controls, backed by IndexedDB v4 (`brandAssets`) and a 60fps synchronous offscreen image cache.
- **macOS Window Chrome & Layered Shadows**: Added dark/light macOS window frame (traffic lights, glass address bar defaulting to the recorded domain, 1px highlight border) seamlessly integrated with WebGL2 3D floating cards and 3D homography alignment, plus 4 shadow depth presets.
- **Intro Cover & Outro CTA Cards**: Added non-destructive Intro title cards and Outro CTA cards with offline vector QR code generation (`qrcode-generator`) or custom QR/logo uploads, synced across preview playback, multi-track timeline offsets, and WebCodecs MP4 / MediaRecorder / GIF export.
- **Multi-Engine Voiceover & README Overhaul**: Documented multi-engine TTS support (OpenAI-compatible, Edge TTS, Browser native, IndexTTS2) and reorganized the core features matrix into 6 pillars.

### v2.1.0 (2026-12-13)
- **Cinematic 3D Camera & Depth of Field (WebGL2)**: Added zero-dependency WebGL2 3D renderer with `Pitch / Yaw / Roll` + FOV perspective projection, 12-tap Poisson Disk true-depth DoF blur, vignette, dynamic focus-follow, and full-bleed / floating 3D card (padding-linked margin) modes with 1:1 WYSIWYG preview & MP4/WebM/GIF export.
- **3D Homography Hit-Testing & AI Director**: Added Paul Heckbert quad homography projection/unprojection so interactive canvas annotations remain pixel-accurate in 3D mode, plus natural-language AI commands to toggle/switch 3D presets.
- **Double-Crop Fix**: Fixed `offscreen` recording canvas aspect ratio and removed redundant `computeContentRect` cropping in Studio renderer so full page edges are preserved.

### v2.0.1 (2026-12-10)
- **Security Hardening (P0)**: Command allowlist & same-origin `replyOrigin` in `content-bridge`; dual `armedOrigin` + tab ID verification in `background`; high-privilege page APIs (`getTimeline / exportVideo / exportGif`) disabled by default and gated behind explicit popup opt-in.
- **Privacy Protection (P0)**: Auto-detects `password / secret / token / apikey / cvv / one-time-code` and `[data-wosix-private]` elements, sanitizes labels, and auto-generates Gaussian blur masks (`blurPx: 18`); added auto-wipe raw footage after export and 1-click local storage purge.
- **Crash Recovery (P0)**: Persists Service Worker state to `chrome.storage.session` and streams MediaRecorder chunks to IndexedDB every 2s for 1-click crash recovery in Studio.
- **Performance, Multi-Tab & A/V Sync (P1)**: IndexedDB v3 decoupled `sessionBlobs` table (with v1/v2 auto-migration); `cursorTrack` throttling & ObjectURL cleanup; auto-salvage on armed tab close + `BG` badge; `OfflineAudioContext` + WebCodecs `AudioEncoder (AAC)` hardware MP4 muxing; dynamic H.264 Level selection (`2K / 1080p / 720p`); Studio refactored into 4 modular hooks.

### v2.0.0 (2026-12-10)
- Initial open-source release: spring-physics auto-zoom, vector cursor trail, AI-native recording protocol & 1-click Agent Skill, non-destructive multi-track EDL Studio, Cherry-Pick GIF export, and IndexTTS2 voice cloning.

## Community & Feedback

Welcome to open Issues, submit PRs, or scan the WeChat QR code for product discussions & feature requests (please note **Wosix**):

<div align="center">
  <img src="./assets/community-qr.png" width="200" alt="Wosix Studio Community QR" />
  <p>WeChat · Product Discussion & Feature Requests (Note: <b>Wosix</b>)</p>
</div>

## License (Non-Commercial)

This project is licensed under the **[Wosix Studio 2.0 Non-Commercial License](LICENSE)**:
- **Permitted**: Free personal, educational, research, and non-commercial use, modification, and redistribution with attribution.
- **Prohibited**: Any commercial use, paid distribution, SaaS hosting, or bundling into commercial products is strictly prohibited.

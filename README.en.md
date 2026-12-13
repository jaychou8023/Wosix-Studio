<div align="center">

![Wosix Studio 2.0 Hero Banner](./assets/wosix-promo-hero.png)

# Wosix Studio 2.0

[简体中文](./README.md) | **English** | [日本語](./README.ja.md) | [한국어](./README.ko.md)

**AI-Native Web Demo Recorder & Non-Destructive Multi-Track Video Studio (Recommended for Ego Browser, Compatible with Chrome)**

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

## Why Wosix Studio 2.0?

Recording polished web product demos usually suffers from three major pain points:
1. **Plain screen recordings feel flat**: No dynamic focus zoom, no cursor trail, no captions—just raw footage.
2. **Commercial tools are closed**: Screen Studio / FocuSee are paid, closed-source, and lack native AI Agent control protocols.
3. **AI browser actions are too fast for humans**: Instant clicks and form fills are hard to follow, with no post-production editing, privacy masking, or narration.

**Wosix Studio 2.0** is built for **Human + AI Agent collaboration**:
- Zero external runtime dependencies (**recommended on Ego Browser**, fully compatible with Chrome).
- Combines **CapCut/Screen-Studio-grade non-destructive multi-track editing** with full programmatic APIs (`window.__EGO_RECORDER__` & `window.__EGO_STUDIO__`).

---

## Live UI Preview

![Wosix Studio 2.0 Live UI](./assets/wosix-studio-real-ui.jpg)

---

## Core Features

![Wosix Studio 2.0 Core Features](./assets/wosix-promo-features.png)

| Module | Highlights |
| --- | --- |
| **01 · Cinematic Spring Zoom & Cursor Trail** | Critically damped spring curves (`Slow / Smooth / Snappy`), auto-focus on click/input/selection, HD vector cursor & fading trail, click ripples, and automatic black-bar stripping for pixel-accurate alignment. |
| **02 · AI-Native Protocol & 1-Click Agent Skill** | Exposes `window.__EGO_RECORDER__` in the page MAIN world with human-paced Bézier cursor glides and character-by-character typing. Built-in **Copy Agent Skill** button in the popup for instant installation into Antigravity, Claude Code, Cursor, or Codex. |
| **03 · Non-Destructive Multi-Track Studio (EDL)** | Records clean raw video + declarative `EditProject` JSON: split/trim/speed-ramp video clips, editable zoom blocks, AI captions, automatic privacy blur masks, canvas aspect ratios (`16:9 / 9:16 / 1:1 / 4:3`), and full Undo/Redo. |
| **04 · IndexTTS2 Voice Cloning & Auto Narration** | Built-in **IndexTTS2** client supporting 5–15s mic recording or audio upload voice cloning, 1-click batch WAV synthesis from captions, waveform audio track, and `OfflineAudioContext` + WebCodecs AAC hardware-accelerated MP4 export. |
| **05 · Cherry-Pick GIF & Hardware MP4 Export** | WebCodecs H.264 + `mp4-muxer` with dynamic Level selection (`2K / 1080p / 720p`) and Web Worker 256-color dithered GIF encoder supporting range trim and keyframe cherry-picking. |
| **06 · Cinematic 3D Camera & Depth of Field** | Zero-dependency **WebGL2** pipeline featuring 3D perspective tilt (`Pitch / Yaw / Roll`), true-depth 12-tap Poisson Disk **Depth of Field (DoF)** blur, vignette, dynamic focus-follow, full-bleed & floating 3D card (padding-linked) modes, 3D homography interactive hit-testing, and natural-language AI Director commands. |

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

### v2.1.0 (2026-12-13)
- **Cinematic 3D Camera & Depth of Field (WebGL2)**: Added zero-dependency WebGL2 3D renderer with `Pitch / Yaw / Roll` + FOV perspective projection, 12-tap Poisson Disk true-depth DoF blur, vignette, dynamic focus-follow, and full-bleed / floating 3D card (padding-linked margin) modes with 1:1 WYSIWYG preview & MP4/WebM/GIF export.
- **3D Homography Hit-Testing & AI Director**: Added Paul Heckbert quad homography projection/unprojection so interactive canvas annotations remain pixel-accurate in 3D mode, plus natural-language AI commands to toggle/switch 3D presets.
- **Double-Crop Fix**: Fixed `offscreen` recording canvas aspect ratio and removed redundant `computeContentRect` cropping in Studio renderer so full page edges are preserved.
- **Header Branding**: Updated version to `v2.1.0` and added GitHub (`jaychou8023`) + Star quick badges in both Studio and Popup headers.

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

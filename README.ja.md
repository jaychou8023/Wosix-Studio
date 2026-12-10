<div align="center">

![Wosix Studio 2.0 Hero Banner](./docs/assets/wosix-promo-hero.png)

# Wosix Studio 2.0

[简体中文](./README.md) | [English](./README.en.md) | **日本語** | [한국어](./README.ko.md)

**AI ネイティブ Web デモ録画 & 非破壊マルチトラック動画編集拡張機能（Ego ブラウザ推奨・Chrome 互換）**

[![Ego Browser](https://img.shields.io/badge/Recommended-Ego%20Browser-7C5CFF?style=flat-square)](https://github.com)
[![Manifest V3](https://img.shields.io/badge/Compatible-Chrome%20MV3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![WebCodecs](https://img.shields.io/badge/Export-WebCodecs%20MP4%20%2F%20GIF-7C5CFF?style=flat-square)](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API)
[![License: Non-Commercial](https://img.shields.io/badge/License-Non--Commercial-EF4444?style=flat-square)](LICENSE)

**AI がブラウザを自動操作し、スムーズなズーム・プライバシーぼかし・音声クローンによる自動ナレーションまで完結。2K 60fps MP4・高画質 GIF をワンクリック出力。**

</div>

---

## 実際の画面プレビュー

![Wosix Studio 2.0 実画面](./docs/assets/wosix-studio-real-ui.jpg)

---

## 主な機能

![Wosix Studio 2.0 主な機能](./docs/assets/wosix-promo-features.png)

| モジュール | 特徴 |
| --- | --- |
| **01 · シネマティック・スプリングズーム** | 物理スプリング補間（`Slow / Smooth / Snappy`）、クリック・入力・選択時の自動フォーカス、ベクターカーソル＆軌跡、黒帯自動除去によるピクセル精度のアライメント。 |
| **02 · AI ネイティブ制御 & ワンクリック Skill コピー** | `window.__EGO_RECORDER__` を公開し、人間らしいベジェ曲線マウス移動・1文字ずつの入力に対応。ポップアップからワンクリックで Agent Skill をコピー可能。 |
| **03 · 非破壊マルチトラック編集（EDL）** | クリーンな生映像＋宣言的 `EditProject` JSON を保存。カット・倍速、ズーム区間編集、AI 字幕、自動プライバシーぼかし、アスペクト比切替（`16:9 / 9:16 / 1:1 / 4:3`）に対応。 |
| **04 · IndexTTS2 音声クローン & 自動ナレーション** | 5〜15 秒のマイク録音または音声アップロードで声質クローン。字幕トラックから一括 WAV 合成し、`OfflineAudioContext` + WebCodecs AAC で音声付き MP4 を高速書き出し。 |
| **05 · フレーム厳選 GIF & ハードウェア MP4 出力** | WebCodecs H.264 + `mp4-muxer`（`2K / 1080p / 720p` 切替）と Web Worker 256 色ディザリング GIF エンコーダを内蔵。 |

---

## クイックスタート

```bash
git clone https://github.com/jaychou8023/Wosix-Studio.git
cd Wosix-Studio
npm install
npm run build
```

1. **Ego ブラウザ（推奨）** または Chrome で `chrome://extensions/` を開きます。
2. **デベロッパーモード** をオンにし、「パッケージ化されていない拡張機能を読み込む」から `dist/` を選択します。
3. ツールバーの **Wosix Studio** アイコンから録画開始、または「AI 待機」を有効化します。

---

## 更新履歴（Changelog）

### v2.0.1（2026-12-10）
- **セキュリティ強化（P0）**：`content-bridge` のコマンドホワイトリストと同一オリジン `replyOrigin` 検証、`background` の `armedOrigin`＋タブ ID 二重検証、高権限ページ API のデフォルト無効化。
- **プライバシー保護（P0）**：`password / secret / token / apikey / cvv / one-time-code` や `[data-wosix-private]` を自動検知してガウスぼかしを自動生成。書き出し後の元映像自動消去・ローカル一括削除を追加。
- **クラッシュ復旧（P0）**：録画状態を `chrome.storage.session` へ永続化し、2 秒ごとに IndexedDB へチャンク保存。異常終了後の自動復元に対応。
- **性能・マルチタブ・音ズレ防止（P1）**：IndexedDB v3 での Blob 分離保存、タブ閉鎖時の自動救出と `BG` バッジ表示、`OfflineAudioContext` + WebCodecs AAC によるハードウェア MP4 書き出し、H.264 動的 Level 対応（`2K / 1080p / 720p`）、Studio の 4 Hook 分割。

### v2.0.0（2026-12-10）
- 初回オープンソースリリース：スプリングズーム、ベクターカーソル軌跡、AI 制御プロトコル＆Skill コピー、非破壊マルチトラック編集、フレーム厳選 GIF、IndexTTS2 音声クローン。

## コミュニティ・フィードバック

Issue・PR の投稿、または WeChat QR コードより製品交流・機能要望をお寄せください（備考欄に **Wosix** とご記入ください）：

<div align="center">
  <img src="./docs/assets/community-qr.png" width="200" alt="Wosix Studio Community QR" />
  <p>WeChat · 製品交流・機能リクエスト（備考：<b>Wosix</b>）</p>
</div>

## ライセンス（商用利用禁止）

本プロジェクトは **[Wosix Studio 2.0 Non-Commercial License](LICENSE)** の下で公開されています。
- **許可**：個人学習・研究・非営利目的での利用、改変、再配布（著作権表示の保持必須）。
- **禁止**：いかなる商用利用、有償配布、商用 SaaS 提供、商用製品への組み込みも禁止します。

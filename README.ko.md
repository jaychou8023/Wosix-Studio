<div align="center">

![Wosix Studio 2.0 Hero Banner](./docs/assets/wosix-promo-hero.png)

# Wosix Studio 2.0

[简体中文](./README.md) | [English](./README.en.md) | [日本語](./README.ja.md) | **한국어**

**AI 네이티브 웹 데모 녹화 & 비파괴 멀티트랙 영상 편집 확장 프로그램 (Ego 브라우저 권장 · Chrome 호환)**

[![Ego Browser](https://img.shields.io/badge/Recommended-Ego%20Browser-7C5CFF?style=flat-square)](https://github.com)
[![Manifest V3](https://img.shields.io/badge/Compatible-Chrome%20MV3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![WebCodecs](https://img.shields.io/badge/Export-WebCodecs%20MP4%20%2F%20GIF-7C5CFF?style=flat-square)](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API)
[![License: Non-Commercial](https://img.shields.io/badge/License-Non--Commercial-EF4444?style=flat-square)](LICENSE)

**AI가 브라우저를 직접 조작하고, 부드러운 포커스 줌·민감 정보 블러·음성 클로닝 자동 내레이션까지 원클릭으로 2K 60fps MP4 및 고화질 GIF를 생성합니다.**

</div>

---

## 실제 화면 미리보기

![Wosix Studio 2.0 실제 화면](./docs/assets/wosix-studio-real-ui.jpg)

---

## 핵심 기능

![Wosix Studio 2.0 핵심 기능](./docs/assets/wosix-promo-features.png)

| 모듈 | 주요 특징 |
| --- | --- |
| **01 · 시네마틱 스프링 줌 & 커서 궤적** | 임계 감쇠 스프링 물리(`Slow / Smooth / Snappy`), 클릭·입력·선택 자동 포커스, 고해상도 벡터 커서 및 궤적, 레터박스 자동 제거로 픽셀 단위 정밀 정렬. |
| **02 · AI 네이티브 프로토콜 & 원클릭 Skill 복사** | `window.__EGO_RECORDER__` API 제공, 베지어 곡선 마우스 이동 및 한 글자씩 타이핑 지원. 팝업에서 원클릭으로 Agent Skill을 복사해 즉시 설치 가능. |
| **03 · 비파괴 멀티트랙 편집 (EDL)** | 원본 클린 영상 + 선언형 `EditProject` JSON 기반 컷 편집/배속, 줌 블록 편집, AI 자막, 자동 민감정보 블러, 화면 비율(`16:9 / 9:16 / 1:1 / 4:3`) 전환 지원. |
| **04 · IndexTTS2 음성 클로닝 & 자동 내레이션** | 5~15초 마이크 녹음 또는 오디오 업로드로 음색 복제, 자막 트랙 기반 일괄 WAV 합성, `OfflineAudioContext` + WebCodecs AAC 하드웨어 가속 유성 MP4 내보내기. |
| **05 · 프레임 선별 GIF & 초고속 MP4 내보내기** | WebCodecs H.264 + `mp4-muxer`(`2K / 1080p / 720p` 지원) 및 Web Worker 256색 디더링 GIF 인코더 내장. |

---

## 빠른 시작

```bash
git clone https://github.com/jaychou8023/Wosix-Studio.git
cd Wosix-Studio
npm install
npm run build
```

1. **Ego 브라우저(권장)** 또는 Chrome에서 `chrome://extensions/`를 엽니다.
2. **개발자 모드**를 켜고 **압축해제된 확장 프로그램을 로드합니다**를 클릭해 `dist/` 폴더를 선택합니다.
3. 툴바의 **Wosix Studio** 아이콘을 눌러 바로 녹화하거나 **AI 대기** 모드를 켭니다.

---

## 버전 업데이트 기록

### v2.0.1 (2026-12-10)
- **보안 강화 (P0)**: `content-bridge` 명령 화이트리스트 및 동일 출처 `replyOrigin` 검증, `background`의 `armedOrigin` + 탭 ID 이중 검증, 고권한 페이지 API 기본 비활성화.
- **개인정보 보호 (P0)**: `password / secret / token / apikey / cvv / one-time-code` 및 `[data-wosix-private]` 영역 자동 감지 및 가우시안 블러 생성, 내보내기 후 원본 자동 삭제 및 로컬 일괄 정리 지원.
- **비정상 종료 복구 (P0)**: `chrome.storage.session` 상태 영속화 및 2초 단위 IndexedDB 청크 스트리밍 저장으로 브라우저 강제 종료 후 원클릭 복구 지원.
- **성능·멀티탭·오디오 동기화 (P1)**: IndexedDB v3 `sessionBlobs` 분리 저장, 녹화 탭 닫힘 시 자동 구조 및 `BG` 배지 표시, `OfflineAudioContext` + WebCodecs AAC 하드웨어 MP4 내보내기, H.264 동적 Level(`2K / 1080p / 720p`) 지원, Studio 4개 Hook 모듈화.

### v2.0.0 (2026-12-10)
- 최초 오픈소스 릴리즈: 스프링 포커스 줌, 벡터 커서 궤적, AI 네이티브 프로토콜 및 Agent Skill, 비파괴 멀티트랙 EDL 스튜디오, 프레임 선별 GIF, IndexTTS2 음성 클로닝.

## 커뮤니티 및 피드백

Issue·PR 제출 또는 아래 WeChat QR 코드로 제품 교류 및 기능 제안에 참여해 주세요 (메모에 **Wosix** 입력):

<div align="center">
  <img src="./docs/assets/community-qr.png" width="200" alt="Wosix Studio Community QR" />
  <p>WeChat · 제품 교류 및 기능 요청 (메모: <b>Wosix</b>)</p>
</div>

## 라이선스 (상업적 이용 금지)

본 프로젝트는 **[Wosix Studio 2.0 Non-Commercial License](LICENSE)**를 따릅니다.
- **허용**: 개인 학습, 연구, 비영리 목적의 무료 사용, 수정 및 배포 (저작권 표시 유지 필수).
- **금지**: 상업적 이용, 유료 배포, 상용 SaaS 호스팅 및 상용 제품 통합을 엄격히 금지합니다.

# MyAI — AI 질문 비교

## 개요
하나의 질문을 여러 AI(ChatGPT, Gemini, Grok, Copilot)에 보내 답변을 나란히 비교하는 화면.

## 파일 구성
| 파일 | 역할 |
|---|---|
| `index.html`, `app.js`, `styles.css` | 화면 |
| `config.json` | `gasUrl` (GAS 웹 앱 주소) |
| `gas-server.gs` | GAS 서버: `doPost`로 질문 받아 각 AI API 호출 |
| `GAS_KEY_GUIDE.txt` | AI API 키 저장 방법 |

## 설치/설정
1. Apps Script에 `gas-server.gs` 붙여넣기 → 웹 앱 배포 → URL을 `config.json`의 `gasUrl`에 입력
2. API 키는 GAS 스크립트 속성 `AI_KEYS`(JSON: chatgpt, gemini, grok, copilot)에만 저장 — 브라우저·GitHub에 노출 금지

## 주요 개발 내역
- 2026-08-15: 1단계 버전(v1.0)

# PriceTracking — 식재료 최저가 트래커

## 개요
자주 사는 식재료를 등록해 두고 네이버 쇼핑 낮은가격순 최저가를 매일 자동 수집. DB 없이 JSON 파일로 관리.
상세 설치 방법은 `PriceTracking/README.md` 참고.

## 파일 구성
| 파일 | 역할 |
|---|---|
| `index.html` | 식재료 등록/삭제/검색, 네이버 최저가 바로가기, 수집 결과 표시 |
| `items.json` | 식재료 목록 (화면에서 내보내기 → 이 폴더에 덮어쓰기) |
| `prices.json` | 수집 결과 (PowerShell이 기록) — git 제외 |
| `FetchPrices.ps1` | 가격 수집 스크립트 (작업 스케줄러가 매일 실행) |
| `config.example.json` → `config.json` | 수집 설정 (`MODE`, 네이버 Client ID/Secret) — `config.json`은 git 제외 |

## 구조
```
화면(index.html) --내보내기--> items.json --읽기--> FetchPrices.ps1 --조회--> 네이버 쇼핑
화면 <--읽기-- prices.json <--기록-- FetchPrices.ps1   (작업 스케줄러 매일 실행)
```
- 브라우저는 CORS 때문에 네이버 가격을 직접 못 읽음 → 수집은 PowerShell 담당

## 설치/설정
1. `config.example.json` 복사 → `config.json`, `MODE: "naver_openapi"` + 네이버 검색 API 키 입력 (키 없으면 `MODE: "html"`)
2. 수동 테스트: `.\FetchPrices.ps1 -Action Test`
3. Windows 작업 스케줄러에 매일 실행 등록

## 주요 개발 내역
- 2026-10-28: 최초 추가 (PowerShell 수집 버전)

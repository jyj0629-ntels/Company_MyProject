# AirTicket_P — 항공권 통합 조회

## 개요
출발지/도착지(전 세계 IATA 공항 검색)와 날짜를 입력하면 여러 항공권 사이트의 검색 결과로 바로 이동하는 통합 조회 도구.

## 파일 구성
| 파일 | 역할 |
|---|---|
| `index.html` | 조회 화면 (현재 버전) |
| `airports-data.js` | 전 세계 공항 목록 (IATA 코드 포함) |
| `update-airports.mjs` | 공항 목록 갱신 스크립트 (에어포털 데이터 다운로드 → `airports-data.js` 생성) |
| `index1.1~1.3.html` | 이전 버전 보관 |

## 연동 사이트
네이버 항공권, 스카이스캐너, 카약, 구글 항공편, Booking.com 항공권

## 공항 목록 갱신
```powershell
node update-airports.mjs
```

## 주요 개발 내역
- 2026-06-04: 카약 사이트 추가 (여러 차례 수정)
- 2026-10-13: 전 세계 IATA 공항 검색(CJJ, DMK 포함), 폰트·색상 조정, v1.3

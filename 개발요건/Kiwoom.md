# Kiwoom — 키움증권 자동 매수

## 개요
항상 켜져 있는 회사 노트북(고정 IP)에서 PowerShell로 키움 REST API를 호출해 지정 종목을 자동 매수.
상세 설치 방법은 `Kiwoom/README.md` 참고 (화면 `index.html`이 README를 읽어 표시).

## 파일 구성
| 파일 | 역할 |
|---|---|
| `AutoBuy.ps1` | 자동 매수 스크립트 (`-Action Test`로 즉시 1회 실행) |
| `JYJ_KiwoomAutoBuy.xml` | Windows 작업 스케줄러 등록용 작업 정의 |
| `config.example.json` → `config.json` | 앱 키·시크릿·계좌번호·`BUY_TARGETS`·`DRY_RUN` — `config.json`은 git 제외 |
| `state.json`, `autobuy.log` | 실행 상태·로그 — git 제외 |
| `README.md` | 설치/운영 가이드 |
| `index.html` | 안내 화면 |

## 설치/설정
1. `config.example.json` 복사 → `config.json`, `KIWOOM_APP_KEY`, `KIWOOM_APP_SECRET`, `KIWOOM_ACCOUNT_NO` 입력
2. `DRY_RUN: true`로 먼저 테스트: `.\AutoBuy.ps1 -Action Test`
3. 키움 관리 화면에 이 PC 공인 IP 등록 (지정단말기 정책)
4. 작업 스케줄러에 `JYJ_KiwoomAutoBuy.xml` 등록 (작업명 KiwoomBuy 확인)

## 종목 설정 규칙 (`BUY_TARGETS`)
- `enabled: true`인 항목만 주문, `orderType`은 `MARKET`(price null) 또는 `LIMIT`(price 숫자)

## 주요 개발 내역
- 2026-08-06: 자동 매수 V1.0, 예약매매 V1.1, GAS 방식 시도
- 2026-08-13: GAS는 고정 IP가 없어 키움 지정단말기 정책과 충돌 → PowerShell + 작업 스케줄러로 변경, 이메일 알림
- 2026-10-28: 폴더명 kiwoom → Kiwoom

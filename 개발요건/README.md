# 개발요건 — 개발 이력·요건 관리

Mr.Music 프로젝트 허브(`Company_MyProject`)의 개발 요건, 기능별 개발 내용, 작업 이력을 기록하는 폴더입니다.
새 작업 세션은 이 파일과 [개발이력.md](개발이력.md)를 먼저 읽고 시작합니다. (루트 `CLAUDE.md`에서 자동으로 불러옴)

## 필수 규칙

### 필수1) 허브 본문 카드 순서 = 상단 메뉴 순서
- 루트 `index.html`의 본문 기능 카드 순서와 모든 페이지의 상단 메뉴 순서는 **항상 같아야 합니다.**
- 둘 중 하나의 순서를 바꾸라는 요청이 와도 **둘 다 함께** 적용합니다.
- 구현: 상단 메뉴와 허브 카드 모두 [common/menu.js](../common/menu.js)의 `MENU` 목록 하나로 만들어집니다.
  → 순서 변경·추가·삭제는 `MENU`만 수정하면 둘 다 같이 바뀝니다. 페이지에 메뉴/카드를 직접 하드코딩하지 않습니다.
- 새 기능 폴더를 만들 때: `MENU`에 항목 추가 + 새 페이지 상단 메뉴 자리에 아래 두 줄 삽입.
  ```html
  <span class="links" data-common-menu></span>
  <script src="../common/menu.js"></script>
  ```

### 필수2) 기능별 개발 내용 문서화
- 기능(폴더)마다 `개발요건/<폴더명>.md`를 두고, 주요 개발 내역·설치/설정 방법·외부 연동·남은 과제를 정리합니다.
- 작업을 마칠 때마다:
  1. 해당 기능 문서의 "주요 개발 내역"과 "남은 과제"를 갱신
  2. [개발이력.md](개발이력.md) 맨 위에 날짜별로 한 줄 이상 추가 (요청 내용 · 변경 내용 · 커밋)
- 비밀값(API 키, 계정번호 등)은 문서에 적지 않고 **어느 파일에 있는지만** 적습니다.

## 기능 목록 (상단 메뉴 순서)

| 메뉴 | 폴더 | 기능 | 문서 |
|---|---|---|---|
| ETF | `ETF_Stock_P` | ETF/주식 보유 현황·수익률 대시보드 | [ETF_Stock_P.md](ETF_Stock_P.md) |
| SnowPark | `SnowPark_P` | 스키장 날씨·웹캠 | [SnowPark_P.md](SnowPark_P.md) |
| LPG | `LPG_Price` | 경로(출발→충전소→도착) 기준 LPG 최저 총비용 충전소 (v1 구별 최저가는 `index_v1.html`) | [LPG_Price.md](LPG_Price.md) |
| 항공권 | `AirTicket_P` | 항공권 사이트 통합 조회 | [AirTicket_P.md](AirTicket_P.md) |
| 자유수영 | `Swiming` | 지역별 자유수영 주간 타임라인 | [Swiming.md](Swiming.md) |
| 반복일정 | `RepeatScheduleDelete` | 요일별 시간 반복 일정(루틴) 등록·수정 + 휴가·출장 기간의 반복 일정 회차만 삭제 (GAS 웹 앱, 화면 상단에 허브 공통 메뉴 표시) | [RepeatScheduleDelete.md](RepeatScheduleDelete.md) |
| 키움 | `Kiwoom` | 키움증권 자동 매수 | [Kiwoom.md](Kiwoom.md) |
| 최저가 | `PriceTracking` | 식재료 네이버 최저가 자동 수집 | [PriceTracking.md](PriceTracking.md) |
| 네이버적립 | `NaverAdv` | 네이버페이 미션 목록에서 "클릭" 배지 광고만 자동 클릭, "1회만 적립" 창 자동 닫기 (크롬 확장 프로그램 `NaverAdv/extension`) | [NaverAdv.md](NaverAdv.md) |
| MyAI | `MyAI` | 여러 AI 답변 비교 | [MyAI.md](MyAI.md) |
| (메뉴 없음) | `TaskCalenderAutoMove` | Google Tasks → Calendar 일정 자동 이동 (GAS) | [TaskCalenderAutoMove.md](TaskCalenderAutoMove.md) |
| (공통) | 루트, `common` | 허브 페이지·공통 메뉴·테마 | [공통_허브.md](공통_허브.md) |

> 메뉴 순서를 바꾸면 이 표의 순서도 함께 맞춥니다.

## 공통 환경
- 정적 HTML/JS 사이트 (빌드 없음). 각 기능은 `<폴더>/index.html` 하나가 진입점.
- 서버가 필요한 기능은 Google Apps Script(GAS) 웹 앱을 프록시로 사용하거나, 로컬 PowerShell + Windows 작업 스케줄러로 실행.
- Git 원격: GitHub `main` 브랜치에 바로 push.

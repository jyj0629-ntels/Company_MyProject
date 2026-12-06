# ETF_Stock_P — ETF 주가 현황

## 개요
DC/IRP 등 계좌별 보유 ETF·주식의 현재가, 평가액, 이익/손실, 수익률을 한눈에 보는 대시보드. 종목별 그래프 제공.

## 파일 구성
| 파일 | 역할 |
|---|---|
| `index.html` | 대시보드 화면 (현재 버전) |
| `MyDCIRP_DATA.js` | 보유 데이터 `window.MyDCIRP_DATA` — 계좌(DC/IRP 등)별 종목명·코드·매입일·매입가·수량·유형 |
| `MyDCIRP_DATA.js_YYYYMMDD` | 날짜별 보유 데이터 백업 |
| `index1.7~1.8.html` | 이전 버전 보관 |
| `gas-proxy.gs` | 현재가 중계 GAS 원본 (네이버 `m.stock.naver.com/api/stock/<코드>/basic`, 키 불필요). Apps Script 편집기에 붙여 배포 |

## 외부 연동
- 현재가 조회: GAS 웹 앱(`index.html`의 `GAS_WEB_APP_URL`, 소스 `gas-proxy.gs`) 경유, 네이버 금융 데이터 사용. 응답 `{ok, now, compare, rate}`
- 주의: 한국투자증권 API(`:9443`)는 GAS `UrlFetchApp`에서 호출 불가 ("사용할 수 없는 주소")
- 조회 설정: `PRICE_REQUEST_DELAY_MS`, `PRICE_REQUEST_CONCURRENCY`, `PRICE_REQUEST_MAX_RETRY`

## 운영 방법
- 매수/매도 후 `MyDCIRP_DATA.js`의 매입가·수량 수정 (수정 전 날짜 백업 파일 생성 권장)

## 주요 개발 내역
- 2026-05~09: 보유 데이터 수시 갱신, 합계/총합계, 이익·손실금 컬럼, 컬럼 위치 조정
- 2026-08-03: 키움증권 적립식 종목 추가
- 2026-10-13: 전체보기 그룹별 헤더 반복, 총 평가액 컬럼
- 2026-10-21: 구버전 index(1.1~1.4) 삭제
- 2026-12-03: 표 가로 스크롤 시 구분·타입·종목명 3열 틀고정(`position: sticky`, left 위치는 JS `applyStickyOffsets`로 계산), 휴대폰(768px 이하)에서 종목명 140px 말줄임. 합계 행은 고정 제외
- 2026-12-04: 틀고정을 PC(폭 769px 이상)에서만 적용(`@media (min-width: 769px)`). 휴대폰은 고정 열이 화면을 다 차지해 다른 열이 안 보여 이전처럼 일반 표로 복원(종목명 말줄임도 제거)
- 2026-12-04: 기존 GAS 배포가 Google 로그인으로 리디렉트되어 시세 조회 전체 실패 → GAS 새 배포, `GAS_WEB_APP_URL` 교체. 단, 새 배포의 GAS는 한국투자증권 API(포트 9443) 호출에서 "사용할 수 없는 주소" 오류 → 네이버 금융 조회 GAS(`gas-proxy.gs`)로 교체해 새 배포, URL 재교체 후 조회 정상
- 2026-12-04: 휴대폰 Chrome에서만 현재가 전부 "조회 실패" → 조회 방식을 JSONP(`<script>`)에서 `fetch`(`credentials: "omit"`, 타임아웃 10초)로 변경. JSONP는 Google 로그인 쿠키가 같이 전송되어 계정 상태에 따라 GAS가 오류 페이지를 줄 수 있음. GAS 응답은 `Access-Control-Allow-Origin: *`
- 2026-12-06: 이전 버전 `index1.5.html`·`index1.6.html` 삭제 (1.7·1.8만 보관)

## 남은 과제
- CSV 내보내기 (2026-06 보류)

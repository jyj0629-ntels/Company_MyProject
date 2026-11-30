# LPG_Price — LPG 최저가 찾기

## 개요
오피넷 Open API로 시도별·구(시군)별 LPG(자동차용부탄, `K015`) 최저가 충전소와 즐겨찾기 충전소 가격을 보여 줍니다.

## 파일 구성
| 파일 | 역할 |
|---|---|
| `index.html` | 화면: 즐겨찾기 지도, 구별 최저가 표(시도 탭), 즐겨찾기 표, 충전소 이름 검색 |
| `config.js` | `OPINET_KEY`(오피넷 인증키), `GAS_URL`(GAS 웹 앱 주소) |
| `gas-proxy.gs` | Google Apps Script 프록시 (오피넷 호출·캐시·저장) |

## 구조
```
[브라우저 index.html] --(요청 1회, 즐겨찾기 ID 묶음)--> [GAS 프록시] --(오피넷 API, 한도 차감)--> [오피넷]
```
- GAS 액션: `lowest`(시도 최저가), `favs`(즐겨찾기 가격), `search`(이름 검색), `ping`
- 오피넷에는 여러 충전소 ID를 한 번에 조회하는 API가 없음 →
  좌표를 아는 즐겨찾기는 반경 5km 그룹당 `aroundAll.do` 1회, 좌표를 모르는 충전소만 `detailById.do` 1회씩(최초 1회 후 좌표 저장)
- 저장:
  - GAS `CacheService` 6시간(재사용) + `PropertiesService` 영구 저장(`fav_<id>`, `lowest_<시도>`, `meta_<id>` 좌표)
  - 브라우저 `localStorage`: `lpg_favorites`, `lpg_sido`, `lpg_last_favs`, `lpg_last_lowest_<시도>`
- 한도 초과/조회 실패 시: GAS 저장값 → 브라우저 저장값 순으로 표시, 팝업 안내(페이지당 1회), "(저장값)" 표시
- 지도: Leaflet + 구글 지도 타일(키 불필요). 즐겨찾기가 없으면 선택한 시도 중심 표시.

## 설치/설정
1. script.new에서 Apps Script 프로젝트 생성 → `gas-proxy.gs` 내용 붙여넣기
2. 배포 → 웹 앱, 액세스 "모든 사용자" → `/exec` URL을 `config.js`의 `GAS_URL`에 입력
3. **코드 수정 후에는 반드시** 배포 관리 → 편집 → **새 버전**으로 재배포 (URL 유지)
4. 오피넷 인증키는 `config.js`의 `OPINET_KEY`

## API 사용량 (1일 한도 300건)
- 새로고침 1회: 보통 0건(6시간 재사용), 6시간 경과 후 2~3건
- 하루 예상 8~12건 + 검색·시도 탭 전환 시 추가

## 주요 개발 내역
- 2026-11-30: 최초 개발(구별 최저가, 즐겨찾기, 이름 검색, Leaflet 지도)
- 2026-11-30: API 최소화(시도 1회 호출), GAS 캐시·영구 저장
- 2026-11-30: 지도 항상 표시(구글 타일), 좌표 필드 `GIS_X_COOR/GIS_Y_COOR` 수정, 한도 초과 팝업, 반경 일괄 조회, 마지막 가격 표시 (`7c246ec`)

## 남은 과제 / 다음 시험
- [ ] 새 `gas-proxy.gs`를 Apps Script에 새 버전으로 배포했는지 확인 (미배포 시 팝업·저장값 표시 미동작)
- [ ] 한도 초과 때 오피넷 실제 응답 형태 확인 → `parseOil` 판정 보정
- [ ] (제안) `config.js`에 `MOCK: true` 테스트 모드 — 개발 중 API 0건
- [ ] (제안) 한도 초과 감지 시 자정까지 오피넷 호출 차단
- [ ] (제안) `action=stored` 저장값 확인 기능
- [ ] `lowTop10.do`의 `cnt` 최대 20 추정 → 구별 표에서 일부 구 누락 가능
- [ ] KATEC→WGS84 변환에 Bessel 데이텀 보정 없음 → 마커 수백 m 오차

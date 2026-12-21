# TaskMoveCalendar — Google Tasks → Calendar 일정 자동 이동

## 개요
Google Tasks `HaveToDo` 목록에서 날짜와 시간 태그(`@ST`/`@ET`)가 확정된 Task를 Google Calendar 일정으로 옮기고 Task를 삭제하는 GAS 자동화.
상세 규칙·설계·기능 목록·향후 과제는 **[TaskMoveCalendar/설계개발Guide.md](../TaskMoveCalendar/설계개발Guide.md)** 가 기준 문서입니다.

## 파일 구성
| 파일 | 역할 |
|---|---|
| `src/Code.gs` | GAS 전체 코드 (상단 주석: 설치·사용·설정 Guide, CONFIG) |
| `src/appsscript.json` | 매니페스트 (Asia/Seoul, Tasks·Calendar 고급 서비스) |
| `설계개발Guide.md` | 확정 규칙, 누락·중복 방지 설계, 기능 목록, 시험 체크리스트, 향후 과제 |

## 외부 연동
- Google Tasks API, Google Calendar API (GAS 고급 서비스, 사용자 계정 권한)
- 처리 기록 Google Sheet (선택, `Code.gs` CONFIG `LOG_SHEET_ID`)
- 허브 메뉴 미등록 (웹 페이지 없음)

## 주요 개발 내역
- 2026-12-03: 설계 확정 및 1차 개발 (브랜치 `TaskCalendarAutoMove`, 시험 후 main 병합 예정)
- 2026-12-04: 하루 90분 실행시간 한도 감시 추가 — 시트에 DAILY(전날 사용량)·WARN(60분 초과 경고)·STOPPED(실행 공백 감지) 기록 + Gmail 알림
- 2026-12-04: 사용자 시험으로 정상 동작 확인 → main 병합 완료
- 2026-12-21: 저장소 폴더 이름 `TaskCalenderAutoMove` → `TaskMoveCalendar` (개발요건 문서도 `TaskMoveCalendar.md`). 코드 변경 없음 — GAS 프로젝트 이름·`SOURCE_NAME`(일정에 저장되는 표시값)·경고 메일 제목은 기존 이름 그대로

## 남은 과제
- 허브 메뉴 등록/웹 페이지 — 사용자가 써 보고 필요 시 요청 예정
- 값 정상 시 즉시 처리(`IMMEDIATE_IF_VALID`) — 현재는 `STABLE_MINUTES 1`로 운영 중, 필요 시 요청 예정
- 반복 일정, 종일 일정, 빈 시간 추천 등 (Guide 8장)

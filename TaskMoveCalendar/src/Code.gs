/**
 * ============================================================================
 *  TaskCalenderAutoMove — Google Tasks → Google Calendar 일정 자동 이동
 * ============================================================================
 *
 *  [무엇을 하나]
 *    Google Tasks의 "HaveToDo" 목록에서 날짜·시간이 확정된 Task를 찾아
 *    Google Calendar 일정(Event)으로 만들고, 생성이 확인되면 Task를 삭제합니다.
 *    상세 설계·규칙은 같은 폴더의 "설계개발Guide.md"를 참고하세요.
 *
 *  ------------------------------------------------------------------------
 *  [설치 방법]  (처음 한 번)
 *  ------------------------------------------------------------------------
 *   1. https://script.google.com → 새 프로젝트 → 이름: TaskCalenderAutoMove
 *   2. 왼쪽 ⚙ 프로젝트 설정 → "appsscript.json 매니페스트 파일을 편집기에 표시" 체크
 *   3. 편집기의 appsscript.json 내용을 이 폴더의 appsscript.json 으로 교체
 *      (Tasks API·Calendar API 고급 서비스가 자동으로 켜집니다.
 *       안 켜지면 왼쪽 "서비스 +" 에서 Google Tasks API, Google Calendar API 추가)
 *   4. Code.gs 내용을 이 파일 전체로 교체 → 저장
 *   5. 아래 CONFIG 값을 확인·수정 → 저장
 *   6. 함수 선택 드롭다운에서 checkSetup 실행 → 권한 승인
 *        → 실행 로그에서 Task 목록·캘린더 번호 매핑이 맞는지 확인
 *   7. dryRun 실행 → 실제 변경 없이 "무엇을 처리할지"만 로그로 확인
 *   8. setupTrigger 실행 → 주기 실행 시작
 *
 *  ------------------------------------------------------------------------
 *  [사용 방법]  (휴대폰 Google Tasks 앱에서)
 *  ------------------------------------------------------------------------
 *   - "HaveToDo" 목록에 Task 작성 → 날짜 지정 → 세부정보(내용)에 태그 입력
 *       @CT : 2          ← 캘린더 번호 (점 앞 숫자만 봄. "2.자산관리", "2.저산관리" 모두 OK)
 *       @ST : 15:30      ← 시작시간 (필수)
 *       @ET : 18:30      ← 종료시간 (필수)
 *       @SD : 12/03      ← 시작일 (생략 시 Task 날짜)
 *       @ED : 12/03      ← 종료일 (생략 시 @SD와 같은 날)
 *   - 태그는 줄 맨 앞에 쓰고, 한 줄에 하나씩. 콜론(:)은 생략·전각(：) 모두 가능.
 *   - 마지막 수정 후 CONFIG.STABLE_MINUTES(기본 5분)가 지나면 다음 감시 때 처리됩니다.
 *   - 실패하면 Task 제목 앞에 (X)가 붙고 날짜가 지워지며, 내용 맨 위에 "⚠ 오류: …" 가
 *     적힙니다. 원인을 고친 뒤 날짜를 다시 지정하면 재처리됩니다. ((X)·⚠ 줄은 지우지 않아도
 *     캘린더에는 빼고 등록됩니다.)
 *
 *  ------------------------------------------------------------------------
 *  [설정 변경 방법]
 *  ------------------------------------------------------------------------
 *   - 감시 시작/종료 시간, 대기 시간, 시트 ID 등: CONFIG 수정 → 저장 (다음 실행부터 반영)
 *   - 감시 주기(INTERVAL_MINUTES): CONFIG 수정 → 저장 → setupTrigger 다시 실행 (필수)
 *   - 주기 실행 중지: removeTrigger 실행
 *   - 실행 시간 확인: 왼쪽 "실행" 메뉴 → 회차별 소요 시간
 *     (개인 계정은 트리거 실행시간 합계가 하루 90분으로 제한됩니다)
 *
 *  ------------------------------------------------------------------------
 *  [하루 90분 한도 감시]  (처리기록 시트 + Gmail 알림)
 *  ------------------------------------------------------------------------
 *   한도를 넘으면 Google이 스크립트를 아예 실행하지 않아 "넘은 순간"은 기록할 수 없습니다.
 *   대신 아래 3가지로 알려 줍니다.
 *   - DAILY   : 날짜가 바뀐 뒤 첫 실행 때 전날 사용량 요약 1줄
 *               (실행 횟수, 측정/추정 사용 분, 회당 평균 초, 처리 건수, 중단 감지 횟수)
 *   - WARN    : 오늘 추정 사용량이 USAGE_WARN_MINUTES(기본 60분)를 넘으면 1회 기록 + 메일
 *   - STOPPED : 트리거 실행이 (주기 × STOP_DETECT_FACTOR)분 넘게 없었으면, 실행이 재개될 때 기록 + 메일
 *               (한도 초과로 멈췄다가 다음 날 풀린 경우 등)
 *   → DAILY 의 "추정 차감" 값을 보고 AUDIT_START/END 를 줄이거나 INTERVAL_MINUTES 를 늘리세요.
 *   - ALERT_EMAIL: true 이면 처음 실행 시 "메일 보내기" 권한 승인 창이 한 번 더 뜹니다.
 *   - 추가로 ⏰트리거 메뉴 → auditTasks 트리거 편집 → "실패 알림 설정: 즉시 알림" 을 권장합니다.
 *     (한도 초과로 트리거가 실패하면 Google이 바로 메일을 보내 줌. 코드로는 설정 불가)
 *
 *  [실행용 함수 목록]
 *   checkSetup     설정 점검 (Task 목록, 캘린더 번호 매핑, 트리거 상태)
 *   dryRun         변경 없이 처리 예정 내역만 로그 출력 (시간대·대기시간 무시)
 *   runNow         감시 시간대와 무관하게 지금 한 번 실제 처리
 *   setupTrigger   주기 트리거 설치(기존 것 삭제 후 재설치)
 *   removeTrigger  주기 트리거 삭제
 *   showUsage      오늘 실행시간 사용량 출력
 *   showLedger     처리 장부(진행 상태·원본 백업) 출력
 *   auditTasks     트리거가 호출하는 본 함수 (시간대 적용. 사용량에 누적되므로 시험은 runNow 권장)
 * ============================================================================
 */

var CONFIG = {
  // 감시 시간대 (HH:MM). 시작 > 종료 이면 자정을 넘는 범위로 봅니다. 예) 22:00 ~ 02:00
  // 종료에 "24:00" 사용 가능. 시작 = 종료 이면 하루 종일 감시.
  AUDIT_START: '10:00',
  AUDIT_END: '06:00',

  // 감시 주기(분). 1, 5, 10, 15, 30 중 하나만 가능. 변경 후 setupTrigger 재실행 필수.
  INTERVAL_MINUTES: 5,

  // 감시할 Google Tasks 목록 이름
  TASK_LIST_NAME: 'HaveToDo',

  // @CT가 없거나 매핑에 실패했을 때 넣을 캘린더 이름 (못 찾으면 계정 기본 캘린더)
  DEFAULT_CALENDAR_NAME: '일반사항',

  // 마지막 수정 후 이 시간(분)이 지난 Task만 처리 (입력 중인 Task 보호)
  STABLE_MINUTES: 1,

  // 처리 기록용 Google Sheet ID (주소의 /d/ 와 /edit 사이 문자열). 비우면 시트 기록 안 함.
  LOG_SHEET_ID: '1fYRemmiQk8dGbzK-MBWUelurNWvNkhU2DfKIo8Jln2I',
  LOG_SHEET_NAME: '처리기록',

  // 한 번 실행에서 처리할 최대 Task 수 / 최대 사용 시간(ms). 남은 것은 다음 회차에 처리.
  MAX_TASKS_PER_RUN: 20,
  RUN_TIME_BUDGET_MS: 4 * 60 * 1000,

  // 처리 장부(원본 백업) 보관 일수
  BACKUP_KEEP_DAYS: 30,

  // ---- 실행시간 사용량 감시 (개인 계정 트리거 실행시간 한도: 하루 90분) ----
  // 오늘 추정 사용량이 이 값(분)을 넘으면 시트에 WARN 기록 (하루 1회)
  USAGE_WARN_MINUTES: 60,
  // 회당 스크립트 시작 준비시간 추정치(초). 코드가 잴 수 없는 부분이라 추정치로 더함.
  STARTUP_OVERHEAD_SEC: 0.5,
  // 마지막 트리거 실행 후 (주기 × 이 값)분 넘게 실행이 없으면 재개 시 STOPPED 기록
  STOP_DETECT_FACTOR: 3,
  // WARN·STOPPED 발생 시 내 Gmail로 알림 메일 발송 (true/false)
  ALERT_EMAIL: true,

  // 시간대 (한국 고정)
  TIMEZONE: 'Asia/Seoul',
  TZ_OFFSET: '+09:00'
};

// ---------------------------------------------------------------------------
//  내부 상수
// ---------------------------------------------------------------------------
var ALLOWED_INTERVALS = [1, 5, 10, 15, 30];
var TRIGGER_FUNCTION = 'auditTasks';
var LEDGER_PREFIX = 'L_';                    // Script Properties 키 접두어 (처리 장부)
var PROP_TASK_ID = 'tcam_taskId';            // Event 숨은 속성: 원본 Task ID
var PROP_TASK_UPDATED = 'tcam_taskUpdated';  // Event 숨은 속성: 원본 Task 수정시각
var PROP_SOURCE = 'tcam_source';
var SOURCE_NAME = 'TaskCalenderAutoMove';
var BACKUP_NOTES_MAX = 1500;                 // 장부에 백업할 내용 최대 글자 수 (속성 1건 9KB 제한)
var FAIL_MARK = '(X)';
var TAG_LINE_RE = /^\s*@(CT|SD|ED|ST|ET)\b\s*[:：]?\s*(.*)$/i;
var WARN_LINE_RE = /^\s*⚠/;

// ===========================================================================
//  1. 진입점 (트리거·수동 실행)
// ===========================================================================

/**
 * 트리거가 호출하는 본 함수. 감시 시간대 밖이면 처리 없이 종료.
 * 시간대 안팎 모두 실행시간을 사용량에 누적 (트리거 실행은 모두 90분 한도에서 차감되므로).
 */
function auditTasks() {
  var t0 = Date.now();
  var inWindow = isWithinAuditWindow_(new Date(t0));
  var processed = 0;
  try {
    checkStopped_(t0);
    if (inWindow) {
      processed = runWithLock_(false) || 0;
    }
  } finally {
    recordUsage_(t0, inWindow, processed);
  }
}

/** 감시 시간대와 무관하게 지금 한 번 실제 처리 (시험용). */
function runNow() {
  runWithLock_(false);
}

/** 변경 없이 처리 예정 내역만 로그 출력 (시간대·대기시간 무시). */
function dryRun() {
  runWithLock_(true);
}

/** 주기 트리거 설치. 기존 auditTasks 트리거는 모두 삭제 후 재설치. */
function setupTrigger() {
  var n = Number(CONFIG.INTERVAL_MINUTES);
  if (ALLOWED_INTERVALS.indexOf(n) < 0) {
    throw new Error('CONFIG.INTERVAL_MINUTES 는 ' + ALLOWED_INTERVALS.join(', ') + ' 중 하나여야 합니다. 현재: ' + CONFIG.INTERVAL_MINUTES);
  }
  removeTrigger();
  ScriptApp.newTrigger(TRIGGER_FUNCTION).timeBased().everyMinutes(n).create();
  resetLastRun_();   // 재설치 전 공백 기간을 '중단'으로 오인하지 않도록
  console.log('트리거 설치 완료: ' + n + '분마다 ' + TRIGGER_FUNCTION + ' 실행 (감시 시간 ' + CONFIG.AUDIT_START + ' ~ ' + CONFIG.AUDIT_END + ')');
}

/** 주기 트리거 삭제. */
function removeTrigger() {
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === TRIGGER_FUNCTION) {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  });
  console.log('기존 트리거 ' + removed + '개 삭제');
}

/** 설정 점검: Task 목록, 캘린더 번호 매핑, 기본 캘린더, 트리거 상태. */
function checkSetup() {
  console.log('=== CONFIG ===');
  console.log(JSON.stringify(CONFIG, null, 2));
  console.log('현재 감시 시간대 안인가: ' + isWithinAuditWindow_(new Date()));

  console.log('=== Task 목록 ===');
  var lists = listAllTaskLists_();
  lists.forEach(function (l) {
    console.log((l.title === CONFIG.TASK_LIST_NAME ? '★ ' : '  ') + l.title);
  });
  if (!findTaskList_()) {
    console.warn('감시 대상 목록 "' + CONFIG.TASK_LIST_NAME + '" 이 없습니다. Tasks 앱에서 만들어 주세요.');
  }

  console.log('=== 캘린더 번호 매핑 (내가 소유한 캘린더) ===');
  var cals = loadCalendars_();
  var byNo = {};
  cals.owned.forEach(function (c) {
    var no = calendarNumber_(c.summary);
    console.log('  ' + (no === null ? '[번호없음]' : '[' + no + ']') + ' ' + c.summary);
    if (no !== null) {
      byNo[no] = (byNo[no] || 0) + 1;
    }
  });
  Object.keys(byNo).forEach(function (no) {
    if (byNo[no] > 1) {
      console.warn('번호 ' + no + ' 이(가) 캘린더 ' + byNo[no] + '개에 중복됩니다. 이 번호는 매핑되지 않고 기본 캘린더로 들어갑니다.');
    }
  });
  console.log('기본 캘린더: ' + cals.defaultCal.summary + ' (' + cals.defaultCal.id + ')' +
    (cals.defaultFoundByName ? '' : '  ※ "' + CONFIG.DEFAULT_CALENDAR_NAME + '" 이름을 못 찾아 계정 기본 캘린더 사용'));

  console.log('=== 트리거 ===');
  var trig = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === TRIGGER_FUNCTION; });
  console.log(trig.length ? '설치됨 (' + trig.length + '개)' : '설치 안 됨 → setupTrigger 실행 필요');

  console.log('=== 오늘 실행시간 사용량 ===');
  showUsage();

  console.log('=== 처리 장부 ===');
  console.log('보관 중인 항목: ' + Object.keys(loadAllLedger_()).length + '건');
  console.log('시트 기록: ' + (CONFIG.LOG_SHEET_ID ? '켜짐' : '꺼짐 (LOG_SHEET_ID 비어 있음)'));
}

// ===========================================================================
//  2. 본 처리
// ===========================================================================

function runWithLock_(dry) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    console.log('이전 실행이 아직 진행 중이라 이번 회차는 건너뜁니다.');
    return;
  }
  try {
    return audit_(dry);
  } finally {
    lock.releaseLock();
  }
}

function audit_(dry) {
  var startedAt = Date.now();
  var now = new Date();

  if (!dry) {
    purgeOldLedger_();
  }

  var list = findTaskList_();
  if (!list) {
    console.warn('Task 목록 "' + CONFIG.TASK_LIST_NAME + '" 을(를) 찾지 못했습니다.');
    return 0;
  }

  var tasks = listOpenTasks_(list.id);
  var stableBefore = now.getTime() - CONFIG.STABLE_MINUTES * 60 * 1000;
  var candidates = [];

  tasks.forEach(function (t) {
    if (!isCandidate_(t)) {
      return;
    }
    var updatedMs = new Date(t.updated).getTime();
    if (!dry && updatedMs > stableBefore) {
      console.log('대기 중(수정 후 ' + CONFIG.STABLE_MINUTES + '분 미경과): ' + t.title);
      return;
    }
    candidates.push(t);
  });

  if (!candidates.length) {
    if (dry) {
      console.log('[dryRun] 처리 대상 Task 없음');
    }
    return 0;
  }

  var cals = loadCalendars_();
  var processed = 0;

  for (var i = 0; i < candidates.length; i++) {
    if (processed >= CONFIG.MAX_TASKS_PER_RUN || Date.now() - startedAt > CONFIG.RUN_TIME_BUDGET_MS) {
      console.log('이번 회차 처리 한도 도달. 남은 ' + (candidates.length - i) + '건은 다음 회차에 처리합니다.');
      break;
    }
    processed++;
    var task = candidates[i];
    try {
      processTask_(list.id, task, cals, dry);
    } catch (e) {
      // 예상 못 한 오류: Task는 손대지 않음 (다음 회차에 다시 시도)
      console.error('예상 못 한 오류로 건너뜀 [' + task.title + ']: ' + errText_(e));
      logToSheet_('ERROR', task, null, null, '예상 못 한 오류(다음 회차 재시도): ' + errText_(e));
    }
  }
  return processed;
}

/** 처리 대상 조건 (1)~(3). (4) 대기시간은 audit_에서 따로 확인. */
function isCandidate_(t) {
  if (t.status !== 'needsAction' || t.deleted || t.hidden) return false;
  if (!t.due) return false;
  var tags = parseTags_(t.notes || '');
  return !!(tags.ST && tags.ET);
}

/**
 * Task 하나 처리.
 *  해석 → (기존 일정 확인) → 일정 생성 → 생성 확인 → Task 재확인 → Task 삭제 → 삭제 확인
 */
function processTask_(listId, task, cals, dry) {
  var origDate = String(task.due).substring(0, 10);
  var plan;

  // --- 1) 태그 해석 ---------------------------------------------------------
  try {
    plan = buildPlan_(task, cals);
  } catch (e) {
    var reason = errText_(e);
    if (dry) {
      console.log('[dryRun] 실패 예정 [' + task.title + ']: ' + reason);
      return;
    }
    markTaskFailed_(listId, task, reason, origDate);
    return;
  }

  if (dry) {
    console.log('[dryRun] 처리 예정: "' + plan.summary + '" → ' + plan.calendar.summary +
      ' | ' + plan.startStr + ' ~ ' + plan.endStr + (plan.ctWarning ? ' | ' + plan.ctWarning : ''));
    return;
  }

  var ledger = readLedger_(task.id);

  // --- 2) 이미 만들어 둔 일정이 있는지 확인 (중복 생성 방지) -------------------
  var searchCalIds = [plan.calendar.id];
  if (ledger && ledger.calendarId && searchCalIds.indexOf(ledger.calendarId) < 0) {
    searchCalIds.push(ledger.calendarId);
  }
  var existing = findEventsByTaskId_(searchCalIds, task.id);
  var reuse = null;

  existing.forEach(function (x) {
    var sameVersion = getPrivateProp_(x.event, PROP_TASK_UPDATED) === task.updated;
    if (!reuse && sameVersion && x.calendarId === plan.calendar.id && eventMatchesPlan_(x.event, plan)) {
      reuse = x;   // 같은 내용으로 이미 만들어져 있음 → 재사용
    } else {
      // 이전 버전(Task가 수정되기 전) 일정 → 정리 후 새로 생성
      safeRemoveEvent_(x.calendarId, x.event.id, '이전 버전 일정 정리');
    }
  });

  var event;
  if (reuse) {
    event = reuse.event;
    console.log('이미 생성된 일정 재사용: ' + task.title);
  } else {
    // --- 3) 생성 전 장부 기록 (장부 기록 실패 시 진행하지 않음) -----------------
    writeLedger_(task, plan, 'CREATING', null);

    // --- 4) 일정 생성 (실패 시 1회 재시도) -----------------------------------
    var createErr = null;
    try {
      event = insertEvent_(plan, task);
    } catch (e1) {
      Utilities.sleep(2000);
      // 응답만 실패하고 실제로는 생성됐을 수 있으므로 먼저 확인
      event = findSameVersionEvent_(plan, task);
      if (!event) {
        try {
          event = insertEvent_(plan, task);
        } catch (e2) {
          Utilities.sleep(2000);
          event = findSameVersionEvent_(plan, task);
          if (!event) createErr = e2;
        }
      }
    }
    if (createErr) {
      markTaskFailed_(listId, task, '캘린더 일정 생성 실패: ' + errText_(createErr), origDate);
      deleteLedger_(task.id);
      return;
    }
  }

  // --- 5) 생성 확인 (다시 조회해서 내용 비교) ----------------------------------
  var verified = verifyEvent_(plan.calendar.id, event.id, plan);
  if (!verified.ok) {
    safeRemoveEvent_(plan.calendar.id, event.id, '확인 실패 일정 정리');
    markTaskFailed_(listId, task, '생성된 일정 확인 실패: ' + verified.reason, origDate);
    deleteLedger_(task.id);
    return;
  }
  writeLedger_(task, plan, 'CREATED', event.id);

  // --- 6) 삭제 직전 Task 재확인 (처리 중 사용자가 수정했는지) --------------------
  var current = getTaskOrNull_(listId, task.id);
  if (current && !current.deleted && current.updated !== task.updated) {
    safeRemoveEvent_(plan.calendar.id, event.id, '처리 중 Task 수정됨 → 되돌림');
    deleteLedger_(task.id);
    console.log('처리 중 Task가 수정되어 되돌렸습니다. 다음 회차에 다시 처리: ' + task.title);
    logToSheet_('ROLLBACK', task, plan, event.id, '처리 중 Task가 수정되어 일정 삭제 후 다음 회차로 미룸');
    return;
  }

  // --- 7) Task 삭제 + 삭제 확인 --------------------------------------------
  if (current && !current.deleted) {
    Tasks.Tasks.remove(listId, task.id);
  }
  if (!isTaskGone_(listId, task.id)) {
    // 장부(CREATED) + 일정의 숨은 Task ID가 남아 있으므로 다음 회차에 삭제만 재시도됨
    console.warn('Task 삭제 확인 실패. 다음 회차에 다시 삭제합니다: ' + task.title);
    logToSheet_('RETRY', task, plan, event.id, '일정 생성 완료, Task 삭제 확인 실패 → 다음 회차 재시도');
    return;
  }

  writeLedger_(task, plan, 'DONE', event.id);
  console.log('완료: "' + plan.summary + '" → ' + plan.calendar.summary + ' ' + plan.startStr + ' ~ ' + plan.endStr);
  logToSheet_('SUCCESS', task, plan, event.id, plan.ctWarning || '');
}

// ===========================================================================
//  3. 태그 해석 → 일정 계획
// ===========================================================================

/** 내용에서 태그 추출. 같은 태그가 여러 번이면 첫 번째 값 사용. */
function parseTags_(notes) {
  var tags = {};
  String(notes || '').split(/\r?\n/).forEach(function (line) {
    var m = line.match(TAG_LINE_RE);
    if (m) {
      var key = m[1].toUpperCase();
      if (!(key in tags)) {
        tags[key] = m[2].trim();
      }
    }
  });
  return tags;
}

/** Task → 일정 계획. 규칙 위반이면 오류(사유 메시지)를 던짐. */
function buildPlan_(task, cals) {
  var tags = parseTags_(task.notes || '');
  var due = String(task.due).substring(0, 10);   // "YYYY-MM-DD" (시간 부분은 API가 버림)

  // 날짜 (연도 생략 시 @SD는 Task 날짜, @ED는 @SD 기준으로 가장 가까운 연도)
  var sd = tags.SD ? parseDate_(tags.SD, due, '@SD') : due;
  var ed = tags.ED ? parseDate_(tags.ED, sd, '@ED') : sd;

  // 시간
  var st = parseTime_(tags.ST, '@ST', false);
  var et = parseTime_(tags.ET, '@ET', true);

  var startMs = dateTimeMs_(sd, st);
  var endMs = dateTimeMs_(ed, et);

  if (endMs <= startMs) {
    if (!tags.ED && et < st) {
      endMs += 24 * 60 * 60 * 1000;   // 자정을 넘는 일정: 종료일 = 시작일 + 1일
    } else if (!tags.ED && et === st) {
      throw new Error('@ST 와 @ET 가 같습니다 (' + tags.ST + ')');
    } else {
      throw new Error('종료(' + ed + ' ' + tags.ET + ')가 시작(' + sd + ' ' + tags.ST + ')보다 빠르거나 같습니다');
    }
  }

  // 캘린더
  var ct = resolveCalendar_(tags.CT, cals);

  // 제목·설명
  var summary = String(task.title || '').replace(/^\s*\(X\)\s*/i, '').trim();
  if (!summary) {
    throw new Error('제목이 비어 있습니다');
  }
  var description = cleanNotes_(task.notes || '');
  if (ct.warning) {
    description = (description ? description + '\n\n' : '') + '⚠ ' + ct.warning;
  }

  return {
    summary: summary,
    description: description,
    calendar: ct.calendar,
    ctWarning: ct.warning,
    startMs: startMs,
    endMs: endMs,
    startStr: formatKst_(startMs),
    endStr: formatKst_(endMs)
  };
}

/**
 * "12/03", "12-3", "12.03", "2026/12/03" → "YYYY-MM-DD".
 * 연도 생략 시 기준일(refYmd)의 연도를 쓰되, 연말·연초를 넘는 경우를 위해
 * (기준 연도 -1, 기준 연도, +1) 중 기준일에 가장 가까운 날짜를 선택.
 *   예) 기준 2026-12-31, "01/01" → 2027-01-01 / 기준 2027-01-01, "12/31" → 2026-12-31
 */
function parseDate_(s, refYmd, label) {
  var m = String(s).trim().match(/^(?:(\d{4})\s*[\/\-.]\s*)?(\d{1,2})\s*[\/\-.]\s*(\d{1,2})$/);
  if (!m) {
    throw new Error(label + ' 날짜 형식 오류: "' + s + '" (예: 12/03)');
  }
  var mo = Number(m[2]);
  var d = Number(m[3]);
  var refYear = Number(refYmd.substring(0, 4));
  var refMs = Date.UTC(refYear, Number(refYmd.substring(5, 7)) - 1, Number(refYmd.substring(8, 10)));
  var years = m[1] ? [Number(m[1])] : [refYear, refYear - 1, refYear + 1];

  var best = null;
  years.forEach(function (y) {
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return;
    var diff = Math.abs(dt.getTime() - refMs);
    if (!best || diff < best.diff) best = { y: y, diff: diff };
  });
  if (!best) {
    throw new Error(label + ' 존재하지 않는 날짜: "' + s + '"');
  }
  return best.y + '-' + pad2_(mo) + '-' + pad2_(d);
}

/** "15:30", "9:00", "1530", "930", "15" → 분(0~1439). allow24=true면 "24:00"(=1440) 허용. */
function parseTime_(s, label, allow24) {
  var str = String(s || '').trim().replace('：', ':');
  var m = str.match(/^(\d{1,2})\s*[:시.]\s*(\d{1,2})\s*분?$/) ||
          str.match(/^(\d{1,2})(\d{2})$/) ||
          str.match(/^(\d{1,2})\s*시?$/);
  if (!m) {
    throw new Error(label + ' 시간 형식 오류: "' + s + '" (예: 15:30)');
  }
  var h = Number(m[1]);
  var mi = m[2] !== undefined ? Number(m[2]) : 0;
  if (allow24 && h === 24 && mi === 0) return 1440;
  if (h > 23 || mi > 59) {
    throw new Error(label + ' 시간 범위 오류: "' + s + '"');
  }
  return h * 60 + mi;
}

/** "YYYY-MM-DD" + 분 → 한국시간 기준 epoch ms */
function dateTimeMs_(ymd, minutes) {
  var p = ymd.split('-');
  var utcMidnight = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return utcMidnight + minutes * 60 * 1000 - 9 * 60 * 60 * 1000;   // KST = UTC+9 (서머타임 없음)
}

/** epoch ms → "YYYY-MM-DDTHH:MM:00+09:00" */
function formatKst_(ms) {
  var k = new Date(ms + 9 * 60 * 60 * 1000);
  return k.getUTCFullYear() + '-' + pad2_(k.getUTCMonth() + 1) + '-' + pad2_(k.getUTCDate()) +
    'T' + pad2_(k.getUTCHours()) + ':' + pad2_(k.getUTCMinutes()) + ':00' + CONFIG.TZ_OFFSET;
}

/** 태그 줄·⚠ 줄 제거 후 앞뒤 공백 정리 */
function cleanNotes_(notes) {
  return String(notes || '').split(/\r?\n/).filter(function (line) {
    return !TAG_LINE_RE.test(line) && !WARN_LINE_RE.test(line);
  }).join('\n').replace(/^\s+|\s+$/g, '');
}

// ===========================================================================
//  4. 캘린더 매핑
// ===========================================================================

/** 내가 소유한 캘린더 목록 + 기본 캘린더 */
function loadCalendars_() {
  var owned = [];
  var pageToken;
  do {
    var res = Calendar.CalendarList.list({ minAccessRole: 'owner', maxResults: 250, pageToken: pageToken });
    (res.items || []).forEach(function (c) {
      owned.push({ id: c.id, summary: c.summaryOverride || c.summary, primary: !!c.primary });
    });
    pageToken = res.nextPageToken;
  } while (pageToken);

  var defaultCal = null;
  var foundByName = false;
  owned.forEach(function (c) {
    if (!defaultCal && c.summary === CONFIG.DEFAULT_CALENDAR_NAME) {
      defaultCal = c;
      foundByName = true;
    }
  });
  if (!defaultCal) {
    owned.forEach(function (c) {
      if (!defaultCal && c.primary) defaultCal = c;
    });
  }
  if (!defaultCal) {
    defaultCal = { id: 'primary', summary: '(계정 기본 캘린더)', primary: true };
  }
  return { owned: owned, defaultCal: defaultCal, defaultFoundByName: foundByName };
}

/** 캘린더 이름의 점(.) 앞 숫자. 없으면 null. 예) "2.자산관리" → 2 */
function calendarNumber_(name) {
  var m = String(name || '').match(/^\s*(\d{1,2})\s*\./);
  return m ? Number(m[1]) : null;
}

/** @CT 값 → 캘린더. 점 앞(점이 없으면 전체)의 숫자로 매핑. 실패 시 기본 캘린더 + 경고 문구. */
function resolveCalendar_(ctValue, cals) {
  if (!ctValue) {
    return { calendar: cals.defaultCal, warning: '' };
  }
  var m = String(ctValue).match(/^\s*(\d{1,2})\s*(?:\.|$)/);
  if (!m) {
    return { calendar: cals.defaultCal, warning: '@CT \'' + ctValue + '\' 에서 번호를 찾지 못해 ' + cals.defaultCal.summary + '에 등록' };
  }
  var no = Number(m[1]);
  var matched = cals.owned.filter(function (c) { return calendarNumber_(c.summary) === no; });
  if (matched.length === 1) {
    return { calendar: matched[0], warning: '' };
  }
  var why = matched.length === 0 ? '번호 ' + no + ' 캘린더가 없어' : '번호 ' + no + ' 캘린더가 ' + matched.length + '개라';
  return { calendar: cals.defaultCal, warning: '@CT \'' + ctValue + '\' 매핑 실패(' + why + ') → ' + cals.defaultCal.summary + '에 등록' };
}

// ===========================================================================
//  5. Calendar 작업
// ===========================================================================

function insertEvent_(plan, task) {
  var props = {};
  props[PROP_TASK_ID] = task.id;
  props[PROP_TASK_UPDATED] = task.updated;
  props[PROP_SOURCE] = SOURCE_NAME;

  var resource = {
    summary: plan.summary,
    description: plan.description,
    start: { dateTime: plan.startStr, timeZone: CONFIG.TIMEZONE },
    end: { dateTime: plan.endStr, timeZone: CONFIG.TIMEZONE },
    extendedProperties: { private: props }
  };
  return Calendar.Events.insert(resource, plan.calendar.id);
}

/** 여러 캘린더에서 숨은 Task ID로 일정 검색 → [{calendarId, event}] */
function findEventsByTaskId_(calendarIds, taskId) {
  var found = [];
  calendarIds.forEach(function (calId) {
    var pageToken;
    do {
      var res = Calendar.Events.list(calId, {
        privateExtendedProperty: PROP_TASK_ID + '=' + taskId,
        showDeleted: false,
        maxResults: 50,
        pageToken: pageToken
      });
      (res.items || []).forEach(function (ev) {
        if (ev.status !== 'cancelled') {
          found.push({ calendarId: calId, event: ev });
        }
      });
      pageToken = res.nextPageToken;
    } while (pageToken);
  });
  return found;
}

/** 생성 응답이 실패했을 때, 실제로 같은 버전 일정이 만들어졌는지 확인 */
function findSameVersionEvent_(plan, task) {
  try {
    var list = findEventsByTaskId_([plan.calendar.id], task.id);
    for (var i = 0; i < list.length; i++) {
      if (getPrivateProp_(list[i].event, PROP_TASK_UPDATED) === task.updated) {
        return list[i].event;
      }
    }
  } catch (e) {
    console.warn('생성 여부 확인 중 오류: ' + errText_(e));
  }
  return null;
}

/** 생성된 일정을 다시 조회해서 제목·시작·종료 확인 */
function verifyEvent_(calendarId, eventId, plan) {
  try {
    var ev = Calendar.Events.get(calendarId, eventId);
    if (!ev || ev.status === 'cancelled') {
      return { ok: false, reason: '일정이 조회되지 않음' };
    }
    if (!eventMatchesPlan_(ev, plan)) {
      return { ok: false, reason: '조회한 일정의 제목/시간이 요청과 다름' };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: errText_(e) };
  }
}

function eventMatchesPlan_(ev, plan) {
  if (!ev || !ev.start || !ev.end || !ev.start.dateTime || !ev.end.dateTime) return false;
  return ev.summary === plan.summary &&
    new Date(ev.start.dateTime).getTime() === plan.startMs &&
    new Date(ev.end.dateTime).getTime() === plan.endMs;
}

function safeRemoveEvent_(calendarId, eventId, why) {
  try {
    Calendar.Events.remove(calendarId, eventId);
    console.log('일정 삭제(' + why + '): ' + eventId);
  } catch (e) {
    console.warn('일정 삭제 실패(' + why + '): ' + eventId + ' - ' + errText_(e));
  }
}

function getPrivateProp_(ev, key) {
  return ev && ev.extendedProperties && ev.extendedProperties.private ? ev.extendedProperties.private[key] : undefined;
}

// ===========================================================================
//  6. Tasks 작업
// ===========================================================================

function listAllTaskLists_() {
  var all = [];
  var pageToken;
  do {
    var res = Tasks.Tasklists.list({ maxResults: 100, pageToken: pageToken });
    all = all.concat(res.items || []);
    pageToken = res.nextPageToken;
  } while (pageToken);
  return all;
}

function findTaskList_() {
  var lists = listAllTaskLists_();
  for (var i = 0; i < lists.length; i++) {
    if (lists[i].title === CONFIG.TASK_LIST_NAME) return lists[i];
  }
  return null;
}

function listOpenTasks_(listId) {
  var all = [];
  var pageToken;
  do {
    var res = Tasks.Tasks.list(listId, {
      showCompleted: false,
      showHidden: false,
      showDeleted: false,
      maxResults: 100,
      pageToken: pageToken
    });
    all = all.concat(res.items || []);
    pageToken = res.nextPageToken;
  } while (pageToken);
  return all;
}

function getTaskOrNull_(listId, taskId) {
  try {
    return Tasks.Tasks.get(listId, taskId);
  } catch (e) {
    if (isNotFound_(e)) return null;
    throw e;
  }
}

/** 삭제 확인: 조회 결과 없음(404) 또는 deleted=true 이면 삭제된 것 */
function isTaskGone_(listId, taskId) {
  try {
    var t = Tasks.Tasks.get(listId, taskId);
    return !t || t.deleted === true;
  } catch (e) {
    if (isNotFound_(e)) return true;
    console.warn('Task 삭제 확인 중 오류: ' + errText_(e));
    return false;
  }
}

/**
 * 실패 표시: 제목 앞 (X) (이미 있으면 그대로), 날짜 삭제, 내용 맨 위에 ⚠ 오류 줄.
 * 날짜가 지워지므로 대상 조건에서 빠져 반복 처리되지 않음.
 */
function markTaskFailed_(listId, task, reason, origDate) {
  console.warn('실패 [' + task.title + ']: ' + reason);
  try {
    var fresh = Tasks.Tasks.get(listId, task.id);
    var title = String(fresh.title || '');
    if (!/^\s*\(X\)/i.test(title)) {
      title = FAIL_MARK + ' ' + title;
    }
    var body = String(fresh.notes || '').split(/\r?\n/).filter(function (line) {
      return !WARN_LINE_RE.test(line);
    }).join('\n').replace(/^\s+/, '');
    var warn = '⚠ 오류: ' + reason + ' (원래 날짜 ' + origDate + ')';

    fresh.title = title;
    fresh.notes = warn + (body ? '\n' + body : '');
    delete fresh.due;
    Tasks.Tasks.update(fresh, listId, task.id);
  } catch (e) {
    // 표시 실패 시 Task는 원래 상태 그대로 → 다음 회차에 다시 처리 시도
    console.error('실패 표시(제목 (X)) 저장 실패: ' + errText_(e));
  }
  logToSheet_('FAIL', task, null, null, reason);
}

// ===========================================================================
//  7. 처리 장부 (Script Properties) — 진행 상태 + 원본 백업
// ===========================================================================

function writeLedger_(task, plan, state, eventId) {
  var notes = String(task.notes || '');
  var rec = {
    state: state,                          // CREATING → CREATED → DONE
    taskId: task.id,
    taskUpdated: task.updated,
    title: task.title,
    due: task.due,
    notes: notes.length > BACKUP_NOTES_MAX ? notes.substring(0, BACKUP_NOTES_MAX) + '…(잘림)' : notes,
    calendarId: plan.calendar.id,
    calendarName: plan.calendar.summary,
    eventId: eventId,
    start: plan.startStr,
    end: plan.endStr,
    at: new Date().toISOString()
  };
  // 장부 기록 실패는 예외로 올려서 해당 Task 처리를 중단 (안전장치가 없으면 진행하지 않음)
  PropertiesService.getScriptProperties().setProperty(LEDGER_PREFIX + task.id, JSON.stringify(rec));
}

function readLedger_(taskId) {
  var v = PropertiesService.getScriptProperties().getProperty(LEDGER_PREFIX + taskId);
  if (!v) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}

function deleteLedger_(taskId) {
  try {
    PropertiesService.getScriptProperties().deleteProperty(LEDGER_PREFIX + taskId);
  } catch (e) {
    console.warn('장부 삭제 실패: ' + errText_(e));
  }
}

function loadAllLedger_() {
  var all = PropertiesService.getScriptProperties().getProperties();
  var out = {};
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(LEDGER_PREFIX) === 0) out[k] = all[k];
  });
  return out;
}

/** 보관 기간이 지난 장부 정리 */
function purgeOldLedger_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var limit = Date.now() - CONFIG.BACKUP_KEEP_DAYS * 24 * 60 * 60 * 1000;
    var all = loadAllLedger_();
    Object.keys(all).forEach(function (k) {
      try {
        var rec = JSON.parse(all[k]);
        if (new Date(rec.at).getTime() < limit) props.deleteProperty(k);
      } catch (e) {
        props.deleteProperty(k);
      }
    });
  } catch (e) {
    console.warn('장부 정리 실패: ' + errText_(e));
  }
}

/** 장부 내용 확인용 (수동 실행) */
function showLedger() {
  var all = loadAllLedger_();
  var keys = Object.keys(all);
  console.log('장부 ' + keys.length + '건');
  keys.forEach(function (k) { console.log(all[k]); });
}

// ===========================================================================
//  8. Google Sheet 처리 기록 (선택)
// ===========================================================================

var LOG_HEADERS = ['기록시각', '결과', 'Task 제목', '원래 날짜', '캘린더', '시작', '종료', 'Event ID', 'Task ID', '메시지', '원본 내용'];

function logToSheet_(result, task, plan, eventId, message) {
  if (!CONFIG.LOG_SHEET_ID) return;
  try {
    var ss = SpreadsheetApp.openById(CONFIG.LOG_SHEET_ID);
    var sh = ss.getSheetByName(CONFIG.LOG_SHEET_NAME);
    if (!sh) {
      sh = ss.insertSheet(CONFIG.LOG_SHEET_NAME);
      sh.appendRow(LOG_HEADERS);
      sh.setFrozenRows(1);
    }
    sh.appendRow([
      Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
      result,
      task ? task.title : '',
      task && task.due ? String(task.due).substring(0, 10) : '',
      plan ? plan.calendar.summary : '',
      plan ? plan.startStr.substring(0, 16).replace('T', ' ') : '',
      plan ? plan.endStr.substring(0, 16).replace('T', ' ') : '',
      eventId || '',
      task ? task.id : '',
      message || '',
      task ? String(task.notes || '') : ''
    ]);
  } catch (e) {
    // 기록 실패는 처리 결과에 영향을 주지 않음
    console.warn('시트 기록 실패: ' + errText_(e));
  }
}

// ===========================================================================
//  9. 실행시간 사용량 감시 (하루 90분 한도 대비)
//     - 한도를 넘으면 Google이 스크립트를 아예 실행하지 않으므로, 넘은 '순간'은 기록 불가.
//       대신 ① 매일 사용량 요약(DAILY) ② 기준치 초과 사전 경고(WARN)
//       ③ 실행 공백 감지(STOPPED, 재개 시 기록)로 알려 줌.
// ===========================================================================

var USAGE_KEY = 'USAGE';
var LAST_RUN_KEY = 'LAST_TRIGGER_RUN';

function todayKst_(ms) {
  return Utilities.formatDate(new Date(ms), CONFIG.TIMEZONE, 'yyyy-MM-dd');
}

function readUsage_() {
  var v = PropertiesService.getScriptProperties().getProperty(USAGE_KEY);
  if (!v) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}

function newUsage_(date) {
  return { date: date, runs: 0, windowRuns: 0, ms: 0, processed: 0, stops: 0, warned: false };
}

/** 추정 실제 사용량(분) = 측정 실행시간 + 회당 시작 준비시간 추정치 */
function estimatedMinutes_(u) {
  return (u.ms + u.runs * CONFIG.STARTUP_OVERHEAD_SEC * 1000) / 60000;
}

function usageSummary_(u) {
  var avgSec = u.runs ? (u.ms / u.runs / 1000) : 0;
  return u.date + ' · 트리거 실행 ' + u.runs + '회(감시시간대 ' + u.windowRuns + '회)' +
    ' · 측정 ' + (u.ms / 60000).toFixed(1) + '분' +
    ' · 추정 차감 ' + estimatedMinutes_(u).toFixed(1) + '분 / 90분' +
    ' · 회당 평균 ' + avgSec.toFixed(2) + '초' +
    ' · 처리 ' + u.processed + '건' +
    ' · 중단감지 ' + u.stops + '회';
}

/** 회차 종료 시 사용량 누적. 날짜가 바뀌었으면 전날 요약(DAILY)을 먼저 기록. */
function recordUsage_(t0, inWindow, processed) {
  try {
    var props = PropertiesService.getScriptProperties();
    var today = todayKst_(t0);
    var u = readUsage_();

    if (!u || u.date !== today) {
      if (u && u.runs > 0) {
        logToSheet_('DAILY', null, null, null, usageSummary_(u));
      }
      var stopsCarried = (u && u.pendingStopsFor === today) ? (u.pendingStops || 0) : 0;
      u = newUsage_(today);
      u.stops = stopsCarried;
    }

    u.runs++;
    if (inWindow) u.windowRuns++;
    u.processed += processed || 0;
    u.ms += Date.now() - t0;

    var est = estimatedMinutes_(u);
    if (!u.warned && est >= CONFIG.USAGE_WARN_MINUTES) {
      u.warned = true;
      var msg = '오늘 실행시간 추정 ' + est.toFixed(1) + '분 (경고 기준 ' + CONFIG.USAGE_WARN_MINUTES +
        '분, 한도 90분). 감시 시간대(AUDIT_START/END)를 줄이거나 주기(INTERVAL_MINUTES)를 늘리세요. ' + usageSummary_(u);
      logToSheet_('WARN', null, null, null, msg);
      sendAlert_('[TaskCalenderAutoMove] 실행시간 경고', msg);
    }

    props.setProperty(USAGE_KEY, JSON.stringify(u));
    props.setProperty(LAST_RUN_KEY, String(t0));
  } catch (e) {
    console.warn('사용량 기록 실패: ' + errText_(e));
  }
}

/** 마지막 트리거 실행 후 공백이 (주기 × 배수)를 넘으면 STOPPED 기록 (실행이 재개된 시점에 기록됨) */
function checkStopped_(t0) {
  try {
    var last = Number(PropertiesService.getScriptProperties().getProperty(LAST_RUN_KEY) || 0);
    if (!last) return;
    var limitMs = CONFIG.INTERVAL_MINUTES * CONFIG.STOP_DETECT_FACTOR * 60 * 1000;
    var gap = t0 - last;
    if (gap <= limitMs) return;

    var fmt = function (ms) { return Utilities.formatDate(new Date(ms), CONFIG.TIMEZONE, 'MM-dd HH:mm'); };
    var msg = fmt(last) + ' ~ ' + fmt(t0) + ' 동안 트리거 실행 없음 (' + Math.round(gap / 60000) + '분). ' +
      '하루 실행시간 한도(90분) 초과 또는 Google 측 일시 장애로 추정. ' +
      '이 기간에 입력한 Task는 지금부터 처리됩니다.';
    console.warn('중단 감지: ' + msg);
    logToSheet_('STOPPED', null, null, null, msg);
    sendAlert_('[TaskCalenderAutoMove] 자동 실행 중단 감지', msg);

    // 오늘 사용량에 중단 횟수 반영 (날짜가 바뀌는 첫 회차면 recordUsage_에서 이어받음)
    var u = readUsage_();
    var today = todayKst_(t0);
    if (u && u.date === today) {
      u.stops = (u.stops || 0) + 1;
    } else if (u) {
      u.pendingStopsFor = today;
      u.pendingStops = (u.pendingStops || 0) + 1;
    }
    if (u) PropertiesService.getScriptProperties().setProperty(USAGE_KEY, JSON.stringify(u));
  } catch (e) {
    console.warn('중단 감지 확인 실패: ' + errText_(e));
  }
}

function resetLastRun_() {
  PropertiesService.getScriptProperties().deleteProperty(LAST_RUN_KEY);
}

function sendAlert_(subject, body) {
  if (!CONFIG.ALERT_EMAIL) return;
  try {
    var to = Session.getEffectiveUser().getEmail();
    if (to) MailApp.sendEmail(to, subject, body);
  } catch (e) {
    console.warn('알림 메일 발송 실패: ' + errText_(e));
  }
}

/** 오늘 사용량 확인용 (수동 실행) */
function showUsage() {
  var u = readUsage_();
  var today = todayKst_(Date.now());
  if (!u || u.date !== today) {
    console.log('오늘(' + today + ') 트리거 실행 기록 없음');
    return;
  }
  console.log(usageSummary_(u) + (u.warned ? ' · 경고 발송됨' : ''));
}

// ===========================================================================
//  10. 공통 유틸
// ===========================================================================

function isWithinAuditWindow_(date) {
  var hm = Utilities.formatDate(date, CONFIG.TIMEZONE, 'HH:mm').split(':');
  var now = Number(hm[0]) * 60 + Number(hm[1]);
  var s = hmToMin_(CONFIG.AUDIT_START);
  var e = hmToMin_(CONFIG.AUDIT_END);
  if (s === e) return true;
  if (s < e) return now >= s && now < e;
  return now >= s || now < e;   // 자정을 넘는 범위
}

function hmToMin_(hm) {
  var p = String(hm).split(':');
  return Number(p[0]) * 60 + Number(p[1] || 0);
}

function isNotFound_(e) {
  var s = errText_(e);
  return /not\s*found|404/i.test(s);
}

function errText_(e) {
  return e && e.message ? e.message : String(e);
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

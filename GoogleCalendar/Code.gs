/**
 * ============================================================================
 *  RepeatScheduleDelete — 반복 일정 관리 (GAS 웹 앱)
 * ============================================================================
 *
 *  [무엇을 하나]
 *   A. 요일별 시간이 다른 반복 일정(루틴) 등록·수정·삭제
 *      - 구글 캘린더의 반복 일정은 시간이 하나뿐이므로, 같은 시간인 요일끼리 묶어
 *        반복 일정 여러 개로 만들고 숨은 그룹 ID(extendedProperties)로 하나의 루틴으로 관리.
 *        예) 수면: 월~금 01:00~08:00 + 토·일 04:00~13:00 → 반복 일정 2개, 그룹 1개
 *      - 수정: "변경 적용일"부터 새 설정. 기존 일정은 적용일 전날까지로 끝내고 새로 만듦.
 *        적용일 이후에 기간 삭제(휴가 등)로 지운 날짜는 새 일정에서도 다시 지움.
 *        (적용일 이후 회차를 하나씩 시간 변경한 내역은 새 일정에 옮겨지지 않음)
 *   B. 휴가·출장 기간에 있는 반복 일정 회차만 삭제 (반복 규칙·다른 날짜는 유지)
 *      - 회차의 "시작 시각"이 기간(시작일 00:00 ~ 종료일 23:59) 안에 있는 것만 대상.
 *      - 종료일을 비우면 "시작일 이후 모두 삭제": 반복 종료일을 시작일 전날로 줄임
 *        (시작일 이후에 시작하는 반복 일정은 통째로 삭제). 검색은 시작일부터 MAX_RANGE_DAYS 일 안에서.
 *      - A로 등록한 루틴은 한 줄로 묶어 표시·삭제.
 *      - 마지막 삭제 되돌리기 지원.
 *   C. 일정 검색: 콤마(,)=또는, &=그리고. 예) "환급&지급, 병원" (제목·내용·장소, 부분 일치)
 *      - 시작일 없음 = 처음 일정부터, 종료일 없음 = 오늘 + 1년
 *   - 삭제·수정 시 참석자에게 알림 메일을 보내지 않습니다 (CONFIG.SEND_UPDATES).
 *
 *  ------------------------------------------------------------------------
 *  [설치 방법]  (처음 한 번) — 자세한 설명: 개발요건/GoogleCalendar.md (저장소 폴더 GoogleCalendar)
 *  ------------------------------------------------------------------------
 *   1. https://script.google.com → 새 프로젝트 → 이름: RepeatScheduleDelete
 *   2. ⚙ 프로젝트 설정 → "appsscript.json 매니페스트 파일을 편집기에 표시" 체크
 *   3. appsscript.json 내용을 이 폴더의 appsscript.json 으로 교체
 *      (Calendar API 고급 서비스가 켜집니다. 안 켜지면 "서비스 +" 에서 Google Calendar API 추가)
 *   4. Code.gs 내용을 이 파일 전체로 교체
 *   5. 파일 + → HTML → 이름 "Index" (확장자 없이) → 이 폴더의 Index.html 내용 붙여넣기 → 저장
 *   6. 함수 선택에서 checkSetup 실행 → 권한 승인 → 로그에서 캘린더 목록 확인
 *   7. 배포 → 새 배포 → 유형: 웹 앱
 *        다음 사용자 인증 정보로 실행: 나 / 액세스 권한: 나만
 *      → 배포 → 표시되는 웹 앱 URL(…/exec)을 즐겨찾기
 *
 *  [코드 수정 후 반영]
 *   배포 → 배포 관리 → 연필(수정) → 버전: 새 버전 → 배포  (URL은 그대로 유지)
 *
 *  [실행용 함수 목록]  (편집기에서 직접 실행)
 *   checkSetup       권한 승인 + 쓰기 가능한 캘린더 목록 로그 출력
 *   testRoutines     이 앱으로 등록한 루틴 목록 로그 출력
 *   testSearch       TEST_START~TEST_END 기간의 반복 일정 목록을 로그로 출력 (삭제 안 함)
 *   showLastDelete   마지막 기간 삭제 기록(되돌리기 대상) 로그 출력
 *   testEventSearch  CONFIG.TEST_WORDS 로 일정 검색 결과를 로그로 출력
 * ============================================================================
 */

var CONFIG = {
  TIMEZONE: 'Asia/Seoul',
  MAX_RANGE_DAYS: 92,        // 기간 삭제: 한 번에 조회·삭제할 수 있는 최대 기간(일)
  CARRY_DAYS: 400,           // 루틴 수정: 적용일부터 이 일수 안의 "지운 날짜"를 새 일정에도 반영
  SEND_UPDATES: 'none',      // 참석자 알림: none | all | externalOnly
  TEST_START: '2026-12-15',  // testSearch 용
  TEST_END: '2026-12-19',
  SEARCH_AFTER_DAYS: 365,          // 일정 검색: 종료일이 비면 오늘부터 이 일수 뒤까지
  SEARCH_DESC_MAX: 1500,           // 일정 검색: 결과에 보낼 내용 최대 글자 수
  SEARCH_TIME_LIMIT_MS: 270000,    // 일정 검색: 4분 30초가 넘으면 읽은 데까지만 결과 (GAS 6분 제한)
  TEST_WORDS: '환급&지급, 병원'       // testEventSearch 용
};

var APP_KEY = 'rsdApp';      // 이 앱으로 만든 일정 표시 (값 '1')
var GROUP_KEY = 'rsdGroup';  // 루틴 그룹 ID
var VER_KEY = 'rsdVer';      // 루틴 버전 (수정할 때마다 새 값, 가장 큰 값이 현재 설정)
var UNDO_PREFIX = 'RSD_UNDO_';   // 사용자 속성 키 (마지막 삭제 기록, 여러 조각으로 저장)
var UNDO_CHUNK = 8000;           // 속성값 1개 최대 9KB → 8000자씩 나눔
var DOW = ['일', '월', '화', '수', '목', '금', '토'];
var DAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
var DAY_KO = { MO: '월', TU: '화', WE: '수', TH: '목', FR: '금', SA: '토', SU: '일' };

// ============================================================================
//  웹 앱
// ============================================================================

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('반복 일정 관리')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    // iframe 안에 표시될 수 있게 허용 (예전 허브 iframe 방식용, 지금은 사용 안 함)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** 페이지 첫 로딩: 캘린더 목록 + 마지막 삭제 기록 요약 */
function getInitData() {
  return { calendars: listCalendars_(), lastDelete: undoSummary_(loadUndo_()) };
}

// ============================================================================
//  A. 루틴 (요일별 시간 반복 일정) 등록·수정·삭제
// ============================================================================

/**
 * 새 루틴 등록
 * @param f {calendarId, title, description, startDate, endDate('' = 계속), days:{MO:{s,e},...}}
 */
function createRoutine(f) {
  f = validateRoutine_(f);
  var group = Utilities.getUuid().replace(/-/g, '').substring(0, 16);
  var created = createSeries_(f, group, String(Date.now()));
  console.log('루틴 등록: ' + f.title + ' / ' + created.length + '개');
  return { count: created.length, lines: created.map(function (c) { return c.text; }) };
}

/** 이 앱으로 등록한 루틴 목록 (현재 설정 기준) */
function listRoutines() {
  var out = [];
  listCalendars_().forEach(function (cal) {
    var groups = {};
    var pageToken;
    do {
      var res = Calendar.Events.list(cal.id, {
        privateExtendedProperty: APP_KEY + '=1',
        showDeleted: false,
        maxResults: 250,
        pageToken: pageToken,
        fields: 'items(id,summary,description,status,recurringEventId,recurrence,start,end,extendedProperties),nextPageToken'
      });
      (res.items || []).forEach(function (ev) {
        if (ev.recurringEventId || !ev.recurrence || ev.status === 'cancelled') return;
        var g = getPrivateProp_(ev, GROUP_KEY);
        if (!g) return;
        (groups[g] = groups[g] || []).push(ev);
      });
      pageToken = res.nextPageToken;
    } while (pageToken);

    Object.keys(groups).forEach(function (g) {
      var r = routineFromSeries_(groups[g]);
      if (!r) return;
      r.group = g;
      r.calendarId = cal.id;
      r.calendarName = cal.name;
      out.push(r);
    });
  });
  out.sort(function (a, b) { return a.title.localeCompare(b.title); });
  return out;
}

/**
 * 루틴 수정: f.startDate(변경 적용일)부터 새 설정
 *  1) 새 설정으로 반복 일정 생성 (실패 시 만든 것 지우고 중단 → 기존 일정 그대로)
 *  2) 기존 일정: 적용일 이후에 시작하면 삭제, 아니면 적용일 전날까지로 종료
 *  3) 적용일 이후 기존 일정에서 지웠던 날짜를 새 일정에서도 지움
 */
function updateRoutine(group, f) {
  f = validateRoutine_(f);
  var eff = f.startDate;
  var old = getRoutineSeries_(f.calendarId, group);
  if (!old.length) throw new Error('수정할 루틴을 찾지 못했습니다. 목록을 새로고침하세요.');

  // 기존 일정에서 지운(취소된) 날짜 수집
  var cancelled = {};
  var tMin = dayStartIso_(eff);
  var tMax = dayStartIso_(addDays_(eff, CONFIG.CARRY_DAYS));
  old.forEach(function (ev) {
    eachInstance_(f.calendarId, ev.id, { timeMin: tMin, timeMax: tMax, showDeleted: true,
      fields: 'items(status,originalStartTime),nextPageToken' }, function (it) {
      if (it.status === 'cancelled' && it.originalStartTime) cancelled[ymdOf_(it.originalStartTime)] = true;
    });
  });

  var created = createSeries_(f, group, String(Date.now()));
  var warnings = [];
  var ended = 0;
  var removed = 0;

  old.forEach(function (ev) {
    try {
      if (ymdOf_(ev.start) >= eff) {
        Calendar.Events.remove(f.calendarId, ev.id, { sendUpdates: CONFIG.SEND_UPDATES });
        removed++;
      } else {
        var rec = cutRecurrence_(ev.recurrence, addDays_(eff, -1));
        if (rec) {
          Calendar.Events.patch({ recurrence: rec }, f.calendarId, ev.id, { sendUpdates: CONFIG.SEND_UPDATES });
          ended++;
        }
      }
    } catch (e) {
      warnings.push('기존 일정 정리 실패(' + (ev.summary || '') + '): ' + errText_(e));
    }
  });

  var carried = 0;
  var dates = Object.keys(cancelled).sort();
  if (dates.length) {
    var cMax = dayStartIso_(addDays_(dates[dates.length - 1], 1));
    created.forEach(function (c) {
      eachInstance_(f.calendarId, c.id, { timeMin: tMin, timeMax: cMax, showDeleted: false,
        fields: 'items(id,status,start,originalStartTime),nextPageToken' }, function (it) {
        if (it.status === 'cancelled') return;
        if (!cancelled[ymdOf_(it.originalStartTime || it.start)]) return;
        try {
          Calendar.Events.remove(f.calendarId, it.id, { sendUpdates: CONFIG.SEND_UPDATES });
          carried++;
        } catch (e) {
          warnings.push('지운 날짜 반영 실패(' + ymdOf_(it.start) + '): ' + errText_(e));
        }
      });
    });
  }

  console.log('루틴 수정: ' + f.title + ' / 새 ' + created.length + ', 종료 ' + ended + ', 삭제 ' + removed + ', 지운 날짜 반영 ' + carried);
  return {
    count: created.length,
    lines: created.map(function (c) { return c.text; }),
    ended: ended,
    removed: removed,
    carried: carried,
    warnings: warnings
  };
}

/** 루틴 전체 삭제 (모든 버전의 반복 일정, 과거 회차 포함) */
function deleteRoutine(calendarId, group) {
  var list = getRoutineSeries_(calendarId, group);
  if (!list.length) throw new Error('삭제할 루틴을 찾지 못했습니다. 목록을 새로고침하세요.');
  var failed = [];
  var n = 0;
  list.forEach(function (ev) {
    try {
      Calendar.Events.remove(calendarId, ev.id, { sendUpdates: CONFIG.SEND_UPDATES });
      n++;
    } catch (e) {
      failed.push(errText_(e));
    }
  });
  console.log('루틴 삭제: ' + group + ' / ' + n + '개');
  return { removed: n, failed: failed };
}

// ============================================================================
//  B. 기간 삭제 (휴가·출장)
// ============================================================================

/**
 * 기간 안의 반복 일정을 원본별로 묶어 반환 (이 앱의 루틴은 루틴 단위로 묶음)
 * @return {{range:Object, groups:Array, total:number}}
 *   groups[i] = {key, calendarId, calendarName, ids[], title, lines[], routine, invited, count, dates[]}
 */
function searchRecurring(startStr, endStr, calendarIds) {
  var r = parseRange_(startStr, endStr, true);   // 종료일 없으면 시작일부터 MAX_RANGE_DAYS 일 안에서 찾음
  if (!calendarIds || !calendarIds.length) throw new Error('캘린더를 하나 이상 선택하세요.');
  var calNames = calendarNameMap_();
  var series = {};
  var order = [];

  calendarIds.forEach(function (calId) {
    var pageToken;
    do {
      var res = Calendar.Events.list(calId, {
        timeMin: r.timeMin,
        timeMax: r.timeMax,
        singleEvents: true,
        showDeleted: false,
        orderBy: 'startTime',
        maxResults: 2500,
        pageToken: pageToken,
        fields: 'items(id,summary,status,recurringEventId,start,end,organizer(self,email,displayName)),nextPageToken'
      });
      (res.items || []).forEach(function (ev) {
        if (!ev.recurringEventId || ev.status === 'cancelled' || !inRange_(ev, r)) return;
        var key = calId + '|' + ev.recurringEventId;
        var s = series[key];
        if (!s) {
          s = series[key] = {
            calendarId: calId,
            recurringEventId: ev.recurringEventId,
            title: ev.summary || '(제목 없음)',
            timeText: timeText_(ev),
            sortTime: sortTime_(ev),
            invited: !!(ev.organizer && !ev.organizer.self),
            count: 0,
            dates: []
          };
          order.push(key);
        }
        s.count++;
        s.dates.push({ k: sortKey_(ev), l: dateLabel_(ev) });
      });
      pageToken = res.nextPageToken;
    } while (pageToken);
  });

  // 원본 정보(반복 규칙·루틴 그룹)로 묶기
  var merged = {};
  var mOrder = [];
  order.forEach(function (key) {
    var s = series[key];
    var info = masterInfo_(s.calendarId, s.recurringEventId);
    var mKey = info.group ? s.calendarId + '|g:' + info.group : key;
    var m = merged[mKey];
    if (!m) {
      m = merged[mKey] = {
        key: mKey,
        calendarId: s.calendarId,
        calendarName: calNames[s.calendarId] || s.calendarId,
        ids: [],
        title: s.title,
        lines: [],
        routine: !!info.group,
        invited: s.invited,
        sortTime: s.sortTime,
        count: 0,
        dates: []
      };
      mOrder.push(mKey);
    }
    m.ids.push(s.recurringEventId);
    m.lines.push(info.ruleText + ' ' + s.timeText);
    m.count += s.count;
    m.dates = m.dates.concat(s.dates);
    if (s.sortTime < m.sortTime) m.sortTime = s.sortTime;
  });

  var list = mOrder.map(function (k) {
    var m = merged[k];
    m.dates.sort(function (a, b) { return a.k < b.k ? -1 : 1; });
    m.dates = m.dates.map(function (d) { return d.l; });
    return m;
  });
  list.sort(function (a, b) {
    return a.sortTime === b.sortTime ? a.title.localeCompare(b.title) : (a.sortTime < b.sortTime ? -1 : 1);
  });
  var total = list.reduce(function (sum, g) { return sum + g.count; }, 0);
  return { range: { start: r.startStr, end: r.userEnd, open: r.open, windowEnd: r.endStr }, groups: list, total: total };
}

/**
 * 삭제 미리보기: 실제로 삭제될 회차 목록 (삭제하지 않음)
 * 종료일이 비어 있으면 "시작일 이후 모두 삭제(반복 종료)" 계획을 반환
 * @param targets [{calendarId, recurringEventId}]
 */
function previewDelete(startStr, endStr, targets) {
  var r = parseRange_(startStr, endStr, true);
  if (r.open) {
    return {
      range: { start: r.startStr, end: '', open: true },
      items: collectCuts_(r, targets).map(function (p) { return { title: p.ev.summary || '(제목 없음)', when: p.text }; })
    };
  }
  var items = collectInstances_(r, targets);
  return {
    range: { start: r.startStr, end: r.endStr },
    items: items.map(function (it) {
      return { title: it.ev.summary || '(제목 없음)', when: dateLabel_(it.ev) + ' ' + timeText_(it.ev) };
    })
  };
}

/** 삭제 실행: 기간 안의 회차만 삭제하고, 되돌리기용 기록 저장 */
function deleteInstances(startStr, endStr, targets) {
  var r = parseRange_(startStr, endStr, true);
  if (r.open) return deleteFrom_(r, targets);
  var items = collectInstances_(r, targets);
  var done = [];
  var failed = [];

  items.forEach(function (it) {
    try {
      Calendar.Events.remove(it.calendarId, it.ev.id, { sendUpdates: CONFIG.SEND_UPDATES });
      done.push(it);
    } catch (e) {
      failed.push({ title: it.ev.summary || '', when: dateLabel_(it.ev) + ' ' + timeText_(it.ev), error: errText_(e) });
    }
  });

  if (done.length) {
    saveUndo_({
      at: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm'),
      range: r.startStr + ' ~ ' + r.endStr,
      titles: uniq_(done.map(function (it) { return it.ev.summary || '(제목 없음)'; })),
      items: done.map(function (it) {
        return { c: it.calendarId, i: it.ev.id, t: it.ev.summary || '', w: dateLabel_(it.ev) + ' ' + timeText_(it.ev) };
      })
    });
  }
  console.log('삭제 ' + done.length + '건, 실패 ' + failed.length + '건 (' + r.startStr + '~' + r.endStr + ')');
  return { deleted: done.length, failed: failed, lastDelete: undoSummary_(loadUndo_()) };
}

/** 마지막 삭제 되돌리기: 삭제된 회차의 상태를 다시 confirmed 로 변경 */
function restoreLastDelete() {
  var rec = loadUndo_();
  if (!rec || !rec.items.length) throw new Error('되돌릴 삭제 기록이 없습니다.');
  var restored = 0;
  var remain = [];
  var failed = [];

  rec.items.forEach(function (it) {
    try {
      var ok;
      if (it.k === 'cut') {   // 반복 종료했던 일정 → 원래 반복 규칙으로
        ok = !!Calendar.Events.patch({ recurrence: it.r }, it.c, it.i, { sendUpdates: CONFIG.SEND_UPDATES });
      } else {                // 삭제한 회차·반복 일정 → 다시 살림
        var ev = Calendar.Events.patch({ status: 'confirmed' }, it.c, it.i, { sendUpdates: CONFIG.SEND_UPDATES });
        ok = ev && ev.status === 'confirmed';
      }
      if (ok) {
        restored++;
      } else {
        remain.push(it);
        failed.push({ title: it.t, when: it.w, error: '상태가 바뀌지 않음' });
      }
    } catch (e) {
      remain.push(it);
      failed.push({ title: it.t, when: it.w, error: errText_(e) });
    }
  });

  if (remain.length) {
    rec.items = remain;
    saveUndo_(rec);
  } else {
    clearUndo_();
  }
  console.log('복원 ' + restored + '건, 실패 ' + failed.length + '건');
  return { restored: restored, failed: failed, lastDelete: undoSummary_(loadUndo_()) };
}

// ============================================================================
//  C. 일정 검색 (콤마 = 또는, & = 그리고)
// ============================================================================

/**
 * 일정 검색 — 제목·내용·장소에서 찾음 (대소문자 무시, 부분 일치)
 *  콤마(,) = 또는(OR), &  = 그리고(AND). 예) '환급&지급, 병원' → (환급 그리고 지급) 또는 병원
 *  띄어쓰기는 구분자가 아니라 단어의 일부 ('주간 회의' 는 그 글자 그대로 찾음)
 *  구글 API 의 q 검색은 단어 단위라 "수영"으로 "자유수영"을 못 찾는 경우가 있어,
 *  기간 안 일정을 모두 읽어 직접 비교한다 (반복 일정은 회차마다 한 건).
 *  기간: 시작일 없음 → 처음 일정부터 / 종료일 없음 → 오늘 + 1년
 * @param keywords '단어1&단어2, 단어3, …'
 * @param startStr 'yyyy-MM-dd' 또는 ''
 * @param endStr   'yyyy-MM-dd' 또는 ''
 * @param calendarIds 캘린더 ID 배열
 */
function searchEvents(keywords, startStr, endStr, calendarIds) {
  var groups = parseSearch_(keywords);
  if (!groups.length) throw new Error('검색할 단어를 입력하세요.');
  var words = uniq_([].concat.apply([], groups));   // 강조 표시용 전체 단어
  if (!calendarIds || !calendarIds.length) throw new Error('캘린더를 선택하세요.');
  var re = /^\d{4}-\d{2}-\d{2}$/;
  if (startStr && !re.test(startStr)) throw new Error('시작일 형식이 올바르지 않습니다.');
  if (endStr && !re.test(endStr)) throw new Error('종료일 형식이 올바르지 않습니다.');
  var today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  var endUsed = endStr || addDays_(today, CONFIG.SEARCH_AFTER_DAYS);
  if (startStr && startStr > endUsed) throw new Error('시작일이 종료일(' + endUsed + ')보다 늦습니다.');

  var names = calendarNameMap_();
  var t0 = Date.now(), items = [], scanned = 0, firstYmd = '', partial = false;
  calendarIds.forEach(function (calId) {
    var pageToken;
    do {
      if (Date.now() - t0 > CONFIG.SEARCH_TIME_LIMIT_MS) { partial = true; return; }
      var opt = {
        singleEvents: true,
        orderBy: 'startTime',
        timeMax: dayStartIso_(addDays_(endUsed, 1)),
        maxResults: 2500,
        pageToken: pageToken,
        fields: 'items(id,status,summary,description,location,start,end,htmlLink),nextPageToken'
      };
      if (startStr) opt.timeMin = dayStartIso_(startStr);
      var res = Calendar.Events.list(calId, opt);
      (res.items || []).forEach(function (ev) {
        if (ev.status === 'cancelled' || !ev.start) return;
        scanned++;
        var ymd = ymdOf_(ev.start);
        if (!firstYmd || ymd < firstYmd) firstYmd = ymd;
        var desc = plainText_(ev.description);
        var hay = ((ev.summary || '') + '\n' + desc + '\n' + (ev.location || '')).toLowerCase();
        var hitGroups = groups.filter(function (g) {
          return g.every(function (w) { return hay.indexOf(w) >= 0; });
        });
        if (!hitGroups.length) return;
        var hit = hitGroups.map(function (g) { return g.join('&'); });
        var hitWords = uniq_([].concat.apply([], hitGroups));
        var titleLow = (ev.summary || '').toLowerCase();
        items.push({
          ymd: ymd,
          date: ymd.replace(/-/g, '.') + ' ' + dateLabel_(ev).slice(-3),   // 2026.12.21 (월)
          time: timeText_(ev),
          sort: sortKey_(ev),
          title: ev.summary || '(제목 없음)',
          desc: desc.length > CONFIG.SEARCH_DESC_MAX ? desc.substring(0, CONFIG.SEARCH_DESC_MAX) + '…' : desc,
          location: ev.location || '',
          calendarName: names[calId] || calId,
          link: ev.htmlLink || '',
          hit: hit,
          // 제목에 없는 단어가 내용 어디(3줄 뒤·1500자 뒤 포함)에 있는지 보여 줄 줄
          snips: matchLines_(desc, hitWords.filter(function (w) { return titleLow.indexOf(w) < 0; }))
        });
      });
      pageToken = res.nextPageToken;
    } while (pageToken);
  });
  items.sort(function (a, b) { return a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0; });
  return {
    words: words,
    groups: groups,
    range: { start: startStr || firstYmd || '', startAuto: !startStr, end: endUsed, endAuto: !endStr },
    scanned: scanned,
    partial: partial,
    items: items
  };
}

/**
 * 검색어 해석: '환급&지급, 병원' → [['환급','지급'], ['병원']]
 *  콤마(,·，)로 OR 묶음을 나누고, 묶음 안은 &(＆)로 AND 단어를 나눔. 앞뒤 공백 제거, 소문자.
 */
function parseSearch_(keywords) {
  var seen = {};
  return String(keywords || '').toLowerCase().split(/[,，]/).map(function (part) {
    return uniq_(part.split(/[&＆]/).map(function (w) { return w.trim(); }).filter(function (w) { return w; }));
  }).filter(function (g) {
    if (!g.length) return false;
    var key = g.slice().sort().join('&');
    if (seen[key]) return false;
    seen[key] = true;
    return true;
  });
}

/**
 * 내용에서 찾은 단어가 들어 있는 줄 (최대 3줄, 긴 줄은 단어 앞뒤만 잘라서)
 *  내용은 화면에 3줄까지만 보이고 1500자에서 잘리므로, 왜 검색됐는지 알 수 있게 따로 보여 줌
 */
function matchLines_(desc, words) {
  if (!desc || !words.length) return [];
  var out = [];
  desc.split('\n').some(function (line) {
    var low = line.toLowerCase(), pos = -1;
    words.some(function (w) { pos = low.indexOf(w); return pos >= 0; });
    if (pos < 0) return false;
    var s = line.trim();
    if (s.length > 120) {
      var from = Math.max(0, pos - 50);
      s = (from > 0 ? '…' : '') + line.substring(from, from + 120).trim() + (from + 120 < line.length ? '…' : '');
    }
    out.push(s);
    return out.length >= 3;
  });
  return out;
}

/** 일정 내용(HTML 가능) → 일반 글자 */
function plainText_(html) {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
}

// ============================================================================
//  편집기 실행용
// ============================================================================

function testEventSearch() {
  var cals = listCalendars_().map(function (c) { return c.id; });
  var res = searchEvents(CONFIG.TEST_WORDS, '', '', cals);
  console.log(res.range.start + ' ~ ' + res.range.end + ' / 확인 ' + res.scanned + '건 중 ' + res.items.length + '건' + (res.partial ? ' (시간 초과로 일부만)' : ''));
  res.items.slice(0, 30).forEach(function (it) { console.log('- ' + it.date + ' ' + it.time + ' ' + it.title + ' [' + it.hit.join(',') + ']'); });
}

function checkSetup() {
  var cals = listCalendars_();
  console.log('쓰기 가능한 캘린더 ' + cals.length + '개');
  cals.forEach(function (c) { console.log((c.primary ? '★ ' : '  ') + c.name + '  (' + c.id + ')'); });
  console.log('설정 OK → 배포 → 새 배포 → 웹 앱 으로 배포하세요.');
}

function testRoutines() {
  var list = listRoutines();
  console.log('루틴 ' + list.length + '개');
  list.forEach(function (r) {
    console.log('- [' + r.calendarName + '] ' + r.title + ' : ' + r.summary + ' (' + r.startDate + ' ~ ' + (r.endDate || '계속') + ')');
  });
}

function testSearch() {
  var cals = listCalendars_().map(function (c) { return c.id; });
  var res = searchRecurring(CONFIG.TEST_START, CONFIG.TEST_END, cals);
  console.log(res.range.start + ' ~ ' + res.range.end + ' 반복 일정 ' + res.groups.length + '종, ' + res.total + '건');
  res.groups.forEach(function (g) {
    console.log('- [' + g.calendarName + '] ' + g.title + (g.routine ? ' (루틴)' : '') + ' ' + g.lines.join(' / ') + ' ' +
      g.count + '건: ' + g.dates.join(', '));
  });
}

function showLastDelete() {
  var rec = loadUndo_();
  if (!rec) { console.log('삭제 기록 없음'); return; }
  console.log(rec.at + ' / 기간 ' + rec.range + ' / ' + rec.items.length + '건');
  rec.items.forEach(function (it) { console.log('- ' + it.t + ' ' + it.w); });
}

// ============================================================================
//  내부 함수 — 루틴
// ============================================================================

function validateRoutine_(f) {
  if (!f) throw new Error('입력값이 없습니다.');
  var re = /^\d{4}-\d{2}-\d{2}$/;
  var tm = /^\d{2}:\d{2}$/;
  var out = {
    calendarId: String(f.calendarId || ''),
    title: String(f.title || '').trim(),
    description: String(f.description || ''),
    startDate: String(f.startDate || ''),
    endDate: String(f.endDate || ''),
    days: {}
  };
  if (!out.calendarId) throw new Error('캘린더를 선택하세요.');
  if (!out.title) throw new Error('제목을 입력하세요.');
  if (!re.test(out.startDate)) throw new Error('시작날을 입력하세요.');
  if (out.endDate && !re.test(out.endDate)) throw new Error('종료날 형식이 올바르지 않습니다.');
  if (out.endDate && out.endDate < out.startDate) throw new Error('종료날이 시작날보다 빠릅니다.');
  DAY_CODES.forEach(function (c) {
    var d = f.days && f.days[c];
    if (!d) return;
    if (!tm.test(d.s || '') || !tm.test(d.e || '')) throw new Error(DAY_KO[c] + '요일 시간을 입력하세요.');
    if (d.s === d.e) throw new Error(DAY_KO[c] + '요일 시작·종료 시간이 같습니다.');
    out.days[c] = { s: d.s, e: d.e };
  });
  if (!Object.keys(out.days).length) throw new Error('요일을 하나 이상 선택하세요.');
  return out;
}

/** 같은 시간인 요일끼리 묶기 → [{s, e, codes[]}] (월요일 쪽 묶음 먼저) */
function buildSlots_(days) {
  var map = {};
  var order = [];
  DAY_CODES.forEach(function (c) {
    var d = days[c];
    if (!d) return;
    var k = d.s + '-' + d.e;
    if (!map[k]) { map[k] = { s: d.s, e: d.e, codes: [] }; order.push(k); }
    map[k].codes.push(c);
  });
  return order.map(function (k) { return map[k]; });
}

function slotText_(slot) {
  return '매주 ' + daysLabel_(slot.codes) + ' ' + slot.s + '~' + (slot.e <= slot.s ? '다음날 ' : '') + slot.e;
}

/** 묶음별로 반복 일정 생성. 하나라도 실패하면 만든 것 지우고 오류 */
function createSeries_(f, group, ver) {
  var slots = buildSlots_(f.days);
  var plans = [];
  slots.forEach(function (slot) {
    var first = null;
    for (var i = 0; i < 7; i++) {
      var d = addDays_(f.startDate, i);
      if (slot.codes.indexOf(dayCode_(d)) >= 0) { first = d; break; }
    }
    if (f.endDate && first > f.endDate) return;   // 기간 안에 해당 요일 없음
    var endDay = slot.e <= slot.s ? addDays_(first, 1) : first;
    var props = {};
    props[APP_KEY] = '1';
    props[GROUP_KEY] = group;
    props[VER_KEY] = ver;
    plans.push({
      text: slotText_(slot),
      resource: {
        summary: f.title,
        description: f.description,
        start: { dateTime: first + 'T' + slot.s + ':00', timeZone: CONFIG.TIMEZONE },
        end: { dateTime: endDay + 'T' + slot.e + ':00', timeZone: CONFIG.TIMEZONE },
        recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=' + slot.codes.join(',') + (f.endDate ? ';UNTIL=' + untilUtc_(f.endDate) : '')],
        extendedProperties: { private: props }
      }
    });
  });
  if (!plans.length) throw new Error('시작날~종료날 안에 선택한 요일이 없습니다.');

  var created = [];
  try {
    plans.forEach(function (p) {
      var ev = Calendar.Events.insert(p.resource, f.calendarId);
      created.push({ id: ev.id, text: p.text });
    });
  } catch (e) {
    created.forEach(function (c) {
      try { Calendar.Events.remove(f.calendarId, c.id); } catch (e2) { console.warn('롤백 실패: ' + c.id); }
    });
    throw new Error('등록 실패(등록된 것은 되돌림): ' + errText_(e));
  }
  return created;
}

/** 한 캘린더에서 그룹 ID의 반복 일정 원본 전부 (모든 버전) */
function getRoutineSeries_(calendarId, group) {
  var out = [];
  var pageToken;
  do {
    var res = Calendar.Events.list(calendarId, {
      privateExtendedProperty: GROUP_KEY + '=' + group,
      showDeleted: false,
      maxResults: 250,
      pageToken: pageToken,
      fields: 'items(id,summary,status,recurringEventId,recurrence,start,end),nextPageToken'
    });
    (res.items || []).forEach(function (ev) {
      if (!ev.recurringEventId && ev.recurrence && ev.status !== 'cancelled') out.push(ev);
    });
    pageToken = res.nextPageToken;
  } while (pageToken);
  return out;
}

/** 그룹의 반복 일정들 → 현재(최신 버전) 설정 */
function routineFromSeries_(list) {
  var maxVer = '';
  list.forEach(function (ev) {
    var v = getPrivateProp_(ev, VER_KEY) || '';
    if (Number(v) > Number(maxVer || 0)) maxVer = v;
  });
  var cur = list.filter(function (ev) { return (getPrivateProp_(ev, VER_KEY) || '') === maxVer; });
  if (!cur.length) return null;
  cur.sort(function (a, b) { return ymdOf_(a.start) < ymdOf_(b.start) ? -1 : 1; });

  var days = {};
  var startDate = '';
  var endDate = '';
  var noEnd = false;
  cur.forEach(function (ev) {
    if (!ev.start.dateTime) return;
    var p = rruleParts_(ev.recurrence);
    var s = hmOf_(ev.start);
    var e = hmOf_(ev.end);
    (p.BYDAY ? p.BYDAY.split(',') : [dayCode_(ymdOf_(ev.start))]).forEach(function (c) {
      c = c.slice(-2);
      if (DAY_KO[c]) days[c] = { s: s, e: e };   // 겹치면 늦게 시작한 일정이 우선
    });
    var st = ymdOf_(ev.start);
    if (!startDate || st < startDate) startDate = st;
    if (p.UNTIL) {
      var u = untilToYmd_(p.UNTIL);
      if (u > endDate) endDate = u;
    } else {
      noEnd = true;
    }
  });
  if (!Object.keys(days).length) return null;
  var f = cur[0];
  return {
    title: f.summary || '(제목 없음)',
    description: f.description || '',
    days: days,
    startDate: startDate,
    endDate: noEnd ? '' : endDate,
    summary: buildSlots_(days).map(slotText_).join(' / '),
    seriesCount: cur.length
  };
}

/** RRULE 의 UNTIL 을 lastYmd 23:59:59 로 줄인 recurrence 배열 (종일 일정은 날짜형). 이미 그 전에 끝나면 null */
function cutRecurrence_(recurrence, lastYmd, allDay) {
  var changed = false;
  var out = (recurrence || []).map(function (line) {
    if (line.indexOf('RRULE:') !== 0) return line;
    var parts = line.substring(6).split(';');
    var keep = [];
    var until = '';
    parts.forEach(function (kv) {
      var k = kv.split('=')[0];
      if (k === 'UNTIL') until = kv.split('=')[1];
      else if (k !== 'COUNT') keep.push(kv);
    });
    if (until && untilToYmd_(until) <= lastYmd) return line;
    changed = true;
    keep.push('UNTIL=' + (allDay ? lastYmd.replace(/-/g, '') : untilUtc_(lastYmd)));
    return 'RRULE:' + keep.join(';');
  });
  return changed ? out : null;
}

function eachInstance_(calendarId, eventId, opts, fn) {
  var pageToken;
  do {
    var q = { maxResults: 2500, pageToken: pageToken };
    Object.keys(opts).forEach(function (k) { q[k] = opts[k]; });
    var res = Calendar.Events.instances(calendarId, eventId, q);
    (res.items || []).forEach(fn);
    pageToken = res.nextPageToken;
  } while (pageToken);
}

// ============================================================================
//  내부 함수 — 기간 삭제·공통
// ============================================================================

/** 쓰기 권한(owner/writer) 있는 캘린더 목록, 기본 캘린더 먼저 */
function listCalendars_() {
  var items = [];
  var pageToken;
  do {
    var res = Calendar.CalendarList.list({
      minAccessRole: 'writer',
      maxResults: 250,
      pageToken: pageToken,
      fields: 'items(id,summary,summaryOverride,primary,backgroundColor),nextPageToken'
    });
    (res.items || []).forEach(function (c) {
      items.push({ id: c.id, name: c.summaryOverride || c.summary || c.id, primary: !!c.primary, color: c.backgroundColor || '' });
    });
    pageToken = res.nextPageToken;
  } while (pageToken);
  items.sort(function (a, b) { return (b.primary ? 1 : 0) - (a.primary ? 1 : 0) || a.name.localeCompare(b.name); });
  return items;
}

function calendarNameMap_() {
  var m = {};
  listCalendars_().forEach(function (c) { m[c.id] = c.name; });
  return m;
}

/**
 * 'yyyy-MM-dd' 두 개 → 조회 범위 (종료일 하루 전체 포함)
 * allowOpen 이고 종료일이 비어 있으면 open=true, 조회 창은 시작일부터 MAX_RANGE_DAYS 일
 */
function parseRange_(startStr, endStr, allowOpen) {
  var re = /^\d{4}-\d{2}-\d{2}$/;
  var open = !endStr;
  if (open && !allowOpen) throw new Error('종료일을 입력하세요.');
  if (!re.test(startStr || '')) throw new Error('시작일 형식이 올바르지 않습니다.');
  if (open) endStr = addDays_(startStr, CONFIG.MAX_RANGE_DAYS - 1);
  if (!re.test(endStr)) throw new Error('종료일 형식이 올바르지 않습니다.');
  if (startStr > endStr) throw new Error('시작일이 종료일보다 늦습니다.');
  var start = Utilities.parseDate(startStr, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  var end = Utilities.parseDate(addDays_(endStr, 1), CONFIG.TIMEZONE, 'yyyy-MM-dd');   // 종료일 다음날 00:00 (미포함)
  var days = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (days > CONFIG.MAX_RANGE_DAYS) throw new Error('기간은 최대 ' + CONFIG.MAX_RANGE_DAYS + '일까지 가능합니다.');
  return {
    open: open,
    userEnd: open ? '' : endStr,
    startStr: startStr,
    endStr: endStr,
    startMs: start.getTime(),
    endMs: end.getTime(),
    timeMin: start.toISOString(),
    timeMax: end.toISOString()
  };
}

/** 회차의 시작이 기간 안에 있는지 (삭제 기준) */
function inRange_(ev, r) {
  if (ev.start.date) return ev.start.date >= r.startStr && ev.start.date <= r.endStr;
  var t = new Date(ev.start.dateTime).getTime();
  return t >= r.startMs && t < r.endMs;
}

/**
 * 종료일 없는 삭제 계획: 반복 일정마다
 *   - 시작일 이후에 시작하는 반복 일정 → 통째로 삭제 (kind 'ser')
 *   - 그 전에 시작 → 반복 종료일(UNTIL)을 시작일 전날로 (kind 'cut', rec = 새 반복 규칙)
 * @return [{calendarId, ev(원본), kind, rec, text}]
 */
function collectCuts_(r, targets) {
  if (!targets || !targets.length) throw new Error('삭제할 반복 일정을 하나 이상 선택하세요.');
  var out = [];
  var from = Utilities.formatDate(Utilities.parseDate(r.startStr, CONFIG.TIMEZONE, 'yyyy-MM-dd'), CONFIG.TIMEZONE, 'MM/dd');
  targets.forEach(function (t) {
    var m = Calendar.Events.get(t.calendarId, t.recurringEventId, { fields: 'id,summary,status,recurrence,start,end' });
    if (!m || m.status === 'cancelled' || !m.recurrence) return;
    var desc = ruleText_(m.recurrence) + ' ' + (m.start.date ? '종일' : hmOf_(m.start) + '~' + hmOf_(m.end));
    if (ymdOf_(m.start) >= r.startStr) {
      out.push({ calendarId: t.calendarId, ev: m, kind: 'ser', text: desc + ' → 반복 일정 전체 삭제' });
    } else {
      var rec = cutRecurrence_(m.recurrence, addDays_(r.startStr, -1), !!m.start.date);
      if (rec) out.push({ calendarId: t.calendarId, ev: m, kind: 'cut', rec: rec, text: desc + ' → ' + from + '부터 모두 삭제' });
    }
  });
  return out;
}

/** 종료일 없는 삭제 실행 + 되돌리기 기록 */
function deleteFrom_(r, targets) {
  var plans = collectCuts_(r, targets);
  var done = [];
  var failed = [];
  plans.forEach(function (p) {
    try {
      if (p.kind === 'ser') Calendar.Events.remove(p.calendarId, p.ev.id, { sendUpdates: CONFIG.SEND_UPDATES });
      else Calendar.Events.patch({ recurrence: p.rec }, p.calendarId, p.ev.id, { sendUpdates: CONFIG.SEND_UPDATES });
      done.push(p);
    } catch (e) {
      failed.push({ title: p.ev.summary || '', when: p.text, error: errText_(e) });
    }
  });
  if (done.length) {
    saveUndo_({
      at: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm'),
      range: r.startStr + ' ~ (이후 모두)',
      titles: uniq_(done.map(function (p) { return p.ev.summary || '(제목 없음)'; })),
      items: done.map(function (p) {
        var it = { k: p.kind, c: p.calendarId, i: p.ev.id, t: p.ev.summary || '', w: p.text };
        if (p.kind === 'cut') it.r = p.ev.recurrence;   // 원래 반복 규칙 (되돌리기용)
        return it;
      })
    });
  }
  console.log('이후 모두 삭제: 반복 일정 ' + done.length + '개, 실패 ' + failed.length + ' (' + r.startStr + '~)');
  return { deleted: done.length, open: true, failed: failed, lastDelete: undoSummary_(loadUndo_()) };
}

/** 선택한 반복 일정들의 기간 내 회차 → [{calendarId, ev}] (날짜순) */
function collectInstances_(r, targets) {
  if (!targets || !targets.length) throw new Error('삭제할 반복 일정을 하나 이상 선택하세요.');
  var out = [];
  targets.forEach(function (t) {
    eachInstance_(t.calendarId, t.recurringEventId, { timeMin: r.timeMin, timeMax: r.timeMax, showDeleted: false,
      fields: 'items(id,summary,status,start,end),nextPageToken' }, function (ev) {
      if (ev.status !== 'cancelled' && inRange_(ev, r)) out.push({ calendarId: t.calendarId, ev: ev });
    });
  });
  out.sort(function (a, b) { return sortKey_(a.ev) < sortKey_(b.ev) ? -1 : 1; });
  return out;
}

/** 원본 반복 일정 → {ruleText, group} */
function masterInfo_(calId, recurringId) {
  try {
    var m = Calendar.Events.get(calId, recurringId, { fields: 'recurrence,extendedProperties' });
    return { ruleText: ruleText_(m.recurrence), group: getPrivateProp_(m, GROUP_KEY) || '' };
  } catch (e) {
    return { ruleText: '반복', group: '' };
  }
}

/** RRULE → '매주 월~금' 같은 간단한 한글 */
function ruleText_(recurrence) {
  var p = rruleParts_(recurrence);
  if (!p.FREQ) return '반복';
  var n = Number(p.INTERVAL || 1);
  var days = p.BYDAY ? daysLabel_(p.BYDAY.split(',').map(function (d) { return d.slice(-2); })) : '';
  switch (p.FREQ) {
    case 'DAILY':   return n > 1 ? n + '일마다' : '매일';
    case 'WEEKLY':  return (n > 1 ? n + '주마다' : '매주') + (days ? ' ' + days : '');
    case 'MONTHLY': return n > 1 ? n + '개월마다' : '매월';
    case 'YEARLY':  return n > 1 ? n + '년마다' : '매년';
    default:        return '반복';
  }
}

function rruleParts_(recurrence) {
  var rule = (recurrence || []).filter(function (s) { return s.indexOf('RRULE:') === 0; })[0];
  var p = {};
  if (!rule) return p;
  rule.substring(6).split(';').forEach(function (kv) { var a = kv.split('='); p[a[0]] = a[1]; });
  return p;
}

/** ['MO','TU','WE','TH','FR'] → '월~금', ['SA','SU'] → '토·일', ['MO','WE','FR'] → '월·수·금' */
function daysLabel_(codes) {
  var idx = codes.map(function (c) { return DAY_CODES.indexOf(c); })
    .filter(function (i) { return i >= 0; })
    .sort(function (a, b) { return a - b; });
  var parts = [];
  var i = 0;
  while (i < idx.length) {
    var j = i;
    while (j + 1 < idx.length && idx[j + 1] === idx[j] + 1) j++;
    if (j - i >= 2) parts.push(DAY_KO[DAY_CODES[idx[i]]] + '~' + DAY_KO[DAY_CODES[idx[j]]]);
    else for (var k = i; k <= j; k++) parts.push(DAY_KO[DAY_CODES[idx[k]]]);
    i = j + 1;
  }
  return parts.join('·');
}

function sortKey_(ev) { return ev.start.dateTime ? new Date(ev.start.dateTime).toISOString() : ev.start.date; }

/** '12/15(월)' */
function dateLabel_(ev) {
  var d = ev.start.date ? Utilities.parseDate(ev.start.date, CONFIG.TIMEZONE, 'yyyy-MM-dd') : new Date(ev.start.dateTime);
  var md = Utilities.formatDate(d, CONFIG.TIMEZONE, 'MM/dd');
  var dow = Number(Utilities.formatDate(d, CONFIG.TIMEZONE, 'u')) % 7;   // u: 1=월 … 7=일
  return md + '(' + DOW[dow] + ')';
}

/** '07:00~08:00' 또는 '종일' */
function timeText_(ev) {
  if (ev.start.date) return '종일';
  return hmOf_(ev.start) + '~' + hmOf_(ev.end);
}

/** 정렬용: 종일 먼저, 그다음 시작 시각 */
function sortTime_(ev) {
  return ev.start.date ? '00:00a' : hmOf_(ev.start) + 'b';
}

// ---- 날짜 계산 ----

/** {date} 또는 {dateTime} → 'yyyy-MM-dd' (Asia/Seoul) */
function ymdOf_(t) {
  if (!t) return '';
  return t.date || Utilities.formatDate(new Date(t.dateTime), CONFIG.TIMEZONE, 'yyyy-MM-dd');
}

function hmOf_(t) {
  return t.dateTime ? Utilities.formatDate(new Date(t.dateTime), CONFIG.TIMEZONE, 'HH:mm') : '';
}

/** 달력 날짜 더하기 (시간대 무관) */
function addDays_(ymd, n) {
  var a = ymd.split('-');
  return new Date(Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]) + n)).toISOString().substring(0, 10);
}

function dayCode_(ymd) {
  var a = ymd.split('-');
  return ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date(Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]))).getUTCDay()];
}

/** 해당 날짜 00:00 (Asia/Seoul) 의 ISO 문자열 */
function dayStartIso_(ymd) {
  return Utilities.parseDate(ymd, CONFIG.TIMEZONE, 'yyyy-MM-dd').toISOString();
}

/** 'yyyy-MM-dd' 23:59:59 (Asia/Seoul) → RRULE UNTIL (UTC) */
function untilUtc_(ymd) {
  var d = Utilities.parseDate(ymd + ' 23:59:59', CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  return Utilities.formatDate(d, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
}

/** RRULE UNTIL → 'yyyy-MM-dd' (Asia/Seoul) */
function untilToYmd_(u) {
  if (/^\d{8}$/.test(u)) return u.substring(0, 4) + '-' + u.substring(4, 6) + '-' + u.substring(6, 8);
  var d = Utilities.parseDate(u.replace('Z', ''), 'UTC', "yyyyMMdd'T'HHmmss");
  return Utilities.formatDate(d, CONFIG.TIMEZONE, 'yyyy-MM-dd');
}

// ---- 되돌리기 기록 (사용자 속성, 8000자씩 조각 저장) ----

function saveUndo_(rec) {
  var props = PropertiesService.getUserProperties();
  clearUndo_();
  var json = JSON.stringify(rec);
  var n = Math.ceil(json.length / UNDO_CHUNK);
  var data = {};
  data[UNDO_PREFIX + 'N'] = String(n);
  for (var i = 0; i < n; i++) data[UNDO_PREFIX + i] = json.substr(i * UNDO_CHUNK, UNDO_CHUNK);
  props.setProperties(data);
}

function loadUndo_() {
  var all = PropertiesService.getUserProperties().getProperties();
  var n = Number(all[UNDO_PREFIX + 'N'] || 0);
  if (!n) return null;
  var json = '';
  for (var i = 0; i < n; i++) json += all[UNDO_PREFIX + i] || '';
  try { return JSON.parse(json); } catch (e) { return null; }
}

function clearUndo_() {
  var props = PropertiesService.getUserProperties();
  Object.keys(props.getProperties()).forEach(function (k) {
    if (k.indexOf(UNDO_PREFIX) === 0) props.deleteProperty(k);
  });
}

function undoSummary_(rec) {
  if (!rec || !rec.items || !rec.items.length) return null;
  return { at: rec.at, range: rec.range, count: rec.items.length, titles: rec.titles || [] };
}

// ---- 공통 ----

function getPrivateProp_(ev, key) {
  return (ev && ev.extendedProperties && ev.extendedProperties.private) ? ev.extendedProperties.private[key] : undefined;
}

function uniq_(arr) {
  var seen = {};
  return arr.filter(function (x) { return seen[x] ? false : (seen[x] = true); });
}

function errText_(e) {
  return (e && e.message) ? e.message : String(e);
}

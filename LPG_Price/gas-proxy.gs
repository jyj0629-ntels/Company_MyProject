/**
 * LPG 최저가 찾기 — 오피넷 Open API 프록시 (Google Apps Script)
 *
 * [API 호출 최소화 전략]
 *  - lowest: 시도 전체 최저가 1회 호출
 *  - favs  : 오피넷에는 "여러 충전소 ID 일괄 조회" API가 없으므로,
 *            반경 조회(aroundAll.do, 최대 5km) 1회로 근처 즐겨찾기 충전소 가격을 한꺼번에 취득.
 *            → 즐겨찾기가 모두 반경 5km 안에 있으면 API 1회로 끝.
 *            좌표를 아직 모르는 충전소만 detailById.do로 1회씩 조회(이후 좌표 저장 → 다음부터 일괄 조회).
 *  - 모든 결과를 CacheService(6h) + PropertiesService(영구)에 저장 → 한도 초과 시 마지막 저장값 반환
 *
 * [엔드포인트]
 *   GET ?certkey=…&action=ping
 *   GET ?certkey=…&action=lowest&sido=01   → 시도 전체 최저가 (API 1회)
 *   GET ?certkey=…&action=favs&ids=A,B,…  → 즐겨찾기 가격 + 위경도 (일괄 조회 + 캐시)
 *   GET ?certkey=…&action=search&name=…   → 충전소 이름 검색
 *   GET ?certkey=…&action=corridor&sidos=02,03&pts=x,y;x,y
 *        → [v2] 경로 주변 충전소 (시도별 최저가 + 경로 지점별 반경 5km). 좌표는 KATEC 그대로 반환,
 *          브라우저가 WGS84로 변환. 지점 결과는 2km 격자 단위로 6시간 캐시.
 *          (즐겨찾기·집 근처 고정 충전소 위치도 pts에 함께 넣어 가격을 받음)
 *   GET ?certkey=…&action=resolve&names=A,B&ids=X,Y
 *        → [v2] 충전소 이름(정확히 일치 우선)·ID → {id,name,brand,addr,x,y(KATEC),price?}
 *          ID는 저장된 좌표(meta_)가 있으면 API 0건, 없으면 detailById 1건. 이름은 searchByName 1건.
 *   GET ?certkey=…&action=live&id=X[&fresh=1]
 *        → [v2] 충전소 1곳의 현재 LPG 가격 (detailById 1건). 같은 충전소는 10분 캐시(fresh=1이면 무시),
 *          한도 초과·실패 시 마지막 저장값(_cached). ⛽ 내 충전소 가격 클릭 팝업(🔄)에서 사용
 *   GET ?certkey=…&action=lives&ids=A,B,…
 *        → [v2] 내 충전소 여러 곳 현재 가격 (페이지 열 때 표). 10분 캐시, 5km 묶음마다 aroundAll 1건,
 *          좌표 모르는 곳만 detailById 1건씩. 최대 30곳
 *   GET  ?certkey=…&action=prefs_get                → [v2] 공용 저장값 전체 (오피넷 API 0건)
 *   POST {certkey, action:"prefs_set", key, value}   → [v2] 공용 저장값 1개 저장 (오피넷 API 0건)
 *        key: favs(⭐내 충전소) / places(자주 가는 곳) / settings(연비 등) / home(🏠 고정 충전소 위치)
 *        → PC·휴대폰 등 어느 기기에서 열어도 같은 목록 사용 (Script Properties, 9KB 단위로 나눠 저장)
 *
 * [일일 호출 상한 — v2]
 *   실제 오피넷 호출 수를 날짜별로 세어(quota_YYYYMMDD) DAILY_LIMIT 이상이면 호출하지 않고
 *   캐시/저장값만 반환. 모든 응답에 quotaUsed / quotaLimit 포함.
 *
 * [응답 공통 플래그]
 *   quota: true   → 오피넷 API 한도 초과(또는 비정상 응답)로 판단됨
 *   _cached: true → 마지막 저장값을 반환함
 */

var BASE       = "https://www.opinet.co.kr/api/";
var PROD_LPG   = "K015"; // 자동차용부탄(LPG)
var AROUND_MAX = 5000;   // aroundAll.do 최대 반경(m)
var KEY        = "";     // doGet에서 설정
var DAILY_LIMIT = 280;   // 오피넷 1일 한도(300) 보호용 상한
var CALLS       = 0;     // 이번 요청에서 실제 호출한 오피넷 API 수

// ───────────────────────────────────────────────
// 진입점
// ───────────────────────────────────────────────
function doGet(e) {
  var p = (e && e.parameter) || {};
  KEY = String(p.certkey || "");
  var out;
  try {
    var action = String(p.action || "").toLowerCase();
    if (!KEY)              out = err("인증키(certkey)가 없습니다.");
    else if (action === "ping")   out = { ok: true, ts: new Date().toISOString() };
    else if (action === "lowest") out = getLowest(String(p.sido || "01"));
    else if (action === "favs")   out = getFavs(String(p.ids || ""));
    else if (action === "search") out = getSearch(String(p.name || ""));
    else if (action === "corridor") out = getCorridor(String(p.sidos || ""), String(p.pts || ""));
    else if (action === "resolve")  out = getResolve(String(p.names || ""), String(p.ids || ""));
    else if (action === "live")     out = getLive(String(p.id || ""), String(p.fresh || "") === "1");
    else if (action === "lives")    out = getLives(String(p.ids || ""));
    else if (action === "prefs_get") out = prefsGetAll();
    else                          out = err("unknown action: " + action);
  } catch (e2) {
    out = err(String(e2 && e2.message ? e2.message : e2), isQuota(e2));
  }
  try {
    if (CALLS) quotaAdd(CALLS);
    out.quotaUsed = quotaUsed();
    out.quotaLimit = DAILY_LIMIT;
  } catch (e3) {}
  return ContentService
    .createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

// POST: 공용 저장값 저장 (본문은 text/plain JSON — 브라우저 CORS 사전요청 회피)
function doPost(e) {
  var out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (!body.certkey) out = err("인증키(certkey)가 없습니다.");
    else if (body.action === "prefs_set") out = prefsSet(String(body.key || ""), body.value);
    else out = err("unknown action: " + body.action);
  } catch (e2) {
    out = err(String(e2 && e2.message ? e2.message : e2));
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function err(msg, quota) { return quota ? { error: msg, quota: true } : { error: msg }; }

// ───────────────────────────────────────────────
// 오피넷 공통
// ───────────────────────────────────────────────
function apiUrl(endpoint, params) {
  var qs = ["out=json", "certkey=" + KEY, "code=" + KEY];
  for (var k in params) qs.push(k + "=" + encodeURIComponent(params[k]));
  return BASE + endpoint + "?" + qs.join("&");
}

function isQuota(e) { return String(e && e.message ? e.message : e).indexOf("API_QUOTA") === 0; }

// 오피넷 응답 → OIL 배열. 한도 초과/비정상 응답이면 "API_QUOTA:" 예외
function parseResponse(res) {
  var code = res.getResponseCode();
  if (code !== 200) throw new Error("API_QUOTA: HTTP " + code);
  return parseOil(res.getContentText());
}

function parseOil(text) {
  var data;
  try { data = JSON.parse(text); }
  catch (e) { throw new Error("API_QUOTA: 비정상 응답 " + String(text || "").slice(0, 80)); }
  if (!data || data.error || data.ERROR || !data.RESULT) {
    throw new Error("API_QUOTA: " + ((data && (data.error || data.ERROR)) || "RESULT 없음"));
  }
  var oil = data.RESULT.OIL;
  if (!oil) return [];
  return Array.isArray(oil) ? oil : [oil];
}

function fetchOil(endpoint, params) {
  quotaGuard(1);
  CALLS++;
  return parseResponse(UrlFetchApp.fetch(apiUrl(endpoint, params), { muteHttpExceptions: true }));
}

// ───────────────────────────────────────────────
// 일일 호출 수 (한국 날짜 기준)
// ───────────────────────────────────────────────
function quotaKey() { return "quota_" + Utilities.formatDate(new Date(), "Asia/Seoul", "yyyyMMdd"); }
function quotaUsed() { return Number(PropertiesService.getScriptProperties().getProperty(quotaKey()) || 0); }
function quotaAdd(n) {
  var props = PropertiesService.getScriptProperties();
  props.setProperty(quotaKey(), String(quotaUsed() + n));
}
// n건을 더 호출하면 상한을 넘는지 확인 → 넘으면 API_QUOTA 예외 (호출하지 않음)
function quotaGuard(n) {
  if (quotaUsed() + CALLS + n > DAILY_LIMIT) {
    throw new Error("API_QUOTA: 일일 호출 상한(" + DAILY_LIMIT + "건) 도달");
  }
}

function brandOf(r) { return r.POLL_DIV_CO || r.POLL_DIV_CD || ""; }
function addrOf(r)  { return r.NEW_ADR || r.VAN_ADR || ""; }
// 오피넷 좌표 필드는 GIS_X_COOR / GIS_Y_COOR (KATEC)
function gx(r) { return Number(r.GIS_X_COOR || r.GIS_X) || 0; }
function gy(r) { return Number(r.GIS_Y_COOR || r.GIS_Y) || 0; }

// ───────────────────────────────────────────────
// 캐시/저장소 헬퍼
//  - CacheService : 최대 6시간 (빠른 반환용)
//  - PropertiesService : 영구 (한도 초과 fallback용)
// ───────────────────────────────────────────────
var CACHE_TTL = 6 * 60 * 60; // 6시간(초)

function cacheGet(key) {
  var val = CacheService.getScriptCache().get(key);
  if (val) try { return JSON.parse(val); } catch(e) {}
  return null;
}

function cachePut(key, obj) {
  try {
    obj.savedAt = new Date().toISOString();
    var str = JSON.stringify(obj);
    CacheService.getScriptCache().put(key, str, CACHE_TTL);
    PropertiesService.getScriptProperties().setProperty(key, str); // 영구 백업
  } catch(e) {}
}

function persistGet(key) {
  var val = PropertiesService.getScriptProperties().getProperty(key);
  if (val) try {
    var obj = JSON.parse(val);
    obj._cached = true; // 저장값에서 반환됨 표시
    return obj;
  } catch(e) {}
  return null;
}

// 충전소 메타(KATEC 좌표/이름/상표/주소) 영구 저장 — 일괄 반경 조회에 사용
function metaGetAll(ids) {
  var props = PropertiesService.getScriptProperties();
  var out = {};
  ids.forEach(function(id) {
    var v = props.getProperty("meta_" + id);
    if (v) try { out[id] = JSON.parse(v); } catch(e) {}
  });
  return out;
}

function metaPutMany(list) {
  var obj = {};
  list.forEach(function(s) {
    var id = s.UNI_ID;
    if (!id || !gx(s) || !gy(s)) return;
    obj["meta_" + id] = JSON.stringify({
      x: gx(s), y: gy(s), name: s.OS_NM || "", brand: brandOf(s), addr: addrOf(s)
    });
  });
  try { if (Object.keys(obj).length) PropertiesService.getScriptProperties().setProperties(obj, false); } catch(e) {}
}

// ───────────────────────────────────────────────
// action=lowest : 시도 전체 최저가 — API 1회
// ───────────────────────────────────────────────
function getLowest(sido) {
  var cacheKey = "lowest_" + sido;

  var cached = cacheGet(cacheKey);
  if (cached) return cached;

  var oil;
  try {
    oil = fetchOil("lowTop10.do", { prodcd: PROD_LPG, area: sido, cnt: 1000 });
  } catch(e) {
    var fb = persistGet(cacheKey);
    if (fb) { fb.quota = isQuota(e); return fb; }
    return err("구별 최저가 조회 실패: " + e.message, isQuota(e));
  }

  if (!oil.length) {
    var fb2 = persistGet(cacheKey);
    if (fb2) { fb2.quota = true; return fb2; }
    return err("조회 결과가 없습니다. 오피넷 인증키 또는 API 한도를 확인하세요.", true);
  }

  metaPutMany(oil);

  // 구별 최저가 그루핑 (AREA_CD 기준)
  var areaMap = {};
  oil.forEach(function(s) {
    var cd = s.AREA_CD || "";
    if (!areaMap[cd] || Number(s.PRICE) < areaMap[cd].station.price) {
      var coords = katecToWgs84(gx(s), gy(s));
      areaMap[cd] = {
        areaCd: cd,
        areaNm: s.AREA_NM || cd,
        station: {
          id: s.UNI_ID,
          name: s.OS_NM || "",
          brand: brandOf(s),
          price: Number(s.PRICE) || 0,
          addr: addrOf(s),
          lat: coords ? coords.lat : null,
          lng: coords ? coords.lng : null
        }
      };
    }
  });

  var rows = Object.keys(areaMap)
    .sort(function(a, b) { return a < b ? -1 : 1; })
    .map(function(k) { return areaMap[k]; });

  var result = { sido: sido, updated: new Date().toISOString(), apiCalls: 1, rows: rows };
  cachePut(cacheKey, result);
  return result;
}

// ───────────────────────────────────────────────
// action=favs : 즐겨찾기 가격 + 위경도 — 일괄 조회
// ───────────────────────────────────────────────

// 좌표를 아는 충전소들을 반경 5km 그룹으로 묶음 → 그룹당 aroundAll 1회
function clusterIds(ids, metas) {
  var left = ids.slice(), groups = [];
  var R = AROUND_MAX - 100; // 경계 여유
  while (left.length) {
    var seed = metas[left[0]];
    var g = { x: seed.x, y: seed.y, ids: [] }, rest = [];
    left.forEach(function(id) {
      var m = metas[id];
      var d = Math.sqrt(Math.pow(m.x - seed.x, 2) + Math.pow(m.y - seed.y, 2));
      if (d <= R) g.ids.push(id); else rest.push(id);
    });
    groups.push(g);
    left = rest;
  }
  return groups;
}

function makeRow(id, s, meta, price, tradeDt) {
  meta = meta || {};
  var x = gx(s) || meta.x, y = gy(s) || meta.y;
  var coords = katecToWgs84(x, y);
  return {
    id: id,
    name: s.OS_NM || meta.name || "",
    brand: brandOf(s) || meta.brand || "",
    price: price,
    tradeDt: tradeDt || "",
    addr: addrOf(s) || meta.addr || "",
    lat: coords ? coords.lat : null,
    lng: coords ? coords.lng : null,
    error: price > 0 ? null : "LPG 가격 정보 없음"
  };
}

function getFavs(idsCsv) {
  var ids = idsCsv.split(",").map(function(s) { return s.trim(); }).filter(String);
  if (!ids.length) return { rows: [] };
  if (ids.length > 30) ids = ids.slice(0, 30);

  var rowMap = {}, toFetch = [];
  ids.forEach(function(id) {
    var c = cacheGet("fav_" + id);
    if (c) rowMap[id] = c; else toFetch.push(id);
  });

  var apiCalls = 0, quota = false, anyFallback = false;

  if (toFetch.length) {
    var metas = metaGetAll(toFetch);
    var withGeo = toFetch.filter(function(id) { return metas[id] && metas[id].x && metas[id].y; });
    var fresh = {};

    try {
      // 1) 반경 일괄 조회 — 그룹당 API 1회
      clusterIds(withGeo, metas).forEach(function(g) {
        apiCalls++;
        var want = {};
        g.ids.forEach(function(id) { want[id] = true; });
        var oil = fetchOil("aroundAll.do", {
          x: Math.round(g.x), y: Math.round(g.y), radius: AROUND_MAX, prodcd: PROD_LPG, sort: 1
        });
        oil.forEach(function(s) {
          if (want[s.UNI_ID]) fresh[s.UNI_ID] = makeRow(s.UNI_ID, s, metas[s.UNI_ID], Number(s.PRICE) || 0, "");
        });
      });

      // 2) 좌표를 모르거나 반경 조회에서 빠진 충전소만 상세 조회 (최초 1회, 이후 좌표 저장)
      var rest = toFetch.filter(function(id) { return !fresh[id]; });
      if (rest.length) {
        quotaGuard(rest.length);
        CALLS += rest.length;
        apiCalls += rest.length;
        var responses = UrlFetchApp.fetchAll(rest.map(function(id) {
          return { url: apiUrl("detailById.do", { id: id }), muteHttpExceptions: true };
        }));
        var details = [];
        rest.forEach(function(id, i) {
          var oil;
          try { oil = parseResponse(responses[i]); }
          catch(e2) { if (isQuota(e2)) quota = true; return; }
          var s = oil[0];
          if (!s) return;
          details.push(s);
          var price = 0, tradeDt = "";
          var prices = s.OIL_PRICE ? (Array.isArray(s.OIL_PRICE) ? s.OIL_PRICE : [s.OIL_PRICE]) : [];
          for (var j = 0; j < prices.length; j++) {
            if (prices[j].PRODCD === PROD_LPG) {
              price = Number(prices[j].PRICE) || 0;
              tradeDt = String(prices[j].TRADE_DT || "");
              break;
            }
          }
          fresh[id] = makeRow(id, s, metas[id], price, tradeDt);
        });
        metaPutMany(details);
      }
    } catch(e) {
      if (isQuota(e)) quota = true;
    }

    // 3) 새 값 저장, 실패한 건 마지막 저장값으로 대체
    toFetch.forEach(function(id) {
      if (fresh[id]) {
        cachePut("fav_" + id, fresh[id]);
        rowMap[id] = fresh[id];
        return;
      }
      var fb = persistGet("fav_" + id);
      if (fb) { rowMap[id] = fb; anyFallback = true; return; }
      var m = metas[id] || {};
      rowMap[id] = {
        id: id, name: m.name || "", brand: m.brand || "", addr: m.addr || "",
        error: quota ? "API 한도 초과 — 저장된 가격 없음" : "조회 실패 (코드 확인)"
      };
    });
    // 이미 확인된(좌표 저장된) 충전소까지 전부 비어 있으면 한도 초과로 간주
    if (withGeo.length && !Object.keys(fresh).length) quota = true;
  }

  return {
    updated: new Date().toISOString(),
    apiCalls: apiCalls,
    quota: quota,
    _cached: anyFallback,
    rows: ids.map(function(id) { return rowMap[id] || { id: id, error: "결과 없음" }; })
  };
}

// ───────────────────────────────────────────────
// action=search : 충전소 이름 검색
// ───────────────────────────────────────────────
function getSearch(name) {
  name = String(name || "").trim();
  if (!name) return { rows: [] };
  var list;
  try { list = fetchOil("searchByName.do", { osnm: name }); }
  catch(e) { return err("검색 실패: " + e.message, isQuota(e)); }

  var lpg = list.filter(function(s) { return s.LPG_YN === "Y" || s.LPG_YN === "C"; }).slice(0, 20);
  metaPutMany(lpg); // 좌표 저장 → 즐겨찾기 추가 시 상세 조회 없이 반경 일괄 조회 가능

  var rows = lpg.map(function(s) {
    return { id: s.UNI_ID, name: s.OS_NM || "", brand: brandOf(s), addr: addrOf(s), lpgYn: s.LPG_YN,
             x: Math.round(gx(s)), y: Math.round(gy(s)) };
  });
  return { updated: new Date().toISOString(), total: list.length, rows: rows };
}

// ───────────────────────────────────────────────
// action=corridor : [v2] 경로 주변 충전소
//   sidos : 경로가 지나는(근처) 시도코드 CSV → 시도별 최저가 목록 (6h 캐시 + 영구 저장)
//   pts   : 경로 위 지점 KATEC 좌표 "x,y;x,y" → 지점마다 반경 5km 조회 (2km 격자, 6h 캐시)
//   반환 좌표는 KATEC(x,y). 브라우저에서 proj4로 WGS84 변환(데이텀 보정 포함).
// ───────────────────────────────────────────────
var GRID_M = 2000;

function slimStation(s) {
  return { id: s.UNI_ID, name: s.OS_NM || "", brand: brandOf(s), addr: addrOf(s),
           price: Number(s.PRICE) || 0, x: Math.round(gx(s)), y: Math.round(gy(s)) };
}

function getCorridor(sidosCsv, ptsStr) {
  var sidos = sidosCsv.split(",").map(function (v) { return v.trim(); }).filter(String).slice(0, 10);
  var pts = ptsStr.split(";").map(function (v) {
    var a = v.split(",");
    return { x: Number(a[0]), y: Number(a[1]) };
  }).filter(function (p) { return p.x > 0 && p.y > 0; }).slice(0, 60);

  var map = {}, apiCalls = 0, cacheHits = 0, quota = false, stale = false, failed = 0;
  function add(list, src) {
    (list || []).forEach(function (st) {
      if (!st.id || !(st.price > 0) || !st.x || !st.y) return;
      if (!map[st.id]) { st.src = src; map[st.id] = st; }
    });
  }

  // 1) 시도별 최저가
  sidos.forEach(function (sd) {
    var key = "ctop_" + sd;
    var c = cacheGet(key);
    if (c) { cacheHits++; add(c.rows, "sido"); return; }
    try {
      var oil = fetchOil("lowTop10.do", { prodcd: PROD_LPG, area: sd, cnt: 1000 });
      apiCalls++;
      var rows = oil.map(slimStation).filter(function (r) { return r.price > 0 && r.x && r.y; })
        .sort(function (a, b) { return a.price - b.price; }).slice(0, 150);
      cachePut(key, { rows: rows });
      add(rows, "sido");
    } catch (e) {
      if (isQuota(e)) quota = true;
      var fb = persistGet(key);
      if (fb) { stale = true; add(fb.rows, "sido"); } else failed++;
    }
  });

  // 2) 경로 지점별 반경 5km (2km 격자로 묶어 캐시 재사용)
  var cache = CacheService.getScriptCache(), seen = {};
  pts.forEach(function (p) {
    var gxk = Math.round(p.x / GRID_M), gyk = Math.round(p.y / GRID_M);
    var key = "car_" + gxk + "_" + gyk;
    if (seen[key]) return;
    seen[key] = true;
    var v = cache.get(key);
    if (v) { try { cacheHits++; add(JSON.parse(v), "around"); return; } catch (e0) {} }
    try {
      var oil = fetchOil("aroundAll.do", { x: gxk * GRID_M, y: gyk * GRID_M, radius: AROUND_MAX, prodcd: PROD_LPG, sort: 1 });
      apiCalls++;
      var rows = oil.map(slimStation).filter(function (r) { return r.price > 0 && r.x && r.y; });
      try { cache.put(key, JSON.stringify(rows), CACHE_TTL); } catch (e1) {}
      add(rows, "around");
    } catch (e) {
      if (isQuota(e)) quota = true; else failed++;
    }
  });

  var stations = Object.keys(map).map(function (k) { return map[k]; });
  return {
    updated: new Date().toISOString(),
    apiCalls: apiCalls, cacheHits: cacheHits,
    quota: quota, _cached: stale, failed: failed,
    stations: stations
  };
}

// ───────────────────────────────────────────────
// [v2] 공용 저장 (기기·브라우저 공통) — Script Properties
//   값 1개가 9KB를 넘을 수 있어 8,000자 단위로 나눠 저장: pref_<key>_n(조각 수), pref_<key>_0..
// ───────────────────────────────────────────────
var PREF_KEYS = ["favs", "places", "settings", "home"];
var PREF_CHUNK = 8000;

function prefsGetAll() {
  var props = PropertiesService.getScriptProperties();
  var prefs = {}, updated = {};
  PREF_KEYS.forEach(function (k) {
    var n = Number(props.getProperty("pref_" + k + "_n") || 0);
    if (!n) return;
    var str = "";
    for (var i = 0; i < n; i++) str += props.getProperty("pref_" + k + "_" + i) || "";
    try { prefs[k] = JSON.parse(str); } catch (e) {}
    updated[k] = props.getProperty("pref_" + k + "_at") || "";
  });
  return { prefs: prefs, updated: updated };
}

function prefsSet(key, value) {
  if (PREF_KEYS.indexOf(key) < 0) return err("저장할 수 없는 항목: " + key);
  var str = JSON.stringify(value == null ? null : value);
  if (str.length > PREF_CHUNK * 20) return err("저장값이 너무 큽니다 (" + str.length + "자)");
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var props = PropertiesService.getScriptProperties();
    var oldN = Number(props.getProperty("pref_" + key + "_n") || 0);
    var obj = {}, n = Math.max(1, Math.ceil(str.length / PREF_CHUNK));
    for (var i = 0; i < n; i++) obj["pref_" + key + "_" + i] = str.substr(i * PREF_CHUNK, PREF_CHUNK);
    obj["pref_" + key + "_n"] = String(n);
    var at = new Date().toISOString();
    obj["pref_" + key + "_at"] = at;
    props.setProperties(obj, false);
    for (var j = n; j < oldN; j++) props.deleteProperty("pref_" + key + "_" + j);
    return { ok: true, key: key, updated: at };
  } finally {
    lock.releaseLock();
  }
}

// ───────────────────────────────────────────────
// action=resolve : [v2] 충전소 이름·ID → 좌표(KATEC)
// ───────────────────────────────────────────────
function getResolve(namesCsv, idsCsv) {
  var names = namesCsv.split(",").map(function (v) { return v.trim(); }).filter(String).slice(0, 10);
  var ids = idsCsv.split(",").map(function (v) { return v.trim(); }).filter(String).slice(0, 30);
  var rows = [], missing = [], quota = false;

  names.forEach(function (nm) {
    var key = "rsn_" + nm;
    var c = cacheGet(key) || persistGet(key);
    if (c && c.row) { rows.push(c.row); return; }
    try {
      var list = fetchOil("searchByName.do", { osnm: nm }).filter(function (s) { return s.LPG_YN === "Y" || s.LPG_YN === "C"; });
      metaPutMany(list);
      var exact = list.filter(function (s) { return (s.OS_NM || "").replace(/\s/g, "") === nm.replace(/\s/g, ""); });
      var s = exact[0] || list[0];
      if (!s) { missing.push(nm); return; }
      var row = slimStation(s); row.query = nm;
      cachePut(key, { row: row });
      rows.push(row);
    } catch (e) { if (isQuota(e)) quota = true; missing.push(nm); }
  });

  var metas = metaGetAll(ids), need = [];
  ids.forEach(function (id) {
    var m = metas[id];
    if (m && m.x && m.y) rows.push({ id: id, name: m.name, brand: m.brand, addr: m.addr, price: 0, x: Math.round(m.x), y: Math.round(m.y) });
    else need.push(id);
  });
  need.forEach(function (id) {
    try {
      var s = fetchOil("detailById.do", { id: id })[0];
      if (!s) { missing.push(id); return; }
      metaPutMany([s]);
      var row = slimStation(s);
      var prices = s.OIL_PRICE ? (Array.isArray(s.OIL_PRICE) ? s.OIL_PRICE : [s.OIL_PRICE]) : [];
      prices.forEach(function (pp) { if (pp.PRODCD === PROD_LPG) row.price = Number(pp.PRICE) || 0; });
      rows.push(row);
    } catch (e) { if (isQuota(e)) quota = true; missing.push(id); }
  });

  return { updated: new Date().toISOString(), rows: rows, missing: missing, quota: quota };
}

// ───────────────────────────────────────────────
// action=live : [v2] 충전소 1곳 현재 가격 (내 충전소 칩 클릭 팝업)
//   detailById.do 1건. 같은 충전소 연속 클릭으로 한도를 쓰지 않도록 10분 캐시(fresh=1이면 무시).
//   실패·한도 초과 시 마지막 저장값(PropertiesService live_<id>)을 _cached로 반환.
// ───────────────────────────────────────────────
var LIVE_TTL = 10 * 60; // 10분(초)

function getLive(id, fresh) {
  id = String(id || "").trim();
  if (!/^[A-Za-z0-9]+$/.test(id)) return err("충전소 ID가 올바르지 않습니다.");
  var key = "live_" + id;
  if (!fresh) {
    var c = CacheService.getScriptCache().get(key);
    if (c) try { var o = JSON.parse(c); o.fromCache = true; return o; } catch (e0) {}
  }
  try {
    var s = fetchOil("detailById.do", { id: id })[0];
    if (!s) return err("오피넷에서 충전소를 찾지 못했습니다 (" + id + ")");
    metaPutMany([s]);
    var row = liveFromDetail(s);
    livePut(id, row);
    return row;
  } catch (e) {
    var fb = persistGet(key);
    if (fb) { fb.quota = isQuota(e); fb.note = String(e.message || e); return fb; }
    return err("가격 조회 실패: " + (e.message || e), isQuota(e));
  }
}

// ───────────────────────────────────────────────
// action=lives : [v2] 내 충전소 여러 곳 현재 가격 (페이지 열 때 ⛽ 내 충전소 표)
//   1) 10분 캐시(live_<id>)에 있으면 0건
//   2) 좌표를 아는 곳은 반경 5km 묶음마다 aroundAll.do 1건 (가까운 충전소끼리 한 번에)
//   3) 나머지만 detailById.do 1건씩
//   실패·한도 초과 시 마지막 저장값(_cached). 전화·가격 기준일은 detailById로 받은 적이 있으면 이어서 표시
// ───────────────────────────────────────────────
function liveFromDetail(s) {
  var row = slimStation(s);
  row.price = 0; row.tradeDt = ""; row.tradeTm = "";
  var prices = s.OIL_PRICE ? (Array.isArray(s.OIL_PRICE) ? s.OIL_PRICE : [s.OIL_PRICE]) : [];
  prices.forEach(function (pp) {
    if (pp.PRODCD === PROD_LPG) { row.price = Number(pp.PRICE) || 0; row.tradeDt = String(pp.TRADE_DT || ""); row.tradeTm = String(pp.TRADE_TM || ""); }
  });
  row.tel = s.TEL || "";
  return row;
}

function livePut(id, row) {
  row.fetchedAt = new Date().toISOString();
  var str = JSON.stringify(row);
  try { CacheService.getScriptCache().put("live_" + id, str, LIVE_TTL); } catch (e1) {}
  try { PropertiesService.getScriptProperties().setProperty("live_" + id, str); } catch (e2) {}
}

function getLives(idsCsv) {
  var ids = idsCsv.split(",").map(function (v) { return v.trim(); })
    .filter(function (v) { return /^[A-Za-z0-9]+$/.test(v); }).slice(0, 30);
  var cache = CacheService.getScriptCache(), out = {}, need = [], quota = false, apiCalls = 0;
  ids.forEach(function (id) {
    var c = cache.get("live_" + id);
    if (c) try { var o = JSON.parse(c); o.fromCache = true; out[id] = o; return; } catch (e0) {}
    need.push(id);
  });

  if (need.length) {
    var metas = metaGetAll(need);
    var withGeo = need.filter(function (id) { return metas[id] && metas[id].x && metas[id].y; });
    try {
      clusterIds(withGeo, metas).forEach(function (g) {
        var want = {};
        g.ids.forEach(function (id) { want[id] = true; });
        var oil = fetchOil("aroundAll.do", { x: Math.round(g.x), y: Math.round(g.y), radius: AROUND_MAX, prodcd: PROD_LPG, sort: 1 });
        apiCalls++;
        oil.forEach(function (s) {
          if (!want[s.UNI_ID]) return;
          var row = slimStation(s);
          var prev = persistGet("live_" + s.UNI_ID) || {};   // 전화번호는 이전 상세 조회값 유지
          row.tel = prev.tel || "";
          row.tradeDt = ""; row.tradeTm = "";
          livePut(s.UNI_ID, row);
          out[s.UNI_ID] = row;
        });
      });
      var rest = need.filter(function (id) { return !out[id]; });
      rest.forEach(function (id) {
        var s = fetchOil("detailById.do", { id: id })[0];
        apiCalls++;
        if (!s) return;
        metaPutMany([s]);
        var row = liveFromDetail(s);
        livePut(id, row);
        out[id] = row;
      });
    } catch (e) {
      if (isQuota(e)) quota = true;
    }
    need.forEach(function (id) {
      if (out[id]) return;
      var fb = persistGet("live_" + id);
      if (fb) out[id] = fb;
    });
  }

  return { updated: new Date().toISOString(), apiCalls: apiCalls, quota: quota,
           rows: ids.map(function (id) { return out[id] || { id: id, error: "가격 조회 실패" }; }) };
}

// ───────────────────────────────────────────────
// KATEC(TM) → WGS84 좌표 변환
// ───────────────────────────────────────────────
function katecToWgs84(gisX, gisY) {
  try {
    var x = Number(gisX), y = Number(gisY);
    if (!x || !y) return null;
    var a = 6378137.0, f = 1 / 298.257223563, e2 = 2 * f - f * f;
    var lon0 = 128.0 * Math.PI / 180.0, lat0 = 38.0 * Math.PI / 180.0;
    var k0 = 0.9999, dx = 400000, dy = 600000;
    var xx = x - dx, yy = y - dy;
    var e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    var M0 = a * ((1 - e2/4 - 3*e2*e2/64 - 5*e2*e2*e2/256)*lat0
            - (3*e2/8 + 3*e2*e2/32 + 45*e2*e2*e2/1024)*Math.sin(2*lat0)
            + (15*e2*e2/256 + 45*e2*e2*e2/1024)*Math.sin(4*lat0)
            - (35*e2*e2*e2/3072)*Math.sin(6*lat0));
    var M = M0 + yy / k0;
    var mu = M / (a * (1 - e2/4 - 3*e2*e2/64 - 5*e2*e2*e2/256));
    var phi1 = mu + (3*e1/2 - 27*e1*e1*e1/32)*Math.sin(2*mu)
              + (21*e1*e1/16 - 55*e1*e1*e1*e1/32)*Math.sin(4*mu)
              + (151*e1*e1*e1/96)*Math.sin(6*mu)
              + (1097*e1*e1*e1*e1/512)*Math.sin(8*mu);
    var N1 = a / Math.sqrt(1 - e2*Math.sin(phi1)*Math.sin(phi1));
    var T1 = Math.tan(phi1)*Math.tan(phi1);
    var C1 = e2/(1-e2)*Math.cos(phi1)*Math.cos(phi1);
    var R1 = a*(1-e2) / Math.pow(1 - e2*Math.sin(phi1)*Math.sin(phi1), 1.5);
    var D = xx / (N1 * k0);
    var lat = phi1 - (N1*Math.tan(phi1)/R1) * (D*D/2
            - (5+3*T1+10*C1-4*C1*C1-9*e2/(1-e2))*D*D*D*D/24
            + (61+90*T1+298*C1+45*T1*T1-252*e2/(1-e2)-3*C1*C1)*D*D*D*D*D*D/720);
    var lon = lon0 + (D - (1+2*T1+C1)*D*D*D/6
            + (5-2*C1+28*T1-3*C1*C1+8*e2/(1-e2)+24*T1*T1)*D*D*D*D*D/120) / Math.cos(phi1);
    return {
      lat: Math.round(lat * 180/Math.PI * 1e6) / 1e6,
      lng: Math.round(lon * 180/Math.PI * 1e6) / 1e6
    };
  } catch(e) { return null; }
}

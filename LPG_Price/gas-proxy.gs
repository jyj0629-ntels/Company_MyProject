/**
 * LPG 최저가 찾기 — 오피넷 Open API 프록시 (Google Apps Script)
 *
 * [API 호출 최소화 전략]
 *  - lowest: 구별 개별 호출(N회) → 시도 전체 최저가 1회 호출로 교체
 *  - favs: 충전소별 개별 호출(N회) 유지하되 CacheService(6h)로 중복 절약
 *  - 모든 결과를 PropertiesService에 영구 저장 → API 한도 초과 시 캐시 반환
 *
 * [엔드포인트]
 *   GET ?certkey=…&action=ping
 *   GET ?certkey=…&action=lowest&sido=01   → 시도 전체 최저가 (API 1회)
 *   GET ?certkey=…&action=favs&ids=A,B,…  → 즐겨찾기 가격 + 위경도 (캐시 적용)
 *   GET ?certkey=…&action=search&name=…   → 충전소 이름 검색
 */

var BASE     = "https://www.opinet.co.kr/api/";
var PROD_LPG = "K015"; // 자동차용부탄(LPG)
var KEY      = "";     // doGet에서 설정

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
    else                          out = err("unknown action: " + action);
  } catch (e2) {
    out = err(String(e2 && e2.message ? e2.message : e2));
  }
  return ContentService
    .createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function err(msg) { return { error: msg }; }

// ───────────────────────────────────────────────
// 오피넷 공통
// ───────────────────────────────────────────────
function apiUrl(endpoint, params) {
  var qs = ["out=json", "certkey=" + KEY, "code=" + KEY];
  for (var k in params) qs.push(k + "=" + encodeURIComponent(params[k]));
  return BASE + endpoint + "?" + qs.join("&");
}

function parseOil(text) {
  try {
    var data = JSON.parse(text);
    // 오피넷 한도 초과 시 {"RESULT":{"OIL":null}} 또는 {"error":"…"} 형태
    if (data && data.error) throw new Error("API_QUOTA: " + data.error);
    var oil = data && data.RESULT && data.RESULT.OIL;
    if (!oil) return [];
    return Array.isArray(oil) ? oil : [oil];
  } catch (e) {
    if (String(e.message).indexOf("API_QUOTA") === 0) throw e;
    return [];
  }
}

function brandOf(r) { return r.POLL_DIV_CO || r.POLL_DIV_CD || ""; }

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
    var str = JSON.stringify(obj);
    CacheService.getScriptCache().put(key, str, CACHE_TTL);
    PropertiesService.getScriptProperties().setProperty(key, str); // 영구 백업
  } catch(e) {}
}

function persistGet(key) {
  var val = PropertiesService.getScriptProperties().getProperty(key);
  if (val) try {
    var obj = JSON.parse(val);
    obj._cached = true; // 캐시에서 반환됨 표시
    return obj;
  } catch(e) {}
  return null;
}

// ───────────────────────────────────────────────
// action=lowest : 시도 전체 최저가 — API 최소 1회
// ───────────────────────────────────────────────
function getLowest(sido) {
  var cacheKey = "lowest_" + sido;

  // 1) 캐시 우선
  var cached = cacheGet(cacheKey);
  if (cached) return cached;

  // 2) 시도 전체 lowTop10 — 1회 API 호출로 모든 충전소 최저가 취득
  //    cnt=1000 으로 최대한 많이 받은 뒤 구별로 그루핑
  var oil;
  try {
    var res = UrlFetchApp.fetch(
      apiUrl("lowTop10.do", { prodcd: PROD_LPG, area: sido, cnt: 1000 }),
      { muteHttpExceptions: true }
    );
    oil = parseOil(res.getContentText());
  } catch(e) {
    // API 한도 초과
    if (String(e.message).indexOf("API_QUOTA") === 0) {
      var fb = persistGet(cacheKey);
      if (fb) return fb;
    }
    return err("구별 최저가 조회 실패: " + e.message);
  }

  if (!oil.length) {
    var fb2 = persistGet(cacheKey);
    if (fb2) return fb2;
    return err("조회 결과가 없습니다. 오피넷 인증키를 확인하세요.");
  }

  // 구별 최저가 그루핑 (AREA_CD 기준)
  var areaMap = {}; // { AREA_CD: { areaCd, areaNm, station } }
  oil.forEach(function(s) {
    var cd = s.AREA_CD || "";
    if (!areaMap[cd] || Number(s.PRICE) < areaMap[cd].station.price) {
      var coords = katecToWgs84(s.GIS_X, s.GIS_Y);
      areaMap[cd] = {
        areaCd: cd,
        areaNm: s.AREA_NM || cd,
        station: {
          id: s.UNI_ID,
          name: s.OS_NM || "",
          brand: brandOf(s),
          price: Number(s.PRICE) || 0,
          addr: s.NEW_ADR || s.VAN_ADR || "",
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
// action=favs : 즐겨찾기 가격 + 위경도 (캐시 적용)
// ───────────────────────────────────────────────
function getFavs(idsCsv) {
  var ids = idsCsv.split(",").map(function(s) { return s.trim(); }).filter(String);
  if (!ids.length) return { rows: [] };
  if (ids.length > 30) ids = ids.slice(0, 30);

  var rows = [];
  var toFetch = []; // 캐시 미스된 ID만 실제 API 호출

  // 캐시 확인
  ids.forEach(function(id) {
    var c = cacheGet("fav_" + id);
    if (c) rows.push(c);
    else toFetch.push(id);
  });

  // 캐시 미스 ID만 병렬 호출
  if (toFetch.length) {
    var reqs = toFetch.map(function(id) {
      return { url: apiUrl("detailById.do", { id: id }), muteHttpExceptions: true };
    });

    var responses;
    try {
      responses = UrlFetchApp.fetchAll(reqs);
    } catch(e) {
      // 네트워크 오류 — 가능한 것만 fallback
      toFetch.forEach(function(id) {
        var fb = persistGet("fav_" + id);
        rows.push(fb || { id: id, error: "조회 실패" });
      });
      return buildFavsResult(rows, ids, true);
    }

    toFetch.forEach(function(id, i) {
      var text = responses[i].getContentText();
      var oil;
      try { oil = parseOil(text); } catch(e2) {
        // API 한도 초과 → 영구 저장값 사용
        var fb = persistGet("fav_" + id);
        rows.push(fb || { id: id, error: "API 한도 초과 — 마지막 저장값 없음", _cached: true });
        return;
      }

      var s = oil[0];
      if (!s) { rows.push({ id: id, error: "조회 실패 (코드 확인)" }); return; }

      var price = 0, tradeDt = "";
      var prices = s.OIL_PRICE ? (Array.isArray(s.OIL_PRICE) ? s.OIL_PRICE : [s.OIL_PRICE]) : [];
      for (var j = 0; j < prices.length; j++) {
        if (prices[j].PRODCD === PROD_LPG) {
          price = Number(prices[j].PRICE) || 0;
          tradeDt = String(prices[j].TRADE_DT || "");
          break;
        }
      }
      var coords = katecToWgs84(s.GIS_X, s.GIS_Y);
      var row = {
        id: id, name: s.OS_NM || "", brand: brandOf(s),
        price: price, tradeDt: tradeDt,
        addr: s.NEW_ADR || s.VAN_ADR || "",
        lat: coords ? coords.lat : null,
        lng: coords ? coords.lng : null,
        error: price > 0 ? null : "LPG 가격 정보 없음"
      };
      cachePut("fav_" + id, row);
      rows.push(row);
    });
  }

  return buildFavsResult(rows, ids, false);
}

function buildFavsResult(rows, ids, wasCached) {
  // 원래 순서 복원
  var map = {};
  rows.forEach(function(r) { map[r.id] = r; });
  var ordered = ids.map(function(id) { return map[id] || { id: id, error: "결과 없음" }; });
  return {
    updated: new Date().toISOString(),
    _cached: wasCached,
    rows: ordered
  };
}

// ───────────────────────────────────────────────
// action=search : 충전소 이름 검색
// ───────────────────────────────────────────────
function getSearch(name) {
  name = String(name || "").trim();
  if (!name) return { rows: [] };
  var res = UrlFetchApp.fetch(apiUrl("searchByName.do", { osnm: name }), { muteHttpExceptions: true });
  var list;
  try { list = parseOil(res.getContentText()); } catch(e) { return err("검색 실패: " + e.message); }

  var rows = list
    .filter(function(s) { return s.LPG_YN === "Y" || s.LPG_YN === "C"; })
    .slice(0, 20)
    .map(function(s) {
      return { id: s.UNI_ID, name: s.OS_NM || "", brand: brandOf(s), addr: s.NEW_ADR || s.VAN_ADR || "", lpgYn: s.LPG_YN };
    });
  return { updated: new Date().toISOString(), total: list.length, rows: rows };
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

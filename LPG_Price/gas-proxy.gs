/**
 * LPG 최저가 찾기 — 오피넷 Open API 프록시 (Google Apps Script)
 *
 * [설정 방법]
 * 1. https://script.new 로 새 Apps Script 프로젝트 생성 후 이 파일 내용 전체 붙여넣기
 * 2. 배포 → 새 배포 → 유형: 웹 앱 → 실행: 나 / 액세스: 모든 사용자 → 배포
 * 3. 웹 앱 URL(…/exec)을 LPG_Price/config.js 의 GAS_URL 에 입력
 *    (오피넷 인증키는 config.js 의 OPINET_KEY 로 관리되어 매 요청마다 전달됩니다.
 *     키가 바뀌어도 이 GAS 코드는 수정할 필요가 없습니다.)
 *
 * [엔드포인트]
 *   GET ?certkey=…&action=ping                      → 연결 확인
 *   GET ?certkey=…&action=lowest&sido=01            → 해당 시도의 구(시군)별 LPG 최저가 충전소
 *   GET ?certkey=…&action=favs&ids=A0001,A0002,...  → 즐겨찾기 충전소들의 실시간 LPG 가격 + 위경도
 *   GET ?certkey=…&action=search&name=충전소이름     → 이름으로 LPG 충전소 검색 (UNI_ID 반환)
 */

var OPINET_KEY_FALLBACK = ""; // (선택) certkey 파라미터가 없을 때 사용할 인증키
var BASE = "https://www.opinet.co.kr/api/";
var PROD_LPG = "K015"; // 자동차용부탄(LPG)

var KEY = ""; // 요청마다 doGet에서 설정

function doGet(e) {
  var p = (e && e.parameter) || {};
  KEY = String(p.certkey || OPINET_KEY_FALLBACK);
  var out;
  try {
    var action = String(p.action || "").toLowerCase();
    if (!KEY) out = { error: "인증키(certkey)가 없습니다. config.js의 OPINET_KEY를 확인하세요." };
    else if (action === "ping") out = { ok: true, ts: new Date().toISOString() };
    else if (action === "lowest") out = getLowest(String(p.sido || "01"));
    else if (action === "favs") out = getFavs(String(p.ids || ""));
    else if (action === "search") out = getSearch(String(p.name || ""));
    else out = { error: "unknown action: " + action };
  } catch (err) {
    out = { error: String(err && err.message ? err.message : err) };
  }
  return ContentService
    .createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---- 오피넷 호출 공통 ----

function apiUrl(endpoint, params) {
  var qs = ["out=json", "certkey=" + KEY, "code=" + KEY];
  for (var k in params) qs.push(k + "=" + encodeURIComponent(params[k]));
  return BASE + endpoint + "?" + qs.join("&");
}

function parseOil(text) {
  try {
    var data = JSON.parse(text);
    var oil = data && data.RESULT && data.RESULT.OIL;
    if (!oil) return [];
    return Array.isArray(oil) ? oil : [oil];
  } catch (e) {
    return [];
  }
}

function fetchOil(endpoint, params) {
  var res = UrlFetchApp.fetch(apiUrl(endpoint, params), { muteHttpExceptions: true });
  return parseOil(res.getContentText());
}

function brandOf(row) {
  return row.POLL_DIV_CO || row.POLL_DIV_CD || "";
}

// ---- KATEC(TM) → WGS84 좌표 변환 ----
// 오피넷 GIS_X(경도방향), GIS_Y(위도방향)는 KATEC 좌표계(단위: m)
// 간이 변환 (오차 수십m 이내, 지도 마커 표시용으로 충분)
function katecToWgs84(gisX, gisY) {
  try {
    var x = Number(gisX);
    var y = Number(gisY);
    if (!x || !y) return null;

    // KATEC 원점 파라미터
    var a = 6378137.0;
    var f = 1 / 298.257223563;
    var e2 = 2 * f - f * f;

    var lon0 = 128.0 * Math.PI / 180.0; // 중앙경선 128°E
    var lat0 = 38.0 * Math.PI / 180.0;  // 기준위도 38°N
    var k0 = 0.9999;
    var dx = 400000; // 가산수
    var dy = 600000;

    var xx = x - dx;
    var yy = y - dy;

    var e = Math.sqrt(e2);
    var e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

    var M0 = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256) * lat0
            - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 * e2 * e2 / 1024) * Math.sin(2 * lat0)
            + (15 * e2 * e2 / 256 + 45 * e2 * e2 * e2 / 1024) * Math.sin(4 * lat0)
            - (35 * e2 * e2 * e2 / 3072) * Math.sin(6 * lat0));

    var M = M0 + yy / k0;
    var mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256));

    var phi1 = mu + (3 * e1 / 2 - 27 * e1 * e1 * e1 / 32) * Math.sin(2 * mu)
              + (21 * e1 * e1 / 16 - 55 * e1 * e1 * e1 * e1 / 32) * Math.sin(4 * mu)
              + (151 * e1 * e1 * e1 / 96) * Math.sin(6 * mu)
              + (1097 * e1 * e1 * e1 * e1 / 512) * Math.sin(8 * mu);

    var N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) * Math.sin(phi1));
    var T1 = Math.tan(phi1) * Math.tan(phi1);
    var C1 = e2 / (1 - e2) * Math.cos(phi1) * Math.cos(phi1);
    var R1 = a * (1 - e2) / Math.pow(1 - e2 * Math.sin(phi1) * Math.sin(phi1), 1.5);
    var D = xx / (N1 * k0);

    var lat = phi1 - (N1 * Math.tan(phi1) / R1) * (D * D / 2
            - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * e2 / (1 - e2)) * D * D * D * D / 24
            + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * e2 / (1 - e2) - 3 * C1 * C1) * D * D * D * D * D * D / 720);

    var lon = lon0 + (D - (1 + 2 * T1 + C1) * D * D * D / 6
            + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * e2 / (1 - e2) + 24 * T1 * T1) * D * D * D * D * D / 120) / Math.cos(phi1);

    return {
      lat: Math.round(lat * 180 / Math.PI * 1000000) / 1000000,
      lng: Math.round(lon * 180 / Math.PI * 1000000) / 1000000
    };
  } catch (err) {
    return null;
  }
}

// ---- action=lowest : 구(시군)별 LPG 최저가 ----

function getLowest(sido) {
  var areas = fetchOil("areaCode.do", { area: sido });
  if (!areas.length) {
    return { error: "시군구 목록 조회 실패 — 오피넷 인증키를 확인하세요." };
  }

  // 모든 구의 lowTop10을 병렬 호출 (fetchAll)
  var reqs = areas.map(function (a) {
    return {
      url: apiUrl("lowTop10.do", { prodcd: PROD_LPG, area: a.AREA_CD, cnt: 1 }),
      muteHttpExceptions: true
    };
  });
  var responses = UrlFetchApp.fetchAll(reqs);

  var rows = areas.map(function (a, i) {
    var oil = parseOil(responses[i].getContentText());
    var s = oil[0] || null;
    return {
      areaCd: a.AREA_CD,
      areaNm: a.AREA_NM,
      station: s ? {
        id: s.UNI_ID,
        name: s.OS_NM || "",
        brand: brandOf(s),
        price: Number(s.PRICE) || 0,
        addr: s.NEW_ADR || s.VAN_ADR || ""
      } : null
    };
  });

  return { sido: sido, updated: new Date().toISOString(), rows: rows };
}

// ---- action=favs : 즐겨찾기 충전소 실시간 가격 + 위경도 ----

function getFavs(idsCsv) {
  var ids = idsCsv.split(",").map(function (s) { return s.trim(); }).filter(String);
  if (!ids.length) return { rows: [] };
  if (ids.length > 30) ids = ids.slice(0, 30); // 과도한 요청 방지

  var reqs = ids.map(function (id) {
    return { url: apiUrl("detailById.do", { id: id }), muteHttpExceptions: true };
  });
  var responses = UrlFetchApp.fetchAll(reqs);

  var rows = ids.map(function (id, i) {
    var oil = parseOil(responses[i].getContentText());
    var s = oil[0];
    if (!s) return { id: id, error: "조회 실패 (코드 확인)" };

    var price = 0, tradeDt = "";
    var prices = s.OIL_PRICE ? (Array.isArray(s.OIL_PRICE) ? s.OIL_PRICE : [s.OIL_PRICE]) : [];
    for (var j = 0; j < prices.length; j++) {
      if (prices[j].PRODCD === PROD_LPG) {
        price = Number(prices[j].PRICE) || 0;
        tradeDt = String(prices[j].TRADE_DT || "");
        break;
      }
    }

    // KATEC → WGS84 좌표 변환
    var coords = katecToWgs84(s.GIS_X, s.GIS_Y);

    return {
      id: id,
      name: s.OS_NM || "",
      brand: brandOf(s),
      price: price,
      tradeDt: tradeDt,
      addr: s.NEW_ADR || s.VAN_ADR || "",
      lat: coords ? coords.lat : null,
      lng: coords ? coords.lng : null,
      error: price > 0 ? null : "LPG 가격 정보 없음"
    };
  });

  return { updated: new Date().toISOString(), rows: rows };
}

// ---- action=search : 충전소 이름으로 LPG 충전소 검색 ----

function getSearch(name) {
  name = String(name || "").trim();
  if (!name) return { rows: [] };

  var list = fetchOil("searchByName.do", { osnm: name });

  // LPG_YN: N=주유소, Y=자동차충전소, C=주유소/충전소 겸업 → LPG 취급처만 반환
  var rows = list
    .filter(function (s) { return s.LPG_YN === "Y" || s.LPG_YN === "C"; })
    .slice(0, 20)
    .map(function (s) {
      return {
        id: s.UNI_ID,
        name: s.OS_NM || "",
        brand: brandOf(s),
        addr: s.NEW_ADR || s.VAN_ADR || "",
        lpgYn: s.LPG_YN
      };
    });

  return { updated: new Date().toISOString(), total: list.length, rows: rows };
}

var OPINET_KEY_FALLBACK = ""; // (선택) certkey 파라미터가 없을 때 사용할 인증키
var BASE = "https://www.opinet.co.kr/api/";
var PROD_LPG = "K015"; // 자동차용부탄(LPG)

var KEY = ""; // 요청마다 doGet에서 설정

function doGet(e) {
  var p = (e && e.parameter) || {};
  KEY = String(p.certkey || OPINET_KEY_FALLBACK);
  var out;
  try {
    var action = String(p.action || "").toLowerCase();
    if (!KEY) out = { error: "인증키(certkey)가 없습니다. config.js의 OPINET_KEY를 확인하세요." };
    else if (action === "ping") out = { ok: true, ts: new Date().toISOString() };
    else if (action === "lowest") out = getLowest(String(p.sido || "01"));
    else if (action === "favs") out = getFavs(String(p.ids || ""));
    else if (action === "search") out = getSearch(String(p.name || ""));
    else out = { error: "unknown action: " + action };
  } catch (err) {
    out = { error: String(err && err.message ? err.message : err) };
  }
  return ContentService
    .createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---- 오피넷 호출 공통 ----

function apiUrl(endpoint, params) {
  var qs = ["out=json", "certkey=" + KEY, "code=" + KEY];
  for (var k in params) qs.push(k + "=" + encodeURIComponent(params[k]));
  return BASE + endpoint + "?" + qs.join("&");
}

function parseOil(text) {
  try {
    var data = JSON.parse(text);
    var oil = data && data.RESULT && data.RESULT.OIL;
    if (!oil) return [];
    return Array.isArray(oil) ? oil : [oil];
  } catch (e) {
    return [];
  }
}

function fetchOil(endpoint, params) {
  var res = UrlFetchApp.fetch(apiUrl(endpoint, params), { muteHttpExceptions: true });
  return parseOil(res.getContentText());
}

function brandOf(row) {
  return row.POLL_DIV_CO || row.POLL_DIV_CD || "";
}

// ---- action=lowest : 구(시군)별 LPG 최저가 ----

function getLowest(sido) {
  var areas = fetchOil("areaCode.do", { area: sido });
  if (!areas.length) {
    return { error: "시군구 목록 조회 실패 — 오피넷 인증키를 확인하세요." };
  }

  // 모든 구의 lowTop10을 병렬 호출 (fetchAll)
  var reqs = areas.map(function (a) {
    return {
      url: apiUrl("lowTop10.do", { prodcd: PROD_LPG, area: a.AREA_CD, cnt: 1 }),
      muteHttpExceptions: true
    };
  });
  var responses = UrlFetchApp.fetchAll(reqs);

  var rows = areas.map(function (a, i) {
    var oil = parseOil(responses[i].getContentText());
    var s = oil[0] || null;
    return {
      areaCd: a.AREA_CD,
      areaNm: a.AREA_NM,
      station: s ? {
        id: s.UNI_ID,
        name: s.OS_NM || "",
        brand: brandOf(s),
        price: Number(s.PRICE) || 0,
        addr: s.NEW_ADR || s.VAN_ADR || ""
      } : null
    };
  });

  return { sido: sido, updated: new Date().toISOString(), rows: rows };
}

// ---- action=favs : 즐겨찾기 충전소 실시간 가격 ----

function getFavs(idsCsv) {
  var ids = idsCsv.split(",").map(function (s) { return s.trim(); }).filter(String);
  if (!ids.length) return { rows: [] };
  if (ids.length > 30) ids = ids.slice(0, 30); // 과도한 요청 방지

  var reqs = ids.map(function (id) {
    return { url: apiUrl("detailById.do", { id: id }), muteHttpExceptions: true };
  });
  var responses = UrlFetchApp.fetchAll(reqs);

  var rows = ids.map(function (id, i) {
    var oil = parseOil(responses[i].getContentText());
    var s = oil[0];
    if (!s) return { id: id, error: "조회 실패 (코드 확인)" };

    var price = 0, tradeDt = "";
    var prices = s.OIL_PRICE ? (Array.isArray(s.OIL_PRICE) ? s.OIL_PRICE : [s.OIL_PRICE]) : [];
    for (var j = 0; j < prices.length; j++) {
      if (prices[j].PRODCD === PROD_LPG) {
        price = Number(prices[j].PRICE) || 0;
        tradeDt = String(prices[j].TRADE_DT || "");
        break;
      }
    }

    return {
      id: id,
      name: s.OS_NM || "",
      brand: brandOf(s),
      price: price,
      tradeDt: tradeDt,
      addr: s.NEW_ADR || s.VAN_ADR || "",
      error: price > 0 ? null : "LPG 가격 정보 없음"
    };
  });

  return { updated: new Date().toISOString(), rows: rows };
}

// ---- action=search : 충전소 이름으로 LPG 충전소 검색 ----

function getSearch(name) {
  name = String(name || "").trim();
  if (!name) return { rows: [] };

  var list = fetchOil("searchByName.do", { osnm: name });

  // LPG_YN: N=주유소, Y=자동차충전소, C=주유소/충전소 겸업 → LPG 취급처만 반환
  var rows = list
    .filter(function (s) { return s.LPG_YN === "Y" || s.LPG_YN === "C"; })
    .slice(0, 20)
    .map(function (s) {
      return {
        id: s.UNI_ID,
        name: s.OS_NM || "",
        brand: brandOf(s),
        addr: s.NEW_ADR || s.VAN_ADR || "",
        lpgYn: s.LPG_YN
      };
    });

  return { updated: new Date().toISOString(), total: list.length, rows: rows };
}

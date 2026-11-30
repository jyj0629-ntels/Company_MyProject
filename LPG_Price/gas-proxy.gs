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
 *   GET ?certkey=…&action=favs&ids=A0001,A0002,...  → 즐겨찾기 충전소들의 실시간 LPG 가격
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

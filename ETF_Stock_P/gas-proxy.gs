/*******************************************************
 * ETF_Stock_P 현재가 중계용 Google Apps Script (네이버 금융)
 *
 * - 호출: <웹앱URL>?code=069500&callback=cb   (JSONP)
 * - 응답: { ok, code, name, now, compare, rate, direction }
 *   index.html 은 ok / now / compare / rate 만 사용
 * - 한국투자증권 API(포트 9443)는 Apps Script UrlFetchApp 이
 *   비표준 포트를 막아 "사용할 수 없는 주소" 오류가 나므로 사용하지 않음
 * - API 키 불필요
 *
 * 배포: 배포 > 배포 관리 > (기존 배포 편집) > 새 버전,
 *       실행 사용자 = 나, 액세스 권한 = 모든 사용자
 *******************************************************/

var NAVER_BASIC_URL = "https://m.stock.naver.com/api/stock/";
var CACHE_SECONDS = 20; // 같은 종목 연속 요청 시 네이버 호출 줄이기

function doGet(e) {
  var p = (e && e.parameter) || {};
  var code = String(p.code || "").toUpperCase().trim();
  var callback = p.callback || "";

  if (!/^[0-9A-Z]{6}$/.test(code)) {
    return outputResult({ ok: false, code: code, message: "종목코드가 올바르지 않습니다." }, callback);
  }

  try {
    return outputResult(getNaverCurrentPrice(code), callback);
  } catch (err) {
    return outputResult({
      ok: false,
      code: code,
      message: "네이버 현재가 조회 실패",
      detail: err && err.message ? err.message : String(err)
    }, callback);
  }
}

function getNaverCurrentPrice(code) {
  var cache = CacheService.getScriptCache();
  var cached = cache.get("p_" + code);
  if (cached) return JSON.parse(cached);

  var res = UrlFetchApp.fetch(NAVER_BASIC_URL + encodeURIComponent(code) + "/basic", {
    method: "get",
    headers: { "User-Agent": "Mozilla/5.0" },
    muteHttpExceptions: true
  });

  var status = res.getResponseCode();
  var text = res.getContentText();
  if (status < 200 || status >= 300) {
    throw new Error("HTTP " + status + " / " + text.slice(0, 200));
  }

  var j = JSON.parse(text);
  if (!j || !j.closePrice) {
    return { ok: false, code: code, message: "네이버 응답에 현재가가 없습니다." };
  }

  // compareToPreviousPrice.code: 1 상한, 2 상승, 3 보합, 4 하한, 5 하락
  var sign = String((j.compareToPreviousPrice && j.compareToPreviousPrice.code) || "");
  var direction = (sign === "1" || sign === "2") ? "상승"
    : (sign === "4" || sign === "5") ? "하락"
    : (sign === "3") ? "보합" : "";

  var result = {
    ok: true,
    code: code,
    name: j.stockName || "",
    now: String(j.closePrice),                                   // 예: "82,330"
    compare: signedText(j.compareToPreviousClosePrice, direction, 0), // 예: "-4,570"
    rate: signedText(j.fluctuationsRatio, direction, 2),             // 예: "-5.26"
    direction: direction
  };

  cache.put("p_" + code, JSON.stringify(result), CACHE_SECONDS);
  return result;
}

function signedText(value, direction, digits) {
  var n = Number(String(value == null ? "" : value).replace(/[,%+\s]/g, ""));
  if (value === "" || value == null || isNaN(n)) return "";

  var abs = Math.abs(n);
  var absText = digits > 0 ? abs.toFixed(digits) : Math.round(abs).toLocaleString("ko-KR");

  if (direction === "하락" || (direction === "" && n < 0)) return "-" + absText;
  if (direction === "상승" || (direction === "" && n > 0)) return "+" + absText;
  return digits > 0 ? (0).toFixed(digits) : "0";
}

function outputResult(result, callback) {
  var jsonText = JSON.stringify(result);

  if (callback && /^[a-zA-Z_$][0-9a-zA-Z_$]*$/.test(callback)) {
    return ContentService
      .createTextOutput(callback + "(" + jsonText + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  return ContentService
    .createTextOutput(jsonText)
    .setMimeType(ContentService.MimeType.JSON);
}

/** 편집기에서 실행해 동작 확인용 */
function testPrice() {
  Logger.log(JSON.stringify(getNaverCurrentPrice("069500")));
}

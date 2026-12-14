// ============================================================
// Mr.Music 공통 메뉴 (상단 메뉴 + 허브 본문 카드)
//
// ★ 메뉴/카드를 추가·삭제·순서 변경할 때는 이 파일의 MENU 목록만 수정합니다.
//   - 모든 페이지의 상단 메뉴
//   - 허브(루트 index.html) 본문 카드
//   가 같은 목록으로 만들어지므로 순서가 항상 동일하게 유지됩니다. (개발요건 필수1)
//
// 사용법
//   상단 메뉴: <span class="links" data-common-menu></span>
//   허브 카드: <main class="grid" data-common-cards></main>
//   그 뒤(또는 앞)에 <script src="../common/menu.js"></script>
//
// 옵션 속성 (상단 메뉴)
//   data-hub          : 허브 페이지 (← 허브 링크 숨김, MyAI 강조 버튼)
//   data-link-style   : 각 링크에 적용할 인라인 스타일
// ============================================================
(function () {
    // label: 상단 메뉴 이름 / icon·title·desc: 허브 본문 카드
    // url: 폴더 페이지 대신 외부 주소로 열 때 (예: GAS 웹 앱) → 같은 탭에서 열림
    //      반복일정 = GAS 웹 앱 (RepeatScheduleDelete 폴더의 Code.gs·Index.html·appsscript.json). GAS "새 배포"로 URL 이 바뀌면 여기만 교체
    var MENU = [
        { dir: "ETF_Stock_P",   label: "ETF",      icon: "📈", title: "ETF Stock",     desc: "보유 현황·수익률 대시보드" },
        { dir: "SnowPark_P",    label: "SnowPark", icon: "❄️", title: "SnowPark",      desc: "스키장 날씨·웹캠" },
        { dir: "LPG_Price",     label: "LPG",      icon: "⛽", title: "LPG 최저가",    desc: "오피넷 실시간 구별 LPG 최저가·즐겨찾기" },
        { dir: "AirTicket_P",   label: "항공권",   icon: "✈️", title: "항공권 검색",   desc: "최저가 항공권 비교" },
        { dir: "Swiming",       label: "자유수영", icon: "🏊", title: "자유수영",      desc: "지역별 자유수영 시간 안내" },
        { dir: "RepeatScheduleDelete", label: "반복일정", icon: "🔁", title: "반복 일정 관리", desc: "요일별 시간 루틴 등록·휴가 기간 삭제",
          url: "https://script.google.com/macros/s/AKfycbwnaRrAXtxdOktKMhyGRgtd1QMAwSfgwRt6-aX6KmYwsSi6qLbQiVnfabbIWpN3_M95/exec" },
        { dir: "Kiwoom",        label: "키움",     icon: "🤖", title: "키움 자동매매", desc: "자동 매수 전략 실행·모니터링" },
        { dir: "PriceTracking", label: "최저가",   icon: "🛒", title: "최저가 트래커", desc: "식재료 네이버 최저가 자동 수집" },
        { dir: "NaverAdv",      label: "네이버적립", icon: "🟢", title: "클릭 적립 도우미", desc: "네이버페이 '클릭' 광고 자동 클릭·적립 완료 창 닫기" },
        { dir: "MyAI",         label: "MyAI",     icon: "🎧", title: "MyAI",          desc: "AI 질문 비교 어시스턴트", cta: true }
    ];

    // 이 스크립트 위치(…/common/menu.js)로 루트 경로 계산 → 어느 폴더에서 불러도 링크가 맞음
    var me = document.currentScript;
    var root = me ? me.getAttribute("src").replace(/common\/menu\.js.*$/, "") : "../";

    // 링크 속성: 외부 url 이면 그 주소(같은 탭, GAS 화면 안에서도 창 전체 이동), 아니면 폴더의 index.html
    function linkAttr(m) {
        return m.url ? 'href="' + m.url + '" target="_top"' : 'href="' + root + m.dir + '/index.html"';
    }

    function renderMenus() {
        var boxes = document.querySelectorAll("[data-common-menu]");
        for (var i = 0; i < boxes.length; i++) renderMenu(boxes[i]);
    }

    function renderMenu(box) {
        var isHub = box.hasAttribute("data-hub");
        var style = box.getAttribute("data-link-style") || "";
        var st = style ? ' style="' + style + '"' : "";
        var html = "";
        MENU.forEach(function (m) {
            var cls = (isHub && m.cta) ? ' class="cta"' : "";
            html += '<a ' + linkAttr(m) + cls + st + '>' + m.label + '</a>';
        });
        if (!isHub) html += '<a href="' + root + 'index.html"' + st + '>← 허브</a>';
        box.innerHTML = html;
    }

    function renderCards() {
        var boxes = document.querySelectorAll("[data-common-cards]");
        for (var i = 0; i < boxes.length; i++) {
            var html = "";
            MENU.forEach(function (m) {
                html += '<a class="card" ' + linkAttr(m) + '>' +
                    '<div class="ic">' + m.icon + '</div><h3>' + m.title + '</h3>' +
                    '<div class="desc">' + m.desc + '</div><span class="go">열기 →</span></a>';
            });
            boxes[i].innerHTML = html;
        }
    }

    function renderAll() { renderMenus(); renderCards(); }

    // 스크립트보다 아래에 있는 요소(허브 카드 등)도 그리도록 문서 로드 후 한 번 더 실행
    renderAll();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderAll);
})();

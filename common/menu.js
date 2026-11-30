// ============================================================
// Mr.Music 공통 상단 메뉴
// 메뉴를 추가/변경할 때는 이 파일의 MENU 목록만 수정하면
// 허브(루트 index.html)와 모든 페이지에 한 번에 적용됩니다.
//
// 사용법: 메뉴 링크가 들어갈 요소에 data-common-menu 속성을 붙이고,
//         그 아래에 이 스크립트를 넣습니다.
//   <span class="links" data-common-menu></span>
//   <script src="../common/menu.js"></script>
//
// 옵션 속성
//   data-hub          : 허브 페이지 (← 허브 링크 숨김, MyAI 강조 버튼)
//   data-link-style   : 각 링크에 적용할 인라인 스타일
// ============================================================
(function () {
    var MENU = [
        { dir: "ETF_Stock_P",   label: "ETF" },
        { dir: "SnowPark_P",    label: "SnowPark" },
        { dir: "LPG_Price",     label: "LPG" },
        { dir: "AirTicket_P",   label: "항공권" },
        { dir: "PriceTracking", label: "최저가" },
        { dir: "Kiwoom",        label: "키움" },
        { dir: "Swiming",       label: "자유수영" },
        { dir: "MyAI",          label: "MyAI", cta: true }
    ];

    // 이 스크립트 위치(…/common/menu.js)로 루트 경로 계산 → 어느 폴더에서 불러도 링크가 맞음
    var me = document.currentScript;
    var root = me ? me.getAttribute("src").replace(/common\/menu\.js.*$/, "") : "../";

    var boxes = document.querySelectorAll("[data-common-menu]");
    for (var i = 0; i < boxes.length; i++) render(boxes[i]);

    function render(box) {
        var isHub = box.hasAttribute("data-hub");
        var style = box.getAttribute("data-link-style") || "";
        var html = "";
        MENU.forEach(function (m) {
            var cls = (isHub && m.cta) ? ' class="cta"' : "";
            html += '<a href="' + root + m.dir + '/index.html"' + cls + (style ? ' style="' + style + '"' : "") + '>' + m.label + '</a>';
        });
        if (!isHub) {
            html += '<a href="' + root + 'index.html"' + (style ? ' style="' + style + '"' : "") + '>← 허브</a>';
        }
        box.innerHTML = html;
    }
})();

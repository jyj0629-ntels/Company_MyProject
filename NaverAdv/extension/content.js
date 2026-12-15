// ============================================================
// 네이버페이 클릭 적립 도우미 — 미션 목록 페이지 (point.pay.naver.com)
//
// 화면 오른쪽 아래에 작은 패널을 띄우고 [시작]을 누르면:
//   1) 목록을 끝까지 스크롤해서 광고를 모두 불러옴
//   2) 제목 위에 "클릭" 배지가 있는 광고만 골라 하나씩 클릭
//   3) 열린 광고 창은 background.js 가 검사
//        "N초 이상 머물러야" → [포인트 받기] 클릭 후 남겨 둠 / "1회만 적립 … N초 뒤" → N+2초 뒤 닫음 / 그 외 남겨 둠
//   4) 목록 페이지에 "1회만 적립" 팝업이 뜨면 [확인]을 눌러 닫고 다음 광고로
// 이미 적립된 것으로 확인된 광고(제목 기준)는 기록해 두고 다음 실행부터 건너뜀.
// ============================================================
(function () {
    if (window.__naverAdvHelper) return;
    window.__naverAdvHelper = true;

    const ALREADY_RE = /1회만\s*적립|이미\s*적립/;
    // { "제목 / 회사": { result, at } }  — v1.3 에서 이름 바꿈: 이전(naverAdvDone) 기록은 목록 팝업 오판으로 잘못 쌓여 버림
    const STORE_KEY = "naverAdvDone2";
    const OPT_KEY = "naverAdvOpts";     // { autoCollect }

    let running = false;
    let stopReq = false;

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const isVisible = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    };

    // ─────────── 패널 UI ───────────
    const panel = document.createElement("div");
    panel.id = "naver-adv-panel";
    panel.innerHTML = `
        <style>
            #naver-adv-panel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 300px;
                font: 13px/1.45 'Malgun Gothic', sans-serif; color: #111; background: #fff; border: 2px solid #03c75a;
                border-radius: 12px; box-shadow: 0 6px 24px rgba(0,0,0,.2); }
            #naver-adv-panel .hd { display: flex; align-items: center; gap: 6px; padding: 8px 10px; background: #03c75a;
                color: #fff; font-weight: 700; border-radius: 9px 9px 0 0; cursor: pointer; }
            #naver-adv-panel .hd span { margin-left: auto; font-weight: 400; font-size: 12px; }
            #naver-adv-panel .bd { padding: 10px; }
            #naver-adv-panel.min .bd { display: none; }
            #naver-adv-panel .row { display: flex; gap: 6px; margin-bottom: 8px; }
            #naver-adv-panel button { flex: 1; padding: 7px 0; border: 0; border-radius: 8px; font-weight: 700; cursor: pointer; }
            #naver-adv-panel .go { background: #03c75a; color: #fff; }
            #naver-adv-panel .stop { background: #ef4444; color: #fff; }
            #naver-adv-panel .sub { background: #eef2f6; color: #333; font-weight: 400; }
            #naver-adv-panel button:disabled { opacity: .45; cursor: default; }
            #naver-adv-panel label { display: block; margin-bottom: 6px; font-size: 12px; }
            #naver-adv-panel .stat { font-weight: 700; margin-bottom: 6px; }
            #naver-adv-panel .log { height: 150px; overflow: auto; background: #f6f8fa; border-radius: 6px; padding: 6px;
                font-size: 12px; white-space: pre-wrap; }
        </style>
        <div class="hd">🟢 클릭 적립 도우미 <span>접기/펴기</span></div>
        <div class="bd">
            <div class="row">
                <button class="go">▶ 시작</button>
                <button class="stop" disabled>■ 중지</button>
            </div>
            <label><input type="checkbox" class="opt-collect"> 열린 광고 페이지의 적립 버튼도 자동 클릭 (실험)</label>
            <label><input type="checkbox" class="opt-close-kept"> 팝업 없이 열린 광고 창(적립됨)도 5초 뒤 닫기</label>
            <div class="stat">대기 중</div>
            <div class="log"></div>
            <div class="row" style="margin:8px 0 0">
                <button class="sub reset">기록 지우기 (건너뛰기 해제)</button>
            </div>
        </div>`;
    document.documentElement.appendChild(panel);

    const $ = (s) => panel.querySelector(s);
    const btnGo = $(".go"), btnStop = $(".stop"), chkCollect = $(".opt-collect");
    const statEl = $(".stat"), logEl = $(".log");

    $(".hd").addEventListener("click", () => panel.classList.toggle("min"));

    function log(msg) {
        const t = new Date().toLocaleTimeString("ko-KR", { hour12: false });
        logEl.textContent += `[${t}] ${msg}\n`;
        logEl.scrollTop = logEl.scrollHeight;
    }
    const setStat = (s) => { statEl.textContent = s; };

    chrome.storage.local.remove("naverAdvDone"); // v1.2 이전의 잘못 쌓인 기록 정리

    const chkCloseKept = $(".opt-close-kept");
    chrome.storage.local.get(OPT_KEY, (o) => {
        const opts = o[OPT_KEY] || {};
        chkCollect.checked = opts.autoCollect !== false;   // 기본: 켜짐
        chkCloseKept.checked = opts.closeKept !== false;   // 기본: 켜짐
    });
    const saveOpts = () => chrome.storage.local.set({ [OPT_KEY]: { autoCollect: chkCollect.checked, closeKept: chkCloseKept.checked } });
    chkCollect.addEventListener("change", saveOpts);
    chkCloseKept.addEventListener("change", saveOpts);

    $(".reset").addEventListener("click", () => {
        chrome.storage.local.remove(STORE_KEY, () => log("기록을 지웠습니다. 다음 실행 때 모든 '클릭' 광고를 다시 시도합니다."));
    });

    btnStop.addEventListener("click", () => {
        stopReq = true;
        send({ type: "runEnd" });
        log("중지 요청 — 현재 광고 처리 후 멈춥니다.");
    });
    btnGo.addEventListener("click", () => { if (!running) run(false); });

    // ─────────── 광고 찾기 ───────────

    // "클릭" 배지: 글자가 정확히 "클릭"인 가장 안쪽 요소
    function findBadges() {
        const out = [];
        document.querySelectorAll("body *").forEach((el) => {
            if (panel.contains(el)) return;
            if ((el.textContent || "").trim() !== "클릭") return;
            // 자식 중에도 "클릭"만 가진 요소가 있으면 그 자식을 씀 (가장 안쪽)
            const inner = [...el.children].some((c) => (c.textContent || "").trim() === "클릭");
            if (!inner && isVisible(el)) out.push(el);
        });
        return out;
    }

    // 배지를 포함한 광고 한 줄(항목)
    function itemOf(badge, allBadges) {
        // li 하나에 광고 하나일 때만 li 를 씀 (들여쓰기 광고처럼 li 하나에 광고 여러 개가 묶인 경우는 아래처럼 좁힘)
        const li = badge.closest("li, [role=listitem]");
        if (li && !allBadges.some((x) => x !== badge && li.contains(x))) return li;
        let el = badge;
        for (let i = 0; i < 8 && el.parentElement; i++) {
            const p = el.parentElement;
            // 부모에 다른 광고의 배지까지 들어 있으면 지금 요소가 한 항목
            if (allBadges.some((x) => x !== badge && p.contains(x))) break;
            el = p;
        }
        return el;
    }

    // 광고 이름: 줄 단위 글자 중 "클릭", "15원", "즉시", 금액·버튼 문구를 뺀 앞의 두 줄 = 제목 / 회사
    //   (같은 제목 "구매확정 시 즉시 추가적립" 이 여러 회사에 있어 제목만으로는 구분이 안 됨)
    function titleOf(item) {
        const lines = (item.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);
        const rest = lines.filter((s) =>
            !/^클릭(\s*[\d,]+\s*원)?$/.test(s) && !/^[\d,.]+\s*(만|천)?\s*원$/.test(s) && s !== "즉시" &&
            !/^(혜택받기|혜택보기|확인하기|참여하기|받기)$/.test(s));
        return rest.length ? rest.slice(0, 2).join(" / ") : lines.join(" ").slice(0, 40);
    }

    // 클릭할 곳: 항목 오른쪽 버튼(혜택받기·확인하기) → 링크 → 항목 자체
    function clickTargetOf(item) {
        if (item.matches("a[href], button")) return item;
        const btns = [...item.querySelectorAll("button, a[href], [role=button]")]
            .filter((b) => isVisible(b) && (b.textContent || "").trim() !== "클릭");
        if (btns.length) return btns[btns.length - 1];
        const a = item.closest("a[href]");
        return a || item;
    }

    function collectAds() {
        const seen = new Set();
        const ads = [];
        const badges = findBadges();
        badges.forEach((b) => {
            const item = itemOf(b, badges);
            if (seen.has(item)) return;
            seen.add(item);
            ads.push({ item, title: titleOf(item) });
        });
        return ads;
    }

    // 목록을 끝까지 스크롤해서 지연 로딩되는 광고까지 불러옴
    async function loadAll() {
        let lastH = 0, same = 0;
        for (let i = 0; i < 30 && same < 2 && !stopReq; i++) {
            window.scrollTo(0, document.documentElement.scrollHeight);
            await sleep(900);
            const h = document.documentElement.scrollHeight;
            same = h === lastH ? same + 1 : 0;
            lastH = h;
        }
        window.scrollTo(0, 0);
        await sleep(300);
    }

    // 화면 위에 떠 있는 팝업(고정 위치·dialog) 안에서 keyRe 문구를 찾아 그 팝업 요소를 돌려줌
    //   ※ 페이지 전체 글자를 보면 목록 아래 안내문 등에 같은 문구가 있을 때 모든 광고를 "이미 적립"으로 잘못 판단함
    function findPopup(keyRe) {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!keyRe.test(n.data)) continue;
            const el = n.parentElement;
            if (!el || panel.contains(el) || !isVisible(el)) continue;
            for (let a = el; a && a !== document.body; a = a.parentElement) {
                if (a.getAttribute("role") === "dialog" || a.getAttribute("aria-modal") === "true" ||
                    getComputedStyle(a).position === "fixed") return a;
            }
        }
        return null;
    }

    // 목록 페이지에 "1회만 적립" 팝업이 떠 있으면 [확인]을 눌러 닫음
    function closeListPopup() {
        const pop = findPopup(/1회만|이미\s*적립/);
        if (!pop) return false;
        const text = pop.innerText || "";
        // "N초 뒤 다음 페이지로 이동" → 이 탭이 넘어가면 N+2초 뒤 목록으로 되돌아오게 알림
        const w = text.match(/(\d+)\s*초\s*(뒤|후)/);
        if (w) send({ type: "listWait", sec: +w[1] });
        const btn = [...pop.querySelectorAll("button, a, [role=button]")]
            .find((b) => isVisible(b) && (b.textContent || "").trim() === "확인");
        if (btn) btn.click();
        return true;
    }

    // 목록 페이지에 "N초 이상 머물러야 … 적립돼요" 팝업이 떠 있으면 [포인트 받기] 클릭
    function clickListStay() {
        const pop = findPopup(/머물러야/);
        if (!pop) return "";
        const m = (pop.innerText || "").match(/(\d+)\s*초\s*이상\s*머물러야/);
        if (!m) return "";
        const btn = [...pop.querySelectorAll("button, a, [role=button]")].find((b) => {
            const t = (b.textContent || "").replace(/\s+/g, " ").trim();
            return isVisible(b) && t.length <= 20 && /포인트\s*받기|적립\s*받기/.test(t);
        });
        if (!btn) return "";
        const label = btn.textContent.trim();
        send({ type: "listWait", sec: +m[1] }); // 이 탭이 광고 페이지로 넘어가면 N+2초 뒤 목록으로 되돌아옴
        btn.click();
        return label;
    }

    const send = (msg) => new Promise((res) => {
        try { chrome.runtime.sendMessage(msg, (r) => res(r || {})); }
        catch (e) { res({ result: "error" }); }
    });

    // ─────────── 실행 ───────────
    // resume = true: 목록 탭이 광고 페이지로 넘어갔다가 되돌아온 뒤 이어서 진행
    async function run(resume) {
        running = true; stopReq = false;
        btnGo.disabled = true; btnStop.disabled = false;
        const cnt = { closed: 0, kept: 0, clicked: 0, skip: 0, noTab: 0 };
        try {
            let tried = [];
            if (resume) {
                const st = await send({ type: "getRun" });
                tried = st.tried || [];
                log(`목록으로 돌아옴 → 이어서 진행 (이미 시도 ${tried.length}개 건너뜀)`);
            } else {
                await send({ type: "runStart", listUrl: location.href });
            }

            setStat("목록 불러오는 중…");
            await loadAll();

            const store = (await chrome.storage.local.get(STORE_KEY))[STORE_KEY] || {};
            const total = collectAds().length;
            log(`'클릭' 광고 ${total}개 발견`);
            if (!total) log("※ '클릭' 배지를 못 찾았습니다. 목록 페이지가 맞는지 확인하세요.");

            // 광고 하나를 처리할 때마다 지금 화면에서 다시 찾음
            //   (처음 찾은 요소를 계속 쓰면, 클릭 뒤 네이버가 목록을 다시 그릴 때 요소가 모두 떨어져 나가
            //    남은 광고를 전부 건너뛰던 문제 — 들여쓰기 광고 뒤에서 발생)
            const passed = new Set();   // 이번 실행에서 처리했거나 건너뛴 광고
            let reloaded = false, n = 0;
            while (!stopReq) {
                const ad = collectAds().find((a) => !passed.has(a.title));
                if (!ad) {
                    if (reloaded) break;
                    reloaded = true;     // 끝까지 한 번 더 스크롤해서 새로 불러온 광고가 있는지 확인
                    await loadAll();
                    continue;
                }
                reloaded = false;
                passed.add(ad.title);
                n++;
                setStat(`${n}/${total} 처리 중 — 닫음 ${cnt.closed} · 남김 ${cnt.kept + cnt.clicked}`);

                if (store[ad.title] && /^(closed|keptClosed)$/.test(store[ad.title].result)) {
                    cnt.skip++;
                    log(`건너뜀(이미 적립 기록): ${ad.title}`);
                    continue;
                }
                if (tried.includes(ad.title)) { cnt.skip++; continue; }

                ad.item.scrollIntoView({ block: "center" });
                await sleep(500);

                tried.push(ad.title);
                await send({ type: "tried", title: ad.title }); // 이 탭이 다른 페이지로 넘어갔다 와도 다시 클릭 안 함
                await send({ type: "arm", autoCollect: chkCollect.checked, closeKept: chkCloseKept.checked });
                clickTargetOf(ad.item).click();

                // 목록 페이지 자체에 "1회만 적립" 팝업이 뜨는 경우
                await sleep(1200);
                if (closeListPopup()) {
                    cnt.closed++;
                    store[ad.title] = { result: "closed", at: Date.now() };
                    log(`이미 적립(목록 팝업) → 확인: ${ad.title}`);
                    await chrome.storage.local.set({ [STORE_KEY]: store });
                    await sleep(800);
                    continue;
                }

                // 목록 페이지에 "N초 이상 머물러야" 팝업이 뜨는 경우 → [포인트 받기] 클릭 (열리는 새 창은 background 가 추적)
                const listStay = clickListStay();
                if (listStay) log(`목록 팝업 '${listStay}' 클릭: ${ad.title}`);

                const r = await send({ type: "await" });
                switch (r.result) {
                    case "stay":
                        cnt.kept++; log(`${r.sec}초 머물기 적립 → '${r.clicked}' 클릭, 창 남김: ${ad.title}`); break;
                    case "closed":
                        cnt.closed++;
                        log(r.waitSec != null
                            ? `이미 적립 → ${r.waitSec}+2초 뒤 창 닫음: ${ad.title}`
                            : `이미 적립 → 창 닫음: ${ad.title}`);
                        break;
                    case "clicked":
                        cnt.clicked++; log(`적립 가능 → 창 남김 + '${r.clicked}' 자동 클릭: ${ad.title}`); break;
                    case "kept":
                        cnt.kept++; log(`적립 가능 → 창 남김: ${ad.title}`); break;
                    case "keptClosed":
                        cnt.closed++; log(`팝업 없음(적립됨) → ${r.closeSec}초 뒤 창 닫음: ${ad.title}`); break;
                    case "closedByUser":
                        log(`광고 창이 바로 닫힘: ${ad.title}`); break;
                    default:
                        cnt.noTab++; log(`새 창이 열리지 않음(팝업 차단?): ${ad.title}`);
                }
                if (r.result) {
                    store[ad.title] = { result: r.result, at: Date.now() };
                    await chrome.storage.local.set({ [STORE_KEY]: store });
                }
                closeListPopup();
                await sleep(1200 + Math.random() * 1000);
            }

            const summary = `완료 — 이미 적립(닫음) ${cnt.closed} · 적립 창 남김 ${cnt.kept} · 자동 클릭 ${cnt.clicked} · 건너뜀 ${cnt.skip}` +
                (cnt.noTab ? ` · 창 안 열림 ${cnt.noTab}` : "");
            setStat(stopReq ? "중지됨 — " + summary.replace("완료 — ", "") : summary);
            log(summary);
            await send({ type: "runEnd" });
            if (cnt.noTab) log("※ 창이 안 열리면 주소창 오른쪽 팝업 차단 아이콘 → 'point.pay.naver.com 팝업 항상 허용'을 선택하세요.");
        } catch (e) {
            send({ type: "runEnd" });
            log("오류: " + e.message);
            setStat("오류로 멈춤");
        } finally {
            running = false;
            btnGo.disabled = false; btnStop.disabled = true;
        }
    }

    // 페이지가 열릴 때: 실행 중이던 탭이면 (광고 페이지에서 되돌아온 경우) 자동으로 이어서 진행
    (async () => {
        const st = await send({ type: "getRun" });
        if (!st.active) return;
        const here = location.origin + location.pathname;
        let listPage = "";
        try { const u = new URL(st.listUrl); listPage = u.origin + u.pathname; } catch (e) { /* 무시 */ }
        if (here !== listPage) { setStat("실행 중 — 목록 페이지로 돌아가는 중…"); return; }
        setStat("이어서 진행 준비 중…");
        await sleep(2000); // 목록이 그려질 때까지 대기
        if (!running) run(true);
    })();
})();

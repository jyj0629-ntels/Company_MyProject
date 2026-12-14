// ============================================================
// 네이버페이 클릭 적립 도우미 — 백그라운드 (service worker)
//
// 흐름 (목록 탭 = point.pay.naver.com 미션 목록)
//   1) content.js 가 광고를 클릭하기 직전에 { type: "arm" } 을 보냄
//   2) 그 뒤 열린 새 탭(광고 창)을 잡아서 페이지 내용을 검사
//        - "캠페인 당 1회만 적립" / "이미 적립" 문구가 보이면 → 탭 닫기 (result: "closed")
//        - 안 보이면 → 탭 유지 (result: "kept"), 옵션이 켜져 있으면 적립 버튼 자동 클릭 시도 ("clicked")
//   3) content.js 는 { type: "await" } 로 결과를 기다렸다가 다음 광고로 진행
// ============================================================

const ALREADY_RE = /1회만\s*적립|이미\s*적립|적립이\s*완료|이미\s*참여/;
const NEW_TAB_WAIT_MS = 7000;   // 클릭 후 새 탭이 열리기를 기다리는 시간
const CHECK_TOTAL_MS = 20000;   // 광고 탭 하나를 검사하는 최대 시간

// 목록 탭 id → { armedAt, autoCollect, adTabId, result, waiters[] }
const watches = new Map();

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const listTabId = sender.tab && sender.tab.id;
    if (listTabId == null) return;

    if (msg.type === "arm") {
        watches.set(listTabId, {
            armedAt: Date.now(), autoCollect: !!msg.autoCollect,
            adTabId: null, result: null, waiters: []
        });
        sendResponse({ ok: true });
        return;
    }

    if (msg.type === "await") {
        const w = watches.get(listTabId);
        if (!w) { sendResponse({ result: "noTab" }); return; }
        if (w.result) { sendResponse(w.result); return; }
        w.waiters.push(sendResponse);
        // 새 탭이 안 열리면 noTab 으로 끝냄
        setTimeout(() => { if (!w.adTabId) finish(listTabId, { result: "noTab" }); }, NEW_TAB_WAIT_MS);
        return true; // 비동기 응답
    }
});

// 새 탭이 열리면, 무장(arm)된 목록 탭이 연 것인지 확인
chrome.tabs.onCreated.addListener((tab) => {
    let listTabId = null;
    if (tab.openerTabId != null && watches.has(tab.openerTabId)) {
        listTabId = tab.openerTabId;
    } else {
        // noopener 로 열려 openerTabId 가 없는 경우: 방금(7초 안) 무장된 목록 탭이 하나뿐이면 그 탭 것으로 간주
        const recent = [...watches.entries()].filter(([, w]) => !w.adTabId && Date.now() - w.armedAt < NEW_TAB_WAIT_MS);
        if (recent.length === 1) listTabId = recent[0][0];
    }
    if (listTabId == null) return;
    const w = watches.get(listTabId);
    if (!w || w.adTabId) return;
    w.adTabId = tab.id;
    checkAdTab(listTabId, tab.id, w.autoCollect);
});

function finish(listTabId, res) {
    const w = watches.get(listTabId);
    if (!w || w.result) return;
    w.result = res;
    w.waiters.forEach((fn) => { try { fn(res); } catch (e) { /* 목록 탭이 닫힘 */ } });
    w.waiters = [];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function checkAdTab(listTabId, tabId, autoCollect) {
    const deadline = Date.now() + CHECK_TOTAL_MS;
    let url = "";
    let cleanPasses = 0; // "이미 적립" 문구 없이 검사를 마친 횟수

    while (Date.now() < deadline) {
        let tab;
        try { tab = await chrome.tabs.get(tabId); }
        catch (e) { finish(listTabId, { result: "closedByUser" }); return; }

        url = tab.url || tab.pendingUrl || url;
        if (tab.status !== "complete") { await sleep(400); continue; }

        let frames;
        try {
            frames = await chrome.scripting.executeScript({
                target: { tabId, allFrames: true },
                func: detectAlready,
                args: [ALREADY_RE.source]
            });
        } catch (e) {
            // 이동(리다이렉트) 중이거나 검사할 수 없는 페이지(chrome:// 등)
            await sleep(700);
            cleanPasses++;
            if (cleanPasses >= 3) break;
            continue;
        }

        if (frames.some((f) => f && f.result && f.result.already)) {
            try { await chrome.tabs.remove(tabId); } catch (e) { /* 이미 닫힘 */ }
            finish(listTabId, { result: "closed", url });
            return;
        }

        // 리다이렉트가 끝났는지 한 번 더 확인 (주소가 그대로면 완료로 판단)
        let again;
        try { again = await chrome.tabs.get(tabId); } catch (e) { finish(listTabId, { result: "closedByUser" }); return; }
        if ((again.url || "") === (tab.url || "") && again.status === "complete") break;
    }

    // 적립 가능한 광고 페이지로 판단 → 탭 유지
    let clicked = "";
    if (autoCollect) {
        try {
            const r = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: tryCollect });
            const hit = r.find((f) => f && f.result);
            clicked = hit ? hit.result : "";
        } catch (e) { /* 검사할 수 없는 페이지 */ }
    }
    finish(listTabId, { result: clicked ? "clicked" : "kept", url, clicked });
}

// ── 광고 탭 안에서 실행: 3.5초 동안 "1회만 적립" 팝업이 뜨는지 지켜봄 ──
async function detectAlready(reSource) {
    const re = new RegExp(reSource);
    const end = Date.now() + 3500;
    while (Date.now() < end) {
        const text = document.body ? document.body.innerText : "";
        if (re.test(text)) return { already: true };
        await new Promise((r) => setTimeout(r, 300));
    }
    return { already: false };
}

// ── 광고 탭 안에서 실행: 적립 버튼으로 보이는 것을 하나만 클릭 ──
function tryCollect() {
    const re = /(포인트|적립)\s*(받기|하기|받으러|적립)|클릭\s*적립|적립\s*받기/;
    const els = document.querySelectorAll("button, a, [role=button], input[type=button], input[type=submit]");
    for (const el of els) {
        const t = ((el.innerText || el.value || "") + "").replace(/\s+/g, " ").trim();
        if (!t || t.length > 20 || !re.test(t) || /1회만/.test(t)) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        el.click();
        return t;
    }
    return "";
}

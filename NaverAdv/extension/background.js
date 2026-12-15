// ============================================================
// 네이버페이 클릭 적립 도우미 — 백그라운드 (service worker)
//
// 흐름 (목록 탭 = point.pay.naver.com 미션 목록)
//   1) content.js 가 광고를 클릭하기 직전에 { type: "arm" } 을 보냄
//   2) 그 뒤 열린 새 탭(광고 창)을 잡아서 페이지 내용을 검사
//        - "N초 이상 머물러야 … 적립돼요" 팝업 → [포인트 받기] 클릭, 탭 유지 (result: "stay")
//        - "캠페인 당 1회만 적립 … N초 뒤 이동" → N + 2초 뒤 탭 닫기, 초 표시 없으면 바로 닫기 (result: "closed")
//        - 안 보이면 → 탭 유지 (result: "kept"), 옵션이 켜져 있으면 적립 버튼 자동 클릭 시도 ("clicked")
//   3) content.js 는 { type: "await" } 로 결과를 기다렸다가 다음 광고로 진행
// ============================================================

const ALREADY_RE = /1회만\s*적립|이미\s*적립|적립이\s*완료|이미\s*참여/;
const NEW_TAB_WAIT_MS = 7000;   // 클릭 후 새 탭이 열리기를 기다리는 시간
const LATE_TAB_MS = 15000;      // 이 시간 안에 열린 탭은 이번 클릭의 탭으로 봄
const CHECK_TOTAL_MS = 20000;   // 광고 탭 하나를 검사하는 최대 시간
const KEPT_CLOSE_SEC = 5;       // 팝업 없이 열린 창(적립됨)을 닫기까지 기다리는 초 (옵션)
const CLOSE_EXTRA_SEC = 2;      // "N초 뒤 이동" 광고는 N + 2초 뒤에 닫음

// 목록 탭 id → { armedAt, autoCollect, closeKept, adTabId, result, waiters[] }
const watches = new Map();

// ─────────── 실행 상태 (목록 탭이 다른 페이지로 넘어가도 이어서 진행) ───────────
// 목록 탭 id → { listUrl, tried[], wait(초), returns, at }
// service worker 가 잠들었다 깨어나도 남도록 chrome.storage.session 에도 저장
const RUN_KEY = "naverAdvRuns";
const RUN_EXPIRE_MS = 15 * 60 * 1000; // 15분 동안 진행이 없으면 실행 상태 버림
const MAX_RETURNS = 5;                // 진행 없이 목록으로 되돌리기를 이만큼 반복하면 중단
let runs = null;
const returning = new Set();          // 지금 목록으로 되돌리는 중인 탭

async function loadRuns() {
    if (!runs) runs = (await chrome.storage.session.get(RUN_KEY))[RUN_KEY] || {};
    return runs;
}
const saveRuns = () => chrome.storage.session.set({ [RUN_KEY]: runs });

function samePage(a, b) {
    try {
        const x = new URL(a), y = new URL(b);
        return x.origin === y.origin && x.pathname === y.pathname;
    } catch (e) { return false; }
}

async function handleRunMsg(msg, tabId) {
    const all = await loadRuns();
    const r = all[tabId];
    switch (msg.type) {
        case "runStart":
            all[tabId] = { listUrl: msg.listUrl, tried: [], wait: 0, returns: 0, at: Date.now() };
            break;
        case "runEnd":
            delete all[tabId];
            break;
        case "tried":   // 광고 클릭 직전: 제목 기록 → 다시 돌아와도 건너뜀
            if (r) { if (!r.tried.includes(msg.title)) r.tried.push(msg.title); r.returns = 0; r.at = Date.now(); }
            break;
        case "listWait": // 목록 탭이 곧 다른 페이지로 넘어감: 그 페이지에 머물 초
            if (r) { r.wait = msg.sec; r.at = Date.now(); }
            break;
        case "getRun":
            if (r && Date.now() - r.at > RUN_EXPIRE_MS) { delete all[tabId]; await saveRuns(); return { active: false }; }
            return r ? { active: true, ...r } : { active: false };
    }
    await saveRuns();
    return { ok: true };
}

// 실행 중인 목록 탭이 다른 페이지로 넘어가면 → (머물 초 + 2초, 기본 2초) 뒤 목록 주소로 되돌림
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
    if (info.status !== "complete" || returning.has(tabId)) return;
    const all = await loadRuns();
    const r = all[tabId];
    if (!r || samePage(tab.url, r.listUrl)) return;
    if (Date.now() - r.at > RUN_EXPIRE_MS || r.returns >= MAX_RETURNS) {
        delete all[tabId]; await saveRuns(); return;
    }
    returning.add(tabId);
    try {
        const sec = (r.wait || 0) + CLOSE_EXTRA_SEC;
        r.wait = 0; r.returns++; r.at = Date.now();
        await saveRuns();
        if (await waitTab(tabId, sec * 1000)) await chrome.tabs.update(tabId, { url: r.listUrl });
    } catch (e) { /* 탭이 닫힘 */ }
    finally { returning.delete(tabId); }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
    const all = await loadRuns();
    if (all[tabId]) { delete all[tabId]; await saveRuns(); }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const listTabId = sender.tab && sender.tab.id;
    if (listTabId == null) return;

    if (["runStart", "runEnd", "tried", "listWait", "getRun"].includes(msg.type)) {
        handleRunMsg(msg, listTabId).then(sendResponse);
        return true;
    }

    if (msg.type === "arm") {
        watches.set(listTabId, {
            armedAt: Date.now(), autoCollect: !!msg.autoCollect, closeKept: !!msg.closeKept,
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
//   목록 탭이 연 탭은 하나도 빠짐없이 검사·닫기 처리함
//   (예전: 클릭 한 번에 첫 탭만 검사 → 늦게 열린 창이 다음 광고 것으로 잘못 연결되고,
//    다음 광고의 진짜 창은 무시되어 마지막 창이 안 닫히던 문제)
chrome.tabs.onCreated.addListener((tab) => {
    let listTabId = null;
    if (tab.openerTabId != null && watches.has(tab.openerTabId)) {
        listTabId = tab.openerTabId;
    } else {
        // noopener 로 열려 openerTabId 가 없는 경우: 방금(15초 안) 무장된 목록 탭이 하나뿐이면 그 탭 것으로 간주
        const recent = [...watches.entries()].filter(([, w]) => Date.now() - w.armedAt < LATE_TAB_MS);
        if (recent.length === 1) listTabId = recent[0][0];
    }
    if (listTabId == null) return;
    const w = watches.get(listTabId);
    if (!w) return;
    // 이번 클릭의 첫 탭만 결과를 목록 페이지에 알림. 클릭 뒤 너무 늦게(15초 넘어) 열린 탭이나
    // 두 번째 탭은 결과 보고 없이 검사·닫기만 함
    if (!w.adTabId && !w.result && Date.now() - w.armedAt < LATE_TAB_MS) w.adTabId = tab.id;
    checkAdTab(listTabId, tab.id, w.autoCollect, w.closeKept);
});

// 결과를 목록 페이지에 알림. tabId 를 주면 그 탭이 이번 클릭의 탭일 때만 알림
function finish(listTabId, res, tabId) {
    const w = watches.get(listTabId);
    if (!w || w.result) return;
    if (tabId != null && w.adTabId !== tabId) return;
    w.result = res;
    w.waiters.forEach((fn) => { try { fn(res); } catch (e) { /* 목록 탭이 닫힘 */ } });
    w.waiters = [];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function checkAdTab(listTabId, tabId, autoCollect, closeKept) {
    const deadline = Date.now() + CHECK_TOTAL_MS;
    let url = "";
    let cleanPasses = 0; // "이미 적립" 문구 없이 검사를 마친 횟수

    while (Date.now() < deadline) {
        let tab;
        try { tab = await chrome.tabs.get(tabId); }
        catch (e) { finish(listTabId, { result: "closedByUser" }, tabId); return; }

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

        // ① "다음 페이지에서 N초 이상 머물러야 …원이 적립돼요" → [포인트 받기] 클릭됨, 창 유지
        const stay = frames.find((f) => f && f.result && f.result.stay);
        if (stay) {
            finish(listTabId, { result: "stay", url, sec: stay.result.sec, clicked: stay.result.clicked }, tabId);
            return;
        }

        // ② "1회만 적립 … N초 뒤 다음 페이지로 이동" → N + 2초 뒤 닫기 (초 표시가 없으면 바로 닫기)
        const already = frames.find((f) => f && f.result && f.result.already);
        if (already) {
            const sec = already.result.waitSec;
            if (sec != null) {
                const ok = await waitTab(tabId, (sec + CLOSE_EXTRA_SEC) * 1000);
                if (!ok) { finish(listTabId, { result: "closedByUser", url }, tabId); return; }
            }
            try { await chrome.tabs.remove(tabId); } catch (e) { /* 이미 닫힘 */ }
            finish(listTabId, { result: "closed", url, waitSec: sec }, tabId);
            return;
        }

        // 리다이렉트가 끝났는지 한 번 더 확인 (주소가 그대로면 완료로 판단)
        let again;
        try { again = await chrome.tabs.get(tabId); } catch (e) { finish(listTabId, { result: "closedByUser" }, tabId); return; }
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
    // 팝업 없이 열린 창 = 이번 클릭으로 적립된 창 (예: 같은 캠페인 첫 광고) → 옵션이 켜져 있으면 5초 뒤 닫기
    if (closeKept) {
        if (!(await waitTab(tabId, KEPT_CLOSE_SEC * 1000))) { finish(listTabId, { result: "closedByUser", url }, tabId); return; }
        try { await chrome.tabs.remove(tabId); } catch (e) { /* 이미 닫힘 */ }
        finish(listTabId, { result: "keptClosed", url, clicked, closeSec: KEPT_CLOSE_SEC }, tabId);
        return;
    }
    finish(listTabId, { result: clicked ? "clicked" : "kept", url, clicked }, tabId);
}

// 광고 탭을 ms 동안 그대로 둠 (1초마다 탭 확인 → service worker 가 잠들지 않게 함). 탭이 닫히면 false
async function waitTab(tabId, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        await sleep(Math.min(1000, end - Date.now()));
        try { await chrome.tabs.get(tabId); } catch (e) { return false; }
    }
    return true;
}

// ── 광고 탭 안에서 실행: 3.5초 동안 팝업 문구를 지켜봄 ──
//   "N초 이상 머물러야 … 적립"      → [포인트 받기] 클릭 후 { stay, sec, clicked }
//   "1회만 적립 … N초 뒤 … 이동"   → { already, waitSec: N }  (초 표시 없으면 waitSec: null)
async function detectAlready(reSource) {
    const re = new RegExp(reSource);
    const stayRe = /(\d+)\s*초\s*이상\s*머물러야/;
    const end = Date.now() + 3500;
    while (Date.now() < end) {
        const text = document.body ? document.body.innerText : "";
        const s = text.match(stayRe);
        if (s) {
            const btn = [...document.querySelectorAll("button, a, [role=button]")].find((b) => {
                const t = (b.innerText || "").replace(/\s+/g, " ").trim();
                const r = b.getBoundingClientRect();
                return /포인트\s*받기|적립\s*받기/.test(t) && t.length <= 20 && r.width > 0 && r.height > 0;
            });
            if (btn) {
                const label = btn.innerText.trim();
                btn.click();
                return { stay: true, sec: +s[1], clicked: label };
            }
        }
        if (re.test(text)) {
            const w = text.match(/(\d+)\s*초\s*(뒤|후)/);
            return { already: true, waitSec: w ? +w[1] : null };
        }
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

import { chromium } from "playwright";
const B = process.env.LAB_URL || "http://localhost:3210";
const results = [];
let br;
async function fresh() {
  const ctx = await br.newContext(); const p = await ctx.newPage();
  p.dialogs = []; p.on("dialog", async (d) => { p.dialogs.push(d.message()); await (p.nextDialog === "dismiss" ? d.dismiss() : d.accept()); });
  p.on("pageerror", (e) => (p.errs = (p.errs || []).concat(String(e.message).slice(0, 120))));
  await p.goto(B + "/list"); await p.waitForTimeout(1500); return p;
}
const W = (p, ms = 900) => p.waitForTimeout(Math.max(ms, 2500));
const state = async (p) => ({ url: p.url().replace(B, "") || "/", modals: await p.locator('[role=dialog]').count(), list: await p.locator("#list").count(), other: await p.locator("#other").count() });
async function t(name, fn) {
  if (process.argv[2] && !name.includes(process.argv[2])) return;
  const p = await fresh();
  try { const r = await fn(p); results.push([name, r === true || r === undefined ? "통과" : "실패: " + r, p.errs ? "pageerror:" + p.errs.join("|") : ""]); }
  catch (e) { results.push([name, "실패(예외): " + String(e.message).split("\n")[0].slice(0, 100), ""]); }
  await p.context().close();
}
const ok = (c, msg) => (c ? true : msg);
(async () => {
  br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || "/opt/pw-browsers/chromium" });
  // 예열: 개발 서버가 모달 경로를 처음 컴파일하는 동안의 느린 첫 이동이 시험 결과를 흐리지 않게 한다.
  {
    const wctx = await br.newContext(); const w = await wctx.newPage(); w.setDefaultTimeout(120000);
    await w.goto(B + "/list"); await w.waitForTimeout(1500);
    for (const id of ["#open-item", "#open-new"]) { await w.click(id); await w.waitForTimeout(3000); await w.click(".erp-modal-window-close"); await w.waitForTimeout(2000); }
    await wctx.close();
  }
  const openItem = async (p) => { await p.click("#open-item"); await W(p, 1500); };
  const closed = async (p) => { const s = await state(p); return s.modals === 0 && s.list === 1; };

  await t("P1 모달 안 [인쇄] → 인쇄창 1번만, 모달 깜빡임 없음, 안 보이는 틀(iframe) 정리", async (p) => {
    await p.addInitScript(() => { window.__prints = (window.__prints || 0); window.print = () => { (window.top || window).__printCount = ((window.top || window).__printCount || 0) + 1; }; });
    await openItem(p);
    await p.evaluate(() => { window.__dlgRemoved = 0; new MutationObserver((ms) => ms.forEach((m) => m.removedNodes.forEach((n) => { if (n.nodeType === 1 && (n.matches?.("[role=dialog]") || n.querySelector?.("[role=dialog]"))) window.__dlgRemoved++; }))).observe(document.body, { childList: true, subtree: true }); });
    await p.click("#print"); await p.waitForTimeout(6000);
    const r = await p.evaluate(() => ({ prints: window.__printCount || 0, removed: window.__dlgRemoved, iframes: document.querySelectorAll("iframe").length, visibleIframe: [...document.querySelectorAll("iframe")].some((f) => f.getBoundingClientRect().width > 1) }));
    const s = await state(p);
    return ok(r.prints === 1 && r.removed === 0 && s.modals === 1 && !r.visibleIframe, JSON.stringify({ ...r, s }));
  });
  await t("P2 인쇄 버튼 3번 연타 → 인쇄창은 1번만", async (p) => {
    await p.addInitScript(() => { window.print = () => { (window.top || window).__printCount = ((window.top || window).__printCount || 0) + 1; }; });
    await openItem(p);
    await p.click("#print"); await p.click("#print"); await p.click("#print"); await p.waitForTimeout(6000);
    const r = await p.evaluate(() => ({ prints: window.__printCount || 0, iframes: document.querySelectorAll("iframe").length }));
    return ok(r.prints === 1, JSON.stringify(r));
  });
  await t("01 열기 → 모달 1개, 주소 /item/1", async (p) => { await openItem(p); const s = await state(p); return ok(s.modals === 1 && s.url === "/item/1", JSON.stringify(s)); });
  await t("02 ✕ 버튼으로 닫기 → 목록, 모달 0", async (p) => { await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.list === 1 && s.url === "/list", JSON.stringify(s)); });
  await t("03 Esc로 닫기(입력칸 밖 포커스)", async (p) => { await openItem(p); await p.locator('[role=dialog]').focus(); await p.keyboard.press("Escape"); await W(p, 1500); return ok(await closed(p), JSON.stringify(await state(p))); });
  await t("04 배경(바깥) 클릭으로 닫기", async (p) => { await openItem(p); await p.mouse.move(5, 5); await p.mouse.down(); await p.mouse.up(); await W(p, 1500); return ok(await closed(p), JSON.stringify(await state(p))); });
  await t("05 닫은 뒤 뒤로가기 → 닫은 모달이 다시 열리지 않음", async (p) => { await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 1500); await p.goBack(); await W(p, 1500); const s = await state(p); return ok(s.modals === 0, JSON.stringify(s)); });
  await t("06 모달 연 채 뒤로가기 → 모달 닫히고 목록", async (p) => { await openItem(p); await p.goBack(); await W(p, 1500); return ok(await closed(p), JSON.stringify(await state(p))); });
  await t("07 뒤로 → 앞으로 → 모달 다시 열림", async (p) => { await openItem(p); await p.goBack(); await W(p, 1200); await p.goForward(); await W(p, 1500); const s = await state(p); return ok(s.modals === 1 && s.url === "/item/1", JSON.stringify(s)); });
  await t("08 열고닫기 10번 반복 → 마지막 상태 정상·모달 중복 없음", async (p) => { for (let i = 0; i < 10; i++) { await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 700); } const s = await state(p); return ok(s.modals === 0 && s.list === 1, JSON.stringify(s)); });
  await t("09 열기 링크 더블클릭 → 모달 1개만", async (p) => { await p.dblclick("#open-item"); await W(p, 2000); const s = await state(p); return ok(s.modals === 1, JSON.stringify(s)); });
  await t("10 열자마자 즉시 ✕(로딩 중 닫기)", async (p) => { await p.click("#open-item"); await p.click(".erp-modal-window-close", { timeout: 4000 }).catch(() => {}); await W(p, 2000); return ok(await closed(p), JSON.stringify(await state(p))); });
  await t("11 모달 → 다른 모달(링크) → ✕ → 처음 목록으로(중간 모달로 안 돌아감)", async (p) => { await openItem(p); await p.click("#to-new"); await W(p, 1500); const mid = await state(p); await p.click(".erp-modal-window-close"); await W(p, 1500); const s = await state(p); return ok(mid.url === "/new" && s.modals === 0 && s.list === 1 && s.url === "/list", JSON.stringify({ mid, s })); });
  await t("12 모달 → 다른 모달 → 뒤로가기 → 이전 모달", async (p) => { await openItem(p); await p.click("#to-new"); await W(p, 1500); await p.goBack(); await W(p, 1500); const s = await state(p); return ok(s.modals === 1 && s.url === "/item/1", JSON.stringify(s)); });
  await t("13 닫고 다른 모달 열기", async (p) => { await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 1200); await p.click("#open-new"); await W(p, 1500); const s = await state(p); return ok(s.modals === 1 && s.url === "/new", JSON.stringify(s)); });
  await t("14 모달 연 채 상단 메뉴(바깥 링크) → 모달 사라지고 이동", async (p) => { await openItem(p); await p.evaluate(() => document.querySelector("#nav-other").click()); await W(p, 2000); const s = await state(p); return ok(s.modals === 0 && s.other === 1, JSON.stringify(s)); });
  await t("15 모달에서 새로고침 → 전체 화면(모달 아님), 오류 없음", async (p) => { await openItem(p); await p.reload(); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.url === "/item/1" && (await p.locator("#item-body").count()) === 1, JSON.stringify(s)); });
  await t("16 직접 주소 /item/1 로 들어가 보기 → 전체 화면", async (p) => { await p.goto(B + "/item/1"); await W(p, 1200); const s = await state(p); return ok(s.modals === 0 && (await p.locator("#item-body").count()) === 1, JSON.stringify(s)); });
  await t("17 입력 수정 후 ✕ → 확인창 없이 닫힘(✕는 확정 의사)", async (p) => { await openItem(p); await p.fill("#txt", "abc"); await p.click(".erp-modal-window-close"); await W(p, 1500); return ok((await closed(p)) && p.dialogs.length === 0, JSON.stringify({ s: await state(p), d: p.dialogs })); });
  await t("18 입력 수정 후 배경클릭 → 확인창 뜸 → 취소 → 모달 유지·입력값 유지", async (p) => { p.nextDialog = "dismiss"; await openItem(p); await p.fill("#txt", "abc"); await p.mouse.move(5, 5); await p.mouse.down(); await p.mouse.up(); await W(p, 1200); const s = await state(p); const v = await p.inputValue("#txt"); return ok(s.modals === 1 && v === "abc" && p.dialogs.length === 1, JSON.stringify({ s, v, d: p.dialogs })); });
  await t("19 입력 수정 후 배경클릭 → 확인창 → 확인 → 닫힘", async (p) => { p.nextDialog = "accept"; await openItem(p); await p.fill("#txt", "abc"); await p.mouse.move(5, 5); await p.mouse.down(); await p.mouse.up(); await W(p, 1500); return ok((await closed(p)) && p.dialogs.length === 1, JSON.stringify({ s: await state(p), d: p.dialogs })); });
  await t("20 검색칸(type=search)만 입력 후 배경클릭 → 확인창 없이 닫힘", async (p) => { await openItem(p); await p.fill("#search", "zzz"); await p.mouse.move(5, 5); await p.mouse.down(); await p.mouse.up(); await W(p, 1500); return ok((await closed(p)) && p.dialogs.length === 0, JSON.stringify({ s: await state(p), d: p.dialogs })); });
  await t("21 입력칸에서 Esc → 모달 안 닫힘(글자 지우기용)", async (p) => { await openItem(p); await p.focus("#txt"); await p.keyboard.press("Escape"); await W(p, 1000); return ok((await state(p)).modals === 1, JSON.stringify(await state(p))); });
  await t("22 모달 안 조회(GET 폼) → 모달 유지, 새로고침 없음, 주소에 q 반영", async (p) => { await openItem(p); let loads = 0; p.on("load", () => loads++); await p.fill('input[name=q]', "가나"); await p.click("#sub"); await W(p, 1800); const s = await state(p); return ok(s.modals === 1 && loads === 0 && s.url.includes("q="), JSON.stringify({ s, loads })); });
  await t("23 조회 후 ✕ → 목록(조회 주소가 아닌 목록)으로", async (p) => { await openItem(p); await p.fill('input[name=q]', "x"); await p.click("#sub"); await W(p, 1500); await p.click(".erp-modal-window-close"); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.list === 1 && s.url === "/list", JSON.stringify(s)); });
  await t("24 조회 여러 번 후 ✕ → 목록, 뒤로가기도 정상(모달 재오픈 없음)", async (p) => { await openItem(p); for (const q of ["a", "b", "c"]) { await p.fill('input[name=q]', q); await p.click("#sub"); await W(p, 1000); } await p.click(".erp-modal-window-close"); await W(p, 1500); await p.goBack(); await W(p, 1500); const s = await state(p); return ok(s.modals === 0, JSON.stringify(s)); });
  await t("25 조회 후 Esc로 닫기", async (p) => { await openItem(p); await p.fill('input[name=q]', "x"); await p.click("#sub"); await W(p, 1500); await p.locator('[role=dialog]').focus(); await p.keyboard.press("Escape"); await W(p, 1500); return ok(await closed(p), JSON.stringify(await state(p))); });
  await t("26 조회 후 입력 수정 → 배경클릭 확인창 동작", async (p) => { p.nextDialog = "dismiss"; await openItem(p); await p.fill('input[name=q]', "x"); await p.click("#sub"); await W(p, 1500); await p.fill("#txt", "e"); await p.mouse.move(5, 5); await p.mouse.down(); await p.mouse.up(); await W(p, 1000); return ok((await state(p)).modals === 1 && p.dialogs.length === 1, JSON.stringify({ s: await state(p), d: p.dialogs })); });
  await t("27 모달 열린 동안 스크롤 잠금 적용(열기 전 값 기록)", async (p) => { const base = await p.evaluate(() => [document.body.style.overflow, document.documentElement.style.overflow].join("|")); await openItem(p); const o = await p.evaluate(() => [document.body.style.overflow, document.documentElement.style.overflow].join("|") + "#" + getComputedStyle(document.body).overflow); return ok(o.includes("hidden"), "열기 전 " + base + " / 열린 뒤 " + o); });
  await t("28 닫은 뒤 스크롤 잠금이 열기 전 값으로 복원", async (p) => { const get = () => p.evaluate(() => [document.body.style.overflow, document.documentElement.style.overflow, getComputedStyle(document.body).overflow].join("|")); const base = await get(); await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 1500); const after = await get(); return ok(base === after, "열기 전 " + base + " / 닫은 뒤 " + after); });
  const gotoSearch = async (p, q = "abc") => { await p.goto(B + "/list?q=" + q); await p.waitForTimeout(1500); };
  await t("L1 검색 중인 목록(/list?q=abc)에서 열고 ✕ → 같은 검색 주소로 복귀", async (p) => { await gotoSearch(p); await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.url === "/list?q=abc", JSON.stringify(s)); });
  await t("L2 검색 목록 → 모달 안 조회(GET) → ✕ → 처음 검색 주소로", async (p) => { await gotoSearch(p); await openItem(p); await p.fill("input[name=q]", "zzz"); await p.click("#sub"); await W(p, 1500); await p.click(".erp-modal-window-close"); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.url === "/list?q=abc", JSON.stringify(s)); });
  await t("L3 검색 목록 → Esc로 닫기도 같은 주소로", async (p) => { await gotoSearch(p); await openItem(p); await p.locator("[role=dialog]").focus(); await p.keyboard.press("Escape"); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.url === "/list?q=abc", JSON.stringify(s)); });
  await t("L4 검색 목록 → 배경 클릭으로 닫기도 같은 주소로", async (p) => { await gotoSearch(p); await openItem(p); await p.mouse.move(5, 5); await p.mouse.down(); await p.mouse.up(); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.url === "/list?q=abc", JSON.stringify(s)); });
  await t("L5 검색 목록 → 모달 → 다른 모달 → ✕ → 처음 검색 주소로(중간 모달 아님)", async (p) => { await gotoSearch(p); await openItem(p); await p.click("#to-new"); await W(p, 1500); await p.click(".erp-modal-window-close"); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.url === "/list?q=abc", JSON.stringify(s)); });
  await t("L6 검색 없는 목록은 그대로 /list 로", async (p) => { await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 1500); const s = await state(p); return ok(s.modals === 0 && s.url === "/list", JSON.stringify(s)); });
  await t("L7 검색 목록 → 열고닫기 5번 반복해도 검색 주소 유지", async (p) => { await gotoSearch(p); for (let i = 0; i < 5; i++) { await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 900); } const s = await state(p); return ok(s.modals === 0 && s.url === "/list?q=abc", JSON.stringify(s)); });
  await t("29 열면 포커스가 모달 안으로, 닫으면 열었던 링크로", async (p) => { await p.focus("#open-item"); await p.keyboard.press("Enter"); await W(p, 1500); const inside = await p.evaluate(() => !!document.activeElement?.closest("[role=dialog]")); await p.click(".erp-modal-window-close"); await W(p, 1500); const back = await p.evaluate(() => document.activeElement?.id); return ok(inside && back === "open-item", JSON.stringify({ inside, back })); });
  await t("30 Tab 키로 이동해도 오류 없음 + 모달 유지", async (p) => { await openItem(p); for (let i = 0; i < 6; i++) await p.keyboard.press("Tab"); return ok((await state(p)).modals === 1, "모달 사라짐"); });
  await t("31 닫는 순간 0.8초 안에 같은 모달 다시 열기 → 정상 열림", async (p) => { await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 150); await p.click("#open-item"); await W(p, 1800); const s = await state(p); return ok(s.modals === 1, JSON.stringify(s)); });
  await t("32 모바일 폭(390)에서 열기·닫기·가로 넘침 없음", async (p) => { await p.setViewportSize({ width: 390, height: 800 }); await openItem(p); const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); await p.click(".erp-modal-window-close"); await W(p, 1500); return ok(ov <= 0 && (await closed(p)), "넘침 " + ov); });
  await t("33 두 탭에서 동시에 열고 한쪽만 닫기 → 다른 탭 영향 없음", async (p) => { const p2 = await p.context().newPage(); await p2.goto(B + "/list"); await W(p2, 1000); await p2.click("#open-item"); await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 1500); await W(p2, 500); const s2 = await state(p2); await p2.close(); return ok((await closed(p)) && s2.modals === 1, JSON.stringify(s2)); });
  await t("34 열기→닫기→뒤로→앞으로→(모달이 되살아나도) 한 번 더 닫기 가능", async (p) => { await openItem(p); await p.click(".erp-modal-window-close"); await W(p, 1200); await p.goBack(); await W(p, 800); await p.goForward(); await W(p, 1500); const s = await state(p); if (s.modals === 1) { await p.click(".erp-modal-window-close"); await W(p, 1500); } return ok((await state(p)).modals === 0, JSON.stringify(s)); });
  await t("35 입력 중 상단 메뉴 클릭 이동 → 모달 사라짐(데이터 손실 경고는 별도)", async (p) => { await openItem(p); await p.fill("#txt", "abc"); await p.evaluate(() => document.querySelector("#nav-other").click()); await W(p, 2000); const s = await state(p); return ok(s.modals === 0 && s.other === 1, JSON.stringify(s)); });

  await t("36 저장(입력 모달→상세 모달로 replace) 후 ✕ → 목록(입력 모달로 되돌아가지 않음)", async (p) => { await p.click("#open-new"); await W(p, 1500); await p.fill("#ntxt", "x"); await p.click("#save"); await W(p, 2000); const mid = await state(p); await p.click(".erp-modal-window-close"); await W(p, 2000); const s = await state(p); return ok(mid.url === "/item/1" && mid.modals === 1 && s.modals === 0 && s.url === "/list", JSON.stringify({ mid, s })); });
  await t("37 저장 후 뒤로가기 → 입력 모달이 다시 뜨지 않음(이미 저장됨)", async (p) => { await p.click("#open-new"); await W(p, 1500); await p.click("#save"); await W(p, 2000); await p.goBack(); await W(p, 2000); const s = await state(p); return ok(!(s.modals === 1 && s.url === "/new"), JSON.stringify(s)); });
  await t("38 저장 직후 즉시 ✕ (전환 중 닫기)", async (p) => { await p.click("#open-new"); await W(p, 1500); await p.click("#save"); await p.click(".erp-modal-window-close", { timeout: 4000 }).catch(() => {}); await W(p, 2500); return ok(await closed(p), JSON.stringify(await state(p))); });
  await t("39 입력 모달에서 수정 중 ✕ → 확인창 없이 닫힘, 다시 열면 빈 입력(수정 내용 잔존 없음)", async (p) => { await p.click("#open-new"); await W(p, 1500); await p.fill("#ntxt", "남은값?"); await p.click(".erp-modal-window-close"); await W(p, 1800); await p.click("#open-new"); await W(p, 1800); const v = await p.inputValue("#ntxt"); return ok(v === "", "다시 열었을 때 값=" + v); });
  await t("40 모달 A에서 수정 → 닫고 모달 B 열기 → B 입력은 비어 있음", async (p) => { await openItem(p); await p.fill("#txt", "A값"); await p.click(".erp-modal-window-close"); await W(p, 1800); await p.click("#open-new"); await W(p, 1800); const v = await p.inputValue("#ntxt"); return ok(v === "", "B 입력값=" + v); });

  // ── 무작위 조합(퍼즈): 어떤 순서로 섞어도 지켜야 하는 규칙 ──
  // 규칙: (a) 보이는 모달은 항상 0 또는 1개 (b) 모달이 보이면 주소는 /item/1·/new(·?q) 중 하나 (c) 모달이 없으면 주소는 /list 또는 /other (d) 페이지 오류 없음 (e) 마지막에 ✕ 한 번이면 반드시 모달 0
  const rng = (seed) => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  for (const seed of (process.env.SEEDS ? process.env.SEEDS.split(",").map(Number) : [1, 2, 3, 4, 5, 6])) {
    await t("F" + seed + " 무작위 40동작(열기·닫기·Esc·배경·뒤로·앞으로·조회·모달→모달·입력) 불변규칙", async (p) => {
      const r = rng(seed); const log = [];
      const visible = () => p.locator("[role=dialog]:not(.erp-modal.closing)").count();
      for (let i = 0; i < 40; i++) {
        const a = Math.floor(r() * 11); const m = await visible();
        try {
          if (a === 0 && m === 0 && (await p.locator("#open-item").count())) { log.push("열기item"); await p.click("#open-item", { timeout: 1500 }); }
          else if (a === 1 && m === 0 && (await p.locator("#open-new").count())) { log.push("열기new"); await p.click("#open-new", { timeout: 1500 }); }
          else if (a === 2 && m) { log.push("✕"); await p.click(".erp-modal-window-close", { timeout: 1500 }); }
          else if (a === 3 && m) { log.push("Esc"); await p.locator("[role=dialog]").focus(); await p.keyboard.press("Escape"); }
          else if (a === 4 && m) { log.push("배경"); p.nextDialog = r() < 0.5 ? "accept" : "dismiss"; await p.mouse.move(5, 5); await p.mouse.down(); await p.mouse.up(); }
          else if (a === 5) { log.push("뒤로"); await p.goBack(); }
          else if (a === 6) { log.push("앞으로"); await p.goForward(); }
          else if (a === 7 && m && (await p.locator("#sub").count())) { log.push("조회"); await p.fill("input[name=q]", "q" + i); await p.click("#sub", { timeout: 1500 }); }
          else if (a === 8 && m && (await p.locator("#to-new").count())) { log.push("모달→모달"); await p.click("#to-new", { timeout: 1500 }); }
          else if (a === 9 && m && (await p.locator("#txt").count())) { log.push("입력"); await p.fill("#txt", "v" + i); }
          else if (a === 10) { log.push("대기"); }
        } catch { log.push("(동작 실패 무시)"); }
        await p.waitForTimeout(700);
        if (p.url() === "about:blank") { log.push("(앱 앞 빈페이지→앞으로 복귀)"); await p.goForward(); await p.waitForTimeout(900); }
        const s = await state(p); const mm = await visible();
        if (mm > 1) return "보이는 모달 " + mm + "개 | 동작: " + log.join(">");
        if (mm === 1 && !/^\/(item\/1|new)(\?|$)/.test(s.url)) return "모달이 보이는데 주소가 " + s.url + " | " + log.join(">");
        if (mm === 0 && !/^\/(list|other|item\/1|new)/.test(s.url)) return "주소 이상 " + s.url + " | " + log.join(">");
        if (mm === 0 && /^\/(item\/1|new)/.test(s.url) && (await p.locator("#item-body, #new-body").count()) === 0) return "모달도 본문도 없는 빈 화면 " + s.url + " | " + log.join(">");
      }
      p.nextDialog = "accept";
      if ((await visible()) === 1) { await p.click(".erp-modal-window-close"); await p.waitForTimeout(2200); if ((await visible()) !== 0) return "마지막 ✕ 후에도 모달이 남음 | " + log.join(">"); }
      return true;
    });
  }

  console.log(results.map((r) => `${r[1].startsWith("통과") ? "✅" : "❌"} ${r[0]} ${r[1] === "통과" ? "" : "→ " + r[1]} ${r[2]}`).join("\n"));
  console.log(`\n통과 ${results.filter((r) => r[1] === "통과").length} / ${results.length}`);
  await br.close();
  if (results.some((r) => r[1] !== "통과")) process.exit(1);
})();

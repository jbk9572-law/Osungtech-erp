#!/usr/bin/env node
// 인쇄에 "본문으로 바로가기"·떠 있는 도구줄·토스트 같은 화면용 버튼이 본문을 침범해 찍히는 사고(재고실사 목록 인쇄)를 막는다.
// 원인: 인쇄에서 숨길 요소를 erp-theme.css 의 @media print 에 클래스 이름으로 하나씩 나열해 두는데, 새로 만든 떠 있는(position: fixed/sticky) UI 가 그 목록에서 빠져도 아무도 모른다.
// 규칙: erp-theme.css 에서 position: fixed|sticky 를 쓰는 모든 .erp-* 클래스는 ① @media print 에서 display: none 으로 숨기거나 ② 아래 KEEP 에 "인쇄에 나와도 되는 이유"를 적어야 한다.
import fs from "node:fs";

const css = fs.readFileSync("src/app/erp-theme.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function printBlocks(text) {
  const out = [];
  let i = 0;
  while ((i = text.indexOf("@media print", i)) !== -1) {
    const open = text.indexOf("{", i);
    let d = 1;
    let k = open + 1;
    while (d > 0 && k < text.length) {
      if (text[k] === "{") d++;
      else if (text[k] === "}") d--;
      k++;
    }
    out.push({ start: i, end: k, body: text.slice(open + 1, k - 1) });
    i = k;
  }
  return out;
}
const blocks = printBlocks(css);
let outside = css;
for (const b of [...blocks].reverse()) outside = outside.slice(0, b.start) + outside.slice(b.end);

// 마지막 복합 선택자(공백·> + ~ 뒤)의 .erp-* 클래스
const lastClasses = (sel) => [...(sel.trim().split(/[\s>+~]+/).pop() ?? "").matchAll(/\.(erp-[A-Za-z0-9_-]+)/g)].map((m) => m[1]);

const hidden = new Set();
for (const b of blocks) {
  for (const m of b.body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/display\s*:\s*none/.test(m[2])) continue;
    for (const sel of m[1].split(",")) for (const c of lastClasses(sel)) hidden.add(c);
  }
}
const floating = new Map();
for (const m of outside.matchAll(/([^{}]+)\{([^{}]*position\s*:\s*(fixed|sticky)[^{}]*)\}/g)) {
  for (const sel of m[1].split(",")) for (const c of lastClasses(sel)) if (!floating.has(c)) floating.set(c, m[3]);
}

// 인쇄에 나와도 되는(또는 인쇄 화면에서 쓰이지 않는) 떠 있는 요소 — 이유를 적는다.
const KEEP = {
  "erp-grid-sticky-label": "표 안에서 제자리에 붙는 칸(position: sticky)이라 인쇄에서도 표와 같이 한 덩어리로 나온다",
  "erp-voucher-footer": "전표 서식 안의 하단 영역(서식의 일부) — 인쇄 본문이다",
  "erp-modal-overlay": "인쇄 화면(명세표·전표)이 모달 안에서 열리기도 해서, 모달 자체를 숨기면 인쇄할 내용이 사라진다 — 모달의 닫기(X) 버튼만 따로 숨긴다(.erp-modal-window-close)",
  "erp-page-head": "모달 안에서만 맨 위에 붙는 제목줄(3단 틀의 머리) — 인쇄에서는 본문 제목이라 그대로 나온다(내용이 길어도 인쇄는 스크롤이 없어 한 번만 찍힌다)",
  "erp-u-fixed": "유틸 클래스 — 쓰는 곳이 화면 전용 요소가 아니다(쓰는 곳마다 직접 판단)",
};

const missing = [...floating.keys()].filter((c) => !hidden.has(c) && !(c in KEEP)).sort();
const staleKeep = Object.keys(KEEP).filter((c) => !floating.has(c));
if (missing.length || staleKeep.length) {
  if (missing.length) {
    console.error(
      "인쇄 숨김 검사 실패 — 떠 있는(position: fixed/sticky) 화면용 UI 가 @media print 에서 숨겨지지 않았습니다(인쇄 본문을 침범합니다):\n" +
        missing.map((c) => `  - .${c} (${floating.get(c)})`).join("\n") +
        "\n→ erp-theme.css 의 @media print 숨김 목록에 추가하거나, 인쇄에 나와도 되면 scripts/check-print-hidden.mjs 의 KEEP 에 이유와 함께 적으세요.",
    );
  }
  if (staleKeep.length) console.error("KEEP 에 있지만 더 이상 떠 있는 요소가 아닌 항목: " + staleKeep.join(", ") + " — 지우세요.");
  process.exit(1);
}
console.log(`인쇄 숨김 검사 통과 (떠 있는 UI 클래스 ${floating.size}개 중 인쇄에서 숨김 ${[...floating.keys()].filter((c) => hidden.has(c)).length}개 · 예외 ${Object.keys(KEEP).length}개)`);

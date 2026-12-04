#!/usr/bin/env node
// 인쇄 화면(print/page.tsx)은 목록에서 눌렀을 때 새 탭이 아니라 모달로 떠야 한다 — 그러려면 @modal/(.)같은경로/page.tsx(가로채기)가 있어야 한다.
// 가로채기를 빼먹으면 그 화면만 탭으로 떠 버린다(지급결의양식 등). 새 print 화면을 만들면 가로채기도 같이 만들고,
// 인쇄창만 바로 띄우는 화면(printInPlace)처럼 모달이 필요 없는 곳은 이유와 함께 EXEMPT에 적는다.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dash = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "app", "(dashboard)");
const EXEMPT = {
  "paper-calc/print": "printInPlace(숨은 iframe)로 인쇄창만 띄움 — 모달 불필요",
  "inventory/count/print": "PrintInPlaceButton(숨은 iframe)으로 인쇄창만 띄움 — 모달 불필요",
};
const errors = [];
let checked = 0;
function walk(dir, rel) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name === "@modal") continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.name === "print" && existsSync(path.join(dir, e.name, "page.tsx"))) {
      checked++;
      if (r in EXEMPT) continue;
      const parts = r.split("/");
      const mod = path.join(dash, "@modal", `(.)${parts[0]}`, ...parts.slice(1), "page.tsx");
      if (!existsSync(mod)) errors.push(`${r}: 모달 가로채기(@modal/(.)${r}/page.tsx)가 없습니다 — 탭으로 떠 버립니다`);
    }
    walk(path.join(dir, e.name), r);
  }
}
walk(dash, "");
if (errors.length) {
  console.error("인쇄 화면 모달 가로채기 검사 실패:\n" + errors.map((e) => "  - " + e).join("\n"));
  process.exit(1);
}
console.log(`인쇄 화면 모달 가로채기 검사 통과 (인쇄 화면 ${checked}개)`);

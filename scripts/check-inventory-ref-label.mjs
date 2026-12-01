#!/usr/bin/env node
// 재고 입출고 기록(get_product_ledger_rows)을 화면·엑셀로 보여 주는 곳은 모두 공용 함수 resolveInventoryReferences(src/lib/inventory-reference.ts)로
// "구분·거래처·설명"을 만들어야 한다 — 화면마다 따로 풀면 어떤 화면은 "-"로만 나와 무슨 기록인지 알 수 없다(MC10 사례).
// 재고실사·수기 조정처럼 구분이 이미 정해진 일부 목록만 보여 주는 화면은 ALLOWLIST 에 이유와 함께 적는다.
import fs from "node:fs";
import path from "node:path";

const ALLOWLIST = {
  "src/lib/inventory-count-data.ts": "재고실사 회차 목록(이력·상세 공용 조회) — 구분이 재고실사로 정해져 있고 잔량 계산에만 이 함수를 쓴다",
  "src/app/(dashboard)/settings/audit-log/page.tsx": "수기 재고 조정 탭 — 구분이 재고 조정으로 정해져 있고 잔량 계산에만 이 함수를 쓴다",
  "src/app/(dashboard)/inventory/actions.ts": "서버 액션(화면을 그리지 않음)",
};
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !full.includes("database.types")) out.push(full);
  }
  return out;
}
const problems = [];
for (const f of walk("src")) {
  const rel = f.split(path.sep).join("/");
  const s = fs.readFileSync(f, "utf8");
  if (!s.includes("get_product_ledger_rows")) continue;
  if (ALLOWLIST[rel]) continue;
  if (!s.includes("resolveInventoryReferences")) problems.push(rel);
}
if (problems.length) {
  console.error("재고 입출고 기록을 보여 주면서 공용 함수(resolveInventoryReferences)를 안 쓰는 곳:\n  " + problems.join("\n  ") + "\n구분·설명은 src/lib/inventory-reference.ts 로 만드세요. 일부 목록 전용 화면이면 scripts/check-inventory-ref-label.mjs 의 ALLOWLIST 에 이유와 함께 추가합니다.");
  process.exit(1);
}
console.log("check-inventory-ref-label: OK");

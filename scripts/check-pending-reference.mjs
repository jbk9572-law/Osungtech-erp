#!/usr/bin/env node
// 예정 입고/출고(sumPendingByProduct)는 "같은 전표의 기록을 먼저 합쳐" 센다 — 미래 입고를 수정·삭제할 때 남는 되돌림 기록(−)을 출고로 잘못 세지 않으려고.
// 그러려면 입출고 기록을 읽는 쪽이 reference 열도 같이 읽어야 한다. 빠뜨리면 조용히 옛 방식(부호만 보고 나눔)으로 돌아가 "입고만 있는데 예정 출고가 보이는" 오류가 다시 생긴다.
import fs from "node:fs";
import path from "node:path";

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(full);
  }
  return out;
}
const problems = [];
for (const f of walk("src")) {
  const rel = f.split(path.sep).join("/");
  if (rel === "src/lib/pending-stock.ts") continue;
  const s = fs.readFileSync(f, "utf8");
  if (!s.includes("sumPendingByProduct(")) continue;
  const selects = [...s.matchAll(/\.select\(\s*"([^"]*)"/g)].map((m) => m[1]).filter((q) => q.includes("product_id") && q.includes("type") && q.includes("quantity"));
  if (selects.length === 0 || selects.some((q) => !q.includes("reference"))) {
    problems.push(`${rel}: 예정 재고를 세는데 입출고 기록 조회에 reference 열이 없습니다 — .select("product_id, type, quantity, reference") 로 읽으세요.`);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("check-pending-reference: OK");

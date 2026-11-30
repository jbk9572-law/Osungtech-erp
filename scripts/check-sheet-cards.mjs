// 오른쪽 상세 패널(DetailSideShell·BalanceSidePanel)이 있는 목록의 카드는 <Link className="erp-row-card">로 곧바로 이동하면 안 된다 —
// 상세·수정 겸용 페이지가 열려 "상세보기가 수정으로 넘어가는" 증상이 된다. 공용 SheetCard(카드를 누르면 읽기 전용 시트)를 쓴다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}
const bad = [];
let checked = 0;
for (const f of walk("src")) {
  const s = readFileSync(f, "utf8");
  if (!/DetailSideShell|BalanceSidePanel/.test(s) || f.endsWith("detail-side-shell.tsx")) continue;
  checked++;
  if (/<Link[^>]*className=(?:"erp-row-card"|\{`erp-row-card)/.test(s)) bad.push(f);
}
if (bad.length) {
  console.error("카드 시트 검사 실패 — 상세 패널이 있는 목록의 카드가 <Link>로 바로 이동합니다(공용 SheetCard를 쓰세요):\n" + bad.map((f) => "  - " + f).join("\n"));
  process.exit(1);
}
console.log(`카드 시트 검사 통과 (상세 패널이 있는 목록 ${checked}개, 카드 직접 이동 없음)`);

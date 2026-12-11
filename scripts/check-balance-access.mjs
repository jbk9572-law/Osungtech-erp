#!/usr/bin/env node
// 거래처 미수·미지급 잔액을 읽어 화면으로 보내는 코드는 부서별 "잔액·연체 정보 보기" 권한(canViewPartyBalance / canViewPage)을 먼저 확인해야 한다.
// 사례: 전표 입력의 거래처 요약 줄(party-balance-actions)과 거래처 정보 줄(party-context-actions)이 이 확인을 빠뜨려,
// 미수금 화면을 못 보는 부서도 전표 입력창에서 잔액을 볼 수 있었다 — 한 곳을 고치고 같은 패턴의 다른 곳을 놓친 전형.
// 규칙: getCustomerBalance / getSupplierBalance / getSubcontractorBalance 를 호출하는 src 파일은 canViewPartyBalance 또는 canViewPage 를 함께 써야 한다.
//       의도적으로 권한 없이 쓰는 곳은 아래 ALLOW 에 "이유"와 함께 적는다.
import fs from "node:fs";
import path from "node:path";

const ALLOW = {
  "src/lib/ar-ap.ts": "잔액 계산 함수 정의 파일(호출하는 쪽이 권한을 확인한다)",
  "src/app/(dashboard)/sales/[id]/print/page.tsx": "거래명세표에 잔액을 찍는 기능(거래처에 건네는 서류) — 업무 기능이라 권한과 별개. 필요하면 정책을 정해 바꾼다",
  "src/app/(dashboard)/purchases/[id]/print/page.tsx": "발주서 인쇄의 잔액 표기 — 위와 같은 이유",
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const problems = [];
let checked = 0;
for (const file of walk("src")) {
  const code = stripComments(fs.readFileSync(file, "utf8"));
  if (!/\bget(?:Customer|Supplier|Subcontractor)Balance\s*\(/.test(code)) continue;
  checked++;
  if (file in ALLOW) continue;
  if (!/canViewPartyBalance|canViewPage/.test(code)) problems.push(file);
}
const stale = Object.keys(ALLOW).filter((f) => !fs.existsSync(f));
if (problems.length || stale.length) {
  if (problems.length) console.error("잔액 권한 검사 실패 — 잔액을 읽는데 부서 권한(canViewPartyBalance/canViewPage) 확인이 없습니다:\n" + problems.map((f) => `  - ${f}`).join("\n") + "\n→ src/lib/party-balance-access.ts 의 canViewPartyBalance 를 쓰세요(의도적이면 scripts/check-balance-access.mjs 의 ALLOW 에 이유와 함께).");
  if (stale.length) console.error("ALLOW 에 있는데 없는 파일: " + stale.join(", "));
  process.exit(1);
}
console.log(`잔액 권한 검사 통과 (잔액 함수를 쓰는 파일 ${checked}개 모두 권한 확인 또는 허용 목록)`);

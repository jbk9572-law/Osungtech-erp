#!/usr/bin/env node
// 전표 입력 폼(매입·매출)의 머리 칸이 갈라지지 않게 막는다.
//  1) 칸 이름은 src/lib/voucher-labels.ts 사전에서만 쓴다 — 라벨에 "거래일자·배송방법·납품방법" 같은 글자를 직접 쓰면 위반.
//     (전례: 매출 전표는 "거래일자·배송방법", 매입 전표 안 동시등록 출고 칸은 "출고일자·납품방법"으로 따로 놀았다.)
//  2) 거래처 칸(공급처·출고처)은 fieldStateClass 로 "필수/✓" 상태를 표시한다 — 빠지면 위반.
//  3) 동시등록 출고 칸(erp-vf-s-*)을 쓰면 격자에 erp-vh-pair(좌우 반반) 규칙이 같이 있어야 한다.
//   node scripts/check-voucher-form.mjs [파일...]   (파일을 주면 그 파일만 검사 — 검사기 자체 확인용)
import fs from "node:fs";

const DEFAULT_FILES = ["src/components/new-purchase-form.tsx", "src/components/new-sale-form.tsx"];
const files = process.argv.slice(2).length > 0 ? process.argv.slice(2) : DEFAULT_FILES;
const TERMS = ["공급처", "출고처", "매입일자", "거래일자", "출고일자", "입고방법", "배송방법", "납품방법", "입고창고", "출고창고"];
const PARTY_IDS = ["purchase-supplier", "purchase-sale-customer", "sale-customer"];

const problems = [];
for (const file of files) {
  const s = fs.readFileSync(file, "utf8");
  // 1) 라벨 글자 직접 쓰기
  for (const m of s.matchAll(/<label\b[^>]*>\s*([^<{]+?)\s*<\/label>/g)) {
    if (TERMS.includes(m[1])) problems.push(`${file}: 라벨 "${m[1]}"을 직접 썼습니다 — VOUCHER_LABELS 사전을 쓰세요`);
  }
  // 2) 거래처 칸 필수 표시
  for (const id of PARTY_IDS) {
    const at = s.indexOf(`htmlFor="${id}"`);
    if (at < 0) continue;
    const open = s.lastIndexOf("<div className=", at);
    if (open < 0 || !s.slice(open, at).includes("fieldStateClass(")) problems.push(`${file}: "${id}" 칸에 fieldStateClass(필수/✓ 표시)가 없습니다`);
  }
  // 3) 동시등록 칸 ↔ 좌우 반반
  if (s.includes("erp-vf-s-") && !s.includes("erp-vh-pair")) problems.push(`${file}: 동시등록 출고 칸(erp-vf-s-*)이 있는데 격자에 erp-vh-pair 가 없습니다`);
}
if (problems.length > 0) {
  console.error("전표 폼 머리 칸 검사 실패:\n" + problems.map((p) => "  - " + p).join("\n"));
  process.exit(1);
}
console.log(`전표 폼 머리 칸 검사 통과 (검사한 파일 ${files.length}개, 위반 없음)`);

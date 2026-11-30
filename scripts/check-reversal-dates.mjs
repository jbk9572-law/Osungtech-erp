#!/usr/bin/env node
// 재고 "되돌림/취소" 기록은 transaction_date 를 원래 전표 날짜로 직접 찍어야 한다.
// 안 찍으면 DB가 "기록한 날"로 자동 채워서, 미래 날짜 전표를 삭제·수정할 때 수불부·기준일 재고·예정 재고가 날짜 순서로 틀어진다(MC10 사례, 마이그레이션 290).
// 모든 마이그레이션에서 함수의 "최종 정의"를 찾아, reference 에 reversal/cancel/return 이 들어간 inventory_transactions insert 에 transaction_date 가 없으면 실패한다.
// 정말 "기록한 날"이 맞는 경우(실제 반환 시점 등)는 ALLOWLIST 에 이유와 함께 적는다.
import fs from "node:fs";
import path from "node:path";

const dir = "supabase/migrations";
const ALLOWLIST = {
  stock_loan_return: "일시반출 반납은 실제로 돌아온 날(기록한 날)이 맞다",
  process_step_return: "공정 반납은 실제 반환 시점(기록한 날)이 맞다",
  work_order_delete: "작업지시 삭제 시 자재 반환 시점 — 원래 날짜로 맞출지 확인 필요(기준선으로 허용, 이유 확정되면 고칠 것)",
};

const latest = new Map();
for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
  const s = fs.readFileSync(path.join(dir, f), "utf8");
  for (const m of s.matchAll(/create (?:or replace )?function public\.(\w+)\(/gi)) {
    const end = s.indexOf("$$;", m.index);
    if (end !== -1) latest.set(m[1], { file: f, body: s.slice(m.index, end + 3) });
  }
}

const problems = [];
for (const [name, { file, body }] of latest) {
  for (const ins of body.matchAll(/insert into public\.inventory_transactions\s*\(([^)]*)\)([\s\S]*?);/gi)) {
    const [, cols, rest] = ins;
    const ref = rest.match(/'([a-z_]*(?:reversal|cancel|return|delete)[a-z_]*):?'/i);
    if (!ref) continue;
    const key = ref[1].replace(/:$/, "");
    if (ALLOWLIST[key]) continue;
    if (!/transaction_date/.test(cols)) problems.push(`${name} (${file}): '${ref[1]}' 되돌림 기록에 transaction_date 가 없습니다`);
  }
}
if (problems.length) {
  console.error("되돌림/취소 기록의 거래일(transaction_date)이 빠진 곳:\n  " + problems.join("\n  ") + "\n원래 전표 날짜를 직접 찍으세요(마이그레이션 290 참고). 기록한 날이 맞는 경우만 scripts/check-reversal-dates.mjs 의 ALLOWLIST 에 이유와 함께 추가합니다.");
  process.exit(1);
}
console.log("check-reversal-dates: OK");

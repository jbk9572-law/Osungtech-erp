#!/usr/bin/env node
// 부가세는 "줄별 계산"이다 — 줄(품목)마다 반올림해서 더한다(lib/tax.ts calcOrderVat, DB는 sum(round(줄 금액 × 0.1))).
// 합계에 한 번만 곱하면 인쇄된 줄을 더한 값과 1원씩 어긋나 미수금·신고서·전표 합계가 서로 달라진다(마이그레이션 316 사례).
// 이 검사는 그 실수가 다시 생기는 두 가지 모양을 막는다:
//  1) 화면·서버 코드에서 calcVat(...)·calcVatForTaxType(...)의 인자에 reduce/sum 합계를 바로 넣는 것
//  2) 316 이후 마이그레이션에서 round(sum(… ) * 0.1) 처럼 합계에 곱하는 SQL
import fs from "node:fs";
import path from "node:path";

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
  fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return;
    if (/calcVat(ForTaxType)?\([^)]*\b(reduce|\.sum)\(/.test(line)) problems.push(`${rel}:${i + 1}  ${line.trim().slice(0, 120)}`);
  });
}
const migDir = "supabase/migrations";
for (const f of fs.readdirSync(migDir).sort()) {
  const n = Number(f.slice(0, 14));
  if (!(n >= 316)) continue;
  fs.readFileSync(path.join(migDir, f), "utf8").split("\n").forEach((line, i) => {
    if (/^\s*--/.test(line)) return;
    if (/round\(\s*sum\(/i.test(line) && /\*\s*0\.1/.test(line)) problems.push(`${migDir}/${f}:${i + 1}  ${line.trim().slice(0, 120)}`);
  });
}
if (problems.length) {
  console.error("부가세를 합계에 한 번만 곱하는 곳(줄별 계산이어야 함):\n  " + problems.join("\n  ") + "\n줄마다 calcVat 하거나 calcOrderVat(줄 금액 목록, 과세구분)을 쓰세요. SQL은 sum(round(줄 금액 * 0.1)) 입니다.");
  process.exit(1);
}
console.log("check-vat-per-line: OK");

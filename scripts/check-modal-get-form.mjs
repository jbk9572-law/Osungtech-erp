#!/usr/bin/env node
// 모달 안의 조회 폼(<form method="get">)을 브라우저 기본 제출로 두면 페이지가 통째로 새로 불러와져 모달이 풀린다
// (재고현황 → 품목 입출고내역 모달에서 월 조회 시 재현). 해결은 모달 셸(registration-modal-shell) 한 곳에서 GET 폼 제출을 앱 안 이동으로
// 바꾸는 것이다 — 이 검사는 누군가 그 처리를 지우거나, 셸이 쓰는 공용 함수 파일을 없애는 일을 막는다.
// 그리고 GET 폼은 method="get"을 꼭 명시해야 위 처리가 적용되므로, action 이 문자열 경로인데 method 가 없는 폼도 잡는다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const problems = [];

const shell = readFileSync(path.join(ROOT, "components/erp/registration-modal-shell.tsx"), "utf8");
if (!shell.includes("softGetUrlFromSubmit") || !/onSubmit=\{[\s\S]*?router\.replace\(url\)/.test(shell)) {
  problems.push("components/erp/registration-modal-shell.tsx: GET 폼 제출을 앱 안 이동으로 바꾸는 onSubmit 처리(softGetUrlFromSubmit + router.replace)가 없습니다 — 모달 안 조회가 모달을 풀어 버립니다.");
}

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx") && !p.endsWith(".test.tsx")) out.push(p);
  }
  return out;
}
let files = 0;
for (const f of walk(ROOT)) {
  files++;
  const s = readFileSync(f, "utf8");
  for (const m of s.matchAll(/<form\b([^>]*?)>/gs)) {
    const attrs = m[1];
    if (/\baction=["'`]\//.test(attrs) && !/\bmethod=/.test(attrs)) {
      problems.push(`${path.relative(ROOT, f)}:${s.slice(0, m.index).split("\n").length}: 문자열 action 폼에 method 가 없습니다 — 조회 폼이면 method="get"을 명시하세요.`);
    }
  }
}
if (problems.length) {
  console.error("모달 조회 폼 검사 실패:\n" + problems.map((p) => "  - " + p).join("\n"));
  process.exit(1);
}
console.log(`모달 조회 폼 검사 통과 (검사한 파일 ${files}개, 위반 없음)`);

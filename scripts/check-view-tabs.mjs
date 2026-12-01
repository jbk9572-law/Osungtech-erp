#!/usr/bin/env node
// "보기 전환 탭 줄"(반출 중|전체 이력, 창고 목록|이동 이력 …)을 화면마다 <nav className="erp-subtabs"> 로 손으로 짜지 못하게 한다.
// 이전에는 일시반출·발주 상태·월별 리포트·실사 작업 화면이 같은 마크업을 각자 들고 있었다 — 공용 ViewTabs(components/erp/view-tabs.tsx)만 쓴다(개발헌법 3번).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
// 공용 부품 자체와, 주소 경로를 보고 활성 탭을 정하는 재고관리 상단 탭(InventorySubTabs)만 직접 쓸 수 있다.
const ALLOW = new Set(["src/components/erp/view-tabs.tsx", "src/components/erp/inventory-sub-tabs.tsx"]);
const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "node_modules" || n.startsWith(".")) return [];
    return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : [];
  });

const problems = [];
for (const f of walk(join(ROOT, "src"))) {
  const rel = relative(ROOT, f).split("\\").join("/");
  if (ALLOW.has(rel)) continue;
  const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  if (/<nav[^>]*className="erp-subtabs"/.test(code)) problems.push(rel);
}
if (problems.length) {
  console.error("보기 전환 탭을 손으로 짠 곳 — 공용 ViewTabs(components/erp/view-tabs.tsx)를 쓰세요:\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log("보기 전환 탭 검사 통과 (손으로 짠 erp-subtabs 없음)");

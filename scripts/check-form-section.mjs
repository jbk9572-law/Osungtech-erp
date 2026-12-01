#!/usr/bin/env node
// "탭 하나짜리 카드"(erp-detail > erp-detail-tabs > 탭 하나 > erp-detail-body)를 화면마다 손으로 조립하지 못하게 한다.
// 같은 모양은 공용 FormSection(components/erp/page-header.tsx — 머리 오른쪽 actions 자리 포함)만 쓴다(개발헌법 3번·15번).
// 이미 있던 곳은 scripts/form-section-baseline.json 에 파일별 개수로 묶어 두고 늘리지 못하게 한다(줄이면 --write 로 낮춘다).
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const BASELINE = join(ROOT, "scripts/form-section-baseline.json");
const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "node_modules" || n.startsWith(".")) return [];
    return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : [];
  });

// 탭 이름이 하나뿐인 머리(<span className="erp-detail-tab active">…</span> 하나 뒤 바로 닫힘) — 탭 여러 개인 상세 화면은 세지 않는다.
const SINGLE = /<div className="erp-detail-tabs[^"]*"[^>]*>\s*<span className="erp-detail-tab active[^"]*"[^>]*>[^<]*<\/span>\s*(?:<[^>]*>[^<]*<\/[^>]*>\s*)*<\/div>/g;
const current = {};
for (const f of walk(join(ROOT, "src"))) {
  const rel = relative(ROOT, f).split("\\").join("/");
  if (rel === "src/components/erp/page-header.tsx") continue;
  const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const n = (code.match(SINGLE) ?? []).filter((m) => (m.match(/erp-detail-tab\b/g) ?? []).length === 1).length;
  if (n) current[rel] = n;
}
if (process.argv.includes("--write")) {
  writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(Object.entries(current).sort()), null, 2) + "\n");
  console.log("기준선 기록:", Object.keys(current).length, "개 파일");
  process.exit(0);
}
const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
const grown = Object.entries(current).filter(([f, n]) => n > (base[f] ?? 0));
if (grown.length) {
  console.error("탭 하나짜리 카드를 손으로 조립한 곳이 늘었습니다 — 공용 FormSection(components/erp/page-header.tsx)을 쓰세요:\n  " + grown.map(([f, n]) => `${f} (${base[f] ?? 0} → ${n})`).join("\n  "));
  process.exit(1);
}
const shrunk = Object.entries(base).filter(([f, n]) => (current[f] ?? 0) < n);
if (shrunk.length) console.log("참고: 기준선을 낮출 수 있는 곳 " + shrunk.length + "곳 — node scripts/check-form-section.mjs --write");
console.log("카드 머리 공용화 검사 통과 (남은 손조립 " + Object.values(current).reduce((a, b) => a + b, 0) + "곳)");

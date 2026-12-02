#!/usr/bin/env node
// 어디서도 불러오지 않는 소스 파일(찌꺼기)을 찾는다. 화면을 갈아엎을 때(예: 클래식 삭제) 남은 컴포넌트가 아무도 모르게 쌓이는 것을 막으려는 검사다 —
// 실제로 한 번의 정리에서 죽은 컴포넌트 5개와 안 쓰이는 함수 4개가 나왔다.
// 규칙: src 의 .ts/.tsx 파일은 (1) 다른 파일이 import 하거나 (2) Next 가 이름으로 부르는 진입점(page·layout·route·loading·error 등)이거나 (3) 아래 허용 목록에 이유가 적혀 있어야 한다.
// 시험 파일(*.test.ts)이 불러오는 것만으로는 "쓰인다"고 보지 않는다 — 시험 도구는 허용 목록에 둔다.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");

// 파일(src 기준) → 허용 이유
const ALLOW = {
  "proxy.ts": "Next 16 의 요청 가로채기(미들웨어) 파일 — 이름으로 불린다",
  "lib/db-tests/pg-harness.ts": "DB 시험 전용 환경(시험 파일들이 불러온다)",
  "lib/dev-seed/run.ts": "개발용 더미 데이터 생성 — scripts/dev-seed.ts 가 불러온다",
  "lib/r2/sweep-orphans.ts": "고아 파일 정리 — 정기 워크플로우(orphan-sweep.yml)가 쓴다",
  "lib/visual-compare.ts": "화면 비교 도구 — e2e-visual 이 쓴다",
};
const ENTRY = /(^|\/)(page|layout|route|loading|error|not-found|default|template|global-error|middleware|instrumentation|opengraph-image|icon|sitemap|robots|manifest)\.(ts|tsx)$/;

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !n.endsWith(".d.ts")) out.push(p);
  }
  return out;
}
const files = walk(SRC).map((f) => path.relative(SRC, f).split(path.sep).join("/"));
const fileSet = new Set(files);
const importRe = /(?:from\s+|import\s*\(\s*|import\s+|require\(\s*)["']([^"']+)["']/g;

function resolve(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  else return null;
  for (const c of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`, base]) if (fileSet.has(c)) return c;
  return null;
}

const used = new Set();
for (const f of files) {
  if (/\.test\.(ts|tsx)$/.test(f)) continue; // 시험 파일의 import 는 "쓰인다"로 치지 않는다
  const text = readFileSync(path.join(SRC, f), "utf8");
  for (const m of text.matchAll(importRe)) {
    const r = resolve(f, m[1]);
    if (r) used.add(r);
  }
}
// scripts·e2e·워크플로우에서 src 파일을 직접 부르는 경우(예: scripts/dev-seed.ts → lib/dev-seed/run.ts)는 허용 목록으로 처리한다.

const dead = files.filter((f) => !/\.test\.(ts|tsx)$/.test(f) && !ENTRY.test(f) && !used.has(f) && !(f in ALLOW));
const staleAllow = Object.keys(ALLOW).filter((f) => !existsSync(path.join(SRC, f)));
if (dead.length || staleAllow.length) {
  if (dead.length) console.error("어디서도 불러오지 않는 파일(찌꺼기)이 있습니다:\n" + dead.map((f) => `  - src/${f}`).join("\n") + "\n정말 안 쓰면 지우세요. 시험·스크립트 전용이면 scripts/check-dead-files.mjs 의 ALLOW 에 이유와 함께 추가하세요.");
  if (staleAllow.length) console.error("허용 목록에 있는데 파일이 없습니다(목록에서 지우세요):\n" + staleAllow.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
console.log(`죽은 파일 검사 통과 (검사한 파일 ${files.length}개, 허용 ${Object.keys(ALLOW).length}개)`);

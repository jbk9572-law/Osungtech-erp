#!/usr/bin/env node
// 브라우저 기본 confirm()은 Enter 한 번으로 넘어가고 화면 디자인과도 안 맞는다 — 되돌릴 수 없는 동작의 확인은 공용 부품(DeleteButton·InlineConfirmDelete·useConfirmTwice)을 쓴다.
// 새로 window.confirm / confirm( 을 쓰는 파일이 늘지 못하게 막는다. 아래 BASELINE 은 "입력 중인 내용을 버리고 닫을까요?"처럼 삭제 확인이 아니라 이탈 경고라 남겨 둔 것이다.
import fs from "node:fs";
import path from "node:path";

const BASELINE = new Set([
  "src/components/erp/registration-modal-shell.tsx", // 입력 중인 등록 모달을 닫을 때의 이탈 경고(삭제 확인이 아님)
]);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const found = [];
for (const f of walk("src")) {
  const code = strip(fs.readFileSync(f, "utf8"));
  if (/\bwindow\.confirm\s*\(|(^|[^\w.])confirm\s*\(/m.test(code) && !BASELINE.has(f)) found.push(f);
}
const stale = [...BASELINE].filter((f) => !fs.existsSync(f) || !/window\.confirm\s*\(/.test(strip(fs.readFileSync(f, "utf8"))));
if (found.length || stale.length) {
  if (found.length) console.error("브라우저 기본 confirm() 사용 발견 — 공용 확인 부품(DeleteButton / InlineConfirmDelete / useConfirmTwice)을 쓰세요:\n" + found.map((f) => `  - ${f}`).join("\n"));
  if (stale.length) console.error("BASELINE 에서 빼도 되는 파일(이제 confirm 을 안 씀): " + stale.join(", "));
  process.exit(1);
}
console.log(`기본 confirm 검사 통과 (허용 ${BASELINE.size}곳 외 사용 없음)`);

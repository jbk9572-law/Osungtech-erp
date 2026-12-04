#!/usr/bin/env node
// document.body 로 포털되는 층(모달·팝업·토스트)은 .erp 바깥에 그려져 글꼴·글자 크기·글자색을 못 물려받는다(브라우저 기본 Arial 16px 로 나와 본문 13px 과 어긋남 — 단가 관리 창에서 발견).
// erp-theme.css 의 "포털 층" 공용 규칙(.erp-portal-root, .erp-modal-overlay …)이 이를 해결하므로, createPortal(…, document.body) 의 바로 안쪽 요소는
// 그 규칙의 클래스 중 하나를 가져야 한다. 목록에 없는 새 포털 층이 생기면 실패 — 클래스에 erp-portal-root 를 붙이거나 공용 규칙 목록에 더한다.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const css = readFileSync(path.join(root, "app", "erp-theme.css"), "utf8");
const block = css.match(/\.erp-portal-root,[\s\S]*?\{/);
if (!block) {
  console.error("erp-theme.css 에 포털 층 공용 규칙(.erp-portal-root, …)이 없습니다.");
  process.exit(1);
}
// 공용 규칙 대신 자기 규칙에 글꼴·크기·색을 직접 가진 포털 층(중복 정의를 피하려고 공용 목록에서 뺐다).
const OWN_FONT = ["erp-range-bubble", "erp-copy-toast"];
const ROOTS = [...[...block[0].matchAll(/\.([a-z0-9-]+)/g)].map((m) => m[1]), ...OWN_FONT];
// 포털하지만 글꼴이 필요 없는 것 — 이유와 함께.
const ALLOW = new Set(["components/erp/voucher-chrome.tsx" /* 전표 제목줄은 모달 안쪽(.erp-modal)으로 포털된다 */]);

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(e.name)) out.push(full);
  }
  return out;
}
const problems = [];
let checked = 0;
for (const f of walk(root)) {
  const rel = path.relative(root, f).split(path.sep).join("/");
  const src = readFileSync(f, "utf8");
  if (!/createPortal\(/.test(src) || ALLOW.has(rel)) continue;
  for (const m of src.matchAll(/createPortal\(([\s\S]*?),\s*document\.body/g)) {
    checked += 1;
    const body = m[1];
    const tokens = [...body.matchAll(/(?:className|\bclass)\s*=\s*(?:"([^"]*)"|\{`([^`]*)`\})/g)].flatMap((x) => (x[1] ?? x[2] ?? "").split(/\s+/));
    // 컴포넌트(<PriceManageModal …/>)를 포털하는 경우는 그 컴포넌트가 ModalOverlay(.erp-modal-overlay)를 쓰므로 통과로 본다
    const isComponent = /^\s*\(?\s*<[A-Z]/.test(body);
    if (!isComponent && !tokens.some((t) => ROOTS.includes(t))) problems.push(`${rel}: createPortal(…, document.body) 의 바로 안쪽 요소에 포털 층 클래스(${ROOTS.slice(0, 4).join(", ")} …)가 없습니다 — erp-portal-root 를 붙이세요.`);
  }
}
if (problems.length) {
  console.error("포털 층 글꼴 검사 실패:\n  - " + problems.join("\n  - "));
  process.exit(1);
}
console.log(`포털 층 글꼴 검사 통과 (document.body 포털 ${checked}곳)`);

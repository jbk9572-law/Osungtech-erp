#!/usr/bin/env node
// 모던 틀에서 목록 화면의 도구 줄(조회·신규 등 떠서 따라오는 박스)은 화면에 하나다.
// ListPageHeader 의 actions 와 ListFilterBar 를 한 화면에서 같이 쓰면 박스가 두 개 생기므로, ListPageHeader 에 `actionsInFilterBar` 를 주고
// 같은 버튼을 ListFilterBar 의 actions/tools 로 넘겨야 한다(클래식은 기존처럼 제목 아래에 그려진다). 의도적으로 따로 두는 화면은 `check-single-toolbar:ignore 이유` 주석을 단다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}
const bad = [];
let checked = 0;
for (const f of walk("src/app")) {
  const s = readFileSync(f, "utf8");
  if (!s.includes("<ListFilterBar") || !s.includes("<ListPageHeader")) continue;
  checked++;
  const header = s.slice(s.indexOf("<ListPageHeader"));
  const headerTag = header.slice(0, header.indexOf("/>") + 2);
  const hasActions = /\bactions=/.test(headerTag);
  if (hasActions && !/actionsInFilterBar/.test(headerTag) && !s.includes("check-single-toolbar:ignore")) bad.push(f);
}
if (bad.length) {
  console.error("도구 줄 하나 검사 실패 — ListPageHeader actions 와 ListFilterBar 가 함께 있어 도구 줄이 두 개 생깁니다(ListPageHeader 에 actionsInFilterBar 를 주고 ListFilterBar 의 actions/tools 로 넘기세요):\n" + bad.map((f) => "  - " + f).join("\n"));
  process.exit(1);
}
console.log(`도구 줄 하나 검사 통과 (헤더+조회 막대가 함께 있는 화면 ${checked}개)`);

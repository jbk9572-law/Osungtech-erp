#!/usr/bin/env node
// ListFilterBar 의 legacy={...} 는 클래식 테마에서만 그려진다(모던은 도구줄만 그림). 거기에만 "확인할 전표 안내 막대(DueOrdersSection)" 같은
// 안내를 두면 모던에서 통째로 사라진다 — 매출·매입 목록의 "확인할 예정 전표"가 모던에서 안 보여 [확인] 버튼을 못 누르던 전례.
// legacy 안에 안내 막대를 두는 화면은 같은 파일에 모던용 after={...} 로도 그려야 한다.
import fs from "node:fs";
import path from "node:path";

const WATCH = ["DueOrdersSection", "AttentionBar"];
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(e.name)) out.push(full);
  }
  return out;
}
const problems = [];
for (const f of walk("src/app")) {
  const s = fs.readFileSync(f, "utf8");
  let i = s.indexOf("legacy={");
  while (i !== -1) {
    let j = i + "legacy={".length;
    let d = 1;
    while (d > 0 && j < s.length) {
      if (s[j] === "{") d++;
      else if (s[j] === "}") d--;
      j++;
    }
    const block = s.slice(i, j);
    const hasAfter = /\bafter=\{/.test(s);
    for (const w of WATCH) {
      if (block.includes(`<${w}`) && !(hasAfter && s.includes(`after={`) && new RegExp(`after=\\{[\\s\\S]{0,300}<${w}`).test(s))) {
        problems.push(`${f.split(path.sep).join("/")}: legacy 안에만 <${w}> 가 있습니다 — 모던에서는 안 보입니다. ListFilterBar after={...} 에도 같이 그리세요.`);
      }
    }
    i = s.indexOf("legacy={", j);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("check-legacy-only-notice: OK");

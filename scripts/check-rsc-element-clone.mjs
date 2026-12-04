// 서버 화면이 만든 요소(<X />)를 클라이언트 컴포넌트가 받아 React.cloneElement 로 복제하면, 운영(RSC)에서 "Element type is invalid ... got: undefined"(React 오류 #130)로 화면이 깨진다 —
// 개발 서버·타입 검사·시험 앱에서는 멀쩡해서 놓치기 쉽다(품목관리 [단가] 메뉴 장애 전례). 요소 복제는 쓰지 않는다.
// 체크한 행 같은 값을 넘겨야 하면 컴포넌트 자체와 속성을 따로 넘긴다(RecordListA 의 selectionAction: { Component, props }).
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const bad = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const f = path.join(d, n);
    if (statSync(f).isDirectory()) walk(f);
    else if (/\.(tsx|ts)$/.test(f) && !/\.test\./.test(f)) {
      const lines = readFileSync(f, "utf8").split("\n");
      lines.forEach((l, i) => {
        const code = l.replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, "");
        if (/\bcloneElement\s*\(/.test(code) || /\bReact\.cloneElement\b/.test(code)) bad.push(`${path.relative(path.join(SRC, ".."), f)}:${i + 1}`);
      });
    }
  }
})(SRC);
if (bad.length) { console.error("✗ cloneElement 사용 — 서버에서 넘어온 요소를 복제하면 운영에서 깨집니다(컴포넌트+속성을 따로 넘기세요):\n  " + bad.join("\n  ")); process.exit(1); }
console.log("✓ 요소 복제 검사 통과");

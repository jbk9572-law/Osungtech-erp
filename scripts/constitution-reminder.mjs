#!/usr/bin/env node
// 개발헌법 핵심 요약을 코딩할 때마다 자동으로 다시 보여 주는 훅 스크립트(.claude/settings.json 에서 호출).
// 문구를 여기에 또 적지 않는다(복붙 금지) — DEV_CONSTITUTION.md 의 CORE-START~CORE-END 구역을 그대로 읽어 온다(한 곳만 고치면 되도록).
//   node scripts/constitution-reminder.mjs prompt  → 사용자가 메시지를 보낼 때(UserPromptSubmit): 핵심 요약 전체를 컨텍스트로 넣는다.
//   node scripts/constitution-reminder.mjs edit    → 파일을 고친 직후(PostToolUse): 짧은 점검 질문을 컨텍스트로 넣는다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] ?? "prompt";
let doc = "";
try {
  doc = fs.readFileSync(path.join(root, "DEV_CONSTITUTION.md"), "utf8");
} catch {
  process.exit(0); // 문서를 못 읽어도 작업을 막지는 않는다
}
const m = doc.match(/<!-- CORE-START -->([\s\S]*?)<!-- CORE-END -->/);
const core = m ? m[1].trim() : "";
if (!core) process.exit(0);

if (mode === "edit") {
  const text =
    "[개발헌법 점검] 방금 고친 것: ① 같은 구조를 쓰는 다른 곳도 전수 확인해 같이 고쳤는가(공용화)? ② 엣지케이스·범용성 구멍은? ③ 모바일 폭·디자인 토큰·가독성은? ④ 원인을 확인했는가(추측 수정 아님)? 하나라도 아니면 보고 전에 해결한다.";
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text } }));
} else {
  process.stdout.write(`<dev-constitution-reminder>\n${core}\n</dev-constitution-reminder>\n`);
}

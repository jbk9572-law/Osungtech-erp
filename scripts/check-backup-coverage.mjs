#!/usr/bin/env node
// 앱 안의 백업/복원이 "어떤 테이블을 담고 어떤 테이블을 안 담는지"를 항상 한 곳에서 설명할 수 있게 한다.
// 새 테이블이 생기면 BACKUP_TABLES(담는다) 또는 BACKUP_EXCLUDED_GROUPS(안 담는다 + 이유 묶음) 중 한 곳에 반드시 넣어야 한다 —
// 안 그러면 백업 화면 안내가 사실과 달라지고, 사용자가 "전체 백업"으로 오해해 복구가 안 되는 일이 생긴다(개발헌법 5·8).
import { readFileSync } from "node:fs";

const types = readFileSync("src/types/database.types.ts", "utf8");
const from = types.indexOf("    Tables: {");
const to = types.indexOf("    Views:");
const all = new Set([...types.slice(from, to).matchAll(/^      (\w+): \{\n        Row/gm)].map((m) => m[1]));

const src = readFileSync("src/lib/backup-tables.ts", "utf8");
const listStart = src.indexOf("BACKUP_TABLES = [");
const listEnd = src.indexOf("] as const", listStart);
const included = new Set([...src.slice(listStart, listEnd).matchAll(/^  "(\w+)",/gm)].map((m) => m[1]));

const exStart = src.indexOf("BACKUP_EXCLUDED_GROUPS");
const excludedBlock = src.slice(exStart, src.indexOf("// 백업 파일 구조가 나중에", exStart));
const excluded = new Map();
for (const g of excludedBlock.matchAll(/tables:\s*\[([\s\S]*?)\]/g)) {
  for (const t of g[1].matchAll(/"(\w+)"/g)) excluded.set(t[1], (excluded.get(t[1]) ?? 0) + 1);
}

const problems = [];
for (const t of all) {
  if (!included.has(t) && !excluded.has(t)) problems.push(`${t}: 백업 포함(BACKUP_TABLES)도, 제외 묶음(BACKUP_EXCLUDED_GROUPS)도 아닙니다 — 둘 중 한 곳에 넣으세요`);
  if (included.has(t) && excluded.has(t)) problems.push(`${t}: 포함과 제외에 동시에 들어 있습니다`);
}
for (const [t, n] of excluded) {
  if (!all.has(t)) problems.push(`${t}: 제외 묶음에 있는데 DB 타입에 없는 테이블입니다(오타·삭제된 테이블)`);
  if (n > 1) problems.push(`${t}: 제외 묶음에 ${n}번 들어 있습니다`);
}
for (const t of included) if (!all.has(t)) problems.push(`${t}: BACKUP_TABLES에 있는데 DB 타입에 없습니다`);

if (problems.length) {
  console.error("백업 범위 분류 오류:\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log(`백업 범위 검사 통과 (전체 ${all.size}개 = 포함 ${included.size} + 제외 ${excluded.size})`);

#!/usr/bin/env node
// "확인 필요 안내 막대"(.erp-attn*)와 "확인 창"(.erp-confirm*)은 공용 부품(AttentionBar·ConfirmDialog)으로만 쓴다 —
// 화면이 같은 클래스로 마크업을 다시 조립하면 한쪽만 고쳐져서 모양이 갈라진다(엑셀 받기 확인 창이 따로 마크업을 들고 있던 전례, 개발헌법 3번).
import fs from "node:fs";
import path from "node:path";

const OWNERS = {
  "erp-attn": ["src/components/erp/attention-bar.tsx"],
  // 확인 창 틀은 ConfirmDialog. 예정 전표 확인 창(ConfirmOrderDateDialog)은 선택지·결과 단계가 있는 전용 창이라 같은 클래스를 쓰는 것을 허용한다(안내·확인·선택지 모양은 .erp-confirm* 한 곳에서 정한다).
  "erp-confirm": ["src/components/erp/confirm-dialog.tsx", "src/components/erp/confirm-order-date-dialog.tsx", "src/components/erp/choice-card.tsx"],
};
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(full);
  }
  return out;
}
const problems = [];
for (const f of walk("src")) {
  const rel = f.split(path.sep).join("/");
  const s = fs.readFileSync(f, "utf8");
  for (const [cls, owners] of Object.entries(OWNERS)) {
    if (owners.includes(rel)) continue;
    // 클래스 이름이 따옴표·공백으로 구분된 토큰으로 쓰인 경우만(erp-attn-list 처럼 목록 표 변형은 AttentionBar 안에 넣는 children 용이라 허용)
    const re = new RegExp(`["'\`\\s]${cls}(?:-(?!list\\b)[a-z-]+)?["'\`\\s]`);
    if (re.test(s)) problems.push(`${rel}: .${cls}* 클래스를 직접 씁니다 — ${owners[0].split("/").pop()} 부품을 쓰세요`);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("check-shared-notice-parts: OK");

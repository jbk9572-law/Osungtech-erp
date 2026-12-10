#!/usr/bin/env node
// 폼·모달 하단 바(저장·닫기 줄)가 화면마다 따로 만들어져 떠다니고(sticky) 가장자리와 어긋나던 문제를 막는다.
// 전례: 재고 실사 모달의 요약 박스 + 저장 줄이 모달 아래에서 떠다니며 겹쳐 보였다 — 5개 폼이 공용 하단 바를 안 쓰고 .erp-form-actions 를 직접 썼다.
// 규칙:
//  1) .erp-form-actions 를 직접 쓰는 폼은 반드시 공용 하단 바(FormFooterBar 또는 전표 틀의 DocSubmitBar)도 같이 써야 한다
//     (공용 부품을 쓰지 않고 혼자 떠다니는 바를 새로 만드는 것을 막는다). 소유 파일(공용 부품·모달 폼 틀)은 예외.
//  3) .erp-form-submit(저장 버튼 하나만 떠다니는 옛 방식)을 공용 하단 바 없이 쓰는 폼은 아래 LEGACY_SUBMIT 목록의 것뿐 — 새 폼이 늘리지 못한다(목록은 줄이기만 한다).
//  2) erp-theme.css 에서 "아래에 따라오는"(position: sticky + bottom) 규칙은 허용 목록의 선택자만 가질 수 있다 — 새 하단 바 규칙을 화면마다 만들지 못한다.
//   node scripts/check-form-footer.mjs
import fs from "node:fs";
import path from "node:path";

const ROOT = "src";
// 공용 하단 바로 아직 옮기지 못한 인라인 한 줄 폼 11곳(표·카드 안의 작은 폼이라 레이아웃 설계가 필요해 다음 단계로 둔 것). 옮길 때마다 여기서 지운다.
const LEGACY_SUBMIT = new Set([
  "customer-price-form", "supplier-price-form", "product-form", "bom-item-form", "dashboard-calendar", "payroll-rate-settings-form",
  "work-order-form", "price-schedule-form", "calendar-event-form", "party-payment-form", "partner-form",
].map((n) => `src/components/${n}.tsx`));
const OWNERS = new Set(["src/components/erp/form-footer-bar.tsx", "src/components/erp/modal-form-sheet.tsx"]);
// 허용하는 하단 고정 규칙(선택자에 이 문자열이 들어 있으면 통과). 새로 늘리려면 공용 하단 바(.erp-footerbar)를 쓰는 것이 먼저다.
const ALLOWED_STICKY_BOTTOM = [
  ".erp-voucher-footer", ".erp-footerbar", // 공용 하단 바(전표 틀 + 일반 폼)
  ".erp-form-actions", // 화면(모달 아님)용 기존 바 — 새 폼은 쓰지 못한다(규칙 1)
  ".erp-settings-savebar", ".erp-detail-side-actions", ".erp-detail-actionbar", // 설정 저장 바·상세 패널 액션 바
  ".erp-form-submit", // 옛 방식 저장 버튼(규칙 3의 LEGACY_SUBMIT 만 쓴다)
  ".erp-detail-bottom", // 매출·매입 목록의 아래 상세 패널
];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".tsx")) out.push(p.replaceAll("\\", "/"));
  }
  return out;
}

const problems = [];
let checked = 0;
for (const f of walk(ROOT)) {
  if (OWNERS.has(f)) continue;
  const s = fs.readFileSync(f, "utf8");
  checked++;
  if (/erp-form-actions/.test(s) && !/FormFooterBar|DocSubmitBar/.test(s)) {
    problems.push(`${f}: erp-form-actions 를 직접 씁니다 — <FormFooterBar>(또는 전표 틀의 DocSubmitBar)로 바꾸세요`);
  }
  if (/erp-form-submit/.test(s) && !/FormFooterBar|DocSubmitBar/.test(s) && !LEGACY_SUBMIT.has(f)) {
    problems.push(`${f}: erp-form-submit(떠다니는 저장 버튼)을 새로 씁니다 — <FormFooterBar>를 쓰세요`);
  }
  if (LEGACY_SUBMIT.has(f) && /FormFooterBar|DocSubmitBar/.test(s)) problems.push(`${f}: 이미 공용 하단 바를 쓰므로 LEGACY_SUBMIT 목록에서 지워 주세요`);
}

const css = fs.readFileSync("src/app/erp-theme.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const sel = m[1].trim().replace(/\s+/g, " ");
  const body = m[2];
  if (/position:\s*sticky/.test(body) && /(^|[;\s])bottom:\s*[^;]+/.test(body) && !/top:\s*/.test(body)) {
    if (!ALLOWED_STICKY_BOTTOM.some((a) => sel.includes(a))) problems.push(`erp-theme.css: 허용 목록에 없는 하단 고정 규칙 — ${sel.slice(0, 90)} (공용 하단 바 .erp-footerbar 를 쓰세요)`);
  }
}

if (problems.length > 0) {
  console.error("하단 바 검사 실패:\n" + problems.map((p) => "  - " + p).join("\n"));
  process.exit(1);
}
console.log(`하단 바 검사 통과 (검사한 폼 파일 ${checked}개, 위반 없음)`);

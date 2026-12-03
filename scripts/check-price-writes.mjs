// 단가 표(거래처별 판매단가·공급처별 매입단가·단가 예약)에 직접 쓰는 곳이 늘어나지 않게 막는다.
// 사람이 입력하는 단가 변경은 전부 DB 함수 apply_price_batch(마이그레이션 307 → party-price-batch.ts) 하나로 — 권한(관리자·매니저)·한 번에 저장·이력·되돌리기가 거기에만 있다.
// 직접 쓰기를 새로 만들면 이 규칙을 우회해 "일부 화면만 권한이 없거나 이력이 안 남는" 파편화가 다시 생긴다.
// 허용(ALLOW)은 "전표를 저장할 때 자동으로 따라 기록되는 최근 거래 단가" 같은 시스템 동작·시험 데이터 생성뿐이다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const TABLES = ["customer_product_prices", "supplier_product_prices", "price_change_schedules", "purchase_price_change_schedules"];
const ALLOW = new Set([
  "src/app/(dashboard)/sales/actions.ts", // 매출 저장 시 이 거래처·품목의 최근 거래 단가를 자동으로 따라 기록(시스템 동작)
  "src/app/(dashboard)/purchases/actions.ts", // 매입 저장 시 같은 방식
  "src/app/(dashboard)/settings/sandbox/actions.ts", // 샌드박스 시험 데이터 생성
  "src/lib/dev-seed/master-data.ts", // 개발용 시드
]);
const re = new RegExp(`from\\(\\s*["'\`](${TABLES.join("|")})["'\`]\\s*\\)\\s*\\.\\s*(insert|update|upsert|delete)\\b`, "g");
const bad = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const f = path.join(d, n);
    if (statSync(f).isDirectory()) walk(f);
    else if (/\.(ts|tsx)$/.test(f) && !/\.test\.|[\\/]db-tests[\\/]/.test(f)) {
      const rel = path.relative(path.join(SRC, ".."), f).split(path.sep).join("/");
      if (ALLOW.has(rel)) continue;
      const t = readFileSync(f, "utf8");
      let m;
      while ((m = re.exec(t))) bad.push(`${rel}:${t.slice(0, m.index).split("\n").length}  ${m[1]}.${m[2]}`);
    }
  }
})(SRC);
if (bad.length) {
  console.error("✗ 단가 표에 직접 쓰는 코드 — party-price-batch.ts 의 applyPriceBatch 를 쓰세요:\n  " + bad.join("\n  "));
  process.exit(1);
}
console.log("✓ 단가 직접 쓰기 검사 통과");

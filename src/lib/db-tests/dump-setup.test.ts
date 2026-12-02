import fs from "node:fs";
import { it } from "vitest";
import { FUNCTIONS_UNDER_TEST, SCHEMA_SQL, latestFunctionSql, stockGuardSql, stockTimelineSql } from "./pg-harness";

// scripts/db-concurrency(진짜 Postgres 동시성 시험)에 올릴 "테스트용 스키마 + 최신 DB 함수" SQL을 파일로 뽑는다.
// DUMP_OUT 환경변수가 있을 때만 실행된다(평소 테스트에서는 건너뜀).
it.skipIf(!process.env.DUMP_OUT)("동시성 시험용 설정 SQL을 DUMP_OUT 파일로 내보낸다", () => {
  const read = (f: string) => fs.readFileSync(`supabase/migrations/${f}`, "utf8");
  const guard = read("00000000000242_guard_purchase_link_capacity.sql").match(/create constraint trigger guard_purchase_link_capacity[\s\S]*?;/)![0];
  const todo = (read("00000000000243_todo_reopen_on_order_delete.sql").match(/create trigger [\s\S]*?;/g) ?? []).join("\n");
  // 재고 시간축 시험(시나리오 7)용: 운영과 같은 재고 저장 트리거 + 시간축 검사. 동시성 시험의 회사 id 는 run.sh 의 TEN 과 같다. 정책은 시나리오가 필요할 때 바꾼다(기본 off).
  // 거래일자 자동 채움·전표 날짜 연쇄 트리거(205) — 하네스(createHarness)와 같다. 없으면 입출고 기록의 transaction_date 가 비어 저장이 실패한다.
  const ledger = [
    latestFunctionSql("set_inventory_transaction_date"),
    latestFunctionSql("cascade_order_date_to_inventory_transactions"),
    ...(read("00000000000205_inventory_ledger_date_anchor.sql").match(/create trigger [\s\S]*?;/g) ?? []),
  ].join("\n");
  const TEN = "aaaaaaaa-0000-0000-0000-000000000001";
  fs.writeFileSync(
    process.env.DUMP_OUT!,
    [SCHEMA_SQL, ...FUNCTIONS_UNDER_TEST.map(latestFunctionSql), guard, todo, ledger, stockGuardSql(TEN), stockTimelineSql(TEN, "off")].join("\n\n"),
  );
});

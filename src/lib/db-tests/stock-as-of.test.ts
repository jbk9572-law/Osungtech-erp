import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { latestFunctionSql } from "./pg-harness";

// 기준일 재고(get_stock_as_of) — 실제 마이그레이션의 함수 정의를 그대로 올려, 날짜별 입출고 합이 맞는지 본다.
describe("get_stock_as_of (기준일 재고)", () => {
  it("그날까지의 입출고만 합친다(출고는 빼고, 미래 전표는 제외)", async () => {
    const db = new PGlite();
    await db.exec(`create table public.inventory_transactions (product_id uuid, type text, quantity numeric, transaction_date date);`);
    await db.exec(latestFunctionSql("get_stock_as_of"));
    const a = "00000000-0000-0000-0000-00000000000a";
    const b = "00000000-0000-0000-0000-00000000000b";
    await db.query(
      `insert into public.inventory_transactions values
        ($1,'in',100,'2026-11-10'), ($1,'out',30,'2026-11-20'), ($1,'out',20,'2026-12-05'), ($1,'in',200,'2026-12-10'),
        ($2,'in',5,'2026-11-01')`,
      [a, b],
    );
    const at = async (d: string) =>
      Object.fromEntries((await db.query<{ product_id: string; quantity: string }>(`select * from public.get_stock_as_of($1::date)`, [d])).rows.map((r) => [r.product_id, Number(r.quantity)]));
    expect(await at("2026-11-09")).toEqual({ [b]: 5 }); // a는 아직 기록이 없다
    expect(await at("2026-11-30")).toEqual({ [a]: 70, [b]: 5 }); // 12/5 출고 20은 아직 아님
    expect(await at("2026-12-31")).toEqual({ [a]: 250, [b]: 5 });
    await db.close();
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 출고일 뒤 재고실사·조정으로 이미 채워진 입고 전 출고(마이그레이션 320) — 나중 입고분을 그 옛 출고에 연결하면 입고분 합계가 실제 재고보다 모자라게 된다.
// 규칙: 그 품목·창고에서 출고일 뒤 "늘리는 조정(quantity > 0)"이 있으면 정리된 줄 → 목록·연결 후보·연결·정합의 부족분 제외 계산에서 모두 뺀다.

let h: Harness;
let product: string;

beforeEach(async () => {
  h = await createHarness();
  product = await h.makeProduct({ name: "바스켓포", cost: 100 });
}, 60000);

async function sale(date: string, quantity: number): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity, unitPrice: 300 }])],
  );
  return r.rows[0].id;
}
async function purchase(date: string, quantity: number): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity, unitCost: 150 }])],
  );
  return r.rows[0].id;
}
async function adjust(date: string, quantity: number) {
  await h.db.query(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1, $2, 'adjustment', $3, 'count', $4)`, [product, h.ids.warehouse, quantity, date]);
}
const list = async () => (await h.db.query(`select * from public.list_unlinked_sale_shortfalls(300, 3650)`)).rows.length;
const num = async (sql: string, args: unknown[] = []) => Number((await h.db.query<{ v: string }>(sql, args)).rows[0].v);

describe("실사로 정리된 입고 전 출고", () => {
  it("출고일 뒤 늘리는 조정이 없으면 그대로 입고 전 출고", async () => {
    await sale("2026-10-20", 30);
    await purchase("2026-12-01", 100);
    expect(await list()).toBe(1);
  });

  it("출고일 뒤 늘리는 재고실사·조정이 있으면 목록에서 빠지고, 후보·연결도 막힌다", async () => {
    const s = await sale("2026-10-20", 30);
    await purchase("2026-12-01", 100);
    await adjust("2026-12-03", 30);
    expect(await list()).toBe(0);
    const soi = (await h.db.query<{ id: string }>(`select id from public.sales_order_items where sales_order_id = $1`, [s])).rows[0].id;
    const lot = (await h.db.query<{ id: string }>(`select id from public.purchase_order_items limit 1`)).rows[0].id;
    expect((await h.db.query(`select * from public.list_link_candidates($1)`, [soi])).rows).toHaveLength(0);
    await h.as(h.ids.admin);
    await expect(h.db.query(`select public.link_sale_shortfall($1, $2, null)`, [soi, lot])).rejects.toThrow(/이미 정리/);
  });

  it("출고일 앞의 조정·줄이는 조정은 정리로 보지 않는다", async () => {
    await sale("2026-10-20", 30);
    await adjust("2026-10-10", 50); // 출고 전 조정
    await adjust("2026-11-01", -5); // 줄이는 조정
    await purchase("2026-12-01", 100);
    // 출고일(10/20)에는 재고 50 − 30 = 20 이라 부족이 아니다 → 목록 0. 조건 검증용으로 조정을 지우고 다시 본다.
    await h.db.query(`delete from public.inventory_transactions where type = 'adjustment'`);
    await adjust("2026-11-01", -5);
    expect(await list()).toBe(1);
  });

  it("정합은 실사로 정리된 부족분을 남기지 않고 입고분을 실제 재고에 맞춘다(되살아난 연결 후보 없음)", async () => {
    await sale("2026-10-20", 30);
    await purchase("2026-12-01", 100); // 재고 70, 입고분 100
    await adjust("2026-12-03", 30); // 재고 100
    expect(await num(`select public.fifo_reconcile_excess($1)::text as v`, [product])).toBe(0); // 100 − 100
    await adjust("2026-12-04", -40);
    await h.db.query(`update public.inventory_transactions set type = 'out', quantity = 40 where type = 'adjustment' and quantity = -40`);
    expect(await num(`select public.fifo_reconcile_excess($1)::text as v`, [product])).toBe(40); // 입고분 100 − 재고 60 (부족분 30은 실사로 정리돼 더 빼지 않는다)
  });
});

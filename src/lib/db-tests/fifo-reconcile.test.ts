import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 옛 입고분 정합(마이그레이션 317) — 선입선출 도입 전에 팔린 수량은 입고분 남은수량에서 빠지지 않았다.
// 불변 규칙: ① 입고분 남은수량 = 입고 수량 − 소진 기록 합계(정합 기록 포함) ② 정합은 재고(입출고 기록 합계)를 바꾸지 않는다
//            ③ 정합 뒤 입고분 남은 합계 = 실제 재고(입고 전 출고 부족분 제외) ④ 오래된 입고분부터 차감한다 ⑤ 되돌리면 이전 상태 ⑥ 관리자만.

let h: Harness;
let product: string;

beforeEach(async () => {
  h = await createHarness();
  product = await h.makeProduct({ name: "모조지", cost: 100 });
}, 60000);

async function purchase(date: string, quantity: number, unitCost = 150): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity, unitCost }])],
  );
  return r.rows[0].id;
}
async function sale(date: string, quantity: number): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity, unitPrice: 300 }])],
  );
  return r.rows[0].id;
}
// 선입선출 도입 전 출고 — 입출고 기록(재고)은 있지만 입고분 소진 기록은 없다.
async function legacyOut(date: string, quantity: number) {
  await h.db.query(
    `insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1, $2, 'out', $3, 'legacy', $4)`,
    [product, h.ids.warehouse, quantity, date],
  );
}
const num = async (sql: string, args: unknown[] = []) => Number((await h.db.query<{ v: string }>(sql, args)).rows[0].v);
const lotItem = async (orderId: string) => (await h.db.query<{ id: string }>(`select id from public.purchase_order_items where purchase_order_id = $1`, [orderId])).rows[0].id;
const remaining = (poi: string) => num(`select remaining_quantity::text as v from public.purchase_order_items where id = $1`, [poi]);
const remainingTotal = () => num(`select coalesce(sum(remaining_quantity),0)::text as v from public.purchase_order_items where product_id = $1`, [product]);
const txNet = () => num(`select coalesce(sum(case when type = 'out' then -abs(quantity) else quantity end),0)::text as v from public.inventory_transactions where product_id = $1`, [product]);
const excess = () => num(`select public.fifo_reconcile_excess($1)::text as v`, [product]);
const apply = (expected: number) => h.db.query<{ id: string }>(`select public.apply_fifo_reconcile($1, $2) as id`, [product, expected]);
const undo = (batch: string) => h.db.query(`select public.undo_fifo_reconcile($1)`, [batch]);
const invariantBroken = async () =>
  (
    await h.db.query(
      `select poi.id from public.purchase_order_items poi
       left join public.fifo_consumptions fc on fc.purchase_order_item_id = poi.id
       group by poi.id, poi.quantity, poi.remaining_quantity
       having poi.remaining_quantity <> poi.quantity - coalesce(sum(fc.consumed_quantity), 0)`,
    )
  ).rows.length;

async function legacyScenario() {
  const a = await purchase("2026-01-10", 100, 0); // 0원 옛 입고분
  const b = await purchase("2026-03-01", 50, 200);
  await legacyOut("2026-04-01", 120); // 선입선출 기록 없이 나간 120
  return { a: await lotItem(a), b: await lotItem(b) };
}

describe("옛 입고분 정합", () => {
  it("정리할 양 = 남은 합계(150) − 실제 재고(30) = 120, 목록에 나온다", async () => {
    await legacyScenario();
    expect(await remainingTotal()).toBe(150);
    expect(await txNet()).toBe(30);
    expect(await excess()).toBe(120);
    await h.as(h.ids.admin);
    // 화면은 싼 후보 목록 → 후보 몇 개씩 정합량 계산의 두 단계로 부른다(한 요청에서 전부 계산하지 않는다).
    const cand = (await h.db.query<{ product_id: string }>(`select product_id from public.list_fifo_reconcile_candidates()`)).rows;
    expect(cand.map((c) => c.product_id)).toEqual([product]);
    const ex = (await h.db.query<{ product_id: string; excess: string }>(`select * from public.settlement_excess_of($1::uuid[], null)`, [cand.map((c) => c.product_id)])).rows;
    expect(ex).toHaveLength(1);
    expect(Number(ex[0].excess)).toBe(120);
  });

  it("계획은 오래된 입고분부터 차감한다(100 전부, 다음 20)", async () => {
    await legacyScenario();
    const plan = (await h.db.query<{ remaining_quantity: string; reduce_quantity: string }>(`select * from public.fifo_reconcile_plan($1)`, [product])).rows;
    expect(plan.map((p) => Number(p.reduce_quantity))).toEqual([100, 20]);
  });

  it("적용: 남은 합계가 실제 재고와 같아지고 재고·소진 기록 규칙은 그대로, 되돌리면 원래대로", async () => {
    const { a, b } = await legacyScenario();
    await h.as(h.ids.admin);
    const res = await apply(120);
    expect(await remaining(a)).toBe(0);
    expect(await remaining(b)).toBe(30);
    expect(await remainingTotal()).toBe(30);
    expect(await txNet()).toBe(30); // 재고 수량 불변
    expect(await invariantBroken()).toBe(0);
    expect(await excess()).toBe(0);
    await undo(res.rows[0].id);
    expect(await remaining(a)).toBe(100);
    expect(await remaining(b)).toBe(50);
    expect(await invariantBroken()).toBe(0);
    expect(await excess()).toBe(120);
    await expect(undo(res.rows[0].id)).rejects.toThrow(/이미 되돌린/);
  });

  it("정합 뒤 새 판매는 남은 입고분(최근 것)부터 원가를 가져간다", async () => {
    const { b } = await legacyScenario();
    await h.as(h.ids.admin);
    await apply(120);
    const s = await sale("2026-12-01", 10);
    const cost = await num(`select unit_cost::text as v from public.sales_order_items where sales_order_id = $1`, [s]);
    expect(cost).toBe(200); // 0원 옛 입고분이 아니라 200원 입고분
    expect(await remaining(b)).toBe(20);
    expect(await invariantBroken()).toBe(0);
  });

  it("두 번 적용할 수 없고, 화면을 연 뒤 양이 바뀌었으면 거절한다", async () => {
    await legacyScenario();
    await h.as(h.ids.admin);
    await expect(apply(100)).rejects.toThrow(/바뀌었습니다/);
    await apply(120);
    await expect(apply(120)).rejects.toThrow(/정리할 입고분이 없습니다/);
  });

  it("관리자만 적용·되돌릴 수 있다(일반 직원 거절)", async () => {
    await legacyScenario();
    await h.as(h.ids.staff);
    await expect(apply(120)).rejects.toThrow(/관리자만/);
    await h.as(h.ids.admin);
    const res = await apply(120);
    await h.as(h.ids.staff);
    await expect(undo(res.rows[0].id)).rejects.toThrow(/관리자만/);
  });

  it("입고 전 출고(최근 부족분)는 건드리지 않는다 — 입고분과 연결해야 하므로 정리 대상에서 뺀다", async () => {
    await sale("2026-10-20", 30); // 입고 전 출고(14일 밖이라 자동 연결 안 됨)
    await purchase("2026-12-01", 100);
    expect(await txNet()).toBe(70);
    expect(await remainingTotal()).toBe(100);
    expect(await excess()).toBe(0); // 100 − 70 − 부족분 30
  });

  it("정합 기록이 있는 입고분은 매입 삭제가 막히고 이유에 정합이 보인다", async () => {
    const a = await purchase("2026-01-10", 100, 0);
    await purchase("2026-03-01", 50, 200);
    await legacyOut("2026-04-01", 120);
    await h.as(h.ids.admin);
    await apply(120);
    await expect(h.db.query(`select public.delete_purchase_with_items($1, $2)`, [a, h.ids.admin])).rejects.toThrow(/정합/);
  });

  it("재고가 0이거나 입고분이 없으면 정리할 것이 없다", async () => {
    expect(await excess()).toBe(0);
    await purchase("2026-01-10", 10);
    await legacyOut("2026-02-01", 10);
    expect(await excess()).toBe(10);
    await h.as(h.ids.admin);
    await apply(10);
    expect(await remainingTotal()).toBe(0);
    expect(await excess()).toBe(0);
  });
});

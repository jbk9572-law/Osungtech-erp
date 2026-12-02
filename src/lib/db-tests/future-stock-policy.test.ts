import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 미래 날짜 입고(예정 입고)와 판매·선입선출의 "지금 규칙"을 그대로 기록하는 시험(특성 시험).
// 재고현황은 판매 가능 = 실재고 − 예정 출고(예정 입고는 믿지 않음)로 보여 주지만, 선입선출(consume_fifo_layers)은 입고 날짜 순으로만 차감하고
// 미래 날짜 입고분도 실재고가 모자라면 쓴다 — 아래 시험이 그 사실을 고정한다. 정책을 바꾸게 되면 이 시험을 같이 바꾼다.
// (음수 재고 저장 가드 apply_inventory_transaction 도 날짜를 보지 않지만, 시험 하네스에는 그 트리거가 없어 여기서 시험하지 못한다 — 마이그레이션 266 코드로만 확인.)

let h: Harness;
let product: string;

beforeEach(async () => {
  h = await createHarness();
  product = await h.makeProduct({ name: "예정품", cost: 100 });
}, 60000);

const purchase = (date: string, qty: number, cost: number) =>
  h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity: qty, unitCost: cost }])],
  );
const sale = (date: string, qty: number) =>
  h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity: qty, unitPrice: 300 }])],
  );

describe("예정(미래 날짜) 입고와 선입선출 — 지금 규칙", () => {
  it("선입선출은 입고 날짜 순이라, 오늘 판매가 앞선 입고분을 먼저 쓰고 미래 입고분은 마지막에 쓴다", async () => {
    await purchase("2026-10-01", 30, 100); // 실재고
    await purchase("2099-01-01", 100, 150); // 예정 입고
    await sale("2026-11-12", 50);
    const used = await h.db.query<{ d: string; cost: string; qty: string }>(
      `select po.purchase_date::text as d, fc.consumed_quantity::text as qty, fc.consumed_unit_cost::text as cost
         from public.fifo_consumptions fc
         join public.purchase_order_items poi on poi.id = fc.purchase_order_item_id
         join public.purchase_orders po on po.id = poi.purchase_order_id
        order by po.purchase_date`,
    );
    expect(used.rows.map((x) => [x.d, Number(x.qty), Number(x.cost)])).toEqual([
      ["2026-10-01", 30, 100],
      ["2099-01-01", 20, 150], // 실재고 30개를 넘는 20개는 아직 안 들어온 입고분에서 차감되고 그 단가(150)가 원가가 된다
    ]);
  });
});

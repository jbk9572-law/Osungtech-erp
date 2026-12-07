import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 마이그레이션 313 — 품목 없이 직접 입력한 매출 줄의 구분·원가. 규칙: ① 품목 있는 줄은 건드리지 않는다 ② 입력 순서(line_no)로 줄을 찾는다
// ③ 원가를 적으면 줄 원가(unit_cost)도 맞추고, 비우면 0 ④ 구분은 회사 안에서만 쓰고 이름이 겹치면 하나로 ⑤ 잘못된 값은 거절.

let h: Harness;
let product: string;

beforeEach(async () => {
  h = await createHarness();
  product = await h.makeProduct({ name: "모조지", cost: 100 });
}, 60000);

async function saleWithLines(lines: { productId?: string; customName?: string; quantity: number; unitPrice: number }[]): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => '2026-12-01', p_memo => null, p_created_by => $3, p_items => $4::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, h.ids.staff, JSON.stringify(lines.map((l) => ({ productId: l.productId ?? null, customName: l.customName ?? null, quantity: l.quantity, unitPrice: l.unitPrice })))],
  );
  return r.rows[0].id;
}
const kinds = async () => (await h.db.query<{ id: string; name: string }>(`select id, name from public.item_kinds order by sort_order`)).rows;
const lines = async (order: string) =>
  (await h.db.query<{ line_no: number; product_id: string | null; item_kind_id: string | null; custom_cost: string | null; unit_cost: string }>(
    `select line_no, product_id, item_kind_id, custom_cost::text, unit_cost::text from public.sales_order_items where sales_order_id = $1 order by line_no`, [order])).rows;
const apply = (order: string, extras: unknown) => h.db.query<{ n: number }>(`select public.apply_sale_item_extras($1, $2::jsonb) as n`, [order, JSON.stringify(extras)]);

describe("구분 목록", () => {
  it("비어 있으면 기본 두 가지를 만들고, 다시 불러도 늘지 않는다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    await h.db.query(`select public.ensure_item_kinds()`);
    expect((await kinds()).map((k) => k.name)).toEqual(["서비스·용역", "운송·기타"]);
  });
  it("같은 이름(대소문자·공백 무시)은 새로 만들지 않고 기존 것을 돌려준다", async () => {
    const a = (await h.db.query<{ id: string }>(`select public.add_item_kind('  설치비 ') as id`)).rows[0].id;
    const b = (await h.db.query<{ id: string }>(`select public.add_item_kind('설치비') as id`)).rows[0].id;
    expect(a).toBe(b);
    await expect(h.db.query(`select public.add_item_kind('   ')`)).rejects.toThrow(/구분 이름/);
    await expect(h.db.query(`select public.add_item_kind($1)`, ["가".repeat(31)])).rejects.toThrow(/구분 이름/);
  });
});

describe("줄에 구분·원가 붙이기", () => {
  it("품목 없는 줄에만 붙고, 원가를 적으면 줄 원가도 같이 맞춘다. 품목 있는 줄은 그대로다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    const [svc] = await kinds();
    const order = await saleWithLines([{ productId: product, quantity: 5, unitPrice: 300 }, { customName: "배송비", quantity: 1, unitPrice: 12000 }, { customName: "시안 작업", quantity: 1, unitPrice: 300000 }]);
    const n = (await apply(order, [{ lineNo: 1, kindId: svc.id, customCost: 999 }, { lineNo: 2, kindId: svc.id, customCost: 8000 }, { lineNo: 3, kindId: svc.id, customCost: null }])).rows[0].n;
    expect(n).toBe(2); // 1번 줄은 품목이 있어 건너뜀
    const rows = await lines(order);
    expect(rows[0].item_kind_id).toBeNull();
    expect(rows[0].custom_cost).toBeNull();
    expect(rows[1].item_kind_id).toBe(svc.id);
    expect(Number(rows[1].unit_cost)).toBe(8000);
    expect(rows[2].custom_cost).toBeNull(); // 원가 미입력
    expect(Number(rows[2].unit_cost)).toBe(0);
  });
  it("다시 적용하면(수정) 이전 값을 덮어쓰고, 원가를 지우면 0으로 돌아간다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    const [svc, ship] = await kinds();
    const order = await saleWithLines([{ customName: "배송비", quantity: 1, unitPrice: 12000 }]);
    await apply(order, [{ lineNo: 1, kindId: svc.id, customCost: 8000 }]);
    await apply(order, [{ lineNo: 1, kindId: ship.id, customCost: null }]);
    const r = (await lines(order))[0];
    expect(r.item_kind_id).toBe(ship.id);
    expect(r.custom_cost).toBeNull();
    expect(Number(r.unit_cost)).toBe(0);
  });
  it("소수 원가도 그대로 저장된다", async () => {
    const order = await saleWithLines([{ customName: "소포", quantity: 3, unitPrice: 100 }]);
    await apply(order, [{ lineNo: 1, kindId: null, customCost: 33.35 }]);
    expect(Number((await lines(order))[0].custom_cost)).toBe(33.35);
  });
  it("없는 줄 번호는 무시하고, 음수 원가·모르는 구분은 거절한다", async () => {
    const order = await saleWithLines([{ customName: "배송비", quantity: 1, unitPrice: 12000 }]);
    expect((await apply(order, [{ lineNo: 9, kindId: null, customCost: 1 }])).rows[0].n).toBe(0);
    await expect(apply(order, [{ lineNo: 1, kindId: null, customCost: -1 }])).rejects.toThrow(/0 이상/);
    await expect(apply(order, [{ lineNo: 1, kindId: "00000000-0000-0000-0000-000000000009", customCost: null }])).rejects.toThrow(/알 수 없는 구분/);
    expect((await apply(order, null)).rows[0].n).toBe(0);
  });
  it("다른 전표의 줄은 건드리지 않는다", async () => {
    const a = await saleWithLines([{ customName: "A", quantity: 1, unitPrice: 100 }]);
    const b = await saleWithLines([{ customName: "B", quantity: 1, unitPrice: 100 }]);
    await apply(a, [{ lineNo: 1, kindId: null, customCost: 50 }]);
    expect(Number((await lines(b))[0].unit_cost)).toBe(0);
  });
});

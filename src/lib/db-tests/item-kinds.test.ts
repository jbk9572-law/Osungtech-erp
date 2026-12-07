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

describe("저장 + 구분·원가를 한 번에(sale_with_extras)", () => {
  const args = (items: unknown, extra: Record<string, unknown> = {}) => ({
    p_customer_id: h.ids.customer, p_warehouse_id: h.ids.warehouse, p_order_date: "2026-12-01", p_memo: null, p_created_by: h.ids.staff,
    p_items: items, p_payment_method: null, p_delivery_method: null, p_doc_no: null, p_is_return: false, p_return_reason: null,
    p_is_carryover: false, p_tax_type: "과세", p_evidence_type: null, p_is_sample: false, ...extra,
  });
  const wrap = (mode: string, a: unknown, extras: unknown) => h.db.query<{ id: string }>(`select public.sale_with_extras($1, $2::jsonb, $3::jsonb) as id`, [mode, JSON.stringify(a), JSON.stringify(extras)]);
  const orderCount = async () => Number((await h.db.query<{ n: string }>(`select count(*)::text as n from public.sales_orders`)).rows[0].n);

  it("등록: 전표와 구분·원가가 같이 저장된다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    const [svc] = await kinds();
    const id = (await wrap("create", args([{ productId: null, customName: "배송비", quantity: 1, unitPrice: 12000 }]), [{ lineNo: 1, kindId: svc.id, customCost: 8000 }])).rows[0].id;
    const r = (await lines(id))[0];
    expect(r.item_kind_id).toBe(svc.id);
    expect(Number(r.unit_cost)).toBe(8000);
  });
  it("구분이 잘못되면 전표도 저장되지 않는다(반쪽 저장 없음)", async () => {
    await expect(wrap("create", args([{ productId: null, customName: "배송비", quantity: 1, unitPrice: 12000 }]), [{ lineNo: 1, kindId: "00000000-0000-0000-0000-000000000009", customCost: null }])).rejects.toThrow(/알 수 없는 구분/);
    expect(await orderCount()).toBe(0);
  });
  it("수정: 기존 전표가 고쳐지고 구분·원가가 새로 붙는다. 실패하면 수정 전 그대로다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    const [svc, ship] = await kinds();
    const id = (await wrap("create", args([{ productId: null, customName: "배송비", quantity: 1, unitPrice: 12000 }]), [{ lineNo: 1, kindId: svc.id, customCost: 8000 }])).rows[0].id;
    const upd = (items: unknown, extras: unknown) => wrap("update", { p_id: id, p_customer_id: h.ids.customer, p_warehouse_id: h.ids.warehouse, p_order_date: "2026-12-02", p_memo: null, p_updated_by: h.ids.staff, p_items: items, p_payment_method: null, p_delivery_method: null, p_doc_no: null, p_is_return: false, p_return_reason: null, p_is_carryover: false, p_tax_type: "과세", p_evidence_type: null, p_is_sample: false }, extras);
    await expect(upd([{ productId: null, customName: "배송비2", quantity: 2, unitPrice: 13000 }], [{ lineNo: 1, kindId: "00000000-0000-0000-0000-000000000009", customCost: null }])).rejects.toThrow(/알 수 없는 구분/);
    expect(Number((await h.db.query<{ q: string }>(`select quantity::text as q from public.sales_order_items where sales_order_id = $1`, [id])).rows[0].q)).toBe(1);
    await upd([{ productId: null, customName: "배송비2", quantity: 2, unitPrice: 13000 }], [{ lineNo: 1, kindId: ship.id, customCost: null }]);
    const r = (await lines(id))[0];
    expect(r.item_kind_id).toBe(ship.id);
    expect(Number(r.unit_cost)).toBe(0);
  });
  it("허용하지 않는 함수 이름·이상한 인수 이름·따옴표가 든 값도 안전하게 처리한다", async () => {
    await expect(wrap("drop", args([]), [])).rejects.toThrow(/알 수 없는 저장 방식/);
    await expect(wrap("create", args([{ productId: null, customName: "a", quantity: 1, unitPrice: 1 }], { "p_x; drop table public.sales_orders; --": "1" }), [])).rejects.toThrow(/잘못된 인수 이름/);
    const memo = "O'Brien '); drop table public.sales_orders; --";
    const id = (await wrap("create", args([{ productId: null, customName: "a", quantity: 1, unitPrice: 1 }], { p_memo: memo }), [])).rows[0].id;
    expect((await h.db.query<{ memo: string }>(`select memo from public.sales_orders where id = $1`, [id])).rows[0].memo).toBe(memo);
  });
});

describe("옛 직접입력 줄 정리(list_custom_line_cleanup / bulk_set_custom_lines)", () => {
  const cleanupIds = async () => (await h.db.query<{ item_id: string }>(`select item_id from public.list_custom_line_cleanup()`)).rows.map((r) => r.item_id);
  const bulk = (ids: string[], kind: string | null, setCost: boolean, cost: number | null) => h.db.query<{ n: number }>(`select public.bulk_set_custom_lines($1::uuid[], $2, $3, $4) as n`, [ids, kind, setCost, cost]);
  const itemId = async (order: string, line: number) => (await h.db.query<{ id: string }>(`select id from public.sales_order_items where sales_order_id = $1 and line_no = $2`, [order, line])).rows[0].id;

  it("구분이 없거나 원가가 비어 있는 직접입력 줄만 나오고, 품목 있는 줄·정리 끝난 줄은 나오지 않는다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    const [svc] = await kinds();
    const order = await saleWithLines([{ productId: product, quantity: 1, unitPrice: 300 }, { customName: "배송비", quantity: 1, unitPrice: 100 }, { customName: "작업", quantity: 1, unitPrice: 100 }]);
    await apply(order, [{ lineNo: 3, kindId: svc.id, customCost: 50 }]);
    expect(await cleanupIds()).toEqual([await itemId(order, 2)]);
  });
  it("일괄로 구분·원가를 붙이고, 원가를 지정하지 않으면 원가는 건드리지 않는다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    const [svc] = await kinds();
    const order = await saleWithLines([{ customName: "A", quantity: 1, unitPrice: 100 }, { customName: "B", quantity: 1, unitPrice: 100 }]);
    const ids = [await itemId(order, 1), await itemId(order, 2)];
    await h.as(h.ids.admin);
    expect((await bulk(ids, svc.id, false, null)).rows[0].n).toBe(2);
    let rows = await lines(order);
    expect(rows.every((r) => r.item_kind_id === svc.id && r.custom_cost === null)).toBe(true);
    await bulk(ids, null, true, 70);
    rows = await lines(order);
    expect(rows.every((r) => Number(r.custom_cost) === 70 && Number(r.unit_cost) === 70 && r.item_kind_id === svc.id)).toBe(true);
    expect(await cleanupIds()).toEqual([]);
  });
  it("일반 직원은 못 하고, 모르는 구분·음수 원가·500줄 초과는 거절한다", async () => {
    const order = await saleWithLines([{ customName: "A", quantity: 1, unitPrice: 100 }]);
    const ids = [await itemId(order, 1)];
    await expect(bulk(ids, null, true, 1)).rejects.toThrow(/관리자·매니저/);
    await h.as(h.ids.admin);
    await expect(bulk(ids, "00000000-0000-0000-0000-000000000009", false, null)).rejects.toThrow(/알 수 없는 구분/);
    await expect(bulk(ids, null, true, -1)).rejects.toThrow(/0 이상/);
    await expect(bulk(Array.from({ length: 501 }, () => ids[0]), null, true, 1)).rejects.toThrow(/500줄/);
  });
  it("마감일 이전 전표가 섞여 있으면 관리자만 할 수 있다", async () => {
    await h.db.exec(`update public.tenants set closing_date = '2026-12-31'`);
    const order = await saleWithLines([{ customName: "A", quantity: 1, unitPrice: 100 }]);
    const ids = [await itemId(order, 1)];
    await h.db.exec(`insert into public.profiles (id, role) values ('00000000-0000-0000-0000-0000000000aa', 'manager')`);
    await h.db.exec(`insert into public.tenant_members (user_id, tenant_id) values ('00000000-0000-0000-0000-0000000000aa', '${h.ids.tenant}')`);
    await h.as("00000000-0000-0000-0000-0000000000aa");
    await expect(bulk(ids, null, true, 1)).rejects.toThrow(/마감일/);
    await h.as(h.ids.admin);
    expect((await bulk(ids, null, true, 1)).rows[0].n).toBe(1);
  });
  it("품목이 있는 줄 id를 섞어도 그 줄은 바뀌지 않는다", async () => {
    const order = await saleWithLines([{ productId: product, quantity: 2, unitPrice: 300 }]);
    await h.as(h.ids.admin);
    const before = Number((await lines(order))[0].unit_cost);
    expect((await bulk([await itemId(order, 1)], null, true, 999)).rows[0].n).toBe(0);
    expect(Number((await lines(order))[0].unit_cost)).toBe(before);
  });
});

describe("매입 직접입력 줄 구분(purchase_with_extras, 314)", () => {
  const pargs = (items: unknown, extra: Record<string, unknown> = {}) => ({
    p_supplier_id: h.ids.supplier, p_warehouse_id: h.ids.warehouse, p_purchase_date: "2026-12-01", p_memo: null, p_created_by: h.ids.staff,
    p_items: items, p_payment_method: null, p_delivery_method: null, p_doc_no: null, p_is_carryover: false, p_tax_type: "과세", p_evidence_type: null, ...extra,
  });
  const pwrap = (mode: string, a: unknown, extras: unknown) => h.db.query<{ id: string }>(`select public.purchase_with_extras($1, $2::jsonb, $3::jsonb) as id`, [mode, JSON.stringify(a), JSON.stringify(extras)]);
  const plines = async (order: string) => (await h.db.query<{ line_no: number; product_id: string | null; item_kind_id: string | null }>(`select line_no, product_id, item_kind_id from public.purchase_order_items where purchase_order_id = $1 order by line_no`, [order])).rows;
  const pcount = async () => Number((await h.db.query<{ n: string }>(`select count(*)::text as n from public.purchase_orders`)).rows[0].n);

  it("등록: 직접입력 줄에만 구분이 붙고 품목 줄은 그대로다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    const [svc] = await kinds();
    const id = (await pwrap("create", pargs([{ productId: product, quantity: 5, unitCost: 100 }, { productId: null, customName: "운송료", quantity: 1, unitCost: 5000 }]), [{ lineNo: 1, kindId: svc.id }, { lineNo: 2, kindId: svc.id }])).rows[0].id;
    const rows = await plines(id);
    expect(rows[0].item_kind_id).toBeNull();
    expect(rows[1].item_kind_id).toBe(svc.id);
  });
  it("구분이 잘못되면 매입 전표도 저장되지 않는다", async () => {
    await expect(pwrap("create", pargs([{ productId: null, customName: "운송료", quantity: 1, unitCost: 5000 }]), [{ lineNo: 1, kindId: "00000000-0000-0000-0000-000000000009" }])).rejects.toThrow(/알 수 없는 구분/);
    expect(await pcount()).toBe(0);
  });
  it("수정: 구분이 바뀌고, 매입 모드가 아닌 함수 이름은 거절된다", async () => {
    await h.db.query(`select public.ensure_item_kinds()`);
    const [svc, ship] = await kinds();
    const id = (await pwrap("create", pargs([{ productId: null, customName: "운송료", quantity: 1, unitCost: 5000 }]), [{ lineNo: 1, kindId: svc.id }])).rows[0].id;
    await pwrap("update", { p_id: id, p_supplier_id: h.ids.supplier, p_warehouse_id: h.ids.warehouse, p_purchase_date: "2026-12-02", p_memo: null, p_updated_by: h.ids.staff, p_items: [{ productId: null, customName: "운송료", quantity: 1, unitCost: 5000 }], p_payment_method: null, p_delivery_method: null, p_doc_no: null, p_is_carryover: false, p_tax_type: "과세", p_evidence_type: null }, [{ lineNo: 1, kindId: ship.id }]);
    expect((await plines(id))[0].item_kind_id).toBe(ship.id);
    await expect(h.db.query(`select public.call_save_function('drop_table', '{}'::jsonb)`)).rejects.toThrow(/알 수 없는 저장 방식/);
  });
});

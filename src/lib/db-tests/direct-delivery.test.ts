import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 직납(매입+매출 동시등록) 1단계(마이그레이션 297): 짝 표시(direct_group_id)·출처 입고분 기록·묶음 삭제.
// 설계서에서 코드로 확인한 구멍 — 매출을 수정하면 짝이 끊김 / 삭제 순서(매출 → 매입) / 수량이 달라도 허용 / 입고분 여러 줄에 걸친 줄 — 을 하나씩 시험한다.

let h: Harness;
let product: string;

beforeEach(async () => {
  h = await createHarness();
  await h.db.exec(`
    create table public.data_check_runs (
      id uuid primary key default gen_random_uuid(),
      tenant_id uuid not null default public.current_tenant_id(),
      is_demo boolean not null default false,
      run_at timestamptz not null default now(),
      trigger_kind text not null, run_by uuid, duration_ms integer not null default 0,
      check_count integer not null default 0, problem_count integer not null default 0, info_count integer not null default 0,
      summary jsonb not null default '[]'::jsonb, details jsonb not null default '[]'::jsonb, note text
    );
  `);
  product = await h.makeProduct({ name: "직납품", cost: 100 });
}, 60000);

async function createCombo(opts: { purchaseItems: { quantity: number; unitCost?: number }[]; saleQty: number; date?: string }) {
  const r = await h.db.query<{ purchase_order_id: string; sale_order_id: string }>(
    `select * from public.create_purchase_and_sale_with_items(
       p_supplier_id => $1, p_customer_id => $2, p_warehouse_id => $3,
       p_purchase_date => $4, p_sale_date => $4, p_purchase_memo => null, p_sale_memo => null,
       p_created_by => $5, p_purchase_items => $6::jsonb, p_sale_items => $7::jsonb)`,
    [
      h.ids.supplier, h.ids.customer, h.ids.warehouse, opts.date ?? "2026-11-12", h.ids.staff,
      JSON.stringify(opts.purchaseItems.map((i) => ({ productId: product, quantity: i.quantity, unitCost: i.unitCost ?? 150 }))),
      JSON.stringify([{ productId: product, quantity: opts.saleQty, unitPrice: 300 }]),
    ],
  );
  return r.rows[0];
}
async function createPlainPurchase(date: string, quantity: number): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity, unitCost: 150 }])],
  );
  return r.rows[0].id;
}
async function createPlainSale(date: string, quantity: number): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity, unitPrice: 300 }])],
  );
  return r.rows[0].id;
}
const remaining = async (purchaseId: string) =>
  Number((await h.db.query<{ r: string }>(`select sum(remaining_quantity) as r from public.purchase_order_items where purchase_order_id = $1`, [purchaseId])).rows[0].r);
const exists = async (table: "sales_orders" | "purchase_orders", id: string) =>
  (await h.db.query(`select 1 from public.${table} where id = $1`, [id])).rows.length === 1;
async function stock(): Promise<number> {
  const r = await h.db.query<{ q: string | null }>(`select sum(case when type = 'in' then quantity when type = 'out' then -quantity else quantity end) as q from public.inventory_transactions where product_id = $1`, [product]);
  return Number(r.rows[0].q ?? 0);
}
const deleteGroup = (groupId: string) => h.db.query(`select public.delete_direct_group($1, $2)`, [groupId, h.ids.staff]);
async function groupOf(orderTable: "sales_orders" | "purchase_orders", id: string): Promise<string | null> {
  return (await h.db.query<{ g: string | null }>(`select direct_group_id as g from public.${orderTable} where id = $1`, [id])).rows[0].g;
}

describe("직납 짝 표시", () => {
  it("두 전표가 같은 묶음 번호를 갖고, 매출 줄에 출처 입고분이 기록된다", async () => {
    const { purchase_order_id, sale_order_id } = await createCombo({ purchaseItems: [{ quantity: 100 }], saleQty: 60 });
    const gp = await groupOf("purchase_orders", purchase_order_id);
    const gs = await groupOf("sales_orders", sale_order_id);
    expect(gp).not.toBeNull();
    expect(gp).toBe(gs);
    const link = await h.db.query<{ source: string | null; poi: string }>(
      `select soi.source_purchase_item_id as source, (select id from public.purchase_order_items where purchase_order_id = $2) as poi from public.sales_order_items soi where soi.sales_order_id = $1`,
      [sale_order_id, purchase_order_id],
    );
    expect(link.rows[0].source).toBe(link.rows[0].poi);
  });

  it("일반 매입·매출 전표는 묶음 번호가 없다", async () => {
    const p = await createPlainPurchase("2026-11-10", 50);
    const s = await createPlainSale("2026-11-11", 10);
    expect(await groupOf("purchase_orders", p)).toBeNull();
    expect(await groupOf("sales_orders", s)).toBeNull();
  });

  it("서로 다른 직납은 서로 다른 묶음 번호", async () => {
    const a = await createCombo({ purchaseItems: [{ quantity: 10 }], saleQty: 10 });
    const b = await createCombo({ purchaseItems: [{ quantity: 10 }], saleQty: 10 });
    expect(await groupOf("sales_orders", a.sale_order_id)).not.toBe(await groupOf("sales_orders", b.sale_order_id));
  });
});

describe("직납 매출 수정 — 출처 연결은 유지된다(구멍 1, 정정)", () => {
  // 원가 차감은 회사 전체 선입선출(마이그레이션 241에서 "불러온 입고분 먼저 차감"을 뺐다)이라 수정하면 가장 오래된 입고분부터 다시 잡힌다 — 이건 의도된 규칙이다.
  // 출처 연결(source_purchase_item_id)은 "입고 불러오기"에서 이미 나간 입고분이 또 불러와지지 않게 하는 용도라, 수정 화면이 넘기는 값 그대로 유지되는지를 본다.
  it("수정 화면이 하듯 출처를 넘기면 연결이 유지되고, 불러올 수 있는 남은 수량이 맞게 줄어든다", async () => {
    const older = await createPlainPurchase("2026-11-01", 500);
    const { purchase_order_id, sale_order_id } = await createCombo({ purchaseItems: [{ quantity: 100 }], saleQty: 100 });
    expect(await remaining(purchase_order_id)).toBe(0);
    const poi = (await h.db.query<{ id: string }>(`select id from public.purchase_order_items where purchase_order_id = $1`, [purchase_order_id])).rows[0].id;
    const src = (await h.db.query<{ s: string }>(`select source_purchase_item_id as s from public.sales_order_items where sales_order_id = $1`, [sale_order_id])).rows[0].s;
    expect(src).toBe(poi);
    await h.db.query(
      `select public.update_sale_with_items(p_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_order_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`,
      [sale_order_id, h.ids.customer, h.ids.warehouse, "2026-11-12", h.ids.staff,
        JSON.stringify([{ productId: product, quantity: 80, unitPrice: 300, sourcePurchaseItemId: src }])],
    );
    const after = (await h.db.query<{ s: string | null }>(`select source_purchase_item_id as s from public.sales_order_items where sales_order_id = $1`, [sale_order_id])).rows[0].s;
    expect(after).toBe(poi); // 연결 유지
    const importable = (await h.db.query<{ n: string }>(
      `select (poi.quantity - coalesce((select sum(soi.quantity) from public.sales_order_items soi where soi.source_purchase_item_id = poi.id), 0)) as n from public.purchase_order_items poi where poi.id = $1`, [poi],
    )).rows[0].n;
    expect(Number(importable)).toBe(20); // 80을 팔았으니 불러올 수 있는 건 20
    // 재고 수량은 그대로 맞다(원가 차감 순서는 선입선출이라 오래된 입고분에서 나가는 것이 정상)
    expect(await remaining(older) + (await remaining(purchase_order_id))).toBe(500 + 100 - 80);
  });

  it("연결이 없는 옛 방식이었다면 이미 나간 직납 입고분이 '불러오기'에 100% 남는다 — 새 직납은 그렇지 않다", async () => {
    const { purchase_order_id } = await createCombo({ purchaseItems: [{ quantity: 100 }], saleQty: 100 });
    const importable = (await h.db.query<{ n: string }>(
      `select (poi.quantity - coalesce((select sum(soi.quantity) from public.sales_order_items soi where soi.source_purchase_item_id = poi.id), 0)) as n from public.purchase_order_items poi where poi.purchase_order_id = $1`, [purchase_order_id],
    )).rows[0].n;
    expect(Number(importable)).toBe(0);
  });
});

describe("직납 묶음 삭제 (구멍 2)", () => {
  it("매출 → 매입 순서로 한 번에 지우고 재고는 처음으로 돌아간다", async () => {
    await createPlainPurchase("2026-11-01", 40);
    const before = await stock();
    const { purchase_order_id, sale_order_id } = await createCombo({ purchaseItems: [{ quantity: 100 }], saleQty: 100 });
    await deleteGroup((await groupOf("sales_orders", sale_order_id))!);
    expect(await exists("sales_orders", sale_order_id)).toBe(false);
    expect(await exists("purchase_orders", purchase_order_id)).toBe(false);
    expect(await stock()).toBe(before);
  });

  it("수량이 달라도(매입 100, 매출 60) 묶음 삭제가 된다 — 남은 수량 40도 함께 사라진다", async () => {
    const { purchase_order_id, sale_order_id } = await createCombo({ purchaseItems: [{ quantity: 100 }], saleQty: 60 });
    expect(await stock()).toBe(40);
    await deleteGroup((await groupOf("sales_orders", sale_order_id))!);
    expect(await exists("purchase_orders", purchase_order_id)).toBe(false);
    expect(await stock()).toBe(0);
  });

  it("매입 입고분을 다른 매출이 이미 쓴 경우 — 둘 다 그대로 남는다(한 번에 실패)", async () => {
    const { purchase_order_id, sale_order_id } = await createCombo({ purchaseItems: [{ quantity: 100 }], saleQty: 60 });
    await createPlainSale("2026-11-13", 30); // 직납 입고분의 남은 40 중 30을 쓴다
    await expect(deleteGroup((await groupOf("sales_orders", sale_order_id))!)).rejects.toThrow(/소진/);
    expect(await exists("sales_orders", sale_order_id)).toBe(true); // 매출이 먼저 지워졌다가 되돌려졌어야 한다
    expect(await exists("purchase_orders", purchase_order_id)).toBe(true);
    expect(await remaining(purchase_order_id)).toBe(10);
  });

  it("없는 묶음 번호는 오류", async () => {
    await expect(deleteGroup("11111111-1111-1111-1111-111111111111")).rejects.toThrow(/찾을 수 없습니다/);
  });

  it("한쪽 전표만 이미 지워진 묶음도 남은 쪽을 지울 수 있다", async () => {
    const { purchase_order_id, sale_order_id } = await createCombo({ purchaseItems: [{ quantity: 10 }], saleQty: 10 });
    const g = (await groupOf("sales_orders", sale_order_id))!;
    await h.db.query(`select public.delete_sale_with_items($1, $2)`, [sale_order_id, h.ids.staff]);
    await deleteGroup(g);
    expect(await exists("purchase_orders", purchase_order_id)).toBe(false);
  });
});

describe("입고분 여러 줄에 걸친 직납 줄 (구멍: 출처를 하나로 못 정함)", () => {
  it("묶음 번호는 달리지만 출처 입고분은 비워 둔다(입고분 연결 수량 가드를 깨지 않는다)", async () => {
    const { sale_order_id } = await createCombo({ purchaseItems: [{ quantity: 60 }, { quantity: 60 }], saleQty: 100 });
    const row = (await h.db.query<{ s: string | null }>(`select source_purchase_item_id as s from public.sales_order_items where sales_order_id = $1`, [sale_order_id])).rows[0];
    expect(row.s).toBeNull();
    expect(await groupOf("sales_orders", sale_order_id)).not.toBeNull();
  });
});

describe("옛 직납 짝 찾기·묶음 번호 부여 (마이그레이션 298)", () => {
  // 옛 직납 = 묶음 번호가 없는 같은 시각 두 전표. 새 직납을 만든 뒤 번호만 지워 흉내 낸다.
  async function legacyCombo(qty = 100) {
    const r = await createCombo({ purchaseItems: [{ quantity: qty }], saleQty: qty });
    await h.db.query(`update public.purchase_orders set direct_group_id = null where id = $1`, [r.purchase_order_id]);
    await h.db.query(`update public.sales_orders set direct_group_id = null where id = $1`, [r.sale_order_id]);
    return r;
  }
  const candidates = async () =>
    (await h.db.query<{ c_purchase_id: string; c_sale_id: string; c_status: string }>(`select c_purchase_id, c_sale_id, c_status from public.direct_group_legacy_candidates()`)).rows;

  it("같은 시각·같은 사람·같은 창고·품목이 맞는 1:1 짝만 '확실'로 찾는다", async () => {
    const { purchase_order_id, sale_order_id } = await legacyCombo();
    await h.as(h.ids.admin);
    const found = await candidates();
    expect(found).toEqual([{ c_purchase_id: purchase_order_id, c_sale_id: sale_order_id, c_status: "match" }]);
  });

  it("따로 등록한 매입·매출(시각이 다름)은 후보가 아니다", async () => {
    await h.db.query(`select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => '2026-11-12', p_memo => null, p_created_by => $3, p_items => $4::jsonb)`,
      [h.ids.supplier, h.ids.warehouse, h.ids.staff, JSON.stringify([{ productId: product, quantity: 10, unitCost: 100 }])]);
    await h.db.query(`select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => '2026-11-12', p_memo => null, p_created_by => $3, p_items => $4::jsonb)`,
      [h.ids.customer, h.ids.warehouse, h.ids.staff, JSON.stringify([{ productId: product, quantity: 5, unitPrice: 300 }])]);
    await h.as(h.ids.admin);
    expect(await candidates()).toEqual([]);
  });

  it("한쪽이 둘 이상과 맞으면 '애매'로만 남기고 적용하지 않는다", async () => {
    const a = await legacyCombo();
    const b = await legacyCombo();
    // 일괄 가져오기처럼 네 전표가 같은 시각이 된 상황
    await h.db.query(`update public.purchase_orders set created_at = '2026-11-12 10:00:00+00' where id in ($1, $2)`, [a.purchase_order_id, b.purchase_order_id]);
    await h.db.query(`update public.sales_orders set created_at = '2026-11-12 10:00:00+00' where id in ($1, $2)`, [a.sale_order_id, b.sale_order_id]);
    await h.as(h.ids.admin);
    const found = await candidates();
    expect(found).toHaveLength(4);
    expect(found.every((f) => f.c_status === "ambiguous")).toBe(true);
    const n = (await h.db.query<{ n: number }>(`select public.apply_direct_group_legacy() as n`)).rows[0].n;
    expect(n).toBe(0);
    expect(await groupOf("sales_orders", a.sale_order_id)).toBeNull();
  });

  it("매출에 매입에 없는 품목이 있으면 후보가 아니다", async () => {
    const { sale_order_id } = await legacyCombo();
    const other = await h.makeProduct({ name: "다른품목", cost: 1 });
    await h.db.query(`update public.sales_order_items set product_id = $1 where sales_order_id = $2`, [other, sale_order_id]);
    await h.as(h.ids.admin);
    expect(await candidates()).toEqual([]);
  });

  it("적용하면 두 전표에 같은 묶음 번호가 붙고, 재고·금액은 그대로이며, 이력이 남고, 다시 돌려도 0건이다", async () => {
    const { purchase_order_id, sale_order_id } = await legacyCombo();
    const before = (await h.db.query(`select (select coalesce(sum(quantity),0) from public.inventory_transactions) as inv, (select coalesce(sum(unit_cost),0) from public.sales_order_items) as c`)).rows[0];
    await h.as(h.ids.admin);
    const n = (await h.db.query<{ n: number }>(`select public.apply_direct_group_legacy() as n`)).rows[0].n;
    expect(n).toBe(1);
    const gp = await groupOf("purchase_orders", purchase_order_id);
    expect(gp).not.toBeNull();
    expect(await groupOf("sales_orders", sale_order_id)).toBe(gp);
    const after = (await h.db.query(`select (select coalesce(sum(quantity),0) from public.inventory_transactions) as inv, (select coalesce(sum(unit_cost),0) from public.sales_order_items) as c`)).rows[0];
    expect(after).toEqual(before);
    const hist = (await h.db.query<{ note: string }>(`select note from public.data_check_runs where trigger_kind = 'fix'`)).rows;
    expect(hist.map((x) => x.note)).toEqual(["옛 직납 짝 1쌍에 묶음 번호 부여"]);
    expect((await h.db.query<{ n: number }>(`select public.apply_direct_group_legacy() as n`)).rows[0].n).toBe(0);
    // 이제 묶음 삭제도 된다
    await h.db.query(`select public.delete_direct_group($1, $2)`, [gp, h.ids.admin]);
    expect(await exists("sales_orders", sale_order_id)).toBe(false);
    expect(await exists("purchase_orders", purchase_order_id)).toBe(false);
  });

  it("관리자가 아니면 미리보기도 적용도 거절한다", async () => {
    await legacyCombo();
    await h.as(h.ids.staff);
    await expect(h.db.query(`select * from public.direct_group_legacy_candidates()`)).rejects.toThrow(/관리자만/);
    await expect(h.db.query(`select public.apply_direct_group_legacy()`)).rejects.toThrow(/관리자만/);
  });
});

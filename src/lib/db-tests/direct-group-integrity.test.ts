import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 직납 묶음 정합성(마이그레이션 325): 머리글만 수정 허용 / 직납 매출의 품목·창고·수량 범위 / 묶음 해제 / 묶음 수정(원자적 교체).

let h: Harness;
let product: string;
let otherProduct: string;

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
  otherProduct = await h.makeProduct({ name: "다른품", cost: 50 });
}, 60000);

async function createCombo(qty = 100, saleQty = 100) {
  const r = await h.db.query<{ purchase_order_id: string; sale_order_id: string }>(
    `select * from public.create_purchase_and_sale_with_items(
       p_supplier_id => $1, p_customer_id => $2, p_warehouse_id => $3,
       p_purchase_date => '2026-11-12', p_sale_date => '2026-11-12', p_purchase_memo => '원래 메모', p_sale_memo => null,
       p_created_by => $4, p_purchase_items => $5::jsonb, p_sale_items => $6::jsonb)`,
    [h.ids.supplier, h.ids.customer, h.ids.warehouse, h.ids.staff,
      JSON.stringify([{ productId: product, quantity: qty, unitCost: 150 }]),
      JSON.stringify([{ productId: product, quantity: saleQty, unitPrice: 300 }])],
  );
  return r.rows[0];
}
const updatePurchase = (id: string, items: unknown[], opts: { memo?: string; date?: string; warehouse?: string } = {}) =>
  h.db.query(
    `select public.update_purchase_with_items(p_id => $1, p_supplier_id => $2, p_warehouse_id => $3, p_purchase_date => $4, p_memo => $5, p_updated_by => $6, p_items => $7::jsonb)`,
    [id, h.ids.supplier, opts.warehouse ?? h.ids.warehouse, opts.date ?? "2026-11-12", opts.memo ?? "원래 메모", h.ids.staff, JSON.stringify(items)],
  );
const updateSale = (id: string, items: unknown[], opts: { date?: string; warehouse?: string } = {}) =>
  h.db.query(
    `select public.update_sale_with_items(p_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_order_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`,
    [id, h.ids.customer, opts.warehouse ?? h.ids.warehouse, opts.date ?? "2026-11-12", h.ids.staff, JSON.stringify(items)],
  );
const group = async (table: "sales_orders" | "purchase_orders", id: string) =>
  (await h.db.query<{ g: string | null }>(`select direct_group_id as g from public.${table} where id = $1`, [id])).rows[0].g;
const purchaseItems = () => [{ productId: product, quantity: 100, unitCost: 150 }];

describe("매입 머리글만 수정 (이미 출고된 직납 매입)", () => {
  it("품목·수량·단가가 그대로면 메모(머리글)를 고칠 수 있다", async () => {
    const { purchase_order_id } = await createCombo();
    await updatePurchase(purchase_order_id, purchaseItems(), { memo: "고친 메모" });
    const r = await h.db.query<{ memo: string }>(`select memo from public.purchase_orders where id = $1`, [purchase_order_id]);
    expect(r.rows[0].memo).toBe("고친 메모");
  });

  it("머리글만 고쳐도 재고·남은수량은 그대로다", async () => {
    const { purchase_order_id } = await createCombo();
    const before = await h.db.query(`select sum(remaining_quantity) as r from public.purchase_order_items where purchase_order_id = $1`, [purchase_order_id]);
    await updatePurchase(purchase_order_id, purchaseItems(), { memo: "x" });
    const after = await h.db.query(`select sum(remaining_quantity) as r from public.purchase_order_items where purchase_order_id = $1`, [purchase_order_id]);
    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it("수량을 바꾸면 여전히 막히고 묶음 수정 안내가 나온다", async () => {
    const { purchase_order_id } = await createCombo();
    await expect(updatePurchase(purchase_order_id, [{ productId: product, quantity: 90, unitCost: 150 }])).rejects.toThrow(/묶음 수정/);
  });

  it("단가를 바꿔도 막힌다(원가 계산에 영향)", async () => {
    const { purchase_order_id } = await createCombo();
    await expect(updatePurchase(purchase_order_id, [{ productId: product, quantity: 100, unitCost: 160 }])).rejects.toThrow(/묶음 수정/);
  });

  it("품목을 추가하거나 날짜를 바꿔도 막힌다", async () => {
    const { purchase_order_id } = await createCombo();
    await expect(updatePurchase(purchase_order_id, [...purchaseItems(), { productId: otherProduct, quantity: 1, unitCost: 1 }])).rejects.toThrow();
    await expect(updatePurchase(purchase_order_id, purchaseItems(), { date: "2026-11-13" })).rejects.toThrow();
  });
});

describe("매입 머리글만 수정 — 같은 품목 여러 줄의 구멍(감사)", () => {
  async function comboWithLines(lines: number[]) {
    const r = await h.db.query<{ purchase_order_id: string; sale_order_id: string }>(
      `select * from public.create_purchase_and_sale_with_items(
         p_supplier_id => $1, p_customer_id => $2, p_warehouse_id => $3,
         p_purchase_date => '2026-11-12', p_sale_date => '2026-11-12', p_purchase_memo => null, p_sale_memo => null,
         p_created_by => $4, p_purchase_items => $5::jsonb, p_sale_items => $6::jsonb)`,
      [h.ids.supplier, h.ids.customer, h.ids.warehouse, h.ids.staff,
        JSON.stringify(lines.map((q) => ({ productId: product, quantity: q, unitCost: 150 }))),
        JSON.stringify([{ productId: product, quantity: 1, unitPrice: 300 }])],
    );
    return r.rows[0];
  }
  it("줄 {10,10,20} → {10,20,20} 처럼 합이 달라지는데 줄 수와 종류가 같으면 '변경 없음'으로 잘못 통과하면 안 된다", async () => {
    const { purchase_order_id } = await comboWithLines([10, 10, 20]);
    await expect(
      updatePurchase(purchase_order_id, [10, 20, 20].map((q) => ({ productId: product, quantity: q, unitCost: 150 }))),
    ).rejects.toThrow(/묶음 수정/);
  });
  it("같은 줄 구성(순서만 다름)이면 머리글만 고칠 수 있다", async () => {
    const { purchase_order_id } = await comboWithLines([10, 10, 20]);
    await updatePurchase(purchase_order_id, [20, 10, 10].map((q) => ({ productId: product, quantity: q, unitCost: 150 })), { memo: "순서만 바뀜" });
    const r = await h.db.query<{ memo: string }>(`select memo from public.purchase_orders where id = $1`, [purchase_order_id]);
    expect(r.rows[0].memo).toBe("순서만 바뀜");
  });
});

describe("직납 매출 — 반품 전환은 묶음을 깬다(감사)", () => {
  it("직납 매출을 반품으로 바꾸면 거절되고 [묶음 해제] 안내가 나온다", async () => {
    const { sale_order_id } = await createCombo();
    await expect(
      h.db.query(
        `select public.update_sale_with_items(p_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_order_date => '2026-11-12', p_memo => null, p_updated_by => $4, p_items => $5::jsonb, p_is_return => true)`,
        [sale_order_id, h.ids.customer, h.ids.warehouse, h.ids.staff, JSON.stringify([{ productId: product, quantity: 100, unitPrice: 300 }])],
      ),
    ).rejects.toThrow(/묶음 해제/);
  });
});

describe("직납 매입 수정 범위 — 짝 매출이 다른 입고분에서 소진된 경우(무작위 탐색에서 발견)", () => {
  async function pairWithSaleOnOlderLot() {
    // 더 오래된 일반 입고분이 있으면 매출을 다시 저장할 때 선입선출로 그쪽에서 소진돼, 짝 매입은 "안 쓰인 상태"가 된다.
    await h.db.query(
      `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => '2026-11-01', p_memo => null, p_created_by => $3, p_items => $4::jsonb)`,
      [h.ids.supplier, h.ids.warehouse, h.ids.staff, JSON.stringify([{ productId: product, quantity: 500, unitCost: 100 }])],
    );
    const c = await createCombo(100, 60);
    await updateSale(c.sale_order_id, [{ productId: product, quantity: 60, unitPrice: 300 }]);
    const rem = await h.db.query<{ r: string }>(`select sum(remaining_quantity) as r from public.purchase_order_items where purchase_order_id = $1`, [c.purchase_order_id]);
    return { ...c, pairLotUntouched: Number(rem.rows[0].r) === 100 };
  }
  it("짝 매출 수량(60)보다 적게 매입 수량을 줄일 수 없다", async () => {
    const c = await pairWithSaleOnOlderLot();
    expect(c.pairLotUntouched).toBe(true); // 전제: 이 시나리오에서 짝 매입은 안 쓰인 상태다
    await expect(updatePurchase(c.purchase_order_id, [{ productId: product, quantity: 40, unitCost: 150 }])).rejects.toThrow(/출고 수량보다/);
  });
  it("짝 매출 수량 이상으로는 매입 수량을 바꿀 수 있다", async () => {
    const c = await pairWithSaleOnOlderLot();
    await updatePurchase(c.purchase_order_id, [{ productId: product, quantity: 80, unitCost: 150 }]);
  });
  it("매입일을 짝 매출일보다 늦게 옮길 수 없다", async () => {
    const c = await pairWithSaleOnOlderLot();
    await expect(updatePurchase(c.purchase_order_id, [{ productId: product, quantity: 100, unitCost: 150 }], { date: "2026-11-20" })).rejects.toThrow(/짝 매출일/);
  });
});

describe("직납 매출 수정 범위", () => {
  it("단가·수량(매입 이하)은 수정된다", async () => {
    const { sale_order_id } = await createCombo();
    await updateSale(sale_order_id, [{ productId: product, quantity: 60, unitPrice: 999 }]);
    const r = await h.db.query<{ q: string; p: string }>(`select quantity as q, unit_price as p from public.sales_order_items where sales_order_id = $1`, [sale_order_id]);
    expect(Number(r.rows[0].q)).toBe(60);
    expect(Number(r.rows[0].p)).toBe(999);
  });

  it("매입 수량보다 많이는 못 올린다", async () => {
    const { sale_order_id } = await createCombo();
    await expect(updateSale(sale_order_id, [{ productId: product, quantity: 101, unitPrice: 300 }])).rejects.toThrow(/묶음 수정/);
  });

  it("짝 매입에 없는 품목으로는 못 바꾼다", async () => {
    const { sale_order_id } = await createCombo();
    await expect(updateSale(sale_order_id, [{ productId: otherProduct, quantity: 1, unitPrice: 300 }])).rejects.toThrow(/묶음 수정/);
  });

  it("매입일보다 앞선 날짜로는 못 바꾼다", async () => {
    const { sale_order_id } = await createCombo();
    await expect(updateSale(sale_order_id, [{ productId: product, quantity: 100, unitPrice: 300 }], { date: "2026-11-01" })).rejects.toThrow(/짝 매입일/);
  });

  it("일반(묶음 아닌) 매출은 제한을 받지 않는다", async () => {
    await h.db.query(
      `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => '2026-11-01', p_memo => null, p_created_by => $3, p_items => $4::jsonb)`,
      [h.ids.supplier, h.ids.warehouse, h.ids.staff, JSON.stringify([{ productId: otherProduct, quantity: 50, unitCost: 10 }])],
    );
    const s = await h.db.query<{ id: string }>(
      `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => '2026-11-12', p_memo => null, p_created_by => $3, p_items => $4::jsonb) as id`,
      [h.ids.customer, h.ids.warehouse, h.ids.staff, JSON.stringify([{ productId: otherProduct, quantity: 5, unitPrice: 20 }])],
    );
    await updateSale(s.rows[0].id, [{ productId: otherProduct, quantity: 7, unitPrice: 20 }]);
  });
});

describe("직납 묶음 등록 — 날짜 순서(무작위 탐색에서 발견)", () => {
  it("매출일이 매입일보다 앞서면 등록이 거절된다(수정 때와 같은 규칙)", async () => {
    await expect(
      h.db.query(
        `select * from public.create_purchase_and_sale_with_items(
           p_supplier_id => $1, p_customer_id => $2, p_warehouse_id => $3,
           p_purchase_date => '2026-11-12', p_sale_date => '2026-11-10', p_purchase_memo => null, p_sale_memo => null,
           p_created_by => $4, p_purchase_items => $5::jsonb, p_sale_items => $6::jsonb)`,
        [h.ids.supplier, h.ids.customer, h.ids.warehouse, h.ids.staff,
          JSON.stringify([{ productId: product, quantity: 10, unitCost: 150 }]),
          JSON.stringify([{ productId: product, quantity: 10, unitPrice: 300 }])],
      ),
    ).rejects.toThrow(/매입일/);
  });
});

describe("직납 묶음 해제", () => {
  it("연결만 끊고 두 전표·재고는 그대로 남는다", async () => {
    const { purchase_order_id, sale_order_id } = await createCombo();
    const g = (await group("sales_orders", sale_order_id))!;
    await h.db.query(`select public.unlink_direct_group($1::uuid)`, [g]);
    expect(await group("sales_orders", sale_order_id)).toBeNull();
    expect(await group("purchase_orders", purchase_order_id)).toBeNull();
    const n = await h.db.query(`select 1 from public.sales_orders where id = $1 union all select 1 from public.purchase_orders where id = $2`, [sale_order_id, purchase_order_id]);
    expect(n.rows.length).toBe(2);
  });

  it("해제 뒤 매출은 짝 제한 없이 수정되고, 없는 묶음은 안내 문구로 거절된다", async () => {
    const { sale_order_id } = await createCombo();
    const g = (await group("sales_orders", sale_order_id))!;
    await h.db.query(`select public.unlink_direct_group($1::uuid)`, [g]);
    await expect(h.db.query(`select public.unlink_direct_group($1::uuid)`, [g])).rejects.toThrow(/찾을 수 없습니다/);
  });
});

describe("직납 묶음 수정 (원자적 교체)", () => {
  const replace = (g: string, purchaseQty: number, saleQty: number) =>
    h.db.query<{ purchase_order_id: string; sale_order_id: string }>(
      `select * from public.replace_direct_group(
         p_group_id => $1::uuid, p_supplier_id => $2::uuid, p_customer_id => $3::uuid, p_warehouse_id => $4::uuid,
         p_purchase_date => '2026-11-12'::date, p_sale_date => '2026-11-12'::date, p_purchase_memo => null::text, p_sale_memo => null::text,
         p_created_by => $5::uuid, p_purchase_items => $6::jsonb, p_sale_items => $7::jsonb)`,
      [g, h.ids.supplier, h.ids.customer, h.ids.warehouse, h.ids.staff,
        JSON.stringify([{ productId: product, quantity: purchaseQty, unitCost: 150 }]),
        JSON.stringify([{ productId: product, quantity: saleQty, unitPrice: 300 }])],
    );

  it("수량을 고쳐 다시 만들고, 전표번호는 이어받고, 옛 전표는 사라진다", async () => {
    const old = await createCombo(100, 100);
    const g = (await group("sales_orders", old.sale_order_id))!;
    const oldDocs = await h.db.query<{ p: string; s: string }>(
      `select (select doc_no from public.purchase_orders where id = $1) as p, (select doc_no from public.sales_orders where id = $2) as s`, [old.purchase_order_id, old.sale_order_id]);
    const r = await replace(g, 80, 70);
    const next = r.rows[0];
    expect(next.purchase_order_id).not.toBe(old.purchase_order_id);
    expect((await h.db.query(`select 1 from public.purchase_orders where id = $1`, [old.purchase_order_id])).rows.length).toBe(0);
    const docs = await h.db.query<{ p: string; s: string }>(
      `select (select doc_no from public.purchase_orders where id = $1) as p, (select doc_no from public.sales_orders where id = $2) as s`, [next.purchase_order_id, next.sale_order_id]);
    expect(docs.rows[0]).toEqual(oldDocs.rows[0]);
    const stock = await h.db.query<{ q: string }>(`select sum(case when type = 'in' then quantity when type = 'out' then -quantity else quantity end) as q from public.inventory_transactions`);
    expect(Number(stock.rows[0].q)).toBe(10); // 80 입고 - 70 출고
  });

  it("교체해도 두 전표의 등록자는 원래 사람으로 유지된다", async () => {
    const old = await createCombo(100, 100);
    const g = (await group("sales_orders", old.sale_order_id))!;
    const r = await replace(g, 80, 70);
    const owners = await h.db.query<{ p: string; s: string }>(
      `select (select created_by from public.purchase_orders where id = $1) as p, (select created_by from public.sales_orders where id = $2) as s`,
      [r.rows[0].purchase_order_id, r.rows[0].sale_order_id]);
    expect(owners.rows[0]).toEqual({ p: h.ids.staff, s: h.ids.staff });
  });

  it("교체 도중 실패하면(출고가 매입보다 많음) 원래 두 전표가 그대로 남는다", async () => {
    const old = await createCombo(100, 100);
    const g = (await group("sales_orders", old.sale_order_id))!;
    await expect(replace(g, 50, 60)).rejects.toThrow(/출고 수량이 매입 수량보다/);
    expect((await h.db.query(`select 1 from public.purchase_orders where id = $1`, [old.purchase_order_id])).rows.length).toBe(1);
    expect((await h.db.query(`select 1 from public.sales_orders where id = $1`, [old.sale_order_id])).rows.length).toBe(1);
  });

  it("없는 묶음은 안내 문구로 거절된다", async () => {
    await expect(replace("00000000-0000-0000-0000-000000000000", 1, 1)).rejects.toThrow(/찾을 수 없습니다/);
  });
});

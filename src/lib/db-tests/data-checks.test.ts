import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, latestFunctionSql, type Harness, stockGuardPrereqSql } from "./pg-harness";

// 데이터 점검(마이그레이션 293)이 "정말 잡는가" — 정상 상태에서 문제 0건이어야 하고(오탐 없음),
// 일부러 기록을 망가뜨리면 항목마다 정확히 그 항목이 잡혀야 한다(미탐 없음). 점검은 읽기 전용이고 다른 회사 것은 안 보여야 한다.

let h: Harness;
let product: string;

beforeEach(async () => {
  h = await createHarness();
  // 재고 저장 테이블·트리거와 회사/데모 열 — 하네스의 최소 스키마에 점검이 읽는 것만 덧붙인다(운영 마이그레이션 85·99와 같은 열 이름).
  await h.db.exec(`
    alter table public.products add column tenant_id uuid default public.current_tenant_id();
    alter table public.products add column is_demo boolean not null default false;
    alter table public.sales_order_items add column is_demo boolean not null default false;
    alter table public.purchase_order_items add column is_demo boolean not null default false;
    alter table public.inventory_transactions add column if not exists is_demo boolean not null default false;
    alter table public.inventory_transactions add column counted_absolute_quantity numeric;
    create table public.inventory (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null, warehouse_id uuid, quantity numeric not null default 0,
      updated_at timestamptz default now(),
      tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false
    );
    alter table public.customers add column if not exists tenant_id uuid default public.current_tenant_id();
    alter table public.suppliers add column if not exists tenant_id uuid default public.current_tenant_id();
    alter table public.warehouses add column if not exists tenant_id uuid default public.current_tenant_id();
    create table public.tax_invoices (
      id uuid primary key default gen_random_uuid(), tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false,
      sales_order_id uuid, customer_id uuid, issue_date date not null default '2026-12-01',
      supply_amount numeric not null default 0, tax_amount numeric not null default 0, total_amount numeric not null default 0
    );
    create table public.tax_invoice_items (
      id uuid primary key default gen_random_uuid(), tax_invoice_id uuid not null, supply_amount numeric not null default 0, tax_amount numeric not null default 0
    );
    create table public.purchase_received_invoices (
      id uuid primary key default gen_random_uuid(), tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false,
      issue_date date not null default '2026-12-01', supplier_name text not null default 'S',
      supply_amount numeric not null default 0, tax_amount numeric not null default 0, total_amount numeric not null default 0
    );
    create table public.customer_payments (
      id uuid primary key default gen_random_uuid(), tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false,
      customer_id uuid, paid_at date not null default '2026-12-01', amount numeric not null
    );
    create table public.supplier_payments (
      id uuid primary key default gen_random_uuid(), tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false,
      supplier_id uuid, paid_at date not null default '2026-12-01', amount numeric not null
    );
    alter table public.tenants add column if not exists allow_negative_stock boolean not null default false;
    alter table public.tenants add column if not exists is_sandbox boolean not null default false;
  `);
  await h.db.exec(stockGuardPrereqSql());
  await h.db.exec(latestFunctionSql("apply_inventory_transaction"));
  await h.db.exec(
    `create trigger inventory_apply after insert on public.inventory_transactions for each row execute procedure public.apply_inventory_transaction();`,
  );
  await h.db.exec(latestFunctionSql("get_ledger_opening_balance"));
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
  await h.db.exec(`
    create table public.data_check_acks (
      id uuid primary key default gen_random_uuid(),
      tenant_id uuid not null default public.current_tenant_id(),
      is_demo boolean not null default false,
      check_key text not null, row_key text, reason text,
      created_at timestamptz not null default now(), created_by uuid default auth.uid()
    );
    create unique index data_check_acks_unique_idx on public.data_check_acks (tenant_id, is_demo, check_key, coalesce(row_key, ''));
  `);
  for (const fn of [
    "data_check_row_key",
    "data_check_ackable_keys",
    "ack_data_check_rows",
    "set_data_check_item_off",
    "fix_orphan_order_transactions",
    "kst_today",
    "stock_timeline_min",
    "data_check_order_date_groups",
    "data_check_collect",
    "data_check_run_internal",
    "run_data_checks",
    "fix_order_date_mismatches",
  ]) {
    await h.db.exec(latestFunctionSql(fn));
  }
  product = await h.makeProduct({ name: "MC10", cost: 100 });
}, 60000);

const items = (qty: number, kind: "purchase" | "sale", p = product) =>
  JSON.stringify([kind === "purchase" ? { productId: p, quantity: qty, unitCost: 100 } : { productId: p, quantity: qty, unitPrice: 300 }]);

async function createPurchase(date: string, qty: number, p = product): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, items(qty, "purchase", p)],
  );
  return r.rows[0].id;
}
async function createSale(date: string, qty: number, p = product): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, items(qty, "sale", p)],
  );
  return r.rows[0].id;
}
const updatePurchase = (id: string, date: string, qty: number) =>
  h.db.query(
    `select public.update_purchase_with_items(p_id => $1, p_supplier_id => $2, p_warehouse_id => $3, p_purchase_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`,
    [id, h.ids.supplier, h.ids.warehouse, date, h.ids.staff, items(qty, "purchase")],
  );
const updateSale = (id: string, date: string, qty: number) =>
  h.db.query(
    `select public.update_sale_with_items(p_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_order_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`,
    [id, h.ids.customer, h.ids.warehouse, date, h.ids.staff, items(qty, "sale")],
  );
const deletePurchase = (id: string) => h.db.query(`select public.delete_purchase_with_items($1, $2)`, [id, h.ids.staff]);
const deleteSale = (id: string) => h.db.query(`select public.delete_sale_with_items($1, $2)`, [id, h.ids.staff]);

type Found = { c_key: string; c_severity: string; c_label: string; c_detail: string };
async function collect(): Promise<Found[]> {
  const r = await h.db.query<Found>(`select c_key, c_severity, c_label, c_detail from public.data_check_collect() order by c_key, c_label`);
  return r.rows;
}
const errorKeys = async () => [...new Set((await collect()).filter((f) => f.c_severity === "error").map((f) => f.c_key))].sort();
const keysOf = async () => [...new Set((await collect()).map((f) => f.c_key))].sort();

describe("정상 상태에서는 오류 0건 (오탐 없음)", () => {
  it("빈 회사", async () => {
    expect(await collect()).toEqual([]);
  });

  it("매입·매출·수정·삭제를 섞은 뒤에도 오류 0건", async () => {
    const p1 = await createPurchase("2026-12-01", 100);
    const p2 = await createPurchase("2026-12-03", 50);
    await updatePurchase(p1, "2026-12-02", 120); // 아직 출고에 안 쓴 입고분이라 수정 가능
    const s1 = await createSale("2026-12-05", 40);
    await updateSale(s1, "2026-12-06", 30);
    await deletePurchase(p2);
    const s2 = await createSale("2026-12-07", 10);
    await deleteSale(s2);
    expect(await errorKeys()).toEqual([]);
  });

  it("무작위 작업 60번 뒤에도 오류 0건 (고정 시드)", async () => {
    let seed = 20261201;
    const rnd = (n: number) => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return Math.floor((seed / 4294967296) * n);
    };
    const purchases: string[] = [];
    const sales: string[] = [];
    const day = () => `2026-12-${String(1 + rnd(28)).padStart(2, "0")}`;
    for (let i = 0; i < 60; i++) {
      const op = rnd(7);
      try {
        if (op === 0) purchases.push(await createPurchase(day(), 10 + rnd(90)));
        else if (op === 1) sales.push(await createSale(day(), 1 + rnd(30)));
        else if (op === 2 && purchases.length) await updatePurchase(purchases[rnd(purchases.length)], day(), 10 + rnd(90));
        else if (op === 3 && sales.length) await updateSale(sales[rnd(sales.length)], day(), 1 + rnd(30));
        else if (op === 4 && purchases.length) {
          const k = rnd(purchases.length);
          await deletePurchase(purchases[k]);
          purchases.splice(k, 1);
        } else if (op === 5 && sales.length) {
          const k = rnd(sales.length);
          await deleteSale(sales[k]);
          sales.splice(k, 1);
        }
      } catch {
        // 업무 규칙으로 거절된 작업(삭제 불가 등)은 건너뛴다 — 거절돼도 기록이 어긋나면 안 되므로 점검은 계속 한다.
      }
      expect(await errorKeys()).toEqual([]);
    }
  }, 120000);
});

describe("일부러 망가뜨리면 그 항목이 잡힌다 (미탐 없음)", () => {
  it("1 저장 재고 ≠ 기록 합계", async () => {
    await createPurchase("2026-12-01", 100);
    await h.db.exec(`update public.inventory set quantity = quantity + 5`);
    expect(await errorKeys()).toEqual(["cache_vs_ledger"]);
  });

  it("1 기록은 있는데 저장 재고 행이 없음", async () => {
    await createPurchase("2026-12-01", 100);
    await h.db.exec(`delete from public.inventory`);
    expect(await errorKeys()).toEqual(["cache_vs_ledger"]);
  });

  it("2 되돌림 기록 날짜 어긋남(MC10) → 잡힘 → 바로잡기 후 사라짐, 수량은 그대로", async () => {
    const id = await createPurchase("2026-12-07", 500);
    await updatePurchase(id, "2026-12-07", 400);
    await h.db.exec(`update public.inventory_transactions set transaction_date = '2026-12-10' where reference = 'purchase_order_reversal:${id}'`);
    expect(await errorKeys()).toEqual(["order_date"]);
    const before = (await h.db.query<{ q: string }>(`select sum(quantity)::text as q from public.inventory_transactions`)).rows[0].q;
    await h.as(h.ids.admin);
    const fixed = (await h.db.query<{ n: number }>(`select public.fix_order_date_mismatches() as n`)).rows[0].n;
    expect(fixed).toBe(1);
    expect(await errorKeys()).toEqual([]);
    const after = (await h.db.query<{ q: string }>(`select sum(quantity)::text as q from public.inventory_transactions`)).rows[0].q;
    expect(after).toBe(before);
    const hist = await h.db.query<{ trigger_kind: string; note: string }>(`select trigger_kind, note from public.data_check_runs`);
    expect(hist.rows).toEqual([{ trigger_kind: "fix", note: "입출고 기록 날짜 1건 바로잡음" }]);
  });

  it("2 삭제된 전표의 되돌림 날짜 어긋남도 잡힘", async () => {
    const id = await createPurchase("2026-12-07", 500);
    await deletePurchase(id);
    await h.db.exec(`update public.inventory_transactions set transaction_date = '2026-12-10' where reference = 'purchase_order_reversal:${id}'`);
    const found = (await collect()).filter((f) => f.c_key === "order_date");
    expect(found).toHaveLength(1);
    expect(found[0].c_label).toContain("삭제된 전표");
  });

  it("2 바로잡기는 관리자만", async () => {
    await h.as(h.ids.staff);
    await expect(h.db.query(`select public.fix_order_date_mismatches()`)).rejects.toThrow(/관리자만/);
  });

  it("3 살아 있는 전표의 기록이 전부 없음 → 오류가 아니라 '참고'(order_no_tx)로 분리", async () => {
    const s = await createPurchase("2026-12-01", 100);
    await h.db.exec(`delete from public.inventory_transactions where purchase_order_id = '${s}'`);
    const found = await collect();
    expect(found.filter((f) => f.c_severity === "error" && f.c_key === "order_net")).toEqual([]);
    expect(found.filter((f) => f.c_key === "order_no_tx")).toHaveLength(1);
  });

  it("3 예전 방식(reference 표시 없이 전표 id 로만 연결)으로 쌓인 기록도 같은 전표의 기록으로 센다 → 오탐 없음", async () => {
    const s = await createPurchase("2026-12-01", 100);
    await h.db.exec(`update public.inventory_transactions set reference = null where purchase_order_id = '${s}'`);
    expect((await collect()).filter((f) => f.c_key === "order_net" || f.c_key === "order_no_tx")).toEqual([]);
    await h.db.exec(`update public.inventory_transactions set quantity = 60 where purchase_order_id = '${s}'`);
    expect((await collect()).filter((f) => f.c_key === "order_net")).toHaveLength(1); // 연결은 인정하되 수량이 다르면 여전히 오류
  });

  it("4 남은 수량 0 · 쓴 기록 0 (직납·이관 입고분)은 오류가 아니라 '참고'(fifo_layer_empty)", async () => {
    await createPurchase("2026-12-01", 100);
    await h.db.exec(`update public.purchase_order_items set remaining_quantity = 0`);
    const found = await collect();
    expect(found.filter((f) => f.c_severity === "error")).toEqual([]);
    expect(found.map((f) => f.c_key)).toContain("fifo_layer_empty");
  });

  it("3 삭제된 전표에 기록이 남음", async () => {
    const id = await createPurchase("2026-12-01", 100);
    await deletePurchase(id);
    await h.db.exec(`delete from public.inventory_transactions where reference = 'purchase_order_reversal:${id}'`);
    const f = (await collect()).filter((x) => x.c_key === "order_net");
    expect(f).toHaveLength(1);
    expect(f[0].c_detail).toContain("삭제된 전표");
  });

  it("3 삭제된 전표 기록: 그 뒤에 재고실사(확정 수량)가 있으면 점검에서 자동으로 빠진다 — 실사가 더 앞이면 그대로 남는다(324)", async () => {
    const id = await createPurchase("2026-12-01", 100);
    await deletePurchase(id);
    await h.db.exec(`delete from public.inventory_transactions where reference = 'purchase_order_reversal:${id}'`);
    const count = (date: string) => h.db.exec(`
      insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date, counted_absolute_quantity, created_at)
      values ('${product}', '${h.ids.warehouse}', 'adjustment', 5, 'stock_count:${date}T00:00:00Z', '${date}', 105, now() + interval '1 minute')`);
    await count("2026-11-01"); // 기록(12-01)보다 앞선 실사 — 그 기록을 흡수하지 못한다
    expect((await collect()).filter((x) => x.c_key === "order_net")).toHaveLength(1);
    await count("2026-12-09"); // 기록 뒤의 실사 — 이미 실사로 맞춰진 것
    expect((await collect()).filter((x) => x.c_key === "order_net")).toEqual([]);
  });

  it("3 전표 수량과 기록 합계가 다름", async () => {
    await createPurchase("2026-12-01", 100);
    const id = await createSale("2026-12-05", 10);
    await h.db.exec(`update public.inventory_transactions set quantity = 7 where sales_order_id = '${id}'`);
    expect((await collect()).filter((f) => f.c_key === "order_net")[0].c_detail).toContain("다릅니다");
  });

  it("4 입고분 남은 수량 어긋남", async () => {
    await createPurchase("2026-12-01", 100);
    await h.db.exec(`update public.purchase_order_items set remaining_quantity = remaining_quantity - 1`);
    expect(await errorKeys()).toContain("fifo_layer");
  });

  it("5 출고 줄이 쓴 입고분이 출고 수량보다 많음", async () => {
    await createPurchase("2026-12-01", 100);
    const s = await createSale("2026-12-05", 10);
    await h.db.exec(`
      insert into public.fifo_consumptions (purchase_order_item_id, consumed_quantity, consumed_unit_cost, consumed_by_type, sales_order_item_id)
      select (select id from public.purchase_order_items limit 1), 5, 100, 'sale', id from public.sales_order_items where sales_order_id = '${s}'
    `);
    expect(await keysOf()).toContain("fifo_overuse");
  });

  it("6 창고 이동 한쪽만 기록됨", async () => {
    await h.db.exec(`
      insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date)
      values ('${product}', '${h.ids.warehouse}', 'in', 5, 'stock_transfer:${crypto.randomUUID()}', '2026-12-01')
    `);
    expect(await keysOf()).toContain("transfer_net");
  });

  it("9 다른 회사 품목이 섞임", async () => {
    const other = crypto.randomUUID();
    const foreign = crypto.randomUUID();
    await h.db.exec(`
      insert into public.tenants (id) values ('${other}');
      insert into public.products (id, name, tenant_id) values ('${foreign}', 'F', '${other}');
      insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date)
      values ('${foreign}', '${h.ids.warehouse}', 'in', 3, 'adjustment', '2026-12-01');
    `);
    expect(await errorKeys()).toContain("tenant_mix");
  });

  it("7·8 참고: 마이너스 재고와 날짜 안 된 예정분은 '참고'로만 나온다(오류 아님)", async () => {
    await h.db.exec(`update public.tenants set allow_negative_stock = true`); // 마이너스 허용 회사만 입고 없이 출고 가능
    await createSale("2026-12-05", 10); // 입고 없이 출고 → 마이너스
    await createPurchase("2099-01-01", 5); // 아주 먼 미래 → 예정분
    const found = await collect();
    expect(found.filter((f) => f.c_severity === "error")).toEqual([]);
    expect([...new Set(found.map((f) => f.c_key))].sort()).toEqual(["negative_stock", "pending_future"]);
  });
});

describe("2단계: 금액·세금계산서·수금/지급·회사 섞임", () => {
  const exec = (q: string) => h.db.exec(q);

  it("세금계산서 공급가액 + 세액 ≠ 합계 (발행·받은 모두)", async () => {
    await exec(`insert into public.tax_invoices (customer_id, supply_amount, tax_amount, total_amount) values ('${h.ids.customer}', 1000, 100, 1200)`);
    await exec(`insert into public.purchase_received_invoices (supply_amount, tax_amount, total_amount) values (500, 50, 560)`);
    expect((await collect()).filter((f) => f.c_key === "invoice_total")).toHaveLength(2);
    expect(await errorKeys()).toEqual(["invoice_total"]);
  });

  it("세금계산서 금액 ≠ 품목 줄 합계", async () => {
    const id = (await h.db.query<{ id: string }>(`insert into public.tax_invoices (customer_id, supply_amount, tax_amount, total_amount) values ('${h.ids.customer}', 1000, 100, 1100) returning id`)).rows[0].id;
    await exec(`insert into public.tax_invoice_items (tax_invoice_id, supply_amount, tax_amount) values ('${id}', 600, 60), ('${id}', 300, 30)`);
    expect(await errorKeys()).toEqual(["invoice_items"]);
    await exec(`insert into public.tax_invoice_items (tax_invoice_id, supply_amount, tax_amount) values ('${id}', 100, 10)`);
    expect(await errorKeys()).toEqual([]); // 줄 합계가 맞으면 사라짐
  });

  it("줄이 없는 정상 계산서는 오류 아님", async () => {
    await exec(`insert into public.tax_invoices (customer_id, supply_amount, tax_amount, total_amount) values ('${h.ids.customer}', 1000, 100, 1100)`);
    expect(await errorKeys()).toEqual([]);
  });

  it("(참고) 발행 계산서 공급가액 ≠ 매출 전표 금액 — 오류가 아니라 참고", async () => {
    await createPurchase("2026-12-01", 100);
    const so = await createSale("2026-12-05", 10); // 단가 300 × 10 = 3000
    await exec(`insert into public.tax_invoices (sales_order_id, customer_id, supply_amount, tax_amount, total_amount) values ('${so}', '${h.ids.customer}', 2000, 200, 2200)`);
    const found = await collect();
    expect(found.filter((f) => f.c_severity === "error")).toEqual([]);
    expect(found.map((f) => f.c_key)).toContain("invoice_vs_order");
    await exec(`update public.tax_invoices set supply_amount = 3000, tax_amount = 300, total_amount = 3300`);
    expect((await collect()).map((f) => f.c_key)).not.toContain("invoice_vs_order");
  });

  it("(참고) 0원 이하 수금·지급", async () => {
    await exec(`insert into public.customer_payments (customer_id, amount) values ('${h.ids.customer}', 0)`);
    await exec(`insert into public.supplier_payments (supplier_id, amount) values ('${h.ids.supplier}', -5)`);
    expect((await collect()).filter((f) => f.c_key === "payment_sign")).toHaveLength(2);
    expect(await errorKeys()).toEqual([]);
  });

  it("다른 회사 거래처가 내 수금·세금계산서에 연결됨", async () => {
    const other = crypto.randomUUID();
    const foreignCustomer = crypto.randomUUID();
    await exec(`insert into public.tenants (id) values ('${other}'); insert into public.customers (id, tenant_id) values ('${foreignCustomer}', '${other}');`);
    await exec(`insert into public.customer_payments (customer_id, amount) values ('${foreignCustomer}', 100)`);
    await exec(`insert into public.tax_invoices (customer_id, supply_amount, tax_amount, total_amount) values ('${foreignCustomer}', 100, 10, 110)`);
    const f = (await collect()).filter((x) => x.c_key === "tenant_mix");
    expect(f.map((x) => x.c_label).sort()).toEqual(["발행 세금계산서", "수금 기록"]);
  });
});

describe("15: 수기 조정 날짜", () => {
  it("전표에 안 딸린 조정 기록이 미래 날짜면 오류, 오늘 날짜면 정상", async () => {
    await h.db.exec(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ('${product}', '${h.ids.warehouse}', 'adjustment', 5, null, '2026-12-01')`);
    expect(await errorKeys()).toEqual([]);
    await h.db.exec(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ('${product}', '${h.ids.warehouse}', 'adjustment', -3, 'sales_order_paper_calc:x', '2099-01-01')`);
    expect(await errorKeys()).toEqual(["future_adjustment"]);
  });
  it("미래 날짜 매입 전표의 기록은 이 항목에 걸리지 않는다", async () => {
    await createPurchase("2099-01-01", 10);
    expect((await collect()).map((f) => f.c_key)).not.toContain("future_adjustment");
  });
});

describe("미래 재고 모순(마이그레이션 302, 재고 시간축)", () => {
  // 날짜는 실제 오늘(KST) 기준 상대값 — 점검이 '오늘 이후'만 보기 때문이다.
  const day = async (n: number) => (await h.db.query<{ d: string }>(`select (public.kst_today() + $1::int)::text as d`, [n])).rows[0].d;
  it("오늘 이후 어느 날도 재고가 음수가 아니면 걸리지 않는다", async () => {
    await createPurchase(await day(-5), 100);
    await createSale(await day(0), 60);
    expect(await keysOf()).not.toContain("stock_timeline_negative");
  });
  it("입고 예정일 전에 판매가 저장돼 있으면 '참고'로 잡힌다(오류가 아님) — 날짜와 최저 재고가 함께", async () => {
    await createPurchase(await day(30), 100);
    await createSale(await day(0), 60);
    const found = (await collect()).filter((f) => f.c_key === "stock_timeline_negative");
    expect(found).toHaveLength(1);
    expect(found[0].c_severity).toBe("info");
    expect(found[0].c_label).toContain(await day(0));
    expect(await errorKeys()).toEqual([]);
  });
  it("입고 전 판매를 허용한 회사(allow_negative_stock)는 알리지 않는다", async () => {
    await h.db.exec(`update public.tenants set allow_negative_stock = true`);
    await createPurchase(await day(30), 100);
    await createSale(await day(0), 60);
    expect(await keysOf()).not.toContain("stock_timeline_negative");
  });
  it("과거 날짜의 모순은 오늘 이후 재고가 괜찮으면 잡지 않는다(늦게 입력한 전표)", async () => {
    await createPurchase(await day(-1), 100); // 어제 입고로 오늘은 재고가 있다
    await createSale(await day(-3), 60); // 3일 전 날짜로 늦게 입력한 판매 — 그날 시점엔 재고가 없었지만 오늘은 40개
    expect(await keysOf()).not.toContain("stock_timeline_negative");
  });
});

describe("직납 묶음(마이그레이션 297)", () => {
  async function combo() {
    const r = await h.db.query<{ purchase_order_id: string; sale_order_id: string }>(
      `select * from public.create_purchase_and_sale_with_items(p_supplier_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_purchase_date => '2026-11-12', p_sale_date => '2026-11-12', p_purchase_memo => null, p_sale_memo => null, p_created_by => $4, p_purchase_items => $5::jsonb, p_sale_items => $6::jsonb)`,
      [h.ids.supplier, h.ids.customer, h.ids.warehouse, h.ids.staff, items(100, "purchase"), items(100, "sale")],
    );
    return r.rows[0];
  }
  it("짝이 온전한 직납은 점검에 걸리지 않는다", async () => {
    await combo();
    expect(await keysOf()).not.toContain("direct_group_orphan");
  });
  it("한쪽 전표만 지우면 '짝 전표가 한쪽만 남음'이 참고로 잡힌다(오류는 아님)", async () => {
    const { sale_order_id } = await combo();
    await deleteSale(sale_order_id);
    const found = (await collect()).filter((f) => f.c_key === "direct_group_orphan");
    expect(found).toHaveLength(1);
    expect(found[0].c_severity).toBe("info");
    expect(found[0].c_label).toMatch(/^매입 #/);
    expect(await errorKeys()).toEqual([]);
  });
  it("묶음 삭제로 둘 다 지우면 남는 게 없다", async () => {
    const { sale_order_id } = await combo();
    const g = (await h.db.query<{ g: string }>(`select direct_group_id as g from public.sales_orders where id = $1`, [sale_order_id])).rows[0].g;
    await h.db.query(`select public.delete_direct_group($1, $2)`, [g, h.ids.staff]);
    expect(await keysOf()).not.toContain("direct_group_orphan");
  });
});

describe("실행·이력·격리", () => {
  it("[지금 검사]는 이력 한 줄을 남기고, 항목별 요약에 검사 대상 수가 들어간다", async () => {
    await createPurchase("2026-12-01", 100);
    const id = (await h.db.query<{ id: string }>(`select public.run_data_checks() as id`)).rows[0].id;
    const run = (await h.db.query<{ trigger_kind: string; check_count: number; problem_count: number; summary: Array<{ key: string; target: number; count: number }> }>(
      `select trigger_kind, check_count, problem_count, summary from public.data_check_runs where id = $1`, [id],
    )).rows[0];
    expect(run.trigger_kind).toBe("manual");
    expect(run.check_count).toBe(20);
    expect(run.problem_count).toBe(0);
    expect(run.summary.find((s) => s.key === "order_net")?.target).toBe(1);
    expect(run.summary.find((s) => s.key === "cache_vs_ledger")?.target).toBe(1);
  });

  it("점검은 읽기만 한다 — 기록·재고 행이 그대로", async () => {
    const id = await createPurchase("2026-12-07", 500);
    await updatePurchase(id, "2026-12-07", 400);
    await h.db.exec(`update public.inventory_transactions set transaction_date = '2026-12-10' where reference = 'purchase_order_reversal:${id}'`);
    const snap = async () =>
      (await h.db.query<{ s: string }>(
        `select (select md5(string_agg(t::text, '|' order by t.id)) from public.inventory_transactions t) || (select md5(string_agg(i::text, '|' order by i.id)) from public.inventory i) as s`,
      )).rows[0].s;
    const before = await snap();
    await h.db.query(`select public.run_data_checks()`);
    expect(await snap()).toBe(before);
  });

  it("자동 검사(회사 지정)는 그 회사 이름으로 이력을 남기고, 관리자가 없는 회사는 건너뛴다", async () => {
    await h.db.exec(latestFunctionSql("run_data_checks_for_tenant"));
    await createPurchase("2026-12-01", 100);
    await h.db.exec(`select set_config('request.jwt.claim.sub', '', false)`); // 세션 없는 크론처럼
    const ok = (await h.db.query<{ id: string | null }>(`select public.run_data_checks_for_tenant($1) as id`, [h.ids.tenant])).rows[0].id;
    expect(ok).not.toBeNull();
    const run = (await h.db.query<{ trigger_kind: string; tenant_id: string; run_by: string | null }>(`select trigger_kind, tenant_id, run_by from public.data_check_runs where id = $1`, [ok])).rows[0];
    expect(run).toEqual({ trigger_kind: "auto", tenant_id: h.ids.tenant, run_by: null });
    const lonely = crypto.randomUUID();
    await h.db.exec(`insert into public.tenants (id) values ('${lonely}')`);
    expect((await h.db.query<{ id: string | null }>(`select public.run_data_checks_for_tenant($1) as id`, [lonely])).rows[0].id).toBeNull();
  });

  it("다른 회사의 문제는 내 점검에 안 나온다", async () => {
    const tenantB = crypto.randomUUID();
    const outsider = crypto.randomUUID();
    await h.db.exec(`
      insert into public.tenants (id) values ('${tenantB}');
      insert into public.profiles (id, role) values ('${outsider}', 'admin');
      insert into public.tenant_members (user_id, tenant_id) values ('${outsider}', '${tenantB}');
    `);
    await createPurchase("2026-12-01", 100);
    await h.db.exec(`update public.inventory set quantity = quantity + 5`); // 우리 회사 문제
    await h.as(outsider);
    expect(await collect()).toEqual([]);
    await h.as(h.ids.staff);
    expect(await errorKeys()).toEqual(["cache_vs_ledger"]);
  });
});

describe("20) 팔린 적이 있는데 원가가 0원인 품목(참고)", () => {
  it("팔린 품목의 원가가 0원이면 참고로 알리고(오류 아님), 원가가 있거나 팔린 적이 없으면 알리지 않는다", async () => {
    const zero = await h.makeProduct({ name: "원가없음", cost: 0 });
    const priced = await h.makeProduct({ name: "원가있음", cost: 500 });
    const unsold = await h.makeProduct({ name: "안팔림", cost: 0 });
    for (const p of [zero, priced, unsold]) await createPurchase("2026-11-01", 100, p);
    await createSale("2026-11-02", 5, zero);
    await createSale("2026-11-02", 5, priced);
    const found = (await collect()).filter((f) => f.c_key === "cost_zero");
    expect(found.map((f) => f.c_label)).toEqual(["원가없음"]);
    expect(found[0].c_severity).toBe("info");
    expect(await errorKeys()).toEqual([]);
  });
  it("원가가 0원인 품목이 전혀 없으면 항목이 비어 있다", async () => {
    const priced = await h.makeProduct({ name: "원가있음", cost: 500 });
    await createPurchase("2026-11-01", 100, priced);
    await createSale("2026-11-02", 5, priced);
    expect((await collect()).filter((f) => f.c_key === "cost_zero")).toEqual([]);
  });
});

// ───────── 마이그레이션 308: 삭제된 전표 잔여 기록 정리 + 참고 항목 확인함 ─────────
const stockOf = async (): Promise<number> => Number((await h.db.query<{ q: string | null }>(`select coalesce(sum(quantity), 0)::text as q from public.inventory`)).rows[0].q);
const ledgerOf = async (): Promise<number> =>
  Number((await h.db.query<{ q: string | null }>(`select coalesce(sum(case when type = 'out' then -abs(quantity) else quantity end), 0)::text as q from public.inventory_transactions`)).rows[0].q);
/** 입출고 기록 줄을 지우고, 저장 재고(캐시)도 그만큼 되돌려 "그때는 저장 재고가 기록과 맞았던" 옛 상태를 만든다. */
async function dropTxRows(reference: string): Promise<void> {
  await h.db.exec(`
    update public.inventory i set quantity = i.quantity - d.delta
    from (select product_id, warehouse_id, sum(case when type = 'out' then -abs(quantity) else quantity end) as delta
          from public.inventory_transactions where reference = '${reference}' group by 1, 2) d
    where i.product_id = d.product_id and i.warehouse_id is not distinct from d.warehouse_id;
    delete from public.inventory_transactions where reference = '${reference}';
  `);
}
/** 삭제된 전표의 되돌림 기록만 지워 "전표는 없는데 기록이 남은" 옛 상태를 만든다. */
async function makeOrphanPurchase(date: string, qty: number): Promise<string> {
  const id = await createPurchase(date, qty);
  await deletePurchase(id);
  await dropTxRows(`purchase_order_reversal:${id}`);
  return id;
}
const fixOrphans = async () => (await h.db.query<{ r: { fixed: number; skipped: number } }>(`select public.fix_orphan_order_transactions() as r`)).rows[0].r;

describe("삭제된 전표에 남은 입출고 기록 정리", () => {
  it("관리자가 정리하면 합이 0이 되고, 저장 재고 = 기록 합계가 유지된다(되돌림 기록만 추가)", async () => {
    await makeOrphanPurchase("2026-12-01", 100);
    expect((await collect()).filter((f) => f.c_key === "order_net")).toHaveLength(1);
    expect(await stockOf()).toBe(100);
    await h.as(h.ids.admin);
    expect(await fixOrphans()).toEqual({ fixed: 1, skipped: 0 });
    expect((await collect()).filter((f) => f.c_key === "order_net")).toEqual([]);
    expect(await errorKeys()).toEqual([]);
    expect(await stockOf()).toBe(0);
    expect(await ledgerOf()).toBe(0);
    const hist = await h.db.query<{ note: string }>(`select note from public.data_check_runs where trigger_kind = 'fix'`);
    expect(hist.rows[0].note).toBe("삭제된 전표 잔여 기록 1건 정리");
  });
  it("두 번 눌러도 한 번만 반영된다(멱등)", async () => {
    await makeOrphanPurchase("2026-12-01", 100);
    await h.as(h.ids.admin);
    await fixOrphans();
    expect(await fixOrphans()).toEqual({ fixed: 0, skipped: 0 });
    expect(await stockOf()).toBe(0);
  });
  it("살아 있는 전표나 이미 정상 삭제된 전표는 건드리지 않는다", async () => {
    await createPurchase("2026-12-01", 100);
    const gone = await createPurchase("2026-12-02", 50);
    await deletePurchase(gone); // 정상 삭제: 되돌림 기록이 있어 합 0
    const before = await stockOf();
    await h.as(h.ids.admin);
    expect(await fixOrphans()).toEqual({ fixed: 0, skipped: 0 });
    expect(await stockOf()).toBe(before);
  });
  it("관리자만 실행할 수 있다", async () => {
    await makeOrphanPurchase("2026-12-01", 100);
    await expect(fixOrphans()).rejects.toThrow(/관리자만/);
  });
  it("매출 쪽 잔여 기록(출고 합이 남음)도 정리된다", async () => {
    await createPurchase("2026-12-01", 100);
    const sale = await createSale("2026-12-02", 30);
    await deleteSale(sale);
    await dropTxRows(`sales_order_reversal:${sale}`);
    expect(await stockOf()).toBe(70);
    await h.as(h.ids.admin);
    expect(await fixOrphans()).toEqual({ fixed: 1, skipped: 0 });
    expect(await stockOf()).toBe(100);
    expect(await errorKeys()).toEqual([]);
  });
  it("그 뒤 재고가 이미 쓰여 되돌리면 모자라는 건은 건너뛰고 알린다(재고 그대로)", async () => {
    await h.enableStockTimeline("block");
    await makeOrphanPurchase("2026-12-01", 100);
    await createPurchase("2026-12-02", 20);
    await createSale("2026-12-03", 110); // 고아 재고 100 + 20 중 110 을 판매
    const before = await stockOf();
    await h.as(h.ids.admin);
    expect(await fixOrphans()).toEqual({ fixed: 0, skipped: 1 });
    expect(await stockOf()).toBe(before);
  });
  it("무작위 60번(생성·수정·삭제·고아 만들기·정리) 뒤에도 항상 저장 재고 = 기록 합계, 전표 짝 오류 0건", async () => {
    let seed = 308308;
    const rnd = (n: number) => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return Math.floor((seed / 4294967296) * n);
    };
    const purchases: string[] = [];
    const sales: string[] = [];
    const day = () => `2026-12-${String(1 + rnd(28)).padStart(2, "0")}`;
    for (let i = 0; i < 60; i++) {
      const op = rnd(8);
      try {
        if (op === 0) purchases.push(await createPurchase(day(), 10 + rnd(90)));
        else if (op === 1) sales.push(await createSale(day(), 1 + rnd(30)));
        else if (op === 2 && purchases.length) {
          const k = rnd(purchases.length);
          await deletePurchase(purchases[k]);
          if (rnd(2) === 0) await dropTxRows(`purchase_order_reversal:${purchases[k]}`);
          purchases.splice(k, 1);
        } else if (op === 3 && sales.length) {
          const k = rnd(sales.length);
          await deleteSale(sales[k]);
          if (rnd(2) === 0) await dropTxRows(`sales_order_reversal:${sales[k]}`);
          sales.splice(k, 1);
        } else if (op === 4 && purchases.length) await updatePurchase(purchases[rnd(purchases.length)], day(), 10 + rnd(90));
        else if (op === 5) {
          await h.as(h.ids.admin);
          await fixOrphans();
          await h.as(h.ids.staff);
          expect((await collect()).filter((f) => f.c_key === "order_net" && f.c_detail.includes("삭제된 전표"))).toEqual([]);
        }
      } catch {
        await h.as(h.ids.staff);
      }
      expect(await stockOf()).toBe(await ledgerOf());
    }
  }, 120000);
});

describe("참고 항목 확인함·끄기", () => {
  async function costZeroSetup() {
    const zero1 = await h.makeProduct({ name: "운송료", cost: 0 });
    const zero2 = await h.makeProduct({ name: "설치", cost: 0 });
    for (const p of [zero1, zero2]) {
      await createPurchase("2026-11-01", 100, p);
      await createSale("2026-11-02", 5, p);
    }
    return { zero1, zero2 };
  }
  const costZeroCount = async () => {
    const id = (await h.db.query<{ id: string }>(`select public.run_data_checks() as id`)).rows[0].id;
    const run = (await h.db.query<{ summary: Array<{ key: string; count: number; acked: number; off: boolean }> }>(`select summary from public.data_check_runs where id = $1`, [id])).rows[0];
    return run.summary.find((x) => x.key === "cost_zero")!;
  };
  const rowsOf = async (): Promise<Array<{ product_id: string; warehouse_id: string | null; ref_id: string | null }>> =>
    (await h.db.query<{ c_product_id: string; c_warehouse_id: string | null; c_ref_id: string | null }>(`select c_product_id, c_warehouse_id, c_ref_id from public.data_check_collect() where c_key = 'cost_zero'`)).rows.map((r) => ({
      product_id: r.c_product_id, warehouse_id: r.c_warehouse_id, ref_id: r.c_ref_id,
    }));
  const ack = (rows: unknown, reason: string | null = null) => h.db.query<{ n: number }>(`select public.ack_data_check_rows('cost_zero', $1::jsonb, $2) as n`, [JSON.stringify(rows), reason]);

  it("확인함으로 표시한 줄만 건수에서 빠지고(숨긴 개수는 acked 로 보임), 새로 생긴 줄은 다시 나온다", async () => {
    const { zero1 } = await costZeroSetup();
    expect((await costZeroCount()).count).toBe(2);
    await h.as(h.ids.admin);
    const first = (await rowsOf()).filter((r) => r.product_id === zero1);
    expect((await ack(first, "용역")).rows[0].n).toBe(1);
    const after = await costZeroCount();
    expect(after).toMatchObject({ count: 1, acked: 1, off: false });
    // 새 품목이 같은 상태가 되면 숫자에 다시 잡힌다
    const zero3 = await h.makeProduct({ name: "샘플", cost: 0 });
    await createPurchase("2026-11-03", 10, zero3);
    await createSale("2026-11-04", 1, zero3);
    expect((await costZeroCount()).count).toBe(2);
  });
  it("같은 줄을 두 번 확인해도 한 번만 기록되고, 지금 점검에 없는 줄은 무시한다", async () => {
    const { zero1 } = await costZeroSetup();
    await h.as(h.ids.admin);
    const row = (await rowsOf()).filter((r) => r.product_id === zero1);
    await ack(row);
    expect((await ack(row)).rows[0].n).toBe(0);
    expect((await ack([{ product_id: crypto.randomUUID(), warehouse_id: null, ref_id: null }])).rows[0].n).toBe(0);
    expect((await h.db.query<{ n: string }>(`select count(*)::text as n from public.data_check_acks`)).rows[0].n).toBe("1");
  });
  it("오류 항목은 확인함·끄기가 거절된다(삭제된 전표 잔여 기록 order_net 만 사유와 함께 예외)", async () => {
    await h.as(h.ids.admin);
    await expect(h.db.query(`select public.ack_data_check_rows('cache_vs_ledger', '[{"ref_id":null}]'::jsonb, '시도')`)).rejects.toThrow(/오류 항목/);
    await expect(h.db.query(`select public.set_data_check_item_off('cache_vs_ledger', true)`)).rejects.toThrow(/오류 항목/);
    await expect(h.db.query(`select public.set_data_check_item_off('order_net', true)`)).rejects.toThrow(/오류 항목/); // 통째로 끄기는 안 된다
  });
  it("관리자가 아니면 거절되고, 빈 선택·500줄 초과도 거절된다", async () => {
    await costZeroSetup();
    await expect(ack(await rowsOf())).rejects.toThrow(/관리자만/);
    await h.as(h.ids.admin);
    await expect(ack([])).rejects.toThrow(/선택/);
    await expect(ack(Array.from({ length: 501 }, () => ({ product_id: crypto.randomUUID() })))).rejects.toThrow(/500줄/);
  });
  it("[이 항목 끄기]는 항목 전체를 0건으로 하고, 다시 켜면 확인함까지 모두 풀린다", async () => {
    await costZeroSetup();
    await h.as(h.ids.admin);
    await h.db.query(`select public.set_data_check_item_off('cost_zero', true, '원가 안 씀')`);
    expect(await costZeroCount()).toMatchObject({ count: 0, acked: 2, off: true });
    await h.db.query(`select public.set_data_check_item_off('cost_zero', false)`);
    expect(await costZeroCount()).toMatchObject({ count: 2, acked: 0, off: false });
  });
  it("확인함은 오류 건수·합계(problem/info)에 영향 없이 참고만 줄인다", async () => {
    await costZeroSetup();
    await h.db.exec(`update public.inventory set quantity = quantity + 1`); // 오류 1건 이상
    await h.as(h.ids.admin);
    await h.db.query(`select public.set_data_check_item_off('cost_zero', true)`);
    const id = (await h.db.query<{ id: string }>(`select public.run_data_checks() as id`)).rows[0].id;
    const run = (await h.db.query<{ problem_count: number; info_count: number }>(`select problem_count, info_count from public.data_check_runs where id = $1`, [id])).rows[0];
    expect(run.problem_count).toBeGreaterThan(0);
    expect(run.info_count).toBe(0);
  });
});


describe("삭제된 전표 잔여 기록 [확인함] — 재고는 그대로, 그 뒤 달라지면 다시 문제", () => {
  const orderNetRows = async () =>
    (await h.db.query<{ c_product_id: string; c_warehouse_id: string | null; c_ref_id: string | null; c_actual: string }>(
      `select c_product_id, c_warehouse_id, c_ref_id, c_actual::text from public.data_check_collect() where c_key = 'order_net' and c_detail like '삭제된 전표%'`,
    )).rows.map((r) => ({ product_id: r.c_product_id, warehouse_id: r.c_warehouse_id, ref_id: r.c_ref_id }));
  const ackNet = (rows: unknown, reason: string | null) => h.db.query<{ n: number }>(`select public.ack_data_check_rows('order_net', $1::jsonb, $2) as n`, [JSON.stringify(rows), reason]);
  const orderNetCount = async () => {
    const id = (await h.db.query<{ id: string }>(`select public.run_data_checks() as id`)).rows[0].id;
    const run = (await h.db.query<{ summary: Array<{ key: string; count: number; acked: number }> }>(`select summary from public.data_check_runs where id = $1`, [id])).rows[0];
    return run.summary.find((x) => x.key === "order_net")!;
  };

  it("확인함 → 점검 목록에서만 빠지고 재고·기록은 그대로(되돌림 기록을 더하지 않는다)", async () => {
    await makeOrphanPurchase("2026-12-01", 100);
    const before = { stock: await stockOf(), ledger: await ledgerOf(), rows: (await h.db.query<{ n: string }>(`select count(*)::text as n from public.inventory_transactions`)).rows[0].n };
    await h.as(h.ids.admin);
    expect((await ackNet(await orderNetRows(), "재고실사로 현재 재고가 맞음")).rows[0].n).toBe(1);
    expect(await orderNetCount()).toMatchObject({ count: 0, acked: 1 });
    expect(await stockOf()).toBe(before.stock);
    expect(await ledgerOf()).toBe(before.ledger);
    expect((await h.db.query<{ n: string }>(`select count(*)::text as n from public.inventory_transactions`)).rows[0].n).toBe(before.rows);
  });
  it("사유가 없으면 거절된다", async () => {
    await makeOrphanPurchase("2026-12-01", 100);
    await h.as(h.ids.admin);
    await expect(ackNet(await orderNetRows(), null)).rejects.toThrow(/사유/);
    await expect(ackNet(await orderNetRows(), " ")).rejects.toThrow(/사유/);
  });
  it("확인한 그 뒤 남은 수량이 달라지면 다시 문제로 뜬다", async () => {
    const id = await makeOrphanPurchase("2026-12-01", 100);
    await h.as(h.ids.admin);
    await ackNet(await orderNetRows(), "확인");
    expect((await orderNetCount()).count).toBe(0);
    // 같은 삭제된 전표의 기록 합이 달라지는 새 어긋남
    await h.db.exec(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date)
      select product_id, warehouse_id, 'adjustment', 7, 'purchase_order_reversal:${id}', transaction_date from public.inventory_transactions where reference = 'purchase_order:${id}' limit 1`);
    expect((await orderNetCount()).count).toBe(1);
  });
  it("새로 생긴 삭제 전표 잔여 기록은 계속 문제로 뜬다(확인한 건만 빠진다)", async () => {
    await makeOrphanPurchase("2026-12-01", 100);
    await h.as(h.ids.admin);
    await ackNet(await orderNetRows(), "확인");
    await makeOrphanPurchase("2026-12-02", 50);
    expect((await orderNetCount()).count).toBe(1);
  });
  it("살아 있는 전표의 수량 불일치는 확인함으로 숨길 수 없다", async () => {
    await createPurchase("2026-12-01", 100);
    const sale = await createSale("2026-12-05", 10);
    await h.db.exec(`update public.inventory_transactions set quantity = 7 where sales_order_id = '${sale}'`);
    await h.as(h.ids.admin);
    const live = (await h.db.query<{ c_product_id: string; c_ref_id: string }>(`select c_product_id, c_ref_id from public.data_check_collect() where c_key = 'order_net'`)).rows.map((r) => ({ product_id: r.c_product_id, warehouse_id: null, ref_id: r.c_ref_id }));
    expect((await ackNet(live, "시도")).rows[0].n).toBe(0);
    expect((await orderNetCount()).count).toBe(1);
  });
  it("확인함 모두 취소하면 다시 문제로 뜬다", async () => {
    await makeOrphanPurchase("2026-12-01", 100);
    await h.as(h.ids.admin);
    await ackNet(await orderNetRows(), "확인");
    expect((await orderNetCount()).count).toBe(0);
    await h.db.query(`select public.set_data_check_item_off('order_net', false)`);
    expect((await orderNetCount()).count).toBe(1);
  });
  it("재고가 실제로 틀어지면(저장 재고 ≠ 기록 합계) 확인함과 상관없이 따로 잡힌다", async () => {
    await makeOrphanPurchase("2026-12-01", 100);
    await h.as(h.ids.admin);
    await ackNet(await orderNetRows(), "확인");
    await h.db.exec(`update public.inventory set quantity = quantity + 5`);
    const id = (await h.db.query<{ id: string }>(`select public.run_data_checks() as id`)).rows[0].id;
    const run = (await h.db.query<{ summary: Array<{ key: string; severity: string; count: number }> }>(`select summary from public.data_check_runs where id = $1`, [id])).rows[0];
    expect(run.summary.filter((x) => x.severity === "error" && x.count > 0).map((x) => x.key)).toEqual(["cache_vs_ledger"]);
  });
});

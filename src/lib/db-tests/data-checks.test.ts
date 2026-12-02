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
    alter table public.inventory_transactions add column is_demo boolean not null default false;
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
  for (const fn of [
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

import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 되돌림(삭제·수정) 기록의 거래일이 "원래 전표 날짜"인지 — 수량 합계는 맞아도 날짜가 어긋나면 수불부·기준일 재고·예정 재고가 틀린다(MC10 사례).
// 핵심 불변식: "어느 날짜까지 누적해도, 그 누적 재고 = 그 날짜까지의 (지금 남아 있는 전표들)의 입고 − 출고".
// 삭제·수정을 아무리 섞어도 이 값이 항상 같아야 한다.

let h: Harness;
let product: string;

beforeEach(async () => {
  h = await createHarness();
  product = await h.makeProduct({ name: "MC10", cost: 100 });
}, 60000);

const items = (qty: number, kind: "purchase" | "sale") =>
  JSON.stringify([kind === "purchase" ? { productId: product, quantity: qty, unitCost: 100 } : { productId: product, quantity: qty, unitPrice: 300 }]);

async function createPurchase(date: string, qty: number): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, items(qty, "purchase")],
  );
  return r.rows[0].id;
}
async function createSale(date: string, qty: number): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, items(qty, "sale")],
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

/** 날짜별 누적 재고(기록 기준) */
async function ledgerCumulative(): Promise<Map<string, number>> {
  const r = await h.db.query<{ d: string; q: string }>(
    `select to_char(transaction_date, 'YYYY-MM-DD') as d, sum(case when type = 'out' then -abs(quantity) else quantity end)::text as q
     from public.inventory_transactions group by 1 order by 1`,
  );
  const out = new Map<string, number>();
  let run = 0;
  for (const row of r.rows) {
    run += Number(row.q);
    out.set(row.d, run);
  }
  return out;
}

/** 지금 남아 있는 전표만으로 계산한 날짜별 누적 재고 */
async function expectedCumulative(): Promise<Map<string, number>> {
  const r = await h.db.query<{ d: string; q: string }>(
    `select d, sum(q)::text as q from (
       select to_char(po.purchase_date, 'YYYY-MM-DD') as d, poi.quantity as q
         from public.purchase_orders po join public.purchase_order_items poi on poi.purchase_order_id = po.id where poi.product_id is not null
       union all
       select to_char(so.order_date, 'YYYY-MM-DD'), -soi.quantity
         from public.sales_orders so join public.sales_order_items soi on soi.sales_order_id = so.id where soi.product_id is not null
     ) x group by d order by d`,
  );
  const out = new Map<string, number>();
  let run = 0;
  for (const row of r.rows) {
    run += Number(row.q);
    out.set(row.d, run);
  }
  return out;
}

/** 두 누적표가 모든 날짜에서 같은가(한쪽에만 있는 날짜는 직전 누적값으로 본다) */
function sameEverywhere(a: Map<string, number>, b: Map<string, number>): string | null {
  const dates = [...new Set([...a.keys(), ...b.keys()])].sort();
  let la = 0;
  let lb = 0;
  for (const d of dates) {
    la = a.get(d) ?? la;
    lb = b.get(d) ?? lb;
    if (la !== lb) return `${d}: 기록 ${la} ≠ 전표 기준 ${lb}`;
  }
  return null;
}

describe("되돌림 기록의 거래일 = 원래 전표 날짜", () => {
  it("12월 날짜로 미리 입력한 매입을 11월에 삭제해도 어느 날짜에도 재고가 틀어지지 않는다 (MC10)", async () => {
    const p = await createPurchase("2026-12-07", 320);
    await deletePurchase(p);
    const rows = (await h.db.query<{ d: string }>(`select distinct to_char(transaction_date,'YYYY-MM-DD') as d from public.inventory_transactions`)).rows;
    expect(rows.map((r) => r.d)).toEqual(["2026-12-07"]); // 원래 기록과 되돌림이 같은 날짜
    expect(sameEverywhere(await ledgerCumulative(), await expectedCumulative())).toBeNull();
  });

  it("미리 입력한 매출을 삭제해도 마찬가지다", async () => {
    await createPurchase("2026-11-10", 500);
    const s = await createSale("2026-12-01", 400);
    await deleteSale(s);
    expect(sameEverywhere(await ledgerCumulative(), await expectedCumulative())).toBeNull();
  });

  it("전표 날짜를 바꾸는 수정(12/07 → 12/08)도 어긋나지 않는다", async () => {
    const p = await createPurchase("2026-12-07", 320);
    await updatePurchase(p, "2026-12-08", 320);
    expect(sameEverywhere(await ledgerCumulative(), await expectedCumulative())).toBeNull();
  });

  it("무작위로 만들고·수정하고·삭제해도(60회 × 5가지 순서) 날짜별 누적 재고가 항상 전표 기준과 같다", async () => {
    for (let seed = 1; seed <= 5; seed++) {
      let x = seed * 2654435761;
      const rnd = () => ((x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296);
      const dates = ["2026-11-03", "2026-11-20", "2026-11-26", "2026-12-01", "2026-12-07", "2026-12-08"];
      const purchases: string[] = [];
      const sales: string[] = [];
      await createPurchase("2026-11-01", 100000); // 재고 부족으로 막히지 않게 충분히
      for (let i = 0; i < 60; i++) {
        const date = dates[Math.floor(rnd() * dates.length)];
        const qty = 1 + Math.floor(rnd() * 400);
        const op = Math.floor(rnd() * 6);
        try {
          if (op === 0) purchases.push(await createPurchase(date, qty));
          else if (op === 1) sales.push(await createSale(date, qty));
          else if (op === 2 && purchases.length) await updatePurchase(purchases[Math.floor(rnd() * purchases.length)], date, qty);
          else if (op === 3 && sales.length) await updateSale(sales[Math.floor(rnd() * sales.length)], date, qty);
          else if (op === 4 && purchases.length) await deletePurchase(purchases.splice(Math.floor(rnd() * purchases.length), 1)[0]);
          else if (op === 5 && sales.length) await deleteSale(sales.splice(Math.floor(rnd() * sales.length), 1)[0]);
        } catch {
          // 소진된 매입 수정·삭제 불가 같은 정당한 거부는 건너뛴다(그 경우 DB 상태는 변하지 않는다)
        }
        const diff = sameEverywhere(await ledgerCumulative(), await expectedCumulative());
        if (diff && process.env.DEBUG_REV) {
          const all = await h.db.query(`select to_char(transaction_date,'YYYY-MM-DD') d, type, quantity, reference, sales_order_id is not null as s_linked, purchase_order_id is not null as p_linked from public.inventory_transactions order by created_at`);
          console.log(diff, "op", op, date, qty, JSON.stringify(all.rows.slice(-12)));
          const so = await h.db.query(`select to_char(order_date,'YYYY-MM-DD') d, (select sum(quantity) from public.sales_order_items where sales_order_id = so.id) q from public.sales_orders so order by created_at`);
          console.log("sales", JSON.stringify(so.rows.slice(-6)));
        }
        expect(diff, `seed ${seed}, 단계 ${i}, 작업 ${op}`).toBeNull();
      }
      await h.db.exec(`delete from public.inventory_transactions; delete from public.sales_orders; delete from public.purchase_orders;`);
    }
  }, 240000);
});

describe("운영 데이터 점검·보정 SQL (scripts/sql) — MC10와 같은 어긋난 기록으로 실제로 돌려 본다", () => {
  const MC10_ANCHOR = "c19df635-3569-4890-a3cd-5a84fbe598fe"; // 보정 SQL이 "선생님 회사"를 찾는 기준 전표
  async function buildMisdated() {
    await createPurchase("2026-11-10", 280);
    await createSale("2026-11-06", 320);
    // 예전 버그(A): 12/07 매입을 11/26에 삭제 → 되돌림이 원래보다 "먼저" 찍힘
    const p = await createPurchase("2026-12-07", 320);
    await h.db.query(
      `insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1,$2,'adjustment',-320,$3,'2026-11-26')`,
      [product, h.ids.warehouse, `purchase_order_reversal:${p}`],
    );
    await h.db.query(`delete from public.purchase_orders where id = $1`, [p]);
    // 12/01 매출을 11/27에 삭제(A)
    const s = await createSale("2026-12-01", 400);
    await h.db.query(
      `insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1,$2,'adjustment',400,$3,'2026-11-27')`,
      [product, h.ids.warehouse, `sales_order_reversal:${s}`],
    );
    await h.db.query(`delete from public.sales_orders where id = $1`, [s]);
    return p;
  }
  const sqlWith = (anchor: string) => fs.readFileSync("scripts/sql/misdated-inventory-rows-repair-A.sql", "utf8").replaceAll(MC10_ANCHOR, anchor);
  const dateOf = async (ref: string) => (await h.db.query<{ d: string }>(`select to_char(transaction_date,'YYYY-MM-DD') d from public.inventory_transactions where reference like $1`, [`${ref}%`])).rows.map((r) => r.d);

  it("보정 SQL(A): 되돌림이 먼저 찍힌 기록만 날짜를 바로잡고, 늦게 찍힌 기록(B)·다른 회사는 그대로 둔다. 수량 합계는 같다", async () => {
    const p = await buildMisdated();
    // B: 지난 전표(11/06 매출)를 11/20에 삭제한 기록 — 되돌림이 원래보다 늦다 → 건드리면 안 된다
    const old = await createSale("2026-11-02", 10);
    await h.db.query(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1,$2,'adjustment',10,$3,'2026-11-20')`, [product, h.ids.warehouse, `sales_order_reversal:${old}`]);
    await h.db.query(`delete from public.sales_orders where id = $1`, [old]);
    // 다른 회사의 A형 기록 — 건드리면 안 된다
    const otherTenant = crypto.randomUUID();
    await h.db.query(`insert into public.tenants (id) values ($1)`, [otherTenant]);
    const otherPurchase = await createPurchase("2026-12-09", 5);
    await h.db.query(`update public.inventory_transactions set tenant_id = $1 where purchase_order_id = $2`, [otherTenant, otherPurchase]);
    await h.db.query(
      `insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date, tenant_id) values ($1,$2,'adjustment',-5,$3,'2026-11-26',$4)`,
      [product, h.ids.warehouse, `purchase_order_reversal:${crypto.randomUUID()}`, otherTenant],
    );
    const sum = async () => (await h.db.query<{ s: string }>(`select sum(case when type='out' then -abs(quantity) else quantity end)::text s from public.inventory_transactions`)).rows[0].s;
    const before = await sum();
    await h.db.exec(sqlWith(p));
    expect(await sum()).toBe(before); // 수량 합계 그대로
    expect(await dateOf(`purchase_order_reversal:${p}`)).toEqual(["2026-12-07"]); // A 보정됨
    expect(await dateOf(`sales_order_reversal:${old}`)).toEqual(["2026-11-20"]); // B 그대로
    const other = (await h.db.query<{ d: string }>(`select to_char(transaction_date,'YYYY-MM-DD') d from public.inventory_transactions where tenant_id = $1 and type = 'adjustment'`, [otherTenant])).rows;
    expect(other.map((r) => r.d)).toEqual(["2026-11-26"]); // 다른 회사 그대로
    const backup = (await h.db.query<{ n: string }>(`select count(*)::text n from public.inventory_tx_date_backup_20261130`)).rows[0].n;
    expect(Number(backup)).toBeGreaterThan(0);
  });

  it("보정 뒤 날짜별 누적 재고가 전표 기준과 같아지고, 백업으로 원래 날짜로 되돌릴 수 있다", async () => {
    const p = await buildMisdated();
    expect(sameEverywhere(await ledgerCumulative(), await expectedCumulative())).not.toBeNull();
    await h.db.exec(sqlWith(p));
    expect(sameEverywhere(await ledgerCumulative(), await expectedCumulative())).toBeNull();
    // 되돌리기(문제가 생겼을 때) — SQL 맨 아래 주석 블록과 같은 문장
    await h.db.exec(`update public.inventory_transactions t set transaction_date = b.old_date from public.inventory_tx_date_backup_20261130 b where t.id = b.id;`);
    expect(await dateOf(`purchase_order_reversal:${p}`)).toEqual(["2026-11-26"]);
  });

  it("점검 SQL은 그대로 어긋난 기록을 찾는다(읽기 전용)", async () => {
    await buildMisdated();
    const r = await h.db.query(fs.readFileSync("scripts/sql/misdated-inventory-rows-check.sql", "utf8"));
    expect(r.rows.length).toBeGreaterThanOrEqual(2);
  });
});

describe("삭제된 전표 정보 RPC (get_deleted_order_info)", () => {
  it("감사 로그의 삭제 기록에서 거래처·전표번호·삭제한 사람을 돌려주고, 다른 회사 기록은 안 돌려준다", async () => {
    const { latestFunctionSql } = await import("./pg-harness");
    await h.db.exec(`
      create table public.audit_logs (id uuid primary key default gen_random_uuid(), table_name text, record_id uuid, action text, actor uuid, old_data jsonb,
        created_at timestamptz default now(), tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false);
      alter table public.customers add column if not exists name text;
      alter table public.customers add column if not exists tenant_id uuid default public.current_tenant_id();
      alter table public.suppliers add column if not exists name text;
      alter table public.suppliers add column if not exists tenant_id uuid default public.current_tenant_id();
      alter table public.profiles add column if not exists full_name text;
    `);
    await h.db.exec(latestFunctionSql("get_deleted_order_info"));
    await h.db.query(`update public.customers set name = '에이플랜트' where id = $1`, [h.ids.customer]);
    await h.db.query(`update public.profiles set full_name = '김준법' where id = $1`, [h.ids.staff]);
    const mine = crypto.randomUUID();
    const other = crypto.randomUUID();
    const otherTenant = crypto.randomUUID();
    await h.db.query(`insert into public.tenants (id) values ($1)`, [otherTenant]);
    await h.db.query(
      `insert into public.audit_logs (table_name, record_id, action, actor, old_data, tenant_id) values
        ('sales_orders', $1, 'delete', $3, $4::jsonb, $5), ('sales_orders', $2, 'delete', $3, $4::jsonb, $6)`,
      [mine, other, h.ids.staff, JSON.stringify({ doc_no: 4924, customer_id: h.ids.customer, order_date: "2026-12-01" }), h.ids.tenant, otherTenant],
    );
    const r = await h.db.query<{ order_id: string; doc_no: string; party_name: string; deleted_by_name: string }>(
      `select * from public.get_deleted_order_info('sale', array[$1::uuid, $2::uuid])`,
      [mine, other],
    );
    expect(r.rows.map((x) => [x.order_id, Number(x.doc_no), x.party_name, x.deleted_by_name])).toEqual([[mine, 4924, "에이플랜트", "김준법"]]);
  });
});

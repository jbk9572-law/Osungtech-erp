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
  async function buildMisdated() {
    await createPurchase("2026-11-10", 280);
    const sale = await createSale("2026-11-06", 320);
    void sale;
    // 예전 버그: 12/07 매입을 11/26에 삭제 → 되돌림이 삭제한 날짜로 찍히고 원래 입고는 12/07에 남는다(연결 끊김)
    const p = await createPurchase("2026-12-07", 320);
    await h.db.query(
      `insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1,$2,'adjustment',-320,$3,'2026-11-26')`,
      [product, h.ids.warehouse, `purchase_order_reversal:${p}`],
    );
    await h.db.query(`delete from public.purchase_orders where id = $1`, [p]);
    // 12/01 매출을 11/27에 삭제
    const s = await createSale("2026-12-01", 400);
    await h.db.query(
      `insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1,$2,'adjustment',400,$3,'2026-11-27')`,
      [product, h.ids.warehouse, `sales_order_reversal:${s}`],
    );
    await h.db.query(`delete from public.sales_orders where id = $1`, [s]);
  }
  const checkSql = () => fs.readFileSync("scripts/sql/misdated-inventory-rows-check.sql", "utf8");
  const repairSql = () => fs.readFileSync("scripts/sql/misdated-inventory-rows-repair.sql", "utf8").replace("rollback;", "commit;");

  it("점검 SQL이 어긋난 되돌림 2건을 바로잡을 날짜와 함께 찾는다", async () => {
    await buildMisdated();
    const r = await h.db.query<{ 지금날짜: string | Date; 바로잡을날짜: string | Date; quantity: string }>(checkSql());
    const d = (v: string | Date) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
    expect(r.rows.map((x) => [d(x.지금날짜), d(x.바로잡을날짜), Number(x.quantity)])).toEqual([
      ["2026-11-26", "2026-12-07", -320],
      ["2026-11-27", "2026-12-01", 400],
    ]);
  });

  it("보정 SQL을 실행하면 날짜별 누적 재고가 전표 기준과 같아지고, 수량 합계는 그대로다", async () => {
    await buildMisdated();
    const sumBefore = (await h.db.query<{ s: string }>(`select sum(case when type='out' then -abs(quantity) else quantity end)::text s from public.inventory_transactions`)).rows[0].s;
    expect(sameEverywhere(await ledgerCumulative(), await expectedCumulative())).not.toBeNull(); // 보정 전에는 어긋나 있다
    await h.db.exec(repairSql());
    expect(sameEverywhere(await ledgerCumulative(), await expectedCumulative())).toBeNull();
    const sumAfter = (await h.db.query<{ s: string }>(`select sum(case when type='out' then -abs(quantity) else quantity end)::text s from public.inventory_transactions`)).rows[0].s;
    expect(sumAfter).toBe(sumBefore);
    expect((await h.db.query(checkSql())).rows).toHaveLength(0); // 보정 뒤 점검하면 0건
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

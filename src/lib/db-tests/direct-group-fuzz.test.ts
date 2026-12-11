import { describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 직납(매입+매출 묶음) 불변 조건 무작위 탐색 — "어떤 순서로 일을 해도 항상 참이어야 하는 규칙"을 적어 두고, 무작위 작업 순서로 깨지는 경우(반례)를 찾는다.
// (inventory-fuzz.test.ts 의 R1~R5 는 일반 전표용. 여기서는 묶음에만 있는 규칙을 더한다.) 같은 시드는 같은 순서를 만들어 실패를 그대로 재현한다.
//
// 불변 조건
//  R1 매입 품목 남은 수량 = 입고 수량 − 소진 기록 합, 0 이상 입고 이하          (일반 전표와 같은 재고 규칙)
//  R3 재고 장부 순합계 = 매입 수량 합 − 매출 수량 합                              (저장값 = 계산값)
//  D1 묶음 번호 하나에는 매입 ≤ 1건, 매출 ≤ 1건
//  D2 (둘 다 남은 묶음, 반품 아님) 품목별 매출 수량 합 ≤ 매입 수량 합
//  D3 (둘 다 남은 묶음) 매출 창고 = 매입 창고, 매출일 ≥ 매입일
//  D4 거절된 작업은 아무것도 바꾸지 않는다(전표·품목·소진 기록 수와 순재고가 그대로)
//  D5 "막다른 길 없음": 어떤 상태에서도 묶음은 [묶음 삭제]로 지울 수 있고, 모든 전표를 (매출 먼저, 매입 나중에) 지우면 아무것도 남지 않는다

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Violation = { rule: string; detail: string; seed: number; log: string[] };

async function run(seed: number, steps: number) {
  const h: Harness = await createHarness();
  await h.db.exec(`
    create table public.data_check_runs (
      id uuid primary key default gen_random_uuid(), tenant_id uuid not null default public.current_tenant_id(),
      is_demo boolean not null default false, run_at timestamptz not null default now(),
      trigger_kind text not null, run_by uuid, duration_ms integer not null default 0,
      check_count integer not null default 0, problem_count integer not null default 0, info_count integer not null default 0,
      summary jsonb not null default '[]'::jsonb, details jsonb not null default '[]'::jsonb, note text);`);
  const products = [await h.makeProduct({ name: "모조지", cost: 100 }), await h.makeProduct({ name: "골판지", cost: 60 })];
  const rand = rng(seed);
  const pick = (n: number) => Math.floor(rand() * n);
  const log: string[] = [];
  const violations: Violation[] = [];
  const flag = (rule: string, detail: string) => violations.push({ rule, detail, seed, log: log.slice(-8) });
  const q = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => (await h.db.query<T>(sql, params)).rows;
  const day = () => `2026-11-${String(1 + pick(10)).padStart(2, "0")}`;

  type Pair = { gid: string; pid: string; sid: string };
  const pairs = () => q<{ gid: string; pid: string; sid: string }>(
    `select po.direct_group_id as gid, po.id as pid, so.id as sid from public.purchase_orders po join public.sales_orders so on so.direct_group_id = po.direct_group_id`);
  const plain = async (table: "purchase_orders" | "sales_orders") =>
    (await q<{ id: string }>(`select id from public.${table} where direct_group_id is null`)).map((r) => r.id);

  const snapshot = async () => {
    const [r] = await q<Record<string, string>>(
      `select (select count(*) from public.purchase_orders) p, (select count(*) from public.sales_orders) s,
              (select count(*) from public.purchase_order_items) pi, (select count(*) from public.sales_order_items) si,
              (select count(*) from public.fifo_consumptions) f,
              (select coalesce(sum(case type when 'in' then quantity when 'out' then -quantity else quantity end),0) from public.inventory_transactions) net,
              (select coalesce(sum(remaining_quantity),0) from public.purchase_order_items) rem`);
    return JSON.stringify(r);
  };

  async function checkInvariants(after: string) {
    const items = await q<{ quantity: string; remaining_quantity: string; consumed: string }>(
      `select poi.quantity, poi.remaining_quantity, coalesce((select sum(consumed_quantity) from public.fifo_consumptions fc where fc.purchase_order_item_id = poi.id),0) as consumed from public.purchase_order_items poi`);
    for (const i of items) {
      const quantity = Number(i.quantity), remaining = Number(i.remaining_quantity), consumed = Number(i.consumed);
      if (remaining < 0 || remaining > quantity || Math.abs(quantity - consumed - remaining) > 1e-6) flag("R1", `${after}: quantity=${quantity} consumed=${consumed} remaining=${remaining}`);
    }
    const [net] = await q<{ n: string | null }>(`select sum(case type when 'in' then quantity when 'out' then -quantity else quantity end) as n from public.inventory_transactions`);
    const [pt] = await q<{ s: string | null }>(`select sum(quantity) as s from public.purchase_order_items where product_id is not null`);
    const [st] = await q<{ s: string | null }>(`select sum(case when so.is_return then -s.quantity else s.quantity end) as s from public.sales_order_items s join public.sales_orders so on so.id = s.sales_order_id where s.product_id is not null`);
    if (Math.abs(Number(net.n ?? 0) - (Number(pt.s ?? 0) - Number(st.s ?? 0))) > 1e-6) flag("R3", `${after}: 순재고=${net.n} 매입=${pt.s} 매출=${st.s}`);
    // D1
    const dup = await q<{ g: string; kind: string; n: string }>(
      `select direct_group_id g, 'p' kind, count(*) n from public.purchase_orders where direct_group_id is not null group by 1 having count(*) > 1
       union all select direct_group_id, 's', count(*) from public.sales_orders where direct_group_id is not null group by 1 having count(*) > 1`);
    for (const d of dup) flag("D1", `${after}: 묶음 ${d.g} 에 ${d.kind} ${d.n}건`);
    // D2, D3
    for (const p of await pairs()) {
      const over = await q<{ pid: string; sq: string; pq: string }>(
        `select s.product_id pid, sum(s.quantity) sq, coalesce((select sum(quantity) from public.purchase_order_items where purchase_order_id = $1 and product_id = s.product_id),0) pq
         from public.sales_order_items s join public.sales_orders so on so.id = s.sales_order_id
         where s.sales_order_id = $2 and not so.is_return group by s.product_id`, [p.pid, p.sid]);
      for (const o of over) if (Number(o.sq) > Number(o.pq) + 1e-6) flag("D2", `${after}: 품목별 매출 ${o.sq} > 매입 ${o.pq}`);
      const [m] = await q<{ wh_ok: boolean; date_ok: boolean }>(
        `select po.warehouse_id = so.warehouse_id wh_ok, so.order_date >= po.purchase_date date_ok from public.purchase_orders po, public.sales_orders so where po.id = $1 and so.id = $2`, [p.pid, p.sid]);
      if (!m.wh_ok) flag("D3", `${after}: 창고가 다름`);
      if (!m.date_ok) flag("D3", `${after}: 매출일이 매입일보다 앞섬`);
    }
  }

  const lines = (maxQty: number, price: Record<string, number>) =>
    Array.from({ length: 1 + pick(3) }, () => ({ productId: products[pick(products.length)], quantity: 1 + pick(maxQty), ...price }));
  const saleFrom = (purchaseLines: { productId: string; quantity: number }[], overshoot: boolean) => {
    const byProduct = new Map<string, number>();
    for (const l of purchaseLines) byProduct.set(l.productId, (byProduct.get(l.productId) ?? 0) + l.quantity);
    return [...byProduct.entries()]
      .map(([productId, total]) => ({ productId, quantity: Math.max(0, Math.round(total * (overshoot ? 0.3 + rand() * 1.1 : rand()))), unitPrice: 300 }))
      .filter((l) => l.quantity > 0);
  };

  const ops: Record<string, () => Promise<void>> = {
    async createPair() {
      const pl = lines(50, { unitCost: 150 });
      const sl = saleFrom(pl, false);
      if (!sl.length) return;
      const pd = day();
      const sd = rand() < 0.3 ? day() : pd; // 매출일을 매입일과 다르게 잡을 수 있다(사용자가 날짜 칸을 고치는 경우)
      await q(`select * from public.create_purchase_and_sale_with_items(p_supplier_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_purchase_date => $4, p_sale_date => $5, p_purchase_memo => null, p_sale_memo => null, p_created_by => $6, p_purchase_items => $7::jsonb, p_sale_items => $8::jsonb)`,
        [h.ids.supplier, h.ids.customer, h.ids.warehouse, pd, sd, h.ids.staff, JSON.stringify(pl), JSON.stringify(sl)]);
      log.push(`묶음 등록 매입${pd} 매출${sd}`);
    },
    async createPlainPurchase() {
      await q(`select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb)`,
        [h.ids.supplier, h.ids.warehouse, day(), h.ids.staff, JSON.stringify(lines(60, { unitCost: 120 }))]);
      log.push("일반 매입");
    },
    async createPlainSale() {
      await q(`select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb)`,
        [h.ids.customer, h.ids.warehouse, day(), h.ids.staff, JSON.stringify(lines(40, { unitPrice: 300 }))]);
      log.push("일반 매출");
    },
    async editPairSale() {
      const ps = await pairs(); if (!ps.length) return;
      const p = ps[pick(ps.length)];
      const pl = await q<{ productId: string; quantity: string }>(`select product_id as "productId", quantity from public.purchase_order_items where purchase_order_id = $1`, [p.pid]);
      const sl = saleFrom(pl.map((x) => ({ productId: x.productId, quantity: Number(x.quantity) })), true);
      if (!sl.length) return;
      await q(`select public.update_sale_with_items(p_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_order_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`,
        [p.sid, h.ids.customer, h.ids.warehouse, day(), h.ids.staff, JSON.stringify(sl)]);
      log.push("묶음 매출 수정");
    },
    async editPairPurchaseHeader() {
      const ps = await pairs(); if (!ps.length) return;
      const p = ps[pick(ps.length)];
      const cur = await q<{ productId: string; quantity: string; unitCost: string }>(`select product_id as "productId", quantity, unit_cost as "unitCost" from public.purchase_order_items where purchase_order_id = $1`, [p.pid]);
      const [o] = await q<{ d: string }>(`select to_char(purchase_date,'YYYY-MM-DD') d from public.purchase_orders where id = $1`, [p.pid]);
      await q(`select public.update_purchase_with_items(p_id => $1, p_supplier_id => $2, p_warehouse_id => $3, p_purchase_date => $4, p_memo => $5, p_updated_by => $6, p_items => $7::jsonb)`,
        [p.pid, h.ids.supplier, h.ids.warehouse, o.d, `메모${pick(99)}`, h.ids.staff, JSON.stringify(cur.map((x) => ({ productId: x.productId, quantity: Number(x.quantity), unitCost: Number(x.unitCost) })))]);
      log.push("묶음 매입 머리글 수정");
    },
    async editPairPurchaseItems() {
      const ps = await pairs(); if (!ps.length) return;
      const p = ps[pick(ps.length)];
      await q(`select public.update_purchase_with_items(p_id => $1, p_supplier_id => $2, p_warehouse_id => $3, p_purchase_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`,
        [p.pid, h.ids.supplier, h.ids.warehouse, day(), h.ids.staff, JSON.stringify(lines(50, { unitCost: 150 }))]);
      log.push("묶음 매입 품목 수정");
    },
    async convertPairSaleToReturn() {
      const ps = await pairs(); if (!ps.length) return;
      const p = ps[pick(ps.length)];
      const cur = await q<{ productId: string; quantity: string; unitPrice: string }>(`select product_id as "productId", quantity, unit_price as "unitPrice" from public.sales_order_items where sales_order_id = $1`, [p.sid]);
      await q(`select public.update_sale_with_items(p_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_order_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb, p_is_return => true)`,
        [p.sid, h.ids.customer, h.ids.warehouse, day(), h.ids.staff, JSON.stringify(cur.map((x) => ({ productId: x.productId, quantity: Number(x.quantity), unitPrice: Number(x.unitPrice) })))]);
      log.push("묶음 매출 → 반품 전환");
    },
    async unlink() {
      const ps = await pairs(); if (!ps.length) return;
      await q(`select public.unlink_direct_group($1::uuid)`, [ps[pick(ps.length)].gid]);
      log.push("묶음 해제");
    },
    async replace() {
      const ps = await pairs(); if (!ps.length) return;
      const p = ps[pick(ps.length)];
      const pl = lines(50, { unitCost: 150 });
      const sl = saleFrom(pl, false);
      if (!sl.length) return;
      const d = day();
      await q(`select * from public.replace_direct_group(p_group_id => $1::uuid, p_supplier_id => $2::uuid, p_customer_id => $3::uuid, p_warehouse_id => $4::uuid, p_purchase_date => $5::date, p_sale_date => $5::date, p_purchase_memo => null::text, p_sale_memo => null::text, p_created_by => $6::uuid, p_purchase_items => $7::jsonb, p_sale_items => $8::jsonb)`,
        [p.gid, h.ids.supplier, h.ids.customer, h.ids.warehouse, d, h.ids.staff, JSON.stringify(pl), JSON.stringify(sl)]);
      log.push("묶음 수정(교체)");
    },
    async deleteGroup() {
      const ps = await pairs(); if (!ps.length) return;
      await q(`select public.delete_direct_group($1::uuid, $2)`, [ps[pick(ps.length)].gid, h.ids.staff]);
      log.push("묶음 삭제");
    },
    async deletePairSaleOnly() {
      const ps = await pairs(); if (!ps.length) return;
      await q(`select public.delete_sale_with_items($1, $2)`, [ps[pick(ps.length)].sid, h.ids.staff]);
      log.push("묶음 매출만 삭제");
    },
    async deletePairPurchaseOnly() {
      const ps = await pairs(); if (!ps.length) return;
      await q(`select public.delete_purchase_with_items($1, $2)`, [ps[pick(ps.length)].pid, h.ids.staff]);
      log.push("묶음 매입만 삭제");
    },
    async deletePlainSale() {
      const ids = await plain("sales_orders"); if (!ids.length) return;
      await q(`select public.delete_sale_with_items($1, $2)`, [ids[pick(ids.length)], h.ids.staff]);
      log.push("일반 매출 삭제");
    },
  };
  const names = ["createPair", "createPair", "createPair", "createPlainPurchase", "createPlainSale", "editPairSale", "editPairSale", "editPairPurchaseHeader", "editPairPurchaseItems",
    "convertPairSaleToReturn", "unlink", "replace", "deleteGroup", "deletePairSaleOnly", "deletePairPurchaseOnly", "deletePlainSale"];

  let rejected = 0;
  for (let step = 0; step < steps; step++) {
    const name = names[pick(names.length)];
    const before = await snapshot();
    try {
      await ops[name]();
    } catch (e) {
      rejected++;
      log.push(`${name} 거절: ${(e as Error).message.slice(0, 50)}`);
      if ((await snapshot()) !== before) flag("D4", `${name} 이 거절됐는데 상태가 바뀜`);
    }
    await checkInvariants(`${step + 1}번째 ${name}`);
  }

  // D5(막다른 길 없음): 어떤 상태에서도 "매출을 전부 지운 뒤 매입을 지우면" 모두 지워진다(영구히 삭제 불가가 되는 전표가 없다).
  // 묶음 삭제는 다른 일반 매출이 그 입고분을 이미 가져다 쓴 경우 업무 규칙상 거절될 수 있어(그 매출을 먼저 지워야 함) 항상 성공하는 규칙이 아니다.
  for (const r of await q<{ id: string }>(`select id from public.sales_orders`)) {
    try { await q(`select public.delete_sale_with_items($1, $2)`, [r.id, h.ids.staff]); } catch (e) { flag("D5", `매출 삭제 실패: ${(e as Error).message.slice(0, 80)}`); }
  }
  for (const r of await q<{ id: string }>(`select id from public.purchase_orders`)) {
    try { await q(`select public.delete_purchase_with_items($1, $2)`, [r.id, h.ids.staff]); } catch (e) { flag("D5", `매입 삭제 실패(영구 삭제 불가?): ${(e as Error).message.slice(0, 80)}`); }
  }
  const [left] = await q<{ n: string }>(`select (select count(*) from public.purchase_orders) + (select count(*) from public.sales_orders) as n`);
  if (Number(left.n) !== 0) flag("D5", `전부 지웠는데 전표 ${left.n}건이 남음`);
  return { violations, rejected };
}

describe("직납 묶음 불변 조건 무작위 탐색", () => {
  // 평소엔 시드 5개(빠름). 더 깊게 찾을 때: FUZZ_SEEDS=40 npx vitest run src/lib/db-tests/direct-group-fuzz.test.ts
  const SEEDS = Array.from({ length: Number(process.env.FUZZ_SEEDS ?? 5) }, (_, i) => [11, 23, 37, 51, 77][i] ?? 100 + i * 13);
  it(`시드 ${SEEDS.length}개 × 60단계에서 어떤 불변 조건도 깨지지 않는다`, async () => {
    const all: Violation[] = [];
    let rejected = 0;
    for (const seed of SEEDS) {
      const r = await run(seed, 60);
      all.push(...r.violations);
      rejected += r.rejected;
    }
    // 같은 종류는 하나만 보여 준다(반례 1개면 충분)
    const byRule = new Map<string, Violation>();
    for (const v of all) if (!byRule.has(`${v.rule}|${v.detail.replace(/\d+/g, "#")}`)) byRule.set(`${v.rule}|${v.detail.replace(/\d+/g, "#")}`, v);
    const report = [...byRule.values()].map((v) => `[${v.rule}] ${v.detail}\n    seed=${v.seed}\n    최근 작업: ${v.log.join(" → ")}`).join("\n");
    expect(report, `반례 ${byRule.size}종 (거절된 작업 ${rejected}건)\n${report}`).toBe("");
  }, 900000);
});

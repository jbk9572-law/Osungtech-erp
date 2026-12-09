import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, latestFunctionSql, type Harness } from "./pg-harness";

// 정리 기준일(마이그레이션 319) — 관리자가 "이 날 이전 기록은 확정"을 선언하면 ① 전 품목 옛 입고분 정합 ② 기준일 이전 입고 전 출고 목록 제외
// ③ 데이터 점검 "참고" 항목 확인함(오류 항목은 그대로). 불변 규칙: 재고 수량(입출고 합계) 불변, 입고분 남은수량 = 입고 − 소진 기록, 되돌리면 이전 상태, 관리자만.

let h: Harness;
let product: string;
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

beforeEach(async () => {
  h = await createHarness();
  product = await h.makeProduct({ name: "모조지", cost: 100 });
  // 데이터 점검 쪽은 하네스에 없어서 점검 결과(참고 1건 + 오류 1건)를 고정으로 돌려주는 대역을 둔다 — 확인함 처리 규칙만 본다.
  await h.db.exec(`
    create table public.data_check_acks (
      id uuid primary key default gen_random_uuid(), tenant_id uuid not null default public.current_tenant_id(),
      is_demo boolean not null default false, check_key text not null, row_key text, reason text,
      created_at timestamptz not null default now(), created_by uuid
    );
    create unique index data_check_acks_unique_idx on public.data_check_acks (tenant_id, is_demo, check_key, coalesce(row_key, ''));
    ${latestFunctionSql("data_check_row_key")}
    ${latestFunctionSql("data_check_ackable_keys")}
    create or replace function public.data_check_collect()
    returns table (c_key text, c_severity text, c_product_id uuid, c_warehouse_id uuid, c_ref_id uuid, c_label text, c_expected numeric, c_actual numeric, c_detail text)
    language sql as $$
      select 'cost_zero'::text, 'info'::text, '${product}'::uuid, null::uuid, null::uuid, 'x'::text, 0::numeric, 0::numeric, ''::text
      union all
      select 'cache_vs_ledger'::text, 'error'::text, '${product}'::uuid, null::uuid, null::uuid, 'y'::text, 0::numeric, 0::numeric, ''::text
    $$;
  `);
}, 60000);

async function purchase(date: string, quantity: number, unitCost = 150): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity, unitCost }])],
  );
  return r.rows[0].id;
}
async function sale(date: string, quantity: number): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity, unitPrice: 300 }])],
  );
  return r.rows[0].id;
}
async function legacyOut(date: string, quantity: number) {
  await h.db.query(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1, $2, 'out', $3, 'legacy', $4)`, [product, h.ids.warehouse, quantity, date]);
}
const num = async (sql: string, args: unknown[] = []) => Number((await h.db.query<{ v: string }>(sql, args)).rows[0].v);
const remainingTotal = () => num(`select coalesce(sum(remaining_quantity),0)::text as v from public.purchase_order_items where product_id = $1`, [product]);
const txNet = () => num(`select coalesce(sum(case when type = 'out' then -abs(quantity) else quantity end),0)::text as v from public.inventory_transactions where product_id = $1`, [product]);
const shortfallRows = async () => (await h.db.query(`select * from public.list_unlinked_sale_shortfalls(300, 3650)`)).rows.length;
const invariantBroken = async () =>
  (await h.db.query(`select poi.id from public.purchase_order_items poi left join public.fifo_consumptions fc on fc.purchase_order_item_id = poi.id group by poi.id, poi.quantity, poi.remaining_quantity having poi.remaining_quantity <> poi.quantity - coalesce(sum(fc.consumed_quantity), 0)`)).rows.length;
// 화면은 미리보기를 요청 3개로 나눠 부른다(정합 / 입고 전 출고 수 / 점검 참고 수) — 요청마다 따로 시간 제한을 받게.
const candidateIds = async () => (await h.db.query<{ product_id: string }>(`select product_id from public.list_fifo_reconcile_candidates()`)).rows.map((r) => r.product_id);
const excessMap = async (ids: string[], after: string | null) => {
  const rows = (await h.db.query<{ product_id: string; excess: string }>(`select * from public.settlement_excess_of($1::uuid[], $2)`, [ids, after])).rows;
  return rows.map((r) => ({ id: r.product_id, excess: Number(r.excess) })).filter((r) => r.excess > 0);
};
const preview = async (cutoff: string) => {
  const targets = await excessMap(await candidateIds(), cutoff);
  const sf = await num(`select public.settlement_shortfall_count($1)::text as v`, [cutoff]);
  const ack = await num(`select public.settle_data_check_acks('preview', false)::text as v`);
  const fingerprint = (await h.db.query<{ v: string }>(`select public.settlement_fingerprint() as v`)).rows[0].v;
  return { product_count: targets.length, reduced_quantity: String(targets.reduce((n, t) => n + t.excess, 0)), shortfall_lines: sf, ack_rows: ack, fingerprint };
};
// 화면이 부르는 3단계(시작 → 품목별 정합 → 마무리)를 그대로 한다.
const begin = async (cutoff: string, products: number, qty: number, fingerprint?: string) => {
  const fp = fingerprint ?? (await h.db.query<{ v: string }>(`select public.settlement_fingerprint() as v`)).rows[0].v;
  return h.db.query<{ id: string }>(`select public.begin_settlement($1, $2, $3, $4, 0) as id`, [cutoff, fp, products, qty]);
};
// 정합은 후보를 하나씩(DB 가 정합량을 다시 계산, 0이면 건너뜀) — 화면의 settleChunk 와 같다.
const reconcileAll = async (id: string, limit = 100000) => {
  for (const pid of (await candidateIds()).slice(0, limit)) await h.db.query(`select public.apply_fifo_reconcile($1, null, $2)`, [pid, id]);
};
const finish = (id: string) => h.db.query(`select public.finish_settlement($1)`, [id]);
const apply = async (cutoff: string, products: number, qty: number) => {
  const res = await begin(cutoff, products, qty);
  await reconcileAll(res.rows[0].id);
  await finish(res.rows[0].id);
  return res;
};
const undo = (id: string) => h.db.query(`select public.undo_settlement($1)`, [id]);
const acks = () => num(`select count(*)::text as v from public.data_check_acks`);

async function legacyScenario() {
  await purchase("2026-01-10", 100, 0);
  await purchase("2026-03-01", 50, 200);
  await legacyOut("2026-04-01", 120);
}

describe("정리 기준일", () => {
  it("선언하면 옛 입고분이 정합되고(재고 불변), 되돌리면 원래대로", async () => {
    await legacyScenario();
    await h.as(h.ids.admin);
    const pv = await preview(today());
    expect(pv.product_count).toBe(1);
    expect(Number(pv.reduced_quantity)).toBe(120);
    const res = await apply(today(), 1, 120);
    expect(await remainingTotal()).toBe(30);
    expect(await txNet()).toBe(30);
    expect(await invariantBroken()).toBe(0);
    expect((await h.db.query<{ d: string }>(`select public.settled_until()::text as d`)).rows[0].d).toBe(today());
    await undo(res.rows[0].id);
    expect(await remainingTotal()).toBe(150);
    expect(await invariantBroken()).toBe(0);
    expect((await h.db.query<{ d: string | null }>(`select public.settled_until()::text as d`)).rows[0].d).toBeNull();
  });

  it("기준일 이전 입고 전 출고는 목록에서 빠지고, 그 부족분만큼의 입고분도 정합 대상이 된다(되돌리면 다시 보임)", async () => {
    await sale("2026-10-20", 30); // 입고 전 출고(14일 밖이라 자동 연결 안 됨)
    await purchase("2026-12-01", 100);
    await h.as(h.ids.admin);
    expect(await shortfallRows()).toBe(1);
    const pv = await preview(today());
    expect(pv.shortfall_lines).toBe(1);
    expect(Number(pv.reduced_quantity)).toBe(30); // 100 − 재고 70 (부족분 30은 닫힌 것)
    const res = await apply(today(), pv.product_count, Number(pv.reduced_quantity));
    expect(await shortfallRows()).toBe(0);
    expect(await remainingTotal()).toBe(70);
    await undo(res.rows[0].id);
    expect(await shortfallRows()).toBe(1);
    expect(await remainingTotal()).toBe(100);
  });

  it("데이터 점검은 참고 항목만 확인함 처리하고(오류는 그대로), 되돌리면 풀린다", async () => {
    await legacyScenario();
    await h.as(h.ids.admin);
    const res = await apply(today(), 1, 120);
    expect(await acks()).toBe(1); // cost_zero(참고)만, cache_vs_ledger(오류)는 아님
    expect(Number((await h.db.query<{ n: string }>(`select ack_rows::text as n from public.inventory_settlements`)).rows[0].n)).toBe(1);
    await undo(res.rows[0].id);
    expect(await acks()).toBe(0);
  });

  it("관리자만, 미래 날짜 불가, 미리보기와 달라지면 거절, 같은/이전 기준일 거절", async () => {
    await legacyScenario();
    await h.as(h.ids.staff);
    await expect(apply(today(), 1, 120)).rejects.toThrow(/관리자만/);
    await expect(h.db.query(`select public.settlement_shortfall_count($1)`, [today()])).rejects.toThrow(/관리자만/);
    await h.as(h.ids.admin);
    await expect(apply("2999-01-01", 1, 120)).rejects.toThrow(/오늘 이전/);
    await expect(begin(today(), 1, 120, "다른지문")).rejects.toThrow(/바뀌었습니다/); // 미리보기 뒤 데이터가 바뀐 경우(지문 다름)
    await apply(today(), 1, 120);
    await expect(apply(today(), 0, 0)).rejects.toThrow(/이미/);
  });

  it("나눠서 하는 3단계: 중간에 멈추면 '진행 중'으로 남고, 마무리는 정합이 끝나야 되며, 되돌리기도 된다", async () => {
    await legacyScenario();
    await h.as(h.ids.admin);
    const res = await begin(today(), 1, 120);
    const id = res.rows[0].id;
    expect((await h.db.query<{ status: string }>(`select status from public.inventory_settlements where id = $1`, [id])).rows[0].status).toBe("running");
    // (정합이 다 끝났는지의 확인은 화면의 마무리 동작이 후보를 나눠 확인한다 — DB 마무리 함수는 한 번에 전체를 다시 계산하지 않는다.)
    await expect(begin("2026-12-01", 0, 0)).rejects.toThrow(/진행 중|이미/); // 진행 중에 또 선언 거절
    await reconcileAll(id);
    expect(await acks()).toBe(0); // 확인함은 마무리에서만
    await finish(id);
    expect(await acks()).toBe(1);
    expect((await h.db.query<{ status: string }>(`select status from public.inventory_settlements where id = $1`, [id])).rows[0].status).toBe("done");
    await expect(finish(id)).rejects.toThrow(/이미 마무리/);
  });

  it("정합 도중(진행 중)에 되돌려도 지금까지의 정합이 모두 원래대로", async () => {
    await purchase("2026-01-10", 100, 0);
    await legacyOut("2026-02-01", 100);
    const other = await h.makeProduct({ name: "다른 품목", cost: 1 });
    await h.db.query(`select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb)`, [h.ids.supplier, h.ids.warehouse, "2026-01-12", h.ids.staff, JSON.stringify([{ productId: other, quantity: 40, unitCost: 5 }])]);
    await h.db.query(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, transaction_date) values ($1, $2, 'out', 40, 'legacy', '2026-02-02')`, [other, h.ids.warehouse]);
    await h.as(h.ids.admin);
    const res = await begin(today(), 2, 140);
    await reconcileAll(res.rows[0].id, 1); // 한 품목만 정합하고 멈춤
    expect(await num(`select coalesce(sum(remaining_quantity),0)::text as v from public.purchase_order_items`)).toBeLessThan(140);
    await undo(res.rows[0].id);
    expect(await num(`select coalesce(sum(remaining_quantity),0)::text as v from public.purchase_order_items`)).toBe(140);
    expect(await invariantBroken()).toBe(0);
    expect((await h.db.query<{ d: string | null }>(`select public.settled_until()::text as d`)).rows[0].d).toBeNull();
  });

  it("정리할 것이 없어도 선언은 되고(0개), 가장 최근 선언만 되돌릴 수 있다", async () => {
    await h.as(h.ids.admin);
    const first = await apply("2026-06-01", 0, 0);
    const second = await apply("2026-07-01", 0, 0);
    await expect(undo(first.rows[0].id)).rejects.toThrow(/가장 최근/);
    await undo(second.rows[0].id);
    expect((await h.db.query<{ d: string }>(`select public.settled_until()::text as d`)).rows[0].d).toBe("2026-06-01");
    await undo(first.rows[0].id);
    await expect(undo(first.rows[0].id)).rejects.toThrow(/이미 되돌린/);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 입고 전 출고 정리(마이그레이션 311) — 14일 밖이라 자동 연결되지 않은 출고에 매입 입고분을 사람이 골라 연결·해제한다.
// 불변 규칙: ① 입고분 남은수량 = 입고 수량 − 연결 합계 ② 출고 줄 연결 합계 ≤ 출고 수량 ③ 출고 줄 원가 = (연결 원가 합 + 미연결 수량 × 품목 원가) ÷ 수량
//            ④ 연결·해제는 판매 금액·재고 수량(입출고 기록)을 바꾸지 않는다 ⑤ 해제하면 연결 전 상태로 돌아간다.

let h: Harness;
let product: string;

beforeEach(async () => {
  h = await createHarness();
  product = await h.makeProduct({ name: "모조지", cost: 100 });
}, 60000);

async function sale(date: string, quantity: number, productId = product): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId, quantity, unitPrice: 300 }])],
  );
  return r.rows[0].id;
}
async function purchase(date: string, quantity: number, unitCost = 150, productId = product): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId, quantity, unitCost }])],
  );
  return r.rows[0].id;
}
const saleItem = async (orderId: string) => (await h.db.query<{ id: string }>(`select id from public.sales_order_items where sales_order_id = $1`, [orderId])).rows[0].id;
const lotItem = async (orderId: string) => (await h.db.query<{ id: string }>(`select id from public.purchase_order_items where purchase_order_id = $1`, [orderId])).rows[0].id;
const num = async (sql: string, args: unknown[] = []) => Number((await h.db.query<{ v: string }>(sql, args)).rows[0].v);
const remaining = (poi: string) => num(`select remaining_quantity::text as v from public.purchase_order_items where id = $1`, [poi]);
const consumed = (soi: string) => num(`select coalesce(sum(consumed_quantity),0)::text as v from public.fifo_consumptions where sales_order_item_id = $1`, [soi]);
const cost = (soi: string) => num(`select unit_cost::text as v from public.sales_order_items where id = $1`, [soi]);
const txNet = () => num(`select coalesce(sum(case when type = 'out' then -abs(quantity) else quantity end),0)::text as v from public.inventory_transactions`);
const link = (soi: string, poi: string, q: number | null = null) => h.db.query<{ id: string }>(`select public.link_sale_shortfall($1, $2, $3) as id`, [soi, poi, q]);
const unlink = (hist: string) => h.db.query(`select public.unlink_sale_shortfall($1)`, [hist]);
const list = async () => (await h.db.query<{ sales_order_item_id: string; shortfall: string; candidate_count: number }>(`select * from public.list_unlinked_sale_shortfalls(300, 3650)`)).rows;

describe("연결 안 된 출고 목록·후보", () => {
  it("14일 밖 출고는 자동 연결되지 않고 목록에 부족분·후보 개수와 함께 나온다", async () => {
    const s = await sale("2026-10-01", 30);
    const lot = await purchase("2026-11-12", 100);
    expect(await remaining(await lotItem(lot))).toBe(100);
    const rows = await list();
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].shortfall)).toBe(30);
    expect(rows[0].candidate_count).toBe(1);
    const cands = await h.db.query<{ purchase_order_item_id: string; date_gap: number }>(`select * from public.list_link_candidates($1)`, [await saleItem(s)]);
    expect(cands.rows).toHaveLength(1);
    expect(cands.rows[0].date_gap).toBe(42);
  });

  it("후보는 날짜가 가까운 순이고, 남은수량 0·다른 품목은 나오지 않는다", async () => {
    const other = await h.makeProduct({ name: "다른 품목" });
    const s = await sale("2026-10-01", 10);
    await purchase("2026-11-20", 50);
    await purchase("2026-10-10", 50);
    await purchase("2026-10-05", 50, 150, other);
    const cands = await h.db.query<{ date_gap: number }>(`select * from public.list_link_candidates($1)`, [await saleItem(s)]);
    expect(cands.rows.map((c) => c.date_gap)).toEqual([9, 50]);
  });

  it("반품 출고와 이미 모두 연결된 출고는 목록에 없다", async () => {
    await purchase("2026-11-01", 100);
    await sale("2026-11-02", 30); // 재고가 있어 바로 연결됨
    expect(await list()).toHaveLength(0);
  });
});

describe("진짜 입고 전 출고만 보인다(312)", () => {
  it("기초재고·조정으로 채워진 재고에서 나간 출고는 연결 기록이 없어도 목록에 없다", async () => {
    await h.db.exec(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date) values ('${product}', '${h.ids.warehouse}', 'in', 100, '2026-09-01')`);
    await sale("2026-10-01", 30); // 재고 70 남음 — 입고분(로트)과 무관한 옛 출고
    expect(await list()).toHaveLength(0);
  });

  it("재고가 부족했던 만큼만 부족 수량으로 보인다(재고 20 + 출고 50 → 부족 30)", async () => {
    await h.db.exec(`insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date) values ('${product}', '${h.ids.warehouse}', 'in', 20, '2026-09-01')`);
    await sale("2026-10-01", 50);
    const rows = await list();
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].shortfall)).toBe(30);
  });

  it("후보는 출고일 7일 전보다 앞선 옛 입고분은 빼고, 최대 30개만 나온다", async () => {
    const soi = await saleItem(await sale("2026-10-01", 10));
    await purchase("2026-08-01", 500); // 출고보다 두 달 전 입고 — 후보가 아니다
    await purchase("2026-10-03", 500);
    const cands = await h.db.query<{ date_gap: number }>(`select * from public.list_link_candidates($1)`, [soi]);
    expect(cands.rows.map((c) => c.date_gap)).toEqual([2]);
    for (let i = 0; i < 35; i++) await purchase(`2026-10-${String(5 + (i % 20)).padStart(2, "0")}`, 5);
    const many = await h.db.query(`select * from public.list_link_candidates($1)`, [soi]);
    expect(many.rows.length).toBe(30);
  });

  it("기간(p_days) 밖의 옛 출고는 목록에 없다", async () => {
    await sale("2020-01-01", 10);
    const old = await h.db.query(`select * from public.list_unlinked_sale_shortfalls(300, 180)`);
    expect(old.rows).toHaveLength(0);
  });
});

describe("연결 → 해제", () => {
  it("연결하면 남은수량·연결·원가가 바뀌고, 판매 금액과 재고 수량은 그대로다", async () => {
    const s = await sale("2026-10-01", 30);
    const soi = await saleItem(s);
    const lot = await lotItem(await purchase("2026-11-12", 100, 150));
    expect(await cost(soi)).toBe(100); // 임시 원가 = 품목 마스터 원가
    const netBefore = await txNet();
    await h.as(h.ids.admin);
    await link(soi, lot);
    expect(await remaining(lot)).toBe(70);
    expect(await consumed(soi)).toBe(30);
    expect(await cost(soi)).toBe(150);
    expect(await txNet()).toBe(netBefore);
    expect(await num(`select unit_price::text as v from public.sales_order_items where id = $1`, [soi])).toBe(300);
    expect(await list()).toHaveLength(0);
  });

  it("해제하면 연결 전 상태로 돌아간다(남은수량·연결·임시 원가)", async () => {
    const soi = await saleItem(await sale("2026-10-01", 30));
    const lot = await lotItem(await purchase("2026-11-12", 100, 150));
    await h.as(h.ids.admin);
    const hist = (await link(soi, lot)).rows[0].id;
    await unlink(hist);
    expect(await remaining(lot)).toBe(100);
    expect(await consumed(soi)).toBe(0);
    expect(await cost(soi)).toBe(100);
    expect((await list()).map((r) => r.sales_order_item_id)).toEqual([soi]);
    await expect(unlink(hist)).rejects.toThrow(/이미 해제/);
  });

  it("일부 수량만 연결할 수 있고, 나머지는 다른 입고분에 이어서 연결한다(원가는 가중평균)", async () => {
    const soi = await saleItem(await sale("2026-10-01", 30));
    const a = await lotItem(await purchase("2026-11-12", 10, 150));
    const b = await lotItem(await purchase("2026-11-13", 100, 180));
    await h.as(h.ids.admin);
    await link(soi, a);
    expect(await consumed(soi)).toBe(10);
    expect(Number((await list())[0].shortfall)).toBe(20);
    await link(soi, b);
    expect(await consumed(soi)).toBe(30);
    expect(await cost(soi)).toBe(170); // (10×150 + 20×180) ÷ 30
    expect(await remaining(b)).toBe(80);
  });

  it("소수 수량도 오차 없이 연결·해제된다", async () => {
    const soi = await saleItem(await sale("2026-10-01", 2.5));
    const lot = await lotItem(await purchase("2026-11-12", 10.25, 150));
    await h.as(h.ids.admin);
    const hist = (await link(soi, lot, 1.25)).rows[0].id;
    expect(await remaining(lot)).toBe(9);
    expect(await consumed(soi)).toBe(1.25);
    await unlink(hist);
    expect(await remaining(lot)).toBe(10.25);
  });
});

describe("거절 규칙", () => {
  it("일반 직원은 연결·해제할 수 없고 관리자는 할 수 있다", async () => {
    const soi = await saleItem(await sale("2026-10-01", 30));
    const lot = await lotItem(await purchase("2026-11-12", 100));
    await expect(link(soi, lot)).rejects.toThrow(/관리자·매니저/);
    await h.as(h.ids.admin);
    const hist = (await link(soi, lot)).rows[0].id;
    await h.as(h.ids.staff);
    await expect(unlink(hist)).rejects.toThrow(/관리자·매니저/);
    await h.as(h.ids.admin);
    await unlink(hist);
  });

  it("수량이 부족 수량·남은 수량보다 많거나, 다른 품목이거나, 이미 모두 연결됐으면 거절된다", async () => {
    const other = await h.makeProduct({ name: "다른 품목" });
    const soi = await saleItem(await sale("2026-10-01", 30));
    const lot = await lotItem(await purchase("2026-11-12", 20));
    const otherLot = await lotItem(await purchase("2026-11-12", 100, 150, other));
    await h.as(h.ids.admin);
    await expect(link(soi, lot, 31)).rejects.toThrow(/부족 수량/);
    await expect(link(soi, lot, 25)).rejects.toThrow(/남은 수량|부족 수량/);
    await expect(link(soi, otherLot)).rejects.toThrow(/같은 품목/);
    await expect(link(soi, lot, 0)).rejects.toThrow(/0보다/);
    await link(soi, lot); // 20만 연결(입고분 전부)
    const lot2 = await lotItem(await purchase("2026-11-14", 100));
    await link(soi, lot2); // 나머지 10
    await expect(link(soi, lot2)).rejects.toThrow(/이미 모두 연결/);
  });

  it("마감일 이전 출고는 관리자만 연결할 수 있다", async () => {
    await h.db.exec(`update public.tenants set closing_date = '2026-10-31'`);
    const soi = await saleItem(await sale("2026-10-01", 30));
    const lot = await lotItem(await purchase("2026-11-12", 100));
    await h.db.exec(`insert into public.profiles (id, role) values ('00000000-0000-0000-0000-0000000000aa', 'manager')`);
    await h.db.exec(`insert into public.tenant_members (user_id, tenant_id) values ('00000000-0000-0000-0000-0000000000aa', '${h.ids.tenant}')`);
    await h.as("00000000-0000-0000-0000-0000000000aa");
    await expect(link(soi, lot)).rejects.toThrow(/마감일/);
    await h.as(h.ids.admin);
    await link(soi, lot);
  });

  it("연결된 입고분은 삭제할 수 없고, 출고를 지우면 입고분이 원상 복구된다", async () => {
    const s = await sale("2026-10-01", 30);
    const soi = await saleItem(s);
    const p = await purchase("2026-11-12", 100);
    const lot = await lotItem(p);
    await h.as(h.ids.admin);
    await link(soi, lot);
    await expect(h.db.query(`select public.delete_purchase_with_items($1, $2)`, [p, h.ids.admin])).rejects.toThrow();
    await h.db.query(`select public.delete_sale_with_items($1, $2)`, [s, h.ids.admin]);
    expect(await remaining(lot)).toBe(100);
    expect(await num(`select count(*)::text as v from public.fifo_link_history`)).toBe(0);
  });

  it("그 뒤 연결이 달라졌으면(출고 수정·삭제 등) 해제를 거절한다", async () => {
    const soi = await saleItem(await sale("2026-10-01", 30));
    const lot = await lotItem(await purchase("2026-11-12", 100));
    await h.as(h.ids.admin);
    const hist = (await link(soi, lot)).rows[0].id;
    await h.db.query(`select public.release_fifo_consumption($1)`, [soi]);
    await expect(unlink(hist)).rejects.toThrow(/해제할 수 없습니다/);
  });
});

// 무작위 순서(연결·일부 연결·해제·잘못된 요청)로 두들겨도 불변 규칙이 유지된다. 같은 시드는 같은 순서 — 실패하면 시드를 알려 준다.
// 더 깊게: FUZZ_SEEDS=40 FUZZ_STEPS=120 npx vitest run src/lib/db-tests/fifo-manual-link.test.ts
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

async function invariants(seed: number, step: number) {
  const tag = `seed=${seed} step=${step}`;
  const bad = await h.db.query(
    `select poi.id from public.purchase_order_items poi
     where poi.remaining_quantity <> poi.quantity - coalesce((select sum(fc.consumed_quantity) from public.fifo_consumptions fc where fc.purchase_order_item_id = poi.id), 0)`,
  );
  expect(bad.rows, `${tag} 입고분 남은수량 ≠ 수량−연결`).toHaveLength(0);
  const over = await h.db.query(
    `select soi.id from public.sales_order_items soi
     where coalesce((select sum(fc.consumed_quantity) from public.fifo_consumptions fc where fc.sales_order_item_id = soi.id), 0) > soi.quantity`,
  );
  expect(over.rows, `${tag} 연결 합계가 출고 수량 초과`).toHaveLength(0);
  const cost = await h.db.query(
    `select soi.id from public.sales_order_items soi
     where abs(soi.unit_cost - round((coalesce((select sum(fc.consumed_quantity*fc.consumed_unit_cost) from public.fifo_consumptions fc where fc.sales_order_item_id = soi.id),0)
        + greatest(soi.quantity - coalesce((select sum(fc.consumed_quantity) from public.fifo_consumptions fc where fc.sales_order_item_id = soi.id),0),0)
          * (select p.cost from public.products p where p.id = soi.product_id)) / soi.quantity, 2)) > 0.011`,
  );
  expect(cost.rows, `${tag} 출고 원가 ≠ 연결 원가+미연결×마스터 원가`).toHaveLength(0);
}

describe("무작위 연결·해제 (불변 규칙)", () => {
  const SEEDS = Number(process.env.FUZZ_SEEDS ?? 6);
  const STEPS = Number(process.env.FUZZ_STEPS ?? 30);
  for (let seed = 1; seed <= SEEDS; seed++) {
    it(`시드 ${seed}`, async () => {
      const r = rng(seed * 7919);
      const items: string[] = [];
      const lots: string[] = [];
      const hist: string[] = [];
      for (let i = 0; i < 4; i++) items.push(await saleItem(await sale(`2026-09-${String(1 + i * 3).padStart(2, "0")}`, 5 + Math.floor(r() * 40))));
      for (let i = 0; i < 4; i++) lots.push(await lotItem(await purchase(`2026-11-${String(20 + i).padStart(2, "0")}`, 10 + Math.floor(r() * 60), 120 + i * 20)));
      await h.as(h.ids.admin);
      const EXPECTED = /부족 수량|남은 수량|이미 모두|이미 해제|해제할 수 없|0보다|같은 품목/;
      for (let step = 1; step <= STEPS; step++) {
        const pick = r();
        try {
          if (pick < 0.55) {
            const q = r() < 0.5 ? null : 1 + Math.floor(r() * 25);
            const res = await link(items[Math.floor(r() * items.length)], lots[Math.floor(r() * lots.length)], q);
            hist.push(res.rows[0].id);
          } else if (hist.length) {
            await unlink(hist[Math.floor(r() * hist.length)]);
          }
        } catch (e) {
          expect(String((e as Error).message), `seed=${seed} step=${step} 예상 못 한 오류`).toMatch(EXPECTED);
        }
        await invariants(seed, step);
      }
    }, 120000);
  }
});

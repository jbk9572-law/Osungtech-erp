import { describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 재고 시간축 검사(정책 block)를 무작위 순서로 두들겨 본다 — 사람이 떠올린 시나리오만으로는 "예상 못 한 순서"의 구멍을 놓친다.
// 입고·판매·반품·수정·삭제·전표 날짜 변경·창고 이동을 섞고, 매 단계마다 아래 불변 규칙을 검사한다. 같은 시드는 같은 순서를 만든다(실패 시 시드와 작업 기록을 같이 보여 준다).
//
//  T1 어떤 품목·창고도 '오늘 이후' 예상 재고의 최저점이 0 미만이 되지 않는다(처음이 빈 회사에서 규칙을 지키며 만들었으므로)
//  T2 거절된 작업은 입출고 기록을 바꾸지 않는다(원자성 — 중간 상태가 남지 않는다)
//  T3 저장 재고(캐시) = 모든 날짜의 합(= 먼 미래의 예상 재고)
//  T4 '예상 못 한' 오류가 없다 — 거절은 업무 규칙(재고 부족·소진·삭제 불가)으로만 일어난다
// 더 깊게 돌리려면 FUZZ_SEEDS=40 FUZZ_STEPS=120 npx vitest run src/lib/db-tests/stock-timeline-fuzz.test.ts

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

const EXPECTED_ERRORS = [
  /재고가 모자랍니다/, // 새 시간축 검사
  /재고가 부족합니다/, // 기존 합계 가드
  /소진/, // 이미 출고에 쓰인 입고분은 수정·삭제 불가
  /삭제할 수 없|수정할 수 없|변경할 수 없/,
];

type Profile = { name: string; decimal: boolean; returns: boolean };
const PROFILES: Profile[] = [
  { name: "정수 수량", decimal: false, returns: false },
  { name: "소수 수량·반품(식품/소매 섞음)", decimal: true, returns: true },
];

async function run(seed: number, steps: number, profile: Profile) {
  const h: Harness = await createHarness();
  await h.enableStockGuard();
  await h.enableStockTimeline("block");
  const products = [await h.makeProduct({ name: "A", cost: 100 }), await h.makeProduct({ name: "B", cost: 60 })];
  const w2 = crypto.randomUUID();
  await h.db.query(`insert into public.warehouses (id) values ($1)`, [w2]);
  const warehouses = [h.ids.warehouse, w2];
  const TODAY = (await h.db.query<{ t: string }>(`select public.kst_today()::text as t`)).rows[0].t;
  const rand = rng(seed);
  const pick = (n: number) => Math.floor(rand() * n);
  const log: string[] = [];
  const purchases: string[] = [];
  const sales: string[] = [];
  const q = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => (await h.db.query<T>(sql, params)).rows;
  const dayOf = (n: number) => {
    const t = new Date(`${TODAY}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };
  const day = () => dayOf(pick(41) - 10); // 10일 전 ~ 30일 후
  const qtyOf = (max: number) => (profile.decimal ? (1 + pick(max * 4)) / 4 : 1 + pick(max));
  const lines = (max: number, kind: "purchase" | "sale") =>
    JSON.stringify(Array.from({ length: 1 + pick(2) }, () => ({ productId: products[pick(2)], quantity: qtyOf(max), ...(kind === "purchase" ? { unitCost: 100 } : { unitPrice: 300 }) })));
  const fail = (msg: string) => {
    throw new Error(`${msg}\n  seed=${seed}\n  최근 작업:\n    ${log.slice(-12).join("\n    ")}`);
  };

  const snapshot = async () =>
    JSON.stringify(await q(`select product_id, warehouse_id, type, quantity::text, transaction_date::text, reference from public.inventory_transactions order by id`));

  async function checkInvariants(after: string) {
    // T1: 품목·창고별 오늘 이후 최저점
    for (const product of products) {
      for (const wh of warehouses) {
        const [m] = await q<{ min_quantity: string; min_date: string }>(`select min_quantity::text, min_date::text from public.stock_timeline_min($1, false, $2, $3, $4)`, [h.ids.tenant, product, wh, TODAY]);
        if (Number(m.min_quantity) < 0) fail(`T1 오늘 이후 예상 재고가 음수(${after}): 품목 ${product.slice(0, 4)} 창고 ${wh.slice(0, 4)} → ${m.min_quantity} (${m.min_date})`);
        // T3: 캐시 = 모든 날짜의 합
        const [c] = await q<{ q: string | null }>(`select quantity::text as q from public.inventory where product_id = $1 and warehouse_id = $2`, [product, wh]);
        const [far] = await q<{ q: string }>(`select public.stock_projected_on($1, false, $2, $3, '2999-12-31')::text as q`, [h.ids.tenant, product, wh]);
        if (Math.abs(Number(c?.q ?? 0) - Number(far.q)) > 1e-9) fail(`T3 저장 재고(${c?.q ?? 0}) ≠ 날짜별 합계(${far.q}) (${after})`);
      }
    }
  }

  const ops: Record<string, () => Promise<void>> = {
    async createPurchase() {
      const id = (await q<{ id: string }>(`select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`, [h.ids.supplier, warehouses[pick(2)], day(), h.ids.staff, lines(80, "purchase")]))[0].id;
      purchases.push(id);
      log.push("매입 등록");
    },
    async createSale() {
      const id = (await q<{ id: string }>(`select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`, [h.ids.customer, warehouses[pick(2)], day(), h.ids.staff, lines(60, "sale")]))[0].id;
      sales.push(id);
      log.push("매출 등록");
    },
    async createReturn() {
      const id = (await q<{ id: string }>(`select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb, p_is_return => true) as id`, [h.ids.customer, warehouses[pick(2)], day(), h.ids.staff, lines(15, "sale")]))[0].id;
      sales.push(id);
      log.push("반품 등록");
    },
    async updateSale() {
      if (!sales.length) return;
      await q(`select public.update_sale_with_items(p_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_order_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`, [sales[pick(sales.length)], h.ids.customer, warehouses[pick(2)], day(), h.ids.staff, lines(60, "sale")]);
      log.push("매출 수정");
    },
    async updatePurchase() {
      if (!purchases.length) return;
      await q(`select public.update_purchase_with_items(p_id => $1, p_supplier_id => $2, p_warehouse_id => $3, p_purchase_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`, [purchases[pick(purchases.length)], h.ids.supplier, warehouses[pick(2)], day(), h.ids.staff, lines(80, "purchase")]);
      log.push("매입 수정");
    },
    async deleteSale() {
      if (!sales.length) return;
      const i = pick(sales.length);
      await q(`select public.delete_sale_with_items($1, $2)`, [sales[i], h.ids.staff]);
      log.push("매출 삭제");
      sales.splice(i, 1);
    },
    async deletePurchase() {
      if (!purchases.length) return;
      const i = pick(purchases.length);
      await q(`select public.delete_purchase_with_items($1, $2)`, [purchases[i], h.ids.staff]);
      log.push("매입 삭제");
      purchases.splice(i, 1);
    },
    async moveSaleDate() {
      if (!sales.length) return;
      await q(`update public.sales_orders set order_date = $2 where id = $1`, [sales[pick(sales.length)], day()]);
      log.push("매출 날짜 변경");
    },
    async movePurchaseDate() {
      if (!purchases.length) return;
      await q(`update public.purchase_orders set purchase_date = $2 where id = $1`, [purchases[pick(purchases.length)], day()]);
      log.push("매입 날짜 변경");
    },
    async transfer() {
      const from = warehouses[pick(2)];
      const to = from === warehouses[0] ? warehouses[1] : warehouses[0];
      const product = products[pick(2)];
      const qty = qtyOf(40);
      const date = day();
      const ref = `stock_transfer:${crypto.randomUUID()}`;
      await h.db.exec(`
        begin;
        insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date, reference, tenant_id) values ('${product}', '${from}', 'out', ${qty}, '${date}', '${ref}', '${h.ids.tenant}');
        insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date, reference, tenant_id) values ('${product}', '${to}', 'in', ${qty}, '${date}', '${ref}', '${h.ids.tenant}');
        commit;
      `).catch(async (e) => {
        await h.db.exec("rollback").catch(() => {});
        throw e;
      });
      log.push("창고 이동");
    },
  };
  const names = [
    "createPurchase", "createPurchase", "createPurchase", "createSale", "createSale", "createSale",
    "updateSale", "updatePurchase", "deleteSale", "deletePurchase", "moveSaleDate", "movePurchaseDate", "transfer",
    ...(profile.returns ? ["createReturn", "createReturn"] : []),
  ];

  let rejected = 0;
  let accepted = 0;
  const reasons = new Set<string>();
  for (let step = 0; step < steps; step++) {
    const name = names[pick(names.length)];
    const before = await snapshot();
    try {
      await ops[name]();
      accepted++;
    } catch (e) {
      const msg = (e as Error).message;
      rejected++;
      log.push(`${name} 거절: ${msg.slice(0, 70)}`);
      if (!EXPECTED_ERRORS.some((re) => re.test(msg))) fail(`T4 예상 못 한 오류(${name}): ${msg.slice(0, 200)}`);
      reasons.add(/모자랍니다/.test(msg) ? "시간축" : /부족/.test(msg) ? "합계" : "기타");
      if ((await snapshot()) !== before) fail(`T2 거절된 작업이 입출고 기록을 바꿈(${name})`);
    }
    await checkInvariants(`${step + 1}번째 ${name}`);
  }
  return { accepted, rejected, reasons: [...reasons] };
}

const SEEDS = Number(process.env.FUZZ_SEEDS ?? 6);
const STEPS = Number(process.env.FUZZ_STEPS ?? 40);

describe("재고 시간축 검사(block) 무작위 순서 검증", () => {
  for (const profile of PROFILES) {
    for (let k = 0; k < SEEDS; k++) {
      const seed = [1, 7, 42, 2026, 31337, 99, 123, 555, 8, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597, 2584, 4181][k % 21] + Math.floor(k / 21) * 1000;
      it(`[${profile.name}] 시드 ${seed}: ${STEPS}번 무작위 작업 뒤에도 불변 규칙이 유지된다`, async () => {
        const r = await run(seed, STEPS, profile);
        expect(r.accepted, "받아들여진 작업이 하나도 없어 시험이 헛돌았다").toBeGreaterThan(5);
      }, 300000);
    }
  }
});

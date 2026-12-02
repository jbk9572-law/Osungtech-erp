import { describe, expect, it } from "vitest";
import { createHarness } from "./pg-harness";
import { groupFuturePoints, projectedShortfall } from "../stock-timeline-preview";

// 화면 미리보기(projectedShortfall)와 DB 검사(정책 block)가 같은 결론을 내는지 무작위로 맞춰 본다 — 어긋나면 "경고는 없는데 저장이 거절" 또는 그 반대가 생긴다.
// 방식: 무작위 입고·판매를 규칙대로 쌓은 뒤, 새 판매(날짜·수량 무작위)를 (1) 미리보기로 계산하고 (2) 실제로 저장해 본다. 부족이면 DB 가 거절해야 하고, 아니면 저장돼야 한다.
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

describe("미리보기(화면) ↔ 시간축 검사(DB) 일치", () => {
  for (const seed of [3, 17, 91, 2024, 777]) {
    it(`시드 ${seed}: 판매 30건의 미리보기 결론과 저장 결과가 같다`, async () => {
      const h = await createHarness();
      await h.enableStockGuard();
      await h.enableStockTimeline("block");
      const product = await h.makeProduct({ name: "P", cost: 100 });
      const TODAY = (await h.db.query<{ t: string }>(`select public.kst_today()::text as t`)).rows[0].t;
      const dayOf = (n: number) => {
        const t = new Date(`${TODAY}T00:00:00Z`);
        t.setUTCDate(t.getUTCDate() + n);
        return t.toISOString().slice(0, 10);
      };
      const rand = rng(seed);
      const pick = (n: number) => Math.floor(rand() * n);
      const sale = (date: string, qty: number) =>
        h.db.query(`select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb)`, [
          h.ids.customer, h.ids.warehouse, date, h.ids.staff, JSON.stringify([{ productId: product, quantity: qty, unitPrice: 300 }]),
        ]);
      // 시작: 입고 몇 건(과거·미래 섞음)
      for (let i = 0; i < 4; i++) {
        await h.db.query(`select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb)`, [
          h.ids.supplier, h.ids.warehouse, dayOf(pick(40) - 10), h.ids.staff, JSON.stringify([{ productId: product, quantity: 20 + pick(80), unitCost: 100 }]),
        ]);
      }
      let agree = 0;
      for (let step = 0; step < 30; step++) {
        const date = dayOf(pick(50) - 10);
        const qty = 1 + pick(60);
        // 미리보기에 줄 자료: 저장 재고(모든 날짜)와 오늘 이후 순변화
        const inv = Number((await h.db.query<{ q: string }>(`select coalesce(sum(quantity),0)::text as q from public.inventory where product_id = $1 and warehouse_id = $2`, [product, h.ids.warehouse])).rows[0].q);
        const future = (await h.db.query<{ product_id: string; warehouse_id: string; type: string; quantity: string; transaction_date: string }>(
          `select product_id, warehouse_id, type, quantity::text, transaction_date::text from public.inventory_transactions where transaction_date > $1::date`, [TODAY])).rows;
        const points = groupFuturePoints(future)[product]?.[h.ids.warehouse] ?? [];
        const preview = projectedShortfall({ totalQty: inv, points, today: TODAY, date, qty });
        let saved = true;
        try {
          await sale(date, qty);
        } catch {
          saved = false;
        }
        expect(saved, `날짜 ${date} 수량 ${qty}: 미리보기=${JSON.stringify(preview)} 저장=${saved}`).toBe(preview === null);
        agree++;
      }
      expect(agree).toBe(30);
    }, 300000);
  }
});

import { describe, expect, it } from "vitest";
import { stockBreakdown, sumPendingByProduct } from "./pending-stock";

describe("예정 재고 계산", () => {
  it("미래 출고 30개: 창고 100 → 화면 재고 70, 실재고 100, 판매 가능 70", () => {
    const m = sumPendingByProduct([{ product_id: "a", type: "out", quantity: 30 }]);
    expect(stockBreakdown(70, m.get("a"))).toEqual({ onHand: 100, pendingIn: 0, pendingOut: 30, available: 70 });
  });
  it("예정 입고는 판매 가능에 넣지 않는다(보수적)", () => {
    const m = sumPendingByProduct([{ product_id: "a", type: "in", quantity: 200 }, { product_id: "a", type: "out", quantity: 50 }]);
    // 화면 재고 = 40(실재고) + 200 − 50 = 190
    expect(stockBreakdown(190, m.get("a"))).toEqual({ onHand: 40, pendingIn: 200, pendingOut: 50, available: -10 });
  });
  it("예정 기록이 없으면 그대로", () => {
    expect(stockBreakdown(55, undefined)).toEqual({ onHand: 55, pendingIn: 0, pendingOut: 0, available: 55 });
  });
});

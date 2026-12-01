import { describe, expect, it } from "vitest";
import { pendingGroupKey, stockBreakdown, sumPendingByProduct } from "./pending-stock";

const ID1 = "11111111-1111-1111-1111-111111111111";
const ID2 = "22222222-2222-2222-2222-222222222222";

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

  // 사용자가 겪은 사례: 입고만 있는데 "예정 출고 −1,500"과 판매 가능 −1,500이 보였다 — 미래 입고를 수정·삭제하면 남는 되돌림 기록(−)을 출고로 센 탓.
  it("미래 입고를 수정하면(원래 +1500, 되돌림 −1500, 새 +1500) 예정 입고 1500, 예정 출고 0", () => {
    const m = sumPendingByProduct([
      { product_id: "a", type: "in", quantity: 1500, reference: `purchase_order:${ID1}` },
      { product_id: "a", type: "adjustment", quantity: -1500, reference: `purchase_order_reversal:${ID1}` },
      { product_id: "a", type: "in", quantity: 1500, reference: `purchase_order:${ID1}` },
    ]);
    // 화면 재고 1500(실재고 0 + 예정 입고 1500) → 판매 가능은 0 (−1500이 아님)
    expect(stockBreakdown(1500, m.get("a"))).toEqual({ onHand: 0, pendingIn: 1500, pendingOut: 0, available: 0 });
  });
  it("미래 입고를 삭제하면 예정분이 사라진다", () => {
    const m = sumPendingByProduct([
      { product_id: "a", type: "in", quantity: 500, reference: `purchase_order:${ID1}` },
      { product_id: "a", type: "adjustment", quantity: -500, reference: `purchase_order_reversal:${ID1}` },
    ]);
    expect(m.get("a")).toBeUndefined();
  });
  it("수량만 줄여 수정하면 줄어든 만큼만 예정 입고", () => {
    const m = sumPendingByProduct([
      { product_id: "a", type: "in", quantity: 500, reference: `purchase_order:${ID1}` },
      { product_id: "a", type: "adjustment", quantity: -500, reference: `purchase_order_reversal:${ID1}` },
      { product_id: "a", type: "in", quantity: 400, reference: `purchase_order:${ID1}` },
    ]);
    expect(m.get("a")).toEqual({ pendingIn: 400, pendingOut: 0 });
  });
  it("미래 매출을 수정해도 순수 예정 출고만 남는다 (출고 30 → 되돌림 +30 → 출고 20)", () => {
    const m = sumPendingByProduct([
      { product_id: "a", type: "out", quantity: 30, reference: `sales_order:${ID2}` },
      { product_id: "a", type: "adjustment", quantity: 30, reference: `sales_order_reversal:${ID2}` },
      { product_id: "a", type: "out", quantity: 20, reference: `sales_order:${ID2}` },
    ]);
    expect(m.get("a")).toEqual({ pendingIn: 0, pendingOut: 20 });
  });
  it("서로 다른 전표는 합치지 않는다(입고 전표와 출고 전표는 각각 센다)", () => {
    const m = sumPendingByProduct([
      { product_id: "a", type: "in", quantity: 200, reference: `purchase_order:${ID1}` },
      { product_id: "a", type: "out", quantity: 50, reference: `sales_order:${ID2}` },
    ]);
    expect(m.get("a")).toEqual({ pendingIn: 200, pendingOut: 50 });
  });
  it("전표에 안 딸린 기록(수기조정·실사)은 한 줄씩 그대로", () => {
    const m = sumPendingByProduct([
      { product_id: "a", type: "adjustment", quantity: 10, reference: "재고조정" },
      { product_id: "a", type: "adjustment", quantity: -10, reference: "재고조정" },
    ]);
    expect(m.get("a")).toEqual({ pendingIn: 10, pendingOut: 10 });
  });
  it("묶음 키: 되돌림·취소는 원래 기록과 같은 키, 그 밖은 키 없음", () => {
    expect(pendingGroupKey(`purchase_order_reversal:${ID1}`)).toBe(`purchase_order:${ID1}`);
    expect(pendingGroupKey(`stock_loan_cancel:${ID1}`)).toBe(`stock_loan:${ID1}`);
    expect(pendingGroupKey("재고실사 2026-12-01")).toBeNull();
    expect(pendingGroupKey(null)).toBeNull();
  });
});

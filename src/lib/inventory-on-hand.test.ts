import { describe, expect, it } from "vitest";
import { onHandFor } from "./inventory-on-hand";

describe("실사 기준 수량(실재고)", () => {
  it("미래 날짜로 미리 입력한 입고분은 전산 재고에서 뺀다 — c0520: 장부 500, 12/8 입고 예정 500 → 실재고 0", () => {
    expect(onHandFor(500, { pendingIn: 500, pendingOut: 0 })).toEqual({ onHand: 0, pendingIn: 500, pendingOut: 0 });
  });
  it("미리 입력한 출고분은 되돌려 더한다", () => {
    expect(onHandFor(100, { pendingIn: 0, pendingOut: 30 }).onHand).toBe(130);
  });
  it("예정분이 없으면 장부 재고 그대로", () => {
    expect(onHandFor(250, undefined)).toEqual({ onHand: 250, pendingIn: 0, pendingOut: 0 });
  });
});

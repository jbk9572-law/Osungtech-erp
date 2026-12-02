import { describe, expect, it } from "vitest";
import { orderRowsForRestore } from "./backup-tables";

describe("복원 순서", () => {
  it("입출고 기록은 재고를 늘리는 것(입고·+조정)을 먼저, 줄이는 것(출고·−조정)을 나중에 넣고 같은 쪽끼리는 원래 순서를 지킨다", () => {
    const rows = [
      { id: "o1", type: "out", quantity: 5 },
      { id: "i1", type: "in", quantity: 10 },
      { id: "a1", type: "adjustment", quantity: -3 },
      { id: "a2", type: "adjustment", quantity: 2 },
      { id: "o2", type: "out", quantity: 1 },
      { id: "i2", type: "in", quantity: 4 },
    ];
    expect(orderRowsForRestore("inventory_transactions", rows).map((r) => r.id)).toEqual(["i1", "a2", "i2", "o1", "a1", "o2"]);
  });
  it("다른 테이블은 그대로 둔다", () => {
    const rows = [{ id: "b" }, { id: "a" }];
    expect(orderRowsForRestore("sales_orders", rows)).toBe(rows);
  });
});

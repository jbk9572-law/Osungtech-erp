import { describe, expect, it } from "vitest";
import { buildStockTrail, type TrailTx } from "./stock-trail";

let n = 0;
const tx = (date: string, type: TrailTx["type"], quantity: number, balanceAfter: number): TrailTx => ({
  id: `t${++n}`, date, createdAt: `${date}T00:00:0${n % 10}Z`, type, quantity, reference: null, balanceAfter,
});

describe("buildStockTrail — 그날 재고 계산 내역", () => {
  it("기록이 없으면 null 잔량과 안내", () => {
    const t = buildStockTrail([], "2026-10-01");
    expect(t.balanceOnSaleDate).toBeNull();
    expect(t.reasons[0]).toContain("기록이 없습니다");
  });
  it("첫 기록이 출고일보다 뒤 → 처음 재고를 입고로 안 잡은 경우", () => {
    const t = buildStockTrail([tx("2026-11-01", "in", 100, 100)], "2026-10-01");
    expect(t.balanceOnSaleDate).toBe(0);
    expect(t.reasons.join(" ")).toContain("첫 입출고 기록(11/1)이 출고일보다 뒤");
  });
  it("출고일 뒤 재고실사로 늘어남 → 실사 때문", () => {
    const t = buildStockTrail([tx("2026-09-01", "in", 10, 10), tx("2026-10-01", "out", 30, -20), tx("2026-11-20", "adjustment", 80, 60)], "2026-10-01");
    expect(t.balanceOnSaleDate).toBe(-20);
    expect(t.reasons.join(" ")).toContain("재고실사·조정으로 재고가 80만큼");
    expect(t.rows.map((r) => r.afterSale)).toEqual([false, false, true]);
  });
  it("출고일 뒤 입고(매입 늦게 등록) → 입고 때문", () => {
    const t = buildStockTrail([tx("2026-10-01", "out", 30, -30), tx("2026-12-01", "in", 100, 70)], "2026-10-01");
    expect(t.reasons.join(" ")).toContain("입고가 100만큼 등록됐습니다");
  });
  it("보여 줄 줄 수는 출고일 전 8줄·후 5줄로 제한하고 시간순", () => {
    const list: TrailTx[] = [];
    let bal = 0;
    for (let d = 1; d <= 12; d++) list.push(tx(`2026-09-${String(d).padStart(2, "0")}`, "in", 1, ++bal));
    for (let d = 1; d <= 9; d++) list.push(tx(`2026-11-${String(d).padStart(2, "0")}`, "in", 1, ++bal));
    const t = buildStockTrail(list, "2026-10-01");
    expect(t.rows.filter((r) => !r.afterSale)).toHaveLength(8);
    expect(t.rows.filter((r) => r.afterSale)).toHaveLength(5);
    expect(t.rows[0].date).toBe("2026-09-05");
  });
});

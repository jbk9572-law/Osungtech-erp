import { describe, expect, it } from "vitest";
import { recentTransfersByWarehouse, summarizeWarehouseStock } from "./warehouse-overview";

describe("창고 요약", () => {
  it("창고별 품목 수·총 수량: 수량 0인 품목은 보유로 세지 않고, 음수 재고도 합에 넣는다", () => {
    const r = summarizeWarehouseStock([
      { product_id: "a", warehouse_id: "w1", quantity: 10 },
      { product_id: "b", warehouse_id: "w1", quantity: 0 },
      { product_id: "a", warehouse_id: "w2", quantity: 5 },
      { product_id: "c", warehouse_id: "w2", quantity: -2 },
    ]);
    expect(r.byWarehouse.get("w1")).toEqual({ items: 1, qty: 10 });
    expect(r.byWarehouse.get("w2")).toEqual({ items: 2, qty: 3 });
    expect(r.distinctItems).toBe(2); // a, c — 같은 품목이 두 창고에 있어도 한 번
    expect(r.totalQty).toBe(13);
  });
  it("재고 기록이 없으면 빈 요약", () => {
    const r = summarizeWarehouseStock([]);
    expect(r.byWarehouse.size).toBe(0);
    expect(r.distinctItems).toBe(0);
  });
  it("창고별 최근 이동: 출발·도착 양쪽에 잡히고 최근순 limit 건", () => {
    const t = (id: string, date: string, fromId: string, toId: string) => ({ id, date, fromId, toId, fromName: fromId, toName: toId, qty: 1 });
    const m = recentTransfersByWarehouse([t("1", "2026-11-01", "w1", "w2"), t("2", "2026-12-01", "w2", "w1"), t("3", "2026-10-01", "w1", "w3"), t("4", "2026-09-01", "w1", "w2")], 2);
    expect(m.get("w1")!.map((x) => x.id)).toEqual(["2", "1"]);
    expect(m.get("w3")!.map((x) => x.id)).toEqual(["3"]);
  });
});

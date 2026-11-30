import { describe, expect, it } from "vitest";
import { filterDueFutureOrders } from "./due-future-orders";

describe("확인할 예정 전표", () => {
  const row = (orderDate: string, createdAt: string) => ({ kind: "sale" as const, id: orderDate, orderDate, createdAt });
  it("입력한 날보다 전표 날짜가 뒤이고 그 날짜가 오늘 이전인 것만", () => {
    const out = filterDueFutureOrders(
      [
        row("2026-11-25", "2026-11-20T01:00:00Z"), // 미리 입력, 날짜 지남 → 확인 대상
        row("2026-11-20", "2026-11-20T01:00:00Z"), // 당일 입력 → 아님
        row("2026-12-05", "2026-11-20T01:00:00Z"), // 아직 미래 → 아님
        row("2026-11-30", "2026-11-25T01:00:00Z"), // 오늘 도달 → 확인 대상
      ],
      "2026-11-30",
    );
    expect(out.map((r) => r.id)).toEqual(["2026-11-25", "2026-11-30"]);
  });
  it("입력 시각이 UTC 늦은 밤이어도 한국 날짜 기준으로 본다", () => {
    // 2026-11-24T16:00Z = 한국 11/25 01:00 → 입력한 날 11/25, 전표 날짜 11/25는 당일 입력
    expect(filterDueFutureOrders([row("2026-11-25", "2026-11-24T16:00:00Z")], "2026-11-30")).toEqual([]);
  });
});

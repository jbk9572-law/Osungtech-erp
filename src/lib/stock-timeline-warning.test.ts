import { describe, expect, it } from "vitest";
import { stockTimelineWarning } from "./stock-timeline-warning";

type Row = Record<string, unknown>;
// 필요한 만큼만 흉내 낸 조회 체인(select → eq → gte → order → limit / select → in)
function fakeClient(events: Row[] | null, products: Row[] = [], eventsError: unknown = null) {
  const chain = (rows: Row[] | null, error: unknown = null) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "order", "limit", "in"]) c[m] = () => c;
    c.then = (resolve: (v: unknown) => void) => resolve({ data: rows, error });
    return c;
  };
  return { from: (t: string) => (t === "stock_timeline_events" ? chain(events, eventsError) : chain(products)) } as never;
}

describe("stockTimelineWarning", () => {
  it("기록이 없으면 null", async () => {
    expect(await stockTimelineWarning(fakeClient([]), "sales_order:a")).toBeNull();
  });
  it("조회가 실패해도 null(저장 결과에 영향 없음)", async () => {
    expect(await stockTimelineWarning(fakeClient(null, [], { message: "x" }), "sales_order:a")).toBeNull();
  });
  it("품목 이름·날짜·가장 낮은 예상 재고를 안내 문구로 만든다", async () => {
    const msg = await stockTimelineWarning(
      fakeClient(
        [
          { product_id: "p1", min_quantity: "-20", min_date: "2026-12-10" },
          { product_id: "p1", min_quantity: "-60", min_date: "2026-12-05" },
        ],
        [{ id: "p1", name: "모조지" }],
      ),
      "sales_order:a",
    );
    expect(msg).toContain("모조지 (2026-12-05에 예상 재고 -60개)");
    expect(msg).toContain("저장은 되었습니다");
  });
  it("품목이 4개 이상이면 3개까지만 이름을 보여 주고 나머지는 개수로", async () => {
    const events = ["a", "b", "c", "d", "e"].map((id) => ({ product_id: id, min_quantity: "-1", min_date: "2026-12-05" }));
    const msg = await stockTimelineWarning(fakeClient(events, events.map((e) => ({ id: e.product_id, name: `품목${e.product_id}` }))), "sales_order:a");
    expect(msg).toContain("외 2개 품목");
  });
});

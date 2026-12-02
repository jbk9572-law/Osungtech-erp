import { describe, expect, it } from "vitest";
import { groupFuturePoints, projectedShortfall, shortfallAfterChanges } from "./stock-timeline-preview";

const TODAY = "2026-12-02";

describe("projectedShortfall — DB 시간축 검사와 같은 규칙", () => {
  it("미래 입고(12/30 +100)뿐인데 오늘 판매 60 → 60 부족, 오늘 날짜", () => {
    // 저장 재고 100(전부 미래 입고분), 오늘 재고 0
    const r = projectedShortfall({ totalQty: 100, points: [{ date: "2026-12-30", delta: 100 }], today: TODAY, date: TODAY, qty: 60 });
    expect(r).toEqual({ short: 60, date: TODAY });
  });
  it("입고 예정일 뒤의 판매는 괜찮다", () => {
    expect(projectedShortfall({ totalQty: 100, points: [{ date: "2026-12-10", delta: 100 }], today: TODAY, date: "2026-12-20", qty: 60 })).toBeNull();
  });
  it("입고 예정일 앞의 미래 판매는 부족", () => {
    expect(projectedShortfall({ totalQty: 100, points: [{ date: "2026-12-30", delta: 100 }], today: TODAY, date: "2026-12-20", qty: 60 })).toEqual({ short: 60, date: "2026-12-20" });
  });
  it("약속된 미래 판매가 있으면 그만큼 뺀다 — 합계로는 충분해도 시간축으로는 부족", () => {
    // 오늘 100, 12/12 판매 70 약속(−70), 12/22 입고 +200 → 저장 재고 230
    const points = [{ date: "2026-12-12", delta: -70 }, { date: "2026-12-22", delta: 200 }];
    expect(projectedShortfall({ totalQty: 230, points, today: TODAY, date: TODAY, qty: 40 })).toEqual({ short: 10, date: "2026-12-12" });
    expect(projectedShortfall({ totalQty: 230, points, today: TODAY, date: TODAY, qty: 30 })).toBeNull();
  });
  it("과거 날짜 판매는 오늘 이후만 본다(늦게 입력한 전표)", () => {
    expect(projectedShortfall({ totalQty: 40, points: [], today: TODAY, date: "2026-11-20", qty: 40 })).toBeNull();
    expect(projectedShortfall({ totalQty: 40, points: [], today: TODAY, date: "2026-11-20", qty: 50 })).toEqual({ short: 10, date: TODAY });
  });
  it("수정 화면: 원래 수량은 되돌려받은 셈 치고 계산한다", () => {
    // 오늘 재고 100에서 이미 60 판매 저장(남은 40). 이 전표를 90으로 고치면 100 − 90 = 10 남아 괜찮다.
    expect(projectedShortfall({ totalQty: 40, points: [], today: TODAY, date: TODAY, qty: 90, originalDate: TODAY, originalQty: 60 })).toBeNull();
    expect(projectedShortfall({ totalQty: 40, points: [], today: TODAY, date: TODAY, qty: 110, originalDate: TODAY, originalQty: 60 })).toEqual({ short: 10, date: TODAY });
  });
  it("수정 화면: 미래 날짜 판매(원래 기록이 미래 점에 들어 있음)도 원래 효과를 뺀다", () => {
    // 입고 12/10 +100, 판매 12/20 60(저장 재고 40). 같은 판매를 12/21로 옮겨도 괜찮고, 수량을 120으로 키우면 부족.
    const points = [{ date: "2026-12-10", delta: 100 }, { date: "2026-12-20", delta: -60 }];
    expect(projectedShortfall({ totalQty: 40, points, today: TODAY, date: "2026-12-21", qty: 60, originalDate: "2026-12-20", originalQty: 60 })).toBeNull();
    expect(projectedShortfall({ totalQty: 40, points, today: TODAY, date: "2026-12-20", qty: 120, originalDate: "2026-12-20", originalQty: 60 })).toEqual({ short: 20, date: "2026-12-20" });
  });
  it("수량 0 이하이거나 소수 수량도 정확히 센다", () => {
    expect(projectedShortfall({ totalQty: 0, points: [], today: TODAY, date: TODAY, qty: 0 })).toBeNull();
    expect(projectedShortfall({ totalQty: 0.3, points: [], today: TODAY, date: TODAY, qty: 0.3 })).toBeNull();
    expect(projectedShortfall({ totalQty: 0.25, points: [], today: TODAY, date: TODAY, qty: 0.5 })?.short).toBeCloseTo(0.25);
  });
});

describe("groupFuturePoints", () => {
  it("품목·창고·날짜별로 부호 있는 순변화를 묶고 0은 버린다", () => {
    const g = groupFuturePoints([
      { product_id: "p", warehouse_id: "w", type: "in", quantity: 100, transaction_date: "2026-12-10" },
      { product_id: "p", warehouse_id: "w", type: "out", quantity: 30, transaction_date: "2026-12-10" },
      { product_id: "p", warehouse_id: "w", type: "adjustment", quantity: -70, transaction_date: "2026-12-10" },
      { product_id: "p", warehouse_id: "w", type: "out", quantity: 5, transaction_date: "2026-12-05" },
    ]);
    expect(g.p.w).toEqual([{ date: "2026-12-05", delta: -5 }]); // 12/10 은 100 − 30 − 70 = 0 이라 사라진다
  });
});

describe("shortfallAfterChanges(일반형)", () => {
  it("기록을 줄이는 변경이 약속된 미래 판매를 부족하게 만들면 그 날짜와 부족 수량을 돌려준다", () => {
    // 오늘 끝 재고 100(입고 100, 오늘 날짜), 5일 뒤 판매 80 예정 → 오늘 입고 100을 40으로 줄이면 5일 뒤 40-80=-40
    const r = shortfallAfterChanges({ totalQty: 20, points: [{ date: "2026-01-06", delta: -80 }], today: "2026-01-01", changes: [{ date: "2026-01-01", delta: -60 }], from: "2026-01-01" });
    expect(r).toEqual({ short: 40, date: "2026-01-06" });
  });
  it("변경이 없거나 재고가 충분하면 null, 검사 시작일 이전의 부족은 보지 않는다", () => {
    expect(shortfallAfterChanges({ totalQty: 100, points: [], today: "2026-01-01", changes: [], from: "2026-01-01" })).toBeNull();
    expect(shortfallAfterChanges({ totalQty: 10, points: [{ date: "2026-01-03", delta: -50 }, { date: "2026-01-09", delta: 100 }], today: "2026-01-01", changes: [{ date: "2026-01-09", delta: -1 }], from: "2026-01-09" })).toBeNull();
  });
});

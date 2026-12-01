import { describe, expect, it } from "vitest";
import { groupOrderCorrections, type InventoryHistoryRow } from "./inventory-history-grouping";

function row(overrides: Partial<InventoryHistoryRow>): InventoryHistoryRow {
  return {
    id: "id",
    date: "2026-09-01",
    type: "out",
    signedQty: -10,
    partnerName: null,
    note: null,
    reference: null,
    href: null,
    balance: 0,
    authorName: null,
    lotNumber: null,
    ...overrides,
  };
}

describe("groupOrderCorrections", () => {
  it("무관한 전표들은 각각 그대로 단독 줄로 남는다", () => {
    const rows = [
      row({ id: "1", reference: "purchase_order:p1", signedQty: 20 }),
      row({ id: "2", reference: "sales_order:s1", signedQty: -10 }),
    ];
    const result = groupOrderCorrections(rows);
    expect(result).toHaveLength(2);
    expect(result[0].correctionNote).toBeNull();
    expect(result[1].correctionNote).toBeNull();
  });

  it("같은 매출 전표의 되돌림+재반영을 최신 줄 하나로 합친다", () => {
    const rows = [
      row({
        id: "orig",
        date: "2026-09-01",
        reference: "sales_order:abc",
        signedQty: -10,
        partnerName: "케이이티솔루션(주)",
        balance: 90,
      }),
      row({
        id: "unrelated",
        date: "2026-09-02",
        reference: "purchase_order:xyz",
        signedQty: 20,
        partnerName: "㈜신흥필터",
        balance: 110,
      }),
      row({
        id: "reversal",
        date: "2026-09-03",
        type: "adjustment",
        reference: "sales_order_reversal:abc",
        signedQty: 10,
        partnerName: null,
        balance: 120,
      }),
      row({
        id: "reissue",
        date: "2026-09-03",
        type: "out",
        reference: "sales_order:abc",
        signedQty: -8,
        partnerName: "케이이티솔루션(주)",
        balance: 112,
      }),
    ];

    const result = groupOrderCorrections(rows);

    // orig가 사라지고, unrelated는 그대로, reversal은 흡수되고 reissue 자리에 병합 결과가 남는다.
    expect(result.map((r) => r.id)).toEqual(["unrelated", "reissue"]);
    const merged = result[1];
    expect(merged.signedQty).toBe(-8);
    expect(merged.balance).toBe(112);
    expect(merged.partnerName).toBe("케이이티솔루션(주)");
    expect(merged.correctionNote).toBe("9/1 등록 시 10개 → 8개로 수정");
  });

  it("삭제(되돌림만 있고 재반영 없음)는 삭제됨 문구를 보여주고 최초 거래처를 이어받는다", () => {
    const rows = [
      row({
        id: "orig",
        date: "2026-08-20",
        reference: "purchase_order:del1",
        signedQty: 30,
        partnerName: "㈜대성상사",
      }),
      row({
        id: "reversal",
        date: "2026-08-25",
        type: "adjustment",
        reference: "purchase_order_reversal:del1",
        signedQty: -30,
        partnerName: null,
      }),
    ];

    const result = groupOrderCorrections(rows);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("reversal");
    expect(result[0].partnerName).toBe("㈜대성상사");
    expect(result[0].correctionNote).toBe("8/20 등록된 30개가 삭제됨");
  });

  it("매입 전표와 매출 전표는 ID가 우연히 같아도 절대 섞이지 않는다", () => {
    const rows = [
      row({ id: "1", reference: "sales_order:same-id", signedQty: -5 }),
      row({ id: "2", reference: "purchase_order:same-id", signedQty: 5 }),
    ];
    const result = groupOrderCorrections(rows);
    expect(result).toHaveLength(2);
  });

  it("같은 시각에 기록된 수정(되돌림이 재반영보다 뒤에 정렬돼도)은 삭제가 아니라 수정으로 보여 준다 — 12/8 입고 예정 사례", () => {
    const rows = [
      row({ id: "a", date: "2026-12-08", type: "in", reference: "purchase_order:p1", signedQty: 500, href: "/purchases/p1", balance: 500 }),
      row({ id: "b", date: "2026-12-08", type: "in", reference: "purchase_order:p1", signedQty: 500, href: "/purchases/p1", balance: 1000 }),
      row({ id: "c", date: "2026-12-08", type: "adjustment", reference: "purchase_order_reversal:p1", signedQty: -500, balance: 500 }),
    ];
    const result = groupOrderCorrections(rows);
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("in");
    expect(result[0].signedQty).toBe(500);
    expect(result[0].balance).toBe(500);
    expect(result[0].correctionNote).toContain("수정");
    expect(result[0].correctionNote).not.toContain("삭제");
  });

  it("삭제된 전표(입고 + 되돌림, 전표 연결 없음)는 삭제로 보인다", () => {
    const rows = [
      row({ id: "a", date: "2026-12-07", type: "in", reference: "purchase_order:p2", signedQty: 500, href: null, balance: 500 }),
      row({ id: "b", date: "2026-12-07", type: "adjustment", reference: "purchase_order_reversal:p2", signedQty: -500, balance: 0 }),
    ];
    const result = groupOrderCorrections(rows);
    expect(result).toHaveLength(1);
    expect(result[0].correctionNote).toContain("삭제");
    expect(result[0].balance).toBe(0);
  });
});

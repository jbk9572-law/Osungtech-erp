import { describe, expect, it } from "vitest";
import { isDeletedOrderRemnant, rowLinks, rowText, type RowInfo } from "./data-check-row-text";

const row = (p: Partial<RowInfo>): RowInfo => ({ key: "order_net", product_id: "p1", ref_id: "o1", label: "매입 #1", expected: null, actual: null, detail: null, ...p });

describe("데이터 점검 줄 문장·링크", () => {
  it("원가 층이 빈 입고분은 '기대/실제'가 아니라 입고·남은 수량 문장", () => {
    expect(rowText(row({ key: "fifo_layer_empty", expected: 5000, actual: 0 }))).toBe("입고 5,000개 · 남은 수량 0개 · 출고에 쓴 기록 없음");
  });
  it("삭제된 전표 줄은 남은 기록 합을 말하고 전표 링크가 없다(입출고내역만)", () => {
    const d = row({ label: "매입 (삭제된 전표)", detail: "삭제된 전표인데 입출고 기록이 남아 있습니다", actual: 100 });
    expect(isDeletedOrderRemnant(d)).toBe(true);
    expect(rowText(d)).toContain("100개 남아 있습니다");
    expect(rowLinks(d).map((l) => l.label)).toEqual(["입출고내역"]);
  });
  it("살아 있는 전표는 전표 보기 + 입출고내역 둘 다", () => {
    const d = row({ label: "매출 #7", detail: "전표 수량과 입출고 기록 합계가 다릅니다", expected: 10, actual: 7 });
    expect(rowLinks(d)).toEqual([{ href: "/sales/o1", label: "전표 보기" }, { href: "/inventory/item/p1", label: "입출고내역" }]);
    expect(rowText(d)).toBe("전표는 입고(반품) 10개인데, 입출고 기록을 모두 더하면 7개입니다");
  });
  it("출고 전표의 기록 합이 0이면 마이너스 숫자 대신 '출고 75개 · 반영 안 된 상태' 문장", () => {
    const d = row({ label: "매출 #9", detail: "전표 수량과 입출고 기록 합계가 다릅니다", expected: -75, actual: 0 });
    expect(rowText(d)).toBe("전표는 출고 75개인데, 입출고 기록을 모두 더하면 0개입니다 — 기록이 서로 상쇄돼 재고에 반영이 안 된 상태일 수 있습니다");
  });
  it("숫자 의미가 없는 항목은 설명 문장 그대로", () => {
    expect(rowText(row({ key: "cost_zero", detail: "원가 0원", expected: 1, actual: 0 }))).toBe("원가 0원");
  });
  it("세금계산서 줄은 입출고내역 링크를 만들지 않는다", () => {
    expect(rowLinks(row({ key: "invoice_total", product_id: null }))).toEqual([]);
  });
});

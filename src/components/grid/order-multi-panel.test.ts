import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OrderMultiPanel } from "@/components/grid/order-multi-panel";
import type { OrderDetailSelection } from "@/components/grid/order-detail-panel";

const item = (supplyAmount: number, taxAmount: number, productLabel = "Micro Filter") => ({
  productLabel, spec: "1㎛", lotNumber: null, remark: null, quantity: 10, unit: "EA", unitPrice: 100, supplyAmount, taxAmount,
});
const sel = (docNo: number, label: string, items: ReturnType<typeof item>[], isReturn = false): OrderDetailSelection => ({
  label, docNo, dateLabel: "26.12.17", items, isReturn,
});
const html = (selections: OrderDetailSelection[], open = true) =>
  renderToStaticMarkup(createElement(OrderMultiPanel, { selections, priceLabel: "공급가", open, onToggle: () => {}, onClear: () => {} }));

describe("OrderMultiPanel — 체크한 여러 전표 합산", () => {
  it("선택한 전표 전체의 공급가·세액·합계를 낸다", () => {
    const h = html([sel(7698, "A사", [item(1_200_000, 120_000)]), sel(7697, "A사", [item(210_000, 21_000), item(190_000, 19_000, "Rainbow")])]);
    expect(h).toContain("선택 2건");
    expect(h).toContain("1,600,000");
    expect(h).toContain("160,000");
    expect(h).toContain("1,760,000");
    expect(h).toContain("7698");
    expect(h).toContain("Rainbow");
  });
  it("반품 전표는 합계에서 빼고, 거래처가 다르면 곳 수로 적는다", () => {
    const h = html([sel(1, "A사", [item(1000, 100)]), sel(2, "B사", [item(400, 40)], true)]);
    expect(h).toContain("거래처 2곳");
    expect(h).toContain("600"); // 공급가 1000 - 400
    expect(h).toContain("660"); // 합계 1100 - 440
  });
  it("접으면 머리줄에 합계만 남는다", () => {
    const h = html([sel(1, "A사", [item(1000, 100)]), sel(2, "A사", [item(500, 50)])], false);
    expect(h).toContain("is-collapsed");
    expect(h).toContain("1,650");
    expect(h).not.toContain("<table");
  });
});

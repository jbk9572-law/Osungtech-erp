import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OrderRowStockCell, OrderRowStockHint } from "./order-row-stock-hint";

const base = { originalQty: 0, unit: "EA", isReturn: false, basePackageQty: 100 as number | null, packageType: null };
const html = (el: ReactElement) => renderToStaticMarkup(el);
const text = (el: ReactElement) => html(el).replace(/<[^>]+>/g, "");
const cell = (o: Partial<typeof base> & { stock: number; quantity: number; totalQty: number }) => h(OrderRowStockCell, { ...base, ...o });

describe("재고 → 출고 후 칸", () => {
  it("현재 재고와 출고 후 수량을 각각, 박스 수까지 보여 준다", () => {
    const t = text(cell({ stock: 500, quantity: 200, totalQty: 200 }));
    expect(t).toContain("현재 재고 500EA(5박스)");
    expect(t).toContain("출고 후 300EA(3박스)");
  });
  it("부족하면 빨간 부족 표시 + 음수 수량", () => {
    const el = cell({ stock: 100, quantity: 300, totalQty: 300 });
    expect(html(el)).toContain("erp-stock-pair-danger");
    expect(text(el)).toContain("출고 후 -200EA(-2박스) · 부족");
  });
  it("포장수량이 없는 품목은 박스 표시가 없다", () => {
    const t = text(cell({ basePackageQty: null, stock: 500, quantity: 20, totalQty: 20 }));
    expect(t).toContain("출고 후 480EA");
    expect(t).not.toContain("박스");
  });
  it("같은 품목 여러 줄은 합계로 판단하고, 수정 중인 전표가 이미 뺀 수량은 되돌려 계산한다", () => {
    const t = text(cell({ stock: 300, originalQty: 200, quantity: 100, totalQty: 500 }));
    expect(t).toContain("현재 재고 500EA");
    expect(t).toContain("출고 후 0EA");
  });
  it("반품은 입고 후 수량", () => {
    const t = text(cell({ isReturn: true, stock: 500, quantity: 100, totalQty: 100 }));
    expect(t).toContain("입고 후 600EA(6박스)");
  });
  it("안내문(계산식)에도 박스 수가 붙는다", () => {
    const t = text(h(OrderRowStockHint, { ...base, stock: 500, quantity: 200, totalQty: 200 }));
    expect(t).toContain("재고 500EA(5박스) - 출고 200EA(2박스) = 300EA(3박스)");
  });
});

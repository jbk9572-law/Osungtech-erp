import { describe, expect, it } from "vitest";
import { previewCost } from "@/components/grid/shortfall-list-a";

// 화면의 "원가 A → B" 미리보기는 DB 함수(recompute_sale_item_cost)와 같은 결과여야 한다 — 값은 db-tests/fifo-manual-link.test.ts 의 기대값과 같다.
describe("입고 전 출고 연결 원가 미리보기", () => {
  it("전부 연결하면 입고분 단가가 된다", () => {
    expect(previewCost({ unitCost: 100, quantity: 30, productCost: 100 }, 30, 150)).toBe(150);
  });
  it("일부만 연결하면 연결분은 입고 단가, 나머지는 품목 원가로 섞인다", () => {
    expect(previewCost({ unitCost: 100, quantity: 30, productCost: 100 }, 10, 150)).toBe(116.67);
  });
  it("이어서 나머지를 연결하면 가중평균이 된다(10×150 + 20×180) ÷ 30 = 170", () => {
    const afterFirst = previewCost({ unitCost: 100, quantity: 30, productCost: 100 }, 10, 150);
    expect(previewCost({ unitCost: afterFirst, quantity: 30, productCost: 100 }, 20, 180)).toBe(170);
  });
  it("입고 단가가 더 싸면 원가가 내려간다", () => {
    expect(previewCost({ unitCost: 100, quantity: 10, productCost: 100 }, 10, 80)).toBe(80);
  });
  it("수량이 0이면 원가를 그대로 둔다", () => {
    expect(previewCost({ unitCost: 100, quantity: 0, productCost: 100 }, 0, 150)).toBe(100);
  });
});

import { describe, expect, it } from "vitest";
import { MAX_PRICE_CHANGES, validatePriceChanges } from "./party-price-batch";

describe("단가 변경 저장 전 검증", () => {
  it("정상 값", () => {
    expect(validatePriceChanges([{ productId: "p", partyId: "a", price: 1000, date: null }, { productId: "p", partyId: "b", price: 0, date: "2026-12-31" }])).toBeNull();
  });
  it("빈 목록·너무 많은 줄·잘못된 모양", () => {
    expect(validatePriceChanges([])).toMatch(/없습니다/);
    expect(validatePriceChanges("x")).toMatch(/없습니다/);
    expect(validatePriceChanges(Array.from({ length: MAX_PRICE_CHANGES + 1 }, (_, i) => ({ productId: "p", partyId: `p${i}`, price: 1, date: null })))).toMatch(/줄까지/);
    expect(validatePriceChanges([null])).toMatch(/잘못/);
  });
  it("음수·NaN·무한대·범위 초과 단가 거절", () => {
    for (const price of [-1, NaN, Infinity, 1e12]) expect(validatePriceChanges([{ productId: "p", partyId: "a", price, date: null }])).toMatch(/단가/);
  });
  it("공급처에는 기본 판매가 줄이 없고, 같은 거래처라도 적용일이 다르면 다른 줄", () => {
    expect(validatePriceChanges([{ productId: "p", partyId: null, price: 1, date: null }], "supplier")).toMatch(/기본 판매가/);
    expect(validatePriceChanges([{ productId: "p", partyId: "a", price: 1, date: null }, { productId: "p", partyId: "a", price: 2, date: "2030-01-01" }])).toBeNull();
    expect(validatePriceChanges([{ productId: "p", partyId: "a", price: 1, date: null, expected: -1 }])).toMatch(/잘못/);
  });
  it("중복 거래처·잘못된 날짜 형식 거절", () => {
    expect(validatePriceChanges([{ productId: "p", partyId: "a", price: 1, date: null }, { productId: "p", partyId: "a", price: 2, date: null }])).toMatch(/두 번/);
    expect(validatePriceChanges([{ productId: "p", partyId: "a", price: 1, date: "12/31" }])).toMatch(/형식/);
  });
});

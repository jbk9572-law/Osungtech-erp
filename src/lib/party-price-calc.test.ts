import { describe, expect, it } from "vitest";
import { applyBulkOp, changePercent, formatPercent, parsePriceInput } from "./party-price-calc";

describe("단가 입력·일괄 계산", () => {
  it("입력 문자열", () => {
    expect(parsePriceInput("1,234.5")).toBe(1234.5);
    expect(parsePriceInput("")).toBeNull();
    expect(parsePriceInput("-5")).toBeNull();
    expect(parsePriceInput("abc")).toBeNull();
    expect(parsePriceInput("0")).toBe(0);
  });
  it("퍼센트·정액·고정", () => {
    expect(applyBulkOp(56500, 61500, "percent", 5)).toBe(59325);
    expect(applyBulkOp(60000, 61500, "percent", -10)).toBe(54000);
    expect(applyBulkOp(1000, null, "amount", 250.555)).toBe(1250.56);
    expect(applyBulkOp(1000, null, "amount", -5000)).toBe(0); // 음수 단가 방지
    expect(applyBulkOp(1000, null, "set", 777)).toBe(777);
  });
  it("현재 단가가 없으면 기본가를 기준으로, 둘 다 없으면 계산 불가", () => {
    expect(applyBulkOp(null, 61500, "percent", 10)).toBe(67650);
    expect(applyBulkOp(null, null, "percent", 10)).toBeNull();
    expect(applyBulkOp(null, null, "set", 500)).toBe(500);
  });
  it("반올림 단위: 1원·10원·100원, 소수 둘째 자리", () => {
    expect(applyBulkOp(73500, null, "percent", 5, 10)).toBe(77180); // 77175 → 10원 단위
    expect(applyBulkOp(1234, null, "percent", 0, 100)).toBe(1200);
    expect(applyBulkOp(1250, null, "amount", 49, 100)).toBe(1300);
    expect(applyBulkOp(99.4, null, "percent", 0, 1)).toBe(99);
    expect(applyBulkOp(10, null, "amount", -5000, 10)).toBe(0);
    expect(applyBulkOp(1.25, null, "percent", 10, 0)).toBe(1.38);
  });
  it("소수 단가(식품·kg)도 유지", () => {
    expect(applyBulkOp(1.25, null, "percent", 10)).toBe(1.38);
  });
  it("변동률 표시", () => {
    expect(changePercent(61500, 56500)).toBe(-8.1);
    expect(changePercent(0, 5)).toBeNull();
    expect(changePercent(null, 5)).toBeNull();
    expect(formatPercent(-8.1)).toBe("−8.1%");
    expect(formatPercent(3.3)).toBe("+3.3%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(null)).toBe("");
  });
});

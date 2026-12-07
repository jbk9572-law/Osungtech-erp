import { describe, expect, it } from "vitest";
import { orderTotalWithVat } from "./ar-ap";
import { calcOrderVat, calcVat } from "./tax";

describe("orderTotalWithVat — 미수금·미지급금에 잡히는 전표 금액(줄별 부가세)", () => {
  it("과세는 공급가액 + 줄마다 10%(원 단위 반올림)를 더한 값", () => {
    expect(orderTotalWithVat([1000], "과세")).toBe(1100);
    expect(orderTotalWithVat([1005], "과세")).toBe(1106); // 100.5 → 101
  });
  it("줄별 계산: 105원 줄 3개 → 세액 33원(합계 315원에 한 번 곱한 32원이 아니다)", () => {
    expect(calcOrderVat([105, 105, 105], "과세")).toBe(33);
    expect(orderTotalWithVat([105, 105, 105], "과세")).toBe(348);
  });
  it("면세·영세·미지정은 공급가액 그대로", () => {
    expect(orderTotalWithVat([1000], "면세")).toBe(1000);
    expect(orderTotalWithVat([1000], "영세")).toBe(1000);
    expect(orderTotalWithVat([1000], null)).toBe(1000);
  });
  it("빈 전표는 0, 반품(음수 줄)은 부호만 뒤집힌 같은 세액", () => {
    expect(orderTotalWithVat([], "과세")).toBe(0);
    expect(calcOrderVat([-105, -105, -105], "과세")).toBe(-33);
  });
  it("임의의 줄 구성에서도 세액 = 줄별 calcVat의 합", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let n = 0; n < 200; n++) {
      const lines = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => Math.round(rnd() * 100000) / 4);
      expect(calcOrderVat(lines, "과세")).toBe(lines.reduce((s, a) => s + calcVat(a), 0));
    }
  });
});

import { describe, expect, it } from "vitest";
import { lineDirection, linePercent, matchesDirection, summarizeHistory } from "@/lib/party-price-history-calc";

const l = (oldPrice: number | null, newPrice: number) => ({ oldPrice, newPrice });

describe("단가 변경 이력 계산", () => {
  it("방향: 올랐다·내렸다·같다·처음 등록", () => {
    expect(lineDirection(l(2000, 2200))).toBe("up");
    expect(lineDirection(l(2000, 1900))).toBe("down");
    expect(lineDirection(l(2000, 2000))).toBe("same");
    expect(lineDirection(l(null, 2000))).toBe("new");
  });
  it("인상률은 소수 첫째 자리, 이전 단가가 없거나 0이면 없음", () => {
    expect(linePercent(l(2000, 2200))).toBe(10);
    expect(linePercent(l(3800, 3990))).toBe(5);
    expect(linePercent(l(null, 100))).toBeNull();
    expect(linePercent(l(0, 100))).toBeNull();
  });
  it("인상/인하 필터에서 처음 등록·변동 없음은 빠진다", () => {
    const rows = [l(100, 110), l(100, 90), l(null, 50), l(100, 100)];
    expect(rows.filter((r) => matchesDirection(r, "up"))).toHaveLength(1);
    expect(rows.filter((r) => matchesDirection(r, "down"))).toHaveLength(1);
    expect(rows.filter((r) => matchesDirection(r, "all"))).toHaveLength(4);
  });
  it("요약: 줄 수와 인상 줄의 평균 인상률", () => {
    const s = summarizeHistory([l(2000, 2200), l(3800, 3990), l(1850, 1700), l(null, 10)]);
    expect(s).toEqual({ total: 4, up: 2, down: 1, avgUpPercent: 7.5 });
    expect(summarizeHistory([]).avgUpPercent).toBeNull();
  });
});

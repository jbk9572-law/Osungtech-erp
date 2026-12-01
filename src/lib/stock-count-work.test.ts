import { describe, expect, it } from "vitest";
import { filterCountRows, isLargeCountDiff, parseCountDraft, parseCountInput, summarizeCount } from "./stock-count-work";

const rows = [
  { productId: "a", sku: "A1", name: "필터 A", spec: "1㎛", systemQuantity: 100, categoryName: "필터" },
  { productId: "b", sku: "B1", name: "하우징", spec: null, systemQuantity: 12, categoryName: "기타" },
  { productId: "c", sku: "C1", name: "필터 C", spec: null, systemQuantity: 0, categoryName: "필터" },
];

describe("재고 실사 작업 규칙", () => {
  it("큰 오차: 20% 이상이면서 5개 이상", () => {
    expect(isLargeCountDiff(90, 60)).toBe(true);
    expect(isLargeCountDiff(100, 92)).toBe(false); // 8%
    expect(isLargeCountDiff(3, 1)).toBe(false); // 67%지만 2개 차이
    expect(isLargeCountDiff(0, 7)).toBe(true); // 전산 0인데 7개 발견
    expect(isLargeCountDiff(50, 50)).toBe(false);
  });
  it("입력 글자: 빈 칸은 입력 안 함, 0은 0개로 셈, 식·콤마 허용, 음수·글자는 거부", () => {
    expect(parseCountInput("")).toBeNull();
    expect(parseCountInput("  ")).toBeNull();
    expect(parseCountInput("0")).toBe(0);
    expect(parseCountInput("1,200")).toBe(1200);
    expect(parseCountInput("=10+5")).toBe(15);
    expect(parseCountInput("12*3")).toBe(36);
    expect(parseCountInput("2.5")).toBe(2.5);
    expect(parseCountInput("-3")).toBe("invalid");
    expect(parseCountInput("abc")).toBe("invalid");
  });
  it("탭: 입력 안 함 / 입력함 / 차이 있음 — 0으로 센 품목은 '입력함'이다", () => {
    const entered: Record<string, number> = { a: 92, b: 12, c: 0 };
    const ids = (tab: "all" | "untouched" | "entered" | "diff", e: Record<string, number> = entered) => filterCountRows(rows, e, { tab, category: "", keyword: "" }).map((r) => r.productId);
    expect(ids("all")).toEqual(["a", "b", "c"]);
    expect(ids("entered")).toEqual(["a", "b", "c"]);
    expect(ids("diff")).toEqual(["a"]); // b는 같고 c(0=0)도 같다
    expect(ids("untouched", { a: 1 })).toEqual(["b", "c"]);
  });
  it("분류·검색어는 탭과 함께 걸린다", () => {
    expect(filterCountRows(rows, {}, { tab: "all", category: "필터", keyword: "" }).map((r) => r.productId)).toEqual(["a", "c"]);
    expect(filterCountRows(rows, {}, { tab: "all", category: "", keyword: "1㎛" }).map((r) => r.productId)).toEqual(["a"]);
    expect(filterCountRows(rows, {}, { tab: "all", category: "", keyword: "b1" }).map((r) => r.productId)).toEqual(["b"]);
  });
  it("요약: 입력·안 센·차이·큰 오차·순 증감", () => {
    expect(summarizeCount(rows, { a: 60, b: 12 })).toEqual({ total: 3, entered: 2, untouched: 1, diff: 1, large: 1, net: -40 });
    expect(summarizeCount(rows, {})).toEqual({ total: 3, entered: 0, untouched: 3, diff: 0, large: 0, net: 0 });
  });
  it("임시 저장 복원: 없는 품목·잘못된 수량은 버리고, 깨진 글은 무시한다", () => {
    const ok = new Set(["a", "b"]);
    const json = JSON.stringify({ v: 1, savedAt: "2026-12-02T05:10:00Z", note: "정기", entered: { a: 5, zzz: 9, b: -1 } });
    expect(parseCountDraft(json, ok)).toEqual({ v: 1, savedAt: "2026-12-02T05:10:00Z", note: "정기", entered: { a: 5 } });
    expect(parseCountDraft("{깨짐", ok)).toBeNull();
    expect(parseCountDraft(null, ok)).toBeNull();
    expect(parseCountDraft(JSON.stringify({ v: 1, savedAt: "x", note: "", entered: { zzz: 1 } }), ok)).toBeNull();
  });
});

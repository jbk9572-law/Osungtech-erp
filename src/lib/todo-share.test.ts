import { describe, expect, it } from "vitest";
import { shareModelText, shareTotals } from "./share-model";
import { buildTodoShareModel } from "./todo-share";

describe("할일 공유 재료", () => {
  const rows = [
    { id: "1", date: "2026-12-03", party: "(주)신일베이스", done: false, items: [{ name: "KD240BI", spec: "R3", lot: "", quantity: 100, unit: "KG" }, { name: "KD238VA", spec: "R3", lot: "", quantity: 50, unit: "KG" }] },
    { id: "2", date: "2026-12-01", party: "(주)신일베이스", done: false, items: [{ name: "KD240BI", spec: "R3", lot: "", quantity: 20, unit: "KG" }] },
    { id: "3", date: "2026-11-20", party: "(주)한솔", done: true, items: [{ name: "X", spec: "", lot: "", quantity: 1, unit: "EA" }] },
    { id: "4", date: "", party: "빈 할일", done: false, items: [] },
  ];
  it("품목 없는 할일은 빼고, 끝난 할일은 처음에 체크 해제, 날짜 오름차순", () => {
    const m = buildTodoShareModel(rows, "2026-11-30");
    expect(m.entries.map((e) => [e.date, e.include])).toEqual([["2026-11-20", false], ["2026-12-01", true], ["2026-12-03", true]]);
  });
  it("글은 거래처 → 날짜·품목·수량, 합계는 체크된 것만", () => {
    const m = buildTodoShareModel(rows, "2026-11-30");
    expect(shareModelText(m)).toBe(["(주)신일베이스", "  12/1 (화) KD240BI R3 : 20 KG", "  12/3 (목) KD240BI R3 : 100 KG", "  12/3 (목) KD238VA R3 : 50 KG"].join("\n"));
    expect(shareTotals(m).qtyLabel).toBe("170 KG");
  });
});

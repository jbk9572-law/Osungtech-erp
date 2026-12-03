import { describe, expect, it } from "vitest";
import { compareByListOrder, isDateAscending, needsFullLoad, parseListOrder } from "./list-order";

const rows = [
  { date: "2026-12-02", partyName: "다나상사" },
  { date: "2026-12-01", partyName: "가나상사" },
  { date: "2026-12-03", partyName: "가나상사" },
  { date: "2026-12-01", partyName: null },
];
const sorted = (o: Parameters<typeof compareByListOrder>[0]) => [...rows].sort(compareByListOrder(o, (r) => r)).map((r) => `${r.partyName ?? "-"}${r.date.slice(8)}`);

describe("목록 보기 순서", () => {
  it("모르는 값은 기본(최신순)", () => {
    expect(parseListOrder(undefined)).toBe("date_desc");
    expect(parseListOrder("zzz")).toBe("date_desc");
    expect(parseListOrder("party_asc")).toBe("party_asc");
  });
  it("날짜 오래된 순 / 최신순", () => {
    expect(sorted("date_desc")).toEqual(["가나상사03", "다나상사02", "가나상사01", "-01"]);
    expect(sorted("date_asc")[0]).toMatch(/01$/);
    expect(sorted("date_asc").at(-1)).toBe("가나상사03");
  });
  it("거래처 가나다순: 같은 거래처 안에서는 최신 날짜가 위, 이름 없는 줄은 맨 앞", () => {
    expect(sorted("party_asc")).toEqual(["-01", "가나상사03", "가나상사01", "다나상사02"]);
    expect(sorted("party_desc")).toEqual(["다나상사02", "가나상사03", "가나상사01", "-01"]);
  });
  it("쿼리 방식 판정", () => {
    expect(isDateAscending("date_asc")).toBe(true);
    expect(needsFullLoad("party_desc")).toBe(true);
    expect(needsFullLoad("date_desc")).toBe(false);
  });
});

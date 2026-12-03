import { describe, expect, it } from "vitest";
import { parsePasteDate, parsePricePaste } from "./party-price-paste";

const parties = [{ id: "1", name: "(주)타이거일렉" }, { id: "2", name: "가나상사" }, { id: "3", name: "동명 상사" }, { id: "4", name: "동명  상사" }, { id: "5", name: "Daehan Filter" }];

describe("엑셀 붙여넣기 읽기", () => {
  it("탭 구분 + 제목줄 건너뛰기 + 쉼표 단가", () => {
    const r = parsePricePaste("거래처\t단가\n(주)타이거일렉\t56,500\n가나상사\t58500.5", parties);
    expect(r.issues).toEqual([]);
    expect(r.matches.map((m) => [m.partyId, m.price])).toEqual([["1", 56500], ["2", 58500.5]]);
  });
  it("공백·대소문자·전각 차이를 무시한 이름 일치", () => {
    expect(parsePricePaste("  daehan   filter \t100", parties).matches[0].partyId).toBe("5");
  });
  it("없는 이름·잘못된 단가·같은 이름 여러 곳은 문제 줄로 보고(반영 안 함)", () => {
    const r = parsePricePaste("없는곳\t100\n가나상사\tabc\n동명 상사\t100", parties);
    expect(r.matches).toEqual([]);
    expect(r.issues.map((i) => i.reason)).toEqual([expect.stringContaining("일치하는 곳이 없습니다"), expect.stringContaining("숫자"), expect.stringContaining("구분할 수 없습니다")]);
  });
  it("적용일 열: 여러 표기 인정, 잘못된 날짜는 문제 줄", () => {
    expect(parsePasteDate("2026. 12. 1.")).toBe("2026-12-01");
    expect(parsePasteDate("2026/2/28")).toBe("2026-02-28");
    expect(parsePasteDate("2026-02-30")).toBeNull();
    expect(parsePasteDate("12/01")).toBeNull();
    const r = parsePricePaste("가나상사\t100\t2026.12.01\n(주)타이거일렉\t200\t내일", parties);
    expect(r.matches[0].date).toBe("2026-12-01");
    expect(r.issues).toHaveLength(1);
  });
  it("같은 거래처가 두 번이면 뒤 줄 값 + 주의 안내", () => {
    const r = parsePricePaste("가나상사\t100\n가나상사\t200", parties);
    expect(r.matches).toEqual([expect.objectContaining({ partyId: "2", price: 200 })]);
    expect(r.issues[0].reason).toContain("주의");
  });
  it("빈 줄 무시·윈도 줄바꿈·한도 초과", () => {
    expect(parsePricePaste("\r\n가나상사\t1\r\n\r\n", parties).matches).toHaveLength(1);
    const many = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `n${i}` }));
    const r = parsePricePaste(many.map((p) => `${p.name}\t1`).join("\n"), many, 2);
    expect(r.matches).toEqual([]);
    expect(r.issues[0].reason).toContain("까지");
  });
});

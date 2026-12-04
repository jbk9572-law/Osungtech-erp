import { describe, expect, it } from "vitest";
import { parsePasteDate, parsePricePaste, type PasteContext } from "./party-price-paste";

const PROD = { id: "pr1", name: "아트지 150g" };
const parties = [{ id: "1", name: "(주)타이거일렉" }, { id: "2", name: "가나상사" }, { id: "3", name: "동명 상사" }, { id: "4", name: "동명  상사" }, { id: "5", name: "Daehan Filter" }];

const ctx = (extra: Partial<PasteContext> = {}): PasteContext => ({ layout: "party", parties, fixedProduct: PROD, ...extra });

describe("엑셀 붙여넣기 읽기", () => {
  it("탭 구분 + 제목줄 건너뛰기 + 쉼표 단가", () => {
    const r = parsePricePaste("거래처\t단가\n(주)타이거일렉\t56,500\n가나상사\t58500.5", ctx());
    expect(r.issues).toEqual([]);
    expect(r.matches.map((m) => [m.partyId, m.price])).toEqual([["1", 56500], ["2", 58500.5]]);
  });
  it("공백·대소문자·전각 차이를 무시한 이름 일치", () => {
    expect(parsePricePaste("  daehan   filter \t100", ctx()).matches[0].partyId).toBe("5");
  });
  it("없는 이름·잘못된 단가·같은 이름 여러 곳은 문제 줄로 보고(반영 안 함)", () => {
    const r = parsePricePaste("없는곳\t100\n가나상사\tabc\n동명 상사\t100", ctx());
    expect(r.matches).toEqual([]);
    expect(r.issues.map((i) => i.reason)).toEqual([expect.stringContaining("일치하는 곳이 없습니다"), expect.stringContaining("숫자"), expect.stringContaining("구분할 수 없습니다")]);
  });
  it("적용일 열: 여러 표기 인정, 잘못된 날짜는 문제 줄", () => {
    expect(parsePasteDate("2026. 12. 1.")).toBe("2026-12-01");
    expect(parsePasteDate("2026/2/28")).toBe("2026-02-28");
    expect(parsePasteDate("2026-02-30")).toBeNull();
    expect(parsePasteDate("12/01")).toBeNull();
    const r = parsePricePaste("가나상사\t100\t2026.12.01\n(주)타이거일렉\t200\t내일", ctx());
    expect(r.matches[0].date).toBe("2026-12-01");
    expect(r.issues).toHaveLength(1);
  });
  it("같은 거래처가 두 번이면 뒤 줄 값 + 주의 안내", () => {
    const r = parsePricePaste("가나상사\t100\n가나상사\t200", ctx());
    expect(r.matches).toEqual([expect.objectContaining({ partyId: "2", price: 200 })]);
    expect(r.issues[0].reason).toContain("주의");
  });
  it("빈 줄 무시·윈도 줄바꿈·한도 초과", () => {
    expect(parsePricePaste("\r\n가나상사\t1\r\n\r\n", ctx()).matches).toHaveLength(1);
    const many = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `n${i}` }));
    const r = parsePricePaste(many.map((p) => `${p.name}\t1`).join("\n"), ctx({ parties: many }), 2);
    expect(r.matches).toEqual([]);
    expect(r.issues[0].reason).toContain("까지");
  });

  it("여러 품목 일괄: 품목(코드·이름) ⇥ 거래처 ⇥ 단가 ⇥ 적용일", () => {
    const products = [{ id: "a", name: "아트지 150g", sku: "MC-1003" }, { id: "b", name: "스노우지 120g", sku: "MC-1004" }, { id: "c1", name: "같은이름" }, { id: "c2", name: "같은이름" }];
    const c: PasteContext = { layout: "product-party", parties, products };
    const r = parsePricePaste("품목\t거래처\t단가\nMC-1003\t가나상사\t58,500\t2026-12-01\n스노우지 120g\t(주)타이거일렉\t100\n없는품목\t가나상사\t1\n같은이름\t가나상사\t1\nMC-1004\t없는곳\t1", c);
    expect(r.matches.map((m) => [m.productId, m.partyId, m.price, m.date])).toEqual([["a", "2", 58500, "2026-12-01"], ["b", "1", 100, null]]);
    expect(r.issues.map((i) => i.reason).join("|")).toMatch(/품목 이름·코드와 일치.*구분할 수 없습니다.*등록된 이름과 일치/);
  });
  it("한 거래처 일괄: 품목 ⇥ 단가", () => {
    const products = [{ id: "a", name: "아트지 150g", sku: "MC-1003" }];
    const r = parsePricePaste("MC-1003\t1,234.5\n아트지 150g\t2000", { layout: "product", products, fixedParty: { id: "9", name: "가나상사" } });
    expect(r.matches).toEqual([expect.objectContaining({ productId: "a", partyId: "9", price: 2000 })]); // 같은 품목 두 번 → 뒤 줄
    expect(r.issues[0].reason).toContain("주의");
  });
  it("후보에 없는 선택 밖 품목은 문제 줄", () => {
    const r = parsePricePaste("스노우지\t가나상사\t1", { layout: "product-party", parties, products: [{ id: "a", name: "아트지 150g" }] });
    expect(r.matches).toEqual([]);
    expect(r.issues).toHaveLength(1);
  });
});

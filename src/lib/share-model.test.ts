import { describe, expect, it } from "vitest";
import { dateBandLabel, dateShortLabel, parseListDate, sortShareEntries, isDateHead, isPartyHead, parseAmount, roleOfLabel, shareTotals, type ShareModel } from "./share-model";

describe("목록 날짜 읽기(YY.MM.DD · 이월 딱지)", () => {
  it("모던 YY.MM.DD 와 클래식 4자리 년도를 둘 다 읽는다", () => {
    expect(parseListDate("26.11.18")).toEqual({ y: 2026, mo: 11, d: 18 });
    expect(parseListDate("2026. 11. 18.")).toEqual({ y: 2026, mo: 11, d: 18 });
    expect(parseListDate("11.16 이월")).toBeNull();
  });
  it("라벨: 요일을 붙이고, 이월 딱지가 붙은 칸은 이월을 띄어 쓴다", () => {
    expect(dateShortLabel("26.11.30")).toBe("11/30 (월)");
    expect(dateShortLabel("26.11.30이월")).toBe("11/30 (월) 이월");
    expect(dateBandLabel("26.11.16")).toBe("11월 16일 (월)");
  });
  it("순서: 이월 줄이 맨 위, 그 아래는 오래된 날짜부터 (YY.MM.DD 도 같은 순서)", () => {
    const sorted = sortShareEntries([{ date: "26.11.25" }, { date: "26.11.30이월" }, { date: "26.11.18" }]);
    expect(sorted.map((e) => e.date)).toEqual(["26.11.30이월", "26.11.18", "26.11.25"]);
  });
});

describe("공유 이미지 재료", () => {
  it("날짜 띠: 요일을 붙이고, 읽을 수 없는 형식은 그대로", () => {
    expect(dateBandLabel("2026. 11. 16.")).toBe("11월 16일 (월)");
    expect(dateBandLabel("11.16 이월")).toBe("11.16 이월");
  });
  it("열 이름 → 품목 항목(품명·규격·수량·단가·금액·세액·비고)", () => {
    expect(roleOfLabel("품목명 / 적요")).toBe("name");
    expect(roleOfLabel("공급가")).toBe("price");
    expect(roleOfLabel("공급가액")).toBe("amount");
    expect(roleOfLabel("전표번호")).toBeNull();
    expect(roleOfLabel("출고처")).toBeNull();
  });
  it("금액 읽기", () => {
    expect(parseAmount("7,591,100")).toBe(7591100);
    expect(parseAmount("-")).toBeNull();
  });
  it("합계는 포함된 전표·품목만, 수량은 단위별로", () => {
    const item = (q: string, a: string, include = true) => ({ name: "x", spec: "", lot: "", qty: q, price: "", amount: a, tax: "", remark: "", include });
    const model: ShareModel = {
      title: "t",
      today: "2026.11.25",
      roles: ["name", "qty", "amount"],
      recognized: true,
      entries: [
        { date: "", party: "A", docNo: "", extras: [], include: true, items: [item("225 ROLL", "6,367,500"), item("532 KG", "1,223,600"), item("9 KG", "100", false)] },
        { date: "", party: "B", docNo: "", extras: [], include: false, items: [item("1 EA", "1,000")] },
        { date: "", party: "C", docNo: "", extras: [], include: true, items: [item("100 KG", "230,000")] },
      ],
    };
    const t = shareTotals(model);
    expect(t.count).toBe(2);
    expect(t.amount).toBe(7821100);
    expect(t.qtyLabel).toBe("225 ROLL · 632 KG");
  });
  it("금액 열을 고르지 않았으면 합계 금액을 만들지 않는다", () => {
    const m: ShareModel = { title: "t", today: "", roles: ["name", "qty"], entries: [], recognized: true };
    expect(shareTotals(m).amount).toBeNull();
  });
  it("매입 목록의 '매입일자'도 날짜 열로, '거래처코드'·'공급처코드'는 거래처 열이 아니다", () => {
    expect(isDateHead("거래일자")).toBe(true);
    expect(isDateHead("매입일자")).toBe(true);
    expect(isPartyHead("출고처")).toBe(true);
    expect(isPartyHead("공급처")).toBe(true);
    expect(isPartyHead("거래처코드")).toBe(false);
    expect(isPartyHead("공급처코드")).toBe(false);
  });
  it("한 칸에 단위가 섞여 있어도(이월 줄 '225 ROLL · 532 KG') 단위별로 합친다", () => {
    const item = (q: string) => ({ name: "x", spec: "", lot: "", qty: q, price: "", amount: "", tax: "", remark: "", include: true });
    const m: ShareModel = { title: "t", today: "", roles: ["name", "qty"], recognized: true, entries: [{ date: "", party: "A", docNo: "", extras: [], include: true, items: [item("225 ROLL · 532 KG"), item("100 KG")] }] };
    expect(shareTotals(m).qtyLabel).toBe("225 ROLL · 632 KG");
  });
  it("반품 수량('반품 100 EA')은 수량 합계에서 빠진다", () => {
    const item = (q: string) => ({ name: "x", spec: "", lot: "", qty: q, price: "", amount: "", tax: "", remark: "", include: true });
    const m: ShareModel = { title: "t", today: "", roles: ["name", "qty"], recognized: true, entries: [{ date: "", party: "A", docNo: "", extras: [], include: true, items: [item("100 EA"), item("100 EA"), item("반품 100 EA")] }] };
    expect(shareTotals(m).qtyLabel).toBe("100 EA");
  });
  it("반품(−금액)은 합계에서 빠진다", () => {
    const item = (a: string) => ({ name: "x", spec: "", lot: "", qty: "", price: "", amount: a, tax: "", remark: "", include: true });
    const m: ShareModel = { title: "t", today: "", roles: ["name", "amount"], recognized: true, entries: [{ date: "", party: "A", docNo: "", extras: [], include: true, items: [item("1,000"), item("-300")] }] };
    expect(shareTotals(m).amount).toBe(700);
  });
});

describe("공유 이미지 같은 품명 묶기 (groupRowsByName)", () => {
  const item = (name: string, spec: string): import("@/lib/share-model").ShareItem => ({ name, spec, lot: "", qty: "1 EA", price: "", amount: "", tax: "", remark: "", include: true });
  const kinds = (rows: import("@/lib/share-model").ShareRow[]) => rows.map((r) => (r.kind === "head" ? `H:${r.name}` : `${r.kind === "sub" ? "S" : "-"}:${r.it.spec}`));

  it("입력 순서상 이어진 같은 품명 2줄 이상은 품명 한 번 + 규격 줄들로 묶는다", async () => {
    const { groupRowsByName } = await import("@/lib/share-model");
    const rows = groupRowsByName([item("P.P", "250"), item("P.P", "125"), item("P.P", "0.5"), item("SMC", "750"), item("SMC", "500")]);
    expect(kinds(rows)).toEqual(["H:P.P", "S:250", "S:125", "S:0.5", "H:SMC", "S:750", "S:500"]);
  });

  it("중간에 다른 품명이 끼면 입력 순서를 지키려고 묶지 않는다", async () => {
    const { groupRowsByName } = await import("@/lib/share-model");
    const rows = groupRowsByName([item("P.P", "250"), item("SMC", "750"), item("P.P", "125")]);
    expect(kinds(rows)).toEqual(["-:250", "-:750", "-:125"]);
  });

  it("품명이 비었거나 '-'이면 묶지 않고, 한 줄짜리는 그대로 둔다", async () => {
    const { groupRowsByName } = await import("@/lib/share-model");
    expect(kinds(groupRowsByName([item("", "a"), item("", "b"), item("-", "c"), item("-", "d")]))).toEqual(["-:a", "-:b", "-:c", "-:d"]);
    expect(kinds(groupRowsByName([item("X", "1")]))).toEqual(["-:1"]);
    expect(groupRowsByName([])).toEqual([]);
  });
});

describe("공유 이미지 전표 순서 (sortShareEntries)", () => {
  it("이월이 맨 위, 그 아래는 날짜 오름차순(오래된 것 먼저), 같은 날짜는 고른 순서 유지", async () => {
    const { sortShareEntries } = await import("@/lib/share-model");
    const e = (date: string, n: string) => ({ date, n });
    const out = sortShareEntries([e("2026. 11. 3.", "a"), e("2026. 11. 25.", "b"), e("10.28이월", "c"), e("2026. 11. 3.", "d"), e("2026. 11. 19.", "f")]);
    expect(out.map((x) => x.n)).toEqual(["c", "a", "d", "f", "b"]);
  });
});

describe("공유 이미지 묶기 (groupShareByParty)", () => {
  const item = (name: string, spec: string, lot: string, qty: string) => ({ name, spec, lot, qty, price: "", amount: "", tax: "", remark: "", include: true });
  const entry = (date: string, party: string, it: ReturnType<typeof item>) => ({ date, party, docNo: "", extras: [], include: true, items: [it] });

  it("거래처 → 품명·규격·LOT이 같으면 한 묶음, LOT이 다르면 따로", async () => {
    const { groupShareByParty } = await import("@/lib/share-model");
    const parties = groupShareByParty(
      [
        entry("10.28이월", "A", item("KD240BI", "R3", "260602F", "100 KG")),
        entry("2026. 11. 3.", "A", item("KD240BI", "R3", "260602F", "50 KG")),
        entry("2026. 11. 10.", "A", item("KD240BI", "R3", "260811D", "30 KG")),
        entry("2026. 11. 30.", "B", item("KD240BI", "R3", "260999X", "20 KG")),
      ],
      ["name", "spec", "lot", "qty"],
    );
    expect(parties.map((p) => p.party)).toEqual(["A", "B"]);
    expect(parties[0].groups.map((g) => g.lines.length)).toEqual([2, 1]);
    expect(parties[1].groups[0].lines).toHaveLength(1);
  });

  it("드래그하지 않은 LOT 열은 묶는 기준에서 뺀다", async () => {
    const { groupShareByParty } = await import("@/lib/share-model");
    const parties = groupShareByParty(
      [entry("2026. 11. 3.", "A", item("X", "R3", "L1", "1 EA")), entry("2026. 11. 4.", "A", item("X", "R3", "L2", "1 EA"))],
      ["name", "spec", "qty"],
    );
    expect(parties[0].groups).toHaveLength(1);
  });

  it("같은 거래처·같은 품명이면 규격이 달라도 한 묶음 — 규격은 줄마다(묶음 머리 규격은 비움), 규격이 모두 같으면 머리에 규격", async () => {
    const { groupShareByParty, shareModelText } = await import("@/lib/share-model");
    const roles = ["name", "spec", "qty"] as const;
    const mixed = [
      entry("2026. 11. 10.", "A", item("Micro Filter", "1µm * 500mm", "", "75 EA")),
      entry("2026. 11. 10.", "A", item("Micro Filter", "100µm * 500mm", "", "375 EA")),
      entry("2026. 11. 16.", "A", item("Micro Filter", "100µm * 250mm", "", "50 EA")),
    ];
    const parties = groupShareByParty(mixed, roles);
    expect(parties[0].groups).toHaveLength(1);
    expect(parties[0].groups[0].lines).toHaveLength(3);
    expect(parties[0].groups[0].spec).toBe("");
    const text = shareModelText({ title: "t", today: "", roles: [...roles], recognized: true, entries: mixed });
    expect(text).toContain("Micro Filter 1µm * 500mm : 75 EA");
    expect(text).toContain("Micro Filter 100µm * 250mm : 50 EA");
    const same = groupShareByParty([entry("2026. 11. 3.", "A", item("X", "R3", "", "1 EA")), entry("2026. 11. 4.", "A", item("X", "R3", "", "2 EA"))], roles);
    expect(same[0].groups[0].spec).toBe("R3");
  });

  it("묶음 소계는 반품을 뺀다", async () => {
    const { sumQtyLabel } = await import("@/lib/share-model");
    expect(sumQtyLabel(["50 KG", "50 KG", "반품 20 KG"])).toBe("80 KG");
  });
});


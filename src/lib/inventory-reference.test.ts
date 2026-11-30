import { describe, expect, it } from "vitest";
import { describeOrderRef, kindOfPlainTx, type Parsed } from "./inventory-reference";

const fmt = (iso: string) => (iso.startsWith("2026-11-27") ? "11/27" : "?");
const sale = (suffix = ""): Parsed => ({ kind: "sales_order", id: "x", suffix });
const buy = (suffix = ""): Parsed => ({ kind: "purchase_order", id: "y", suffix });

describe("재고 기록 구분·설명 (공용)", () => {
  it("삭제된 매출의 되돌림: 삭제한 날·사람·거래처·전표번호를 감사 로그 정보로 설명한다", () => {
    const d = describeOrderRef(sale("_reversal"), undefined, { docNo: 4924, party: "에이플랜트", deletedAt: "2026-11-27T05:32:00Z", deletedBy: "김준법" }, fmt);
    expect(d).toEqual({ kind: "sale_cancel", party: "에이플랜트", detail: "11/27 김준법 삭제 · 에이플랜트 · 전표 4924" });
  });
  it("전표가 아직 있으면(수정) 되돌림은 '수정으로 이전 내용 취소'", () => {
    const d = describeOrderRef(buy("_reversal"), { docNo: 4302, party: "에스엔에스필텍" }, undefined, fmt);
    expect(d.kind).toBe("purchase_cancel");
    expect(d.detail).toBe("매입 수정으로 이전 내용 취소 · 에스엔에스필텍 · 전표 4302");
  });
  it("삭제된 전표의 원래 기록: 원래 전표 · 삭제 정보로 설명한다", () => {
    const d = describeOrderRef(sale(), undefined, { docNo: 4924, party: "에이플랜트", deletedAt: "2026-11-27T05:32:00Z", deletedBy: null }, fmt);
    expect(d).toEqual({ kind: "sale", party: "에이플랜트", detail: "원래 전표 · 11/27 삭제 · 에이플랜트 · 전표 4924" });
  });
  it("감사 로그에도 없는 삭제 전표는 '삭제된 전표'로만 설명한다", () => {
    expect(describeOrderRef(sale(), undefined, undefined, fmt).detail).toBe("원래 전표 · 삭제된 전표");
    expect(describeOrderRef(sale("_reversal"), undefined, undefined, fmt).detail).toBe("매출 삭제로 취소");
  });
  it("살아 있는 전표의 평범한 기록은 설명이 필요 없다", () => {
    expect(describeOrderRef(sale(), { docNo: 1, party: "A" }, undefined, fmt)).toEqual({ kind: "sale", party: "A", detail: null });
  });
  it("참조 없는 기록의 구분은 입출고 종류로", () => {
    expect([kindOfPlainTx("in"), kindOfPlainTx("out"), kindOfPlainTx("adjustment")]).toEqual(["in", "out", "adjust"]);
  });
});

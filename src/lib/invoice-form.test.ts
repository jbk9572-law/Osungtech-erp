import { describe, expect, it } from "vitest";
import { availableInvoiceForms, invoiceFormOptionGroup, invoiceFormParam, resolveInvoiceForm } from "./invoice-form";

// 클래식 테마는 삭제됐다(migration 299) — 옛 값(classic-light)·빈 값은 모던으로 본다. 클래식 때 쓰던 인쇄 서식은 migration 299가 회사별 목록(allowedForms)으로 고정해 둔다.
const OSUNG_MODERN = { theme: "grid-modern", slug: "osungtech" };
const OTHER_MODERN = { theme: "grid-modern", slug: "acme" };
const OLD_CLASSIC_VALUE = { theme: "classic-light", slug: "acme" };
const OSUNG_PINNED = { theme: "grid-modern", slug: "osungtech", allowedForms: ["B", "A"] }; // migration 299가 옮긴 오성테크

describe("availableInvoiceForms — 회사마다 보이는 서식이 다르다", () => {
  it("엘보닉스 A·B형이 선택지(엔택스는 안 보임)", () => {
    expect(availableInvoiceForms(OTHER_MODERN)).toEqual(["N", "NB"]);
  });
  it("옛 클래식 값·빈 값도 모던과 같다(인쇄가 막히지 않는다)", () => {
    expect(availableInvoiceForms(OLD_CLASSIC_VALUE)).toEqual(["N", "NB"]);
    expect(availableInvoiceForms({ theme: null, slug: null })).toEqual(["N", "NB"]);
  });
  it("오성테크는 엘보닉스까지 4개", () => {
    expect(availableInvoiceForms(OSUNG_MODERN)).toEqual(["N", "NB", "B", "A"]);
  });
});

describe("resolveInvoiceForm", () => {
  it("지정이 없으면 기본은 엘보닉스 A형", () => {
    expect(resolveInvoiceForm(undefined, OSUNG_MODERN)).toBe("N");
    expect(resolveInvoiceForm(undefined, OTHER_MODERN)).toBe("N");
    expect(resolveInvoiceForm(undefined, OLD_CLASSIC_VALUE)).toBe("N");
  });
  it("클래식 때 엔택스 서식을 쓰던 오성테크는 목록이 고정돼 기본이 그대로 엔택스 B형", () => {
    expect(resolveInvoiceForm(undefined, OSUNG_PINNED)).toBe("B");
    expect(resolveInvoiceForm("n", OSUNG_PINNED)).toBe("B"); // 엘보닉스형은 안 나온다
    expect(resolveInvoiceForm("a", OSUNG_PINNED)).toBe("A");
  });
  it("직접 고른 값은 그 회사가 쓸 수 있을 때만 따른다", () => {
    expect(resolveInvoiceForm("a", OSUNG_MODERN)).toBe("A");
    expect(resolveInvoiceForm("nb", OTHER_MODERN)).toBe("NB");
    expect(resolveInvoiceForm("a", OTHER_MODERN)).toBe("N"); // 주소를 직접 쳐도 다른 회사는 엔택스 서식이 안 나온다
  });
  it("알 수 없는 값은 기본", () => {
    expect(resolveInvoiceForm("x", OTHER_MODERN)).toBe("N");
    expect(resolveInvoiceForm("", OSUNG_PINNED)).toBe("B");
  });
});

describe("invoiceFormOptionGroup", () => {
  it("서식 → 주소값", () => {
    expect(invoiceFormParam("N")).toBe("n");
    expect(invoiceFormParam("NB")).toBe("nb");
    expect(invoiceFormParam("A")).toBe("a");
    expect(invoiceFormParam("B")).toBe("b");
  });
  it("일반 회사는 엘보닉스 A·B형만", () => {
    expect(invoiceFormOptionGroup("N", OTHER_MODERN)?.options.map((o) => o.label)).toEqual(["엘보닉스 A형", "엘보닉스 B형"]);
  });
  it("오성테크 모던은 이름이 붙은 4개", () => {
    const g = invoiceFormOptionGroup("N", OSUNG_MODERN);
    expect(g?.options.map((o) => `${o.value}:${o.label}`)).toEqual(["n:엘보닉스 A형", "nb:엘보닉스 B형", "b:엔택스 B형", "a:엔택스 A형"]);
    expect(g?.current).toBe("n");
  });
  it("고정된 오성테크는 엔택스 둘 (고를 게 둘 이상이라 줄이 나온다)", () => {
    expect(invoiceFormOptionGroup("B", OSUNG_PINNED)?.options.map((o) => o.label)).toEqual(["엔택스 B형", "엔택스 A형"]);
  });
});

describe("플랫폼 관리자가 지정한 서식(allowedForms)", () => {
  it("지정하면 그 목록만(선택지 순서로) — 테마·회사와 무관", () => {
    expect(availableInvoiceForms({ ...OTHER_MODERN, allowedForms: ["A", "N"] })).toEqual(["N", "A"]);
    expect(availableInvoiceForms({ ...OSUNG_MODERN, allowedForms: ["B"] })).toEqual(["B"]);
  });
  it("미지정(null)·빈 목록·알 수 없는 값뿐이면 기존 규칙", () => {
    expect(availableInvoiceForms({ ...OTHER_MODERN, allowedForms: null })).toEqual(["N", "NB"]);
    expect(availableInvoiceForms({ ...OTHER_MODERN, allowedForms: [] })).toEqual(["N", "NB"]);
    expect(availableInvoiceForms({ ...OSUNG_MODERN, allowedForms: ["zzz"] })).toEqual(["N", "NB", "B", "A"]);
  });
  it("하나만 지정하면 선택 줄이 숨고, 주소로 다른 서식을 쳐도 따라가지 않는다", () => {
    const scope = { ...OSUNG_MODERN, allowedForms: ["B"] };
    expect(invoiceFormOptionGroup("B", scope)).toBeNull();
    expect(resolveInvoiceForm("n", scope)).toBe("B");
    expect(resolveInvoiceForm(undefined, scope)).toBe("B");
  });
});

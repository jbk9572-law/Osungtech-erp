import { describe, expect, it } from "vitest";
import { buildSaleItemsPayload } from "@/lib/sale-items-payload";
import { parseOrderItems } from "@/lib/order-items-input";

const row = (o: Partial<Parameters<typeof buildSaleItemsPayload>[0][number]>) => ({ productId: "", customName: "", manualSpec: false, spec: "", quantity: 1, unitPrice: 100, remark: "", lotNumber: "", ...o });

describe("매출 품목 전송 모양", () => {
  it("품목 있는 줄은 구분·원가를 항상 비우고, 직접입력 줄만 구분·원가를 보낸다", () => {
    const out = buildSaleItemsPayload([row({ productId: "p1", kindId: "k1", customCost: 5 }), row({ customName: " 배송비 ", kindId: "k1", customCost: 8000 }), row({ customName: "작업", kindId: null, customCost: null })]);
    expect(out[0]).toMatchObject({ productId: "p1", kindId: null, customCost: null });
    expect(out[1]).toMatchObject({ productId: null, customName: "배송비", kindId: "k1", customCost: 8000 });
    expect(out[2]).toMatchObject({ kindId: null, customCost: null });
  });
  it("서버 검증은 구분 id·원가를 통과시키고, 음수·문자 원가는 거절한다", () => {
    const ok = parseOrderItems(JSON.stringify(buildSaleItemsPayload([row({ customName: "배송비", kindId: "k1", customCost: 8000 })])), { allowCustom: true });
    expect(ok).toHaveLength(1);
    expect(parseOrderItems(JSON.stringify([{ customName: "A", quantity: 1, unitPrice: 1, customCost: -1 }]), { allowCustom: true })).toBeNull();
    expect(parseOrderItems(JSON.stringify([{ customName: "A", quantity: 1, unitPrice: 1, customCost: "5" }]), { allowCustom: true })).toBeNull();
    expect(parseOrderItems(JSON.stringify([{ customName: "A", quantity: 1, unitPrice: 1, kindId: 5 }]), { allowCustom: true })).toBeNull();
  });
});

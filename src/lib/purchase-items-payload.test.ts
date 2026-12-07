import { describe, expect, it } from "vitest";
import { buildPurchaseItemsPayload } from "@/lib/purchase-items-payload";
import { parseOrderItems } from "@/lib/order-items-input";

const row = (o: Partial<Parameters<typeof buildPurchaseItemsPayload>[0][number]>) => ({ productId: "", customName: "", manualSpec: false, spec: "", quantity: 1, unitCost: 100, remark: "", lotNumber: "", ...o });

describe("매입 품목 전송 모양", () => {
  it("품목 있는 줄은 구분을 항상 비우고, 직접입력 줄만 구분을 보낸다", () => {
    const out = buildPurchaseItemsPayload([row({ productId: "p1", kindId: "k1" }), row({ customName: " 운송료 ", kindId: "k1" }), row({ customName: "기타" })]);
    expect(out[0]).toMatchObject({ productId: "p1", kindId: null });
    expect(out[1]).toMatchObject({ productId: null, customName: "운송료", kindId: "k1" });
    expect(out[2]).toMatchObject({ kindId: null });
  });
  it("서버 검증을 통과한다", () => {
    expect(parseOrderItems(JSON.stringify(buildPurchaseItemsPayload([row({ customName: "운송료", kindId: "k1" })])), { allowCustom: true })).toHaveLength(1);
  });
});

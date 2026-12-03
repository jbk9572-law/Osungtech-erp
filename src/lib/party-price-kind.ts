// 거래처별 판매단가 / 공급처별 매입단가 — 두 쪽의 테이블·컬럼 이름 차이를 한 곳에 모은 표.
// 품목 패널 [거래처별 단가] 구역·단가 편집 창·저장 함수가 모두 이 표 하나로 두 쪽을 처리한다(복붙 방지).
export type PriceKind = "customer" | "supplier";

export const PRICE_KIND = {
  customer: {
    partyTable: "customers",
    priceTable: "customer_product_prices",
    scheduleTable: "price_change_schedules",
    partyField: "customer_id",
    priceField: "unit_price",
    scheduleField: "new_unit_price",
    partyLabel: "거래처",
    priceLabel: "판매단가",
    pagePath: "/customers",
  },
  supplier: {
    partyTable: "suppliers",
    priceTable: "supplier_product_prices",
    scheduleTable: "purchase_price_change_schedules",
    partyField: "supplier_id",
    priceField: "unit_cost",
    scheduleField: "new_unit_cost",
    partyLabel: "공급처",
    priceLabel: "매입단가",
    pagePath: "/suppliers",
  },
} as const;

export function isPriceKind(v: unknown): v is PriceKind {
  return v === "customer" || v === "supplier";
}

/** 한 품목에 대한 한 거래처(공급처)의 단가 상태 */
export type PartyPriceRow = {
  partyId: string;
  partyName: string;
  /** 지금 적용 중인 단가 — 등록된 적 없으면 null(기본가 적용) */
  price: number | null;
  /** 아직 적용 전인 예약(가장 이른 것) */
  scheduled: { id: string; price: number; date: string } | null;
};

export type ProductPartyPrices = { basePrice: number | null; rows: PartyPriceRow[] };

/** 저장할 변경 한 줄 — date가 없거나 오늘 이전이면 즉시 반영, 내일 이후면 예약 */
export type PartyPriceChange = { partyId: string; price: number; date: string | null };

// 거래처별 판매단가 / 공급처별 매입단가 — 두 쪽의 테이블·컬럼 이름 차이를 한 곳에 모은 표.
// 품목 패널 [거래처별 단가] 구역·단가 편집/일괄 변경 창·저장 함수가 모두 이 표 하나로 두 쪽을 처리한다(복붙 방지).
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
    hasBasePrice: true,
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
    hasBasePrice: false,
  },
} as const;

export function isPriceKind(v: unknown): v is PriceKind {
  return v === "customer" || v === "supplier";
}

/** 단가 표의 한 줄 — 한 품목에 대한 한 거래처(공급처)의 지금 단가와 대기 중인 예약 */
export type PartyPriceRow = {
  partyId: string;
  partyName: string;
  /** 지금 적용 중인 단가 — 등록된 적 없으면 null(기본가 적용) */
  price: number | null;
  /** 아직 적용 전인 예약(가장 이른 것) */
  scheduled: { id: string; price: number; date: string } | null;
};

export type ProductPartyPrices = { basePrice: number | null; rows: PartyPriceRow[]; canEdit: boolean };

/** 여러 품목 × 거래처 표(일괄 변경 창) */
export type PriceMatrix = {
  products: { id: string; name: string; sku: string; spec: string | null; basePrice: number | null }[];
  rows: (PartyPriceRow & { productId: string })[];
  /** 한도(2,000줄)를 넘어 일부만 가져왔는가 */
  truncated: boolean;
  canEdit: boolean;
};

/** 저장할 변경 한 줄 — partyId 가 null 이면 품목의 기본 판매가. date 가 없거나 오늘 이전이면 즉시 반영, 내일 이후면 예약.
 *  expected: 화면이 본 "현재 단가"(null = 등록 없음). 주면 저장 때 그 사이 다른 사람이 바꾼 줄은 건너뛴다. 안 주면(undefined) 검사하지 않는다. */
export type PriceChange = { productId: string; partyId: string | null; price: number; date: string | null; expected?: number | null };

export type BatchSkip = { productId: string; partyId: string | null; reason: string; expected: number | null; current: number | null; updatedAt: string | null; actor: string | null };
export type BatchResult = { batchId: string | null; batchNo: number | null; applied: number; scheduled: number; base: number; unchanged: number; skipped: BatchSkip[] };
/** 변경 이력 한 묶음 안의 줄 — 어떤 품목(이름·코드·규격)의 어느 거래처(또는 기본가) 단가가 얼마에서 얼마로 바뀌었는가 */
export type BatchItem = { itemType: "price" | "schedule" | "base"; productId: string; productName: string; sku: string; spec: string | null; partyName: string | null; oldPrice: number | null; newPrice: number; effectiveDate: string | null; undoStatus: string | null };
export type BatchRecord = { id: string; batchNo: number; kind: PriceKind; memo: string | null; createdAt: string; createdByName: string | null; appliedCount: number; scheduledCount: number; baseCount: number; undoneAt: string | null; undoRestored: number | null; undoSkipped: number | null };
export type UndoResult = { restored: number; skipped: number };

/** 변경 이력(줄별) 한 줄 — 묶음에 상관없이 "누가 언제 어느 거래처의 어느 품목 단가를 얼마에서 얼마로, 왜" 바꿨는지.
 *  status: scheduled = 예약 중(적용일 전), applied = 반영됨, cancelled = 예약이 취소됨, undone = 묶음 되돌리기로 원래대로 돌림. */
export type PriceHistoryStatus = "scheduled" | "applied" | "cancelled" | "undone";
export type PriceHistoryLine = {
  id: string;
  batchId: string;
  batchNo: number;
  createdAt: string;
  createdByName: string | null;
  /** 거래처/공급처 이름 — 품목 기본 판매가 변경이면 null */
  partyName: string | null;
  productName: string;
  sku: string;
  spec: string | null;
  oldPrice: number | null;
  newPrice: number;
  effectiveDate: string | null;
  reason: string | null;
  status: PriceHistoryStatus;
};
/** 변경 이력 검색 조건 — 날짜는 YYYY-MM-DD(한국 날짜), q 는 거래처·품목·사유에서 찾는 글자 */
export type PriceHistoryFilter = { from?: string; to?: string; direction?: "all" | "up" | "down"; q?: string };
export type PriceHistoryResult = { lines: PriceHistoryLine[]; /** 보여 줄 수 있는 한도를 넘어 일부만 가져왔는가 */ truncated: boolean };

/** 단가 관리 창이 한 번에 다루는 품목 수 한도 — 화면(전체 선택·안내)과 서버(불러오기)가 같은 값을 쓴다. */
export const MATRIX_MAX_PRODUCTS = 200;

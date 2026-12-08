// 거래처(출고처)·공급처·하청업체 목록이 같이 쓰는 종류별 글자·규칙 — 화면마다 따로 삼항식으로 들고 있지 않게 한 곳에 모은다.
// 새 종류를 늘릴 때 여기에 한 줄만 더하면 목록·상세 패널·잔액 요약이 같이 따라온다.
export type PartyKind = "customer" | "supplier" | "subcontractor";

export type PartyKindText = {
  /** 목록 머리글의 "…명" 앞말 */
  partyLabel: string;
  /** 상세 패널 접근성 이름 */
  panelLabel: string;
  /** 거래 금액 이름(매출·매입·가공비) */
  totalLabel: string;
  /** 돈을 받는/내는 말(수금·지급) */
  paidWord: string;
  /** 잔액 이름 */
  balanceLabel: string;
  /** 필터 칩: 잔액 있는 곳 */
  balanceFilter: string;
  /** 표 묶음 머리글(잔액 2칸) */
  balanceGroup: string;
  /** 요약: 전체 잔액 합계·잔액 있는 곳 수 */
  agingTotal: string;
  agingCount: string;
  /** 패널 첫 줄 사람 칸 이름(거래처·공급처는 대표, 하청은 담당자) */
  personLabel: string;
  /** 연체(가장 오래된 미결제일) 계산이 있는가 — 하청 외주비는 전표 날짜가 없어 없다 */
  hasOverdue: boolean;
};

export const PARTY_KIND_TEXT: Record<PartyKind, PartyKindText> = {
  customer: {
    partyLabel: "거래처", panelLabel: "거래처", totalLabel: "매출", paidWord: "수금", balanceLabel: "미수 잔액", balanceFilter: "미수 있음",
    balanceGroup: "미수금", agingTotal: "전체 미수금 합계", agingCount: "미수 거래처", personLabel: "대표", hasOverdue: true,
  },
  supplier: {
    partyLabel: "공급처", panelLabel: "공급처", totalLabel: "매입", paidWord: "지급", balanceLabel: "미지급 잔액", balanceFilter: "미지급 있음",
    balanceGroup: "미지급금", agingTotal: "전체 미지급금 합계", agingCount: "미지급 공급처", personLabel: "대표", hasOverdue: true,
  },
  subcontractor: {
    partyLabel: "하청업체", panelLabel: "하청업체", totalLabel: "가공비", paidWord: "지급", balanceLabel: "미정산 잔액", balanceFilter: "미정산 있음",
    balanceGroup: "외주비 미정산", agingTotal: "전체 미정산 합계", agingCount: "미정산 업체", personLabel: "담당자", hasOverdue: false,
  },
};

/** 잔액 보기 권한 키(department-page-access) — 종류마다 따로 줄 수 있다. */
export const PARTY_BALANCE_PAGE: Record<PartyKind, string> = {
  customer: "/receivables",
  supplier: "/payables",
  subcontractor: "/subcontractor-payables",
};

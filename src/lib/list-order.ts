// 목록 "보기 순서" 공용 규칙 — 매출·매입(전표형 목록)이 같이 쓴다.
// 거래일자 순서는 DB 쿼리 방향으로 처리(더보기 300건이 "가장 오래된 것부터 300건"이 되도록), 거래처 가나다순은 기간 전체를 받아 정렬한다
// (이름순은 DB에서 상위 N건만 자를 수 없다 — 기간은 보통 한 달이라 검색 때와 같은 전체 조회로 충분하다).
export type ListOrder = "date_desc" | "date_asc" | "party_asc" | "party_desc";

export const DEFAULT_LIST_ORDER: ListOrder = "date_desc";

export function listOrderOptions(partyLabel: string): { value: ListOrder; label: string }[] {
  return [
    { value: "date_desc", label: "거래일자 최신순" },
    { value: "date_asc", label: "거래일자 오래된 순" },
    { value: "party_asc", label: `${partyLabel} 가나다순` },
    { value: "party_desc", label: `${partyLabel} 가나다 역순` },
  ];
}

export function parseListOrder(v: string | undefined | null): ListOrder {
  return v === "date_asc" || v === "party_asc" || v === "party_desc" ? v : DEFAULT_LIST_ORDER;
}

/** DB에서 거래일자 오름차순으로 읽어야 하는가(오래된 것부터 N건) */
export const isDateAscending = (o: ListOrder) => o === "date_asc";

/** 기간 전체를 받아 이름순으로 정렬해야 하는가(일부만 자를 수 없음) */
export const needsFullLoad = (o: ListOrder) => o === "party_asc" || o === "party_desc";

type Orderable = { date?: string | null; partyName?: string | null; key?: string };

/** 화면에 그릴 행의 최종 순서 — 같은 거래처·같은 날짜 안에서는 항상 날짜 최신순(거래처순일 때)·입력 순서를 유지한다. */
export function compareByListOrder<T>(order: ListOrder, get: (row: T) => Orderable): (a: T, b: T) => number {
  const byDateDesc = (a: Orderable, b: Orderable) => (b.date ?? "").localeCompare(a.date ?? "");
  const byDateAsc = (a: Orderable, b: Orderable) => (a.date ?? "").localeCompare(b.date ?? "");
  const byParty = (a: Orderable, b: Orderable) => (a.partyName ?? "").localeCompare(b.partyName ?? "", "ko");
  return (x, y) => {
    const a = get(x);
    const b = get(y);
    switch (order) {
      case "date_asc":
        return byDateAsc(a, b);
      case "party_asc":
        return byParty(a, b) || byDateDesc(a, b);
      case "party_desc":
        return byParty(b, a) || byDateDesc(a, b);
      default:
        return byDateDesc(a, b);
    }
  };
}

// 데이터 점검 상세 패널의 "어긋난 줄" — 항목마다 expected/actual 숫자가 뜻하는 바가 달라서 "기대 5,000 / 실제 0" 같은 줄이 무슨 말인지 알 수 없었다.
// 항목별 쉬운 문장(rowText)과 "이 줄을 확인하러 갈 곳"(rowLinks)을 이 한 곳에서 정한다 — 항목이 늘어도 여기에 한 줄만 더한다.
export type RowInfo = {
  key: string;
  product_id: string | null;
  ref_id: string | null;
  label: string;
  expected: number | null;
  actual: number | null;
  detail: string | null;
};

const n = (v: number | null) => (v === null ? "-" : v.toLocaleString("ko-KR"));
const isDeletedOrder = (d: RowInfo) => d.key === "order_net" && (d.detail ?? "").startsWith("삭제된 전표");

/** 삭제된 전표에 남은 기록 줄인가 — 전표를 열 수 없고, 재고는 이미 그 기록을 반영해 맞게 쓰이고 있을 수 있다. */
export const isDeletedOrderRemnant = isDeletedOrder;

// 숫자가 의미 있는 항목만 문장으로 풀어 쓴다(나머지는 DB 가 준 설명 문장 그대로).
const SENTENCE: Record<string, (d: RowInfo) => string | null> = {
  cache_vs_ledger: (d) => `화면 재고 ${n(d.actual)}개 · 입출고 기록을 더하면 ${n(d.expected)}개`,
  order_net: (d) => {
    if (isDeletedOrder(d)) return `전표는 삭제됐고, 입출고 기록 합이 ${n(d.actual)}개 남아 있습니다`;
    // 점검 값은 재고 기준 부호(출고 = 마이너스)라 그대로 보이면 뜻을 알 수 없다 — 전표 쪽 말(출고·입고)로 푼다.
    const q = d.expected ?? 0;
    const dir = q < 0 ? "출고" : d.label.startsWith("매출") ? "입고(반품)" : "입고";
    const tail = (d.actual ?? 0) === 0 ? " — 기록이 서로 상쇄돼 재고에 반영이 안 된 상태일 수 있습니다" : "";
    return `전표는 ${dir} ${n(Math.abs(q))}개인데, 입출고 기록을 모두 더하면 ${n(d.actual)}개입니다${tail}`;
  },
  fifo_layer: (d) => `입고분 남은 수량 ${n(d.actual)}개 · 계산하면 ${n(d.expected)}개`,
  fifo_layer_empty: (d) => `입고 ${n(d.expected)}개 · 남은 수량 ${n(d.actual)}개 · 출고에 쓴 기록 없음`,
  fifo_overuse: (d) => `출고 수량 ${n(d.expected)}개 · 쓴 입고분 합 ${n(d.actual)}개`,
};

export function rowText(d: RowInfo): string {
  const s = SENTENCE[d.key]?.(d);
  if (s) return s;
  return d.detail ?? "";
}

export type RowLink = { href: string; label: string };

/** 이 줄을 확인하러 갈 곳 — 전표(살아 있을 때)와 품목의 입출고내역. 전표가 삭제된 줄은 입출고내역으로만 갈 수 있다. */
export function rowLinks(d: RowInfo): RowLink[] {
  const out: RowLink[] = [];
  const hasVoucher = (d.key === "order_date" || d.key === "order_net") && !!d.ref_id && !isDeletedOrder(d);
  if (hasVoucher) out.push({ href: `${d.label.startsWith("매출") ? "/sales" : "/purchases"}/${d.ref_id}`, label: "전표 보기" });
  if (d.product_id && d.key !== "tenant_mix" && d.key !== "invoice_total" && d.key !== "invoice_items" && d.key !== "invoice_vs_order" && d.key !== "payment_sign") {
    out.push({ href: `/inventory/item/${d.product_id}`, label: "입출고내역" });
  }
  return out;
}

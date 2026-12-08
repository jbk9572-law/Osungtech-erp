// "그날 재고 계산 내역" — 입고 전 출고 줄의 재고가 왜 출고일에 부족했는지, 그 품목·창고의 입출고 기록 흐름으로 보여 준다.
// 입출고 기록(수불부 RPC 결과)을 거래일자 순으로 받아 ① 출고일 전·후 몇 줄만 추리고 ② 출고일 기준 잔량을 구하고 ③ 부족했던 이유를 말로 만든다.
// 순수 계산이라 시험으로 고정한다(src/lib/stock-trail.test.ts).
export type TrailTx = {
  id: string;
  date: string; // 거래일자 YYYY-MM-DD
  createdAt: string;
  type: "in" | "out" | "adjustment";
  quantity: number;
  reference: string | null;
  balanceAfter: number;
};

export type StockTrail = {
  /** 출고일(그날까지) 입출고 합계 — 기록이 하나도 없으면 null */
  balanceOnSaleDate: number | null;
  /** 보여 줄 기록(출고일 전 몇 줄 + 후 몇 줄), 시간순 */
  rows: (TrailTx & { afterSale: boolean })[];
  /** 부족했던 이유(쉬운 말) */
  reasons: string[];
};

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const byTime = (a: TrailTx, b: TrailTx) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

export function buildStockTrail(input: TrailTx[], saleDate: string, opts: { before?: number; after?: number } = {}): StockTrail {
  const before = opts.before ?? 8;
  const after = opts.after ?? 5;
  const txs = [...input].sort(byTime);
  if (!txs.length) return { balanceOnSaleDate: null, rows: [], reasons: ["이 품목·창고의 입출고 기록이 없습니다."] };

  const upto = txs.filter((t) => t.date <= saleDate);
  const later = txs.filter((t) => t.date > saleDate);
  const balanceOnSaleDate = upto.length ? upto[upto.length - 1].balanceAfter : 0;

  const reasons: string[] = [];
  if (!upto.length) {
    reasons.push(`이 품목의 첫 입출고 기록(${md(txs[0].date)})이 출고일보다 뒤입니다 — 처음 재고를 입고로 등록하지 않았거나 나중에 등록한 경우입니다.`);
  }
  // 출고일 뒤에 처음으로 재고를 늘린 기록 — 이게 있으면 "출고일 뒤에 채워졌다"는 뜻이다.
  const idx = (t: TrailTx) => txs.indexOf(t);
  const raise = later.find((t) => t.balanceAfter > (idx(t) > 0 ? txs[idx(t) - 1].balanceAfter : 0));
  if (raise) {
    const delta = raise.balanceAfter - (idx(raise) > 0 ? txs[idx(raise) - 1].balanceAfter : 0);
    reasons.push(
      raise.type === "adjustment"
        ? `출고일 뒤(${md(raise.date)})에 재고실사·조정으로 재고가 ${delta.toLocaleString("ko-KR")}만큼 늘어났습니다 — 실사로 맞춘 재고가 출고일에는 아직 없던 것으로 계산됩니다.`
        : `출고일 뒤(${md(raise.date)})에 입고가 ${delta.toLocaleString("ko-KR")}만큼 등록됐습니다 — 매입을 출고보다 늦게 등록한 경우입니다.`,
    );
  }
  if (!reasons.length && balanceOnSaleDate < 0) reasons.push("출고일까지의 입고 기록이 출고 수량보다 적습니다.");

  const rows = [...upto.slice(-before).map((t) => ({ ...t, afterSale: false })), ...later.slice(0, after).map((t) => ({ ...t, afterSale: true }))];
  return { balanceOnSaleDate, rows, reasons };
}

// 재고현황의 "예정" 수량 — 전표 날짜가 오늘(KST)보다 뒤인 입출고 기록(미래 날짜 전표)을 따로 모아 보여 준다.
// inventory.quantity 는 미래 날짜 전표도 바로 반영한 값이라(기존 동작 그대로), 실재고 = 그 값에서 예정분을 되돌린 수량이다.
//  · 예정 입고/출고: 날짜가 오늘 이후인 기록의 합(출고는 양수로 보여 준다)
//  · 실재고: 지금 창고에 있어야 하는 수량(= inventory.quantity − 예정 입고 + 예정 출고)
//  · 판매 가능: 실재고 − 예정 출고 (입고 예정은 믿지 않는 보수적 계산 — 안 들어오면 못 파니까)
export type PendingTx = { product_id: string; type: string; quantity: number };
export type PendingStock = { pendingIn: number; pendingOut: number };

/** 기록 한 줄이 재고에 더하는 값 — DB 트리거(apply_inventory_transaction)와 같은 규칙: 출고는 −|수량|, 나머지는 수량 그대로. */
export const txDelta = (t: Pick<PendingTx, "type" | "quantity">) => (t.type === "out" ? -Math.abs(Number(t.quantity)) : Number(t.quantity));

export function sumPendingByProduct(txs: readonly PendingTx[]): Map<string, PendingStock> {
  const out = new Map<string, PendingStock>();
  for (const t of txs) {
    const d = txDelta(t);
    if (!d) continue;
    const cur = out.get(t.product_id) ?? { pendingIn: 0, pendingOut: 0 };
    if (d > 0) cur.pendingIn += d;
    else cur.pendingOut += -d;
    out.set(t.product_id, cur);
  }
  return out;
}

/** inventory.quantity(미래 전표 포함) → 실재고·판매 가능. */
export function stockBreakdown(totalQty: number, p: PendingStock | undefined) {
  const pendingIn = p?.pendingIn ?? 0;
  const pendingOut = p?.pendingOut ?? 0;
  const onHand = totalQty - pendingIn + pendingOut;
  return { onHand, pendingIn, pendingOut, available: onHand - pendingOut };
}

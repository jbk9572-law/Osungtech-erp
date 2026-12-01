// 재고현황의 "예정" 수량 — 전표 날짜가 오늘(KST)보다 뒤인 입출고 기록(미래 날짜 전표)을 따로 모아 보여 준다.
// inventory.quantity 는 미래 날짜 전표도 바로 반영한 값이라(기존 동작 그대로), 실재고 = 그 값에서 예정분을 되돌린 수량이다.
//  · 예정 입고/출고: 날짜가 오늘 이후인 기록의 합(출고는 양수로 보여 준다)
//  · 실재고: 지금 창고에 있어야 하는 수량(= inventory.quantity − 예정 입고 + 예정 출고)
//  · 판매 가능: 실재고 − 예정 출고 (입고 예정은 믿지 않는 보수적 계산 — 안 들어오면 못 파니까)
export type PendingTx = { product_id: string; type: string; quantity: number; reference?: string | null };
export type PendingStock = { pendingIn: number; pendingOut: number };

/** 기록 한 줄이 재고에 더하는 값 — DB 트리거(apply_inventory_transaction)와 같은 규칙: 출고는 −|수량|, 나머지는 수량 그대로. */
export const txDelta = (t: Pick<PendingTx, "type" | "quantity">) => (t.type === "out" ? -Math.abs(Number(t.quantity)) : Number(t.quantity));

/** 같은 전표(·창고 이동·반출)에서 나온 기록의 묶음 키 — 수정·삭제의 "되돌림" 기록은 원래 기록과 같은 키가 된다. 전표에 딸리지 않은 기록(수기조정·실사)은 키가 없다. */
const GROUP_RE = /^(sales_order|purchase_order|stock_transfer|stock_loan)(?:_reversal|_cancel)?:([0-9a-f-]{36})$/;
export function pendingGroupKey(reference: string | null | undefined): string | null {
  const m = reference ? GROUP_RE.exec(reference) : null;
  return m ? `${m[1]}:${m[2]}` : null;
}

// 예정 입고/출고 — "같은 전표의 기록을 먼저 합친 순수 예정분"으로 센다.
// 미래 날짜 전표를 수정·삭제하면 되돌림 기록(−)이 같은 날짜로 남는다. 이걸 기록 한 줄씩 부호만 보고 나누면 입고만 있는데도
// "예정 출고"가 생기고(판매 가능이 −로 보임), 예정 입고도 부풀려진다. 전표·품목별로 합쳐서 남는 값의 부호로 입고/출고를 정한다.
export function sumPendingByProduct(txs: readonly PendingTx[]): Map<string, PendingStock> {
  const net = new Map<string, { productId: string; value: number }>();
  txs.forEach((t, i) => {
    const d = txDelta(t);
    if (!d) return;
    const key = `${t.product_id}|${pendingGroupKey(t.reference) ?? `row:${i}`}`;
    const cur = net.get(key) ?? { productId: t.product_id, value: 0 };
    cur.value += d;
    net.set(key, cur);
  });
  const out = new Map<string, PendingStock>();
  for (const { productId, value } of net.values()) {
    if (!value) continue;
    const cur = out.get(productId) ?? { pendingIn: 0, pendingOut: 0 };
    if (value > 0) cur.pendingIn += value;
    else cur.pendingOut += -value;
    out.set(productId, cur);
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

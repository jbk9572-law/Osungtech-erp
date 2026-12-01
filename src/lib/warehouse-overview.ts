// 창고 화면(목록 + 이동 이력)의 순수 계산 — 창고별 보유 품목 수·총 수량, 창고별 최근 이동. 시험이 같은 함수를 쓴다.
export type StockRow = { product_id: string; warehouse_id: string; quantity: number };
export type WarehouseStock = { items: number; qty: number };

/** 창고별 보유 품목 수(수량이 0이 아닌 품목)와 총 수량, 그리고 회사 전체에서 재고가 있는 고유 품목 수. */
export function summarizeWarehouseStock(rows: StockRow[]): { byWarehouse: Map<string, WarehouseStock>; distinctItems: number; totalQty: number } {
  const byWarehouse = new Map<string, WarehouseStock>();
  const distinct = new Set<string>();
  let totalQty = 0;
  for (const r of rows) {
    const q = Number(r.quantity);
    if (!Number.isFinite(q) || q === 0) continue;
    const cur = byWarehouse.get(r.warehouse_id) ?? { items: 0, qty: 0 };
    cur.items += 1;
    cur.qty += q;
    byWarehouse.set(r.warehouse_id, cur);
    distinct.add(r.product_id);
    totalQty += q;
  }
  return { byWarehouse, distinctItems: distinct.size, totalQty };
}

export type TransferBrief = { id: string; date: string; fromId: string; toId: string; fromName: string; toName: string; qty: number };

/** 창고마다 그 창고가 출발이거나 도착인 이동을 최근순으로 limit 건. */
export function recentTransfersByWarehouse(transfers: TransferBrief[], limit = 3): Map<string, TransferBrief[]> {
  const sorted = [...transfers].sort((a, b) => b.date.localeCompare(a.date));
  const m = new Map<string, TransferBrief[]>();
  for (const t of sorted) {
    for (const wid of new Set([t.fromId, t.toId])) {
      const list = m.get(wid) ?? [];
      if (list.length < limit) list.push(t);
      m.set(wid, list);
    }
  }
  return m;
}

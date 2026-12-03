// 안전재고 대비 재고 수준 막대 — 안전재고의 2배를 가득 찬 것으로 본다. 안전재고가 없으면(미설정) 그리지 않는다.
export function StockLevelBar({ quantity, reorderPoint, low }: { quantity: number; reorderPoint: number | null; low: boolean }) {
  if (!reorderPoint || reorderPoint <= 0) return null;
  const pct = Math.max(0, Math.min(100, (quantity / (reorderPoint * 2)) * 100));
  return (
    <div className={`erp-stock-bar${low ? " is-low" : ""}`} aria-hidden="true">
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

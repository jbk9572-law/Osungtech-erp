// 매입 등록·수정 폼이 서버 액션에 보내는 품목 목록 — 폼 컴포넌트에서 분리해 따로 시험한다(매출은 lib/sale-items-payload).
type PurchaseRowInput = {
  productId: string;
  customName: string;
  manualSpec: boolean;
  spec: string;
  quantity: number;
  unitCost: number;
  quantityFormula?: string | null;
  unitPriceFormula?: string | null;
  remark: string;
  lotNumber: string;
  kindId?: string | null;
};

export function buildPurchaseItemsPayload(rows: PurchaseRowInput[]) {
  return rows.map((row) => ({
    productId: row.productId || null,
    customName: row.productId ? null : row.customName.trim() || null,
    // 직접입력이 아니면 규격을 스냅샷으로 고정하지 않고 null로 저장해서, 품목관리에서 마스터 규격을 나중에 고쳐도 계속 최신값을 따라가게 한다.
    spec: row.manualSpec ? row.spec : null,
    quantity: row.quantity,
    unitCost: row.unitCost,
    quantityFormula: row.quantityFormula ?? null,
    unitPriceFormula: row.unitPriceFormula ?? null,
    remark: row.remark || null,
    lotNumber: row.lotNumber || null,
    // 구분은 품목 없는 줄에만 붙는다.
    kindId: row.productId ? null : (row.kindId ?? null),
  }));
}

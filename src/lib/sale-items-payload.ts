// 매출 등록·수정 폼이 서버 액션에 보내는 품목 목록(JSON으로 직렬화되기 전 모양) — 폼 컴포넌트에서 분리해 따로 시험한다.
type SaleRowInput = {
  productId: string;
  customName: string;
  manualSpec: boolean;
  spec: string;
  quantity: number;
  unitPrice: number;
  quantityFormula?: string | null;
  unitPriceFormula?: string | null;
  remark: string;
  lotNumber: string;
  sourcePurchaseItemId?: string | null;
  kindId?: string | null;
  customCost?: number | null;
};

export function buildSaleItemsPayload(rows: SaleRowInput[]) {
  return rows.map((row) => ({
    productId: row.productId || null,
    customName: row.productId ? null : row.customName.trim() || null,
    // 직접입력이 아니면 규격을 스냅샷으로 고정하지 않고 null로 저장해서, 품목관리에서 마스터 규격을 나중에 고쳐도 계속 최신값을 따라가게 한다.
    spec: row.manualSpec ? row.spec : null,
    quantity: row.quantity,
    unitPrice: row.unitPrice,
    quantityFormula: row.quantityFormula ?? null,
    unitPriceFormula: row.unitPriceFormula ?? null,
    remark: row.remark || null,
    lotNumber: row.lotNumber || null,
    sourcePurchaseItemId: row.productId ? row.sourcePurchaseItemId || null : null,
    // 구분·원가는 품목 없는 줄에만 붙는다(품목이 있는 줄은 항상 비운다).
    kindId: row.productId ? null : (row.kindId ?? null),
    customCost: row.productId ? null : (row.customCost ?? null),
  }));
}

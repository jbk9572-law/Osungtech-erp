// 매입 폼에 넘기는 "처음 값" 타입 — 수정 화면(PurchaseInitial)과 직납 [묶음 수정](PairInitial)이 같이 쓴다.
// 폼 파일(new-purchase-form.tsx)이 커서 타입과 배분 계산을 이 파일로 뺐다.

export type PurchaseInitial = {
  id: string;
  supplierId: string;
  warehouseId: string;
  purchaseDate: string;
  memo: string;
  paymentMethod?: string | null;
  deliveryMethod?: string | null;
  docNo?: number | null;
  isCarryover?: boolean;
  taxType?: string | null;
  evidenceType?: string | null;
  items: {
    productId: string | null;
    customName?: string | null;
    spec?: string | null;
    quantity: number;
    unitCost: number;
    quantityFormula?: string | null;
    unitPriceFormula?: string | null;
    remark?: string | null;
    lotNumber?: string | null;
    kindId?: string | null;
  }[];
};

/** 직납(매입+매출 동시등록) 묶음을 [묶음 수정]으로 다시 열 때 채우는 값 — 매입 쪽은 수정 화면과 같은 모양, 매출 쪽은 출고처·날짜·납품방법·품목별 수량·단가. */
export type PairInitial = {
  groupId: string;
  purchase: Omit<PurchaseInitial, "id">;
  sale: {
    customerId: string;
    saleDate: string;
    deliveryMethod: string | null;
    items: { productId: string; quantity: number; unitPrice: number }[];
  };
};

export type PairSaleLine = { saleQuantity: number; manualSaleQuantity: boolean; salePrice: number; manualSalePrice: boolean };

/**
 * 매입 줄마다 어느 만큼이 출고(매출)로 나갔는지 앞에서부터 나눠 담는다 — 같은 품목이 여러 줄이어도 출고 수량이 두 번 잡히지 않게(품목별 남은 출고 수량에서 줄 수량만큼씩 차감).
 * 출고 수량이 매입 수량과 다르면 "직접 고친 값"(manual)으로 표시해 매입 수량을 바꿔도 따라가지 않게 한다.
 */
export function allocatePairSale(pair: PairInitial | undefined, items: { productId: string | null; quantity: number }[]): PairSaleLine[] | null {
  if (!pair) return null;
  const remaining = new Map<string, number>();
  const price = new Map<string, number>();
  for (const it of pair.sale.items) {
    remaining.set(it.productId, (remaining.get(it.productId) ?? 0) + it.quantity);
    if (!price.has(it.productId)) price.set(it.productId, it.unitPrice);
  }
  return items.map((item) => {
    const left = item.productId ? (remaining.get(item.productId) ?? 0) : 0;
    const take = Math.min(item.quantity, left);
    if (item.productId) remaining.set(item.productId, left - take);
    return {
      saleQuantity: take,
      manualSaleQuantity: take !== item.quantity,
      salePrice: item.productId ? (price.get(item.productId) ?? 0) : 0,
      manualSalePrice: true,
    };
  });
}

"use client";

import { ProductSearchSelect } from "@/components/product-search-select";

type Product = { id: string; sku: string; name: string; spec?: string | null };

// 거래처/공급처 상세의 단건 단가 폼(즉시 저장·예약) 공용 입력칸 — 라벨이 칸 위에 붙은 erp-field 모양(수금/지급 폼과 같은 규칙)으로
// 품목(2~3칸) · 단가(1칸) · (적용일 1칸) 한 줄(숫자·날짜 칸은 theme 규칙으로 14rem을 넘지 않는다), 사유는 그 아래 전체 폭 한 줄이다. 4칸 격자 안에서 칸 폭이 일정해 좁은 화면에서도 칸이 겹치거나 잘리지 않는다.
// 부모 <form> 은 4칸 격자(수금/지급 폼과 같은 grid gap-3 md:grid-cols-4)여야 한다(제출 버튼은 부모 폼이 그리며 공용 CSS 가 맨 아랫줄 오른쪽에 놓는다).
export function PriceFormFields({
  idPrefix,
  products,
  productId,
  onProductChange,
  priceName,
  priceLabel,
  withDate,
}: {
  idPrefix: string;
  products: Product[];
  productId: string;
  onProductChange: (id: string) => void;
  priceName: string;
  priceLabel: string;
  /** 예약 폼은 적용일자 칸이 더 있다 */
  withDate?: boolean;
}) {
  return (
    <>
      <input type="hidden" name="product_id" value={productId} required />
      <div className={`erp-field ${withDate ? "md:col-span-2" : "md:col-span-3"}`}>
        <label htmlFor={`${idPrefix}-product`}>품목</label>
        <ProductSearchSelect id={`${idPrefix}-product`} products={products} value={productId} onChange={onProductChange} />
      </div>
      <div className="erp-field">
        <label htmlFor={`${idPrefix}-price`}>{priceLabel}</label>
        <input id={`${idPrefix}-price`} name={priceName} type="number" step="0.01" min="0" required className="erp-input erp-u-w-full" />
      </div>
      {withDate && (
        <div className="erp-field">
          <label htmlFor={`${idPrefix}-date`}>적용일자</label>
          <input id={`${idPrefix}-date`} name="effective_date" type="date" required className="erp-input erp-u-w-full" />
        </div>
      )}
      <div className="erp-field md:col-span-4">
        <label htmlFor={`${idPrefix}-reason`}>사유 (선택)</label>
        <input id={`${idPrefix}-reason`} name="reason" type="text" maxLength={200} autoComplete="off" placeholder="예: 원자재 가격 인상" className="erp-input erp-u-w-full" />
      </div>
    </>
  );
}

"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { upsertCustomerPrice } from "@/app/(dashboard)/customers/actions";
import { FormMessage } from "@/components/form-message";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import { ProductSearchSelect } from "@/components/product-search-select";

type Product = { id: string; sku: string; name: string; spec?: string | null };

export function CustomerPriceForm({
  customerId,
  products,
}: {
  customerId: string;
  products: Product[];
}) {
  const [state, formAction, pending] = useActionState(upsertCustomerPrice, undefined);
  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useKeyShortcut("F7", submitRef);
  const [productId, setProductId] = useState("");

  useEffect(() => {
    if (state?.success) {
      formRef.current?.reset(); // 사유 칸도 비운다
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장 성공 시 상품 검색창을 비우는 동기화
      setProductId("");
    }
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="grid grid-cols-1 gap-3 md:grid-cols-4">
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="product_id" value={productId} required />
      <ProductSearchSelect products={products} value={productId} onChange={setProductId} />
      <input
        name="unit_price"
        type="number"
        step="0.01"
        min="0"
        placeholder="판매단가"
        aria-label="판매단가"
        required
        className="erp-input"
      />
      <input
        name="reason"
        type="text"
        autoComplete="off"
        maxLength={200}
        placeholder="사유 (선택) 예: 원자재 인상"
        aria-label="사유"
        className="erp-input"
      />
      <button ref={submitRef} type="submit" disabled={pending} className="erp-btn erp-btn-primary erp-form-submit">
        {pending ? (
          <>
            <span className="erp-spinner" aria-hidden /> 저장 중...
          </>
        ) : (
          "F7 저장"
        )}
      </button>
      <div className="md:col-span-4">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

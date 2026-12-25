"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { upsertCustomerPrice } from "@/app/(dashboard)/customers/actions";
import { FormMessage } from "@/components/form-message";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import { PriceFormFields } from "@/components/price-form-fields";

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
      <PriceFormFields idPrefix="cpf" products={products} productId={productId} onProductChange={setProductId} priceName="unit_price" priceLabel="판매단가" />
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

"use client";

import { DEFAULT_UNIT, UNIT_PRESETS } from "@/lib/default-unit";
import { useActionState, useRef, useState } from "react";
import type { FormState } from "@/components/form-message";
import { FormMessage } from "@/components/form-message";
import { PartySearchSelect } from "@/components/party-search-select";
import { PackageQtyHistoryHint } from "@/components/package-qty-history-hint";
import { ProductSearchSelect } from "@/components/product-search-select";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import { PACKAGE_TYPE_MAX_LEN, PACKAGE_TYPE_PRESETS } from "@/lib/package-qty";
import { PRODUCT_CATEGORIES } from "@/lib/product-categories";
import { ErpSelect } from "@/components/erp/erp-select";
import { FormFooterBar } from "@/components/erp/form-footer-bar";

type Category = { id: string; name: string };
type Supplier = { id: string; name: string };
type ParentCandidate = {
  id: string;
  sku: string;
  name: string;
  spec?: string | null;
  unit?: string | null;
  category_id?: string | null;
};

type ProductInitial = {
  sku?: string | null;
  name?: string | null;
  category_id?: string | null;
  supplier_id?: string | null;
  spec?: string | null;
  unit?: string | null;
  price?: number | null;
  cost?: number | null;
  reorder_point?: number | null;
  base_package_qty?: number | null;
  package_type?: string | null;
  parent_product_id?: string | null;
};


export function ProductForm({
  action,
  categories,
  suppliers,
  initial,
  idFieldValue,
  submitLabel = "저장",
  packageQtyHistory = [],
  parentCandidates = [],
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  categories: Category[];
  suppliers: Supplier[];
  initial?: ProductInitial;
  idFieldValue?: string;
  submitLabel?: string;
  // 단가 이력과 같은 개념 — KG처럼 실제 담기는 양에 따라 박스당 수량이
  // 매번 달라지는 품목을 위해, 이전에 저장했던 값들을 최신순으로 넘긴다.
  packageQtyHistory?: { basePackageQty: number; changedAt: string }[];
  // C105 이형/삼각거래 대응 — 모품목으로 지정할 수 있는 후보 목록(자기
  // 자신과, 이미 다른 품목의 파생 품목인 것은 호출부에서 미리 제외하고
  // 넘긴다). 비워두면(기본값) 독립 품목 전용 화면처럼 동작해 필드 자체가
  // 숨는다 — 모품목이 될 자격이 있는 품목이 하나도 없을 때(예: 전부
  // 이미 파생 품목)도 자연스럽다.
  parentCandidates?: ParentCandidate[];
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const submitRef = useRef<HTMLButtonElement>(null);
  useKeyShortcut("F7", submitRef);
  const initialUnit = initial?.unit || DEFAULT_UNIT;
  const [unitMode, setUnitMode] = useState<"preset" | "custom">(
    UNIT_PRESETS.includes(initialUnit) ? "preset" : "custom"
  );
  const [unitValue, setUnitValue] = useState(initialUnit);
  const [supplierId, setSupplierId] = useState(initial?.supplier_id ?? "");
  const [basePackageQty, setBasePackageQty] = useState(initial?.base_package_qty ?? "");
  const [parentProductId, setParentProductId] = useState(initial?.parent_product_id ?? "");
  const [spec, setSpec] = useState(initial?.spec ?? "");
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? "");

  // 모품목을 고르면 어차피 같은 실물이라 규격/단위/카테고리는 모품목
  // 것을 그대로 가져온다 — 사용자가 직접 입력해야 하는 건 SKU/상품명/
  // 판매가뿐이다(사용자 확인: "부모껄 다 불러오니 sku랑 가격만 넣음
  // 되는거아니야?"). 고른 뒤에도 각 칸은 계속 수정 가능한 일반 입력칸
  // 이라, 모품목과 살짝 다르게(예: 규격 표기만 다르게) 바꿔야 하는
  // 드문 경우도 막지 않는다.
  function handleParentChange(newParentId: string) {
    setParentProductId(newParentId);
    const parent = parentCandidates.find((p) => p.id === newParentId);
    if (!parent) return;
    setSpec(parent.spec ?? "");
    if (parent.category_id) setCategoryId(parent.category_id);
    if (parent.unit) {
      setUnitValue(parent.unit);
      setUnitMode(UNIT_PRESETS.includes(parent.unit) ? "preset" : "custom");
    }
  }

  return (
    <form action={formAction} className="grid grid-cols-1 gap-3 md:grid-cols-4">
      {idFieldValue && <input type="hidden" name="id" value={idFieldValue} />}
      <input
        name="sku"
        autoComplete="off"
        placeholder="SKU"
        aria-label="SKU"
        required
        defaultValue={initial?.sku ?? ""}
        className="erp-input"
      />
      <input
        name="name"
        autoComplete="off"
        placeholder="상품명"
        aria-label="상품명"
        required
        defaultValue={initial?.name ?? ""}
        className="erp-input"
      />
      <ErpSelect
        name="category_id"
        ariaLabel="카테고리"
        required
        placeholder="카테고리 선택"
        value={categoryId}
        onChange={setCategoryId}
        options={PRODUCT_CATEGORIES.flatMap((name) => {
          const category = categories.find((c) => c.name === name);
          return category ? [{ value: category.id, label: name }] : [];
        })}
      />
      <PartySearchSelect
        name="supplier_id"
        parties={suppliers}
        value={supplierId}
        onChange={setSupplierId}
        placeholder="공급처명 검색"
      />
      <input
        name="spec"
        autoComplete="off"
        placeholder="규격 (예: wp(150), 150mm)"
        aria-label="규격"
        value={spec}
        onChange={(e) => setSpec(e.target.value)}
        className="erp-input"
      />
      <div className="erp-u-flex erp-u-gap-4">
        {unitMode === "preset" ? (
          <ErpSelect
            name="unit"
            ariaLabel="단위"
            value={UNIT_PRESETS.includes(unitValue) ? unitValue : DEFAULT_UNIT}
            onChange={setUnitValue}
            style={{ flex: 1 }}
            options={UNIT_PRESETS.map((u) => ({ value: u, label: u }))}
          />
        ) : (
          <input
            name="unit"
            autoComplete="off"
            value={unitValue}
            onChange={(e) => setUnitValue(e.target.value)}
            placeholder="단위 직접입력"
            aria-label="단위 직접입력"
            className="erp-input erp-u-flex-1"
          />
        )}
        <button
          type="button"
          className="erp-btn erp-u-pad-0-8 erp-u-minw-0"
          onClick={() => setUnitMode((m) => (m === "preset" ? "custom" : "preset"))}
        >
          {unitMode === "preset" ? "직접입력" : "목록"}
        </button>
      </div>
      <input
        name="cost"
        placeholder="매입가"
        aria-label="매입가"
        type="number"
        step="0.01"
        min="0"
        // 0은 "미입력"과 실질적으로 같은 뜻으로 쓰인다(가격/재고기준을 0으로
        // 등록해두는 경우가 없으므로) — ?? 대신 ||를 써서 0도 빈칸으로
        // 보이게 하고, 입력 안 하면 그대로 0으로 저장된다(스키마가 not null
        // default 0).
        defaultValue={initial?.cost || ""}
        className="erp-input"
      />
      <input
        name="price"
        placeholder="판매가"
        aria-label="판매가"
        type="number"
        step="0.01"
        min="0"
        defaultValue={initial?.price || ""}
        className="erp-input"
      />
      <input
        name="reorder_point"
        placeholder="안전재고 (재주문 기준 수량)"
        aria-label="안전재고 (재주문 기준 수량)"
        type="number"
        min="0"
        defaultValue={initial?.reorder_point || ""}
        className="erp-input"
      />
      <div>
        <input
          name="base_package_qty"
          placeholder="포장수량 (포장 1개당 수량, 예: 50)"
          aria-label="포장수량 (포장 1개당 수량)"
          type="number"
          step="0.01"
          min="0"
          value={basePackageQty}
          onChange={(e) => setBasePackageQty(e.target.value === "" ? "" : Number(e.target.value))}
          className="erp-input erp-u-w-full"
          title="포장(박스) 1개에 들어가는 기본 수량. 예: 1박스 = 50ea면 50을 입력. KG처럼 담기는 양에 따라 달라지는 품목은 아래 이력에서 이전 값으로 다시 채울 수 있습니다."
        />
        <PackageQtyHistoryHint history={packageQtyHistory} onSelect={setBasePackageQty} />
      </div>
      <div>
        <input
          name="package_type"
          list="erp-package-type-list"
          autoComplete="off"
          placeholder="포장 종류 (박스·포·파렛트·봉지 …, 비우면 단위로 자동)"
          aria-label="포장 종류"
          maxLength={PACKAGE_TYPE_MAX_LEN}
          defaultValue={initial?.package_type ?? ""}
          className="erp-input erp-u-w-full"
          title="이 품목을 어떤 포장으로 파는지. 예: KG 품목을 박스로 포장하면 박스, 포대로 포장하면 포. 전표·재고·오늘 리포트의 '(N박스)' 자리에 이 이름이 나옵니다. 비워 두면 단위로 자동(리터 계열 포, 그 외 박스)."
        />
        <datalist id="erp-package-type-list">
          {PACKAGE_TYPE_PRESETS.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </div>
      {parentCandidates.length > 0 && (
        <div className="md:col-span-2">
          <input type="hidden" name="parent_product_id" value={parentProductId} />
          <div className="erp-u-flex erp-u-gap-4">
            <div className="erp-u-flex-1">
              <ProductSearchSelect
                products={parentCandidates}
                value={parentProductId}
                onChange={handleParentChange}
                placeholder="모품목 선택 (이형/삼각거래 출고용 파생 품목인 경우 — 규격/단위/카테고리 자동입력)"
              />
            </div>
            {parentProductId && (
              <button
                type="button"
                className="erp-btn erp-u-pad-0-8 erp-u-minw-0"
                onClick={() => setParentProductId("")}
              >
                해제
              </button>
            )}
          </div>
        </div>
      )}
      <FormFooterBar>
        <FormMessage state={state} />
        <button ref={submitRef} type="submit" disabled={pending} className="erp-btn erp-btn-primary">
          {pending ? (
            <>
              <span className="erp-spinner" aria-hidden /> 저장 중...
            </>
          ) : (
            `F7 ${submitLabel}`
          )}
        </button>
      </FormFooterBar>
    </form>
  );
}

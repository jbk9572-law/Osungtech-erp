"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { ToolbarMenu } from "@/components/erp/toolbar-menu";
import { PriceEditModal } from "@/components/price-edit-modal";
import { PriceBatchHistoryModal } from "@/components/price-batch-history-modal";
import { PRICE_KIND, type PriceKind } from "@/lib/party-price-kind";
import { formatNumber } from "@/lib/format-number";

type Action = "edit" | "history";

// 품목 목록 도구 줄의 [단가 ▾] 묶음 메뉴(R-003: 화면 전용 동작은 한 버튼으로) — 판매단가/매입단가 일괄 변경과 변경 이력(되돌리기)을 같은 편집 창(PriceEditModal)·이력 창으로 연다.
// RecordListA 가 체크한 행 id 를 selectedIds 로 넣어 준다(selectionAction). 일괄 변경은 체크한 품목이 있고 관리자·매니저일 때만 — 이력은 누구나 볼 수 있다.
// 좁은 화면에서도 메뉴는 보이지만 행 체크가 없으므로 일괄 변경 항목은 꺼져 있다(모바일에서는 품목 상세 시트의 [단가 편집]을 쓴다).
export function PriceBulkEntry({ selectedIds = [], canEdit }: { selectedIds?: string[]; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ action: Action; kind: PriceKind } | null>(null);
  const n = selectedIds.length;
  const close = (changed: boolean) => {
    setOpen(null);
    if (changed) router.refresh(); // 기본 판매가 열 등 목록 값을 새로 받는다
  };
  const editHint = !canEdit ? "단가 변경은 관리자·매니저만 할 수 있습니다" : n === 0 ? "행 앞의 체크박스로 단가를 바꿀 품목을 먼저 고르세요" : undefined;
  return (
    <>
      <ToolbarMenu label="단가">
        {(["customer", "supplier"] as const).map((kind) => (
          <button key={`e${kind}`} type="button" role="menuitem" className="erp-colmenu-item" disabled={!canEdit || n === 0} title={editHint} onClick={() => setOpen({ action: "edit", kind })}>
            {PRICE_KIND[kind].priceLabel} 일괄 변경{n ? ` (${formatNumber(n)})` : ""}
          </button>
        ))}
        {(["customer", "supplier"] as const).map((kind) => (
          <button key={`h${kind}`} type="button" role="menuitem" className="erp-colmenu-item" onClick={() => setOpen({ action: "history", kind })}>
            {PRICE_KIND[kind].priceLabel} 변경 이력·되돌리기
          </button>
        ))}
      </ToolbarMenu>
      {open?.action === "edit" && createPortal(<PriceEditModal kind={open.kind} target={{ type: "products", productIds: selectedIds, title: `품목 ${formatNumber(n)}개` }} onClose={close} />, document.body)}
      {open?.action === "history" && createPortal(<PriceBatchHistoryModal kind={open.kind} canEdit={canEdit} onClose={close} />, document.body)}
    </>
  );
}
